import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import {
  callProviderDirectly,
  PROVIDER_CATALOG,
} from '../../../lib/ai/llmClient';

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

      const providers = PROVIDER_CATALOG.map((meta) => {
        const row = rowMap.get(meta.key);
        const envKeyPresent = Boolean(String(process.env[meta.envKey] || '').trim());
        const dbKeyPresent = Boolean(String(row?.api_key || '').trim());
        const enabledModels = Array.isArray(row?.enabled_models) && row.enabled_models.length > 0
          ? row.enabled_models
          : meta.models;

        return {
          providerKey: meta.key,
          displayName: row?.display_name || meta.label,
          baseUrl: row?.base_url ?? meta.defaultBaseUrl,
          defaultModel: row?.default_model || meta.defaultModel,
          enabledModels,
          hasApiKey: dbKeyPresent || envKeyPresent,
          apiKeySource: dbKeyPresent ? 'saved' : envKeyPresent ? 'env' : 'none',
          maskedApiKey: dbKeyPresent ? maskKey(row.api_key) : envKeyPresent ? 'Configured in .env' : '',
          isEnabled: Boolean(row?.is_enabled || envKeyPresent),
          isDefault: Boolean(row?.is_default),
          lastTestedAt: row?.last_tested_at || null,
          lastTestStatus: row?.last_test_status || null,
          lastTestMessage: row?.last_test_message || '',
        };
      });

      return res.status(200).json({ providers });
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

      const nextApiKey = clearApiKey
        ? null
        : typeof apiKey === 'string' && apiKey.trim()
          ? apiKey.trim()
          : existing?.api_key || null;

      const { error: upsertErr } = await supabase
        .from('ai_llm_providers')
        .upsert(
          {
            provider_key: providerKey,
            display_name: meta.label,
            api_key: nextApiKey,
            base_url:
              baseUrl !== undefined
                ? String(baseUrl || '').trim()
                : existing?.base_url ?? meta.defaultBaseUrl,
            default_model: resolvedDefaultModel,
            enabled_models: nextModels,
            is_enabled: Boolean(isEnabled && (nextApiKey || process.env[meta.envKey])),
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
      existing?.api_key ||
      process.env[meta.envKey] ||
      '';

    if (!effectiveKey) {
      throw new PortalApiError(400, `Enter an API key for ${meta.label} before testing.`);
    }

    const effectiveBase =
      (typeof baseUrl === 'string' && baseUrl.trim()) ||
      existing?.base_url ||
      meta.defaultBaseUrl;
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
