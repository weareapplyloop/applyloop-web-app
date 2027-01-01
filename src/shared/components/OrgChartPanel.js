import { useEffect, useState } from 'react';
import { FiExternalLink, FiRefreshCw } from 'react-icons/fi';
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
    inner: 'bg-gradient-to-br from-purple-600 to-fuchsia-600 text-white',
    name: 'text-purple-700',
  },
  green: {
    inner: 'bg-gradient-to-br from-emerald-500 to-green-600 text-white',
    name: 'text-emerald-700',
  },
  blue: {
    inner: 'bg-gradient-to-br from-blue-600 to-sky-500 text-white',
    name: 'text-blue-700',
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
        className={`relative rounded-full border-4 border-white bg-white p-0.5 shadow-md ${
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
      <p className={`mt-2 max-w-[160px] truncate text-xs font-extrabold uppercase tracking-wide ${theme.name}`}>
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
 * Competency-Center Scoped Organogram.
 * Hierarchy:
 *   Owner
 *     ├── Chief Auditor ──► Auditors
 *     ├── Operations
 *     ├── Admin
 *     ├── Chief Applicant ──► Applicants ──► Clients
 *     └── Chief Prompt Engineer ──► Prompt Engineers
 *
 * Each role sees strictly their own competency center (and Applicants see only
 * Owner -> Line Manager -> Self -> Their Own Clients).
 */
export default function OrgChartPanel({
  title = 'ORGANOGRAM',
  subtitle = 'Competency-center reporting structure and client coverage.',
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

  const { owners = [], centers = [], competencyCenter = '', myContext } = data;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
              {title}
            </h2>
            {competencyCenter && (
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                {competencyCenter}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={loadOrg}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FiRefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Personal Reporting Summary */}
      {myContext?.lineManager && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-700">
          <span>
            <strong>Line Manager:</strong> {myContext.lineManager.fullName}
          </span>
          {myContext.myClients?.length > 0 && (
            <span>
              · <strong>Your Assigned Clients:</strong> {myContext.myClients.length}
            </span>
          )}
        </div>
      )}

      {/* Tier 1: Owner */}
      <div className="mt-6 flex flex-col items-center">
        <div className="flex flex-wrap items-start justify-center gap-8">
          {(owners.length > 0
            ? owners
            : [{ id: 'owner-node', fullName: 'ApplyLoop Owner', email: '', accountStatus: 'active' }]
          ).map((owner) => (
            <AvatarNode
              key={owner.id}
              name={owner.fullName}
              roleLabel="Owner"
              email={owner.email}
              status={owner.accountStatus}
              tone="purple"
              size="lg"
            />
          ))}
        </div>

        {/* Connector down from Owner */}
        {centers.length > 0 && (
          <div className="my-4 h-7 w-0.5 bg-slate-300" />
        )}

        {/* Tier 2: Competency Centers (Chief Audit | Operations | Admin | Chief Applicant | Chief Prompt Engineer) */}
        <div className="w-full">
          <div
            className="grid gap-6"
            style={{
              gridTemplateColumns: `repeat(${Math.min(centers.length || 1, 5)}, minmax(200px, 1fr))`,
            }}
          >
            {centers.map((center) => (
              <div
                key={center.key}
                className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <span className="mb-3 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  {center.title}
                </span>

                <AvatarNode
                  name={center.lead?.fullName || center.leadRoleLabel}
                  roleLabel={center.leadRoleLabel}
                  email={center.lead?.email}
                  status={center.lead?.accountStatus}
                  tone="green"
                  size="md"
                  highlight={Boolean(center.lead?.isSelf)}
                />

                {/* Direct clients under Chief Applicant if self-assigned */}
                {center.directClients?.length > 0 && (
                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    {center.directClients.map((client) => (
                      <span
                        key={client.id}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                      >
                        {client.fullName}
                      </span>
                    ))}
                  </div>
                )}

                {/* Tier 3: Direct reports under Competency Center Lead */}
                {center.members?.length > 0 && (
                  <>
                    <div className="my-3 h-5 w-0.5 bg-emerald-300" />
                    <div className="flex w-full flex-col items-center gap-4">
                      {center.members.map((member) => (
                        <div
                          key={member.id}
                          className="flex w-full flex-col items-center rounded-xl border border-slate-200 bg-white p-3"
                        >
                          <AvatarNode
                            name={member.fullName}
                            roleLabel={member.roleLabel}
                            email={member.email}
                            status={member.accountStatus}
                            tone="blue"
                            size="sm"
                            highlight={Boolean(member.isSelf)}
                          />

                          {/* Tier 4: Clients assigned to this Applicant */}
                          {member.clients?.length > 0 && (
                            <div className="mt-3 w-full border-t border-slate-100 pt-2.5">
                              <span className="mb-1.5 block text-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Clients ({member.clients.length})
                              </span>
                              <div className="flex flex-wrap justify-center gap-1.5">
                                {member.clients.map((client) => (
                                  <span
                                    key={client.id}
                                    className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800"
                                  >
                                    {client.fullName}
                                    {client.tailoredResumeUrl && (
                                      <a
                                        href={client.tailoredResumeUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="Open Tailored Resume"
                                        className="text-blue-600 hover:text-blue-800"
                                      >
                                        <FiExternalLink className="h-3 w-3" />
                                      </a>
                                    )}
                                  </span>
                                ))}
                              </div>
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
        </div>
      </div>
    </section>
  );
}
