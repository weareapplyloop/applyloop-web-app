import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';
import { getClientPlan } from '../../../shared/config/clientPlans';

/**
 * Stripe Checkout Placeholder Endpoint.
 * Ready to connect to Stripe Checkout Sessions once STRIPE_SECRET_KEY is configured.
 */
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

    const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
    if (!stripeConfigured) {
      return res.status(200).json({
        mode: 'placeholder',
        provider: 'stripe',
        ready: false,
        plan: selectedPlan,
        message: `Stripe checkout for the ${selectedPlan.label} plan ($${selectedPlan.price}) is currently in placeholder mode. Online payment will activate once Stripe keys are connected; until then, ApplyLoop confirms renewals manually.`,
      });
    }

    // Future Stripe Checkout Session integration point
    return res.status(501).json({
      mode: 'pending_integration',
      provider: 'stripe',
      plan: selectedPlan,
      error: 'Stripe checkout session creation is not finalized yet.',
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to start checkout right now.' : error.message,
    });
  }
}
