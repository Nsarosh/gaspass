/** App shell (Phase 8.5.79, brief §2): responsive sidebar, top
 * navigation, network selector, wallet status, account menu,
 * notifications, global search, breadcrumbs, theme selector.
 *
 * Honesty rules for this shell:
 * - Navigation exposes ONLY screens that exist. The brief's
 *   "Accounting" item is S2's Accounting Center screen, wired in by
 *   S1 per S2's route proposal (RouteId 'accounting', Insights
 *   section). "Monitoring" maps to the existing Analytics + Sponsor
 *   Intelligence screens (grouped under Insights); Developer Hub and
 *   Proof & Verification are S3 screens, now routed and listed under
 *   Build / Evidence.
 * - There is NO wallet in this read-only build: the wallet pill says
 *   so, "Connect wallet" is disabled with the reason, and the account
 *   menu never shows an address that does not exist.
 * - The network selector lists exactly one network — Pharos Atlantic
 *   (chain 688689). No other network is offered or implied.
 * - Notifications have NO feed and there is no background monitoring:
 *   the detector feed scans live only while the Sponsor/AI
 *   Intelligence screens are open (shared, bounded, read-only), and
 *   detector-inferred D2 episodes remain unavailable. The bell opens
 *   a panel that says so and
 *   links to the Security Center, which is where the events that DO
 *   exist are listed. The only badge the bell ever shows is a real
 *   live RPC error/disconnection (demo NOT CONNECTED never badges).
 * - Environment (demo/live), RPC connection, configured-address
 *   verification, and the historical verified record are separate
 *   axes (trust.ts); no shell element merges them or implies overall
 *   HEALTHY while anything is unknown or disconnected.
 * - Global search searches real destinations (screens + actions). A
 *   66-character hex query offers a Transaction Explorer point lookup
 *   for that hash — it navigates there and prefills the lookup field;
 *   it never claims the hash exists until the lookup runs. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ConnectionState } from '../adapter';
import { PHAROS_ATLANTIC_CHAIN_ID } from '../config';
import { useTheme } from '../theme';
import { Icon, useToast, type IconName } from './ui';
import { matchShortcut, paletteActionMatches } from '../shortcuts';
import { GUIDE_SHOW_EVENT, JUDGE_GUIDE_EVENT, JUDGE_GUIDE_STORAGE_KEY, type JudgeGuideRequest } from '../onboarding';
import { ShortcutsDialog } from './ShortcutsDialog';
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
}

/* IA (UIUX S2 routes audit): grouped by the question the reader is
 * asking, in judge-path order — what is happening (Monitor), is it
 * safe (Security), what does it mean (Insights), how do I build on /
 * verify it (Build & Evidence), then System. Entitlements is a
 * monitored eligibility surface, not a system setting, so it sits
 * with the other Monitor screens instead of below Proof. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: 'grid', section: 'Monitor' },
  { id: 'sponsorship', label: 'Sponsorship', icon: 'shield' },
  { id: 'policies', label: 'Policy Engine', icon: 'doc' },
  { id: 'streams', label: 'Gas Streams', icon: 'activity' },
  { id: 'reservations', label: 'Reservations', icon: 'clock' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
  { id: 'entitlements', label: 'Entitlements', icon: 'key' },
  { id: 'security', label: 'Security Center', icon: 'lock', section: 'Security' },
  { id: 'trust', label: 'Trust & Reputation', icon: 'eye' },
  { id: 'analytics', label: 'Analytics', icon: 'chart', section: 'Insights' },
  { id: 'intelligence', label: 'Sponsor Intelligence', icon: 'eye' },
  { id: 'ai', label: 'AI Intelligence', icon: 'gauge' },
  { id: 'optimizer', label: 'Policy Optimizer', icon: 'zap' },
  { id: 'accounting', label: 'Accounting', icon: 'doc' },
  { id: 'developer', label: 'Developer Hub', icon: 'layers', section: 'Build & Evidence' },
  { id: 'proof', label: 'Proof & Verification', icon: 'check' },
  { id: 'settings', label: 'Settings', icon: 'gear', section: 'System' },
];
/** Plain-language guide to the five nav sections (top1 S2): each
 * section answers one reader question, stated under its heading in
 * the sidebar so a first-time visitor can predict where a screen
 * lives without opening it. Descriptions describe scope only —
 * never a health or verification claim. */
