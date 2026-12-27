import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../../lib/auth/requirePromptEngineer';

import {
  DEFAULT_TAILORED_RESUME_MODEL_ID,
  isSupportedTailoredResumeModel,
} from '../../../../../lib/ai/supportedModels';


function getVersionId(req) {
  const value =
    req.query.versionId;

  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    throw new PortalApiError(
      400,
      'Prompt version is required.'
    );
  }

  return value.trim();
}


function getModelId(req) {
  const value =
    req.body?.modelId;

  const modelId =
    typeof value === 'string' &&
    value.trim()
      ? value.trim()
      : DEFAULT_TAILORED_RESUME_MODEL_ID;

  if (
    !isSupportedTailoredResumeModel(
      modelId
    )
  ) {
    throw new PortalApiError(
      400,
      'The selected AI model is not supported.'
    );
  }

  return modelId;
}


export default async function handler(
  req,
  res
) {
  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  if (req.method !== 'POST') {
    res.setHeader(
      'Allow',
      'POST'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    const {
      supabase,
      profile,
    } =
      await requirePromptEngineer(
        req
      );

    const versionId =
      getVersionId(req);

    const modelId =
      getModelId(req);

    const {
      data: version,
      error: versionError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        template_id,
        version_number,
        status
      `)
      .eq(
        'id',
        versionId
      )
      .maybeSingle();

    if (versionError) {
      return res.status(500).json({
        error:
          'Unable to load prompt version.',
      });
    }

    if (!version) {
      return res.status(404).json({
        error:
          'Prompt version was not found.',
      });
    }

    if (
      version.status !==
      'approved'
    ) {
      return res.status(409).json({
        error:
          'Only an approved prompt version can be deployed.',
      });
    }

    const {
      data: latestTest,
      error: latestTestError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .select(`
        review_status,
        test_input,
        generated_resume_text
      `)
      .eq('version_id', version.id)
      .order('tested_at', {
        ascending: false,
      })
      .limit(1)
      .maybeSingle();

    if (latestTestError) {
      return res.status(500).json({
        error: 'Unable to verify deployment test evidence.',
      });
    }

    if (
      !latestTest ||
      latestTest.review_status !== 'accepted'
    ) {
      return res.status(409).json({
        error: 'The latest prompt test must be accepted before deployment.',
      });
    }

    let factualReport;

    try {
      const { validateGeneratedResumeFacts } =
        await import(
          '../../../../../lib/ai/validateGeneratedResumeFacts'
        );

      factualReport = validateGeneratedResumeFacts({
        sourceResumeText:
          latestTest.test_input?.sourceResumeText,
        generatedResumeText:
          latestTest.generated_resume_text,
      });
    } catch {
      return res.status(422).json({
        error: 'Deployment evidence could not be fact-checked.',
      });
    }

    if (factualReport.hasPotentialFabrications) {
      return res.status(422).json({
        error:
          'The latest accepted test contains potentially unsupported facts. Run and review a corrected test before deployment.',
      });
    }

    const {
      data: deployment,
      error: deploymentError,
    } = await supabase.rpc(
      'deploy_ai_prompt_version',
      {
        p_version_id:
          version.id,

        p_deployed_by:
          profile.id,

        p_model:
          modelId,
      }
    );

    if (deploymentError) {
      console.error(
        'Unable to deploy prompt version:',
        deploymentError.code,
        deploymentError.message
      );

      return res.status(500).json({
        error:
          'Unable to deploy prompt version.',
      });
    }

    return res.status(200).json({
      version: {
        id:
          version.id,

        templateId:
          version.template_id,

        versionNumber:
          version.version_number,

        status:
          version.status,
      },

      deployment,
    });

  } catch (error) {
    if (
      error instanceof
      PortalApiError
    ) {
      return res
        .status(error.statusCode)
        .json({
          error:
            error.message,
        });
    }

    console.error(
      'Prompt deployment API error:',
      error
    );

    return res.status(500).json({
      error:
        'Unable to deploy prompt version.',
    });
  }
}
