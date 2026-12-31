/**
 * ApplyLoop AI Token Telemetry, Cost Estimation, Budget Enforcement & Auto-Escalation.
 *
 * Tracks exact token usage across all LLM providers, calculates estimated USD cost,
 * enforces per-user/role/client/platform caps, and automatically escalates breaches
 * into `chief_applicant_escalations` (visible across all staff portals, hidden from Clients).
 */

// Pricing per 1,000,000 tokens (USD) — approximate public list rates for COGS observability
const MODEL_PRICING_PER_MILLION = [
  { match: /gpt-4\.1-mini|gpt-4o-mini/i, input: 0.15, output: 0.6 },
  { match: /gpt-4\.1|gpt-4o/i, input: 2.5, output: 10.0 },
  { match: /o3-mini|o4-mini/i, input: 1.1, output: 4.4 },
  { match: /claude-3-5-haiku|claude-haiku/i, input: 0.8, output: 4.0 },
  { match: /claude-3-7-sonnet|claude-3-5-sonnet|claude-sonnet/i, input: 3.0, output: 15.0 },
  { match: /gemini-2\.5-pro/i, input: 1.25, output: 10.0 },
  { match: /gemini-2\.5-flash|gemini-2\.0-flash/i, input: 0.15, output: 0.6 },
  { match: /llama-3\.3-70b|gpt-oss-120b|qwen/i, input: 0.59, output: 0.79 },
  { match: /gpt-oss-20b|deepseek-r1/i, input: 0.25, output: 0.35 },
];

export function estimateTokenCostUsd({ provider = '', model = '', promptTokens = 0, completionTokens = 0 }) {
  if (String(provider || '').toLowerCase() === 'local_ollama') {
    return 0;
  }
  const inTokens = Math.max(0, Number(promptTokens) || 0);
  const outTokens = Math.max(0, Number(completionTokens) || 0);
  const rate =
    MODEL_PRICING_PER_MILLION.find((entry) => entry.match.test(String(model || ''))) || {
      input: 0.5,
      output: 1.5,
    };
  const cost = (inTokens / 1_000_000) * rate.input + (outTokens / 1_000_000) * rate.output;
  return Number(cost.toFixed(6));
}

export function estimateFallbackTokens(text = '') {
  const len = String(text || '').length;
  return len > 0 ? Math.max(1, Math.ceil(len / 4)) : 0;
}

export function normalizeUsage({
  promptTokens = 0,
  completionTokens = 0,
  totalTokens = 0,
  fallbackPromptText = '',
  fallbackCompletionText = '',
}) {
  let p = Math.max(0, Math.round(Number(promptTokens) || 0));
  let c = Math.max(0, Math.round(Number(completionTokens) || 0));
  let t = Math.max(0, Math.round(Number(totalTokens) || 0));

  if (p === 0 && c === 0 && t === 0) {
    p = estimateFallbackTokens(fallbackPromptText);
    c = estimateFallbackTokens(fallbackCompletionText);
    t = p + c;
  } else if (t === 0) {
    t = p + c;
  }

  return { promptTokens: p, completionTokens: c, totalTokens: t };
}

function startOfUtcDayIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

function startOfUtcMonthIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

async function getAdminSupabase(supabase) {
  if (supabase) return supabase;
  try {
    const mod = await import('../supabase/server.js');
    return mod.createAdminClient();
  } catch {
    return null;
  }
}

async function getApplicableBudgets(client, { userId, userRole, clientId }) {
  try {
    const { data, error } = await client.from('ai_token_budgets').select('*');
    if (error || !Array.isArray(data)) return [];
    return data.filter((b) => {
      if (b.scope === 'platform') return true;
      if (b.scope === 'role' && userRole && b.target_role === userRole) return true;
      if (b.scope === 'user' && userId && b.target_user_id === userId) return true;
      if (b.scope === 'client' && clientId && b.target_client_id === clientId) return true;
      return false;
    });
  } catch {
    return [];
  }
}

