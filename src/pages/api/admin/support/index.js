import { ticketFields } from '../../../../lib/supabase/fields.js';
import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requireAdmin(req);

    if (req.method === 'GET') {
      const statusFilter = String(req.query.status || '').trim();
      let query = supabase
        .from('client_support_tickets')
        .select(ticketFields)
        .order('updated_at', { ascending: false })
        .limit(100);

      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }

      const { data: tickets, error } = await query;
      if (error) {
        throw new ApiError(500, 'Unable to load support tickets.');
      }

      const userIds = [...new Set((tickets || []).map((t) => t.created_by).filter(Boolean))];
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email').in('id', userIds)
          : { data: [] };

      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      return res.status(200).json({
        tickets: (tickets || []).map((ticket) => {
          const clientProfile = profileMap.get(ticket.created_by);
          return {
            id: ticket.id,
            clientId: ticket.client_id,
            clientName: clientProfile?.full_name || 'Client',
            clientEmail: clientProfile?.email || '',
            subject: ticket.subject,
            category: ticket.category || 'General',
            status: ticket.status,
            priority: ticket.priority || 'normal',
            createdAt: ticket.created_at,
            updatedAt: ticket.updated_at,
          };
        }),
      });
    }

    const { ticketId, status } = req.body || {};
    if (!ticketId || !['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      throw new ApiError(400, 'Valid ticketId and status are required.');
    }

    const { data: updated, error } = await supabase
      .from('client_support_tickets')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', ticketId)
      .select('id, status, updated_at')
      .single();

    if (error || !updated) {
      throw new ApiError(500, 'Unable to update ticket status.');
    }

    return res.status(200).json({ ticket: updated });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process support tickets right now.' : error.message,
    });
  }
}
