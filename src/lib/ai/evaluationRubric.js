import { computeThreeLensScores } from './threeLensResumeScorer.js';

/**
 * Formal ApplyLoop Evaluation & Multi-Judge Definition.
 *
 * Defines:
 * 1. Test Goals:
 *    - approve_prompt: Hold the AI model fixed, evaluate a Prompt Version for deployment approval.
 *    - approve_model: Hold the active Prompt fixed, evaluate an AI Model for production qualification.
 *    - compare_and_score: Compare outputs against each other and/or a Golden Reference Resume (e.g. Resume Worded).
 *
 * 2. Hard Pass/Fail Gates:
 *    - Factual Integrity Gate: 0 unsupported fabrications (companies, dates, contact info, metrics).
 *    - ATS Benchmark Gate: Deterministic ATS score >= minAtsScore (default 85; strict 90).
 *    - Golden Parity Gate (when a Golden Reference Resume is provided): Candidate composite score
 *      must be >= (Golden composite score - goldenTolerancePts), OR majority of AI Judges confirm
 *      candidate matches/beats the Golden Reference.
 *    - Multi-Judge Consensus Gate (when AI Judges run): Average Judge score >= minJudgeScore (default 85)
 *      AND >= 50% (strict majority when >= 2) of judges vote PASS.
 *    - Human Override: Prompt Engineer may supply a manual score (0-100) and explicit PASS/FAIL override.
 */

export const EVALUATION_GOALS = [
  {
    key: 'approve_prompt',
    label: 'Approve / Disapprove Prompt',
    description:
      'Hold the AI model constant and judge whether this Prompt Version is strong enough to approve & deploy.',
  },
  {
    key: 'approve_model',
    label: 'Approve / Disapprove Model',
    description:
      'Hold the Prompt constant and judge whether this AI Model meets ApplyLoop quality standards.',
  },
  {
    key: 'compare_and_score',
    label: 'Compare & Score vs Golden',
    description:
      'Benchmark generated resumes against a Golden Reference Resume (e.g. Resume Worded) using multiple AI Judges.',
  },
];

export const DEFAULT_EVALUATION_THRESHOLDS = {
  minAtsScore: 85,
  minJudgeScore: 85,
  goldenTolerancePts: 3, // Candidate passes Golden parity if within 3 pts of Golden (or beats it)
  requireZeroFabrications: true,
};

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

function countBulletLines(text = '') {
  return String(text || '')
    .split('\n')
    .filter((line) => /^\s*[-•*]\s+\S/.test(line)).length;
}

/**
 * Compares a candidate tailored resume against an uploaded Golden Reference Resume
 * (for example, a Resume Worded 90+ gold-standard resume for the same client/role).
 */
