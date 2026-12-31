import { requirePromptEngineer } from '../../../../../lib/auth/requirePromptEngineer';
import { extractResumeTextFromUrl } from '../../../../../lib/ai/extractResumeText';
import { resolveCanonicalClientProfile } from '../../../../../lib/clients/buildCanonicalClientProfile';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requirePromptEngineer(req);
    const clientId = String(req.query.clientId || '').trim();
    const requestedSource = String(req.query.source || 'tailored').toLowerCase() === 'original'
      ? 'original'
      : 'tailored';

    if (!clientId) {
      return res.status(400).json({ error: 'Client ID is required.' });
    }

    const { data: client, error: clientErr } = await supabase
      .from('clients')
      .select(
        'id, user_id, resume_path, tailored_resume_path, tailored_resume_url, tailored_resume_text, gender, address, state_province, disability, veteran, linkedin_url, portfolio_url, status, updated_at'
      )
      .eq('id', clientId)
      .maybeSingle();

    if (clientErr || !client) {
      return res.status(404).json({ error: 'Client could not be found.' });
    }

    const [{ data: profileRow }, { data: onboardingRow }] = await Promise.all([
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
    ]);

    const canonical = resolveCanonicalClientProfile({
      profile: profileRow,
      client,
      onboarding: onboardingRow,
    });

    const hasTailoredResume = Boolean(
      String(client.tailored_resume_text || '').trim() ||
        client.tailored_resume_path ||
        client.tailored_resume_url
    );
    const hasOriginalResume = Boolean(client.resume_path);

    let resumeText = '';
    let sourceUsed = requestedSource;

    const extractFromPath = async (path) => {
      if (!path) return '';
      const { data: signed } = await supabase.storage
        .from('client-resumes')
        .createSignedUrl(path, 180);
      if (!signed?.signedUrl) return '';
      return extractResumeTextFromUrl({ url: signed.signedUrl, path });
    };

    if (requestedSource === 'tailored') {
      resumeText = String(client.tailored_resume_text || '').trim();
      if (!resumeText && client.tailored_resume_path) {
        try {
          resumeText = await extractFromPath(client.tailored_resume_path);
        } catch {
          resumeText = '';
        }
      }
      if (!resumeText && client.resume_path) {
        sourceUsed = 'original_fallback';
        try {
          resumeText = await extractFromPath(client.resume_path);
        } catch {
          resumeText = '';
        }
      }
    } else if (client.resume_path) {
      try {
        resumeText = await extractFromPath(client.resume_path);
      } catch {
        resumeText = '';
      }
    }

    return res.status(200).json({
      clientId: client.id,
      clientName: canonical.fullName || 'Client',
      sourceUsed,
      hasTailoredResume,
      hasOriginalResume,
      tailoredResumeUrl: client.tailored_resume_url || '',
      resumeText: String(resumeText || '').trim(),
      clientContext: {
        name: canonical.fullName,
        currentLocation: canonical.currentLocation,
        targetRoles: canonical.targetRoles,
        targetIndustries: canonical.targetIndustries,
        specialization: canonical.specialization,
        workArrangement: canonical.workType,
      },
    });
  } catch (error) {
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load Client resume.' : error.message,
    });
  }
}
