begin;

-- Employer outcomes are independent of staff review and client sign-off.
alter table public.applications
  add column staff_review_status text not null default 'pending'
    check (staff_review_status in ('pending','approved','changes_requested')),
  add column staff_reviewed_at timestamptz,
  add column client_review_requested_at timestamptz,
  add column artifact_sync_token uuid,
  add column artifact_sync_until timestamptz,
  add column triage_decision jsonb;

create index applications_client_history_idx on public.applications(client_id, applied_at desc, id desc);
create index applications_pending_review_idx on public.applications(client_id,client_review_requested_at)
  where client_approval_status='pending';

create function public.review_submission(p_id uuid,p_actor uuid,p_action text,p_notes text)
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
      update applications set client_approval_status='pending',client_review_requested_at=now(),
        client_approved_at=null, updated_at=now() where id=p_id returning * into a;
      title := 'Client review requested';
      audience := 'client';
      note := 'Please review the submitted application and confirm or request changes.';
    elsif p_action in ('approve','request_revision','add_feedback') then
      if p_action<>'approve' and note='' then raise exception 'Review notes are required.' using errcode='22023'; end if;
      if p_action <> 'add_feedback' then
        update applications set staff_review_status=case when p_action='approve' then 'approved' else 'changes_requested' end,
          staff_reviewed_at=now(),updated_at=now(),
          client_approval_status=case when p_action='request_revision' and client_approval_status='pending'
            then 'not_required' else client_approval_status end where id=p_id returning * into a;
      end if;
      title := case p_action when 'approve' then 'Staff review approved'
        when 'request_revision' then 'Staff revision requested' else 'Staff feedback' end;
    else raise exception 'Unknown review action.' using errcode='22023'; end if;
  else raise insufficient_privilege; end if;
  insert into application_messages(application_id,sender_user_id,subject,message,visibility)
    values(p_id,p_actor,title,coalesce(nullif(note,''),title),audience);
  return jsonb_build_object('status',a.client_approval_status,'approvedAt',a.client_approved_at,
    'staffReview',a.staff_review_status,'message',title);
end $$;

-- The existing assignment trigger creates the target for the current subscription period.
create function public.assign_available_applicant(p_client uuid,p_actor uuid)
returns text language plpgsql set search_path = public,pg_temp as $$
declare picked record;
begin
  perform pg_advisory_xact_lock(hashtext('applyloop:auto_assignment'));
  if exists(select from client_applicant_assignments where client_id=p_client) then
    raise exception 'Client already assigned.';
  end if;
  select a.id,p.full_name into picked from applicants a join profiles p on p.id=a.user_id
    where a.availability='available' and p.account_status='active' and p.role='applicant'
    order by (select count(*) from client_applicant_assignments ca where ca.applicant_id=a.id),a.id
    limit 1 for update of a;
  if not found then return null; end if;
  insert into client_applicant_assignments(client_id,applicant_id,assigned_by) values(p_client,picked.id,p_actor);
  if not exists(select from client_applicant_targets t join client_subscriptions s on s.id=t.subscription_id
    where t.client_id=p_client and t.applicant_id=picked.id and t.period_start=s.current_period_start) then
    raise exception 'No current subscription target.';
  end if;
  return picked.full_name;
end $$;

create function public.reply_to_support(p_ticket uuid,p_actor uuid,p_body text,p_status text)
returns client_support_messages language plpgsql set search_path = public,pg_temp as $$
declare result client_support_messages%rowtype;
begin
  insert into client_support_messages(ticket_id,sender_user_id,message)
    values(p_ticket,p_actor,btrim(p_body)) returning * into result;
  update client_support_tickets set status=p_status,updated_at=now(),
    resolved_at=case when p_status in ('resolved','closed') then now() end where id=p_ticket;
  return result;
end $$;

