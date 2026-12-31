import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { buildAuditAnalytics } from '../../../lib/audits/buildAuditAnalytics';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner', 'operations', 'chief_applicant'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    const daysParam = Number(req.query?.days ?? 30);
    const windowDays = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : 0;
    const sinceIso =
      windowDays > 0 ? new Date(Date.now() - windowDays * 86400000).toISOString() : null;

    let auditsQuery = supabase
      .from('application_audits')
      .select(
        'id, application_id, auditor_user_id, status, ai_scan_score, audit_notes, escalation_reason, correction_notes, created_at, updated_at, applications(id, company, position, applicant_user_id, client_user_id, status)'
      )
      .order('updated_at', { ascending: false })
      .limit(1000);

    let appsQuery = supabase
      .from('applications')
      .select(
        'id, company, position, status, applicant_user_id, client_user_id, ats_score, recruiter_score, hiring_manager_score, proof_snapshot_path, resume_content_hash, tailored_resume_text, job_description, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(5000);

    let complaintsQuery = supabase
      .from('client_complaints')
      .select('id, client_id, applicant_id, application_id, subject, description, severity, status, findings, resolution_notes, created_at, resolved_at')
      .order('created_at', { ascending: false })
      .limit(500);

    let escalationsQuery = supabase
      .from('chief_applicant_escalations')
      .select('id, client_id, applicant_id, title, description, severity, status, created_at')
      .order('created_at', { ascending: false })
      .limit(500);

    if (sinceIso) {
      auditsQuery = auditsQuery.gte('updated_at', sinceIso);
      appsQuery = appsQuery.gte('created_at', sinceIso);
      complaintsQuery = complaintsQuery.gte('created_at', sinceIso);
      escalationsQuery = escalationsQuery.gte('created_at', sinceIso);
    }

    const [
      { data: audits },
      { data: applications },
      { data: complaints },
      { data: escalations },
      { data: ratings },
      { data: clients },
      { data: applicants },
      { data: assignments },
      { data: teamAuditors },
    ] = await Promise.all([
      auditsQuery,
      appsQuery,
      complaintsQuery,
      escalationsQuery,
      supabase
        .from('applicant_client_ratings')
        .select('id, client_id, applicant_id, rating, note, created_at, updated_at')
        .limit(500),
      supabase
        .from('clients')
        .select('id, user_id, status, allow_static_resume')
        .limit(500),
      supabase
        .from('applicants')
        .select('id, user_id, work_email, availability')
        .limit(500),
      supabase
        .from('client_applicant_assignments')
        .select('client_id, applicant_id, status')
        .limit(1000),
      supabase
        .from('profiles')
        .select('id, full_name, email, role')
        .in('role', ['team_auditor', 'chief_auditor'])
        .eq('account_status', 'active'),
    ]);

    const auditList = audits || [];
    const appList = applications || [];
    const clientList = clients || [];
    const applicantList = applicants || [];

    const userIds = [
      ...new Set(
        [
          ...auditList.flatMap((a) => [
            a.auditor_user_id,
            a.applications?.applicant_user_id,
            a.applications?.client_user_id,
          ]),
          ...appList.flatMap((a) => [a.applicant_user_id, a.client_user_id]),
          ...clientList.map((c) => c.user_id),
          ...applicantList.map((a) => a.user_id),
        ].filter(Boolean)
      ),
    ];

    const { data: profiles } =
      userIds.length > 0
        ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
        : { data: [] };
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

    const computed = buildAuditAnalytics({
      audits: auditList,
      applications: appList,
      complaints: complaints || [],
      escalations: escalations || [],
      ratings: ratings || [],
      clients: clientList,
      applicants: applicantList,
      profiles: profiles || [],
      assignments: assignments || [],
    });

    const teamQualityScores = computed.applicantIssues
      .filter((item) => item.hasAudits || item.totalApps > 0)
      .map((item) => ({
        applicantUserId: item.applicantUserId,
        name: item.name,
        email: item.email,
        totalAudits: item.totalAudits,
        passed: item.passed,
        revisions: item.revisions,
        escalations: item.escalations,
        passRate: item.passRate,
        avgAts: item.avgAts,
        complaintsCount: item.complaintsCount,
        riskLevel: item.riskLevel,
      }))
      .sort((a, b) => b.passRate - a.passRate);

    const reviews = auditList.map((a) => ({
      id: a.id,
      applicationId: a.application_id,
      company: a.applications?.company || 'Application',
      position: a.applications?.position || '',
      clientName: profileMap.get(a.applications?.client_user_id)?.full_name || 'Client',
      applicantName: profileMap.get(a.applications?.applicant_user_id)?.full_name || 'Applicant',
      auditorName: profileMap.get(a.auditor_user_id)?.full_name || 'Unassigned',
      status: a.status,
      aiScore: a.ai_scan_score,
      notes: a.audit_notes || '',
      updatedAt: a.updated_at,
    }));

    return res.status(200).json({
      windowDays,
      summary: computed.summary,
      scoreBenchmarks: computed.scoreBenchmarks,
      applicantIssues: computed.applicantIssues,
      clientComplaintsTracker: computed.clientComplaintsTracker,
      issueCategories: computed.issueCategories,
      weeklyTrend: computed.weeklyTrend,
      recentIncidents: computed.recentIncidents,
      reviews,
      teamQualityScores,
      auditors: (teamAuditors || []).map((t) => ({
        id: t.id,
        name: t.full_name,
        email: t.email,
        role: t.role,
      })),
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load audit analytics.' : error.message,
    });
  }
}
