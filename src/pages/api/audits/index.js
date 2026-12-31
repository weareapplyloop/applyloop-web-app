import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

const AUDIT_ROLES = new Set([
  'team_auditor',
  'chief_auditor',
  'owner',
]);

function getDisplayId(id) {
  return `AUD-${String(id)
    .slice(0, 8)
    .toUpperCase()}`;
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
    displayId: getDisplayId(
      audit.id
    ),
    status: audit.status,
    priority: audit.priority,
    source: audit.source,
    qualityScore:
      audit.quality_score,
    comments: audit.comments,
    startedAt: audit.started_at,
    completedAt:
      audit.completed_at,
    createdAt: audit.created_at,
    updatedAt: audit.updated_at,
    auditor: {
      id:
        auditor?.id ||
        audit.auditor_user_id,
      name:
        auditor?.full_name ||
        'Auditor',
    },
    application: {
      id:
        application?.id ||
        audit.application_id,
      company:
        application?.company ||
        '',
      position:
        application?.position ||
        '',
      location:
        application?.location ||
        '',
      status:
        application?.status ||
        '',
      client: {
        id:
          client?.id ||
          application?.client_id ||
          null,
        name:
          clientProfile?.full_name ||
          'Client',
        plan:
          client?.plan ||
          '',
        priority:
          client?.priority ||
          '',
      },
      createdBy: creator
        ? {
            id: creator.id,
            name:
              creator.full_name ||
              'Applicant',
            role:
              creator.role,
          }
        : null,
    },
  };
}

async function getAudits(
  req,
  res
) {
  const {
    profile,
    supabase,
  } =
    await requirePortalProfile(
      req
    );

  if (
    !AUDIT_ROLES.has(
      profile.role
    )
  ) {
    throw new PortalApiError(
      403,
      'You do not have access to audits.'
    );
  }

  // Auto-enroll any recent submitted applications missing an audit row
  try {
    const { data: recentApps } = await supabase
      .from('applications')
      .select('id')
      .order('applied_at', { ascending: false })
      .limit(40);
    const appIds = (recentApps || []).map((a) => a.id).filter(Boolean);
    if (appIds.length > 0) {
      const { data: existingAudits } = await supabase
        .from('application_audits')
        .select('application_id')
        .in('application_id', appIds);
      const existingSet = new Set((existingAudits || []).map((r) => r.application_id));
      const missingIds = appIds.filter((id) => !existingSet.has(id));
      if (missingIds.length > 0) {
        await supabase.from('application_audits').insert(
          missingIds.map((applicationId) => ({
            application_id: applicationId,
            auditor_user_id: profile.id,
            status: 'pending',
            priority: 'medium',
            source: 'scheduled_review',
          }))
        );
      }
    }
  } catch {
    // Non-fatal auto-enrollment
  }

  let query = supabase
    .from('application_audits')
    .select(`
      id,
      application_id,
      auditor_user_id,
      status,
      priority,
      source,
      quality_score,
      comments,
      started_at,
      completed_at,
      created_at,
      updated_at
    `)
    .in(
      'status',
      [
        'pending',
        'in_review',
      ]
    )
    .order(
      'created_at',
      {
        ascending: false,
      }
    );

  const {
    data: auditRows,
    error: auditsError,
  } = await query;

  if (auditsError) {
    throw new PortalApiError(
      500,
      'The audit queue could not be loaded.'
    );
  }

  if (
    !auditRows?.length
  ) {
    return res.status(200).json({
      audits: [],
    });
  }

  const applicationIds = [
    ...new Set(
      auditRows.map(
        (audit) =>
          audit.application_id
      )
    ),
  ];

  const {
    data: applicationRows,
    error: applicationsError,
  } = await supabase
    .from('applications')
    .select(`
      id,
      client_id,
      created_by,
      company,
      position,
      location,
      status
    `)
    .in(
      'id',
      applicationIds
    );

  if (applicationsError) {
    throw new PortalApiError(
      500,
      'The applications for this audit queue could not be loaded.'
    );
  }

  const applicationsById =
    new Map(
      (applicationRows || []).map(
        (application) => [
          application.id,
          application,
        ]
      )
    );

  const clientIds = [
    ...new Set(
      (applicationRows || [])
        .map(
          (application) =>
            application.client_id
        )
        .filter(Boolean)
    ),
  ];

  let clientRows = [];

  if (clientIds.length) {
    const {
      data,
      error,
    } = await supabase
      .from('clients')
      .select(`
        id,
        user_id,
        plan,
        priority
      `)
      .in(
        'id',
        clientIds
      );

    if (error) {
      throw new PortalApiError(
        500,
        'The clients for this audit queue could not be loaded.'
      );
    }

    clientRows = data || [];
  }

  const clientsById =
    new Map(
      clientRows.map(
        (client) => [
          client.id,
          client,
        ]
      )
    );

  const profileIds = [
    ...new Set(
      [
        ...auditRows.map(
          (audit) =>
            audit.auditor_user_id
        ),
        ...(applicationRows || [])
          .map(
            (application) =>
              application.created_by
          ),
        ...clientRows.map(
          (client) =>
            client.user_id
        ),
      ].filter(Boolean)
    ),
  ];

  let profileRows = [];

  if (profileIds.length) {
    const {
      data,
      error,
    } = await supabase
      .from('profiles')
      .select(`
        id,
        full_name,
        role
      `)
      .in(
        'id',
        profileIds
      );

    if (error) {
      throw new PortalApiError(
        500,
        'The people for this audit queue could not be loaded.'
      );
    }

    profileRows = data || [];
  }

  const profilesById =
    new Map(
      profileRows.map(
        (item) => [
          item.id,
          item,
        ]
      )
    );

  const audits =
    auditRows.map(
      (audit) => {
        const application =
          applicationsById.get(
            audit.application_id
          );

        const client =
          application
            ? clientsById.get(
                application.client_id
              )
            : null;

        return formatAudit({
          audit,
          application,
          client,
          clientProfile:
            client
              ? profilesById.get(
                  client.user_id
                )
              : null,
          auditor:
            profilesById.get(
              audit.auditor_user_id
            ),
          creator:
            application?.created_by
              ? profilesById.get(
                  application.created_by
                )
              : null,
        });
      }
    );

  return res.status(200).json({
    audits,
  });
}

