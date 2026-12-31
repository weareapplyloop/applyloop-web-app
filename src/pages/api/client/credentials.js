import { ApiError } from '../../../lib/auth/requireAdmin';
import { requirePortalProfile } from '../../../lib/auth/requirePortalProfile';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'PATCH') {
    res.setHeader('Allow', 'PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase, user } = await requirePortalProfile(req);

    const nextEmail = String(req.body?.newEmail || '')
      .trim()
      .toLowerCase();
    const currentPassword = String(req.body?.currentPassword || '');

    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      throw new ApiError(400, 'Enter a valid new email address.');
    }

    if (!currentPassword) {
      throw new ApiError(400, 'Enter your current password to confirm this change.');
    }

    if (nextEmail === String(profile.email || user.email || '').toLowerCase()) {
      throw new ApiError(400, 'Your new email address must be different from your current email.');
    }

    // Verify current password using publishable key client
    const verifier = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { error: signInErr } = await verifier.auth.signInWithPassword({
      email: profile.email || user.email,
      password: currentPassword,
    });

    if (signInErr) {
      throw new ApiError(401, 'Your current password is incorrect.');
    }

    // Check uniqueness
    const { data: conflict } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', nextEmail)
      .neq('id', profile.id)
      .maybeSingle();

    if (conflict) {
      throw new ApiError(409, 'Another account is already using this email address.');
    }

    const { error: authUpdateErr } = await supabase.auth.admin.updateUserById(profile.id, {
      email: nextEmail,
      email_confirm: true,
    });

    if (authUpdateErr) {
      throw new ApiError(400, authUpdateErr.message || 'Unable to update login email.');
    }

    const { error: profileUpdateErr } = await supabase
      .from('profiles')
      .update({ email: nextEmail, updated_at: new Date().toISOString() })
      .eq('id', profile.id);

    if (profileUpdateErr) {
      throw new ApiError(500, 'Unable to sync profile email.');
    }

    return res.status(200).json({
      message: 'Your login email/username has been updated. Use this new email the next time you sign in.',
      email: nextEmail,
    });
  } catch (error) {
    const statusCode = error?.statusCode || 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to update login email right now.' : error.message,
    });
  }
}
