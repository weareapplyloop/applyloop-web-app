import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSnapshotDuplicate,
  extractSnapshotTimestamp,
} from '../src/lib/uploads/checkDuplicateSnapshot.js';
import { buildApplicantLeague, resolveLeagueTier } from '../src/lib/applicants/buildApplicantLeague.js';
import {
  buildAutoSchedulePlan,
  buildGoogleCalendarUrl,
  buildIcsInvite,
  buildOnboardingCallEmail,
} from '../src/lib/onboarding/onboardingScheduler.js';
import { analyzeChatThreadRisk } from '../src/lib/messages/analyzeChatRisk.js';
import {
  buildSnapshotPdfBuffer,
  formatCompanyCountPdfFileName,
  formatCompanySnapshotPdfFileName,
} from '../src/lib/resumes/buildApplyLoopPdf.js';

test('evaluateSnapshotDuplicate blocks exact duplicate hash, allows same-company different-role with unique hash, and blocks same-role duplicate within 24h', () => {
  const now = new Date('2027-01-01T16:00:00Z').getTime();

  // Case 1: Exact same SHA-256 hash on another app -> BLOCKED
  const exactDup = evaluateSnapshotDuplicate({
    proofHash: 'hash-aaa',
    company: 'Dana',
    position: 'Cloud Security Engineer',
    exactHashMatches: [{ id: 'app-1', company: 'Dana', position: 'Cybersecurity Engineer', applied_at: '2027-01-01T15:00:00Z' }],
    now,
  });
  assert.equal(exactDup.allowed, false);
  assert.equal(exactDup.code, 'EXACT_DUPLICATE_SNAPSHOT');

  // Case 2: Same company, DIFFERENT role, DIFFERENT SHA-256 hash (different timestamp/title in screenshot) -> ALLOWED
  const sameCompanyDiffRole = evaluateSnapshotDuplicate({
    proofHash: 'hash-bbb-new-timestamp',
    company: 'Dana',
    position: 'Cloud Security Engineer',
    jobUrl: 'https://dana.jobs/cloud-sec-2',
    exactHashMatches: [],
    recentClientCompanyApps: [
      {
        id: 'app-1',
        company: 'Dana',
        position: 'Cybersecurity Engineer',
        job_url: 'https://dana.jobs/cyber-1',
        proof_snapshot_hash: 'hash-aaa',
        proof_uploaded_at: '2027-01-01T15:59:10Z',
      },
    ],
    now,
  });
  assert.equal(sameCompanyDiffRole.allowed, true);
  assert.ok(sameCompanyDiffRole.auditNote.includes('Same-company multi-role'));

  // Case 3: Same company, SAME role within 24h -> BLOCKED
  const sameRoleDup = evaluateSnapshotDuplicate({
    proofHash: 'hash-ccc',
    company: 'Dana',
    position: 'Cybersecurity Engineer',
    jobUrl: 'https://dana.jobs/cyber-1',
    exactHashMatches: [],
    recentClientCompanyApps: [
      {
        id: 'app-1',
        company: 'Dana',
        position: 'Cybersecurity Engineer',
        job_url: 'https://dana.jobs/cyber-1',
        proof_snapshot_hash: 'hash-aaa',
        proof_uploaded_at: '2027-01-01T14:00:00Z',
      },
    ],
    now,
  });
  assert.equal(sameRoleDup.allowed, false);
  assert.equal(sameRoleDup.code, 'SAME_ROLE_DUPLICATE_APPLICATION');

  // Case 4: Retry upload on same applicationId -> ALLOWED
  const sameAppRetry = evaluateSnapshotDuplicate({
    proofHash: 'hash-aaa',
    company: 'Dana',
    position: 'Cybersecurity Engineer',
    currentApplicationId: 'app-1',
    exactHashMatches: [{ id: 'app-1', company: 'Dana', position: 'Cybersecurity Engineer' }],
    now,
  });
  assert.equal(sameAppRetry.allowed, true);
});

test('buildApplicantLeague ranks applicants into Diamond/Gold/Silver/Bronze/Watchlist tiers for bonuses', () => {
  const standings = buildApplicantLeague([
    { applicantId: 'a1', name: 'Low Performer', completionRate: 20, interviewConversion: 0 },
    { applicantId: 'a2', name: 'Top Performer', completionRate: 96, interviewConversion: 18, avgAts: 94, clientRating: 5 },
    { applicantId: 'a3', name: 'Solid Performer', completionRate: 78, interviewConversion: 10, avgAts: 88 },
  ]);

  assert.equal(standings[0].name, 'Top Performer');
  assert.equal(standings[0].position, 1);
  assert.equal(standings[0].league.key, 'diamond');
  assert.equal(standings[2].name, 'Low Performer');
  assert.equal(resolveLeagueTier(20).key, 'watchlist');
});

test('onboardingScheduler builds weekday-adjusted auto-schedule, Google Calendar URL, .ics invite, and email draft', () => {
  const plan = buildAutoSchedulePlan(new Date('2027-01-01T12:00:00Z')); // Friday
  assert.equal(plan.length, 9);
  // Every scheduled date must avoid Saturday (6) and Sunday (0)
  for (const item of plan) {
    const dow = new Date(item.scheduledAt).getUTCDay();
    assert.ok(dow !== 0 && dow !== 6, `Expected weekday for ${item.stepKey}, got day ${dow}`);
  }

  const gcalUrl = buildGoogleCalendarUrl({
    title: 'ApplyLoop — Touch Call 1 (David)',
    startIso: plan[0].scheduledAt,
    guestEmail: 'david@example.com',
  });
  assert.ok(gcalUrl.startsWith('https://calendar.google.com/calendar/render?'));
  assert.ok(gcalUrl.includes('add=david%40example.com'));

  const ics = buildIcsInvite({
    uid: 'step-1',
    title: 'Touch Call 1',
    startIso: plan[0].scheduledAt,
    attendeeEmail: 'david@example.com',
  });
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('ATTENDEE;'));

  const email = buildOnboardingCallEmail({
    clientName: 'David Olatifede',
    stepLabel: 'Touch Call 1',
    scheduledAt: plan[0].scheduledAt,
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });
  assert.ok(email.subject.includes('Touch Call 1'));
  assert.ok(email.body.includes('https://meet.google.com/abc-defg-hij'));
});

