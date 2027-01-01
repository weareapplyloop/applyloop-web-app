import crypto from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import {
  decryptProviderApiKey,
  encryptProviderApiKey,
} from '../../../../lib/security/providerSecurity';

function getStateSecret() {
  return (
    process.env.LLM_PROVIDER_ENCRYPTION_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'applyloop-google-oauth-state-dev'
  );
}

function verifyState(stateStr = '') {
  const [payload, sig] = String(stateStr || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getStateSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase server credentials unavailable.');
  return createSupabaseClient(url, key, { auth: { persistSession: false } });
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const returnPath = '/owner/settings';
  const redirectWith = (query) => res.redirect(302, `${returnPath}?${query}`);

  try {
    const { code, state, error: googleErr } = req.query || {};
    if (googleErr) {
      return redirectWith(`google_error=${encodeURIComponent(String(googleErr))}`);
    }
    const verified = verifyState(String(state || ''));
    if (!verified || !code) {
      return redirectWith('google_error=Invalid+or+expired+OAuth+state.+Please+try+again.');
    }

    const supabase = getServiceSupabase();
    const { data: cfg } = await supabase
      .from('google_workspace_config')
      .select('oauth_client_id, encrypted_oauth_client_secret, encrypted_refresh_token')
      .eq('id', 'default')
      .maybeSingle();

    if (!cfg?.oauth_client_id || !cfg?.encrypted_oauth_client_secret) {
      return redirectWith('google_error=OAuth+Client+credentials+not+saved+yet.');
    }

    const clientSecret = decryptProviderApiKey(cfg.encrypted_oauth_client_secret);
    const redirectUri = `${getOrigin(req)}/api/owner/google-oauth/callback`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: cfg.oauth_client_id,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenPayload = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenPayload?.access_token) {
      const msg = tokenPayload?.error_description || tokenPayload?.error || 'Token exchange failed.';
      return redirectWith(`google_error=${encodeURIComponent(msg)}`);
    }

    // Fetch connected Google account email
    let connectedEmail = '';
    try {
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      });
      const info = await infoRes.json().catch(() => ({}));
      connectedEmail = String(info?.email || '').trim();
    } catch {
      // optional
    }

    const encryptedRefresh = tokenPayload.refresh_token
      ? encryptProviderApiKey(tokenPayload.refresh_token)
      : cfg.encrypted_refresh_token || '';

    if (!encryptedRefresh) {
      return redirectWith(
        'google_error=Google+did+not+return+a+refresh+token.+Revoke+access+at+myaccount.google.com/permissions+and+reconnect.'
      );
    }

    const nowIso = new Date().toISOString();
    await supabase
      .from('google_workspace_config')
      .update({
        auth_mode: 'oauth',
        encrypted_refresh_token: encryptedRefresh,
        connected_google_email: connectedEmail || null,
        is_enabled: true,
        last_tested_at: nowIso,
        last_test_status: 'ok',
        last_test_message: `Connected Google Account (${connectedEmail || 'Google Drive'}) with 200GB My Drive upload permissions.`,
        updated_by: verified.uid,
        updated_at: nowIso,
      })
      .eq('id', 'default');

    return redirectWith(`google=connected&google_email=${encodeURIComponent(connectedEmail)}`);
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    return redirectWith(
      `google_error=${encodeURIComponent(err?.message || 'Google OAuth callback failed.')}`
    );
  }
}
