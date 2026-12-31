import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

async function getSupervisedApplicantIds(supabase, chiefUserId) {
  const { data: rows } = await supabase
    .from('chief_applicant_assignments')
    .select('applicant_id')
    .eq('chief_user_id', chiefUserId);

  const ids = (rows || []).map((r) => r.applicant_id).filter(Boolean);
  if (ids.length > 0) return ids;

  // Fallback: all active applicants if chief has no explicit scoping rows yet
  const { data: allApplicants } = await supabase
    .from('applicants')
    .select('id')
    .eq('status', 'active')
    .limit(50);
  return (allApplicants || []).map((a) => a.id);
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    const applicantIds = await getSupervisedApplicantIds(supabase, profile.id);

    if (req.method === 'GET') {
      const [{ data: applicants }, { data: assignments }, { data: clients }] =
        await Promise.all([
          applicantIds.length > 0
            ? supabase
                .from('applicants')
                .select('id, user_id, daily_target, availability_status, status')
                .in('id', applicantIds)
            : { data: [] },
          applicantIds.length > 0
            ? supabase
                .from('client_applicant_assignments')
                .select('id, client_id, applicant_id, target_applications, status, created_at')
                .in('applicant_id', applicantIds)
            : { data: [] },
          supabase
            .from('clients')
            .select('id, user_id, plan, status, priority, application_limit, applications_completed, interviews, resume_path, tailored_resume_path, tailored_resume_url')
            .order('created_at', { ascending: false })
            .limit(100),
        ]);

      const userIds = [
        ...new Set([
          ...(applicants || []).map((a) => a.user_id),
          ...(clients || []).map((c) => c.user_id),
        ].filter(Boolean)),
      ];

      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const formattedApplicants = (applicants || []).map((a) => ({
        id: a.id,
        userId: a.user_id,
        name: profileMap.get(a.user_id)?.full_name || 'Applicant',
        email: profileMap.get(a.user_id)?.email || '',
        dailyTarget: Number(a.daily_target || 0),
        availability: a.availability_status || 'available',
      }));

      const applicantById = new Map(formattedApplicants.map((a) => [a.id, a]));
      const assignmentByClient = new Map();
      (assignments || []).forEach((row) => {
        const list = assignmentByClient.get(row.client_id) || [];
        list.push({
          id: row.id,
          applicantId: row.applicant_id,
          applicantName: applicantById.get(row.applicant_id)?.name || 'Applicant',
          targetApplications: Number(row.target_applications || 0),
          status: row.status || 'active',
        });
        assignmentByClient.set(row.client_id, list);
      });

      const formattedClients = (clients || []).map((c) => {
        const p = profileMap.get(c.user_id);
        const clientAssignments = assignmentByClient.get(c.id) || [];
        const completed = Number(c.applications_completed || 0);
        const limit = Number(c.application_limit || 0);
        return {
          id: c.id,
          userId: c.user_id,
          name: p?.full_name || 'Client',
          email: p?.email || '',
          plan: c.plan || 'standard',
          status: c.status || 'active',
          priority: c.priority || 'medium',
          applicationsCompleted: completed,
          applicationLimit: limit,
          completionRate: limit > 0 ? Math.round((completed / limit) * 100) : 0,
          interviews: Number(c.interviews || 0),
          hasResume: Boolean(c.resume_path || c.tailored_resume_path || c.tailored_resume_url),
          hasTailoredResume: Boolean(c.tailored_resume_path || c.tailored_resume_url),
          tailoredResumeUrl: c.tailored_resume_url || '',
          assignments: clientAssignments,
          assignedApplicantNames: clientAssignments.map((a) => a.applicantName),
        };
      });

      return res.status(200).json({
        applicants: formattedApplicants,
        clients: formattedClients,
        summary: {
          totalClients: formattedClients.length,
          assignedClients: formattedClients.filter((c) => c.assignments.length > 0).length,
          totalApplications: formattedClients.reduce((sum, c) => sum + c.applicationsCompleted, 0),
          avgCompletionRate:
            formattedClients.length > 0
              ? Math.round(
                  formattedClients.reduce((sum, c) => sum + c.completionRate, 0) /
                    formattedClients.length
                )
              : 0,
          highPriorityClients: formattedClients.filter((c) => c.priority === 'high').length,
        },
      });
    }

    const { clientId, applicantId, targetApplications = 50 } = req.body || {};
    if (!clientId || !applicantId) {
      throw new PortalApiError(400, 'Select both a client and an applicant.');
    }

    if (profile.role === 'chief_applicant' && !applicantIds.includes(applicantId)) {
      throw new PortalApiError(403, 'You can only assign clients to applicants in your team.');
    }

    const { data: saved, error: assignError } = await supabase
      .from('client_applicant_assignments')
      .upsert(
        {
          client_id: clientId,
          applicant_id: applicantId,
          target_applications: Math.max(1, Number(targetApplications || 50)),
        },
        { onConflict: 'client_id,applicant_id' }
      )
      .select('id, client_id, applicant_id, target_applications')
      .single();

    if (assignError || !saved) {
      throw new PortalApiError(500, 'Unable to assign client to applicant.');
    }

    return res.status(200).json({
      message: 'Client assignment updated.',
      assignment: saved,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or update client assignments.' : error.message,
    });
  }
}
