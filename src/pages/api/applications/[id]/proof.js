import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';
import { syncApplicationArtifacts } from '../../../../lib/integrations/googleWorkspaceSync';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const STAFF_ROLES = [
  'applicant',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'admin',
  'owner',
  'operations',
];

function decodeBase64Image(raw = '', declaredMime = '') {
  const str = String(raw || '').trim();
  if (!str) return null;

  let mime = String(declaredMime || '').trim().toLowerCase();
  let b64 = str;

  const dataUriMatch = str.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (dataUriMatch) {
    mime = dataUriMatch[1].toLowerCase();
    b64 = dataUriMatch[2];
  }
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!mime) mime = 'image/png';
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    throw new PortalApiError(400, 'Proof snapshot must be a PNG, JPG, or WEBP image.');
  }

  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) {
    throw new PortalApiError(400, 'Proof snapshot image must be under 8 MB.');
  }
  return { buffer, mime };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    const applicationId = String(req.query.id || '').trim();
    if (!applicationId) {
      throw new PortalApiError(400, 'Application ID is required.');
    }

    const { data: application, error: appErr } = await supabase
      .from('applications')
      .select('*')
      .eq('id', applicationId)
      .maybeSingle();

    if (appErr || !application) {
      throw new PortalApiError(404, 'Application could not be found.');
    }

    const { data: client } = await supabase
      .from('clients')
      .select('id, user_id, main_folder_url, resume_folder_url, tracking_sheet_url')
      .eq('id', application.client_id)
      .maybeSingle();

    const ownerUserId = application.client_user_id || client?.user_id || null;

    if (profile.role === 'user_client') {
      if (ownerUserId !== profile.id) {
        throw new PortalApiError(403, 'You do not have access to this application.');
      }
      if (req.method !== 'GET') {
        throw new PortalApiError(403, 'Only ApplyLoop staff can upload submission proofs.');
      }
    } else if (!STAFF_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'You do not have access to application proofs.');
    }

    const { data: clientProfile } = ownerUserId
      ? await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', ownerUserId)
          .maybeSingle()
      : { data: null };

    const buildSignedResponse = async (appRow) => {
      let proofSnapshotUrl = '';
      let archivedResumePdfUrl = '';
      let archivedResumeDocxUrl = '';

      if (appRow.proof_snapshot_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(appRow.proof_snapshot_path, 300);
        proofSnapshotUrl = signed?.signedUrl || '';
      }

      if (appRow.tailored_resume_pdf_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(appRow.tailored_resume_pdf_path, 300);
        archivedResumePdfUrl = signed?.signedUrl || '';
      }

      if (appRow.tailored_resume_docx_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(appRow.tailored_resume_docx_path, 300);
        archivedResumeDocxUrl = signed?.signedUrl || '';
      }

      return {
        applicationId: appRow.id,
        company: appRow.company,
        position: appRow.position,
        location: appRow.location || '',
        status: appRow.status,
        appliedAt: appRow.applied_at,
        clientName: clientProfile?.full_name || 'Client',
        hasProofSnapshot: Boolean(appRow.proof_snapshot_path || appRow.drive_snapshot_url),
        proofSnapshotUrl,
        proofSnapshotName: appRow.proof_snapshot_name || '',
        proofConfirmationNote: appRow.proof_confirmation_note || '',
        proofUploadedAt: appRow.proof_uploaded_at || null,
        hasArchivedResumePdf: Boolean(appRow.tailored_resume_pdf_path || appRow.drive_resume_url),
        archivedResumePdfUrl,
        hasArchivedResumeDocx: Boolean(appRow.tailored_resume_docx_path || appRow.drive_resume_url),
        archivedResumeDocxUrl,
        resumeName: appRow.resume_name || '',
        driveResumeUrl: appRow.drive_resume_url || '',
        driveSnapshotUrl: appRow.drive_snapshot_url || '',
        trackerSheetSyncedAt: appRow.tracker_sheet_synced_at || null,
        syncStatus: appRow.sync_status || 'archived_locally',
        syncMessage: appRow.sync_message || '',
        clientResumeFolderUrl: client?.resume_folder_url || '',
        clientTrackingSheetUrl: client?.tracking_sheet_url || '',
      };
    };

    if (req.method === 'GET') {
      const payload = await buildSignedResponse(application);
      return res.status(200).json(payload);
    }

    // POST: Upload/paste confirmation snapshot + optional note + archive .docx & sync to Google Drive/Sheet
    const body = req.body || {};
    const decoded = body.imageBase64
      ? decodeBase64Image(body.imageBase64, body.mimeType)
      : null;

    if (!decoded && !String(body.confirmationNote || '').trim() && !body.resyncOnly) {
      throw new PortalApiError(400, 'Upload or paste a confirmation snapshot image (or enter a confirmation note).');
    }

    const syncResult = await syncApplicationArtifacts({
      supabase,
      application,
      client,
      clientName: clientProfile?.full_name || 'Client',
      actorUserId: profile.id,
      tailoredResumeText: application.tailored_resume_text || '',
      proofSnapshotBuffer: decoded?.buffer || null,
      proofSnapshotName: String(body.fileName || '').trim(),
      proofSnapshotMime: decoded?.mime || 'image/png',
      proofConfirmationNote: String(body.confirmationNote || '').trim(),
    });

    const payload = await buildSignedResponse(syncResult.application);
    return res.status(200).json({
      ...payload,
      message: syncResult.syncMessage || 'Submission proof & resume archive updated.',
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Application proof API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process application proof.' : error.message,
    });
  }
}
