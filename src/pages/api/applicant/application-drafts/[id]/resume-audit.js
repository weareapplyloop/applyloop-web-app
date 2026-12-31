import {
  createHash,
} from 'crypto';

import {
  PortalApiError,
} from '../../../../../lib/auth/requirePortalProfile';

import {
  requireApplicantDraftContext,
  serializeApplicationDraft,
} from '../../../../../lib/applicants/applicationDrafts';

import {
  appendAtsAuditHistory,
  preserveAtsAuditHistory,
} from '../../../../../lib/applicants/atsAuditHistory';
import { runDeterministicNitPickyAudit } from '../../../../../lib/ai/workshopIntelligence';


function getDraftId(req) {
  const value =
    Array.isArray(
      req.query.id
    )
      ? req.query.id[0]
      : req.query.id;

  if (!value) {
    throw new PortalApiError(
      400,
      'An Application Draft ID is required.'
    );
  }

  return value;
}


function extractResponseText(
  payload
) {
  if (
    typeof payload?.output_text ===
      'string' &&
    payload.output_text.trim()
  ) {
    return payload.output_text
      .trim();
  }

  return (
    payload?.output || []
  )
    .flatMap(
      (item) =>
        item?.content || []
    )
    .filter(
      (part) =>
        part?.type ===
        'output_text'
    )
    .map(
      (part) =>
        part?.text || ''
    )
    .join('\n')
    .trim();
}


function parseGeneratedJson(
  value
) {
  let text =
    String(value || '')
      .trim();

  text = text
    .replace(
      /^```(?:json)?\s*/i,
      ''
    )
    .replace(
      /\s*```$/i,
      ''
    )
    .trim();

  const firstBrace =
    text.indexOf('{');

  const lastBrace =
    text.lastIndexOf('}');

  if (
    firstBrace !== -1 &&
    lastBrace !== -1
  ) {
    text =
      text.slice(
        firstBrace,
        lastBrace + 1
      );
  }

  try {
    return JSON.parse(
      text
    );
  } catch {
    throw new PortalApiError(
      502,
      'ATS Readiness Audit returned an invalid response. Please try again.'
    );
  }
}


function normalizeScore(
  value
) {
  const score =
    Number(value);

  if (
    !Number.isFinite(score)
  ) {
    return 0;
  }

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(score)
    )
  );
}


function normalizeList(
  value,
  limit = 15,
  maxLength = 600
) {
  if (
    !Array.isArray(value)
  ) {
    return [];
  }

  return value
    .map(
      (item) =>
        String(
          item || ''
        )
          .trim()
          .slice(
            0,
            maxLength
          )
    )
    .filter(Boolean)
    .slice(
      0,
      limit
    );
}


function normalizeChecks(
  value
) {
  if (
    !Array.isArray(value)
  ) {
    return [];
  }

  return value
    .slice(
      0,
      20
    )
    .map(
      (item) => {
        const rawStatus =
          String(
            item?.status ||
              ''
          )
            .trim()
            .toLowerCase();

        const status =
          [
            'pass',
            'warning',
            'fail',
          ].includes(
            rawStatus
          )
            ? rawStatus
            : 'warning';

        return {
          label:
            String(
              item?.label ||
                'ATS check'
            )
              .trim()
              .slice(
                0,
                200
              ),

          status,

          finding:
            String(
              item?.finding ||
                ''
            )
              .trim()
              .slice(
                0,
                1000
              ),

          recommendation:
            String(
              item?.recommendation ||
                ''
            )
              .trim()
              .slice(
                0,
                1000
              ),
        };
      }
    );
}


function normalizeNitPickyFindings(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 15).map((item) => ({
    section: String(item?.section || 'Resume').trim().slice(0, 120),
    severity: ['critical', 'high', 'nitpick'].includes(String(item?.severity || '').toLowerCase())
      ? String(item.severity).toLowerCase()
      : 'nitpick',
    exactIssue: String(item?.exactIssue || item?.issue || '').trim().slice(0, 500),
    whyItCausesRejection: String(item?.whyItCausesRejection || '').trim().slice(0, 500),
    exactFix: String(item?.exactFix || item?.recommendation || '').trim().slice(0, 500),
  })).filter((f) => f.exactIssue);
}

