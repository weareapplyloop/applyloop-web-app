import {
  PortalApiError,
} from '../../../../lib/auth/requirePortalProfile';
import {
  cleanDraftValue,
  requireApplicantDraftContext,
  serializeApplicationDraft,
} from '../../../../lib/applicants/applicationDrafts';

import {
  preserveAtsAuditHistory,
} from '../../../../lib/applicants/atsAuditHistory';

function getDraftId(req) {
  const id =
    Array.isArray(
      req.query.id
    )
      ? req.query.id[0]
      : req.query.id;

  if (!id) {
    throw new PortalApiError(
      400,
      'An Application Draft ID is required.'
    );
  }

  return id;
}

async function loadDraft({
  supabase,
  applicantId,
  draftId,
}) {
  const {
    data,
    error,
  } = await supabase
    .from(
      'application_drafts'
    )
    .select('*')
    .eq(
      'id',
      draftId
    )
    .eq(
      'applicant_id',
      applicantId
    )
    .maybeSingle();

  if (error) {
    throw new PortalApiError(
      500,
      'The application could not be loaded.'
    );
  }

  if (!data) {
    throw new PortalApiError(
      404,
      'The application could not be found.'
    );
  }

  return data;
}

async function getDraft(
  req,
  res
) {
  const {
    applicant,
    supabase,
  } =
    await requireApplicantDraftContext(
      req
    );

  const draft =
    await loadDraft({
      supabase,
      applicantId:
        applicant.id,
      draftId:
        getDraftId(req),
    });

  return res
    .status(200)
    .json({
      draft:
        serializeApplicationDraft(
          draft
        ),
    });
}

