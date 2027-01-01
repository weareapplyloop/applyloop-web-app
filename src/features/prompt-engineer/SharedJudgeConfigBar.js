import { useRef, useState } from 'react';
import {
  FiAward,
  FiChevronDown,
  FiChevronUp,
  FiCpu,
  FiFileText,
  FiRotateCcw,
  FiSliders,
  FiUpload,
  FiX,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import {
  analyzeResumeStructureAndWords,
  DEFAULT_JUDGE_SYSTEM_PROMPT,
} from '../../lib/ai/threeWayCompare';

async function getToken() {
  const supabase = createClient();
  if (!supabase) throw new Error('Supabase connection unavailable.');
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return session.access_token;
}

/**
 * Shared Evaluation Configuration Bar for BOTH Prompt Arena and Model Arena.
 * Configure once: Golden Reference Resume (Resume Worded .pdf/.docx), AI Judge Models (1-3),
 * Custom Judge System Prompt, and Pass/Fail Thresholds.
 */
export default function SharedJudgeConfigBar({
  models = [],
  jobDescription = '',
  config,
  onChange,
}) {
  const [expanded, setExpanded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileRef = useRef(null);

  const configuredModels = models.filter((m) => m.configured);
  const goldenPreview = config.goldenResumeText
    ? analyzeResumeStructureAndWords(config.goldenResumeText, jobDescription)
    : null;

  const update = (patch) => onChange({ ...config, ...patch });

  const toggleJudge = (modelId) => {
    const current = config.judgeModelIds || [];
    if (current.includes(modelId)) {
      update({ judgeModelIds: current.filter((id) => id !== modelId) });
    } else if (current.length < 3) {
      update({ judgeModelIds: [...current, modelId] });
    }
  };

  const handleUploadGolden = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append('file', file);
      if (jobDescription.trim()) formData.append('jobDescription', jobDescription);
      const res = await fetch('/api/prompt-engineer/parse-golden-resume', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not parse Golden Reference Resume.');
      update({
        goldenResumeText: payload.goldenResumeText || '',
        goldenFileName: payload.fileName || file.name,
      });
    } catch (err) {
      setUploadError(err?.message || 'Could not parse Golden Reference Resume.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* Compact Always-Visible Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-50 via-white to-blue-50/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-bold text-amber-900">
            <FiAward className="h-3.5 w-3.5 text-amber-600" />
            {config.goldenResumeText
              ? `Golden: ${config.goldenFileName || 'Pasted'}${
                  goldenPreview
                    ? ` · ATS ${goldenPreview.threeLens.atsScore} / Rec ${goldenPreview.threeLens.recruiterScore} / HM ${goldenPreview.threeLens.hiringManagerScore}`
                    : ''
                }`
              : 'No Golden Resume Uploaded'}
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 font-bold text-blue-800">
            <FiCpu className="h-3.5 w-3.5" />
            {(config.judgeModelIds || []).length} AI Judge{(config.judgeModelIds || []).length === 1 ? '' : 's'}
          </span>

          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600">
            Pass Bar: ATS ≥ {config.thresholds?.minAtsScore ?? 85} · Judge ≥ {config.thresholds?.minJudgeScore ?? 85} · Golden ±{config.thresholds?.goldenTolerancePts ?? 3}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.doc,.txt"
            onChange={handleUploadGolden}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <FiUpload className="h-3.5 w-3.5" />
            {uploading ? 'Parsing…' : config.goldenResumeText ? 'Replace Golden' : 'Upload Golden Resume'}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiSliders className="h-3.5 w-3.5" />
            Configure Judges, Prompt &amp; Rubric
            {expanded ? <FiChevronUp /> : <FiChevronDown />}
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700">
          {uploadError}
        </div>
      )}

      {/* Expanded Configuration Drawer */}
      {expanded && (
        <div className="space-y-4 border-t border-slate-200 p-5">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Golden Reference Box */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-900 inline-flex items-center gap-1.5">
                  <FiFileText className="h-3.5 w-3.5" />
                  Golden Reference Resume (e.g., Resume Worded 90+)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={config.goldenExternalScore ?? ''}
                    onChange={(e) => update({ goldenExternalScore: e.target.value })}
                    placeholder="RW Score (e.g. 92)"
                    className="h-8 w-32 rounded-lg border border-amber-300 bg-amber-50/50 px-2.5 text-xs font-semibold text-amber-950"
                  />
                  {config.goldenResumeText && (
                    <button
                      type="button"
                      onClick={() =>
                        update({ goldenResumeText: '', goldenFileName: '', goldenExternalScore: '' })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:text-rose-600"
                      title="Clear Golden Resume"
                    >
                      <FiX className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={5}
                value={config.goldenResumeText || ''}
                onChange={(e) => update({ goldenResumeText: e.target.value })}
                placeholder="Upload a Golden Reference Resume (.pdf / .docx / .txt) above or paste text here. Shared across both Prompt Arena and Model Arena."
                className="w-full rounded-xl border border-amber-200 bg-amber-50/20 p-3 font-mono text-xs text-slate-900 outline-none focus:border-amber-500 focus:bg-white"
              />

              {goldenPreview && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200/80 bg-amber-50/50 px-3 py-1.5 text-[11px] font-semibold text-amber-950">
                  <span>Golden 3-Lens: ATS {goldenPreview.threeLens.atsScore} · Rec {goldenPreview.threeLens.recruiterScore} · HM {goldenPreview.threeLens.hiringManagerScore}</span>
                  <span>·</span>
                  <span>{goldenPreview.wordCount} words · {goldenPreview.bulletCount} bullets · Format {goldenPreview.formattingScore}/100</span>
                </div>
              )}
            </div>

            {/* Judge Models + Custom Judge Prompt */}
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <FiCpu className="h-3.5 w-3.5 text-blue-600" />
                    AI Judge Panel Models (Select 1–3)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {(config.judgeModelIds || []).length} / 3 active
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {configuredModels.length === 0 ? (
                    <span className="text-xs text-amber-700">
                      Configure models in Models &amp; APIs to enable AI Judges.
                    </span>
                  ) : (
                    configuredModels.map((m) => {
                      const active = (config.judgeModelIds || []).includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleJudge(m.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                            active
                              ? 'border-[#1E50C3] bg-blue-50 text-[#1E50C3]'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${active ? 'bg-[#1E50C3]' : 'bg-slate-300'}`} />
                          {m.label || m.id}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    AI Judge System Prompt (Configurable)
                  </span>
                  <button
                    type="button"
                    onClick={() => update({ customJudgePrompt: DEFAULT_JUDGE_SYSTEM_PROMPT })}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                  >
                    <FiRotateCcw className="h-3 w-3" />
                    Reset Default
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={config.customJudgePrompt ?? DEFAULT_JUDGE_SYSTEM_PROMPT}
                  onChange={(e) => update({ customJudgePrompt: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-2.5 text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>
          </div>

          {/* Threshold Controls */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
            <span className="font-bold text-slate-700">Pass / Fail Gates:</span>
            <span className="text-slate-600">Zero Fabrications (Hard Gate)</span>
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <span>Min ATS:</span>
              <input
                type="number"
                min={50}
                max={100}
                value={config.thresholds?.minAtsScore ?? 85}
                onChange={(e) =>
                  update({
                    thresholds: {
                      ...config.thresholds,
                      minAtsScore: Number(e.target.value || 85),
                    },
                  })
                }
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <span>Min Judge Score:</span>
              <input
                type="number"
                min={50}
                max={100}
                value={config.thresholds?.minJudgeScore ?? 85}
                onChange={(e) =>
                  update({
                    thresholds: {
                      ...config.thresholds,
                      minJudgeScore: Number(e.target.value || 85),
                    },
                  })
                }
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <span>Golden Tolerance (±pts):</span>
              <input
                type="number"
                min={0}
                max={15}
                value={config.thresholds?.goldenTolerancePts ?? 3}
                onChange={(e) =>
                  update({
                    thresholds: {
                      ...config.thresholds,
                      goldenTolerancePts: Number(e.target.value || 0),
                    },
                  })
                }
                className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold"
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
