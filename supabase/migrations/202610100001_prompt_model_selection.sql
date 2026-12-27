begin;

-- =====================================================
-- PROMPT DEPLOYMENT MODEL SELECTION
--
-- The Prompt Engineer selects a model when deploying an
-- approved prompt version.
--
-- Provider routing remains an internal server concern.
-- =====================================================

alter table public.ai_prompt_deployments
  add column model text;


update public.ai_prompt_deployments
set model =
  'openai/gpt-oss-120b'
where model is null;


alter table public.ai_prompt_deployments
  alter column model
  set not null;


alter table public.ai_prompt_deployments
  alter column model
  set default
    'openai/gpt-oss-120b';


alter table public.ai_prompt_deployments
  add constraint ai_prompt_deployment_model_check
  check (
    length(
      btrim(model)
    ) > 0
  );


-- =====================================================
-- REPLACE THE TWO-ARGUMENT DEPLOY FUNCTION
-- WITH MODEL-AWARE DEPLOYMENT
-- =====================================================

drop function if exists
  public.deploy_ai_prompt_version(
    uuid,
    uuid
  );


create or replace function public.deploy_ai_prompt_version(
  p_version_id uuid,
  p_deployed_by uuid,
  p_model text
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_template_id uuid;
  v_status text;
  v_deployment
    public.ai_prompt_deployments%rowtype;
  v_now timestamptz :=
    timezone('utc', now());
begin
  if (
    p_model is null
    or length(
      btrim(p_model)
    ) = 0
  ) then
    raise exception
      'AI model is required.';
  end if;


  select
    template_id,
    status
  into
    v_template_id,
    v_status
  from public.ai_prompt_versions
  where id = p_version_id
  for update;


  if not found then
    raise exception
      'Prompt version was not found.';
  end if;


  if v_status <> 'approved' then
    raise exception
      'Only approved prompt versions can be deployed.';
  end if;


  /*
   * Serialize deployments for this template.
   */
  perform 1
  from public.ai_prompt_templates
  where id = v_template_id
  for update;


  /*
   * Same prompt version + same model is already
   * the effective deployment. Do not duplicate it.
   */
  select *
  into v_deployment
  from public.ai_prompt_deployments
  where template_id =
      v_template_id
    and version_id =
      p_version_id
    and model =
      p_model
    and deactivated_at is null
  order by deployed_at desc
  limit 1;


  if found then
    return jsonb_build_object(
      'id',
        v_deployment.id,

      'templateId',
        v_deployment.template_id,

      'versionId',
        v_deployment.version_id,

      'model',
        v_deployment.model,

      'deployedAt',
        v_deployment.deployed_at,

      'deactivatedAt',
        v_deployment.deactivated_at,

      'unchanged',
        true
    );
  end if;


  /*
   * Switching either the prompt version OR model
   * becomes a new deployment event.
   */
  update public.ai_prompt_deployments
  set deactivated_at =
    v_now
  where template_id =
      v_template_id
    and deactivated_at is null;


  insert into public.ai_prompt_deployments (
    template_id,
    version_id,
    model,
    deployed_by,
    deployed_at
  )
  values (
    v_template_id,
    p_version_id,
    p_model,
    p_deployed_by,
    v_now
  )
  returning *
  into v_deployment;


  return jsonb_build_object(
    'id',
      v_deployment.id,

    'templateId',
      v_deployment.template_id,

    'versionId',
      v_deployment.version_id,

    'model',
      v_deployment.model,

    'deployedAt',
      v_deployment.deployed_at,

    'deactivatedAt',
      v_deployment.deactivated_at,

    'unchanged',
      false
  );
end;
$$;


revoke all
on function public.deploy_ai_prompt_version(
  uuid,
  uuid,
  text
)
from public, anon, authenticated;


grant execute
on function public.deploy_ai_prompt_version(
  uuid,
  uuid,
  text
)
to service_role;


commit;
