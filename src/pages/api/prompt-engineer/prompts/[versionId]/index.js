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


function normalizePromptText(body) {
  const source =
    body &&
    typeof body === 'object'
      ? body
      : {};

  const promptText =
    typeof source.promptText === 'string'
      ? source.promptText.trim()
      : '';

  if (!promptText) {
    throw new PortalApiError(
      400,
      'Prompt text is required.'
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


async function loadVersion({
  supabase,
  versionId,
}) {
  const {
    data: version,
    error: versionError,
  } = await supabase
    .from('ai_prompt_versions')
    .select(`
      id,
      template_id,
      version_number,
      prompt_text,
      status,
      approved_at,
      created_at
    `)
    .eq(
      'id',
      versionId
    )
    .maybeSingle();

  if (versionError) {
    throw new PortalApiError(
      500,
      'Unable to load prompt version.'
    );
  }

  if (!version) {
    throw new PortalApiError(
      404,
      'Prompt version was not found.'
    );
  }

  return version;
}


async function handleGet({
  supabase,
  versionId,
  res,
}) {
  const version =
    await loadVersion({
      supabase,
      versionId,
    });

  const {
    data: template,
    error: templateError,
  } = await supabase
    .from('ai_prompt_templates')
    .select(`
      id,
      name,
      description,
      workflow,
      scope,
      client_id,
      composition,
      created_at
    `)
    .eq(
      'id',
      version.template_id
    )
    .maybeSingle();

  if (
    templateError ||
    !template
  ) {
    return res.status(500).json({
      error:
        'Unable to load prompt template.',
    });
  }

  const {
    data: deployment,
    error: deploymentError,
  } = await supabase
    .from('ai_prompt_deployments')
    .select(`
      id,
      version_id,
      deployed_at,
      deactivated_at
    `)
    .eq(
      'template_id',
      template.id
    )
    .is(
      'deactivated_at',
      null
    )
    .maybeSingle();

  if (deploymentError) {
    return res.status(500).json({
      error:
        'Unable to load prompt deployment.',
    });
  }

  return res.status(200).json({
    template: {
      id:
        template.id,

      name:
        template.name,

      description:
        template.description,

      workflow:
        template.workflow,

      scope:
        template.scope,

      clientId:
        template.client_id,

      composition:
        template.composition,

      createdAt:
        template.created_at,
    },

    version: {
      id:
        version.id,

      templateId:
        version.template_id,

      versionNumber:
        version.version_number,

      /*
       * Prompt text is intentionally exposed only
       * through this Prompt Engineer-authorized API.
       */
      promptText:
        version.prompt_text,

      status:
        version.status,

      approvedAt:
        version.approved_at,

      createdAt:
        version.created_at,
    },

    activeDeployment:
      deployment
        ? {
            id:
              deployment.id,

            versionId:
              deployment.version_id,

            deployedAt:
              deployment.deployed_at,
          }
        : null,
  });
}


async function handlePatch({
  supabase,
  versionId,
  req,
  res,
}) {
  const promptText =
    normalizePromptText(
      req.body
    );

  const version =
    await loadVersion({
      supabase,
      versionId,
    });

  if (
    version.status !==
    'draft'
  ) {
    return res.status(409).json({
      error:
        'Only draft prompt versions can be edited. Create a new version instead.',
    });
  }

  const {
    data: updatedVersion,
    error: updateError,
  } = await supabase
    .from('ai_prompt_versions')
    .update({
      prompt_text:
        promptText,
    })
    .eq(
      'id',
      version.id
    )
    .eq(
      'status',
      'draft'
    )
    .select(`
      id,
      template_id,
      version_number,
      status,
      created_at
    `)
    .single();

  if (updateError) {
    console.error(
      'Unable to update prompt draft:',
      updateError.code
    );

    return res.status(500).json({
      error:
        'Unable to update prompt draft.',
    });
  }

  return res.status(200).json({
    version: {
      id:
        updatedVersion.id,

      templateId:
        updatedVersion.template_id,

      versionNumber:
        updatedVersion.version_number,

      status:
        updatedVersion.status,

      createdAt:
        updatedVersion.created_at,
    },
  });
}


export default async function handler(
  req,
  res
) {
  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  if (
    req.method !== 'GET' &&
    req.method !== 'PATCH'
  ) {
    res.setHeader(
      'Allow',
      'GET, PATCH'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    const {
      supabase,
    } =
      await requirePromptEngineer(
        req
      );

    const versionId =
      getVersionId(req);

    if (req.method === 'PATCH') {
      return await handlePatch({
        supabase,
        versionId,
        req,
        res,
      });
    }

    return await handleGet({
      supabase,
      versionId,
      res,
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
      'Prompt version API error:',
      error
    );

    return res.status(500).json({
      error:
        'Unable to load prompt version.',
    });
  }
}
