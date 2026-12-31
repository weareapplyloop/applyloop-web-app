import { useEffect, useState } from 'react';
import Head from 'next/head';
import Image from 'next/image';
import { useRouter } from 'next/router';
import {
  FiBriefcase,
  FiChevronLeft,
  FiChevronRight,
  FiLink,
  FiLogOut,
  FiMessageSquare,
  FiShield,
  FiUsers,
} from 'react-icons/fi';
import { HiOutlineUserGroup } from 'react-icons/hi';
import ClientManagementWorkspace from '../../shared/components/ClientManagementWorkspace';
import AccountPauseControlPanel from '../../shared/components/AccountPauseControlPanel';
import ClientApplicantChatsOversight from '../../shared/components/ClientApplicantChatsOversight';
import StaffEscalationsBanner from '../../shared/components/StaffEscalationsBanner';
import OrgChartPanel from '../../shared/components/OrgChartPanel';
import LinkerManagementPage from './LinkerManagementPage';
import ChiefApplicantManagementPage from './ChiefApplicantManagementPage';
import {
  AddNewApplicantModal,
  ApplicantsManagementPage,
} from '../owner/OwnerPortal';
import { useAuth } from '../../shared/context/AuthContext';
import {
  getRoleHome,
  USER_ROLES,
} from '../../shared/config/roles';

