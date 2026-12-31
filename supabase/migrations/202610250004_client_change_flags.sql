-- Track client profile, preference, work authorization, and resume updates
-- so Applicants, Admins, Chief Applicants, Owners, and Auditors are flagged immediately.

CREATE TABLE IF NOT EXISTS public.client_change_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  client_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  change_type text NOT NULL CHECK (change_type IN ('profile', 'preferences', 'work_authorization', 'resume')),
  summary text NOT NULL,
  changed_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_by_applicant boolean NOT NULL DEFAULT false,
  acknowledged_by_admin boolean NOT NULL DEFAULT false,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_change_flags_client
  ON public.client_change_flags (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_change_flags_unack
  ON public.client_change_flags (acknowledged_by_applicant, acknowledged_by_admin, created_at DESC);
