import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiAlertTriangle,
  FiAward,
  FiCheckCircle,
  FiChevronDown,
  FiChevronUp,
  FiCpu,
  FiFileText,
  FiPlay,
  FiShield,
  FiSliders,
  FiThumbsDown,
  FiThumbsUp,
  FiUpload,
  FiXCircle,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import {
  DEFAULT_EVALUATION_THRESHOLDS,
  EVALUATION_GOALS,
} from '../../lib/ai/evaluationRubric';
import AiRunProgressBanner from '../../shared/components/AiRunProgressBanner';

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

function DeltaPill({ value, label }) {
  const n = Number(value || 0);
  const cls =
    n > 0
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : n < 0
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : 'border-slate-200 bg-slate-50 text-slate-600';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${cls}`}>
      {label}: {n > 0 ? `+${n}` : n}
    </span>
  );
}

export default function EvaluationJudgePanel({
  models = [],
  prompts = [],
  latestRun = null,
  activePrompt = null,
  activeVersion = null,
  defaultModelId = '',
  onPromptDecisionComplete,
}) {
  const [testGoal, setTestGoal] = useState('approve_prompt');
  const [showRubric, setShowRubric] = useState(true);
  const [thresholds, setThresholds] = useState({
    ...DEFAULT_EVALUATION_THRESHOLDS,
  });

  // Candidate & inputs
  const [candidateModelId, setCandidateModelId] = useState(
    latestRun?.model || defaultModelId || ''
  );
  const [selectedPromptVersionId, setSelectedPromptVersionId] = useState(
    activeVersion?.id || ''
  );
  const [sourceResumeText, setSourceResumeText] = useState(
    latestRun?.testInput?.sourceResumeText || ''
  );
  const [jobDescription, setJobDescription] = useState(
    latestRun?.testInput?.jobDescription || ''
  );
  const [candidateResumeText, setCandidateResumeText] = useState(
    latestRun?.generatedResumeText || ''
  );

  // Golden Reference Resume (e.g. Resume Worded 90+ gold standard)
  const [goldenResumeText, setGoldenResumeText] = useState('');
  const [goldenFileName, setGoldenFileName] = useState('');
  const [goldenExternalScore, setGoldenExternalScore] = useState('');
  const [goldenBaseline, setGoldenBaseline] = useState(null);
  const [uploadingGolden, setUploadingGolden] = useState(false);
  const fileInputRef = useRef(null);

  // Multi-AI Judges (1-3 independent models)
  const configuredModels = useMemo(() => models.filter((m) => m.configured), [models]);
  const [selectedJudgeIds, setSelectedJudgeIds] = useState([]);

  // Optional Human Score / Override
  const [humanScore, setHumanScore] = useState('');
  const [humanDecision, setHumanDecision] = useState('AUTO'); // AUTO | PASS | FAIL
  const [humanNotes, setHumanNotes] = useState('');

  // Evaluation run state
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [actionBusy, setActionBusy] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  // Sync latest run into inputs when opened
  useEffect(() => {
    if (latestRun?.generatedResumeText && !candidateResumeText) {
      setCandidateResumeText(latestRun.generatedResumeText);
    }
    if (latestRun?.testInput?.sourceResumeText && !sourceResumeText) {
      setSourceResumeText(latestRun.testInput.sourceResumeText);
    }
    if (latestRun?.testInput?.jobDescription && !jobDescription) {
      setJobDescription(latestRun.testInput.jobDescription);
    }
    if (latestRun?.model && !candidateModelId) {
      setCandidateModelId(latestRun.model);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestRun?.id]);

  // Auto-select 1-2 configured non-vision models as default AI Judges
  useEffect(() => {
    if (selectedJudgeIds.length > 0 || configuredModels.length === 0) return;
    const textModels = configuredModels.filter((m) => !/vision/i.test(m.id));
    const defaults = (textModels.length > 0 ? textModels : configuredModels)
      .slice(0, 2)
      .map((m) => m.id);
    setSelectedJudgeIds(defaults);
  }, [configuredModels, selectedJudgeIds.length]);

  const toggleJudge = (modelId) => {
    setSelectedJudgeIds((prev) => {
      if (prev.includes(modelId)) return prev.filter((id) => id !== modelId);
      if (prev.length >= 3) return prev;
      return [...prev, modelId];
    });
  };

  const handleUploadGolden = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingGolden(true);
    setError('');
    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append('file', file);
      if (jobDescription.trim()) {
        formData.append('jobDescription', jobDescription);
      }
      const res = await fetch('/api/prompt-engineer/parse-golden-resume', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not parse Golden Reference Resume.');
      setGoldenResumeText(payload.goldenResumeText || '');
      setGoldenFileName(payload.fileName || file.name);
      setGoldenBaseline(payload.baselineScores || null);
    } catch (err) {
      setError(err?.message || 'Could not parse Golden Reference Resume.');
    } finally {
      setUploadingGolden(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRunEvaluation = async () => {
    setError('');
    setActionMessage('');
    if (candidateResumeText.trim().length < 40) {
      setError('Paste or load a Candidate Tailored Resume (at least 40 characters) to evaluate.');
      return;
    }
    if (jobDescription.trim().length < 40) {
      setError('Paste the target Job Description (at least 40 characters).');
      return;
    }
    setRunning(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/prompt-engineer/judge', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          testGoal,
          candidateResumeText,
          sourceResumeText,
          jobDescription,
          goldenResumeText,
          goldenExternalScore: goldenExternalScore !== '' ? Number(goldenExternalScore) : null,
          judgeModelIds: selectedJudgeIds,
          candidateModelId,
          promptVersionId: selectedPromptVersionId || activeVersion?.id || null,
          thresholds,
          humanReview:
            humanScore !== '' || humanDecision !== 'AUTO'
              ? {
                  score: humanScore !== '' ? Number(humanScore) : null,
                  decision: humanDecision === 'AUTO' ? null : humanDecision,
                  notes: humanNotes,
                }
              : null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Evaluation failed.');
      setResult(payload);
    } catch (err) {
      setError(err?.message || 'Evaluation failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleModelDecision = async (decision) => {
    if (!candidateModelId) {
      setError('Select the candidate AI Model under test first.');
      return;
    }
    setActionBusy(`model:${decision}`);
    setError('');
    setActionMessage('');
    try {
      const token = await getToken();
      const res = await fetch('/api/prompt-engineer/judge', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'model_decision',
          decision,
          modelId: candidateModelId,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not apply model decision.');
      setActionMessage(payload.message || `Model ${decision}d.`);
    } catch (err) {
      setError(err?.message || 'Could not apply model decision.');
    } finally {
      setActionBusy('');
    }
  };

  const handlePromptDecision = async (decision) => {
    const targetVersionId = selectedPromptVersionId || activeVersion?.id;
    if (!targetVersionId) {
      setError('Select a Prompt Version to approve or disapprove.');
      return;
    }
    setActionBusy(`prompt:${decision}`);
    setError('');
    setActionMessage('');
    try {
      const token = await getToken();
      if (decision === 'approve') {
        const res = await fetch(
          `/api/prompt-engineer/prompts/${encodeURIComponent(targetVersionId)}/activate`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              approveIfNeeded: true,
              modelId: candidateModelId || undefined,
            }),
          }
        );
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || 'Could not approve & deploy prompt.');
        setActionMessage('Prompt Version approved and activated for production!');
      } else {
        // Disapprove prompt: if a pending test run exists, mark rejected; otherwise create a revised draft v(N+1)
        if (latestRun?.id && latestRun.reviewStatus === 'pending') {
          await fetch(
            `/api/prompt-engineer/test-runs/${encodeURIComponent(latestRun.id)}/review`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                decision: 'rejected',
                notes:
                  result?.verdict?.recommendedAction?.reason ||
                  'Disapproved via Golden & Multi-AI Judge Evaluation.',
              }),
            }
          );
          setActionMessage('Prompt test run marked REJECTED (Disapproved). Create a revised version in Prompt Library.');
        } else {
          const res = await fetch(
            `/api/prompt-engineer/prompts/${encodeURIComponent(targetVersionId)}/activate`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ deactivate: true }),
            }
          );
          if (!res.ok) {
            const payload = await res.json().catch(() => ({}));
            throw new Error(payload.error || 'Could not disapprove prompt.');
          }
          setActionMessage('Prompt version deactivated / disapproved. Create a new revision in Prompt Library.');
        }
      }
      if (typeof onPromptDecisionComplete === 'function') {
        onPromptDecisionComplete();
      }
    } catch (err) {
      setError(err?.message || 'Could not apply prompt decision.');
    } finally {
      setActionBusy('');
    }
  };

  const verdict = result?.verdict || null;
  const goldenComp = result?.goldenComparison || null;
  const aiJudges = result?.aiJudges || [];

  return (
    <div className="space-y-5">
      {/* 1. Formal Pass / Fail Definition Card */}
      <section className="rounded-2xl border border-blue-200/80 bg-gradient-to-r from-blue-50/70 via-white to-indigo-50/50 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E50C3] text-white">
              <FiShield className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Formal Test, Pass &amp; Failure Definition (3-Layer Evaluation Rubric)
              </h2>
              <p className="text-xs text-slate-600">
                Evaluate objectively to approve/disapprove a <strong>Prompt</strong> or an <strong>AI Model</strong> against Hard Gates, a <strong>Golden Reference Resume</strong> (e.g. Resume Worded), and <strong>Multiple AI Judges</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRubric((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiSliders className="h-3.5 w-3.5" />
            {showRubric ? 'Hide Rubric' : 'Configure Pass Gates'}
            {showRubric ? <FiChevronUp /> : <FiChevronDown />}
          </button>
        </div>

        {showRubric && (
          <div className="mt-4 space-y-3 border-t border-blue-100 pt-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                  Gate 1 · Non-Negotiable
                </span>
                <p className="mt-1 text-xs font-bold text-slate-900">Zero Fabrications</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Any invented company, date, contact detail, or fake metric triggers an immediate <strong>Auto-FAIL</strong>.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                  Gate 2 · Deterministic ATS
                </span>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  ATS Score ≥ {thresholds.minAtsScore}/100
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Zero-cost 3-Lens benchmark checks JD keyword coverage, Recruiter clarity, and Hiring Manager depth.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
                  Gate 3 · Golden Benchmark
                </span>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  Matches / Beats Golden (±{thresholds.goldenTolerancePts} pts)
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Upload a Resume Worded 90+ Golden Resume. If the new tailored resume trails it, flag the prompt or model.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                  Gate 4 · Multi-AI Judges
                </span>
                <p className="mt-1 text-xs font-bold text-slate-900">
                  Avg ≥ {thresholds.minJudgeScore} &amp; Majority PASS
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Up to 3 independent LLMs judge factual integrity, ATS match, impact, and Golden comparison (+ optional human score).
                </p>
              </div>
            </div>

            {/* Adjustable Thresholds */}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white/90 px-4 py-2.5 text-xs">
              <span className="font-bold text-slate-700">Pass Thresholds:</span>
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Min ATS:</span>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={thresholds.minAtsScore}
                  onChange={(e) =>
                    setThresholds((t) => ({ ...t, minAtsScore: Number(e.target.value || 85) }))
                  }
                  className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-900"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Min AI Judge Avg:</span>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={thresholds.minJudgeScore}
                  onChange={(e) =>
                    setThresholds((t) => ({ ...t, minJudgeScore: Number(e.target.value || 85) }))
                  }
                  className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-900"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Golden Tolerance (±pts):</span>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={thresholds.goldenTolerancePts}
                  onChange={(e) =>
                    setThresholds((t) => ({
                      ...t,
                      goldenTolerancePts: Number(e.target.value || 0),
                    }))
                  }
                  className="w-14 rounded-lg border border-slate-300 px-2 py-1 text-xs font-bold text-slate-900"
                />
              </label>
            </div>
          </div>
        )}
      </section>

      {/* 2. Test Purpose + Target Prompt/Model */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-950">1. Choose Evaluation Purpose</h3>
          <div className="mt-2.5 grid gap-3 md:grid-cols-3">
            {EVALUATION_GOALS.map((goal) => {
              const active = testGoal === goal.key;
              return (
                <button
                  key={goal.key}
                  type="button"
                  onClick={() => setTestGoal(goal.key)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-[#1E50C3] bg-blue-50/70 ring-1 ring-[#1E50C3]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <p className={`text-xs font-bold ${active ? 'text-[#1E50C3]' : 'text-slate-900'}`}>
                    {goal.label}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    {goal.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-700">
              Prompt Version Under Test
            </span>
            <select
              value={selectedPromptVersionId}
              onChange={(e) => setSelectedPromptVersionId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="">Select prompt version...</option>
              {prompts.map((p) =>
                (p.versions || (p.latestVersion ? [p.latestVersion] : [])).map((v) => (
                  <option key={v.id} value={v.id}>
                    [{p.scope.toUpperCase()}] {p.name} — v{v.versionNumber} ({v.status})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-700">
              Candidate AI Model Under Test
            </span>
            <select
              value={candidateModelId}
              onChange={(e) => setCandidateModelId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="">Select candidate model...</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.providerLabel ? `${m.providerLabel} · ` : ''}
                  {m.label || m.id}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* 3. Inputs: Source Resume, JD, Candidate Tailored Resume, Golden Reference Resume */}
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Candidate Tailored Resume (To Evaluate)</span>
              <span className="font-normal text-slate-400">
                {candidateResumeText.length.toLocaleString()} chars
              </span>
            </span>
            <textarea
              rows={7}
              value={candidateResumeText}
              onChange={(e) => setCandidateResumeText(e.target.value)}
              placeholder="Auto-loaded from your latest Prompt Test, or paste any generated tailored resume..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-800 inline-flex items-center gap-1.5">
                <FiAward className="h-3.5 w-3.5 text-amber-600" />
                Golden Reference Resume (e.g. Resume Worded 90+)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={goldenExternalScore}
                  onChange={(e) => setGoldenExternalScore(e.target.value)}
                  placeholder="RW Score (e.g. 92)"
                  className="h-8 w-32 rounded-lg border border-amber-300 bg-amber-50/50 px-2.5 text-xs font-semibold text-amber-900 placeholder:text-amber-700/60"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.txt"
                  onChange={handleUploadGolden}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingGolden}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <FiUpload className="h-3.5 w-3.5" />
                  {uploadingGolden ? 'Reading…' : 'Upload PDF/DOCX'}
                </button>
              </div>
            </div>
            {goldenFileName && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                <span className="inline-flex items-center gap-1.5">
                  <FiFileText className="h-3.5 w-3.5" />
                  Loaded Golden: {goldenFileName}
                </span>
                {goldenBaseline && (
                  <span>
                    Baseline — ATS {goldenBaseline.atsScore} · Rec {goldenBaseline.recruiterScore} · HM {goldenBaseline.hiringManagerScore}
                  </span>
                )}
              </div>
            )}
            <textarea
              rows={goldenFileName ? 5 : 7}
              value={goldenResumeText}
              onChange={(e) => setGoldenResumeText(e.target.value)}
              placeholder="Upload a Resume Worded golden resume (.pdf / .docx / .txt) above or paste the gold-standard resume text here to benchmark against..."
              className="w-full rounded-xl border border-amber-200 bg-amber-50/20 p-3 font-mono text-xs text-slate-900 outline-none focus:border-amber-500 focus:bg-white"
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Target Job Description</span>
              <span className="font-normal text-slate-400">
                {jobDescription.length.toLocaleString()} chars
              </span>
            </span>
            <textarea
              rows={4}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the job description to score ATS match and alignment..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>

          <label className="block">
            <span className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Original Source Resume (Ground Truth for Anti-Hallucination)</span>
              <span className="font-normal text-slate-400">
                {sourceResumeText.length.toLocaleString()} chars
              </span>
            </span>
            <textarea
              rows={4}
              value={sourceResumeText}
              onChange={(e) => setSourceResumeText(e.target.value)}
              placeholder="Paste the candidate's original resume so factual grounding catches any invented claims..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
            />
          </label>
        </div>

        {/* 4. Multi-AI Judge Panel Selection + Human Score */}
        <div className="grid gap-4 lg:grid-cols-12 border-t border-slate-100 pt-4">
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                <FiCpu className="h-3.5 w-3.5 text-blue-600" />
                Select Independent AI Judges (up to 3 LLMs)
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                {selectedJudgeIds.length} / 3 selected
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {configuredModels.length === 0 ? (
                <p className="text-xs text-amber-700">
                  No configured AI models found. Evaluation will still run deterministic 3-Lens + Golden + Human scoring.
                </p>
              ) : (
                configuredModels.map((m) => {
                  const selected = selectedJudgeIds.includes(m.id);
                  const isSameAsCandidate = candidateModelId && m.id === candidateModelId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleJudge(m.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? 'border-[#1E50C3] bg-blue-50 text-[#1E50C3]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          selected ? 'bg-[#1E50C3]' : 'bg-slate-300'
                        }`}
                      />
                      {m.label || m.id}
                      {isSameAsCandidate && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[10px] text-amber-800">
                          Self
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <span className="block text-xs font-bold text-slate-800">
              Optional Human Prompt Engineer Score &amp; Override
            </span>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Human Score (0–100)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={humanScore}
                  onChange={(e) => setHumanScore(e.target.value)}
                  placeholder="Optional"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Verdict Mode
                </span>
                <select
                  value={humanDecision}
                  onChange={(e) => setHumanDecision(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
                >
                  <option value="AUTO">Auto (Gates + AI Judges)</option>
                  <option value="PASS">Force PASS Override</option>
                  <option value="FAIL">Force FAIL Override</option>
                </select>
              </label>
            </div>
            <input
              type="text"
              value={humanNotes}
              onChange={(e) => setHumanNotes(e.target.value)}
              placeholder="Optional human review note..."
              className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}
        {actionMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            {actionMessage}
          </div>
        )}

        <AiRunProgressBanner
          active={running}
          title="Running Multi-Judge & Golden Reference Evaluation"
          modelLabels={selectedJudgeIds}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Evaluates Factual Grounding + 3-Lens ATS + Golden Resume Parity + {selectedJudgeIds.length} AI Judge{selectedJudgeIds.length === 1 ? '' : 's'}.
          </p>
          <button
            type="button"
            disabled={running}
            onClick={handleRunEvaluation}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1E50C3] px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
          >
            <FiPlay className="h-4 w-4" />
            {running ? 'Evaluating with Judges…' : 'Run Multi-Judge Evaluation'}
          </button>
        </div>
      </section>

      {/* 3. Verdict & Multi-Judge Scorecard Output */}
      {verdict && (
        <section className="space-y-4">
          {/* Top Verdict Banner */}
          <div
            className={`rounded-2xl border p-5 shadow-xs ${
              verdict.verdict === 'PASS'
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-rose-300 bg-rose-50/70'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${
                    verdict.verdict === 'PASS' ? 'bg-emerald-600' : 'bg-rose-600'
                  }`}
                >
                  {verdict.verdict === 'PASS' ? (
                    <FiCheckCircle className="h-6 w-6" />
                  ) : (
                    <FiXCircle className="h-6 w-6" />
                  )}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-lg font-extrabold ${
                        verdict.verdict === 'PASS' ? 'text-emerald-950' : 'text-rose-950'
                      }`}
                    >
                      EVALUATION VERDICT: {verdict.verdict}
                    </h3>
                    <span className="rounded-full bg-white px-3 py-0.5 text-xs font-extrabold text-slate-900 shadow-2xs">
                      Composite: {verdict.compositeScore}/100
                    </span>
                    {verdict.judgeCount > 0 && (
                      <span className="rounded-full bg-white px-3 py-0.5 text-xs font-bold text-slate-700 shadow-2xs">
                        AI Judges: {verdict.judgePassVotes}/{verdict.judgeCount} PASS (Avg {verdict.avgJudgeScore})
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-700">
                    <strong>Recommended Action:</strong> {verdict.recommendedAction?.label} —{' '}
                    {verdict.recommendedAction?.reason}
                  </p>
                </div>
              </div>

              {/* 1-Click Approve / Disapprove Prompt or Model Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {testGoal === 'approve_model' ? (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => handleModelDecision('approve')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <FiThumbsUp className="h-3.5 w-3.5" />
                      {actionBusy === 'model:approve' ? 'Approving…' : 'Approve Model'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => handleModelDecision('disapprove')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <FiThumbsDown className="h-3.5 w-3.5" />
                      {actionBusy === 'model:disapprove' ? 'Disapproving…' : 'Disapprove Model'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => handlePromptDecision('approve')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <FiThumbsUp className="h-3.5 w-3.5" />
                      {actionBusy === 'prompt:approve' ? 'Approving…' : 'Approve & Activate Prompt'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(actionBusy)}
                      onClick={() => handlePromptDecision('disapprove')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <FiThumbsDown className="h-3.5 w-3.5" />
                      {actionBusy === 'prompt:disapprove' ? 'Rejecting…' : 'Disapprove Prompt'}
                    </button>
                    {candidateModelId && (
                      <button
                        type="button"
                        disabled={Boolean(actionBusy)}
                        onClick={() => handleModelDecision('disapprove')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <FiAlertTriangle className="h-3.5 w-3.5" />
                        Disapprove Model
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Gate-by-Gate Audit Checklist */}
            <div className="mt-4 grid gap-2.5 md:grid-cols-2">
              {(verdict.gates || []).map((gate) => (
                <div
                  key={gate.key}
                  className="flex items-start gap-2.5 rounded-xl border border-white/80 bg-white/90 p-3"
                >
                  <span className="mt-0.5 shrink-0">
                    {!gate.applicable ? (
                      <span className="inline-block h-4 w-4 rounded-full bg-slate-200" />
                    ) : gate.passed ? (
                      <FiCheckCircle className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <FiXCircle className="h-4 w-4 text-rose-600" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">{gate.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">{gate.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Golden Reference Side-by-Side Comparison */}
          {goldenComp && (
            <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    Candidate vs. Golden Reference Resume Benchmark
                  </h3>
                  <p className="text-xs text-slate-500">{goldenComp.summary}</p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-extrabold uppercase ${
                    goldenComp.parityStatus === 'beats_golden'
                      ? 'bg-emerald-100 text-emerald-800'
                      : goldenComp.parityStatus === 'matches_golden'
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {goldenComp.parityStatus.replace('_', ' ')}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
                  <span className="text-[11px] font-bold uppercase text-blue-700">
                    Candidate Tailored Resume
                  </span>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Overall</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.candidateScores.overallScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">ATS</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.candidateScores.atsScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Recruiter</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.candidateScores.recruiterScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Hiring Mgr</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.candidateScores.hiringManagerScore}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase text-amber-800">
                      Golden Reference Resume
                    </span>
                    {goldenComp.goldenExternalScore !== null && (
                      <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                        External Score: {goldenComp.goldenExternalScore}/100
                      </span>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Overall</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.goldenScores.overallScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">ATS</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.goldenScores.atsScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Recruiter</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.goldenScores.recruiterScore}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-100">
                      <span className="block text-[10px] text-slate-500">Hiring Mgr</span>
                      <strong className="text-base font-extrabold text-slate-950">
                        {goldenComp.goldenScores.hiringManagerScore}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <DeltaPill label="Overall Δ" value={goldenComp.deltas.overall} />
                <DeltaPill label="ATS Δ" value={goldenComp.deltas.ats} />
                <DeltaPill label="Recruiter Δ" value={goldenComp.deltas.recruiter} />
                <DeltaPill label="Hiring Mgr Δ" value={goldenComp.deltas.hiringManager} />
                <DeltaPill label="Quantified Metrics Δ" value={goldenComp.deltas.quantifiedMetrics} />
              </div>
            </div>
          )}

          {/* Individual AI Judge Cards */}
          {aiJudges.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {aiJudges.map((judge, idx) => (
                <article
                  key={`${judge.modelId}-${idx}`}
                  className={`rounded-2xl border p-4 shadow-xs ${
                    judge.status !== 'ok'
                      ? 'border-amber-200 bg-amber-50/40'
                      : judge.evaluation?.verdict === 'PASS'
                        ? 'border-emerald-200 bg-white'
                        : 'border-rose-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        AI Judge #{idx + 1} · {(judge.latencyMs / 1000).toFixed(1)}s
                      </span>
                      <h4 className="truncate text-sm font-bold text-slate-950">
                        {judge.resolvedModel || judge.modelId}
                      </h4>
                    </div>
                    {judge.status === 'ok' && judge.evaluation ? (
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                            judge.evaluation.verdict === 'PASS'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {judge.evaluation.verdict} · {judge.evaluation.overallScore}/100
                        </span>
                      </div>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        Error
                      </span>
                    )}
                  </div>

                  {judge.status !== 'ok' ? (
                    <p className="mt-3 text-xs text-rose-700">{judge.error}</p>
                  ) : (
                    <div className="mt-3 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 flex justify-between">
                          <span className="text-slate-500">ATS Match</span>
                          <strong className="text-slate-900">{judge.evaluation.dimensions.atsKeywordAlignment}</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 flex justify-between">
                          <span className="text-slate-500">Factual</span>
                          <strong className="text-slate-900">{judge.evaluation.dimensions.factualIntegrity}</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 flex justify-between">
                          <span className="text-slate-500">Impact</span>
                          <strong className="text-slate-900">{judge.evaluation.dimensions.impactAndMetrics}</strong>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 flex justify-between">
                          <span className="text-slate-500">Formatting</span>
                          <strong className="text-slate-900">{judge.evaluation.dimensions.formattingAndClarity}</strong>
                        </div>
                      </div>

                      {judge.evaluation.betterThanGolden !== null && (
                        <div
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                            judge.evaluation.betterThanGolden
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          vs. Golden Resume:{' '}
                          {judge.evaluation.betterThanGolden
                            ? 'Matches / Beats Golden ✓'
                            : 'Below Golden Standard ✗'}
                          {judge.evaluation.dimensions.goldenComparison !== null
                            ? ` (${judge.evaluation.dimensions.goldenComparison}/100)`
                            : ''}
                        </div>
                      )}

                      {judge.evaluation.strengths.length > 0 && (
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-emerald-700">
                            Strengths
                          </span>
                          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                            {judge.evaluation.strengths.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {judge.evaluation.weaknesses.length > 0 && (
                        <div>
                          <span className="block text-[10px] font-bold uppercase text-rose-700">
                            Weaknesses
                          </span>
                          <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                            {judge.evaluation.weaknesses.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {judge.evaluation.recommendation && (
                        <p className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700">
                          <strong>Judge Verdict:</strong> {judge.evaluation.recommendation}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
