import {
  CLIENT_COUNTRY_OPTIONS,
  CLIENT_PRIMARY_MARKETS,
} from '../../shared/config/clientOnboardingQuestions.js';

const COUNTRY_ALIASES = {
  us: 'United States',
  usa: 'United States',
  'u.s.': 'United States',
  'u.s.a.': 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  britain: 'United Kingdom',
  'great britain': 'United Kingdom',
  england: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  ca: 'Canada',
  canada: 'Canada',
  au: 'Australia',
  aus: 'Australia',
  australia: 'Australia',
};

export function normalizeCountryName(value) {
  const cleaned = String(value || '').trim();
  if (!cleaned) return '';

  const lower = cleaned.toLowerCase();
  if (COUNTRY_ALIASES[lower]) {
    return COUNTRY_ALIASES[lower];
  }

  const exactMatch = CLIENT_COUNTRY_OPTIONS.find(
    (country) => country.toLowerCase() === lower
  );

  return exactMatch || cleaned;
}

export function normalizeTargetMarkets(rawValue, fallbackCountry = '') {
  const rawItems = Array.isArray(rawValue)
    ? rawValue
    : String(rawValue || '')
        .split(/[,;\n|]/)
        .map((item) => item.trim())
        .filter(Boolean);

  const normalized = [
    ...new Set(
      rawItems
        .map((item) => normalizeCountryName(item))
        .filter((country) => CLIENT_COUNTRY_OPTIONS.includes(country))
    ),
  ];

  if (normalized.length > 0) {
    return normalized;
  }

  const normalizedFallback = normalizeCountryName(fallbackCountry);
  if (normalizedFallback && CLIENT_COUNTRY_OPTIONS.includes(normalizedFallback)) {
    return [normalizedFallback];
  }

  return [];
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, embedded commas, and newlines.
 */
export function parseCsvRecords(csvText) {
  const input = String(csvText || '').replace(/^\uFEFF/, '');
  if (!input.trim()) {
    return [];
  }

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const nextChar = input[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field.trim());
      field = '';
    } else if (char === '\r' && nextChar === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (char === '\n' || char === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  const nonEmptyRows = rows.filter((cells) => cells.some((cell) => cell !== ''));
  if (nonEmptyRows.length < 2) {
    return [];
  }

  const headers = nonEmptyRows[0].map((header) => header.trim());

  return nonEmptyRows.slice(1).map((cells) => {
    const record = {};
    headers.forEach((header, index) => {
      if (header) {
        record[header] = cells[index] ?? '';
      }
    });
    return record;
  });
}

/**
 * Converts a Google Sheets share/edit URL into its CSV export endpoint.
 */
export function buildGoogleSheetCsvUrl(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }

  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    !parsed.hostname.endsWith('docs.google.com')
  ) {
    return null;
  }

  const sheetMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!sheetMatch) {
    return null;
  }

  const sheetId = sheetMatch[1];
  const gidFromQuery = parsed.searchParams.get('gid');
  const gidFromHash = (parsed.hash.match(/gid=(\d+)/) || [])[1];
  const gid = gidFromQuery || gidFromHash;

  const csvUrl = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
  csvUrl.searchParams.set('format', 'csv');
  if (gid) {
    csvUrl.searchParams.set('gid', gid);
  }

  return csvUrl.toString();
}

