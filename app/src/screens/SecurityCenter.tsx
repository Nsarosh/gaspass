/** Screen G — Security Center, with Screen H — Attack Replay Center
 * (Phase 8.5.79 rework, Sergeant 2).
 *
 * Tabs:
 * - Overview: enterprise security-operations dashboard — security
 *   posture, monitor snapshot (HEALTHY, storm 1/10, UOE 2, PostOp 0),
 *   defender + spend-rate/failure-rate reads, detector alerts, D2
 *   fallback events, R-23 protection evidence, F-S1-1 halt status,
 *   monitor heartbeat / last synchronization, system health, and a
 *   filterable activity table with a transaction detail drawer.
 *   Security posture is NEVER "Operational" while the state is unknown,
 *   and a detected event is NEVER called malicious without evidence.
 * - Rejection reference: all 35 typed rejection reasons (sdk/src/errors.ts
 *   GasPassErrorCode) in the 7 brief categories, searchable + filterable,
 *   plus the UNKNOWN_ERROR fallback listed separately. Contract errors
 *   per code come from Sergeant 2's `rejections-reconciliation.ts`.
 * - Events: security event timeline.
 * - Attack replay: Sergeant 2's `AttackReplay` component (animated,
 *   step-through SIMULATIONS — local evaluations of the documented
 *   validation rules, never on-chain proof). Reused, not rebuilt.
 *
 * HONESTY RULES for this screen:
 * - The monitor panel is a POINT-IN-TIME SNAPSHOT (Phase 8.5.76,
 *   pinned block 34,357,252, 2026-12-11 ~04:04 Dhaka), NOT a live
 *   feed: no detector feed is wired into the dashboard, there is no
 *   webhook endpoint, and the daemon run was bounded (~15 min). The
 *   snapshot is labelled with its age on every render.
 * - D2 fallback events + detector alerts are UNAVAILABLE live (no
 *   detector feed, no dedicated fallback event). The reason is shown,
 *   never invented rows. Demo mode shows labelled DEMO rows.
 * - The live activity table contains ONLY the three live UserOps
 *   (op1–op3). No other "attacks" or "detections" are claimed.
 * - R-23 stays OPEN; F-S1-1 is PROVEN by test; fail-closed accepted by owner decision
 *   pending and no live halt event. Both are shown as evidence, not
 *   as a clean bill of health. */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWeiShort, shortAddress } from '../format';
import { REJECTION_CATEGORIES, REJECTION_REASONS, REJECTION_REASON_COUNT, type RejectionCategory } from '../rejections';
import { contractErrorsFor } from '../rejections-reconciliation';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard, Stat, Tabs } from '../components/ui';
import { CircularGauge } from '../components/charts';
import { ActivityTimeline, GasPassNetworkDiagram, SnapshotBanner } from '../components/visualizations';
import {
  LIVE_ADDRESSES,
  LIVE_OPS,
  MONITOR_SNAPSHOT,
  OPEN_LIMITATIONS,
  explorerTxUrl,
  formatGwei,
  opAccounting,
} from '../data/liveEvidence';
import { AttackReplay } from './AttackReplay';
import type { ScreenProps } from './common';

type Tab = 'overview' | 'reference' | 'events' | 'replay';
type SeverityFilter = 'all' | 'info' | 'warning' | 'critical';

interface ActivityRow {
  id: string;
  timestamp: bigint;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  source: 'live-op' | 'adapter-event';
  txHash?: string;
  block?: number;
  rejectionCode?: string;
}

const SEVERITY_TONE: Record<ActivityRow['severity'], 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand' | 'demo'> = {
  info: 'info',
  warning: 'warning',
  critical: 'danger',
};

