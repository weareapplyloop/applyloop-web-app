import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';
import { runFreeAiThreeLensBenchmark } from '../../../../lib/ai/freeAiThreeLensBenchmark';

const ALLOWED_ROLES = [
  'applicant',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'operations',
  'admin',
  'owner',
];

/**
 * POST /api/applications/[id]/score
 * Runs zero-cost Free Local AI (Ollama) + deterministic 3-lens scoring
 * (ATS >= 90, Recruiter, Hiring Manager) and persists scores on `public.applications`.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!ALLOWED_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'Staff access is required to run resume benchmarking.');
    }

    const applicationId = String(req.query.id || '').trim();
    if (!applicationId) {
      throw new PortalApiError(400, 'Application ID is required.');
    }

    const { data: app, error } = await supabase
      .from('applications')
      .select('id, client_id, company, position, job_details, tailored_resume_text')
      .eq('id', applicationId)
      .maybeSingle();

    if (error || !app) {
      throw new PortalApiError(404, 'Application not found.');
    }

    const jdText = Array.isArray(app.job_details)
      ? app.job_details.join('\n')
      : String(app.job_details || '');

    const benchmark = await runFreeAiThreeLensBenchmark({
      supabase,
      resumeText: app.tailored_resume_text || '',
      jobDescription: jdText,
      company: app.company || '',
      position: app.position || '',
      preferFreeLocal: true,
      telemetry: {
        userId: profile.id,
        userRole: profile.role,
        clientId: app.client_id || null,
        workflow: 'three_lens_free_ai_benchmark',
      },
    });

    await supabase
      .from('applications')
      .update({
        ats_score: benchmark.atsScore,
        recruiter_score: benchmark.recruiterScore,
        hiring_manager_score: benchmark.hiringManagerScore,
        scoring_summary: benchmark,
        scoring_source: benchmark.scoringSource || 'deterministic',
        scored_at: new Date().toISOString(),
      })
      .eq('id', app.id);

    return res.status(200).json({ benchmark });
  } catch (err) {
    const statusCode = err instanceof PortalApiError ? err.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to score application right now.' : err.message,
    });
  }
}
