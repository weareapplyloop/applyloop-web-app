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

  if (!Number.isFinite(atsScore)) {
    flags.push({ code: 'UNSCORED', severity: 'warning', message: 'ATS score unavailable. Review required.' });
  } else if (atsScore < threshold) {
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

  const version = JSON.stringify([application.resume_content_hash, application.proof_snapshot_hash,
    application.ats_score, Boolean(application.proof_snapshot_path), Boolean(client?.allow_static_resume)]);
  if (application.triage_decision?.version === version) return application.triage_decision;

  const [{ data: rules, error: rulesError }, dupResumeRes, dupSnapRes] = await Promise.all([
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

  if (rulesError || dupResumeRes.error || dupSnapRes.error) throw new Error('Triage inputs unavailable.');
  const triage = evaluateAuditTriage({
    atsScore: typeof application.ats_score === 'number' ? application.ats_score : null,
    hasSnapshot: Boolean(application.proof_snapshot_path),
    duplicateResumeCount: Number(dupResumeRes?.count || 0),
    duplicateSnapshotCount: Number(dupSnapRes?.count || 0),
    allowStaticResume: Boolean(client?.allow_static_resume),
    minAtsThreshold: Math.max(ATS_BENCHMARK_THRESHOLD, Number(rules?.min_ats_score || ATS_BENCHMARK_THRESHOLD)),
    randomSamplePercent: Number(rules?.random_sample_percent ?? 20),
  });

  const { data, error } = await supabase.rpc('save_triage', {
    p_id: application.id, p_version: version, p_actor: fallbackAuditorId || application.created_by,
    p_result: { ...triage, shouldEnqueue: triage.shouldEnqueue || forceEnqueue },
  });
  if (error) throw error;
  return data;
}
