import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canOpenNewTab,
  canSelectClientProfile,
  getActiveProfileIds,
} from '../src/lib/workshop/workshopTabs.js';

test('workshopTabs allows multiple concurrent job tabs on the same client profile without using extra profile slots', () => {
  const tabs = [
    { id: 't1', clientId: 'c1' },
    { id: 't2', clientId: 'c1' },
    { id: 't3', clientId: 'c2' },
    { id: 't4', clientId: 'c3' },
  ];

  assert.deepEqual(getActiveProfileIds(tabs), ['c1', 'c2', 'c3']);

  // Adding a 3rd job tab for already-open profile c1 is ALLOWED even when 3/3 profiles are open!
  const sameProfileCheck = canSelectClientProfile({
    tabs: [...tabs, { id: 't5', clientId: '' }],
    tabId: 't5',
    candidateClientId: 'c1',
    maxProfiles: 3,
  });
  assert.equal(sameProfileCheck.allowed, true);

  // Selecting a 4th distinct profile c4 is BLOCKED when maxProfiles = 3!
  const newProfileBlocked = canSelectClientProfile({
    tabs: [...tabs, { id: 't5', clientId: '' }],
    tabId: 't5',
    candidateClientId: 'c4',
    maxProfiles: 3,
  });
  assert.equal(newProfileBlocked.allowed, false);
  assert.match(newProfileBlocked.reason, /Maximum of 3 concurrent client profiles/);
});

test('workshopTabs allows switching the sole tab of a profile to a different profile and enforces max total tabs', () => {
  const tabs = [
    { id: 't1', clientId: 'c1' },
    { id: 't2', clientId: 'c2' },
    { id: 't3', clientId: 'c3' },
  ];

  // Switching t3 from c3 to c4 keeps distinct count at 3 -> ALLOWED
  const swapCheck = canSelectClientProfile({
    tabs,
    tabId: 't3',
    candidateClientId: 'c4',
    maxProfiles: 3,
  });
  assert.equal(swapCheck.allowed, true);

  // Opening a tab beyond maxTabs is BLOCKED
  const eightTabs = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, clientId: 'c1' }));
  const overCap = canOpenNewTab({ tabs: eightTabs, sameProfileClientId: 'c1', maxProfiles: 3, maxTabs: 8 });
  assert.equal(overCap.allowed, false);
});
