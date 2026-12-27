import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGeneratedResumeFacts, applyGeneratedResumeFactsPolicy } from '../src/lib/ai/validateGeneratedResumeFacts.js';

const check = (source, generated) => validateGeneratedResumeFacts({
  sourceResumeText: source,
  generatedResumeText: generated,
});

function types(result) {
  return result.issues.map(({ type }) => type);
}

test('does not flag explicitly supported facts', () => {
  const result = check(
    'Alex Morgan | alex@example.com | +1 (555) 123-4567 | https://github.com/alex | 2022-2024 | 30%',
    'alex@example.com | +1-555-123-4567 | github.com/alex | 2022-2024 | 30%'
  );
  assert.deepEqual(result.issues, []);
  assert.equal(result.requiresHumanReview, true);
});

test('flags invented email', () => {
  assert.deepEqual(types(check('Alex Morgan', 'Email: alex@example.com')), ['email']);
});

test('flags invented social profile while normalizing URLs', () => {
  assert.deepEqual(types(check('Alex Morgan', 'linkedin.com/in/alex-morgan')), ['url']);
});

test('flags invented phone number', () => {
  assert.deepEqual(types(check('Alex Morgan', 'Phone: +1-555-123-4567')), ['phone']);
});

test('flags unsupported percentage', () => {
  assert.deepEqual(types(check('Improved speed by 30%', 'Improved speed by 45%')), ['percentage']);
});

test('flags unsupported dates without mistaking a date range for a phone number', () => {
  assert.deepEqual(types(check('Worked from 2021 to 2023', 'Worked 2020-2024')), ['year', 'year']);
});

test('deduplicates repeated unsupported facts', () => {
  assert.deepEqual(types(check('No email provided', 'a@example.com a@example.com')), ['email']);
});

test('rejects absent input instead of calling it verified', () => {
  assert.throws(() => check('', 'Alex Morgan'), /Source resume text is required/);
  assert.throws(() => check('Alex Morgan', ''), /Generated resume text is required/);
});

test('does not claim semantic factual verification for a matching number', () => {
  const result = check('Loading speed improved 30%', 'Loading time reduced 30%');
  assert.equal(result.hasPotentialFabrications, false);
  assert.equal(result.requiresHumanReview, true);
});

test('report mode returns findings', () => {
  const result = applyGeneratedResumeFactsPolicy({
    sourceResumeText: 'Alex Morgan',
    generatedResumeText: 'Alex Morgan test@example.com',
    mode: 'report',
  });
  assert.deepEqual(result.issues.map(x => x.type), ['email']);
});

test('enforce mode blocks unsupported facts', () => {
  assert.throws(() => applyGeneratedResumeFactsPolicy({
    sourceResumeText: 'Alex Morgan',
    generatedResumeText: 'Alex Morgan test@example.com',
  }), error => {
    assert.equal(error.statusCode, 422);
    assert.equal(error.code, 'UNSUPPORTED_RESUME_FACTS');
    return true;
  });
});

test('enforce mode allows facts it can check', () => {
  const result = applyGeneratedResumeFactsPolicy({
    sourceResumeText: 'Alex Morgan 30%',
    generatedResumeText: 'Alex Morgan 30%',
  });
  assert.equal(result.hasPotentialFabrications, false);
  assert.equal(result.requiresHumanReview, true);
});

test('unknown validation modes are rejected', () => {
  assert.throws(() => applyGeneratedResumeFactsPolicy({
    sourceResumeText: 'Alex',
    generatedResumeText: 'Alex',
    mode: 'disabled',
  }), /Unsupported factual-validation mode/);
});
