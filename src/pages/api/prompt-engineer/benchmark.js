import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import { generateTailoredResumeText } from '../../../lib/ai/generateTailoredResume';
import { scoreTailoredResume } from '../../../lib/ai/scoreTailoredResume';
import { isSupportedTailoredResumeModel } from '../../../lib/ai/supportedModels';
import { estimateTokenCostUsd } from '../../../lib/ai/tokenTelemetry';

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

    return res.status(200).json({
      ranked,
      winnerModelId: winner?.modelId || null,
      bestFreeModelId: bestFreeOrLocal?.modelId || null,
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
