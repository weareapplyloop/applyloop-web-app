import { CLIENT_PLANS } from '../../shared/config/clientPlans.js';
import {
  mapExternalOnboardingRow,
  parseCsvRecords,
} from '../onboarding/parseExternalOnboarding.js';

const EMPTY_MARKERS = new Set(['', 'n/a', 'na', 'none', 'nil', '-', '--', '#value!', '#n/a', '#ref!', 'select pricing']);

function cleanCell(value) {
  const text = String(value ?? '').trim();
  if (EMPTY_MARKERS.has(text.toLowerCase())) {
    return '';
  }
  return text;
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function detectPlanFromText(pricingText = '', durationText = '') {
  const combined = `${pricingText} ${durationText}`.toLowerCase();
  if (combined.includes('quarter') || combined.includes('3 month') || combined.includes('750')) {
    return 'quarterly';
  }
  if (combined.includes('premium') || combined.includes('250') || combined.includes('300')) {
    return 'premium';
  }
  if (combined.includes('basic') || combined.includes('150') || combined.includes('100')) {
    return 'basic';
  }
  if (combined.includes('standard') || combined.includes('200')) {
    return 'standard';
  }
  return 'standard';
}

/**
 * Splits a single line of TSV (Google Sheets copy-paste) or CSV into cells.
 */
export function splitRowCells(rawLine) {
  const line = String(rawLine || '').replace(/\r?\n$/, '');
  if (!line.trim()) return [];

  // Google Sheets clipboard copy uses TAB separators
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim());
  }

  // Fallback RFC-4180 single-row CSV split
  const cells = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(field.trim());
      field = '';
    } else {
      field += ch;
    }
  }
  cells.push(field.trim());
  return cells;
}

/**
 * Parses a positional (headerless) ApplyLoop Google Sheet row such as one copied
 * straight out of the client intake sheet.
 */
