import { requirePromptEngineer } from '../../../lib/auth/requirePromptEngineer';
import {
  DEFAULT_TAILORED_RESUME_MODEL_ID,
  listTailoredResumeModels,
  PROMPT_DOMAINS,
} from '../../../lib/ai/supportedModels';
import {
  fetchInstalledOllamaModels,
  PROVIDER_CATALOG,
} from '../../../lib/ai/llmClient';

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
      .select('provider_key, display_name, api_key, base_url, default_model, enabled_models, is_enabled, is_default');

    const localRow = (providerRows || []).find((r) => r.provider_key === 'local_ollama');
    const ollamaInfo = await fetchInstalledOllamaModels(
      localRow?.base_url || 'http://127.0.0.1:11434/v1'
    );

    const baseModels = listTailoredResumeModels();
    const seen = new Set(baseModels.map((m) => m.id));
    const configuredProviders = [];
    let activeDefaultModelId = DEFAULT_TAILORED_RESUME_MODEL_ID;

    // Add every detected local Ollama model dynamically so newly pulled models appear automatically!
    if (ollamaInfo.reachable) {
      for (const lm of ollamaInfo.models) {
        const fullId = `local_ollama:${lm.name}`;
        if (!seen.has(fullId)) {
          seen.add(fullId);
          baseModels.unshift({
            id: fullId,
            label: `Local Ollama · ${lm.name} (${lm.sizeGb ? `${lm.sizeGb}GB · ` : ''}Free Local)`,
            provider: 'local_ollama',
            freeTier: true,
          });
        }
      }
    }

    for (const row of providerRows || []) {
      const meta = PROVIDER_CATALOG.find((p) => p.key === row.provider_key);
      const isLocal = row.provider_key === 'local_ollama';
      const hasKey = isLocal
        ? ollamaInfo.reachable
        : Boolean(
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
        activeDefaultModelId = row.default_model.includes(':') && row.provider_key !== 'local_ollama'
          ? row.default_model
          : `${row.provider_key}:${row.default_model}`;
      }

      const extraModels = Array.isArray(row.enabled_models) ? row.enabled_models : [];
      for (const m of extraModels) {
        const cleanM = String(m || '').trim();
        if (!cleanM) continue;
        const fullId =
          cleanM.startsWith(`${row.provider_key}:`) || (cleanM.includes(':') && row.provider_key === 'huggingface')
            ? cleanM
            : `${row.provider_key}:${cleanM}`;
        if (!seen.has(fullId)) {
          seen.add(fullId);
          baseModels.push({
            id: fullId,
            label: `${row.display_name || row.provider_key} · ${cleanM}`,
            provider: row.provider_key,
            freeTier: isLocal,
          });
        }
      }
    }

    // If no cloud default is active yet, default to the first installed local Ollama model!
    if (
      configuredProviders.length > 0 &&
      !configuredProviders.some((p) => p.isDefault) &&
      ollamaInfo.reachable &&
      ollamaInfo.models[0]?.name
    ) {
      activeDefaultModelId = `local_ollama:${ollamaInfo.models[0].name}`;
    }

    const configuredKeySet = new Set(configuredProviders.map((p) => p.providerKey));
    const installedOllamaNames = new Set((ollamaInfo.models || []).map((m) => m.name));
    const models = baseModels.map((m) => {
      if (m.provider === 'local_ollama') {
        const bareName = m.id.replace(/^local_ollama:/, '');
        return {
          ...m,
          configured: ollamaInfo.reachable && installedOllamaNames.has(bareName),
          installedLocally: installedOllamaNames.has(bareName),
        };
      }
      return {
        ...m,
        configured: configuredKeySet.has(m.provider),
      };
    });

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
