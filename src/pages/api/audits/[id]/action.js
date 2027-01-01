import { PortalApiError, requirePortalProfile } from '../../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const { profile, supabase } = await requirePortalProfile(req);
    const { action, notes, auditorUserId } = req.body || {};
    const reason = String(notes || '').trim();
    if (!['assign', 'raise_query', 'request_correction', 'escalate'].includes(action) || reason.length > 5000) {
      throw new PortalApiError(400, 'Choose an audit action and use up to 5,000 characters.');
    }
    const { data, error } = await supabase.rpc('act_on_audit', {
      p_id: req.query.id, p_actor: profile.id, p_action: action, p_notes: reason,
      p_assignee: action === 'assign' ? auditorUserId || null : null,
    });
    if (error) {
      const status = { '42501': 403, '22023': 400, '22P02': 400, P0002: 404 }[error.code] || 500;
      throw new PortalApiError(status, error.code === '22023' ? error.message : 'Cannot perform this audit action.');
    }
    return res.status(200).json(data);
  } catch (error) {
    const status = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(status).json({ error: status === 500 ? 'Could not save the audit and its history.' : error.message });
  }
}
