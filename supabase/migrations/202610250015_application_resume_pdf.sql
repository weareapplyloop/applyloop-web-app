alter table public.applications
  add column if not exists tailored_resume_pdf_path text;
