import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

async function getSupervisedApplicantUserIds(supabase, chiefUserId) {
  const { data: rows } = await supabase
    .from('chief_applicant_assignments')
    .select('applicant_id')
    .eq('chief_user_id', chiefUserId);

  const applicantIds = (rows || []).map((r) => r.applicant_id).filter(Boolean);
  let query = supabase.from('applicants').select('id, user_id');
  if (applicantIds.length > 0) {
    query = query.in('id', applicantIds);
  }
  const { data: applicants } = await query;
  return {
    applicants: applicants || [],
    userIds: (applicants || []).map((a) => a.user_id).filter(Boolean),
  };
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['chief_applicant', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Chief Applicant access is required.');
    }

    const { applicants, userIds: teamUserIds } = await getSupervisedApplicantUserIds(
      supabase,
      profile.id
    );

    if (req.method === 'GET') {
      let query = supabase
        .from('applications')
        .select(
          'id, client_id, client_user_id, applicant_user_id, company, position, location, status, client_approval_status, job_url, resume_name, cover_letter_name, tailored_resume_text, feedback, created_at, updated_at'
        )
        .order('created_at', { ascending: false })
        .limit(80);

      if (profile.role === 'chief_applicant' && teamUserIds.length > 0) {
        query = query.in('applicant_user_id', teamUserIds);
      }

      const { data: applications, error } = await query;
      if (error) {
        throw new PortalApiError(500, 'Unable to load applications for review.');
      }

      const profileIds = [
        ...new Set(
          (applications || []).flatMap((app) => [app.client_user_id, app.applicant_user_id]).filter(Boolean)
        ),
      ];
      const { data: profiles } =
        profileIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email').in('id', profileIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const items = (applications || []).map((app) => ({
        id: app.id,
        company: app.company,
        position: app.position,
        location: app.location || '',
        status: app.status,
        approvalStatus: app.client_approval_status || 'pending',
        clientName: profileMap.get(app.client_user_id)?.full_name || 'Client',
        applicantName: profileMap.get(app.applicant_user_id)?.full_name || 'Applicant',
        applicantUserId: app.applicant_user_id,
        jobUrl: app.job_url || '',
        resumeName: app.resume_name || 'Tailored Resume',
        coverLetterName: app.cover_letter_name || '',
        tailoredResumeText: app.tailored_resume_text || '',
        feedback: app.feedback || '',
        createdAt: app.created_at,
      }));

      return res.status(200).json({
        applications: items,
        teamMembers: applicants.map((a) => ({
          id: a.id,
          userId: a.user_id,
          name: profileMap.get(a.user_id)?.full_name || 'Applicant',
        })),
        summary: {
          total: items.length,
          submitted: items.filter((i) => i.status === 'Submitted').length,
          interviews: items.filter((i) => i.status === 'Interview Scheduled').length,
          waiting: items.filter((i) => i.status === 'Waiting').length,
        },
      });
    }

    const { applicationId, action, notes = '', targetApplicantUserId = '' } = req.body || {};
    if (!applicationId || !action) {
      throw new PortalApiError(400, 'applicationId and action are required.');
    }

    const { data: app, error: findError } = await supabase
      .from('applications')
      .select('id, status, applicant_user_id')
      .eq('id', applicationId)
      .single();

    if (findError || !app) {
      throw new PortalApiError(404, 'Application not found.');
    }

    if (action === 'approve') {
      await supabase
        .from('applications')
        .update({ status: 'Submitted', updated_at: new Date().toISOString() })
        .eq('id', applicationId);

      if (notes.trim()) {
        await supabase.from('application_messages').insert({
          application_id: applicationId,
          sender_user_id: profile.id,
          sender_role: profile.role,
          visibility: 'internal',
          body: `[Approved by Chief Applicant] ${notes.trim()}`,
        });
      }

      return res.status(200).json({ message: 'Application approved.' });
    }

    if (action === 'request_revision' || action === 'add_feedback') {
      const text = String(notes || '').trim();
      if (!text) {
        throw new PortalApiError(400, 'Please enter review notes or feedback.');
      }

      if (action === 'request_revision') {
        await supabase
          .from('applications')
          .update({
            status: 'Waiting',
            feedback: text,
            updated_at: new Date().toISOString(),
          })
          .eq('id', applicationId);
      }

      await supabase.from('application_messages').insert({
        application_id: applicationId,
        sender_user_id: profile.id,
        sender_role: profile.role,
        visibility: 'internal',
        body:
          action === 'request_revision'
            ? `[Revision Requested] ${text}`
            : `[Chief Applicant Feedback] ${text}`,
      });

      return res.status(200).json({
        message:
          action === 'request_revision'
            ? 'Revision requested and sent to the applicant.'
            : 'Feedback recorded.',
      });
    }

    if (action === 'reassign') {
      if (!targetApplicantUserId) {
        throw new PortalApiError(400, 'Select an applicant to reassign to.');
      }

      await supabase
        .from('applications')
        .update({
          applicant_user_id: targetApplicantUserId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId);

      return res.status(200).json({ message: 'Application reassigned.' });
    }

    throw new PortalApiError(400, 'Unsupported review action.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process application review.' : error.message,
    });
  }
}
