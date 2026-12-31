import { useEffect, useState } from 'react';
import {
  FiBriefcase,
  FiExternalLink,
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

function getInitials(name) {
  return (
    String(name || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'U'
  );
}

const RING_THEMES = {
  purple: {
    outer: 'border-white bg-white shadow-md',
    inner: 'bg-gradient-to-br from-purple-600 to-fuchsia-600 text-white',
    name: 'text-purple-700',
    line: '#9333ea',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  green: {
    outer: 'border-white bg-white shadow-md',
    inner: 'bg-gradient-to-br from-emerald-500 to-green-600 text-white',
    name: 'text-emerald-700',
    line: '#22c55e',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  blue: {
    outer: 'border-white bg-white shadow-sm',
    inner: 'bg-gradient-to-br from-blue-600 to-sky-500 text-white',
    name: 'text-blue-700',
    line: '#2563eb',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
};

function AvatarNode({
  name,
  roleLabel,
  email,
  tone = 'blue',
  size = 'md',
  status = 'active',
  highlight = false,
}) {
  const theme = RING_THEMES[tone] || RING_THEMES.blue;
  const active = String(status || 'active').toLowerCase() === 'active';
  const dim =
    size === 'lg'
      ? 'h-16 w-16 text-lg'
      : size === 'sm'
        ? 'h-11 w-11 text-xs'
        : 'h-14 w-14 text-sm';

  return (
    <div className="flex flex-col items-center text-center">
      <div
        className={`relative rounded-full border-4 p-0.5 ${theme.outer} ${
          highlight ? 'ring-2 ring-[#1E50C3] ring-offset-2' : ''
        }`}
      >
        <div
          className={`flex items-center justify-center rounded-full font-extrabold tracking-wide ${dim} ${theme.inner}`}
        >
          {getInitials(name)}
        </div>
        <span
          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white ${
            active ? 'bg-emerald-500' : 'bg-amber-400'
          }`}
          title={status || 'active'}
        />
      </div>
      <p className={`mt-2 max-w-[150px] truncate text-xs font-extrabold uppercase tracking-wide ${theme.name}`}>
        {name}
      </p>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {roleLabel}
      </p>
      {email && (
        <p className="max-w-[160px] truncate text-[10px] text-slate-400">{email}</p>
      )}
    </div>
  );
}

/**
 * Visual Organogram & Client Map for Profile & Settings across all staff portals.
 * Styled with circular color-tiered nodes (Leadership -> Chief Applicants -> Applicants -> Clients)
 * and clean branching connector lines.
 */
export default function OrgChartPanel({
  title = 'ORGANOGRAM',
  subtitle = 'Live ApplyLoop reporting structure, line manager, and client coverage.',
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
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <FiRefreshCw className="animate-spin text-[#1E50C3]" /> Loading organogram…
        </p>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-medium text-red-600">{error || 'Organogram unavailable.'}</p>
      </section>
    );
  }

  const { leadership, chiefApplicants, unassignedApplicants, specialistTeams, myContext } = data;
  const executiveNodes = [
    ...(leadership?.owners || []),
    ...(leadership?.admins || []),
    ...(leadership?.operations || []),
  ];

  // Build middle tier branches (Chief Applicants + Audit/Prompt/Linkers if present)
  const middleBranches = [
    ...(chiefApplicants || []).map((chief) => ({
      id: chief.id,
      name: chief.fullName,
      roleLabel: 'Chief Applicant',
      email: chief.email,
      status: chief.accountStatus,
      children: (chief.supervisedApplicants || []).map((app) => ({
        id: app.id,
        name: app.fullName,
        roleLabel: 'Applicant',
        email: app.email,
        status: app.accountStatus,
        clients: app.clients || [],
      })),
      directClients: chief.directClients || [],
    })),
  ];

  if ((specialistTeams?.chiefAuditors?.length || 0) + (specialistTeams?.teamAuditors?.length || 0) > 0) {
    const lead = specialistTeams.chiefAuditors?.[0] || specialistTeams.teamAuditors?.[0];
    const rest = [
      ...(specialistTeams.chiefAuditors || []).slice(lead && specialistTeams.chiefAuditors?.[0]?.id === lead.id ? 1 : 0),
      ...(specialistTeams.teamAuditors || []).filter((a) => a.id !== lead?.id),
    ];
    middleBranches.push({
      id: `audit-${lead.id}`,
      name: lead.fullName,
      roleLabel: lead.role === 'chief_auditor' ? 'Chief Auditor' : 'Team Auditor',
      email: lead.email,
      status: lead.accountStatus,
      children: rest.map((a) => ({
        id: a.id,
        name: a.fullName,
        roleLabel: a.role.replace('_', ' '),
        email: a.email,
        status: a.accountStatus,
        clients: [],
      })),
      directClients: [],
    });
  }

  if ((specialistTeams?.promptEngineers?.length || 0) > 0) {
    const lead = specialistTeams.promptEngineers[0];
    middleBranches.push({
      id: `prompt-${lead.id}`,
      name: lead.fullName,
      roleLabel: 'Prompt Engineer',
      email: lead.email,
      status: lead.accountStatus,
      children: specialistTeams.promptEngineers.slice(1).map((p) => ({
        id: p.id,
        name: p.fullName,
        roleLabel: 'Prompt Engineer',
        email: p.email,
        status: p.accountStatus,
        clients: [],
      })),
      directClients: [],
    });
  }

  if ((specialistTeams?.linkers?.length || 0) > 0) {
    const lead = specialistTeams.linkers[0];
    middleBranches.push({
      id: `linker-${lead.id}`,
      name: lead.fullName,
      roleLabel: 'Linker',
      email: lead.email,
      status: lead.accountStatus,
      children: specialistTeams.linkers.slice(1).map((l) => ({
        id: l.id,
        name: l.fullName,
        roleLabel: 'Linker',
        email: l.email,
        status: l.accountStatus,
        clients: [],
      })),
      directClients: [],
    });
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 shadow-sm">
      {/* Top Bar matching reference Organogram style */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold uppercase tracking-[0.14em] text-slate-800">
            {title}
          </h2>
          <div
            className="mt-1.5 h-1 w-40 rounded-full"
            style={{
              background: 'linear-gradient(90deg, #9333ea 0%, #22c55e 52%, #2563eb 100%)',
            }}
          />
          {subtitle && <p className="mt-2 text-xs text-slate-500">{subtitle}</p>}
        </div>

        <button
          type="button"
          onClick={loadOrg}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FiRefreshCw size={12} /> Refresh
        </button>
      </div>

      {/* Personal Reporting Summary */}
      {myContext && (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-purple-200/80 bg-white p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-purple-700">
              Line Manager
            </span>
            {myContext.lineManager ? (
              <div className="mt-1">
                <p className="text-sm font-bold text-slate-900">{myContext.lineManager.fullName}</p>
                <p className="text-xs text-slate-500">{myContext.lineManager.email}</p>
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-500">Executive Leadership</p>
            )}
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-white p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
              Leadership
            </span>
            <div className="mt-1 space-y-1">
              {executiveNodes.slice(0, 3).map((leader) => (
                <div key={leader.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{leader.fullName}</span>
                  <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-bold capitalize text-purple-700">
                    {leader.role}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-blue-200/80 bg-white p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-blue-700">
              {myContext.myClients?.length > 0
                ? `My Client Map (${myContext.myClients.length})`
                : myContext.directReports?.length > 0
                  ? `Direct Reports (${myContext.directReports.length})`
                  : 'My Client Map'}
            </span>
            {myContext.myClients?.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {myContext.myClients.map((client) => (
                  <span
                    key={client.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-900"
                  >
                    {client.fullName}
                    <span className="text-[10px] text-blue-600">
                      {client.applicationsCompleted}/{client.applicationLimit}
                    </span>
                  </span>
                ))}
              </div>
            ) : myContext.directReports?.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {myContext.directReports.map((rep) => (
                  <span
                    key={rep.id}
                    className="rounded-lg border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900"
                  >
                    {rep.fullName}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-500">No clients assigned yet.</p>
            )}
          </div>
        </div>
      )}

      {/* Visual Tree Organogram */}
      <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white px-6 py-8">
        <div className="flex min-w-[640px] flex-col items-center">
          {/* TIER 1: Leadership (Purple) */}
          <div className="flex flex-wrap items-start justify-center gap-8">
            {executiveNodes.map((exec) => (
              <AvatarNode
                key={exec.id}
                name={exec.fullName}
                roleLabel={exec.role}
                email={exec.email}
                status={exec.accountStatus}
                tone="purple"
                size="lg"
                highlight={exec.fullName === myContext?.fullName}
              />
            ))}
          </div>

          {/* Purple trunk + horizontal distribution bar */}
          {middleBranches.length > 0 && (
            <div className="flex w-full flex-col items-center">
              <div className="h-7 w-1 rounded-full bg-purple-500" />
              {middleBranches.length > 1 && (
                <div className="h-1 w-[72%] max-w-3xl rounded-full bg-purple-500" />
              )}
            </div>
          )}

          {/* TIER 2: Chief Applicants & Department Leads (Green) */}
          {middleBranches.length > 0 && (
            <div className="grid w-full gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {middleBranches.map((branch) => (
                <div key={branch.id} className="flex flex-col items-center">
                  <div className="h-6 w-1 bg-purple-500" />
                  <AvatarNode
                    name={branch.name}
                    roleLabel={branch.roleLabel}
                    email={branch.email}
                    status={branch.status}
                    tone="green"
                    size="md"
                    highlight={branch.name === myContext?.fullName}
                  />

                  {/* Self-assigned clients for Chief Applicant */}
                  {branch.directClients?.length > 0 && (
                    <div className="mt-2 flex flex-wrap justify-center gap-1">
                      {branch.directClients.map((client) => (
                        <span
                          key={client.id}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800"
                        >
                          <FiBriefcase size={9} />
                          {client.fullName}
                          {client.tailoredResumeUrl && (
                            <a
                              href={client.tailoredResumeUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#1E50C3]"
                            >
                              <FiExternalLink size={9} />
                            </a>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Green branch down to Tier 3 (Applicants / Team Members — Blue) */}
                  {branch.children.length > 0 && (
                    <>
                      <div className="mt-2 h-6 w-1 bg-emerald-500" />
                      {branch.children.length > 1 && (
                        <div className="h-1 w-4/5 rounded-full bg-emerald-500" />
                      )}
                      <div className="flex flex-wrap justify-center gap-4 pt-0">
                        {branch.children.map((child) => (
                          <div key={child.id} className="flex flex-col items-center">
                            <div className="h-5 w-1 bg-emerald-500" />
                            <AvatarNode
                              name={child.name}
                              roleLabel={child.roleLabel}
                              status={child.status}
                              tone="blue"
                              size="sm"
                              highlight={child.name === myContext?.fullName}
                            />
                            {child.clients?.length > 0 && (
                              <div className="mt-1.5 flex max-w-[160px] flex-wrap justify-center gap-1">
                                {child.clients.map((c) => (
                                  <span
                                    key={c.id}
                                    className="inline-flex items-center gap-1 rounded-md border border-blue-100 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800"
                                  >
                                    {c.fullName}
                                    {c.tailoredResumeUrl && (
                                      <a
                                        href={c.tailoredResumeUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-[#1E50C3]"
                                      >
                                        <FiExternalLink size={9} />
                                      </a>
                                    )}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Unassigned Applicants node cluster if any */}
          {unassignedApplicants?.length > 0 && (
            <div className="mt-8 w-full border-t border-dashed border-slate-200 pt-5">
              <p className="mb-3 text-center text-[11px] font-bold uppercase tracking-wider text-amber-700">
                Applicants Pending Chief Applicant Assignment
              </p>
              <div className="flex flex-wrap justify-center gap-6">
                {unassignedApplicants.map((app) => (
                  <div key={app.id} className="flex flex-col items-center">
                    <AvatarNode
                      name={app.fullName}
                      roleLabel="Applicant"
                      status={app.accountStatus}
                      tone="blue"
                      size="sm"
                      highlight={app.fullName === myContext?.fullName}
                    />
                    {app.clients?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap justify-center gap-1">
                        {app.clients.map((c) => (
                          <span
                            key={c.id}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                          >
                            {c.fullName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
