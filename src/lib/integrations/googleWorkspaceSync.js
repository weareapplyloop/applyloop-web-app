/**
 * ApplyLoop Application Archive + Google Drive & Google Sheets Auto-Sync Engine.
 *
 * When an Applicant completes a tailored resume & submits an application (or uploads
 * a submission confirmation snapshot):
 * 1. Builds & archives the formatted ApplyLoop Master `.pdf` resume in Supabase Storage.
 * 2. Archives the Submission Confirmation Snapshot image in Supabase Storage.
 * 3. When Google Service Account credentials are configured (`GOOGLE_SERVICE_ACCOUNT_JSON`
 *    or `GOOGLE_SERVICE_ACCOUNT_EMAIL` + `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`):
 *    - Uploads BOTH the tailored `.pdf` resume and confirmation snapshot directly into
 *      the client's Google Drive `resume_folder_url`.
 *    - Writes a row keyed by application ID to the client's live Google Sheet `tracking_sheet_url`.
 */

import crypto from 'node:crypto';
import { parseResumeTextToTemplate } from '../resumes/applyloopResumeTemplate.js';
import {
  buildApplyLoopPdfBuffer,
  buildSnapshotPdfBuffer,
  formatCompanyCountPdfFileName,
  formatCompanySnapshotPdfFileName,
} from '../resumes/buildApplyLoopPdf.js';
import { hashNormalizedResume } from '../operations/analyzeOperationsIntegrity.js';
import { computeThreeLensScores } from '../ai/threeLensResumeScorer.js';
import { autoTriageApplication } from '../audits/autoTriageApplication.js';
import { decryptProviderApiKey } from '../security/providerSecurity.js';

export function extractGoogleDriveFolderId(url = '') {
  const s = String(url || '').trim();
  if (!s) return null;
  const folderMatch = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  const idParam = s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam) return idParam[1];
  return null;
}

export function extractGoogleSpreadsheetId(url = '') {
  const s = String(url || '').trim();
  if (!s) return null;
  const match = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/);
  return match ? match[1] : null;
}

function getEnvServiceAccountCredentials() {
  const rawJson = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email,
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
          source: 'env',
        };
      }
    } catch {
      // fall through
    }
  }

  const email = String(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const key = String(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '')
    .replace(/\\n/g, '\n')
    .trim();

  if (email && key) {
    return { clientEmail: email, privateKey: key, source: 'env' };
  }
  return null;
}

export async function resolveServiceAccountCredentials(supabase = null) {
  if (supabase) {
    try {
      const { data: row } = await supabase
        .from('google_workspace_config')
        .select(
          'auth_mode, service_account_email, encrypted_private_key, oauth_client_id, encrypted_oauth_client_secret, encrypted_refresh_token, connected_google_email, is_enabled'
        )
        .eq('id', 'default')
        .maybeSingle();

      if (row && row.is_enabled !== false) {
        if (row.oauth_client_id && row.encrypted_oauth_client_secret && row.encrypted_refresh_token) {
          const clientSecret = decryptProviderApiKey(row.encrypted_oauth_client_secret);
          const refreshToken = decryptProviderApiKey(row.encrypted_refresh_token);
          if (clientSecret && refreshToken) {
            return {
              type: 'oauth',
              clientId: row.oauth_client_id,
              clientSecret,
              refreshToken,
              connectedEmail: row.connected_google_email || '',
              source: 'oauth',
            };
          }
        }
        if (row.service_account_email && row.encrypted_private_key) {
          const decrypted = decryptProviderApiKey(row.encrypted_private_key);
          if (decrypted) {
            return {
              type: 'service_account',
              clientEmail: row.service_account_email,
              privateKey: String(decrypted).replace(/\\n/g, '\n'),
              source: 'saved',
            };
          }
        }
      }
    } catch {
      // table may not exist yet; fall through to env
    }
  }
  const envCreds = getEnvServiceAccountCredentials();
  return envCreds ? { type: 'service_account', ...envCreds } : null;
}

export function isGoogleWorkspaceSyncConfigured() {
  return Boolean(getEnvServiceAccountCredentials());
}

