import { parseResumeTextToTemplate } from '../resumes/applyloopResumeTemplate.js';
import {
  evaluateTemplateCompliance,
  scoreTailoredResume,
} from '../ai/scoreTailoredResume.js';
import { hashNormalizedResume } from '../operations/analyzeOperationsIntegrity.js';

function normalizeUrl(raw = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  return s.replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/**
 * Checks whether a Client profile explicitly allows reusing an unchanged/static resume
 * across applications (explicit flag or profile preference note).
 */
export function clientAllowsStaticResume(client = {}) {
  if (!client) return false;
  if (client.allow_static_resume === true || client.allowStaticResume === true) {
    return true;
  }
  const combinedNotes = [
    client.additional_preferences,
    client.additionalPreferences,
    client.resume_instructions,
    client.notes,
  ]
    .filter(Boolean)
    .join(' ');
  return /\b(use\s+(the\s+)?same\s+resume|do\s+not\s+tailor|no\s+tailoring|static\s+resume|keep\s+resume\s+unchanged|reuse\s+resume)\b/i.test(
    combinedNotes
  );
}

/**
 * Deep per-application deterministic quality, format, duplicate-resume, snapshot,
 * timing, and general-error audit engine.
 */
export function auditApplicationQuality({
  application = {},
  client = {},
  allApplications = [],
  linkedJobRequest = null,
}) {
  const flags = [];
  let score = 100;

  const addFlag = (category, severity, message, penalty = 10) => {
    flags.push({ category, severity, message });
    score -= penalty;
  };

  const clientName = String(client?.fullName || client?.full_name || '').trim();
  const resumeText = String(application.tailored_resume_text || '').trim();
  const jdText = Array.isArray(application.job_details)
    ? application.job_details.join('\n').trim()
    : String(application.job_details || '').trim();

  // ── 1. RESUME FORMAT & TEMPLATE COMPLIANCE ──
  let formatOk = true;
  if (!resumeText && !application.resume_name && !application.tailored_resume_pdf_path) {
    formatOk = false;
    addFlag('format', 'critical', 'No tailored resume attached to this application.', 30);
  } else if (resumeText) {
    if (resumeText.length < 400) {
      formatOk = false;
      addFlag(
        'format',
        'critical',
        `Tailored resume is abnormally short (${resumeText.length} chars) — likely truncated or incomplete.`,
        25
      );
    } else {
      const parsed = parseResumeTextToTemplate(resumeText, { fullName: clientName });
      const compliance = evaluateTemplateCompliance(resumeText);
      const failedChecks = (compliance.checks || [])
        .filter((c) => !c.passed)
        .map((c) => c.label);
      if (compliance.score < 70 || failedChecks.length > 0) {
        formatOk = false;
        const issueSummary =
          failedChecks.slice(0, 3).join('; ') || 'Missing core ApplyLoop template sections';
        addFlag(
          'format',
          compliance.score < 50 ? 'critical' : 'warning',
          `Resume format issue (${compliance.score}% template score): ${issueSummary}.`,
          compliance.score < 50 ? 20 : 12
        );
      }
      if (/^(client|candidate|candidate name)$/i.test(String(parsed.fullName || '').trim())) {
        formatOk = false;
        addFlag('format', 'critical', 'Resume header is missing the real Candidate Name.', 15);
      }
    }
  }

  // ── 2. DUPLICATE RESUME CHECK (RESPECTING CLIENT PROFILE SETTING) ──
  let duplicateResumeOk = true;
  let staticResumeAllowed = clientAllowsStaticResume(client);
  const myResumeHash =
    application.resume_content_hash || hashNormalizedResume(resumeText);

  if (myResumeHash) {
    const matchingOtherApps = (allApplications || []).filter((other) => {
      if (!other || other.id === application.id) return false;
      if (other.client_id !== application.client_id) return false;
      const otherHash =
        other.resume_content_hash || hashNormalizedResume(other.tailored_resume_text);
      return otherHash && otherHash === myResumeHash;
    });

    if (matchingOtherApps.length > 0) {
      if (!staticResumeAllowed) {
        duplicateResumeOk = false;
        const otherCompanies = [
          ...new Set(matchingOtherApps.map((o) => o.company).filter(Boolean)),
        ].slice(0, 3);
        addFlag(
          'duplicate_resume',
          'critical',
          `Exact same resume reused across ${matchingOtherApps.length + 1} applications (${otherCompanies.join(', ')}) — Client profile requires per-job tailoring.`,
          28
        );
      }
    }
  }

  // ── 3. SNAPSHOT EVIDENCE AUDIT ──
  let snapshotOk = true;
  const hasSnapshot = Boolean(application.proof_snapshot_path || application.drive_snapshot_url);
  if (!hasSnapshot) {
    snapshotOk = false;
    addFlag(
      'snapshot',
      'critical',
      'Missing submission confirmation snapshot — no visual evidence that the application was submitted.',
      20
    );
  } else {
    // Check duplicate snapshot hash or reused non-generic filename across other apps
    const dupSnapByHash = application.proof_snapshot_hash
      ? (allApplications || []).filter(
          (other) =>
            other &&
            other.id !== application.id &&
            other.proof_snapshot_hash &&
            other.proof_snapshot_hash === application.proof_snapshot_hash
        )
      : [];

    if (dupSnapByHash.length > 0) {
      snapshotOk = false;
      const companies = [...new Set(dupSnapByHash.map((o) => o.company).filter(Boolean))].slice(0, 3);
      addFlag(
        'snapshot',
        'critical',
        `Duplicate confirmation snapshot image reused from another application (${companies.join(', ')}).`,
        35
      );
    } else if (application.proof_snapshot_name) {
      const cleanName = String(application.proof_snapshot_name).trim().toLowerCase();
      if (cleanName && !/^screenshot|^image|^paste|^proof_/.test(cleanName)) {
        const dupSnapByName = (allApplications || []).filter(
          (other) =>
            other &&
            other.id !== application.id &&
            other.client_id === application.client_id &&
            other.company !== application.company &&
            String(other.proof_snapshot_name || '').trim().toLowerCase() === cleanName
        );
        if (dupSnapByName.length > 0) {
          snapshotOk = false;
          addFlag(
            'snapshot',
            'warning',
            `Same snapshot filename ("${application.proof_snapshot_name}") reused across multiple companies.`,
            15
          );
        }
      }
    }
  }

  // ── 4. APPLICATION TIMING AUDIT ──
  let timingOk = true;
  const appliedMs = new Date(application.applied_at || application.created_at || 0).getTime();

  // 4a. Rapid-fire burst check (3+ apps by same applicant within 5 minutes)
  if (application.created_by && !Number.isNaN(appliedMs) && appliedMs > 0) {
    const nearbyApps = (allApplications || []).filter((other) => {
      if (!other || other.created_by !== application.created_by) return false;
      const otherMs = new Date(other.applied_at || other.created_at || 0).getTime();
      if (Number.isNaN(otherMs)) return false;
      return Math.abs(otherMs - appliedMs) <= 5 * 60 * 1000;
    });
    if (nearbyApps.length >= 3) {
      timingOk = false;
      addFlag(
        'timing',
        'critical',
        `Rapid-fire submission burst: ${nearbyApps.length} applications logged by the same applicant within 5 minutes.`,
        25
      );
    }
  }

  // 4b. Slow turnaround from job link creation to submission
  if (linkedJobRequest?.created_at && !Number.isNaN(appliedMs) && appliedMs > 0) {
    const reqMs = new Date(linkedJobRequest.created_at).getTime();
    if (!Number.isNaN(reqMs) && appliedMs > reqMs) {
      const turnaroundHrs = Math.round((appliedMs - reqMs) / (1000 * 60 * 60));
      if (turnaroundHrs >= 48) {
        timingOk = false;
        addFlag(
          'timing',
          'warning',
          `Slow application turnaround: took ${turnaroundHrs}h from Job Link arrival to submission (>48h SLA).`,
          12
        );
      } else if (turnaroundHrs >= 24) {
        timingOk = false;
        addFlag(
          'timing',
          'warning',
          `Delayed turnaround: took ${turnaroundHrs}h from Job Link arrival to submission (>24h).`,
          6
        );
      }
    }
  }

  // ── 5. GENERAL ERRORS, DUPLICATE URL, JD & KEYWORD MATCH ──
  let generalOk = true;
  const rawUrl = String(application.job_url || '').trim();
  if (!rawUrl || !/^https?:\/\/.+\..+/i.test(rawUrl)) {
    generalOk = false;
    addFlag('general', 'critical', 'Missing or invalid job posting URL.', 18);
  } else {
    const normUrl = normalizeUrl(rawUrl);
    const dupUrlApps = (allApplications || []).filter(
      (other) =>
        other &&
        other.id !== application.id &&
        other.client_id === application.client_id &&
        normalizeUrl(other.job_url) === normUrl
    );
    if (dupUrlApps.length > 0) {
      generalOk = false;
      addFlag(
        'general',
        'critical',
        `Duplicate Job URL already submitted ${dupUrlApps.length + 1} times for this Client.`,
        25
      );
    }
  }

  if (!String(application.company || '').trim() || !String(application.position || '').trim()) {
    generalOk = false;
    addFlag('general', 'warning', 'Missing company name or job title.', 12);
  }

  if (jdText.length < 80) {
    generalOk = false;
    addFlag(
      'general',
      'warning',
      'Missing or incomplete Job Description (<80 chars) — cannot verify tailoring.',
      12
    );
  } else if (resumeText.length >= 250) {
    try {
      const matchReport = scoreTailoredResume({
        generatedResumeText: resumeText,
        jobDescription: jdText,
        company: application.company || '',
        position: application.position || '',
      });
      if (Number.isFinite(matchReport?.atsScore) && matchReport.atsScore < 40) {
        generalOk = false;
        addFlag(
          'general',
          'warning',
          `Low JD-to-resume alignment (${matchReport.atsScore}% ATS match). Missing top keywords: ${(
            matchReport.missingCriticalKeywords || []
          )
            .slice(0, 5)
            .join(', ')}.`,
          12
        );
      }
    } catch {
      // non-fatal
    }
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const criticalCount = flags.filter((f) => f.severity === 'critical').length;

  return {
    score: finalScore,
    flags,
    criticalCount,
    staticResumeAllowed,
    checks: {
      formatOk,
      duplicateResumeOk,
      snapshotOk,
      timingOk,
      generalOk,
    },
    summary:
      flags.length === 0
        ? 'Passed format, duplicate-resume, snapshot, timing, and link/JD checks.'
        : `Flagged ${flags.length} issue${flags.length === 1 ? '' : 's'}: ${flags
            .map((f) => f.message)
            .join(' | ')}`,
  };
}
