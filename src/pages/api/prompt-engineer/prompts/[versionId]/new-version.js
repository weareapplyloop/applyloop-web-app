import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../../lib/auth/requirePromptEngineer';


function getVersionId(req) {
  const value =
    req.query.versionId;

  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    throw new PortalApiError(
      400,
      'Prompt version is required.'
    );
  }

  return value.trim();
}


function normalizeOptionalPromptText(body) {
  const source =
    body &&
    typeof body === 'object'
      ? body
      : {};

  if (
    source.promptText === undefined ||
    source.promptText === null
  ) {
    return null;
  }

  if (
    typeof source.promptText !==
    'string'
  ) {
    throw new PortalApiError(
      400,
      'Prompt text must be text.'
    );
  }

  const promptText =
    source.promptText.trim();

  if (!promptText) {
    throw new PortalApiError(
      400,
      'Prompt text cannot be empty.'
    );
  }

  if (promptText.length > 200000) {
    throw new PortalApiError(
      400,
      'Prompt text is too long.'
    );
  }

  return promptText;
}


export default async function handler(
  req,
  res
) {
  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  if (req.method !== 'POST') {
    res.setHeader(
      'Allow',
      'POST'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    const {
      supabase,
      profile,
    } =
      await requirePromptEngineer(
        req
      );

    const versionId =
      getVersionId(req);

    const requestedPromptText =
      normalizeOptionalPromptText(
        req.body
      );

    const {
      data: sourceVersion,
      error: sourceError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        template_id,
        version_number,
        prompt_text,
        status
      `)
      .eq(
        'id',
        versionId
      )
      .maybeSingle();

    if (sourceError) {
      return res.status(500).json({
        error:
          'Unable to load source prompt version.',
      });
    }

    if (!sourceVersion) {
      return res.status(404).json({
        error:
          'Source prompt version was not found.',
      });
    }

    if (
      sourceVersion.status ===
      'draft'
    ) {
      return res.status(409).json({
        error:
          'This prompt is already a draft. Edit the existing draft instead.',
      });
    }

    const {
      data: latestVersion,
      error: latestError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        version_number
      `)
      .eq(
        'template_id',
        sourceVersion.template_id
      )
      .order(
        'version_number',
        {
          ascending: false,
        }
      )
      .limit(1)
      .maybeSingle();

    if (
      latestError ||
      !latestVersion
    ) {
      return res.status(500).json({
        error:
          'Unable to determine the latest prompt version.',
      });
    }

    /*
     * Prevent branching history from an older version.
     */
    if (
      latestVersion.id !==
      sourceVersion.id
    ) {
      return res.status(409).json({
        error:
          'A newer prompt version already exists.',
      });
    }

    const nextVersionNumber =
      Number(
        latestVersion.version_number
      ) + 1;

    const {
      data: newVersion,
      error: insertError,
    } = await supabase
      .from('ai_prompt_versions')
      .insert({
        template_id:
          sourceVersion.template_id,

        version_number:
          nextVersionNumber,

        prompt_text:
          requestedPromptText ||
          sourceVersion.prompt_text,

        status:
          'draft',

        created_by:
          profile.id,
      })
      .select(`
        id,
        template_id,
        version_number,
        status,
        created_at
      `)
      .single();

    if (insertError) {
      if (
        insertError.code ===
        '23505'
      ) {
        return res.status(409).json({
          error:
            'A newer prompt version was created. Refresh and try again.',
        });
      }

      console.error(
        'Unable to create prompt version:',
        insertError.code
      );

      return res.status(500).json({
        error:
          'Unable to create prompt version.',
      });
    }

    return res.status(201).json({
      version: {
        id:
          newVersion.id,

        templateId:
          newVersion.template_id,

        versionNumber:
          newVersion.version_number,

        status:
          newVersion.status,

        createdAt:
          newVersion.created_at,
      },
    });

  } catch (error) {
    if (
      error instanceof
      PortalApiError
    ) {
      return res
        .status(error.statusCode)
        .json({
          error:
            error.message,
        });
    }

    console.error(
      'New prompt version API error:',
      error
    );

    return res.status(500).json({
      error:
        'Unable to create prompt version.',
    });
  }
}
