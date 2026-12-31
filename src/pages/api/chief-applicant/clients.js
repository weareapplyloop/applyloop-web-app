import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { getChiefApplicantScope } from '../../../lib/auth/chiefApplicantScope';

async function ensureApplicantRowForUser(supabase, userId, email, createdBy) {
  const { data: existing } = await supabase
    .from('applicants')
    .select('id, user_id, availability, active_tasks')
    .eq('user_id', userId)
    .maybeSingle();

  if (existing) return existing;

  const { data: created, error } = await supabase
    .from('applicants')
    .insert({
      user_id: userId,
      work_email: email || null,
      availability: 'available',
      active_tasks: 10,
      completed_tasks: 0,
      quality_rating: 0,
      completion_rate: 0,
      created_by: createdBy || userId,
    })
    .select('id, user_id, availability, active_tasks')
    .single();

  if (error || !created) {
    throw new PortalApiError(
      500,
      'Unable to prepare your applicant assignment profile.'
    );
  }
  return created;
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    if (req.method === 'GET') {
      const [
        { data: chiefTeamLinks },
        { data: allApplicants, error: appErr },
        { data: allAssignments, error: assignErr },
        { data: clients, error: clientsErr },
      ] = await Promise.all([
        supabase
          .from('chief_applicant_assignments')
          .select('applicant_id')
          .eq('chief_user_id', profile.id)
          .eq('is_active', true),
        supabase
          .from('applicants')
          .select('id, user_id, availability, active_tasks, completed_tasks, quality_rating, completion_rate')
          .order('created_at', { ascending: false }),
        supabase
          .from('client_applicant_assignments')
          .select('id, client_id, applicant_id, assigned_by, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('clients')
          .select(
            'id, user_id, plan, status, priority, application_limit, applications_completed, interviews, resume_path, tailored_resume_path, tailored_resume_url'
          )
          .order('created_at', { ascending: false })
          .limit(150),
      ]);

      if (appErr || assignErr || clientsErr) {
        console.error('Chief clients GET error:', { appErr, assignErr, clientsErr });
        throw new PortalApiError(500, 'Unable to load client assignments.');
      }

      const supervisedSet = new Set(
        (chiefTeamLinks || []).map((r) => r.applicant_id).filter(Boolean)
      );

      const userIds = [
        ...new Set(
          [
            profile.id,
            ...(allApplicants || []).map((a) => a.user_id),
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

      const applicantById = new Map();
      const formattedApplicants = (allApplicants || [])
        .map((a) => {
          const p = profileMap.get(a.user_id);
          const item = {
            id: a.id,
            userId: a.user_id,
            name: p?.full_name || 'Applicant',
            email: p?.email || '',
            role: p?.role || 'applicant',
            accountStatus: p?.account_status || 'active',
            dailyTarget: Number(a.active_tasks || 0),
            availability: a.availability || 'available',
            isSupervised: supervisedSet.size === 0 || supervisedSet.has(a.id),
            isSelf: a.user_id === profile.id,
          };
          applicantById.set(a.id, item);
          return item;
        })
        .filter((a) => a.accountStatus === 'active');

      // Always include a self-assign option for Chief Applicant at top of dropdown
      // When role is chief_applicant and supervised team exists, restrict assignable dropdown to supervised team + self
      const selfApplicant = formattedApplicants.find((a) => a.isSelf) || null;
      const scopedPeers =
        profile.role === 'chief_applicant' && supervisedSet.size > 0
          ? formattedApplicants.filter((a) => !a.isSelf && supervisedSet.has(a.id))
          : formattedApplicants.filter((a) => !a.isSelf);
      const assignableApplicants = [
        {
          id: selfApplicant ? selfApplicant.id : 'self',
          userId: profile.id,
          name: `${profile.full_name || 'Myself'} (Self — Chief Applicant)`,
          email: profile.email || '',
          availability: 'available',
          isSelf: true,
        },
        ...scopedPeers,
      ];

      // Map ALL assignments per client so every assigned applicant shows reliably
      const assignmentByClient = new Map();
      (allAssignments || []).forEach((row) => {
        const appInfo = applicantById.get(row.applicant_id);
        const list = assignmentByClient.get(row.client_id) || [];
        list.push({
          id: row.id,
          applicantId: row.applicant_id,
          applicantName: appInfo?.isSelf
            ? `${appInfo.name} (Chief)`
            : appInfo?.name || 'Applicant',
          isSelf: Boolean(appInfo?.isSelf),
          createdAt: row.created_at,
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
          assignedToSelf: clientAssignments.some((a) => a.isSelf),
        };
      });

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).json({
        applicants: assignableApplicants,
        clients: formattedClients,
        summary: {
          totalClients: formattedClients.length,
          assignedClients: formattedClients.filter((c) => c.assignments.length > 0).length,
          selfAssignedClients: formattedClients.filter((c) => c.assignedToSelf).length,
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

    if (req.method === 'DELETE') {
      const { clientId, applicantId } = req.body || {};
      if (!clientId || !applicantId) {
        throw new PortalApiError(400, 'clientId and applicantId are required.');
      }
      if (profile.role === 'chief_applicant') {
        const scope = await getChiefApplicantScope(supabase, profile.id);
        if (scope.applicantIds.size > 0 && !scope.applicantIds.has(applicantId)) {
          throw new PortalApiError(403, 'You can only remove assignments for yourself or your supervised applicants.');
        }
      }
      const { error: delErr } = await supabase
        .from('client_applicant_assignments')
        .delete()
        .eq('client_id', clientId)
        .eq('applicant_id', applicantId);

      if (delErr) {
        throw new PortalApiError(500, 'Unable to remove client assignment.');
      }
      return res.status(200).json({ message: 'Assignment removed.' });
    }

    // POST: assign client to an applicant OR to self (Chief Applicant)
    const { clientId, applicantId, assignToSelf = false } = req.body || {};
    if (!clientId) {
      throw new PortalApiError(400, 'Select a client to assign.');
    }

    let resolvedApplicantId = applicantId;
    if (assignToSelf || applicantId === 'self') {
      const selfApp = await ensureApplicantRowForUser(
        supabase,
        profile.id,
        profile.email,
        profile.id
      );
      resolvedApplicantId = selfApp.id;
    } else if (profile.role === 'chief_applicant') {
      const scope = await getChiefApplicantScope(supabase, profile.id);
      if (scope.applicantIds.size > 0 && !scope.applicantIds.has(resolvedApplicantId)) {
        throw new PortalApiError(403, 'You can only assign clients to yourself or applicants in your supervised team.');
      }
    }

    if (!resolvedApplicantId) {
      throw new PortalApiError(400, 'Select an applicant or choose Assign to Myself.');
    }

    const { error: upsertError } = await supabase
      .from('client_applicant_assignments')
      .upsert(
        {
          client_id: clientId,
          applicant_id: resolvedApplicantId,
          assigned_by: profile.id,
        },
        { onConflict: 'client_id,applicant_id' }
      );

    if (upsertError) {
      console.error('Chief assign client error:', upsertError);
      throw new PortalApiError(500, 'Unable to save client assignment.');
    }

    return res.status(200).json({
      message:
        assignToSelf || applicantId === 'self'
          ? 'Client assigned to you (Chief Applicant).'
          : 'Client assigned to applicant successfully.',
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load client assignments.' : error.message,
    });
  }
}
