alter table public.applications
  add column if not exists job_type text;
