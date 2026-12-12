/** Analytics — sponsorship utilization over time.
 *
 * Demo mode: 14-day series from the adapter (labeled DEMO). Live mode:
 * no indexer exists, so the adapter reports the series unavailable and
 * this screen renders an explicit empty state — never invented history.
 *
 * Phase 8.5.79 (Sergeant 2) addition: a "Live evidence" section built
 * ONLY from the five measured live UserOps (op1–op5) and
 * the monitor scan window. It renders in both modes, labelled as
 * evidence, because it is measured data — not adapter data.
 *
 * Phase 8.5.79 (Sergeant 3) addition: a date-range selector (7 / 14
 * days) that filters the adapter's 14-day series. It never fetches
 * more history — there is no indexer — and the totals follow the
 * selected range. */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWei } from '../format';
import { Card, CardHead, ErrorCard, SegmentedControl, SkeletonCard, Stat } from '../components/ui';
import { SpendBars, Sparkline, phrs } from '../components/charts';
import { ChartMeta, CostComparisonChart, EventHeatmap, SettledCostSplit, SnapshotBanner } from '../components/visualizations';
import { LIVE_OPS, MONITOR_SNAPSHOT, accountingTotals, opAccounting } from '../data/liveEvidence';
import { snapshotPosture } from '../trust';
import type { ScreenProps } from './common';

/** Buckets the monitor scan window into equal block ranges and counts
 *  the live UserOps per bucket. The ops in the scan window cluster in the final
 *  bucket — the heatmap shows that honestly instead of spreading them. */
function scanWindowHeatCells(): { label: string; count: number; title: string; severity: 'info' | 'warning' | 'critical'; mixed: boolean }[] {
  const { fromBlock, toBlock } = MONITOR_SNAPSHOT.window;
  const buckets = 14;
  const size = Math.ceil((toBlock - fromBlock + 1) / buckets);
  const cells: { label: string; count: number; title: string; severity: 'info' | 'warning' | 'critical'; mixed: boolean }[] = [];
  for (let i = 0; i < buckets; i++) {
    const start = fromBlock + i * size;
    const end = Math.min(toBlock, start + size - 1);
    const ops = LIVE_OPS.filter((o) => o.handleOpsTx.block >= start && o.handleOpsTx.block <= end);
    cells.push({
      label: `blocks ${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')}`,
      count: ops.length,
      title:
        ops.length === 0
          ? `Blocks ${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')}: 0 UserOps observed`
          : `Bucket ${i + 1} of ${buckets} · blocks ${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')}: ${ops.length} events — ${ops.map((o) => `${o.tag.replace(/-.*/, '').replace('op', 'Op')} ${o.handleOpsTx.status === 1 ? 'successful UserOp' : 'reverted bundle tx'} (block ${o.handleOpsTx.block.toLocaleString('en-US')})`).join('; ')}`,
      severity: ops.some((o) => o.handleOpsTx.status === 0) ? 'critical' : 'info',
      mixed:
        ops.some((o) => o.handleOpsTx.status === 0) && ops.some((o) => o.handleOpsTx.status === 1),
    });
  }
  return cells;
}

