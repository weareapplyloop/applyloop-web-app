import { basename } from 'node:path';
import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

function displayFilename(path) {
  if (!path) return '';
  return basename(path).replace(/^\d+-/, '');
}

/**
 * Universal read endpoint: lists client Original & Tailored Resumes (links + uploaded files)
 * accessible to ALL active roles (Owner, Admin, Operations, Chief Applicant, Team Auditor,
 * Chief Auditor, Applicant, Linker, Prompt Engineer, and Client for their own record).
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    let query = supabase
      .from('clients')
      .select(
        'id, user_id, status, resume_path, tailored_resume_path, tailored_resume_url, tailored_resume_text, tailored_resume_json, tailored_resume_updated_at, main_folder_url, resume_folder_url, tracking_sheet_url'
      )
      .order('updated_at', { ascending: false })
      .limit(150);

    // Scope clients to their own record; Applicants to assigned clients; all oversight/staff roles see all clients
    if (profile.role === 'user_client') {
      query = query.eq('user_id', profile.id);
    } else if (profile.role === 'applicant') {
      const { data: applicant } = await supabase
        .from('applicants')
        .select('id')
        .eq('user_id', profile.id)
        .maybeSingle();
      if (!applicant) {
        return res.status(200).json({ clients: [] });
      }
      const { data: assignments } = await supabase
        .from('client_applicant_assignments')
        .select('client_id')
        .eq('applicant_id', applicant.id);
      const clientIds = (assignments || []).map((a) => a.client_id).filter(Boolean);
      if (clientIds.length === 0) {
        return res.status(200).json({ clients: [] });
      }
      query = query.in('id', clientIds);
    }

    const { data: clients, error } = await query;
    if (error) {
      throw new PortalApiError(500, 'Unable to load client resumes.');
    }

    const userIds = [...new Set((clients || []).map((c) => c.user_id).filter(Boolean))];
    const { data: profiles } =
      userIds.length > 0
        ? await supabase
            .from('profiles')
            .select('id, full_name, email, phone')
            .in('id', userIds)
        : { data: [] };

    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

    const items = await Promise.all(
      (clients || []).map(async (c) => {
        const p = profileMap.get(c.user_id);
        let originalUrl = '';
        let tailoredFileUrl = '';

        if (c.resume_path) {
          const { data } = await supabase.storage
            .from('client-resumes')
            .createSignedUrl(c.resume_path, 300);
          originalUrl = data?.signedUrl || '';
        }

        if (c.tailored_resume_path) {
          const { data } = await supabase.storage
            .from('client-resumes')
            .createSignedUrl(c.tailored_resume_path, 300);
          tailoredFileUrl = data?.signedUrl || '';
        }

        const externalUrl = String(c.tailored_resume_url || '').trim();
        const hasTailored = Boolean(
          externalUrl || c.tailored_resume_path || c.tailored_resume_text
        );

        return {
          clientId: c.id,
          clientName: p?.full_name || 'Client',
          clientEmail: p?.email || '',
          clientPhone: p?.phone || '',
          status: c.status || 'active',
          originalResume: {
            hasResume: Boolean(c.resume_path),
            filename: displayFilename(c.resume_path),
            url: originalUrl,
          },
          tailoredResume: {
            hasResume: hasTailored,
            externalUrl,
            filename: displayFilename(c.tailored_resume_path),
            fileUrl: tailoredFileUrl,
            openUrl: externalUrl || tailoredFileUrl,
            hasTemplatePreview: Boolean(c.tailored_resume_json || c.tailored_resume_text),
            templateData: c.tailored_resume_json || null,
            resumeText: c.tailored_resume_text || '',
            updatedAt: c.tailored_resume_updated_at || null,
          },
          resumeFolderUrl: c.resume_folder_url || '',
        };
      })
    );

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json({ clients: items });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load client resumes.' : error.message,
    });
  }
}
