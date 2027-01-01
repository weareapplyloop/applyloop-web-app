import { useEffect, useMemo, useState } from 'react';
import {
  FiAlertTriangle,
  FiAward,
  FiCheckCircle,
  FiCpu,
  FiFileText,
  FiLayers,
  FiPlay,
  FiRefreshCw,
  FiThumbsDown,
  FiThumbsUp,
  FiUser,
  FiXCircle,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplyLoopResumePreview from '../../shared/components/ApplyLoopResumePreview';
import AiRunProgressBanner from '../../shared/components/AiRunProgressBanner';

async function apiRequest(path, options = {}) {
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
  if (!res.ok) throw new Error(payload.error || 'Prompt Arena request failed.');
  return payload;
}

function DeltaTag({ value, suffix = '' }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  const n = Number(value);
  const cls =
    n > 0
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : n < 0
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-slate-50 text-slate-600 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${cls}`}>
      {n > 0 ? `+${n}` : n}
      {suffix}
    </span>
  );
}

function ScoreBadge({ value }) {
  const n = Number(value || 0);
  const cls =
    n >= 85
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : n >= 70
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-rose-50 text-rose-700 border-rose-200';
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${cls}`}>
      {n}/100
    </span>
  );
}

export default function PromptArenaPanel({
  prompts = [],
  models = [],
  clients = [],
  judgeConfig,
  onJobDescriptionChange,
  onPromptsChanged,
  onSwitchToSingleLifecycle,
}) {
  const allVersions = useMemo(() => {
    const out = [];
    prompts.forEach((p) => {
      const list = Array.isArray(p.versions) && p.versions.length > 0
        ? p.versions
        : p.latestVersion
          ? [p.latestVersion]
          : [];
      list.forEach((v) => {
        out.push({
          id: v.id,
          templateId: p.id,
          templateName: p.name,
          scope: p.scope,
          versionNumber: v.versionNumber,
          status: v.status,
          isActive: p.activeDeployment?.versionId === v.id,
          label: `[${p.scope.toUpperCase()}] ${p.name} — v${v.versionNumber}${
            p.activeDeployment?.versionId === v.id ? ' (Active)' : ` (${v.status})`
          }`,
        });
      });
    });
    return out;
  }, [prompts]);

  const configuredModels = useMemo(() => models.filter((m) => m.configured), [models]);

  const [oldPromptVersionId, setOldPromptVersionId] = useState('');
  const [newPromptVersionId, setNewPromptVersionId] = useState('');
  const [fixedModelId, setFixedModelId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [resumeSourceType, setResumeSourceType] = useState('tailored');
  const [loadingClient, setLoadingClient] = useState(false);
  const [clientNotice, setClientNotice] = useState('');
  const [clientContext, setClientContext] = useState({});

  const [company, setCompany] = useState('');
  const [position, setPosition] = useState('');
  const [location, setLocation] = useState('');
  const [sourceResumeText, setSourceResumeText] = useState('');
  const [jobDescription, setJobDescription] = useState('');

  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [previewMode, setPreviewMode] = useState('formatted'); // 'formatted' | 'raw'
  const [decisionBusy, setDecisionBusy] = useState('');
  const [decisionMessage, setDecisionMessage] = useState('');

  // Auto-select Old (Active) vs New (Latest) prompt versions and a default fixed model
  useEffect(() => {
    if (allVersions.length === 0) return;
    if (!oldPromptVersionId) {
      const active = allVersions.find((v) => v.isActive) || allVersions[1] || allVersions[0];
      if (active) setOldPromptVersionId(active.id);
    }
    if (!newPromptVersionId) {
      const latestDifferent =
        allVersions.find((v) => !v.isActive) || allVersions[0];
      if (latestDifferent) setNewPromptVersionId(latestDifferent.id);
    }
  }, [allVersions, oldPromptVersionId, newPromptVersionId]);

  useEffect(() => {
    if (fixedModelId || models.length === 0) return;
    const textConfigured = configuredModels.filter((m) => !/vision/i.test(m.id));
    const pick = textConfigured[0] || configuredModels[0] || models[0];
    if (pick) setFixedModelId(pick.id);
  }, [models, configuredModels, fixedModelId]);

  const handleLoadClient = async (cid = selectedClientId, source = resumeSourceType) => {
    if (!cid) return;
    setLoadingClient(true);
    setClientNotice('');
    setError('');
    try {
      const data = await apiRequest(
        `/api/prompt-engineer/clients/${encodeURIComponent(cid)}/resume?source=${encodeURIComponent(source)}`
      );
      if (data.resumeText) {
        setSourceResumeText(data.resumeText);
        setClientContext(data.clientContext || {});
        setClientNotice(
          `Loaded ${data.clientName}'s ${
            data.sourceUsed === 'tailored' ? 'Tailored Resume' : 'Original Resume'
          } (${data.resumeText.length.toLocaleString()} chars).`
        );
      } else {
        setClientNotice(`No readable resume text found for ${data.clientName}. Paste resume below.`);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load client resume.');
    } finally {
      setLoadingClient(false);
    }
  };

  const handleRunArena = async ({ reuseGenerated = false } = {}) => {
    setError('');
    setDecisionMessage('');
    if (!fixedModelId) {
      setError('Select a fixed AI Model to generate the Old & New Prompt outputs.');
      return;
    }
    if (!oldPromptVersionId || !newPromptVersionId) {
      setError('Select both an Old / Baseline Prompt version and a New / Candidate Prompt version.');
      return;
    }
    if (sourceResumeText.trim().length < 40) {
      setError('Load a Client resume or paste a Source Resume (at least 40 characters).');
      return;
    }
    if (jobDescription.trim().length < 40) {
      setError('Paste a target Job Description (at least 40 characters).');
      return;
    }

    setRunning(true);
    try {
      const payload = await apiRequest('/api/prompt-engineer/prompt-arena', {
        method: 'POST',
        body: JSON.stringify({
          oldPromptVersionId,
          newPromptVersionId,
          modelId: fixedModelId,
          sourceResumeText,
          jobDescription,
          company,
          position,
          location,
          clientId: selectedClientId || null,
          clientContext,
          goldenResumeText: judgeConfig?.goldenResumeText || '',
          goldenExternalScore: judgeConfig?.goldenExternalScore ?? null,
          oldResumeText: reuseGenerated ? result?.oldPrompt?.resumeText || '' : '',
          newResumeText: reuseGenerated ? result?.newPrompt?.resumeText || '' : '',
          judgeModelIds: judgeConfig?.judgeModelIds || [],
          customJudgePrompt: judgeConfig?.customJudgePrompt || '',
          thresholds: judgeConfig?.thresholds || {},
        }),
      });
      setResult(payload);
    } catch (err) {
      setError(err?.message || 'Prompt Arena run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handlePromptDecision = async (winner) => {
    const versionId = winner === 'new' ? newPromptVersionId : oldPromptVersionId;
    if (!versionId) return;
    setDecisionBusy(winner);
    setError('');
    setDecisionMessage('');
    try {
      await apiRequest(`/api/prompt-engineer/prompts/${encodeURIComponent(versionId)}/activate`, {
        method: 'POST',
        body: JSON.stringify({
          approveIfNeeded: true,
          modelId: fixedModelId || undefined,
        }),
      });
      const chosenLabel = allVersions.find((v) => v.id === versionId)?.label || 'Selected Prompt';
      setDecisionMessage(
        winner === 'new'
          ? `Approved & Deployed NEW Prompt: ${chosenLabel}`
          : `Kept OLD Prompt active (New Prompt disapproved): ${chosenLabel}`
      );
      if (typeof onPromptsChanged === 'function') onPromptsChanged();
    } catch (err) {
      setError(err?.message || 'Unable to apply prompt deployment decision.');
    } finally {
      setDecisionBusy('');
    }
  };

  const threeWay = result?.threeWay || null;
  const consensus = result?.consensus || null;
  const aiJudges = result?.aiJudges || [];

  return (
    <div className="space-y-5">
      {/* Setup Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Prompt Arena — Old Prompt vs. New Prompt vs. Golden Reference
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Hold the AI Model fixed, generate tailored resumes from both the <strong>Old Prompt</strong> and <strong>New Prompt</strong>, compare all 3 resumes (Golden ↔ Old ↔ New) on 3-Lens scores, wording, and formatting, and let your AI Judges vote &amp; diagnose the prompts.
            </p>
          </div>
          {typeof onSwitchToSingleLifecycle === 'function' && (
            <button
              type="button"
              onClick={onSwitchToSingleLifecycle}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Single-Version Test History
            </button>
          )}
        </div>

        {/* Prompt A (Old), Prompt B (New), Fixed Model */}
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-700">
              Old / Baseline Prompt
            </span>
            <select
              value={oldPromptVersionId}
              onChange={(e) => setOldPromptVersionId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="">Select baseline prompt...</option>
              {allVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-blue-700">
              New / Candidate Prompt
            </span>
            <select
              value={newPromptVersionId}
              onChange={(e) => setNewPromptVersionId(e.target.value)}
              className="h-10 w-full rounded-xl border border-blue-300 bg-blue-50/30 px-3 text-xs font-semibold text-slate-900"
            >
              <option value="">Select new prompt...</option>
              {allVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-slate-700">
              Fixed AI Model (Held Constant)
            </span>
            <select
              value={fixedModelId}
              onChange={(e) => setFixedModelId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="">Select AI model...</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.providerLabel ? `${m.providerLabel} · ` : ''}
                  {m.label || m.id}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Client Loader + Role Metadata */}
        <div className="grid gap-3 md:grid-cols-12 items-end">
          <label className="block md:col-span-4">
            <span className="mb-1 block text-xs font-semibold text-slate-700 inline-flex items-center gap-1">
              <FiUser className="h-3.5 w-3.5" />
              Load Client Resume (Optional)
            </span>
            <div className="flex gap-2">
              <select
                value={selectedClientId}
                onChange={(e) => {
                  setSelectedClientId(e.target.value);
                  if (e.target.value) handleLoadClient(e.target.value, resumeSourceType);
                }}
                className="h-10 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
              >
                <option value="">Paste manually or pick client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName || c.name}
                  </option>
                ))}
              </select>
              <select
                value={resumeSourceType}
                onChange={(e) => {
                  setResumeSourceType(e.target.value);
                  if (selectedClientId) handleLoadClient(selectedClientId, e.target.value);
                }}
                className="h-10 w-28 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
              >
                <option value="tailored">Tailored</option>
                <option value="original">Original</option>
              </select>
            </div>
          </label>

          <label className="block md:col-span-3">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Company</span>
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="e.g. Dana"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs text-slate-900"
            />
          </label>
          <label className="block md:col-span-3">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Target Role</span>
            <input
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              placeholder="e.g. Cybersecurity Engineer"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs text-slate-900"
            />
          </label>
          <label className="block md:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Location</span>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Hybrid"
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs text-slate-900"
            />
          </label>
        </div>

        {clientNotice && (
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800">
            {loadingClient ? 'Loading client resume…' : clientNotice}
          </p>
        )}

        {/* Source Resume & JD */}
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Source Resume (Ground Truth Input)</span>
              <span className="font-normal text-slate-400">{sourceResumeText.length.toLocaleString()} chars</span>
            </span>
            <textarea
              rows={6}
              value={sourceResumeText}
              onChange={(e) => setSourceResumeText(e.target.value)}
              placeholder="Select a Client above or paste the candidate's source resume..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>

          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Target Job Description</span>
              <span className="font-normal text-slate-400">{jobDescription.length.toLocaleString()} chars</span>
            </span>
            <textarea
              rows={6}
              value={jobDescription}
              onChange={(e) => {
                setJobDescription(e.target.value);
                onJobDescriptionChange?.(e.target.value);
              }}
              placeholder="Paste the full target Job Description..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>
        </div>

        <AiRunProgressBanner
          active={running}
          title="Running 3-Way Prompt Arena (Old vs. New vs. Golden) & Multi-AI Judge Diagnosis"
          modelLabels={[fixedModelId, ...(judgeConfig?.judgeModelIds || [])].filter(Boolean)}
        />

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}
        {decisionMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            {decisionMessage}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Uses shared Golden Resume ({judgeConfig?.goldenResumeText ? 'Loaded ✓' : 'Optional — upload above'}) + {(judgeConfig?.judgeModelIds || []).length} configured AI Judge{(judgeConfig?.judgeModelIds || []).length === 1 ? '' : 's'}.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {result?.oldPrompt?.resumeText && result?.newPrompt?.resumeText && (
              <button
                type="button"
                disabled={running}
                onClick={() => handleRunArena({ reuseGenerated: true })}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FiRefreshCw className="h-3.5 w-3.5" />
                Re-Judge Existing Outputs
              </button>
            )}
            <button
              type="button"
              disabled={running}
              onClick={() => handleRunArena({ reuseGenerated: false })}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1E50C3] px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
            >
              <FiPlay className="h-4 w-4" />
              {running ? 'Generating & Judging…' : 'Run 3-Way Comparison & Judge Vote'}
            </button>
          </div>
        </div>
      </section>

      {/* RESULTS SECTION */}
      {result && threeWay && consensus && (
        <div className="space-y-5">
          {/* Consensus Verdict & 1-Click Approval Banner */}
          <section
            className={`rounded-2xl border p-5 shadow-xs ${
              consensus.consensusDecision === 'APPROVE_NEW_PROMPT'
                ? 'border-emerald-300 bg-emerald-50/70'
                : consensus.consensusDecision === 'KEEP_OLD_PROMPT'
                  ? 'border-amber-300 bg-amber-50/70'
                  : 'border-rose-300 bg-rose-50/70'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${
                    consensus.consensusDecision === 'APPROVE_NEW_PROMPT'
                      ? 'bg-emerald-600'
                      : consensus.consensusDecision === 'KEEP_OLD_PROMPT'
                        ? 'bg-amber-600'
                        : 'bg-rose-600'
                  }`}
                >
                  {consensus.consensusDecision === 'APPROVE_NEW_PROMPT' ? (
                    <FiCheckCircle className="h-6 w-6" />
                  ) : consensus.consensusDecision === 'KEEP_OLD_PROMPT' ? (
                    <FiAlertTriangle className="h-6 w-6" />
                  ) : (
                    <FiXCircle className="h-6 w-6" />
                  )}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-extrabold text-slate-950">
                      {consensus.consensusHeadline}
                    </h3>
                    {consensus.votes.totalJudges > 0 && (
                      <span className="rounded-full bg-white px-3 py-0.5 text-xs font-bold text-slate-800 shadow-2xs">
                        Votes — New: {consensus.votes.newPrompt} · Old: {consensus.votes.oldPrompt} · Neither: {consensus.votes.neither}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-700">{consensus.consensusReason}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(decisionBusy)}
                  onClick={() => handlePromptDecision('new')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <FiThumbsUp className="h-3.5 w-3.5" />
                  {decisionBusy === 'new' ? 'Deploying…' : 'Approve & Deploy New Prompt'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(decisionBusy)}
                  onClick={() => handlePromptDecision('old')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FiThumbsDown className="h-3.5 w-3.5" />
                  {decisionBusy === 'old' ? 'Keeping…' : 'Keep Old Prompt (Disapprove New)'}
                </button>
              </div>
            </div>
          </section>

          {/* 3-Way Resume-to-Resume-to-Resume Comparison Matrix (Words, Formatting, 3-Lens) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-950">
                Resume-to-Resume-to-Resume Comparison (3-Lens Scores, Words &amp; Formatting)
              </h3>
              <p className="text-xs text-slate-500">
                Direct structural and ATS benchmark across Golden Reference, Old Prompt output, and New Prompt output.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-4 pr-3">Metric</th>
                    <th className="px-3 py-3 text-amber-800">
                      <span className="inline-flex items-center gap-1">
                        <FiAward className="h-3.5 w-3.5" />
                        Golden Reference
                        {threeWay.goldenExternalScore ? ` (RW ${threeWay.goldenExternalScore})` : ''}
                      </span>
                    </th>
                    <th className="px-3 py-3">{result.oldPrompt.label}</th>
                    <th className="px-3 py-3 text-blue-700">{result.newPrompt.label}</th>
                    <th className="px-3 py-3">New vs. Old</th>
                    <th className="py-3 pl-3 pr-4">New vs. Golden</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-bold text-slate-900">Overall 3-Lens Score</td>
                    <td className="px-3 py-3">
                      {threeWay.golden ? <ScoreBadge value={threeWay.golden.threeLens.overallScore} /> : <span className="text-slate-400">No Golden</span>}
                    </td>
                    <td className="px-3 py-3"><ScoreBadge value={threeWay.oldPrompt.threeLens.overallScore} /></td>
                    <td className="px-3 py-3"><ScoreBadge value={threeWay.newPrompt.threeLens.overallScore} /></td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.overall} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.overall} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">ATS Keyword Match</td>
                    <td className="px-3 py-3 font-bold">{threeWay.golden ? `${threeWay.golden.threeLens.atsScore}/100` : '—'}</td>
                    <td className="px-3 py-3 font-bold">{threeWay.oldPrompt.threeLens.atsScore}/100</td>
                    <td className="px-3 py-3 font-bold text-blue-700">{threeWay.newPrompt.threeLens.atsScore}/100</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.ats} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.ats} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Recruiter Score</td>
                    <td className="px-3 py-3 font-bold">{threeWay.golden ? `${threeWay.golden.threeLens.recruiterScore}/100` : '—'}</td>
                    <td className="px-3 py-3 font-bold">{threeWay.oldPrompt.threeLens.recruiterScore}/100</td>
                    <td className="px-3 py-3 font-bold text-blue-700">{threeWay.newPrompt.threeLens.recruiterScore}/100</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.recruiter} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.recruiter} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Hiring Manager Score</td>
                    <td className="px-3 py-3 font-bold">{threeWay.golden ? `${threeWay.golden.threeLens.hiringManagerScore}/100` : '—'}</td>
                    <td className="px-3 py-3 font-bold">{threeWay.oldPrompt.threeLens.hiringManagerScore}/100</td>
                    <td className="px-3 py-3 font-bold text-blue-700">{threeWay.newPrompt.threeLens.hiringManagerScore}/100</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.hiringManager} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.hiringManager} /></td>
                  </tr>
                  <tr className="bg-slate-50/50">
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Formatting Compliance</td>
                    <td className="px-3 py-3 font-bold">{threeWay.golden ? `${threeWay.golden.formattingScore}/100` : '—'}</td>
                    <td className="px-3 py-3 font-bold">{threeWay.oldPrompt.formattingScore}/100</td>
                    <td className="px-3 py-3 font-bold text-blue-700">{threeWay.newPrompt.formattingScore}/100</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.formatting} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.formatting} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Word Count</td>
                    <td className="px-3 py-3">{threeWay.golden ? `${threeWay.golden.wordCount} words` : '—'}</td>
                    <td className="px-3 py-3">{threeWay.oldPrompt.wordCount} words</td>
                    <td className="px-3 py-3 font-semibold">{threeWay.newPrompt.wordCount} words</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.wordCount} suffix="w" /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.wordCount} suffix="w" /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Bullets / Avg Words per Bullet</td>
                    <td className="px-3 py-3">{threeWay.golden ? `${threeWay.golden.bulletCount} (${threeWay.golden.avgWordsPerBullet}w)` : '—'}</td>
                    <td className="px-3 py-3">{threeWay.oldPrompt.bulletCount} ({threeWay.oldPrompt.avgWordsPerBullet}w)</td>
                    <td className="px-3 py-3 font-semibold">{threeWay.newPrompt.bulletCount} ({threeWay.newPrompt.avgWordsPerBullet}w)</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.bulletCount} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.bulletCount} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Quantified Metrics</td>
                    <td className="px-3 py-3">{threeWay.golden ? threeWay.golden.quantifiedMetrics : '—'}</td>
                    <td className="px-3 py-3">{threeWay.oldPrompt.quantifiedMetrics}</td>
                    <td className="px-3 py-3 font-semibold">{threeWay.newPrompt.quantifiedMetrics}</td>
                    <td className="px-3 py-3"><DeltaTag value={threeWay.deltas.newVsOld?.quantifiedMetrics} /></td>
                    <td className="py-3 pl-3 pr-4"><DeltaTag value={threeWay.deltas.newVsGolden?.quantifiedMetrics} /></td>
                  </tr>
                  <tr>
                    <td className="py-3 pl-4 pr-3 font-semibold text-slate-700">Factual Integrity (Zero Fabrications)</td>
                    <td className="px-3 py-3 text-slate-400">Reference</td>
                    <td className="px-3 py-3">
                      <span className={`font-bold ${consensus.hardGates.oldZeroFabrications ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {consensus.hardGates.oldZeroFabrications ? 'Clean ✓' : 'Flagged ✗'}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`font-bold ${consensus.hardGates.newZeroFabrications ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {consensus.hardGates.newZeroFabrications ? 'Clean ✓' : 'Flagged ✗'}
                      </span>
                    </td>
                    <td className="px-3 py-3" colSpan={2}>
                      <span className="text-[11px] text-slate-500">Hard non-overridable gate</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Keyword Diff Strip */}
            <div className="grid gap-3 md:grid-cols-3 pt-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <span className="block text-[10px] font-bold uppercase text-emerald-700">
                  Keywords Gained by New Prompt ({threeWay.keywordDiff.gainedInNew.length})
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {threeWay.keywordDiff.gainedInNew.length > 0 ? (
                    threeWay.keywordDiff.gainedInNew.map((k) => (
                      <span key={k} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
                        + {k}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-400">None</span>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                <span className="block text-[10px] font-bold uppercase text-rose-700">
                  Keywords Dropped vs. Old Prompt ({threeWay.keywordDiff.lostInNew.length})
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {threeWay.keywordDiff.lostInNew.length > 0 ? (
                    threeWay.keywordDiff.lostInNew.map((k) => (
                      <span key={k} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700 border border-rose-200">
                        − {k}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-emerald-700 font-medium">Zero regressions ✓</span>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                <span className="block text-[10px] font-bold uppercase text-amber-800">
                  In Golden but Still Missing in New ({threeWay.keywordDiff.stillMissingVsGolden.length})
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {threeWay.keywordDiff.stillMissingVsGolden.length > 0 ? (
                    threeWay.keywordDiff.stillMissingVsGolden.map((k) => (
                      <span key={k} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 border border-amber-200">
                        {k}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      {threeWay.hasGolden ? 'Full Golden keyword coverage ✓' : 'Upload Golden to compare'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* AI Judges Votes & Prompt Diagnosis */}
          {aiJudges.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <FiCpu className="h-4 w-4 text-blue-600" />
                <h3 className="text-base font-bold text-slate-950">
                  AI Judge Votes &amp; Prompt Diagnosis ({aiJudges.length} Judge{aiJudges.length === 1 ? '' : 's'})
                </h3>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {aiJudges.map((judge, idx) => (
                  <article
                    key={`${judge.modelId}-${idx}`}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          AI Judge #{idx + 1} · {(judge.latencyMs / 1000).toFixed(1)}s
                        </span>
                        <h4 className="text-sm font-bold text-slate-950">{judge.resolvedModel || judge.modelId}</h4>
                      </div>
                      {judge.status === 'ok' && judge.evaluation ? (
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                            judge.evaluation.vote === 'NEW_PROMPT'
                              ? 'bg-emerald-100 text-emerald-800'
                              : judge.evaluation.vote === 'OLD_PROMPT'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          VOTE: {judge.evaluation.vote.replace('_', ' ')}
                        </span>
                      ) : (
                        <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-700">
                          Error
                        </span>
                      )}
                    </div>

                    {judge.status !== 'ok' ? (
                      <p className="text-xs text-rose-700">{judge.error}</p>
                    ) : (
                      <div className="space-y-3 text-xs">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2">
                            <span className="block text-[10px] font-bold text-amber-800">Golden</span>
                            <strong className="text-sm font-extrabold text-slate-950">
                              {judge.evaluation.goldenScore ?? '—'}
                            </strong>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                            <span className="block text-[10px] font-bold text-slate-600">Old Prompt</span>
                            <strong className="text-sm font-extrabold text-slate-950">
                              {judge.evaluation.oldPromptScore}/100
                            </strong>
                          </div>
                          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-2">
                            <span className="block text-[10px] font-bold text-blue-700">New Prompt</span>
                            <strong className="text-sm font-extrabold text-blue-900">
                              {judge.evaluation.newPromptScore}/100
                            </strong>
                          </div>
                        </div>

                        {judge.evaluation.wordingComparison && (
                          <p className="text-slate-700">
                            <strong className="text-slate-900">Wording:</strong> {judge.evaluation.wordingComparison}
                          </p>
                        )}
                        {judge.evaluation.formattingComparison && (
                          <p className="text-slate-700">
                            <strong className="text-slate-900">Formatting:</strong> {judge.evaluation.formattingComparison}
                          </p>
                        )}

                        {judge.evaluation.promptDiagnosis && (
                          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 space-y-2">
                            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-indigo-800">
                              Prompt Diagnosis (Old vs. New)
                            </span>
                            {judge.evaluation.promptDiagnosis.rootCauseSummary && (
                              <p className="text-slate-800">{judge.evaluation.promptDiagnosis.rootCauseSummary}</p>
                            )}
                            <div className="grid gap-2 sm:grid-cols-2">
                              {judge.evaluation.promptDiagnosis.whatNewDidBetter?.length > 0 && (
                                <div>
                                  <span className="block text-[10px] font-bold uppercase text-emerald-700">
                                    What New Prompt Did Better
                                  </span>
                                  <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                                    {judge.evaluation.promptDiagnosis.whatNewDidBetter.map((item, i) => (
                                      <li key={i}>{item}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {judge.evaluation.promptDiagnosis.whatOldDidBetter?.length > 0 && (
                                <div>
                                  <span className="block text-[10px] font-bold uppercase text-amber-800">
                                    What Old Prompt Did Better
                                  </span>
                                  <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                                    {judge.evaluation.promptDiagnosis.whatOldDidBetter.map((item, i) => (
                                      <li key={i}>{item}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                            {judge.evaluation.promptDiagnosis.suggestedPromptEdits?.length > 0 && (
                              <div className="border-t border-indigo-200/60 pt-2">
                                <span className="block text-[10px] font-bold uppercase text-indigo-700">
                                  Suggested Next Prompt Improvements
                                </span>
                                <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-800">
                                  {judge.evaluation.promptDiagnosis.suggestedPromptEdits.map((item, i) => (
                                    <li key={i}>{item}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Side-by-Side Resume Visual Comparison */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FiLayers className="h-4 w-4 text-slate-600" />
                <h3 className="text-base font-bold text-slate-950">Side-by-Side Resume Inspection</h3>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                {['formatted', 'raw'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPreviewMode(m)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize ${
                      previewMode === m ? 'bg-[#1E50C3] text-white' : 'text-slate-600'
                    }`}
                  >
                    {m === 'formatted' ? 'Formatted View' : 'Raw Text'}
                  </button>
                ))}
              </div>
            </div>

            <div className={`grid gap-4 ${threeWay.hasGolden ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
              {threeWay.hasGolden && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/20 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <FiFileText /> Golden Reference
                  </p>
                  <div className="max-h-[480px] overflow-y-auto rounded-lg bg-white p-3 border border-slate-100">
                    {previewMode === 'formatted' ? (
                      <ApplyLoopResumePreview resumeText={judgeConfig?.goldenResumeText || ''} />
                    ) : (
                      <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-800">
                        {judgeConfig?.goldenResumeText}
                      </pre>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3">
                <p className="mb-2 text-xs font-bold text-slate-800">{result.oldPrompt.label}</p>
                <div className="max-h-[480px] overflow-y-auto rounded-lg bg-white p-3 border border-slate-100">
                  {previewMode === 'formatted' ? (
                    <ApplyLoopResumePreview resumeText={result.oldPrompt.resumeText} />
                  ) : (
                    <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-800">
                      {result.oldPrompt.resumeText}
                    </pre>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/25 p-3">
                <p className="mb-2 text-xs font-bold text-blue-800">{result.newPrompt.label}</p>
                <div className="max-h-[480px] overflow-y-auto rounded-lg bg-white p-3 border border-slate-100">
                  {previewMode === 'formatted' ? (
                    <ApplyLoopResumePreview resumeText={result.newPrompt.resumeText} />
                  ) : (
                    <pre className="whitespace-pre-wrap font-mono text-[11px] text-slate-800">
                      {result.newPrompt.resumeText}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
