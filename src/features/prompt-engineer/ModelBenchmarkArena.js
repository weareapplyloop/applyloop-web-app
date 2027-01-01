import { useMemo, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  FiAward,
  FiCheckCircle,
  FiChevronDown,
  FiChevronUp,
  FiCpu,
  FiFileText,
  FiPlay,
  FiThumbsDown,
  FiThumbsUp,
  FiUser,
  FiAlertTriangle,
  FiEye,
  FiCopy,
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
  if (!res.ok) {
    throw new Error(payload.error || 'Benchmark request failed.');
  }
  return payload;
}

const SELECT_STYLE = {
  appearance: 'none',
  WebkitAppearance: 'none',
  height: 42,
  borderRadius: 9,
  border: '1px solid #cbd5e1',
  backgroundColor: '#fff',
  backgroundImage:
    'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'16\' height=\'16\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23475569\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpolyline points=\'6 9 12 15 18 9\'%3E%3C/polyline%3E%3C/svg%3E")',
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 12px center',
  backgroundSize: '15px',
  padding: '0 38px 0 13px',
  fontSize: 13,
  fontWeight: 500,
  color: '#0f172a',
  cursor: 'pointer',
  outline: 'none',
  boxSizing: 'border-box',
};

const INPUT_STYLE = {
  height: 42,
  borderRadius: 9,
  border: '1px solid #cbd5e1',
  padding: '0 13px',
  fontSize: 13,
  color: '#0f172a',
  background: '#fff',
  outline: 'none',
  boxSizing: 'border-box',
  width: '100%',
};

function ScorePill({ value }) {
  const n = Number(value || 0);
  const bg = n >= 85 ? '#ecfdf5' : n >= 70 ? '#fffbeb' : '#fef2f2';
  const color = n >= 85 ? '#047857' : n >= 70 ? '#b45309' : '#b91c1c';
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 700,
        background: bg,
        color,
      }}
    >
      {n}/100
    </span>
  );
}

