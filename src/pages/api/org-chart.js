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
  'prompt_engineer',
]);

/**
 * Live Competency-Center Scoped Organogram API.
 *
 * Hierarchy:
 *   Owner
 *     ├── Chief Auditor ──► Auditors (Audit)
 *     ├── Operations
 *     ├── Admin
 *     ├── Chief Applicant ──► Applicants ──► Clients
 *     └── Chief Prompt Engineer ──► Prompt Engineers
 *
 * Privacy / Competency-Center Scoping:
 * - Owner / Admin / Operations: full company organogram across all 5 competency centers.
 * - Applicant: ONLY their vertical chain (Owner -> Line Manager Chief Applicant -> Self -> Their Assigned Clients).
 *   Applicants NEVER see other applicants or other applicants' clients.
 * - Chief Applicant: Owner -> Self -> Their Supervised Applicants -> Those Applicants' Clients.
 * - Team Auditor / Chief Auditor: Owner -> Chief Auditor -> Audit Competency Center.
 * - Prompt Engineer: Owner -> Chief Prompt Engineer -> Prompt Engineering Competency Center.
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
          role: 'chief_applicant',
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

    const chiefPromptEngineer = promptEngineers[0] || null;
    const otherPromptEngineers = promptEngineers.slice(1);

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
    const allChiefApplicants = chiefProfiles.map((chief) => {
      const supervisedIds = applicantsByChiefUserId.get(chief.id) || [];
      const supervisedApplicants = supervisedIds
        .map((id) => formattedApplicantById.get(id))
        .filter(Boolean);

      const selfApplicantRow = applicantByUserId.get(chief.id);
      const directClients = selfApplicantRow
        ? clientsByApplicantId.get(selfApplicantRow.id) || []
        : [];

      return {
        id: chief.id,
        fullName: chief.fullName,
        email: chief.email,
        accountStatus: chief.accountStatus,
        lineManager: owners[0] || null,
        supervisedApplicants,
        directClients,
      };
    });

    const unassignedApplicants = formattedApplicants.filter(
      (a) => a.role === 'applicant' && !a.lineManager
    );

    // Build Competency Centers according to viewer's exact scope!
    const isExecutive = ['owner', 'admin', 'operations'].includes(profile.role);
    let competencyCenter = 'All Competency Centers';
    let centers = [];
    let myContext = {
      role: profile.role,
      fullName: profile.full_name || '',
      lineManager: owners[0] || null,
      myClients: [],
      competencyCenter,
    };

    if (isExecutive) {
      competencyCenter = 'Executive — All Competency Centers';
      centers = [
        // 1. Chief Auditor -> Audit
        ...(chiefAuditors.length > 0 || teamAuditors.length > 0
          ? [
              {
                key: 'audit',
                title: 'Audit Competency Center',
                lead: chiefAuditors[0] || {
                  id: 'vacant-chief-auditor',
                  fullName: 'Chief Auditor',
                  role: 'chief_auditor',
                  email: '',
                  accountStatus: 'active',
                },
                leadRoleLabel: 'Chief Auditor',
                members: teamAuditors.map((a) => ({
                  id: a.id,
                  fullName: a.fullName,
                  email: a.email,
                  roleLabel: 'Auditor',
                  accountStatus: a.accountStatus,
                  clients: [],
                })),
              },
            ]
          : []),
        // 2. Operations
        ...operations.map((op) => ({
          key: `operations-${op.id}`,
          title: 'Operations',
          lead: op,
          leadRoleLabel: 'Operations',
          members: [],
        })),
        // 3. Admin
        ...admins.map((adm) => ({
          key: `admin-${adm.id}`,
          title: 'Administration',
          lead: adm,
          leadRoleLabel: 'Admin',
          members: [],
        })),
        // 4. Chief Applicant -> Applicants -> Clients
        ...allChiefApplicants.map((chief) => ({
          key: `chief-applicant-${chief.id}`,
          title: 'Applicant Competency Center',
          lead: {
            id: chief.id,
            fullName: chief.fullName,
            email: chief.email,
            accountStatus: chief.accountStatus,
          },
          leadRoleLabel: 'Chief Applicant',
          directClients: chief.directClients,
          members: chief.supervisedApplicants.map((app) => ({
            id: app.id,
            userId: app.userId,
            fullName: app.fullName,
            email: app.email,
            roleLabel: 'Applicant',
            accountStatus: app.accountStatus,
            clients: app.clients || [],
          })),
        })),
        ...(unassignedApplicants.length > 0
          ? [
              {
                key: 'unassigned-applicants',
                title: 'Applicant Competency Center',
                lead: {
                  id: 'unassigned-chief',
                  fullName: 'Unassigned Line Manager',
                  email: '',
                  accountStatus: 'active',
                },
                leadRoleLabel: 'Chief Applicant (Pending)',
                members: unassignedApplicants.map((app) => ({
                  id: app.id,
                  userId: app.userId,
                  fullName: app.fullName,
                  email: app.email,
                  roleLabel: 'Applicant',
                  accountStatus: app.accountStatus,
                  clients: app.clients || [],
                })),
              },
            ]
          : []),
        // 5. Chief Prompt Engineer -> Prompt Engineers
        ...(chiefPromptEngineer
          ? [
              {
                key: 'prompt-engineering',
                title: 'Prompt Engineering Competency Center',
                lead: chiefPromptEngineer,
                leadRoleLabel: 'Chief Prompt Engineer',
                members: otherPromptEngineers.map((pe) => ({
                  id: pe.id,
                  fullName: pe.fullName,
                  email: pe.email,
                  roleLabel: 'Prompt Engineer',
                  accountStatus: pe.accountStatus,
                  clients: [],
                })),
              },
            ]
          : []),
      ];
    } else if (profile.role === 'applicant') {
      // STRICT SCOPING: Applicant sees ONLY Owner -> Their Line Manager -> Self -> Their Own Clients!
      competencyCenter = 'Applicant Competency Center (Your Chain)';
      const myAppRow = applicantByUserId.get(profile.id);
      const myDetailed = myAppRow ? formattedApplicantById.get(myAppRow.id) : null;
      const myLineManager = myDetailed?.lineManager || allChiefApplicants[0] || owners[0] || null;
      const myClients = myDetailed?.clients || [];

      myContext = {
        role: profile.role,
        fullName: profile.full_name || 'Applicant',
        lineManager: myLineManager,
        myClients,
        competencyCenter,
      };

      centers = [
        {
          key: 'my-applicant-chain',
          title: 'Your Reporting Chain',
          lead: myLineManager
            ? {
                id: myLineManager.id,
                fullName: myLineManager.fullName,
                email: myLineManager.email || '',
                accountStatus: myLineManager.accountStatus || 'active',
              }
            : {
                id: 'line-manager',
                fullName: 'Chief Applicant',
                email: '',
                accountStatus: 'active',
              },
          leadRoleLabel: myLineManager?.role === 'owner' ? 'Owner' : 'Chief Applicant (Line Manager)',
          members: [
            {
              id: myDetailed?.id || profile.id,
              userId: profile.id,
              fullName: profile.full_name || 'You',
              email: profile.email || '',
              roleLabel: 'Applicant (You)',
              accountStatus: profile.account_status || 'active',
              isSelf: true,
              clients: myClients,
            },
          ],
        },
      ];
    } else if (profile.role === 'chief_applicant') {
      competencyCenter = 'Applicant Competency Center';
      const myChief = allChiefApplicants.find((c) => c.id === profile.id) || {
        id: profile.id,
        fullName: profile.full_name || 'Chief Applicant',
        email: profile.email || '',
        accountStatus: profile.account_status || 'active',
        supervisedApplicants: [],
        directClients: [],
      };
      myContext = {
        role: profile.role,
        fullName: myChief.fullName,
        lineManager: owners[0] || null,
        myClients: myChief.directClients || [],
        competencyCenter,
      };
      centers = [
        {
          key: `chief-applicant-${myChief.id}`,
          title: 'Applicant Competency Center',
          lead: {
            id: myChief.id,
            fullName: myChief.fullName,
            email: myChief.email,
            accountStatus: myChief.accountStatus,
            isSelf: true,
          },
          leadRoleLabel: 'Chief Applicant (You)',
          directClients: myChief.directClients || [],
          members: (myChief.supervisedApplicants || []).map((app) => ({
            id: app.id,
            userId: app.userId,
            fullName: app.fullName,
            email: app.email,
            roleLabel: 'Applicant',
            accountStatus: app.accountStatus,
            clients: app.clients || [],
          })),
        },
      ];
    } else if (profile.role === 'team_auditor' || profile.role === 'chief_auditor') {
      competencyCenter = 'Audit Competency Center';
      const lead = chiefAuditors[0] || {
        id: profile.id,
        fullName: profile.full_name || 'Chief Auditor',
        email: profile.email || '',
        accountStatus: profile.account_status || 'active',
      };
      myContext = {
        role: profile.role,
        fullName: profile.full_name || '',
        lineManager: profile.role === 'chief_auditor' ? owners[0] || null : lead,
        myClients: [],
        competencyCenter,
      };
      centers = [
        {
          key: 'audit-center',
          title: 'Audit Competency Center',
          lead,
          leadRoleLabel: 'Chief Auditor',
          members: teamAuditors.map((a) => ({
            id: a.id,
            fullName: a.fullName,
            email: a.email,
            roleLabel: a.id === profile.id ? 'Auditor (You)' : 'Auditor',
            accountStatus: a.accountStatus,
            isSelf: a.id === profile.id,
            clients: [],
          })),
        },
      ];
    } else if (profile.role === 'prompt_engineer') {
      competencyCenter = 'Prompt Engineering Competency Center';
      const lead = chiefPromptEngineer || {
        id: profile.id,
        fullName: profile.full_name || 'Chief Prompt Engineer',
        email: profile.email || '',
        accountStatus: profile.account_status || 'active',
      };
      myContext = {
        role: profile.role,
        fullName: profile.full_name || '',
        lineManager: lead.id === profile.id ? owners[0] || null : lead,
        myClients: [],
        competencyCenter,
      };
      centers = [
        {
          key: 'prompt-center',
          title: 'Prompt Engineering Competency Center',
          lead,
          leadRoleLabel: 'Chief Prompt Engineer',
          members: otherPromptEngineers.map((pe) => ({
            id: pe.id,
            fullName: pe.fullName,
            email: pe.email,
            roleLabel: pe.id === profile.id ? 'Prompt Engineer (You)' : 'Prompt Engineer',
            accountStatus: pe.accountStatus,
            isSelf: pe.id === profile.id,
            clients: [],
          })),
        },
      ];
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).json({
      owners,
      centers,
      competencyCenter,
      isExecutive,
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
