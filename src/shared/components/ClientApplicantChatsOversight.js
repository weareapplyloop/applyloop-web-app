import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FiAlertOctagon,
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiFlag,
  FiMessageSquare,
  FiRefreshCw,
  FiSearch,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { analyzeChatThreadRisk } from '../../lib/messages/analyzeChatRisk';

async function getToken() {
  const supabase = createClient();
  if (!supabase) throw new Error('Supabase connection unavailable.');
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return session.access_token;
}

const FLAG_CATEGORIES = [
  { value: 'Client Dissatisfaction', label: 'Client Dissatisfaction / Churn Risk' },
  { value: 'Off-Platform / Policy Breach', label: 'Off-Platform Contact / Policy Breach' },
  { value: 'Unresponsive Applicant', label: 'Unresponsive Applicant (>24h)' },
  { value: 'Resume / Quality Issue', label: 'Resume / Role Mismatch' },
  { value: 'Billing / Renewal', label: 'Billing / Subscription / Renewal' },
  { value: 'Other', label: 'Other (Custom Flag)' },
];

export default function ClientApplicantChatsOversight({
  title = 'Client ↔ Applicant Messages Oversight',
  subtitle = 'Full visibility into direct conversations between Clients and matched Applicants, with automatic risk detection and one-click staff flagging.',
}) {
  const [threads, setThreads] = useState([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // all | flagged | unanswered | active
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Flag / Escalate Chat drawer state
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagCategory, setFlagCategory] = useState('Client Dissatisfaction');
  const [flagSeverity, setFlagSeverity] = useState('high');
  const [flagTitle, setFlagTitle] = useState('');
  const [flagNotes, setFlagNotes] = useState('');
  const [flagSaving, setFlagSaving] = useState(false);
  const [flagFeedback, setFlagFeedback] = useState('');
  const [flaggedThreads, setFlaggedThreads] = useState({});

  const loadThreads = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/messages/client-applicant', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load conversations.');
      const list = data.threads || [];
      setThreads(list);
      setSelectedKey((prev) => prev || list[0]?.threadKey || '');
    } catch (err) {
      setError(err.message || 'Unable to load conversations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  const enrichedThreads = useMemo(() => {
    return threads.map((thread) => ({
      ...thread,
      risk: analyzeChatThreadRisk(thread),
    }));
  }, [threads]);

  const counts = useMemo(
    () => ({
      all: enrichedThreads.length,
      flagged: enrichedThreads.filter((t) => t.risk.flagCount > 0).length,
      unanswered: enrichedThreads.filter((t) => t.risk.unansweredHours !== null).length,
      active: enrichedThreads.filter((t) => (t.messages || []).length > 0).length,
    }),
    [enrichedThreads]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedThreads
      .filter((t) => {
        if (filterMode === 'flagged' && t.risk.flagCount === 0) return false;
        if (filterMode === 'unanswered' && t.risk.unansweredHours === null) return false;
        if (filterMode === 'active' && (t.messages || []).length === 0) return false;
        if (!q) return true;
        const text = `${t.clientName} ${t.clientEmail} ${t.applicantName} ${t.applicantEmail} ${(t.messages || []).map((m) => m.body).join(' ')} ${(t.risk.flags || []).map((f) => f.label).join(' ')}`.toLowerCase();
        return text.includes(q);
      })
      .sort((a, b) => {
        // Prioritize critical / flagged threads at the top for fast oversight
        const sevRank = { critical: 3, warning: 2, clean: 1 };
        const diff = (sevRank[b.risk.highestSeverity] || 0) - (sevRank[a.risk.highestSeverity] || 0);
        if (diff !== 0) return diff;
        return (b.messages?.length || 0) - (a.messages?.length || 0);
      });
  }, [enrichedThreads, filterMode, search]);

  const activeThread = filtered.find((t) => t.threadKey === selectedKey) || filtered[0] || null;

  const openFlagDrawer = (thread, specificMessage = null) => {
    if (!thread) return;
    const primaryFlag = thread.risk?.flags?.[0];
    const defaultCategory =
      primaryFlag?.code === 'OFF_PLATFORM_RISK'
        ? 'Off-Platform / Policy Breach'
        : primaryFlag?.code === 'UNANSWERED_24H'
          ? 'Unresponsive Applicant'
          : primaryFlag?.code === 'RESUME_QUALITY_CHAT'
            ? 'Resume / Quality Issue'
            : primaryFlag?.code === 'CLIENT_FRUSTRATION' || primaryFlag?.code === 'ESCALATION_REQUEST'
              ? 'Client Dissatisfaction'
              : 'Other';
    setFlagCategory(defaultCategory);
    setFlagSeverity(thread.risk?.highestSeverity === 'critical' ? 'critical' : 'high');
    setFlagTitle(
      specificMessage
        ? `Chat flag (${thread.clientName} ↔ ${thread.applicantName})`
        : primaryFlag
          ? `${primaryFlag.label}: ${thread.clientName} ↔ ${thread.applicantName}`
          : `Conversation review needed: ${thread.clientName} ↔ ${thread.applicantName}`
    );
    const quote = specificMessage
      ? `Flagged message from ${specificMessage.senderName} (${specificMessage.senderRole === 'user_client' ? 'Client' : 'Applicant'}):\n"${specificMessage.body}"`
      : primaryFlag
        ? `Auto-detected signals: ${thread.risk.flags.map((f) => f.label).join(', ')}.\n${primaryFlag.reason}`
        : `Manual staff review flagged for conversation between ${thread.clientName} and ${thread.applicantName}.`;
    setFlagNotes(quote);
    setFlagFeedback('');
    setFlagOpen(true);
  };

  const submitChatFlag = async () => {
    if (!activeThread || !flagTitle.trim()) return;
    setFlagSaving(true);
    setFlagFeedback('');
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
          title: `[Chat Flag · ${flagCategory}] ${flagTitle.trim()}`,
          description: flagNotes.trim() || `Conversation between ${activeThread.clientName} and ${activeThread.applicantName}.`,
          severity: flagSeverity,
          category: flagCategory,
          clientId: activeThread.clientId || null,
          applicantId: activeThread.applicantId || null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not log chat flag.');
      setFlaggedThreads((prev) => ({ ...prev, [activeThread.threadKey]: true }));
      setFlagFeedback('Flagged & escalated to internal staff (invisible to Clients).');
      setFlagOpen(false);
    } catch (err) {
      setError(err.message || 'Could not log chat flag.');
    } finally {
      setFlagSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950">{title}</h2>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {counts.flagged > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
              <FiAlertTriangle className="h-3.5 w-3.5" />
              {counts.flagged} Auto-Flagged
            </span>
          )}
          <button
            type="button"
            onClick={loadThreads}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {flagFeedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <span className="inline-flex items-center gap-1.5">
            <FiCheckCircle className="h-4 w-4 shrink-0" />
            {flagFeedback}
          </span>
          <button type="button" onClick={() => setFlagFeedback('')} className="text-emerald-700 hover:text-emerald-900">
            <FiX className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search + Smart Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All Threads (${counts.all})` },
            { id: 'flagged', label: `Flagged (${counts.flagged})`, danger: counts.flagged > 0 },
            { id: 'unanswered', label: `Unanswered 24h+ (${counts.unanswered})` },
            { id: 'active', label: `With Messages (${counts.active})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilterMode(pill.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === pill.id
                  ? pill.danger
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-[#1E50C3] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <label className="relative block flex-1 min-w-[240px] max-w-md">
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, applicant, message, or risk flag..."
            className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-4 text-xs outline-none focus:border-blue-500"
          />
        </label>
      </div>

      {loading ? (
        <p className="py-8 text-center text-xs text-slate-500">Loading Client ↔ Applicant threads...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
          <FiMessageSquare className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-xs text-slate-500">No Client ↔ Applicant conversation threads match this filter.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
          {/* Left thread selector */}
          <div className="max-h-[460px] space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
            {filtered.map((thread) => {
              const active = activeThread?.threadKey === thread.threadKey;
              const isCritical = thread.risk.highestSeverity === 'critical';
              const isWarning = thread.risk.highestSeverity === 'warning';
              return (
                <button
                  key={thread.threadKey}
                  type="button"
                  onClick={() => {
                    setSelectedKey(thread.threadKey);
                    setFlagOpen(false);
                  }}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? 'border-blue-300 bg-blue-50/80 text-blue-900 shadow-xs'
                      : isCritical
                        ? 'border-rose-200 bg-rose-50/40 text-slate-800 hover:bg-rose-50/70'
                        : isWarning
                          ? 'border-amber-200 bg-amber-50/35 text-slate-800 hover:bg-amber-50/70'
                          : 'border-transparent text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-xs font-bold">
                      {thread.clientName} ↔ {thread.applicantName}
                    </p>
                    {thread.risk.flagCount > 0 && (
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isCritical
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-500 text-white'
                        }`}
                      >
                        <FiFlag className="h-2.5 w-2.5" />
                        {thread.risk.flagCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                    <span>
                      {thread.messages.length} message{thread.messages.length === 1 ? '' : 's'}
                    </span>
                    {thread.risk.unansweredHours !== null && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                        <FiClock className="h-3 w-3" />
                        Unanswered {thread.risk.unansweredHours}h
                      </span>
                    )}
                  </div>
                  {thread.risk.flags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {thread.risk.flags.slice(0, 2).map((flag) => (
                        <span
                          key={flag.code}
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            flag.severity === 'critical'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {flag.label}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right active thread viewer */}
          <div className="flex max-h-[460px] flex-col rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 rounded-t-xl">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  Client: {activeThread?.clientName} · Applicant: {activeThread?.applicantName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {activeThread?.clientEmail} ↔ {activeThread?.applicantEmail}
                </p>
              </div>
              {activeThread && (
                <button
                  type="button"
                  onClick={() => openFlagDrawer(activeThread)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    flaggedThreads[activeThread.threadKey]
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <FiFlag className="h-3.5 w-3.5" />
                  {flaggedThreads[activeThread.threadKey] ? 'Flagged to Staff ✓' : 'Flag / Escalate Chat'}
                </button>
              )}
            </div>

            {/* Auto-detected risk signals banner */}
            {activeThread?.risk?.flags?.length > 0 && (
              <div className="border-b border-rose-200/80 bg-rose-50/70 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800">
                    <FiAlertOctagon className="h-3.5 w-3.5" />
                    Conversation Flags Detected:
                  </span>
                  {activeThread.risk.flags.map((flag) => (
                    <span
                      key={flag.code}
                      title={flag.reason}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        flag.severity === 'critical'
                          ? 'bg-rose-600 text-white'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {flag.label}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Inline Flag / Escalate Drawer */}
            {flagOpen && activeThread && (
              <div className="border-b border-slate-200 bg-white px-4 py-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">
                    Flag Conversation for Internal Escalation (Hidden from Client)
                  </p>
                  <button
                    type="button"
                    onClick={() => setFlagOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <FiX className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-slate-600">Flag Category</span>
                    <select
                      value={flagCategory}
                      onChange={(e) => setFlagCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                    >
                      {FLAG_CATEGORIES.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-slate-600">Severity</span>
                    <select
                      value={flagSeverity}
                      onChange={(e) => setFlagSeverity(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Issue Summary</span>
                  <input
                    type="text"
                    value={flagTitle}
                    onChange={(e) => setFlagTitle(e.target.value)}
                    placeholder="Summarize what needs attention..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Evidence / Notes</span>
                  <textarea
                    rows={2}
                    value={flagNotes}
                    onChange={(e) => setFlagNotes(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setFlagOpen(false)}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={flagSaving || !flagTitle.trim()}
                    onClick={submitChatFlag}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    <FiFlag className="h-3.5 w-3.5" />
                    {flagSaving ? 'Escalating…' : 'Submit Staff Flag'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {(activeThread?.messages || []).length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  No messages exchanged in this matched thread yet.
                </p>
              ) : (
                activeThread.messages.map((msg) => {
                  const msgFlags = activeThread.risk?.messageFlagMap?.[msg.id] || [];
                  const isFlaggedMsg = msgFlags.length > 0;
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-xl border p-3 text-xs transition ${
                        isFlaggedMsg
                          ? 'border-rose-300 bg-rose-50/75 shadow-xs'
                          : msg.senderRole === 'user_client'
                            ? 'border-blue-200 bg-blue-50/70'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            {msg.senderName} ({msg.senderRole === 'user_client' ? 'Client' : 'Applicant'})
                          </span>
                          {msgFlags.map((flag) => (
                            <span
                              key={flag.code}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                flag.severity === 'critical'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-amber-500 text-white'
                              }`}
                            >
                              {flag.label}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-normal text-slate-400">
                            {msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => openFlagDrawer(activeThread, msg)}
                            title="Flag this specific message"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-700"
                          >
                            <FiFlag className="h-2.5 w-2.5" />
                            Flag
                          </button>
                        </div>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-slate-800">{msg.body}</p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