export const SECTION_GUIDE: Record<string, string> = {
  Monitor: 'What is happening now',
  Security: 'Is it safe — what was rejected',
  Insights: 'What the data means',
  'Build & Evidence': 'Build on it · verify the record',
  System: 'Data source & appearance',
};

/** Section a route belongs to. NAV_ITEMS only marks the first item
 * of each section, so derive it by scanning — the topnav eyebrow and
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
 * path (Overview -> Proof -> Security -> Developer) is reachable
 * from anywhere in one click. `why` states what the destination
 * shows — never a health or verification claim about this screen. */
export const ROUTE_NEXT: Partial<Record<RouteId, { id: RouteId; why: string }[]>> = {
  overview: [
    { id: 'proof', why: 'Verify every claim against its evidence record' },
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
    { id: 'overview', why: 'Current state first, then the five-step checklist' },
    { id: 'security', why: 'What this session shows vs the recorded snapshot' },
    { id: 'developer', why: 'SDK, templates, and error reference' },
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
}: {
  route: RouteId;
  onNavigate: (r: RouteId) => void;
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
  ai: { title: 'AI Intelligence', sub: 'Deterministic risk signals, attack investigation, and evidence-linked Copilot — recommend-only, no LLM connected' },
  optimizer: { title: 'Policy Optimizer', sub: 'Safer quotas from measured usage — recommendations only' },
  accounting: { title: 'Accounting Center', sub: 'I1 reconciliation — realised, unspent reserve, settled cost' },
  developer: { title: 'Developer Hub', sub: 'SDK, templates, examples, and error reference — read-only documentation' },
  proof: { title: 'Proof & Verification', sub: 'Every claim, linked to its evidence — the verified live record' },
  settings: { title: 'Settings', sub: 'Data source, network, and appearance' },
  notfound: { title: 'Page not found', sub: 'Unknown route — nothing was loaded in its place' },
};

type MenuKind = 'none' | 'network' | 'account' | 'bell';

export function Layout({
  route,
  onNavigate,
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
  /** True while the RPC check is in flight: pending is not disconnected. */
  connectionLoading?: boolean;
  source: 'live' | 'demo';
  onRefresh: () => void;
  refreshing: boolean;
  children: ReactNode;
}) {
  const { theme, toggleTheme, setTheme } = useTheme();
  const { push } = useToast();
  const [helpOpen, setHelpOpen] = useState(false);
  const helpReturnFocusRef = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<MenuKind>('none');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(0);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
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
  // Closing the drawer (scrim, Escape, close button, nav choice)
  // must not strand focus on <body> or inside the now-hidden drawer:
  // return it to the hamburger after the inert/visibility change
  // commits — unless route-change focus already landed in main.
  const prevMobileOpenRef = useRef(mobileOpen);
  useEffect(() => {
    const wasOpen = prevMobileOpenRef.current;
    prevMobileOpenRef.current = mobileOpen;
    if (wasOpen && !mobileOpen) {
      const active = document.activeElement;
      if (!active || active === document.body || asideRef.current?.contains(active)) {
        hamburgerRef.current?.focus();
      }
    }
  }, [mobileOpen]);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const sidebarCloseRef = useRef<HTMLButtonElement>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const menuTriggerRefs = useRef<Partial<Record<Exclude<MenuKind, 'none'>, HTMLButtonElement | null>>>({});
  const meta = ROUTE_TITLES[route];

  // Trust axes stay separate in the shell (Phase 8.5.83): the mode
  // pill says which environment this is, connLabel says whether the
  // RPC is answering, and neither ever implies overall HEALTHY.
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
          try {
            sessionStorage.setItem('gaspass-tx-hash-prefill', hex);
          } catch {
            /* storage unavailable — the explorer still works by hand */
          }
          onNavigate('transactions');
        },
      });
    }
    const add = (label: string, sub: string, keywords: string, run: () => void) => {
      if (paletteActionMatches(searchQuery, label, keywords)) actions.push({ label, sub, run });
    };
    add('Refresh all panels', 'Re-read from the adapter', 'refresh reload re-read', onRefresh);
    add(
      theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
      'Appearance · saved in this browser',
      'theme light dark appearance',
      toggleTheme,
    );
    add('Open Settings', 'Data source, network, appearance', 'settings data source rpc', () =>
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
        window.setTimeout(() => window.dispatchEvent(new Event(GUIDE_SHOW_EVENT)), 0);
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
    add('Keyboard shortcuts', 'Press ? anywhere (outside a field)', 'keyboard shortcuts keys help', () =>
      setHelpOpen(true),
    );
    add('Print this screen', 'Evidence screens print as documents', 'print pdf paper', () =>
      window.print(),
    );
    add(
      'Copy link to this screen',
      'Shareable hash link to the current screen',
      'copy link share url',
      () => {
        void navigator.clipboard
          .writeText(window.location.href)
          .then(() => push('success', 'Link to this screen copied.'))
          .catch(() => push('error', 'Copy failed — copy the address bar URL instead.'));
      },
    );
    return { screens, actions };
  }, [searchQuery, onNavigate, onRefresh, toggleTheme, theme, push]);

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
          // to the search field instead of leaving it stranded.
          setSearchOpen(false);
          setMobileSearchOpen(false);
          searchRef.current?.focus();
        } else if (mobileOpen) {
          onCloseMobile();
          hamburgerRef.current?.focus();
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
  }, [menu, mobileOpen, onCloseMobile, helpOpen, onNavigate, searchOpen]);

  // Mobile drawer: move focus inside on open (Escape already returns
  // it to the hamburger); Tab is trapped in the drawer while open.
  useEffect(() => {
    if (mobileOpen) sidebarCloseRef.current?.focus();
  }, [mobileOpen]);

  const runSearchIndex = (i: number) => {
    const hit = flatResults[i];
    if (!hit) return;
    hit.run();
    setSearchQuery('');
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setSearchActive(0);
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
            <span className="brand-tag">Pharos Atlantic<br />Read-only</span>
          </span>
          <button
            type="button"
            ref={sidebarCloseRef}
            className="btn icon ghost sidebar-close"
            aria-label="Close navigation"
            onClick={() => { onCloseMobile(); hamburgerRef.current?.focus(); }}
          >
            <Icon name="x" />
          </button>
        </div>
        <nav className="nav" aria-label="Sections">
          {NAV_ITEMS.map((item) => (
            <div key={item.id}>
              {item.section ? (
                <div className="nav-section">
                  <span>{item.section}</span>
                  {SECTION_GUIDE[item.section] ? (
                    <span className="nav-section-desc">{SECTION_GUIDE[item.section]}</span>
                  ) : null}
                </div>
              ) : null}
              <button
                type="button"
                className={`nav-item${route === item.id ? ' active' : ''}`}
                aria-current={route === item.id ? 'page' : undefined}
                aria-label={collapsed ? item.label : undefined}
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
          {/* Judge path entry point, reachable from every route
              (UIUX S2): the 2-minute checklist lives on Overview;
              without this, a judge landing deep in the IA has no
              visible way back to the guided verification path. */}
          <button
            type="button"
            className="nav-item nav-judge"
            aria-label="Judge checklist · 2 min"
            title={collapsed ? 'Judge checklist · 2 min — verify in about 2 minutes' : undefined}
            onClick={() => {
              onNavigate('overview');
              onCloseMobile();
              window.setTimeout(() => window.dispatchEvent(new Event(GUIDE_SHOW_EVENT)), 0);
            }}
          >
            <span className="nav-icon"><Icon name="check" /></span>
            <span className="nav-label">Judge checklist · 2 min</span>
          </button>
          <button type="button" className="nav-item" onClick={onToggleCollapse} aria-label={collapsed ? 'Expand sidebar' : undefined} aria-expanded={!collapsed} aria-controls="primary-nav" title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <span className="nav-icon"><Icon name="chevron" /></span>
            <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
          </button>
        </div>
      </div>

      {/* inert while the mobile drawer is open: Tab was already
          trapped, but assistive tech could still browse the page
          behind the scrim — the drawer behaves modally, so the
          background must be inert modally too. */}
      <div className={`main-wrap${collapsed ? ' collapsed' : ''}`} inert={drawerModal}>
        <header className="topnav">
          <button
            type="button"
            ref={hamburgerRef}
            className="btn icon ghost hamburger"
            aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileOpen}
            aria-controls="primary-nav"
            onClick={mobileOpen ? onCloseMobile : onOpenMobile}
          >
            <Icon name="menu" />
          </button>
          <div className="topnav-titles">
            <div className="topnav-eyebrow" aria-hidden="true">
              {'GasPass'}
              {routeSection(route) ? ` — ${routeSection(route)}` : ''}
            </div>
            <div className="topnav-title">{meta.title}</div>
            <div className="topnav-sub">{meta.sub}</div>
          </div>
          <div className="topnav-spacer" />

          {/* Global search */}
          <button
            type="button"
            className="btn icon ghost mobile-search-btn"
            aria-label="Open global search"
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
              placeholder="Search…  Ctrl/⌘+K"
              role="combobox"
              aria-label="Global search screens, actions, FAQ, and transaction hashes"
              aria-expanded={searchOpen}
              aria-controls="global-search-results"
              aria-activedescendant={searchOpen && flatResults.length > 0 ? `global-search-option-${Math.min(searchActive, flatResults.length - 1)}` : undefined}
              aria-autocomplete="list"
              autoComplete="off"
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
                  // Close the popup, keep focus in the field (never
                  // drop keyboard focus to <body>).
                  setSearchOpen(false);
                  setMobileSearchOpen(false);
                }
              }}
            />
            {searchOpen && flatResults.length === 0 ? (
              <div className="search-results" id="global-search-results">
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

          {/* Network selector — exactly one network exists */}
          <div
            className="topnav-cluster"
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Focus leaving the cluster (Tab past the last menu
              // control) closes the popover instead of leaving it
              // open over the page; relatedTarget null (click on
              // non-focusable menu text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setMenu((prev) => (prev === 'network' ? 'none' : prev));
              }
            }}
          >
            <button
              type="button"
              ref={(el) => { menuTriggerRefs.current.network = el; }}
              className="net-pill"
              aria-expanded={menu === 'network'}
              aria-controls="network-popover"
              onClick={() => { setMenu(menu === 'network' ? 'none' : 'network'); setSearchOpen(false); setMobileSearchOpen(false); }}
              title={
                source === 'demo'
                  ? 'Configured network — Pharos Atlantic testnet (chain 688689). Demo environment: this network is not being read.'
                  : 'Configured network — Pharos Atlantic testnet (chain 688689), read-only. Connection state is shown separately.'
              }
            >
              <span className={`dot ${connDot}`} aria-hidden="true" />
              {/* sr-only prefix keeps the accessible name meaningful
                  when .net-name hides at narrow widths ("Network:
                  688689"), while the visible text stays part of the
                  name at desktop widths (label-in-name). */}
              <span className="sr-only">Network: </span>
              <span className="net-name">Pharos Atlantic</span>
              <span className="mono" style={{ fontSize: 11.5 }}>688689</span>
              <Icon name="chevron-down" size={13} />
            </button>
            {menu === 'network' ? (
              <div className="menu-pop" id="network-popover" role="group" aria-label="Network">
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
                    : 'Live environment: read-only chain reads only. Naming this network does not mean the RPC is connected or the configured addresses are verified — those are separate axes in the bar under the page head. '}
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
              </div>
            ) : null}
          </div>

          {/* Wallet status — read-only build, no wallet exists */}
          <div
            className="topnav-cluster"
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Focus leaving the cluster (Tab past the last menu
              // control) closes the popover instead of leaving it
              // open over the page; relatedTarget null (click on
              // non-focusable menu text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setMenu((prev) => (prev === 'account' ? 'none' : prev));
              }
            }}
          >
            <button
              type="button"
              ref={(el) => { menuTriggerRefs.current.account = el; }}
              className="wallet-pill"
              aria-label="No wallet · read-only — account panel"
              aria-expanded={menu === 'account'}
              aria-controls="account-popover"
              onClick={() => { setMenu(menu === 'account' ? 'none' : 'account'); setSearchOpen(false); setMobileSearchOpen(false); }}
              title="No wallet is connected — this dashboard is read-only"
            >
              <Icon name="wallet" size={15} />
              <span className="wallet-label-full">No wallet · read-only</span>
            </button>
            {menu === 'account' ? (
              <div className="menu-pop" id="account-popover" role="group" aria-label="Account">
                <div className="menu-title">Account</div>
                <div className="menu-row">
                  <Icon name="user" size={16} />
                  <span>
                    <strong>No wallet connected</strong>
                    <br />
                    <span className="secondary" style={{ fontSize: 12 }}>
                      This dashboard performs reads only — it never signs, sends,
                      or spends. There is no account to show.
                    </span>
                  </span>
                </div>
                <div className="menu-note">
                  Environment:{' '}
                  <strong>
                    {source === 'demo'
                      ? 'Demo — sample data'
                      : 'Live — chain reads (Atlantic)'}
                  </strong>
                  {source === 'demo'
                    ? ' — fixed sample values, RPC NOT CONNECTED, labelled on every screen. The historical verified deployment record is separate evidence (Proof & Verification), not a reading of these values.'
                    : ` — read-only contract reads; ${connLabel}. Live describes the data source, not a health verdict.`}
                </div>
                <div className="menu-row">
                  <span className="secondary" style={{ fontSize: 13 }}>Theme</span>
                  <span className="spacer" />
                  <span className="theme-segmented" role="group" aria-label="Theme">
                    <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
                      <Icon name="moon" size={13} /> Dark
                    </button>
                    <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
                      <Icon name="sun" size={13} /> Light
                    </button>
                  </span>
                </div>
                <button
                  type="button"
                  className="menu-row"
                  onClick={() => {
                    closeMenus();
                    onNavigate('settings');
                  }}
                >
                  <Icon name="gear" size={15} /> Settings — data source, RPC, theme
                </button>
                <div className="menu-note">
                  <button type="button" className="btn" disabled title="Wallet connection is not available in this read-only build">
                    Connect wallet
                  </button>{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    Disabled — connecting a wallet would imply write access this build does not have.
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {/* Notifications — no feed wired; only a real RPC error badges */}
          <div
            className="topnav-cluster"
            style={{ zIndex: 66 }}
            onBlur={(e) => {
              // Focus leaving the cluster (Tab past the last menu
              // control) closes the popover instead of leaving it
              // open over the page; relatedTarget null (click on
              // non-focusable menu text) keeps it open.
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next)) {
                setMenu((prev) => (prev === 'bell' ? 'none' : prev));
              }
            }}
          >
            <button
              type="button"
              ref={(el) => { menuTriggerRefs.current.bell = el; }}
              className="btn icon ghost icon-btn"
              aria-label={
                rpcAlert
                  ? `Notifications (1 RPC ${rpcError ? 'error' : 'disconnection'})`
                  : 'Notifications (no feed wired)'
              }
              aria-expanded={menu === 'bell'}
              aria-controls="notifications-popover"
              onClick={() => { setMenu(menu === 'bell' ? 'none' : 'bell'); setSearchOpen(false); setMobileSearchOpen(false); }}
            >
              <Icon name="bell" />
              {/* Dot, not a "1" glyph: visible text must be part of the
                  accessible name (axe label-content-name-mismatch,
                  live-mode audit) and the name already says
                  "1 RPC error/disconnection". */}
              {rpcAlert ? <span className="ping ping-dot" aria-hidden="true" /> : null}
            </button>
            {menu === 'bell' ? (
              <div className="menu-pop" id="notifications-popover" role="group" aria-label="Notifications">
                <div className="menu-title">Notifications</div>
                {rpcAlert ? (
                  <div className="menu-row">
                    <Icon name="alert" size={15} />
                    <span>
                      <strong>
                        {rpcError ? 'RPC connection error' : 'RPC not connected'}
                      </strong>
                      <br />
                      <span className="secondary" style={{ fontSize: 12 }}>
                        {connection?.lastError ?? 'The RPC endpoint did not answer.'}{' '}
                        Current state is NOT CONNECTED / UNKNOWN — no health
                        claim is made while the RPC is down.
                      </span>
                    </span>
                  </div>
                ) : null}
                <div className="menu-note">
                  No notification feed or background monitoring is wired
                  into this dashboard: the detector feed scans live only
                  while the Sponsor/AI Intelligence screens are open, and
                  nothing here is watched in the background — the only
                  badge this bell ever shows is a real RPC
                  error/disconnection in live mode.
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
              </div>
            ) : null}
          </div>

          {/* Unmistakable environment pill (Phase 8.5.79, S3; trust axes
              split in 8.5.83, S1): demo and live must never be
              confusable, and "live" must never read as HEALTHY — the
              dot follows the RPC axis (green only when actually
              connected), and the label names the environment only. The
              breadcrumb repeats it; this one is always in the topnav. */}
          <span
            className={`mode-pill ${source}${
              source === 'live'
                ? connection?.status === 'connected'
                  ? ' connected'
                  : ' not-connected'
                : ''
            }`}
            role="status"
            aria-label={
              source === 'demo'
                ? 'Environment: demo, sample data. RPC not connected.'
                : `Environment: live, chain reads. ${connLabel}. Live is a data source, not a health verdict.`
            }
            title={
              source === 'demo'
                ? 'Demo environment — fixed sample data, no chain reads, RPC NOT CONNECTED. Switch in Settings.'
                : `Live environment — read-only reads of the configured Atlantic contracts. ${connLabel}. Live does not mean verified or healthy; see the axes under the page head.`
            }
          >
            <span className={`dot ${source === 'demo' ? 'amber' : connDot}`} aria-hidden="true" />
            <span className="mode-pill-text">
              {source === 'demo' ? 'DEMO · SAMPLE DATA' : 'LIVE · CHAIN READS'}
            </span>
          </span>
          <button
            type="button"
            className="btn sm"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh all panels"
            aria-busy={refreshing}
            title="Re-read all panels from the adapter"
          >
            <span className={refreshing ? 'spin' : undefined} style={{ display: 'inline-flex' }}>
              <Icon name="refresh" size={14} />
            </span>{' '}
            <span className="btn-label">{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            className="btn icon ghost help-btn"
            onClick={(e) => {
              helpReturnFocusRef.current = e.currentTarget;
              setMenu('none');
              setSearchOpen(false);
              setMobileSearchOpen(false);
              setHelpOpen(true);
            }}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            aria-haspopup="dialog"
          >
            <span aria-hidden="true" style={{ fontWeight: 700 }}>?</span>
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
        <main id="main-content" className="main" tabIndex={-1}>
          <nav className="crumbs" aria-label="Breadcrumb">
            {route !== 'overview' ? (
            <button type="button" onClick={() => onNavigate('overview')}>
              <Icon name="home" size={13} /> Overview
            </button>
            ) : null}
            {route !== 'overview' && routeSection(route) ? (
              <>
                <span className="crumb-sep" aria-hidden="true">/</span>
                <span>{routeSection(route)}</span>
              </>
            ) : null}
            {route !== 'overview' ? <span className="crumb-sep" aria-hidden="true">/</span> : null}
            <span className="crumb-current" aria-current="page">{meta.title}</span>
            {/* No network/environment repeat here (UIUX S2): the
                topnav pills and the four-axis env-bar directly below
                already state configured network, environment, and
                RPC state verbatim — a third copy only pushed the
                screen content down. The axes themselves are
                unchanged and remain on every screen. */}
          </nav>
          {children}
        </main>
      </div>
      <ShortcutsDialog
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false);
          helpReturnFocusRef.current?.focus();
        }}
      />
    </div>
  );
}
