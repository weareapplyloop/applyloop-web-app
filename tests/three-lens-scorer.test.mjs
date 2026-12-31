import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATS_BENCHMARK_THRESHOLD,
  computeThreeLensScores,
} from '../src/lib/ai/threeLensResumeScorer.js';
import { analyzeOperationsIntegrity } from '../src/lib/operations/analyzeOperationsIntegrity.js';

const STRONG_RESUME = `
CASSEY PAULA
casseypaula2@gmail.com | +1 (917) 615-7103 | linkedin.com/in/casseypaula
Chicago, IL

SUMMARY
Strategic Finance Manager with 8+ years leading financial planning, budgeting, forecasting, long-range planning, financial modeling, and profitability analysis across consumer products, operations, and supply chain teams.

TECHNICAL SKILLS
- FP&A & Planning: Financial Planning, Budgeting, Forecasting, Long-Range Planning, Financial Modeling, Scenario Planning, Variance Analysis
- Commercial & Analytics: Profitability Analysis, Management Reporting, Operational KPIs, Pricing Strategies, Working Capital, Power BI, SQL, Excel

PROFESSIONAL EXPERIENCE
WILLIAM VAUGHN CONSUMER GOODS — Chicago, IL
Strategic Finance Manager | Jan 2021 – Present
- Owned annual budgeting, forecasting, and long-range planning for a $120M consumer products portfolio across 6 business segments.
- Built dynamic financial models evaluating strategic initiatives, pricing strategies, promotional investments, and product launch economics, expanding gross margin by 420 bps.
- Partnered with sales, marketing, operations, and supply chain leadership to improve working capital efficiency by 18% ($9.4M cash unlocked).
- Directed monthly management reporting, financial dashboards, and operational KPIs for executive leadership across 45+ stakeholders.
- Led profitability analysis across products, customers, and channels, identifying $6.2M in annual cost savings.
- Architected automated scenario planning workflows in SQL and Power BI, reducing quarterly forecast cycle time by 35%.

EDUCATION
New York University — New York, NY
B.S. in Finance | May 2017
`;

const WEAK_RESUME = `
JOHN DOE
john@example.com
SUMMARY
Hardworking professional looking for a new opportunity.
EXPERIENCE
Some Company
Helper | 2022 - Present
- Helped with office tasks and answered emails.
`;

const JD = `
A growing consumer products company is seeking a Strategic Finance Manager to serve as a key business partner.
Responsibilities:
Own financial planning, budgeting, forecasting, and long-range planning.
Develop financial models to evaluate strategic initiatives, growth opportunities, and business decisions.
Partner with sales, marketing, operations, and supply chain leadership to improve financial performance.
Analyze profitability across products, customers, channels, and business segments.
Evaluate pricing strategies, promotional investments, and product launch economics.
Improve margins, reduce costs, and optimize working capital.
Develop management reporting, financial dashboards, and operational KPIs.
Support scenario planning and executive decision-making with SQL, Excel, and Power BI.
`;

test('computeThreeLensScores scores strong tailored resumes high across ATS, Recruiter, and Hiring Manager and flags weak resumes below 90 ATS', () => {
  const strong = computeThreeLensScores({
    resumeText: STRONG_RESUME,
    jobDescription: JD,
    company: 'William Vaughn',
    position: 'Strategic Finance Manager',
  });
  const weak = computeThreeLensScores({
    resumeText: WEAK_RESUME,
    jobDescription: JD,
    company: 'William Vaughn',
    position: 'Strategic Finance Manager',
  });

  assert.equal(strong.threshold, ATS_BENCHMARK_THRESHOLD);
  assert.ok(strong.atsScore >= 85, `Expected strong ATS >= 85, got ${strong.atsScore}`);
  assert.ok(strong.recruiterScore >= 80, `Expected strong Recruiter >= 80, got ${strong.recruiterScore}`);
  assert.ok(strong.hiringManagerScore >= 80, `Expected strong HM >= 80, got ${strong.hiringManagerScore}`);
  assert.ok(strong.atsScore > weak.atsScore + 25);
  assert.equal(weak.meetsAtsThreshold, false);
  assert.ok(weak.atsScore < 90);
});

test('analyzeOperationsIntegrity flags BELOW_ATS_THRESHOLD (<90) and computes 3-lens averages in summary, timeline, and applicantRiskSummary', () => {
  const report = analyzeOperationsIntegrity({
    now: new Date('2026-12-31T20:00:00Z'),
    clients: [
      {
        id: 'c1',
        user_id: 'u-c1',
        plan: 'Standard',
        status: 'active',
        application_limit: 50,
        applications_completed: 1,
        created_at: '2026-12-30T10:00:00Z',
      },
    ],
    applicantsById: new Map([['a1', { id: 'a1', user_id: 'u-a1' }]]),
    profilesById: new Map([
      ['u-c1', { id: 'u-c1', full_name: 'Cassey Paula' }],
      ['u-a1', { id: 'u-a1', full_name: 'Test Applicant' }],
    ]),
    assignments: [{ client_id: 'c1', applicant_id: 'a1' }],
    applications: [
      {
        id: 'app1',
        client_id: 'c1',
        created_by: 'u-a1',
        company: 'William Vaughn',
        position: 'Strategic Finance Manager',
        status: 'Submitted',
        applied_at: '2026-12-31T18:00:00Z',
        job_url: 'https://linkedin.com/jobs/view/123',
        job_details: [JD],
        tailored_resume_text: WEAK_RESUME,
        proof_snapshot_path: 'snap/1.png',
      },
    ],
  });

  assert.ok(
    report.alerts.some((a) => a.code === 'BELOW_ATS_THRESHOLD'),
    'Should raise BELOW_ATS_THRESHOLD alert when ATS < 90'
  );
  assert.equal(report.summary.belowAtsThresholdApps, 1);
  assert.ok(report.summary.platformAvgAts < 90);
  assert.equal(report.applicantRiskSummary.length, 1);
  assert.equal(report.applicantRiskSummary[0].belowAtsCount, 1);
});
