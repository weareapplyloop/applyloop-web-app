import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getCountrySpecificQuestions,
  getOnboardingQuestionsForAnswers,
} from '../src/shared/config/clientOnboardingQuestions.js';
import {
  buildGoogleSheetCsvUrl,
  mapExternalOnboardingRow,
  parseCsvRecords,
} from '../src/lib/onboarding/parseExternalOnboarding.js';

test('country-specific onboarding branches cleanly for US, UK, Canada, Australia, and Other', () => {
  const usIds = getCountrySpecificQuestions('United States').map((q) => q.id);
  assert.ok(usIds.includes('usWorkAuthorization'));
  assert.ok(usIds.includes('usEeoVeteran'));

  const ukIds = getCountrySpecificQuestions('United Kingdom').map((q) => q.id);
  assert.ok(ukIds.includes('ukRightToWork'));
  assert.ok(ukIds.includes('ukNoticePeriod'));

  const caIds = getCountrySpecificQuestions('Canada').map((q) => q.id);
  assert.ok(caIds.includes('caWorkAuthorization'));
  assert.ok(caIds.includes('caBilingualFrench'));

  const auIds = getCountrySpecificQuestions('Australia').map((q) => q.id);
  assert.ok(auIds.includes('auWorkRights'));

  const deIds = getCountrySpecificQuestions('Germany').map((q) => q.id);
  assert.ok(deIds.includes('intlRelocationReadiness'));

  const fullUk = getOnboardingQuestionsForAnswers({ primaryCountry: 'United Kingdom' });
  assert.ok(fullUk.some((q) => q.id === 'ukRightToWork'));
  assert.ok(!fullUk.some((q) => q.id === 'usWorkAuthorization'));
});

test('buildGoogleSheetCsvUrl converts standard Google Sheet URLs with gid', () => {
  const url = buildGoogleSheetCsvUrl(
    'https://docs.google.com/spreadsheets/d/1AbC_dEf12345/edit#gid=987654'
  );
  assert.equal(
    url,
    'https://docs.google.com/spreadsheets/d/1AbC_dEf12345/export?format=csv&gid=987654'
  );
  assert.equal(buildGoogleSheetCsvUrl('https://evil.example.com/spreadsheets/d/123'), null);
});

test('parseCsvRecords handles quoted commas and maps Google Form headers', () => {
  const csv = [
    'Email Address,Full Name,Primary Country,Target Roles,UK Right to Work,Expected Salary',
    'ada@example.com,"Ada Lovelace",UK,"Data Analyst, Product Analyst",Skilled Worker Visa (Current),"£65,000 - £80,000"',
  ].join('\n');

  const records = parseCsvRecords(csv);
  assert.equal(records.length, 1);

  const mapped = mapExternalOnboardingRow(records[0]);
  assert.equal(mapped.email, 'ada@example.com');
  assert.equal(mapped.answers.fullName, 'Ada Lovelace');
  assert.equal(mapped.answers.primaryCountry, 'United Kingdom');
  assert.deepEqual(mapped.answers.targetMarkets, ['United Kingdom']);
  assert.equal(mapped.answers.ukRightToWork, 'Skilled Worker Visa (Current)');
  assert.equal(mapped.answers.workAuthorization, 'United Kingdom: Skilled Worker Visa (Current)');
});
