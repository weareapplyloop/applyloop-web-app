import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requirePromptEngineer,
} from '../../../../../lib/auth/requirePromptEngineer';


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

    const {
      data: version,
      error: versionError,
    } = await supabase
      .from('ai_prompt_versions')
      .select(`
        id,
        template_id,
        version_number,
        status,
        approved_at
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

    /*
     * Approval is idempotent.
     */
    if (
      version.status ===
      'approved'
    ) {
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

          approvedAt:
            version.approved_at,
        },
      });
    }

    if (
      version.status !==
      'testing'
    ) {
      return res.status(409).json({
        error:
          'Test this prompt version before approving it.',
      });
    }

    /*
     * Do not approve while any test evidence
     * still awaits human review.
     */
    const {
      count: pendingCount,
      error: pendingError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .select(
        'id',
        {
          count: 'exact',
          head: true,
        }
      )
      .eq(
        'version_id',
        version.id
      )
      .eq(
        'review_status',
        'pending'
      );

    if (pendingError) {
      return res.status(500).json({
        error:
          'Unable to verify prompt test reviews.',
      });
    }

    if (
      Number(pendingCount || 0) >
      0
    ) {
      return res.status(409).json({
        error:
          'Review all prompt tests before approving this version.',
      });
    }

    const {
      data: latestTest,
      error: latestTestError,
    } = await supabase
      .from('ai_prompt_test_runs')
      .select(`
        id,
        review_status,
        tested_at,
        test_input,
        generated_resume_text
      `)
      .eq(
        'version_id',
        version.id
      )
      .order(
        'tested_at',
        {
          ascending: false,
        }
      )
      .limit(1)
      .maybeSingle();

    if (latestTestError) {
      return res.status(500).json({
        error:
          'Unable to verify the latest prompt test.',
      });
    }

    if (!latestTest) {
      return res.status(409).json({
        error:
          'Run and review a prompt test before approving this version.',
      });
    }

    if (
      latestTest.review_status !==
      'accepted'
    ) {
      return res.status(409).json({
        error:
          'The latest prompt test must be accepted before approval.',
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
        error:
          'The accepted test could not be fact-checked. Run and review a new test before approval.',
      });
    }

    if (factualReport.hasPotentialFabrications) {
      return res.status(422).json({
        error:
          'The latest accepted test contains potentially unsupported facts. Run and review a corrected test.',
      });
    }

    const approvedAt =
      new Date()
        .toISOString();

    const {
      data: approvedVersion,
      error: approvalError,
    } = await supabase
      .from('ai_prompt_versions')
      .update({
        status:
          'approved',

        approved_by:
          profile.id,

        approved_at:
          approvedAt,
      })
      .eq(
        'id',
        version.id
      )
      .eq(
        'status',
        'testing'
      )
      .select(`
        id,
        template_id,
        version_number,
        status,
        approved_at
      `)
      .single();

    if (approvalError) {
      console.error(
        'Unable to approve prompt version:',
        approvalError.code
      );

      return res.status(500).json({
        error:
          'Unable to approve prompt version.',
      });
    }

    return res.status(200).json({
      version: {
        id:
          approvedVersion.id,

        templateId:
          approvedVersion.template_id,

        versionNumber:
          approvedVersion.version_number,

        status:
          approvedVersion.status,

        approvedAt:
          approvedVersion.approved_at,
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
      'Prompt approval API error:',
      error
    );

    return res.status(500).json({
      error:
        'Unable to approve prompt version.',
    });
  }
}
