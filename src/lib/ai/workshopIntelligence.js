/**
 * ApplyLoop Workshop Intelligence Engine
 *
 * Powers:
 * 1. Concise Auto Job Match, JD Match, and Resume Skill Match scores
 * 2. Job Description Decomposition (ranked keywords, priority tiers, must-haves)
 * 3. Nit-Picky "Assumed Declined" Recruiter & ATS Audit with truthful recommendations
 * 4. Prompt-Dept-aware tailored resume fallback when HF_TOKEN is not set
 *
 * Uses Hugging Face LLM when HF_TOKEN is configured, and falls back seamlessly
 * to a fast, deterministic NLP analyzer so the workflow always runs reliably.
 */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'will', 'you', 'your',
  'our', 'have', 'has', 'had', 'not', 'but', 'all', 'any', 'can', 'who', 'what', 'when',
  'where', 'which', 'their', 'they', 'them', 'been', 'being', 'more', 'most', 'other',
  'into', 'over', 'also', 'than', 'then', 'about', 'such', 'able', 'well', 'work',
  'working', 'role', 'position', 'team', 'teams', 'company', 'organization', 'business',
  'years', 'year', 'experience', 'strong', 'skills', 'ability', 'including', 'across',
  'within', 'through', 'using', 'support', 'ensure', 'provide', 'develop', 'manage',
  'new', 'high', 'best', 'required', 'preferred', 'must', 'should', 'may', 'job',
  'responsibilities', 'qualifications', 'requirements', 'benefits', 'salary', 'apply',
  'equal', 'opportunity', 'employer', 'candidates', 'candidate', 'seeking', 'looking',
]);

const DOMAIN_PHRASES = [
  // Compliance / Risk / Audit / GRC
  { term: 'Regulatory Compliance', category: 'Domain' },
  { term: 'Risk Assessment', category: 'Domain' },
  { term: 'Risk Management', category: 'Domain' },
  { term: 'Internal Audit', category: 'Domain' },
  { term: 'Internal Controls', category: 'Domain' },
  { term: 'Compliance Monitoring', category: 'Domain' },
  { term: 'Compliance Program', category: 'Domain' },
  { term: 'Policy Development', category: 'Domain' },
  { term: 'Corrective Action', category: 'Domain' },
  { term: 'Data Governance', category: 'Domain' },
  { term: 'Data Integrity', category: 'Domain' },
  { term: 'Quality Assurance', category: 'Domain' },
  { term: 'Process Improvement', category: 'Core Skill' },
  { term: 'Vendor Compliance', category: 'Domain' },
  { term: 'Third-Party Risk', category: 'Domain' },
  { term: 'HIPAA', category: 'Compliance/Standard' },
  { term: 'SOX', category: 'Compliance/Standard' },
  { term: 'GDPR', category: 'Compliance/Standard' },
  { term: 'ISO 27001', category: 'Compliance/Standard' },
  { term: 'NIST', category: 'Compliance/Standard' },
  { term: 'SOC 2', category: 'Compliance/Standard' },
  { term: 'PCI DSS', category: 'Compliance/Standard' },
  { term: 'GRC', category: 'Domain' },
  { term: 'AML', category: 'Compliance/Standard' },
  { term: 'KYC', category: 'Compliance/Standard' },
  { term: 'Ethics & Compliance', category: 'Domain' },
  { term: 'Audit Readiness', category: 'Domain' },
  { term: 'Remediation', category: 'Domain' },
  { term: 'Investigations', category: 'Domain' },
  // Tech / AI / Engineering / Product / Security
  { term: 'Machine Learning', category: 'Core Skill' },
  { term: 'Artificial Intelligence', category: 'Core Skill' },
  { term: 'Deep Learning', category: 'Core Skill' },
  { term: 'Python', category: 'Tool/Tech' },
  { term: 'SQL', category: 'Tool/Tech' },
  { term: 'TypeScript', category: 'Tool/Tech' },
  { term: 'JavaScript', category: 'Tool/Tech' },
  { term: 'React', category: 'Tool/Tech' },
  { term: 'Next.js', category: 'Tool/Tech' },
  { term: 'Node.js', category: 'Tool/Tech' },
  { term: 'AWS', category: 'Tool/Tech' },
  { term: 'Azure', category: 'Tool/Tech' },
  { term: 'GCP', category: 'Tool/Tech' },
  { term: 'Kubernetes', category: 'Tool/Tech' },
  { term: 'Docker', category: 'Tool/Tech' },
  { term: 'Terraform', category: 'Tool/Tech' },
  { term: 'PyTorch', category: 'Tool/Tech' },
  { term: 'TensorFlow', category: 'Tool/Tech' },
  { term: 'LLM', category: 'Tool/Tech' },
  { term: 'NLP', category: 'Tool/Tech' },
  { term: 'RAG', category: 'Tool/Tech' },
  { term: 'SIEM', category: 'Tool/Tech' },
  { term: 'SOC', category: 'Domain' },
  { term: 'Cybersecurity', category: 'Domain' },
  { term: 'Incident Response', category: 'Domain' },
  { term: 'Threat Detection', category: 'Domain' },
  { term: 'Product Management', category: 'Core Skill' },
  { term: 'Product Strategy', category: 'Core Skill' },
  { term: 'Roadmap', category: 'Core Skill' },
  { term: 'A/B Testing', category: 'Core Skill' },
  { term: 'Data Analysis', category: 'Core Skill' },
  { term: 'Reporting & Analysis', category: 'Core Skill' },
  { term: 'Tableau', category: 'Tool/Tech' },
  { term: 'Power BI', category: 'Tool/Tech' },
  { term: 'Excel', category: 'Tool/Tech' },
  { term: 'Jira', category: 'Tool/Tech' },
  { term: 'Salesforce', category: 'Tool/Tech' },
  { term: 'Cross-Functional Collaboration', category: 'Leadership' },
  { term: 'Stakeholder Management', category: 'Leadership' },
  { term: 'Executive Communication', category: 'Leadership' },
  { term: 'Project Management', category: 'Core Skill' },
  { term: 'Agile', category: 'Core Skill' },
  { term: 'CI/CD', category: 'Tool/Tech' },
  { term: 'REST API', category: 'Tool/Tech' },
  { term: 'PostgreSQL', category: 'Tool/Tech' },
  { term: 'Healthcare', category: 'Domain' },
  { term: 'Clinical Data', category: 'Domain' },
  { term: 'CCEP', category: 'Qualification' },
  { term: 'CISSP', category: 'Qualification' },
  { term: 'CISA', category: 'Qualification' },
  { term: 'PMP', category: 'Qualification' },
  { term: 'Bilingual', category: 'Qualification' },
  { term: 'Spanish', category: 'Qualification' },
];

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0;
  const rx = new RegExp(`\\b${escapeRegex(needle)}\\b`, 'gi');
  const matches = haystack.match(rx);
  return matches ? matches.length : 0;
}