export async function isGoogleWorkspaceSyncConfiguredAsync(supabase = null) {
  return Boolean(await resolveServiceAccountCredentials(supabase));
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function getGoogleAccessToken(supabase = null) {
  const creds = await resolveServiceAccountCredentials(supabase);
  if (!creds) return null;

  if (creds.type === 'oauth') {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload?.access_token) {
      throw new Error(
        payload?.error_description ||
          payload?.error ||
          'Google OAuth refresh failed. Reconnect your Google account in Owner → Settings.'
      );
    }
    return payload.access_token;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3500,
      iat: now,
    })
  );

  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${header}.${claim}`);
  sign.end();
  const signature = base64UrlEncode(sign.sign(creds.privateKey));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.access_token) {
    throw new Error(payload?.error_description || payload?.error || 'Google OAuth token exchange failed.');
  }
  return payload.access_token;
}

export async function testGoogleDriveFolderAccess({ supabase, folderUrl = '' }) {
  const accessToken = await getGoogleAccessToken(supabase);
  if (!accessToken) {
    throw new Error('Google Service Account credentials are not configured yet.');
  }
  const folderId = extractGoogleDriveFolderId(folderUrl);
  if (!folderId) {
    return {
      ok: true,
      message: 'Google OAuth token verified! Share each client Resume Folder with your Service Account email as Editor.',
    };
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?supportsAllDrives=true&fields=id,name,capabilities(canAddChildren)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    }
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.id) {
    throw new Error(
      payload?.error?.message ||
        'Google OAuth succeeded, but the Service Account cannot access that Resume Folder yet. Share the folder with the Service Account email as Editor.'
    );
  }
  if (payload?.capabilities?.canAddChildren === false) {
    throw new Error(
      `Found folder "${payload.name}", but the Service Account only has Viewer access. Change it to Editor so ApplyLoop can upload PDFs.`
    );
  }
  return {
    ok: true,
    folderName: payload.name,
    message: `Connected & verified write access to Drive folder "${payload.name}".`,
  };
}

async function uploadBufferToGoogleDrive({
  accessToken,
  folderId,
  fileName,
  mimeType,
  buffer,
}) {
  const boundary = `applyloop_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
  });

  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const part2 = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([part1, buffer, part2]);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink',
    {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.id) {
    throw new Error(payload?.error?.message || `Google Drive upload failed (${res.status}).`);
  }

  return {
    fileId: payload.id,
    webViewLink: payload.webViewLink || `https://drive.google.com/file/d/${payload.id}/view`,
  };
}

function safeSlug(value, fallback = 'item') {
  return (
    String(value || fallback)
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50) || fallback
  );
}

