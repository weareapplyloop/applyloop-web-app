/**
 * ApplyLoop Applicant Performance League & Bonus Ranking Engine.
 *
 * Calculates weighted League Points (0-100), assigns League Divisions & Bonus Tiers,
 * and provides consistent color-coding tones for good/moderate/bad performance metrics.
 */

export const LEAGUE_TIERS = [
  {
    key: 'diamond',
    label: 'Diamond League',
    minPoints: 85,
    bonusLabel: '+25% Bonus Tier',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    accentClass: 'text-indigo-700',
  },
  {
    key: 'gold',
    label: 'Gold League',
    minPoints: 70,
    bonusLabel: '+15% Bonus Tier',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    accentClass: 'text-amber-700',
  },
  {
    key: 'silver',
    label: 'Silver League',
    minPoints: 55,
    bonusLabel: '+5% Bonus Tier',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
    accentClass: 'text-sky-700',
  },
  {
    key: 'bronze',
    label: 'Bronze League',
    minPoints: 35,
    bonusLabel: 'Standard Tier',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-700',
    accentClass: 'text-orange-700',
  },
  {
    key: 'watchlist',
    label: 'Watchlist',
    minPoints: 0,
    bonusLabel: 'Coaching Needed',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
    accentClass: 'text-rose-700',
  },
];

export function resolveLeagueTier(points = 0) {
  const safe = Math.max(0, Math.min(100, Math.round(Number(points) || 0)));
  return LEAGUE_TIERS.find((tier) => safe >= tier.minPoints) || LEAGUE_TIERS[LEAGUE_TIERS.length - 1];
}

export function computeLeaguePoints({
  completionRate = 0,
  interviewConversion = 0,
  avgAts = null,
  declineRate = 0,
  clientRating = null,
} = {}) {
  const completionPts = Math.min(55, Math.max(0, Number(completionRate || 0)) * 0.55);
  const interviewPts = Math.min(25, Math.max(0, Number(interviewConversion || 0)) * 1.25);
  const atsPts =
    typeof avgAts === 'number' && Number.isFinite(avgAts)
      ? Math.min(12, Math.max(0, (avgAts / 100) * 12))
      : 8; // neutral default if not yet scored
  const ratingPts =
    typeof clientRating === 'number' && Number.isFinite(clientRating)
      ? Math.min(8, Math.max(0, (clientRating / 5) * 8))
      : 5;
  const declinePenalty = Math.min(12, Math.max(0, Number(declineRate || 0) - 25) * 0.25);

  return Math.max(0, Math.min(100, Math.round(completionPts + interviewPts + atsPts + ratingPts - declinePenalty)));
}

export function buildApplicantLeague(leaderboardEntries = []) {
  return (leaderboardEntries || [])
    .map((entry) => {
      const completionRate = Number(entry.completionRate || 0);
      const interviewConversion = Number(entry.interviewConversion || 0);
      const points = computeLeaguePoints({
        completionRate,
        interviewConversion,
        avgAts: typeof entry.avgAts === 'number' ? entry.avgAts : null,
        declineRate: Number(entry.declineRate || 0),
        clientRating: typeof entry.clientRating === 'number' ? entry.clientRating : null,
      });
      const league = resolveLeagueTier(points);
      const nextTierIdx = LEAGUE_TIERS.findIndex((t) => t.key === league.key) - 1;
      const nextTier = nextTierIdx >= 0 ? LEAGUE_TIERS[nextTierIdx] : null;
      return {
        ...entry,
        completionRate,
        interviewConversion,
        points,
        league,
        pointsToNextTier: nextTier ? Math.max(0, nextTier.minPoints - points) : 0,
        nextTierLabel: nextTier?.label || null,
      };
    })
    .sort((a, b) => b.points - a.points || b.completionRate - a.completionRate || String(a.name || '').localeCompare(String(b.name || '')))
    .map((item, idx) => ({
      ...item,
      position: idx + 1,
    }));
}

export function getMetricToneClass(metricKey, value) {
  const n = Number(value || 0);
  if (metricKey === 'completion') {
    if (n >= 80) return 'text-emerald-600';
    if (n >= 50) return 'text-amber-600';
    return 'text-rose-600';
  }
  if (metricKey === 'conversion') {
    if (n >= 10) return 'text-emerald-600';
    if (n >= 4) return 'text-amber-600';
    return 'text-rose-600';
  }
  if (metricKey === 'declines') {
    if (n === 0) return 'text-emerald-600';
    if (n <= 3) return 'text-amber-600';
    return 'text-rose-600';
  }
  if (metricKey === 'pending') {
    if (n <= 20) return 'text-emerald-600';
    if (n <= 50) return 'text-amber-600';
    return 'text-rose-600';
  }
  if (metricKey === 'interviews') {
    if (n >= 3) return 'text-emerald-600';
    if (n >= 1) return 'text-blue-600';
    return 'text-slate-700';
  }
  return 'text-slate-950';
}