export default function AdminPortal() {
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isLoading,
    logout,
  } = useAuth();

  const [section, setSectionState] = useState('clients');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Sync active admin tab with ?tab= URL query so browser refresh & deep links preserve state
  useEffect(() => {
    if (!router.isReady) return;
    const rawTab = Array.isArray(router.query.tab) ? router.query.tab[0] : router.query.tab;
    if (rawTab && typeof rawTab === 'string') {
      setSectionState(rawTab);
    }
  }, [router.isReady, router.query.tab]);

  const setSection = (nextTab) => {
    setSectionState(nextTab);
    if (router.isReady) {
      router.replace(
        { pathname: router.pathname, query: { ...router.query, tab: nextTab } },
        undefined,
        { shallow: true }
      );
    }
  };

  useEffect(() => {
    try {
      if (window.localStorage.getItem('applyloop_sidebar_collapsed') === '1') {
        setSidebarCollapsed(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('applyloop_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [
    workforceContext,
    setWorkforceContext,
  ] = useState(null);
  const [
    applicantRefreshKey,
    setApplicantRefreshKey,
  ] = useState(0);
  const [applicantModal, setApplicantModal] = useState({
    open: false,
    credentials: null,
    context: 'created',
  });

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (!isAuthenticated) {
      router.replace('/auth/login');
      return;
    }

    if (user?.role !== USER_ROLES.ADMIN) {
      router.replace(getRoleHome(user?.role));
    }
  }, [
    isAuthenticated,
    isLoading,
    router,
    user?.role,
  ]);

  const initials = (user?.name || 'Administrator')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((namePart) => namePart[0])
    .join('')
    .toUpperCase();

  if (
    isLoading ||
    !isAuthenticated ||
    user?.role !== USER_ROLES.ADMIN
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />

          <p className="mt-4 text-sm font-medium text-slate-600">
            Loading your workspace...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>
          {section === 'applicants'
            ? 'Applicants Management'
            : section === 'chief-applicants'
              ? 'Chief Applicants'
              : section === 'linkers'
                ? 'Linker Management'
                : 'Client Management'}{' '}
          | ApplyLoop
        </title>

        <meta
          name="description"
          content="Manage ApplyLoop client accounts and subscriptions."
        />
      </Head>

      <div className="applyloop-glance-scope min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
        <aside
          className={`fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 bg-white transition-all duration-200 lg:block ${
            sidebarCollapsed ? 'w-20' : 'w-64'
          }`}
        >
          <div
            className={`relative flex h-24 items-center border-b border-slate-200 ${
              sidebarCollapsed ? 'justify-center px-3' : 'justify-between px-5'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <Image
                src="/logo.svg"
                alt="ApplyLoop logo"
                width={44}
                height={44}
                priority
                className="h-11 w-11 shrink-0 rounded-xl object-cover"
              />

              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xl font-bold tracking-tight text-slate-950">
                    ApplyLoop
                  </p>

                  <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                    Admin Portal
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-blue-50 hover:text-blue-700 ${
                sidebarCollapsed ? 'absolute -right-3.5 top-8 z-50 bg-white shadow-sm' : ''
              }`}
            >
              {sidebarCollapsed ? <FiChevronRight className="h-4 w-4" /> : <FiChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          <nav className={`space-y-2 ${sidebarCollapsed ? 'px-2.5 py-4' : 'p-4'}`}>
            <button
              type="button"
              title="Client Management"
              onClick={() => setSection('clients')}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'clients'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <HiOutlineUserGroup className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Client Management</span>}
            </button>

            <button
              type="button"
              title="Applicants Management"
              onClick={() => setSection('applicants')}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'applicants'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FiBriefcase className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Applicants Management</span>}
            </button>

            <button
              type="button"
              title="Chief Applicants"
              onClick={() => {
                setSection('chief-applicants');
                setWorkforceContext(null);
              }}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'chief-applicants'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FiUsers className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Chief Applicants</span>}
            </button>

            <button
              type="button"
              title="Linker Management"
              onClick={() => setSection('linkers')}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'linkers'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FiLink className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Linker Management</span>}
            </button>

            <button
              type="button"
              title="Client–Applicant Chats"
              onClick={() => setSection('chats')}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'chats'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FiMessageSquare className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Client–Applicant Chats</span>}
            </button>

            <button
              type="button"
              title="Account Pause Controls"
              onClick={() => setSection('accounts')}
              className={`flex w-full items-center rounded-xl text-sm font-semibold transition ${
                sidebarCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-4 py-3.5'
              } ${
                section === 'accounts'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FiShield className="h-5 w-5 shrink-0" />
              {!sidebarCollapsed && <span>Account Pause Controls</span>}
            </button>
          </nav>

          <div className={`absolute bottom-0 left-0 right-0 border-t border-slate-200 ${sidebarCollapsed ? 'p-2.5' : 'p-4'}`}>
            <div className={`rounded-xl bg-slate-50 ${sidebarCollapsed ? 'p-2 flex justify-center' : 'p-4'}`}>
              <div className="flex items-center gap-3">
                <div
                  title={`${user.name} (Administrator)`}
                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700"
                >
                  {initials}
                </div>

                {!sidebarCollapsed && (
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {user.name}
                    </p>

                    <p className="mt-0.5 text-xs text-slate-500">
                      Administrator
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>

        <div className={`min-w-0 max-w-full transition-all duration-200 ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
          <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
            <div className="flex min-h-24 items-center justify-between gap-4 px-5 py-4 sm:px-8">
              <div className="flex items-center gap-3 lg:hidden">
                <Image
                  src="/logo.svg"
                  alt="ApplyLoop logo"
                  width={42}
                  height={42}
                  priority
                  className="h-11 w-11 rounded-xl object-cover"
                />

                <span className="text-lg font-bold text-slate-950">
                  ApplyLoop
                </span>
              </div>

              <div className="hidden lg:block">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">
                  Administrator
                </p>

                <p className="mt-1.5 text-base font-semibold text-slate-800">
                  {user.name}
                </p>
              </div>

              <button
                type="button"
                onClick={logout}
                className="ml-auto inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-all duration-200 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              >
                <FiLogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>

            <nav
              aria-label="Admin sections"
              className="flex gap-2 overflow-x-auto border-t border-slate-200 px-5 py-2.5 lg:hidden"
            >
              {[
                { key: 'clients', label: 'Clients' },
                { key: 'applicants', label: 'Applicants' },
                { key: 'chief-applicants', label: 'Chief Applicants' },
                { key: 'linkers', label: 'Linkers' },
                { key: 'chats', label: 'Client Chats' },
                { key: 'accounts', label: 'Pause Accounts' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setSection(tab.key);
                    if (tab.key === 'chief-applicants') {
                      setWorkforceContext(null);
                    }
                  }}
                  className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    section === tab.key
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </header>

          <main className="min-w-0 max-w-full overflow-x-hidden px-5 py-9 sm:px-8 lg:py-10">
            {workforceContext &&
              ['applicants', 'linkers'].includes(
                section
              ) && (
              <div className="mb-6 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-white to-indigo-50 p-5 shadow-sm">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                      Management Context
                    </p>

                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {workforceContext.clientName ||
                        'Client service team'}
                    </p>

                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      {workforceContext.applicantName
                        ? `Focus: ${workforceContext.applicantName}. `
                        : ''}
                      {workforceContext.reason ===
                      'linker-coverage'
                        ? 'Resolve missing Linker coverage for this Applicant.'
                        : workforceContext.reason ===
                            'applicant-health'
                          ? 'Review this Applicant’s workforce status before continuing Client work.'
                          : 'Manage the Applicants serving this Client.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSection(
                        'clients'
                      );
                      setWorkforceContext(
                        null
                      );
                    }}
                    className="inline-flex flex-shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-xs font-bold text-blue-700 shadow-sm transition hover:bg-blue-50"
                  >
                    Back to Client Management
                  </button>
                </div>
              </div>
            )}

            {section !== 'chief-applicants' && (
              <div className="mb-4">
                <StaffEscalationsBanner compact />
              </div>
            )}

            {section === 'clients' ? (
              <ClientManagementWorkspace
                mode="admin"
                onAdminIntervention={(
                  targetSection,
                  context
                ) => {
                  setWorkforceContext({
                    targetSection,
                    ...context,
                  });

                  setSection(
                    targetSection
                  );
                }}
              />
            ) : section === 'linkers' ? (
              <LinkerManagementPage
                managementContext={
                  workforceContext
                }
              />
            ) : section === 'chief-applicants' ? (
              <ChiefApplicantManagementPage />
            ) : section === 'chats' ? (
              <ClientApplicantChatsOversight />
            ) : section === 'accounts' ? (
              <div className="space-y-6">
                <AccountPauseControlPanel />
                <OrgChartPanel />
              </div>
            ) : (
              <ApplicantsManagementPage
                mode="admin"
                refreshKey={applicantRefreshKey}
                managementContext={
                  workforceContext
                }
                openAddApplicant={() =>
                  setApplicantModal({
                    open: true,
                    credentials: null,
                    context: 'created',
                  })
                }
                onPasswordReset={(credentials) =>
                  setApplicantModal({
                    open: true,
                    credentials,
                    context: 'reset',
                  })
                }
              />
            )}
          </main>

          <AddNewApplicantModal
            open={applicantModal.open}
            initialCredentials={applicantModal.credentials}
            credentialContext={applicantModal.context}
            onClose={() =>
              setApplicantModal({
                open: false,
                credentials: null,
                context: 'created',
              })
            }
            onCreated={() =>
              setApplicantRefreshKey(
                (current) => current + 1
              )
            }
          />
        </div>
      </div>
    </>
  );
}