function extractMustHaveLines(jobDescription) {
  const lines = String(jobDescription || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•●▪*-]+/, '').trim())
    .filter((l) => l.length >= 18 && l.length <= 260);

  const mustHaves = [];
  const responsibilities = [];

  for (const line of lines) {
    if (
      /\b(required|must have|minimum|bachelor|master|\d+\+?\s+years|proficient|certification|experience (?:with|in))\b/i.test(
        line
      )
    ) {
      if (mustHaves.length < 6) mustHaves.push(line);
    } else if (
      /^(lead|manage|develop|conduct|design|build|implement|collaborate|monitor|oversee|review|support|drive|analyze|create|maintain|own|partner)\b/i.test(
        line
      )
    ) {
      if (responsibilities.length < 6) responsibilities.push(line);
    }
  }

  return {
    mustHaves: mustHaves.slice(0, 6),
    responsibilities: responsibilities.slice(0, 6),
  };
}

function extractDynamicKeywords(jobDescription, resumeText) {
  const jd = String(jobDescription || '');
  const resume = String(resumeText || '');
  const foundMap = new Map();

  // 1. Check known high-value domain phrases
  for (const item of DOMAIN_PHRASES) {
    const count = countOccurrences(jd, item.term);
    if (count > 0) {
      const inResume = countOccurrences(resume, item.term) > 0;
      const inMustHave =
        new RegExp(`(?:required|must|minimum|proficient)[^.\\n]{0,90}${escapeRegex(item.term)}`, 'i').test(jd) ||
        new RegExp(`${escapeRegex(item.term)}[^.\\n]{0,60}(?:required|must|essential)`, 'i').test(jd);

      const score = count * 18 + (inMustHave ? 28 : 0) + (item.term.includes(' ') ? 10 : 0);
      foundMap.set(item.term.toLowerCase(), {
        keyword: item.term,
        category: item.category,
        mentions: count,
        weightScore: score,
        priority: inMustHave || count >= 3 ? 'Critical' : count >= 2 ? 'High' : 'Supporting',
        inResume,
      });
    }
  }

  // 2. Extract capitalized multi-word terms / acronyms and frequent technical tokens from JD
  const tokenCounts = new Map();
  const words = jd.match(/\b[A-Za-z][A-Za-z0-9+#./-]{2,}\b/g) || [];
  for (const rawWord of words) {
    const lower = rawWord.toLowerCase();
    if (STOPWORDS.has(lower) || /^\d+$/.test(lower) || lower.length < 3) continue;
    if (foundMap.has(lower)) continue;
    const prev = tokenCounts.get(lower) || { label: rawWord, count: 0 };
    prev.count += 1;
    // Prefer capitalized/acronym spelling
    if (/^[A-Z]{2,}$/.test(rawWord)) prev.label = rawWord;
    tokenCounts.set(lower, prev);
  }

  const extraTokens = [...tokenCounts.entries()]
    .filter(([, info]) => info.count >= 2 || /^[A-Z]{2,6}$/.test(info.label))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 14);

  for (const [lower, info] of extraTokens) {
    if (foundMap.has(lower)) continue;
    const inResume = countOccurrences(resume, info.label) > 0;
    const isAcronym = /^[A-Z]{2,6}$/.test(info.label);
    const score = info.count * 14 + (isAcronym ? 12 : 0);
    foundMap.set(lower, {
      keyword: info.label,
      category: isAcronym ? 'Tool/Standard' : 'Core Skill',
      mentions: info.count,
      weightScore: score,
      priority: info.count >= 4 ? 'Critical' : info.count >= 2 ? 'High' : 'Supporting',
      inResume,
    });
  }

  const ranked = [...foundMap.values()]
    .sort((a, b) => b.weightScore - a.weightScore || b.mentions - a.mentions)
    .slice(0, 18)
    .map((item, idx) => ({
      rank: idx + 1,
      keyword: item.keyword,
      category: item.category,
      priority: idx < 5 ? 'Critical' : idx < 11 ? 'High' : 'Supporting',
      mentions: item.mentions,
      inResume: item.inResume,
    }));

  return ranked;
}

function computeClientPreferenceFit({ clientProfile = {}, position = '', location = '', jobDescription = '' }) {
  const jdLower = `${position} ${location} ${jobDescription}`.toLowerCase();
  const checks = [];
  let points = 0;
  let totalWeight = 0;

  // 1. Target Roles alignment (weight 35)
  const roles = Array.isArray(clientProfile.targetRoles) ? clientProfile.targetRoles : [];
  if (roles.length > 0) {
    totalWeight += 35;
    const posLower = `${position} ${jobDescription.slice(0, 400)}`.toLowerCase();
    const roleMatch = roles.some((role) => {
      const words = String(role || '')
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3);
      return words.some((w) => posLower.includes(w));
    });
    if (roleMatch) {
      points += 35;
      checks.push({ label: 'Target Role', status: 'match', note: 'Aligns with target role list.' });
    } else {
      points += 14;
      checks.push({ label: 'Target Role', status: 'review', note: `Title "${position || 'Role'}" differs from primary target roles.` });
    }
  }

  // 2. Work arrangement (weight 25)
  const prefWork = String(clientProfile.workType || '').toLowerCase();
  if (prefWork && prefWork !== 'not provided') {
    totalWeight += 25;
    const wantsRemote = prefWork.includes('remote');
    const wantsHybrid = prefWork.includes('hybrid');
    const wantsOnsite = prefWork.includes('on-site') || prefWork.includes('onsite');
    const jdRemote = /\bremote\b/i.test(jdLower);
    const jdHybrid = /\bhybrid\b/i.test(jdLower);
    const jdOnsite = /\b(on-site|onsite|in-office|in person)\b/i.test(jdLower);

    if ((jdRemote && wantsRemote) || (jdHybrid && wantsHybrid) || (jdOnsite && wantsOnsite) || (!jdRemote && !jdHybrid && !jdOnsite)) {
      points += 25;
      checks.push({ label: 'Work Mode', status: 'match', note: 'Work arrangement is compatible.' });
    } else {
      points += 6;
      checks.push({ label: 'Work Mode', status: 'conflict', note: `Client prefers ${clientProfile.workType}.` });
    }
  }

  // 3. Sponsorship / Authorization (weight 20)
  const sponsorship = String(clientProfile.sponsorship || '').toLowerCase();
  if (sponsorship && sponsorship !== 'not provided') {
    totalWeight += 20;
    const needsSponsorship = /^yes\b|require/i.test(sponsorship);
    const jdNoSponsor = /\b(no sponsorship|unable to sponsor|without sponsorship|us citizen only|security clearance)\b/i.test(jdLower);
    if (needsSponsorship && jdNoSponsor) {
      checks.push({ label: 'Sponsorship', status: 'conflict', note: 'JD restricts visa sponsorship.' });
    } else {
      points += 20;
      checks.push({ label: 'Sponsorship', status: 'match', note: 'No authorization conflict detected.' });
    }
  }

  // 4. Industry / Specialization (weight 20)
  const industryStr = `${clientProfile.targetIndustries || ''} ${clientProfile.specialization || ''}`.toLowerCase();
  const indWords = industryStr.split(/[\s,;/]+/).filter((w) => w.length > 3 && !STOPWORDS.has(w));
  if (indWords.length > 0) {
    totalWeight += 20;
    const matchedInd = indWords.filter((w) => jdLower.includes(w));
    if (matchedInd.length > 0) {
      points += 20;
      checks.push({ label: 'Industry', status: 'match', note: `Matches ${matchedInd.slice(0, 2).join(', ')}.` });
    } else {
      points += 10;
      checks.push({ label: 'Industry', status: 'review', note: 'Adjacent industry — verify relevance.' });
    }
  }

  const jobMatchScore = totalWeight > 0 ? Math.round((points / totalWeight) * 100) : 75;
  return { jobMatchScore, checks };
}

