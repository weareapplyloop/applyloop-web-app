import { useCallback, useEffect, useState } from 'react';
import { FiCheck, FiStar, FiX } from 'react-icons/fi';
import { createClient } from '../../lib/supabase/client';

const RATING_LABELS = {
  1: 'Needs improvement',
  2: 'Below expectations',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
};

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

export default function RateApplicantButton({
  applicantId = '',
  applicantName = '',
  size = 'md',
}) {
  const [applicants, setApplicants] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [selectedApplicantId, setSelectedApplicantId] = useState(applicantId || '');
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedBanner, setSavedBanner] = useState(false);

  const loadRatings = useCallback(async () => {
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/client/applicant-rating', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data.applicants) ? data.applicants : [];
      setApplicants(list);
      const target =
        (applicantId && list.find((a) => a.applicantId === applicantId)) ||
        list[0] ||
        null;
      if (target) {
        setSelectedApplicantId(target.applicantId);
        setRating(Number(target.rating) || 0);
        setNote(target.note || '');
      }
    } catch {
      // Ignore quietly
    } finally {
      setLoaded(true);
    }
  }, [applicantId]);

  useEffect(() => {
    loadRatings();
  }, [loadRatings]);

  const activeApplicant =
    applicants.find((a) => a.applicantId === (applicantId || selectedApplicantId)) ||
    applicants[0] ||
    null;

  if (!loaded || (!activeApplicant && !applicantId)) {
    return null;
  }

  const currentRating = Number(activeApplicant?.rating) || 0;
  const displayName = activeApplicant?.applicantName || applicantName || 'Your Applicant';

  const handleOpen = () => {
    if (activeApplicant) {
      setSelectedApplicantId(activeApplicant.applicantId);
      setRating(Number(activeApplicant.rating) || 0);
      setNote(activeApplicant.note || '');
    }
    setError('');
    setSavedBanner(false);
    setOpen(true);
  };

  const handleSelectApplicant = (nextId) => {
    setSelectedApplicantId(nextId);
    const next = applicants.find((a) => a.applicantId === nextId);
    setRating(Number(next?.rating) || 0);
    setNote(next?.note || '');
    setError('');
    setSavedBanner(false);
  };

  const handleSave = async () => {
    if (saving || rating < 1 || rating > 5) return;
    setSaving(true);
    setError('');
    setSavedBanner(false);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/client/applicant-rating', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          applicantId: selectedApplicantId || activeApplicant?.applicantId,
          rating,
          note,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to save rating.');
      }
      const saved = payload.rating;
      setApplicants((prev) =>
        prev.map((item) =>
          item.applicantId === saved.applicantId
            ? {
                ...item,
                rating: saved.value,
                note: saved.note,
                updatedAt: saved.updatedAt,
              }
            : item
        )
      );
      setSavedBanner(true);
      window.setTimeout(() => {
        setOpen(false);
        setSavedBanner(false);
      }, 850);
    } catch (err) {
      setError(err?.message || 'Unable to save rating.');
    } finally {
      setSaving(false);
    }
  };

  const displayedStars = hoverRating || rating;

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border font-semibold transition ${
          currentRating > 0
            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
            : 'border-amber-300 bg-white text-amber-700 hover:bg-amber-50'
        } ${size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2.5 text-xs'}`}
        title={`Rate ${displayName}`}
      >
        <FiStar
          className="h-3.5 w-3.5 text-amber-500"
          fill={currentRating > 0 ? 'currentColor' : 'none'}
        />
        {currentRating > 0 ? (
          <span>
            {currentRating}/5 Rated
          </span>
        ) : (
          <span>Rate My Applicant</span>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
          onClick={() => !saving && setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600">
                  Applicant Rating
                </p>
                <h2 className="mt-1 text-lg font-bold text-slate-950">
                  Rate {displayName}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Share an overall rating for your assigned Applicant. You can update it anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setOpen(false)}
                aria-label="Close rating modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            {applicants.length > 1 && !applicantId && (
              <div className="mt-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Assigned Applicant
                </label>
                <select
                  value={selectedApplicantId}
                  onChange={(event) => handleSelectApplicant(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                >
                  {applicants.map((item) => (
                    <option key={item.applicantId} value={item.applicantId}>
                      {item.applicantName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-5 flex flex-col items-center rounded-xl border border-amber-100 bg-amber-50/50 py-4 px-3">
              <div
                className="flex items-center gap-1.5"
                onMouseLeave={() => setHoverRating(0)}
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= displayedStars;
                  return (
                    <button
                      key={star}
                      type="button"
                      disabled={saving}
                      onMouseEnter={() => setHoverRating(star)}
                      onClick={() => {
                        setRating(star);
                        setError('');
                      }}
                      aria-label={`${star} star${star === 1 ? '' : 's'}`}
                      className="rounded-lg p-1 text-amber-400 transition hover:scale-110 hover:text-amber-500 disabled:opacity-50"
                    >
                      <FiStar
                        className="h-7 w-7"
                        fill={active ? 'currentColor' : 'none'}
                      />
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs font-semibold text-amber-900">
                {displayedStars > 0
                  ? `${displayedStars}/5 — ${RATING_LABELS[displayedStars]}`
                  : 'Tap a star to rate (1–5)'}
              </p>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-700">
                Optional feedback
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                disabled={saving}
                placeholder="How is communication, resume tailoring, and job quality?"
                className="mt-1.5 w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {error && (
              <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
                {error}
              </p>
            )}

            {savedBanner && (
              <p role="status" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <FiCheck className="h-4 w-4" />
                Rating saved!
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || rating < 1}
                onClick={handleSave}
                className="inline-flex items-center justify-center rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Rating'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
