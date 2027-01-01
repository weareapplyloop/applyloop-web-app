import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAuditAnalytics } from '../src/lib/audits/buildAuditAnalytics.js';
import { evaluateAuditTriage } from '../src/lib/audits/autoTriageApplication.js';

test('evaluateAuditTriage auto-flags risky applications high/medium and samples clean ones at configured rate', () => {
  const dupFlagged = evaluateAuditTriage({
    atsScore: 94,
    hasSnapshot: true,
    duplicateResumeCount: 3,
    allowStaticResume: false,
  });
  assert.equal(dupFlagged.shouldEnqueue, true);
  assert.equal(dupFlagged.priority, 'high');
  assert.equal(dupFlagged.source, 'quality_query');

  const staticAllowedClean = evaluateAuditTriage({
    atsScore: 94,
    hasSnapshot: true,
    duplicateResumeCount: 3,
    allowStaticResume: true,
    randomSamplePercent: 20,
    randomRoll: 75,
  });
  assert.equal(staticAllowedClean.shouldEnqueue, false);
  assert.equal(staticAllowedClean.decision, 'auto_passed_clean');

  const sampledClean = evaluateAuditTriage({
    atsScore: 94,
    hasSnapshot: true,
    duplicateResumeCount: 1,
    randomSamplePercent: 20,
    randomRoll: 5,
  });
  assert.equal(sampledClean.shouldEnqueue, true);
  assert.equal(sampledClean.priority, 'low');
  assert.equal(sampledClean.source, 'random_audit');

  const lowAts = evaluateAuditTriage({
    atsScore: 84,
    hasSnapshot: true,
    duplicateResumeCount: 1,
  });
  assert.equal(lowAts.shouldEnqueue, true);
  assert.equal(lowAts.priority, 'medium');
});

