import { FiBriefcase, FiLayers, FiLoader, FiPlus, FiUserPlus, FiUsers, FiX, FiAlertCircle } from 'react-icons/fi';
import { getActiveProfileIds } from '../../lib/workshop/workshopTabs';

/**
 * Browser-style Multi-Tab Bar for Applicant & Chief Applicant Workshops.
 * Shows every open application tab, live background AI activity dots,
 * active profile count vs max limit, and quick "+ Same Profile Job" / "+ New Profile Tab" buttons.
 */
export default function WorkshopTabBar({
  tabs = [],
  activeTabId = '',
  maxProfiles = 3,
  maxTabs = 8,
  tabNotice = '',
  onSelectTab,
  onCloseTab,
  onNewSameProfileTab,
  onNewProfileTab,
  onDismissNotice,
}) {
  const activeProfileIds = getActiveProfileIds(tabs);
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0] || null;
  const profilesAtCap = activeProfileIds.length >= maxProfiles;
  const tabsAtCap = tabs.length >= maxTabs;
  const runningCount = tabs.filter((t) => t.isBusy).length;

  return (
    <div
      style={{
        marginBottom: 18,
        borderRadius: 14,
        border: '1px solid #cbd5e1',
        background: '#f8fafc',
        padding: '12px 14px',
        boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
      }}
    >
      {/* Top Meta Strip */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              color: '#0f172a',
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
            }}
          >
            <FiLayers size={13} color="#1E50C3" />
            Concurrent Workshop Tabs
          </span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 10px',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
              background: profilesAtCap ? '#fef3c7' : '#dbeafe',
              color: profilesAtCap ? '#92400e' : '#1d4ed8',
              border: `1px solid ${profilesAtCap ? '#fcd34d' : '#bfdbfe'}`,
            }}
          >
            <FiUsers size={11} />
            Profiles Open: {activeProfileIds.length} / {maxProfiles} max
          </span>

          <span
            style={{
              padding: '3px 9px',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 600,
              background: '#fff',
              color: '#475569',
              border: '1px solid #e2e8f0',
            }}
          >
            Jobs Open: {tabs.length} / {maxTabs}
          </span>

          {runningCount > 0 && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 9px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: '#ecfdf5',
                color: '#047857',
                border: '1px solid #a7f3d0',
              }}
            >
              <FiLoader size={11} className="animate-spin" />
              {runningCount} AI job{runningCount === 1 ? '' : 's'} running in parallel
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {activeTab?.clientId && (
            <button
              type="button"
              disabled={tabsAtCap}
              onClick={() => onNewSameProfileTab(activeTab.clientId, activeTab.clientName)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 9,
                border: '1px solid #bfdbfe',
                background: tabsAtCap ? '#e2e8f0' : '#eff6ff',
                color: tabsAtCap ? '#94a3b8' : '#1d4ed8',
                fontSize: 12,
                fontWeight: 700,
                cursor: tabsAtCap ? 'not-allowed' : 'pointer',
              }}
            >
              <FiPlus size={13} />
              New Job ({activeTab.clientName?.split(' ')[0] || 'Same Profile'})
            </button>
          )}

          <button
            type="button"
            disabled={tabsAtCap}
            onClick={onNewProfileTab}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 13px',
              borderRadius: 9,
              border: 'none',
              background: tabsAtCap ? '#94a3b8' : '#1E50C3',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              cursor: tabsAtCap ? 'not-allowed' : 'pointer',
            }}
          >
            <FiUserPlus size={13} />
            New Profile Tab
          </button>
        </div>
      </div>

      {/* Tab Strip */}
      <div
        role="tablist"
        aria-label="Open workshop job tabs"
        style={{
          display: 'flex',
          alignItems: 'stretch',
          gap: 8,
          overflowX: 'auto',
          paddingBottom: 2,
        }}
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const jobTitle = [tab.company, tab.position].filter(Boolean).join(' · ');

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                minWidth: 195,
                maxWidth: 270,
                padding: '9px 11px',
                borderRadius: 10,
                border: isActive ? '2px solid #1E50C3' : '1px solid #cbd5e1',
                background: isActive ? '#fff' : '#f1f5f9',
                boxShadow: isActive ? '0 3px 10px rgba(30,80,195,0.10)' : 'none',
                cursor: 'pointer',
                flexShrink: 0,
                transition: 'all 0.15s ease',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {tab.isBusy ? (
                    <FiLoader size={12} color="#1E50C3" className="animate-spin" style={{ flexShrink: 0 }} />
                  ) : (
                    <FiBriefcase size={12} color={isActive ? '#1E50C3' : '#64748b'} style={{ flexShrink: 0 }} />
                  )}
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: isActive ? '#0f172a' : '#334155',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tab.clientName || `Profile Tab ${index + 1}`}
                  </span>
                </div>

                <div
                  style={{
                    marginTop: 3,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      fontSize: 11,
                      color: '#64748b',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {jobTitle || 'New job application'}
                  </span>
                  {tab.statusLabel && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 999,
                        flexShrink: 0,
                        background: tab.isBusy
                          ? '#dbeafe'
                          : tab.statusLabel === 'Ready'
                            ? '#dcfce7'
                            : '#e2e8f0',
                        color: tab.isBusy
                          ? '#1d4ed8'
                          : tab.statusLabel === 'Ready'
                            ? '#15803d'
                            : '#475569',
                      }}
                    >
                      {tab.statusLabel}
                    </span>
                  )}
                </div>
              </div>

              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Close ${tab.clientName || `tab ${index + 1}`}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    border: 'none',
                    background: 'transparent',
                    color: '#64748b',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <FiX size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {tabNotice && (
        <div
          role="alert"
          style={{
            marginTop: 10,
            padding: '9px 12px',
            borderRadius: 9,
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            color: '#92400e',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <FiAlertCircle size={14} style={{ flexShrink: 0 }} />
            {tabNotice}
          </span>
          {onDismissNotice && (
            <button
              type="button"
              onClick={onDismissNotice}
              style={{ border: 'none', background: 'transparent', color: '#92400e', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}
