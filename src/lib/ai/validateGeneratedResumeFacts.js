/**
 * Identify high-confidence factual discrepancies between a candidate's source
 * resume and an AI-generated resume. This is an advisory detector, not proof
 * that an output is otherwise truthful. In particular, it cannot understand
 * whether unchanged numbers are attached to invented claims or outcomes.
 *
 * Do not log the inputs or the returned issues: they may include personal data.
 */

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:linkedin|github|gitlab)\.com\/[^\s<>"']+/gi;
const PERCENT_PATTERN = /\b\d+(?:\.\d+)?\s*%/g;
const YEAR_PATTERN = /\b(?:19|20)\d{2}\b/g;
const PHONE_PATTERN = /(?<![\w@])\+?\d[\d() .-]{5,}\d(?![\w@])/g;

function matches(text, pattern) {
  return Array.from(String(text || '').matchAll(pattern), ([value]) => value);
}

function normaliseUrl(value) {
  return value
    .replace(/[.,;:!?]+$/, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function normalisePhone(value) {
  return value.replace(/\D/g, '');
}

function candidatePhones(text) {
  return matches(text, PHONE_PATTERN).filter((value) => {
    const digits = normalisePhone(value);
    if (digits.length < 7 || digits.length > 15) return false;
    // A YYYY-YYYY date range is not a telephone number.
    if (/^(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}$/.test(value.trim())) {
      return false;
    }
    // Long contiguous numerals are not reliably identifiable as phone numbers.
    return /^\s*\+/.test(value) || /[().\s-]/.test(value);
  });
}

function collectIssues({ source, generated, type, pattern, normalise }) {
  const evidenced = new Set(matches(source, pattern).map(normalise));
  const reported = new Set();
  const issues = [];

  for (const value of matches(generated, pattern)) {
    const key = normalise(value);
    if (evidenced.has(key) || reported.has(key)) continue;
    reported.add(key);
    issues.push({
      type,
      value: value.trim(),
      message: `Generated ${type} does not appear in the source resume.`,
    });
  }
  return issues;
}

function collectPhoneIssues(source, generated) {
  const evidenced = new Set(candidatePhones(source).map(normalisePhone));
  const reported = new Set();
  const issues = [];
  for (const value of candidatePhones(generated)) {
    const key = normalisePhone(value);
    if (evidenced.has(key) || reported.has(key)) continue;
    reported.add(key);
    issues.push({
      type: 'phone',
      value: value.trim(),
      message: 'Generated phone number does not appear in the source resume.',
    });
  }
  return issues;
}

/**
 * Returns suspicious claims for human review. `issues.length === 0` means
 * that these specific checks found no discrepancies, NOT that the generated
 * resume is factually verified.
 */
export function validateGeneratedResumeFacts({
  sourceResumeText,
  generatedResumeText,
}) {
  const source = String(sourceResumeText || '');
  const generated = String(generatedResumeText || '');
  if (!source.trim()) {
    throw new Error('Source resume text is required for factual validation.');
  }
  if (!generated.trim()) {
    throw new Error('Generated resume text is required for factual validation.');
  }

  const issues = [
    ...collectIssues({
      source, generated, type: 'email', pattern: EMAIL_PATTERN,
      normalise: (value) => value.toLowerCase(),
    }),
    ...collectIssues({
      source, generated, type: 'url', pattern: URL_PATTERN,
      normalise: normaliseUrl,
    }),
    ...collectPhoneIssues(source, generated),
    ...collectIssues({
      source, generated, type: 'percentage', pattern: PERCENT_PATTERN,
      normalise: (value) => String(Number.parseFloat(value)),
    }),
    ...collectIssues({
      source, generated, type: 'year', pattern: YEAR_PATTERN,
      normalise: (value) => value,
    }),
  ];

  return {
    issues,
    hasPotentialFabrications: issues.length > 0,
    // This is deliberately a fixed disclosure of what the validator checks.
    checkedCategories: ['email', 'url', 'phone', 'percentage', 'year'],
    requiresHumanReview: true,
  };
}

export function applyGeneratedResumeFactsPolicy({
  sourceResumeText,
  generatedResumeText,
  mode = 'enforce',
}) {
  if (mode !== 'enforce' && mode !== 'report') {
    throw new Error('Unsupported factual-validation mode.');
  }

  const report = validateGeneratedResumeFacts({
    sourceResumeText,
    generatedResumeText,
  });

  if (mode === 'enforce' && report.hasPotentialFabrications) {
    const error = new Error(
      'The generated resume contains potentially unsupported facts. Please retry or request review.'
    );
    error.statusCode = 422;
    error.code = 'UNSUPPORTED_RESUME_FACTS';
    throw error;
  }

  return report;
}
