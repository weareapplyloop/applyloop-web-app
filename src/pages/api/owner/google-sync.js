import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { encryptProviderApiKey } from '../../../lib/security/providerSecurity';
import {
  resolveServiceAccountCredentials,
  syncApplicationArtifacts,
  testGoogleDriveFolderAccess,
} from '../../../lib/integrations/googleWorkspaceSync';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['owner', 'admin'].includes(profile.role)) {
      throw new PortalApiError(403, 'Owner or Admin access is required.');
    }

    if (req.method === 'GET') {
      const creds = await resolveServiceAccountCredentials(supabase);
      const { data: cfg } = await supabase
        .from('google_workspace_config')
        .select(
          'auth_mode, service_account_email, oauth_client_id, encrypted_oauth_client_secret, encrypted_refresh_token, connected_google_email, is_enabled, last_tested_at, last_test_status, last_test_message, updated_at'
        )
        .eq('id', 'default')
        .maybeSingle()
        .then((r) => r, () => ({ data: null }));

      const { data: clientsWithDrive } = await supabase
        .from('clients')
        .select('id, resume_folder_url, tracking_sheet_url')
        .not('resume_folder_url', 'is', null);

      const clientIdsWithFolder = (clientsWithDrive || [])
        .filter((c) => String(c.resume_folder_url || '').trim())
        .map((c) => c.id);

      let pendingDriveSyncCount = 0;
      if (clientIdsWithFolder.length > 0) {
        const { data: appRows } = await supabase
          .from('applications')
          .select('id, drive_resume_url, proof_snapshot_path, drive_snapshot_url')
          .in('client_id', clientIdsWithFolder);
        pendingDriveSyncCount = (appRows || []).filter(
          (a) => !a.drive_resume_url || (a.proof_snapshot_path && !a.drive_snapshot_url)
        ).length;
      }

      const proto = req.headers['x-forwarded-proto'] || 'http';
      const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';

      return res.status(200).json({
        configured: Boolean(creds),
        authType: creds?.type || 'none',
        source: creds?.source || 'none',
        serviceAccountEmail: creds?.clientEmail || cfg?.service_account_email || '',
        oauthClientId: cfg?.oauth_client_id || '',
        hasOauthSecret: Boolean(cfg?.encrypted_oauth_client_secret),
        hasOauthRefreshToken: Boolean(cfg?.encrypted_refresh_token),
        connectedGoogleEmail: creds?.connectedEmail || cfg?.connected_google_email || '',
        redirectUri: `${proto}://${host}/api/owner/google-oauth/callback`,
        isEnabled: cfg ? cfg.is_enabled !== false : Boolean(creds),
        lastTestedAt: cfg?.last_tested_at || null,
        lastTestStatus: cfg?.last_test_status || null,
        lastTestMessage: cfg?.last_test_message || '',
        clientsWithDriveFolderCount: clientIdsWithFolder.length,
        sampleFolderUrl:
          (clientsWithDrive || []).find((c) => String(c.resume_folder_url || '').trim())
            ?.resume_folder_url || '',
        pendingDriveSyncCount,
      });
    }

    const body = req.body || {};
    const action = String(body.action || 'save').toLowerCase();

    if (action === 'save') {
      let clientEmail = String(body.serviceAccountEmail || '').trim();
      let privateKey = String(body.privateKey || '').trim();

      if (body.serviceAccountJson) {
        let parsed;
        try {
          parsed =
            typeof body.serviceAccountJson === 'string'
              ? JSON.parse(body.serviceAccountJson)
              : body.serviceAccountJson;
        } catch {
          throw new PortalApiError(400, 'Invalid Google Service Account JSON. Paste the full JSON file downloaded from Google Cloud Console.');
        }
        clientEmail = String(parsed?.client_email || '').trim();
        privateKey = String(parsed?.private_key || '').replace(/\\n/g, '\n').trim();
      }

      if (!clientEmail || !clientEmail.includes('@')) {
        throw new PortalApiError(400, 'A valid Google Service Account email (client_email) is required.');
      }
      if (!privateKey || !privateKey.includes('PRIVATE KEY')) {
        throw new PortalApiError(400, 'A valid RSA private key (private_key) is required.');
      }

      const encryptedKey = encryptProviderApiKey(privateKey);
      const nowIso = new Date().toISOString();

      const { error: upsertErr } = await supabase
        .from('google_workspace_config')
        .upsert(
          {
            id: 'default',
            service_account_email: clientEmail,
            encrypted_private_key: encryptedKey,
            is_enabled: true,
            updated_by: profile.id,
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        );

      if (upsertErr) {
        throw new PortalApiError(500, 'Unable to save Google Drive Service Account configuration.');
      }

      return res.status(200).json({
        saved: true,
        serviceAccountEmail: clientEmail,
        message: `Saved Google Service Account (${clientEmail}). Share your client Resume Folders & Tracking Sheets with this email as Editor, then click Test Connection.`,
      });
    }

    if (action === 'test') {
      const folderUrl = String(body.folderUrl || '').trim();
      const nowIso = new Date().toISOString();
      try {
        const result = await testGoogleDriveFolderAccess({ supabase, folderUrl });
        await supabase
          .from('google_workspace_config')
          .update({
            last_tested_at: nowIso,
            last_test_status: 'ok',
            last_test_message: result.message,
          })
          .eq('id', 'default');
        return res.status(200).json(result);
      } catch (testErr) {
        await supabase
          .from('google_workspace_config')
          .update({
            last_tested_at: nowIso,
            last_test_status: 'error',
            last_test_message: testErr?.message || 'Connection test failed.',
          })
          .eq('id', 'default');
        throw new PortalApiError(400, testErr?.message || 'Google Drive connection test failed.');
      }
    }

    if (action === 'backfill') {
      const creds = await resolveServiceAccountCredentials(supabase);
      if (!creds) {
        throw new PortalApiError(
          400,
          'Save your Google Service Account JSON first before syncing pending resumes to Drive.'
        );
      }

      const { data: clients } = await supabase
        .from('clients')
        .select('id, user_id, resume_folder_url, tracking_sheet_url')
        .not('resume_folder_url', 'is', null);

      const clientMap = new Map(
        (clients || [])
          .filter((c) => String(c.resume_folder_url || '').trim())
          .map((c) => [c.id, c])
      );
      if (clientMap.size === 0) {
        return res.status(200).json({ synced: 0, failed: 0, message: 'No clients have a Resume Folder URL configured.' });
      }

      const { data: allClientApps } = await supabase
        .from('applications')
        .select('*')
        .in('client_id', Array.from(clientMap.keys()))
        .order('created_at', { ascending: false })
        .limit(50);

      const pendingApps = (allClientApps || [])
        .filter((a) => !a.drive_resume_url || (a.proof_snapshot_path && !a.drive_snapshot_url))
        .slice(0, 25);

      const userIds = [...new Set(Array.from(clientMap.values()).map((c) => c.user_id).filter(Boolean))];
      const { data: profiles } =
        userIds.length > 0
          ? await supabase.from('profiles').select('id, full_name').in('id', userIds)
          : { data: [] };
      const nameByUserId = new Map((profiles || []).map((p) => [p.id, p.full_name]));

      let synced = 0;
      let failed = 0;
      const errors = [];

      for (const app of pendingApps || []) {
        const client = clientMap.get(app.client_id);
        if (!client) continue;
        try {
          const out = await syncApplicationArtifacts({
            supabase,
            application: app,
            client,
            clientName: nameByUserId.get(client.user_id) || 'Client',
            actorUserId: profile.id,
            tailoredResumeText: app.tailored_resume_text || '',
          });
          if (out.syncStatus === 'synced_google') {
            synced += 1;
          } else {
            failed += 1;
            if (out.syncMessage) errors.push(`${app.company}: ${out.syncMessage}`);
          }
        } catch (err) {
          failed += 1;
          errors.push(`${app.company}: ${err?.message || 'Sync error'}`);
        }
      }

      const firstErr = errors[0] ? ` Detail: ${errors[0]}` : '';
      return res.status(200).json({
        synced,
        failed,
        errors: errors.slice(0, 5),
        message:
          synced > 0
            ? `Uploaded ${synced} tailored resume PDF${synced === 1 ? '' : 's'} to Google Drive${failed ? ` (${failed} failed.${firstErr})` : ''}.`
            : failed > 0
              ? `0 uploaded, ${failed} failed.${firstErr}`
              : 'All client resumes are already synced to Google Drive.',
      });
    }

    throw new PortalApiError(400, 'Unsupported action.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Owner Google Workspace Sync API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process Google Workspace sync request.' : error.message,
    });
  }
}
