-- Add external link field for client's Tailored Resume so Admin can paste a link
-- (e.g. Google Doc / Drive URL) and make it accessible to all roles across the platform.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS tailored_resume_url TEXT;
