/**
 * ApplyLoop Application Archive + Google Drive & Google Sheets Auto-Sync Engine.
 *
 * When an Applicant completes a tailored resume & submits an application (or uploads
 * a submission confirmation snapshot):
 * 1. Builds & archives the formatted ApplyLoop Master `.docx` resume in Supabase Storage.
 * 2. Archives the Submission Confirmation Snapshot image in Supabase Storage.
 * 3. When Google Service Account credentials are configured (`GOOGLE_SERVICE_ACCOUNT_JSON`
 *    or `GOOGLE_SERVICE_ACCOUNT_EMAIL` + `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`):
 *    - Uploads BOTH the tailored `.docx` resume and confirmation snapshot directly into
 *      the client's Google Drive `resume_folder_url`.
 *    - Appends an updated row to the client's live Google Sheet `tracking_sheet_url`.
 */

import crypto from 'node:crypto';
import { parseResumeTextToTemplate } from '../resumes/applyloopResumeTemplate.js';
import {
  buildApplyLoopPdfBuffer,
  formatCompanyPdfFileName,
} from '../resumes/buildApplyLoopPdf.js';
import { hashNormalizedResume } from '../operations/analyzeOperationsIntegrity.js';
import { computeThreeLensScores } from '../ai/threeLensResumeScorer.js';
import { autoTriageApplication } from '../audits/autoTriageApplication.js';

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

function getServiceAccountCredentials() {
  const rawJson = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email,
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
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
    return { clientEmail: email, privateKey: key };
  }
  return null;
}

export function isGoogleWorkspaceSyncConfigured() {
  return Boolean(getServiceAccountCredentials());
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function getGoogleAccessToken() {
  const creds = getServiceAccountCredentials();
  if (!creds) return null;

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets',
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
    method: 'POST',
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
      method: 'POST',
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

async function appendRowToGoogleSheet({ accessToken, spreadsheetId, values }) {
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/A1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [values] }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error?.message || `Google Sheets append failed (${res.status}).`);
  }
  return payload;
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

