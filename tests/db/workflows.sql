-- Runs inside a disposable, fully migrated database, under the API's normal database role.
begin;
insert into auth.users(id,email) select gen_random_uuid(), label||'@example.test' from
  unnest(array['applicant','user_client','team_auditor','admin','chief_applicant','chief_auditor','owner']) as label;
insert into profiles(id,email,full_name,role) select id,email,split_part(email,'@',1),split_part(email,'@',1)::app_role from auth.users;
insert into clients(user_id,plan,application_limit,status) select id,'standard',150,'active' from profiles where role='user_client';
insert into applicants(user_id,active_tasks,availability) select id,5,'available' from profiles where role='applicant';

insert into auth.users(id,email) values(gen_random_uuid(),'second@example.test');
insert into profiles(id,email,full_name,role) select id,email,'Second applicant','applicant' from auth.users where email='second@example.test';

alter table application_audit_events add constraint reject_test check(reason <> 'rollback test') not valid;
set local role service_role;
do $$
declare
  owner_id uuid := (select id from profiles where role='owner');
  actor uuid := (select id from profiles where email='applicant@example.test');
  recipient uuid := (select id from profiles where email='second@example.test');
  recipient_id uuid;
  customer uuid := (select id from profiles where role='user_client');
  chief uuid := (select id from profiles where role='chief_applicant');
  admin_id uuid := (select id from profiles where role='admin');
  reviewer uuid := (select id from profiles where role='team_auditor');
  lead uuid := (select id from profiles where role='chief_auditor');
  aid uuid := (select id from applicants);
  cid uuid := (select id from clients);
  draft uuid; app uuid; audit uuid; ticket uuid; request_id uuid;
  params jsonb; result jsonb; approved jsonb; before_count int;
