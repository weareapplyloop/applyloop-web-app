import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';

const ACTION_STATUS_MAP = {
  raise_query: 'in_review',
  request_correction: 'revision_requested',
  escalate: 'escalated',
};

const ACTION_EVENT_MAP = {
  raise_query: 'query_raised',
  request_correction: 'correction_requested',
  escalate: 'escalated',
  assign: 'assigned',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    const auditId = String(Array.isArray(req.query.id) ? req.query.id[0] : req.query.id || '').trim();
    const { action, notes = '', auditorUserId = '' } = req.body || {};

    if (!auditId || !ACTION_EVENT_MAP[action]) {
      throw new PortalApiError(400, 'Valid audit ID and action (raise_query, request_correction, escalate, assign) are required.');
    }

    const { data: audit, error: auditError } = await supabase
      .from('application_audits')
      .select('id, application_id, auditor_user_id, status')
      .eq('id', auditId)
      .single();

    if (auditError || !audit) {
      throw new PortalApiError(404, 'Audit record not found.');
    }

    if (profile.role === 'team_auditor' && audit.auditor_user_id !== profile.id) {
      throw new PortalApiError(403, 'You can only act on audits assigned to you.');
    }

    if (action === 'assign') {
      if (!['chief_auditor', 'admin', 'owner'].includes(profile.role)) {
        throw new PortalApiError(403, 'Only Chief Auditor, Admin, or Owner can assign audits.');
      }
      if (!auditorUserId) {
        throw new PortalApiError(400, 'Select an auditor to assign.');
      }

      const { data: updated, error: assignErr } = await supabase
        .from('application_audits')
        .update({
          auditor_user_id: auditorUserId,
          assigned_by: profile.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', audit.id)
        .select('*')
        .single();

      if (assignErr) throw new PortalApiError(500, 'Unable to assign audit.');

      await supabase.from('application_audit_events').insert({
        audit_id: audit.id,
        actor_user_id: profile.id,
        action: 'assigned',
        previous_status: audit.status,
        new_status: audit.status,
        notes: String(notes || '').trim() || `Assigned to auditor ${auditorUserId}`,
      });

      return res.status(200).json({ message: 'Audit reassigned.', audit: updated });
    }

    const trimmedNotes = String(notes || '').trim();
    if (!trimmedNotes) {
      throw new PortalApiError(400, 'Provide notes explaining this audit action.');
    }

    // Enforce audit_rules.require_chief_approval_for_escalation for team_auditor escalations
    let pendingChiefApproval = false;
    if (action === 'escalate' && profile.role === 'team_auditor') {
      const { data: rules } = await supabase
        .from('audit_rules')
        .select('require_chief_approval_for_escalation')
        .eq('id', 'default')
        .maybeSingle();
      pendingChiefApproval = Boolean(rules?.require_chief_approval_for_escalation);
    }

    const nextStatus = ACTION_STATUS_MAP[action];
    const patch = {
      status: nextStatus,
      audit_notes: trimmedNotes,
      updated_at: new Date().toISOString(),
      ...(action === 'raise_query' ? { query_message: trimmedNotes } : {}),
      ...(action === 'request_correction' ? { correction_notes: trimmedNotes } : {}),
      ...(action === 'escalate'
        ? {
            escalation_reason: pendingChiefApproval
              ? `[Pending Chief Auditor Approval] ${trimmedNotes}`
              : trimmedNotes,
          }
        : {}),
    };

    const { data: updated, error: updateErr } = await supabase
      .from('application_audits')
      .update(patch)
      .eq('id', audit.id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      throw new PortalApiError(500, 'Unable to update audit status.');
    }

    await supabase.from('application_audit_events').insert({
      audit_id: audit.id,
      application_id: audit.application_id,
      actor_user_id: profile.id,
      action: ACTION_EVENT_MAP[action],
      previous_status: audit.status,
      new_status: nextStatus,
      notes: trimmedNotes,
    });

    // Surface escalations across Chief Auditor, Admin, Operations, and Owner (never visible to Clients)
    if (action === 'escalate') {
      try {
        const { data: appRow } = await supabase
          .from('applications')
          .select('client_id, company, position')
          .eq('id', audit.application_id)
          .maybeSingle();
        await supabase.from('chief_applicant_escalations').insert({
          chief_user_id: profile.id,
          client_id: appRow?.client_id || null,
          title: pendingChiefApproval
            ? `[Audit Escalation — Awaiting Chief Auditor] ${appRow?.company || 'Application'}`
            : `[Audit Escalation] ${appRow?.company || 'Application'} — ${appRow?.position || ''}`,
          description: trimmedNotes,
          severity: 'high',
          status: pendingChiefApproval ? 'open' : 'escalated_to_owner',
        });
      } catch {
        // Non-fatal escalation mirror
      }
    }

    // Also add internal message on the underlying application so the applicant sees the query/correction
    if (audit.application_id) {
      const subject =
        action === 'raise_query'
          ? 'Audit Query Raised'
          : action === 'request_correction'
            ? 'Audit Correction Required'
            : 'Audit Escalated';
      await supabase.from('application_messages').insert({
        application_id: audit.application_id,
        sender_user_id: profile.id,
        subject,
        message: trimmedNotes,
        visibility: 'internal',
      });
    }

    return res.status(200).json({
      message:
        action === 'raise_query'
          ? 'Query raised and logged.'
          : action === 'request_correction'
            ? 'Correction requested from applicant.'
            : pendingChiefApproval
              ? 'Escalation logged and routed to Chief Auditor for approval.'
              : 'Case escalated to Chief Auditor & Owner.',
      audit: updated,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process audit action.' : error.message,
    });
  }
}
