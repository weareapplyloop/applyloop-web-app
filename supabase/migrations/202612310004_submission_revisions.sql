begin;

alter table applications
  add column reassigned_to uuid references profiles(id),
  add column current_applicant_user_id uuid generated always as (coalesce(reassigned_to,created_by)) stored,
  add column pending_proof_hash text,
  add column review_round int not null default 0;
create index applications_current_applicant on applications(current_applicant_user_id,applied_at desc,id);
alter table application_audits add column evidence_version text;

-- Invalidate job-specific documents even when the update comes from a worker.
create function protect_workshop_revision() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if old.status='applied' and new is distinct from old then
    raise exception 'Submission is already recorded.' using errcode='22023';
  end if;
  if (new.client_id,new.job_request_id,new.company,new.position,new.location,new.job_url,new.job_description)
     is distinct from (old.client_id,old.job_request_id,old.company,old.position,old.location,old.job_url,old.job_description) then
    new.cover_letter_text:=null;
    new.jd_decomposition:=null;
    new.match_summary:=null;
    new.resume_reviewed_at:=null;
  elsif new.tailored_resume_text is distinct from old.tailored_resume_text or
        new.cover_letter_text is distinct from old.cover_letter_text then
    new.resume_reviewed_at:=null;
  end if;
  return new;
end $$;
create trigger protect_workshop_revision before update on application_drafts
 for each row execute function protect_workshop_revision();

create function handoff_submission(p_id uuid,p_actor uuid,p_target uuid) returns void
language plpgsql set search_path=public,pg_temp as $$
declare a applications%rowtype; actor_role text; target_id uuid;
begin
  select * into strict a from applications where id=p_id for update;
  select role into actor_role from profiles where id=p_actor and account_status='active';
  if actor_role is null or actor_role not in ('admin','owner','operations','chief_applicant') then raise insufficient_privilege; end if;
  select ap.id into target_id from applicants ap
    join profiles p on p.id=ap.user_id
    join client_applicant_assignments ca on ca.applicant_id=ap.id and ca.client_id=a.client_id
    where ap.user_id=p_target and p.account_status='active' and p.role='applicant' and ap.availability<>'inactive'
    for update of ca,ap;
  if target_id is null then raise exception 'Assign an active applicant to this client before handing off work.' using errcode='22023'; end if;
  if actor_role='chief_applicant' and (
    not exists(select from chief_applicant_assignments where chief_user_id=p_actor and applicant_id=target_id and is_active)
    or (a.current_applicant_user_id is distinct from p_actor and not exists(
      select from chief_applicant_assignments ca join applicants ap on ca.applicant_id=ap.id
      where ca.chief_user_id=p_actor and ca.is_active and ap.user_id=a.current_applicant_user_id))) then raise insufficient_privilege; end if;
  if a.current_applicant_user_id=p_target then return; end if;
  update applications set reassigned_to=p_target where id=p_id;
  insert into application_messages(application_id,sender_user_id,subject,message,visibility)
    values(p_id,p_actor,'Application reassigned',concat('From ',a.current_applicant_user_id,' to ',p_target),'internal');
end $$;

create or replace function public.record_submission(p_input jsonb,p_draft uuid,p_type text)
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
    if draft.resume_reviewed_at is null or draft.resume_reviewed_at is distinct from (p_input->>'p_reviewed_at')::timestamptz
       or btrim(draft.company) is distinct from p_input->>'p_company'
       or btrim(draft.position) is distinct from p_input->>'p_position'
       or btrim(draft.location) is distinct from p_input->>'p_location'
       or btrim(draft.job_description) is distinct from coalesce(p_input->'p_job_details'->>0,'')
       or btrim(draft.job_url) is distinct from coalesce(p_input->>'p_reviewed_url','')
       or nullif(btrim(draft.tailored_resume_text),'') is null
       or btrim(draft.tailored_resume_text) is distinct from p_input->>'p_tailored_resume_text' then
      raise exception 'This draft changed. Reopen the latest draft and complete final review.' using errcode='22023';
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
  update applications set job_type=p_type,pending_proof_hash=p_input->>'p_proof_hash', cover_letter_text=draft.cover_letter_text,
    sync_status='sync_error',sync_message='Archive pending. Retry in Tracker if interrupted.' where id=recorded_id;
  if p_draft is not null then
    update application_drafts set status='applied',application_id=recorded_id where id=p_draft;
  end if;
  return result;