async function updateDraft(
  req,
  res
) {
  const {
    applicant,
    supabase,
  } =
    await requireApplicantDraftContext(
      req
    );

  const draftId =
    getDraftId(req);

  const current =
    await loadDraft({
      supabase,
      applicantId:
        applicant.id,
      draftId,
    });

  if (
    current.status ===
      'applied' ||
    current.status ===
      'cancelled'
  ) {
    throw new PortalApiError(
      409,
      'This application is no longer editable.'
    );
  }

  const body =
    req.body || {};

  const updates = {};

  const fieldMap = [
    [
      'company',
      'company',
      300,
    ],
    [
      'position',
      'position',
      300,
    ],
    [
      'location',
      'location',
      300,
    ],
    [
      'jobUrl',
      'job_url',
      2000,
    ],
    [
      'jobDescription',
      'job_description',
      30000,
    ],
  ];

  let jobDetailsChanged =
    false;

  fieldMap.forEach(
    ([
      requestKey,
      databaseKey,
      maxLength,
    ]) => {
      if (
        Object.prototype
          .hasOwnProperty.call(
            body,
            requestKey
          )
      ) {
        const nextValue =
          cleanDraftValue(
            body[requestKey],
            maxLength
          );

        updates[
          databaseKey
        ] = nextValue;

        if (
          nextValue !==
          String(
            current[
              databaseKey
            ] || ''
          )
        ) {
          jobDetailsChanged =
            true;
        }
      }
    }
  );

  /*
   * Resume editing belongs to the
   * Application Draft too.
   *
   * Job-detail changes still take
   * precedence because they invalidate
   * the previously generated resume.
   */
  if (
    !jobDetailsChanged &&
    Object.prototype
      .hasOwnProperty.call(
        body,
        'tailoredResumeText'
      )
  ) {
    if (
      current.resume_status !==
      'completed'
    ) {
      throw new PortalApiError(
        409,
        'A completed tailored resume is required before it can be edited.'
      );
    }

    const nextResumeText =
      cleanDraftValue(
        body.tailoredResumeText,
        120000
      );

    if (!nextResumeText) {
      throw new PortalApiError(
        400,
        'The tailored resume cannot be empty.'
      );
    }

    updates.tailored_resume_text =
      nextResumeText;

    if (
      nextResumeText !==
      String(
        current
          .tailored_resume_text ||
          ''
      )
    ) {
      /*
       * Editing the resume means its
       * previous review and ATS result
       * are no longer current.
       */
      updates.resume_analysis =
        {};

      updates.resume_reviewed_at =
        null;

      updates.audit_status =
        'not_started';

      updates.ats_score =
        null;

      updates.ats_audit =
        preserveAtsAuditHistory({
          atsAudit:
            current.ats_audit,

          atsScore:
            current.ats_score,
        });

      updates.last_error =
        null;
    }
  }


  if (
    !jobDetailsChanged &&
    Object.prototype
      .hasOwnProperty.call(
        body,
        'resumeReviewed'
      )
  ) {
    if (
      typeof body.resumeReviewed !==
      'boolean'
    ) {
      throw new PortalApiError(
        400,
        'Resume reviewed must be true or false.'
      );
    }

    const effectiveResumeText =
      updates
        .tailored_resume_text ??
      current
        .tailored_resume_text;

    if (
      body.resumeReviewed &&
      (
        current.resume_status !==
          'completed' ||
        !String(
          effectiveResumeText ||
            ''
        ).trim()
      )
    ) {
      throw new PortalApiError(
        409,
        'A completed tailored resume must exist before it can be marked reviewed.'
      );
    }

    updates.resume_reviewed_at =
      body.resumeReviewed
        ? new Date()
            .toISOString()
        : null;
  }


  if (
    body.cancel === true
  ) {
    updates.status =
      'cancelled';
  }

  /*
   * Any change to the opportunity
   * invalidates previous AI work.
   *
   * This prevents a score, tailored
   * resume or ATS audit from being
   * displayed for an older JD.
   */
  if (jobDetailsChanged) {
    Object.assign(
      updates,
      {
        status:
          'active',

        fit_status:
          'not_started',

        applicability_score:
          null,

        applicability_directive:
          null,

        preference_alignment:
          [],

        fit_analysis:
          {},

        resume_status:
          'not_started',

        tailored_resume_text:
          null,
        cover_letter_text: null,

        resume_analysis:
          {},

        resume_reviewed_at:
          null,

        audit_status:
          'not_started',

        ats_score:
          null,

        ats_audit:
          {},

        last_error:
          null,
      }
    );
  }

  if (
    Object.keys(
      updates
    ).length === 0
  ) {
    return res
      .status(200)
      .json({
        draft:
          serializeApplicationDraft(
            current
          ),
      });
  }

  const {
    data: updated,
    error,
  } = await supabase
    .from(
      'application_drafts'
    )
    .update(updates)
    .eq('updated_at', current.updated_at)
    .in('status', ['active', 'ready_to_apply'])
    .eq(
      'id',
      draftId
    )
    .eq(
      'applicant_id',
      applicant.id
    )
    .select('*')
    .maybeSingle();

  if (!error && !updated) throw new PortalApiError(409, 'Draft changed. Reopen it before saving.');

  if (
    error ||
    !updated
  ) {
    console.error(
      'Unable to update Application Draft:',
      error
    );

    throw new PortalApiError(
      500,
      'The application could not be saved.'
    );
  }


  /*
   * Discarding a Draft should release
   * its originating Job Link so the
   * Applicant can start it again.
   *
   * Only restore links that are still
   * in_review. Never revive converted,
   * dismissed or withdrawn requests.
   */
  if (
    body.cancel === true &&
    current.job_request_id
  ) {
    const {
      error:
        restoreRequestError,
    } = await supabase
      .from(
        'client_job_requests'
      )
      .update({
        status:
          'new',

        reviewed_by:
          null,

        reviewed_at:
          null,
      })
      .eq(
        'id',
        current.job_request_id
      )
      .eq(
        'status',
        'in_review'
      );

    if (restoreRequestError) {
      /*
       * Keep the Draft usable if the
       * linked request could not be
       * released.
       */
      await supabase
        .from(
          'application_drafts'
        )
        .update({
          status:
            current.status,
        })
        .eq(
          'id',
          draftId
        )
        .eq(
          'applicant_id',
          applicant.id
        );

      throw new PortalApiError(
        500,
        'The application could not be discarded because its Job Link could not be restored.'
      );
    }
  }


  return res
    .status(200)
    .json({
      draft:
        serializeApplicationDraft(
          updated
        ),
    });
}

export default async function handler(
  req,
  res
) {
  if (
    ![
      'GET',
      'PATCH',
    ].includes(
      req.method
    )
  ) {
    res.setHeader(
      'Allow',
      'GET, PATCH'
    );

    return res
      .status(405)
      .json({
        error:
          'Method not allowed.',
      });
  }

  try {
    if (
      req.method === 'GET'
    ) {
      return await getDraft(
        req,
        res
      );
    }

    return await updateDraft(
      req,
      res
    );
  } catch (error) {
    const statusCode =
      error instanceof
      PortalApiError
        ? error.statusCode
        : 500;

    if (
      statusCode >= 500
    ) {
      console.error(
        'Application Draft detail API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'The application could not be saved right now.'
            : error.message,
      });
  }
}
