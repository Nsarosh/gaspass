/** GasPass Dashboard — app shell.
 *
 * Wiring only: hash routing, adapter selection (demo/live), the shared
 * query bar, and the demo banner. The four-axis status detail lives
 * in the topbar status pill popover (Layout statusDetail), not as a
 * permanent env-bar band. All chain reads happen behind `GasPassAdapter` (src/adapter.ts);
 * screens never touch viem or an RPC directly.
 *
 * Read-only by design: no wallet, no transactions, no deployment writes.
 * Demo data is labeled DEMO everywhere; live mode refuses to read
 * until contract addresses are configured. */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { config } from './config';
import type { ConnectionState, GasPassAdapter, VerificationState } from './adapter';
/* Adapters are lazy chunks (Day 2 UX bundle split): the live adapter
 * carries the generated ABIs (~198 kB source) and the demo adapter its
 * sample dataset — neither belongs in the index chunk, and only the
 * selected environment's adapter is ever downloaded. */
import {
  parseQuery,
  DEMO_QUERY,
  LIVE_DEFAULT_QUERY,
  hasLiveDefaultQuery,
  isLiveDefaultQuery,
  type Query,
} from './query';
import { NoQueryError, useDebouncedValue, useLoad } from './hooks';
import { useDashboardSettings, ThemeProvider } from './theme';
import { Layout, NextSteps, ROUTE_TITLES, type RouteId } from './components/Layout';
import { NotFound } from './screens/NotFound';
import { TrustStateLegend } from './components/TrustStatus';
import { VERIFIED_DEPLOYMENT_RECORD } from './trust';
import { ToastProvider, useToast, ErrorBoundary, SkeletonCard } from './components/ui';
import { Overview } from './screens/Overview';
import { requestJudgeChecklist } from './onboarding';
import { parseRouteHash } from './routeHash';
import { shouldRecheckConnection } from './liveFreshness';
const Sponsorship = lazy(() => import('./screens/Sponsorship').then((m) => ({ default: m.Sponsorship })));
const Policies = lazy(() => import('./screens/Policies').then((m) => ({ default: m.Policies })));
const Streams = lazy(() => import('./screens/Streams').then((m) => ({ default: m.Streams })));
const Entitlements = lazy(() => import('./screens/Entitlements').then((m) => ({ default: m.Entitlements })));
const TransactionExplorer = lazy(() => import('./screens/TransactionExplorer').then((m) => ({ default: m.TransactionExplorer })));
const Reservations = lazy(() => import('./screens/Reservations').then((m) => ({ default: m.Reservations })));
const SecurityCenter = lazy(() => import('./screens/SecurityCenter').then((m) => ({ default: m.SecurityCenter })));
const Trust = lazy(() => import('./screens/Trust').then((m) => ({ default: m.Trust })));
const Analytics = lazy(() => import('./screens/Analytics').then((m) => ({ default: m.Analytics })));
const SponsorIntelligence = lazy(() => import('./screens/SponsorIntelligence').then((m) => ({ default: m.SponsorIntelligence })));
const PolicyOptimizer = lazy(() => import('./screens/PolicyOptimizer').then((m) => ({ default: m.PolicyOptimizer })));
const Accounting = lazy(() => import('./screens/Accounting').then((m) => ({ default: m.Accounting })));
const DeveloperHub = lazy(() => import('./screens/DeveloperHub').then((m) => ({ default: m.DeveloperHub })));
const ProofVerification = lazy(() => import('./screens/ProofVerification').then((m) => ({ default: m.ProofVerification })));
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })));

/* S2 UX/perf (2026-12-16): the four-axis status detail renders only
 * inside the status-pill popover, so its code is a lazy chunk off the
 * initial bundle (index gzip margin was 27 B at 9d08684). The wrapper
 * owns the 5 s freshness tick: it mounts only while the popover is
 * open, so the tick re-renders this small subtree instead of the
 * whole Shell + screen every 5 s in live mode. */
const StatusStrip = lazy(() =>
  import('./components/StatusBar').then((m) => ({ default: m.StatusStrip })),
);

