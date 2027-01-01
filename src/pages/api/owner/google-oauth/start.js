import crypto from 'node:crypto';
import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';
import { encryptProviderApiKey } from '../../../../lib/security/providerSecurity';

function getStateSecret() {
  return (
    process.env.LLM_PROVIDER_ENCRYPTION_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'applyloop-google-oauth-state-dev'
  );
}

function signState(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getStateSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function getOrigin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['owner', 'admin'].includes(profile.role)) {
      throw new PortalApiError(403, 'Owner or Admin access is required.');
    }

    const body = req.body || {};
    let clientId = String(body.clientId || '').trim();
    let clientSecret = String(body.clientSecret || '').trim();

    // Also accept raw OAuth client JSON downloaded from Google Cloud Console
    if (body.oauthClientJson) {
      let parsed;
      try {
        parsed =
          typeof body.oauthClientJson === 'string'
            ? JSON.parse(body.oauthClientJson)
            : body.oauthClientJson;
      } catch {
        throw new PortalApiError(400, 'Invalid OAuth Client JSON.');
      }
      const root = parsed?.web || parsed?.installed || parsed;
      clientId = String(root?.client_id || clientId).trim();
      clientSecret = String(root?.client_secret || clientSecret).trim();
    }

    const { data: existing } = await supabase
      .from('google_workspace_config')
      .select('oauth_client_id, encrypted_oauth_client_secret')
      .eq('id', 'default')
      .maybeSingle();

    const finalClientId = clientId || existing?.oauth_client_id || '';
    if (!finalClientId) {
      throw new PortalApiError(400, 'Enter your Google OAuth Client ID (from Google Cloud Console → Credentials → OAuth Client ID).');
    }

    const encryptedSecret = clientSecret
      ? encryptProviderApiKey(clientSecret)
      : existing?.encrypted_oauth_client_secret || '';
    if (!encryptedSecret) {
      throw new PortalApiError(400, 'Enter your Google OAuth Client Secret.');
    }

    await supabase.from('google_workspace_config').upsert(
      {
        id: 'default',
        auth_mode: 'oauth',
        oauth_client_id: finalClientId,
        encrypted_oauth_client_secret: encryptedSecret,
        is_enabled: true,
        updated_by: profile.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

    const origin = getOrigin(req);
    const redirectUri = `${origin}/api/owner/google-oauth/callback`;
    const state = signState({
      uid: profile.id,
      role: profile.role,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: finalClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      scope: [
        'https://www.googleapis.com/auth/drive',
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/userinfo.email',
      ].join(' '),
      state,
    });

    return res.status(200).json({
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to start Google OAuth flow.' : error.message,
    });
  }
}
