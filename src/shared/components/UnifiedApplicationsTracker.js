import { useEffect, useMemo, useState } from 'react';
import {
  FiCamera,
  FiChevronLeft,
  FiChevronRight,
  FiDownload,
  FiExternalLink,
  FiFile,
  FiRefreshCw,
  FiSearch,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { inferJobType } from '../../lib/applications/inferJobType';
import { parseResumeTextToTemplate } from '../../lib/resumes/applyloopResumeTemplate';
import ApplicationProofModal from './ApplicationProofModal';

const STATUS_OPTIONS = [
  'Submitted',
  'Waiting',
  'Interview Scheduled',
  'Offer Received',
  'Rejected',
];

function getStatusLabel(status) {
  if (status === 'Interview Scheduled') return 'Interview';
  if (status === 'Offer Received') return 'Offer';
  return status || 'Submitted';
}

function getStatusSelectStyle(status) {
  if (status === 'Interview Scheduled') {
    return {
      backgroundColor: '#e8efff',
      borderColor: '#bfdbfe',
      color: '#1756cd',
    };
  }
  if (status === 'Waiting') {
    return {
      backgroundColor: '#fef3c7',
      borderColor: '#fde68a',
      color: '#b45309',
    };
  }
  if (status === 'Offer Received') {
    return {
      backgroundColor: '#dcfce7',
      borderColor: '#bbf7d0',
      color: '#15803d',
    };
  }
  if (status === 'Rejected') {
    return {
      backgroundColor: '#fee2e2',
      borderColor: '#fecaca',
      color: '#dc2626',
    };
  }
  return {
    backgroundColor: '#f1f5f9',
    borderColor: '#cbd5e1',
    color: '#334155',
  };
}

function getJobTypeBadge(jobType) {
  const val = String(jobType || '—').trim();
  if (val === 'Remote') {
    return (
      <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
        Remote
      </span>
    );
  }
  if (val === 'Hybrid') {
    return (
      <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700">
        Hybrid
      </span>
    );
  }
  if (val === 'On-site') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
        On-site
      </span>
    );
  }
  return <span className="text-xs text-slate-400">—</span>;
}

function createReference(id) {
  return `#${String(id || '')
    .replace(/-/g, '')
    .slice(0, 8)
    .toUpperCase()}`;
}

async function getAccessToken() {
  const supabase = createClient();
  if (!supabase) return '';
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || '';
}

/**
 * Unified Applications Tracker Table shared across Workshop, Applicant Dashboard,
 * and Chief Applicant Workshop — matching Client Dashboard columns 1-to-1:
 * Application ID | Date of Application | (Client) | Company Name | Job Title |
 * Job Location | Job Type | Resume | Snapshot | Status
 */
