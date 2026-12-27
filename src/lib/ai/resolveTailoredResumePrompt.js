async function getActivePromptVersion(
  supabase,
  template
) {
  if (!template?.id) {
    return null;
  }

  const {
    data: deployment,
    error: deploymentError,
  } = await supabase
    .from('ai_prompt_deployments')
    .select(`
      id,
      version_id,
      model,
      deployed_at
    `)
    .eq('template_id', template.id)
    .is('deactivated_at', null)
    .maybeSingle();

  if (deploymentError) {
    throw deploymentError;
  }

  if (!deployment?.version_id) {
    return null;
  }

  const {
    data: version,
    error: versionError,
  } = await supabase
    .from('ai_prompt_versions')
    .select(`
      id,
      version_number,
      prompt_text,
      status
    `)
    .eq('id', deployment.version_id)
    .eq('template_id', template.id)
    .eq('status', 'approved')
    .maybeSingle();

  if (versionError) {
    throw versionError;
  }

  if (!version?.prompt_text) {
    return null;
  }

  return {
    templateId: template.id,
    templateName: template.name,
    versionId: version.id,
    versionNumber: version.version_number,
    promptText: version.prompt_text,
    modelId: deployment.model,
    deployedAt: deployment.deployed_at,
  };
}

async function getTemplate(
  supabase,
  {
    scope,
    clientId = null,
  }
) {
  let query = supabase
    .from('ai_prompt_templates')
    .select(`
      id,
      name,
      scope,
      composition,
      client_id
    `)
    .eq('workflow', 'tailored_resume')
    .eq('scope', scope);

  if (scope === 'client') {
    query = query.eq(
      'client_id',
      clientId
    );
  }

  const {
    data,
    error,
  } = await query.maybeSingle();

  if (error) {
    throw error;
  }

  return data || null;
}

/**
 * Resolve ApplyLoop's internal proprietary prompt
 * configuration for tailored resume generation.
 *
 * Prompt priority:
 *
 * 1. Client-specific internal replace prompt
 * 2. Global internal prompt + client-specific extension
 * 3. Global internal prompt
 * 4. null -> generator uses legacy hardcoded fallback
 *
 * Model priority:
 *
 * - An active client-specific deployment controls
 *   the model for that Client.
 * - Otherwise the active Global deployment controls
 *   the model.
 * - With no managed deployment, the generator uses
 *   ApplyLoop's supported default model.
 *
 * Prompt text stays server-side and must never be
 * returned to Clients or Applicants.
 */
export async function resolveTailoredResumePrompt({
  supabase,
  clientId,
}) {
  const [
    globalTemplate,
    clientSpecificTemplate,
  ] = await Promise.all([
    getTemplate(
      supabase,
      {
        scope: 'global',
      }
    ),

    clientId
      ? getTemplate(
          supabase,
          {
            scope: 'client',
            clientId,
          }
        )
      : Promise.resolve(null),
  ]);

  const [
    globalPrompt,
    clientSpecificPrompt,
  ] = await Promise.all([
    getActivePromptVersion(
      supabase,
      globalTemplate
    ),

    getActivePromptVersion(
      supabase,
      clientSpecificTemplate
    ),
  ]);

  if (
    clientSpecificPrompt &&
    clientSpecificTemplate?.composition ===
      'replace'
  ) {
    return {
      composition: 'replace',

      modelId:
        clientSpecificPrompt.modelId,

      globalPrompt: null,
      clientSpecificPrompt,
    };
  }

  if (
    clientSpecificPrompt &&
    clientSpecificTemplate?.composition ===
      'extend'
  ) {
    return {
      composition: 'extend',

      /*
       * The Client-specific deployment is the
       * more specific execution configuration.
       */
      modelId:
        clientSpecificPrompt.modelId ||
        globalPrompt?.modelId ||
        null,

      globalPrompt,
      clientSpecificPrompt,
    };
  }

  if (globalPrompt) {
    return {
      composition: 'replace',

      modelId:
        globalPrompt.modelId,

      globalPrompt,
      clientSpecificPrompt: null,
    };
  }

  return null;
}
