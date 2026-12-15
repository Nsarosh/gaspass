/** App shell — explorer shell (Taostats-quality transform, S1):
 * judge-path-first collapsible sidebar nav (same 17 routes/hashes),
 * ONE topbar band (breadcrumb · global search · status pill ·
 * refresh · overflow), judge checklist pinned in royal blue
 * above the sidebar foot, and a 5-item mobile bottom bar (<=760px).
 * There is no permanent network pill, wallet pill, bell, breadcrumb
 * row, or env-bar band: their honest content lives in the status
 * popover (the four trust axes, verbatim) and the overflow menu
 * (network detail, read-only/no-wallet notice, no-feed notice,
 * shortcuts, settings).
 *
 * Honesty rules for this shell:
 * - Navigation exposes ONLY screens that exist (17 routes, unchanged
 *   ids/hashes), grouped by the question each group answers.
 * - There is NO wallet in this read-only build: the overflow menu
 *   says so, "Connect wallet" is disabled with the reason, and no
 *   shell element shows an address that does not exist.
 * - Exactly one network is configured — Pharos Atlantic (chain
 *   688689). No other network is offered or implied.
 * - Notifications have NO feed and there is no background monitoring:
 *   the detector feed scans live only while the Sponsor/AI
 *   Intelligence screens are open (shared, bounded, read-only), and
 *   detector-inferred D2 episodes remain unavailable. The only alert
 *   badge the shell ever shows is a real live RPC
 *   error/disconnection on the status pill (demo NOT CONNECTED never
 *   badges).
 * - Environment (demo/live), RPC connection, configured-address
 *   verification, and the historical verified record are separate
 *   axes (trust.ts); the status pill names environment + RPC state
 *   only, its popover carries all four axes unmerged, and nothing
 *   implies overall HEALTHY while anything is unknown/disconnected.
 * - Global search searches real destinations (screens + actions). A
 *   66-character hex query offers a Transaction Explorer point lookup
 *   for that hash — it navigates there and prefills the lookup field;
 *   it never claims the hash exists until the lookup runs. */
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { copyText } from '../clipboard';
import type { ConnectionState } from '../adapter';
import { PHAROS_ATLANTIC_CHAIN_ID } from '../config';
import { Icon, useToast, type IconName } from './ui';
import { matchShortcut, paletteActionMatches } from '../shortcuts';
import { JUDGE_GUIDE_EVENT, JUDGE_GUIDE_STORAGE_KEY, requestJudgeChecklist, type JudgeGuideRequest } from '../onboarding';
import { requestTxLookupPrefill } from '../txLookupPrefill';
/* S2 UX/perf (2026-12-16): the shortcuts dialog is opened on demand
 * ("?" / overflow menu), so it is a lazy chunk off the initial bundle
 * and mounts only while open. */
