import { targetFields } from '../../../../../lib/supabase/fields.js';
import { listAssignments } from '../../../../../lib/applicants/autoAssign';
import { ApiError, requireAdmin } from '../../../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile: adminProfile, supabase } = await requireAdmin(req);
    const applicantId = String(
      Array.isArray(req.query.id) ? req.query.id[0] : req.query.id || ''
    ).trim();

    if (!applicantId) {
      throw new ApiError(400, 'Applicant ID is required.');
    }

    const { data: applicant, error: appErr } = await supabase
      .from('applicants')
      .select('*')
      .eq('id', applicantId)
      .single();

    if (appErr || !applicant) {
      throw new ApiError(404, 'Applicant not found.');
    }

    if (req.method === 'POST') {
      const { action } = req.body || {};

      if (action === 'assign_line_manager') {
        const chiefUserId = String(req.body?.chiefUserId || '').trim();

        await supabase
          .from('chief_applicant_assignments')
          .delete()
          .eq('applicant_id', applicant.id);

        if (chiefUserId) {
          const { error: insertErr } = await supabase
            .from('chief_applicant_assignments')
            .insert({
              chief_user_id: chiefUserId,
              applicant_id: applicant.id,
              assigned_by: adminProfile.id,
            });
          if (insertErr) {
            throw new ApiError(500, 'Unable to assign line manager.');
          }
        }

        return res.status(200).json({
          message: chiefUserId
            ? 'Line manager assigned successfully.'
            : 'Line manager removed.',
        });
      }

      if (action === 'escalate_flag') {
        const title = String(req.body?.title || '').trim();
        const description = String(req.body?.description || '').trim();
        const severity = ['low', 'medium', 'high', 'critical'].includes(req.body?.severity)
          ? req.body.severity
          : 'high';
        const clientId = req.body?.clientId || null;

        if (!title) {
          throw new ApiError(400, 'Escalation title is required.');
        }

        const { data: chiefAssign } = await supabase
          .from('chief_applicant_assignments')
          .select('chief_user_id')
          .eq('applicant_id', applicant.id)
          .maybeSingle();

        const { error: escErr } = await supabase
          .from('chief_applicant_escalations')
          .insert({
            chief_user_id: chiefAssign?.chief_user_id || adminProfile.id,
            applicant_id: applicant.id,
            client_id: clientId,
            title,
            description: description || null,
            severity,
            status: 'open',
          });

        if (escErr) {
          throw new ApiError(500, 'Unable to log escalation.');
        }

        return res.status(201).json({
          message: 'Escalation logged for Chief Applicant & Owner review.',
        });
      }

      throw new ApiError(400, 'Unsupported hub action.');
    }

    // GET full Command Hub observability & relationship graph
    const [
      { data: applicantProfile },
      { data: chiefAssignment },
      { data: chiefProfiles },
      { data: clientAssignments },
      { data: allClients },
      { data: applications },
    ] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, email, phone, account_status, created_at')
        .eq('id', applicant.user_id)
        .single(),
      supabase
        .from('chief_applicant_assignments')
        .select('id, chief_user_id')
        .eq('applicant_id', applicant.id)
        .maybeSingle(),
      supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('role', 'chief_applicant')
        .eq('account_status', 'active')
        .order('full_name', { ascending: true }),
      listAssignments(supabase, applicant.id).throwOnError(),
      supabase
        .from('clients')
        .select('id, user_id, plan, status, priority, application_limit, applications_completed, interviews, resume_path')
        .order('created_at', { ascending: false })
        .throwOnError(),
      supabase
        .from('applications')
        .select('id, client_id, company, position, status, created_at')
        .eq('created_by', applicant.user_id)
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

    const clientUserIds = [...new Set((allClients || []).map((c) => c.user_id).filter(Boolean))];
    const { data: targets } = await supabase.from('client_applicant_targets')
      .select(targetFields).eq('applicant_id', applicant.id).throwOnError();
    const assignedClientIds = (clientAssignments || []).map((a) => a.client_id);

    const [{ data: clientProfiles }, { data: changeFlags }, { data: subscriptions }] =
      await Promise.all([
        clientUserIds.length > 0
          ? supabase.from('profiles').select('id, full_name, email').in('id', clientUserIds)
          : { data: [] },
        assignedClientIds.length > 0
          ? supabase
              .from('client_change_flags')
              .select('id, client_id, change_type, summary, acknowledged_by_applicant, created_at')
              .in('client_id', assignedClientIds)
              .eq('acknowledged_by_applicant', false)
          : { data: [] },
        assignedClientIds.length > 0
          ? supabase
              .from('client_subscriptions')
              .select('client_id, status, current_period_start, current_period_end')
              .in('client_id', assignedClientIds)
          : { data: [] },
      ]);

    const clientProfileMap = new Map((clientProfiles || []).map((p) => [p.id, p]));
    const clientById = new Map((allClients || []).map((c) => [c.id, c]));
    const subByClientId = new Map((subscriptions || []).map((s) => [s.client_id, s]));
    const flagsByClientId = new Map();
    (changeFlags || []).forEach((f) => {
      const list = flagsByClientId.get(f.client_id) || [];
      list.push(f);
      flagsByClientId.set(f.client_id, list);
    });

    const chiefMap = new Map((chiefProfiles || []).map((c) => [c.id, c]));
    const lineManager = chiefAssignment?.chief_user_id
      ? chiefMap.get(chiefAssignment.chief_user_id) || null
      : null;

    const assignedClients = (clientAssignments || [])
      .map((assign) => {
        const c = clientById.get(assign.client_id);
        if (!c) return null;
        const p = clientProfileMap.get(c.user_id);
        const sub = subByClientId.get(c.id);
        const cFlags = flagsByClientId.get(c.id) || [];
        const completed = Number(c.applications_completed || 0);
        const limit = Number(c.application_limit || 0);
        const pct = limit > 0 ? Math.round((completed / limit) * 100) : 0;
        return {
          id: c.id,
          fullName: p?.full_name || 'Client',
          email: p?.email || '',
          plan: c.plan || 'standard',
          status: c.status || 'active',
          priority: c.priority || 'high',
          completed,
          limit,
          completionRate: pct,
          interviews: Number(c.interviews || 0),
          targetApplications: Number(targets.find(t => t.client_id === c.id && t.period_start === sub?.current_period_start)?.application_target || 0),
          subscriptionStatus: sub?.status || 'active',
          periodEnd: sub?.current_period_end || null,
          unreviewedChanges: cFlags.length,
        };
      })
      .filter(Boolean);

    const availableClients = (allClients || []).map((c) => {
      const p = clientProfileMap.get(c.user_id);
      return {
        id: c.id,
        fullName: p?.full_name || 'Client',
        email: p?.email || '',
        plan: c.plan || 'standard',
        status: c.status || 'active',
        isAssigned: assignedClientIds.includes(c.id),
      };
    });

    const appList = applications || [];
    const todayKey = new Date().toISOString().slice(0, 10);
    const todayCount = appList.filter(
      (a) => String(a.created_at || '').slice(0, 10) === todayKey
    ).length;
    const interviewCount = appList.filter((a) =>
      ['Interview Scheduled', 'Offer Received'].includes(a.status)
    ).length;
    const dailyTarget = Number(applicant.daily_target || applicant.active_tasks || 10);
    const interviewConversion =
      appList.length > 0 ? Math.round((interviewCount / appList.length) * 100) : 0;

    // Auto-compute operational flags for escalation / attention
    const autoFlags = [];
    if (!lineManager) {
      autoFlags.push({
        id: 'no-line-manager',
        scope: 'applicant',
        severity: 'medium',
        title: 'No Line Manager Assigned',
        detail: 'Assign a Chief Applicant line manager for supervision and quality reviews.',
      });
    }
    if (assignedClients.length === 0) {
      autoFlags.push({
        id: 'no-clients',
        scope: 'applicant',
        severity: 'medium',
        title: 'No Clients Assigned Yet',
        detail: 'Assign one or more active clients so this applicant can begin submitting applications.',
      });
    }
    if (
      (applicant.availability === 'inactive' || applicantProfile?.account_status !== 'active') &&
      assignedClients.length > 0
    ) {
      autoFlags.push({
        id: 'unavailable-with-clients',
        scope: 'applicant',
        severity: 'critical',
        title: 'Unavailable Applicant Holding Active Clients',
        detail: `This applicant is marked ${applicant.availability === 'inactive' ? 'inactive' : 'unavailable'} while assigned to ${assignedClients.length} client(s). Reassign or check in immediately.`,
      });
    }
    if (assignedClients.length > 0 && todayCount === 0 && dailyTarget > 0) {
      autoFlags.push({
        id: 'zero-today',
        scope: 'applicant',
        severity: 'high',
        title: '0 Applications Logged Today',
        detail: `Daily target is ${dailyTarget}, with 0 submissions recorded today so far.`,
      });
    }

    assignedClients.forEach((client) => {
      if (client.unreviewedChanges > 0) {
        autoFlags.push({
          id: `client-change-${client.id}`,
          scope: 'client',
          clientId: client.id,
          severity: 'high',
          title: `${client.fullName} Updated Profile / Resume`,
          detail: `${client.unreviewedChanges} unreviewed client update(s) require applicant attention before applying.`,
        });
      }
      if (client.subscriptionStatus === 'grace_period' || client.status === 'paused') {
        autoFlags.push({
          id: `client-sub-${client.id}`,
          scope: 'client',
          clientId: client.id,
          severity: 'high',
          title: `${client.fullName} Service Status: ${client.subscriptionStatus === 'grace_period' ? 'Grace Period' : 'Paused'}`,
          detail: 'Review client billing / account status before continuing submissions.',
        });
      }
    });

    return res.status(200).json({
      applicant: {
        id: applicant.id,
        userId: applicant.user_id,
        fullName: applicantProfile?.full_name || 'Applicant',
        email: applicantProfile?.email || '',
        phone: applicantProfile?.phone || '',
        accountStatus: applicantProfile?.account_status || 'active',
        availability: applicant.availability,
        dailyTarget,
        assignedTeam: applicant.assigned_team || '',
        qualityRating: Number(applicant.quality_rating || 0),
        completionRate: Number(applicant.completion_rate || 0),
      },
      lineManager: lineManager
        ? { id: lineManager.id, fullName: lineManager.full_name, email: lineManager.email }
        : null,
      chiefApplicants: (chiefProfiles || []).map((c) => ({
        id: c.id,
        fullName: c.full_name,
        email: c.email,
      })),
      assignedClients,
      availableClients,
      analytics: {
        totalApplications: appList.length,
        todayApplications: todayCount,
        dailyTarget,
        todayProgressPercent: dailyTarget > 0 ? Math.min(100, Math.round((todayCount / dailyTarget) * 100)) : 0,
        interviews: interviewCount,
        interviewConversion,
        recentApplications: appList.slice(0, 8),
      },
      autoFlags,
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Applicant hub API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load applicant command hub.' : error.message,
    });
  }
}
