import { useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiPlus,
  FiRefreshCw,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

async function getToken() {
  const supabase = createClient();
  if (!supabase) return '';
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || '';
}

/**
 * Cross-staff Deadlines & Escalations alert banner.
 * Visible across Applicants, Chief Applicants, Admin, Owner, Operations,
 * Team Auditors, and Chief Auditors — NEVER rendered on Client pages.
 */
export default function StaffEscalationsBanner({
  compact = false,
  allowCreate = true,
  allowResolve = true,
}) {
  const [data, setData] = useState({ escalations: [], deadlines: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(!compact);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('high');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/escalations', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => ({}));
      setData({
        escalations: json.escalations || [],
        deadlines: json.deadlines || [],
        summary: json.summary || {},
      });
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openItems = (data.escalations || []).filter((e) =>
    ['open', 'monitoring', 'escalated_to_owner'].includes(e.status)
  );
  const atRiskDeadlines = (data.deadlines || []).filter((d) => d.atRisk);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/escalations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          severity,
          dueDate: dueDate || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not log escalation.');
      setTitle('');
      setDescription('');
      setDueDate('');
      setShowCreate(false);
      setExpanded(true);
      await load();
    } catch (err) {
      setError(err?.message || 'Could not log escalation.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (id, status) => {
    setBusy(true);
    try {
      const token = await getToken();
      await fetch('/api/escalations', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id, status }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!loading && openItems.length === 0 && atRiskDeadlines.length === 0 && !showCreate) {
    if (!allowCreate) return null;
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <span className="flex items-center gap-2 font-semibold text-slate-600">
          <FiCheckCircle className="text-emerald-600" />
          No open staff escalations or at-risk deadlines (internal staff view only).
        </span>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
        >
          <FiPlus /> Flag Escalation
        </button>
      </div>
    );
  }

  return (
    <section className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FiAlertTriangle className="text-amber-700" />
          <strong className="text-xs font-bold uppercase tracking-wide text-amber-900">
            Staff Deadlines &amp; Escalations
          </strong>
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
            {openItems.length} Open
          </span>
          {atRiskDeadlines.length > 0 && (
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-900">
              {atRiskDeadlines.length} At-Risk Deadline{atRiskDeadlines.length === 1 ? '' : 's'}
            </span>
          )}
          <span className="text-[11px] text-amber-800/80">
            Visible to Applicants, Chief Applicants, Admin, Owner &amp; Auditors (hidden from Clients)
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {allowCreate && (
            <button
              type="button"
              onClick={() => setShowCreate((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              <FiPlus /> New Escalation
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
          >
            {expanded ? 'Hide' : 'View All'}
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="rounded-lg border border-amber-200 bg-white p-1.5 text-amber-800 hover:bg-amber-50"
            aria-label="Refresh escalations"
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} size={12} />
          </button>
        </div>
      </div>

      {error && <p className="mt-2 text-xs font-semibold text-red-700">{error}</p>}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="mt-3 grid gap-2 rounded-xl border border-amber-200 bg-white p-3 md:grid-cols-4"
        >
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Escalation title (e.g. Client behind weekly quota)"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-amber-500 md:col-span-2"
          />
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Details or action needed (optional)..."
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-amber-500 md:col-span-3"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A45A7] disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Broadcast Escalation'}
          </button>
        </form>
      )}

      {expanded && (
        <div className="mt-3 space-y-2">
          {openItems.slice(0, 6).map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      item.severity === 'critical' || item.severity === 'high'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.severity}
                  </span>
                  {item.status === 'escalated_to_owner' && (
                    <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                      Escalated to Owner
                    </span>
                  )}
                  <strong className="text-slate-900">{item.title}</strong>
                </div>
                {item.description && (
                  <p className="mt-0.5 text-slate-600">{item.description}</p>
                )}
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Flagged by {item.createdByName} ({item.createdByRole})
                  {item.clientName ? ` · Client: ${item.clientName}` : ''}
                  {item.dueDate ? ` · Due: ${item.dueDate}` : ''}
                </p>
              </div>
              {allowResolve && (
                <div className="flex items-center gap-1.5">
                  {item.status !== 'escalated_to_owner' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatus(item.id, 'escalated_to_owner')}
                      className="rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-semibold text-purple-700 hover:bg-purple-100"
                    >
                      Escalate Owner
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatus(item.id, 'resolved')}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    Resolve
                  </button>
                </div>
              )}
            </div>
          ))}

          {atRiskDeadlines.slice(0, 4).map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-100 bg-red-50/70 px-3.5 py-2 text-xs text-red-900"
            >
              <span className="flex items-center gap-2 font-semibold">
                <FiClock />
                Deadline Risk: {d.clientName} ({d.plan}) — {d.progress} apps
              </span>
              <span className="font-bold">
                Due {d.dueDate || 'Soon'}
                {d.daysLeft !== null ? ` (${d.daysLeft}d left)` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
