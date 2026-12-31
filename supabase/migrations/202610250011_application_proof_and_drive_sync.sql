-- =============================================================================
-- Application Submission Proof Snapshots, Archived .docx Resumes & Google Sync
-- =============================================================================

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS proof_snapshot_path text,
  ADD COLUMN IF NOT EXISTS proof_snapshot_name text,
  ADD COLUMN IF NOT EXISTS proof_confirmation_note text,
  ADD COLUMN IF NOT EXISTS proof_uploaded_at timestamptz,
  ADD COLUMN IF NOT EXISTS proof_uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tailored_resume_docx_path text,
  ADD COLUMN IF NOT EXISTS drive_resume_url text,
  ADD COLUMN IF NOT EXISTS drive_snapshot_url text,
  ADD COLUMN IF NOT EXISTS tracker_sheet_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS sync_status text DEFAULT 'archived_locally',
  ADD COLUMN IF NOT EXISTS sync_message text;

-- Allow confirmation snapshot images (PNG/JPEG/WEBP) alongside PDF/DOCX in client-resumes bucket
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/webp'
]
WHERE id = 'client-resumes'
  AND allowed_mime_types IS NOT NULL;
