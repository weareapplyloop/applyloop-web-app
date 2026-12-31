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
            .select('id, client_id, user_id, subject, category, status, priority, created_at, updated_at')
            .eq('id', ticketId)
            .single(),
          supabase
            .from('client_support_messages')
            .select('id, sender_user_id, sender_role, body, created_at')
            .eq('ticket_id', ticketId)
            .order('created_at', { ascending: true }),
        ]);

      if (ticketErr || !ticket) {
        throw new ApiError(404, 'Support ticket not found.');
      }
      if (msgErr) {
        throw new ApiError(500, 'Unable to load ticket messages.');
      }

      return res.status(200).json({ ticket, messages: messages || [] });
    }

    if (req.method === 'POST') {
      const body = String(req.body?.body || req.body?.message || '').trim();
      if (!body) {
        throw new ApiError(400, 'Reply message cannot be empty.');
      }

      const { data: msg, error: insertErr } = await supabase
        .from('client_support_messages')
        .insert({
          ticket_id: ticketId,
          sender_user_id: profile.id,
          sender_role: profile.role,
          body,
        })
        .select('id, sender_user_id, sender_role, body, created_at')
        .single();

      if (insertErr || !msg) {
        throw new ApiError(500, 'Unable to send support reply.');
      }

      await supabase
        .from('client_support_tickets')
        .update({
          status: req.body?.status || 'in_progress',
          updated_at: new Date().toISOString(),
        })
        .eq('id', ticketId);

      return res.status(201).json({ message: msg });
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
