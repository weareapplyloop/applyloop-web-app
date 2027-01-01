import { useState } from 'react';
import { FiCheck, FiCopy, FiDownload, FiFileText, FiLink, FiUpload, FiX } from 'react-icons/fi';

const APPS_SCRIPT_SNIPPET = `function onFormSubmit(e) {
  var namedValues = e.namedValues || {};
  var payload = {};
  Object.keys(namedValues).forEach(function (key) {
    payload[key] = Array.isArray(namedValues[key]) ? namedValues[key].join(', ') : namedValues[key];
  });

  UrlFetchApp.fetch('https://YOUR_APPLYLOOP_DOMAIN/api/integrations/google-forms/onboarding', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-applyloop-webhook-secret': 'YOUR_ONBOARDING_IMPORT_SECRET'
    },
    payload: JSON.stringify({
      responses: payload,
      autoSubmit: false
    })
  });
}`;

export default function OnboardingImportModal({ open, onClose, getAccessToken, onImported }) {
  const [tab, setTab] = useState('sheet');
  const [sheetUrl, setSheetUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [autoAssignApplicant, setAutoAssignApplicant] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  if (!open) return null;

  const loginUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/login` : '';

  const runSync = async (dryRun) => {
    setIsLoading(true);
    setError('');
    try {
      const token = await getAccessToken();
      const response = await fetch('/api/admin/clients/sync-sheet', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: tab === 'sheet' ? 'sheet_url' : 'paste',
          sheetUrl,
          rawText,
          dryRun,
          autoAssignApplicant,
          loginUrl,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Sheet sync failed.');
      }
      setResult(data);
      if (!dryRun && onImported) {
        onImported(data);
      }
    } catch (err) {
      setError(err.message || 'Unable to sync Google Sheet.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
      setResult(null);
      setError('');
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const copyText = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2200);
    } catch {
      // ignore
    }
  };

  const newlyOnboarded = (result?.results || []).filter((r) => r.action === 'onboarded');

  const downloadNewCredentialsCsv = () => {
    if (!newlyOnboarded.length) return;
    const headers = ['Full Name', 'Email / Username', 'Temporary Password', 'Plan', 'Assigned Applicant'];
    const rows = newlyOnboarded.map((r) => [
      r.fullName,
      r.credentials?.email || r.email,
      r.credentials?.temporaryPassword || '',
      r.plan || '',
      r.assignedApplicantName || '',
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `applyloop-new-clients-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950">
              Sync Google Sheet &amp; Bulk Onboard Clients
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Refreshes existing clients (artifacts &amp; job preferences) without duplicating accounts, and automatically onboards only new people with generated credentials, welcome emails, and Applicant matching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close sync modal"
          >
            <FiX />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: 'sheet', label: 'Google Sheet URL', icon: FiLink },
            { id: 'csv', label: 'Upload CSV / Paste Rows', icon: FiUpload },
            { id: 'webhook', label: 'Google Forms Webhook', icon: FiFileText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError('');
                  setResult(null);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Icon />
                {item.label}
              </button>
            );
          })}
        </div>

        {tab === 'sheet' && (
          <div className="mt-4 space-y-3">
            <label className="block text-xs font-semibold text-slate-700">
              Google Sheet URL (Client Intake Sheet)
            </label>
            <input
              type="url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500"
            />
            <p className="text-xs text-slate-500">
              Make sure link sharing is set to &quot;Anyone with the link can view&quot; (or export as CSV / copy rows and use the Paste tab).
            </p>
          </div>
        )}

        {tab === 'csv' && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-blue-600 px-3.5 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-50">
                <FiUpload />
                Upload CSV / TSV File
                <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" className="hidden" onChange={handleFileUpload} />
              </label>
              <span className="text-xs text-slate-500">
                Or paste one or more copied rows directly from Google Sheets (with or without headers).
              </span>
            </div>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste copied Google Sheet row(s) here (tab-separated or CSV)..."
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs outline-none focus:border-blue-500"
            />
          </div>
        )}

        {tab === 'webhook' && (
          <div className="mt-4 space-y-3">
            <p className="text-xs leading-5 text-slate-600">
              In your Google Form&apos;s linked Google Sheet, open <strong>Extensions → Apps Script</strong>, paste this trigger, and add an <strong>On form submit</strong> trigger.
            </p>
            <div className="relative rounded-xl bg-slate-900 p-4 text-xs text-slate-100">
              <button
                type="button"
                onClick={() => copyText('script', APPS_SCRIPT_SNIPPET)}
                className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                {copiedKey === 'script' ? <FiCheck /> : <FiCopy />}
                {copiedKey === 'script' ? 'Copied' : 'Copy Script'}
              </button>
              <pre className="overflow-x-auto pr-20">{APPS_SCRIPT_SNIPPET}</pre>
            </div>
          </div>
        )}

        {tab !== 'webhook' && (
          <div className="mt-4 flex items-center gap-2">
            <input
              id="syncAutoAssign"
              type="checkbox"
              checked={autoAssignApplicant}
              onChange={(e) => setAutoAssignApplicant(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <label htmlFor="syncAutoAssign" className="text-xs font-medium text-slate-700">
              Auto-assign each newly onboarded client to the available Applicant with the lightest workload
            </label>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        {result && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-3 text-xs font-semibold">
                <span className="text-slate-700">Rows: {result.summary?.totalRows || 0}</span>
                <span className="text-emerald-700">
                  {result.dryRun ? 'Will Onboard (New)' : 'Onboarded (New)'}: {result.summary?.onboarded || 0}
                </span>
                <span className="text-blue-700">
                  {result.dryRun ? 'Will Refresh (Existing)' : 'Refreshed (Existing)'}: {result.summary?.refreshed || 0}
                </span>
                <span className="text-amber-700">Skipped: {result.summary?.skipped || 0}</span>
              </div>

              {newlyOnboarded.length > 0 && (
                <button
                  type="button"
                  onClick={downloadNewCredentialsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <FiDownload />
                  Download New Credentials CSV
                </button>
              )}
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto text-xs">
              {(result.results || []).map((row, idx) => (
                <div
                  key={`${row.email}-${idx}`}
                  className="rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{row.fullName}</span>
                      <span className="ml-2 text-slate-500">{row.email}</span>
                      {row.plan && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{row.plan}</span>}
                      {row.assignmentWarning && <p role="alert" className="text-amber-800">{row.assignmentWarning}</p>}
                      {row.assignedApplicantName && (
                        <span className="ml-2 rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                          Matched: {row.assignedApplicantName}
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                        ['onboarded', 'will_onboard'].includes(row.action)
                          ? 'bg-emerald-50 text-emerald-700'
                          : ['refreshed', 'will_refresh'].includes(row.action)
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {row.action.replace('_', ' ')}
                    </span>
                  </div>

                  {row.reason && <p className="mt-1 text-[11px] text-amber-700">{row.reason}</p>}

                  {row.credentials && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                      <span className="font-mono text-[11px] text-slate-700">
                        Password: <strong>{row.credentials.temporaryPassword}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(row.email, row.credentials.welcomeMessage)}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-600 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        {copiedKey === row.email ? <FiCheck /> : <FiCopy />}
                        {copiedKey === row.email ? 'Welcome Email Copied!' : 'Copy Welcome Email & Artifacts'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          {tab !== 'webhook' && (
            <>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => runSync(true)}
                className="rounded-xl border border-blue-600 px-4 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-50 disabled:opacity-50"
              >
                {isLoading ? 'Checking...' : 'Preview Diff'}
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => runSync(false)}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {isLoading ? 'Syncing...' : 'Sync Sheet & Onboard New'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
