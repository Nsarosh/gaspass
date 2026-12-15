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
import { useMemo, useState, type ReactNode } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWei } from '../format';
import { PHAROS_ATLANTIC_CHAIN_ID } from '../config';
import { Card, CardHead, ErrorCard, SegmentedControl, SkeletonCard } from '../components/ui';
import { SpendBars, Sparkline, phrs } from '../components/charts';
import { ChartMeta, CostComparisonChart, EventHeatmap, SettledCostSplit, SnapshotBanner } from '../components/visualizations';
import { LIVE_OPS, MONITOR_SNAPSHOT, accountingTotals, formatGwei, opAccounting } from '../data/liveEvidence';
import { snapshotPosture } from '../trust';
import type { ScreenProps } from './common';
import {
  ColumnPicker, DeltaCell, RankCell, SortableTh, TableToolbar, UnitToggle,
  formatAmountWei, useAmountUnit, usePersistedColumns, type ColumnDef, type SortDirection,
} from '../components/dataTable';

const DAILY_COLUMNS: ColumnDef[] = [
  { id: 'rank', label: '#', locked: true },
  { id: 'date', label: 'Date', locked: true },
  { id: 'spend', label: 'Spend', locked: true },
  { id: 'delta', label: 'Δ vs prev day' },
  { id: 'trend', label: 'Trend (trailing)' },
  { id: 'tx', label: 'Transactions' },
  { id: 'rejected', label: 'Rejected' },
];
type DailySortKey = 'date' | 'spend' | 'tx' | 'rejected';

/** Source label for one figure. The word is the claim: LIVE only for a
 *  current read, HISTORICAL · VERIFIED for the dated op record, DEMO
 *  for sample series, UNAVAILABLE / UNKNOWN when there is no figure —
 *  never a zero standing in for missing data. */
type MetricSource = 'HISTORICAL · VERIFIED' | 'DEMO · SAMPLE' | 'UNAVAILABLE' | 'UNKNOWN';

function SourceTag({ source }: { source: MetricSource }) {
  const cls =
    source === 'HISTORICAL · VERIFIED' ? 'record'
    : source === 'DEMO · SAMPLE' ? 'demo'
    : 'unavailable';
  return <span className={`badge ${cls}`}>{source}</span>;
}

/** One utilization figure as an editorial ledger row: what it means on
 *  the left, the number right-aligned in tabular mono, source last. */
