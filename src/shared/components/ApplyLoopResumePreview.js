import { useMemo, useState } from 'react';
import { FiCopy, FiDownload, FiPrinter, FiCheck } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import {
  formatTemplateDataToPlainText,
  normalizeTemplateData,
  parseResumeTextToTemplate,
} from '../../lib/resumes/applyloopResumeTemplate';

/**
 * Renders a client resume in ApplyLoop's exact Master Word Template format:
 * - Centered ALL CAPS bold name
 * - Centered pipe-separated contact row (blue underlined email/LinkedIn)
 * - Thick black section divider rules
 * - Underlined ALL CAPS section headings (SUMMARY, TECHNICAL SKILLS, PROFESSIONAL EXPERIENCE, EDUCATION, CERTIFICATIONS)
 * - Right-aligned locations and dates
 */
export default function ApplyLoopResumePreview({
  templateData = null,
  resumeText = '',
  clientInfo = {},
  accessToken = '',
  fileNameBase = 'ApplyLoop-Tailored-Resume',
  showToolbar = true,
  compact = false,
}) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  const data = useMemo(() => {
    if (templateData && typeof templateData === 'object' && Object.keys(templateData).length > 0) {
      return normalizeTemplateData(templateData);
    }
    return parseResumeTextToTemplate(resumeText || '', clientInfo);
  }, [templateData, resumeText, clientInfo]);

  const plainText = useMemo(
    () => (resumeText && !templateData ? resumeText : formatTemplateDataToPlainText(data)),
    [data, resumeText, templateData]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadDocx = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      let token = accessToken;
      if (!token) {
        const supabase = createClient();
        const { data: sessionData } = (await supabase?.auth?.getSession?.()) || {};
        token = sessionData?.session?.access_token || '';
      }
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/resumes/export-docx', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          templateData: data,
          fileName: fileNameBase,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not export Word document.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(fileNameBase || 'ApplyLoop-Resume').replace(/[^\w.-]+/g, '_')}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err?.message || 'Could not export Word document.');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrintPdf = () => {
    const win = window.open('', '_blank', 'width=920,height=1100');
    if (!win) return;

    const escapeHtml = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const contactParts = [
      data.email ? `<span class="link">${escapeHtml(data.email)}</span>` : '',
      data.phone ? `<span>${escapeHtml(data.phone)}</span>` : '',
      data.linkedin ? `<span class="link">${escapeHtml(data.linkedin)}</span>` : '',
      data.location ? `<span>${escapeHtml(data.location)}</span>` : '',
    ].filter(Boolean);

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(data.fullName)} - Resume</title>
  <style>
    @page { margin: 0.5in 0.6in; }
    body { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #000; font-size: 10.5pt; line-height: 1.32; margin: 0; padding: 24px 32px; }
    .name { text-align: center; font-size: 19pt; font-weight: 700; letter-spacing: 0.02em; text-transform: uppercase; margin: 0 0 4px; }
    .contact { text-align: center; font-size: 10pt; margin: 0 0 8px; }
    .contact .link { color: #1155cc; text-decoration: underline; }
    hr { border: 0; border-top: 1.6px solid #000; margin: 8px 0 10px; }
    h2 { font-size: 10.5pt; font-weight: 700; text-transform: uppercase; text-decoration: underline; margin: 0 0 6px; }
    p { margin: 0 0 6px; }
    .skill-row { margin: 0 0 5px; padding-left: 14px; text-indent: -12px; }
    .row-2col { display: flex; justify-content: space-between; gap: 16px; align-items: baseline; }
    .company { font-weight: 700; text-transform: uppercase; }
    .loc { font-weight: 700; text-align: right; white-space: nowrap; }
    .role { text-decoration: underline; }
    .dates { text-align: right; white-space: nowrap; }
    ul { margin: 4px 0 10px; padding-left: 18px; }
    li { margin-bottom: 3px; }
    .edu-block { margin-bottom: 6px; }
  </style>
</head>
<body>
  <div class="name">${escapeHtml(data.fullName)}</div>
  <div class="contact">${contactParts.join(' | ')}</div>
  <hr />
  ${data.summary ? `<h2>SUMMARY</h2><p>${escapeHtml(data.summary)}</p><hr />` : ''}
  ${
    data.skillGroups.length
      ? `<h2>TECHNICAL SKILLS</h2>${data.skillGroups
          .map(
            (g) =>
              `<div class="skill-row"><strong>● ${escapeHtml(g.category)}:</strong> ${escapeHtml(
                g.items.join(', ')
              )}</div>`
          )
          .join('')}<hr />`
      : ''
  }
  ${
    data.experience.length
      ? `<h2>PROFESSIONAL EXPERIENCE</h2>${data.experience
          .map(
            (exp) => `
            <div style="margin-bottom: 10px;">
              <div class="row-2col"><span class="company">${escapeHtml(exp.company)}</span><span class="loc">${escapeHtml(exp.location)}</span></div>
              <div class="row-2col"><span class="role">${escapeHtml(exp.title)}</span><span class="dates">${escapeHtml(exp.dates)}</span></div>
              ${exp.bullets.length ? `<ul>${exp.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
            </div>`
          )
          .join('')}<hr />`
      : ''
  }
  ${
    data.education.length
      ? `<h2>EDUCATION</h2>${data.education
          .map(
            (edu) => `
            <div class="edu-block">
              <div class="row-2col"><span class="company">${escapeHtml(edu.institution)}</span><span class="loc">${escapeHtml(edu.location)}</span></div>
              <div class="row-2col"><span><strong>${escapeHtml(edu.degree)}</strong></span><span class="dates">${escapeHtml(edu.dates)}</span></div>
            </div>`
          )
          .join('')}<hr />`
      : ''
  }
  ${
    data.certifications.length
      ? `<h2>CERTIFICATIONS</h2>${data.certifications.map((c) => `<p>${escapeHtml(c)}</p>`).join('')}`
      : ''
  }
  ${
    data.languages.length
      ? `<hr /><h2>LANGUAGES</h2><p>${escapeHtml(data.languages.join(' | '))}</p>`
      : ''
  }
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div>
      {showToolbar && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1E50C3]">
            ApplyLoop Master Word Template
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <FiCheck className="text-emerald-600" /> : <FiCopy />}
              {copied ? 'Copied' : 'Copy Text'}
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FiPrinter />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadDocx}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E50C3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A45A7] disabled:opacity-60"
            >
              <FiDownload />
              {downloading ? 'Building .docx…' : 'Download .docx'}
            </button>
          </div>
        </div>
      )}

      {downloadError && (
        <p className="mb-2 text-xs font-medium text-red-600">{downloadError}</p>
      )}

      {/* Exact ApplyLoop Master Template Document Sheet */}
      <div
        className={`mx-auto rounded-lg border border-slate-300 bg-white text-black shadow-sm ${
          compact ? 'p-5 text-[12px]' : 'p-8 sm:p-10 text-[13px]'
        }`}
        style={{
          fontFamily: 'Calibri, "Segoe UI", Arial, sans-serif',
          lineHeight: 1.38,
          maxWidth: 820,
        }}
      >
        {/* Header */}
        <div className="text-center">
          <h1
            className="font-bold uppercase tracking-wide text-black"
            style={{ fontSize: compact ? 18 : 22, margin: 0 }}
          >
            {data.fullName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[12px]">
            {data.email && (
              <span className="text-[#1155cc] underline">{data.email}</span>
            )}
            {data.email && data.phone && <span>|</span>}
            {data.phone && <span>{data.phone}</span>}
            {(data.email || data.phone) && data.linkedin && <span>|</span>}
            {data.linkedin && (
              <span className="text-[#1155cc] underline">{data.linkedin}</span>
            )}
            {(data.email || data.phone || data.linkedin) && data.location && <span>|</span>}
            {data.location && <span>{data.location}</span>}
          </div>
        </div>

        <hr className="my-2.5 border-0 border-t-2 border-black" />

        {/* Fallback when generated output has no recognizable resume sections */}
        {!data.summary &&
          data.skillGroups.length === 0 &&
          data.experience.length === 0 &&
          data.education.length === 0 &&
          String(resumeText || '').trim().length > 0 && (
            <div className="my-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-left">
              <div className="mb-1 text-xs font-bold uppercase tracking-wide text-amber-800">
                Raw Model Output (Did Not Match Saved Template Sections)
              </div>
              <pre className="m-0 whitespace-pre-wrap break-words font-sans text-[13px] text-slate-900">
                {resumeText}
              </pre>
            </div>
          )}

        {/* SUMMARY */}
        {data.summary && (
          <section>
            <h2 className="mb-1 text-[13px] font-bold uppercase underline">SUMMARY</h2>
            <p className="m-0 text-black">{data.summary}</p>
            <hr className="my-3 border-0 border-t-[1.5px] border-black" />
          </section>
        )}

        {/* TECHNICAL SKILLS */}
        {data.skillGroups.length > 0 && (
          <section>
            <h2 className="mb-1.5 text-[13px] font-bold uppercase underline">
              TECHNICAL SKILLS
            </h2>
            <div className="space-y-1.5">
              {data.skillGroups.map((group, idx) => (
                <div key={`${group.category}-${idx}`} className="pl-4 -indent-3.5">
                  <span className="font-bold">● {group.category}: </span>
                  <span>{group.items.join(', ')}</span>
                </div>
              ))}
            </div>
            <hr className="my-3 border-0 border-t-[1.5px] border-black" />
          </section>
        )}

        {/* PROFESSIONAL EXPERIENCE */}
        {data.experience.length > 0 && (
          <section>
            <h2 className="mb-1.5 text-[13px] font-bold uppercase underline">
              PROFESSIONAL EXPERIENCE
            </h2>
            <div className="space-y-3.5">
              {data.experience.map((exp, idx) => (
                <div key={`${exp.company}-${idx}`}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="font-bold uppercase">{exp.company}</span>
                    {exp.location && (
                      <span className="shrink-0 font-bold text-right">{exp.location}</span>
                    )}
                  </div>
                  {(exp.title || exp.dates) && (
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="underline">{exp.title}</span>
                      {exp.dates && (
                        <span className="shrink-0 text-right">{exp.dates}</span>
                      )}
                    </div>
                  )}
                  {exp.bullets.length > 0 && (
                    <ul className="mt-1 mb-0 list-disc space-y-0.5 pl-5">
                      {exp.bullets.map((bullet, bIdx) => (
                        <li key={bIdx}>{bullet}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            <hr className="my-3 border-0 border-t-[1.5px] border-black" />
          </section>
        )}

        {/* EDUCATION */}
        {data.education.length > 0 && (
          <section>
            <h2 className="mb-1.5 text-[13px] font-bold uppercase underline">EDUCATION</h2>
            <div className="space-y-2">
              {data.education.map((edu, idx) => (
                <div key={`${edu.institution}-${idx}`}>
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="font-bold uppercase">{edu.institution}</span>
                    {edu.location && (
                      <span className="shrink-0 font-bold text-right">{edu.location}</span>
                    )}
                  </div>
                  {(edu.degree || edu.dates) && (
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-bold">{edu.degree}</span>
                      {edu.dates && (
                        <span className="shrink-0 text-right">{edu.dates}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {data.certifications.length > 0 && (
              <hr className="my-3 border-0 border-t-[1.5px] border-black" />
            )}
          </section>
        )}

        {/* CERTIFICATIONS */}
        {data.certifications.length > 0 && (
          <section>
            <h2 className="mb-1 text-[13px] font-bold uppercase underline">
              CERTIFICATIONS
            </h2>
            <div className="space-y-0.5">
              {data.certifications.map((cert, idx) => (
                <p key={idx} className="m-0">
                  {cert}
                </p>
              ))}
            </div>
          </section>
        )}

        {/* LANGUAGES */}
        {data.languages.length > 0 && (
          <section>
            <hr className="my-3 border-0 border-t-[1.5px] border-black" />
            <h2 className="mb-1 text-[13px] font-bold uppercase underline">LANGUAGES</h2>
            <p className="m-0">{data.languages.join(' | ')}</p>
          </section>
        )}
      </div>
    </div>
  );
}
