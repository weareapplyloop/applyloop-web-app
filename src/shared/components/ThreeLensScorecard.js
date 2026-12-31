import { FiAlertTriangle, FiAward, FiCheckCircle, FiCpu, FiTarget, FiUserCheck } from 'react-icons/fi';

const THRESHOLD = 90;

function scoreTone(score, threshold = 80) {
  if (score >= threshold) {
    return {
      text: 'text-emerald-700',
      bar: 'bg-emerald-500',
      pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  if (score >= threshold - 15) {
    return {
      text: 'text-amber-700',
      bar: 'bg-amber-500',
      pill: 'border-amber-200 bg-amber-50 text-amber-800',
    };
  }
  return {
    text: 'text-rose-700',
    bar: 'bg-rose-500',
    pill: 'border-rose-200 bg-rose-50 text-rose-700',
  };
}

/**
 * Reusable 3-Lens Resume Benchmark Scorecard (ATS >= 90, Recruiter, Hiring Manager).
 * Supports `compact` (inline badges for tables) and full card mode (Audit, Workshop, Detail).
 */
export default function ThreeLensScorecard({
  atsScore = null,
  recruiterScore = null,
  hiringManagerScore = null,
  threshold = THRESHOLD,
  scoringSource = '',
  missingTopKeywords = [],
  improvements = [],
  aiVerdict = '',
  compact = false,
  onRunFreeAi = null,
  runningFreeAi = false,
}) {
  const hasScores =
    Number.isFinite(Number(atsScore)) &&
    atsScore !== null &&
    Number(atsScore) > 0;

  if (compact) {
    if (!hasScores) {
      return <span className="text-xs text-slate-400">Unscored</span>;
    }
    const ats = Math.round(Number(atsScore));
    const rec = Math.round(Number(recruiterScore || 0));
    const hm = Math.round(Number(hiringManagerScore || 0));
    const atsTone = scoreTone(ats, threshold);
    return (
      <div className="inline-flex flex-wrap items-center gap-1" title={`ATS ${ats} (min ${threshold}) · Recruiter ${rec} · Hiring Manager ${hm}`}>
        <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${atsTone.pill}`}>
          ATS {ats}
        </span>
        {rec > 0 && (
          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
            Rec {rec}
          </span>
        )}
        {hm > 0 && (
          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
            HM {hm}
          </span>
        )}
      </div>
    );
  }

  const ats = hasScores ? Math.round(Number(atsScore)) : 0;
  const rec = hasScores ? Math.round(Number(recruiterScore || 0)) : 0;
  const hm = hasScores ? Math.round(Number(hiringManagerScore || 0)) : 0;
  const meetsAts = hasScores && ats >= threshold;

  const lenses = [
    {
      label: 'ATS Score',
      subtitle: `Benchmark ≥ ${threshold}%`,
      value: ats,
      threshold,
      icon: FiTarget,
    },
    {
      label: 'Recruiter Score',
      subtitle: '6-Second Skim & Clarity',
      value: rec,
      threshold: 85,
      icon: FiUserCheck,
    },
    {
      label: 'Hiring Manager Score',
      subtitle: 'Depth, Impact & Ownership',
      value: hm,
      threshold: 85,
      icon: FiAward,
    },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm font-bold text-slate-950">
            3-Lens Resume Benchmark
          </strong>
          {hasScores ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                meetsAts
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {meetsAts ? <FiCheckCircle className="h-3 w-3" /> : <FiAlertTriangle className="h-3 w-3" />}
              {meetsAts ? `Meets ${threshold}+ ATS Benchmark` : `Below ${threshold} ATS Benchmark`}
            </span>
          ) : (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
              Not scored yet
            </span>
          )}
          {scoringSource && (
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
              {scoringSource === 'free_ai_ollama' ? 'Free Local AI ($0.00)' : 'Instant Rule Engine ($0.00)'}
            </span>
          )}
        </div>

        {typeof onRunFreeAi === 'function' && (
          <button
            type="button"
            disabled={runningFreeAi}
            onClick={onRunFreeAi}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
          >
            <FiCpu className="h-3.5 w-3.5" />
            {runningFreeAi ? 'Scoring (Free AI)…' : 'Score with Free AI'}
          </button>
        )}
      </div>

      <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
        {lenses.map((lens) => {
          const tone = scoreTone(lens.value, lens.threshold);
          const Icon = lens.icon;
          return (
            <div
              key={lens.label}
              className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Icon className="h-3.5 w-3.5 text-slate-500" />
                  {lens.label}
                </span>
                <strong className={`text-base font-extrabold ${hasScores ? tone.text : 'text-slate-400'}`}>
                  {hasScores ? `${lens.value}%` : '—'}
                </strong>
              </div>
              <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all ${hasScores ? tone.bar : 'bg-slate-300'}`}
                  style={{ width: `${hasScores ? lens.value : 0}%` }}
                />
                {lens.label === 'ATS Score' && (
                  <span
                    title={`${threshold}% ATS Benchmark`}
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60"
                    style={{ left: `${threshold}%` }}
                  />
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">{lens.subtitle}</p>
            </div>
          );
        })}
      </div>

      {aiVerdict && (
        <p className="mt-3 rounded-lg bg-blue-50/60 px-3 py-2 text-xs font-medium text-blue-900">
          {aiVerdict}
        </p>
      )}

      {Array.isArray(missingTopKeywords) && missingTopKeywords.length > 0 && !meetsAts && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500">Missing JD Keywords:</span>
          {missingTopKeywords.slice(0, 6).map((kw) => (
            <span
              key={kw}
              className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
            >
              {kw}
            </span>
          ))}
        </div>
      )}

      {Array.isArray(improvements) && improvements.length > 0 && (
        <ul className="mt-2.5 space-y-1 text-xs text-slate-600">
          {improvements.slice(0, 3).map((item, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
