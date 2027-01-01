import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  FiAlertTriangle,
  FiArrowDown,
  FiArrowLeft,
  FiBarChart2,
  FiBriefcase,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiCopy,
  FiCpu,
  FiEdit3,
  FiEye,
  FiFileText,
  FiFilter,
  FiGlobe,
  FiLayers,
  FiLock,
  FiPaperclip,
  FiPlay,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiTarget,
  FiTrash2,
  FiTrendingUp,
  FiUpload,
  FiUser,
  FiUsers,
  FiX,
  FiZap,
} from 'react-icons/fi';
import { FaRegStar, FaStar } from 'react-icons/fa';
import { useAuth } from '../../shared/context/AuthContext';
import {
  getRoleHome,
  ROLE_NAVIGATION,
  ROLE_PAGE_META,
  USER_ROLES,
} from '../../shared/config/roles';
import WorkspaceShell from '../../shared/components/WorkspaceShell';
import ClientTailoredResumesPanel from '../../shared/components/ClientTailoredResumesPanel';
import OrgChartPanel from '../../shared/components/OrgChartPanel';
import StaffEscalationsBanner from '../../shared/components/StaffEscalationsBanner';
import TokenObservabilityPanel from '../../shared/components/TokenObservabilityPanel';
import ApplyLoopResumePreview from '../../shared/components/ApplyLoopResumePreview';
import AiRunProgressBanner from '../../shared/components/AiRunProgressBanner';
import LlmProvidersPanel from './LlmProvidersPanel';
import ModelBenchmarkArena from './ModelBenchmarkArena';
import PromptArenaPanel from './PromptArenaPanel';
import SharedJudgeConfigBar from './SharedJudgeConfigBar';
import { DEFAULT_JUDGE_SYSTEM_PROMPT } from '../../lib/ai/threeWayCompare';
import { DEFAULT_EVALUATION_THRESHOLDS } from '../../lib/ai/evaluationRubric';
import { PROMPT_DOMAINS } from '../../lib/ai/supportedModels';

const PromptPerformanceChart = dynamic(
  () => import('./PromptAnalyticsCharts').then((mod) => mod.PromptPerformanceChart),
  { ssr: false }
);

const PromptUsageChart = dynamic(
  () => import('./PromptAnalyticsCharts').then((mod) => mod.PromptUsageChart),
  { ssr: false }
);
import { createClient } from '../../lib/supabase/client';
import styles from './PromptEngineerPortal.module.css';

const cx = (...values) => values.filter(Boolean).join(' ');


async function getPromptEngineerAccessToken() {
  const supabase =
    createClient();

  const {
    data: {
      session,
    },
    error,
  } =
    await supabase.auth
      .getSession();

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


async function promptEngineerRequest(
  path,
  options = {}
) {
  const token =
    await getPromptEngineerAccessToken();

  const response =
    await fetch(
      path,
      {
        ...options,

        headers: {
          Authorization:
            `Bearer ${token}`,

          ...(options.headers || {}),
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
        'The Prompt Engineer request could not be completed.'
    );
  }

  return result;
}

const dashboardStats = [
  { value: '48', label: 'Total Prompts', change: '+12%', tone: 'green', icon: FiFileText },
  { value: '32', label: 'Active Prompts', change: '+8%', tone: 'blue', icon: FiCheckCircle },
  { value: '6', label: 'Pending Tests', change: '-3%', tone: 'amber', icon: FiClock },
  { value: '2', label: 'Failed tests', change: '', tone: 'red', icon: FiAlertTriangle },
];

const activities = [
  { text: 'Deployed · Resume Generation v3.2', time: '2 minutes ago', tone: 'green' },
  { text: 'Test Failed · Cover Letter ATS', time: '15 minutes ago', tone: 'red' },
  { text: 'Created · Follow-up Professional', time: '1 hour ago', tone: 'blue' },
  { text: 'Approved · ATS Optimization Pro', time: '3 hours ago', tone: 'green' },
  { text: 'Updated · Resume Tech Stack', time: '5 hours ago', tone: 'blue' },
];

const clients = [
  ['Maya Patel', 'Olabanji David', 'Raya Dava', '250 uses', '2026-05-23'],
  ['Israel Moon', 'Olabanji David', 'Raya Dava', '250 uses', '2026-05-23'],
  ['Israel Moon', 'Olabanji David', 'Raya Dava', '250 uses', '2026-05-23'],
  ['Luna Vega', 'Ethan Brooks', 'Maya Patel', '250 uses', '2025-11-14'],
  ['Orion Starling', 'Maya Patel', 'Nebula Nexus', '250 uses', '2026-01-30'],
  ['Sirius Blaze', "Liam O'Connor", 'Mateo Ruiz', '250 uses', '2025-12-05'],
  ['Nova Pulse', 'Aria Chen', "Liam O'Connor", '180 uses', '2025-11-20'],
  ['Orion Drift', 'Mateo Ruiz', 'Ethan Brooks', '320 uses', '2026-01-15'],
  ['Celeste Wave', 'Nia Johnson', 'Aria Chen', '275 uses', '2025-12-30'],
].map(([name, applicant, chief, usages, success]) => ({ name, applicant, chief, usages, success }));

const clientPrompts = [
  { title: 'Resume Builder', version: 'v3.5', status: 'Active' },
  { title: 'Resume Builder', version: 'v1.5', status: 'Paused' },
  { title: 'Cover Letter', version: 'v1.5', status: 'Paused' },
  { title: 'Cover Letter', version: 'v2.5', status: 'Active' },
];

const topPrompts = [
  ['Role Based Prompt - Product Designer', '342 used', '28.7%'],
  ['Client Based Prompt - Olabanji David', '240 used', '29.2%'],
  ['Public Based Prompt - Resume Generation', '230 used', '27.7%'],
  ['Client Based Prompt - Tola Davies', '342 used', '27.7%'],
  ['Public Based Prompt - Resume Generation', '230 used', '27.7%'],
].map(([name, used, rate], index) => ({ rank: index === 4 ? 3 : index + 1, name, used, rate }));

const promptTemplate = `You are an expert resume writer with 10+ years of experience in career development.

Your task is to create a professional, ATS-optimized resume that highlights the candidate's strengths and achievements.

# Input Variables
- {{candidate_name}}: Full name of the candidate
- {{job_title}}: Target job title
- {{experience}}: Work experience details
- {{skills}}: Key skills and competencies
- {{education}}: Educational background

# Instructions
1. Start with a compelling professional summary
2. Highlight quantifiable achievements
3. Use action verbs and power words
4. Optimize for ATS scanning with relevant keywords
5. Ensure proper formatting and structure

# Output Format
Return a structured resume in markdown format with clear sections.`;

function getSegments(router) {
  const raw = router.query?.section;
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

function PageHeading({
  title,
  subtitle,
  actions,
  backHref,
  showCopy = true,
}) {
  const hasCopy =
    showCopy ||
    Boolean(backHref);

  if (
    !hasCopy &&
    !actions
  ) {
    return null;
  }

  return (
    <div
      className={cx(
        styles.pageHeading,
        !hasCopy &&
          styles.pageHeadingActionsOnly
      )}
    >
      {hasCopy && (
        <div className={styles.headingCopy}>
          {backHref && (
            <Link
              href={backHref}
              className={styles.backLink}
            >
              <FiArrowLeft />
            </Link>
          )}

          <div>
            <h1>{title}</h1>

            {subtitle && (
              <p>{subtitle}</p>
            )}
          </div>
        </div>
      )}

      {actions && (
        <div className={styles.headingActions}>
          {actions}
        </div>
      )}
    </div>
  );
}

function PrimaryButton({ children, icon: Icon, onClick, href, className, disabled = false }) {
  const body = <>{Icon && <Icon />}{children}</>;
  if (href) return <Link href={href} className={cx(styles.primaryButton, className)}>{body}</Link>;
  return <button type="button" className={cx(styles.primaryButton, className)} onClick={onClick} disabled={disabled}>{body}</button>;
}

function SecondaryButton({ children, icon: Icon, onClick, className }) {
  return <button className={cx(styles.secondaryButton, className)} onClick={onClick}>{Icon && <Icon />}{children}</button>;
}

function StatCard({ value, label, change, tone = 'blue', icon: Icon }) {
  const toneStyles = {
    green: {
      icon: 'bg-emerald-50 text-emerald-600 border-emerald-100',
      pill: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    },
    blue: {
      icon: 'bg-blue-50 text-blue-600 border-blue-100',
      pill: 'bg-blue-50 text-blue-700 border-blue-200/70',
    },
    amber: {
      icon: 'bg-amber-50 text-amber-600 border-amber-100',
      pill: 'bg-amber-50 text-amber-800 border-amber-200/70',
    },
    purple: {
      icon: 'bg-violet-50 text-violet-600 border-violet-100',
      pill: 'bg-violet-50 text-violet-700 border-violet-200/70',
    },
  };
  const palette = toneStyles[tone] || toneStyles.blue;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border text-base ${palette.icon}`}>
          <Icon />
        </span>
        {change && (
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${palette.pill}`}>
            {change}
          </span>
        )}
      </div>
      <div className="mt-4">
        <strong className="block text-2xl font-extrabold tracking-tight text-slate-950">
          {value}
        </strong>
        <p className="mt-1 text-xs font-medium text-slate-500">{label}</p>
      </div>
    </div>
  );
}

function Card({ children, className }) {
  return <section className={cx(styles.card, className)}>{children}</section>;
}

