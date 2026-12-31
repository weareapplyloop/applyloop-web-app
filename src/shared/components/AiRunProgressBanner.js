import { useEffect, useState } from 'react';
import { FiCheckCircle, FiClock, FiCpu, FiLoader, FiXCircle } from 'react-icons/fi';

function estimateSecondsForModels(modelIds = []) {
  const list = Array.isArray(modelIds) ? modelIds : [modelIds].filter(Boolean);
  if (list.length === 0) return { min: 10, max: 30, label: '10–30s' };
  const hasLargeLocal = list.some((m) => /local_ollama.*(20b|27b|32b|70b)/i.test(String(m)));
  const hasLocal = list.some((m) => /local_ollama/i.test(String(m)));
  if (hasLargeLocal) {
    return { min: 25, max: 75, label: '25–75s (Local 20B+ model loading & generating)' };
  }
  if (hasLocal) {
    return { min: 10, max: 35, label: '10–35s (Local Ollama model)' };
  }
  return { min: 8, max: 25, label: '8–25s (Cloud LLM)' };
}

function formatElapsed(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function AiRunProgressBanner({
  active = false,
  title = 'Running AI Generation',
  modelLabels = [],
  stages = [
    'Preparing prompt instructions & Saved ApplyLoop Template',
    'Sending Client Resume & Job Description to LLM',
    'Generating tailored resume content',
    'Running Factual Integrity, ATS & Template checks',
  ],
  onCancel = null,
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return undefined;
    }
    setElapsed(0);
    const id = setInterval(() => {
      setElapsed((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [active]);

  if (!active) return null;

  const est = estimateSecondsForModels(modelLabels);
  const progressPct = Math.min(94, Math.max(8, Math.round((elapsed / est.max) * 90) + 8));
  const activeStageIndex =
    elapsed < 2 ? 0 : elapsed < 6 ? 1 : elapsed < Math.max(12, est.min) ? 2 : 3;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        marginTop: 16,
        marginBottom: 16,
        borderRadius: 12,
        border: '1px solid #93c5fd',
        background: 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)',
        padding: '18px 20px',
        boxShadow: '0 6px 20px rgba(37, 99, 235, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
      }}
    >
      {/* Top Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: '#2563eb',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 17,
              animation: 'spin 1.1s linear infinite',
            }}
          >
            <FiLoader />
          </span>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0f172a' }}>{title}</div>
            <div style={{ fontSize: 12.5, color: '#475569', display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <FiClock size={12} /> Elapsed: <strong>{formatElapsed(elapsed)}</strong>
              </span>
              <span>·</span>
              <span>Est. {est.label}</span>
            </div>
          </div>
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 8,
              border: '1px solid #fca5a5',
              background: '#fff',
              color: '#b91c1c',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <FiXCircle size={13} /> Cancel Run
          </button>
        )}
      </div>

      {/* Animated Progress Bar */}
      <div style={{ height: 8, borderRadius: 999, background: '#dbeafe', overflow: 'hidden' }}>
        <div
          style={{
            width: `${progressPct}%`,
            height: '100%',
            borderRadius: 999,
            background: 'linear-gradient(90deg, #2563eb 0%, #6366f1 100%)',
            transition: 'width 0.8s ease',
          }}
        />
      </div>

      {/* Active Models */}
      {modelLabels.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <FiCpu size={12} /> Running:
          </span>
          {modelLabels.map((m) => (
            <span
              key={m}
              style={{
                padding: '3px 9px',
                borderRadius: 999,
                background: '#fff',
                border: '1px solid #bfdbfe',
                color: '#1d4ed8',
                fontSize: 11.5,
                fontWeight: 600,
              }}
            >
              {m}
            </span>
          ))}
        </div>
      )}

      {/* Stage Checklist */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
        {stages.map((label, idx) => {
          const done = idx < activeStageIndex;
          const current = idx === activeStageIndex;
          return (
            <div
              key={label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '7px 10px',
                borderRadius: 8,
                background: current ? '#fff' : done ? '#ecfdf5' : 'rgba(255,255,255,0.55)',
                border: `1px solid ${current ? '#93c5fd' : done ? '#a7f3d0' : '#e2e8f0'}`,
                fontSize: 12,
                color: done ? '#047857' : current ? '#1e3a8a' : '#64748b',
                fontWeight: current ? 700 : 500,
              }}
            >
              {done ? (
                <FiCheckCircle size={13} color="#059669" style={{ flexShrink: 0 }} />
              ) : current ? (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#2563eb',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#cbd5e1',
                    flexShrink: 0,
                  }}
                />
              )}
              <span>{label}</span>
            </div>
          );
        })}
      </div>

      <style jsx>{`
        @keyframes spin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}
