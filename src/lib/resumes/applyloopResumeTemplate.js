const SECTION_PATTERNS = [
  { key: 'summary', regex: /^(?:professional\s+summary|executive\s+summary|summary|profile|objective)\s*:?$/i },
  { key: 'skills', regex: /^(?:technical\s+skills|core\s+competencies|skills|skills\s*&\s*competencies|areas\s+of\s+expertise)\s*:?$/i },
  { key: 'experience', regex: /^(?:professional\s+experience|work\s+experience|experience|employment\s+history)\s*:?$/i },
  { key: 'education', regex: /^(?:education|academic\s+background|education\s*&\s*training)\s*:?$/i },
  { key: 'certifications', regex: /^(?:certifications?|licenses?\s*(?:&|and)\s*certifications?|credentials?)\s*:?$/i },
  { key: 'languages', regex: /^(?:languages?)\s*:?$/i },
];

function cleanLine(line) {
  return String(line || '')
    .replace(/[\u00a0\u202f\u2009\u2007\u200a]/g, ' ')
    .replace(/\u2011/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectSectionHeading(line) {
  const cleaned = cleanLine(line).replace(/^[-_=•*#\s]+|[-_=•*#\s]+$/g, '');
  if (!cleaned || cleaned.length > 50) return null;
  for (const item of SECTION_PATTERNS) {
    if (item.regex.test(cleaned)) return item.key;
  }
  return null;
}

const DATE_RANGE_REGEX =
  /(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{1,2}\/\d{4}|\b(?:19|20)\d{2}\b)\s*(?:[-–—−]|to)\s*(?:Present|Current|Now|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{1,2}\/\d{4}|\b(?:19|20)\d{2}\b)/i;

function splitSkillsLines(lines) {
  const groups = [];
  let current = null;

  for (const raw of lines) {
    const line = cleanLine(raw).replace(/^[•●▪■*-]\s*/, '');
    if (!line) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx > 1 && colonIdx < 48) {
      const category = line.slice(0, colonIdx).trim();
      const rest = line.slice(colonIdx + 1).trim();
      const items = rest
        .split(/[|,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      current = { category, items };
      groups.push(current);
    } else if (current) {
      const extra = line
        .split(/[|,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      current.items.push(...extra);
    } else {
      const items = line
        .split(/[|,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      current = { category: 'Core Skills', items };
      groups.push(current);
    }
  }

  return groups
    .map((g) => ({
      category: g.category,
      items: [...new Set(g.items.filter(Boolean))],
    }))
    .filter((g) => g.items.length > 0);
}

function isBulletLine(line) {
  return /^\s*(?:[•●▪■○◦]|[-*]\s+)/.test(line);
}

function stripBullet(line) {
  return cleanLine(line).replace(/^(?:[•●▪■○◦]|[-*])\s*/, '').trim();
}

function isLocationLike(text = '') {
  const s = cleanLine(text);
  if (!s) return false;
  if (/^(?:remote|hybrid|on-?site|usa|united states|uk|canada|australia)$/i.test(s)) return true;
  const withoutWorkMode = s.replace(/\s*\((?:remote|hybrid|on-?site)\)\s*$/i, '').trim();
  if (/^[A-Za-z .'-]+,\s*(?:[A-Z]{2}|[A-Za-z .'-]{2,24})$/.test(withoutWorkMode)) return true;
  return false;
}

function extractParenLocation(text = '') {
  const match = cleanLine(text).match(/^(.+?)\s*\(([^()]{2,40})\)\s*$/);
  if (match && isLocationLike(match[2])) {
    return { name: match[1].trim(), location: match[2].trim() };
  }
  return { name: cleanLine(text), location: '' };
}

function splitCompanyLocationComma(text = '') {
  const s = cleanLine(text);
  // e.g. "Acme Corp, Austin, TX" or "Acme Corp, Remote"
  const cityState = s.match(/^(.+?),\s*([A-Z][a-zA-Z .'-]+,\s*[A-Z]{2})$/);
  if (cityState) {
    return { company: cityState[1].trim(), location: cityState[2].trim() };
  }
  const trailingLoc = s.match(/^(.+?),\s*(Remote|Hybrid|On-?site|[A-Z][a-zA-Z .'-]+,\s*[A-Za-z]+)$/i);
  if (trailingLoc) {
    return { company: trailingLoc[1].trim(), location: trailingLoc[2].trim() };
  }
  return extractParenLocation(s).location
    ? { company: extractParenLocation(s).name, location: extractParenLocation(s).location }
    : { company: s, location: '' };
}

function looksLikeCompanyLine(line) {
  const cleaned = cleanLine(line);
  if (!cleaned || isBulletLine(cleaned)) return false;
  const letters = cleaned.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 5) {
    const upperRatio =
      cleaned.replace(/[^A-Z]/g, '').length / letters.length;
    if (upperRatio >= 0.72) return true;
  }
  return /\s[-–—−]\s+[A-Z][a-z]+,\s*[A-Z]{2}\b/.test(cleaned);
}

function looksLikeJobHeaderLine(line, nextLine = '') {
  const cleaned = cleanLine(line);
  if (!cleaned || isBulletLine(cleaned) || cleaned.length > 135) return false;
  if (looksLikeCompanyLine(cleaned)) return true;
  if (DATE_RANGE_REGEX.test(cleaned)) return true;

  // Next line is a standalone date range or title+date line -> this line is definitely a job header!
  if (nextLine && DATE_RANGE_REGEX.test(cleanLine(nextLine)) && !isBulletLine(nextLine)) {
    return true;
  }

  // Contains structured separator ("Company – Title" or "Company | Location") without ending in sentence punctuation
  if (!/[.!?]$/.test(cleaned) && (/\s+[–—−-]\s+/.test(cleaned) || /\s*\|\s*/.test(cleaned))) {
    return true;
  }

  return false;
}

function parseJobHeaderLine(line) {
  const cleaned = cleanLine(line);
  let working = cleaned;
  let dates = '';

  const dateMatch = working.match(DATE_RANGE_REGEX);
  if (dateMatch) {
    dates = dateMatch[0].trim();
    working = working
      .replace(dateMatch[0], '')
      .replace(/[,\s|–—−-]+$/g, '')
      .replace(/^[,\s|–—−-]+/g, '')
      .trim();
  }

  // Pure date-only line
  if (!working && dates) {
    return { kind: 'dates_only', company: '', location: '', title: '', dates };
  }

  // Split by pipe first if present (e.g. "Company | Location" or "Title | Dates")
  if (/\s*\|\s*/.test(working)) {
    const parts = working.split(/\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      if (isLocationLike(parts[1]) && !parts[2]) {
        const base = splitCompanyLocationComma(parts[0]);
        return {
          kind: 'company_loc',
          company: base.company,
          location: parts[1] || base.location,
          title: '',
          dates,
        };
      }
      if (parts.length >= 3) {
        const base = splitCompanyLocationComma(parts[0]);
        return {
          kind: 'full',
          company: base.company,
          location: isLocationLike(parts[1]) ? parts[1] : base.location,
          title: isLocationLike(parts[1]) ? parts.slice(2).join(' | ') : parts.slice(1).join(' | '),
          dates,
        };
      }
      const base = splitCompanyLocationComma(parts[0]);
      return {
        kind: 'full',
        company: base.company,
        location: base.location,
        title: parts[1],
        dates,
      };
    }
  }

  // Split by dash separator ("Company, Location — Job Title" or "Company (Remote) – Job Title" or "Company — City, ST")
  const dashMatch = working.match(/^(.+?)\s+[–—−-]\s+(.+)$/);
  if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    if (isLocationLike(right)) {
      const base = extractParenLocation(left);
      return { kind: 'company_loc', company: base.name, location: right, title: '', dates };
    }
    const base = splitCompanyLocationComma(left);
    return {
      kind: 'full',
      company: base.company,
      location: base.location,
      title: right,
      dates,
    };
  }

  // Tab or wide-space separated columns ("COMPANY    City, ST" or "Title    Dates")
  const tabParts = working.split(/\t+|\s{3,}/).map((p) => p.trim()).filter(Boolean);
  if (tabParts.length >= 2) {
    if (isLocationLike(tabParts[1])) {
      return { kind: 'company_loc', company: tabParts[0], location: tabParts.slice(1).join(' '), title: '', dates };
    }
    const base = splitCompanyLocationComma(tabParts[0]);
    return { kind: 'full', company: base.company, location: base.location, title: tabParts.slice(1).join(' '), dates };
  }

  // Single fragment with dates -> usually "Job Title  Aug 2022 - Jul 2025"
  if (dates) {
    return { kind: 'title_dates', company: '', location: '', title: working, dates };
  }

  // Plain company line
  const base = splitCompanyLocationComma(working);
  return { kind: 'company_only', company: base.company, location: base.location, title: '', dates: '' };
}

function splitCompanyAndLocation(line) {
  const cleaned = cleanLine(line);
  const dashMatch = cleaned.match(/^(.+?)\s+[-–—−]\s+([^–—-]+)$/);
  if (dashMatch && isLocationLike(dashMatch[2])) {
    return {
      company: dashMatch[1].trim(),
      location: dashMatch[2].trim(),
    };
  }
  const tabParts = cleaned.split(/\t+|\s{3,}/);
  if (tabParts.length >= 2) {
    return {
      company: tabParts[0].trim(),
      location: tabParts.slice(1).join(' ').trim(),
    };
  }
  return splitCompanyLocationComma(cleaned);
}

function splitTitleAndDates(line) {
  const cleaned = cleanLine(line);
  const dateMatch = cleaned.match(DATE_RANGE_REGEX);
  if (dateMatch) {
    const dates = dateMatch[0].trim();
    const title = cleaned
      .replace(dateMatch[0], '')
      .replace(/[,\s|–—−-]+$/g, '')
      .replace(/^[,\s|–—−-]+/g, '')
      .trim();
    return { title, dates };
  }
  return { title: cleaned, dates: '' };
}

function parseExperienceLines(lines) {
  const entries = [];
  let current = null;

  const findNextNonEmpty = (startIdx) => {
    for (let j = startIdx + 1; j < lines.length; j += 1) {
      const candidate = cleanLine(lines[j]);
      if (candidate) return candidate;
    }
    return '';
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = cleanLine(raw);
    if (!line) continue;

    if (isBulletLine(raw)) {
      const bullet = stripBullet(raw);
      if (bullet) {
        if (!current) {
          current = { company: '', location: '', title: '', dates: '', bullets: [] };
          entries.push(current);
        }
        current.bullets.push(bullet);
      }
      continue;
    }

    const nextLine = findNextNonEmpty(i);

    if (looksLikeJobHeaderLine(line, nextLine)) {
      const parsed = parseJobHeaderLine(line);

      // Attach standalone dates line directly to the just-opened job header!
      if (parsed.kind === 'dates_only') {
        if (current && !current.dates && current.bullets.length === 0) {
          current.dates = parsed.dates;
        } else {
          current = { company: '', location: '', title: '', dates: parsed.dates, bullets: [] };
          entries.push(current);
        }
        continue;
      }

      // Attach Title + Dates line to the just-opened Company line!
      if (parsed.kind === 'title_dates') {
        if (current && current.company && !current.title && current.bullets.length === 0) {
          current.title = parsed.title;
          current.dates = parsed.dates;
        } else {
          current = { company: '', location: '', title: parsed.title, dates: parsed.dates, bullets: [] };
          entries.push(current);
        }
        continue;
      }

      // Attach Company line if previous line was Title+Dates (PDF reverse order)
      if (
        (parsed.kind === 'company_loc' || parsed.kind === 'company_only') &&
        current &&
        !current.company &&
        current.title &&
        current.bullets.length === 0
      ) {
        current.company = parsed.company;
        if (parsed.location) current.location = parsed.location;
        continue;
      }

      // Start a fresh job entry!
      current = {
        company: parsed.company,
        location: parsed.location,
        title: parsed.title,
        dates: parsed.dates,
        bullets: [],
      };
      entries.push(current);
      continue;
    }

    // Plain non-bullet line: standalone location right after company -> set location (not title!)
    if (current && current.company && !current.location && current.bullets.length === 0 && isLocationLike(line)) {
      current.location = line;
      continue;
    }

    // Plain non-bullet line: continuation of a bullet ONLY if we already have bullets and it isn't a new job header
    if (current && current.bullets.length > 0) {
      current.bullets[current.bullets.length - 1] =
        `${current.bullets[current.bullets.length - 1]} ${line}`.trim();
    } else if (current && !current.title) {
      current.title = line;
    } else if (current && !current.company) {
      const { company, location } = splitCompanyAndLocation(line);
      current.company = company;
      if (location) current.location = location;
    } else {
      const { company, location } = splitCompanyAndLocation(line);
      current = { company, location, title: '', dates: '', bullets: [] };
      entries.push(current);
    }
  }

  return entries.filter(
    (entry) => entry.company || entry.title || entry.bullets.length > 0
  );
}

function parseEducationLines(lines) {
  const entries = [];
  let current = null;

  const DEGREE_REGEX =
    /\b(bachelor|master|b\.?s\.?|b\.?a\.?|m\.?s\.?|m\.?b\.?a\.?|m\.?s\.?l\.?|ph\.?d\.?|associate|diploma|doctor(?:ate)?|j\.?d\.?|degree)\b/i;

  for (const raw of lines) {
    const line = cleanLine(raw).replace(/^[•●▪■*-]\s*/, '');
    if (!line) continue;

    // Single-line education: "Institution, Location — Degree | Dates" or "Institution – Ph.D. in ..."
    const dashOrPipe = line.match(/^(.+?)\s+(?:[–—−-]|\|)\s+(.+)$/);
    if (dashOrPipe && DEGREE_REGEX.test(dashOrPipe[2])) {
      const left = splitCompanyLocationComma(dashOrPipe[1]);
      const right = splitTitleAndDates(dashOrPipe[2]);
      current = {
        institution: left.company,
        location: left.location,
        degree: right.title || dashOrPipe[2].trim(),
        dates: right.dates,
      };
      entries.push(current);
      continue;
    }

    const looksLikeDegree = DEGREE_REGEX.test(line);

    if (looksLikeDegree && current && !current.degree) {
      const { title, dates } = splitTitleAndDates(line);
      current.degree = title || line;
      if (dates && !current.dates) current.dates = dates;
    } else if (looksLikeDegree && (!current || current.degree)) {
      const { title, dates } = splitTitleAndDates(line);
      current = { institution: '', location: '', degree: title || line, dates };
      entries.push(current);
    } else if (!looksLikeDegree && (looksLikeCompanyLine(line) || !current || current.degree)) {
      const { company, location } = splitCompanyAndLocation(line);
      const { title, dates } = splitTitleAndDates(company);
      current = {
        institution: title || company,
        location,
        degree: '',
        dates,
      };
      entries.push(current);
    } else if (current) {
      current.degree = current.degree ? `${current.degree} ${line}` : line;
    }
  }

  return entries.filter((e) => e.institution || e.degree);
}

/**
 * Deterministic parser converting raw resume text into ApplyLoop Master Template JSON.
 * Preserves 100% factual accuracy without inventing any experience or skills.
 */
export function parseResumeTextToTemplate(rawText, clientInfo = {}) {
  const lines = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n');

  const buckets = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    education: [],
    certifications: [],
    languages: [],
  };

  let activeSection = 'header';
  for (const rawLine of lines) {
    const trimmed = cleanLine(rawLine);
    if (!trimmed) continue;
    const heading = detectSectionHeading(trimmed);
    if (heading) {
      activeSection = heading;
      continue;
    }
    buckets[activeSection].push(rawLine);
  }

  const headerText = buckets.header.join('\n');
  const emailMatch = headerText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = headerText.match(
    /(?:\+\d{1,3}[ .-]?|\b1[ .-])?(?:\(\d{3}\)|\b\d{3})[ .-]?\d{3}[ .-]?\d{4}\b/
  );
  const linkedinMatch = headerText.match(
    /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9._-]+/i
  );

  const firstHeaderLine = cleanLine(buckets.header[0] || '');
  const guessedName =
    firstHeaderLine &&
    !firstHeaderLine.includes('@') &&
    !/\d{3}/.test(firstHeaderLine) &&
    firstHeaderLine.length <= 60
      ? firstHeaderLine
      : '';

  const providedName = cleanLine(clientInfo.fullName || clientInfo.name);
  const isGenericPlaceholder = /^(client|candidate|candidate name|applicant|user)$/i.test(providedName);
  const fullName =
    (providedName && !isGenericPlaceholder ? providedName : '') ||
    guessedName ||
    'CANDIDATE NAME';

  const email =
    cleanLine(clientInfo.email) || (emailMatch ? emailMatch[0] : '');
  const phone =
    cleanLine(clientInfo.phone) || (phoneMatch ? phoneMatch[0] : '');
  const linkedin =
    cleanLine(clientInfo.linkedinUrl || clientInfo.linkedin) ||
    (linkedinMatch ? linkedinMatch[0].replace(/^https?:\/\//i, '') : '');

  const headerPipeParts = headerText
    .split(/[\n|]/)
    .map(cleanLine)
    .filter(Boolean);
  const guessedLocation =
    headerPipeParts.find((part) => !part.includes('@') && !/linkedin\.com/i.test(part) && isLocationLike(part)) || '';

  const location =
    cleanLine(clientInfo.currentLocation || clientInfo.location) || guessedLocation;

  const summary = buckets.summary.map(cleanLine).filter(Boolean).join(' ');
  const skillGroups = splitSkillsLines(buckets.skills);
  const experience = parseExperienceLines(buckets.experience);
  const education = parseEducationLines(buckets.education);
  const certifications = buckets.certifications
    .map((line) => stripBullet(line))
    .filter(Boolean);
  const languages = buckets.languages
    .map((line) => stripBullet(line))
    .filter(Boolean);

  return normalizeTemplateData({
    fullName,
    email,
    phone,
    linkedin,
    location,
    summary,
    skillGroups,
    experience,
    education,
    certifications,
    languages,
  });
}

export function normalizeTemplateData(input = {}) {
  const safeArray = (val) => (Array.isArray(val) ? val : []);
  return {
    fullName: cleanLine(input.fullName || 'CANDIDATE NAME'),
    email: cleanLine(input.email || ''),
    phone: cleanLine(input.phone || ''),
    linkedin: cleanLine(input.linkedin || '').replace(/^https?:\/\/(?:www\.)?/i, ''),
    location: cleanLine(input.location || ''),
    summary: cleanLine(input.summary || ''),
    skillGroups: safeArray(input.skillGroups)
      .map((g) => ({
        category: cleanLine(g?.category || 'Core Skills'),
        items: safeArray(g?.items)
          .map((item) => cleanLine(item))
          .filter(Boolean),
      }))
      .filter((g) => g.items.length > 0),
    experience: safeArray(input.experience)
      .map((exp) => ({
        company: cleanLine(exp?.company || ''),
        location: cleanLine(exp?.location || ''),
        title: cleanLine(exp?.title || ''),
        dates: cleanLine(exp?.dates || ''),
        bullets: safeArray(exp?.bullets)
          .map((b) => cleanLine(b).replace(/^[•●▪■*-]\s*/, ''))
          .filter(Boolean),
      }))
      .filter((exp) => exp.company || exp.title || exp.bullets.length > 0),
    education: safeArray(input.education)
      .map((edu) => ({
        institution: cleanLine(edu?.institution || ''),
        location: cleanLine(edu?.location || ''),
        degree: cleanLine(edu?.degree || ''),
        dates: cleanLine(edu?.dates || ''),
      }))
      .filter((edu) => edu.institution || edu.degree),
    certifications: safeArray(input.certifications)
      .map((c) => cleanLine(c))
      .filter(
        (c) =>
          Boolean(c) &&
          !/^\(?\s*(?:none|n\/a|not applicable|no certifications|only those listed.*none|none are present|include only if present)\b/i.test(
            c
          )
      ),
    languages: safeArray(input.languages)
      .map((l) => cleanLine(l))
      .filter(Boolean),
  };
}

/**
 * Formats ApplyLoop Master Template JSON into crisp plain text (for editing, ATS, and copying).
 */
export function formatTemplateDataToPlainText(rawData = {}) {
  const data = normalizeTemplateData(rawData);
  const lines = [];

  lines.push(data.fullName.toUpperCase());
  const contactParts = [data.email, data.phone, data.linkedin].filter(Boolean);
  if (contactParts.length > 0) {
    lines.push(contactParts.join(' | '));
  }

  if (data.summary) {
    lines.push('');
    lines.push('SUMMARY');
    lines.push(data.summary);
  }

  if (data.skillGroups.length > 0) {
    lines.push('');
    lines.push('TECHNICAL SKILLS');
    for (const group of data.skillGroups) {
      lines.push(`• ${group.category}: ${group.items.join(', ')}`);
    }
  }

  if (data.experience.length > 0) {
    lines.push('');
    lines.push('PROFESSIONAL EXPERIENCE');
    for (const exp of data.experience) {
      const topLine = [exp.company.toUpperCase(), exp.location].filter(Boolean).join(' - ');
      if (topLine) lines.push(topLine);
      const roleLine = [exp.title, exp.dates].filter(Boolean).join(' | ');
      if (roleLine) lines.push(roleLine);
      for (const bullet of exp.bullets) {
        lines.push(`- ${bullet}`);
      }
      lines.push('');
    }
  }

  if (data.education.length > 0) {
    lines.push('EDUCATION');
    for (const edu of data.education) {
      const topLine = [edu.institution.toUpperCase(), edu.location].filter(Boolean).join(' - ');
      if (topLine) lines.push(topLine);
      const degLine = [edu.degree, edu.dates].filter(Boolean).join(' | ');
      if (degLine) lines.push(degLine);
    }
  }

  if (data.certifications.length > 0) {
    lines.push('');
    lines.push('CERTIFICATIONS');
    for (const cert of data.certifications) {
      lines.push(cert);
    }
  }

  if (data.languages.length > 0) {
    lines.push('');
    lines.push('LANGUAGES');
    lines.push(data.languages.join(' | '));
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Optionally uses the active configured LLM provider (from Models & APIs or env)
 * to clean and format an uploaded resume strictly into ApplyLoop's Master Template JSON
 * without inventing facts, with automatic fallback to the deterministic parser.
 */
export async function structureResumeWithTemplate({
  rawText,
  clientInfo = {},
  targetNotes = '',
  telemetry = null,
}) {
  const fallback = parseResumeTextToTemplate(rawText, clientInfo);

  if (!String(rawText || '').trim()) {
    return {
      templateData: fallback,
      plainText: formatTemplateDataToPlainText(fallback),
      mode: 'template_parser',
    };
  }

  try {
    const { runLlmCompletion } = await import('../ai/llmClient.js');
    const systemPrompt = `You format an existing candidate resume into ApplyLoop's Master Resume Template JSON.
STRICT RULES:
- Preserve ALL factual employers, titles, dates, education, certifications, metrics, and skills from the SOURCE RESUME.
- NEVER invent employers, titles, dates, degrees, certifications, skills, or metrics.
- Polish phrasing for clarity and group skills into 3-4 clean categories under "skillGroups" (e.g. "Corporate & Ethics Compliance", "Audit & Risk", "Governance & Operations").
- Return ONLY valid JSON with exact keys:
{
  "fullName": "",
  "email": "",
  "phone": "",
  "linkedin": "",
  "location": "",
  "summary": "",
  "skillGroups": [{ "category": "", "items": [""] }],
  "experience": [{ "company": "", "location": "", "title": "", "dates": "", "bullets": [""] }],
  "education": [{ "institution": "", "location": "", "degree": "", "dates": "" }],
  "certifications": [""],
  "languages": [""]
}`;

    const userPrompt = `CLIENT CONTACT INFO:
Name: ${clientInfo.fullName || ''}
Email: ${clientInfo.email || ''}
Phone: ${clientInfo.phone || ''}
LinkedIn: ${clientInfo.linkedinUrl || ''}
${targetNotes ? `\nADMIN TAILORING NOTES:\n${targetNotes}` : ''}

SOURCE RESUME:
${String(rawText || '').slice(0, 20000)}`;

    const llmResult = await runLlmCompletion({
      systemPrompt,
      userPrompt,
      temperature: 0.15,
      maxTokens: 3500,
      telemetry: telemetry || { workflow: 'admin_resume_studio' },
    });

    if (llmResult?.text) {
      const cleaned = String(llmResult.text || '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      if (start !== -1 && end !== -1) {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        const normalized = normalizeTemplateData({
          ...fallback,
          ...parsed,
          fullName: parsed.fullName || fallback.fullName,
          email: parsed.email || fallback.email,
          phone: parsed.phone || fallback.phone,
          linkedin: parsed.linkedin || fallback.linkedin,
        });
        return {
          templateData: normalized,
          plainText: formatTemplateDataToPlainText(normalized),
          mode: 'ai_template',
          provider: llmResult.provider,
          model: llmResult.model,
        };
      }
    }
  } catch (err) {
    console.warn('AI template structuring fallback triggered:', err?.message || err);
  }

  return {
    templateData: fallback,
    plainText: formatTemplateDataToPlainText(fallback),
    mode: 'template_parser',
  };
}
