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
      const [{ data: messages }, { data: pendingApps }] = await Promise.all([
        supabase
          .from('application_messages')
          .select('id, application_id, sender_user_id, sender_role, visibility, body, created_at')
          .eq('visibility', 'client')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('applications')
          .select('id, company, position, status, client_approval_status, client_user_id, applicant_user_id, created_at')
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      const appIds = [...new Set((messages || []).map((m) => m.application_id).filter(Boolean))];
      const { data: msgApps } =
        appIds.length > 0
          ? await supabase
              .from('applications')
              .select('id, company, position, client_user_id, applicant_user_id')
              .in('id', appIds)
          : { data: [] };

      const appMap = new Map((msgApps || []).map((a) => [a.id, a]));
      const userIds = [
        ...new Set([
          ...(messages || []).map((m) => m.sender_user_id),
          ...(msgApps || []).flatMap((a) => [a.client_user_id, a.applicant_user_id]),
          ...(pendingApps || []).flatMap((a) => [a.client_user_id, a.applicant_user_id]),
        ].filter(Boolean)),
      ];
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name').in('id', userIds)
          : { data: [] };
      const nameMap = new Map((profiles || []).map((p) => [p.id, p.full_name]));

      const feedbackItems = (messages || []).map((msg) => {
        const app = appMap.get(msg.application_id);
        return {
          id: msg.id,
          applicationId: msg.application_id,
          senderName: nameMap.get(msg.sender_user_id) || 'Client',
          senderRole: msg.sender_role,
          company: app?.company || 'Application',
          position: app?.position || '',
          applicantName: app ? nameMap.get(app.applicant_user_id) || 'Applicant' : '',
          body: msg.body,
          createdAt: msg.created_at,
        };
      });

      const approvals = (pendingApps || []).map((app) => ({
        id: app.id,
        company: app.company,
        position: app.position,
        status: app.status,
        approvalStatus: app.client_approval_status || 'pending',
        clientName: nameMap.get(app.client_user_id) || 'Client',
        applicantName: nameMap.get(app.applicant_user_id) || 'Applicant',
        createdAt: app.created_at,
      }));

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

    const { applicationId, action, notes = '' } = req.body || {};
    if (!applicationId || !action) {
      throw new PortalApiError(400, 'applicationId and action are required.');
    }

    if (action === 'respond' || action === 'forward') {
      const body = String(notes || '').trim();
      if (!body) throw new PortalApiError(400, 'Message text is required.');

      await supabase.from('application_messages').insert({
        application_id: applicationId,
        sender_user_id: profile.id,
        sender_role: profile.role,
        visibility: action === 'respond' ? 'client' : 'internal',
        body: action === 'forward' ? `[Forwarded by Chief Applicant] ${body}` : body,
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
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load feedback and approvals.' : error.message,
    });
  }
}
