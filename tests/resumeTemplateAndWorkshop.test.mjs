import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseResumeTextToTemplate,
  formatTemplateDataToPlainText,
} from '../src/lib/resumes/applyloopResumeTemplate.js';
import { buildApplyLoopDocxBuffer } from '../src/lib/resumes/buildApplyLoopDocx.js';
import {
  deterministicWorkshopAnalysis,
  runDeterministicNitPickyAudit,
} from '../src/lib/ai/workshopIntelligence.js';

const SAMPLE_ORIGINAL_RESUME = `CASSEY PAULA
Central Valley, NY 10917
(917) 615-7103
casseypaula2@gmail.com

PROFESSIONAL SUMMARY
Compliance professional with over 8 years in healthcare compliance and risk assessment. Conducts 50+ monthly compliance audits, supports CIBMTR audits, identifies gaps, and implements corrective actions.

Skills
• Corporate & Ethics Compliance: Regulatory Compliance | Compliance Programs | Compliance Training | Policy & Procedure Development | Risk Mitigation
• Audit & Risk: Internal Auditing | Risk Assessments | Internal Controls | Audit Testing | Corrective Actions | Remediation | Audit Readiness
• Governance & Operations: Data Governance | Data Integrity | Quality Assurance | Vendor Compliance | Cross-Functional Collaboration

PROFESSIONAL EXPERIENCE
Healthcare Compliance Specialist / Data Manager, 08/2020 - Current
NEW YORK MEDICAL COLLEGE / BOSTON CHILDREN'S HEALTH PHYSICIANS - Hawthorne, NY
• Conduct 50+ random compliance audits monthly to evaluate adherence to regulatory requirements and support corrective actions.
• Designed and delivered compliance and HIPAA training to staff.
• Manage, collect, validate, and audit 1,000+ data forms annually.

Spanish Patient Coordinator / Administrative Assistant, 06/2018 - 08/2020
BOSTON CHILDREN'S HEALTH PHYSICIANS - Hawthorne, NY
• Provided Spanish-language support to patients and families throughout administrative processes.
• Managed pre-certifications, pre-determinations, and referrals.

EDUCATION
FORDHAM UNIVERSITY SCHOOL OF LAW - New York, NY
Master of Studies in Law (M.S.L.) Corporate Compliance & Ethics
FORDHAM UNIVERSITY - Bronx, NY
Bachelor of Arts (B.A.) Organizational Leadership

Certifications
Certified Compliance & Ethics Professional (CCEP) — Certification in Progress

LANGUAGES
English: Fluent | Spanish: Fluent`;

test('parses original resume into exact ApplyLoop Master Template structure and builds valid .docx buffer', async () => {
  const parsed = parseResumeTextToTemplate(SAMPLE_ORIGINAL_RESUME, {
    linkedinUrl: 'linkedin.com/in/casseypaula',
  });

  assert.equal(parsed.fullName, 'CASSEY PAULA');
  assert.equal(parsed.email, 'casseypaula2@gmail.com');
  assert.equal(parsed.phone, '(917) 615-7103');
  assert.equal(parsed.linkedin, 'linkedin.com/in/casseypaula');
  assert.equal(parsed.skillGroups.length, 3);
  assert.equal(parsed.experience.length, 2);
  assert.match(parsed.experience[0].company, /NEW YORK MEDICAL COLLEGE/i);
  assert.equal(parsed.experience[0].location, 'Hawthorne, NY');
  assert.equal(parsed.experience[0].bullets.length, 3);
  assert.equal(parsed.education.length, 2);
  assert.equal(parsed.certifications.length, 1);
  assert.equal(parsed.languages.length, 1);

  const plain = formatTemplateDataToPlainText(parsed);
  assert.match(plain, /SUMMARY/);
  assert.match(plain, /TECHNICAL SKILLS/);
  assert.match(plain, /PROFESSIONAL EXPERIENCE/);
  assert.match(plain, /EDUCATION/);
  assert.match(plain, /CERTIFICATIONS/);

  const docxBuffer = await buildApplyLoopDocxBuffer(parsed);
  assert.ok(Buffer.isBuffer(docxBuffer));
  assert.ok(docxBuffer.length > 3000);
  // Valid OOXML ZIP magic bytes "PK\x03\x04"
  assert.equal(docxBuffer[0], 0x50);
  assert.equal(docxBuffer[1], 0x4b);
});

