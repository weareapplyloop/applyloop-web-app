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
    .replace(/\u00a0/g, ' ')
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

function splitCompanyAndLocation(line) {
  const cleaned = cleanLine(line);
  const dashMatch = cleaned.match(/^(.+?)\s+[-–—−]\s+([^–—-]+)$/);
  if (dashMatch) {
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
  return { company: cleaned, location: '' };
}

function splitTitleAndDates(line) {
  const cleaned = cleanLine(line);
  const dateMatch = cleaned.match(DATE_RANGE_REGEX);
  if (dateMatch) {
    const dates = dateMatch[0].trim();
    const title = cleaned
      .replace(dateMatch[0], '')
      .replace(/[,\s|–—-]+$/g, '')
      .replace(/^[,\s|–—-]+/g, '')
      .trim();
    return { title, dates };
  }
  return { title: cleaned, dates: '' };
}

function parseExperienceLines(lines) {
  const entries = [];
  let current = null;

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

    const hasDate = DATE_RANGE_REGEX.test(line);
    const isCompany = looksLikeCompanyLine(line);

    if (isCompany) {
      const { company, location } = splitCompanyAndLocation(line);
      // If previous entry just captured title+dates with no company yet (PDF format: Title+Date then COMPANY)
      if (current && !current.company && current.title && current.bullets.length === 0) {
        current.company = company;
        if (location) current.location = location;
      } else {
        current = { company, location, title: '', dates: '', bullets: [] };
        entries.push(current);
      }
      continue;
    }

    if (hasDate) {
      const { title, dates } = splitTitleAndDates(line);
      // If previous entry has company + no title yet (DOCX template format: COMPANY then Title+Date)
      if (current && current.company && !current.title && current.bullets.length === 0) {
        current.title = title;
        current.dates = dates;
      } else {
        current = { company: '', location: '', title, dates, bullets: [] };
        entries.push(current);
      }
      continue;
    }

    // Continuation of previous bullet or title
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
      current = { company: line, location: '', title: '', dates: '', bullets: [] };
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

  for (const raw of lines) {
    const line = cleanLine(raw).replace(/^[•●▪■*-]\s*/, '');
    if (!line) continue;

    const looksLikeDegree =
      /\b(bachelor|master|b\.?s\.?|b\.?a\.?|m\.?s\.?|m\.?b\.?a\.?|m\.?s\.?l\.?|ph\.?d\.?|associate|diploma|doctor|j\.?d\.?|degree)\b/i.test(
        line
      );

    if (looksLikeDegree && current && !current.degree) {
      const { title, dates } = splitTitleAndDates(line);
      current.degree = title || line;
      if (dates && !current.dates) current.dates = dates;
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

  return entries;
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

  const fullName =
    cleanLine(clientInfo.fullName || clientInfo.name) ||
    guessedName ||
    'CANDIDATE NAME';

  const email =
    cleanLine(clientInfo.email) || (emailMatch ? emailMatch[0] : '');
  const phone =
    cleanLine(clientInfo.phone) || (phoneMatch ? phoneMatch[0] : '');
  const linkedin =
    cleanLine(clientInfo.linkedinUrl || clientInfo.linkedin) ||
    (linkedinMatch ? linkedinMatch[0].replace(/^https?:\/\//i, '') : '');

  const location =
    cleanLine(clientInfo.currentLocation || clientInfo.location) || '';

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
      .filter(Boolean),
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
 * Optionally uses Hugging Face LLM (when HF_TOKEN is configured) to clean and format
 * an uploaded resume strictly into ApplyLoop's Master Template JSON without inventing facts,
 * with automatic fallback to the deterministic parser.
 */
export async function structureResumeWithTemplate({
  rawText,
  clientInfo = {},
  targetNotes = '',
}) {
  const fallback = parseResumeTextToTemplate(rawText, clientInfo);

  if (!process.env.HF_TOKEN || !String(rawText || '').trim()) {
    return {
      templateData: fallback,
      plainText: formatTemplateDataToPlainText(fallback),
      mode: 'template_parser',
    };
  }

  try {
    const model = process.env.HF_MODEL || 'openai/gpt-oss-120b:groq';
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

    const response = await fetch('https://router.huggingface.co/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.HF_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        max_tokens: 3500,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    const payload = await response.json().catch(() => ({}));
    const text = String(payload?.choices?.[0]?.message?.content || '').trim();
    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (response.ok && start !== -1 && end !== -1) {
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
        model,
      };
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
