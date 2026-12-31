import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    if (req.method === 'GET') {
      const [{ data: escalations }, { data: subscriptions }] = await Promise.all([
        supabase
          .from('chief_applicant_escalations')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('client_subscriptions')
          .select('id, client_id, plan, status, current_period_end, clients(user_id, applications_completed, application_limit)')
          .in('status', ['active', 'grace_period'])
          .order('current_period_end', { ascending: true })
          .limit(30),
      ]);

      const userIds = (subscriptions || [])
        .map((s) => s.clients?.user_id)
        .filter(Boolean);
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name').in('id', userIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p.full_name]));

      const upcomingDeadlines = (subscriptions || []).map((sub) => {
        const used = Number(sub.clients?.applications_completed || 0);
        const limit = Number(sub.clients?.application_limit || 0);
        const remaining = Math.max(0, limit - used);
        return {
          id: sub.id,
          clientId: sub.client_id,
          clientName: profileMap.get(sub.clients?.user_id) || 'Client',
          plan: sub.plan,
          status: sub.status,
          dueDate: sub.current_period_end,
          progress: `${used}/${limit}`,
          remaining,
          atRisk: sub.status === 'grace_period' || (limit > 0 && used / limit < 0.5),
        };
      });

      const items = (escalations || []).map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description || '',
        dueDate: e.due_date || '',
        severity: e.severity,
        status: e.status,
        resolutionNotes: e.resolution_notes || '',
        createdAt: e.created_at,
      }));

      return res.status(200).json({
        escalations: items,
        deadlines: upcomingDeadlines,
        summary: {
          openEscalations: items.filter((i) => ['open', 'monitoring'].includes(i.status)).length,
          atRiskDeadlines: upcomingDeadlines.filter((d) => d.atRisk).length,
          resolvedCount: items.filter((i) => i.status === 'resolved').length,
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
            : 'medium',
          status: 'open',
        })
        .select('*')
        .single();

      if (error || !created) {
        throw new PortalApiError(500, 'Unable to create escalation.');
      }

      return res.status(201).json({ escalation: created });
    }

    const { id, status, resolutionNotes } = req.body || {};
    if (!id || !['open', 'monitoring', 'resolved', 'escalated_to_owner'].includes(status)) {
      throw new PortalApiError(400, 'Valid escalation id and status are required.');
    }

    const { data: updated, error } = await supabase
      .from('chief_applicant_escalations')
      .update({
        status,
        resolution_notes:
          resolutionNotes !== undefined ? String(resolutionNotes || '').trim() : undefined,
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
      error: statusCode >= 500 ? 'Unable to load deadlines and escalations.' : error.message,
    });
  }
}
