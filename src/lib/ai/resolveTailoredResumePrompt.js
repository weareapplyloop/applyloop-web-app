async function getActivePromptVersion(supabase, template) {
  if (!template?.id) return null;

  const { data: deployment, error: deploymentError } = await supabase
    .from('ai_prompt_deployments')
    .select('id, version_id, model, deployed_at')
    .eq('template_id', template.id)
    .is('deactivated_at', null)
    .maybeSingle();

  if (deploymentError) throw deploymentError;
  if (!deployment?.version_id) return null;

  const { data: version, error: versionError } = await supabase
    .from('ai_prompt_versions')
    .select('id, version_number, prompt_text, status')
    .eq('id', deployment.version_id)
    .eq('template_id', template.id)
    .eq('status', 'approved')
    .maybeSingle();

  if (versionError) throw versionError;
  if (!version?.prompt_text) return null;

  return {
    templateId: template.id,
    templateName: template.name,
    domainKey: template.domain_key || null,
    domainLabel: template.domain_label || null,
    versionId: version.id,
    versionNumber: version.version_number,
    versionLabel: `v${version.version_number}`,
    promptText: version.prompt_text,
    modelId: deployment.model,
    deployedAt: deployment.deployed_at,
  };
}

async function getTemplate(supabase, { scope, clientId = null }) {
  let query = supabase
    .from('ai_prompt_templates')
    .select('id, name, scope, composition, client_id, domain_key, domain_label')
    .eq('workflow', 'tailored_resume')
    .eq('scope', scope);

  if (scope === 'client') {
    query = query.eq('client_id', clientId);
  }

  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data || null;
}

async function resolveMatchingDomainTemplate(supabase, clientId, explicitDomainKey = '') {
  const { data: domainTemplates } = await supabase
    .from('ai_prompt_templates')
    .select('id, name, scope, composition, domain_key, domain_label')
    .eq('workflow', 'tailored_resume')
    .eq('scope', 'domain');

  if (!domainTemplates?.length) return null;

  if (explicitDomainKey) {
    const exact = domainTemplates.find(
      (t) =>
        String(t.domain_key || '').toLowerCase() ===
        String(explicitDomainKey).toLowerCase()
    );
    if (exact) return exact;
  }

  if (!clientId) return null;

  const { data: client } = await supabase
    .from('clients')
    .select('user_id')
    .eq('id', clientId)
    .maybeSingle();

  if (!client?.user_id) return null;

  const { data: onboarding } = await supabase
    .from('client_onboarding_forms')
    .select('answers')
    .eq('user_id', client.user_id)
    .maybeSingle();

  const ans = onboarding?.answers || {};
  const haystack = [
    ans.settingsIndustry,
    ans.targetIndustries,
    ans.settingsSpecialization,
    ans.specialization,
    ans.targetRoles,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!haystack) return null;

  // Match client domain/industry text against deployed domain prompts
  let best = null;
  let bestScore = 0;
  for (const tpl of domainTemplates) {
    const tokens = `${tpl.domain_key || ''} ${tpl.domain_label || ''} ${tpl.name || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    const score = tokens.reduce((sum, tok) => sum + (haystack.includes(tok) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = tpl;
    }
  }
  return best;
}

/**
 * Resolves ApplyLoop's 3-tier managed prompt hierarchy:
 *   Global Prompt -> Domain Prompt (matched to client domain) -> Client Prompt
 */
export async function resolveTailoredResumePrompt({
  supabase,
  clientId = null,
  domainKey = '',
}) {
  const [globalTemplate, domainTemplate, clientSpecificTemplate] = await Promise.all([
    getTemplate(supabase, { scope: 'global' }),
    resolveMatchingDomainTemplate(supabase, clientId, domainKey),
    clientId ? getTemplate(supabase, { scope: 'client', clientId }) : Promise.resolve(null),
  ]);

  const [globalPrompt, domainPrompt, clientSpecificPrompt] = await Promise.all([
    getActivePromptVersion(supabase, globalTemplate),
    getActivePromptVersion(supabase, domainTemplate),
    getActivePromptVersion(supabase, clientSpecificTemplate),
  ]);

  if (clientSpecificPrompt && clientSpecificTemplate?.composition === 'replace') {
    return {
      composition: 'replace',
      modelId: clientSpecificPrompt.modelId,
      globalPrompt: null,
      domainPrompt: null,
      clientSpecificPrompt,
      activePrompt: {
        name: clientSpecificPrompt.templateName,
        versionLabel: clientSpecificPrompt.versionLabel,
        versionNumber: clientSpecificPrompt.versionNumber,
        scope: 'client',
      },
    };
  }

  if (domainPrompt && !clientSpecificPrompt && domainTemplate?.composition === 'replace') {
    return {
      composition: 'replace',
      modelId: domainPrompt.modelId,
      globalPrompt: null,
      domainPrompt,
      clientSpecificPrompt: null,
      activePrompt: {
        name: domainPrompt.templateName,
        versionLabel: domainPrompt.versionLabel,
        versionNumber: domainPrompt.versionNumber,
        scope: 'domain',
        domainLabel: domainPrompt.domainLabel,
      },
    };
  }

  if (!globalPrompt && !domainPrompt && !clientSpecificPrompt) {
    return null;
  }

  const primary = clientSpecificPrompt || domainPrompt || globalPrompt;
  const primaryScope = clientSpecificPrompt
    ? 'client'
    : domainPrompt
      ? 'domain'
      : 'global';

  return {
    composition:
      clientSpecificPrompt || domainPrompt ? 'extend' : 'replace',
    modelId: primary.modelId,
    globalPrompt: globalPrompt || null,
    domainPrompt: domainPrompt || null,
    clientSpecificPrompt: clientSpecificPrompt || null,
    activePrompt: {
      name: primary.templateName,
      versionLabel: primary.versionLabel,
      versionNumber: primary.versionNumber,
      scope: primaryScope,
      domainLabel: domainPrompt?.domainLabel || null,
    },
  };
}
