/** Screen — Sponsor Intelligence (Feature 4, Phase 8.5.78).
 *
 * Aggregated read-only sponsor view for one policy + one user: total
 * budget (used / reserved / remaining, per-policy and per-user
 * utilization), sponsorship history, rejected attempts, quota
 * violations, D2 fallback events, detector alerts, stream status, and
 * I1 accounting status (expectedDeposit vs EntryPoint deposit).
 *
 * Honesty rules, same as every other screen:
 * - History sections reuse the adapter's list methods, so without an
 *   indexer they render the unavailableReason as an explicit empty
 *   state — never invented rows.
 * - Detector alerts + observed fallback signals come from the SAME
 *   live detector feed as the AI Intelligence screen
 *   (src/detectorFeed.ts via loadLiveDetectorFeed: in-flight dedupe +
 *   cursor checkpoint shared, so this screen never issues a duplicate
 *   scan for the same refresh; singleton plus unit/proof paymasters
 *   when configured, registry, defender, EntryPoint over a bounded
 *   labelled window).
 *   Feed failure/empty window renders UNKNOWN with the reason — never
 *   invented rows, never zero-as-live. Detector-INFERRED D2 episodes
 *   still have no source and are not claimed; demo mode shows the
 *   adapter's labelled DEMO rows and never touches the network.
 * - Streams are OFF on the live deployment, so the stream panel
 *   honestly reports "disabled" when no stream is linked.
 * - I1 status is derived from the two deposit reads
 *   (FUNDING_DELTA 0.001 ether, FUNDING_HALT_BOUND 0.06 ether);
 *   a halt status never blocks anything on-chain — this dashboard is
 *   read-only and a dashboard failure must never compromise on-chain
 *   security. */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { config } from '../config';
import {
  deriveFeedAlerts,
  loadLiveDetectorFeed,
  type DetectorFeedResult,
  type FeedEvent,
} from '../detectorFeed';
import { NoQueryError, useLoad } from '../hooks';
import { formatTimestamp, formatWei, formatWeiShort } from '../format';
import { Badge, Card, CardHead, EmptyState, ErrorCard, ProgressBar, SkeletonCard, Tabs } from '../components/ui';
import { parseTabParam, tabHash } from '../tabDeepLink';
import { BudgetDonut } from '../components/charts';
import { ProvenanceLine } from '../components/TrustStatus';
import type { Provenance } from '../trust';
import type { ScreenProps } from './common';

/* Sponsor Inspector is a second-level lazy chunk inside this lazy
 * route: visitors who never open the tab never download it, and the
 * eager index chunk / stylesheet carry none of it (bundle budget). */
const SponsorInspector = lazy(() =>
  import('../components/SponsorInspector').then((m) => ({ default: m.SponsorInspector })),
);

const INTELLIGENCE_TABS = ['overview', 'inspector'] as const;
type IntelligenceTab = (typeof INTELLIGENCE_TABS)[number];