function normalizeAudit(
  value
) {
  const rawRisk = String(value?.rejectionRisk || '').trim();
  const rejectionRisk = ['Low', 'Medium', 'High'].includes(rawRisk)
    ? rawRisk
    : normalizeScore(value?.atsScore) >= 80
      ? 'Low'
      : normalizeScore(value?.atsScore) >= 62
        ? 'Medium'
        : 'High';

  return {
    status:
      'completed',

    assumedDeclinedMode: true,

    rejectionRisk,

    summary:
      String(
        value?.summary ||
          ''
      )
        .trim()
        .slice(
          0,
          2000
        ),

    assumedRejectionReasons: normalizeList(
      value?.assumedRejectionReasons,
      10,
      500
    ),

    nitPickyFindings: normalizeNitPickyFindings(
      value?.nitPickyFindings
    ),

    checks:
      normalizeChecks(
        value?.checks
      ),

    keywordFindings: {
      strong:
        normalizeList(
          value
            ?.keywordFindings
            ?.strong,
          20,
          200
        ),

      weak:
        normalizeList(
          value
            ?.keywordFindings
            ?.weak,
          20,
          200
        ),

      missingCritical:
        normalizeList(
          value
            ?.keywordFindings
            ?.missingCritical,
          15,
          200
        ),
    },

    issues:
      normalizeList(
        value?.issues
      ),

    recommendations:
      normalizeList(
        value?.recommendations
      ),

    scopeNote:
      'Assumed-Declined Nit-Picky Recruiter & ATS Audit evaluates resume text, keyword prominence, quantified evidence, and ApplyLoop template clarity.',

    auditedAt:
      new Date()
        .toISOString(),
  };
}


