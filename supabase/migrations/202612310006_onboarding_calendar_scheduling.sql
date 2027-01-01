-- Onboarding auto-scheduling, calendar events & call email invite tracking

ALTER TABLE public.client_onboarding_steps
  ADD COLUMN IF NOT EXISTS scheduled_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS meeting_url text,
  ADD COLUMN IF NOT EXISTS calendar_invite_sent_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS invite_email_sent_at timestamp with time zone;

CREATE INDEX IF NOT EXISTS client_onboarding_steps_scheduled_idx
  ON public.client_onboarding_steps (scheduled_at ASC)
  WHERE scheduled_at IS NOT NULL;
