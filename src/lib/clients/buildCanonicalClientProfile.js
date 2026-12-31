import { CLIENT_TARGET_MARKETS } from '../../shared/config/clientOnboardingQuestions.js';

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const text = cleanText(value);
    if (text) return text;
  }
  return '';
}

export function parseFlexibleList(value) {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value.map((item) => cleanText(item)).filter(Boolean)
      ),
    ];
  }

  const raw = cleanText(value);
  if (!raw) return [];

  // Handle bulleted lists like "- Role A - Role B -- Role C"
  if (/^\s*-\s+/.test(raw) && raw.includes(' - ')) {
    return [
      ...new Set(
        raw
          .split(/\s*-{1,2}\s+/)
          .map((item) => item.replace(/^[-•*\s]+/, '').trim())
          .filter(Boolean)
      ),
    ];
  }

  return [
    ...new Set(
      raw
        .split(/[\n,;]+/)
        .map((item) => item.replace(/^[-•*\s]+/, '').trim())
        .filter(Boolean)
    ),
  ];
}

const US_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC',
]);

export function inferStateFromAddress(address) {
  const text = cleanText(address);
  if (!text) return '';

  // Match ", NY 10917" or "MI USA 49085" or ", TX. 77362" or ", Arkansas. 72713"
  const codeMatch = text.match(
    /(?:,|\s)([A-Z]{2})(?:\.|\s+USA|\s+\d{5}\b|\s*$)/
  );
  if (codeMatch && US_STATE_CODES.has(codeMatch[1])) {
    return codeMatch[1];
  }

  const namedStateMatch = text.match(
    /\b(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|Ontario|Quebec|British Columbia|Alberta|Manitoba|New South Wales|Victoria|Queensland)\b/i
  );
  if (namedStateMatch) {
    return namedStateMatch[1];
  }

  return '';
}

export function extractTargetRoles(answers = {}) {
  if (Array.isArray(answers.settingsJobs) && answers.settingsJobs.length > 0) {
    return answers.settingsJobs
      .map((job) => (typeof job === 'string' ? cleanText(job) : cleanText(job?.title)))
      .filter(Boolean);
  }

  return parseFlexibleList(answers.targetRoles);
}

function resolveWorkAuthorization(answers = {}) {
  const candidates = [
    answers.settingsAuthorizedToWork,
    answers.usWorkAuthorization,
    answers.ukWorkAuthorization,
    answers.canadaWorkAuthorization,
    answers.australiaWorkAuthorization,
    answers.otherWorkAuthorization,
    answers.workAuthorization,
  ]
    .map(cleanText)
    .filter(Boolean);

  if (candidates.length === 0) return '';

  // Prefer the most specific value (avoid generic "No sponsorship needed" if a concrete status like Green Card exists)
  const specific = candidates.find(
    (item) => !/^no sponsorship needed$/i.test(item)
  );
  return specific || candidates[0];
}

function resolveTargetMarkets(answers = {}, country = '') {
  if (Array.isArray(answers.targetMarkets) && answers.targetMarkets.length > 0) {
    return [
      ...new Set(answers.targetMarkets.map(cleanText).filter(Boolean)),
    ];
  }
  const fromList = parseFlexibleList(answers.targetMarkets);
  if (fromList.length > 0) return fromList;
  if (country && CLIENT_TARGET_MARKETS.includes(country)) {
    return [country];
  }
  return [];
}

function getLatestTimestamp(...timestamps) {
  let latestMs = 0;
  let latestIso = null;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = ts;
    }
  }
  return latestIso;
}

/**
 * Resolves the complete, canonical view of a client by combining live `profiles`,
 * live `clients`, and `client_onboarding_forms.answers` with live fields always
 * taking precedence over older onboarding defaults while falling back cleanly so
 * no collected client data is ever lost or shown as "Not provided".
 */
