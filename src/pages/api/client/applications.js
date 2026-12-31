import { ApiError } from '../../../lib/auth/requireAdmin';
import { requireClient } from '../../../lib/auth/requireClient';
import { inferJobType } from '../../../lib/applications/inferJobType';
import { formatCompanyPdfFileName } from '../../../lib/resumes/buildApplyLoopPdf';

function createReference(id) {
  return `#${String(id || '')
    .replace(/-/g, '')
    .slice(0, 8)
    .toUpperCase()}`;
}

function normalizeApplication(application, signedUrls = {}) {
  const hasTailoredResume = Boolean(
    String(application.tailored_resume_text || '').trim() ||
      application.tailored_resume_pdf_path ||
      application.tailored_resume_docx_path ||
      application.drive_resume_url ||
      application.resume_path
  );
  const resolvedResumeName = hasTailoredResume
    ? formatCompanyPdfFileName(application.company)
    : application.resume_name || null;

  const resumeFileUrl =
    signedUrls.tailoredResumePdfUrl ||
    application.drive_resume_url ||
    signedUrls.legacyResumeUrl ||
    '';

  const snapshotUrl =
    application.drive_snapshot_url ||
    signedUrls.proofSnapshotUrl ||
    '';

  return {
    id: application.id,
    number: createReference(application.id),
    company: application.company,
    position: application.position,
    location: application.location || '',
    jobType: inferJobType(application),
    status: application.status,
    linkSource: application.link_source,
    role: application.role,
    appliedAt: application.applied_at,
    preferences: application.preferences || [],
    jobUrl: application.job_url,
    resumeName: resolvedResumeName,
    hasTailoredResume,
    tailoredResumeText: application.tailored_resume_text || '',
    resumeFileUrl,
    driveResumeUrl: application.drive_resume_url || '',
    hasProofSnapshot: Boolean(
      application.proof_snapshot_path || application.drive_snapshot_url
    ),
    proofSnapshotName: application.proof_snapshot_name || '',
    proofUploadedAt: application.proof_uploaded_at || null,
    snapshotUrl,
    coverLetterName: application.cover_letter_name,
    feedback: application.feedback,
    jobDetails: application.job_details || [],
    qualities: application.qualities || [],
    otherDetails: application.other_details || [],
    clientApprovalStatus:
      application.client_approval_status,
    clientApprovedAt:
      application.client_approved_at,
    resumePath: application.resume_path,
    coverLetterPath:
      application.cover_letter_path,
    createdAt: application.created_at,
    updatedAt: application.updated_at,
  };
}

function createStats(applications) {
  return applications.reduce(
    (stats, application) => {
      stats.total += 1;

      if (application.status === 'Submitted') {
        stats.submitted += 1;
      }

      if (application.status === 'Waiting') {
        stats.waiting += 1;
      }

      if (
        application.status ===
        'Interview Scheduled'
      ) {
        stats.interviewScheduled += 1;
      }

      if (
        application.status ===
        'Offer Received'
      ) {
        stats.offerReceived += 1;
      }

      if (application.status === 'Rejected') {
        stats.rejected += 1;
      }

      return stats;
    },
    {
      total: 0,
      submitted: 0,
      waiting: 0,
      interviewScheduled: 0,
      offerReceived: 0,
      rejected: 0,
    }
  );
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');

    return res.status(405).json({
      error: 'Method not allowed.',
    });
  }

  try {
    const {
      profile,
      supabase,
    } = await requireClient(req);

    const {
      data: client,
      error: clientError,
    } = await supabase
      .from('clients')
      .select('id, resume_folder_url')
      .eq('user_id', profile.id)
      .single();

    if (clientError || !client) {
      throw new ApiError(
        404,
        'Your client record could not be found.'
      );
    }

    const page = Math.max(1, Number(req.query?.page || 1));
    const pageSize = Math.min(250, Math.max(10, Number(req.query?.pageSize || 100)));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const {
      data,
      count: totalCount,
      error,
    } = await supabase
      .from('applications')
      .select(
        `
        id,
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
        drive_resume_url,
        proof_snapshot_path,
        proof_snapshot_name,
        drive_snapshot_url,
        proof_uploaded_at,
        cover_letter_name,
        feedback,
        client_approval_status,
        client_approved_at,
        resume_path,
        cover_letter_path,
        ats_score,
        recruiter_score,
        hiring_manager_score,
        created_at,
        updated_at
      `,
        { count: 'exact' }
      )
      .eq('client_id', client.id)
      .order('applied_at', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new ApiError(
        500,
        'Your applications could not be loaded.'
      );
    }

    const rows = data || [];

    // Single batch createSignedUrls call instead of N+1 per-row Storage API calls!
    const pathsToSign = [];
    rows.forEach((row) => {
      if (row.tailored_resume_pdf_path) pathsToSign.push(row.tailored_resume_pdf_path);
      else if (!row.drive_resume_url && row.resume_path && String(row.resume_path).toLowerCase().endsWith('.pdf')) {
        pathsToSign.push(row.resume_path);
      }
      if (!row.drive_snapshot_url && row.proof_snapshot_path) {
        pathsToSign.push(row.proof_snapshot_path);
      }
    });

    const signedByPath = new Map();
    if (pathsToSign.length > 0) {
      try {
        const uniquePaths = [...new Set(pathsToSign)];
        const { data: signedBatch } = await supabase.storage
          .from('client-resumes')
          .createSignedUrls(uniquePaths, 3600);
        (signedBatch || []).forEach((item) => {
          if (item?.path && item?.signedUrl) {
            signedByPath.set(item.path, item.signedUrl);
          }
        });
      } catch {
        // Best-effort batch signed URLs
      }
    }

    const applications = rows.map((row) =>
      normalizeApplication(row, {
        tailoredResumePdfUrl: row.tailored_resume_pdf_path
          ? signedByPath.get(row.tailored_resume_pdf_path) || ''
          : '',
        legacyResumeUrl:
          !row.tailored_resume_pdf_path && row.resume_path
            ? signedByPath.get(row.resume_path) || ''
            : '',
        proofSnapshotUrl:
          !row.drive_snapshot_url && row.proof_snapshot_path
            ? signedByPath.get(row.proof_snapshot_path) || ''
            : '',
      })
    );

    const safeTotal = Number(totalCount ?? applications.length);

    return res.status(200).json({
      applications,
      stats: createStats(applications),
      pagination: {
        page,
        pageSize,
        totalCount: safeTotal,
        totalPages: Math.max(1, Math.ceil(safeTotal / pageSize)),
      },
    });
  } catch (error) {
    const statusCode =
      error instanceof ApiError
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      console.error(
        'Client applications API error:',
        error
      );
    }

    return res.status(statusCode).json({
      error:
        statusCode >= 500
          ? 'Unable to load your applications right now.'
          : error.message,
    });
  }
}
