import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareAgainstGoldenResume,
  computeMultiJudgeVerdict,
  parseJudgeJsonResponse,
} from '../src/lib/ai/evaluationRubric.js';
import {
  aggregatePromptArenaJudges,
  analyzeResumeStructureAndWords,
  compareThreeResumes,
  parseThreeWayJudgeResponse,
} from '../src/lib/ai/threeWayCompare.js';

const SAMPLE_JD = `
Senior Cybersecurity Engineer — SOC & Cloud Security
Requirements: SIEM, Splunk, Incident Response, Threat Hunting, NIST CSF, AWS Security, Python automation, vulnerability management, SOC operations.
`;

const GOLDEN_RESUME = `
DAVID OLATIFEDE
david@example.com | Houston, TX

SUMMARY
Cybersecurity Engineer with 5+ years driving SOC operations, SIEM engineering (Splunk), incident response, AWS Security, and Python threat hunting aligned to NIST CSF.

TECHNICAL SKILLS
SIEM, Splunk, Incident Response, Threat Hunting, NIST CSF, AWS Security, Python, Vulnerability Management, SOC Operations

PROFESSIONAL EXPERIENCE
ACME CYBER INC — Senior SOC Analyst (2022 – Present)
- Engineered Splunk SIEM correlation rules reducing mean time to detect (MTTD) by 42% across 18,000 endpoints.
- Led incident response and threat hunting playbooks in Python, cutting false positives by 35% and closing 120+ high-severity incidents.
- Automated AWS Security vulnerability management aligned to NIST CSF, improving audit readiness to 98%.
`;

const WEAK_CANDIDATE_RESUME = `
DAVID OLATIFEDE
david@example.com

SUMMARY
Hardworking IT professional looking for a job in technology.

EXPERIENCE
ACME — Analyst
- Helped the team with computers and tickets.
`;

test('compareAgainstGoldenResume detects below_golden when candidate trails Golden Reference and matches/beats when strong', () => {
  const weakComp = compareAgainstGoldenResume({
    candidateResumeText: WEAK_CANDIDATE_RESUME,
    goldenResumeText: GOLDEN_RESUME,
    jobDescription: SAMPLE_JD,
    goldenExternalScore: 92,
  });
  assert.equal(weakComp.parityStatus, 'below_golden');
  assert.equal(weakComp.passedGoldenGate, false);
  assert.equal(weakComp.goldenExternalScore, 92);
  assert.ok(weakComp.deltas.overall < 0);

  const parityComp = compareAgainstGoldenResume({
    candidateResumeText: GOLDEN_RESUME,
    goldenResumeText: GOLDEN_RESUME,
    jobDescription: SAMPLE_JD,
  });
  assert.equal(parityComp.parityStatus, 'matches_golden');
  assert.equal(parityComp.passedGoldenGate, true);
  assert.equal(parityComp.deltas.overall, 0);
});

test('parseJudgeJsonResponse cleanly extracts JSON even with think tags or code fences', () => {
  const raw = `<think>Analyzing resume vs golden...</think>
\`\`\`json
{
  "overallScore": 91,
  "verdict": "PASS",
  "betterThanGolden": true,
  "dimensions": {
    "atsKeywordAlignment": 94,
    "factualIntegrity": 98,
    "impactAndMetrics": 88,
    "formattingAndClarity": 90,
    "goldenComparison": 92
  },
  "strengths": ["Strong quantified SIEM metrics", "Exact keyword alignment"],
  "weaknesses": ["Could tighten summary by 1 line"],
  "recommendation": "Approve this prompt version."
}
\`\`\``;

  const parsed = parseJudgeJsonResponse(raw);
  assert.equal(parsed.overallScore, 91);
  assert.equal(parsed.verdict, 'PASS');
  assert.equal(parsed.betterThanGolden, true);
  assert.equal(parsed.dimensions.atsKeywordAlignment, 94);
  assert.equal(parsed.strengths.length, 2);
});

