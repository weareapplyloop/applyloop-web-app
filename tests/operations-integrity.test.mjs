import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeOperationsIntegrity,
  hashNormalizedResume,
} from '../src/lib/operations/analyzeOperationsIntegrity.js';

test('analyzeOperationsIntegrity detects stalled clients (24h/48h), renewals, declines, missing/duplicate snapshots, duplicate resumes, rapid bursts, and duplicate URLs', () => {
  const now = new Date('2026-12-31T20:00:00Z');
  const identicalResume =
    'CASSEY PAULA\nSUMMARY\n' +
    'Compliance leader with 8+ years experience driving HIPAA governance, risk audits, internal controls, and regulatory readiness across major healthcare systems. '.repeat(
      4
    );

  const report = analyzeOperationsIntegrity({
    now,
    clients: [
      {
        id: 'c1',
        user_id: 'u-c1',
        plan: 'Professional',
        status: 'active',
        application_limit: 20,
        applications_completed: 18, // 90% -> renewal needed
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'c2',
        user_id: 'u-c2',
        plan: 'Starter',
        status: 'active',
        application_limit: 100,
        applications_completed: 1,
        created_at: '2026-12-01T10:00:00Z',
      },
    ],
    subscriptions: [
      {
        id: 's1',
        client_id: 'c1',
        status: 'active',
        current_period_end: '2027-01-03T00:00:00Z', // 3 days left -> critical renewal
      },
    ],
    applicantsById: new Map([['a1', { id: 'a1', user_id: 'u-a1' }]]),
    profilesById: new Map([
      ['u-c1', { id: 'u-c1', full_name: 'Cassey Paula', email: 'cassey@example.com' }],
      ['u-c2', { id: 'u-c2', full_name: 'David Olatifede', email: 'david@example.com' }],
      ['u-a1', { id: 'u-a1', full_name: 'Test Applicant', email: 'app@example.com' }],
    ]),
    assignments: [
      { client_id: 'c1', applicant_id: 'a1' },
      { client_id: 'c2', applicant_id: 'a1' },
    ],
    applications: [
      // 3 rapid-fire apps within 3 minutes + identical resume + identical snapshot hash + duplicate URL + 3 rejections
      {
        id: 'app1',
        client_id: 'c1',
        created_by: 'u-a1',
        company: 'Acme Corp',
        position: 'Finance Manager',
        status: 'Rejected',
        applied_at: '2026-12-31T18:00:00Z',
        job_url: 'https://jobs.example.com/123',
        job_details: ['Detailed finance role description with clear responsibilities and budgeting scope over 80 chars.'],
        tailored_resume_text: identicalResume,
        proof_snapshot_path: 'p/1.png',
        proof_snapshot_hash: 'same-snap-sha256-abcdef',
      },
      {
        id: 'app2',
        client_id: 'c1',
        created_by: 'u-a1',
        company: 'Beta Health',
        position: 'Senior Analyst',
        status: 'Rejected',
        applied_at: '2026-12-31T18:01:30Z',
        job_url: 'https://jobs.example.com/123', // duplicate URL
        job_details: ['Detailed healthcare analytics role description with responsibilities and KPI ownership over 80 chars.'],
        tailored_resume_text: identicalResume, // duplicate resume
        proof_snapshot_path: 'p/2.png',
        proof_snapshot_hash: 'same-snap-sha256-abcdef', // duplicate snapshot
      },
      {
        id: 'app3',
        client_id: 'c1',
        created_by: 'u-a1',
        company: 'Gamma Inc',
        position: 'Compliance Lead',
        status: 'Rejected',
        applied_at: '2026-12-31T18:03:00Z',
        job_url: '', // low-effort missing URL
        job_details: ['Short'],
        tailored_resume_text: 'tiny',
        proof_snapshot_path: null, // missing snapshot
      },
      // Client c2 stalled > 48h (last app 72h ago)
      {
        id: 'app4',
        client_id: 'c2',
        created_by: 'u-a1',
        company: 'Delta Cyber',
        position: 'SOC Analyst',
        status: 'Submitted',
        applied_at: '2026-12-28T18:00:00Z',
        job_url: 'https://jobs.example.com/soc',
        job_details: ['Full SOC analyst job description covering SIEM monitoring, incident response, and triage over 80 chars.'],
        proof_snapshot_path: 'p/4.png',
      },
    ],
    jobRequests: [
      {
        id: 'jr1',
        client_id: 'c2',
        status: 'pending',
        created_at: '2026-12-29T10:00:00Z', // >48h open
      },
    ],
  });

  const codes = new Set(report.alerts.map((a) => a.code));
  assert.ok(codes.has('STALLED_48H'), 'Should detect client stalled >48h');
  assert.ok(codes.has('RENEWAL_NEEDED'), 'Should detect renewal due / high quota');
  assert.ok(codes.has('SLOW_SUBMISSION'), 'Should detect aging job links >24h');
  assert.ok(codes.has('HIGH_DECLINES'), 'Should detect high decline rate');
  assert.ok(codes.has('MISSING_SNAPSHOTS'), 'Should detect missing confirmation snapshots');
  assert.ok(codes.has('DUPLICATE_SNAPSHOTS'), 'Should detect reused confirmation snapshots');
  assert.ok(codes.has('DUPLICATE_RESUMES'), 'Should detect identical copy-pasted resumes');
  assert.ok(codes.has('DUPLICATE_JOB_URLS'), 'Should detect duplicate job URLs');
  assert.ok(codes.has('RAPID_SUBMISSIONS'), 'Should detect rapid-fire 3+ apps in 5 min');
  assert.ok(codes.has('LOW_EFFORT_SUBMISSION'), 'Should detect low-effort / empty submissions');
  assert.ok(hashNormalizedResume(identicalResume).length === 64);
  assert.equal(report.clientTimeline.length, 2);
});
