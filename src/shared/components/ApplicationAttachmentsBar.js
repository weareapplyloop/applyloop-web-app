import { useEffect, useState } from 'react';
import {
  FiCamera,
  FiCheckCircle,
  FiDownload,
  FiExternalLink,
  FiEye,
  FiFileText,
  FiFolder,
  FiLock,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplyLoopResumePreview from './ApplyLoopResumePreview';
import ApplicationProofModal from './ApplicationProofModal';
import { parseResumeTextToTemplate } from '../../lib/resumes/applyloopResumeTemplate';

/**
 * Clean Attachment Cards for Job Application Detail views (Applicant & Client Portals):
 * 1. Tailored Resume card with Preview (ApplyLoop Master Template modal), Download .docx, and Resume Folder link.
 * 2. Submission Proof & Tracker card with View/Upload Snapshot modal and Tracking Sheet link.
 */
export default function ApplicationAttachmentsBar({
  application,
  canUploadProof = true,
}) {
  const [proofInfo, setProofInfo] = useState(null);
  const [resumeModalOpen, setResumeModalOpen] = useState(false);
  const [proofModalOpen, setProofModalOpen] = useState(false);
  const [openingPdf, setOpeningPdf] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [accessToken, setAccessToken] = useState('');

  useEffect(() => {
    let active = true;
    if (!application?.id) return undefined;

    (async () => {
      try {
        const supabase = createClient();
        const { data } = (await supabase?.auth?.getSession?.()) || {};
        const token = data?.session?.access_token;
        if (!token) return;
        if (active) setAccessToken(token);

        const res = await fetch(
          `/api/applications/${encodeURIComponent(application.id)}/proof`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }
        );
        const payload = await res.json().catch(() => null);
        if (active && res.ok && payload) {
          setProofInfo(payload);
        }
      } catch {
        // fail quietly
      }
    })();

    return () => {
      active = false;
    };
  }, [application?.id]);

  const resumeText = String(application?.tailoredResumeText || '').trim();
  const hasResume = Boolean(
    resumeText ||
      proofInfo?.archivedResumePdfUrl ||
      proofInfo?.archivedResumeDocxUrl ||
      proofInfo?.driveResumeUrl ||
      (application?.resume && application.resume !== 'N/A')
  );

  const trackingSheetUrl = proofInfo?.clientTrackingSheetUrl || '';
  const hasProof = Boolean(proofInfo?.hasProofSnapshot || application?.hasProofSnapshot);

  const handleOpenOrDownloadPdf = async (download = false) => {
    if (!application?.id) return;
    if (!download && proofInfo?.archivedResumePdfUrl) {
      window.open(proofInfo.archivedResumePdfUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (download) setDownloadingPdf(true);
    else setOpeningPdf(true);
    try {
      const headers = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch(
        `/api/applications/${encodeURIComponent(application.id)}/resume-pdf${
          download ? '?download=1' : ''
        }`,
        { headers, cache: 'no-store' }
      );
      if (!res.ok) return;
      const blob = await res.blob();
      const pdfBlob = new Blob([blob], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(pdfBlob);
      const fileName = `${(application?.client || proofInfo?.clientName || 'Client').replace(
        /[^\w.-]+/g,
        '_'
      )}_${(application?.company || 'Application').replace(/[^\w.-]+/g, '_')}_Resume.pdf`;

      if (download) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        const opened = window.open(blobUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      }
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } finally {
      if (download) setDownloadingPdf(false);
      else setOpeningPdf(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (proofInfo?.archivedResumeDocxUrl) {
      window.open(proofInfo.archivedResumeDocxUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!resumeText) return;
    setDownloadingDocx(true);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const templateData = parseResumeTextToTemplate(resumeText, {
        fullName: application?.client || proofInfo?.clientName || '',
      });
      const fileName = `${application?.client || 'Client'}_${application?.company || 'Application'}_Resume`;
      const res = await fetch('/api/resumes/export-docx', {
        method: 'POST',
        headers,
        body: JSON.stringify({ templateData, fileName }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileName.replace(/[^\w.-]+/g, '_')}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingDocx(false);
    }
  };

  return (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 14,
          marginTop: 18,
          marginBottom: 22,
        }}
      >
        {/* Card 1: Tailored Resume + Resume Folder */}
        <div
          style={{
            borderRadius: 12,
            border: '1px solid #cbd5e1',
            background: '#fff',
            padding: '16px 18px',
            boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: '#eff6ff',
                color: '#1E50C3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              <FiFileText />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <span>Tailored Resume</span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: '#f1f5f9',
                    color: '#475569',
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  <FiLock size={10} /> Submitted · Locked
                </span>
              </div>
              <div
                style={{
                  fontSize: 13,
                  color: '#64748b',
                  marginTop: 3,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={proofInfo?.resumeName || application?.resume || ''}
              >
                {proofInfo?.resumeName ||
                  (application?.resume && application.resume !== 'N/A'
                    ? application.resume
                    : hasResume
                      ? `${application?.company || 'Application'} Tailored Resume (.pdf)`
                      : 'No tailored resume attached')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {hasResume && (
              <button
                type="button"
                disabled={openingPdf}
                onClick={() => handleOpenOrDownloadPdf(false)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#1E50C3',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: openingPdf ? 'not-allowed' : 'pointer',
                }}
              >
                <FiFileText size={13} /> {openingPdf ? 'Opening PDF…' : 'Open PDF'} <FiExternalLink size={11} />
              </button>
            )}

            {hasResume && (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => handleOpenOrDownloadPdf(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid #fecdd3',
                  background: '#fff1f2',
                  color: '#be123c',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: downloadingPdf ? 'not-allowed' : 'pointer',
                }}
              >
                <FiDownload size={13} /> {downloadingPdf ? 'Saving…' : 'Download .pdf'}
              </button>
            )}

            {resumeText && (
              <button
                type="button"
                onClick={() => setResumeModalOpen(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid #bfdbfe',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <FiEye size={13} /> Preview
              </button>
            )}

            {(proofInfo?.archivedResumeDocxUrl || resumeText) && (
              <button
                type="button"
                disabled={downloadingDocx}
                onClick={handleDownloadDocx}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: downloadingDocx ? 'not-allowed' : 'pointer',
                }}
              >
                <FiDownload size={13} /> {downloadingDocx ? 'Preparing…' : '.docx'}
              </button>
            )}
          </div>
        </div>

        {/* Card 2: Submission Proof Snapshot + Tracking Sheet */}
        <div
          style={{
            borderRadius: 12,
            border: `1px solid ${hasProof ? '#a7f3d0' : '#cbd5e1'}`,
            background: '#fff',
            padding: '16px 18px',
            boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: hasProof ? '#ecfdf5' : '#fffbeb',
                color: hasProof ? '#059669' : '#d97706',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              {hasProof ? <FiCheckCircle /> : <FiCamera />}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a' }}>
                Submission Confirmation Proof
              </div>
              <div style={{ fontSize: 13, color: '#64748b', marginTop: 3 }}>
                {hasProof
                  ? proofInfo?.proofSnapshotName || 'Verified confirmation snapshot on file'
                  : canUploadProof
                    ? 'Upload or paste (Cmd+V) confirmation screenshot'
                    : 'Awaiting submission confirmation snapshot'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              onClick={() => setProofModalOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 8,
                border: `1px solid ${hasProof ? '#a7f3d0' : '#fcd34d'}`,
                background: hasProof ? '#ecfdf5' : '#fffbeb',
                color: hasProof ? '#047857' : '#b45309',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FiCamera size={13} />
              {hasProof ? 'View Proof Snapshot' : canUploadProof ? '+ Upload Snapshot' : 'Check Proof'}
            </button>

            {trackingSheetUrl && (
              <a
                href={trackingSheetUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#1e293b',
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Tracking Sheet <FiExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Formatted Resume Preview Modal */}
      {resumeModalOpen && (
        <div
          onClick={() => setResumeModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 900,
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#fff',
              borderRadius: 16,
              padding: '20px 24px',
              boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, borderBottom: '1px solid #e2e8f0', paddingBottom: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>Tailored Resume — {application?.company} ({application?.role || application?.position})</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 999, background: '#f1f5f9', color: '#475569', fontSize: 11.5, fontWeight: 600 }}>
                    <FiLock size={11} /> Submitted · Read-Only
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setResumeModalOpen(false)}
                style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <FiX />
              </button>
            </div>
            <ApplyLoopResumePreview
              resumeText={resumeText}
              clientInfo={{ fullName: application?.client || proofInfo?.clientName || '' }}
              accessToken={accessToken}
              fileNameBase={`${application?.client || 'Client'}_${application?.company || 'Application'}_Resume`}
              editable={false}
            />
          </div>
        </div>
      )}

      {/* Submission Proof Snapshot Modal */}
      {proofModalOpen && (
        <ApplicationProofModal
          applicationId={application.id}
          canUpload={canUploadProof}
          onClose={() => setProofModalOpen(false)}
          onUpdated={(updated) => setProofInfo(updated)}
        />
      )}
    </>
  );
}
