import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { generateTailoredResumeText } from '../../../lib/ai/generateTailoredResume';
import { scoreTailoredResume } from '../../../lib/ai/scoreTailoredResume';
import { isSupportedTailoredResumeModel } from '../../../lib/ai/supportedModels';
import { estimateTokenCostUsd } from '../../../lib/ai/tokenTelemetry';
import { runLlmCompletion } from '../../../lib/ai/llmClient';
import {
  analyzeResumeStructureAndWords,
  DEFAULT_JUDGE_SYSTEM_PROMPT,
} from '../../../lib/ai/threeWayCompare';
import { DEFAULT_EVALUATION_THRESHOLDS } from '../../../lib/ai/evaluationRubric';

export const config = {
  maxDuration: 60,
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);
    if (!['prompt_engineer', 'admin', 'owner'].includes(profile.role)) {
      throw new PortalApiError(403, 'Prompt Engineer, Admin, or Owner access is required.');
    }

    const body = req.body || {};
    const rawModels = Array.isArray(body.modelIds) ? body.modelIds : [];
    const modelIds = [...new Set(rawModels.map((m) => String(m || '').trim()).filter(Boolean))].slice(0, 5);

    if (modelIds.length === 0) {
      throw new PortalApiError(400, 'Select at least 1 model to score (up to 5 models side-by-side).');
    }

    for (const m of modelIds) {
      if (!isSupportedTailoredResumeModel(m)) {
        throw new PortalApiError(400, `Unsupported model ID: ${m}`);
      }
    }

    const sourceResumeText = String(body.sourceResumeText || '').trim();
    const jobDescription = String(body.jobDescription || '').trim();
    const company = String(body.company || '').trim();
    const position = String(body.position || '').trim();
    const location = String(body.location || '').trim();
    const clientId = body.clientId ? String(body.clientId).trim() : null;
    const clientContext =
      body.clientContext && typeof body.clientContext === 'object' ? body.clientContext : {};
    const enforceSavedTemplate = body.enforceSavedTemplate !== false;
    const goldenResumeText = String(body.goldenResumeText || '').trim();
    const goldenExternalScore =
      body.goldenExternalScore !== undefined && body.goldenExternalScore !== null && body.goldenExternalScore !== ''
        ? Number(body.goldenExternalScore)
        : null;
    const customJudgePrompt = String(body.customJudgePrompt || '').trim();
    const judgeModelIds = [
      ...new Set(
        (Array.isArray(body.judgeModelIds) ? body.judgeModelIds : [])
          .map((m) => String(m || '').trim())
          .filter(Boolean)
      ),
    ].slice(0, 3);
    const thresholds = {
      ...DEFAULT_EVALUATION_THRESHOLDS,
      ...(body.thresholds && typeof body.thresholds === 'object' ? body.thresholds : {}),
    };
    const goldenProfile = goldenResumeText
      ? analyzeResumeStructureAndWords(goldenResumeText, jobDescription)
      : null;

    if (!sourceResumeText || sourceResumeText.length < 40) {
      throw new PortalApiError(400, 'Load a Client resume or paste a source resume (at least 40 characters).');
    }
    if (!jobDescription || jobDescription.length < 40) {
      throw new PortalApiError(400, 'Paste a target Job Description (at least 40 characters).');
    }

    // Load optional selected prompt version or inline custom prompt text
    let managedPrompt = null;
    if (body.promptVersionId) {
      const { data: version } = await supabase
        .from('ai_prompt_versions')
        .select('id, template_id, version_number, prompt_text')
        .eq('id', String(body.promptVersionId).trim())
        .maybeSingle();

      if (version) {
        const { data: template } = await supabase
          .from('ai_prompt_templates')
          .select('id, name, scope, composition, domain_key, domain_label')
          .eq('id', version.template_id)
          .maybeSingle();

        if (template) {
          const payload = {
            templateId: template.id,
            templateName: template.name,
            versionId: version.id,
            versionNumber: version.version_number,
            promptText: version.prompt_text,
            domainKey: template.domain_key || null,
            domainLabel: template.domain_label || null,
            composition: template.composition || 'extend',
          };
          managedPrompt =
            template.scope === 'client'
              ? { composition: template.composition || 'extend', globalPrompt: null, domainPrompt: null, clientSpecificPrompt: payload }
              : template.scope === 'domain'
                ? { composition: template.composition || 'extend', globalPrompt: null, domainPrompt: payload, clientSpecificPrompt: null }
                : { composition: 'replace', globalPrompt: payload, domainPrompt: null, clientSpecificPrompt: null };
        }
      }
    } else if (String(body.promptText || '').trim()) {
      managedPrompt = {
        composition: 'replace',
        globalPrompt: {
          templateName: 'Inline Benchmark Prompt',
          promptText: String(body.promptText).trim(),
        },
        domainPrompt: null,
        clientSpecificPrompt: null,
      };
    }

    const runOneModel = async (modelId) => {
      const startedAt = Date.now();
      try {
        const generated = await generateTailoredResumeText({
          sourceResumeText,
          company,
          position,
          location,
          jobDescription,
          clientContext,
          managedPrompt,
          modelId,
          factualValidationMode: 'report',
          enforceSavedTemplate,
          telemetry: {
            userId: profile.id,
            userRole: profile.role,
            clientId,
            workflow: 'model_benchmark',
          },
        });

        const latencyMs = Date.now() - startedAt;
        const scores = scoreTailoredResume({
          sourceResumeText,
          generatedResumeText: generated.resumeText,
          jobDescription,
          company,
          position,
        });
        const structure = analyzeResumeStructureAndWords(generated.resumeText, jobDescription);
        const deltaVsGolden = goldenProfile
          ? {
              overall: structure.threeLens.overallScore - goldenProfile.threeLens.overallScore,
              ats: structure.threeLens.atsScore - goldenProfile.threeLens.atsScore,
              recruiter: structure.threeLens.recruiterScore - goldenProfile.threeLens.recruiterScore,
              hiringManager: structure.threeLens.hiringManagerScore - goldenProfile.threeLens.hiringManagerScore,
              formatting: structure.formattingScore - goldenProfile.formattingScore,
              wordCount: structure.wordCount - goldenProfile.wordCount,
              beatsOrMatchesGolden:
                structure.threeLens.overallScore - goldenProfile.threeLens.overallScore >=
                -Math.abs(Number(thresholds.goldenTolerancePts || 3)),
            }
          : null;

        const promptTokens = generated.usage?.promptTokens || 0;
        const completionTokens = generated.usage?.completionTokens || 0;
        const totalTokens = generated.usage?.totalTokens || promptTokens + completionTokens;
        const estimatedCostUsd = estimateTokenCostUsd({
          provider: generated.provider,
          model: generated.model,
          promptTokens,
          completionTokens,
        });

        return {
          modelId,
          provider: generated.provider,
          resolvedModel: generated.model,
          status: 'ok',
          latencyMs,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd,
          scores,
          structure,
          deltaVsGolden,
          resumeText: generated.resumeText,
        };
      } catch (err) {
        return {
          modelId,
          provider: modelId.includes(':') ? modelId.split(':')[0] : 'unknown',
          resolvedModel: modelId,
          status: 'error',
          latencyMs: Date.now() - startedAt,
          error: err?.message || 'Model run failed.',
          scores: null,
          resumeText: '',
        };
      }
    };

    // Run cloud models in parallel, and local_ollama models sequentially so Ollama never thrashes GPU VRAM
    const localIds = modelIds.filter((id) => id.startsWith('local_ollama:'));
    const cloudIds = modelIds.filter((id) => !id.startsWith('local_ollama:'));

    const cloudPromise = Promise.all(cloudIds.map((id) => runOneModel(id)));
    const localResults = [];
    for (const id of localIds) {
      localResults.push(await runOneModel(id));
    }
    const cloudResults = await cloudPromise;
    const settled = [...localResults, ...cloudResults];

    const ranked = [...settled].sort((a, b) => {
      if (a.status !== 'ok' && b.status === 'ok') return 1;
      if (a.status === 'ok' && b.status !== 'ok') return -1;
      if ((b.scores?.overallScore || 0) !== (a.scores?.overallScore || 0)) {
        return (b.scores?.overallScore || 0) - (a.scores?.overallScore || 0);
      }
      return (a.estimatedCostUsd || 0) - (b.estimatedCostUsd || 0);
    });

    const winner = ranked.find((r) => r.status === 'ok') || null;
    const bestFreeOrLocal =
      ranked.find((r) => r.status === 'ok' && (r.provider === 'local_ollama' || r.estimatedCostUsd === 0)) || null;

    // Optional Multi-AI Judge voting across the candidate models vs Golden Reference
    const okCandidates = ranked.filter((r) => r.status === 'ok' && r.resumeText);
    let aiJudges = [];
    if (judgeModelIds.length > 0 && okCandidates.length > 0) {
      const baseSys = customJudgePrompt || DEFAULT_JUDGE_SYSTEM_PROMPT;
      const judgeSys = [
        baseSys,
        '',
        'You are judging a head-to-head Model Arena benchmark across candidate AI Models (all using the same fixed prompt).',
        'Return ONLY a single valid JSON object (no markdown fences) with this exact schema:',
        '{',
        '  "winnerModelId": "<exact modelId of best model, or NONE if none pass>",',
        '  "modelReviews": [',
        '    { "modelId": "<exact modelId>", "score": <0-100>, "verdict": "PASS" | "FAIL", "beatsGolden": true | false | null, "note": "<1 sentence critique>" }',
        '  ],',
        '  "comparisonSummary": "<2 sentences comparing wording, formatting, and Golden parity across the models>"',
        '}',
      ].join('\n');

      const judgeUser = [
        `=== TARGET JOB DESCRIPTION ===\n${jobDescription.slice(0, 4000)}`,
        `=== SOURCE RESUME (GROUND TRUTH) ===\n${sourceResumeText.slice(0, 4000)}`,
        goldenResumeText
          ? `=== GOLDEN REFERENCE RESUME${goldenExternalScore ? ` (External Score: ${goldenExternalScore}/100)` : ''} ===\n${goldenResumeText.slice(0, 4500)}`
          : '',
        ...okCandidates.map(
          (c, i) => `=== MODEL #${i + 1}: ${c.modelId} ===\n${c.resumeText.slice(0, 4500)}`
        ),
      ]
        .filter(Boolean)
        .join('\n\n');

      const runOneJudge = async (jId) => {
        const started = Date.now();
        try {
          const out = await runLlmCompletion({
            supabase,
            modelId: jId,
            systemPrompt: judgeSys,
            userPrompt: judgeUser,
            temperature: 0.1,
            maxTokens: 1200,
            telemetry: { userId: profile.id, userRole: profile.role, clientId, workflow: 'ai_judge' },
          });
          const cleaned = String(out?.text || '')
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          const first = cleaned.indexOf('{');
          const last = cleaned.lastIndexOf('}');
          const parsed = JSON.parse(first !== -1 && last > first ? cleaned.slice(first, last + 1) : cleaned);
          return {
            modelId: jId,
            resolvedModel: out?.model || jId,
            status: 'ok',
            latencyMs: Date.now() - started,
            evaluation: parsed,
          };
        } catch (err) {
          return {
            modelId: jId,
            resolvedModel: jId,
            status: 'error',
            latencyMs: Date.now() - started,
            error: err?.message || 'Judge failed.',
            evaluation: null,
          };
        }
      };

      const localJ = judgeModelIds.filter((id) => id.startsWith('local_ollama:'));
      const cloudJ = judgeModelIds.filter((id) => !id.startsWith('local_ollama:'));
      const cloudJPromise = Promise.all(cloudJ.map((id) => runOneJudge(id)));
      const localJResults = [];
      for (const id of localJ) {
        localJResults.push(await runOneJudge(id));
      }
      aiJudges = [...localJResults, ...(await cloudJPromise)];
    }

    return res.status(200).json({
      ranked,
      winnerModelId: winner?.modelId || null,
      bestFreeModelId: bestFreeOrLocal?.modelId || null,
      goldenProfile,
      goldenExternalScore,
      aiJudges,
      enforceSavedTemplate,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Multi-model benchmark error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run multi-model benchmark right now.' : error.message,
    });
  }
}
