import { useCallback, useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiBarChart2,
  FiCheck,
  FiCopy,
  FiDownload,
  FiFileText,
  FiPrinter,
  FiRefreshCw,
  FiTarget,
  FiUserCheck,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { generateApplicantDocument } from '../../lib/applicants/generateEmploymentLetters';

async function getAccessToken() {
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

export default function ApplicantCommandHubModal({ open, applicantId, onClose, onUpdated }) {
  const [hub, setHub] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedChiefId, setSelectedChiefId] = useState('');
  const [dailyTargetInput, setDailyTargetInput] = useState(10);
  const [selectedClientIds, setSelectedClientIds] = useState([]);
  const [savingKey, setSavingKey] = useState('');
  const [activeDocType, setActiveDocType] = useState('nda');
  const [copiedDoc, setCopiedDoc] = useState(false);

  const loadHub = useCallback(async () => {
    if (!applicantId) return;
    setLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/applicants/${encodeURIComponent(applicantId)}/hub`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load Applicant Hub.');
      setHub(data);
      setSelectedChiefId(data.lineManager?.id || '');
      setDailyTargetInput(data.applicant?.dailyTarget || 10);
      setSelectedClientIds((data.assignedClients || []).map((c) => c.id));
    } catch (err) {
      setError(err.message || 'Unable to load Applicant Hub.');
    } finally {
      setLoading(false);
    }
  }, [applicantId]);

  useEffect(() => {
    if (open && applicantId) {
      setNotice('');
      loadHub();
    }
  }, [open, applicantId, loadHub]);

  if (!open || !applicantId) return null;

  const saveLineManager = async () => {
    setSavingKey('line_manager');
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/applicants/${encodeURIComponent(applicantId)}/hub`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'assign_line_manager', chiefUserId: selectedChiefId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to assign line manager.');
      setNotice(data.message || 'Line manager updated.');
      await loadHub();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingKey('');
    }
  };

  const saveTarget = async () => {
    setSavingKey('target');
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/applicants/${encodeURIComponent(applicantId)}/target`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyTarget: Number(dailyTargetInput) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to update daily target.');
      setNotice('Daily application target updated.');
      await loadHub();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingKey('');
    }
  };

  const saveClientAssignments = async () => {
    setSavingKey('clients');
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/applicants/${encodeURIComponent(applicantId)}/assignments`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientIds: selectedClientIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to update client assignments.');
      setNotice('Assigned clients updated.');
      await loadHub();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingKey('');
    }
  };

  const escalateFlag = async (flag) => {
    setSavingKey(flag.id);
    setNotice('');
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/admin/applicants/${encodeURIComponent(applicantId)}/hub`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'escalate_flag',
          title: `${hub?.applicant?.fullName || 'Applicant'}: ${flag.title}`,
          description: flag.detail,
          severity: flag.severity,
          clientId: flag.clientId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to escalate flag.');
      setNotice(`Escalated "${flag.title}" to Chief Applicant & Owner.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingKey('');
    }
  };

  const generatedDoc = hub
    ? generateApplicantDocument(activeDocType, {
        fullName: hub.applicant.fullName,
        email: hub.applicant.email,
        dailyTarget: hub.applicant.dailyTarget,
        lineManagerName: hub.lineManager?.fullName || '',
      })
    : null;

  const downloadDoc = () => {
    if (!generatedDoc) return;
    const blob = new Blob([generatedDoc.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = generatedDoc.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printDoc = () => {
    if (!generatedDoc) return;
    const win = window.open('', '_blank', 'width=820,height=900');
    if (!win) return;
    win.document.write(
      `<html><head><title>${generatedDoc.title}</title><style>body{font-family:Inter,Arial,sans-serif;padding:40px;line-height:1.6;white-space:pre-wrap;color:#0f172a;font-size:13px;}</style></head><body>${generatedDoc.content.replace(/</g, '&lt;')}</body></html>`
    );
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
      <div className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-slate-50 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
              Applicant Command Hub &amp; Graph
            </p>
            <h2 className="text-xl font-bold text-slate-950">
              {hub?.applicant?.fullName || 'Loading Applicant...'}
            </h2>
            {hub?.applicant?.email && (
              <p className="text-xs text-slate-500">
                {hub.applicant.email} · Status: <strong>{hub.applicant.accountStatus}</strong> · Availability: <strong>{hub.applicant.availability}</strong>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadHub}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              title="Refresh hub"
            >
              <FiRefreshCw />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Close hub"
            >
              <FiX />
            </button>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
              Loading applicant graph, assignments, analytics, and auto-flags...
            </div>
          ) : hub ? (
            <>
              {/* 1. VISUAL RELATIONSHIP & WORKLOAD GRAPH */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-bold text-slate-950">
                  Relationship &amp; Workload Graph
                </h3>
                <p className="text-xs text-slate-500">
                  Live hierarchy connecting Line Manager → Applicant → Assigned Clients
                </p>

                <div className="mt-4 grid items-center gap-4 lg:grid-cols-[1fr_auto_1.1fr_auto_1.4fr]">
                  {/* Line Manager Node */}
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                      Line Manager (Chief)
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {hub.lineManager ? hub.lineManager.fullName : 'Unassigned'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {hub.lineManager?.email || 'Assign a Chief Applicant below'}
                    </p>
                  </div>

                  <div className="hidden text-center text-lg font-bold text-slate-300 lg:block">→</div>

                  {/* Applicant Hub Node */}
                  <div className="rounded-xl border-2 border-blue-600 bg-blue-50/50 p-4">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      Applicant Node
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-950">
                      {hub.applicant.fullName}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Today: <strong>{hub.analytics.todayApplications}/{hub.analytics.dailyTarget}</strong> ({hub.analytics.todayProgressPercent}%)
                    </p>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-blue-100">
                      <div
                        className="h-full bg-blue-600"
                        style={{ width: `${hub.analytics.todayProgressPercent}%` }}
                      />
                    </div>
                  </div>

                  <div className="hidden text-center text-lg font-bold text-slate-300 lg:block">→</div>

                  {/* Assigned Clients Nodes */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Assigned Clients ({hub.assignedClients.length})
                    </span>
                    {hub.assignedClients.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-400">
                        No clients connected yet
                      </div>
                    ) : (
                      hub.assignedClients.map((client) => (
                        <div
                          key={client.id}
                          className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-3 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">{client.fullName}</span>
                            <span className="text-[11px] font-semibold text-emerald-700">
                              {client.completed}/{client.limit} ({client.completionRate}%)
                            </span>
                          </div>
                          {client.unreviewedChanges > 0 && (
                            <p className="mt-1 text-[10px] font-bold text-amber-700">
                              ⚠ {client.unreviewedChanges} unreviewed client update(s)
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>

              {/* 2. AUTO-FLAGS & ESCALATION ALERTS */}
              {hub.autoFlags.length > 0 && (
                <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                    <FiAlertTriangle />
                    <span>Auto-Flags Requiring Attention ({hub.autoFlags.length})</span>
                  </div>
                  <div className="space-y-2">
                    {hub.autoFlags.map((flag) => (
                      <div
                        key={flag.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                              {flag.scope} · {flag.severity}
                            </span>
                            <strong className="text-xs text-slate-900">{flag.title}</strong>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{flag.detail}</p>
                        </div>
                        <button
                          type="button"
                          disabled={savingKey === flag.id}
                          onClick={() => escalateFlag(flag)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {savingKey === flag.id ? 'Escalating...' : 'Escalate Now'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 3. INLINE SETUP CONTROLS: LINE MANAGER, TARGET, CLIENTS */}
              <div className="grid gap-5 lg:grid-cols-3">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <FiUserCheck className="text-blue-600" />
                    Assign Line Manager
                  </div>
                  <select
                    value={selectedChiefId}
                    onChange={(e) => setSelectedChiefId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                  >
                    <option value="">No Line Manager</option>
                    {(hub.chiefApplicants || []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.email})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={savingKey === 'line_manager'}
                    onClick={saveLineManager}
                    className="w-full rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingKey === 'line_manager' ? 'Saving...' : 'Save Line Manager'}
                  </button>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <FiTarget className="text-blue-600" />
                    Daily Application Target
                  </div>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={dailyTargetInput}
                    onChange={(e) => setDailyTargetInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={savingKey === 'target'}
                    onClick={saveTarget}
                    className="w-full rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingKey === 'target' ? 'Saving...' : 'Update Target'}
                  </button>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <FiUsers className="text-blue-600" />
                    Assign Clients ({selectedClientIds.length})
                  </div>
                  <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2.5">
                    {(hub.availableClients || []).map((c) => {
                      const checked = selectedClientIds.includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedClientIds((prev) =>
                                checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                          />
                          <span className="truncate font-medium">{c.fullName}</span>
                          <span className="ml-auto text-[10px] text-slate-400">{c.plan}</span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={savingKey === 'clients'}
                    onClick={saveClientAssignments}
                    className="w-full rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {savingKey === 'clients' ? 'Saving...' : 'Save Client Assignments'}
                  </button>
                </section>
              </div>

              {/* 4. PERFORMANCE & OBSERVABILITY */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-950">
                  <FiBarChart2 className="text-blue-600" />
                  Summary Performance &amp; Observability
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[11px] text-slate-500">Total Applications</p>
                    <p className="mt-1 text-xl font-bold text-slate-950">{hub.analytics.totalApplications}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[11px] text-slate-500">Today vs Target</p>
                    <p className="mt-1 text-xl font-bold text-blue-700">
                      {hub.analytics.todayApplications} / {hub.analytics.dailyTarget}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[11px] text-slate-500">Interviews</p>
                    <p className="mt-1 text-xl font-bold text-emerald-700">{hub.analytics.interviews}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[11px] text-slate-500">Interview Conversion</p>
                    <p className="mt-1 text-xl font-bold text-indigo-700">{hub.analytics.interviewConversion}%</p>
                  </div>
                </div>
              </section>

              {/* 5. AUTO-GENERATE NDA, ENGAGEMENT LETTER & OFFER LETTER */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-950">
                    <FiFileText className="text-blue-600" />
                    Auto-Generate Employment Letters
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'nda', label: 'NDA' },
                      { id: 'engagement', label: 'Engagement Letter' },
                      { id: 'offer', label: 'Offer Letter' },
                    ].map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setActiveDocType(doc.id);
                          setCopiedDoc(false);
                        }}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                          activeDocType === doc.id
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {doc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {generatedDoc && (
                  <>
                    <textarea
                      readOnly
                      rows={11}
                      value={generatedDoc.content}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-5 text-slate-800 outline-none"
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(generatedDoc.content);
                            setCopiedDoc(true);
                            window.setTimeout(() => setCopiedDoc(false), 2000);
                          } catch {
                            // ignore
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedDoc ? <FiCheck /> : <FiCopy />}
                        {copiedDoc ? 'Copied!' : 'Copy Document'}
                      </button>
                      <button
                        type="button"
                        onClick={downloadDoc}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-600 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <FiDownload />
                        Download
                      </button>
                      <button
                        type="button"
                        onClick={printDoc}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <FiPrinter />
                        Print / Save PDF
                      </button>
                    </div>
                  </>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