async function createAudit(req, res) {
  const { profile, supabase } = await requirePortalProfile(req);

  if (!['team_auditor', 'chief_auditor', 'admin', 'operations'].includes(profile.role)) {
    throw new PortalApiError(403, 'You do not have permission to create audits.');
  }

  const requestedApplicationId = String(req.body?.applicationId || '').trim();
  const targetAuditorId =
    ['chief_auditor', 'admin', 'operations'].includes(profile.role) && req.body?.auditorUserId
      ? String(req.body.auditorUserId).trim()
      : profile.id;

  let applicationId = requestedApplicationId;

  if (!applicationId) {
    const [{ data: recentApps }, { data: existingAudits }] = await Promise.all([
      supabase
        .from('applications')
        .select('id')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('application_audits').select('application_id').limit(500),
    ]);

    const auditedSet = new Set((existingAudits || []).map((a) => a.application_id));
    const candidates = (recentApps || []).filter((a) => !auditedSet.has(a.id));

    if (candidates.length === 0) {
      throw new PortalApiError(404, 'All recent applications are already in the audit queue.');
    }

    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    applicationId = picked.id;
  }

  const { data: created, error: insertError } = await supabase
    .from('application_audits')
    .insert({
      application_id: applicationId,
      auditor_user_id: targetAuditorId,
      assigned_by: profile.id,
      status: 'pending',
      priority: ['low', 'medium', 'high'].includes(req.body?.priority) ? req.body.priority : 'medium',
      source: requestedApplicationId ? 'manual_assignment' : 'random_sample',
    })
    .select('id, application_id, auditor_user_id, status, priority, created_at')
    .single();

  if (insertError || !created) {
    throw new PortalApiError(500, 'Unable to create audit record.');
  }

  await supabase.from('application_audit_events').insert({
    audit_id: created.id,
    actor_user_id: profile.id,
    action: 'created',
    new_status: 'pending',
    notes: requestedApplicationId ? 'Manually assigned to audit queue' : 'Sampled via random audit',
  });

  return res.status(201).json({
    message: 'Application added to the audit queue.',
    audit: created,
  });
}

export default async function handler(
  req,
  res
) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader(
      'Allow',
      'GET, POST'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    if (req.method === 'POST') {
      return await createAudit(req, res);
    }

    return await getAudits(
      req,
      res
    );
  } catch (error) {
    const statusCode =
      error instanceof
      PortalApiError
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Audit queue API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to process audit queue right now.'
            : error.message,
      });
  }
}
