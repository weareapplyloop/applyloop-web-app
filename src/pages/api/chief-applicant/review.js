import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { getChiefApplicantScope } from '../../../lib/auth/chiefApplicantScope';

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

    const isChiefScoped = profile.role === 'chief_applicant';
    const chiefScope = isChiefScoped
      ? await getChiefApplicantScope(supabase, profile.id)
      : null;

    if (req.method === 'GET') {
      let appsQuery = supabase
        .from('applications')
        .select(
          'id, client_id, created_by, company, position, location, status, job_url, resume_name, cover_letter_name, tailored_resume_text, feedback, ats_score, recruiter_score, hiring_manager_score, applied_at, created_at, updated_at'
        )
        .order('created_at', { ascending: false })
        .limit(100);

      let draftsQuery = supabase
        .from('application_drafts')
        .select(
          'id, client_id, applicant_id, company, position, location, status, job_url, tailored_resume_text, ats_score, fit_status, audit_status, created_at, updated_at'
        )
        .in('status', ['active', 'ready_to_apply'])
        .order('updated_at', { ascending: false })
        .limit(50);

      let applicantsQuery = supabase.from('applicants').select('id, user_id');

      if (isChiefScoped) {
        if (chiefScope.applicantUserIdList.length > 0) {
          appsQuery = appsQuery.in('created_by', chiefScope.applicantUserIdList);
        } else {
          appsQuery = appsQuery.eq('id', '00000000-0000-0000-0000-000000000000');
        }
        if (chiefScope.applicantIdList.length > 0) {
          draftsQuery = draftsQuery.in('applicant_id', chiefScope.applicantIdList);
          applicantsQuery = applicantsQuery.in('id', chiefScope.applicantIdList);
        } else {
          draftsQuery = draftsQuery.eq('id', '00000000-0000-0000-0000-000000000000');
          applicantsQuery = applicantsQuery.eq('id', '00000000-0000-0000-0000-000000000000');
        }
      }

      const [
        { data: applications, error: appErr },
        { data: drafts },
        { data: clients },
        { data: applicants },
      ] = await Promise.all([
        appsQuery,
        draftsQuery,
        supabase.from('clients').select('id, user_id'),
        applicantsQuery,
      ]);

      if (appErr) {
        console.error('Chief review GET error:', appErr);
        throw new PortalApiError(500, 'Unable to load applications for review.');
      }

      const clientUserByClientId = new Map((clients || []).map((c) => [c.id, c.user_id]));
      const applicantUserById = new Map((applicants || []).map((a) => [a.id, a.user_id]));

      const profileIds = [
        ...new Set(
          [
            ...(clients || []).map((c) => c.user_id),
            ...(applicants || []).map((a) => a.user_id),
            ...(applications || []).map((a) => a.created_by),
          ].filter(Boolean)
        ),
      ];

      const { data: profiles } =
        profileIds.length > 0
          ? await supabase.from('profiles').select('id, full_name, email, role').in('id', profileIds)
          : { data: [] };
      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

      const submittedItems = (applications || []).map((app) => {
        const clientUserId = clientUserByClientId.get(app.client_id);
        return {
          id: app.id,
          sourceType: 'application',
          clientId: app.client_id,
          company: app.company || 'Untitled Company',
          position: app.position || 'Untitled Role',
          location: app.location || '',
          status: app.status || 'Submitted',
          clientName: profileMap.get(clientUserId)?.full_name || 'Client',
          applicantName: profileMap.get(app.created_by)?.full_name || 'Applicant',
          applicantUserId: app.created_by || '',
          jobUrl: app.job_url || '',
          resumeName: app.resume_name || 'Tailored Resume',
          coverLetterName: app.cover_letter_name || '',
          tailoredResumeText: app.tailored_resume_text || '',
          feedback: app.feedback || '',
          atsScore: null,
          createdAt: app.applied_at || app.created_at,
        };
      });

      const draftItems = (drafts || []).map((draft) => {
        const clientUserId = clientUserByClientId.get(draft.client_id);
        const applicantUserId = applicantUserById.get(draft.applicant_id);
        return {
          id: `draft:${draft.id}`,
          draftId: draft.id,
          sourceType: 'draft',
          clientId: draft.client_id,
          company: draft.company || 'Workshop Draft',
          position: draft.position || 'Role in progress',
          location: draft.location || '',
          status: draft.status === 'ready_to_apply' ? 'Ready to Apply' : 'In Workshop',
          clientName: profileMap.get(clientUserId)?.full_name || 'Client',
          applicantName: profileMap.get(applicantUserId)?.full_name || 'Applicant',
          applicantUserId: applicantUserId || '',
          jobUrl: draft.job_url || '',
          resumeName: 'Workshop Tailored Resume',
          coverLetterName: '',
          tailoredResumeText: draft.tailored_resume_text || '',
          feedback: '',
          atsScore: draft.ats_score ?? null,
          createdAt: draft.updated_at || draft.created_at,
        };
      });

      const items = [...submittedItems, ...draftItems];

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).json({
        applications: items,
        teamMembers: (applicants || []).map((a) => ({
          id: a.id,
          userId: a.user_id,
          name: profileMap.get(a.user_id)?.full_name || 'Applicant',
        })),
        summary: {
          total: items.length,
          submitted: submittedItems.filter((i) => i.status === 'Submitted').length,
          interviews: submittedItems.filter((i) => i.status === 'Interview Scheduled').length,
          waiting:
            submittedItems.filter((i) => i.status === 'Waiting').length + draftItems.length,
        },
      });
    }

    const {
      applicationId,
      action,
      notes = '',
      targetApplicantUserId = '',
    } = req.body || {};

    if (!applicationId || !action) {
      throw new PortalApiError(400, 'applicationId and action are required.');
    }

    const isDraft = String(applicationId).startsWith('draft:');

    if (isDraft) {
      const draftId = String(applicationId).replace(/^draft:/, '');
      const { data: draft, error: draftErr } = await supabase
        .from('application_drafts')
        .select('id, client_id, applicant_id, company, position')
        .eq('id', draftId)
        .single();

      if (draftErr || !draft) {
        throw new PortalApiError(404, 'Workshop draft not found.');
      }

      if (isChiefScoped && !chiefScope.applicantIds.has(draft.applicant_id)) {
        throw new PortalApiError(403, 'You can only review drafts created by applicants in your supervised team.');
      }

      if (action === 'escalate') {
        const text = String(notes || '').trim() || `Review escalation for ${draft.company || 'draft'} — ${draft.position || ''}`;
        await supabase.from('chief_applicant_escalations').insert({
          chief_user_id: profile.id,
          client_id: draft.client_id,
          applicant_id: draft.applicant_id,
          title: `Draft Review Escalation: ${draft.company || 'Application'}`,
          description: text,
          severity: 'high',
          status: 'open',
        });
        return res.status(200).json({ message: 'Escalated across all staff teams (not visible to client).' });
      }

      if (action === 'approve') {
        await supabase
          .from('application_drafts')
          .update({ status: 'ready_to_apply', updated_at: new Date().toISOString() })
          .eq('id', draftId);
        return res.status(200).json({ message: 'Workshop draft marked Ready to Apply.' });
      }

      if (action === 'request_revision') {
        await supabase
          .from('application_drafts')
          .update({
            status: 'active',
            last_error: String(notes || 'Chief Applicant requested revision.').trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', draftId);
        return res.status(200).json({ message: 'Revision requested on Workshop draft.' });
      }

      throw new PortalApiError(400, 'Unsupported action for a workshop draft.');
    }

    const { data: app, error: findError } = await supabase
      .from('applications')
      .select('id, client_id, status, created_by, company, position')
      .eq('id', applicationId)
      .single();

    if (findError || !app) {
      throw new PortalApiError(404, 'Application not found.');
    }

    if (
      isChiefScoped &&
      !chiefScope.applicantUserIds.has(app.created_by) &&
      !chiefScope.clientIds.has(app.client_id)
    ) {
      throw new PortalApiError(403, 'You can only review applications belonging to your supervised team.');
    }

    if (action === 'approve') {
      await supabase
        .from('applications')
        .update({
          status: 'Submitted',
          ...(notes.trim() ? { feedback: notes.trim() } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId);

      if (notes.trim()) {
        await supabase.from('application_messages').insert({
          application_id: applicationId,
          sender_user_id: profile.id,
          subject: 'Approved by Chief Applicant',
          message: notes.trim(),
          visibility: 'internal',
        });
      }

      return res.status(200).json({ message: 'Application approved.' });
    }

    if (action === 'request_revision' || action === 'add_feedback') {
      const text = String(notes || '').trim();
      if (!text) {
        throw new PortalApiError(400, 'Please enter review notes or feedback.');
      }

      await supabase
        .from('applications')
        .update({
          ...(action === 'request_revision' ? { status: 'Waiting' } : {}),
          feedback: text,
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId);

      await supabase.from('application_messages').insert({
        application_id: applicationId,
        sender_user_id: profile.id,
        subject:
          action === 'request_revision'
            ? 'Revision Requested by Chief Applicant'
            : 'Chief Applicant Feedback',
        message: text,
        visibility: 'internal',
      });

      return res.status(200).json({
        message:
          action === 'request_revision'
            ? 'Revision requested and sent to the applicant.'
            : 'Feedback recorded.',
      });
    }

    if (action === 'escalate') {
      const text =
        String(notes || '').trim() ||
        `Quality/deadline escalation on ${app.company} — ${app.position}`;
      await supabase.from('chief_applicant_escalations').insert({
        chief_user_id: profile.id,
        client_id: app.client_id,
        title: `Application Escalation: ${app.company} (${app.position})`,
        description: text,
        severity: 'high',
        status: 'open',
      });
      return res.status(200).json({
        message: 'Escalation created and flagged across Applicants, Admin, Owner, and Auditors.',
      });
    }

    if (action === 'reassign') {
      if (!targetApplicantUserId) {
        throw new PortalApiError(400, 'Select an applicant to reassign to.');
      }
      if (isChiefScoped && !chiefScope.applicantUserIds.has(targetApplicantUserId)) {
        throw new PortalApiError(403, 'You can only reassign applications to applicants in your supervised team.');
      }

      await supabase
        .from('applications')
        .update({
          created_by: targetApplicantUserId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', applicationId);

      return res.status(200).json({ message: 'Application reassigned successfully.' });
    }

    throw new PortalApiError(400, 'Unsupported review action.');
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Chief review API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load applications for review.' : error.message,
    });
  }
}
