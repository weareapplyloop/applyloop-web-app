import { useEffect, useMemo, useState } from 'react';
import {
  FiCheck,
  FiCopy,
  FiDownload,
  FiEdit3,
  FiPlus,
  FiPrinter,
  FiRotateCcw,
  FiSave,
  FiTrash2,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import {
  formatTemplateDataToPlainText,
  normalizeTemplateData,
  parseResumeTextToTemplate,
} from '../../lib/resumes/applyloopResumeTemplate';

/**
 * Renders a client resume in ApplyLoop's exact Master Word Template format
 * WITH built-in live editing (Structured Fields + Quick Raw Text editor).
 * Every edit updates the live preview, Copy Text, Print/PDF, and Download .docx immediately.
 */
export default function ApplyLoopResumePreview({
  templateData = null,
  resumeText = '',
  clientInfo = {},
  accessToken = '',
  fileNameBase = 'ApplyLoop-Tailored-Resume',
  showToolbar = true,
  compact = false,
  editable = true,
  onChange = null,
  onSave = null,
}) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  // Editing state
  const [isEditing, setIsEditing] = useState(false);
  const [editorMode, setEditorMode] = useState('structured'); // 'structured' | 'raw'
  const [editedData, setEditedData] = useState(null);
  const [rawDraft, setRawDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  const sourceData = useMemo(() => {
    if (templateData && typeof templateData === 'object' && Object.keys(templateData).length > 0) {
      return normalizeTemplateData(templateData);
    }
    return parseResumeTextToTemplate(resumeText || '', clientInfo);
  }, [templateData, resumeText, clientInfo]);

  // Reset local edits when the underlying source resume changes
  useEffect(() => {
    setEditedData(null);
    setRawDraft('');
    setSaveMessage('');
  }, [resumeText, templateData]);

  const data = editedData || sourceData;
  const hasEdits = Boolean(editedData);

  const plainText = useMemo(() => {
    if (hasEdits) return formatTemplateDataToPlainText(data);
    return resumeText && !templateData ? resumeText : formatTemplateDataToPlainText(data);
  }, [data, hasEdits, resumeText, templateData]);

  const commitEditedData = (nextRaw) => {
    const normalized = normalizeTemplateData(nextRaw);
    setEditedData(normalized);
    setSaveMessage('');
    if (typeof onChange === 'function') {
      onChange({
        templateData: normalized,
        resumeText: formatTemplateDataToPlainText(normalized),
      });
    }
  };

  const handleToggleEdit = () => {
    if (!isEditing) {
      const current = editedData || sourceData;
      setEditedData(current);
      setRawDraft(formatTemplateDataToPlainText(current));
      setIsEditing(true);
    } else {
      if (editorMode === 'raw' && rawDraft.trim()) {
        commitEditedData(parseResumeTextToTemplate(rawDraft, clientInfo));
      }
      setIsEditing(false);
    }
  };

  const handleSwitchEditorMode = (nextMode) => {
    if (nextMode === editorMode) return;
    if (nextMode === 'raw') {
      setRawDraft(formatTemplateDataToPlainText(data));
    } else if (rawDraft.trim()) {
      commitEditedData(parseResumeTextToTemplate(rawDraft, clientInfo));
    }
    setEditorMode(nextMode);
  };

  const handleResetEdits = () => {
    setEditedData(null);
    setRawDraft(formatTemplateDataToPlainText(sourceData));
    setSaveMessage('');
    if (typeof onChange === 'function') {
      onChange({
        templateData: sourceData,
        resumeText: formatTemplateDataToPlainText(sourceData),
      });
    }
  };

  const handleSaveEdits = async () => {
    if (typeof onSave !== 'function') return;
    const latestData =
      editorMode === 'raw' && rawDraft.trim()
        ? normalizeTemplateData(parseResumeTextToTemplate(rawDraft, clientInfo))
        : data;
    setEditedData(latestData);
    setSaving(true);
    setSaveMessage('');
    try {
      await onSave({
        templateData: latestData,
        resumeText: formatTemplateDataToPlainText(latestData),
      });
      setSaveMessage('Resume changes saved.');
    } catch (err) {
      setDownloadError(err?.message || 'Could not save resume changes.');
    } finally {
      setSaving(false);
    }
  };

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
          .join('')}${data.certifications.length ? '<hr />' : ''}`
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

  // Field update helpers for Structured Editor
  const updateTopField = (field, value) => {
    commitEditedData({ ...data, [field]: value });
  };

  const updateSkillGroup = (idx, patch) => {
    const next = data.skillGroups.map((g, i) => (i === idx ? { ...g, ...patch } : g));
    commitEditedData({ ...data, skillGroups: next });
  };

  const addSkillGroup = () => {
    commitEditedData({
      ...data,
      skillGroups: [...data.skillGroups, { category: 'New Category', items: ['Skill 1'] }],
    });
  };

  const removeSkillGroup = (idx) => {
    commitEditedData({
      ...data,
      skillGroups: data.skillGroups.filter((_, i) => i !== idx),
    });
  };

  const updateExperience = (idx, patch) => {
    const next = data.experience.map((exp, i) => (i === idx ? { ...exp, ...patch } : exp));
    commitEditedData({ ...data, experience: next });
  };

  const addExperience = () => {
    commitEditedData({
      ...data,
      experience: [
        ...data.experience,
        { company: 'Company Name', location: 'City, ST', title: 'Job Title', dates: 'Month Year – Present', bullets: ['Quantified achievement bullet'] },
      ],
    });
  };

  const removeExperience = (idx) => {
    commitEditedData({
      ...data,
      experience: data.experience.filter((_, i) => i !== idx),
    });
  };

  const updateBullet = (expIdx, bulletIdx, value) => {
    const exp = data.experience[expIdx];
    const nextBullets = exp.bullets.map((b, i) => (i === bulletIdx ? value : b));
    updateExperience(expIdx, { bullets: nextBullets });
  };

  const addBullet = (expIdx) => {
    const exp = data.experience[expIdx];
    updateExperience(expIdx, { bullets: [...exp.bullets, 'New achievement bullet'] });
  };

  const removeBullet = (expIdx, bulletIdx) => {
    const exp = data.experience[expIdx];
    updateExperience(expIdx, { bullets: exp.bullets.filter((_, i) => i !== bulletIdx) });
  };

  const updateEducation = (idx, patch) => {
    const next = data.education.map((edu, i) => (i === idx ? { ...edu, ...patch } : edu));
    commitEditedData({ ...data, education: next });
  };

  const addEducation = () => {
    commitEditedData({
      ...data,
      education: [
        ...data.education,
        { institution: 'University Name', location: 'City, ST', degree: 'Degree Title', dates: '' },
      ],
    });
  };

  const removeEducation = (idx) => {
    commitEditedData({
      ...data,
      education: data.education.filter((_, i) => i !== idx),
    });
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1E50C3] focus:outline-none';

  return (
    <div>
      {showToolbar && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1E50C3]">
              ApplyLoop Master Word Template
            </span>
            {hasEdits && (
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
                Edited
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <button
                type="button"
                onClick={handleToggleEdit}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  isEditing
                    ? 'border-[#1E50C3] bg-blue-50 text-[#1E50C3]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FiEdit3 />
                {isEditing ? 'Done Editing' : 'Edit Resume'}
              </button>
            )}
            {hasEdits && (
              <button
                type="button"
                onClick={handleResetEdits}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <FiRotateCcw />
                Reset
              </button>
            )}
            {hasEdits && typeof onSave === 'function' && (
              <button
                type="button"
                onClick={handleSaveEdits}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <FiSave />
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            )}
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
      {saveMessage && (
        <p className="mb-2 text-xs font-semibold text-emerald-700">{saveMessage}</p>
      )}

      {/* Interactive Resume Editor Panel */}
      {isEditing && (
        <div className="mb-5 rounded-xl border border-blue-200 bg-slate-50 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="m-0 text-sm font-bold text-slate-900">Edit Resume Content</h3>
              <p className="m-0 mt-0.5 text-xs text-slate-500">
                Changes immediately update the ApplyLoop template preview, PDF export, and Word (.docx) download.
              </p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => handleSwitchEditorMode('structured')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  editorMode === 'structured'
                    ? 'bg-[#1E50C3] text-white'
                    : 'border border-slate-200 bg-white text-slate-700'
                }`}
              >
                Structured Fields
              </button>
              <button
                type="button"
                onClick={() => handleSwitchEditorMode('raw')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  editorMode === 'raw'
                    ? 'bg-[#1E50C3] text-white'
                    : 'border border-slate-200 bg-white text-slate-700'
                }`}
              >
                Quick Raw Text
              </button>
            </div>
          </div>

          {editorMode === 'raw' ? (
            <div className="space-y-2">
              <textarea
                value={rawDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setRawDraft(val);
                  commitEditedData(parseResumeTextToTemplate(val, clientInfo));
                }}
                rows={18}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-[#1E50C3] focus:outline-none"
              />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Contact Header */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  Header &amp; Contact Information
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-600">Full Name</span>
                    <input value={data.fullName} onChange={(e) => updateTopField('fullName', e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-600">Email</span>
                    <input value={data.email} onChange={(e) => updateTopField('email', e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-600">Phone</span>
                    <input value={data.phone} onChange={(e) => updateTopField('phone', e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-600">LinkedIn</span>
                    <input value={data.linkedin} onChange={(e) => updateTopField('linkedin', e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="block text-[11px] font-semibold text-slate-600">Location</span>
                    <input value={data.location} onChange={(e) => updateTopField('location', e.target.value)} className={inputCls} />
                  </label>
                </div>
              </div>

              {/* Summary */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-700">
                  Summary
                </span>
                <textarea
                  rows={3}
                  value={data.summary}
                  onChange={(e) => updateTopField('summary', e.target.value)}
                  className={inputCls}
                />
              </div>

              {/* Technical Skills */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Technical Skills
                  </span>
                  <button
                    type="button"
                    onClick={addSkillGroup}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E50C3]"
                  >
                    <FiPlus /> Add Skill Group
                  </button>
                </div>
                <div className="space-y-2">
                  {data.skillGroups.map((group, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[200px_1fr_auto] items-center">
                      <input
                        value={group.category}
                        placeholder="Category"
                        onChange={(e) => updateSkillGroup(idx, { category: e.target.value })}
                        className={inputCls}
                      />
                      <input
                        value={group.items.join(', ')}
                        placeholder="Comma-separated skills"
                        onChange={(e) =>
                          updateSkillGroup(idx, {
                            items: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() => removeSkillGroup(idx)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600"
                        title="Remove skill group"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Professional Experience */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Professional Experience
                  </span>
                  <button
                    type="button"
                    onClick={addExperience}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E50C3]"
                  >
                    <FiPlus /> Add Role
                  </button>
                </div>
                <div className="space-y-4">
                  {data.experience.map((exp, expIdx) => (
                    <div key={expIdx} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-600">Role #{expIdx + 1}</span>
                        <button
                          type="button"
                          onClick={() => removeExperience(expIdx)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          <FiTrash2 size={12} /> Remove Role
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          value={exp.company}
                          placeholder="Company Name"
                          onChange={(e) => updateExperience(expIdx, { company: e.target.value })}
                          className={inputCls}
                        />
                        <input
                          value={exp.location}
                          placeholder="Location (e.g. Conshohocken, PA (Remote))"
                          onChange={(e) => updateExperience(expIdx, { location: e.target.value })}
                          className={inputCls}
                        />
                        <input
                          value={exp.title}
                          placeholder="Job Title"
                          onChange={(e) => updateExperience(expIdx, { title: e.target.value })}
                          className={inputCls}
                        />
                        <input
                          value={exp.dates}
                          placeholder="Dates (e.g. August 2025 – Present)"
                          onChange={(e) => updateExperience(expIdx, { dates: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-600">Achievement Bullets</span>
                          <button
                            type="button"
                            onClick={() => addBullet(expIdx)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E50C3] hover:underline"
                          >
                            <FiPlus size={12} /> Add Bullet
                          </button>
                        </div>
                        {exp.bullets.map((bullet, bIdx) => (
                          <div key={bIdx} className="flex items-start gap-2">
                            <textarea
                              rows={2}
                              value={bullet}
                              onChange={(e) => updateBullet(expIdx, bIdx, e.target.value)}
                              className={inputCls}
                            />
                            <button
                              type="button"
                              onClick={() => removeBullet(expIdx, bIdx)}
                              className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600"
                              title="Remove bullet"
                            >
                              <FiTrash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Education */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Education
                  </span>
                  <button
                    type="button"
                    onClick={addEducation}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E50C3]"
                  >
                    <FiPlus /> Add Education
                  </button>
                </div>
                <div className="space-y-2.5">
                  {data.education.map((edu, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_130px_auto] items-center">
                      <input
                        value={edu.institution}
                        placeholder="Institution"
                        onChange={(e) => updateEducation(idx, { institution: e.target.value })}
                        className={inputCls}
                      />
                      <input
                        value={edu.degree}
                        placeholder="Degree"
                        onChange={(e) => updateEducation(idx, { degree: e.target.value })}
                        className={inputCls}
                      />
                      <input
                        value={edu.location}
                        placeholder="Location"
                        onChange={(e) => updateEducation(idx, { location: e.target.value })}
                        className={inputCls}
                      />
                      <input
                        value={edu.dates}
                        placeholder="Dates"
                        onChange={(e) => updateEducation(idx, { dates: e.target.value })}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() => removeEducation(idx)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600"
                        title="Remove education"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Certifications */}
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-700">
                  Certifications (one per line — leave blank to omit section)
                </span>
                <textarea
                  rows={2}
                  value={data.certifications.join('\n')}
                  onChange={(e) =>
                    updateTopField(
                      'certifications',
                      e.target.value
                        .split(/\r?\n/)
                        .map((s) => s.trim())
                        .filter(Boolean)
                    )
                  }
                  placeholder="Optional: AWS Certified Solutions Architect"
                  className={inputCls}
                />
              </div>
            </div>
          )}
        </div>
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
