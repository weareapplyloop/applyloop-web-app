import { useEffect, useState } from 'react';
import {
  FiAward,
  FiCheckCircle,
  FiCpu,
  FiFileText,
  FiPlay,
  FiUser,
  FiAlertTriangle,
  FiEye,
  FiCopy,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';
import ApplyLoopResumePreview from '../../shared/components/ApplyLoopResumePreview';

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
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [previewModelId, setPreviewModelId] = useState('');
  const [copiedId, setCopiedId] = useState('');

  // Auto-select up to 2 configured models (preferring local Ollama + first configured cloud/HF model)
  useEffect(() => {
    if (selectedModels.length > 0 || models.length === 0) return;
    const configured = models.filter((m) => m.configured);
    const defaults = (configured.length > 0 ? configured : models).slice(0, 2).map((m) => m.id);
    setSelectedModels(defaults);
  }, [models, selectedModels.length]);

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

    setRunning(true);
    setResult(null);
    try {
      const data = await apiRequest('/api/prompt-engineer/benchmark', {
        method: 'POST',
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
        }),
      });
      setResult(data);
      const firstOk = (data.ranked || []).find((r) => r.status === 'ok');
      setPreviewModelId(firstOk?.modelId || '');
    } catch (err) {
      setError(err.message || 'Benchmark failed.');
    } finally {
      setRunning(false);
    }
  };

  const previewRow = (result?.ranked || []).find((r) => r.modelId === previewModelId) || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Intro Banner */}
      <div
        style={{
          background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
          border: '1px solid #c7d2fe',
          borderRadius: 14,
          padding: '18px 22px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <FiAward color="#4f46e5" /> Multi-Model Resume Benchmark &amp; Scoring Arena
          </div>
          <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
            Run the exact same Client Resume + Job Description across up to 5 models (Local Ollama, Hugging Face Free, OpenAI, Claude, Gemini, Groq) and score them objectively on <strong>ATS/JD Match (40%)</strong>, <strong>Factual Integrity (35%)</strong>, and <strong>Saved ApplyLoop Template Compliance (25%)</strong>.
          </div>
        </div>
      </div>

      {/* Setup Card */}
      <section
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 14,
          padding: '22px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        {/* Row 1: Client Dropdown + Prompt Selector */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: 6 }}>
              <FiUser size={13} /> Load Resume from Client (or Paste Below)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                value={selectedClientId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedClientId(cid);
                  if (cid) handleLoadClientResume(cid, resumeSourceType);
                }}
                style={{
                  flex: 1,
                  height: 40,
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  padding: '0 10px',
                  fontSize: 13,
                  background: '#fff',
                }}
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
                  style={{
                    width: 145,
                    height: 40,
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    padding: '0 8px',
                    fontSize: 12.5,
                    background: '#f8fafc',
                  }}
                >
                  <option value="tailored">Tailored Resume</option>
                  <option value="original">Original Resume</option>
                </select>
              )}
            </div>
            {loadingClientResume && <span style={{ fontSize: 12, color: '#2563eb' }}>Loading client resume...</span>}
            {clientResumeNotice && <span style={{ fontSize: 12, color: '#047857' }}>{clientResumeNotice}</span>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: 6 }}>
              <FiFileText size={13} /> Prompt Template to Evaluate
            </label>
            <select
              value={selectedPromptVersionId}
              onChange={(e) => setSelectedPromptVersionId(e.target.value)}
              style={{
                height: 40,
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                padding: '0 10px',
                fontSize: 13,
                background: '#fff',
              }}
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
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: '#334155', marginTop: 2 }}>
              <input
                type="checkbox"
                checked={enforceSavedTemplate}
                onChange={(e) => setEnforceSavedTemplate(e.target.checked)}
              />
              Strictly enforce Saved ApplyLoop Master Resume Template format
            </label>
          </div>
        </div>

        {/* Row 2: Model Checkboxes (pick up to 5) */}
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FiCpu size={13} /> Select Models to Compare &amp; Score ({selectedModels.length}/5 selected)
            </span>
            <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500 }}>
              Green badge = Ready now · Includes Local Ollama ($0.00) &amp; Hugging Face Free
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {models.map((m) => {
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
                    padding: '7px 12px',
                    borderRadius: 9,
                    border: checked ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: checked ? '#eff6ff' : '#fff',
                    color: checked ? '#1d4ed8' : '#334155',
                    fontSize: 12.5,
                    fontWeight: checked ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  <span>{m.label}</span>
                  {m.configured ? (
                    <span style={{ fontSize: 10.5, padding: '2px 6px', borderRadius: 999, background: '#dcfce7', color: '#15803d', fontWeight: 700 }}>
                      Ready
                    </span>
                  ) : (
                    <span style={{ fontSize: 10.5, padding: '2px 6px', borderRadius: 999, background: '#f1f5f9', color: '#64748b' }}>
                      Add Key
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Role Metadata */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Target Company (e.g. Stripe)"
            style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 13 }}
          />
          <input
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            placeholder="Target Position (e.g. Senior Security Analyst)"
            style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 13 }}
          />
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location (e.g. Remote US)"
            style={{ height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 13 }}
          />
        </div>

        {/* Row 4: Resume & JD Textareas */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Source Resume (Auto-loaded from Client or Pasted)
            </span>
            <textarea
              value={sourceResumeText}
              onChange={(e) => setSourceResumeText(e.target.value)}
              placeholder="Select a Client above to pull their Tailored Resume, or paste resume text here..."
              style={{
                minHeight: 190,
                borderRadius: 9,
                border: '1px solid #cbd5e1',
                padding: 12,
                fontSize: 12.5,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                resize: 'vertical',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Target Job Description
            </span>
            <textarea
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the full Job Description here..."
              style={{
                minHeight: 190,
                borderRadius: 9,
                border: '1px solid #cbd5e1',
                padding: 12,
                fontSize: 12.5,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                resize: 'vertical',
              }}
            />
          </label>
        </div>

        {error && (
          <div style={{ padding: '10px 14px', borderRadius: 9, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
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
            {running ? `Running & Scoring ${selectedModels.length} Models...` : `Run & Score ${selectedModels.length} Model${selectedModels.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </section>

      {/* Benchmark Results Table + Saved Template Preview */}
      {result && (
        <section
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                Benchmark Results — Ranked Best to Worst
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                {result.winnerModelId ? `Winner: ${result.winnerModelId}` : 'No model succeeded.'}
                {result.bestFreeModelId ? ` · Best Zero-Cost Local/Free: ${result.bestFreeModelId}` : ''}
              </p>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  {['Rank', 'Model / Provider', 'Overall', 'ATS & JD', 'Factual Integrity', 'Template', 'Speed & Cost', 'Preview'].map((h) => (
                    <th key={h} style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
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
                          </td>
                          <td style={{ padding: '12px' }}>
                            <ScorePill value={row.scores.atsScore} />
                            <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                              {row.scores.matchedKeywordsCount}/{row.scores.totalKeywordsCount} JD skills
                            </div>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <ScorePill value={row.scores.factualScore} />
                            <div style={{ fontSize: 11, color: row.scores.factualIssues.length > 0 ? '#b91c1c' : '#047857', marginTop: 3 }}>
                              {row.scores.factualIssues.length === 0 ? '0 fabrications' : `${row.scores.factualIssues.length} flag(s)`}
                            </div>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <ScorePill value={row.scores.templateScore} />
                          </td>
                          <td style={{ padding: '12px', fontSize: 12.5 }}>
                            <div><strong>{(row.latencyMs / 1000).toFixed(1)}s</strong> · {row.totalTokens.toLocaleString()} tok</div>
                            <div style={{ color: row.estimatedCostUsd === 0 ? '#047857' : '#475569', fontWeight: 600 }}>
                              {row.estimatedCostUsd === 0 ? '$0.00 (Free Local)' : `$${row.estimatedCostUsd.toFixed(4)}`}
                            </div>
                          </td>
                          <td style={{ padding: '12px' }}>
                            <button
                              type="button"
                              onClick={() => setPreviewModelId(row.modelId)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '6px 11px',
                                borderRadius: 7,
                                border: previewModelId === row.modelId ? '1px solid #2563eb' : '1px solid #cbd5e1',
                                background: previewModelId === row.modelId ? '#eff6ff' : '#fff',
                                color: previewModelId === row.modelId ? '#1d4ed8' : '#0f172a',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <FiEye size={13} /> Inspect
                            </button>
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

              {/* Template Checklist Chips */}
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
