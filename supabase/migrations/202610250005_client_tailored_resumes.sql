-- Add dual resume support (original + ApplyLoop tailored master resume) on clients
-- and JD decomposition / match summary storage on application_drafts.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS tailored_resume_path TEXT,
  ADD COLUMN IF NOT EXISTS tailored_resume_text TEXT,
  ADD COLUMN IF NOT EXISTS tailored_resume_json JSONB,
  ADD COLUMN IF NOT EXISTS tailored_resume_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tailored_resume_updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.application_drafts
  ADD COLUMN IF NOT EXISTS jd_decomposition JSONB,
  ADD COLUMN IF NOT EXISTS match_summary JSONB;