export function parsePositionalApplyLoopRow(cells = []) {
  const c = (idx) => cleanCell(cells[idx]);

  // Detect email (standard col 1, or first cell looking like an email)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emailIndex = emailRegex.test(c(1))
    ? 1
    : cells.findIndex((val) => emailRegex.test(cleanCell(val)));

  const email = emailIndex >= 0 ? cleanCell(cells[emailIndex]).toLowerCase() : '';
  const offset = emailIndex >= 0 ? emailIndex - 1 : 0;
  const col = (idx) => cleanCell(cells[idx + offset]);

  const fullName = col(2);
  const gender = col(3);
  const targetRolesRaw = col(37) || col(4);
  const primaryField = col(5);
  const targetIndustries = col(6) || primaryField;
  const phone = col(7);
  const currentLocation = col(8);
  const ethnicity = col(10);
  const veteran = col(11);
  const disability = col(12);
  const excludedCompanies = col(14);
  const portfolioCandidate = col(15);
  const sponsorship = col(16);
  const linkedinCandidate = col(18);
  const priorityCompanies = col(19);
  const salaryExpectation = col(21);
  const workArrangement = col(22) || col(38);
  const employmentType = col(23);
  const preferredLocations = col(24) || col(38);
  const durationText = col(25);
  const resumeDriveLink = isHttpUrl(col(29)) ? col(29) : '';
  const additionalNotes = col(31);
  const yearsExperience = col(32);
  const resumeTailoringStyle = col(33);
  const dateOfBirth = col(34);
  const workAuthorization = col(35);
  const seniorityLevel = col(39);

  // Extract Google Drive folders & Google Sheet artifact URLs cleanly
  let mainFolderUrl = isHttpUrl(col(42)) ? col(42) : '';
  let trackingSheetUrl = isHttpUrl(col(43)) ? col(43) : '';
  let resumeFolderUrl = isHttpUrl(col(44)) ? col(44) : '';

  // Also scan any URL cells in case columns shifted slightly
  const driveFolders = [];
  let detectedSheet = '';
  let detectedLinkedin = isHttpUrl(linkedinCandidate) ? linkedinCandidate : '';
  let detectedPortfolio = isHttpUrl(portfolioCandidate) ? portfolioCandidate : '';

  cells.forEach((raw) => {
    const val = cleanCell(raw);
    if (!isHttpUrl(val)) return;
    const lower = val.toLowerCase();
    if (lower.includes('docs.google.com/spreadsheets/')) {
      if (!detectedSheet) detectedSheet = val;
    } else if (lower.includes('drive.google.com/drive/folders/')) {
      if (!driveFolders.includes(val)) driveFolders.push(val);
    } else if (lower.includes('linkedin.com/')) {
      if (!detectedLinkedin) detectedLinkedin = val;
    }
  });

  if (!trackingSheetUrl && detectedSheet) trackingSheetUrl = detectedSheet;
  if (!mainFolderUrl && driveFolders[0]) mainFolderUrl = driveFolders[0];
  if (!resumeFolderUrl && driveFolders[1]) resumeFolderUrl = driveFolders[1];

  const trailingCells = cells.slice(Math.max(40, 45 + offset)).map((v) => cleanCell(v)).filter(Boolean);

  const paymentStatus =
    trailingCells.find((v) => /^(paid|not paid|unpaid|pending|overdue)$/i.test(v)) ||
    col(48) ||
    col(46);

  const explicitPlanCell = trailingCells.find((v) =>
    /(basic|standard|premium|quarterly|\$150|\$200|\$250|\$750)/i.test(v)
  );

  const plan = explicitPlanCell
    ? detectPlanFromText(explicitPlanCell, '')
    : detectPlanFromText(col(49) || col(47), durationText);

  // Detect primary country from address/work auth
  let primaryCountry = 'United States';
  const locLower = `${currentLocation} ${preferredLocations} ${workAuthorization}`.toLowerCase();
  if (locLower.includes('united kingdom') || locLower.includes('london') || locLower.includes('uk')) {
    primaryCountry = 'United Kingdom';
  } else if (locLower.includes('canada') || locLower.includes('ontario') || locLower.includes('toronto')) {
    primaryCountry = 'Canada';
  } else if (locLower.includes('australia') || locLower.includes('sydney') || locLower.includes('melbourne')) {
    primaryCountry = 'Australia';
  }

  const noteLines = [
    targetRolesRaw ? `Target Roles: ${targetRolesRaw}` : '',
    targetIndustries ? `Industries: ${targetIndustries}` : '',
    salaryExpectation ? `Salary: ${salaryExpectation}` : '',
    workArrangement ? `Work Mode: ${workArrangement}` : '',
    employmentType ? `Employment Type: ${employmentType}` : '',
    preferredLocations ? `Preferred Location: ${preferredLocations}` : '',
    workAuthorization ? `Work Authorization: ${workAuthorization}` : '',
    yearsExperience ? `Experience: ${yearsExperience}${seniorityLevel ? ` (${seniorityLevel})` : ''}` : '',
    resumeDriveLink ? `Uploaded Resume Link: ${resumeDriveLink}` : '',
    resumeTailoringStyle ? `Tailoring Preference: ${resumeTailoringStyle}` : '',
    paymentStatus ? `Sheet Payment Status: ${paymentStatus}` : '',
    additionalNotes ? `Client Notes: ${additionalNotes}` : '',
  ].filter(Boolean);

  return {
    email,
    fullName,
    phone,
    gender,
    plan: CLIENT_PLANS[plan] ? plan : 'standard',
    portfolioUrl: detectedPortfolio,
    linkedinUrl: detectedLinkedin,
    mainFolderUrl,
    resumeFolderUrl,
    trackingSheetUrl,
    paymentStatus,
    notes: noteLines.join('\n'),
    onboardingAnswers: {
      fullName,
      phone,
      currentLocation,
      primaryCountry,
      targetMarkets: [primaryCountry],
      targetRoles: col(4) || targetRolesRaw,
      targetIndustries,
      specialization: primaryField,
      preferredLocations,
      workArrangement,
      employmentType,
      salaryExpectation,
      workAuthorization,
      sponsorship,
      yearsExperience,
      linkedinUrl: detectedLinkedin,
      portfolioUrl: detectedPortfolio,
      excludedCompanies,
      priorityCompanies,
      seniorityLevel,
      dateOfBirth,
      ethnicity,
      usEeoVeteran: veteran,
      usEeoDisability: disability,
      resumeDriveLink,
      resumeTailoringStyle,
      additionalPreferences: additionalNotes,
    },
  };
}

