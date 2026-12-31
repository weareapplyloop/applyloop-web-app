import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluateTemplateCompliance,
  scoreTailoredResume,
} from '../src/lib/ai/scoreTailoredResume.js';
import {
  isSupportedTailoredResumeModel,
  resolveTailoredResumeModel,
} from '../src/lib/ai/supportedModels.js';
import { estimateTokenCostUsd } from '../src/lib/ai/tokenTelemetry.js';

const SAMPLE_RESUME = `JANE DOE
jane@example.com | (555) 123-4567 | linkedin.com/in/janedoe | Austin, TX

SUMMARY
Senior Cybersecurity Analyst with 6 years of experience in SOC monitoring, SIEM engineering, and incident response.

TECHNICAL SKILLS
Security Operations: Splunk SIEM, CrowdStrike EDR, Threat Hunting, Incident Response
Governance & Cloud: AWS Security, ISO 27001, NIST CSF, Python Automation

PROFESSIONAL EXPERIENCE
Acme Corp, Austin, TX — Senior SOC Analyst | Jan 2022 – Present
• Led 24/7 SIEM alert triage across 45,000 endpoints reducing mean time to respond by 38%.
• Built automated Python incident enrichment playbooks saving 18 analyst hours per week.
• Coordinated NIST CSF and ISO 27001 readiness audits with zero critical findings.

EDUCATION
University of Texas, Austin, TX — B.S. Computer Science | 2019`;

const SAMPLE_JD = `Senior SOC Analyst
Requirements:
- 5+ years experience in SOC operations, Splunk SIEM, CrowdStrike EDR, and Incident Response.
- Strong knowledge of NIST CSF, ISO 27001, and Python automation for alert triage.`;

test('local_ollama and huggingface free models are supported and cost $0.00 locally', () => {
  assert.equal(isSupportedTailoredResumeModel('local_ollama:gpt-oss:20b'), true);
  assert.equal(isSupportedTailoredResumeModel('local_ollama:qwen3.5:4b'), true);
  assert.equal(isSupportedTailoredResumeModel('huggingface:Qwen/Qwen2.5-72B-Instruct'), true);
  assert.equal(isSupportedTailoredResumeModel('huggingface:meta-llama/Llama-3.3-70B-Instruct'), true);

  const resolved = resolveTailoredResumeModel('local_ollama:gpt-oss:20b');
  assert.equal(resolved.provider, 'local_ollama');
  assert.equal(resolved.requestModel, 'gpt-oss:20b');

  assert.equal(
    estimateTokenCostUsd({
      provider: 'local_ollama',
      model: 'gpt-oss:20b',
      promptTokens: 500_000,
      completionTokens: 200_000,
    }),
    0
  );
});

test('evaluateTemplateCompliance and scoreTailoredResume score well-formatted truthful resumes high', () => {
  const tpl = evaluateTemplateCompliance(SAMPLE_RESUME);
  assert.equal(tpl.score, 100);

  const score = scoreTailoredResume({
    sourceResumeText: SAMPLE_RESUME,
    generatedResumeText: SAMPLE_RESUME,
    jobDescription: SAMPLE_JD,
    company: 'CyberShield',
    position: 'Senior SOC Analyst',
  });

  assert.ok(score.overallScore >= 80, `Expected >= 80, got ${score.overallScore}`);
  assert.equal(score.factualScore, 100);
  assert.equal(score.templateScore, 100);
});
