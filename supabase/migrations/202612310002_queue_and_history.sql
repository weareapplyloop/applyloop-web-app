begin;

-- One decision per version of the evidence. Competing workers serialize here.
create function public.save_triage(p_id uuid, p_version text, p_result jsonb, p_actor uuid)
returns jsonb language plpgsql set search_path = public,pg_temp as $$
declare
  previous jsonb;
  auditor uuid;
  result jsonb := p_result || jsonb_build_object('version',p_version,'evaluatedAt',now());
begin
  select triage_decision into strict previous from applications where id=p_id for update;
  if previous->>'version'=p_version then return previous; end if;
  if (result->>'shouldEnqueue')::boolean and not exists(select from application_audits where application_id=p_id) then
    select p.id into auditor from profiles p
      where p.role in ('team_auditor','chief_auditor') and p.account_status='active'
      order by (p.role='chief_auditor'),(select count(*) from application_audits q
        where q.auditor_user_id=p.id and q.status in ('pending','in_review')),p.id limit 1;
    if auditor is null then raise exception 'No auditor available.'; end if;
    insert into application_audits(application_id,auditor_user_id,assigned_by,priority,source,auto_triage_reason,triage_flags)
      values(p_id,auditor,p_actor,result->>'priority',result->>'source',result->>'reason',result->'flags');
  end if;
  update applications set triage_decision=result where id=p_id;
  return result;
end $$;

-- Lock the application before checking for a competing submission or manual draw.
create function public.create_manual_audit(p_actor uuid,p_application uuid,p_assignee uuid,p_priority text)
returns public.application_audits language plpgsql set search_path = public,pg_temp as $$
declare
  actor_role text;
  target uuid;
  reviewer uuid;
  created application_audits;
begin
  select role into actor_role from profiles where id=p_actor and account_status='active';
  if actor_role is null or actor_role not in ('team_auditor','chief_auditor','admin','operations') then
    raise insufficient_privilege;
  end if;
  if p_application is null then
    select a.id into target from applications a where not exists(
      select from application_audits q where q.application_id=a.id
    ) order by random() limit 1 for update of a skip locked;
  else
    select id into target from applications where id=p_application for update;
  end if;
  if target is null then raise no_data_found; end if;
  if exists(select from application_audits where application_id=target and
      (p_application is null or status <> 'passed')) then
    raise exception 'Application already under review.' using errcode='23505';
  end if;
  if actor_role='team_auditor' then p_assignee:=p_actor; end if;
  select p.id into reviewer from profiles p
    where p.role in ('team_auditor','chief_auditor') and p.account_status='active'
      and (p_assignee is null or p.id=p_assignee)
    order by (p.role='chief_auditor'),(select count(*) from application_audits q
      where q.auditor_user_id=p.id and q.status in ('pending','in_review')),p.id limit 1;
  if reviewer is null then raise invalid_parameter_value; end if;
  insert into application_audits(application_id,auditor_user_id,assigned_by,priority,source)
    values(target,reviewer,p_actor,p_priority,case when p_application is null then 'random_audit' else 'manual' end)
    returning * into created;
  return created;
end $$;
revoke execute on function create_manual_audit from public,anon,authenticated;
grant execute on function create_manual_audit to service_role;

create function public.audit_page(p_actor uuid,p_status text,p_priority text,p_below boolean,p_search text,p_offset int,p_count int)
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
      'totalPending',(select count(*) from application_audits where status in ('pending','in_review')),
      'highPriority',(select count(*) from application_audits where status in ('pending','in_review') and priority='high'),
      'belowAts90',(select count(*) from applications where ats_score<90)))
$$;

create function public.client_history_page(p_client uuid,p_status text,p_search text,p_offset int,p_count int)
returns jsonb language sql stable set search_path = public,pg_temp as $$
  with history as (
    select id,company,position,location,status,role,job_type,link_source,applied_at,job_url,resume_name,cover_letter_name,
      client_approval_status,client_review_requested_at,proof_snapshot_name,
      (proof_snapshot_path is not null or drive_snapshot_url is not null) as has_proof,
      (nullif(tailored_resume_text,'') is not null or tailored_resume_pdf_path is not null or resume_path is not null) as has_resume
    from applications where client_id=p_client
  ), matches as (
    select * from history where (p_status='All' or status=p_status)
      and (p_search='' or strpos(lower(concat_ws(' ','#'||left(id::text,8),company,position,role,status,location,link_source,resume_name,cover_letter_name,job_url)),lower(p_search))>0)
  ), page as (
    select * from matches order by applied_at desc,id limit least(p_count,100) offset p_offset
  )
  select jsonb_build_object('rows',coalesce((select jsonb_agg(page order by applied_at desc,id) from page),'[]'::jsonb),
    'summary',jsonb_build_object(
      'matching',(select count(*) from matches),'persistedApplications',(select count(*) from history),
      'totalApplications',greatest(c.applications_completed,(select count(*) from history)),
      'limit',c.application_limit,'completed',c.applications_completed,
      'counts',(select jsonb_object_agg(status,n) from (select status,count(*) n from history group by status) counts),
      'pending',coalesce((select jsonb_agg(jsonb_build_object('id',id,'company',company,'position',position)
        order by client_review_requested_at,id) from history where client_approval_status='pending'),'[]'::jsonb)))
  from clients c where c.id=p_client
$$;

-- Only public-facing milestones go into the client timeline.
create table public.application_milestones(
 id bigint generated always as identity primary key, application_id uuid not null references applications on delete cascade,
 label text not null, created_at timestamptz not null default now());
create index application_milestones_history on application_milestones(application_id,created_at);
alter table public.application_milestones enable row level security;
revoke all on application_milestones from anon,authenticated;
grant select,insert on application_milestones to service_role;
grant usage on sequence application_milestones_id_seq to service_role;
create function public.capture_milestones() returns trigger language plpgsql security definer set search_path = public,pg_temp as $$
begin
  if tg_op='INSERT' or new.status is distinct from old.status then
    insert into application_milestones(application_id,label) values(new.id,new.status);
  end if;
  if new.tailored_resume_pdf_path is not null and new.tailored_resume_pdf_path is distinct from old.tailored_resume_pdf_path then
    insert into application_milestones(application_id,label) values(new.id,'Resume archived');
  end if;
  if new.proof_snapshot_path is not null and new.proof_uploaded_at is distinct from old.proof_uploaded_at then
    insert into application_milestones(application_id,label) values(new.id,'Submission proof saved');
  end if;
  return new;
end $$;
create trigger log_application_milestones after insert or update on applications
  for each row execute function public.capture_milestones();

create function public.audit_history_gaps() returns bigint language sql stable set search_path = public,pg_temp as $$
  select count(*) from application_audits q
    where not exists(select from application_audit_events e where e.audit_id=q.id and e.action='created')
    or q.status is distinct from (select e.new_status from application_audit_events e
      where e.audit_id=q.id order by e.created_at desc,e.id desc limit 1)
$$;
revoke execute on function save_triage, audit_page, client_history_page, capture_milestones, audit_history_gaps from public,anon,authenticated;
grant execute on function save_triage, audit_page, client_history_page, audit_history_gaps to service_role;
commit;
