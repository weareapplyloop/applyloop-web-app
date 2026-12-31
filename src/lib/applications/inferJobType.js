/**
 * Deterministically resolve a job's work arrangement ("Remote", "Hybrid", "On-site")
 * from explicit job_type, location, job_details, or preferences.
 */
export function normalizeJobTypeLabel(raw = '') {
  const value = String(raw || '').trim();
  if (!value) return '';
  const hasRemote = /\bremote\b/i.test(value);
  const hasHybrid = /\bhybrid\b/i.test(value);
  const hasOnsite = /\b(on[\s-]?site|onsite|in[\s-]?office|in[\s-]?person)\b/i.test(value);

  if (hasHybrid && !hasRemote && !hasOnsite) return 'Hybrid';
  if (hasRemote && !hasHybrid && !hasOnsite) return 'Remote';
  if (hasOnsite && !hasRemote && !hasHybrid) return 'On-site';
  if (hasHybrid) return 'Hybrid';
  if (hasRemote) return 'Remote';
  if (hasOnsite) return 'On-site';
  return '';
}

export function inferJobType(application = {}) {
  const explicit = normalizeJobTypeLabel(
    application.jobType || application.job_type || ''
  );
  if (explicit) return explicit;

  const fromLocation = normalizeJobTypeLabel(application.location || '');
  if (fromLocation) return fromLocation;

  const details = Array.isArray(application.jobDetails || application.job_details)
    ? (application.jobDetails || application.job_details).join('\n')
    : String(application.jobDetails || application.job_details || '');
  if (details) {
    // Prefer explicit work-mode phrasing in the first 1,500 chars of the JD
    const snippet = details.slice(0, 1500);
    if (/\bhybrid\b/i.test(snippet)) return 'Hybrid';
    if (/\b(fully\s+remote|100%\s+remote|remote\s+(position|role|work|job|opportunity)|work\s+from\s+home)\b/i.test(snippet)) {
      return 'Remote';
    }
    if (/\b(on[\s-]?site|onsite|in[\s-]?office)\b/i.test(snippet)) return 'On-site';
    if (/\bremote\b/i.test(snippet)) return 'Remote';
  }

  const prefs = Array.isArray(application.preferences) ? application.preferences : [];
  for (const pref of prefs) {
    const label = normalizeJobTypeLabel(pref);
    if (label) return label;
  }

  return '—';
}
