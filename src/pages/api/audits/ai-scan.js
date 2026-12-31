import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { auditApplicationQuality } from '../../../lib/audits/auditApplicationQuality';
import { ATS_BENCHMARK_THRESHOLD } from '../../../lib/ai/threeLensResumeScorer';
import { runFreeAiThreeLensBenchmark } from '../../../lib/ai/freeAiThreeLensBenchmark';

export const config = {
  maxDuration: 60,
};

/**
 * Ensures recent submitted applications in `public.applications` have corresponding
 * `application_audits` rows so AI Audit & Audit Queue never miss live applications.
 */
async function ensureAuditRowsForRecentApplications({
  supabase,
  auditorUserId,
  limit = 20,
}) {
  const { data: recentApps } = await supabase
    .from('applications')
    .select('id, created_at')
    .order('applied_at', { ascending: false })
    .limit(Math.max(limit * 2, 40));

  const appIds = (recentApps || []).map((a) => a.id).filter(Boolean);
  if (appIds.length === 0) return;

  const { data: existingAudits } = await supabase
    .from('application_audits')
    .select('application_id')
    .in('application_id', appIds);

  const existingSet = new Set((existingAudits || []).map((r) => r.application_id));
  const missingIds = appIds.filter((id) => !existingSet.has(id));
  if (missingIds.length === 0) return;

  const inserts = missingIds.map((applicationId) => ({
    application_id: applicationId,
    auditor_user_id: auditorUserId,
    status: 'pending',
    priority: 'medium',
    source: 'scheduled_review',
  }));

  await supabase.from('application_audits').insert(inserts);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['team_auditor', 'chief_auditor', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Auditor access is required.');
    }

    const limit = Math.min(50, Math.max(1, Number(req.body?.limit || 20)));
    const scope = String(req.body?.scope || 'all').toLowerCase(); // 'all' | 'pending' | 'high_risk'

    // 1. Auto-enroll any unaudited submitted applications so AI scan always picks them up!
    await ensureAuditRowsForRecentApplications({
      supabase,
      auditorUserId: profile.id,
      limit,
    });

    // 2. Load audits to scan (risk-prioritized when scope === 'high_risk')
    let query = supabase
      .from('application_audits')
      .select('id, application_id, status, priority, auditor_user_id, created_at');

    if (scope === 'pending') {
      query = query.in('status', ['pending', 'in_review']);
    } else if (scope === 'high_risk') {
      query = query.in('status', ['pending', 'in_review']).eq('priority', 'high');
    }

    query = query.order('created_at', { ascending: false }).limit(limit);

    const { data: audits, error } = await query;
    if (error) {
      throw new PortalApiError(500, 'Unable to load audits for AI scan.');
    }

    const auditList = audits || [];
    if (auditList.length === 0) {
      return res.status(200).json({
        scannedCount: 0,
        flaggedCount: 0,
        minQualityThreshold: ATS_BENCHMARK_THRESHOLD,
        provider: 'applyloop-deterministic',
        model: 'deterministic-rules',
        results: [],
      });
    }

    // 3. Targeted O(B log N) indexed lookups — only load batch applications + matching hash siblings
    const batchAppIds = [...new Set(auditList.map((a) => a.application_id).filter(Boolean))];
    const { data: batchApps } = await supabase
      .from('applications')
      .select(
        [
          'id',
          'client_id',
          'job_request_id',
          'created_by',
          'company',
          'position',
          'location',
          'status',
          'applied_at',
          'created_at',
          'job_url',
          'job_details',
          'resume_name',
          'tailored_resume_text',
          'tailored_resume_pdf_path',
          'proof_snapshot_path',
          'proof_snapshot_name',
          'proof_snapshot_hash',
          'resume_content_hash',
          'drive_snapshot_url',
        ].join(', ')
      )
      .in('id', batchAppIds);

    const batchAppList = batchApps || [];
    const batchClientIds = [...new Set(batchAppList.map((a) => a.client_id).filter(Boolean))];
    const batchCreatorIds = [...new Set(batchAppList.map((a) => a.created_by).filter(Boolean))];
    const batchJobReqIds = [...new Set(batchAppList.map((a) => a.job_request_id).filter(Boolean))];
    const batchResumeHashes = [...new Set(batchAppList.map((a) => a.resume_content_hash).filter(Boolean))];
    const batchSnapshotHashes = [...new Set(batchAppList.map((a) => a.proof_snapshot_hash).filter(Boolean))];

    const [
      dupResumeRes,
      dupSnapshotRes,
      recentCreatorBurstRes,
      clientsRes,
      jobReqsRes,
      rulesRes,
    ] = await Promise.all([
      batchResumeHashes.length > 0
        ? supabase
            .from('applications')
            .select('id, client_id, created_by, company, resume_content_hash, applied_at')
            .in('resume_content_hash', batchResumeHashes)
            .limit(300)
        : Promise.resolve({ data: [] }),
      batchSnapshotHashes.length > 0
        ? supabase
            .from('applications')
            .select('id, client_id, created_by, company, proof_snapshot_hash, applied_at')
            .in('proof_snapshot_hash', batchSnapshotHashes)
            .limit(300)
        : Promise.resolve({ data: [] }),
      batchCreatorIds.length > 0
        ? supabase
            .from('applications')
            .select('id, client_id, created_by, applied_at, created_at')
            .in('created_by', batchCreatorIds)
            .order('applied_at', { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] }),
      batchClientIds.length > 0
        ? supabase
            .from('clients')
            .select('id, user_id, allow_static_resume')
            .in('id', batchClientIds)
            .then((r) =>
              r.error ? supabase.from('clients').select('id, user_id').in('id', batchClientIds) : r
            )
        : Promise.resolve({ data: [] }),
      batchJobReqIds.length > 0
        ? supabase
            .from('client_job_requests')
            .select('id, client_id, status, created_at')
            .in('id', batchJobReqIds)
            .then((r) => (r.error ? { data: [] } : r))
        : Promise.resolve({ data: [] }),
      supabase.from('audit_rules').select('*').eq('id', 'default').maybeSingle(),
    ]);

    const clients = clientsRes?.data || [];
    const jobRequests = jobReqsRes?.data || [];
    const rules = rulesRes?.data || null;

    const neededProfileIds = [
      ...new Set(
        [...batchCreatorIds, ...clients.map((c) => c.user_id)].filter(Boolean)
      ),
    ];
    const { data: profiles } =
      neededProfileIds.length > 0
        ? await supabase
            .from('profiles')
            .select('id, full_name, email, role')
            .in('id', neededProfileIds)
        : { data: [] };

    // Merge batch apps + indexed hash/burst siblings cleanly without scanning whole DB
    const siblingMap = new Map();
    [
      ...batchAppList,
      ...(dupResumeRes?.data || []),
      ...(dupSnapshotRes?.data || []),
      ...(recentCreatorBurstRes?.data || []),
    ].forEach((row) => {
      if (!row?.id) return;
      siblingMap.set(row.id, { ...(siblingMap.get(row.id) || {}), ...row });
    });
    const allApps = Array.from(siblingMap.values());

    const appById = new Map(batchAppList.map((a) => [a.id, a]));
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const profileById = new Map((profiles || []).map((p) => [p.id, p]));
    const jobReqById = new Map(jobRequests.map((jr) => [jr.id, jr]));

    const minQuality = Math.max(
      ATS_BENCHMARK_THRESHOLD,
      Number(rules?.min_quality_score || ATS_BENCHMARK_THRESHOLD)
    );
    const results = [];
    let lastModelUsed = 'applyloop-deterministic-free';

    for (const audit of auditList) {
      const app = appById.get(audit.application_id);
      if (!app) continue;

      const clientRow = clientById.get(app.client_id) || {};
      const clientProf = clientRow.user_id ? profileById.get(clientRow.user_id) : null;
      const applicantProf = app.created_by ? profileById.get(app.created_by) : null;
      const linkedReq = app.job_request_id ? jobReqById.get(app.job_request_id) : null;

      // 1. Deterministic deep audit (format, duplicate resume w/ profile check, snapshots, timing, general errors)
      const deterministic = auditApplicationQuality({
        application: app,
        client: {
          ...clientRow,
          fullName: clientProf?.full_name || '',
        },
        allApplications: allApps || [],
        linkedJobRequest: linkedReq,
      });

      // 2. Zero-cost Free Local AI (Ollama) + Deterministic 3-Lens Benchmark (ATS >= 90, Recruiter, Hiring Manager)
      const jdText = Array.isArray(app.job_details)
        ? app.job_details.join('\n')
        : String(app.job_details || '');
      const threeLens = await runFreeAiThreeLensBenchmark({
        supabase,
        resumeText: app.tailored_resume_text || '',
        jobDescription: jdText,
        company: app.company || '',
        position: app.position || '',
        preferFreeLocal: true,
        telemetry: {
          userId: profile.id,
          userRole: profile.role,
          clientId: app.client_id || null,
          workflow: 'ai_audit_free_three_lens',
        },
      });
      if (threeLens.modelUsed) lastModelUsed = threeLens.modelUsed;

      // Persist 3-lens scores directly onto public.applications so Watchtower & all dashboards scale cleanly
      await supabase
        .from('applications')
        .update({
          ats_score: threeLens.atsScore,
          recruiter_score: threeLens.recruiterScore,
          hiring_manager_score: threeLens.hiringManagerScore,
          scoring_summary: threeLens,
          scoring_source: threeLens.scoringSource || 'deterministic',
          scored_at: new Date().toISOString(),
        })
        .eq('id', app.id);

      const flags = [...deterministic.flags];
      if (!threeLens.meetsAtsThreshold) {
        flags.unshift({
          category: 'ats_benchmark',
          severity: threeLens.atsScore < 75 ? 'critical' : 'warning',
          message: `ATS Score ${threeLens.atsScore}% is below the ${ATS_BENCHMARK_THRESHOLD}% benchmark (Recruiter ${threeLens.recruiterScore}% · Hiring Manager ${threeLens.hiringManagerScore}%).${
            threeLens.missingTopKeywords?.length
              ? ` Missing JD keywords: ${threeLens.missingTopKeywords.slice(0, 5).join(', ')}.`
              : ''
          }`,
        });
      }

      const uniqueMessages = [];
      const dedupedFlags = [];
      for (const item of flags) {
        if (!uniqueMessages.includes(item.message)) {
          uniqueMessages.push(item.message);
          dedupedFlags.push(item);
        }
      }

      const score = Math.min(deterministic.score, threeLens.overallScore || deterministic.score);
      const passedThreshold =
        threeLens.meetsAtsThreshold &&
        score >= minQuality &&
        dedupedFlags.filter((f) => f.severity === 'critical').length === 0;

      const summaryText =
        dedupedFlags.length === 0
          ? threeLens.summary
          : `${dedupedFlags.length} issue${dedupedFlags.length === 1 ? '' : 's'} flagged · ATS ${threeLens.atsScore}% · Recruiter ${threeLens.recruiterScore}% · HM ${threeLens.hiringManagerScore}%`;

      await supabase
        .from('application_audits')
        .update({
          ai_scan_score: score,
          priority:
            !threeLens.meetsAtsThreshold || dedupedFlags.some((f) => f.severity === 'critical')
              ? 'high'
              : audit.priority || 'medium',
          ai_scan_summary: {
            flags: dedupedFlags.map((f) => f.message),
            structuredFlags: dedupedFlags,
            checks: {
              ...deterministic.checks,
              atsBenchmarkOk: threeLens.meetsAtsThreshold,
            },
            threeLens: {
              atsScore: threeLens.atsScore,
              recruiterScore: threeLens.recruiterScore,
              hiringManagerScore: threeLens.hiringManagerScore,
              threshold: ATS_BENCHMARK_THRESHOLD,
              meetsAtsThreshold: threeLens.meetsAtsThreshold,
              scoringSource: threeLens.scoringSource,
            },
            staticResumeAllowed: deterministic.staticResumeAllowed,
            summary: summaryText,
            scannedAt: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', audit.id);

      results.push({
        auditId: audit.id,
        applicationId: audit.application_id,
        clientName: clientProf?.full_name || 'Client',
        applicantName: applicantProf?.full_name || 'Applicant',
        company: app.company || 'Application',
        position: app.position || '',
        appliedAt: app.applied_at || app.created_at,
        score,
        atsScore: threeLens.atsScore,
        recruiterScore: threeLens.recruiterScore,
        hiringManagerScore: threeLens.hiringManagerScore,
        meetsAtsThreshold: threeLens.meetsAtsThreshold,
        scoringSource: threeLens.scoringSource,
        aiVerdict: threeLens.aiVerdict || '',
        missingTopKeywords: threeLens.missingTopKeywords || [],
        passedThreshold,
        checks: {
          ...deterministic.checks,
          atsBenchmarkOk: threeLens.meetsAtsThreshold,
        },
        staticResumeAllowed: deterministic.staticResumeAllowed,
        flags: dedupedFlags,
        summary: summaryText,
      });
    }

    return res.status(200).json({
      scannedCount: results.length,
      flaggedCount: results.filter((r) => !r.passedThreshold).length,
      belowAtsThresholdCount: results.filter((r) => !r.meetsAtsThreshold).length,
      minQualityThreshold: minQuality,
      atsThreshold: ATS_BENCHMARK_THRESHOLD,
      provider: lastModelUsed.startsWith('local_ollama:') ? 'local_ollama' : 'applyloop-deterministic',
      model: lastModelUsed,
      results,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run AI audit scan.' : error.message,
    });
  }
}