const HEADER_RULES = [
  { key: 'email', patterns: [/^email$/i, /email\s*address/i, /client\s*email/i] },
  { key: 'fullName', patterns: [/^full\s*name$/i, /^name$/i, /your\s*full\s*name/i, /first.*last\s*name/i] },
  { key: 'phone', patterns: [/phone/i, /mobile/i, /whatsapp/i, /telephone/i] },
  { key: 'currentLocation', patterns: [/current.*location/i, /where\s+are\s+you\s+currently/i, /city.*country/i, /^address$/i] },
  { key: 'primaryCountry', patterns: [/primary\s*(target\s*)?country/i, /^country$/i, /country\s*applying/i, /target\s*country/i] },
  { key: 'targetMarkets', patterns: [/target\s*markets?/i, /which\s*job\s*markets/i, /countries\s*to\s*apply/i, /markets/i] },
  { key: 'targetRoles', patterns: [/target\s*roles?/i, /job\s*titles?/i, /roles?\s*are\s*you\s*targeting/i, /desired\s*role/i] },
  { key: 'targetIndustries', patterns: [/industr/i] },
  { key: 'specialization', patterns: [/speciali[sz]ation/i, /niche/i, /focus\s*area/i] },
  { key: 'preferredLocations', patterns: [/where\s+would\s+you\s+like\s+to\s+work/i, /preferred\s*location/i, /target\s*cit/i] },
  { key: 'workArrangement', patterns: [/work\s*arrangement/i, /remote.*hybrid/i, /work\s*mode/i, /work\s*type/i] },
  { key: 'employmentType', patterns: [/employment\s*type/i, /full.?time.*part.?time/i, /job\s*type/i] },
  { key: 'salaryExpectation', patterns: [/salary/i, /compensation/i, /pay\s*range/i] },
  { key: 'usWorkAuthorization', patterns: [/u\.?s\.?\s*work\s*auth/i, /us\s*visa/i] },
  { key: 'usPreferredStates', patterns: [/u\.?s\.?\s*(preferred\s*)?states/i] },
  { key: 'usEeoVeteran', patterns: [/veteran/i] },
  { key: 'usEeoDisability', patterns: [/disability/i] },
  { key: 'ukRightToWork', patterns: [/u\.?k\.?\s*right\s*to\s*work/i, /uk\s*visa/i] },
  { key: 'ukNoticePeriod', patterns: [/u\.?k\.?\s*notice\s*period/i] },
  { key: 'ukPreferredRegions', patterns: [/u\.?k\.?\s*(preferred\s*)?(regions|cities)/i] },
  { key: 'caWorkAuthorization', patterns: [/canad(a|ian)\s*work\s*auth/i, /pgwp/i] },
  { key: 'caBilingualFrench', patterns: [/french/i, /bilingual/i] },
  { key: 'caPreferredProvinces', patterns: [/province/i] },
  { key: 'auWorkRights', patterns: [/austral(ia|ian)\s*work/i, /working\s*rights/i] },
  { key: 'auNoticePeriod', patterns: [/austral(ia|ian)\s*notice/i, /^notice\s*period$/i] },
  { key: 'auPreferredStates', patterns: [/austral(ia|ian)\s*(preferred\s*)?states/i] },
  { key: 'intlRelocationReadiness', patterns: [/relocat/i] },
  { key: 'workAuthorization', patterns: [/work\s*authori[sz]ation/i, /visa\s*status/i, /right\s*to\s*work/i] },
  { key: 'sponsorship', patterns: [/sponsor/i] },
  { key: 'yearsExperience', patterns: [/years?\s*(of\s*)?(relevant\s*)?experience/i, /experience\s*level/i] },
  { key: 'linkedinUrl', patterns: [/linkedin/i] },
  { key: 'portfolioUrl', patterns: [/portfolio/i, /website/i, /github/i] },
  { key: 'additionalPreferences', patterns: [/additional/i, /anything\s*else/i, /notes/i, /comments/i] },
];

/**
 * Maps an arbitrary Google Form submission or Google Sheet row object into
 * normalized ApplyLoop client onboarding answers.
 */
export function mapExternalOnboardingRow(rawRow = {}) {
  const answers = {};
  let email = '';

  Object.entries(rawRow || {}).forEach(([rawKey, rawVal]) => {
    const key = String(rawKey || '').trim();
    const value =
      Array.isArray(rawVal)
        ? rawVal.map((item) => String(item || '').trim()).filter(Boolean).join(', ')
        : String(rawVal ?? '').trim();

    if (!key || !value) {
      return;
    }

    // Direct exact match for already-normalized camelCase keys
    if (key === 'email') {
      email = value.toLowerCase();
      return;
    }

    const directRule = HEADER_RULES.find((rule) => rule.key === key);
    const matchedRule =
      directRule ||
      HEADER_RULES.find((rule) => rule.patterns.some((pattern) => pattern.test(key)));

    if (!matchedRule) {
      return;
    }

    if (matchedRule.key === 'email') {
      email = value.toLowerCase();
      return;
    }

    if (!answers[matchedRule.key]) {
      answers[matchedRule.key] = value;
    }
  });

  const primaryCountry = normalizeCountryName(
    answers.primaryCountry ||
      (answers.usWorkAuthorization ? 'United States' : '') ||
      (answers.ukRightToWork ? 'United Kingdom' : '') ||
      (answers.caWorkAuthorization ? 'Canada' : '') ||
      (answers.auWorkRights ? 'Australia' : '')
  );

  if (primaryCountry) {
    answers.primaryCountry = primaryCountry;
  }

  const targetMarkets = normalizeTargetMarkets(answers.targetMarkets, primaryCountry);
  if (targetMarkets.length > 0) {
    answers.targetMarkets = targetMarkets;
    if (!answers.primaryCountry) {
      answers.primaryCountry = targetMarkets[0];
    }
  } else if (primaryCountry && CLIENT_PRIMARY_MARKETS.includes(primaryCountry)) {
    answers.targetMarkets = [primaryCountry];
  }

  // Synthesize workAuthorization summary if country-specific auth was provided
  if (!answers.workAuthorization) {
    const countryAuth =
      answers.usWorkAuthorization ||
      answers.ukRightToWork ||
      answers.caWorkAuthorization ||
      answers.auWorkRights;
    if (countryAuth) {
      answers.workAuthorization = primaryCountry
        ? `${primaryCountry}: ${countryAuth}`
        : countryAuth;
    }
  }

  // Synthesize preferredLocations if country-specific preferred region was provided
  if (!answers.preferredLocations) {
    const region =
      answers.usPreferredStates ||
      answers.ukPreferredRegions ||
      answers.caPreferredProvinces ||
      answers.auPreferredStates;
    if (region) {
      answers.preferredLocations = region;
    }
  }

  return {
    email,
    answers,
  };
}
