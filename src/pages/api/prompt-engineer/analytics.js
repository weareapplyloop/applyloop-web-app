import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';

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

    const [
      { data: templates, error: tplErr },
      { data: versions, error: verErr },
      { data: deployments, error: depErr },
      { data: testRuns, error: runErr },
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
    ]);

    if (tplErr || verErr || depErr || runErr) {
      console.error('Prompt analytics query error:', { tplErr, verErr, depErr, runErr });
      throw new PortalApiError(500, 'Unable to load prompt analytics.');
    }

    const templateList = templates || [];
    const versionList = versions || [];
    const deploymentList = deployments || [];
    const runList = testRuns || [];

    const activeDeployments = deploymentList.filter((d) => !d.deactivated_at);
    const acceptedRuns = runList.filter((r) => r.review_status === 'accepted');
    const rejectedRuns = runList.filter((r) => r.review_status === 'rejected');
    const reviewedCount = acceptedRuns.length + rejectedRuns.length;
    const acceptanceRate =
      reviewedCount > 0 ? Math.round((acceptedRuns.length / reviewedCount) * 100) : 0;

    const templateMap = new Map(templateList.map((t) => [t.id, t]));
    const runsByTemplate = new Map();
    runList.forEach((run) => {
      const current = runsByTemplate.get(run.template_id) || { total: 0, accepted: 0 };
      current.total += 1;
      if (run.review_status === 'accepted') current.accepted += 1;
      runsByTemplate.set(run.template_id, current);
    });

    const topPrompts = templateList
      .map((tpl) => {
        const stats = runsByTemplate.get(tpl.id) || { total: 0, accepted: 0 };
        const activeDep = activeDeployments.find((d) => d.template_id === tpl.id);
        return {
          id: tpl.id,
          name: tpl.name,
          scope: tpl.scope,
          domainLabel: tpl.domain_label || '',
          workflow: tpl.workflow,
          modelId: activeDep?.model || '',
          totalRuns: stats.total,
          acceptedRuns: stats.accepted,
          successRate: stats.total > 0 ? Math.round((stats.accepted / stats.total) * 100) : 0,
          isDeployed: Boolean(activeDep),
        };
      })
      .sort((a, b) => b.totalRuns - a.totalRuns || b.successRate - a.successRate)
      .slice(0, 10);

    const recentActivity = runList.slice(0, 10).map((run) => ({
      id: run.id,
      templateName: templateMap.get(run.template_id)?.name || 'Prompt Template',
      scope: templateMap.get(run.template_id)?.scope || 'global',
      modelId: run.model || 'default',
      provider: run.provider || '',
      status: run.review_status || 'pending',
      createdAt: run.tested_at,
    }));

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
        acceptanceRate,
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
