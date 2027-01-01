import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { generateTailoredResumeText } from '../../../lib/ai/generateTailoredResume';
import { runLlmCompletion } from '../../../lib/ai/llmClient';
import { validateGeneratedResumeFacts } from '../../../lib/ai/validateGeneratedResumeFacts';
import { isSupportedTailoredResumeModel } from '../../../lib/ai/supportedModels';
import {
  aggregatePromptArenaJudges,
  buildThreeWayJudgePrompt,
  compareThreeResumes,
  parseThreeWayJudgeResponse,
} from '../../../lib/ai/threeWayCompare';
import { DEFAULT_EVALUATION_THRESHOLDS } from '../../../lib/ai/evaluationRubric';

export const config = {
  maxDuration: 60,
};

async function loadVersionWithTemplate(supabase, versionId) {
  if (!versionId) return null;
  const { data: version } = await supabase
    .from('ai_prompt_versions')
    .select('id, template_id, version_number, prompt_text, status')
    .eq('id', String(versionId).trim())
    .maybeSingle();
  if (!version) return null;

  const { data: template } = await supabase
    .from('ai_prompt_templates')
    .select('id, name, scope, composition, domain_key, domain_label')
    .eq('id', version.template_id)
    .maybeSingle();
  if (!template) return null;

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

  const managedPrompt =
    template.scope === 'client'
      ? { composition: template.composition || 'extend', globalPrompt: null, domainPrompt: null, clientSpecificPrompt: payload }
      : template.scope === 'domain'
        ? { composition: template.composition || 'extend', globalPrompt: null, domainPrompt: payload, clientSpecificPrompt: null }
        : { composition: 'replace', globalPrompt: payload, domainPrompt: null, clientSpecificPrompt: null };

  return {
    version,
    template,
    label: `${template.name} v${version.version_number}`,
    promptText: version.prompt_text,
    managedPrompt,
  };
}