async function sumTokensForBudget(client, budget, sinceIso) {
  try {
    // Use SQL SUM() RPC so monthly/daily totals never truncate at PostgREST's 1,000-row cap
    const scope = budget.scope === 'platform' ? 'global' : budget.scope;
    const scopeId =
      scope === 'role'
        ? String(budget.target_role || '')
        : scope === 'user'
        ? String(budget.target_user_id || '')
        : scope === 'client'
        ? String(budget.target_client_id || '')
        : '';

    const { data: rpcTotal, error: rpcErr } = await client.rpc('sum_token_usage_for_budget', {
      p_scope: scope,
      p_scope_id: scopeId,
      p_since: sinceIso,
    });
    if (!rpcErr && rpcTotal !== null && rpcTotal !== undefined) {
      return Number(rpcTotal) || 0;
    }

    // Fallback when RPC isn't available (e.g. mocked client in tests)
    let query = client
      .from('ai_token_usage_logs')
      .select('total_tokens')
      .eq('status', 'ok')
      .gte('created_at', sinceIso)
      .limit(10000);

    if (budget.scope === 'role' && budget.target_role) {
      query = query.eq('user_role', budget.target_role);
    } else if (budget.scope === 'user' && budget.target_user_id) {
      query = query.eq('user_id', budget.target_user_id);
    } else if (budget.scope === 'client' && budget.target_client_id) {
      query = query.eq('client_id', budget.target_client_id);
    }

    const { data } = await query;
    return (data || []).reduce((acc, row) => acc + (Number(row.total_tokens) || 0), 0);
  } catch {
    return 0;
  }
}

/**
 * Checks whether an actor / role / client is manually throttled or has hit a hard token cap.
 */
export async function checkActorTokenBudget({
  supabase = null,
  userId = null,
  userRole = null,
  clientId = null,
}) {
  const client = await getAdminSupabase(supabase);
  if (!client) return { allowed: true };

  const budgets = await getApplicableBudgets(client, { userId, userRole, clientId });
  if (budgets.length === 0) return { allowed: true };

  const dayIso = startOfUtcDayIso();
  const monthIso = startOfUtcMonthIso();

  for (const budget of budgets) {
    if (budget.is_throttled) {
      return {
        allowed: false,
        reason: `AI token usage is currently paused/throttled for ${budget.label || budget.scope}. Contact Owner or Prompt Engineering.`,
        budget,
      };
    }

    if (budget.enforce_hard_cap) {
      if (budget.daily_token_limit) {
        const usedToday = await sumTokensForBudget(client, budget, dayIso);
        if (usedToday >= budget.daily_token_limit) {
          return {
            allowed: false,
            reason: `Daily token cap (${budget.daily_token_limit.toLocaleString()} tokens) reached for ${budget.label || budget.scope}.`,
            budget,
          };
        }
      }
      if (budget.monthly_token_limit) {
        const usedMonth = await sumTokensForBudget(client, budget, monthIso);
        if (usedMonth >= budget.monthly_token_limit) {
          return {
            allowed: false,
            reason: `Monthly token cap (${budget.monthly_token_limit.toLocaleString()} tokens) reached for ${budget.label || budget.scope}.`,
            budget,
          };
        }
      }
    }
  }

  return { allowed: true };
}

/**
 * Creates a deduplicated (once per day per title prefix) escalation in `chief_applicant_escalations`.
 */
export async function createTokenEscalation({
  supabase = null,
  actorUserId = null,
  clientId = null,
  title,
  description,
  severity = 'high',
  escalateToOwner = false,
}) {
  const client = await getAdminSupabase(supabase);
  if (!client) return null;

  try {
    // Find a valid profile ID for chief_user_id (actor -> owner -> admin -> any staff)
    let ownerProfileId = actorUserId;
    if (!ownerProfileId) {
      const { data: staff } = await client
        .from('profiles')
        .select('id')
        .in('role', ['owner', 'admin', 'prompt_engineer', 'chief_applicant'])
        .limit(1)
        .maybeSingle();
      ownerProfileId = staff?.id || null;
    }
    if (!ownerProfileId) return null;

    // Deduplicate identical alert within the same UTC day
    const dayIso = startOfUtcDayIso();
    const { data: existing } = await client
      .from('chief_applicant_escalations')
      .select('id')
      .eq('title', title)
      .gte('created_at', dayIso)
      .limit(1)
      .maybeSingle();

    if (existing?.id) return existing;

    const { data: created } = await client
      .from('chief_applicant_escalations')
      .insert({
        chief_user_id: ownerProfileId,
        client_id: clientId || null,
        title,
        description,
        severity,
        status: escalateToOwner ? 'escalated_to_owner' : 'open',
      })
      .select('id, title, severity, status, created_at')
      .single();

    return created || null;
  } catch (err) {
    console.error('Unable to create token escalation:', err?.message || err);
    return null;
  }
}

/**
 * Records an LLM call's token usage and evaluates warning/cap thresholds to auto-escalate.
 */
