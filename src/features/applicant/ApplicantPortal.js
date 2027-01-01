import { useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import { jobFingerprint, scopedProof } from '../../lib/uploads/submissionScope';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  FiAlertCircle,
  FiArrowLeft,
  FiArrowRight,
  FiAward,
  FiBell,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiCopy,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiHome,
  FiLink,
  FiLock,
  FiLogOut,
  FiMapPin,
  FiMessageSquare,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiSend,
  FiSettings,
  FiTarget,
  FiTrendingUp,
  FiUser,
  FiUsers,
  FiX,
  FiZap,
} from 'react-icons/fi';
import { useAuth } from '../../shared/context/AuthContext';
import { createClient } from '../../lib/supabase/client';
import {
  getRoleHome,
  ROLE_NAVIGATION,
  ROLE_PAGE_META,
  USER_ROLES,
} from '../../shared/config/roles';
import WorkspaceShell from '../../shared/components/WorkspaceShell';
import WorkspaceNotificationBell from '../../shared/components/WorkspaceNotificationBell';
import ClientDirectChatPanel from '../../shared/components/ClientDirectChatPanel';
import ClientChangeFlagsBanner from '../../shared/components/ClientChangeFlagsBanner';
import StaffEscalationsBanner from '../../shared/components/StaffEscalationsBanner';
import OrgChartPanel from '../../shared/components/OrgChartPanel';
import ApplyLoopResumePreview from '../../shared/components/ApplyLoopResumePreview';
import DeployedPromptBadge from '../../shared/components/DeployedPromptBadge';
import { RetrySubmission, SubmissionProof } from './SubmissionProof';
import WorkshopTabBar from '../../shared/components/WorkshopTabBar';
import ApplicationProofModal from '../../shared/components/ApplicationProofModal';
import ApplicationAttachmentsBar from '../../shared/components/ApplicationAttachmentsBar';
import FormattedJobDescriptionCard from '../../shared/components/FormattedJobDescriptionCard';
import UnifiedApplicationsTracker from '../../shared/components/UnifiedApplicationsTracker';
import ThreeLensScorecard from '../../shared/components/ThreeLensScorecard';
import { inferJobType } from '../../lib/applications/inferJobType';
import { computeThreeLensScores } from '../../lib/ai/threeLensResumeScorer';
import {
  buildApplicantLeague,
  computeLeaguePoints,
  getMetricToneClass,
  resolveLeagueTier,
} from '../../lib/applicants/buildApplicantLeague';
import {
  canOpenNewTab,
  canSelectClientProfile,
  DEFAULT_MAX_CONCURRENT_PROFILES,
  DEFAULT_MAX_OPEN_TABS,
  getActiveProfileIds,
} from '../../lib/workshop/workshopTabs';
import {
  WorkshopMatchAndDecompPanel,
  WorkshopNitPickyAuditPanel,
} from './WorkshopIntelligencePanels';
import styles from './ApplicantPortal.module.css';

const STATUS_OPTIONS = [
  'Interview Scheduled',
  'Offer Received',
  'Waiting',
  'Rejected',
  'Submitted',
];

const classNames = (...values) => values.filter(Boolean).join(' ');

const EMPTY_APPLICANT_PERFORMANCE = {
  dailyTarget: 0,
  completedTasks: 0,
  clientSatisfaction: 0,
  ratingCount: 0,
  completionRate: 0,
  monitoredWorkdays: 0,
  todayCompleted: 0,
  todayCompletionRate: 0,
};

async function getApplicantAccessToken() {
  const supabase = createClient();

  if (!supabase) {
    throw new Error(
      'The Supabase connection is unavailable.'
    );
  }

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (
    error ||
    !session?.access_token
  ) {
    throw new Error(
      'Your session has expired. Please sign in again.'
    );
  }

  return session.access_token;
}

const formatConversationTime = (
  value
) => {
  if (!value) {
    return '';
  }

  return new Date(
    value
  ).toLocaleString(
    'en-US',
    {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }
  );
};

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AL';

const getParts = (router) => {
  const section = router.query?.section;
  return Array.isArray(section) ? section : section ? [section] : [];
};

const getStatusClass = (status) => {
  if (status === 'Interview Scheduled') return styles.statusInterview;
  if (status === 'Waiting') return styles.statusWaiting;
  if (status === 'Rejected') return styles.statusRejected;
  return styles.statusSubmitted;
};

const getStatusLabel = (
  status
) =>
  status === 'Rejected'
    ? 'Declined'
    : status;

const normalizeAssignedClient = (
  client = {}
) => ({
  id: client.id,
  name:
    client.name ||
    client.fullName ||
    'Unnamed Client',
  role:
    client.role ||
    'Client',
  email:
    client.email || '',
  phone:
    client.phone || '',
  nationality:
    client.nationality ||
    client.country ||
    'Not provided',
  state:
    client.state || '',
  timezone:
    client.timezone || '',
  gender:
    client.gender ||
    'Not provided',
  dateOfBirth:
    client.dateOfBirth || '',
  ethnicity:
    client.ethnicity || '',
  disability:
    client.disability ||
    'Not provided',
  veteran:
    client.veteran ||
    'Not provided',
  workType:
    client.workType ||
    'Not provided',
  schedule:
    client.schedule ||
    'Not provided',
  contract:
    client.contract ||
    client.plan ||
    'Not provided',
  locations:
    Array.isArray(
      client.locations
    )
      ? client.locations
      : [],
  targetCountries:
    client.targetCountries ||
    client.country ||
    'Not provided',
  currentLocation:
    client.currentLocation ||
    'Not provided',
  targetMarkets:
    Array.isArray(client.targetMarkets)
      ? client.targetMarkets
      : [],
  targetRoles:
    Array.isArray(client.targetRoles)
      ? client.targetRoles
      : [],
  targetIndustries:
    client.targetIndustries ||
    'Not provided',
  specialization:
    client.specialization ||
    'Not provided',
  employmentType:
    client.employmentType ||
    'Not provided',
  duration:
    client.duration ||
    'Not provided',
  salaryExpectation:
    client.salaryExpectation ||
    'Not provided',
  workAuthorization:
    client.workAuthorization ||
    'Not provided',
  sponsorship:
    client.sponsorship ||
    'Not provided',
  yearsExperience:
    client.yearsExperience ||
    'Not provided',
  seniorityLevel:
    client.seniorityLevel || '',
  resumeTailoringStyle:
    client.resumeTailoringStyle || '',
  excludedCompanies:
    Array.isArray(client.excludedCompanies)
      ? client.excludedCompanies
      : [],
  priorityCompanies:
    Array.isArray(client.priorityCompanies)
      ? client.priorityCompanies
      : [],
  linkedinUrl:
    client.linkedinUrl || '',
  portfolioUrl:
    client.portfolioUrl || '',
  additionalPreferences:
    client.additionalPreferences ||
    'Not provided',
  mainFolderUrl:
    client.mainFolderUrl || '',
  resumeFolderUrl:
    client.resumeFolderUrl || '',
  trackingSheetUrl:
    client.trackingSheetUrl || '',
  tailoredResumeUrl:
    client.tailoredResumeUrl || '',
  resumeDriveLink:
    client.resumeDriveLink || '',
  lastUpdatedAt:
    client.lastUpdatedAt || null,
  jobRequests:
    Array.isArray(client.jobRequests)
      ? client.jobRequests
      : [],
  hasResume:
    Boolean(client.hasResume),
  hasOriginalResume:
    Boolean(client.hasOriginalResume),
  hasTailoredResume:
    Boolean(client.hasTailoredResume),
  tailoredResumeUpdatedAt:
    client.tailoredResumeUpdatedAt || null,
  onboardingStatus:
    client.onboardingStatus ||
    'not_started',
  progress:
    Number(
      client.progress || 0
    ),
  rejectedRoles:
    Number(
      client.rejectedRoles || 0
    ),
  selectedRoles:
    Number(
      client.selectedRoles || 0
    ),
  interviews:
    Number(
      client.interviews || 0
    ),
  feedbacks:
    Number(
      client.feedbacks || 0
    ),
  offers:
    Number(
      client.offers || 0
    ),
  applications:
    Number(
      client.applications || 0
    ),
  applicationLimit:
    Number(
      client.applicationLimit || 0
    ),
  applicantTarget:
    Number(
      client.applicantTarget || 0
    ),
  applicantPeriodCompleted:
    Number(
      client.applicantPeriodCompleted ||
        0
    ),
  applicantTargetRemaining:
    Number(
      client.applicantTargetRemaining ||
        0
    ),
  applicantTargetProgress:
    Number(
      client.applicantTargetProgress ||
        0
    ),
  clientPeriodCompleted:
    Number(
      client.clientPeriodCompleted || 0
    ),
  subscriptionStatus:
    client.subscriptionStatus || null,
  subscriptionPeriodStart:
    client.subscriptionPeriodStart ||
    null,
  subscriptionPeriodEnd:
    client.subscriptionPeriodEnd ||
    null,
  gracePeriodEndsAt:
    client.gracePeriodEndsAt || null,
  status:
    client.status || 'active',
  notes:
    client.notes ||
    'No admin notes available.',
});

function Avatar({
  name,
  large = false,
}) {
  return (
    <span
      className={
        large
          ? styles.avatarLarge
          : styles.avatar
      }
    >
      {initials(name)}
    </span>
  );
}

function NotificationButton() {
  return <WorkspaceNotificationBell />;
}

function PageHeader({
  title,
  subtitle,
  searchable = false,
  search = '',
  onSearch,
  action,
  showHeading = true,
}) {
  const hasActions =
    searchable ||
    Boolean(action);

  if (
    !showHeading &&
    !hasActions
  ) {
    return null;
  }

  return (
    <div
      className={classNames(
        styles.pageHeader,
        !showHeading &&
          styles.pageHeaderActionsOnly
      )}
    >
      {showHeading && (
        <div className={styles.pageHeading}>
          <h1>{title}</h1>
          {subtitle && (
            <p>{subtitle}</p>
          )}
        </div>
      )}

      {hasActions && (
        <div className={styles.headerActions}>
          {searchable && (
            <label className={styles.searchBox}>
              <FiSearch />

              <input
                value={search}
                onChange={(event) =>
                  onSearch?.(
                    event.target.value
                  )
                }
                placeholder="Search Applications"
              />
            </label>
          )}

          {action}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, foot, positive = false, warning = false }) {
  return (
    <div className={styles.statCard}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue}>{value}</div>
      {foot && <div className={classNames(styles.statFoot, positive && styles.statPositive, warning && styles.statWarning)}>{foot}</div>}
    </div>
  );
}

function ApplicationTable({
  records,
  onChangeRecord,
  onOpen,
  search,
  clientFilter,
  readOnly = false,
}) {
  return (
    <UnifiedApplicationsTracker
      records={records}
      search={search}
      clientFilter={clientFilter}
      showClient
      readOnly={readOnly}
      onChangeRecord={onChangeRecord}
      onOpen={onOpen}
      pageSize={8}
    />
  );
}

function LegacyApplicationTableUnused({
  records,
  onChangeRecord,
  onOpen,
  search,
  clientFilter,
  readOnly = false,
}) {
  const [page, setPage] = useState(1);
  const [proofModalAppId, setProofModalAppId] = useState('');
  const [localProofFlags, setLocalProofFlags] = useState({});
  const pageSize = 8;
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record) => {
      const matchesQuery = !query || [record.client, record.company, record.position, record.location, record.status, record.linkSource]
        .some((value) => String(value).toLowerCase().includes(query));
      const matchesClient = !clientFilter || record.clientId === clientFilter;
      return matchesQuery && matchesClient;
    });
  }, [clientFilter, records, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [search, clientFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const visiblePages = useMemo(() => {
    if (totalPages <= 6) return Array.from({ length: totalPages }, (_, index) => index + 1);
    if (safePage <= 3) return [1, 2, 3, 'ellipsis', totalPages];
    if (safePage >= totalPages - 2) return [1, 'ellipsis', totalPages - 2, totalPages - 1, totalPages];
    return [1, 'ellipsis', safePage, 'ellipsis-2', totalPages];
  }, [safePage, totalPages]);

  return (
    <>
      <div className={styles.tableWrap}>
        <table className={styles.applicationTable}>
          <colgroup>
            <col style={{ width: '12%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '16%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '14%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Client</th>
              <th>Company</th>
              <th>Position</th>
              <th>Location</th>
              <th>Date</th>
              <th>Status</th>
              <th>Link Source</th>
              <th>Proof &amp; Resume</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((record) => {
              const hasProof = Boolean(record.hasProofSnapshot || localProofFlags[record.id]?.hasProof);
              const isSyncedGoogle = (localProofFlags[record.id]?.syncStatus || record.syncStatus) === 'synced_google';
              return (
              <tr key={record.id} onClick={() => onOpen(record)}>
                <td>{record.client}</td>
                <td>{record.company}</td>
                <td>{record.position}</td>
                <td>{record.location}</td>
                <td>{record.date}</td>
                <td>
                  <select
                    aria-label={`Status for ${record.company}`}
                    value={record.status}
                    disabled={readOnly}
                    className={classNames(styles.statusSelect, getStatusClass(record.status))}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => onChangeRecord(record.id, { status: event.target.value })}
                  >
                    {STATUS_OPTIONS.map(
                      (option) => (
                        <option
                          key={option}
                          value={option}
                        >
                          {getStatusLabel(
                            option
                          )}
                        </option>
                      )
                    )}
                  </select>
                </td>
                <td>
                  <div className={styles.sourceCell}>
                    <span title="Automatically recorded from the original link provider">
                      {record.linkSource || 'Not recorded'}
                    </span>
                    <button type="button" className={styles.rowLinkButton} aria-label={`Open ${record.company} application`} onClick={(event) => { event.stopPropagation(); onOpen(record); }}>
                      <FiExternalLink />
                    </button>
                  </div>
                </td>
                <td>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setProofModalAppId(record.id);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '5px 10px',
                      borderRadius: 999,
                      border: `1px solid ${hasProof ? '#a7f3d0' : '#fcd34d'}`,
                      background: hasProof ? '#ecfdf5' : '#fffbeb',
                      color: hasProof ? '#047857' : '#b45309',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {(localProofFlags[record.id]?.syncStatus || record.syncStatus) === 'sync_error' ? 'Retry archive' : hasProof ? (isSyncedGoogle ? 'Proof & Drive ✓' : 'Proof ✓') : '+ Snapshot'}
                  </button>
                </td>
              </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={8} style={{ height: 120, textAlign: 'center', color: '#8b919a' }}>No client application records match this view.</td></tr>
            )}
          </tbody>
        </table>
      </div>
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
          }}
        />
      )}
      <div className={styles.pagination}>
        <button type="button" disabled={safePage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><FiChevronLeft /></button>
        {visiblePages.map((item) => typeof item === 'number'
          ? <button type="button" key={item} className={item === safePage ? styles.paginationActive : ''} onClick={() => setPage(item)}>{item}</button>
          : <span key={item}>…</span>)}
        <button type="button" disabled={safePage === totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}><FiChevronRight /></button>
      </div>
    </>
  );
}

function Dashboard({
  applications,
  applicationTotal,
  clients,
  performance =
    EMPTY_APPLICANT_PERFORMANCE,
  onChangeRecord,
  onOpenApplication,
  readOnly = false,
}) {
  const [
    search,
    setSearch,
  ] = useState('');

  const [
    clientFilter,
    setClientFilter,
  ] = useState('');

  const dailyTarget =
    Number(
      performance.dailyTarget || 0
    );

  const todayCompleted =
    Number(
      performance.todayCompleted || 0
    );

  const todayCompletionRate =
    Number(
      performance.todayCompletionRate ||
        0
    );

  const remainingToday =
    Math.max(
      0,
      dailyTarget -
        todayCompleted
    );

  const pendingLinkRequests =
    clients.flatMap(
      (client) =>
        (
          client.jobRequests ||
          []
        ).filter(
          (request) =>
            [
              'new',
              'in_review',
            ].includes(
              request.status
            )
        )
    );

  const pendingLinks =
    pendingLinkRequests.length;

  const pendingClientLinks =
    pendingLinkRequests.filter(
      (request) =>
        String(
          request.source || ''
        ).toLowerCase() ===
        'client'
    ).length;

  const pendingLinkerLinks =
    pendingLinkRequests.filter(
      (request) =>
        String(
          request.source || ''
        ).toLowerCase() ===
        'linker'
    ).length;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Welcome back! Here’s your overview for today."
        searchable
        search={search}
        onSearch={setSearch}
        showHeading={false}
        showNotification={false}
      />

      <StaffEscalationsBanner compact allowCreate={false} allowResolve={false} />
      <ClientChangeFlagsBanner compact />

      <div
        className={
          styles.statsGrid
        }
      >
        <StatCard
          label="Total Clients"
          value={
            clients.length
          }
        />

        <StatCard
          label="Active Clients"
          value={
            clients.filter(
              (client) =>
                client.status ===
                'active'
            ).length
          }
        />

        <StatCard
          label="Completed Applications"
          value={
            applicationTotal
          }
        />

        <StatCard
          label="Client Feedback"
          value={
            clients.reduce(
              (
                total,
                client
              ) =>
                total +
                Number(
                  client.feedbacks ||
                    0
                ),
              0
            )
          }
        />
      </div>

      <section className="mb-7 mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Daily Application Pipeline
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              Track today&apos;s Application workload against your daily target.
            </p>
          </div>

          <div className="text-left sm:text-right">
            <strong className="block text-2xl font-bold text-slate-950">
              {todayCompletionRate.toFixed(
                1
              )}
              %
            </strong>

            <span className="text-xs text-slate-500">
              today&apos;s target completion
            </span>
          </div>
        </div>

        <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-[#1E50C3] transition-all"
            style={{
              width:
                `${Math.min(
                  100,
                  todayCompletionRate
                )}%`,
            }}
          />
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Daily Target
            </span>

            <strong className="mt-2 block text-2xl font-bold text-slate-950">
              {dailyTarget > 0
                ? dailyTarget
                : '—'}
            </strong>

            <small className="mt-1 block text-xs text-slate-400">
              Applications expected today
            </small>
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-blue-600">
              Completed Today
            </span>

            <strong className="mt-2 block text-2xl font-bold text-blue-800">
              {todayCompleted}
            </strong>

            <small className="mt-1 block text-xs text-blue-500">
              Applications recorded today
            </small>
          </div>

          <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Remaining Today
            </span>

            <strong className="mt-2 block text-2xl font-bold text-amber-800">
              {dailyTarget > 0
                ? remainingToday
                : '—'}
            </strong>

            <small className="mt-1 block text-xs text-amber-600">
              Applications still needed
            </small>
          </div>

          <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Pending Links
            </span>

            <strong className="mt-2 block text-2xl font-bold text-emerald-800">
              {pendingLinks}
            </strong>

            <small className="mt-1 block text-xs font-medium text-emerald-600">
              {pendingClientLinks}{' '}
              Client link{pendingClientLinks === 1 ? '' : 's'} prioritized
            </small>
          </div>
        </div>
      </section>

      <div
        className={
          styles.sectionTitleRow
        }
      >
        <h2
          className={
            styles.sectionTitle
          }
        >
          All Assigned Clients
        </h2>

        <select
          className={
            styles.selectPlain
          }
          value={
            clientFilter
          }
          onChange={
            (event) =>
              setClientFilter(
                event.target.value
              )
          }
        >
          <option value="">
            Select Client
          </option>

          {clients.map(
            (client) => (
              <option
                key={
                  client.id
                }
                value={
                  client.id
                }
              >
                {client.name}
              </option>
            )
          )}
        </select>
      </div>

      <ApplicationTable
        records={
          applications
        }
        search={search}
        clientFilter={
          clientFilter
        }
        onChangeRecord={
          onChangeRecord
        }
        onOpen={
          onOpenApplication
        }
        readOnly={
          readOnly
        }
      />
    </>
  );
}

