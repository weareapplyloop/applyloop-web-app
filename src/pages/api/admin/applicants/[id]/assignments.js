import {
  ApiError,
  requireAdmin,
} from '../../../../../lib/auth/requireAdmin';
import {
  getApplicantLineManager,
} from '../../../../../lib/applicants/getLineManager';
import { resolveCanonicalClientProfile } from '../../../../../lib/clients/buildCanonicalClientProfile';

function getApplicantId(req) {
  const applicantId = Array.isArray(req.query.id)
    ? req.query.id[0]
    : req.query.id;

  if (!applicantId) {
    throw new ApiError(
      400,
      'An applicant ID is required.'
    );
  }

  return applicantId;
}

async function requireApplicant(
  supabase,
  applicantId
) {
  const {
    data: applicant,
    error: applicantError,
  } = await supabase
    .from('applicants')
    .select('id, user_id, availability')
    .eq('id', applicantId)
    .single();

  if (applicantError || !applicant) {
    throw new ApiError(
      404,
      'The applicant could not be found.'
    );
  }

  const {
    data: profile,
    error: profileError,
  } = await supabase
    .from('profiles')
    .select('account_status')
    .eq('id', applicant.user_id)
    .single();

  if (profileError || !profile) {
    throw new ApiError(
      404,
      'The applicant profile could not be found.'
    );
  }

  return {
    ...applicant,
    accountStatus:
      profile.account_status,
  };
}

