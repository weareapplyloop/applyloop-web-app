import { useCallback, useEffect, useState } from 'react';
import {
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiCopy,
  FiDownload,
  FiExternalLink,
  FiMail,
  FiRefreshCw,
  FiZap,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { buildIcsInvite } from '../../lib/onboarding/onboardingScheduler';

async function getToken() {
  const supabase = createClient();
  if (!supabase) throw new Error('Supabase unavailable.');
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) throw new Error('Session expired.');
  return session.access_token;
}

export default function OnboardingSchedulePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [defaultMeetingUrl, setDefaultMeetingUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [editingStepId, setEditingStepId] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editUrl, setEditUrl] = useState('');

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/onboarding-schedule', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to load onboarding schedule.');
      setData(payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  const autoSchedule = async (clientId = null) => {
    setBusyKey(clientId || 'all');
    setNotice('');
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/onboarding-schedule', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: clientId ? 'auto_schedule_client' : 'auto_schedule_all',
          clientId,
          meetingUrl: defaultMeetingUrl.trim() || undefined,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Auto-schedule failed.');
      setNotice(payload.message || 'Onboarding calls auto-scheduled.');
      await loadSchedule();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  };

  const patchStep = async (stepId, patch) => {
    setBusyKey(stepId);
    setNotice('');
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/onboarding-schedule', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId, ...patch }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to update appointment.');
      setEditingStepId('');
      setNotice('Onboarding appointment updated.');
      await loadSchedule();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  };

  const downloadIcs = (item) => {
    const ics = buildIcsInvite({
      uid: `applyloop-${item.stepId}@applyloop.com`,
      title: `ApplyLoop — ${item.label} (${item.clientName})`,
      startIso: item.scheduledAt,
      description: item.emailBody,
      location: item.meetingUrl || 'Online Call',
      attendeeEmail: item.clientEmail,
      attendeeName: item.clientName,
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${item.clientName.replace(/\s+/g, '_')}_${item.stepKey}.ics`;
    link.click();
    URL.revokeObjectURL(url);
    patchStep(item.stepId, { markCalendarSent: true });
  };

  const copyAndOpenEmail = async (item) => {
    try {
      await navigator.clipboard.writeText(`To: ${item.clientEmail}\nSubject: ${item.emailSubject}\n\n${item.emailBody}`);
      setNotice(`Copied invite email for ${item.clientName} to clipboard.`);
    } catch {
      // ignore clipboard errors
    }
    const mailto = `mailto:${encodeURIComponent(item.clientEmail || '')}?subject=${encodeURIComponent(
      item.emailSubject
    )}&body=${encodeURIComponent(item.emailBody)}`;
    window.open(mailto, '_blank');
    await patchStep(item.stepId, { markEmailSent: true });
  };

  const summary = data?.summary || {};
  const overdueCalls = data?.overdueCalls || [];
  const upcomingCalls = data?.upcomingCalls || [];
  const clients = data?.clients || [];
  const allCalls = [
    ...overdueCalls.map((c) => ({ ...c, isOverdue: true })),
    ...upcomingCalls.map((c) => ({ ...c, isOverdue: false })),
  ];

  return (
    <div className="space-y-6">
      {/* Header & Auto-Schedule Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-950">
              Onboarding Tracker &amp; Call Auto-Scheduler
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Auto-schedule Initial Consultations, Resume/Preference Alignments, and Touch Calls (Day 14 / 28 / 42) with 1-click Google Calendar, .ICS, and client email invites.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="url"
              value={defaultMeetingUrl}
              onChange={(e) => setDefaultMeetingUrl(e.target.value)}
              placeholder="Default Zoom / Google Meet link (optional)"
              className="w-64 rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-blue-500"
            />
            <button
              type="button"
              disabled={busyKey === 'all'}
              onClick={() => autoSchedule(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E50C3] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#173f9b] disabled:opacity-50"
            >
              <FiZap className="h-3.5 w-3.5" />
              {busyKey === 'all' ? 'Scheduling...' : 'Auto-Schedule All Clients'}
            </button>
            <button
              type="button"
              onClick={loadSchedule}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FiRefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
            {notice}
          </div>
        )}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">Upcoming Calls</span>
            <strong className="mt-1.5 block text-2xl font-extrabold text-blue-800">{summary.upcomingCallsCount ?? 0}</strong>
          </div>
          <div className="rounded-xl border border-rose-100 bg-rose-50/70 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600">Overdue Calls</span>
            <strong className="mt-1.5 block text-2xl font-extrabold text-rose-700">{summary.overdueCallsCount ?? 0}</strong>
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Avg Progress</span>
            <strong className="mt-1.5 block text-2xl font-extrabold text-emerald-800">{summary.avgCompletionPct ?? 0}%</strong>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Scheduled Clients</span>
            <strong className="mt-1.5 block text-2xl font-extrabold text-slate-900">
              {summary.scheduledClientsCount ?? 0} / {summary.totalClients ?? 0}
            </strong>
          </div>
        </div>
      </section>

      {/* Scheduled Calls & Calendar Invites */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-950">Scheduled Onboarding Calls &amp; Appointments</h3>
            <p className="text-xs text-slate-500">Add directly to Google Calendar with client email attached, export .ICS, or send invite email.</p>
          </div>
        </div>

        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading onboarding calendar...</p>
        ) : allCalls.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No calls scheduled yet. Click <strong>Auto-Schedule All Clients</strong> above to generate dates for every client.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {allCalls.slice(0, 25).map((item) => {
              const isEditing = editingStepId === item.stepId;
              return (
                <div
                  key={item.stepId}
                  className={`rounded-xl border p-4 ${
                    item.isOverdue
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            item.isOverdue
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {item.isOverdue ? 'Overdue' : 'Scheduled'}
                        </span>
                        <strong className="text-sm font-bold text-slate-950">
                          {item.label} — {item.clientName}
                        </strong>
                        <span className="text-xs text-slate-500">({item.clientEmail})</span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <FiClock className="h-3.5 w-3.5 text-blue-600" />
                          {new Date(item.scheduledAt).toLocaleString('en-US', {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                        {item.meetingUrl && (
                          <a
                            href={item.meetingUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                          >
                            Meeting Link <FiExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {item.calendarInviteSentAt && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            ✓ Calendar Added
                          </span>
                        )}
                        {item.inviteEmailSentAt && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            ✓ Email Sent
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={item.googleCalendarUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => patchStep(item.stepId, { markCalendarSent: true })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <FiCalendar className="h-3.5 w-3.5" /> Google Calendar
                      </a>
                      <button
                        type="button"
                        onClick={() => downloadIcs(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <FiDownload className="h-3.5 w-3.5" /> .ICS
                      </button>
                      <button
                        type="button"
                        onClick={() => copyAndOpenEmail(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-700 hover:bg-purple-100"
                      >
                        <FiMail className="h-3.5 w-3.5" /> Email Invite
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStepId(isEditing ? '' : item.stepId);
                          setEditDate(item.scheduledAt ? item.scheduledAt.slice(0, 16) : '');
                          setEditUrl(item.meetingUrl || '');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Reschedule
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === item.stepId}
                        onClick={() => patchStep(item.stepId, { status: 'completed' })}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <FiCheckCircle className="h-3.5 w-3.5" /> Done
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      <input
                        type="datetime-local"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <input
                        type="url"
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        placeholder="Meeting link (Zoom / Meet)"
                        className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          patchStep(item.stepId, {
                            scheduledAt: editDate ? new Date(editDate).toISOString() : null,
                            meetingUrl: editUrl,
                          })
                        }
                        className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Save Date
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Per-Client 13-Step Onboarding Progress */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-slate-950">Client Onboarding Progress</h3>
        <p className="mt-1 text-xs text-slate-500">Auto-schedule all 9 onboarding &amp; touch-call dates for any client with one click.</p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-4">Client</th>
                <th className="py-2.5 pr-4">Progress</th>
                <th className="py-2.5 pr-4">Next Stage</th>
                <th className="py-2.5 pr-4">Scheduled Calls</th>
                <th className="py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 pr-4">
                    <strong className="block text-slate-900">{c.name}</strong>
                    <span className="text-slate-500">{c.email}</span>
                  </td>
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${c.percentComplete}%` }}
                        />
                      </div>
                      <span className="font-bold text-slate-700">
                        {c.completedSteps}/{c.totalSteps} ({c.percentComplete}%)
                      </span>
                    </div>
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-700">{c.nextStepLabel}</td>
                  <td className="py-3 pr-4">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                      {c.scheduledSteps} scheduled
                    </span>
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      disabled={busyKey === c.id}
                      onClick={() => autoSchedule(c.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <FiCalendar className="h-3.5 w-3.5" />
                      {busyKey === c.id ? 'Scheduling...' : 'Auto-Schedule'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
