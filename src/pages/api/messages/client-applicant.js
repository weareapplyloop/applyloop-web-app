import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { getChiefApplicantScope } from '../../../lib/auth/chiefApplicantScope';

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    if (req.method === 'GET') {
      let assignments = [];

      if (profile.role === 'user_client') {
        const { data: client } = await supabase
          .from('clients')
          .select('id, user_id')
          .eq('user_id', profile.id)
          .maybeSingle();

        if (!client) {
          return res.status(200).json({ threads: [] });
        }

        const { data: rows } = await supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id, clients(id, user_id), applicants(id, user_id)')
          .eq('client_id', client.id);

        assignments = rows || [];
      } else if (profile.role === 'applicant') {
        const { data: applicant } = await supabase
          .from('applicants')
          .select('id, user_id')
          .eq('user_id', profile.id)
          .maybeSingle();

        if (!applicant) {
          return res.status(200).json({ threads: [] });
        }

        const { data: rows } = await supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id, clients(id, user_id), applicants(id, user_id)')
          .eq('applicant_id', applicant.id);

        assignments = rows || [];
      } else if (profile.role === 'chief_applicant') {
        const chiefScope = await getChiefApplicantScope(supabase, profile.id);
        if (chiefScope.applicantIdList.length === 0) {
          return res.status(200).json({ threads: [] });
        }
        const { data: rows } = await supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id, clients(id, user_id), applicants(id, user_id)')
          .in('applicant_id', chiefScope.applicantIdList)
          .limit(200);
        assignments = rows || [];
      } else if (
        [
          'admin',
          'owner',
          'operations',
          'team_auditor',
          'chief_auditor',
        ].includes(profile.role)
      ) {
        const { data: rows } = await supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id, clients(id, user_id), applicants(id, user_id)')
          .limit(200);

        assignments = rows || [];
      } else {
        throw new PortalApiError(403, 'You do not have access to client-applicant messages.');
      }

      if (assignments.length === 0) {
        return res.status(200).json({ threads: [] });
      }

      const clientIds = [...new Set(assignments.map((a) => a.client_id))];
      const applicantIds = [...new Set(assignments.map((a) => a.applicant_id))];
      const userIds = [
        ...new Set(
          assignments
            .flatMap((a) => [a.clients?.user_id, a.applicants?.user_id])
            .filter(Boolean)
        ),
      ];

      // Optional per-thread filter + fetch LATEST 500 messages (descending -> reversed) so newest messages NEVER vanish!
      const filterClientId = String(req.query?.clientId || '').trim();
      const filterApplicantId = String(req.query?.applicantId || '').trim();
      let msgQuery = supabase
        .from('client_applicant_messages')
        .select('id, client_id, applicant_id, sender_user_id, sender_role, body, created_at')
        .in('client_id', filterClientId && clientIds.includes(filterClientId) ? [filterClientId] : clientIds)
        .in('applicant_id', filterApplicantId && applicantIds.includes(filterApplicantId) ? [filterApplicantId] : applicantIds)
        .order('created_at', { ascending: false })
        .limit(500);

      const [{ data: profiles }, { data: rawMessages }] = await Promise.all([
        userIds.length > 0
          ? supabase.from('profiles').select('id, full_name, email, role').in('id', userIds)
          : { data: [] },
        msgQuery,
      ]);

      const messages = [...(rawMessages || [])].reverse();

      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
      const messagesByKey = new Map();

      (messages || []).forEach((msg) => {
        const key = `${msg.client_id}:${msg.applicant_id}`;
        const list = messagesByKey.get(key) || [];
        const sender = profileMap.get(msg.sender_user_id);
        list.push({
          id: msg.id,
          senderUserId: msg.sender_user_id,
          senderRole: msg.sender_role,
          senderName: sender?.full_name || (msg.sender_role === 'user_client' ? 'Client' : 'Applicant'),
          isMine: msg.sender_user_id === profile.id,
          body: msg.body,
          createdAt: msg.created_at,
        });
        messagesByKey.set(key, list);
      });

      const threads = assignments.map((row) => {
        const clientProf = profileMap.get(row.clients?.user_id);
        const applicantProf = profileMap.get(row.applicants?.user_id);
        const key = `${row.client_id}:${row.applicant_id}`;
        const threadMessages = messagesByKey.get(key) || [];
        const lastMessage = threadMessages[threadMessages.length - 1] || null;

        return {
          threadKey: key,
          clientId: row.client_id,
          applicantId: row.applicant_id,
          clientName: clientProf?.full_name || 'Client',
          clientEmail: clientProf?.email || '',
          applicantName: applicantProf?.full_name || 'Assigned Applicant',
          applicantEmail: applicantProf?.email || '',
          partnerName:
            profile.role === 'user_client'
              ? applicantProf?.full_name || 'Assigned Applicant'
              : clientProf?.full_name || 'Client',
          partnerRole: profile.role === 'user_client' ? 'Matched Applicant' : 'Client',
          messages: threadMessages,
          lastMessageAt: lastMessage?.createdAt || null,
        };
      });

      return res.status(200).json({ threads });
    }

    // POST new direct message
    const clientId = String(req.body?.clientId || '').trim();
    const applicantId = String(req.body?.applicantId || '').trim();
    const body = String(req.body?.body || req.body?.message || '').trim();

    if (!clientId || !applicantId) {
      throw new PortalApiError(400, 'Select a conversation thread first.');
    }
    if (!body) {
      throw new PortalApiError(400, 'Enter a message before sending.');
    }
    if (body.length > 4000) {
      throw new PortalApiError(400, 'Messages cannot exceed 4,000 characters.');
    }

    const { data: assignment } = await supabase
      .from('client_applicant_assignments')
      .select('client_id, applicant_id, clients(user_id), applicants(user_id)')
      .eq('client_id', clientId)
      .eq('applicant_id', applicantId)
      .maybeSingle();

    if (!assignment) {
      throw new PortalApiError(403, 'This Client and Applicant are not matched.');
    }

    if (profile.role === 'user_client' && assignment.clients?.user_id !== profile.id) {
      throw new PortalApiError(403, 'You can only message your matched Applicant.');
    }

    if (profile.role === 'applicant' && assignment.applicants?.user_id !== profile.id) {
      throw new PortalApiError(403, 'You can only message Clients assigned to you.');
    }

    if (profile.role === 'chief_applicant') {
      const chiefScope = await getChiefApplicantScope(supabase, profile.id);
      if (!chiefScope.applicantIds.has(applicantId)) {
        throw new PortalApiError(403, 'You can only message threads belonging to your supervised team.');
      }
    }

    if (!['user_client', 'applicant', 'admin', 'chief_applicant', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'You do not have permission to send messages here.');
    }

    const { data: inserted, error: insertError } = await supabase
      .from('client_applicant_messages')
      .insert({
        client_id: clientId,
        applicant_id: applicantId,
        sender_user_id: profile.id,
        sender_role: profile.role,
        body,
      })
      .select('id, client_id, applicant_id, sender_user_id, sender_role, body, created_at')
      .single();

    if (insertError || !inserted) {
      throw new PortalApiError(500, 'Unable to send message right now.');
    }

    // Deliver instant in-app notification to the recipient (Client or Applicant)
    try {
      const senderLabel =
        profile.full_name ||
        (profile.role === 'user_client' ? 'Your Client' : 'Your Applicant');
      const preview =
        body.length > 140 ? `${body.slice(0, 137)}...` : body;

      if (profile.role !== 'user_client') {
        // Applicant / Staff -> Client notification (appears in Client bell + /notifications)
        await supabase.from('client_notifications').insert({
          client_id: clientId,
          type: 'message',
          title: `New message from ${senderLabel}`,
          message: preview,
          href: '/messages',
        });
      }

      if (profile.role === 'user_client' || profile.id !== assignment.applicants?.user_id) {
        // Client (or supervising staff) -> Assigned Applicant notification
        const recipientUserId = assignment.applicants?.user_id;
        if (recipientUserId && recipientUserId !== profile.id) {
          const { data: recipientProfile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', recipientUserId)
            .maybeSingle();

          const recipientHref =
            recipientProfile?.role === 'chief_applicant'
              ? '/chief-applicant/feedback'
              : '/applicant/feedback';

          await supabase.from('user_notifications').insert({
            user_id: recipientUserId,
            type: 'message',
            title: `New message from ${senderLabel}`,
            message: preview,
            href: recipientHref,
            metadata: {
              clientId,
              applicantId,
              messageId: inserted.id,
              senderRole: profile.role,
            },
          });
        }
      }
    } catch (notificationError) {
      console.error('Direct message notification error:', notificationError);
    }

    return res.status(201).json({
      message: {
        id: inserted.id,
        senderUserId: inserted.sender_user_id,
        senderRole: inserted.sender_role,
        senderName: profile.full_name || 'You',
        isMine: true,
        body: inserted.body,
        createdAt: inserted.created_at,
      },
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load or send messages right now.' : error.message,
    });
  }
}
