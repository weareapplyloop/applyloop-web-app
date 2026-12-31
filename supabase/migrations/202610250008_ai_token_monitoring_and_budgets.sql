-- =============================================================================
-- AI Token Monitoring, Utilization Budgets & Auto-Escalation Support
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ai_token_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  user_role text,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  workflow text NOT NULL DEFAULT 'general',
  provider text NOT NULL,
  model text NOT NULL,
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens integer NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  estimated_cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  latency_ms integer,
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'error', 'blocked')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_token_usage_created
  ON public.ai_token_usage_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_token_usage_user
  ON public.ai_token_usage_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_token_usage_role
  ON public.ai_token_usage_logs (user_role, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_token_usage_client
  ON public.ai_token_usage_logs (client_id, created_at DESC);

ALTER TABLE public.ai_token_usage_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.ai_token_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('platform', 'role', 'user', 'client')),
  target_role text,
  target_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  label text,
  daily_token_limit integer CHECK (daily_token_limit IS NULL OR daily_token_limit > 0),
  monthly_token_limit integer CHECK (monthly_token_limit IS NULL OR monthly_token_limit > 0),
  warning_threshold_pct integer NOT NULL DEFAULT 80 CHECK (warning_threshold_pct BETWEEN 10 AND 100),
  enforce_hard_cap boolean NOT NULL DEFAULT false,
  auto_escalate boolean NOT NULL DEFAULT true,
  is_throttled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_token_budget_platform
  ON public.ai_token_budgets (scope)
  WHERE scope = 'platform';

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_token_budget_role
  ON public.ai_token_budgets (target_role)
  WHERE scope = 'role' AND target_role IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_token_budget_user
  ON public.ai_token_budgets (target_user_id)
  WHERE scope = 'user' AND target_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_token_budget_client
  ON public.ai_token_budgets (target_client_id)
  WHERE scope = 'client' AND target_client_id IS NOT NULL;

ALTER TABLE public.ai_token_budgets ENABLE ROW LEVEL SECURITY;

-- Seed starter platform & role token budgets (non-blocking by default, auto-escalating at 80%)
INSERT INTO public.ai_token_budgets (scope, target_role, label, daily_token_limit, monthly_token_limit, warning_threshold_pct, enforce_hard_cap, auto_escalate)
VALUES
  ('platform', NULL, 'Platform-Wide Default Cap', 500000, 10000000, 80, false, true),
  ('role', 'applicant', 'Applicant Role Limit', 100000, 2000000, 80, false, true),
  ('role', 'chief_applicant', 'Chief Applicant Role Limit', 150000, 3000000, 80, false, true),
  ('role', 'prompt_engineer', 'Prompt Engineer Role Limit', 250000, 5000000, 80, false, true),
  ('role', 'team_auditor', 'Team Auditor Role Limit', 100000, 2000000, 80, false, true),
  ('role', 'chief_auditor', 'Chief Auditor Role Limit', 150000, 3000000, 80, false, true)
ON CONFLICT DO NOTHING;