export function deterministicWorkshopAnalysis({
  company = '',
  position = '',
  location = '',
  jobDescription = '',
  clientProfile = {},
  resumeText = '',
}) {
  const rankedKeywords = extractDynamicKeywords(jobDescription, resumeText);
  const { mustHaves, responsibilities } = extractMustHaveLines(jobDescription);

  const totalKeywords = rankedKeywords.length;
  const matchedKeywords = rankedKeywords.filter((k) => k.inResume);
  const missingCritical = rankedKeywords.filter((k) => !k.inResume && k.priority === 'Critical');
  const missingHigh = rankedKeywords.filter((k) => !k.inResume && k.priority === 'High');

  // Weighted skill match (Critical = 3, High = 2, Supporting = 1)
  let earnedSkillWeight = 0;
  let totalSkillWeight = 0;
  for (const kw of rankedKeywords) {
    const w = kw.priority === 'Critical' ? 3 : kw.priority === 'High' ? 2 : 1;
    totalSkillWeight += w;
    if (kw.inResume) earnedSkillWeight += w;
  }

  const resumeSkillMatchScore =
    totalSkillWeight > 0
      ? Math.round((earnedSkillWeight / totalSkillWeight) * 100)
      : resumeText
        ? 60
        : 0;

  const { jobMatchScore, checks } = computeClientPreferenceFit({
    clientProfile,
    position,
    location,
    jobDescription,
  });

  // Overall JD Match blends weighted resume coverage + title/role overlap + preference fit
  const titleWords = String(position || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));
  const titleOverlap =
    titleWords.length > 0
      ? titleWords.filter((w) => String(resumeText || '').toLowerCase().includes(w)).length / titleWords.length
      : 0.5;

  const jdMatchScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(resumeSkillMatchScore * 0.65 + titleOverlap * 20 + jobMatchScore * 0.15)
    )
  );

  const conflicts = checks.filter((c) => c.status === 'conflict');
  const directive =
    conflicts.length > 0 || jobMatchScore < 45
      ? 'Decline'
      : jdMatchScore >= 65 && jobMatchScore >= 65
        ? 'Proceed'
        : 'Review';

  const conciseVerdict =
    directive === 'Proceed'
      ? `Strong match (${matchedKeywords.length}/${totalKeywords} ranked JD keywords on resume). Ready to tailor.`
      : directive === 'Decline'
        ? `Preference conflict (${conflicts[0]?.note || 'low fit'}). Confirm before spending time.`
        : `Moderate match — ${missingCritical.length} critical keyword${missingCritical.length === 1 ? '' : 's'} to surface truthfully from client history.`;

  const yearsMatch = String(jobDescription || '').match(/(\d+)\+?\s*(?:to\s*\d+\s*)?years/i);

  return {
    matchSummary: {
      jobMatchScore,
      jdMatchScore,
      resumeSkillMatchScore,
      directive,
      verdict: conciseVerdict,
      matchedSkillsCount: matchedKeywords.length,
      totalSkillsCount: totalKeywords,
      preferenceChecks: checks,
    },
    jdDecomposition: {
      roleSummary: `${position || 'Target Role'}${company ? ` at ${company}` : ''}${location ? ` (${location})` : ''}`,
      senioritySignal: yearsMatch ? `${yearsMatch[1]}+ years experience requested` : 'Not explicitly stated',
      rankedKeywords,
      mustHaves,
      responsibilities,
      missingCriticalKeywords: missingCritical.map((k) => k.keyword),
      missingHighKeywords: missingHigh.map((k) => k.keyword),
    },
  };
}

