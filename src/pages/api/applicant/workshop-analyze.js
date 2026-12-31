import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { extractResumeTextFromUrl } from '../../../lib/ai/extractResumeText';
import { resolveTailoredResumePrompt } from '../../../lib/ai/resolveTailoredResumePrompt';
import { resolveCanonicalClientProfile } from '../../../lib/clients/buildCanonicalClientProfile';
import { analyzeWorkshopMatchAndJD } from '../../../lib/ai/workshopIntelligence';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    const allowedRoles = ['applicant', 'admin', 'owner', 'operations', 'chief_applicant'];
    if (!allowedRoles.includes(profile.role)) {
      throw new PortalApiError(403, 'You do not have access to Workshop analysis.');
    }

    const {
      clientId = '',
      draftId = '',
      company = '',
      position = '',
      location = '',
      jobUrl = '',
      jobDescription = '',
    } = req.body || {};

    if (!clientId) {
      throw new PortalApiError(400, 'Select a client first.');
    }

    const cleanJd = String(jobDescription || '').trim();
    if (cleanJd.length < 40) {
      throw new PortalApiError(400, 'Paste a job description (at least 40 characters) to analyze.');
    }

    // Verify assignment when called by an Applicant
    if (profile.role === 'applicant') {
      const { data: applicant } = await supabase
        .from('applicants')
        .select('id')
        .eq('user_id', profile.id)
        .maybeSingle();

      if (!applicant) {
        throw new PortalApiError(404, 'Applicant record not found.');
      }

      const { data: assignment } = await supabase
        .from('client_applicant_assignments')
        .select('client_id')
        .eq('applicant_id', applicant.id)
        .eq('client_id', clientId)
        .maybeSingle();

      if (!assignment) {
        throw new PortalApiError(403, 'This client is not assigned to you.');
      }
    }

    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select(
        'id, user_id, resume_path, tailored_resume_path, tailored_resume_text, gender, address, state_province, disability, veteran, linkedin_url, portfolio_url, main_folder_url, resume_folder_url, tracking_sheet_url, status, updated_at'
      )
      .eq('id', clientId)
      .single();

    if (clientError || !client) {
      throw new PortalApiError(404, 'Client could not be found.');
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

    // Prefer Client's Tailored Master Resume text, then extract from tailored/original file
    let resumeText = String(client.tailored_resume_text || '').trim();
    let resumeSource = resumeText ? 'tailored' : 'none';

    if (!resumeText) {
      const targetPath = client.tailored_resume_path || client.resume_path;
      if (targetPath) {
        resumeSource = client.tailored_resume_path ? 'tailored' : 'original';
        try {
          const { data: signed } = await supabase.storage
            .from('client-resumes')
            .createSignedUrl(targetPath, 120);
          if (signed?.signedUrl) {
            resumeText = await extractResumeTextFromUrl({
              url: signed.signedUrl,
              path: targetPath,
            });
          }
        } catch (err) {
          console.warn('Workshop resume extraction warning:', err?.message || err);
        }
      }
    }

    const analysis = await analyzeWorkshopMatchAndJD({
      company: String(company || '').trim(),
      position: String(position || '').trim(),
      location: String(location || '').trim(),
      jobUrl: String(jobUrl || '').trim(),
      jobDescription: cleanJd,
      clientProfile: canonical,
      resumeText,
      telemetry: {
        userId: profile.id,
        userRole: profile.role,
        clientId,
        workflow: 'jd_decomposition',
      },
    });

    // Persist on draft if draftId provided
    if (draftId) {
      await supabase
        .from('application_drafts')
        .update({
          jd_decomposition: analysis.jdDecomposition,
          match_summary: analysis.matchSummary,
        })
        .eq('id', draftId);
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

    return res.status(200).json({
      matchSummary: analysis.matchSummary,
      jdDecomposition: analysis.jdDecomposition,
      mode: analysis.mode,
      resumeSource,
      activePrompt,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Workshop analyze API error:', error);
    }
    return res.status(statusCode).json({
      error:
        statusCode >= 500
          ? 'Unable to analyze job description right now.'
          : error.message,
    });
  }
}
