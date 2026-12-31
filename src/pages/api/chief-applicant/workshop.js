import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { extractResumeTextFromUrl } from '../../../lib/ai/extractResumeText';
import { resolveTailoredResumePrompt } from '../../../lib/ai/resolveTailoredResumePrompt';
import { generateTailoredResumeText } from '../../../lib/ai/generateTailoredResume';
import { resolveCanonicalClientProfile } from '../../../lib/clients/buildCanonicalClientProfile';
import {
  analyzeWorkshopMatchAndJD,
  runDeterministicNitPickyAudit,
} from '../../../lib/ai/workshopIntelligence';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    const {
      clientId,
      action = 'analyze',
      company = '',
      position = '',
      location = '',
      jobUrl = '',
      jobDescription = '',
      currentResumeText = '',
      auditFeedback = null,
    } = req.body || {};

    if (!clientId || String(jobDescription || '').trim().length < 40) {
      throw new PortalApiError(
        400,
        'Select a client and paste a job description (at least 40 characters).'
      );
    }

    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select(
        'id, user_id, resume_path, tailored_resume_path, tailored_resume_text, tailored_resume_url, gender, address, state_province, disability, veteran, linkedin_url, portfolio_url, main_folder_url, resume_folder_url, tracking_sheet_url, status, updated_at'
      )
      .eq('id', clientId)
      .single();

    if (clientError || !client) {
      throw new PortalApiError(404, 'Client not found.');
    }

    const [{ data: clientProfileRow }, { data: onboardingRow }, managedPrompt] =
      await Promise.all([
        supabase
          .from('profiles')
          .select('id, email, full_name, phone, country, timezone, updated_at')
          .eq('id', client.user_id)
          .maybeSingle(),
        supabase
          .from('client_onboarding_forms')
          .select('answers, status, updated_at')
          .eq('user_id', client.user_id)
          .maybeSingle(),
        resolveTailoredResumePrompt({ supabase, clientId }).catch(() => null),
      ]);

    const canonical = resolveCanonicalClientProfile({
      profile: clientProfileRow,
      client,
      onboarding: onboardingRow,
    });

    // Prefer Client's Tailored Master Resume, falling back to Original Resume
    let resumeText = String(client.tailored_resume_text || '').trim();
    let resumeSource = resumeText ? 'tailored' : 'none';

    if (!resumeText) {
      const targetPath = client.tailored_resume_path || client.resume_path;
      if (targetPath) {
        resumeSource = client.tailored_resume_path ? 'tailored' : 'original';
        try {
          const { data: signed } = await supabase.storage
            .from('client-resumes')
            .createSignedUrl(targetPath, 180);
          if (signed?.signedUrl) {
            resumeText = await extractResumeTextFromUrl({
              url: signed.signedUrl,
              path: targetPath,
            });
          }
        } catch (extractErr) {
          console.warn('Chief workshop resume extraction warning:', extractErr?.message);
        }
      }
    }

    const activePrompt = managedPrompt?.activePrompt
      ? {
          name: managedPrompt.activePrompt.name || 'Deployed Prompt',
          versionLabel:
            managedPrompt.activePrompt.versionLabel ||
            `v${managedPrompt.activePrompt.versionNumber || 1}`,
          scope: managedPrompt.activePrompt.scope || 'global',
          modelId: managedPrompt.modelId || null,
        }
      : {
          name: 'ApplyLoop Standard Prompt',
          versionLabel: 'default',
          scope: 'default',
          modelId: managedPrompt?.modelId || null,
        };

    // 1. Auto concise Match Scores + Ranked JD Decomposition
    if (action === 'analyze' || action === 'fit_analysis') {
      const analysis = await analyzeWorkshopMatchAndJD({
        company: String(company || '').trim(),
        position: String(position || '').trim(),
        location: String(location || '').trim(),
        jobUrl: String(jobUrl || '').trim(),
        jobDescription: String(jobDescription || '').trim(),
        clientProfile: canonical,
        resumeText,
      });

      return res.status(200).json({
        action: 'analyze',
        matchSummary: analysis.matchSummary,
        jdDecomposition: analysis.jdDecomposition,
        mode: analysis.mode,
        resumeSource,
        activePrompt,
        clientInfo: {
          fullName: canonical.fullName,
          email: canonical.email,
          phone: canonical.phone,
          linkedinUrl: canonical.linkedinUrl,
          currentLocation: canonical.currentLocation,
        },
      });
    }

    // 2. Tailor / Improve Resume using latest deployed Prompt Engineering prompt
    if (action === 'resume' || action === 'improve') {
      if (!resumeText && !String(currentResumeText || '').trim()) {
        throw new PortalApiError(
          400,
          'This client has no uploaded or tailored resume text available yet.'
        );
      }

      const generated = await generateTailoredResumeText({
        sourceResumeText: resumeText || currentResumeText,
        company: String(company || '').trim(),
        position: String(position || '').trim(),
        location: String(location || '').trim(),
        jobUrl: String(jobUrl || '').trim(),
        jobDescription: String(jobDescription || '').trim(),
        clientContext: {
          name: canonical.fullName || 'Client',
          currentLocation: canonical.currentLocation,
          targetRoles: canonical.targetRoles,
          targetMarkets: canonical.targetMarkets,
          preferredLocations: canonical.preferredLocations,
          targetIndustries: canonical.targetIndustries,
          specialization: canonical.specialization,
          workArrangement: canonical.workType,
          employmentType: canonical.employmentType,
          linkedinUrl: canonical.linkedinUrl,
          portfolioUrl: canonical.portfolioUrl,
        },
        mode: action === 'improve' ? 'improve' : 'generate',
        currentResumeText: String(currentResumeText || ''),
        auditFeedback,
        managedPrompt,
        modelId: managedPrompt?.modelId || null,
      });

      return res.status(200).json({
        action,
        resumeText: generated.resumeText,
        model: generated.model,
        provider: generated.provider,
        activePrompt,
        clientInfo: {
          fullName: canonical.fullName,
          email: canonical.email,
          phone: canonical.phone,
          linkedinUrl: canonical.linkedinUrl,
          currentLocation: canonical.currentLocation,
        },
      });
    }

    // 3. Assumed-Declined Nit-Picky Audit
    if (action === 'audit') {
      const targetResume = String(currentResumeText || resumeText || '').trim();
      if (!targetResume) {
        throw new PortalApiError(400, 'Generate or load a tailored resume before auditing.');
      }

      const audit = runDeterministicNitPickyAudit({
        company: String(company || '').trim(),
        position: String(position || '').trim(),
        jobDescription: String(jobDescription || '').trim(),
        tailoredResumeText: targetResume,
      });

      return res.status(200).json({
        action: 'audit',
        atsAudit: audit,
        atsScore: audit.atsScore,
      });
    }

    throw new PortalApiError(400, 'Unsupported workshop action.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Chief workshop API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run workshop action right now.' : error.message,
    });
  }
}
