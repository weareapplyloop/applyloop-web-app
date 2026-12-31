import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireLinker } from '../../../lib/auth/requireLinker';
import { getClientServiceState } from '../../../lib/subscriptions/clientServiceState';
import {
  findDuplicateJobLink,
  validateJobLink,
} from '../../../lib/jobs/jobLinkDeduplication';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateId(value, label) {
  const normalized =
    typeof value === 'string'
      ? value.trim()
      : '';

  if (!UUID_PATTERN.test(normalized)) {
    throw new ApiError(
      400,
      `A valid ${label} is required.`
    );
  }

  return normalized;
}

function validateJobUrl(value) {
  try {
    return validateJobLink(
      value
    );
  } catch (error) {
    throw new ApiError(
      400,
      error?.message ||
        'Please enter a valid job link.'
    );
  }
}

function validateComment(value) {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new ApiError(
      400,
      'Comment must be text.'
    );
  }

  const normalized = value.trim();

  if (normalized.length > 2000) {
    throw new ApiError(
      400,
      'Comment is too long.'
    );
  }

  return normalized || null;
}

function validateDetail(
  value,
  label,
  {
    required = false,
    maxLength = 200,
  } = {}
) {
  if (
    value === undefined ||
    value === null
  ) {
    if (required) {
      throw new ApiError(
        400,
        `${label} is required.`
      );
    }

    return null;
  }

  if (typeof value !== 'string') {
    throw new ApiError(
      400,
      `${label} must be text.`
    );
  }

  const normalized = value.trim();

  if (required && !normalized) {
    throw new ApiError(
      400,
      `${label} is required.`
    );
  }

  if (normalized.length > maxLength) {
    throw new ApiError(
      400,
      `${label} is too long.`
    );
  }

  return normalized || null;
}

function formatRequest(request) {
  return {
    id: request.id,
    clientId: request.client_id,
    applicantId:
      request.target_applicant_id,
    allocationId:
      request.linker_work_allocation_id ||
      null,
    jobLink: request.job_url,
    comment: request.comment,
    company:
      request.job_company || '',
    position:
      request.job_position || '',
    location:
      request.job_location || '',
    jobType:
      request.job_type || '',
    salaryRange:
      request.salary_range || '',
    linkProvider:
      request.link_provider || '',
    status: request.status,
    source: 'Linker',
    convertedApplicationId:
      request.converted_application_id ||
      null,
    reviewedAt:
      request.reviewed_at || null,
    createdAt: request.created_at,
    updatedAt:
      request.updated_at ||
      request.created_at,
  };
}

async function listRequests(
  profile,
  supabase,
  res
) {
  const {
    data: requestRows,
    error: requestsError,
  } = await supabase
    .from('client_job_requests')
    .select(
      [
        'id',
        'client_id',
        'target_applicant_id',
        'linker_work_allocation_id',
        'job_url',
        'comment',
        'job_company',
        'job_position',
        'job_location',
        'job_type',
        'salary_range',
        'link_provider',
        'status',
        'converted_application_id',
        'reviewed_at',
        'created_at',
        'updated_at',
      ].join(', ')
    )
    .eq('submitted_by', profile.id)
    .eq('request_source', 'linker')
    .order('created_at', {
      ascending: false,
    })
    .limit(50);

  if (requestsError) {
    console.error(
      'Unable to load Linker job requests:',
      requestsError
    );

    throw new ApiError(
      500,
      'Your recorded job links could not be loaded.'
    );
  }

  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  return res.status(200).json({
    requests:
      (requestRows || []).map(
        formatRequest
      ),
  });
}