function DashboardPage() {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await promptEngineerRequest('/api/prompt-engineer/analytics');
        if (active) setAnalytics(data);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load prompt metrics.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const summary = analytics?.summary || {};
  const charts = analytics?.charts || {};
  const liveStats = [
    {
      value: String(summary.totalTemplates ?? 0),
      label: 'Total Prompt Templates',
      change: `${summary.globalTemplates ?? 0} global · ${summary.domainTemplates ?? 0} domain · ${summary.clientTemplates ?? 0} client`,
      tone: 'green',
      icon: FiFileText,
    },
    {
      value: String(summary.activeDeployments ?? 0),
      label: 'Active Deployments',
      change: `${summary.totalVersions ?? 0} version${summary.totalVersions === 1 ? '' : 's'}`,
      tone: 'blue',
      icon: FiCheckCircle,
    },
    {
      value: String(summary.draftVersions ?? 0),
      label: 'Draft Versions',
      change: 'Pending test / approval',
      tone: 'amber',
      icon: FiClock,
    },
    {
      value: `${summary.acceptanceRate ?? 0}%`,
      label: 'Test Acceptance Rate',
      change: `${summary.totalTestRuns ?? 0} total runs`,
      tone: 'purple',
      icon: FiTrendingUp,
    },
  ];

  const recentActivity = analytics?.recentActivity || [];

  return (
    <div className="space-y-5">
      <PageHeading title="Dashboard" showCopy={false} />
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {liveStats.map((item) => <StatCard key={item.label} {...item} />)}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PromptPerformanceChart
          trend={charts.acceptanceTrend || []}
          summary={summary}
          loading={loading}
          title="Prompt Performance"
          subtitle="Live cumulative acceptance rate across prompt test iterations"
        />
        <PromptUsageChart
          workflowUsage={charts.workflowUsage || []}
          modelUsage={charts.modelUsage || []}
          versionUsage={charts.versionUsage || []}
          loading={loading}
          title="Prompt & AI Usage"
          subtitle="Real 30-day workflow volume, model outcomes, and version runs"
        />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-950">Recent Test &amp; Review Activity</h2>
            <p className="text-xs text-slate-500">Latest live prompt evaluations and reviewer outcomes.</p>
          </div>
          <Link
            href="/prompt-engineer/testing"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiPlay className="h-3.5 w-3.5" />
            Open Testing Lab
          </Link>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading recent activity…</p>
        ) : recentActivity.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No prompt test runs recorded yet. Visit Testing to run your first test.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentActivity.map((item) => {
              const statusStyle =
                item.status === 'accepted'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : item.status === 'rejected'
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800';
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize ${statusStyle}`}
                    >
                      {item.status}
                    </span>
                    <strong className="truncate text-sm font-semibold text-slate-900">
                      {item.templateName}
                    </strong>
                    {item.versionNumber && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">
                        v{item.versionNumber}
                      </span>
                    )}
                    <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                      {item.scope}
                    </span>
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700">
                      {item.modelId}
                    </span>
                  </div>
                  <time className="text-xs text-slate-400 whitespace-nowrap">
                    {item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                  </time>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <StaffEscalationsBanner compact allowCreate={false} allowResolve={false} />
      <ClientTailoredResumesPanel compact />
    </div>
  );
}

function LibraryTabs({ active }) {
  return (
    <div className={styles.tabs}>
      <Link
        href="/prompt-engineer/prompt-library/global"
        className={cx(
          styles.tab,
          active === 'global' &&
            styles.tabActive
        )}
      >
        <FiLayers />
        Global Prompt
      </Link>

      <Link
        href="/prompt-engineer/prompt-library/domain"
        className={cx(
          styles.tab,
          active === 'domain' &&
            styles.tabActive
        )}
      >
        <FiGlobe />
        Domain Prompts
      </Link>

      <Link
        href="/prompt-engineer/prompt-library/client"
        className={cx(
          styles.tab,
          active === 'client' &&
            styles.tabActive
        )}
      >
        <FiUser />
        Client Prompts
      </Link>
    </div>
  );
}


function formatPromptDate(value) {
  if (!value) {
    return 'Not available';
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return 'Not available';
  }

  return date.toLocaleDateString(
    'en-US',
    {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }
  );
}


function formatPromptWorkflow(
  workflow
) {
  if (
    workflow ===
    'tailored_resume'
  ) {
    return 'Tailored Resume';
  }

  return String(
    workflow || 'Prompt'
  )
    .replace(/_/g, ' ')
    .replace(
      /\b\w/g,
      (letter) =>
        letter.toUpperCase()
    );
}


function formatPromptStatus(
  prompt
) {
  const version =
    prompt.latestVersion;

  if (!version) {
    return 'Inactive';
  }

  if (
    prompt.activeDeployment
      ?.versionId ===
    version.id
  ) {
    return 'Active';
  }

  if (
    version.status ===
    'testing'
  ) {
    return 'Testing';
  }

  if (
    version.status ===
    'approved'
  ) {
    return 'Approved';
  }

  if (
    version.status ===
    'draft'
  ) {
    return 'Draft';
  }

  return 'Inactive';
}


function PromptCard({
  prompt,
  onOpenRevise,
  onOpenVersions,
  onQuickActivate,
  onQuickDeactivate,
  busyKey,
}) {
  const latestVersion = prompt.latestVersion;
  const versions = Array.isArray(prompt.versions) ? prompt.versions : [];
  const status = formatPromptStatus(prompt);
  const activeVersionNumber = prompt.activeDeployment?.versionNumber;

  const deploymentLabel = prompt.activeDeployment
    ? prompt.activeDeployment.versionId === latestVersion?.id
      ? `Active (v${activeVersionNumber || latestVersion?.versionNumber || '?'})`
      : `v${activeVersionNumber || '?'} active (older)`
    : 'Not deployed';

  const latestIsActive =
    Boolean(prompt.activeDeployment?.versionId) &&
    prompt.activeDeployment.versionId === latestVersion?.id;

  return (
    <Card className={styles.promptCard}>
      <div className={styles.promptCardTitle}>
        <h3>{prompt.name}</h3>
        <span>
          {latestVersion ? `v${latestVersion.versionNumber}` : 'No version'}
        </span>
      </div>

      <div className={styles.tagRow}>
        <span className={styles.typeTag}>
          {formatPromptWorkflow(prompt.workflow)}
        </span>
        <StatusBadge value={status} />
        {versions.length > 0 && (
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {versions.length} version{versions.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {prompt.scope === 'domain' && (
        <div className={styles.domainPromptContext}>
          <strong>{prompt.domainLabel || prompt.domainKey || 'Domain'}</strong>
          <span>
            {prompt.composition === 'replace'
              ? 'Replaces Global Prompt'
              : 'Extends Global Prompt'}
          </span>
        </div>
      )}

      {prompt.scope === 'client' && (
        <div className={styles.clientPromptContext}>
          <strong>{prompt.clientName || 'Client'}</strong>
          <span>
            {prompt.composition === 'replace'
              ? 'Replaces Global Prompt'
              : 'Extends Global Prompt'}
          </span>
        </div>
      )}

      <p className={styles.promptDescription}>
        {prompt.description || 'No description provided.'}
      </p>

      <div className={styles.promptMetrics}>
        <div>
          <span>Scope</span>
          <strong>
            {prompt.scope === 'client'
              ? 'Client'
              : prompt.scope === 'domain'
                ? 'Domain'
                : 'Global'}
          </strong>
        </div>

        <div>
          <span>Deployment</span>
          <strong className={prompt.activeDeployment ? 'text-emerald-700' : 'text-slate-600'}>
            {deploymentLabel}
          </strong>
        </div>
      </div>

      <p className={styles.updatedText}>
        {latestVersion
          ? `Latest v${latestVersion.versionNumber} created ${formatPromptDate(latestVersion.createdAt)}`
          : `Created ${formatPromptDate(prompt.createdAt)}`}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => onOpenRevise?.(prompt)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
        >
          <FiEdit3 className="h-3.5 w-3.5" />
          {latestVersion?.status === 'draft'
            ? `Edit Draft v${latestVersion.versionNumber}`
            : `Revise / New v${Number(latestVersion?.versionNumber || 0) + 1}`}
        </button>

        <button
          type="button"
          onClick={() => onOpenVersions?.(prompt)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <FiLayers className="h-3.5 w-3.5" />
          Versions &amp; Deploy
        </button>

        {latestVersion && !latestIsActive && (
          <button
            type="button"
            disabled={busyKey === `activate:${latestVersion.id}`}
            onClick={() => onQuickActivate?.(prompt, latestVersion)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            <FiZap className="h-3.5 w-3.5" />
            {busyKey === `activate:${latestVersion.id}`
              ? 'Activating…'
              : `Make v${latestVersion.versionNumber} Active`}
          </button>
        )}

        {prompt.scope !== 'global' && prompt.activeDeployment && latestVersion && (
          <button
            type="button"
            disabled={busyKey === `deactivate:${prompt.id}`}
            onClick={() => onQuickDeactivate?.(prompt, latestVersion)}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
          >
            {busyKey === `deactivate:${prompt.id}` ? 'Turning off…' : 'Deactivate'}
          </button>
        )}
      </div>
    </Card>
  );
}


function PromptLibraryPage({
  segments,
}) {
  const activeTab =
    ['global', 'domain', 'client'].includes(
      segments[1]
    )
      ? segments[1]
      : 'global';

  const [
    prompts,
    setPrompts,
  ] = useState([]);

  const [
    clients,
    setClients,
  ] = useState([]);

  const [
    isLoading,
    setIsLoading,
  ] = useState(true);

  const [
    isLoadingClients,
    setIsLoadingClients,
  ] = useState(false);

  const [
    error,
    setError,
  ] = useState('');

  const [
    clientError,
    setClientError,
  ] = useState('');

  const [
    searchQuery,
    setSearchQuery,
  ] = useState('');

  const [
    showGlobalPromptForm,
    setShowGlobalPromptForm,
  ] = useState(false);

  const [
    globalPromptForm,
    setGlobalPromptForm,
  ] = useState({
    name: '',
    description: '',
    promptText: '',
  });

  const [
    isCreatingGlobalPrompt,
    setIsCreatingGlobalPrompt,
  ] = useState(false);

  const [
    showClientPromptForm,
    setShowClientPromptForm,
  ] = useState(false);

  const [
    showDomainPromptForm,
    setShowDomainPromptForm,
  ] = useState(false);

  const [
    isCreatingDomainPrompt,
    setIsCreatingDomainPrompt,
  ] = useState(false);

  const [
    domainPromptForm,
    setDomainPromptForm,
  ] = useState({
    domainPreset: PROMPT_DOMAINS[0]?.key || 'software_engineering',
    customDomainLabel: '',
    composition: 'extend',
    name: '',
    description: '',
    promptText: '',
  });

  const [
    isCreatingClientPrompt,
    setIsCreatingClientPrompt,
  ] = useState(false);

  const [
    createError,
    setCreateError,
  ] = useState('');

  const [
    createMessage,
    setCreateMessage,
  ] = useState('');

  const [
    clientPromptForm,
    setClientPromptForm,
  ] = useState({
    clientId: '',
    composition: 'extend',
    name: '',
    description: '',
    promptText: '',
  });

  // Version & Revision Studio state (supports revising Global, Domain, and Client prompts + deploying any version)
  const [studioPromptId, setStudioPromptId] = useState('');
  const [studioMode, setStudioMode] = useState('revise'); // 'revise' | 'versions'
  const [studioVersionId, setStudioVersionId] = useState('');
  const [studioPromptText, setStudioPromptText] = useState('');
  const [studioLoadingText, setStudioLoadingText] = useState(false);
  const [studioSaving, setStudioSaving] = useState(false);
  const [studioError, setStudioError] = useState('');
  const [busyActionKey, setBusyActionKey] = useState('');

  const reloadPrompts = async () => {
    const result = await promptEngineerRequest('/api/prompt-engineer/prompts');
    setPrompts(result.prompts || []);
    return result.prompts || [];
  };

  useEffect(() => {
    let cancelled =
      false;

    const loadPrompts =
      async () => {
        setIsLoading(true);
        setError('');

        try {
          const result =
            await promptEngineerRequest(
              '/api/prompt-engineer/prompts'
            );

          if (cancelled) {
            return;
          }

          setPrompts(
            result.prompts ||
              []
          );
        } catch (loadError) {
          if (cancelled) {
            return;
          }

          setError(
            loadError?.message ||
              'Prompt Library could not be loaded.'
          );
        } finally {
          if (!cancelled) {
            setIsLoading(
              false
            );
          }
        }
      };

    loadPrompts();

    return () => {
      cancelled = true;
    };
  }, []);


  useEffect(() => {
    if (
      activeTab !== 'client'
    ) {
      return undefined;
    }

    let cancelled =
      false;

    const loadClients =
      async () => {
        setIsLoadingClients(
          true
        );

        setClientError('');

        try {
          const result =
            await promptEngineerRequest(
              '/api/prompt-engineer/clients'
            );

          if (cancelled) {
            return;
          }

          setClients(
            result.clients ||
              []
          );
        } catch (loadError) {
          if (cancelled) {
            return;
          }

          setClientError(
            loadError?.message ||
              'Clients could not be loaded.'
          );
        } finally {
          if (!cancelled) {
            setIsLoadingClients(
              false
            );
          }
        }
      };

    loadClients();

    return () => {
      cancelled = true;
    };
  }, [activeTab]);


  const clientNameById =
    new Map(
      clients.map(
        (client) => [
          client.id,
          client.fullName,
        ]
      )
    );


  const existingClientPromptIds =
    new Set(
      prompts
        .filter(
          (prompt) =>
            prompt.scope ===
              'client' &&
            prompt.clientId
        )
        .map(
          (prompt) =>
            prompt.clientId
        )
    );


  const availableClients =
    clients.filter(
      (client) =>
        !existingClientPromptIds.has(
          client.id
        )
    );

  // Look at all loaded prompts, not filtered search results.
  // The API allows one Global Prompt template per workflow, with unlimited revisions/versions beneath it.
  const globalPromptRecord =
    prompts.find(
      (prompt) =>
        prompt.scope === 'global' &&
        prompt.workflow === 'tailored_resume'
    ) || null;
  const globalPromptExists = Boolean(globalPromptRecord);

  const studioPrompt =
    prompts.find((p) => p.id === studioPromptId) || null;

  const loadVersionTextIntoStudio = async (versionId) => {
    if (!versionId) return;
    setStudioLoadingText(true);
    setStudioError('');
    try {
      const detail = await promptEngineerRequest(
        `/api/prompt-engineer/prompts/${encodeURIComponent(versionId)}`
      );
      setStudioVersionId(versionId);
      setStudioPromptText(detail?.version?.promptText || '');
    } catch (err) {
      setStudioError(err?.message || 'Unable to load prompt instructions.');
    } finally {
      setStudioLoadingText(false);
    }
  };

  const openPromptStudio = async (prompt, mode = 'revise', targetVersionId = '') => {
    if (!prompt) return;
    setCreateError('');
    setCreateMessage('');
    setStudioError('');
    setStudioPromptId(prompt.id);
    setStudioMode(mode);
    const chosenId = targetVersionId || prompt.latestVersion?.id || prompt.versions?.[0]?.id || '';
    if (chosenId) {
      await loadVersionTextIntoStudio(chosenId);
    }
  };

  const closePromptStudio = () => {
    if (studioSaving) return;
    setStudioPromptId('');
    setStudioVersionId('');
    setStudioPromptText('');
    setStudioError('');
  };

  const handleSaveStudioRevision = async ({ activateImmediately = false } = {}) => {
    if (!studioPrompt || studioSaving) return;
    const trimmed = studioPromptText.trim();
    if (!trimmed) {
      setStudioError('Prompt instructions cannot be empty.');
      return;
    }
    const latest = studioPrompt.latestVersion;
    if (!latest?.id) {
      setStudioError('No source version found for this prompt.');
      return;
    }

    setStudioSaving(true);
    setStudioError('');
    setCreateMessage('');
    try {
      let targetVersionId = latest.id;
      let targetVersionNumber = latest.versionNumber;

      if (latest.status === 'draft') {
        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${encodeURIComponent(latest.id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ promptText: trimmed }),
          }
        );
      } else {
        const created = await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${encodeURIComponent(latest.id)}/new-version`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ promptText: trimmed }),
          }
        );
        targetVersionId = created?.version?.id || targetVersionId;
        targetVersionNumber = created?.version?.versionNumber || Number(latest.versionNumber) + 1;
      }

      if (activateImmediately && targetVersionId) {
        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${encodeURIComponent(targetVersionId)}/activate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ approveIfNeeded: true }),
          }
        );
        setCreateMessage(
          `${studioPrompt.name} v${targetVersionNumber} saved and set as the ACTIVE deployed prompt.`
        );
      } else {
        setCreateMessage(
          latest.status === 'draft'
            ? `${studioPrompt.name} Draft v${targetVersionNumber} updated.`
            : `${studioPrompt.name} v${targetVersionNumber} created as a new Draft version.`
        );
      }

      await reloadPrompts();
      setStudioVersionId(targetVersionId);
      setStudioMode('versions');
    } catch (err) {
      setStudioError(err?.message || 'Unable to save prompt revision.');
    } finally {
      setStudioSaving(false);
    }
  };

  const handleActivateVersion = async (prompt, version) => {
    if (!version?.id) return;
    const key = `activate:${version.id}`;
    setBusyActionKey(key);
    setStudioError('');
    setCreateError('');
    setCreateMessage('');
    try {
      await promptEngineerRequest(
        `/api/prompt-engineer/prompts/${encodeURIComponent(version.id)}/activate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approveIfNeeded: true }),
        }
      );
      await reloadPrompts();
      setCreateMessage(
        `${prompt.name} v${version.versionNumber} is now ACTIVE and deployed${
          prompt.scope === 'client' && prompt.clientName
            ? ` for ${prompt.clientName}`
            : prompt.scope === 'domain' && prompt.domainLabel
              ? ` for ${prompt.domainLabel}`
              : ' globally'
        }.`
      );
    } catch (err) {
      setStudioError(err?.message || 'Unable to activate prompt version.');
      setCreateError(err?.message || 'Unable to activate prompt version.');
    } finally {
      setBusyActionKey('');
    }
  };

  const handleDeactivatePrompt = async (prompt, version) => {
    if (!version?.id) return;
    const key = `deactivate:${prompt.id}`;
    setBusyActionKey(key);
    setStudioError('');
    setCreateError('');
    setCreateMessage('');
    try {
      await promptEngineerRequest(
        `/api/prompt-engineer/prompts/${encodeURIComponent(version.id)}/activate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deactivate: true }),
        }
      );
      await reloadPrompts();
      setCreateMessage(
        `${prompt.name} deactivated${
          prompt.scope === 'client'
            ? ' — this Client will now inherit the Global/Domain Prompt.'
            : '.'
        }`
      );
    } catch (err) {
      setStudioError(err?.message || 'Unable to deactivate prompt.');
      setCreateError(err?.message || 'Unable to deactivate prompt.');
    } finally {
      setBusyActionKey('');
    }
  };

  const openGlobalPromptForm = () => {
    if (isLoading || error || globalPromptExists) {
      return;
    }

    setCreateError('');
    setCreateMessage('');
    setGlobalPromptForm({
      name: '',
      description: '',
      promptText: '',
    });
    setShowGlobalPromptForm(true);
  };

  const closeGlobalPromptForm = () => {
    if (isCreatingGlobalPrompt) {
      return;
    }
    setCreateError('');
    setShowGlobalPromptForm(false);
  };

  const updateGlobalPromptForm = (field, value) => {
    setGlobalPromptForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const createGlobalPrompt = async () => {
    if (isCreatingGlobalPrompt || isLoading || error || globalPromptExists) {
      return;
    }

    const name = globalPromptForm.name.trim();
    const description = globalPromptForm.description.trim();
    const promptText = globalPromptForm.promptText;

    if (!name) {
      setCreateError('Prompt name is required.');
      return;
    }
    if (!promptText.trim()) {
      setCreateError('Prompt instructions are required.');
      return;
    }

    setIsCreatingGlobalPrompt(true);
    setCreateError('');
    setCreateMessage('');

    try {
      const result = await promptEngineerRequest(
        '/api/prompt-engineer/prompts',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            scope: 'global',
            name,
            description,
            promptText,
          }),
        }
      );

      if (!result?.prompt?.id || result.prompt.scope !== 'global') {
        throw new Error(
          'The Global Prompt was created but its response could not be verified. Reload the library before trying again.'
        );
      }

      setPrompts((current) => [result.prompt, ...current]);
      setSearchQuery('');
      setShowGlobalPromptForm(false);
      setGlobalPromptForm({
        name: '',
        description: '',
        promptText: '',
      });
      setCreateMessage('Global Internal Prompt created as Version 1 Draft.');
    } catch (createFailure) {
      setCreateError(
        createFailure?.message || 'The Global Prompt could not be created.'
      );
    } finally {
      setIsCreatingGlobalPrompt(false);
    }
  };

  const existingDomainKeys = new Set(
    prompts
      .filter((p) => p.scope === 'domain' && p.domainKey)
      .map((p) => String(p.domainKey).toLowerCase())
  );

  const openDomainPromptForm = () => {
    setCreateError('');
    setCreateMessage('');
    const firstAvailable =
      PROMPT_DOMAINS.find((d) => !existingDomainKeys.has(d.key))?.key || 'custom';
    setDomainPromptForm({
      domainPreset: firstAvailable,
      customDomainLabel: '',
      composition: 'extend',
      name: '',
      description: '',
      promptText: '',
    });
    setShowDomainPromptForm(true);
  };

  const closeDomainPromptForm = () => {
    if (isCreatingDomainPrompt) return;
    setCreateError('');
    setShowDomainPromptForm(false);
  };

  const updateDomainPromptForm = (field, value) => {
    setDomainPromptForm((current) => ({ ...current, [field]: value }));
  };

  const createDomainPrompt = async () => {
    if (isCreatingDomainPrompt) return;

    const isCustom = domainPromptForm.domainPreset === 'custom';
    const presetObj = PROMPT_DOMAINS.find((d) => d.key === domainPromptForm.domainPreset);
    const domainLabel = isCustom
      ? domainPromptForm.customDomainLabel.trim()
      : presetObj?.label || domainPromptForm.domainPreset;
    const domainKey = isCustom
      ? domainLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
      : domainPromptForm.domainPreset;

    const name = domainPromptForm.name.trim();
    const promptText = domainPromptForm.promptText;

    if (!domainKey || !domainLabel) {
      setCreateError('Select or enter a target domain.');
      return;
    }
    if (!name) {
      setCreateError('Prompt name is required.');
      return;
    }
    if (!promptText.trim()) {
      setCreateError('Domain prompt instructions are required.');
      return;
    }

    setIsCreatingDomainPrompt(true);
    setCreateError('');
    setCreateMessage('');

    try {
      const result = await promptEngineerRequest('/api/prompt-engineer/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'domain',
          domainKey,
          domainLabel,
          composition: domainPromptForm.composition,
          name,
          description: domainPromptForm.description.trim(),
          promptText,
        }),
      });

      if (!result?.prompt?.id) {
        throw new Error('The Domain Prompt was created but its response could not be verified.');
      }

      setPrompts((current) => [result.prompt, ...current]);
      setShowDomainPromptForm(false);
      setCreateMessage(`Domain prompt for "${domainLabel}" created as Version 1 Draft.`);
    } catch (createFailure) {
      setCreateError(createFailure?.message || 'The Domain prompt could not be created.');
    } finally {
      setIsCreatingDomainPrompt(false);
    }
  };

  const openClientPromptForm =
    () => {
      setCreateError('');
      setCreateMessage('');

      setClientPromptForm({
        clientId:
          availableClients[0]
            ?.id || '',
        composition:
          'extend',
        name:
          '',
        description:
          '',
        promptText:
          '',
      });

      setShowClientPromptForm(
        true
      );
    };


  const closeClientPromptForm =
    () => {
      if (
        isCreatingClientPrompt
      ) {
        return;
      }

      setCreateError('');

      setShowClientPromptForm(
        false
      );
    };


  const updateClientPromptForm =
    (
      field,
      value
    ) => {
      setClientPromptForm(
        (current) => ({
          ...current,
          [field]:
            value,
        })
      );
    };


  const createClientPrompt =
    async () => {
      if (
        isCreatingClientPrompt
      ) {
        return;
      }

      const clientId =
        clientPromptForm
          .clientId
          .trim();

      const name =
        clientPromptForm
          .name
          .trim();

      const promptText =
        clientPromptForm
          .promptText;

      if (!clientId) {
        setCreateError(
          'Select a Client.'
        );

        return;
      }

      if (!name) {
        setCreateError(
          'Prompt name is required.'
        );

        return;
      }

      if (!promptText.trim()) {
        setCreateError(
          'Prompt instructions are required.'
        );

        return;
      }

      setIsCreatingClientPrompt(
        true
      );

      setCreateError('');
      setCreateMessage('');

      try {
        const result =
          await promptEngineerRequest(
            '/api/prompt-engineer/prompts',
            {
              method:
                'POST',

              headers: {
                'Content-Type':
                  'application/json',
              },

              body:
                JSON.stringify({
                  scope:
                    'client',

                  clientId,

                  composition:
                    clientPromptForm
                      .composition,

                  name,

                  description:
                    clientPromptForm
                      .description
                      .trim(),

                  promptText,
                }),
            }
          );

        if (
          !result?.prompt?.id
        ) {
          throw new Error(
            'The Client prompt was created but its response could not be verified.'
          );
        }

        setPrompts(
          (current) => [
            result.prompt,
            ...current,
          ]
        );

        setShowClientPromptForm(
          false
        );

        setClientPromptForm({
          clientId: '',
          composition: 'extend',
          name: '',
          description: '',
          promptText: '',
        });

        setCreateMessage(
          'Client-specific prompt created as Version 1 Draft.'
        );
      } catch (createFailure) {
        setCreateError(
          createFailure?.message ||
            'The Client prompt could not be created.'
        );
      } finally {
        setIsCreatingClientPrompt(
          false
        );
      }
    };


  const normalizedSearch =
    searchQuery
      .trim()
      .toLowerCase();


  const visiblePrompts =
    prompts.filter(
      (prompt) => {
        if (
          prompt.scope !==
          activeTab
        ) {
          return false;
        }

        if (
          !normalizedSearch
        ) {
          return true;
        }

        return [
          prompt.name,
          prompt.description,
          prompt.workflow,
          prompt.composition,
          prompt.domainLabel,
          prompt.domainKey,
          clientNameById.get(
            prompt.clientId
          ),
        ]
          .filter(Boolean)
          .some(
            (value) =>
              String(value)
                .toLowerCase()
                .includes(
                  normalizedSearch
                )
          );
      }
    );


  const emptyTitle =
    normalizedSearch
      ? 'No matching prompts'
      : activeTab === 'domain'
        ? 'No domain prompts yet'
        : activeTab === 'client'
          ? 'No client prompts yet'
          : 'No Global Prompt found';

  const emptyMessage =
    normalizedSearch
      ? 'Try another search term to find the prompt you need.'
      : activeTab === 'domain'
        ? 'Create industry or role-domain prompts (e.g. Cybersecurity, Software Engineering, Healthcare) that automatically layer over the Global Prompt.'
        : activeTab === 'client'
          ? 'Create a Client-specific prompt to extend or replace the Global Prompt for one Client.'
          : 'Create the Global Internal Prompt before using managed prompt generation.';


  return (
    <>
      <PageHeading
        title="Prompt Library"
        subtitle="Manage the 3-tier internal prompts (Global → Domain → Client) used by ApplyLoop AI workflows."
        showCopy={false}
        actions={
          activeTab === 'domain' ? (
            <PrimaryButton icon={FiPlus} onClick={openDomainPromptForm}>
              New Domain Prompt
            </PrimaryButton>
          ) : activeTab === 'client' ? (
            <PrimaryButton icon={FiPlus} onClick={openClientPromptForm}>
              New Client Prompt
            </PrimaryButton>
          ) : !isLoading && !error && !globalPromptExists ? (
            <PrimaryButton icon={FiPlus} onClick={openGlobalPromptForm}>
              Create Global Prompt
            </PrimaryButton>
          ) : !isLoading && !error && globalPromptRecord ? (
            <PrimaryButton
              icon={FiEdit3}
              onClick={() => openPromptStudio(globalPromptRecord, 'revise')}
            >
              {globalPromptRecord.latestVersion?.status === 'draft'
                ? `Edit Global Draft v${globalPromptRecord.latestVersion.versionNumber}`
                : `Revise / New Global v${Number(globalPromptRecord.latestVersion?.versionNumber || 0) + 1}`}
            </PrimaryButton>
          ) : null
        }
      />

      <LibraryTabs
        active={activeTab}
      />

      <div className={styles.hierarchyBanner}>
        <span><strong>Prompt Composition Order:</strong></span>
        <span className={styles.hierarchyStep}>1. Global Base</span>
        <span>→</span>
        <span className={styles.hierarchyStep}>2. Domain Layer (auto-matched to client industry)</span>
        <span>→</span>
        <span className={styles.hierarchyStep}>3. Client Override</span>
      </div>


      {activeTab === 'domain' && showDomainPromptForm && (
        <Card className={styles.clientPromptCreateCard}>
          <div className={styles.clientPromptCreateHeader}>
            <div>
              <h2>New Domain Prompt</h2>
              <p>
                Create tailored-resume instructions for a specific industry or role domain (automatically applied to clients in that domain).
              </p>
            </div>
            <span>Version 1 Draft</span>
          </div>

          <div className={styles.clientPromptCreateGrid}>
            <label className={styles.clientPromptField}>
              <span>Target Domain</span>
              <select
                value={domainPromptForm.domainPreset}
                onChange={(event) => updateDomainPromptForm('domainPreset', event.target.value)}
              >
                {PROMPT_DOMAINS.map((domain) => (
                  <option
                    key={domain.key}
                    value={domain.key}
                    disabled={existingDomainKeys.has(domain.key)}
                  >
                    {domain.label}
                    {existingDomainKeys.has(domain.key) ? ' (Already created)' : ''}
                  </option>
                ))}
                <option value="custom">+ Custom Domain...</option>
              </select>
              <small>Matched against each client&apos;s industry, specialization, and target roles.</small>
            </label>

            <label className={styles.clientPromptField}>
              <span>Relationship to Global Prompt</span>
              <select
                value={domainPromptForm.composition}
                onChange={(event) => updateDomainPromptForm('composition', event.target.value)}
              >
                <option value="extend">Extend Global Prompt</option>
                <option value="replace">Replace Global Prompt</option>
              </select>
              <small>Extend layers domain rules on top of the Global Prompt. Replace uses only this Domain prompt.</small>
            </label>

            {domainPromptForm.domainPreset === 'custom' && (
              <label className={styles.clientPromptField}>
                <span>Custom Domain Name</span>
                <input
                  value={domainPromptForm.customDomainLabel}
                  maxLength={80}
                  placeholder="Example: Supply Chain & Logistics"
                  onChange={(event) => updateDomainPromptForm('customDomainLabel', event.target.value)}
                />
              </label>
            )}

            <label className={styles.clientPromptField}>
              <span>Prompt Name</span>
              <input
                value={domainPromptForm.name}
                maxLength={120}
                placeholder="Example: Cybersecurity & SOC Resume Specialist"
                onChange={(event) => updateDomainPromptForm('name', event.target.value)}
              />
            </label>

            <label className={styles.clientPromptField}>
              <span>Description</span>
              <input
                value={domainPromptForm.description}
                maxLength={1000}
                placeholder="Emphasize SIEM, incident response, compliance frameworks..."
                onChange={(event) => updateDomainPromptForm('description', event.target.value)}
              />
            </label>
          </div>

          <label className={styles.clientPromptInstructions}>
            <div>
              <span>Domain-Specific Instructions</span>
              <small>{domainPromptForm.promptText.length.toLocaleString()} / 200,000</small>
            </div>
            <textarea
              value={domainPromptForm.promptText}
              maxLength={200000}
              spellCheck={false}
              placeholder="Enter domain-specific tailoring rules, terminology guidelines, and formatting priorities..."
              onChange={(event) => updateDomainPromptForm('promptText', event.target.value)}
            />
          </label>

          {createError && (
            <div className={styles.realErrorNotice} role="alert">
              {createError}
            </div>
          )}

          <div className={styles.clientPromptCreateActions}>
            <SecondaryButton onClick={closeDomainPromptForm}>Cancel</SecondaryButton>
            <PrimaryButton onClick={createDomainPrompt} disabled={isCreatingDomainPrompt}>
              {isCreatingDomainPrompt ? 'Creating…' : 'Create Domain Draft'}
            </PrimaryButton>
          </div>
        </Card>
      )}


      {activeTab === 'global' && showGlobalPromptForm && !globalPromptExists && (
        <Card className={styles.clientPromptCreateCard}>
          <div className={styles.clientPromptCreateHeader}>
            <div>
              <h2>New Global Prompt</h2>
              <p>Create the Global Internal Prompt for tailored-resume generation.</p>
            </div>
            <span>Version 1 Draft</span>
          </div>

          <div className={styles.clientPromptCreateGrid}>
            <label className={styles.clientPromptField}>
              <span>Prompt Name</span>
              <input
                value={globalPromptForm.name}
                maxLength={120}
                placeholder="Example: Global Tailored Resume Instructions"
                onChange={(event) =>
                  updateGlobalPromptForm('name', event.target.value)
                }
              />
            </label>
            <label className={styles.clientPromptField}>
              <span>Description</span>
              <input
                value={globalPromptForm.description}
                maxLength={1000}
                placeholder="Optional internal description"
                onChange={(event) =>
                  updateGlobalPromptForm('description', event.target.value)
                }
              />
            </label>
          </div>

          <label className={styles.clientPromptInstructions}>
            <div>
              <span>Global Prompt Instructions</span>
              <small>
                {globalPromptForm.promptText.length.toLocaleString()} / 200,000
              </small>
            </div>
            <textarea
              value={globalPromptForm.promptText}
              maxLength={200000}
              spellCheck={false}
              placeholder="Enter the internal instructions for tailored-resume generation..."
              onChange={(event) =>
                updateGlobalPromptForm('promptText', event.target.value)
              }
            />
          </label>

          {createError && (
            <div className={styles.realErrorNotice} role="alert">
              {createError}
            </div>
          )}

          <div className={styles.clientPromptCreateActions}>
            <SecondaryButton onClick={closeGlobalPromptForm}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              onClick={createGlobalPrompt}
              disabled={isCreatingGlobalPrompt}
            >
              {isCreatingGlobalPrompt ? 'Creating…' : 'Create Draft'}
            </PrimaryButton>
          </div>
        </Card>
      )}


      {activeTab ===
        'client' &&
        showClientPromptForm && (
          <Card
            className={
              styles.clientPromptCreateCard
            }
          >
            <div
              className={
                styles.clientPromptCreateHeader
              }
            >
              <div>
                <h2>
                  New Client Prompt
                </h2>

                <p>
                  Create one tailored-resume prompt for a specific Client.
                </p>
              </div>

              <span>
                Version 1 Draft
              </span>
            </div>


            {isLoadingClients ? (
              <div
                className={
                  styles.clientPromptInfo
                }
              >
                Loading Clients…
              </div>
            ) : clientError ? (
              <div
                className={
                  styles.realErrorNotice
                }
              >
                {clientError}
              </div>
            ) : availableClients.length ===
              0 ? (
              <div
                className={
                  styles.clientPromptInfo
                }
              >
                Every Client already has a tailored-resume prompt.
              </div>
            ) : (
              <>
                <div
                  className={
                    styles.clientPromptCreateGrid
                  }
                >
                  <label
                    className={
                      styles.clientPromptField
                    }
                  >
                    <span>
                      Client
                    </span>

                    <select
                      value={
                        clientPromptForm.clientId
                      }
                      onChange={(
                        event
                      ) =>
                        updateClientPromptForm(
                          'clientId',
                          event.target.value
                        )
                      }
                    >
                      {availableClients.map(
                        (client) => (
                          <option
                            key={
                              client.id
                            }
                            value={
                              client.id
                            }
                          >
                            {client.fullName}
                          </option>
                        )
                      )}
                    </select>
                  </label>


                  <label
                    className={
                      styles.clientPromptField
                    }
                  >
                    <span>
                      Relationship to Global Prompt
                    </span>

                    <select
                      value={
                        clientPromptForm.composition
                      }
                      onChange={(
                        event
                      ) =>
                        updateClientPromptForm(
                          'composition',
                          event.target.value
                        )
                      }
                    >
                      <option
                        value="extend"
                      >
                        Extend Global Prompt
                      </option>

                      <option
                        value="replace"
                      >
                        Replace Global Prompt
                      </option>
                    </select>

                    <small>
                      Extend keeps the Global Prompt and adds Client-specific instructions. Replace uses only this Client prompt.
                    </small>
                  </label>


                  <label
                    className={
                      styles.clientPromptField
                    }
                  >
                    <span>
                      Prompt Name
                    </span>

                    <input
                      value={
                        clientPromptForm.name
                      }
                      maxLength={120}
                      placeholder="Example: Acme Client Resume Instructions"
                      onChange={(
                        event
                      ) =>
                        updateClientPromptForm(
                          'name',
                          event.target.value
                        )
                      }
                    />
                  </label>


                  <label
                    className={
                      styles.clientPromptField
                    }
                  >
                    <span>
                      Description
                    </span>

                    <input
                      value={
                        clientPromptForm.description
                      }
                      maxLength={1000}
                      placeholder="Optional internal description"
                      onChange={(
                        event
                      ) =>
                        updateClientPromptForm(
                          'description',
                          event.target.value
                        )
                      }
                    />
                  </label>
                </div>


                <label
                  className={
                    styles.clientPromptInstructions
                  }
                >
                  <div>
                    <span>
                      Client-Specific Instructions
                    </span>

                    <small>
                      {clientPromptForm.promptText.length.toLocaleString()} / 200,000
                    </small>
                  </div>

                  <textarea
                    value={
                      clientPromptForm.promptText
                    }
                    maxLength={200000}
                    spellCheck={false}
                    placeholder="Enter the internal instructions for this Client..."
                    onChange={(
                      event
                    ) =>
                      updateClientPromptForm(
                        'promptText',
                        event.target.value
                      )
                    }
                  />
                </label>


                {createError && (
                  <div
                    className={
                      styles.realErrorNotice
                    }
                  >
                    {createError}
                  </div>
                )}


                <div
                  className={
                    styles.clientPromptCreateActions
                  }
                >
                  <SecondaryButton
                    onClick={
                      closeClientPromptForm
                    }
                  >
                    Cancel
                  </SecondaryButton>

                  <PrimaryButton
                    onClick={
                      createClientPrompt
                    }
                  >
                    {isCreatingClientPrompt
                      ? 'Creating…'
                      : 'Create Draft'}
                  </PrimaryButton>
                </div>
              </>
            )}
          </Card>
        )}


      {createMessage && (
        <div
          className={
            styles.realSuccessNotice
          }
        >
          <FiCheckCircle />
          {createMessage}
        </div>
      )}

      {/* Inline Prompt Revision, Version History & Per-Client Activation Studio */}
      {studioPrompt && (
        <Card className="mb-5 border-blue-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-950">{studioPrompt.name}</h2>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-blue-700">
                  {studioPrompt.scope === 'client'
                    ? `Client · ${clientNameById.get(studioPrompt.clientId) || 'Client'}`
                    : studioPrompt.scope === 'domain'
                      ? `Domain · ${studioPrompt.domainLabel || studioPrompt.domainKey}`
                      : 'Global Base Prompt'}
                </span>
                {studioPrompt.activeDeployment?.versionNumber && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    Active: v{studioPrompt.activeDeployment.versionNumber}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Create new versions, revise instructions, and activate or switch which version is live.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setStudioMode('revise')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    studioMode === 'revise'
                      ? 'bg-[#1E50C3] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Revise / New Version
                </button>
                <button
                  type="button"
                  onClick={() => setStudioMode('versions')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    studioMode === 'versions'
                      ? 'bg-[#1E50C3] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Versions ({(studioPrompt.versions || []).length})
                </button>
              </div>
              <button
                type="button"
                onClick={closePromptStudio}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                title="Close Studio"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>
          </div>

          {studioError && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {studioError}
            </div>
          )}

          {studioMode === 'revise' ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  {studioPrompt.latestVersion?.status === 'draft'
                    ? `Editing Draft v${studioPrompt.latestVersion.versionNumber}`
                    : `Creating New Version v${Number(studioPrompt.latestVersion?.versionNumber || 0) + 1} (forked from v${studioPrompt.latestVersion?.versionNumber || 1})`}
                </span>
                <div className="flex items-center gap-2">
                  {(studioPrompt.versions || []).length > 1 && (
                    <label className="inline-flex items-center gap-1.5 text-slate-500">
                      <span>Load from:</span>
                      <select
                        value={studioVersionId}
                        onChange={(e) => loadVersionTextIntoStudio(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                      >
                        {(studioPrompt.versions || []).map((v) => (
                          <option key={v.id} value={v.id}>
                            v{v.versionNumber} ({v.status})
                            {studioPrompt.activeDeployment?.versionId === v.id ? ' — Active' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <span className="text-slate-400">
                    {studioPromptText.length.toLocaleString()} / 200,000 chars
                  </span>
                </div>
              </div>

              {studioLoadingText ? (
                <div className="flex h-48 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                  Loading prompt instructions…
                </div>
              ) : (
                <textarea
                  rows={12}
                  value={studioPromptText}
                  maxLength={200000}
                  spellCheck={false}
                  onChange={(e) => setStudioPromptText(e.target.value)}
                  placeholder="Enter updated prompt instructions..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3.5 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Link
                  href="/prompt-engineer/testing"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FiPlay className="h-3.5 w-3.5" />
                  Open Testing Lab
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={studioSaving || studioLoadingText}
                    onClick={() => handleSaveStudioRevision({ activateImmediately: false })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <FiSave className="h-3.5 w-3.5" />
                    {studioSaving
                      ? 'Saving…'
                      : studioPrompt.latestVersion?.status === 'draft'
                        ? `Save Draft v${studioPrompt.latestVersion.versionNumber}`
                        : `Save as Draft v${Number(studioPrompt.latestVersion?.versionNumber || 0) + 1}`}
                  </button>
                  <button
                    type="button"
                    disabled={studioSaving || studioLoadingText}
                    onClick={() => handleSaveStudioRevision({ activateImmediately: true })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <FiZap className="h-3.5 w-3.5" />
                    {studioSaving ? 'Deploying…' : 'Save & Make Active'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {(studioPrompt.versions || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No versions found for this prompt.</p>
              ) : (
                (studioPrompt.versions || []).map((v) => {
                  const isActive = studioPrompt.activeDeployment?.versionId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                        isActive
                          ? 'border-emerald-300 bg-emerald-50/50'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <strong className="text-sm font-bold text-slate-950">v{v.versionNumber}</strong>
                        <StatusBadge
                          value={
                            isActive
                              ? 'Active'
                              : v.status === 'approved'
                                ? 'Approved'
                                : v.status === 'testing'
                                  ? 'Testing'
                                  : 'Draft'
                          }
                        />
                        <span className="text-xs text-slate-500">
                          Created {formatPromptDate(v.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPromptStudio(studioPrompt, 'revise', v.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <FiEye className="h-3.5 w-3.5" />
                          View / Fork
                        </button>
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                            <FiCheckCircle className="h-3.5 w-3.5" />
                            Currently Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyActionKey === `activate:${v.id}`}
                            onClick={() =>
                              handleActivateVersion(
                                {
                                  ...studioPrompt,
                                  clientName:
                                    studioPrompt.scope === 'client'
                                      ? clientNameById.get(studioPrompt.clientId) || 'Client'
                                      : '',
                                },
                                v
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <FiZap className="h-3.5 w-3.5" />
                            {busyActionKey === `activate:${v.id}` ? 'Activating…' : 'Make Active / Deploy'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {studioPrompt.scope !== 'global' && studioPrompt.activeDeployment && studioPrompt.latestVersion && (
                <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-2.5 text-xs">
                  <span className="text-amber-900">
                    Want to pause this individual override so {studioPrompt.scope === 'client' ? 'this Client' : 'this Domain'} uses the Global Base Prompt instead?
                  </span>
                  <button
                    type="button"
                    disabled={busyActionKey === `deactivate:${studioPrompt.id}`}
                    onClick={() => handleDeactivatePrompt(studioPrompt, studioPrompt.latestVersion)}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Deactivate Override
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}


      <div
        className={
          styles.promptLibrarySearchRow
        }
      >
        <div
          className={
            styles.promptLibrarySearch
          }
        >
          <FiSearch />

          <input
            className={
              styles.promptLibrarySearchInput
            }
            value={searchQuery}
            onChange={(event) =>
              setSearchQuery(
                event.target.value
              )
            }
            placeholder={
              activeTab === 'client'
                ? 'Search Client prompts...'
                : 'Search prompts...'
            }
            aria-label="Search prompts"
          />
        </div>
      </div>


      {isLoading ? (
        <Card>
          <h2>
            Loading Prompt Library…
          </h2>
        </Card>
      ) : error ? (
        <Card>
          <h2>
            Prompt Library unavailable
          </h2>

          <p>
            {error}
          </p>
        </Card>
      ) : visiblePrompts.length >
        0 ? (
        <div
          className={
            styles.promptGrid
          }
        >
          {visiblePrompts.map((prompt) => {
            const enrichedPrompt = {
              ...prompt,
              clientName:
                prompt.scope === 'client'
                  ? clientNameById.get(prompt.clientId) || 'Client'
                  : '',
            };
            return (
              <PromptCard
                key={prompt.id}
                prompt={enrichedPrompt}
                busyKey={busyActionKey}
                onOpenRevise={(p) => openPromptStudio(p, 'revise')}
                onOpenVersions={(p) => openPromptStudio(p, 'versions')}
                onQuickActivate={(p, v) => handleActivateVersion(p, v)}
                onQuickDeactivate={(p, v) => handleDeactivatePrompt(p, v)}
              />
            );
          })}
        </div>
      ) : (
        <Card>
          <h2>
            {emptyTitle}
          </h2>

          <p>
            {emptyMessage}
          </p>

          {activeTab === 'global' &&
            !globalPromptExists &&
            !showGlobalPromptForm && (
              <div className={styles.clientPromptEmptyAction}>
                <PrimaryButton icon={FiPlus} onClick={openGlobalPromptForm}>
                  Create Global Prompt
                </PrimaryButton>
              </div>
            )}

          {activeTab === 'domain' &&
            !showDomainPromptForm && (
              <div className={styles.clientPromptEmptyAction}>
                <PrimaryButton icon={FiPlus} onClick={openDomainPromptForm}>
                  Create Domain Prompt
                </PrimaryButton>
              </div>
            )}

          {activeTab ===
            'client' &&
            !showClientPromptForm &&
            availableClients.length >
              0 && (
              <div
                className={
                  styles.clientPromptEmptyAction
                }
              >
                <PrimaryButton
                  onClick={
                    openClientPromptForm
                  }
                >
                  Create Client Prompt
                </PrimaryButton>
              </div>
            )}
        </Card>
      )}
    </>
  );
}


function StatusBadge({ value }) {
  const normalized =
    String(value || '');

  const key =
    normalized === 'Approved'
      ? 'active'
      : normalized === 'Draft'
        ? 'inactive'
        : normalized
            .toLowerCase()
            .replace(
              /[^a-z]+/g,
              '-'
            );

  return (
    <span
      className={cx(
        styles.statusBadge,
        styles[
          `status_${key}`
        ]
      )}
    >
      {(normalized === 'Active' ||
        normalized ===
          'Approved') && (
        <FiCheckCircle />
      )}

      {(normalized ===
        'Testing' ||
        normalized ===
          'Draft') && (
        <FiClock />
      )}

      {normalized}
    </span>
  );
}

function EditorHeader({ title = 'Testing Prompt', subtitle, newPrompt = false }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return (
    <div className={styles.editorHeading}>
      <div className={styles.headingCopy}><Link href="/prompt-engineer/prompt-library" className={styles.backLink}><FiArrowLeft /></Link><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div></div>
      <div className={styles.headingActions}>
        {!newPrompt && <div className={styles.historyWrap}><SecondaryButton icon={FiRefreshCw} onClick={() => setHistoryOpen((value) => !value)}>Version History</SecondaryButton>{historyOpen && <VersionHistoryDropdown />}</div>}
        <SecondaryButton icon={FiPlay}>Test Prompt</SecondaryButton>
        <PrimaryButton icon={FiSave}>Save Changes</PrimaryButton>
      </div>
    </div>
  );
}

function VersionHistoryDropdown() {
  const versions = [
    ['JD', 'v2.4.1 — Current', 'Just now', 'purple', true],
    ['AM', 'v2.4.0', '2 hours ago', 'green'],
    ['SK', 'v2.3.5', 'Yesterday', 'amber'],
    ['JD', 'v2.3.0', '3 days ago', 'purple'],
    ['PL', 'v2.2.1', '1 week ago', 'pink'],
    ['AM', 'v2.2.0', '2 weeks ago', 'green'],
  ];
  return (
    <div className={styles.historyDropdown}>
      <strong>REVISION HISTORY</strong>
      {versions.map(([initials, version, time, tone, current]) => <button key={version} className={cx(styles.historyItem, current && styles.historyCurrent)}><span className={cx(styles.historyAvatar, styles[`history_${tone}`])}>{initials}</span><span><b>{version}</b><small>{time}</small></span>{current && <i />}</button>)}
    </div>
  );
}

function ConfigPanel({ withVariables = false }) {
  return (
    <aside className={styles.configPanel}>
      {withVariables && <><div className={styles.configSectionHeader}><h2>Variables</h2><button><FiPlus /> Add Variable</button></div><div className={styles.variableList}>{[
        ['{{candidate_name}}', 'string', 'Required'], ['{{job_title}}', 'string', 'Required'], ['{{experience}}', 'text', 'Required'], ['{{skills}}', 'array', 'Required'], ['{{education}}', 'text', 'Optional'],
      ].map(([name, type, required]) => <div key={name} className={styles.variableItem}><code>{name}</code><span>{type}</span><small>{required}</small></div>)}</div></>}
      <div className={styles.configSection}><h2>Configuration</h2><FormSelect label="Category" value="Resume" /><FormSelect label="Models" value="GPT-4o" /><SliderField label="Temperature" left="Precise" right="Creative" /><SliderField label="Creativity" left="Market Tailored" right="Exaggerated" /><FormInput label="Max Tokens" value="2000" /><FormInput label="Upload Resume" value="Attach a file" icon={FiPaperclip} /></div>
      <div className={styles.metadata}><h2>Metadata</h2><dl><div><dt>Created</dt><dd>Jan 15, 2024</dd></div><div><dt>Last Updated</dt><dd>May 26, 2024</dd></div><div><dt>Version</dt><dd>v3.2</dd></div><div><dt>Status</dt><dd className={styles.activeText}>Active</dd></div></dl></div>
    </aside>
  );
}

function FormInput({ label, value, icon: Icon }) {
  return <label className={styles.formField}><span>{label}</span><div className={styles.fieldControl}><input defaultValue={value} />{Icon && <Icon />}</div></label>;
}

function FormSelect({ label, value }) {
  return <label className={styles.formField}><span>{label}</span><div className={styles.fieldControl}><select defaultValue={value}><option>{value}</option></select><FiChevronDown /></div></label>;
}

function SliderField({ label, left, right }) {
  return <div className={styles.sliderField}><span>{label}</span><input type="range" min="0" max="100" defaultValue="74" /><div><small>{left}</small><small>{right}</small></div></div>;
}

function PromptEditorPage({ newPrompt = false }) {
  return (
    <>
      <EditorHeader title={newPrompt ? 'Product Manager Cover Letter' : 'Testing Prompt'} subtitle={newPrompt ? 'Role Based Prompt' : undefined} newPrompt={newPrompt} />
      <div className={styles.editorLayout}>
        <section className={styles.editorMain}>
          <FormInput label="Prompt Title" value={newPrompt ? 'Resume Generator 1' : 'Resume Testing Prompt'} />
          <div className={styles.promptTemplateHeader}><h2>Prompt Template</h2><label className={styles.selectBox}><select defaultValue={newPrompt ? 'Public' : 'Testing'}><option>{newPrompt ? 'Public' : 'Testing'}</option></select><FiChevronDown /></label></div>
          <textarea className={cx(styles.codeEditor, newPrompt && styles.blankEditor)} defaultValue={newPrompt ? '' : promptTemplate} />
        </section>
        <ConfigPanel withVariables={newPrompt} />
      </div>
    </>
  );
}

function TestingTabs({ active }) {
  return (
    <div className={styles.tabs}>
      <Link href="/prompt-engineer/testing/prompt" className={cx(styles.tab, active === 'prompt' && styles.tabActive)}><FiFileText />Prompt Testing</Link>
      <Link href="/prompt-engineer/testing/document" className={cx(styles.tab, active === 'document' && styles.tabActive)}><FiFileText />Document Testing</Link>
      <Link href="/prompt-engineer/testing/comparison" className={cx(styles.tab, active === 'comparison' && styles.tabActive)}><FiLayers />Document Comparison</Link>
    </div>
  );
}

function ScoreCard({ label, value, icon: Icon }) {
  return <div className={styles.scoreCard}><div><span>{label}</span><strong>{value}</strong></div><Icon /></div>;
}

function StarRating({ filled = 5 }) {
  return <span className={styles.starRating}>{[1, 2, 3, 4, 5].map((item) => item <= filled ? <FaStar key={item} /> : <FaRegStar key={item} />)}</span>;
}

function AssessmentPanel({ prompt = false }) {
  return (
    <Card className={styles.assessmentPanel}>
      <h2>Prompt Assessment Results</h2>
      <ScoreCard label="Resume ATS Score" value="80%" icon={FiTarget} />
      <ScoreCard label={prompt ? 'Formatting Match' : 'Formatting Match'} value="100%" icon={FiBriefcase} />
      <div className={styles.metricList}><h3>{prompt ? 'Response Quality Metrics' : 'Content Breakdown'}</h3>{(prompt ? [['Relevance', 5], ['Completeness', 4], ['Coherence', 5]] : [['Structure & Formatting', 4], ['Keyword Relevance', 5], ['Grammar & Clarity', 4], ['Section Completeness', 4]]).map(([label, filled]) => <div key={label}><span>{label}</span><StarRating filled={filled} /></div>)}</div>
      <hr />
      <h2>{prompt ? 'Sample Output Preview' : 'Extracted Highlights'}</h2>
      {prompt ? <div className={styles.sampleOutput}># Alex Morgan<br />**Senior Product Designer**<br /><br />Highly creative UX leader with over 5 years of experience delivering cross-platform interactive software and robust layout...</div> : <div className={styles.highlights}><p>✓ Strong action verbs used consistently</p><p>✓ Quantified achievements in 4 of 5 roles</p><p className={styles.warningText}>▲ Missing keywords: agile, scrum, CI/CD</p><p>✓ Contact information complete and well-formatted</p></div>}
    </Card>
  );
}

function UploadDocumentCard() {
  return (
    <Card className={styles.uploadCard}>
      <h2>Upload Document</h2>
      <div className={styles.dropZone}><span><FiPaperclip /></span><strong>Drag & drop your document here</strong><a>or browse files</a><small>Supports PDF, DOCX, TXT (Max 10MB)</small></div>
      <div className={styles.activeDocument}><span>Active Document</span><div><strong>Alex_Morgan_Resume.pdf</strong><small>245 KB</small><StatusBadge value="Uploaded" /></div></div>
    </Card>
  );
}

function TestingPage() {
  return (
    <>
      <PageHeading
        title="Testing"
        subtitle="Review, approve, and deploy tested ApplyLoop prompts."
        showCopy={false}
      />

      <PromptTestingView />
    </>
  );
}


function PromptTestingView() {
  const [
    prompts,
    setPrompts,
  ] = useState([]);

  const [
    testRuns,
    setTestRuns,
  ] = useState([]);

  const [
    isLoading,
    setIsLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState('');

  const [
    actionError,
    setActionError,
  ] = useState('');

  const [
    actionMessage,
    setActionMessage,
  ] = useState('');

  const [
    actionLoading,
    setActionLoading,
  ] = useState('');

  const [
    testedPromptDetail,
    setTestedPromptDetail,
  ] = useState(null);

  const [
    promptDetailError,
    setPromptDetailError,
  ] = useState('');

  const [
    draftPromptText,
    setDraftPromptText,
  ] = useState('');

  const [
    draftPromptReady,
    setDraftPromptReady,
  ] = useState(false);

  const [
    draftLoadError,
    setDraftLoadError,
  ] = useState('');

  const [
    draftTestInput,
    setDraftTestInput,
  ] = useState({
    sourceResumeText: '',
    jobDescription: '',
    company: '',
    position: '',
    location: '',
    jobUrl: '',
    clientContext: {},
  });

  const [
    models,
    setModels,
  ] = useState([]);

  const [
    selectedModelId,
    setSelectedModelId,
  ] = useState('');

  const [testingModeTab, setTestingModeTab] = useState('prompt_arena');
  const [testingClients, setTestingClients] = useState([]);
  const [selectedTestClientId, setSelectedTestClientId] = useState('');
  const [testResumeSource, setTestResumeSource] = useState('tailored');
  const [loadingClientResume, setLoadingClientResume] = useState(false);
  const [clientResumeNotice, setClientResumeNotice] = useState('');
  const [outputViewMode, setOutputViewMode] = useState('template');
  const [sharedJdPreview, setSharedJdPreview] = useState('');
  const [judgeConfig, setJudgeConfig] = useState(() => {
    let savedPrompt = DEFAULT_JUDGE_SYSTEM_PROMPT;
    let savedThresholds = { ...DEFAULT_EVALUATION_THRESHOLDS };
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('applyloop_judge_config_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.customJudgePrompt) savedPrompt = parsed.customJudgePrompt;
          if (parsed?.thresholds) savedThresholds = { ...savedThresholds, ...parsed.thresholds };
        }
      } catch {
        // ignore storage errors
      }
    }
    return {
      goldenResumeText: '',
      goldenFileName: '',
      goldenExternalScore: '',
      judgeModelIds: [],
      customJudgePrompt: savedPrompt,
      thresholds: savedThresholds,
    };
  });

  const updateJudgeConfig = (next) => {
    setJudgeConfig(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          'applyloop_judge_config_v1',
          JSON.stringify({
            customJudgePrompt: next.customJudgePrompt,
            thresholds: next.thresholds,
          })
        );
      } catch {
        // ignore storage errors
      }
    }
  };

  // Auto-select 1-2 configured non-vision models as default AI Judges once models load
  useEffect(() => {
    if ((judgeConfig.judgeModelIds || []).length > 0 || models.length === 0) return;
    const configured = models.filter((m) => m.configured && !/vision/i.test(m.id));
    const defaults = configured.slice(0, 2).map((m) => m.id);
    if (defaults.length > 0) {
      setJudgeConfig((prev) => ({ ...prev, judgeModelIds: defaults }));
    }
  }, [models, judgeConfig.judgeModelIds]);


  const applyModelOptions = (
    modelResult
  ) => {
    const nextModels =
      Array.isArray(
        modelResult?.models
      )
        ? modelResult.models
        : [];

    setModels(
      nextModels
    );

    setSelectedModelId(
      (current) => {
        if (
          current &&
          nextModels.some(
            (model) =>
              model.id === current
          )
        ) {
          return current;
        }

        const defaultModelId =
          String(
            modelResult
              ?.defaultModelId ||
              ''
          ).trim();

        if (
          defaultModelId &&
          nextModels.some(
            (model) =>
              model.id ===
              defaultModelId
          )
        ) {
          return defaultModelId;
        }

        return (
          nextModels[0]?.id ||
          ''
        );
      }
    );
  };


  const loadTestingData =
    async () => {
      setIsLoading(true);
      setError('');

      try {
        const [
          promptResult,
          runResult,
          modelResult,
        ] =
          await Promise.all([
            promptEngineerRequest(
              '/api/prompt-engineer/prompts'
            ),

            promptEngineerRequest(
              '/api/prompt-engineer/test-runs'
            ),

            promptEngineerRequest(
              '/api/prompt-engineer/models'
            ),
          ]);

        setPrompts(
          promptResult.prompts ||
            []
        );

        setTestRuns(
          runResult.testRuns ||
            []
        );

        applyModelOptions(
          modelResult
        );
      } catch (loadError) {
        setError(
          loadError?.message ||
            'Prompt testing data could not be loaded.'
        );
      } finally {
        setIsLoading(false);
      }
    };

  useEffect(() => {
    let cancelled =
      false;

    const load =
      async () => {
        setIsLoading(true);
        setError('');

        try {
          const [
            promptResult,
            runResult,
            modelResult,
            clientResult,
          ] =
            await Promise.all([
              promptEngineerRequest(
                '/api/prompt-engineer/prompts'
              ),

              promptEngineerRequest(
                '/api/prompt-engineer/test-runs'
              ),

              promptEngineerRequest(
                '/api/prompt-engineer/models'
              ),

              promptEngineerRequest(
                '/api/prompt-engineer/clients'
              ).catch(() => ({ clients: [] })),
            ]);

          if (cancelled) {
            return;
          }

          setPrompts(
            promptResult.prompts ||
              []
          );

          setTestRuns(
            runResult.testRuns ||
              []
          );

          setTestingClients(
            clientResult.clients || []
          );

          applyModelOptions(
            modelResult
          );
        } catch (loadError) {
          if (cancelled) {
            return;
          }

          setError(
            loadError?.message ||
              'Prompt testing data could not be loaded.'
          );
        } finally {
          if (!cancelled) {
            setIsLoading(false);
          }
        }
      };

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  const [
    selectedPromptId,
    setSelectedPromptId,
  ] = useState('');

  const testablePrompts = prompts.filter(
    (prompt) => prompt.workflow === 'tailored_resume'
  );

  const globalPrompt =
    testablePrompts.find((prompt) => prompt.id === selectedPromptId) ||
    testablePrompts.find((prompt) => prompt.scope === 'global') ||
    testablePrompts[0] ||
    null;

  const latestVersion =
    globalPrompt?.latestVersion ||
    null;

  const latestRun =
    latestVersion
      ? (
          testRuns.find(
            (run) =>
              run.versionId ===
              latestVersion.id
          ) || null
        )
      : null;

  const previousRun =
    latestVersion &&
    globalPrompt
      ? (
          testRuns.find(
            (run) =>
              run.templateId ===
                globalPrompt.id &&
              run.versionId !==
                latestVersion.id
          ) || null
        )
      : null;

  const isDeployed =
    Boolean(
      latestVersion &&
      selectedModelId &&
      globalPrompt
        ?.activeDeployment
        ?.versionId ===
        latestVersion.id &&
      globalPrompt
        ?.activeDeployment
        ?.model ===
        selectedModelId
    );

  useEffect(() => {
    let cancelled =
      false;

    const loadDraftPrompt =
      async () => {
        if (
          !latestVersion?.id ||
          latestVersion.status !==
            'draft'
        ) {
          setDraftPromptReady(
            false
          );
          setDraftLoadError(
            ''
          );
          return;
        }

        setDraftPromptReady(
          false
        );
        setDraftLoadError(
          ''
        );

        try {
          const result =
            await promptEngineerRequest(
              `/api/prompt-engineer/prompts/${latestVersion.id}`
            );

          if (cancelled) {
            return;
          }

          const inheritedInput =
            previousRun?.testInput ||
            {};

          setDraftPromptText(
            result?.version
              ?.promptText ||
              ''
          );

          setDraftTestInput({
            sourceResumeText:
              inheritedInput
                .sourceResumeText ||
              '',

            jobDescription:
              inheritedInput
                .jobDescription ||
              '',

            company:
              inheritedInput.company ||
              '',

            position:
              inheritedInput.position ||
              '',

            location:
              inheritedInput.location ||
              '',

            jobUrl:
              inheritedInput.jobUrl ||
              '',

            clientContext:
              inheritedInput
                .clientContext &&
              typeof inheritedInput
                .clientContext ===
                'object' &&
              !Array.isArray(
                inheritedInput
                  .clientContext
              )
                ? inheritedInput
                    .clientContext
                : {},
          });

          setDraftPromptReady(
            true
          );
        } catch (
          draftFailure
        ) {
          if (cancelled) {
            return;
          }

          setDraftLoadError(
            draftFailure?.message ||
              'The draft prompt could not be loaded.'
          );
        }
      };

    loadDraftPrompt();

    return () => {
      cancelled = true;
    };
  }, [
    latestVersion?.id,
    latestVersion?.status,
    previousRun?.id,
    previousRun?.testInput,
  ]);

  useEffect(() => {
    let cancelled =
      false;

    const loadTestedPrompt =
      async () => {
        if (
          !latestRun?.versionId
        ) {
          setTestedPromptDetail(
            null
          );
          setPromptDetailError(
            ''
          );
          return;
        }

        setTestedPromptDetail(
          null
        );
        setPromptDetailError(
          ''
        );

        try {
          const result =
            await promptEngineerRequest(
              `/api/prompt-engineer/prompts/${latestRun.versionId}`
            );

          if (cancelled) {
            return;
          }

          setTestedPromptDetail(
            result
          );
        } catch (
          promptLoadError
        ) {
          if (cancelled) {
            return;
          }

          setPromptDetailError(
            promptLoadError
              ?.message ||
              'The prompt used for this test could not be loaded.'
          );
        }
      };

    loadTestedPrompt();

    return () => {
      cancelled = true;
    };
  }, [
    latestRun?.versionId,
  ]);

  const updateDraftTestInput =
    (
      field,
      value
    ) => {
      setDraftTestInput(
        (current) => ({
          ...current,
          [field]: value,
        })
      );
    };

  const handleCreateNewVersion =
    async () => {
      if (
        !latestVersion?.id ||
        actionLoading
      ) {
        return;
      }

      setActionLoading(
        'new-version'
      );
      setActionError('');
      setActionMessage('');

      try {
        const result =
          await promptEngineerRequest(
            `/api/prompt-engineer/prompts/${latestVersion.id}/new-version`,
            {
              method: 'POST',
            }
          );

        setActionMessage(
          `Version ${result?.version?.versionNumber || ''} created as a draft.`
        );

        await loadTestingData();
      } catch (
        versionFailure
      ) {
        setActionError(
          versionFailure?.message ||
            'A new prompt version could not be created.'
        );
      } finally {
        setActionLoading('');
      }
    };

  const handleSaveDraft =
    async () => {
      if (
        actionLoading ||
        latestVersion?.status !==
          'draft'
      ) {
        return;
      }

      const promptText =
        draftPromptText.trim();

      if (!promptText) {
        setActionError(
          'Prompt text is required.'
        );
        return;
      }

      setActionLoading(
        'save-draft'
      );
      setActionError('');
      setActionMessage('');

      try {
        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${latestVersion.id}`,
          {
            method: 'PATCH',

            headers: {
              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify({
                promptText,
              }),
          }
        );

        setActionMessage(
          `Version ${latestVersion.versionNumber} draft saved.`
        );
      } catch (
        saveFailure
      ) {
        setActionError(
          saveFailure?.message ||
            'The prompt draft could not be saved.'
        );
      } finally {
        setActionLoading('');
      }
    };

  const handleRunDraftTest =
    async () => {
      if (
        actionLoading ||
        latestVersion?.status !==
          'draft'
      ) {
        return;
      }

      const promptText =
        draftPromptText.trim();

      const sourceResumeText =
        draftTestInput
          .sourceResumeText
          .trim();

      const jobDescription =
        draftTestInput
          .jobDescription
          .trim();

      if (!promptText) {
        setActionError(
          'Prompt text is required before testing.'
        );
        return;
      }

      if (!sourceResumeText) {
        setActionError(
          'A source resume is required before testing.'
        );
        return;
      }

      if (!jobDescription) {
        setActionError(
          'A job description is required before testing.'
        );
        return;
      }

      setActionLoading(
        'run-test'
      );
      setActionError('');
      setActionMessage('');

      try {
        /*
         * Save first so the immutable test
         * uses exactly what is visible
         * in the editor.
         */
        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${latestVersion.id}`,
          {
            method: 'PATCH',

            headers: {
              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify({
                promptText,
              }),
          }
        );

        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${latestVersion.id}/test`,
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify({
                ...draftTestInput,

                modelId:
                  selectedModelId,

                sourceResumeText,

                jobDescription,

                company:
                  draftTestInput
                    .company
                    .trim(),

                position:
                  draftTestInput
                    .position
                    .trim(),

                location:
                  draftTestInput
                    .location
                    .trim(),

                jobUrl:
                  draftTestInput
                    .jobUrl
                    .trim(),
              }),
          }
        );

        setActionMessage(
          `Version ${latestVersion.versionNumber} test completed.`
        );

        await loadTestingData();
      } catch (
        testFailure
      ) {
        setActionError(
          testFailure?.message ||
            'The prompt test could not be completed.'
        );
      } finally {
        setActionLoading('');
      }
    };

  const handleRunExistingTest =
    async () => {
      if (
        actionLoading ||
        !latestVersion?.id ||
        latestVersion.status !==
          'testing' ||
        !latestRun?.id
      ) {
        return;
      }

      if (
        latestRun.reviewStatus ===
        'pending'
      ) {
        setActionError(
          'Review the current test before running this prompt version again.'
        );

        return;
      }

      const testInput =
        latestRun.testInput ||
        {};

      const sourceResumeText =
        String(
          testInput
            .sourceResumeText ||
            ''
        ).trim();

      const jobDescription =
        String(
          testInput
            .jobDescription ||
            ''
        ).trim();

      if (!sourceResumeText) {
        setActionError(
          'The previous test does not contain a source resume.'
        );

        return;
      }

      if (!jobDescription) {
        setActionError(
          'The previous test does not contain a job description.'
        );

        return;
      }

      setActionLoading(
        'rerun-test'
      );

      setActionError('');
      setActionMessage('');

      try {
        /*
         * Do not PATCH the prompt.
         *
         * A testing prompt is immutable.
         * Only create another test-run record
         * against this exact version.
         */
        await promptEngineerRequest(
          `/api/prompt-engineer/prompts/${latestVersion.id}/test`,
          {
            method:
              'POST',

            headers: {
              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify({
                ...testInput,

                /*
                 * Prompt text stays immutable.
                 * The Prompt Engineer can compare
                 * the same version across models.
                 */
                modelId:
                  selectedModelId,

                sourceResumeText,

                jobDescription,

                company:
                  String(
                    testInput.company ||
                      ''
                  ).trim(),

                position:
                  String(
                    testInput.position ||
                      ''
                  ).trim(),

                location:
                  String(
                    testInput.location ||
                      ''
                  ).trim(),

                jobUrl:
                  String(
                    testInput.jobUrl ||
                      ''
                  ).trim(),
              }),
          }
        );

        setActionMessage(
          `Version ${latestVersion.versionNumber} produced another test run.`
        );

        await loadTestingData();
      } catch (
        testFailure
      ) {
        setActionError(
          testFailure?.message ||
            'The prompt could not be tested again.'
        );
      } finally {
        setActionLoading('');
      }
    };


  const runAction =
    async (
      key,
      path,
      options = {}
    ) => {
      setActionLoading(key);
      setActionError('');
      setActionMessage('');

      try {
        await promptEngineerRequest(
          path,
          options
        );

        if (
          key === 'accept'
        ) {
          setActionMessage(
            'Prompt test accepted.'
          );
        } else if (
          key === 'reject'
        ) {
          setActionMessage(
            'Prompt test rejected.'
          );
        } else if (
          key === 'approve'
        ) {
          setActionMessage(
            'Prompt version approved.'
          );
        } else if (
          key === 'deploy'
        ) {
          setActionMessage(
            'Global Prompt deployed.'
          );
        }

        await loadTestingData();
      } catch (actionFailure) {
        setActionError(
          actionFailure?.message ||
            'The action could not be completed.'
        );
      } finally {
        setActionLoading('');
      }
    };

  const handleLoadClientResumeIntoDraft = async (cid, source = testResumeSource) => {
      if (!cid) {
        setClientResumeNotice('');
        setDraftTestInput((current) => ({ ...current, clientContext: {} }));
        return;
      }
    setLoadingClientResume(true);
    setClientResumeNotice('');
    setActionError('');
    try {
      const data = await promptEngineerRequest(
        `/api/prompt-engineer/clients/${encodeURIComponent(cid)}/resume?source=${encodeURIComponent(source)}`
      );
      if (data.resumeText) {
        setDraftTestInput((current) => ({
          ...current,
          sourceResumeText: data.resumeText,
          clientContext: data.clientContext || current.clientContext || {},
        }));
        setClientResumeNotice(
          `Loaded ${data.clientName}'s ${
            data.sourceUsed === 'tailored'
              ? 'Tailored Resume'
              : data.sourceUsed === 'original_fallback'
                ? 'Original Resume (no tailored text yet)'
                : 'Original Resume'
          } (${data.resumeText.length.toLocaleString()} chars).`
        );
      } else {
        setClientResumeNotice(
          `No readable resume text found for ${data.clientName}. Paste resume text manually below.`
        );
      }
    } catch (err) {
      setActionError(err?.message || 'Unable to load client resume.');
    } finally {
      setLoadingClientResume(false);
    }
  };

  const testingModeSwitcher = (
    <div className="space-y-3 mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTestingModeTab('prompt_arena')}
            className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition ${
              testingModeTab === 'prompt_arena' || testingModeTab === 'single'
                ? 'bg-[#1E50C3] text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Prompt Arena (Old vs. New vs. Golden)
          </button>
          <button
            type="button"
            onClick={() => setTestingModeTab('benchmark')}
            className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition ${
              testingModeTab === 'benchmark'
                ? 'bg-[#1E50C3] text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Model Arena (Model vs. Model vs. Golden)
          </button>
        </div>

        {testingModeTab === 'single' && (
          <button
            type="button"
            onClick={() => setTestingModeTab('prompt_arena')}
            className="text-xs font-semibold text-blue-600 hover:underline"
          >
            ← Back to 3-Way Prompt Arena
          </button>
        )}
      </div>

      <SharedJudgeConfigBar
        models={models}
        jobDescription={sharedJdPreview || draftTestInput?.jobDescription || ''}
        config={judgeConfig}
        onChange={updateJudgeConfig}
      />
    </div>
  );

  if (isLoading) {
    return (
      <Card>
        <h2>
          Loading prompt test…
        </h2>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <h2>
          Testing unavailable
        </h2>

        <p>
          {error}
        </p>
      </Card>
    );
  }

  if (testingModeTab === 'benchmark') {
    return (
      <>
        {testingModeSwitcher}
        <ModelBenchmarkArena
          prompts={prompts}
          models={models}
          clients={testingClients}
          judgeConfig={judgeConfig}
          onJobDescriptionChange={setSharedJdPreview}
        />
      </>
    );
  }

  if (testingModeTab === 'prompt_arena') {
    return (
      <>
        {testingModeSwitcher}
        <PromptArenaPanel
          prompts={prompts}
          models={models}
          clients={testingClients}
          judgeConfig={judgeConfig}
          onJobDescriptionChange={setSharedJdPreview}
          onPromptsChanged={() => loadTestingData()}
          onSwitchToSingleLifecycle={() => setTestingModeTab('single')}
        />
      </>
    );
  }

  if (
    !globalPrompt ||
    !latestVersion
  ) {
    return (
      <>
        {testingModeSwitcher}
        <Card>
          <h2>
            No Global Prompt
          </h2>

          <p>
            Create a Global Prompt before running tests, or switch to Multi-Model Benchmark &amp; Scoring above.
          </p>
        </Card>
      </>
    );
  }

  if (
    !latestRun &&
    latestVersion.status ===
      'draft'
  ) {
    return (
      <>
      {testingModeSwitcher}
      <div
        className={
          styles.realDraftLayout
        }
      >
        <Card>
          <div
            className={
              styles.realTestHeader
            }
          >
            <div>
              <h2>
                {globalPrompt.name}
              </h2>

              <p>
                {globalPrompt.scope === 'domain'
                  ? `Domain Prompt (${globalPrompt.domainLabel || globalPrompt.domainKey}) · `
                  : globalPrompt.scope === 'client'
                    ? 'Client Prompt · '
                    : 'Global Prompt · '}
                Version {latestVersion.versionNumber}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {testablePrompts.length > 1 && (
                <select
                  className={styles.promptSwitcherSelect}
                  value={globalPrompt.id}
                  onChange={(e) => setSelectedPromptId(e.target.value)}
                  aria-label="Select prompt to test"
                >
                  {testablePrompts.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.scope === 'domain' ? `Domain: ${p.domainLabel || p.domainKey}` : p.scope.toUpperCase()}] {p.name}
                    </option>
                  ))}
                </select>
              )}
              <StatusBadge value="Draft" />
            </div>
          </div>

          <div
            className={
              styles.realDraftNotice
            }
          >
            This is an editable draft. Once a successful AI test begins,
            its prompt text becomes immutable.
          </div>

          {previousRun && (
            <div
              className={
                styles.realComparisonNotice
              }
            >
              Test inputs were preloaded from version {previousRun.versionNumber}{' '}
              so the new prompt can be evaluated against the same resume and job description.
            </div>
          )}

          {draftLoadError && (
            <div
              className={
                styles.realErrorNotice
              }
            >
              {draftLoadError}
            </div>
          )}

          {!draftPromptReady ? (
            <div
              className={
                styles.realPromptLoading
              }
            >
              Loading draft prompt…
            </div>
          ) : (
            <>
              <section
                className={
                  styles.realDraftSection
                }
              >
                <div
                  className={
                    styles.realSectionHeading
                  }
                >
                  <div>
                    <h3>
                      Master Prompt
                    </h3>

                    <p>
                      Internal instructions used by ApplyLoop for this prompt version.
                    </p>
                  </div>

                  <span
                    className={
                      styles.realCharacterCount
                    }
                  >
                    {draftPromptText.length.toLocaleString()} / 200,000
                  </span>
                </div>

                <textarea
                  className={
                    styles.realPromptEditorTextarea
                  }
                  value={
                    draftPromptText
                  }
                  maxLength={200000}
                  spellCheck={false}
                  onChange={(
                    event
                  ) =>
                    setDraftPromptText(
                      event.target.value
                    )
                  }
                />
              </section>

              <section
                className={
                  styles.realDraftSection
                }
              >
                <div
                  className={
                    styles.realSectionHeading
                  }
                >
                  <div>
                    <h3>
                      Test Case
                    </h3>

                    <p>
                      Resume and job data supplied to the model alongside the prompt.
                    </p>
                  </div>
                </div>

                <div
                  className={
                    styles.realDraftFields
                  }
                >
                  <label>
                    <span>
                      Company
                    </span>

                    <input
                      value={
                        draftTestInput.company
                      }
                      onChange={(
                        event
                      ) =>
                        updateDraftTestInput(
                          'company',
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <label>
                    <span>
                      Position
                    </span>

                    <input
                      value={
                        draftTestInput.position
                      }
                      onChange={(
                        event
                      ) =>
                        updateDraftTestInput(
                          'position',
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <label>
                    <span>
                      Location
                    </span>

                    <input
                      value={
                        draftTestInput.location
                      }
                      onChange={(
                        event
                      ) =>
                        updateDraftTestInput(
                          'location',
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <label>
                    <span>
                      Job URL
                    </span>

                    <input
                      value={
                        draftTestInput.jobUrl
                      }
                      onChange={(
                        event
                      ) =>
                        updateDraftTestInput(
                          'jobUrl',
                          event.target.value
                        )
                      }
                    />
                  </label>
                </div>

                <label
                  className={
                    styles.realModelField
                  }
                >
                  <span>
                    AI Model
                  </span>

                  <select
                    value={
                      selectedModelId
                    }
                    onChange={(
                      event
                    ) =>
                      setSelectedModelId(
                        event.target.value
                      )
                    }
                    disabled={
                      Boolean(
                        actionLoading
                      )
                    }
                  >
                    {models.map(
                      (model) => (
                        <option
                          key={
                            model.id
                          }
                          value={
                            model.id
                          }
                        >
                          {model.label}{model.configured ? ' ✓ Configured' : ' (Needs API Key)'}
                        </option>
                      )
                    )}
                  </select>

                  <small>
                    Choose which LLM runs this prompt test. Manage API keys and add custom models in{' '}
                    <Link href="/prompt-engineer/models" style={{ color: '#2563eb', fontWeight: 600 }}>
                      Models &amp; APIs
                    </Link>.
                  </small>
                </label>

                <div className={styles.realModelField}>
                  <span>Load Resume from Client (Tailored Resume or Original) — or Paste Below</span>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <select
                      value={selectedTestClientId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setSelectedTestClientId(cid);
                        handleLoadClientResumeIntoDraft(cid, testResumeSource);
                      }}
                      style={{ flex: 1, minWidth: 240 }}
                    >
                      <option value="">— Paste resume manually —</option>
                      {testingClients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.fullName}
                          {c.hasTailoredResume ? ' ★ Tailored Resume Ready' : c.hasOriginalResume ? ' (Original Resume)' : ''}
                        </option>
                      ))}
                    </select>
                    {selectedTestClientId && (
                      <select
                        value={testResumeSource}
                        onChange={(e) => {
                          const src = e.target.value;
                          setTestResumeSource(src);
                          handleLoadClientResumeIntoDraft(selectedTestClientId, src);
                        }}
                        style={{ minWidth: 215, width: 215 }}
                      >
                        <option value="tailored">Use Tailored Resume</option>
                        <option value="original">Use Original Resume</option>
                      </select>
                    )}
                  </div>
                  {loadingClientResume && (
                    <small style={{ color: '#2563eb' }}>Loading selected client&apos;s resume…</small>
                  )}
                  {clientResumeNotice && (
                    <small style={{ color: '#047857', fontWeight: 600 }}>{clientResumeNotice}</small>
                  )}
                </div>

                <label
                  className={
                    styles.realDraftLargeField
                  }
                >
                  <span>
                    Source Resume (Tailored resumes strictly follow the saved ApplyLoop Master Template)
                  </span>

                  <textarea
                    value={
                      draftTestInput
                        .sourceResumeText
                    }
                    placeholder="Select a Client above to pull their Tailored Resume automatically, or paste any resume text here..."
                    onChange={(
                      event
                    ) =>
                      updateDraftTestInput(
                        'sourceResumeText',
                        event.target.value
                      )
                    }
                  />
                </label>

                <label
                  className={
                    styles.realDraftLargeField
                  }
                >
                  <span>
                    Job Description
                  </span>

                  <textarea
                    value={
                      draftTestInput
                        .jobDescription
                    }
                    onChange={(
                      event
                    ) =>
                      updateDraftTestInput(
                        'jobDescription',
                        event.target.value
                      )
                    }
                  />
                </label>
              </section>

              <AiRunProgressBanner
                active={actionLoading === 'run-test'}
                title="Running Live Prompt Test"
                modelLabels={selectedModelId ? [selectedModelId] : []}
              />

              {actionMessage && (
                <div
                  className={
                    styles.realSuccessNotice
                  }
                >
                  {actionMessage}
                </div>
              )}

              {actionError && (
                <div
                  className={
                    styles.realErrorNotice
                  }
                >
                  {actionError}
                </div>
              )}

              <div
                className={
                  styles.realDraftActions
                }
              >
                <SecondaryButton
                  icon={FiSave}
                  onClick={
                    handleSaveDraft
                  }
                >
                  {actionLoading ===
                  'save-draft'
                    ? 'Saving…'
                    : 'Save Draft'}
                </SecondaryButton>

                <PrimaryButton
                  icon={FiPlay}
                  onClick={
                    handleRunDraftTest
                  }
                >
                  {actionLoading ===
                  'run-test'
                    ? 'Running AI Test…'
                    : 'Run Prompt Test'}
                </PrimaryButton>
              </div>
            </>
          )}
        </Card>
      </div>
      </>
    );
  }

  if (!latestRun) {
    return (
      <>
        {testingModeSwitcher}
        <Card>
          <h2>
            No test result yet
          </h2>

          <p>
            Version {latestVersion.versionNumber} has not produced a saved test run yet.
          </p>
        </Card>
      </>
    );
  }

  const input =
    latestRun.testInput ||
    {};

  return (
    <>
    {testingModeSwitcher}
    <div
      className={
        styles.realTestingLayout
      }
    >
      <Card>
        <div
          className={
            styles.realTestHeader
          }
        >
          <div>
            <h2>
              {globalPrompt.name}
            </h2>

            <p>
              Version {latestVersion.versionNumber}
            </p>
          </div>

          <StatusBadge
            value={
              isDeployed
                ? 'Active'
                : latestVersion.status ===
                    'approved'
                  ? 'Approved'
                  : latestVersion.status ===
                      'testing'
                    ? 'Testing'
                    : 'Draft'
            }
          />
        </div>

        <div
          className={
            styles.realTestMeta
          }
        >
          <div>
            <span>
              Target Role
            </span>

            <strong>
              {input.position ||
                'Not provided'}
            </strong>
          </div>

          <div>
            <span>
              Company
            </span>

            <strong>
              {input.company ||
                'Not provided'}
            </strong>
          </div>

          <div>
            <span>
              Model Used for This Test
            </span>

            <strong>
              {latestRun.model}
            </strong>
          </div>

          <div>
            <span>
              Provider Used for This Test
            </span>

            <strong>
              {latestRun.provider}
            </strong>
          </div>

          <div>
            <span>
              Review
            </span>

            <strong>
              {latestRun.reviewStatus}
            </strong>
          </div>

          <div>
            <span>
              Tested
            </span>

            <strong>
              {formatPromptDate(
                latestRun.testedAt
              )}
            </strong>
          </div>
        </div>

        <div
          className={
            styles.realPromptUsed
          }
        >
          <div
            className={
              styles.realSectionHeading
            }
          >
            <div>
              <h3>
                Prompt Used for This Test
              </h3>

              <p>
                Exact instructions from version {latestRun.versionNumber || latestVersion.versionNumber}.
              </p>
            </div>

            <StatusBadge
              value={
                latestRun.versionStatus ===
                  'approved'
                  ? 'Approved'
                  : latestRun.versionStatus ===
                      'testing'
                    ? 'Testing'
                    : 'Draft'
              }
            />
          </div>

          {promptDetailError ? (
            <div
              className={
                styles.realErrorNotice
              }
            >
              {promptDetailError}
            </div>
          ) : testedPromptDetail
              ?.version
              ?.promptText ? (
            <pre>
              {
                testedPromptDetail
                  .version
                  .promptText
              }
            </pre>
          ) : (
            <div
              className={
                styles.realPromptLoading
              }
            >
              Loading exact prompt version…
            </div>
          )}
        </div>

        <div
          className={
            styles.realPromptRelationship
          }
        >
          <span>
            Prompt
          </span>

          <FiArrowDown />

          <span>
            Model
          </span>

          <FiArrowDown />

          <span>
            Generated Resume
          </span>
        </div>

        <div
          className={
            styles.realTestOutput
          }
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>
              Generated Resume (Saved ApplyLoop Template)
            </h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => setOutputViewMode('template')}
                style={{
                  padding: '5px 10px',
                  borderRadius: 7,
                  border: outputViewMode === 'template' ? '1px solid #2563eb' : '1px solid #cbd5e1',
                  background: outputViewMode === 'template' ? '#eff6ff' : '#fff',
                  color: outputViewMode === 'template' ? '#1d4ed8' : '#475569',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Saved Template View
              </button>
              <button
                type="button"
                onClick={() => setOutputViewMode('raw')}
                style={{
                  padding: '5px 10px',
                  borderRadius: 7,
                  border: outputViewMode === 'raw' ? '1px solid #2563eb' : '1px solid #cbd5e1',
                  background: outputViewMode === 'raw' ? '#eff6ff' : '#fff',
                  color: outputViewMode === 'raw' ? '#1d4ed8' : '#475569',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Raw Text
              </button>
            </div>
          </div>

          {outputViewMode === 'template' ? (
            <ApplyLoopResumePreview
              resumeText={latestRun.generatedResumeText}
              clientInfo={input.clientContext || {}}
              title="Generated Tailored Resume"
            />
          ) : (
            <pre>
              {latestRun.generatedResumeText}
            </pre>
          )}


          {latestRun.factValidation?.unavailable ||
          !latestRun.factValidation ? (
            <div
              className={`${styles.factReviewPanel} ${styles.factReviewUnavailable}`}
              role="status"
            >
              <strong>Factual checks unavailable</strong>
              <p>
                Run a new test before accepting this output.
              </p>
            </div>
          ) : latestRun.factValidation
              .hasPotentialFabrications ? (
            <section
              className={styles.factReviewPanel}
              role="alert"
              aria-label="Factual integrity review"
            >
              <div className={styles.factReviewHeader}>
                <div>
                  <strong>Factual Integrity Review</strong>
                  <p>
                    The generated resume contains
                    potentially unsupported details.
                  </p>
                </div>
                <span className={styles.factReviewCount}>
                  {latestRun.factValidation.issues.length}
                  {' '}
                  {latestRun.factValidation.issues.length === 1
                    ? 'issue'
                    : 'issues'}
                </span>
              </div>

              <ul className={styles.factReviewList}>
                {latestRun.factValidation.issues.map(
                  (issue, index) => (
                    <li
                      key={index}
                      className={styles.factReviewIssue}
                    >
                      <span className={styles.factReviewLabel}>
                        {issue.type || issue.category ||
                          'Unsupported detail'}
                      </span>
                      <span className={styles.factReviewValue}>
                        {issue.value || 'Requires review'}
                      </span>
                    </li>
                  )
                )}
              </ul>

              <p className={styles.factReviewHint}>
                Reject this test and correct the unsupported
                information before testing again.
              </p>
            </section>
          ) : (
            <div
              className={`${styles.factReviewPanel} ${styles.factReviewClear}`}
              role="status"
            >
              <strong>No automated discrepancies detected</strong>
              <p>
                This is not a guarantee of factual accuracy.
                Human review is still required.
              </p>
            </div>
          )}
        </div>
      </Card>

      <Card
        className={
          styles.realReviewCard
        }
      >
        <h2>
          Prompt Review
        </h2>

        <p>
          Review the generated resume before approving this prompt version for deployment.
        </p>

        {latestVersion.status !==
          'draft' && (
          <div
            className={
              styles.realVersionAction
            }
          >
            <SecondaryButton
              icon={FiPlus}
              onClick={
                handleCreateNewVersion
              }
            >
              {actionLoading ===
              'new-version'
                ? 'Creating…'
                : 'Create New Version'}
            </SecondaryButton>

            <small>
              Creates an editable draft while preserving this tested version.
            </small>
          </div>
        )}

        <label
          className={
            styles.realModelField
          }
        >
          <span>
            AI Model
          </span>

          <select
            value={
              selectedModelId
            }
            onChange={(
              event
            ) =>
              setSelectedModelId(
                event.target.value
              )
            }
            disabled={
              Boolean(
                actionLoading
              )
            }
          >
            {models.map(
              (model) => (
                <option
                  key={
                    model.id
                  }
                  value={
                    model.id
                  }
                >
                  {model.label}{model.configured ? ' ✓ Configured' : ' (Needs API Key)'}
                </option>
              )
            )}
          </select>

          <small>
            Testing and deployment use the model selected here. Configure keys in{' '}
            <Link href="/prompt-engineer/models" style={{ color: '#2563eb', fontWeight: 600 }}>
              Models &amp; APIs
            </Link>.
          </small>
        </label>

        <div
          className={
            styles.realLifecycle
          }
        >
          <div>
            <span>
              Test
            </span>
            <strong>
              Complete
            </strong>
          </div>

          <div>
            <span>
              Review
            </span>
            <strong>
              {latestRun.reviewStatus}
            </strong>
          </div>

          <div>
            <span>
              Version
            </span>
            <strong>
              {latestVersion.status}
            </strong>
          </div>

          <div>
            <span>
              Deployment
            </span>
            <strong>
              {isDeployed
                ? 'Active'
                : 'Not deployed'}
            </strong>
          </div>
        </div>

        {latestVersion.status ===
          'testing' && (
          <div
            className={
              styles.realVersionAction
            }
          >
            <SecondaryButton
              icon={FiPlay}
              onClick={
                handleRunExistingTest
              }
            >
              {actionLoading ===
              'rerun-test'
                ? 'Running AI Test…'
                : 'Run Another Test'}
            </SecondaryButton>

            <small>
              Runs this prompt version again with the selected AI model and saves a new test record.
            </small>
          </div>
        )}

        {latestRun.reviewStatus ===
          'pending' &&
          latestVersion.status ===
            'testing' && (
            <div
              className={
                styles.realTestActions
              }
            >
              <SecondaryButton
                onClick={() =>
                  runAction(
                    'reject',
                    `/api/prompt-engineer/test-runs/${latestRun.id}/review`,
                    {
                      method:
                        'POST',

                      headers: {
                        'Content-Type':
                          'application/json',
                      },

                      body:
                        JSON.stringify({
                          decision:
                            'rejected',
                        }),
                    }
                  )
                }
              >
                {actionLoading ===
                'reject'
                  ? 'Rejecting…'
                  : 'Reject'}
              </SecondaryButton>

              <PrimaryButton
                icon={
                  FiCheckCircle
                }
                onClick={() =>
                  runAction(
                    'accept',
                    `/api/prompt-engineer/test-runs/${latestRun.id}/review`,
                    {
                      method:
                        'POST',

                      headers: {
                        'Content-Type':
                          'application/json',
                      },

                      body:
                        JSON.stringify({
                          decision:
                            'accepted',
                        }),
                    }
                  )
                }
              >
                {actionLoading ===
                'accept'
                  ? 'Accepting…'
                  : 'Accept Test'}
              </PrimaryButton>
            </div>
          )}

        {latestRun.reviewStatus ===
          'accepted' &&
          latestVersion.status ===
            'testing' && (
            <PrimaryButton
              icon={FiCheckCircle}
              onClick={() =>
                runAction(
                  'approve',
                  `/api/prompt-engineer/prompts/${latestVersion.id}/approve`,
                  {
                    method:
                      'POST',
                  }
                )
              }
            >
              {actionLoading ===
              'approve'
                ? 'Approving…'
                : 'Approve Version'}
            </PrimaryButton>
          )}

        {latestVersion.status ===
          'approved' &&
          !isDeployed && (
            <PrimaryButton
              icon={FiZap}
              onClick={() =>
                runAction(
                  'deploy',
                  `/api/prompt-engineer/prompts/${latestVersion.id}/deploy`,
                  {
                    method:
                      'POST',

                    headers: {
                      'Content-Type':
                        'application/json',
                    },

                    body:
                      JSON.stringify({
                        modelId:
                          selectedModelId,
                      }),
                  }
                )
              }
            >
              {actionLoading ===
              'deploy'
                ? 'Deploying…'
                : 'Deploy Global Prompt'}
            </PrimaryButton>
          )}

        {isDeployed && (
          <div
            className={
              styles.realSuccessNotice
            }
          >
            <FiCheckCircle />
            This version is the active Global Prompt.
          </div>
        )}

        {latestRun.reviewStatus ===
          'rejected' && (
          <div
            className={
              styles.realErrorNotice
            }
          >
            This test was rejected. You can run this same immutable prompt version again, or create a new version if you want to change the prompt.
          </div>
        )}

        {actionMessage && (
          <div
            className={
              styles.realSuccessNotice
            }
          >
            {actionMessage}
          </div>
        )}

        <AiRunProgressBanner
          active={actionLoading === 'rerun-test'}
          title="Running Another Live Prompt Test"
          modelLabels={selectedModelId ? [selectedModelId] : []}
        />

        {actionError && (
          <div
            className={
              styles.realErrorNotice
            }
          >
            {actionError}
          </div>
        )}
      </Card>
    </div>
    </>
  );
}


function DocumentTestingView() {
  return (
    <div className={styles.testingGrid}>
      <UploadDocumentCard />
      <AssessmentPanel />
      <div className={styles.documentRun}><PrimaryButton icon={FiZap}>Run Integration Test</PrimaryButton></div>
    </div>
  );
}

function DocumentComparisonView() {
  const comparisonRows = [
    ['Structure & Formatting', 5, 4], ['Keyword Relevance', 5, 4], ['Grammar & Clarity', 4, 4], ['Section Completeness', 5, 4], ['Readability', 5, 4],
  ];
  return (
    <>
      <div className={styles.comparisonUploads}><UploadDocumentCard /><UploadDocumentCard /></div>
      <div className={styles.compareButtonRow}><PrimaryButton icon={FiZap}>Compare Documents</PrimaryButton></div>
      <Card className={styles.verdictCard}><h2>Overall Verdict</h2><div><span><small>Document A</small><strong className={styles.greenText}>88%</strong></span><b>Winner</b><span><small>Document B</small><strong className={styles.orangeText}>72%</strong></span></div></Card>
      <Card className={styles.detailedComparison}><h2>Detailed Comparison</h2>{comparisonRows.map(([label, left, right]) => <div key={label}><span>{label}</span><span><StarRating filled={left} /> <b>{left}/5</b></span><span><StarRating filled={right} /> <b>{right}/5</b></span></div>)}</Card>
      <Card><h2>Key Differences</h2><div className={styles.keyDifferences}><div><h3>Document A</h3><p>Stronger action verbs used consistently</p><p>Quantified achievements in 4 of 5 roles</p><p>Missing keywords: agile, scrum, CI/CD</p></div><div><h3>Document B</h3><p>Contact information complete and well-formatted</p><p>Formatting inconsistent in work history section</p><p>Grammar errors found in summary paragraph</p></div></div></Card>
    </>
  );
}

function ClientsPage({ segments }) {
  const clientId = segments[1] || '';
  return clientId ? <ClientDetailPage clientId={clientId} /> : <ClientListPage />;
}

function ClientListPage() {
  const [clientRows, setClientRows] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [clientsData, promptsData] = await Promise.all([
          promptEngineerRequest('/api/prompt-engineer/clients'),
          promptEngineerRequest('/api/prompt-engineer/prompts'),
        ]);
        if (active) {
          setClientRows(clientsData?.clients || []);
          setPrompts(promptsData?.prompts || promptsData?.templates || []);
        }
      } catch (err) {
        if (active) setError(err.message || 'Unable to load clients.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const promptCountByClient = useMemo(() => {
    const map = new Map();
    prompts.forEach((p) => {
      const cid = p.clientId || p.client_id;
      if (cid) map.set(cid, (map.get(cid) || 0) + 1);
    });
    return map;
  }, [prompts]);

  const filtered = clientRows.filter((c) =>
    `${c.fullName || c.name || ''} ${c.email || ''} ${c.plan || ''}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return (
    <>
      <PageHeading title="Clients" showCopy={false} />
      {error && <p style={{ color: '#dc2626', fontSize: 13 }}>{error}</p>}
      <div className={styles.statsGrid}>{[
        { value: String(clientRows.length), label: 'Total Clients', change: 'Synced from Supabase', tone: 'green', icon: FiBriefcase },
        { value: String(clientRows.filter((c) => (c.status || 'active') === 'active').length), label: 'Active Clients', change: 'Available for prompts', tone: 'blue', icon: FiUser },
        { value: String(prompts.filter((p) => p.scope === 'client').length), label: 'Client Prompts', change: 'Custom templates', tone: 'purple', icon: FiFileText },
        { value: String(prompts.length), label: 'Total Templates', change: 'Global + Client', tone: 'green', icon: FiTrendingUp },
      ].map((item) => <StatCard key={item.label} {...item} />)}</div>
      <div className={styles.clientToolbar}>
        <label className={styles.searchBox}>
          <FiSearch />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients..."
          />
        </label>
      </div>
      <div className={styles.clientTableWrap}>
        {loading ? (
          <p style={{ padding: 16 }}>Loading clients...</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr><th>CLIENT NAME</th><th>EMAIL</th><th>PLAN</th><th>STATUS</th><th>CUSTOM PROMPTS</th></tr>
            </thead>
            <tbody>
              {filtered.map((client) => (
                <tr key={client.id}>
                  <td>
                    <Link href={`/prompt-engineer/clients/${encodeURIComponent(client.id)}`} className={styles.clientName}>
                      {client.fullName || client.name || 'Client'}
                    </Link>
                  </td>
                  <td>{client.email || '—'}</td>
                  <td>{client.plan || 'standard'}</td>
                  <td><StatusBadge value={client.status || 'active'} /></td>
                  <td>{promptCountByClient.get(client.id) || 0}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan="5">No clients match your search.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function ClientDetailPage({ clientId }) {
  const [client, setClient] = useState(null);
  const [prompts, setPrompts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [clientsData, promptsData] = await Promise.all([
          promptEngineerRequest('/api/prompt-engineer/clients'),
          promptEngineerRequest('/api/prompt-engineer/prompts'),
        ]);
        if (active) {
          const matched = (clientsData?.clients || []).find((c) => String(c.id) === String(clientId)) || null;
          setClient(matched);
          const allPrompts = promptsData?.prompts || promptsData?.templates || [];
          setPrompts(allPrompts.filter((p) => String(p.clientId || p.client_id) === String(clientId)));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [clientId]);

  const filtered = prompts.filter((p) =>
    `${p.name || ''} ${p.workflow || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <PageHeading
        title={client?.fullName || client?.name || 'Client Prompt Library'}
        backHref="/prompt-engineer/clients"
        actions={
          <Link href="/prompt-engineer/prompt-library/client">
            <PrimaryButton icon={FiFileText}>Manage Client Prompts</PrimaryButton>
          </Link>
        }
      />
      <div className={styles.statsGrid}>{[
        { value: String(prompts.length), label: 'Client Prompts', change: 'Custom templates', tone: 'green', icon: FiFileText },
        { value: String(prompts.filter((p) => p.activeDeployment || p.isDeployed).length), label: 'Deployed', change: 'Live in production', tone: 'blue', icon: FiZap },
        { value: client?.plan || '—', label: 'Client Plan', change: client?.status || 'active', tone: 'green', icon: FiTrendingUp },
        { value: client?.email || '—', label: 'Account', change: 'Verified client', tone: 'purple', icon: FiUser },
      ].map((item) => <StatCard key={item.label} {...item} />)}</div>
      <label className={styles.clientDetailSearch}>
        <FiSearch />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter client prompts..." />
      </label>
      <div className={styles.clientPromptTable}>
        <div className={styles.clientPromptHeader}>
          <span>CUSTOM PROMPTS</span>
          <strong>{filtered.length} Prompt{filtered.length === 1 ? '' : 's'}</strong>
        </div>
        {loading ? (
          <p style={{ padding: 16 }}>Loading prompts...</p>
        ) : filtered.length === 0 ? (
          <p style={{ padding: 16 }}>No custom prompts assigned to this client yet. Create one in Prompt Library → Client Prompt.</p>
        ) : (
          filtered.map((prompt) => (
            <div key={prompt.id} className={styles.clientPromptRow}>
              <div>
                <h3>{prompt.name} <small>v{prompt.latestVersion?.versionNumber || 1}</small></h3>
                <div className={styles.tagRow}>
                  <span className={styles.typeTag}>{prompt.workflow || 'tailored_resume'}</span>
                  <StatusBadge value={prompt.latestVersion?.status || 'draft'} />
                </div>
              </div>
              <div className={styles.clientPromptMetrics}>
                <Link href="/prompt-engineer/testing">
                  <SecondaryButton icon={FiEdit3}>Open in Testing</SecondaryButton>
                </Link>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

function PerformancePage() {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoadError('');
        const data = await promptEngineerRequest('/api/prompt-engineer/analytics');
        if (active) setAnalytics(data);
      } catch (err) {
        if (active) setLoadError(err?.message || 'Unable to load prompt analytics.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const summary = analytics?.summary || {};
  const charts = analytics?.charts || {};
  const liveTopPrompts = analytics?.topPrompts || [];

  return (
    <div className="space-y-5">
      <PageHeading title="Performance Analytics" showCopy={false} />
      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            value: String(summary.totalTemplates ?? 0),
            label: 'Total Prompts',
            change: `${summary.totalVersions ?? 0} versions`,
            tone: 'green',
            icon: FiFileText,
          },
          {
            value: `${summary.acceptanceRate ?? 0}%`,
            label: 'Acceptance Rate',
            change: `${summary.acceptedRuns ?? 0} passed · ${summary.rejectedRuns ?? 0} rejected`,
            tone: 'blue',
            icon: FiCheckCircle,
          },
          {
            value: String(summary.activeDeployments ?? 0),
            label: 'Active Deployments',
            change: 'Live templates',
            tone: 'amber',
            icon: FiClock,
          },
          {
            value: String(summary.totalTestRuns ?? 0),
            label: 'Total Test Runs',
            change: 'All recorded evaluations',
            tone: 'purple',
            icon: FiTrendingUp,
          },
        ].map((item) => (
          <StatCard key={item.label} {...item} />
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-950">Top Performing Prompts</h2>
            <p className="text-xs text-slate-500">Ranked by evaluation volume and test acceptance rate.</p>
          </div>
          <Link
            href="/prompt-engineer/prompt-library"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiLayers className="h-3.5 w-3.5" />
            Manage Prompts
          </Link>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading performance data…</p>
        ) : liveTopPrompts.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">No prompt runs recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {liveTopPrompts.map((prompt, index) => {
              const rateTone =
                prompt.successRate >= 80
                  ? 'text-emerald-600'
                  : prompt.successRate >= 50
                    ? 'text-amber-600'
                    : 'text-rose-600';
              const barTone =
                prompt.successRate >= 80
                  ? 'bg-emerald-500'
                  : prompt.successRate >= 50
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
              return (
                <div
                  key={prompt.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-extrabold text-blue-700">
                      #{index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="truncate text-sm font-bold text-slate-950">
                          {prompt.name}
                        </strong>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-600">
                          {prompt.scope}
                        </span>
                        {prompt.isDeployed && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                            Active{prompt.activeVersionNumber ? ` v${prompt.activeVersionNumber}` : ''}
                          </span>
                        )}
                        {prompt.modelId && (
                          <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700">
                            {prompt.modelId}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {prompt.totalRuns} test run{prompt.totalRuns === 1 ? '' : 's'} · {prompt.acceptedRuns ?? 0} accepted · {prompt.rejectedRuns ?? 0} rejected
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="w-28">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all ${barTone}`}
                          style={{ width: `${Math.min(100, prompt.successRate)}%` }}
                        />
                      </div>
                    </div>
                    <div className="w-16 text-right">
                      <strong className={`block text-sm font-extrabold ${rateTone}`}>
                        {prompt.successRate}%
                      </strong>
                      <span className="text-[10px] font-medium text-slate-400">Accepted</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PromptPerformanceChart
          trend={charts.acceptanceTrend || []}
          summary={summary}
          loading={loading}
          title="Prompt Performance"
          subtitle="Live cumulative acceptance rate across test runs"
        />
        <PromptUsageChart
          workflowUsage={charts.workflowUsage || []}
          modelUsage={charts.modelUsage || []}
          versionUsage={charts.versionUsage || []}
          loading={loading}
          title="Prompt & AI Usage"
          subtitle="Interactive breakdown by workflow, model, and prompt version"
        />
      </div>

      <TokenObservabilityPanel />
    </div>
  );
}

function Toggle({ on = true, onClick }) {
  return <button type="button" onClick={onClick} className={cx(styles.toggle, on && styles.toggleOn)}><span /></button>;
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

  const handleToggleEmail = async () => {
    const next = !emailNotifications;
    setEmailNotifications(next);
    await updateProfile({ emailNotifications: next });
  };

  const initials = String(fullName || user?.name || user?.email || 'PE')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'PE';

  return (
    <>
      <PageHeading title="Profile & Settings" showCopy={false} />
      <div className={styles.settingsContainer}>
        <section className={styles.profileIdentityCard}>
          <div className={styles.profileAvatarBadge}>{initials}</div>
          <div className={styles.profileIdentityMeta}>
            <h2>{fullName || user?.name || 'Prompt Engineer'}</h2>
            <p>{user?.email || 'prompt-engineer@applyloop.com'}</p>
          </div>
          <span className={styles.profileRolePill}>Prompt Engineer</span>
        </section>

        <section className={styles.settingsCard}>
          <div className={styles.settingsCardHeader}>
            <h2>Personal Information</h2>
            <p>Keep your contact details and timezone up to date.</p>
          </div>
          {profileNotice && (
            <div className={styles.settingsNotice}>{profileNotice}</div>
          )}
          <div className={styles.settingsForm}>
            <label className={styles.inputLabel}>
              <span>Full Name</span>
              <input value={fullName} placeholder="Enter your full name" onChange={(e) => setFullName(e.target.value)} />
            </label>
            <label className={styles.inputLabel}>
              <span>Designation</span>
              <input value="Prompt Engineer" readOnly className={styles.readOnlyInput} />
            </label>
            <label className={styles.inputLabel}>
              <span>Email Address</span>
              <input value={user?.email || ''} readOnly className={styles.readOnlyInput} />
            </label>
            <label className={styles.inputLabel}>
              <span>Phone Number</span>
              <input value={phone} placeholder="+1 (555) 000-0000" onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className={styles.inputLabel}>
              <span>Country</span>
              <input value={country} placeholder="e.g. United States" onChange={(e) => setCountry(e.target.value)} />
            </label>
            <label className={styles.inputLabel}>
              <span>Timezone</span>
              <input value={timezone} placeholder="e.g. America/New_York" onChange={(e) => setTimezone(e.target.value)} />
            </label>
          </div>
          <div className={styles.settingsCardFooter}>
            <PrimaryButton icon={FiSave} className={styles.saveSmall} onClick={handleSaveProfile}>
              Save Changes
            </PrimaryButton>
          </div>
        </section>

        <section className={styles.settingsCard}>
          <div className={styles.settingsCardHeader}>
            <h2>Security</h2>
            <p>Update your password to keep your Prompt Engineer workspace secure.</p>
          </div>
          {passwordNotice && (
            <div className={styles.settingsNotice}>{passwordNotice}</div>
          )}
          <div className={styles.securityFields}>
            <label className={styles.inputLabel}>
              <span>Current Password</span>
              <input type="password" placeholder="Enter current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </label>
            <label className={styles.inputLabel}>
              <span>New Password</span>
              <input type="password" placeholder="Enter new password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </label>
            <label className={styles.inputLabel}>
              <span>Confirm New Password</span>
              <input type="password" placeholder="Confirm new password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </label>
          </div>
          <div className={styles.settingsCardFooter}>
            <PrimaryButton icon={FiLock} className={styles.saveSmall} onClick={handleSavePassword}>
              Update Password
            </PrimaryButton>
          </div>
        </section>

        <section className={styles.settingsCard}>
          <div className={styles.settingsCardHeader}>
            <h2>Notification Preferences</h2>
            <p>Control how you receive prompt testing and deployment alerts.</p>
          </div>
          <div className={styles.notificationList}>
            <div>
              <span>
                <strong>Email Notifications</strong>
                <small>Receive prompt test and deployment updates via email</small>
              </span>
              <Toggle on={emailNotifications} onClick={handleToggleEmail} />
            </div>
          </div>
        </section>

        <div style={{ marginTop: 8 }}>
          <OrgChartPanel />
        </div>
      </div>
    </>
  );
}

export default function PromptEngineerPortal() {
  const router = useRouter();

  const {
    user,
    logout,
  } = useAuth();

  const segments =
    getSegments(router);

  const section =
    segments[0] ||
    'dashboard';

  useEffect(() => {
    if (
      user?.role &&
      user.role !==
        USER_ROLES.PROMPT_ENGINEER
    ) {
      router.replace(
        getRoleHome(user.role)
      );
    }
  }, [
    router,
    user?.role,
  ]);

  // Prompt-engineer content must never render
  // for another workspace role while redirecting.
  if (
    user?.role !==
    USER_ROLES.PROMPT_ENGINEER
  ) {
    return null;
  }

  const metadata =
    ROLE_PAGE_META[
      USER_ROLES.PROMPT_ENGINEER
    ]?.[section] || [
      'Prompt Engineer Workspace',
      'Build, test, and manage ApplyLoop prompts.',
    ];

  const navigation =
    (
      ROLE_NAVIGATION[
        USER_ROLES.PROMPT_ENGINEER
      ] || []
    ).map((item) => ({
      ...item,
      section:
        item.href ===
        '/prompt-engineer'
          ? 'dashboard'
          : String(item.href)
              .split('?')[0]
              .split('/')
              .filter(Boolean)
              .pop() ||
            'dashboard',
    }));

  let page =
    <DashboardPage />;

  if (segments[0] === 'prompt-library') {
    page = (
      <PromptLibraryPage
        segments={segments}
      />
    );
  } else if (
    segments[0] === 'models'
  ) {
    page = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <LlmProvidersPanel />
        <TokenObservabilityPanel />
      </div>
    );
  } else if (
    segments[0] === 'testing'
  ) {
    page = (
      <TestingPage
        segments={segments}
      />
    );
  } else if (
    segments[0] === 'clients'
  ) {
    page = (
      <ClientsPage
        segments={segments}
      />
    );
  } else if (
    segments[0] ===
    'performance'
  ) {
    page = <PerformancePage />;
  } else if (
    segments[0] === 'settings'
  ) {
    page = <SettingsPage />;
  }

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
        homeHref="/prompt-engineer"
        title={metadata[0]}
        subtitle={metadata[1]}
        workspaceLabel="Prompt Workspace"
        roleLabel="Prompt Engineer"
        user={user}
        onLogout={logout}
      >
        {page}
      </WorkspaceShell>
    </>
  );
}
