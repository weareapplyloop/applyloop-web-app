import { ApiError, requireAdmin } from '../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requireAdmin(req);

    if (req.method === 'GET') {
      const [
        { data: supportTickets },
        { data: complaints },
        { data: chiefEscalations },
        { data: auditEscalations },
      ] = await Promise.all([
        supabase
          .from('client_support_tickets')
          .select('id, subject, category, status, priority, created_at, updated_at')
          .order('updated_at', { ascending: false })
          .limit(50).throwOnError(),
        supabase
          .from('client_complaints')
          .select('id, subject, severity, status, created_at, updated_at')
          .order('updated_at', { ascending: false })
          .limit(50).throwOnError(),
        supabase
          .from('chief_applicant_escalations')
          .select('id, title, severity, status, due_date, created_at')
          .order('created_at', { ascending: false })
          .limit(50).throwOnError(),
        supabase
          .from('application_audits')
          .select('id, status, escalation_reason, audit_notes, updated_at, applications(company, position)')
          .eq('status', 'escalated')
          .order('updated_at', { ascending: false })
          .limit(50).throwOnError(),
      ]);

      const items = [
        ...(supportTickets || []).map((t) => ({
          id: t.id,
          source: 'support_ticket',
          sourceLabel: 'Client Support',
          title: t.subject,
          detail: t.category || 'Support request',
          severity: t.priority === 'urgent' ? 'critical' : t.priority || 'medium',
          status: t.status,
          createdAt: t.updated_at || t.created_at,
        })),
        ...(complaints || []).map((c) => ({
          id: c.id,
          source: 'complaint',
          sourceLabel: 'Client Complaint',
          title: c.subject,
          detail: 'Quality complaint',
          severity: c.severity || 'medium',
          status: c.status,
          createdAt: c.updated_at || c.created_at,
        })),
        ...(chiefEscalations || []).map((e) => ({
          id: e.id,
          source: 'chief_escalation',
          sourceLabel: 'Chief Applicant',
          title: e.title,
          detail: e.due_date ? `Due ${e.due_date}` : 'Team escalation',
          severity: e.severity || 'high',
          status: e.status,
          createdAt: e.created_at,
        })),
        ...(auditEscalations || []).map((a) => ({
          id: a.id,
          source: 'audit_escalation',
          sourceLabel: 'Audit Escalation',
          title: `${a.applications?.company || 'Application'} — ${a.applications?.position || ''}`,
          detail: a.escalation_reason || a.audit_notes || 'Escalated from audit queue',
          severity: 'high',
          status: a.status,
          createdAt: a.updated_at,
        })),
      ].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

      return res.status(200).json({
        summary: {
          total: items.length,
          open: items.filter((i) => !['resolved', 'closed', 'passed'].includes(i.status)).length,
          critical: items.filter((i) => i.severity === 'critical' && i.status !== 'resolved').length,
          resolved: items.filter((i) => ['resolved', 'closed'].includes(i.status)).length,
        },
        items,
      });
    }

    const { id, source, status } = req.body || {};
    if (!id || !source || !status) {
      throw new ApiError(400, 'id, source, and status are required.');
    }

    const tableMap = {
      support_ticket: 'client_support_tickets',
      complaint: 'client_complaints',
      chief_escalation: 'chief_applicant_escalations',
    };
    const table = tableMap[source];
    if (!table) throw new ApiError(400, 'Unsupported escalation source.');

    const { error } = await supabase
      .from(table)
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw new ApiError(500, 'Unable to update escalation status.');
    return res.status(200).json({ message: 'Escalation updated.' });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load escalations.' : error.message,
    });
  }
}
