import {
  PortalApiError,
  requirePortalProfile,
} from '../../lib/auth/requirePortalProfile';

const STAFF_ROLES = new Set([
  'admin',
  'owner',
  'operations',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'applicant',
]);

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!STAFF_ROLES.has(profile.role)) {
      throw new PortalApiError(403, 'Staff access is required.');
    }

    if (req.method === 'GET') {
      const requestedClientId = String(req.query.clientId || '').trim();
      const unacknowledgedOnly = req.query.unacknowledged === '1';

      let allowedClientIds = null;
      if (profile.role === 'applicant') {
        const { data: applicant } = await supabase
          .from('applicants')
          .select('id')
          .eq('user_id', profile.id)
          .maybeSingle();

        if (!applicant) {
          return res.status(200).json({ flags: [] });
        }

        const { data: assignments } = await supabase
          .from('client_applicant_assignments')
          .select('client_id')
          .eq('applicant_id', applicant.id);

        allowedClientIds = (assignments || []).map((a) => a.client_id);
        if (allowedClientIds.length === 0) {
          return res.status(200).json({ flags: [] });
        }
      }

      let query = supabase
        .from('client_change_flags')
        .select('id, client_id, client_user_id, change_type, summary, changed_fields, acknowledged_by_applicant, acknowledged_by_admin, created_at')
        .order('created_at', { ascending: false })
        .limit(50);

      if (allowedClientIds) {
        query = query.in('client_id', allowedClientIds);
      }
      if (requestedClientId) {
        query = query.eq('client_id', requestedClientId);
      }
      if (unacknowledgedOnly) {
        if (profile.role === 'applicant') {
          query = query.eq('acknowledged_by_applicant', false);
        } else {
          query = query.eq('acknowledged_by_admin', false);
        }
      }

      const { data: rows, error } = await query;
      if (error) {
        throw new PortalApiError(500, 'Unable to load client change alerts.');
      }

      const userIds = [...new Set((rows || []).map((r) => r.client_user_id).filter(Boolean))];
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const flags = (rows || []).map((row) => ({
        id: row.id,
        clientId: row.client_id,
        clientName: profileMap.get(row.client_user_id)?.full_name || 'Client',
        clientEmail: profileMap.get(row.client_user_id)?.email || '',
        changeType: row.change_type,
        summary: row.summary,
        changedFields: Array.isArray(row.changed_fields) ? row.changed_fields : [],
        acknowledgedByApplicant: Boolean(row.acknowledged_by_applicant),
        acknowledgedByAdmin: Boolean(row.acknowledged_by_admin),
        createdAt: row.created_at,
      }));

      return res.status(200).json({ flags });
    }

    const flagId = String(req.body?.flagId || '').trim();
    if (!flagId) {
      throw new PortalApiError(400, 'flagId is required.');
    }

    const patch =
      profile.role === 'applicant'
        ? { acknowledged_by_applicant: true, acknowledged_at: new Date().toISOString() }
        : { acknowledged_by_admin: true, acknowledged_at: new Date().toISOString() };

    const { error: updateErr } = await supabase
      .from('client_change_flags')
      .update(patch)
      .eq('id', flagId);

    if (updateErr) {
      throw new PortalApiError(500, 'Unable to acknowledge alert.');
    }

    return res.status(200).json({ acknowledged: true });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load client change alerts.' : error.message,
    });
  }
}
