import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../../lib/auth/requirePromptEngineer';

import {
  validateGeneratedResumeFacts,
} from '../../../../../lib/ai/validateGeneratedResumeFacts';


function getTestRunId(req) {
  const value =
    req.query.testRunId;

  if (
    typeof value !== 'string' ||
    !value.trim()
  ) {
    throw new PortalApiError(
      400,
      'Prompt test run is required.'
    );
  }

  return value.trim();
}


function normalizeReviewBody(body) {
  const source =
    body &&
    typeof body === 'object'
      ? body
      : {};

  const decision =
    typeof source.decision === 'string'
      ? source.decision
          .trim()
          .toLowerCase()
      : '';

  const notes =
    typeof source.notes === 'string'
      ? source.notes.trim()
      : '';

  if (
    ![
      'accepted',
      'rejected',
    ].includes(decision)
  ) {
    throw new PortalApiError(
      400,
      'Review decision must be accepted or rejected.'
    );
  }

  if (notes.length > 4000) {
    throw new PortalApiError(
      400,
      'Review notes are too long.'
    );
  }

  return {
    decision,
    notes,
  };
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

    const testRunId =
      getTestRunId(req);

    const {
      decision,
      notes,
    } =
      normalizeReviewBody(
        req.body
      );

    const {
      data: testRun,
      error: testRunError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .select(`
        id,
        template_id,
        version_id,
        review_status,
        test_input,
        generated_resume_text
      `)
      .eq(
        'id',
        testRunId
      )
      .maybeSingle();

    if (testRunError) {
      console.error(
        'Unable to load prompt test run:',
        testRunError.code
      );

      return res.status(500).json({
        error:
          'Unable to load prompt test run.',
      });
    }

    if (!testRun) {
      return res.status(404).json({
        error:
          'Prompt test run was not found.',
      });
    }

    if (
      testRun.review_status !==
      'pending'
    ) {
      return res.status(409).json({
        error:
          'This prompt test has already been reviewed.',
      });
    }

    const {
      data: version,
      error: versionError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        status
      `)
      .eq(
        'id',
        testRun.version_id
      )
      .maybeSingle();

    if (
      versionError ||
      !version
    ) {
      return res.status(500).json({
        error:
          'Unable to verify the prompt version.',
      });
    }

    if (
      version.status !==
      'testing'
    ) {
      return res.status(409).json({
        error:
          'Only tests for a testing prompt version can be reviewed.',
      });
    }

    if (decision === 'accepted') {
      let factualReport;

      try {
        factualReport = validateGeneratedResumeFacts({
          sourceResumeText:
            testRun.test_input?.sourceResumeText,
          generatedResumeText:
            testRun.generated_resume_text,
        });
      } catch {
        return res.status(422).json({
          error:
            'This test cannot be fact-checked. Run a new test before accepting.',
        });
      }

      if (factualReport.hasPotentialFabrications) {
        return res.status(422).json({
          error:
            'Potentially unsupported facts were detected. Review and reject this test before creating a corrected version.',
          validation: {
            issueCount: factualReport.issues.length,
            categories: [
              ...new Set(
                factualReport.issues.map(
                  (issue) => issue.type
                )
              ),
            ],
          },
        });
      }
    }

    const {
      data: reviewedTest,
      error: reviewError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .update({
        review_status:
          decision,

        reviewed_by:
          profile.id,

        reviewed_at:
          new Date()
            .toISOString(),

        review_notes:
          notes || null,
      })
      .eq(
        'id',
        testRun.id
      )
      .eq(
        'review_status',
        'pending'
      )
      .select(`
        id,
        template_id,
        version_id,
        review_status,
        reviewed_at,
        review_notes
      `)
      .single();

    if (reviewError) {
      console.error(
        'Unable to review prompt test:',
        reviewError.code
      );

      return res.status(500).json({
        error:
          'Unable to review prompt test.',
      });
    }

    return res.status(200).json({
      testRun: {
        id:
          reviewedTest.id,

        templateId:
          reviewedTest.template_id,

        versionId:
          reviewedTest.version_id,

        reviewStatus:
          reviewedTest.review_status,

        reviewedAt:
          reviewedTest.reviewed_at,

        reviewNotes:
          reviewedTest.review_notes,
      },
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
      'Prompt test review API error:',
      error
    );

    return res.status(500).json({
      error:
        'Unable to review prompt test.',
    });
  }
}
