import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const STAFF_ROLES = new Set([
  'applicant',
  'chief_applicant',
  'admin',
  'owner',
  'operations',
  'team_auditor',
  'chief_auditor',
  'linker',
  'prompt_engineer',
]);

/**
 * Cross-staff Deadlines & Escalations feed.
 * Accessible to ALL staff roles (Applicants, Chief Applicants, Admin, Owner,
 * Operations, Team/Chief Auditors, Linkers, Prompt Engineers) — strictly BLOCKED for Clients.
 */
export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    if (!STAFF_ROLES.has(profile.role)) {
      throw new PortalApiError(
        403,
        'Escalations and internal deadlines are restricted to ApplyLoop staff.'
      );
    }

    if (req.method === 'GET') {
      const [{ data: escalations, error: escErr }, { data: subscriptions }, { data: clients }] =
        await Promise.all([
          supabase
            .from('chief_applicant_escalations')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(60),
          supabase
            .from('client_subscriptions')
            .select('id, client_id, plan, status, current_period_end')
            .in('status', ['active', 'grace_period'])
            .order('current_period_end', { ascending: true })
            .limit(30),
          supabase
            .from('clients')
            .select('id, user_id, plan, status, priority, applications_completed, application_limit'),
        ]);

      if (escErr) {
        throw new PortalApiError(500, 'Unable to load escalations.');
      }

      const clientMap = new Map((clients || []).map((c) => [c.id, c]));
      const applicantIds = [
        ...new Set((escalations || []).map((e) => e.applicant_id).filter(Boolean)),
      ];
      const { data: applicantRows } =
        applicantIds.length > 0
          ? await supabase.from('applicants').select('id, user_id').in('id', applicantIds)
          : { data: [] };
      const appUserById = new Map((applicantRows || []).map((a) => [a.id, a.user_id]));

      const userIds = [
        ...new Set(
          [
            ...(escalations || []).map((e) => e.chief_user_id),
            ...(clients || []).map((c) => c.user_id),
            ...(applicantRows || []).map((a) => a.user_id),
          ].filter(Boolean)
        ),
      ];

      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, role').in('id', userIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const items = (escalations || []).map((e) => {
        const client = e.client_id ? clientMap.get(e.client_id) : null;
        const appUserId = e.applicant_id ? appUserById.get(e.applicant_id) : null;
        const creator = profileMap.get(e.chief_user_id);
        return {
          id: e.id,
          title: e.title,
          description: e.description || '',
          dueDate: e.due_date || '',
          severity: e.severity || 'medium',
          status: e.status || 'open',
          resolutionNotes: e.resolution_notes || '',
          clientId: e.client_id || null,
          clientName: client ? profileMap.get(client.user_id)?.full_name || 'Client' : '',
          applicantId: e.applicant_id || null,
          applicantName: appUserId ? profileMap.get(appUserId)?.full_name || 'Applicant' : '',
          createdByName: creator?.full_name || 'Staff',
          createdByRole: creator?.role || 'chief_applicant',
          createdAt: e.created_at,
        };
      });

      const deadlines = (subscriptions || []).map((sub) => {
        const client = clientMap.get(sub.client_id);
        const used = Number(client?.applications_completed || 0);
        const limit = Number(client?.application_limit || 0);
        const dueMs = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
        const daysLeft = Number.isNaN(dueMs)
          ? null
          : Math.ceil((dueMs - Date.now()) / (1000 * 60 * 60 * 24));
        const atRisk =
          sub.status === 'grace_period' ||
          (daysLeft !== null && daysLeft <= 7 && limit > 0 && used / limit < 0.75);
        return {
          id: sub.id,
          clientId: sub.client_id,
          clientName: client ? profileMap.get(client.user_id)?.full_name || 'Client' : 'Client',
          plan: sub.plan || client?.plan || 'standard',
          dueDate: sub.current_period_end || '',
          daysLeft,
          progress: `${used}/${limit}`,
          atRisk,
        };
      });

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).json({
        escalations: items,
        deadlines,
        summary: {
          openEscalations: items.filter((i) =>
            ['open', 'monitoring', 'escalated_to_owner'].includes(i.status)
          ).length,
          criticalCount: items.filter(
            (i) =>
              ['open', 'monitoring', 'escalated_to_owner'].includes(i.status) &&
              ['high', 'critical'].includes(i.severity)
          ).length,
          atRiskDeadlines: deadlines.filter((d) => d.atRisk).length,
        },
      });
    }

    if (req.method === 'POST') {
      const title = String(req.body?.title || '').trim();
      if (!title) throw new PortalApiError(400, 'Escalation title is required.');

      const { data: created, error } = await supabase
        .from('chief_applicant_escalations')
        .insert({
          chief_user_id: profile.id,
          client_id: req.body?.clientId || null,
          applicant_id: req.body?.applicantId || null,
          title,
          description: String(req.body?.description || '').trim() || null,
          due_date: req.body?.dueDate || null,
          severity: ['low', 'medium', 'high', 'critical'].includes(req.body?.severity)
            ? req.body.severity
            : 'high',
          status:
            req.body?.status === 'escalated_to_owner' ? 'escalated_to_owner' : 'open',
        })
        .select('*')
        .single();

      if (error || !created) {
        throw new PortalApiError(500, 'Unable to create escalation.');
      }

      return res.status(201).json({
        message: 'Escalation created and flagged to all ApplyLoop staff (hidden from Clients).',
        escalation: created,
      });
    }

    const { id, status, resolutionNotes } = req.body || {};
    if (!id || !['open', 'monitoring', 'resolved', 'escalated_to_owner'].includes(status)) {
      throw new PortalApiError(400, 'Valid escalation ID and status are required.');
    }

    const { data: updated, error } = await supabase
      .from('chief_applicant_escalations')
      .update({
        status,
        ...(resolutionNotes !== undefined
          ? { resolution_notes: String(resolutionNotes || '').trim() }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new PortalApiError(500, 'Unable to update escalation.');
    }

    return res.status(200).json({ escalation: updated });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load escalations.' : error.message,
    });
  }
}