export function compareAgainstGoldenResume({
  candidateResumeText = '',
  goldenResumeText = '',
  jobDescription = '',
  goldenExternalScore = null,
  tolerancePts = DEFAULT_EVALUATION_THRESHOLDS.goldenTolerancePts,
}) {
  const cleanGolden = String(goldenResumeText || '').trim();
  const cleanCandidate = String(candidateResumeText || '').trim();

  if (!cleanGolden) {
    return null;
  }

  const candidateLens = computeThreeLensScores({
    resumeText: cleanCandidate,
    jobDescription,
  });
  const goldenLens = computeThreeLensScores({
    resumeText: cleanGolden,
    jobDescription,
  });

  const candidateMetrics = countQuantifiedMetrics(cleanCandidate);
  const goldenMetrics = countQuantifiedMetrics(cleanGolden);
  const candidateBullets = countBulletLines(cleanCandidate);
  const goldenBullets = countBulletLines(cleanGolden);

  const deltaAts = candidateLens.atsScore - goldenLens.atsScore;
  const deltaRecruiter = candidateLens.recruiterScore - goldenLens.recruiterScore;
  const deltaHiringManager = candidateLens.hiringManagerScore - goldenLens.hiringManagerScore;
  const deltaOverall = candidateLens.overallScore - goldenLens.overallScore;

  let parityStatus = 'matches_golden';
  if (deltaOverall >= 2) {
    parityStatus = 'beats_golden';
  } else if (deltaOverall < -Math.abs(tolerancePts)) {
    parityStatus = 'below_golden';
  }

  const passedGoldenGate = parityStatus !== 'below_golden';

  return {
    candidateScores: candidateLens,
    goldenScores: goldenLens,
    goldenExternalScore:
      goldenExternalScore !== null && goldenExternalScore !== '' && Number.isFinite(Number(goldenExternalScore))
        ? clampScore(goldenExternalScore)
        : null,
    deltas: {
      ats: deltaAts,
      recruiter: deltaRecruiter,
      hiringManager: deltaHiringManager,
      overall: deltaOverall,
      quantifiedMetrics: candidateMetrics - goldenMetrics,
      bulletLines: candidateBullets - goldenBullets,
    },
    stats: {
      candidateMetrics,
      goldenMetrics,
      candidateBullets,
      goldenBullets,
    },
    parityStatus, // 'beats_golden' | 'matches_golden' | 'below_golden'
    passedGoldenGate,
    summary:
      parityStatus === 'beats_golden'
        ? `Candidate beats the Golden Reference by +${deltaOverall} pts overall (ATS ${deltaAts >= 0 ? '+' : ''}${deltaAts}, Recruiter ${deltaRecruiter >= 0 ? '+' : ''}${deltaRecruiter}, HM ${deltaHiringManager >= 0 ? '+' : ''}${deltaHiringManager}).`
        : parityStatus === 'matches_golden'
          ? `Candidate matches the Golden Reference within ${Math.abs(deltaOverall)} pt${Math.abs(deltaOverall) === 1 ? '' : 's'} (ATS ${deltaAts >= 0 ? '+' : ''}${deltaAts}, Recruiter ${deltaRecruiter >= 0 ? '+' : ''}${deltaRecruiter}).`
          : `Candidate trails the Golden Reference by ${Math.abs(deltaOverall)} pts overall (ATS ${deltaAts >= 0 ? '+' : ''}${deltaAts}, Recruiter ${deltaRecruiter >= 0 ? '+' : ''}${deltaRecruiter}) — below the ${tolerancePts}-pt parity threshold.`,
  };
}

/**
 * Builds a strict, structured LLM-as-a-Judge evaluation prompt.
 */
