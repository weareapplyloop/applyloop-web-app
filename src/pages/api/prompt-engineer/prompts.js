import {
  PortalApiError,
} from '../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../lib/auth/requirePromptEngineer';


function normalizeCreatePromptBody(body) {
  const source =
    body &&
    typeof body === 'object'
      ? body
      : {};

  const name =
    typeof source.name === 'string'
      ? source.name.trim()
      : '';

  const description =
    typeof source.description === 'string'
      ? source.description.trim()
      : '';

  const promptText =
    typeof source.promptText === 'string'
      ? source.promptText
      : '';

  const scope =
    typeof source.scope === 'string'
      ? source.scope
          .trim()
          .toLowerCase()
      : 'global';

  const rawClientId =
    typeof source.clientId === 'string'
      ? source.clientId.trim()
      : '';

  const rawDomainKey =
    typeof source.domainKey === 'string'
      ? source.domainKey
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
      : '';

  const rawDomainLabel =
    typeof source.domainLabel === 'string'
      ? source.domainLabel.trim().slice(0, 100)
      : '';

  const rawComposition =
    typeof source.composition === 'string'
      ? source.composition
          .trim()
          .toLowerCase()
      : '';

  if (!name) {
    throw new PortalApiError(
      400,
      'Prompt name is required.'
    );
  }

  if (name.length > 120) {
    throw new PortalApiError(
      400,
      'Prompt name is too long.'
    );
  }

  if (description.length > 1000) {
    throw new PortalApiError(
      400,
      'Prompt description is too long.'
    );
  }

  if (!promptText.trim()) {
    throw new PortalApiError(
      400,
      'Prompt instructions are required.'
    );
  }

  if (promptText.length > 200000) {
    throw new PortalApiError(
      400,
      'Prompt instructions are too long.'
    );
  }

  if (
    ![
      'global',
      'domain',
      'client',
    ].includes(scope)
  ) {
    throw new PortalApiError(
      400,
      'Prompt scope must be global, domain, or client.'
    );
  }

  let clientId = null;
  let domainKey = null;
  let domainLabel = null;
  let composition = 'replace';

  if (scope === 'domain') {
    if (!rawDomainKey) {
      throw new PortalApiError(
        400,
        'Select or enter a Domain for a Domain Prompt.'
      );
    }
    domainKey = rawDomainKey;
    domainLabel =
      rawDomainLabel ||
      rawDomainKey
        .split('_')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
    composition = rawComposition || 'extend';
    if (!['extend', 'replace'].includes(composition)) {
      throw new PortalApiError(
        400,
        'Domain prompt composition must be extend or replace.'
      );
    }
  }

  if (scope === 'client') {
    if (!rawClientId) {
      throw new PortalApiError(
        400,
        'A Client is required for a Client-specific prompt.'
      );
    }

    /*
     * Postgres UUID columns reject malformed values
     * before a normal not-found result can be returned.
     */
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      !uuidPattern.test(
        rawClientId
      )
    ) {
      throw new PortalApiError(
        400,
        'The selected Client is invalid.'
      );
    }

    clientId =
      rawClientId;

    /*
     * Extend is the safe default:
     * Client-specific instructions augment the
     * ApplyLoop Global Prompt unless the Prompt
     * Engineer deliberately chooses replacement.
     */
    composition =
      rawComposition ||
      'extend';

    if (
      ![
        'extend',
        'replace',
      ].includes(
        composition
      )
    ) {
      throw new PortalApiError(
        400,
        'Client prompt composition must be extend or replace.'
      );
    }
  }

  return {
    name,
    description,
    promptText,
    scope,
    clientId,
    domainKey,
    domainLabel,
    composition,
  };
}