function JobLinksPage({
  clients,
  workshopHref,
  onOpenApplication,
}) {
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [sourceFilter, setSourceFilter] = useState('');

  const jobLinks = useMemo(
    () =>
      clients.flatMap((client) =>
        (client.jobRequests || []).map(
          (request) => ({
            ...request,
            clientId: client.id,
            clientName: client.name,
          })
        )
      ),
    [clients]
  );

  const filteredJobLinks = jobLinks.filter((request) => {
    const normalizedSearch = search.trim().toLowerCase();
    const matchesSearch =
      !normalizedSearch ||
      [
        request.clientName,
        request.jobCompany,
        request.jobPosition,
        request.jobLocation,
        request.jobLink,
        request.comment,
      ].some((value) =>
        String(value || '')
          .toLowerCase()
          .includes(normalizedSearch)
      );
    const matchesClient =
      !clientFilter ||
      request.clientId === clientFilter;
    const matchesSource =
      !sourceFilter ||
      request.source === sourceFilter;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active'
        ? ['new', 'in_review'].includes(request.status)
        : statusFilter === 'completed'
          ? ['converted', 'dismissed'].includes(request.status)
          : request.status === statusFilter);

    return (
      matchesSearch &&
      matchesClient &&
      matchesSource &&
      matchesStatus
    );
  });

  const getProvider = (request) => {
    if (request.linkProvider) {
      return request.linkProvider;
    }

    try {
      return new URL(request.jobLink).hostname.replace(/^www\./, '');
    } catch {
      return 'Job link';
    }
  };

  const getWorkshopLink =
    (request) => {
      const base =
        typeof workshopHref ===
        'string'
          ? {
              pathname:
                workshopHref,
              query: {},
            }
          : {
              pathname:
                workshopHref
                  ?.pathname ||
                '/applicant/workshop',
              query:
                workshopHref
                  ?.query || {},
            };

      return {
        pathname:
          base.pathname,
        query: {
          ...base.query,
          clientId:
            request.clientId,
          jobRequestId:
            request.id,
        },
      };
    };

  const newLinkerLinks =
    jobLinks.filter(
      (request) =>
        request.source ===
          'Linker' &&
        request.status === 'new'
    ).length;

  return (
    <>
      <PageHeader
        title="Job Links"
        subtitle="Review opportunities sent by Clients and Linkers, then start the application workflow."
        searchable
        search={search}
        onSearch={setSearch}
        showHeading={false}
        showNotification={false}
        action={
          <Link
            href={workshopHref}
            className={styles.primaryButton}
          >
            <FiBriefcase />
            Start New Application
          </Link>
        }
      />

      {newLinkerLinks > 0 && (
        <section className="mb-5 flex flex-col gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-blue-900/40 dark:bg-blue-900/20">
          <div className="flex items-start gap-3">
            <FiBell className="mt-0.5 shrink-0 text-[#1E50C3]" />

            <div>
              <strong className="text-sm text-gray-900 dark:text-white">
                {newLinkerLinks} new job link{newLinkerLinks === 1 ? '' : 's'} from your Linker
              </strong>

              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Review the opportunit{newLinkerLinks === 1 ? 'y' : 'ies'} and start an application when ready.
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#1E50C3] shadow-sm dark:bg-gray-900">
            New
          </span>
        </section>
      )}

      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Job link status">
            {[
              ['active', 'Active'],
              ['withdrawn', 'Withdrawn'],
              ['completed', 'Completed'],
              ['all', 'All'],
            ].map(([status, label]) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={classNames(
                  'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                  statusFilter === status
                    ? 'bg-[#1E50C3] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
              aria-label="Filter job links by client"
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="">All clients</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>

            <select
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value)}
              aria-label="Filter job links by source"
              className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="">All sources</option>
              <option value="Client">Client</option>
              <option value="Linker">Linker</option>
            </select>
          </div>
        </div>

        <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
          {filteredJobLinks.length} job link{filteredJobLinks.length === 1 ? '' : 's'} shown
        </p>

        {filteredJobLinks.length > 0 ? (
          <div className="mt-4 space-y-3">
            {filteredJobLinks.map((request) => (
              <article
                key={request.id}
                className="rounded-xl border border-gray-100 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-900"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                        {request.source || 'Client'}
                      </span>
                      <span className="rounded-full bg-gray-200 px-2.5 py-1 text-[11px] font-semibold capitalize text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                        {request.status === 'new'
                          ? 'New'
                          : request.status === 'in_review'
                            ? 'In Review'
                            : request.status === 'converted'
                              ? 'Application Recorded'
                              : request.status === 'dismissed'
                                ? 'Closed'
                                : request.status === 'withdrawn'
                                  ? 'Withdrawn'
                                  : String(
                                      request.status ||
                                        'new'
                                    ).replace(
                                      /_/g,
                                      ' '
                                    )}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {request.clientName}
                      </span>
                    </div>

                    <h2 className="mt-3 text-base font-bold text-gray-900 dark:text-white">
                      {request.jobPosition || 'Position not provided'}
                    </h2>
                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                      {request.jobCompany || getProvider(request)}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                      {request.jobLocation && <span>{request.jobLocation}</span>}
                      {request.jobType && <span>{request.jobType}</span>}
                      {request.salaryRange && <span>{request.salaryRange}</span>}
                      <span>{getProvider(request)}</span>
                    </div>

                    {request.comment && (
                      <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
                        {request.comment}
                      </p>
                    )}

                    <p className="mt-3 break-all text-xs text-gray-500 dark:text-gray-400">
                      {request.jobLink}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {['new', 'in_review'].includes(request.status) && (
                      <Link
                        href={getWorkshopLink(request)}
                        className="rounded-xl bg-[#1E50C3] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1A45A7]"
                      >
                        Start Application
                      </Link>
                    )}

                    {request.status === 'converted' &&
                      request.convertedApplicationId && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenApplication?.({
                              id:
                                request.convertedApplicationId,
                              clientId:
                                request.clientId,
                            })
                          }
                          className="rounded-xl bg-[#1E50C3] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1A45A7]"
                        >
                          Open Application
                        </button>
                      )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-gray-200 px-4 py-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
            No job links match these filters.
          </p>
        )}
      </section>
    </>
  );
}

function ClientCard({ client, onOpen }) {
  const subscriptionPaused =
    client.subscriptionStatus ===
      'paused' ||
    client.status === 'paused';

  const targetProgress =
    Math.min(
      100,
      Math.max(
        0,
        Number(
          client.applicantTargetProgress ||
            0
        )
      )
    );

  return (
    <article className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-slate-950">
            {client.name}
          </h3>

          <p className="mt-0.5 truncate text-xs text-slate-500">
            {client.contract}
          </p>
        </div>

        <span
          className={classNames(
            'shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold',
            subscriptionPaused
              ? 'bg-rose-50 text-rose-700'
              : 'bg-emerald-50 text-emerald-700'
          )}
        >
          {subscriptionPaused
            ? 'Subscription Paused'
            : 'Active'}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2 border-t border-slate-100 pt-3 sm:grid-cols-4">
        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Allowance
          </span>

          <strong className="mt-0.5 block text-sm text-slate-900">
            {client.applicationLimit}
          </strong>
        </div>

        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Progress
          </span>

          <strong className="mt-0.5 block text-sm text-slate-900">
            {client.applicantPeriodCompleted}
            {' / '}
            {client.applicantTarget}
          </strong>
        </div>

        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Remaining
          </span>

          <strong className="mt-0.5 block text-sm text-slate-900">
            {client.applicantTargetRemaining}
          </strong>
        </div>

        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Countries
          </span>

          <strong className="mt-0.5 block truncate text-sm text-slate-900">
            {client.targetCountries}
          </strong>
        </div>
      </div>

      <div className="mt-3">
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-[#1E50C3]"
            style={{
              width:
                `${targetProgress}%`,
            }}
          />
        </div>

        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {client.applicantTargetRemaining}
            {' '}
            remaining
          </span>

          <span>
            {targetProgress}%
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <span className="text-[11px] text-slate-500">
          {client.subscriptionPeriodEnd
            ? (
              <>
                Period ends{' '}
                {new Date(
                  `${client.subscriptionPeriodEnd}T12:00:00`
                ).toLocaleDateString(
                  'en-US',
                  {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  }
                )}
              </>
            )
            : 'No period end date'}
        </span>

        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E50C3] hover:text-[#173f9d]"
          onClick={() =>
            onOpen(client)
          }
        >
          View Details
          <FiArrowRight />
        </button>
      </div>
    </article>
  );
}


function ClientsPage({
  clients,
  onOpenClient,
}) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('all');
  const visible = useMemo(() => clients.filter((client) => {
    const query = search.trim().toLowerCase();
    const match = !query || `${client.name} ${client.role}`.toLowerCase().includes(query);
    const tabMatch =
      tab === 'all' ||
      (
        tab === 'inactive'
          ? [
              'paused',
              'completed',
            ].includes(
              client.status
            )
          : client.status === tab
      );
    return match && tabMatch;
  }), [clients, search, tab]);

  return (
    <>
      <PageHeader
        title="Assigned Clients"
        subtitle="Welcome back! Here’s your overview for today."
        showHeading={false}
        showNotification={false}
      />
      <div className={styles.statsGrid}>
        <StatCard
          label="Total Clients"
          value={clients.length}
        />

        <StatCard
          label="My Period Target"
          value={
            clients.reduce(
              (total, client) =>
                total +
                Number(
                  client.applicantTarget ||
                    0
                ),
              0
            )
          }
        />

        <StatCard
          label="Completed This Period"
          value={
            clients.reduce(
              (total, client) =>
                total +
                Number(
                  client.applicantPeriodCompleted ||
                    0
                ),
              0
            )
          }
        />

        <StatCard
          label="Remaining Target"
          value={
            clients.reduce(
              (total, client) =>
                total +
                Number(
                  client.applicantTargetRemaining ||
                    0
                ),
              0
            )
          }
        />
      </div>
      <label className={styles.toolbarSearch}>
        <FiSearch />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Clients" />
      </label>
      <div className={styles.tabs}>
        <button type="button" className={classNames(styles.tab, tab === 'all' && styles.tabActive)} onClick={() => setTab('all')}>All Clients ({clients.length})</button>
        <button type="button" className={classNames(styles.tab, tab === 'active' && styles.tabActive)} onClick={() => setTab('active')}>Active Clients ({clients.filter((client) => client.status === 'active').length})</button>
        <button
          type="button"
          className={classNames(
            styles.tab,
            tab === 'inactive' &&
              styles.tabActive
          )}
          onClick={() =>
            setTab('inactive')
          }
        >
          Inactive Clients ({
            clients.filter(
              (client) =>
                [
                  'paused',
                  'completed',
                ].includes(
                  client.status
                )
            ).length
          })
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(
          (client) => (
            <ClientCard
              key={client.id}
              client={client}
              onOpen={
                onOpenClient
              }
            />
          )
        )}
      </div>
    </>
  );
}

function ReadonlyField({ label, value, copy = false }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = String(value || '').trim();
    if (!text || text === 'Not provided') return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className={styles.field}>
      <label>{label}</label>
      <div className={copy ? styles.fieldWithIcon : undefined}>
        <input readOnly value={value || ''} />
        {copy && (
          <button
            type="button"
            className={`${styles.copyIconButton} absolute`}
            onClick={handleCopy}
            title={copied ? 'Copied' : `Copy ${label}`}
            aria-label={copied ? `${label} copied` : `Copy ${label}`}
            style={{
              color: copied ? '#16a34a' : undefined,
            }}
          >
            {copied ? <FiCheckCircle /> : <FiCopy />}
          </button>
        )}
      </div>
    </div>
  );
}

