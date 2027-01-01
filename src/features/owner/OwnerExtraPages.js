import SupportThread from "./SupportThread";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  FiAlertTriangle,
  FiBarChart2,
  FiBell,
  FiCheck,
  FiCheckCircle,
  FiDatabase,
  FiDownload,
  FiEdit2,
  FiFileText,
  FiGlobe,
  FiRefreshCw,
  FiSearch,
  FiSettings,
  FiShield,
  FiSliders,
  FiTrendingUp,
  FiUsers,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import AccountPauseControlPanel from '../../shared/components/AccountPauseControlPanel';
import OrgChartPanel from '../../shared/components/OrgChartPanel';
import TokenObservabilityPanel from '../../shared/components/TokenObservabilityPanel';
import GoogleDriveSyncSettingsCard from '../../shared/components/GoogleDriveSyncSettingsCard';
import LlmProvidersPanel from '../prompt-engineer/LlmProvidersPanel';
import { AxisLineChart } from './OwnerCharts';
import styles from './OwnerPortal.module.css';

const cn = (...values) => values.filter(Boolean).join(' ');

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

function PageHeader({ title, subtitle, actions }) {
  return (
    <header className={styles.pageHeader}>
      <div><h1>{title}</h1><p>{subtitle}</p></div>
      <div className={styles.pageHeaderActions}>{actions}</div>
    </header>
  );
}

function Card({ children, className }) {
  return <section className={cn(styles.card, className)}>{children}</section>;
}

function Button({ children, icon: Icon, secondary = false, onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(styles.button, secondary ? styles.button_secondary : styles.button_primary)}
    >
      {Icon && <Icon />}
      {children}
    </button>
  );
}

function Badge({ children, tone = 'green' }) {
  return <span className={cn(styles.extraBadge, styles[`extraBadge_${tone}`])}>{children}</span>;
}

function MetricCard({ icon: Icon, label, value, tone }) {
  return (
    <div className={styles.analyticsMetric}>
      <span className={cn(styles.analyticsMetricIcon, styles[`analyticsMetric_${tone}`])}><Icon /></span>
      <div><small>{label}</small><strong className={styles[`analyticsValue_${tone}`]}>{value}</strong></div>
    </div>
  );
}

