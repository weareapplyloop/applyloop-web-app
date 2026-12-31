import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const DEFAULT_MAX_PROFILES = 3;
const DEFAULT_MAX_TABS = 8;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase } = await requirePortalProfile(req);
    const { data } = await supabase
      .from('platform_settings')
      .select('max_concurrent_workshop_profiles')
      .eq('id', 'default')
      .maybeSingle();

    const maxConcurrentProfiles = Math.min(
      10,
      Math.max(1, Number(data?.max_concurrent_workshop_profiles || DEFAULT_MAX_PROFILES))
    );

    return res.status(200).json({
      maxConcurrentProfiles,
      maxOpenTabs: Math.max(DEFAULT_MAX_TABS, maxConcurrentProfiles * 3),
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load workshop settings.' : error.message,
    });
  }
}
