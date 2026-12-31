import { ApiError, requireAdmin } from '../../../../lib/auth/requireAdmin';

export default async function handler(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireAdmin(req);

    if (!['owner', 'admin'].includes(profile.role)) {
      throw new ApiError(403, 'Only Owner or Admin can manage account pause status.');
    }

    if (req.method === 'GET') {
      const { data: rows, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, account_status, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(500);

      if (error) {
        throw new ApiError(500, 'Unable to load platform accounts.');
      }

      const accounts = (rows || []).map((row) => ({
        id: row.id,
        fullName: row.full_name || 'Unnamed User',
        email: row.email || '',
        role: row.role,
        accountStatus: row.account_status || 'active',
        isSelf: row.id === profile.id,
        createdAt: row.created_at,
      }));

      return res.status(200).json({
        viewerRole: profile.role,
        canPauseAll: profile.role === 'owner',
        summary: {
          total: accounts.length,
          active: accounts.filter((a) => a.accountStatus === 'active').length,
          paused: accounts.filter((a) => a.accountStatus !== 'active').length,
        },
        accounts,
      });
    }

    const { action = 'set_status', userId = '', status = '', roleFilter = 'all' } = req.body || {};

    if (action === 'pause_all' || action === 'reactivate_all') {
      if (profile.role !== 'owner') {
        throw new ApiError(403, 'Only the Owner can pause or reactivate all accounts.');
      }

      const nextStatus = action === 'pause_all' ? 'paused' : 'active';
      const now = new Date().toISOString();

      let query = supabase
        .from('profiles')
        .update({ account_status: nextStatus, updated_at: now })
        .neq('id', profile.id)
        .neq('role', 'owner');

      if (roleFilter && roleFilter !== 'all') {
        query = query.eq('role', roleFilter);
      }

      const { data: updatedProfiles, error: bulkErr } = await query.select('id, role');
      if (bulkErr) {
        throw new ApiError(500, 'Unable to update accounts in bulk.');
      }

      const updatedIds = (updatedProfiles || []).map((p) => p.id);

      if (updatedIds.length > 0) {
        await Promise.all([
          supabase
            .from('clients')
            .update({ status: nextStatus, updated_at: now })
            .in('user_id', updatedIds),
          supabase
            .from('applicants')
            .update({ status: nextStatus, updated_at: now })
            .in('user_id', updatedIds),
        ]);
      }

      return res.status(200).json({
        message:
          nextStatus === 'paused'
            ? `Paused ${updatedIds.length} account(s). Owner account remains active.`
            : `Reactivated ${updatedIds.length} account(s).`,
        affectedCount: updatedIds.length,
      });
    }

    if (action === 'set_status') {
      if (!userId || !['active', 'paused'].includes(status)) {
        throw new ApiError(400, 'Valid userId and status (active or paused) are required.');
      }

      if (userId === profile.id) {
        throw new ApiError(400, 'You cannot pause your own account.');
      }

      const { data: target, error: targetErr } = await supabase
        .from('profiles')
        .select('id, role, full_name, account_status')
        .eq('id', userId)
        .single();

      if (targetErr || !target) {
        throw new ApiError(404, 'Target account not found.');
      }

      if (profile.role !== 'owner' && ['owner', 'admin'].includes(target.role)) {
        throw new ApiError(403, 'Only the Owner can pause Admin or Owner accounts.');
      }

      const now = new Date().toISOString();
      const { error: updateErr } = await supabase
        .from('profiles')
        .update({ account_status: status, updated_at: now })
        .eq('id', target.id);

      if (updateErr) {
        throw new ApiError(500, 'Unable to update account status.');
      }

      if (target.role === 'user_client') {
        await supabase
          .from('clients')
          .update({ status, updated_at: now })
          .eq('user_id', target.id);
      } else if (target.role === 'applicant') {
        await supabase
          .from('applicants')
          .update({ status, updated_at: now })
          .eq('user_id', target.id);
      }

      return res.status(200).json({
        message: `${target.full_name || 'Account'} is now ${status}.`,
        account: { id: target.id, accountStatus: status },
      });
    }

    throw new ApiError(400, 'Unsupported account status action.');
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to update account access status.' : error.message,
    });
  }
}
