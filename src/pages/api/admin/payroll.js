import { ApiError, requireOwner } from '../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    // Strictly Owner-only financial/payroll endpoint
    const { profile, supabase } = await requireOwner(req);

    if (req.method === 'GET') {
      const fromParam = String(req.query?.from || '').trim();
      const toParam = String(req.query?.to || '').trim();

      let appsQuery = supabase
        .from('applications')
        .select('id, created_by, applied_at, created_at')
        .limit(10000);
      let linksQuery = supabase
        .from('client_job_requests')
        .select('id, submitted_by, request_source, created_at')
        .eq('request_source', 'linker')
        .limit(10000);
      let auditsQuery = supabase
        .from('application_audits')
        .select('id, auditor_user_id, status, completed_at, updated_at')
        .eq('status', 'passed')
        .limit(10000);

      if (fromParam) {
        const fromIso = new Date(fromParam).toISOString();
        appsQuery = appsQuery.gte('applied_at', fromIso);
        linksQuery = linksQuery.gte('created_at', fromIso);
        auditsQuery = auditsQuery.gte('updated_at', fromIso);
      }
      if (toParam) {
        const toIso = new Date(toParam).toISOString();
        appsQuery = appsQuery.lte('applied_at', toIso);
        linksQuery = linksQuery.lte('created_at', toIso);
        auditsQuery = auditsQuery.lte('updated_at', toIso);
      }

      const [
        { data: ratesRow },
        { data: payouts, error: payoutsErr },
        { data: applications, error: appsErr },
        { data: jobRequests, error: linksErr },
        { data: audits, error: auditsErr },
        { data: staffProfiles, error: staffErr },
      ] = await Promise.all([
        supabase.from('payroll_rates').select('*').eq('id', 'default').maybeSingle(),
        supabase.from('payroll_payouts').select('*').order('created_at', { ascending: false }).limit(200),
        appsQuery,
        linksQuery,
        auditsQuery,
        supabase
          .from('profiles')
          .select('id, full_name, email, role')
          .in('role', ['applicant', 'linker', 'team_auditor', 'chief_auditor', 'chief_applicant'])
          .eq('account_status', 'active'),
      ]);

      if (payoutsErr || appsErr || linksErr || auditsErr || staffErr) {
        console.error('Payroll query error:', { payoutsErr, appsErr, linksErr, auditsErr, staffErr });
        throw new ApiError(500, 'Unable to compute payroll ledger.');
      }

      const rates = ratesRow || {
        applicant_per_application_cents: 200,
        linker_per_verified_link_cents: 50,
        auditor_per_audit_cents: 150,
        chief_applicant_monthly_bonus_cents: 15000,
        currency: 'USD',
      };

      const appsByUser = new Map();
      (applications || []).forEach((a) => {
        if (a.created_by) appsByUser.set(a.created_by, (appsByUser.get(a.created_by) || 0) + 1);
      });

      const linksByUser = new Map();
      (jobRequests || []).forEach((j) => {
        if (j.submitted_by) linksByUser.set(j.submitted_by, (linksByUser.get(j.submitted_by) || 0) + 1);
      });

      const auditsByUser = new Map();
      (audits || []).forEach((a) => {
        if (a.auditor_user_id) auditsByUser.set(a.auditor_user_id, (auditsByUser.get(a.auditor_user_id) || 0) + 1);
      });

      // Track already-paid totals per staff user to show net balance due
      const paidByUser = new Map();
      (payouts || []).forEach((p) => {
        if (p.status === 'paid' && p.staff_user_id) {
          paidByUser.set(
            p.staff_user_id,
            (paidByUser.get(p.staff_user_id) || 0) + Number(p.total_cents || 0)
          );
        }
      });

      const staffEarnings = (staffProfiles || []).map((staff) => {
        let units = 0;
        let rateCents = 0;
        if (staff.role === 'applicant') {
          units = appsByUser.get(staff.id) || 0;
          rateCents = Number(rates.applicant_per_application_cents || 200);
        } else if (staff.role === 'linker') {
          units = linksByUser.get(staff.id) || 0;
          rateCents = Number(rates.linker_per_verified_link_cents || 50);
        } else if (['team_auditor', 'chief_auditor'].includes(staff.role)) {
          units = auditsByUser.get(staff.id) || 0;
          rateCents = Number(rates.auditor_per_audit_cents || 150);
        } else if (staff.role === 'chief_applicant') {
          units = 1;
          rateCents = Number(rates.chief_applicant_monthly_bonus_cents || 15000);
        }
        const grossCents = units * rateCents;
        const alreadyPaidCents = paidByUser.get(staff.id) || 0;
        const netDueCents = Math.max(0, grossCents - alreadyPaidCents);
        return {
          userId: staff.id,
          name: staff.full_name,
          email: staff.email,
          role: staff.role,
          completedUnits: units,
          rateCents,
          estimatedTotalCents: grossCents,
          alreadyPaidCents,
          netDueCents,
        };
      });

      const totalEstimatedCents = staffEarnings.reduce((s, row) => s + row.estimatedTotalCents, 0);
      const totalNetDueCents = staffEarnings.reduce((s, row) => s + row.netDueCents, 0);
      const totalPaidCents = (payouts || [])
        .filter((p) => p.status === 'paid')
        .reduce((s, p) => s + Number(p.total_cents || 0), 0);

      return res.status(200).json({
        rates,
        summary: {
          staffCount: staffEarnings.length,
          totalEstimatedCents,
          totalNetDueCents,
          totalPaidCents,
          pendingPayoutsCount: staffEarnings.filter((r) => r.netDueCents > 0).length,
        },
        staffEarnings,
        payouts: payouts || [],
      });
    }

    if (req.method === 'PATCH' && req.body?.updateRates) {
      const r = req.body.rates || {};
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
      const {
        staffUserId,
        staffRole,
        completedUnits = 0,
        rateCents = 0,
        overrideTotalCents = null,
        notes = '',
      } = req.body || {};
      if (!staffUserId || !staffRole) throw new ApiError(400, 'staffUserId and staffRole are required.');
      const today = new Date().toISOString().slice(0, 10);
      const totalCents =
        overrideTotalCents !== null && Number.isFinite(Number(overrideTotalCents))
          ? Math.max(0, Math.round(Number(overrideTotalCents)))
          : Math.max(0, Number(completedUnits) * Number(rateCents));
      const { data: created, error } = await supabase
        .from('payroll_payouts')
        .insert({
          staff_user_id: staffUserId,
          staff_role: staffRole,
          period_start: today,
          period_end: today,
          completed_units: Number(completedUnits),
          rate_cents: Number(rateCents),
          total_cents: totalCents,
          status: 'paid',
          paid_at: new Date().toISOString(),
          notes: String(notes || '').trim() || null,
          created_by: profile.id,
        })
        .select('*')
        .single();
      if (error) throw new ApiError(500, 'Unable to record payout.');
      return res.status(201).json({ message: 'Payout recorded as paid.', payout: created });
    }

    throw new ApiError(400, 'Invalid payroll request.');
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or update payroll.' : error.message,
    });
  }
}
