import NextImage from 'next/image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiArchive,
  FiAward,
  FiBarChart2,
  FiBriefcase,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiDownload,
  FiEdit3,
  FiExternalLink,
  FiFileText,
  FiLink,
  FiMessageCircle,
  FiMessageSquare,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiSend,
  FiStar,
  FiTarget,
  FiThumbsDown,
  FiThumbsUp,
  FiTrendingUp,
  FiUser,
  FiUserPlus,
  FiUsers,
  FiX,
  FiXCircle,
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
import ClientChangeFlagsBanner from '../../shared/components/ClientChangeFlagsBanner';
import ClientApplicantChatsOversight from '../../shared/components/ClientApplicantChatsOversight';
import ClientTailoredResumesPanel from '../../shared/components/ClientTailoredResumesPanel';
import StaffEscalationsBanner from '../../shared/components/StaffEscalationsBanner';
import OrgChartPanel from '../../shared/components/OrgChartPanel';
import TokenObservabilityPanel from '../../shared/components/TokenObservabilityPanel';
import ApplyLoopResumePreview from '../../shared/components/ApplyLoopResumePreview';
import DeployedPromptBadge from '../../shared/components/DeployedPromptBadge';
import WorkshopTabBar from '../../shared/components/WorkshopTabBar';
import UnifiedApplicationsTracker from '../../shared/components/UnifiedApplicationsTracker';
import OperationsWatchtowerPanel from '../../shared/components/OperationsWatchtowerPanel';
import ThreeLensScorecard from '../../shared/components/ThreeLensScorecard';
import { computeThreeLensScores } from '../../lib/ai/threeLensResumeScorer';
import {
  buildApplicantLeague,
  getMetricToneClass,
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
} from '../applicant/WorkshopIntelligencePanels';
import styles from './ChiefApplicantPortal.module.css';

const cn = (...values) => values.filter(Boolean).join(' ');

