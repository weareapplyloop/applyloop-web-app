-- Extend google_workspace_config to support Google User OAuth2 (works with personal Gmail / 200GB My Drive,
-- avoiding Google's 2025 0-byte Service Account quota restriction) alongside Service Accounts for Shared Drives.
ALTER TABLE public.google_workspace_config
  ALTER COLUMN service_account_email DROP NOT NULL,
  ALTER COLUMN encrypted_private_key DROP NOT NULL;

ALTER TABLE public.google_workspace_config
  ADD COLUMN IF NOT EXISTS auth_mode TEXT NOT NULL DEFAULT 'service_account',
  ADD COLUMN IF NOT EXISTS oauth_client_id TEXT,
  ADD COLUMN IF NOT EXISTS encrypted_oauth_client_secret TEXT,
  ADD COLUMN IF NOT EXISTS encrypted_refresh_token TEXT,
  ADD COLUMN IF NOT EXISTS connected_google_email TEXT;