/**
 * Runs Workshop Match + JD Decomposition using HF LLM when configured,
 * otherwise uses the deterministic NLP engine cleanly.
 */
export async function analyzeWorkshopMatchAndJD(params) {
  const base = deterministicWorkshopAnalysis(params);

  if (!process.env.HF_TOKEN || String(params.jobDescription || '').trim().length < 60) {
    return { ...base, mode: 'instant_analyzer' };
  }

  try {
    const model = process.env.HF_MODEL || 'openai/gpt-oss-120b:groq';
    const response = await fetch('https://router.huggingface.co/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.HF_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 2200,
        messages: [
          {
            role: 'system',
            content: `You are ApplyLoop's concise Job Match & Job Description Decomposition engine.
Decompose the Job Description, extract and rank the top 12-16 most important keywords/skills by hiring impact, and compute concise scores.
Return ONLY valid JSON:
{
  "jobMatchScore": 0,
  "jdMatchScore": 0,
  "resumeSkillMatchScore": 0,
  "directive": "Proceed|Review|Decline",
  "verdict": "One concise sentence (<= 140 chars).",
  "senioritySignal": "e.g. 5+ years, Senior IC",
  "mustHaves": ["short requirement"],
  "responsibilities": ["short responsibility"],
  "rankedKeywords": [
    { "rank": 1, "keyword": "Exact term", "category": "Core Skill|Tool/Tech|Domain|Compliance/Standard|Leadership|Qualification", "priority": "Critical|High|Supporting", "inResume": true }
  ]
}`,
          },
          {
            role: 'user',
            content: `ROLE: ${params.position || 'Not stated'} at ${params.company || 'Not stated'} (${params.location || 'Not stated'})
CLIENT PREFERENCES: Roles=${(params.clientProfile?.targetRoles || []).slice(0, 8).join(', ')}; WorkMode=${params.clientProfile?.workType || ''}; Sponsorship=${params.clientProfile?.sponsorship || ''}; Salary=${params.clientProfile?.salaryExpectation || ''}
JOB DESCRIPTION:\n${String(params.jobDescription || '').slice(0, 9000)}
CLIENT RESUME:\n${String(params.resumeText || '').slice(0, 9000)}`,
          },
        ],
      }),
    });

    const payload = await response.json().catch(() => ({}));
    const content = String(payload?.choices?.[0]?.message?.content || '').trim();
    const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (response.ok && start !== -1 && end !== -1) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      const rankedKeywords = Array.isArray(parsed.rankedKeywords) && parsed.rankedKeywords.length > 0
        ? parsed.rankedKeywords.slice(0, 18).map((k, idx) => ({
            rank: Number(k.rank) || idx + 1,
            keyword: String(k.keyword || '').trim(),
            category: String(k.category || 'Core Skill').trim(),
            priority: ['Critical', 'High', 'Supporting'].includes(k.priority) ? k.priority : idx < 5 ? 'Critical' : 'High',
            mentions: countOccurrences(params.jobDescription, k.keyword),
            inResume: typeof k.inResume === 'boolean' ? k.inResume : countOccurrences(params.resumeText, k.keyword) > 0,
          })).filter((k) => k.keyword)
        : base.jdDecomposition.rankedKeywords;

      const matchedCount = rankedKeywords.filter((k) => k.inResume).length;
      const clamp = (v, fb) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : fb);

      return {
        mode: 'llm_analyzer',
        model,
        matchSummary: {
          jobMatchScore: clamp(parsed.jobMatchScore, base.matchSummary.jobMatchScore),
          jdMatchScore: clamp(parsed.jdMatchScore, base.matchSummary.jdMatchScore),
          resumeSkillMatchScore: clamp(parsed.resumeSkillMatchScore, base.matchSummary.resumeSkillMatchScore),
          directive: ['Proceed', 'Review', 'Decline'].includes(parsed.directive) ? parsed.directive : base.matchSummary.directive,
          verdict: String(parsed.verdict || base.matchSummary.verdict).slice(0, 220),
          matchedSkillsCount: matchedCount,
          totalSkillsCount: rankedKeywords.length,
          preferenceChecks: base.matchSummary.preferenceChecks,
        },
        jdDecomposition: {
          roleSummary: base.jdDecomposition.roleSummary,
          senioritySignal: String(parsed.senioritySignal || base.jdDecomposition.senioritySignal),
          rankedKeywords,
          mustHaves: Array.isArray(parsed.mustHaves) && parsed.mustHaves.length ? parsed.mustHaves.slice(0, 6) : base.jdDecomposition.mustHaves,
          responsibilities: Array.isArray(parsed.responsibilities) && parsed.responsibilities.length ? parsed.responsibilities.slice(0, 6) : base.jdDecomposition.responsibilities,
          missingCriticalKeywords: rankedKeywords.filter((k) => !k.inResume && k.priority === 'Critical').map((k) => k.keyword),
          missingHighKeywords: rankedKeywords.filter((k) => !k.inResume && k.priority === 'High').map((k) => k.keyword),
        },
      };
    }
  } catch (err) {
    console.warn('Workshop LLM analysis fallback:', err?.message || err);
  }

  return { ...base, mode: 'instant_analyzer' };
}

