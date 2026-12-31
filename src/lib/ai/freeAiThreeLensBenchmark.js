import {
  ATS_BENCHMARK_THRESHOLD,
  clampScore,
  computeThreeLensScores,
} from './threeLensResumeScorer.js';
import { fetchInstalledOllamaModels, runLlmCompletion } from './llmClient.js';

/**
 * Picks a zero-cost ($0.00) Local Ollama model when available so bulk AI scoring
 * across thousands of applications never burns paid API tokens.
 */
export async function resolveFreeLocalAiModel() {
  try {
    const { reachable, models } = await fetchInstalledOllamaModels();
    if (!reachable || !Array.isArray(models) || models.length === 0) {
      return null;
    }
    const preferredOrder = ['qwen3.5:4b', 'llama3.1:8b', 'qwen2.5:7b', 'qwen2.5:14b', 'gpt-oss:20b'];
    for (const pref of preferredOrder) {
      const hit = models.find((m) => String(m.name || '').toLowerCase().startsWith(pref));
      if (hit) {
        return { provider: 'local_ollama', model: `local_ollama:${hit.name}`, displayName: hit.name };
      }
    }
    return {
      provider: 'local_ollama',
      model: `local_ollama:${models[0].name}`,
      displayName: models[0].name,
    };
  } catch {
    return null;
  }
}

/**
 * Server-side 3-Lens Benchmarking (ATS >= 90, Recruiter, Hiring Manager) preferring
 * zero-cost Local Ollama ($0.00) to save paid tokens, anchored to the deterministic baseline.
 */
export async function runFreeAiThreeLensBenchmark({
  supabase = null,
  resumeText = '',
  jobDescription = '',
  company = '',
  position = '',
  telemetry = null,
  preferFreeLocal = true,
} = {}) {
  const baseline = computeThreeLensScores({
    resumeText,
    jobDescription,
    company,
    position,
  });

  if (!String(resumeText || '').trim()) {
    return baseline;
  }

  const freeLocal = preferFreeLocal ? await resolveFreeLocalAiModel() : null;
  if (!freeLocal) {
    return {
      ...baseline,
      scoringSource: 'deterministic',
      modelUsed: 'applyloop-deterministic-free',
    };
  }

  try {
    const completion = await runLlmCompletion({
      supabase,
      overrideModel: freeLocal.model,
      temperature: 0.1,
      maxTokens: 320,
      telemetry: telemetry
        ? { ...telemetry, workflow: telemetry.workflow || 'three_lens_free_ai_benchmark' }
        : null,
      systemPrompt:
        'You are a strict executive hiring committee (ATS Parser, Technical Recruiter, Hiring Manager). Score the tailored resume honestly against the job description from 0 to 100. Return ONLY valid JSON: {"atsScore":0-100,"recruiterScore":0-100,"hiringManagerScore":0-100,"verdict":"concise 1-sentence benchmark summary","improvements":["..."]}',
      userPrompt: `Company: ${company}\nRole: ${position}\n\nJob Description:\n${String(
        jobDescription || ''
      ).slice(0, 1600)}\n\nTailored Resume:\n${String(resumeText || '').slice(0, 2400)}`,
    });

    const text = String(completion?.text || '');
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      const blend = (base, llmVal) =>
        Number.isFinite(Number(llmVal))
          ? clampScore(base * 0.6 + clampScore(llmVal) * 0.4)
          : base;

      const atsScore = blend(baseline.atsScore, parsed.atsScore);
      const recruiterScore = blend(baseline.recruiterScore, parsed.recruiterScore);
      const hiringManagerScore = blend(baseline.hiringManagerScore, parsed.hiringManagerScore);
      const overallScore = clampScore(
        atsScore * 0.45 + recruiterScore * 0.25 + hiringManagerScore * 0.3
      );
      const meetsAtsThreshold = atsScore >= ATS_BENCHMARK_THRESHOLD;
      const aiImprovements = Array.isArray(parsed.improvements)
        ? parsed.improvements.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 3)
        : [];

      return {
        ...baseline,
        atsScore,
        recruiterScore,
        hiringManagerScore,
        overallScore,
        meetsAtsThreshold,
        atsGap: Math.max(0, ATS_BENCHMARK_THRESHOLD - atsScore),
        improvements: [...new Set([...baseline.improvements, ...aiImprovements])].slice(0, 6),
        aiVerdict: parsed.verdict ? String(parsed.verdict).trim() : '',
        summary: parsed.verdict
          ? `${String(parsed.verdict).trim()} (ATS ${atsScore} · Recruiter ${recruiterScore} · HM ${hiringManagerScore})`
          : meetsAtsThreshold
            ? `Meets ATS 90+ benchmark — ATS ${atsScore} · Recruiter ${recruiterScore} · Hiring Manager ${hiringManagerScore}`
            : `Below 90 ATS benchmark — ATS ${atsScore} · Recruiter ${recruiterScore} · Hiring Manager ${hiringManagerScore}`,
        scoringSource: 'free_ai_ollama',
        modelUsed: freeLocal.model,
      };
    }
  } catch {
    // Gracefully fall back to deterministic $0.00 scores
  }

  return {
    ...baseline,
    scoringSource: 'deterministic',
    modelUsed: 'applyloop-deterministic-free',
  };
}