export async function recordTokenUsageAndEvaluateBudgets({
  supabase = null,
  userId = null,
  userRole = null,
  clientId = null,
  workflow = 'general',
  provider = 'unknown',
  model = 'unknown',
  promptTokens = 0,
  completionTokens = 0,
  totalTokens = 0,
  latencyMs = null,
  status = 'ok',
  errorMessage = null,
}) {
  const client = await getAdminSupabase(supabase);
  if (!client) return;

  const estimatedCostUsd = estimateTokenCostUsd({ provider, model, promptTokens, completionTokens });

  try {
    await client.from('ai_token_usage_logs').insert({
      user_id: userId || null,
      user_role: userRole || null,
      client_id: clientId || null,
      workflow: String(workflow || 'general').slice(0, 80),
      provider: String(provider || 'unknown').slice(0, 60),
      model: String(model || 'unknown').slice(0, 120),
      prompt_tokens: Math.max(0, Math.round(Number(promptTokens) || 0)),
      completion_tokens: Math.max(0, Math.round(Number(completionTokens) || 0)),
      total_tokens: Math.max(0, Math.round(Number(totalTokens) || 0)),
      estimated_cost_usd: estimatedCostUsd,
      latency_ms: Number.isFinite(Number(latencyMs)) ? Math.round(Number(latencyMs)) : null,
      status,
      error_message: errorMessage ? String(errorMessage).slice(0, 1000) : null,
    });
  } catch (err) {
    console.error('Token usage log insert failed:', err?.message || err);
    return;
  }

  if (status !== 'ok') return;

  // Evaluate auto-escalation thresholds
  try {
    const budgets = await getApplicableBudgets(client, { userId, userRole, clientId });
    if (budgets.length === 0) return;

    const dayIso = startOfUtcDayIso();
    const monthIso = startOfUtcMonthIso();

    let actorName = userRole || 'System';
    if (userId) {
      const { data: prof } = await client
        .from('profiles')
        .select('full_name, email, role')
        .eq('id', userId)
        .maybeSingle();
      if (prof) {
        actorName = `${prof.full_name || prof.email || userId} (${prof.role || userRole || 'staff'})`;
      }
    }

    for (const budget of budgets) {
      if (!budget.auto_escalate) continue;
      const warnPct = Number(budget.warning_threshold_pct || 80);

      if (budget.daily_token_limit) {
        const usedToday = await sumTokensForBudget(client, budget, dayIso);
        const pct = Math.round((usedToday / budget.daily_token_limit) * 100);
        if (pct >= 100) {
          await createTokenEscalation({
            supabase: client,
            actorUserId: userId,
            clientId,
            // Stable dedup title (no volatile % number so it alerts once per UTC day instead of spamming per 1%)
            title: `[Daily Token Cap Breached] ${budget.label || budget.scope}`,
            description: `${budget.label || budget.scope} reached ${usedToday.toLocaleString()} / ${budget.daily_token_limit.toLocaleString()} daily tokens (${pct}%). Latest activity by ${actorName} on workflow "${workflow}" using ${provider}:${model}.`,
            severity: 'critical',
            escalateToOwner: true,
          });
        } else if (pct >= warnPct) {
          await createTokenEscalation({
            supabase: client,
            actorUserId: userId,
            clientId,
            title: `[Daily Token Warning] ${budget.label || budget.scope} (>=${warnPct}%)`,
            description: `${budget.label || budget.scope} reached ${usedToday.toLocaleString()} / ${budget.daily_token_limit.toLocaleString()} daily tokens (${pct}% of daily limit). Triggered by ${actorName} on "${workflow}" (${provider}:${model}).`,
            severity: 'high',
            escalateToOwner: false,
          });
        }
      }

      if (budget.monthly_token_limit) {
        const usedMonth = await sumTokensForBudget(client, budget, monthIso);
        const pct = Math.round((usedMonth / budget.monthly_token_limit) * 100);
        if (pct >= 100) {
          await createTokenEscalation({
            supabase: client,
            actorUserId: userId,
            clientId,
            title: `[Monthly Token Cap Breached] ${budget.label || budget.scope}`,
            description: `${budget.label || budget.scope} reached ${usedMonth.toLocaleString()} / ${budget.monthly_token_limit.toLocaleString()} monthly tokens (${pct}%). Latest call by ${actorName} (${workflow}).`,
            severity: 'critical',
            escalateToOwner: true,
          });
        }
      }
    }
  } catch (err) {
    console.error('Budget evaluation failed:', err?.message || err);
  }
}
