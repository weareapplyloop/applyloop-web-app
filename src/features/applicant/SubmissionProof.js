import NextImage from 'next/image';
import { useEffect, useRef, useState } from 'react';

export function SubmissionProof({ value, onChange, disabled }) {
  const pending = useRef(null);
  const fileInput = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => () => pending.current?.abort(), []);

  function remove() {
    pending.current?.abort();
    fileInput.current.value = '';
    setError('');
    onChange({ note: value.note });
  }
  function selectFile(file) {
    if (!file || disabled) return;
    pending.current?.abort();
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8388608) {
      setError('Choose a PNG, JPEG or WebP image up to 8 MB, or remove the attachment.');
      onChange({ note: value.note, invalid: true });
      return;
    }
    setError('');
    const reader = new FileReader();
    pending.current = reader;
    onChange({ note: value.note, reading: true });
    reader.onload = () => onChange({ note: value.note, image: reader.result, name: file.name, mime: file.type });
    reader.onerror = () => {
      setError('Could not read the file. Choose another screenshot or remove it.');
      onChange({ note: value.note, invalid: true });
    };
    reader.readAsDataURL(file);
  }
  return (
    <fieldset className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
      disabled={disabled} onPaste={event => {
        const file = event.clipboardData.files?.[0];
        if (file) { event.preventDefault(); selectFile(file); }
      }}>
      <strong>Final review complete</strong>
      <label className="block">Attach or paste a confirmation screenshot. You can also add it later in Tracker.
        <input className="mt-2 block w-full" ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp"
          onChange={event => selectFile(event.target.files?.[0])} />
      </label>
      {value.reading && <p role="status">Reading image…</p>}
      {value.image && <figure><NextImage unoptimized width={1200} height={800} src={value.image} alt="Submission proof preview" className="h-auto w-auto max-h-48 max-w-full" /><figcaption>{value.name}</figcaption></figure>}
      {error && <p role="alert">{error}</p>}
      {(value.image || value.reading || value.invalid) && <button className="underline" type="button" onClick={remove}>Remove attachment</button>}
      <label className="block">Optional confirmation reference
        <input className="mt-1 block w-full rounded-lg border p-2" disabled={value.reading} maxLength={2000}
          value={value.note || ''} onChange={event => onChange({ ...value, note: event.target.value })} />
      </label>
    </fieldset>
  );
}

export function RetrySubmission({ item, getToken, onComplete }) {
  const [message, setMessage] = useState(item.message);
  const [busy, setBusy] = useState(false);
  async function retry() {
    setBusy(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/applications/' + item.id + '/proof', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: item.image, mimeType: item.mime, fileName: item.name,
          confirmationNote: item.note, resyncOnly: !item.image }),
      });
      const body = await res.json();
      if (!res.ok || body.syncStatus === 'sync_error') throw new Error(body.error || body.syncMessage);
      onComplete();
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  }
  return (
    <div role="alert" className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <strong>{item.label} was recorded.</strong> {message}
      <button type="button" className="ml-3 font-bold underline" disabled={busy} onClick={retry}>{busy ? 'Retrying…' : 'Retry unfinished steps'}</button>
      <p>Stay on this tab to retain unsaved proof. You can also reattach it in Tracker.</p>
    </div>
  );
}
