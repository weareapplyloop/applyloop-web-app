-- Encrypted Google Workspace (Drive + Sheets) Service Account configuration.
-- Strictly restricted to service_role (no anon/authenticated client access).
CREATE TABLE IF NOT EXISTS public.google_workspace_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  service_account_email TEXT NOT NULL,
  encrypted_private_key TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  last_test_message TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.google_workspace_config ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.google_workspace_config FROM anon, authenticated;
GRANT ALL ON public.google_workspace_config TO service_role;
