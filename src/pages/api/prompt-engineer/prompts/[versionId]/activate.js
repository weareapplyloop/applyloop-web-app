import { PortalApiError } from '../../../../../lib/auth/requirePortalProfile';
import { requirePromptEngineer } from '../../../../../lib/auth/requirePromptEngineer';
import { DEFAULT_TAILORED_RESUME_MODEL_ID } from '../../../../../lib/ai/supportedModels';

/**
 * Prompt Library Version Activation & Deactivation Endpoint.
 * - POST { deactivate: true }: Deactivates the active deployment for this template (so a client/domain prompt can be turned off cleanly).
 * - POST { modelId?, approveIfNeeded?: true }: Activates / switches deployment to this specific versionId (approving first if approveIfNeeded is explicitly requested by the Prompt Engineer).
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { supabase, profile } = await requirePromptEngineer(req);
    const versionId = typeof req.query.versionId === 'string' ? req.query.versionId.trim() : '';
    if (!versionId) {
      throw new PortalApiError(400, 'Prompt version is required.');
    }

    const { data: version, error: versionError } = await supabase
      .from('ai_prompt_versions')
      .select('id, template_id, version_number, status')
      .eq('id', versionId)
      .maybeSingle();

    if (versionError) {
      return res.status(500).json({ error: 'Unable to load prompt version.' });
    }
    if (!version) {
      return res.status(404).json({ error: 'Prompt version was not found.' });
    }

    // Optional deactivate action (e.g., disable a Client or Domain override so client reverts to Global Prompt)
    if (req.body?.deactivate === true) {
      const { error: deactErr } = await supabase
        .from('ai_prompt_deployments')
        .update({ deactivated_at: new Date().toISOString() })
        .eq('template_id', version.template_id)
        .is('deactivated_at', null);

      if (deactErr) {
        return res.status(500).json({ error: 'Unable to deactivate prompt deployment.' });
      }
      return res.status(200).json({
        deactivated: true,
        templateId: version.template_id,
      });
    }

    // If version is not yet approved and Prompt Engineer explicitly approves & activates from Prompt Library
    if (version.status !== 'approved') {
      if (req.body?.approveIfNeeded !== true) {
        return res.status(409).json({
          error: 'Approve this version first or choose Approve & Make Active.',
        });
      }

      const nowIso = new Date().toISOString();
      const { error: approveErr } = await supabase
        .from('ai_prompt_versions')
        .update({
          status: 'approved',
          approved_by: profile.id,
          approved_at: nowIso,
        })
        .eq('id', version.id);

      if (approveErr) {
        return res.status(500).json({ error: 'Unable to approve prompt version for activation.' });
      }
    }

    // Preserve previously active model if one exists, otherwise default model
    let modelId =
      typeof req.body?.modelId === 'string' && req.body.modelId.trim()
        ? req.body.modelId.trim()
        : '';

    if (!modelId) {
      const { data: currentDep } = await supabase
        .from('ai_prompt_deployments')
        .select('model')
        .eq('template_id', version.template_id)
        .is('deactivated_at', null)
        .order('deployed_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      modelId = currentDep?.model || DEFAULT_TAILORED_RESUME_MODEL_ID;
    }

    const { data: deployment, error: deployErr } = await supabase.rpc(
      'deploy_ai_prompt_version',
      {
        p_version_id: version.id,
        p_deployed_by: profile.id,
        p_model: modelId,
      }
    );

    if (deployErr) {
      console.error('Prompt version activation error:', deployErr.code, deployErr.message);
      return res.status(500).json({ error: deployErr.message || 'Unable to activate prompt version.' });
    }

    return res.status(200).json({
      version: {
        id: version.id,
        templateId: version.template_id,
        versionNumber: version.version_number,
        status: 'approved',
      },
      deployment,
    });
  } catch (error) {
    if (error instanceof PortalApiError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('Prompt activation API error:', error);
    return res.status(500).json({ error: 'Unable to activate prompt version.' });
  }
}
