// This script never loads the app's credentials or connects to a hosted project.
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const key = process.env.LOCAL_SUPABASE_SECRET_KEY;
if (!key || process.env.NODE_ENV === 'production') {
  throw new Error('Run in development with LOCAL_SUPABASE_SECRET_KEY from local Supabase.');
}
const port = Number(process.env.LOCAL_SUPABASE_PORT || 54321);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local port');
const db = createClient('http://127.0.0.1:' + port, key, {
  auth: { autoRefreshToken:false, persistSession:false },
  global: { fetch: (url, options) => fetch(url, { ...options, redirect:'error' }) },
});
const password = 'Local!' + randomBytes(15).toString('hex') + '1';
const roles = ['owner','admin','operations','chief_applicant','applicant','chief_auditor','team_auditor','user_client'];
const ids = {};
const { count } = await db.from('profiles').select('id', { count:'exact', head:true }).throwOnError();
if (count !== 0) throw new Error('Use a fresh local project. Existing profiles were found.');
for (const role of roles) {
  const email = role + '@example.test';
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm:true });
  if (error) throw error;
  ids[role] = data.user.id;
  await db.from('profiles').upsert({ id:data.user.id, email, full_name:'Local ' + role.replaceAll('_',' '),
    role, account_status:'active' }).throwOnError();
}
const { data: applicant } = await db.from('applicants')
  .insert({ user_id:ids.applicant, availability:'available', active_tasks:5 }).select('id').single().throwOnError();
await db.from('chief_applicant_assignments').insert({
  chief_user_id:ids.chief_applicant, applicant_id:applicant.id, assigned_by:ids.admin, is_active:true,
}).throwOnError();
const { data: client } = await db.from('clients')
  .insert({ user_id:ids.user_client, plan:'standard', status:'active', application_limit:150 })
  .select('id').single().throwOnError();
await db.rpc('assign_available_applicant', { p_client:client.id, p_actor:ids.admin }).throwOnError();
console.log('Local accounts only', roles.map(role => role + '@example.test').join(', '));
console.log('Generated local test password', password);