/**
 * Parses a pasted single row (TSV/CSV) OR multi-row sheet export (with or without headers)
 * into normalized ApplyLoop client records ready for onboarding or refreshing.
 */
export function parseClientSheetInput(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) return [];

  const firstCells = splitRowCells(lines[0]);
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const firstRowHasEmail = firstCells.some((cell) => emailRegex.test(cell));

  // If first row contains an email value, treat every line as a positional data row (no header)
  if (firstRowHasEmail) {
    return lines
      .map((line) => parsePositionalApplyLoopRow(splitRowCells(line)))
      .filter((row) => row.email || row.fullName);
  }

  // Otherwise first row is a header row (CSV or TSV)
  const isTsv = lines[0].includes('\t');
  const rawObjects = isTsv
    ? lines.slice(1).map((line) => {
        const vals = splitRowCells(line);
        const obj = {};
        firstCells.forEach((header, idx) => {
          if (header) obj[header] = vals[idx] ?? '';
        });
        return { obj, vals };
      })
    : parseCsvRecords(text).map((obj) => ({ obj, vals: Object.values(obj) }));

  return rawObjects
    .map(({ obj, vals }) => {
      // Combine header-based extraction + positional fallback for artifact URLs & ApplyLoop sheet columns
      const positional = parsePositionalApplyLoopRow(vals);
      const headerMapped = mapExternalOnboardingRow(obj);

      // Extract artifact URLs explicitly from named headers if present
      let headerMainFolder = '';
      let headerResumeFolder = '';
      let headerTrackingSheet = '';
      let headerPlan = '';
      let headerGender = '';

      Object.entries(obj).forEach(([k, v]) => {
        const keyLower = String(k || '').toLowerCase();
        const val = cleanCell(v);
        if (!val) return;
        if (keyLower.includes('main') && keyLower.includes('folder') && isHttpUrl(val)) {
          headerMainFolder = val;
        } else if (keyLower.includes('resume') && keyLower.includes('folder') && isHttpUrl(val)) {
          headerResumeFolder = val;
        } else if ((keyLower.includes('tracking') || keyLower.includes('sheet')) && isHttpUrl(val)) {
          headerTrackingSheet = val;
        } else if (keyLower.includes('plan') || keyLower.includes('pricing')) {
          headerPlan = val;
        } else if (keyLower === 'gender' || keyLower === 'sex') {
          headerGender = val;
        }
      });

      const email = headerMapped.email || positional.email;
      const fullName = headerMapped.answers.fullName || positional.fullName;
      const phone = headerMapped.answers.phone || positional.phone;
      const plan = headerPlan
        ? detectPlanFromText(headerPlan, '')
        : positional.plan;

      return {
        ...positional,
        email,
        fullName,
        phone,
        gender: headerGender || positional.gender,
        plan,
        linkedinUrl: headerMapped.answers.linkedinUrl || positional.linkedinUrl,
        portfolioUrl: headerMapped.answers.portfolioUrl || positional.portfolioUrl,
        mainFolderUrl: headerMainFolder || positional.mainFolderUrl,
        resumeFolderUrl: headerResumeFolder || positional.resumeFolderUrl,
        trackingSheetUrl: headerTrackingSheet || positional.trackingSheetUrl,
        onboardingAnswers: {
          ...positional.onboardingAnswers,
          ...headerMapped.answers,
        },
      };
    })
    .filter((row) => row.email);
}
