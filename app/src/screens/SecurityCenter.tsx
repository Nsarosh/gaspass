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
 *   feed: this screen does not run the browser-local detector feed
 *   (that bounded scan runs only on Sponsor Intelligence / Risk Signals), there
 *   is no webhook endpoint, and the daemon run was bounded (~15 min).
 *   The snapshot is labelled dated with its age on every render.
 * - Detector alerts / D2 fallback sections here come from the adapter
 *   intelligence seam, which does not scan logs, so they are
 *   unavailable on THIS screen live; observed warning/critical and
 *   fallback-kind events are on Sponsor Intelligence / Risk Signals. Detector-
 *   inferred D2 episodes remain unavailable everywhere (no dedicated
 *   fallback event). Reasons are shown, never invented rows. Demo
 *   mode shows labelled DEMO rows.
 * - The live activity table contains ONLY the five live UserOps
 *   (op1–op5). No other "attacks" or "detections" are claimed.
 * - R-23 CLOSED on closure unit only, OPEN-but-unarmed on legacy units; F-S1-1 is PROVEN by test; fail-closed accepted by owner decision
 *   pending and no live halt event. Both are shown as evidence, not
 *   as a clean bill of health. */
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { parseTabParam, tabHash } from '../tabDeepLink';
import { NoQueryError, useLoad } from '../hooks';
import { formatWeiShort, shortAddress } from '../format';
import { REJECTION_CATEGORIES, REJECTION_REASONS, REJECTION_REASON_COUNT, type RejectionCategory } from '../rejections';
import { contractErrorsFor } from '../rejections-reconciliation';
import { explainRejectionCode } from '../quotaExplainability';
import { QuotaExplanationPanel } from '../components/QuotaExplanation';
import { Badge, Card, CardHead, CopyButton, EditorialHead, EditorialSectionHead, EmptyState, ErrorCard, SkeletonCard, Tabs } from '../components/ui';
import { CircularGauge, LinearQuotaMeter } from '../components/charts';
import { PostureBlock, ProvenanceLine, TrustStateLegend } from '../components/TrustStatus';
import { derivePosture, snapshotPosture, type Provenance } from '../trust';
import { ActivityTimeline, GasPassNetworkDiagram } from '../components/visualizations';
import { TopologyMatrix } from '../components/TopologyMatrix';
import {
  LIVE_ADDRESSES,
  LIVE_OPS,
  MONITOR_SNAPSHOT,
  OPEN_LIMITATIONS,
  explorerTxUrl,
  formatGwei,
  opAccounting,
} from '../data/liveEvidence';
import { SponsorRiskPanel } from '../components/SponsorRiskPanel';
import { sponsorRiskFromReads, type SponsorRiskReads } from '../sponsorRisk';
/* Health score is a heuristic layer under the authoritative
 * indicators; imported only here (lazy route) so the eager index
 * chunk pays nothing for it. */
import { HealthScorePanel } from '../components/HealthScorePanel';
import type { HealthScoreInput } from '../healthScore';
/* Attack Replay is tab-only (animated simulations): lazy chunk so the
 * Security Center overview does not download it (Round 7 S3 perf). */
const AttackReplay = lazy(() =>
  import('./AttackReplay').then((m) => ({ default: m.AttackReplay })),
);
import type { ScreenProps } from './common';

