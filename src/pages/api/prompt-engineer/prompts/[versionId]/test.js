import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../../lib/auth/requirePromptEngineer';

import {
  generateTailoredResumeText,
} from '../../../../../lib/ai/generateTailoredResume';

import {
  DEFAULT_TAILORED_RESUME_MODEL_ID,
  isSupportedTailoredResumeModel,
} from '../../../../../lib/ai/supportedModels';


function normalizeTestBody(body) {
  const source =
    body &&
    typeof body === 'object'
      ? body
      : {};

  const sourceResumeText =
    typeof source.sourceResumeText === 'string'
      ? source.sourceResumeText.trim()
      : '';

  const jobDescription =
    typeof source.jobDescription === 'string'
      ? source.jobDescription.trim()
      : '';

  const company =
    typeof source.company === 'string'
      ? source.company.trim()
      : '';

  const position =
    typeof source.position === 'string'
      ? source.position.trim()
      : '';

  const location =
    typeof source.location === 'string'
      ? source.location.trim()
      : '';

  const jobUrl =
    typeof source.jobUrl === 'string'
      ? source.jobUrl.trim()
      : '';

  const clientContext =
    source.clientContext &&
    typeof source.clientContext === 'object' &&
    !Array.isArray(source.clientContext)
      ? source.clientContext
      : {};

  const modelId =
    typeof source.modelId === 'string' &&
    source.modelId.trim()
      ? source.modelId.trim()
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

  if (!sourceResumeText) {
    throw new PortalApiError(
      400,
      'Test resume text is required.'
    );
  }

  if (!jobDescription) {
    throw new PortalApiError(
      400,
      'Test job description is required.'
    );
  }

  if (
    sourceResumeText.length > 100000
  ) {
    throw new PortalApiError(
      400,
      'Test resume text is too long.'
    );
  }

  if (
    jobDescription.length > 100000
  ) {
    throw new PortalApiError(
      400,
      'Test job description is too long.'
    );
  }

  return {
    sourceResumeText,
    jobDescription,
    company,
    position,
    location,
    jobUrl,
    clientContext,
    modelId,
  };
}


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

    const testInput =
      normalizeTestBody(
        req.body
      );

    /*
     * Load the proprietary draft internally.
     *
     * prompt_text must never be returned in
     * the HTTP response.
     */
    const {
      data: version,
      error: versionError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        template_id,
        version_number,
        prompt_text,
        status
      `)
      .eq(
        'id',
        versionId
      )
      .maybeSingle();

    if (versionError) {
      console.error(
        'Unable to load prompt version for testing:',
        versionError.code
      );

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
      version.status !== 'draft' &&
      version.status !== 'testing'
    ) {
      return res.status(409).json({
        error:
          'Only draft or testing prompt versions can be tested.',
      });
    }

    const {
      data: template,
      error: templateError,
    } = await supabase
      .from('ai_prompt_templates')
      .select(`
        id,
        name,
        workflow,
        scope,
        composition,
        client_id,
        domain_key,
        domain_label
      `)
      .eq(
        'id',
        version.template_id
      )
      .maybeSingle();

    if (templateError) {
      console.error(
        'Unable to load prompt template for testing:',
        templateError.code
      );

      return res.status(500).json({
        error:
          'Unable to load prompt template.',
      });
    }

    if (!template) {
      return res.status(404).json({
        error:
          'Prompt template was not found.',
      });
    }

    if (
      template.workflow !==
      'tailored_resume'
    ) {
      return res.status(400).json({
        error:
          'This prompt workflow cannot be tested here.',
      });
    }

    /*
     * Force this specific draft/testing version
     * into the generator for this request only.
     *
     * Supports both Global and Client-specific prompts
     * without creating a production deployment.
     */
    const versionPromptPayload = {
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
        ? {
            composition: template.composition || 'extend',
            globalPrompt: null,
            domainPrompt: null,
            clientSpecificPrompt: versionPromptPayload,
          }
        : template.scope === 'domain'
          ? {
              composition: template.composition || 'extend',
              globalPrompt: null,
              domainPrompt: versionPromptPayload,
              clientSpecificPrompt: null,
            }
          : {
              composition: 'replace',
              globalPrompt: versionPromptPayload,
              domainPrompt: null,
              clientSpecificPrompt: null,
            };

    const generated =
      await generateTailoredResumeText({
        factualValidationMode: 'report',
        sourceResumeText:
          testInput.sourceResumeText,

        company:
          testInput.company,

        position:
          testInput.position,

        location:
          testInput.location,

        jobUrl:
          testInput.jobUrl,

        jobDescription:
          testInput.jobDescription,

        clientContext:
          testInput.clientContext,

        modelId:
          testInput.modelId,

        managedPrompt,

        mode:
          'generate',

        telemetry: {
          userId: profile.id,
          userRole: profile.role,
          clientId: template.client_id || null,
          workflow: 'prompt_test',
        },
      });

    console.log(
      'Prompt test generation completed:',
      {
        versionId:
          version.id,

        versionNumber:
          version.version_number,

        generatedChars:
          generated.resumeText?.length ||
          0,

        model:
          generated.model,

        provider:
          generated.provider,
      }
    );

    /*
     * Persist the successful test as internal
     * ApplyLoop audit evidence.
     *
     * The proprietary prompt itself is NOT
     * duplicated into the test history table.
     * version_id identifies the immutable prompt.
     */
    const {
      data: testRun,
      error: testRunError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .insert({
        template_id:
          template.id,

        version_id:
          version.id,

        tested_by:
          profile.id,

        test_input:
          testInput,

        generated_resume_text:
          generated.resumeText,

        model:
          generated.model,

        provider:
          generated.provider,

        generated_at:
          generated.generatedAt,
      })
      .select(`
        id,
        version_id,
        review_status,
        tested_at
      `)
      .single();

    if (testRunError) {
      console.error(
        'Unable to save Prompt Test history:',
        {
          code:
            testRunError.code,

          message:
            testRunError.message,

          details:
            testRunError.details,

          hint:
            testRunError.hint,

          versionId:
            version.id,

          versionNumber:
            version.version_number,

          generatedChars:
            generated.resumeText?.length ||
            0,
        }
      );

      return res.status(500).json({
        error:
          'The prompt test completed, but its audit record could not be saved.',
      });
    }


    console.log(
      'Prompt test audit record saved:',
      {
        testRunId:
          testRun.id,

        versionId:
          version.id,

        reviewStatus:
          testRun.review_status,
      }
    );

    let finalStatus =
      version.status;

    /*
     * A draft enters "testing" only after
     * the AI generation succeeds.
     */
    if (
      version.status === 'draft'
    ) {
      const {
        data: updatedVersion,
        error: updateError,
      } = await supabase
        .from('ai_prompt_versions')
        .update({
          status:
            'testing',
        })
        .eq(
          'id',
          version.id
        )
        .eq(
          'status',
          'draft'
        )
        .select('status')
        .single();

      if (updateError) {
        console.error(
          'Unable to mark prompt as testing:',
          updateError.code
        );

        return res.status(500).json({
          error:
            'The prompt test completed, but its testing status could not be saved.',
        });
      }

      finalStatus =
        updatedVersion.status;
    }

    /*
     * Return the generated test result only.
     *
     * Never return prompt_text.
     */
    return res.status(200).json({
      test: {
        templateId:
          template.id,

        templateName:
          template.name,

        versionId:
          version.id,

        versionNumber:
          version.version_number,

        status:
          finalStatus,

        resumeText:
          generated.resumeText,

        model:
          generated.model,

        provider:
          generated.provider,

        generatedAt:
          generated.generatedAt,

        testRun: {
          id:
            testRun.id,

          reviewStatus:
            testRun.review_status,

          testedAt:
            testRun.tested_at,
        },
      },
    });

  } catch (error) {
    if (
      error instanceof PortalApiError
    ) {
      return res
        .status(error.statusCode)
        .json({
          error:
            error.message,
        });
    }

    const statusCode =
      Number.isInteger(
        error?.statusCode
      )
        ? error.statusCode
        : 500;

    console.error(
      'Prompt test API error:',
      error?.message ||
        'Unknown error'
    );

    return res
      .status(statusCode)
      .json({
        error:
          error?.message ||
          (statusCode === 502
            ? 'The AI service could not complete the prompt test.'
            : 'Unable to test prompt.'),
      });
  }
}