async function listAssignments(req, res) {
  const {
    profile,
    supabase,
  } = await requireAdmin(req);

  const canAccessInternalNotes =
    ['admin', 'owner'].includes(
      profile.role
    );

  const applicantId = getApplicantId(req);

  const applicant =
    await requireApplicant(
      supabase,
      applicantId
    );

  let lineManager = null;

  try {
    lineManager =
      await getApplicantLineManager(
        supabase,
        applicantId
      );
  } catch (lineManagerError) {
    console.error(
      'Unable to load Applicant Line Manager for preview:',
      lineManagerError
    );

    throw new ApiError(
      500,
      'The Applicant Line Manager could not be loaded.'
    );
  }

  const applicantCanReceiveAssignments =
    applicant.accountStatus === 'active' &&
    applicant.availability === 'available';

  const clientSelect = [
    'id',
    'user_id',
    'plan',
    'application_limit',
    'applications_completed',
    'interviews',
    'gender',
    'address',
    'state_province',
    'disability',
    'veteran',
    'portfolio_url',
    'linkedin_url',
    'resume_path',
    'tailored_resume_path',
    'tailored_resume_url',
    'main_folder_url',
    'resume_folder_url',
    'tracking_sheet_url',
    ...(canAccessInternalNotes
      ? ['notes']
      : []),
    'assigned_team',
    'status',
    'created_at',
    'updated_at',
  ].join(', ');

  const {
    data: clientRows,
    error: clientsError,
  } = await supabase
    .from('clients')
    .select(clientSelect)
    .order('created_at', {
      ascending: false,
    });

  if (clientsError) {
    console.error(
      'Unable to load clients for assignment:',
      clientsError
    );

    throw new ApiError(
      500,
      'The client list could not be loaded.'
    );
  }

  const clientIds = (clientRows || []).map(
    (client) => client.id
  );

  const userIds = [
    ...new Set(
      (clientRows || []).map(
        (client) => client.user_id
      )
    ),
  ];

  let profiles = [];
  let onboardingForms = [];

  if (userIds.length > 0) {
    const [
      { data: profileRows, error: profilesError },
      { data: onboardingRows },
    ] = await Promise.all([
      supabase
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
        .in('id', userIds),
      supabase
        .from('client_onboarding_forms')
        .select(`
          user_id,
          answers,
          status,
          submitted_at,
          last_saved_at,
          updated_at
        `)
        .in('user_id', userIds),
    ]);

    if (profilesError) {
      console.error(
        'Unable to load client profiles for assignment:',
        profilesError
      );

      throw new ApiError(
        500,
        'The client profiles could not be loaded.'
      );
    }

    profiles = profileRows || [];
    onboardingForms = onboardingRows || [];
  }

  let assignmentRows = [];

  if (clientIds.length > 0) {
    const {
      data: assignments,
      error: assignmentsError,
    } = await supabase
      .from('client_applicant_assignments')
      .select(`
        id,
        client_id,
        applicant_id,
        created_at
      `)
      .in('client_id', clientIds);

    if (assignmentsError) {
      console.error(
        'Unable to load client applicant assignments:',
        assignmentsError
      );

      throw new ApiError(
        500,
        'The client assignments could not be loaded.'
      );
    }

    assignmentRows = assignments || [];
  }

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

  const assignmentCountByClientId =
    new Map();

  const assignedClientIds =
    new Set();

  assignmentRows.forEach((assignment) => {
    assignmentCountByClientId.set(
      assignment.client_id,
      (
        assignmentCountByClientId.get(
          assignment.client_id
        ) || 0
      ) + 1
    );

    if (
      assignment.applicant_id ===
      applicantId
    ) {
      assignedClientIds.add(
        assignment.client_id
      );
    }
  });

  const clients = (clientRows || []).map(
    (client) => {
      const profile = profilesById.get(
        client.user_id
      );
      const onboarding = onboardingByUserId.get(
        client.user_id
      );
      const canonical = resolveCanonicalClientProfile({
        profile,
        client,
        onboarding,
      });

      const assignmentCount =
        assignmentCountByClientId.get(
          client.id
        ) || 0;

      const isAssigned =
        assignedClientIds.has(client.id);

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

      return {
        id: client.id,
        name: canonical.fullName || 'Unnamed Client',
        fullName: canonical.fullName || 'Unnamed Client',
        email: canonical.email || '',
        phone: canonical.phone || '',
        plan: client.plan,
        applicationLimit,
        applications:
          applicationsCompleted,
        progress,
        interviews:
          Number(
            client.interviews || 0
          ),
        gender: canonical.gender || 'Not provided',
        nationality: canonical.country || 'Not provided',
        state: canonical.state || '',
        timezone: canonical.timezone || '',
        dateOfBirth: canonical.dateOfBirth || '',
        ethnicity: canonical.ethnicity || '',
        disability: canonical.disability || 'Not provided',
        veteran: canonical.veteran || 'Not provided',
        currentLocation: canonical.currentLocation || 'Not provided',
        targetMarkets: canonical.targetMarkets,
        targetRoles: canonical.targetRoles,
        targetIndustries: canonical.targetIndustries || 'Not provided',
        specialization: canonical.specialization || 'Not provided',
        workType: canonical.workType || 'Not provided',
        schedule: canonical.schedule || 'Not provided',
        employmentType: canonical.employmentType || 'Not provided',
        duration: canonical.duration || 'Not provided',
        locations: canonical.preferredLocations,
        targetCountries:
          canonical.targetMarkets.length > 0
            ? canonical.targetMarkets.join(', ')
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
        hasResume: canonical.hasResume,
        hasOriginalResume: canonical.hasOriginalResume,
        hasTailoredResume: canonical.hasTailoredResume,
        onboardingStatus: canonical.onboardingStatus,
        lastUpdatedAt: canonical.lastUpdatedAt,
        rejectedRoles: 0,
        selectedRoles: 0,
        feedbacks: 0,
        offers: 0,
        ...(canAccessInternalNotes
          ? {
              notes:
                client.notes ||
                'No admin notes available.',
            }
          : {}),
        assignedTeam:
          client.assigned_team || '',
        status: client.status,
        assignmentCount,
        assignmentLimit: null,
        remainingSlots: null,
        isAssigned,
        canAssign:
          applicantCanReceiveAssignments &&
          client.status === 'active' &&
          !isAssigned,
      };
    }
  );

  return res.status(200).json({
    applicantId,
    clients,
    lineManager,
  });
}