function StatusDetail(props: {
  source: 'live' | 'demo';
  connection: ConnectionState | null;
  verification: VerificationState | null;
  lastRefresh: Date | null;
  connectionLoading: boolean;
  verificationLoading: boolean;
  connectionError: string | null;
  verificationError: string | null;
  onOpenProof?: () => void;
  online: boolean;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (props.source !== 'live') return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 5_000);
    return () => window.clearInterval(id);
  }, [props.source]);
  return (
    <Suspense fallback={<div className="menu-note" role="status">Loading status detail…</div>}>
      <StatusStrip variant="popover" {...props} now={now} />
    </Suspense>
  );
}

/* Intent prefetch for lazy route chunks: hovering or keyboard-focusing
 * a nav item warms that screen's chunk so the click does not wait on
 * the network (Proof is ~25 kB gzip). Intent-only — no idle bulk
 * download on metered connections; each route prefetches at most once
 * and a failed prefetch is silent (the real navigation retries). */
const ROUTE_PREFETCH: Partial<Record<RouteId, () => Promise<unknown>>> = {
  sponsorship: () => import('./screens/Sponsorship'),
  policies: () => import('./screens/Policies'),
  streams: () => import('./screens/Streams'),
  entitlements: () => import('./screens/Entitlements'),
  transactions: () => import('./screens/TransactionExplorer'),
  reservations: () => import('./screens/Reservations'),
  security: () => import('./screens/SecurityCenter'),
  trust: () => import('./screens/Trust'),
  analytics: () => import('./screens/Analytics'),
  intelligence: () => import('./screens/SponsorIntelligence'),
  optimizer: () => import('./screens/PolicyOptimizer'),
  accounting: () => import('./screens/Accounting'),
  developer: () => import('./screens/DeveloperHub'),
  proof: () => import('./screens/ProofVerification'),
  settings: () => import('./screens/Settings'),
};

function routeFromHash(): RouteId {
  // Unknown hashes render an honest 404 — never the Overview under a
  // wrong URL (Phase 8.5.81, S2). Cosmetic variants of a real route
  // (trailing slash, doubled slashes, capitalisation) still resolve to
  // that route; see routeHash.ts.
  return parseRouteHash(window.location.hash);
}