end $$;

create or replace function public.save_triage(p_id uuid, p_version text, p_result jsonb, p_actor uuid)
returns jsonb language plpgsql set search_path = public,pg_temp as $$
declare
  previous jsonb;
  auditor uuid;
  current_audit uuid;
  result jsonb := p_result || jsonb_build_object('version',p_version,'evaluatedAt',now());
begin
  select triage_decision into strict previous from applications where id=p_id for update;
  if previous->>'version'=p_version then return previous; end if;
  select id into current_audit from application_audits where application_id=p_id and status<>'passed'
    order by created_at desc,id limit 1 for update;
  if current_audit is not null then
    update application_audits set triage_flags=result->'flags',auto_triage_reason=result->>'reason',evidence_version=p_version,
      priority=case when result->>'priority'='high' then 'high'
        when priority='low' and result->>'priority'='medium' then 'medium' else priority end
      where id=current_audit;
  elsif (result->>'shouldEnqueue')::boolean then
    select p.id into auditor from profiles p
      where p.role in ('team_auditor','chief_auditor') and p.account_status='active'
      order by (p.role='chief_auditor'),(select count(*) from application_audits q
        where q.auditor_user_id=p.id and q.status in ('pending','in_review')),p.id limit 1;
    if auditor is null then raise exception 'No auditor available.'; end if;
    insert into application_audits(application_id,auditor_user_id,assigned_by,priority,source,auto_triage_reason,triage_flags,evidence_version)
      values(p_id,auditor,p_actor,result->>'priority',result->>'source',result->>'reason',result->'flags',p_version);
  end if;
  update applications set triage_decision=result where id=p_id;
  return result;
end $$;

create or replace function public.audit_page(p_actor uuid,p_status text,p_priority text,p_below boolean,p_search text,p_offset int,p_count int)
returns jsonb language sql stable set search_path = public,pg_temp as $$
  with matches as (
    select q.id,q.created_at,case q.priority when 'high' then 0 when 'medium' then 1 else 2 end as rank
    from application_audits q join applications a on a.id=q.application_id
      join clients c on c.id=a.client_id
      left join profiles cp on cp.id=c.user_id
      left join profiles ap on ap.id=a.created_by
      left join profiles aud on aud.id=q.auditor_user_id
    where (p_actor is null or q.auditor_user_id=p_actor)
      and (p_status='all' or q.status=p_status or (p_status='open' and q.status in ('pending','in_review')))
      and (p_priority='all' or q.priority=p_priority)
      and (not p_below or a.ats_score<90)
      and (p_search='' or strpos(lower(concat_ws(' ','AUD-'||left(q.id::text,8),a.company,a.position,
        cp.full_name,ap.full_name,aud.full_name,q.auto_triage_reason)),lower(p_search))>0)
  ), page as (
    select * from matches order by rank,created_at desc,id limit least(p_count,100) offset p_offset
  )
  select jsonb_build_object('total',(select count(*) from matches),
    'rows',coalesce((select jsonb_agg(to_jsonb(q)-'ai_scan_summary' order by page.rank,page.created_at desc,page.id)
      from page join application_audits q using(id)),'[]'::jsonb),
    'stats',jsonb_build_object(
      'totalPending',(select count(*) from application_audits where (p_actor is null or auditor_user_id=p_actor) and status in ('pending','in_review')),
      'highPriority',(select count(*) from application_audits where (p_actor is null or auditor_user_id=p_actor) and status in ('pending','in_review') and priority='high'),
      'belowAts90',(select count(*) from application_audits q join applications a on a.id=q.application_id where (p_actor is null or q.auditor_user_id=p_actor) and q.status in ('pending','in_review') and a.ats_score<90)))
