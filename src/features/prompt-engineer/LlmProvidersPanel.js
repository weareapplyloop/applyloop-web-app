import { useEffect, useState } from 'react';
import {
  FiCheckCircle,
  FiCpu,
  FiKey,
  FiRefreshCw,
  FiSave,
  FiStar,
  FiZap,
  FiAlertCircle,
  FiGlobe,
} from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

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
    throw new Error(payload.error || 'Request failed.');
  }
  return payload;
}

const PROVIDER_BADGE_COLORS = {
  local_ollama: { bg: '#ecfdf5', text: '#047857', border: '#6ee7b7' },
  openai: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  anthropic: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
  gemini: { bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe' },
  groq: { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca' },
  huggingface: { bg: '#fefce8', text: '#a16207', border: '#fef08a' },
  openrouter: { bg: '#f5f3ff', text: '#6d28d9', border: '#ddd6fe' },
  custom: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

export default function LlmProvidersPanel() {
  const [providers, setProviders] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [noticeByKey, setNoticeByKey] = useState({});

  const loadProviders = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/prompt-engineer/providers');
      const list = data.providers || [];
      setProviders(list);
      const nextDrafts = {};
      list.forEach((p) => {
        nextDrafts[p.providerKey] = {
          displayName: p.displayName || p.providerKey,
          apiKey: '',
          baseUrl: p.baseUrl || '',
          defaultModel: p.defaultModel || '',
          enabledModelsText: (p.enabledModels || []).join(', '),
          isEnabled: Boolean(p.isEnabled),
          isDefault: Boolean(p.isDefault),
        };
      });
      setDrafts(nextDrafts);
    } catch (err) {
      setError(err.message || 'Unable to load LLM providers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProviders();
  }, []);

  const updateDraft = (providerKey, field, value) => {
    setDrafts((prev) => ({
      ...prev,
      [providerKey]: {
        ...(prev[providerKey] || {}),
        [field]: value,
      },
    }));
  };

  const handleSave = async (providerKey, overrides = {}) => {
    const draft = drafts[providerKey];
    if (!draft) return;

    setBusyKey(`save:${providerKey}`);
    setNoticeByKey((prev) => ({ ...prev, [providerKey]: null }));
    try {
      const enabledModels = String(draft.enabledModelsText || '')
        .split(/[\n,]+/)
        .map((m) => m.trim())
        .filter(Boolean);

      const body = {
        providerKey,
        displayName: draft.displayName,
        baseUrl: draft.baseUrl,
        defaultModel: draft.defaultModel,
        enabledModels,
        isEnabled: overrides.isEnabled ?? draft.isEnabled,
        isDefault: overrides.isDefault ?? draft.isDefault,
      };
      if (draft.apiKey && draft.apiKey.trim()) {
        body.apiKey = draft.apiKey.trim();
      }

      const result = await apiRequest('/api/prompt-engineer/providers', {
        method: 'POST',
        body: JSON.stringify(body),
      });

      setNoticeByKey((prev) => ({
        ...prev,
        [providerKey]: {
          type: 'success',
          text: overrides.isDefault
            ? `${draft.displayName} is now the active default LLM across ApplyLoop.`
            : result.message || 'Provider configuration saved.',
        },
      }));
      await loadProviders();
    } catch (err) {
      setNoticeByKey((prev) => ({
        ...prev,
        [providerKey]: { type: 'error', text: err.message || 'Failed to save provider.' },
      }));
    } finally {
      setBusyKey('');
    }
  };

  const handleTest = async (providerKey) => {
    const draft = drafts[providerKey];
    setBusyKey(`test:${providerKey}`);
    setNoticeByKey((prev) => ({ ...prev, [providerKey]: null }));
    try {
      const body = {
        providerKey,
        baseUrl: draft?.baseUrl || undefined,
        model: draft?.defaultModel || undefined,
      };
      if (draft?.apiKey && draft.apiKey.trim()) {
        body.apiKey = draft.apiKey.trim();
      }
      const result = await apiRequest('/api/prompt-engineer/providers', {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      setNoticeByKey((prev) => ({
        ...prev,
        [providerKey]: {
          type: result.ok ? 'success' : 'error',
          text: result.ok
            ? `Connected to ${result.model} (${result.latencyMs}ms): "${result.sampleReply}"`
            : result.error || 'Connection test failed.',
        },
      }));
      await loadProviders();
    } catch (err) {
      setNoticeByKey((prev) => ({
        ...prev,
        [providerKey]: { type: 'error', text: err.message || 'Test request failed.' },
      }));
    } finally {
      setBusyKey('');
    }
  };

  const activeDefault = providers.find((p) => p.isDefault && (p.hasApiKey || p.hasEnvKey));
  const configuredCount = providers.filter((p) => p.hasApiKey || p.hasEnvKey).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Live Routing Status Banner */}
      <div
        style={{
          background: activeDefault
            ? 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)'
            : 'linear-gradient(135deg, #fffbeb 0%, #fff 100%)',
          border: `1px solid ${activeDefault ? '#bfdbfe' : '#fde68a'}`,
          borderRadius: 14,
          padding: '20px 24px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: activeDefault ? '#1d4ed8' : '#d97706',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 20,
              flexShrink: 0,
            }}
          >
            <FiCpu />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
              {activeDefault
                ? `Active Default LLM: ${activeDefault.displayName} (${activeDefault.defaultModel})`
                : configuredCount > 0
                  ? `${configuredCount} Provider${configuredCount > 1 ? 's' : ''} Configured — Select a Default`
                  : 'No Live LLM API Key Configured Yet'}
            </div>
            <div style={{ fontSize: 13, color: '#475569', marginTop: 3 }}>
              {activeDefault
                ? 'Live LLM powers Workshop Match & JD Decomposition, Prompt Testing, Tailored Resume Generation, Nit-Picky Audits, Cover Letters, and Admin Resume Studio.'
                : 'Add any provider API key below (OpenAI, Claude, Gemini, Groq, Hugging Face, OpenRouter, or Custom) to switch ApplyLoop from deterministic fallback to live LLM intelligence.'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={loadProviders}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '9px 14px',
            borderRadius: 9,
            border: '1px solid #cbd5e1',
            background: '#fff',
            color: '#1e293b',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <FiRefreshCw />
          Refresh
        </button>
      </div>

      {error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 32, textAlign: 'center', color: '#64748b', fontSize: 14 }}>
          Loading LLM providers and model catalog...
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(460px, 1fr))',
            gap: 18,
          }}
        >
          {providers.map((provider) => {
            const draft = drafts[provider.providerKey] || {};
            const badge = PROVIDER_BADGE_COLORS[provider.providerKey] || PROVIDER_BADGE_COLORS.custom;
            const notice = noticeByKey[provider.providerKey];
            const isConnected = provider.hasApiKey || provider.hasEnvKey;
            const isSaving = busyKey === `save:${provider.providerKey}`;
            const isTesting = busyKey === `test:${provider.providerKey}`;

            return (
              <section
                key={provider.providerKey}
                style={{
                  background: '#fff',
                  border: provider.isDefault ? '2px solid #2563eb' : '1px solid #e2e8f0',
                  borderRadius: 14,
                  padding: '22px 24px',
                  boxShadow: provider.isDefault
                    ? '0 8px 24px rgba(37,99,235,0.08)'
                    : '0 1px 3px rgba(15,23,42,0.04)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                }}
              >
                {/* Card Header */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                        {provider.displayName}
                      </h3>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: 999,
                          background: badge.bg,
                          color: badge.text,
                          border: `1px solid ${badge.border}`,
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em',
                        }}
                      >
                        {provider.providerKey}
                      </span>
                      {provider.isDefault && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: '#dbeafe',
                            color: '#1d4ed8',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <FiStar size={11} /> Default
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                      {provider.hasApiKey
                        ? `Saved key: ${provider.maskedApiKey}`
                        : provider.hasEnvKey
                          ? `Using server env (${provider.envKey})`
                          : `No key configured (env: ${provider.envKey})`}
                    </div>
                  </div>

                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 12,
                      fontWeight: 600,
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: isConnected ? '#ecfdf5' : '#f8fafc',
                      color: isConnected ? '#047857' : '#64748b',
                      border: `1px solid ${isConnected ? '#a7f3d0' : '#e2e8f0'}`,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isConnected ? <FiCheckCircle size={13} /> : <FiAlertCircle size={13} />}
                    {isConnected ? 'Configured' : 'Not Connected'}
                  </span>
                </div>

                {/* Fields */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {provider.providerKey === 'local_ollama' ? (
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: 10,
                        background: provider.localReachable ? '#ecfdf5' : '#fffbeb',
                        border: `1px solid ${provider.localReachable ? '#a7f3d0' : '#fde68a'}`,
                        fontSize: 12.5,
                        color: provider.localReachable ? '#065f46' : '#92400e',
                      }}
                    >
                      <strong>Zero-Cost Local Runtime (No API Key Needed)</strong>
                      <div style={{ marginTop: 4 }}>
                        {provider.localReachable
                          ? `Detected ${provider.localInstalledModels?.length || 0} local model(s) on this machine: ${(provider.localInstalledModels || []).map((m) => `${m.name}${m.sizeGb ? ` (${m.sizeGb}GB)` : ''}`).join(', ')}.`
                          : 'Start Ollama locally (ollama serve) to run free zero-cost models on your machine.'}
                      </div>
                      <div style={{ marginTop: 5, fontSize: 11.5, opacity: 0.9 }}>
                        Tip: Pull stronger models anytime with <code>ollama pull qwen2.5:14b</code> or <code>ollama pull qwen2.5:32b</code>.
                      </div>
                    </div>
                  ) : (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <FiKey size={13} /> API Key {provider.hasApiKey ? '(leave blank to keep saved key)' : ''}
                      </span>
                      <input
                        type="password"
                        value={draft.apiKey || ''}
                        placeholder={
                          provider.hasApiKey
                            ? provider.maskedApiKey
                            : provider.providerKey === 'huggingface'
                              ? 'Paste free HF token (hf_...) from huggingface.co/settings/tokens'
                              : `Paste ${provider.displayName} API key...`
                        }
                        onChange={(e) => updateDraft(provider.providerKey, 'apiKey', e.target.value)}
                        style={{
                          height: 40,
                          borderRadius: 8,
                          border: '1px solid #cbd5e1',
                          padding: '0 12px',
                          fontSize: 13,
                          color: '#0f172a',
                          background: '#fff',
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                      />
                    </label>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Default Model</span>
                      {provider.catalogModels?.length > 0 ? (
                        <select
                          value={draft.defaultModel || ''}
                          onChange={(e) => updateDraft(provider.providerKey, 'defaultModel', e.target.value)}
                          style={{
                            height: 40,
                            borderRadius: 8,
                            border: '1px solid #cbd5e1',
                            padding: '0 10px',
                            fontSize: 13,
                            color: '#0f172a',
                            background: '#fff',
                            width: '100%',
                          }}
                        >
                          {Array.from(
                            new Set([
                              ...(provider.catalogModels || []),
                              ...(provider.enabledModels || []),
                              draft.defaultModel,
                            ].filter(Boolean))
                          ).map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          value={draft.defaultModel || ''}
                          placeholder="e.g. my-model-v1"
                          onChange={(e) => updateDraft(provider.providerKey, 'defaultModel', e.target.value)}
                          style={{
                            height: 40,
                            borderRadius: 8,
                            border: '1px solid #cbd5e1',
                            padding: '0 12px',
                            fontSize: 13,
                            color: '#0f172a',
                            background: '#fff',
                            width: '100%',
                            boxSizing: 'border-box',
                          }}
                        />
                      )}
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <FiGlobe size={12} /> Base URL
                      </span>
                      <input
                        value={draft.baseUrl || ''}
                        placeholder="https://api.openai.com/v1"
                        onChange={(e) => updateDraft(provider.providerKey, 'baseUrl', e.target.value)}
                        style={{
                          height: 40,
                          borderRadius: 8,
                          border: '1px solid #cbd5e1',
                          padding: '0 12px',
                          fontSize: 12,
                          color: '#0f172a',
                          background: '#fff',
                          width: '100%',
                          boxSizing: 'border-box',
                        }}
                      />
                    </label>
                  </div>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                      Enabled Models (comma-separated — appear in Prompt Testing &amp; Deploy dropdowns)
                    </span>
                    <input
                      value={draft.enabledModelsText || ''}
                      placeholder="gpt-4o, gpt-4o-mini, o3-mini"
                      onChange={(e) => updateDraft(provider.providerKey, 'enabledModelsText', e.target.value)}
                      style={{
                        height: 38,
                        borderRadius: 8,
                        border: '1px solid #cbd5e1',
                        padding: '0 12px',
                        fontSize: 12,
                        color: '#334155',
                        background: '#f8fafc',
                        width: '100%',
                        boxSizing: 'border-box',
                      }}
                    />
                  </label>
                </div>

                {/* Last test status or live notice */}
                {notice ? (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      fontSize: 12,
                      lineHeight: 1.45,
                      background: notice.type === 'success' ? '#ecfdf5' : '#fef2f2',
                      border: `1px solid ${notice.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
                      color: notice.type === 'success' ? '#065f46' : '#991b1b',
                    }}
                  >
                    {notice.text}
                  </div>
                ) : provider.lastTestStatus ? (
                  <div style={{ fontSize: 12, color: provider.lastTestStatus === 'ok' ? '#047857' : '#b91c1c' }}>
                    Last test ({provider.lastTestedAt ? new Date(provider.lastTestedAt).toLocaleString() : 'recent'}):{' '}
                    <strong>{provider.lastTestStatus.toUpperCase()}</strong>
                    {provider.lastTestMessage ? ` — ${provider.lastTestMessage}` : ''}
                  </div>
                ) : null}

                {/* Action buttons */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 4, borderTop: '1px solid #f1f5f9' }}>
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => handleSave(provider.providerKey, { isEnabled: true })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: '#2563eb',
                      color: '#fff',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: busyKey ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <FiSave size={14} />
                    {isSaving ? 'Saving...' : 'Save Config'}
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => handleTest(provider.providerKey)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '9px 14px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#0f172a',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: busyKey ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <FiZap size={14} />
                    {isTesting ? 'Testing...' : 'Test Connection'}
                  </button>

                  {!provider.isDefault && isConnected && (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => handleSave(provider.providerKey, { isEnabled: true, isDefault: true })}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '9px 14px',
                        borderRadius: 8,
                        border: '1px solid #bfdbfe',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: busyKey ? 'not-allowed' : 'pointer',
                        marginLeft: 'auto',
                      }}
                    >
                      <FiStar size={14} />
                      Set as Active Default
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
