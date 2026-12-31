import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import {
  FiAlertCircle,
  FiAlertOctagon,
  FiAlertTriangle,
  FiArrowLeft,
  FiBarChart2,
  FiCheck,
  FiCheckCircle,
  FiCheckSquare,
  FiChevronDown,
  FiClock,
  FiDownload,
  FiEye,
  FiFileText,
  FiFilter,
  FiInfo,
  FiLink,
  FiMessageSquare,
  FiPlay,
  FiSearch,
  FiSend,
  FiShield,
  FiTarget,
  FiTrendingUp,
  FiUser,
  FiUsers,
  FiX,
  FiXCircle,
  FiZap,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import { useAuth } from '../../shared/context/AuthContext';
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
import OperationsWatchtowerPanel from '../../shared/components/OperationsWatchtowerPanel';
import ApplicationAttachmentsBar from '../../shared/components/ApplicationAttachmentsBar';
import ThreeLensScorecard from '../../shared/components/ThreeLensScorecard';
import styles from './TeamAuditorPortal.module.css';

const cx = (...values) => values.filter(Boolean).join(' ');

async function getAuditorAccessToken() {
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

const routeToSection = (segments) => {
  const section = Array.isArray(segments) ? segments[0] : segments;
  const map = {
    'audit-queue': 'queue',
    'ai-auditing-system': 'ai',
    'application-reviews': 'reviews',
    'team-quality-scores': 'quality',
    'client-complaints': 'complaints',
    'audit-report': 'reports',
    'analytics-and-trends': 'analytics',
    'profile-settings': 'settings',
  };
  return map[section] || 'dashboard';
};

const dashboardMetrics = [
  { icon: FiFileText, title: 'Applications Audited Today', value: '48', note: '↑ 12 vs. yesterday', noteTone: 'green', tone: 'blue' },
  { icon: FiCheckCircle, title: 'Quality Pass Rate', value: '9.8%', note: '↑ 2.3% this week', noteTone: 'green', tone: 'blue' },
  { icon: FiXCircle, title: 'Failed Audits', value: '8', note: '↑ 3 since yesterday', noteTone: 'green', tone: 'red' },
  { icon: FiAlertTriangle, title: 'Opened Queries', value: '12', note: '↓ 4 resolved today', noteTone: 'red', tone: 'red' },
  { icon: FiAlertOctagon, title: 'Escalated Issues', value: '5', note: 'Immediate attention required', noteTone: 'neutral', tone: 'red' },
  { icon: FiShield, title: 'Compliance Score', value: '94.2%', note: '↑ 1.5% improvement', noteTone: 'green', tone: 'green' },
  { icon: FiMessageSquare, title: 'Client Complaints', value: '3', note: '↓ 2 resolved this week', noteTone: 'red', tone: 'red' },
  { icon: FiAlertCircle, title: 'Corrective Action Pending', value: '11', note: '6 due within 48 hours', noteTone: 'neutral', tone: 'red' },
];

const qualityHealth = [
  { label: 'Resume Quality Score', value: 93, change: '+2.4%', tone: 'blue' },
  { label: 'Cover Letter Quality Score', value: 91, change: '+1.8%', tone: 'blue' },
  { label: 'ATS Compliance Rate', value: 96, change: '-0.5%', tone: 'green', changeTone: 'red' },
  { label: 'Team Accuracy Score', value: 94, change: '+3.2%', tone: 'blue' },
  { label: 'Service Quality Index', value: 95, change: '+1.5%', tone: 'green' },
];

const liveFeed = [
  ['Application #2841 passed audit', '2 minutes ago', 'green'],
  ['Query raised against Applicant Sarah Mitchell', '8 minutes ago', 'orange'],
  ['Premium client application flagged for review', '15 minutes ago', 'red'],
  ['Corrective action completed by Marcus Johnson', '23 minutes ago', 'blue'],
  ['Application #2840 passed audit', '28 minutes ago', 'green'],
  ['Query raised against Applicant Emma Chen', '35 minutes ago', 'orange'],
  ['ATS compliance issue flagged', '42 minutes ago', 'red'],
];

const recentQualityIssues = [
  { id: 'NCR-145', status: 'open', tone: 'red', title: 'Resume formatting does not meet ATS standards', applicant: 'Applicant: Marcus Johnson', time: '2 hours ago' },
  { id: 'QRY-892', status: 'pending', tone: 'orange', title: 'Cover letter lacks specific achievement metrics', applicant: 'Applicant: Sarah Mitchell', time: '4 hours ago' },
  { id: 'CMP-067', status: 'open', tone: 'purple', title: 'Client reports generic application content', applicant: 'Applicant: Emma Chen', time: '6 hours ago' },
  { id: 'NCR-144', status: 'pending', tone: 'red', title: 'Missing keyword optimization in resume', applicant: 'Applicant: David Park', time: '1 day ago' },
];

const AUDIT_SOURCE_LABELS = {
  random_audit: 'Random Audit',
  client_complaint: 'Client Complaint',
  quality_query: 'Quality Query',
  scheduled_review: 'Scheduled Review',
  manual: 'Manual Review',
};

function formatAuditAge(value) {
  const createdAt =
    new Date(value).getTime();

  if (
    Number.isNaN(createdAt)
  ) {
    return '';
  }

  const minutes =
    Math.max(
      0,
      Math.floor(
        (Date.now() - createdAt) /
          60000
      )
    );

  if (minutes < 1) {
    return 'Just now';
  }

  if (minutes < 60) {
    return `${minutes} minute${
      minutes === 1 ? '' : 's'
    } ago`;
  }

  const hours =
    Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours} hour${
      hours === 1 ? '' : 's'
    } ago`;
  }

  const days =
    Math.floor(hours / 24);

  return `${days} day${
    days === 1 ? '' : 's'
  } ago`;
}

function formatAuditQueueItem(audit) {
  return {
    id: audit.id,
    displayId:
      audit.displayId ||
      `AUD-${String(audit.id).slice(0, 8).toUpperCase()}`,
    level: String(audit.priority || 'medium').toUpperCase(),
    status: audit.status || 'pending',
    company: audit.application?.company || '',
    title: audit.application?.position || 'Application',
    client: audit.application?.client?.name || 'Client',
    owner: audit.application?.createdBy?.name || 'Applicant',
    auditorName: audit.auditor?.name || 'Auditor',
    atsScore: typeof audit.application?.atsScore === 'number' ? audit.application.atsScore : null,
    recruiterScore:
      typeof audit.application?.recruiterScore === 'number'
        ? audit.application.recruiterScore
        : null,
    hiringManagerScore:
      typeof audit.application?.hiringManagerScore === 'number'
        ? audit.application.hiringManagerScore
        : null,
    hasSnapshot: Boolean(audit.application?.hasSnapshot),
    autoTriageReason: audit.autoTriageReason || '',
    triageFlags: Array.isArray(audit.triageFlags) ? audit.triageFlags : [],
    age: formatAuditAge(audit.createdAt),
    source: AUDIT_SOURCE_LABELS[audit.source] || 'Manual Review',
  };
}

const applicationReviewRows = [
  { id: 'APP-2847', client: 'Maya Patel', applicant: 'Olabanji David', chief: 'Raya Dava', quality: 'Excellent', qualityTone: 'green', date: '2026-05-23', status: 'Passed', statusTone: 'green' },
  { id: 'APP-2847', client: 'Isreal Moon', applicant: 'Olabanji David', chief: 'Raya Dava', quality: 'Good', qualityTone: 'blue', date: '2026-05-23', status: 'In-review', statusTone: 'blue' },
  { id: 'APP-2847', client: 'Isreal Moon', applicant: 'Olabanji David', chief: 'Raya Dava', quality: 'Failed', qualityTone: 'red', date: '2026-05-23', status: 'Failed', statusTone: 'red' },
  { id: 'APP-2848', client: 'Amara Singh', applicant: 'Liam Johnson', chief: 'Raya Dava', quality: 'Good', qualityTone: 'blue', date: '2026-06-01', status: 'In-review', statusTone: 'blue' },
  { id: 'APP-2849', client: 'Felipe Costa', applicant: 'Nia Roberts', chief: 'Raya Dava', quality: 'Good', qualityTone: 'blue', date: '2026-05-29', status: 'Passed', statusTone: 'green' },
  { id: 'APP-2850', client: 'Sofia Müller', applicant: 'Kenji Tanaka', chief: 'Raya Dava', quality: 'Excellent', qualityTone: 'green', date: '2026-06-03', status: 'Passed', statusTone: 'green' },
];

const teamRows = [
  { name: 'Sarah Mitchell', role: 'Chief Applicant', score: 96, applications: 142, pass: '98%', trend: '+2.3%', payout: '$464.00', tone: 'green' },
  { name: 'Michael Torres', role: 'Applicant', score: 94, applications: 128, pass: '96%', trend: '+2.3%', payout: '$464.00', tone: 'blue' },
  { name: 'Emma Chen', role: 'Applicant', score: 91, applications: 98, pass: '93%', trend: '-1.5%', payout: '$464.00', tone: 'blue' },
  { name: 'David Park', role: 'Applicant', score: 89, applications: 87, pass: '90%', trend: '+2.3%', payout: '$464.00', tone: 'orange' },
  { name: 'Lisa Anderson', role: 'Junior Applicant', score: 85, applications: 64, pass: '87%', trend: '+2.3%', payout: '$464.00', tone: 'orange' },
  { name: 'Michael Torres', role: 'Applicant', score: 94, applications: 128, pass: '96%', trend: '+2.3%', payout: '$464.00', tone: 'blue' },
  { name: 'Emma Chen', role: 'Applicant', score: 91, applications: 98, pass: '93%', trend: '-1.5%', payout: '$464.00', tone: 'blue' },
  { name: 'David Park', role: 'Applicant', score: 89, applications: 87, pass: '90%', trend: '+2.3%', payout: '$464.00', tone: 'orange' },
  { name: 'Lisa Anderson', role: 'Junior Applicant', score: 85, applications: 64, pass: '87%', trend: '+2.3%', payout: '$464.00', tone: 'orange' },
];

const reportCards = [
  { key: 'daily', title: 'Daily Audit Report', detail: 'Comprehensive overview of all audits completed today', tone: 'blue' },
  { key: 'weekly', title: 'Weekly Quality Report', detail: 'Quality metrics and trends for the past 7 days', tone: 'green' },
  { key: 'monthly', title: 'Monthly Compliance Report', detail: 'Compliance status and adherence metrics for the month', tone: 'purple' },
  { key: 'team', title: 'Team Performance Report', detail: 'Individual and team quality performance metrics', tone: 'orange' },
  { key: 'client', title: 'Client Satisfaction Report', detail: 'Client complaints, feedback, and satisfaction scores', tone: 'red' },
];

const reportTitles = {
  daily: 'Generate Daily Audit Report',
  weekly: 'Generate Weekly Quality Report',
  monthly: 'Generate Monthly Compliance Report',
  team: 'Generate Team Performance Report',
  client: 'Generate Client Satisfaction Report',
};

const complaints = [
  { id: 'CMP-067', priority: 'URGENT', stage: 'INVESTIGATION', title: 'Poor Resume Quality', detail: 'Client reports resume lacks industry-specific keywords and achievements appear generic', applicant: 'Olabanji David', chief: 'Marcus Johnson', client: 'Amanda Waller', date: 'May 30, 2026', tone: 'orange' },
  { id: 'CMP-066', priority: 'HIGH', stage: 'CORRECTIVE ACTION', title: 'Generic Cover Letter', detail: 'Cover letter does not address specific company values or position requirements', applicant: 'Olabanji David', chief: 'Marcus Johnson', client: 'Amanda Waller', date: 'May 30, 2026', tone: 'purple' },
  { id: 'CMP-065', priority: 'HIGH', stage: 'FINDINGS', title: 'Wrong Job Applications', detail: "Multiple applications submitted for positions outside client's experience level", applicant: 'Olabanji David', chief: 'Marcus Johnson', client: 'Amanda Waller', date: 'May 30, 2026', tone: 'blue' },
  { id: 'CMP-064', priority: 'NORMAL', stage: 'RESOLVED', title: 'Communication Issues', detail: 'Client was not informed of application submission delays', applicant: 'Olabanji David', chief: 'Marcus Johnson', client: 'Amanda Waller', date: 'May 30, 2026', tone: 'green' },
];

const chartWeeks = ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'];

function PageTitle({
  title,
  subtitle,
  action,
  showCopy = false,
}) {
  if (
    !showCopy &&
    !action
  ) {
    return null;
  }

  return (
    <div
      className={cx(
        styles.pageTitle,
        !showCopy &&
          styles.pageTitleActionsOnly
      )}
    >
      {showCopy && (
        <div>
          <h1>{title}</h1>

          {subtitle && (
            <p>{subtitle}</p>
          )}
        </div>
      )}

      {action}
    </div>
  );
}

function Card({ children, className }) {
  return <section className={cx(styles.card, className)}>{children}</section>;
}

function Button({ children, tone = 'primary', icon: Icon, onClick, className, type = 'button', disabled = false }) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cx(styles.button, styles[`button_${tone}`], className)}>
      {Icon ? <Icon /> : null}
      {children}
    </button>
  );
}

function Badge({ children, tone = 'blue' }) {
  return <span className={cx(styles.badge, styles[`badge_${tone}`])}>{children}</span>;
}

function Toggle({ enabled = true, red = false }) {
  return <span className={cx(styles.toggle, enabled && styles.toggleOn, red && styles.toggleRed)}><i /></span>;
}

function FormField({ label, children, full = false }) {
  return (
    <div className={cx(styles.formField, full && styles.formFieldFull)}>
      <label>{label}</label>
      {children}
    </div>
  );
}

function DashboardMetricCard({ item }) {
  const Icon = item.icon;
  return (
    <Card className={styles.metricCard}>
      <div className={styles.metricTopRow}>
        <span className={cx(styles.metricIcon, styles[`tone_${item.tone}`])}><Icon /></span>
        <small className={item.noteTone === 'green' ? styles.greenText : item.noteTone === 'red' ? styles.redText : styles.metricNeutral}>{item.note}</small>
      </div>
      <strong>{item.value}</strong>
      <div className={styles.metricLabel}>{item.title}</div>
    </Card>
  );
}

function ProgressRow({ label, value, change, tone = 'blue', changeTone = 'green' }) {
  return (
    <div className={styles.healthRow}>
      <div className={styles.healthRowHead}>
        <span>{label}</span>
        <div>
          <strong>{value}%</strong>
          <small className={changeTone === 'red' ? styles.redText : styles.greenText}>{change}</small>
        </div>
      </div>
      <div className={styles.progress}><i className={styles[`progress_${tone}`]} style={{ width: `${value}%` }} /></div>
    </div>
  );
}

function MiniLineChart({ values = [94, 92, 95, 97, 96, 98], color = '#10b981', min = 85, max = 100, labels = ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'] }) {
  const width = 760;
  const height = 230;
  const padX = 50;
  const padY = 35;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;
  const points = values.map((v, index) => ({
    x: padX + (usableW * index) / Math.max(1, values.length - 1),
    y: padY + usableH - ((v - min) / (max - min)) * usableH,
  }));
  const path = points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
  const ticks = [min, Math.round((min + max) / 2), max];
  return (
    <svg className={styles.lineChart} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Quality trend chart">
      {ticks.map((tick) => {
        const y = padY + usableH - ((tick - min) / (max - min)) * usableH;
        return <g key={tick}><line x1={padX} x2={width - padX} y1={y} y2={y} className={styles.chartGrid} /><text x={padX - 10} y={y + 4} textAnchor="end">{tick}</text></g>;
      })}
      {labels.map((label, i) => {
        const x = padX + (usableW * i) / Math.max(1, labels.length - 1);
        return <g key={label}><line x1={x} x2={x} y1={padY} y2={height - padY} className={styles.chartGrid} /><text x={x} y={height - 10} textAnchor="middle">{label}</text></g>;
      })}
      <path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="5" fill={color} />)}
    </svg>
  );
}

function HorizontalBars() {
  const rows = [['ATS Formatting', 24], ['Missing Keywords', 18], ['Generic Content', 15], ['Achievement Metrics', 12], ['Client Instructions', 9], ['Cover Letter Quality', 7]];
  return <div className={styles.horizontalBars}>{rows.map(([label, value]) => <div className={styles.hBarRow} key={label}><span>{label}</span><div><i style={{ width: `${(value / 24) * 100}%` }} /></div></div>)}</div>;
}

function VerticalBars({ values = [45, 38, 52, 41, 35, 28], labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'] }) {
  const max = Math.max(...values);
  return <div className={styles.verticalBars}>{values.map((value, index) => <div className={styles.vBarColumn} key={`${labels[index]}-${value}`}><div className={styles.vBarTrack}><i style={{ height: `${(value / max) * 100}%` }} /></div><span>{labels[index]}</span></div>)}</div>;
}

function DonutChart() {
  return <div className={styles.donutWrap}><div className={styles.donut} /><div className={styles.donutLabels}><span className={styles.greenText}>No Rework:<br />87%</span><span className={styles.redText}>Major Rework:<br />3%</span><span className={styles.orangeText}>Minor Rework:<br />10%</span></div></div>;
}

function QueueStatusBadge({ level }) {
  const tone = level === 'HIGH' ? 'red' : level === 'MEDIUM' ? 'orange' : 'gray';
  return <Badge tone={tone}>{level}</Badge>;
}

function DashboardPage({ openAudit, openBreakdown, auditQueue, auditQueueLoading, auditQueueError }) {
  const [sampling, setSampling] = useState(false);
  const [sampleNotice, setSampleNotice] = useState('');

  const handleStartRandomAudit = async () => {
    setSampling(true);
    setSampleNotice('');
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch('/api/audits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to sample an application.');
      if (payload.audit?.id) {
        openAudit(payload.audit.id);
      } else {
        setSampleNotice('Added an application to your audit queue.');
      }
    } catch (err) {
      setSampleNotice(err.message || 'Unable to start random audit.');
    } finally {
      setSampling(false);
    }
  };

  return (
    <div className={styles.stack}>
      <PageTitle
        title="Audit Dashboard"
        subtitle="Monitor audit workload, quality health, and compliance."
        action={
          <div className={styles.pageToolbar}>
            <Button disabled={sampling} onClick={handleStartRandomAudit}>
              {sampling ? 'Sampling...' : 'Start Random Audit'}
            </Button>
          </div>
        }
      />
      {sampleNotice && <Card><p style={{ fontSize: 13, fontWeight: 600, color: '#1f56c6' }}>{sampleNotice}</p></Card>}
      <StaffEscalationsBanner compact />
      <ClientChangeFlagsBanner compact />
      <div style={{ marginBottom: 16 }}>
        <ClientTailoredResumesPanel compact />
      </div>

      <div className={styles.statsGridFour}>
        {dashboardMetrics.map((item) => <DashboardMetricCard item={item} key={item.title} />)}
      </div>

      <div className={styles.dashboardColumns}>
        <div className={styles.dashboardColumn}>
          <Card>
            <div className={styles.sectionHead}><div><h2>Quality Health Dashboard</h2></div></div>
            <div className={styles.dashboardQualityList}>
              {qualityHealth.map((row) => <ProgressRow key={row.label} {...row} />)}
            </div>
          </Card>

          <Card>
            <div className={styles.sectionHead}><div><h2>Quality Performance Trends</h2><p>6-week quality metrics overview</p></div></div>
            <MiniLineChart values={[94, 92, 95, 97, 96, 98]} min={90} max={100} color="#3b82f6" />
            <div className={styles.chartLegend}><span className={styles.legendGreen}><i /> Pass Rate (%)</span><span className={styles.legendBlue}><i /> Avg Quality Score</span></div>
          </Card>

          <Card>
            <div className={styles.sectionHead}><div><h2>Recent Quality Issues</h2><p>Non-conformances, queries, and complaints</p></div></div>
            <div className={styles.issueList}>
              {recentQualityIssues.map((issue) => (
                <div key={issue.id} className={styles.issueRow}>
                  <div className={cx(styles.issueIcon, styles[`tone_${issue.tone === 'purple' ? 'purple' : issue.tone}`])}>{issue.status === 'pending' ? <FiAlertCircle /> : issue.tone === 'purple' ? <FiAlertTriangle /> : <FiXCircle />}</div>
                  <div className={styles.issueBody}>
                    <div className={styles.issueTop}><strong>{issue.id}</strong><Badge tone={issue.tone}>{issue.status}</Badge></div>
                    <p>{issue.title}</p>
                    <small>{issue.applicant} &nbsp; • &nbsp; {issue.time}</small>
                  </div>
                  <button className={styles.linkButton}>Review</button>
                </div>
              ))}
            </div>
            <button className={styles.linkButton}>View All Issues →</button>
          </Card>
        </div>

        <div className={styles.dashboardColumn}>
          <Card>
            <div className={styles.sectionHead}><div><h2>Live Audit Feed</h2></div></div>
            <div className={styles.liveFeedList}>
              {liveFeed.map(([title, time, tone], index) => (
                <div className={styles.liveFeedItem} key={`${title}-${index}`}>
                  <span className={cx(styles.feedIcon, styles[`tone_${tone}`])}>{tone === 'green' ? <FiCheckCircle /> : tone === 'orange' ? <FiAlertCircle /> : tone === 'red' ? <FiAlertTriangle /> : <FiFileText />}</span>
                  <div>
                    <strong>{title}</strong>
                    <small>{time}</small>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <div className={styles.sectionHead}><div><h2>Audit Queue</h2><p>Applications pending review</p></div></div>
            <div className={styles.queueMiniList}>
              {auditQueueLoading ? (
                <div className={styles.queueMiniItem}>
                  <p>Loading audit queue...</p>
                </div>
              ) : null}
              {auditQueueError ? (
                <div className={styles.queueMiniItem}>
                  <p>{auditQueueError}</p>
                </div>
              ) : null}
              {!auditQueueLoading && !auditQueueError && auditQueue.length === 0 ? (
                <div className={styles.queueMiniItem}>
                  <p>No applications pending review.</p>
                </div>
              ) : null}
              {auditQueue.map((item) => (
                <div key={item.id} className={styles.queueMiniItem}>
                  <div>
                    <div className={styles.queueMiniTop}><strong>{item.displayId}</strong><QueueStatusBadge level={item.level} /></div>
                    <h3>{item.title}</h3>
                    <p>{item.client}</p>
                    <div className={styles.queueMiniMeta}><span><FiUser /> {item.owner}</span><span><FiClock /> {item.age}</span><span><FiInfo /> {item.source}</span></div>
                  </div>
                  <Button onClick={() => openAudit(item.id)}>Start Audit</Button>
                </div>
              ))}
            </div>
            <button className={styles.linkButton} onClick={() => openAudit()}>View All Audits →</button>
          </Card>
        </div>
      </div>

      <Card className={styles.tableCard}>
        <div className={styles.tableSectionTitle}><h2>Team Quality Performance</h2><p>Individual quality scores and metrics</p></div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>TEAM MEMBER</th><th>QUALITY SCORE</th><th>APPLICATIONS</th><th>PASS RATE</th><th>TREND</th>
              </tr>
            </thead>
            <tbody>
              {teamRows.map((row, index) => (
                <tr key={`${row.name}-${index}`}>
                  <td><strong>{row.name}</strong><small>{row.role}</small></td>
                  <td><span className={cx(styles.scoreBubble, styles[`score_${row.tone}`])}>{row.score}</span></td>
                  <td>{row.applications}</td>
                  <td>{row.pass}</td>
                  <td><span className={row.trend.startsWith('-') ? styles.redText : styles.greenText}><FiTrendingUp /> {row.trend}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className={styles.summaryCardsThree}>
        <Card>
          <h2>Common Quality Issues</h2>
          <div className={styles.summaryList}>
            <div><span><i className={styles.dotRed} /> ATS Formatting</span><strong>12</strong></div>
            <div><span><i className={styles.dotOrange} /> Missing Keywords</span><strong>8</strong></div>
            <div><span><i className={styles.dotOrange} /> Generic Content</span><strong>6</strong></div>
            <div><span><i className={styles.dotBlue} /> Achievement Metrics</span><strong>4</strong></div>
          </div>
        </Card>
        <Card>
          <h2>Audit Distribution</h2>
          <div className={styles.distList}>
            <div><label>Random Audits</label><div className={styles.progress}><i className={styles.progress_blue} style={{ width: '65%' }} /></div><strong>65%</strong></div>
            <div><label>Client Complaints</label><div className={styles.progress}><i className={styles.progress_red} style={{ width: '20%' }} /></div><strong>20%</strong></div>
            <div><label>Quality Queries</label><div className={styles.progress}><i className={styles.progress_orange} style={{ width: '15%' }} /></div><strong>15%</strong></div>
          </div>
        </Card>
        <Card>
          <h2>Compliance Status</h2>
          <div className={styles.summaryList}>
            <div><span>ATS Compliance</span><strong>98% <i className={styles.dotGreen} /></strong></div>
            <div><span>Client Preferences</span><strong>96% <i className={styles.dotGreen} /></strong></div>
            <div><span>Quality Standards</span><strong>89% <i className={styles.dotOrange} /></strong></div>
            <div><span>Documentation</span><strong>100% <i className={styles.dotGreen} /></strong></div>
          </div>
        </Card>
      </div>

      <OperationsWatchtowerPanel title="Audit Watchtower — Timelines, Renewals, Declines & Anti-Exploit" />
    </div>
  );
}

function AuditQueuePage({ openAudit }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, totalCount: 0, totalPages: 1 });
  const [queueStats, setQueueStats] = useState({ totalPending: 0, highPriority: 0, belowAts90: 0 });
  const [statusFilter, setStatusFilter] = useState('open');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [atsFilter, setAtsFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearchQuery(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const token = await getAuditorAccessToken();
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          status: statusFilter,
          priority: priorityFilter,
          atsFilter,
        });
        if (searchQuery) params.set('search', searchQuery);

        const res = await fetch(`/api/audits?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'The audit queue could not be loaded.');
        if (active) {
          setRows((body.audits || []).map(formatAuditQueueItem));
          setPagination(body.pagination || { page, pageSize, totalCount: (body.audits || []).length, totalPages: 1 });
          setQueueStats(body.queueStats || { totalPending: 0, highPriority: 0, belowAts90: 0 });
        }
      } catch (err) {
        if (active) {
          setRows([]);
          setError(err.message || 'The audit queue could not be loaded.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [page, pageSize, statusFilter, priorityFilter, atsFilter, searchQuery]);

  const queueMetrics = [
    { icon: FiClock, title: 'Open Audit Queue', value: String(queueStats.totalPending), note: 'Risk-triaged + random QA sample', tone: 'blue' },
    { icon: FiAlertTriangle, title: 'High Risk / Priority', value: String(queueStats.highPriority), note: 'Duplicates, ATS < 75, or critical flags', tone: 'red', noteTone: queueStats.highPriority > 0 ? 'red' : 'neutral' },
    { icon: FiTarget, title: 'Applications ATS < 90', value: String(queueStats.belowAts90), note: 'Indexed across all submissions', tone: 'orange', noteTone: queueStats.belowAts90 > 0 ? 'red' : 'green' },
    { icon: FiCheckCircle, title: 'Showing Page', value: `${pagination.page} / ${pagination.totalPages}`, note: `${pagination.totalCount} matching record${pagination.totalCount === 1 ? '' : 's'}`, tone: 'green' },
  ];

  return (
    <div className={styles.stack}>
      <div className={styles.metricsGrid}>
        {queueMetrics.map((item) => <DashboardMetricCard key={item.title} item={item} />)}
      </div>

      <Card className={styles.queueHeaderCard}>
        <div className={styles.complaintToolbar}>
          <div className={styles.filterPills}>
            {[
              ['open', 'Open Queue'],
              ['all', 'All Audits'],
              ['revision_requested', 'Revisions'],
              ['escalated', 'Escalated'],
              ['passed', 'Passed'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => { setStatusFilter(val); setPage(1); }}
                className={cx(styles.filterPill, statusFilter === val && styles.filterPillActive)}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => { setPriorityFilter((p) => (p === 'high' ? 'all' : 'high')); setPage(1); }}
              className={cx(styles.filterPill, priorityFilter === 'high' && styles.filterPillActive)}
            >
              High Risk Only
            </button>
            <button
              type="button"
              onClick={() => { setAtsFilter((a) => (a === 'below_90' ? 'all' : 'below_90')); setPage(1); }}
              className={cx(styles.filterPill, atsFilter === 'below_90' && styles.filterPillActive)}
            >
              ATS &lt; 90
            </button>
          </div>

          <div className={styles.inlineSearch}>
            <FiSearch />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search company, role, client, applicant..."
            />
          </div>
        </div>

        <div className={styles.queuePageList}>
          {loading ? (
            <div className={styles.complaintEmpty}>Loading server-paginated audit queue...</div>
          ) : error ? (
            <div className={styles.complaintEmpty}><span className={styles.redText}>{error}</span></div>
          ) : rows.length === 0 ? (
            <div className={styles.complaintEmpty}>No audit records match the current filters.</div>
          ) : (
            rows.map((item) => (
              <div className={styles.queuePageRow} key={item.id}>
                <div style={{ minWidth: 0 }}>
                  <div className={styles.queueMiniTop}>
                    <strong>{item.displayId}</strong>
                    <QueueStatusBadge level={item.level} />
                    {typeof item.atsScore === 'number' && (
                      <Badge tone={item.atsScore >= 90 ? 'green' : item.atsScore >= 80 ? 'orange' : 'red'}>
                        ATS {item.atsScore}%
                      </Badge>
                    )}
                    {typeof item.recruiterScore === 'number' && (
                      <Badge tone="blue">Rec {item.recruiterScore}%</Badge>
                    )}
                    {typeof item.hiringManagerScore === 'number' && (
                      <Badge tone="gray">HM {item.hiringManagerScore}%</Badge>
                    )}
                    {!item.hasSnapshot && <Badge tone="orange">No Snapshot</Badge>}
                  </div>
                  <h3>{item.company ? `${item.company} — ${item.title}` : item.title}</h3>
                  <p>Client: <strong>{item.client}</strong> · Assigned Auditor: {item.auditorName}</p>
                  {item.autoTriageReason && (
                    <p style={{ marginTop: 4, fontSize: 12, color: '#b45309' }}>
                      Auto-triage: {item.autoTriageReason}
                    </p>
                  )}
                  <div className={styles.queueMiniMeta}>
                    <span><FiUser /> {item.owner}</span>
                    <span><FiClock /> {item.age}</span>
                    <span><FiInfo /> {item.source}</span>
                  </div>
                </div>
                <Button onClick={() => openAudit(item.id)}>Start Audit</Button>
              </div>
            ))
          )}
        </div>

        <div className={styles.pagerBar}>
          <span>
            Showing {rows.length} of {pagination.totalCount} records · Page {pagination.page} of {pagination.totalPages}
          </span>
          <div className={styles.pagerControls}>
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ← Previous
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            >
              Next →
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function AuditQueueDetailPage({
  audit,
  loading,
  error,
  openModal,
  onBack,
}) {
  const [liveScore, setLiveScore] = useState(null);
  const [scoringFreeAi, setScoringFreeAi] = useState(false);

  useEffect(() => {
    setLiveScore(null);
  }, [audit?.id]);

  if (loading) {
    return (
      <div className={styles.stack}>
        <PageTitle
          title="Audit Queue"
          subtitle="Applications pending audit review"
        />
        <button
          className={styles.backLink}
          onClick={onBack}
        >
          <FiArrowLeft /> Back
        </button>
        <Card className={styles.detailPanel}>
          <p>Loading audit...</p>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.stack}>
        <PageTitle
          title="Audit Queue"
          subtitle="Applications pending audit review"
        />
        <button
          className={styles.backLink}
          onClick={onBack}
        >
          <FiArrowLeft /> Back
        </button>
        <Card className={styles.detailPanel}>
          <p>{error}</p>
        </Card>
      </div>
    );
  }

  if (!audit) {
    return null;
  }

  const application =
    audit.application || {};

  const preferences =
    Array.isArray(
      application.preferences
    )
      ? application.preferences
      : [];

  const jobDetails =
    Array.isArray(
      application.jobDetails
    )
      ? application.jobDetails
      : [];

  const otherDetails =
    Array.isArray(
      application.otherDetails
    )
      ? application.otherDetails
      : [];

  return (
    <div className={styles.stack}>
      <PageTitle
        title="Audit Queue"
        subtitle="Applications pending audit review"
      />

      <button
        className={styles.backLink}
        onClick={onBack}
      >
        <FiArrowLeft /> Back
      </button>

      <div className={styles.detailGrid}>
        <Card className={styles.detailPanel}>
          <h2>Job Details</h2>

          <div className={styles.detailStack}>
            <div>
              <label>Audit ID</label>
              <strong>
                {audit.displayId}
              </strong>
            </div>

            <div>
              <label>Client</label>
              <strong>
                {application.client
                  ?.name ||
                  'Client'}
              </strong>
            </div>

            <div>
              <label>Applicant</label>
              <strong>
                {application.applicant
                  ?.name ||
                  'Not assigned'}
              </strong>
            </div>

            <div>
              <label>
                Chief Applicant
              </label>
              <strong>
                {application
                  .chiefApplicant
                  ?.name ||
                  'Not assigned'}
              </strong>
            </div>
          </div>

          <hr
            className={
              styles.detailDivider
            }
          />

          <div className={styles.detailStack}>
            <div>
              <label>Job Title</label>
              <strong>
                {application.position ||
                  'Not recorded'}
              </strong>
            </div>

            <div>
              <label>Company</label>
              <strong>
                {application.company ||
                  'Not recorded'}
              </strong>
            </div>

            <div>
              <label>
                Job Description
              </label>
              <div
                className={
                  styles.notesBox
                }
              >
                {jobDetails.length
                  ? jobDetails.join(
                      ' • '
                    )
                  : 'No job details recorded.'}
              </div>
            </div>

            <div>
              <label>
                Client Preferences
              </label>

              {preferences.length ? (
                <ul
                  className={
                    styles.preferenceList
                  }
                >
                  {preferences.map(
                    (preference) => (
                      <li
                        key={
                          preference
                        }
                      >
                        <FiCheckCircle />
                        {preference}
                      </li>
                    )
                  )}
                </ul>
              ) : (
                <div
                  className={
                    styles.notesBox
                  }
                >
                  No client preferences
                  recorded.
                </div>
              )}
            </div>
          </div>
        </Card>

        <div
          className={
            styles.detailRightColumn
          }
        >
          <Card
            className={
              styles.detailPanel
            }
          >
            <h2>Submitted Assets &amp; 3-Lens Benchmark</h2>

            <ApplicationAttachmentsBar
              application={{
                id: application.id,
                company: application.company,
                client: application.client?.name || '',
                tailoredResumeText: application.tailoredResumeText || '',
                resume: application.resume?.name || '',
                hasProofSnapshot: Boolean(application.hasProofSnapshot),
              }}
              canUploadProof={false}
            />

            <ThreeLensScorecard
              atsScore={liveScore?.atsScore ?? application.atsScore}
              recruiterScore={liveScore?.recruiterScore ?? application.recruiterScore}
              hiringManagerScore={liveScore?.hiringManagerScore ?? application.hiringManagerScore}
              scoringSource={liveScore?.scoringSource || application.scoringSource || ''}
              missingTopKeywords={
                liveScore?.missingTopKeywords ||
                application.scoringSummary?.missingTopKeywords ||
                []
              }
              improvements={
                liveScore?.improvements ||
                application.scoringSummary?.improvements ||
                []
              }
              aiVerdict={liveScore?.aiVerdict || application.scoringSummary?.aiVerdict || ''}
              runningFreeAi={scoringFreeAi}
              onRunFreeAi={async () => {
                if (!application.id) return;
                setScoringFreeAi(true);
                try {
                  const token = await getAuditorAccessToken();
                  const res = await fetch(
                    `/api/applications/${encodeURIComponent(application.id)}/score`,
                    {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}` },
                    }
                  );
                  const data = await res.json().catch(() => ({}));
                  if (res.ok && data.benchmark) {
                    setLiveScore(data.benchmark);
                  }
                } finally {
                  setScoringFreeAi(false);
                }
              }}
            />

            <div className="mt-4">
              <label>
                Submission Notes
              </label>

              <div
                className={
                  styles.notesBox
                }
              >
                {otherDetails.length
                  ? otherDetails.join(
                      ' • '
                    )
                  : application.feedback ||
                    'No submission notes recorded.'}
              </div>
            </div>
          </Card>

          <Card
            className={
              styles.detailPanel
            }
          >
            <h2
              className={
                styles.centerText
              }
            >
              Audit Actions
            </h2>

            <div
              className={
                styles.actionGrid
              }
            >
              <Button
                tone="success"
                icon={FiCheckCircle}
                onClick={() =>
                  openModal('pass')
                }
              >
                Pass Audit
              </Button>

              <Button
                tone="warning"
                icon={FiAlertCircle}
                onClick={() =>
                  openModal('query')
                }
              >
                Raise Query
              </Button>

              <Button
                tone="primary"
                icon={FiSend}
                onClick={() =>
                  openModal(
                    'correction'
                  )
                }
              >
                Request Correction
              </Button>

              <Button
                tone="danger"
                icon={FiAlertCircle}
                onClick={() =>
                  openModal(
                    'escalate'
                  )
                }
              >
                Escalate Case
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function AiAuditingPage({ onOpenAudit }) {
  const [limit, setLimit] = useState(20);
  const [scope, setScope] = useState('all'); // 'all' | 'pending'
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [scanError, setScanError] = useState('');
  const [watchtowerTick, setWatchtowerTick] = useState(0);

  const startScan = async () => {
    setScanning(true);
    setScanError('');
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch('/api/audits/ai-scan', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit, scope }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'AI scan failed.');
      setScanResult(payload);
      setWatchtowerTick((t) => t + 1);
    } catch (err) {
      setScanError(err.message || 'AI scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const renderCheckPill = (label, ok) => (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
        ok
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-rose-200 bg-rose-50 text-rose-700'
      }`}
    >
      {ok ? '✓' : '✕'} {label}
    </span>
  );

  return (
    <div className={styles.stack}>
      <PageTitle
        title="AI Quality & Integrity Scan"
        subtitle="Automatically picks up submitted applications to audit resume formatting, duplicate resumes (respecting client profile rules), submission snapshots, timing anomalies, and general errors."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => { setScope('high_risk'); setLimit(50); }}
          className={`rounded-2xl border p-4 text-left transition ${
            scope === 'high_risk'
              ? 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <strong className="block text-sm font-bold text-slate-950">High-Risk Batch (Up to 50)</strong>
          <small className="mt-0.5 block text-xs text-slate-500">Prioritizes flagged &amp; ATS &lt; 90 items</small>
        </button>

        <button
          type="button"
          onClick={() => setScope('all')}
          className={`rounded-2xl border p-4 text-left transition ${
            scope === 'all'
              ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <strong className="block text-sm font-bold text-slate-950">All Recent Applications</strong>
          <small className="mt-0.5 block text-xs text-slate-500">Auto-picks every submitted application</small>
        </button>

        <button
          type="button"
          onClick={() => { setScope('pending'); setLimit(20); }}
          className={`rounded-2xl border p-4 text-left transition ${
            scope === 'pending' && limit === 20
              ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <strong className="block text-sm font-bold text-slate-950">Pending Queue (Up to 20)</strong>
          <small className="mt-0.5 block text-xs text-slate-500">Unreviewed queue sweep</small>
        </button>

        <button
          type="button"
          onClick={() => setLimit(5)}
          className={`rounded-2xl border p-4 text-left transition ${
            limit === 5
              ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-100'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <strong className="block text-sm font-bold text-slate-950">Quick Sample (5)</strong>
          <small className="mt-0.5 block text-xs text-slate-500">Fast spot check on latest apps</small>
        </button>
      </div>

      {scanError && <Card><p className={styles.redText}>{scanError}</p></Card>}

      <div>
        <h2 className={styles.scanChecksTitle}>AI &amp; Anti-Exploit Checks Executed</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Card className={styles.checkCard}><div><strong><FiTarget /> Resume Format &amp; Template</strong><p>ApplyLoop Master Template sections, headers, dates &amp; completeness</p></div></Card>
          <Card className={styles.checkCard}><div><strong><FiShield /> Duplicate Resume Check</strong><p>Flags identical resumes reused across jobs (skipped if allowed on profile)</p></div></Card>
          <Card className={styles.checkCard}><div><strong><FiEye /> Snapshot Evidence Audit</strong><p>Flags missing confirmation snapshots and duplicate/reused proof images</p></div></Card>
          <Card className={styles.checkCard}><div><strong><FiClock /> Application Timing Audit</strong><p>Detects rapid-fire (&lt;5 min) bursts and slow (&gt;24–48h) turnaround</p></div></Card>
          <Card className={styles.checkCard}><div><strong><FiLink /> General Errors &amp; URL Check</strong><p>Validates job URL, JD completeness, duplicate job URLs &amp; missing fields</p></div></Card>
          <Card className={styles.checkCard}><div><strong><FiZap /> AI Quality &amp; Keyword Fit</strong><p>Runs Prompt Dept LLM &amp; JD keyword coverage audit per application</p></div></Card>
        </div>
      </div>

      <div className={styles.scanFooter}>
        {scanResult && <Button tone="outline" onClick={() => setScanResult(null)}>Clear Results</Button>}
        <Button icon={FiPlay} disabled={scanning} onClick={startScan}>
          {scanning ? 'Scanning Applications...' : 'Start AI Scan'}
        </Button>
      </div>

      {scanResult && (
        <Card>
          <div className={styles.sectionHead}>
            <div>
              <h2>
                Scan Results ({scanResult.scannedCount} Audited · {scanResult.flaggedCount} Flagged ·{' '}
                {scanResult.belowAtsThresholdCount || 0} Below 90 ATS)
              </h2>
              <p>
                ATS Benchmark: ≥{scanResult.atsThreshold || 90}% · Free AI Engine: {scanResult.model} ($0.00 token cost)
              </p>
            </div>
          </div>

          {(scanResult.results || []).length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No submitted applications found to scan yet.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {(scanResult.results || []).map((row) => (
                <article
                  key={row.auditId}
                  className={`rounded-xl border p-4 ${
                    row.passedThreshold
                      ? 'border-emerald-200 bg-emerald-50/25'
                      : 'border-rose-200 bg-rose-50/30'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-slate-950">
                          {row.company} — {row.position}
                        </strong>
                        <Badge tone={row.passedThreshold ? 'green' : 'red'}>
                          {row.passedThreshold ? 'Passed' : 'Flagged'} · {row.score}%
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Client: <strong className="text-slate-700">{row.clientName}</strong> · Applicant:{' '}
                        <strong className="text-slate-700">{row.applicantName}</strong>
                        {row.staticResumeAllowed ? ' · Static resume allowed by profile' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      onClick={() => onOpenAudit(row.auditId)}
                    >
                      Inspect Full Audit
                    </button>
                  </div>

                  {row.checks && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {renderCheckPill(`ATS ≥ 90 (${row.atsScore ?? '—'}%)`, row.meetsAtsThreshold)}
                      {renderCheckPill('Format', row.checks.formatOk)}
                      {renderCheckPill('Unique Resume', row.checks.duplicateResumeOk)}
                      {renderCheckPill('Snapshot', row.checks.snapshotOk)}
                      {renderCheckPill('Timing', row.checks.timingOk)}
                      {renderCheckPill('General / URL', row.checks.generalOk)}
                    </div>
                  )}

                  {Number.isFinite(Number(row.atsScore)) && (
                    <div className="mt-3">
                      <ThreeLensScorecard
                        atsScore={row.atsScore}
                        recruiterScore={row.recruiterScore}
                        hiringManagerScore={row.hiringManagerScore}
                        scoringSource={row.scoringSource}
                        missingTopKeywords={row.missingTopKeywords}
                        aiVerdict={row.aiVerdict}
                      />
                    </div>
                  )}

                  {Array.isArray(row.flags) && row.flags.length > 0 ? (
                    <ul className="mt-3 space-y-1 text-xs text-slate-700">
                      {row.flags.map((flag, idx) => (
                        <li key={`${row.auditId}-${idx}`} className="flex items-start gap-2">
                          <span
                            className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                              flag.severity === 'critical' ? 'bg-rose-600' : 'bg-amber-500'
                            }`}
                          />
                          <span>{flag.message}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2.5 text-xs font-medium text-emerald-700">{row.summary}</p>
                  )}
                </article>
              ))}
            </div>
          )}
        </Card>
      )}

      <OperationsWatchtowerPanel
        refreshSignal={watchtowerTick}
        title="Audit Watchtower — Client Timelines, Renewals, High Declines & Anti-Exploit"
      />
    </div>
  );
}

function ApplicationReviewsPage({ openReview }) {
  const [reviews, setReviews] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAuditorAccessToken();
        const res = await fetch('/api/audits/analytics', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok) setReviews(data.reviews || []);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filtered = reviews.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (!search.trim()) return true;
    return `${r.company} ${r.position} ${r.clientName} ${r.applicantName} ${r.auditorName} ${r.status}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  const exportCsv = () => {
    const header = ['Company', 'Position', 'Client', 'Applicant', 'Auditor', 'AI Score', 'Status', 'Updated'];
    const rows = filtered.map((r) => [r.company, r.position, r.clientName, r.applicantName, r.auditorName, r.aiScore ?? '', r.status, r.updatedAt || '']);
    const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `applyloop-audit-reviews-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={styles.stack}>
      <PageTitle
        title="Application Review Center"
        subtitle="Live audited applications and quality decisions"
        action={<Button tone="outline" icon={FiDownload} onClick={exportCsv}>Export CSV</Button>}
      />
      <Card>
        <div className={styles.toolbarLarge}>
          <label className={styles.search}>
            <FiSearch />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company, client, applicant..." />
          </label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="in_review">In Review</option>
            <option value="passed">Passed</option>
            <option value="revision_requested">Revision Requested</option>
            <option value="escalated">Escalated</option>
          </select>
        </div>
      </Card>
      <div className={styles.tableWrap}>
        {loading ? (
          <Card><p>Loading audit reviews...</p></Card>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>COMPANY / ROLE</th><th>CLIENT</th><th>APPLICANT</th><th>AUDITOR</th><th>AI SCORE</th><th>STATUS</th><th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.company}</strong><small>{row.position}</small></td>
                  <td>{row.clientName}</td>
                  <td>{row.applicantName}</td>
                  <td>{row.auditorName}</td>
                  <td>{row.aiScore !== null && row.aiScore !== undefined ? `${row.aiScore}%` : '—'}</td>
                  <td><Badge tone={row.status === 'passed' ? 'green' : row.status === 'escalated' ? 'red' : 'orange'}>{row.status}</Badge></td>
                  <td><button type="button" className={styles.linkButton} onClick={() => openReview(row.id)}>Open</button></td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan="7">No audit reviews found.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function TeamQualityPage() {
  const [scores, setScores] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAuditorAccessToken();
        const res = await fetch('/api/audits/analytics', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok) setScores(data.teamQualityScores || []);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <div className={styles.stack}>
      <PageTitle title="Team Quality Scores" subtitle="Live quality pass rates, ATS benchmarks, and complaint counts aggregated from completed audits" />
      <Card className={styles.tableCard}>
        <div className={styles.tableSectionTitle}><h2>Team Quality Performance</h2><p>Individual applicant quality pass rates, average ATS scores, complaints, and revision counts</p></div>
        {loading ? (
          <p className={styles.complaintEmpty}>Loading team quality scores...</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>APPLICANT</th><th>AUDITS</th><th>AVG ATS</th><th>COMPLAINTS</th><th>REVISIONS</th><th>ESCALATIONS</th><th>PASS RATE</th></tr></thead>
              <tbody>
                {scores.map((row) => (
                  <tr key={row.applicantUserId}>
                    <td><strong>{row.name}</strong><small>{row.email}</small></td>
                    <td>{row.totalAudits}</td>
                    <td>
                      {typeof row.avgAts === 'number' ? (
                        <Badge tone={row.avgAts >= 90 ? 'green' : row.avgAts >= 80 ? 'orange' : 'red'}>
                          {row.avgAts}/100
                        </Badge>
                      ) : (
                        <Badge tone="gray">—</Badge>
                      )}
                    </td>
                    <td>
                      <Badge tone={(row.complaintsCount || 0) > 0 ? 'red' : 'gray'}>
                        {row.complaintsCount || 0}
                      </Badge>
                    </td>
                    <td>{row.revisions}</td>
                    <td>{row.escalations}</td>
                    <td><Badge tone={row.passRate >= 85 ? 'green' : row.passRate >= 70 ? 'orange' : 'red'}>{row.passRate}%</Badge></td>
                  </tr>
                ))}
                {scores.length === 0 && (
                  <tr><td colSpan="7">No audited applicant records yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ComplaintsPage() {
  const [items, setItems] = useState([]);
  const [clientOptions, setClientOptions] = useState([]);
  const [applicantOptions, setApplicantOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clientId, setClientId] = useState('');
  const [applicantId, setApplicantId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('medium');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadComplaints = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch('/api/audits/complaints', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load complaints.');
      setItems(data.complaints || []);
      setClientOptions(data.options?.clients || []);
      setApplicantOptions(data.options?.applicants || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadComplaints();
  }, []);

  const handleSelectClient = (nextClientId) => {
    setClientId(nextClientId);
    const found = clientOptions.find((c) => c.id === nextClientId);
    if (found?.assignedApplicantId && !applicantId) {
      setApplicantId(found.assignedApplicantId);
    }
  };

  const createComplaint = async () => {
    if (!subject.trim() || !description.trim()) {
      setError('Please enter both a subject and complaint description.');
      return;
    }
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch('/api/audits/complaints', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: clientId || null,
          applicantId: applicantId || null,
          subject,
          description,
          severity,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to log complaint.');
      setSubject('');
      setDescription('');
      setClientId('');
      setApplicantId('');
      setSeverity('medium');
      setNotice('Complaint logged and synced to Audit Analytics & Trends.');
      await loadComplaints();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const updateComplaint = async (id, status) => {
    setError('');
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch('/api/audits/complaints', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Unable to update complaint.');
      }
      await loadComplaints();
    } catch (err) {
      setError(err.message);
    }
  };

  const openCount = items.filter((i) => i.status === 'open').length;
  const investigatingCount = items.filter((i) => i.status === 'investigating').length;
  const escalatedCount = items.filter((i) => i.status === 'escalated').length;
  const resolvedCount = items.filter((i) => i.status === 'resolved').length;

  const filteredItems = items.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return [
      item.subject,
      item.description,
      item.clientName,
      item.applicantName,
      item.severity,
      item.status,
    ]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const complaintMetrics = [
    { icon: FiAlertCircle, title: 'Open Complaints', value: String(openCount), note: 'Awaiting triage', tone: 'blue' },
    { icon: FiClock, title: 'Investigating', value: String(investigatingCount), note: 'Under active review', tone: 'orange' },
    { icon: FiAlertTriangle, title: 'Escalated', value: String(escalatedCount), note: 'Requires leadership action', tone: 'red', noteTone: escalatedCount > 0 ? 'red' : 'neutral' },
    { icon: FiCheckCircle, title: 'Resolved', value: String(resolvedCount), note: 'Closed cases', tone: 'green', noteTone: 'green' },
  ];

  return (
    <div className={styles.stack}>
      <div className={styles.metricsGrid}>
        {complaintMetrics.map((item) => <DashboardMetricCard key={item.title} item={item} />)}
      </div>

      {error && <Card><p className={styles.redText} style={{ margin: 0, fontSize: 13 }}>{error}</p></Card>}
      {notice && <Card><p className={styles.greenText} style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>{notice}</p></Card>}

      <Card className={styles.complaintFormCard}>
        <div className={styles.complaintFormHead}>
          <div>
            <h2>Log New Client Complaint</h2>
            <p>Link the complaining client and assigned applicant so complaints automatically roll up into Analytics &amp; Trends.</p>
          </div>
          <Badge tone={severity === 'critical' || severity === 'high' ? 'red' : severity === 'medium' ? 'orange' : 'blue'}>
            {severity.toUpperCase()} PRIORITY
          </Badge>
        </div>

        <div className={styles.formGrid}>
          <FormField label="Client">
            <select value={clientId} onChange={(e) => handleSelectClient(e.target.value)}>
              <option value="">Select complaining client (optional)...</option>
              {clientOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.email ? ` (${c.email})` : ''}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Applicant Involved">
            <select value={applicantId} onChange={(e) => setApplicantId(e.target.value)}>
              <option value="">Select applicant (auto-fills from client)...</option>
              {applicantOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}{a.email ? ` (${a.email})` : ''}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Subject">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Incorrect resume version submitted or slow velocity"
            />
          </FormField>

          <FormField label="Severity">
            <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="low">Low — Minor feedback</option>
              <option value="medium">Medium — Quality issue</option>
              <option value="high">High — Urgent client dissatisfaction</option>
              <option value="critical">Critical — Immediate escalation</option>
            </select>
          </FormField>

          <FormField label="Description" full>
            <textarea
              rows="3"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happened, which job/resume was affected, and what the client reported..."
            />
          </FormField>
        </div>

        <div className={styles.complaintFormFooter}>
          <span className={styles.complaintFormHint}>
            All logged complaints are immediately tracked under <strong>Analytics &amp; Trends</strong> and visible to Chief Auditor &amp; Operations.
          </span>
          <Button icon={FiSend} onClick={createComplaint} disabled={submitting}>
            {submitting ? 'Logging...' : 'Log Complaint'}
          </Button>
        </div>
      </Card>

      <Card className={styles.complaintsCard}>
        <div className={styles.complaintToolbar}>
          <div className={styles.filterPills}>
            {[
              ['all', `All (${items.length})`],
              ['open', `Open (${openCount})`],
              ['investigating', `Investigating (${investigatingCount})`],
              ['escalated', `Escalated (${escalatedCount})`],
              ['resolved', `Resolved (${resolvedCount})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={cx(styles.filterPill, statusFilter === key && styles.filterPillActive)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={styles.inlineSearch}>
            <FiSearch />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by client, applicant, or subject..."
            />
          </div>
        </div>

        {loading ? (
          <div className={styles.complaintEmpty}>Loading logged complaints...</div>
        ) : filteredItems.length === 0 ? (
          <div className={styles.complaintEmpty}>
            {items.length === 0
              ? 'No client complaints logged yet. Use the form above to record any client quality or communication issues.'
              : 'No complaints match the current filter.'}
          </div>
        ) : (
          filteredItems.map((item) => (
            <div className={styles.complaintRow} key={item.id}>
              <div className={styles.complaintIcon}><FiMessageSquare /></div>
              <div className={styles.complaintBody}>
                <div className={styles.complaintTop}>
                  <Badge tone={item.severity === 'critical' || item.severity === 'high' ? 'red' : item.severity === 'medium' ? 'orange' : 'blue'}>
                    {String(item.severity || 'medium').toUpperCase()}
                  </Badge>
                  <Badge tone={item.status === 'resolved' ? 'green' : item.status === 'escalated' ? 'red' : 'blue'}>
                    {String(item.status || 'open').replace(/_/g, ' ').toUpperCase()}
                  </Badge>
                  {item.created_at && (
                    <span className={styles.incidentTime}>{formatAuditAge(item.created_at)}</span>
                  )}
                </div>
                <h3>{item.subject}</h3>
                <p>{item.description}</p>
                <div className={styles.complaintMeta}>
                  <span><FiUser /> Client: <strong>{item.clientName || 'Not linked'}</strong></span>
                  <span><FiUsers /> Applicant: <strong>{item.applicantName || 'Not linked'}</strong></span>
                  {item.applicationCompany && (
                    <span><FiFileText /> App: <strong>{item.applicationCompany}</strong></span>
                  )}
                </div>
                {item.status !== 'resolved' && (
                  <div className={styles.complaintActions}>
                    <button type="button" onClick={() => updateComplaint(item.id, 'investigating')}>Investigate</button>
                    <button type="button" onClick={() => updateComplaint(item.id, 'escalated')}>Escalate</button>
                    <button type="button" onClick={() => updateComplaint(item.id, 'resolved')}>Mark Resolved</button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </Card>

      <ClientApplicantChatsOversight
        title="Client ↔ Applicant Message Audit Trail"
        subtitle="Audit live conversations between Clients and Applicants for compliance and complaint investigation."
      />
    </div>
  );
}

function ReportsPage() {
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAuditorAccessToken();
        const res = await fetch('/api/audits/analytics', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok) setAnalytics(data);
      } catch {
        // ignore
      }
    })();
    return () => { active = false; };
  }, []);

  const downloadCsv = (filename, headers, rows) => {
    const csv = [headers, ...rows].map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={styles.stack}>
      <PageTitle title="Audit Reports" subtitle="Generate and download live CSV audit exports" />
      <div className={styles.reportGrid}>
        <Card className={styles.reportCard}>
          <div className={cx(styles.reportIcon, styles.report_blue)}><FiFileText /></div>
          <h3>Audit Queue &amp; Reviews Export</h3>
          <p>{analytics?.reviews?.length ?? 0} total audited applications ready to export.</p>
          <Button
            tone="outline"
            icon={FiDownload}
            onClick={() =>
              downloadCsv(
                `applyloop-audits-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Company', 'Position', 'Client', 'Applicant', 'Auditor', 'Status', 'AI Score'],
                (analytics?.reviews || []).map((r) => [r.company, r.position, r.clientName, r.applicantName, r.auditorName, r.status, r.aiScore ?? ''])
              )
            }
          >
            Download CSV
          </Button>
        </Card>
        <Card className={styles.reportCard}>
          <div className={cx(styles.reportIcon, styles.report_green)}><FiUsers /></div>
          <h3>Applicant Issues &amp; Quality Export</h3>
          <p>{analytics?.applicantIssues?.length ?? 0} applicant quality &amp; issue summaries ready to export.</p>
          <Button
            tone="outline"
            icon={FiDownload}
            onClick={() =>
              downloadCsv(
                `applyloop-applicant-issues-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Applicant', 'Email', 'Total Apps', 'Avg ATS', 'ATS < 90', 'Missing Snapshots', 'Complaints', 'Revisions', 'Escalations', 'Pass Rate (%)', 'Risk Level'],
                (analytics?.applicantIssues || []).map((s) => [
                  s.name,
                  s.email,
                  s.totalApps,
                  s.avgAts ?? '',
                  s.belowAts90Count,
                  s.missingSnapshotCount,
                  s.complaintsCount,
                  s.revisions,
                  s.escalations,
                  s.passRate,
                  s.riskLevel,
                ])
              )
            }
          >
            Download CSV
          </Button>
        </Card>
        <Card className={styles.reportCard}>
          <div className={cx(styles.reportIcon, styles.report_red)}><FiMessageSquare /></div>
          <h3>Client Complaints &amp; Risk Export</h3>
          <p>{analytics?.clientComplaintsTracker?.length ?? 0} client complaint &amp; satisfaction summaries ready to export.</p>
          <Button
            tone="outline"
            icon={FiDownload}
            onClick={() =>
              downloadCsv(
                `applyloop-client-complaints-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Client', 'Assigned Applicant', 'Total Complaints', 'Open Complaints', 'Avg ATS', 'Client Rating', 'Declined Apps', 'Risk Level'],
                (analytics?.clientComplaintsTracker || []).map((c) => [
                  c.name,
                  c.assignedApplicantName,
                  c.totalComplaints,
                  c.openComplaints,
                  c.avgAts ?? '',
                  c.avgRating ?? '',
                  c.declinedCount,
                  c.riskLevel,
                ])
              )
            }
          >
            Download CSV
          </Button>
        </Card>
      </div>
    </div>
  );
}

function AnalyticsPage() {
  const { user } = useAuth();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [windowDays, setWindowDays] = useState(30);
  const [applicantFilter, setApplicantFilter] = useState('issues');
  const [clientFilter, setClientFilter] = useState('complaining');
  const [search, setSearch] = useState('');
  const [applicantPage, setApplicantPage] = useState(1);
  const [clientPage, setClientPage] = useState(1);
  const PAGE_SIZE = 10;

  const loadAnalytics = async (days = windowDays) => {
    setLoading(true);
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch(`/api/audits/analytics?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setAnalytics(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics(windowDays);
  }, [windowDays]);

  const summary = analytics?.summary || {};
  const applicantIssues = analytics?.applicantIssues || [];
  const clientComplaintsTracker = analytics?.clientComplaintsTracker || [];
  const issueCategories = analytics?.issueCategories || [];
  const scoreBenchmarks = analytics?.scoreBenchmarks || [];
  const weeklyTrend = analytics?.weeklyTrend || [];
  const recentIncidents = analytics?.recentIncidents || [];

  const q = search.trim().toLowerCase();

  const visibleApplicants = applicantIssues.filter((item) => {
    if (applicantFilter === 'issues' && item.totalIssueCount === 0) return false;
    if (!q) return true;
    return [item.name, item.email, ...(item.issueTags || []), ...(item.clientsComplaining || [])]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const visibleClients = clientComplaintsTracker.filter((item) => {
    if (clientFilter === 'complaining' && item.totalComplaints === 0 && !item.hasFriction) return false;
    if (!q) return true;
    return [item.name, item.email, item.assignedApplicantName, item.latestComplaint?.subject]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const applicantTotalPages = Math.max(1, Math.ceil(visibleApplicants.length / PAGE_SIZE));
  const safeApplicantPage = Math.min(applicantPage, applicantTotalPages);
  const pagedApplicants = visibleApplicants.slice(
    (safeApplicantPage - 1) * PAGE_SIZE,
    safeApplicantPage * PAGE_SIZE
  );

  const clientTotalPages = Math.max(1, Math.ceil(visibleClients.length / PAGE_SIZE));
  const safeClientPage = Math.min(clientPage, clientTotalPages);
  const pagedClients = visibleClients.slice(
    (safeClientPage - 1) * PAGE_SIZE,
    safeClientPage * PAGE_SIZE
  );

  const liveMetrics = [
    {
      title: 'Applicants With Issues',
      value: String(summary.applicantsWithIssuesCount ?? 0),
      note: `${summary.belowAts90Total ?? 0} apps ATS < 90 · ${summary.missingSnapshotTotal ?? 0} missing proof`,
      tone: (summary.applicantsWithIssuesCount ?? 0) > 0 ? 'red' : 'green',
      noteTone: (summary.applicantsWithIssuesCount ?? 0) > 0 ? 'red' : 'green',
      icon: FiUsers,
    },
    {
      title: 'Clients Complaining',
      value: String(summary.clientsComplainingCount ?? 0),
      note: `${summary.openComplaints ?? 0} open · ${summary.resolvedComplaints ?? 0} resolved`,
      tone: (summary.openComplaints ?? 0) > 0 ? 'red' : 'blue',
      noteTone: (summary.openComplaints ?? 0) > 0 ? 'red' : 'neutral',
      icon: FiMessageSquare,
    },
    {
      title: 'Avg ATS Benchmark',
      value: typeof summary.avgAts === 'number' ? `${summary.avgAts}/100` : '—',
      note: `Rec ${summary.avgRecruiter ?? '—'} · HM ${summary.avgHiringManager ?? '—'} (Target ≥ 90)`,
      tone: (summary.avgAts ?? 0) >= 90 ? 'green' : 'orange',
      noteTone: (summary.avgAts ?? 0) >= 90 ? 'green' : 'red',
      icon: FiTarget,
    },
    {
      title: 'Audit Pass Rate',
      value: `${summary.passRate ?? 0}%`,
      note: `${summary.passed ?? 0} passed · ${summary.revisionRequested ?? 0} rev · ${summary.escalated ?? 0} esc`,
      tone: (summary.passRate ?? 0) >= 85 ? 'green' : 'orange',
      noteTone: (summary.passRate ?? 0) >= 85 ? 'green' : 'neutral',
      icon: FiCheckCircle,
    },
  ];

  const maxCategoryCount = Math.max(1, ...issueCategories.map((c) => c.count || 0));
  const trendValues = weeklyTrend.map((w) => (typeof w.avgAts === 'number' ? w.avgAts : 0));
  const trendLabels = weeklyTrend.map((w) => w.label);
  const hasTrendData = trendValues.some((v) => v > 0);

  return (
    <div className={styles.stack}>
      <div className={styles.analyticsTopBar}>
        <div className={styles.windowGroup}>
          {[
            [7, 'Last 7d'],
            [30, 'Last 30d'],
            [90, 'Last 90d'],
            [0, 'All Time'],
          ].map(([days, label]) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              className={cx(styles.windowBtn, windowDays === days && styles.windowBtnActive)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.inlineSearch}>
          <FiSearch />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search applicant, client, or issue..."
          />
        </div>
      </div>

      <div className={styles.metricsGrid}>
        {liveMetrics.map((item) => <DashboardMetricCard key={item.title} item={item} />)}
      </div>

      {/* 1. Which Applicants Had Issues & Which Clients Are Complaining */}
      <div className={styles.analyticsGridTwo}>
        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>Applicants With Issues</h2>
              <p>Ranked by complaints, ATS &lt; 90 flags, missing snapshots, duplicate resumes, revisions, and declines.</p>
            </div>
            <div className={styles.filterPills}>
              <button
                type="button"
                onClick={() => setApplicantFilter('issues')}
                className={cx(styles.filterPill, applicantFilter === 'issues' && styles.filterPillActive)}
              >
                Issues Only ({applicantIssues.filter((a) => a.totalIssueCount > 0).length})
              </button>
              <button
                type="button"
                onClick={() => setApplicantFilter('all')}
                className={cx(styles.filterPill, applicantFilter === 'all' && styles.filterPillActive)}
              >
                All ({applicantIssues.length})
              </button>
            </div>
          </div>

          {loading ? (
            <div className={styles.complaintEmpty}>Loading applicant issue telemetry...</div>
          ) : visibleApplicants.length === 0 ? (
            <div className={styles.complaintEmpty}>
              {applicantFilter === 'issues'
                ? 'No applicants currently have open quality issues in this window.'
                : 'No applicant activity found.'}
            </div>
          ) : (
            <div className={styles.issueCardList}>
              {pagedApplicants.map((item) => (
                <div
                  key={item.applicantUserId}
                  className={cx(
                    styles.issueEntityCard,
                    item.riskLevel === 'critical'
                      ? styles.issueEntityCritical
                      : item.riskLevel === 'warning'
                      ? styles.issueEntityWarning
                      : styles.issueEntityHealthy
                  )}
                >
                  <div className={styles.issueEntityTop}>
                    <div className={styles.issueEntityIdentity}>
                      <strong>{item.name}</strong>
                      <span>{item.email || 'Applicant'} · {item.totalApps} app{item.totalApps === 1 ? '' : 's'} · {item.totalAudits} audit{item.totalAudits === 1 ? '' : 's'}</span>
                    </div>
                    <Badge tone={item.riskLevel === 'critical' ? 'red' : item.riskLevel === 'warning' ? 'orange' : 'green'}>
                      {item.riskLevel === 'critical' ? 'HIGH RISK' : item.riskLevel === 'warning' ? 'NEEDS ATTENTION' : 'HEALTHY'}
                    </Badge>
                  </div>

                  <div className={styles.issueStatsRow}>
                    <span className={cx(styles.miniStatChip, typeof item.avgAts === 'number' && item.avgAts < 90 ? styles.miniStatChipDanger : styles.miniStatChipSuccess)}>
                      ATS: {item.avgAts ?? '—'}
                    </span>
                    <span className={styles.miniStatChip}>Rec: {item.avgRecruiter ?? '—'}</span>
                    <span className={styles.miniStatChip}>HM: {item.avgHiringManager ?? '—'}</span>
                    <span className={cx(styles.miniStatChip, item.complaintsCount > 0 && styles.miniStatChipDanger)}>
                      Complaints: {item.complaintsCount}
                    </span>
                    <span className={cx(styles.miniStatChip, item.missingSnapshotCount > 0 && styles.miniStatChipWarn)}>
                      No Proof: {item.missingSnapshotCount}
                    </span>
                    {item.avgClientRating !== null && (
                      <span className={cx(styles.miniStatChip, item.avgClientRating <= 3 ? styles.miniStatChipDanger : styles.miniStatChipSuccess)}>
                        Rating: {item.avgClientRating}★
                      </span>
                    )}
                  </div>

                  {item.issueTags.length > 0 && (
                    <div className={styles.issueTagRow}>
                      {item.issueTags.map((tag) => (
                        <span
                          key={tag}
                          className={cx(
                            styles.issueTag,
                            !tag.includes('Complaint') && !tag.includes('Escalation') && !tag.includes('Duplicate') && !tag.includes('ATS')
                              ? styles.issueTagWarn
                              : ''
                          )}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {item.clientsComplaining.length > 0 && (
                    <p className={styles.issueSubNote}>
                      <strong>Complaining Client(s):</strong> {item.clientsComplaining.join(', ')}
                    </p>
                  )}
                </div>
              ))}
              {visibleApplicants.length > PAGE_SIZE && (
                <div className={styles.pagerBar} style={{ borderRadius: 10, border: '1px solid #e2e8f0' }}>
                  <span>Page {safeApplicantPage} of {applicantTotalPages} ({visibleApplicants.length} total)</span>
                  <div className={styles.pagerControls}>
                    <button type="button" disabled={safeApplicantPage <= 1} onClick={() => setApplicantPage((p) => Math.max(1, p - 1))}>← Prev</button>
                    <button type="button" disabled={safeApplicantPage >= applicantTotalPages} onClick={() => setApplicantPage((p) => Math.min(applicantTotalPages, p + 1))}>Next →</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>Clients Complaining &amp; Friction Risk</h2>
              <p>Shows which clients filed complaints, gave low ratings, or have below-benchmark applications.</p>
            </div>
            <div className={styles.filterPills}>
              <button
                type="button"
                onClick={() => setClientFilter('complaining')}
                className={cx(styles.filterPill, clientFilter === 'complaining' && styles.filterPillActive)}
              >
                Flagged ({clientComplaintsTracker.filter((c) => c.totalComplaints > 0 || c.hasFriction).length})
              </button>
              <button
                type="button"
                onClick={() => setClientFilter('all')}
                className={cx(styles.filterPill, clientFilter === 'all' && styles.filterPillActive)}
              >
                All ({clientComplaintsTracker.length})
              </button>
            </div>
          </div>

          {loading ? (
            <div className={styles.complaintEmpty}>Loading client complaint &amp; risk tracker...</div>
          ) : visibleClients.length === 0 ? (
            <div className={styles.complaintEmpty}>
              {clientFilter === 'complaining'
                ? 'No clients have complaints or friction flags in this window.'
                : 'No clients found.'}
            </div>
          ) : (
            <div className={styles.issueCardList}>
              {pagedClients.map((client) => (
                <div
                  key={client.clientId}
                  className={cx(
                    styles.issueEntityCard,
                    client.riskLevel === 'critical'
                      ? styles.issueEntityCritical
                      : client.riskLevel === 'warning'
                      ? styles.issueEntityWarning
                      : styles.issueEntityHealthy
                  )}
                >
                  <div className={styles.issueEntityTop}>
                    <div className={styles.issueEntityIdentity}>
                      <strong>{client.name}</strong>
                      <span>Assigned Applicant: <strong>{client.assignedApplicantName}</strong> · {client.totalApps} app{client.totalApps === 1 ? '' : 's'}</span>
                    </div>
                    <Badge tone={client.openComplaints > 0 ? 'red' : client.riskLevel === 'warning' ? 'orange' : 'green'}>
                      {client.openComplaints > 0
                        ? `${client.openComplaints} OPEN COMPLAINT${client.openComplaints === 1 ? '' : 'S'}`
                        : client.totalComplaints > 0
                        ? `${client.totalComplaints} RESOLVED`
                        : client.riskLevel === 'warning'
                        ? 'FRICTION RISK'
                        : 'SATISFIED'}
                    </Badge>
                  </div>

                  <div className={styles.issueStatsRow}>
                    <span className={cx(styles.miniStatChip, client.totalComplaints > 0 && styles.miniStatChipDanger)}>
                      Complaints: {client.totalComplaints}
                    </span>
                    <span className={cx(styles.miniStatChip, typeof client.avgAts === 'number' && client.avgAts < 90 ? styles.miniStatChipDanger : styles.miniStatChipSuccess)}>
                      Avg ATS: {client.avgAts ?? '—'}
                    </span>
                    <span className={cx(styles.miniStatChip, client.belowAts90Count > 0 && styles.miniStatChipWarn)}>
                      ATS &lt; 90: {client.belowAts90Count}
                    </span>
                    <span className={cx(styles.miniStatChip, client.declinedCount > 0 && styles.miniStatChipWarn)}>
                      Declined: {client.declinedCount}
                    </span>
                    {client.avgRating !== null && (
                      <span className={cx(styles.miniStatChip, client.avgRating <= 3 ? styles.miniStatChipDanger : styles.miniStatChipSuccess)}>
                        Rating: {client.avgRating}★
                      </span>
                    )}
                  </div>

                  {client.latestComplaint ? (
                    <p className={styles.issueSubNote}>
                      <strong>Latest Complaint ({String(client.latestComplaint.severity || '').toUpperCase()}):</strong>{' '}
                      {client.latestComplaint.subject} — <em>{client.latestComplaint.status}</em>
                    </p>
                  ) : client.latestRatingNote ? (
                    <p className={styles.issueSubNote}>
                      <strong>Client Rating Feedback:</strong> {client.latestRatingNote}
                    </p>
                  ) : null}
                </div>
              ))}
              {visibleClients.length > PAGE_SIZE && (
                <div className={styles.pagerBar} style={{ borderRadius: 10, border: '1px solid #e2e8f0' }}>
                  <span>Page {safeClientPage} of {clientTotalPages} ({visibleClients.length} total)</span>
                  <div className={styles.pagerControls}>
                    <button type="button" disabled={safeClientPage <= 1} onClick={() => setClientPage((p) => Math.max(1, p - 1))}>← Prev</button>
                    <button type="button" disabled={safeClientPage >= clientTotalPages} onClick={() => setClientPage((p) => Math.min(clientTotalPages, p + 1))}>Next →</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* 2. Root-Cause Issue Breakdown + 3-Lens Quality Health */}
      <div className={styles.analyticsGridTwo}>
        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>Root-Cause Issue Breakdown</h2>
              <p>What is driving quality defects across the platform right now.</p>
            </div>
          </div>
          <div className={styles.barList}>
            {issueCategories.map((cat) => {
              const pct = cat.count > 0 ? Math.max(6, Math.round((cat.count / maxCategoryCount) * 100)) : 0;
              const fillColor =
                cat.tone === 'red' ? '#e11d48' : cat.tone === 'orange' ? '#f59e0b' : cat.tone === 'purple' ? '#7c3aed' : '#2563eb';
              return (
                <div key={cat.key}>
                  <div className={styles.barItemHead}>
                    <span>{cat.label}</span>
                    <strong>{cat.count}</strong>
                  </div>
                  <div className={styles.barTrack}>
                    <div className={styles.barFill} style={{ width: `${pct}%`, backgroundColor: fillColor }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>3-Lens Quality &amp; Compliance Benchmarks</h2>
              <p>Live platform averages across ATS, Recruiter, Hiring Manager, proof, and audit resolution.</p>
            </div>
          </div>
          <div className={styles.barList}>
            {scoreBenchmarks.map((bm) => {
              const fillColor =
                bm.tone === 'green' ? '#10b981' : bm.tone === 'red' ? '#e11d48' : bm.tone === 'orange' ? '#f59e0b' : '#2563eb';
              return (
                <div key={bm.label}>
                  <div className={styles.barItemHead}>
                    <span>{bm.label}</span>
                    <strong>{bm.hasData ? `${bm.value}%` : 'No data yet'}</strong>
                  </div>
                  <div className={styles.barTrack}>
                    <div className={styles.barFill} style={{ width: `${bm.hasData ? bm.value : 0}%`, backgroundColor: fillColor }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* 3. Live 6-Week ATS Quality Trend & Recent Incidents */}
      <div className={styles.analyticsGridTwo}>
        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>6-Week ATS Quality Trend</h2>
              <p>Weekly average ATS score across submitted applications (benchmark target: 90).</p>
            </div>
          </div>
          {hasTrendData ? (
            <MiniLineChart
              values={trendValues}
              labels={trendLabels}
              color="#2563eb"
              min={0}
              max={100}
            />
          ) : (
            <div className={styles.complaintEmpty}>No scored applications in the past 6 weeks yet.</div>
          )}
        </Card>

        <Card className={styles.analyticsCard}>
          <div className={styles.analyticsCardHead}>
            <div>
              <h2>Recent Complaints, Escalations &amp; Audit Flags</h2>
              <p>Unified live timeline across complaints, staff escalations, audit revisions, and low ratings.</p>
            </div>
          </div>
          {recentIncidents.length === 0 ? (
            <div className={styles.complaintEmpty}>No complaints, escalations, or audit incidents recorded yet.</div>
          ) : (
            <div className={styles.issueCardList}>
              {recentIncidents.slice(0, 8).map((inc) => (
                <div key={inc.id} className={styles.incidentRow}>
                  <div>
                    <div className={styles.complaintTop}>
                      <Badge tone={inc.severity === 'critical' || inc.severity === 'high' ? 'red' : 'orange'}>
                        {inc.type}
                      </Badge>
                      <Badge tone={inc.status === 'resolved' ? 'green' : 'blue'}>
                        {String(inc.status || '').replace(/_/g, ' ')}
                      </Badge>
                    </div>
                    <h4>{inc.title}</h4>
                    <p>{inc.detail}</p>
                    <p style={{ marginTop: 4, color: '#64748b', fontSize: 11.5 }}>
                      Client: <strong>{inc.clientName}</strong> · Applicant: <strong>{inc.applicantName}</strong>
                    </p>
                  </div>
                  <span className={styles.incidentTime}>{formatAuditAge(inc.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {user?.role === USER_ROLES.CHIEF_AUDITOR && (
        <TokenObservabilityPanel compact />
      )}
    </div>
  );
}

function PersonalSettings({ designation = 'Team Auditor' }) {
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

  useEffect(() => {
    setFullName(user?.name || '');
    setPhone(user?.phone || '');
    setCountry(user?.country || '');
    setTimezone(user?.timezone || '');
  }, [user]);

  return (
    <div className={styles.profileForm}>
      {profileNotice && <p style={{ fontSize: 13, fontWeight: 600, color: '#1f56c6' }}>{profileNotice}</p>}
      <div className={styles.formGrid}>
        <FormField label="Full Name" full><input value={fullName} onChange={(e) => setFullName(e.target.value)} /></FormField>
        <FormField label="Designation" full><input value={designation} readOnly /></FormField>
        <FormField label="Email Address"><input value={user?.email || ''} readOnly /></FormField>
        <FormField label="Phone Number"><input value={phone} onChange={(e) => setPhone(e.target.value)} /></FormField>
        <FormField label="Country"><input value={country} onChange={(e) => setCountry(e.target.value)} /></FormField>
        <FormField label="Timezone"><input value={timezone} onChange={(e) => setTimezone(e.target.value)} /></FormField>
      </div>
      <Button
        className={styles.saveSmall}
        onClick={async () => {
          const res = await updateProfile({ name: fullName, phone, country, timezone });
          setProfileNotice(res.success ? 'Profile saved.' : res.error || 'Could not save profile.');
        }}
      >
        Save Changes
      </Button>
      <h2 className={styles.profileSectionTitle}>Security</h2>
      {passwordNotice && <p style={{ fontSize: 13, fontWeight: 600, color: '#1f56c6' }}>{passwordNotice}</p>}
      <div className={styles.formGrid}>
        <FormField label="Current Password" full><input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></FormField>
        <FormField label="New Password" full><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></FormField>
        <FormField label="Confirm New Password" full><input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></FormField>
      </div>
      <Button
        className={styles.saveSmall}
        onClick={async () => {
          if (newPassword !== confirmPassword) {
            setPasswordNotice('New passwords do not match.');
            return;
          }
          const res = await changePassword({ currentPassword, newPassword });
          setPasswordNotice(res.success ? 'Password updated.' : res.error || 'Could not update password.');
          if (res.success) {
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
          }
        }}
      >
        Update Password
      </Button>
    </div>
  );
}

function AuditRulesSettings() {
  const [rules, setRules] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAuditorAccessToken();
        const res = await fetch('/api/audits/rules', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (active && res.ok) {
          setRules(data.rules);
          setCanEdit(Boolean(data.canEdit));
        }
      } catch {
        // ignore
      }
    })();
    return () => { active = false; };
  }, []);

  if (!rules) return <Card><p>Loading audit rules...</p></Card>;

  return (
    <div className={styles.rulesStack}>
      {notice && <Card><p style={{ color: '#15803d', fontWeight: 600 }}>{notice}</p></Card>}
      <Card className={styles.settingsPanel}>
        <div className={styles.panelHeading}><FiShield /><h2>Audit Rules &amp; Quality Thresholds</h2></div>
        <div className={styles.twoColumnCompact}>
          <FormField label="Random Sample Percentage (%)">
            <input type="number" min="5" max="100" disabled={!canEdit} value={rules.random_sample_percent ?? 20} onChange={(e) => setRules((r) => ({ ...r, random_sample_percent: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Minimum Quality Score (%)">
            <input type="number" min="0" max="100" disabled={!canEdit} value={rules.min_quality_score ?? 85} onChange={(e) => setRules((r) => ({ ...r, min_quality_score: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Minimum ATS Score (%)">
            <input type="number" min="0" max="100" disabled={!canEdit} value={rules.min_ats_score ?? 80} onChange={(e) => setRules((r) => ({ ...r, min_ats_score: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Max Revisions Before Escalation">
            <input type="number" min="1" max="10" disabled={!canEdit} value={rules.max_revisions_before_escalation ?? 3} onChange={(e) => setRules((r) => ({ ...r, max_revisions_before_escalation: Number(e.target.value) }))} />
          </FormField>
        </div>
        {canEdit ? (
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setNotice('');
              try {
                const token = await getAuditorAccessToken();
                const res = await fetch('/api/audits/rules', {
                  method: 'PATCH',
                  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify(rules),
                });
                const data = await res.json().catch(() => ({}));
                setNotice(res.ok ? 'Audit rules saved.' : data.error || 'Unable to save rules.');
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? 'Saving...' : 'Save Audit Rules (Chief Auditor)'}
          </Button>
        ) : (
          <p style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>
            Audit rules are read-only for Team Auditors. Only the Chief Auditor can modify platform thresholds.
          </p>
        )}
      </Card>
    </div>
  );
}

function SettingsPage({ designation = 'Team Auditor' }) {
  const [tab, setTab] = useState('personal');
  return <div className={styles.stack}><PageTitle
      title="Profile & Settings"
      subtitle="Manage your account settings and preferences."
    /><img src="/images/team-auditor-profile.png" className={styles.profilePhoto} alt="Profile" /><div className={styles.profileTabs}><button className={tab === 'personal' ? styles.profileTabActive : ''} onClick={() => setTab('personal')}>Personal Information</button><button className={tab === 'rules' ? styles.profileTabActive : ''} onClick={() => setTab('rules')}>Audit Rules</button></div>{tab === 'personal' ? <><PersonalSettings designation={designation} /><div style={{ marginTop: 20 }}><OrgChartPanel /></div></> : <AuditRulesSettings />}</div>;
}

function Modal({ title, subtitle, children, footer, onClose, wide = false }) {
  return <div className={styles.modalWrap}><button className={styles.modalBackdrop} onClick={onClose} aria-label="Close modal" /><div className={cx(styles.modalCard, wide && styles.modalWide)}><header><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div><button onClick={onClose}><FiX /></button></header><div className={styles.modalBody}>{children}</div>{footer ? <footer>{footer}</footer> : null}</div></div>;
}

function ReportModal({ type, onClose }) {
  const title = reportTitles[type] || reportTitles.daily;
  const innerTitle = title.replace('Generate ', '');
  return <Modal title={title} onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button>Generate & Download</Button></>}><div className={styles.reportModalBanner}><strong>{innerTitle}</strong><span>Configure report parameters and export format</span></div><FormField label="Date Range"><select><option>Today</option><option>Last 7 Days</option><option>This Month</option></select></FormField><div><span className={styles.fieldTitle}>Export Format</span><div className={styles.formatGrid}><button className={styles.formatSelected}><FiFileText /><span>PDF</span></button><button><FiFileText /><span>Excel</span></button><button><FiBarChart2 /><span>CSV</span></button></div></div><label className={styles.checkbox}><input type="checkbox" defaultChecked /> Include charts and visualizations</label><label className={styles.checkbox}><input type="checkbox" defaultChecked /> Include executive summary</label></Modal>;
}

function ActionModal({
  type,
  audit,
  onClose,
  onPassed,
}) {
  const [qualityScore, setQualityScore] =
    useState(100);
  const [comments, setComments] =
    useState('');
  const [submitting, setSubmitting] =
    useState(false);
  const [submitError, setSubmitError] =
    useState('');

  const handlePassAudit =
    async () => {
      if (!audit?.id) {
        setSubmitError(
          'The audit could not be identified.'
        );
        return;
      }

      try {
        setSubmitting(true);
        setSubmitError('');

        const supabase =
          createClient();

        const {
          data: {
            session,
          },
          error: sessionError,
        } =
          await supabase.auth
            .getSession();

        if (
          sessionError ||
          !session?.access_token
        ) {
          throw new Error(
            'Your session could not be verified.'
          );
        }

        const response =
          await fetch(
            `/api/audits/${encodeURIComponent(
              audit.id
            )}/approve`,
            {
              method: 'POST',
              headers: {
                Authorization:
                  `Bearer ${session.access_token}`,
                'Content-Type':
                  'application/json',
              },
              body:
                JSON.stringify({
                  qualityScore,
                  comments,
                }),
            }
          );

        const body =
          await response.json();

        if (!response.ok) {
          throw new Error(
            body.error ||
              'The audit could not be passed.'
          );
        }

        await onPassed?.(
          body.audit
        );

        onClose();
      } catch (error) {
        setSubmitError(
          error.message ||
            'The audit could not be passed.'
        );
      } finally {
        setSubmitting(false);
      }
    };

  if (type === 'pass') {
    return (
      <Modal
        title="Pass Audit"
        onClose={onClose}
        footer={
          <>
            <Button
              tone="outline"
              onClick={onClose}
            >
              Cancel
            </Button>

            <Button
              tone="success"
              onClick={
                handlePassAudit
              }
              disabled={
                submitting
              }
            >
              {submitting
                ? 'Passing...'
                : 'Pass Audit'}
            </Button>
          </>
        }
      >
        <div
          className={cx(
            styles.actionBanner,
            styles.actionGreen
          )}
        >
          <FiCheckCircle />

          <span>
            <strong>
              Audit Assessment
            </strong>

            <small>
              You are about to mark
              application{' '}
              {audit?.displayId ||
                'audit'}{' '}
              as passed.
            </small>
          </span>
        </div>

        <FormField
          label="Quality Score (0-100)"
        >
          <div
            className={
              styles.scoreSlider
            }
          >
            <input
              type="range"
              min="0"
              max="100"
              value={
                qualityScore
              }
              onChange={(
                event
              ) =>
                setQualityScore(
                  Number(
                    event.target
                      .value
                  )
                )
              }
            />

            <strong>
              {qualityScore}
            </strong>
          </div>
        </FormField>

        <FormField
          label="Audit Comments"
        >
          <textarea
            rows="5"
            value={comments}
            maxLength="5000"
            placeholder="Add any notes about the quality assessment..."
            onChange={(
              event
            ) =>
              setComments(
                event.target.value
              )
            }
          />
        </FormField>

        {submitError ? (
          <p>
            {submitError}
          </p>
        ) : null}
      </Modal>
    );
  }

  const handleAuditAction = async (actionName) => {
    if (!audit?.id) {
      setSubmitError('The audit could not be identified.');
      return;
    }
    if (!comments.trim()) {
      setSubmitError('Please enter notes before submitting.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const token = await getAuditorAccessToken();
      const res = await fetch(`/api/audits/${encodeURIComponent(audit.id)}/action`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: actionName, notes: comments }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to submit audit action.');
      if (onPassed) await onPassed(audit.id);
      onClose();
    } catch (err) {
      setSubmitError(err.message || 'Unable to submit audit action.');
    } finally {
      setSubmitting(false);
    }
  };

  if (type === 'query') return <Modal title="Raise Quality Query" onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone="warning" disabled={submitting} onClick={() => handleAuditAction('raise_query')}>{submitting ? 'Submitting...' : 'Raise Query'}</Button></>}><div className={cx(styles.actionBanner, styles.actionOrange)}><FiAlertCircle /><span><strong>Quality Issue Detected</strong><small>Document the quality concern for this application.</small></span></div><div className={styles.formGrid}><FormField label="Issue Description" full><textarea rows="6" value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Describe the quality issue in detail..." /></FormField></div>{submitError ? <p className={styles.redText}>{submitError}</p> : null}</Modal>;

  if (type === 'correction') return <Modal title="Request Correction" onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button disabled={submitting} onClick={() => handleAuditAction('request_correction')}>{submitting ? 'Sending...' : 'Send Request'}</Button></>}><div className={cx(styles.actionBanner, styles.actionBlue)}><FiSend /><span><strong>Correction Required</strong><small>Request corrections for this application.</small></span></div><div className={styles.formGrid}><FormField label="Required Corrections" full><textarea rows="7" value={comments} onChange={(e) => setComments(e.target.value)} placeholder="List specific corrections needed..." /></FormField></div>{submitError ? <p className={styles.redText}>{submitError}</p> : null}</Modal>;

  if (type === 'escalate') return <Modal title="Escalate Case" onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone="danger" disabled={submitting} onClick={() => handleAuditAction('escalate')}>{submitting ? 'Escalating...' : 'Escalate Now'}</Button></>}><div className={cx(styles.actionBanner, styles.actionRed)}><FiAlertCircle /><span><strong>Critical Issue - Escalation Required</strong><small>Escalate this application to Chief Auditor &amp; Owner.</small></span></div><div className={styles.formGrid}><FormField label="Escalation Reason" full><textarea rows="7" value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Explain why this case requires escalation..." /></FormField></div>{submitError ? <p className={styles.redText}>{submitError}</p> : null}</Modal>;

  return null;
}

function ComplaintModal({ type, item, onClose }) {
  const id = item?.id || 'CMP-067';
  if (type === 'resolved') return <Modal title="Mark as Resolved" subtitle={`Mark complaint ${id} as resolved? The client will be notified.`} onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button>Mark Resolved</Button></>} />;
  if (type === 'findings') return <Modal title={`Add Findings - ${id}`} onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button tone="purple">Save Findings</Button></>}><FormField label="Investigation Findings"><textarea rows="7" placeholder="Document investigation findings..." /></FormField><FormField label="Root Cause"><textarea rows="4" placeholder="Identify root cause..." /></FormField></Modal>;
  if (type === 'update') return <Modal title={`Update Status - ${id}`} onClose={onClose} footer={<><Button tone="outline" onClick={onClose}>Cancel</Button><Button>Update Status</Button></>}><FormField label="New Status"><input /></FormField><FormField label="Notes"><textarea rows="5" placeholder="Add status update notes..." /></FormField></Modal>;
  return null;
}

function PayoutBreakdownModal({ row, onClose }) {
  const person = row || teamRows[1];
  return <Modal title={person.name} subtitle={person.role} onClose={onClose} wide footer={<><Button tone="outline" onClick={onClose}>Close</Button><Button>Approve Payout — $454.00</Button></>}><div className={styles.personModalHeader}><span className={styles.initialAvatar}>{person.name.split(' ').map((part) => part[0]).join('')}</span><div className={styles.personModalStats}><div><span>Quality Score</span><strong className={styles.greenText}>{person.score}</strong></div><div><span>Applications</span><strong>{person.applications}</strong></div><div><span>Pass Rate</span><strong>{person.pass}</strong></div><div><span>Trend</span><strong className={styles.greenText}>↗ +2.3%</strong></div></div></div><div className={styles.earningsTitle}><h3><FiCheckCircle /> Activities & Earnings</h3><strong>+$490.00</strong></div><div className={styles.earningList}>{[['Completed 15 application audits', 'Jun 12, 2026', 'Audit', '+$150.00'], ['Cover letter quality review (10 apps)', 'Jun 11, 2026', 'Review', '+$100.00'], ['Quality performance bonus — 96% pass rate', 'Jun 10, 2026', 'Bonus', '+$70.00'], ['Completed 12 application audits', 'Jun 9, 2026', 'Audit', '+$120.00'], ['Peer quality review session', 'Jun 8, 2026', 'Review', '+$50.00']].map(([title, date, tag, amount]) => <div key={title}><span><strong>{title}</strong><small><FiClock /> {date} <Badge tone="green">{tag}</Badge></small></span><b className={styles.greenText}>{amount}</b></div>)}</div><div className={styles.earningsTitle}><h3><FiAlertCircle /> Deductions</h3><strong className={styles.redText}>-36.00</strong></div><div className={styles.earningList}>{[['QRY-888 — Quality query not resolved within SLA', 'Jun 12, 2026', 'Quality', '$-20.00'], ['CMP-061 — Client complaint (generic content)', 'Jun 10, 2026', 'Complaint', '$-16.00']].map(([title, date, tag, amount]) => <div key={title}><span><strong>{title}</strong><small><FiClock /> {date} <Badge tone="orange">{tag}</Badge></small></span><b className={styles.redText}>{amount}</b></div>)}</div><div className={styles.payoutSummary}><h3>Payout Summary</h3><div><span>Gross Earnings</span><strong>+$490.00</strong></div><div><span>Total Deductions</span><strong className={styles.redText}>-36.00</strong></div><div className={styles.approvedPayout}><span>$ &nbsp; Approved Payout</span><strong>$454.00</strong></div><footer><span>Period: Jun 7 – Jun 13, 2026</span><b>Awaiting approval</b></footer></div></Modal>;
}

export default function TeamAuditorPortal({
  basePath = '/team-auditor',
  portalTitle = 'Team Auditor',
  requiredRole = 'team_auditor',
}) {
  const router = useRouter();
  const {
    user,
    logout,
  } = useAuth();
  const hasWorkspaceAccess =
    user?.role === requiredRole;
  const segments = Array.isArray(router.query.section) ? router.query.section : router.query.section ? [router.query.section] : [];
  const section = routeToSection(segments);

  const roleKey =
    requiredRole ===
    USER_ROLES.CHIEF_AUDITOR
      ? USER_ROLES.CHIEF_AUDITOR
      : USER_ROLES.TEAM_AUDITOR;
  const detailId = section === 'queue' && segments[1] ? segments[1] : null;
  const [modal, setModal] = useState(null);
  const [selected, setSelected] = useState(null);
  const [auditQueue, setAuditQueue] = useState([]);
  const [auditQueueLoading, setAuditQueueLoading] = useState(true);
  const [auditQueueError, setAuditQueueError] = useState('');
  const [auditDetail, setAuditDetail] = useState(null);
  const [auditDetailLoading, setAuditDetailLoading] = useState(false);
  const [auditDetailError, setAuditDetailError] = useState('');

  useEffect(() => {
    if (
      user?.role &&
      !hasWorkspaceAccess
    ) {
      router.replace(
        getRoleHome(user.role)
      );
    }
  }, [
    hasWorkspaceAccess,
    router,
    user?.role,
  ]);

  useEffect(() => {
    if (!hasWorkspaceAccess) {
      setAuditQueue([]);
      setAuditQueueError('');
      setAuditQueueLoading(false);
      return undefined;
    }

    let cancelled = false;

    const loadAuditQueue = async () => {
      try {
        setAuditQueueLoading(true);
        setAuditQueueError('');

        const supabase =
          createClient();

        const {
          data: {
            session,
          },
          error: sessionError,
        } =
          await supabase.auth
            .getSession();

        if (
          sessionError ||
          !session?.access_token
        ) {
          throw new Error(
            'Your session could not be verified.'
          );
        }

        const response =
          await fetch(
            '/api/audits',
            {
              headers: {
                Authorization:
                  `Bearer ${session.access_token}`,
              },
            }
          );

        const body =
          await response.json();

        if (!response.ok) {
          throw new Error(
            body.error ||
            'The audit queue could not be loaded.'
          );
        }

        if (!cancelled) {
          setAuditQueue(
            (body.audits || []).map(
              formatAuditQueueItem
            )
          );
        }
      } catch (error) {
        if (!cancelled) {
          setAuditQueue([]);
          setAuditQueueError(
            error.message ||
            'The audit queue could not be loaded.'
          );
        }
      } finally {
        if (!cancelled) {
          setAuditQueueLoading(
            false
          );
        }
      }
    };

    loadAuditQueue();

    return () => {
      cancelled = true;
    };
  }, [hasWorkspaceAccess]);

  useEffect(() => {
    if (
      !hasWorkspaceAccess ||
      !detailId
    ) {
      setAuditDetail(null);
      setAuditDetailError('');
      setAuditDetailLoading(false);
      return undefined;
    }

    let cancelled = false;

    const loadAuditDetail =
      async () => {
        try {
          setAuditDetailLoading(
            true
          );

          setAuditDetailError('');

          const supabase =
            createClient();

          const {
            data: {
              session,
            },
            error: sessionError,
          } =
            await supabase.auth
              .getSession();

          if (
            sessionError ||
            !session?.access_token
          ) {
            throw new Error(
              'Your session could not be verified.'
            );
          }

          const response =
            await fetch(
              `/api/audits/${encodeURIComponent(
                detailId
              )}`,
              {
                headers: {
                  Authorization:
                    `Bearer ${session.access_token}`,
                },
              }
            );

          const body =
            await response.json();

          if (!response.ok) {
            throw new Error(
              body.error ||
                'The audit could not be loaded.'
            );
          }

          if (!cancelled) {
            setAuditDetail(
              body.audit
            );
          }
        } catch (error) {
          if (!cancelled) {
            setAuditDetail(null);

            setAuditDetailError(
              error.message ||
                'The audit could not be loaded.'
            );
          }
        } finally {
          if (!cancelled) {
            setAuditDetailLoading(
              false
            );
          }
        }
      };

    loadAuditDetail();

    return () => {
      cancelled = true;
    };
  }, [
    detailId,
    hasWorkspaceAccess,
  ]);

  const openAuditDetail = (id) => {
    if (!id) {
      return router.push(
        `${basePath}/audit-queue`
      );
    }

    return router.push(
      `${basePath}/audit-queue/${id}`
    );
  };

  const handleAuditPassed =
    async (passedAudit) => {
      setAuditQueue(
        (current) =>
          current.filter(
            (item) =>
              item.id !==
              passedAudit.id
          )
      );

      setAuditDetail(
        (current) =>
          current?.id ===
          passedAudit.id
            ? {
                ...current,
                ...passedAudit,
              }
            : current
      );

      await router.push(
        `${basePath}/audit-queue`
      );
    };

  if (!hasWorkspaceAccess) {
    return null;
  }

  const metadata =
    ROLE_PAGE_META[
      roleKey
    ]?.[section] || [
      portalTitle,
      'Review audit operations and quality activity.',
    ];

  const navigation =
    (
      ROLE_NAVIGATION[
        roleKey
      ] || []
    ).map((item) => {
      const cleanHref =
        String(item.href || '')
          .split('?')[0]
          .replace(/\/+$/, '');

      const cleanHome =
        String(basePath)
          .replace(/\/+$/, '');

      const routeSegment =
        cleanHref === cleanHome
          ? ''
          : cleanHref
              .split('/')
              .filter(Boolean)
              .pop();

      const itemSection =
        routeToSection(
          routeSegment
        );

      return {
        ...item,
        section:
          itemSection,
        count:
          itemSection === 'queue' &&
          auditQueue.length > 0
            ? auditQueue.length
            : undefined,
      };
    });

  const page = {
    dashboard: <DashboardPage openAudit={openAuditDetail} openBreakdown={(row) => { setSelected(row); setModal('payout'); }} auditQueue={auditQueue} auditQueueLoading={auditQueueLoading} auditQueueError={auditQueueError} />,
    queue: detailId ? <AuditQueueDetailPage audit={auditDetail} loading={auditDetailLoading} error={auditDetailError} openModal={(type) => { setSelected(auditDetail); setModal(type); }} onBack={() => router.push(`${basePath}/audit-queue`)} /> : <AuditQueuePage openAudit={openAuditDetail} auditQueue={auditQueue} auditQueueLoading={auditQueueLoading} auditQueueError={auditQueueError} />,
    ai: <AiAuditingPage onOpenAudit={openAuditDetail} />,
    reviews: <ApplicationReviewsPage openReview={(id) => openAuditDetail(id)} />,
    quality: <TeamQualityPage />,
    complaints: <ComplaintsPage />,
    reports: <ReportsPage />,
    analytics: <AnalyticsPage />,
    settings: (
      <SettingsPage
        designation={portalTitle}
      />
    ),
  }[section];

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
        homeHref={basePath}
        title={metadata[0]}
        subtitle={metadata[1]}
        workspaceLabel={
          roleKey ===
          USER_ROLES.CHIEF_AUDITOR
            ? 'Chief Audit Workspace'
            : 'Audit Workspace'
        }
        roleLabel={portalTitle}
        user={user}
        onLogout={logout}
      >
        {page}
      </WorkspaceShell>

      {modal === 'payout' ? <PayoutBreakdownModal row={selected} onClose={() => setModal(null)} /> : null}
      {modal === 'report' ? <ReportModal type={selected} onClose={() => setModal(null)} /> : null}
      {['pass', 'query', 'correction', 'escalate'].includes(modal) ? <ActionModal type={modal} audit={selected} onPassed={handleAuditPassed} onClose={() => setModal(null)} /> : null}
      {['update', 'findings', 'resolved'].includes(modal) ? <ComplaintModal type={modal} item={selected} onClose={() => setModal(null)} /> : null}
    </>
  );
}