function tabFromHash(): IntelligenceTab {
  // #/inspector is the shareable alias for this tab (routeHash.ts).
  if (/^#\/+inspector\/?(\?|$)/i.test(window.location.hash)) return 'inspector';
  return parseTabParam(window.location.hash, INTELLIGENCE_TABS, 'overview');
}

function formatResidueGwei(residueWei: bigint): string {
  const gwei = residueWei / 1_000_000_000n;
  const sign = gwei > 0n ? '+' : gwei < 0n ? '−' : '';
  const abs = gwei < 0n ? -gwei : gwei;
  return `${sign}${abs.toString()} gwei`;
}

function FeedEventRows({ events }: { events: FeedEvent[] }) {
  return (
    <ul className="list-plain">
      {events.slice(0, 5).map((e) => (
        <li key={e.id}>
          <div className="row-flex">
            <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>
              {e.severity.toUpperCase()}
            </Badge>
            <strong style={{ fontSize: 13 }}>{e.name}</strong>
            <span className="spacer" />
            <span className="muted num" style={{ fontSize: 12 }}>
              {e.timestamp !== null ? formatTimestamp(e.timestamp) : `block ${e.blockNumber.toString()}`}
            </span>
          </div>
          <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>
            {e.contractLabel} · <span className="num">{e.emitter.slice(0, 10)}…</span>
            {e.txHash ? <> · tx <span className="num">{e.txHash.slice(0, 18)}…</span></> : ' · tx UNKNOWN'}
            {e.detail ? ` — ${e.detail}` : ''}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SponsorIntelligence({ adapter, query, refreshTick }: ScreenProps) {
  const [tab, setTab] = useState<IntelligenceTab>(tabFromHash);
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const selectTab = (next: IntelligenceTab) => {
    setTab(next);
    window.history.replaceState(null, '', tabHash('intelligence', next));
  };
  const [historyFilter, setHistoryFilter] = useState<'all' | 'included' | 'rejected'>('all');
  const sessionProv: Provenance =
    adapter.source === 'demo'
      ? { kind: 'demo', detail: 'sample sponsor data — not observed on any chain' }
      : { kind: 'onchain', detail: 'adapter reads this refresh' };
  const intel = useLoad(
    () =>
      tab === 'overview' && query.policyId && query.user
        ? adapter.getSponsorIntelligence(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick, tab],
  );

  // Live detector feed — shared with AI Intelligence (same
  // loadLiveDetectorFeed in-flight dedupe + cursor checkpoint, so
  // navigating between the two screens does not rescan a window the
  // cursor already covers). Gated on a query like the intel read so
  // an idle screen issues no RPC; demo never touches the network.
  // Feed state is independent: a feed failure must not blank the
  // budget/I1 panels, and vice versa.
  const hasQuery = tab === 'overview' && Boolean(query.policyId && query.user);
  const feed = useLoad<DetectorFeedResult | null>(
    () =>
      adapter.source === 'live' && hasQuery
        ? loadLiveDetectorFeed(adapter.rpcUrl ? { ...config, rpcUrl: adapter.rpcUrl } : config)
        : Promise.resolve(null),
    [adapter, hasQuery, refreshTick],
  );
  const feedAlerts = useMemo(() => deriveFeedAlerts(feed.data), [feed.data]);
  const feedWindowNote = feed.data?.window
    ? `blocks ${feed.data.window.fromBlock.toString()}–${feed.data.window.toBlock.toString()} · ${feed.data.contracts.map((c) => c.label).join(', ')}`
    : null;

  const i1Tone = useMemo(() => {
    if (!intel.data) return 'neutral' as const;
    return intel.data.i1.status === 'healthy'
      ? 'success' as const
      : intel.data.i1.status === 'attention'
        ? 'warning' as const
        : 'danger' as const;
  }, [intel.data]);

  const i1Note = useMemo(() => {
    if (!intel.data) return '';
    const { direction, status } = intel.data.i1;
    const dir =
      direction === 'exact'
        ? 'Ledger and deposit agree exactly.'
        : direction === 'unaccounted-outflow'
          ? 'The ledger expects more than the deposit holds — unaccounted outflow.'
          : 'The deposit holds more than the ledger expects — unattributed surplus (e.g. a direct deposit bypassed the mediated ledger).';
    const bound =
      status === 'healthy'
        ? 'Inside the 0.001-ether tolerance (FUNDING_DELTA).'
        : status === 'attention'
          ? 'Outside tolerance but inside the 0.06-ether halt bound (FUNDING_HALT_BOUND) — the ledger is drifting; investigate before topping up.'
          : 'Beyond the 0.06-ether halt bound (FUNDING_HALT_BOUND) — the paymaster halts funding at this magnitude; reconcile the ledger before trusting sponsorship.';
    return `${dir} ${bound}`;
  }, [intel.data]);

  const streamNote = useMemo(() => {
    if (!intel.data) return '';
    switch (intel.data.stream.mode) {
      case 'disabled':
        return 'No stream is linked to the queried user — streams are OFF on the live deployment, so sponsorship settles from base quota only.';
      case 'not-started':
        return 'Stream linked but not yet started.';
      case 'accruing':
        return 'Stream is accruing quota for the queried user.';
      case 'paused':
        return 'Stream is paused — sponsored ops fall back to base quota (D2 fallback) while paused.';
      case 'ended':
        return 'Stream ended — sponsored ops fall back to base quota (D2 fallback).';
      case 'cancelled':
        return 'Stream cancelled — sponsored ops fall back to base quota (D2 fallback).';
    }
  }, [intel.data]);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>{tab === 'inspector' ? 'Sponsor Inspector' : 'Sponsor Intelligence'}</h1>
        <p>{tab === 'inspector'
          ? 'Paste a native sponsor address: live verdict, named decline, or honest UNKNOWN — read-only.'
          : 'Budget, utilization, history, rejections, streams, and I1 accounting — read-only.'}</p>
      </div>

      <Tabs
        tabs={[
          { id: 'overview', label: 'Sponsor Intelligence' },
          { id: 'inspector', label: 'Sponsor Inspector' },
        ]}
        value={tab}
        onChange={selectTab}
        ariaLabel="Sponsor Intelligence sections"
        idPrefix="intelligence"
      />

      {tab === 'inspector' ? (
        <div role="tabpanel" id="intelligence-panel-inspector" aria-labelledby="intelligence-tab-inspector" tabIndex={0}>
          <Suspense fallback={<SkeletonCard />}>
            <SponsorInspector source={adapter.source} rpcUrl={adapter.rpcUrl} refreshTick={refreshTick} />
          </Suspense>
        </div>
      ) : (
      <div role="tabpanel" id="intelligence-panel-overview" aria-labelledby="intelligence-tab-overview" tabIndex={0}>

      {intel.loading ? (
        <div className="grid cols-4">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
      ) : intel.error ? (
        <ErrorCard error={intel.error} onRetry={intel.reload} />
      ) : intel.data ? (
        <>
          {/* Hero — budget utilization */}
          <Card hero>
            <div className="grid cols-2" style={{ alignItems: 'center' }}>
              <div>
                <div className="stat-label">Sponsor budget — available to queried user</div>
                <div className="stat-value hero num">
                  {intel.data.budget.unlimited ? 'Unlimited' : formatWei(intel.data.budget.available)}
                </div>
                <div className="stat-sub">
                  {intel.data.budget.unlimited
                    ? 'This policy sets no global budget cap (sponsorBudget = 0).'
                    : `of ${formatWei(intel.data.budget.total)} total · ${formatWei(intel.data.budget.spent)} spent · ${formatWei(intel.data.budget.reservedForQueriedUser)} reserved for the queried user`}
                </div>
                {intel.data.utilizationPct !== null ? (
                  <div style={{ marginTop: 14 }}>
                    <ProgressBar
                      value={intel.data.utilizationPct}
                      tone={intel.data.utilizationPct > 90 ? 'danger' : intel.data.utilizationPct > 70 ? 'warning' : 'success'}
                    />
                    <div className="stat-sub" style={{ marginTop: 6 }}>
                      {intel.data.utilizationPct.toFixed(1)}% of the sponsor budget spent
                    </div>
                  </div>
                ) : null}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <BudgetDonut total={intel.data.budget.total} spent={intel.data.budget.spent} provenance={sessionProv} />
              </div>
            </div>
          </Card>

          <div className="kv-grid section-gap" role="group" aria-label="Budget and quota figures">
            <div className="kv-cell"><div className="kv-label">Total budget</div><div className="kv-value num">{intel.data.budget.unlimited ? 'Unlimited' : formatWeiShort(intel.data.budget.total)}</div><div className="kv-sub">Policy sponsorBudget</div><ProvenanceLine provenance={sessionProv} /></div>
            <div className="kv-cell"><div className="kv-label">Spent (this policy)</div><div className="kv-value num">{formatWeiShort(intel.data.budget.spent)}</div><div className="kv-sub">All policies: {formatWeiShort(intel.data.budget.totalSpentAllPolicies)}</div><ProvenanceLine provenance={sessionProv} /></div>
            <div className="kv-cell"><div className="kv-label">Spent (queried user)</div><div className="kv-value num">{formatWeiShort(intel.data.quota.userSpent)}</div><div className="kv-sub">{intel.data.quota.userTxCount.toString()} sponsored tx(s) by this user</div><ProvenanceLine provenance={sessionProv} /></div>
            <div className="kv-cell"><div className="kv-label">Rejected attempts</div><div className="kv-value num">{intel.data.rejectedAttempts.unavailableReason ? '—' : String(intel.data.rejectedAttempts.items.length)}</div><div className="kv-sub">{intel.data.rejectedAttempts.unavailableReason ? 'History unavailable — no indexer' : 'In the available history window'}</div><ProvenanceLine provenance={intel.data.rejectedAttempts.unavailableReason ? { kind: 'unavailable', reason: 'no indexer for live history' } : sessionProv} /></div>
          </div>

          <div className="grid cols-2 section-gap">
            {/* I1 accounting */}
            <Card>
              <CardHead
                title="I1 accounting status"
                sub="expectedDeposit() vs EntryPoint deposit (wei-exact)"
                right={<Badge tone={i1Tone}>{intel.data.i1.status.toUpperCase()}</Badge>}
              />
              <p className="secondary" style={{ marginTop: 10, fontSize: 13.5 }}>{i1Note}</p>
              <div className="divider" />
              <dl className="kv">
                <dt>Expected deposit</dt><dd className="num">{formatWei(intel.data.i1.expectedDeposit)}</dd>
                <dt>Actual deposit</dt><dd className="num">{formatWei(intel.data.i1.actualDeposit)}</dd>
                <dt>Residue (E_p − D_live)</dt><dd className="num">{formatResidueGwei(intel.data.i1.residueWei)} · {formatWei(intel.data.i1.absResidueWei)}</dd>
                <dt>Direction</dt><dd>{intel.data.i1.direction}</dd>
                <dt>Tolerance / halt bound</dt><dd className="num">0.001 / 0.06 PHRS</dd>
              </dl>
              <ProvenanceLine provenance={sessionProv} />
            </Card>

            {/* Stream status */}
            <Card>
              <CardHead
                title="Stream status"
                sub="Time-based quota stream for the queried user"
                right={<Badge tone={intel.data.stream.mode === 'accruing' ? 'success' : intel.data.stream.mode === 'disabled' ? 'neutral' : 'warning'}>{intel.data.stream.mode.toUpperCase()}</Badge>}
              />
              <p className="secondary" style={{ marginTop: 10, fontSize: 13.5 }}>{streamNote}</p>
              <div className="divider" />
              <dl className="kv">
                <dt>Stream ID</dt><dd className="num">{intel.data.stream.streamId ?? '— (none linked)'}</dd>
                <dt>Accrued quota</dt><dd className="num">{formatWei(intel.data.stream.accruedQuota)}</dd>
                <dt>Daily spent (user)</dt><dd className="num">{formatWei(intel.data.quota.dailySpent)} · {intel.data.quota.dailyTxCount.toString()} tx(s)</dd>
                <dt>Remaining quota (user)</dt><dd className="num">{intel.data.quota.baseUnlimited ? 'Unlimited' : formatWei(intel.data.quota.combinedRemaining)}</dd>
              </dl>
              <ProvenanceLine provenance={intel.data.stream.mode === 'disabled' ? { kind: 'unavailable', reason: 'streams OFF on the live deployment — no stream controller' } : sessionProv} />
            </Card>
          </div>

          {/* Defender */}
          <Card className="section-gap">
            <CardHead title="Defender" sub="SelfDefendingController — spend protection for this paymaster" />
            {intel.data.defender === null ? (
              <EmptyState title="No defender configured" body="This paymaster has no defender contract, so no spend-rate, circuit-breaker, or halt status exists. Sponsorship runs without defender protection." />
            ) : (
              <>
                <div className="kv-grid">
                  <div className="kv-cell"><div className="kv-label">Halted</div><div className="kv-value">{intel.data.defender.halted ? 'Yes' : 'No'}</div><div className="kv-sub">{intel.data.defender.halted ? 'Global pause or circuit breaker tripped' : 'Not halted'}</div></div>
                  <div className="kv-cell"><div className="kv-label">Circuit breaker</div><div className="kv-value">{intel.data.defender.circuitBreakerTripped ? 'Tripped' : 'OK'}</div><div className="kv-sub">{intel.data.defender.circuitBreakerReason || 'Never tripped'}</div></div>
                  <div className="kv-cell"><div className="kv-label">Spend rate threshold</div><div className="kv-value num">{formatWeiShort(intel.data.defender.spendRateThreshold)}</div><div className="kv-sub">per second · window {intel.data.defender.spendRateWindow.toString()}s</div></div>
                  <div className="kv-cell"><div className="kv-label">Total spent (defender)</div><div className="kv-value num">{formatWeiShort(intel.data.defender.totalSpent)}</div><div className="kv-sub">Global cap: {intel.data.defender.globalSpendCap === 0n ? 'unlimited' : formatWeiShort(intel.data.defender.globalSpendCap)}</div></div>
                </div>
                <ProvenanceLine provenance={sessionProv} />
              </>
            )}
          </Card>

          {/* Sponsorship history */}
          <Card className="section-gap">
            <CardHead title="Sponsorship history" sub="UserOperations sponsored under this policy" />
            {intel.data.history.unavailableReason ? (
              <>
                <EmptyState title="No sponsorship history available" body={intel.data.history.unavailableReason} />
                <ProvenanceLine provenance={{ kind: 'unavailable', reason: 'no indexer for live history' }} />
              </>
            ) : intel.data.history.items.length === 0 ? (
              <EmptyState title="No sponsored UserOperations" body="No UserOperations are recorded for this policy in the available window." />
            ) : (
              <>
              <div className="field" style={{ maxWidth: 260, marginBottom: 10 }}>
                <select className="input" value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value as typeof historyFilter)} aria-label="Filter sponsorship history by status">
                  <option value="all">All statuses</option>
                  <option value="included">Included only</option>
                  <option value="rejected">Rejected only</option>
                </select>
              </div>
              {(() => {
                const filteredHistory = intel.data.history.items.filter(
                  (t) => historyFilter === 'all' || (historyFilter === 'included' ? t.status === 'included' : t.status !== 'included'),
                );
                return (
                  <>
                    <p className="secondary text-125" role="status">
                      {filteredHistory.length} of {intel.data.history.items.length} history row(s) match
                      {filteredHistory.length > 5 ? ' — showing the first 5' : ''}.
                    </p>
                    {filteredHistory.length === 0 ? (
                      <EmptyState
                        title="No history rows match this filter"
                        body="No sponsorship in the loaded history has this status. Pick a different status filter — an empty result is not evidence that nothing happened outside the loaded window."
                      />
                    ) : null}
                  </>
                );
              })()}
              <ul className="list-plain">
                {intel.data.history.items
                  .filter((t) => historyFilter === 'all' || (historyFilter === 'included' ? t.status === 'included' : t.status !== 'included'))
                  .slice(0, 5).map((t) => (
                  <li key={t.userOpHash}>
                    <div className="row-flex">
                      <Badge tone={t.status === 'included' ? 'success' : t.status === 'rejected-preflight' ? 'warning' : 'danger'}>
                        {t.status.toUpperCase()}
                      </Badge>
                      <strong className="num" style={{ fontSize: 13 }}>{t.userOpHash.slice(0, 18)}…</strong>
                      <span className="spacer" />
                      <span className="muted num" style={{ fontSize: 12 }}>{formatTimestamp(t.timestamp)}</span>
                    </div>
                    <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>
                      Sponsor cost {formatWei(t.totalCostWei)}
                      {t.rejectionCode ? ` · ${t.rejectionCode}` : ''}
                      {t.rejectionReason ? ` — ${t.rejectionReason}` : ''}
                    </div>
                  </li>
                ))}
              </ul>
              <ProvenanceLine provenance={sessionProv} />
              </>
            )}
          </Card>

          <div className="grid cols-2 section-gap">
            {/* Rejected attempts */}
            <Card>
              <CardHead title="Rejected sponsorship attempts" sub="Refused preflight or reverted on-chain" />
              {intel.data.rejectedAttempts.unavailableReason ? (
                <EmptyState title="No rejection history available" body={intel.data.rejectedAttempts.unavailableReason} />
              ) : intel.data.rejectedAttempts.items.length === 0 ? (
                <EmptyState title="No rejected attempts" body="No rejected sponsorship attempts in the available history window." />
              ) : (
                <ul className="list-plain">
                  {intel.data.rejectedAttempts.items.slice(0, 5).map((t) => (
                    <li key={t.userOpHash}>
                      <div className="row-flex">
                        <Badge tone={t.status === 'rejected-preflight' ? 'warning' : 'danger'}>{t.status.toUpperCase()}</Badge>
                        <strong className="num" style={{ fontSize: 13 }}>{t.userOpHash.slice(0, 18)}…</strong>
                        <span className="spacer" />
                        <span className="muted num" style={{ fontSize: 12 }}>{formatTimestamp(t.timestamp)}</span>
                      </div>
                      <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>
                        {t.rejectionCode ? <><Badge tone="neutral">{t.rejectionCode}</Badge> </> : null}
                        {t.rejectionReason ?? 'No reason recorded.'}
                        {t.status === 'rejected-onchain' ? ` Sponsor charged ${formatWei(t.totalCostWei)}.` : ' Sponsor charged 0.'}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Quota violations */}
            <Card>
              <CardHead title="Quota violation events" sub="Quota / budget rejections (QUOTA_EXCEEDED, DAILY_SPEND_EXCEEDED, …)" />
              {intel.data.quotaViolations.unavailableReason ? (
                <EmptyState title="No quota-violation history available" body={intel.data.quotaViolations.unavailableReason} />
              ) : intel.data.quotaViolations.items.length === 0 ? (
                <EmptyState title="No quota violations" body="No quota- or budget-violation events in the available window." />
              ) : (
                <ul className="list-plain">
                  {intel.data.quotaViolations.items.slice(0, 5).map((e) => (
                    <li key={e.id}>
                      <div className="row-flex">
                        <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>{e.severity.toUpperCase()}</Badge>
                        <strong style={{ fontSize: 13 }}>{e.title}</strong>
                        <span className="spacer" />
                        <span className="muted num" style={{ fontSize: 12 }}>{formatTimestamp(e.timestamp)}</span>
                      </div>
                      <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>{e.detail}</div>
                      {e.rejectionCode ? <div style={{ marginTop: 5 }}><Badge tone="neutral">{e.rejectionCode}</Badge></div> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            {/* Observed fallback signals (live feed) / DEMO rows */}
            <Card>
              <CardHead
                title="Fallback signals"
                sub={adapter.source === 'live'
                  ? 'Observed fallback-kind events from the live detector feed — not detector-inferred D2 episodes'
                  : 'Stream fell back to base quota (DEMO sample episodes)'}
                right={adapter.source === 'live' ? (
                  <Badge tone={feed.data?.status === 'live' ? 'success' : 'neutral'}>
                    {feed.loading ? 'SCANNING' : feed.data?.status === 'live' ? 'LIVE FEED' : 'UNKNOWN'}
                  </Badge>
                ) : undefined}
              />
              {adapter.source === 'demo' ? (
                intel.data.fallbackEvents.unavailableReason ? (
                  <EmptyState title="No fallback history available" body={intel.data.fallbackEvents.unavailableReason} />
                ) : intel.data.fallbackEvents.items.length === 0 ? (
                  <EmptyState title="No fallback episodes" body="No D2 fallback episodes in the available window." />
                ) : (
                  <ul className="list-plain">
                    {intel.data.fallbackEvents.items.slice(0, 5).map((e) => (
                      <li key={e.id}>
                        <div className="row-flex">
                          <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>{e.severity.toUpperCase()}</Badge>
                          <strong style={{ fontSize: 13 }}>{e.title}</strong>
                          <span className="spacer" />
                          <span className="muted num" style={{ fontSize: 12 }}>{formatTimestamp(e.timestamp)}</span>
                        </div>
                        <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>{e.detail}</div>
                      </li>
                    ))}
                  </ul>
                )
              ) : feed.loading ? (
                <p className="secondary" role="status" style={{ fontSize: 13.5, marginTop: 10 }}>
                  Scanning the bounded detector-feed window (read-only)…
                </p>
              ) : feed.error ? (
                <>
                  <EmptyState title="Detector feed UNKNOWN" body={`Feed load failed: ${feed.error.message}. No fallback claim is made.`} />
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: 'detector feed load failed — UNKNOWN, never simulated as live' }} />
                </>
              ) : !feed.data || feed.data.status !== 'live' ? (
                <>
                  <EmptyState
                    title="Detector feed UNKNOWN"
                    body={feed.data?.unavailableReason ?? 'Feed not loaded — no fallback claim is made.'}
                  />
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: feed.data?.unavailableReason ?? 'detector feed not loaded' }} />
                </>
              ) : feedAlerts.fallback.length === 0 ? (
                <>
                  <EmptyState
                    title="No observed fallback signals"
                    body={`No fallback-kind events observed in the scanned window (${feedWindowNote}). That is an observed empty window, not a zero-risk claim; detector-inferred D2 episodes remain unavailable.`}
                  />
                  <ProvenanceLine provenance={{ kind: 'onchain', detail: `detector feed scan, ${feedWindowNote}` }} />
                </>
              ) : (
                <>
                  <FeedEventRows events={feedAlerts.fallback} />
                  <ProvenanceLine provenance={{ kind: 'onchain', detail: `detector feed scan, ${feedWindowNote}` }} />
                </>
              )}
            </Card>

            {/* Detector alerts (live feed) / DEMO rows */}
            <Card>
              <CardHead
                title="Detector alerts"
                sub={adapter.source === 'live'
                  ? 'Warning/critical events observed by the live detector feed (shared with AI Intelligence)'
                  : 'gaspass_monitor verdicts and storm alerts (DEMO samples)'}
                right={adapter.source === 'live' ? (
                  <Badge tone={feed.data?.status === 'live' ? 'success' : 'neutral'}>
                    {feed.loading ? 'SCANNING' : feed.data?.status === 'live' ? 'LIVE FEED' : 'UNKNOWN'}
                  </Badge>
                ) : undefined}
              />
              {adapter.source === 'demo' ? (
                intel.data.detectorAlerts.unavailableReason ? (
                  <EmptyState title="No detector feed connected" body={intel.data.detectorAlerts.unavailableReason} />
                ) : intel.data.detectorAlerts.items.length === 0 ? (
                  <EmptyState title="No detector alerts" body="The detector reported no alerts in the available window." />
                ) : (
                  <ul className="list-plain">
                    {intel.data.detectorAlerts.items.slice(0, 5).map((a) => (
                      <li key={a.id}>
                        <div className="row-flex">
                          <Badge tone={a.severity === 'critical' ? 'danger' : a.severity === 'warning' ? 'warning' : 'info'}>{a.severity.toUpperCase()}</Badge>
                          <strong style={{ fontSize: 13 }}>{a.title}</strong>
                          <span className="spacer" />
                          <span className="muted num" style={{ fontSize: 12 }}>{formatTimestamp(a.timestamp)}</span>
                        </div>
                        <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>{a.detail}</div>
                        <div style={{ marginTop: 5 }}><Badge tone="neutral">{a.type}</Badge></div>
                      </li>
                    ))}
                  </ul>
                )
              ) : feed.loading ? (
                <p className="secondary" role="status" style={{ fontSize: 13.5, marginTop: 10 }}>
                  Scanning the bounded detector-feed window (read-only)…
                </p>
              ) : feed.error ? (
                <>
                  <EmptyState title="Detector feed UNKNOWN" body={`Feed load failed: ${feed.error.message}. No alert claim is made.`} />
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: 'detector feed load failed — UNKNOWN, never simulated as live' }} />
                </>
              ) : !feed.data || feed.data.status !== 'live' ? (
                <>
                  <EmptyState
                    title="Detector feed UNKNOWN"
                    body={feed.data?.unavailableReason ?? 'Feed not loaded — no alert claim is made.'}
                  />
                  {feed.data && feed.data.partialErrors.length > 0 ? (
                    <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                      Partial gaps: {feed.data.partialErrors.join('; ')}.
                    </p>
                  ) : null}
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: feed.data?.unavailableReason ?? 'detector feed not loaded' }} />
                </>
              ) : feedAlerts.alerts.length === 0 ? (
                <>
                  <EmptyState
                    title="No warning/critical events observed"
                    body={`The scanned window (${feedWindowNote}) held ${feed.data.counts.total} event(s), none warning/critical. An observed quiet window is not presented as zero risk.`}
                  />
                  {feed.data.partialErrors.length > 0 ? (
                    <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                      Partial gaps (named, not hidden): {feed.data.partialErrors.join('; ')}.
                    </p>
                  ) : null}
                  <ProvenanceLine provenance={{ kind: 'onchain', detail: `detector feed scan, ${feedWindowNote}` }} />
                </>
              ) : (
                <>
                  <FeedEventRows events={feedAlerts.alerts} />
                  {feed.data.partialErrors.length > 0 ? (
                    <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                      Partial gaps (named, not hidden): {feed.data.partialErrors.join('; ')}.
                    </p>
                  ) : null}
                  <ProvenanceLine provenance={{ kind: 'onchain', detail: `detector feed scan, ${feedWindowNote}` }} />
                </>
              )}
            </Card>
          </div>

          <p className="secondary" style={{ fontSize: 12.5 }}>
            Transaction evidence: every history row above is a UserOperation the dashboard can
            look up by hash in the Transaction Explorer (EntryPoint UserOperationEvent +
            paymaster SpendSettled logs). This screen is read-only — it never submits,
            signs, or spends anything, and a failure here never affects on-chain security.
          </p>
        </>
      ) : null}
      </div>
      )}
    </div>
  );
}