function normalizeCompanyKey(company = '') {
  return String(company || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

async function resolveCompanyApplicationCount(supabase, row) {
  try {
    const { data: siblings } = await supabase
      .from('applications')
      .select('id, company, created_at')
      .eq('client_id', row.client_id)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    const targetKey = normalizeCompanyKey(row.company);
    if (!targetKey || !Array.isArray(siblings) || siblings.length === 0) return 1;

    const matching = siblings.filter((s) => normalizeCompanyKey(s.company) === targetKey);
    const idx = matching.findIndex((s) => s.id === row.id);
    return idx >= 0 ? idx + 1 : Math.max(1, matching.length);
  } catch {
    return 1;
  }
}

/**
 * Archives the tailored `.pdf` resume & optional confirmation snapshot to Supabase Storage,
 * and pushes BOTH to the client's Google Drive Resume Folder (`<Company_Name>_<count>.pdf`
 * and `<Company_Name>_<count>_Snapshot.pdf`) + appends a row to the client's Google Sheet Tracker.
 */
export async function syncApplicationArtifacts({
  supabase,
  application,
  client = null,
  clientName = 'Client',
  actorUserId = null,
  tailoredResumeText = '',
  proofSnapshotBuffer = null,
  proofSnapshotName = '',
  proofSnapshotMime = 'image/png',
  proofConfirmationNote = '',
  withdrawPendingProof = false,
}) {
  // Acquire a short lease before contacting storage. A retry always reloads the persisted state.
  const lease = crypto.randomUUID();
  const expectedHash = proofSnapshotBuffer
    ? crypto.createHash('sha256').update(proofSnapshotBuffer).digest('hex') : null;
  const now = Date.now();
  const { data: current, error: lockError } = await supabase.from('applications')
    .update({ ...(expectedHash ? { pending_proof_hash: expectedHash } : {}),
      artifact_sync_token: lease, artifact_sync_until: new Date(now + 180000).toISOString(),
      sync_status: 'sync_error', sync_message: 'Archive pending. Retry if the upload was interrupted.' })
    .eq('id', application.id).or('artifact_sync_until.is.null,artifact_sync_until.lt.' + new Date(now).toISOString())
    .select('*').maybeSingle();
  if (lockError || !current) throw new Error('Archive is busy or unavailable. Retry shortly.');
  let row = current;
  async function save(patch) {
    const { data, error } = await supabase.from('applications').update(patch)
      .eq('id', row.id).eq('artifact_sync_token', lease).select('*').single();
    if (error || !data) throw new Error('Archive metadata could not be saved.');
    row = data;
  }
  const storage = supabase.storage.from('client-resumes');
  const clean = String(row.tailored_resume_text || tailoredResumeText || '').trim();
  const owner = client?.user_id || row.client_id;
  const companyCount = await resolveCompanyApplicationCount(supabase, row);
  const pdfName = formatCompanyCountPdfFileName(row.company, companyCount);
  const snapshotPdfName = formatCompanySnapshotPdfFileName(row.company, companyCount);
  const folderId = extractGoogleDriveFolderId(client?.resume_folder_url);
  const spreadsheetId = extractGoogleSpreadsheetId(client?.tracking_sheet_url);
  const configured = await isGoogleWorkspaceSyncConfiguredAsync(supabase);
  const steps = {
    resume: clean ? 'pending' : 'not_required',
    proof: current.pending_proof_hash || proofSnapshotBuffer || proofConfirmationNote ? 'pending' : row.proof_snapshot_path ? 'saved' : 'not_attached',
    drive: configured && folderId ? 'pending' : 'not_configured',
    tracker: configured && spreadsheetId ? 'pending' : 'not_configured',
    triage: 'pending',
  };
  let trackerIssue = '';
  let driveIssue = '';
  async function step(key, work) {
    if (steps[key] !== 'pending') return;
    try {
      await work();
      steps[key] = 'saved';
    } catch (error) {
      console.error('Archive step failed', row.id, key, error.message || error.code || error.name);
      if (key === 'drive' && error.message) {
        driveIssue = error.message.includes('storage quota')
          ? ' Service Accounts cannot upload to personal Gmail Drive folders — connect your Google Account via OAuth in Owner → Settings.'
          : ' ' + String(error.message).slice(0, 180);
      }
      if (key === 'tracker' && error.message?.includes('column J')) trackerIssue = ' ' + error.message;
      steps[key] = 'failed';
    }
  }
  let pdf;
  try {
    await step('resume', async () => {
      const hash = hashNormalizedResume(clean);
      if (!row.scored_at || row.resume_content_hash !== hash) {
        const score = computeThreeLensScores({ resumeText: clean, jobDescription:
          Array.isArray(row.job_details) ? row.job_details.join('\n') : String(row.job_details || ''),
          company: row.company, position: row.position });
        await save({ resume_content_hash: hash, ats_score: score.atsScore, recruiter_score: score.recruiterScore,
          hiring_manager_score: score.hiringManagerScore, scoring_summary: score,
          scoring_source: score.scoringSource || 'deterministic', scored_at: new Date().toISOString() });
      }
      if (row.tailored_resume_pdf_path) return;
      pdf = await buildApplyLoopPdfBuffer(parseResumeTextToTemplate(clean, {
        fullName: /^client$/i.test(clientName) ? '' : clientName,
      }));
      const path = owner + '/applications/' + row.id + '/' + pdfName;
      const { error } = await storage.upload(path, pdf, { contentType: 'application/pdf', upsert: true });
      if (error) throw error;
      await save({ tailored_resume_pdf_path: path, resume_name: pdfName });
    });

    await step('proof', async () => {
      if (row.pending_proof_hash && !expectedHash && !withdrawPendingProof) {
        throw new Error('Reattach the missing screenshot.');
      }
      const patch = {};
      if (row.pending_proof_hash) patch.pending_proof_hash = null;
      if (proofConfirmationNote?.trim()) patch.proof_confirmation_note = proofConfirmationNote.trim().slice(0,2000);
      if (proofSnapshotBuffer) {
        const hash = expectedHash;
        if (row.proof_snapshot_hash !== hash || !row.proof_snapshot_path) {
          const ext = { 'image/png':'.png', 'image/jpeg':'.jpg', 'image/webp':'.webp' }[proofSnapshotMime];
          const name = safeSlug(proofSnapshotName.replace(/\.[^.]+$/, ''), 'Confirmation') + ext;
          const path = owner + '/proofs/' + row.id + '/' + hash + ext;
          const { error } = await storage.upload(path, proofSnapshotBuffer, { contentType: proofSnapshotMime, upsert: true });
          if (error) throw error;
          Object.assign(patch, { proof_snapshot_path: path, proof_snapshot_name: name,
            proof_snapshot_hash: hash, proof_uploaded_at: new Date().toISOString(), proof_uploaded_by: actorUserId,
            drive_snapshot_url: null });
        }
      }
      if (Object.keys(patch).length) await save(patch);
    });

    await step('triage', () => autoTriageApplication({
      supabase, application: row, client, fallbackAuditorId: actorUserId,
    }));
    let token;
    const getToken = () => token ||= getGoogleAccessToken(supabase);
    async function download(path) {
      const { data, error } = await storage.download(path);
      if (error || !data) throw new Error('Stored file unavailable');
      return Buffer.from(await data.arrayBuffer());
    }
    await step('drive', async () => {
      if (row.tailored_resume_pdf_path && !row.drive_resume_url) {
        const uploaded = await uploadBufferToGoogleDrive({ accessToken: await getToken(), folderId,
          fileName: pdfName, mimeType: 'application/pdf', buffer: pdf || await download(row.tailored_resume_pdf_path) });
        await save({ drive_resume_url: uploaded.webViewLink });
      }
      if (row.proof_snapshot_path && !row.drive_snapshot_url) {
        const path = row.proof_snapshot_path;
        const rawBuf = await download(path);
        const rawMime = /\.jpe?g$/i.test(path)
          ? 'image/jpeg'
          : /\.webp$/i.test(path)
            ? 'image/webp'
            : 'image/png';
        const wrapped = await buildSnapshotPdfBuffer({
          imageBuffer: rawBuf,
          mimeType: rawMime,
          company: row.company,
          position: row.position,
          clientName,
          appliedAt: row.applied_at || row.created_at,
          applicationId: row.id,
        });
        const driveSnapshotFileName = wrapped.isPdf
          ? snapshotPdfName
          : snapshotPdfName.replace(/\.pdf$/i, wrapped.ext || '.webp');
        const uploaded = await uploadBufferToGoogleDrive({
          accessToken: await getToken(),
          folderId,
          fileName: driveSnapshotFileName,
          mimeType: wrapped.mimeType,
          buffer: wrapped.buffer,
        });
        await save({
          drive_snapshot_url: uploaded.webViewLink,
          proof_snapshot_name: driveSnapshotFileName,
        });
      }
      if (steps.resume === 'failed' || steps.proof === 'failed') throw new Error('Waiting for files');
    });
    await step('tracker', async () => {
      if (['proof','resume','drive'].some(key => steps[key] === 'failed')) throw new Error('Waiting for files');
      await syncTrackerRow({ accessToken: await getToken(), spreadsheetId, row });
      await save({ tracker_sheet_synced_at: new Date().toISOString() });
    });
    const failed = Object.keys(steps).filter(key => steps[key] === 'failed');
    const syncStatus = failed.length ? 'sync_error' :
      steps.drive === 'saved' || steps.tracker === 'saved' ? 'synced_google' : 'archived_locally';
    const syncMessage = row.pending_proof_hash
      ? 'Screenshot not saved. Reattach it in Tracker or withdraw the pending upload.'
      : failed.length ? 'Retry needed for ' + failed.join(', ') + '.' + driveIssue + trackerIssue :
      syncStatus === 'synced_google' ? 'Saved and synced to configured Google destinations.' : 'Saved in ApplyLoop. Google sync is off.';
    await save({ sync_status: syncStatus, sync_message: syncMessage, artifact_sync_until: null, artifact_sync_token: null });
    return { application: row, syncStatus, syncMessage, steps, googleConfigured: configured };
  } catch (error) {
    await supabase.from('applications').update({ artifact_sync_until: null, artifact_sync_token: null })
      .eq('id', row.id).eq('artifact_sync_token', lease);
    throw error;
  }
}

// Column J stores the immutable application ID. A lost append response can be reconciled on retry.
export async function syncTrackerRow({ accessToken, spreadsheetId, row, request = fetch }) {
  const root = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(spreadsheetId) + '/values/';
  const headers = { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
  const lookup = await request(root + 'J:J', { headers, signal: AbortSignal.timeout(15000) });
  if (!lookup.ok) throw new Error('Tracker lookup failed.');
  const keys = (await lookup.json()).values || [];
  const index = keys.findIndex(cells => cells[0] === row.id);
  // Older trackers have no ID column. Never append a second row for a known legacy sync.
  if (index < 0 && row.tracker_sheet_synced_at) {
    throw new Error('Existing tracker row needs its application ID in column J.');
  }
  const values = [[(row.applied_at || row.created_at).slice(0,10), row.company, row.position, row.location || '',
    row.job_url || '', row.status, row.drive_resume_url || row.resume_name || '',
    row.drive_snapshot_url || row.proof_snapshot_name || '', row.proof_confirmation_note || '', row.id]];
  if (index >= 0 && row.tracker_sheet_synced_at) {
    const existing = await request(root + 'A' + (index+1) + ':J' + (index+1), {
      headers, signal: AbortSignal.timeout(15000),
    });
    if (!existing.ok) throw new Error('Tracker row unavailable.');
    const previous = (await existing.json()).values?.[0];
    if (previous?.[9] !== row.id) throw new Error('Tracker row moved during sync.');
    if (values[0].every((value,i) => value === previous[i])) return;
  }
  const target = index < 0 ? 'A:J:append?insertDataOption=INSERT_ROWS&' : 'A' + (index+1) + ':J' + (index+1) + '?';
  const result = await request(root + target + 'valueInputOption=RAW', {
    method: index < 0 ? 'POST' : 'PUT', headers, signal: AbortSignal.timeout(15000), body: JSON.stringify({ values }),
  });
  if (!result.ok) throw new Error('Tracker update failed.');
}