async function createRequest(
  req,
  profile,
  supabase,
  res
) {
  const applicantId = validateId(
    req.body?.applicantId,
    'Applicant'
  );

  const allocationId = validateId(
    req.body?.allocationId,
    'Work Allocation'
  );

  const clientId = validateId(
    req.body?.clientId,
    'Client'
  );

  const serviceState =
    await getClientServiceState({
      supabase,
      clientId,
    });

  if (!serviceState.canOperate) {
    throw new ApiError(
      409,
      'This Client’s application service is paused or expired. New job links cannot be sent until service is active.'
    );
  }

  const jobUrl = validateJobUrl(
    req.body?.jobLink
  );

  const comment = validateComment(
    req.body?.comment
  );

  const company = validateDetail(
    req.body?.company,
    'Company name',
    {
      required: true,
    }
  );

  const position = validateDetail(
    req.body?.position,
    'Job position',
    {
      required: true,
    }
  );

  const location = validateDetail(
    req.body?.location,
    'Location',
    {
      required: true,
    }
  );

  const jobType = validateDetail(
    req.body?.jobType,
    'Job type',
    {
      required: true,
      maxLength: 100,
    }
  );

  const salaryRange = validateDetail(
    req.body?.salaryRange,
    'Salary range'
  );

  const linkProvider = validateDetail(
    req.body?.linkProvider,
    'Link provider',
    {
      maxLength: 100,
    }
  );

  const duplicateCheck =
    await findDuplicateJobLink({
      supabase,
      clientId,
      jobLink: jobUrl,
    });

  if (duplicateCheck.type) {
    throw new ApiError(
      409,
      duplicateCheck.type === 'application'
        ? 'This job link has already been recorded as an application for the selected Client.'
        : `This job link already exists for the selected Client with status “${String(
            duplicateCheck.status || 'active'
          ).replace(/_/g, ' ')}”.`
    );
  }

  const {
    data: requestRows,
    error: requestError,
  } = await supabase.rpc(
    'create_linker_allocation_job_request_with_details',
    {
      p_linker_user_id:
        profile.id,
      p_allocation_id:
        allocationId,
      p_applicant_id:
        applicantId,
      p_client_id:
        clientId,
      p_job_url:
        jobUrl,
      p_comment:
        comment,
      p_job_company:
        company,
      p_job_position:
        position,
      p_job_location:
        location,
      p_job_type:
        jobType,
      p_salary_range:
        salaryRange,
      p_link_provider:
        linkProvider,
    }
  );

  const request =
    Array.isArray(requestRows)
      ? requestRows[0]
      : requestRows;

  if (
    requestError ||
    !request
  ) {
    const message =
      String(
        requestError?.message || ''
      ).toLowerCase();

    if (
      message.includes(
        'duplicate job link'
      )
    ) {
      throw new ApiError(
        409,
        'This job link already exists for the selected Client.'
      );
    }

    if (
      message.includes(
        'linker account is not active'
      )
    ) {
      throw new ApiError(
        403,
        'Your Linker account cannot record job links.'
      );
    }

    if (
      message.includes(
        'work allocation is not assigned to you'
      ) ||
      message.includes(
        'work allocation is not active'
      )
    ) {
      throw new ApiError(
        403,
        'This Work Allocation is no longer available.'
      );
    }

    if (
      message.includes(
        'applicant is not part of this work allocation'
      )
    ) {
      throw new ApiError(
        403,
        'This Applicant is not eligible for the selected Work Allocation.'
      );
    }

    if (
      message.includes(
        'applicant account is not active'
      ) ||
      message.includes(
        'applicant is not available'
      )
    ) {
      throw new ApiError(
        409,
        'The selected Applicant is unavailable.'
      );
    }

    if (
      message.includes(
        'no longer assigned to this client'
      ) ||
      message.includes(
        'client is not assigned'
      )
    ) {
      throw new ApiError(
        403,
        'The selected Applicant is no longer assigned to this Client.'
      );
    }

    if (
      message.includes(
        'client is not active'
      )
    ) {
      throw new ApiError(
        409,
        'The selected Client is unavailable.'
      );
    }

    if (
      message.includes(
        'applicant not found'
      ) ||
      message.includes(
        'client not found'
      )
    ) {
      throw new ApiError(
        404,
        'The selected assignment could not be found.'
      );
    }

    console.error(
      'Unable to create Linker job request:',
      requestError
    );

    throw new ApiError(
      500,
      'The job link could not be recorded.'
    );
  }

  const {
    error: normalizationError,
  } = await supabase
    .from('client_job_requests')
    .update({
      normalized_job_url:
        duplicateCheck.normalizedJobLink,
    })
    .eq('id', request.id)
    .eq('submitted_by', profile.id);

  if (normalizationError) {
    console.error(
      'Unable to save normalized Linker job URL:',
      normalizationError
    );
  }

  return res.status(201).json({
    message:
      'Job link sent to the Applicant successfully.',
    request: formatRequest({
      ...request,
      converted_application_id:
        null,
      reviewed_at:
        null,
      updated_at:
        request.created_at,
    }),
  });
}

async function withdrawRequest(req, profile, supabase, res) {
  const jobRequestId = String(req.body?.id || req.body?.jobRequestId || '').trim();
  if (!jobRequestId) {
    throw new ApiError(400, 'Job link ID is required.');
  }

  const { data: existing, error: lookupError } = await supabase
    .from('client_job_requests')
    .select('id, status, submitted_by')
    .eq('id', jobRequestId)
    .eq('submitted_by', profile.id)
    .maybeSingle();

  if (lookupError || !existing) {
    throw new ApiError(404, 'Job link not found.');
  }

  if (existing.status !== 'new') {
    throw new ApiError(409, 'Only pending job links that have not been started can be withdrawn.');
  }

  const { data: updated, error: updateError } = await supabase
    .from('client_job_requests')
    .update({ status: 'withdrawn', updated_at: new Date().toISOString() })
    .eq('id', existing.id)
    .select('id, status')
    .single();

  if (updateError || !updated) {
    throw new ApiError(500, 'Unable to withdraw job link.');
  }

  return res.status(200).json({ message: 'Job link withdrawn.', jobRequest: updated });
}

export default async function handler(
  req,
  res
) {
  if (
    !['GET', 'POST', 'PATCH'].includes(
      req.method
    )
  ) {
    res.setHeader(
      'Allow',
      'GET, POST, PATCH'
    );

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    const {
      profile,
      supabase,
    } = await requireLinker(req);

    if (req.method === 'GET') {
      return await listRequests(
        profile,
        supabase,
        res
      );
    }

    if (req.method === 'PATCH') {
      return await withdrawRequest(
        req,
        profile,
        supabase,
        res
      );
    }

    return await createRequest(
      req,
      profile,
      supabase,
      res
    );
  } catch (error) {
    const statusCode =
      error instanceof ApiError
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Linker job request API error:',
        error
      );
    }

    return res
      .status(statusCode)
      .json({
        error:
          statusCode >= 500
            ? req.method === 'GET'
              ? 'Unable to load your recorded job links right now.'
              : 'Unable to record the job link right now.'
            : error.message,
      });
  }
}
