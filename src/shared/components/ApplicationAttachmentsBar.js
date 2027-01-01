import { useEffect, useState } from 'react';
import {
  FiCamera,
  FiCheckCircle,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiFolder,
  FiLock,
  FiRefreshCw,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplicationProofModal from './ApplicationProofModal';

function formatCompanyPdfName(company = '') {
  const slug =
    String(company || '')
      .normalize('NFKD')
      .replace(/[^\w\s-]+/g, '')
      .trim()
      .replace(/[\s-]+/g, '_')
      .slice(0, 60) || 'Resume';
  return `${slug}.pdf`;
}

/**
 * Clean Attachment Cards for submitted Job Application Detail views (Applicant, Client & Audit Portals):
 * 1. Tailored Resume (Locked PDF): Open PDF + Download PDF (`<Company_Name>.pdf`) + Drive Resume Folder link.
 * 2. Submission Confirmation Proof & Tracking Sheet card.
 */
export default function ApplicationAttachmentsBar({
  application,
  canUploadProof = true,
}) {
  const [proofInfo, setProofInfo] = useState(null);
  const [proofModalOpen, setProofModalOpen] = useState(false);
  const [openingPdf, setOpeningPdf] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState('');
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
      application?.hasTailoredResume ||
      (application?.resumeName && application.resumeName !== 'N/A') ||
      (application?.resume && application.resume !== 'N/A') ||
      proofInfo?.hasTailoredResume ||
      proofInfo?.hasArchivedResumePdf ||
      proofInfo?.archivedResumePdfUrl ||
      proofInfo?.driveResumeUrl
  );

  const companyPdfName = formatCompanyPdfName(application?.company || proofInfo?.company);
  const resumeFolderUrl = proofInfo?.clientResumeFolderUrl || '';
  const driveResumeUrl = proofInfo?.driveResumeUrl || application?.driveResumeUrl || '';
  const trackingSheetUrl = proofInfo?.clientTrackingSheetUrl || '';
  const hasProof = Boolean(proofInfo?.hasProofSnapshot || application?.hasProofSnapshot);

  const handleSyncToDrive = async () => {
    if (!application?.id || syncingDrive) return;
    setSyncingDrive(true);
    setSyncFeedback('');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch(
        `/api/applications/${encodeURIComponent(application.id)}/proof`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ resyncOnly: true }),
        }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncFeedback(payload.error || 'Drive sync failed.');
        return;
      }
      setProofInfo(payload);
      setSyncFeedback(payload.syncMessage || 'Synced to Google Drive.');
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleOpenOrDownloadPdf = async (download = false) => {
    if (!application?.id) return;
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

      if (download) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = companyPdfName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        const opened = window.open(blobUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = companyPdfName;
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
        {/* Card 1: Tailored Resume PDF (Locked) */}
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
                background: '#fff1f2',
                color: '#be123c',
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
              <div
                style={{
                  fontSize: 14.5,
                  fontWeight: 700,
                  color: '#0f172a',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  flexWrap: 'wrap',
                }}
              >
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
                title={companyPdfName}
              >
                {hasResume ? companyPdfName : 'No tailored resume attached'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {hasResume ? (
              <>
                <button
                  type="button"
                  disabled={openingPdf}
                  onClick={() => handleOpenOrDownloadPdf(false)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: 'none',
                    background: '#1E50C3',
                    color: '#fff',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: openingPdf ? 'not-allowed' : 'pointer',
                  }}
                >
                  <FiFileText size={13} /> {openingPdf ? 'Opening PDF…' : 'Open PDF'}{' '}
                  <FiExternalLink size={11} />
                </button>

                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => handleOpenOrDownloadPdf(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: '1px solid #fecdd3',
                    background: '#fff1f2',
                    color: '#be123c',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: downloadingPdf ? 'not-allowed' : 'pointer',
                  }}
                >
                  <FiDownload size={13} /> {downloadingPdf ? 'Saving…' : 'Download PDF'}
                </button>

                {(driveResumeUrl || resumeFolderUrl) && (
                  <a
                    href={driveResumeUrl || resumeFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 13px',
                      borderRadius: 8,
                      border: driveResumeUrl ? '1px solid #a7f3d0' : '1px solid #cbd5e1',
                      background: driveResumeUrl ? '#ecfdf5' : '#f8fafc',
                      color: driveResumeUrl ? '#047857' : '#334155',
                      fontSize: 12.5,
                      fontWeight: 600,
                      textDecoration: 'none',
                    }}
                  >
                    <FiFolder size={13} />
                    {driveResumeUrl ? 'In Drive Folder ✓' : 'Resume Folder'}
                    <FiExternalLink size={11} />
                  </a>
                )}

                {canUploadProof && resumeFolderUrl && !driveResumeUrl && (
                  <button
                    type="button"
                    disabled={syncingDrive}
                    onClick={handleSyncToDrive}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 13px',
                      borderRadius: 8,
                      border: '1px solid #bfdbfe',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: syncingDrive ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <FiRefreshCw size={12} />
                    {syncingDrive ? 'Syncing…' : 'Push to Drive'}
                  </button>
                )}
              </>
            ) : (
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                No resume attached to this application yet.
              </span>
            )}
          </div>

          {hasResume && !driveResumeUrl && resumeFolderUrl && proofInfo && !proofInfo.googleSyncConfigured && (
            <div style={{ fontSize: 11.5, color: '#64748b', marginTop: -4 }}>
              Saved in ApplyLoop storage. Connect Google Drive Service Account in <strong>Owner → Settings</strong> to auto-upload PDFs to the client&apos;s Drive folder.
            </div>
          )}
          {syncFeedback && (
            <div style={{ fontSize: 11.5, color: '#1d4ed8', fontWeight: 600 }}>
              {syncFeedback}
            </div>
          )}
        </div>

        {/* Card 2: Submission Proof Snapshot & Tracking Sheet */}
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
                background: hasProof ? '#ecfdf5' : '#fffbeb',
                color: hasProof ? '#047857' : '#d97706',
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
                  ? proofInfo?.proofSnapshotName || 'Confirmation snapshot saved'
                  : canUploadProof
                    ? 'Upload or paste (Cmd+V) confirmation screenshot'
                    : 'No confirmation snapshot uploaded yet'}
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
                padding: '8px 14px',
                borderRadius: 8,
                border: `1px solid ${hasProof ? '#a7f3d0' : '#fcd34d'}`,
                background: hasProof ? '#ecfdf5' : '#fffbeb',
                color: hasProof ? '#047857' : '#b45309',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FiCamera size={13} /> {hasProof ? 'View Snapshot' : canUploadProof ? '+ Upload Snapshot' : 'View Status'}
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
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#1e293b',
                  fontSize: 12.5,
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

      {proofModalOpen && (
        <ApplicationProofModal
          applicationId={application.id}
          canUpload={canUploadProof}
          onClose={() => setProofModalOpen(false)}
          onUpdated={(updated) => {
            setProofInfo((prev) => ({ ...(prev || {}), ...updated }));
          }}
        />
      )}
    </>
  );
}
