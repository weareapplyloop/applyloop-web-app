import fs from 'fs';
import formidable from 'formidable';
import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { computeThreeLensScores } from '../../../lib/ai/threeLensResumeScorer';

export const config = {
  api: {
    bodyParser: false,
  },
};

function parseForm(req) {
  const form = formidable({
    maxFileSize: 10 * 1024 * 1024,
    keepExtensions: true,
  });
  return new Promise((resolve, reject) => {
    form.parse(req, (err, fields, files) => {
      if (err) return reject(err);
      resolve({ fields, files });
    });
  });
}

async function extractTextFromUploadedFile(file) {
  const filePath = file.filepath;
  const originalName = String(file.originalFilename || 'golden-resume').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  if (originalName.endsWith('.txt') || originalName.endsWith('.md') || mime.includes('text/plain')) {
    return fs.readFileSync(filePath, 'utf8');
  }

  if (originalName.endsWith('.pdf') || mime.includes('pdf')) {
    const pdfParseMod = await import('pdf-parse');
    const pdfParse = pdfParseMod.default || pdfParseMod;
    const buffer = fs.readFileSync(filePath);
    const parsed = await pdfParse(buffer);
    return String(parsed?.text || '');
  }

  if (originalName.endsWith('.docx') || originalName.endsWith('.doc') || mime.includes('word')) {
    const WordExtractorMod = await import('word-extractor');
    const WordExtractor = WordExtractorMod.default || WordExtractorMod;
    const extractor = new WordExtractor();
    const doc = await extractor.extract(filePath);
    return String(doc?.getBody?.() || '');
  }

  throw new PortalApiError(400, 'Upload a .pdf, .docx, or .txt Golden Reference Resume.');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  let uploadedPath = '';
  try {
    const { profile } = await requirePortalProfile(req);
    if (!['prompt_engineer', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Prompt Engineer, Admin, or Owner access is required.');
    }

    const { fields, files } = await parseForm(req);
    const rawFile = files?.file;
    const file = Array.isArray(rawFile) ? rawFile[0] : rawFile;
    if (!file?.filepath) {
      throw new PortalApiError(400, 'Attach a Golden Reference Resume file (.pdf, .docx, or .txt).');
    }
    uploadedPath = file.filepath;

    const jobDescription = Array.isArray(fields?.jobDescription)
      ? String(fields.jobDescription[0] || '')
      : String(fields?.jobDescription || '');

    const rawText = await extractTextFromUploadedFile(file);
    const cleanedText = rawText
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (cleanedText.length < 40) {
      throw new PortalApiError(
        422,
        'Could not extract readable text from this file. Ensure it is not a scanned image PDF, or paste the text directly.'
      );
    }

    const baselineScores = jobDescription.trim().length >= 30
      ? computeThreeLensScores({
          resumeText: cleanedText,
          jobDescription,
        })
      : null;

    return res.status(200).json({
      fileName: file.originalFilename || 'golden-resume',
      charCount: cleanedText.length,
      wordCount: cleanedText.split(/\s+/).filter(Boolean).length,
      goldenResumeText: cleanedText,
      baselineScores,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Golden resume parse error:', error);
    }
    return res.status(statusCode).json({
      error:
        statusCode >= 500
          ? 'Unable to read the uploaded Golden Reference Resume.'
          : error.message,
    });
  } finally {
    if (uploadedPath && fs.existsSync(uploadedPath)) {
      try {
        fs.unlinkSync(uploadedPath);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}