/**
 * Deterministic Nit-Picky "Assumed Declined" Resume Autopsy fallback
 * (runs when HF_TOKEN is not set so Applicants still get an uncompromising, specific audit).
 */
export function runDeterministicNitPickyAudit({
  company = '',
  position = '',
  jobDescription = '',
  tailoredResumeText = '',
}) {
  const resume = String(tailoredResumeText || '');
  const { jdDecomposition, matchSummary } = deterministicWorkshopAnalysis({
    company,
    position,
    jobDescription,
    resumeText: resume,
  });

  const checks = [];
  const assumedRejectionReasons = [];
  const nitPickyFindings = [];
  const issues = [];
  const recommendations = [];

  // 1. Check critical keyword gaps
  const missingCrit = jdDecomposition.missingCriticalKeywords || [];
  const strongKw = jdDecomposition.rankedKeywords.filter((k) => k.inResume).map((k) => k.keyword);
  const weakKw = jdDecomposition.rankedKeywords.filter((k) => !k.inResume).map((k) => k.keyword);

  if (missingCrit.length > 0) {
    checks.push({
      label: 'Critical JD Keyword Coverage',
      status: missingCrit.length >= 3 ? 'fail' : 'warning',
      finding: `${missingCrit.length} top-ranked JD keywords are missing: ${missingCrit.slice(0, 5).join(', ')}.`,
      recommendation: `Where truthfully supported by the client's actual work, weave exact phrasing for ${missingCrit.slice(0, 4).join(', ')} into Summary, Technical Skills, and top bullets.`,
    });
    assumedRejectionReasons.push(
      `ATS keyword filter likely down-ranked the resume for missing critical JD terms: ${missingCrit.slice(0, 4).join(', ')}.`
    );
    nitPickyFindings.push({
      section: 'Technical Skills & Experience',
      severity: 'critical',
      exactIssue: `Missing top-ranked JD terminology (${missingCrit.slice(0, 4).join(', ')}).`,
      whyItCausesRejection: 'Recruiters scan the top half of page 1 for exact JD terms within 6 seconds.',
      exactFix: 'Surface supported synonyms/equivalents using the exact JD phrasing where factually accurate.',
    });
    issues.push(`Missing critical JD keywords: ${missingCrit.slice(0, 5).join(', ')}.`);
    recommendations.push(`Truthfully align terminology with missing critical terms (${missingCrit.slice(0, 4).join(', ')}) in Summary and top experience bullets.`);
  } else {
    checks.push({
      label: 'Critical JD Keyword Coverage',
      status: 'pass',
      finding: 'All top-ranked critical JD keywords appear in the resume.',
      recommendation: '',
    });
  }

  // 2. Check quantified impact / metrics density
  const bulletLines = resume.split('\n').filter((l) => /^\s*[-•●*]/.test(l));
  const metricBullets = bulletLines.filter((l) => /\b\d+(?:[%+kKmMbB]|\s*(?:years?|months?|audits?|forms?|clients?|patients?|projects?|teams?|people|\$))/i.test(l) || /\$\d/.test(l));
  const metricRatio = bulletLines.length > 0 ? metricBullets.length / bulletLines.length : 0;

  if (metricRatio < 0.35) {
    checks.push({
      label: 'Quantified Impact & Evidence',
      status: 'warning',
      finding: `Only ${metricBullets.length} of ${bulletLines.length || 1} bullets contain concrete numbers or scope metrics.`,
      recommendation: 'Lead with measurable scope/outcomes already present in the source resume (volume, cadence, audit counts, team size, dollar/percent impact).',
    });
    assumedRejectionReasons.push(
      `Hiring manager saw task-heavy bullets (${metricBullets.length}/${bulletLines.length} quantified) instead of outcome-driven impact.`
    );
    nitPickyFindings.push({
      section: 'Professional Experience',
      severity: 'high',
      exactIssue: `${bulletLines.length - metricBullets.length} bullets describe duties without measurable scope or outcome.`,
      whyItCausesRejection: 'In a competitive shortlist, duty-only bullets get passed over for candidates who prove scale and results.',
      exactFix: 'Front-load existing metrics and move the strongest quantified bullets to the top 3 bullets of the most recent role.',
    });
    recommendations.push('Move the highest-impact quantified bullets to the top 3 positions under the most recent employer.');
  } else {
    checks.push({
      label: 'Quantified Impact & Evidence',
      status: 'pass',
      finding: `${metricBullets.length}/${bulletLines.length} bullets include concrete scope or metrics.`,
      recommendation: '',
    });
  }

  // 3. Check Summary specificity to target role
  const summarySection = resume.match(/SUMMARY\s*\n([\s\S]*?)(?:\n\n|\nTECHNICAL SKILLS|\nSKILLS)/i)?.[1] || '';
  const targetTitleTokens = String(position || '').toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !STOPWORDS.has(w));
  const summaryHasTargetTitle = targetTitleTokens.some((t) => summarySection.toLowerCase().includes(t));

  if (!summarySection.trim() || !summaryHasTargetTitle) {
    checks.push({
      label: 'Summary-to-Role Alignment',
      status: 'warning',
      finding: `The opening Summary does not immediately mirror "${position || 'the target role'}".`,
      recommendation: `Open the first sentence of SUMMARY with truthful positioning tailored directly toward ${position || 'the target role'}.`,
    });
    assumedRejectionReasons.push(
      `6-second recruiter skim failed: the top summary doesn't explicitly anchor the candidate to "${position || 'this role'}".`
    );
    nitPickyFindings.push({
      section: 'Summary',
      severity: 'high',
      exactIssue: `Opening summary feels generic rather than tailored to "${position || 'target position'}".`,
      whyItCausesRejection: 'Recruiters reject resumes that look mass-applied instead of purpose-built for the requisition.',
      exactFix: `Tailor sentence 1 of SUMMARY to bridge the candidate's proven background directly to ${position || 'the target role'}'s core problem.`,
    });
    recommendations.push(`Tighten the first sentence of SUMMARY so it mirrors the core scope of ${position || 'the target role'}.`);
  } else {
    checks.push({
      label: 'Summary-to-Role Alignment',
      status: 'pass',
      finding: 'Opening summary directly aligns with the target role focus.',
      recommendation: '',
    });
  }

  // 4. Passive / weak verb & formatting nitpicks
  const weakOpeners = bulletLines.filter((b) =>
    /^\s*[-•●*]\s*(?:responsible for|helped|assisted|worked on|duties included|tasked with|participated in)/i.test(b)
  );
  if (weakOpeners.length > 0) {
    checks.push({
      label: 'Action Verb Strength',
      status: 'warning',
      finding: `${weakOpeners.length} bullet(s) start with passive phrases ("Responsible for", "Assisted", "Worked on").`,
      recommendation: 'Replace passive openers with sharp, accurate ownership verbs (e.g., Conducted, Executed, Led, Audited, Implemented).',
    });
    nitPickyFindings.push({
      section: 'Professional Experience',
      severity: 'nitpick',
      exactIssue: `Passive bullet openers detected (${weakOpeners.length} occurrence${weakOpeners.length === 1 ? '' : 's'}).`,
      whyItCausesRejection: 'Weak verbs signal junior execution even when the candidate has senior ownership.',
      exactFix: 'Rewrite passive openers with direct past/present action verbs matching the tense of each role.',
    });
    recommendations.push('Replace weak/passive bullet openers ("Responsible for", "Assisted") with strong action verbs.');
  }

  // 5. Tense consistency check in current vs past roles
  const hasSummaryHeading = /\bSUMMARY\b/.test(resume);
  const hasSkillsHeading = /\b(?:TECHNICAL\s+)?SKILLS\b/.test(resume);
  const hasExpHeading = /\bPROFESSIONAL EXPERIENCE\b/.test(resume);
  const hasEduHeading = /\bEDUCATION\b/.test(resume);
  const missingSections = [
    !hasSummaryHeading && 'SUMMARY',
    !hasSkillsHeading && 'TECHNICAL SKILLS',
    !hasExpHeading && 'PROFESSIONAL EXPERIENCE',
    !hasEduHeading && 'EDUCATION',
  ].filter(Boolean);

  if (missingSections.length > 0) {
    checks.push({
      label: 'ApplyLoop Master Template Structure',
      status: 'fail',
      finding: `Missing standard template heading(s): ${missingSections.join(', ')}.`,
      recommendation: `Use ApplyLoop's standard headings (${missingSections.join(', ')}) so ATS parsers cleanly bucket every section.`,
    });
    assumedRejectionReasons.push(
      `Non-standard section headings (${missingSections.join(', ')} missing) risk ATS parsing errors.`
    );
    issues.push(`Missing standard ApplyLoop template heading(s): ${missingSections.join(', ')}.`);
  } else {
    checks.push({
      label: 'ApplyLoop Master Template Structure',
      status: 'pass',
      finding: 'All standard ApplyLoop Master Template sections (SUMMARY, TECHNICAL SKILLS, PROFESSIONAL EXPERIENCE, EDUCATION) are cleanly structured.',
      recommendation: '',
    });
  }

  const penalty =
    missingCrit.length * 7 +
    (metricRatio < 0.35 ? 10 : 0) +
    (!summaryHasTargetTitle ? 9 : 0) +
    weakOpeners.length * 3 +
    missingSections.length * 8;

  const atsScore = Math.max(25, Math.min(96, Math.round(matchSummary.resumeSkillMatchScore * 0.5 + 50 - penalty * 0.6)));
  const rejectionRisk = atsScore >= 80 ? 'Low' : atsScore >= 62 ? 'Medium' : 'High';

  return {
    atsScore,
    rejectionRisk,
    assumedDeclinedMode: true,
    summary:
      assumedRejectionReasons.length > 0
        ? `Assumed-Declined Autopsy (${rejectionRisk} rejection risk): ${assumedRejectionReasons[0]}`
        : `Assumed-Declined Autopsy (${rejectionRisk} rejection risk): Strong ATS alignment (${atsScore}%). Apply the polish nitpicks below to maximize shortlist conversion.`,
    assumedRejectionReasons:
      assumedRejectionReasons.length > 0
        ? assumedRejectionReasons
        : ['No fatal ATS blockers found — minor polish opportunities noted to stand out against top 5% finalists.'],
    nitPickyFindings,
    checks,
    keywordFindings: {
      strong: strongKw.slice(0, 12),
      weak: weakKw.slice(0, 12),
      missingCritical: missingCrit.slice(0, 8),
    },
    issues,
    recommendations:
      recommendations.length > 0
        ? recommendations
        : ['Verify bullet order puts the most JD-relevant achievements in the top 3 bullets of the latest role.'],
  };
}
