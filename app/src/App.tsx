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
import {
  parseQuery,
  DEMO_QUERY,
  LIVE_DEFAULT_QUERY,
  hasLiveDefaultQuery,
  isLiveDefaultQuery,
  type Query,
} from './query';
import { useDebouncedValue, useLoad } from './hooks';
import { useDashboardSettings, ThemeProvider } from './theme';
import { Layout, ROUTE_TITLES, type RouteId } from './components/Layout';
import { NotFound } from './screens/NotFound';
import { StatusStrip } from './components/StatusBar';
import { TrustStateLegend } from './components/TrustStatus';
import { VERIFIED_DEPLOYMENT_RECORD } from './trust';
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
const AiIntelligence = lazy(() => import('./screens/AiIntelligence').then((m) => ({ default: m.AiIntelligence })));
const Accounting = lazy(() => import('./screens/Accounting').then((m) => ({ default: m.Accounting })));
const DeveloperHub = lazy(() => import('./screens/DeveloperHub').then((m) => ({ default: m.DeveloperHub })));
const ProofVerification = lazy(() => import('./screens/ProofVerification').then((m) => ({ default: m.ProofVerification })));
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })));

const ROUTES: RouteId[] = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics', 'intelligence', 'ai', 'optimizer',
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
  // Live mode starts from the configured default inspection values
  // (hosted build: singleton policy + public operator address) so
  // first load renders live values, not an empty state. Without
  // configured defaults LIVE_DEFAULT_QUERY is the empty query.
  const [query, setQuery] = useState<Query>(() =>
    dataSource === 'demo' ? DEMO_QUERY : LIVE_DEFAULT_QUERY,
  );

  const adapter = useMemo(
    () =>
      dataSource === 'demo'
        ? new DemoAdapter()
        : new LiveAdapter({ ...config, rpcUrl: rpcOverride ?? config.rpcUrl }),
    [dataSource, rpcOverride],
  );

  const parsed = useMemo(() => parseQuery(query), [query]);
  // Screens read through the debounced parse (8.5.84, S3): typing in
  // the query bar must not fire a full adapter reload per keystroke.
  // Data-source switches reset immediately (no demo/live leakage).
  const debouncedParsed = useDebouncedValue(parsed, 400, dataSource);

  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick]);
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);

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

  const screenProps = { adapter, query: debouncedParsed, refreshTick };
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
      connectionLoading={connection.loading}
      source={adapter.source}
      onRefresh={refresh}
      refreshing={refreshing}
    >
      {/* Shell trust env-bar: environment / RPC connection / current
          configured-address check / historical verified record as four
          separate axes (Phase 8.5.83) — never one merged verdict. */}
      <StatusStrip
        source={adapter.source}
        connection={connection.data}
        verification={verification.data}
        lastRefresh={lastRefresh}
        connectionLoading={connection.loading}
        verificationLoading={verification.loading}
        connectionError={connection.error?.message ?? null}
        verificationError={verification.error?.message ?? null}
        onOpenProof={route === 'proof' ? undefined : () => navigate('proof')}
      />
      {/* Demo banner — NOT shown on Developer Hub / Proof & Verification:
          those screens show the verified live record in both modes and
          carry their own banners saying so; the generic "every value on
          this screen is sample data" text would be false there. Also
          suppressed on the 404 screen, which loads no data at all. */}
      {adapter.source === 'demo' && route !== 'developer' && route !== 'proof' && route !== 'notfound' ? (
        <div className="banner demo" role="note">
          <span>
            <strong>DEMO ENVIRONMENT — sample data.</strong> The values on this screen are fixed
            samples for local UI development, not chain reads, and no RPC connection is attempted
            (see the axes above). Separately, a <em>historical</em> verified deployment record
            exists on {VERIFIED_DEPLOYMENT_RECORD.network} (chain{' '}
            {VERIFIED_DEPLOYMENT_RECORD.chainId}, commit {VERIFIED_DEPLOYMENT_RECORD.commitShort},
            VerifyDeployment {VERIFIED_DEPLOYMENT_RECORD.result} — see Proof &amp; Verification);
            that record is evidence about a past deployment and does not verify these sample
            values. Switch to the live environment in Settings (with configured contract
            addresses) to read the chain. The Developer Hub and Proof &amp; Verification screens
            show the verified record in both environments and are labelled as such.
          </span>
        </div>
      ) : null}
      {/* Live RPC banner only once the check has actually answered (or
          failed): while it is pending the env-bar says UNKNOWN /
          checking, and this banner must not pre-claim a disconnection. */}
      {adapter.source === 'live' &&
      !connection.loading &&
      (connection.error !== null ||
        (connection.data !== null && connection.data.status !== 'connected')) ? (
        <div className="banner danger" role="alert">
          <span>
            <strong>
              RPC {connection.data?.status === 'error' ? 'error' : 'not connected'}.
            </strong>{' '}
            {connection.data?.lastError ??
              connection.error?.message ??
              'The RPC endpoint did not answer.'}{' '}
            Current posture is NOT CONNECTED / UNKNOWN — panels below show UNKNOWN / error states
            rather than stale data, and the historical verified record above does not change
            that.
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
          {adapter.source === 'live' && hasLiveDefaultQuery ? (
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
      {route === 'ai' ? <ErrorBoundary screenName="AI Intelligence"><Suspense fallback={<SkeletonCard />}><AiIntelligence {...screenProps} /></Suspense></ErrorBoundary> : null}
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
        GasPass Dashboard. Read-only: no wallet, no
        transactions, no deployment. Environment (demo sample data / live chain reads), RPC
        connection, the current configured-address check, and the historical verified deployment
        record are shown as separate axes at the top of every screen and are never merged into
        one verdict; overall posture is never HEALTHY while any required input is unknown or
        disconnected. A verified deployment record exists on Atlantic (see Proof &amp;
        Verification). In the live environment the dashboard reads the
        configured Atlantic contracts over read-only RPC — LIVE labels
        appear only where a value was actually read, and an unreachable
        RPC shows NOT CONNECTED / UNKNOWN, never fake live data. Streams are OFF on the
        live deployment; D2 fallback events and detector alerts are unavailable live (no detector
        feed wired); R-23 remains OPEN and is disclosed, not hidden; MED-1 is an accepted bound
        (B-1:1) by owner decision; the QuotaEngine is advisory-only by owner decision and the
        fully-configured engine is not validated. ABIs are generated from{' '}
        <code>forge build</code> output (<code>npm run generate:abis</code>); never hand-written.
        Sponsorship rules: ARCHITECTURE.md §2.2; rejection codes: sdk/src/errors.ts.
        {/* Status definitions, reachable from every screen (Phase
            8.5.83). S3: also place TrustStateLegend in Settings /
            Security Center where status is explained in-page. */}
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
