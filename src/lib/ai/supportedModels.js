/*
 * ApplyLoop supported AI models across configured LLM providers.
 */

export const DEFAULT_TAILORED_RESUME_MODEL_ID = 'openai:gpt-4o-mini';

export const PROMPT_DOMAINS = Object.freeze([
  { key: 'healthcare_compliance', label: 'Healthcare & Compliance' },
  { key: 'software_engineering_ai', label: 'Software Engineering & AI' },
  { key: 'cybersecurity_soc', label: 'Cybersecurity & SOC' },
  { key: 'product_management', label: 'Product Management' },
  { key: 'data_analytics', label: 'Data & Analytics' },
  { key: 'finance_risk_audit', label: 'Finance, Risk & Audit' },
  { key: 'operations_consulting', label: 'Operations & Consulting' },
  { key: 'marketing_sales', label: 'Marketing, Growth & Sales' },
]);

const TAILORED_RESUME_MODELS = Object.freeze([
  // Local Ollama (Zero-Cost Local Models)
  { id: 'local_ollama:gpt-oss:20b', label: 'Local Ollama · gpt-oss:20b (Free Local)', provider: 'local_ollama', requestModel: 'gpt-oss:20b', freeTier: true },
  { id: 'local_ollama:qwen3.5:4b', label: 'Local Ollama · qwen3.5:4b (Free Local · Fast)', provider: 'local_ollama', requestModel: 'qwen3.5:4b', freeTier: true },
  { id: 'local_ollama:qwen2.5:14b', label: 'Local Ollama · qwen2.5:14b (Free Local)', provider: 'local_ollama', requestModel: 'qwen2.5:14b', freeTier: true },
  { id: 'local_ollama:llama3.1:8b', label: 'Local Ollama · llama3.1:8b (Free Local)', provider: 'local_ollama', requestModel: 'llama3.1:8b', freeTier: true },
  // Hugging Face Free & Serverless Router Models
  { id: 'huggingface:Qwen/Qwen2.5-72B-Instruct', label: 'Hugging Face (Free) · Qwen 2.5 72B Instruct', provider: 'huggingface', requestModel: 'Qwen/Qwen2.5-72B-Instruct', freeTier: true },
  { id: 'huggingface:meta-llama/Llama-3.3-70B-Instruct', label: 'Hugging Face (Free) · Llama 3.3 70B Instruct', provider: 'huggingface', requestModel: 'meta-llama/Llama-3.3-70B-Instruct', freeTier: true },
  { id: 'huggingface:Qwen/Qwen2.5-7B-Instruct', label: 'Hugging Face (Free) · Qwen 2.5 7B Instruct', provider: 'huggingface', requestModel: 'Qwen/Qwen2.5-7B-Instruct', freeTier: true },
  { id: 'huggingface:mistralai/Mistral-7B-Instruct-v0.3', label: 'Hugging Face (Free) · Mistral 7B v0.3', provider: 'huggingface', requestModel: 'mistralai/Mistral-7B-Instruct-v0.3', freeTier: true },
  { id: 'openai/gpt-oss-120b', label: 'Hugging Face · GPT-OSS 120B', provider: 'huggingface', requestModel: 'openai/gpt-oss-120b:cerebras' },
  { id: 'openai/gpt-oss-20b', label: 'Hugging Face · GPT-OSS 20B', provider: 'huggingface', requestModel: 'openai/gpt-oss-20b:groq' },
  // OpenAI
  { id: 'openai:gpt-4.1', label: 'OpenAI · GPT-4.1', provider: 'openai', requestModel: 'gpt-4.1' },
  { id: 'openai:gpt-4.1-mini', label: 'OpenAI · GPT-4.1 Mini', provider: 'openai', requestModel: 'gpt-4.1-mini' },
  { id: 'openai:gpt-4o', label: 'OpenAI · GPT-4o', provider: 'openai', requestModel: 'gpt-4o' },
  { id: 'openai:gpt-4o-mini', label: 'OpenAI · GPT-4o Mini', provider: 'openai', requestModel: 'gpt-4o-mini' },
  { id: 'openai:o3-mini', label: 'OpenAI · o3-mini', provider: 'openai', requestModel: 'o3-mini' },
  // Anthropic
  { id: 'anthropic:claude-3-7-sonnet-latest', label: 'Anthropic · Claude 3.7 Sonnet', provider: 'anthropic', requestModel: 'claude-3-7-sonnet-latest' },
  { id: 'anthropic:claude-3-5-sonnet-latest', label: 'Anthropic · Claude 3.5 Sonnet', provider: 'anthropic', requestModel: 'claude-3-5-sonnet-latest' },
  { id: 'anthropic:claude-3-5-haiku-latest', label: 'Anthropic · Claude 3.5 Haiku', provider: 'anthropic', requestModel: 'claude-3-5-haiku-latest' },
  // Google Gemini
  { id: 'gemini:gemini-2.5-pro', label: 'Google · Gemini 2.5 Pro', provider: 'gemini', requestModel: 'gemini-2.5-pro' },
  { id: 'gemini:gemini-2.5-flash', label: 'Google · Gemini 2.5 Flash', provider: 'gemini', requestModel: 'gemini-2.5-flash' },
  { id: 'gemini:gemini-2.0-flash', label: 'Google · Gemini 2.0 Flash', provider: 'gemini', requestModel: 'gemini-2.0-flash' },
  // Groq
  { id: 'groq:llama-3.3-70b-versatile', label: 'Groq · Llama 3.3 70B Versatile', provider: 'groq', requestModel: 'llama-3.3-70b-versatile' },
  { id: 'groq:deepseek-r1-distill-llama-70b', label: 'Groq · DeepSeek R1 70B', provider: 'groq', requestModel: 'deepseek-r1-distill-llama-70b' },
  // OpenRouter
  { id: 'openrouter:openai/gpt-4o-mini', label: 'OpenRouter · GPT-4o Mini', provider: 'openrouter', requestModel: 'openai/gpt-4o-mini' },
  { id: 'openrouter:anthropic/claude-3.7-sonnet', label: 'OpenRouter · Claude 3.7 Sonnet', provider: 'openrouter', requestModel: 'anthropic/claude-3.7-sonnet' },
]);

export function listTailoredResumeModels() {
  return TAILORED_RESUME_MODELS.map((model) => ({
    id: model.id,
    label: model.label,
    provider: model.provider,
    freeTier: Boolean(model.freeTier),
  }));
}

export function isSupportedTailoredResumeModel(modelId) {
  const normalized = String(modelId || '').trim();
  if (!normalized) return false;
  if (TAILORED_RESUME_MODELS.some((m) => m.id === normalized)) return true;
  // Allow custom provider-prefixed model IDs saved by Prompt Engineers (e.g. "local_ollama:qwen2.5:32b", "huggingface:meta-llama/...")
  return /^(local_ollama|openai|anthropic|gemini|groq|huggingface|openrouter|custom):[a-zA-Z0-9._/:+-]{2,120}$/.test(
    normalized
  );
}

export function resolveTailoredResumeModel(modelId) {
  const normalized = String(modelId || DEFAULT_TAILORED_RESUME_MODEL_ID).trim();

  const known = TAILORED_RESUME_MODELS.find((c) => c.id === normalized);
  if (known) return known;

  if (isSupportedTailoredResumeModel(normalized)) {
    const [provider, ...rest] = normalized.split(':');
    const requestModel = rest.join(':');
    return {
      id: normalized,
      label: `${provider} · ${requestModel}`,
      provider,
      requestModel,
    };
  }

  const error = new Error('The selected AI model is not supported.');
  error.statusCode = 400;
  throw error;
}
