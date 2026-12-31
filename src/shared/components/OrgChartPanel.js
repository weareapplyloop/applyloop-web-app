import { useEffect, useState } from 'react';
import {
  FiBriefcase,
  FiExternalLink,
  FiGitBranch,
  FiRefreshCw,
  FiShield,
  FiUser,
  FiUsers,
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

function StatusDot({ status }) {
  const active = String(status || 'active').toLowerCase() === 'active';
  return (
    <span
      className={`inline-block h-2 w-2 rounded-full ${
        active ? 'bg-emerald-500' : 'bg-amber-400'
      }`}
      title={status || 'active'}
    />
  );
}

/**
 * Live Organogram & Client Map Component.
 * Shows:
 * - Personalized Reporting Chain (Line Manager, Overall Bosses, Direct Reports, My Client Map)
 * - Full Company Organogram (Owner / Admin / Operations → Chief Applicants → Applicants → Clients + Specialist Teams)
 */
export default function OrgChartPanel({
  title = 'ApplyLoop Organogram & Client Map',
  subtitle = 'Live reporting structure, line managers, leadership, Chief Applicants, Applicants, and client coverage.',
  compact = false,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOrg = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      if (!token) throw new Error('Session unavailable.');
      const res = await fetch('/api/org-chart', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load organogram.');
      setData(json);
    } catch (err) {
      setError(err?.message || 'Could not load organogram.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrg();
  }, []);

  if (loading) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <FiRefreshCw className="animate-spin text-[#1E50C3]" /> Loading live organogram…
        </p>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-medium text-red-600">{error || 'Organogram unavailable.'}</p>
      </section>
    );
  }

  const { leadership, chiefApplicants, unassignedApplicants, specialistTeams, myContext } = data;
  const bosses = [
    ...(leadership?.owners || []),
    ...(leadership?.admins || []),
    ...(leadership?.operations || []),
  ];

  return (
    <section className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${compact ? 'p-4' : 'p-5'}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <FiGitBranch className="text-[#1E50C3]" />
            {title}
          </h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={loadOrg}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FiRefreshCw size={12} /> Refresh
        </button>
      </div>

      {/* My Reporting Chain + Client Map */}
      {myContext && (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {/* Line Manager */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-[#1E50C3]">
              My Line Manager
            </span>
            {myContext.lineManager ? (
              <div className="mt-1.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <StatusDot status={myContext.lineManager.accountStatus} />
                  {myContext.lineManager.fullName}
                </p>
                <p className="text-xs text-slate-500">{myContext.lineManager.email}</p>
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">Reports directly to Leadership</p>
            )}
          </div>

          {/* Overall Bosses */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
              Overall Leadership / Bosses
            </span>
            <div className="mt-1.5 space-y-1">
              {bosses.slice(0, 4).map((boss) => (
                <div key={boss.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{boss.fullName}</span>
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold capitalize text-indigo-700">
                    {boss.role}
                  </span>
                </div>
              ))}
              {bosses.length === 0 && <p className="text-xs text-slate-500">None configured</p>}
            </div>
          </div>

          {/* My Client Map (or Direct Reports) */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
              {myContext.myClients?.length > 0
                ? `My Client Map (${myContext.myClients.length})`
                : myContext.directReports?.length > 0
                  ? `My Direct Reports (${myContext.directReports.length})`
                  : 'My Client Map'}
            </span>
            {myContext.myClients?.length > 0 ? (
              <div className="mt-1.5 space-y-1">
                {myContext.myClients.map((client) => (
                  <div
                    key={client.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white/80 px-2 py-1 text-xs"
                  >
                    <span className="truncate font-semibold text-slate-900">{client.fullName}</span>
                    <span className="shrink-0 text-[10px] font-bold text-emerald-700">
                      {client.applicationsCompleted}/{client.applicationLimit}
                    </span>
                  </div>
                ))}
              </div>
            ) : myContext.directReports?.length > 0 ? (
              <div className="mt-1.5 space-y-1">
                {myContext.directReports.map((rep) => (
                  <div key={rep.id} className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{rep.fullName}</span>
                    <span className="text-[10px] text-slate-500">
                      {rep.clients?.length || 0} client{(rep.clients?.length || 0) === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">No clients assigned yet.</p>
            )}
          </div>
        </div>
      )}

      {/* Full Company Organogram Hierarchy */}
      <div className="mt-5 space-y-4">
        {/* Tier 1: Executive & Admin Leadership */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
            <FiShield className="text-indigo-600" /> Tier 1 — Executive, Admin &amp; Operations Leadership
          </div>
          <div className="flex flex-wrap gap-2">
            {bosses.map((person) => (
              <div
                key={person.id}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xs"
              >
                <StatusDot status={person.accountStatus} />
                <div>
                  <div className="font-bold text-slate-900">{person.fullName}</div>
                  <div className="text-[10px] font-semibold uppercase text-indigo-600">
                    {person.role}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tier 2 & 3: Chief Applicants -> Supervised Applicants -> Client Map */}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
            <FiUsers className="text-[#1E50C3]" /> Tier 2 &amp; 3 — Chief Applicants → Applicants → Client Map
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {(chiefApplicants || []).map((chief) => (
              <div
                key={chief.id}
                className="rounded-xl border border-blue-200/80 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <StatusDot status={chief.accountStatus} />
                      <strong className="text-sm text-slate-900">{chief.fullName}</strong>
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-[#1E50C3]">
                        Chief Applicant
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {chief.email}
                      {chief.lineManager ? ` · Reports to ${chief.lineManager.fullName}` : ''}
                    </p>
                  </div>
                  <span className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700">
                    {chief.totalCoveredClients} client{chief.totalCoveredClients === 1 ? '' : 's'}
                  </span>
                </div>

                {/* Direct self-assigned clients of this Chief Applicant */}
                {chief.directClients?.length > 0 && (
                  <div className="mt-2.5">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                      Self-Assigned Clients ({chief.directClients.length})
                    </span>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {chief.directClients.map((client) => (
                        <span
                          key={client.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-900"
                        >
                          <FiBriefcase size={10} />
                          {client.fullName}
                          {client.tailoredResumeUrl && (
                            <a
                              href={client.tailoredResumeUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#1E50C3]"
                              title="Open Tailored Resume"
                            >
                              <FiExternalLink size={10} />
                            </a>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Supervised Applicants & their Clients */}
                <div className="mt-2.5 space-y-2">
                  {(chief.supervisedApplicants || []).length > 0 ? (
                    chief.supervisedApplicants.map((app) => (
                      <div
                        key={app.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-1.5 font-bold text-slate-800">
                            <FiUser size={12} className="text-slate-500" />
                            {app.fullName}
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                              Applicant
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Target: {app.dailyTarget}/day
                          </span>
                        </div>
                        {app.clients?.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {app.clients.map((client) => (
                              <span
                                key={client.id}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                              >
                                {client.fullName} ({client.applicationsCompleted}/{client.applicationLimit})
                                {client.tailoredResumeUrl && (
                                  <a
                                    href={client.tailoredResumeUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[#1E50C3]"
                                    title="Open Tailored Resume"
                                  >
                                    <FiExternalLink size={10} />
                                  </a>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-400">No clients assigned yet</p>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400">No supervised Applicants assigned yet.</p>
                  )}
                </div>
              </div>
            ))}

            {/* Unassigned Applicants */}
            {unassignedApplicants?.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                <div className="mb-2 text-xs font-bold text-amber-900">
                  Applicants Pending Line Manager ({unassignedApplicants.length})
                </div>
                <div className="space-y-2">
                  {unassignedApplicants.map((app) => (
                    <div
                      key={app.id}
                      className="rounded-lg border border-amber-200/70 bg-white p-2.5 text-xs"
                    >
                      <div className="font-bold text-slate-900">{app.fullName}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(app.clients || []).map((c) => (
                          <span
                            key={c.id}
                            className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                          >
                            {c.fullName}
                          </span>
                        ))}
                        {(!app.clients || app.clients.length === 0) && (
                          <span className="text-[11px] text-slate-400">No clients assigned</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Specialist Departments (Auditors, Prompt Engineers, Linkers) */}
        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Audit Department
            </div>
            <div className="mt-1.5 space-y-1 text-xs">
              {[...(specialistTeams?.chiefAuditors || []), ...(specialistTeams?.teamAuditors || [])].map(
                (p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{p.fullName}</span>
                    <span className="text-[10px] capitalize text-slate-500">
                      {p.role.replace('_', ' ')}
                    </span>
                  </div>
                )
              )}
              {(specialistTeams?.chiefAuditors?.length || 0) +
                (specialistTeams?.teamAuditors?.length || 0) ===
                0 && <p className="text-slate-400">None assigned</p>}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Prompt Engineering
            </div>
            <div className="mt-1.5 space-y-1 text-xs">
              {(specialistTeams?.promptEngineers || []).map((p) => (
                <div key={p.id} className="font-semibold text-slate-800">
                  {p.fullName}
                </div>
              ))}
              {(specialistTeams?.promptEngineers?.length || 0) === 0 && (
                <p className="text-slate-400">None assigned</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Linkers
            </div>
            <div className="mt-1.5 space-y-1 text-xs">
              {(specialistTeams?.linkers || []).map((p) => (
                <div key={p.id} className="font-semibold text-slate-800">
                  {p.fullName}
                </div>
              ))}
              {(specialistTeams?.linkers?.length || 0) === 0 && (
                <p className="text-slate-400">None assigned</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
