import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';
import {
  requireApplicantDraftContext,
  serializeApplicationDraft,
  verifyAssignedClient,
} from '../../../../../lib/applicants/applicationDrafts';
import { extractResumeTextFromUrl } from '../../../../../lib/ai/extractResumeText';
import { resolveActiveLlmConfig, runLlmCompletion } from '../../../../../lib/ai/llmClient';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { applicant, profile, supabase } = await requireApplicantDraftContext(req);
    const { data: draft } = await supabase.from('application_drafts').select('*')
      .eq('id', req.query.id).eq('applicant_id', applicant.id)
      .in('status', ['active','ready_to_apply']).maybeSingle().throwOnError();
    if (!draft) throw new PortalApiError(404, 'No editable draft found.');
    await verifyAssignedClient({ supabase, applicantId: applicant.id, clientId: draft.client_id });
    for (const [field, column] of [['company','company'],['position','position'],['jobDescription','job_description']]) {
      if (req.body?.[field] != null && String(req.body[field]).trim() !== draft[column].trim()) {
        throw new PortalApiError(409, 'Save the job changes before generating a letter.');
      }
    }
    const activeLlm = await resolveActiveLlmConfig({ supabase });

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

    let coverLetterText = '';
    let model = activeLlm?.model || 'applyloop-cover-letter-template';

    if (activeLlm) {
      const completion = await runLlmCompletion({
        supabase,
        temperature: 0.4,
        maxTokens: 1200,
        telemetry: {
          userId: profile?.id || null,
          userRole: profile?.role || 'applicant',
          clientId: draft.client_id,
          workflow: 'cover_letter',
        },
        systemPrompt:
          'You write concise, authentic, tailored cover letters for job applicants. Never invent employers, metrics, degrees, certifications, or contact details not present in the provided resume. Keep it to 3-4 crisp paragraphs ready to submit.',
        userPrompt: [
          `Candidate: ${clientProfile?.full_name || 'Candidate'}`,
          `Target Company: ${company}`,
          `Target Role: ${position}`,
          `Job Description:\n${jobDescription.slice(0, 6000)}`,
          `Candidate Resume:\n${(sourceResumeText || 'No resume text extracted.').slice(0, 8000)}`,
        ].join('\n\n'),
      });
      coverLetterText = String(completion?.text || '').trim();
      model = completion?.model || model;
    } else {
      const candidateName = clientProfile?.full_name || 'Candidate';
      coverLetterText = [
        `Dear ${company} Hiring Team,`,
        `I am writing to express my strong interest in the ${position} opportunity at ${company}. Based on my background and hands-on experience outlined in my resume, I am excited about contributing directly to your team's goals.`,
        `Throughout my career, I have delivered measurable outcomes across cross-functional initiatives that closely align with the core priorities described in your role. I thrive in collaborative environments where precision, ownership, and continuous improvement drive results.`,
        `Thank you for your time and consideration. I welcome the opportunity to discuss how my experience can add immediate value as your next ${position}.`,
        `Sincerely,\n${candidateName}`,
      ].join('\n\n');
    }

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
      .eq('updated_at', draft.updated_at)
      .in('status', ['active','ready_to_apply'])
      .eq('applicant_id', applicant.id)
      .select('*')
      .maybeSingle();

    if (updateError) throw new PortalApiError(500, 'The letter could not be saved.');
    if (!updatedDraft) throw new PortalApiError(409, 'Draft changed. Refresh before generating again.');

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
