import { computeThreeLensScores } from './threeLensResumeScorer.js';
import { DEFAULT_EVALUATION_THRESHOLDS } from './evaluationRubric.js';

export const DEFAULT_JUDGE_SYSTEM_PROMPT = [
  'You are an impartial Senior Hiring Manager, Executive Recruiter, and Prompt Systems Auditor serving as an AI Judge for ApplyLoop.',
  'Evaluate resumes ruthlessly on: (1) ATS & JD keyword alignment, (2) 100% factual fidelity to the original source resume (zero hallucinations or missing company names), (3) quantified impact & crisp wording, (4) executive formatting compliance, and (5) head-to-head parity against the Golden Reference Resume (when provided).',
  'When comparing an Old Prompt vs. a New Prompt, diagnose the exact prompt-level cause of quality differences and recommend concrete prompt edits.',
].join('\n');

function clampScore(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function countQuantifiedMetrics(text = '') {
  const matches = String(text || '').match(
    /(\$[\d,.]+[kKmMbB]?|\b\d+(?:\.\d+)?%|\b\d+\+\s*(?:years?|clients?|projects?|users?|engineers?|team)?|\b\d{1,3}(?:,\d{3})+\b)/g
  );
  return matches ? matches.length : 0;
}

/**
 * Inspects wording density, section structure, formatting compliance, and 3-Lens scores
 * for a single resume (Golden, Old Prompt output, New Prompt output, or Model output).
 */
export function analyzeResumeStructureAndWords(resumeText = '', jobDescription = '') {
  const text = String(resumeText || '').trim();
  if (!text) {
    return {
      wordCount: 0,
      charCount: 0,
      lineCount: 0,
      bulletCount: 0,
      avgWordsPerBullet: 0,
      quantifiedMetrics: 0,
      sectionsPresent: {
        summary: false,
        skills: false,
        experience: false,
        education: false,
      },
      formattingScore: 0,
      formattingIssues: ['Resume text is empty.'],
      threeLens: {
        atsScore: 0,
        recruiterScore: 0,
        hiringManagerScore: 0,
        overallScore: 0,
        matchedKeywords: [],
        missingKeywords: [],
      },
    };
  }

  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const bulletLines = lines.filter((l) => /^[-•*]\s+\S/.test(l));
  const bulletCount = bulletLines.length;
  const avgWordsPerBullet =
    bulletCount > 0
      ? Math.round(
          bulletLines.reduce((sum, l) => sum + l.replace(/^[-•*]\s+/, '').split(/\s+/).filter(Boolean).length, 0) /
            bulletCount
        )
      : 0;
  const quantifiedMetrics = countQuantifiedMetrics(text);

  const sectionsPresent = {
    summary: /\b(PROFESSIONAL\s+SUMMARY|EXECUTIVE\s+SUMMARY|SUMMARY|PROFILE)\b/i.test(text),
    skills: /\b(TECHNICAL\s+SKILLS|CORE\s+COMPETENCIES|SKILLS|TECHNOLOGIES)\b/i.test(text),
    experience: /\b(PROFESSIONAL\s+EXPERIENCE|WORK\s+EXPERIENCE|EXPERIENCE|EMPLOYMENT)\b/i.test(text),
    education: /\b(EDUCATION|ACADEMIC|CERTIFICATIONS)\b/i.test(text),
  };

  const formattingIssues = [];
  let formattingScore = 100;

  const presentCount = Object.values(sectionsPresent).filter(Boolean).length;
  if (presentCount < 4) {
    const missingNames = Object.entries(sectionsPresent)
      .filter(([, ok]) => !ok)
      .map(([k]) => k);
    formattingScore -= (4 - presentCount) * 10;
    formattingIssues.push(`Missing section header(s): ${missingNames.join(', ')}`);
  }

  if (bulletCount < 4) {
    formattingScore -= 12;
    formattingIssues.push(`Low bullet structure (${bulletCount} bullet lines found)`);
  }
  if (avgWordsPerBullet > 34) {
    formattingScore -= 10;
    formattingIssues.push(`Dense bullets (avg ${avgWordsPerBullet} words/bullet; ideal 12–28)`);
  } else if (bulletCount > 0 && avgWordsPerBullet < 7) {
    formattingScore -= 8;
    formattingIssues.push(`Fragmented bullets (avg ${avgWordsPerBullet} words/bullet)`);
  }

  if (wordCount < 220) {
    formattingScore -= 15;
    formattingIssues.push(`Too short (${wordCount} words; ideal 350–850)`);
  } else if (wordCount > 1100) {
    formattingScore -= 10;
    formattingIssues.push(`Too verbose (${wordCount} words; ideal 350–850)`);
  }

  if (/```|\*\*[^*]+\*\*|^\s*\|.*\|/m.test(text)) {
    formattingScore -= 10;
    formattingIssues.push('Contains raw markdown syntax (code fences, **bold**, or tables)');
  }

  formattingScore = Math.max(0, Math.min(100, Math.round(formattingScore)));

  const threeLens = computeThreeLensScores({
    resumeText: text,
    jobDescription,
  });

  return {
    wordCount,
    charCount: text.length,
    lineCount: lines.length,
    bulletCount,
    avgWordsPerBullet,
    quantifiedMetrics,
    sectionsPresent,
    formattingScore,
    formattingIssues,
    threeLens,
  };
}

/**
 * Performs deterministic 3-way Resume-to-Resume-to-Resume comparison:
 * Golden Reference vs. Old Prompt Output vs. New Prompt Output.
 */
export function compareThreeResumes({
  goldenResumeText = '',
  oldResumeText = '',
  newResumeText = '',
  jobDescription = '',
  goldenExternalScore = null,
}) {
  const hasGolden = Boolean(String(goldenResumeText || '').trim());
  const golden = hasGolden
    ? analyzeResumeStructureAndWords(goldenResumeText, jobDescription)
    : null;
  const oldPrompt = analyzeResumeStructureAndWords(oldResumeText, jobDescription);
  const newPrompt = analyzeResumeStructureAndWords(newResumeText, jobDescription);

  const deltaBetween = (a, b) => {
    if (!a || !b) return null;
    return {
      overall: a.threeLens.overallScore - b.threeLens.overallScore,
      ats: a.threeLens.atsScore - b.threeLens.atsScore,
      recruiter: a.threeLens.recruiterScore - b.threeLens.recruiterScore,
      hiringManager: a.threeLens.hiringManagerScore - b.threeLens.hiringManagerScore,
      formatting: a.formattingScore - b.formattingScore,
      wordCount: a.wordCount - b.wordCount,
      bulletCount: a.bulletCount - b.bulletCount,
      quantifiedMetrics: a.quantifiedMetrics - b.quantifiedMetrics,
    };
  };

  const oldMatchedSet = new Set((oldPrompt.threeLens.matchedKeywords || []).map((k) => k.toLowerCase()));
  const newMatchedSet = new Set((newPrompt.threeLens.matchedKeywords || []).map((k) => k.toLowerCase()));
  const goldenMatchedSet = new Set((golden?.threeLens?.matchedKeywords || []).map((k) => k.toLowerCase()));

  const gainedInNew = (newPrompt.threeLens.matchedKeywords || []).filter(
    (k) => !oldMatchedSet.has(k.toLowerCase())
  );
  const lostInNew = (oldPrompt.threeLens.matchedKeywords || []).filter(
    (k) => !newMatchedSet.has(k.toLowerCase())
  );
  const stillMissingVsGolden = golden
    ? (golden.threeLens.matchedKeywords || []).filter((k) => !newMatchedSet.has(k.toLowerCase()))
    : [];
  const beatGoldenKeywords = golden
    ? (newPrompt.threeLens.matchedKeywords || []).filter((k) => !goldenMatchedSet.has(k.toLowerCase()))
    : [];

  const newComposite = Math.round(newPrompt.threeLens.overallScore * 0.8 + newPrompt.formattingScore * 0.2);
  const oldComposite = Math.round(oldPrompt.threeLens.overallScore * 0.8 + oldPrompt.formattingScore * 0.2);

  let deterministicWinner = 'TIE';
  if (newComposite >= oldComposite + 2) deterministicWinner = 'NEW_PROMPT';
  else if (oldComposite >= newComposite + 2) deterministicWinner = 'OLD_PROMPT';

  return {
    hasGolden,
    goldenExternalScore:
      goldenExternalScore !== null && goldenExternalScore !== '' && Number.isFinite(Number(goldenExternalScore))
        ? clampScore(goldenExternalScore)
        : null,
    golden,
    oldPrompt,
    newPrompt,
    deltas: {
      newVsOld: deltaBetween(newPrompt, oldPrompt),
      newVsGolden: hasGolden ? deltaBetween(newPrompt, golden) : null,
      oldVsGolden: hasGolden ? deltaBetween(oldPrompt, golden) : null,
    },
    keywordDiff: {
      gainedInNew: gainedInNew.slice(0, 15),
      lostInNew: lostInNew.slice(0, 15),
      stillMissingVsGolden: stillMissingVsGolden.slice(0, 15),
      beatGoldenKeywords: beatGoldenKeywords.slice(0, 15),
    },
    composites: {
      golden: hasGolden ? Math.round(golden.threeLens.overallScore * 0.8 + golden.formattingScore * 0.2) : null,
      oldPrompt: oldComposite,
      newPrompt: newComposite,
    },
    deterministicWinner,
  };
}

/**
 * Builds the 3-way AI Judge prompt comparing Golden vs Old Prompt vs New Prompt
 * AND diagnosing the actual prompt instructions to explain WHY one outperformed the other.
 */
export function buildThreeWayJudgePrompt({
  customJudgePrompt = '',
  sourceResumeText = '',
  jobDescription = '',
  goldenResumeText = '',
  goldenExternalScore = null,
  oldResumeText = '',
  newResumeText = '',
  oldPromptLabel = 'Old / Baseline Prompt',
  newPromptLabel = 'New / Candidate Prompt',
  oldPromptText = '',
  newPromptText = '',
  minPassScore = DEFAULT_EVALUATION_THRESHOLDS.minJudgeScore,
}) {
  const baseInstructions = String(customJudgePrompt || '').trim() || DEFAULT_JUDGE_SYSTEM_PROMPT;

  const systemPrompt = [
    baseInstructions,
    '',
    'You are judging a 3-way head-to-head Prompt Arena test: GOLDEN REFERENCE RESUME (if provided) vs. OLD PROMPT RESUME vs. NEW PROMPT RESUME.',
    'You must also DIAGNOSE the Old Prompt vs. New Prompt instructions to explain what made one stronger and what exact prompt improvements should be made next.',
    `Passing score bar: >= ${minPassScore}/100 with zero factual fabrications.`,
    'Return ONLY a single valid JSON object (no markdown fences, no commentary outside JSON) with this exact schema:',
    '{',
    '  "vote": "NEW_PROMPT" | "OLD_PROMPT" | "NEITHER",',
    '  "goldenScore": <integer 0-100 or null if no golden provided>,',
    '  "oldPromptScore": <integer 0-100>,',
    '  "newPromptScore": <integer 0-100>,',
    '  "newBeatsGolden": true | false | null,',
    '  "wordingComparison": "<1-2 sentences comparing wording strength, action verbs, and keyword coverage across Golden, Old, and New>",',
    '  "formattingComparison": "<1-2 sentences comparing structure, conciseness, bullet quality, and template compliance across Golden, Old, and New>",',
    '  "promptDiagnosis": {',
    '    "rootCauseSummary": "<2 sentences explaining which prompt instructions caused the difference>",',
    '    "whatNewDidBetter": ["<concise point>", "<concise point>"],',
    '    "whatOldDidBetter": ["<concise point>", "<concise point>"],',
    '    "suggestedPromptEdits": ["<specific prompt instruction edit to make the winning prompt even stronger>"]',
    '  },',
    '  "recommendation": "<1-2 sentence final recommendation: Approve New Prompt, Keep Old Prompt, or Revise Both>"',
    '}',
  ].join('\n');

  const sections = [
    `=== TARGET JOB DESCRIPTION ===\n${String(jobDescription || '').slice(0, 4500)}`,
    `=== ORIGINAL SOURCE RESUME (GROUND TRUTH — ZERO HALLUCINATIONS ALLOWED) ===\n${String(sourceResumeText || '').slice(0, 4500)}`,
  ];

  if (String(goldenResumeText || '').trim()) {
    const ext = goldenExternalScore !== null && goldenExternalScore !== '' ? ` (External Score e.g. Resume Worded: ${goldenExternalScore}/100)` : '';
    sections.push(`=== GOLDEN REFERENCE RESUME${ext} ===\n${String(goldenResumeText).slice(0, 5000)}`);
  }

  sections.push(`=== RESUME A: ${oldPromptLabel} OUTPUT ===\n${String(oldResumeText || '').slice(0, 5000)}`);
  sections.push(`=== RESUME B: ${newPromptLabel} OUTPUT ===\n${String(newResumeText || '').slice(0, 5000)}`);

  if (String(oldPromptText || '').trim() || String(newPromptText || '').trim()) {
    sections.push(
      `=== OLD PROMPT INSTRUCTIONS (${oldPromptLabel}) ===\n${String(oldPromptText || '(Not provided)').slice(0, 2800)}`
    );
    sections.push(
      `=== NEW PROMPT INSTRUCTIONS (${newPromptLabel}) ===\n${String(newPromptText || '(Not provided)').slice(0, 2800)}`
    );
  }

  return {
    systemPrompt,
    userPrompt: sections.join('\n\n'),
  };
}

export function parseThreeWayJudgeResponse(rawText = '') {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        parsed = JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('AI Judge returned malformed non-JSON output.');
  }

  const rawVote = String(parsed.vote || '').toUpperCase().trim();
  const oldPromptScore = clampScore(parsed.oldPromptScore, 0);
  const newPromptScore = clampScore(parsed.newPromptScore, 0);
  const goldenScore =
    parsed.goldenScore === null || parsed.goldenScore === undefined
      ? null
      : clampScore(parsed.goldenScore, 0);

  const vote = ['NEW_PROMPT', 'OLD_PROMPT', 'NEITHER'].includes(rawVote)
    ? rawVote
    : newPromptScore > oldPromptScore
      ? 'NEW_PROMPT'
      : oldPromptScore > newPromptScore
        ? 'OLD_PROMPT'
        : 'NEITHER';

  const diag = parsed.promptDiagnosis && typeof parsed.promptDiagnosis === 'object' ? parsed.promptDiagnosis : {};
  const toList = (arr) =>
    Array.isArray(arr) ? arr.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5) : [];

  return {
    vote,
    goldenScore,
    oldPromptScore,
    newPromptScore,
    newBeatsGolden: typeof parsed.newBeatsGolden === 'boolean' ? parsed.newBeatsGolden : null,
    wordingComparison: String(parsed.wordingComparison || '').trim(),
    formattingComparison: String(parsed.formattingComparison || '').trim(),
    promptDiagnosis: {
      rootCauseSummary: String(diag.rootCauseSummary || '').trim(),
      whatNewDidBetter: toList(diag.whatNewDidBetter),
      whatOldDidBetter: toList(diag.whatOldDidBetter),
      suggestedPromptEdits: toList(diag.suggestedPromptEdits),
    },
    recommendation: String(parsed.recommendation || '').trim(),
  };
}

/**
 * Aggregates 3-way deterministic comparison + factual hard gates + Multi-AI Judge panel votes
 * into a crisp decision: APPROVE_NEW_PROMPT | KEEP_OLD_PROMPT | REVISE_BOTH.
 */
export function aggregatePromptArenaJudges({
  threeWay,
  oldFactual = null,
  newFactual = null,
  aiJudges = [],
  thresholds = {},
}) {
  const rules = {
    ...DEFAULT_EVALUATION_THRESHOLDS,
    ...(thresholds || {}),
  };

  const okJudges = (aiJudges || []).filter((j) => j.status === 'ok' && j.evaluation);
  const newVotes = okJudges.filter((j) => j.evaluation.vote === 'NEW_PROMPT').length;
  const oldVotes = okJudges.filter((j) => j.evaluation.vote === 'OLD_PROMPT').length;
  const neitherVotes = okJudges.filter((j) => j.evaluation.vote === 'NEITHER').length;

  const avgNewJudge =
    okJudges.length > 0
      ? Math.round(okJudges.reduce((s, j) => s + j.evaluation.newPromptScore, 0) / okJudges.length)
      : null;
  const avgOldJudge =
    okJudges.length > 0
      ? Math.round(okJudges.reduce((s, j) => s + j.evaluation.oldPromptScore, 0) / okJudges.length)
      : null;

  const newHasFabrications = Boolean(newFactual?.hasPotentialFabrications);
  const oldHasFabrications = Boolean(oldFactual?.hasPotentialFabrications);

  const newAtsPass = Number(threeWay?.newPrompt?.threeLens?.atsScore || 0) >= Number(rules.minAtsScore);
  const newGoldenPass = !threeWay?.hasGolden
    ? true
    : Number(threeWay?.deltas?.newVsGolden?.overall ?? 0) >= -Math.abs(Number(rules.goldenTolerancePts || 3));

  let consensusDecision = 'APPROVE_NEW_PROMPT';
  let consensusHeadline = 'Approve & Deploy New Prompt';
  let consensusReason = '';

  if (newHasFabrications) {
    consensusDecision = oldHasFabrications ? 'REVISE_BOTH' : 'KEEP_OLD_PROMPT';
    consensusHeadline = oldHasFabrications
      ? 'Both Failed Factual Grounding — Revise Prompt'
      : 'Keep Old Prompt (Disapprove New)';
    consensusReason =
      'New Prompt output contains potential unsupported claims/fabrications vs. source resume (hard gate failure).';
  } else if (okJudges.length > 0) {
    if (newVotes > oldVotes && newVotes >= neitherVotes && avgNewJudge >= Number(rules.minJudgeScore) && newAtsPass && newGoldenPass) {
      consensusDecision = 'APPROVE_NEW_PROMPT';
      consensusHeadline = 'Approve & Deploy New Prompt';
      consensusReason = `New Prompt won ${newVotes}/${okJudges.length} AI Judge votes (Avg ${avgNewJudge}/100 vs Old ${avgOldJudge}/100) and passed ATS & Golden gates.`;
    } else if (oldVotes > newVotes && !oldHasFabrications) {
      consensusDecision = 'KEEP_OLD_PROMPT';
      consensusHeadline = 'Keep Old Prompt (Disapprove New)';
      consensusReason = `Old Prompt won ${oldVotes}/${okJudges.length} AI Judge votes (Old Avg ${avgOldJudge}/100 vs New ${avgNewJudge}/100).`;
    } else if (neitherVotes >= newVotes && neitherVotes >= oldVotes) {
      consensusDecision = 'REVISE_BOTH';
      consensusHeadline = 'Disapprove New — Below Benchmark Bar';
      consensusReason = `Judges voted NEITHER (${neitherVotes}/${okJudges.length}); neither prompt cleared the ${rules.minJudgeScore}/100 & Golden bar.`;
    } else if (!newAtsPass || !newGoldenPass) {
      consensusDecision = 'KEEP_OLD_PROMPT';
      consensusHeadline = 'Keep Old Prompt (New Failed Gate)';
      consensusReason = !newAtsPass
        ? `New Prompt ATS (${threeWay?.newPrompt?.threeLens?.atsScore}/100) is below the ${rules.minAtsScore} threshold.`
        : `New Prompt trailed Golden Reference by ${Math.abs(threeWay?.deltas?.newVsGolden?.overall || 0)} pts (tolerance ±${rules.goldenTolerancePts}).`;
    } else {
      consensusDecision = 'APPROVE_NEW_PROMPT';
      consensusHeadline = 'Approve New Prompt';
      consensusReason = `New Prompt scored ${avgNewJudge}/100 (vs Old ${avgOldJudge}/100) with zero fabrications.`;
    }
  } else {
    // Deterministic fallback when no AI Judges selected
    if (threeWay?.deterministicWinner === 'NEW_PROMPT' && newAtsPass && newGoldenPass) {
      consensusDecision = 'APPROVE_NEW_PROMPT';
      consensusHeadline = 'Approve & Deploy New Prompt';
      consensusReason = `New Prompt beat Old Prompt deterministically (${threeWay.composites.newPrompt} vs ${threeWay.composites.oldPrompt}) and cleared all hard gates.`;
    } else if (threeWay?.deterministicWinner === 'OLD_PROMPT' && !oldHasFabrications) {
      consensusDecision = 'KEEP_OLD_PROMPT';
      consensusHeadline = 'Keep Old Prompt (Disapprove New)';
      consensusReason = `Old Prompt outperformed New Prompt (${threeWay.composites.oldPrompt} vs ${threeWay.composites.newPrompt}).`;
    } else {
      consensusDecision = newAtsPass && newGoldenPass ? 'APPROVE_NEW_PROMPT' : 'REVISE_BOTH';
      consensusHeadline =
        consensusDecision === 'APPROVE_NEW_PROMPT'
          ? 'Tie — New Prompt Cleared All Gates'
          : 'Disapprove New — Below Threshold';
      consensusReason = `New composite ${threeWay?.composites?.newPrompt || 0}/100 vs Old ${threeWay?.composites?.oldPrompt || 0}/100.`;
    }
  }

  return {
    consensusDecision, // 'APPROVE_NEW_PROMPT' | 'KEEP_OLD_PROMPT' | 'REVISE_BOTH'
    consensusHeadline,
    consensusReason,
    votes: {
      newPrompt: newVotes,
      oldPrompt: oldVotes,
      neither: neitherVotes,
      totalJudges: okJudges.length,
    },
    avgJudgeScores: {
      oldPrompt: avgOldJudge,
      newPrompt: avgNewJudge,
    },
    hardGates: {
      oldZeroFabrications: !oldHasFabrications,
      newZeroFabrications: !newHasFabrications,
      newAtsPass,
      newGoldenPass,
    },
  };
}
