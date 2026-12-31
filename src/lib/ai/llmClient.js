/**
 * Unified Multi-Provider LLM Client for ApplyLoop.
 *
 * Supports:
 * - OpenAI (Chat Completions)
 * - Anthropic Claude (Messages API)
 * - Google Gemini (generateContent API)
 * - Groq (OpenAI-compatible)
 * - Hugging Face Router (OpenAI-compatible)
 * - OpenRouter (OpenAI-compatible)
 * - Custom OpenAI-compatible endpoints
 *
 * Resolves credentials from `public.ai_llm_providers` first, then falls back to
 * environment variables (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`,
 * `GROQ_API_KEY`, `HF_TOKEN`, `OPENROUTER_API_KEY`).
 */

import {
  checkActorTokenBudget,
  normalizeUsage,
  recordTokenUsageAndEvaluateBudgets,
} from './tokenTelemetry.js';
import {
  decryptProviderApiKey,
  validateProviderBaseUrl,
} from '../security/providerSecurity.js';

async function fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`LLM provider request timed out after ${Math.round(timeoutMs / 1000)}s.`);
      timeoutErr.statusCode = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const PROVIDER_CATALOG = [
  {
    key: 'local_ollama',
    label: 'Local Ollama (Free / Zero-Cost)',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'gpt-oss:20b',
    models: ['gpt-oss:20b', 'qwen3.5:4b', 'llama3.2-vision:latest', 'qwen2.5:14b', 'llama3.1:8b'],
    envKey: 'OLLAMA_API_KEY',
    requiresApiKey: false,
  },
  {
    key: 'huggingface',
    label: 'Hugging Face Router (Free Tier Available)',
    defaultBaseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    models: [
      'Qwen/Qwen2.5-72B-Instruct',
      'meta-llama/Llama-3.3-70B-Instruct',
      'Qwen/Qwen2.5-7B-Instruct',
      'mistralai/Mistral-7B-Instruct-v0.3',
      'openai/gpt-oss-120b:groq',
      'openai/gpt-oss-20b:groq',
    ],
    envKey: 'HF_TOKEN',
    requiresApiKey: true,
  },
  {
    key: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    envKey: 'OPENAI_API_KEY',
    requiresApiKey: true,
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-latest',
    models: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
    envKey: 'ANTHROPIC_API_KEY',
    requiresApiKey: true,
  },
  {
    key: 'gemini',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
    envKey: 'GEMINI_API_KEY',
    requiresApiKey: true,
  },
  {
    key: 'groq',
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'deepseek-r1-distill-llama-70b'],
    envKey: 'GROQ_API_KEY',
    requiresApiKey: true,
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: ['openai/gpt-4o-mini', 'anthropic/claude-3.7-sonnet', 'google/gemini-2.5-flash', 'meta-llama/llama-3.3-70b-instruct'],
    envKey: 'OPENROUTER_API_KEY',
    requiresApiKey: true,
  },
  {
    key: 'custom',
    label: 'Custom OpenAI-Compatible API',
    defaultBaseUrl: '',
    defaultModel: 'custom-model',
    models: [],
    envKey: 'CUSTOM_LLM_API_KEY',
    requiresApiKey: false,
  },
];

/**
 * Live-detects models installed in a local Ollama server (http://127.0.0.1:11434/api/tags).
 */
export async function fetchInstalledOllamaModels(baseUrl = 'http://127.0.0.1:11434/v1') {
  if (process.env.VERCEL && !process.env.OLLAMA_BASE_URL && /127\.0\.0\.1|localhost/i.test(String(baseUrl || ''))) {
    return { reachable: false, models: [] };
  }
  try {
    const check = validateProviderBaseUrl(baseUrl, { providerKey: 'local_ollama' });
    if (!check.ok) return { reachable: false, models: [] };
    const origin = String(check.url || 'http://127.0.0.1:11434')
      .replace(/\/v1\/?$/i, '')
      .replace(/\/+$/, '');
    const res = await fetchWithTimeout(`${origin}/api/tags`, {}, 1500);
    if (!res.ok) return { reachable: false, models: [] };
    const payload = await res.json().catch(() => ({}));
    const models = (payload?.models || [])
      .map((m) => ({
        name: String(m?.name || '').trim(),
        sizeGb: m?.size ? Number((m.size / 1e9).toFixed(1)) : null,
      }))
      .filter((m) => m.name);
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  }
}

