import { useCallback, useEffect, useState } from 'react';
import { FiMessageSquare, FiRefreshCw, FiSearch } from 'react-icons/fi';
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

export default function ClientApplicantChatsOversight({
  title = 'Client ↔ Applicant Messages Oversight',
  subtitle = 'Full visibility into direct conversations between Clients and matched Applicants.',
}) {
  const [threads, setThreads] = useState([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadThreads = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/messages/client-applicant', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unable to load conversations.');
      const list = data.threads || [];
      setThreads(list);
      setSelectedKey((prev) => prev || list[0]?.threadKey || '');
    } catch (err) {
      setError(err.message || 'Unable to load conversations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  const filtered = threads.filter((t) => {
    if (!search.trim()) return true;
    const text = `${t.clientName} ${t.clientEmail} ${t.applicantName} ${t.applicantEmail} ${(t.messages || []).map((m) => m.body).join(' ')}`.toLowerCase();
    return text.includes(search.toLowerCase());
  });

  const activeThread = filtered.find((t) => t.threadKey === selectedKey) || filtered[0] || null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950">{title}</h2>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={loadThreads}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FiRefreshCw />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <label className="relative block">
        <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by client, applicant, or message content..."
          className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-xs outline-none focus:border-blue-500"
        />
      </label>

      {loading ? (
        <p className="py-8 text-center text-xs text-slate-500">Loading Client ↔ Applicant threads...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
          <FiMessageSquare className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-xs text-slate-500">No Client ↔ Applicant conversation threads match this filter.</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
            {filtered.map((thread) => {
              const active = activeThread?.threadKey === thread.threadKey;
              return (
                <button
                  key={thread.threadKey}
                  type="button"
                  onClick={() => setSelectedKey(thread.threadKey)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                    active ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="truncate text-xs font-bold">{thread.clientName} ↔ {thread.applicantName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {thread.messages.length} message{thread.messages.length === 1 ? '' : 's'}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="flex max-h-96 flex-col rounded-xl border border-slate-200 bg-slate-50/50">
            <div className="border-b border-slate-200 bg-white px-4 py-3 rounded-t-xl">
              <p className="text-xs font-bold text-slate-900">
                Client: {activeThread?.clientName} · Applicant: {activeThread?.applicantName}
              </p>
              <p className="text-[11px] text-slate-500">
                {activeThread?.clientEmail} ↔ {activeThread?.applicantEmail}
              </p>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {(activeThread?.messages || []).length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  No messages exchanged in this matched thread yet.
                </p>
              ) : (
                activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-3 text-xs ${
                      msg.senderRole === 'user_client'
                        ? 'border-blue-200 bg-blue-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                      <span>{msg.senderName} ({msg.senderRole === 'user_client' ? 'Client' : 'Applicant'})</span>
                      <span className="font-normal text-slate-400">
                        {msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-slate-800">{msg.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