export function resolveCanonicalClientProfile({
  profile = {},
  client = {},
  onboarding = {},
} = {}) {
  const answers = onboarding?.answers || {};

  const fullName = firstNonEmpty(
    profile?.full_name,
    answers.fullName
  );

  const email = firstNonEmpty(profile?.email, answers.email);
  const phone = firstNonEmpty(profile?.phone, answers.phone);
  const country = firstNonEmpty(profile?.country, answers.primaryCountry, answers.country);
  const timezone = firstNonEmpty(profile?.timezone, answers.timezone);

  const currentLocation = firstNonEmpty(
    client?.address,
    answers.currentLocation,
    answers.address
  );

  const state = firstNonEmpty(
    client?.state_province,
    answers.state,
    answers.stateProvince,
    answers.usPreferredStates,
    inferStateFromAddress(currentLocation)
  );

  const gender = firstNonEmpty(client?.gender, answers.gender);
  const disability = firstNonEmpty(
    client?.disability,
    answers.disability,
    answers.usEeoDisability
  );
  const veteran = firstNonEmpty(
    client?.veteran,
    answers.veteran,
    answers.usEeoVeteran
  );
  const ethnicity = firstNonEmpty(answers.ethnicity, answers.race);
  const dateOfBirth = firstNonEmpty(answers.dateOfBirth, answers.dob);

  const targetMarkets = resolveTargetMarkets(answers, country);
  const targetRoles = extractTargetRoles(answers);

  const targetIndustries = firstNonEmpty(
    answers.settingsIndustry,
    answers.targetIndustries
  );
  const specialization = firstNonEmpty(
    answers.settingsSpecialization,
    answers.specialization
  );
  const workType = firstNonEmpty(
    answers.settingsWorkType,
    answers.workArrangement
  );
  const employmentType = firstNonEmpty(
    answers.employmentType,
    answers.settingsSchedule
  );
  const schedule = firstNonEmpty(
    answers.settingsSchedule,
    answers.workSchedule,
    answers.employmentType
  );
  const duration = firstNonEmpty(
    answers.settingsDuration,
    answers.preferredDuration,
    answers.duration
  );

  const preferredLocations = parseFlexibleList(
    answers.settingsLocations ?? answers.preferredLocations
  );

  const salaryExpectation = firstNonEmpty(answers.salaryExpectation);
  const workAuthorization = resolveWorkAuthorization(answers);
  const sponsorship = firstNonEmpty(
    answers.settingsRequireSponsorship,
    answers.sponsorship
  );
  const yearsExperience = firstNonEmpty(answers.yearsExperience);
  const seniorityLevel = firstNonEmpty(answers.seniorityLevel);
  const resumeTailoringStyle = firstNonEmpty(answers.resumeTailoringStyle);

  const excludedCompanies = parseFlexibleList(
    answers.settingsExcludedCompanies ?? answers.excludedCompanies
  );
  const priorityCompanies = parseFlexibleList(
    answers.settingsPriorityCompanies ?? answers.priorityCompanies
  );

  const linkedinUrl = firstNonEmpty(client?.linkedin_url, answers.linkedinUrl);
  const portfolioUrl = firstNonEmpty(client?.portfolio_url, answers.portfolioUrl);
  const additionalPreferences = firstNonEmpty(answers.additionalPreferences);

  const mainFolderUrl = cleanText(client?.main_folder_url);
  const resumeFolderUrl = cleanText(client?.resume_folder_url);
  const trackingSheetUrl = cleanText(client?.tracking_sheet_url);
  const tailoredResumeUrl = cleanText(client?.tailored_resume_url);
  const resumeDriveLink = cleanText(answers.resumeDriveLink);

  const lastUpdatedAt = getLatestTimestamp(
    profile?.updated_at,
    client?.updated_at,
    onboarding?.updated_at,
    onboarding?.last_saved_at,
    onboarding?.submitted_at
  );

  return {
    fullName,
    email,
    phone,
    country,
    timezone,
    state,
    gender,
    disability,
    veteran,
    ethnicity,
    dateOfBirth,
    currentLocation,
    targetMarkets,
    targetRoles,
    targetIndustries,
    specialization,
    workType,
    employmentType,
    schedule,
    duration,
    preferredLocations,
    salaryExpectation,
    workAuthorization,
    sponsorship,
    yearsExperience,
    seniorityLevel,
    resumeTailoringStyle,
    excludedCompanies,
    priorityCompanies,
    linkedinUrl,
    portfolioUrl,
    additionalPreferences,
    mainFolderUrl,
    resumeFolderUrl,
    trackingSheetUrl,
    tailoredResumeUrl,
    resumeDriveLink,
    hasResume: Boolean(
      client?.resume_path ||
        client?.tailored_resume_path ||
        tailoredResumeUrl ||
        resumeDriveLink
    ),
    hasOriginalResume: Boolean(client?.resume_path),
    hasTailoredResume: Boolean(
      client?.tailored_resume_path ||
        client?.tailored_resume_text ||
        tailoredResumeUrl
    ),
    onboardingStatus: onboarding?.status || (Object.keys(answers).length > 0 ? 'submitted' : 'not_started'),
    lastUpdatedAt,
  };
}
