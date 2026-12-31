import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { resolveTailoredResumePrompt } from '../../../lib/ai/resolveTailoredResumePrompt';

const ALLOWED_ROLES = [
  'applicant',
  'chief_applicant',
  'prompt_engineer',
  'team_auditor',
  'chief_auditor',
  'admin',
  'owner',
  'operations',
  'linker',
];

async function getLatestTemplateInfo(supabase, { scope, clientId = null }) {
  let query = supabase
    .from('ai_prompt_templates')
    .select('id, name, scope, composition, client_id, domain_key, domain_label')
    .eq('workflow', 'tailored_resume')
    .eq('scope', scope);

  if (scope === 'client' && clientId) {
    query = query.eq('client_id', clientId);
  }

  const { data: tpl } = await query.maybeSingle();
  if (!tpl) return null;

  const { data: latestVersion } = await supabase
    .from('ai_prompt_versions')
    .select('id, version_number, status')
    .eq('template_id', tpl.id)
    .order('version_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    templateId: tpl.id,
    name: tpl.name,
    scope: tpl.scope,
    composition: tpl.composition || 'extend',
    domainKey: tpl.domain_key || null,
    domainLabel: tpl.domain_label || null,
    versionNumber: latestVersion?.version_number || 1,
    versionLabel: `v${latestVersion?.version_number || 1}`,
    status: latestVersion?.status || 'draft',
    isDeployed: false,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!ALLOWED_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'Staff access is required.');
    }

    const clientId = String(req.query.clientId || '').trim() || null;

    // 1. Resolve live deployed 3-tier prompt chain (never exposes prompt_text!)
    const resolved = await resolveTailoredResumePrompt({
      supabase,
      clientId,
    });

    // 2. Also load current Global Prompt template info so all profiles show the Global default even before first deployment
    const fallbackGlobal = !resolved?.globalPrompt
      ? await getLatestTemplateInfo(supabase, { scope: 'global' })
      : null;

    // If client has a non-deployed custom template, note it only if deployed wasn't found
    const fallbackClient =
      clientId && !resolved?.clientSpecificPrompt
        ? await getLatestTemplateInfo(supabase, { scope: 'client', clientId })
        : null;

    const globalInfo = resolved?.globalPrompt
      ? {
          name: resolved.globalPrompt.templateName,
          versionLabel: resolved.globalPrompt.versionLabel,
          scope: 'global',
          modelId: resolved.globalPrompt.modelId || null,
          deployedAt: resolved.globalPrompt.deployedAt || null,
          isDeployed: true,
        }
      : fallbackGlobal
        ? {
            name: fallbackGlobal.name,
            versionLabel: fallbackGlobal.versionLabel,
            scope: 'global',
            modelId: null,
            deployedAt: null,
            isDeployed: false,
            status: fallbackGlobal.status,
          }
        : {
            name: 'ApplyLoop Standard Global Prompt',
            versionLabel: 'default',
            scope: 'global',
            modelId: null,
            deployedAt: null,
            isDeployed: true,
          };

    const domainInfo = resolved?.domainPrompt
      ? {
          name: resolved.domainPrompt.templateName,
          versionLabel: resolved.domainPrompt.versionLabel,
          scope: 'domain',
          domainLabel: resolved.domainPrompt.domainLabel || resolved.domainPrompt.domainKey,
          composition: resolved.composition || 'extend',
          modelId: resolved.domainPrompt.modelId || null,
          deployedAt: resolved.domainPrompt.deployedAt || null,
          isDeployed: true,
        }
      : null;

    const clientInfo = resolved?.clientSpecificPrompt
      ? {
          name: resolved.clientSpecificPrompt.templateName,
          versionLabel: resolved.clientSpecificPrompt.versionLabel,
          scope: 'client',
          composition: resolved.composition || 'extend',
          modelId: resolved.clientSpecificPrompt.modelId || null,
          deployedAt: resolved.clientSpecificPrompt.deployedAt || null,
          isDeployed: true,
        }
      : fallbackClient
        ? {
            name: fallbackClient.name,
            versionLabel: fallbackClient.versionLabel,
            scope: 'client',
            composition: fallbackClient.composition,
            modelId: null,
            deployedAt: null,
            isDeployed: false,
            status: fallbackClient.status,
          }
        : null;

    // Effective prompt attached to this profile:
    // Priority: Deployed Client Prompt > Deployed Domain Prompt > Deployed Global Prompt > Global Default
    let activePrompt;
    if (resolved?.clientSpecificPrompt) {
      activePrompt = clientInfo;
    } else if (resolved?.domainPrompt) {
      activePrompt = domainInfo;
    } else if (resolved?.globalPrompt) {
      activePrompt = globalInfo;
    } else if (clientInfo) {
      activePrompt = clientInfo;
    } else {
      activePrompt = globalInfo;
    }

    return res.status(200).json({
      clientId,
      activePrompt,
      hierarchy: {
        global: globalInfo,
        domain: domainInfo,
        client: clientInfo,
      },
      locked: true,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load deployed prompt info.' : error.message,
    });
  }
}
