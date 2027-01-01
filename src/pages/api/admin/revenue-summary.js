import { readAll, readProfiles } from '../../../lib/supabase/readAll';
import { ApiError, requireAdminOrOwner } from '../../../lib/auth/requireAdmin';
import { CLIENT_PLAN_OPTIONS } from '../../../shared/config/clientPlans';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requireAdminOrOwner(req);

    const [{ data: subscriptions, error: subErr }, { data: clients }] = await Promise.all([
      readAll(supabase
        .from('client_subscriptions')
        .select('id, client_id, plan, monthly_price_cents, currency, status, current_period_start, current_period_end, grace_period_ends_at, last_renewed_at, paused_at').order('id')),
      readAll(supabase
        .from('clients')
        .select('id, user_id, plan, status, application_limit, applications_completed').order('id')),
    ]);

    if (subErr) {
      throw new ApiError(500, 'Unable to load subscription revenue data.');
    }

    const userIds = [...new Set((clients || []).map((c) => c.user_id).filter(Boolean))];
    const { data: profiles } =
      userIds.length > 0
        ? await readProfiles(supabase, userIds)
        : { data: [] };
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
    const clientMap = new Map((clients || []).map((c) => [c.id, c]));

    const subList = subscriptions || [];
    const activeSubs = subList.filter((s) => ['active', 'grace_period'].includes(s.status));
    const pausedSubs = subList.filter((s) => s.status === 'paused');
    const cancelledSubs = subList.filter((s) => s.status === 'cancelled');

    const mrrCents = activeSubs.reduce((sum, sub) => {
      const price = Number(sub.monthly_price_cents || 0);
      return sum + (sub.plan === 'quarterly' ? Math.round(price / 3) : price);
    }, 0);

    const churnRate =
      subList.length > 0
        ? Number((((pausedSubs.length + cancelledSubs.length) / subList.length) * 100).toFixed(1))
        : 0;

    const today = new Date().toISOString().slice(0, 10);
    const in14Days = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const renewalsDueSoon = activeSubs.filter(
      (s) => s.current_period_end && s.current_period_end >= today && s.current_period_end <= in14Days
    ).length;

    const planBreakdown = CLIENT_PLAN_OPTIONS.map((plan) => {
      const matching = subList.filter((s) => s.plan === plan.value);
      const activeCount = matching.filter((s) => ['active', 'grace_period'].includes(s.status)).length;
      return {
        plan: plan.value,
        label: plan.label,
        price: plan.price,
        applicationLimit: plan.applicationLimit,
        totalSubscribers: matching.length,
        activeSubscribers: activeCount,
        monthlyRevenueCents: matching.filter(s => ['active','grace_period'].includes(s.status))
          .reduce((sum,s) => sum + Math.round(s.monthly_price_cents / (s.plan === 'quarterly' ? 3 : 1)), 0),
      };
    });

    const records = subList.map((sub) => {
      const client = clientMap.get(sub.client_id);
      const prof = client ? profileMap.get(client.user_id) : null;
      return {
        id: sub.id,
        clientId: sub.client_id,
        clientName: prof?.full_name || 'Client',
        clientEmail: prof?.email || '',
        plan: sub.plan,
        priceCents: Number(sub.monthly_price_cents || 0),
        status: sub.status,
        currentPeriodEnd: sub.current_period_end,
        lastRenewedAt: sub.last_renewed_at,
      };
    });

    return res.status(200).json({
      billingMode: 'manual', collectedCents: null,
      summary: {
        mrrCents,
        activeSubscriptions: activeSubs.length,
        pausedSubscriptions: pausedSubs.length,
        cancelledSubscriptions: cancelledSubs.length,
        churnRate,
        renewalsDueSoon,
      },
      planBreakdown,
      subscriptions: records,
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load revenue summary.' : error.message,
    });
  }
}
