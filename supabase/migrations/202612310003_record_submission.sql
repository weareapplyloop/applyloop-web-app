begin;
-- Link the workshop draft and the quota-bearing submission in the same transaction.
create function public.record_submission(p_input jsonb,p_draft uuid,p_type text)
returns jsonb language plpgsql set search_path = public,pg_temp as $$
declare
  a uuid := (p_input->>'p_applicant_id')::uuid;
  c uuid := (p_input->>'p_client_id')::uuid;
  actor uuid := (p_input->>'p_created_by')::uuid;
  request_id uuid := (p_input->>'p_job_request_id')::uuid;
  draft application_drafts%rowtype;
  result jsonb;
  recorded_id uuid;
begin
  if p_draft is not null then
    select * into draft from application_drafts where id=p_draft and applicant_id=a and client_id=c
      and job_request_id is not distinct from request_id for update;
    if not found or draft.status not in ('active','ready_to_apply') or draft.application_id is not null then
      raise exception 'This draft changed or was already submitted. Refresh the tracker.' using errcode='22023';
    end if;
  end if;
  if request_id is null then
    select to_jsonb(x) into result from create_applicant_application(a,c,actor,p_input->>'p_company',
      p_input->>'p_position',p_input->>'p_location',p_input->>'p_status',p_input->>'p_link_source',
      p_input->>'p_role',p_input->'p_preferences',p_input->>'p_job_url',p_input->>'p_resume_name',
      p_input->>'p_cover_letter_name',p_input->'p_job_details',p_input->'p_qualities',p_input->'p_other_details',
      p_input->>'p_tailored_resume_text') x;
  else
    select to_jsonb(x) into result from create_client_requested_application(request_id,a,c,actor,p_input->>'p_company',
      p_input->>'p_position',p_input->>'p_location',p_input->>'p_status',p_input->>'p_role',p_input->'p_preferences',
      p_input->>'p_resume_name',p_input->>'p_cover_letter_name',p_input->'p_job_details',p_input->'p_qualities',
      p_input->'p_other_details',p_input->>'p_tailored_resume_text') x;
  end if;
  recorded_id := (result->>'id')::uuid;
  if recorded_id is null then raise exception 'Missing recorded application'; end if;
  update applications set job_type=p_type, cover_letter_text=draft.cover_letter_text,
    sync_status='sync_error',sync_message='Archive pending. Retry in Tracker if interrupted.' where id=recorded_id;
  if p_draft is not null then
    update application_drafts set status='applied',application_id=recorded_id where id=p_draft;
  end if;
  return result;
end $$;
revoke execute on function record_submission from public,anon,authenticated;
grant execute on function record_submission to service_role;
commit;
