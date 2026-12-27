create function public.get_applicant_interview_counts()
returns table (
  created_by uuid,
  interviews bigint
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select
    application.created_by,
    count(*)::bigint as interviews
  from public.applications as application
  join public.applicants as applicant
    on applicant.user_id = application.created_by
  join public.profiles as profile
    on profile.id = applicant.user_id
  where
    applicant.availability = 'available'
    and profile.account_status = 'active'
    and application.status = 'Interview Scheduled'
  group by
    application.created_by;
$function$;

revoke all on function
  public.get_applicant_interview_counts()
from public, anon, authenticated;

grant execute on function
  public.get_applicant_interview_counts()
to service_role;
