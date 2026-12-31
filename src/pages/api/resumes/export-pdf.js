import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { parseResumeTextToTemplate } from '../../../lib/resumes/applyloopResumeTemplate';
import { buildApplyLoopPdfBuffer } from '../../../lib/resumes/buildApplyLoopPdf';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    await requirePortalProfile(req);

    const { templateData, resumeText, fullName, fileName, inline = false } = req.body || {};

    let structured = templateData;
    if (!structured && resumeText) {
      structured = parseResumeTextToTemplate(resumeText, { fullName: fullName || '' });
    }
    if (!structured) {
      throw new PortalApiError(400, 'Resume content is required to generate PDF.');
    }

    const pdfBuffer = await buildApplyLoopPdfBuffer(structured);
    const safeName =
      String(fileName || structured.fullName || 'ApplyLoop-Tailored-Resume')
        .replace(/[^\w.-]+/g, '_')
        .replace(/\.pdf$/i, '')
        .slice(0, 80) || 'ApplyLoop-Tailored-Resume';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeName}.pdf"`
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to generate PDF resume right now.' : error.message,
    });
  }
}
