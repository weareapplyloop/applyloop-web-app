import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeNotification(row) {
  return {
    id: row.id,
    type: row.type || 'message',
    title: row.title || 'Notification',
    message: row.message || '',
    href: row.href || '',
    metadata: row.metadata || {},
    read: Boolean(row.read_at),
    readAt: row.read_at || null,
    createdAt: row.created_at,
  };
}

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    if (req.method === 'GET') {
      const { data: rows, error } = await supabase
        .from('user_notifications')
        .select('id, type, title, message, href, metadata, read_at, created_at')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(60);

      if (error) {
        if (error.code === '42P01') {
          return res.status(200).json({ notifications: [], unreadCount: 0 });
        }
        throw new PortalApiError(500, 'Notifications could not be loaded.');
      }

      const notifications = (rows || []).map(normalizeNotification);
      const unreadCount = notifications.filter((item) => !item.read).length;

      return res.status(200).json({ notifications, unreadCount });
    }

    const markAllRead = req.body?.markAllRead === true;
    const notificationId = String(req.body?.notificationId || '').trim();
    const readAt = new Date().toISOString();

    if (markAllRead) {
      const { error } = await supabase
        .from('user_notifications')
        .update({ read_at: readAt })
        .eq('user_id', profile.id)
        .is('read_at', null);

      if (error && error.code !== '42P01') {
        throw new PortalApiError(500, 'Notifications could not be marked as read.');
      }
    } else {
      if (!UUID_PATTERN.test(notificationId)) {
        throw new PortalApiError(400, 'Invalid notification ID.');
      }

      const { error } = await supabase
        .from('user_notifications')
        .update({ read_at: readAt })
        .eq('id', notificationId)
        .eq('user_id', profile.id);

      if (error && error.code !== '42P01') {
        throw new PortalApiError(500, 'Notification could not be updated.');
      }
    }

    const { count } = await supabase
      .from('user_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', profile.id)
      .is('read_at', null);

    return res.status(200).json({
      unreadCount: count || 0,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load notifications right now.' : error.message,
    });
  }
}
