import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { extractResumeTextFromUrl } from '../../../lib/ai/extractResumeText';

const HF_CHAT_URL = 'https://router.huggingface.co/v1/chat/completions';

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

    const hfToken = String(process.env.HF_TOKEN || '').trim();
    if (!hfToken) {
      throw new PortalApiError(
        503,
        'AI Workshop is unavailable because HF_TOKEN is not configured.'
      );
    }

    const { clientId, action = 'fit_analysis', company = '', position = '', jobDescription = '' } =
      req.body || {};

    if (!clientId || !String(jobDescription || '').trim()) {
      throw new PortalApiError(400, 'Select a client and paste a job description.');
    }

    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select('id, user_id, resume_path')
      .eq('id', clientId)
      .single();

    if (clientError || !client) {
      throw new PortalApiError(404, 'Client not found.');
    }

    const { data: clientProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', client.user_id)
      .maybeSingle();

    let resumeText = '';
    if (client.resume_path) {
      const { data: signed } = await supabase.storage
        .from('client-resumes')
        .createSignedUrl(client.resume_path, 120);
      if (signed?.signedUrl) {
        resumeText = await extractResumeTextFromUrl(signed.signedUrl, client.resume_path);
      }
    }

    const model = process.env.HF_MODEL || 'openai/gpt-oss-120b:groq';
    const systemPrompt =
      action === 'resume'
        ? 'Tailor the candidate resume to the job description without inventing employers, credentials, or metrics. Return clean formatted resume text.'
        : action === 'cover_letter'
          ? 'Write a concise, authentic 3-4 paragraph cover letter grounded strictly in the candidate resume and job description.'
          : 'Analyze candidate fit for the job description. Return strict JSON: {"fitScore":0-100,"atsScore":0-100,"verdict":"Strong Match|Moderate Match|Low Match","matchedSkills":["..."],"missingSkills":["..."],"summary":"..."}';

    const response = await fetch(HF_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hfToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: action === 'fit_analysis' ? 0.2 : 0.4,
        max_tokens: 1800,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              `Candidate: ${clientProfile?.full_name || 'Candidate'}`,
              company ? `Company: ${company}` : '',
              position ? `Role: ${position}` : '',
              `Job Description:\n${String(jobDescription).slice(0, 6000)}`,
              `Resume:\n${(resumeText || 'No resume uploaded yet.').slice(0, 8000)}`,
            ]
              .filter(Boolean)
              .join('\n\n'),
          },
        ],
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new PortalApiError(
        502,
        payload?.error?.message || payload?.error || 'AI provider request failed.'
      );
    }

    const content = String(payload?.choices?.[0]?.message?.content || '').trim();

    if (action === 'fit_analysis') {
      let parsed = null;
      try {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
      } catch {
        parsed = null;
      }
      return res.status(200).json({
        action,
        model,
        analysis: parsed || {
          fitScore: 75,
          atsScore: 75,
          verdict: 'Review Summary',
          matchedSkills: [],
          missingSkills: [],
          summary: content,
        },
      });
    }

    return res.status(200).json({
      action,
      model,
      output: content,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run workshop AI action right now.' : error.message,
    });
  }
}
