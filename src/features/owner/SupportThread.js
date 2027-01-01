import { useState } from 'react';

export default function SupportThread({ ticketId, getToken, onResolved }) {
  const [messages, setMessages] = useState(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(status) {
    setBusy(true);
    setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/support/' + ticketId, {
        method: status ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: status ? JSON.stringify({ body: reply, status }) : undefined,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Ticket unavailable.');
      if (status) {
        setMessages(items => [...items, body.message]);
        setReply('');
        if (status === 'resolved') onResolved();
      } else setMessages(body.messages);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return (
    <div className="mt-2 text-sm">
      <button disabled={busy} type="button" className="font-semibold text-blue-700"
        onClick={() => messages ? setMessages(null) : request()}>{messages ? 'Hide conversation' : 'Open conversation'}</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {messages && <>
        <ol>{messages.map(item => <li className="my-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3" key={item.id}>
          <strong>{item.sender_role === 'user_client' ? 'Client' : 'Team'}</strong> · {new Date(item.created_at).toLocaleString()}
          <p>{item.body}</p>
        </li>)}</ol>
        <textarea className="w-full rounded-lg border p-2" aria-label="Reply to client" value={reply}
          onChange={e => setReply(e.target.value)} disabled={busy} maxLength={5000} />
        <div className="flex gap-3">
          <button type="button" className="font-semibold text-blue-700 disabled:opacity-50" disabled={busy || !reply.trim()} onClick={() => request('in_progress')}>Send reply</button>
          <button type="button" className="font-semibold text-emerald-700 disabled:opacity-50" disabled={busy || !reply.trim()} onClick={() => request('resolved')}>Send and resolve</button>
        </div>
      </>}
    </div>
  );
}
