import crypto from 'crypto';
import {
  ATS_BENCHMARK_THRESHOLD,
  computeThreeLensScores,
} from '../ai/threeLensResumeScorer.js';

/**
 * Pure, deterministic Operations Watchtower & Anti-Exploit Integrity Analyzer.
 *
 * Detects:
 *  - Stalled active clients (no applications in 24h / 48h+)
 *  - Applications / job links / drafts taking too long
 *  - Subscriptions near expiration or quota >= 85% (renewal needed)
 *  - High declines / rejection rate & high pending backlog
 *  - Missing submission confirmation snapshots
 *  - Duplicate / reused confirmation snapshots (SHA-256 hash or filename reuse)
 *  - Identical / copy-pasted un-tailored resumes across multiple jobs
 *  - Rapid-fire / bot-like submission bursts (3+ apps in 5 min)
 *  - Duplicate Job URLs or duplicate (client, company, position) count padding
 *  - Low-effort / empty submissions (missing URL, tiny JD, tiny resume)
 */

export function hashNormalizedResume(text = '') {
  const normalized = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (normalized.length < 120) return '';
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function normalizeUrl(raw = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  return s.replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

function hoursBetween(earlierIso, nowMs) {
  if (!earlierIso) return null;
  const ts = new Date(earlierIso).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.max(0, (nowMs - ts) / (1000 * 60 * 60));
}

function daysUntil(futureIso, nowMs) {
  if (!futureIso) return null;
  const ts = new Date(futureIso).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.ceil((ts - nowMs) / (1000 * 60 * 60 * 24));
}

function severityRank(severity) {
  if (severity === 'critical') return 3;
  if (severity === 'warning') return 2;
  return 1;
}

export function analyzeOperationsIntegrity({
  clients = [],
  subscriptions = [],
  applications = [],
  jobRequests = [],
  drafts = [],
  assignments = [],
  applicantsById = new Map(),
  profilesById = new Map(),
  now = new Date(),
}) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const alerts = [];

  const getApplicantName = (applicantId, userId) => {
    const appRow = applicantId ? applicantsById.get(applicantId) : null;
    const uid = userId || appRow?.user_id || null;
    const prof = uid ? profilesById.get(uid) : null;
    return prof?.full_name || 'Assigned Applicant';
  };

  const getClientName = (client) => {
    if (!client) return 'Client';
    const prof = client.user_id ? profilesById.get(client.user_id) : null;
    return client.fullName || prof?.full_name || 'Client';
  };

  const getClientEmail = (client) => {
    if (!client) return '';
    const prof = client.user_id ? profilesById.get(client.user_id) : null;
    return client.email || prof?.email || '';
  };

  // Map client -> assigned applicants
  const clientApplicantsMap = new Map();
  for (const row of assignments) {
    const list = clientApplicantsMap.get(row.client_id) || [];
    list.push({
      applicantId: row.applicant_id,
      name: getApplicantName(row.applicant_id),
    });
    clientApplicantsMap.set(row.client_id, list);
  }

  // Map client -> subscription
  const subByClientId = new Map();
  for (const sub of subscriptions) {
    if (sub.client_id) subByClientId.set(sub.client_id, sub);
  }

  // Group applications, jobRequests, drafts by client
  const appsByClient = new Map();
  for (const app of applications) {
    const list = appsByClient.get(app.client_id) || [];
    list.push(app);
    appsByClient.set(app.client_id, list);
  }

  const linksByClient = new Map();
  for (const req of jobRequests) {
    const list = linksByClient.get(req.client_id) || [];
    list.push(req);
    linksByClient.set(req.client_id, list);
  }

  const draftsByClient = new Map();
  for (const draft of drafts) {
    const list = draftsByClient.get(draft.client_id) || [];
    list.push(draft);
    draftsByClient.set(draft.client_id, list);
  }

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const clientAlertCounts = new Map();
  const clientExploitCounts = new Map();
  const clientMaxSeverity = new Map();

  const pushAlert = (alert) => {
    alerts.push(alert);
    if (alert.clientId) {
      clientAlertCounts.set(alert.clientId, (clientAlertCounts.get(alert.clientId) || 0) + 1);
      if (alert.category === 'anti_exploit') {
        clientExploitCounts.set(
          alert.clientId,
          (clientExploitCounts.get(alert.clientId) || 0) + 1
        );
      }
      const prev = clientMaxSeverity.get(alert.clientId) || 'healthy';
      if (severityRank(alert.severity) > severityRank(prev)) {
        clientMaxSeverity.set(alert.clientId, alert.severity);
      }
    }
  };

  // ── 1. PER-CLIENT VELOCITY, RENEWALS, DECLINES, PENDINGS & SNAPSHOT COVERAGE ──
  const clientTimeline = [];

  for (const client of clients) {
    const clientName = getClientName(client);
    const clientEmail = getClientEmail(client);
    const assigned = clientApplicantsMap.get(client.id) || [];
    const primaryApplicant = assigned[0]?.name || 'Unassigned';
    const clientApps = (appsByClient.get(client.id) || []).slice().sort((a, b) => {
      return new Date(b.applied_at || b.created_at || 0).getTime() -
        new Date(a.applied_at || a.created_at || 0).getTime();
    });
    const clientLinks = linksByClient.get(client.id) || [];
    const clientDrafts = draftsByClient.get(client.id) || [];
    const sub = subByClientId.get(client.id) || null;

    const completed = Math.max(Number(client.applications_completed || 0), clientApps.length);
    const limit = Number(client.application_limit || 0);
    const quotaPercent = limit > 0 ? Math.min(100, Math.round((completed / limit) * 100)) : 0;
    const isActive = client.status === 'active';

    if (isActive && !assigned.length) {
      pushAlert({ id: 'assignment-' + client.id, code: 'UNASSIGNED', category: 'timeline', severity: 'critical',
        title: 'Active client needs an applicant', clientId: client.id, clientName, applicantName: primaryApplicant,
        evidence: 'No assignment recorded.', recommendedAction: 'Assign an available applicant in client management.' });
    }
    for (const app of clientApps.filter(a => a.sync_status === 'sync_error')) {
      pushAlert({ id: 'sync-' + app.id, code: 'SYNC_INCOMPLETE', category: 'quality', severity: 'warning',
        title: 'Submission archive incomplete', clientId: client.id, clientName, applicantName: primaryApplicant,
        evidence: app.company + ' · ' + app.position, recommendedAction: 'Open this application in Tracker and retry the archive.' });
    }

    // Last application timestamp & velocity
    const latestApp = clientApps[0] || null;
    const lastAppliedAt = latestApp?.applied_at || latestApp?.created_at || null;
    const hoursSinceLastApp = lastAppliedAt
      ? hoursBetween(lastAppliedAt, nowMs)
      : hoursBetween(client.created_at, nowMs);

    let velocityStatus = 'active';
    if (isActive && (limit === 0 || completed < limit)) {
      if (!lastAppliedAt) {
        velocityStatus = hoursSinceLastApp !== null && hoursSinceLastApp >= 24 ? 'stalled_48h' : 'never_applied';
      } else if (hoursSinceLastApp >= 48) {
        velocityStatus = 'stalled_48h';
      } else if (hoursSinceLastApp >= 24) {
        velocityStatus = 'stalled_24h';
      }

      if (hoursSinceLastApp !== null && hoursSinceLastApp >= 48) {
        const hrs = Math.round(hoursSinceLastApp);
        pushAlert({
          id: `stalled-48h-${client.id}`,
          code: 'STALLED_48H',
          category: 'timeline',
          severity: 'critical',
          title: `No applications sent in ${hrs}h`,
          clientId: client.id,
          clientName,
          applicantName: primaryApplicant,
          evidence: lastAppliedAt
            ? `Last application was ${hrs} hours ago (${latestApp.company}). Quota: ${completed}/${limit || '∞'}.`
            : `Client onboarded ${hrs} hours ago with 0 applications sent yet.`,
          recommendedAction:
            assigned.length === 0
              ? 'Assign an Applicant immediately.'
              : `Follow up with ${primaryApplicant} or reassign client.`,
        });
      } else if (hoursSinceLastApp !== null && hoursSinceLastApp >= 24) {
        const hrs = Math.round(hoursSinceLastApp);
        pushAlert({
          id: `stalled-24h-${client.id}`,
          code: 'STALLED_24H',
          category: 'timeline',
          severity: 'warning',
          title: `No applications sent in ${hrs}h (24–48h window)`,
          clientId: client.id,
          clientName,
          applicantName: primaryApplicant,
          evidence: lastAppliedAt
            ? `Last submission was ${hrs}h ago (${latestApp.company}).`
            : `Client active for ${hrs}h with 0 submissions.`,
          recommendedAction: `Check in with ${primaryApplicant} to keep daily velocity on track.`,
        });
      }
    }

    // Renewal & quota exhaustion checks
    const renewalEndIso = sub?.current_period_end || sub?.ends_at || null;
    const daysLeft = daysUntil(renewalEndIso, nowMs);
    const subStatus = String(sub?.status || '').toLowerCase();
    let renewalStatus = renewalEndIso ? 'healthy' : 'unknown';

    if (!renewalEndIso && isActive) {
      pushAlert({ id: 'subscription-' + client.id, code: 'RENEWAL_UNKNOWN', category: 'renewal', severity: 'warning',
        title: 'Renewal date unavailable', clientId: client.id, clientName, applicantName: primaryApplicant,
        evidence: 'No current period end.', recommendedAction: 'Verify the subscription period.' });
    }
    if (subStatus === 'past_due' || subStatus === 'expired' || (daysLeft !== null && daysLeft <= 0)) {
      renewalStatus = 'overdue';
      pushAlert({
        id: `renewal-overdue-${client.id}`,
        code: 'RENEWAL_NEEDED',
        category: 'renewal',
        severity: 'critical',
        title: 'Subscription expired or renewal overdue',
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `Plan: ${client.plan || 'Standard'} · Status: ${subStatus || 'Expired'} · Quota: ${completed}/${limit || '∞'}.`,
        recommendedAction: 'Reach out to Client for renewal or pause applications until payment clears.',
      });
    } else if (
      (daysLeft !== null && daysLeft <= 7) ||
      (limit > 0 && quotaPercent >= 85)
    ) {
      renewalStatus = daysLeft !== null && daysLeft <= 7 ? 'due_soon' : 'quota_almost_full';
      const criticalRenewal = (daysLeft !== null && daysLeft <= 3) || quotaPercent >= 95;
      pushAlert({
        id: `renewal-soon-${client.id}`,
        code: 'RENEWAL_NEEDED',
        category: 'renewal',
        severity: criticalRenewal ? 'critical' : 'warning',
        title:
          daysLeft !== null && daysLeft <= 7
            ? `Subscription ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`
            : `Application quota at ${quotaPercent}% (${completed}/${limit})`,
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `Plan: ${client.plan || 'Standard'} · Completed: ${completed}/${limit || '∞'}${
          daysLeft !== null ? ` · ${daysLeft}d remaining` : ''
        }.`,
        recommendedAction: 'Trigger renewal outreach before service pauses.',
      });
    }

    // Slow / aging job links & drafts
    const agingLinks = clientLinks.filter((link) => {
      if (!['new', 'in_review', 'pending', 'in_progress'].includes(String(link.status || '').toLowerCase())) {
        return false;
      }
      const ageHrs = hoursBetween(link.created_at, nowMs);
      return ageHrs !== null && ageHrs >= 24;
    });
    const agingDrafts = clientDrafts.filter((draft) => {
      const ageHrs = hoursBetween(draft.updated_at || draft.created_at, nowMs);
      return ageHrs !== null && ageHrs >= 24;
    });

    if (agingLinks.length > 0 || agingDrafts.length > 0) {
      const maxAgeHrs = Math.round(
        Math.max(
          ...agingLinks.map((l) => hoursBetween(l.created_at, nowMs) || 0),
          ...agingDrafts.map((d) => hoursBetween(d.updated_at || d.created_at, nowMs) || 0)
        )
      );
      pushAlert({
        id: `slow-work-${client.id}`,
        code: 'SLOW_SUBMISSION',
        category: 'timeline',
        severity: maxAgeHrs >= 48 ? 'critical' : 'warning',
        title: `Applications taking too long (${maxAgeHrs}h open)`,
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `${agingLinks.length} pending job link(s) and ${agingDrafts.length} unfinished draft(s) open over 24h.`,
        recommendedAction: `Ask ${primaryApplicant} to finish or clear stale job links/drafts.`,
      });
    }

    // Declines & pendings analysis
    const rejectedCount = clientApps.filter((a) => a.status === 'Rejected').length;
    const pendingAppsCount = clientApps.filter((a) =>
      ['Submitted', 'Waiting'].includes(a.status)
    ).length;
    const interviewCount = clientApps.filter((a) =>
      ['Interview Scheduled', 'Offer Received'].includes(a.status)
    ).length;
    const declineRate =
      clientApps.length > 0 ? Math.round((rejectedCount / clientApps.length) * 100) : 0;

    if (rejectedCount >= 3 || (clientApps.length >= 3 && declineRate >= 40)) {
      pushAlert({
        id: `high-declines-${client.id}`,
        code: 'HIGH_DECLINES',
        category: 'quality',
        severity: declineRate >= 60 || rejectedCount >= 5 ? 'critical' : 'warning',
        title: `High decline rate (${declineRate}% · ${rejectedCount}/${clientApps.length} rejected)`,
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `${rejectedCount} declines out of ${clientApps.length} total applications (${interviewCount} interviews).`,
        recommendedAction: 'Audit tailored resumes with Prompt Dept & review role targeting.',
      });
    }

    const pendingLinksCount = clientLinks.filter((l) =>
      ['new', 'in_review', 'pending', 'in_progress'].includes(String(l.status || '').toLowerCase())
    ).length;

    if ((pendingAppsCount >= 5 && interviewCount === 0) || pendingLinksCount >= 5) {
      pushAlert({
        id: `high-pendings-${client.id}`,
        code: 'HIGH_PENDINGS',
        category: 'quality',
        severity: pendingAppsCount >= 10 || pendingLinksCount >= 8 ? 'critical' : 'warning',
        title: `High pending backlog (${pendingAppsCount} awaiting response, ${pendingLinksCount} unworked links)`,
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `${pendingAppsCount} submitted/waiting apps with ${interviewCount} interviews; ${pendingLinksCount} pending job links.`,
        recommendedAction: 'Review job fit alignment and clear queued job links.',
      });
    }

    // Missing submission snapshots per client
    const withSnapshotCount = clientApps.filter(
      (a) => Boolean(a.proof_snapshot_path || a.drive_snapshot_url)
    ).length;
    const missingSnapshotCount = clientApps.length - withSnapshotCount;
    const snapshotCoveragePercent =
      clientApps.length > 0 ? Math.round((withSnapshotCount / clientApps.length) * 100) : 100;

    if (missingSnapshotCount > 0) {
      pushAlert({
        id: `missing-snap-${client.id}`,
        code: 'MISSING_SNAPSHOTS',
        category: 'anti_exploit',
        severity: missingSnapshotCount >= 3 || snapshotCoveragePercent < 50 ? 'critical' : 'warning',
        title: `${missingSnapshotCount} application${missingSnapshotCount === 1 ? '' : 's'} missing confirmation snapshot`,
        clientId: client.id,
        clientName,
        applicantName: primaryApplicant,
        evidence: `Snapshot proof uploaded for ${withSnapshotCount}/${clientApps.length} applications (${snapshotCoveragePercent}%).`,
        recommendedAction: `Require ${primaryApplicant} to upload confirmation screenshots as proof of actual submission.`,
      });
    }

    clientTimeline.push({
      clientId: client.id,
      clientName,
      clientEmail,
      plan: client.plan || 'Standard',
      status: client.status || 'active',
      assignedApplicants: assigned.map((a) => a.name),
      applicationsCompleted: completed,
      applicationLimit: limit,
      quotaPercent,
      daysUntilRenewal: daysLeft,
      renewalStatus,
      lastAppliedAt,
      hoursSinceLastApp: hoursSinceLastApp !== null ? Math.round(hoursSinceLastApp) : null,
      velocityStatus,
      totalApps: clientApps.length,
      rejectedCount,
      declineRate,
      pendingCount: pendingAppsCount,
      pendingLinksCount,
      interviewCount,
      withSnapshotCount,
      missingSnapshotCount,
      snapshotCoveragePercent,
    });
  }

  // ── 2. CROSS-APPLICATION ANTI-EXPLOIT & INTEGRITY CHECKS ──

  // 2a. Identical / Copy-Pasted Resumes across multiple applications
  const resumeGroups = new Map();
  for (const app of applications) {
    const hash = app.resume_content_hash || hashNormalizedResume(app.tailored_resume_text);
    if (!hash) continue;
    const list = resumeGroups.get(hash) || [];
    list.push(app);
    resumeGroups.set(hash, list);
  }
  for (const [hash, group] of resumeGroups.entries()) {
    if (group.length < 2) continue;
    const sample = group[0];
    const client = clientMap.get(sample.client_id);
    if (client?.allow_static_resume === true) continue;
    const companies = [...new Set(group.map((a) => a.company).filter(Boolean))].slice(0, 4);
    pushAlert({
      id: `dup-resume-${hash.slice(0, 10)}`,
      code: 'DUPLICATE_RESUMES',
      category: 'anti_exploit',
      severity: 'critical',
      title: `Exact same resume submitted ${group.length} times without tailoring`,
      clientId: sample.client_id,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `Identical resume content hash (${hash.slice(0, 8)}) reused across: ${companies.join(', ')}.`,
      recommendedAction: 'Audit applicant submissions — resumes must be tailored to each Job Description unless allowed on the client profile.',
    });
  }

  // 2b. Duplicate / Reused Confirmation Snapshots (hash OR filename reuse across different companies)
  const snapHashGroups = new Map();
  const snapNameGroups = new Map();
  for (const app of applications) {
    if (app.proof_snapshot_hash) {
      const list = snapHashGroups.get(app.proof_snapshot_hash) || [];
      list.push(app);
      snapHashGroups.set(app.proof_snapshot_hash, list);
    } else if (app.proof_snapshot_name) {
      const cleanName = String(app.proof_snapshot_name).trim().toLowerCase();
      if (cleanName && !/^screenshot|^image|^paste|^proof_/.test(cleanName)) {
        const key = `${app.client_id}:${cleanName}`;
        const list = snapNameGroups.get(key) || [];
        list.push(app);
        snapNameGroups.set(key, list);
      }
    }
  }
  for (const [hash, group] of snapHashGroups.entries()) {
    if (group.length < 2) continue;
    const sample = group[0];
    const client = clientMap.get(sample.client_id);
    const companies = [...new Set(group.map((a) => a.company).filter(Boolean))].slice(0, 4);
    pushAlert({
      id: `dup-snap-${hash.slice(0, 10)}`,
      code: 'DUPLICATE_SNAPSHOTS',
      category: 'anti_exploit',
      severity: 'critical',
      title: `Identical proof snapshot reused across ${group.length} applications`,
      clientId: sample.client_id,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `Exact same image file (SHA-256 ${hash.slice(0, 8)}) uploaded for: ${companies.join(', ')}.`,
      recommendedAction: 'Escalate immediately to Chief Auditor — likely fabricated submission proof.',
    });
  }
  for (const [key, group] of snapNameGroups.entries()) {
    if (group.length < 2) continue;
    const sample = group[0];
    const client = clientMap.get(sample.client_id);
    const companies = [...new Set(group.map((a) => a.company).filter(Boolean))];
    if (companies.length < 2) continue;
    pushAlert({
      id: `dup-snap-name-${key}`,
      code: 'DUPLICATE_SNAPSHOTS',
      category: 'anti_exploit',
      severity: 'warning',
      title: `Same snapshot filename reused across ${group.length} companies`,
      clientId: sample.client_id,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `File "${sample.proof_snapshot_name}" reused for: ${companies.slice(0, 4).join(', ')}.`,
      recommendedAction: 'Inspect confirmation snapshots to verify each application was genuinely submitted.',
    });
  }

  // 2c. Duplicate Job URLs or duplicate (client, company, position) count padding
  const urlGroups = new Map();
  const roleGroups = new Map();
  for (const app of applications) {
    const normUrl = normalizeUrl(app.job_url);
    if (normUrl) {
      const key = `${app.client_id}:${normUrl}`;
      const list = urlGroups.get(key) || [];
      list.push(app);
      urlGroups.set(key, list);
    }
    const roleKey = `${app.client_id}:${String(app.company || '').trim().toLowerCase()}:${String(
      app.position || ''
    )
      .trim()
      .toLowerCase()}`;
    if (app.company && app.position) {
      const list = roleGroups.get(roleKey) || [];
      list.push(app);
      roleGroups.set(roleKey, list);
    }
  }
  const flaggedDupAppIds = new Set();
  for (const [key, group] of urlGroups.entries()) {
    if (group.length < 2) continue;
    group.forEach((a) => flaggedDupAppIds.add(a.id));
    const sample = group[0];
    const client = clientMap.get(sample.client_id);
    pushAlert({
      id: `dup-url-${key.slice(0, 32)}`,
      code: 'DUPLICATE_JOB_URLS',
      category: 'anti_exploit',
      severity: 'critical',
      title: `Duplicate job link submitted ${group.length} times (${sample.company})`,
      clientId: sample.client_id,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `Same job URL logged ${group.length}x for ${sample.company} — ${sample.position}.`,
      recommendedAction: 'Remove duplicate application entries and audit daily target padding.',
    });
  }
  for (const [key, group] of roleGroups.entries()) {
    if (group.length < 2 || group.every((a) => flaggedDupAppIds.has(a.id))) continue;
    const sample = group[0];
    const client = clientMap.get(sample.client_id);
    pushAlert({
      id: `dup-role-${key.slice(0, 32)}`,
      code: 'DUPLICATE_JOB_URLS',
      category: 'anti_exploit',
      severity: 'warning',
      title: `Same company & role applied ${group.length} times (${sample.company})`,
      clientId: sample.client_id,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `${sample.company} — ${sample.position} recorded ${group.length} times for the same Client.`,
      recommendedAction: 'Confirm these are genuinely distinct requisitions and not duplicate padding.',
    });
  }

  // 2d. Rapid-Fire / Bot-Like Submission Bursts (3+ apps by same applicant in <= 5 minutes)
  const appsByCreator = new Map();
  for (const app of applications) {
    if (!app.created_by) continue;
    const list = appsByCreator.get(app.created_by) || [];
    list.push(app);
    appsByCreator.set(app.created_by, list);
  }
  for (const [creatorId, creatorApps] of appsByCreator.entries()) {
    if (creatorApps.length < 3) continue;
    const sorted = creatorApps
      .slice()
      .sort(
        (a, b) =>
          new Date(a.applied_at || a.created_at || 0).getTime() -
          new Date(b.applied_at || b.created_at || 0).getTime()
      );

    let maxBurst5m = 1;
    let burstSample = null;
    for (let i = 0; i < sorted.length; i += 1) {
      const startMs = new Date(sorted[i].applied_at || sorted[i].created_at || 0).getTime();
      let j = i;
      while (
        j < sorted.length &&
        new Date(sorted[j].applied_at || sorted[j].created_at || 0).getTime() - startMs <=
          5 * 60 * 1000
      ) {
        j += 1;
      }
      const count = j - i;
      if (count > maxBurst5m) {
        maxBurst5m = count;
        burstSample = sorted.slice(i, j);
      }
    }

    if (maxBurst5m >= 3 && burstSample) {
      const first = burstSample[0];
      const client = clientMap.get(first.client_id);
      const companies = [...new Set(burstSample.map((a) => a.company).filter(Boolean))].slice(0, 4);
      pushAlert({
        id: `rapid-burst-${creatorId}`,
        code: 'RAPID_SUBMISSIONS',
        category: 'anti_exploit',
        severity: 'critical',
        title: `Rapid-fire burst: ${maxBurst5m} applications logged within 5 minutes`,
        clientId: first.client_id,
        clientName: getClientName(client),
        applicantName: getApplicantName(null, creatorId),
        evidence: `${getApplicantName(null, creatorId)} logged ${maxBurst5m} submissions in <=5 min (${companies.join(', ')}).`,
        recommendedAction: 'Audit submission timestamps and proof snapshots — possible target gaming or fake clicks.',
      });
    }
  }

  // 2e. Low-Effort / Empty Submissions (missing/invalid URL or tiny JD / tiny resume)
  const lowEffortByClient = new Map();
  for (const app of applications) {
    const urlValid = /^https?:\/\/.+\..+/i.test(String(app.job_url || '').trim());
    const jdText = Array.isArray(app.job_details)
      ? app.job_details.join(' ').trim()
      : String(app.job_details || '').trim();
    const resumeLen = String(app.tailored_resume_text || '').trim().length;
    const issues = [];
    if (!urlValid) issues.push('missing/invalid Job URL');
    if (jdText.length < 80) issues.push('missing/short Job Description');
    if (resumeLen > 0 && resumeLen < 400) issues.push('abnormally short tailored resume');
    if (issues.length > 0) {
      const list = lowEffortByClient.get(app.client_id) || [];
      list.push({ app, issues });
      lowEffortByClient.set(app.client_id, list);
    }
  }
  for (const [clientId, items] of lowEffortByClient.entries()) {
    const sample = items[0].app;
    const client = clientMap.get(clientId);
    const reasons = [...new Set(items.flatMap((i) => i.issues))].join(', ');
    pushAlert({
      id: `low-effort-${clientId}`,
      code: 'LOW_EFFORT_SUBMISSION',
      category: 'anti_exploit',
      severity: items.length >= 3 ? 'critical' : 'warning',
      title: `${items.length} incomplete / low-effort application record${items.length === 1 ? '' : 's'}`,
      clientId,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, sample.created_by),
      evidence: `Flagged issues: ${reasons} (e.g. ${sample.company}).`,
      recommendedAction: 'Verify real job posting link and full JD were used before counting toward daily quota.',
    });
  }

  // ── 2f. ATS < 90 Benchmark & 3-Lens Resume Quality (Pre-computed or Zero-Cost Deterministic) ──
  const scoresByAppId = new Map();
  for (const app of applications) {
    let ats = Number.isFinite(Number(app.ats_score)) && app.ats_score !== null ? Number(app.ats_score) : null;
    let rec =
      Number.isFinite(Number(app.recruiter_score)) && app.recruiter_score !== null
        ? Number(app.recruiter_score)
        : null;
    let hm =
      Number.isFinite(Number(app.hiring_manager_score)) && app.hiring_manager_score !== null
        ? Number(app.hiring_manager_score)
        : null;

    if (ats === null && String(app.tailored_resume_text || '').trim()) {
      const jdText = Array.isArray(app.job_details)
        ? app.job_details.join('\n')
        : String(app.job_details || '');
      const computed = computeThreeLensScores({
        resumeText: app.tailored_resume_text,
        jobDescription: jdText,
        company: app.company || '',
        position: app.position || '',
      });
      ats = computed.atsScore;
      rec = computed.recruiterScore;
      hm = computed.hiringManagerScore;
    }

    if (ats !== null) {
      scoresByAppId.set(app.id, {
        atsScore: ats,
        recruiterScore: rec ?? 0,
        hiringManagerScore: hm ?? 0,
        meetsAtsThreshold: ats >= ATS_BENCHMARK_THRESHOLD,
      });
    }
  }

  // Group below-90 ATS applications per client so Watchtower stays clean even across thousands of apps!
  const belowAtsByClient = new Map();
  for (const app of applications) {
    const sc = scoresByAppId.get(app.id);
    if (!sc || sc.meetsAtsThreshold) continue;
    const list = belowAtsByClient.get(app.client_id) || [];
    list.push({ app, sc });
    belowAtsByClient.set(app.client_id, list);
  }

  for (const [clientId, items] of belowAtsByClient.entries()) {
    const client = clientMap.get(clientId);
    const worst = items.slice().sort((a, b) => a.sc.atsScore - b.sc.atsScore)[0];
    const avgAts = Math.round(
      items.reduce((sum, i) => sum + i.sc.atsScore, 0) / items.length
    );
    const avgRec = Math.round(
      items.reduce((sum, i) => sum + i.sc.recruiterScore, 0) / items.length
    );
    const avgHm = Math.round(
      items.reduce((sum, i) => sum + i.sc.hiringManagerScore, 0) / items.length
    );
    const sampleCompanies = [...new Set(items.map((i) => i.app.company).filter(Boolean))].slice(0, 3);

    pushAlert({
      id: `below-ats-90-${clientId}`,
      code: 'BELOW_ATS_THRESHOLD',
      category: 'ats_benchmark',
      severity: worst.sc.atsScore < 75 || items.length >= 3 ? 'critical' : 'warning',
      title: `${items.length} application${items.length === 1 ? '' : 's'} below ${ATS_BENCHMARK_THRESHOLD}% ATS benchmark (avg ATS ${avgAts}%)`,
      clientId,
      clientName: getClientName(client),
      applicantName: getApplicantName(null, worst.app.created_by),
      evidence: `3-Lens avg: ATS ${avgAts}% · Recruiter ${avgRec}% · Hiring Manager ${avgHm}%. Lowest: ${worst.app.company} (${worst.sc.atsScore}% ATS). Affected: ${sampleCompanies.join(', ')}.`,
      recommendedAction: `Re-tailor resumes to hit ≥${ATS_BENCHMARK_THRESHOLD}% JD keyword match and inspect missing skills in Workshop.`,
    });
  }

  // ── 3. PER-APPLICANT RISK & HIGH-DECLINE SCORECARD ──
  const applicantClientsMap = new Map();
  for (const row of assignments) {
    const list = applicantClientsMap.get(row.applicant_id) || [];
    list.push(row.client_id);
    applicantClientsMap.set(row.applicant_id, list);
  }

  const timelineByClientId = new Map(clientTimeline.map((c) => [c.clientId, c]));
  const applicantRiskSummary = [];

  for (const [applicantId, appRow] of applicantsById.entries()) {
    const userId = appRow?.user_id || null;
    const applicantName = getApplicantName(applicantId, userId);
    const assignedClientIds = applicantClientsMap.get(applicantId) || [];
    const applicantApps = applications.filter(
      (a) => (userId && a.created_by === userId) || assignedClientIds.includes(a.client_id)
    );

    const totalApps = applicantApps.length;
    const rejectedCount = applicantApps.filter((a) => a.status === 'Rejected').length;
    const pendingCount = applicantApps.filter((a) =>
      ['Submitted', 'Waiting'].includes(a.status)
    ).length;
    const interviewCount = applicantApps.filter((a) =>
      ['Interview Scheduled', 'Offer Received'].includes(a.status)
    ).length;
    const declineRate = totalApps > 0 ? Math.round((rejectedCount / totalApps) * 100) : 0;
    const interviewRate = totalApps > 0 ? Math.round((interviewCount / totalApps) * 100) : 0;

    const withSnapshotCount = applicantApps.filter((a) =>
      Boolean(a.proof_snapshot_path || a.drive_snapshot_url)
    ).length;
    const missingSnapshotCount = totalApps - withSnapshotCount;
    const snapshotCoveragePercent =
      totalApps > 0 ? Math.round((withSnapshotCount / totalApps) * 100) : 100;

    const stalledClientCount = assignedClientIds.filter((cid) =>
      ['stalled_24h', 'stalled_48h'].includes(timelineByClientId.get(cid)?.velocityStatus)
    ).length;

    const applicantAlerts = alerts.filter(
      (al) => al.applicantName === applicantName || assignedClientIds.includes(al.clientId)
    );
    const exploitFlagCount = applicantAlerts.filter((al) => al.category === 'anti_exploit').length;

    const applicantScores = applicantApps
      .map((a) => scoresByAppId.get(a.id))
      .filter(Boolean);
    const avgAtsScore =
      applicantScores.length > 0
        ? Math.round(
            applicantScores.reduce((sum, s) => sum + s.atsScore, 0) / applicantScores.length
          )
        : null;
    const avgRecruiterScore =
      applicantScores.length > 0
        ? Math.round(
            applicantScores.reduce((sum, s) => sum + s.recruiterScore, 0) / applicantScores.length
          )
        : null;
    const avgHiringManagerScore =
      applicantScores.length > 0
        ? Math.round(
            applicantScores.reduce((sum, s) => sum + s.hiringManagerScore, 0) /
              applicantScores.length
          )
        : null;
    const belowAtsCount = applicantScores.filter((s) => !s.meetsAtsThreshold).length;

    const riskReasons = [];
    if (belowAtsCount > 0) {
      riskReasons.push(`${belowAtsCount} app${belowAtsCount === 1 ? '' : 's'} below 90 ATS (avg ${avgAtsScore}%)`);
    }
    if (rejectedCount >= 4 || (totalApps >= 3 && declineRate >= 40)) {
      riskReasons.push(`High decline rate (${declineRate}% · ${rejectedCount}/${totalApps})`);
      pushAlert({
        id: `applicant-high-declines-${applicantId}`,
        code: 'APPLICANT_HIGH_DECLINES',
        category: 'quality',
        severity: declineRate >= 55 || rejectedCount >= 6 ? 'critical' : 'warning',
        title: `Applicant ${applicantName} has high declines (${declineRate}% · ${rejectedCount}/${totalApps})`,
        clientId: assignedClientIds[0] || null,
        clientName: `${assignedClientIds.length} assigned client${assignedClientIds.length === 1 ? '' : 's'}`,
        applicantName,
        evidence: `${rejectedCount} rejected, ${pendingCount} pending, ${interviewCount} interviews across ${totalApps} applications.`,
        recommendedAction: 'Audit this Applicant’s tailored resumes, prompt adherence, and job selection quality.',
      });
    }
    if (missingSnapshotCount > 0) {
      riskReasons.push(`${missingSnapshotCount} missing snapshot${missingSnapshotCount === 1 ? '' : 's'}`);
    }
    if (stalledClientCount > 0) {
      riskReasons.push(`${stalledClientCount} stalled client${stalledClientCount === 1 ? '' : 's'} (24–48h+)`);
    }
    if (exploitFlagCount > 0) {
      riskReasons.push(`${exploitFlagCount} integrity flag${exploitFlagCount === 1 ? '' : 's'}`);
    }

    const riskLevel =
      exploitFlagCount > 0 || declineRate >= 55 || stalledClientCount > 0
        ? 'critical'
        : riskReasons.length > 0
          ? 'warning'
          : 'healthy';

    applicantRiskSummary.push({
      applicantId,
      applicantUserId: userId,
      applicantName,
      assignedClientCount: assignedClientIds.length,
      stalledClientCount,
      totalApps,
      rejectedCount,
      declineRate,
      pendingCount,
      interviewCount,
      interviewRate,
      withSnapshotCount,
      missingSnapshotCount,
      snapshotCoveragePercent,
      avgAtsScore,
      avgRecruiterScore,
      avgHiringManagerScore,
      belowAtsCount,
      exploitFlagCount,
      riskLevel,
      riskReasons,
    });
  }

  applicantRiskSummary.sort((a, b) => {
    const sevDiff = severityRank(b.riskLevel) - severityRank(a.riskLevel);
    if (sevDiff !== 0) return sevDiff;
    return b.declineRate - a.declineRate || b.missingSnapshotCount - a.missingSnapshotCount;
  });

  // Enrich clientTimeline with alert, exploit & 3-lens ATS averages, sorted by highest risk first
  const enrichedTimeline = clientTimeline
    .map((entry) => {
      const cApps = appsByClient.get(entry.clientId) || [];
      const cScores = cApps.map((a) => scoresByAppId.get(a.id)).filter(Boolean);
      const avgAtsScore =
        cScores.length > 0
          ? Math.round(cScores.reduce((s, x) => s + x.atsScore, 0) / cScores.length)
          : null;
      const avgRecruiterScore =
        cScores.length > 0
          ? Math.round(cScores.reduce((s, x) => s + x.recruiterScore, 0) / cScores.length)
          : null;
      const avgHiringManagerScore =
        cScores.length > 0
          ? Math.round(cScores.reduce((s, x) => s + x.hiringManagerScore, 0) / cScores.length)
          : null;
      const belowAtsCount = cScores.filter((x) => !x.meetsAtsThreshold).length;

      return {
        ...entry,
        avgAtsScore,
        avgRecruiterScore,
        avgHiringManagerScore,
        belowAtsCount,
        alertCount: clientAlertCounts.get(entry.clientId) || 0,
        exploitFlagCount: clientExploitCounts.get(entry.clientId) || 0,
        highestSeverity: clientMaxSeverity.get(entry.clientId) || 'healthy',
      };
    })
    .sort((a, b) => {
      const sevDiff = severityRank(b.highestSeverity) - severityRank(a.highestSeverity);
      if (sevDiff !== 0) return sevDiff;
      return (b.hoursSinceLastApp || 0) - (a.hoursSinceLastApp || 0);
    });

  // Sort alerts: Critical first, then Anti-Exploit, then Warning
  alerts.sort((a, b) => {
    const sevDiff = severityRank(b.severity) - severityRank(a.severity);
    if (sevDiff !== 0) return sevDiff;
    if (a.category === 'anti_exploit' && b.category !== 'anti_exploit') return -1;
    if (b.category === 'anti_exploit' && a.category !== 'anti_exploit') return 1;
    return 0;
  });

  const allScored = [...scoresByAppId.values()];
  const belowAtsAppsTotal = allScored.filter((s) => !s.meetsAtsThreshold).length;
  const platformAvgAts =
    allScored.length > 0
      ? Math.round(allScored.reduce((s, x) => s + x.atsScore, 0) / allScored.length)
      : null;
  const platformAvgRecruiter =
    allScored.length > 0
      ? Math.round(allScored.reduce((s, x) => s + x.recruiterScore, 0) / allScored.length)
      : null;
  const platformAvgHiringManager =
    allScored.length > 0
      ? Math.round(allScored.reduce((s, x) => s + x.hiringManagerScore, 0) / allScored.length)
      : null;

  const summary = {
    totalAlerts: alerts.length,
    criticalAlerts: alerts.filter((a) => a.severity === 'critical').length,
    stalledClients: enrichedTimeline.filter((c) =>
      ['stalled_24h', 'stalled_48h'].includes(c.velocityStatus)
    ).length,
    renewalsNeeded: enrichedTimeline.filter((c) => c.renewalStatus !== 'healthy').length,
    highRiskQuality: alerts.filter((a) => a.category === 'quality').length,
    antiExploitFlags: alerts.filter((a) => a.category === 'anti_exploit').length,
    missingSnapshotsTotal: enrichedTimeline.reduce((sum, c) => sum + c.missingSnapshotCount, 0),
    highRiskApplicants: applicantRiskSummary.filter((a) => a.riskLevel !== 'healthy').length,
    belowAtsThresholdApps: belowAtsAppsTotal,
    totalScannedApps: applications.length,
    atsThreshold: ATS_BENCHMARK_THRESHOLD,
    platformAvgAts,
    platformAvgRecruiter,
    platformAvgHiringManager,
  };

  return {
    summary,
    alerts,
    clientTimeline: enrichedTimeline,
    applicantRiskSummary,
  };
}
