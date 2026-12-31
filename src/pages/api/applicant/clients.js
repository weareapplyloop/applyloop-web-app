import {
  createAdminClient,
} from '../../../lib/supabase/server';
import {
  getApplicantLineManager,
} from '../../../lib/applicants/getLineManager';
import { buildApplicantLeaderboard } from '../../../lib/applicants/buildApplicantLeaderboard';
import { resolveCanonicalClientProfile } from '../../../lib/clients/buildCanonicalClientProfile';

class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
  }
}

function getAccessToken(req) {
  const authorization =
    req.headers.authorization || '';

  const [scheme, token] =
    authorization.split(' ');

  if (
    scheme !== 'Bearer' ||
    !token
  ) {
    throw new ApiError(
      401,
      'Authentication is required.'
    );
  }

  return token;
}

function parseList(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item || '').trim())
      .filter(Boolean);
  }

  if (!value) {
    return [];
  }

  return String(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getTargetRoles(answers = {}) {
  if (
    Array.isArray(answers.settingsJobs) &&
    answers.settingsJobs.length > 0
  ) {
    return answers.settingsJobs
      .map((job) =>
        typeof job === 'string'
          ? job
          : job?.title
      )
      .filter(Boolean);
  }

  return parseList(answers.targetRoles);
}

async function requireApplicant(req) {
  const accessToken =
    getAccessToken(req);

  const supabase =
    createAdminClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser(
    accessToken
  );

  if (userError || !user) {
    throw new ApiError(
      401,
      'Your session is invalid or has expired.'
    );
  }

  const {
    data: profile,
    error: profileError,
  } = await supabase
    .from('profiles')
    .select(`
      id,
      full_name,
      role,
      account_status
    `)
    .eq('id', user.id)
    .single();

  if (
    profileError ||
    !profile
  ) {
    throw new ApiError(
      403,
      'Your profile could not be verified.'
    );
  }

  if (
    profile.role !== 'applicant' ||
    profile.account_status !==
      'active'
  ) {
    throw new ApiError(
      403,
      'You do not have access to Applicant clients.'
    );
  }

  const {
    data: applicant,
    error: applicantError,
  } = await supabase
    .from('applicants')
    .select('id, user_id, active_tasks')
    .eq('user_id', user.id)
    .single();

  if (
    applicantError ||
    !applicant
  ) {
    throw new ApiError(
      404,
      'Your Applicant record could not be found.'
    );
  }

  return {
    applicant,
    supabase,
  };
}

async function getClients(req, res) {
  let previousCheckpoint = globalThis.performance.now();
  const timings = {};

  function checkpoint(name) {
    const now = globalThis.performance.now();
    timings[name] = Math.round(now - previousCheckpoint);
    previousCheckpoint = now;
  }
  const {
    applicant,
    supabase,
  } = await requireApplicant(req);

  checkpoint('authentication');

  const [
    {
      data: performanceRows,
      error: performanceError,
    },
    {
      data: assignmentRows,
      error: assignmentsError,
    },
    lineManagerResult,
  ] = await Promise.all([
    supabase.rpc(
      'get_applicant_performance'
    ),
    supabase
      .from('client_applicant_assignments')
      .select('client_id, created_at')
      .eq('applicant_id', applicant.id)
      .order('created_at', {
        ascending: false,
      }),
    getApplicantLineManager(
      supabase,
      applicant.id
    ).then(
      (value) => ({ value }),
      (error) => ({ error })
    ),
  ]);

  checkpoint('coreQueries');

  if (performanceError) {
    console.warn(
      'Applicant performance is temporarily unavailable:',
      performanceError
    );
  }

  const performanceRow =
    performanceError
      ? {}
      : (
          performanceRows || []
        ).find(
          (row) =>
            row.applicant_id ===
            applicant.id
        ) || {};

  const performance = {
    dailyTarget: Number(
      applicant.active_tasks || 0
    ),
    completedTasks: Number(
      performanceRow.completed_tasks ||
        0
    ),
    clientSatisfaction: Number(
      performanceRow.quality_rating ||
        0
    ),
    ratingCount: Number(
      performanceRow.rating_count ||
        0
    ),
    completionRate: Number(
      performanceRow.completion_rate ||
        0
    ),
    monitoredWorkdays: Number(
      performanceRow.monitored_workdays ||
        0
    ),
    todayCompleted: Number(
      performanceRow.today_completed ||
        0
    ),
    todayCompletionRate: Number(
      performanceRow.today_completion_rate ||
        0
    ),
  };

  if (lineManagerResult.error) {
    console.error(
      'Unable to load Applicant Line Manager:',
      lineManagerResult.error
    );

    throw new ApiError(
      500,
      'Your Line Manager information could not be loaded.'
    );
  }

  const lineManager =
    lineManagerResult.value;

  if (assignmentsError) {
    console.error(
      'Unable to load Applicant client assignments:',
      assignmentsError
    );

    throw new ApiError(
      500,
      'Your assigned clients could not be loaded.'
    );
  }

  const clientIds =
    (assignmentRows || []).map(
      (assignment) =>
        assignment.client_id
    );

  const {
    data: leaderboardApplicantRows,
    error: leaderboardApplicantsError,
  } = await supabase
    .from('applicants')
    .select(`
      id,
      user_id,
      availability
    `)
    .eq('availability', 'available');

  if (leaderboardApplicantsError) {
    console.error(
      'Unable to load active Applicants for leaderboard:',
      leaderboardApplicantsError
    );

    throw new ApiError(
      500,
      'The Applicant leaderboard could not be loaded.'
    );
  }

  const leaderboardUserIds =
    (leaderboardApplicantRows || [])
      .map(
        (leaderboardApplicant) =>
          leaderboardApplicant.user_id
      )
      .filter(Boolean);

  let leaderboardProfiles = [];
  let leaderboardInterviewRows = [];

  if (leaderboardUserIds.length > 0) {
    const {
      data: leaderboardProfileRows,
      error: leaderboardProfilesError,
    } = await supabase
      .from('profiles')
      .select(`
        id,
        full_name,
        account_status
      `)
      .in('id', leaderboardUserIds);

    if (leaderboardProfilesError) {
      console.error(
        'Unable to load Applicant leaderboard profiles:',
        leaderboardProfilesError
      );

      throw new ApiError(
        500,
        'The Applicant leaderboard could not be loaded.'
      );
    }

    leaderboardProfiles =
      leaderboardProfileRows || [];

    const {
      data: leaderboardInterviews,
      error: leaderboardInterviewsError,
    } = await supabase.rpc(
      'get_applicant_interview_counts'
    );

    if (leaderboardInterviewsError) {
      console.error(
        'Unable to load Applicant leaderboard interviews:',
        leaderboardInterviewsError
      );

      throw new ApiError(
        500,
        'The Applicant leaderboard could not be loaded.'
      );
    }

    leaderboardInterviewRows =
      leaderboardInterviews || [];

  }

  const leaderboard = buildApplicantLeaderboard({
    applicants: leaderboardApplicantRows || [],
    profiles: leaderboardProfiles,
    performanceRows: performanceRows || [],
    interviewRows: leaderboardInterviewRows,
  });

  checkpoint('leaderboard');

  if (clientIds.length === 0) {
    console.info('[Applicant clients timing]', timings);
    return res.status(200).json({
      clients: [],
      feedback: [],
      performance,
      leaderboard,
      lineManager,
    });
  }

  const [
    { data: clientRows, error: clientsError },
    { data: subscriptionRows, error: subscriptionsError },
    { data: assignedApplicationRows, error: applicationsError },
    { data: jobRequestRows, error: jobRequestsError },
  ] = await Promise.all([
    supabase
        .from('clients')
        .select(`
          id,
          user_id,
          plan,
          application_limit,
          applications_completed,
          interviews,
          gender,
          portfolio_url,
          linkedin_url,
          main_folder_url,
          resume_folder_url,
          tracking_sheet_url,
          resume_path,
          tailored_resume_path,
          tailored_resume_url,
          tailored_resume_updated_at,
          address,
          state_province,
          disability,
          veteran,
          status,
          updated_at
        `)
        .in('id', clientIds),
    supabase
        .from('client_subscriptions')
        .select(`
          id,
          client_id,
          status,
          current_period_start,
          current_period_end,
          grace_period_ends_at
        `)
        .in('client_id', clientIds),
    supabase
        .from('applications')
        .select(`
          id,
          client_id,
          company,
          position,
          created_by,
          applied_at
        `)
        .in('client_id', clientIds),
    supabase
        .from('client_job_requests')
        .select(`
          id,
          client_id,
          job_url,
          comment,
          status,
          request_source,
          target_applicant_id,
          converted_application_id,
          reviewed_at,
          withdrawn_at,
          job_company,
          job_position,
          job_location,
          job_type,
          salary_range,
          link_provider,
          created_at,
          updated_at
        `)
        .in('client_id', clientIds)
        .order('created_at', {
          ascending: false,
        }),
  ]);

  if (clientsError) {
    console.error(
      'Unable to load assigned Clients:',
      clientsError
    );

    throw new ApiError(
      500,
      'Your assigned clients could not be loaded.'
    );
  }


  if (subscriptionsError) {
    console.error(
      'Unable to load Client subscriptions:',
      subscriptionsError
    );

    throw new ApiError(
      500,
      'Client subscription information could not be loaded.'
    );
  }

  const subscriptionIds =
    (subscriptionRows || []).map(
      (subscription) =>
        subscription.id
    );

  const userIds =
    (clientRows || []).map(
      (client) => client.user_id
    );

  let applicationRows = [];


  if (applicationsError) {
    console.error(
      'Unable to load assigned Client Applications:',
      applicationsError
    );

    throw new ApiError(
      500,
      'Your assigned client Applications could not be loaded.'
    );
  }

  applicationRows =
    assignedApplicationRows || [];

  const applicationIds =
    applicationRows.map(
      (application) =>
        application.id
    );

  const [
    targetRows,
    profiles,
    onboardingForms,
    feedbackRows,
  ] = await Promise.all([
    (async () => {
    let targetRows = [];

    if (subscriptionIds.length > 0) {
      const {
        data: targets,
        error: targetsError,
      } = await supabase
        .from(
          'client_applicant_targets'
        )
        .select(`
          subscription_id,
          applicant_id,
          period_start,
          period_end,
          application_target
        `)
        .in(
          'subscription_id',
          subscriptionIds
        )
        .eq(
          'applicant_id',
          applicant.id
        );

      if (targetsError) {
        console.error(
          'Unable to load Applicant targets:',
          targetsError
        );

        throw new ApiError(
          500,
          'Your Client targets could not be loaded.'
        );
      }

      targetRows = targets || [];
    }
      return targetRows;
    })(),
    (async () => {
    let profiles = [];

    if (userIds.length > 0) {
      const {
        data: profileRows,
        error: profilesError,
      } = await supabase
        .from('profiles')
        .select(`
          id,
          email,
          full_name,
          phone,
          country,
          timezone,
          updated_at
        `)
        .in('id', userIds);

      if (profilesError) {
        console.error(
          'Unable to load assigned Client profiles:',
          profilesError
        );

        throw new ApiError(
          500,
          'Your assigned client profiles could not be loaded.'
        );
      }

      profiles =
        profileRows || [];
    }
      return profiles;
    })(),
    (async () => {
    let onboardingForms = [];

    if (userIds.length > 0) {
      const {
        data: onboardingRows,
        error: onboardingError,
      } = await supabase
        .from('client_onboarding_forms')
        .select(`
          user_id,
          answers,
          status,
          submitted_at,
          last_saved_at,
          updated_at
        `)
        .in('user_id', userIds);

      if (onboardingError) {
        console.error(
          'Unable to load assigned Client onboarding preferences:',
          onboardingError
        );

        throw new ApiError(
          500,
          'Your assigned client preferences could not be loaded.'
        );
      }

      onboardingForms =
        onboardingRows || [];
    }
      return onboardingForms;
    })(),
    (async () => {
    let feedbackRows = [];

    if (applicationIds.length > 0) {
      const {
        data: applicationMessageRows,
        error: feedbackError,
      } = await supabase
        .from('application_messages')
        .select(`
          id,
          application_id,
          sender_user_id,
          message,
          created_at
        `)
        .in(
          'application_id',
          applicationIds
        )
        .eq(
          'visibility',
          'client'
        )
        .order('created_at', {
          ascending: false,
        });

      if (feedbackError) {
        console.error(
          'Unable to load Client feedback:',
          feedbackError
        );

        throw new ApiError(
          500,
          'Client feedback could not be loaded.'
        );
      }

      feedbackRows =
        applicationMessageRows || [];
    }
      return feedbackRows;
    })()
  ]);

  if (jobRequestsError) {
    console.error(
      'Unable to load Client job requests:',
      jobRequestsError
    );

    throw new ApiError(
      500,
      'Client job requests could not be loaded.'
    );
  }

  checkpoint('clientDataQueries');

  const jobRequestsByClientId =
    new Map();

  (jobRequestRows || [])
    .filter(
      (request) =>
        request.request_source ===
          'client' ||
        request.target_applicant_id ===
          applicant.id
    )
    .forEach(
      (request) => {
      const requests =
        jobRequestsByClientId.get(
          request.client_id
        ) || [];

      requests.push({
        id: request.id,
        jobLink: request.job_url,
        comment: request.comment,
        status: request.status,
        source:
          request.request_source ===
          'linker'
            ? 'Linker'
            : 'Client',
        targetApplicantId:
          request.target_applicant_id ||
          null,
        convertedApplicationId:
          request.converted_application_id,
        reviewedAt:
          request.reviewed_at,
        withdrawnAt:
          request.withdrawn_at,
        jobCompany:
          request.job_company || null,
        jobPosition:
          request.job_position || null,
        jobLocation:
          request.job_location || null,
        jobType:
          request.job_type || null,
        salaryRange:
          request.salary_range || null,
        linkProvider:
          request.link_provider || null,
        createdAt:
          request.created_at,
        updatedAt:
          request.updated_at,
      });

      jobRequestsByClientId.set(
        request.client_id,
        requests
      );
    }
  );

  const profilesById = new Map(
    profiles.map((profile) => [
      profile.id,
      profile,
    ])
  );

  const onboardingByUserId = new Map(
    onboardingForms.map((form) => [
      form.user_id,
      form,
    ])
  );

  const clientsById = new Map(
    (clientRows || []).map(
      (client) => [
        client.id,
        client,
      ]
    )
  );

  const applicationsById =
    new Map(
      applicationRows.map(
        (application) => [
          application.id,
          application,
        ]
      )
    );

  const feedbackCountByClientId =
    new Map();

  const feedback =
    feedbackRows
      .map((feedbackItem) => {
        const application =
          applicationsById.get(
            feedbackItem.application_id
          );

        if (!application) {
          return null;
        }

        const client =
          clientsById.get(
            application.client_id
          );

        if (
          !client ||
          feedbackItem.sender_user_id !==
            client.user_id
        ) {
          return null;
        }

        feedbackCountByClientId.set(
          client.id,
          (
            feedbackCountByClientId.get(
              client.id
            ) || 0
          ) + 1
        );

        const profile =
          profilesById.get(
            client.user_id
          );

        return {
          id: feedbackItem.id,
          applicationId:
            application.id,
          client:
            profile?.full_name ||
            'Client',
          role:
            application.position ||
            'Application',
          company:
            application.company ||
            '',
          status: 'Received',
          message:
            feedbackItem.message,
          createdAt:
            feedbackItem.created_at,
        };
      })
      .filter(Boolean);

  const subscriptionByClientId =
    new Map(
      (subscriptionRows || []).map(
        (subscription) => [
          subscription.client_id,
          subscription,
        ]
      )
    );

  const targetByPeriod =
    new Map(
      targetRows.map(
        (target) => [
          `${target.subscription_id}:${target.period_start}`,
          target,
        ]
      )
    );

  const clients =
    clientIds
      .map((clientId) => {
        const client =
          clientsById.get(
            clientId
          );

        if (!client) {
          return null;
        }

        const profile =
          profilesById.get(
            client.user_id
          );

        const onboarding =
          onboardingByUserId.get(
            client.user_id
          );

        const canonical = resolveCanonicalClientProfile({
          profile,
          client,
          onboarding,
        });

        const targetRoles = canonical.targetRoles;
        const preferredLocations = canonical.preferredLocations;
        const targetMarkets = canonical.targetMarkets;

        const applicationLimit =
          Number(
            client.application_limit ||
              0
          );

        const applicationsCompleted =
          Number(
            client.applications_completed ||
              0
          );

        const progress =
          applicationLimit > 0
            ? Math.min(
                100,
                Math.round(
                  (
                    applicationsCompleted /
                    applicationLimit
                  ) * 100
                )
              )
            : 0;

        const currentSubscription =
          subscriptionByClientId.get(
            client.id
          ) || null;

        const currentTarget =
          currentSubscription
            ? targetByPeriod.get(
                `${currentSubscription.id}:${currentSubscription.current_period_start}`
              )
            : null;

        const periodStartMs =
          currentSubscription
            ? Date.parse(
                `${currentSubscription.current_period_start}T00:00:00+01:00`
              )
            : null;

        const periodEndMs =
          currentSubscription
            ? Date.parse(
                `${currentSubscription.current_period_end}T00:00:00+01:00`
              )
            : null;

        const periodApplications =
          currentSubscription
            ? applicationRows.filter(
                (application) => {
                  if (
                    application.client_id !==
                      client.id ||
                    !application.applied_at
                  ) {
                    return false;
                  }

                  const appliedAt =
                    Date.parse(
                      application.applied_at
                    );

                  return (
                    appliedAt >=
                      periodStartMs &&
                    appliedAt <
                      periodEndMs
                  );
                }
              )
            : [];

        const applicantPeriodCompleted =
          periodApplications.filter(
            (application) =>
              application.created_by ===
              applicant.user_id
          ).length;

        const clientPeriodCompleted =
          periodApplications.length;

        const applicantTarget =
          Number(
            currentTarget
              ?.application_target || 0
          );

        const applicantTargetRemaining =
          Math.max(
            0,
            applicantTarget -
              applicantPeriodCompleted
          );

        const applicantTargetProgress =
          applicantTarget > 0
            ? Math.min(
                100,
                Math.round(
                  (
                    applicantPeriodCompleted /
                    applicantTarget
                  ) * 100
                )
              )
            : 0;

        return {
          id: client.id,
          name: canonical.fullName || 'Unnamed Client',
          role: 'Client',
          email: canonical.email || '',
          phone: canonical.phone || '',
          nationality: canonical.country || 'Not provided',
          state: canonical.state || '',
          timezone: canonical.timezone || '',
          gender: canonical.gender || 'Not provided',
          dateOfBirth: canonical.dateOfBirth || '',
          ethnicity: canonical.ethnicity || '',
          disability: canonical.disability || 'Not provided',
          veteran: canonical.veteran || 'Not provided',
          currentLocation: canonical.currentLocation || 'Not provided',
          targetMarkets,
          targetRoles,
          targetIndustries: canonical.targetIndustries || 'Not provided',
          specialization: canonical.specialization || 'Not provided',
          workType: canonical.workType || 'Not provided',
          schedule: canonical.schedule || 'Not provided',
          employmentType: canonical.employmentType || 'Not provided',
          duration: canonical.duration || 'Not provided',
          locations: preferredLocations,
          targetCountries:
            targetMarkets.length > 0
              ? targetMarkets.join(', ')
              : preferredLocations.length > 0
                ? preferredLocations.join(', ')
                : canonical.country || 'Not provided',
          salaryExpectation: canonical.salaryExpectation || 'Not provided',
          workAuthorization: canonical.workAuthorization || 'Not provided',
          sponsorship: canonical.sponsorship || 'Not provided',
          yearsExperience: canonical.yearsExperience || 'Not provided',
          seniorityLevel: canonical.seniorityLevel || '',
          resumeTailoringStyle: canonical.resumeTailoringStyle || '',
          excludedCompanies: canonical.excludedCompanies,
          priorityCompanies: canonical.priorityCompanies,
          linkedinUrl: canonical.linkedinUrl || '',
          portfolioUrl: canonical.portfolioUrl || '',
          additionalPreferences: canonical.additionalPreferences || 'Not provided',
          mainFolderUrl: canonical.mainFolderUrl || '',
          resumeFolderUrl: canonical.resumeFolderUrl || '',
          trackingSheetUrl: canonical.trackingSheetUrl || '',
          tailoredResumeUrl: canonical.tailoredResumeUrl || '',
          resumeDriveLink: canonical.resumeDriveLink || '',
          lastUpdatedAt: canonical.lastUpdatedAt,
          jobRequests:
            jobRequestsByClientId.get(
              client.id
            ) || [],
          hasResume: canonical.hasResume,
          hasOriginalResume: Boolean(client.resume_path),
          hasTailoredResume: Boolean(
            client.tailored_resume_path || client.tailored_resume_url
          ),
          tailoredResumeUpdatedAt: client.tailored_resume_updated_at || null,
          onboardingStatus: canonical.onboardingStatus,
          progress,
          rejectedRoles: 0,
          selectedRoles: 0,
          interviews:
            Number(
              client.interviews || 0
            ),
          feedbacks:
            feedbackCountByClientId.get(
              client.id
            ) || 0,
          offers: 0,
          applications:
            applicationsCompleted,
          applicationLimit,
          applicantTarget,
          applicantPeriodCompleted,
          applicantTargetRemaining,
          applicantTargetProgress,
          clientPeriodCompleted,
          subscriptionStatus:
            currentSubscription
              ?.status || null,
          subscriptionPeriodStart:
            currentSubscription
              ?.current_period_start ||
            null,
          subscriptionPeriodEnd:
            currentSubscription
              ?.current_period_end ||
            null,
          gracePeriodEndsAt:
            currentSubscription
              ?.grace_period_ends_at ||
            null,
          status:
            client.status ||
            'active',
        };
      })
      .filter(Boolean);

  checkpoint('responseMapping');
  console.info('[Applicant clients timing]', timings);

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  return res.status(200).json({
    clients,
    feedback,
    performance,
    leaderboard,
    lineManager,
  });
}

export default async function handler(
  req,
  res
) {
  if (req.method !== 'GET') {
    res.setHeader(
      'Allow',
      'GET'
    );

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    return await getClients(
      req,
      res
    );
  } catch (error) {
    const statusCode =
      error instanceof ApiError
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Applicant clients API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to load your assigned clients right now.'
            : error.message,
      });
  }
}
