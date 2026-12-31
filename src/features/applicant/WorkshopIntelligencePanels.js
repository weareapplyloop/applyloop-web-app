import {
  FiAlertTriangle,
  FiCheckCircle,
  FiCpu,
  FiLayers,
  FiRefreshCw,
  FiShield,
  FiTarget,
  FiXCircle,
} from 'react-icons/fi';

function scoreBadgeClass(score) {
  const n = Number(score || 0);
  if (n >= 75) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (n >= 55) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-red-100 text-red-700 border-red-200';
}

function priorityBadgeClass(priority) {
  const key = String(priority || '').toLowerCase();
  if (key === 'critical') return 'bg-red-100 text-red-700';
  if (key === 'high') return 'bg-amber-100 text-amber-800';
  return 'bg-slate-100 text-slate-600';
}

/**
 * Concise Auto Match Strip + Job Description Decomposition panel for Applicant Workshop.
 * Automatically updates when a job link & job description are pasted.
 */
export function WorkshopMatchAndDecompPanel({
  analysis,
  isAnalyzing,
  error,
  onReanalyze,
  canAnalyze,
}) {
  if (!canAnalyze && !analysis && !isAnalyzing) {
    return null;
  }

  const match = analysis?.matchSummary || null;
  const decomp = analysis?.jdDecomposition || null;
  const activePrompt = analysis?.activePrompt || null;

  return (
    <div className="mt-4 space-y-3">
      {/* 1. Concise Auto Match Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
              <FiTarget className="text-[#1E50C3]" />
              Auto Match Snapshot
            </span>
            {activePrompt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                <FiCpu className="h-3 w-3" />
                Prompt Dept: {activePrompt.name} ({activePrompt.versionLabel})
              </span>
            )}
            {analysis?.resumeSource && analysis.resumeSource !== 'none' && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                Base: {analysis.resumeSource === 'tailored' ? 'Tailored Master Resume' : 'Original Resume'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onReanalyze}
            disabled={isAnalyzing || !canAnalyze}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FiRefreshCw className={isAnalyzing ? 'animate-spin' : ''} />
            {isAnalyzing ? 'Analyzing JD…' : 'Refresh Match'}
          </button>
        </div>

        {error && (
          <p className="mt-2 text-xs font-medium text-red-600">{error}</p>
        )}

        {isAnalyzing && !match ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            <FiRefreshCw className="animate-spin text-[#1E50C3]" />
            Decomposing job description and scoring against client resume…
          </div>
        ) : match ? (
          <>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className={`rounded-xl border px-3.5 py-2.5 ${scoreBadgeClass(match.jobMatchScore)}`}>
                <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                  Job Match (Preferences)
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="text-2xl font-extrabold">{match.jobMatchScore}%</span>
                  <span className="text-xs font-bold">{match.directive}</span>
                </div>
              </div>

              <div className={`rounded-xl border px-3.5 py-2.5 ${scoreBadgeClass(match.jdMatchScore)}`}>
                <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                  Job Description Match
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="text-2xl font-extrabold">{match.jdMatchScore}%</span>
                  <span className="text-xs font-semibold opacity-80">Overall fit</span>
                </div>
              </div>

              <div className={`rounded-xl border px-3.5 py-2.5 ${scoreBadgeClass(match.resumeSkillMatchScore)}`}>
                <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                  Resume Skill Match
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="text-2xl font-extrabold">{match.resumeSkillMatchScore}%</span>
                  <span className="text-xs font-semibold opacity-80">
                    {match.matchedSkillsCount}/{match.totalSkillsCount} keywords
                  </span>
                </div>
              </div>
            </div>

            {match.verdict && (
              <p className="mt-2.5 text-xs font-medium text-slate-700">
                {match.verdict}
              </p>
            )}
          </>
        ) : null}
      </section>

      {/* 2. Job Description Decomposition (Ranked Keywords + Requirements) */}
      {decomp && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <FiLayers className="text-[#1E50C3]" />
              <h3 className="text-sm font-bold text-slate-900">
                Job Description Decomposition &amp; Ranked Keywords
              </h3>
            </div>
            {decomp.senioritySignal && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                {decomp.senioritySignal}
              </span>
            )}
          </div>

          {Array.isArray(decomp.rankedKeywords) && decomp.rankedKeywords.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <th className="py-1.5 pr-3">Rank</th>
                    <th className="py-1.5 pr-3">Keyword / Skill</th>
                    <th className="py-1.5 pr-3">Category</th>
                    <th className="py-1.5 pr-3">Priority</th>
                    <th className="py-1.5 text-right">On Client Resume</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {decomp.rankedKeywords.map((item) => (
                    <tr key={`${item.rank}-${item.keyword}`}>
                      <td className="py-1.5 pr-3 font-bold text-slate-500">#{item.rank}</td>
                      <td className="py-1.5 pr-3 font-semibold text-slate-900">{item.keyword}</td>
                      <td className="py-1.5 pr-3 text-slate-500">{item.category}</td>
                      <td className="py-1.5 pr-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${priorityBadgeClass(item.priority)}`}>
                          {item.priority}
                        </span>
                      </td>
                      <td className="py-1.5 text-right">
                        {item.inResume ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <FiCheckCircle /> Matched
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                            <FiXCircle /> Missing
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(decomp.mustHaves?.length > 0 || decomp.responsibilities?.length > 0) && (
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-3 md:grid-cols-2">
              {decomp.mustHaves?.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Key Must-Have Requirements
                  </h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                    {decomp.mustHaves.map((req, idx) => (
                      <li key={idx}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}
              {decomp.responsibilities?.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Core Responsibilities
                  </h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                    {decomp.responsibilities.map((resp, idx) => (
                      <li key={idx}>{resp}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * Renders the Nit-Picky "Assumed Declined" Recruiter & ATS Audit findings and recommendations.
 */
export function WorkshopNitPickyAuditPanel({
  atsAudit,
  onImprove,
  canImprove,
}) {
  if (!atsAudit || typeof atsAudit !== 'object') return null;

  const rejectionReasons = Array.isArray(atsAudit.assumedRejectionReasons)
    ? atsAudit.assumedRejectionReasons
    : [];
  const nitPickyFindings = Array.isArray(atsAudit.nitPickyFindings)
    ? atsAudit.nitPickyFindings
    : [];
  const checks = Array.isArray(atsAudit.checks) ? atsAudit.checks : [];
  const recommendations = Array.isArray(atsAudit.recommendations)
    ? atsAudit.recommendations
    : [];
  const strongKeywords = atsAudit.keywordFindings?.strong || [];
  const weakKeywords =
    atsAudit.keywordFindings?.missingCritical?.length > 0
      ? atsAudit.keywordFindings.missingCritical
      : atsAudit.keywordFindings?.weak || [];

  const risk = atsAudit.rejectionRisk || (Number(atsAudit.atsScore || 0) >= 80 ? 'Low' : Number(atsAudit.atsScore || 0) >= 62 ? 'Medium' : 'High');

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FiShield className="text-red-600" />
          <span className="text-xs font-bold uppercase tracking-wide text-slate-900">
            Assumed-Declined Nit-Picky Audit
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              risk === 'Low'
                ? 'bg-emerald-100 text-emerald-700'
                : risk === 'Medium'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-red-100 text-red-700'
            }`}
          >
            Rejection Risk: {risk}
          </span>
        </div>

        {onImprove && (
          <button
            type="button"
            onClick={onImprove}
            disabled={!canImprove}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Apply Recommendations &amp; Improve Resume
          </button>
        )}
      </div>

      {atsAudit.summary && (
        <p className="text-xs leading-5 text-slate-700">{atsAudit.summary}</p>
      )}

      {/* Why we assumed it would be declined */}
      {rejectionReasons.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50/70 p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-red-800">
            <FiAlertTriangle />
            Why a Strict Recruiter / ATS Would Decline This Right Now
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-red-900">
            {rejectionReasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Nit-picky line/section critiques */}
      {nitPickyFindings.length > 0 && (
        <div className="grid gap-2 md:grid-cols-2">
          {nitPickyFindings.map((item, idx) => (
            <div
              key={`${item.section}-${idx}`}
              className="rounded-xl border border-slate-200 bg-white p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  {item.section || 'Resume Section'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    item.severity === 'critical'
                      ? 'bg-red-100 text-red-700'
                      : item.severity === 'high'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.severity || 'nitpick'}
                </span>
              </div>
              <p className="mt-1 text-xs font-semibold text-slate-800">{item.exactIssue}</p>
              {item.whyItCausesRejection && (
                <p className="mt-1 text-[11px] text-slate-500">
                  <strong>Risk:</strong> {item.whyItCausesRejection}
                </p>
              )}
              {item.exactFix && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  <strong>Fix:</strong> {item.exactFix}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Checks + Recommendations */}
      {checks.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {checks.map((check, idx) => (
            <div key={`${check.label}-${idx}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">{check.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    check.status === 'pass'
                      ? 'bg-emerald-100 text-emerald-700'
                      : check.status === 'fail'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {check.status}
                </span>
              </div>
              {check.finding && (
                <p className="mt-1 text-[11px] text-slate-600">{check.finding}</p>
              )}
              {check.recommendation && (
                <p className="mt-1 text-[11px] font-medium text-[#1E50C3]">
                  → {check.recommendation}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Strong vs Missing Keywords */}
      {(strongKeywords.length > 0 || weakKeywords.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {strongKeywords.length > 0 && (
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                Strong Keyword Evidence
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {strongKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          )}
          {weakKeywords.length > 0 && (
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wide text-red-700">
                Missing / Weak Keywords
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {weakKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {recommendations.length > 0 && (
        <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
          <div className="text-xs font-bold text-[#1E50C3]">
            Truthful Improvement Recommendations
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-800">
            {recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
