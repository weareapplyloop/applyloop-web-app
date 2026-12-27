import {
  PortalApiError,
  requirePortalProfile,
} from './requirePortalProfile';

/**
 * Authorize access to Prompt Engineer operations.
 *
 * Authentication and account-status checks
 * are handled by requirePortalProfile.
 *
 * Only active Prompt Engineers may manage
 * ApplyLoop's proprietary AI prompts.
 */
export async function requirePromptEngineer(req) {
  const context = await requirePortalProfile(req);

  if (context.profile.role !== 'prompt_engineer') {
    throw new PortalApiError(
      403,
      'You do not have permission to manage AI prompts.'
    );
  }

  return context;
}