$$;

-- A client decision applies only to the round that was displayed.
drop function public.review_submission(uuid,uuid,text,text);
create or replace function public.review_submission(p_id uuid,p_actor uuid,p_action text,p_notes text,p_round int default null)
returns jsonb language plpgsql set search_path = public,pg_temp as $$
declare
  a applications%rowtype;
  actor_role text;
  note text := btrim(coalesce(p_notes,''));
  title text;
  audience text := 'internal';
begin
  select role into actor_role from profiles where id=p_actor and account_status='active';
  select * into strict a from applications where id=p_id for update;
  if actor_role='user_client' and exists(select from clients where id=a.client_id and user_id=p_actor) then
    if a.review_round is distinct from p_round then
      raise exception 'Review request changed. Refresh before deciding.' using errcode='22023';
    end if;
    if p_action='approve_client' and a.client_approval_status='approved' then
      return jsonb_build_object('status','approved','approvedAt',a.client_approved_at,'staffReview',a.staff_review_status,'message','Client approved');
    end if;
    if a.client_approval_status <> 'pending' or p_action not in ('approve_client','client_changes') then
      raise exception 'No pending approval.' using errcode='22023';
    end if;
    if p_action='client_changes' and note='' then
      raise exception 'Please describe the requested changes.' using errcode='22023';
    end if;
    update applications set
      staff_review_status=case when p_action='client_changes' then 'changes_requested' else staff_review_status end,
      client_approval_status=case when p_action='approve_client' then 'approved' else 'changes_requested' end,
      client_approved_at=case when p_action='approve_client' then now() end, updated_at=now()
      where id=p_id returning * into a;
    title := case when p_action='approve_client' then 'Client approved' else 'Client requested changes' end;
    audience := 'client';
  elsif actor_role in ('chief_applicant','owner','admin','operations') then
    if p_action='request_client' then
      if a.staff_review_status <> 'approved' or a.client_approval_status not in ('not_required','changes_requested') then
        raise exception 'Approve the staff review first and check the current client decision.' using errcode='22023';
      end if;
      update applications set client_approval_status='pending',review_round=review_round+1,client_review_requested_at=now(),
        client_approved_at=null, updated_at=now() where id=p_id returning * into a;
      title := 'Client review requested';
      audience := 'client';
      note := 'Please review the submitted application and confirm or request changes.';
    elsif p_action in ('approve','request_revision','add_feedback') then
      if p_action='approve' and a.staff_review_status='changes_requested' then
        if note='' then raise exception 'Describe how the requested changes were resolved.' using errcode='22023'; end if;
        if a.client_approval_status='changes_requested' then
          audience:='client';
        end if;
      end if;
      if p_action<>'approve' and note='' then raise exception 'Review notes are required.' using errcode='22023'; end if;
      if p_action <> 'add_feedback' then
        update applications set staff_review_status=case when p_action='approve' then 'approved' else 'changes_requested' end,
          staff_reviewed_at=now(),updated_at=now(),
          client_approved_at=case when p_action='request_revision' then null else client_approved_at end,
          client_approval_status=case when p_action='request_revision' and client_approval_status in ('pending','approved')
            then 'not_required' else client_approval_status end where id=p_id returning * into a;
      end if;
      title := case when audience='client' then 'Response to requested changes' else case p_action when 'approve' then 'Staff review approved'
        when 'request_revision' then 'Staff revision requested' else 'Staff feedback' end end;
    else raise exception 'Unknown review action.' using errcode='22023'; end if;
  else raise insufficient_privilege; end if;
  insert into application_messages(application_id,sender_user_id,subject,message,visibility)
    values(p_id,p_actor,title,coalesce(nullif(note,''),title),audience);
  return jsonb_build_object('status',a.client_approval_status,'approvedAt',a.client_approved_at,
    'staffReview',a.staff_review_status,'message',title);
end $$;
revoke execute on function handoff_submission,protect_workshop_revision,review_submission from public,anon,authenticated;
grant execute on function handoff_submission,review_submission to service_role;
commit;
