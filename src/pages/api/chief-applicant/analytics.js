import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

/**
 * Live Performance Analytics endpoint for Chief Applicant (and Admin/Owner oversight).
 * Aggregates real database metrics across Applicants, Clients, Applications, Interviews,
 * and Escalations — never mock/stale data.
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    const [
      { data: supervisionRows },
      { data: applicants },
      { data: assignments },
      { data: clients },
      { data: applications },
      { data: escalations },
      { data: perfRows },
    ] = await Promise.all([
      supabase
        .from('chief_applicant_assignments')
        .select('applicant_id')
        .eq('chief_user_id', profile.id)
        .eq('is_active', true),
      supabase
        .from('applicants')
        .select('id, user_id, availability, active_tasks, completed_tasks, quality_rating, completion_rate'),
      supabase.from('client_applicant_assignments').select('client_id, applicant_id'),
      supabase
        .from('clients')
        .select('id, user_id, plan, status, priority, application_limit, applications_completed, interviews'),
      supabase
        .from('applications')
        .select('id, client_id, created_by, status, applied_at, created_at'),
      supabase
        .from('chief_applicant_escalations')
        .select('id, severity, status, created_at'),
      supabase.rpc('get_applicant_performance').then((r) => r, () => ({ data: [] })),
    ]);

    const supervisedIds = new Set(
      (supervisionRows || []).map((r) => r.applicant_id).filter(Boolean)
    );

    // Include supervised applicants + Chief's own applicant record (if self-assigned)
    // If Chief has no explicit supervision links yet, show all active applicants for visibility
    const scopedApplicants = (applicants || []).filter(
      (a) =>
        supervisedIds.size === 0 ||
        supervisedIds.has(a.id) ||
        a.user_id === profile.id
    );

    const userIds = [
      ...new Set(
        [
          ...scopedApplicants.map((a) => a.user_id),
          ...(clients || []).map((c) => c.user_id),
        ].filter(Boolean)
      ),
    ];

    const { data: profiles } =
      userIds.length > 0
        ? await supabase
            .from('profiles')
            .select('id, full_name, email, role, account_status')
            .in('id', userIds)
        : { data: [] };
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
    const perfMap = new Map((perfRows || []).map((r) => [r.applicant_id, r]));

    const clientsByApplicant = new Map();
    (assignments || []).forEach((row) => {
      const set = clientsByApplicant.get(row.applicant_id) || new Set();
      set.add(row.client_id);
      clientsByApplicant.set(row.applicant_id, set);
    });

    const appsByUser = new Map();
    const interviewsByUser = new Map();
    (applications || []).forEach((app) => {
      if (!app.created_by) return;
      appsByUser.set(app.created_by, (appsByUser.get(app.created_by) || 0) + 1);
      if (String(app.status || '').toLowerCase().includes('interview')) {
        interviewsByUser.set(
          app.created_by,
          (interviewsByUser.get(app.created_by) || 0) + 1
        );
      }
    });

    const memberMetrics = scopedApplicants.map((a) => {
      const p = profileMap.get(a.user_id);
      const rpc = perfMap.get(a.id) || {};
      const submittedCount = Math.max(
        Number(rpc.completed_tasks || 0),
        Number(a.completed_tasks || 0),
        appsByUser.get(a.user_id) || 0
      );
      const interviewsCount = interviewsByUser.get(a.user_id) || 0;
      const dailyTarget = Number(a.active_tasks || 0);
      const completionRate = Number(rpc.completion_rate ?? a.completion_rate ?? 0);
      const qualityRating = Number(rpc.quality_rating ?? a.quality_rating ?? 0);
      const ratingCount = Number(rpc.rating_count || 0);
      const assignedClientCount = (clientsByApplicant.get(a.id) || new Set()).size;

      return {
        id: a.id,
        userId: a.user_id,
        fullName: p?.full_name || 'Applicant',
        email: p?.email || '',
        roleType: p?.role === 'chief_applicant' ? 'Chief Applicant (Self)' : 'Applicant',
        accountStatus: p?.account_status || 'active',
        availability: a.availability || 'available',
        dailyTarget,
        assignedClientCount,
        completedWork: submittedCount,
        interviews: interviewsCount,
        interviewRate:
          submittedCount > 0 ? Math.round((interviewsCount / submittedCount) * 100) : 0,
        completionRate,
        qualityRating,
        ratingCount,
      };
    });

    const totalApps = (clients || []).reduce(
      (sum, c) => sum + Number(c.applications_completed || 0),
      0
    );
    const totalLimit = (clients || []).reduce(
      (sum, c) => sum + Number(c.application_limit || 0),
      0
    );
    const totalInterviews = (clients || []).reduce(
      (sum, c) => sum + Number(c.interviews || 0),
      0
    );
    const openEscalations = (escalations || []).filter((e) =>
      ['open', 'monitoring', 'escalated_to_owner'].includes(e.status)
    ).length;

    const avgCompletion =
      memberMetrics.length > 0
        ? Math.round(
            memberMetrics.reduce((sum, m) => sum + m.completionRate, 0) /
              memberMetrics.length
          )
        : 0;

    const clientProgress = (clients || []).map((c) => {
      const p = profileMap.get(c.user_id);
      const completed = Number(c.applications_completed || 0);
      const limit = Number(c.application_limit || 0);
      return {
        id: c.id,
        name: p?.full_name || 'Client',
        plan: c.plan || 'standard',
        status: c.status || 'active',
        priority: c.priority || 'medium',
        completed,
        limit,
        percent: limit > 0 ? Math.min(100, Math.round((completed / limit) * 100)) : 0,
        interviews: Number(c.interviews || 0),
      };
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json({
      summary: {
        teamMembers: memberMetrics.length,
        totalClients: clientProgress.length,
        totalApplications: Math.max(totalApps, (applications || []).length),
        totalQuota: totalLimit,
        quotaUtilization: totalLimit > 0 ? Math.round((totalApps / totalLimit) * 100) : 0,
        totalInterviews,
        interviewConversion:
          totalApps > 0 ? Math.round((totalInterviews / totalApps) * 100) : 0,
        avgCompletionRate: avgCompletion,
        openEscalations,
      },
      members: memberMetrics,
      clients: clientProgress,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Chief analytics API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load performance analytics.' : error.message,
    });
  }
}
