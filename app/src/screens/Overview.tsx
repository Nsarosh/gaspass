/** Screen — Overview (Phase 8.5.79, brief §3).
 *
 * Comprehensive operational dashboard. Every metric comes from a real
 * source and says which one:
 * - Budget / quota / paymaster / policy: on-chain reads via the
 *   adapter (live) or labelled DEMO values (demo).
 * - Operations, success rate, gas totals: the transaction list when
 *   the adapter has one (demo). In live mode the list is unavailable
 *   (no indexer) — the counts fall back to the three VERIFIED live
 *   UserOps (op1 failed, op2 + op3 included) from
 *   `src/data/liveEvidence.ts` (S2's live-evidence base), labelled "Verified record", and
 *   anything beyond those three is "unavailable", never extrapolated.
 * - Average gas per operation: demo rows only (validation + postOp
 *   gas). Live: not available — the gas split is not observable from
 *   EntryPoint logs, and the live records carry costs (gwei), not gas.
 * - "Active policies": the dashboard inspects ONE policy per query,
 *   so the metric is the queried policy's state, with the note that
 *   no registry-wide count exists (no indexer).
 * - Daily gas consumption and gas savings have NO source at all:
 *   the utilization series records PHRS spent and tx counts, not gas,
 *   and there is no unsponsored baseline to compare against. Both
 *   render honest empty states, never invented series.
 * - I1 status is the adapter's computed residue (expectedDeposit vs
 *   EntryPoint deposit), never a hardcoded PASS.
 * - Streams are OFF live: the stream panel reports the adapter's
 *   stream mode (disabled when nothing is linked), never a live stream.
 * - Security status is NEVER "Protected" while the state is unknown
 *   (demo / unverified / disconnected all render UNKNOWN).
 */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWei, formatWeiShort } from '../format';
import {
  Badge, Card, CardHead, ChartCard, EmptyState, ErrorCard, MetricCard,
  ProgressBar, SegmentedControl, SkeletonCard, type SourceKind,
} from '../components/ui';
import { BudgetDonut, SpendBars, phrs } from '../components/charts';
import { CountBars, DistributionBar } from '../components/overviewCharts';
import {
  LIVE_EVIDENCE_SOURCE, LIVE_OPS, accountingTotals, formatGwei, formatGweiAsPhrs,
  opAccounting, verifyLiveEvidence,
} from '../data/liveEvidence';
import type { ScreenProps } from './common';

type Range = '7' | '14';

