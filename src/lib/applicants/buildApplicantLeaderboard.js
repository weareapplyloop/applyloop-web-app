export function buildApplicantLeaderboard({
  applicants = [],
  profiles = [],
  performanceRows = [],
  interviewRows = [],
} = {}) {
  const profilesById = new Map(
    profiles.map((profile) => [profile.id, profile])
  );

  const performanceByApplicantId = new Map(
    performanceRows.map((row) => [row.applicant_id, row])
  );

  const interviewsByUserId = new Map(
    interviewRows.map((row) => [
      row.created_by,
      Number(row.interviews || 0),
    ])
  );

  return applicants
    .map((applicant) => {
      if (applicant.availability !== 'available') {
        return null;
      }

      const profile = profilesById.get(applicant.user_id);

      if (!profile || profile.account_status !== 'active') {
        return null;
      }

      const applicantPerformance =
        performanceByApplicantId.get(applicant.id) || {};

      const totalApplications = Number(
        applicantPerformance.completed_tasks || 0
      );

      const interviews =
        interviewsByUserId.get(applicant.user_id) || 0;

      const interviewConversion =
        totalApplications > 0
          ? (interviews / totalApplications) * 100
          : 0;

      return {
        applicantId: applicant.id,
        name: profile.full_name || 'Unnamed Applicant',
        completionRate: Number(
          applicantPerformance.completion_rate || 0
        ),
        interviewConversion: Number(
          interviewConversion.toFixed(1)
        ),
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (b.completionRate !== a.completionRate) {
        return b.completionRate - a.completionRate;
      }

      if (b.interviewConversion !== a.interviewConversion) {
        return b.interviewConversion - a.interviewConversion;
      }

      return a.name.localeCompare(b.name);
    })
    .map((entry, index) => ({
      ...entry,
      position: index + 1,
    }));
}
