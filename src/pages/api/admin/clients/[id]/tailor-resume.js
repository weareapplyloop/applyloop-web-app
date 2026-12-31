import { readFile, unlink } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { ApiError, requireAdmin } from '../../../../../lib/auth/requireAdmin';
import {
  ALLOWED_RESUME_TYPES,
  getField,
  getFile,
  parseClientForm,
} from '../../../../../lib/uploads/parseClientForm';
import { extractResumeTextFromUrl } from '../../../../../lib/ai/extractResumeText';
import {
  formatTemplateDataToPlainText,
  normalizeTemplateData,
  parseResumeTextToTemplate,
  structureResumeWithTemplate,
} from '../../../../../lib/resumes/applyloopResumeTemplate';
import { buildApplyLoopDocxBuffer } from '../../../../../lib/resumes/buildApplyLoopDocx';
import { resolveCanonicalClientProfile } from '../../../../../lib/clients/buildCanonicalClientProfile';

export const config = {
  api: {
    bodyParser: false,
  },
};

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);

function getDisplayFilename(path) {
  if (!path) return '';
  return basename(path).replace(/^\d+-/, '');
}

function getClientId(req) {
  const value = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  if (!value) throw new ApiError(400, 'Client ID is required.');
  return value;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'Invalid JSON body.');
  }
}

async function loadClientBundle(supabase, clientId) {
  const { data: client, error: clientError } = await supabase
    .from('clients')
    .select(
      'id, user_id, resume_path, tailored_resume_path, tailored_resume_url, tailored_resume_text, tailored_resume_json, tailored_resume_updated_at, gender, address, state_province, disability, veteran, linkedin_url, portfolio_url, main_folder_url, resume_folder_url, tracking_sheet_url, status'
    )
    .eq('id', clientId)
    .single();

  if (clientError || !client) {
    throw new ApiError(404, 'Client could not be found.');
  }

  const [{ data: profile }, { data: onboarding }] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, full_name, phone, country, timezone, updated_at')
      .eq('id', client.user_id)
      .maybeSingle(),
    supabase
      .from('client_onboarding_forms')
      .select('answers, status, updated_at')
      .eq('user_id', client.user_id)
      .maybeSingle(),
  ]);

  const canonical = resolveCanonicalClientProfile({ profile, client, onboarding });
  return { client, profile, onboarding, canonical };
}