test('Workshop auto-match and JD decomposition scores and ranks keywords cleanly', () => {
  const jd = `
Senior Compliance Manager - Remote
Required Qualifications:
- 5+ years of experience in Regulatory Compliance, Risk Assessment, and Internal Audit.
- Strong expertise with HIPAA, SOX, Internal Controls, Vendor Compliance, and Data Governance.
- Experience leading Compliance Monitoring, Policy Development, and Remediation programs.
- Familiarity with ISO 27001 and Third-Party Risk preferred.
Responsibilities:
- Lead monthly compliance audits and corrective action plans across cross-functional stakeholders.
- Develop compliance training and executive reporting dashboards.
`;

  const result = deterministicWorkshopAnalysis({
    company: 'HealthGuard Corp',
    position: 'Senior Compliance Manager',
    location: 'Remote',
    jobDescription: jd,
    clientProfile: {
      targetRoles: ['Senior Compliance Analyst', 'Compliance Program Manager'],
      workType: 'Remote, Hybrid',
      sponsorship: 'No',
      targetIndustries: 'Healthcare, auditing, risk management',
    },
    resumeText: SAMPLE_ORIGINAL_RESUME,
  });

  assert.ok(result.matchSummary.jobMatchScore >= 70);
  assert.ok(result.matchSummary.jdMatchScore >= 60);
  assert.ok(result.matchSummary.resumeSkillMatchScore >= 50);
  assert.ok(result.jdDecomposition.rankedKeywords.length >= 8);
  assert.equal(result.jdDecomposition.rankedKeywords[0].rank, 1);
  assert.ok(result.jdDecomposition.rankedKeywords.some((k) => k.inResume === true));
  assert.ok(result.jdDecomposition.rankedKeywords.some((k) => k.inResume === false));
});

test('Nit-picky Assumed-Declined Audit flags missing critical keywords and weak areas with truthful fixes', () => {
  const audit = runDeterministicNitPickyAudit({
    company: 'HealthGuard Corp',
    position: 'Senior GRC & SOX Compliance Manager',
    jobDescription:
      'Must have SOX, ISO 27001, NIST, Regulatory Compliance, Risk Assessment, Third-Party Risk, and Internal Controls.',
    tailoredResumeText: formatTemplateDataToPlainText(
      parseResumeTextToTemplate(SAMPLE_ORIGINAL_RESUME)
    ),
  });

  assert.equal(audit.assumedDeclinedMode, true);
  assert.ok(['Low', 'Medium', 'High'].includes(audit.rejectionRisk));
  assert.ok(audit.assumedRejectionReasons.length > 0);
  assert.ok(audit.nitPickyFindings.length > 0);
  assert.ok(audit.recommendations.length > 0);
  assert.ok(audit.atsScore >= 25 && audit.atsScore <= 100);
});

test('parseResumeTextToTemplate parses Title-Case Company – Title headers, Unicode spaces, single-line Education, and filters placeholder certifications', () => {
  const llmOutput = `TOLULOPE "TOLU" A. ODETOLA
tolulopeodetola16@gmail.com | https://www.linkedin.com/in/odetolatolulope/ | Saint Joseph, MI

SUMMARY
Artificial Intelligence Engineer with 6+ years of experience designing ML products.

TECHNICAL SKILLS
Programming & Querying: Python, C, C++, SQL, Bash

PROFESSIONAL EXPERIENCE
Cencora (Remote) – AI Developer
August\u202f2025\u202f–\u202fPresent
• Built enterprise data pipelines in Databricks.
• Led enterprise AI research initiatives.
Whirlpool Corporation – AI Engineer
August\u202f2022\u202f–\u202fJuly\u202f2025
• Led RMC machine-learning solution across 205,000+ dryers.
Tennessee Technological University – Artificial Intelligence Research Assistant
September\u202f2017\u202f–\u202fAugust\u202f2022
• Researched FPGA acceleration for deep-learning kernels.
Boston Scientific – Artificial Intelligence Engineering Intern
May\u202f2021\u202f–\u202fAugust\u202f2021
• Investigated ARIMA and DeepAR forecasting.
Venture Garden Group – Artificial Intelligence Engineer
January\u202f2016\u202f–\u202fAugust\u202f2017
• Created time-series forecasting models in Python.

EDUCATION
Tennessee Technological University – Ph.D. in Electrical and Computer Engineering
Tennessee Technological University – Master of Science in Electrical and Computer Engineering

CERTIFICATIONS
(Only those listed in the source resume; none are present.)`;

  const parsed = parseResumeTextToTemplate(llmOutput);

  assert.equal(parsed.location, 'Saint Joseph, MI');
  assert.equal(parsed.experience.length, 5);
  assert.deepEqual(
    parsed.experience.map((e) => e.company),
    [
      'Cencora',
      'Whirlpool Corporation',
      'Tennessee Technological University',
      'Boston Scientific',
      'Venture Garden Group',
    ]
  );
  assert.equal(parsed.experience[0].location, 'Remote');
  assert.equal(parsed.experience[0].title, 'AI Developer');
  assert.equal(parsed.experience[0].dates, 'August 2025 – Present');
  assert.equal(parsed.experience[1].title, 'AI Engineer');
  assert.equal(parsed.experience[1].dates, 'August 2022 – July 2025');
  assert.ok(!parsed.experience[0].bullets.join(' ').includes('Whirlpool'));
  assert.equal(parsed.education.length, 2);
  assert.equal(parsed.education[0].institution, 'Tennessee Technological University');
  assert.match(parsed.education[0].degree, /Ph\.D\./);
  assert.equal(parsed.certifications.length, 0);
});
