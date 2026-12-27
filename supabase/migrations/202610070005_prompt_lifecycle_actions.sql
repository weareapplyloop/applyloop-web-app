-- =====================================================
-- PROMPT LIFECYCLE ACTIONS
--
-- Adds an atomic deployment operation for approved
-- Prompt Engineer prompt versions.
-- =====================================================

create or replace function public.deploy_ai_prompt_version(
  p_version_id uuid,
  p_deployed_by uuid
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_template_id uuid;
  v_status text;
  v_deployment public.ai_prompt_deployments%rowtype;
  v_now timestamptz :=
    timezone('utc', now());
begin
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
   * If this exact version is already active,
   * return it instead of creating duplicate history.
   */
  select *
  into v_deployment
  from public.ai_prompt_deployments
  where template_id = v_template_id
    and version_id = p_version_id
    and deactivated_at is null
  order by deployed_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'id', v_deployment.id,
      'templateId', v_deployment.template_id,
      'versionId', v_deployment.version_id,
      'deployedAt', v_deployment.deployed_at,
      'deactivatedAt', v_deployment.deactivated_at,
      'unchanged', true
    );
  end if;

  /*
   * Deactivate the previous active deployment.
   *
   * This update and the insert below happen inside
   * one PostgreSQL function call, so a failed insert
   * rolls the deactivation back automatically.
   */
  update public.ai_prompt_deployments
  set deactivated_at = v_now
  where template_id = v_template_id
    and deactivated_at is null;

  insert into public.ai_prompt_deployments (
    template_id,
    version_id,
    deployed_by,
    deployed_at
  )
  values (
    v_template_id,
    p_version_id,
    p_deployed_by,
    v_now
  )
  returning *
  into v_deployment;

  return jsonb_build_object(
    'id', v_deployment.id,
    'templateId', v_deployment.template_id,
    'versionId', v_deployment.version_id,
    'deployedAt', v_deployment.deployed_at,
    'deactivatedAt', v_deployment.deactivated_at,
    'unchanged', false
  );
end;
$$;

revoke all
on function public.deploy_ai_prompt_version(
  uuid,
  uuid
)
from public, anon, authenticated;

grant execute
on function public.deploy_ai_prompt_version(
  uuid,
  uuid
)
to service_role;