export default function UnifiedApplicationsTracker({
  records = null,
  selectedClientId = '',
  selectedClientName = '',
  showClient = true,
  search = '',
  clientFilter = '',
  readOnly = false,
  title = '',
  subtitle = '',
  onChangeRecord = null,
  onOpen = null,
  pageSize = 8,
  refreshKey = 0,
}) {
  const isSelfFetching = !Array.isArray(records);
  const [fetchedRecords, setFetchedRecords] = useState([]);
  const [loading, setLoading] = useState(isSelfFetching);
  const [localSearch, setLocalSearch] = useState('');
  const [scopeMode, setScopeMode] = useState(selectedClientId ? 'client' : 'all');
  const [page, setPage] = useState(1);
  const [proofModalAppId, setProofModalAppId] = useState('');
  const [localProofFlags, setLocalProofFlags] = useState({});
  const [localStatusOverrides, setLocalStatusOverrides] = useState({});
  const [downloadingResumeId, setDownloadingResumeId] = useState('');

  useEffect(() => {
    if (selectedClientId) {
      setScopeMode('client');
    }
  }, [selectedClientId]);

  const loadRemoteApplications = async () => {
    if (!isSelfFetching) return;
    setLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await fetch('/api/applications', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(payload.applications)) {
        setFetchedRecords(payload.applications);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSelfFetching) {
      loadRemoteApplications();
    }
  }, [isSelfFetching, refreshKey]);

  const sourceRecords = isSelfFetching ? fetchedRecords : records;

  const filtered = useMemo(() => {
    const query = String(search || localSearch || '').trim().toLowerCase();
    const effectiveClientFilter =
      clientFilter || (scopeMode === 'client' && selectedClientId ? selectedClientId : '');

    return (sourceRecords || []).filter((record) => {
      if (effectiveClientFilter && record.clientId !== effectiveClientFilter) {
        return false;
      }
      if (!query) return true;
      const jobType = record.jobType || inferJobType(record);
      const refNum = record.number || createReference(record.id);
      return [
        refNum,
        record.client,
        record.company,
        record.position,
        record.location,
        jobType,
        record.status,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [sourceRecords, search, localSearch, clientFilter, scopeMode, selectedClientId]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [search, localSearch, clientFilter, scopeMode, selectedClientId]);

  const handleStatusChange = async (record, nextStatus) => {
    if (readOnly) return;
    setLocalStatusOverrides((prev) => ({ ...prev, [record.id]: nextStatus }));
    if (typeof onChangeRecord === 'function') {
      await onChangeRecord(record.id, { status: nextStatus });
      return;
    }
    try {
      const token = await getAccessToken();
      await fetch(`/api/applications/${encodeURIComponent(record.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: nextStatus }),
      });
    } catch {
      // ignore transient error
    }
  };

  const handleOpenOrDownloadResume = async (event, record) => {
    event.stopPropagation();
    const directUrl = record.resumeFileUrl || record.driveResumeUrl || '';
    if (directUrl) {
      window.open(directUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    setDownloadingResumeId(record.id);
    try {
      const token = await getAccessToken();
      const proofRes = await fetch(
        `/api/applications/${encodeURIComponent(record.id)}/proof`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }
      );
      const proofPayload = await proofRes.json().catch(() => ({}));
      const signedUrl =
        proofPayload?.driveResumeUrl || proofPayload?.archivedResumeDocxUrl || '';
      if (signedUrl) {
        window.open(signedUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      const resumeText = String(record.tailoredResumeText || '').trim();
      if (resumeText) {
        const templateData = parseResumeTextToTemplate(resumeText, {
          fullName: record.client || '',
        });
        const fileName = `${record.client || 'Client'}_${record.company || 'Application'}_Resume`;
        const exportRes = await fetch('/api/resumes/export-docx', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ templateData, fileName }),
        });
        if (exportRes.ok) {
          const blob = await exportRes.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `${fileName.replace(/[^\w.-]+/g, '_')}.docx`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
          return;
        }
      }

      if (typeof onOpen === 'function') {
        onOpen(record);
      }
    } finally {
      setDownloadingResumeId('');
    }
  };

  const colCount = showClient ? 10 : 9;

  return (
    <div className={title ? 'mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden' : ''}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-950">{title}</h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedClientId && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setScopeMode('client')}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    scopeMode === 'client'
                      ? 'bg-[#1E50C3] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {selectedClientName ? selectedClientName : 'Selected Client'}
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('all')}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    scopeMode === 'all'
                      ? 'bg-[#1E50C3] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Clients
                </button>
              </div>
            )}

            <div className="relative">
              <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={localSearch}
                onChange={(event) => setLocalSearch(event.target.value)}
                placeholder="Search tracker…"
                style={{ minHeight: 34, height: 34, paddingLeft: 32, paddingRight: 12, fontSize: 12.5 }}
                className="w-44 rounded-xl border border-slate-200 bg-white text-slate-700"
              />
            </div>

            {isSelfFetching && (
              <button
                type="button"
                onClick={loadRemoteApplications}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <FiRefreshCw className="h-3.5 w-3.5" />
                Sync
              </button>
            )}
          </div>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="px-3.5 py-3.5 whitespace-nowrap">Application ID</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Date of Application</th>
              {showClient && (
                <th className="px-3.5 py-3.5 whitespace-nowrap">Client</th>
              )}
              <th className="px-3.5 py-3.5 whitespace-nowrap">Company Name</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Job Title</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Job Location</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Job Type</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Resume</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Snapshot</th>
              <th className="px-3.5 py-3.5 whitespace-nowrap">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
            {loading ? (
              <tr>
                <td colSpan={colCount} className="px-6 py-12 text-center text-xs text-slate-400">
                  Loading recorded applications…
                </td>
              </tr>
            ) : rows.length > 0 ? (
              rows.map((record) => {
                const refNum = record.number || createReference(record.id);
                const jobType = record.jobType || inferJobType(record);
                const currentStatus = localStatusOverrides[record.id] || record.status || 'Submitted';
                const hasProof = Boolean(
                  record.hasProofSnapshot || localProofFlags[record.id]?.hasProof
                );
                const isSyncedGoogle =
                  (localProofFlags[record.id]?.syncStatus || record.syncStatus) ===
                  'synced_google';
                const hasResume = Boolean(
                  record.resumeFileUrl ||
                    record.driveResumeUrl ||
                    record.hasArchivedResumeDocx ||
                    record.hasTailoredResume ||
                    String(record.tailoredResumeText || '').trim() ||
                    (record.resume && record.resume !== 'N/A')
                );
                const statusColors = getStatusSelectStyle(currentStatus);

                return (
                  <tr
                    key={record.id}
                    onClick={() => typeof onOpen === 'function' && onOpen(record)}
                    className={`transition-colors hover:bg-blue-50/40 ${
                      typeof onOpen === 'function' ? 'cursor-pointer' : ''
                    }`}
                  >
                    <td className="px-3.5 py-3.5 font-bold text-slate-900 whitespace-nowrap">
                      {refNum}
                    </td>
                    <td className="px-3.5 py-3.5 text-slate-600 whitespace-nowrap">
                      {record.date || '—'}
                    </td>
                    {showClient && (
                      <td className="px-3.5 py-3.5 font-medium text-slate-800 whitespace-nowrap">
                        {record.client || 'Client'}
                      </td>
                    )}
                    <td className="px-3.5 py-3.5 font-semibold text-slate-900">
                      {record.company}
                    </td>
                    <td className="px-3.5 py-3.5 text-slate-700">
                      {record.position}
                    </td>
                    <td className="px-3.5 py-3.5 text-slate-600 whitespace-nowrap">
                      {record.location || '—'}
                    </td>
                    <td className="px-3.5 py-3.5 whitespace-nowrap">
                      {getJobTypeBadge(jobType)}
                    </td>
                    <td className="px-3.5 py-3.5 whitespace-nowrap">
                      {hasResume ? (
                        <button
                          type="button"
                          disabled={downloadingResumeId === record.id}
                          onClick={(event) => handleOpenOrDownloadResume(event, record)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                          title="Open or download attached resume file"
                        >
                          {record.resumeFileUrl || record.driveResumeUrl ? (
                            <>
                              <FiFile className="h-3.5 w-3.5 shrink-0" />
                              <span>Resume</span>
                              <FiExternalLink className="h-3 w-3 shrink-0" />
                            </>
                          ) : (
                            <>
                              <FiDownload className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {downloadingResumeId === record.id ? 'Loading…' : 'Resume.docx'}
                              </span>
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3.5 py-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setProofModalAppId(record.id);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                          hasProof
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        <FiCamera className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {hasProof
                            ? isSyncedGoogle
                              ? 'Proof & Drive ✓'
                              : 'Proof ✓'
                            : '+ Snapshot'}
                        </span>
                      </button>
                    </td>
                    <td className="px-3.5 py-3.5 whitespace-nowrap">
                      <select
                        aria-label={`Status for ${record.company}`}
                        value={currentStatus}
                        disabled={readOnly}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => handleStatusChange(record, event.target.value)}
                        style={{
                          minHeight: 32,
                          height: 32,
                          minWidth: 124,
                          borderRadius: 999,
                          padding: '0 30px 0 12px',
                          fontSize: 12,
                          fontWeight: 600,
                          ...statusColors,
                        }}
                      >
                        {STATUS_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {getStatusLabel(option)}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={colCount} className="px-6 py-12 text-center text-xs text-slate-400">
                  No recorded applications yet — completed applications from the Workshop appear here and sync to all dashboards automatically.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > pageSize && (
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3 text-xs text-slate-500">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of{' '}
            {filtered.length}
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

      {proofModalAppId && (
        <ApplicationProofModal
          applicationId={proofModalAppId}
          canUpload={!readOnly}
          onClose={() => setProofModalAppId('')}
          onUpdated={(updated) => {
            setLocalProofFlags((prev) => ({
              ...prev,
              [proofModalAppId]: {
                hasProof: Boolean(updated?.hasProofSnapshot),
                syncStatus: updated?.syncStatus || 'archived_locally',
              },
            }));
            if (isSelfFetching) {
              loadRemoteApplications();
            }
          }}
        />
      )}
    </div>
  );
}