-- Record every new audit, including automatic samples. Keep historical rows immutable.
create function public.record_audit_creation() returns trigger language plpgsql set search_path = public,pg_temp as $$
begin
  insert into application_audit_events(audit_id,application_id,actor_user_id,action,previous_status,new_status,reason,notes)
    values(new.id,new.application_id,coalesce(new.assigned_by,new.auditor_user_id),'created','none',new.status,
      coalesce(nullif(left(new.auto_triage_reason,5000),''),'Audit created: '||new.source),new.auto_triage_reason);
  return new;
end $$;
create trigger log_audit_creation after insert on public.application_audits
  for each row execute function public.record_audit_creation();

create function public.act_on_audit(p_id uuid,p_actor uuid,p_action text,p_notes text,p_assignee uuid)
returns jsonb language plpgsql set search_path = public,pg_temp as $$
declare
  a application_audits%rowtype;
  actor_role text;
  note text := btrim(coalesce(p_notes,''));
  prior text;
  event_name text;
  pending boolean := false;
begin
  select role into actor_role from profiles where id=p_actor and account_status='active';
  select * into strict a from application_audits where id=p_id for update;
  if actor_role is null or actor_role not in ('team_auditor','chief_auditor','admin','owner')
    or (actor_role='team_auditor' and (a.auditor_user_id<>p_actor or p_action='assign')) then
    raise insufficient_privilege;
  end if;
  prior:=a.status;
  if prior='passed' or (prior='escalated' and actor_role='team_auditor') then
    raise exception 'This review cannot be changed.' using errcode='22023';
  end if;
  if p_action='assign' then
    if not exists(select from profiles where id=p_assignee and role in ('team_auditor','chief_auditor') and account_status='active') then
      raise exception 'Select an active auditor.' using errcode='22023';
    end if;
    event_name:='assigned';
    note:=coalesce(nullif(note,''),'Assigned to '||p_assignee);
    update application_audits set assigned_by=p_actor,auditor_user_id=p_assignee where id=p_id returning * into a;
  else
    event_name:=case p_action when 'raise_query' then 'query_raised' when 'request_correction' then 'correction_requested'
      when 'escalate' then 'escalated' end;
    if note='' or event_name is null or (p_action='escalate' and prior='escalated') then
      raise exception 'Check the review action and provide notes.' using errcode='22023';
    end if;
    if p_action='escalate' then
      pending:=actor_role='team_auditor' and coalesce((select require_chief_approval_for_escalation from audit_rules where id='default'),true);
      insert into chief_applicant_escalations(chief_user_id,client_id,title,description,severity,status)
        select p_actor,client_id,case when pending then '[Audit Escalation — Awaiting Chief Auditor] ' else '[Audit Escalation] ' end || company,
          note,'high',case when pending then 'open' else 'escalated_to_owner' end from applications where id=a.application_id;
    end if;
    update application_audits set
      status=case p_action when 'raise_query' then 'in_review' when 'request_correction' then 'revision_requested' else 'escalated' end,
      audit_notes=note,started_at=coalesce(started_at,now()),
      query_message=case when p_action='raise_query' then note else query_message end,
      correction_notes=case when p_action='request_correction' then note else correction_notes end,
      escalation_reason=case when p_action='escalate' then (case when pending then '[Pending Chief Auditor Approval] ' else '' end)||note else escalation_reason end
      where id=p_id returning * into a;
    insert into application_messages(application_id,sender_user_id,subject,message,visibility)
      values(a.application_id,p_actor,'Audit '||replace(event_name,'_',' '),note,'internal');
  end if;
  insert into application_audit_events(audit_id,application_id,actor_user_id,action,previous_status,new_status,reason,notes,metadata)
    values(p_id,a.application_id,p_actor,event_name,prior,a.status,note,note,jsonb_build_object('assignee',a.auditor_user_id));
  return jsonb_build_object('audit',a,'message',case when pending then 'Sent to the Chief Auditor for approval.'
    else 'Audit '||replace(event_name,'_',' ')||'.' end);
end $$;

-- Only server API handlers call these functions after verifying role and scope.
revoke execute on function review_submission, assign_available_applicant, reply_to_support, act_on_audit, record_audit_creation from public,anon,authenticated;
grant execute on function review_submission, assign_available_applicant, reply_to_support, act_on_audit to service_role;
commit;