async function createAssignment(req, res) {
  const {
    profile: adminProfile,
    supabase,
  } = await requireAdmin(req);

  const applicantId = getApplicantId(req);

  const applicant =
    await requireApplicant(
      supabase,
      applicantId
    );

  if (
    applicant.accountStatus !== 'active'
  ) {
    throw new ApiError(
      409,
      'Reactivate this applicant before assigning another client.'
    );
  }

  if (
    applicant.availability !== 'available'
  ) {
    throw new ApiError(
      409,
      'Set this applicant to Available before assigning another client.'
    );
  }

  const clientId = String(
    req.body?.clientId || ''
  ).trim();

  if (!clientId) {
    throw new ApiError(
      400,
      'Select a client to assign.'
    );
  }

  const {
    data: client,
    error: clientError,
  } = await supabase
    .from('clients')
    .select('id, status')
    .eq('id', clientId)
    .single();

  if (clientError || !client) {
    throw new ApiError(
      404,
      'The client could not be found.'
    );
  }

  if (client.status !== 'active') {
    throw new ApiError(
      409,
      'Only active clients can receive new applicant assignments.'
    );
  }

  const {
    data: existingAssignment,
  } = await supabase
    .from('client_applicant_assignments')
    .select('id')
    .eq('client_id', clientId)
    .eq('applicant_id', applicantId)
    .maybeSingle();

  if (existingAssignment) {
    throw new ApiError(
      409,
      'This client is already assigned to this applicant.'
    );
  }

  const {
    data: assignmentRows,
    error: assignmentError,
  } = await supabase.rpc(
    'create_client_applicant_assignment',
    {
      p_applicant_id:
        applicantId,
      p_client_id:
        clientId,
      p_assigned_by:
        adminProfile.id,
    }
  );

  const assignment =
    Array.isArray(assignmentRows)
      ? assignmentRows[0]
      : assignmentRows;

  if (
    assignmentError ||
    !assignment
  ) {
    const assignmentMessage =
      assignmentError?.message ||
      '';

    const normalizedMessage =
      assignmentMessage
        .toLowerCase();

    if (
      normalizedMessage.includes(
        'already assigned to this applicant'
      )
    ) {
      throw new ApiError(
        409,
        'This client is already assigned to this applicant.'
      );
    }

    if (
      normalizedMessage.includes(
        'reactivate this applicant'
      )
    ) {
      throw new ApiError(
        409,
        'Reactivate this applicant before assigning another client.'
      );
    }

    if (
      normalizedMessage.includes(
        'set this applicant to available'
      )
    ) {
      throw new ApiError(
        409,
        'Set this applicant to Available before assigning another client.'
      );
    }

    if (
      normalizedMessage.includes(
        'only active clients'
      )
    ) {
      throw new ApiError(
        409,
        'Only active clients can receive new applicant assignments.'
      );
    }

    if (
      normalizedMessage.includes(
        'client not found'
      )
    ) {
      throw new ApiError(
        404,
        'The client could not be found.'
      );
    }

    if (
      normalizedMessage.includes(
        'applicant not found'
      ) ||
      normalizedMessage.includes(
        'applicant profile not found'
      )
    ) {
      throw new ApiError(
        404,
        'The applicant could not be found.'
      );
    }

    console.error(
      'Unable to assign client to applicant:',
      assignmentError
    );

    throw new ApiError(
      500,
      'The client could not be assigned.'
    );
  }

  return res.status(201).json({
    message:
      'Client assigned successfully.',
    assignment: {
      id: assignment.id,
      clientId:
        assignment.client_id,
      applicantId:
        assignment.applicant_id,
      assignedBy:
        assignment.assigned_by,
      createdAt:
        assignment.created_at,
    },
  });
}

async function deleteAssignment(req, res) {
  const { supabase } =
    await requireAdmin(req);

  const applicantId =
    getApplicantId(req);

  await requireApplicant(
    supabase,
    applicantId
  );

  const clientId = String(
    req.body?.clientId || ''
  ).trim();

  if (!clientId) {
    throw new ApiError(
      400,
      'Select a client to unassign.'
    );
  }

  const {
    data: assignment,
    error: assignmentError,
  } = await supabase
    .from(
      'client_applicant_assignments'
    )
    .select(`
      id,
      client_id,
      applicant_id
    `)
    .eq(
      'client_id',
      clientId
    )
    .eq(
      'applicant_id',
      applicantId
    )
    .maybeSingle();

  if (assignmentError) {
    console.error(
      'Unable to find client assignment:',
      assignmentError
    );

    throw new ApiError(
      500,
      'The client assignment could not be checked.'
    );
  }

  if (!assignment) {
    throw new ApiError(
      404,
      'This client is not assigned to this applicant.'
    );
  }

  const {
    error: deleteError,
  } = await supabase
    .from(
      'client_applicant_assignments'
    )
    .delete()
    .eq(
      'id',
      assignment.id
    );

  if (deleteError) {
    console.error(
      'Unable to unassign client from applicant:',
      deleteError
    );

    throw new ApiError(
      500,
      'The client could not be unassigned.'
    );
  }

  return res.status(200).json({
    message:
      'Client unassigned successfully.',
    assignment: {
      id: assignment.id,
      clientId:
        assignment.client_id,
      applicantId:
        assignment.applicant_id,
    },
  });
}

export default async function handler(
  req,
  res
) {
  if (
    !['GET', 'POST', 'DELETE'].includes(
      req.method
    )
  ) {
    res.setHeader(
      'Allow',
      'GET, POST, DELETE'
    );

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    if (req.method === 'GET') {
      return await listAssignments(
        req,
        res
      );
    }

    if (req.method === 'DELETE') {
      return await deleteAssignment(
        req,
        res
      );
    }

    return await createAssignment(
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
        `${req.method} applicant assignments API error:`,
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to manage client assignments right now.'
            : error.message,
      });
  }
}