function inferProviderFromModelId(modelId = '') {
  const m = String(modelId || '').trim().toLowerCase();
  if (!m) return null;
  if (m.includes(':')) {
    const prefix = m.split(':')[0];
    if (PROVIDER_CATALOG.some((p) => p.key === prefix)) return prefix;
    // e.g. openai/gpt-oss-120b:groq -> huggingface router
    return 'huggingface';
  }
  if (m.startsWith('claude')) return 'anthropic';
  if (m.startsWith('gemini')) return 'gemini';
  if (m.startsWith('gpt-4') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4')) return 'openai';
  if (m.startsWith('llama-') || m.startsWith('deepseek-')) return 'groq';
  return null;
}

function stripProviderPrefix(modelId = '') {
  const raw = String(modelId || '').trim();
  const idx = raw.indexOf(':');
  if (idx > 0) {
    const prefix = raw.slice(0, idx).toLowerCase();
    if (PROVIDER_CATALOG.some((p) => p.key === prefix)) {
      return raw.slice(idx + 1).trim();
    }
  }
  return raw;
}

export async function resolveActiveLlmConfig({ supabase = null, modelId = null } = {}) {
  let dbRows = [];
  try {
    let client = supabase;
    if (!client) {
      const mod = await import('../supabase/server.js');
      client = mod.createAdminClient();
    }
    const { data } = await client
      .from('ai_llm_providers')
      .select('provider_key, display_name, api_key, base_url, default_model, enabled_models, is_enabled, is_default')
      .order('is_default', { ascending: false });
    dbRows = data || [];
  } catch {
    dbRows = [];
  }

  const rowMap = new Map(dbRows.map((r) => [r.provider_key, r]));
  const requestedProvider = inferProviderFromModelId(modelId);
  const cleanRequestedModel = stripProviderPrefix(modelId);

  const buildCandidate = (key) => {
    const meta = PROVIDER_CATALOG.find((p) => p.key === key);
    if (!meta) return null;
    const db = rowMap.get(key);
    const requiresKey = meta.requiresApiKey !== false;
    const rawApiKey = String(decryptProviderApiKey(db?.api_key) || process.env[meta.envKey] || '').trim();
    if (requiresKey && !rawApiKey) return null;
    const baseUrl = String(db?.base_url || meta.defaultBaseUrl || '').replace(/\/+$/, '');
    if (!requiresKey && !baseUrl) return null;
    const isExplicitlyDisabled = db && db.is_enabled === false && !process.env[meta.envKey];
    if (isExplicitlyDisabled) return null;
    return {
      providerKey: key,
      displayName: db?.display_name || meta.label,
      apiKey: rawApiKey || 'ollama-local',
      baseUrl,
      model:
        (requestedProvider === key && cleanRequestedModel) ||
        db?.default_model ||
        meta.defaultModel,
    };
  };

  // 1. If a specific model's provider is configured, use it
  if (requestedProvider) {
    const matched = buildCandidate(requestedProvider);
    if (matched) return matched;
  }

  // 2. Otherwise use the DB-marked default provider if configured
  const dbDefault = dbRows.find((r) => {
    if (!r.is_default || !r.is_enabled) return false;
    const meta = PROVIDER_CATALOG.find((p) => p.key === r.provider_key);
    if (!meta) return false;
    return meta.requiresApiKey === false || Boolean(String(r.api_key || process.env[meta.envKey] || '').trim());
  });
  if (dbDefault) {
    const meta = PROVIDER_CATALOG.find((p) => p.key === dbDefault.provider_key);
    return {
      providerKey: dbDefault.provider_key,
      displayName: dbDefault.display_name,
      apiKey: String(decryptProviderApiKey(dbDefault.api_key) || process.env[meta?.envKey || ''] || 'ollama-local').trim(),
      baseUrl: String(dbDefault.base_url || meta?.defaultBaseUrl || '').replace(/\/+$/, ''),
      model: cleanRequestedModel && !requestedProvider
        ? cleanRequestedModel
        : dbDefault.default_model,
    };
  }

  // 3. Otherwise pick the first enabled cloud provider with a valid API key, then local_ollama if reachable
  for (const meta of PROVIDER_CATALOG.filter((p) => p.key !== 'local_ollama')) {
    const candidate = buildCandidate(meta.key);
    if (candidate) return candidate;
  }

  const localCandidate = buildCandidate('local_ollama');
  if (localCandidate) {
    const probe = await fetchInstalledOllamaModels(localCandidate.baseUrl);
    if (probe.reachable && probe.models.length > 0) {
      const hasDefault = probe.models.some((m) => m.name === localCandidate.model);
      return {
        ...localCandidate,
        model: hasDefault ? localCandidate.model : probe.models[0].name,
      };
    }
  }

  return null;
}

export async function callProviderDirectly({
  providerKey,
  apiKey,
  baseUrl = '',
  model,
  systemPrompt = '',
  userPrompt = '',
  temperature = 0.2,
  maxTokens = 3000,
}) {
  const meta = PROVIDER_CATALOG.find((p) => p.key === providerKey) || PROVIDER_CATALOG[0];
  const requiresKey = meta.requiresApiKey !== false;
  const key = String(apiKey || '').trim() || (requiresKey ? '' : 'ollama-local');
  if (requiresKey && !key) {
    const err = new Error(`No API key configured for ${providerKey}.`);
    err.statusCode = 400;
    throw err;
  }

  const resolvedBaseRaw = String(baseUrl || meta.defaultBaseUrl || '').replace(/\/+$/, '');
  const baseCheck = validateProviderBaseUrl(resolvedBaseRaw, { providerKey });
  if (!baseCheck.ok) {
    const err = new Error(baseCheck.error);
    err.statusCode = 400;
    throw err;
  }
  const resolvedBase = baseCheck.url;
  const resolvedModel = String(model || meta.defaultModel || '').trim();

  // Native Local Ollama /api/chat (supports explicit num_ctx, think control, and exact token counts)
  if (providerKey === 'local_ollama') {
    const origin = (resolvedBase || 'http://127.0.0.1:11434')
      .replace(/\/v1\/?$/i, '')
      .replace(/\/+$/, '');

    // Compact massive >24k-char prompts so local 32k context windows run fast and never overflow
    let effectiveSystemPrompt = String(systemPrompt || '');
    if (effectiveSystemPrompt.length > 24000) {
      const head = effectiveSystemPrompt.slice(0, 11000);
      const tail = effectiveSystemPrompt.slice(-12000);
      effectiveSystemPrompt = `${head}\n\n[... middle instructions condensed for local context window ...]\n\n${tail}`;
    }

    const messages = [];
    if (effectiveSystemPrompt) messages.push({ role: 'system', content: effectiveSystemPrompt });
    messages.push({ role: 'user', content: String(userPrompt || '') });

    const isGptOss = /^gpt-oss/i.test(resolvedModel);
    const isThinkingModel = /qwen3|deepseek-r1|qwq/i.test(resolvedModel);

    const requestBody = {
      model: resolvedModel,
      stream: false,
      messages,
      options: {
        num_ctx: 32768,
        num_predict: Math.min(4096, Math.max(512, Number(maxTokens) || 3000)),
        temperature,
      },
    };
    if (isGptOss) {
      requestBody.think = 'low';
    } else if (isThinkingModel) {
      requestBody.think = false;
    }

    const res = await fetchWithTimeout(
      `${origin}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      },
      90000
    );

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.error) {
      const err = new Error(
        payload?.error || `Local Ollama API error (${res.status}). Make sure Ollama is running and "${resolvedModel}" is installed.`
      );
      err.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
      throw err;
    }

    const text = String(payload?.message?.content || '').trim();
    const usage = normalizeUsage({
      promptTokens: payload?.prompt_eval_count,
      completionTokens: payload?.eval_count,
      fallbackPromptText: `${effectiveSystemPrompt}\n${userPrompt}`,
      fallbackCompletionText: text,
    });

    return {
      text,
      model: payload?.model || resolvedModel,
      provider: 'local_ollama',
      usage,
    };
  }

  // Anthropic Messages API
  if (providerKey === 'anthropic') {
    const res = await fetchWithTimeout(
      `${resolvedBase || 'https://api.anthropic.com/v1'}/messages`,
      {
        method: 'POST',
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: resolvedModel,
          max_tokens: maxTokens,
          temperature,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: [{ role: 'user', content: userPrompt }],
        }),
      },
      45000
    );
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.error?.message || `Anthropic API error (${res.status}).`);
      err.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
      throw err;
    }
    const text = (payload?.content || [])
      .filter((b) => b?.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    const usage = normalizeUsage({
      promptTokens: payload?.usage?.input_tokens,
      completionTokens: payload?.usage?.output_tokens,
      fallbackPromptText: `${systemPrompt}\n${userPrompt}`,
      fallbackCompletionText: text,
    });
    return { text, model: payload?.model || resolvedModel, provider: 'anthropic', usage };
  }

  // Google Gemini generateContent API
  if (providerKey === 'gemini') {
    const endpoint = `${resolvedBase || 'https://generativelanguage.googleapis.com/v1beta'}/models/${encodeURIComponent(
      resolvedModel
    )}:generateContent?key=${encodeURIComponent(key)}`;

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(systemPrompt
            ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
            : {}),
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
        }),
      },
      45000
    );
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.error?.message || `Gemini API error (${res.status}).`);
      err.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
      throw err;
    }
    const text = (payload?.candidates?.[0]?.content?.parts || [])
      .map((p) => p?.text || '')
      .join('\n')
      .trim();
    const usage = normalizeUsage({
      promptTokens: payload?.usageMetadata?.promptTokenCount,
      completionTokens: payload?.usageMetadata?.candidatesTokenCount,
      totalTokens: payload?.usageMetadata?.totalTokenCount,
      fallbackPromptText: `${systemPrompt}\n${userPrompt}`,
      fallbackCompletionText: text,
    });
    return { text, model: resolvedModel, provider: 'gemini', usage };
  }

  // OpenAI / Groq / Hugging Face Router / OpenRouter / Custom OpenAI-Compatible Chat Completions
  if (!resolvedBase) {
    const err = new Error('Base URL is required for custom API providers.');
    err.statusCode = 400;
    throw err;
  }

  const endpoint = resolvedBase.endsWith('/chat/completions')
    ? resolvedBase
    : `${resolvedBase}/chat/completions`;

  const headers = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  if (providerKey === 'openrouter') {
    headers['HTTP-Referer'] = 'https://applyloop.app';
    headers['X-Title'] = 'ApplyLoop';
  }

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userPrompt });

  const body = {
    model: resolvedModel,
    messages,
    max_tokens: maxTokens,
  };
  // OpenAI reasoning models (o1/o3) reject custom temperature
  if (!/^o[134]/i.test(resolvedModel)) {
    body.temperature = temperature;
  }

  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
    45000
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      payload?.error?.message ||
        (typeof payload?.error === 'string' ? payload.error : '') ||
        `${meta.label} API error (${res.status}).`
    );
    err.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
    throw err;
  }

  const chatContent = payload?.choices?.[0]?.message?.content;
  const text = Array.isArray(chatContent)
    ? chatContent.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('\n').trim()
    : String(chatContent || '').trim();

  const usage = normalizeUsage({
    promptTokens: payload?.usage?.prompt_tokens,
    completionTokens: payload?.usage?.completion_tokens,
    totalTokens: payload?.usage?.total_tokens,
    fallbackPromptText: `${systemPrompt}\n${userPrompt}`,
    fallbackCompletionText: text,
  });

  return {
    text,
    model: payload?.model || resolvedModel,
    provider: providerKey,
    usage,
  };
}

/**
 * Runs a completion using the configured active LLM provider (from DB or env).
 * Automatically enforces token budgets, logs token usage, and triggers auto-escalations.
 * Returns null if no provider API key is configured anywhere so callers can cleanly fall back.
 */
export async function runLlmCompletion({
  supabase = null,
  modelId = null,
  systemPrompt = '',
  userPrompt = '',
  temperature = 0.2,
  maxTokens = 3000,
  telemetry = null,
}) {
  const config = await resolveActiveLlmConfig({ supabase, modelId });
  if (!config) return null;

  const actor = telemetry && typeof telemetry === 'object' ? telemetry : {};
  const budgetCheck = await checkActorTokenBudget({
    supabase,
    userId: actor.userId || null,
    userRole: actor.userRole || null,
    clientId: actor.clientId || null,
  });

  if (!budgetCheck.allowed) {
    await recordTokenUsageAndEvaluateBudgets({
      supabase,
      userId: actor.userId || null,
      userRole: actor.userRole || null,
      clientId: actor.clientId || null,
      workflow: actor.workflow || 'general',
      provider: config.providerKey,
      model: config.model,
      status: 'blocked',
      errorMessage: budgetCheck.reason,
    });
    const err = new Error(budgetCheck.reason || 'AI token limit reached.');
    err.statusCode = 429;
    throw err;
  }

  const startedAt = Date.now();
  try {
    const result = await callProviderDirectly({
      providerKey: config.providerKey,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
      systemPrompt,
      userPrompt,
      temperature,
      maxTokens,
    });

    const latencyMs = Date.now() - startedAt;
    await recordTokenUsageAndEvaluateBudgets({
      supabase,
      userId: actor.userId || null,
      userRole: actor.userRole || null,
      clientId: actor.clientId || null,
      workflow: actor.workflow || 'general',
      provider: result.provider || config.providerKey,
      model: result.model || config.model,
      promptTokens: result.usage?.promptTokens || 0,
      completionTokens: result.usage?.completionTokens || 0,
      totalTokens: result.usage?.totalTokens || 0,
      latencyMs,
      status: 'ok',
    });

    return result;
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    await recordTokenUsageAndEvaluateBudgets({
      supabase,
      userId: actor.userId || null,
      userRole: actor.userRole || null,
      clientId: actor.clientId || null,
      workflow: actor.workflow || 'general',
      provider: config.providerKey,
      model: config.model,
      latencyMs,
      status: 'error',
      errorMessage: err?.message || 'LLM provider error',
    });
    throw err;
  }
}