export default function ModelBenchmarkArena({
  prompts = [],
  models = [],
  clients = [],
  judgeConfig = null,
  onJobDescriptionChange,
}) {
  const [selectedPromptVersionId, setSelectedPromptVersionId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [resumeSourceType, setResumeSourceType] = useState('tailored');
  const [loadingClientResume, setLoadingClientResume] = useState(false);
  const [clientResumeNotice, setClientResumeNotice] = useState('');
  const [clientContext, setClientContext] = useState({});

  const [company, setCompany] = useState('');
  const [position, setPosition] = useState('');
  const [location, setLocation] = useState('');
  const [sourceResumeText, setSourceResumeText] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [enforceSavedTemplate, setEnforceSavedTemplate] = useState(true);

  const [selectedModels, setSelectedModels] = useState([]);
  const [showUnconfiguredModels, setShowUnconfiguredModels] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [previewModelId, setPreviewModelId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [modelActionBusy, setModelActionBusy] = useState('');
  const [modelActionMessage, setModelActionMessage] = useState('');
  const abortRef = useRef(null);

  const handleModelDecision = async (modelId, decision) => {
    setModelActionBusy(`${modelId}:${decision}`);
    setModelActionMessage('');
    setError('');
    try {
      const payload = await apiRequest('/api/prompt-engineer/judge', {
        method: 'POST',
        body: JSON.stringify({
          action: 'model_decision',
          modelId,
          decision,
        }),
      });
      setModelActionMessage(payload.message || `Model ${decision}d.`);
    } catch (err) {
      setError(err?.message || 'Unable to update model qualification.');
    } finally {
      setModelActionBusy('');
    }
  };

  const readyModels = useMemo(() => models.filter(m => m.configured), [models]);
  const otherModels = models.filter((m) => !m.configured);

  // Auto-select up to 2 truly ready models (preferring fast local models over vision-only models)
  useEffect(() => {
    if (selectedModels.length > 0 || models.length === 0) return;
    const preferred = [...readyModels].sort((a, b) => {
      const aVision = /vision/i.test(a.id) ? 1 : 0;
      const bVision = /vision/i.test(b.id) ? 1 : 0;
      return aVision - bVision;
    });
    const defaults = (preferred.length > 0 ? preferred : models).slice(0, 2).map((m) => m.id);
    setSelectedModels(defaults);
  }, [models, readyModels, selectedModels.length]);

  useEffect(() => {
    if (selectedPromptVersionId || prompts.length === 0) return;
    const first = prompts.find((p) => p.scope === 'global') || prompts[0];
    if (first?.latestVersion?.id) {
      setSelectedPromptVersionId(first.latestVersion.id);
    }
  }, [prompts, selectedPromptVersionId]);

  const handleLoadClientResume = async (cid = selectedClientId, source = resumeSourceType) => {
    if (!cid) return;
    setLoadingClientResume(true);
    setClientResumeNotice('');
    setError('');
    try {
      const data = await apiRequest(
        `/api/prompt-engineer/clients/${encodeURIComponent(cid)}/resume?source=${encodeURIComponent(source)}`
      );
      if (data.resumeText) {
        setSourceResumeText(data.resumeText);
        setClientContext(data.clientContext || {});
        setClientResumeNotice(
          `Loaded ${data.clientName}'s ${
            data.sourceUsed === 'tailored'
              ? 'Tailored Resume'
              : data.sourceUsed === 'original_fallback'
                ? 'Original Resume (no tailored resume text saved yet)'
                : 'Original Resume'
          } (${data.resumeText.length.toLocaleString()} chars).`
        );
      } else {
        setClientResumeNotice(
          `No readable resume text found for ${data.clientName}. You can paste a resume manually below.`
        );
      }
    } catch (err) {
      setError(err.message || 'Could not load client resume.');
    } finally {
      setLoadingClientResume(false);
    }
  };

  const toggleModel = (modelId) => {
    setSelectedModels((prev) => {
      if (prev.includes(modelId)) {
        return prev.filter((id) => id !== modelId);
      }
      if (prev.length >= 5) return prev;
      return [...prev, modelId];
    });
  };

  const handleCancelBenchmark = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setRunning(false);
    setError('Benchmark run cancelled.');
  };

  const handleRunBenchmark = async () => {
    setError('');
    if (selectedModels.length === 0) {
      setError('Select at least 1 model to score.');
      return;
    }
    if (sourceResumeText.trim().length < 40) {
      setError('Select a Client to load their resume, or paste a resume manually.');
      return;
    }
    if (jobDescription.trim().length < 40) {
      setError('Paste a target Job Description to score models against.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setResult(null);
    try {
      const data = await apiRequest('/api/prompt-engineer/benchmark', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          modelIds: selectedModels,
          promptVersionId: selectedPromptVersionId || undefined,
          clientId: selectedClientId || undefined,
          clientContext,
          company,
          position,
          location,
          sourceResumeText,
          jobDescription,
          enforceSavedTemplate,
          goldenResumeText: judgeConfig?.goldenResumeText || '',
          goldenExternalScore: judgeConfig?.goldenExternalScore ?? null,
          judgeModelIds: judgeConfig?.judgeModelIds || [],
          customJudgePrompt: judgeConfig?.customJudgePrompt || '',
          thresholds: judgeConfig?.thresholds || {},
        }),
      });
      setResult(data);
      const firstOk = (data.ranked || []).find((r) => r.status === 'ok');
      setPreviewModelId(firstOk?.modelId || '');
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err.message || 'Benchmark failed.');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const previewRow = (result?.ranked || []).find((r) => r.modelId === previewModelId) || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header Banner */}
      <div
        style={{
          background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
          border: '1px solid #c7d2fe',
          borderRadius: 14,
          padding: '20px 24px',
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
          <FiAward color="#4f46e5" /> Multi-Model Resume Benchmark &amp; Scoring Arena
        </div>
        <div style={{ fontSize: 13, color: '#475569', marginTop: 5, lineHeight: 1.55 }}>
          Compare up to 5 models side-by-side on the exact same Client Resume &amp; Job Description and score them objectively on{' '}
          <strong>ATS &amp; JD Match (40%)</strong>, <strong>Factual Integrity (35%)</strong>, and{' '}
          <strong>Saved ApplyLoop Template Compliance (25%)</strong>.
        </div>
      </div>

      {/* Main Setup Card */}
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 14,
          padding: '24px 26px',
          boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: 22,
        }}
      >
        {/* Row 1: Client Dropdown & Prompt Template */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: 6 }}>
              <FiUser size={13} /> Load Resume from Client (or Paste Below)
            </label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <select
                value={selectedClientId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedClientId(cid);
                  if (cid) handleLoadClientResume(cid, resumeSourceType);
                }}
                style={{ ...SELECT_STYLE, flex: 1, minWidth: 210 }}
              >
                <option value="">— Paste resume manually —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                    {c.hasTailoredResume ? ' ★ Tailored Resume' : c.hasOriginalResume ? ' (Original)' : ''}
                  </option>
                ))}
              </select>
              {selectedClientId && (
                <select
                  value={resumeSourceType}
                  onChange={(e) => {
                    const src = e.target.value;
                    setResumeSourceType(src);
                    handleLoadClientResume(selectedClientId, src);
                  }}
                  style={{ ...SELECT_STYLE, width: 195, backgroundColor: '#f8fafc' }}
                >
                  <option value="tailored">Use Tailored Resume</option>
                  <option value="original">Use Original Resume</option>
                </select>
              )}
            </div>
            {loadingClientResume && <span style={{ fontSize: 12, color: '#2563eb' }}>Loading client resume…</span>}
            {clientResumeNotice && <span style={{ fontSize: 12, color: '#047857', fontWeight: 600 }}>{clientResumeNotice}</span>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: 6 }}>
              <FiFileText size={13} /> Prompt Template to Evaluate
            </label>
            <select
              value={selectedPromptVersionId}
              onChange={(e) => setSelectedPromptVersionId(e.target.value)}
              style={{ ...SELECT_STYLE, width: '100%' }}
            >
              <option value="">ApplyLoop Default Tailoring Prompt</option>
              {prompts
                .filter((p) => p.latestVersion?.id)
                .map((p) => (
                  <option key={p.id} value={p.latestVersion.id}>
                    [{p.scope === 'domain' ? `Domain: ${p.domainLabel || p.domainKey}` : p.scope.toUpperCase()}] {p.name} (v{p.latestVersion.versionNumber})
                  </option>
                ))}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#334155', marginTop: 2, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={enforceSavedTemplate}
                onChange={(e) => setEnforceSavedTemplate(e.target.checked)}
              />
              Strictly enforce Saved ApplyLoop Master Resume Template format
            </label>
          </div>
        </div>

        {/* Row 2: Clean Ready-to-Run Model Cards + Collapsible More Cloud Models */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FiCpu size={14} color="#2563eb" /> Ready-to-Run Models ({selectedModels.length}/5 selected)
            </span>
            <Link href="/prompt-engineer/models" style={{ fontSize: 12, fontWeight: 600, color: '#2563eb', textDecoration: 'none' }}>
              Manage API Keys &amp; Local Models →
            </Link>
          </div>

          {readyModels.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
              {readyModels.map((m) => {
                const checked = selectedModels.includes(m.id);
                const isLocal = m.provider === 'local_ollama';
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleModel(m.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 11,
                      border: checked ? '2px solid #2563eb' : '1px solid #cbd5e1',
                      background: checked ? '#eff6ff' : '#fff',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'border-color 0.15s ease, background 0.15s ease',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: checked ? '#1d4ed8' : '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.id.replace(/^[^:]+:/, '')}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                        {isLocal ? 'Local Ollama · $0.00 Free' : m.provider.toUpperCase()}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: 999,
                        background: checked ? '#2563eb' : '#dcfce7',
                        color: checked ? '#fff' : '#15803d',
                        flexShrink: 0,
                      }}
                    >
                      {checked ? 'Selected ✓' : 'Ready'}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ padding: '12px 14px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e' }}>
              No configured models detected yet. Start Ollama locally or add an API key in{' '}
              <Link href="/prompt-engineer/models" style={{ fontWeight: 700, color: '#1d4ed8' }}>Models &amp; APIs</Link>.
            </div>
          )}

          {otherModels.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowUnconfiguredModels((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                  color: '#475569',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {showUnconfiguredModels ? <FiChevronUp size={14} /> : <FiChevronDown size={14} />}
                {showUnconfiguredModels ? 'Hide' : 'Show'} {otherModels.length} additional cloud / unpulled models
              </button>

              {showUnconfiguredModels && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10, padding: 14, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  {otherModels.map((m) => {
                    const checked = selectedModels.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleModel(m.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 11px',
                          borderRadius: 8,
                          border: checked ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                          background: checked ? '#eff6ff' : '#fff',
                          color: checked ? '#1d4ed8' : '#475569',
                          fontSize: 12,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        <span>{m.label}</span>
                        <span style={{ fontSize: 10.5, padding: '2px 6px', borderRadius: 999, background: '#f1f5f9', color: '#64748b' }}>
                          {m.provider === 'local_ollama' ? 'Not Pulled' : 'Needs Key'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Row 3: Role Metadata */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
          <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Target Company (e.g. Endeavor AI)" style={INPUT_STYLE} />
          <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Target Position (e.g. Forward Deployed Engineer)" style={INPUT_STYLE} />
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location (e.g. Chicago / Remote)" style={INPUT_STYLE} />
        </div>

        {/* Row 4: Resume & JD Textareas */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Source Resume (Auto-loaded from Client or Pasted)
            </span>
            <textarea
              value={sourceResumeText}
              onChange={(e) => setSourceResumeText(e.target.value)}
              placeholder="Select a Client above to pull their Tailored Resume, or paste resume text here..."
              style={{
                minHeight: 200,
                borderRadius: 10,
                border: '1px solid #cbd5e1',
                padding: 13,
                fontSize: 12.5,
                lineHeight: 1.55,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                resize: 'vertical',
                outline: 'none',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Target Job Description
            </span>
            <textarea
              value={jobDescription}
              onChange={(e) => {
                setJobDescription(e.target.value);
                onJobDescriptionChange?.(e.target.value);
              }}
              placeholder="Paste the full Job Description here..."
              style={{
                minHeight: 200,
                borderRadius: 10,
                border: '1px solid #cbd5e1',
                padding: 13,
                fontSize: 12.5,
                lineHeight: 1.55,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                resize: 'vertical',
                outline: 'none',
              }}
            />
          </label>
        </div>

        {/* Live Progress & ETA Banner */}
        <AiRunProgressBanner
          active={running}
          title={`Benchmarking & Scoring ${selectedModels.length} Model${selectedModels.length === 1 ? '' : 's'} Side-by-Side`}
          modelLabels={selectedModels}
          onCancel={handleCancelBenchmark}
        />

        {error && (
          <div style={{ padding: '11px 14px', borderRadius: 9, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            disabled={running}
            onClick={handleRunBenchmark}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '11px 22px',
              borderRadius: 9,
              border: 'none',
              background: running ? '#94a3b8' : '#2563eb',
              color: '#fff',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: running ? 'not-allowed' : 'pointer',
            }}
          >
            <FiPlay size={14} />
            {running ? `Benchmarking ${selectedModels.length} Model${selectedModels.length === 1 ? '' : 's'}…` : `Run & Score ${selectedModels.length} Model${selectedModels.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </section>

      {/* Benchmark Results */}
      {result && (
        <section
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            padding: '24px 26px',
            boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
              Model Arena Results — Ranked Best to Worst{result.goldenProfile ? ' vs. Golden Reference' : ''}
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              {result.winnerModelId ? `🏆 Overall Winner: ${result.winnerModelId}` : 'No model succeeded.'}
              {result.bestFreeModelId ? ` · Best Zero-Cost Local/Free: ${result.bestFreeModelId}` : ''}
              {result.goldenProfile
                ? ` · Golden Baseline: ATS ${result.goldenProfile.threeLens.atsScore} / Rec ${result.goldenProfile.threeLens.recruiterScore} / HM ${result.goldenProfile.threeLens.hiringManagerScore} (${result.goldenProfile.wordCount} words, Format ${result.goldenProfile.formattingScore}/100)`
                : ''}
            </p>
          </div>

          {modelActionMessage && (
            <div style={{ padding: '10px 14px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 12.5, fontWeight: 600 }}>
              {modelActionMessage}
            </div>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  {['Rank', 'Model / Provider', '3-Lens & Overall', 'Words & Format', 'vs. Golden', 'Factual Integrity', 'Speed & Cost', 'Actions'].map((h) => (
                    <th key={h} style={{ textAlign: 'left', padding: '11px 12px', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(result.ranked || []).map((row, idx) => {
                  const isWinner = row.modelId === result.winnerModelId;
                  return (
                    <tr
                      key={row.modelId}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        background: isWinner ? '#f0fdf4' : '#fff',
                      }}
                    >
                      <td style={{ padding: '12px', fontWeight: 800, fontSize: 14, color: isWinner ? '#15803d' : '#475569' }}>
                        #{idx + 1} {isWinner ? '🏆' : ''}
                      </td>
                      <td style={{ padding: '12px' }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: '#0f172a' }}>{row.resolvedModel}</div>
                        <div style={{ fontSize: 11.5, color: '#64748b', textTransform: 'uppercase' }}>{row.provider}</div>
                      </td>
                      {row.status === 'ok' ? (
                        <>
                          <td style={{ padding: '12px' }}>
                            <ScorePill value={row.scores.overallScore} />{' '}
                            <strong style={{ marginLeft: 4, fontSize: 12 }}>{row.scores.grade}</strong>
                            {row.structure?.threeLens && (
                              <div style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>
                                ATS {row.structure.threeLens.atsScore} · Rec {row.structure.threeLens.recruiterScore} · HM {row.structure.threeLens.hiringManagerScore}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '12px', fontSize: 12 }}>
                            <div>
                              <strong>{row.structure?.formattingScore ?? row.scores.templateScore}/100</strong> fmt
                            </div>
                            <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                              {row.structure?.wordCount || 0}w · {row.structure?.bulletCount || 0} bullets
                            </div>
                          </td>
                          <td style={{ padding: '12px', fontSize: 12 }}>
                            {row.deltaVsGolden ? (
                              <div>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '3px 8px',
                                    borderRadius: 999,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    background: row.deltaVsGolden.beatsOrMatchesGolden ? '#ecfdf5' : '#fef2f2',
                                    color: row.deltaVsGolden.beatsOrMatchesGolden ? '#047857' : '#b91c1c',
                                  }}
                                >
                                  {row.deltaVsGolden.overall >= 0 ? `+${row.deltaVsGolden.overall}` : row.deltaVsGolden.overall} pts
                                </span>
                                <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                                  ATS {row.deltaVsGolden.ats >= 0 ? `+${row.deltaVsGolden.ats}` : row.deltaVsGolden.ats}
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: '#94a3b8', fontSize: 11.5 }}>No Golden</span>
                            )}
                          </td>
                          <td style={{ padding: '12px' }}>
                            <ScorePill value={row.scores.factualScore} />
                            <div style={{ fontSize: 11, color: row.scores.factualIssues.length > 0 ? '#b91c1c' : '#047857', marginTop: 3 }}>
                              {row.scores.factualIssues.length === 0 ? '0 fabrications' : `${row.scores.factualIssues.length} flag(s)`}
                            </div>
                          </td>
                          <td style={{ padding: '12px', fontSize: 12.5 }}>
                            <div><strong>{(row.latencyMs / 1000).toFixed(1)}s</strong> · {row.totalTokens.toLocaleString()} tok</div>
                            <div style={{ color: row.estimatedCostUsd === 0 ? '#047857' : '#475569', fontWeight: 600 }}>
                              {row.estimatedCostUsd === 0 ? '$0.00 (Free Local)' : `$${row.estimatedCostUsd.toFixed(4)}`}
                            </div>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => setPreviewModelId(row.modelId)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '5px 9px',
                                  borderRadius: 7,
                                  border: previewModelId === row.modelId ? '1px solid #2563eb' : '1px solid #cbd5e1',
                                  background: previewModelId === row.modelId ? '#eff6ff' : '#fff',
                                  color: previewModelId === row.modelId ? '#1d4ed8' : '#0f172a',
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                <FiEye size={12} /> Inspect
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(modelActionBusy)}
                                onClick={() => handleModelDecision(row.modelId, 'approve')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '5px 9px',
                                  borderRadius: 7,
                                  border: '1px solid #a7f3d0',
                                  background: '#ecfdf5',
                                  color: '#047857',
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                <FiThumbsUp size={11} /> Approve
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(modelActionBusy)}
                                onClick={() => handleModelDecision(row.modelId, 'disapprove')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '5px 9px',
                                  borderRadius: 7,
                                  border: '1px solid #fecaca',
                                  background: '#fef2f2',
                                  color: '#b91c1c',
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                <FiThumbsDown size={11} /> Disapprove
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <td colSpan={6} style={{ padding: '12px', color: '#b91c1c', fontSize: 12.5 }}>
                          <FiAlertTriangle style={{ verticalAlign: -2, marginRight: 6 }} />
                          {row.error}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Multi-AI Judge Votes for Model Arena */}
          {Array.isArray(result.aiJudges) && result.aiJudges.length > 0 && (
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 7 }}>
                <FiCpu color="#2563eb" /> AI Judge Panel Votes ({result.aiJudges.length})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
                {result.aiJudges.map((j, idx) => (
                  <div
                    key={`${j.modelId}-${idx}`}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 12,
                      padding: 14,
                      background: '#f8fafc',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13, color: '#0f172a' }}>Judge #{idx + 1}: {j.resolvedModel}</strong>
                      {j.status === 'ok' && j.evaluation?.winnerModelId && (
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#dcfce7', color: '#166534' }}>
                          Winner: {j.evaluation.winnerModelId}
                        </span>
                      )}
                    </div>
                    {j.status !== 'ok' ? (
                      <span style={{ fontSize: 12, color: '#b91c1c' }}>{j.error}</span>
                    ) : (
                      <>
                        {j.evaluation?.comparisonSummary && (
                          <p style={{ margin: 0, fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                            {j.evaluation.comparisonSummary}
                          </p>
                        )}
                        {(j.evaluation?.modelReviews || []).map((rev) => (
                          <div key={rev.modelId} style={{ fontSize: 11.5, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 10px' }}>
                            <strong>{rev.modelId}</strong> — <span style={{ color: rev.verdict === 'PASS' ? '#047857' : '#b91c1c', fontWeight: 700 }}>{rev.verdict} ({rev.score}/100)</span>
                            {rev.note ? <div style={{ color: '#475569', marginTop: 2 }}>{rev.note}</div> : null}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {previewRow && previewRow.status === 'ok' && (
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
                    Saved ApplyLoop Template Preview — {previewRow.resolvedModel} ({previewRow.provider})
                  </h4>
                  <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                    {previewRow.scores.nitPickySummary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(previewRow.resumeText);
                    setCopiedId(previewRow.modelId);
                    setTimeout(() => setCopiedId(''), 1800);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 13px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <FiCopy size={13} />
                  {copiedId === previewRow.modelId ? 'Copied!' : 'Copy Resume Text'}
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(previewRow.scores.templateChecks || []).map((chk) => (
                  <span
                    key={chk.key}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 600,
                      background: chk.passed ? '#ecfdf5' : '#fef2f2',
                      color: chk.passed ? '#047857' : '#b91c1c',
                    }}
                  >
                    {chk.passed ? <FiCheckCircle size={12} /> : <FiAlertTriangle size={12} />}
                    {chk.label}
                  </span>
                ))}
              </div>

              <ApplyLoopResumePreview
                resumeText={previewRow.resumeText}
                clientInfo={clientContext}
                title={`${previewRow.resolvedModel} Output`}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
