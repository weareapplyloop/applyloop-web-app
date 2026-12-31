import { useCallback, useEffect, useState } from 'react';
import { FiMessageSquare, FiRefreshCw, FiSend, FiUser } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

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

export default function ClientDirectChatPanel({ readOnly = false }) {
  const [threads, setThreads] = useState([]);
  const [activeKey, setActiveKey] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const loadThreads = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/messages/client-applicant', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load client chat.');
      const list = data.threads || [];
      setThreads(list);
      setActiveKey((prev) => prev || list[0]?.threadKey || '');
    } catch (err) {
      if (!silent) setError(err.message || 'Unable to load client chat.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadThreads(false);
    const timer = window.setInterval(() => loadThreads(true), 8000);
    return () => window.clearInterval(timer);
  }, [loadThreads]);

  const activeThread = threads.find((t) => t.threadKey === activeKey) || threads[0] || null;

  const handleSend = async (e) => {
    e.preventDefault();
    if (readOnly || !activeThread || !draft.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/messages/client-applicant', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientId: activeThread.clientId,
          applicantId: activeThread.applicantId,
          body: draft.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to send message.');
      setDraft('');
      await loadThreads(true);
    } catch (err) {
      setError(err.message || 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 24, background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0' }}>
        Loading client conversations...
      </div>
    );
  }

  if (threads.length === 0) {
    return (
      <div style={{ padding: 32, textAlign: 'center', background: '#fff', borderRadius: 16, border: '1px dashed #cbd5e1' }}>
        <FiMessageSquare style={{ width: 28, height: 28, color: '#94a3b8', margin: '0 auto 10px' }} />
        <p style={{ fontWeight: 600, color: '#0f172a', margin: 0 }}>No assigned clients to message yet</p>
        <p style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>
          Once a Client is matched to you, your direct chat thread will appear here.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) minmax(0, 1fr)', gap: 16 }}>
      <div style={{ background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ fontSize: 12, textTransform: 'uppercase', color: '#64748b' }}>Assigned Clients</strong>
          <button
            type="button"
            onClick={() => loadThreads(false)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}
            title="Refresh chats"
          >
            <FiRefreshCw />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {threads.map((thread) => {
            const active = activeThread?.threadKey === thread.threadKey;
            return (
              <button
                key={thread.threadKey}
                type="button"
                onClick={() => setActiveKey(thread.threadKey)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 12,
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  background: active ? '#eff6ff' : 'transparent',
                  color: active ? '#1e50c3' : '#334155',
                }}
              >
                <FiUser />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{thread.clientName}</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    {thread.messages.length} message{thread.messages.length === 1 ? '' : 's'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', minHeight: 420 }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid #e2e8f0' }}>
          <strong style={{ fontSize: 14, color: '#0f172a' }}>{activeThread?.clientName}</strong>
          <div style={{ fontSize: 12, color: '#64748b' }}>{activeThread?.clientEmail}</div>
        </div>

        {error && (
          <div style={{ margin: '10px 16px 0', padding: '8px 12px', borderRadius: 10, background: '#fef2f2', color: '#b91c1c', fontSize: 12 }}>
            {error}
          </div>
        )}

        <div style={{ flex: 1, padding: 16, overflowY: 'auto', maxHeight: 360, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(activeThread?.messages || []).length === 0 ? (
            <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, marginTop: 40 }}>
              No messages yet with {activeThread?.clientName}. Start the conversation below.
            </p>
          ) : (
            activeThread.messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  alignSelf: msg.isMine ? 'flex-end' : 'flex-start',
                  maxWidth: '78%',
                  padding: '10px 14px',
                  borderRadius: 14,
                  background: msg.isMine ? '#1e50c3' : '#f1f5f9',
                  color: msg.isMine ? '#ffffff' : '#0f172a',
                  fontSize: 13,
                  lineHeight: 1.5,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.85, marginBottom: 4 }}>
                  {msg.isMine ? 'You' : msg.senderName}
                </div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{msg.body}</div>
                <div style={{ fontSize: 10, opacity: 0.7, marginTop: 4 }}>
                  {msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}
                </div>
              </div>
            ))
          )}
        </div>

        {!readOnly && (
          <form onSubmit={handleSend} style={{ padding: 12, borderTop: '1px solid #e2e8f0', display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message ${activeThread?.clientName || 'Client'}...`}
              style={{ flex: 1, borderRadius: 10, border: '1px solid #cbd5e1', padding: '10px 12px', fontSize: 13 }}
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                borderRadius: 10,
                border: 'none',
                background: '#1e50c3',
                color: '#fff',
                padding: '10px 16px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                opacity: !draft.trim() || sending ? 0.5 : 1,
              }}
            >
              <FiSend />
              {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
