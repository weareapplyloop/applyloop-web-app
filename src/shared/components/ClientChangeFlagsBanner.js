import { useCallback, useEffect, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiRefreshCw } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

async function getToken() {
  const supabase = createClient();
  if (!supabase) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token || null;
}

const TYPE_LABELS = {
  resume: 'Resume Updated',
  preferences: 'Preferences Changed',
  work_authorization: 'Work Auth Changed',
  profile: 'Profile Updated',
};

export default function ClientChangeFlagsBanner({ clientId = '', compact = false }) {
  const [flags, setFlags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ackingId, setAckingId] = useState('');

  const loadFlags = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) return;
      const params = new URLSearchParams({ unacknowledged: '1' });
      if (clientId) params.set('clientId', clientId);
      const res = await fetch(`/api/client-change-flags?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFlags(data.flags || []);
      }
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    loadFlags();
  }, [loadFlags]);

  const acknowledge = async (flagId) => {
    setAckingId(flagId);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch('/api/client-change-flags', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ flagId }),
      });
      if (res.ok) {
        setFlags((prev) => prev.filter((item) => item.id !== flagId));
      }
    } finally {
      setAckingId('');
    }
  };

  if (loading || flags.length === 0) return null;

  return (
    <div
      style={{
        marginBottom: compact ? 16 : 20,
        borderRadius: 14,
        border: '1px solid #fcd34d',
        background: '#fffbeb',
        padding: compact ? '12px 14px' : '16px 18px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#92400e', fontWeight: 700, fontSize: 13 }}>
          <FiAlertTriangle />
          <span>
            Client Update Alert{flags.length > 1 ? `s (${flags.length})` : ''} — Review Before Next Action
          </span>
        </div>
        <button
          type="button"
          onClick={loadFlags}
          style={{ border: 'none', background: 'transparent', color: '#92400e', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600 }}
        >
          <FiRefreshCw />
          Refresh
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {flags.slice(0, 5).map((flag) => (
          <div
            key={flag.id}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              background: '#ffffff',
              border: '1px solid #fde68a',
              borderRadius: 10,
              padding: '10px 12px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span
                  style={{
                    borderRadius: 999,
                    background: flag.changeType === 'resume' ? '#fee2e2' : '#fef3c7',
                    color: flag.changeType === 'resume' ? '#991b1b' : '#92400e',
                    padding: '2px 8px',
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  {TYPE_LABELS[flag.changeType] || flag.changeType}
                </span>
                <strong style={{ fontSize: 13, color: '#0f172a' }}>{flag.clientName}</strong>
                <span style={{ fontSize: 11, color: '#64748b' }}>
                  {flag.createdAt ? new Date(flag.createdAt).toLocaleString() : ''}
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#334155' }}>{flag.summary}</p>
            </div>
            <button
              type="button"
              disabled={ackingId === flag.id}
              onClick={() => acknowledge(flag.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                borderRadius: 8,
                border: '1px solid #d97706',
                background: '#ffffff',
                color: '#b45309',
                padding: '6px 10px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FiCheck />
              {ackingId === flag.id ? 'Saving...' : 'Mark Reviewed'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