/**
 * Archives the tailored `.docx` resume & optional confirmation snapshot to Supabase Storage,
 * and pushes BOTH to the client's Google Drive Resume Folder + appends a row to the client's
 * Google Sheet Application Tracker when Google Service Account credentials are configured.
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
}) {
  const updates = {};
  const messages = [];
  const dateTag = new Date().toISOString().slice(0, 10);
  const companySlug = safeSlug(application.company, 'Company');
  const roleSlug = safeSlug(application.position, 'Role');
  const ownerFolder = application.client_user_id || client?.user_id || application.client_id;

  let pdfBuffer = null;
  const pdfFileName = formatCompanyPdfFileName(application.company);

  // 1. Archive formatted ApplyLoop Master `.pdf` named `<Company_Name>.pdf` in Supabase Storage
  const cleanResume = String(tailoredResumeText || application.tailored_resume_text || '').trim();
  if (cleanResume) {
    const resumeHash = hashNormalizedResume(cleanResume);
    if (resumeHash) {
      updates.resume_content_hash = resumeHash;
    }
    try {
      const jdText = Array.isArray(application.job_details)
        ? application.job_details.join('\n')
        : String(application.job_details || '');
      const threeLens = computeThreeLensScores({
        resumeText: cleanResume,
        jobDescription: jdText,
        company: application.company || '',
        position: application.position || '',
      });
      updates.ats_score = threeLens.atsScore;
      updates.recruiter_score = threeLens.recruiterScore;
      updates.hiring_manager_score = threeLens.hiringManagerScore;
      updates.scoring_summary = threeLens;
      updates.scoring_source = threeLens.scoringSource || 'deterministic';
      updates.scored_at = new Date().toISOString();
    } catch {
      // Non-fatal scoring error
    }
    try {
      const safeFullName =
        clientName && !/^client$/i.test(String(clientName).trim()) ? clientName : '';
      const parsed = parseResumeTextToTemplate(cleanResume, { fullName: safeFullName });

      pdfBuffer = await buildApplyLoopPdfBuffer(parsed);
      const pdfStoragePath = `${ownerFolder}/applications/${application.id}/${pdfFileName}`;
      const { error: pdfUploadErr } = await supabase.storage
        .from('client-resumes')
        .upload(pdfStoragePath, pdfBuffer, {
          contentType: 'application/pdf',
          upsert: true,
        });
      if (!pdfUploadErr) {
        updates.tailored_resume_pdf_path = pdfStoragePath;
        updates.resume_name = pdfFileName;
        messages.push(`Saved ${pdfFileName} in Client Resume Folder`);
      }
    } catch (err) {
      console.error('Resume PDF archive warning:', err?.message || err);
    }
  }

  // 2. Archive Submission Confirmation Snapshot image in Supabase Storage
  let snapshotFileName = '';
  if (proofSnapshotBuffer && Buffer.isBuffer(proofSnapshotBuffer)) {
    const ext =
      proofSnapshotMime === 'image/jpeg'
        ? '.jpg'
        : proofSnapshotMime === 'image/webp'
          ? '.webp'
          : '.png';
    snapshotFileName =
      safeSlug(proofSnapshotName?.replace(/\.[^.]+$/, ''), `Proof_${companySlug}_${roleSlug}_${dateTag}`) +
      ext;
    const snapPath = `${ownerFolder}/proofs/${application.id}/${snapshotFileName}`;
    const { error: snapErr } = await supabase.storage
      .from('client-resumes')
      .upload(snapPath, proofSnapshotBuffer, {
        contentType: proofSnapshotMime || 'image/png',
        upsert: true,
      });
    if (snapErr) {
      throw new Error(`Could not save confirmation snapshot: ${snapErr.message}`);
    }
    updates.proof_snapshot_path = snapPath;
    updates.proof_snapshot_name = snapshotFileName;
    updates.proof_snapshot_hash = crypto
      .createHash('sha256')
      .update(proofSnapshotBuffer)
      .digest('hex');
    updates.proof_uploaded_at = new Date().toISOString();
    if (actorUserId) updates.proof_uploaded_by = actorUserId;
    messages.push('Proof snapshot saved');
  }

  if (typeof proofConfirmationNote === 'string' && proofConfirmationNote.trim()) {
    updates.proof_confirmation_note = proofConfirmationNote.trim().slice(0, 2000);
  }

  // 3. Optional automatic Google Drive Resume Folder upload + Google Sheet Tracker row append
  const resumeFolderId = extractGoogleDriveFolderId(client?.resume_folder_url || '');
  const trackingSheetId = extractGoogleSpreadsheetId(client?.tracking_sheet_url || '');
  const hasGoogleCreds = isGoogleWorkspaceSyncConfigured();

  if (hasGoogleCreds && (resumeFolderId || trackingSheetId)) {
    try {
      const accessToken = await getGoogleAccessToken();

      if (resumeFolderId && pdfBuffer) {
        const uploadedResume = await uploadBufferToGoogleDrive({
          accessToken,
          folderId: resumeFolderId,
          fileName: pdfFileName,
          mimeType: 'application/pdf',
          buffer: pdfBuffer,
        });
        updates.drive_resume_url = uploadedResume.webViewLink;
        messages.push(`${pdfFileName} uploaded to Google Drive Resume Folder`);
      }

      if (resumeFolderId && proofSnapshotBuffer) {
        const uploadedSnap = await uploadBufferToGoogleDrive({
          accessToken,
          folderId: resumeFolderId,
          fileName: snapshotFileName || `Proof_${companySlug}_${dateTag}.png`,
          mimeType: proofSnapshotMime || 'image/png',
          buffer: proofSnapshotBuffer,
        });
        updates.drive_snapshot_url = uploadedSnap.webViewLink;
        messages.push('Snapshot uploaded to Google Drive Resume Folder');
      }

      if (trackingSheetId && !application.tracker_sheet_synced_at) {
        await appendRowToGoogleSheet({
          accessToken,
          spreadsheetId: trackingSheetId,
          values: [
            dateTag,
            application.company || '',
            application.position || '',
            application.location || '',
            application.job_url || '',
            application.status || 'Submitted',
            updates.drive_resume_url || application.drive_resume_url || pdfFileName || '',
            updates.drive_snapshot_url || application.drive_snapshot_url || snapshotFileName || '',
            updates.proof_confirmation_note || application.proof_confirmation_note || '',
          ],
        });
        updates.tracker_sheet_synced_at = new Date().toISOString();
        messages.push('Google Sheet Application Tracker updated');
      }

      updates.sync_status = 'synced_google';
      updates.sync_message = messages.join(' · ');
    } catch (googleErr) {
      console.error('Google Drive/Sheets sync warning:', googleErr?.message || googleErr);
      updates.sync_status = 'sync_error';
      updates.sync_message = `${messages.join(' · ')} (Google sync warning: ${googleErr?.message || 'failed'})`;
    }
  } else {
    updates.sync_status = 'archived_locally';
    updates.sync_message =
      messages.length > 0
        ? `${messages.join(' · ')} (Add GOOGLE_SERVICE_ACCOUNT_JSON to auto-push to Google Drive & Sheet)`
        : 'Archived in ApplyLoop Tracker';
  }

  let finalApplication = application;
  if (Object.keys(updates).length > 0) {
    updates.updated_at = new Date().toISOString();
    const { data: updatedRow } = await supabase
      .from('applications')
      .update(updates)
      .eq('id', application.id)
      .select('*')
      .single();

    finalApplication = updatedRow || { ...application, ...updates };
  }

  // Risk-based zero-cost auto-triage into Audit Queue (non-fatal)
  try {
    await autoTriageApplication({
      supabase,
      application: finalApplication,
      client,
      fallbackAuditorId: actorUserId,
    });
  } catch {
    // Non-fatal triage hook
  }

  return {
    application: finalApplication,
    syncStatus: updates.sync_status || application.sync_status || 'archived_locally',
    syncMessage: updates.sync_message || application.sync_message || '',
    googleConfigured: hasGoogleCreds,
  };
}