test('computeMultiJudgeVerdict enforces zero-fabrication hard gate, multi-judge majority consensus, and Prompt vs Model recommendations', () => {
  // 1. Passing prompt with 2/3 AI judges passing and Golden parity passing -> PASS + approve_prompt
  const passRes = computeMultiJudgeVerdict({
    deterministicScores: { atsScore: 91, recruiterScore: 88, hiringManagerScore: 89, overallScore: 89 },
    factualReport: { hasPotentialFabrications: false, findings: [] },
    goldenComparison: { passedGoldenGate: true, parityStatus: 'beats_golden', summary: 'Beats golden.' },
    aiJudges: [
      { status: 'ok', evaluation: { overallScore: 90, verdict: 'PASS', betterThanGolden: true } },
      { status: 'ok', evaluation: { overallScore: 88, verdict: 'PASS', betterThanGolden: true } },
      { status: 'ok', evaluation: { overallScore: 80, verdict: 'FAIL', betterThanGolden: false } },
    ],
    testGoal: 'approve_prompt',
  });
  assert.equal(passRes.verdict, 'PASS');
  assert.equal(passRes.judgePassVotes, 2);
  assert.equal(passRes.recommendedAction.action, 'approve_prompt');

  // 2. Model test failing Golden & Judge consensus -> FAIL + disapprove_model
  const failModel = computeMultiJudgeVerdict({
    deterministicScores: { atsScore: 72, recruiterScore: 65, hiringManagerScore: 68, overallScore: 69 },
    factualReport: { hasPotentialFabrications: false, findings: [] },
    goldenComparison: { passedGoldenGate: false, parityStatus: 'below_golden', summary: 'Below golden.' },
    aiJudges: [
      { status: 'ok', evaluation: { overallScore: 66, verdict: 'FAIL', betterThanGolden: false } },
      { status: 'ok', evaluation: { overallScore: 70, verdict: 'FAIL', betterThanGolden: false } },
    ],
    testGoal: 'approve_model',
  });
  assert.equal(failModel.verdict, 'FAIL');
  assert.equal(failModel.recommendedAction.action, 'disapprove_model');

  // 3. Factual fabrication triggers non-overridable Auto-FAIL even if human tries to force PASS
  const fabFail = computeMultiJudgeVerdict({
    deterministicScores: { atsScore: 95, recruiterScore: 94, hiringManagerScore: 93, overallScore: 94 },
    factualReport: { hasPotentialFabrications: true, findings: [{ type: 'company', value: 'Invented Corp' }] },
    aiJudges: [{ status: 'ok', evaluation: { overallScore: 95, verdict: 'PASS', betterThanGolden: true } }],
    humanReview: { score: 95, decision: 'PASS' },
    testGoal: 'approve_prompt',
  });
  assert.equal(fabFail.verdict, 'FAIL');
  assert.equal(fabFail.overriddenByHuman, false);
});

test('threeWayCompare measures words/formatting/3-Lens across Golden vs Old vs New and aggregates AI Judge Prompt Diagnosis votes', () => {
  const struct = analyzeResumeStructureAndWords(GOLDEN_RESUME, SAMPLE_JD);
  assert.ok(struct.wordCount > 50);
  assert.equal(struct.bulletCount, 3);
  assert.ok(struct.quantifiedMetrics >= 4);
  assert.ok(struct.formattingScore >= 60);

  const threeWay = compareThreeResumes({
    goldenResumeText: GOLDEN_RESUME,
    oldResumeText: WEAK_CANDIDATE_RESUME,
    newResumeText: GOLDEN_RESUME,
    jobDescription: SAMPLE_JD,
    goldenExternalScore: 93,
  });
  assert.equal(threeWay.hasGolden, true);
  assert.equal(threeWay.deterministicWinner, 'NEW_PROMPT');
  assert.ok(threeWay.deltas.newVsOld.overall > 0);
  assert.ok(threeWay.keywordDiff.gainedInNew.length > 0);
  assert.equal(threeWay.keywordDiff.lostInNew.length, 0);

  const judgeParsed = parseThreeWayJudgeResponse(
    JSON.stringify({
      vote: 'NEW_PROMPT',
      goldenScore: 92,
      oldPromptScore: 54,
      newPromptScore: 91,
      newBeatsGolden: true,
      wordingComparison: 'New Prompt uses sharper SIEM/NIST action verbs.',
      formattingComparison: 'New Prompt matches Golden section hierarchy.',
      promptDiagnosis: {
        rootCauseSummary: 'New Prompt explicitly required quantified metrics and keyword mirroring.',
        whatNewDidBetter: ['Added SIEM & Splunk metrics'],
        whatOldDidBetter: ['Slightly shorter summary'],
        suggestedPromptEdits: ['Cap summary at 3 lines'],
      },
      recommendation: 'Approve & deploy New Prompt.',
    })
  );
  assert.equal(judgeParsed.vote, 'NEW_PROMPT');
  assert.equal(judgeParsed.promptDiagnosis.suggestedPromptEdits.length, 1);

  const consensus = aggregatePromptArenaJudges({
    threeWay,
    oldFactual: { hasPotentialFabrications: false },
    newFactual: { hasPotentialFabrications: false },
    aiJudges: [
      { status: 'ok', evaluation: judgeParsed },
      { status: 'ok', evaluation: { ...judgeParsed, newPromptScore: 89 } },
    ],
    thresholds: { minAtsScore: 70, minJudgeScore: 85, goldenTolerancePts: 3 },
  });
  assert.equal(consensus.consensusDecision, 'APPROVE_NEW_PROMPT');
  assert.equal(consensus.votes.newPrompt, 2);
});
