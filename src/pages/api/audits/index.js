import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import {
  autoTriageApplication,
  pickLeastLoadedAuditorId,
} from '../../../lib/audits/autoTriageApplication';
import { ATS_BENCHMARK_THRESHOLD } from '../../../lib/ai/threeLensResumeScorer';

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
  const mineOnly = String(req.query?.mineOnly || 'false') === 'true';

  // Lightweight risk-based auto-triage backfill for recent untriaged apps (capped to 20 per call)
  if (page === 1 && !search) {
    try {
      const { data: recentApps } = await supabase
        .from('applications')
        .select(
          'id, client_id, created_by, ats_score, proof_snapshot_path, proof_snapshot_hash, resume_content_hash'
        )
        .order('applied_at', { ascending: false })
        .limit(20);

      const appIds = (recentApps || []).map((a) => a.id).filter(Boolean);
      if (appIds.length > 0) {
        const { data: existingAudits } = await supabase
          .from('application_audits')
          .select('application_id')
          .in('application_id', appIds);
        const existingSet = new Set((existingAudits || []).map((r) => r.application_id));
        const untriaged = (recentApps || []).filter((a) => !existingSet.has(a.id));

        if (untriaged.length > 0) {
          const clientIds = [...new Set(untriaged.map((a) => a.client_id).filter(Boolean))];
          const { data: clientRows } =
            clientIds.length > 0
              ? await supabase
                  .from('clients')
                  .select('id, allow_static_resume')
                  .in('id', clientIds)
                  .then((r) => (r.error ? { data: [] } : r))
              : { data: [] };
          const clientById = new Map((clientRows || []).map((c) => [c.id, c]));

          for (const app of untriaged) {
            await autoTriageApplication({
              supabase,
              application: app,
              client: clientById.get(app.client_id) || null,
              fallbackAuditorId: profile.id,
            });
          }
        }
      }
    } catch {
      // Non-fatal auto-triage backfill
    }
  }

  // Optional ATS < 90 pre-filter using partial index `applications_ats_below_90_idx`
  let below90AppIds = null;
  if (atsFilter === 'below_90') {
    const { data: lowAtsApps } = await supabase
      .from('applications')
      .select('id')
      .lt('ats_score', ATS_BENCHMARK_THRESHOLD)
      .not('ats_score', 'is', null)
      .order('applied_at', { ascending: false })
      .limit(1000);
    below90AppIds = (lowAtsApps || []).map((a) => a.id);
    if (below90AppIds.length === 0) {
      return res.status(200).json({
        audits: [],
        pagination: { page, pageSize, totalCount: 0, totalPages: 1 },
        queueStats: { totalPending: 0, highPriority: 0, belowAts90: 0 },
      });
    }
  }

  let query = supabase
    .from('application_audits')
    .select(
      `
      id,
      application_id,
      auditor_user_id,
      status,
      priority,
      source,
      quality_score,
      ai_scan_score,
      auto_triage_reason,
      triage_flags,
      comments,
      started_at,
      completed_at,
      created_at,
      updated_at
    `,
      { count: 'exact' }
    );

  if (statusFilter === 'open') {
    query = query.in('status', ['pending', 'in_review']);
  } else if (statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }

  if (['high', 'medium', 'low'].includes(priorityFilter)) {
    query = query.eq('priority', priorityFilter);
  }

  if (mineOnly) {
    query = query.eq('auditor_user_id', profile.id);
  }

  if (below90AppIds) {
    query = query.in('application_id', below90AppIds);
  }

  query = query.order('created_at', { ascending: false });

  // When searching across client/applicant/company names, fetch a wider bounded slice before slicing;
  // otherwise use exact SQL range() pagination for O(pageSize) performance even at 100,000+ rows!
  if (!search) {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);
  } else {
    query = query.limit(500);
  }

  const [
    { data: auditRows, count: rawCount, error: auditsError },
    pendingCountRes,
    highPriorityCountRes,
    belowAtsCountRes,
  ] = await Promise.all([
    query,
    supabase
      .from('application_audits')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'in_review']),
    supabase
      .from('application_audits')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'in_review'])
      .eq('priority', 'high'),
    supabase
      .from('applications')
      .select('id', { count: 'exact', head: true })
      .lt('ats_score', ATS_BENCHMARK_THRESHOLD)
      .not('ats_score', 'is', null),
  ]);

  if (auditsError) {
    throw new PortalApiError(500, 'The audit queue could not be loaded.');
  }

  const queueStats = {
    totalPending: Number(pendingCountRes?.count || 0),
    highPriority: Number(highPriorityCountRes?.count || 0),
    belowAts90: Number(belowAtsCountRes?.count || 0),
  };

  if (!auditRows?.length) {
    return res.status(200).json({
      audits: [],
      pagination: { page, pageSize, totalCount: 0, totalPages: 1 },
      queueStats,
    });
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

  let audits = auditRows.map((audit) => {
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

  // Sort high priority first within the page for triage efficiency
  const prioRank = { high: 0, medium: 1, low: 2 };
  audits.sort(
    (a, b) =>
      (prioRank[a.priority] ?? 1) - (prioRank[b.priority] ?? 1) ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  let totalCount = Number(rawCount ?? audits.length);
  if (search) {
    audits = audits.filter((a) =>
      [
        a.displayId,
        a.application?.company,
        a.application?.position,
        a.application?.client?.name,
        a.application?.createdBy?.name,
        a.auditor?.name,
        a.autoTriageReason,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(search))
    );
    totalCount = audits.length;
    const from = (page - 1) * pageSize;
    audits = audits.slice(from, from + pageSize);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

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

  const requestedApplicationId = String(req.body?.applicationId || '').trim();
  const targetAuditorId =
    ['chief_auditor', 'admin', 'operations'].includes(profile.role) && req.body?.auditorUserId
      ? String(req.body.auditorUserId).trim()
      : await pickLeastLoadedAuditorId(supabase, profile.id);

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
      source: requestedApplicationId ? 'manual' : 'random_audit',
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
