import { useEffect, useState } from 'react';
import {
  FiActivity,
  FiAlertTriangle,
  FiCpu,
  FiDollarSign,
  FiPauseCircle,
  FiPlayCircle,
  FiPlus,
  FiRefreshCw,
  FiShield,
  FiSliders,
  FiUsers,
  FiBriefcase,
  FiCheckCircle,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

async function tokenApiRequest(path, options = {}) {
  const supabase = createClient();
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  const res = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || 'Token observability request failed.');
  }
  return payload;
}

function fmtNum(val) {
  return Number(val || 0).toLocaleString();
}

function fmtUsd(val) {
  const n = Number(val || 0);
  if (n > 0 && n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

function fmtRole(role) {
  return String(role || 'system')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function fmtWorkflow(wf) {
  return String(wf || 'general')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function UtilBar({ pct, warn = 80 }) {
  if (pct === null || pct === undefined) {
    return <span style={{ fontSize: 12, color: '#94a3b8' }}>No cap</span>;
  }
  const clamped = Math.min(100, Math.max(0, pct));
  const color = pct >= 100 ? '#dc2626' : pct >= warn ? '#d97706' : '#2563eb';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 110 }}>
      <div
        style={{
          flex: 1,
          height: 7,
          borderRadius: 999,
          background: '#e2e8f0',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${clamped}%`,
            height: '100%',
            background: color,
            borderRadius: 999,
          }}
        />
      </div>
      <span style={{ fontSize: 12, fontWeight: 700, color, minWidth: 36, textAlign: 'right' }}>
        {pct}%
      </span>
    </div>
  );
}

const ROLE_OPTIONS = [
  { value: 'applicant', label: 'Applicant' },
  { value: 'chief_applicant', label: 'Chief Applicant' },
  { value: 'prompt_engineer', label: 'Prompt Engineer' },
  { value: 'team_auditor', label: 'Team Auditor' },
  { value: 'chief_auditor', label: 'Chief Auditor' },
  { value: 'admin', label: 'Admin' },
  { value: 'owner', label: 'Owner' },
];

export default function TokenObservabilityPanel({ compact = false }) {
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState('users');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyKey, setBusyKey] = useState('');

  // Budget form state
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [budgetForm, setBudgetForm] = useState({
    scope: 'user',
    targetRole: 'applicant',
    targetUserId: '',
    label: '',
    dailyTokenLimit: '100000',
    monthlyTokenLimit: '2000000',
    warningThresholdPct: '80',
    enforceHardCap: false,
    autoEscalate: true,
    isThrottled: false,
  });

  // Escalate modal / inline form state
  const [escalateTarget, setEscalateTarget] = useState(null);
  const [escalateSeverity, setEscalateSeverity] = useState('high');
  const [escalateNote, setEscalateNote] = useState('');

  const loadData = async (nextDays = days) => {
    setLoading(true);
    setError('');
    try {
      const payload = await tokenApiRequest(`/api/ai/token-usage?days=${nextDays}`);
      setData(payload);
      if (!budgetForm.targetUserId && payload?.staffUsers?.length > 0) {
        setBudgetForm((prev) => ({ ...prev, targetUserId: payload.staffUsers[0].id }));
      }
    } catch (err) {
      setError(err.message || 'Unable to load token observability data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const handleToggleThrottle = async ({ scope, targetUserId, targetRole, label, nextThrottled, dailyLimit, monthlyLimit }) => {
    const key = `throttle:${scope}:${targetUserId || targetRole || 'platform'}`;
    setBusyKey(key);
    setNotice('');
    setError('');
    try {
      const res = await tokenApiRequest('/api/ai/token-usage', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          targetUserId: scope === 'user' ? targetUserId : undefined,
          targetRole: scope === 'role' ? targetRole : undefined,
          label,
          dailyTokenLimit: dailyLimit || 100000,
          monthlyTokenLimit: monthlyLimit || 2000000,
          warningThresholdPct: 80,
          autoEscalate: true,
          isThrottled: nextThrottled,
        }),
      });
      setNotice(res.message || 'Throttle state updated.');
      await loadData(days);
    } catch (err) {
      setError(err.message || 'Could not update throttle state.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    setBusyKey('save-budget');
    setNotice('');
    setError('');
    try {
      const selectedStaff = (data?.staffUsers || []).find((s) => s.id === budgetForm.targetUserId);
      const autoLabel =
        budgetForm.label.trim() ||
        (budgetForm.scope === 'platform'
          ? 'Platform-Wide Token Cap'
          : budgetForm.scope === 'role'
            ? `${fmtRole(budgetForm.targetRole)} Role Cap`
            : `${selectedStaff?.fullName || 'User'} Token Cap`);

      const res = await tokenApiRequest('/api/ai/token-usage', {
        method: 'POST',
        body: JSON.stringify({
          scope: budgetForm.scope,
          targetRole: budgetForm.scope === 'role' ? budgetForm.targetRole : undefined,
          targetUserId: budgetForm.scope === 'user' ? budgetForm.targetUserId : undefined,
          label: autoLabel,
          dailyTokenLimit: budgetForm.dailyTokenLimit ? Number(budgetForm.dailyTokenLimit) : null,
          monthlyTokenLimit: budgetForm.monthlyTokenLimit ? Number(budgetForm.monthlyTokenLimit) : null,
          warningThresholdPct: Number(budgetForm.warningThresholdPct || 80),
          enforceHardCap: Boolean(budgetForm.enforceHardCap),
          autoEscalate: Boolean(budgetForm.autoEscalate),
          isThrottled: Boolean(budgetForm.isThrottled),
        }),
      });
      setNotice(res.message || 'Token budget rule saved.');
      setShowBudgetForm(false);
      await loadData(days);
    } catch (err) {
      setError(err.message || 'Could not save token budget.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSubmitEscalation = async () => {
    if (!escalateTarget) return;
    setBusyKey('escalate');
    setNotice('');
    setError('');
    try {
      const res = await tokenApiRequest('/api/ai/token-usage', {
        method: 'PUT',
        body: JSON.stringify({
          targetType: escalateTarget.targetType,
          targetName: escalateTarget.targetName,
          targetUserId: escalateTarget.targetUserId || null,
          clientId: escalateTarget.clientId || null,
          tokensSummary: escalateTarget.tokensSummary || '',
          severity: escalateSeverity,
          escalateToOwner: escalateSeverity === 'critical',
          note: escalateNote,
        }),
      });
      setNotice(res.message || 'Escalation broadcast across staff.');
      setEscalateTarget(null);
      setEscalateNote('');
      await loadData(days);
    } catch (err) {
      setError(err.message || 'Could not submit token escalation.');
    } finally {
      setBusyKey('');
    }
  };

  const summary = data?.summary || {};
  const canManageBudgets = Boolean(data?.canManageBudgets);

  const thStyle = {
    textAlign: 'left',
    padding: '11px 14px',
    fontSize: 11,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    color: '#64748b',
    background: '#f8fafc',
    borderBottom: '1px solid #e2e8f0',
  };

  const tdStyle = {
    padding: '12px 14px',
    fontSize: 13,
    color: '#1e293b',
    borderBottom: '1px solid #f1f5f9',
    verticalAlign: 'middle',
  };

  return (
    <section
      style={{
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 14,
        padding: compact ? '18px 20px' : '24px 26px',
        boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
        display: 'flex',
        flexDirection: 'column',
        gap: 18,
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 18,
              flexShrink: 0,
            }}
          >
            <FiActivity />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0f172a' }}>
              AI Token Utilization, Cost &amp; Cross-Staff Escalations
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Live token tracking across Applicants, Chief Applicants, Auditors, Prompt Engineers, Admin &amp; Clients.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {[
            [1, 'Today'],
            [7, '7 Days'],
            [30, '30 Days'],
          ].map(([d, label]) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: days === d ? '1px solid #2563eb' : '1px solid #cbd5e1',
                background: days === d ? '#eff6ff' : '#fff',
                color: days === d ? '#1d4ed8' : '#475569',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => loadData(days)}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#0f172a',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <FiRefreshCw size={13} />
            Refresh
          </button>

          {canManageBudgets && (
            <button
              type="button"
              onClick={() => {
                setTab('budgets');
                setShowBudgetForm((v) => !v);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 13px',
                borderRadius: 8,
                border: 'none',
                background: '#2563eb',
                color: '#fff',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FiPlus size={13} />
              Set Token Cap
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ padding: '10px 14px', borderRadius: 9, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
          {error}
        </div>
      )}
      {notice && (
        <div style={{ padding: '10px 14px', borderRadius: 9, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
          <FiCheckCircle /> {notice}
        </div>
      )}

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 18px', background: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#64748b', fontSize: 12, fontWeight: 600 }}>
            <span>TOTAL TOKENS ({days}D)</span>
            <FiCpu color="#2563eb" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#0f172a', marginTop: 8 }}>{fmtNum(summary.totalTokens)}</div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Today: <strong>{fmtNum(summary.todayTokens)}</strong> · In {fmtNum(summary.promptTokens)} / Out {fmtNum(summary.completionTokens)}
          </div>
        </div>

        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 18px', background: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#64748b', fontSize: 12, fontWeight: 600 }}>
            <span>EST. AI SPEND ({days}D)</span>
            <FiDollarSign color="#059669" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#059669', marginTop: 8 }}>{fmtUsd(summary.estimatedCostUsd)}</div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Today: <strong>{fmtUsd(summary.todayCostUsd)}</strong> · {summary.activeUsersCount || 0} active user(s)
          </div>
        </div>

        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 18px', background: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#64748b', fontSize: 12, fontWeight: 600 }}>
            <span>AI CALLS &amp; LATENCY</span>
            <FiActivity color="#7c3aed" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#0f172a', marginTop: 8 }}>{fmtNum(summary.totalCalls)}</div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Avg {summary.avgLatencyMs || 0}ms · {summary.errorCalls || 0} err · {summary.blockedCalls || 0} blocked
          </div>
        </div>

        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 18px', background: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#64748b', fontSize: 12, fontWeight: 600 }}>
            <span>ESCALATIONS &amp; DAILY CAP</span>
            <FiAlertTriangle color={summary.openTokenEscalations > 0 ? '#dc2626' : '#d97706'} />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: summary.openTokenEscalations > 0 ? '#dc2626' : '#0f172a', marginTop: 8 }}>
            {summary.openTokenEscalations || 0} Open
          </div>
          <div style={{ marginTop: 6 }}>
            <UtilBar pct={summary.platformDailyPct} />
          </div>
        </div>
      </div>

      {/* Inline Escalation Composer */}
      {escalateTarget && (
        <div
          style={{
            border: '1px solid #fecaca',
            background: '#fff5f5',
            borderRadius: 12,
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 14, color: '#991b1b' }}>
              Escalate Token Utilization: {escalateTarget.targetName}
            </strong>
            <button
              type="button"
              onClick={() => setEscalateTarget(null)}
              style={{ border: 'none', background: 'transparent', color: '#991b1b', fontWeight: 700, cursor: 'pointer' }}
            >
              Cancel
            </button>
          </div>
          <div style={{ fontSize: 12.5, color: '#7f1d1d' }}>
            Broadcasts immediately to Owner, Admin, Chief Applicants, Auditors &amp; Prompt Engineers (never visible to Clients).
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '180px 1fr auto', gap: 10, alignItems: 'center' }}>
            <select
              value={escalateSeverity}
              onChange={(e) => setEscalateSeverity(e.target.value)}
              style={{ height: 38, borderRadius: 8, border: '1px solid #fca5a5', padding: '0 10px', background: '#fff', fontSize: 13 }}
            >
              <option value="medium">Medium Severity</option>
              <option value="high">High Severity</option>
              <option value="critical">Critical (Escalate to Owner)</option>
            </select>
            <input
              value={escalateNote}
              onChange={(e) => setEscalateNote(e.target.value)}
              placeholder="Explain why token utilization is being escalated..."
              style={{ height: 38, borderRadius: 8, border: '1px solid #fca5a5', padding: '0 12px', background: '#fff', fontSize: 13 }}
            />
            <button
              type="button"
              disabled={busyKey === 'escalate'}
              onClick={handleSubmitEscalation}
              style={{
                height: 38,
                padding: '0 16px',
                borderRadius: 8,
                border: 'none',
                background: '#dc2626',
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {busyKey === 'escalate' ? 'Escalating...' : 'Send Escalation'}
            </button>
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
        {[
          ['users', 'By User', FiUsers],
          ['roles', 'By Role', FiShield],
          ['clients', 'By Client (AI COGS)', FiBriefcase],
          ['models', 'Models & Workflows', FiCpu],
          ['budgets', 'Budgets & Caps', FiSliders],
          ['logs', 'Live Feed & Escalations', FiActivity],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 13px',
              borderRadius: 8,
              border: 'none',
              background: tab === key ? '#eff6ff' : 'transparent',
              color: tab === key ? '#1d4ed8' : '#475569',
              fontSize: 13,
              fontWeight: tab === key ? 700 : 500,
              cursor: 'pointer',
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 13.5 }}>
          Loading live token utilization metrics...
        </div>
      ) : (
        <>
          {/* TAB 1: BY USER */}
          {tab === 'users' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>User</th>
                    <th style={thStyle}>Role</th>
                    <th style={thStyle}>Calls</th>
                    <th style={thStyle}>Today / {days}d Tokens</th>
                    <th style={thStyle}>Est. Cost</th>
                    <th style={thStyle}>Daily Cap Utilization</th>
                    <th style={thStyle}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.byUser || []).map((u) => (
                    <tr key={u.userId || u.fullName}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{u.fullName}</div>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>{u.email || 'Automated'}</div>
                      </td>
                      <td style={tdStyle}>
                        <span style={{ padding: '3px 9px', borderRadius: 999, background: '#f1f5f9', color: '#334155', fontSize: 11.5, fontWeight: 600 }}>
                          {fmtRole(u.role)}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        {fmtNum(u.calls)}
                        {u.blockedCalls > 0 && (
                          <span style={{ marginLeft: 6, color: '#dc2626', fontSize: 11, fontWeight: 700 }}>
                            ({u.blockedCalls} blocked)
                          </span>
                        )}
                      </td>
                      <td style={tdStyle}>
                        <strong>{fmtNum(u.todayTokens)}</strong> / {fmtNum(u.totalTokens)}
                      </td>
                      <td style={tdStyle}>{fmtUsd(u.estimatedCostUsd)}</td>
                      <td style={tdStyle}>
                        <UtilBar pct={u.dailyUtilizationPct} warn={u.warningThresholdPct} />
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {canManageBudgets && u.userId && (
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() =>
                                handleToggleThrottle({
                                  scope: 'user',
                                  targetUserId: u.userId,
                                  label: `${u.fullName} Token Cap`,
                                  nextThrottled: !u.isThrottled,
                                  dailyLimit: u.dailyLimit,
                                  monthlyLimit: u.monthlyLimit,
                                })
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '5px 9px',
                                borderRadius: 7,
                                border: `1px solid ${u.isThrottled ? '#a7f3d0' : '#fcd34d'}`,
                                background: u.isThrottled ? '#ecfdf5' : '#fffbeb',
                                color: u.isThrottled ? '#047857' : '#b45309',
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {u.isThrottled ? <FiPlayCircle size={12} /> : <FiPauseCircle size={12} />}
                              {u.isThrottled ? 'Resume' : 'Throttle'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEscalateTarget({
                                targetType: 'user',
                                targetName: `${u.fullName} (${fmtRole(u.role)})`,
                                targetUserId: u.userId,
                                tokensSummary: `${fmtNum(u.todayTokens)} today / ${fmtNum(u.totalTokens)} (${days}d), ${fmtUsd(u.estimatedCostUsd)}`,
                              })
                            }
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '5px 9px',
                              borderRadius: 7,
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <FiAlertTriangle size={12} />
                            Escalate
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {(data?.byUser || []).length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: '#64748b', padding: 28 }}>
                        No live LLM token calls logged in the last {days} day(s) yet. Once a provider API key is active in Models &amp; APIs, every Workshop, Resume, Audit, and Prompt Test call appears here automatically.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 2: BY ROLE */}
          {tab === 'roles' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Role</th>
                    <th style={thStyle}>Active Users</th>
                    <th style={thStyle}>Calls</th>
                    <th style={thStyle}>Today / {days}d Tokens</th>
                    <th style={thStyle}>Est. Cost</th>
                    <th style={thStyle}>Daily Cap Utilization</th>
                    <th style={thStyle}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.byRole || []).map((r) => (
                    <tr key={r.role}>
                      <td style={tdStyle}><strong>{fmtRole(r.role)}</strong></td>
                      <td style={tdStyle}>{r.activeUsers}</td>
                      <td style={tdStyle}>{fmtNum(r.calls)}</td>
                      <td style={tdStyle}><strong>{fmtNum(r.todayTokens)}</strong> / {fmtNum(r.totalTokens)}</td>
                      <td style={tdStyle}>{fmtUsd(r.estimatedCostUsd)}</td>
                      <td style={tdStyle}><UtilBar pct={r.dailyUtilizationPct} /></td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {canManageBudgets && (
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleThrottle({
                                  scope: 'role',
                                  targetRole: r.role,
                                  label: `${fmtRole(r.role)} Role Limit`,
                                  nextThrottled: !r.isThrottled,
                                  dailyLimit: r.dailyLimit,
                                  monthlyLimit: r.monthlyLimit,
                                })
                              }
                              style={{
                                padding: '5px 9px',
                                borderRadius: 7,
                                border: '1px solid #cbd5e1',
                                background: '#fff',
                                color: '#1e293b',
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {r.isThrottled ? 'Resume Role' : 'Throttle Role'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEscalateTarget({
                                targetType: 'role',
                                targetName: `${fmtRole(r.role)} Department`,
                                tokensSummary: `${fmtNum(r.todayTokens)} today / ${fmtNum(r.totalTokens)} (${days}d), ${fmtUsd(r.estimatedCostUsd)}`,
                              })
                            }
                            style={{
                              padding: '5px 9px',
                              borderRadius: 7,
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Escalate
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {(data?.byRole || []).length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: '#64748b', padding: 24 }}>
                        No role token activity recorded in this window yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: BY CLIENT */}
          {tab === 'clients' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Client</th>
                    <th style={thStyle}>AI Calls</th>
                    <th style={thStyle}>Today Tokens</th>
                    <th style={thStyle}>Total Tokens ({days}d)</th>
                    <th style={thStyle}>Est. AI COGS</th>
                    <th style={thStyle}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.byClient || []).map((c) => (
                    <tr key={c.clientId}>
                      <td style={tdStyle}>
                        <strong>{c.clientName}</strong>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>{c.clientEmail}</div>
                      </td>
                      <td style={tdStyle}>{fmtNum(c.calls)}</td>
                      <td style={tdStyle}>{fmtNum(c.todayTokens)}</td>
                      <td style={tdStyle}><strong>{fmtNum(c.totalTokens)}</strong></td>
                      <td style={tdStyle}><strong style={{ color: '#059669' }}>{fmtUsd(c.estimatedCostUsd)}</strong></td>
                      <td style={tdStyle}>
                        <button
                          type="button"
                          onClick={() =>
                            setEscalateTarget({
                              targetType: 'client',
                              targetName: `Client: ${c.clientName}`,
                              clientId: c.clientId,
                              tokensSummary: `${fmtNum(c.totalTokens)} tokens (${days}d), ${fmtUsd(c.estimatedCostUsd)} AI COGS`,
                            })
                          }
                          style={{
                            padding: '5px 9px',
                            borderRadius: 7,
                            border: '1px solid #fecaca',
                            background: '#fef2f2',
                            color: '#b91c1c',
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Escalate Client Usage
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(data?.byClient || []).length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: '#64748b', padding: 24 }}>
                        No client-attributed AI calls recorded in this window yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 4: MODELS & WORKFLOWS */}
          {tab === 'models' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 11, overflow: 'hidden' }}>
                <div style={{ padding: '12px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontWeight: 700, fontSize: 13 }}>
                  By Provider &amp; Model
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr><th style={thStyle}>Model</th><th style={thStyle}>Calls</th><th style={thStyle}>Tokens</th><th style={thStyle}>Cost</th></tr>
                  </thead>
                  <tbody>
                    {(data?.byProviderModel || []).map((m) => (
                      <tr key={`${m.provider}:${m.model}`}>
                        <td style={tdStyle}>
                          <strong>{m.model}</strong>
                          <div style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase' }}>{m.provider}</div>
                        </td>
                        <td style={tdStyle}>{fmtNum(m.calls)}</td>
                        <td style={tdStyle}>{fmtNum(m.totalTokens)}</td>
                        <td style={tdStyle}>{fmtUsd(m.estimatedCostUsd)}</td>
                      </tr>
                    ))}
                    {(data?.byProviderModel || []).length === 0 && (
                      <tr><td colSpan={4} style={{ ...tdStyle, textAlign: 'center', color: '#64748b' }}>No model calls yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: 11, overflow: 'hidden' }}>
                <div style={{ padding: '12px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontWeight: 700, fontSize: 13 }}>
                  By Workflow
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr><th style={thStyle}>Workflow</th><th style={thStyle}>Calls</th><th style={thStyle}>Tokens</th><th style={thStyle}>Cost</th></tr>
                  </thead>
                  <tbody>
                    {(data?.byWorkflow || []).map((w) => (
                      <tr key={w.workflow}>
                        <td style={tdStyle}><strong>{fmtWorkflow(w.workflow)}</strong></td>
                        <td style={tdStyle}>{fmtNum(w.calls)}</td>
                        <td style={tdStyle}>{fmtNum(w.totalTokens)}</td>
                        <td style={tdStyle}>{fmtUsd(w.estimatedCostUsd)}</td>
                      </tr>
                    ))}
                    {(data?.byWorkflow || []).length === 0 && (
                      <tr><td colSpan={4} style={{ ...tdStyle, textAlign: 'center', color: '#64748b' }}>No workflow calls yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: BUDGETS & CAPS */}
          {tab === 'budgets' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {canManageBudgets && showBudgetForm && (
                <form
                  onSubmit={handleSaveBudget}
                  style={{
                    border: '1px solid #bfdbfe',
                    background: '#f8fafc',
                    borderRadius: 12,
                    padding: '18px 20px',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                    gap: 14,
                  }}
                >
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Scope</span>
                    <select
                      value={budgetForm.scope}
                      onChange={(e) => setBudgetForm((p) => ({ ...p, scope: e.target.value }))}
                      style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                    >
                      <option value="user">Specific Staff User</option>
                      <option value="role">Entire Role</option>
                      <option value="platform">Platform-Wide</option>
                    </select>
                  </label>

                  {budgetForm.scope === 'user' && (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Staff User</span>
                      <select
                        value={budgetForm.targetUserId}
                        onChange={(e) => setBudgetForm((p) => ({ ...p, targetUserId: e.target.value }))}
                        style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                      >
                        {(data?.staffUsers || []).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName} ({fmtRole(u.role)})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {budgetForm.scope === 'role' && (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Role</span>
                      <select
                        value={budgetForm.targetRole}
                        onChange={(e) => setBudgetForm((p) => ({ ...p, targetRole: e.target.value }))}
                        style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>{r.label}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Daily Token Limit</span>
                    <input
                      type="number"
                      min="1000"
                      value={budgetForm.dailyTokenLimit}
                      onChange={(e) => setBudgetForm((p) => ({ ...p, dailyTokenLimit: e.target.value }))}
                      style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                    />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Monthly Token Limit</span>
                    <input
                      type="number"
                      min="5000"
                      value={budgetForm.monthlyTokenLimit}
                      onChange={(e) => setBudgetForm((p) => ({ ...p, monthlyTokenLimit: e.target.value }))}
                      style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                    />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Auto-Escalate Warning %</span>
                    <input
                      type="number"
                      min="10"
                      max="100"
                      value={budgetForm.warningThresholdPct}
                      onChange={(e) => setBudgetForm((p) => ({ ...p, warningThresholdPct: e.target.value }))}
                      style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', background: '#fff' }}
                    />
                  </label>

                  <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={budgetForm.autoEscalate}
                        onChange={(e) => setBudgetForm((p) => ({ ...p, autoEscalate: e.target.checked }))}
                      />
                      Auto-escalate across staff when threshold reached
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={budgetForm.enforceHardCap}
                        onChange={(e) => setBudgetForm((p) => ({ ...p, enforceHardCap: e.target.checked }))}
                      />
                      Hard-block LLM calls at 100% cap
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, color: '#b91c1c' }}>
                      <input
                        type="checkbox"
                        checked={budgetForm.isThrottled}
                        onChange={(e) => setBudgetForm((p) => ({ ...p, isThrottled: e.target.checked }))}
                      />
                      Immediately pause/throttle AI access
                    </label>

                    <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setShowBudgetForm(false)}
                        style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontSize: 13, cursor: 'pointer' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyKey === 'save-budget'}
                        style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                      >
                        {busyKey === 'save-budget' ? 'Saving...' : 'Save Budget Rule'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Target</th>
                      <th style={thStyle}>Scope</th>
                      <th style={thStyle}>Daily Usage / Cap</th>
                      <th style={thStyle}>Monthly Usage / Cap</th>
                      <th style={thStyle}>Policy</th>
                      <th style={thStyle}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.budgets || []).map((b) => (
                      <tr key={b.id}>
                        <td style={tdStyle}><strong>{b.label}</strong></td>
                        <td style={tdStyle}>
                          <span style={{ padding: '3px 8px', borderRadius: 999, background: '#eff6ff', color: '#1d4ed8', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                            {b.scope}
                          </span>
                        </td>
                        <td style={tdStyle}>
                          <div style={{ fontSize: 12, marginBottom: 4 }}>
                            {fmtNum(b.usedToday)} / {b.dailyTokenLimit ? fmtNum(b.dailyTokenLimit) : '∞'}
                          </div>
                          <UtilBar pct={b.dailyUtilizationPct} warn={b.warningThresholdPct} />
                        </td>
                        <td style={tdStyle}>
                          <div style={{ fontSize: 12, marginBottom: 4 }}>
                            {fmtNum(b.usedMonth)} / {b.monthlyTokenLimit ? fmtNum(b.monthlyTokenLimit) : '∞'}
                          </div>
                          <UtilBar pct={b.monthlyUtilizationPct} warn={b.warningThresholdPct} />
                        </td>
                        <td style={tdStyle}>
                          <div style={{ fontSize: 12, color: '#475569' }}>
                            Warn @ {b.warningThresholdPct}% · {b.autoEscalate ? 'Auto-Escalate' : 'Manual'} · {b.enforceHardCap ? 'Hard Block' : 'Soft Cap'}
                          </div>
                        </td>
                        <td style={tdStyle}>
                          <span
                            style={{
                              padding: '3px 9px',
                              borderRadius: 999,
                              fontSize: 11.5,
                              fontWeight: 700,
                              background: b.isThrottled ? '#fef2f2' : '#ecfdf5',
                              color: b.isThrottled ? '#b91c1c' : '#047857',
                            }}
                          >
                            {b.isThrottled ? 'Throttled' : 'Active'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 6: LIVE CALL LOG & TOKEN ESCALATIONS */}
          {tab === 'logs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {(data?.recentTokenEscalations || []).length > 0 && (
                <div style={{ border: '1px solid #fecaca', borderRadius: 11, overflow: 'hidden' }}>
                  <div style={{ padding: '11px 14px', background: '#fef2f2', color: '#991b1b', fontWeight: 700, fontSize: 13 }}>
                    Token Utilization Escalations (Broadcast Across Staff)
                  </div>
                  {(data?.recentTokenEscalations || []).map((e) => (
                    <div key={e.id} style={{ padding: '12px 14px', borderTop: '1px solid #fee2e2', display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
                      <div>
                        <strong style={{ fontSize: 13, color: '#7f1d1d' }}>{e.title}</strong>
                        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#475569' }}>{e.description}</p>
                      </div>
                      <span style={{ padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: e.status === 'resolved' ? '#ecfdf5' : '#fee2e2', color: e.status === 'resolved' ? '#047857' : '#b91c1c', whiteSpace: 'nowrap' }}>
                        {e.severity?.toUpperCase()} · {e.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Time</th>
                      <th style={thStyle}>User &amp; Role</th>
                      <th style={thStyle}>Workflow / Client</th>
                      <th style={thStyle}>Model</th>
                      <th style={thStyle}>Tokens</th>
                      <th style={thStyle}>Cost / Latency</th>
                      <th style={thStyle}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.recentLogs || []).map((log) => (
                      <tr key={log.id}>
                        <td style={{ ...tdStyle, fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                        </td>
                        <td style={tdStyle}>
                          <strong>{log.userName}</strong>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{fmtRole(log.userRole)}</div>
                        </td>
                        <td style={tdStyle}>
                          <strong>{fmtWorkflow(log.workflow)}</strong>
                          {log.clientName && <div style={{ fontSize: 11, color: '#64748b' }}>Client: {log.clientName}</div>}
                        </td>
                        <td style={tdStyle}>
                          <span style={{ fontSize: 12 }}>{log.model}</span>
                          <div style={{ fontSize: 10.5, color: '#64748b', textTransform: 'uppercase' }}>{log.provider}</div>
                        </td>
                        <td style={tdStyle}>
                          <strong>{fmtNum(log.totalTokens)}</strong>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{fmtNum(log.promptTokens)} in / {fmtNum(log.completionTokens)} out</div>
                        </td>
                        <td style={tdStyle}>
                          {fmtUsd(log.estimatedCostUsd)}
                          {log.latencyMs ? <div style={{ fontSize: 11, color: '#64748b' }}>{log.latencyMs}ms</div> : null}
                        </td>
                        <td style={tdStyle}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 700,
                              background: log.status === 'ok' ? '#ecfdf5' : '#fef2f2',
                              color: log.status === 'ok' ? '#047857' : '#b91c1c',
                            }}
                          >
                            {log.status.toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {(data?.recentLogs || []).length === 0 && (
                      <tr>
                        <td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: '#64748b', padding: 24 }}>
                          No recent AI calls logged yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
