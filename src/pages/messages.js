import { useCallback, useEffect, useState } from 'react';
import { FiMessageSquare, FiRefreshCw, FiSend, FiUser } from 'react-icons/fi';
import DashboardLayout from '../shared/components/DashboardLayout';
import RateApplicantButton from '../shared/components/RateApplicantButton';
import SEO from '../shared/components/SEO';
import { createClient } from '../lib/supabase/client';

async function getAccessToken() {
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

export default function ClientMessagesPage() {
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
      const token = await getAccessToken();
      const res = await fetch('/api/messages/client-applicant', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to load messages.');
      const list = payload.threads || [];
      setThreads(list);
      setActiveKey((prev) => prev || list[0]?.threadKey || '');
    } catch (err) {
      if (!silent) setError(err.message || 'Unable to load messages.');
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
    if (!activeThread || !draft.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const token = await getAccessToken();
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
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Unable to send message.');
      setDraft('');
      await loadThreads(true);
    } catch (err) {
      setError(err.message || 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <DashboardLayout>
      <SEO title="Messages | ApplyLoop" />
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">Messages with Your Applicant</h1>
            <p className="mt-1 text-sm text-slate-500">
              Stay in constant communication with the ApplyLoop Applicant assigned to your job search.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadThreads(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiRefreshCw />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading your conversations...
          </div>
        ) : threads.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <FiMessageSquare className="mx-auto h-10 w-10 text-slate-300" />
            <h2 className="mt-4 text-base font-bold text-slate-900">No Matched Applicant Yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              As soon as ApplyLoop matches an Applicant to your account, your live chat will appear right here.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            <aside className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2">
              <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Matched Applicant{threads.length > 1 ? 's' : ''}
              </p>
              {threads.map((thread) => (
                <button
                  key={thread.threadKey}
                  type="button"
                  onClick={() => setActiveKey(thread.threadKey)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition ${
                    activeThread?.threadKey === thread.threadKey
                      ? 'bg-blue-50 text-[#1E50C3]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
                    <FiUser />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{thread.applicantName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {thread.messages.length} message{thread.messages.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </button>
              ))}
            </aside>

            <section className="flex min-h-[480px] flex-col rounded-2xl border border-slate-200 bg-white">
              <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">{activeThread?.applicantName}</h2>
                  <p className="text-xs text-slate-500">Assigned ApplyLoop Applicant</p>
                </div>
                {activeThread?.applicantId && (
                  <RateApplicantButton
                    applicantId={activeThread.applicantId}
                    applicantName={activeThread.applicantName}
                    size="sm"
                  />
                )}
              </header>

              <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[420px]">
                {(activeThread?.messages || []).length === 0 ? (
                  <p className="py-12 text-center text-sm text-slate-400">
                    No messages yet. Say hello or share preferences, target companies, or questions below!
                  </p>
                ) : (
                  activeThread.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                          msg.isMine
                            ? 'bg-[#1E50C3] text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        <p className={`text-[11px] font-semibold mb-1 ${msg.isMine ? 'text-blue-100' : 'text-slate-500'}`}>
                          {msg.isMine ? 'You' : msg.senderName}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        <p className={`mt-1.5 text-[10px] ${msg.isMine ? 'text-blue-200' : 'text-slate-400'}`}>
                          {msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSend} className="border-t border-slate-200 p-4 flex gap-3">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a message to your Applicant..."
                  className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#1E50C3]"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1E50C3] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1946AD] disabled:opacity-50"
                >
                  <FiSend />
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </form>
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