function Shell() {
  const { push } = useToast();
  const { dataSource, setDataSource, rpcOverride, setRpcOverride } = useDashboardSettings();
  const [route, setRoute] = useState<RouteId>(routeFromHash);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  // Mobile query-bar disclosure (improve2 S2): the three stacked
  // fields were 307px at 360px before the screen title. <=760px they
  // collapse behind a summary naming the inspected values (CSS keeps
  // desktop always-open); values keep applying while collapsed.
  const [queryOpen, setQueryOpen] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  // Live mode starts from the configured default inspection values
  // (hosted build: singleton policy + public operator address) so
  // first load renders live values, not an empty state. Without
  // configured defaults LIVE_DEFAULT_QUERY is the empty query.
  const [query, setQuery] = useState<Query>(() =>
    dataSource === 'demo' ? DEMO_QUERY : LIVE_DEFAULT_QUERY,
  );

  const [adapter, setAdapter] = useState<GasPassAdapter | null>(null);
  const [adapterError, setAdapterError] = useState<string | null>(null);
  const [adapterRetry, setAdapterRetry] = useState(0);
  useEffect(() => {
    let live = true;
    // Clear immediately on environment switch: demo values must never
    // render under a live label (or vice versa) while the chunk loads.
    setAdapter(null);
    setAdapterError(null);
    const load =
      dataSource === 'demo'
        ? import('./adapters/demoAdapter').then((m) => new m.DemoAdapter())
        : import('./adapters/liveAdapter').then(
            (m) => new m.LiveAdapter({ ...config, rpcUrl: rpcOverride ?? config.rpcUrl }),
          );
    load
      .then((a) => {
        if (live) setAdapter(a);
      })
      .catch((e: unknown) => {
        if (live) {
          setAdapterError(
            `Could not load the ${dataSource} adapter chunk: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      });
    return () => {
      live = false;
    };
  }, [dataSource, rpcOverride, adapterRetry]);

  const parsed = useMemo(() => parseQuery(query), [query]);
  // Screens read through the debounced parse (8.5.84, S3): typing in
  // the query bar must not fire a full adapter reload per keystroke.
  // Data-source switches reset immediately (no demo/live leakage).
  const debouncedParsed = useDebouncedValue(parsed, 400, dataSource);

  // Connection-axis recheck tick (Round 5 S2): auto-recheck bumps
  // ONLY this, so the status pill stays current without re-running every
  // panel's reads. Manual Refresh still bumps refreshTick (all).
  const [connectionTick, setConnectionTick] = useState(0);
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const connection = useLoad(
    () => (adapter ? adapter.getConnection() : Promise.reject(new NoQueryError('Adapter loading…'))),
    [adapter, refreshTick, connectionTick],
  );
  const verification = useLoad(
    () => (adapter ? adapter.getVerification() : Promise.reject(new NoQueryError('Adapter loading…'))),
    [adapter, refreshTick, connectionTick],
  );

  // Live freshness clock + auto-recheck. A 5 s tick re-renders the
  // status age and, when live/online/visible/idle and the last check
  // is a cadence old, re-runs the connection axis only. Returning to
  // the tab or coming back online re-evaluates immediately instead
  // of waiting for the next tick. Demo never ticks: no chain, no
  // implied sync.
  // The age label's clock lives in Layout (refresh caption) and in
  // StatusDetail (popover), each ticking locally — Shell no longer
  // re-renders the whole screen every 5 s just to age a label.
  // Push recovery: when a background RPC retry settles, re-read the
  // connection axis immediately instead of waiting for the 5 s poll.
  useEffect(() => {
    const maybe = adapter as unknown as {
      onConnectionSettled?: (fn: () => void) => () => void;
    } | null;
    if (!maybe?.onConnectionSettled) return;
    return maybe.onConnectionSettled(() => setConnectionTick((tick) => tick + 1));
  }, [adapter]);

  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  useEffect(() => {
    if (dataSource !== 'live') return;
    const evaluate = () => {
      const c = connectionRef.current;
      const checkedAt = c.data?.checkedAt ?? null;
      if (
        shouldRecheckConnection({
          source: 'live',
          online: navigator.onLine,
          visible: document.visibilityState === 'visible',
          inFlight: c.loading,
          ageMs: checkedAt ? Date.now() - checkedAt.getTime() : null,
          lastStatus: c.data?.status ?? null,
        })
      ) {
        setConnectionTick((tick) => tick + 1);
      }
    };
    // 5 s evaluate tick (was 15 s): the disconnected recheck cadence
    // is 5 s, so a 15 s tick would delay banner recovery past it.
    // The tick only maybe rechecks the 2-read connection axis;
    // panel data is untouched and no clock state lives here.
    const id = window.setInterval(evaluate, 5_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') evaluate();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', evaluate);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', evaluate);
    };
  }, [dataSource]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Scrollable table regions (axe scrollable-region-focusable,
  // Round 5 S2): a .table-wrap/.table-scroll that actually overflows
  // horizontally must be keyboard-focusable so keyboard users can
  // scroll it; one that fits must NOT add a tab stop. Overflow
  // depends on viewport + content, so this is measured, not static:
  // scan on route change, on resize, and when the DOM mutates
  // (lazy screens / adapter data landing). Regions that already
  // carry their own label keep it.
  useEffect(() => {
    const scan = () => {
      const regions = document.querySelectorAll<HTMLElement>(
        '.table-wrap, .table-scroll, .chart-table',
      );
      regions.forEach((el, i) => {
        const scrollable = el.scrollWidth > el.clientWidth + 1;
        const ours = el.dataset.gaspassScrollable === '1';
        if (scrollable) {
          el.tabIndex = 0;
          el.dataset.gaspassScrollable = '1';
          if (!el.getAttribute('role')) {
            el.setAttribute('role', 'region');
            el.dataset.gaspassRole = '1';
          }
          // Only (re)label regions we labelled: `ours` also covers
          // pre-labelled regions (PolicySimulator), whose own label
          // the second scan used to overwrite with the generic one
          // and then delete outright when overflow stopped.
          if (!el.getAttribute('aria-label') || el.dataset.gaspassLabel === '1') {
            // Unique per region (axe landmark-unique): prefer the
            // enclosing card's heading, fall back to position, and
            // always suffix the position — two tables under one
            // heading otherwise share one landmark label.
            const heading = el
              .closest('.card, section')
              ?.querySelector('h2, h3')
              ?.textContent?.trim();
            el.setAttribute(
              'aria-label',
              heading
                ? `Scrollable table: ${heading} (${i + 1})`
                : `Scrollable table ${i + 1}`,
            );
            el.dataset.gaspassLabel = '1';
          }
        } else if (ours) {
          // Remove only what the scan added: a pre-labelled region
          // (PolicySimulator) keeps its own role/label, and no
          // region keeps a tab stop after it stops overflowing.
          el.removeAttribute('tabindex');
          if (el.dataset.gaspassRole === '1') {
            el.removeAttribute('role');
            delete el.dataset.gaspassRole;
          }
          if (el.dataset.gaspassLabel === '1') {
            el.removeAttribute('aria-label');
            delete el.dataset.gaspassLabel;
          }
          delete el.dataset.gaspassScrollable;
        }
      });
    };
    scan();
    // Coalesce mutation/resize bursts into one scan per frame: scan()
    // reads layout (scrollWidth/clientWidth) for every table region,
    // so running it per DOM mutation thrashes layout while a screen
    // streams in. One rAF scan after the burst settles is enough —
    // regions are labelled before a keyboard user can reach them.
    let frame = 0;
    const scheduleScan = () => {
      // Hidden tab: layout reads are wasted work (and rAF would not
      // fire anyway); the visibilitychange listener below rescans on
      // return, before a keyboard user can reach a stale region.
      if (frame || document.hidden) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
    };
    const observer = new MutationObserver(scheduleScan);
    // Scope to <main>: toasts/popovers/nav mutations outside it can
    // never change a table region's overflow, so they must not queue
    // a layout-reading scan of every table on the screen.
    observer.observe(document.getElementById('main-content') ?? document.body, {
      childList: true,
      subtree: true,
    });
    const onVisibleScan = () => {
      if (document.visibilityState === 'visible') scheduleScan();
    };
    document.addEventListener('visibilitychange', onVisibleScan);
    window.addEventListener('resize', scheduleScan);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibleScan);
      window.removeEventListener('resize', scheduleScan);
    };
  }, [route]);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const firstRoute = useRef(true);
  useEffect(() => {
    document.title = `${ROUTE_TITLES[route].title} · GasPass Dashboard — Pharos Atlantic`;
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [route]);

  const navigate = useCallback(
    (r: RouteId) => {
      window.location.hash = `/${r}`;
      if (r === route) {
        // Same-screen navigation (active nav item, breadcrumb, search
        // re-selecting the current screen): the route does not change,
        // so the route-change effect never scrolls — do it here instead
        // of leaving the click looking dead. A tab/guide query in the
        // old hash is dropped by the canonical hash above.
        window.scrollTo({ top: 0 });
        document.getElementById('main-content')?.focus({ preventScroll: true });
      }
      setRoute(r);
    },
    [route],
  );

  const prefetchedRef = useRef<Set<RouteId>>(new Set());
  const prefetchRoute = useCallback((r: RouteId) => {
    if (prefetchedRef.current.has(r)) return;
    prefetchedRef.current.add(r);
    ROUTE_PREFETCH[r]?.().catch(() => {
      // Silent: a failed warm-up must not surface as an app error;
      // the real navigation load reports its own failure. Allow a
      // later hover to retry.
      prefetchedRef.current.delete(r);
    });
  }, []);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
    setLastRefresh(new Date());
    push('info', 'Refreshing all panels from the adapter…');
  }, [push]);

  const switchDataSource = useCallback(
    (s: 'live' | 'demo') => {
      setDataSource(s);
      // Never carry demo identifiers into live mode (or vice versa):
      // live resets to the labelled default inspection values.
      setQuery(s === 'demo' ? DEMO_QUERY : LIVE_DEFAULT_QUERY);
      setRefreshTick((t) => t + 1);
      setLastRefresh(new Date());
    },
    [setDataSource],
  );

  const saveRpcOverride = useCallback(
    (url: string | null) => {
      setRpcOverride(url);
      setRefreshTick((t) => t + 1);
      setLastRefresh(new Date());
    },
    [setRpcOverride],
  );

  const readyProps = adapter ? { adapter, query: debouncedParsed, refreshTick, connectionTick } : null;
  // Loading state carries the route's h1 (sr-only): a cold first
  // paint otherwise has no heading at all until the lazy screen
  // lands (top1-s3 QA: desktop Overview h1=null at audit time).
  const skeleton = (
    <>
      <h1 className="sr-only">{ROUTE_TITLES[route].title}</h1>
      <SkeletonCard />
    </>
  );
  const needsAdapter = route !== 'developer' && route !== 'proof' && route !== 'settings' && route !== 'notfound';
  const refreshing = connection.loading || verification.loading;

  return (
    <Layout
      route={route}
      onNavigate={navigate}
      onPrefetch={prefetchRoute}
      collapsed={collapsed}
      onToggleCollapse={() => setCollapsed((c) => !c)}
      mobileOpen={mobileOpen}
      onOpenMobile={() => setMobileOpen(true)}
      onCloseMobile={() => setMobileOpen(false)}
      connection={connection.data}
      connectionLoading={connection.loading}
      source={dataSource}
      onRefresh={refresh}
      refreshing={refreshing}
      lastRefresh={lastRefresh}
      statusDetail={
        /* Four trust axes (Phase 8.5.83) — environment / RPC
           connection / current configured-address check / historical
           verified record, never one merged verdict — inside the
           status pill popover instead of a permanent env-bar band
           (Taostats-quality S1, spec §5.3). */
        <StatusDetail
          source={dataSource}
          connection={connection.data}
          verification={verification.data}
          lastRefresh={lastRefresh}
          connectionLoading={connection.loading || !adapter}
          verificationLoading={verification.loading || !adapter}
          connectionError={adapter ? (connection.error?.message ?? null) : null}
          verificationError={adapter ? (verification.error?.message ?? null) : null}
          onOpenProof={route === 'proof' ? undefined : () => navigate('proof')}
          online={online}
        />
      }
    >
      {/* Demo banner — NOT shown on Developer Hub / Proof & Verification:
          those screens show the verified live record in both modes and
          carry their own banners saying so; the generic "every value on
          this screen is sample data" text would be false there. Also
          suppressed on the 404 screen, which loads no data at all. */}
      {dataSource === 'demo' && route !== 'developer' && route !== 'proof' && route !== 'notfound' ? (
        <div className="banner demo" role="note">
          <span>
            <strong>DEMO ENVIRONMENT — sample data.</strong> Values here are fixed
            samples, not chain reads; no RPC connection is attempted (see the
            status pill in the top bar).
            {/* Qualifier disclosure (improve2 S2): the full text below
                is unchanged and stays in the DOM; only its default
                visibility changes, so the mobile first screen reaches
                product content instead of 244px of banner. */}
            <details className="banner-more">
              <summary>What this means — and the separate verified record</summary>
              <span>
                A separate <em>historical</em> verified deployment record exists on{' '}
                {VERIFIED_DEPLOYMENT_RECORD.network} (chain {VERIFIED_DEPLOYMENT_RECORD.chainId},
                commit {VERIFIED_DEPLOYMENT_RECORD.commitShort}, VerifyDeployment{' '}
                {VERIFIED_DEPLOYMENT_RECORD.result} — see Proof &amp; Verification); it does not
                verify these sample values. Switch to live in Settings to read the chain.
                Developer Hub and Proof &amp; Verification show the verified record in both
                environments and are labelled as such.
              </span>
            </details>
          </span>
        </div>
      ) : null}
      {/* Live RPC banner only once the check has actually answered (or
          failed): while it is pending the status pill says UNKNOWN /
          checking, and this banner must not pre-claim a disconnection.
          Suppressed while the browser is offline: the offline banner
          below is the root cause, and two role=alert banners stating
          UNKNOWN and stale at once contradict each other. */}
      {dataSource === 'live' &&
      online &&
      !connection.loading &&
      (connection.error !== null ||
        (connection.data !== null && connection.data.status !== 'connected')) ? (
        <div className="banner danger banner-compact no-print" role="alert">
          <span>
            <strong>
              RPC {connection.data?.status === 'error' ? 'error' : 'not connected'}
            </strong>{' '}
            — values UNKNOWN.{' '}
            <details className="banner-more banner-more-inline">
              <summary>Why</summary>
              <span>
                {connection.data?.lastError ??
                  connection.error?.message ??
                  'The RPC endpoint did not answer.'}{' '}
                Current posture is NOT CONNECTED / UNKNOWN — panels below show UNKNOWN / error
                states rather than stale data, and the historical verified record (status pill
                popover) does not change that.
              </span>
            </details>
          </span>
        </div>
      ) : null}

      {/* Offline (browser-level): distinct from an RPC error. The
          values on screen are the last completed check's, aged in
          the status popover — not live, and not refreshed until the
          browser is back online. */}
      {dataSource === 'live' && !online ? (
        <div className="banner danger banner-compact no-print" role="alert">
          <span>
            <strong>You are offline.</strong> Values shown are stale, not live.{' '}
            <details className="banner-more banner-more-inline">
              <summary>Why</summary>
              <span>
                The browser has no network connection, so nothing here is being re-read from the
                chain. Values shown are from the last completed check (age in the status pill
                popover) and must be treated as stale until you are back online; the connection
                axis re-checks automatically when connectivity returns.
              </span>
            </details>
          </span>
        </div>
      ) : null}

      {/* Shared query bar — what the dashboard is inspecting. Hidden on
          Settings (no data) and on Developer Hub / Proof & Verification
          (documentation / evidence record — no adapter data). */}
      {route !== 'settings' && route !== 'developer' && route !== 'proof' && route !== 'notfound' ? (
        <div
          className={`query-bar${queryOpen ? ' query-open' : ''}`}
          role="search"
          aria-label="Inspect policy, user, and stream"
        >
          <div className="query-summary">
            <span className="query-summary-text">
              {/* Overview leads with the hero, so the inspection line
                  names what is being inspected in plain words; the
                  raw policy/user hashes live in the Edit fields
                  below (and stay in the summary on data screens). */}
              {route === 'overview' ? (
                dataSource === 'demo'
                  ? 'Inspecting the demo sample policy and user'
                  : isLiveDefaultQuery(query)
                    ? 'Inspecting the default policy and operator'
                    : 'Inspecting a custom policy and user'
              ) : (
                <>
                  Policy{' '}
                  <span className="mono">{query.policyId ? `${query.policyId.slice(0, 10)}…${query.policyId.slice(-4)}` : 'not set'}</span>
                  {' · '}user{' '}
                  <span className="mono">{query.user ? `${query.user.slice(0, 10)}…${query.user.slice(-4)}` : 'not set'}</span>
                </>
              )}
              {parsed.policyIdError || parsed.userError || parsed.streamIdError ? (
                <span className="inline-error" role="alert">
                  {' '}— an inspection value is invalid; open Edit to fix it.
                </span>
              ) : null}
            </span>
            <button
              type="button"
              className="btn"
              aria-expanded={queryOpen}
              aria-controls="query-fields"
              aria-label={queryOpen ? 'Hide inspection fields' : 'Edit inspection values'}
              onClick={() => setQueryOpen((o) => !o)}
            >
              {queryOpen ? 'Hide' : 'Edit'}
            </button>
          </div>
          <div className="query-fields" id="query-fields">
          <div className="field">
            <label className="field-label" htmlFor="q-policy">Policy ID</label>
            <input
              id="q-policy"
              className="input mono"
              value={query.policyId}
              onChange={(e) => setQuery((q) => ({ ...q, policyId: e.target.value }))}
              placeholder="0x… (32-byte policy ID)"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={parsed.policyIdError ? true : undefined}
              aria-describedby={parsed.policyIdError ? 'q-policy-error' : undefined}
            />
            {parsed.policyIdError ? <div className="inline-error" id="q-policy-error" role="alert">{parsed.policyIdError}</div> : null}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="q-user">User address</label>
            <input
              id="q-user"
              className="input mono"
              value={query.user}
              onChange={(e) => setQuery((q) => ({ ...q, user: e.target.value }))}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={parsed.userError ? true : undefined}
              aria-describedby={parsed.userError ? 'q-user-error' : undefined}
            />
            {parsed.userError ? <div className="inline-error" id="q-user-error" role="alert">{parsed.userError}</div> : null}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="q-stream">Stream ID (optional)</label>
            <input
              id="q-stream"
              className="input mono"
              value={query.streamId}
              onChange={(e) => setQuery((q) => ({ ...q, streamId: e.target.value }))}
              placeholder="0x… (defaults to the linked stream)"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={parsed.streamIdError ? true : undefined}
              aria-describedby={parsed.streamIdError ? 'q-stream-error' : undefined}
            />
            {parsed.streamIdError ? <div className="inline-error" id="q-stream-error" role="alert">{parsed.streamIdError}</div> : null}
          </div>
          {dataSource === 'live' && hasLiveDefaultQuery ? (
            <>
              <p className="query-bar-note" role="note">
                {isLiveDefaultQuery(query) ? (
                  <>
                    Prefilled with <strong>default inspection values</strong> — the deployed
                    singleton policy and a public operator address — so live values render
                    immediately. Edit either field to inspect another policy or user.
                  </>
                ) : (
                  <>
                    Inspecting custom values. The defaults are the deployed singleton policy
                    and a public operator address.
                  </>
                )}
              </p>
              {!isLiveDefaultQuery(query) ? (
                <button type="button" className="btn" onClick={() => setQuery(LIVE_DEFAULT_QUERY)}>
                  Reset to defaults
                </button>
              ) : null}
            </>
          ) : null}
          {dataSource === 'demo' ? (
            <button type="button" className="btn" onClick={() => setQuery(DEMO_QUERY)}>
              Load demo values
            </button>
          ) : null}
          </div>
        </div>
      ) : null}

      {needsAdapter && adapterError ? (
        <div className="banner danger" role="alert">
          <span>
            <strong>Adapter failed to load.</strong> {adapterError} Current posture is
            UNKNOWN — no values are shown rather than stale data.
          </span>{' '}
          <button type="button" className="btn" onClick={() => setAdapterRetry((t) => t + 1)}>
            Retry
          </button>
        </div>
      ) : needsAdapter && !adapter ? (
        <>{skeleton}</>
      ) : null}

      {/* Each screen is wrapped in its own ErrorBoundary (Phase 8.5.79, S3):
          a render failure blanks that screen only, never the dashboard. */}
      {readyProps && route === 'overview' ? <ErrorBoundary screenName="Overview"><Suspense fallback={skeleton}><Overview {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'sponsorship' ? <ErrorBoundary screenName="Sponsorship"><Suspense fallback={skeleton}><Sponsorship {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'policies' ? <ErrorBoundary screenName="Policy Engine"><Suspense fallback={skeleton}><Policies {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'streams' ? <ErrorBoundary screenName="Gas Streams"><Suspense fallback={skeleton}><Streams {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'entitlements' ? <ErrorBoundary screenName="Entitlements"><Suspense fallback={skeleton}><Entitlements {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'transactions' ? <ErrorBoundary screenName="Transaction Explorer"><Suspense fallback={skeleton}><TransactionExplorer {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'reservations' ? <ErrorBoundary screenName="Reservation Monitor"><Suspense fallback={skeleton}><Reservations {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'security' ? <ErrorBoundary screenName="Security Center"><Suspense fallback={skeleton}><SecurityCenter {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'trust' ? <ErrorBoundary screenName="Trust & Reputation"><Suspense fallback={skeleton}><Trust {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'analytics' ? <ErrorBoundary screenName="Analytics"><Suspense fallback={skeleton}><Analytics {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'intelligence' ? <ErrorBoundary screenName="Sponsor Intelligence"><Suspense fallback={skeleton}><SponsorIntelligence {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'optimizer' ? <ErrorBoundary screenName="Policy Optimizer"><Suspense fallback={skeleton}><PolicyOptimizer {...readyProps} /></Suspense></ErrorBoundary> : null}
      {readyProps && route === 'accounting' ? <ErrorBoundary screenName="Accounting Center"><Suspense fallback={skeleton}><Accounting {...readyProps} /></Suspense></ErrorBoundary> : null}
      {route === 'developer' ? <ErrorBoundary screenName="Developer Hub"><Suspense fallback={skeleton}><DeveloperHub /></Suspense></ErrorBoundary> : null}
      {route === 'proof' ? <ErrorBoundary screenName="Proof & Verification"><Suspense fallback={skeleton}><ProofVerification /></Suspense></ErrorBoundary> : null}
      {route === 'notfound' ? (
        <NotFound hash={window.location.hash} onNavigate={navigate} />
      ) : null}
      {route === 'settings' ? (
        <ErrorBoundary screenName="Settings"><Suspense fallback={skeleton}>
        <Settings
          dataSource={dataSource}
          onDataSource={switchDataSource}
          rpcOverride={rpcOverride}
          onRpcOverride={saveRpcOverride}
        />
        </Suspense></ErrorBoundary>
      ) : null}

      {/* Onward path (UIUX S2): no route is a dead end. */}
      <NextSteps route={route} onNavigate={navigate} onPrefetch={prefetchRoute} />

      <footer className="footer-note">
        GasPass Dashboard. Read-only: no wallet, no
        transactions, no deployment. Environment (demo sample data / live chain reads), RPC
        connection, the current configured-address check, and the historical verified deployment
        record are shown as separate axes in the top-bar status pill popover on every screen
        and are never merged into one verdict; overall posture is never HEALTHY while any required input is unknown or
        disconnected. A verified deployment record exists on Atlantic (see Proof &amp;
        Verification). In the live environment the dashboard reads the
        configured Atlantic contracts over read-only RPC — LIVE labels
        appear only where a value was actually read, and an unreachable
        RPC shows NOT CONNECTED / UNKNOWN, never fake live data. Streams are OFF on the
        live deployment; the detector feed scans live (bounded, read-only) on the Sponsor Intelligence
        Intelligence screens and reports UNKNOWN when unavailable, while detector-inferred D2
        episodes remain unavailable; R-23 is CLOSED on the closure unit only and OPEN-but-unarmed on legacy/dashboard-read units (streams OFF there), disclosed not hidden; MED-1 is an accepted bound
        (B-1:1) by owner decision; the QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units (quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, streams OFF; this dashboard reads legacy units) and the
        fully-configured engine is not validated live. ABIs are generated from{' '}
        <code>forge build</code> output (<code>npm run generate:abis</code>); never hand-written.
        Sponsorship rules: ARCHITECTURE.md §2.2; rejection codes: sdk/src/errors.ts.
        {/* Status definitions, reachable from every screen (Phase
            8.5.83). S3: also place TrustStateLegend in Settings /
            Security Center where status is explained in-page. */}
        <p style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn sm ghost"
            style={{ padding: 0, fontSize: 12.5 }}
            onClick={() => {
              navigate('overview');
              window.setTimeout(requestJudgeChecklist, 0);
            }}
          >
            Judge checklist — verify in 2 minutes
          </button>{' '}
          · Keyboard: Ctrl/⌘+K command palette, ? shortcuts, p Proof &amp; Verification.
        </p>
        <details className="footer-legend">
          <summary>
            What HEALTHY / DEGRADED / CRITICAL / UNKNOWN / NOT CONNECTED mean
          </summary>
          <div className="mt-2">
            <TrustStateLegend />
          </div>
        </details>
      </footer>
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </ThemeProvider>
  );
}
