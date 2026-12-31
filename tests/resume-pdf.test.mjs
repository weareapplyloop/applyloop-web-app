import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResumeTextToTemplate } from '../src/lib/resumes/applyloopResumeTemplate.js';
import {
  buildApplyLoopPdfBuffer,
  formatCompanyPdfFileName,
  formatSubmissionPdfFileName,
} from '../src/lib/resumes/buildApplyLoopPdf.js';

test('PDF naming helpers enforce Client_Company.pdf for downloads and Company.pdf for folder/dashboards', () => {
  assert.equal(
    formatSubmissionPdfFileName('Cassey Paula', 'William Vaughn'),
    'Cassey_Paula_William_Vaughn.pdf'
  );
  assert.equal(formatCompanyPdfFileName('William Vaughn'), 'William_Vaughn.pdf');
});

test('parseResumeTextToTemplate ignores generic Client placeholder and keeps real resume name', () => {
  const parsed = parseResumeTextToTemplate('CASSEY PAULA\ncasseypaula2@gmail.com\nSUMMARY\nLeader.', {
    fullName: 'Client',
  });
  assert.equal(parsed.fullName, 'CASSEY PAULA');
});

test('buildApplyLoopPdfBuffer generates a valid multi-section ApplyLoop Master Template PDF', async () => {
  const sampleText = `
CASSEY PAULA
casseypaula2@gmail.com | +1 (917) 615-7103 | linkedin.com/in/casseypaula
Central Valley, NY

SUMMARY
Strategic Finance & Compliance leader with 8+ years driving governance, risk assessment, and operational excellence across healthcare organizations.

TECHNICAL SKILLS
- Governance & Compliance: HIPAA, SOC 2, Internal Audits, Risk Assessment
- Analytics & Tools: Excel, SQL, Power BI, Financial Modeling

PROFESSIONAL EXPERIENCE
WILLIAM VAUGHN HEALTH — Chicago, IL
Strategic Finance Manager | Jan 2022 – Present
- Directed $45M annual budgeting and forecasting across 4 business units.
- Reduced compliance audit findings by 38% through automated quarterly controls.

EDUCATION
New York University — New York, NY
B.S. in Finance | May 2017

CERTIFICATIONS
Certified Compliance & Ethics Professional (CCEP)
`;

  const parsed = parseResumeTextToTemplate(sampleText, { fullName: 'Cassey Paula' });
  const pdfBuffer = await buildApplyLoopPdfBuffer(parsed);

  assert.ok(Buffer.isBuffer(pdfBuffer), 'PDF output must be a Buffer');
  assert.ok(pdfBuffer.length > 1500, 'PDF buffer should contain rendered content');
  assert.equal(pdfBuffer.subarray(0, 5).toString('utf8'), '%PDF-', 'Must start with valid %PDF- header');
});
