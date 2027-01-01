// @ts-check
/** @typedef {import('./database').DatabaseRows} DatabaseRows */
/**
 * @template {keyof DatabaseRows} T
 * @param {T} table
 * @param {(keyof DatabaseRows[T])[]} names
 */
function fields(table, names) {
  if (!names.length) throw new Error('Empty projection for ' + table);
  return names.join(', ');
}

export const ticketFields = fields('client_support_tickets',
  ['id','client_id','created_by','subject','category','status','priority','created_at','updated_at']);
export const assignmentFields = fields('client_applicant_assignments', ['id','client_id','applicant_id','created_at']);
export const targetFields = fields('client_applicant_targets', ['client_id','period_start','application_target']);
export const subscriptionFields = fields('client_subscriptions', ['id','client_id','status','current_period_end']);
export const documentFields = fields('applications', ['id','company','position','client_id','created_by','current_applicant_user_id',
  'resume_name','resume_path','cover_letter_name','cover_letter_path','tailored_resume_text','cover_letter_text']);
export const reviewFields = fields('applications', ['id','client_id','current_applicant_user_id','company','position',
  'status','created_at','staff_review_status','client_approval_status']);
