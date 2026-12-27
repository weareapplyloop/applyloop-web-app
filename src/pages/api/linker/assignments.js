import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireLinker } from '../../../lib/auth/requireLinker';
import {
  getLinkerEmployment,
} from '../../../lib/linkers/getLinkerEmployment';

function unique(values) {
  return [
    ...new Set(
      values.filter(Boolean)
    ),
  ];
}

async function getAssignments(req, res) {
  const {
    profile: linkerProfile,
    supabase,
  } = await requireLinker(req);

  let employment = {
    lineManager: null,
    nda: null,
  };

  try {
    employment =
      await getLinkerEmployment(
        supabase,
        linkerProfile.id
      );
  } catch (employmentError) {
    console.warn(
      'Linker employment information is temporarily unavailable:',
      employmentError
    );
  }

  const {
    data: assignmentRows,
    error: assignmentsError,
  } = await supabase
    .from(
      'linker_applicant_assignments'
    )
    .select(
      'id, applicant_id, assigned_at'
    )
    .eq(
      'linker_user_id',
      linkerProfile.id
    )
    .eq('is_active', true)
    .order('assigned_at', {
      ascending: false,
    });

  if (assignmentsError) {
    console.error(
      'Unable to load Linker assignments:',
      assignmentsError
    );

    throw new ApiError(
      500,
      'Your Linker assignments could not be loaded.'
    );
  }

  const assignments =
    assignmentRows || [];

  const {
    data: linkerRequestRows,
    error: linkerRequestsError,
  } = await supabase
    .from('client_job_requests')
    .select(
      [
        'id',
        'client_id',
        'status',
        'reviewed_at',
        'created_at',
        'updated_at',
      ].join(', ')
    )
    .eq(
      'submitted_by',
      linkerProfile.id
    )
    .eq('request_source', 'linker');

  if (linkerRequestsError) {
    console.error(
      'Unable to load Linker request metrics:',
      linkerRequestsError
    );

    throw new ApiError(
      500,
      'Your Linker activity could not be loaded.'
    );
  }

  const linkerRequests =
    linkerRequestRows || [];

  const {
    data: linkerPerformanceRows,
    error: linkerPerformanceError,
  } = await supabase.rpc(
    'get_linker_performance'
  );

  if (linkerPerformanceError) {
    console.error(
      'Unable to load Linker quality rating:',
      linkerPerformanceError
    );

    throw new ApiError(
      500,
      'Your Linker rating could not be loaded.'
    );
  }

  const linkerPerformance =
    (
      linkerPerformanceRows || []
    ).find(
      (performance) =>
        performance.linker_user_id ===
        linkerProfile.id
    ) || {};

  const qualityRating =
    Number(
      linkerPerformance
        .quality_rating || 0
    );

  const ratingCount =
    Number(
      linkerPerformance
        .rating_count || 0
    );

  const linkerRequestIds =
    unique(
      linkerRequests.map(
        (request) => request.id
      )
    );

  let sourcedApplicationRows = [];

  if (linkerRequestIds.length > 0) {
    const {
      data: sourcedApplications,
      error: sourcedApplicationsError,
    } = await supabase
      .from('applications')
      .select(
        [
          'id',
          'client_id',
          'job_request_id',
          'company',
          'position',
          'status',
          'applied_at',
          'job_url',
        ].join(', ')
      )
      .in(
        'job_request_id',
        linkerRequestIds
      )
      .order('applied_at', {
        ascending: false,
      });

    if (sourcedApplicationsError) {
      console.error(
        'Unable to load Linker-sourced application outcomes:',
        sourcedApplicationsError
      );

      throw new ApiError(
        500,
        'Your Linker application outcomes could not be loaded.'
      );
    }

    sourcedApplicationRows =
      sourcedApplications || [];
  }

  const now =
    Date.now();

  const needsAttention =
    linkerRequests.filter(
      (request) => {
        const isNew =
          request.status === 'new';

        const isInReview =
          request.status ===
          'in_review';

        if (!isNew && !isInReview) {
          return false;
        }

        const reference =
          isInReview
            ? request.reviewed_at ||
              request.updated_at ||
              request.created_at
            : request.created_at;

        const referenceTime =
          new Date(reference).getTime();

        if (
          !Number.isFinite(
            referenceTime
          )
        ) {
          return false;
        }

        const ageHours =
          (
            now -
            referenceTime
          ) /
          (
            1000 *
            60 *
            60
          );

        return isNew
          ? ageHours >= 24
          : ageHours >= 48;
      }
    ).length;

  const openOpportunities =
    linkerRequests.filter(
      (request) =>
        request.status === 'new' ||
        request.status ===
          'in_review'
    ).length;

  const convertedApplications =
    sourcedApplicationRows.length;

  const conversionRate =
    linkerRequests.length > 0
      ? Math.min(
          100,
          Math.round(
            (
              convertedApplications /
              linkerRequests.length
            ) * 100
          )
        )
      : 0;

  const sourcedInterviews =
    sourcedApplicationRows.filter(
      (application) =>
        application.status ===
        'Interview Scheduled'
    ).length;

  const sourcedOffers =
    sourcedApplicationRows.filter(
      (application) =>
        application.status ===
        'Offer Received'
    ).length;

  const sourcedRejected =
    sourcedApplicationRows.filter(
      (application) =>
        application.status ===
        'Rejected'
    ).length;

  const sourcedApplicationResults =
    sourcedApplicationRows.map(
      (application) => ({
        id: application.id,
        clientId:
          application.client_id,
        jobRequestId:
          application.job_request_id,
        company:
          application.company,
        position:
          application.position,
        status:
          application.status,
        appliedAt:
          application.applied_at,
        jobLink:
          application.job_url || '',
      })
    );

  const todayStart =
    new Date();

  todayStart.setUTCHours(
    0,
    0,
    0,
    0
  );

  const linksFoundToday =
    linkerRequests.filter(
      (request) =>
        new Date(
          request.created_at
        ).getTime() >=
        todayStart.getTime()
    ).length;

  const applicationInProgress =
    linkerRequests.filter(
      (request) =>
        request.status ===
        'in_review'
    ).length;

  const {
    data: activeLinkerProfiles,
    error: activeLinkersError,
  } = await supabase
    .from('profiles')
    .select(`
      id,
      full_name
    `)
    .eq('role', 'linker')
    .eq('account_status', 'active');

  if (activeLinkersError) {
    console.error(
      'Unable to load active Linkers for leaderboard:',
      activeLinkersError
    );

    throw new ApiError(
      500,
      'The Linker leaderboard could not be loaded.'
    );
  }

  const activeLinkerIds =
    (activeLinkerProfiles || [])
      .map(
        (profile) =>
          profile.id
      )
      .filter(Boolean);

  let leaderboardRequestRows = [];
  let leaderboardApplicationRows = [];

  if (activeLinkerIds.length > 0) {
    const {
      data: leaderboardRequests,
      error: leaderboardRequestsError,
    } = await supabase
      .from('client_job_requests')
      .select(`
        id,
        submitted_by
      `)
      .eq('request_source', 'linker')
      .in(
        'submitted_by',
        activeLinkerIds
      );

    if (leaderboardRequestsError) {
      console.error(
        'Unable to load Linker leaderboard requests:',
        leaderboardRequestsError
      );

      throw new ApiError(
        500,
        'The Linker leaderboard could not be loaded.'
      );
    }

    leaderboardRequestRows =
      leaderboardRequests || [];

    const leaderboardRequestIds =
      leaderboardRequestRows
        .map(
          (request) =>
            request.id
        )
        .filter(Boolean);

    if (
      leaderboardRequestIds.length > 0
    ) {
      const {
        data:
          leaderboardApplications,
        error:
          leaderboardApplicationsError,
      } = await supabase
        .from('applications')
        .select(`
          id,
          job_request_id,
          status
        `)
        .in(
          'job_request_id',
          leaderboardRequestIds
        );

      if (
        leaderboardApplicationsError
      ) {
        console.error(
          'Unable to load Linker leaderboard application outcomes:',
          leaderboardApplicationsError
        );

        throw new ApiError(
          500,
          'The Linker leaderboard could not be loaded.'
        );
      }

      leaderboardApplicationRows =
        leaderboardApplications || [];
    }
  }

  const leaderboardRequestOwnerById =
    new Map(
      leaderboardRequestRows.map(
        (request) => [
          request.id,
          request.submitted_by,
        ]
      )
    );

  const leaderboardSummaryByLinkerId =
    new Map();

  (activeLinkerProfiles || []).forEach(
    (profile) => {
      leaderboardSummaryByLinkerId.set(
        profile.id,
        {
          linksSourced: 0,
          convertedApplications: 0,
          interviews: 0,
        }
      );
    }
  );

  leaderboardRequestRows.forEach(
    (request) => {
      const summary =
        leaderboardSummaryByLinkerId.get(
          request.submitted_by
        );

      if (!summary) {
        return;
      }

      summary.linksSourced += 1;
    }
  );

  leaderboardApplicationRows.forEach(
    (application) => {
      const linkerId =
        leaderboardRequestOwnerById.get(
          application.job_request_id
        );

      const summary =
        leaderboardSummaryByLinkerId.get(
          linkerId
        );

      if (!summary) {
        return;
      }

      summary.convertedApplications += 1;

      if (
        application.status ===
        'Interview Scheduled'
      ) {
        summary.interviews += 1;
      }
    }
  );

  const leaderboard =
    (activeLinkerProfiles || [])
      .map((profile) => {
        const summary =
          leaderboardSummaryByLinkerId.get(
            profile.id
          ) || {
            linksSourced: 0,
            convertedApplications: 0,
            interviews: 0,
          };

        const linkerConversionRate =
          summary.linksSourced > 0
            ? Math.min(
                100,
                Math.round(
                  (
                    summary
                      .convertedApplications /
                    summary.linksSourced
                  ) * 100
                )
              )
            : 0;

        return {
          linkerId: profile.id,
          name:
            profile.full_name ||
            'Unnamed Linker',
          conversionRate:
            linkerConversionRate,
          interviews:
            summary.interviews,
          opportunitiesSourced:
            summary.linksSourced,
        };
      })
      .sort((a, b) => {
        if (
          b.conversionRate !==
          a.conversionRate
        ) {
          return (
            b.conversionRate -
            a.conversionRate
          );
        }

        if (
          b.interviews !==
          a.interviews
        ) {
          return (
            b.interviews -
            a.interviews
          );
        }

        if (
          b.opportunitiesSourced !==
          a.opportunitiesSourced
        ) {
          return (
            b.opportunitiesSourced -
            a.opportunitiesSourced
          );
        }

        return a.name.localeCompare(
          b.name
        );
      })
      .map((entry, index) => ({
        ...entry,
        position: index + 1,
      }));

  const applicantIds =
    unique(
      assignments.map(
        (assignment) =>
          assignment.applicant_id
      )
    );

  if (applicantIds.length === 0) {
    res.setHeader(
      'Cache-Control',
      'no-store'
    );

    return res.status(200).json({
      applicants: [],
      clients: [],
      applications: [],
      sourcedApplications:
        sourcedApplicationResults,
      leaderboard,
      employment,
      summary: {
        assignedApplicants: 0,
        assignedClients: 0,
        linksFoundToday,
        activeClients: 0,
        linksSourced:
          linkerRequests.length,
        applicationInProgress,
        convertedApplications,
        conversionRate,
        interviews:
          sourcedInterviews,
        offers:
          sourcedOffers,
        rejected:
          sourcedRejected,
        openOpportunities,
        needsAttention,
        qualityRating,
        ratingCount,
      },
    });
  }

  const {
    data: applicantRows,
    error: applicantsError,
  } = await supabase
    .from('applicants')
    .select(
      [
        'id',
        'user_id',
        'work_email',
        'assigned_team',
        'availability',
        'active_tasks',
        'completed_tasks',
        'quality_rating',
        'completion_rate',
      ].join(', ')
    )
    .in('id', applicantIds);

  if (applicantsError) {
    console.error(
      'Unable to load assigned Applicants:',
      applicantsError
    );

    throw new ApiError(
      500,
      'Your assigned Applicants could not be loaded.'
    );
  }

  const applicants =
    applicantRows || [];

  const {
    data: performanceRows,
    error: performanceError,
  } = await supabase.rpc(
    'get_applicant_performance'
  );

  if (performanceError) {
    console.error(
      'Unable to load Applicant performance:',
      performanceError
    );

    throw new ApiError(
      500,
      'Applicant performance could not be loaded.'
    );
  }

  const performanceByApplicantId =
    new Map(
      (performanceRows || []).map(
        (performance) => [
          performance.applicant_id,
          performance,
        ]
      )
    );

  const applicantUserIds =
    unique(
      applicants.map(
        (applicant) =>
          applicant.user_id
      )
    );

  let applicantProfiles = [];

  if (applicantUserIds.length > 0) {
    const {
      data: profileRows,
      error: profilesError,
    } = await supabase
      .from('profiles')
      .select(
        'id, email, full_name, account_status'
      )
      .in('id', applicantUserIds);

    if (profilesError) {
      console.error(
        'Unable to load assigned Applicant profiles:',
        profilesError
      );

      throw new ApiError(
        500,
        'Your assigned Applicant profiles could not be loaded.'
      );
    }

    applicantProfiles =
      profileRows || [];
  }

  const {
    data: clientAssignmentRows,
    error: clientAssignmentsError,
  } = await supabase
    .from(
      'client_applicant_assignments'
    )
    .select(
      'client_id, applicant_id, created_at'
    )
    .in('applicant_id', applicantIds);

  if (clientAssignmentsError) {
    console.error(
      'Unable to load Applicant client assignments:',
      clientAssignmentsError
    );

    throw new ApiError(
      500,
      'Assigned client relationships could not be loaded.'
    );
  }

  const clientAssignments =
    clientAssignmentRows || [];

  const clientIds =
    unique(
      clientAssignments.map(
        (assignment) =>
          assignment.client_id
      )
    );

  let clientRows = [];

  if (clientIds.length > 0) {
    const {
      data: clients,
      error: clientsError,
    } = await supabase
      .from('clients')
      .select(
        [
          'id',
          'user_id',
          'plan',
          'application_limit',
          'applications_completed',
          'state_province',
          'status',
        ].join(', ')
      )
      .in('id', clientIds);

    if (clientsError) {
      console.error(
        'Unable to load assigned Clients:',
        clientsError
      );

      throw new ApiError(
        500,
        'Your assigned Clients could not be loaded.'
      );
    }

    clientRows =
      clients || [];
  }

  const clientUserIds =
    unique(
      clientRows.map(
        (client) =>
          client.user_id
      )
    );

  let clientProfiles = [];

  if (clientUserIds.length > 0) {
    const {
      data: profileRows,
      error: profilesError,
    } = await supabase
      .from('profiles')
      .select(
        [
          'id',
          'email',
          'full_name',
          'country',
          'account_status',
        ].join(', ')
      )
      .in('id', clientUserIds);

    if (profilesError) {
      console.error(
        'Unable to load assigned Client profiles:',
        profilesError
      );

      throw new ApiError(
        500,
        'Your assigned Client profiles could not be loaded.'
      );
    }

    clientProfiles =
      profileRows || [];
  }

  let applicationRows = [];

  if (clientIds.length > 0) {
    const {
      data: applications,
      error: applicationsError,
    } = await supabase
      .from('applications')
      .select(
        [
          'id',
          'client_id',
          'job_request_id',
          'company',
          'position',
          'status',
          'link_source',
          'applied_at',
          'job_url',
        ].join(', ')
      )
      .in('client_id', clientIds)
      .in(
        'created_by',
        applicantUserIds
      )
      .order('applied_at', {
        ascending: false,
      })
      .limit(100);

    if (applicationsError) {
      console.error(
        'Unable to load assigned Client applications:',
        applicationsError
      );

      throw new ApiError(
        500,
        'Assigned Client applications could not be loaded.'
      );
    }

    applicationRows =
      applications || [];
  }

  const assignmentsByApplicantId =
    new Map(
      assignments.map(
        (assignment) => [
          assignment.applicant_id,
          assignment,
        ]
      )
    );

  const applicantProfilesById =
    new Map(
      applicantProfiles.map(
        (profile) => [
          profile.id,
          profile,
        ]
      )
    );

  const applicantsById =
    new Map(
      applicants.map(
        (applicant) => [
          applicant.id,
          applicant,
        ]
      )
    );

  const applicantResults =
    applicantIds
      .map((applicantId) => {
        const applicant =
          applicantsById.get(
            applicantId
          );

        if (!applicant) {
          return null;
        }

        const profile =
          applicantProfilesById.get(
            applicant.user_id
          );

        const assignment =
          assignmentsByApplicantId.get(
            applicant.id
          );

        const performance =
          performanceByApplicantId.get(
            applicant.id
          ) || {};

        return {
          id: applicant.id,
          userId: applicant.user_id,
          assignmentId:
            assignment?.id || '',
          assignedAt:
            assignment?.assigned_at ||
            null,
          fullName:
            profile?.full_name ||
            'Unnamed Applicant',
          email:
            profile?.email ||
            applicant.work_email ||
            '',
          workEmail:
            applicant.work_email || '',
          team:
            applicant.assigned_team || '',
          availability:
            applicant.availability,
          accountStatus:
            profile?.account_status ||
            'unknown',
          activeTasks:
            Number(
              applicant.active_tasks || 0
            ),
          completedTasks:
            Number(
              performance
                .completed_tasks || 0
            ),
          clientSatisfaction:
            Number(
              performance
                .quality_rating || 0
            ),
          ratingCount:
            Number(
              performance
                .rating_count || 0
            ),
          completionRate:
            Number(
              performance
                .completion_rate || 0
            ),
          canReceiveLinks:
            applicant.availability ===
              'available' &&
            profile?.account_status ===
              'active',
        };
      })
      .filter(Boolean);

  const clientProfilesById =
    new Map(
      clientProfiles.map(
        (profile) => [
          profile.id,
          profile,
        ]
      )
    );

  const applicantIdsByClientId =
    new Map();

  clientAssignments.forEach(
    (assignment) => {
      const current =
        applicantIdsByClientId.get(
          assignment.client_id
        ) || [];

      current.push(
        assignment.applicant_id
      );

      applicantIdsByClientId.set(
        assignment.client_id,
        unique(current)
      );
    }
  );

  const requestsByClientId =
    new Map();

  linkerRequests.forEach(
    (request) => {
      const current =
        requestsByClientId.get(
          request.client_id
        ) || [];

      current.push(request);

      requestsByClientId.set(
        request.client_id,
        current
      );
    }
  );

  const applicationsByClientId =
    new Map();

  applicationRows.forEach(
    (application) => {
      const current =
        applicationsByClientId.get(
          application.client_id
        ) || [];

      current.push(application);

      applicationsByClientId.set(
        application.client_id,
        current
      );
    }
  );

  const clientResults =
    clientRows.map((client) => {
      const profile =
        clientProfilesById.get(
          client.user_id
        );

      const assignedApplicantIds =
        applicantIdsByClientId.get(
          client.id
        ) || [];

      const clientRequests =
        requestsByClientId.get(
          client.id
        ) || [];

      const clientApplications =
        applicationsByClientId.get(
          client.id
        ) || [];

      const countStatus =
        (status) =>
          clientApplications.filter(
            (application) =>
              application.status ===
              status
          ).length;

      const latestActivity =
        [
          ...clientRequests.map(
            (request) =>
              request.created_at
          ),
          ...clientApplications.map(
            (application) =>
              application.applied_at
          ),
        ]
          .filter(Boolean)
          .sort()
          .reverse()[0] || null;

      return {
        id: client.id,
        userId: client.user_id,
        fullName:
          profile?.full_name ||
          'Unnamed Client',
        email:
          profile?.email || '',
        country:
          profile?.country ||
          'Not provided',
        state:
          client.state_province || '',
        plan: client.plan,
        status: client.status,
        accountStatus:
          profile?.account_status ||
          'unknown',
        applicationLimit:
          Number(
            client.application_limit || 0
          ),
        applicationsCompleted:
          Number(
            client.applications_completed ||
              0
          ),
        linksSourced:
          clientRequests.length,
        completedLinks:
          clientRequests.filter(
            (request) =>
              request.status ===
              'converted'
          ).length,
        upcomingInterviews:
          countStatus(
            'Interview Scheduled'
          ),
        offersReceived:
          countStatus(
            'Offer Received'
          ),
        rejectedApplications:
          countStatus('Rejected'),
        lastActivity:
          latestActivity,
        applicantIds:
          assignedApplicantIds,
        canReceiveLinks:
          client.status === 'active' &&
          profile?.account_status ===
            'active' &&
          assignedApplicantIds.some(
            (applicantId) =>
              applicantResults.some(
                (applicant) =>
                  applicant.id ===
                    applicantId &&
                  applicant.canReceiveLinks
              )
          ),
      };
    });

  const clientNamesById =
    new Map(
      clientResults.map(
        (client) => [
          client.id,
          client.fullName,
        ]
      )
    );

  const applicationResults =
    applicationRows.map(
      (application) => ({
        id: application.id,
        clientId:
          application.client_id,
        jobRequestId:
          application.job_request_id ||
          null,
        clientName:
          clientNamesById.get(
            application.client_id
          ) || 'Unnamed Client',
        company:
          application.company,
        position:
          application.position,
        status:
          application.status,
        linkSource:
          application.link_source,
        appliedAt:
          application.applied_at,
        jobLink:
          application.job_url || '',
      })
    );

  const activeClients =
    clientResults.filter(
      (client) =>
        client.status === 'active' &&
        client.accountStatus ===
          'active'
    ).length;

  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  return res.status(200).json({
    applicants: applicantResults,
    clients: clientResults,
    applications:
      applicationResults,
    sourcedApplications:
      sourcedApplicationResults,
    leaderboard,
    employment,
    summary: {
      assignedApplicants:
        applicantResults.length,
      assignedClients:
        clientResults.length,
      linksFoundToday,
      activeClients,
      linksSourced:
        linkerRequests.length,
      applicationInProgress,
      convertedApplications,
      conversionRate,
      interviews:
        sourcedInterviews,
      offers:
        sourcedOffers,
      rejected:
        sourcedRejected,
      openOpportunities,
      needsAttention,
      qualityRating,
      ratingCount,
    },
  });
}

export default async function handler(
  req,
  res
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    return await getAssignments(
      req,
      res
    );
  } catch (error) {
    if (error instanceof ApiError) {
      return res
        .status(error.statusCode)
        .json({
          error: error.message,
        });
    }

    console.error(
      'Unexpected Linker assignments error:',
      error
    );

    return res.status(500).json({
      error:
        'The Linker workspace could not be loaded.',
    });
  }
}
