import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { runLlmCompletion, PROVIDER_CATALOG } from '../../../lib/ai/llmClient';
import { computeThreeLensScores } from '../../../lib/ai/threeLensResumeScorer';
import { validateGeneratedResumeFacts } from '../../../lib/ai/validateGeneratedResumeFacts';
import {
  buildJudgePrompt,
  compareAgainstGoldenResume,
  computeMultiJudgeVerdict,
  DEFAULT_EVALUATION_THRESHOLDS,
  parseJudgeJsonResponse,
} from '../../../lib/ai/evaluationRubric';

export const config = {
  maxDuration: 60,
};

function parseProviderAndModel(modelId = '') {
  const raw = String(modelId || '').trim();
  const idx = raw.indexOf(':');
  if (idx > 0) {
    const maybeProvider = raw.slice(0, idx);
    if (PROVIDER_CATALOG.some((p) => p.key === maybeProvider)) {
      return { providerKey: maybeProvider, modelName: raw.slice(idx + 1) };
    }
  }
  return { providerKey: '', modelName: raw };
}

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

    // Action branch: Approve or Disapprove a candidate AI Model based on evaluation results
    if (body.action === 'model_decision') {
      const decision = String(body.decision || '').toLowerCase();
      const rawModelId = String(body.modelId || '').trim();
      if (!['approve', 'disapprove'].includes(decision) || !rawModelId) {
        throw new PortalApiError(400, 'Valid modelId and decision (approve or disapprove) are required.');
      }

      const { providerKey, modelName } = parseProviderAndModel(rawModelId);
      if (!providerKey || !modelName) {
        throw new PortalApiError(400, 'Model must include its provider prefix (e.g. local_ollama:gpt-oss:20b).');
      }

      const meta = PROVIDER_CATALOG.find((p) => p.key === providerKey);
      const { data: existing } = await supabase
        .from('ai_llm_providers')
        .select('*')
        .eq('provider_key', providerKey)
        .maybeSingle();

      const currentModels = Array.isArray(existing?.enabled_models) && existing.enabled_models.length > 0
        ? existing.enabled_models
        : meta?.models || [];

      const nextModels =
        decision === 'approve'
          ? [...new Set([modelName, ...currentModels])]
          : currentModels.filter((m) => m !== modelName);

      const nowIso = new Date().toISOString();
      const note =
        decision === 'approve'
          ? `Approved via Evaluation Judge Panel (${modelName})`
          : `Disapproved via Evaluation Judge Panel (${modelName} removed from active models)`;

      if (existing) {
        const updatePayload = {
          enabled_models: nextModels,
          last_tested_at: nowIso,
          last_test_status: decision === 'approve' ? 'ok' : 'disapproved',
          last_test_message: note,
          updated_at: nowIso,
        };
        if (decision === 'approve') {
          updatePayload.default_model = modelName;
          updatePayload.is_enabled = true;
        } else if (existing.default_model === modelName && nextModels.length > 0) {
          updatePayload.default_model = nextModels[0];
        }
        await supabase
          .from('ai_llm_providers')
          .update(updatePayload)
          .eq('provider_key', providerKey);
      } else {
        await supabase.from('ai_llm_providers').insert({
          provider_key: providerKey,
          display_name: meta?.label || providerKey,
          base_url: meta?.defaultBaseUrl || '',
          default_model: decision === 'approve' ? modelName : nextModels[0] || meta?.defaultModel || '',
          enabled_models: nextModels,
          is_enabled: decision === 'approve' || nextModels.length > 0,
          is_default: false,
          last_tested_at: nowIso,
          last_test_status: decision === 'approve' ? 'ok' : 'disapproved',
          last_test_message: note,
        });
      }

      return res.status(200).json({
        decision,
        modelId: rawModelId,
        providerKey,
        modelName,
        enabledModels: nextModels,
        message:
          decision === 'approve'
            ? `Model "${modelName}" approved and set as active default for ${meta?.label || providerKey}.`
            : `Model "${modelName}" disapproved and removed from enabled models for ${meta?.label || providerKey}.`,
      });
    }

    // Standard Multi-Judge Evaluation run
    const testGoal = ['approve_prompt', 'approve_model', 'compare_and_score'].includes(body.testGoal)
      ? body.testGoal
      : 'approve_prompt';
    const candidateResumeText = String(body.candidateResumeText || '').trim();
    const sourceResumeText = String(body.sourceResumeText || '').trim();
    const jobDescription = String(body.jobDescription || '').trim();
    const goldenResumeText = String(body.goldenResumeText || '').trim();
    const goldenExternalScore =
      body.goldenExternalScore !== undefined && body.goldenExternalScore !== null && body.goldenExternalScore !== ''
        ? Number(body.goldenExternalScore)
        : null;

    if (candidateResumeText.length < 40) {
      throw new PortalApiError(400, 'Candidate tailored resume text is required (at least 40 characters).');
    }
    if (jobDescription.length < 40) {
      throw new PortalApiError(400, 'Target Job Description is required (at least 40 characters).');
    }

    const thresholds = {
      ...DEFAULT_EVALUATION_THRESHOLDS,
      ...(body.thresholds && typeof body.thresholds === 'object' ? body.thresholds : {}),
    };

    // Layer 1: Deterministic 3-Lens + Factual Integrity
    const deterministicScores = computeThreeLensScores({
      resumeText: candidateResumeText,
      jobDescription,
    });

    const factualReport =
      sourceResumeText.length >= 40
        ? validateGeneratedResumeFacts({
            sourceResumeText,
            generatedResumeText: candidateResumeText,
          })
        : { hasPotentialFabrications: false, findings: [] };

    // Layer 2: Golden Reference Resume Comparison (optional, e.g. Resume Worded 90+)
    const goldenComparison = goldenResumeText
      ? compareAgainstGoldenResume({
          candidateResumeText,
          goldenResumeText,
          jobDescription,
          goldenExternalScore,
          tolerancePts: thresholds.goldenTolerancePts,
        })
      : null;

    // Layer 3: Multi-AI Judge Panel (up to 3 independent models)
    const rawJudgeIds = Array.isArray(body.judgeModelIds) ? body.judgeModelIds : [];
    const judgeModelIds = [
      ...new Set(rawJudgeIds.map((m) => String(m || '').trim()).filter(Boolean)),
    ].slice(0, 3);

    const { systemPrompt, userPrompt } = buildJudgePrompt({
      testGoal,
      sourceResumeText,
      jobDescription,
      candidateResumeText,
      goldenResumeText,
      goldenExternalScore,
      minPassScore: thresholds.minJudgeScore,
    });

    const runSingleJudge = async (judgeModelId) => {
      const startedAt = Date.now();
      try {
        const completion = await runLlmCompletion({
          supabase,
          modelId: judgeModelId,
          systemPrompt,
          userPrompt,
          temperature: 0.1,
          maxTokens: 1200,
          telemetry: {
            userId: profile.id,
            userRole: profile.role,
            workflow: 'ai_judge',
          },
        });
        if (!completion?.text) {
          throw new Error('Judge model did not return a response (check provider API key or Ollama status).');
        }
        const evaluation = parseJudgeJsonResponse(completion.text, {
          minPassScore: thresholds.minJudgeScore,
        });
        return {
          modelId: judgeModelId,
          provider: completion.provider,
          resolvedModel: completion.model,
          status: 'ok',
          latencyMs: Date.now() - startedAt,
          evaluation,
        };
      } catch (err) {
        return {
          modelId: judgeModelId,
          provider: judgeModelId.includes(':') ? judgeModelId.split(':')[0] : 'unknown',
          resolvedModel: judgeModelId,
          status: 'error',
          latencyMs: Date.now() - startedAt,
          error: err?.message || 'AI Judge evaluation failed.',
          evaluation: null,
        };
      }
    };

    // Run local Ollama judges sequentially to avoid VRAM contention, cloud judges in parallel
    const localJudges = judgeModelIds.filter((id) => id.startsWith('local_ollama:'));
    const cloudJudges = judgeModelIds.filter((id) => !id.startsWith('local_ollama:'));
    const cloudPromise = Promise.all(cloudJudges.map((id) => runSingleJudge(id)));
    const localResults = [];
    for (const id of localJudges) {
      localResults.push(await runSingleJudge(id));
    }
    const aiJudges = [...localResults, ...(await cloudPromise)];

    const humanReview =
      body.humanReview && typeof body.humanReview === 'object' ? body.humanReview : null;

    const verdict = computeMultiJudgeVerdict({
      deterministicScores,
      factualReport,
      goldenComparison,
      aiJudges,
      humanReview,
      testGoal,
      thresholds,
    });

    return res.status(200).json({
      verdict,
      deterministicScores,
      factualReport,
      goldenComparison,
      aiJudges,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Multi-judge evaluation error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run multi-judge evaluation right now.' : error.message,
    });
  }
}
