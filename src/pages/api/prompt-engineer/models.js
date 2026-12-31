import { requirePromptEngineer } from '../../../lib/auth/requirePromptEngineer';
import {
  DEFAULT_TAILORED_RESUME_MODEL_ID,
  listTailoredResumeModels,
  PROMPT_DOMAINS,
} from '../../../lib/ai/supportedModels';
import { PROVIDER_CATALOG } from '../../../lib/ai/llmClient';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requirePromptEngineer(req);

    const { data: providerRows } = await supabase
      .from('ai_llm_providers')
      .select('provider_key, display_name, api_key, default_model, enabled_models, is_enabled, is_default');

    const baseModels = listTailoredResumeModels();
    const seen = new Set(baseModels.map((m) => m.id));
    const configuredProviders = [];
    let activeDefaultModelId = DEFAULT_TAILORED_RESUME_MODEL_ID;

    for (const row of providerRows || []) {
      const meta = PROVIDER_CATALOG.find((p) => p.key === row.provider_key);
      const hasKey = Boolean(
        String(row.api_key || '').trim() ||
          (meta && String(process.env[meta.envKey] || '').trim())
      );

      if (hasKey && row.is_enabled !== false) {
        configuredProviders.push({
          providerKey: row.provider_key,
          displayName: row.display_name || meta?.label || row.provider_key,
          defaultModel: row.default_model,
          isDefault: Boolean(row.is_default),
        });
      }

      if (row.is_default && row.is_enabled && row.default_model) {
        activeDefaultModelId = row.default_model.includes(':')
          ? row.default_model
          : `${row.provider_key}:${row.default_model}`;
      }

      const extraModels = Array.isArray(row.enabled_models) ? row.enabled_models : [];
      for (const m of extraModels) {
        const cleanM = String(m || '').trim();
        if (!cleanM) continue;
        const fullId = cleanM.includes(':') ? cleanM : `${row.provider_key}:${cleanM}`;
        if (!seen.has(fullId)) {
          seen.add(fullId);
          baseModels.push({
            id: fullId,
            label: `${row.display_name || row.provider_key} · ${cleanM}`,
            provider: row.provider_key,
          });
        }
      }
    }

    const configuredKeySet = new Set(configuredProviders.map((p) => p.providerKey));
    const models = baseModels.map((m) => ({
      ...m,
      configured: configuredKeySet.has(m.provider),
    }));

    return res.status(200).json({
      models,
      defaultModelId: activeDefaultModelId,
      configuredProviders,
      domains: PROMPT_DOMAINS,
    });
  } catch (error) {
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
    if (statusCode === 500) {
      console.error('Prompt Engineer model API error:', error?.message || 'Unknown error');
    }
    return res.status(statusCode).json({
      error: statusCode === 500 ? 'Unable to load supported AI models.' : error.message,
    });
  }
}
