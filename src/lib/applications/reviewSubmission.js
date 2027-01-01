import { PortalApiError } from '../auth/requirePortalProfile';

export async function reviewSubmission(supabase, actor, id, action, notes, round = null) {
  const { data, error } = await supabase.rpc('review_submission', {
    p_id: id, p_actor: actor, p_action: action === 'request_changes' ? 'request_revision' : action,
    p_round: round, p_notes: String(notes || '').trim(),
  });
  if (error) {
    const status = { '22023': 400, '23514': 400, '42501': 403, P0002: 404 }[error.code] || 500;
    throw new PortalApiError(status, status === 400 ? error.message : 'Unable to record this review.');
  }
  return data;
}
