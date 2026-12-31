import {
  readFile,
  unlink,
} from 'node:fs/promises';
import {
  basename,
  extname,
} from 'node:path';

import {
  ApiError,
} from '../../../lib/auth/requireAdmin';
import {
  requireClient,
} from '../../../lib/auth/requireClient';
import {
  ALLOWED_RESUME_TYPES,
  getFile,
  parseClientForm,
} from '../../../lib/uploads/parseClientForm';

export const config = {
  api: {
    bodyParser: false,
  },
};

const ALLOWED_RESUME_EXTENSIONS =
  new Set([
    '.pdf',
    '.doc',
    '.docx',
  ]);

function createResumeFilename(
  originalFilename
) {
  const extension =
    extname(
      originalFilename
    ).toLowerCase();

  if (
    !ALLOWED_RESUME_EXTENSIONS.has(
      extension
    )
  ) {
    throw new ApiError(
      400,
      'Resume must be a PDF, DOC, or DOCX file.'
    );
  }

  const originalBaseName =
    basename(
      originalFilename,
      extension
    );

  const safeBaseName =
    originalBaseName
      .normalize('NFKD')
      .replace(
        /[^\w.-]+/g,
        '-'
      )
      .replace(
        /^-+|-+$/g,
        ''
      )
      .slice(
        0,
        80
      );

  return (
    `${Date.now()}-` +
    `${safeBaseName || 'resume'}` +
    extension
  );
}

function validateResume(resume) {
  if (!resume) {
    throw new ApiError(
      400,
      'A PDF, DOC, or DOCX resume is required.'
    );
  }

  if (
    !ALLOWED_RESUME_TYPES.has(
      resume.mimetype
    )
  ) {
    throw new ApiError(
      400,
      'Resume must be a PDF, DOC, or DOCX file.'
    );
  }

  return resume;
}

function getDisplayFilename(path) {
  if (!path) {
    return '';
  }

  return basename(path)
    .replace(
      /^\d+-/,
      ''
    );
}

async function getClient(
  supabase,
  profileId
) {
  const {
    data: client,
    error,
  } = await supabase
    .from('clients')
    .select(
      'id, user_id, resume_path, tailored_resume_path, tailored_resume_url, tailored_resume_text, tailored_resume_json, tailored_resume_updated_at'
    )
    .eq(
      'user_id',
      profileId
    )
    .single();

  if (error || !client) {
    throw new ApiError(
      404,
      'Your client record could not be found.'
    );
  }

  return client;
}

async function getResume(
  req,
  res
) {
  const {
    profile,
    supabase,
  } = await requireClient(req);

  const client =
    await getClient(
      supabase,
      profile.id
    );

  let originalUrl = '';
  if (client.resume_path) {
    const {
      data: signedUrlData,
      error: signedUrlError,
    } = await supabase.storage
      .from('client-resumes')
      .createSignedUrl(client.resume_path, 120);

    if (!signedUrlError && signedUrlData?.signedUrl) {
      originalUrl = signedUrlData.signedUrl;
    }
  }

  let tailoredUrl = '';
  if (client.tailored_resume_path) {
    const {
      data: tailoredSigned,
      error: tailoredErr,
    } = await supabase.storage
      .from('client-resumes')
      .createSignedUrl(client.tailored_resume_path, 120);

    if (!tailoredErr && tailoredSigned?.signedUrl) {
      tailoredUrl = tailoredSigned.signedUrl;
    }
  }

  return res.status(200).json({
    hasResume: Boolean(client.resume_path),
    filename: getDisplayFilename(client.resume_path),
    url: originalUrl,
    hasTailoredResume: Boolean(
      client.tailored_resume_path ||
        client.tailored_resume_text ||
        client.tailored_resume_url
    ),
    tailoredFilename: getDisplayFilename(client.tailored_resume_path),
    tailoredUrl,
    tailoredExternalUrl: client.tailored_resume_url || '',
    tailoredResumeJson: client.tailored_resume_json || null,
    tailoredResumeText: client.tailored_resume_text || '',
    tailoredUpdatedAt: client.tailored_resume_updated_at || null,
  });
}