async function buildSignedPayload(supabase, client, canonical) {
  let originalUrl = '';
  let tailoredUrl = '';

  if (client.resume_path) {
    const { data } = await supabase.storage
      .from('client-resumes')
      .createSignedUrl(client.resume_path, 300);
    originalUrl = data?.signedUrl || '';
  }

  if (client.tailored_resume_path) {
    const { data } = await supabase.storage
      .from('client-resumes')
      .createSignedUrl(client.tailored_resume_path, 300);
    tailoredUrl = data?.signedUrl || '';
  }

  return {
    clientId: client.id,
    clientName: canonical.fullName || 'Client',
    clientInfo: {
      fullName: canonical.fullName,
      email: canonical.email,
      phone: canonical.phone,
      linkedinUrl: canonical.linkedinUrl,
      currentLocation: canonical.currentLocation,
    },
    originalResume: {
      hasResume: Boolean(client.resume_path),
      filename: getDisplayFilename(client.resume_path),
      url: originalUrl,
    },
    tailoredResume: {
      hasResume: Boolean(
        client.tailored_resume_path ||
          client.tailored_resume_text ||
          client.tailored_resume_url
      ),
      filename: getDisplayFilename(client.tailored_resume_path),
      url: tailoredUrl,
      externalUrl: client.tailored_resume_url || '',
      templateData: client.tailored_resume_json || null,
      resumeText: client.tailored_resume_text || '',
      updatedAt: client.tailored_resume_updated_at || null,
    },
  };
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile: adminProfile, supabase } = await requireAdmin(req);
    const clientId = getClientId(req);
    const { client, canonical } = await loadClientBundle(supabase, clientId);

    if (req.method === 'GET') {
      const payload = await buildSignedPayload(supabase, client, canonical);
      return res.status(200).json(payload);
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    // Multipart upload: Admin directly uploading a Tailored Resume OR Original Resume file
    if (contentType.includes('multipart/form-data')) {
      let uploadedFile = null;
      try {
        const [fields, files] = await parseClientForm(req);
        const uploadType = getField(fields, 'uploadType') === 'original' ? 'original' : 'tailored';
        uploadedFile = getFile(files, 'resume');

        if (!uploadedFile) {
          throw new ApiError(400, 'Please choose a PDF, DOC, or DOCX resume file.');
        }

        const ext = extname(uploadedFile.originalFilename || '').toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_RESUME_TYPES.has(uploadedFile.mimetype)) {
          throw new ApiError(400, 'Resume must be a PDF, DOC, or DOCX file.');
        }

        const safeBase = basename(uploadedFile.originalFilename || 'resume', ext)
          .normalize('NFKD')
          .replace(/[^\w.-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 70) || 'resume';

        const prefix = uploadType === 'tailored' ? 'tailored-' : '';
        const storagePath = `${client.user_id}/${Date.now()}-${prefix}${safeBase}${ext || '.docx'}`;
        const fileBuffer = await readFile(uploadedFile.filepath);

        const { error: uploadError } = await supabase.storage
          .from('client-resumes')
          .upload(storagePath, fileBuffer, {
            cacheControl: '3600',
            contentType:
              uploadedFile.mimetype ||
              (ext === '.pdf'
                ? 'application/pdf'
                : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
            upsert: false,
          });

        if (uploadError) {
          throw new ApiError(500, 'Unable to upload resume file to storage.');
        }

        const nowIso = new Date().toISOString();

        if (uploadType === 'original') {
          await supabase
            .from('clients')
            .update({ resume_path: storagePath, updated_at: nowIso })
            .eq('id', client.id);

          await supabase.from('client_change_flags').insert({
            client_id: client.id,
            client_user_id: client.user_id,
            change_type: 'resume',
            summary: `Admin uploaded a new Original Resume for ${canonical.fullName || 'client'} (${safeBase}${ext}).`,
            changed_fields: ['resume_path'],
          });
        } else {
          // Extract text & template JSON from uploaded tailored resume so previews and Workshop can use it directly
          let extractedText = '';
          let parsedTemplate = null;
          try {
            const { data: signed } = await supabase.storage
              .from('client-resumes')
              .createSignedUrl(storagePath, 120);
            if (signed?.signedUrl) {
              extractedText = await extractResumeTextFromUrl({
                url: signed.signedUrl,
                path: storagePath,
              });
              parsedTemplate = parseResumeTextToTemplate(extractedText, {
                fullName: canonical.fullName,
                email: canonical.email,
                phone: canonical.phone,
                linkedinUrl: canonical.linkedinUrl,
                currentLocation: canonical.currentLocation,
              });
            }
          } catch (extractErr) {
            console.warn('Tailored resume upload text extraction skipped:', extractErr?.message);
          }

          await supabase
            .from('clients')
            .update({
              tailored_resume_path: storagePath,
              tailored_resume_text: extractedText || null,
              tailored_resume_json: parsedTemplate || null,
              tailored_resume_updated_at: nowIso,
              tailored_resume_updated_by: adminProfile.id,
              updated_at: nowIso,
            })
            .eq('id', client.id);

          await supabase.from('client_change_flags').insert({
            client_id: client.id,
            client_user_id: client.user_id,
            change_type: 'resume',
            summary: `Admin uploaded a Tailored Master Resume for ${canonical.fullName || 'client'} (${safeBase}${ext}).`,
            changed_fields: ['tailored_resume_path'],
          });
        }

        const refreshed = await loadClientBundle(supabase, clientId);
        const payload = await buildSignedPayload(supabase, refreshed.client, refreshed.canonical);
        return res.status(200).json({
          message:
            uploadType === 'tailored'
              ? 'Tailored resume uploaded and synced to the client profile.'
              : 'Original resume uploaded.',
          ...payload,
        });
      } finally {
        if (uploadedFile?.filepath) {
          try {
            await unlink(uploadedFile.filepath);
          } catch {
            // ignore cleanup error
          }
        }
      }
    }

    // JSON actions: save_link | format_original | save_edited
    const body = await readJsonBody(req);
    const action = String(body.action || 'format_original');

    if (action === 'save_link') {
      const rawUrl = String(body.tailoredResumeUrl || '').trim();
      if (rawUrl && !/^https?:\/\/\S+/i.test(rawUrl)) {
        throw new ApiError(
          400,
          'Enter a valid http:// or https:// link to the tailored resume.'
        );
      }

      const nowIso = new Date().toISOString();
      const { error: linkErr } = await supabase
        .from('clients')
        .update({
          tailored_resume_url: rawUrl || null,
          tailored_resume_updated_at: nowIso,
          tailored_resume_updated_by: adminProfile.id,
          updated_at: nowIso,
        })
        .eq('id', client.id);

      if (linkErr) {
        throw new ApiError(500, 'Could not save the tailored resume link.');
      }

      if (rawUrl) {
        await supabase.from('client_change_flags').insert({
          client_id: client.id,
          client_user_id: client.user_id,
          change_type: 'resume',
          summary: `Admin linked a Tailored Resume URL for ${canonical.fullName || 'client'} (accessible across all portals).`,
          changed_fields: ['tailored_resume_url'],
        });
      }

      const refreshed = await loadClientBundle(supabase, clientId);
      const payload = await buildSignedPayload(supabase, refreshed.client, refreshed.canonical);
      return res.status(200).json({
        message: rawUrl
          ? 'Tailored resume link saved and shared across Client, Applicant, Owner, Chief Applicant, and Auditor portals.'
          : 'Tailored resume link cleared.',
        ...payload,
      });
    }

    if (action === 'format_original') {
      if (!client.resume_path) {
        throw new ApiError(
          400,
          'This client has no Original Resume uploaded yet. Upload an Original Resume first or upload a Tailored Resume directly.'
        );
      }

      const { data: signed, error: signErr } = await supabase.storage
        .from('client-resumes')
        .createSignedUrl(client.resume_path, 300);

      if (signErr || !signed?.signedUrl) {
        throw new ApiError(500, 'Could not access the client Original Resume.');
      }

      const rawText = await extractResumeTextFromUrl({
        url: signed.signedUrl,
        path: client.resume_path,
      });

      const structured = await structureResumeWithTemplate({
        rawText,
        clientInfo: {
          fullName: canonical.fullName,
          email: canonical.email,
          phone: canonical.phone,
          linkedinUrl: canonical.linkedinUrl,
          currentLocation: canonical.currentLocation,
        },
        targetNotes: String(body.targetNotes || ''),
        telemetry: {
          userId: adminProfile?.id || null,
          userRole: adminProfile?.role || 'admin',
          clientId: client.id,
          workflow: 'admin_resume_studio',
        },
      });

      const docxBuffer = await buildApplyLoopDocxBuffer(structured.templateData);
      const safeSlug =
        (canonical.fullName || 'Client')
          .normalize('NFKD')
          .replace(/[^\w.-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 50) || 'Client';
      const storagePath = `${client.user_id}/${Date.now()}-tailored-${safeSlug}-ApplyLoop.docx`;

      const { error: uploadError } = await supabase.storage
        .from('client-resumes')
        .upload(storagePath, docxBuffer, {
          cacheControl: '3600',
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          upsert: false,
        });

      if (uploadError) {
        throw new ApiError(500, 'Could not save the formatted tailored .docx resume.');
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from('clients')
        .update({
          tailored_resume_path: storagePath,
          tailored_resume_text: structured.plainText,
          tailored_resume_json: structured.templateData,
          tailored_resume_updated_at: nowIso,
          tailored_resume_updated_by: adminProfile.id,
          updated_at: nowIso,
        })
        .eq('id', client.id);

      await supabase.from('client_change_flags').insert({
        client_id: client.id,
        client_user_id: client.user_id,
        change_type: 'resume',
        summary: `Admin tailored ${canonical.fullName || 'client'}'s resume into the ApplyLoop Master Template.`,
        changed_fields: ['tailored_resume_path', 'tailored_resume_json'],
      });

      const refreshed = await loadClientBundle(supabase, clientId);
      const payload = await buildSignedPayload(supabase, refreshed.client, refreshed.canonical);
      return res.status(200).json({
        message: 'Original resume tailored to the ApplyLoop Word template and saved to the client profile.',
        mode: structured.mode,
        ...payload,
      });
    }

    if (action === 'save_edited') {
      const incomingText = String(body.resumeText || '').trim();
      const templateData =
        body.templateData && typeof body.templateData === 'object'
          ? normalizeTemplateData(body.templateData)
          : parseResumeTextToTemplate(incomingText, {
              fullName: canonical.fullName,
              email: canonical.email,
              phone: canonical.phone,
              linkedinUrl: canonical.linkedinUrl,
              currentLocation: canonical.currentLocation,
            });

      const plainText = incomingText || formatTemplateDataToPlainText(templateData);
      const docxBuffer = await buildApplyLoopDocxBuffer(templateData);
      const safeSlug =
        (canonical.fullName || 'Client')
          .normalize('NFKD')
          .replace(/[^\w.-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 50) || 'Client';
      const storagePath = `${client.user_id}/${Date.now()}-tailored-${safeSlug}-ApplyLoop.docx`;

      const { error: uploadError } = await supabase.storage
        .from('client-resumes')
        .upload(storagePath, docxBuffer, {
          cacheControl: '3600',
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          upsert: false,
        });

      if (uploadError) {
        throw new ApiError(500, 'Could not save the updated tailored .docx resume.');
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from('clients')
        .update({
          tailored_resume_path: storagePath,
          tailored_resume_text: plainText,
          tailored_resume_json: templateData,
          tailored_resume_updated_at: nowIso,
          tailored_resume_updated_by: adminProfile.id,
          updated_at: nowIso,
        })
        .eq('id', client.id);

      await supabase.from('client_change_flags').insert({
        client_id: client.id,
        client_user_id: client.user_id,
        change_type: 'resume',
        summary: `Admin updated the Tailored Master Resume for ${canonical.fullName || 'client'}.`,
        changed_fields: ['tailored_resume_path', 'tailored_resume_text'],
      });

      const refreshed = await loadClientBundle(supabase, clientId);
      const payload = await buildSignedPayload(supabase, refreshed.client, refreshed.canonical);
      return res.status(200).json({
        message: 'Tailored resume saved (.docx regenerated) and synced to client profile.',
        ...payload,
      });
    }

    throw new ApiError(400, 'Unsupported action.');
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Admin tailor-resume API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process client resume right now.' : error.message,
    });
  }
}
