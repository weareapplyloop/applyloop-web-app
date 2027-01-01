/**
 * Resolves the strict supervision scope for a Chief Applicant:
 * - Supervised applicants from `chief_applicant_assignments`
 * - The Chief Applicant's own `applicants` row (for self-assigned clients)
 * - Clients assigned to any of those applicants (or directly to the chief)
 */
export async function getChiefApplicantScope(supabase, chiefUserId) {
  const [{ data: supervisedRows }, { data: selfApplicant }] = await Promise.all([
    supabase
      .from('chief_applicant_assignments')
      .select('applicant_id')
      .eq('chief_user_id', chiefUserId)
      .eq('is_active', true),
    supabase
      .from('applicants')
      .select('id, user_id')
      .eq('user_id', chiefUserId)
      .maybeSingle(),
  ]);

  const applicantIds = new Set((supervisedRows || []).map((r) => r.applicant_id).filter(Boolean));
  if (selfApplicant?.id) applicantIds.add(selfApplicant.id);

  const applicantIdList = Array.from(applicantIds);
  const [{ data: applicantRows }, { data: clientAssignments }] = await Promise.all([
    applicantIdList.length > 0
      ? supabase.from('applicants').select('id, user_id').in('id', applicantIdList)
      : Promise.resolve({ data: [] }),
    applicantIdList.length > 0
      ? supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id')
          .in('applicant_id', applicantIdList)
      : Promise.resolve({ data: [] }),
  ]);

  const applicantUserIds = new Set([chiefUserId]);
  (applicantRows || []).forEach((a) => {
    if (a.user_id) applicantUserIds.add(a.user_id);
  });

  const clientIds = new Set(
    (clientAssignments || []).map((row) => row.client_id).filter(Boolean)
  );

  return {
    applicantIds,
    applicantIdList,
    applicantUserIds,
    applicantUserIdList: Array.from(applicantUserIds),
    clientIds,
    clientIdList: Array.from(clientIds),
    selfApplicantId: selfApplicant?.id || null,
  };
}
