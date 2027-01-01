import { requireSubmissionScope } from '../../../../lib/auth/requireSubmissionScope';
import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';
import { parseResumeTextToTemplate } from '../../../../lib/resumes/applyloopResumeTemplate';
import {
  buildApplyLoopPdfBuffer,
  formatCompanyPdfFileName,
} from '../../../../lib/resumes/buildApplyLoopPdf';

const STAFF_ROLES = [
  'applicant',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'admin',
  'owner',
  'operations',
];

/**
 * GET /api/applications/[id]/resume-pdf
 * Streams the submitted tailored resume as a real PDF (`application/pdf`, inline by default
 * or `attachment` when `?download=1`), lazily archiving it into Supabase Storage as
 * `<Company_Name>.pdf` on first access so every dashboard & profile reflects it cleanly.
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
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

    // Resolve client record & profile reliably via clients.id
    const { data: clientRow, error: clientError } = await supabase
      .from('clients')
      .select('id, user_id')
      .eq('id', application.client_id)
      .maybeSingle();

    await requireSubmissionScope(supabase, profile, application);
    if (clientError || !clientRow) throw new PortalApiError(500, 'Client lookup failed.');
    const ownerUserId = clientRow?.user_id || null;

    if (profile.role === 'user_client') {
      if (ownerUserId !== profile.id) {
        throw new PortalApiError(403, 'You do not have access to this application.');
      }
    } else if (!STAFF_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'You do not have access to this application resume.');
    }

    const { data: clientProfile } = ownerUserId
      ? await supabase
          .from('profiles')
          .select('full_name, email')
          .eq('id', ownerUserId)
          .maybeSingle()
      : { data: null };

    const clientName = String(clientProfile?.full_name || '').trim();
    const pdfFileName = formatCompanyPdfFileName(application.company);

    const download = String(req.query.download || '') === '1';
    const disposition = download ? 'attachment' : 'inline';

    // 1. If a saved PDF already exists in Supabase Storage (and isn't a stale generic Client_ file), stream it directly
    const existingPdfPath =
      application.tailored_resume_pdf_path &&
      !String(application.tailored_resume_pdf_path).includes('/Client_')
        ? application.tailored_resume_pdf_path
        : String(application.resume_path || '').toLowerCase().endsWith('.pdf')
          ? application.resume_path
          : '';

    if (existingPdfPath) {
      const { data: fileBlob, error: dlErr } = await supabase.storage
        .from('client-resumes')
        .download(existingPdfPath);

      if (!dlErr && fileBlob) {
        const arrayBuf = await fileBlob.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `${disposition}; filename="${pdfFileName}"`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.status(200).send(buf);
      }
    }

    // 2. Otherwise build the crisp ApplyLoop Master Template PDF from tailored_resume_text
    const cleanResume = String(application.tailored_resume_text || '').trim();
    if (!cleanResume) {
      throw new PortalApiError(404, 'No tailored resume is attached to this application yet.');
    }

    const parsed = parseResumeTextToTemplate(cleanResume, {
      fullName: clientName,
      email: clientProfile?.email || '',
    });
    const pdfBuffer = await buildApplyLoopPdfBuffer(parsed);

    // Lazily archive the generated PDF into Supabase Storage as <Company_Name>.pdf
    try {
      const folderOwner = ownerUserId || application.client_id;
      const storagePath = `${folderOwner}/applications/${application.id}/${pdfFileName}`;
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
          .eq('id', application.id);
      }
    } catch {
      // Best-effort archival
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${pdfFileName}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load PDF resume right now.' : error.message,
    });
  }
}
