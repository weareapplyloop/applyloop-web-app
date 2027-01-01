import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

function formatWorkflowLabel(workflow) {
  const key = String(workflow || '').trim().toLowerCase();
  const labels = {
    tailored_resume: 'Tailored Resume',
    prompt_test: 'Prompt Testing',
    workshop_resume: 'Workshop Resume',
    workshop_audit: 'Resume Audit',
    workshop_analyze: 'JD Analysis',
    workshop_improve: 'Resume Improve',
    benchmark: 'Model Arena',
    audit_benchmark: '3-Lens Benchmark',
  };
  if (labels[key]) return labels[key];
  return key
    ? key
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : 'AI Workflow';
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['prompt_engineer', 'owner', 'admin'].includes(profile.role)) {
      throw new PortalApiError(403, 'Prompt Engineer or Owner access is required.');
    }

    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const [
      { data: templates, error: tplErr },
      { data: versions, error: verErr },
      { data: deployments, error: depErr },
      { data: testRuns, error: runErr },
      tokenLogsResult,
    ] = await Promise.all([
      supabase
        .from('ai_prompt_templates')
        .select('id, name, scope, workflow, client_id, domain_key, domain_label, composition, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('ai_prompt_versions')
        .select('id, template_id, version_number, status, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('ai_prompt_deployments')
        .select('id, template_id, version_id, model, deployed_at, deactivated_at')
        .order('deployed_at', { ascending: false }),
      supabase
        .from('ai_prompt_test_runs')
        .select('id, template_id, version_id, model, provider, review_status, tested_at')
        .order('tested_at', { ascending: false })
        .limit(200),
      supabase
        .from('ai_token_usage_logs')
        .select('workflow, model, total_tokens, created_at')
        .gte('created_at', since30d)
        .limit(1000)
        .then((r) => r, () => ({ data: [] })),
    ]);

    if (tplErr || verErr || depErr || runErr) {
      console.error('Prompt analytics query error:', { tplErr, verErr, depErr, runErr });
      throw new PortalApiError(500, 'Unable to load prompt analytics.');
    }

    const templateList = templates || [];
    const versionList = versions || [];
    const deploymentList = deployments || [];
    const runList = testRuns || [];
    const tokenLogs = Array.isArray(tokenLogsResult?.data) ? tokenLogsResult.data : [];

    const activeDeployments = deploymentList.filter((d) => !d.deactivated_at);
    const acceptedRuns = runList.filter((r) => r.review_status === 'accepted');
    const rejectedRuns = runList.filter((r) => r.review_status === 'rejected');
    const pendingRuns = runList.filter(
      (r) => !['accepted', 'rejected'].includes(r.review_status)
    );
    const reviewedCount = acceptedRuns.length + rejectedRuns.length;
    const acceptanceRate =
      reviewedCount > 0 ? Math.round((acceptedRuns.length / reviewedCount) * 100) : 0;

    const templateMap = new Map(templateList.map((t) => [t.id, t]));
    const versionMap = new Map(versionList.map((v) => [v.id, v]));

    const runsByTemplate = new Map();
    runList.forEach((run) => {
      const current = runsByTemplate.get(run.template_id) || {
        total: 0,
        accepted: 0,
        rejected: 0,
        pending: 0,
      };
      current.total += 1;
      if (run.review_status === 'accepted') current.accepted += 1;
      else if (run.review_status === 'rejected') current.rejected += 1;
      else current.pending += 1;
      runsByTemplate.set(run.template_id, current);
    });

    const topPrompts = templateList
      .map((tpl) => {
        const stats = runsByTemplate.get(tpl.id) || {
          total: 0,
          accepted: 0,
          rejected: 0,
          pending: 0,
        };
        const activeDep = activeDeployments.find((d) => d.template_id === tpl.id);
        const activeVer = activeDep ? versionMap.get(activeDep.version_id) : null;
        const tplReviewed = stats.accepted + stats.rejected;
        return {
          id: tpl.id,
          name: tpl.name,
          scope: tpl.scope,
          domainLabel: tpl.domain_label || '',
          workflow: tpl.workflow,
          modelId: activeDep?.model || '',
          activeVersionNumber: activeVer?.version_number || null,
          totalRuns: stats.total,
          acceptedRuns: stats.accepted,
          rejectedRuns: stats.rejected,
          pendingRuns: stats.pending,
          successRate:
            tplReviewed > 0
              ? Math.round((stats.accepted / tplReviewed) * 100)
              : stats.total > 0
                ? Math.round((stats.accepted / stats.total) * 100)
                : 0,
          isDeployed: Boolean(activeDep),
        };
      })
      .sort((a, b) => b.totalRuns - a.totalRuns || b.successRate - a.successRate)
      .slice(0, 10);

    // 1. Live Acceptance Trend (grouped by version or chronological run sequence so sparse data still plots cleanly)
    const chronologicalRuns = [...runList].reverse();
    const versionGroups = new Map();
    chronologicalRuns.forEach((run) => {
      const ver = versionMap.get(run.version_id);
      const label = ver ? `v${ver.version_number}` : 'Run';
      const bucket = versionGroups.get(label) || {
        label,
        total: 0,
        accepted: 0,
        rejected: 0,
        pending: 0,
      };
      bucket.total += 1;
      if (run.review_status === 'accepted') bucket.accepted += 1;
      else if (run.review_status === 'rejected') bucket.rejected += 1;
      else bucket.pending += 1;
      versionGroups.set(label, bucket);
    });

    // Build cumulative acceptance trend across each recorded test run (or by version when > 1 version has runs)
    let cumulativeReviewed = 0;
    let cumulativeAccepted = 0;
    const acceptanceTrend = chronologicalRuns.slice(-14).map((run, idx) => {
      const ver = versionMap.get(run.version_id);
      if (run.review_status === 'accepted') {
        cumulativeAccepted += 1;
        cumulativeReviewed += 1;
      } else if (run.review_status === 'rejected') {
        cumulativeReviewed += 1;
      }
      const dateStr = run.tested_at
        ? new Date(run.tested_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : `Run ${idx + 1}`;
      const rate =
        cumulativeReviewed > 0
          ? Math.round((cumulativeAccepted / cumulativeReviewed) * 100)
          : 0;
      return {
        label: `#${idx + 1} (${ver ? `v${ver.version_number}` : dateStr})`,
        date: dateStr,
        version: ver ? `v${ver.version_number}` : 'v1',
        status: run.review_status || 'pending',
        model: run.model || 'default',
        acceptanceRate: rate,
        runPassValue: run.review_status === 'accepted' ? 100 : run.review_status === 'rejected' ? 0 : 50,
      };
    });

    // 2. Usage breakdown by Model (test runs + review outcomes)
    const modelMap = new Map();
    runList.forEach((run) => {
      const key = run.model || 'default';
      const entry = modelMap.get(key) || {
        model: key,
        accepted: 0,
        rejected: 0,
        pending: 0,
        total: 0,
      };
      entry.total += 1;
      if (run.review_status === 'accepted') entry.accepted += 1;
      else if (run.review_status === 'rejected') entry.rejected += 1;
      else entry.pending += 1;
      modelMap.set(key, entry);
    });
    const modelUsage = Array.from(modelMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);

    // 3. Usage breakdown by AI Workflow (live 30d calls from ai_token_usage_logs)
    const workflowMap = new Map();
    tokenLogs.forEach((log) => {
      const key = log.workflow || 'ai_workflow';
      const entry = workflowMap.get(key) || {
        key,
        label: formatWorkflowLabel(key),
        calls: 0,
        tokens: 0,
      };
      entry.calls += 1;
      entry.tokens += Number(log.total_tokens || 0);
      workflowMap.set(key, entry);
    });
    const workflowUsage = Array.from(workflowMap.values())
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 6);

    // 4. Version breakdown
    const versionUsage = Array.from(versionGroups.values()).map((b) => {
      const rev = b.accepted + b.rejected;
      return {
        ...b,
        acceptanceRate: rev > 0 ? Math.round((b.accepted / rev) * 100) : 0,
      };
    });

    const recentActivity = runList.slice(0, 10).map((run) => {
      const ver = versionMap.get(run.version_id);
      return {
        id: run.id,
        templateName: templateMap.get(run.template_id)?.name || 'Prompt Template',
        scope: templateMap.get(run.template_id)?.scope || 'global',
        versionNumber: ver?.version_number || null,
        modelId: run.model || 'default',
        provider: run.provider || '',
        status: run.review_status || 'pending',
        createdAt: run.tested_at,
      };
    });

    return res.status(200).json({
      summary: {
        totalTemplates: templateList.length,
        globalTemplates: templateList.filter((t) => t.scope === 'global').length,
        domainTemplates: templateList.filter((t) => t.scope === 'domain').length,
        clientTemplates: templateList.filter((t) => t.scope === 'client').length,
        totalVersions: versionList.length,
        activeDeployments: activeDeployments.length,
        draftVersions: versionList.filter((v) => v.status === 'draft').length,
        totalTestRuns: runList.length,
        acceptedRuns: acceptedRuns.length,
        rejectedRuns: rejectedRuns.length,
        pendingRuns: pendingRuns.length,
        acceptanceRate,
      },
      charts: {
        acceptanceTrend,
        modelUsage,
        workflowUsage,
        versionUsage,
      },
      topPrompts,
      recentActivity,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load prompt analytics right now.' : error.message,
    });
  }
}