export function buildJudgePrompt({
  testGoal = 'approve_prompt',
  sourceResumeText = '',
  jobDescription = '',
  candidateResumeText = '',
  goldenResumeText = '',
  goldenExternalScore = null,
  minPassScore = DEFAULT_EVALUATION_THRESHOLDS.minJudgeScore,
}) {
  const goalContext =
    testGoal === 'approve_model'
      ? 'You are judging whether the AI MODEL that produced this candidate resume is qualified for production use.'
      : testGoal === 'compare_and_score'
        ? 'You are benchmarking this candidate tailored resume head-to-head against the Golden Reference Resume and Job Description.'
        : 'You are judging whether the PROMPT VERSION that produced this candidate resume should be APPROVED or DISAPPROVED for deployment.';

  const systemPrompt = [
    'You are a strict, impartial Senior Hiring Manager, Executive Recruiter, and ATS Resume Auditor serving as an AI Judge for ApplyLoop.',
    goalContext,
    'Evaluate ruthlessly. Penalize any hallucinated employers, invented credentials, missing company names, generic fluff, weak keyword alignment, or formatting regressions.',
    'Return ONLY a single valid JSON object with NO markdown fences and NO prose outside JSON using this exact schema:',
    '{',
    '  "overallScore": <integer 0-100>,',
    '  "verdict": "PASS" | "FAIL",',
    '  "betterThanGolden": true | false | null,',
    '  "dimensions": {',
    '    "atsKeywordAlignment": <integer 0-100>,',
    '    "factualIntegrity": <integer 0-100>,',
    '    "impactAndMetrics": <integer 0-100>,',
    '    "formattingAndClarity": <integer 0-100>,',
    '    "goldenComparison": <integer 0-100 or null if no golden resume provided>',
    '  },',
    '  "strengths": ["<concise bullet>", "<concise bullet>"],',
    '  "weaknesses": ["<concise bullet>", "<concise bullet>"],',
    '  "recommendation": "<1-2 sentence verdict on whether to approve or disapprove the prompt/model>"',
    '}',
    `Pass threshold: verdict MUST be "PASS" only if overallScore >= ${minPassScore}, factualIntegrity >= 85, and (if a Golden Reference Resume is provided) candidate matches or beats the Golden Reference.`,
  ].join('\n');

  const sections = [
    `=== TARGET JOB DESCRIPTION ===\n${String(jobDescription || '').slice(0, 6000)}`,
    `=== ORIGINAL SOURCE RESUME (GROUND TRUTH — NO FABRICATIONS ALLOWED) ===\n${String(sourceResumeText || '').slice(0, 6000)}`,
    `=== CANDIDATE TAILORED RESUME (UNDER EVALUATION) ===\n${String(candidateResumeText || '').slice(0, 7000)}`,
  ];

  if (String(goldenResumeText || '').trim()) {
    const extNote =
      goldenExternalScore !== null && goldenExternalScore !== ''
        ? ` (External Benchmark Score e.g. Resume Worded: ${goldenExternalScore}/100)`
        : '';
    sections.push(
      `=== GOLDEN REFERENCE RESUME${extNote} ===\n${String(goldenResumeText).slice(0, 7000)}`
    );
  }

  return {
    systemPrompt,
    userPrompt: sections.join('\n\n'),
  };
}

/**
 * Safely parses structured JSON output from any AI Judge model (including models that wrap JSON in ```json fences or thinking tags).
 */
export function parseJudgeJsonResponse(rawText = '', { minPassScore = DEFAULT_EVALUATION_THRESHOLDS.minJudgeScore } = {}) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('AI Judge returned malformed non-JSON output.');
  }

  const dims = parsed.dimensions && typeof parsed.dimensions === 'object' ? parsed.dimensions : {};
  const atsKeywordAlignment = clampScore(dims.atsKeywordAlignment, 0);
  const factualIntegrity = clampScore(dims.factualIntegrity, 0);
  const impactAndMetrics = clampScore(dims.impactAndMetrics, 0);
  const formattingAndClarity = clampScore(dims.formattingAndClarity, 0);
  const goldenComparison =
    dims.goldenComparison === null || dims.goldenComparison === undefined
      ? null
      : clampScore(dims.goldenComparison, 0);

  const computedAvg = Math.round(
    (atsKeywordAlignment +
      factualIntegrity +
      impactAndMetrics +
      formattingAndClarity +
      (goldenComparison !== null ? goldenComparison : 0)) /
      (goldenComparison !== null ? 5 : 4)
  );

  const overallScore = clampScore(parsed.overallScore, computedAvg);
  const rawVerdict = String(parsed.verdict || '').toUpperCase();
  const verdict =
    rawVerdict === 'PASS' || rawVerdict === 'FAIL'
      ? rawVerdict
      : overallScore >= minPassScore && factualIntegrity >= 85
        ? 'PASS'
        : 'FAIL';

  return {
    overallScore,
    verdict,
    betterThanGolden:
      typeof parsed.betterThanGolden === 'boolean' ? parsed.betterThanGolden : null,
    dimensions: {
      atsKeywordAlignment,
      factualIntegrity,
      impactAndMetrics,
      formattingAndClarity,
      goldenComparison,
    },
    strengths: Array.isArray(parsed.strengths)
      ? parsed.strengths.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5)
      : [],
    weaknesses: Array.isArray(parsed.weaknesses)
      ? parsed.weaknesses.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 5)
      : [],
    recommendation: String(parsed.recommendation || '').trim(),
  };
}

