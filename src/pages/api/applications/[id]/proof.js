import { requireSubmissionScope } from '../../../../lib/auth/requireSubmissionScope';
import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';
import { decodeProof } from '../../../../lib/uploads/decodeProof';
import { verifySnapshotBeforeSubmission } from '../../../../lib/uploads/checkDuplicateSnapshot';
import {
  isGoogleWorkspaceSyncConfiguredAsync,
  syncApplicationArtifacts,
} from '../../../../lib/integrations/googleWorkspaceSync';
import { parseResumeTextToTemplate } from '../../../../lib/resumes/applyloopResumeTemplate';
import {
  buildApplyLoopPdfBuffer,
  formatCompanyPdfFileName,
} from '../../../../lib/resumes/buildApplyLoopPdf';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

const STAFF_ROLES = [
  'applicant',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'admin',
  'owner',
  'operations',
];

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

    if (appErr) throw new PortalApiError(500, 'Application lookup failed.');
    if (!application) {
      throw new PortalApiError(404, 'Application could not be found.');
    }

    const { data: client } = await supabase
      .from('clients')
      .select('id, user_id, main_folder_url, resume_folder_url, tracking_sheet_url, allow_static_resume')
      .eq('id', application.client_id)
      .maybeSingle();

    if (!client) throw new PortalApiError(500, 'Could not load the client.');
    await requireSubmissionScope(supabase, profile, application);
    const ownerUserId = client?.user_id || null;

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
      let currentRow = appRow;
      const cleanResumeText = String(currentRow.tailored_resume_text || '').trim();

      // Lazily archive <Company_Name>.pdf into Supabase Storage for legacy applications that only stored tailored_resume_text
      if (cleanResumeText && !currentRow.tailored_resume_pdf_path) {
        try {
          const pdfFileName = formatCompanyPdfFileName(currentRow.company);
          const parsed = parseResumeTextToTemplate(cleanResumeText, {
            fullName: clientProfile?.full_name || '',
          });
          const pdfBuffer = await buildApplyLoopPdfBuffer(parsed);
          const folderOwner = ownerUserId || currentRow.client_id;
          const storagePath = `${folderOwner}/applications/${currentRow.id}/${pdfFileName}`;
          const { error: uploadErr } = await supabase.storage
            .from('client-resumes')
            .upload(storagePath, pdfBuffer, {
              contentType: 'application/pdf',
              upsert: true,
            });
          if (!uploadErr) {
            await supabase
              .from('applications')
              .update({
                tailored_resume_pdf_path: storagePath,
                resume_name: pdfFileName,
              })
              .eq('id', currentRow.id);
            currentRow = {
              ...currentRow,
              tailored_resume_pdf_path: storagePath,
              resume_name: pdfFileName,
            };
          }
        } catch {
          // non-blocking; /resume-pdf will also stream dynamically
        }
      }

      let proofSnapshotUrl = '';
      let archivedResumePdfUrl = '';
      let archivedResumeDocxUrl = '';

      if (currentRow.proof_snapshot_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(currentRow.proof_snapshot_path, 300);
        proofSnapshotUrl = signed?.signedUrl || '';
      }

      if (currentRow.tailored_resume_pdf_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(currentRow.tailored_resume_pdf_path, 300);
        archivedResumePdfUrl = signed?.signedUrl || '';
      }

      if (currentRow.tailored_resume_docx_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(currentRow.tailored_resume_docx_path, 300);
        archivedResumeDocxUrl = signed?.signedUrl || '';
      }

      const googleSyncConfigured = await isGoogleWorkspaceSyncConfiguredAsync(supabase);
      const hasTailoredResume = Boolean(
        cleanResumeText ||
          currentRow.tailored_resume_pdf_path ||
          currentRow.drive_resume_url ||
          currentRow.resume_path
      );

      return {
        applicationId: currentRow.id,
        company: currentRow.company,
        jobUrl: currentRow.job_url,
        position: currentRow.position,
        location: currentRow.location || '',
        status: currentRow.status,
        appliedAt: currentRow.applied_at,
        clientName: clientProfile?.full_name || 'Client',
        proofRequired: Boolean(currentRow.pending_proof_hash),
        hasProofSnapshot: Boolean(currentRow.proof_snapshot_path || currentRow.drive_snapshot_url),
        proofSnapshotUrl,
        proofSnapshotName: currentRow.proof_snapshot_name || '',
        proofConfirmationNote: currentRow.proof_confirmation_note || '',
        proofUploadedAt: currentRow.proof_uploaded_at || null,
        hasTailoredResume,
        hasArchivedResumePdf: Boolean(currentRow.tailored_resume_pdf_path || currentRow.drive_resume_url || hasTailoredResume),
        archivedResumePdfUrl,
        hasArchivedResumeDocx: Boolean(currentRow.tailored_resume_docx_path || currentRow.drive_resume_url),
        archivedResumeDocxUrl,
        resumeName: currentRow.resume_name || (hasTailoredResume ? formatCompanyPdfFileName(currentRow.company) : ''),
        driveResumeUrl: currentRow.drive_resume_url || '',
        driveSnapshotUrl: currentRow.drive_snapshot_url || '',
        trackerSheetSyncedAt: currentRow.tracker_sheet_synced_at || null,
        syncStatus: currentRow.sync_status || 'archived_locally',
        syncMessage: currentRow.sync_message || '',
        googleSyncConfigured,
        clientResumeFolderUrl: client?.resume_folder_url || '',
        clientTrackingSheetUrl: client?.tracking_sheet_url || '',
      };
    };

    if (req.method === 'GET') {
      const payload = await buildSignedResponse(application);
      return res.status(200).json(payload);
    }

    // POST: Upload/paste confirmation snapshot + optional note + archive PDF & sync to Google Drive/Sheet
    const body = req.body || {};
    const decoded = body.imageBase64
      ? decodeProof(body.imageBase64, body.mimeType, PortalApiError)
      : null;

    if (!decoded && !String(body.confirmationNote || '').trim() && !body.resyncOnly) {
      throw new PortalApiError(400, 'Upload or paste a confirmation snapshot image (or enter a confirmation note).');
    }

    let snapshotAuditNote = '';
    if (decoded?.buffer) {
      const snapshotCheck = await verifySnapshotBeforeSubmission({
        supabase,
        proofBuffer: decoded.buffer,
        fileName: body.fileName || '',
        clientId: application.client_id,
        actorUserId: profile.id,
        company: application.company || '',
        position: application.position || '',
        jobUrl: application.job_url || '',
        currentApplicationId: application.id,
      });
      if (!snapshotCheck.allowed) {
        throw new PortalApiError(409, snapshotCheck.error);
      }
      snapshotAuditNote = snapshotCheck.auditNote || '';
    }

    const syncResult = await syncApplicationArtifacts({
      supabase,
      application,
      client,
      clientName: clientProfile?.full_name || 'Client',
      actorUserId: profile.id,
      tailoredResumeText: application.tailored_resume_text || '',
      withdrawPendingProof: !decoded && body.withdrawPendingProof === true,
      proofSnapshotBuffer: decoded?.buffer || null,
      proofSnapshotName: String(body.fileName || '').trim(),
      proofSnapshotMime: decoded?.mime || 'image/png',
      proofConfirmationNote: [
        String(body.confirmationNote || '').trim(),
        snapshotAuditNote,
      ]
        .filter(Boolean)
        .join(' · '),
    });

    const payload = await buildSignedResponse(syncResult.application);
    return res.status(200).json({
      ...payload,
      steps: syncResult.steps,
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
