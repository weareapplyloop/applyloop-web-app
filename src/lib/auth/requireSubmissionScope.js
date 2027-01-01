import { getChiefApplicantScope } from './chiefApplicantScope';
import { PortalApiError } from './requirePortalProfile';

// The caller also checks the route-specific role list and client ownership.
export async function requireSubmissionScope(supabase, profile, application) {
  const assignee = application.current_applicant_user_id || application.created_by;
  if (profile.role === 'chief_applicant') {
    const scope = await getChiefApplicantScope(supabase, profile.id);
    if (scope.applicantUserIds.has(assignee)) return;
  } else if (profile.role === 'applicant') {
    if (profile.id === assignee) return;
  } else {
    return;
  }
  throw new PortalApiError(403, 'You do not have access to this submission.');
}
