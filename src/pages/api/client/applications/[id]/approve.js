import { requirePortalProfile, PortalApiError } from '../../../../../lib/auth/requirePortalProfile';
import { reviewSubmission } from '../../../../../lib/applications/reviewSubmission';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (profile.role !== 'user_client') throw new PortalApiError(403, 'Client access required.');
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(req.query.id)) {
      throw new PortalApiError(400, 'Invalid application ID.');
    }
    const action = req.body?.action ?? 'approve_client';
    if (!['approve_client', 'client_changes'].includes(action)) throw new PortalApiError(400, 'Invalid decision.');
    const approval = await reviewSubmission(supabase, profile.id, req.query.id, action, req.body?.notes, req.body?.round ?? 0);
    return res.status(200).json({ approval });
  } catch (error) {
    const status = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(status).json({ error: status === 500 ? 'Unable to save your decision.' : error.message });
  }
}
