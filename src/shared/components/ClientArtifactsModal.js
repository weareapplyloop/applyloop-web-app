import { useEffect, useState } from 'react';
import { FiCheck, FiCopy, FiExternalLink, FiFolder, FiSave, FiX } from 'react-icons/fi';
import { formatClientWelcomeMessage } from '../../lib/clients/formatWelcomeMessage';

export default function ClientArtifactsModal({
  open,
  client,
  credentials = null,
  onClose,
  getAccessToken,
  onSaved,
}) {
  const [mainFolderUrl, setMainFolderUrl] = useState('');
  const [resumeFolderUrl, setResumeFolderUrl] = useState('');
  const [trackingSheetUrl, setTrackingSheetUrl] = useState('');
  const [tailoredResumeUrl, setTailoredResumeUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [copiedMessage, setCopiedMessage] = useState(false);

  useEffect(() => {
    if (!open || !client) return;
    setMainFolderUrl(client.mainFolderUrl || '');
    setResumeFolderUrl(client.resumeFolderUrl || '');
    setTrackingSheetUrl(client.trackingSheetUrl || '');
    setTailoredResumeUrl(client.tailoredResumeUrl || '');
    setError('');
    setSavedNotice('');
    setCopiedMessage(false);
  }, [open, client]);

  if (!open || !client) return null;

  const loginUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/login` : '';

  const welcomeMessage = formatClientWelcomeMessage({
    fullName: client.fullName || client.name || '',
    email: credentials?.email || client.email || '',
    temporaryPassword: credentials?.temporaryPassword || '',
    loginUrl,
    mainFolderUrl,
    resumeFolderUrl,
    trackingSheetUrl,
  });

  const handleSave = async () => {
    setIsSaving(true);
    setError('');
    setSavedNotice('');
    try {
      const token = await getAccessToken();
      const response = await fetch(`/api/admin/clients/${encodeURIComponent(client.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mainFolderUrl,
          resumeFolderUrl,
          trackingSheetUrl,
          tailoredResumeUrl,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Unable to save client artifacts.');
      }
      setSavedNotice('Client artifacts saved. They are now visible on the client dashboard.');
      if (onSaved) onSaved(payload.client);
    } catch (err) {
      setError(err.message || 'Unable to save client artifacts.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyWelcome = async () => {
    try {
      await navigator.clipboard.writeText(welcomeMessage);
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <FiFolder className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-950">
                Client Artifacts &amp; Welcome Message
              </h2>
              <p className="text-xs text-slate-500">
                {client.fullName} ({client.email})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close artifacts modal"
          >
            <FiX />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              📁 Main Client Folder (Google Drive URL)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="url"
                value={mainFolderUrl}
                onChange={(e) => setMainFolderUrl(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
              {mainFolderUrl && (
                <a
                  href={mainFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
                >
                  <FiExternalLink />
                </a>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              📄 Resume Folder (Google Drive URL)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="url"
                value={resumeFolderUrl}
                onChange={(e) => setResumeFolderUrl(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
              {resumeFolderUrl && (
                <a
                  href={resumeFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
                >
                  <FiExternalLink />
                </a>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              ✨ Tailored Resume Link (Google Doc / Drive / URL — visible to Client, Applicant, Owner, Chief Applicant &amp; Auditors)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="url"
                value={tailoredResumeUrl}
                onChange={(e) => setTailoredResumeUrl(e.target.value)}
                placeholder="https://docs.google.com/document/d/..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
              {tailoredResumeUrl && (
                <a
                  href={tailoredResumeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
                >
                  <FiExternalLink />
                </a>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              📊 Application Tracking Sheet (Google Sheets URL)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type="url"
                value={trackingSheetUrl}
                onChange={(e) => setTrackingSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
              />
              {trackingSheetUrl && (
                <a
                  href={trackingSheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
                >
                  <FiExternalLink />
                </a>
              )}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
              {savedNotice}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <FiSave />
              {isSaving ? 'Saving Artifacts...' : 'Save Artifacts to Client Account'}
            </button>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-200 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Auto-Generated Welcome Email Message
              </h3>
              <p className="text-xs text-slate-500">
                Copy and paste this into your email to send the client their artifacts and login details.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyWelcome}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-blue-600 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              {copiedMessage ? <FiCheck /> : <FiCopy />}
              {copiedMessage ? 'Copied!' : 'Copy Welcome Message'}
            </button>
          </div>

          <textarea
            readOnly
            rows={12}
            value={welcomeMessage}
            className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-5 text-slate-800 outline-none"
          />
        </div>
      </div>
    </div>
  );
}
