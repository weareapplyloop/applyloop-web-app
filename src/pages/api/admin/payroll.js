import { ApiError, requireAdmin } from '../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireAdmin(req);

    if (req.method === 'GET') {
      const [
        { data: ratesRow },
        { data: payouts },
        { data: applications },
        { data: jobRequests },
        { data: audits },
        { data: staffProfiles },
      ] = await Promise.all([
        supabase.from('payroll_rates').select('*').eq('id', 'default').maybeSingle(),
        supabase.from('payroll_payouts').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('applications').select('id, applicant_user_id, created_at').limit(2000),
        supabase.from('client_job_requests').select('id, submitted_by, source_type').eq('source_type', 'linker').limit(2000),
        supabase.from('application_audits').select('id, auditor_user_id, status').eq('status', 'passed').limit(2000),
        supabase
          .from('profiles')
          .select('id, full_name, email, role')
          .in('role', ['applicant', 'linker', 'team_auditor', 'chief_auditor', 'chief_applicant'])
          .eq('account_status', 'active'),
      ]);

      const rates = ratesRow || {
        applicant_per_application_cents: 200,
        linker_per_verified_link_cents: 50,
        auditor_per_audit_cents: 150,
        chief_applicant_monthly_bonus_cents: 15000,
        currency: 'USD',
      };

      const appsByUser = new Map();
      (applications || []).forEach((a) => {
        if (a.applicant_user_id) appsByUser.set(a.applicant_user_id, (appsByUser.get(a.applicant_user_id) || 0) + 1);
      });

      const linksByUser = new Map();
      (jobRequests || []).forEach((j) => {
        if (j.submitted_by) linksByUser.set(j.submitted_by, (linksByUser.get(j.submitted_by) || 0) + 1);
      });

      const auditsByUser = new Map();
      (audits || []).forEach((a) => {
        if (a.auditor_user_id) auditsByUser.set(a.auditor_user_id, (auditsByUser.get(a.auditor_user_id) || 0) + 1);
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
        return {
          userId: staff.id,
          name: staff.full_name,
          email: staff.email,
          role: staff.role,
          completedUnits: units,
          rateCents,
          estimatedTotalCents: units * rateCents,
        };
      });

      const totalEstimatedCents = staffEarnings.reduce((s, row) => s + row.estimatedTotalCents, 0);
      const totalPaidCents = (payouts || [])
        .filter((p) => p.status === 'paid')
        .reduce((s, p) => s + Number(p.total_cents || 0), 0);

      return res.status(200).json({
        rates,
        summary: {
          staffCount: staffEarnings.length,
          totalEstimatedCents,
          totalPaidCents,
          pendingPayoutsCount: (payouts || []).filter((p) => p.status !== 'paid').length,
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
      const { staffUserId, staffRole, completedUnits = 0, rateCents = 0, notes = '' } = req.body || {};
      if (!staffUserId || !staffRole) throw new ApiError(400, 'staffUserId and staffRole are required.');
      const today = new Date().toISOString().slice(0, 10);
      const totalCents = Math.max(0, Number(completedUnits) * Number(rateCents));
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
