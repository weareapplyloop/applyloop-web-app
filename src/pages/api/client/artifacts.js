import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requireClient(req);

    const { data: client, error } = await supabase
      .from('clients')
      .select('id, main_folder_url, resume_folder_url, tracking_sheet_url, tailored_resume_url')
      .eq('user_id', profile.id)
      .maybeSingle();

    if (error) {
      throw new ApiError(500, 'Unable to load workspace artifacts.');
    }

    return res.status(200).json({
      artifacts: {
        mainFolderUrl: client?.main_folder_url || '',
        resumeFolderUrl: client?.resume_folder_url || '',
        trackingSheetUrl: client?.tracking_sheet_url || '',
        tailoredResumeUrl: client?.tailored_resume_url || '',
      },
    });
  } catch (error) {
    const statusCode = error instanceof ApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load workspace artifacts.' : error.message,
    });
  }
}
