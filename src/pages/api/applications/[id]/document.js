import {
  PortalApiError,
  requirePortalProfile,
} from '../../../../lib/auth/requirePortalProfile';

const ALLOWED_ROLES = new Set([
  'user_client',
  'applicant',
  'chief_applicant',
  'team_auditor',
  'chief_auditor',
  'operations',
  'owner',
  'admin',
]);

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!ALLOWED_ROLES.has(profile.role)) {
      throw new PortalApiError(403, 'You do not have permission to access application documents.');
    }

    const applicationId = String(
      Array.isArray(req.query.id) ? req.query.id[0] : req.query.id || ''
    ).trim();
    const docType = String(
      Array.isArray(req.query.type) ? req.query.type[0] : req.query.type || 'resume'
    ).trim();

    if (!applicationId) {
      throw new PortalApiError(400, 'An Application ID is required.');
    }

    if (!['resume', 'cover_letter'].includes(docType)) {
      throw new PortalApiError(400, 'Document type must be resume or cover_letter.');
    }

    const { data: application, error } = await supabase
      .from('applications')
      .select(
        'id, company, position, client_id, client_user_id, applicant_user_id, resume_name, resume_path, cover_letter_name, cover_letter_path, tailored_resume_text, cover_letter_text'
      )
      .eq('id', applicationId)
      .maybeSingle();

    if (error || !application) {
      throw new PortalApiError(404, 'Application not found.');
    }

    if (profile.role === 'user_client' && application.client_user_id !== profile.id) {
      throw new PortalApiError(403, 'You do not have access to this application document.');
    }

    if (profile.role === 'applicant' && application.applicant_user_id !== profile.id) {
      throw new PortalApiError(403, 'You do not have access to this application document.');
    }

    const storagePath =
      docType === 'resume' ? application.resume_path : application.cover_letter_path;
    const textContent =
      docType === 'resume'
        ? application.tailored_resume_text
        : application.cover_letter_text;
    const filename =
      (docType === 'resume' ? application.resume_name : application.cover_letter_name) ||
      `${application.company || 'ApplyLoop'}-${docType === 'resume' ? 'Resume' : 'Cover-Letter'}.txt`;

    if (storagePath) {
      const { data: signed, error: signError } = await supabase.storage
        .from('client-resumes')
        .createSignedUrl(storagePath, 120);

      if (!signError && signed?.signedUrl) {
        return res.status(200).json({
          mode: 'signed_url',
          url: signed.signedUrl,
          filename,
        });
      }
    }

    if (textContent && String(textContent).trim()) {
      return res.status(200).json({
        mode: 'text',
        filename: filename.endsWith('.txt') ? filename : `${filename.replace(/\.[^.]+$/, '')}.txt`,
        content: textContent,
      });
    }

    // Fallback to client's base resume if resume document was requested
    if (docType === 'resume' && application.client_id) {
      const { data: client } = await supabase
        .from('clients')
        .select('resume_path')
        .eq('id', application.client_id)
        .maybeSingle();

      if (client?.resume_path) {
        const { data: signed } = await supabase.storage
          .from('client-resumes')
          .createSignedUrl(client.resume_path, 120);
        if (signed?.signedUrl) {
          return res.status(200).json({
            mode: 'signed_url',
            url: signed.signedUrl,
            filename,
          });
        }
      }
    }

    throw new PortalApiError(404, 'No file or generated document is available for this application.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Application document download error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to retrieve document right now.' : error.message,
    });
  }
}
