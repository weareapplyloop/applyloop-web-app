import { requirePortalProfile, PortalApiError } from '../../../lib/auth/requirePortalProfile';
import {
  normalizeTemplateData,
  parseResumeTextToTemplate,
} from '../../../lib/resumes/applyloopResumeTemplate';
import { buildApplyLoopDocxBuffer } from '../../../lib/resumes/buildApplyLoopDocx';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    await requirePortalProfile(req);

    const { templateData, resumeText, clientInfo, fileName = 'ApplyLoop-Tailored-Resume' } =
      req.body || {};

    const resolvedData =
      templateData && typeof templateData === 'object'
        ? normalizeTemplateData(templateData)
        : parseResumeTextToTemplate(String(resumeText || ''), clientInfo || {});

    const buffer = await buildApplyLoopDocxBuffer(resolvedData);
    const safeName =
      String(fileName || resolvedData.fullName || 'ApplyLoop-Tailored-Resume')
        .replace(/[^\w.-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 90) || 'ApplyLoop-Tailored-Resume';

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}.docx"`
    );
    return res.status(200).send(buffer);
  } catch (error) {
    const statusCode =
      error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error:
        statusCode >= 500
          ? 'Unable to generate the Word document right now.'
          : error.message,
    });
  }
}
