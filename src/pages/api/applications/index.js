import {
  PortalApiError,
  requirePortalProfile,
} from '../../../lib/auth/requirePortalProfile';
import {
  getClientServiceState,
} from '../../../lib/subscriptions/clientServiceState';
import {
  findDuplicateJobLink,
} from '../../../lib/jobs/jobLinkDeduplication';
import { readAll } from '../../../lib/supabase/readAll';
import { getChiefApplicantScope } from '../../../lib/auth/chiefApplicantScope';
import { createHash } from 'node:crypto';
import { decodeProof } from '../../../lib/uploads/decodeProof';
import { verifySnapshotBeforeSubmission } from '../../../lib/uploads/checkDuplicateSnapshot';
import { syncApplicationArtifacts } from '../../../lib/integrations/googleWorkspaceSync';
import { inferJobType, normalizeJobTypeLabel } from '../../../lib/applications/inferJobType';
import { computeThreeLensScores } from '../../../lib/ai/threeLensResumeScorer';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

const APPLICATION_STATUSES =
  new Set([
    'Interview Scheduled',
    'Waiting',
    'Offer Received',
    'Rejected',
    'Submitted',
  ]);



function sanitizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(
      (item) =>
        typeof item === 'string'
    )
    .map(
      (item) => item.trim()
    )
    .filter(Boolean);
}

function getStringArrayInput(
  value,
  label
) {
  if (!Array.isArray(value)) {
    return [];
  }

  if (
    value.some(
      (item) =>
        typeof item !== 'string'
    )
  ) {
    throw new PortalApiError(
      400,
      `${label} must contain only text values.`
    );
  }

  return sanitizeStringArray(
    value
  );
}

function getQueryValue(value) {
  if (Array.isArray(value)) {
    return String(value[0] || '')
      .trim();
  }

  return String(value || '')
    .trim();
}

function formatDate(value) {
  if (!value) {
    return '';
  }

  return new Date(
    value
  ).toLocaleDateString(
    'en-US',
    {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }
  );
}

function formatTime(value) {
  if (!value) {
    return '';
  }

  return new Date(
    value
  ).toLocaleTimeString(
    'en-US',
    {
      hour: 'numeric',
      minute: '2-digit',
    }
  );
}

function getDashboardStatus(status) {
  if (
    status ===
    'Interview Scheduled'
  ) {
    return 'Interview';
  }

  if (
    status ===
    'Offer Received'
  ) {
    return 'Offered';
  }

  if (
    status === 'Rejected'
  ) {
    return 'Rejected';
  }

  return 'Pending';
}

function getApplicationOrigin(
  application,
  jobRequest
) {
  if (!application.job_request_id) {
    return {
      origin: 'applicant',
      originLabel:
        'Applicant Sourced',
    };
  }

  if (
    jobRequest?.client_id ===
      application.client_id &&
    jobRequest?.request_source ===
      'linker'
  ) {
    return {
      origin: 'linker',
      originLabel:
        'Linker Sourced',
    };
  }

  if (
    jobRequest?.client_id ===
      application.client_id &&
    jobRequest?.request_source ===
      'client'
  ) {
    return {
      origin: 'client',
      originLabel:
        'Client Added',
    };
  }

  return {
    origin: 'shared',
    originLabel:
      'Shared Opportunity',
  };
}

