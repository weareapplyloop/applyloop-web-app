import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';
import { getClientPlan } from '../../../shared/config/clientPlans';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    await requireClient(req);

    const planKey = String(req.body?.plan || '').trim().toLowerCase();
    const selectedPlan = getClientPlan(planKey);
    if (!selectedPlan) {
      throw new ApiError(400, 'Select a valid subscription plan.');
    }

    return res.status(200).json({
      mode: 'manual', ready: false, plan: selectedPlan,
      message: 'The ApplyLoop team handles renewals. Contact support to change your plan.',
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to start checkout right now.' : error.message,
    });
  }
}