test('buildAuditAnalytics identifies which applicants have issues and which clients are complaining', () => {
  const now = new Date('2026-12-31T18:00:00Z').getTime();

  const result = buildAuditAnalytics({
    now,
    profiles: [
      { id: 'u-client-1', full_name: 'Cassey Paula', email: 'cassey@example.com' },
      { id: 'u-client-2', full_name: 'David Olatifede', email: 'david@example.com' },
      { id: 'u-app-1', full_name: 'Alex Applicant', email: 'alex@applyloop.com' },
      { id: 'u-app-2', full_name: 'Taylor Strong', email: 'taylor@applyloop.com' },
    ],
    clients: [
      { id: 'c-1', user_id: 'u-client-1', status: 'active', allow_static_resume: false },
      { id: 'c-2', user_id: 'u-client-2', status: 'active', allow_static_resume: false },
    ],
    applicants: [
      { id: 'ap-1', user_id: 'u-app-1', work_email: 'alex@applyloop.com', availability: 'available' },
      { id: 'ap-2', user_id: 'u-app-2', work_email: 'taylor@applyloop.com', availability: 'available' },
    ],
    assignments: [
      { client_id: 'c-1', applicant_id: 'ap-1', status: 'active' },
      { client_id: 'c-2', applicant_id: 'ap-2', status: 'active' },
    ],
    applications: [
      {
        id: 'app-1',
        company: 'William Vaughn',
        position: 'Finance Manager',
        status: 'declined',
        applicant_user_id: 'u-app-1',
        client_user_id: 'u-client-1',
        ats_score: 72,
        recruiter_score: 75,
        hiring_manager_score: 70,
        proof_snapshot_path: null,
        resume_content_hash: 'dup-hash',
        created_at: '2026-12-30T10:00:00Z',
      },
      {
        id: 'app-2',
        company: 'Acme Corp',
        position: 'Finance Lead',
        status: 'submitted',
        applicant_user_id: 'u-app-1',
        client_user_id: 'u-client-1',
        ats_score: 82,
        recruiter_score: 80,
        hiring_manager_score: 78,
        proof_snapshot_path: null,
        resume_content_hash: 'dup-hash',
        created_at: '2026-12-31T10:00:00Z',
      },
      {
        id: 'app-3',
        company: 'Stripe',
        position: 'SOC Analyst',
        status: 'submitted',
        applicant_user_id: 'u-app-2',
        client_user_id: 'u-client-2',
        ats_score: 95,
        recruiter_score: 93,
        hiring_manager_score: 92,
        proof_snapshot_path: 'proof/stripe.png',
        resume_content_hash: 'unique-hash',
        created_at: '2026-12-31T12:00:00Z',
      },
    ],
    audits: [
      {
        id: 'aud-1',
        application_id: 'app-1',
        status: 'revision_requested',
        audit_notes: 'Missing FP&A keywords',
        updated_at: '2026-12-31T14:00:00Z',
        applications: {
          id: 'app-1',
          company: 'William Vaughn',
          position: 'Finance Manager',
          applicant_user_id: 'u-app-1',
          client_user_id: 'u-client-1',
        },
      },
      {
        id: 'aud-2',
        application_id: 'app-3',
        status: 'passed',
        updated_at: '2026-12-31T15:00:00Z',
        applications: {
          id: 'app-3',
          company: 'Stripe',
          position: 'SOC Analyst',
          applicant_user_id: 'u-app-2',
          client_user_id: 'u-client-2',
        },
      },
    ],
    complaints: [
      {
        id: 'cmp-1',
        client_id: 'c-1',
        applicant_id: 'ap-1',
        application_id: 'app-1',
        subject: 'Wrong resume version uploaded',
        description: 'Client noticed a generic resume was sent without financial modeling skills.',
        severity: 'high',
        status: 'open',
        created_at: '2026-12-31T16:00:00Z',
      },
    ],
    ratings: [
      {
        id: 'rat-1',
        client_id: 'c-1',
        applicant_id: 'ap-1',
        rating: 2,
        note: 'Slow responses and weak tailoring',
        updated_at: '2026-12-31T16:30:00Z',
      },
      {
        id: 'rat-2',
        client_id: 'c-2',
        applicant_id: 'ap-2',
        rating: 5,
        note: 'Great work',
        updated_at: '2026-12-31T16:30:00Z',
      },
    ],
  });

  // Top applicant with issues should be Alex Applicant
  assert.equal(result.applicantIssues[0].name, 'Alex Applicant');
  assert.equal(result.applicantIssues[0].riskLevel, 'critical');
  assert.equal(result.applicantIssues[0].openComplaintsCount, 1);
  assert.equal(result.applicantIssues[0].belowAts90Count, 2);
  assert.equal(result.applicantIssues[0].missingSnapshotCount, 2);
  assert.equal(result.applicantIssues[0].duplicateResumeCount, 2);
  assert.deepEqual(result.applicantIssues[0].clientsComplaining, ['Cassey Paula']);

  // Healthy applicant should be Taylor Strong
  const taylor = result.applicantIssues.find((a) => a.name === 'Taylor Strong');
  assert.equal(taylor.riskLevel, 'healthy');
  assert.equal(taylor.avgAts, 95);

  // Complaining client tracker should rank Cassey Paula first
  assert.equal(result.clientComplaintsTracker[0].name, 'Cassey Paula');
  assert.equal(result.clientComplaintsTracker[0].openComplaints, 1);
  assert.equal(result.clientComplaintsTracker[0].assignedApplicantName, 'Alex Applicant');
  assert.equal(result.clientComplaintsTracker[0].latestComplaint.subject, 'Wrong resume version uploaded');

  // Summary KPIs & weekly trend
  assert.equal(result.summary.applicantsWithIssuesCount, 1);
  assert.equal(result.summary.clientsComplainingCount, 1);
  assert.equal(result.summary.belowAts90Total, 2);
  assert.equal(result.weeklyTrend.length, 6);
  assert.ok(result.recentIncidents.length >= 3);
});

test('pending reviews do not lower an applicant pass rate or create a false zero', () => {
  const report = (...states) => buildAuditAnalytics({
    audits: states.map(status => ({status, applications:{created_by:'applicant'}})),
  });
  assert.equal(report('pending').applicantIssues[0].passRate, null);
  const mixed = report('in_review','pending','passed','revision_requested');
  assert.equal(mixed.summary.passRate,50);
  assert.equal(mixed.applicantIssues[0].passRate,50);
});
