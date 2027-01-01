import { deterministicWorkshopAnalysis, runDeterministicNitPickyAudit } from './workshopIntelligence.js';
import { evaluateTemplateCompliance } from './scoreTailoredResume.js';

export const ATS_BENCHMARK_THRESHOLD = 90;

const ACTION_VERBS = new Set([
  'owned', 'led', 'managed', 'directed', 'architected', 'built', 'developed',
  'designed', 'delivered', 'implemented', 'established', 'defined', 'drove',
  'oversaw', 'spearheaded', 'launched', 'scaled', 'optimized', 'automated',
  'engineered', 'reduced', 'increased', 'improved', 'streamlined', 'partnered',
  'negotiated', 'transformed', 'analyzed', 'created', 'governed', 'audited',
]);

const OWNERSHIP_VERBS_REGEX =
  /\b(owned|led|directed|architected|spearheaded|drove|oversaw|scaled|launched|delivered|established|defined|transformed|governed)\b/gi;

const METRIC_REGEX =
  /(?:\$\d[\d,.]*(?:\s?[kmb])?|\b\d+(?:\.\d+)?%|\b\d{1,3}(?:,\d{3})+|\b\d+\+\s*(?:years?|clients?|teams?|projects?|models?|pipelines?|markets?|units?|stakeholders?)|\b(?:saved|reduced|increased|grew|improved|cut|boosted)\b[^.\n]{0,45}\d)/gi;

export function clampScore(value) {
  const n = Math.round(Number(value) || 0);
  return Math.max(0, Math.min(100, n));
}

/**
 * Pure isomorphic, zero-token (<5ms) 3-Lens Resume Benchmark Engine:
 *  1. ATS Score (0–100, benchmark >= 90): JD keyword coverage, template parseability, role alignment.
 *  2. Recruiter Score (0–100): 6-second skim clarity, concise bullets, action verbs, grouped skills.
 *  3. Hiring Manager Score (0–100): quantified impact/metrics, ownership verbs, JD depth.
 */