async function listPrompts(
  supabase,
  res
) {
  const {
    data: templates,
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
      domain_key,
      domain_label,
      composition,
      created_at
    `)
    .order('created_at', {
      ascending: false,
    });

  if (templateError) {
    console.error(
      'Unable to load Prompt Library:',
      templateError.code
    );

    return res.status(500).json({
      error:
        'Prompt Library is unavailable.',
    });
  }

  const promptTemplates =
    templates || [];

  if (
    promptTemplates.length === 0
  ) {
    return res.status(200).json({
      prompts: [],
    });
  }

  const templateIds =
    promptTemplates.map(
      (template) =>
        template.id
    );

  const [
    versionsResult,
    deploymentsResult,
  ] =
    await Promise.all([
      supabase
        .from('ai_prompt_versions')
        .select(`
          id,
          template_id,
          version_number,
          status,
          approved_at,
          created_at
        `)
        .in(
          'template_id',
          templateIds
        )
        .order(
          'version_number',
          {
            ascending: false,
          }
        ),

      supabase
        .from('ai_prompt_deployments')
        .select(`
          id,
          template_id,
          version_id,
          model,
          deployed_at
        `)
        .in(
          'template_id',
          templateIds
        )
        .is(
          'deactivated_at',
          null
        ),
    ]);

  if (versionsResult.error) {
    console.error(
      'Unable to load prompt versions:',
      versionsResult.error.code
    );

    return res.status(500).json({
      error:
        'Prompt Library versions are unavailable.',
    });
  }

  if (deploymentsResult.error) {
    console.error(
      'Unable to load prompt deployments:',
      deploymentsResult.error.code
    );

    return res.status(500).json({
      error:
        'Prompt Library deployments are unavailable.',
    });
  }

  const latestVersionByTemplate =
    new Map();
  const versionsByTemplate = new Map();
  const versionNumberById = new Map();

  for (
    const version of
    versionsResult.data || []
  ) {
    versionNumberById.set(version.id, version.version_number);
    const list = versionsByTemplate.get(version.template_id) || [];
    list.push({
      id: version.id,
      versionNumber: version.version_number,
      status: version.status,
      approvedAt: version.approved_at,
      createdAt: version.created_at,
    });
    versionsByTemplate.set(version.template_id, list);

    if (
      !latestVersionByTemplate.has(
        version.template_id
      )
    ) {
      latestVersionByTemplate.set(
        version.template_id,
        version
      );
    }
  }

  const activeDeploymentByTemplate =
    new Map(
      (
        deploymentsResult.data || []
      ).map(
        (deployment) => [
          deployment.template_id,
          deployment,
        ]
      )
    );

  /*
   * prompt_text is deliberately NOT returned
   * by the Prompt Library list endpoint.
   */
  const prompts =
    promptTemplates.map(
      (template) => {
        const latestVersion =
          latestVersionByTemplate.get(
            template.id
          ) || null;

        const activeDeployment =
          activeDeploymentByTemplate.get(
            template.id
          ) || null;

        return {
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

          domainKey:
            template.domain_key || null,

          domainLabel:
            template.domain_label || null,

          composition:
            template.composition,

          createdAt:
            template.created_at,

          latestVersion:
            latestVersion
              ? {
                  id:
                    latestVersion.id,

                  versionNumber:
                    latestVersion.version_number,

                  status:
                    latestVersion.status,

                  approvedAt:
                    latestVersion.approved_at,

                  createdAt:
                    latestVersion.created_at,
                }
              : null,

          versions: versionsByTemplate.get(template.id) || [],

          activeDeployment:
            activeDeployment
              ? {
                  id:
                    activeDeployment.id,

                  versionId:
                    activeDeployment.version_id,

                  versionNumber:
                    versionNumberById.get(activeDeployment.version_id) || null,

                  model:
                    activeDeployment.model,

                  deployedAt:
                    activeDeployment.deployed_at,
                }
              : null,
        };
      }
    );

  return res.status(200).json({
    prompts,
  });
}



async function createPrompt({
  supabase,
  profile,
  req,
  res,
}) {
  const {
    name,
    description,
    promptText,
    scope,
    clientId,
    domainKey,
    domainLabel,
    composition,
  } = normalizeCreatePromptBody(
    req.body
  );

  /*
   * Client-specific prompts must point to a
   * real ApplyLoop Client.
   */
  if (scope === 'client') {
    const {
      data: client,
      error: clientError,
    } = await supabase
      .from('clients')
      .select('id')
      .eq(
        'id',
        clientId
      )
      .maybeSingle();

    if (clientError) {
      console.error(
        'Unable to validate Client for prompt:',
        clientError.code
      );

      return res.status(500).json({
        error:
          'Unable to validate the selected Client.',
      });
    }

    if (!client) {
      return res.status(404).json({
        error:
          'The selected Client was not found.',
      });
    }
  }

  /*
   * ApplyLoop intentionally supports:
   *
   * - one Global Prompt per workflow
   * - one Client Prompt per Client/workflow
   *
   * New revisions become immutable versions
   * beneath the existing template.
   */
  let existingQuery =
    supabase
      .from('ai_prompt_templates')
      .select('id')
      .eq(
        'workflow',
        'tailored_resume'
      )
      .eq(
        'scope',
        scope
      );

  if (scope === 'client') {
    existingQuery =
      existingQuery.eq(
        'client_id',
        clientId
      );
  } else if (scope === 'domain') {
    existingQuery =
      existingQuery.eq(
        'domain_key',
        domainKey
      );
  }

  const {
    data: existingTemplate,
    error: existingError,
  } =
    await existingQuery
      .maybeSingle();

  if (existingError) {
    console.error(
      'Unable to check existing prompt template:',
      existingError.code
    );

    return res.status(500).json({
      error:
        'Unable to create prompt.',
    });
  }

  if (existingTemplate) {
    return res.status(409).json({
      error:
        scope === 'client'
          ? 'A tailored-resume prompt already exists for this Client.'
          : scope === 'domain'
            ? `A Domain Prompt already exists for "${domainLabel}".`
            : 'The Global Internal Prompt already exists.',
    });
  }

  const {
    data: template,
    error: templateError,
  } = await supabase
    .from('ai_prompt_templates')
    .insert({
      name,
      description: description || '',
      workflow: 'tailored_resume',
      scope,
      client_id: clientId,
      domain_key: domainKey,
      domain_label: domainLabel,
      composition,
      created_by: profile.id,
    })
    .select(`
      id,
      name,
      description,
      workflow,
      scope,
      client_id,
      domain_key,
      domain_label,
      composition,
      created_at
    `)
    .single();

  if (templateError) {
    if (
      templateError.code ===
      '23505'
    ) {
      return res.status(409).json({
        error:
          scope === 'client'
            ? 'A tailored-resume prompt already exists for this Client.'
            : 'The Global Internal Prompt already exists.',
      });
    }

    console.error(
      'Unable to create prompt template:',
      templateError.code
    );

    return res.status(500).json({
      error:
        'Unable to create prompt.',
    });
  }

  const {
    data: version,
    error: versionError,
  } = await supabase
    .from('ai_prompt_versions')
    .insert({
      template_id:
        template.id,

      version_number:
        1,

      prompt_text:
        promptText,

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

  if (versionError) {
    /*
     * Avoid leaving an empty template behind
     * when its first draft cannot be created.
     */
    const {
      error: cleanupError,
    } = await supabase
      .from('ai_prompt_templates')
      .delete()
      .eq(
        'id',
        template.id
      );

    if (cleanupError) {
      console.error(
        'Unable to clean up prompt template:',
        cleanupError.code
      );
    }

    console.error(
      'Unable to create prompt draft:',
      versionError.code
    );

    return res.status(500).json({
      error:
        'Unable to create prompt.',
    });
  }

  /*
   * Never return prompt_text from this endpoint.
   */
  return res.status(201).json({
    prompt: {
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

      domainKey:
        template.domain_key || null,

      domainLabel:
        template.domain_label || null,

      composition:
        template.composition,

      createdAt:
        template.created_at,

      latestVersion: {
        id:
          version.id,

        versionNumber:
          version.version_number,

        status:
          version.status,

        approvedAt:
          null,

        createdAt:
          version.created_at,
      },

      versions: [
        {
          id: version.id,
          versionNumber: version.version_number,
          status: version.status,
          approvedAt: null,
          createdAt: version.created_at,
        },
      ],

      activeDeployment:
        null,
    },
  });
}


/**
 * Prompt Library API
 *
 * GET:
 * Lists non-sensitive prompt metadata.
 *
 * POST:
 * Creates the first draft version of a Global
 * or Client-specific internal prompt.
 *
 * Proprietary prompt instructions are deliberately
 * excluded from responses.
 */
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
    req.method !== 'POST'
  ) {
    res.setHeader(
      'Allow',
      'GET, POST'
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

    if (req.method === 'POST') {
      return await createPrompt({
        supabase,
        profile,
        req,
        res,
      });
    }

    return await listPrompts(
      supabase,
      res
    );

  } catch (error) {
    if (
      error instanceof PortalApiError
    ) {
      return res
        .status(error.statusCode)
        .json({
          error:
            error.message,
        });
    }

    console.error(
      'Prompt Library API error:',
      error
    );

    return res.status(500).json({
      error:
        'Prompt Library is unavailable.',
    });
  }
}