export default async function handler(
  req,
  res
) {
  if (
    req.method !== 'POST'
  ) {
    res.setHeader(
      'Allow',
      'POST'
    );

    return res
      .status(405)
      .json({
        error:
          'Method not allowed.',
      });
  }

  let supabase =
    null;

  let draftId =
    null;

  let draft =
    null;

  let aiJobId =
    null;

  let auditStarted =
    false;

  try {
    const context =
      await requireApplicantDraftContext(
        req
      );

    supabase =
      context.supabase;

    draftId =
      getDraftId(req);


    const {
      data: loadedDraft,
      error: draftError,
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
        context
          .applicant
          .id
      )
      .maybeSingle();

    draft = loadedDraft;


    if (
      draftError ||
      !draft
    ) {
      throw new PortalApiError(
        404,
        'The application could not be found.'
      );
    }


    if (
      ![
        'active',
        'ready_to_apply',
      ].includes(
        draft.status
      )
    ) {
      throw new PortalApiError(
        409,
        'This application is no longer editable.'
      );
    }


    if (
      draft.resume_status !==
        'completed' ||
      !String(
        draft.tailored_resume_text ||
          ''
      ).trim()
    ) {
      throw new PortalApiError(
        409,
        'Generate the tailored resume before running ATS Readiness Audit.'
      );
    }


    if (
      draft.resume_analysis
        ?.status !==
      'completed'
    ) {
      throw new PortalApiError(
        409,
        'Complete Resume Analysis before running ATS Readiness Audit.'
      );
    }


    if (
      !String(
        draft.job_description ||
          ''
      ).trim()
    ) {
      throw new PortalApiError(
        400,
        'A Job Description is required for ATS Readiness Audit.'
      );
    }


    const {
      data: activeJob,
      error: activeJobError,
    } = await supabase
      .from(
        'application_draft_ai_jobs'
      )
      .select(`
        id,
        status
      `)
      .eq(
        'draft_id',
        draft.id
      )
      .eq(
        'job_type',
        'resume_audit'
      )
      .in(
        'status',
        [
          'queued',
          'running',
        ]
      )
      .maybeSingle();


    if (activeJobError) {
      throw new PortalApiError(
        500,
        'The ATS Readiness Audit queue could not be checked.'
      );
    }


    if (activeJob) {
      throw new PortalApiError(
        409,
        'ATS Readiness Audit is already running for this application.'
      );
    }


    const model =
      process.env.HF_MODEL ||
      'openai/gpt-oss-120b:groq';


    const fingerprint =
      createHash(
        'sha256'
      )
        .update(
          JSON.stringify({
            draftId:
              draft.id,

            company:
              draft.company,

            position:
              draft.position,

            jobDescription:
              draft.job_description,

            tailoredResume:
              draft
                .tailored_resume_text,

            resumeAnalysis:
              draft
                .resume_analysis,
          })
        )
        .digest('hex');


    const {
      data: aiJob,
      error: aiJobError,
    } = await supabase
      .from(
        'application_draft_ai_jobs'
      )
      .insert({
        draft_id:
          draft.id,

        job_type:
          'resume_audit',

        status:
          'running',

        provider:
          'huggingface',

        model,

        request_fingerprint:
          fingerprint,

        attempt_count:
          1,

        started_at:
          new Date()
            .toISOString(),
      })
      .select(`
        id
      `)
      .single();


    if (
      aiJobError ||
      !aiJob
    ) {
      if (
        aiJobError?.code ===
        '23505'
      ) {
        throw new PortalApiError(
          409,
          'ATS Readiness Audit is already running for this application.'
        );
      }

      throw new PortalApiError(
        500,
        'ATS Readiness Audit could not be started.'
      );
    }


    aiJobId =
      aiJob.id;

    auditStarted =
      true;


    await supabase
      .from(
        'application_drafts'
      )
      .update({
        audit_status:
          'auditing',

        ats_score:
          null,

        ats_audit: {
          ...preserveAtsAuditHistory({
            atsAudit:
              draft.ats_audit,

            atsScore:
              draft.ats_score,
          }),

          status:
            'auditing',

          startedAt:
            new Date()
              .toISOString(),
        },

        resume_reviewed_at:
          null,

        last_error:
          null,
      })
      .eq(
        'id',
        draft.id
      );


    const instructions = `
You are ApplyLoop's strict "Assumed-Declined" Nit-Picky Recruiter & ATS Audit engine.

ASSUME THIS RESUME WAS JUST REJECTED by both the Applicant Tracking System AND a tough hiring manager during a 6-second skim.
Your job is to perform a ruthless, nit-picky autopsy explaining EXACTLY why it was declined and give concrete, truthful fixes.

EVALUATION CRITERIA
- Critical JD keyword prominence on page 1 (Summary, Technical Skills, top 3 bullets)
- Quantified scope, impact, and specificity vs vague duty-only bullets
- Exact role-title alignment in opening Summary
- Action verb strength, tense consistency, and elimination of passive phrasing ("Responsible for", "Assisted")
- Clean ApplyLoop Master Template section clarity (SUMMARY, TECHNICAL SKILLS, PROFESSIONAL EXPERIENCE, EDUCATION, CERTIFICATIONS)

TRUTHFULNESS
Never recommend fabricating experience, titles, metrics, or skills the client does not possess. Recommend re-ordering, sharpening phrasing, and surfacing existing truthful evidence.

Return ONLY valid JSON with this exact structure:
{
  "atsScore": 0,
  "rejectionRisk": "High|Medium|Low",
  "summary": "Short blunt autopsy summary.",
  "assumedRejectionReasons": [
    "Specific reason a recruiter or ATS would decline this resume right now."
  ],
  "nitPickyFindings": [
    {
      "section": "Summary|Technical Skills|Professional Experience|Education",
      "severity": "critical|high|nitpick",
      "exactIssue": "Specific flaw spotted in the resume.",
      "whyItCausesRejection": "Why a recruiter/ATS rejects for this.",
      "exactFix": "Exact truthful improvement to apply."
    }
  ],
  "checks": [
    {
      "label": "Check name",
      "status": "pass|warning|fail",
      "finding": "What was found.",
      "recommendation": "What to improve, or empty string if pass."
    }
  ],
  "keywordFindings": {
    "strong": ["Important job term clearly represented"],
    "weak": ["Important job term weakly represented"],
    "missingCritical": ["Critical job term absent from resume"]
  },
  "issues": ["Important concern."],
  "recommendations": ["Specific truthful improvement."]
}
`.trim();


    const input = `
TARGET OPPORTUNITY

Company:
${draft.company}

Position:
${draft.position}

Location:
${draft.location || 'Not stated'}

JOB DESCRIPTION

${draft.job_description}


FINAL TAILORED RESUME

${draft.tailored_resume_text}


PREVIOUS RESUME ANALYSIS

${JSON.stringify(
  draft.resume_analysis,
  null,
  2
)}


Perform the ATS Readiness Audit and return the required JSON.
`.trim();


    let rawAudit;

    if (!process.env.HF_TOKEN) {
      rawAudit = runDeterministicNitPickyAudit({
        company: draft.company,
        position: draft.position,
        jobDescription: draft.job_description,
        tailoredResumeText: draft.tailored_resume_text,
      });
    } else {
      const hfResponse =
        await fetch(
          'https://router.huggingface.co/v1/responses',
          {
            method:
              'POST',

            headers: {
              Authorization:
                `Bearer ${process.env.HF_TOKEN}`,

              'Content-Type':
                'application/json',
            },

            body:
              JSON.stringify({
                model,

                instructions,

                input,

                max_output_tokens:
                  4000,

                reasoning: {
                  effort:
                    'low',
                },
              }),
          }
        );


      const payload =
        await hfResponse
          .json()
          .catch(
            () => ({})
          );


      if (
        !hfResponse.ok ||
        payload?.error ||
        payload?.status ===
          'failed'
      ) {
        throw new PortalApiError(
          502,
          payload?.error
            ?.message ||
            'ATS Readiness Audit could not be completed right now.'
        );
      }


      rawAudit =
        parseGeneratedJson(
          extractResponseText(
            payload
          )
        );
    }


    const atsScore =
      normalizeScore(
        rawAudit
          ?.atsScore
      );


    const audit =
      normalizeAudit(
        rawAudit
      );

    const auditHistory =
      appendAtsAuditHistory({
        atsAudit:
          draft.ats_audit,

        atsScore,
        auditedAt:
          audit.auditedAt,
      });


    if (
      !audit.summary
    ) {
      throw new PortalApiError(
        502,
        'ATS Readiness Audit returned an incomplete result. Please try again.'
      );
    }


    const {
      data: updatedDraft,
      error: updateError,
    } = await supabase
      .from(
        'application_drafts'
      )
      .update({
        audit_status:
          'completed',

        ats_score:
          atsScore,

        ats_audit: {
          ...audit,

          history:
            auditHistory,
        },

        resume_reviewed_at:
          null,

        last_error:
          null,
      })
      .eq(
        'id',
        draft.id
      )
      .select('*')
      .single();


    if (
      updateError ||
      !updatedDraft
    ) {
      throw new PortalApiError(
        500,
        'ATS Readiness Audit completed but could not be saved.'
      );
    }


    await supabase
      .from(
        'application_draft_ai_jobs'
      )
      .update({
        status:
          'completed',

        result: {
          auditedAt:
            audit.auditedAt,

          atsScore,

          issueCount:
            audit
              .issues
              .length,

          recommendationCount:
            audit
              .recommendations
              .length,
        },

        error_message:
          null,

        completed_at:
          audit.auditedAt,
      })
      .eq(
        'id',
        aiJobId
      );


    return res
      .status(200)
      .json({
        draft:
          serializeApplicationDraft(
            updatedDraft
          ),
      });
  } catch (error) {
    const statusCode =
      error instanceof
        PortalApiError
        ? error.statusCode
        : 500;

    const message =
      error?.message ||
      'ATS Readiness Audit could not be completed right now.';


    if (
      auditStarted &&
      supabase &&
      draftId
    ) {
      await supabase
        .from(
          'application_drafts'
        )
        .update({
          audit_status:
            'failed',

          ats_score:
            null,

          ats_audit: {
            ...preserveAtsAuditHistory({
              atsAudit:
                draft?.ats_audit,

              atsScore:
                draft?.ats_score,
            }),

            status:
              'failed',

            error:
              message.slice(
                0,
                2000
              ),

            failedAt:
              new Date()
                .toISOString(),
          },

          resume_reviewed_at:
            null,

          last_error:
            message.slice(
              0,
              2000
            ),
        })
        .eq(
          'id',
          draftId
        );
    }


    if (
      auditStarted &&
      supabase &&
      aiJobId
    ) {
      await supabase
        .from(
          'application_draft_ai_jobs'
        )
        .update({
          status:
            'failed',

          error_message:
            message.slice(
              0,
              2000
            ),

          completed_at:
            new Date()
              .toISOString(),
        })
        .eq(
          'id',
          aiJobId
        );
    }


    if (
      statusCode >= 500
    ) {
      console.error(
        'ATS Readiness Audit error:',
        error
      );
    }


    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'ATS Readiness Audit could not be completed right now.'
            : message,
      });
  }
}