type Tab = 'overview' | 'reference' | 'events' | 'replay';
const SECURITY_TABS: readonly Tab[] = ['overview', 'reference', 'events', 'replay'];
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
  // Shareable deep link: #/security?tab=replay opens Attack Replay
  // directly (it was click-only before — an orphan tab). Same
  // pattern as Proof Verification.
  const [tab, setTab] = useState<Tab>(() =>
    parseTabParam(window.location.hash, SECURITY_TABS, 'overview'),
  );
  useEffect(() => {
    const onHash = () =>
      setTab(parseTabParam(window.location.hash, SECURITY_TABS, 'overview'));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const selectTab = (next: Tab) => {
    setTab(next);
    // replaceState keeps the shareable URL current without a
    // hashchange (which would scroll/focus as if navigating).
    window.history.replaceState(null, '', tabHash('security', next));
  };
  const [refSearch, setRefSearch] = useState('');
  const [refCategory, setRefCategory] = useState<'all' | RejectionCategory>('all');
  const [sevFilter, setSevFilter] = useState<SeverityFilter>('all');
  const [actNewestFirst, setActNewestFirst] = useState(true);
  const [refSort, setRefSort] = useState<'code' | 'category' | 'step'>('code');
  const [actSearch, setActSearch] = useState('');
  // Selected activity keyed to policy + environment (bughunt S2).
  const ctxKey = `${adapter.source}:${query.policyId ?? ''}`;
  const [selectedState, setSelectedState] = useState<{ key: string; record: ActivityRow } | null>(null);
  const selected = selectedState?.key === ctxKey ? selectedState.record : null;
  const setSelected = (r: ActivityRow | null) =>
    setSelectedState(r === null ? null : { key: ctxKey, record: r });

  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick]);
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

  const reservations = useLoad(
    () => (query.policyId ? adapter.listReservations(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above to read reservations.'))),
    [adapter, query.policyId, refreshTick],
  );

  /* Policy caps for the health-score heuristic (existing adapter read). */
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above to read policy caps.'))),
    [adapter, query.policyId, refreshTick],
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

  /** Current posture — the ONE shared model (trust.ts). Demo,
   *  disconnected, unverified, paymaster-not-live (incl. paused), or
   *  unread defender/paymaster inputs can never yield HEALTHY. Demo
   *  sample reads are never fed in as live evidence. */
  const posture = useMemo(
    () =>
      derivePosture({
        source: adapter.source,
        connection: connection.data,
        verification: verification.data,
        paymasterLive:
          adapter.source === 'demo' || !paymaster.data
            ? null
            : paymaster.data.isLive && !paymaster.data.paused,
        defenderTripped:
          adapter.source === 'demo' || !defender.data
            ? null
            : defender.data.circuitBreakerTripped || defender.data.halted,
        defenderAbsent:
          adapter.source !== 'demo' &&
          !defender.loading &&
          !defender.error &&
          defender.data === null,
      }),
    [adapter.source, connection.data, verification.data, paymaster.data, defender.data, defender.loading, defender.error],
  );

  /** Historical monitor snapshot posture — a separate record, never
   *  merged into the current posture above. */
  const snap = useMemo(() => snapshotPosture(), []);
  const snapshotProv: Provenance = {
    kind: 'record',
    detail: `dated monitor snapshot 2026-12-11 ~04:04 Dhaka, block ${snap.block.toLocaleString('en-US')}`,
    age: snap.ageLabel,
  };
  const sessionProv: Provenance =
    adapter.source === 'demo'
      ? { kind: 'demo', detail: 'sample reads — not observed on any chain' }
      : { kind: 'onchain', detail: 'adapter reads this refresh' };

  const refCategoryCounts = useMemo(
    () =>
      REJECTION_CATEGORIES.map((c) => ({
        category: c,
        count: REJECTION_REASONS.filter((r) => r.category === c && !r.fallback).length,
      })),
    [],
  );

  const refFiltered = useMemo(() => {
    const q = refSearch.trim().toLowerCase();
    const rows = REJECTION_REASONS.filter((r) => {
      if (refCategory !== 'all' && r.category !== refCategory) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        contractErrorsFor(r.code).some((e) => e.toLowerCase().includes(q))
      );
    });
    return rows.sort((a, b) =>
      refSort === 'category'
        ? a.category.localeCompare(b.category) || a.code.localeCompare(b.code)
        : refSort === 'step'
          ? (a.validationStep ?? 99) - (b.validationStep ?? 99) || a.code.localeCompare(b.code)
          : a.code.localeCompare(b.code),
    );
  }, [refSearch, refCategory, refSort]);

  /** Filterable activity: live mode shows ONLY the five verified live
   *  UserOps from the dated record (2026-12-11/12); demo mode shows the
   *  adapter's labelled DEMO events. Feed events live on Sponsor/AI. */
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
    const rows = activityRows.filter((r) => {
      if (sevFilter !== 'all' && r.severity !== sevFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.detail.toLowerCase().includes(q) ||
        (r.txHash ?? '').toLowerCase().includes(q) ||
        (r.rejectionCode ?? '').toLowerCase().includes(q)
      );
    });
    return rows.sort((a, b) => {
      const cmp = a.timestamp > b.timestamp ? -1 : a.timestamp < b.timestamp ? 1 : 0;
      return actNewestFirst ? cmp : -cmp;
    });
  }, [activityRows, sevFilter, actSearch, actNewestFirst]);

  const selectedOp = selected?.source === 'live-op' ? LIVE_OPS.find((o) => o.tag === selected.id) ?? null : null;

  const storm = MONITOR_SNAPSHOT.storm;

  /** Sponsor risk indicators (Round 6 S2, wiring completed Round 7
   *  S3): judged ONLY from the reads above, and every attempted read
   *  is accounted for — reservations judge settlement integrity when
   *  a source exists (demo; live unavailable), the aggregate I1
   *  residue and the defender failure-rate read corroborate verbatim
   *  without being converted into counts/percentages they cannot
   *  support. The panel owns the freshness clock (30s tick). */
  const sponsorRiskReads: Omit<SponsorRiskReads, 'nowSeconds'> = useMemo(
    () => ({
      source: adapter.source,
      paymaster: paymaster.data
        ? { isLive: paymaster.data.isLive, paused: paymaster.data.paused, deposit: paymaster.data.deposit }
        : null,
      budget: intelligence.data
        ? {
            total: intelligence.data.budget.total,
            spent: intelligence.data.budget.spent,
            reservedForQueriedUser: intelligence.data.budget.reservedForQueriedUser,
            unlimited: intelligence.data.budget.unlimited,
          }
        : null,
      defender:
        defender.loading || defender.error
          ? { state: 'unread' as const }
          : defender.data === null
            ? { state: 'absent' as const }
            : {
                state: 'present' as const,
                halted: defender.data.halted,
                circuitBreakerTripped: defender.data.circuitBreakerTripped,
                spendRateThreshold: defender.data.spendRateThreshold,
              },
      spendRateWeiPerSecond: spendRate.data ?? null,
      historyStatuses:
        intelligence.data && !intelligence.data.history.unavailableReason
          ? intelligence.data.history.items.map((t) => t.status)
          : null,
      reservations:
        reservations.data && !reservations.data.unavailableReason
          ? reservations.data.items
          : null,
      i1: intelligence.data
        ? { status: intelligence.data.i1.status, residueWei: intelligence.data.i1.residueWei }
        : null,
      failureRate:
        failureRate.data !== null && failureRate.data !== undefined
          ? { perSecond: failureRate.data, windowSeconds: 3600n }
          : null,
      observedAtSeconds: connection.data
        ? BigInt(Math.floor(connection.data.checkedAt.getTime() / 1000))
        : null,
    }),
    [adapter.source, paymaster.data, intelligence.data, defender.loading, defender.error, defender.data, spendRate.data, connection.data, reservations.data, failureRate.data],
  );

  /** Health-score heuristic input: same reads, plus policy caps and
   *  the authoritative sponsor-risk verdict (critical caps at 39). */
  const healthInput: HealthScoreInput = useMemo(() => {
    const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
    const observed = sponsorRiskReads.observedAtSeconds;
    const risk = sponsorRiskFromReads({
      ...sponsorRiskReads,
      nowSeconds: observed !== null && observed > nowSeconds ? observed : nowSeconds,
    });
    const p = policy.data?.policy;
    return {
      source: adapter.source,
      connectionStatus: connection.data?.status ?? null,
      verified: verification.data?.verified ?? null,
      riskOverallLevel: risk.overallLevel,
      riskDrivers: risk.drivers,
      budget: intelligence.data
        ? {
            total: intelligence.data.budget.total,
            available: intelligence.data.budget.available,
            unlimited: intelligence.data.budget.unlimited,
          }
        : null,
      policy: p
        ? {
            active: policy.data!.active,
            maxSpendPerTx: p.maxSpendPerTx,
            perUserCap: p.perUserCap,
            dailySpendLimit: p.dailySpendLimit,
            dailyTxLimit: p.dailyTxLimit,
            txCountCap: p.txCountCap,
            expiry: p.expiry,
            allowedTargetsCount: p.allowedTargets.length,
            allowedSelectorsCount: p.allowedSelectors.length,
          }
        : null,
      paymaster: paymaster.data
        ? { isLive: paymaster.data.isLive, paused: paymaster.data.paused, deposit: paymaster.data.deposit }
        : null,
      defender:
        defender.loading || defender.error
          ? { state: 'unread' as const }
          : defender.data === null
            ? { state: 'absent' as const }
            : {
                state: 'present' as const,
                halted: defender.data.halted,
                circuitBreakerTripped: defender.data.circuitBreakerTripped,
                globalSpendCap: defender.data.globalSpendCap,
                spendRateThreshold: defender.data.spendRateThreshold,
                maxAttemptsPerWindow: defender.data.maxAttemptsPerWindow,
              },
      reservations:
        reservations.data && !reservations.data.unavailableReason
          ? reservations.data.items
          : null,
      history:
        intelligence.data && !intelligence.data.history.unavailableReason
          ? intelligence.data.history.items
          : null,
      nowSeconds,
    };
  }, [adapter.source, connection.data, verification.data, sponsorRiskReads, policy.data, intelligence.data, paymaster.data, defender.loading, defender.error, defender.data, reservations.data]);

  return (
    <div className="route-screen">
      <EditorialHead
        index="01"
        eyebrow="Posture & evidence"
        title="Security Center"
        lede="Dated monitor snapshot (2026-12-11), defender reads, detector/fallback availability, and attack replay. The live detector feed runs on Sponsor Intelligence / Risk Signals, not here."
      />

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
        onChange={selectTab}
      />

      {tab === 'overview' ? (
        <div role="tabpanel" id="security-panel-overview" aria-labelledby="security-tab-overview" tabIndex={0}>
        <>
          <EditorialSectionHead
            index="01"
            title="Posture — current session vs historical snapshot"
            sub="Two separate axes; the snapshot never upgrades the current posture"
          />
          <div className="grid cols-2">
            <PostureBlock
              title="Current posture (this session)"
              posture={posture}
              meta={
                adapter.source === 'demo'
                  ? 'demo environment'
                  : connection.data
                    ? `RPC ${connection.data.status}${connection.data.blockNumber ? ` · block ${connection.data.blockNumber.toLocaleString('en-US')}` : ''}`
                    : 'RPC check pending'
              }
            />
            <PostureBlock
              title="Historical monitor snapshot — not a live feed"
              posture={snap}
              meta={`2026-12-11 ~04:04 Dhaka · block ${snap.block.toLocaleString('en-US')} · snapshot ${snap.ageLabel} · storm ${storm.count}/${storm.threshold}${MONITOR_SNAPSHOT.attention ? ' · attention flag set' : ''}`}
            />
          </div>
          <p className="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>
            The monitor verdict at snapshot time was {MONITOR_SNAPSHOT.verdict}
            {MONITOR_SNAPSHOT.attention ? ' with an attention flag (hence DEGRADED above)' : ''} — a
            point-in-time record from Phase 8.5.76 (2026-12-11 ~04:04 Dhaka). This screen does
            not run the live detector feed — that bounded browser-local scan (singleton plus
            unit/proof paymasters when configured) runs only on Sponsor Intelligence / Risk Signals — so
            these snapshot figures do not refresh here and must not be read as current
            monitoring. R-23 is CLOSED on the closure unit only and OPEN-but-unarmed on legacy units (see below).
          </p>

          <SponsorRiskPanel reads={sponsorRiskReads} demo={adapter.source === 'demo'} />

          <HealthScorePanel input={healthInput} />

          <div className="kv-grid section-gap cinematic-panel inverse-panel" role="group" aria-label="Monitor snapshot figures">
            <div className="kv-cell">
              <div className="kv-label">Monitor verdict (snapshot)</div>
              <div className="kv-value">{MONITOR_SNAPSHOT.verdict}</div>
              <div className="kv-sub">{MONITOR_SNAPSHOT.attention ? 'Attention flag set — see storm breakdown' : 'No attention flag'}</div>
              <ProvenanceLine provenance={snapshotProv} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">Fallback storm (snapshot)</div>
              <div className="kv-value num">{storm.count}/{storm.threshold}</div>
              <div className="kv-sub">{storm.detected ? 'Storm detected' : 'No storm detected · alerting off in the final run'}</div>
              <ProvenanceLine provenance={snapshotProv} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">UserOperationEvents (snapshot)</div>
              <div className="kv-value num">{MONITOR_SNAPSHOT.uoeCount}</div>
              <div className="kv-sub">PostOpRevertReason: {MONITOR_SNAPSHOT.postOpRevertCount} · malformed logs: {MONITOR_SNAPSHOT.malformedLogs}</div>
              <ProvenanceLine provenance={snapshotProv} />
            </div>
            <div className="kv-cell">
              <div className="kv-label">Spend rate (snapshot)</div>
              <div className="kv-value num">{formatWeiShort(MONITOR_SNAPSHOT.spendRateWatch.observedWeiPerSecond)}/s</div>
              <div className="kv-sub">vs {formatWeiShort(MONITOR_SNAPSHOT.spendRateWatch.thresholdWeiPerSecond)}/s threshold · would trip: {MONITOR_SNAPSHOT.spendRateWatch.wouldTrip ? 'yes' : 'no'}</div>
              <ProvenanceLine provenance={snapshotProv} />
            </div>
          </div>

          <Card className="section-gap">
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13.5 }}>
                What the five posture states mean
              </summary>
              <div style={{ marginTop: 12 }}>
                <TrustStateLegend />
              </div>
            </details>
          </Card>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead index="02" eyebrow="Live reads" title="Defender, paymaster & spend-rate reads" sub="Inputs to the current posture above — unread inputs keep it UNKNOWN / NOT CONNECTED" />
              <div className="row-flex">
                {paymaster.loading ? <Badge tone="neutral">Paymaster read pending</Badge> : paymaster.error ? <Badge tone="neutral">Paymaster read failed</Badge> : paymaster.data ? <Badge tone={paymaster.data.isLive && !paymaster.data.paused ? 'success' : 'warning'}>{paymaster.data.paused ? 'Paymaster paused' : paymaster.data.isLive ? 'Paymaster live' : 'Paymaster not live'}</Badge> : null}
                {adapter.source === 'demo' ? <Badge tone="demo">DEMO reads</Badge> : null}
              </div>
              <ProvenanceLine provenance={sessionProv} />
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
                <dt>Spend-rate vs snapshot threshold</dt>
                <dd>
                  <LinearQuotaMeter
                    fraction={Number(MONITOR_SNAPSHOT.spendRateWatch.observedWeiPerSecond) / Number(MONITOR_SNAPSHOT.spendRateWatch.thresholdWeiPerSecond)}
                    label="Snapshot observed spend rate as a share of the defender threshold"
                    tone={MONITOR_SNAPSHOT.spendRateWatch.wouldTrip ? 'danger' : 'success'}
                  />
                  <ProvenanceLine provenance={snapshotProv} />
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
                    provenance={snapshotProv}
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
                  <dt>Live feed</dt><dd><Badge tone="warning">Not on this screen</Badge><span className="secondary" style={{ fontSize: 12.5 }}> — the bounded browser-local detector feed scans only while Sponsor Intelligence / Risk Signals are open; it does not refresh this dated snapshot and is not background monitoring</span></dd>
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
              <CardHead index="03" eyebrow="Detector" title="Detector alerts" sub="Adapter seam on this screen — unavailable live here; observed alerts are on Sponsor Intelligence / Risk Signals" />
              {intelligence.loading ? (
                <SkeletonCard />
              ) : intelligence.error ? (
                <ErrorCard error={intelligence.error} onRetry={intelligence.reload} />
              ) : intelligence.data?.detectorAlerts.unavailableReason ? (
                <>
                  <EmptyState title="Detector alerts unavailable" body={intelligence.data.detectorAlerts.unavailableReason} />
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: 'adapter seam does not scan logs — live observed alerts are on Sponsor Intelligence / Risk Signals; never simulated as live here' }} />
                </>
              ) : intelligence.data ? (
                <>
                  {adapter.source === 'demo' ? <p className="muted" style={{ fontSize: 12.5 }}>DEMO rows — invented sample alerts for exercising the UI.</p> : null}
                  <ActivityTimeline
                    sortable
                    provenance={adapter.source === 'demo' ? { kind: 'demo', detail: 'invented sample alerts' } : { kind: 'unavailable', reason: 'adapter seam does not scan logs — live feed is on Sponsor Intelligence / Risk Signals' }}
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
              <CardHead title="D2 fallback events" sub="Detector-inferred episodes — unavailable live; observed fallback-kind events are on Sponsor Intelligence" />
              {intelligence.loading ? (
                <SkeletonCard />
              ) : intelligence.error ? (
                <ErrorCard error={intelligence.error} onRetry={intelligence.reload} />
              ) : intelligence.data?.fallbackEvents.unavailableReason ? (
                <>
                  <EmptyState title="D2 fallback events unavailable" body={intelligence.data.fallbackEvents.unavailableReason} />
                  <ProvenanceLine provenance={{ kind: 'unavailable', reason: 'detector-inferred D2 episodes unavailable — no dedicated fallback event in the contracts' }} />
                </>
              ) : intelligence.data ? (
                <>
                  {adapter.source === 'demo' ? <p className="muted" style={{ fontSize: 12.5 }}>DEMO rows — invented sample fallback episodes for exercising the UI.</p> : null}
                  <ActivityTimeline
                    sortable
                    provenance={adapter.source === 'demo' ? { kind: 'demo', detail: 'invented sample fallback episodes' } : { kind: 'unavailable', reason: 'D2 episodes are inferred, not emitted — observed fallback-kind events only, on Sponsor Intelligence' }}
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
                Dated snapshot truth (2026-12-11 ~04:04 Dhaka): 0 named fallback events fired in
                that monitor scan — the 1 storm signal was a lone base-only SpendSettled (op3),
                not a fallback episode.
              </p>
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead index="04" eyebrow="Evidence" title="R-23 protection evidence" sub={OPEN_LIMITATIONS.r23.title} />
              <p style={{ marginTop: 0 }}>{OPEN_LIMITATIONS.r23.body}</p>
              <dl className="kv">
                <dt>Trigger class 1</dt><dd>Not proven closed — no evidence in the live record closes it</dd>
                <dt>Trigger class 2</dt><dd>Not proven closed — no evidence in the live record closes it</dd>
                <dt>Live attacks observed</dt><dd>None in the dated verified record (2026-12-11/12) — 5 UserOps (4 included, 1 failed bundle), 0 attacks, and no detected event is labelled malicious without evidence</dd>
                <dt>Replay coverage</dt><dd>Attack Replay tab — local SIMULATIONS of the validation rules, not on-chain proof</dd>
              </dl>
            </Card>
            <Card>
              <CardHead title="F-S1-1 halt events" sub={OPEN_LIMITATIONS.fs11.title} />
              <p style={{ marginTop: 0 }}>{OPEN_LIMITATIONS.fs11.body}</p>
              <dl className="kv">
                <dt>Live halt events</dt><dd><Badge tone="success">0</Badge><span className="secondary" style={{ fontSize: 12.5 }}> — in the dated snapshot (2026-12-11 ~04:04 Dhaka) the monitor was HEALTHY, defender not tripped, singleton + unit paymasters isLive</span></dd>
                <dt>Sticky-halt test</dt><dd>Exists and passes (proven by test, not by a live event)</dd>
                <dt>Funding bounds</dt><dd className="num">δ = {formatWeiShort(1_000_000_000_000_000n)} · halt bound = {formatWeiShort(60_000_000_000_000_000n)}</dd>
              </dl>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead index="05" eyebrow="Historical record" title="System health & topology" sub="Deployment wiring from the dated Phase 8.5.76 artifacts (2026-12-11) — historical record, not a current read" />
            <GasPassNetworkDiagram provenance={{ kind: 'record', detail: 'Phase 8.5.76 deployment wiring (2026-12-11, dated record)' }} />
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

          <TopologyMatrix />

          <Card className="section-gap">
            <CardHead
              title={adapter.source === 'demo' ? 'Activity — demo events' : 'Activity — dated verified live record (5 UserOps, 2026-12-11/12)'}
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
                <button
                  type="button"
                  className="btn"
                  aria-label={`Sort order: ${actNewestFirst ? 'newest first' : 'oldest first'}. Activate to show ${actNewestFirst ? 'oldest first' : 'newest first'}.`}
                  onClick={() => setActNewestFirst((v) => !v)}
                >
                  {actNewestFirst ? 'Newest first' : 'Oldest first'} ⇅
                </button>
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
            <p className="secondary" role="status" style={{ fontSize: 12.5, marginBottom: 8 }}>
              {filteredActivity.length} of {activityRows.length} row(s) shown.
            </p>
            {filteredActivity.length === 0 ? (
              <EmptyState title="No activity matches" body="Adjust the search or severity filter. In live mode this table lists the dated verified record of 5 UserOps (2026-12-11/12); live feed events are on Sponsor Intelligence / Risk Signals." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th scope="col">Severity</th><th scope="col">Event</th><th scope="col">{adapter.source === 'demo' ? 'Time' : 'Block'}</th><th scope="col">Detail</th><th scope="col">Details</th></tr>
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

          <ProvenanceLine
            provenance={
              adapter.source === 'demo'
                ? { kind: 'demo', detail: 'invented sample events for exercising the UI' }
                : { kind: 'record', detail: 'the 5 I1-ledger UserOps (2026-12-11/12; op4/op5 direct handleOps for those ops; Dec-13 op6 own-shim + quota proofs outside this record) — dated record, not a feed' }
            }
          />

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
                      <a className="mono" href={explorerTxUrl(selectedOp.handleOpsTx.hash)} target="_blank" rel="noreferrer" aria-label={`View handleOps transaction ${selectedOp.handleOpsTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
                        {selectedOp.handleOpsTx.hash}
                      </a>{' '}
                      <CopyButton value={selectedOp.handleOpsTx.hash} label="Copy" />
                    </dd>
                    <dt>Block</dt><dd className="num">{selectedOp.handleOpsTx.block} · gas used {selectedOp.handleOpsTx.gasUsed.toLocaleString('en-US')} · status {selectedOp.handleOpsTx.status}</dd>
                    <dt>UserOp hash</dt><dd className="mono">{selectedOp.userOpHash} <CopyButton value={selectedOp.userOpHash} label="Copy" /></dd>
                    <dt>Reserve tx</dt>
                    <dd>
                      <a className="mono" href={explorerTxUrl(selectedOp.reserveTx.hash)} target="_blank" rel="noreferrer" aria-label={`View reserve transaction ${selectedOp.reserveTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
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
                <>
                <dl className="kv">
                  <dt>Severity</dt><dd><Badge tone={SEVERITY_TONE[selected.severity]}>{selected.severity.toUpperCase()}</Badge></dd>
                  <dt>Detail</dt><dd>{selected.detail}</dd>
                  {selected.rejectionCode ? <><dt>Rejection code</dt><dd><Badge tone="neutral">{selected.rejectionCode}</Badge></dd></> : null}
                </dl>
                {selected.rejectionCode ? (
                  <QuotaExplanationPanel
                    explanation={explainRejectionCode(selected.rejectionCode, {
                      reason: selected.detail,
                      source: selected.source,
                      window: { nowSeconds: selected.timestamp },
                    })}
                  />
                ) : null}
                </>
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
          <div className="ledger" style={{ marginBottom: 14 }}>
            <div className="ledger-head">
              <span className="ledger-title">Breakdown by category</span>
              <span className="ledger-sub">{REJECTION_REASON_COUNT} reasons + UNKNOWN_ERROR fallback (not counted below)</span>
            </div>
            <div className="table-scroll">
              <table>
                <thead><tr><th scope="col">Category</th><th scope="col" className="num">Reasons</th><th scope="col" className="num">Share</th></tr></thead>
                <tbody>
                  {refCategoryCounts.map((r) => (
                    <tr key={r.category}>
                      <td>{r.category}</td>
                      <td className="num">{r.count}</td>
                      <td className="num">{((r.count / REJECTION_REASON_COUNT) * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
              <select className="input" value={refSort} onChange={(e) => setRefSort(e.target.value as typeof refSort)} aria-label="Sort rejection reasons">
                <option value="code">Sort: code</option>
                <option value="category">Sort: category</option>
                <option value="step">Sort: validation step</option>
              </select>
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
          <p className="secondary" role="status" style={{ fontSize: 12.5, marginBottom: 8 }}>
            {refFiltered.length} reason(s) shown.
          </p>
          {refFiltered.length === 0 ? (
            <EmptyState title="No reasons match" body="Adjust the search or category filter." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th scope="col">Code</th><th scope="col">Category</th><th scope="col">What it means</th><th scope="col" className="num-right">Contract errors</th><th scope="col">Source</th><th scope="col">Step</th></tr>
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
                          {(() => {
                            const ex = explainRejectionCode(r.code);
                            return ex.remediation ? (
                              <div className="secondary" style={{ fontSize: 12, marginTop: 3 }}>
                                <strong>Next action:</strong> {ex.remediation.action} — {ex.remediation.detail}
                                {' '}Boundary: <code className="mono">{ex.triggeredRule ?? 'unknown'}</code>;
                                exact current/limit are per-rejection values, unknown in this reference.
                              </div>
                            ) : null;
                          })()}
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
          <CardHead index="01" eyebrow="Events" title="Security event timeline" sub="Rejections, pauses, circuit-breaker trips, and activations" />
          <ProvenanceLine
            provenance={
              adapter.source === 'demo'
                ? { kind: 'demo', detail: 'invented sample events' }
                : { kind: 'unavailable', reason: 'no indexer on this screen — live history unavailable here; bounded feed events are on Sponsor Intelligence / Risk Signals' }
            }
          />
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
        <Suspense fallback={<SkeletonCard />}><AttackReplay demo={adapter.source === 'demo'} /></Suspense>
        </div>
      ) : null}
    </div>
  );
}
