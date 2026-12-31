/**
 * Pure helper utilities for ApplyLoop's Multi-Tab Concurrent Workshop.
 * Enforces the maximum number of distinct client profiles open simultaneously
 * while allowing multiple concurrent job tabs on the same client profile.
 */

export const DEFAULT_MAX_CONCURRENT_PROFILES = 3;
export const DEFAULT_MAX_OPEN_TABS = 8;

export function getActiveProfileIds(tabs = []) {
  const set = new Set();
  for (const tab of tabs) {
    if (tab?.clientId) {
      set.add(String(tab.clientId));
    }
  }
  return Array.from(set);
}

/**
 * Checks whether assigning `candidateClientId` to `tabId` respects `maxProfiles`.
 * - Selecting an already-open profile is ALWAYS allowed (same profile, new job).
 * - Replacing the only tab of an existing profile with a new profile is ALWAYS allowed (count stays the same).
 * - Selecting a brand-new distinct profile when distinct profiles >= maxProfiles is blocked.
 */
export function canSelectClientProfile({
  tabs = [],
  tabId = '',
  candidateClientId = '',
  maxProfiles = DEFAULT_MAX_CONCURRENT_PROFILES,
}) {
  const nextId = String(candidateClientId || '').trim();
  if (!nextId) return { allowed: true, activeProfileCount: getActiveProfileIds(tabs).length };

  const otherProfileIds = new Set();
  for (const tab of tabs) {
    if (tab.id !== tabId && tab.clientId) {
      otherProfileIds.add(String(tab.clientId));
    }
  }

  if (otherProfileIds.has(nextId)) {
    return { allowed: true, activeProfileCount: otherProfileIds.size };
  }

  if (otherProfileIds.size >= maxProfiles) {
    return {
      allowed: false,
      activeProfileCount: otherProfileIds.size,
      reason: `Maximum of ${maxProfiles} concurrent client profile${maxProfiles === 1 ? '' : 's'} reached. Close a profile tab or open another job tab for an already-open profile.`,
    };
  }

  return { allowed: true, activeProfileCount: otherProfileIds.size + 1 };
}

export function canOpenNewTab({
  tabs = [],
  sameProfileClientId = '',
  maxProfiles = DEFAULT_MAX_CONCURRENT_PROFILES,
  maxTabs = DEFAULT_MAX_OPEN_TABS,
}) {
  if (tabs.length >= maxTabs) {
    return {
      allowed: false,
      reason: `Maximum of ${maxTabs} open Workshop tabs reached. Close a completed tab first.`,
    };
  }

  if (sameProfileClientId) {
    return { allowed: true };
  }

  // Opening a fresh unassigned tab is allowed as long as we haven't already exceeded maxProfiles
  // OR if the user wants to pick one of the already-open profiles. Warn if profile slots are full.
  const activeProfiles = getActiveProfileIds(tabs);
  const unassignedTabs = tabs.filter((t) => !t.clientId).length;

  if (activeProfiles.length >= maxProfiles && unassignedTabs >= 1) {
    return {
      allowed: false,
      reason: `You already have ${maxProfiles}/${maxProfiles} client profiles open. Use "+ New Job (Same Profile)" or close a profile tab first.`,
    };
  }

  return { allowed: true };
}
