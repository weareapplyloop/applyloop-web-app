import {
  PortalApiError,
} from '../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../lib/auth/requirePromptEngineer';

import {
  validateGeneratedResumeFacts,
} from '../../../../lib/ai/validateGeneratedResumeFacts';


function getFactValidationReport(run) {
  try {
    return {
      ...validateGeneratedResumeFacts({
        sourceResumeText:
          run.test_input?.sourceResumeText,
        generatedResumeText:
          run.generated_resume_text,
      }),
      unavailable: false,
    };
  } catch {
    return {
      unavailable: true,
      hasPotentialFabrications: null,
      issues: [],
      requiresHumanReview: true,
    };
  }
}

export default async function handler(
  req,
  res
) {
  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  if (req.method !== 'GET') {
    res.setHeader(
      'Allow',
      'GET'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    const {
      supabase,
    } =
      await requirePromptEngineer(
        req
      );

    const {
      data: testRuns,
      error: runsError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .select(`
        id,
        template_id,
        version_id,
        test_input,
        generated_resume_text,
        model,
        provider,
        generated_at,
        tested_at,
        review_status,
        reviewed_at,
        review_notes
      `)
      .order(
        'tested_at',
        {
          ascending: false,
        }
      );

    if (runsError) {
      console.error(
        'Unable to load prompt test history:',
        runsError.code
      );

      return res.status(500).json({
        error:
          'Prompt test history is unavailable.',
      });
    }

    const rows =
      testRuns || [];

    if (rows.length === 0) {
      return res.status(200).json({
        testRuns: [],
      });
    }

    const templateIds =
      [
        ...new Set(
          rows.map(
            (run) =>
              run.template_id
          )
        ),
      ];

    const versionIds =
      [
        ...new Set(
          rows.map(
            (run) =>
              run.version_id
          )
        ),
      ];

    const [
      templatesResult,
      versionsResult,
    ] =
      await Promise.all([
        supabase
          .from(
            'ai_prompt_templates'
          )
          .select(`
            id,
            name,
            workflow,
            scope
          `)
          .in(
            'id',
            templateIds
          ),

        supabase
          .from(
            'ai_prompt_versions'
          )
          .select(`
            id,
            template_id,
            version_number,
            status
          `)
          .in(
            'id',
            versionIds
          ),
      ]);

    if (
      templatesResult.error ||
      versionsResult.error
    ) {
      return res.status(500).json({
        error:
          'Prompt test history metadata is unavailable.',
      });
    }

    const templatesById =
      new Map(
        (
          templatesResult.data ||
          []
        ).map(
          (template) => [
            template.id,
            template,
          ]
        )
      );

    const versionsById =
      new Map(
        (
          versionsResult.data ||
          []
        ).map(
          (version) => [
            version.id,
            version,
          ]
        )
      );

    return res.status(200).json({
      testRuns:
        rows.map(
          (run) => {
            const template =
              templatesById.get(
                run.template_id
              ) || null;

            const version =
              versionsById.get(
                run.version_id
              ) || null;

            return {
              id:
                run.id,

              templateId:
                run.template_id,

              templateName:
                template?.name ||
                'Prompt',

              workflow:
                template?.workflow ||
                null,

              scope:
                template?.scope ||
                null,

              versionId:
                run.version_id,

              versionNumber:
                version?.version_number ||
                null,

              versionStatus:
                version?.status ||
                null,

              reviewStatus:
                run.review_status,

              reviewNotes:
                run.review_notes,

              generatedResumeText:
                run.generated_resume_text,

              factValidation:
                getFactValidationReport(run),

              testInput:
                run.test_input,

              model:
                run.model,

              provider:
                run.provider,

              generatedAt:
                run.generated_at,

              testedAt:
                run.tested_at,

              reviewedAt:
                run.reviewed_at,
            };
          }
        ),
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
      'Prompt test history API error:',
      error
    );

    return res.status(500).json({
      error:
        'Prompt test history is unavailable.',
    });
  }
}
