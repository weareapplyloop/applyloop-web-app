import { useEffect, useState } from 'react';
import {
  FiCheckCircle,
  FiDownload,
  FiEdit3,
  FiExternalLink,
  FiEye,
  FiFileText,
  FiLink,
  FiRefreshCw,
  FiSave,
  FiUpload,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplyLoopResumePreview from './ApplyLoopResumePreview';
import {
  formatTemplateDataToPlainText,
  parseResumeTextToTemplate,
} from '../../lib/resumes/applyloopResumeTemplate';

async function getToken() {
  const supabase = createClient();
  if (!supabase) throw new Error('Supabase connection unavailable.');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Session expired. Please sign in again.');
  return session.access_token;
}

export default function AdminResumeTailorModal({
  open,
  client,
  onClose,
  onUpdated,
}) {
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [data, setData] = useState(null);
  const [viewMode, setViewMode] = useState('preview'); // 'preview' | 'edit'
  const [editableText, setEditableText] = useState('');
  const [targetNotes, setTargetNotes] = useState('');
  const [tailoredLinkDraft, setTailoredLinkDraft] = useState('');

  const clientId = client?.id || '';

  const loadData = async () => {
    if (!clientId) return;
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      setAccessToken(token);
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/tailor-resume`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load client resumes.');
      setData(json);
      setTailoredLinkDraft(json.tailoredResume?.externalUrl || '');
      const initialText =
        json.tailoredResume?.resumeText ||
        (json.tailoredResume?.templateData
          ? formatTemplateDataToPlainText(json.tailoredResume.templateData)
          : '');
      setEditableText(initialText);
    } catch (err) {
      setError(err?.message || 'Could not load client resumes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && clientId) {
      setNotice('');
      setError('');
      setViewMode('preview');
      loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clientId]);

  if (!open || !client) return null;

  const handleSaveTailoredLink = async () => {
    setBusyAction('save_link');
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      setAccessToken(token);
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/tailor-resume`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'save_link',
          tailoredResumeUrl: tailoredLinkDraft.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save tailored resume link.');
      setData(json);
      setTailoredLinkDraft(json.tailoredResume?.externalUrl || '');
      setNotice(json.message || 'Tailored resume link saved.');
      onUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not save tailored resume link.');
    } finally {
      setBusyAction('');
    }
  };

  const handleAutoTailor = async () => {
    setBusyAction('format');
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      setAccessToken(token);
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/tailor-resume`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'format_original',
          targetNotes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not tailor original resume.');
      setData(json);
      setEditableText(json.tailoredResume?.resumeText || '');
      setViewMode('preview');
      setNotice(json.message || 'Resume tailored to ApplyLoop template!');
      onUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not tailor original resume.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveEdited = async () => {
    if (!editableText.trim()) {
      setError('Enter resume text before saving.');
      return;
    }
    setBusyAction('save');
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      setAccessToken(token);
      const parsedTemplate = parseResumeTextToTemplate(editableText, data?.clientInfo || {});
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/tailor-resume`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'save_edited',
          resumeText: editableText,
          templateData: parsedTemplate,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save tailored resume.');
      setData(json);
      setNotice(json.message || 'Tailored resume saved.');
      setViewMode('preview');
      onUpdated?.();
    } catch (err) {
      setError(err?.message || 'Could not save tailored resume.');
    } finally {
      setBusyAction('');
    }
  };

  const handleUploadFile = async (event, uploadType) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusyAction(`upload_${uploadType}`);
    setError('');
    setNotice('');
    try {
      const token = await getToken();
      setAccessToken(token);
      const formData = new FormData();
      formData.append('uploadType', uploadType);
      formData.append('resume', file);

      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}/tailor-resume`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Upload failed.');
      setData(json);
      if (json.tailoredResume?.resumeText) {
        setEditableText(json.tailoredResume.resumeText);
      }
      setNotice(json.message || 'Resume uploaded.');
      onUpdated?.();
    } catch (err) {
      setError(err?.message || 'Upload failed.');
    } finally {
      setBusyAction('');
    }
  };

  const previewTemplateData =
    viewMode === 'preview' && editableText
      ? parseResumeTextToTemplate(editableText, data?.clientInfo || {})
      : data?.tailoredResume?.templateData || null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Resume Studio — {client.fullName || client.name || 'Client'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Manage Original Resume and format/upload the ApplyLoop Master Tailored Resume (.docx). Changes sync live to the Client Profile and Applicant Workshop.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <FiX size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50/70 p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <FiCheckCircle className="shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <FiRefreshCw className="animate-spin" /> Loading client resumes…
            </div>
          ) : (
            <div className="space-y-5">
              {/* Dual Resume Cards */}
              <div className="grid gap-4 md:grid-cols-2">
                {/* Original Resume */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                        Original Resume
                      </span>
                      <p className="mt-1.5 text-sm font-semibold text-slate-900">
                        {data?.originalResume?.hasResume
                          ? data.originalResume.filename
                          : 'No original resume uploaded yet'}
                      </p>
                    </div>
                    {data?.originalResume?.url && (
                      <a
                        href={data.originalResume.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <FiDownload /> Open
                      </a>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <FiUpload />
                      {busyAction === 'upload_original' ? 'Uploading…' : 'Upload / Replace Original'}
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        className="hidden"
                        onChange={(e) => handleUploadFile(e, 'original')}
                        disabled={Boolean(busyAction)}
                      />
                    </label>
                  </div>
                </div>

                {/* Tailored Master Resume */}
                <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#1E50C3]">
                        Tailored Resume (ApplyLoop Template)
                      </span>
                      <p className="mt-1.5 text-sm font-semibold text-slate-900">
                        {data?.tailoredResume?.hasResume
                          ? data.tailoredResume.filename || 'ApplyLoop Master Template Saved'
                          : 'Not tailored yet'}
                      </p>
                      {data?.tailoredResume?.updatedAt && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Updated {new Date(data.tailoredResume.updatedAt).toLocaleString()}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data?.tailoredResume?.externalUrl && (
                        <a
                          href={data.tailoredResume.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A45A7]"
                        >
                          <FiExternalLink /> Open Link
                        </a>
                      )}
                      {data?.tailoredResume?.url && (
                        <a
                          href={data.tailoredResume.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E50C3] hover:bg-blue-50"
                        >
                          <FiDownload /> Download File
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    <div>
                      <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                        <FiLink /> Tailored Resume Link (Google Doc / Drive / URL — visible to all roles)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={tailoredLinkDraft}
                          onChange={(e) => setTailoredLinkDraft(e.target.value)}
                          placeholder="https://docs.google.com/document/d/..."
                          className="min-w-0 flex-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#1E50C3]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveTailoredLink}
                          disabled={Boolean(busyAction)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A45A7] disabled:opacity-50"
                        >
                          <FiSave />
                          {busyAction === 'save_link' ? 'Saving…' : 'Save Link'}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E50C3] hover:bg-blue-50">
                        <FiUpload />
                        {busyAction === 'upload_tailored' ? 'Uploading…' : 'Upload Tailored (.docx/.pdf)'}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx"
                          className="hidden"
                          onChange={(e) => handleUploadFile(e, 'tailored')}
                          disabled={Boolean(busyAction)}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Auto-Tailor Bar */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-col gap-3 md:flex-row md:items-end">
                  <div className="flex-1">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Optional Admin Tailoring Guidance (applied when formatting Original Resume into ApplyLoop Template)
                    </label>
                    <input
                      type="text"
                      value={targetNotes}
                      onChange={(e) => setTargetNotes(e.target.value)}
                      placeholder="e.g. Emphasize healthcare compliance, audit readiness, and CIBMTR experience"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#1E50C3]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAutoTailor}
                    disabled={!data?.originalResume?.hasResume || Boolean(busyAction)}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1E50C3] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1A45A7] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                  >
                    {busyAction === 'format' ? (
                      <FiRefreshCw className="animate-spin" />
                    ) : (
                      <FiFileText />
                    )}
                    {busyAction === 'format'
                      ? 'Tailoring to Template…'
                      : 'Auto-Tailor Original to ApplyLoop Template'}
                  </button>
                </div>
              </div>

              {/* Preview / Edit Switcher */}
              {(data?.tailoredResume?.hasResume || editableText) && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setViewMode('preview')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          viewMode === 'preview'
                            ? 'bg-[#1E50C3] text-white'
                            : 'border border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <FiEye /> ApplyLoop Template Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('edit')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          viewMode === 'edit'
                            ? 'bg-[#1E50C3] text-white'
                            : 'border border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <FiEdit3 /> Edit Text &amp; Regenerate .docx
                      </button>
                    </div>
                    {viewMode === 'edit' && (
                      <button
                        type="button"
                        onClick={handleSaveEdited}
                        disabled={Boolean(busyAction)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <FiSave />
                        {busyAction === 'save' ? 'Saving .docx…' : 'Save & Regenerate .docx'}
                      </button>
                    )}
                  </div>

                  {viewMode === 'preview' ? (
                    <ApplyLoopResumePreview
                      templateData={previewTemplateData}
                      resumeText={editableText}
                      clientInfo={data?.clientInfo || {}}
                      accessToken={accessToken}
                      fileNameBase={`${client.fullName || client.name || 'Client'}-ApplyLoop-Tailored`}
                    />
                  ) : (
                    <div>
                      <p className="mb-2 text-xs text-slate-500">
                        Edit any section below using standard headings (<code>SUMMARY</code>, <code>TECHNICAL SKILLS</code>, <code>PROFESSIONAL EXPERIENCE</code>, <code>EDUCATION</code>, <code>CERTIFICATIONS</code>), then click <strong>Save &amp; Regenerate .docx</strong>.
                      </p>
                      <textarea
                        rows={24}
                        value={editableText}
                        onChange={(e) => setEditableText(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800 outline-none focus:border-[#1E50C3] focus:bg-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
