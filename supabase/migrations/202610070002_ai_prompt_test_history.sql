-- =====================================================
-- APPLYLOOP AI PROMPT TEST HISTORY
--
-- Strengthens prompt-version immutability after testing
-- begins and introduces an internal audit trail for
-- Prompt Engineer test runs and human review.
-- =====================================================


-- =====================================================
-- VERSION APPROVAL METADATA
--
-- Draft/testing versions must not carry approval
-- metadata. Approved versions must carry both fields.
-- =====================================================

alter table public.ai_prompt_versions
  add constraint ai_prompt_versions_approval_metadata_check
  check (
    (
      status = 'approved'
      and approved_by is not null
      and approved_at is not null
    )
    or
    (
      status in ('draft', 'testing')
      and approved_by is null
      and approved_at is null
    )
  );


-- =====================================================
-- PROMPT VERSION HISTORY PROTECTION
--
-- Draft:
--   prompt text may still be edited.
--   may move only to testing.
--
-- Testing:
--   prompt text becomes immutable.
--   may move only to approved.
--
-- Approved:
--   fully immutable.
--
-- Only draft versions may be deleted.
-- =====================================================

drop trigger if exists
  protect_approved_prompt_versions_trigger
on public.ai_prompt_versions;

drop function if exists
  public.protect_approved_prompt_versions();


create function public.protect_ai_prompt_version_history()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception
        'Testing and approved prompt versions cannot be deleted.';
    end if;

    return old;
  end if;


  -- Version identity and provenance never change.
  if new.id is distinct from old.id
     or new.template_id is distinct from old.template_id
     or new.version_number is distinct from old.version_number
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception
      'Prompt version identity and provenance are immutable.';
  end if;


  -- Approved versions are historical records.
  if old.status = 'approved' then
    if new is distinct from old then
      raise exception
        'Approved prompt versions are immutable. Create a new version.';
    end if;

    return new;
  end if;


  -- Once testing begins, the actual instructions are locked.
  if old.status = 'testing' then
    if new.prompt_text is distinct from old.prompt_text then
      raise exception
        'Testing prompt instructions are immutable. Create a new version.';
    end if;

    if new.status not in ('testing', 'approved') then
      raise exception
        'Testing prompt versions may only remain testing or become approved.';
    end if;

    if new.status = 'testing'
       and (
         new.approved_by is distinct from old.approved_by
         or new.approved_at is distinct from old.approved_at
       ) then
      raise exception
        'Approval metadata may only be added when approving a prompt version.';
    end if;

    return new;
  end if;


  -- Draft versions must pass through testing first.
  if old.status = 'draft' then
    if new.status not in ('draft', 'testing') then
      raise exception
        'Draft prompt versions must be tested before approval.';
    end if;

    if new.approved_by is not null
       or new.approved_at is not null then
      raise exception
        'Draft and testing prompt versions cannot contain approval metadata.';
    end if;

    return new;
  end if;


  raise exception
    'Unsupported prompt version state transition.';
end;
$$;


create trigger protect_ai_prompt_version_history_trigger
before update or delete
on public.ai_prompt_versions
for each row
execute function
  public.protect_ai_prompt_version_history();


-- =====================================================
-- PROMPT TEST RUNS
--
-- Stores controlled test inputs and generated output.
--
-- The proprietary prompt itself is NOT duplicated here.
-- The immutable version_id identifies exactly which
-- internal prompt produced the result.
-- =====================================================

create table public.ai_prompt_test_runs (
  id uuid primary key
    default gen_random_uuid(),

  template_id uuid not null,

  version_id uuid not null,

  tested_by uuid
    references public.profiles(id)
    on delete restrict,

  test_input jsonb not null,

  generated_resume_text text not null,

  model text not null,

  provider text not null,

  generated_at timestamptz not null,

  tested_at timestamptz not null
    default now(),

  review_status text not null
    default 'pending'
    check (
      review_status in (
        'pending',
        'accepted',
        'rejected'
      )
    ),

  reviewed_by uuid
    references public.profiles(id)
    on delete restrict,

  reviewed_at timestamptz,

  review_notes text,

  constraint ai_prompt_test_runs_version_template_fk
    foreign key (
      version_id,
      template_id
    )
    references public.ai_prompt_versions(
      id,
      template_id
    )
    on delete restrict,

  constraint ai_prompt_test_runs_test_input_object_check
    check (
      jsonb_typeof(test_input) = 'object'
    ),

  constraint ai_prompt_test_runs_output_check
    check (
      length(
        btrim(
          generated_resume_text
        )
      ) > 0
    ),

  constraint ai_prompt_test_runs_model_check
    check (
      length(
        btrim(model)
      ) > 0
    ),

  constraint ai_prompt_test_runs_provider_check
    check (
      length(
        btrim(provider)
      ) > 0
    ),

  constraint ai_prompt_test_runs_review_metadata_check
    check (
      (
        review_status = 'pending'
        and reviewed_by is null
        and reviewed_at is null
        and review_notes is null
      )
      or
      (
        review_status in (
          'accepted',
          'rejected'
        )
        and reviewed_by is not null
        and reviewed_at is not null
      )
    )
);


create index
  ai_prompt_test_runs_version_tested_idx
on public.ai_prompt_test_runs(
  version_id,
  tested_at desc
);


create index
  ai_prompt_test_runs_template_tested_idx
on public.ai_prompt_test_runs(
  template_id,
  tested_at desc
);


-- =====================================================
-- TEST RUN HISTORY PROTECTION
--
-- Core test evidence is immutable.
--
-- A pending test may receive exactly one human review.
-- Once accepted/rejected, the record becomes immutable.
-- Test history can never be deleted.
-- =====================================================

create function public.protect_ai_prompt_test_run_history()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception
      'Prompt test history cannot be deleted.';
  end if;


  if old.review_status <> 'pending' then
    if new is distinct from old then
      raise exception
        'Reviewed prompt test runs are immutable.';
    end if;

    return new;
  end if;


  if new.id is distinct from old.id
     or new.template_id is distinct from old.template_id
     or new.version_id is distinct from old.version_id
     or new.tested_by is distinct from old.tested_by
     or new.test_input is distinct from old.test_input
     or new.generated_resume_text is distinct from old.generated_resume_text
     or new.model is distinct from old.model
     or new.provider is distinct from old.provider
     or new.generated_at is distinct from old.generated_at
     or new.tested_at is distinct from old.tested_at then
    raise exception
      'Prompt test evidence is immutable.';
  end if;


  if new.review_status = 'pending' then
    if new.reviewed_by is distinct from old.reviewed_by
       or new.reviewed_at is distinct from old.reviewed_at
       or new.review_notes is distinct from old.review_notes then
      raise exception
        'Review metadata requires an accepted or rejected decision.';
    end if;

    return new;
  end if;


  if new.review_status not in (
    'accepted',
    'rejected'
  ) then
    raise exception
      'Prompt test review must be accepted or rejected.';
  end if;


  return new;
end;
$$;


create trigger protect_ai_prompt_test_run_history_trigger
before update or delete
on public.ai_prompt_test_runs
for each row
execute function
  public.protect_ai_prompt_test_run_history();


-- =====================================================
-- SECURITY
--
-- Prompt test evidence is internal ApplyLoop data.
-- Applicants and Clients receive no direct access.
-- =====================================================

alter table public.ai_prompt_test_runs
  enable row level security;

revoke all on public.ai_prompt_test_runs
  from public, anon, authenticated;

grant all on public.ai_prompt_test_runs
  to service_role;