function formatApplication(
  application,
  clientName = '',
  jobRequest = null
) {
  const {
    origin,
    originLabel,
  } = getApplicationOrigin(
    application,
    jobRequest
  );
  return {
    id: application.id,
    number:
      `#${application.id
        .slice(0, 8)
        .toUpperCase()}`,
    clientId:
      application.client_id,
    jobRequestId:
      application.job_request_id ||
      null,
    origin,
    originLabel,
    client:
      clientName ||
      'Client',
    company:
      application.company,
    position:
      application.position,
    location:
      application.location ||
      '',
    jobType:
      inferJobType(application),
    number:
      `#${String(application.id || '').replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    status:
      application.status,
    dashboardStatus:
      getDashboardStatus(
        application.status
      ),
    linkSource:
      application.link_source,
    role:
      application.role ||
      application.position,
    appliedAt:
      application.applied_at,
    date:
      formatDate(
        application.applied_at
      ),
    applicationTime:
      formatTime(
        application.applied_at
      ),
    preferences:
      sanitizeStringArray(
        application.preferences
      ),
    jobLink:
      application.job_url ||
      '',
    resume:
      application.resume_name ||
      'N/A',
    tailoredResumeText:
      application.tailored_resume_text ||
      '',
    coverLetter:
      application.cover_letter_name ||
      'N/A',
    feedback:
      application.feedback ||
      '',
    jobDetails:
      sanitizeStringArray(
        application.job_details
      ),
    qualities:
      sanitizeStringArray(
        application.qualities
      ),
    otherDetails:
      sanitizeStringArray(
        application.other_details
      ),
    hasProofSnapshot: Boolean(
      application.proof_snapshot_path ||
        application.drive_snapshot_url
    ),
    proofSnapshotName:
      application.proof_snapshot_name || '',
    proofConfirmationNote:
      application.proof_confirmation_note || '',
    proofUploadedAt:
      application.proof_uploaded_at || null,
    hasArchivedResumePdf: Boolean(
      application.tailored_resume_pdf_path ||
        application.drive_resume_url
    ),
    hasArchivedResumeDocx: Boolean(
      application.tailored_resume_docx_path ||
        application.drive_resume_url
    ),
    hasTailoredResume: Boolean(
      String(application.tailored_resume_text || '').trim() ||
        application.tailored_resume_pdf_path ||
        application.tailored_resume_docx_path ||
        application.drive_resume_url
    ),
    driveResumeUrl:
      application.drive_resume_url || '',
    driveSnapshotUrl:
      application.drive_snapshot_url || '',
    trackerSheetSyncedAt:
      application.tracker_sheet_synced_at || null,
    syncStatus:
      application.sync_status || 'archived_locally',
    syncMessage:
      application.sync_message || '',
    ...(() => {
      const hasStored =
        application.ats_score !== null &&
        application.ats_score !== undefined &&
        Number.isFinite(Number(application.ats_score));
      if (hasStored) {
        return {
          atsScore: Number(application.ats_score),
          recruiterScore:
            application.recruiter_score !== null && application.recruiter_score !== undefined
              ? Number(application.recruiter_score)
              : null,
          hiringManagerScore:
            application.hiring_manager_score !== null &&
            application.hiring_manager_score !== undefined
              ? Number(application.hiring_manager_score)
              : null,
          scoringSource: application.scoring_source || 'deterministic',
        };
      }
      if (String(application.tailored_resume_text || '').trim()) {
        const jdText = Array.isArray(application.job_details)
          ? application.job_details.join('\n')
          : String(application.job_details || '');
        const sc = computeThreeLensScores({
          resumeText: application.tailored_resume_text,
          jobDescription: jdText,
          company: application.company || '',
          position: application.position || '',
        });
        return {
          atsScore: sc.atsScore,
          recruiterScore: sc.recruiterScore,
          hiringManagerScore: sc.hiringManagerScore,
          scoringSource: sc.scoringSource,
        };
      }
      return {
        atsScore: null,
        recruiterScore: null,
        hiringManagerScore: null,
        scoringSource: '',
      };
    })(),
    createdAt:
      application.created_at,
    updatedAt:
      application.updated_at,
  };
}

async function getApplicantClientIds(
  supabase,
  applicantId
) {
  const {
    data: applicant,
    error: applicantError,
  } = await supabase
    .from('applicants')
    .select('id')
    .eq('id', applicantId)
    .single();

  if (
    applicantError ||
    !applicant
  ) {
    throw new PortalApiError(
      404,
      'The applicant could not be found.'
    );
  }

  const { data: assignments } = await readAll(supabase.from('client_applicant_assignments')
    .select('client_id,id').eq('applicant_id', applicant.id).order('id'));

  return (
    assignments || []
  ).map(
    (assignment) =>
      assignment.client_id
  );
}

async function getAllowedClientIds(
  profile,
  supabase,
  req
) {
  const requestedClientId =
    getQueryValue(
      req.query.clientId
    );

  const requestedApplicantId =
    getQueryValue(
      req.query.applicantId
    );

  if (
    ['owner', 'admin', 'operations', 'chief_applicant'].includes(
      profile.role
    )
  ) {
    if (requestedApplicantId) {
      const clientIds =
        await getApplicantClientIds(
          supabase,
          requestedApplicantId
        );

      if (
        requestedClientId &&
        !clientIds.includes(
          requestedClientId
        )
      ) {
        throw new PortalApiError(
          403,
          'This Client is not assigned to the selected Applicant.'
        );
      }

      return requestedClientId
        ? [requestedClientId]
        : clientIds;
    }

    if (requestedClientId) {
      const {
        data: client,
        error: clientError,
      } = await supabase
        .from('clients')
        .select('id')
        .eq(
          'id',
          requestedClientId
        )
        .single();

      if (
        clientError ||
        !client
      ) {
        throw new PortalApiError(
          404,
          'The Client could not be found.'
        );
      }

      return [client.id];
    }

    return null;
  }

  if (
    profile.role ===
    'user_client'
  ) {
    if (requestedApplicantId) {
      throw new PortalApiError(
        403,
        'You do not have access to Applicant previews.'
      );
    }

    const {
      data: client,
      error: clientError,
    } = await supabase
      .from('clients')
      .select('id')
      .eq(
        'user_id',
        profile.id
      )
      .single();

    if (
      clientError ||
      !client
    ) {
      throw new PortalApiError(
        404,
        'Your Client record could not be found.'
      );
    }

    if (
      requestedClientId &&
      requestedClientId !==
        client.id
    ) {
      throw new PortalApiError(
        403,
        'You do not have access to this Client.'
      );
    }

    return [client.id];
  }

  if (
    profile.role ===
    'applicant'
  ) {
    if (requestedApplicantId) {
      throw new PortalApiError(
        403,
        'You do not have access to Applicant previews.'
      );
    }

    const {
      data: applicant,
      error: applicantError,
    } = await supabase
      .from('applicants')
      .select('id')
      .eq(
        'user_id',
        profile.id
      )
      .single();

    if (
      applicantError ||
      !applicant
    ) {
      throw new PortalApiError(
        404,
        'Your Applicant record could not be found.'
      );
    }

    const clientIds =
      await getApplicantClientIds(
        supabase,
        applicant.id
      );

    if (
      requestedClientId &&
      !clientIds.includes(
        requestedClientId
      )
    ) {
      throw new PortalApiError(
        403,
        'This Client is not assigned to you.'
      );
    }

    return requestedClientId
      ? [requestedClientId]
      : clientIds;
  }

  throw new PortalApiError(
    403,
    'You do not have access to Applications.'
  );
}

async function getClientNames(
  supabase,
  clientIds
) {
  if (
    !clientIds ||
    clientIds.length === 0
  ) {
    return new Map();
  }

  const {
    data: clients,
    error: clientsError,
  } = await supabase
    .from('clients')
    .select('id, user_id')
    .in('id', clientIds);

  if (clientsError) {
    throw new PortalApiError(
      500,
      'Client details could not be loaded.'
    );
  }

  const userIds =
    (clients || []).map(
      (client) =>
        client.user_id
    );

  let profiles = [];

  if (userIds.length > 0) {
    const {
      data: profileRows,
      error: profilesError,
    } = await supabase
      .from('profiles')
      .select('id, full_name')
      .in('id', userIds);

    if (profilesError) {
      throw new PortalApiError(
        500,
        'Client profiles could not be loaded.'
      );
    }

    profiles =
      profileRows || [];
  }

  const namesByUserId =
    new Map(
      profiles.map(
        (profile) => [
          profile.id,
          profile.full_name,
        ]
      )
    );

  return new Map(
    (clients || []).map(
      (client) => [
        client.id,
        namesByUserId.get(
          client.user_id
        ) || 'Client',
      ]
    )
  );
}

async function getApplicationSummary(
  supabase,
  allowedClientIds,
  persistedApplications
) {
  let query = supabase
    .from('clients')
    .select(`
      id,
      applications_completed
    `);

  if (
    Array.isArray(
      allowedClientIds
    )
  ) {
    query = query.in(
      'id',
      allowedClientIds
    );
  }

  const {
    data: clientRows,
    error: clientsError,
  } = await query;

  if (clientsError) {
    console.error(
      'Unable to load Application totals:',
      clientsError
    );

    throw new PortalApiError(
      500,
      'Application totals could not be loaded.'
    );
  }

  const persistedCount =
    Number(
      persistedApplications || 0
    );

  const recordedTotal =
    (clientRows || []).reduce(
      (total, client) =>
        total +
        Number(
          client.applications_completed ||
            0
        ),
      0
    );

  const totalApplications =
    Math.max(
      persistedCount,
      recordedTotal
    );

  return {
    totalApplications,
    persistedApplications:
      persistedCount,
    historicalApplications:
      Math.max(
        0,
        totalApplications -
          persistedCount
      ),
  };
}

async function listApplications(
  req,
  res
) {
  const {
    profile,
    supabase,
  } =
    await requirePortalProfile(
      req
    );

  const allowedClientIds =
    await getAllowedClientIds(
      profile,
      supabase,
      req
    );

  if (
    Array.isArray(
      allowedClientIds
    ) &&
    allowedClientIds.length === 0
  ) {
    return res.status(200).json({
      applications: [],
      summary: {
        totalApplications: 0,
        persistedApplications: 0,
        historicalApplications: 0,
      },
    });
  }

  if (req.query.view === 'tracker') {
    if (profile.role === 'user_client') throw new PortalApiError(403, 'Staff access required.');
    const size = Math.min(100, Math.max(1, parseInt(req.query.size,10) || 8));
    const page = Math.max(1, parseInt(req.query.page,10) || 1);
    const { data, error } = await supabase.rpc('staff_application_page', {
      p_actor:profile.id, p_clients:allowedClientIds, p_applicant:getQueryValue(req.query.applicantId) || null,
      p_search:String(req.query.search || '').trim().slice(0,200), p_offset:(page-1)*size, p_count:size,
    });
    if (error || !data) throw new PortalApiError(500, 'Tracker unavailable.');
    return res.status(200).json({
      summary:{ matching:data.total, totalApplications:data.total, persistedApplications:data.total },
      applications:data.rows.map(row => ({
        ...formatApplication(row,row.client_name), hasProofSnapshot:row.has_proof,
        hasTailoredResume:row.has_resume, jobType:row.job_type || inferJobType(row),
      })),
    });
  }

  if (req.query.view === 'dashboard') {
    if (allowedClientIds?.length !== 1) throw new PortalApiError(400, 'Select one client.');
    const size = Math.min(100, Math.max(1, parseInt(req.query.size, 10) || 10));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const { data, error } = await supabase.rpc('client_history_page', {
      p_client: allowedClientIds[0], p_status: String(req.query.status || 'All'),
      p_search: String(req.query.search || '').trim().slice(0, 200), p_offset: (page - 1) * size, p_count: size,
    });
    if (error || !data) throw new PortalApiError(500, 'Application history unavailable.');
    return res.status(200).json({
      summary: data.summary,
      applications: data.rows.map(row => ({
        id: row.id, number: '#' + row.id.slice(0,8).toUpperCase(), company: row.company, position: row.position,
        status: row.status, location: row.location, jobType: row.job_type || inferJobType(row), appliedAt: row.applied_at,
        hasTailoredResume: row.has_resume, resumeName: row.resume_name, hasProofSnapshot: row.has_proof,
        proofSnapshotName: row.proof_snapshot_name, clientApprovalStatus: row.client_approval_status,
      })),
    });
  }

  let query = supabase
    .from('applications')
    .select(`
      id,
      client_id,
      job_request_id,
      company,
      position,
      location,
      job_type,
      status,
      link_source,
      role,
      applied_at,
      preferences,
      job_url,
      resume_name,
      tailored_resume_pdf_path,
      tailored_resume_docx_path,
      drive_resume_url,
      proof_snapshot_path,
      proof_snapshot_name,
      proof_confirmation_note,
      proof_uploaded_at,
      drive_snapshot_url,
      tracker_sheet_synced_at,
      sync_status,
      sync_message,
      ats_score,
      recruiter_score,
      hiring_manager_score,
      scoring_source,
      cover_letter_name,
      feedback,
      job_details,
      qualities,
      other_details,
      created_at,
      updated_at
    `)
    .order(
      'applied_at',
      {
        ascending: false,
      }
    );

  if (
    Array.isArray(
      allowedClientIds
    )
  ) {
    query = query.in(
      'client_id',
      allowedClientIds
    );
  }

  if (profile.role === 'applicant') query = query.eq('current_applicant_user_id',profile.id);
  if (profile.role === 'chief_applicant') {
    const scope = await getChiefApplicantScope(supabase,profile.id);
    query = query.in('current_applicant_user_id',scope.applicantUserIdList);
  }
  if (req.query.applicantId) {
    const { data: preview } = await supabase.from('applicants').select('user_id')
      .eq('id',req.query.applicantId).single().throwOnError();
    query = query.eq('current_applicant_user_id',preview.user_id);
  }
  if (req.query.detailId) query = query.eq('id',req.query.detailId);
  const { data: applicationRows } = await readAll(query.order('id'));

  const jobRequestIds = [
    ...new Set(
      (
        applicationRows ||
        []
      )
        .map(
          (application) =>
            application.job_request_id
        )
        .filter(Boolean)
    ),
  ];

  let jobRequestsById =
    new Map();

  for (let offset=0;offset<jobRequestIds.length;offset+=100) {
    const { data } = await supabase.from('client_job_requests')
      .select('id, client_id, request_source').in('id',jobRequestIds.slice(offset,offset+100)).throwOnError();
    for (const job of data) jobRequestsById.set(job.id,job);
  }

  const clientIds = [
    ...new Set(
      (
        applicationRows ||
        []
      ).map(
        (application) =>
          application.client_id
      )
    ),
  ];

  const clientNames =
    await getClientNames(
      supabase,
      clientIds
    );

  const applications =
    (
      applicationRows ||
      []
    ).map(
      (application) =>
        formatApplication(
          application,
          clientNames.get(
            application.client_id
          ),
          jobRequestsById.get(
            application.job_request_id
          ) || null
        )
    );

  const summary =
    await getApplicationSummary(
      supabase,
      allowedClientIds,
      applications.length
    );

  return res.status(200).json({
    applications,
    summary,
  });
}

async function createApplication(
  req,
  res
) {
  const {
    profile,
    supabase,
  } =
    await requirePortalProfile(
      req
    );

  if (
    profile.role !==
    'applicant'
  ) {
    throw new PortalApiError(
      403,
      'Only Applicants can record Applications from the Applicant workspace.'
    );
  }

  const clientId =
    String(
      req.body?.clientId ||
      ''
    ).trim();

  const company =
    String(
      req.body?.company ||
      ''
    ).trim();

  const position =
    String(
      req.body?.position ||
      ''
    ).trim();

  if (!clientId) {
    throw new PortalApiError(
      400,
      'Select a Client.'
    );
  }

  const serviceState =
    await getClientServiceState({
      supabase,
      clientId,
    });

  if (!serviceState.canOperate) {
    throw new PortalApiError(
      409,
      'This Client’s application service is paused or expired. New Applications cannot be recorded until service is active.'
    );
  }

  if (!company) {
    throw new PortalApiError(
      400,
      'Enter the company name.'
    );
  }

  if (!position) {
    throw new PortalApiError(
      400,
      'Enter the position.'
    );
  }

  const {
    data: applicant,
    error: applicantError,
  } = await supabase
    .from('applicants')
    .select('id')
    .eq(
      'user_id',
      profile.id
    )
    .single();

  if (
    applicantError ||
    !applicant
  ) {
    throw new PortalApiError(
      404,
      'Your Applicant record could not be found.'
    );
  }

  const status =
    APPLICATION_STATUSES.has(
      req.body?.status
    )
      ? req.body.status
      : 'Submitted';

  const jobRequestId =
    String(
      req.body?.jobRequestId ||
      ''
    ).trim();

  // Direct creation is restricted to authenticated Applicants.
  // Client requests use the conversion RPC, which preserves Client source.
  const linkSource = 'Applicant';

  const directJobUrl =
    jobRequestId
      ? ''
      : String(
          req.body?.jobUrl ||
          ''
        ).trim();

  if (
    !jobRequestId &&
    directJobUrl
  ) {
    if (directJobUrl.length > 2000) {
      throw new PortalApiError(
        400,
        'The job link is too long.'
      );
    }

    let parsedJobUrl;

    try {
      parsedJobUrl =
        new URL(
          directJobUrl
        );
    } catch {
      throw new PortalApiError(
        400,
        'Enter a valid job posting URL.'
      );
    }

    if (
      ![
        'http:',
        'https:',
      ].includes(
        parsedJobUrl.protocol
      )
    ) {
      throw new PortalApiError(
        400,
        'Enter a valid HTTP or HTTPS job posting URL.'
      );
    }

    let duplicateCheck;

    try {
      duplicateCheck =
        await findDuplicateJobLink({
          supabase,
          clientId,
          jobLink:
            directJobUrl,
        });
    } catch (error) {
      console.error(
        'Unable to check Applicant-sourced job duplication:',
        error
      );

      throw new PortalApiError(
        500,
        'The job link could not be checked for duplicates.'
      );
    }

    if (
      duplicateCheck.type ===
        'application' ||
      (
        duplicateCheck.type ===
          'job_request' &&
        duplicateCheck.status ===
          'converted'
      )
    ) {
      throw new PortalApiError(
        409,
        'This job has already been recorded as an Application for this Client.'
      );
    }

    if (
      duplicateCheck.type ===
        'job_request'
    ) {
      throw new PortalApiError(
        409,
        'This opportunity already exists in Job Links for this Client. Start the Application from Job Links so its original source is preserved.'
      );
    }
  }

  const preferences =
    getStringArrayInput(
      req.body?.preferences,
      'Preferences'
    );

  const jobDetails =
    getStringArrayInput(
      req.body?.jobDetails,
      'Job details'
    );

  const qualities =
    getStringArrayInput(
      req.body?.qualities,
      'Qualities'
    );

  const otherDetails =
    getStringArrayInput(
      req.body?.otherDetails,
      'Other details'
    );

  const tailoredResumeText =
    String(
      req.body?.tailoredResumeText ||
      ''
    )
      .trim();
  if (tailoredResumeText.length > 120000) {
    throw new PortalApiError(400, 'The tailored resume exceeds the 120,000 character limit.');
  }

  const draftId =
    String(
      req.body?.draftId || ''
    ).trim();

  const commonRpcParams = {
    p_applicant_id:
      applicant.id,
    p_client_id:
      clientId,
    p_created_by:
      profile.id,
    p_company:
      company,
    p_position:
      position,
    p_location:
      String(
        req.body?.location ||
        ''
      ).trim(),
    p_status:
      status,
    p_role:
      String(
        req.body?.role ||
        position
      ).trim(),
    p_preferences:
      preferences,
    p_resume_name:
      String(
        req.body?.resumeName ||
        ''
      ).trim() ||
      null,
    p_cover_letter_name:
      String(
        req.body?.coverLetterName ||
        ''
      ).trim() ||
      null,
    p_job_details:
      jobDetails,
    p_qualities:
      qualities,
    p_other_details:
      otherDetails,
    p_tailored_resume_text:
      tailoredResumeText ||
      null,
  };

  const requestedJobType = normalizeJobTypeLabel(req.body?.jobType || '');
  const resolvedJobType =
    requestedJobType ||
    inferJobType({
      location: String(req.body?.location || '').trim(),
      job_details: jobDetails,
      preferences,
    });

  const proof = decodeProof(req.body?.proofSnapshotBase64, req.body?.proofSnapshotMime, PortalApiError);

  // Enforce confirmation snapshot BEFORE marking an application as Submitted + smart multi-case duplicate check
  if (!proof?.buffer) {
    throw new PortalApiError(
      400,
      'A submission confirmation snapshot is required before marking this application as Submitted. Upload or paste (Cmd+V) the confirmation screenshot first.'
    );
  }

  const snapshotCheck = await verifySnapshotBeforeSubmission({
    supabase,
    proofBuffer: proof.buffer,
    fileName: String(req.body?.proofFileName || req.body?.proofSnapshotName || '').trim(),
    clientId,
    actorUserId: profile.id,
    company: String(req.body?.company || '').trim(),
    position: String(req.body?.position || '').trim(),
    jobUrl: String(req.body?.jobUrl || '').trim(),
  });
  if (!snapshotCheck.allowed) {
    throw new PortalApiError(409, snapshotCheck.error);
  }

  const jobType = resolvedJobType && resolvedJobType !== '—' ? resolvedJobType : null;

  commonRpcParams.p_proof_hash = snapshotCheck.proofHash;
  commonRpcParams.p_reviewed_at = req.body?.reviewedAt || null;
  commonRpcParams.p_reviewed_url = String(req.body?.jobUrl || '').trim();

  const rpcParams =
    jobRequestId
      ? {
          p_job_request_id:
            jobRequestId,
          ...commonRpcParams,
        }
      : {
          ...commonRpcParams,
          p_link_source:
            linkSource,
          p_job_url:
            directJobUrl ||
            null,
        };

  const {
    data: applicationRows,
    error: insertError,
  } = await supabase.rpc(
    'record_submission', { p_input: rpcParams, p_draft: draftId || null, p_type: jobType }
  );
  if (insertError?.code === '22023') throw new PortalApiError(409, insertError.message);

  const application =
    Array.isArray(
      applicationRows
    )
      ? applicationRows[0]
      : applicationRows;

  if (
    insertError ||
    !application
  ) {
    const normalizedMessage =
      String(
        insertError?.message ||
        ''
      ).toLowerCase();

    if (
      normalizedMessage.includes(
        'client job request not found'
      )
    ) {
      throw new PortalApiError(
        404,
        'The Client job request could not be found.'
      );
    }

    if (
      normalizedMessage.includes(
        'does not belong to this client'
      )
    ) {
      throw new PortalApiError(
        403,
        'This job request does not belong to the selected Client.'
      );
    }

    if (
      normalizedMessage.includes(
        'already been completed'
      )
    ) {
      throw new PortalApiError(
        409,
        'This job request has already been completed.'
      );
    }

    if (
      normalizedMessage.includes(
        'not assigned to you'
      )
    ) {
      throw new PortalApiError(
        403,
        'This Client is not assigned to you.'
      );
    }

    if (
      normalizedMessage.includes(
        'paused or completed'
      )
    ) {
      throw new PortalApiError(
        409,
        'Applications cannot be recorded for a paused or completed Client.'
      );
    }

    if (
      normalizedMessage.includes(
        'application limit'
      )
    ) {
      throw new PortalApiError(
        409,
        'This Client has reached the application limit.'
      );
    }

    if (
      normalizedMessage.includes(
        'applicant account is not active'
      ) ||
      normalizedMessage.includes(
        'applicant identity mismatch'
      )
    ) {
      throw new PortalApiError(
        403,
        'Your Applicant account cannot record Applications.'
      );
    }

    if (
      normalizedMessage.includes(
        'applicant not found'
      )
    ) {
      throw new PortalApiError(
        404,
        'Your Applicant record could not be found.'
      );
    }

    if (
      normalizedMessage.includes(
        'client not found'
      )
    ) {
      throw new PortalApiError(
        404,
        'The Client could not be found.'
      );
    }

    console.error(
      'Unable to create Application:',
      insertError
    );

    throw new PortalApiError(
      500,
      'The Application could not be recorded.'
    );
  }

  const responseApplication = {
    ...application,
    job_type: resolvedJobType && resolvedJobType !== '—' ? resolvedJobType : null,
    job_request_id:
      jobRequestId ||
      null,
    tailored_resume_text:
      tailoredResumeText ||
      null,
  };

  const [{ data: clientProfile }, { data: clientArtifacts }] = await Promise.all([
    supabase
      .from('profiles')
      .select('full_name')
      .eq('id', application.client_user_id)
      .single(),
    supabase
      .from('clients')
      .select('id, user_id, main_folder_url, resume_folder_url, tracking_sheet_url, allow_static_resume')
      .eq('id', application.client_id)
      .maybeSingle(),
  ]);

  let finalApplication = { ...responseApplication, sync_status: 'sync_error',
    sync_message: 'Archive unavailable. Retry from Tracker.' };
  let steps = { archive: 'failed' };
  try {
    if (!clientArtifacts) throw new Error('Client archive configuration unavailable.');
    const syncRes = await syncApplicationArtifacts({
      supabase,
      application: responseApplication,
      client: clientArtifacts,
      clientName: clientProfile?.full_name || 'Client',
      actorUserId: profile.id,
      tailoredResumeText: tailoredResumeText || '',
      proofSnapshotBuffer: proof?.buffer,
      proofSnapshotName: String(req.body?.proofSnapshotName || '').trim(),
      proofSnapshotMime: proof?.mime,
      proofConfirmationNote: [
        String(req.body?.proofConfirmationNote || '').trim(),
        snapshotCheck?.auditNote || '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    steps = syncRes.steps;
    if (syncRes?.application) {
      finalApplication = { ...responseApplication, ...syncRes.application };
    }
  } catch (syncErr) {
    console.error('Post-submit archive/sync warning:', syncErr?.message || syncErr);
  }

  return res.status(201).json({
    message: 'Application recorded. ' + finalApplication.sync_message,
    steps,
    application:
      formatApplication(
        finalApplication,
        clientProfile?.full_name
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
      'POST',
    ].includes(req.method)
  ) {
    res.setHeader(
      'Allow',
      'GET, POST'
    );

    return res.status(405).json({
      error:
        'Method not allowed.',
    });
  }

  try {
    if (
      req.method === 'POST'
    ) {
      return await createApplication(
        req,
        res
      );
    }

    return await listApplications(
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
        'Applications API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? 'Unable to manage Applications right now.'
            : error.message,
      });
  }
}