test('analyzeChatThreadRisk flags off-platform risk, frustration, unanswered >24h, and stays clean for normal chats', () => {
  const now = new Date('2027-01-03T12:00:00Z').getTime();

  const risky = analyzeChatThreadRisk(
    {
      messages: [
        {
          id: 'm1',
          senderRole: 'applicant',
          body: 'Message me on WhatsApp so we can talk outside the app.',
          createdAt: '2027-01-01T10:00:00Z',
        },
        {
          id: 'm2',
          senderRole: 'user_client',
          body: 'I am frustrated, I want a refund and want to speak to a manager.',
          createdAt: '2027-01-02T06:00:00Z',
        },
      ],
    },
    now
  );

  assert.equal(risky.highestSeverity, 'critical');
  assert.ok(risky.flags.some((f) => f.code === 'OFF_PLATFORM_RISK'));
  assert.ok(risky.flags.some((f) => f.code === 'CLIENT_FRUSTRATION'));
  assert.ok(risky.flags.some((f) => f.code === 'ESCALATION_REQUEST'));
  assert.ok(risky.flags.some((f) => f.code === 'UNANSWERED_24H'));
  assert.ok(risky.unansweredHours >= 24);
  assert.ok(risky.flaggedMessageIds.includes('m1'));
  assert.ok(risky.flaggedMessageIds.includes('m2'));

  const clean = analyzeChatThreadRisk(
    {
      messages: [
        {
          id: 'm3',
          senderRole: 'user_client',
          body: 'Thanks for submitting the Dana role!',
          createdAt: '2027-01-03T09:00:00Z',
        },
        {
          id: 'm4',
          senderRole: 'applicant',
          body: 'Happy to help — working on two more roles today.',
          createdAt: '2027-01-03T10:00:00Z',
        },
      ],
    },
    now
  );
  assert.equal(clean.flagCount, 0);
  assert.equal(clean.highestSeverity, 'clean');
  assert.equal(clean.unansweredHours, null);
});

test('numbered company PDF and Snapshot PDF builder generate company_name_count.pdf and valid PDF output', async () => {
  assert.equal(formatCompanyCountPdfFileName('William Vaughn', 1), 'William_Vaughn_1.pdf');
  assert.equal(formatCompanyCountPdfFileName('William Vaughn', 2), 'William_Vaughn_2.pdf');
  assert.equal(formatCompanySnapshotPdfFileName('William Vaughn', 2), 'William_Vaughn_2_Snapshot.pdf');

  // Minimal valid 1x1 PNG buffer
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64'
  );
  const out = await buildSnapshotPdfBuffer({
    imageBuffer: tinyPng,
    mimeType: 'image/png',
    company: 'William Vaughn',
    position: 'Strategic Finance Manager',
    clientName: 'Cassey Paula',
    appliedAt: '2027-01-01T14:00:00Z',
    applicationId: 'ea0ebcd8-555e-4dd8-803d-5e439584e683',
  });
  assert.equal(out.isPdf, true);
  assert.equal(out.mimeType, 'application/pdf');
  assert.ok(out.buffer.subarray(0, 5).toString('utf8') === '%PDF-');
});

test('extractSnapshotTimestamp and evaluateSnapshotDuplicate catch reused timestamps and stale screenshots', () => {
  const winTs = extractSnapshotTimestamp('Screenshot 2026-12-23 180604.png');
  assert.equal(winTs.signature, '2026-12-23T18:06:04');

  const macTs = extractSnapshotTimestamp('Screenshot 2026-12-23 at 6.06.04 PM.png');
  assert.equal(macTs.signature, '2026-12-23T18:06:04');

  const now = Date.parse('2027-01-01T15:00:00Z');

  // Re-cropped screenshot (different hash) with same capture timestamp as an earlier submission -> BLOCKED & FLAGGED
  const reusedTs = evaluateSnapshotDuplicate({
    proofHash: 'hash-new-recropped',
    fileName: 'Screenshot 2026-12-23 at 6.06.04 PM.png',
    snapshotTimestamp: macTs,
    company: 'Dana',
    position: 'SOC Analyst II',
    recentPlatformSnapshots: [
      { id: 'app-old', company: 'Oklo', position: 'Compliance Lead', proof_snapshot_name: 'Screenshot 2026-12-23 180604.png' },
    ],
    now,
  });
  assert.equal(reusedTs.allowed, false);
  assert.equal(reusedTs.flaggedForReuse, true);
  assert.equal(reusedTs.code, 'REUSED_SNAPSHOT_TIMESTAMP');

  // Stale screenshot (9 days old) -> FLAGGED for Audit/Operations
  const stale = evaluateSnapshotDuplicate({
    proofHash: 'hash-stale-unique',
    fileName: 'Screenshot 2026-12-23 180604.png',
    snapshotTimestamp: winTs,
    company: 'Dana',
    position: 'Cloud Security Engineer',
    now,
  });
  assert.equal(stale.allowed, true);
  assert.equal(stale.flaggedForReuse, true);
  assert.equal(stale.code, 'STALE_SNAPSHOT_TIMESTAMP');
});
