import { ticketFields } from '../../../../lib/supabase/fields.js';
import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireAdmin(req);
    const ticketId = String(Array.isArray(req.query.id) ? req.query.id[0] : req.query.id || '').trim();
    if (!ticketId) {
      throw new ApiError(400, 'Ticket ID is required.');
    }

    if (req.method === 'GET') {
      const [{ data: ticket, error: ticketErr }, { data: messages, error: msgErr }] =
        await Promise.all([
          supabase
            .from('client_support_tickets')
            .select(ticketFields)
            .eq('id', ticketId)
            .single(),
          supabase
            .from('client_support_messages')
            .select('id, sender_user_id, body:message, created_at, sender:profiles!sender_user_id(role)')
            .eq('ticket_id', ticketId)
            .order('created_at', { ascending: true }),
        ]);

      if (ticketErr && ticketErr.code !== 'PGRST116') throw new ApiError(500, 'Unable to load ticket.');
      if (!ticket) {
        throw new ApiError(404, 'Support ticket not found.');
      }
      if (msgErr) {
        throw new ApiError(500, 'Unable to load ticket messages.');
      }

      return res.status(200).json({ ticket, messages: (messages || []).map(({ sender, ...row }) => ({ ...row, sender_role: sender?.role || 'unknown' })) });
    }

    if (req.method === 'POST') {
      const body = String(req.body?.body || req.body?.message || '').trim();
      if (!body) {
        throw new ApiError(400, 'Reply message cannot be empty.');
      }

      const status = req.body?.status || 'in_progress';
      if (!['open','in_progress','resolved','closed'].includes(status) || body.length > 5000) {
        throw new ApiError(400, 'Check the ticket status and reply length.');
      }
      const { data, error } = await supabase.rpc('reply_to_support', {
        p_ticket: ticketId, p_actor: profile.id, p_body: body, p_status: status,
      });
      if (error) throw new ApiError(500, 'Unable to send reply.');
      const msg = Array.isArray(data) ? data[0] : data;
      return res.status(201).json({ message: { ...msg, body: msg.message, sender_role: profile.role } });
    }

    const status = String(req.body?.status || '').trim();
    if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      throw new ApiError(400, 'Invalid ticket status.');
    }

    const { data: updated, error: updateErr } = await supabase
      .from('client_support_tickets')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', ticketId)
      .select('id, status, updated_at')
      .single();

    if (updateErr || !updated) {
      throw new ApiError(500, 'Unable to update ticket.');
    }

    return res.status(200).json({ ticket: updated });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process support ticket.' : error.message,
    });
  }
}