function ClientDetail({
  client,
  onBack,
  onRefresh,
  isRefreshing = false,
  showInternalNotes = false,
}) {
  const updatedLabel = client.lastUpdatedAt
    ? new Date(client.lastUpdatedAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const hasArtifacts = Boolean(
    client.mainFolderUrl ||
      client.resumeFolderUrl ||
      client.trackingSheetUrl ||
      client.tailoredResumeUrl ||
      client.resumeDriveLink
  );

  return (
    <>
      <div className={styles.detailHeader}>
        <div className={styles.detailTitleGroup}>
          <button type="button" className={styles.backButton} onClick={onBack}><FiArrowLeft /></button>
          <div>
            <h1 className={styles.detailTitle}>{client.name}</h1>
            <p className={styles.detailSubtitle}>
              {client.role}
              {updatedLabel ? ` · Synced from client profile (${updatedLabel})` : ''}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className={styles.secondaryButton}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 10,
                fontSize: 13,
              }}
              title="Fetch latest client profile, preferences, and resume"
            >
              <FiRefreshCw />
              {isRefreshing ? 'Syncing…' : 'Refresh Client Info'}
            </button>
          )}
        </div>
      </div>
      <ClientChangeFlagsBanner clientId={client.id} compact />
      <div
        className={classNames(
          styles.statsGrid,
          styles.statsGridFive
        )}
      >
        <StatCard
          label="My Period Target"
          value={`${client.applicantPeriodCompleted}/${client.applicantTarget}`}
        />

        <StatCard
          label="Client Period Usage"
          value={`${client.clientPeriodCompleted}/${client.applicationLimit}`}
        />

        <StatCard
          label="Upcoming Interviews"
          value={client.interviews}
        />

        <StatCard
          label="Remaining Target"
          value={
            client.applicantTargetRemaining
          }
        />

        <StatCard
          label="Feedbacks"
          value={client.feedbacks}
        />
      </div>
      <section className={styles.readiness}>
        <div className={styles.readinessHead}>
          <h3>Client Dashboard Readiness</h3>

          <span className={styles.setupTag}>
            {client.hasResume &&
            client.onboardingStatus === 'submitted'
              ? 'Ready'
              : 'Setup Required'}
          </span>
        </div>

        <div className={styles.readinessGrid}>
          <div
            className={classNames(
              styles.readinessItem,
              !client.hasResume &&
                styles.readinessDanger
            )}
          >
            <div className={styles.readinessTitle}>
              {client.hasResume ? (
                <FiCheckCircle color="#1f56c6" />
              ) : (
                <FiAlertCircle color="#e12b49" />
              )}
              Resume
            </div>

            <p>
              {client.hasTailoredResume
                ? 'Original + ApplyLoop Tailored Master Resume ready'
                : client.hasResume
                  ? 'Original resume available (master template pending)'
                  : 'No resume is currently available'}
            </p>
          </div>

          <div
            className={classNames(
              styles.readinessItem,
              client.onboardingStatus !==
                'submitted' &&
                styles.readinessDanger
            )}
          >
            <div className={styles.readinessTitle}>
              {client.onboardingStatus ===
              'submitted' ? (
                <FiCheckCircle color="#1f56c6" />
              ) : (
                <FiAlertCircle color="#e12b49" />
              )}
              Job Search Preferences
            </div>

            <p>
              {client.onboardingStatus ===
              'submitted'
                ? 'Client onboarding preferences submitted'
                : 'Client onboarding preferences are incomplete'}
            </p>
          </div>
        </div>
        <DeployedPromptBadge
          clientId={client.id}
          clientName={client.name}
          compact
        />
      </section>
      <section className={styles.formSection}>
        <h3>Personal Information</h3>
        <div className={styles.formGrid}>
          <ReadonlyField label="Full Name" value={client.name} copy />
          <ReadonlyField label="Gender" value={client.gender} />
          <ReadonlyField label="Email Address" value={client.email} copy />
          <ReadonlyField label="Phone Number" value={client.phone || 'Not provided'} copy />
          <ReadonlyField label="Nationality" value={client.nationality} />
          <ReadonlyField label="State/Province" value={client.state || 'Not provided'} />
          <ReadonlyField label="Disability" value={client.disability} />
          <ReadonlyField label="Veteran" value={client.veteran} />
          {client.dateOfBirth && (
            <ReadonlyField label="Date of Birth" value={client.dateOfBirth} copy />
          )}
          {client.ethnicity && (
            <ReadonlyField label="Ethnicity / Race" value={client.ethnicity} />
          )}
          {client.timezone && (
            <ReadonlyField label="Time Zone" value={client.timezone} />
          )}
        </div>
      </section>
      <section className={styles.formSection}>
        <h3>Job Search Preferences</h3>
        <div className={styles.formGrid}>
          <ReadonlyField
            label="Current Location"
            value={client.currentLocation}
            copy
          />
          <ReadonlyField
            label="Target Markets"
            value={
              client.targetMarkets.length > 0
                ? client.targetMarkets.join(', ')
                : 'Not provided'
            }
          />
          <ReadonlyField
            label="Target Industries"
            value={client.targetIndustries}
          />
          <ReadonlyField
            label="Specialization"
            value={client.specialization}
          />
          <ReadonlyField
            label="Salary Expectation"
            value={client.salaryExpectation}
          />
          <ReadonlyField
            label="Work Arrangement"
            value={client.workType}
          />
          <ReadonlyField
            label="Employment Type"
            value={client.employmentType}
          />
          <ReadonlyField
            label="Work Schedule Preference"
            value={client.schedule}
          />
          <ReadonlyField
            label="Preferred Duration"
            value={client.duration}
          />
          {client.seniorityLevel && (
            <ReadonlyField
              label="Seniority Level"
              value={client.seniorityLevel}
            />
          )}
          {client.resumeTailoringStyle && (
            <ReadonlyField
              label="Resume Tailoring Preference"
              value={client.resumeTailoringStyle}
            />
          )}

          <div className={styles.field}>
            <label>Location Preferences</label>

            <div className={styles.locationPills}>
              {client.locations.length > 0 ? (
                client.locations.map(
                  (location) => (
                    <span key={location}>
                      {location}
                    </span>
                  )
                )
              ) : (
                <span>Not provided</span>
              )}
            </div>
          </div>

          <div className={styles.field} style={{ gridColumn: '1 / -1' }}>
            <label>Target Roles ({client.targetRoles.length})</label>
            <div className={styles.locationPills}>
              {client.targetRoles.length > 0 ? (
                client.targetRoles.map((role) => (
                  <span key={role}>{role}</span>
                ))
              ) : (
                <span>Not provided</span>
              )}
            </div>
          </div>

          {client.priorityCompanies.length > 0 && (
            <div className={styles.field}>
              <label>Priority Companies</label>
              <div className={styles.locationPills}>
                {client.priorityCompanies.map((company) => (
                  <span key={company}>{company}</span>
                ))}
              </div>
            </div>
          )}

          {client.excludedCompanies.length > 0 && (
            <div className={styles.field}>
              <label>Excluded Companies</label>
              <div className={styles.locationPills}>
                {client.excludedCompanies.map((company) => (
                  <span key={company}>{company}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {hasArtifacts && (
        <section className={styles.formSection}>
          <h3>Client Workspace Artifacts</h3>
          <div className={styles.formGrid}>
            {client.tailoredResumeUrl && (
              <div className={styles.field}>
                <label>Tailored Master Resume (Link)</label>
                <a
                  href={client.tailoredResumeUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #bfdbfe',
                    background: '#eff6ff',
                    color: '#1e50c3',
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: 'none',
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <FiExternalLink /> Open Tailored Resume Link
                </a>
              </div>
            )}
            {client.mainFolderUrl && (
              <div className={styles.field}>
                <label>Main Client Folder</label>
                <a
                  href={client.mainFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#1e50c3',
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: 'none',
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <FiExternalLink /> Open Main Client Folder
                </a>
              </div>
            )}
            {client.resumeFolderUrl && (
              <div className={styles.field}>
                <label>Resume Folder</label>
                <a
                  href={client.resumeFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#1e50c3',
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: 'none',
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <FiExternalLink /> Open Resume Folder
                </a>
              </div>
            )}
            {client.trackingSheetUrl && (
              <div className={styles.field}>
                <label>Application Tracking Sheet</label>
                <a
                  href={client.trackingSheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#1e50c3',
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: 'none',
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <FiExternalLink /> Open Tracking Sheet
                </a>
              </div>
            )}
          </div>
        </section>
      )}

      <section className={styles.formSection}>
        <h3>Authorization and Experience</h3>

        <div className={styles.formGrid}>
          <ReadonlyField
            label="Work Authorization"
            value={client.workAuthorization}
          />
          <ReadonlyField
            label="Sponsorship Required"
            value={client.sponsorship}
          />
          <ReadonlyField
            label="Relevant Experience"
            value={client.yearsExperience}
          />
          <ReadonlyField
            label="Resume on File"
            value={
              client.hasResume
                ? 'Yes'
                : 'No'
            }
          />
          <ReadonlyField
            label="LinkedIn"
            value={
              client.linkedinUrl ||
              'Not provided'
            }
            copy
          />
          <ReadonlyField
            label="Portfolio"
            value={
              client.portfolioUrl ||
              'Not provided'
            }
            copy
          />
          <ReadonlyField
            label="Additional Preferences"
            value={client.additionalPreferences}
          />
        </div>
      </section>
      {showInternalNotes && (
        <section
          className={styles.noteBlock}
        >
          <div
            className={
              styles.noteTitle
            }
          >
            <FiFileText />
            Internal Notes
          </div>
          <p>{client.notes}</p>
        </section>
      )}
    </>
  );
}

function PdfDocument({ name }) {
  return (
    <div className={styles.pdfDocument}>
      <div className={styles.pdfSheet}><span className={styles.pdfBadge}>PDF</span></div>
      <p>{name}</p>
    </div>
  );
}

function ApplicationDetail({ application, onBack }) {
  return (
    <div className={styles.applicationDetail}>
      <div className={styles.detailHeader}>
        <div className={styles.applicationIntro}>
          <h1>Job Application ({application.company})</h1>
          <p>Track your applications, monitor progress, and stay in control of your job search.</p>
        </div>
      </div>
      <button
        type="button"
        className={styles.textButton}
        style={{ marginBottom: 16, fontSize: 13.5, fontWeight: 600, color: '#334155' }}
        onClick={onBack}
      >
        <FiArrowLeft /> Back to client
      </button>
      <dl className={styles.applicationMeta}>
        <dt><FiRefreshCw /> Status</dt><dd><span className={classNames(styles.statusBadge, getStatusClass(application.status))}>{getStatusLabel(application.status)}</span></dd>
        <dt><FiBriefcase /> Role</dt><dd>{application.role}</dd>
        <dt><FiMapPin /> Location</dt><dd>{application.location || 'Not provided'}</dd>
        <dt><FiCalendar /> Date</dt><dd>{application.date}</dd>
        <dt><FiClock /> Application Time</dt><dd>{application.applicationTime}</dd>
        <dt><FiLink /> Job Link</dt>
        <dd>
          {application.jobLink && /^https?:\/\//i.test(application.jobLink) ? (
            <a
              href={application.jobLink}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#1f56c6', textDecoration: 'underline', wordBreak: 'break-all' }}
            >
              {application.jobLink}
            </a>
          ) : (
            <span>{application.jobLink || 'Not provided'}</span>
          )}
        </dd>
      </dl>
      <ApplicationAttachmentsBar
        application={application}
        canUploadProof
      />

      {Number.isFinite(Number(application.atsScore)) && application.atsScore !== null && (
        <div style={{ marginBottom: 18 }}>
          <ThreeLensScorecard
            atsScore={application.atsScore}
            recruiterScore={application.recruiterScore}
            hiringManagerScore={application.hiringManagerScore}
            scoringSource={application.scoringSource || 'deterministic'}
          />
        </div>
      )}

      <FormattedJobDescriptionCard
        jobDetails={application.jobDetails || []}
        title="Job Description"
      />

      {(application.qualities || []).length > 0 && (
        <section className={styles.copySection}>
          <h3>Qualities and Characteristics</h3>
          <ul>
            {application.qualities.map((item, index) => (
              <li key={`${index}-${item}`}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {(application.otherDetails || []).length > 0 && (
        <section className={styles.copySection}>
          <h3>Other Details</h3>
          <ul>
            {application.otherDetails.map((item, index) => (
              <li key={`${index}-${item}`}>{item}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ScoreCard({ label, value, note, state, icon: Icon }) {
  return (
    <div className={classNames(styles.scoreCard, state === 'green' && styles.scoreGreen, state === 'red' && styles.scoreRed)}>
      <div>
        <div className={styles.scoreLabel}>{label}</div>
        <div className={styles.scoreValue}>{value}%</div>
        <div className={styles.scoreNote}>{note}</div>
      </div>
      <Icon className={styles.scoreIcon} />
    </div>
  );
}

function ApplicantWorkshopWorkspace(props) {
  const [maxProfiles, setMaxProfiles] = useState(DEFAULT_MAX_CONCURRENT_PROFILES);
  const [maxTabs, setMaxTabs] = useState(DEFAULT_MAX_OPEN_TABS);
  const [tabs, setTabs] = useState([
    {
      id: 'ws-tab-1',
      initialClientId: '',
      clientId: '',
      clientName: '',
      company: '',
      position: '',
      isBusy: false,
      statusLabel: '',
    },
  ]);
  const [activeTabId, setActiveTabId] = useState('ws-tab-1');
  const [tabNotice, setTabNotice] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getApplicantAccessToken();
        const res = await fetch('/api/workshop/config', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const cfg = await res.json().catch(() => null);
        if (active && res.ok && cfg) {
          if (cfg.maxConcurrentProfiles) setMaxProfiles(cfg.maxConcurrentProfiles);
          if (cfg.maxOpenTabs) setMaxTabs(cfg.maxOpenTabs);
        }
      } catch {
        // use defaults
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const activeProfileIds = useMemo(() => getActiveProfileIds(tabs), [tabs]);

  const handleTabMetaChange = (tabId, meta) => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        if (
          t.clientId === meta.clientId &&
          t.clientName === meta.clientName &&
          t.company === meta.company &&
          t.position === meta.position &&
          t.isBusy === meta.isBusy &&
          t.statusLabel === meta.statusLabel
        ) {
          return t;
        }
        return { ...t, ...meta };
      })
    );
  };

  const handleNewSameProfileTab = (clientId, clientName = '') => {
    const check = canOpenNewTab({
      tabs,
      sameProfileClientId: clientId,
      maxProfiles,
      maxTabs,
    });
    if (!check.allowed) {
      setTabNotice(check.reason);
      return;
    }
    const nextId = `ws-tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setTabNotice('');
    setTabs((prev) => [
      ...prev,
      {
        id: nextId,
        initialClientId: clientId,
        clientId,
        clientName,
        company: '',
        position: '',
        isBusy: false,
        statusLabel: 'New',
      },
    ]);
    setActiveTabId(nextId);
  };

  const handleNewProfileTab = () => {
    const check = canOpenNewTab({
      tabs,
      sameProfileClientId: '',
      maxProfiles,
      maxTabs,
    });
    if (!check.allowed) {
      setTabNotice(check.reason);
      return;
    }
    const nextId = `ws-tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setTabNotice(
      activeProfileIds.length >= maxProfiles
        ? `You already have ${maxProfiles}/${maxProfiles} distinct profiles open. Pick one of your already-open profiles or close an existing profile tab.`
        : ''
    );
    setTabs((prev) => [
      ...prev,
      {
        id: nextId,
        initialClientId: '',
        clientId: '',
        clientName: '',
        company: '',
        position: '',
        isBusy: false,
        statusLabel: '',
      },
    ]);
    setActiveTabId(nextId);
  };

  const handleCloseTab = (tabId) => {
    setTabNotice('');
    setTabs((prev) => {
      if (prev.length <= 1) return prev;
      const idx = prev.findIndex((t) => t.id === tabId);
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        const fallback = next[Math.max(0, idx - 1)] || next[0];
        if (fallback) setActiveTabId(fallback.id);
      }
      return next;
    });
  };

  return (
    <div>
      <WorkshopTabBar
        tabs={tabs}
        activeTabId={activeTabId}
        maxProfiles={maxProfiles}
        maxTabs={maxTabs}
        tabNotice={tabNotice}
        onSelectTab={(id) => setActiveTabId(id)}
        onCloseTab={handleCloseTab}
        onNewSameProfileTab={handleNewSameProfileTab}
        onNewProfileTab={handleNewProfileTab}
        onDismissNotice={() => setTabNotice('')}
      />
      {tabs.map((tab, idx) => (
        <div
          key={tab.id}
          style={{ display: tab.id === activeTabId ? 'block' : 'none' }}
        >
          <WorkshopPage
            {...props}
            initialClientId={tab.initialClientId}
            isPrimaryTab={idx === 0}
            activeProfileIds={activeProfileIds}
            maxProfiles={maxProfiles}
            canSelectClient={(candidateClientId) => {
              const res = canSelectClientProfile({
                tabs,
                tabId: tab.id,
                candidateClientId,
                maxProfiles,
              });
              if (!res.allowed) setTabNotice(res.reason);
              else setTabNotice('');
              return res;
            }}
            onTabMetaChange={(meta) => handleTabMetaChange(tab.id, meta)}
            onOpenNewSameProfileTab={handleNewSameProfileTab}
          />
        </div>
      ))}

      <UnifiedApplicationsTracker
        records={props.applications || []}
        selectedClientId={tabs.find((t) => t.id === activeTabId)?.clientId || ''}
        selectedClientName={tabs.find((t) => t.id === activeTabId)?.clientName || ''}
        showClient
        readOnly={Boolean(props.isPreview)}
        title="Workshop Applications Tracker"
        subtitle="Recorded applications from the Workshop automatically feed the Client, Applicant, and Chief Applicant dashboards."
        onChangeRecord={props.onChangeRecord}
        onOpen={props.onOpenApplication}
        pageSize={8}
      />
    </div>
  );
}

function WorkshopPage({
  clients,
  onRecordApplication,
  onUpdateJobRequest,
  isPreview = false,
  isRecordingApplication = false,
  initialClientId = '',
  isPrimaryTab = true,
  canSelectClient = null,
  activeProfileIds = [],
  maxProfiles = DEFAULT_MAX_CONCURRENT_PROFILES,
  onTabMetaChange = null,
  onOpenNewSameProfileTab = null,
}) {
  const router = useRouter();

  const [selectedClientId, setSelectedClientId] =
    useState(initialClientId || '');
  const [companyName, setCompanyName] =
    useState('');
  const [position, setPosition] =
    useState('');
  const [jobLocation, setJobLocation] =
    useState('');
  const [jobType, setJobType] =
    useState('');
  const [jobUrl, setJobUrl] =
    useState('');
  const [jobDescription, setJobDescription] =
    useState('');

  const [resumeStatus, setResumeStatus] =
    useState('');
  const [isOpeningResume, setIsOpeningResume] =
    useState(false);

  const [
    tailoredResume,
    setTailoredResume,
  ] = useState('');

  const [
    tailoredResumePreviewUrl,
    setTailoredResumePreviewUrl,
  ] = useState('');

  const [
    tailoredResumeFingerprint,
    setTailoredResumeFingerprint,
  ] = useState('');

  const [
    resumeGenerationError,
    setResumeGenerationError,
  ] = useState('');

  const [
    resumeAnalysisError,
    setResumeAnalysisError,
  ] = useState('');

  const [
    atsAuditError,
    setAtsAuditError,
  ] = useState('');

  const [
    resumePreviewOpen,
    setResumePreviewOpen,
  ] = useState(false);

  const [
    resumeReviewPromptOpen,
    setResumeReviewPromptOpen,
  ] = useState(false);

  const [
    resumeReviewed,
    setResumeReviewed,
  ] = useState(false);

  const [attachment, setAttachment] = useState(null);
  const [retries, setRetries] = useState([]);

  const [
    activeJobRequestId,
    setActiveJobRequestId,
  ] = useState('');

  const [
    workflowStatus,
    setWorkflowStatus,
  ] = useState('');

  const [
    applicationDrafts,
    setApplicationDrafts,
  ] = useState([]);

  const [
    activeDraftId,
    setActiveDraftId,
  ] = useState('');

  const [
    isLoadingDrafts,
    setIsLoadingDrafts,
  ] = useState(false);

  const [
    isRunningFitAnalysis,
    setIsRunningFitAnalysis,
  ] = useState(false);

  const [
    draftError,
    setDraftError,
  ] = useState('');

  const [workshopAnalysis, setWorkshopAnalysis] = useState(null);
  const [isAnalyzingWorkshop, setIsAnalyzingWorkshop] = useState(false);
  const [workshopAnalysisError, setWorkshopAnalysisError] = useState('');
  const [workshopAccessToken, setWorkshopAccessToken] = useState('');
  const [resumePreviewTab, setResumePreviewTab] = useState('template');

  const jobLinkHandoffRef =
    useRef('');

  const activeDraftIdRef =
    useRef('');

  useEffect(() => {
    activeDraftIdRef.current =
      activeDraftId;
  }, [
    activeDraftId,
  ]);

  const activeClients =
    useMemo(
      () =>
        clients.filter(
          (client) =>
            client.status ===
            'active'
        ),
      [
        clients,
      ]
    );

  const selectedClient =
    activeClients.find(
      (client) =>
        client.id === selectedClientId
    );

  const selectedClientJobRequests =
    selectedClient?.jobRequests || [];

  const activeJobRequests =
    selectedClientJobRequests.filter(
      (request) =>
        [
          'new',
          'in_review',
        ].includes(
          request.status
        )
    );

  const clearJobLinkHandoffFromUrl =
    async () => {
      const routeClientId =
        Array.isArray(
          router.query.clientId
        )
          ? router.query
              .clientId[0]
          : router.query
              .clientId;

      const routeJobRequestId =
        Array.isArray(
          router.query
            .jobRequestId
        )
          ? router.query
              .jobRequestId[0]
          : router.query
              .jobRequestId;

      if (
        !routeClientId &&
        !routeJobRequestId
      ) {
        return;
      }

      /*
       * Suppress the old handoff while
       * Next removes it from the URL.
       */
      if (
        routeClientId &&
        routeJobRequestId
      ) {
        jobLinkHandoffRef.current =
          `${routeClientId}:${routeJobRequestId}`;
      }

      await router.replace(
        '/applicant/workshop',
        undefined,
        {
          shallow: true,
        }
      );

      /*
       * Future genuine Job-Link
       * navigation should be allowed.
       */
      jobLinkHandoffRef.current =
        '';
    };

  useEffect(() => {
    if (
      !isPrimaryTab ||
      !router.isReady ||
      isPreview
    ) {
      return;
    }

    const requestedClientId =
      Array.isArray(
        router.query.clientId
      )
        ? router.query.clientId[0]
        : router.query.clientId;

    const requestedJobRequestId =
      Array.isArray(
        router.query.jobRequestId
      )
        ? router.query
            .jobRequestId[0]
        : router.query
            .jobRequestId;

    if (
      !requestedClientId ||
      !requestedJobRequestId
    ) {
      return;
    }

    const handoffKey =
      `${requestedClientId}:${requestedJobRequestId}`;

    if (
      jobLinkHandoffRef.current ===
      handoffKey
    ) {
      return;
    }

    const handoffClient =
      activeClients.find(
        (client) =>
          client.id ===
          requestedClientId
      );

    if (!handoffClient) {
      return;
    }

    const handoffRequest =
      (
        handoffClient.jobRequests ||
        []
      ).find(
        (request) =>
          request.id ===
          requestedJobRequestId
      );

    if (
      !handoffRequest ||
      ![
        'new',
        'in_review',
      ].includes(
        handoffRequest.status
      )
    ) {
      return;
    }

    jobLinkHandoffRef.current =
      handoffKey;

    setSelectedClientId(
      handoffClient.id
    );

    setCompanyName(
      handoffRequest.jobCompany ||
        ''
    );

    setPosition(
      handoffRequest.jobPosition ||
        ''
    );

    setJobLocation(
      handoffRequest.jobLocation ||
        ''
    );

    setJobUrl(
      handoffRequest.jobLink ||
        ''
    );

    setJobDescription('');
    setActiveJobRequestId(
      handoffRequest.id
    );

    setWorkflowStatus('');
    setResumeStatus('');
    setTailoredResume('');
    setTailoredResumePreviewUrl('');
    setTailoredResumeFingerprint('');
    setResumeGenerationError('');
    setResumeAnalysisError('');
    setAtsAuditError('');
    setResumePreviewOpen(false);
    setResumeReviewPromptOpen(false);
    setResumeReviewed(false);
    setActiveDraftId('');
    setDraftError('');

    if (
      handoffRequest.status ===
        'new' &&
      onUpdateJobRequest
    ) {
      Promise.resolve(
        onUpdateJobRequest(
          handoffRequest.id,
          'in_review'
        )
      ).catch((error) => {
        setResumeStatus(
          error?.message ||
            'The job link was loaded, but its status could not be updated.'
        );
      });
    }
  }, [
    activeClients,
    isPreview,
    isPrimaryTab,
    onUpdateJobRequest,
    router.isReady,
    router.query.clientId,
    router.query.jobRequestId,
  ]);

  const isQuotaReached =
    Boolean(
      selectedClient &&
        Number(
          selectedClient.applications ||
            0
        ) >=
          Number(
            selectedClient.applicationLimit ||
              0
          )
    );

  const resumeFingerprint = jobFingerprint(
    selectedClientId, companyName, position, jobLocation, jobUrl, jobDescription
  );
  const { key: proofKey, proof } = scopedProof(attachment, resumeFingerprint, activeDraftId, activeJobRequestId);
  useEffect(() => {
    setAttachment(current => current?.key === proofKey ? current : null);
  }, [proofKey]);

  const tailoredResumeIsCurrent =
    Boolean(
      tailoredResume &&
      tailoredResumeFingerprint ===
        resumeFingerprint
    );

  const validJobUrl =
    /^https?:\/\/\S+/i.test(
      jobUrl.trim()
    );

  const coreJobDetailsComplete =
    Boolean(
      selectedClient &&
      companyName.trim() &&
      position.trim() &&
      jobLocation.trim() &&
      validJobUrl &&
      jobDescription.trim()
    );

  const hasCurrentApplicationWork =
    Boolean(
      selectedClient &&
      (
        companyName.trim() ||
        position.trim() ||
        jobLocation.trim() ||
        jobUrl.trim() ||
        jobDescription.trim() ||
        tailoredResume.trim()
      )
    );

  const targetRoles =
    selectedClient?.targetRoles?.length
      ? selectedClient.targetRoles.join(
          ', '
        )
      : 'Not provided';

  const targetMarkets =
    selectedClient?.targetMarkets?.length
      ? selectedClient.targetMarkets.join(
          ', '
        )
      : 'Not provided';

  const preferredLocations =
    selectedClient?.locations?.length
      ? selectedClient.locations.join(
          ', '
        )
      : 'Not provided';

  const activeDraft =
    applicationDrafts.find(
      (draft) =>
        draft.id ===
        activeDraftId
    ) || null;

  const formDraftFingerprint =
    JSON.stringify([
      selectedClientId,
      companyName.trim(),
      position.trim(),
      jobLocation.trim(),
      jobUrl.trim(),
      jobDescription.trim(),
    ]);

  const activeDraftFingerprint =
    activeDraft
      ? JSON.stringify([
          activeDraft.clientId,
          String(
            activeDraft.company ||
              ''
          ).trim(),
          String(
            activeDraft.position ||
              ''
          ).trim(),
          String(
            activeDraft.location ||
              ''
          ).trim(),
          String(
            activeDraft.jobUrl ||
              ''
          ).trim(),
          String(
            activeDraft.jobDescription ||
              ''
          ).trim(),
        ])
      : '';

  const activeDraftIsCurrent =
    Boolean(
      activeDraft &&
      formDraftFingerprint ===
        activeDraftFingerprint
    );

  const fitAnalysisIsCurrent =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.fitStatus ===
        'completed'
    );

  const activeResumeGenerating =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.resumeStatus ===
        'generating'
    );

  const resumeTextMatchesDraft =
    Boolean(
      activeDraftIsCurrent &&
      String(
        tailoredResume || ''
      ) ===
        String(
          activeDraft
            ?.tailoredResumeText ||
            ''
        )
    );

  const resumeAnalysis =
    activeDraftIsCurrent &&
    activeDraft?.resumeAnalysis &&
    typeof activeDraft.resumeAnalysis ===
      'object'
      ? activeDraft.resumeAnalysis
      : {};

  const resumeAnalysisStatus =
    resumeAnalysis?.status ||
    'not_started';

  const resumeAnalysisRunning =
    resumeAnalysisStatus ===
    'analyzing';

  const resumeAnalysisCompleted =
    Boolean(
      resumeAnalysisStatus ===
        'completed' &&
      resumeTextMatchesDraft
    );

  const resumeAnalysisNeedsRefresh =
    Boolean(
      resumeAnalysisStatus ===
        'completed' &&
      !resumeTextMatchesDraft
    );

  const canRunResumeAnalysis =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.resumeStatus ===
        'completed' &&
      tailoredResumeIsCurrent &&
      !resumeAnalysisRunning &&
      !isPreview
    );

  const atsAudit =
    activeDraftIsCurrent &&
    activeDraft?.atsAudit &&
    typeof activeDraft.atsAudit ===
      'object'
      ? activeDraft.atsAudit
      : {};

  const atsAuditHistory =
    Array.isArray(
      atsAudit?.history
    )
      ? atsAudit.history
      : [];

  const previousAtsScore =
    atsAuditHistory.length > 1
      ? Number(
          atsAuditHistory[
            atsAuditHistory.length -
              2
          ]?.score
        )
      : null;

  const atsAuditRunning =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.auditStatus ===
        'auditing'
    );

  const atsAuditCompleted =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.auditStatus ===
        'completed' &&
      atsAudit?.status ===
        'completed' &&
      resumeAnalysisCompleted &&
      resumeTextMatchesDraft
    );

  const atsAuditNeedsRefresh =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.auditStatus ===
        'completed' &&
      !resumeAnalysisCompleted
    );

  const canRunAtsAudit =
    Boolean(
      activeDraftIsCurrent &&
      activeDraft?.resumeStatus ===
        'completed' &&
      resumeAnalysisCompleted &&
      tailoredResumeIsCurrent &&
      !atsAuditRunning &&
      !isPreview
    );

  /*
   * Final Review is deliberately the
   * last quality-control step.
   *
   * Generate Resume
   * -> Resume Analysis
   * -> ATS Audit
   * -> Final Review
   * -> Mark as Applied
   */
  const finalReviewReady =
    Boolean(
      resumeAnalysisCompleted &&
      atsAuditCompleted &&
      tailoredResumeIsCurrent
    );

  const canMarkApplied =
    Boolean(
      coreJobDetailsComplete &&
      finalReviewReady &&
      Boolean(proof.image) &&
      !proof.reading &&
      !proof.invalid &&
      resumeReviewed &&
      !isRecordingApplication &&
      !isQuotaReached &&
      !isPreview
    );

  const canGenerateTailoredResume =
    Boolean(
      selectedClient?.hasResume &&
      coreJobDetailsComplete &&
      fitAnalysisIsCurrent &&
      !activeResumeGenerating &&
      !isPreview
    );

  const fitScore =
    fitAnalysisIsCurrent
      ? Number(
          activeDraft
            ?.applicabilityScore ||
            0
        )
      : 0;

  const fitDirective =
    fitAnalysisIsCurrent
      ? activeDraft
          ?.applicabilityDirective ||
        'Review'
      : '';

  const fitSummary =
    fitAnalysisIsCurrent
      ? activeDraft
          ?.fitAnalysis
          ?.summary ||
        ''
      : '';

  const preferenceAlignment =
    fitAnalysisIsCurrent
      ? activeDraft
          ?.preferenceAlignment ||
        []
      : [];

  const fitStrengths =
    fitAnalysisIsCurrent
      ? activeDraft
          ?.fitAnalysis
          ?.strengths ||
        []
      : [];

  const fitConcerns =
    fitAnalysisIsCurrent
      ? activeDraft
          ?.fitAnalysis
          ?.concerns ||
        []
      : [];

  const preferenceCounts =
    preferenceAlignment.reduce(
      (counts, item) => {
        if (
          item.status === 'match'
        ) {
          counts.match += 1;
        } else if (
          item.status ===
          'conflict'
        ) {
          counts.conflict += 1;
        } else {
          counts.unknown += 1;
        }

        return counts;
      },
      {
        match: 0,
        conflict: 0,
        unknown: 0,
      }
    );

  const fitTone =
    fitScore >= 70
      ? {
          wrap:
            'border-emerald-200 bg-emerald-50',
          text:
            'text-emerald-700',
        }
      : fitScore >= 45
        ? {
            wrap:
              'border-amber-200 bg-amber-50',
            text:
              'text-amber-700',
          }
        : {
            wrap:
              'border-red-200 bg-red-50',
            text:
              'text-red-600',
          };

  const directiveTone =
    fitDirective === 'Proceed'
      ? 'bg-emerald-100 text-emerald-700'
      : fitDirective === 'Decline'
        ? 'bg-red-100 text-red-700'
        : 'bg-amber-100 text-amber-700';

  const mergeDraft =
    (nextDraft) => {
      if (!nextDraft?.id) {
        return;
      }

      setApplicationDrafts(
        (current) => {
          const exists =
            current.some(
              (draft) =>
                draft.id ===
                nextDraft.id
            );

          if (!exists) {
            return [
              nextDraft,
              ...current,
            ];
          }

          return current.map(
            (draft) =>
              draft.id ===
                nextDraft.id
                ? nextDraft
                : draft
          );
        }
      );
    };


  const fetchLatestApplicationDraft =
    async (draftId) => {
      const accessToken =
        await getApplicantAccessToken();

      const response =
        await fetch(
          `/api/applicant/application-drafts/${encodeURIComponent(
            draftId
          )}`,
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
          }
        );

      const result =
        await response
          .json()
          .catch(
            () => ({})
          );

      if (!response.ok) {
        throw new Error(
          result.error ||
            'The application could not be refreshed.'
        );
      }

      if (!result.draft) {
        throw new Error(
          'The refreshed application was not returned.'
        );
      }

      return result.draft;
    };

  useEffect(() => {
    if (isPreview) {
      return undefined;
    }

    let cancelled =
      false;

    const loadDrafts =
      async () => {
        setIsLoadingDrafts(
          true
        );

        setDraftError('');

        try {
          const accessToken =
            await getApplicantAccessToken();

          const response =
            await fetch(
              '/api/applicant/application-drafts',
              {
                headers: {
                  Authorization:
                    `Bearer ${accessToken}`,
                },
              }
            );

          const result =
            await response
              .json()
              .catch(
                () => ({})
              );

          if (!response.ok) {
            throw new Error(
              result.error ||
                'Applications in progress could not be loaded.'
            );
          }

          if (!cancelled) {
            setApplicationDrafts(
              result.drafts ||
                []
            );
          }
        } catch (error) {
          if (!cancelled) {
            setDraftError(
              error?.message ||
                'Applications in progress could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setIsLoadingDrafts(
              false
            );
          }
        }
      };

    loadDrafts();

    return () => {
      cancelled = true;
    };
  }, [
    isPreview,
  ]);

  const hasRunningDraftWork =
    applicationDrafts.some(
      (draft) =>
        draft.fitStatus ===
          'analyzing' ||
        draft.resumeStatus ===
          'generating' ||
        draft.resumeAnalysis
          ?.status ===
          'analyzing' ||
        draft.auditStatus ===
          'auditing'
    );

  useEffect(() => {
    if (
      isPreview ||
      !hasRunningDraftWork
    ) {
      return undefined;
    }

    let cancelled =
      false;

    const refreshDrafts =
      async () => {
        try {
          const accessToken =
            await getApplicantAccessToken();

          const response =
            await fetch(
              '/api/applicant/application-drafts',
              {
                headers: {
                  Authorization:
                    `Bearer ${accessToken}`,
                },
              }
            );

          const result =
            await response
              .json()
              .catch(
                () => ({})
              );

          if (
            !response.ok ||
            cancelled
          ) {
            return;
          }

          const refreshedDrafts =
            result.drafts || [];

          setApplicationDrafts(
            refreshedDrafts
          );

          /*
           * Keep the active Draft object
           * synchronized with completed
           * background work.
           */
          const refreshedActive =
            refreshedDrafts.find(
              (draft) =>
                draft.id ===
                activeDraftIdRef
                  .current
            );

          if (
            refreshedActive &&
            refreshedActive.resumeStatus ===
              'failed'
          ) {
            setResumeGenerationError(
              refreshedActive
                .lastError ||
                'The tailored resume could not be generated.'
            );
          }

          if (
            refreshedActive
              ?.resumeAnalysis
              ?.status ===
              'failed'
          ) {
            setResumeAnalysisError(
              refreshedActive
                .resumeAnalysis
                ?.error ||
                refreshedActive
                  .lastError ||
                'Resume Analysis could not be completed.'
            );
          }

          if (
            refreshedActive
              ?.auditStatus ===
              'failed'
          ) {
            setAtsAuditError(
              refreshedActive
                ?.atsAudit
                ?.error ||
                refreshedActive
                  ?.lastError ||
                'ATS Readiness Audit could not be completed.'
            );
          }
        } catch (error) {
          console.warn(
            'Unable to refresh Applications in Progress:',
            error
          );
        }
      };

    const intervalId =
      window.setInterval(
        refreshDrafts,
        5000
      );

    return () => {
      cancelled = true;

      window.clearInterval(
        intervalId
      );
    };
  }, [
    hasRunningDraftWork,
    isPreview,
  ]);

  const getDraftStage =
    (draft) => {
      if (
        draft.auditStatus ===
        'auditing'
      ) {
        return 'Auditing resume';
      }

      if (
        draft.resumeStatus ===
        'generating'
      ) {
        return 'Generating resume';
      }

      if (
        draft.resumeAnalysis
          ?.status ===
          'analyzing'
      ) {
        return 'Analyzing resume';
      }

      if (
        draft.fitStatus ===
        'analyzing'
      ) {
        return 'Checking fit';
      }

      if (
        draft.auditStatus ===
        'failed'
      ) {
        return 'Audit failed';
      }

      if (
        draft.resumeAnalysis
          ?.status ===
          'failed'
      ) {
        return 'Resume Analysis failed';
      }

      if (
        draft.resumeStatus ===
        'failed'
      ) {
        return 'Resume failed';
      }

      if (
        draft.fitStatus ===
        'failed'
      ) {
        return 'Fit check failed';
      }

      if (
        draft.auditStatus ===
        'completed'
      ) {
        return 'ATS audit complete';
      }

      if (
        draft.resumeAnalysis
          ?.status ===
          'completed'
      ) {
        return 'Resume analyzed';
      }

      if (
        draft.resumeStatus ===
        'completed'
      ) {
        return 'Resume ready';
      }

      if (
        draft.fitStatus ===
        'completed'
      ) {
        return 'Fit checked';
      }

      return 'In progress';
    };

  const openApplicationDraft =
    async (selectedDraft) => {
      let draft =
        selectedDraft;

      const isSwitchingDraft =
        draft.id !==
        activeDraftId;

      /*
       * Save the application we are
       * actually leaving.
       */
      if (
        isSwitchingDraft &&
        hasCurrentApplicationWork &&
        selectedClient
      ) {
        try {
          await saveApplicationDraft();
        } catch (error) {
          setDraftError(
            error?.message ||
              'Your current application could not be saved. It has not been closed.'
          );

          return;
        }
      }

      /*
       * The card in React may be older
       * than the database, especially
       * after background AI work.
       *
       * Always open the authoritative
       * Supabase version.
       */
      try {
        draft =
          await fetchLatestApplicationDraft(
            selectedDraft.id
          );

        mergeDraft(
          draft
        );
      } catch (error) {
        setDraftError(
          error?.message ||
            'The latest version of this application could not be loaded.'
        );

        return;
      }

      const draftClient =
        activeClients.find(
          (client) =>
            client.id ===
            draft.clientId
        );

      if (!draftClient) {
        setDraftError(
          'This application belongs to a Client who is no longer available in your workspace.'
        );
        return;
      }

      setActiveDraftId(
        draft.id
      );

      setSelectedClientId(
        draft.clientId
      );

      setCompanyName(
        draft.company || ''
      );

      setPosition(
        draft.position || ''
      );

      setJobLocation(
        draft.location || ''
      );

      setJobUrl(
        draft.jobUrl || ''
      );

      setJobDescription(
        draft.jobDescription ||
          ''
      );

      setActiveJobRequestId(
        draft.jobRequestId ||
          ''
      );

      setTailoredResume(
        draft.tailoredResumeText ||
          ''
      );

      setTailoredResumePreviewUrl(
        ''
      );

      const draftResumeFingerprint =
        JSON.stringify([
          draft.clientId,
          String(
            draft.company || ''
          ).trim(),
          String(
            draft.position || ''
          ).trim(),
          String(
            draft.location || ''
          ).trim(),
          String(
            draft.jobUrl || ''
          ).trim(),
          String(
            draft.jobDescription ||
              ''
          ).trim(),
        ]);

      setTailoredResumeFingerprint(
        draft.tailoredResumeText
          ? draftResumeFingerprint
          : ''
      );

      setResumeReviewed(
        Boolean(
          draft.resumeReviewedAt
        )
      );

      setResumePreviewOpen(
        false
      );

      setResumeReviewPromptOpen(
        false
      );

      setResumeGenerationError(
        draft.resumeStatus ===
          'failed'
          ? (
              draft.lastError ||
              'The tailored resume could not be generated.'
            )
          : ''
      );

      setResumeAnalysisError(
        draft.resumeAnalysis
          ?.status ===
          'failed'
          ? (
              draft.resumeAnalysis
                ?.error ||
              draft.lastError ||
              'Resume Analysis could not be completed.'
            )
          : ''
      );

      setAtsAuditError(
        draft.auditStatus ===
          'failed'
          ? (
              draft.atsAudit
                ?.error ||
              draft.lastError ||
              'ATS Readiness Audit could not be completed.'
            )
          : ''
      );

      setDraftError('');

      setWorkflowStatus(
        'Application loaded.'
      );

      /*
       * The Draft is now the source of
       * truth. The old Job-Link URL must
       * stop re-hydrating a different
       * opportunity over this form.
       */
      await clearJobLinkHandoffFromUrl();
    };

  const discardCurrentApplication =
    async () => {
      if (!activeDraftId) {
        return;
      }

      const currentDraft =
        applicationDrafts.find(
          (draft) =>
            draft.id ===
            activeDraftId
        );

      if (!currentDraft) {
        return;
      }

      const hasJobLink =
        Boolean(
          currentDraft.jobRequestId
        );

      const confirmed =
        window.confirm(
          hasJobLink
            ? 'Discard this application? The Job Link will return to Job Links so it can be started again.'
            : 'Discard this application? This draft will be removed from Applications in Progress.'
        );

      if (!confirmed) {
        return;
      }

      try {
        setDraftError('');

        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applicant/application-drafts/${encodeURIComponent(
              activeDraftId
            )}`,
            {
              method:
                'PATCH',

              headers: {
                Authorization:
                  `Bearer ${accessToken}`,

                'Content-Type':
                  'application/json',
              },

              body:
                JSON.stringify({
                  cancel:
                    true,
                }),
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The application could not be discarded.'
          );
        }

        setApplicationDrafts(
          (current) =>
            current.filter(
              (draft) =>
                draft.id !==
                activeDraftId
            )
        );

        await clearJobLinkHandoffFromUrl();

        setActiveDraftId('');
        setSelectedClientId('');
        setCompanyName('');
        setPosition('');
        setJobLocation('');
        setJobUrl('');
        setJobDescription('');
        setActiveJobRequestId('');
        setTailoredResume('');
        setTailoredResumePreviewUrl('');
        setTailoredResumeFingerprint('');
        setResumeGenerationError('');
        setResumeAnalysisError('');
        setAtsAuditError('');
        setResumeStatus('');
        setResumePreviewOpen(false);
        setResumeReviewPromptOpen(false);
        setResumeReviewed(false);
        setDraftError('');

        setWorkflowStatus(
          hasJobLink
            ? 'Application discarded. The Job Link is available again in Job Links.'
            : 'Application discarded.'
        );

        jobLinkHandoffRef.current =
          '';
      } catch (error) {
        setDraftError(
          error?.message ||
            'The application could not be discarded.'
        );
      }
    };


  const startNewApplication =
    async () => {
      if (
        hasCurrentApplicationWork &&
        selectedClient
      ) {
        try {
          await saveApplicationDraft();
        } catch (error) {
          setDraftError(
            error?.message ||
              'Your current application could not be saved. A new application was not opened.'
          );

          return;
        }
      }

      await clearJobLinkHandoffFromUrl();

      setActiveDraftId('');
      setSelectedClientId('');
      setCompanyName('');
      setPosition('');
      setJobLocation('');
      setJobUrl('');
      setJobDescription('');
      setActiveJobRequestId('');
      setTailoredResume('');
      setTailoredResumePreviewUrl('');
      setTailoredResumeFingerprint('');
      setResumeGenerationError('');
      setResumeAnalysisError('');
      setAtsAuditError('');
      setResumeStatus('');
      setResumePreviewOpen(false);
      setResumeReviewPromptOpen(false);
      setResumeReviewed(false);
      setWorkflowStatus('');
      setDraftError('');

      jobLinkHandoffRef.current =
        '';
    };

  const saveApplicationDraft =
    async (overrides = {}) => {
      if (!selectedClient) {
        throw new Error(
          'Choose a Client first.'
        );
      }

      const accessToken =
        await getApplicantAccessToken();

      const isExisting =
        Boolean(
          activeDraftId
        );

      const nextResumeText =
        Object.prototype
          .hasOwnProperty.call(
            overrides,
            'tailoredResumeText'
          )
          ? overrides
              .tailoredResumeText
          : tailoredResume;

      const nextResumeReviewed =
        Object.prototype
          .hasOwnProperty.call(
            overrides,
            'resumeReviewed'
          )
          ? overrides
              .resumeReviewed
          : resumeReviewed;

      const payload = {
        clientId:
          selectedClient.id,

        jobRequestId:
          activeJobRequestId ||
          null,

        company:
          companyName.trim(),

        position:
          position.trim(),

        location:
          jobLocation.trim(),

        jobUrl:
          jobUrl.trim(),

        jobDescription:
          jobDescription.trim(),
      };

      /*
       * Generated resume content is part
       * of the Draft, not temporary page
       * state.
       */
      if (
        isExisting &&
        activeDraft?.resumeStatus ===
          'completed' &&
        String(
          nextResumeText || ''
        ).trim()
      ) {
        payload.tailoredResumeText =
          String(
            nextResumeText
          );

        payload.resumeReviewed =
          Boolean(
            nextResumeReviewed
          );
      }

      const endpoint =
        isExisting
          ? `/api/applicant/application-drafts/${encodeURIComponent(
              activeDraftId
            )}`
          : '/api/applicant/application-drafts';

      const response =
        await fetch(
          endpoint,
          {
            method:
              isExisting
                ? 'PATCH'
                : 'POST',

            headers: {
              Authorization:
                `Bearer ${accessToken}`,

              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify(
                payload
              ),
          }
        );

      const result =
        await response
          .json()
          .catch(
            () => ({})
          );

      if (!response.ok) {
        throw new Error(
          result.error ||
            'The application could not be saved.'
        );
      }

      if (!result.draft) {
        throw new Error(
          'The saved application was not returned.'
        );
      }

      setActiveDraftId(
        result.draft.id
      );

      /*
       * React state updates asynchronously.
       * Keep the ref synchronized now so
       * an in-flight AI response cannot
       * mistake this Draft for another one.
       */
      activeDraftIdRef.current =
        result.draft.id;

      mergeDraft(
        result.draft
      );

      return result.draft;
    };

  const runFitAnalysis =
    async () => {
      if (
        !coreJobDetailsComplete
      ) {
        setDraftError(
          'Complete the company, position, location, job URL and Job Description before checking fit.'
        );
        return;
      }

      if (
        isRunningFitAnalysis ||
        isPreview
      ) {
        return;
      }

      setIsRunningFitAnalysis(
        true
      );

      setDraftError('');

      try {
        const savedDraft =
          await saveApplicationDraft();

        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applicant/application-drafts/${encodeURIComponent(
              savedDraft.id
            )}/fit-analysis`,
            {
              method: 'POST',

              headers: {
                Authorization:
                  `Bearer ${accessToken}`,

                'Content-Type':
                  'application/json',
              },
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The opportunity could not be checked right now.'
          );
        }

        if (result.draft) {
          mergeDraft(
            result.draft
          );

          setActiveDraftId(
            result.draft.id
          );
        }

        setWorkflowStatus(
          'Job fit checked.'
        );
      } catch (error) {
        setDraftError(
          error?.message ||
            'The opportunity could not be checked right now.'
        );
      } finally {
        setIsRunningFitAnalysis(
          false
        );
      }
    };

  const handleClientChange =
    async (event) => {
      const nextClientId =
        event.target.value;

      if (nextClientId && typeof canSelectClient === 'function') {
        const check = canSelectClient(nextClientId);
        if (!check.allowed) {
          setDraftError(check.reason || `Maximum of ${maxProfiles} concurrent client profiles reached.`);
          return;
        }
      }

      if (
        nextClientId !==
          selectedClientId &&
        hasCurrentApplicationWork &&
        selectedClient
      ) {
        try {
          await saveApplicationDraft();
        } catch (error) {
          setDraftError(
            error?.message ||
              'Your current application could not be saved. The Client was not changed.'
          );

          return;
        }
      }

      await clearJobLinkHandoffFromUrl();

      setSelectedClientId(
        nextClientId
      );

      setCompanyName('');
      setPosition('');
      setJobLocation('');
      setJobUrl('');
      setJobDescription('');
      setResumeStatus('');
      setTailoredResume('');
      setTailoredResumePreviewUrl('');
      setTailoredResumeFingerprint('');
      setResumeGenerationError('');
      setResumePreviewOpen(false);
      setResumeReviewPromptOpen(false);
      setResumeReviewed(false);
      setActiveJobRequestId('');
      setWorkflowStatus('');
      setActiveDraftId('');
      setDraftError('');

      jobLinkHandoffRef.current =
        '';
    };

  const runWorkshopAutoAnalyze = async () => {
    if (!selectedClientId || String(jobDescription || '').trim().length < 50) {
      return;
    }

    setIsAnalyzingWorkshop(true);
    setWorkshopAnalysisError('');
    try {
      const token = await getApplicantAccessToken();
      setWorkshopAccessToken(token);
      const response = await fetch('/api/applicant/workshop-analyze', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientId: selectedClientId,
          draftId: activeDraftIdRef.current || '',
          company: companyName,
          position,
          location: jobLocation,
          jobUrl,
          jobDescription,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || 'Could not analyze job description.');
      }
      setWorkshopAnalysis(result);
    } catch (err) {
      setWorkshopAnalysisError(err?.message || 'Could not analyze job description.');
    } finally {
      setIsAnalyzingWorkshop(false);
    }
  };

  useEffect(() => {
    if (!selectedClientId || String(jobDescription || '').trim().length < 50) {
      setWorkshopAnalysis(null);
      setWorkshopAnalysisError('');
      return undefined;
    }

    const timer = window.setTimeout(() => {
      runWorkshopAutoAnalyze();
    }, 850);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClientId, jobDescription, jobUrl, companyName, position, jobLocation]);

  const openClientResume =
    async (version = 'preferred') => {
      const safeVersion = typeof version === 'string' ? version : 'preferred';
      if (
        !selectedClient?.hasResume
      ) {
        setResumeStatus(
          'This Client does not have a resume on file.'
        );
        return;
      }

      if (isPreview) {
        setResumeStatus(
          'Applicant preview is read-only.'
        );
        return;
      }

      if (isOpeningResume) {
        return;
      }

      setIsOpeningResume(true);
      setResumeStatus('');

      const resumeWindow =
        window.open(
          'about:blank',
          '_blank'
        );

      try {
        const accessToken =
          await getApplicantAccessToken();
        setWorkshopAccessToken(accessToken);

        const response =
          await fetch(
            `/api/applicant/clients/${encodeURIComponent(
              selectedClient.id
            )}/resume?version=${encodeURIComponent(safeVersion)}`,
            {
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
              },
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The Client resume could not be opened.'
          );
        }

        if (!result.url) {
          throw new Error(
            'The Client resume URL was not returned.'
          );
        }

        if (resumeWindow) {
          resumeWindow.opener =
            null;

          resumeWindow.location.href =
            result.url;
        } else {
          window.location.assign(
            result.url
          );
        }
      } catch (error) {
        if (resumeWindow) {
          resumeWindow.close();
        }

        setResumeStatus(
          error?.message ||
            'The Client resume could not be opened.'
        );
      } finally {
        setIsOpeningResume(
          false
        );
      }
    };

  const generateTailoredResume =
    async ({
      improve = false,
    } = {}) => {
      if (!selectedClient) {
        setResumeGenerationError(
          'Select a Client first.'
        );
        return;
      }

      if (
        !selectedClient.hasResume
      ) {
        setResumeGenerationError(
          'This Client does not have a resume on file.'
        );
        return;
      }

      if (
        !coreJobDetailsComplete
      ) {
        setResumeGenerationError(
          'Complete the company, position, location, valid job URL and Job Description first.'
        );
        return;
      }

      if (
        !fitAnalysisIsCurrent
      ) {
        setResumeGenerationError(
          'Check Job Fit before generating the tailored resume.'
        );
        return;
      }

      if (
        activeResumeGenerating ||
        isPreview
      ) {
        return;
      }

      setResumeGenerationError('');
      setResumeAnalysisError('');
      setTailoredResumePreviewUrl('');
      setResumeReviewed(false);
      setResumeReviewPromptOpen(
        false
      );

      let generationDraft =
        null;

      let generationFingerprint =
        '';

      try {
        const savedDraft =
          await saveApplicationDraft();

        if (
          savedDraft.fitStatus !==
          'completed'
        ) {
          throw new Error(
            'Check Job Fit before generating the tailored resume.'
          );
        }

        generationDraft =
          savedDraft;

        const generationDraftId =
          savedDraft.id;

        generationFingerprint =
          JSON.stringify([
            savedDraft.clientId,
            String(
              savedDraft.company ||
                ''
            ).trim(),
            String(
              savedDraft.position ||
                ''
            ).trim(),
            String(
              savedDraft.location ||
                ''
            ).trim(),
            String(
              savedDraft.jobUrl ||
                ''
            ).trim(),
            String(
              savedDraft.jobDescription ||
                ''
            ).trim(),
          ]);

        /*
         * Immediately mark this Draft
         * as generating in the UI.
         *
         * The Applicant can now open
         * another Draft without waiting.
         */
        mergeDraft({
          ...savedDraft,

          resumeStatus:
            'generating',

          resumeAnalysis:
            {},

          resumeReviewedAt:
            null,

          auditStatus:
            'not_started',

          atsScore:
            null,

          atsAudit:
            {},

          lastError:
            '',
        });

        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applicant/application-drafts/${encodeURIComponent(
              generationDraftId
            )}/generate-resume`,
            {
              method:
                'POST',

              headers: {
                Authorization:
                  `Bearer ${accessToken}`,

                'Content-Type':
                  'application/json',
              },

              body:
                JSON.stringify({
                  mode:
                    improve
                      ? 'improve'
                      : 'generate',
                }),
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The tailored resume could not be generated.'
          );
        }

        if (
          !result.draft ||
          !result.draft
            .tailoredResumeText
        ) {
          throw new Error(
            'The resume generator returned an empty result.'
          );
        }

        /*
         * Always update the Draft card.
         * Only update the visible editor
         * when the Applicant is still
         * looking at this same Draft.
         */
        mergeDraft(
          result.draft
        );

        if (
          activeDraftIdRef
            .current ===
          generationDraftId
        ) {
          setTailoredResumePreviewUrl(
            ''
          );

          setTailoredResume(
            result.draft
              .tailoredResumeText
          );

          setTailoredResumeFingerprint(
            generationFingerprint
          );

          setResumePreviewOpen(
            true
          );

          /*
           * Human review belongs after
           * Resume Analysis and ATS Audit.
           */
          setResumeReviewPromptOpen(
            false
          );

          setResumeGenerationError(
            ''
          );
        }
      } catch (error) {
        const message =
          error?.message ||
          'The tailored resume could not be generated.';

        /*
         * A browser/network error does not
         * prove the server-side generation
         * failed.
         *
         * The request may have completed
         * successfully in Supabase after
         * the browser stopped waiting.
         */
        if (generationDraft) {
          try {
            const latestDraft =
              await fetchLatestApplicationDraft(
                generationDraft.id
              );

            mergeDraft(
              latestDraft
            );

            if (
              latestDraft.resumeStatus ===
                'completed' &&
              latestDraft
                .tailoredResumeText
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                const latestFingerprint =
                  JSON.stringify([
                    latestDraft.clientId,
                    String(
                      latestDraft.company ||
                        ''
                    ).trim(),
                    String(
                      latestDraft.position ||
                        ''
                    ).trim(),
                    String(
                      latestDraft.location ||
                        ''
                    ).trim(),
                    String(
                      latestDraft.jobUrl ||
                        ''
                    ).trim(),
                    String(
                      latestDraft
                        .jobDescription ||
                        ''
                    ).trim(),
                  ]);

                setTailoredResume(
                  latestDraft
                    .tailoredResumeText
                );

                setTailoredResumeFingerprint(
                  latestFingerprint
                );

                setResumeGenerationError(
                  ''
                );
              }

              return;
            }

            if (
              latestDraft.resumeStatus ===
                'failed'
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                setResumeGenerationError(
                  latestDraft
                    .lastError ||
                    message
                );
              }

              return;
            }

            /*
             * Still generating or the
             * database has not reached a
             * terminal state yet.
             *
             * Leave it alone. Polling will
             * resolve the correct result.
             */
            if (
              latestDraft.resumeStatus ===
                'generating'
            ) {
              return;
            }
          } catch {
            /*
             * Reconciliation itself failed.
             * Keep the optimistic
             * "generating" state so polling
             * can recover later.
             */
          }
        }

        if (
          !generationDraft ||
          activeDraftIdRef
            .current ===
            generationDraft.id
        ) {
          setResumeGenerationError(
            message
          );
        }
      }
    };

  const runResumeAnalysis =
    async () => {
      if (
        !activeDraftId ||
        !activeDraftIsCurrent
      ) {
        setResumeAnalysisError(
          'Open a saved application before running Resume Analysis.'
        );
        return;
      }

      if (
        !tailoredResumeIsCurrent ||
        !tailoredResume.trim()
      ) {
        setResumeAnalysisError(
          'Generate the current tailored resume before running Resume Analysis.'
        );
        return;
      }

      if (
        resumeAnalysisRunning ||
        isPreview
      ) {
        return;
      }

      setResumeAnalysisError('');
      setAtsAuditError('');
      setResumeReviewed(false);
      setResumeReviewPromptOpen(
        false
      );

      let analysisDraft =
        null;

      try {
        /*
         * Persist any Applicant edits
         * before analyzing the resume.
         */
        const savedDraft =
          await saveApplicationDraft({
            tailoredResumeText:
              tailoredResume,

            resumeReviewed:
              false,
          });

        analysisDraft =
          savedDraft;

        mergeDraft({
          ...savedDraft,

          resumeAnalysis: {
            status:
              'analyzing',

            startedAt:
              new Date()
                .toISOString(),
          },

          resumeReviewedAt:
            null,

          auditStatus:
            'not_started',

          atsScore:
            null,

          atsAudit:
            {},

          lastError:
            '',
        });

        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applicant/application-drafts/${encodeURIComponent(
              savedDraft.id
            )}/resume-analysis`,
            {
              method:
                'POST',

              headers: {
                Authorization:
                  `Bearer ${accessToken}`,

                'Content-Type':
                  'application/json',
              },
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'Resume Analysis could not be completed.'
          );
        }

        if (!result.draft) {
          throw new Error(
            'Resume Analysis completed without returning the application.'
          );
        }

        mergeDraft(
          result.draft
        );

        if (
          activeDraftIdRef
            .current ===
          result.draft.id
        ) {
          setResumeAnalysisError(
            ''
          );
        }

        return result.draft;
      } catch (error) {
        const message =
          error?.message ||
          'Resume Analysis could not be completed.';

        /*
         * As with resume generation,
         * reconcile with Supabase before
         * declaring the AI job failed.
         */
        if (analysisDraft) {
          try {
            const latestDraft =
              await fetchLatestApplicationDraft(
                analysisDraft.id
              );

            mergeDraft(
              latestDraft
            );

            const latestStatus =
              latestDraft
                ?.resumeAnalysis
                ?.status;

            if (
              latestStatus ===
                'completed'
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                setResumeAnalysisError(
                  ''
                );
              }

              return latestDraft;
            }

            if (
              latestStatus ===
                'failed'
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                setResumeAnalysisError(
                  latestDraft
                    ?.resumeAnalysis
                    ?.error ||
                    latestDraft
                      ?.lastError ||
                    message
                );
              }

              return;
            }

            if (
              latestStatus ===
                'analyzing'
            ) {
              return;
            }
          } catch {
            /*
             * Polling can reconcile an
             * in-flight server result.
             */
          }
        }

        if (
          !analysisDraft ||
          activeDraftIdRef
            .current ===
            analysisDraft.id
        ) {
          setResumeAnalysisError(
            message
          );
        }
      }
    };


  const runAtsAudit =
    async (
      analysisDraftOverride = null
    ) => {
      if (
        !activeDraftId ||
        !activeDraftIsCurrent
      ) {
        setAtsAuditError(
          'Open a saved application before running ATS Readiness Audit.'
        );
        return;
      }

      const hasCompletedAnalysis =
        Boolean(
          resumeAnalysisCompleted ||
          analysisDraftOverride
            ?.resumeAnalysis
            ?.status ===
              'completed'
        );

      if (
        !hasCompletedAnalysis
      ) {
        setAtsAuditError(
          'The resume must be analyzed before it can be audited.'
        );
        return;
      }

      if (
        atsAuditRunning ||
        isPreview
      ) {
        return;
      }

      setAtsAuditError('');
      setResumeReviewed(false);
      setResumeReviewPromptOpen(
        false
      );

      let auditDraft =
        null;

      try {
        /*
         * Save the final text before
         * auditing it. If the Applicant
         * changed the resume after
         * Resume Analysis, the save will
         * invalidate that analysis and
         * the audit must not continue.
         */
        const savedDraft =
          analysisDraftOverride
            ?.id ===
          activeDraftIdRef.current
            ? analysisDraftOverride
            : await saveApplicationDraft({
                tailoredResumeText:
                  tailoredResume,

                resumeReviewed:
                  false,
              });

        if (
          savedDraft
            ?.resumeAnalysis
            ?.status !==
          'completed'
        ) {
          throw new Error(
            'The resume changed after Resume Analysis. Run Resume Analysis again before ATS Audit.'
          );
        }

        auditDraft =
          savedDraft;

        mergeDraft({
          ...savedDraft,

          auditStatus:
            'auditing',

          atsScore:
            null,

          atsAudit: {
            status:
              'auditing',

            startedAt:
              new Date()
                .toISOString(),
          },

          resumeReviewedAt:
            null,

          lastError:
            '',
        });

        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applicant/application-drafts/${encodeURIComponent(
              savedDraft.id
            )}/resume-audit`,
            {
              method:
                'POST',

              headers: {
                Authorization:
                  `Bearer ${accessToken}`,

                'Content-Type':
                  'application/json',
              },
            }
          );

        const result =
          await response
            .json()
            .catch(
              () => ({})
            );

        if (!response.ok) {
          throw new Error(
            result.error ||
              'ATS Readiness Audit could not be completed.'
          );
        }

        if (!result.draft) {
          throw new Error(
            'ATS Readiness Audit completed without returning the application.'
          );
        }

        mergeDraft(
          result.draft
        );

        if (
          activeDraftIdRef
            .current ===
          result.draft.id
        ) {
          setAtsAuditError(
            ''
          );

          setResumeReviewed(
            false
          );
        }
      } catch (error) {
        const message =
          error?.message ||
          'ATS Readiness Audit could not be completed.';

        /*
         * Do not manufacture an Audit
         * failure from a browser/network
         * error. Ask Supabase what
         * actually happened first.
         */
        if (auditDraft) {
          try {
            const latestDraft =
              await fetchLatestApplicationDraft(
                auditDraft.id
              );

            mergeDraft(
              latestDraft
            );

            if (
              latestDraft
                ?.auditStatus ===
              'completed'
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                setAtsAuditError(
                  ''
                );

                setResumeReviewed(
                  Boolean(
                    latestDraft
                      .resumeReviewedAt
                  )
                );
              }

              return;
            }

            if (
              latestDraft
                ?.auditStatus ===
              'failed'
            ) {
              if (
                activeDraftIdRef
                  .current ===
                latestDraft.id
              ) {
                setAtsAuditError(
                  latestDraft
                    ?.atsAudit
                    ?.error ||
                    latestDraft
                      ?.lastError ||
                    message
                );
              }

              return;
            }

            if (
              latestDraft
                ?.auditStatus ===
              'auditing'
            ) {
              return;
            }
          } catch {
            /*
             * Polling will reconcile an
             * in-flight server result.
             */
          }
        }

        if (
          !auditDraft ||
          activeDraftIdRef
            .current ===
            auditDraft.id
        ) {
          setAtsAuditError(
            message
          );
        }
      }
    };


  const runResumeAudit =
    async () => {
      if (
        !activeDraftId ||
        !activeDraftIsCurrent ||
        !tailoredResumeIsCurrent ||
        !tailoredResume.trim() ||
        resumeAnalysisRunning ||
        atsAuditRunning ||
        isPreview
      ) {
        return;
      }

      setResumeAnalysisError('');
      setAtsAuditError('');

      let analyzedDraft =
        null;

      if (
        resumeAnalysisCompleted &&
        !resumeAnalysisNeedsRefresh
      ) {
        analyzedDraft =
          activeDraft;
      } else {
        analyzedDraft =
          await runResumeAnalysis();
      }

      if (
        !analyzedDraft ||
        analyzedDraft
          ?.resumeAnalysis
          ?.status !==
            'completed'
      ) {
        return;
      }

      await runAtsAudit(
        analyzedDraft
      );
    };


  const markTailoredResumeReviewed =
    async () => {
      if (
        !activeDraftId ||
        !tailoredResume.trim()
      ) {
        setResumeGenerationError(
          'The tailored resume must be saved before it can be marked reviewed.'
        );

        return;
      }

      if (!finalReviewReady) {
        setResumeGenerationError(
          'Complete Resume Audit before Final Review.'
        );

        return;
      }

      try {
        const savedDraft =
          await saveApplicationDraft({
            tailoredResumeText:
              tailoredResume,

            resumeReviewed:
              true,
          });

        setResumeReviewed(
          Boolean(
            savedDraft
              ?.resumeReviewedAt
          )
        );

        setResumeReviewPromptOpen(
          false
        );

        setResumePreviewOpen(
          true
        );

        setResumeGenerationError(
          ''
        );
      } catch (error) {
        setResumeGenerationError(
          error?.message ||
            'The resume review could not be saved.'
        );
      }
    };


  const copyTailoredResume =
    async () => {
      if (!tailoredResume) {
        return;
      }

      try {
        await navigator
          .clipboard
          .writeText(
            tailoredResume
          );

        setResumeGenerationError(
          ''
        );
      } catch {
        setResumeGenerationError(
          'The resume could not be copied automatically.'
        );
      }
    };

  const handleRecordApplication =
    async () => {
      if (!canMarkApplied) {
        return;
      }

      const completedJobRequestId =
        activeJobRequestId;

      const nextJobQueue =
        activeClients.flatMap(
          (client) => {
            const applicationLimit =
              Number(
                client.applicationLimit ||
                  0
              );

            const currentApplications =
              Number(
                client.applications ||
                  0
              );

            const applicationsAfterRecord =
              currentApplications +
              (
                client.id ===
                  selectedClient.id
                  ? 1
                  : 0
              );

            const hasCapacity =
              applicationsAfterRecord <
              applicationLimit;

            if (!hasCapacity) {
              return [];
            }

            return (
              client.jobRequests ||
              []
            )
              .filter(
                (request) =>
                  request.id !==
                    completedJobRequestId &&
                  [
                    'new',
                    'in_review',
                  ].includes(
                    request.status
                  )
              )
              .map(
                (request) => ({
                  client,
                  request,
                })
              );
          }
        );

      const nextJob =
        completedJobRequestId
          ? (
              nextJobQueue.find(
                (entry) =>
                  entry.client.id ===
                  selectedClient.id
              ) ||
              nextJobQueue[0] ||
              null
            )
          : null;

      const effectiveJobType =
        jobType ||
        inferJobType({
          location: jobLocation,
          jobDetails: jobDescription ? [jobDescription] : [],
        });

      const recorded =
        await onRecordApplication(
          selectedClient,
          companyName,
          position,
          jobLocation,
          jobUrl,
          jobDescription,
          completedJobRequestId,
          tailoredResume,
          activeDraftId,
          {
            jobType: effectiveJobType !== '—' ? effectiveJobType : '',
            reviewedAt: activeDraft?.resumeReviewedAt,
            proofSnapshotBase64: proof.image || undefined,
            proofSnapshotName: proof.name || undefined,
            proofSnapshotMime: proof.mime || undefined,
            proofConfirmationNote: proof.note || undefined,
          }
        );

      if (!recorded) {
        return;
      }

      setJobType('');
      if (recorded.application?.syncStatus === 'sync_error') {
        const retry = { ...proof, label: selectedClient.name + ' · ' + companyName,
          id: recorded.application.id, message: recorded.application.syncMessage };
        setRetries(items => [...items, retry]);
      }
      setAttachment(null);

      if (activeDraftId) {
        setApplicationDrafts((current) =>
          current.filter((item) => item.id !== activeDraftId)
        );
        setActiveDraftId('');
      }

      setTailoredResume('');
      setTailoredResumePreviewUrl('');
      setTailoredResumeFingerprint('');
      setResumeGenerationError('');
      setResumeAnalysisError('');
      setAtsAuditError('');
      setResumeStatus('');
      setResumePreviewOpen(false);
      setResumeReviewPromptOpen(false);
      setResumeReviewed(false);

      if (
        completedJobRequestId &&
        nextJob
      ) {
        const {
          client:
            nextClient,
          request:
            nextRequest,
        } = nextJob;

        setSelectedClientId(
          nextClient.id
        );

        setCompanyName(
          nextRequest.jobCompany ||
            ''
        );

        setPosition(
          nextRequest.jobPosition ||
            ''
        );

        setJobLocation(
          nextRequest.jobLocation ||
            ''
        );

        setJobUrl(
          nextRequest.jobLink ||
            ''
        );

        setJobDescription('');

        setActiveJobRequestId(
          nextRequest.id
        );

        setWorkflowStatus(
          `Application recorded. Next job link loaded for ${nextClient.name}.`
        );

        jobLinkHandoffRef.current =
          `${nextClient.id}:${nextRequest.id}`;

        if (
          nextRequest.status ===
            'new' &&
          onUpdateJobRequest
        ) {
          try {
            await Promise.resolve(
              onUpdateJobRequest(
                nextRequest.id,
                'in_review'
              )
            );
          } catch (error) {
            setResumeStatus(
              error?.message ||
                'The next job link loaded, but its status could not be updated.'
            );
          }
        }

        router.replace(
          {
            pathname:
              '/applicant/workshop',
            query: {
              clientId:
                nextClient.id,
              jobRequestId:
                nextRequest.id,
            },
          },
          undefined,
          {
            shallow: true,
          }
        );

        return;
      }

      setCompanyName('');
      setPosition('');
      setJobLocation('');
      setJobUrl('');
      setJobDescription('');
      setActiveJobRequestId('');

      if (
        completedJobRequestId
      ) {
        setWorkflowStatus(
          'Application recorded. There are no more active job links waiting right now.'
        );

        jobLinkHandoffRef.current =
          '';

        router.replace(
          '/applicant/workshop',
          undefined,
          {
            shallow: true,
          }
        );
      } else {
        setWorkflowStatus(
          'Application recorded. The Workshop is ready for another Applicant-sourced opportunity.'
        );
      }
    };


  const resumeStageComplete =
    Boolean(
      tailoredResumeIsCurrent &&
      activeDraft?.resumeStatus ===
        'completed'
    );


  const workshopStages = [
    {
      label:
        'Job Fit',

      complete:
        fitAnalysisIsCurrent,

      active:
        Boolean(
          selectedClient &&
          !fitAnalysisIsCurrent
        ),
    },

    {
      label:
        'Resume',

      complete:
        resumeStageComplete,

      active:
        Boolean(
          fitAnalysisIsCurrent &&
          !resumeStageComplete
        ),
    },

    {
      label:
        'Resume Audit',

      complete:
        atsAuditCompleted,

      active:
        Boolean(
          resumeStageComplete &&
          !atsAuditCompleted
        ),
    },

    {
      label:
        'Final Review',

      complete:
        resumeReviewed,

      active:
        Boolean(
          atsAuditCompleted &&
          !resumeReviewed
        ),
    },

    {
      label:
        'Ready to Apply',

      complete:
        canMarkApplied,

      active:
        Boolean(
          resumeReviewed &&
          !canMarkApplied
        ),
    },
  ];


  const isTabBusy = Boolean(
    activeResumeGenerating ||
      resumeAnalysisRunning ||
      isRunningFitAnalysis ||
      isAnalyzingWorkshop ||
      atsAuditRunning
  );

  const tabStatusLabel = activeResumeGenerating
    ? 'Generating…'
    : atsAuditRunning
      ? 'Auditing…'
      : resumeAnalysisRunning || isRunningFitAnalysis || isAnalyzingWorkshop
        ? 'Analyzing…'
        : canMarkApplied
          ? 'Ready'
          : companyName || position
            ? 'Draft'
            : '';

  useEffect(() => {
    if (typeof onTabMetaChange !== 'function') return;
    onTabMetaChange({
      clientId: selectedClientId,
      clientName: selectedClient?.name || '',
      company: companyName,
      position,
      isBusy: isTabBusy,
      statusLabel: tabStatusLabel,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClientId, selectedClient?.name, companyName, position, isTabBusy, tabStatusLabel]);

  return (
    <>
      <PageHeader
        title="Prompt Center"
        subtitle="Prepare each application, check Client fit and complete the resume review before applying."
        showHeading
        showNotification
        action={
          selectedClient &&
          !isPreview ? (
            <button
              type="button"
              onClick={
                handleRecordApplication
              }
              disabled={
                !canMarkApplied
              }
              title={
                canMarkApplied
                  ? 'Record this application as applied'
                  : 'Complete the job details, generate a current tailored resume and confirm that it has been reviewed.'
              }
              className={classNames(
                'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition',
                canMarkApplied
                  ? 'bg-[#1E50C3] text-white shadow-sm hover:bg-[#1A45A7]'
                  : 'cursor-not-allowed border border-slate-200 bg-slate-200 text-slate-500 shadow-none'
              )}
            >
              <FiSave />

              {isQuotaReached
                ? 'Application Limit Reached'
                : isRecordingApplication
                  ? 'Recording...'
                  : 'Mark as Applied'}
            </button>
          ) : null
        }
      />

      {retries.map(item => <RetrySubmission key={item.id} getToken={getApplicantAccessToken} item={item}
        onComplete={() => setRetries(items => items.filter(entry => entry.id !== item.id))} />)}
      {!isPreview && <p className="my-4 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-950" role="status">
        {!coreJobDetailsComplete ? '1 of 5 · Choose a client and complete the job details' :
          !fitAnalysisIsCurrent ? '2 of 5 · Check job fit' :
          !tailoredResumeIsCurrent ? '3 of 5 · Prepare a tailored resume' :
          !resumeReviewed || !finalReviewReady ? '4 of 5 · Audit and review the resume' :
          '5 of 5 · Confirm proof and mark as applied'}
      </p>}
      {!isPreview && (
        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Applications in Progress
              </h2>

              <p className="mt-1 text-xs text-slate-500">
                Move between active applications without losing your work.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeDraftId && (
                <button
                  type="button"
                  onClick={
                    discardCurrentApplication
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-50"
                >
                  <FiX />
                  Discard Current
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (selectedClientId && typeof onOpenNewSameProfileTab === 'function') {
                    onOpenNewSameProfileTab(selectedClientId, selectedClient?.name || '');
                  } else {
                    startNewApplication();
                  }
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E50C3] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1A45A7]"
              >
                <FiPlus />
                New Application
              </button>
            </div>
          </div>

          {isLoadingDrafts ? (
            <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
              <FiRefreshCw className="animate-spin" />
              Loading applications...
            </div>
          ) : applicationDrafts.length >
            0 ? (
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              {applicationDrafts.map(
                (draft) => {
                  const isActive =
                    draft.id ===
                    activeDraftId;

                  return (
                    <button
                      key={
                        draft.id
                      }
                      type="button"
                      onClick={() =>
                        openApplicationDraft(
                          draft
                        )
                      }
                      className={classNames(
                        'flex w-full items-center justify-between gap-4 rounded-xl border p-4 text-left transition',
                        isActive
                          ? 'border-blue-300 bg-blue-50'
                          : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-slate-50'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {draft.company ||
                            'Untitled application'}
                        </p>

                        <p className="mt-1 truncate text-xs text-slate-500">
                          {draft.position ||
                            'Role not added yet'}
                        </p>
                      </div>

                      <span
                        className={classNames(
                          'shrink-0 rounded-full px-3 py-1 text-xs font-semibold',
                          draft.resumeStatus ===
                            'generating' ||
                          draft.fitStatus ===
                            'analyzing' ||
                          draft.auditStatus ===
                            'auditing'
                            ? 'bg-blue-100 text-blue-700'
                            : draft.resumeStatus ===
                                  'failed' ||
                                draft.fitStatus ===
                                  'failed' ||
                                draft.auditStatus ===
                                  'failed'
                              ? 'bg-red-100 text-red-700'
                              : draft.auditStatus ===
                                    'completed' ||
                                  draft.resumeStatus ===
                                    'completed'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {
                          getDraftStage(
                            draft
                          )
                        }
                      </span>
                    </button>
                  );
                }
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No applications in progress yet.
            </p>
          )}

          {draftError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
            >
              {draftError}
            </div>
          )}
        </section>
      )}

      {selectedClient && (
        <section className="mb-5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="shrink-0 text-xs font-bold uppercase tracking-wide text-slate-500">
              Application Progress
            </p>

            <p className="truncate text-xs text-slate-400">
              {companyName ||
                position ||
                selectedClient.name}
            </p>
          </div>

          <div className="mt-3 flex items-center overflow-x-auto pb-1">
            {workshopStages.map(
              (
                stage,
                index
              ) => (
                <div
                  key={
                    stage.label
                  }
                  className="flex min-w-0 flex-1 items-center"
                >
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={classNames(
                        'flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold transition',
                        stage.complete
                          ? 'bg-emerald-100 text-emerald-700'
                          : stage.active
                            ? 'bg-blue-100 text-[#1E50C3]'
                            : 'bg-slate-100 text-slate-400'
                      )}
                    >
                      {stage.complete ? (
                        <FiCheckCircle />
                      ) : (
                        index + 1
                      )}
                    </span>

                    <span
                      className={classNames(
                        'whitespace-nowrap text-xs font-semibold',
                        stage.complete
                          ? 'text-emerald-700'
                          : stage.active
                            ? 'text-[#1E50C3]'
                            : 'text-slate-400'
                      )}
                    >
                      {
                        stage.label
                      }
                    </span>
                  </div>

                  {index <
                    workshopStages.length -
                      1 && (
                    <div
                      className={classNames(
                        'mx-3 h-px min-w-6 flex-1',
                        stage.complete
                          ? 'bg-emerald-200'
                          : 'bg-slate-200'
                      )}
                    />
                  )}
                </div>
              )
            )}
          </div>
        </section>
      )}

      <section
        className={
          styles.workshopPanel
        }
      >
        <div
          className={
            styles.clientSelector
          }
        >
          <label
            className={
              styles.fieldLabel
            }
          >
            Select Client
          </label>

          <select
            value={
              selectedClientId
            }
            onChange={
              handleClientChange
            }
            disabled={
              isRecordingApplication
            }
          >
            <option value="">
              Select a client
            </option>

            {activeClients.map(
              (client) => {
                const blockedByCap =
                  activeProfileIds.length >= maxProfiles &&
                  !activeProfileIds.includes(client.id) &&
                  client.id !== selectedClientId;
                return (
                  <option
                    key={
                      client.id
                    }
                    value={
                      client.id
                    }
                    disabled={blockedByCap}
                  >
                    {client.name}
                    {blockedByCap ? ` (Max ${maxProfiles} profiles open)` : ''}
                  </option>
                );
              }
            )}
          </select>

          <DeployedPromptBadge
            clientId={selectedClientId}
            clientName={selectedClient?.name || ''}
          />
        </div>

        {selectedClient && (
          <div
            className={
              styles.selectedClient
            }
          >
            <Avatar
              name={
                selectedClient.name
              }
            />

            <div
              className={
                styles.selectedClientInfo
              }
            >
              <strong>
                {
                  selectedClient.name
                }
              </strong>

              <p>
                Target Roles:{' '}
                {targetRoles}
              </p>

              <p>
                Work Arrangement:{' '}
                {
                  selectedClient.workType
                }{' '}
                | Employment Type:{' '}
                {
                  selectedClient.employmentType
                }{' '}
                | Salary:{' '}
                {
                  selectedClient.salaryExpectation
                }
              </p>

              <p>
                Target Markets:{' '}
                {
                  targetMarkets
                }{' '}
                | Industries:{' '}
                {
                  selectedClient.targetIndustries
                }{' '}
                | Specialization:{' '}
                {
                  selectedClient.specialization
                }
              </p>

              <p>
                Preferred Locations:{' '}
                {
                  preferredLocations
                }{' '}
                | Sponsorship:{' '}
                {
                  selectedClient.sponsorship
                }{' '}
                | Experience:{' '}
                {
                  selectedClient.yearsExperience
                }
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-2">
              {selectedClient.tailoredResumeUrl && (
                <a
                  href={selectedClient.tailoredResumeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.resumeLink}
                  style={{ textDecoration: 'none', textAlign: 'center' }}
                >
                  Tailored Resume Link ↗
                </a>
              )}
              {selectedClient.hasTailoredResume && !selectedClient.tailoredResumeUrl && (
                <button
                  type="button"
                  data-no-glance
                  className={styles.resumeLink}
                  onClick={() => openClientResume('tailored')}
                  disabled={isOpeningResume || isPreview}
                >
                  {isOpeningResume ? 'Opening...' : 'Tailored Master Resume'}
                </button>
              )}
              <button
                type="button"
                data-no-glance
                className={styles.resumeLink}
                onClick={() => openClientResume('original')}
                disabled={
                  isOpeningResume ||
                  !selectedClient.hasResume ||
                  isPreview
                }
              >
                {isOpeningResume
                  ? 'Opening...'
                  : selectedClient.hasOriginalResume
                    ? 'Original Resume'
                    : selectedClient.hasResume
                      ? "Client's Resume"
                      : 'Resume Unavailable'}
              </button>
            </div>
          </div>
        )}
      </section>

      {!selectedClient ? (
        <section
          className={
            styles.workshopPanel
          }
        >
          <div
            className={
              styles.emptyWorkshop
            }
          >
            <FiUser />

            <h3>
              No Client Selected
            </h3>

            <p>
              Select a Client above
              to load their
              preferences, resume
              and application
              workflow.
            </p>
          </div>
        </section>
      ) : (
        <>
          {activeJobRequests.length > 0 && (() => {
            const prioritizedRequests = [...activeJobRequests].sort((a, b) => {
              const aClient = String(a.requestSource || 'client').toLowerCase() === 'client' ? 0 : 1;
              const bClient = String(b.requestSource || 'client').toLowerCase() === 'client' ? 0 : 1;
              if (aClient !== bClient) return aClient - bClient;
              return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
            });

            const loadRequestIntoWorkshop = (reqItem) => {
              if (!reqItem) return;
              setCompanyName(reqItem.jobCompany || '');
              setPosition(reqItem.jobPosition || '');
              setJobLocation(reqItem.jobLocation || '');
              setJobUrl(reqItem.jobLink || '');
              if (reqItem.notes && !jobDescription.trim()) {
                setJobDescription(reqItem.notes);
              }
              setActiveJobRequestId(reqItem.id);
              setWorkflowStatus(`Loaded Client Priority Link: ${reqItem.jobCompany || 'Job'} — ${reqItem.jobPosition || ''}`);
            };

            const nextUnloaded =
              prioritizedRequests.find((r) => r.id !== activeJobRequestId) ||
              prioritizedRequests[0];

            return (
              <section className="mb-5 rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/90 to-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                      <FiLink className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-bold text-slate-950">
                          Client Priority Queue ({prioritizedRequests.length} pending link{prioritizedRequests.length === 1 ? '' : 's'})
                        </strong>
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                          Client Links First
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Click any queued link to auto-fill Company, Role, Location &amp; Job URL directly into this Workshop tab.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadRequestIntoWorkshop(nextUnloaded)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E50C3] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#173f9b]"
                    >
                      <FiZap className="h-3.5 w-3.5" />
                      Auto-Load Next Priority Link
                    </button>
                    <Link
                      href="/applicant/job-links"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      All Links <FiArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {prioritizedRequests.slice(0, 6).map((reqItem, idx) => {
                    const isLoaded = activeJobRequestId === reqItem.id;
                    return (
                      <div
                        key={reqItem.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                          isLoaded
                            ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-200'
                            : 'border-slate-200 bg-white hover:border-blue-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                              #{idx + 1}
                            </span>
                            <strong className="truncate text-xs font-bold text-slate-900">
                              {reqItem.jobCompany || 'Client Link'}
                            </strong>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-600">
                            {reqItem.jobPosition || reqItem.jobLink}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {reqItem.jobLink && (
                            <a
                              href={reqItem.jobLink}
                              target="_blank"
                              rel="noreferrer"
                              title="Open job posting"
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600"
                            >
                              <FiExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => loadRequestIntoWorkshop(reqItem)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                              isLoaded
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-900 text-white hover:bg-blue-700'
                            }`}
                          >
                            {isLoaded ? 'Loaded' : 'Load'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div
                className={
                  styles.field
                }
              >
                <label>
                  Company Name
                </label>

                <input
                  value={
                    companyName
                  }
                  onChange={
                    (event) =>
                      setCompanyName(
                        event.target
                          .value
                      )
                  }
                  placeholder="e.g. Microsoft"
                />
              </div>

              <div
                className={
                  styles.field
                }
              >
                <label>
                  Position
                </label>

                <input
                  value={
                    position
                  }
                  onChange={
                    (event) =>
                      setPosition(
                        event.target
                          .value
                      )
                  }
                  placeholder="e.g. Software Engineer"
                />
              </div>

              <div
                className={
                  styles.field
                }
              >
                <label>
                  Job Location
                </label>

                <input
                  value={
                    jobLocation
                  }
                  onChange={
                    (event) =>
                      setJobLocation(
                        event.target
                          .value
                      )
                  }
                  placeholder="e.g. Chicago, IL or Remote"
                />
              </div>

              <div
                className={
                  styles.field
                }
              >
                <label>
                  Job Type
                </label>

                <select
                  value={jobType}
                  onChange={(event) => setJobType(event.target.value)}
                >
                  <option value="">Auto-detect (Remote / Hybrid / On-site)</option>
                  <option value="Remote">Remote</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="On-site">On-site</option>
                </select>
              </div>

              <div
                className={
                  styles.field
                }
              >
                <label>
                  Job Posting URL
                </label>

                <input
                  value={
                    jobUrl
                  }
                  onChange={
                    (event) =>
                      setJobUrl(
                        event.target
                          .value
                      )
                  }
                  placeholder="https://..."
                />

                {jobUrl.trim() &&
                  !validJobUrl && (
                  <p className="mt-2 text-xs font-medium text-red-600">
                    Enter a complete
                    http:// or https://
                    job URL.
                  </p>
                )}

                {validJobUrl && (
                  <a
                    href={
                      jobUrl.trim()
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex min-h-10 items-center justify-center rounded-xl border border-[#1E50C3] bg-white px-4 py-2 text-sm font-semibold text-[#1E50C3] transition hover:bg-blue-50"
                  >
                    Open Job ↗
                  </a>
                )}
              </div>
            </div>

            <div
              className={`${styles.field} mt-5`}
            >
              <label>
                Job Description
              </label>

              <textarea
                value={
                  jobDescription
                }
                onChange={
                  (event) =>
                    setJobDescription(
                      event.target
                        .value
                    )
                }
                placeholder="Paste the complete job description here — Job Match, JD Match, Resume Skill Match, and Ranked Keyword Decomposition will appear automatically..."
              />

            </div>
          </section>

          <WorkshopMatchAndDecompPanel
            analysis={workshopAnalysis}
            isAnalyzing={isAnalyzingWorkshop}
            error={workshopAnalysisError}
            onReanalyze={runWorkshopAutoAnalyze}
            canAnalyze={Boolean(selectedClientId && String(jobDescription || '').trim().length >= 50)}
          />

          <div className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0 flex-1">
                {fitAnalysisIsCurrent ? (
                  (() => {
                    const additionalPreference =
                      String(
                        selectedClient
                          ?.additionalPreferences ||
                          ''
                      ).trim();

                    const fitIssues =
                      preferenceAlignment.filter(
                        (item) => {
                          const preference =
                            String(
                              item.preference ||
                                ''
                            ).trim();

                          const isAdditional =
                            preference
                              .toLowerCase() ===
                            'additional preferences';

                          return (
                            preference !==
                              'Contract Duration' &&
                            item.status !==
                              'match' &&
                            (
                              !isAdditional ||
                              Boolean(
                                additionalPreference
                              )
                            )
                          );
                        }
                      );

                    const directiveLabel =
                      fitDirective === 'Review'
                        ? 'Needs Review'
                        : fitDirective;

                    return (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={classNames(
                              'text-sm font-bold',
                              fitTone.text
                            )}
                          >
                            Job Fit
                          </span>

                          <span
                            className={classNames(
                              'rounded-full px-2.5 py-1 text-xs font-bold',
                              fitScore >= 70
                                ? 'bg-emerald-100 text-emerald-700'
                                : fitScore >= 45
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-red-100 text-red-700'
                            )}
                          >
                            {fitScore}%
                          </span>

                          <span
                            className={classNames(
                              'rounded-full px-2.5 py-1 text-xs font-bold',
                              directiveTone
                            )}
                          >
                            {directiveLabel}
                          </span>

                          <span className="text-xs font-medium text-slate-400">
                            {fitIssues.length}
                            {' '}
                            {fitIssues.length === 1
                              ? 'issue'
                              : 'issues'}
                          </span>
                        </div>

                        {fitIssues.length ? (
                          <div className="mt-3 grid gap-2 md:grid-cols-2">
                            {fitIssues.map(
                              (
                                item,
                                index
                              ) => {
                                const preference =
                                  String(
                                    item.preference ||
                                      ''
                                  ).trim();

                                const isAdditional =
                                  preference
                                    .toLowerCase() ===
                                  'additional preferences';

                                const displayPreference =
                                  isAdditional
                                    ? 'Additional Preference'
                                    : preference ||
                                      'Preference';

                                const detail =
                                  item.explanation ||
                                  (
                                    item.clientPreference &&
                                    item.jobEvidence
                                      ? `${item.clientPreference} → ${item.jobEvidence}`
                                      : item.jobEvidence ||
                                        item.clientPreference ||
                                        (
                                          item.status ===
                                            'conflict'
                                            ? 'Does not match the Client preference.'
                                            : 'More information is needed to confirm alignment.'
                                        )
                                  );

                                const isConflict =
                                  item.status ===
                                  'conflict';

                                return (
                                  <div
                                    key={`${preference}-${index}`}
                                    className={classNames(
                                      'rounded-lg border px-3 py-2.5',
                                      isConflict
                                        ? 'border-red-100 bg-red-50/60'
                                        : 'border-amber-100 bg-amber-50/60'
                                    )}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="text-xs font-bold text-slate-800">
                                        {
                                          displayPreference
                                        }
                                      </span>

                                      <span
                                        className={classNames(
                                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                                          isConflict
                                            ? 'bg-red-100 text-red-700'
                                            : 'bg-amber-100 text-amber-700'
                                        )}
                                      >
                                        {isConflict
                                          ? 'Mismatch'
                                          : 'Review'}
                                      </span>
                                    </div>

                                    <p className="mt-1 text-xs leading-5 text-slate-600">
                                      {detail}
                                    </p>
                                  </div>
                                );
                              }
                            )}
                          </div>
                        ) : (
                          <div className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                            <FiCheckCircle />
                            All checked preferences match.
                          </div>
                        )}
                      </>
                    );
                  })()
                ) : (
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Job Fit
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      Check this job against the Client&apos;s saved preferences.
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={
                  runFitAnalysis
                }
                disabled={
                  !coreJobDetailsComplete ||
                  isRunningFitAnalysis ||
                  isPreview
                }
                className={classNames(
                  'inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400',
                  fitAnalysisIsCurrent
                    ? 'border border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-[#1E50C3]'
                    : 'bg-[#1E50C3] text-white hover:bg-[#1A45A7]'
                )}
              >
                {isRunningFitAnalysis ? (
                  <>
                    <FiRefreshCw className="animate-spin" />
                    Checking...
                  </>
                ) : fitAnalysisIsCurrent ? (
                  <>
                    <FiRefreshCw />
                    Recheck
                  </>
                ) : (
                  <>
                    <FiTarget />
                    Check Job Fit
                  </>
                )}
              </button>
            </div>

            {activeDraft &&
              !activeDraftIsCurrent && (
                <p className="mt-2 border-t border-slate-100 pt-2 text-xs font-medium text-amber-700">
                  Job details changed. Check Job Fit again.
                </p>
              )}
          </div>

          {activeResumeGenerating && (
            <section className="mt-5 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <FiRefreshCw className="animate-spin" />
                  </span>

                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Generating
                      Tailored Resume
                    </p>

                    <p className="text-xs text-slate-500">
                      You can open
                      another application
                      while this resume
                      is being prepared.
                    </p>
                  </div>
                </div>

                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                  Generating
                </span>
              </div>

              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-[#1E50C3]" />
              </div>
            </section>
          )}

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-slate-900">
              Generate Documents
            </h3>

            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={
                  generateTailoredResume
                }
                disabled={
                  !canGenerateTailoredResume
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1E50C3] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1A45A7] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                <FiFileText />

                {activeResumeGenerating
                  ? 'Generating...'
                  : tailoredResumeIsCurrent
                    ? 'Regenerate Resume'
                    : 'Generate Resume'}
              </button>

              <button
                type="button"
                onClick={
                  runResumeAudit
                }
                disabled={
                  !tailoredResumeIsCurrent ||
                  activeDraft?.resumeStatus !==
                    'completed' ||
                  resumeAnalysisRunning ||
                  atsAuditRunning ||
                  isPreview
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
              >
                {resumeAnalysisRunning ||
                atsAuditRunning ? (
                  <FiRefreshCw className="animate-spin" />
                ) : (
                  <FiTarget />
                )}

                {resumeAnalysisRunning ||
                atsAuditRunning
                  ? 'Auditing...'
                  : atsAuditCompleted
                    ? 'Audit Resume Again'
                    : 'Audit Resume'}
              </button>

              <button
                type="button"
                onClick={() =>
                  setResumePreviewOpen(
                    true
                  )
                }
                disabled={
                  !tailoredResume
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
              >
                <FiFileText />
                Preview Resume
              </button>
            </div>

            {!canMarkApplied && (
              <p className="mt-3 text-xs text-slate-600">
                {resumeReviewed && tailoredResumeIsCurrent && !proof.image
                  ? 'Required: Upload or paste (Cmd+V) the submission confirmation snapshot below to unlock Mark as Applied.'
                  : 'Mark as Applied unlocks after job details are complete, tailored resume is generated & audited, Final Review is confirmed, and the submission confirmation snapshot is attached.'}
              </p>
            )}

            {resumeReviewed &&
              tailoredResumeIsCurrent && (
                <SubmissionProof key={proofKey} value={proof} disabled={isRecordingApplication}
                  onChange={next => setAttachment({ ...next, key: proofKey })} />
              )}

            {resumeGenerationError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
              >
                {
                  resumeGenerationError
                }
              </div>
            )}
          </section>

          {tailoredResumePreviewUrl &&
            resumePreviewOpen && (
            <section className="relative mt-5 rounded-2xl border border-slate-200 bg-white p-5">
              <button
                type="button"
                data-no-glance
                aria-label="Close resume preview"
                onClick={() =>
                  setResumePreviewOpen(
                    false
                  )
                }
                className="absolute right-4 top-4 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <FiX />
              </button>

              <h3 className="text-sm font-bold text-slate-900">
                Source Resume
                Preview
              </h3>

              <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <iframe
                  src={
                    tailoredResumePreviewUrl
                  }
                  title="Client resume preview"
                  className="h-[650px] w-full bg-white"
                />
              </div>
            </section>
          )}

          {tailoredResume &&
            resumePreviewOpen && (
            <section className="relative mt-5 rounded-2xl border border-slate-200 bg-white p-5">
              <button
                type="button"
                data-no-glance
                aria-label="Close tailored resume preview"
                onClick={() =>
                  setResumePreviewOpen(
                    false
                  )
                }
                className="absolute right-4 top-4 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <FiX />
              </button>

              <div className="pr-12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FiCheckCircle className="text-emerald-600" />

                    <h3 className="text-sm font-bold text-slate-900">
                      Tailored Resume Preview
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setResumePreviewTab('template')}
                      className={classNames(
                        'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        resumePreviewTab === 'template'
                          ? 'bg-[#1E50C3] text-white'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      ApplyLoop Template Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setResumePreviewTab('edit')}
                      className={classNames(
                        'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                        resumePreviewTab === 'edit'
                          ? 'bg-[#1E50C3] text-white'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      Edit Plain Text
                    </button>
                  </div>
                </div>

                <p className="mt-1 text-xs text-slate-500">
                  Generated using the latest deployed Prompt Engineering prompt and formatted in ApplyLoop&apos;s Master Word Template.
                </p>
              </div>

              {!tailoredResumeIsCurrent && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-700">
                  Job details changed
                  after this resume was
                  generated. Generate a
                  fresh version before
                  applying.
                </div>
              )}

              {Boolean(String(tailoredResume || '').trim()) && (() => {
                const liveBench = computeThreeLensScores({
                  resumeText: tailoredResume,
                  jobDescription,
                  company: companyName,
                  position,
                });
                return (
                  <div className="mt-4">
                    <ThreeLensScorecard
                      atsScore={liveBench.atsScore}
                      recruiterScore={liveBench.recruiterScore}
                      hiringManagerScore={liveBench.hiringManagerScore}
                      scoringSource="deterministic"
                      missingTopKeywords={liveBench.missingTopKeywords}
                      improvements={liveBench.improvements}
                    />
                  </div>
                );
              })()}

              {resumePreviewTab === 'template' ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <ApplyLoopResumePreview
                    resumeText={tailoredResume}
                    clientInfo={{
                      fullName: selectedClient?.name || '',
                      email: selectedClient?.email || '',
                      phone: selectedClient?.phone || '',
                      linkedinUrl: selectedClient?.linkedinUrl || '',
                      currentLocation: selectedClient?.currentLocation || '',
                    }}
                    accessToken={workshopAccessToken}
                    fileNameBase={`${selectedClient?.name || 'Client'}_${companyName || 'Company'}`
                      .replace(/[^\w\s-]+/g, '')
                      .trim()
                      .replace(/[\s-]+/g, '_')}
                  />
                </div>
              ) : (
                <textarea
                  value={tailoredResume}
                  onChange={(event) => {
                    setTailoredResume(event.target.value);
                    setResumeReviewed(false);
                  }}
                  rows={26}
                  spellCheck
                  className="mt-4 min-h-[520px] w-full resize-y rounded-xl border border-slate-200 bg-white p-5 font-sans text-sm leading-6 text-slate-800 outline-none focus:border-blue-500"
                  aria-label="Tailored resume preview"
                />
              )}

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={
                    copyTailoredResume
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  <FiCopy />
                  Copy Resume
                </button>

                <p className="text-xs text-slate-500 sm:max-w-xs sm:text-right">
                  Final Review is
                  available after the
                  Resume Audit is complete.
                </p>
              </div>
            </section>
          )}

          {tailoredResumeIsCurrent &&
            activeDraft?.resumeStatus ===
              'completed' && (
            <section className="mt-3 border-y border-slate-200 bg-white py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <strong className="text-sm text-slate-900">
                    Resume ATS Audit
                  </strong>

                  {resumeAnalysisRunning ||
                  atsAuditRunning ? (
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
                      <FiRefreshCw className="animate-spin" />
                      Audit in progress
                    </span>
                  ) : atsAuditCompleted ? (
                    <span className="text-xs font-semibold text-emerald-700">
                      Complete
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">
                      Run Audit Resume when the resume is ready.
                    </span>
                  )}
                </div>

                {atsAuditCompleted && (
                  <div className="flex flex-wrap items-baseline gap-2">
                    {Number.isFinite(
                      previousAtsScore
                    ) ? (
                      <>
                        <span className="text-xs font-semibold text-slate-500">
                          Before
                        </span>

                        <strong className="text-sm font-bold text-slate-700">
                          {previousAtsScore}%
                        </strong>

                        <span className="text-xs text-slate-400">
                          →
                        </span>

                        <span className="text-xs font-semibold text-slate-500">
                          After
                        </span>

                        <strong className="text-xl font-bold text-emerald-700">
                          {Number(
                            activeDraft?.atsScore ??
                              0
                          )}
                          %
                        </strong>
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-semibold text-slate-500">
                          ATS Score
                        </span>

                        <strong className="text-xl font-bold text-slate-950">
                          {Number(
                            activeDraft?.atsScore ??
                              0
                          )}
                          %
                        </strong>
                      </>
                    )}
                  </div>
                )}
              </div>

              {atsAuditCompleted && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <span className="text-xs text-slate-500">
                    Resume checked for relevance, evidence quality and ATS readiness.
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      generateTailoredResume({
                        improve: true,
                      })
                    }
                    disabled={
                      !canGenerateTailoredResume
                    }
                    className="text-xs font-bold text-emerald-700 hover:text-emerald-800 disabled:cursor-not-allowed disabled:text-slate-400"
                  >
                    Improve Resume
                  </button>
                </div>
              )}

              {atsAuditCompleted && (
                <WorkshopNitPickyAuditPanel
                  atsAudit={activeDraft?.atsAudit}
                  canImprove={canGenerateTailoredResume}
                  onImprove={() =>
                    generateTailoredResume({
                      improve: true,
                    })
                  }
                />
              )}

              {resumeAnalysisNeedsRefresh && (
                <p className="mt-2 text-xs font-medium text-amber-700">
                  The resume changed. Run Audit Resume again.
                </p>
              )}

              {atsAuditNeedsRefresh && (
                <p className="mt-2 text-xs font-medium text-amber-700">
                  The resume changed after the last audit. Run Audit Resume again.
                </p>
              )}

              {resumeAnalysisError && (
                <div
                  role="alert"
                  className="mt-2 text-xs font-medium text-red-600"
                >
                  {
                    resumeAnalysisError
                  }
                </div>
              )}

              {atsAuditError && (
                <div
                  role="alert"
                  className="mt-2 text-xs font-medium text-red-600"
                >
                  {
                    atsAuditError
                  }
                </div>
              )}
            </section>
          )}

          {tailoredResumeIsCurrent &&
            activeDraft?.resumeStatus ===
              'completed' && (
            <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span
                    className={classNames(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                      resumeReviewed
                        ? 'bg-emerald-50 text-emerald-600'
                        : finalReviewReady
                          ? 'bg-blue-50 text-[#1E50C3]'
                          : 'bg-slate-100 text-slate-400'
                    )}
                  >
                    <FiCheckCircle />
                  </span>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Final Review
                      </h3>

                      <span
                        className={classNames(
                          'rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide',
                          resumeReviewed
                            ? 'bg-emerald-100 text-emerald-700'
                            : finalReviewReady
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-slate-100 text-slate-500'
                        )}
                      >
                        {resumeReviewed
                          ? 'Complete'
                          : finalReviewReady
                            ? 'Ready'
                            : 'Pending'}
                      </span>
                    </div>

                    <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
                      {resumeReviewed
                        ? 'Final review is complete. This application is ready to be marked as Applied.'
                        : finalReviewReady
                          ? 'Resume Audit is complete. Review the final resume, then confirm.'
                          : 'Complete the Resume Audit before confirming Final Review.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={
                    markTailoredResumeReviewed
                  }
                  disabled={
                    !finalReviewReady ||
                    resumeReviewed
                  }
                  className={classNames(
                    'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition',
                    resumeReviewed
                      ? 'cursor-default bg-emerald-100 text-emerald-700'
                      : finalReviewReady
                        ? 'bg-[#1E50C3] text-white hover:bg-[#1A45A7]'
                        : 'cursor-not-allowed bg-slate-200 text-slate-500'
                  )}
                >
                  <FiCheckCircle />

                  {resumeReviewed
                    ? 'Final Review Complete'
                    : finalReviewReady
                      ? 'Confirm Final Review'
                      : 'Resume Audit Required'}
                </button>
              </div>
            </section>
          )}

          {workflowStatus && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <FiCheckCircle className="mt-0.5 shrink-0" />
              {
                workflowStatus
              }
            </div>
          )}

          {resumeStatus && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <FiAlertCircle className="mt-0.5 shrink-0" />
              {
                resumeStatus
              }
            </div>
          )}
        </>
      )}

      {resumeReviewPromptOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/45 px-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-review-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-[#1E50C3]">
              <FiFileText />
            </div>

            <h2
              id="resume-review-title"
              className="mt-4 text-xl font-bold text-slate-950"
            >
              Has the tailored
              resume been reviewed?
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Mark as Applied will
              remain locked until the
              Applicant confirms that
              the generated resume has
              been reviewed.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setResumeReviewPromptOpen(
                    false
                  );

                  setResumePreviewOpen(
                    true
                  );
                }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
              >
                Not Yet — Review It
              </button>

              <button
                type="button"
                onClick={
                  markTailoredResumeReviewed
                }
                className="rounded-xl bg-[#1E50C3] px-4 py-2.5 text-sm font-semibold text-white"
              >
                Yes, I Reviewed It
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function FeedbackPage({
  clientFeedback = [],
  previewApplicantId = '',
  isPreview = false,
}) {
  const [tab, setTab] =
    useState('chat');
  const [
    teamMessages,
    setTeamMessages,
  ] = useState([]);
  const [
    currentProfileId,
    setCurrentProfileId,
  ] = useState('');
  const [
    messageDraft,
    setMessageDraft,
  ] = useState('');
  const [
    isLoadingMessages,
    setIsLoadingMessages,
  ] = useState(false);
  const [
    isSendingMessage,
    setIsSendingMessage,
  ] = useState(false);
  const [
    messageError,
    setMessageError,
  ] = useState('');
  const [
    messageRefreshKey,
    setMessageRefreshKey,
  ] = useState(0);

  useEffect(() => {
    if (tab !== 'admin') {
      return undefined;
    }

    let cancelled = false;

    const loadMessages = async () => {
      setIsLoadingMessages(true);
      setMessageError('');

      try {
        const accessToken =
          await getApplicantAccessToken();

        const messagesEndpoint =
          previewApplicantId
            ? `/api/admin/applicants/${previewApplicantId}/messages`
            : '/api/applicant/messages';

        const response = await fetch(
          messagesEndpoint,
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
          }
        );

        const result = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error ||
              'Your messages could not be loaded.'
          );
        }

        if (!cancelled) {
          setTeamMessages(
            result.messages || []
          );

          setCurrentProfileId(
            result.currentProfileId ||
              ''
          );
        }
      } catch (error) {
        if (!cancelled) {
          setMessageError(
            error?.message ||
              'Your messages could not be loaded.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMessages(false);
        }
      }
    };

    loadMessages();

    return () => {
      cancelled = true;
    };
  }, [
    tab,
    messageRefreshKey,
    previewApplicantId,
  ]);

  const sendTeamMessage =
    async () => {
      if (isPreview) {
        setMessageError(
          'Applicant preview is read-only. Send messages from Applicants Management.'
        );
        return;
      }

      const message =
        messageDraft.trim();

      if (
        !message ||
        isSendingMessage
      ) {
        return;
      }

      setIsSendingMessage(true);
      setMessageError('');

      try {
        const accessToken =
          await getApplicantAccessToken();

        const response = await fetch(
          '/api/applicant/messages',
          {
            method: 'POST',
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
              'Content-Type':
                'application/json',
            },
            body: JSON.stringify({
              message,
            }),
          }
        );

        const result = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error ||
              'Your message could not be sent.'
          );
        }

        if (result.message) {
          setTeamMessages(
            (current) => [
              ...current,
              result.message,
            ]
          );
        }

        setMessageDraft('');
      } catch (error) {
        setMessageError(
          error?.message ||
            'Your message could not be sent.'
        );
      } finally {
        setIsSendingMessage(false);
      }
    };

  return (
    <>
      <PageHeader
        title="Feedback & Messages"
        subtitle="Review client feedback and communicate with the ApplyLoop team"
        showHeading={false}
        showNotification={false}
      />

      <div
        className={
          styles.feedbackTabs
        }
      >
        <button
          type="button"
          className={classNames(
            styles.tab,
            tab === 'chat' &&
              styles.tabActive
          )}
          onClick={() =>
            setTab('chat')
          }
        >
          Client Chat
        </button>

        <button
          type="button"
          className={classNames(
            styles.tab,
            tab === 'client' &&
              styles.tabActive
          )}
          onClick={() =>
            setTab('client')
          }
        >
          Client Feedback (
          {clientFeedback.length})
        </button>

        <button
          type="button"
          className={classNames(
            styles.tab,
            tab === 'admin' &&
              styles.tabActive
          )}
          onClick={() =>
            setTab('admin')
          }
        >
          Internal Messages
        </button>
      </div>

      {tab === 'chat' ? (
        <ClientDirectChatPanel readOnly={isPreview} />
      ) : tab === 'client' ? (
        <div
          className={
            styles.feedbackList
          }
        >
          {clientFeedback.map(
            (item) => (
              <article
                key={item.id}
                className={
                  styles.feedbackCard
                }
              >
                <div
                  className={
                    styles.feedbackCardHead
                  }
                >
                  <div>
                    <strong>
                      {item.client}
                    </strong>

                    <div
                      className={
                        styles.feedbackRole
                      }
                    >
                      {item.role}
                    </div>
                  </div>

                  <span
                    className={classNames(
                      styles.statusSelect,
                      item.status ===
                        'Received'
                        ? styles.statusOffer
                        : styles.statusWaiting
                    )}
                  >
                    {item.status}
                  </span>
                </div>

                <p
                  className={
                    styles.feedbackMessage
                  }
                >
                  {item.message}
                </p>

                <p
                  className={
                    styles.feedbackDate
                  }
                >
                  {formatConversationTime(
                    item.createdAt
                  )}
                </p>
              </article>
            )
          )}
        </div>
      ) : (
        <section
          className={
            styles.teamChatShell
          }
        >
          <div
            className={
              styles.teamChatHeader
            }
          >
            <div>
              <h3>
                ApplyLoop Team
              </h3>

              <p>
                Messages from Owners and Admins appear here.
              </p>
            </div>

            <button
              type="button"
              className={
                styles.teamChatRefresh
              }
              onClick={() =>
                setMessageRefreshKey(
                  (current) =>
                    current + 1
                )
              }
              disabled={
                isLoadingMessages ||
                isSendingMessage
              }
              title="Refresh messages"
              aria-label="Refresh messages"
            >
              <FiRefreshCw
                className={
                  isLoadingMessages
                    ? styles.teamChatSpinning
                    : ''
                }
              />
            </button>
          </div>

          <div
            className={
              styles.teamChatMessages
            }
          >
            {isLoadingMessages ? (
              <div
                className={
                  styles.teamChatEmpty
                }
              >
                <FiRefreshCw
                  className={
                    styles.teamChatSpinning
                  }
                />

                <strong>
                  Loading messages...
                </strong>
              </div>
            ) : teamMessages.length ===
              0 ? (
              <div
                className={
                  styles.teamChatEmpty
                }
              >
                <span
                  className={
                    styles.teamChatEmptyIcon
                  }
                >
                  <FiMessageSquare />
                </span>

                <strong>
                  No team messages yet
                </strong>

                <p>
                  Messages from the ApplyLoop team will appear here.
                </p>
              </div>
            ) : (
              teamMessages.map(
                (message) => {
                  const isMine =
                    message.senderProfileId ===
                    currentProfileId;

                  const roleLabel =
                    message.senderRole ===
                    'applicant'
                      ? 'Applicant'
                      : 'Team Member';

                  return (
                    <div
                      key={message.id}
                      className={classNames(
                        styles.teamChatMessageRow,
                        isMine &&
                          styles.teamChatMessageOwn
                      )}
                    >
                      <div
                        className={
                          styles.teamChatMessageWrap
                        }
                      >
                        <div
                          className={classNames(
                            styles.teamChatMeta,
                            isMine &&
                              styles.teamChatMetaOwn
                          )}
                        >
                          <strong>
                            {message.senderName}
                          </strong>

                          <span>
                            {roleLabel}
                          </span>

                          <span>
                            {formatConversationTime(
                              message.createdAt
                            )}
                          </span>

                          {isMine && (
                            <span>
                              {message.readAt
                                ? 'Seen'
                                : 'Sent'}
                            </span>
                          )}
                        </div>

                        <div
                          className={classNames(
                            styles.teamChatBubble,
                            isMine &&
                              styles.teamChatBubbleOwn
                          )}
                        >
                          {message.message}
                        </div>
                      </div>
                    </div>
                  );
                }
              )
            )}
          </div>

          <div
            className={
              styles.teamChatComposer
            }
          >
            {messageError && (
              <div
                role="alert"
                className={
                  styles.teamChatError
                }
              >
                {messageError}
              </div>
            )}

            <div
              className={
                styles.teamChatComposerRow
              }
            >
              <textarea
                value={messageDraft}
                onChange={(event) =>
                  setMessageDraft(
                    event.target.value
                  )
                }
                onKeyDown={(event) => {
                  if (
                    event.key ===
                      'Enter' &&
                    !event.shiftKey
                  ) {
                    event.preventDefault();
                    sendTeamMessage();
                  }
                }}
                maxLength={4000}
                rows={2}
                placeholder="Reply to the ApplyLoop team..."
              />

              <button
                type="button"
                className={
                  styles.teamChatSend
                }
                onClick={
                  sendTeamMessage
                }
                disabled={
                  isSendingMessage ||
                  !messageDraft.trim()
                }
              >
                <FiSend />

                {isSendingMessage
                  ? 'Sending...'
                  : 'Send'}
              </button>
            </div>

            <div
              className={
                styles.teamChatComposerMeta
              }
            >
              <span>
                Enter to send · Shift + Enter for a new line
              </span>

              <span>
                {messageDraft.length}/4000
              </span>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function PerformancePage({
  applications = [],
  clients = [],
  applicationTotal,
  performance =
    EMPTY_APPLICANT_PERFORMANCE,
  leaderboard = [],
}) {
  const dailyTarget =
    Number(
      performance.dailyTarget || 0
    );

  const todayCompleted =
    Number(
      performance.todayCompleted || 0
    );

  const todayCompletionRate =
    Number(
      performance.todayCompletionRate ||
        0
    );

  const overallCompletionRate =
    Number(
      performance.completionRate || 0
    );

  const totalApplications =
    Number(applicationTotal) > 0
      ? Number(applicationTotal)
      : applications.length;

  const countStatus =
    (status) =>
      applications.filter(
        (application) =>
          application.status ===
          status
      ).length;

  const interviews =
    countStatus(
      'Interview Scheduled'
    );

  const declines =
    countStatus(
      'Rejected'
    );

  const conversionRate =
    totalApplications > 0
      ? (
          (
            interviews /
            totalApplications
          ) *
          100
        )
      : 0;

  const activeClients =
    clients.filter(
      (client) =>
        client.status ===
        'active'
    );

  const activeApplicationTarget =
    activeClients.reduce(
      (total, client) =>
        total +
        Number(
          client.applicantTarget ||
            0
        ),
      0
    );

  const activeCompletedApplications =
    activeClients.reduce(
      (total, client) =>
        total +
        Number(
          client.applicantPeriodCompleted ||
            0
        ),
      0
    );

  const pendingApplications =
    Math.max(
      0,
      activeApplicationTarget -
        activeCompletedApplications
    );

  const getPeriodStats =
    (days) => {
      const cutoff =
        new Date();

      cutoff.setHours(
        0,
        0,
        0,
        0
      );

      cutoff.setDate(
        cutoff.getDate() -
          (days - 1)
      );

      const rows =
        applications.filter(
          (application) => {
            const date =
              new Date(
                application.appliedAt ||
                application.createdAt ||
                ''
              );

            return (
              !Number.isNaN(
                date.getTime()
              ) &&
              date >= cutoff
            );
          }
        );

      const periodInterviews =
        rows.filter(
          (application) =>
            application.status ===
            'Interview Scheduled'
        ).length;

      const periodDeclines =
        rows.filter(
          (application) =>
            application.status ===
            'Rejected'
        ).length;

      return {
        total:
          rows.length,

        interviews:
          periodInterviews,

        declines:
          periodDeclines,

        conversionRate:
          rows.length > 0
            ? (
                (
                  periodInterviews /
                  rows.length
                ) *
                100
              )
            : 0,
      };
    };

  const periods = [
    [
      'This Week',
      getPeriodStats(7),
    ],
    [
      'Last 30 Days',
      getPeriodStats(30),
    ],
    [
      'Last 90 Days',
      getPeriodStats(90),
    ],
  ];

  const pendingApplicationRate =
    activeApplicationTarget > 0
      ? (
          (
            pendingApplications /
            activeApplicationTarget
          ) *
          100
        )
      : 0;

  const declineRate =
    totalApplications > 0 ? (declines / totalApplications) * 100 : 0;

  const weekStats = periods[0]?.[1] || { total: 0, interviews: 0, declines: 0, conversionRate: 0 };
  const monthStats = periods[1]?.[1] || { total: 0, interviews: 0, declines: 0, conversionRate: 0 };
  const conversionDelta = Number((weekStats.conversionRate - monthStats.conversionRate).toFixed(1));
  const dailyVsOverallDelta = Number((todayCompletionRate - overallCompletionRate).toFixed(1));

  const myPoints = computeLeaguePoints({
    completionRate: overallCompletionRate,
    interviewConversion: conversionRate,
    declineRate,
  });
  const myLeague = resolveLeagueTier(myPoints);
  const leagueStandings = buildApplicantLeague(leaderboard);

  const summaryCards = [
    {
      label: 'Total Active Clients',
      value: activeClients.length,
      tone: activeClients.length > 0 ? 'text-blue-700' : 'text-slate-700',
      delta: null,
    },
    {
      label: 'Pending Quota',
      value: `${pendingApplications} (${pendingApplicationRate.toFixed(1)}%)`,
      tone: getMetricToneClass('pending', pendingApplicationRate),
      delta: null,
    },
    {
      label: 'Daily Completion',
      value: `${todayCompletionRate.toFixed(1)}%`,
      tone: getMetricToneClass('completion', todayCompletionRate),
      delta: dailyVsOverallDelta !== 0 ? `${dailyVsOverallDelta > 0 ? '↑ +' : '↓ '}${dailyVsOverallDelta}% vs avg` : null,
      deltaPositive: dailyVsOverallDelta >= 0,
    },
    {
      label: 'Overall Completion',
      value: `${overallCompletionRate.toFixed(1)}%`,
      tone: getMetricToneClass('completion', overallCompletionRate),
      delta: null,
    },
    {
      label: 'Interview Conversion',
      value: `${conversionRate.toFixed(1)}%`,
      tone: getMetricToneClass('conversion', conversionRate),
      delta: conversionDelta !== 0 ? `${conversionDelta > 0 ? '↑ +' : '↓ '}${conversionDelta}% this wk` : null,
      deltaPositive: conversionDelta >= 0,
    },
    {
      label: 'Interviews',
      value: interviews,
      tone: getMetricToneClass('interviews', interviews),
      delta: null,
    },
    {
      label: 'Declines',
      value: declines,
      tone: getMetricToneClass('declines', declines),
      delta: declineRate > 0 ? `${declineRate.toFixed(1)}% rate` : '0% rate',
      deltaPositive: declineRate < 20,
    },
  ];

  return (
    <>
      <PageHeader
        title="Performance & Applicant League"
        subtitle="Color-coded performance metrics, league ranking, and bonus eligibility."
        showHeading={false}
        showNotification={false}
      />

      {/* Applicant League Banner */}
      <section className="mb-5 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-950 via-[#12264d] to-[#1E50C3] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 text-amber-300">
              <FiAward className="h-6 w-6" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-200">
                  Applicant Performance League
                </span>
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${myLeague.badgeClass}`}>
                  {myLeague.label}
                </span>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                  {myLeague.bonusLabel}
                </span>
              </div>
              <p className="mt-1 text-xs text-blue-100/90">
                Composite League Score combines Daily Completion, Interview Conversion, Resume ATS Quality (≥ 90), and Low Declines for bonus payouts.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-white/10 px-4 py-2 text-right">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-blue-200">
                League Points
              </span>
              <strong className="text-2xl font-extrabold text-white">{myPoints}/100</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {summaryCards.map((card, index) => (
            <div
              key={card.label}
              className={classNames(
                'px-5 py-4',
                index > 0 && 'border-t border-slate-100 sm:border-t-0 sm:border-l'
              )}
            >
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                {card.label}
              </span>

              <strong className={`mt-1.5 block text-2xl font-extrabold ${card.tone}`}>
                {card.value}
              </strong>

              {card.delta && (
                <span
                  className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    card.deltaPositive
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {card.delta}
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-12">
        <section className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-950">
            Performance History
          </h2>

          <p className="mt-1 text-xs text-slate-500">
            Color-coded recent application outcomes &amp; conversion health.
          </p>

          <div className="mt-4 divide-y divide-slate-100">
            {periods.map(([label, values]) => (
              <article key={label} className="py-3.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-sm text-slate-900">{label}</strong>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#1E50C3]">
                    {values.total} application{values.total === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
                  <span className={getMetricToneClass('interviews', values.interviews)}>
                    {values.interviews} interviews
                  </span>
                  <span className={getMetricToneClass('declines', values.declines)}>
                    {values.declines} declines
                  </span>
                  <span className={getMetricToneClass('conversion', values.conversionRate)}>
                    {values.conversionRate.toFixed(1)}% conversion
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="xl:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Applicant League Standings
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Performance ranking &amp; bonus tier eligibility across active Applicants.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">Diamond ≥85</span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">Gold ≥70</span>
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-sky-700">Silver ≥55</span>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <div className="grid grid-cols-[48px_minmax(0,1fr)_135px_64px_82px_82px] items-center gap-2 bg-slate-50 px-3 py-3 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <span className="text-center">Rank</span>
              <span>Applicant</span>
              <span>League / Bonus</span>
              <span className="text-center">Pts</span>
              <span className="text-center">Complete</span>
              <span className="text-center">Interview</span>
            </div>

            {leagueStandings.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {leagueStandings.map((entry) => (
                  <div
                    key={entry.applicantId}
                    className="grid grid-cols-[48px_minmax(0,1fr)_135px_64px_82px_82px] items-center gap-2 px-3 py-3 text-xs hover:bg-slate-50/70"
                  >
                    <span className="text-center font-extrabold text-slate-800">
                      #{entry.position}
                    </span>

                    <span className="truncate font-semibold text-slate-950">
                      {entry.name}
                    </span>

                    <div>
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${entry.league.badgeClass}`}>
                        {entry.league.label}
                      </span>
                      <span className="block text-[10px] font-medium text-slate-500">
                        {entry.league.bonusLabel}
                      </span>
                    </div>

                    <span className={`text-center font-extrabold ${entry.league.accentClass}`}>
                      {entry.points}
                    </span>

                    <span className={`text-center font-bold ${getMetricToneClass('completion', entry.completionRate)}`}>
                      {entry.completionRate.toFixed(1)}%
                    </span>

                    <span className={`text-center font-bold ${getMetricToneClass('conversion', entry.interviewConversion)}`}>
                      {entry.interviewConversion.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-sm font-medium text-slate-500">
                  No active Applicant League data yet.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function Toggle({
  value,
  onChange,
  label,
  disabled = false,
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      className={classNames(
        styles.toggle,
        value && styles.toggleOn
      )}
      onClick={() =>
        onChange(!value)
      }
    />
  );
}

function SettingsPage({
  lineManager = null,
  isPreview = false,
}) {
  const { user, updateProfile, changePassword, logout } = useAuth();
  const nameParts = (user?.name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const [profile, setProfile] = useState({
    firstName: nameParts[0] || '',
    lastName: nameParts.slice(1).join(' '),
    email: user?.email || '',
    phone: user?.phone || '',
    country: user?.country || '',
    timezone: user?.timezone || '',
  });
  const [emailNotifications, setEmailNotifications] = useState(user?.emailNotifications ?? true);
  const [savingNotificationKey, setSavingNotificationKey] = useState('');

  useEffect(() => {
    const parts = (user?.name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    setProfile({
      firstName: parts[0] || '',
      lastName: parts.slice(1).join(' '),
      email: user?.email || '',
      phone: user?.phone || '',
      country: user?.country || '',
      timezone: user?.timezone || '',
    });
    setEmailNotifications(
      user?.emailNotifications ?? true
    );
  }, [
    user?.name,
    user?.email,
    user?.phone,
    user?.country,
    user?.timezone,
    user?.emailNotifications,
  ]);
  const [
    employmentDocument,
    setEmploymentDocument,
  ] = useState(null);

  const [
    employmentDocumentError,
    setEmploymentDocumentError,
  ] = useState('');

  const [
    isLoadingEmploymentDocument,
    setIsLoadingEmploymentDocument,
  ] = useState(false);

  const [
    isDownloadingEmploymentDocument,
    setIsDownloadingEmploymentDocument,
  ] = useState(false);

  useEffect(() => {
    if (isPreview) {
      setEmploymentDocument(null);
      setEmploymentDocumentError('');
      return undefined;
    }

    let cancelled = false;

    const loadEmploymentDocument =
      async () => {
        setIsLoadingEmploymentDocument(
          true
        );

        setEmploymentDocumentError('');

        try {
          const accessToken =
            await getApplicantAccessToken();

          const response =
            await fetch(
              '/api/applicant/employment-document',
              {
                cache: 'no-store',
                headers: {
                  Authorization:
                    `Bearer ${accessToken}`,
                },
              }
            );

          const result =
            await response
              .json()
              .catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              result.error ||
                'Your employee agreement could not be loaded.'
            );
          }

          if (!cancelled) {
            setEmploymentDocument(
              result.document ||
              null
            );
          }
        } catch (error) {
          if (!cancelled) {
            setEmploymentDocumentError(
              error?.message ||
                'Your employee agreement could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setIsLoadingEmploymentDocument(
              false
            );
          }
        }
      };

    loadEmploymentDocument();

    return () => {
      cancelled = true;
    };
  }, [isPreview]);

  const downloadEmploymentDocument =
    async () => {
      if (
        !employmentDocument ||
        isPreview
      ) {
        return;
      }

      setIsDownloadingEmploymentDocument(
        true
      );

      setEmploymentDocumentError('');

      try {
        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            '/api/applicant/employment-document?download=1',
            {
              cache: 'no-store',
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
              },
            }
          );

        const result =
          await response
            .json()
            .catch(() => ({}));

        if (
          !response.ok ||
          !result.url
        ) {
          throw new Error(
            result.error ||
              'Your employee agreement could not be downloaded.'
          );
        }

        const link =
          document.createElement(
            'a'
          );

        link.href = result.url;

        link.rel =
          'noreferrer';

        link.download =
          result.filename ||
          employmentDocument.fileName ||
          'ApplyLoop-employee-agreement';

        document.body.appendChild(
          link
        );

        link.click();
        link.remove();
      } catch (error) {
        setEmploymentDocumentError(
          error?.message ||
            'Your employee agreement could not be downloaded.'
        );
      } finally {
        setIsDownloadingEmploymentDocument(
          false
        );
      }
    };

  const [saved, setSaved] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState('');
  const update = (key, value) => setProfile((current) => ({ ...current, [key]: value }));

  const handleNotificationChange = async (key, value) => {
    if (savingNotificationKey || isPreview) {
      return;
    }

    setSavingNotificationKey(key);

    if (key === 'emailNotifications') {
      setEmailNotifications(value);
    }

    try {
      const result = await updateProfile({
        [key]: value,
      });

      if (!result.success && key === 'emailNotifications') {
        setEmailNotifications(!value);
      }
    } finally {
      setSavingNotificationKey('');
    }
  };

  const handlePasswordChange = async () => {
    setPasswordStatus('');

    if (newPassword !== confirmPassword) {
      setPasswordStatus('New passwords do not match.');
      return;
    }

    const result = await changePassword({ currentPassword, newPassword });

    if (result.success) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus('Password updated successfully.');
      return;
    }

    setPasswordStatus(result.error);
  };

  return (
    <div className={styles.settingsPage}>
      <PageHeader
        title="Profile & Settings"
        subtitle="Manage your account and preferences"
        showHeading={false}
        showNotification={false}
      />
      <div className={styles.settingsAvatar}>
        <Avatar name={`${profile.firstName} ${profile.lastName}`} large />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
              {`${profile.firstName} ${profile.lastName}`.trim() || 'Applicant Profile'}
            </h2>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: '#eff6ff',
                color: '#1e50c3',
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              Applicant
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            {profile.email || 'ApplyLoop Workspace Account'}
          </p>
        </div>
      </div>
      <section className={styles.settingsSection}>
        <h3>Personal Information</h3>
        <div className={styles.settingsGrid}>
          <div className={styles.field}><label>First Name</label><input value={profile.firstName} onChange={(event) => update('firstName', event.target.value)} /></div>
          <div className={styles.field}><label>Last Name</label><input value={profile.lastName} onChange={(event) => update('lastName', event.target.value)} /></div>
          <div className={styles.field}><label>Email Address</label><input value={profile.email} readOnly title="Contact an ApplyLoop administrator to change your login email." /></div>
          <div className={styles.field}><label>Phone Number</label><input value={profile.phone} onChange={(event) => update('phone', event.target.value)} /></div>
          <div className={styles.field}><label>Country</label><input value={profile.country} onChange={(event) => update('country', event.target.value)} /></div>
          <div className={styles.field}><label>Timezone</label><input value={profile.timezone} onChange={(event) => update('timezone', event.target.value)} /></div>
        </div>
        <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={async () => {
              setSaved(false);

              const result = await updateProfile({
                name: `${profile.firstName} ${profile.lastName}`,
                phone: profile.phone,
                country: profile.country,
                timezone: profile.timezone,
              });

              if (result.success) {
                setSaved(true);
              }
            }}
          >
            <FiSave /> Save Changes
          </button>
          {saved && <span style={{ color: '#15803d', fontSize: 13, fontWeight: 600 }}>Profile saved.</span>}
        </div>
      </section>
      <section className={styles.settingsSection}>
        <h3>Security</h3>
        <div className={styles.settingsSingle}>
          <div className={styles.field}><label>Current Password</label><input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Enter current password" /></div>
          <div className={styles.field}><label>New Password</label><input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Enter new password" /></div>
          <div className={styles.field}><label>Confirm New Password</label><input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Confirm new password" /></div>
          <div>
            <button type="button" className={styles.primaryButton} onClick={handlePasswordChange}><FiLock /> Change Password</button>
            {passwordStatus && <p style={{ marginTop: 10, fontSize: 13, fontWeight: 600, color: passwordStatus === 'Password updated successfully.' ? '#15803d' : '#dc2626' }}>{passwordStatus}</p>}
          </div>
        </div>
      </section>
      <section className={styles.settingsSection}>
        <h3>Notification Preferences</h3>
        <div className={styles.settingRow}><div><strong>Email Notifications</strong><p>Important account and workflow updates will be sent to your email.</p></div><Toggle
          value={emailNotifications}
          onChange={(value) =>
            handleNotificationChange(
              'emailNotifications',
              value
            )
          }
          label="Email notifications"
          disabled={Boolean(
            savingNotificationKey
          )}
        /></div>
      </section>
      <section className={styles.settingsSection}>
        <h3>Company · ApplyLoop</h3>
        <div className={styles.accountAction}>
          <div>
            <strong style={{ display: 'block', color: '#0f172a', fontSize: 14 }}>
              Line Manager
            </strong>

            <span style={{ display: 'block', marginTop: 4, fontSize: 13, fontWeight: 600, color: '#334155' }}>
              {lineManager?.fullName || 'Not assigned yet'}
            </span>

            {lineManager?.email && (
              <span style={{ display: 'block', marginTop: 2, color: '#64748b', fontSize: 12 }}>
                {lineManager.email}
              </span>
            )}
          </div>

          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: lineManager ? '#eff6ff' : '#f1f5f9',
              color: lineManager ? '#1e50c3' : '#64748b',
              fontSize: 12,
              fontWeight: 700,
              textAlign: 'right',
            }}
          >
            {lineManager ? 'Chief Applicant' : 'Awaiting assignment'}
          </span>
        </div>
        <div className={styles.accountAction}>
          <div>
            <strong style={{ display: 'block', color: '#0f172a', fontSize: 14 }}>
              Non-Disclosure Agreement
            </strong>

            <span style={{ display: 'block', marginTop: 4, color: employmentDocument ? '#334155' : '#64748b', fontSize: 12, fontWeight: 500 }}>
              {isLoadingEmploymentDocument
                ? 'Checking agreement...'
                : employmentDocument
                  ? employmentDocument.fileName
                  : 'Not uploaded yet'}
            </span>

            {employmentDocumentError && (
              <span style={{ display: 'block', marginTop: 4, color: '#dc2626', fontSize: 12 }}>
                {employmentDocumentError}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={downloadEmploymentDocument}
            disabled={!employmentDocument || isDownloadingEmploymentDocument || isPreview}
            title={employmentDocument ? 'Download Agreement' : 'No agreement uploaded yet'}
            style={{
              opacity: employmentDocument && !isPreview ? 1 : 0.5,
              cursor: employmentDocument && !isPreview ? 'pointer' : 'not-allowed',
            }}
          >
            <FiDownload />
            <span>
              {isDownloadingEmploymentDocument
                ? 'Preparing...'
                : employmentDocument
                  ? 'Download Agreement'
                  : 'Not available'}
            </span>
          </button>
        </div>
        <div className={`${styles.accountAction} ${styles.accountDanger}`}>
          <span style={{ fontWeight: 600, color: '#0f172a' }}>Sign out of this account</span>
          <button type="button" onClick={logout}><FiLogOut /> Sign Out</button>
        </div>
      </section>
      <OrgChartPanel />
    </div>
  );
}

export default function ApplicantPortal() {
  const router = useRouter();
  const {
    user,
    logout,
  } = useAuth();

  const previewApplicantId =
    typeof router.query
      ?.previewApplicantId ===
    'string'
      ? router.query.previewApplicantId
      : '';

  const isApplicantPreview =
    Boolean(
      previewApplicantId &&
        [
          USER_ROLES.OWNER,
          USER_ROLES.ADMIN,
        ].includes(user?.role)
    );

  const [
    previewApplicant,
    setPreviewApplicant,
  ] = useState(null);
  const [
    isLoadingApplicantPreview,
    setIsLoadingApplicantPreview,
  ] = useState(false);
  const [
    applicantPreviewError,
    setApplicantPreviewError,
  ] = useState('');

  const parts = getParts(router);
  const section = parts[0] || 'dashboard';

  const metadata =
    ROLE_PAGE_META[
      USER_ROLES.APPLICANT
    ]?.[section] || [
      'Applicant Workspace',
      'Manage assigned Client work and Applications.',
    ];

  const applicantNavigation =
    (
      ROLE_NAVIGATION[
        USER_ROLES.APPLICANT
      ] || []
    ).map((item) => {
      const itemSection =
        item.href === '/applicant'
          ? 'dashboard'
          : String(item.href)
              .split('?')[0]
              .split('/')
              .filter(Boolean)
              .pop();

      return {
        ...item,
        section:
          itemSection ||
          'dashboard',
        href:
          isApplicantPreview
            ? `${item.href}?previewApplicantId=${encodeURIComponent(
                previewApplicantId
              )}`
            : item.href,
      };
    });

  const clientId = parts[1];
  const applicationId = parts[2] === 'applications' ? parts[3] : null;
  const [
    applications,
    setApplications,
  ] = useState([]);
  const [
    applicationSummary,
    setApplicationSummary,
  ] = useState({
    totalApplications: 0,
    persistedApplications: 0,
    historicalApplications: 0,
  });
  const [
    isLoadingApplications,
    setIsLoadingApplications,
  ] = useState(false);
  const [
    applicationsError,
    setApplicationsError,
  ] = useState('');
  const [
    assignedClients,
    setAssignedClients,
  ] = useState([]);
  const [
    applicantPerformance,
    setApplicantPerformance,
  ] = useState(
    EMPTY_APPLICANT_PERFORMANCE
  );
  const [
    applicantLeaderboard,
    setApplicantLeaderboard,
  ] = useState([]);
  const [
    clientFeedback,
    setClientFeedback,
  ] = useState([]);
  const [
    lineManager,
    setLineManager,
  ] = useState(null);
  const [
    isLoadingAssignedClients,
    setIsLoadingAssignedClients,
  ] = useState(false);
  const [
    clientRefreshTick,
    setClientRefreshTick,
  ] = useState(0);
  const [
    assignedClientsError,
    setAssignedClientsError,
  ] = useState('');
  const [toast, setToast] = useState('');
  const [
    isRecordingApplication,
    setIsRecordingApplication,
  ] = useState(false);
  const recordApplicationInFlight =
    useRef(false);

  useEffect(() => {
    if (
      !router.isReady ||
      !user?.role
    ) {
      return undefined;
    }

    if (
      user.role !==
        USER_ROLES.APPLICANT &&
      !isApplicantPreview
    ) {
      setAssignedClients([]);
      setApplicantPerformance(
        EMPTY_APPLICANT_PERFORMANCE
      );
      setApplicantLeaderboard([]);
      setClientFeedback([]);
      setLineManager(null);
      setAssignedClientsError('');
      return undefined;
    }

    let cancelled = false;

    const loadAssignedClients =
      async () => {
        setIsLoadingAssignedClients(
          true
        );
        setAssignedClientsError('');

        try {
          const accessToken =
            await getApplicantAccessToken();

          const endpoint =
            isApplicantPreview
              ? `/api/admin/applicants/${previewApplicantId}/assignments`
              : '/api/applicant/clients';

          const response =
            await fetch(
              endpoint,
              {
                cache: 'no-store',
                headers: {
                  Authorization:
                    `Bearer ${accessToken}`,
                },
              }
            );

          const result =
            await response
              .json()
              .catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              result.error ||
                'Assigned Clients could not be loaded.'
            );
          }

          const clientRows =
            isApplicantPreview
              ? (
                  result.clients ||
                  []
                ).filter(
                  (client) =>
                    client.isAssigned
                )
              : result.clients ||
                [];

          const feedbackRows =
            isApplicantPreview
              ? []
              : result.feedback || [];

          if (!cancelled) {
            setClientFeedback(
              feedbackRows
            );

            setApplicantLeaderboard(
              isApplicantPreview
                ? []
                : result.leaderboard ||
                    []
            );

            setLineManager(
              result.lineManager ||
                null
            );

            setApplicantPerformance({
              dailyTarget: Number(
                result.performance
                  ?.dailyTarget || 0
              ),
              completedTasks: Number(
                result.performance
                  ?.completedTasks || 0
              ),
              clientSatisfaction: Number(
                result.performance
                  ?.clientSatisfaction || 0
              ),
              ratingCount: Number(
                result.performance
                  ?.ratingCount || 0
              ),
              completionRate: Number(
                result.performance
                  ?.completionRate || 0
              ),
              monitoredWorkdays: Number(
                result.performance
                  ?.monitoredWorkdays || 0
              ),
              todayCompleted: Number(
                result.performance
                  ?.todayCompleted || 0
              ),
              todayCompletionRate: Number(
                result.performance
                  ?.todayCompletionRate || 0
              ),
            });

            setAssignedClients(
              clientRows.map(
                normalizeAssignedClient
              )
            );
          }
        } catch (error) {
          if (!cancelled) {
            setAssignedClients([]);
            setApplicantPerformance(
              EMPTY_APPLICANT_PERFORMANCE
            );
            setClientFeedback([]);
            setLineManager(null);
            setAssignedClientsError(
              error?.message ||
                'Assigned Clients could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setIsLoadingAssignedClients(
              false
            );
          }
        }
      };

    loadAssignedClients();

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        loadAssignedClients();
      }
    };

    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleWindowFocus);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleWindowFocus);
    };
  }, [
    isApplicantPreview,
    previewApplicantId,
    router.isReady,
    router.asPath,
    user?.role,
    clientRefreshTick,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      !user?.role
    ) {
      return undefined;
    }

    if (
      user.role !==
        USER_ROLES.APPLICANT &&
      !isApplicantPreview
    ) {
      setApplications([]);
      setApplicationSummary({
        totalApplications: 0,
        persistedApplications: 0,
        historicalApplications: 0,
      });
      setApplicationsError('');
      return undefined;
    }

    let cancelled = false;

    const loadApplications =
      async () => {
        setIsLoadingApplications(
          true
        );
        setApplicationsError('');

        try {
          const accessToken =
            await getApplicantAccessToken();

          const params = new URLSearchParams();
          if (isApplicantPreview) params.set('applicantId',previewApplicantId);
          if (applicationId) params.set('detailId',applicationId);
          else if (section !== 'performance') {
            params.set('view','tracker');
            params.set('size','1');
          }
          const query = '?' + params;

          const response =
            await fetch(
              `/api/applications${query}`,
              {
                headers: {
                  Authorization:
                    `Bearer ${accessToken}`,
                },
              }
            );

          const result =
            await response
              .json()
              .catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              result.error ||
                'Applications could not be loaded.'
            );
          }

          if (!cancelled) {
            const applicationRows =
              result.applications ||
              [];

            setApplications(
              applicationRows
            );

            setApplicationSummary(
              result.summary || {
                totalApplications:
                  applicationRows.length,
                persistedApplications:
                  applicationRows.length,
                historicalApplications:
                  0,
              }
            );
          }
        } catch (error) {
          if (!cancelled) {
            setApplications([]);
            setApplicationSummary({
              totalApplications: 0,
              persistedApplications: 0,
              historicalApplications: 0,
            });
            setApplicationsError(
              error?.message ||
                'Applications could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setIsLoadingApplications(
              false
            );
          }
        }
      };

    loadApplications();

    return () => {
      cancelled = true;
    };
  }, [
    applicationId,section,
    isApplicantPreview,
    previewApplicantId,
    router.isReady,
    user?.role,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      !user?.role
    ) {
      return;
    }

    if (
      user.role !==
        USER_ROLES.APPLICANT &&
      !isApplicantPreview
    ) {
      router.replace(
        getRoleHome(user.role)
      );
    }
  }, [
    isApplicantPreview,
    router,
    router.isReady,
    user?.role,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      !isApplicantPreview
    ) {
      setPreviewApplicant(null);
      setApplicantPreviewError('');
      return undefined;
    }

    let cancelled = false;

    const loadApplicantPreview =
      async () => {
        setIsLoadingApplicantPreview(
          true
        );
        setApplicantPreviewError('');

        try {
          const accessToken =
            await getApplicantAccessToken();

          const response = await fetch(
            '/api/admin/applicants',
            {
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
              },
            }
          );

          const result = await response
            .json()
            .catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              result.error ||
                'The Applicant preview could not be loaded.'
            );
          }

          const applicantRows =
            Array.isArray(result)
              ? result
              : result.applicants ||
                [];

          const selected =
            applicantRows.find(
              (applicantItem) =>
                applicantItem.id ===
                previewApplicantId
            );

          if (!selected) {
            throw new Error(
              'The Applicant could not be found.'
            );
          }

          if (!cancelled) {
            setPreviewApplicant(
              selected
            );
          }
        } catch (error) {
          if (!cancelled) {
            setApplicantPreviewError(
              error?.message ||
                'The Applicant preview could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setIsLoadingApplicantPreview(
              false
            );
          }
        }
      };

    loadApplicantPreview();

    return () => {
      cancelled = true;
    };
  }, [
    isApplicantPreview,
    previewApplicantId,
    router.isReady,
  ]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const visibleApplications =
    applications;

  const getApplicantRoute = (
    pathname
  ) =>
    isApplicantPreview
      ? {
          pathname,
          query: {
            previewApplicantId,
          },
        }
      : pathname;

  const changeApplication =
    async (id, patch) => {
      if (isApplicantPreview) {
        setToast(
          'Applicant preview is read-only.'
        );
        return;
      }

      try {
        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            `/api/applications/${id}`,
            {
              method: 'PATCH',
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
                'Content-Type':
                  'application/json',
              },
              body:
                JSON.stringify(
                  patch
                ),
            }
          );

        const result =
          await response
            .json()
            .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The Application could not be updated.'
          );
        }

        setApplications(
          (current) =>
            current.map(
              (item) =>
                item.id === id
                  ? {
                      ...item,
                      ...patch,
                    }
                  : item
            )
        );
      } catch (error) {
        setToast(
          error?.message ||
            'The Application could not be updated.'
        );
        return false;
      }
    };
  const openApplication = (application) => router.push(getApplicantRoute(`/applicant/clients/${application.clientId}/applications/${application.id}`));
  const openClient = (client) => router.push(getApplicantRoute(`/applicant/clients/${client.id}`));
  const selectedClient = assignedClients.find((client) => client.id === clientId);
  const selectedApplication = visibleApplications.find((application) => application.id === applicationId);

  const updateJobRequestStatus =
    async (
      requestId,
      status
    ) => {
      const accessToken =
        await getApplicantAccessToken();

      const response =
        await fetch(
          `/api/applicant/job-requests/${encodeURIComponent(
            requestId
          )}`,
          {
            method: 'PATCH',
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
              'Content-Type':
                'application/json',
            },
            body: JSON.stringify({
              status,
            }),
          }
        );

      const result =
        await response
          .json()
          .catch(() => ({}));

      if (!response.ok) {
        let message =
          result.error ||
          'The Client job request could not be updated.';

        if (response.status === 409) {
          try {
            const refreshResponse = await fetch('/api/applicant/clients', {
              cache: 'no-store',
              headers: {
                Authorization: 'Bearer ' + accessToken,
              },
            });

            const refreshed = await refreshResponse.json();

            if (!refreshResponse.ok || !Array.isArray(refreshed.clients)) {
              throw new Error('Refresh failed.');
            }

            setAssignedClients(
              refreshed.clients.map(normalizeAssignedClient)
            );
          } catch {
            message += ' Refresh the page to see the latest job-link status.';
          }
        }

        throw new Error(message);
      }

      const updated =
        result.request;

      if (updated) {
        setAssignedClients(
          (current) =>
            current.map(
              (client) => ({
                ...client,
                jobRequests:
                  Array.isArray(
                    client.jobRequests
                  )
                    ? client.jobRequests.map(
                        (request) =>
                          request.id ===
                          updated.id
                            ? {
                                ...request,
                                ...updated,
                              }
                            : request
                      )
                    : [],
              })
            )
        );
      }

      return updated;
    };

  const recordApplication =
    async (
      client,
      companyName,
      positionName,
      jobLocation,
      jobUrl,
      jobDescription,
      jobRequestId = '',
      tailoredResumeText = '',
      draftId = '',
      proofPayload = null
    ) => {
      const company =
        String(
          companyName || ''
        ).trim();

      const position =
        String(
          positionName || ''
        ).trim();

      const location =
        String(
          jobLocation || ''
        ).trim();

      const jobPostingUrl =
        String(
          jobUrl || ''
        ).trim();

      const description =
        String(
          jobDescription || ''
        ).trim();

      if (!company) {
        setToast(
          'Enter the company name.'
        );
        return;
      }

      if (!position) {
        setToast(
          'Enter the position.'
        );
        return;
      }

      if (!location) {
        setToast(
          'Enter the job location.'
        );
        return;
      }

      if (
        client.status !== 'active'
      ) {
        setToast(
          'Applications can only be recorded for active Clients.'
        );
        return;
      }

      if (
        Number(
          client.applications || 0
        ) >=
        Number(
          client.applicationLimit || 0
        )
      ) {
        setToast(
          'This Client has reached the application limit.'
        );
        return;
      }

      if (
        recordApplicationInFlight
          .current
      ) {
        return;
      }

      const preferences = [
        client.workType,
        client.employmentType,
      ]
        .map(
          (value) =>
            String(
              value || ''
            ).trim()
        )
        .filter(
          (value) =>
            value &&
            value.toLowerCase() !==
              'not provided'
        );

      const uniquePreferences = [
        ...new Set(preferences),
      ];

      recordApplicationInFlight
        .current = true;

      setIsRecordingApplication(
        true
      );

      try {
        const accessToken =
          await getApplicantAccessToken();

        const response =
          await fetch(
            '/api/applications',
            {
              method: 'POST',
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
                'Content-Type':
                  'application/json',
              },
              body: JSON.stringify({
                clientId:
                  client.id,
                company,
                position,
                location,
                reviewedAt: proofPayload?.reviewedAt,
                jobType: proofPayload?.jobType || undefined,
                status:
                  'Submitted',
                jobRequestId:
                  jobRequestId ||
                  undefined,
                draftId:
                  draftId ||
                  undefined,
                role:
                  position,
                preferences:
                  uniquePreferences,
                jobUrl:
                  jobPostingUrl,
                jobDetails:
                  description
                    ? [description]
                    : [],
                tailoredResumeText:
                  String(
                    tailoredResumeText ||
                      ''
                  ).trim() ||
                  undefined,
                proofSnapshotBase64:
                  proofPayload?.proofSnapshotBase64 || undefined,
                proofSnapshotName:
                  proofPayload?.proofSnapshotName || undefined,
                proofSnapshotMime:
                  proofPayload?.proofSnapshotMime || undefined,
                proofConfirmationNote:
                  proofPayload?.proofConfirmationNote || undefined,
              }),
            }
          );

        const result =
          await response
            .json()
            .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The Application could not be recorded.'
          );
        }

        if (result.application) {
          setApplications(
            (current) => [
              result.application,
              ...current,
            ]
          );

          setApplicationSummary(
            (current) => ({
              totalApplications:
                Number(
                  current
                    .totalApplications ||
                    0
                ) + 1,
              persistedApplications:
                Number(
                  current
                    .persistedApplications ||
                    0
                ) + 1,
              historicalApplications:
                Number(
                  current
                    .historicalApplications ||
                    0
                ),
            })
          );

          setAssignedClients(
            (current) =>
              current.map(
                (item) => {
                  if (
                    item.id !==
                    client.id
                  ) {
                    return item;
                  }

                  const applications =
                    Number(
                      item.applications ||
                        0
                    ) + 1;

                  const applicationLimit =
                    Number(
                      item.applicationLimit ||
                        0
                    );

                  const progress =
                    applicationLimit > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (
                              applications /
                              applicationLimit
                            ) * 100
                          )
                        )
                      : 0;

                  return {
                    ...item,
                    applications,
                    progress,
                    jobRequests:
                      jobRequestId &&
                      Array.isArray(
                        item.jobRequests
                      )
                        ? item.jobRequests.map(
                            (request) =>
                              request.id ===
                              jobRequestId
                                ? {
                                    ...request,
                                    status:
                                      'converted',
                                    convertedApplicationId:
                                      result
                                        .application
                                        .id,
                                    reviewedAt:
                                      new Date()
                                        .toISOString(),
                                  }
                                : request
                          )
                        : item.jobRequests,
                  };
                }
              )
          );
        }

        setToast(result.message || 'Application recorded.');
        return result;
      } catch (error) {
        setToast(
          error?.message ||
            'The Application could not be recorded.'
        );

        return false;
      } finally {
        recordApplicationInFlight
          .current = false;

        setIsRecordingApplication(
          false
        );
      }
    };

  let page;
  if (section === 'clients' && applicationId && selectedApplication) {
    const applicationClient =
      selectedClient ||
      assignedClients.find((item) => item.id === selectedApplication.clientId) ||
      null;
    page = (
      <ApplicationDetail
        application={selectedApplication}
        client={applicationClient}
        onBack={() => router.push(getApplicantRoute(`/applicant/clients/${selectedApplication.clientId}`))}
      />
    );
  } else if (section === 'clients' && selectedClient) {
    page = (
      <ClientDetail
        client={selectedClient}
        onBack={() =>
          router.push(
            getApplicantRoute(
              '/applicant/clients'
            )
          )
        }
        onRefresh={() =>
          setClientRefreshTick((tick) => tick + 1)
        }
        isRefreshing={isLoadingAssignedClients}
        showInternalNotes={
          isApplicantPreview
        }
      />
    );
  } else if (section === 'clients') {
    page = <ClientsPage clients={assignedClients} onOpenClient={openClient} />;
  } else if (section === 'job-links') {
    page = (
      <JobLinksPage
        clients={assignedClients}
        workshopHref={
          getApplicantRoute(
            '/applicant/workshop'
          )
        }
        onOpenApplication={
          openApplication
        }
      />
    );
  } else if (section === 'workshop') {
    page = (
      <ApplicantWorkshopWorkspace
        clients={assignedClients}
        applications={visibleApplications}
        onChangeRecord={changeApplication}
        onOpenApplication={openApplication}
        onRecordApplication={
          recordApplication
        }
        onUpdateJobRequest={
          updateJobRequestStatus
        }
        isPreview={
          isApplicantPreview
        }
        isRecordingApplication={
          isRecordingApplication
        }
      />
    );
  } else if (section === 'feedback') {
    page = (
      <FeedbackPage
        clientFeedback={
          clientFeedback
        }
        previewApplicantId={
          isApplicantPreview
            ? previewApplicantId
            : ''
        }
        isPreview={
          isApplicantPreview
        }
      />
    );
  } else if (section === 'performance') {
    page = (
      <PerformancePage
        applications={applications}
        clients={assignedClients}
        applicationTotal={
          Number(
            applicationSummary
              .totalApplications || 0
          )
        }
        performance={
          applicantPerformance
        }
        leaderboard={
          applicantLeaderboard
        }
      />
    );
  } else if (section === 'settings') {
    page = (
      <SettingsPage
        lineManager={lineManager}
        isPreview={
          isApplicantPreview
        }
      />
    );
  } else {
    page = <Dashboard
      clients={assignedClients}
      applications={visibleApplications}
      performance={
        applicantPerformance
      }
      applicationTotal={
        Number(
          applicationSummary
            .totalApplications || 0
        )
      }
      onChangeRecord={changeApplication}
      onOpenApplication={openApplication}
      readOnly={isApplicantPreview}
    />;
  }

  if (
    isLoadingAssignedClients &&
    assignedClients.length === 0
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
          <p className="mt-4 text-sm font-medium text-slate-600">
            Loading assigned Clients...
          </p>
        </div>
      </div>
    );
  }

  if (
    assignedClientsError &&
    !isApplicantPreview
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
        <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">
            Assigned Clients unavailable
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {assignedClientsError}
          </p>
        </div>
      </div>
    );
  }

  if (
    isLoadingApplications &&
    applications.length === 0
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
          <p className="mt-4 text-sm font-medium text-slate-600">
            Loading Applications...
          </p>
        </div>
      </div>
    );
  }

  if (applicationsError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
        <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">
            Applications unavailable
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {applicationsError}
          </p>
        </div>
      </div>
    );
  }

  if (
    isApplicantPreview &&
    isLoadingApplicantPreview &&
    !previewApplicant
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />

          <p className="mt-4 text-sm font-medium text-slate-600">
            Loading Applicant preview...
          </p>
        </div>
      </div>
    );
  }

  if (
    isApplicantPreview &&
    applicantPreviewError
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
        <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">
            Applicant preview unavailable
          </h1>

          <p className="mt-3 text-sm leading-6 text-slate-600">
            {applicantPreviewError}
          </p>

          <button
            type="button"
            onClick={() =>
              router.push(
                '/owner/applicants-management'
              )
            }
            className="mt-5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Back to Applicants Management
          </button>
        </div>
      </div>
    );
  }

  const applicantDisplayUser =
    isApplicantPreview &&
    previewApplicant
      ? {
          name:
            previewApplicant.fullName ||
            'Applicant',
          email:
            previewApplicant.email ||
            '',
        }
      : user;

  const exitApplicantPreview = () => {
    router.push(
      user?.role === USER_ROLES.ADMIN
        ? '/admin'
        : '/owner/applicants-management'
    );
  };

  return (
    <>
      <Head>
        <title>
          {metadata[0]} | ApplyLoop
        </title>

        <meta
          name="description"
          content={metadata[1]}
        />
      </Head>

      <WorkspaceShell
        navigation={
          applicantNavigation
        }
        activeSection={section}
        homeHref={
          isApplicantPreview
            ? `/applicant?previewApplicantId=${encodeURIComponent(
                previewApplicantId
              )}`
            : '/applicant'
        }
        title={metadata[0]}
        subtitle={metadata[1]}
        workspaceLabel="Applicant Workspace"
        roleLabel={
          isApplicantPreview
            ? 'Applicant Preview'
            : 'Applicant'
        }
        user={
          applicantDisplayUser
        }
        onLogout={
          isApplicantPreview
            ? undefined
            : logout
        }
        headerActions={
          isApplicantPreview ? (
            <button
              type="button"
              onClick={
                exitApplicantPreview
              }
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              <FiArrowLeft className="h-4 w-4" />
              Back to Applicants Management
            </button>
          ) : null
        }
      >
        {page}
      </WorkspaceShell>

      {toast && (
        <div
          className={
            styles.toast
          }
        >
          {toast}
        </div>
      )}
    </>
  );
}
