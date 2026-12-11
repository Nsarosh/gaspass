/** GasPass Dashboard — app shell.
 *
 * Wiring only: hash routing, adapter selection (demo/live), the shared
 * query bar, and the status strip + demo banner that appear on EVERY
 * screen. All chain reads happen behind `GasPassAdapter` (src/adapter.ts);
 * screens never touch viem or an RPC directly.
 *
 * Read-only by design: no wallet, no transactions, no deployment writes.
 * Demo data is labeled DEMO everywhere; live mode refuses to read
 * until contract addresses are configured. */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { config } from './config';
import { DemoAdapter } from './adapters/demoAdapter';
import { LiveAdapter } from './adapters/liveAdapter';
import { parseQuery, DEMO_QUERY, EMPTY_QUERY, type Query } from './query';
import { useLoad } from './hooks';
import { useDashboardSettings, ThemeProvider } from './theme';
import { Layout, ROUTE_TITLES, type RouteId } from './components/Layout';
import { NotFound } from './screens/NotFound';
import { StatusStrip } from './components/StatusBar';
import { ToastProvider, useToast, ErrorBoundary, SkeletonCard } from './components/ui';
import { Overview } from './screens/Overview';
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

const ROUTES: RouteId[] = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics', 'intelligence', 'optimizer',
  'accounting', 'developer', 'proof', 'settings',
];

function routeFromHash(): RouteId {
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (raw === '' ) return 'overview';
  // Unknown hashes render an honest 404 — never the Overview under a
  // wrong URL (Phase 8.5.81, S2).
  return ROUTES.includes(raw as RouteId) ? (raw as RouteId) : 'notfound';
}

