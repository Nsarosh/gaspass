/** GasPass Dashboard — app shell.
 *
 * Wiring only: hash routing, adapter selection (demo/live), the shared
 * query bar, and the status strip + demo banner that appear on EVERY
 * screen. All chain reads happen behind `GasPassAdapter` (src/adapter.ts);
 * screens never touch viem or an RPC directly.
 *
 * Read-only by design: no wallet, no transactions, no deployment.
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
import { ToastProvider, useToast } from './components/ui';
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
import { Settings } from './screens/Settings';

const ROUTES: RouteId[] = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics', 'intelligence', 'optimizer', 'settings',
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
      {adapter.source === 'demo' ? (
        <div className="banner demo" role="note">
          <span>
            <strong>DEMO DATA.</strong> Every value on this screen is fixed sample data for local
            UI development — it is not live chain data and no deployment exists yet. Switch to
            live mode in Settings (with configured contract addresses) to read Atlantic.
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

      {/* Shared query bar — what the dashboard is inspecting */}
      {route !== 'settings' ? (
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

      {route === 'overview' ? <Overview {...screenProps} /> : null}
      {route === 'sponsorship' ? <Sponsorship {...screenProps} /> : null}
      {route === 'policies' ? <Policies {...screenProps} /> : null}
      {route === 'streams' ? <Streams {...screenProps} /> : null}
      {route === 'entitlements' ? <Entitlements {...screenProps} /> : null}
      {route === 'transactions' ? <TransactionExplorer {...screenProps} /> : null}
      {route === 'reservations' ? <Reservations {...screenProps} /> : null}
      {route === 'security' ? <SecurityCenter {...screenProps} /> : null}
      {route === 'trust' ? <Trust {...screenProps} /> : null}
      {route === 'analytics' ? <Analytics {...screenProps} /> : null}
      {route === 'intelligence' ? <SponsorIntelligence {...screenProps} /> : null}
      {route === 'optimizer' ? <PolicyOptimizer {...screenProps} /> : null}
      {route === 'settings' ? (
        <Settings
          dataSource={dataSource}
          onDataSource={switchDataSource}
          rpcOverride={rpcOverride}
          onRpcOverride={saveRpcOverride}
        />
      ) : null}

      <footer className="footer-note">
        GasPass Dashboard — local development build (Phase 7). Read-only: no wallet, no
        transactions, no deployment. Demo data is labeled DEMO. Atlantic compatibility is
        unverified — the dashboard never claims otherwise. ABIs are generated from{' '}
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