function LedgerRow({ label, definition, value, source }: {
  label: string;
  definition: string;
  value: ReactNode;
  source: MetricSource;
}) {
  return (
    <div className="an-ledger-row">
      <div className="an-ledger-what">
        <span className="an-ledger-label">{label}</span>
        <span className="an-ledger-def">{definition}</span>
      </div>
      <div className="an-ledger-value num">{value}</div>
      <SourceTag source={source} />
    </div>
  );
}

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
  const [unit, setUnit] = useAmountUnit();
  const dailyCols = usePersistedColumns('analytics-daily', DAILY_COLUMNS);
  const [dailySort, setDailySort] = useState<{ key: DailySortKey; dir: SortDirection }>(
    { key: 'date', dir: 'descending' },
  );
  const sortDaily = (key: DailySortKey) =>
    setDailySort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'ascending' ? 'descending' : 'ascending' }
        : { key, dir: 'descending' },
    );
  const visibleItems = useMemo(
    () => (series.data?.items ?? []).slice(-Number(range)),
    [series.data, range],
  );

  // Daily-breakdown rows: delta vs the REAL previous day in the full
  // adapter series (first series day has no basis -> '—'), trailing
  // sparkline from real preceding days only. Nothing extrapolated.
  const dailyRows = useMemo(() => {
    const all = series.data?.items ?? [];
    const rows = visibleItems.map((p) => {
      const idx = all.findIndex((x) => x.date === p.date);
      return {
        ...p,
        previousSpendWei: idx > 0 ? all[idx - 1].spentWei : null,
        trailing: idx >= 0 ? all.slice(Math.max(0, idx - 6), idx + 1).map((x) => phrs(x.spentWei)) : [],
      };
    });
    const dir = dailySort.dir === 'ascending' ? 1 : -1;
    return rows.sort((a, b) => {
      switch (dailySort.key) {
        case 'spend': return dir * (a.spentWei < b.spentWei ? -1 : a.spentWei > b.spentWei ? 1 : 0);
        case 'tx': return dir * (a.txCount - b.txCount);
        case 'rejected': return dir * (a.rejectedCount - b.rejectedCount);
        default: return dir * a.date.localeCompare(b.date);
      }
    });
  }, [series.data, visibleItems, dailySort]);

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

  // Verified settled-cost record (Op2–Op5), computed from the recorded
  // op values in liveEvidence — historical evidence, not a live read.
  const evidence = accountingTotals();
  const realisedShare = evidence.settledGwei === 0n
    ? null
    : (Number(evidence.realisedGwei) / Number(evidence.settledGwei)) * 100;
  const unspentShare = evidence.settledGwei === 0n
    ? null
    : (Number(evidence.unspentGwei) / Number(evidence.settledGwei)) * 100;
  const snapshot = snapshotPosture();

  // What the utilization series actually is in this session. Live mode
  // has no indexer, so there is no live utilization figure on this
  // route at all — the header says so instead of implying freshness.
  const seriesSource: MetricSource = series.loading || series.error
    ? 'UNKNOWN'
    : series.data?.unavailableReason
      ? 'UNAVAILABLE'
      : adapter.source === 'demo'
        ? 'DEMO · SAMPLE'
        : 'UNKNOWN';
  const seriesState = series.loading
    ? 'Loading — no figure claimed yet'
    : series.error
      ? 'Read failed — UNKNOWN, not zero'
      : series.data?.unavailableReason
        ? 'UNKNOWN — no indexer; utilization history is not read live'
        : adapter.source === 'demo'
          ? 'DEMO sample series, generated in this browser'
          : 'UNKNOWN — no series returned';

  return (
    <div className="route-screen">
      {/* Header — editorial split: the story on the left, the terms of
          reading it (network, access, freshness) as a ledger rail. */}
      <header className="an-head">
        <div className="an-head-main">
          <p className="an-eyebrow">Sponsorship economics</p>
          <h1>Analytics</h1>
          <p className="an-lede">
            What sponsorship actually cost: how much of each reservation was
            realised, how much stayed unspent, and where the record stops.
            The settled-cost figures are the dated, verified Op2–Op5 record;
            day-by-day utilization has no live source and is never invented.
          </p>
        </div>
        <dl className="an-head-rail">
          <div><dt>Network</dt><dd>Pharos Atlantic Testnet · chain <span className="num">{PHAROS_ATLANTIC_CHAIN_ID}</span></dd></div>
          <div><dt>Access</dt><dd>Read-only — no wallet, signing, or transactions</dd></div>
          <div><dt>Utilization series</dt><dd>{seriesState}</dd></div>
          <div>
            <dt>Evidence record</dt>
            <dd>
              HISTORICAL · VERIFIED · 2026-12-11/12 · monitor snapshot block{' '}
              <span className="num">{snapshot.block.toLocaleString('en-US')}</span>{' '}
              (2026-12-11 ~04:04 Dhaka, snapshot {snapshot.ageLabel}) — dated
              record, not refreshed by this page
            </dd>
          </div>
        </dl>
      </header>

      {/* Key metrics — two sources, kept apart on purpose. First what
          happened (verified settled cost), then the utilization ledger
          whose source depends on the session. No blended totals. */}
      <section className="an-metrics" aria-labelledby="an-key-metrics">
        <div className="an-section-head">
          <h2 id="an-key-metrics">Key metrics</h2>
          <p>
            Every figure names its unit, definition, and source. Missing
            data reads UNAVAILABLE or UNKNOWN — never zero, never estimated.
          </p>
        </div>

        <div className="an-evidence">
          <div className="an-evidence-lead">
            <div className="an-figure-head">
              <span className="an-figure-label">Realised cost</span>
              <SourceTag source="HISTORICAL · VERIFIED" />
            </div>
            <p className="an-figure num">{formatGwei(evidence.realisedGwei)}</p>
            <p className="an-figure-note">
              {realisedShare === null ? 'Share of settled UNKNOWN' : `${realisedShare.toFixed(1)}% of settled cost`} —
              Σ <span className="mono">UserOperationEvent.actualGasCost</span> across
              Op2–Op5. This is the gas cost that actually landed; the rest of
              each reservation was reserve, not spend.
            </p>
          </div>
          <div className="an-evidence-side">
            <LedgerRow
              label="Settled cost"
              definition="Σ SpendSettled.basePortion, Op2–Op5 · gwei"
              value={formatGwei(evidence.settledGwei)}
              source="HISTORICAL · VERIFIED"
            />
            <LedgerRow
              label="Unspent reserve"
              definition={`Σ (postOp reserve − EntryPoint postOp share)${unspentShare === null ? '' : ` · ${unspentShare.toFixed(1)}% of settled`} · gwei — realised + unspent = settled (I1)`}
              value={formatGwei(evidence.unspentGwei)}
              source="HISTORICAL · VERIFIED"
            />
            <LedgerRow
              label="Settled operations"
              definition="Op2–Op5 settled; Op1 reverted (AA95 out of gas) with no settlement · count"
              value={`${evidence.settledOps} of ${LIVE_OPS.length}`}
              source="HISTORICAL · VERIFIED"
            />
          </div>
        </div>
        <p className="an-source-note">
          Source: dated live-evidence record (2026-12-11/12), totals computed
          in this browser from the recorded per-op values — HISTORICAL, not a
          live RPC read, and not extrapolated beyond these five operations.
        </p>

        <div className="an-utilization">
          <div className="an-util-head">
            <h3>Utilization — last {range} days</h3>
            <p>
              {seriesSource === 'DEMO · SAMPLE'
                ? 'Sample series from the demo adapter; follows the 7 / 14-day selector below. Not chain history.'
                : seriesSource === 'UNAVAILABLE'
                  ? 'No indexer exists, so live utilization cannot be read. The figures are unavailable — not zero.'
                  : 'No utilization figure is claimed until the series read resolves.'}
            </p>
          </div>
          <LedgerRow
            label={`Spend (${range} days)`}
            definition="Σ daily spentWei over the selected range · PHRS (4-decimal display)"
            value={series.data && !series.data.unavailableReason ? formatWei(totals.spend) : 'UNKNOWN'}
            source={seriesSource}
          />
          <LedgerRow
            label="Transactions"
            definition={`Σ txCount, ${range} days · included UserOps (count)`}
            value={series.data && !series.data.unavailableReason ? String(totals.tx) : 'UNKNOWN'}
            source={seriesSource}
          />
          <LedgerRow
            label="Rejected"
            definition={series.data && !series.data.unavailableReason
              ? `Σ rejectedCount · count — ${totals.rejectionRate.toFixed(1)}% of all attempts (rejected ÷ (transactions + rejected))`
              : 'Σ rejectedCount · count and share of all attempts'}
            value={series.data && !series.data.unavailableReason ? String(totals.rejected) : 'UNKNOWN'}
            source={seriesSource}
          />
          <LedgerRow
            label="Avg daily spend"
            definition={`Spend ÷ ${range} days (integer wei division) · PHRS/day`}
            value={series.data && !series.data.unavailableReason ? formatWei(totals.avg) : 'UNKNOWN'}
            source={seriesSource}
          />
        </div>
      </section>

      {series.loading ? (
        <SkeletonCard />
      ) : series.error ? (
        <ErrorCard error={series.error} onRetry={series.reload} />
      ) : series.data?.unavailableReason ? (
        <Card>
          <CardHead
            title="Sponsorship Utilization"
            sub="Daily sponsor spend, transaction and rejection history for the selected policy"
            right={<span className="badge premium-status warning">UNKNOWN · NO INDEXER</span>}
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
          <div
            role="img"
            aria-label="Empty utilization chart: no daily series exists, so no bars are drawn. The value is UNKNOWN, not zero."
            style={{ border: '1px dashed var(--border-strong, var(--border))', borderRadius: 8, padding: '18px 16px', marginTop: 16, textAlign: 'center' }}
          >
            <strong>UNKNOWN — no daily series</strong>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              No bars are drawn because no utilization history exists to draw.
              An empty axis here means unmeasured, never zero spend.
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 40px', marginTop: 16 }}>
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <h3 style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', margin: '0 0 8px' }}>Known</h3>
              <ul className="muted" style={{ fontSize: 13.5, lineHeight: 1.65, margin: 0, paddingLeft: 18 }}>
                <li>The dated Op2–Op5 settled-cost record above (HISTORICAL · VERIFIED)</li>
                <li>Current deposits, quotas and policy state, read live on their own screens</li>
              </ul>
            </div>
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <h3 style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', margin: '0 0 8px' }}>Unknown</h3>
              <ul className="muted" style={{ fontSize: 13.5, lineHeight: 1.65, margin: 0, paddingLeft: 18 }}>
                <li>Daily spend, transaction and rejection counts over time</li>
                <li>Any trend, average, or forecast derived from that history</li>
              </ul>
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
            <TableToolbar caption={`Sorted by ${dailySort.key === 'date' ? 'date' : dailySort.key === 'spend' ? 'spend' : dailySort.key === 'tx' ? 'transactions' : 'rejected'}, ${dailySort.dir}`}>
              <UnitToggle unit={unit} onChange={setUnit} ariaLabel="Daily spend unit" />
              <ColumnPicker defs={DAILY_COLUMNS} visible={dailyCols.visible} onToggle={dailyCols.toggle} onReset={dailyCols.reset} tableLabel="Daily breakdown" />
            </TableToolbar>
            <div className="table-wrap">
              <table className="data dense" aria-label={`Daily sponsor spend. Spend in ${unit}, exact. Delta is versus the previous day in the adapter series; the first day has no basis and shows an em dash.`}>
                <thead>
                  <tr>
                    <th scope="col" className="num">#</th>
                    <SortableTh label="Date" active={dailySort.key === 'date'} direction={dailySort.dir} onSort={() => sortDaily('date')} />
                    <SortableTh label="Spend" numeric active={dailySort.key === 'spend'} direction={dailySort.dir} onSort={() => sortDaily('spend')} />
                    {dailyCols.isVisible('delta') ? <th scope="col" className="num">Δ vs prev day</th> : null}
                    {dailyCols.isVisible('trend') ? <th scope="col">Trend (trailing)</th> : null}
                    {dailyCols.isVisible('tx') ? (
                      <SortableTh label="Transactions" numeric active={dailySort.key === 'tx'} direction={dailySort.dir} onSort={() => sortDaily('tx')} />
                    ) : null}
                    {dailyCols.isVisible('rejected') ? (
                      <SortableTh label="Rejected" numeric active={dailySort.key === 'rejected'} direction={dailySort.dir} onSort={() => sortDaily('rejected')} />
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.map((p, i) => (
                    <tr key={p.date}>
                      <RankCell rank={i + 1} />
                      <td>{p.date}</td>
                      <td className="num">{formatAmountWei(p.spentWei, unit)}</td>
                      {dailyCols.isVisible('delta') ? (
                        <DeltaCell current={p.spentWei} previous={p.previousSpendWei} basisLabel="vs previous day" />
                      ) : null}
                      {dailyCols.isVisible('trend') ? (
                        <td><Sparkline values={p.trailing} width={96} height={28} label={`Trailing spend trend to ${p.date}`} /></td>
                      ) : null}
                      {dailyCols.isVisible('tx') ? <td className="num">{p.txCount}</td> : null}
                      {dailyCols.isVisible('rejected') ? <td className="num">{p.rejectedCount}</td> : null}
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
          panels below are the dated measured record (2026-12-11/12): the 5 I1-ledger UserOps (op1–op5; Dec-13 op6/quota proofs sit outside these panels and totals)
          and the monitor scan window [{MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')}–
          {MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')}] (snapshot pinned block
          34,357,252, ~04:04 Dhaka). Nothing is extrapolated from them; the bounded
          browser-local detector feed on Sponsor Intelligence / Risk Signals is a separate live scan and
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
