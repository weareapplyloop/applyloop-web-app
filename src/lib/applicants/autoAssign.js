import { assignmentFields } from '../supabase/fields.js';
export async function autoAssign(supabase, clientId, actorId) {
  const { data, error } = await supabase.rpc('assign_available_applicant', {
    p_client: clientId, p_actor: actorId,
  });
  if (error) console.error('Auto-assignment failed', clientId, error.code);
  return {
    name: data || '',
    warning: error ? 'Assignment failed. Assign this client manually.'
      : data ? '' : 'No active applicant is available. This client needs assignment.',
  };
}

export function listAssignments(supabase, applicantId) {
  const query = supabase.from('client_applicant_assignments')
    .select(assignmentFields).order('created_at').order('id');
  return applicantId ? query.eq('applicant_id', applicantId) : query;
}
