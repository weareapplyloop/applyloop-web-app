import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import {
  resolveActiveLlmConfig,
  runLlmCompletion,
} from '../../../lib/ai/llmClient';
import { auditApplicationQuality } from '../../../lib/audits/auditApplicationQuality';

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

    const limit = Math.min(25, Math.max(1, Number(req.body?.limit || 20)));
    const scope = String(req.body?.scope || 'all').toLowerCase(); // 'all' | 'pending'

    // 1. Auto-enroll any unaudited submitted applications so AI scan always picks them up!
    await ensureAuditRowsForRecentApplications({
      supabase,
      auditorUserId: profile.id,
      limit,
    });

    // 2. Load audits to scan
    let query = supabase
      .from('application_audits')
      .select('id, application_id, status, auditor_user_id, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (scope === 'pending') {
      query = query.in('status', ['pending', 'in_review']);
    }

    const { data: audits, error } = await query;
    if (error) {
      throw new PortalApiError(500, 'Unable to load audits for AI scan.');
    }

    const auditList = audits || [];
    if (auditList.length === 0) {
      return res.status(200).json({
        scannedCount: 0,
        flaggedCount: 0,
        minQualityThreshold: 85,
        provider: 'applyloop-deterministic',
        model: 'deterministic-rules',
        results: [],
      });
    }

    // 3. Load full application context (including sibling apps for duplicate-resume/snapshot/burst checks)
    const [
      { data: allApps },
      { data: clients },
      { data: profiles },
      { data: jobRequests },
      { data: rules },
    ] = await Promise.all([
      supabase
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
        .order('applied_at', { ascending: false })
        .limit(1000),
      supabase
        .from('clients')
        .select('id, user_id, allow_static_resume')
        .limit(500)
        .then((r) =>
          r.error
            ? supabase.from('clients').select('id, user_id').limit(500)
            : r
        ),
      supabase.from('profiles').select('id, full_name, email, role').limit(1000),
      supabase
        .from('client_job_requests')
        .select('id, client_id, status, created_at')
        .limit(1000)
        .then((r) => (r.error ? { data: [] } : r)),
      supabase.from('audit_rules').select('*').eq('id', 'default').maybeSingle(),
    ]);

    const appById = new Map((allApps || []).map((a) => [a.id, a]));
    const clientById = new Map((clients || []).map((c) => [c.id, c]));
    const profileById = new Map((profiles || []).map((p) => [p.id, p]));
    const jobReqById = new Map((jobRequests || []).map((jr) => [jr.id, jr]));

    const minQuality = Number(rules?.min_quality_score || 85);
    const activeLlm = await resolveActiveLlmConfig({ supabase });
    const results = [];

    for (const audit of auditList) {
      const app = appById.get(audit.application_id);
      if (!app) continue;

      const clientRow = clientById.get(app.client_id) || {};
      const clientProf = clientRow.user_id ? profileById.get(clientRow.user_id) : null;
      const applicantProf = app.created_by ? profileById.get(app.created_by) : null;
      const linkedReq = app.job_request_id ? jobReqById.get(app.job_request_id) : null;

      // Deterministic deep audit (format, duplicate resume w/ profile check, snapshots, timing, general errors)
      const deterministic = auditApplicationQuality({
        application: app,
        client: {
          ...clientRow,
          fullName: clientProf?.full_name || '',
        },
        allApplications: allApps || [],
        linkedJobRequest: linkedReq,
      });

      let score = deterministic.score;
      const flags = [...deterministic.flags];
      let aiNote = '';

      // Optional AI quality critique via configured Prompt Dept LLM (kept concise and additive)
      if (activeLlm && app.tailored_resume_text) {
        try {
          const completion = await runLlmCompletion({
            supabase,
            temperature: 0.1,
            maxTokens: 280,
            telemetry: {
              userId: profile.id,
              userRole: profile.role,
              clientId: app.client_id || null,
              workflow: 'ai_audit_scan',
            },
            systemPrompt:
              'You audit tailored job applications for ApplyLoop. Identify any formatting errors, generic/un-tailored bullets, or factual/relevance issues. Return ONLY valid JSON: {"score":0-100,"flags":["..."],"summary":"..."}',
            userPrompt: `Company: ${app.company}\nRole: ${app.position}\nJob Description excerpt:\n${String(
              Array.isArray(app.job_details) ? app.job_details.join('\n') : app.job_details || ''
            ).slice(0, 1400)}\n\nResume excerpt:\n${String(app.tailored_resume_text).slice(0, 2200)}`,
          });
          const text = String(completion?.text || '');
          const match = text.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (Number.isFinite(Number(parsed.score))) {
              const llmScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score))));
              // Blend deterministic hard-rule score with AI score (never let LLM override hard exploit/snapshot penalties)
              score = Math.min(score, Math.round((score * 0.65) + (llmScore * 0.35)));
            }
            if (Array.isArray(parsed.flags)) {
              for (const f of parsed.flags.slice(0, 4)) {
                const msg = String(f || '').trim();
                if (msg) flags.push({ category: 'ai', severity: 'warning', message: msg });
              }
            }
            if (parsed.summary) {
              aiNote = String(parsed.summary).trim();
            }
          }
        } catch {
          // Keep deterministic audit results if LLM times out
        }
      }

      const uniqueMessages = [];
      const dedupedFlags = [];
      for (const item of flags) {
        if (!uniqueMessages.includes(item.message)) {
          uniqueMessages.push(item.message);
          dedupedFlags.push(item);
        }
      }

      const passedThreshold =
        score >= minQuality &&
        dedupedFlags.filter((f) => f.severity === 'critical').length === 0;

      const summaryText =
        dedupedFlags.length === 0
          ? aiNote || 'Passed format, duplicate-resume, snapshot, timing, and link/JD checks.'
          : `${dedupedFlags.length} issue${dedupedFlags.length === 1 ? '' : 's'} flagged${
              aiNote ? ` — ${aiNote}` : ''
            }`;

      await supabase
        .from('application_audits')
        .update({
          ai_scan_score: score,
          priority:
            dedupedFlags.some((f) => f.severity === 'critical') ? 'high' : audit.priority || 'medium',
          ai_scan_summary: {
            flags: dedupedFlags.map((f) => f.message),
            structuredFlags: dedupedFlags,
            checks: deterministic.checks,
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
        passedThreshold,
        checks: deterministic.checks,
        staticResumeAllowed: deterministic.staticResumeAllowed,
        flags: dedupedFlags,
        summary: summaryText,
      });
    }

    return res.status(200).json({
      scannedCount: results.length,
      flaggedCount: results.filter((r) => !r.passedThreshold).length,
      minQualityThreshold: minQuality,
      provider: activeLlm?.provider || 'applyloop-deterministic',
      model: activeLlm?.model || 'deterministic-rules',
      results,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run AI audit scan.' : error.message,
    });
  }
}
