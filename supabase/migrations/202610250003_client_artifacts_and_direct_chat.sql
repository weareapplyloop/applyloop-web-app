-- 1. Client workspace artifacts (Google Drive folders + Application Tracking Sheet)
ALTER TABLE IF EXISTS public.clients
  ADD COLUMN IF NOT EXISTS main_folder_url text,
  ADD COLUMN IF NOT EXISTS resume_folder_url text,
  ADD COLUMN IF NOT EXISTS tracking_sheet_url text;

-- 2. Direct Client <-> Matched Applicant chat table
CREATE TABLE IF NOT EXISTS public.client_applicant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  applicant_id uuid NOT NULL REFERENCES public.applicants(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_applicant_messages_thread
  ON public.client_applicant_messages (client_id, applicant_id, created_at ASC);
