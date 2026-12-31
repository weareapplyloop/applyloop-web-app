import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditApplicationQuality,
  clientAllowsStaticResume,
} from '../src/lib/audits/auditApplicationQuality.js';

const GOOD_RESUME = `
CASSEY PAULA
casseypaula2@gmail.com | +1 (917) 615-7103 | linkedin.com/in/casseypaula
Central Valley, NY

SUMMARY
Strategic Finance Manager with 8+ years of experience driving corporate FP&A, budgeting, forecasting, healthcare compliance, and cross-functional executive reporting.

TECHNICAL SKILLS
- Finance & FP&A: Financial Modeling, Long-Range Planning, Budgeting, Variance Analysis, Profitability Modeling
- Tools & Analytics: Excel, SQL, Power BI, Tableau, ERP Systems

PROFESSIONAL EXPERIENCE
WILLIAM VAUGHN HEALTH — Chicago, IL
Strategic Finance Manager | Jan 2022 – Present
- Owned annual budgeting, forecasting, and long-range financial planning across 4 divisions.
- Built profitability models across products, customers, and channels to guide executive strategy.

EDUCATION
New York University — New York, NY
B.S. in Finance | May 2017
`;

const GOOD_JD =
  'A growing consumer products company is seeking a Strategic Finance Manager to own financial planning, budgeting, forecasting, long-range planning, financial modeling, and profitability analysis across products and channels.';

test('auditApplicationQuality flags duplicate resumes unless allowed on client profile, plus missing/duplicate snapshots and rapid-fire timing', () => {
  const baseApp = {
    id: 'a1',
    client_id: 'c1',
    created_by: 'u-app',
    company: 'William Vaughn',
    position: 'Strategic Finance Manager',
    applied_at: '2026-12-31T18:00:00Z',
    job_url: 'https://linkedin.com/jobs/view/123',
    job_details: [GOOD_JD],
    tailored_resume_text: GOOD_RESUME,
    proof_snapshot_path: null, // missing snapshot
  };

  const siblingDupResume = {
    id: 'a2',
    client_id: 'c1',
    created_by: 'u-app',
    company: 'Acme Corp',
    position: 'FP&A Lead',
    applied_at: '2026-12-31T18:01:30Z',
    job_url: 'https://linkedin.com/jobs/view/456',
    job_details: [GOOD_JD],
    tailored_resume_text: GOOD_RESUME,
    proof_snapshot_path: 'snap/2.png',
  };

  const siblingBurst = {
    id: 'a3',
    client_id: 'c1',
    created_by: 'u-app',
    company: 'Gamma Health',
    position: 'Finance Lead',
    applied_at: '2026-12-31T18:02:45Z',
    job_url: 'https://linkedin.com/jobs/view/789',
    job_details: [GOOD_JD],
    tailored_resume_text: GOOD_RESUME,
    proof_snapshot_path: 'snap/3.png',
  };

  // Case 1: Tailoring required (default) -> flags duplicate resume, missing snapshot, and rapid burst
  const strictReport = auditApplicationQuality({
    application: baseApp,
    client: { id: 'c1', fullName: 'Cassey Paula', allow_static_resume: false },
    allApplications: [baseApp, siblingDupResume, siblingBurst],
  });
  assert.equal(strictReport.checks.duplicateResumeOk, false);
  assert.equal(strictReport.checks.snapshotOk, false);
  assert.equal(strictReport.checks.timingOk, false);

  // Case 2: Client profile explicitly allows static resume -> duplicate resume NOT flagged
  assert.equal(clientAllowsStaticResume({ allow_static_resume: true }), true);
  assert.equal(
    clientAllowsStaticResume({ additional_preferences: 'Please use the same resume for all roles.' }),
    true
  );
  const staticAllowedReport = auditApplicationQuality({
    application: { ...baseApp, proof_snapshot_path: 'snap/1.png' },
    client: { id: 'c1', fullName: 'Cassey Paula', allow_static_resume: true },
    allApplications: [{ ...baseApp, proof_snapshot_path: 'snap/1.png' }, siblingDupResume],
  });
  assert.equal(staticAllowedReport.checks.duplicateResumeOk, true);
  assert.equal(staticAllowedReport.checks.snapshotOk, true);
  assert.equal(staticAllowedReport.checks.timingOk, true);
  assert.equal(staticAllowedReport.checks.generalOk, true);
});