begin
  assert assign_available_applicant(cid,admin_id)='applicant';
  assert (select application_target=150 from client_applicant_targets where client_id=cid);
  insert into application_drafts(applicant_id,client_id,company,position,location,cover_letter_text,job_url)
    values(aid,cid,'Old company','Developer','Detroit','Old letter','https://example.test/job') returning id into draft;
  update application_drafts set company='Example' where id=draft;
  assert (select cover_letter_text is null from application_drafts where id=draft);
  update application_drafts set tailored_resume_text='Test resume',cover_letter_text='Draft letter' where id=draft;
  update application_drafts set resume_reviewed_at=now() where id=draft;
  params:=jsonb_build_object('p_applicant_id',aid,'p_client_id',cid,'p_created_by',actor,
    'p_company','Example','p_position','Developer','p_location','Detroit','p_status','Submitted',
    'p_link_source','Applicant','p_role','Developer','p_preferences','[]'::jsonb,'p_job_url','https://example.test/job',
    'p_resume_name','test.pdf','p_job_details','[]'::jsonb,'p_qualities','[]'::jsonb,'p_other_details','[]'::jsonb,
    'p_tailored_resume_text','Test resume','p_reviewed_at',now(),'p_reviewed_url','https://example.test/job');
  begin
    perform record_submission(params||'{"p_company":"Old company"}'::jsonb,draft,'Remote');
    raise exception 'Accepted stale job';
  exception when invalid_parameter_value then null; end;
  app:=(record_submission(params,draft,'Remote')->>'id')::uuid;
  assert (select client_approval_status='not_required' and cover_letter_text='Draft letter' and status='Submitted' from applications where id=app);
  assert (select status='applied' and application_id=app from application_drafts where id=draft);
  begin
    perform record_submission(params,draft,'Remote');
    raise exception 'Draft replay succeeded';
  exception when invalid_parameter_value then null; end;
  assert (select applications_completed=1 from clients where id=cid);
  update applications set status='Interview Scheduled' where id=app;
  perform review_submission(app,chief,'request_revision','Fix the title');
  perform review_submission(app,chief,'approve','Title fixed');
  perform review_submission(app,chief,'request_client','');
  assert jsonb_array_length(client_history_page(cid,'All','',0,10)->'summary'->'pending')=1;
  perform review_submission(app,customer,'client_changes','Correct spelling',1);
  begin
    perform review_submission(app,chief,'request_client','');
    raise exception 'Request sent before resolution';
  exception when invalid_parameter_value then null; end;
  perform review_submission(app,chief,'approve','Corrected spelling');
  assert exists(select from application_messages where message='Corrected spelling' and visibility='client');
  perform review_submission(app,chief,'request_client','');
  begin
    perform review_submission(app,customer,'approve_client','',1);
    raise exception 'Stale approval accepted';
  exception when invalid_parameter_value then null; end;
  approved:=review_submission(app,customer,'approve_client','',2);
  assert approved=review_submission(app,customer,'approve_client','',2);
  assert (select count(*)=1 from application_messages where subject='Client approved');
  assert (select status='Interview Scheduled' and client_approval_status='approved' from applications where id=app);
  assert (select count(*)>=2 from application_milestones where application_id=app);
  perform review_submission(app,chief,'request_revision','Check again');
  perform review_submission(app,chief,'approve','Reviewed again');
  perform review_submission(app,chief,'request_client','');
  assert (select review_round=3 and client_approved_at is null from applications where id=app);
  insert into client_support_tickets(client_id,created_by,subject) values(cid,customer,'Test ticket') returning id into ticket;
  perform reply_to_support(ticket,admin_id,'Reply','resolved');
  assert (select status='resolved' from client_support_tickets where id=ticket);
  assert (select message='Reply' from client_support_messages where ticket_id=ticket);

  result:=save_triage(app,'evidence-1','{"shouldEnqueue":false}',actor);
  assert result=save_triage(app,'evidence-1','{"shouldEnqueue":true}',actor);
  assert not exists(select from application_audits);
  perform save_triage(app,'evidence-2','{"shouldEnqueue":true,"priority":"high","source":"quality_query","flags":[]}',actor);
  select id into strict audit from application_audits;
  perform act_on_audit(audit,lead,'assign','Routing',reviewer);
  perform act_on_audit(audit,reviewer,'raise_query','Please check title',null);
  perform act_on_audit(audit,reviewer,'request_correction','Correct title',null);
  perform act_on_audit(audit,reviewer,'escalate','Requires attention',null);
  assert (select count(*)=5 from application_audit_events where audit_id=audit);
  assert (select count(*)=1 from chief_applicant_escalations);
  perform act_on_audit(audit,lead,'raise_query','Verify changes',null);
  perform pass_application_audit(audit,lead,95::smallint,'Reviewed');
  assert (select count(*)=7 from application_audit_events where audit_id=audit);
  begin
    perform act_on_audit(audit,lead,'request_correction','Late change',null);
    raise exception 'Reopened a passed audit';
  exception when invalid_parameter_value then null; end;

  perform save_triage(app,'new','{"shouldEnqueue":true,"priority":"medium","source":"quality_query","flags":[]}',actor);
  perform save_triage(app,'new','{"shouldEnqueue":true}',actor);
  perform save_triage(app,'duplicate','{"shouldEnqueue":true,"priority":"high","flags":["DUPLICATE_SNAPSHOT"]}',actor);
  assert (select count(*)=2 from application_audits where application_id=app);
  assert (select status='passed' from application_audits where id=audit);
  assert (select priority='high' and evidence_version='duplicate' from application_audits where application_id=app and status='pending');
  assert (audit_page(lead,'open','all',false,'',0,10)->'stats'->>'totalPending')::int=0;
  insert into client_job_requests(client_id,submitted_by,job_url) values(cid,customer,'https://example.test/job2') returning id into request_id;
  app:=(record_submission(params||jsonb_build_object('p_job_request_id',request_id),null,'Hybrid')->>'id')::uuid;
  assert (select job_request_id=request_id from applications where id=app);
  assert not has_function_privilege('authenticated','create_manual_audit(uuid,uuid,uuid,text)','execute');
  audit := (create_manual_audit(reviewer,null,null,'medium')).id;
  assert (select application_id=app and auditor_user_id=reviewer and source='random_audit' from application_audits where id=audit);
  assert (select count(*)=1 from application_audit_events where audit_id=audit and action='created');
  begin
    perform create_manual_audit(admin_id,app,reviewer,'low');
    raise exception 'Duplicate audit';
  exception when unique_violation then null; end;
  -- Force event insert failure after the status update.
  begin
    perform act_on_audit(audit,reviewer,'request_correction','rollback test',null);
    raise exception 'Expected event failure';
  exception when check_violation then null; end;
  assert (select status='pending' from application_audits where id=audit);
  assert not exists(select from application_messages where message='rollback test');
  update applications set company='Needle Company',applied_at=now()-interval '3 days' where id=app;
  update application_audits set priority='high',created_at=now()-interval '3 days' where id=audit;
  with bulk as (
    insert into applications(client_id,company,position,created_by,applied_at)
    select cid,'Company '||n,'Engineer',actor,now() from generate_series(1,1010) n returning id
  ) insert into application_audits(application_id,auditor_user_id,priority) select id,reviewer,'low' from bulk;
  assert (client_history_page(cid,'All','needle',0,10)->'summary'->>'matching')::int=1;
  assert (audit_page(null,'open','all',false,'needle',0,10)->>'total')::int=1;
  assert audit_page(null,'open','all',false,'',0,10)->'rows'->1->>'id'=audit::text;
  assert (audit_page(null,'open','all',false,'',1000,10)->>'total')::int=1012;
  result:=staff_application_page(actor,array[cid],null,'needle',0,8);
  assert result->>'total'='1' and result->'rows'->0->>'id'=app::text;
  assert not (result->'rows'->0 ? 'tailored_resume_text');
  assert staff_application_page(actor,array[cid],null,'',1000,8)->>'total'='1012';
  update applications set applied_at='2026-10-01';
  update applications set applied_at='2026-11-11 04:59:00+00' where company like 'Company %';
  update payroll_rates set applicant_per_application_cents=200 where id='default';
  insert into payroll_payouts(staff_user_id,staff_role,period_start,period_end,total_cents,status)
    values(actor,'applicant','2026-10-01','2026-10-31',15000,'paid');
  select value into strict result from jsonb_array_elements(staff_ledger('2026-11-10','2026-11-10','America/Detroit')->'staffEarnings')
    where value->>'userId'=actor::text;
  assert result->>'completedUnits'='1010' and result->>'netDueCents'='202000';
  perform record_staff_payment(owner_id,actor,'2026-11-10','2026-11-10','America/Detroit',202000,'Unit test');
  begin
    perform record_staff_payment(owner_id,actor,'2026-11-10','2026-11-10','America/Detroit',202000,'Duplicate');
    raise exception 'Duplicate paid';
  exception when invalid_parameter_value then null; end;
  assert staff_ledger('2026-11-10','2026-11-10','America/Detroit')->>'totalPaidCents'='202000';
  insert into payroll_payouts(staff_user_id,staff_role,period_start,period_end,total_cents,status)
    select actor,'applicant','2026-09-01','2026-09-30',1,'paid' from generate_series(1,205);
  assert staff_ledger('2026-09-01','2026-09-30','America/Detroit')->>'totalPaidCents'='205';
  assert exists(select from jsonb_array_elements(staff_ledger('2026-09-15','2026-09-30','America/Detroit')->'staffEarnings')
    where value->>'userId'=actor::text and value->>'overlap'='true' and value->>'netDueCents' is null);
  assert exists(select from jsonb_array_elements(staff_ledger('2026-09-01','2026-09-30','America/Detroit')->'staffEarnings')
    where value->>'userId'=chief::text and value->>'completedUnits'='1');
  assert exists(select from jsonb_array_elements(staff_ledger('2026-09-01','2026-09-29','America/Detroit')->'staffEarnings')
    where value->>'userId'=chief::text and value->>'completedUnits'='0');
  update payroll_rates set applicant_per_application_cents=0 where id='default';
  assert exists(select from jsonb_array_elements(staff_ledger(null,null,'America/Detroit')->'staffEarnings')
    where value->>'userId'=actor::text and value->>'rateCents'='0');
  begin
    perform handoff_submission(app,admin_id,customer);
    raise exception 'Invalid handoff';
  exception when invalid_parameter_value then null; end;
  insert into applicants(user_id,active_tasks,availability) values(recipient,5,'available') returning id into recipient_id;
  begin
    perform handoff_submission(app,admin_id,recipient);
    raise exception 'Handoff without client assignment';
  exception when invalid_parameter_value then null; end;
  insert into client_applicant_assignments(client_id,applicant_id,assigned_by) values(cid,recipient_id,admin_id);
  perform handoff_submission(app,admin_id,recipient);
  assert (select created_by=actor and current_applicant_user_id=recipient from applications where id=app);
  assert staff_application_page(actor,array[cid],null,'needle',0,8)->>'total'='0';
  assert staff_application_page(recipient,array[cid],null,'needle',0,8)->>'total'='1';
end $$;
rollback;