/**
 * Aggregates Hard Gates + Golden Comparison + Multiple AI Judges + Optional Human Review
 * into one auditable PASS / FAIL verdict with an explicit Approve/Disapprove recommendation.
 */
export function computeMultiJudgeVerdict({
  deterministicScores,
  factualReport = null,
  goldenComparison = null,
  aiJudges = [],
  humanReview = null,
  testGoal = 'approve_prompt',
  thresholds = {},
}) {
  const rules = {
    ...DEFAULT_EVALUATION_THRESHOLDS,
    ...(thresholds || {}),
  };

  const validJudges = (aiJudges || []).filter((j) => j.status === 'ok' && j.evaluation);
  const judgeCount = validJudges.length;
  const judgePassVotes = validJudges.filter((j) => j.evaluation.verdict === 'PASS').length;
  const judgeFailVotes = judgeCount - judgePassVotes;
  const avgJudgeScore =
    judgeCount > 0
      ? Math.round(
          validJudges.reduce((sum, j) => sum + Number(j.evaluation.overallScore || 0), 0) /
            judgeCount
        )
      : null;

  const judgesBeatGoldenCount = validJudges.filter(
    (j) => j.evaluation.betterThanGolden === true
  ).length;

  // Gate 1: Factual Integrity (Zero Fabrications)
  const hasFabrications = Boolean(factualReport?.hasPotentialFabrications);
  const factualGatePassed = !rules.requireZeroFabrications || !hasFabrications;

  // Gate 2: Deterministic ATS Threshold
  const atsScore = Number(deterministicScores?.atsScore ?? 0);
  const atsGatePassed = atsScore >= Number(rules.minAtsScore);

  // Gate 3: Golden Reference Parity (when provided)
  const goldenGateApplicable = Boolean(goldenComparison);
  const goldenGatePassed = !goldenGateApplicable
    ? true
    : Boolean(goldenComparison.passedGoldenGate) ||
      (judgeCount > 0 && judgesBeatGoldenCount > judgeCount / 2);

  // Gate 4: Multi-AI Judge Consensus (when >=1 AI judge ran)
  const judgeGateApplicable = judgeCount > 0;
  const majorityPassed = judgeCount === 0 ? true : judgePassVotes > judgeCount / 2;
  const judgeGatePassed = !judgeGateApplicable
    ? true
    : avgJudgeScore >= Number(rules.minJudgeScore) && majorityPassed;

  // Human score/override
  const hasHumanScore =
    humanReview &&
    humanReview.score !== null &&
    humanReview.score !== undefined &&
    humanReview.score !== '' &&
    Number.isFinite(Number(humanReview.score));
  const humanScore = hasHumanScore ? clampScore(humanReview.score) : null;
  const humanDecision = ['PASS', 'FAIL'].includes(String(humanReview?.decision || '').toUpperCase())
    ? String(humanReview.decision).toUpperCase()
    : null;

  // Composite Score (weighted blend of Deterministic 3-Lens, AI Judge Panel, and Human score)
  const scoreComponents = [];
  if (typeof deterministicScores?.overallScore === 'number') {
    scoreComponents.push({ weight: judgeCount > 0 ? 0.35 : 0.7, value: deterministicScores.overallScore });
  }
  if (avgJudgeScore !== null) {
    scoreComponents.push({ weight: hasHumanScore ? 0.45 : 0.65, value: avgJudgeScore });
  }
  if (humanScore !== null) {
    scoreComponents.push({ weight: judgeCount > 0 ? 0.2 : 0.3, value: humanScore });
  }
  const totalWeight = scoreComponents.reduce((s, c) => s + c.weight, 0);
  const compositeScore =
    totalWeight > 0
      ? Math.round(scoreComponents.reduce((s, c) => s + c.value * c.weight, 0) / totalWeight)
      : atsScore;

  const gates = [
    {
      key: 'factual_integrity',
      label: 'Factual Grounding (Zero Fabrications)',
      passed: factualGatePassed,
      applicable: true,
      detail: hasFabrications
        ? `${factualReport?.findings?.length || 1} potential unsupported claim(s) detected vs source resume.`
        : 'All employers, dates, contact info, and metrics grounded in source resume.',
    },
    {
      key: 'ats_threshold',
      label: `ATS Match Benchmark (≥ ${rules.minAtsScore})`,
      passed: atsGatePassed,
      applicable: true,
      detail: `Deterministic ATS score: ${atsScore}/100 (Recruiter ${deterministicScores?.recruiterScore ?? 0}, HM ${deterministicScores?.hiringManagerScore ?? 0}).`,
    },
    {
      key: 'golden_parity',
      label: 'Golden Reference Parity (vs Resume Worded / Gold)',
      passed: goldenGatePassed,
      applicable: goldenGateApplicable,
      detail: goldenGateApplicable
        ? goldenComparison.summary
        : 'No Golden Reference Resume uploaded (optional).',
    },
    {
      key: 'ai_judge_panel',
      label: `Multi-AI Judge Consensus (≥ ${rules.minJudgeScore} & majority PASS)`,
      passed: judgeGatePassed,
      applicable: judgeGateApplicable,
      detail: judgeGateApplicable
        ? `${judgePassVotes}/${judgeCount} judges voted PASS · Avg Judge Score: ${avgJudgeScore}/100.`
        : 'No AI Judge models selected (deterministic + human evaluation only).',
    },
  ];

  const automaticPass =
    factualGatePassed && atsGatePassed && goldenGatePassed && judgeGatePassed;

  // Factual fabrications cannot be overridden to PASS; otherwise explicit human override applies
  const finalVerdict =
    !factualGatePassed
      ? 'FAIL'
      : humanDecision
        ? humanDecision
        : automaticPass
          ? 'PASS'
          : 'FAIL';

  const targetEntity = testGoal === 'approve_model' ? 'Model' : 'Prompt';
  const failedGateLabels = gates
    .filter((g) => g.applicable && !g.passed)
    .map((g) => g.label);

  const recommendedAction =
    finalVerdict === 'PASS'
      ? testGoal === 'approve_model'
        ? {
            action: 'approve_model',
            label: 'Approve Model for Production',
            reason: `Passed all applicable gates (Composite ${compositeScore}/100). Safe to keep enabled as a production ApplyLoop model.`,
          }
        : {
            action: 'approve_prompt',
            label: 'Approve Prompt Version',
            reason: `Passed all applicable gates (Composite ${compositeScore}/100). Ready to approve & deploy this prompt version.`,
          }
      : testGoal === 'approve_model'
        ? {
            action: 'disapprove_model',
            label: 'Disapprove Model',
            reason: `Failed ${failedGateLabels.join('; ') || 'evaluation threshold'}. Recommend disabling or demoting this model for resume tailoring.`,
          }
        : {
            action: 'disapprove_prompt',
            label: 'Disapprove Prompt Version',
            reason: `Failed ${failedGateLabels.join('; ') || 'evaluation threshold'}. Recommend rejecting this run and creating a revised prompt version.`,
          };

  return {
    verdict: finalVerdict,
    automaticPass,
    overriddenByHuman: Boolean(humanDecision && factualGatePassed),
    compositeScore,
    avgJudgeScore,
    judgePassVotes,
    judgeFailVotes,
    judgeCount,
    humanScore,
    targetEntity,
    testGoal,
    thresholds: rules,
    gates,
    recommendedAction,
  };
}
