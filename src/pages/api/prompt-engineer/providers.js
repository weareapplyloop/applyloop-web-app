import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import {
  callProviderDirectly,
  fetchInstalledOllamaModels,
  PROVIDER_CATALOG,
} from '../../../lib/ai/llmClient';
import {
  decryptProviderApiKey,
  encryptProviderApiKey,
  validateProviderBaseUrl,
} from '../../../lib/security/providerSecurity';

function maskKey(key) {
  const raw = String(key || '').trim();
  if (!raw) return '';
  if (raw.length <= 8) return '••••••••';
  return `${raw.slice(0, 4)}••••••${raw.slice(-4)}`;
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PUT'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PUT');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['prompt_engineer', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Prompt Engineer, Admin, or Owner access is required.');
    }

    if (req.method === 'GET') {
      const { data: rows, error } = await supabase
        .from('ai_llm_providers')
        .select('*')
        .order('provider_key', { ascending: true });

      if (error) {
        throw new PortalApiError(500, 'Unable to load LLM provider configurations.');
      }

      const rowMap = new Map((rows || []).map((r) => [r.provider_key, r]));
      const ollamaRow = rowMap.get('local_ollama');
      const shouldProbeOllama = !process.env.VERCEL || Boolean(process.env.OLLAMA_BASE_URL);
      const ollamaInfo = shouldProbeOllama
        ? await fetchInstalledOllamaModels(
            ollamaRow?.base_url || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1'
          )
        : { reachable: false, models: [] };

      const providers = PROVIDER_CATALOG.map((meta) => {
        const row = rowMap.get(meta.key);
        const isLocal = meta.key === 'local_ollama';
        const envKeyPresent = Boolean(String(process.env[meta.envKey] || '').trim());
        const decryptedDbKey = decryptProviderApiKey(row?.api_key);
        const dbKeyPresent = Boolean(decryptedDbKey);
        const installedLocalNames = isLocal ? ollamaInfo.models.map((m) => m.name) : [];
        const baseEnabledModels =
          Array.isArray(row?.enabled_models) && row.enabled_models.length > 0
            ? row.enabled_models
            : meta.models;
        const enabledModels = isLocal
          ? [...new Set([...installedLocalNames, ...baseEnabledModels])]
          : baseEnabledModels;

        return {
          providerKey: meta.key,
          displayName: row?.display_name || meta.label,
          baseUrl: row?.base_url ?? meta.defaultBaseUrl,
          defaultModel:
            row?.default_model ||
            (isLocal && installedLocalNames[0]) ||
            meta.defaultModel,
          catalogModels: isLocal ? [...new Set([...installedLocalNames, ...meta.models])] : meta.models,
          enabledModels,
          envKey: meta.envKey,
          requiresApiKey: meta.requiresApiKey !== false,
          hasApiKey: isLocal ? ollamaInfo.reachable : dbKeyPresent,
          hasEnvKey: envKeyPresent,
          apiKeySource: isLocal
            ? ollamaInfo.reachable
              ? 'local_runtime'
              : 'offline'
            : dbKeyPresent
              ? 'saved'
              : envKeyPresent
                ? 'env'
                : 'none',
          maskedApiKey: isLocal
            ? ollamaInfo.reachable
              ? `Ollama running (${installedLocalNames.length} local model${installedLocalNames.length === 1 ? '' : 's'} detected)`
              : 'Ollama not running on localhost:11434'
            : dbKeyPresent
              ? maskKey(decryptedDbKey)
              : envKeyPresent
                ? 'Configured in .env'
                : '',
          isEnabled: isLocal ? row?.is_enabled !== false && ollamaInfo.reachable : Boolean(row?.is_enabled || envKeyPresent),
          isDefault: Boolean(row?.is_default),
          lastTestedAt: row?.last_tested_at || null,
          lastTestStatus: row?.last_test_status || null,
          lastTestMessage: row?.last_test_message || '',
          localInstalledModels: isLocal ? ollamaInfo.models : [],
          localReachable: isLocal ? ollamaInfo.reachable : null,
        };
      });

      return res.status(200).json({ providers, ollama: ollamaInfo });
    }

    // POST: Save provider API key, base URL, default model, custom models, and active default flag
    if (req.method === 'POST') {
      const {
        providerKey,
        apiKey,
        clearApiKey = false,
        baseUrl,
        defaultModel,
        enabledModels,
        isEnabled = true,
        isDefault = false,
      } = req.body || {};

      const meta = PROVIDER_CATALOG.find((p) => p.key === providerKey);
      if (!meta) {
        throw new PortalApiError(400, 'Select a valid LLM provider.');
      }

      const { data: existing } = await supabase
        .from('ai_llm_providers')
        .select('*')
        .eq('provider_key', providerKey)
        .maybeSingle();

      const nextModels = Array.isArray(enabledModels)
        ? [...new Set(enabledModels.map((m) => String(m || '').trim()).filter(Boolean))]
        : existing?.enabled_models || meta.models;

      const resolvedDefaultModel =
        String(defaultModel || existing?.default_model || meta.defaultModel).trim();
      if (resolvedDefaultModel && !nextModels.includes(resolvedDefaultModel)) {
        nextModels.unshift(resolvedDefaultModel);
      }

      const nowIso = new Date().toISOString();

      if (isDefault) {
        await supabase
          .from('ai_llm_providers')
          .update({ is_default: false, updated_at: nowIso })
          .neq('provider_key', providerKey);
      }

      const rawNextBaseUrl =
        baseUrl !== undefined
          ? String(baseUrl || '').trim()
          : existing?.base_url ?? meta.defaultBaseUrl;
      const baseValidation = validateProviderBaseUrl(rawNextBaseUrl, { providerKey });
      if (!baseValidation.ok) {
        throw new PortalApiError(400, baseValidation.error);
      }

      const nextApiKey = clearApiKey
        ? null
        : typeof apiKey === 'string' && apiKey.trim()
          ? encryptProviderApiKey(apiKey.trim())
          : existing?.api_key || null;

      const { error: upsertErr } = await supabase
        .from('ai_llm_providers')
        .upsert(
          {
            provider_key: providerKey,
            display_name: meta.label,
            api_key: nextApiKey,
            base_url: baseValidation.url,
            default_model: resolvedDefaultModel,
            enabled_models: nextModels,
            is_enabled: Boolean(
              isEnabled &&
                (meta.requiresApiKey === false || nextApiKey || process.env[meta.envKey])
            ),
            is_default: Boolean(isDefault),
            updated_by: profile.id,
            updated_at: nowIso,
          },
          { onConflict: 'provider_key' }
        );

      if (upsertErr) {
        console.error('Save LLM provider error:', upsertErr);
        throw new PortalApiError(500, 'Unable to save LLM provider configuration.');
      }

      return res.status(200).json({
        message: `${meta.label} configuration saved${isDefault ? ' and set as active default LLM' : ''}.`,
      });
    }

    // PUT: Live Test Connection against the selected provider & model
    const { providerKey, apiKey, baseUrl, model } = req.body || {};
    const meta = PROVIDER_CATALOG.find((p) => p.key === providerKey);
    if (!meta) {
      throw new PortalApiError(400, 'Select a valid LLM provider to test.');
    }

    const { data: existing } = await supabase
      .from('ai_llm_providers')
      .select('api_key, base_url, default_model')
      .eq('provider_key', providerKey)
      .maybeSingle();

    const effectiveKey =
      (typeof apiKey === 'string' && apiKey.trim()) ||
      decryptProviderApiKey(existing?.api_key) ||
      process.env[meta.envKey] ||
      (meta.requiresApiKey === false ? 'ollama-local' : '');

    if (meta.requiresApiKey !== false && !effectiveKey) {
      throw new PortalApiError(400, `Enter an API key for ${meta.label} before testing.`);
    }

    const startedAt = Date.now();

    const effectiveBase =
      (typeof baseUrl === 'string' && baseUrl.trim()) ||
      existing?.base_url ||
      meta.defaultBaseUrl;
    const baseCheck = validateProviderBaseUrl(effectiveBase, { providerKey });
    if (!baseCheck.ok) {
      throw new PortalApiError(400, baseCheck.error);
    }
    const effectiveModel =
      (typeof model === 'string' && model.trim()) ||
      existing?.default_model ||
      meta.defaultModel;

    const nowIso = new Date().toISOString();
    try {
      const result = await callProviderDirectly({
        providerKey,
        apiKey: effectiveKey,
        baseUrl: effectiveBase,
        model: effectiveModel,
        systemPrompt: 'Reply in 5 words or fewer confirming connection.',
        userPrompt: 'Ping ApplyLoop LLM health check.',
        temperature: 0,
        maxTokens: 40,
      });

      await supabase
        .from('ai_llm_providers')
        .update({
          last_tested_at: nowIso,
          last_test_status: 'ok',
          last_test_message: `Connected (${result.model}): ${result.text.slice(0, 80)}`,
          updated_at: nowIso,
        })
        .eq('provider_key', providerKey);

      return res.status(200).json({
        ok: true,
        provider: providerKey,
        model: result.model,
        reply: result.text,
        sampleReply: result.text,
        latencyMs: Date.now() - startedAt,
        message: `Connected to ${meta.label} (${result.model})!`,
      });
    } catch (testErr) {
      const errMsg = testErr?.message || 'Connection test failed.';
      await supabase
        .from('ai_llm_providers')
        .update({
          last_tested_at: nowIso,
          last_test_status: 'error',
          last_test_message: errMsg.slice(0, 240),
          updated_at: nowIso,
        })
        .eq('provider_key', providerKey);

      return res.status(400).json({
        ok: false,
        error: errMsg,
      });
    }
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to manage LLM providers right now.' : error.message,
    });
  }
}
