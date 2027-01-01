import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FiAlertOctagon,
  FiAlertTriangle,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiCreditCard,
  FiFlag,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiTarget,
  FiTrendingDown,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ThreeLensScorecard from './ThreeLensScorecard';

async function getAccessToken() {
  const supabase = createClient();
  if (!supabase) return '';
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || '';
}

const CODE_LABELS = {
  STALLED_48H: 'No Apps 48h+',
  STALLED_24H: 'No Apps 24–48h',
  SLOW_SUBMISSION: 'Taking Too Long',
  RENEWAL_NEEDED: 'Renewal Due',
  HIGH_DECLINES: 'High Declines',
  APPLICANT_HIGH_DECLINES: 'Applicant High Declines',
  HIGH_PENDINGS: 'High Pendings',
  BELOW_ATS_THRESHOLD: 'ATS < 90 Benchmark',
  MISSING_SNAPSHOTS: 'Missing Snapshot',
  DUPLICATE_SNAPSHOTS: 'Duplicate Snapshot',
  DUPLICATE_RESUMES: 'Identical Resume',
  DUPLICATE_JOB_URLS: 'Duplicate Job URL',
  RAPID_SUBMISSIONS: 'Rapid-Fire Burst',
  LOW_EFFORT_SUBMISSION: 'Low-Effort Record',
};

function formatLastSeen(hours) {
  if (hours === null || hours === undefined) return 'Never applied';
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  return rem > 0 ? `${days}d ${rem}h ago` : `${days}d ago`;
}