export function PromptSystemPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPrompts = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/prompt-engineer/analytics', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to load prompt system data.');
      setData(payload);
    } catch (err) {
      setError(err.message || 'Unable to load prompt system data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPrompts();
  }, []);

  const summary = data?.summary || {};
  const topPrompts = data?.topPrompts || [];
  const recentActivity = data?.recentActivity || [];

  return (
    <>
      <PageHeader
        title="Prompt System Management"
        subtitle="Live visibility into managed AI prompt templates, test runs, and active deployments"
        actions={<Button secondary icon={FiRefreshCw} onClick={loadPrompts}>Refresh</Button>}
      />
      {error && <p className={styles.redText}>{error}</p>}
      <div className={styles.analyticsMetricGrid}>
        <MetricCard icon={FiFileText} label="TOTAL TEMPLATES" value={String(summary.totalTemplates ?? 0)} tone="blue" />
        <MetricCard icon={FiCheckCircle} label="ACTIVE DEPLOYMENTS" value={String(summary.activeDeployments ?? 0)} tone="green" />
        <MetricCard icon={FiTrendingUp} label="ACCEPTANCE RATE" value={`${summary.acceptanceRate ?? 0}%`} tone="purple" />
        <MetricCard icon={FiBarChart2} label="TOTAL TEST RUNS" value={String(summary.totalTestRuns ?? 0)} tone="amber" />
      </div>
      <div className={styles.workflowBanner}>
        <span className={styles.workflowIcon}>!</span>
        <div>
          <h3>Managed Prompt Governance</h3>
          <p>
            <strong>1. Draft:</strong> Prompt Engineers author Global, Domain, or Client templates →{' '}
            <strong>2. Test:</strong> Run live resume generation with factual-integrity verification →{' '}
            <strong>3. Approve &amp; Deploy:</strong> Push approved versions to production.
          </p>
        </div>
      </div>
      <div style={{ marginBottom: 20 }}>
        <LlmProvidersPanel />
      </div>
      <div style={{ marginBottom: 20 }}>
        <TokenObservabilityPanel />
      </div>
      <Card className={styles.promptTableCard}>
        <h2 className={styles.sectionTitle}>Managed Prompt Templates</h2>
        {loading ? (
          <p style={{ padding: 16 }}>Loading prompt templates...</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr><th>PROMPT NAME</th><th>SCOPE</th><th>WORKFLOW</th><th>TEST RUNS</th><th>ACCEPTANCE</th><th>DEPLOYMENT</th></tr>
            </thead>
            <tbody>
              {topPrompts.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.name}</strong></td>
                  <td><Badge tone={row.scope === 'global' ? 'purple' : 'blue'}>{row.scope}</Badge></td>
                  <td>{row.workflow}</td>
                  <td className={styles.boldText}>{row.totalRuns}</td>
                  <td className={styles.boldText}>{row.successRate}%</td>
                  <td><Badge tone={row.isDeployed ? 'green' : 'gray'}>{row.isDeployed ? 'Live' : 'Draft / Staging'}</Badge></td>
                </tr>
              ))}
              {topPrompts.length === 0 && (
                <tr><td colSpan="6">No managed prompt templates found yet.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </Card>
      <Card>
        <h2 className={styles.sectionTitle}>Recent Prompt Test Runs</h2>
        <table className={styles.table}>
          <thead><tr><th>TEMPLATE</th><th>SCOPE</th><th>MODEL</th><th>DECISION</th><th>DATE</th></tr></thead>
          <tbody>
            {recentActivity.map((item) => (
              <tr key={item.id}>
                <td><strong>{item.templateName}</strong></td>
                <td>{item.scope}</td>
                <td>{item.modelId}</td>
                <td><Badge tone={item.status === 'accepted' ? 'green' : item.status === 'rejected' ? 'red' : 'blue'}>{item.status}</Badge></td>
                <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</td>
              </tr>
            ))}
            {recentActivity.length === 0 && (
              <tr><td colSpan="5">No test runs recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}

export function EscalationsIssuesPage() {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadEscalations = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/admin/escalations', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to load escalations.');
      setData(payload);
    } catch (err) {
      setError(err.message || 'Unable to load escalations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEscalations();
  }, []);

  const summary = data?.summary || {};
  const items = (data?.items || []).filter((item) => {
    if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
    if (!search.trim()) return true;
    return `${item.title} ${item.detail} ${item.sourceLabel} ${item.status}`
      .toLowerCase()
      .includes(search.toLowerCase());
  });

  return (
    <>
      <PageHeader
        title="Escalations & Issues"
        subtitle="Unified live feed of client support tickets, quality complaints, chief escalations, and audit flags"
        actions={<Button secondary icon={FiRefreshCw} onClick={loadEscalations}>Refresh</Button>}
      />
      {error && <p className={styles.redText}>{error}</p>}
      <div className={styles.issueMetricGrid}>
        <MetricCard icon={FiAlertTriangle} label="CRITICAL OPEN" value={String(summary.critical ?? 0)} tone="red" />
        <MetricCard icon={FiBell} label="OPEN ISSUES" value={String(summary.open ?? 0)} tone="amber" />
        <MetricCard icon={FiCheckCircle} label="RESOLVED" value={String(summary.resolved ?? 0)} tone="green" />
        <MetricCard icon={FiSettings} label="TOTAL LOGGED" value={String(summary.total ?? 0)} tone="gray" />
      </div>
      <Card className={styles.issueListCard}>
        <div className={styles.searchPanel}>
          <label className={styles.searchField}>
            <FiSearch />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tickets, complaints, or escalations..."
            />
          </label>
          <label className={styles.selectField}>
            <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
              <option value="all">All Sources</option>
              <option value="support_ticket">Client Support</option>
              <option value="complaint">Client Complaints</option>
              <option value="chief_escalation">Chief Escalations</option>
              <option value="audit_escalation">Audit Escalations</option>
            </select>
          </label>
        </div>
        {loading ? (
          <p style={{ padding: 16 }}>Loading escalations...</p>
        ) : items.length === 0 ? (
          <p style={{ padding: 16 }}>No escalations or open support issues match this filter.</p>
        ) : (
          <div>
            {items.map((issue) => (
              <div key={`${issue.source}-${issue.id}`} className={styles.issueRow}>
                <div className={styles.issueHeading}>
                  <h3>{issue.title}</h3>
                  <Badge tone="blue">{issue.sourceLabel}</Badge>
                  <Badge tone={issue.severity === 'critical' ? 'red' : issue.severity === 'high' ? 'amber' : 'yellow'}>
                    {issue.severity}
                  </Badge>
                  <Badge tone={['resolved', 'closed'].includes(issue.status) ? 'green' : 'red'}>
                    {issue.status}
                  </Badge>
                </div>
                <p>{issue.detail}</p>
                {issue.source === "support_ticket" && <SupportThread ticketId={issue.id} getToken={getAccessToken} onResolved={loadEscalations} />}
                <div className={styles.issueMeta}>
                  <span>Logged: <strong>{issue.createdAt ? new Date(issue.createdAt).toLocaleString() : '—'}</strong></span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function SettingsSection({ icon: Icon, tone, title, subtitle, children, className }) {
  return (
    <Card className={cn(styles.settingsSection, className)}>
      <div className={styles.settingsSectionHead}>
        <span className={cn(styles.settingsSectionIcon, styles[`settingsIcon_${tone}`])}><Icon /></span>
        <div><h2>{title}</h2><p>{subtitle}</p></div>
      </div>
      {children}
    </Card>
  );
}

export function SettingsPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({
    company_name: 'ApplyLoop',
    support_email: 'support@applyloop.com',
    default_daily_applicant_target: 10,
    grace_period_days: 3,
    maintenance_mode: false,
    stripe_enabled: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getAccessToken();
        const res = await fetch('/api/admin/settings', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || 'Unable to load settings.');
        if (active) {
          setData(payload);
          if (payload.settings) setForm(payload.settings);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to save settings.');
      setNotice('Platform configuration saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const roleCounts = data?.roleCounts || {};
  const integrations = data?.integrations || [];
  const canEdit = Boolean(data?.canEdit);

  return (
    <>
      <PageHeader title="Settings & Permissions" subtitle="Live platform configuration, account pause controls, active roles, and external integrations" />
      <AccountPauseControlPanel />
      <div style={{ marginTop: 20, marginBottom: 20 }}>
        <OrgChartPanel />
      </div>
      {error && <p className={styles.redText}>{error}</p>}
      {notice && <p style={{ color: '#15803d', fontSize: 13, fontWeight: 600 }}>{notice}</p>}
      <SettingsSection icon={FiShield} tone="purple" title="User Roles & Active Accounts" subtitle="Live active user counts by ApplyLoop workspace role">
        <div className={styles.rolesGrid}>
          {[
            ['user_client', 'Clients', 'Job search dashboard, onboarding, job links', 'green'],
            ['applicant', 'Applicants', 'AI workshop & tailored applications', 'blue'],
            ['linker', 'Linkers', 'Job sourcing & verified link allocations', 'blue'],
            ['chief_applicant', 'Chief Applicants', 'Team supervision, review & escalations', 'amber'],
            ['prompt_engineer', 'Prompt Engineers', 'AI prompt library, testing & deployment', 'purple'],
            ['team_auditor', 'Team Auditors', 'Application quality audits & complaints', 'amber'],
            ['chief_auditor', 'Chief Auditors', 'Audit rules, oversight & escalations', 'red'],
            ['owner', 'Owners & Admins', 'Mission control & platform administration', 'red'],
          ].map(([key, label, detail, tone]) => (
            <div key={key} className={styles.roleCard}>
              <div>
                <Badge tone={tone}>{label}</Badge>
                <span>
                  {key === 'owner'
                    ? (roleCounts.owner || 0) + (roleCounts.admin || 0) + (roleCounts.operations || 0)
                    : roleCounts[key] || 0}{' '}
                  active
                </span>
              </div>
              <p>{detail}</p>
            </div>
          ))}
        </div>
      </SettingsSection>

      <div className={styles.settingsColumns}>
        <SettingsSection icon={FiSliders} tone="green" title="Platform Configuration" subtitle="System-wide defaults">
          {loading ? (
            <p>Loading configuration...</p>
          ) : (
            <div className={styles.configStack}>
              <label>
                <strong>Company Name</strong>
                <input
                  value={form.company_name || ''}
                  disabled={!canEdit}
                  onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
                />
              </label>
              <label>
                <strong>Support Contact Email</strong>
                <input
                  value={form.support_email || ''}
                  disabled={!canEdit}
                  onChange={(e) => setForm((f) => ({ ...f, support_email: e.target.value }))}
                />
              </label>
              <label>
                <strong>Default Daily Applicant Target</strong>
                <input
                  type="number"
                  min="1"
                  value={form.default_daily_applicant_target ?? 10}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, default_daily_applicant_target: Number(e.target.value) }))
                  }
                />
              </label>
              <label>
                <strong>Subscription Grace Period (Days)</strong>
                <input
                  type="number"
                  min="0"
                  value={form.grace_period_days ?? 3}
                  disabled={!canEdit}
                  onChange={(e) => setForm((f) => ({ ...f, grace_period_days: Number(e.target.value) }))}
                />
              </label>
              <label>
                <strong>Max Concurrent Client Profiles in Workshop</strong>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={form.max_concurrent_workshop_profiles ?? 3}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      max_concurrent_workshop_profiles: Math.min(10, Math.max(1, Number(e.target.value) || 1)),
                    }))
                  }
                />
              </label>
            </div>
          )}
          {canEdit ? (
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save Configuration'}
            </Button>
          ) : (
            <p style={{ fontSize: 12, color: '#64748b', marginTop: 12 }}>
              Owner view is read-only. Platform configuration changes are applied by an Administrator.
            </p>
          )}
        </SettingsSection>

        <div className={styles.settingsRightStack}>
          <SettingsSection icon={FiGlobe} tone="blue" title="API & Integrations" subtitle="Live environment status">
            {integrations.map((item) => (
              <div key={item.name} className={styles.integrationRow}>
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.detail}</small>
                </div>
                <Badge tone={item.status === 'Connected' ? 'green' : item.status === 'Placeholder' ? 'amber' : 'gray'}>
                  {item.status}
                </Badge>
              </div>
            ))}
          </SettingsSection>
          <SettingsSection icon={FiDatabase} tone="amber" title="Email and renewals" subtitle="Operational workflow configuration">
            <div className={styles.backupRow}>
              <strong>Account Credential Emails</strong>
              <small>Sent manually by Administrators using the one-click credential copy modal.</small>
            </div>
            <div className={styles.backupRow}>
              <strong>Manual renewals</strong>
              <small>Online checkout is disabled. Confirm renewals in client management.</small>
            </div>
          </SettingsSection>
        </div>
      </div>
      <div style={{ marginTop: 20 }}>
        <GoogleDriveSyncSettingsCard />
      </div>
    </>
  );
}

export function ClientDetailsPage({ basePath = '/owner' }) {
  return (
    <div className={styles.clientDetailsPageHead}>
      <div>
        <Link href={`${basePath}/client-management`} className={styles.backLink}>← Back to Client Management</Link>
        <h1>Client Details</h1>
        <p>Select any client inside Client Management to view live onboarding, subscription, and performance data.</p>
      </div>
    </div>
  );
}

export function AnalyticsReportsPage() {
  return (
    <Card>
      <h2 className={styles.sectionTitle}>Analytics &amp; Reports</h2>
      <p>Use Owner Analytics &amp; Reports for live Supabase metrics.</p>
      <AxisLineChart values={[0, 0, 0, 0, 0]} xLabels={['Jan', 'Feb', 'Mar', 'Apr', 'May']} maxY={10} yStep={2} color="#3b82f6" />
    </Card>
  );
}
