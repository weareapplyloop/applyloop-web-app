import test from 'node:test';
import assert from 'node:assert/strict';
import { inferJobType } from '../src/lib/applications/inferJobType.js';

test('inferJobType respects explicit job_type first', () => {
  assert.equal(inferJobType({ job_type: 'Hybrid', location: 'Remote' }), 'Hybrid');
  assert.equal(inferJobType({ jobType: 'On-site', location: 'Chicago' }), 'On-site');
  assert.equal(inferJobType({ job_type: 'Remote', location: 'NYC' }), 'Remote');
});

test('inferJobType infers from location, JD, and preferences cleanly', () => {
  assert.equal(inferJobType({ location: 'Chicago, IL (Hybrid)' }), 'Hybrid');
  assert.equal(inferJobType({ location: 'Remote US' }), 'Remote');
  assert.equal(
    inferJobType({ location: 'Chicago', job_details: ['This is an on-site role in downtown Chicago.'] }),
    'On-site'
  );
  assert.equal(
    inferJobType({ location: 'Chicago', preferences: ['Remote, Hybrid', 'Full time'] }),
    'Hybrid'
  );
  assert.equal(inferJobType({ location: 'Chicago' }), '—');
});
