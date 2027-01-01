import {
  ATS_BENCHMARK_THRESHOLD,
  computeThreeLensScores,
} from '../ai/threeLensResumeScorer.js';

function toNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function avg(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!valid.length) return null;
  return Math.round(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

function formatWeekLabel(date) {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getWeekStart(dateInput) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = copy.getUTCDay();
  const diff = (day + 6) % 7; // Monday start
  copy.setUTCDate(copy.getUTCDate() - diff);
  return copy;
}

function isDeclinedStatus(status) {
  const s = String(status || '').toLowerCase();
  return s === 'declined' || s === 'rejected';
}

export function buildAuditAnalytics({
  audits = [],
  applications = [],
  complaints = [],
  escalations = [],
  ratings = [],
  clients = [],
  applicants = [],
  profiles = [],
  assignments = [],
  now = Date.now(),
} = {}) {
  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const clientByUserId = new Map(clients.filter((c) => c.user_id).map((c) => [c.user_id, c]));
  const applicantById = new Map(applicants.map((a) => [a.id, a]));
  const applicantByUserId = new Map(
    applicants.filter((a) => a.user_id).map((a) => [a.user_id, a])
  );

  // Map client_id -> primary assigned applicant_id
  const primaryApplicantByClientId = new Map();
  assignments.forEach((row) => {
    if (row.client_id && row.applicant_id && row.status !== 'inactive') {
      if (!primaryApplicantByClientId.has(row.client_id)) {
        primaryApplicantByClientId.set(row.client_id, row.applicant_id);
      }
    }
  });

  const resolveClientName = ({ clientId, clientUserId }) => {
    const clientRow = (clientId && clientById.get(clientId)) || (clientUserId && clientByUserId.get(clientUserId));
    const userId = clientRow?.user_id || clientUserId;
    const prof = userId ? profileMap.get(userId) : null;
    return {
      clientId: clientRow?.id || clientId || userId || null,
      clientUserId: userId || null,
      name: prof?.full_name || prof?.email?.split('@')[0] || 'Client',
      email: prof?.email || '',
    };
  };

  const resolveApplicantName = ({ applicantId, applicantUserId }) => {
    const appRow =
      (applicantId && applicantById.get(applicantId)) ||
      (applicantUserId && applicantByUserId.get(applicantUserId));
    const userId = appRow?.user_id || applicantUserId;
    const prof = userId ? profileMap.get(userId) : null;
    return {
      applicantId: appRow?.id || applicantId || userId || null,
      applicantUserId: userId || null,
      name: prof?.full_name || appRow?.work_email?.split('@')[0] || prof?.email?.split('@')[0] || 'Applicant',
      email: prof?.email || appRow?.work_email || '',
    };
  };

  // Enrich applications with 3-lens scores & duplicate resume tracking (no heavy text blobs required)
  const resumeHashUsageByApplicant = new Map();
  const appById = new Map();
  const enrichedApps = applications.map((app) => {
    const applicantUserId = app.created_by || app.applicant_user_id || null;
    const clientRow =
      (app.client_id && clientById.get(app.client_id)) ||
      (app.client_user_id && clientByUserId.get(app.client_user_id)) ||
      null;
    const clientId = clientRow?.id || app.client_id || null;
    const clientUserId = clientRow?.user_id || app.client_user_id || null;

    let atsScore = toNum(app.ats_score);
    let recruiterScore = toNum(app.recruiter_score);
    let hiringManagerScore = toNum(app.hiring_manager_score);

    if (
      atsScore === null &&
      (app.tailored_resume_text || app.job_description)
    ) {
      const computed = computeThreeLensScores({
        resumeText: app.tailored_resume_text || '',
        jobDescription: app.job_description || '',
        position: app.position || '',
        company: app.company || '',
      });
      atsScore = computed.atsScore;
      recruiterScore = computed.recruiterScore;
      hiringManagerScore = computed.hiringManagerScore;
    }

    const allowStatic = Boolean(clientRow?.allow_static_resume);
    const hash = app.resume_content_hash || '';
    if (hash && !allowStatic && applicantUserId) {
      const key = `${applicantUserId}:${hash}`;
      resumeHashUsageByApplicant.set(key, (resumeHashUsageByApplicant.get(key) || 0) + 1);
    }

    const item = {
      ...app,
      applicant_user_id: applicantUserId,
      client_id: clientId,
      client_user_id: clientUserId,
      created_at: app.applied_at || app.created_at,
      atsScore,
      recruiterScore,
      hiringManagerScore,
      allowStatic,
      hasSnapshot: Boolean(app.proof_snapshot_path),
      isDeclined: isDeclinedStatus(app.status),
    };
    appById.set(app.id, item);
    return item;
  });

  // 1. Audit Summary
  const passed = audits.filter((a) => a.status === 'passed').length;
  const pending = audits.filter((a) => ['pending', 'in_review'].includes(a.status)).length;
  const revisionRequested = audits.filter((a) => a.status === 'revision_requested').length;
  const escalatedAudits = audits.filter((a) => a.status === 'escalated').length;
  const decided = passed + revisionRequested + escalatedAudits;
  const passRate = decided > 0 ? Math.round((passed / decided) * 100) : 0;

  const openComplaints = complaints.filter((c) => c.status !== 'resolved').length;
  const resolvedComplaints = complaints.filter((c) => c.status === 'resolved').length;
  const complaintResolutionRate =
    complaints.length > 0 ? Math.round((resolvedComplaints / complaints.length) * 100) : 100;

  const avgAts = avg(enrichedApps.map((a) => a.atsScore));
  const avgRecruiter = avg(enrichedApps.map((a) => a.recruiterScore));
  const avgHiringManager = avg(enrichedApps.map((a) => a.hiringManagerScore));
  const belowAts90Total = enrichedApps.filter(
    (a) => typeof a.atsScore === 'number' && a.atsScore < ATS_BENCHMARK_THRESHOLD
  ).length;
  const missingSnapshotTotal = enrichedApps.filter((a) => !a.hasSnapshot).length;
  const snapshotComplianceRate =
    enrichedApps.length > 0
      ? Math.round(((enrichedApps.length - missingSnapshotTotal) / enrichedApps.length) * 100)
      : 100;
  const declinedTotal = enrichedApps.filter((a) => a.isDeclined).length;

  // 2. Per-Applicant Issues & Quality Aggregation
  const applicantBuckets = new Map();
  const ensureApplicantBucket = ({ applicantId, applicantUserId }) => {
    const resolved = resolveApplicantName({ applicantId, applicantUserId });
    const key = resolved.applicantUserId || resolved.applicantId;
    if (!key) return null;
    if (!applicantBuckets.has(key)) {
      applicantBuckets.set(key, {
        key,
        applicantId: resolved.applicantId,
        applicantUserId: resolved.applicantUserId,
        name: resolved.name,
        email: resolved.email,
        totalApps: 0,
        totalAudits: 0,
        passed: 0,
        revisions: 0,
        escalations: 0,
        staffEscalations: 0,
        complaintsCount: 0,
        openComplaintsCount: 0,
        belowAts90Count: 0,
        missingSnapshotCount: 0,
        duplicateResumeCount: 0,
        declinedCount: 0,
        atsScores: [],
        recruiterScores: [],
        hmScores: [],
        ratings: [],
        lowRatingsCount: 0,
        clientsComplaining: new Set(),
        recentIssues: [],
      });
    }
    return applicantBuckets.get(key);
  };

  // Seed all active applicants so even those with zero audits appear cleanly
  applicants.forEach((a) => ensureApplicantBucket({ applicantId: a.id, applicantUserId: a.user_id }));

  let duplicateResumeTotal = 0;
  enrichedApps.forEach((app) => {
    const bucket = ensureApplicantBucket({ applicantUserId: app.applicant_user_id });
    if (!bucket) return;
    bucket.totalApps += 1;
    if (typeof app.atsScore === 'number') {
      bucket.atsScores.push(app.atsScore);
      if (app.atsScore < ATS_BENCHMARK_THRESHOLD) bucket.belowAts90Count += 1;
    }
    if (typeof app.recruiterScore === 'number') bucket.recruiterScores.push(app.recruiterScore);
    if (typeof app.hiringManagerScore === 'number') bucket.hmScores.push(app.hiringManagerScore);
    if (!app.hasSnapshot) bucket.missingSnapshotCount += 1;
    if (app.isDeclined) bucket.declinedCount += 1;
    if (app.resume_content_hash && !app.allowStatic && app.applicant_user_id) {
      const count = resumeHashUsageByApplicant.get(`${app.applicant_user_id}:${app.resume_content_hash}`) || 0;
      if (count > 1) {
        bucket.duplicateResumeCount += 1;
        duplicateResumeTotal += 1;
      }
    }
  });

  audits.forEach((a) => {
    const uid = a.applications?.created_by || a.applications?.applicant_user_id;
    const bucket = ensureApplicantBucket({ applicantUserId: uid });
    if (!bucket) return;
    bucket.totalAudits += 1;
    if (a.status === 'passed') bucket.passed += 1;
    if (a.status === 'revision_requested') {
      bucket.revisions += 1;
      bucket.recentIssues.push(`Revision: ${a.applications?.company || 'Application'}`);
    }
    if (a.status === 'escalated') {
      bucket.escalations += 1;
      bucket.recentIssues.push(`Escalated audit: ${a.applications?.company || 'Application'}`);
    }
  });

  complaints.forEach((c) => {
    const linkedApp = c.application_id ? appById.get(c.application_id) : null;
    const fallbackApplicantId =
      c.applicant_id ||
      (c.client_id ? primaryApplicantByClientId.get(c.client_id) : null);
    const bucket = ensureApplicantBucket({
      applicantId: fallbackApplicantId,
      applicantUserId: linkedApp?.applicant_user_id || null,
    });
    if (!bucket) return;
    bucket.complaintsCount += 1;
    if (c.status !== 'resolved') bucket.openComplaintsCount += 1;
    const clientInfo = resolveClientName({
      clientId: c.client_id,
      clientUserId: linkedApp?.client_user_id,
    });
    if (clientInfo.name) bucket.clientsComplaining.add(clientInfo.name);
    bucket.recentIssues.push(`Complaint (${c.severity}): ${c.subject}`);
  });

  escalations.forEach((e) => {
    const bucket = ensureApplicantBucket({ applicantId: e.applicant_id });
    if (!bucket) return;
    if (e.status !== 'resolved') {
      bucket.staffEscalations += 1;
      bucket.recentIssues.push(`Escalation: ${e.title}`);
    }
  });

  let lowRatingTotal = 0;
  ratings.forEach((r) => {
    const bucket = ensureApplicantBucket({ applicantId: r.applicant_id });
    if (!bucket) return;
    const val = Number(r.rating);
    if (Number.isFinite(val)) {
      bucket.ratings.push(val);
      if (val <= 3) {
        bucket.lowRatingsCount += 1;
        lowRatingTotal += 1;
        bucket.recentIssues.push(`Low client rating (${val}/5)${r.note ? `: ${r.note}` : ''}`);
      }
    }
  });

  const applicantIssues = Array.from(applicantBuckets.values())
    .map((b) => {
      const decidedAudits = b.passed + b.revisions + b.escalations;
      const applicantPassRate = decidedAudits ? Math.round((b.passed / decidedAudits) * 100) : null;
      const applicantAvgAts = avg(b.atsScores);
      const applicantAvgRecruiter = avg(b.recruiterScores);
      const applicantAvgHm = avg(b.hmScores);
      const avgRating =
        b.ratings.length > 0
          ? Number((b.ratings.reduce((s, v) => s + v, 0) / b.ratings.length).toFixed(1))
          : null;
      const declineRate =
        b.totalApps > 0 ? Math.round((b.declinedCount / b.totalApps) * 100) : 0;

      const issueTags = [];
      if (b.openComplaintsCount > 0) issueTags.push(`${b.openComplaintsCount} Open Complaint${b.openComplaintsCount === 1 ? '' : 's'}`);
      else if (b.complaintsCount > 0) issueTags.push(`${b.complaintsCount} Past Complaint${b.complaintsCount === 1 ? '' : 's'}`);
      if (b.belowAts90Count > 0) issueTags.push(`${b.belowAts90Count} ATS < ${ATS_BENCHMARK_THRESHOLD}`);
      if (b.missingSnapshotCount > 0) issueTags.push(`${b.missingSnapshotCount} Missing Snapshot${b.missingSnapshotCount === 1 ? '' : 's'}`);
      if (b.duplicateResumeCount > 0) issueTags.push(`${b.duplicateResumeCount} Duplicate Resume`);
      if (b.revisions > 0) issueTags.push(`${b.revisions} Audit Revision${b.revisions === 1 ? '' : 's'}`);
      if (b.escalations + b.staffEscalations > 0) issueTags.push(`${b.escalations + b.staffEscalations} Escalation${b.escalations + b.staffEscalations === 1 ? '' : 's'}`);
      if (b.declinedCount > 0 && declineRate >= 35) issueTags.push(`${declineRate}% Declined`);
      if (b.lowRatingsCount > 0) issueTags.push(`Low Rating (${avgRating}★)`);

      const totalIssueCount =
        b.openComplaintsCount +
        b.belowAts90Count +
        b.missingSnapshotCount +
        b.duplicateResumeCount +
        b.revisions +
        b.escalations +
        b.staffEscalations +
        b.lowRatingsCount;

      const riskScore =
        b.openComplaintsCount * 35 +
        (b.escalations + b.staffEscalations) * 30 +
        b.duplicateResumeCount * 25 +
        b.lowRatingsCount * 25 +
        b.revisions * 18 +
        b.belowAts90Count * 14 +
        b.missingSnapshotCount * 12 +
        (declineRate >= 35 ? 20 : 0);

      const riskLevel =
        riskScore >= 40 || b.openComplaintsCount > 0 || b.escalations > 0 || b.duplicateResumeCount > 0
          ? 'critical'
          : totalIssueCount > 0
          ? 'warning'
          : 'healthy';

      return {
        applicantId: b.applicantId,
        applicantUserId: b.applicantUserId || b.key,
        name: b.name,
        email: b.email,
        totalApps: b.totalApps,
        totalAudits: b.totalAudits,
        passed: b.passed,
        revisions: b.revisions,
        escalations: b.escalations + b.staffEscalations,
        decidedAudits,
        passRate: applicantPassRate,
        hasAudits: b.totalAudits > 0,
        avgAts: applicantAvgAts,
        avgRecruiter: applicantAvgRecruiter,
        avgHiringManager: applicantAvgHm,
        belowAts90Count: b.belowAts90Count,
        missingSnapshotCount: b.missingSnapshotCount,
        duplicateResumeCount: b.duplicateResumeCount,
        complaintsCount: b.complaintsCount,
        openComplaintsCount: b.openComplaintsCount,
        declinedCount: b.declinedCount,
        declineRate,
        avgClientRating: avgRating,
        lowRatingsCount: b.lowRatingsCount,
        clientsComplaining: Array.from(b.clientsComplaining),
        issueTags,
        totalIssueCount,
        riskScore,
        riskLevel,
        recentIssues: b.recentIssues.slice(0, 3),
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore || b.totalIssueCount - a.totalIssueCount || a.name.localeCompare(b.name));

  // 3. Per-Client Complaints & Satisfaction Risk Tracker
  const clientBuckets = new Map();
  const ensureClientBucket = ({ clientId, clientUserId }) => {
    const resolved = resolveClientName({ clientId, clientUserId });
    const key = resolved.clientId || resolved.clientUserId;
    if (!key) return null;
    if (!clientBuckets.has(key)) {
      const assignedApplicantId = resolved.clientId
        ? primaryApplicantByClientId.get(resolved.clientId)
        : null;
      const assignedApplicant = assignedApplicantId
        ? resolveApplicantName({ applicantId: assignedApplicantId })
        : null;

      clientBuckets.set(key, {
        clientId: resolved.clientId || key,
        clientUserId: resolved.clientUserId,
        name: resolved.name,
        email: resolved.email,
        assignedApplicantName: assignedApplicant?.name || 'Unassigned',
        totalComplaints: 0,
        openComplaints: 0,
        criticalComplaints: 0,
        latestComplaint: null,
        complaints: [],
        openEscalations: 0,
        totalApps: 0,
        belowAts90Count: 0,
        missingSnapshotCount: 0,
        declinedCount: 0,
        atsScores: [],
        ratings: [],
        latestRatingNote: '',
      });
    }
    return clientBuckets.get(key);
  };

  clients.forEach((c) => ensureClientBucket({ clientId: c.id, clientUserId: c.user_id }));

  complaints.forEach((c) => {
    const linkedApp = c.application_id ? appById.get(c.application_id) : null;
    const bucket = ensureClientBucket({
      clientId: c.client_id,
      clientUserId: linkedApp?.client_user_id,
    });
    if (!bucket) return;
    bucket.totalComplaints += 1;
    if (c.status !== 'resolved') bucket.openComplaints += 1;
    if (c.severity === 'critical' || c.severity === 'high') bucket.criticalComplaints += 1;

    const appInfo = resolveApplicantName({
      applicantId: c.applicant_id || (c.client_id ? primaryApplicantByClientId.get(c.client_id) : null),
      applicantUserId: linkedApp?.applicant_user_id,
    });
    if (bucket.assignedApplicantName === 'Unassigned' && appInfo.name !== 'Applicant') {
      bucket.assignedApplicantName = appInfo.name;
    }

    const complaintRecord = {
      id: c.id,
      subject: c.subject,
      severity: c.severity,
      status: c.status,
      applicantName: appInfo.name,
      createdAt: c.created_at,
    };
    bucket.complaints.push(complaintRecord);
    if (
      !bucket.latestComplaint ||
      new Date(c.created_at).getTime() > new Date(bucket.latestComplaint.createdAt).getTime()
    ) {
      bucket.latestComplaint = complaintRecord;
    }
  });

  escalations.forEach((e) => {
    if (!e.client_id || e.status === 'resolved') return;
    const bucket = ensureClientBucket({ clientId: e.client_id });
    if (bucket) bucket.openEscalations += 1;
  });

  ratings.forEach((r) => {
    const bucket = ensureClientBucket({ clientId: r.client_id });
    if (!bucket) return;
    const val = Number(r.rating);
    if (Number.isFinite(val)) bucket.ratings.push(val);
    if (r.note && !bucket.latestRatingNote) bucket.latestRatingNote = r.note;
  });

  enrichedApps.forEach((app) => {
    const bucket = ensureClientBucket({
      clientId: app.client_id,
      clientUserId: app.client_user_id,
    });
    if (!bucket) return;
    bucket.totalApps += 1;
    if (typeof app.atsScore === 'number') {
      bucket.atsScores.push(app.atsScore);
      if (app.atsScore < ATS_BENCHMARK_THRESHOLD) bucket.belowAts90Count += 1;
    }
    if (!app.hasSnapshot) bucket.missingSnapshotCount += 1;
    if (app.isDeclined) bucket.declinedCount += 1;
  });

  const clientComplaintsTracker = Array.from(clientBuckets.values())
    .map((b) => {
      const avgRating =
        b.ratings.length > 0
          ? Number((b.ratings.reduce((s, v) => s + v, 0) / b.ratings.length).toFixed(1))
          : null;
      const clientAvgAts = avg(b.atsScores);
      const hasFriction =
        b.totalComplaints > 0 ||
        b.openEscalations > 0 ||
        (avgRating !== null && avgRating <= 3) ||
        b.belowAts90Count > 0 ||
        b.declinedCount > 0;

      const riskScore =
        b.openComplaints * 40 +
        b.criticalComplaints * 25 +
        b.openEscalations * 25 +
        (avgRating !== null && avgRating <= 3 ? 30 : 0) +
        b.belowAts90Count * 10 +
        b.declinedCount * 8;

      const riskLevel =
        b.openComplaints > 0 || b.criticalComplaints > 0 || (avgRating !== null && avgRating <= 2.5)
          ? 'critical'
          : hasFriction
          ? 'warning'
          : 'healthy';

      return {
        clientId: b.clientId,
        name: b.name,
        email: b.email,
        assignedApplicantName: b.assignedApplicantName,
        totalComplaints: b.totalComplaints,
        openComplaints: b.openComplaints,
        criticalComplaints: b.criticalComplaints,
        latestComplaint: b.latestComplaint,
        openEscalations: b.openEscalations,
        totalApps: b.totalApps,
        avgAts: clientAvgAts,
        belowAts90Count: b.belowAts90Count,
        missingSnapshotCount: b.missingSnapshotCount,
        declinedCount: b.declinedCount,
        avgRating,
        latestRatingNote: b.latestRatingNote,
        hasFriction,
        riskScore,
        riskLevel,
      };
    })
    .sort(
      (a, b) =>
        b.openComplaints - a.openComplaints ||
        b.totalComplaints - a.totalComplaints ||
        b.riskScore - a.riskScore ||
        a.name.localeCompare(b.name)
    );

  // 4. Root-Cause Issue Categories
  const issueCategories = [
    { key: 'below_ats', label: `ATS Below ${ATS_BENCHMARK_THRESHOLD} Benchmark`, count: belowAts90Total, tone: 'red' },
    { key: 'missing_snapshot', label: 'Missing Confirmation Snapshot', count: missingSnapshotTotal, tone: 'orange' },
    { key: 'client_complaints', label: 'Client Complaints Logged', count: complaints.length, tone: 'red' },
    { key: 'audit_revisions', label: 'Audit Revisions Requested', count: revisionRequested, tone: 'orange' },
    { key: 'escalations', label: 'Escalated Cases (Audit + Chief)', count: escalatedAudits + escalations.filter((e) => e.status !== 'resolved').length, tone: 'red' },
    { key: 'duplicate_resume', label: 'Duplicate Resume Flags', count: duplicateResumeTotal, tone: 'purple' },
    { key: 'declined_apps', label: 'Declined Applications', count: declinedTotal, tone: 'blue' },
    { key: 'low_ratings', label: 'Low Client Ratings (≤ 3★)', count: lowRatingTotal, tone: 'orange' },
  ].sort((a, b) => b.count - a.count);

  // 5. Live 6-Week Trend (Applications, ATS Avg, Issue Flags)
  const currentWeekStart = getWeekStart(now);
  const weekBuckets = [];
  for (let i = 5; i >= 0; i -= 1) {
    const start = new Date(currentWeekStart.getTime() - i * 7 * 86400000);
    const key = start.toISOString().slice(0, 10);
    weekBuckets.push({
      key,
      label: formatWeekLabel(start),
      apps: 0,
      issues: 0,
      complaints: 0,
      atsScores: [],
      passedAudits: 0,
      decidedAudits: 0,
    });
  }
  const weekMap = new Map(weekBuckets.map((w) => [w.key, w]));

  enrichedApps.forEach((app) => {
    const ws = getWeekStart(app.created_at);
    const bucket = ws ? weekMap.get(ws.toISOString().slice(0, 10)) : null;
    if (!bucket) return;
    bucket.apps += 1;
    if (typeof app.atsScore === 'number') {
      bucket.atsScores.push(app.atsScore);
      if (app.atsScore < ATS_BENCHMARK_THRESHOLD) bucket.issues += 1;
    }
    if (!app.hasSnapshot) bucket.issues += 1;
  });

  complaints.forEach((c) => {
    const ws = getWeekStart(c.created_at);
    const bucket = ws ? weekMap.get(ws.toISOString().slice(0, 10)) : null;
    if (!bucket) return;
    bucket.complaints += 1;
    bucket.issues += 1;
  });

  audits.forEach((a) => {
    const ws = getWeekStart(a.updated_at || a.created_at);
    const bucket = ws ? weekMap.get(ws.toISOString().slice(0, 10)) : null;
    if (!bucket) return;
    if (['passed', 'revision_requested', 'escalated'].includes(a.status)) {
      bucket.decidedAudits += 1;
      if (a.status === 'passed') bucket.passedAudits += 1;
      else bucket.issues += 1;
    }
  });

  const weeklyTrend = weekBuckets.map((w) => ({
    label: w.label,
    apps: w.apps,
    issues: w.issues,
    complaints: w.complaints,
    avgAts: avg(w.atsScores),
    passRate: w.decidedAudits > 0 ? Math.round((w.passedAudits / w.decidedAudits) * 100) : null,
  }));

  // 6. Unified Recent Incidents Feed (Complaints + Audit Issues + Escalations + Low Ratings)
  const recentIncidents = [
    ...complaints.map((c) => {
      const linkedApp = c.application_id ? appById.get(c.application_id) : null;
      const clientInfo = resolveClientName({ clientId: c.client_id, clientUserId: linkedApp?.client_user_id });
      const appInfo = resolveApplicantName({
        applicantId: c.applicant_id || (c.client_id ? primaryApplicantByClientId.get(c.client_id) : null),
        applicantUserId: linkedApp?.applicant_user_id,
      });
      return {
        id: `complaint-${c.id}`,
        type: 'Client Complaint',
        severity: c.severity || 'medium',
        status: c.status || 'open',
        title: c.subject,
        detail: c.description,
        clientName: clientInfo.name,
        applicantName: appInfo.name,
        createdAt: c.created_at,
      };
    }),
    ...escalations.map((e) => {
      const clientInfo = resolveClientName({ clientId: e.client_id });
      const appInfo = resolveApplicantName({ applicantId: e.applicant_id });
      return {
        id: `escalation-${e.id}`,
        type: 'Staff Escalation',
        severity: e.severity || 'high',
        status: e.status || 'open',
        title: e.title,
        detail: e.description || 'Escalated for audit/operations follow-up.',
        clientName: e.client_id ? clientInfo.name : 'Platform',
        applicantName: e.applicant_id ? appInfo.name : 'Unassigned',
        createdAt: e.created_at,
      };
    }),
    ...audits
      .filter((a) => ['revision_requested', 'escalated'].includes(a.status))
      .map((a) => {
        const clientInfo = resolveClientName({
          clientId: a.applications?.client_id,
          clientUserId: a.applications?.client_user_id,
        });
        const appInfo = resolveApplicantName({
          applicantUserId: a.applications?.created_by || a.applications?.applicant_user_id,
        });
        return {
          id: `audit-${a.id}`,
          type: a.status === 'escalated' ? 'Audit Escalation' : 'Audit Revision',
          severity: a.status === 'escalated' ? 'high' : 'medium',
          status: a.status,
          title: `${a.applications?.company || 'Application'} — ${a.applications?.position || 'Role'}`,
          detail: a.escalation_reason || a.correction_notes || a.audit_notes || 'Flagged during quality audit.',
          clientName: clientInfo.name,
          applicantName: appInfo.name,
          createdAt: a.updated_at || a.created_at,
        };
      }),
    ...ratings
      .filter((r) => Number(r.rating) <= 3)
      .map((r) => {
        const clientInfo = resolveClientName({ clientId: r.client_id });
        const appInfo = resolveApplicantName({ applicantId: r.applicant_id });
        return {
          id: `rating-${r.id}`,
          type: 'Low Client Rating',
          severity: Number(r.rating) <= 2 ? 'high' : 'medium',
          status: 'open',
          title: `Client rated applicant ${r.rating}/5`,
          detail: r.note || 'Client submitted a low rating without additional comments.',
          clientName: clientInfo.name,
          applicantName: appInfo.name,
          createdAt: r.updated_at || r.created_at,
        };
      }),
  ]
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .slice(0, 25);

  const applicantsWithIssuesCount = applicantIssues.filter((a) => a.totalIssueCount > 0).length;
  const clientsComplainingCount = clientComplaintsTracker.filter((c) => c.totalComplaints > 0).length;

  return {
    summary: {
      totalAudits: audits.length,
      totalApplications: enrichedApps.length,
      pending,
      passed,
      revisionRequested,
      escalated: escalatedAudits,
      passRate,
      totalComplaints: complaints.length,
      openComplaints,
      resolvedComplaints,
      complaintResolutionRate,
      applicantsWithIssuesCount,
      clientsComplainingCount,
      avgAts,
      avgRecruiter,
      avgHiringManager,
      belowAts90Total,
      missingSnapshotTotal,
      snapshotComplianceRate,
      declinedTotal,
      atsThreshold: ATS_BENCHMARK_THRESHOLD,
    },
    scoreBenchmarks: [
      { label: `ATS Benchmark (Target ≥ ${ATS_BENCHMARK_THRESHOLD})`, value: avgAts ?? 0, hasData: avgAts !== null, tone: (avgAts ?? 0) >= ATS_BENCHMARK_THRESHOLD ? 'green' : 'red' },
      { label: 'Recruiter Screening Score', value: avgRecruiter ?? 0, hasData: avgRecruiter !== null, tone: (avgRecruiter ?? 0) >= 85 ? 'blue' : 'orange' },
      { label: 'Hiring Manager Depth Score', value: avgHiringManager ?? 0, hasData: avgHiringManager !== null, tone: (avgHiringManager ?? 0) >= 85 ? 'blue' : 'orange' },
      { label: 'Snapshot Proof Compliance', value: snapshotComplianceRate, hasData: enrichedApps.length > 0, tone: snapshotComplianceRate >= 90 ? 'green' : 'orange' },
      { label: 'Audit pass rate', value: passRate, hasData: decided > 0, tone: passRate >= 85 ? 'green' : 'orange' },
      { label: 'Complaint Resolution Rate', value: complaintResolutionRate, hasData: complaints.length > 0, tone: complaintResolutionRate >= 85 ? 'green' : 'orange' },
    ],
    applicantIssues,
    clientComplaintsTracker,
    issueCategories,
    weeklyTrend,
    recentIncidents,
  };
}
