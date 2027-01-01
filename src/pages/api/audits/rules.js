import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    if (req.method === 'GET') {
      const { data: rules } = await supabase
        .from('audit_rules')
        .select('*')
        .eq('id', 'default')
        .maybeSingle().throwOnError();

      return res.status(200).json({
        canEdit: ['chief_auditor', 'admin', 'owner'].includes(profile.role),
        rules: rules ? { ...rules, min_ats_score: Math.max(90, rules.min_ats_score) } : {
          id: 'default',
          min_ats_score: 90,
          min_quality_score: 85,
          max_revisions_before_escalation: 3,
          random_sample_percent: 20,
          auto_flag_missing_resume: true,
          require_chief_approval_for_escalation: true,
        },
      });
    }

    if (!['chief_auditor', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Only Chief Auditor, Admin, or Owner can modify audit rules.');
    }

    const body = req.body || {};
    const { data: updated, error } = await supabase
      .from('audit_rules')
      .upsert(
        {
          id: 'default',
          min_ats_score: Math.min(100, Math.max(90, Number(body.min_ats_score ?? 90))),
          min_quality_score: Math.min(100, Math.max(0, Number(body.min_quality_score ?? 85))),
          max_revisions_before_escalation: Math.min(
            10,
            Math.max(1, Number(body.max_revisions_before_escalation ?? 3))
          ),
          random_sample_percent: Math.min(
            100,
            Math.max(5, Number(body.random_sample_percent ?? 20))
          ),
          auto_flag_missing_resume: Boolean(body.auto_flag_missing_resume ?? true),
          require_chief_approval_for_escalation: Boolean(
            body.require_chief_approval_for_escalation ?? true
          ),
          updated_by: profile.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (error || !updated) {
      throw new PortalApiError(500, 'Unable to save audit rules.');
    }

    return res.status(200).json({ message: 'Audit rules saved.', rules: updated });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or save audit rules.' : error.message,
    });
  }
}