async function getChiefAccessToken() {
  const supabase =
    createClient();

  if (!supabase) {
    throw new Error(
      'The Supabase connection is unavailable.'
    );
  }

  const {
    data: { session },
    error,
  } =
    await supabase.auth.getSession();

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

const CLIENT_ASSIGNMENTS = [
  ['Olabanji David', 300, 20, '15/20', 75, 'Sarah Chen', 'On Track'],
  ['Maya Patel', 200, 12, '10/15', 67, 'John Smith', 'Attention'],
  ['Luis Garcia', 300, 25, '25/25', 100, 'Emma Zhang', 'Completed'],
  ['Amina Yusuf', 100, 8, '6/10', 20, 'David Lee', 'Behind'],
  ['Ethan Brown', 300, 30, '28/30', 93, 'Olivia Martinez', 'On Track'],
  ['Sophia Lee', 300, 25, '30/30', 100, 'Liam Johnson', 'Completed'],
  ['Michael Chen', 300, 18, '20/30', 67, 'Emma Wilson', 'Attention'],
  ['Isabella Garcia', 300, 29, '30/30', 97, 'Noah Davis', 'On Track'],
  ['Sofia Rossi', 200, 15, '13/15', 87, 'Liam Wilson', 'On Track'],
].map(([name, plan, target, progress, percent, applicant, status], index) => ({ id: `client-${index + 1}`, name, plan, target, progress, percent, applicant, status }));

const APPLICATIONS = [
  { id: 'APP-3421', client: 'TechCorp Inc.', applicant: 'Sarah Chen', resume: 'v2.3', cover: 'Standard Tech Cover Letter', status: 'Pending Review', role: 'Senior Software Engineer' },
  { id: 'APP-3418', client: 'MegaCorp', applicant: 'John Doe', resume: 'v1.8', cover: 'Product Management Template', status: 'Needs Revision', role: 'Product Manager' },
  { id: 'APP-3425', client: 'StartupXYZ', applicant: 'Emma Wilson', resume: 'v3.1', cover: 'Creative Design Cover', status: 'Approved', role: 'Product Designer' },
  { id: 'APP-3419', client: 'InnovateLtd', applicant: 'Michael Brown', resume: 'v2.0', cover: 'Data Analytics Standard', status: 'Pending Review', role: 'Data Analyst' },
];

const ESCALATIONS = [
  ['MegaCorp', 'John Doe', 'Overdue application - No progress', '2 days', 'High', '2026-05-18'],
  ['InnovateLtd', 'Michael Brown', 'Quality concerns raised by client', '-', 'Medium', '2026-05-19'],
  ['CloudSolutions', 'Lisa Anderson', 'Missed deadline - Client waiting', '1 days', 'High', '2026-05-19'],
].map(([client, applicant, issue, days, severity, date]) => ({ client, applicant, issue, days, severity, date }));

const FEEDBACK_ITEMS = [
  { id: 'APP-3421', company: 'TechCorp Inc.', applicant: 'Sarah Chen', state: 'Pending Action', tone: 'positive', message: 'Application is well-written but needs minor adjustments to the cover letter.' },
  { id: 'APP-3418', company: 'MegaCorp', applicant: 'John Doe', state: 'In Progress', tone: 'negative', message: 'Resume formatting needs improvement. Skills section unclear.' },
  { id: 'APP-3425', company: 'StartupXYZ', applicant: 'Emma Wilson', state: 'Approved', tone: 'positive', message: 'Excellent portfolio presentation. Ready for submission.' },
];

const APPROVAL_QUEUE = [
  { id: 'APP-3426', company: 'GlobalTech', applicant: 'Rachel Green', priority: 'High' },
  { id: 'APP-3427', company: 'DataDrive Inc.', applicant: 'Alex Johnson', priority: 'Medium' },
];

const WORKSHOP_CLIENT = {
  name: 'Olabanji David',
  role: 'Senior Product Designer',
  work: 'Remote',
  details: 'JobType: Full-time | Location: Remote | Salary: $140k - $170k | Industry: Technology | Role: DevOps Engineer | Experience: 6+ years | Skills: Kubernetes, Docker, AWS, Terraform',
};

function getSection(router) {
  const parts = router.query?.section;
  if (Array.isArray(parts) && parts.length) return parts[0];
  return 'dashboard';
}

function Avatar({ size = 'small' }) {
  return <NextImage width={128} height={128} src="/chief-applicant-avatar.png" alt="Team member" className={cn(styles.avatar, size === 'large' && styles.avatarLarge)} />;
}

function PageHeader({
  search = false,
  searchValue = '',
  onSearch,
  action,
}) {
  const hasTools =
    search ||
    Boolean(action);

  if (!hasTools) {
    return null;
  }

  return (
    <header
      className={cn(
        styles.pageHeader,
        styles.pageHeaderActionsOnly
      )}
    >
      <div className={styles.headerTools}>
        {search && (
          <label className={styles.search}>
            <FiSearch />

            <input
              value={searchValue}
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
    </header>
  );
}

function StatCard({ label, value, foot, icon: Icon }) {
  return (
    <div className={styles.statCard}>
      <div className={styles.statTop}><span>{label}</span>{Icon && <Icon />}</div>
      <strong>{value}</strong>
      {foot && <small>{foot}</small>}
    </div>
  );
}

function StatusPill({ children }) {
  const key = String(children).toLowerCase().replace(/\s+/g, '-');
  return <span className={cn(styles.status, styles[`status_${key}`])}>{children}</span>;
}

function Modal({ title, subtitle, open, onClose, children, footer, wide = false }) {
  if (!open) return null;
  return (
    <div className={styles.modalBackdrop} role="presentation" onMouseDown={onClose}>
      <section className={cn(styles.modal, wide && styles.modalWide)} role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
        <button className={styles.modalClose} aria-label="Close" onClick={onClose}><FiX /></button>
        <h2>{title}</h2>
        {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
        <div className={styles.modalBody}>{children}</div>
        {footer && <div className={styles.modalFooter}>{footer}</div>}
      </section>
    </div>
  );
}

function DashboardPage({
  data,
  isLoading,
  error,
}) {
  if (isLoading) {
    return (
      <section className={styles.largePanel}>
        <h2>Loading team dashboard...</h2>
        <p>
          Loading live supervision and
          performance data.
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className={styles.largePanel}>
        <h2>
          Dashboard could not be loaded
        </h2>

        <p>{error}</p>
      </section>
    );
  }

  const members =
    data?.members || [];

  const applicants =
    members.filter(
      (member) =>
        member.roleType ===
        'Applicant'
    );

  const linkers =
    members.filter(
      (member) =>
        member.roleType ===
        'Linker'
    );

  const activeWork =
    members.reduce(
      (total, member) =>
        total +
        Number(
          member.activeWork || 0
        ),
      0
    );

  const completedApplications =
    applicants.reduce(
      (total, member) =>
        total +
        Number(
          member.completedWork || 0
        ),
      0
    );

  const sourcedLinks =
    linkers.reduce(
      (total, member) =>
        total +
        Number(
          member.completedWork || 0
        ),
      0
    );

  const ratedWorkItems =
    members.reduce(
      (total, member) =>
        total +
        Number(
          member.ratingCount || 0
        ),
      0
    );

  const weightedRating =
    members.reduce(
      (total, member) =>
        total +
        (
          Number(
            member.qualityRating || 0
          ) *
          Number(
            member.ratingCount || 0
          )
        ),
      0
    );

  const teamRating =
    ratedWorkItems > 0
      ? weightedRating /
        ratedWorkItems
      : 0;

  const availablePersonnel =
    members.filter(
      (member) =>
        [
          'available',
          'active',
        ].includes(
          String(
            member.status ||
            member.accountStatus ||
            ''
          ).toLowerCase()
        )
    ).length;

  return (
    <>
      <StaffEscalationsBanner compact />
      <ClientChangeFlagsBanner compact />
      <div style={{ marginBottom: 16 }}>
        <ClientTailoredResumesPanel compact />
      </div>

      <div
        className={cn(
          styles.stats,
          styles.statsFive
        )}
      >
        <StatCard
          label="Team Members"
          value={members.length}
          foot={`${applicants.length} Applicant${
            applicants.length === 1
              ? ''
              : 's'
          } · ${linkers.length} Linker${
            linkers.length === 1
              ? ''
              : 's'
          }`}
          icon={FiUsers}
        />

        <StatCard
          label="Active Work"
          value={activeWork}
          foot="Current team workload"
          icon={FiBriefcase}
        />

        <StatCard
          label="Applications Completed"
          value={completedApplications}
          foot="Applicant completed work"
          icon={FiCheckCircle}
        />

        <StatCard
          label="Job Links Sourced"
          value={sourcedLinks}
          foot="Linker sourced opportunities"
          icon={FiLink}
        />

        <StatCard
          label="Team Client Rating"
          value={
            ratedWorkItems > 0
              ? `${teamRating.toFixed(
                  1
                )}/5.0`
              : '—'
          }
          foot={
            ratedWorkItems > 0
              ? `${ratedWorkItems} rated work item${
                  ratedWorkItems === 1
                    ? ''
                    : 's'
                }`
              : 'No rated work yet'
          }
          icon={FiStar}
        />
      </div>

      <div className={styles.dashboardSplit}>
        <section className={styles.panel}>
          <h2>Team Activity</h2>

          <div className={styles.activityList}>
            {members.map(
              (member) => (
                <div
                  className={
                    styles.activityRow
                  }
                  key={member.id}
                >
                  <div>
                    <p>
                      <strong>
                        {member.fullName}
                      </strong>{' '}
                      · {member.roleType}
                    </p>

                    <span>
                      {Number(
                        member.activeWork ||
                        0
                      )}{' '}
                      active ·{' '}
                      {Number(
                        member.completedWork ||
                        0
                      )}{' '}
                      {member.roleType ===
                      'Linker'
                        ? 'links sourced'
                        : 'completed'}
                    </span>
                  </div>
                </div>
              )
            )}

            {members.length === 0 && (
              <p>
                No personnel are assigned
                to you yet.
              </p>
            )}
          </div>
        </section>

        <section className={styles.panel}>
          <h2>Supervision Snapshot</h2>

          <div className={styles.activityList}>
            <div className={styles.activityRow}>
              <div>
                <p>
                  <strong>
                    Applicant Coverage
                  </strong>
                </p>

                <span>
                  {applicants.length}{' '}
                  assigned Applicant
                  {applicants.length === 1
                    ? ''
                    : 's'}
                </span>
              </div>
            </div>

            <div className={styles.activityRow}>
              <div>
                <p>
                  <strong>
                    Available Personnel
                  </strong>
                </p>

                <span>
                  {availablePersonnel} of{' '}
                  {members.length} currently
                  available / active
                </span>
              </div>
            </div>

            <div className={styles.activityRow}>
              <div>
                <p>
                  <strong>
                    Client-Rated Work
                  </strong>
                </p>

                <span>
                  {ratedWorkItems} work item
                  {ratedWorkItems === 1
                    ? ''
                    : 's'}{' '}
                  rated by Clients
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section
        className={cn(
          styles.panel,
          styles.applicationsPanel
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2>Applicant Ranking &amp; Performance League</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ranked by completion rate, interview conversion, and client rating for bonus eligibility.
            </p>
          </div>
        </div>

        <div className={styles.tableScroll}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Applicant</th>
                <th>League &amp; Bonus</th>
                <th>Points</th>
                <th>Status</th>
                <th>Completed</th>
                <th>Completion %</th>
                <th>Client Rating</th>
              </tr>
            </thead>

            <tbody>
              {buildApplicantLeague(
                members.map((m) => ({
                  ...m,
                  name: m.fullName,
                  completionRate: Number(m.completionRate || 0),
                  interviewConversion: Number(m.interviewRate || 0),
                  clientRating: Number(m.ratingCount || 0) > 0 ? Number(m.qualityRating || 0) : null,
                }))
              ).map((ranked) => {
                const ratingCount = Number(ranked.ratingCount || 0);
                return (
                  <tr key={ranked.id}>
                    <td>
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold ${
                          ranked.position === 1
                            ? 'bg-amber-100 text-amber-800'
                            : ranked.position === 2
                              ? 'bg-slate-200 text-slate-700'
                              : ranked.position === 3
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{ranked.position}
                      </span>
                    </td>
                    <td>
                      <strong>{ranked.fullName}</strong>
                      <small>{ranked.roleType}</small>
                    </td>
                    <td>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${ranked.league.badgeClass}`}
                      >
                        <FiAward className="h-3 w-3" />
                        {ranked.league.label}
                      </span>
                      <small className="block mt-0.5 text-[11px] text-slate-500">
                        {ranked.league.bonusLabel}
                      </small>
                    </td>
                    <td>
                      <strong className={`text-sm font-extrabold ${ranked.league.accentClass}`}>
                        {ranked.points}
                      </strong>
                      <small className="text-slate-400"> / 100</small>
                    </td>
                    <td>
                      <StatusPill>
                        {ranked.status || ranked.accountStatus || 'Unknown'}
                      </StatusPill>
                    </td>
                    <td>
                      <strong>{Number(ranked.completedWork || 0)}</strong>
                    </td>
                    <td>
                      <span className={`font-bold ${getMetricToneClass('completion', ranked.completionRate)}`}>
                        {ranked.completionRate}%
                      </span>
                    </td>
                    <td>
                      {ratingCount > 0
                        ? `${Number(ranked.qualityRating || 0).toFixed(1)}/5 (${ratingCount})`
                        : 'Not rated'}
                    </td>
                  </tr>
                );
              })}

              {members.length === 0 && (
                <tr>
                  <td colSpan="8">
                    No assigned applicants yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function TeamPage({
  data,
  isLoading,
  error,
}) {
  const [search, setSearch] =
    useState('');

  const [
    statsMember,
    setStatsMember,
  ] = useState(null);

  if (isLoading) {
    return (
      <section className={styles.largePanel}>
        <h2>Loading supervision team...</h2>
        <p>
          Loading Applicants and Linkers
          assigned to you.
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className={styles.largePanel}>
        <h2>
          Supervision team could not be loaded
        </h2>
        <p>{error}</p>
      </section>
    );
  }

  const members =
    data?.members || [];

  const summary =
    data?.summary || {};

  const query =
    search
      .trim()
      .toLowerCase();

  const rows =
    members.filter(
      (member) =>
        !query ||
        [
          member.fullName,
          member.email,
          member.roleType,
          member.status,
        ].some(
          (value) =>
            String(value || '')
              .toLowerCase()
              .includes(query)
        )
    );

  return (
    <>
      <PageHeader
        search
        searchValue={search}
        onSearch={setSearch}
      />

      <div className={styles.stats}>
        <StatCard
          label="Team Members"
          value={
            Number(
              summary.teamMembers ||
              0
            )
          }
          foot="Direct reports"
        />

        <StatCard
          label="Applicants"
          value={
            Number(
              summary.applicants ||
              0
            )
          }
          foot="Assigned Applicants"
        />

        <StatCard
          label="Linkers"
          value={
            Number(
              summary.linkers ||
              0
            )
          }
          foot="Assigned Linkers"
        />

        <StatCard
          label="Rated Work"
          value={
            Number(
              summary.ratedWorkItems ||
              0
            )
          }
          foot="Client-rated work items"
        />
      </div>

      <div className={styles.tableScroll}>
        <table
          className={cn(
            styles.dataTable,
            styles.teamTable
          )}
        >
          <thead>
            <tr>
              <th>Team Member</th>
              <th>Role</th>
              <th>Status</th>
              <th>Active Work</th>
              <th>Client Rating</th>
              <th>Completion Rate</th>
              <th>Details</th>
            </tr>
          </thead>

          <tbody>
            {rows.map(
              (member) => {
                const ratingCount =
                  Number(
                    member.ratingCount ||
                    0
                  );

                const qualityRating =
                  Number(
                    member.qualityRating ||
                    0
                  );

                const completionRate =
                  member.completionRate ===
                  null
                    ? null
                    : Number(
                        member
                          .completionRate ||
                          0
                      );

                return (
                  <tr key={member.id}>
                    <td>
                      <strong>
                        {member.fullName}
                      </strong>

                      <small>
                        {member.email ||
                          'No email available'}
                      </small>
                    </td>

                    <td>
                      <strong>
                        {member.roleType}
                      </strong>
                    </td>

                    <td>
                      <StatusPill>
                        {member.status ||
                          member.accountStatus ||
                          'Unknown'}
                      </StatusPill>
                    </td>

                    <td>
                      <span
                        className={
                          styles.taskCount
                        }
                      >
                        {Number(
                          member.activeWork ||
                          0
                        )}
                      </span>

                      <small>
                        {member.roleType ===
                        'Linker'
                          ? 'open job links'
                          : 'active tasks'}
                      </small>
                    </td>

                    <td>
                      {ratingCount > 0
                        ? `${qualityRating.toFixed(
                            1
                          )}/5 · ${ratingCount} rating${
                            ratingCount === 1
                              ? ''
                              : 's'
                          }`
                        : 'Not rated yet'}
                    </td>

                    <td>
                      {completionRate ===
                      null ? (
                        '—'
                      ) : (
                        <div
                          className={
                            styles
                              .completionCell
                          }
                        >
                          <strong>
                            {completionRate}%
                          </strong>

                          <span>
                            <i
                              style={{
                                width:
                                  `${Math.max(
                                    0,
                                    Math.min(
                                      100,
                                      completionRate
                                    )
                                  )}%`,
                              }}
                            />
                          </span>
                        </div>
                      )}
                    </td>

                    <td>
                      <div
                        className={
                          styles.actionGroup
                        }
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setStatsMember(
                              member
                            )
                          }
                        >
                          <FiBarChart2 />
                          Stats
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              }
            )}

            {rows.length === 0 && (
              <tr>
                <td colSpan="7">
                  No assigned personnel match
                  this view.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <PerformanceModal
        member={statsMember}
        onClose={() =>
          setStatsMember(null)
        }
      />
    </>
  );
}

function PerformanceModal({
  member,
  onClose,
}) {
  const ratingCount =
    Number(
      member?.ratingCount || 0
    );

  const qualityRating =
    Number(
      member?.qualityRating || 0
    );

  const completionRate =
    member?.completionRate === null ||
    member?.completionRate === undefined
      ? null
      : Number(
          member.completionRate || 0
        );

  return (
    <Modal
      open={Boolean(member)}
      onClose={onClose}
      title="Performance Statistics"
      subtitle={
        member
          ? `${member.fullName} · ${member.roleType}`
          : ''
      }
      wide
      footer={
        <button
          className={
            styles.secondaryButton
          }
          onClick={onClose}
        >
          Close
        </button>
      }
    >
      <div
        className={
          styles.performanceModalTitle
        }
      >
        <span>
          {String(
            member?.fullName ||
            'T'
          )
            .charAt(0)
            .toUpperCase()}
        </span>

        <div>
          <h3>
            {member?.fullName ||
              'Team Member'}
          </h3>

          <p>
            {member?.roleType ||
              'Personnel'}
          </p>
        </div>
      </div>

      <div
        className={
          styles.modalMetricGrid
        }
      >
        <div
          className={
            styles.modalMetricBlue
          }
        >
          <FiFileText />

          <span>
            Active Work
            <strong>
              {Number(
                member?.activeWork ||
                0
              )}
            </strong>
          </span>
        </div>

        <div
          className={
            styles.modalMetricGreen
          }
        >
          <FiCheckCircle />

          <span>
            Completed / Sourced
            <strong>
              {Number(
                member?.completedWork ||
                0
              )}
            </strong>
          </span>
        </div>

        <div
          className={
            styles.modalMetricOrange
          }
        >
          <FiAwardIcon />

          <span>
            Client Rating
            <strong>
              {ratingCount > 0
                ? `${qualityRating.toFixed(
                    1
                  )}/5`
                : 'Not rated'}
            </strong>
          </span>
        </div>

        <div
          className={
            styles.modalMetricPurple
          }
        >
          <FiStar />

          <span>
            Rated Work
            <strong>
              {ratingCount}
            </strong>
          </span>
        </div>
      </div>

      {completionRate !== null && (
        <div
          className={
            styles.modalProgress
          }
        >
          <ProgressLine
            label="Completion Rate"
            value={Math.max(
              0,
              Math.min(
                100,
                completionRate
              )
            )}
            color="blue"
          />
        </div>
      )}
    </Modal>
  );
}

function FiAwardIcon(props) { return <FiTarget {...props} />; }

function ProgressLine({ label, value, color = 'blue' }) {
  return <div className={styles.progressLine}><div><span>{label}</span><strong>{value}%</strong></div><span className={styles.progressTrack}><i className={styles[`progress_${color}`]} style={{ width: `${value}%` }} /></span></div>;
}

function MessageModal({ member, onClose }) {
  const [message, setMessage] = useState('');
  return <Modal open={Boolean(member)} onClose={onClose} title="Send Message" subtitle="Send a direct message to Sarah Chen" footer={<><button className={styles.secondaryButton} onClick={onClose}>Cancel</button><button className={styles.primaryButton} onClick={onClose}>Send Message <FiSend /></button></>}>
    <div className={styles.memberSummary}><Avatar size="large" /><div><strong>Sarah Chen</strong><span><i /> Available</span></div></div>
    <label className={styles.field}><span>Messages</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Type your message here..." /></label>
  </Modal>;
}

function AssignModal({ member, onClose }) {
  return <Modal open={Boolean(member)} onClose={onClose} title="Assign Clients" subtitle="Assign a client application to Sarah Chen" footer={<><button className={styles.secondaryButton} onClick={onClose}>Cancel</button><button className={styles.primaryButton} onClick={onClose}>Assign Task <FiCalendar /></button></>}>
    <div className={styles.assignSummary}><div className={styles.assignPerson}><Avatar size="large" /><div><strong>Sarah Chen</strong><span>Assign a client application to Sarah Chen</span></div></div><div className={styles.assignMetrics}><span>Completion<strong>94%</strong></span><span>On-Time<strong>96%</strong></span><span>Quality<strong>4.8/5.0</strong></span></div></div>
    <label className={styles.field}><span>Select Clients</span><select><option>Select a client</option><option>Olabanji David</option></select></label>
  </Modal>;
}

function ClientsPage() {
  const [search, setSearch] = useState('');
  const [clients, setClients] = useState([]);
  const [applicants, setApplicants] = useState([]);
  const [summary, setSummary] = useState({ totalClients: 0, assignedClients: 0, totalApplications: 0, avgCompletionRate: 0, highPriorityClients: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [assigningClient, setAssigningClient] = useState(null);
  const [targetApplicantId, setTargetApplicantId] = useState('');
  const [targetCount, setTargetCount] = useState(50);
  const [statusMessage, setStatusMessage] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/clients', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load client assignments.');
      setClients(data.clients || []);
      setApplicants(data.applicants || []);
      setSummary(data.summary || {});
    } catch (err) {
      setError(err.message || 'Unable to load client assignments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAssign = async (overrideClient = null, overrideSelf = false) => {
    const targetClient = overrideClient || assigningClient;
    const applicantChoice = overrideSelf ? 'self' : targetApplicantId;
    if (!targetClient || !applicantChoice) return;
    setStatusMessage('');
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/clients', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: targetClient.id,
          applicantId: applicantChoice,
          assignToSelf: overrideSelf || applicantChoice === 'self',
          targetApplications: Number(targetCount || 50),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Assignment failed.');
      setStatusMessage(data.message || `Assigned ${targetClient.name} successfully.`);
      setAssigningClient(null);
      await loadData();
    } catch (err) {
      setError(err.message || 'Assignment failed.');
    }
  };

  const handleUnassign = async (clientId, applicantId) => {
    setError('');
    setStatusMessage('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/clients', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, applicantId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not remove assignment.');
      setStatusMessage(data.message || 'Assignment removed.');
      await loadData();
    } catch (err) {
      setError(err.message || 'Could not remove assignment.');
    }
  };

  const rows = clients.filter((item) =>
    `${item.name} ${item.email} ${item.plan} ${(item.assignedApplicantNames || []).join(' ')}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return (
    <>
      <PageHeader search searchValue={search} onSearch={setSearch} />
      {error && <p className={styles.redText}>{error}</p>}
      {statusMessage && <p style={{ color: '#15803d', fontSize: 13, fontWeight: 600 }}>{statusMessage}</p>}
      <div className={styles.stats}>
        <StatCard label="Total Clients" value={summary.totalClients || 0} foot={`${summary.assignedClients || 0} assigned`} icon={FiFileText} />
        <StatCard label="Completed Apps" value={summary.totalApplications || 0} foot="Across active clients" icon={FiTarget} />
        <StatCard label="Avg Completion" value={`${summary.avgCompletionRate || 0}%`} foot="Overall progress" icon={FiTrendingUp} />
        <StatCard label="High Priority" value={summary.highPriorityClients || 0} foot="Priority accounts" icon={FiUsers} />
      </div>
      <section className={styles.clientsOverview}>
        <h2>Client Assignment Overview</h2>
        {loading ? (
          <p style={{ padding: 16 }}>Loading client assignments...</p>
        ) : (
          <div className={styles.tableScroll}>
            <table className={cn(styles.dataTable, styles.clientsTable)}>
              <thead>
                <tr>
                  <th>Client Name</th>
                  <th>Plan</th>
                  <th>Progress</th>
                  <th>Assigned Applicant(s)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td><strong>{item.name}</strong><small>{item.email}</small></td>
                    <td><span className={styles.plan}>{item.plan}</span></td>
                    <td>
                      <div className={styles.clientProgress}>
                        <div><span>{item.applicationsCompleted}/{item.applicationLimit}</span><span>{item.completionRate}%</span></div>
                        <span><i style={{ width: `${Math.min(100, item.completionRate)}%` }} /></span>
                      </div>
                    </td>
                    <td>
                      {item.assignments?.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {item.assignments.map((a) => (
                            <span
                              key={a.id || a.applicantId}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '3px 9px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                background: a.isSelf ? '#dcfce7' : '#eff6ff',
                                color: a.isSelf ? '#15803d' : '#1e50c3',
                              }}
                            >
                              {a.applicantName}
                              <button
                                type="button"
                                title="Remove assignment"
                                onClick={() => handleUnassign(item.id, a.applicantId)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  color: 'inherit',
                                  cursor: 'pointer',
                                  padding: 0,
                                  fontWeight: 700,
                                }}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Unassigned</span>
                      )}
                    </td>
                    <td><StatusPill>{item.status}</StatusPill></td>
                    <td>
                      <div className={styles.iconActions}>
                        <button
                          type="button"
                          title="Assign to Myself (Chief Applicant)"
                          onClick={() => handleAssign(item, true)}
                          style={{
                            width: 'auto',
                            padding: '4px 10px',
                            fontSize: 11,
                            fontWeight: 700,
                            background: item.assignedToSelf ? '#dcfce7' : '#eff6ff',
                            color: item.assignedToSelf ? '#15803d' : '#1e50c3',
                          }}
                        >
                          {item.assignedToSelf ? 'Assigned to Me ✓' : 'Assign to Me'}
                        </button>
                        <button
                          type="button"
                          aria-label="Assign to Applicant"
                          title="Assign to Applicant or Myself"
                          onClick={() => {
                            setAssigningClient(item);
                            setTargetApplicantId(applicants[0]?.id || 'self');
                            setTargetCount(50);
                          }}
                        >
                          <FiUserPlus />
                        </button>
                        <button type="button" aria-label="Refresh" onClick={loadData}>
                          <FiRefreshCw />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan="6">No clients match this search.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Modal
        open={Boolean(assigningClient)}
        onClose={() => setAssigningClient(null)}
        title={`Assign Client — ${assigningClient?.name || ''}`}
        subtitle="Assign this client to yourself (Chief Applicant) or a supervised applicant"
        footer={
          <>
            <button type="button" className={styles.secondaryButton} onClick={() => setAssigningClient(null)}>Cancel</button>
            <button type="button" className={styles.primaryButton} onClick={() => handleAssign()}>Assign Client</button>
          </>
        }
      >
        <label className={styles.field}>
          <span>Applicant</span>
          <select value={targetApplicantId} onChange={(e) => setTargetApplicantId(e.target.value)}>
            <option value="">Select applicant</option>
            {applicants.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.availability})</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Target Applications</span>
          <input type="number" min="1" value={targetCount} onChange={(e) => setTargetCount(e.target.value)} />
        </label>
      </Modal>
    </>
  );
}

function WorkshopPage() {
  const [clients, setClients] = useState([]);
  const [accessToken, setAccessToken] = useState('');
  const [maxProfiles, setMaxProfiles] = useState(DEFAULT_MAX_CONCURRENT_PROFILES);
  const [maxTabs, setMaxTabs] = useState(DEFAULT_MAX_OPEN_TABS);
  const [tabs, setTabs] = useState([
    {
      id: 'chief-ws-1',
      initialClientId: '',
      clientId: '',
      clientName: '',
      company: '',
      position: '',
      isBusy: false,
      statusLabel: '',
    },
  ]);
  const [activeTabId, setActiveTabId] = useState('chief-ws-1');
  const [tabNotice, setTabNotice] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getChiefAccessToken();
        if (active) setAccessToken(token);
        const [clientsRes, cfgRes] = await Promise.all([
          fetch('/api/chief-applicant/clients', {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/workshop/config', {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);
        const data = await clientsRes.json().catch(() => ({}));
        const cfg = await cfgRes.json().catch(() => null);
        if (active && clientsRes.ok) setClients(data.clients || []);
        if (active && cfgRes.ok && cfg) {
          if (cfg.maxConcurrentProfiles) setMaxProfiles(cfg.maxConcurrentProfiles);
          if (cfg.maxOpenTabs) setMaxTabs(cfg.maxOpenTabs);
        }
      } catch {
        // ignore
      }
    })();
    return () => { active = false; };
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
    const check = canOpenNewTab({ tabs, sameProfileClientId: clientId, maxProfiles, maxTabs });
    if (!check.allowed) {
      setTabNotice(check.reason);
      return;
    }
    const nextId = `chief-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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
    const check = canOpenNewTab({ tabs, sameProfileClientId: '', maxProfiles, maxTabs });
    if (!check.allowed) {
      setTabNotice(check.reason);
      return;
    }
    const nextId = `chief-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setTabNotice(
      activeProfileIds.length >= maxProfiles
        ? `You already have ${maxProfiles}/${maxProfiles} distinct profiles open. Pick an already-open profile or close a profile tab first.`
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
    <>
      <PageHeader />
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
      {tabs.map((tab) => (
        <div key={tab.id} style={{ display: tab.id === activeTabId ? 'block' : 'none' }}>
          <ChiefWorkshopTabInstance
            clients={clients}
            accessToken={accessToken}
            initialClientId={tab.initialClientId}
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
          />
        </div>
      ))}

      <UnifiedApplicationsTracker
        selectedClientId={tabs.find((t) => t.id === activeTabId)?.clientId || ''}
        selectedClientName={tabs.find((t) => t.id === activeTabId)?.clientName || ''}
        showClient
        title="Workshop Applications Tracker"
        subtitle="Recorded applications from the Workshop feed Client, Applicant, and Chief Applicant dashboards live."
        pageSize={8}
      />
    </>
  );
}

function ChiefWorkshopTabInstance({
  clients,
  accessToken: parentAccessToken,
  initialClientId = '',
  activeProfileIds = [],
  maxProfiles = DEFAULT_MAX_CONCURRENT_PROFILES,
  canSelectClient = null,
  onTabMetaChange = null,
}) {
  const [selected, setSelected] = useState(initialClientId || '');
  const [company, setCompany] = useState('');
  const [position, setPosition] = useState('');
  const [location, setLocation] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [tailoredResume, setTailoredResume] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewTab, setPreviewTab] = useState('template');
  const [atsAudit, setAtsAudit] = useState(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [clientInfo, setClientInfo] = useState({});
  const [accessToken, setAccessToken] = useState(parentAccessToken || '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (parentAccessToken) setAccessToken(parentAccessToken);
  }, [parentAccessToken]);

  const selectedClient = clients.find((c) => c.id === selected) || null;

  const runAutoAnalyze = async () => {
    if (!selected || jobDescription.trim().length < 50) return;
    setIsAnalyzing(true);
    setAnalysisError('');
    try {
      const token = await getChiefAccessToken();
      setAccessToken(token);
      const res = await fetch('/api/chief-applicant/workshop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selected,
          action: 'analyze',
          company,
          position,
          location,
          jobUrl,
          jobDescription,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not analyze job description.');
      setAnalysis(data);
      if (data.clientInfo) setClientInfo(data.clientInfo);
    } catch (err) {
      setAnalysisError(err.message || 'Could not analyze job description.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  useEffect(() => {
    if (!selected || jobDescription.trim().length < 50) {
      setAnalysis(null);
      setAnalysisError('');
      return undefined;
    }
    const timer = window.setTimeout(() => {
      runAutoAnalyze();
    }, 850);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, jobDescription, jobUrl, company, position, location]);

  const handleGenerateResume = async (mode = 'resume') => {
    if (!selected || jobDescription.trim().length < 40) {
      setError('Select a client and paste a job description first.');
      return;
    }
    setIsGenerating(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      setAccessToken(token);
      const res = await fetch('/api/chief-applicant/workshop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selected,
          action: mode,
          company,
          position,
          location,
          jobUrl,
          jobDescription,
          currentResumeText: tailoredResume,
          auditFeedback: mode === 'improve' ? { atsAudit } : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate tailored resume.');
      setTailoredResume(data.resumeText || '');
      if (data.clientInfo) setClientInfo(data.clientInfo);
      setPreviewTab('template');
    } catch (err) {
      setError(err.message || 'Could not generate tailored resume.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRunAudit = async () => {
    if (!selected || !tailoredResume.trim()) {
      setError('Generate a tailored resume before running the nit-picky audit.');
      return;
    }
    setIsAuditing(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      setAccessToken(token);
      const res = await fetch('/api/chief-applicant/workshop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selected,
          action: 'audit',
          company,
          position,
          location,
          jobDescription,
          currentResumeText: tailoredResume,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not run resume audit.');
      setAtsAudit(data.atsAudit || null);
    } catch (err) {
      setError(err.message || 'Could not run resume audit.');
    } finally {
      setIsAuditing(false);
    }
  };

  const isBusy = Boolean(isAnalyzing || isGenerating || isAuditing);
  const statusLabel = isGenerating
    ? 'Generating…'
    : isAuditing
      ? 'Auditing…'
      : isAnalyzing
        ? 'Analyzing…'
        : tailoredResume
          ? 'Ready'
          : company || position
            ? 'Draft'
            : '';

  useEffect(() => {
    if (typeof onTabMetaChange !== 'function') return;
    onTabMetaChange({
      clientId: selected,
      clientName: selectedClient?.name || '',
      company,
      position,
      isBusy,
      statusLabel,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, selectedClient?.name, company, position, isBusy, statusLabel]);

  return (
    <>
      <section className={styles.selectClientPanel}>
        <label className={styles.field}>
          <strong>Select Client</strong>
          <span>Client</span>
          <select
            value={selected}
            onChange={(event) => {
              const nextId = event.target.value;
              if (nextId && typeof canSelectClient === 'function') {
                const check = canSelectClient(nextId);
                if (!check.allowed) {
                  setError(check.reason || `Maximum of ${maxProfiles} concurrent client profiles reached.`);
                  return;
                }
              }
              setSelected(nextId);
              setAnalysis(null);
              setTailoredResume('');
              setAtsAudit(null);
              setError('');
            }}
          >
            <option value="">Select a client</option>
            {clients.map((c) => {
              const blockedByCap =
                activeProfileIds.length >= maxProfiles &&
                !activeProfileIds.includes(c.id) &&
                c.id !== selected;
              return (
                <option key={c.id} value={c.id} disabled={blockedByCap}>
                  {c.name} ({c.plan}){c.assignedToSelf ? ' — Assigned to Me' : ''}
                  {blockedByCap ? ` (Max ${maxProfiles} profiles open)` : ''}
                </option>
              );
            })}
          </select>
        </label>
        <DeployedPromptBadge
          clientId={selected}
          clientName={selectedClient?.name || ''}
        />
        {selectedClient && (
          <div className={styles.clientCard}>
            <Avatar size="large" />
            <div style={{ flex: 1 }}>
              <strong>{selectedClient.name}</strong>
              <span>{selectedClient.email} • {selectedClient.plan}</span>
              <p>
                {selectedClient.applicationsCompleted}/{selectedClient.applicationLimit} applications •{' '}
                {selectedClient.hasTailoredResume
                  ? 'Tailored Master Resume Ready'
                  : selectedClient.hasResume
                    ? 'Original Resume on File'
                    : 'No resume uploaded'}
              </p>
            </div>
            {selectedClient.tailoredResumeUrl && (
              <a
                href={selectedClient.tailoredResumeUrl}
                target="_blank"
                rel="noreferrer"
                className={styles.secondaryButton}
                style={{ textDecoration: 'none' }}
              >
                Tailored Resume Link ↗
              </a>
            )}
          </div>
        )}
      </section>
      {error && <p className={styles.redText}>{error}</p>}
      {!selected ? (
        <section className={styles.noClient}>
          <FiUser />
          <h2>No Client Selected</h2>
          <p>Select a client above to run auto job match, JD keyword decomposition, Prompt-Dept resume tailoring, and nit-picky rejection audit.</p>
        </section>
      ) : (
        <>
          <div className={styles.formGrid}>
            <label className={styles.field}><span>Company</span><input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g., Stripe" /></label>
            <label className={styles.field}><span>Role / Position</span><input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g., Compliance Manager" /></label>
            <label className={styles.field}><span>Location</span><input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g., Remote" /></label>
            <label className={styles.field}><span>Job Posting URL</span><div className={styles.urlField}><FiLink /><input value={jobUrl} onChange={(event) => setJobUrl(event.target.value)} placeholder="https://..." /></div></label>
          </div>
          <label className={styles.field}>
            <span>Job Description</span>
            <textarea
              className={styles.jobDescription}
              value={jobDescription}
              onChange={(event) => setJobDescription(event.target.value)}
              placeholder="Paste the full job description — Auto Match Scores & Ranked JD Keyword Decomposition will appear automatically..."
            />
          </label>

          <WorkshopMatchAndDecompPanel
            analysis={analysis}
            isAnalyzing={isAnalyzing}
            error={analysisError}
            onReanalyze={runAutoAnalyze}
            canAnalyze={Boolean(selected && jobDescription.trim().length >= 50)}
          />

          <section className={styles.generateBox} style={{ marginTop: 16 }}>
            <h2>Resume Tailoring &amp; Nit-Picky Audit</h2>
            <div className={styles.generateButtons}>
              <button
                type="button"
                className={styles.primaryButton}
                disabled={isGenerating || jobDescription.trim().length < 40}
                onClick={() => handleGenerateResume('resume')}
              >
                <FiFileText /> {isGenerating ? 'Tailoring...' : tailoredResume ? 'Regenerate Tailored Resume' : 'Generate Tailored Resume'}
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={isAuditing || !tailoredResume}
                onClick={handleRunAudit}
              >
                <FiTarget /> {isAuditing ? 'Auditing...' : atsAudit ? 'Audit Resume Again' : 'Run Assumed-Declined Audit'}
              </button>
            </div>
          </section>

          {atsAudit && (
            <div style={{ marginTop: 14 }}>
              <WorkshopNitPickyAuditPanel
                atsAudit={atsAudit}
                canImprove={!isGenerating && Boolean(tailoredResume)}
                onImprove={() => handleGenerateResume('improve')}
              />
            </div>
          )}

          {tailoredResume && (
            <section className={styles.largePanel} style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <h2 style={{ margin: 0 }}>Tailored Resume Preview</h2>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={previewTab === 'template' ? styles.primaryButton : styles.secondaryButton}
                    onClick={() => setPreviewTab('template')}
                  >
                    ApplyLoop Template Preview
                  </button>
                  <button
                    type="button"
                    className={previewTab === 'edit' ? styles.primaryButton : styles.secondaryButton}
                    onClick={() => setPreviewTab('edit')}
                  >
                    Edit Plain Text
                  </button>
                </div>
              </div>
              {Boolean(String(tailoredResume || '').trim()) && (() => {
                const liveBench = computeThreeLensScores({
                  resumeText: tailoredResume,
                  jobDescription,
                  company,
                  position,
                });
                return (
                  <div style={{ marginBottom: 14 }}>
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

              {previewTab === 'template' ? (
                <ApplyLoopResumePreview
                  resumeText={tailoredResume}
                  clientInfo={clientInfo}
                  accessToken={accessToken}
                  fileNameBase={`${selectedClient?.name || 'Client'}_${company || 'Company'}`
                    .replace(/[^\w\s-]+/g, '')
                    .trim()
                    .replace(/[\s-]+/g, '_')}
                />
              ) : (
                <textarea
                  rows={22}
                  value={tailoredResume}
                  onChange={(e) => setTailoredResume(e.target.value)}
                  style={{ width: '100%', padding: 14, borderRadius: 12, border: '1px solid #cbd5e1', fontSize: 13, lineHeight: 1.55 }}
                />
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

function ScoreCard({ label, value, text, tone, icon: Icon }) {
  return <div className={cn(styles.scoreCard, styles[`scoreCard_${tone}`])}><div><span>{label}</span><strong>{value}%</strong><p>{text}</p></div><Icon /></div>;
}

function ApplicationReviewPage() {
  const [search, setSearch] = useState('');
  const [applications, setApplications] = useState([]);
  const [teamMembers, setTeamMembers] = useState([]);
  const [summary, setSummary] = useState({ total: 0, submitted: 0, interviews: 0, waiting: 0 });
  const [selectedId, setSelectedId] = useState('');
  const [tab, setTab] = useState('resume');
  const [feedback, setFeedback] = useState('');
  const [reassignTarget, setReassignTarget] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadReview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/review', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load review queue.');
      const list = data.applications || [];
      setApplications(list);
      setTeamMembers(data.teamMembers || []);
      setSummary(data.summary || {});
      setSelectedId(current => list.some(row => row.id === current) ? current : list[0]?.id || '');
    } catch (err) {
      setError(err.message || 'Unable to load review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReview();
  }, [loadReview]);

  const rows = applications.filter((item) =>
    !search ||
    `${item.company} ${item.position} ${item.clientName} ${item.applicantName} ${item.status}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const currentPage = Math.min(page, pages);
  const visible = rows.slice((currentPage - 1) * 25, currentPage * 25);
  const selected = visible.find((item) => item.id === selectedId) || visible[0] || null;
  const previewId = selected?.id;
  const previewSourceType = selected?.sourceType;
  const [preview, setPreview] = useState(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  useEffect(() => {
    setFeedback('');
    setReassignTarget('');
  }, [previewId]);
  useEffect(() => {
    if (!previewId || loading) return undefined;
    let current = true;
    let createdObjectUrl = '';
    setPreview(null);
    setPdfUrl('');
    setPdfError('');
    setPdfLoading(previewSourceType === 'application');

    (async () => {
      const token = await getChiefAccessToken();
      const [metaRes, pdfRes] = await Promise.all([
        fetch('/api/chief-applicant/review?preview=' + encodeURIComponent(previewId), {
          headers: { Authorization: 'Bearer ' + token },
        }),
        previewSourceType === 'application'
          ? fetch(`/api/applications/${encodeURIComponent(previewId)}/resume-pdf`, {
              headers: { Authorization: 'Bearer ' + token },
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (metaRes.ok) {
        const data = await metaRes.json();
        if (current) {
          setPreview({
            id: previewId,
            request: data.request,
            text: data.text || 'No tailored resume stored.',
          });
        }
      } else if (current) {
        setPreview({ id: previewId, text: 'Could not load the resume metadata. Refresh to retry.' });
      }

      if (previewSourceType === 'application') {
        if (pdfRes && pdfRes.ok) {
          const blob = await pdfRes.blob();
          createdObjectUrl = URL.createObjectURL(blob);
          if (current) {
            setPdfUrl(createdObjectUrl);
          } else {
            URL.revokeObjectURL(createdObjectUrl);
          }
        } else if (current) {
          setPdfError('PDF preview unavailable for this application — showing formatted resume view.');
        }
      }
    })()
      .catch(() => {
        if (current) {
          setPreview({ id: previewId, text: 'Could not load the resume. Refresh to retry.' });
          setPdfError('Could not load PDF.');
        }
      })
      .finally(() => {
        if (current) setPdfLoading(false);
      });

    return () => {
      current = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [previewId, previewSourceType, loading]);

  const submitReviewAction = async (action) => {
    if (!selected) return;
    setNotice('');
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/review', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: selected.id,
          action,
          notes: feedback,
          targetApplicantUserId: reassignTarget,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      setNotice(data.message || 'Updated successfully.');
      setFeedback('');
      await loadReview();
    } catch (err) {
      setError(err.message || 'Action failed.');
    }
  };

  return (
    <>
      <PageHeader search searchValue={search} onSearch={value => { setSearch(value); setPage(1); }} />
      {error && <p className={styles.redText}>{error}</p>}
      {notice && <p style={{ color: '#15803d', fontSize: 13, fontWeight: 600 }}>{notice}</p>}
      <div className={styles.stats}>
        <StatCard label="Waiting / Review" value={summary.waiting || 0} foot="Needs follow-up" icon={FiFileText} />
        <StatCard label="Submitted" value={summary.submitted || 0} foot="Active submissions" icon={FiTarget} />
        <StatCard label="Interviews" value={summary.interviews || 0} foot="Client interviews" icon={FiTrendingUp} />
        <StatCard label="Total Applications" value={summary.total || 0} foot="In team queue" icon={FiUsers} />
      </div>
      <div className={styles.reviewLayout}>
        <section className={styles.reviewQueue}>
          <h2>Review queue</h2><p className="text-xs text-slate-500">Corrections first, then oldest pending items</p>
          {loading ? (
            <p style={{ padding: 16 }}>Loading applications...</p>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.dataTable}>
                <thead><tr><th>Company</th><th>Client</th><th>Applicant</th><th>Status</th></tr></thead>
                <tbody>
                  {visible.map((item) => (
                    <tr key={item.id} className={selected?.id === item.id ? styles.selectedRow : ''} onClick={() => setSelectedId(item.id)}>
                      <td><button type="button" onClick={() => setSelectedId(item.id)}><strong>{item.company}</strong></button><small>{item.position}</small></td>
                      <td>{item.clientName}</td>
                      <td>{item.applicantName}</td>
                      <td><StatusPill>{item.status}</StatusPill><small>{item.staffReview?.replaceAll('_', ' ')}</small></td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan="4">No applications found.</td></tr>}
                </tbody>
              </table>
              {pages > 1 && <nav aria-label="Review pages" className="flex items-center justify-between p-3">
                <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
                <span>{currentPage} / {pages}</span>
                <button disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</button>
              </nav>}
            </div>
          )}
        </section>
        <section className={styles.previewPanel}>
          {selected ? (
            <>
              <div className={styles.previewHead}>
                <div><h2>{selected.company} — {selected.position}</h2><p>{selected.clientName} • Submitted by {selected.applicantName}</p></div>
                <StatusPill>{selected.status}</StatusPill>
              </div>
              {selected.sourceType === 'application' && <p>Staff review · {selected.staffReview?.replaceAll('_',' ')} — Client · {selected.clientApproval?.replaceAll('_',' ')}</p>}
              {preview?.id === previewId && preview?.request && (
                <aside className="my-3 whitespace-pre-wrap break-words rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                  <strong className="block">Client requested changes</strong>
                  {preview.request}
                </aside>
              )}
              <div className={styles.previewTabs}>
                <button type="button" className={tab === 'resume' ? styles.tabActive : ''} onClick={() => setTab('resume')}><FiFileText /> Tailored Resume (PDF)</button>
                <button type="button" className={tab === 'feedback' ? styles.tabActive : ''} onClick={() => setTab('feedback')}><FiMessageSquare /> Notes &amp; Link</button>
              </div>
              {tab === 'resume' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
                    <span className="font-semibold text-slate-700 truncate">
                      {`${(selected.company || 'Tailored_Resume').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`}
                    </span>
                    <div className="flex items-center gap-2">
                      {pdfUrl && (
                        <>
                          <a
                            href={pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <FiExternalLink className="h-3.5 w-3.5" />
                            Open PDF
                          </a>
                          <a
                            href={pdfUrl}
                            download={`${(selected.company || 'Resume').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1E50C3] px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            <FiDownload className="h-3.5 w-3.5" />
                            Download PDF
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  {pdfLoading ? (
                    <div className="flex h-[540px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      Rendering tailored resume PDF…
                    </div>
                  ) : pdfUrl ? (
                    <iframe
                      title={`Tailored Resume PDF — ${selected.company}`}
                      src={`${pdfUrl}#toolbar=1&view=FitH`}
                      className="h-[620px] w-full rounded-xl border border-slate-200 bg-white shadow-xs"
                    />
                  ) : (
                    <div className="space-y-2">
                      {pdfError && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                          {pdfError}
                        </p>
                      )}
                      {preview?.id === previewId ? (
                        <div className="max-h-[620px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4">
                          <ApplyLoopResumePreview
                            resumeText={preview.text}
                            clientInfo={{ fullName: selected.clientName }}
                          />
                        </div>
                      ) : (
                        <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                          Loading resume…
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2.5 text-slate-700">
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Job URL</span>
                    {selected.jobUrl ? (
                      <a href={selected.jobUrl} target="_blank" rel="noreferrer" className="text-blue-600 underline break-all">
                        {selected.jobUrl}
                      </a>
                    ) : (
                      <span>Not recorded</span>
                    )}
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Location</span>
                    <span>{selected.location || 'Not recorded'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Latest Feedback</span>
                    <p className="whitespace-pre-wrap">{selected.feedback || 'None'}</p>
                  </div>
                </div>
              )}
              <hr />
              <label className={styles.field}>
                <strong>{selected.staffReview === 'changes_requested' ? 'Resolution required for approval' : 'Review notes'}</strong>
                {selected.staffReview !== 'approved' && selected.clientApproval === 'changes_requested' && <span>Approving shares your resolution with the client. Request approval again after resolving the issue.</span>}
                <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="Enter your review comments..." />
              </label>
              {selected.sourceType === 'application' && teamMembers.length > 0 && (
                <label className={styles.field}>
                  <span>Reassign To Applicant (optional)</span>
                  <select value={reassignTarget} onChange={(e) => setReassignTarget(e.target.value)}>
                    <option value="">Keep current applicant</option>
                    {teamMembers.filter(m => m.userId !== selected.applicantUserId && m.clients?.includes(selected.clientId)).map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                  </select>
                </label>
              )}
              <div className={styles.reviewActions}>
                {selected.staffReview !== 'approved' && <button type="button" className={styles.primaryButton} onClick={() => submitReviewAction('approve')}><FiCheckCircle /> {selected.sourceType === 'draft' ? 'Mark ready' : 'Approve staff review'}</button>}
                {selected.staffReview === 'approved' && ['not_required','changes_requested'].includes(selected.clientApproval) &&
                  <button type="button" className={styles.secondaryButton} onClick={() => submitReviewAction('request_client')}>Request client approval</button>}
                <button type="button" className={styles.secondaryButton} onClick={() => submitReviewAction('request_revision')}><FiEdit3 /> Request Revision</button>
                <button type="button" className={styles.secondaryButton} onClick={() => submitReviewAction('add_feedback')}><FiMessageSquare /> Add Feedback</button>
                <button
                  type="button"
                  onClick={() => submitReviewAction('escalate')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '9px 14px',
                    borderRadius: 10,
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#b91c1c',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <FiAlertTriangle /> Escalate to Staff
                </button>
                {selected.sourceType === 'application' && reassignTarget && (
                  <button type="button" className={styles.linkButton} onClick={() => submitReviewAction('reassign')}><FiUsers /> Reassign</button>
                )}
              </div>
            </>
          ) : (
            <p style={{ padding: 20 }}>Select an application from the queue to review it.</p>
          )}
        </section>
      </div>
    </>
  );
}

function DeadlinesPage() {
  const [escalations, setEscalations] = useState([]);
  const [deadlines, setDeadlines] = useState([]);
  const [summary, setSummary] = useState({ openEscalations: 0, atRiskDeadlines: 0, resolvedCount: 0 });
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Deadline / SLA');
  const [newSeverity, setNewSeverity] = useState('high');
  const [newDueDate, setNewDueDate] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadDeadlines = async () => {
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/deadlines', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load deadlines.');
      setEscalations(data.escalations || []);
      setDeadlines(data.deadlines || []);
      setSummary(data.summary || {});
    } catch (err) {
      setError(err.message || 'Unable to load deadlines.');
    }
  };

  useEffect(() => {
    loadDeadlines();
  }, []);

  const createEscalation = async () => {
    if (!newTitle.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      const prefixedTitle = newTitle.trim().startsWith('[')
        ? newTitle.trim()
        : `[${newCategory}] ${newTitle.trim()}`;
      const res = await fetch('/api/chief-applicant/deadlines', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: prefixedTitle,
          description: newDescription.trim() || null,
          severity: newSeverity,
          dueDate: newDueDate || null,
        }),
      });
      if (!res.ok) throw new Error('Unable to create escalation.');
      setNewTitle('');
      setNewDescription('');
      setNewDueDate('');
      await loadDeadlines();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const updateEscalationStatus = async (id, status) => {
    try {
      const token = await getChiefAccessToken();
      await fetch('/api/chief-applicant/deadlines', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      await loadDeadlines();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <>
      <PageHeader />
      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}
      <div className={cn(styles.stats, styles.statsThree)}>
        <StatCard label="Active Escalations" value={summary.openEscalations || 0} foot="Requiring attention" icon={FiFileText} />
        <StatCard label="Upcoming Deadlines" value={deadlines.length} foot="Client billing periods" icon={FiTarget} />
        <StatCard label="At Risk" value={summary.atRiskDeadlines || 0} foot="Behind target or grace" icon={FiTrendingUp} />
      </div>

      {/* Crisp, tightly aligned Escalation Form (zero wasted real estate) */}
      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-950">Log New Escalation</h2>
            <p className="text-xs text-slate-500">
              Visible to Chief Applicant, Admin, Operations, Audit, and Owner — strictly hidden from Clients.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <label className="block md:col-span-5">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Issue / Escalation</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Describe deadline risk, chat flag, or escalation..."
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-500"
            />
          </label>

          <label className="block md:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Category</span>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500"
            >
              <option value="Deadline / SLA">Deadline / SLA</option>
              <option value="Chat Flag">Chat / Comms</option>
              <option value="Client Dissatisfaction">Client Risk</option>
              <option value="Resume Quality">Resume Quality</option>
              <option value="Other">Other</option>
            </select>
          </label>

          <label className="block md:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Severity</span>
            <select
              value={newSeverity}
              onChange={(e) => setNewSeverity(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>

          <label className="block md:col-span-3">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Due Date</span>
            <input
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500"
            />
          </label>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-12 md:items-center">
          <div className="md:col-span-9">
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Optional context, client name, or recommended next step..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-xs text-slate-800 outline-none transition focus:border-blue-500 focus:bg-white"
            />
          </div>
          <div className="md:col-span-3 flex md:justify-end">
            <button
              type="button"
              disabled={submitting || !newTitle.trim()}
              onClick={createEscalation}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#1E50C3] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50 md:w-auto md:min-w-[160px]"
            >
              <FiAlertTriangle className="h-4 w-4" />
              {submitting ? 'Logging…' : 'Add Escalation'}
            </button>
          </div>
        </div>
      </section>

      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-950">Active &amp; Recent Escalations</h2>
          <span className="text-xs text-slate-500">{escalations.length} logged</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-4 pr-4">Issue</th>
                <th className="px-3 py-3 w-28">Severity</th>
                <th className="px-3 py-3 w-32">Due Date</th>
                <th className="px-3 py-3 w-36">Status</th>
                <th className="py-3 pl-3 pr-4 w-40 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {escalations.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="py-3.5 pl-4 pr-4">
                    <p className="font-semibold text-slate-900">{item.title}</p>
                    {item.description && (
                      <p className="mt-0.5 text-xs text-slate-500 line-clamp-2">{item.description}</p>
                    )}
                  </td>
                  <td className="px-3 py-3.5">
                    <StatusPill>{item.severity}</StatusPill>
                  </td>
                  <td className="px-3 py-3.5 text-xs text-slate-600">{item.dueDate || '—'}</td>
                  <td className="px-3 py-3.5">
                    <StatusPill>{item.status?.replaceAll('_', ' ')}</StatusPill>
                  </td>
                  <td className="py-3.5 pl-3 pr-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        title="Mark Resolved"
                        onClick={() => updateEscalationStatus(item.id, 'resolved')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <FiCheckCircle className="h-3.5 w-3.5" />
                        Resolve
                      </button>
                      <button
                        type="button"
                        title="Escalate to Owner"
                        onClick={() => updateEscalationStatus(item.id, 'escalated_to_owner')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <FiAlertTriangle className="h-3.5 w-3.5" />
                        Owner
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {escalations.length === 0 && (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-xs text-slate-400">
                    No active escalations logged.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-950">Upcoming Client Deadlines</h2>
          <span className="text-xs text-slate-500">{deadlines.length} client periods</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-4 pr-4">Client</th>
                <th className="px-3 py-3">Plan</th>
                <th className="px-3 py-3">Period End</th>
                <th className="px-3 py-3">Progress</th>
                <th className="py-3 pl-3 pr-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deadlines.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="py-3.5 pl-4 pr-4 font-semibold text-slate-900">{item.clientName}</td>
                  <td className="px-3 py-3.5 capitalize text-slate-700">{item.plan}</td>
                  <td className="px-3 py-3.5 text-xs text-slate-600">{item.dueDate || '—'}</td>
                  <td className="px-3 py-3.5 font-medium text-slate-800">{item.progress}</td>
                  <td className="py-3.5 pl-3 pr-4 text-right">
                    <StatusPill>{item.atRisk ? 'At Risk' : 'On Track'}</StatusPill>
                  </td>
                </tr>
              ))}
              {deadlines.length === 0 && (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-xs text-slate-400">
                    No upcoming deadlines found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function FeedbackPage() {
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [summary, setSummary] = useState({ totalFeedback: 0, pendingApprovals: 0, approvedCount: 0 });
  const [notesById, setNotesById] = useState({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadFeedback = async () => {
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/feedback', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load feedback.');
      setFeedbackItems(data.feedbackItems || []);
      setApprovals(data.approvals || []);
      setSummary(data.summary || {});
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadFeedback();
  }, []);

  const handleAction = async (applicationId, action, keyId) => {
    setNotice('');
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/feedback', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId, action, notes: notesById[keyId] || '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      setNotice(data.message || 'Done.');
      setNotesById((prev) => ({ ...prev, [keyId]: '' }));
      await loadFeedback();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <>
      <PageHeader />
      <StaffEscalationsBanner compact />
      {error && <p className={styles.redText}>{error}</p>}
      {notice && <p style={{ color: '#15803d', fontSize: 13, fontWeight: 600 }}>{notice}</p>}
      <div className={cn(styles.stats, styles.statsThree)}>
        <StatCard label="Client Feedback" value={summary.totalFeedback || 0} foot="Messages received" icon={FiFileText} />
        <StatCard label="Awaiting Approval" value={summary.pendingApprovals || 0} foot="Pending review" icon={FiTarget} />
        <StatCard label="Client Approved" value={summary.approvedCount || 0} foot="Confirmed applications" icon={FiTrendingUp} />
      </div>
      <section className={styles.largePanel}>
        <h2>Client Feedback</h2><p>Latest 60 client messages</p>
        <div className={styles.feedbackList}>
          {feedbackItems.map((item) => (
            <article className={styles.feedbackCard} key={item.id}>
              <div className={styles.feedbackTop}>
                <div><strong>{item.company}</strong> <StatusPill>{item.senderRole}</StatusPill><p>{item.position} • {item.senderName}</p></div>
              </div>
              <p>{item.body}</p>
              <textarea
                placeholder="Write a response, forward note, or escalation reason..."
                value={notesById[item.id] || ''}
                onChange={(e) => setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))}
              />
              <div className={styles.feedbackFoot}>
                <small>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</small>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" className={styles.secondaryButton} onClick={() => handleAction(item.applicationId, 'respond', item.id)}>Respond to Client</button>
                  <button type="button" className={styles.linkButton} onClick={() => handleAction(item.applicationId, 'forward', item.id)}>Forward to Applicant</button>
                  <button
                    type="button"
                    onClick={() => handleAction(item.applicationId, 'escalate', item.id)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      border: '1px solid #fecaca',
                      background: '#fef2f2',
                      color: '#b91c1c',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Escalate (Staff Only)
                  </button>
                </div>
              </div>
            </article>
          ))}
          {feedbackItems.length === 0 && <p>No client feedback messages yet.</p>}
        </div>
      </section>
      <div style={{ marginTop: 20 }}>
        <ClientApplicantChatsOversight
          title="Client ↔ Applicant Conversations"
          subtitle="Monitor live messages exchanged between Clients and your Applicant team."
        />
      </div>
      <section className={styles.largePanel}>
        <h2>Recent approvals</h2><p>Latest 100 submissions. Open Application Review to search all work.</p>
        <div className={styles.approvalList}>
          {approvals.map((item) => (
            <article className={styles.approvalCard} key={item.id}>
              <div className={styles.approvalHead}>
                <div><strong>{item.company} — {item.position}</strong> <StatusPill>Staff · {item.staffReview?.replaceAll('_',' ')}</StatusPill> <StatusPill>Client · {item.approvalStatus?.replaceAll('_',' ')}</StatusPill><p>{item.clientName} • {item.applicantName}</p></div>
                <small>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</small>
              </div>
              <textarea
                placeholder={item.staffReview !== 'approved' && item.approvalStatus === 'changes_requested' ? 'Explain the resolution. Approving shares it with the client.' : 'Add approval notes…'}
                value={notesById[item.id] || ''}
                onChange={(e) => setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))}
              />
              <div>
                {item.staffReview !== 'approved' && <button type="button" className={styles.primaryButton} onClick={() => handleAction(item.id, 'approve', item.id)}><FiSave /> Approve staff review</button>}
                {item.staffReview === 'approved' && ['not_required','changes_requested'].includes(item.approvalStatus) &&
                  <button type="button" className={styles.secondaryButton} onClick={() => handleAction(item.id, 'request_client', item.id)}>Request client approval</button>}
                <button type="button" className={styles.secondaryButton} onClick={() => handleAction(item.id, 'request_changes', item.id)}><FiX /> Request Changes</button>
              </div>
            </article>
          ))}
          {approvals.length === 0 && <p>No applications in the approval queue.</p>}
        </div>
      </section>
    </>
  );
}

function PerformancePage() {
  const [analytics, setAnalytics] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = async () => {
    setIsLoading(true);
    setError('');
    try {
      const token = await getChiefAccessToken();
      const res = await fetch('/api/chief-applicant/analytics', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to load performance analytics.');
      setAnalytics(json);
    } catch (err) {
      setError(err?.message || 'Unable to load performance analytics.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  if (isLoading) {
    return (
      <section className={styles.largePanel}>
        <h2>Loading team performance analytics...</h2>
      </section>
    );
  }

  if (error) {
    return (
      <section className={styles.largePanel}>
        <h2>Team performance could not be loaded</h2>
        <p>{error}</p>
      </section>
    );
  }

  const summary = analytics?.summary || {};
  const members = analytics?.members || [];
  const clientRows = analytics?.clients || [];

  return (
    <>
      <PageHeader
        action={
          <button type="button" className={styles.secondaryButton} onClick={loadAnalytics}>
            <FiRefreshCw /> Refresh Analytics
          </button>
        }
      />

      <div className={styles.stats}>
        <StatCard
          label="Team Members"
          value={summary.teamMembers || 0}
          foot={`${summary.totalClients || 0} active clients`}
          icon={FiUsers}
        />
        <StatCard
          label="Applications Submitted"
          value={summary.totalApplications || 0}
          foot={`${summary.quotaUtilization || 0}% of ${summary.totalQuota || 0} quota`}
          icon={FiFileText}
        />
        <StatCard
          label="Interviews / Conversion"
          value={`${summary.totalInterviews || 0} (${summary.interviewConversion || 0}%)`}
          foot="Client interview rate"
          icon={FiStar}
        />
        <StatCard
          label="Avg Completion / Escalations"
          value={`${summary.avgCompletionRate || 0}%`}
          foot={`${summary.openEscalations || 0} open escalations`}
          icon={FiTrendingUp}
        />
      </div>

      <section className={styles.largePanel}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2>Applicant Ranking &amp; Performance League</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live ranking across your applicants with League Divisions, Bonus Tiers, and color-coded KPIs.
            </p>
          </div>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Applicant</th>
                <th>League &amp; Bonus</th>
                <th>Points</th>
                <th>Clients</th>
                <th>Daily Target</th>
                <th>Submitted</th>
                <th>Interviews</th>
                <th>Rating</th>
                <th>Completion</th>
              </tr>
            </thead>
            <tbody>
              {buildApplicantLeague(
                members.map((m) => ({
                  ...m,
                  name: m.fullName,
                  completionRate: Number(m.completionRate || 0),
                  interviewConversion: Number(m.interviewRate || 0),
                  clientRating: Number(m.ratingCount || 0) > 0 ? Number(m.qualityRating || 0) : null,
                }))
              ).map((member) => (
                <tr key={member.id}>
                  <td>
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold ${
                        member.position === 1
                          ? 'bg-amber-100 text-amber-800'
                          : member.position === 2
                            ? 'bg-slate-200 text-slate-700'
                            : member.position === 3
                              ? 'bg-orange-100 text-orange-800'
                              : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      #{member.position}
                    </span>
                  </td>
                  <td>
                    <strong>{member.fullName}</strong>
                    <small>{member.email}</small>
                  </td>
                  <td>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${member.league.badgeClass}`}
                    >
                      <FiAward className="h-3 w-3" />
                      {member.league.label}
                    </span>
                    <small className="block mt-0.5 text-[11px] text-slate-500">
                      {member.league.bonusLabel}
                    </small>
                  </td>
                  <td>
                    <strong className={`text-sm font-extrabold ${member.league.accentClass}`}>
                      {member.points}
                    </strong>
                    <small className="text-slate-400"> / 100</small>
                  </td>
                  <td>{member.assignedClientCount}</td>
                  <td>{member.dailyTarget}/day</td>
                  <td><strong>{member.completedWork}</strong></td>
                  <td>
                    <span className={`font-bold ${getMetricToneClass('conversion', member.interviewRate)}`}>
                      {member.interviews} ({member.interviewRate}%)
                    </span>
                  </td>
                  <td>
                    {member.ratingCount > 0
                      ? `${Number(member.qualityRating || 0).toFixed(1)}/5`
                      : '—'}
                  </td>
                  <td>
                    <div className={styles.completionCell}>
                      <strong className={getMetricToneClass('completion', member.completionRate)}>
                        {member.completionRate}%
                      </strong>
                      <span>
                        <i style={{ width: `${Math.min(100, member.completionRate)}%` }} />
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              {members.length === 0 && (
                <tr>
                  <td colSpan="10">No active applicants recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.largePanel}>
        <h2>Client Quota &amp; Progress Analytics</h2>
        <div className={styles.tableScroll}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Client</th>
                <th>Plan</th>
                <th>Priority</th>
                <th>Applications</th>
                <th>Interviews</th>
                <th>Quota Progress</th>
              </tr>
            </thead>
            <tbody>
              {clientRows.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.plan}</td>
                  <td><StatusPill>{c.priority}</StatusPill></td>
                  <td>{c.completed} / {c.limit}</td>
                  <td>{c.interviews}</td>
                  <td>
                    <div className={styles.completionCell}>
                      <strong>{c.percent}%</strong>
                      <span>
                        <i style={{ width: `${Math.min(100, c.percent)}%` }} />
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              {clientRows.length === 0 && (
                <tr>
                  <td colSpan="6">No clients recorded yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <div style={{ marginTop: 20 }}>
        <OperationsWatchtowerPanel title="Chief Applicant Watchtower — ATS < 90, Timelines & Team Risk" />
      </div>
      <div style={{ marginTop: 20 }}>
        <TokenObservabilityPanel compact />
      </div>
    </>
  );
}

function SettingsPage() {
  const { user, updateProfile, changePassword } = useAuth();
  const [fullName, setFullName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [country, setCountry] = useState(user?.country || '');
  const [timezone, setTimezone] = useState(user?.timezone || '');
  const [profileNotice, setProfileNotice] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');
  const [emailNotifications, setEmailNotifications] = useState(user?.emailNotifications ?? true);

  useEffect(() => {
    setFullName(user?.name || '');
    setPhone(user?.phone || '');
    setCountry(user?.country || '');
    setTimezone(user?.timezone || '');
    setEmailNotifications(user?.emailNotifications ?? true);
  }, [user]);

  const handleSaveProfile = async () => {
    setProfileNotice('');
    const result = await updateProfile({ name: fullName, phone, country, timezone });
    setProfileNotice(result.success ? 'Profile updated.' : result.error || 'Could not update profile.');
  };

  const handleSavePassword = async () => {
    setPasswordNotice('');
    if (newPassword !== confirmPassword) {
      setPasswordNotice('New passwords do not match.');
      return;
    }
    const result = await changePassword({ currentPassword, newPassword });
    setPasswordNotice(result.success ? 'Password updated.' : result.error || 'Could not update password.');
    if (result.success) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }
  };

  const toggleEmail = async () => {
    const next = !emailNotifications;
    setEmailNotifications(next);
    await updateProfile({ emailNotifications: next });
  };

  return (
    <>
      <PageHeader />
      <div className={styles.settingsContent}>
        <section className={styles.settingsCard} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Avatar size="large" />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, padding: 0, border: 0, fontSize: 18 }}>{fullName || 'Chief Applicant'}</h2>
              <span style={{ padding: '3px 10px', borderRadius: 999, background: '#eff6ff', color: '#1e50c3', fontSize: 11, fontWeight: 700 }}>
                Chief Applicant
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>{user?.email || ''}</p>
          </div>
        </section>

        <section className={styles.settingsCard}>
          <h2>Personal Information</h2>
          {profileNotice && <p style={{ fontSize: 13, fontWeight: 600, color: '#15803d', marginBottom: 14 }}>{profileNotice}</p>}
          <div className={styles.formGrid}>
            <label className={styles.field}><span>Full Name</span><input value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <label className={styles.field}><span>Designation</span><input value="Chief Applicant" readOnly /></label>
            <label className={styles.field}><span>Email Address</span><input value={user?.email || ''} readOnly /></label>
            <label className={styles.field}><span>Phone Number</span><input value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            <label className={styles.field}><span>Country</span><input value={country} onChange={(e) => setCountry(e.target.value)} /></label>
            <label className={styles.field}><span>Timezone</span><input value={timezone} onChange={(e) => setTimezone(e.target.value)} /></label>
          </div>
          <button type="button" className={styles.primaryButton} onClick={handleSaveProfile}>Save Changes</button>
        </section>

        <section className={styles.settingsCard}>
          <h2>Security</h2>
          {passwordNotice && <p style={{ fontSize: 13, fontWeight: 600, color: '#1f56c6', marginBottom: 14 }}>{passwordNotice}</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 540 }}>
            <label className={styles.field}><span>Current Password</span><input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></label>
            <label className={styles.field}><span>New Password</span><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></label>
            <label className={styles.field}><span>Confirm New Password</span><input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></label>
            <div>
              <button type="button" className={styles.primaryButton} onClick={handleSavePassword}>Update Password</button>
            </div>
          </div>
        </section>

        <section className={styles.settingsCard}>
          <h2>Notification Preferences</h2>
          <div className={styles.toggleList}>
            <div className={styles.toggleRow}>
              <div><strong>Email Notifications</strong><p>Receive team, deadline, and escalation updates via email</p></div>
              <button type="button" className={cn(styles.toggle, emailNotifications && styles.toggleOn)} onClick={toggleEmail}><i /></button>
            </div>
          </div>
        </section>

        <OrgChartPanel />
      </div>
    </>
  );
}

export default function ChiefApplicantPortal() {
  const router = useRouter();

  const {
    user,
    logout,
  } = useAuth();

  const [
    supervisionData,
    setSupervisionData,
  ] = useState({
    members: [],
    summary: {
      teamMembers: 0,
      applicants: 0,
      linkers: 0,
      ratedMembers: 0,
      ratedWorkItems: 0,
    },
  });

  const [
    isLoadingSupervision,
    setIsLoadingSupervision,
  ] = useState(true);

  const [
    supervisionError,
    setSupervisionError,
  ] = useState('');

  useEffect(() => {
    if (
      user?.role &&
      user.role !==
        USER_ROLES.CHIEF_APPLICANT
    ) {
      router.replace(
        getRoleHome(user.role)
      );
    }
  }, [
    router,
    user?.role,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      user?.role !==
        USER_ROLES.CHIEF_APPLICANT
    ) {
      return undefined;
    }

    let active = true;

    const loadSupervision =
      async () => {
        setIsLoadingSupervision(
          true
        );
        setSupervisionError('');

        try {
          const accessToken =
            await getChiefAccessToken();

          const response =
            await fetch(
              '/api/chief-applicant/team',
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
            !Array.isArray(
              result.members
            )
          ) {
            throw new Error(
              result.error ||
                'Your supervision team could not be loaded.'
            );
          }

          if (active) {
            setSupervisionData({
              members:
                result.members,
              summary:
                result.summary || {
                  teamMembers: 0,
                  applicants: 0,
                  linkers: 0,
                  ratedMembers: 0,
                  ratedWorkItems: 0,
                },
            });
          }
        } catch (loadError) {
          if (active) {
            setSupervisionData({
              members: [],
              summary: {
                teamMembers: 0,
                applicants: 0,
                linkers: 0,
                ratedMembers: 0,
                ratedWorkItems: 0,
              },
            });

            setSupervisionError(
              loadError?.message ||
                'Your supervision team could not be loaded.'
            );
          }
        } finally {
          if (active) {
            setIsLoadingSupervision(
              false
            );
          }
        }
      };

    loadSupervision();

    return () => {
      active = false;
    };
  }, [
    router.isReady,
    user?.role,
  ]);

  const section =
    getSection(router);

  const metadata =
    ROLE_PAGE_META[
      USER_ROLES.CHIEF_APPLICANT
    ]?.[section] || [
      'Chief Applicant Workspace',
      'Supervise Applicants and operational work.',
    ];

  const navigation =
    (
      ROLE_NAVIGATION[
        USER_ROLES.CHIEF_APPLICANT
      ] || []
    ).map((item) => ({
      ...item,
      section:
        item.href ===
        '/chief-applicant'
          ? 'dashboard'
          : String(item.href)
              .split('?')[0]
              .split('/')
              .filter(Boolean)
              .pop() ||
            'dashboard',
    }));

  const page =
    section === 'team'
      ? (
          <TeamPage
            data={supervisionData}
            isLoading={
              isLoadingSupervision
            }
            error={
              supervisionError
            }
          />
        )
      : section === 'clients'
        ? <ClientsPage />
        : section === 'workshop'
          ? <WorkshopPage />
          : section === 'review'
            ? <ApplicationReviewPage />
            : section === 'deadlines'
              ? <DeadlinesPage />
              : section === 'feedback'
                ? <FeedbackPage />
                : section === 'performance'
                  ? (
                      <PerformancePage
                        data={supervisionData}
                        isLoading={
                          isLoadingSupervision
                        }
                        error={
                          supervisionError
                        }
                      />
                    )
                  : section === 'settings'
                    ? <SettingsPage />
                    : (
                        <DashboardPage
                          data={supervisionData}
                          isLoading={
                            isLoadingSupervision
                          }
                          error={
                            supervisionError
                          }
                        />
                      );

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
        navigation={navigation}
        activeSection={section}
        homeHref="/chief-applicant"
        title={metadata[0]}
        subtitle={metadata[1]}
        workspaceLabel="Chief Workspace"
        roleLabel="Chief Applicant"
        user={user}
        onLogout={logout}
      >
        {page}
      </WorkspaceShell>
    </>
  );
}
