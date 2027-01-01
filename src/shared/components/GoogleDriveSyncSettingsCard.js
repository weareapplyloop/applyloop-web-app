import { useCallback, useEffect, useState } from 'react';
import {
  FiCheckCircle,
  FiCopy,
  FiFolder,
  FiRefreshCw,
  FiSave,
  FiShield,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

async function apiCall(path, options = {}) {
  const supabase = createClient();
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  const res = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.error || 'Google Drive Sync request failed.');
  return payload;
}

export default function GoogleDriveSyncSettingsCard() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [jsonInput, setJsonInput] = useState('');
  const [testFolderUrl, setTestFolderUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall('/api/owner/google-sync');
      setStatus(data);
      setTestFolderUrl((prev) => prev || data.sampleFolderUrl || '');
    } catch (err) {
      setError(err?.message || 'Unable to load Google Drive Sync status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleSave = async () => {
    if (!jsonInput.trim()) {
      setError('Paste the Google Service Account JSON file downloaded from Google Cloud Console.');
      return;
    }
    setBusy('save');
    setError('');
    setNotice('');
    try {
      const res = await apiCall('/api/owner/google-sync', {
        method: 'POST',
        body: JSON.stringify({ action: 'save', serviceAccountJson: jsonInput.trim() }),
      });
      setJsonInput('');
      setNotice(res.message || 'Google Service Account saved securely.');
      await loadStatus();
    } catch (err) {
      setError(err?.message || 'Could not save Google Service Account.');
    } finally {
      setBusy('');
    }
  };

  const handleTest = async () => {
    setBusy('test');
    setError('');
    setNotice('');
    try {
      const res = await apiCall('/api/owner/google-sync', {
        method: 'POST',
        body: JSON.stringify({ action: 'test', folderUrl: testFolderUrl }),
      });
      setNotice(res.message || 'Google Drive connection verified!');
      await loadStatus();
    } catch (err) {
      setError(err?.message || 'Connection test failed.');
    } finally {
      setBusy('');
    }
  };

  const handleBackfill = async () => {
    setBusy('backfill');
    setError('');
    setNotice('');
    try {
      const res = await apiCall('/api/owner/google-sync', {
        method: 'POST',
        body: JSON.stringify({ action: 'backfill' }),
      });
      setNotice(res.message || 'Sync complete.');
      await loadStatus();
    } catch (err) {
      setError(err?.message || 'Backfill failed.');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/70">
            <FiFolder className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Google Drive &amp; Tracking Sheet Auto-Sync
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Automatically uploads tailored <code>&lt;Company_Name&gt;.pdf</code> resumes and submission snapshots into each client&apos;s Google Drive Resume Folder and updates their Tracking Sheet.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
            status?.configured
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          <FiShield className="h-3.5 w-3.5" />
          {loading ? 'Checking…' : status?.configured ? `Connected (${status.source})` : 'Not Connected'}
        </span>
      </div>

      {status?.serviceAccountEmail && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 text-xs">
          <div>
            <span className="font-semibold text-slate-700">Service Account Email (share client Drive folders with this as Editor): </span>
            <code className="font-mono font-bold text-blue-800">{status.serviceAccountEmail}</code>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(status.serviceAccountEmail);
              setCopiedEmail(true);
              setTimeout(() => setCopiedEmail(false), 1800);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
          >
            <FiCopy className="h-3 w-3" />
            {copiedEmail ? 'Copied!' : 'Copy Email'}
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-700">
              1. Paste Google Service Account JSON (Encrypted with AES-256-GCM)
            </span>
            <textarea
              rows={5}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='{"type": "service_account", "client_email": "applyloop-bot@....iam.gserviceaccount.com", "private_key": "-----BEGIN PRIVATE KEY-----\n..."}'
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 font-mono text-[11px] text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>
          <button
            type="button"
            disabled={busy === 'save' || !jsonInput.trim()}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E50C3] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <FiSave className="h-3.5 w-3.5" />
            {busy === 'save' ? 'Encrypting & Saving…' : 'Save Google Service Account'}
          </button>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-700">
              2. Verify Write Access to a Client Resume Folder
            </span>
            <input
              type="url"
              value={testFolderUrl}
              onChange={(e) => setTestFolderUrl(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!status?.configured || Boolean(busy)}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <FiCheckCircle className="h-3.5 w-3.5 text-emerald-600" />
              {busy === 'test' ? 'Testing…' : 'Test Folder Access'}
            </button>

            <button
              type="button"
              disabled={!status?.configured || Boolean(busy)}
              onClick={handleBackfill}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <FiRefreshCw className={`h-3.5 w-3.5 ${busy === 'backfill' ? 'animate-spin' : ''}`} />
              {busy === 'backfill'
                ? 'Syncing PDFs…'
                : `Sync Pending Resumes (${status?.pendingDriveSyncCount ?? 0})`}
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            <strong>Quick setup:</strong> Create a Service Account in Google Cloud Console (enable Google Drive API + Google Sheets API), download its JSON key, paste it on the left, and share your ApplyLoop root clients folder with the Service Account email as <strong>Editor</strong>.
          </p>
        </div>
      </div>
    </section>
  );
}
