import { readAll, readProfiles } from '../../../lib/supabase/readAll';
import { reviewSubmission } from '../../../lib/applications/reviewSubmission';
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
      const previewId = String(req.query?.preview || '');
      if (previewId) {
        const draft = previewId.startsWith('draft:');
        const { data, error } = await supabase.from(draft ? 'application_drafts' : 'applications')
          .select(draft ? 'applicant_id, tailored_resume_text' : 'current_applicant_user_id, client_approval_status, tailored_resume_text')
          .eq('id', draft ? previewId.slice(6) : previewId).maybeSingle();
        if (error) throw new PortalApiError(500, 'Preview unavailable.');
        if (!data || (chiefScope && !(draft ? chiefScope.applicantIds.has(data.applicant_id)
          : chiefScope.applicantUserIds.has(data.current_applicant_user_id)))) throw new PortalApiError(404, 'Preview unavailable.');
        let request = '';
        if (data.client_approval_status === 'changes_requested') {
          const { data: latest } = await supabase.from('application_messages')
            .select('message').eq('application_id', previewId)
            .eq('visibility', 'client').eq('subject', 'Client requested changes')
            .order('created_at', { ascending: false }).limit(1).maybeSingle().throwOnError();
          request = latest?.message || '';
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ text: data.tailored_resume_text || '', request });
      }
      let appsQuery = supabase
        .from('applications')
        .select(
          'id, client_id, current_applicant_user_id, company, position, location, status, staff_review_status, client_approval_status, job_url, resume_name, cover_letter_name, feedback, ats_score, applied_at, created_at, updated_at'
        )
        .order('id');

      let draftsQuery = supabase
        .from('application_drafts')
        .select(
          'id, client_id, applicant_id, company, position, location, status, job_url, ats_score, created_at, updated_at'
        )
        .in('status', ['active', 'ready_to_apply'])
        .order('id');

      let applicantsQuery = supabase.from('applicants').select('id, user_id');

      if (isChiefScoped) {
        if (chiefScope.applicantUserIdList.length > 0) {
          appsQuery = appsQuery.in('current_applicant_user_id', chiefScope.applicantUserIdList);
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
        { data: applications }, { data: drafts }, { data: clients }, { data: applicants },
      ] = await Promise.all([
        readAll(appsQuery), readAll(draftsQuery),
        readAll(supabase.from('clients').select('id, user_id').order('id')),
        readAll(applicantsQuery.order('id')),
      ]);

      const { data: assignments } = await readAll(supabase.from('client_applicant_assignments')
        .select('id, client_id, applicant_id').order('id'));
      const clientUserByClientId = new Map((clients || []).map((c) => [c.id, c.user_id]));
      const applicantUserById = new Map((applicants || []).map((a) => [a.id, a.user_id]));

      const profileIds = [
        ...new Set(
          [
            ...(clients || []).map((c) => c.user_id),
            ...(applicants || []).map((a) => a.user_id),
            ...(applications || []).map((a) => a.current_applicant_user_id),
          ].filter(Boolean)
        ),
      ];

      const { data: profiles } = await readProfiles(supabase, profileIds, 'id, full_name');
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
          staffReview: app.staff_review_status, clientApproval: app.client_approval_status,
          clientName: profileMap.get(clientUserId)?.full_name || 'Client',
          applicantName: profileMap.get(app.current_applicant_user_id)?.full_name || 'Applicant',
          applicantUserId: app.current_applicant_user_id || '',
          jobUrl: app.job_url || '',
          resumeName: app.resume_name || 'Tailored Resume',
          coverLetterName: app.cover_letter_name || '',
          feedback: app.feedback || '',
          atsScore: app.ats_score ?? null,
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
          feedback: '',
          atsScore: draft.ats_score ?? null,
          createdAt: draft.updated_at || draft.created_at,
        };
      });

      const rank = item => item.clientApproval === 'changes_requested' || item.staffReview === 'changes_requested'
        ? 0 : item.staffReview === 'approved' || item.status === 'Ready to Apply' ? 2 : 1;
      const items = [...submittedItems, ...draftItems].sort((a,b) => rank(a) - rank(b) ||
        new Date(a.createdAt) - new Date(b.createdAt));

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).json({
        applications: items,
        teamMembers: (applicants || []).map((a) => ({
          id: a.id,
          userId: a.user_id,
          clients: assignments.filter(row => row.applicant_id === a.id).map(row => row.client_id),
          name: profileMap.get(a.user_id)?.full_name || 'Applicant',
        })),
        summary: {
          total: items.length,
          submitted: submittedItems.filter((i) => i.status === 'Submitted').length,
          interviews: submittedItems.filter((i) => i.status === 'Interview Scheduled').length,
          waiting:
            items.filter(item => rank(item) < 2).length,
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
        .in('status', ['active','ready_to_apply'])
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
        }).throwOnError();
        return res.status(200).json({ message: 'Escalated across all staff teams (not visible to client).' });
      }

      if (action === 'approve') {
        await supabase
          .from('application_drafts')
          .update({ status: 'ready_to_apply', updated_at: new Date().toISOString() })
          .eq('id', draftId).in('status',['active','ready_to_apply']).select('id').single().throwOnError();
        return res.status(200).json({ message: 'Workshop draft marked Ready to Apply.' });
      }

      if (action === 'request_revision') {
        await supabase
          .from('application_drafts')
          .update({
            status: 'active',
            resume_reviewed_at: null,
            last_error: String(notes || 'Chief Applicant requested revision.').trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', draftId).in('status',['active','ready_to_apply']).select('id').single().throwOnError();
        return res.status(200).json({ message: 'Revision requested on Workshop draft.' });
      }

      throw new PortalApiError(400, 'Unsupported action for a workshop draft.');
    }

    const { data: app, error: findError } = await supabase
      .from('applications')
      .select('id, client_id, status, current_applicant_user_id, company, position')
      .eq('id', applicationId)
      .single();

    if (findError || !app) {
      throw new PortalApiError(404, 'Application not found.');
    }

    if (
      isChiefScoped &&
      !chiefScope.applicantUserIds.has(app.current_applicant_user_id)
    ) {
      throw new PortalApiError(403, 'You can only review applications belonging to your supervised team.');
    }

    if (['approve', 'request_revision', 'add_feedback', 'request_client'].includes(action)) {
      return res.status(200).json(await reviewSubmission(supabase, profile.id, applicationId, action, notes));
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
      }).throwOnError();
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

      const { error } = await supabase.rpc('handoff_submission', {
        p_id: applicationId, p_actor: profile.id, p_target: targetApplicantUserId,
      });
      if (error) {
        if (error.code === '22023') throw new PortalApiError(409, error.message);
        if (error.code === '42501') throw new PortalApiError(403, 'Choose an applicant on your team.');
        throw new PortalApiError(500, 'Handoff failed.');
      }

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
