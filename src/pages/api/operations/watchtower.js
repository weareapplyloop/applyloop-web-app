import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { analyzeOperationsIntegrity } from '../../../lib/operations/analyzeOperationsIntegrity';

const ALLOWED_ROLES = [
  'operations',
  'admin',
  'owner',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
];

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!ALLOWED_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'You do not have access to the Operations Watchtower.');
    }

    const windowDays = Math.max(0, Math.min(365, Number(req.query.days ?? 30)));
    const sinceIso =
      windowDays > 0
        ? new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    // Zero text blobs: rely on indexed hash & persisted 3-lens score columns so 5,000+ rows load in <150ms
    let appsQuery = supabase
      .from('applications')
      .select(
        [
          'id',
          'client_id',
          'created_by',
          'company',
          'position',
          'location',
          'status',
          'applied_at',
          'created_at',
          'job_url',
          'proof_snapshot_path',
          'proof_snapshot_name',
          'proof_snapshot_hash',
          'resume_content_hash',
          'drive_snapshot_url',
          'ats_score',
          'recruiter_score',
          'hiring_manager_score',
        ].join(', ')
      )
      .order('applied_at', { ascending: false })
      .limit(5000);

    if (sinceIso) {
      appsQuery = appsQuery.gte('applied_at', sinceIso);
    }

    const [
      { data: clients },
      { data: subscriptions },
      { data: applications },
      { data: jobRequests },
      { data: drafts },
      { data: assignments },
      { data: applicants },
      { data: profiles },
    ] = await Promise.all([
      supabase
        .from('clients')
        .select('id, user_id, plan, status, application_limit, applications_completed, allow_static_resume, created_at')
        .order('created_at', { ascending: false })
        .then((r) =>
          r.error
            ? supabase
                .from('clients')
                .select('id, user_id, plan, status, application_limit, applications_completed, created_at')
                .order('created_at', { ascending: false })
            : r
        ),
      supabase
        .from('client_subscriptions')
        .select('id, client_id, status, current_period_end, ends_at')
        .limit(1000)
        .then((r) => (r.error ? { data: [] } : r)),
      appsQuery,
      supabase
        .from('client_job_requests')
        .select('id, client_id, status, created_at')
        .limit(1000)
        .then((r) => (r.error ? { data: [] } : r)),
      supabase
        .from('application_drafts')
        .select('id, client_id, applicant_id, created_at, updated_at')
        .limit(500)
        .then((r) => (r.error ? { data: [] } : r)),
      supabase
        .from('client_applicant_assignments')
        .select('client_id, applicant_id')
        .limit(1000),
      supabase
        .from('applicants')
        .select('id, user_id')
        .limit(500),
      supabase
        .from('profiles')
        .select('id, full_name, email, role')
        .limit(1000),
    ]);

    const applicantsById = new Map((applicants || []).map((a) => [a.id, a]));
    const profilesById = new Map((profiles || []).map((p) => [p.id, p]));

    const report = analyzeOperationsIntegrity({
      clients: clients || [],
      subscriptions: subscriptions || [],
      applications: applications || [],
      jobRequests: jobRequests || [],
      drafts: drafts || [],
      assignments: assignments || [],
      applicantsById,
      profilesById,
    });

    return res.status(200).json({
      ...report,
      windowDays,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Operations watchtower API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load Operations Watchtower right now.' : error.message,
    });
  }
}
