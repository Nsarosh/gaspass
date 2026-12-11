/** App shell: fixed/collapsible sidebar (13 items), top nav, main content.
 * Mobile: sidebar becomes a drawer; no horizontal page overflow. */
import type { ReactNode } from 'react';
import type { ConnectionState } from '../adapter';
import { useTheme } from '../theme';
import { Icon, type IconName } from './ui';

export type RouteId =
  | 'overview'
  | 'sponsorship'
  | 'policies'
  | 'streams'
  | 'entitlements'
  | 'transactions'
  | 'reservations'
  | 'security'
  | 'trust'
  | 'analytics'
  | 'intelligence'
  | 'optimizer'
  | 'settings';

export interface NavItem {
  id: RouteId;
  label: string;
  icon: IconName;
  section?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: 'grid', section: 'Monitor' },
  { id: 'sponsorship', label: 'Sponsorship', icon: 'shield' },
  { id: 'policies', label: 'Policies', icon: 'doc' },
  { id: 'streams', label: 'Streams', icon: 'activity' },
  { id: 'entitlements', label: 'Entitlements', icon: 'key' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
  { id: 'reservations', label: 'Reservations', icon: 'clock' },
  { id: 'security', label: 'Security Center', icon: 'lock', section: 'Security' },
  { id: 'trust', label: 'Trust & Reputation', icon: 'eye' },
  { id: 'analytics', label: 'Analytics', icon: 'chart', section: 'Insights' },
  { id: 'intelligence', label: 'Sponsor Intelligence', icon: 'eye' },
  { id: 'optimizer', label: 'Policy Optimizer', icon: 'zap' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

export const ROUTE_TITLES: Record<RouteId, { title: string; sub: string }> = {
  overview: { title: 'Overview', sub: 'Sponsor budget, streams, and security at a glance' },
  sponsorship: { title: 'Sponsorship', sub: 'Paymaster, sponsor account, limits, and history' },
  policies: { title: 'Policy Studio', sub: 'Inspect policies and draft changes before applying' },
  streams: { title: 'Stream Monitor', sub: 'Time-based quota streams and their lifecycle' },
  entitlements: { title: 'Entitlements', sub: 'GasPassNFT entitlement validity and eligibility' },
  transactions: { title: 'Transaction Explorer', sub: 'UserOperations, sponsor cost, and rejection reasons' },
  reservations: { title: 'Reservation Monitor', sub: 'Sponsorship reservations: committed quota, settlement, races' },
  security: { title: 'Security Center', sub: 'Rejection reference, events, and attack replay' },
  trust: { title: 'Trust & Reputation', sub: 'Rule-based trust for target applications — no numeric score' },
  analytics: { title: 'Analytics', sub: 'Sponsorship utilization over time' },
  intelligence: { title: 'Sponsor Intelligence', sub: 'Budget, history, rejections, streams, and I1 accounting — read-only' },
  optimizer: { title: 'Policy Optimizer', sub: 'Safer quotas from measured usage — recommendations only' },
  settings: { title: 'Settings', sub: 'Data source, network, and appearance' },
};

export function Layout({
  route,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  connection,
  source,
  onRefresh,
  refreshing,
  children,
}: {
  route: RouteId;
  onNavigate: (r: RouteId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  connection: ConnectionState | null;
  source: 'live' | 'demo';
  onRefresh: () => void;
  refreshing: boolean;
  children: ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();
  const meta = ROUTE_TITLES[route];
  const connDot =
    source === 'demo'
      ? 'grey'
      : connection?.status === 'connected'
        ? 'green'
        : connection?.status === 'error'
          ? 'red'
          : 'grey';
  const connLabel =
    source === 'demo'
      ? 'Demo — no connection'
      : connection?.status === 'connected'
        ? `Connected · chain ${connection.chainId}`
        : connection?.status === 'error'
          ? 'Connection error'
          : 'Disconnected';
  return (
    <div className="app-shell">
      {mobileOpen ? <div className="sidebar-scrim" onClick={onCloseMobile} aria-hidden="true" /> : null}
      <aside className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' open' : ''}`} aria-label="Primary">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">G</span>
          <span className="brand-text">
            <span className="brand-name">GasPass</span>
            <br />
            <span className="brand-tag">Security Command Center</span>
          </span>
        </div>
        <nav className="nav" aria-label="Sections">
          {NAV_ITEMS.map((item) => (
            <div key={item.id}>
              {item.section ? <div className="nav-section">{item.section}</div> : null}
              <button
                type="button"
                className={`nav-item${route === item.id ? ' active' : ''}`}
                aria-current={route === item.id ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
              >
                <span className="nav-icon"><Icon name={item.icon} /></span>
                <span className="nav-label">{item.label}</span>
              </button>
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button type="button" className="nav-item" onClick={onToggleCollapse} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <span className="nav-icon"><Icon name="chevron" /></span>
            <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
          </button>
        </div>
      </aside>

      <div className={`main-wrap${collapsed ? ' collapsed' : ''}`}>
        <header className="topnav">
          <button type="button" className="btn icon ghost hamburger" aria-label="Open navigation" onClick={onOpenMobile}>
            <Icon name="menu" />
          </button>
          <div className="topnav-titles">
            <div className="topnav-title">{meta.title}</div>
            <div className="topnav-sub">{meta.sub}</div>
          </div>
          <div className="topnav-spacer" />
          <span className="status-item" title={connection?.lastError ?? ''}>
            <span className={`dot ${connDot}`} aria-hidden="true" />
            {connLabel}
          </span>
          <button
            type="button"
            className="btn sm"
            onClick={onRefresh}
            disabled={refreshing}
            title="Re-read all panels from the adapter"
          >
            <Icon name="refresh" size={14} /> <span className="btn-label">Refresh</span>
          </button>
          <button
            type="button"
            className="btn icon ghost"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </header>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
