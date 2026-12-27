begin;

-- =====================================================
-- PROMPT TEMPLATES
-- Defines the workflow and client-specific scope.
-- =====================================================

create table public.ai_prompt_templates (
  id uuid primary key default gen_random_uuid(),

  name text not null,
  description text not null default '',

  workflow text not null
    check (
      workflow in (
        'tailored_resume'
      )
    ),

  scope text not null
    check (
      scope in ('global', 'client')
    ),

  client_id uuid
    references public.clients(id)
    on delete restrict,

  composition text not null default 'replace'
    check (
      composition in ('extend', 'replace')
    ),

  created_by uuid
    references public.profiles(id)
    on delete set null,

  created_at timestamptz not null
    default timezone('utc', now()),

  constraint ai_prompt_template_scope_check
    check (
      (
        scope = 'global'
        and client_id is null
        and composition = 'replace'
      )
      or
      (
        scope = 'client'
        and client_id is not null
      )
    )
);

create unique index ai_prompt_one_global_workflow
  on public.ai_prompt_templates(workflow)
  where scope = 'global';

create unique index ai_prompt_one_client_workflow
  on public.ai_prompt_templates(workflow, client_id)
  where scope = 'client';


-- =====================================================
-- PROMPT VERSIONS
-- Stores actual instructions and approval status.
-- =====================================================

create table public.ai_prompt_versions (
  id uuid primary key default gen_random_uuid(),

  template_id uuid not null
    references public.ai_prompt_templates(id)
    on delete restrict,

  version_number integer not null
    check (version_number > 0),

  prompt_text text not null
    check (length(btrim(prompt_text)) > 0),

  status text not null default 'draft'
    check (
      status in ('draft', 'testing', 'approved')
    ),

  created_by uuid
    references public.profiles(id)
    on delete set null,

  approved_by uuid
    references public.profiles(id)
    on delete set null,

  approved_at timestamptz,

  created_at timestamptz not null
    default timezone('utc', now()),

  constraint ai_prompt_version_unique
    unique (template_id, version_number),

  constraint ai_prompt_version_template_pair
    unique (id, template_id),

  constraint ai_prompt_approval_check
    check (
      status <> 'approved'
      or (
        approved_by is not null
        and approved_at is not null
      )
    )
);


-- =====================================================
-- PROMPT DEPLOYMENTS
-- Records active and historical deployments.
-- =====================================================

create table public.ai_prompt_deployments (
  id uuid primary key default gen_random_uuid(),

  template_id uuid not null
    references public.ai_prompt_templates(id)
    on delete restrict,

  version_id uuid not null,

  deployed_by uuid not null
    references public.profiles(id),

  deployed_at timestamptz not null
    default timezone('utc', now()),

  deactivated_at timestamptz,

  constraint ai_prompt_deployment_version_fk
    foreign key (version_id, template_id)
    references public.ai_prompt_versions(id, template_id),

  constraint ai_prompt_deployment_dates_check
    check (
      deactivated_at is null
      or deactivated_at >= deployed_at
    )
);

create unique index ai_prompt_one_active_deployment
  on public.ai_prompt_deployments(template_id)
  where deactivated_at is null;


-- =====================================================
-- DATABASE SAFEGUARDS
-- Approved instructions must remain immutable.
-- Only approved versions may be deployed.
-- =====================================================

create function public.protect_approved_prompt_versions()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'approved' then
      raise exception
        'Approved prompt versions cannot be deleted.';
    end if;

    return old;
  end if;

  if old.status = 'approved'
     and new is distinct from old then
    raise exception
      'Approved prompt versions are immutable. Create a new version.';
  end if;

  return new;
end;
$$;

create trigger protect_approved_prompt_versions_trigger
before update or delete on public.ai_prompt_versions
for each row
execute function public.protect_approved_prompt_versions();


create function public.validate_ai_prompt_deployment()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.ai_prompt_versions
    where id = new.version_id
      and template_id = new.template_id
      and status = 'approved'
  ) then
    raise exception
      'Only approved prompt versions can be deployed.';
  end if;

  return new;
end;
$$;

create trigger validate_ai_prompt_deployment_trigger
before insert or update of version_id, template_id
on public.ai_prompt_deployments
for each row
execute function public.validate_ai_prompt_deployment();


-- =====================================================
-- DEPLOYMENT HISTORY PROTECTION
-- Only an active deployment may be deactivated.
-- Historical deployment records cannot be rewritten.
-- =====================================================

create function public.protect_ai_prompt_deployment_history()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception
      'Prompt deployment history cannot be deleted.';
  end if;

  if old.deactivated_at is not null then
    raise exception
      'Historical prompt deployments cannot be modified.';
  end if;

  if new.id is distinct from old.id
     or new.template_id is distinct from old.template_id
     or new.version_id is distinct from old.version_id
     or new.deployed_by is distinct from old.deployed_by
     or new.deployed_at is distinct from old.deployed_at
     or new.deactivated_at is null then
    raise exception
      'Only deployment deactivation is permitted.';
  end if;

  return new;
end;
$$;

create trigger protect_ai_prompt_deployment_history_trigger
before update or delete
on public.ai_prompt_deployments
for each row
execute function public.protect_ai_prompt_deployment_history();


-- =====================================================
-- SECURITY
-- All prompt management goes through authorized APIs.
-- Applicants receive no direct database access.
-- =====================================================

alter table public.ai_prompt_templates
  enable row level security;

alter table public.ai_prompt_versions
  enable row level security;

alter table public.ai_prompt_deployments
  enable row level security;

revoke all on public.ai_prompt_templates
  from public, anon, authenticated;

revoke all on public.ai_prompt_versions
  from public, anon, authenticated;

revoke all on public.ai_prompt_deployments
  from public, anon, authenticated;

grant all on public.ai_prompt_templates
  to service_role;

grant all on public.ai_prompt_versions
  to service_role;

grant all on public.ai_prompt_deployments
  to service_role;

commit;
