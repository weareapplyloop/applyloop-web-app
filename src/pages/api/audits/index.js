import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const AUDIT_ROLES = new Set([
  'team_auditor',
  'chief_auditor',
  'owner',
  'admin',
  'operations',
]);

function getDisplayId(id) {
  return `AUD-${String(id).slice(0, 8).toUpperCase()}`;
}

function formatAudit({
  audit,
  application,
  client,
  clientProfile,
  auditor,
  creator,
}) {
  return {
    id: audit.id,
    displayId: getDisplayId(audit.id),
    status: audit.status,
    priority: audit.priority,
    source: audit.source,
    qualityScore: audit.quality_score,
    aiScanScore: audit.ai_scan_score ?? null,
    autoTriageReason: audit.auto_triage_reason || '',
    triageFlags: Array.isArray(audit.triage_flags) ? audit.triage_flags : [],
    comments: audit.comments,
    startedAt: audit.started_at,
    completedAt: audit.completed_at,
    createdAt: audit.created_at,
    updatedAt: audit.updated_at,
    auditor: {
      id: auditor?.id || audit.auditor_user_id,
      name: auditor?.full_name || 'Auditor',
    },
    application: {
      id: application?.id || audit.application_id,
      company: application?.company || '',
      position: application?.position || '',
      location: application?.location || '',
      status: application?.status || '',
      atsScore: typeof application?.ats_score === 'number' ? application.ats_score : null,
      recruiterScore:
        typeof application?.recruiter_score === 'number' ? application.recruiter_score : null,
      hiringManagerScore:
        typeof application?.hiring_manager_score === 'number'
          ? application.hiring_manager_score
          : null,
      hasSnapshot: Boolean(application?.proof_snapshot_path),
      client: {
        id: client?.id || application?.client_id || null,
        name: clientProfile?.full_name || 'Client',
        plan: client?.plan || '',
        priority: client?.priority || '',
      },
      createdBy: creator
        ? {
            id: creator.id,
            name: creator.full_name || 'Applicant',
            role: creator.role,
          }
        : null,
    },
  };
}

async function getAudits(req, res) {
  const { profile, supabase } = await requirePortalProfile(req);

  if (!AUDIT_ROLES.has(profile.role)) {
    throw new PortalApiError(403, 'You do not have access to audits.');
  }

  const page = Math.max(1, Number(req.query?.page || 1));
  const pageSize = Math.min(100, Math.max(5, Number(req.query?.pageSize || 25)));
  const statusFilter = String(req.query?.status || 'open').toLowerCase(); // open | pending | in_review | passed | revision_requested | escalated | all
  const priorityFilter = String(req.query?.priority || 'all').toLowerCase(); // all | high | medium | low
  const atsFilter = String(req.query?.atsFilter || 'all').toLowerCase(); // all | below_90
  const search = String(req.query?.search || '').trim().toLowerCase();
  const mineOnly = profile.role === 'team_auditor' || String(req.query?.mineOnly || 'false') === 'true';

  const { data: result, error } = await supabase.rpc('audit_page', {
    p_actor: mineOnly ? profile.id : null, p_status: statusFilter, p_priority: priorityFilter,
    p_below: atsFilter === 'below_90', p_search: search.slice(0,200),
    p_offset: (page - 1) * pageSize, p_count: pageSize,
  });
  if (error || !result) throw new PortalApiError(500, 'Audit queue unavailable.');
  const { rows: auditRows, total: totalCount, stats: queueStats } = result;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  if (!auditRows.length) {
    return res.status(200).json({ audits: [], pagination: { page, pageSize, totalCount, totalPages }, queueStats });
  }

  const applicationIds = [...new Set(auditRows.map((audit) => audit.application_id))];

  const { data: applicationRows, error: applicationsError } = await supabase
    .from('applications')
    .select(
      `
      id,
      client_id,
      created_by,
      company,
      position,
      location,
      status,
      ats_score,
      recruiter_score,
      hiring_manager_score,
      proof_snapshot_path
    `
    )
    .in('id', applicationIds);

  if (applicationsError) {
    throw new PortalApiError(500, 'The applications for this audit queue could not be loaded.');
  }

  const applicationsById = new Map(
    (applicationRows || []).map((application) => [application.id, application])
  );

  const clientIds = [
    ...new Set((applicationRows || []).map((application) => application.client_id).filter(Boolean)),
  ];

  let clientRows = [];
  if (clientIds.length) {
    const { data, error } = await supabase
      .from('clients')
      .select('id, user_id, plan, priority')
      .in('id', clientIds);
    if (error) {
      throw new PortalApiError(500, 'The clients for this audit queue could not be loaded.');
    }
    clientRows = data || [];
  }

  const clientsById = new Map(clientRows.map((client) => [client.id, client]));

  const profileIds = [
    ...new Set(
      [
        ...auditRows.map((audit) => audit.auditor_user_id),
        ...(applicationRows || []).map((application) => application.created_by),
        ...clientRows.map((client) => client.user_id),
      ].filter(Boolean)
    ),
  ];

  let profileRows = [];
  if (profileIds.length) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .in('id', profileIds);
    if (error) {
      throw new PortalApiError(500, 'The people for this audit queue could not be loaded.');
    }
    profileRows = data || [];
  }

  const profilesById = new Map(profileRows.map((item) => [item.id, item]));

  const audits = auditRows.map((audit) => {
    const application = applicationsById.get(audit.application_id);
    const client = application ? clientsById.get(application.client_id) : null;

    return formatAudit({
      audit,
      application,
      client,
      clientProfile: client ? profilesById.get(client.user_id) : null,
      auditor: profilesById.get(audit.auditor_user_id),
      creator: application?.created_by ? profilesById.get(application.created_by) : null,
    });
  });

  return res.status(200).json({
    audits,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages,
    },
    queueStats,
  });
}

async function createAudit(req, res) {
  const { profile, supabase } = await requirePortalProfile(req);

  if (!['team_auditor', 'chief_auditor', 'admin', 'operations'].includes(profile.role)) {
    throw new PortalApiError(403, 'You do not have permission to create audits.');
  }

  const { data: created, error } = await supabase.rpc('create_manual_audit', {
    p_actor: profile.id,
    p_application: String(req.body?.applicationId || '').trim() || null,
    p_assignee: String(req.body?.auditorUserId || '').trim() || null,
    p_priority: ['low', 'medium', 'high'].includes(req.body?.priority) ? req.body.priority : 'medium',
  }).single();
  if (error?.code === 'P0002') throw new PortalApiError(404, 'No eligible application is available.');
  if (error?.code === '23505') throw new PortalApiError(409, 'Application already under review.');
  if (error?.code === '22023') throw new PortalApiError(409, 'No eligible auditor is available.');
  if (error?.code === '22P02') throw new PortalApiError(400, 'Invalid application or reviewer.');
  if (error || !created) throw new PortalApiError(500, 'Unable to create audit record.');

  return res.status(201).json({
    message: 'Application added to the audit queue.',
    audit: created,
  });
}

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    if (req.method === 'POST') {
      return await createAudit(req, res);
    }
    return await getAudits(req, res);
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'The audit queue could not be loaded.' : error.message,
    });
  }
}
