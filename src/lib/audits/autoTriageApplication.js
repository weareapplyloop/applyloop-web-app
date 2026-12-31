import { ATS_BENCHMARK_THRESHOLD } from '../ai/threeLensResumeScorer.js';

/**
 * Pure risk-based triage decision engine.
 * At scale (1,000s-100,000s of applications), 100% of applications receive zero-cost
 * deterministic checks at submit time:
 * - Flagged applications (ATS < 90, duplicate resume/snapshot, missing proof) ALWAYS enter the Audit Queue.
 * - Clean applications enter the Audit Queue only at the configured random QA sample rate (default 20%).
 */
export function evaluateAuditTriage({
  atsScore = null,
  hasSnapshot = false,
  duplicateResumeCount = 0,
  duplicateSnapshotCount = 0,
  allowStaticResume = false,
  minAtsThreshold = ATS_BENCHMARK_THRESHOLD,
  randomSamplePercent = 20,
  randomRoll = Math.random() * 100,
} = {}) {
  const flags = [];
  const threshold = Math.max(ATS_BENCHMARK_THRESHOLD, Number(minAtsThreshold || ATS_BENCHMARK_THRESHOLD));

  if (typeof atsScore === 'number' && atsScore < threshold) {
    flags.push({
      code: 'BELOW_ATS_THRESHOLD',
      severity: atsScore < 75 ? 'critical' : 'warning',
      message: `ATS score ${atsScore}% is below the ${threshold}% benchmark.`,
    });
  }

  if (duplicateResumeCount > 1 && !allowStaticResume) {
    flags.push({
      code: 'DUPLICATE_RESUME',
      severity: 'critical',
      message: `Identical resume reused across ${duplicateResumeCount} applications.`,
    });
  }

  if (duplicateSnapshotCount > 1) {
    flags.push({
      code: 'DUPLICATE_SNAPSHOT',
      severity: 'critical',
      message: `Identical proof snapshot reused across ${duplicateSnapshotCount} applications.`,
    });
  }

  if (!hasSnapshot) {
    flags.push({
      code: 'MISSING_SNAPSHOT',
      severity: 'warning',
      message: 'Submission confirmation snapshot not attached yet.',
    });
  }

  const hasCritical = flags.some((f) => f.severity === 'critical');
  const hasAnyFlag = flags.length > 0;

  if (hasAnyFlag) {
    return {
      shouldEnqueue: true,
      decision: hasCritical ? 'auto_flagged_high' : 'auto_flagged_medium',
      priority: hasCritical ? 'high' : 'medium',
      source: 'quality_query',
      flags,
      reason: flags.map((f) => f.message).join(' '),
    };
  }

  const samplePct = Math.min(100, Math.max(0, Number(randomSamplePercent ?? 20)));
  if (randomRoll < samplePct) {
    return {
      shouldEnqueue: true,
      decision: 'random_qa_sample',
      priority: 'low',
      source: 'random_audit',
      flags: [],
      reason: `Selected for ${samplePct}% random QA sampling.`,
    };
  }

  return {
    shouldEnqueue: false,
    decision: 'auto_passed_clean',
    priority: 'low',
    source: 'scheduled_review',
    flags: [],
    reason: 'Passed zero-cost pre-audit checks cleanly (ATS >= 90, unique resume & proof).',
  };
}

/**
 * Picks the least-loaded active Team Auditor (or Chief Auditor fallback) so queues
 * balance evenly across an auditing team at scale.
 */
export async function pickLeastLoadedAuditorId(supabase, fallbackUserId = null) {
  const { data: auditors } = await supabase
    .from('profiles')
    .select('id, role')
    .in('role', ['team_auditor', 'chief_auditor'])
    .eq('account_status', 'active')
    .limit(100);

  const pool = (auditors || []).filter((a) => a.role === 'team_auditor');
  const candidates = pool.length > 0 ? pool : auditors || [];
  if (candidates.length === 0) return fallbackUserId;
  if (candidates.length === 1) return candidates[0].id;

  const candidateIds = candidates.map((c) => c.id);
  const { data: activeRows } = await supabase
    .from('application_audits')
    .select('auditor_user_id')
    .in('auditor_user_id', candidateIds)
    .in('status', ['pending', 'in_review'])
    .limit(2000);

  const loadMap = new Map(candidateIds.map((id) => [id, 0]));
  (activeRows || []).forEach((r) => {
    if (loadMap.has(r.auditor_user_id)) {
      loadMap.set(r.auditor_user_id, loadMap.get(r.auditor_user_id) + 1);
    }
  });

  candidates.sort((a, b) => (loadMap.get(a.id) || 0) - (loadMap.get(b.id) || 0));
  return candidates[0].id;
}

/**
 * Runs O(log N) indexed SQL duplicate checks and auto-enqueues into `public.application_audits`
 * when risk-flagged or randomly QA-sampled.
 */
export async function autoTriageApplication({
  supabase,
  application,
  client = null,
  fallbackAuditorId = null,
  forceEnqueue = false,
}) {
  if (!supabase || !application?.id) return null;

  // Skip if already audited
  const { data: existing } = await supabase
    .from('application_audits')
    .select('id, status, priority')
    .eq('application_id', application.id)
    .maybeSingle();

  if (existing) {
    return { skipped: true, reason: 'already_enrolled', auditId: existing.id };
  }

  const [{ data: rules }, dupResumeRes, dupSnapRes] = await Promise.all([
    supabase.from('audit_rules').select('min_ats_score, random_sample_percent').eq('id', 'default').maybeSingle(),
    application.resume_content_hash && application.created_by
      ? supabase
          .from('applications')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', application.created_by)
          .eq('resume_content_hash', application.resume_content_hash)
      : Promise.resolve({ count: 0 }),
    application.proof_snapshot_hash && application.created_by
      ? supabase
          .from('applications')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', application.created_by)
          .eq('proof_snapshot_hash', application.proof_snapshot_hash)
      : Promise.resolve({ count: 0 }),
  ]);

  const triage = evaluateAuditTriage({
    atsScore: typeof application.ats_score === 'number' ? application.ats_score : null,
    hasSnapshot: Boolean(application.proof_snapshot_path),
    duplicateResumeCount: Number(dupResumeRes?.count || 0),
    duplicateSnapshotCount: Number(dupSnapRes?.count || 0),
    allowStaticResume: Boolean(client?.allow_static_resume),
    minAtsThreshold: Math.max(ATS_BENCHMARK_THRESHOLD, Number(rules?.min_ats_score || ATS_BENCHMARK_THRESHOLD)),
    randomSamplePercent: Number(rules?.random_sample_percent ?? 20),
  });

  if (!triage.shouldEnqueue && !forceEnqueue) {
    return { enqueued: false, triage };
  }

  const auditorUserId = await pickLeastLoadedAuditorId(supabase, fallbackAuditorId || application.created_by);
  if (!auditorUserId) {
    return { enqueued: false, triage, reason: 'no_auditor_available' };
  }

  const { data: created, error } = await supabase
    .from('application_audits')
    .insert({
      application_id: application.id,
      auditor_user_id: auditorUserId,
      status: 'pending',
      priority: triage.priority,
      source: triage.source,
      auto_triage_reason: triage.reason,
      triage_flags: triage.flags,
    })
    .select('id, status, priority, source')
    .single();

  if (error) {
    return { enqueued: false, triage, error: error.message };
  }

  return { enqueued: true, audit: created, triage };
}
