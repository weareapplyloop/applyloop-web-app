-- High-scale Audit indexing & risk-based auto-triage columns

CREATE INDEX IF NOT EXISTS applications_created_by_resume_hash_idx
  ON public.applications (created_by, resume_content_hash)
  WHERE resume_content_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS applications_created_by_snapshot_hash_idx
  ON public.applications (created_by, proof_snapshot_hash)
  WHERE proof_snapshot_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS applications_applied_client_creator_idx
  ON public.applications (applied_at DESC, client_id, created_by);

CREATE INDEX IF NOT EXISTS applications_missing_snapshot_idx
  ON public.applications (applied_at DESC)
  WHERE proof_snapshot_path IS NULL;

ALTER TABLE public.application_audits
  ADD COLUMN IF NOT EXISTS auto_triage_reason text,
  ADD COLUMN IF NOT EXISTS triage_flags jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS application_audits_priority_status_created_idx
  ON public.application_audits (status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS client_complaints_client_applicant_idx
  ON public.client_complaints (client_id, applicant_id, created_at DESC);
