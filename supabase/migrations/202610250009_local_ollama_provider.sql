-- Add Local Ollama (zero-cost local LLM) provider and expand Hugging Face Free models

ALTER TABLE public.ai_llm_providers
  DROP CONSTRAINT IF EXISTS ai_llm_providers_provider_key_check;

ALTER TABLE public.ai_llm_providers
  ADD CONSTRAINT ai_llm_providers_provider_key_check
  CHECK (provider_key IN ('local_ollama', 'openai', 'anthropic', 'gemini', 'groq', 'huggingface', 'openrouter', 'custom'));

INSERT INTO public.ai_llm_providers (
  provider_key,
  display_name,
  base_url,
  default_model,
  enabled_models,
  is_enabled,
  is_default
)
VALUES (
  'local_ollama',
  'Local Ollama (Free / Zero-Cost)',
  'http://127.0.0.1:11434/v1',
  'gpt-oss:20b',
  '["gpt-oss:20b","qwen3.5:4b","llama3.2-vision:latest"]'::jsonb,
  true,
  false
)
ON CONFLICT (provider_key) DO NOTHING;

-- Ensure Hugging Face Router includes popular free serverless models
UPDATE public.ai_llm_providers
SET enabled_models = '["Qwen/Qwen2.5-72B-Instruct","meta-llama/Llama-3.3-70B-Instruct","Qwen/Qwen2.5-7B-Instruct","mistralai/Mistral-7B-Instruct-v0.3","openai/gpt-oss-120b:groq","openai/gpt-oss-20b:groq"]'::jsonb
WHERE provider_key = 'huggingface'
  AND api_key IS NULL;
