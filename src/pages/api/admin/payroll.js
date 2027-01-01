import { ApiError, requireOwner } from '../../../lib/auth/requireAdmin';

function period(input) {
  const start = String(input?.from || '').trim() || null;
  const end = String(input?.to || '').trim() || null;
  for (const date of [start,end]) {
    if (date && (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0,10) !== date)) throw new ApiError(400, 'Invalid payroll date.');
  }
  if (start && end && start > end) throw new ApiError(400, 'Choose an end date on or after the start date.');
  return { p_from:start, p_to:end, p_zone: process.env.PAYROLL_TIME_ZONE || 'America/Detroit' };
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    // Strictly Owner-only financial/payroll endpoint
    const { profile, supabase } = await requireOwner(req);

    if (req.method === 'GET') {
      const bounds = period(req.query);
      const { data, error } = await supabase.rpc('staff_ledger', bounds);
      if (error || !data?.rates) throw new ApiError(500, 'Payroll unavailable.');
      const rows = data.staffEarnings;
      const total = key => rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
      return res.status(200).json({
        ...data, from: bounds.p_from || '', to: bounds.p_to || '', zone: bounds.p_zone,
        summary: {
          staffCount: rows.length, totalEstimatedCents: total('estimatedTotalCents'),
          totalNetDueCents: total('netDueCents'), totalPaidCents: data.totalPaidCents,
          pendingPayoutsCount: rows.filter(row => row.netDueCents > 0).length,
          overlap: rows.some(row => row.overlap),
        },
      });
    }

    if (req.method === 'PATCH' && req.body?.updateRates) {
      const r = req.body.rates || {};
      if (Object.values(r).some(x => !Number.isSafeInteger(Number(x)) || Number(x)<0)) {
        throw new ApiError(400, 'Enter nonnegative rates in whole cents.');
      }
      const { data: saved, error } = await supabase
        .from('payroll_rates')
        .upsert(
          {
            id: 'default',
            applicant_per_application_cents: Math.max(0, Number(r.applicant_per_application_cents ?? 200)),
            linker_per_verified_link_cents: Math.max(0, Number(r.linker_per_verified_link_cents ?? 50)),
            auditor_per_audit_cents: Math.max(0, Number(r.auditor_per_audit_cents ?? 150)),
            chief_applicant_monthly_bonus_cents: Math.max(0, Number(r.chief_applicant_monthly_bonus_cents ?? 15000)),
            updated_by: profile.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();
      if (error) throw new ApiError(500, 'Unable to update payroll rates.');
      return res.status(200).json({ message: 'Payroll rates saved.', rates: saved });
    }

    if (req.method === 'POST') {
      const bounds = period(req.body);
      const { staffUserId, overrideTotalCents } = req.body || {};
      if (!bounds.p_from || !bounds.p_to || !staffUserId || !Number.isSafeInteger(overrideTotalCents)) {
        throw new ApiError(400, 'Apply a pay period and select an outstanding balance.');
      }
      const { data, error } = await supabase.rpc('record_staff_payment', {
        ...bounds, p_actor: profile.id, p_staff: staffUserId, p_expected: overrideTotalCents,
        p_notes: String(req.body.notes || '').slice(0,1000),
      }).single();
      if (error?.code === '22023') throw new ApiError(409, error.message);
      if (error) throw new ApiError(500, 'Unable to record payout.');
      return res.status(201).json({ message: 'Manual payment recorded.', payout:data });
    }

    throw new ApiError(400, 'Invalid payroll request.');
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or update payroll.' : error.message,
    });
  }
}
