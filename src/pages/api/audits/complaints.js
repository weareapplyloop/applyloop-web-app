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
      const { data: rows, error } = await supabase
        .from('client_complaints')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        throw new PortalApiError(500, 'Unable to load client complaints.');
      }

      return res.status(200).json({ complaints: rows || [] });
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
