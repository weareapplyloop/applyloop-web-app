import { ApiError, requireAdmin } from '../../../lib/auth/requireAdmin';
import {
  buildAutoSchedulePlan,
  buildGoogleCalendarUrl,
  buildOnboardingCallEmail,
} from '../../../lib/onboarding/onboardingScheduler';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireAdmin(req);

    if (req.method === 'GET') {
      const [{ data: clients }, { data: steps }] = await Promise.all([
        supabase
          .from('clients')
          .select('id, user_id, plan, status, created_at')
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('client_onboarding_steps')
          .select(
            'id, client_id, step_key, step_order, label, status, completed_at, scheduled_at, meeting_url, calendar_invite_sent_at, invite_email_sent_at, notes'
          )
          .order('step_order', { ascending: true })
          .limit(4000),
      ]);

      const clientList = clients || [];
      const userIds = [...new Set(clientList.map((c) => c.user_id).filter(Boolean))];
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
          : { data: [] };

      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
      const clientMap = new Map(
        clientList.map((c) => {
          const p = profileMap.get(c.user_id);
          return [
            c.id,
            {
              id: c.id,
              userId: c.user_id,
              name: p?.full_name || 'Client',
              email: p?.email || '',
              plan: c.plan || 'standard',
              status: c.status || 'active',
              createdAt: c.created_at,
            },
          ];
        })
      );

      const stepsByClient = new Map();
      const nowMs = Date.now();
      const upcomingCalls = [];
      const overdueCalls = [];

      (steps || []).forEach((st) => {
        const cInfo = clientMap.get(st.client_id);
        if (!cInfo) return;
        const arr = stepsByClient.get(st.client_id) || [];
        arr.push(st);
        stepsByClient.set(st.client_id, arr);

        if (st.scheduled_at && st.status !== 'completed' && st.status !== 'skipped') {
          const ts = new Date(st.scheduled_at).getTime();
          const emailDraft = buildOnboardingCallEmail({
            clientName: cInfo.name,
            stepLabel: st.label,
            scheduledAt: st.scheduled_at,
            meetingUrl: st.meeting_url || '',
          });
          const item = {
            stepId: st.id,
            clientId: st.client_id,
            clientName: cInfo.name,
            clientEmail: cInfo.email,
            stepKey: st.step_key,
            stepOrder: st.step_order,
            label: st.label,
            status: st.status,
            scheduledAt: st.scheduled_at,
            meetingUrl: st.meeting_url || '',
            calendarInviteSentAt: st.calendar_invite_sent_at || null,
            inviteEmailSentAt: st.invite_email_sent_at || null,
            notes: st.notes || '',
            googleCalendarUrl: buildGoogleCalendarUrl({
              title: `ApplyLoop — ${st.label} (${cInfo.name})`,
              startIso: st.scheduled_at,
              details: emailDraft.body,
              location: st.meeting_url || 'Online Call',
              guestEmail: cInfo.email,
            }),
            emailSubject: emailDraft.subject,
            emailBody: emailDraft.body,
          };

          if (ts < nowMs) {
            overdueCalls.push(item);
          } else {
            upcomingCalls.push(item);
          }
        }
      });

      upcomingCalls.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
      overdueCalls.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

      const clientSummaries = clientList.map((c) => {
        const info = clientMap.get(c.id);
        const cSteps = stepsByClient.get(c.id) || [];
        const completedCount = cSteps.filter((s) => s.status === 'completed').length;
        const scheduledCount = cSteps.filter((s) => Boolean(s.scheduled_at)).length;
        const nextStep =
          cSteps.find((s) => s.status !== 'completed' && s.status !== 'skipped') || null;
        return {
          ...info,
          totalSteps: cSteps.length || 13,
          completedSteps: completedCount,
          scheduledSteps: scheduledCount,
          percentComplete: cSteps.length > 0 ? Math.round((completedCount / cSteps.length) * 100) : 0,
          nextStepLabel: nextStep?.label || 'Completed',
          nextScheduledAt: nextStep?.scheduled_at || null,
        };
      });

      return res.status(200).json({
        summary: {
          totalClients: clientSummaries.length,
          upcomingCallsCount: upcomingCalls.length,
          overdueCallsCount: overdueCalls.length,
          scheduledClientsCount: clientSummaries.filter((c) => c.scheduledSteps > 0).length,
          avgCompletionPct:
            clientSummaries.length > 0
              ? Math.round(
                  clientSummaries.reduce((sum, c) => sum + c.percentComplete, 0) /
                    clientSummaries.length
                )
              : 0,
        },
        upcomingCalls,
        overdueCalls,
        clients: clientSummaries,
      });
    }

    if (req.method === 'POST') {
      const action = String(req.body?.action || 'auto_schedule_client');
      const startDate = req.body?.startDate ? new Date(req.body.startDate) : new Date();
      const defaultMeetingUrl = String(req.body?.meetingUrl || '').trim();

      const targetClientIds =
        action === 'auto_schedule_all'
          ? ((await supabase.from('clients').select('id').eq('status', 'active').limit(200)).data || []).map(
              (c) => c.id
            )
          : [String(req.body?.clientId || '').trim()].filter(Boolean);

      if (targetClientIds.length === 0) {
        throw new ApiError(400, 'Select a client to auto-schedule.');
      }

      const plan = buildAutoSchedulePlan(startDate);
      let updatedCount = 0;

      for (const cid of targetClientIds) {
        const { data: existingSteps } = await supabase
          .from('client_onboarding_steps')
          .select('id, step_key, status, scheduled_at')
          .eq('client_id', cid);

        const stepByKey = new Map((existingSteps || []).map((s) => [s.step_key, s]));

        for (const item of plan) {
          const row = stepByKey.get(item.stepKey);
          if (!row) continue;
          if (row.status === 'completed' || row.status === 'skipped') continue;
          if (row.scheduled_at && !req.body?.overwriteExisting) continue;

          const { error: updErr } = await supabase
            .from('client_onboarding_steps')
            .update({
              scheduled_at: item.scheduledAt,
              ...(defaultMeetingUrl ? { meeting_url: defaultMeetingUrl } : {}),
              update_source: 'calendar',
              updated_by: profile.id,
            })
            .eq('id', row.id);

          if (!updErr) updatedCount += 1;
        }
      }

      return res.status(200).json({
        message: `Auto-scheduled ${updatedCount} onboarding call${updatedCount === 1 ? '' : 's'} across ${targetClientIds.length} client${targetClientIds.length === 1 ? '' : 's'}.`,
        updatedCount,
      });
    }

    // PATCH: Update individual onboarding step date, meeting URL, status, or mark calendar/email sent
    const {
      stepId,
      scheduledAt,
      meetingUrl,
      status,
      notes,
      markCalendarSent = false,
      markEmailSent = false,
    } = req.body || {};

    if (!stepId) {
      throw new ApiError(400, 'stepId is required.');
    }

    const patch = {
      updated_by: profile.id,
      update_source: 'calendar',
    };
    if (scheduledAt !== undefined) {
      patch.scheduled_at = scheduledAt ? new Date(scheduledAt).toISOString() : null;
    }
    if (meetingUrl !== undefined) {
      patch.meeting_url = String(meetingUrl || '').trim() || null;
    }
    if (status && ['not_started', 'in_progress', 'completed', 'skipped'].includes(status)) {
      patch.status = status;
      patch.completed_at = status === 'completed' ? new Date().toISOString() : null;
    }
    if (notes !== undefined) {
      patch.notes = String(notes || '').trim() || null;
    }
    if (markCalendarSent) {
      patch.calendar_invite_sent_at = new Date().toISOString();
    }
    if (markEmailSent) {
      patch.invite_email_sent_at = new Date().toISOString();
    }

    const { data: updated, error: patchErr } = await supabase
      .from('client_onboarding_steps')
      .update(patch)
      .eq('id', stepId)
      .select('*')
      .single();

    if (patchErr || !updated) {
      throw new ApiError(500, 'Unable to update onboarding appointment.');
    }

    return res.status(200).json({ message: 'Onboarding step updated.', step: updated });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to manage onboarding schedule.' : error.message,
    });
  }
}
