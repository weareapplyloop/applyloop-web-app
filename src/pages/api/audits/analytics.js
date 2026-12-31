import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    let auditsQuery = supabase
      .from('application_audits')
      .select(
        'id, application_id, auditor_user_id, status, ai_scan_score, audit_notes, created_at, updated_at, applications(id, company, position, applicant_user_id, client_user_id, status)'
      )
      .order('updated_at', { ascending: false })
      .limit(200);

    if (profile.role === 'team_auditor') {
      auditsQuery = auditsQuery.eq('auditor_user_id', profile.id);
    }

    const [{ data: audits }, { data: complaints }, { data: teamAuditors }] =
      await Promise.all([
        auditsQuery,
        supabase.from('client_complaints').select('id, status, severity, created_at').limit(100),
        supabase
          .from('profiles')
          .select('id, full_name, email, role')
          .in('role', ['team_auditor', 'chief_auditor'])
          .eq('account_status', 'active'),
      ]);

    const auditList = audits || [];
    const userIds = [
      ...new Set(
        auditList
          .flatMap((a) => [
            a.auditor_user_id,
            a.applications?.applicant_user_id,
            a.applications?.client_user_id,
          ])
          .filter(Boolean)
      ),
    ];

    const { data: profiles } =
      userIds.length > 0
        ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
        : { data: [] };
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

    const passed = auditList.filter((a) => a.status === 'passed').length;
    const pending = auditList.filter((a) => ['pending', 'in_review'].includes(a.status)).length;
    const revisionRequested = auditList.filter((a) => a.status === 'revision_requested').length;
    const escalated = auditList.filter((a) => a.status === 'escalated').length;
    const decided = passed + revisionRequested + escalated;
    const passRate = decided > 0 ? Math.round((passed / decided) * 100) : 0;

    // Aggregate per-applicant quality scores
    const byApplicant = new Map();
    auditList.forEach((a) => {
      const uid = a.applications?.applicant_user_id;
      if (!uid) return;
      const cur = byApplicant.get(uid) || {
        applicantUserId: uid,
        name: profileMap.get(uid)?.full_name || 'Applicant',
        email: profileMap.get(uid)?.email || '',
        totalAudits: 0,
        passed: 0,
        revisions: 0,
        escalations: 0,
      };
      cur.totalAudits += 1;
      if (a.status === 'passed') cur.passed += 1;
      if (a.status === 'revision_requested') cur.revisions += 1;
      if (a.status === 'escalated') cur.escalations += 1;
      byApplicant.set(uid, cur);
    });

    const teamQualityScores = Array.from(byApplicant.values())
      .map((item) => ({
        ...item,
        passRate: item.totalAudits > 0 ? Math.round((item.passed / item.totalAudits) * 100) : 0,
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
      summary: {
        totalAudits: auditList.length,
        pending,
        passed,
        revisionRequested,
        escalated,
        passRate,
        openComplaints: (complaints || []).filter((c) => c.status !== 'resolved').length,
      },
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