/**
 * Unified Prompt Arena API:
 * Runs 3-Way Comparison (Golden Reference vs. Old Prompt vs. New Prompt) on a fixed AI Model,
 * analyzes wording/formatting/3-Lens/keyword diffs, and invokes 1-3 independent AI Judges
 * to vote on Old vs. New AND diagnose the prompts!
 */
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
    const oldPromptVersionId = String(body.oldPromptVersionId || '').trim();
    const newPromptVersionId = String(body.newPromptVersionId || '').trim();
    const modelId = String(body.modelId || '').trim();
    const sourceResumeText = String(body.sourceResumeText || '').trim();
    const jobDescription = String(body.jobDescription || '').trim();
    const goldenResumeText = String(body.goldenResumeText || '').trim();
    const goldenExternalScore =
      body.goldenExternalScore !== undefined && body.goldenExternalScore !== null && body.goldenExternalScore !== ''
        ? Number(body.goldenExternalScore)
        : null;
    const company = String(body.company || '').trim();
    const position = String(body.position || '').trim();
    const location = String(body.location || '').trim();
    const clientId = body.clientId ? String(body.clientId).trim() : null;
    const clientContext =
      body.clientContext && typeof body.clientContext === 'object' ? body.clientContext : {};
    const enforceSavedTemplate = body.enforceSavedTemplate !== false;
    const customJudgePrompt = String(body.customJudgePrompt || '').trim();
    const thresholds = {
      ...DEFAULT_EVALUATION_THRESHOLDS,
      ...(body.thresholds && typeof body.thresholds === 'object' ? body.thresholds : {}),
    };

    if (sourceResumeText.length < 40) {
      throw new PortalApiError(400, 'Load a Client resume or paste a source resume (at least 40 characters).');
    }
    if (jobDescription.length < 40) {
      throw new PortalApiError(400, 'Paste a target Job Description (at least 40 characters).');
    }

    const [oldLoaded, newLoaded] = await Promise.all([
      loadVersionWithTemplate(supabase, oldPromptVersionId),
      loadVersionWithTemplate(supabase, newPromptVersionId),
    ]);

    let oldResumeText = String(body.oldResumeText || '').trim();
    let newResumeText = String(body.newResumeText || '').trim();
    let oldLatencyMs = 0;
    let newLatencyMs = 0;

    const shouldGenerateOld = !oldResumeText && oldLoaded;
    const shouldGenerateNew = !newResumeText && newLoaded;

    if ((shouldGenerateOld || shouldGenerateNew) && !modelId) {
      throw new PortalApiError(400, 'Select a fixed AI Model to generate the Old & New Prompt resumes.');
    }
    if (modelId && !isSupportedTailoredResumeModel(modelId)) {
      throw new PortalApiError(400, `Unsupported model ID: ${modelId}`);
    }

    const runGen = async (loaded, tag) => {
      const started = Date.now();
      const generated = await generateTailoredResumeText({
        sourceResumeText,
        company,
        position,
        location,
        jobDescription,
        clientContext,
        managedPrompt: loaded.managedPrompt,
        modelId,
        factualValidationMode: 'report',
        enforceSavedTemplate,
        telemetry: {
          userId: profile.id,
          userRole: profile.role,
          clientId,
          workflow: `prompt_arena_${tag}`,
        },
      });
      return {
        text: generated.resumeText || '',
        latencyMs: Date.now() - started,
        provider: generated.provider,
        model: generated.model,
      };
    };

    const isLocalModel = modelId.startsWith('local_ollama:');
    if (isLocalModel) {
      if (shouldGenerateOld) {
        const out = await runGen(oldLoaded, 'old');
        oldResumeText = out.text;
        oldLatencyMs = out.latencyMs;
      }
      if (shouldGenerateNew) {
        const out = await runGen(newLoaded, 'new');
        newResumeText = out.text;
        newLatencyMs = out.latencyMs;
      }
    } else {
      const [oldOut, newOut] = await Promise.all([
        shouldGenerateOld ? runGen(oldLoaded, 'old') : Promise.resolve(null),
        shouldGenerateNew ? runGen(newLoaded, 'new') : Promise.resolve(null),
      ]);
      if (oldOut) {
        oldResumeText = oldOut.text;
        oldLatencyMs = oldOut.latencyMs;
      }
      if (newOut) {
        newResumeText = newOut.text;
        newLatencyMs = newOut.latencyMs;
      }
    }

    if (!oldResumeText && !newResumeText) {
      throw new PortalApiError(400, 'Select an Old Prompt and New Prompt version (or provide generated resume texts) to compare.');
    }

    // Factual grounding checks on BOTH outputs against original source resume
    const oldFactual = oldResumeText
      ? validateGeneratedResumeFacts({ sourceResumeText, generatedResumeText: oldResumeText })
      : { hasPotentialFabrications: false, findings: [] };
    const newFactual = newResumeText
      ? validateGeneratedResumeFacts({ sourceResumeText, generatedResumeText: newResumeText })
      : { hasPotentialFabrications: false, findings: [] };

    // Deterministic 3-Way Structure, Words, Formatting & 3-Lens Comparison
    const threeWay = compareThreeResumes({
      goldenResumeText,
      oldResumeText: oldResumeText || sourceResumeText,
      newResumeText: newResumeText || oldResumeText,
      jobDescription,
      goldenExternalScore,
    });

    // Multi-AI Judge Panel (1-3 models) with Prompt Diagnosis
    const rawJudgeIds = Array.isArray(body.judgeModelIds) ? body.judgeModelIds : [];
    const judgeModelIds = [...new Set(rawJudgeIds.map((m) => String(m || '').trim()).filter(Boolean))].slice(0, 3);

    const { systemPrompt, userPrompt } = buildThreeWayJudgePrompt({
      customJudgePrompt,
      sourceResumeText,
      jobDescription,
      goldenResumeText,
      goldenExternalScore,
      oldResumeText: oldResumeText || sourceResumeText,
      newResumeText: newResumeText || oldResumeText,
      oldPromptLabel: oldLoaded?.label || 'Old / Baseline Prompt',
      newPromptLabel: newLoaded?.label || 'New / Candidate Prompt',
      oldPromptText: oldLoaded?.promptText || '',
      newPromptText: newLoaded?.promptText || '',
      minPassScore: thresholds.minJudgeScore,
    });

    const runJudge = async (judgeModelId) => {
      const started = Date.now();
      try {
        const completion = await runLlmCompletion({
          supabase,
          modelId: judgeModelId,
          systemPrompt,
          userPrompt,
          temperature: 0.1,
          maxTokens: 1400,
          telemetry: {
            userId: profile.id,
            userRole: profile.role,
            clientId,
            workflow: 'ai_judge',
          },
        });
        if (!completion?.text) {
          throw new Error('Judge model returned empty output.');
        }
        const evaluation = parseThreeWayJudgeResponse(completion.text);
        return {
          modelId: judgeModelId,
          provider: completion.provider,
          resolvedModel: completion.model,
          status: 'ok',
          latencyMs: Date.now() - started,
          evaluation,
        };
      } catch (err) {
        return {
          modelId: judgeModelId,
          provider: judgeModelId.includes(':') ? judgeModelId.split(':')[0] : 'unknown',
          resolvedModel: judgeModelId,
          status: 'error',
          latencyMs: Date.now() - started,
          error: err?.message || 'Judge evaluation failed.',
          evaluation: null,
        };
      }
    };

    const localJudges = judgeModelIds.filter((id) => id.startsWith('local_ollama:'));
    const cloudJudges = judgeModelIds.filter((id) => !id.startsWith('local_ollama:'));
    const cloudPromise = Promise.all(cloudJudges.map((id) => runJudge(id)));
    const localJudgeResults = [];
    for (const id of localJudges) {
      localJudgeResults.push(await runJudge(id));
    }
    const aiJudges = [...localJudgeResults, ...(await cloudPromise)];

    const consensus = aggregatePromptArenaJudges({
      threeWay,
      oldFactual,
      newFactual,
      aiJudges,
      thresholds,
    });

    return res.status(200).json({
      oldPrompt: {
        versionId: oldLoaded?.version?.id || oldPromptVersionId || null,
        label: oldLoaded?.label || 'Old / Baseline Prompt',
        resumeText: oldResumeText,
        latencyMs: oldLatencyMs,
        factualReport: oldFactual,
      },
      newPrompt: {
        versionId: newLoaded?.version?.id || newPromptVersionId || null,
        label: newLoaded?.label || 'New / Candidate Prompt',
        resumeText: newResumeText,
        latencyMs: newLatencyMs,
        factualReport: newFactual,
      },
      threeWay,
      aiJudges,
      consensus,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error('Prompt Arena API error:', error);
    }
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to run Prompt Arena comparison right now.' : error.message,
    });
  }
}
