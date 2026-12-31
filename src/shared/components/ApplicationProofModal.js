import { useEffect, useRef, useState } from 'react';
import {
  FiCamera,
  FiCheckCircle,
  FiDownload,
  FiExternalLink,
  FiFileText,
  FiFolder,
  FiRefreshCw,
  FiUpload,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

async function getToken() {
  const supabase = createClient();
  const { data } = (await supabase?.auth?.getSession?.()) || {};
  if (!data?.session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return data.session.access_token;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Modal for uploading/pasting (`Cmd+V`) a Submission Confirmation Snapshot,
 * viewing proof of submission, downloading the archived Tailored `.docx` resume,
 * and checking Google Drive Resume Folder + Google Sheet Application Tracker sync.
 */
export default function ApplicationProofModal({
  applicationId,
  canUpload = true,
  onClose,
  onUpdated = null,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [pendingImageDataUrl, setPendingImageDataUrl] = useState('');
  const [pendingFileName, setPendingFileName] = useState('');
  const [pendingMime, setPendingMime] = useState('image/png');
  const [confirmationNote, setConfirmationNote] = useState('');
  const fileInputRef = useRef(null);

  const loadProof = async () => {
    if (!applicationId) return;
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch(`/api/applications/${encodeURIComponent(applicationId)}/proof`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not load proof details.');
      setData(payload);
      setConfirmationNote(payload.proofConfirmationNote || '');
    } catch (err) {
      setError(err.message || 'Unable to load proof.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProof();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId]);

  // Allow instant Cmd+V / Ctrl+V screenshot paste while modal is open!
  useEffect(() => {
    if (!canUpload) return undefined;
    const handlePaste = async (event) => {
      const items = event.clipboardData?.items || [];
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            try {
              const dataUrl = await readFileAsDataUrl(file);
              setPendingImageDataUrl(dataUrl);
              setPendingFileName(file.name || `confirmation-${Date.now()}.png`);
              setPendingMime(file.type || 'image/png');
              setNotice('Screenshot pasted from clipboard — click Save & Archive Proof below.');
              setError('');
            } catch (err) {
              setError(err.message);
            }
          }
          break;
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [canUpload]);

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Please select a PNG, JPG, or WEBP screenshot image.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingImageDataUrl(dataUrl);
      setPendingFileName(file.name || 'confirmation.png');
      setPendingMime(file.type || 'image/png');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveProof = async (resyncOnly = false) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      const res = await fetch(`/api/applications/${encodeURIComponent(applicationId)}/proof`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageBase64: resyncOnly ? undefined : pendingImageDataUrl || undefined,
          fileName: pendingFileName || undefined,
          mimeType: pendingMime || undefined,
          confirmationNote,
          resyncOnly,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save proof.');
      setData(payload);
      setPendingImageDataUrl('');
      setPendingFileName('');
      setNotice(payload.message || 'Submission proof saved & archived!');
      if (typeof onUpdated === 'function') {
        onUpdated(payload);
      }
    } catch (err) {
      setError(err.message || 'Could not save proof.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyTrackerRow = () => {
    if (!data) return;
    const row = [
      data.appliedAt ? new Date(data.appliedAt).toISOString().slice(0, 10) : '',
      data.company || '',
      data.position || '',
      data.location || '',
      data.status || 'Submitted',
      data.driveResumeUrl || data.resumeName || '',
      data.driveSnapshotUrl || data.proofSnapshotName || '',
      data.proofConfirmationNote || '',
    ].join('\t');
    navigator.clipboard?.writeText(row);
    setNotice('Tracker row copied — paste straight into Google Sheets!');
  };

  if (!applicationId) return null;

  return (
    <div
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
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#fff',
          borderRadius: 16,
          boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
          padding: '22px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, borderBottom: '1px solid #e2e8f0', paddingBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
              <FiCamera color="#1E50C3" />
              Submission Proof &amp; Resume Archive
            </h2>
            {data && (
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                <strong>{data.clientName}</strong> — {data.company} · {data.position}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#475569' }}
          >
            <FiX />
          </button>
        </div>

        {loading ? (
          <div style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 13.5 }}>
            Loading submission proof and archived resume…
          </div>
        ) : (
          <>
            {error && (
              <div style={{ padding: '10px 14px', borderRadius: 9, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
                {error}
              </div>
            )}
            {notice && (
              <div style={{ padding: '10px 14px', borderRadius: 9, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 13, display: 'flex', alignItems: 'center', gap: 7 }}>
                <FiCheckCircle /> {notice}
              </div>
            )}

            {/* Archive & Sync Status Bar */}
            {data && (
              <div
                style={{
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Resume Folder &amp; Application Tracker Sync
                  </span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: data.syncStatus === 'synced_google' ? '#dcfce7' : '#e0e7ff',
                      color: data.syncStatus === 'synced_google' ? '#15803d' : '#3730a3',
                    }}
                  >
                    {data.syncStatus === 'synced_google' ? 'Synced to Google Drive & Sheet ✓' : 'Archived in ApplyLoop Vault'}
                  </span>
                </div>

                {data.syncMessage && (
                  <div style={{ fontSize: 12, color: '#475569' }}>{data.syncMessage}</div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {data.archivedResumeDocxUrl && (
                    <a
                      href={data.archivedResumeDocxUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 12px',
                        borderRadius: 8,
                        background: '#1E50C3',
                        color: '#fff',
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      <FiDownload size={13} /> Download Archived .docx
                    </a>
                  )}
                  {data.driveResumeUrl && (
                    <a
                      href={data.driveResumeUrl}
                      target="_blank"
                      rel="noreferrer"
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
                        textDecoration: 'none',
                      }}
                    >
                      <FiFileText size={13} /> Drive Resume <FiExternalLink size={11} />
                    </a>
                  )}
                  {data.clientResumeFolderUrl && (
                    <a
                      href={data.clientResumeFolderUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 12px',
                        borderRadius: 8,
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        color: '#1e293b',
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      <FiFolder size={13} /> Client Resume Folder <FiExternalLink size={11} />
                    </a>
                  )}
                  {data.clientTrackingSheetUrl && (
                    <a
                      href={data.clientTrackingSheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 12px',
                        borderRadius: 8,
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        color: '#1e293b',
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      <FiExternalLink size={12} /> Tracking Sheet
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyTrackerRow}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '7px 11px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#334155',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Copy Sheet Row
                  </button>
                </div>
              </div>
            )}

            {/* Existing Proof Snapshot Preview */}
            {(pendingImageDataUrl || data?.proofSnapshotUrl) && (
              <div style={{ borderRadius: 12, border: '1px solid #e2e8f0', overflow: 'hidden', background: '#f8fafc' }}>
                <div style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', fontSize: 12, fontWeight: 700, color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    {pendingImageDataUrl
                      ? `New Snapshot Ready to Save: ${pendingFileName}`
                      : `Verified Submission Snapshot (${data.proofSnapshotName || 'screenshot'})`}
                  </span>
                  {data?.proofUploadedAt && !pendingImageDataUrl && (
                    <span style={{ fontWeight: 500, color: '#64748b' }}>
                      Uploaded {new Date(data.proofUploadedAt).toLocaleString()}
                    </span>
                  )}
                </div>
                <div style={{ padding: 12, textAlign: 'center', background: '#fff' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingImageDataUrl || data.proofSnapshotUrl}
                    alt="Application confirmation snapshot"
                    style={{ maxWidth: '100%', maxHeight: 340, borderRadius: 8, border: '1px solid #e2e8f0', objectFit: 'contain' }}
                  />
                </div>
              </div>
            )}

            {/* Upload / Paste Proof Section */}
            {canUpload && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: '2px dashed #93c5fd',
                    borderRadius: 12,
                    background: '#eff6ff',
                    padding: '18px 16px',
                    textAlign: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <FiUpload size={20} color="#1E50C3" />
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#1e3a8a', marginTop: 6 }}>
                    Click to upload confirmation screenshot — or press Cmd+V / Ctrl+V to paste directly
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                    PNG, JPG, or WEBP (max 8 MB). Saved to ApplyLoop Vault &amp; Client Resume Folder automatically.
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                    Confirmation Email Reference / Note (Optional)
                  </span>
                  <input
                    value={confirmationNote}
                    onChange={(e) => setConfirmationNote(e.target.value)}
                    placeholder="e.g. Confirmation #WD-48291 received via email at 3:45 PM"
                    style={{
                      height: 40,
                      borderRadius: 9,
                      border: '1px solid #cbd5e1',
                      padding: '0 12px',
                      fontSize: 13,
                      color: '#0f172a',
                    }}
                  />
                </label>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveProof(true)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 14px',
                      borderRadius: 9,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#334155',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <FiRefreshCw size={13} /> Re-Archive .docx &amp; Sync
                  </button>
                  <button
                    type="button"
                    disabled={saving || (!pendingImageDataUrl && !confirmationNote.trim())}
                    onClick={() => handleSaveProof(false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 18px',
                      borderRadius: 9,
                      border: 'none',
                      background: saving ? '#94a3b8' : '#1E50C3',
                      color: '#fff',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: saving ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <FiCheckCircle size={14} />
                    {saving ? 'Saving & Archiving…' : 'Save Proof & Sync Tracker'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
