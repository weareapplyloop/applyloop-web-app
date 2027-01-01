import { useCallback, useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiCopy,
  FiExternalLink,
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
  const [modeTab, setModeTab] = useState('oauth'); // 'oauth' | 'service_account'

  // OAuth fields (recommended for personal Gmail / 200GB Drive)
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthJsonInput, setOauthJsonInput] = useState('');

  // Service Account fields (only for Google Workspace Shared Drives)
  const [saJsonInput, setSaJsonInput] = useState('');

  const [testFolderUrl, setTestFolderUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall('/api/owner/google-sync');
      setStatus(data);
      setTestFolderUrl((prev) => prev || data.sampleFolderUrl || '');
      if (data.oauthClientId) setOauthClientId((prev) => prev || data.oauthClientId);
    } catch (err) {
      setError(err?.message || 'Unable to load Google Drive Sync status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('google') === 'connected') {
        const email = params.get('google_email') || 'your Google Account';
        setNotice(`Connected ${email}! Click "Sync Pending Resumes" below to upload PDFs to Google Drive now.`);
      } else if (params.get('google_error')) {
        setError(params.get('google_error'));
      }
    }
  }, [loadStatus]);

  const copyText = (key, text) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleStartOAuth = async () => {
    setBusy('oauth');
    setError('');
    setNotice('');
    try {
      const payload = await apiCall('/api/owner/google-oauth/start', {
        method: 'POST',
        body: JSON.stringify({
          clientId: oauthClientId.trim() || undefined,
          clientSecret: oauthClientSecret.trim() || undefined,
          oauthClientJson: oauthJsonInput.trim() || undefined,
        }),
      });
      if (!payload?.authUrl) throw new Error('Could not generate Google authorization URL.');
      window.location.href = payload.authUrl;
    } catch (err) {
      setError(err?.message || 'Could not start Google OAuth connection.');
      setBusy('');
    }
  };

  const handleSaveServiceAccount = async () => {
    if (!saJsonInput.trim()) {
      setError('Paste the Google Service Account JSON file downloaded from Google Cloud Console.');
      return;
    }
    setBusy('save');
    setError('');
    setNotice('');
    try {
      const res = await apiCall('/api/owner/google-sync', {
        method: 'POST',
        body: JSON.stringify({ action: 'save', serviceAccountJson: saJsonInput.trim() }),
      });
      setSaJsonInput('');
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
      if (res.failed > 0 && res.synced === 0) {
        setError(res.message || 'Sync failed.');
      } else {
        setNotice(res.message || 'Sync complete.');
      }
      await loadStatus();
    } catch (err) {
      setError(err?.message || 'Backfill failed.');
    } finally {
      setBusy('');
    }
  };

  const isOAuthConnected = status?.authType === 'oauth' && status?.hasOauthRefreshToken;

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
            isOAuthConnected
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : status?.configured
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <FiShield className="h-3.5 w-3.5" />
          {loading
            ? 'Checking…'
            : isOAuthConnected
              ? `Connected via OAuth (${status.connectedGoogleEmail || 'Google Drive'})`
              : status?.configured
                ? 'Service Account Only (Shared Drives Only)'
                : 'Not Connected'}
        </span>
      </div>

      {/* Important Google 2025 Quota Notice when using Service Account on Personal Drive */}
      {status?.authType === 'service_account' && !isOAuthConnected && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-950">
          <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <strong>Why Service Account uploads fail on personal Gmail Drive:</strong> Google gives Service Accounts <strong>0 bytes of storage quota</strong>, so they can only upload into paid Google Workspace <em>Shared Drives</em>. Connect your <strong>Google Account via OAuth below</strong> to upload straight into your 200GB personal Drive folders (like <em>Cassey Paula - Resumes</em>).
          </div>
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

      {/* Auth Mode Switcher */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
        <button
          type="button"
          onClick={() => setModeTab('oauth')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
            modeTab === 'oauth' ? 'bg-[#1E50C3] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Google Account OAuth (Recommended · Personal / 200GB Drive)
        </button>
        <button
          type="button"
          onClick={() => setModeTab('service_account')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
            modeTab === 'service_account' ? 'bg-[#1E50C3] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Service Account (Workspace Shared Drives Only)
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {modeTab === 'oauth' ? (
          <div className="space-y-3 rounded-xl border border-blue-200/80 bg-blue-50/25 p-4">
            <div className="space-y-1 text-xs">
              <p className="font-bold text-slate-900">1. Add this Authorized Redirect URI in Google Cloud Console:</p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2">
                <code className="truncate font-mono text-[11px] font-bold text-blue-800">
                  {status?.redirectUri || 'http://localhost:3000/api/owner/google-oauth/callback'}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'redirect',
                      status?.redirectUri || 'http://localhost:3000/api/owner/google-oauth/callback'
                    )
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700"
                >
                  <FiCopy className="h-3 w-3" />
                  {copiedKey === 'redirect' ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                In Google Cloud Console → <strong>APIs &amp; Services → Credentials → + Create Credentials → OAuth client ID → Web application</strong> (and add your Gmail under <em>OAuth consent screen → Test users</em>).
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-700">OAuth Client ID</span>
                <input
                  type="text"
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-700">
                  OAuth Client Secret {status?.hasOauthSecret ? '(Saved)' : ''}
                </span>
                <input
                  type="password"
                  value={oauthClientSecret}
                  onChange={(e) => setOauthClientSecret(e.target.value)}
                  placeholder={status?.hasOauthSecret ? '•••••••• (leave blank to reuse)' : 'GOCSPX-...'}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                Or paste the downloaded OAuth Client JSON directly:
              </span>
              <textarea
                rows={2}
                value={oauthJsonInput}
                onChange={(e) => setOauthJsonInput(e.target.value)}
                placeholder='{"web":{"client_id":"...","client_secret":"..."}}'
                className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px] text-slate-800"
              />
            </label>

            <button
              type="button"
              disabled={busy === 'oauth'}
              onClick={handleStartOAuth}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1E50C3] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <FiExternalLink className="h-3.5 w-3.5" />
              {busy === 'oauth'
                ? 'Redirecting to Google…'
                : isOAuthConnected
                  ? 'Reconnect Google Account'
                  : 'Save & Connect Google Drive'}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
            {status?.serviceAccountEmail && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <code className="truncate font-mono text-[11px] font-bold text-slate-800">
                  {status.serviceAccountEmail}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('sa', status.serviceAccountEmail)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                >
                  <FiCopy className="h-3 w-3" />
                  {copiedKey === 'sa' ? 'Copied!' : 'Copy'}
                </button>
              </div>
            )}
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-slate-700">
                Paste Google Service Account JSON (Workspace Shared Drives only)
              </span>
              <textarea
                rows={5}
                value={saJsonInput}
                onChange={(e) => setSaJsonInput(e.target.value)}
                placeholder='{"type": "service_account", "client_email": "...", "private_key": "..."}'
                className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-[11px] text-slate-800"
              />
            </label>
            <button
              type="button"
              disabled={busy === 'save' || !saJsonInput.trim()}
              onClick={handleSaveServiceAccount}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <FiSave className="h-3.5 w-3.5" />
              {busy === 'save' ? 'Saving…' : 'Save Service Account'}
            </button>
          </div>
        )}

        {/* Right Side: Test + Backfill Sync */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between">
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-slate-700">
                2. Verify Write Access &amp; Push Pending Resumes to Drive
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
                  ? 'Uploading PDFs to Drive…'
                  : `Sync Pending Resumes (${status?.pendingDriveSyncCount ?? 0})`}
              </button>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Once connected via Google Account OAuth, every submitted application automatically uploads <code>&lt;Company_Name&gt;.pdf</code> and its confirmation snapshot directly into the client&apos;s Google Drive Resume Folder using your 200GB Drive storage.
          </p>
        </div>
      </div>
    </section>
  );
}
