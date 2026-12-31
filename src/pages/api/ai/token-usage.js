import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { createTokenEscalation } from '../../../lib/ai/tokenTelemetry';

const VIEW_ROLES = [
  'owner',
  'admin',
  'operations',
  'prompt_engineer',
  'chief_applicant',
  'chief_auditor',
];

const MANAGE_BUDGET_ROLES = ['owner', 'admin', 'prompt_engineer'];

function startOfUtcDayIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

function startOfUtcMonthIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST', 'PUT'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, PUT');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    if (!VIEW_ROLES.includes(profile.role)) {
      throw new PortalApiError(403, 'Staff leadership or Prompt Engineer access is required.');
    }

    // -------------------------------------------------------------------------
    // GET: Full Token Utilization Observability Payload
    // -------------------------------------------------------------------------
    if (req.method === 'GET') {
      const days = Math.min(90, Math.max(1, Number(req.query.days || 30)));
      const sinceIso = new Date(Date.now() - days * 86400 * 1000).toISOString();
      const dayIso = startOfUtcDayIso();
      const monthIso = startOfUtcMonthIso();

      const [
        { data: logs, error: logsErr },
        { data: budgets, error: budgetsErr },
        { data: allProfiles },
        { data: allClients },
        { data: tokenEscalations },
      ] = await Promise.all([
        supabase
          .from('ai_token_usage_logs')
          .select('*')
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false })
          .limit(3000),
        supabase
          .from('ai_token_budgets')
          .select('*')
          .order('scope', { ascending: true }),
        supabase
          .from('profiles')
          .select('id, full_name, email, role, account_status')
          .order('full_name', { ascending: true }),
        supabase.from('clients').select('id, user_id'),
        supabase
          .from('chief_applicant_escalations')
          .select('id, title, description, severity, status, client_id, created_at')
          .ilike('title', '[Token%')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (logsErr || budgetsErr) {
        throw new PortalApiError(500, 'Unable to load AI token usage data.');
      }

      const profileMap = new Map((allProfiles || []).map((p) => [p.id, p]));
      const clientMap = new Map();
      (allClients || []).forEach((c) => {
        const p = profileMap.get(c.user_id);
        clientMap.set(c.id, {
          id: c.id,
          name: p?.full_name || p?.email || 'Client',
          email: p?.email || '',
        });
      });

      const budgetByRole = new Map();
      const budgetByUser = new Map();
      const budgetByClient = new Map();
      let platformBudget = null;

      (budgets || []).forEach((b) => {
        if (b.scope === 'platform') platformBudget = b;
        if (b.scope === 'role' && b.target_role) budgetByRole.set(b.target_role, b);
        if (b.scope === 'user' && b.target_user_id) budgetByUser.set(b.target_user_id, b);
        if (b.scope === 'client' && b.target_client_id) budgetByClient.set(b.target_client_id, b);
      });

      let totalTokens = 0;
      let promptTokens = 0;
      let completionTokens = 0;
      let estimatedCostUsd = 0;
      let todayTokens = 0;
      let todayCostUsd = 0;
      let monthTokens = 0;
      let errorCalls = 0;
      let blockedCalls = 0;
      let latencySum = 0;
      let latencyCount = 0;

      const userAgg = new Map();
      const roleAgg = new Map();
      const clientAgg = new Map();
      const modelAgg = new Map();
      const workflowAgg = new Map();

      (logs || []).forEach((row) => {
        const t = Number(row.total_tokens) || 0;
        const pTok = Number(row.prompt_tokens) || 0;
        const cTok = Number(row.completion_tokens) || 0;
        const cost = Number(row.estimated_cost_usd) || 0;
        const isToday = row.created_at >= dayIso;
        const isThisMonth = row.created_at >= monthIso;

        if (row.status === 'error') errorCalls += 1;
        if (row.status === 'blocked') blockedCalls += 1;
        if (Number.isFinite(Number(row.latency_ms)) && row.latency_ms > 0) {
          latencySum += Number(row.latency_ms);
          latencyCount += 1;
        }

        totalTokens += t;
        promptTokens += pTok;
        completionTokens += cTok;
        estimatedCostUsd += cost;
        if (isToday) {
          todayTokens += t;
          todayCostUsd += cost;
        }
        if (isThisMonth) {
          monthTokens += t;
        }

        // By User
        const uid = row.user_id || `system:${row.user_role || 'system'}`;
        const prof = row.user_id ? profileMap.get(row.user_id) : null;
        if (!userAgg.has(uid)) {
          userAgg.set(uid, {
            userId: row.user_id || null,
            fullName: prof?.full_name || prof?.email || 'System / Automated',
            email: prof?.email || '',
            role: prof?.role || row.user_role || 'system',
            totalTokens: 0,
            promptTokens: 0,
            completionTokens: 0,
            todayTokens: 0,
            monthTokens: 0,
            calls: 0,
            errorCalls: 0,
            blockedCalls: 0,
            estimatedCostUsd: 0,
            lastActiveAt: row.created_at,
          });
        }
        const u = userAgg.get(uid);
        u.totalTokens += t;
        u.promptTokens += pTok;
        u.completionTokens += cTok;
        if (isToday) u.todayTokens += t;
        if (isThisMonth) u.monthTokens += t;
        u.calls += 1;
        if (row.status === 'error') u.errorCalls += 1;
        if (row.status === 'blocked') u.blockedCalls += 1;
        u.estimatedCostUsd += cost;

        // By Role
        const roleKey = prof?.role || row.user_role || 'system';
        if (!roleAgg.has(roleKey)) {
          roleAgg.set(roleKey, {
            role: roleKey,
            totalTokens: 0,
            todayTokens: 0,
            monthTokens: 0,
            calls: 0,
            estimatedCostUsd: 0,
            userIds: new Set(),
          });
        }
        const r = roleAgg.get(roleKey);
        r.totalTokens += t;
        if (isToday) r.todayTokens += t;
        if (isThisMonth) r.monthTokens += t;
        r.calls += 1;
        r.estimatedCostUsd += cost;
        if (row.user_id) r.userIds.add(row.user_id);

        // By Client
        if (row.client_id) {
          const cInfo = clientMap.get(row.client_id);
          if (!clientAgg.has(row.client_id)) {
            clientAgg.set(row.client_id, {
              clientId: row.client_id,
              clientName: cInfo?.name || 'Client',
              clientEmail: cInfo?.email || '',
              totalTokens: 0,
              todayTokens: 0,
              monthTokens: 0,
              calls: 0,
              estimatedCostUsd: 0,
            });
          }
          const c = clientAgg.get(row.client_id);
          c.totalTokens += t;
          if (isToday) c.todayTokens += t;
          if (isThisMonth) c.monthTokens += t;
          c.calls += 1;
          c.estimatedCostUsd += cost;
        }

        // By Provider + Model
        const pmKey = `${row.provider}::${row.model}`;
        if (!modelAgg.has(pmKey)) {
          modelAgg.set(pmKey, {
            provider: row.provider,
            model: row.model,
            totalTokens: 0,
            calls: 0,
            estimatedCostUsd: 0,
          });
        }
        const pm = modelAgg.get(pmKey);
        pm.totalTokens += t;
        pm.calls += 1;
        pm.estimatedCostUsd += cost;

        // By Workflow
        const wfKey = row.workflow || 'general';
        if (!workflowAgg.has(wfKey)) {
          workflowAgg.set(wfKey, {
            workflow: wfKey,
            totalTokens: 0,
            calls: 0,
            estimatedCostUsd: 0,
          });
        }
        const wf = workflowAgg.get(wfKey);
        wf.totalTokens += t;
        wf.calls += 1;
        wf.estimatedCostUsd += cost;
      });

      const byUser = Array.from(userAgg.values())
        .map((u) => {
          const userBudget = u.userId ? budgetByUser.get(u.userId) : null;
          const roleBudget = budgetByRole.get(u.role) || null;
          const effectiveBudget = userBudget || roleBudget;
          const dailyLimit = effectiveBudget?.daily_token_limit || null;
          const dailyUtilizationPct = dailyLimit
            ? Math.min(999, Math.round((u.todayTokens / dailyLimit) * 100))
            : null;
          return {
            ...u,
            estimatedCostUsd: Number(u.estimatedCostUsd.toFixed(4)),
            dailyLimit,
            monthlyLimit: effectiveBudget?.monthly_token_limit || null,
            dailyUtilizationPct,
            warningThresholdPct: effectiveBudget?.warning_threshold_pct || 80,
            isThrottled: Boolean(userBudget?.is_throttled || roleBudget?.is_throttled),
            hasUserBudget: Boolean(userBudget),
          };
        })
        .sort((a, b) => b.totalTokens - a.totalTokens);

      const byRole = Array.from(roleAgg.values())
        .map((r) => {
          const rb = budgetByRole.get(r.role) || null;
          const dailyLimit = rb?.daily_token_limit || null;
          return {
            role: r.role,
            totalTokens: r.totalTokens,
            todayTokens: r.todayTokens,
            monthTokens: r.monthTokens,
            calls: r.calls,
            activeUsers: r.userIds.size,
            estimatedCostUsd: Number(r.estimatedCostUsd.toFixed(4)),
            dailyLimit,
            monthlyLimit: rb?.monthly_token_limit || null,
            dailyUtilizationPct: dailyLimit ? Math.round((r.todayTokens / dailyLimit) * 100) : null,
            isThrottled: Boolean(rb?.is_throttled),
          };
        })
        .sort((a, b) => b.totalTokens - a.totalTokens);

      const byClient = Array.from(clientAgg.values())
        .map((c) => {
          const cb = budgetByClient.get(c.clientId) || null;
          return {
            ...c,
            estimatedCostUsd: Number(c.estimatedCostUsd.toFixed(4)),
            dailyLimit: cb?.daily_token_limit || null,
            isThrottled: Boolean(cb?.is_throttled),
          };
        })
        .sort((a, b) => b.totalTokens - a.totalTokens);

      const byProviderModel = Array.from(modelAgg.values())
        .map((m) => ({ ...m, estimatedCostUsd: Number(m.estimatedCostUsd.toFixed(4)) }))
        .sort((a, b) => b.totalTokens - a.totalTokens);

      const byWorkflow = Array.from(workflowAgg.values())
        .map((w) => ({ ...w, estimatedCostUsd: Number(w.estimatedCostUsd.toFixed(4)) }))
        .sort((a, b) => b.totalTokens - a.totalTokens);

      const enrichedBudgets = (budgets || []).map((b) => {
        let targetName = b.label || b.scope;
        let usedToday = 0;
        let usedMonth = 0;

        if (b.scope === 'platform') {
          targetName = b.label || 'Platform-Wide';
          usedToday = todayTokens;
          usedMonth = monthTokens;
        } else if (b.scope === 'role') {
          targetName = b.label || `Role: ${b.target_role}`;
          const rRow = roleAgg.get(b.target_role);
          usedToday = rRow?.todayTokens || 0;
          usedMonth = rRow?.monthTokens || 0;
        } else if (b.scope === 'user') {
          const prof = profileMap.get(b.target_user_id);
          targetName = b.label || prof?.full_name || prof?.email || 'User';
          const uRow = userAgg.get(b.target_user_id);
          usedToday = uRow?.todayTokens || 0;
          usedMonth = uRow?.monthTokens || 0;
        } else if (b.scope === 'client') {
          const cInfo = clientMap.get(b.target_client_id);
          targetName = b.label || cInfo?.name || 'Client';
          const cRow = clientAgg.get(b.target_client_id);
          usedToday = cRow?.todayTokens || 0;
          usedMonth = cRow?.monthTokens || 0;
        }

        return {
          id: b.id,
          scope: b.scope,
          targetRole: b.target_role,
          targetUserId: b.target_user_id,
          targetClientId: b.target_client_id,
          label: targetName,
          dailyTokenLimit: b.daily_token_limit,
          monthlyTokenLimit: b.monthly_token_limit,
          warningThresholdPct: b.warning_threshold_pct,
          enforceHardCap: Boolean(b.enforce_hard_cap),
          autoEscalate: Boolean(b.auto_escalate),
          isThrottled: Boolean(b.is_throttled),
          usedToday,
          usedMonth,
          dailyUtilizationPct: b.daily_token_limit
            ? Math.round((usedToday / b.daily_token_limit) * 100)
            : null,
          monthlyUtilizationPct: b.monthly_token_limit
            ? Math.round((usedMonth / b.monthly_token_limit) * 100)
            : null,
        };
      });

      const recentLogs = (logs || []).slice(0, 40).map((row) => {
        const prof = row.user_id ? profileMap.get(row.user_id) : null;
        const cInfo = row.client_id ? clientMap.get(row.client_id) : null;
        return {
          id: row.id,
          userId: row.user_id,
          userName: prof?.full_name || prof?.email || 'System',
          userRole: prof?.role || row.user_role || 'system',
          clientName: cInfo?.name || null,
          workflow: row.workflow,
          provider: row.provider,
          model: row.model,
          promptTokens: row.prompt_tokens,
          completionTokens: row.completion_tokens,
          totalTokens: row.total_tokens,
          estimatedCostUsd: Number(row.estimated_cost_usd || 0),
          latencyMs: row.latency_ms,
          status: row.status,
          errorMessage: row.error_message,
          createdAt: row.created_at,
        };
      });

      const staffUsers = (allProfiles || [])
        .filter((p) => p.role !== 'user_client')
        .map((p) => ({
          id: p.id,
          fullName: p.full_name || p.email || 'Staff',
          email: p.email || '',
          role: p.role,
          accountStatus: p.account_status || 'active',
        }));

      const platformDailyLimit = platformBudget?.daily_token_limit || null;

      return res.status(200).json({
        days,
        canManageBudgets: MANAGE_BUDGET_ROLES.includes(profile.role),
        summary: {
          totalTokens,
          promptTokens,
          completionTokens,
          totalCalls: (logs || []).length,
          errorCalls,
          blockedCalls,
          estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)),
          todayTokens,
          todayCostUsd: Number(todayCostUsd.toFixed(4)),
          platformDailyLimit,
          platformDailyPct: platformDailyLimit
            ? Math.round((todayTokens / platformDailyLimit) * 100)
            : null,
          avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
          activeUsersCount: userAgg.size,
          throttledBudgetsCount: (budgets || []).filter((b) => b.is_throttled).length,
          openTokenEscalations: (tokenEscalations || []).filter((e) => e.status !== 'resolved').length,
        },
        byUser,
        byRole,
        byClient,
        byProviderModel,
        byWorkflow,
        budgets: enrichedBudgets,
        recentLogs,
        staffUsers,
        recentTokenEscalations: tokenEscalations || [],
      });
    }

    // -------------------------------------------------------------------------
    // POST: Create or update a Token Budget / Throttle Rule
    // -------------------------------------------------------------------------
    if (req.method === 'POST') {
      if (!MANAGE_BUDGET_ROLES.includes(profile.role)) {
        throw new PortalApiError(403, 'Only Owner, Admin, or Prompt Engineer can modify token budgets.');
      }

      const body = req.body || {};
      const scope = String(body.scope || '').trim().toLowerCase();
      if (!['platform', 'role', 'user', 'client'].includes(scope)) {
        throw new PortalApiError(400, 'Scope must be platform, role, user, or client.');
      }

      const targetRole = scope === 'role' ? String(body.targetRole || '').trim() : null;
      const targetUserId = scope === 'user' ? String(body.targetUserId || '').trim() : null;
      const targetClientId = scope === 'client' ? String(body.targetClientId || '').trim() : null;

      if (scope === 'role' && !targetRole) throw new PortalApiError(400, 'Target role is required.');
      if (scope === 'user' && !targetUserId) throw new PortalApiError(400, 'Target user is required.');
      if (scope === 'client' && !targetClientId) throw new PortalApiError(400, 'Target client is required.');

      const dailyTokenLimit =
        body.dailyTokenLimit !== undefined && body.dailyTokenLimit !== '' && body.dailyTokenLimit !== null
          ? Math.max(1000, Math.round(Number(body.dailyTokenLimit)))
          : null;
      const monthlyTokenLimit =
        body.monthlyTokenLimit !== undefined && body.monthlyTokenLimit !== '' && body.monthlyTokenLimit !== null
          ? Math.max(5000, Math.round(Number(body.monthlyTokenLimit)))
          : null;
      const warningThresholdPct = Math.min(
        100,
        Math.max(10, Math.round(Number(body.warningThresholdPct ?? 80)))
      );

      // Look up existing matching budget row
      let findQuery = supabase.from('ai_token_budgets').select('id').eq('scope', scope);
      if (scope === 'role') findQuery = findQuery.eq('target_role', targetRole);
      if (scope === 'user') findQuery = findQuery.eq('target_user_id', targetUserId);
      if (scope === 'client') findQuery = findQuery.eq('target_client_id', targetClientId);
      const { data: existing } = await findQuery.maybeSingle();

      const payload = {
        scope,
        target_role: targetRole,
        target_user_id: targetUserId,
        target_client_id: targetClientId,
        label: String(body.label || `${scope.toUpperCase()} Token Budget`).trim().slice(0, 120),
        daily_token_limit: dailyTokenLimit,
        monthly_token_limit: monthlyTokenLimit,
        warning_threshold_pct: warningThresholdPct,
        enforce_hard_cap: Boolean(body.enforceHardCap),
        auto_escalate: body.autoEscalate !== false,
        is_throttled: Boolean(body.isThrottled),
        updated_by: profile.id,
        updated_at: new Date().toISOString(),
      };

      const op = existing?.id
        ? supabase.from('ai_token_budgets').update(payload).eq('id', existing.id).select('*').single()
        : supabase.from('ai_token_budgets').insert(payload).select('*').single();

      const { data: saved, error: saveErr } = await op;
      if (saveErr || !saved) {
        throw new PortalApiError(500, saveErr?.message || 'Unable to save token budget rule.');
      }

      return res.status(200).json({
        budget: saved,
        message: payload.is_throttled
          ? `AI token access paused/throttled for ${payload.label}.`
          : `Token budget saved for ${payload.label}.`,
      });
    }

    // -------------------------------------------------------------------------
    // PUT: Manual Cross-Staff Escalation for Token Utilization
    // -------------------------------------------------------------------------
    if (req.method === 'PUT') {
      const body = req.body || {};
      const targetName = String(body.targetName || 'Staff Member').trim().slice(0, 120);
      const targetType = String(body.targetType || 'user').trim();
      const severity = ['low', 'medium', 'high', 'critical'].includes(body.severity)
        ? body.severity
        : 'high';
      const note = String(body.note || '').trim().slice(0, 1000);
      const tokensSummary = String(body.tokensSummary || '').trim().slice(0, 200);

      const title = `[Token Escalation] ${targetName} (${targetType})`;
      const description = [
        `Escalated by ${profile.full_name || profile.email || profile.role} (${profile.role}).`,
        tokensSummary ? `Utilization: ${tokensSummary}.` : '',
        note || 'Review token usage pattern, adjust cap, or throttle AI access if needed.',
      ]
        .filter(Boolean)
        .join(' ');

      const created = await createTokenEscalation({
        supabase,
        actorUserId: profile.id,
        clientId: body.clientId || null,
        title,
        description,
        severity,
        escalateToOwner: severity === 'critical' || Boolean(body.escalateToOwner),
      });

      if (!created) {
        throw new PortalApiError(500, 'Could not log token escalation.');
      }

      return res.status(201).json({
        escalation: created,
        message: `Token utilization escalation broadcast to leadership & staff (${severity.toUpperCase()}).`,
      });
    }
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('AI token usage API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to process token usage request.' : error.message,
    });
  }
}
