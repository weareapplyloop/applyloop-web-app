alter table public.applications
  add column if not exists proof_snapshot_hash text,
  add column if not exists resume_content_hash text;

create index if not exists applications_proof_snapshot_hash_idx
  on public.applications(proof_snapshot_hash)
  where proof_snapshot_hash is not null;

create index if not exists applications_resume_content_hash_idx
  on public.applications(resume_content_hash)
  where resume_content_hash is not null;