async function uploadResume(
  req,
  res
) {
  const {
    profile,
    supabase,
  } = await requireClient(req);

  const client =
    await getClient(
      supabase,
      profile.id
    );

  let resume = null;
  let newResumePath = null;

  try {
    const [
      ,
      files,
    ] =
      await parseClientForm(
        req
      );

    resume =
      validateResume(
        getFile(
          files,
          'resume'
        )
      );

    const originalFilename =
      resume.originalFilename ||
      'resume.pdf';

    const resumeFilename =
      createResumeFilename(
        originalFilename
      );

    newResumePath =
      `${profile.id}/` +
      resumeFilename;

    const resumeBuffer =
      await readFile(
        resume.filepath
      );

    const {
      error: uploadError,
    } = await supabase.storage
      .from(
        'client-resumes'
      )
      .upload(
        newResumePath,
        resumeBuffer,
        {
          cacheControl:
            '3600',
          contentType:
            resume.mimetype,
          upsert: false,
        }
      );

    if (uploadError) {
      console.error(
        'Unable to upload client resume:',
        uploadError
      );

      throw new ApiError(
        500,
        'Your resume could not be uploaded.'
      );
    }

    const {
      error: updateError,
    } = await supabase
      .from('clients')
      .update({
        resume_path:
          newResumePath,
      })
      .eq(
        'id',
        client.id
      );

    if (updateError) {
      await supabase.storage
        .from(
          'client-resumes'
        )
        .remove([
          newResumePath,
        ]);

      console.error(
        'Unable to save client resume path:',
        updateError
      );

      throw new ApiError(
        500,
        'Your resume could not be saved.'
      );
    }

    if (
      client.resume_path &&
      client.resume_path !==
        newResumePath
    ) {
      const {
        error: removeOldError,
      } = await supabase.storage
        .from(
          'client-resumes'
        )
        .remove([
          client.resume_path,
        ]);

      if (removeOldError) {
        console.warn(
          'Unable to remove previous client resume:',
          removeOldError
        );
      }
    }

    const displayName = getDisplayFilename(newResumePath);

    await supabase.from('client_change_flags').insert({
      client_id: client.id,
      client_user_id: profile.id,
      change_type: 'resume',
      summary: `${profile.full_name || 'Client'} ${client.resume_path ? 'replaced' : 'uploaded'} their resume (${displayName}).`,
      changed_fields: ['resume_path'],
    });

    return res
      .status(200)
      .json({
        message:
          client.resume_path
            ? 'Resume replaced successfully.'
            : 'Resume uploaded successfully.',
        hasResume: true,
        filename: displayName,
      });
  } finally {
    if (resume?.filepath) {
      try {
        await unlink(
          resume.filepath
        );
      } catch (
        temporaryFileError
      ) {
        if (
          temporaryFileError.code !==
          'ENOENT'
        ) {
          console.warn(
            'Unable to remove temporary resume file:',
            temporaryFileError
          );
        }
      }
    }
  }
}

export default async function handler(
  req,
  res
) {
  if (
    !['GET', 'POST'].includes(
      req.method
    )
  ) {
    res.setHeader(
      'Allow',
      'GET, POST'
    );

    return res
      .status(405)
      .json({
        error:
          'Method not allowed.',
      });
  }

  try {
    if (
      req.method ===
      'GET'
    ) {
      return await getResume(
        req,
        res
      );
    }

    return await uploadResume(
      req,
      res
    );
  } catch (error) {
    const statusCode =
      error instanceof ApiError
        ? error.statusCode
        : error.httpCode ||
          500;

    if (statusCode >= 500) {
      console.error(
        'Client resume API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to process your resume right now.'
            : error.message,
      });
  }
}
