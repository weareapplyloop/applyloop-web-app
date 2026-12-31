alter table public.applications
  add column if not exists ats_score smallint check (ats_score is null or (ats_score between 0 and 100)),
  add column if not exists recruiter_score smallint check (recruiter_score is null or (recruiter_score between 0 and 100)),
  add column if not exists hiring_manager_score smallint check (hiring_manager_score is null or (hiring_manager_score between 0 and 100)),
  add column if not exists scoring_summary jsonb,
  add column if not exists scoring_source text,
  add column if not exists scored_at timestamptz;

create index if not exists applications_ats_below_90_idx
  on public.applications(ats_score, applied_at desc)
  where ats_score is not null and ats_score < 90;

create index if not exists applications_scored_at_idx
  on public.applications(scored_at desc)
  where scored_at is not null;
