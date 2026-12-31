import { createAdminClient } from '../supabase/server';

export class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
  }
}

function getAccessToken(req) {
  const authorization = req.headers.authorization || '';
  const [scheme, token] = authorization.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new ApiError(401, 'Authentication is required.');
  }

  return token;
}

export async function requireRoles(req, allowedRoles, errorMessage) {
  const accessToken = getAccessToken(req);
  const supabase = createAdminClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser(accessToken);

  if (userError || !user) {
    throw new ApiError(401, 'Your session is invalid or has expired.');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, account_status')
    .eq('id', user.id)
    .single();

  if (profileError || !profile) {
    throw new ApiError(403, 'Your profile could not be verified.');
  }

  if (
    !allowedRoles.includes(profile.role) ||
    profile.account_status !== 'active'
  ) {
    throw new ApiError(
      403,
      errorMessage || 'You do not have permission to perform this administrative action.'
    );
  }

  return {
    accessToken,
    profile,
    supabase,
    user,
  };
}

/** Owner-only guard (Payroll, Financial Controls, Platform-wide Settings) */
export async function requireOwner(req) {
  return requireRoles(req, ['owner'], 'Owner access is required.');
}

/** Admin or Owner guard (Revenue intelligence, System settings, Admin management) */
export async function requireAdminOrOwner(req) {
  return requireRoles(req, ['owner', 'admin'], 'Admin or Owner access is required.');
}

/** Operations, Admin, or Owner guard (Operational client/applicant workflows) */
export async function requireAdmin(req) {
  return requireRoles(
    req,
    ['admin', 'owner', 'operations'],
    'You do not have permission to perform this administrative action.'
  );
}