export function Analytics({ adapter, query, refreshTick }: ScreenProps) {
  const series = useLoad(
    () => (query.policyId ? adapter.getUtilizationSeries(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  // Date range (S3): filters the adapter's 14-day series; never fetches
  // more history (no indexer). Totals, chart, sparkline and table all
  // follow the selected range.
  const [range, setRange] = useState<'7' | '14'>('14');
  const visibleItems = useMemo(
    () => (series.data?.items ?? []).slice(-Number(range)),
    [series.data, range],
  );

  const totals = useMemo(() => {
    const items = visibleItems;
    return {
      spend: items.reduce((a, p) => a + p.spentWei, 0n),
      tx: items.reduce((a, p) => a + p.txCount, 0),
      rejected: items.reduce((a, p) => a + p.rejectedCount, 0),
      avg: items.length ? items.reduce((a, p) => a + p.spentWei, 0n) / BigInt(items.length) : 0n,
      rejectionRate: items.reduce((a, p) => a + p.txCount, 0) === 0
        ? 0
        : (items.reduce((a, p) => a + p.rejectedCount, 0) /
            (items.reduce((a, p) => a + p.txCount, 0) + items.reduce((a, p) => a + p.rejectedCount, 0))) * 100,
    };
  }, [visibleItems]);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Analytics</h1>
        <p>Sponsorship utilization over time.</p>
      </div>

      {series.loading ? (
        <SkeletonCard />
      ) : series.error ? (
        <ErrorCard error={series.error} onRetry={series.reload} />
      ) : series.data?.unavailableReason ? (
        <Card>
          <CardHead
            title="Sponsorship Utilization"
            sub="Daily sponsor spend, transaction and rejection history for the selected policy"
            right={<span className="badge premium-status warning">NO INDEXER CONFIGURED</span>}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 40px' }}>
            <div style={{ flex: '7 1 420px', minWidth: 0 }}>
              <p style={{ fontSize: 15, lineHeight: 1.55, margin: '4px 0 10px' }}>
                <strong>There is no utilization history to show — and this page will not invent one.</strong>{' '}
                {series.data.unavailableReason}
              </p>
              <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: '0 0 10px' }}>
                Why: the contracts hold current state (deposits, quotas, policies), not an enumerable
                history. Reconstructing spend over time requires an indexer that watches the EntryPoint
                contract's <code className="mono">UserOperationEvent</code> logs and attributes each
                settled operation to its paymaster and policy. No such indexer is configured for this
                deployment, so any daily series here would be fabricated.
              </p>
              <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: 0 }}>
                What you <em>can</em> verify today is below: the dated, measured record of the five live
                operations and the monitor scan window. That is evidence, not history — it does not
                refresh, and it does not extrapolate into a trend.
              </p>
            </div>
            <div style={{ flex: '5 1 260px', minWidth: 0 }}>
              <h3 style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', margin: '6px 0 8px' }}>
                Once an indexer is configured
              </h3>
              <ul className="muted" style={{ fontSize: 13.5, lineHeight: 1.65, margin: 0, paddingLeft: 18 }}>
                <li>Daily sponsor spend per policy, over a selectable range</li>
                <li>Included UserOp and rejection counts per day</li>
                <li>Average daily spend and rejection rate from real attempts</li>
                <li>Utilization against quota over time, not just current state</li>
              </ul>
              <h3 style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', margin: '18px 0 8px' }}>
                Where to configure it
              </h3>
              <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: '0 0 12px' }}>
                Network and EntryPoint configuration lives in the Developer Hub; deployment addresses
                and their status are read-only in Settings. An indexer is an operator-side service —
                there is no switch on this page that turns history on.
              </p>
              <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
                <a className="btn" href="#/developer">Developer Hub — network config</a>
                <a className="btn" href="#/settings">Settings — deployment status</a>
                <a className="btn" href="#/proof?tab=userops">Verified ops evidence</a>
              </div>
            </div>
          </div>
          <ChartMeta
            mode="UNAVAILABLE"
            source="live adapter — utilization series endpoint (no indexer behind it)"
            period="none — no history exists to bound"
            timestamp="checked on page load"
          />
        </Card>
      ) : series.data ? (
        <>
          <div className="kv-grid">
            <Card><Stat label={`Spend (${range} days)`} value={formatWei(totals.spend)} sub="Total sponsor cost" provenance={{ kind: adapter.source === 'demo' ? 'demo' : 'onchain' }} /></Card>
            <Card><Stat label="Transactions" value={String(totals.tx)} sub={`Included UserOps, ${range} days`} /></Card>
            <Card><Stat label="Rejected" value={String(totals.rejected)} sub={`${totals.rejectionRate.toFixed(1)}% of all attempts`} /></Card>
            <Card><Stat label="Avg daily spend" value={formatWei(totals.avg)} sub={`${range}-day average`} /></Card>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Daily sponsor spend"
              sub={`Last ${range} days — hover a bar for tx / rejection counts`}
              right={
                <div className="row-flex">
                  <SegmentedControl
                    ariaLabel="Date range"
                    options={[
                      { value: '7' as const, label: '7 days' },
                      { value: '14' as const, label: '14 days' },
                    ]}
                    value={range}
                    onChange={setRange}
                  />
                  <Sparkline values={visibleItems.map((p) => phrs(p.spentWei))} />
                </div>
              }
            />
            <SpendBars
              points={visibleItems.map((p) => ({
                label: p.date,
                value: phrs(p.spentWei),
                secondary: p.rejectedCount,
                txCount: p.txCount,
              }))}
            />
            <ChartMeta
              mode={adapter.source === 'demo' ? 'DEMO' : 'LIVE'}
              source={adapter.source === 'demo' ? 'demo adapter sample series (not chain data)' : 'live adapter utilization series'}
              period={`last ${range} days of the adapter's 14-day series`}
              timestamp={adapter.source === 'demo' ? 'sample data, no chain timestamp' : 'on page load'}
            />
            <div className="chart-legend mt-5">
              <span><i className="sw-brand" />Daily spend (PHRS)</span>
              <span>Rejections are counted per day in each bar tooltip</span>
              <span className="muted">The adapter supplies a 14-day series; the range selector filters it — it does not fetch more history (no indexer).</span>
            </div>
          </Card>

          <Card className="section-gap">
            <CardHead title="Daily breakdown" sub="Spend, transactions, and rejections per day" />
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th scope="col">Date</th><th scope="col" className="num-right">Spend</th><th scope="col" className="num-right">Transactions</th><th scope="col" className="num-right">Rejected</th></tr>
                </thead>
                <tbody>
                  {[...visibleItems].reverse().map((p) => (
                    <tr key={p.date}>
                      <td>{p.date}</td>
                      <td className="num num-right">{formatWei(p.spentWei)}</td>
                      <td className="num num-right">{p.txCount}</td>
                      <td className="num num-right">{p.rejectedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      {/* Live evidence — measured data only (Phase 8.5.76). Renders in
          both modes because it is evidence, not adapter data. */}
      <div className="section-gap">
        <SnapshotBanner title="Live evidence — dated measured record (2026-12-11/12)">
          The utilization series above is demo sample data (or unavailable live, no indexer). The
          panels below are the dated measured record (2026-12-11/12): the 5 verified live UserOps
          and the monitor scan window [{MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')}–
          {MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')}] (snapshot pinned block
          34,357,252, ~04:04 Dhaka). Nothing is extrapolated from them; the bounded
          browser-local detector feed on Sponsor/AI Intelligence is a separate live scan and
          does not refresh these panels.
        </SnapshotBanner>
      </div>

      <div className="section-gap" style={{ display: 'flex', flexWrap: 'wrap', gap: '28px 40px', alignItems: 'flex-start' }}>
        <div style={{ flex: '7 1 540px', minWidth: 0 }}>
        <Card>
          <CardHead
            title="Live Cost Comparison"
            sub="What each operation reserved at worst case, what settlement charged, and what execution actually realised — Gwei, per operation"
          />
          <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: '0 0 14px', maxWidth: '62ch' }}>
            Reservation is a ceiling, not a price: every op reserved the same 1,170,000 Gwei worst
            case, yet settled and realised costs land well below it. Op1 never settled at all — its
            bundle transaction reverted — so its settled and realised values are <strong>n/a</strong>,
            not zero.
          </p>
          <CostComparisonChart
            ops={LIVE_OPS.map((op, i) => {
              const a = opAccounting(op);
              return {
                label: `Op${i + 1}`,
                worstCaseGwei: Number(op.worstCaseGwei),
                settledGwei: a === null ? null : Number(a.settledGwei),
                realisedGwei: a === null ? null : Number(a.realisedGwei),
                outcome: op.handleOpsTx.status === 1 ? ('settled' as const) : ('failed' as const),
                detail: `${op.paymasterKind} · block ${op.handleOpsTx.block.toLocaleString('en-US')}${op.failureReason ? ' · AA95 out of gas' : ''}`,
              };
            })}
          />
          <ChartMeta
            mode="HISTORICAL"
            source="measured live operations Op1–Op5 (liveEvidence record, EntryPoint UserOperationEvent + settlement)"
            period="blocks 34,355,831–34,440,348"
            timestamp="measured record, 2026-12-11/12"
          />
        </Card>
        </div>

        <section aria-labelledby="settled-split-title" style={{ flex: '5 1 320px', minWidth: 0, paddingTop: 4 }}>
          <h2 id="settled-split-title" style={{ fontSize: 17, margin: '0 0 4px' }}>Settled Cost Split</h2>
          <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: '0 0 16px' }}>
            Of everything settlement charged across the four settled ops, how much was real
            execution cost — and how much was reserve headroom handed back unspent?
          </p>
          {(() => {
            const t = accountingTotals();
            return (
              <SettledCostSplit
                realisedGwei={t.realisedGwei}
                unspentGwei={t.unspentGwei}
                settledOps={t.settledOps}
              />
            );
          })()}
          <p className="muted" style={{ fontSize: 13, lineHeight: 1.6, margin: '14px 0 0' }}>
            The unspent share is the cost of certainty: reserving worst case up front is what makes
            sponsorship safe to offer, and roughly a third of it came back. Op1 is excluded — it
            never settled, so it contributes nothing to either side.
          </p>
          <ChartMeta
            mode="HISTORICAL"
            source="accounting totals over settled ops Op2–Op5 (liveEvidence record)"
            period="blocks 34,356,572–34,440,348"
            timestamp="measured record, 2026-12-11/12"
          />
        </section>
      </div>

      <Card className="section-gap">
        <CardHead
          title="UserOp activity across the monitor scan window"
          sub={`26,618 blocks scanned in 14 buckets — 3 events, all in the final bucket (bucket 14)`}
        />
        <p className="muted" style={{ fontSize: 13.5, lineHeight: 1.6, margin: '0 0 14px', maxWidth: '72ch' }}>
          Each cell is one bucket of roughly 1,900 consecutive blocks. Thirteen buckets observed
          nothing; the fourteenth holds everything. That clustering is the finding — activity was a
          short burst at the end of a long quiet window, not a steady rate — so the events are left
          exactly where they fell rather than spread for appearance.
        </p>
        <EventHeatmap
          cells={scanWindowHeatCells()}
          columns={14}
          startLabel={`block ${MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')}`}
          endLabel={`block ${MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')}`}
        />
        <p className="muted text-125 mt-5 mb-0">
          Sparse is honest: in this historical scan window, 26,618 blocks scanned, 2 successful
          UserOps + 1 reverted bundle tx, 0 PostOpRevertReason events, 0 malformed logs. A heatmap
          that looked busy would be invented. The two successes in the window are 75 blocks apart
          (op2 block 34,356,572; op3 block 34,356,647); op1 reverted at block 34,355,831. op4 (real
          target call, block 34,421,761) is outside this historical window and is in the cost panels above.
        </p>
        <ChartMeta
          mode="HISTORICAL"
          source="monitor scan of EntryPoint/paymaster logs (dated snapshot record)"
          period={`blocks ${MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')}–${MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')} · 26,618 blocks · 14 buckets`}
          timestamp={`snapshot pinned block ${snapshotPosture().block.toLocaleString('en-US')}, 2026-12-11 ~04:04 Dhaka (${snapshotPosture().ageLabel} ago)`}
        />
      </Card>
    </div>
  );
}
