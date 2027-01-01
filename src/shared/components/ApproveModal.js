import { useEffect, useRef, useState } from 'react';

export default function ApproveModal({ isOpen, onClose, onConfirm, company, position, isSubmitting, error }) {
  const dialog = useRef(null);
  const [notes, setNotes] = useState('');
  const [changes, setChanges] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement;
    const node = dialog.current;
    setNotes('');
    setChanges(false);
    node.showModal();
    node.querySelector('button')?.focus();
    return () => {
      node.close();
      if (previous?.isConnected) previous.focus();
    };
  }, [isOpen]);
  function containFocus(event) {
    if (event.key !== 'Tab') return;
    const items = dialog.current.querySelectorAll('button:enabled, textarea:enabled');
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }
  return (
    <dialog onKeyDown={containFocus} ref={dialog} aria-labelledby="review-title" aria-describedby="review-description"
      onCancel={event => { event.preventDefault(); if (!isSubmitting) onClose(); }}
      className="m-auto w-[32rem] max-w-[94vw] rounded-2xl p-6 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-800 dark:text-white">
      <h2 id="review-title" className="text-xl font-bold">{position} at {company}</h2>
      <p id="review-description" className="mt-3 text-sm">
        Confirm you reviewed this submission or send changes to the team. Your decision leaves the employer outcome unchanged. It does not resubmit the application.
      </p>
      {changes && <label className="mt-4 block text-sm font-semibold">What should we change?
        <textarea className="mt-2 block w-full rounded-lg border p-3 dark:bg-gray-900" maxLength={5000}
          rows={4} value={notes} onChange={e => setNotes(e.target.value)} />
      </label>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3 text-sm font-semibold">
        <button disabled={isSubmitting} onClick={onClose}>Cancel</button>
        <button disabled={isSubmitting} onClick={() => setChanges(!changes)}>{changes ? 'Back' : 'Request changes'}</button>
        <button disabled={isSubmitting || (changes && !notes.trim())}
          onClick={() => onConfirm(changes ? 'client_changes' : 'approve_client', changes ? notes : '')}
          className="rounded-xl bg-blue-700 px-4 py-3 text-white disabled:opacity-50">
          {isSubmitting ? 'Saving…' : changes ? 'Send request' : 'Approve application'}
        </button>
      </div>
    </dialog>
  );
}
