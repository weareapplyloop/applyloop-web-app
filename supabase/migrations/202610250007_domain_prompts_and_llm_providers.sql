-- 1. Extend ai_prompt_templates to support 3-tier hierarchy: Global -> Domain -> Client
ALTER TABLE public.ai_prompt_templates
  ADD COLUMN IF NOT EXISTS domain_key text,
  ADD COLUMN IF NOT EXISTS domain_label text;

ALTER TABLE public.ai_prompt_templates
  DROP CONSTRAINT IF EXISTS ai_prompt_templates_scope_check;

ALTER TABLE public.ai_prompt_templates
  ADD CONSTRAINT ai_prompt_templates_scope_check
  CHECK (scope IN ('global', 'domain', 'client'));

ALTER TABLE public.ai_prompt_templates
  DROP CONSTRAINT IF EXISTS ai_prompt_template_scope_check;

ALTER TABLE public.ai_prompt_templates
  ADD CONSTRAINT ai_prompt_template_scope_check
  CHECK (
    (scope = 'global' AND client_id IS NULL AND domain_key IS NULL AND composition = 'replace')
    OR (scope = 'domain' AND domain_key IS NOT NULL AND length(btrim(domain_key)) > 0 AND client_id IS NULL)
    OR (scope = 'client' AND client_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS ai_prompt_one_domain_workflow
  ON public.ai_prompt_templates(workflow, domain_key)
  WHERE scope = 'domain';

-- 2. Create multi-provider LLM & API configuration table
CREATE TABLE IF NOT EXISTS public.ai_llm_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key text NOT NULL UNIQUE
    CHECK (provider_key IN ('openai', 'anthropic', 'gemini', 'groq', 'huggingface', 'openrouter', 'custom')),
  display_name text NOT NULL,
  api_key text,
  base_url text,
  default_model text NOT NULL,
  enabled_models jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_enabled boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  last_tested_at timestamptz,
  last_test_status text,
  last_test_message text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.ai_llm_providers ENABLE ROW LEVEL SECURITY;

-- Seed default provider catalog rows (disabled until an API key is configured)
INSERT INTO public.ai_llm_providers (provider_key, display_name, base_url, default_model, enabled_models, is_enabled, is_default)
VALUES
  ('openai', 'OpenAI', 'https://api.openai.com/v1', 'gpt-4o-mini', '["gpt-4.1","gpt-4.1-mini","gpt-4o","gpt-4o-mini","o3-mini"]'::jsonb, false, false),
  ('anthropic', 'Anthropic Claude', 'https://api.anthropic.com/v1', 'claude-3-7-sonnet-latest', '["claude-3-7-sonnet-latest","claude-3-5-sonnet-latest","claude-3-5-haiku-latest"]'::jsonb, false, false),
  ('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash', '["gemini-2.5-pro","gemini-2.5-flash","gemini-2.0-flash"]'::jsonb, false, false),
  ('groq', 'Groq', 'https://api.groq.com/openai/v1', 'llama-3.3-70b-versatile', '["llama-3.3-70b-versatile","openai/gpt-oss-120b","openai/gpt-oss-20b","deepseek-r1-distill-llama-70b"]'::jsonb, false, false),
  ('huggingface', 'Hugging Face Router', 'https://router.huggingface.co/v1', 'openai/gpt-oss-120b:groq', '["openai/gpt-oss-120b:groq","openai/gpt-oss-20b:groq","Qwen/Qwen2.5-72B-Instruct","meta-llama/Llama-3.3-70B-Instruct"]'::jsonb, false, false),
  ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'openai/gpt-4o-mini', '["openai/gpt-4o-mini","anthropic/claude-3.7-sonnet","google/gemini-2.5-flash","meta-llama/llama-3.3-70b-instruct"]'::jsonb, false, false),
  ('custom', 'Custom OpenAI-Compatible API', '', 'custom-model', '[]'::jsonb, false, false)
ON CONFLICT (provider_key) DO NOTHING;
