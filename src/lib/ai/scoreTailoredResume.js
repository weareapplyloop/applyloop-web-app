/**
 * Objective Resume Scoring Engine for Multi-Model Benchmarking.
 *
 * Evaluates a generated resume across 3 transparent dimensions:
 * 1. ATS & JD Keyword Match (40%)
 * 2. Factual Integrity vs Source Resume (35%) — penalizes any invented/unsupported claims
 * 3. Saved ApplyLoop Master Template Compliance (25%)
 */

import { validateGeneratedResumeFacts } from './validateGeneratedResumeFacts.js';
import {
  deterministicWorkshopAnalysis,
  runDeterministicNitPickyAudit,
} from './workshopIntelligence.js';

export function evaluateTemplateCompliance(resumeText = '') {
  const text = String(resumeText || '').trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const hasHeaderContact =
    lines.length >= 2 &&
    (/[@|]/.test(lines.slice(0, 4).join(' ')) || /\d{3}[-.)\s]+\d{3}/.test(lines.slice(0, 4).join(' ')));
  const hasSummarySection = /(^|\n)\s*(PROFESSIONAL\s+)?SUMMARY\s*($|\n)/i.test(text);
  const hasSkillsSection = /(^|\n)\s*(TECHNICAL\s+)?SKILLS\s*($|\n)/i.test(text);
  const hasGroupedSkills = /^[A-Za-z][A-Za-z0-9 &/+()-]{2,40}:\s+.+$/m.test(text);
  const hasExperienceSection = /(^|\n)\s*(PROFESSIONAL\s+)?EXPERIENCE\s*($|\n)/i.test(text);
  const hasBulletPoints = (text.match(/^\s*[•*-]\s+\S+/gm) || []).length >= 3;
  const hasEducationSection = /(^|\n)\s*EDUCATION\s*($|\n)/i.test(text);
  const noMarkdownFences = !/```/.test(text) && !/^#{1,4}\s/m.test(text);

  const checks = [
    { key: 'header', label: 'Contact Header Line', passed: hasHeaderContact, weight: 15 },
    { key: 'summary', label: 'SUMMARY Section', passed: hasSummarySection, weight: 15 },
    { key: 'skills', label: 'TECHNICAL SKILLS Section', passed: hasSkillsSection, weight: 15 },
    { key: 'groupedSkills', label: 'Grouped Skills (Category: items)', passed: hasGroupedSkills, weight: 10 },
    { key: 'experience', label: 'PROFESSIONAL EXPERIENCE Section', passed: hasExperienceSection, weight: 15 },
    { key: 'bullets', label: 'Structured Bullet Achievements (3+)', passed: hasBulletPoints, weight: 10 },
    { key: 'education', label: 'EDUCATION Section', passed: hasEducationSection, weight: 10 },
    { key: 'cleanFormat', label: 'Clean Plain-Text Format (No Markdown)', passed: noMarkdownFences, weight: 10 },
  ];

  const score = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);
  return { score, checks };
}

export function scoreTailoredResume({
  sourceResumeText = '',
  generatedResumeText = '',
  jobDescription = '',
  company = '',
  position = '',
}) {
  const cleanGenerated = String(generatedResumeText || '').trim();
  if (!cleanGenerated) {
    return {
      overallScore: 0,
      atsScore: 0,
      factualScore: 0,
      templateScore: 0,
      grade: 'F',
      templateChecks: [],
      factualIssues: [],
      missingCriticalKeywords: [],
      matchedKeywordsCount: 0,
      totalKeywordsCount: 0,
      nitPickySummary: 'Empty resume output.',
    };
  }

  const workshop = deterministicWorkshopAnalysis({
    company,
    position,
    jobDescription,
    resumeText: cleanGenerated,
  });

  const audit = runDeterministicNitPickyAudit({
    company,
    position,
    jobDescription,
    tailoredResumeText: cleanGenerated,
  });

  const atsScore = Math.max(
    0,
    Math.min(100, Math.round(((audit.atsScore || 0) + (workshop.matchSummary.resumeSkillMatchScore || 0)) / 2))
  );

  let factualReport = { issues: [], hasPotentialFabrications: false };
  try {
    factualReport = validateGeneratedResumeFacts({
      sourceResumeText,
      generatedResumeText: cleanGenerated,
    });
  } catch {
    factualReport = { issues: [], hasPotentialFabrications: false };
  }

  const issueCount = Array.isArray(factualReport?.issues) ? factualReport.issues.length : 0;
  const factualScore = Math.max(0, 100 - issueCount * 20);

  const templateEval = evaluateTemplateCompliance(cleanGenerated);
  const templateScore = templateEval.score;

  const overallScore = Math.round(atsScore * 0.4 + factualScore * 0.35 + templateScore * 0.25);

  const grade =
    overallScore >= 90
      ? 'A'
      : overallScore >= 82
        ? 'B+'
        : overallScore >= 75
          ? 'B'
          : overallScore >= 65
            ? 'C'
            : 'D';

  return {
    overallScore,
    atsScore,
    factualScore,
    templateScore,
    grade,
    templateChecks: templateEval.checks,
    factualIssues: (factualReport?.issues || []).slice(0, 8),
    missingCriticalKeywords: (workshop.jdDecomposition?.missingCriticalKeywords || []).slice(0, 10),
    matchedKeywordsCount: workshop.matchSummary?.matchedSkillsCount || 0,
    totalKeywordsCount: workshop.matchSummary?.totalSkillsCount || 0,
    nitPickySummary: audit.summary || '',
  };
}