export default function OperationsWatchtowerPanel({
  refreshSignal = 0,
  title = 'Operations Watchtower & Anti-Exploit Monitor',
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [windowDays, setWindowDays] = useState(30);
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all'); // 'all' | 'critical'
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState('all'); // all | ats_benchmark | anti_exploit | timeline | renewal | quality | custom_flags | client_timeline | applicants_risk
  const [escalatingId, setEscalatingId] = useState('');
  const [escalatedIds, setEscalatedIds] = useState({});
  const [customFlags, setCustomFlags] = useState([]);
  const [showOtherFlagForm, setShowOtherFlagForm] = useState(false);
  const [otherFlagForm, setOtherFlagForm] = useState({
    category: 'Other',
    severity: 'high',
    clientId: '',
    title: '',
    description: '',
  });
  const [savingOtherFlag, setSavingOtherFlag] = useState(false);
  const [otherFlagNotice, setOtherFlagNotice] = useState('');
  const PAGE_SIZE = 12;

  const loadWatchtower = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const [res, escRes] = await Promise.all([
        fetch(`/api/operations/watchtower?days=${encodeURIComponent(windowDays)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }),
        fetch('/api/escalations', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }).catch(() => null),
      ]);
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Could not load Operations Watchtower.');
      }
      setData(payload);
      if (escRes && escRes.ok) {
        const escPayload = await escRes.json().catch(() => ({}));
        setCustomFlags(
          (escPayload.escalations || []).filter((item) =>
            ['open', 'monitoring', 'escalated_to_owner'].includes(item.status)
          )
        );
      }
    } catch (err) {
      setError(err?.message || 'Could not load Operations Watchtower.');
    } finally {
      setLoading(false);
    }
  }, [windowDays]);

  const handleSubmitOtherFlag = async () => {
    if (!otherFlagForm.title.trim()) return;
    setSavingOtherFlag(true);
    setOtherFlagNotice('');
    try {
      const token = await getAccessToken();
      const selectedClient = (data?.clientTimeline || []).find(
        (c) => c.clientId === otherFlagForm.clientId
      );
      const res = await fetch('/api/escalations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `[${otherFlagForm.category}] ${otherFlagForm.title.trim()}${
            selectedClient ? ` — ${selectedClient.clientName}` : ''
          }`,
          description: otherFlagForm.description.trim() || null,
          severity: otherFlagForm.severity,
          category: otherFlagForm.category,
          clientId: otherFlagForm.clientId || null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not create custom flag.');
      setOtherFlagForm({
        category: 'Other',
        severity: 'high',
        clientId: '',
        title: '',
        description: '',
      });
      setShowOtherFlagForm(false);
      setOtherFlagNotice('Flag logged and escalated across staff (hidden from clients).');
      setTab('custom_flags');
      await loadWatchtower();
    } catch (err) {
      setError(err?.message || 'Could not create custom flag.');
    } finally {
      setSavingOtherFlag(false);
    }
  };

  useEffect(() => {
    loadWatchtower();
  }, [loadWatchtower, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [tab, searchQuery, severityFilter, windowDays]);

  const handleEscalate = async (alert) => {
    setEscalatingId(alert.id);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/escalations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `[Operations Watchtower] ${alert.title} — ${alert.clientName}`,
          description: `${alert.evidence} Recommended action: ${alert.recommendedAction}`,
          severity: alert.severity === 'critical' ? 'high' : 'medium',
          category: alert.category === 'anti_exploit' ? 'integrity' : alert.category,
          clientId: alert.clientId || null,
        }),
      });
      if (res.ok) {
        setEscalatedIds((prev) => ({ ...prev, [alert.id]: true }));
      }
    } finally {
      setEscalatingId('');
    }
  };

  const summary = data?.summary || {
    totalAlerts: 0,
    criticalAlerts: 0,
    stalledClients: 0,
    renewalsNeeded: 0,
    highRiskQuality: 0,
    antiExploitFlags: 0,
    missingSnapshotsTotal: 0,
    belowAtsThresholdApps: 0,
    totalScannedApps: 0,
    atsThreshold: 90,
    platformAvgAts: null,
    platformAvgRecruiter: null,
    platformAvgHiringManager: null,
  };

  const alerts = useMemo(() => data?.alerts || [], [data]);
  const clientTimeline = useMemo(() => data?.clientTimeline || [], [data]);
  const applicantRiskSummary = useMemo(() => data?.applicantRiskSummary || [], [data]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleAlerts = useMemo(() => {
    if (tab === 'client_timeline' || tab === 'applicants_risk') return [];
    return alerts.filter((a) => {
      if (tab !== 'all' && a.category !== tab) return false;
      if (severityFilter === 'critical' && a.severity !== 'critical') return false;
      if (normalizedQuery) {
        return [a.title, a.clientName, a.applicantName, a.evidence, a.code]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      }
      return true;
    });
  }, [alerts, tab, severityFilter, normalizedQuery]);

  const filteredClientTimeline = useMemo(() => {
    return clientTimeline.filter((c) => {
      if (severityFilter === 'critical' && c.highestSeverity !== 'critical') return false;
      if (normalizedQuery) {
        return [c.clientName, c.plan, ...(c.assignedApplicants || [])]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      }
      return true;
    });
  }, [clientTimeline, severityFilter, normalizedQuery]);

  const filteredApplicantsRisk = useMemo(() => {
    return applicantRiskSummary.filter((a) => {
      if (severityFilter === 'critical' && a.riskLevel !== 'critical') return false;
      if (normalizedQuery) {
        return [a.applicantName, ...(a.riskReasons || [])]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      }
      return true;
    });
  }, [applicantRiskSummary, severityFilter, normalizedQuery]);

  const filteredCustomFlags = useMemo(() => {
    return customFlags.filter((item) => {
      if (severityFilter === 'critical' && !['critical', 'high'].includes(item.severity)) return false;
      if (normalizedQuery) {
        return [item.title, item.description, item.clientName, item.applicantName, item.createdByName]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      }
      return true;
    });
  }, [customFlags, severityFilter, normalizedQuery]);

  const activeListLength =
    tab === 'client_timeline'
      ? filteredClientTimeline.length
      : tab === 'applicants_risk'
        ? filteredApplicantsRisk.length
        : tab === 'custom_flags'
          ? filteredCustomFlags.length
          : visibleAlerts.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;

  const pagedAlerts = visibleAlerts.slice(pageStart, pageStart + PAGE_SIZE);
  const pagedClients = filteredClientTimeline.slice(pageStart, pageStart + PAGE_SIZE);
  const pagedApplicants = filteredApplicantsRisk.slice(pageStart, pageStart + PAGE_SIZE);
  const pagedCustomFlags = filteredCustomFlags.slice(pageStart, pageStart + PAGE_SIZE);

  const counts = useMemo(
    () => ({
      all: alerts.length,
      ats_benchmark: alerts.filter((a) => a.category === 'ats_benchmark').length,
      anti_exploit: alerts.filter((a) => a.category === 'anti_exploit').length,
      timeline: alerts.filter((a) => a.category === 'timeline').length,
      renewal: alerts.filter((a) => a.category === 'renewal').length,
      quality: alerts.filter((a) => a.category === 'quality').length,
      custom_flags: customFlags.length,
      client_timeline: clientTimeline.length,
      applicants_risk: applicantRiskSummary.length,
    }),
    [alerts, customFlags, clientTimeline, applicantRiskSummary]
  );

  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-blue-50/40 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
              <FiShield className="h-4 w-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-950">
              {title}
            </h2>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Live SLA timeline, 24–48h stalled clients, subscription renewals, decline/pending risks, and automated anti-gaming detection (missing/duplicate snapshots, copy-pasted resumes, rapid-fire bursts, duplicate URLs).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            {[
              { d: 7, label: '7d' },
              { d: 30, label: '30d' },
              { d: 90, label: '90d' },
              { d: 0, label: 'All' },
            ].map((opt) => (
              <button
                key={opt.d}
                type="button"
                onClick={() => setWindowDays(opt.d)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  windowDays === opt.d
                    ? 'bg-[#1E50C3] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowOtherFlagForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 shadow-sm transition hover:bg-rose-100"
          >
            <FiPlus className="h-3.5 w-3.5" />
            Flag Custom / Other
          </button>
          <button
            type="button"
            onClick={loadWatchtower}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Scanning…' : 'Rescan Now'}
          </button>
        </div>
      </div>

      {/* 5-Card Summary Strip (balanced, zero horizontal scroll) */}
      <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/40 p-4 sm:grid-cols-3 lg:grid-cols-5 sm:px-6">
        <div className={`rounded-xl border p-3.5 ${summary.belowAtsThresholdApps > 0 ? 'border-rose-200 bg-rose-50/70' : 'border-emerald-200 bg-emerald-50/60'}`}>
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <span>ATS &lt; 90 Apps</span>
            <FiTarget className={`h-4 w-4 ${summary.belowAtsThresholdApps > 0 ? 'text-rose-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold ${summary.belowAtsThresholdApps > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {loading ? '—' : summary.belowAtsThresholdApps}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {summary.platformAvgAts !== null
              ? `Avg ATS ${summary.platformAvgAts}% · Rec ${summary.platformAvgRecruiter}% · HM ${summary.platformAvgHiringManager}%`
              : `${summary.totalScannedApps || 0} apps scanned`}
          </p>
        </div>
        <div className={`rounded-xl border p-3.5 ${summary.antiExploitFlags > 0 ? 'border-rose-200 bg-rose-50/70' : 'border-emerald-200 bg-emerald-50/60'}`}>
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <span>Anti-Exploit Flags</span>
            <FiAlertOctagon className={`h-4 w-4 ${summary.antiExploitFlags > 0 ? 'text-rose-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold ${summary.antiExploitFlags > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {loading ? '—' : summary.antiExploitFlags}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {summary.missingSnapshotsTotal} missing snapshot{summary.missingSnapshotsTotal === 1 ? '' : 's'}
          </p>
        </div>

        <div className={`rounded-xl border p-3.5 ${summary.stalledClients > 0 ? 'border-amber-200 bg-amber-50/70' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <span>Stalled (24–48h)</span>
            <FiClock className={`h-4 w-4 ${summary.stalledClients > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold ${summary.stalledClients > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {loading ? '—' : summary.stalledClients}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Active clients w/o recent apps</p>
        </div>

        <div className={`rounded-xl border p-3.5 ${summary.renewalsNeeded > 0 ? 'border-blue-200 bg-blue-50/70' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <span>Renewals Due</span>
            <FiCreditCard className={`h-4 w-4 ${summary.renewalsNeeded > 0 ? 'text-blue-600' : 'text-slate-400'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold ${summary.renewalsNeeded > 0 ? 'text-blue-700' : 'text-slate-900'}`}>
            {loading ? '—' : summary.renewalsNeeded}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Ending &le;7d or &ge;85% quota</p>
        </div>

        <div className={`rounded-xl border p-3.5 ${summary.highRiskQuality > 0 ? 'border-orange-200 bg-orange-50/70' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <span>Declines / Pending</span>
            <FiTrendingDown className={`h-4 w-4 ${summary.highRiskQuality > 0 ? 'text-orange-600' : 'text-slate-400'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold ${summary.highRiskQuality > 0 ? 'text-orange-700' : 'text-slate-900'}`}>
            {loading ? '—' : summary.highRiskQuality}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">High rejections or backlog</p>
        </div>
      </div>

      {/* Filter Tabs + Scale Search/Severity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: `All Alerts (${counts.all})` },
            { id: 'ats_benchmark', label: `ATS < 90 (${counts.ats_benchmark})` },
            { id: 'anti_exploit', label: `Anti-Exploit & Proof (${counts.anti_exploit})` },
            { id: 'timeline', label: `Timeline & Stalled (${counts.timeline})` },
            { id: 'renewal', label: `Renewals (${counts.renewal})` },
            { id: 'quality', label: `Declines & Pendings (${counts.quality})` },
            { id: 'custom_flags', label: `Chat & Other Flags (${counts.custom_flags})` },
            { id: 'client_timeline', label: `Client Timeline (${counts.client_timeline})` },
            { id: 'applicants_risk', label: `Applicants Risk (${counts.applicants_risk})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                tab === item.id
                  ? item.id === 'anti_exploit' || item.id === 'ats_benchmark'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-[#1E50C3] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Filter client, applicant, company…"
              style={{ minHeight: 34, height: 34, paddingLeft: 30, paddingRight: 12, fontSize: 12 }}
              className="w-52 rounded-xl border border-slate-200 bg-white text-slate-700"
            />
          </div>
          <button
            type="button"
            onClick={() => setSeverityFilter((prev) => (prev === 'critical' ? 'all' : 'critical'))}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              severityFilter === 'critical'
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {severityFilter === 'critical' ? 'Critical Only ✓' : 'Critical Only'}
          </button>
        </div>
      </div>

      {otherFlagNotice && (
        <div className="mx-5 mt-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 sm:mx-6">
          <span className="inline-flex items-center gap-1.5">
            <FiCheckCircle className="h-4 w-4" />
            {otherFlagNotice}
          </span>
          <button type="button" onClick={() => setOtherFlagNotice('')} className="text-emerald-700">
            <FiX className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showOtherFlagForm && (
        <div className="mx-5 mt-4 rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3 sm:mx-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-rose-800">
              Log Custom / Other Operational Flag (Staff Only)
            </h3>
            <button
              type="button"
              onClick={() => setShowOtherFlagForm(false)}
              className="text-slate-500 hover:text-slate-800"
            >
              <FiX className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Flag Category</span>
              <select
                value={otherFlagForm.category}
                onChange={(e) => setOtherFlagForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="Chat Flag">Chat / Communication</option>
                <option value="Client Dissatisfaction">Client Dissatisfaction</option>
                <option value="Policy / Anti-Exploit">Policy / Anti-Exploit</option>
                <option value="Resume / Quality">Resume / Quality</option>
                <option value="Deadline / SLA">Deadline / SLA</option>
                <option value="Other">Other</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Severity</span>
              <select
                value={otherFlagForm.severity}
                onChange={(e) => setOtherFlagForm((f) => ({ ...f, severity: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Client (Optional)</span>
              <select
                value={otherFlagForm.clientId}
                onChange={(e) => setOtherFlagForm((f) => ({ ...f, clientId: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                <option value="">All / Platform-wide</option>
                {clientTimeline.map((c) => (
                  <option key={c.clientId} value={c.clientId}>
                    {c.clientName}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Flag Summary</span>
              <input
                type="text"
                value={otherFlagForm.title}
                onChange={(e) => setOtherFlagForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Describe the issue to flag across Operations, Audit, Chief, and Owner..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">Context / Evidence (Optional)</span>
              <input
                type="text"
                value={otherFlagForm.description}
                onChange={(e) => setOtherFlagForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Add links, chat context, or next steps..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowOtherFlagForm(false)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingOtherFlag || !otherFlagForm.title.trim()}
              onClick={handleSubmitOtherFlag}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <FiFlag className="h-3.5 w-3.5" />
              {savingOtherFlag ? 'Logging…' : 'Log Flag'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Body */}
      <div className="p-5 sm:px-6">
        {loading && !data ? (
          <div className="py-10 text-center text-sm text-slate-400">
            Scanning client timelines, renewals, snapshots, and submission integrity…
          </div>
        ) : tab === 'client_timeline' ? (
          pagedClients.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No matching clients in this window.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {pagedClients.map((client) => {
                const velocityPill =
                  client.velocityStatus === 'stalled_48h'
                    ? 'bg-rose-100 text-rose-700 border-rose-200'
                    : client.velocityStatus === 'stalled_24h'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200';

                return (
                  <article
                    key={client.clientId}
                    className={`rounded-xl border p-4 transition ${
                      client.highestSeverity === 'critical'
                        ? 'border-rose-200 bg-rose-50/25'
                        : client.highestSeverity === 'warning'
                          ? 'border-amber-200 bg-amber-50/25'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-slate-950">
                          {client.clientName}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {client.plan} · Applicant:{' '}
                          <span className="font-semibold text-slate-700">
                            {client.assignedApplicants.length > 0
                              ? client.assignedApplicants.join(', ')
                              : 'Unassigned'}
                          </span>
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${velocityPill}`}>
                        <FiClock className="h-3 w-3" />
                        {formatLastSeen(client.hoursSinceLastApp)}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-lg bg-slate-50 p-2 border border-slate-100">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Quota / Renewal
                        </span>
                        <span className="mt-0.5 block font-bold text-slate-800">
                          {client.applicationsCompleted}/{client.applicationLimit || '∞'} ({client.quotaPercent}%)
                        </span>
                        {client.daysUntilRenewal !== null && (
                          <span className={`text-[10px] font-semibold ${client.daysUntilRenewal <= 7 ? 'text-rose-600' : 'text-slate-500'}`}>
                            {client.daysUntilRenewal <= 0 ? 'Expired' : `${client.daysUntilRenewal}d left`}
                          </span>
                        )}
                      </div>

                      <div className="rounded-lg bg-slate-50 p-2 border border-slate-100">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Snapshots
                        </span>
                        <span className={`mt-0.5 block font-bold ${client.missingSnapshotCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {client.withSnapshotCount}/{client.totalApps} ({client.snapshotCoveragePercent}%)
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {client.missingSnapshotCount} missing
                        </span>
                      </div>

                      <div className="rounded-lg bg-slate-50 p-2 border border-slate-100">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">
                          Declines / Pend
                        </span>
                        <span className="mt-0.5 block font-bold text-slate-800">
                          {client.rejectedCount} rej · {client.pendingCount} pend
                        </span>
                        <span className={`text-[10px] font-semibold ${client.exploitFlagCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {client.exploitFlagCount > 0
                            ? `${client.exploitFlagCount} integrity flag${client.exploitFlagCount === 1 ? '' : 's'}`
                            : 'Integrity clean'}
                        </span>
                      </div>
                    </div>

                    {client.avgAtsScore !== null && (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                        <span className="text-[10px] font-bold uppercase text-slate-500">3-Lens Avg</span>
                        <ThreeLensScorecard
                          compact
                          atsScore={client.avgAtsScore}
                          recruiterScore={client.avgRecruiterScore}
                          hiringManagerScore={client.avgHiringManagerScore}
                        />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : tab === 'applicants_risk' ? (
          pagedApplicants.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No matching applicants in this window.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {pagedApplicants.map((applicant) => (
                <article
                  key={applicant.applicantId}
                  className={`rounded-xl border p-4 ${
                    applicant.riskLevel === 'critical'
                      ? 'border-rose-200 bg-rose-50/30'
                      : applicant.riskLevel === 'warning'
                        ? 'border-amber-200 bg-amber-50/30'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-950">
                        {applicant.applicantName}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {applicant.assignedClientCount} client{applicant.assignedClientCount === 1 ? '' : 's'} · {applicant.totalApps} application{applicant.totalApps === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        applicant.riskLevel === 'critical'
                          ? 'bg-rose-100 text-rose-700'
                          : applicant.riskLevel === 'warning'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {applicant.riskLevel === 'healthy' ? 'Clean' : applicant.riskLevel}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Decline Rate
                      </span>
                      <span className={`mt-0.5 block font-bold ${applicant.declineRate >= 40 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {applicant.declineRate}% ({applicant.rejectedCount})
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Pend / Intv
                      </span>
                      <span className="mt-0.5 block font-bold text-slate-900">
                        {applicant.pendingCount} pend · {applicant.interviewCount} intv
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">
                        Snapshots
                      </span>
                      <span className={`mt-0.5 block font-bold ${applicant.missingSnapshotCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {applicant.snapshotCoveragePercent}% ({applicant.missingSnapshotCount} miss)
                      </span>
                    </div>
                  </div>

                  {applicant.avgAtsScore !== null && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                      <span className="text-[10px] font-bold uppercase text-slate-500">3-Lens Avg</span>
                      <ThreeLensScorecard
                        compact
                        atsScore={applicant.avgAtsScore}
                        recruiterScore={applicant.avgRecruiterScore}
                        hiringManagerScore={applicant.avgHiringManagerScore}
                      />
                    </div>
                  )}

                  {applicant.riskReasons.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {applicant.riskReasons.map((reason) => (
                        <span
                          key={reason}
                          className="rounded-md border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )
        ) : tab === 'custom_flags' ? (
          pagedCustomFlags.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 py-10 text-center">
              <FiFlag className="h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">No open Chat or Custom flags</p>
              <p className="mt-1 text-xs text-slate-500">
                Use &ldquo;Flag Custom / Other&rdquo; above or flag any Client ↔ Applicant conversation to escalate it here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pagedCustomFlags.map((flag) => {
                const isCrit = ['critical', 'high'].includes(flag.severity);
                return (
                  <article
                    key={flag.id}
                    className={`rounded-xl border p-4 ${
                      isCrit ? 'border-rose-200 bg-rose-50/35' : 'border-amber-200 bg-amber-50/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                            isCrit ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                          }`}
                        >
                          {flag.severity}
                        </span>
                        {flag.clientName && (
                          <span className="text-xs font-semibold text-slate-700">
                            Client: <strong className="text-slate-950">{flag.clientName}</strong>
                          </span>
                        )}
                        {flag.applicantName && (
                          <span className="text-xs text-slate-500">
                            · Applicant: <strong className="text-slate-700">{flag.applicantName}</strong>
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Logged by {flag.createdByName || 'Staff'} ·{' '}
                        {flag.createdAt ? new Date(flag.createdAt).toLocaleString() : ''}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-slate-950">{flag.title}</h3>
                    {flag.description && (
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                        {flag.description}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : pagedAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 py-10 text-center">
            <FiCheckCircle className="h-8 w-8 text-emerald-500" />
            <p className="mt-2 text-sm font-bold text-emerald-900">
              All clear in this category
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              No stalled clients, below-90 ATS resumes, overdue renewals, or exploit flags detected right now.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pagedAlerts.map((alert) => {
              const isCritical = alert.severity === 'critical';
              const isEscalated = Boolean(escalatedIds[alert.id]);
              return (
                <article
                  key={alert.id}
                  className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start sm:justify-between ${
                    isCritical
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                          isCritical
                            ? 'bg-rose-600 text-white'
                            : 'bg-amber-500 text-white'
                        }`}
                      >
                        {isCritical ? (
                          <FiAlertOctagon className="h-3 w-3" />
                        ) : (
                          <FiAlertTriangle className="h-3 w-3" />
                        )}
                        {alert.severity}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {CODE_LABELS[alert.code] || alert.code}
                      </span>
                      <span className="text-xs font-semibold text-slate-700">
                        Client: <strong className="text-slate-950">{alert.clientName}</strong>
                      </span>
                      {alert.applicantName && (
                        <span className="text-xs text-slate-500">
                          · Applicant: <strong className="text-slate-700">{alert.applicantName}</strong>
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 text-sm font-bold text-slate-950">
                      {alert.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {alert.evidence}
                    </p>
                    <p className="mt-1.5 text-xs font-medium text-blue-700">
                      Next step: {alert.recommendedAction}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isEscalated || escalatingId === alert.id}
                      onClick={() => handleEscalate(alert)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        isEscalated
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 cursor-default'
                          : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                      }`}
                    >
                      <FiFlag className="h-3.5 w-3.5" />
                      {isEscalated
                        ? 'Escalated ✓'
                        : escalatingId === alert.id
                          ? 'Escalating…'
                          : 'Escalate'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {activeListLength > PAGE_SIZE && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>
              Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, activeListLength)} of{' '}
              {activeListLength} (scaled window: {windowDays > 0 ? `last ${windowDays}d` : 'all time'})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40"
              >
                <FiChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-semibold text-slate-700">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 disabled:opacity-40"
              >
                <FiChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