export function computeThreeLensScores({
  resumeText = '',
  jobDescription = '',
  company = '',
  position = '',
} = {}) {
  const cleanResume = String(resumeText || '').trim();
  const cleanJd = String(jobDescription || '').trim();

  if (!cleanResume) {
    return {
      atsScore: 0,
      recruiterScore: 0,
      hiringManagerScore: 0,
      overallScore: 0,
      threshold: ATS_BENCHMARK_THRESHOLD,
      meetsAtsThreshold: false,
      atsGap: ATS_BENCHMARK_THRESHOLD,
      matchedKeywordsCount: 0,
      totalKeywordsCount: 0,
      missingTopKeywords: [],
      strengths: [],
      improvements: ['No tailored resume attached to benchmark.'],
      summary: 'No tailored resume found (ATS 0/100 — below 90 benchmark).',
      scoringSource: 'deterministic',
    };
  }

  const template = evaluateTemplateCompliance(cleanResume);
  const workshop = deterministicWorkshopAnalysis({
    company,
    position,
    jobDescription: cleanJd,
    resumeText: cleanResume,
  });
  const audit = runDeterministicNitPickyAudit({
    company,
    position,
    jobDescription: cleanJd,
    tailoredResumeText: cleanResume,
  });

  const rankedKeywords =
    workshop.jdDecomposition?.rankedKeywords ||
    workshop.keywordDecomposition?.rankedKeywords ||
    [];
  const matchedKeywords = rankedKeywords.filter((k) => k.inResume || k.matched);
  const missingKeywords = rankedKeywords.filter((k) => !k.inResume && !k.matched);
  const keywordMatchPct =
    rankedKeywords.length > 0
      ? Math.round((matchedKeywords.length / rankedKeywords.length) * 100)
      : Number(workshop.matchSummary?.resumeSkillMatchScore || 75);

  const titleTokens = String(position || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'with'].includes(t));
  const lowerResume = cleanResume.toLowerCase();
  const matchedTitleTokens = titleTokens.filter((t) => lowerResume.includes(t));
  const titleMatchPct =
    titleTokens.length > 0
      ? Math.round((matchedTitleTokens.length / titleTokens.length) * 100)
      : 85;

  // ── 1. ATS SCORE (Target >= 90) ──
  const rawAts =
    keywordMatchPct * 0.55 +
    (template.score || 0) * 0.25 +
    titleMatchPct * 0.2;
  const atsScore = clampScore(
    Math.max(rawAts, (audit.atsScore || rawAts) * 0.45 + rawAts * 0.55)
  );

  // ── 2. RECRUITER SCORE (6-Second Skim) ──
  const bulletLines = (cleanResume.match(/^\s*[•●▪*-]\s+.+$/gm) || []).map((b) =>
    b.replace(/^\s*[•●▪*-]\s+/, '').trim()
  );
  const strongVerbBullets = bulletLines.filter((b) => {
    const firstWord = b.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, '');
    return ACTION_VERBS.has(firstWord);
  }).length;
  const actionVerbRatio =
    bulletLines.length > 0 ? strongVerbBullets / bulletLines.length : 0;

  const conciseBullets = bulletLines.filter((b) => b.length >= 35 && b.length <= 210).length;
  const scannabilityRatio =
    bulletLines.length > 0 ? conciseBullets / bulletLines.length : 0.4;

  const wordCount = cleanResume.split(/\s+/).filter(Boolean).length;
  const lengthScore =
    wordCount >= 350 && wordCount <= 1100
      ? 100
      : wordCount >= 220 && wordCount <= 1450
        ? 82
        : 58;

  const hasSummary = template.checks?.find((c) => c.key === 'summary')?.passed ? 100 : 45;
  const hasGroupedSkills = template.checks?.find((c) => c.key === 'groupedSkills')?.passed ? 100 : 55;

  const recruiterScore = clampScore(
    hasSummary * 0.2 +
      hasGroupedSkills * 0.15 +
      lengthScore * 0.2 +
      titleMatchPct * 0.2 +
      actionVerbRatio * 100 * 0.15 +
      scannabilityRatio * 100 * 0.1
  );

  // ── 3. HIRING MANAGER SCORE (Depth, Metrics & Ownership) ──
  const metricMatches = cleanResume.match(METRIC_REGEX) || [];
  const metricScore = Math.min(100, 35 + metricMatches.length * 10);

  const ownershipMatches = cleanResume.match(OWNERSHIP_VERBS_REGEX) || [];
  const ownershipScore = Math.min(100, 35 + ownershipMatches.length * 9);

  const depthScore =
    bulletLines.length >= 10 ? 96 : bulletLines.length >= 6 ? 84 : bulletLines.length >= 3 ? 68 : 45;

  const hiringManagerScore = clampScore(
    metricScore * 0.35 +
      ownershipScore * 0.25 +
      keywordMatchPct * 0.25 +
      depthScore * 0.15
  );

  const overallScore = clampScore(
    atsScore * 0.45 + recruiterScore * 0.25 + hiringManagerScore * 0.3
  );

  const meetsAtsThreshold = atsScore >= ATS_BENCHMARK_THRESHOLD;
  const atsGap = Math.max(0, ATS_BENCHMARK_THRESHOLD - atsScore);

  const strengths = [];
  const improvements = [];

  if (meetsAtsThreshold) {
    strengths.push(`Meets 90+ ATS benchmark (${atsScore}/100)`);
  } else {
    improvements.push(
      `Below 90 ATS benchmark (${atsScore}/100 — needs +${atsGap} pts via stronger JD keyword alignment)`
    );
  }
  if (template.score >= 85) {
    strengths.push(`Clean ApplyLoop ATS template structure (${template.score}%)`);
  } else {
    const failed = (template.checks || []).filter((c) => !c.passed).map((c) => c.label);
    if (failed.length) improvements.push(`Template gaps: ${failed.slice(0, 3).join(', ')}`);
  }
  if (metricMatches.length >= 5) {
    strengths.push(`Strong quantified impact (${metricMatches.length} metrics/outcomes cited)`);
  } else {
    improvements.push(
      `Hiring Manager lens: add more quantified outcomes ($, %, scale) — only ${metricMatches.length} detected`
    );
  }
  if (actionVerbRatio < 0.5 && bulletLines.length >= 3) {
    improvements.push('Recruiter lens: open more experience bullets with strong action verbs');
  }
  const topMissing = missingKeywords.slice(0, 6).map((k) => k.keyword);
  if (topMissing.length > 0 && !meetsAtsThreshold) {
    improvements.push(`Missing high-rank JD keywords: ${topMissing.join(', ')}`);
  }

  return {
    atsScore,
    recruiterScore,
    hiringManagerScore,
    overallScore,
    threshold: ATS_BENCHMARK_THRESHOLD,
    meetsAtsThreshold,
    atsGap,
    matchedKeywordsCount: matchedKeywords.length,
    totalKeywordsCount: rankedKeywords.length,
    matchedKeywords: matchedKeywords.map((k) => k.keyword || k.term).filter(Boolean),
    missingKeywords: missingKeywords.map((k) => k.keyword || k.term).filter(Boolean),
    missingTopKeywords: topMissing,
    strengths,
    improvements,
    summary: meetsAtsThreshold
      ? `Meets ATS 90+ benchmark — ATS ${atsScore} · Recruiter ${recruiterScore} · Hiring Manager ${hiringManagerScore}`
      : `Below 90 ATS benchmark — ATS ${atsScore} · Recruiter ${recruiterScore} · Hiring Manager ${hiringManagerScore}`,
    scoringSource: 'deterministic',
  };
}
