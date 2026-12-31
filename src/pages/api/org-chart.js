import {
  PortalApiError,
  requirePortalProfile,
} from '../../lib/auth/requirePortalProfile';

const STAFF_ROLES = new Set([
  'applicant',
  'chief_applicant',
  'admin',
  'owner',
  'operations',
  'team_auditor',
  'chief_auditor',
  'linker',
  'prompt_engineer',
]);

/**
 * Live Organogram & Client Map API.
 * Accessible to ALL staff roles (strictly blocked for user_client).
 *
 * Returns:
 * - leadership: Owners, Admins, Operations (overall bosses)
 * - chiefApplicants: every Chief Applicant with their line manager, supervised applicants, and directly assigned clients
 * - applicants: every Applicant with their line manager (Chief Applicant), overall bosses, and assigned Clients map
 * - specialistTeams: Chief Auditor, Team Auditors, Prompt Engineers, Linkers
 * - myContext: personalized reporting chain for the currently logged-in user
 */
export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const { profile, supabase } = await requirePortalProfile(req);

    if (!STAFF_ROLES.has(profile.role)) {
      throw new PortalApiError(
        403,
        'The company organogram is available to ApplyLoop staff only.'
      );
    }

    const [
      { data: allProfiles, error: profErr },
      { data: applicants },
      { data: clients },
      { data: chiefAssigns },
      { data: clientAssigns },
    ] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, email, role, account_status, phone')
        .order('full_name', { ascending: true }),
      supabase
        .from('applicants')
        .select('id, user_id, availability, active_tasks, completed_tasks, completion_rate'),
      supabase
        .from('clients')
        .select(
          'id, user_id, plan, status, priority, applications_completed, application_limit, tailored_resume_url, tailored_resume_path'
        ),
      supabase
        .from('chief_applicant_assignments')
        .select('chief_user_id, applicant_id, is_active')
        .eq('is_active', true),
      supabase
        .from('client_applicant_assignments')
        .select('client_id, applicant_id'),
    ]);

    if (profErr) {
      throw new PortalApiError(500, 'Unable to load organogram data.');
    }

    const profileMap = new Map((allProfiles || []).map((p) => [p.id, p]));
    const applicantById = new Map((applicants || []).map((a) => [a.id, a]));
    const applicantByUserId = new Map((applicants || []).map((a) => [a.user_id, a]));

    const clientInfoById = new Map(
      (clients || []).map((c) => {
        const p = profileMap.get(c.user_id);
        return [
          c.id,
          {
            id: c.id,
            userId: c.user_id,
            fullName: p?.full_name || 'Client',
            email: p?.email || '',
            plan: c.plan || 'standard',
            status: c.status || 'active',
            priority: c.priority || 'medium',
            applicationsCompleted: Number(c.applications_completed || 0),
            applicationLimit: Number(c.application_limit || 0),
            hasTailoredResume: Boolean(c.tailored_resume_url || c.tailored_resume_path),
            tailoredResumeUrl: c.tailored_resume_url || '',
          },
        ];
      })
    );

    const clientsByApplicantId = new Map();
    (clientAssigns || []).forEach((row) => {
      const client = clientInfoById.get(row.client_id);
      if (!client) return;
      const list = clientsByApplicantId.get(row.applicant_id) || [];
      list.push(client);
      clientsByApplicantId.set(row.applicant_id, list);
    });

    const chiefByApplicantId = new Map();
    const applicantsByChiefUserId = new Map();
    (chiefAssigns || []).forEach((row) => {
      const chiefProf = profileMap.get(row.chief_user_id);
      if (chiefProf) {
        chiefByApplicantId.set(row.applicant_id, {
          id: chiefProf.id,
          fullName: chiefProf.full_name || 'Chief Applicant',
          email: chiefProf.email || '',
          accountStatus: chiefProf.account_status || 'active',
        });
      }
      const list = applicantsByChiefUserId.get(row.chief_user_id) || [];
      list.push(row.applicant_id);
      applicantsByChiefUserId.set(row.chief_user_id, list);
    });

    const byRole = (role) =>
      (allProfiles || [])
        .filter((p) => p.role === role)
        .map((p) => ({
          id: p.id,
          fullName: p.full_name || role,
          email: p.email || '',
          role: p.role,
          accountStatus: p.account_status || 'active',
        }));

    const owners = byRole('owner');
    const admins = byRole('admin');
    const operations = byRole('operations');
    const chiefAuditors = byRole('chief_auditor');
    const teamAuditors = byRole('team_auditor');
    const promptEngineers = byRole('prompt_engineer');
    const linkers = byRole('linker');

    const defaultChiefLineManager = operations[0] || admins[0] || owners[0] || null;
    const overallBosses = [...owners, ...admins, ...operations];

    const formattedApplicants = (applicants || []).map((a) => {
      const p = profileMap.get(a.user_id);
      const lineManager = chiefByApplicantId.get(a.id) || null;
      const mappedClients = clientsByApplicantId.get(a.id) || [];
      return {
        id: a.id,
        userId: a.user_id,
        fullName: p?.full_name || 'Applicant',
        email: p?.email || '',
        role: p?.role || 'applicant',
        accountStatus: p?.account_status || 'active',
        availability: a.availability || 'available',
        dailyTarget: Number(a.active_tasks || 0),
        completedTasks: Number(a.completed_tasks || 0),
        completionRate: Number(a.completion_rate || 0),
        lineManager,
        clients: mappedClients,
      };
    });

    const formattedApplicantById = new Map(formattedApplicants.map((a) => [a.id, a]));

    const chiefProfiles = byRole('chief_applicant');
    const chiefApplicants = chiefProfiles.map((chief) => {
      const supervisedIds = applicantsByChiefUserId.get(chief.id) || [];
      const supervisedApplicants = supervisedIds
        .map((id) => formattedApplicantById.get(id))
        .filter(Boolean);

      // Direct self-assigned clients if this Chief Applicant has an applicant row
      const selfApplicantRow = applicantByUserId.get(chief.id);
      const directClients = selfApplicantRow
        ? clientsByApplicantId.get(selfApplicantRow.id) || []
        : [];

      // Total unique clients covered under this Chief
      const coveredMap = new Map();
      directClients.forEach((c) => coveredMap.set(c.id, c));
      supervisedApplicants.forEach((a) =>
        (a.clients || []).forEach((c) => coveredMap.set(c.id, c))
      );

      return {
        id: chief.id,
        fullName: chief.fullName,
        email: chief.email,
        accountStatus: chief.accountStatus,
        lineManager: defaultChiefLineManager,
        supervisedApplicants,
        directClients,
        totalCoveredClients: coveredMap.size,
      };
    });

    const unassignedApplicants = formattedApplicants.filter(
      (a) => a.role === 'applicant' && !a.lineManager
    );

    // Personalized "My Reporting Chain" for logged-in user
    let myContext = {
      role: profile.role,
      fullName: profile.full_name || '',
      lineManager: null,
      overallBosses,
      directReports: [],
      myClients: [],
    };

    if (profile.role === 'applicant') {
      const myApp = applicantByUserId.get(profile.id);
      const detailed = myApp ? formattedApplicantById.get(myApp.id) : null;
      myContext = {
        ...myContext,
        lineManager: detailed?.lineManager || defaultChiefLineManager,
        myClients: detailed?.clients || [],
      };
    } else if (profile.role === 'chief_applicant') {
      const myChief = chiefApplicants.find((c) => c.id === profile.id);
      myContext = {
        ...myContext,
        lineManager: myChief?.lineManager || defaultChiefLineManager,
        directReports: myChief?.supervisedApplicants || [],
        myClients: myChief?.directClients || [],
      };
    } else if (profile.role === 'team_auditor') {
      myContext = {
        ...myContext,
        lineManager: chiefAuditors[0] || admins[0] || owners[0] || null,
      };
    } else if (['admin', 'operations', 'chief_auditor', 'prompt_engineer', 'linker'].includes(profile.role)) {
      myContext = {
        ...myContext,
        lineManager: owners[0] || admins[0] || null,
      };
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json({
      leadership: { owners, admins, operations },
      chiefApplicants,
      unassignedApplicants,
      applicants: formattedApplicants.filter((a) => a.role === 'applicant'),
      specialistTeams: {
        chiefAuditors,
        teamAuditors,
        promptEngineers,
        linkers,
      },
      myContext,
    });
  } catch (error) {
    const statusCode = error instanceof PortalApiError ? error.statusCode : 500;
    if (statusCode >= 500) console.error('Org chart API error:', error);
    return res.status(statusCode).json({
      error: statusCode >= 500 ? 'Unable to load organogram.' : error.message,
    });
  }
}
