import { useEffect, useMemo, useState } from 'react';
import {
  FiDownload,
  FiExternalLink,
  FiEye,
  FiFileText,
  FiRefreshCw,
  FiSearch,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplyLoopResumePreview from './ApplyLoopResumePreview';

async function getSessionToken() {
  const supabase = createClient();
  if (!supabase) return '';
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || '';
}

/**
 * Shared Client Resumes Directory Panel — gives Owner, Chief Applicant,
 * Team Auditor, Chief Auditor, Operations, Linker, Prompt Engineer, and Admin
 * one-click access to every client's Tailored Resume Link, Template Preview (.docx),
 * and Original Resume.
 */
export default function ClientTailoredResumesPanel({
  title = 'Client Tailored & Original Resumes',
  subtitle = 'Direct access to every client’s tailored resume link, ApplyLoop template preview, and original resume.',
  compact = false,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [previewItem, setPreviewItem] = useState(null);
  const [accessToken, setAccessToken] = useState('');

  const loadResumes = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getSessionToken();
      setAccessToken(token);
      if (!token) throw new Error('Session expired.');
      const res = await fetch('/api/clients/resumes', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load client resumes.');
      setItems(data.clients || []);
    } catch (err) {
      setError(err?.message || 'Could not load client resumes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResumes();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.clientName.toLowerCase().includes(q) ||
        item.clientEmail.toLowerCase().includes(q)
    );
  }, [items, search]);

  return (
    <section
      className={`rounded-2xl border border-slate-200 bg-white shadow-sm ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <FiFileText className="text-[#1E50C3]" />
            {title}
          </h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client…"
              className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-700 outline-none focus:border-[#1E50C3]"
            />
          </div>
          <button
            type="button"
            onClick={loadResumes}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiRefreshCw className={loading ? 'animate-spin' : ''} size={12} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="mt-3 text-xs font-medium text-red-600">{error}</p>
      )}

      {loading ? (
        <p className="mt-4 text-xs text-slate-500">Loading client resumes…</p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500">No client resumes match your filter.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">Client</th>
                <th className="py-2 pr-3">Tailored Resume</th>
                <th className="py-2 pr-3">Original Resume</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => (
                <tr key={item.clientId}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-900">{item.clientName}</div>
                    <div className="text-[11px] text-slate-500">{item.clientEmail}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    {item.tailoredResume.hasResume ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        {item.tailoredResume.externalUrl ? 'Link Ready' : 'Template Ready'}
                      </span>
                    ) : (
                      <span className="text-slate-400">Not added yet</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {item.originalResume.hasResume ? (
                      <span className="text-slate-700">
                        {item.originalResume.filename || 'Uploaded'}
                      </span>
                    ) : (
                      <span className="text-slate-400">None</span>
                    )}
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {item.tailoredResume.externalUrl && (
                        <a
                          href={item.tailoredResume.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1E50C3] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1A45A7]"
                        >
                          <FiExternalLink size={11} /> Tailored Link
                        </a>
                      )}
                      {item.tailoredResume.hasTemplatePreview && (
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E50C3] hover:bg-blue-100"
                        >
                          <FiEye size={11} /> Preview
                        </button>
                      )}
                      {item.tailoredResume.fileUrl && !item.tailoredResume.externalUrl && (
                        <a
                          href={item.tailoredResume.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <FiDownload size={11} /> Tailored File
                        </a>
                      )}
                      {item.originalResume.url && (
                        <a
                          href={item.originalResume.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <FiDownload size={11} /> Original
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {previewItem && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {previewItem.clientName} — Tailored Resume
                </h3>
                {previewItem.tailoredResume.externalUrl && (
                  <a
                    href={previewItem.tailoredResume.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[#1E50C3] hover:underline"
                  >
                    <FiExternalLink size={12} /> Open Tailored Resume Link
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close preview"
              >
                <FiX size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-slate-50 p-5">
              <ApplyLoopResumePreview
                templateData={previewItem.tailoredResume.templateData}
                resumeText={previewItem.tailoredResume.resumeText}
                clientInfo={{
                  fullName: previewItem.clientName,
                  email: previewItem.clientEmail,
                  phone: previewItem.clientPhone,
                }}
                accessToken={accessToken}
                fileNameBase={`${previewItem.clientName}-Tailored-Resume`}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
