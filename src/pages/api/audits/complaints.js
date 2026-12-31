import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner', 'operations'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor or administrative access is required.');
    }

    if (req.method === 'GET') {
      const [
        { data: rows, error },
        { data: clients },
        { data: applicants },
        { data: assignments },
      ] = await Promise.all([
        supabase
          .from('client_complaints')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('clients')
          .select('id, user_id, status')
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('applicants')
          .select('id, user_id, work_email, availability')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('client_applicant_assignments')
          .select('client_id, applicant_id, status')
          .limit(500),
      ]);

      if (error) {
        throw new PortalApiError(500, 'Unable to load client complaints.');
      }

      const complaintList = rows || [];
      const clientList = clients || [];
      const applicantList = applicants || [];

      const profileIds = [
        ...new Set(
          [
            ...clientList.map((c) => c.user_id),
            ...applicantList.map((a) => a.user_id),
            ...complaintList.map((c) => c.assigned_auditor_id),
            ...complaintList.map((c) => c.created_by),
          ].filter(Boolean)
        ),
      ];

      const appIds = [...new Set(complaintList.map((c) => c.application_id).filter(Boolean))];

      const [{ data: profiles }, { data: apps }] = await Promise.all([
        profileIds.length > 0
          ? supabase.from('profiles').select('id, full_name, email').in('id', profileIds)
          : { data: [] },
        appIds.length > 0
          ? supabase.from('applications').select('id, company, position').in('id', appIds)
          : { data: [] },
      ]);

      const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
      const clientMap = new Map(clientList.map((c) => [c.id, c]));
      const applicantMap = new Map(applicantList.map((a) => [a.id, a]));
      const appMap = new Map((apps || []).map((a) => [a.id, a]));

      const primaryApplicantByClient = new Map();
      (assignments || []).forEach((row) => {
        if (row.client_id && row.applicant_id && row.status !== 'inactive') {
          if (!primaryApplicantByClient.has(row.client_id)) {
            primaryApplicantByClient.set(row.client_id, row.applicant_id);
          }
        }
      });

      const hydratedComplaints = complaintList.map((row) => {
        const clientRow = row.client_id ? clientMap.get(row.client_id) : null;
        const clientProfile = clientRow?.user_id ? profileMap.get(clientRow.user_id) : null;
        const resolvedApplicantId = row.applicant_id || (row.client_id ? primaryApplicantByClient.get(row.client_id) : null);
        const applicantRow = resolvedApplicantId ? applicantMap.get(resolvedApplicantId) : null;
        const applicantProfile = applicantRow?.user_id ? profileMap.get(applicantRow.user_id) : null;
        const auditorProfile = row.assigned_auditor_id ? profileMap.get(row.assigned_auditor_id) : null;
        const linkedApp = row.application_id ? appMap.get(row.application_id) : null;

        return {
          ...row,
          clientName: clientProfile?.full_name || null,
          clientEmail: clientProfile?.email || null,
          applicantName: applicantProfile?.full_name || applicantRow?.work_email?.split('@')[0] || null,
          applicantEmail: applicantProfile?.email || applicantRow?.work_email || null,
          assignedAuditorName: auditorProfile?.full_name || null,
          applicationCompany: linkedApp?.company || null,
          applicationPosition: linkedApp?.position || null,
        };
      });

      const clientOptions = clientList
        .map((c) => {
          const p = profileMap.get(c.user_id);
          return {
            id: c.id,
            name: p?.full_name || p?.email?.split('@')[0] || 'Client',
            email: p?.email || '',
            assignedApplicantId: primaryApplicantByClient.get(c.id) || '',
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const applicantOptions = applicantList
        .map((a) => {
          const p = profileMap.get(a.user_id);
          return {
            id: a.id,
            name: p?.full_name || a.work_email?.split('@')[0] || 'Applicant',
            email: p?.email || a.work_email || '',
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      return res.status(200).json({
        complaints: hydratedComplaints,
        options: {
          clients: clientOptions,
          applicants: applicantOptions,
        },
      });
    }

    if (profile.role === 'owner') {
      throw new PortalApiError(403, 'Owner access is read-only.');
    }

    if (req.method === 'POST') {
      const subject = String(req.body?.subject || '').trim();
      const description = String(req.body?.description || '').trim();
      if (!subject || !description) {
        throw new PortalApiError(400, 'Subject and description are required.');
      }

      const { data: created, error } = await supabase
        .from('client_complaints')
        .insert({
          client_id: req.body?.clientId || null,
          application_id: req.body?.applicationId || null,
          applicant_id: req.body?.applicantId || null,
          subject,
          description,
          severity: ['low', 'medium', 'high', 'critical'].includes(req.body?.severity)
            ? req.body.severity
            : 'medium',
          status: 'open',
          assigned_auditor_id: profile.id,
          created_by: profile.id,
        })
        .select('*')
        .single();

      if (error || !created) {
        throw new PortalApiError(500, 'Unable to create complaint.');
      }

      return res.status(201).json({ complaint: created });
    }

    const { id, status, findings, resolutionNotes } = req.body || {};
    if (!id) throw new PortalApiError(400, 'Complaint ID is required.');

    const patch = { updated_at: new Date().toISOString() };
    if (status && ['open', 'investigating', 'resolved', 'escalated'].includes(status)) {
      patch.status = status;
      if (status === 'resolved') patch.resolved_at = new Date().toISOString();
    }
    if (findings !== undefined) patch.findings = String(findings || '').trim();
    if (resolutionNotes !== undefined) patch.resolution_notes = String(resolutionNotes || '').trim();

    const { data: updated, error } = await supabase
      .from('client_complaints')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !updated) {
      throw new PortalApiError(500, 'Unable to update complaint.');
    }

    return res.status(200).json({ complaint: updated });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to manage client complaints.' : error.message,
    });
  }
}
