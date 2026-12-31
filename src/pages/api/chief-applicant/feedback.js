import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    if (req.method === 'GET') {
      const [{ data: messages, error: msgErr }, { data: recentApps }, { data: clients }] =
        await Promise.all([
          supabase
            .from('application_messages')
            .select('id, application_id, sender_user_id, subject, message, visibility, created_at')
            .order('created_at', { ascending: false })
            .limit(60),
          supabase
            .from('applications')
            .select('id, client_id, created_by, company, position, status, created_at')
            .order('created_at', { ascending: false })
            .limit(40),
          supabase.from('clients').select('id, user_id'),
        ]);

      if (msgErr) {
        console.error('Chief feedback GET error:', msgErr);
        throw new PortalApiError(500, 'Unable to load feedback and approvals.');
      }

      const clientUserByClientId = new Map((clients || []).map((c) => [c.id, c.user_id]));
      const appMap = new Map((recentApps || []).map((a) => [a.id, a]));

      const missingAppIds = [
        ...new Set(
          (messages || [])
            .map((m) => m.application_id)
            .filter((id) => id && !appMap.has(id))
        ),
      ];
      if (missingAppIds.length > 0) {
        const { data: extraApps } = await supabase
          .from('applications')
          .select('id, client_id, created_by, company, position, status, created_at')
          .in('id', missingAppIds);
        (extraApps || []).forEach((a) => appMap.set(a.id, a));
      }

      const userIds = [
        ...new Set(
          [
            ...(messages || []).map((m) => m.sender_user_id),
            ...(clients || []).map((c) => c.user_id),
            ...[...appMap.values()].map((a) => a.created_by),
          ].filter(Boolean)
        ),
      ];

      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, role').in('id', userIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const feedbackItems = (messages || []).map((msg) => {
        const app = appMap.get(msg.application_id);
        const sender = profileMap.get(msg.sender_user_id);
        return {
          id: msg.id,
          applicationId: msg.application_id,
          clientId: app?.client_id || null,
          senderName: sender?.full_name || 'User',
          senderRole: sender?.role || msg.visibility || 'client',
          subject: msg.subject || '',
          company: app?.company || 'Application',
          position: app?.position || '',
          applicantName: app ? profileMap.get(app.created_by)?.full_name || 'Applicant' : '',
          body: msg.message || '',
          createdAt: msg.created_at,
        };
      });

      const approvals = (recentApps || []).map((app) => {
        const clientUserId = clientUserByClientId.get(app.client_id);
        return {
          id: app.id,
          clientId: app.client_id,
          company: app.company,
          position: app.position,
          status: app.status,
          approvalStatus: app.status === 'Submitted' ? 'approved' : 'pending',
          clientName: profileMap.get(clientUserId)?.full_name || 'Client',
          applicantName: profileMap.get(app.created_by)?.full_name || 'Applicant',
          createdAt: app.created_at,
        };
      });

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).json({
        feedbackItems,
        approvals,
        summary: {
          totalFeedback: feedbackItems.length,
          pendingApprovals: approvals.filter((a) => a.approvalStatus !== 'approved').length,
          approvedCount: approvals.filter((a) => a.approvalStatus === 'approved').length,
        },
      });
    }

    const { applicationId, action, notes = '', clientId = null } = req.body || {};

    if (action === 'escalate') {
      const text = String(notes || '').trim();
      if (!text) throw new PortalApiError(400, 'Enter escalation details.');

      await supabase.from('chief_applicant_escalations').insert({
        chief_user_id: profile.id,
        client_id: clientId || null,
        title: 'Feedback Escalation from Chief Applicant',
        description: text,
        severity: 'high',
        status: 'open',
      });

      return res.status(201).json({
        message: 'Escalation created and flagged across Applicants, Admin, Owner, and Auditors (hidden from Clients).',
      });
    }

    if (!applicationId || !action) {
      throw new PortalApiError(400, 'applicationId and action are required.');
    }

    if (action === 'respond' || action === 'forward') {
      const body = String(notes || '').trim();
      if (!body) throw new PortalApiError(400, 'Message text is required.');

      await supabase.from('application_messages').insert({
        application_id: applicationId,
        sender_user_id: profile.id,
        subject:
          action === 'forward'
            ? 'Forwarded by Chief Applicant'
            : 'Chief Applicant Response',
        message: body,
        visibility: action === 'respond' ? 'client' : 'internal',
      });

      return res.status(201).json({
        message:
          action === 'respond'
            ? 'Response sent to client.'
            : 'Feedback forwarded to the applicant.',
      });
    }

    if (action === 'approve' || action === 'request_changes') {
      await supabase
        .from('applications')
        .update({
          status: action === 'approve' ? 'Submitted' : 'Waiting',
          ...(notes.trim() ? { feedback: notes.trim() } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId);

      return res.status(200).json({
        message:
          action === 'approve'
            ? 'Application approved.'
            : 'Changes requested on application.',
      });
    }

    throw new PortalApiError(400, 'Unsupported feedback action.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Chief feedback API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load feedback and approvals.' : error.message,
    });
  }
}