function Shell() {
  const { push } = useToast();
  const { dataSource, setDataSource, rpcOverride, setRpcOverride } = useDashboardSettings();
  const [route, setRoute] = useState<RouteId>(routeFromHash);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [query, setQuery] = useState<Query>(() =>
    dataSource === 'demo' ? DEMO_QUERY : EMPTY_QUERY,
  );

  const adapter = useMemo(
    () =>
      dataSource === 'demo'
        ? new DemoAdapter()
        : new LiveAdapter({ ...config, rpcUrl: rpcOverride ?? config.rpcUrl }),
    [dataSource, rpcOverride],
  );

  const parsed = useMemo(() => parseQuery(query), [query]);

  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick]);
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const firstRoute = useRef(true);
  useEffect(() => {
    document.title = `${ROUTE_TITLES[route].title} · GasPass Dashboard — Pharos Atlantic (local dev)`;
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [route]);

  const navigate = useCallback((r: RouteId) => {
    window.location.hash = `/${r}`;
    setRoute(r);
  }, []);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
    setLastRefresh(new Date());
    push('info', 'Refreshing all panels from the adapter…');
  }, [push]);

  const switchDataSource = useCallback(
    (s: 'live' | 'demo') => {
      setDataSource(s);
      // Never carry demo identifiers into live mode (or vice versa).
      setQuery(s === 'demo' ? DEMO_QUERY : EMPTY_QUERY);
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

  const screenProps = { adapter, query: parsed, refreshTick };
  const refreshing = connection.loading || verification.loading;

  return (
    <Layout
      route={route}
      onNavigate={navigate}
      collapsed={collapsed}
      onToggleCollapse={() => setCollapsed((c) => !c)}
      mobileOpen={mobileOpen}
      onOpenMobile={() => setMobileOpen(true)}
      onCloseMobile={() => setMobileOpen(false)}
      connection={connection.data}
      source={adapter.source}
      onRefresh={refresh}
      refreshing={refreshing}
    >
      <StatusStrip
        source={adapter.source}
        connection={connection.data}
        verification={verification.data}
        lastRefresh={lastRefresh}
      />
      {/* Demo banner — NOT shown on Developer Hub / Proof & Verification:
          those screens show the verified live record in both modes and
          carry their own banners saying so; the generic "every value on
          this screen is sample data" text would be false there. */}
      {adapter.source === 'demo' && route !== 'developer' && route !== 'proof' && route !== 'notfound' ? (
        <div className="banner demo" role="note">
          <span>
            <strong>DEMO DATA.</strong> Every value on this screen is fixed sample data for local
            UI development — it is not live chain data. A verified deployment DOES exist on Atlantic
            (commit 91998ce, singleton + unit funded and live since 2026-12-10/11 — see Proof &amp;
            Verification). Switch to live mode in Settings (with configured contract addresses) to
            read it. The Developer Hub and Proof &amp; Verification screens show the verified live
            record in both modes and are labelled as such.
          </span>
        </div>
      ) : null}
      {adapter.source === 'live' && connection.data?.status !== 'connected' ? (
        <div className="banner danger" role="alert">
          <span>
            <strong>RPC {connection.data?.status === 'error' ? 'error' : 'disconnected'}.</strong>{' '}
            {connection.data?.lastError ?? 'The RPC endpoint did not answer.'} Panels below show
            UNKNOWN / error states rather than stale data.
          </span>
        </div>
      ) : null}

      {/* Shared query bar — what the dashboard is inspecting. Hidden on
          Settings (no data) and on Developer Hub / Proof & Verification
          (documentation / evidence record — no adapter data). */}
      {route !== 'settings' && route !== 'developer' && route !== 'proof' && route !== 'notfound' ? (
        <div className="query-bar" role="search" aria-label="Inspect policy, user, and stream">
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
              aria-invalid={parsed.streamIdError ? true : undefined}
              aria-describedby={parsed.streamIdError ? 'q-stream-error' : undefined}
            />
            {parsed.streamIdError ? <div className="inline-error" id="q-stream-error" role="alert">{parsed.streamIdError}</div> : null}
          </div>
          {adapter.source === 'demo' ? (
            <button type="button" className="btn" onClick={() => setQuery(DEMO_QUERY)}>
              Load demo values
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Each screen is wrapped in its own ErrorBoundary (Phase 8.5.79, S3):
          a render failure blanks that screen only, never the dashboard. */}
      {route === 'overview' ? <ErrorBoundary screenName="Overview"><Suspense fallback={<SkeletonCard />}><Overview {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'sponsorship' ? <ErrorBoundary screenName="Sponsorship"><Suspense fallback={<SkeletonCard />}><Sponsorship {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'policies' ? <ErrorBoundary screenName="Policy Engine"><Suspense fallback={<SkeletonCard />}><Policies {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'streams' ? <ErrorBoundary screenName="Gas Streams"><Suspense fallback={<SkeletonCard />}><Streams {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'entitlements' ? <ErrorBoundary screenName="Entitlements"><Suspense fallback={<SkeletonCard />}><Entitlements {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'transactions' ? <ErrorBoundary screenName="Transaction Explorer"><Suspense fallback={<SkeletonCard />}><TransactionExplorer {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'reservations' ? <ErrorBoundary screenName="Reservation Monitor"><Suspense fallback={<SkeletonCard />}><Reservations {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'security' ? <ErrorBoundary screenName="Security Center"><Suspense fallback={<SkeletonCard />}><SecurityCenter {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'trust' ? <ErrorBoundary screenName="Trust & Reputation"><Suspense fallback={<SkeletonCard />}><Trust {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'analytics' ? <ErrorBoundary screenName="Analytics"><Suspense fallback={<SkeletonCard />}><Analytics {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'intelligence' ? <ErrorBoundary screenName="Sponsor Intelligence"><Suspense fallback={<SkeletonCard />}><SponsorIntelligence {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'optimizer' ? <ErrorBoundary screenName="Policy Optimizer"><Suspense fallback={<SkeletonCard />}><PolicyOptimizer {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'accounting' ? <ErrorBoundary screenName="Accounting Center"><Suspense fallback={<SkeletonCard />}><Accounting {...screenProps} /></Suspense></ErrorBoundary> : null}
      {route === 'developer' ? <ErrorBoundary screenName="Developer Hub"><Suspense fallback={<SkeletonCard />}><DeveloperHub /></Suspense></ErrorBoundary> : null}
      {route === 'proof' ? <ErrorBoundary screenName="Proof & Verification"><Suspense fallback={<SkeletonCard />}><ProofVerification /></Suspense></ErrorBoundary> : null}
      {route === 'notfound' ? (
        <NotFound hash={window.location.hash} onNavigate={navigate} />
      ) : null}
      {route === 'settings' ? (
        <ErrorBoundary screenName="Settings"><Suspense fallback={<SkeletonCard />}>
        <Settings
          dataSource={dataSource}
          onDataSource={switchDataSource}
          rpcOverride={rpcOverride}
          onRpcOverride={saveRpcOverride}
        />
        </Suspense></ErrorBoundary>
      ) : null}

      <footer className="footer-note">
        GasPass Dashboard — local development build (Phase 8.5.81). Read-only: no wallet, no
        transactions, no deployment. Demo data is labeled DEMO. A verified deployment exists on
        Atlantic (see Proof &amp; Verification); the dashboard live-adapter path itself was not
        exercised against Atlantic — the dashboard never claims otherwise. Streams are OFF on the
        live deployment; D2 fallback events and detector alerts are unavailable live (no detector
        feed wired); R-23 remains OPEN and is disclosed, not hidden; MED-1 is an accepted bound
        (B-1:1) by owner decision; the QuotaEngine is advisory-only by owner decision and the
        fully-configured engine is not validated. ABIs are generated from{' '}
        <code>forge build</code> output (<code>npm run generate:abis</code>); never hand-written.
        Sponsorship rules: ARCHITECTURE.md §2.2; rejection codes: sdk/src/errors.ts.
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