const ShortcutsDialog = lazy(() =>
  import('./ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog })),
);
import { lockBodyScroll } from '../scrollLock';
import gaspassLogo from '../assets/gaspass-logo.png';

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
  | 'ai'
  | 'optimizer'
  | 'accounting'
  | 'developer'
  | 'proof'
  | 'settings'
  | 'notfound';

export interface NavItem {
  id: RouteId;
  label: string;
  icon: IconName;
  section?: string;
  /** Judge critical-path step (1 Overview -> 2 Proof/Verify-All ->
   * 3 Developer Hub how-it-works/demo). Rendered as a numbered badge
   * so the path is visible in the rail itself, not only in docs. */
  step?: number;
}

/* IA (webimp S3, judge critical path first): same 17 routes/hashes.
 * The first group IS the judge path, numbered in the rail —
 * 1 Overview (what GasPass is, current state) -> 2 Proof &
 * Verification (Verify-All, evidence) -> 3 Developer Hub (how it
 * works in practice: quickstart, playground simulation, demo
 * template). Proof previously sat 15th of 17 under Build &
 * Evidence, below every operator screen; a first-time evaluator
 * had to already know it existed. The remaining groups keep the
 * question grouping — Monitor (is sponsorship healthy?), Policies
 * (who may spend, how much?), Security (what is blocked, what is
 * trusted?), Insights (what is it costing / trending?), System.
 * Groups collapse (state persisted); every route has a unique icon
 * so the rail scans by shape, not by reading every label. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: 'grid', section: 'Judge path', step: 1 },
  { id: 'proof', label: 'Proof & Verification', icon: 'check', step: 2 },
  { id: 'developer', label: 'Developer Hub', icon: 'code', step: 3 },
  { id: 'sponsorship', label: 'Sponsorship', icon: 'shield', section: 'Monitor' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
  { id: 'policies', label: 'Policy Engine', icon: 'doc', section: 'Policies' },
  { id: 'entitlements', label: 'Entitlements', icon: 'key' },
  { id: 'reservations', label: 'Reservations', icon: 'clock' },
  { id: 'streams', label: 'Gas Streams', icon: 'activity' },
  { id: 'security', label: 'Security Center', icon: 'lock', section: 'Security' },
  { id: 'trust', label: 'Trust & Reputation', icon: 'eye' },
  { id: 'analytics', label: 'Analytics', icon: 'chart', section: 'Insights' },
  { id: 'accounting', label: 'Accounting', icon: 'scale' },
  { id: 'intelligence', label: 'Sponsor Intelligence', icon: 'radar' },
  { id: 'ai', label: 'Risk Signals', icon: 'gauge' },
  { id: 'optimizer', label: 'Policy Optimizer', icon: 'zap' },
  { id: 'settings', label: 'Settings', icon: 'gear', section: 'System' },
];
/** The question each nav group answers (spec §5.2). The question
 * lives in the group header tooltip, not as description text in the
 * rail — the IA should be self-evident and the sidebar must fit an
 * 800px viewport. Questions describe scope only — never a health or
 * verification claim. */
export const SECTION_GUIDE: Record<string, string> = {
  'Judge path': 'Start here: Overview, then Proof & Verify-All, then how it works / demo',
  Monitor: 'Is sponsorship healthy?',
  Policies: 'Who may spend, how much?',
  Security: 'What is blocked, what is trusted?',
  Insights: 'What is it costing / trending?',
  System: 'Data source & appearance',
};

/** Nav groups derived from NAV_ITEMS (section marks the first item
 * of each group), in rail order. */
export const NAV_GROUPS: { section: string; items: NavItem[] }[] = (() => {
  const groups: { section: string; items: NavItem[] }[] = [];
  for (const item of NAV_ITEMS) {
    if (item.section || groups.length === 0) {
      groups.push({ section: item.section ?? '', items: [] });
    }
    groups[groups.length - 1].items.push(item);
  }
  return groups;
})();

/** Mobile bottom bar (spec §5.4): the judge critical path in order
 * (Overview -> Proof -> Developer Hub), then Transactions, plus
 * More, which opens the full nav sheet. Same route ids. */
export const BOTTOM_NAV: { id: RouteId; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'proof', label: 'Proof', icon: 'check' },
  { id: 'developer', label: 'Developer', icon: 'code' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
];

/** Section a route belongs to. NAV_ITEMS only marks the first item
 * of each section, so derive it by scanning — the topbar breadcrumb and
 * search results previously showed a section only for those five
 * first items and left the other twelve routes unplaced. */
export function routeSection(route: RouteId): string | undefined {
  let current: string | undefined;
  for (const item of NAV_ITEMS) {
    if (item.section) current = item.section;
    if (item.id === route) return current;
  }
  return undefined;
}

/** Curated onward path per route (UIUX S2): every screen ends with
 * where to go next and why, so no route is a dead end and the judge
 * path (Overview -> Proof/Verify-All -> Developer Hub) is reachable
 * from anywhere in one click. `why` states what the destination
 * shows — never a health or verification claim about this screen. */
export const ROUTE_NEXT: Partial<Record<RouteId, { id: RouteId; why: string }[]>> = {
  overview: [
    { id: 'proof', why: 'Step 2 of the judge path: Verify-All and every claim against its evidence record' },
    { id: 'security', why: 'Current posture, rejection reference, attack replay' },
    { id: 'sponsorship', why: 'Paymaster budget, sponsor account, and limits' },
  ],
  sponsorship: [
    { id: 'policies', why: 'The quotas and bounds that cap this budget' },
    { id: 'accounting', why: 'I1 reconciliation of settled sponsor cost' },
    { id: 'proof', why: 'Evidence for the deployed paymaster' },
  ],
  policies: [
    { id: 'optimizer', why: 'Safer quotas derived from measured usage' },
    { id: 'reservations', why: 'Quota committed by in-flight reservations' },
    { id: 'trust', why: 'Which target applications are trusted, and why' },
  ],
  streams: [
    { id: 'policies', why: 'The policy each stream draws quota from' },
    { id: 'reservations', why: 'Reservations against the same quota' },
    { id: 'analytics', why: 'Utilization over time' },
  ],
  entitlements: [
    { id: 'policies', why: 'Token-gated policy requirements in context' },
    { id: 'sponsorship', why: 'Eligibility applied to the sponsor budget' },
    { id: 'proof', why: 'Verified deployment record behind these reads' },
  ],
  transactions: [
    { id: 'reservations', why: 'How each operation reserved and settled quota' },
    { id: 'security', why: 'Rejection codes and what each one means' },
    { id: 'accounting', why: 'Settled cost reconciled to the wei' },
  ],
  reservations: [
    { id: 'transactions', why: 'The UserOperations behind these reservations' },
    { id: 'accounting', why: 'Realised + unspent reserve = settled cost' },
    { id: 'policies', why: 'Quota bounds reservations are checked against' },
  ],
  security: [
    { id: 'proof', why: 'Open limitations and the verified record' },
    { id: 'trust', why: 'Rule-based trust for target applications' },
    { id: 'ai', why: 'Deterministic risk signals and investigation' },
  ],
  trust: [
    { id: 'security', why: 'Posture and events behind these rules' },
    { id: 'policies', why: 'Where allow/deny drafts would apply' },
    { id: 'proof', why: 'Evidence and disclosed limitations' },
  ],
  analytics: [
    { id: 'intelligence', why: 'Budget, history, and rejections in one place' },
    { id: 'accounting', why: 'Spend reconciled against the I1 identity' },
    { id: 'optimizer', why: 'Turn measured usage into safer quotas' },
  ],
  intelligence: [
    { id: 'ai', why: 'Risk signals and evidence-linked investigation' },
    { id: 'analytics', why: 'Utilization trend behind the totals' },
    { id: 'security', why: 'Events and rejection reference' },
  ],
  ai: [
    { id: 'security', why: 'Posture, events, and attack replay' },
    { id: 'intelligence', why: 'The sponsor data these signals derive from' },
    { id: 'proof', why: 'What is proven, and what is not' },
  ],
  optimizer: [
    { id: 'policies', why: 'Inspect the policy these quotas would change' },
    { id: 'analytics', why: 'The measured usage behind the recommendation' },
    { id: 'sponsorship', why: 'Budget headroom for the proposed bounds' },
  ],
  accounting: [
    { id: 'proof', why: 'Live UserOps and the computed I1 identity' },
    { id: 'transactions', why: 'Per-operation sponsor cost' },
    { id: 'reservations', why: 'Unspent reserve, reservation by reservation' },
  ],
  developer: [
    { id: 'proof', why: 'Verify the deployment the SDK targets' },
    { id: 'policies', why: 'See a live policy before integrating' },
    { id: 'overview', why: 'How it works, and the architecture behind it' },
  ],
  proof: [
    { id: 'developer', why: 'Step 3 of the judge path: how it works in practice — SDK quickstart, playground simulation, demo template' },
    { id: 'overview', why: 'Current state first, then the five-step checklist' },
    { id: 'security', why: 'What this session shows vs the recorded snapshot' },
  ],
  settings: [
    { id: 'overview', why: 'Back to the current state and the checklist' },
    { id: 'proof', why: 'The verified record, in either environment' },
  ],
};

/** End-of-route onward navigation. Rendered by the shell below every
 * screen (except the 404, which carries its own actions). */
export function NextSteps({
  route,
  onNavigate,
  onPrefetch,
}: {
  route: RouteId;
  onNavigate: (r: RouteId) => void;
  /** Warm a lazy route chunk on hover/focus intent (App owns the map). */
  onPrefetch?: (r: RouteId) => void;
}) {
  const next = ROUTE_NEXT[route];
  if (!next || next.length === 0) return null;
  return (
    <nav className="next-steps" aria-label="Where to go next">
      <h2 className="next-steps-title">Where to go next</h2>
      <div className="next-steps-grid">
        {next.map((n) => {
          const item = NAV_ITEMS.find((i) => i.id === n.id);
          return (
            <button
              key={n.id}
              type="button"
              className="next-step"
              onMouseEnter={() => onPrefetch?.(n.id)}
              onFocus={() => onPrefetch?.(n.id)}
              onClick={() => onNavigate(n.id)}
            >
              <span className="next-step-head">
                {item ? <Icon name={item.icon} size={15} /> : null}
                <span>{ROUTE_TITLES[n.id].title}</span>
                <span className="next-step-arrow" aria-hidden="true">→</span>
              </span>
              <span className="next-step-why">{n.why}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Top-nav titles match each screen's own <h1> so nav and page agree. */
export const ROUTE_TITLES: Record<RouteId, { title: string; sub: string }> = {
  overview: { title: 'Overview', sub: 'Sponsor budget, quota streams, current security state' },
  sponsorship: { title: 'Sponsorship', sub: 'Paymaster, sponsor account, limits, and history' },
  policies: { title: 'Policy Engine', sub: 'Inspect policies, quotas, and draft changes before applying' },
  streams: { title: 'Gas Streams', sub: 'Time-based quota streams and their lifecycle' },
  entitlements: { title: 'Entitlements', sub: 'GasPassNFT entitlement validity and eligibility' },
  transactions: { title: 'Transaction Explorer', sub: 'UserOperations, sponsor cost, and rejection reasons' },
  reservations: { title: 'Reservation Monitor', sub: 'Sponsorship reservations: committed quota, settlement, races' },
  security: { title: 'Security Center', sub: 'Rejection reference, events, and attack replay' },
  trust: { title: 'Trust & Reputation', sub: 'Rule-based trust for target applications — no numeric score' },
  analytics: { title: 'Analytics', sub: 'Sponsorship utilization over time' },
  intelligence: { title: 'Sponsor Intelligence', sub: 'Budget, history, rejections, streams, and I1 accounting — read-only' },
  ai: { title: 'Risk Signals', sub: 'Deterministic risk signals, attack investigation, and evidence-linked Copilot — recommend-only, no LLM connected (formerly AI Intelligence)' },
  optimizer: { title: 'Policy Optimizer', sub: 'Safer quotas from measured usage — recommendations only' },
  accounting: { title: 'Accounting Center', sub: 'I1 reconciliation — realised, unspent reserve, settled cost' },
  developer: { title: 'Developer Hub', sub: 'SDK, templates, examples, and error reference — read-only documentation' },
  proof: { title: 'Proof & Verification', sub: 'Every claim, linked to its evidence — the verified live record' },
  settings: { title: 'Settings', sub: 'Data source, network, and appearance' },
  notfound: { title: 'Page not found', sub: 'Unknown route — nothing was loaded in its place' },
};

type MenuKind = 'none' | 'status' | 'overflow';

const NAV_GROUPS_STORAGE_KEY = 'gaspass-nav-collapsed-groups';

export function Layout({
  route,
  onNavigate,
  onPrefetch,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  connection,
  connectionLoading = false,
  source,
  onRefresh,
  refreshing,
  statusDetail,
  lastRefresh = null,
  children,
}: {
  route: RouteId;
  onNavigate: (r: RouteId) => void;
  /** Warm a lazy route chunk on hover/focus intent (App owns the map). */
  onPrefetch?: (r: RouteId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  connection: ConnectionState | null;
  /** True while the RPC check is in flight: pending is not disconnected. */
  connectionLoading?: boolean;
  source: 'live' | 'demo';
  onRefresh: () => void;
  refreshing: boolean;
  /** Four-axis trust detail (StatusStrip popover variant), rendered
   * inside the status pill popover — the axes are preserved verbatim
   * without a permanent env-bar band (spec §5.3). */
  statusDetail?: ReactNode;
  /** Last manual refresh, for the refresh caption. */
  lastRefresh?: Date | null;
  children: ReactNode;
}) {
  const { push } = useToast();
  // Freshness clock for the refresh caption, ticked locally: the
  // children element identity is stable across this tick, so React
  // bails out of the screen subtree instead of re-rendering it every
  // 5 s in live mode (the clock used to live in App's Shell).
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (source !== 'live') return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 5_000);
    return () => window.clearInterval(id);
  }, [source, connection?.checkedAt]);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpReturnFocusRef = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<MenuKind>('none');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(0);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchBtnRef = useRef<HTMLButtonElement>(null);
  // Collapsible nav groups (spec §5.2): persisted once the reader
  // toggles a group; before that, <=1100px starts with only the
  // active group expanded so the rail fits short viewports. The
  // active group is always expanded on navigation — a collapsed
  // group must never hide where the reader currently is.
  const navGroupsStoredRef = useRef(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(NAV_GROUPS_STORAGE_KEY);
      if (raw) {
        navGroupsStoredRef.current = true;
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch { /* storage unavailable — session-only state */ }
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1100px)').matches) {
      const active = routeSection(route);
      return NAV_GROUPS.map((g) => g.section).filter((section) => section !== active);
    }
    return [];
  });
  useEffect(() => {
    const active = routeSection(route);
    if (!active) return;
    setCollapsedGroups((prev) => (prev.includes(active) ? prev.filter((x) => x !== active) : prev));
  }, [route]);
  const toggleGroup = (section: string) => {
    setCollapsedGroups((prev) => {
      const next = prev.includes(section) ? prev.filter((x) => x !== section) : [...prev, section];
      navGroupsStoredRef.current = true;
      try {
        window.localStorage.setItem(NAV_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch { /* storage unavailable — session-only state */ }
      return next;
    });
  };
  // The drawer is only modal at <=760px (CSS); inert must follow the
  // same breakpoint or a resize to desktop with the drawer state open
  // would inert the whole page behind a normally-visible sidebar.
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const drawerModal = mobileOpen && isMobileViewport;
  // Modal drawer = background must not scroll either (inert stops
  // focus/AT, not wheel/touch): lock body scroll while it is modal.
  useEffect(() => {
    if (!drawerModal) return undefined;
    return lockBodyScroll();
  }, [drawerModal]);
  // Closing the drawer (scrim, Escape, close button, nav choice)
  // must not strand focus on <body> or inside the now-hidden drawer:
  // return it to the bottom-bar More button after the inert/visibility change
  // commits — unless route-change focus already landed in main.
  const prevMobileOpenRef = useRef(mobileOpen);
  useEffect(() => {
    const wasOpen = prevMobileOpenRef.current;
    prevMobileOpenRef.current = mobileOpen;
    if (wasOpen && !mobileOpen) {
      const active = document.activeElement;
      if (!active || active === document.body || asideRef.current?.contains(active)) {
        moreButtonRef.current?.focus();
      }
    }
  }, [mobileOpen]);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const menuTriggerRefs = useRef<Partial<Record<Exclude<MenuKind, 'none'>, HTMLButtonElement | null>>>({});
  const meta = ROUTE_TITLES[route];

  // Trust axes stay separate in the shell (Phase 8.5.83): the mode
  // pill says which environment this is, connLabel says whether the
  // RPC is answering, and neither ever implies overall HEALTHY.
  // Shape-coded in royal/blue shades, always beside an explicit
  // word: filled circle = connected, square = RPC error, hollow
  // ring = unknown/not connected, diamond = demo.
  const connDot =
    source === 'demo'
      ? 'dot-demo'
      : connection?.status === 'connected'
        ? 'dot-live'
        : connection?.status === 'error'
          ? 'dot-alert'
          : 'dot-unknown';
  const connLabel =
    source === 'demo'
      ? 'RPC: NOT CONNECTED (demo)'
      : connection?.status === 'connected'
        ? `RPC connected · chain ${connection.chainId}`
        : connection?.status === 'error'
          ? 'RPC error — NOT CONNECTED'
          : connection
            ? 'RPC: NOT CONNECTED'
            : connectionLoading
              ? 'RPC: checking…'
              : 'RPC: NOT CONNECTED';
  const rpcError = source === 'live' && connection?.status === 'error';
  // A live RPC that is erroring OR unreachable is the one real
  // notification this shell can show; demo never badges (no feed,
  // and NOT CONNECTED is the expected demo state, not an alert).
  const rpcAlert =
    source === 'live' &&
    connection !== null &&
    connection.status !== 'connected';

  // Status pill (spec §5.3): one pill naming environment + network.
  // LIVE only when the RPC is actually connected; a pending or failed
  // check is UNKNOWN (dashed, hollow ring), never LIVE and never
  // HEALTHY. DEMO is a deep diamond in a dashed pill. The four axes
  // themselves live in the popover, unmerged.
  const statusKind =
    source === 'demo'
      ? 'demo'
      : connection?.status === 'connected'
        ? 'live'
        : 'unknown';
  const statusWord =
    statusKind === 'demo' ? 'DEMO' : statusKind === 'live' ? 'LIVE' : 'UNKNOWN';
  const statusAriaLabel =
    source === 'demo'
      ? 'DEMO · Pharos Atlantic — status: sample data (configured, not connected). Open for environment, RPC, configured-address check, and historical verified record.'
      : statusKind === 'live'
        ? `LIVE · Pharos Atlantic — status: chain reads. ${connLabel}. Live is a data source, not a health verdict. Open for the four trust axes.`
        : `UNKNOWN · Pharos Atlantic — status: ${connLabel}. No health claim is made while the RPC state is unknown or disconnected. Open for the four trust axes.`;
  // Refresh caption: age of the last completed check (live) — demo
  // has no sync to age, so it says what it is instead of implying one.
  const refreshCaption = refreshing
    ? 'refreshing…'
    : source === 'demo'
      ? 'sample data'
      : connection?.checkedAt && now
        ? `checked ${Math.max(0, Math.round((now.getTime() - connection.checkedAt.getTime()) / 1000))}s ago`
        : lastRefresh
          ? 'refresh requested'
          : connectionLoading
            ? 'checking…'
            : 'not checked yet';

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rank = (n: NavItem): number => {
      const label = n.label.toLowerCase();
      if (!q || label === q) return 0;
      if (label.startsWith(q)) return 1;
      if (label.includes(q)) return 2;
      if ((routeSection(n.id) ?? '').toLowerCase().includes(q)) return 3;
      return 4; // subtitle-only match
    };
    const screens = NAV_ITEMS.filter(
      (n) =>
        !q ||
        n.label.toLowerCase().includes(q) ||
        (routeSection(n.id) ?? '').toLowerCase().includes(q) ||
        ROUTE_TITLES[n.id].sub.toLowerCase().includes(q),
    )
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 7);
    const actions: { label: string; sub: string; run: () => void }[] = [];
    const hex = searchQuery.trim();
    if (/^0x[0-9a-fA-F]{64}$/.test(hex)) {
      actions.push({
        label: `Look up UserOp ${hex.slice(0, 10)}…${hex.slice(-6)}`,
        sub: 'Transaction Explorer · point lookup by hash',
        run: () => {
          // Storage + event: the event covers already being on the
          // Transaction Explorer (no remount to consume storage).
          requestTxLookupPrefill(hex);
          onNavigate('transactions');
          // If the explorer is already mounted (search used from that
          // screen) there is no remount to consume the prefill.
          window.setTimeout(() => window.dispatchEvent(new Event('gaspass-tx-hash-prefill')), 0);
        },
      });
    }
    const add = (label: string, sub: string, keywords: string, run: () => void) => {
      if (paletteActionMatches(searchQuery, label, keywords)) actions.push({ label, sub, run });
    };
    add('Refresh all panels', 'Re-read from the adapter', 'refresh reload re-read', onRefresh);
    // Headline features must be findable by name: the Inspector is a
    // tab (shareable #/inspector alias, routeHash.ts) and Verify-All
    // is a panel on Proof (#/proof?focus=verify-all) — neither is a
    // nav screen, so without these actions "inspector" and
    // "verify-all" matched nothing in the palette.
    add(
      'Sponsor Inspector',
      'Check a sponsor before sending · Inspector tab',
      'inspector sponsor inspect eligibility decline check sender target native',
      () => { window.location.hash = '/inspector'; },
    );
    add(
      'Judge Verify-All',
      'Recompute the proof · Proof & Verification',
      'verify-all verify all judge proof recompute tamper claims',
      () => { window.location.hash = '/proof?focus=verify-all'; },
    );
    add('Open Settings', 'Data source, network', 'settings data source rpc', () =>
      onNavigate('settings'),
    );
    add(
      'Proof report — export, print, share',
      'Proof & Verification · JSON evidence export',
      'proof report export json print share evidence download',
      () => onNavigate('proof'),
    );
    add(
      'Judge checklist — verify in 2 minutes',
      'Overview · first-visit guided path',
      'judge checklist guide tour onboarding verify help start',
      () => {
        onNavigate('overview');
        window.setTimeout(requestJudgeChecklist, 0);
      },
    );
    const guide = (req: JudgeGuideRequest) => () => {
      try {
        sessionStorage.setItem(JUDGE_GUIDE_STORAGE_KEY, JSON.stringify(req));
      } catch { /* event below still covers the already-mounted case */ }
      onNavigate('overview');
      window.setTimeout(
        () => window.dispatchEvent(new CustomEvent(JUDGE_GUIDE_EVENT, { detail: req })),
        60,
      );
    };
    add(
      'GasPass in 60 seconds — judge narrative',
      'Overview · problem → bound → proof',
      'narrative story judge problem bound proof overview guide',
      guide({ target: 'narrative' }),
    );
    add(
      'Architecture diagram — how a sponsored op flows',
      'Overview · selectable components + live status',
      'architecture diagram flow components paymaster entrypoint registry quota defender',
      guide({ target: 'architecture' }),
    );
    add(
      'Evaluator FAQ — search answers',
      'Overview · bundler, streams, limits, verification',
      'faq questions answers bundler streams r23 compromised audit verify help',
      guide({ target: 'faq' }),
    );
    add('Keyboard shortcuts', 'Press ? anywhere (outside a field)', 'keyboard shortcuts keys help', () => {
      // Return focus to a control that still exists after the dialog
      // closes: the search field on desktop, its toggle on mobile
      // (the field hides there; refocusing it reopened the popup).
      helpReturnFocusRef.current = window.matchMedia('(max-width: 760px)').matches
        ? mobileSearchBtnRef.current
        : searchRef.current;
      setHelpOpen(true);
    });
    add('Print this screen', 'Evidence screens print as documents', 'print pdf paper', () =>
      window.print(),
    );
    add(
      'Copy link to this screen',
      'Shareable hash link to the current screen',
      'copy link share url',
      () => {
        void copyText(window.location.href).then((ok) =>
          push(ok ? 'success' : 'error', ok ? 'Link to this screen copied.' : 'Copy failed — copy the address bar URL instead.'),
        );
      },
    );
    return { screens, actions };
  }, [searchQuery, onNavigate, onRefresh, push]);

  const flatResults: { label: string; run: () => void }[] = useMemo(
    () => [
      ...searchResults.screens.map((s) => ({ label: s.label, run: () => onNavigate(s.id) })),
      ...searchResults.actions,
    ],
    [searchResults, onNavigate],
  );

  const closeMenus = () => {
    setMenu('none');
    setSearchOpen(false);
  };

  // Escape closes the shortcuts dialog / any open menu / the mobile
  // nav and returns focus to the control that opened it. Ctrl/⌘+K and
  // '/' focus the command palette; '?' opens shortcut help; p/o/s jump
  // to Proof/Overview/Security. Single-key shortcuts never fire while
  // typing (shortcuts.ts matchShortcut is the tested guard).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && mobileOpen && asideRef.current && !asideRef.current.contains(document.activeElement)) {
        // Stray focus (scrim click, browser-chrome round-trip) sits on
        // <body> or behind the scrim, where the drawer's own Tab trap
        // never fires — pull focus back into the open drawer instead
        // of letting Tab walk the inert page behind it (same fix the
        // modal dialogs got in Round 13).
        const focusables = [...asideRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el.offsetParent !== null);
        if (focusables.length > 0) {
          e.preventDefault();
          (e.shiftKey ? focusables[focusables.length - 1] : focusables[0]).focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (helpOpen) {
          setHelpOpen(false);
          helpReturnFocusRef.current?.focus();
        } else if (menu !== 'none') {
          const trigger = menuTriggerRefs.current[menu];
          setMenu('none');
          trigger?.focus();
        } else if (searchOpen) {
          // Focus may sit outside the input (e.g. after clicking the
          // results panel), where the input's own Escape handler
          // never fires — close the popup globally and return focus
          // instead of leaving it stranded. On mobile the field is
          // about to hide, so focus goes to its toggle button:
          // focusing the hiding field fired its onFocus, which
          // reopened the popup (and its full-screen click overlay)
          // while focus itself dropped to <body> (bughunt-s3).
          setSearchOpen(false);
          setMobileSearchOpen(false);
          if (mobileSearchOpen) mobileSearchBtnRef.current?.focus();
          else searchRef.current?.focus();
        } else if (mobileOpen) {
          onCloseMobile();
          moreButtonRef.current?.focus();
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      const typing = Boolean(
        t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable),
      );
      const action = matchShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isTyping: typing,
      });
      if (!action || helpOpen) return;
      if (action === 'palette' || action === 'search') {
        e.preventDefault();
        setMobileSearchOpen(true);
        setSearchOpen(true);
        window.setTimeout(() => {
          searchRef.current?.focus();
          searchRef.current?.select();
        }, 0);
      } else if (action === 'help') {
        e.preventDefault();
        helpReturnFocusRef.current = document.activeElement as HTMLElement | null;
        // One overlay at a time: a menu/search popover left open
        // under the modal would resurface (stale) when it closes.
        setMenu('none');
        setSearchOpen(false);
        setMobileSearchOpen(false);
        setHelpOpen(true);
      } else {
        e.preventDefault();
        onNavigate(action);
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, mobileOpen, onCloseMobile, helpOpen, onNavigate, searchOpen, mobileSearchOpen]);

  // Mobile drawer: move focus inside on open (Escape already returns
  // it to the bottom-bar More button); Tab is trapped while open.
  useEffect(() => {
    if (mobileOpen) sidebarCloseRef.current?.focus();
  }, [mobileOpen]);

  const runSearchIndex = (i: number) => {
    const hit = flatResults[i];
    if (!hit) return;
    const wasMobileSearch = mobileSearchOpen;
    hit.run();
    setSearchQuery('');
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setSearchActive(0);
    // Non-navigating actions (refresh, copy link, print) and
    // same-route actions (Inspector tab) leave focus stranded: on
    // mobile the field hides with the popup, and a mouse click on a
    // result row drops focus to <body>. Restore it after the route
    // change effect has had its chance to focus <main> — if focus
    // already landed somewhere real (main, the Verify-All panel,
    // the shortcuts dialog), leave it there.
    window.setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body || (wasMobileSearch && active === searchRef.current)) {
        (wasMobileSearch ? mobileSearchBtnRef : searchRef).current?.focus();
      }
    }, 0);
  };

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        inert={drawerModal}
        href="#main-content"
        onClick={(e) => {
          // Hash routing owns location.hash — following this link would
          // navigate to the Overview. Move focus instead.
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to main content
      </a>
      {mobileOpen ? <div className="sidebar-scrim" onClick={onCloseMobile} aria-hidden="true" /> : null}
      {(menu !== 'none' || searchOpen) && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 65 }}
          onClick={closeMenus}
          aria-hidden="true"
        />
      )}
      {/* Plain div, not <aside>: the labelled <nav> inside is the
          landmark; an outer complementary landmark for the same
          region only adds landmark-navigation noise. */}
      <div
        id="primary-nav"
        ref={asideRef}
        className={`sidebar${collapsed ? ' collapsed' : ''}${mobileOpen ? ' open' : ''}`}
        onKeyDown={(e) => {
          if (!mobileOpen || e.key !== 'Tab' || !asideRef.current) return;
          const focusables = [...asideRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')]
            .filter((el) => el.offsetParent !== null);
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }}
      >
        <div className="brand">
          <img className="brand-mark" src={gaspassLogo} alt="" aria-hidden="true" width={38} height={38} />
          <span className="brand-text">
            <span className="brand-name">GasPass</span>
            <br />
            <span className="brand-tag">Pharos Atlantic · Read-only</span>
          </span>
          <button
            type="button"
            ref={sidebarCloseRef}
            className="btn icon ghost sidebar-close"
            aria-label="Close navigation"
            onClick={() => { onCloseMobile(); moreButtonRef.current?.focus(); }}
          >
            <Icon name="x" />
          </button>
        </div>
        <nav className="nav" aria-label="Sections">
          {NAV_GROUPS.map((group) => {
            const groupCollapsed = collapsedGroups.includes(group.section);
            const groupId = `nav-group-${group.section.toLowerCase().replace(/[^a-z]+/g, '-')}`;
            return (
              <div
                key={group.section}
                className={`nav-group${groupCollapsed ? ' group-collapsed' : ''}`}
              >
                <button
                  type="button"
                  className="nav-section"
                  aria-expanded={!groupCollapsed}
                  aria-controls={groupId}
                  aria-label={`${group.section} — ${SECTION_GUIDE[group.section]}`}
                  onClick={() => toggleGroup(group.section)}
                >
                  <span>{group.section}</span>
                  <span className="nav-section-chevron" aria-hidden="true">
                    <Icon name="chevron-down" size={12} />
                  </span>
                </button>
                <div id={groupId}>
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-item${route === item.id ? ' active' : ''}`}
                      aria-current={route === item.id ? 'page' : undefined}
                      aria-label={item.step ? undefined : item.label}
                      onMouseEnter={() => onPrefetch?.(item.id)}
                      onFocus={() => onPrefetch?.(item.id)}
                      onClick={() => {
                        onNavigate(item.id);
                        onCloseMobile();
                      }}
                    >
                      <span className="nav-icon"><Icon name={item.icon} /></span>
                      <span className="nav-label">{item.label}</span>
                      {item.step ? (
                        <>
                          {' '}
                          <span className="nav-step">{item.step}</span>
                          <span className="sr-only">{` — judge path step ${item.step} of 3`}</span>
                        </>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        {/* Judge path, pinned above the sidebar foot in royal blue
            (proof colour, spec §5.2): reachable from every route,
            visually distinct from nav chrome. The 2-minute checklist
            lives on Overview. Collapse lives in the topbar now. */}
        <div className="sidebar-judge">
          <button
            type="button"
            className="nav-item nav-judge"
            aria-label="Judge checklist · 2 min — verify in about 2 minutes"
            onClick={() => {
              onNavigate('overview');
              onCloseMobile();
              window.setTimeout(requestJudgeChecklist, 0);
            }}
          >
            <span className="nav-icon"><Icon name="check" /></span>
            <span className="nav-label">Judge checklist · 2 min</span>
          </button>
        </div>
      </div>

      {/* inert while the mobile drawer is open: Tab was already
          trapped, but assistive tech could still browse the page
          behind the scrim — the drawer behaves modally, so the
          background must be inert modally too. */}
      <div className={`main-wrap${collapsed ? ' collapsed' : ''}`} inert={drawerModal}>
        <header className="topnav">
          {/* Sidebar collapse lives in the topbar (spec §5.2); on
              mobile the bottom-bar More button opens the nav sheet. */}
          <button
            type="button"
            className="btn icon ghost sidebar-toggle"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            aria-controls="primary-nav"
            onClick={onToggleCollapse}
          >
            <Icon name="panel-left" />
          </button>
          {/* Breadcrumb inside the topbar (spec §5.1/§5.3) — no
              separate breadcrumb row under the chrome. */}
          <nav className="topnav-crumbs" aria-label="Breadcrumb">
            {route !== 'overview' ? (
              <>
                <button type="button" className="crumb-link" onClick={() => onNavigate('overview')}>
                  Overview
                </button>
                <span className="crumb-sep crumb-sep-link" aria-hidden="true">/</span>
              </>
            ) : null}
            {routeSection(route) ? (
              <>
                <span className="crumb-section">{routeSection(route)}</span>
                <span className="crumb-sep crumb-sep-section" aria-hidden="true">/</span>
              </>
            ) : null}
            <span className="crumb-current" aria-current="page">{meta.title}</span>
          </nav>

          {/* Global search */}
          <button
            type="button"
            ref={mobileSearchBtnRef}
            className="btn icon ghost mobile-search-btn"
            aria-label={mobileSearchOpen ? 'Close global search' : 'Open global search'}
            aria-expanded={mobileSearchOpen}
            onClick={() => {
              // Toggling closed must close the popup too — reopening
              // it and focusing the now-hidden field stranded keyboard
              // focus off-screen with aria-expanded still true.
              if (mobileSearchOpen) {
                setMobileSearchOpen(false);
                setSearchOpen(false);
              } else {
                setMobileSearchOpen(true);
                setSearchOpen(true);
                setMenu('none');
                window.setTimeout(() => searchRef.current?.focus(), 0);
              }
            }}
          >
            <Icon name="search" />
          </button>
          <div
            className={`global-search${mobileSearchOpen ? ' mobile-open' : ''}`}
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Tabbing away must not leave the popup (and its
              // full-screen click overlay) open over the page with
              // aria-expanded still true. relatedTarget null (click
              // on non-focusable popup text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setSearchOpen(false);
                setMobileSearchOpen(false);
              }
            }}
          >
            <span className="search-icon"><Icon name="search" size={15} /></span>
            <input
              ref={searchRef}
              type="search"
              value={searchQuery}
              placeholder="Search screens/actions, or paste a UserOp hash…"
              role="combobox"
              aria-label="Global search screens, actions, and transaction hashes"
              aria-expanded={searchOpen}
              aria-controls={searchOpen && flatResults.length ? 'global-search-results' : undefined}
              aria-activedescendant={searchOpen && flatResults.length > 0 ? `global-search-option-${Math.min(searchActive, flatResults.length - 1)}` : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onFocus={() => { setSearchOpen(true); setMenu('none'); }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
                setSearchActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSearchOpen(true);
                  // Empty list: stay at 0, never -1 (a negative active
                  // index names no option for aria-activedescendant).
                  setSearchActive((a) => (flatResults.length === 0 ? 0 : Math.min(flatResults.length - 1, a + 1)));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSearchActive((a) => Math.max(0, Math.min(a, flatResults.length - 1) - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  // Closed popup (after Escape): Enter must not run a
                  // stale highlighted result the user dismissed.
                  if (searchOpen) runSearchIndex(Math.min(searchActive, flatResults.length - 1));
                } else if (e.key === 'Escape') {
                  // Close the popup, never drop keyboard focus to
                  // <body>. Desktop: focus stays in the field.
                  // Mobile: the field hides with the popup, so hand
                  // focus to its toggle button — and stop the event
                  // reaching the global Escape handler, whose refocus
                  // of the hiding field reopened the popup via
                  // onFocus and stranded focus on <body> (bughunt-s3).
                  // preventDefault too: Escape in a type=search field
                  // natively clears it and fires change, whose handler
                  // reopened the popup (aria-expanded stayed true).
                  e.preventDefault();
                  e.stopPropagation();
                  setSearchOpen(false);
                  if (mobileSearchOpen) {
                    setMobileSearchOpen(false);
                    mobileSearchBtnRef.current?.focus();
                  }
                }
              }}
            />
            <kbd className="search-kbd" aria-hidden="true">⌘K</kbd>
            {searchOpen && flatResults.length === 0 ? (
              <div className="search-results">
                <div className="search-empty" role="status">
                  No matches for “{searchQuery.trim()}”. Try a screen name, or paste a
                  66-character transaction hash.
                </div>
              </div>
            ) : null}
            {searchOpen && flatResults.length > 0 ? (
              <div className="search-results" id="global-search-results" role="listbox" tabIndex={-1} aria-label="Search results">
                {searchResults.screens.length > 0 ? <div className="result-group" role="presentation">Screens</div> : null}
                {searchResults.screens.map((s, i) => (
                  <div
                    key={s.id}
                    id={`global-search-option-${i}`}
                    role="option"
                    aria-selected={searchActive === i}
                    className={searchActive === i ? 'active' : ''}
                    onClick={() => runSearchIndex(i)}
                  >
                    <Icon name={s.icon} size={15} /> {s.label}
                    <span className="result-sub">{routeSection(s.id) ?? ''}</span>
                  </div>
                ))}
                {searchResults.actions.length > 0 ? <div className="result-group" role="presentation">Actions</div> : null}
                {searchResults.actions.map((a, j) => {
                  const idx = searchResults.screens.length + j;
                  return (
                    <div
                      key={a.label}
                      id={`global-search-option-${idx}`}
                      role="option"
                      aria-selected={searchActive === idx}
                      className={searchActive === idx ? 'active' : ''}
                      onClick={() => runSearchIndex(idx)}
                    >
                      <Icon name="zap" size={15} /> {a.label}
                      <span className="result-sub">{a.sub}</span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Status pill + four-axis popover (spec §5.3). The pill
              names environment + network only; the popover carries
              environment / RPC / configured-address check /
              historical verified record as four separate axes. */}
          <div
            className="topnav-cluster"
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Focus leaving the cluster closes the popover instead
              // of leaving it open over the page; relatedTarget null
              // (click on non-focusable popover text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setMenu((prev) => (prev === 'status' ? 'none' : prev));
              }
            }}
          >
            <button
              type="button"
              ref={(el) => { menuTriggerRefs.current.status = el; }}
              className={`status-pill ${statusKind}${rpcAlert ? ' has-alert' : ''}`}
              aria-label={statusAriaLabel}
              aria-expanded={menu === 'status'}
              aria-controls={menu === 'status' ? 'status-popover' : undefined}
              onClick={() => { setMenu(menu === 'status' ? 'none' : 'status'); setSearchOpen(false); setMobileSearchOpen(false); }}
            >
              <span className={`dot ${connDot}`} aria-hidden="true" />
              <span className="status-pill-text">
                {statusWord}
                <span className="status-net"> · Pharos Atlantic</span>
              </span>
              {rpcAlert ? <span className="ping ping-dot" aria-hidden="true" /> : null}
              <Icon name="chevron-down" size={13} />
            </button>
            {menu === 'status' ? (
              <div className="menu-pop status-pop" id="status-popover" role="group" aria-label="Environment and trust axes">
                <div className="menu-title">Environment &amp; trust axes</div>
                {rpcAlert ? (
                  <div className="menu-row">
                    <Icon name="alert" size={15} />
                    <span>
                      <strong>{rpcError ? 'RPC connection error' : 'RPC not connected'}</strong>
                      <br />
                      <span className="secondary" style={{ fontSize: 12 }}>
                        {connection?.lastError ?? 'The RPC endpoint did not answer.'}{' '}
                        Current state is NOT CONNECTED / UNKNOWN — no health
                        claim is made while the RPC is down.
                      </span>
                    </span>
                  </div>
                ) : null}
                {statusDetail ?? (
                  <div className="menu-note">
                    {source === 'demo'
                      ? 'Demo environment — fixed sample data, no chain reads, RPC NOT CONNECTED. The historical verified deployment record is separate evidence (Proof & Verification), not a reading of these values.'
                      : `Live environment — read-only reads of the configured Atlantic contracts. ${connLabel}. Live does not mean verified or healthy.`}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <span className="refresh-cluster">
            <button
              type="button"
              className="btn icon ghost"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh all panels"
              aria-busy={refreshing}
              >
              <span className={refreshing ? 'spin' : undefined} style={{ display: 'inline-flex' }}>
                <Icon name="refresh" size={15} />
              </span>
            </button>
            <span className="refresh-caption" aria-hidden="true">{refreshCaption}</span>
          </span>
          {/* Overflow: network detail, read-only/no-wallet notice,
              no-feed notice, shortcuts, settings (spec §5.3) — the
              honest content of the removed permanent chrome. */}
          <div
            className="topnav-cluster"
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Focus leaving the cluster closes the popover instead
              // of leaving it open over the page; relatedTarget null
              // (click on non-focusable popover text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setMenu((prev) => (prev === 'overflow' ? 'none' : prev));
              }
            }}
          >
            <button
              type="button"
              ref={(el) => { menuTriggerRefs.current.overflow = el; }}
              className="btn icon ghost"
              aria-label="More shell options"
              aria-expanded={menu === 'overflow'}
              aria-controls={menu === 'overflow' ? 'overflow-popover' : undefined}
              onClick={() => { setMenu(menu === 'overflow' ? 'none' : 'overflow'); setSearchOpen(false); setMobileSearchOpen(false); }}
            >
              <Icon name="more" />
            </button>
            {menu === 'overflow' ? (
              <div className="menu-pop overflow-pop" id="overflow-popover" role="group" aria-label="Shell options">
                <div className="menu-title">Network</div>
                <div className="menu-row">
                  <span className={`dot ${connDot}`} aria-hidden="true" />
                  <span>
                    <strong>Pharos Atlantic</strong>
                    <br />
                    <span className="secondary" style={{ fontSize: 12 }}>
                      Chain {PHAROS_ATLANTIC_CHAIN_ID} · testnet · {connLabel}
                    </span>
                  </span>
                  <span className="spacer" />
                  <Icon name="check" size={15} />
                </div>
                <div className="menu-note">
                  {source === 'demo'
                    ? 'Demo environment: this network is configured, not connected — no chain reads happen and the values on screen are sample data. '
                    : 'Live environment: read-only chain reads only. Naming this network does not mean the RPC is connected or the configured addresses are verified — those are separate axes in the status popover. '}
                  This is the only network the dashboard reads. No other network is
                  configured — the RPC endpoint can be overridden in{' '}
                  <button
                    type="button"
                    className="btn sm ghost"
                    style={{ padding: 0, fontSize: 12.5 }}
                    onClick={() => {
                      closeMenus();
                      onNavigate('settings');
                    }}
                  >
                    Settings
                  </button>
                  .
                </div>
                <div className="menu-title">Account</div>
                <div className="menu-row">
                  <Icon name="wallet" size={16} />
                  <span>
                    <strong>No wallet · read-only</strong>
                    <br />
                    <span className="secondary" style={{ fontSize: 12 }}>
                      This dashboard performs reads only — it never signs, sends,
                      or spends. There is no account to show.
                    </span>
                  </span>
                </div>
                <div className="menu-note">
                  <button type="button" className="btn" disabled aria-describedby="wallet-disabled-note">
                    Connect wallet
                  </button>{' '}
                  <span className="muted" id="wallet-disabled-note" style={{ fontSize: 12 }}>
                    Disabled — connecting a wallet would imply write access this build does not have.
                  </span>
                </div>
                <div className="menu-title">Notifications</div>
                <div className="menu-note">
                  No notification feed or background monitoring is wired
                  into this dashboard: the detector feed scans live only
                  while the Sponsor Intelligence / Risk Signals screens are open, and
                  nothing here is watched in the background — the only
                  badge the shell ever shows is a real RPC
                  error/disconnection in live mode, on the status pill.
                  {source === 'demo'
                    ? ' In demo the RPC is NOT CONNECTED by design, which is expected and not an alert.'
                    : ''}{' '}
                  Security events that do exist are listed on the{' '}
                  <button
                    type="button"
                    className="btn sm ghost"
                    style={{ padding: 0, fontSize: 12.5 }}
                    onClick={() => {
                      closeMenus();
                      onNavigate('security');
                    }}
                  >
                    Security Center
                  </button>{' '}
                  and the Overview.
                </div>
                <button
                  type="button"
                  className="menu-row"
                  onClick={(e) => {
                    helpReturnFocusRef.current = e.currentTarget;
                    closeMenus();
                    setHelpOpen(true);
                  }}
                  aria-haspopup="dialog"
                >
                  <Icon name="info" size={15} /> Keyboard shortcuts (?)
                </button>
                <button
                  type="button"
                  className="menu-row"
                  onClick={() => {
                    closeMenus();
                    onNavigate('settings');
                  }}
                >
                  <Icon name="gear" size={15} /> Settings — data source, RPC
                </button>
              </div>
            ) : null}
          </div>
        </header>
        <main id="main-content" className="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      {/* Mobile bottom bar (spec §5.4, <=760px): Overview ·
          Policies · Transactions · Proof · More (full nav sheet).
          Hidden on wider viewports; the sidebar is the nav there.
          Outside the inert main-wrap on purpose: while the More
          drawer is open the bar stays visible above the scrim, so
          More must stay operable to close the drawer it opened. */}
      <nav className="bottom-nav" aria-label="Primary">
        {BOTTOM_NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-item${route === item.id ? ' active' : ''}`}
            aria-current={route === item.id ? 'page' : undefined}
            onMouseEnter={() => onPrefetch?.(item.id)}
            onFocus={() => onPrefetch?.(item.id)}
            onClick={() => { onNavigate(item.id); onCloseMobile(); }}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
          </button>
        ))}
        <button
          type="button"
          ref={moreButtonRef}
          className={`bottom-nav-item${BOTTOM_NAV.some((i) => i.id === route) ? '' : ' active'}`}
          aria-label={mobileOpen ? 'Close navigation' : 'More — open full navigation'}
          aria-expanded={mobileOpen}
          aria-controls="primary-nav"
          onClick={mobileOpen ? onCloseMobile : onOpenMobile}
        >
          <Icon name="more" size={19} />
          <span>More</span>
        </button>
      </nav>
      {helpOpen ? (
        <Suspense fallback={null}>
          <ShortcutsDialog
            open={helpOpen}
            onClose={() => {
              setHelpOpen(false);
              helpReturnFocusRef.current?.focus();
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
