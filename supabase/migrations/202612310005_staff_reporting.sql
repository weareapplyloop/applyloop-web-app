begin;
create function public.staff_application_page(p_actor uuid,p_clients uuid[],p_applicant uuid,
  p_search text,p_offset int,p_count int)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  with matches as (
    select a.id,a.applied_at,cp.full_name as client_name
    from applications a join clients c on c.id=a.client_id join profiles cp on cp.id=c.user_id
      join profiles actor on actor.id=p_actor and actor.account_status='active'
    where (p_clients is null or a.client_id=any(p_clients))
      and (p_applicant is null or exists(select from applicants ap where ap.id=p_applicant and ap.user_id=a.current_applicant_user_id))
      and (actor.role in ('admin','operations','owner')
        or (actor.role='applicant' and a.current_applicant_user_id=p_actor and exists(
          select from client_applicant_assignments ca join applicants ap on ap.id=ca.applicant_id
          where ca.client_id=a.client_id and ap.user_id=p_actor))
        or (actor.role='chief_applicant' and (a.current_applicant_user_id=p_actor or exists(
          select from chief_applicant_assignments ca join applicants ap on ap.id=ca.applicant_id
          where ca.chief_user_id=p_actor and ca.is_active and ap.user_id=a.current_applicant_user_id))))
      and (p_search='' or strpos(lower(concat_ws(' ','#'||left(a.id::text,8),a.company,a.position,a.status,
        a.location,a.job_type,cp.full_name)),lower(p_search))>0)
  ), page as (
    select * from matches order by applied_at desc,id limit least(p_count,100) offset p_offset
  ), details as (
    select a.id,a.client_id,a.company,a.position,a.location,a.job_type,a.status,a.applied_at,
      a.resume_name,a.sync_status,a.ats_score,a.recruiter_score,a.hiring_manager_score,
      (a.proof_snapshot_path is not null or a.drive_snapshot_url is not null) as has_proof,
      (a.tailored_resume_pdf_path is not null or nullif(a.tailored_resume_text,'') is not null
        or a.resume_path is not null) as has_resume,page.client_name
    from page join applications a using(id)
  )
  select jsonb_build_object('total',(select count(*) from matches),
    'rows',coalesce((select jsonb_agg(details order by applied_at desc,id) from details),'[]'::jsonb))
$$;

-- Date inputs refer to whole business days, including on daylight-saving transitions.
create function public.staff_ledger(p_from date,p_to date,p_zone text)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  with bounds as (
    select coalesce(p_from::timestamp at time zone p_zone,'-infinity'::timestamptz) as lo,
      coalesce((p_to+1)::timestamp at time zone p_zone,'infinity'::timestamptz) as hi
  ), units as (
    select created_by as uid,'applicant' as kind,count(*) as n from applications,bounds
      where applied_at>=lo and applied_at<hi group by created_by
    union all
    select submitted_by,'linker',count(*) from client_job_requests,bounds
      where request_source='linker' and created_at>=lo and created_at<hi group by submitted_by
    union all
    select auditor_user_id,'auditor',count(*) from application_audits,bounds
      where status='passed' and completed_at>=lo and completed_at<hi group by auditor_user_id
  ), relevant as (
    select * from payroll_payouts where (p_from is null or period_end>=p_from)
      and (p_to is null or period_start<=p_to)
  ), paid as (
    select staff_user_id,
      sum(total_cents) filter(where (p_from is null or period_start>=p_from) and (p_to is null or period_end<=p_to)) as amount,
      bool_or(coalesce(period_start<p_from,false) or coalesce(period_end>p_to,false)) as partial
    from relevant where status='paid' group by staff_user_id
  ), base as (
    select p.id,p.full_name,p.email,p.role,coalesce(paid.amount,0) as paid,
      coalesce(paid.partial,false) as partial,
      case when p.role='chief_applicant' then
        case when extract(day from p_from)=1 and p_to=(p_from+interval '1 month'-interval '1 day')::date
          then 1 else 0 end
        else coalesce(u.n,0) end as n,
      case when p.role='applicant' then r.applicant_per_application_cents
        when p.role='linker' then r.linker_per_verified_link_cents
        when p.role='chief_applicant' then r.chief_applicant_monthly_bonus_cents
        else r.auditor_per_audit_cents end as rate
    from profiles p join payroll_rates r on r.id='default'
      left join units u on u.uid=p.id and u.kind=case when p.role in ('team_auditor','chief_auditor') then 'auditor' else p.role::text end
      left join paid on p.id=paid.staff_user_id
    where p.account_status='active' and p.role in ('applicant','linker','team_auditor','chief_auditor','chief_applicant')
  )
  select jsonb_build_object(
    'rates',(select to_jsonb(r) from payroll_rates r where id='default'),
    'staffEarnings',coalesce((select jsonb_agg(jsonb_build_object(
      'userId',id,'name',full_name,'email',email,'role',role,'completedUnits',n,'rateCents',rate,
      'estimatedTotalCents',n*rate,'alreadyPaidCents',paid,'overlap',partial,
      'netDueCents',case when partial then null else greatest(n*rate-paid,0) end
    ) order by full_name,id) from base),'[]'::jsonb),
    'totalPaidCents',coalesce((select sum(amount) from paid),0),
    'payouts',coalesce((select jsonb_agg(relevant order by created_at desc,id) from relevant),'[]'::jsonb))
$$;

-- Serialize a manual ledger entry and recalculate the outstanding amount inside the lock.
create function public.record_staff_payment(p_actor uuid,p_staff uuid,p_from date,p_to date,p_zone text,
  p_expected bigint,p_notes text) returns payroll_payouts language plpgsql set search_path=public,pg_temp as $$
declare entry jsonb; saved payroll_payouts;
begin
  if not exists(select from profiles where id=p_actor and role='owner' and account_status='active') then
    raise insufficient_privilege;
  end if;
  if p_from is null or p_to is null or p_to<p_from then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtext('applyloop:ledger:'||p_staff));
  select value into entry from jsonb_array_elements(staff_ledger(p_from,p_to,p_zone)->'staffEarnings')
    where value->>'userId'=p_staff::text;
  if entry is null or p_expected is null or p_expected<=0 or p_expected is distinct from (entry->>'netDueCents')::bigint then
    raise exception 'The outstanding balance has changed or overlaps a recorded period. Refresh payroll.' using errcode='22023';
  end if;
  if entry->>'role'='chief_applicant' and (extract(day from p_from)<>1 or
    p_to<>(p_from+interval '1 month'-interval '1 day')::date) then
    raise exception 'Choose one full calendar month for the monthly bonus.' using errcode='22023';
  end if;
  insert into payroll_payouts(staff_user_id,staff_role,period_start,period_end,completed_units,rate_cents,
      total_cents,status,paid_at,notes,created_by)
    values(p_staff,entry->>'role',p_from,p_to,(entry->>'completedUnits')::int,
      (entry->>'rateCents')::int,p_expected,'paid',now(),nullif(btrim(p_notes),''),p_actor) returning * into saved;
  return saved;
end $$;
revoke execute on function staff_application_page,staff_ledger,record_staff_payment from public,anon,authenticated;
grant execute on function staff_application_page,staff_ledger,record_staff_payment to service_role;
commit;