export function Overview({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';
  const [range, setRange] = useState<Range>('14');
  const [activityRange, setActivityRange] = useState<Range>('14');

  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const policy = useLoad(
    () =>
      query.policyId
        ? adapter.getPolicy(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const events = useLoad(
    () =>
      query.policyId
        ? adapter.listSecurityEvents(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const series = useLoad(
    () =>
      query.policyId
        ? adapter.getUtilizationSeries(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const txs = useLoad(
    () =>
      query.policyId
        ? adapter.listTransactions(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const intel = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getSponsorIntelligence(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);

  /* ---- operations: adapter list when available, else the verified live record ---- */
  const ops = useMemo(() => {
    if (txs.data && !txs.data.unavailableReason) {
      const items = txs.data.items;
      const included = items.filter((t) => t.status === 'included');
      const failed = items.filter((t) => t.status !== 'included');
      const gasRows = included.filter((t) => t.validationGas !== null && t.postOpGas !== null);
      const totalGas = gasRows.reduce((s, t) => s + (t.validationGas ?? 0n) + (t.postOpGas ?? 0n), 0n);
      return {
        total: items.length,
        included: included.length,
        failed: failed.length,
        rejectedPreflight: items.filter((t) => t.status === 'rejected-preflight').length,
        rejectedOnchain: items.filter((t) => t.status === 'rejected-onchain' || t.status === 'reverted').length,
        failedBundle: 0,
        successRate: items.length > 0 ? (included.length / items.length) * 100 : null,
        totalGas: gasRows.length > 0 ? totalGas : null,
        avgGas: gasRows.length > 0 ? totalGas / BigInt(gasRows.length) : null,
        gasRows: gasRows.length,
        source: 'demo' as SourceKind,
        note: 'In the available history window (demo sample rows).',
      };
    }
    if (!demo && txs.data?.unavailableReason) {
      // Live: no indexer — the only history is the verified live record.
      const settled = LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success);
      return {
        total: LIVE_OPS.length,
        included: settled.length,
        failed: LIVE_OPS.length - settled.length,
        rejectedPreflight: 0,
        // N8: op1 was not rejected — its bundle tx reverted (AA95 out of
        // gas) before validation completed; no UserOperationEvent exists.
        rejectedOnchain: 0,
        failedBundle: LIVE_OPS.length - settled.length,
        successRate: (settled.length / LIVE_OPS.length) * 100,
        totalGas: null,
        avgGas: null,
        gasRows: 0,
        source: 'record' as SourceKind,
        note: 'Known live UserOps only (op1–op3, Phase 8.5.76 proof). No indexer — anything beyond these three is unavailable, not zero.',
      };
    }
    return null;
  }, [txs.data, demo]);

  const rejectedCount = useMemo(() => {
    if (!events.data) return null;
    return events.data.items.filter((e) => e.kind === 'rejection').length;
  }, [events.data]);
  const criticalCount = useMemo(() => {
    if (!events.data) return null;
    return events.data.items.filter((e) => e.severity === 'critical').length;
  }, [events.data]);

  const security = useMemo(() => {
    if (demo) {
      return { tone: 'neutral' as const, label: 'UNKNOWN', note: 'Demo data — nothing is verified against a chain.' };
    }
    if (!verification.data) return { tone: 'neutral' as const, label: 'UNKNOWN', note: 'Verification status loading…' };
    if (!verification.data.verified) {
      return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Deployment unverified — do not treat as protected.' };
    }
    if (paymaster.data?.paused) {
      return { tone: 'warning' as const, label: 'PAUSED', note: 'Paymaster is paused; sponsorship is refused.' };
    }
    if ((criticalCount ?? 0) > 0) {
      return { tone: 'danger' as const, label: 'AT RISK', note: `${criticalCount} critical security event(s) in the recent window.` };
    }
    if (paymaster.data?.isLive) {
      return { tone: 'success' as const, label: 'OPERATIONAL', note: 'Live, verified, no critical events in the recent window. R-23 is OPEN and monitoring is a snapshot, not a live feed — see Security Center.' };
    }
    return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Paymaster does not report live.' };
  }, [demo, verification.data, paymaster.data, criticalCount]);

  const utilizationPct = useMemo(() => {
    if (!budget.data || budget.data.unlimited || budget.data.total === 0n) return null;
    return Number((budget.data.spent * 10000n) / budget.data.total) / 100;
  }, [budget.data]);

  const seriesPoints = useMemo(() => {
    const items = series.data?.items ?? [];
    const n = range === '7' ? 7 : 14;
    return items.slice(-n);
  }, [series.data, range]);
  const activityPoints = useMemo(() => {
    const items = series.data?.items ?? [];
    const n = activityRange === '7' ? 7 : 14;
    return items.slice(-n);
  }, [series.data, activityRange]);

  const eventCount = useMemo(() => {
    if (!events.data || events.data.unavailableReason) return null;
    return events.data.items.length;
  }, [events.data]);

  const allocRows = useMemo(() => {
    const b = budget.data;
    if (!b || b.unlimited || b.total === 0n) return null;
    const rows = [
      { label: 'Spent', value: b.spent, color: 'var(--brand)' },
      { label: 'Reserved (queried user)', value: b.reservedForQueriedUser, color: 'var(--accent-blue)' },
      { label: 'Available (queried user)', value: b.available, color: 'var(--success)' },
    ] as const;
    return rows.map((row) => ({
      ...row,
      pct: Number((row.value * 10000n) / b.total) / 100,
    }));
  }, [budget.data]);

  const liveTotals = useMemo(() => accountingTotals(), []);
  const liveFailures = useMemo(() => verifyLiveEvidence(), []);

  const loading = budget.loading || policy.loading || paymaster.loading;
  const loadError = budget.error ?? policy.error ?? paymaster.error;
  const src: SourceKind = demo ? 'demo' : 'onchain';

  return (
    <div>
      <div className="page-head">
        <h1>Overview</h1>
        <p>Sponsor budget, streams, and security at a glance.</p>
      </div>

      {loading ? (
        <div className="metric-grid">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
      ) : loadError ? (
        <ErrorCard error={loadError} onRetry={() => { budget.reload(); policy.reload(); paymaster.reload(); }} />
      ) : budget.data ? (
        <>
          {/* Hero — budget availability is the most prominent metric */}
          <Card hero>
            <div className="grid cols-2" style={{ alignItems: 'center' }}>
              <div>
                <div className="stat-label">Available to queried user</div>
                <div className="stat-value hero num">
                  {budget.data.unlimited ? 'Unlimited' : formatWei(budget.data.available)}
                </div>
                <div className="stat-sub">
                  {budget.data.unlimited
                    ? 'This policy sets no global budget cap (sponsorBudget = 0).'
                    : `of ${formatWei(budget.data.total)} total · ${formatWei(budget.data.spent)} spent · ${formatWei(budget.data.reservedForQueriedUser)} reserved for the queried user (available = total − spent − reserved for the queried user; other users' reservations are NOT subtracted, so this is per-user availability, not the policy-wide free budget)`}
                </div>
                {utilizationPct !== null ? (
                  <div style={{ marginTop: 14 }}>
                    <ProgressBar value={utilizationPct} tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'} />
                    <div className="stat-sub" style={{ marginTop: 6 }}>
                      {utilizationPct.toFixed(1)}% of the sponsor budget spent
                    </div>
                  </div>
                ) : null}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <BudgetDonut total={budget.data.total} spent={budget.data.spent} />
              </div>
            </div>
          </Card>

          {/* Metric cards — every value names its source */}
          <div className="metric-grid section-gap">
            <MetricCard
              label="Total sponsored gas"
              icon="gauge"
              value={ops?.totalGas !== null && ops?.totalGas !== undefined ? `${ops.totalGas.toString()} gas` : '—'}
              sub={
                ops?.totalGas !== null && ops?.totalGas !== undefined
                  ? `Validation + postOp gas, ${ops.gasRows} included op(s) in the window`
                  : demo
                    ? 'No included op with observable gas in the window'
                    : 'Not available — the gas split is not observable from EntryPoint logs'
              }
              source={ops?.totalGas !== null && ops?.totalGas !== undefined ? ops.source : 'unavailable'}
            />
            <MetricCard
              label="Sponsored operations"
              icon="activity"
              value={ops !== null ? String(ops.total) : '—'}
              sub={ops?.note ?? 'Operations history unavailable'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Successful / failed"
              icon="check"
              value={ops !== null ? `${ops.included} / ${ops.failed}` : '—'}
              sub={ops !== null ? `${ops.rejectedPreflight} rejected preflight · ${ops.rejectedOnchain} rejected/reverted on-chain · ${ops.failedBundle} failed (bundle reverted)` : 'No operation history available'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Success rate"
              icon="chart"
              value={ops?.successRate !== null && ops?.successRate !== undefined ? `${ops.successRate.toFixed(1)}%` : '—'}
              sub={ops !== null ? `${ops.included} of ${ops.total} ops succeeded` : 'No operation history available'}
              source={ops?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Avg gas / operation"
              icon="gauge"
              iconTone="blue"
              value={ops?.avgGas !== null && ops?.avgGas !== undefined ? `${ops.avgGas.toString()} gas` : '—'}
              sub={
                ops?.avgGas !== null && ops?.avgGas !== undefined
                  ? `Mean validation + postOp gas over ${ops.gasRows} included op(s)`
                  : 'Not available live — gas split is not observable; demo rows carry illustrative values'
              }
              source={ops?.avgGas !== null && ops?.avgGas !== undefined ? ops.source : 'unavailable'}
            />
            <MetricCard
              label="Sponsor balance"
              icon="wallet"
              value={paymaster.data ? formatWeiShort(paymaster.data.deposit) : '—'}
              sub="EntryPoint deposit — the physical backstop behind the registry budget"
              source={paymaster.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Remaining quota"
              icon="layers"
              value={quota.data ? (quota.data.baseUnlimited ? 'Unlimited' : formatWeiShort(quota.data.combinedRemaining)) : '—'}
              sub={quota.data ? `Base ${formatWeiShort(quota.data.baseRemaining)} + stream accrued ${formatWeiShort(quota.data.streamAccrued)}` : 'Quota unavailable for this query'}
              source={quota.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Active policies"
              icon="doc"
              value={policy.data ? (policy.data.active ? '1' : '0') : '—'}
              sub={policy.data ? 'Queried policy only — the dashboard inspects one policy per query; no registry-wide count exists (no indexer)' : 'Policy unavailable for this query'}
              source={policy.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Security events"
              icon="shield"
              iconTone={criticalCount !== null && criticalCount > 0 ? 'bad' : ''}
              value={eventCount === null ? '—' : String(eventCount)}
              sub={
                events.data?.unavailableReason
                  ? 'Event history unavailable — no indexer'
                  : rejectedCount !== null
                    ? `${rejectedCount} rejection(s)${criticalCount !== null && criticalCount > 0 ? ` · ${criticalCount} critical` : ''} in the window`
                    : 'Security events unavailable'
              }
              source={events.data ? (events.data.unavailableReason ? 'unavailable' : src) : 'unavailable'}
            />
          </div>

          {/* Verified live UserOps — live mode only, bounded record */}
          {!demo ? (
            <Card className="section-gap">
              <CardHead
                title="Verified live UserOperations"
                sub="The only live history this dashboard can state — Phase 8.5.76 live proof (no indexer exists)"
                right={<Badge tone="info">Verified record</Badge>}
              />
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>Op</th><th>Paymaster</th><th>Block</th><th>Outcome</th><th>actualGasCost</th><th>Settled cost</th><th>I1 (computed)</th><th>Verify</th></tr>
                  </thead>
                  <tbody>
                    {LIVE_OPS.map((op) => {
                      const acct = opAccounting(op);
                      const short = op.tag.split('-')[0];
                      return (
                        <tr key={op.tag}>
                          <td><strong>{short}</strong></td>
                          <td>{op.paymasterKind}</td>
                          <td className="num">{op.handleOpsTx.block.toLocaleString()}</td>
                          <td>
                            <Badge tone={op.handleOpsTx.status === 1 ? 'success' : 'danger'}>
                              {op.handleOpsTx.status === 1 ? 'Included' : 'Failed (status 0)'}
                            </Badge>
                          </td>
                          <td className="num">{op.uoe ? formatGwei(op.uoe.actualGasCostGwei) : '—'}</td>
                          <td className="num">{acct ? formatGwei(acct.settledGwei) : '—'}</td>
                          <td className="secondary" style={{ fontSize: 12.5 }}>
                            {acct === null
                              ? 'No settlement — nothing to reconcile (bundle tx reverted, 0 logs).'
                              : acct.identityHolds
                                ? `Holds: ${formatGwei(acct.realisedGwei)} realised + ${formatGwei(acct.unspentGwei)} unspent = ${formatGwei(acct.settledGwei)} settled`
                                : `FAILS: difference ${formatGwei(acct.differenceGwei)}`}
                          </td>
                          <td>
                            <a href="#/transactions" onClick={() => { try { sessionStorage.setItem('gaspass-tx-hash-prefill', op.userOpHash); } catch { /* ignore */ } }}>
                              Look up by hash
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
                Totals across the two successful ops (computed, not hardcoded):{' '}
                {formatGwei(liveTotals.realisedGwei)} realised + {formatGwei(liveTotals.unspentGwei)} unspent ={' '}
                {formatGwei(liveTotals.settledGwei)} settled ({formatGweiAsPhrs(liveTotals.settledGwei)});{' '}
                {formatGwei(liveTotals.releasedGwei)} released from reservations. I1 status above is
                computed per op by <code className="mono">opAccounting()</code> — never a hardcoded
                PASS. {liveFailures.length === 0
                  ? 'Computed check: every live invariant holds (I1 identity, SpendSettled consistency, reserve split, deposit delta, base-only settlement).'
                  : `Computed check FAILS: ${liveFailures.join('; ')}`}
                {' '}Source: {LIVE_EVIDENCE_SOURCE}. op1 failed with{' '}
                <code className="mono">FailedOp(0, &quot;AA95 out of gas&quot;)</code> — no
                UserOperationEvent, no settlement. PostOpRevertReason live decoding is NOT proven
                (no live instance) and is not claimed here.
              </p>
            </Card>
          ) : null}

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Security status" sub="Never “Protected” while the state is unknown" />
              <div className="row-flex">
                <Badge tone={security.tone}>{security.label}</Badge>
                {policy.data ? <Badge tone={policy.data.active ? 'success' : 'warning'}>{policy.data.active ? 'Policy active' : `Policy ${policy.data.policy.status}`}</Badge> : null}
                {paymaster.data ? <Badge tone={paymaster.data.isLive ? 'success' : 'warning'}>{paymaster.data.isLive ? 'Paymaster live' : 'Paymaster not live'}</Badge> : null}
              </div>
              <p className="secondary" style={{ marginTop: 10, fontSize: 13.5 }}>{security.note}</p>
              <div className="divider" />
              <dl className="kv">
                <dt>Policy</dt><dd>{policy.data ? `${policy.data.policy.status}${policy.data.expired ? ' · expired' : ''}` : '—'}</dd>
                <dt>Paymaster</dt><dd>{paymaster.data ? `${paymaster.data.mechanismId}${paymaster.data.paused ? ' · paused' : ''}` : '—'}</dd>
                <dt>EntryPoint deposit</dt><dd className="num">{paymaster.data ? formatWei(paymaster.data.deposit) : '—'}</dd>
                <dt>Rejected (recent)</dt><dd className="num">{rejectedCount === null ? '—' : `${rejectedCount} request(s)`}{criticalCount !== null && criticalCount > 0 ? ` · ${criticalCount} critical` : ''}</dd>
                <dt>Streams</dt>
                <dd>
                  {intel.data
                    ? intel.data.stream.mode === 'disabled'
                      ? 'OFF — no stream linked; sponsorship settles from base quota only'
                      : `Stream ${intel.data.stream.mode} · accrued ${formatWei(intel.data.stream.accruedQuota)}`
                    : '—'}
                </dd>
                <dt>I1 accounting</dt>
                <dd>
                  {intel.data ? (
                    <>
                      <Badge tone={intel.data.i1.status === 'healthy' ? 'success' : intel.data.i1.status === 'attention' ? 'warning' : 'danger'}>
                        {intel.data.i1.status.toUpperCase()}
                      </Badge>{' '}
                      <span className="num" style={{ fontSize: 12.5 }}>
                        residue {(intel.data.i1.residueWei / 1_000_000_000n).toString()} gwei
                        ({intel.data.i1.direction})
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
              </dl>
            </Card>

            {/* Sponsor budget allocation — from the budget read */}
            <Card>
              <CardHead title="Sponsor budget allocation" sub="Spent / reserved / available — from the budget read" />
              {budget.data.unlimited || !allocRows ? (
                <EmptyState title="Unlimited budget" body="This policy sets no global budget cap (sponsorBudget = 0), so there is no allocation to split." />
              ) : (
                <>
                  {allocRows.map((row) => (
                    <div className="alloc-row" key={row.label}>
                      <span className="alloc-label">{row.label}</span>
                      <span className="alloc-track"><span style={{ width: `${Math.min(100, row.pct)}%`, background: row.color }} /></span>
                      <span className="alloc-value">{formatWeiShort(row.value)} · {row.pct.toFixed(1)}%</span>
                    </div>
                  ))}
                  <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
                    Total {formatWei(budget.data.total)} · all policies spent{' '}
                    {formatWei(budget.data.totalSpentAllPolicies)}. “Available” is per-user
                    availability (total − spent − reserved for the queried user); other users’
                    reservations are not subtracted.
                  </p>
                </>
              )}
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <ChartCard
              title="Sponsorship spending over time"
              sub="Daily sponsor spend for the queried policy"
              actions={(
                <SegmentedControl
                  ariaLabel="Spending chart date range"
                  options={[{ value: '7' as const, label: '7 days' }, { value: '14' as const, label: '14 days' }]}
                  value={range}
                  onChange={setRange}
                />
              )}
              table={series.data && !series.data.unavailableReason ? (
                <table className="data">
                  <thead><tr><th>Date</th><th>Spent (PHRS)</th><th>Tx</th><th>Rejected</th></tr></thead>
                  <tbody>
                    {seriesPoints.map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td className="num">{phrs(p.spentWei).toFixed(4)}</td>
                        <td className="num">{p.txCount}</td>
                        <td className="num">{p.rejectedCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the chart, as a table."
            >
              {series.loading ? (
                <SkeletonCard />
              ) : series.error ? (
                <ErrorCard error={series.error} onRetry={series.reload} />
              ) : series.data?.unavailableReason ? (
                <EmptyState title="No spending history available" body={series.data.unavailableReason} />
              ) : series.data ? (
                <>
                  <SpendBars
                    points={seriesPoints.map((p) => ({
                      label: p.date,
                      value: phrs(p.spentWei),
                      secondary: p.rejectedCount,
                      txCount: p.txCount,
                    }))}
                  />
                  <div className="chart-legend" style={{ marginTop: 10 }}>
                    <span><i style={{ background: 'var(--brand)' }} />Daily spend (PHRS)</span>
                    <span>Hover a bar for tx / rejection counts</span>
                  </div>
                </>
              ) : null}
            </ChartCard>

            <ChartCard
              title="Transaction activity"
              sub="Sponsored operations per day for the queried policy"
              actions={(
                <SegmentedControl
                  ariaLabel="Activity chart date range"
                  options={[{ value: '7' as const, label: '7 days' }, { value: '14' as const, label: '14 days' }]}
                  value={activityRange}
                  onChange={setActivityRange}
                />
              )}
              table={series.data && !series.data.unavailableReason ? (
                <table className="data">
                  <thead><tr><th>Date</th><th>Transactions</th><th>Rejected</th></tr></thead>
                  <tbody>
                    {activityPoints.map((p) => (
                      <tr key={p.date}>
                        <td>{p.date}</td>
                        <td className="num">{p.txCount}</td>
                        <td className="num">{p.rejectedCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the chart, as a table."
            >
              {series.loading ? (
                <SkeletonCard />
              ) : series.error ? (
                <ErrorCard error={series.error} onRetry={series.reload} />
              ) : series.data?.unavailableReason ? (
                <EmptyState title="No activity history available" body={series.data.unavailableReason} />
              ) : series.data ? (
                <>
                  <CountBars
                    ariaLabel="Sponsored operations per day"
                    points={activityPoints.map((p) => ({
                      label: p.date,
                      value: p.txCount,
                      detail: `${p.rejectedCount} rejected`,
                    }))}
                  />
                  <div className="chart-legend" style={{ marginTop: 10 }}>
                    <span><i style={{ background: 'var(--brand)' }} />Transactions per day</span>
                    <span>Hover a bar for the rejected count</span>
                  </div>
                </>
              ) : null}
            </ChartCard>
          </div>

          <div className="grid cols-2 section-gap">
            <ChartCard
              title="Success / rejection / revert distribution"
              sub="Outcomes in the available operation history"
              table={ops ? (
                <table className="data">
                  <thead><tr><th>Outcome</th><th>Count</th><th>Share</th></tr></thead>
                  <tbody>
                    {([
                      { label: 'Included (success)', count: ops.included },
                      { label: 'Rejected preflight', count: ops.rejectedPreflight },
                      { label: 'Rejected / reverted on-chain', count: ops.rejectedOnchain },
                      { label: 'Failed (bundle reverted)', count: ops.failedBundle },
                    ] as const).map((r) => (
                      <tr key={r.label}>
                        <td>{r.label}</td>
                        <td className="num">{r.count}</td>
                        <td className="num">{ops.total > 0 ? `${((r.count / ops.total) * 100).toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : undefined}
              tableCaption="Same data as the distribution bar, as a table."
            >
              {txs.loading ? (
                <SkeletonCard />
              ) : txs.error ? (
                <ErrorCard error={txs.error} onRetry={txs.reload} />
              ) : ops ? (
                <>
                  <DistributionBar
                    ariaLabel="Operation outcome distribution"
                    segments={[
                      { label: 'Included', count: ops.included, color: 'var(--success)' },
                      { label: 'Rejected preflight', count: ops.rejectedPreflight, color: 'var(--warning)' },
                      { label: 'Rejected / reverted on-chain', count: ops.rejectedOnchain, color: 'var(--danger)' },
                      { label: 'Failed (bundle reverted)', count: ops.failedBundle, color: 'var(--warning)' },
                    ]}
                  />
                  <div className="chart-legend" style={{ marginTop: 12 }}>
                    <span><i style={{ background: 'var(--success)' }} />Included {ops.included}</span>
                    <span><i style={{ background: 'var(--warning)' }} />Rejected preflight {ops.rejectedPreflight}</span>
                    <span><i style={{ background: 'var(--danger)' }} />Rejected / reverted on-chain {ops.rejectedOnchain}</span>
                    <span><i style={{ background: 'var(--warning)' }} />Failed (bundle reverted) {ops.failedBundle}</span>
                  </div>
                  <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>{ops.note}</p>
                </>
              ) : (
                <EmptyState title="No operation history available" body="The transaction list is unavailable for this query, so no outcome distribution can be computed." />
              )}
            </ChartCard>

            <Card>
              <CardHead title="Policy utilization" sub="Budget spent vs remaining for the queried policy" />
              {budget.data.unlimited ? (
                <EmptyState title="Unlimited budget" body="This policy sets no global budget cap, so utilization has no denominator." />
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <BudgetDonut total={budget.data.total} spent={budget.data.spent} />
                  </div>
                  {utilizationPct !== null ? (
                    <div style={{ marginTop: 12 }}>
                      <ProgressBar value={utilizationPct} tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'} />
                      <div className="stat-sub" style={{ marginTop: 6 }}>
                        {utilizationPct.toFixed(1)}% of {formatWei(budget.data.total)} spent ·{' '}
                        {formatWei(budget.data.spent)} spent · {formatWei(budget.data.available)} available to the queried user
                      </div>
                    </div>
                  ) : null}
                  <div className="divider" />
                  <dl className="kv">
                    <dt>Queried user spent</dt><dd className="num">{quota.data ? formatWei(quota.data.userSpent) : '—'} · {quota.data ? `${quota.data.userTxCount.toString()} tx(s)` : ''}</dd>
                    <dt>Daily spent (user)</dt><dd className="num">{quota.data ? `${formatWei(quota.data.dailySpent)} · ${quota.data.dailyTxCount.toString()} tx(s)` : '—'}</dd>
                    <dt>Daily spend remaining</dt><dd className="num">{quota.data ? formatWei(quota.data.dailySpendRemaining) : '—'}</dd>
                    <dt>Daily tx remaining</dt><dd className="num">{quota.data ? quota.data.dailyTxRemaining.toString() : '—'}</dd>
                  </dl>
                </>
              )}
            </Card>
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Daily gas consumption" sub="Gas used per day — not available" />
              <EmptyState
                title="Daily gas consumption is not measured"
                body="The utilization series records PHRS spent and transaction counts per day — it has no gas column, and the validation/postOp gas split is not observable from EntryPoint logs. Daily spend and transaction activity are shown in the charts above instead; no gas series is invented here."
              />
            </Card>
            <Card>
              <CardHead title="Gas savings" sub="Sponsored vs unsponsored cost — not measured" />
              <EmptyState
                title="Gas savings are not measured"
                body="A saving needs an unsponsored baseline to compare against, and no such baseline exists for this deployment — the sponsored ops are the only ops, and their gas price is the network price. Reporting a savings figure would be invented. What is measured instead: total sponsored gas and sponsor cost, in the metric cards above."
              />
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead title="Recent security events" sub="Latest rejections, pauses, and activations" />
            {events.loading ? (
              <SkeletonCard />
            ) : events.error ? (
              <ErrorCard error={events.error} onRetry={events.reload} />
            ) : events.data?.unavailableReason ? (
              <EmptyState title="No security events available" body={events.data.unavailableReason} />
            ) : events.data && events.data.items.length === 0 ? (
              <EmptyState title="No security events" body="No rejections, pauses, or activations recorded for this policy in the available window." />
            ) : events.data ? (
              <ul className="list-plain">
                {events.data.items.slice(0, 5).map((e) => (
                  <li key={e.id}>
                    <div className="row-flex">
                      <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>
                        {e.severity.toUpperCase()}
                      </Badge>
                      <strong>{e.title}</strong>
                      <span className="spacer" />
                      <span className="muted num" style={{ fontSize: 12 }}>{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                    </div>
                    <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>{e.detail}</div>
                    {e.rejectionCode ? <div style={{ marginTop: 5 }}><Badge tone="neutral">{e.rejectionCode}</Badge></div> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="section-gap">
            <CardHead title="What this dashboard cannot show live" sub="Honest limits, stated where the data would be" />
            <ul className="list-plain">
              <li><strong>Detector alerts &amp; D2 fallback events:</strong> unavailable live — no detector feed is wired into the dashboard and no dedicated fallback event exists in the contracts. Run <code className="mono">detector/monitor/gaspass_monitor.py</code> for the live picture.</li>
              <li><strong>Full transaction history:</strong> unavailable live — no indexer over EntryPoint <code className="mono">UserOperationEvent</code> logs is configured. Only the three verified live ops above are stated, plus point lookups by hash in the Transaction Explorer.</li>
              <li><strong>Live-adapter path:</strong> not exercised against Atlantic — the dashboard never claims otherwise.</li>
              <li><strong>QuotaEngine:</strong> advisory-only by owner decision; the fully-configured engine is never fed / never passes validation (first-write consume ~243k gas exceeds the 150k forward stipend; <code className="mono">check()</code> 107,855 exceeds the 60k stipend). Quota figures on this screen come from the registry/paymaster reads, not the fully-configured QuotaEngine.</li>
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}