export function SecurityCenter({ adapter, query, refreshTick }: ScreenProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const [refSearch, setRefSearch] = useState('');
  const [refCategory, setRefCategory] = useState<'all' | RejectionCategory>('all');
  const [sevFilter, setSevFilter] = useState<SeverityFilter>('all');
  const [actSearch, setActSearch] = useState('');
  const [selected, setSelected] = useState<ActivityRow | null>(null);

  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);
  const defender = useLoad(() => adapter.getDefenderStatus(), [adapter, refreshTick]);
  const events = useLoad(
    () => (query.policyId ? adapter.listSecurityEvents(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const spendRate = useLoad(() => adapter.getSpendRate(3600n), [adapter, refreshTick]);
  const failureRate = useLoad(
    () => (query.policyId ? adapter.getFailureRate(query.policyId, 3600n) : Promise.reject(new NoQueryError('Enter a valid policy ID above to read the failure rate.'))),
    [adapter, query.policyId, refreshTick],
  );
  const intelligence = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getSponsorIntelligence(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above to read detector alerts and fallback events.')),
    [adapter, query.policyId, query.user, refreshTick],
  );

  const counts = useMemo(() => {
    const items = events.data?.items ?? [];
    return {
      rejections: items.filter((e) => e.kind === 'rejection').length,
      critical: items.filter((e) => e.severity === 'critical').length,
      authFailures: items.filter((e) => e.kind === 'authorization').length,
      circuitBreaker: items.filter((e) => e.kind === 'circuit-breaker').length,
    };
  }, [events.data]);

  const posture = useMemo(() => {
    if (adapter.source === 'demo') return { tone: 'neutral' as const, label: 'UNKNOWN', note: 'Demo data — security state is not verified against any chain.' };
    if (!verification.data?.verified) return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Deployment unverified — posture cannot be confirmed.' };
    if (defender.data?.halted || paymaster.data?.paused) return { tone: 'warning' as const, label: 'PAUSED', note: 'Paymaster paused or defender halted — sponsorship is refused.' };
    if (counts.critical > 0) return { tone: 'danger' as const, label: 'AT RISK', note: `${counts.critical} critical event(s) in the recent window.` };
    if (paymaster.data?.isLive) return { tone: 'success' as const, label: 'OPERATIONAL', note: 'Live, verified, no critical events in the recent window. R-23 is OPEN and monitoring is a snapshot, not a live feed — see below.' };
    return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Paymaster does not report live.' };
  }, [adapter.source, verification.data, defender.data, paymaster.data, counts.critical]);

  const refFiltered = useMemo(() => {
    const q = refSearch.trim().toLowerCase();
    return REJECTION_REASONS.filter((r) => {
      if (refCategory !== 'all' && r.category !== refCategory) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        contractErrorsFor(r.code).some((e) => e.toLowerCase().includes(q))
      );
    });
  }, [refSearch, refCategory]);

  /** Filterable activity: live mode shows ONLY the three live UserOps
   *  (the complete live activity record); demo mode shows the adapter's
   *  labelled DEMO events. Nothing else is ever listed as activity. */
  const activityRows: ActivityRow[] = useMemo(() => {
    if (adapter.source === 'demo') {
      return (events.data?.items ?? []).map((e) => ({
        id: e.id,
        timestamp: e.timestamp,
        severity: e.severity,
        title: e.title,
        detail: e.detail,
        source: 'adapter-event' as const,
        rejectionCode: e.rejectionCode,
      }));
    }
    return LIVE_OPS.map((op) => ({
      id: op.tag,
      // No on-chain timestamp is recorded in the evidence artifacts;
      // the block number is the ordering key — the detail drawer says so.
      timestamp: BigInt(op.handleOpsTx.block),
      severity: op.handleOpsTx.status === 1 ? ('info' as const) : ('critical' as const),
      title: `${op.tag} — ${op.handleOpsTx.status === 1 ? 'sponsored UserOp succeeded' : 'bundle tx reverted (AA95 out of gas)'}`,
      detail: op.outcome,
      source: 'live-op' as const,
      txHash: op.handleOpsTx.hash,
      block: op.handleOpsTx.block,
    }));
  }, [adapter.source, events.data]);

  const filteredActivity = useMemo(() => {
    const q = actSearch.trim().toLowerCase();
    return activityRows.filter((r) => {
      if (sevFilter !== 'all' && r.severity !== sevFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        (r.txHash ?? '').toLowerCase().includes(q) ||
        (r.rejectionCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [activityRows, sevFilter, actSearch]);

  const selectedOp = selected?.source === 'live-op' ? LIVE_OPS.find((o) => o.tag === selected.id) ?? null : null;

  const storm = MONITOR_SNAPSHOT.storm;

  return (
    <div>
      <div className="page-head">
        <h1>Security Center</h1>
        <p>Security operations: monitor snapshot, defender, detector alerts, fallback events, and attack replay.</p>
      </div>

      <Tabs
        ariaLabel="Security Center sections"
        idPrefix="security"
        tabs={([
          ['overview', 'Overview'],
          ['reference', `Rejection reference (${REJECTION_REASON_COUNT})`],
          ['events', 'Event timeline'],
          ['replay', 'Attack Replay Center'],
        ] as [Tab, string][]).map(([id, tabLabel]) => ({ id, label: tabLabel }))}
        value={tab}
        onChange={setTab}
      />

      {tab === 'overview' ? (
        <div role="tabpanel" id="security-panel-overview" aria-labelledby="security-tab-overview" tabIndex={0}>
        <>
          <SnapshotBanner title="Monitor snapshot — not a live feed">
            The monitor figures below are the last verified snapshot from Phase 8.5.76 (pinned block{' '}
            {MONITOR_SNAPSHOT.pinnedBlock.toLocaleString('en-US')}, 2026-12-11 ~04:04 Dhaka). No detector
            feed is wired into this dashboard, so nothing here refreshes live — the snapshot is shown
            with its age instead of pretending to be current monitoring.
          </SnapshotBanner>

          <div className="grid cols-4 section-gap">
            <Card>
              <Stat label="Monitor verdict" value={MONITOR_SNAPSHOT.verdict} sub={`Snapshot · block ${MONITOR_SNAPSHOT.pinnedBlock.toLocaleString('en-US')}${MONITOR_SNAPSHOT.attention ? ' · attention flag set (see below)' : ''}`} />
            </Card>
            <Card>
              <Stat label="Fallback storm" value={`${storm.count}/${storm.threshold}`} sub={storm.detected ? 'Storm detected' : 'No storm detected · alerting off in the final run'} />
            </Card>
            <Card>
              <Stat label="UserOperationEvents" value={String(MONITOR_SNAPSHOT.uoeCount)} sub={`PostOpRevertReason: ${MONITOR_SNAPSHOT.postOpRevertCount} · malformed logs: ${MONITOR_SNAPSHOT.malformedLogs}`} />
            </Card>
            <Card>
              <Stat
                label="Spend rate (snapshot)"
                value={formatWeiShort(MONITOR_SNAPSHOT.spendRateWatch.observedWeiPerSecond)}
                sub={`/ second vs ${formatWeiShort(MONITOR_SNAPSHOT.spendRateWatch.thresholdWeiPerSecond)} threshold · would trip: ${MONITOR_SNAPSHOT.spendRateWatch.wouldTrip ? 'yes' : 'no'}`}
              />
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Security posture" sub="Never “Operational” while the state is unknown" />
              <div className="row-flex">
                <Badge tone={posture.tone}>{posture.label}</Badge>
                {paymaster.data ? <Badge tone={paymaster.data.isLive ? 'success' : 'warning'}>{paymaster.data.isLive ? 'Paymaster live' : 'Paymaster not live'}</Badge> : null}
                {paymaster.data?.paused ? <Badge tone="warning">Paused</Badge> : null}
              </div>
              <p className="secondary" style={{ marginTop: 10, fontSize: 13.5 }}>{posture.note}</p>
              <div className="divider" />
              <dl className="kv">
                <dt>Circuit breaker</dt>
                <dd>
                  {defender.loading ? (
                    'Loading…'
                  ) : defender.error ? (
                    <Badge tone="neutral">UNKNOWN — defender read failed</Badge>
                  ) : defender.data ? (
                    defender.data.circuitBreakerTripped || defender.data.halted ? (
                      <Badge tone="danger">
                        Tripped{defender.data.circuitBreakerReason ? ` — ${defender.data.circuitBreakerReason}` : ''}
                      </Badge>
                    ) : (
                      <Badge tone="success">Not tripped</Badge>
                    )
                  ) : (
                    <Badge tone="neutral">UNKNOWN — no defender configured</Badge>
                  )}
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    From the SelfDefendingController (isHalted / circuit breaker state). When no
                    defender is configured the state is UNKNOWN — never shown as protected.
                  </div>
                </dd>
                <dt>Defender halted</dt>
                <dd>{defender.data ? (defender.data.halted ? 'Yes' : 'No') : '—'}</dd>
                <dt>Global spend cap</dt>
                <dd className="num">{defender.data ? (defender.data.globalSpendCap === 0n ? 'Unlimited / disabled' : `${defender.data.globalSpendCap.toString()} wei`) : '—'}</dd>
                <dt>Spend-rate threshold</dt>
                <dd className="num">{defender.data ? (defender.data.spendRateThreshold === 0n ? 'Disabled' : `${defender.data.spendRateThreshold.toString()} wei/s over ${defender.data.spendRateWindow.toString()}s`) : '—'}</dd>
                <dt>Spend rate now</dt>
                <dd className="num">
                  {spendRate.loading ? 'Loading…' : spendRate.error ? 'Unavailable — see below' : `${spendRate.data?.toString()} wei/s (${formatWeiShort(spendRate.data ?? 0n)}/s)`}
                  {adapter.source === 'demo' ? <Badge tone="demo">DEMO</Badge> : null}
                </dd>
                <dt>Failure rate (policy)</dt>
                <dd className="num">
                  {failureRate.loading ? 'Loading…' : failureRate.error ? 'Unavailable — enter a valid policy ID above' : `${failureRate.data?.toString()} failures/s over 3600s`}
                  {adapter.source === 'demo' ? <Badge tone="demo">DEMO</Badge> : null}
                </dd>
                <dt>Failed authorizations</dt><dd className="num">{counts.authFailures} event(s) in the recent window</dd>
                <dt>Rejected attempts</dt><dd className="num">{counts.rejections} in the recent window</dd>
                <dt>Critical events</dt><dd className="num">{counts.critical}</dd>
              </dl>
            </Card>

            <div className="grid" style={{ alignContent: 'start' }}>
              <Card>
                <CardHead title="Fallback storm — snapshot breakdown" sub={`Scan window blocks ${MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')} → ${MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')}`} />
                <div className="row-flex" style={{ alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                  <CircularGauge
                    fraction={storm.count / storm.threshold}
                    centerLabel={`${storm.count}/${storm.threshold}`}
                    centerSub="storm signals"
                    ariaLabel={`Fallback storm signals: ${storm.count} of threshold ${storm.threshold}`}
                  />
                  <dl className="kv" style={{ flex: 1, minWidth: 200 }}>
                    <dt>Named fallback events</dt><dd className="num">0 of 6 types fired</dd>
                    <dt>Base-only settlements</dt><dd className="num">{MONITOR_SNAPSHOT.storm.breakdown.spendSettledZeroStream} (op3, singleton — S2P4 signature)</dd>
                    <dt>Storm detected</dt><dd>{storm.detected ? <Badge tone="danger">Yes</Badge> : <Badge tone="success">No</Badge>}</dd>
                    <dt>Attention flag</dt>
                    <dd>
                      {MONITOR_SNAPSHOT.attention ? <Badge tone="warning">Attention</Badge> : <Badge tone="success">None</Badge>}
                      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{MONITOR_SNAPSHOT.attentionReason}</div>
                    </dd>
                  </dl>
                </div>
                <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
                  On a streams-OFF deployment every successful op contributes exactly 1 storm signal, so
                  threshold 10 currently means ~10 successful ops/window — not ~5 fallback episodes as the
                  C4 basis assumes. Storm calibration as a fallback-episode calibration is inconclusive.
                </p>
              </Card>

              <Card>
                <CardHead title="Monitor heartbeat & last synchronization" sub="What is — and is not — being watched right now" />
                <dl className="kv">
                  <dt>Last verified run</dt><dd className="num">2026-12-11 ~04:04 Dhaka · pinned block {MONITOR_SNAPSHOT.pinnedBlock.toLocaleString('en-US')} (latest seen {MONITOR_SNAPSHOT.latestBlock.toLocaleString('en-US')})</dd>
                  <dt>Live feed</dt><dd><Badge tone="warning">Not wired</Badge><span className="secondary" style={{ fontSize: 12.5 }}> — no detector feed reaches this dashboard</span></dd>
                  <dt>Daemon</dt><dd>{MONITOR_SNAPSHOT.daemon.note}</dd>
                  <dt>Webhook</dt><dd>{MONITOR_SNAPSHOT.webhook.configured ? 'Configured' : <Badge tone="neutral">No endpoint configured</Badge>}<span className="secondary" style={{ fontSize: 12.5 }}> — {MONITOR_SNAPSHOT.webhook.note}</span></dd>
                  <dt>Stream cancellations</dt><dd>{MONITOR_SNAPSHOT.streamCancellations.reason}</dd>
                  <dt>RPC (this session)</dt><dd>{adapter.source === 'demo' ? 'DEMO — no connection' : paymaster.error ? 'Unavailable — see the error above' : 'Paymaster read succeeded on this refresh'}</dd>
                </dl>
              </Card>
            </div>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Detector alerts" sub="From the sponsor-intelligence seam — unavailable live (no detector feed)" />
              {intelligence.loading ? (
                <SkeletonCard />
              ) : intelligence.error ? (
                <ErrorCard error={intelligence.error} onRetry={intelligence.reload} />
              ) : intelligence.data?.detectorAlerts.unavailableReason ? (
                <EmptyState title="Detector alerts unavailable" body={intelligence.data.detectorAlerts.unavailableReason} />
              ) : intelligence.data ? (
                <>
                  {adapter.source === 'demo' ? <p className="muted" style={{ fontSize: 12.5 }}>DEMO rows — invented sample alerts for exercising the UI.</p> : null}
                  <ActivityTimeline
                    items={intelligence.data.detectorAlerts.items.map((a) => ({
                      id: a.id,
                      timestamp: a.timestamp,
                      severity: a.severity,
                      title: a.title,
                      detail: a.detail,
                      badge: a.type,
                    }))}
                  />
                </>
              ) : null}
            </Card>
            <Card>
              <CardHead title="D2 fallback events" sub="Fallback episodes inferred from settlements — unavailable live" />
              {intelligence.loading ? (
                <SkeletonCard />
              ) : intelligence.error ? (
                <ErrorCard error={intelligence.error} onRetry={intelligence.reload} />
              ) : intelligence.data?.fallbackEvents.unavailableReason ? (
                <EmptyState title="D2 fallback events unavailable" body={intelligence.data.fallbackEvents.unavailableReason} />
              ) : intelligence.data ? (
                <>
                  {adapter.source === 'demo' ? <p className="muted" style={{ fontSize: 12.5 }}>DEMO rows — invented sample fallback episodes for exercising the UI.</p> : null}
                  <ActivityTimeline
                    items={intelligence.data.fallbackEvents.items.map((e) => ({
                      id: e.id,
                      timestamp: e.timestamp,
                      severity: e.severity,
                      title: e.title,
                      detail: e.detail,
                    }))}
                  />
                </>
              ) : null}
              <p className="muted" style={{ fontSize: 12.5, marginTop: 10, marginBottom: 0 }}>
                Live truth: 0 named fallback events fired in the full monitor scan — the 1 storm signal
                was a lone base-only SpendSettled (op3), not a fallback episode.
              </p>
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="R-23 protection evidence" sub={OPEN_LIMITATIONS.r23.title} />
              <p style={{ marginTop: 0 }}>{OPEN_LIMITATIONS.r23.body}</p>
              <dl className="kv">
                <dt>Trigger class 1</dt><dd>Not proven closed — no evidence in the live record closes it</dd>
                <dt>Trigger class 2</dt><dd>Not proven closed — no evidence in the live record closes it</dd>
                <dt>Live attacks observed</dt><dd>None — the live record contains 3 UserOps, 0 attacks, and no detected event is labelled malicious without evidence</dd>
                <dt>Replay coverage</dt><dd>Attack Replay tab — local SIMULATIONS of the validation rules, not on-chain proof</dd>
              </dl>
            </Card>
            <Card>
              <CardHead title="F-S1-1 halt events" sub={OPEN_LIMITATIONS.fs11.title} />
              <p style={{ marginTop: 0 }}>{OPEN_LIMITATIONS.fs11.body}</p>
              <dl className="kv">
                <dt>Live halt events</dt><dd><Badge tone="success">0</Badge><span className="secondary" style={{ fontSize: 12.5 }}> — monitor HEALTHY, defender not tripped, both paymasters isLive</span></dd>
                <dt>Sticky-halt test</dt><dd>Exists and passes (proven by test, not by a live event)</dd>
                <dt>Funding bounds</dt><dd className="num">δ = {formatWeiShort(1_000_000_000_000_000n)} · halt bound = {formatWeiShort(60_000_000_000_000_000n)}</dd>
              </dl>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead title="System health & topology" sub="Live deployment wiring from the Phase 8.5.76 artifacts" />
            <GasPassNetworkDiagram />
            <dl className="kv" style={{ marginTop: 12 }}>
              <dt>EntryPoint v0.7</dt><dd className="mono">{LIVE_ADDRESSES.entryPoint}</dd>
              <dt>Registry</dt><dd className="mono">{LIVE_ADDRESSES.registry}</dd>
              <dt>Defender</dt><dd className="mono">{LIVE_ADDRESSES.defender}</dd>
              <dt>Singleton paymaster</dt><dd className="mono">{LIVE_ADDRESSES.singletonPaymaster}</dd>
              <dt>Unit paymaster</dt><dd className="mono">{LIVE_ADDRESSES.unitPaymaster}</dd>
              <dt>Stream controller</dt><dd className="mono">{LIVE_ADDRESSES.streamController} — zero address, streams OFF</dd>
              <dt>PostOpRevertReason</dt><dd>{OPEN_LIMITATIONS.postOp.body}</dd>
            </dl>
          </Card>

          <Card className="section-gap">
            <CardHead
              title={adapter.source === 'demo' ? 'Activity — demo events' : 'Activity — the complete live record (3 UserOps)'}
              sub="Filterable. Click a row (or focus it and press Enter) for the transaction detail drawer. A detected event is never called malicious without evidence."
            />
            <div className="field-row" style={{ marginBottom: 12 }}>
              <div className="field" style={{ flex: 2 }}>
                <input
                  className="input"
                  placeholder="Search title, detail, tx hash, or rejection code…"
                  value={actSearch}
                  onChange={(e) => setActSearch(e.target.value)}
                  aria-label="Search activity"
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <select className="input" value={sevFilter} onChange={(e) => setSevFilter(e.target.value as SeverityFilter)} aria-label="Filter by severity">
                  <option value="all">All severities</option>
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>
            {filteredActivity.length === 0 ? (
              <EmptyState title="No activity matches" body="Adjust the search or severity filter. In live mode the complete record is 3 UserOps — nothing else exists to list." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>Severity</th><th>Event</th><th>{adapter.source === 'demo' ? 'Time' : 'Block'}</th><th>Detail</th><th>Details</th></tr>
                  </thead>
                  <tbody>
                    {filteredActivity.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setSelected(selected?.id === r.id ? null : r)}
                        /* Mouse enhancement only: keyboard/SR users use the
                           Details button in this row (no duplicate tab stop,
                           no aria-label on a <tr>). */
                        style={{ cursor: 'pointer' }}
                        title="Click for transaction detail"
                      >
                        <td><Badge tone={SEVERITY_TONE[r.severity]}>{r.severity.toUpperCase()}</Badge></td>
                        <td>
                          <strong>{r.title}</strong>
                          {r.rejectionCode ? <div style={{ marginTop: 3 }}><Badge tone="neutral">{r.rejectionCode}</Badge></div> : null}
                          {adapter.source === 'demo' ? <div style={{ marginTop: 3 }}><Badge tone="demo">DEMO</Badge></div> : null}
                        </td>
                        <td className="num">{adapter.source === 'demo' ? new Date(Number(r.timestamp) * 1000).toLocaleString() : `Block ${r.block ?? r.timestamp.toString()}`}</td>
                        <td className="secondary" style={{ fontSize: 13 }}>{r.detail}</td>
                        <td>
                          <button
                            type="button"
                            className="btn sm"
                            aria-expanded={selected?.id === r.id}
                            onClick={(e) => { e.stopPropagation(); setSelected(selected?.id === r.id ? null : r); }}
                          >
                            {selected?.id === r.id ? 'Hide' : 'View'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {selected ? (
            <Card className="section-gap">
              <CardHead
                title={`Detail — ${selected.title}`}
                sub={selected.source === 'live-op' ? 'Live UserOp (Phase 8.5.76 evidence)' : 'Adapter event'}
                right={<button type="button" className="btn sm" onClick={() => setSelected(null)}>Close</button>}
              />
              {selectedOp ? (
                <>
                  <dl className="kv">
                    <dt>handleOps tx</dt>
                    <dd>
                      <a className="mono" href={explorerTxUrl(selectedOp.handleOpsTx.hash)} target="_blank" rel="noreferrer">
                        {selectedOp.handleOpsTx.hash}
                      </a>{' '}
                      <CopyButton value={selectedOp.handleOpsTx.hash} label="Copy" />
                    </dd>
                    <dt>Block</dt><dd className="num">{selectedOp.handleOpsTx.block} · gas used {selectedOp.handleOpsTx.gasUsed.toLocaleString('en-US')} · status {selectedOp.handleOpsTx.status}</dd>
                    <dt>UserOp hash</dt><dd className="mono">{selectedOp.userOpHash} <CopyButton value={selectedOp.userOpHash} label="Copy" /></dd>
                    <dt>Reserve tx</dt>
                    <dd>
                      <a className="mono" href={explorerTxUrl(selectedOp.reserveTx.hash)} target="_blank" rel="noreferrer">
                        {shortAddress(selectedOp.reserveTx.hash)}
                      </a>{' '}
                      <span className="muted">block {selectedOp.reserveTx.block} · worst case {formatGwei(selectedOp.worstCaseGwei)}</span>
                    </dd>
                    <dt>Paymaster</dt><dd className="mono">{selectedOp.paymaster} ({selectedOp.paymasterKind})</dd>
                    <dt>Outcome</dt><dd>{selectedOp.outcome}</dd>
                    {(() => {
                      const a = opAccounting(selectedOp);
                      return a === null ? (
                        <>
                          <dt>Settlement</dt><dd><Badge tone="neutral">None — bundle tx reverted, 0 logs</Badge></dd>
                        </>
                      ) : (
                        <>
                          <dt>Realised</dt><dd className="num">{formatGwei(a.realisedGwei)}</dd>
                          <dt>Settled</dt><dd className="num">{formatGwei(a.settledGwei)} (base-only, stream 0)</dd>
                          <dt>Unspent reserve</dt><dd className="num">{formatGwei(a.unspentGwei)}</dd>
                          <dt>I1 identity</dt><dd>{a.identityHolds ? <Badge tone="success">Reconciled (computed)</Badge> : <Badge tone="danger">Mismatch (computed)</Badge>}</dd>
                        </>
                      );
                    })()}
                  </dl>
                  <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
                    Evidence note: this event is recorded fact (receipt + logs), not a judgement. Nothing
                    about it is labelled an attack — no malicious intent is evidenced by this record.
                  </p>
                </>
              ) : (
                <dl className="kv">
                  <dt>Severity</dt><dd><Badge tone={SEVERITY_TONE[selected.severity]}>{selected.severity.toUpperCase()}</Badge></dd>
                  <dt>Detail</dt><dd>{selected.detail}</dd>
                  {selected.rejectionCode ? <><dt>Rejection code</dt><dd><Badge tone="neutral">{selected.rejectionCode}</Badge></dd></> : null}
                </dl>
              )}
            </Card>
          ) : null}
        </>
        </div>
      ) : null}

      {tab === 'reference' ? (
        <div role="tabpanel" id="security-panel-reference" aria-labelledby="security-tab-reference" tabIndex={0}>
        <Card>
          <CardHead
            title={`Rejection reference — ${REJECTION_REASON_COUNT} reasons + 1 fallback`}
            sub="Canonical SDK codes (sdk/src/errors.ts GasPassErrorCode), reconciled against the contract error declarations. The fallback UNKNOWN_ERROR is not itself a rejection reason."
          />
          <div className="field-row" style={{ marginBottom: 12 }}>
            <div className="field" style={{ flex: 2 }}>
              <input
                className="input"
                placeholder="Search by code, title, description, or contract error…"
                value={refSearch}
                onChange={(e) => setRefSearch(e.target.value)}
                aria-label="Search rejection reasons"
              />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <select className="input" value={refCategory} onChange={(e) => setRefCategory(e.target.value as typeof refCategory)} aria-label="Filter by category">
                <option value="all">All categories</option>
                {REJECTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          {refFiltered.length === 0 ? (
            <EmptyState title="No reasons match" body="Adjust the search or category filter." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Code</th><th>Category</th><th>What it means</th><th>Contract errors</th><th>Source</th><th>Step</th></tr>
                </thead>
                <tbody>
                  {refFiltered.map((r) => {
                    const contractErrors = contractErrorsFor(r.code);
                    return (
                      <tr key={r.code}>
                        <td>
                          <Badge tone={r.fallback ? 'neutral' : 'info'}>{r.code}</Badge>
                          {r.fallback ? <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>Fallback — not a rejection reason</div> : null}
                        </td>
                        <td>{r.category}</td>
                        <td>
                          <strong>{r.title}.</strong> <span className="secondary">{r.description}</span>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {contractErrors.length > 0 ? contractErrors.join(', ') : '—'}
                        </td>
                        <td>{r.source}</td>
                        <td className="num">{r.validationStep !== undefined ? `§2.2 step ${r.validationStep}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </div>
      ) : null}

      {tab === 'events' ? (
        <div role="tabpanel" id="security-panel-events" aria-labelledby="security-tab-events" tabIndex={0}>
        <Card>
          <CardHead title="Security event timeline" sub="Rejections, pauses, circuit-breaker trips, and activations" />
          {events.loading ? (
            <SkeletonCard />
          ) : events.error ? (
            <ErrorCard error={events.error} onRetry={events.reload} />
          ) : events.data?.unavailableReason ? (
            <EmptyState title="No security events available" body={events.data.unavailableReason} />
          ) : events.data && events.data.items.length === 0 ? (
            <EmptyState title="No security events" body="No events recorded for this policy in the available window." />
          ) : events.data ? (
            <div className="timeline">
              {events.data.items.map((e) => (
                <div key={e.id} className={`timeline-item sev-${e.severity}`}>
                  <div className="row-flex">
                    <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>{e.severity.toUpperCase()}</Badge>
                    <strong>{e.title}</strong>
                    <span className="muted num" style={{ fontSize: 12 }}>{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                  </div>
                  <div className="secondary" style={{ fontSize: 13 }}>{e.detail}</div>
                  {e.rejectionCode ? <div style={{ marginTop: 5 }}><Badge tone="neutral">{e.rejectionCode}</Badge></div> : null}
                </div>
              ))}
            </div>
          ) : null}
        </Card>
        </div>
      ) : null}

      {tab === 'replay' ? (
        <div role="tabpanel" id="security-panel-replay" aria-labelledby="security-tab-replay" tabIndex={0}>
        <AttackReplay demo={adapter.source === 'demo'} />
        </div>
      ) : null}
    </div>
  );
}
