import NextImage from 'next/image';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  FiBell,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiCreditCard,
  FiHelpCircle,
  FiHome,
  FiLink,
  FiLogOut,
  FiMenu,
  FiMessageSquare,
  FiSearch,
  FiSettings,
  FiTrendingUp,
  FiX,
} from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import { getRoleHome, USER_ROLES } from '../config/roles';
import { createClient } from '../../lib/supabase/client';
import { Avatar } from './PortalUI';
import ClientProductTour from './ClientProductTour';

async function getClientAccessToken() {
  const supabase = createClient();

  if (!supabase) {
    throw new Error(
      'The Supabase connection is unavailable.'
    );
  }

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error(
      'Your session has expired.'
    );
  }

  return session.access_token;
}

function formatNotificationDate(value) {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const pageMeta = {
  '/dashboard': ['Dashboard', 'Track applications, monitor progress, and stay in control of your job search.'],
  '/job-links': ['Job Links', 'Send job links and track application progress.'],
  '/messages': ['Messages', 'Chat directly with your matched ApplyLoop Applicant.'],
  '/growth': ['Career Growth', 'Build job-ready skills with a personalized learning plan.'],
  '/billing': ['Billing & Subscription', 'Manage your plan, billing history, and application volume.'],
  '/settings': ['Settings', 'Update your profile, work preferences, and account details.'],
  '/notifications': ['Notifications', 'Review important application and interview updates.'],
  '/support': ['Help & Support', 'Get help with your account, applications, or technical issues.'],
  '/applications/[id]': ['Job Application', 'Review the full application, documents, status, and feedback.'],
};

export default function DashboardLayout({
  children,
  logout: logoutProp,
  searchValue = '',
  onSearchChange,
  showSearch = true,
}) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuTrigger = useRef(null);
  const drawer = useRef(null);
  const closeTrigger = useRef(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const launcher = menuTrigger.current;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const dismiss = () => setMobileOpen(false);
    closeTrigger.current?.focus();
    function onKey(event) {
      if (event.key === 'Escape') dismiss();
      if (event.key !== 'Tab') return;
      const items = [...drawer.current.querySelectorAll('a[href],button:enabled,input:enabled')]
        .filter(node => node.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    desktop.addEventListener('change',dismiss);
    document.addEventListener('keydown',onKey);
    return () => {
      desktop.removeEventListener('change',dismiss);
      document.removeEventListener('keydown',onKey);
      if (!desktop.matches) launcher?.focus();
    };
  }, [mobileOpen]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [previewClient, setPreviewClient] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [headerSearchValue, setHeaderSearchValue] = useState('');
  const [tourOpen, setTourOpen] = useState(false);
  const [tourChecked, setTourChecked] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [
    isLoadingNotifications,
    setIsLoadingNotifications,
  ] = useState(false);
  const [
    notificationsError,
    setNotificationsError,
  ] = useState('');
  const previewClientId =
    router.isReady
      ? Array.isArray(
          router.query.previewClientId
        )
        ? router.query.previewClientId[0]
        : router.query.previewClientId || ''
      : '';

  const isClientPreview =
    [
      USER_ROLES.OWNER,
      USER_ROLES.ADMIN,
    ].includes(user?.role) &&
    Boolean(previewClientId);

  const previewRoleLabel =
    user?.role === USER_ROLES.ADMIN
      ? 'Admin'
      : 'Owner';

  const previewExitHref =
    user?.role === USER_ROLES.ADMIN
      ? '/admin'
      : '/owner/client-management';

  const displayUser =
    isClientPreview && previewClient
      ? {
          name: previewClient.fullName,
          email: previewClient.email,
        }
      : user;

  const [title, subtitle] =
    pageMeta[router.pathname] ||
    ['ApplyLoop', ''];

  const navItems = [
    {
      icon: FiHome,
      label: 'Home',
      href: '/dashboard',
      tour: 'home-nav',
    },
    ...(!isClientPreview
      ? [
          {
            icon: FiLink,
            label: 'Job Links',
            href: '/job-links',
          },
          {
            icon: FiMessageSquare,
            label: 'Messages',
            href: '/messages',
          },
        ]
      : []),
    {
      icon: FiCreditCard,
      label: 'Billing & Subscription',
      href: '/billing',
      disabled: true,
      badge: 'v2',
    },
    {
      icon: FiTrendingUp,
      label: 'Growth',
      href: '/growth',
      disabled: true,
      badge: 'v2',
    },
    {
      icon: FiSettings,
      label: 'Settings',
      href: '/settings',
      tour: 'settings-nav',
    },
  ];

  const handleLogout = () => typeof logoutProp === 'function' ? logoutProp() : logout();

  const displayedSearchValue =
    typeof onSearchChange === 'function'
      ? searchValue
      : headerSearchValue;

  const handleHeaderSearchChange = (value) => {
    if (typeof onSearchChange === 'function') {
      onSearchChange(value);
      return;
    }

    setHeaderSearchValue(value);
  };

  const handleHeaderSearchSubmit = (event) => {
    event.preventDefault();

    const query =
      displayedSearchValue.trim();

    if (!query) {
      if (router.pathname !== '/dashboard') {
        router.push(
          isClientPreview
            ? {
                pathname: '/dashboard',
                query: {
                  previewClientId,
                },
              }
            : '/dashboard'
        );
      }

      return;
    }

    if (router.pathname === '/dashboard') {
      return;
    }

    router.push({
      pathname: '/dashboard',
      query: {
        ...(isClientPreview
          ? {
              previewClientId,
            }
          : {}),
        search: query,
      },
    });
  };

  useEffect(() => {
    if (
      !router.isReady ||
      !isClientPreview
    ) {
      setPreviewClient(null);
      setPreviewError('');

      return undefined;
    }

    let cancelled = false;

    const loadPreviewClient = async () => {
      setPreviewError('');

      try {
        const accessToken =
          await getClientAccessToken();

        const response = await fetch(
          '/api/admin/clients',
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
          }
        );

        const result = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.error ||
              'The client could not be loaded.'
          );
        }

        const selectedClient =
          (result.clients || []).find(
            (client) =>
              String(client.id) ===
              String(previewClientId)
          );

        if (!selectedClient) {
          throw new Error(
            'The selected client could not be found.'
          );
        }

        if (!cancelled) {
          setPreviewClient(
            selectedClient
          );
        }
      } catch (error) {
        if (!cancelled) {
          setPreviewError(
            error.message ||
              'The client preview could not be loaded.'
          );
        }
      }
    };

    loadPreviewClient();

    return () => {
      cancelled = true;
    };
  }, [
    isClientPreview,
    previewClientId,
    router.isReady,
  ]);

  useEffect(() => {
    if (
      user?.role &&
      user.role !== USER_ROLES.USER_CLIENT &&
      !isClientPreview
    ) {
      router.replace(
        getRoleHome(user.role)
      );
    }
  }, [
    isClientPreview,
    router,
    user?.role,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      router.pathname !== '/dashboard' ||
      user?.role !== USER_ROLES.USER_CLIENT ||
      process.env.NODE_ENV === 'production'
    ) {
      return;
    }

    const tourQuery =
      Array.isArray(router.query.tour)
        ? router.query.tour[0]
        : router.query.tour;

    if (tourQuery === '1') {
      setTourChecked(true);

      window.setTimeout(() => {
        setTourOpen(true);
      }, 300);
    }
  }, [
    router.isReady,
    router.pathname,
    router.query.tour,
    user?.role,
  ]);

  useEffect(() => {
    if (
      !router.isReady ||
      router.pathname !== '/dashboard' ||
      user?.role !== USER_ROLES.USER_CLIENT ||
      tourChecked
    ) {
      return undefined;
    }

    let cancelled = false;

    const loadTutorialProgress = async () => {
      try {
        const accessToken =
          await getClientAccessToken();

        const response = await fetch(
          '/api/client/tutorial',
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
          }
        );

        const data = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.error ||
              'Tutorial progress could not be loaded.'
          );
        }

        if (!cancelled) {
          if (data.shouldAutoStart) {
            window.setTimeout(() => {
              if (!cancelled) {
                setTourOpen(true);
                setTourChecked(true);
              }
            }, 700);
          } else {
            setTourChecked(true);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setTourChecked(true);

          console.error(
            'Client tutorial load error:',
            error
          );
        }
      }
    };

    loadTutorialProgress();

    return () => {
      cancelled = true;
    };
  }, [
    router.isReady,
    router.pathname,
    tourChecked,
    user?.role,
  ]);

  const saveTutorialProgress =
    async (action) => {
      const accessToken =
        await getClientAccessToken();

      const response = await fetch(
        '/api/client/tutorial',
        {
          method: 'PATCH',
          headers: {
            Authorization:
              `Bearer ${accessToken}`,
            'Content-Type':
              'application/json',
          },
          body: JSON.stringify({
            action,
          }),
        }
      );

      const data = await response
        .json()
        .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.error ||
            'Tutorial progress could not be saved.'
        );
      }

      setTourOpen(false);

      return data;
    };

  useEffect(() => {
    if (
      !router.isReady ||
      user?.role !== USER_ROLES.USER_CLIENT
    ) {
      setNotifications([]);
      setUnreadCount(0);
      return undefined;
    }

    let cancelled = false;

    const loadNotifications = async (silent = false) => {
      if (!silent) {
        setIsLoadingNotifications(true);
        setNotificationsError('');
      }

      try {
        const accessToken =
          await getClientAccessToken();

        const response = await fetch(
          '/api/client/notifications',
          {
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
            },
          }
        );

        const data = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.error ||
              'Notifications could not be loaded.'
          );
        }

        if (!cancelled) {
          setNotifications(
            Array.isArray(data.notifications)
              ? data.notifications
              : []
          );

          setUnreadCount(
            Number(data.unreadCount) || 0
          );
        }
      } catch (error) {
        if (!cancelled && !silent) {
          setNotificationsError(
            error.message ||
              'Notifications could not be loaded.'
          );
        }
      } finally {
        if (!cancelled && !silent) {
          setIsLoadingNotifications(false);
        }
      }
    };

    loadNotifications(false);

    const interval = setInterval(() => {
      loadNotifications(true);
    }, 15000);

    const handleFocus = () => {
      loadNotifications(true);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleFocus);
    }

    return () => {
      cancelled = true;
      clearInterval(interval);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocus);
      }
    };
  }, [
    router.isReady,
    user?.role,
  ]);

  const markNotificationRead =
    async (notification) => {
      try {
        if (!notification.read) {
          const accessToken =
            await getClientAccessToken();

          const response = await fetch(
            '/api/client/notifications',
            {
              method: 'PATCH',
              headers: {
                Authorization:
                  `Bearer ${accessToken}`,
                'Content-Type':
                  'application/json',
              },
              body: JSON.stringify({
                notificationId:
                  notification.id,
              }),
            }
          );

          const data = await response
            .json()
            .catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              data.error ||
                'Notification could not be updated.'
            );
          }

          setNotifications((current) =>
            current.map((item) =>
              item.id === notification.id
                ? {
                    ...item,
                    read: true,
                    readAt:
                      new Date().toISOString(),
                  }
                : item
            )
          );

          setUnreadCount(
            Number(data.unreadCount) || 0
          );
        }
      } catch (error) {
        setNotificationsError(
          error.message ||
            'Notification could not be updated.'
        );
      }

      setNotificationsOpen(false);

      if (notification.href) {
        router.push(notification.href);
      }
    };

  const markAllNotificationsRead =
    async () => {
      try {
        const accessToken =
          await getClientAccessToken();

        const response = await fetch(
          '/api/client/notifications',
          {
            method: 'PATCH',
            headers: {
              Authorization:
                `Bearer ${accessToken}`,
              'Content-Type':
                'application/json',
            },
            body: JSON.stringify({
              markAllRead: true,
            }),
          }
        );

        const data = await response
          .json()
          .catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.error ||
              'Notifications could not be updated.'
          );
        }

        const readAt =
          new Date().toISOString();

        setNotifications((current) =>
          current.map((notification) => ({
            ...notification,
            read: true,
            readAt,
          }))
        );

        setUnreadCount(0);
        setNotificationsError('');
      } catch (error) {
        setNotificationsError(
          error.message ||
            'Notifications could not be updated.'
        );
      }
    };

  return (
    <div className="applyloop-glance-scope applyloop-premium-workspace user-client-compact min-h-screen bg-slate-50 text-slate-900">
      {mobileOpen && <button className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}
      <aside id="client-navigation" ref={drawer} aria-label="Client navigation"
        className={`fixed inset-y-0 left-0 z-40 flex-col border-r border-slate-200 bg-white transition-all duration-200 ${
          sidebarCollapsed ? 'w-64 lg:w-20' : 'w-64'
        } ${mobileOpen ? 'flex translate-x-0' : 'hidden lg:flex -translate-x-full'} lg:translate-x-0`}
      >
        <div
          className={`flex h-24 items-center border-b border-slate-200 ${
            sidebarCollapsed ? 'justify-between px-6 lg:justify-center lg:px-3' : 'justify-between px-5'
          }`}
        >
          <Link
            href={
              isClientPreview
                ? {
                    pathname: '/dashboard',
                    query: {
                      previewClientId,
                    },
                  }
                : '/dashboard'
            }
            title="ApplyLoop"
            className="flex min-w-0 items-center gap-3"
          >
            <NextImage width={44} height={44}
              src="/logo.svg"
              alt="ApplyLoop"
              className="h-11 w-11 shrink-0 rounded-xl object-cover"
            />

            <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-xl font-bold tracking-tight text-slate-950">
                ApplyLoop
              </p>

              <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                Client Workspace
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-blue-50 hover:text-blue-700 lg:inline-flex ${
              sidebarCollapsed ? 'lg:absolute lg:-right-3.5 lg:top-8 lg:z-50 lg:bg-white lg:shadow-sm' : ''
            }`}
          >
            {sidebarCollapsed ? <FiChevronRight className="h-4 w-4" /> : <FiChevronLeft className="h-4 w-4" />}
          </button>
          <button aria-label="Close navigation" ref={closeTrigger} onClick={() => setMobileOpen(false)} className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 lg:hidden"><FiX /></button>
        </div>

        <nav className={`min-h-0 flex-1 space-y-2 overflow-y-auto ${sidebarCollapsed ? 'p-4 lg:px-2.5 lg:py-4' : 'p-4'}`}>
          {navItems.map(({ icon: Icon, label, href, tour, disabled, badge }) => {
            if (disabled) {
              return (
                <div
                  key={href}
                  aria-disabled="true"
                  title={`${label} is coming in v2`}
                  className={`flex cursor-not-allowed items-center rounded-xl text-sm font-semibold text-slate-400 opacity-60 select-none ${
                    sidebarCollapsed
                      ? 'justify-between gap-2 px-4 py-3.5 lg:justify-center lg:px-0'
                      : 'justify-between gap-2 px-4 py-3.5'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{label}</span>
                  </span>
                  {badge && (
                    <span className={`rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                      {badge}
                    </span>
                  )}
                </div>
              );
            }

            const active =
              router.pathname === href ||
              (
                href === '/dashboard' &&
                router.pathname ===
                  '/applications/[id]'
              );

            const targetHref =
              isClientPreview
                ? {
                    pathname: href,
                    query: {
                      previewClientId,
                    },
                  }
                : href;

            return <Link
                key={href}
                href={targetHref}
                title={label}
                data-tour={tour}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center rounded-xl text-sm font-semibold transition ${
                  sidebarCollapsed
                    ? 'gap-3 px-4 py-3.5 lg:justify-center lg:px-0'
                    : 'gap-3 px-4 py-3.5'
                } ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}><Icon className="h-5 w-5 shrink-0" /><span className={sidebarCollapsed ? 'lg:hidden' : ''}>{label}</span></Link>;
          })}
        </nav>
        <div className={`shrink-0 border-t border-slate-100 ${sidebarCollapsed ? 'p-4 lg:p-2.5' : 'p-4'}`}>
          <Link
            href={
              isClientPreview
                ? {
                    pathname: '/support',
                    query: {
                      previewClientId,
                    },
                  }
                : '/support'
            }
            title="Help & Support"
            data-tour="support-nav"
            className={`mb-2 flex w-full items-center rounded-xl text-sm font-semibold transition ${
              sidebarCollapsed
                ? 'gap-3 px-4 py-3.5 lg:justify-center lg:px-0'
                : 'gap-3 px-4 py-3.5'
            } ${
              router.pathname === '/support'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <FiHelpCircle className="h-5 w-5 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Help & Support</span>
          </Link>
          <div className="relative">
            <button
              data-tour="profile-menu"
              title={displayUser?.name || 'Client'}
              onClick={() =>
                setProfileOpen(
                  (value) => !value
                )
              }
              className={`applyloop-premium-profile flex w-full items-center rounded-xl bg-slate-50 text-left transition hover:bg-slate-100 ${
                sidebarCollapsed ? 'gap-3 p-4 lg:justify-center lg:p-2' : 'gap-3 p-4'
              }`}
            >
              <Avatar
                name={displayUser?.name}
                size="sm"
              />

              <span className={`min-w-0 flex-1 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                <span className="block truncate text-sm font-semibold text-slate-800">
                  {displayUser?.name ||
                    'Client'}
                </span>

                <span className="mt-0.5 block truncate text-xs text-slate-500">
                  {displayUser?.email ||
                    'client@applyloop.com'}
                </span>
              </span>

              <FiChevronDown className={`text-slate-400 ${sidebarCollapsed ? 'lg:hidden' : ''}`} />
            </button>

            {profileOpen && (
              <div className={`absolute bottom-full left-0 mb-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ${sidebarCollapsed ? 'min-w-[180px]' : 'right-0'}`}>
                {isClientPreview ? (
                  <Link
                    href={previewExitHref}
                    className="flex w-full items-center px-4 py-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"
                  >
                    Back to Client Management
                  </Link>
                ) : (
                  <button
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 px-4 py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <FiLogOut />
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className={`min-w-0 max-w-full transition-all duration-200 ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <header className="applyloop-premium-header user-client-compact-header sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex min-h-24 items-center justify-between gap-4 px-5 py-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                aria-label="Open navigation" aria-expanded={mobileOpen} aria-controls="client-navigation"
                ref={menuTrigger} onClick={() => setMobileOpen(true)}
                className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 shadow-sm lg:hidden"
              >
                <FiMenu className="h-5 w-5" />
              </button>

              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">
                  Client
                </p>

                <h1 className="mt-1 truncate text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                  {title}
                </h1>

                <p className="mt-1 hidden truncate text-sm text-slate-500 sm:block">
                  {subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {showSearch && (
                <form
                  onSubmit={handleHeaderSearchSubmit}
                  className="hidden xl:block"
                >
                  <label
                    data-tour="application-search"
                    className="relative block"
                  >
                    <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />

                    <input
                      type="search"
                      value={displayedSearchValue}
                      onChange={(event) =>
                        handleHeaderSearchChange(
                          event.target.value
                        )
                      }
                      placeholder="Search applications"
                      aria-label="Search applications"
                      className="h-11 w-[300px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-700 shadow-sm outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                    />
                  </label>
                </form>
              )}
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setNotificationsOpen(
                      (value) => !value
                    )
                  }
                  className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-700 shadow-sm transition hover:border-blue-200 hover:bg-blue-50"
                  aria-label="Notifications"
                  data-tour="notifications"
                >
                  <FiBell className="h-[18px] w-[18px]" />

                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[9px] font-bold text-white flex items-center justify-center ring-2 ring-white">
                      {unreadCount > 9
                        ? '9+'
                        : unreadCount}
                    </span>
                  )}
                </button>

                {notificationsOpen && (
                  <div className="absolute right-0 top-full mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <p className="text-[12px] font-semibold text-slate-900">
                        Notifications
                      </p>

                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={
                            markAllNotificationsRead
                          }
                          className="text-[10px] font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-[360px] overflow-y-auto">
                      {isLoadingNotifications ? (
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs text-slate-400">
                            Loading notifications...
                          </p>
                        </div>
                      ) : notificationsError ? (
                        <div className="px-4 py-6 text-center">
                          <p className="text-xs text-rose-500">
                            {notificationsError}
                          </p>
                        </div>
                      ) : notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center">
                          <p className="text-xs text-slate-400">
                            No notifications.
                          </p>
                        </div>
                      ) : (
                        notifications
                          .slice(0, 5)
                          .map((notification) => (
                            <button
                              type="button"
                              key={notification.id}
                              onClick={() =>
                                markNotificationRead(
                                  notification
                                )
                              }
                              className={`w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${
                                notification.read
                                  ? 'bg-white'
                                  : 'bg-blue-50/60'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                {!notification.read && (
                                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" />
                                )}

                                <div className="min-w-0">
                                  <p className="text-[11px] font-semibold text-slate-900">
                                    {notification.title}
                                  </p>

                                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                                    {notification.message}
                                  </p>

                                  <p className="mt-1.5 text-[9px] text-slate-400">
                                    {formatNotificationDate(
                                      notification.createdAt
                                    )}
                                  </p>
                                </div>
                              </div>
                            </button>
                          ))
                      )}
                    </div>

                    <Link
                      href={
                        isClientPreview
                          ? {
                              pathname:
                                '/notifications',
                              query: {
                                previewClientId,
                              },
                            }
                          : '/notifications'
                      }
                      onClick={() =>
                        setNotificationsOpen(false)
                      }
                      className="block border-t border-slate-100 px-4 py-3 text-center text-[11px] font-semibold text-blue-600 hover:bg-slate-50"
                    >
                      View all notifications
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
        <main className="user-client-compact-main min-w-0 max-w-full overflow-x-hidden px-5 py-9 sm:px-8 lg:py-10">
          {isClientPreview && (
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-blue-600">
                  {previewRoleLabel} Preview
                </p>

                <p className="mt-1 text-sm font-semibold text-blue-950">
                  {previewClient
                    ? `Viewing as ${previewClient.fullName}`
                    : 'Loading client preview...'}
                </p>

                <p className="mt-1 text-xs text-blue-700">
                  You are still signed in as{' '}
                  {previewRoleLabel}.
                </p>
              </div>

              <Link
                href={previewExitHref}
                className="inline-flex items-center justify-center rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
              >
                Back to Client Management
              </Link>
            </div>
          )}

          {previewError && (
            <div
              role="alert"
              className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700"
            >
              {previewError}
            </div>
          )}

          <div className="user-client-page-surface">
            {children}
          </div>
        </main>
      </div>
      <ClientProductTour
        open={tourOpen}
        onComplete={() =>
          saveTutorialProgress(
            'complete'
          )
        }
        onDismiss={() =>
          saveTutorialProgress(
            'dismiss'
          )
        }
      />
    </div>
  );
}
