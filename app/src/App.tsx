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
import { useCallback, useEffect, useMemo, useState } from 'react';
import { config } from './config';
import { DemoAdapter } from './adapters/demoAdapter';
import { LiveAdapter } from './adapters/liveAdapter';
import { parseQuery, DEMO_QUERY, EMPTY_QUERY, type Query } from './query';
import { useLoad } from './hooks';
import { useDashboardSettings, useTheme, ThemeProvider } from './theme';
import { Layout, type RouteId } from './components/Layout';
import { StatusStrip } from './components/StatusBar';
import { ToastProvider, useToast, ErrorBoundary } from './components/ui';
import { Overview } from './screens/Overview';
import { Sponsorship } from './screens/Sponsorship';
import { Policies } from './screens/Policies';
import { Streams } from './screens/Streams';
import { Entitlements } from './screens/Entitlements';
import { TransactionExplorer } from './screens/TransactionExplorer';
import { Reservations } from './screens/Reservations';
import { SecurityCenter } from './screens/SecurityCenter';
import { Trust } from './screens/Trust';
import { Analytics } from './screens/Analytics';
import { SponsorIntelligence } from './screens/SponsorIntelligence';
import { PolicyOptimizer } from './screens/PolicyOptimizer';
import { Accounting } from './screens/Accounting';
import { DeveloperHub } from './screens/DeveloperHub';
import { ProofVerification } from './screens/ProofVerification';
import { Settings } from './screens/Settings';

const ROUTES: RouteId[] = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics', 'intelligence', 'optimizer',
  'accounting', 'developer', 'proof', 'settings',
];

function routeFromHash(): RouteId {
  const raw = window.location.hash.replace(/^#\/?/, '') as RouteId;
  return ROUTES.includes(raw) ? raw : 'overview';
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
      {adapter.source === 'demo' && route !== 'developer' && route !== 'proof' ? (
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
      {route !== 'settings' && route !== 'developer' && route !== 'proof' ? (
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
            />
            {parsed.policyIdError ? <div className="inline-error">{parsed.policyIdError}</div> : null}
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
            />
            {parsed.userError ? <div className="inline-error">{parsed.userError}</div> : null}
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
            />
            {parsed.streamIdError ? <div className="inline-error">{parsed.streamIdError}</div> : null}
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
      {route === 'overview' ? <ErrorBoundary screenName="Overview"><Overview {...screenProps} /></ErrorBoundary> : null}
      {route === 'sponsorship' ? <ErrorBoundary screenName="Sponsorship"><Sponsorship {...screenProps} /></ErrorBoundary> : null}
      {route === 'policies' ? <ErrorBoundary screenName="Policy Engine"><Policies {...screenProps} /></ErrorBoundary> : null}
      {route === 'streams' ? <ErrorBoundary screenName="Stream Monitor"><Streams {...screenProps} /></ErrorBoundary> : null}
      {route === 'entitlements' ? <ErrorBoundary screenName="Entitlements"><Entitlements {...screenProps} /></ErrorBoundary> : null}
      {route === 'transactions' ? <ErrorBoundary screenName="Transaction Explorer"><TransactionExplorer {...screenProps} /></ErrorBoundary> : null}
      {route === 'reservations' ? <ErrorBoundary screenName="Reservation Monitor"><Reservations {...screenProps} /></ErrorBoundary> : null}
      {route === 'security' ? <ErrorBoundary screenName="Security Center"><SecurityCenter {...screenProps} /></ErrorBoundary> : null}
      {route === 'trust' ? <ErrorBoundary screenName="Trust & Reputation"><Trust {...screenProps} /></ErrorBoundary> : null}
      {route === 'analytics' ? <ErrorBoundary screenName="Analytics"><Analytics {...screenProps} /></ErrorBoundary> : null}
      {route === 'intelligence' ? <ErrorBoundary screenName="Sponsor Intelligence"><SponsorIntelligence {...screenProps} /></ErrorBoundary> : null}
      {route === 'optimizer' ? <ErrorBoundary screenName="Policy Optimizer"><PolicyOptimizer {...screenProps} /></ErrorBoundary> : null}
      {route === 'accounting' ? <ErrorBoundary screenName="Accounting Center"><Accounting {...screenProps} /></ErrorBoundary> : null}
      {route === 'developer' ? <ErrorBoundary screenName="Developer Hub"><DeveloperHub /></ErrorBoundary> : null}
      {route === 'proof' ? <ErrorBoundary screenName="Proof & Verification"><ProofVerification /></ErrorBoundary> : null}
      {route === 'settings' ? (
        <Settings
          dataSource={dataSource}
          onDataSource={switchDataSource}
          rpcOverride={rpcOverride}
          onRpcOverride={saveRpcOverride}
        />
      ) : null}

      <footer className="footer-note">
        GasPass Dashboard — local development build (Phase 8.5.79). Read-only: no wallet, no
        transactions, no deployment. Demo data is labeled DEMO. Atlantic compatibility is
        unverified and the live-adapter path was not exercised against Atlantic — the dashboard
        never claims otherwise. Streams are OFF on the live deployment; D2 fallback events and
        detector alerts are unavailable live (no detector feed wired); the fully-configured
        QuotaEngine is not validated (owner decision pending). ABIs are generated from{' '}
        <code>forge build</code> output (<code>npm run generate:abis</code>); never hand-written.
        Sponsorship rules: ARCHITECTURE.md §2.2; rejection codes: sdk/src/errors.ts.
      </footer>
    </Layout>
  );
}

export default function App() {
  useTheme(); // ensures theme context is consumed inside the provider tree
  return (
    <ThemeProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </ThemeProvider>
  );
}
