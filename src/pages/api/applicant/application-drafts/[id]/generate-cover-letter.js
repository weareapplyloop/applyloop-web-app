import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';
import {
  requireApplicantDraftContext,
  serializeApplicationDraft,
} from '../../../../../lib/applicants/applicationDrafts';
import { extractResumeTextFromUrl } from '../../../../../lib/ai/extractResumeText';

const HF_CHAT_URL = 'https://router.huggingface.co/v1/chat/completions';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { applicant, draft, supabase } = await requireApplicantDraftContext(req);
    const hfToken = String(process.env.HF_TOKEN || '').trim();
    if (!hfToken) {
      throw new PortalApiError(
        503,
        'AI cover letter generation is unavailable because HF_TOKEN is not configured.'
      );
    }

    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select('id, user_id, resume_path')
      .eq('id', draft.client_id)
      .single();

    if (clientError || !client) {
      throw new PortalApiError(404, 'Assigned client could not be found.');
    }

    const { data: clientProfile } = await supabase
      .from('profiles')
      .select('full_name, email, phone')
      .eq('id', client.user_id)
      .maybeSingle();

    let sourceResumeText = String(draft.tailored_resume_text || '').trim();
    if (!sourceResumeText && client.resume_path) {
      const { data: signed } = await supabase.storage
        .from('client-resumes')
        .createSignedUrl(client.resume_path, 120);
      if (signed?.signedUrl) {
        sourceResumeText = await extractResumeTextFromUrl(signed.signedUrl, client.resume_path);
      }
    }

    const company = String(req.body?.company || draft.company || '').trim();
    const position = String(req.body?.position || draft.position || '').trim();
    const jobDescription = String(req.body?.jobDescription || draft.job_description || '').trim();

    if (!company || !position || !jobDescription) {
      throw new PortalApiError(
        400,
        'Company, position, and job description are required to generate a cover letter.'
      );
    }

    const model = process.env.HF_MODEL || 'openai/gpt-oss-120b:groq';
    const response = await fetch(HF_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hfToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 1200,
        messages: [
          {
            role: 'system',
            content:
              'You write concise, authentic, tailored cover letters for job applicants. Never invent employers, metrics, degrees, certifications, or contact details not present in the provided resume. Keep it to 3-4 crisp paragraphs ready to submit.',
          },
          {
            role: 'user',
            content: [
              `Candidate: ${clientProfile?.full_name || 'Candidate'}`,
              `Target Company: ${company}`,
              `Target Role: ${position}`,
              `Job Description:\n${jobDescription.slice(0, 6000)}`,
              `Candidate Resume:\n${(sourceResumeText || 'No resume text extracted.').slice(0, 8000)}`,
            ].join('\n\n'),
          },
        ],
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new PortalApiError(
        502,
        payload?.error?.message || payload?.error || 'AI provider failed to generate cover letter.'
      );
    }

    const coverLetterText = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!coverLetterText) {
      throw new PortalApiError(502, 'AI returned an empty cover letter.');
    }

    const { data: updatedDraft, error: updateError } = await supabase
      .from('application_drafts')
      .update({
        cover_letter_text: coverLetterText,
        updated_at: new Date().toISOString(),
      })
      .eq('id', draft.id)
      .eq('applicant_id', applicant.id)
      .select('*')
      .single();

    if (updateError) {
      // Even if column isn't migrated yet, still return generated text cleanly
      return res.status(200).json({
        coverLetterText,
        draft: serializeApplicationDraft(draft),
        model,
      });
    }

    return res.status(200).json({
      coverLetterText,
      draft: {
        ...serializeApplicationDraft(updatedDraft),
        coverLetterText: updatedDraft.cover_letter_text || coverLetterText,
      },
      model,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Cover letter generation error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to generate cover letter right now.' : error.message,
    });
  }
}
