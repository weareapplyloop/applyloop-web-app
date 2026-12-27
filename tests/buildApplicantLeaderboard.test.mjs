import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApplicantLeaderboard,
} from '../src/lib/applicants/buildApplicantLeaderboard.js';

const applicant = (id, availability = 'available') => ({
  id: `applicant-${id}`,
  user_id: `user-${id}`,
  availability,
});

const profile = (id, name, status = 'active') => ({
  id: `user-${id}`,
  full_name: name,
  account_status: status,
});

const performance = (id, rate, total) => ({
  applicant_id: `applicant-${id}`,
  completion_rate: rate,
  completed_tasks: total,
});

const interview = (id, count) => ({
  created_by: `user-${id}`,
  interviews: count,
});

test('empty input produces an empty leaderboard', () => {
  assert.deepEqual(buildApplicantLeaderboard(), []);
});

test('missing interviews and zero applications produce 0% conversion', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1)],
    profiles: [profile(1, 'Alice')],
    performanceRows: [performance(1, 40, 0)],
  });

  assert.deepEqual(result, [{
    applicantId: 'applicant-1',
    name: 'Alice',
    completionRate: 40,
    interviewConversion: 0,
    position: 1,
  }]);
});

test('calculates and rounds interview conversion', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1)],
    profiles: [profile(1, 'Alice')],
    performanceRows: [performance(1, '70', '30')],
    interviewRows: [interview(1, '7')],
  });

  assert.equal(result[0].interviewConversion, 23.3);
  assert.equal(result[0].completionRate, 70);
});

test('excludes inactive applicants and inactive or missing profiles', () => {
  const result = buildApplicantLeaderboard({
    applicants: [
      applicant(1),
      applicant(2, 'inactive'),
      applicant(3),
      applicant(4),
    ],
    profiles: [
      profile(1, 'Alice'),
      profile(2, 'Ben'),
      profile(3, 'Cara', 'suspended'),
    ],
  });

  assert.deepEqual(result.map((row) => row.name), ['Alice']);
});

test('completion rate takes priority over interview conversion', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1), applicant(2)],
    profiles: [profile(1, 'Alice'), profile(2, 'Ben')],
    performanceRows: [
      performance(1, 90, 100),
      performance(2, 80, 100),
    ],
    interviewRows: [interview(1, 1), interview(2, 50)],
  });

  assert.deepEqual(result.map((row) => row.name), ['Alice', 'Ben']);
});

test('interview conversion breaks completion-rate ties', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1), applicant(2)],
    profiles: [profile(1, 'Alice'), profile(2, 'Ben')],
    performanceRows: [
      performance(1, 80, 100),
      performance(2, 80, 100),
    ],
    interviewRows: [interview(1, 5), interview(2, 15)],
  });

  assert.deepEqual(result.map((row) => row.name), ['Ben', 'Alice']);
});

test('alphabetical names break remaining ties and positions are sequential', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1), applicant(2), applicant(3)],
    profiles: [
      profile(1, 'Zara'),
      profile(2, 'Alice'),
      profile(3, 'Ben'),
    ],
    performanceRows: [
      performance(1, 80, 20),
      performance(2, 80, 20),
      performance(3, 80, 20),
    ],
    interviewRows: [
      interview(1, 2),
      interview(2, 2),
      interview(3, 2),
    ],
  });

  assert.deepEqual(
    result.map((row) => [row.name, row.position]),
    [['Alice', 1], ['Ben', 2], ['Zara', 3]]
  );
});

test('rounded conversion values are used for tie-breaking', () => {
  const result = buildApplicantLeaderboard({
    applicants: [applicant(1), applicant(2)],
    profiles: [profile(1, 'Zara'), profile(2, 'Alice')],
    performanceRows: [
      performance(1, 80, 10000),
      performance(2, 80, 10000),
    ],
    interviewRows: [interview(1, 1)],
  });

  assert.deepEqual(
    result.map((row) => row.name),
    ['Alice', 'Zara']
  );
});
