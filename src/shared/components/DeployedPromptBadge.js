import { useEffect, useState } from 'react';
import { FiLock, FiLayers, FiGlobe, FiUser } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

/**
 * Read-only, locked (grayed-out) display of the active Prompt Dept template
 * attached to the selected Client — defaulting to the current Global Prompt
 * for all profiles unless a Domain or Client Custom prompt is attached.
 */
export default function DeployedPromptBadge({
  clientId = '',
  clientName = '',
  compact = false,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const supabase = createClient();
        const { data: sessionData } = (await supabase?.auth?.getSession?.()) || {};
        const token = sessionData?.session?.access_token;
        if (!token) return;

        const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
        const res = await fetch(`/api/prompts/deployed${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const payload = await res.json().catch(() => null);
        if (active && res.ok && payload) {
          setData(payload);
        }
      } catch {
        // fail quietly with default label
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [clientId]);

  const activePrompt = data?.activePrompt || null;
  const globalPrompt = data?.hierarchy?.global || null;
  const scope = activePrompt?.scope || 'global';

  const ScopeIcon =
    scope === 'client' ? FiUser : scope === 'domain' ? FiGlobe : FiLayers;

  const scopeBadgeLabel =
    scope === 'client'
      ? 'Client Custom Prompt'
      : scope === 'domain'
        ? `Domain Prompt${activePrompt?.domainLabel ? ` · ${activePrompt.domainLabel}` : ''}`
        : 'Global Prompt (Default)';

  const promptDisplayValue = loading
    ? 'Loading deployed prompt…'
    : `${activePrompt?.name || 'ApplyLoop Global Prompt'} (${activePrompt?.versionLabel || 'v1'})${
        activePrompt?.isDeployed === false
          ? ` — ${String(activePrompt?.status || 'draft').toUpperCase()}`
          : ' — Deployed'
      }`;

  return (
    <div
      style={{
        marginTop: compact ? 10 : 14,
        padding: compact ? '12px 14px' : '14px 16px',
        borderRadius: 12,
        border: '1px solid #cbd5e1',
        background: '#f8fafc',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 8,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 700,
            color: '#475569',
            textTransform: 'uppercase',
            letterSpacing: '0.03em',
          }}
        >
          <FiLock size={12} />
          Active Deployed Prompt (Locked · Prompt Dept Managed)
        </span>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '3px 9px',
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 700,
            background:
              scope === 'client'
                ? '#ede9fe'
                : scope === 'domain'
                  ? '#dbeafe'
                  : '#e2e8f0',
            color:
              scope === 'client'
                ? '#5b21b6'
                : scope === 'domain'
                  ? '#1d4ed8'
                  : '#334155',
          }}
        >
          <ScopeIcon size={11} />
          {scopeBadgeLabel}
        </span>
      </div>

      {/* Grayed-out, read-only locked field */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <FiLock
          size={14}
          style={{
            position: 'absolute',
            left: 12,
            color: '#94a3b8',
            pointerEvents: 'none',
          }}
        />
        <input
          type="text"
          readOnly
          disabled
          aria-label="Active deployed prompt (read-only)"
          value={promptDisplayValue}
          style={{
            width: '100%',
            height: 40,
            borderRadius: 9,
            border: '1px solid #cbd5e1',
            background: '#e2e8f0',
            color: '#475569',
            padding: '0 14px 0 36px',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'not-allowed',
            userSelect: 'none',
            boxSizing: 'border-box',
          }}
        />
      </div>

      <div
        style={{
          marginTop: 7,
          fontSize: 12,
          color: '#64748b',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span>
          {clientId
            ? scope === 'client'
              ? `Attached to ${clientName || 'selected client'} (${
                  activePrompt?.composition === 'replace'
                    ? 'replaces Global Prompt'
                    : `extends ${globalPrompt?.name || 'Global Prompt'}`
                }).`
              : scope === 'domain'
                ? `Auto-matched to ${clientName || 'selected client'}'s domain (${
                    activePrompt?.composition === 'replace'
                      ? 'replaces Global Prompt'
                      : `extends ${globalPrompt?.name || 'Global Prompt'}`
                  }).`
                : `${clientName || 'Selected client'} uses the current Global Prompt by default.`
            : 'All client profiles are attached to the current Global Prompt by default. Select a client to inspect any Client Custom or Domain prompt override.'}
        </span>

        {activePrompt?.modelId && (
          <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600 }}>
            Model: {activePrompt.modelId}
          </span>
        )}
      </div>
    </div>
  );
}
