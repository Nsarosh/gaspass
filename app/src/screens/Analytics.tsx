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
import { Card, CardHead, EmptyState, ErrorCard, SegmentedControl, SkeletonCard } from '../components/ui';
import { DonutChart, SpendBars, Sparkline, phrs } from '../components/charts';
import { CostComparisonChart, EventHeatmap, SnapshotBanner } from '../components/visualizations';
import { LIVE_OPS, MONITOR_SNAPSHOT, accountingTotals, formatGwei, opAccounting } from '../data/liveEvidence';
import { ProvenanceLine } from '../components/TrustStatus';
import { snapshotPosture } from '../trust';
import type { ScreenProps } from './common';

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
function scanWindowHeatCells(): { label: string; count: number; title: string; severity: 'info' | 'warning' | 'critical' }[] {
  const { fromBlock, toBlock } = MONITOR_SNAPSHOT.window;
  const buckets = 14;
  const size = Math.ceil((toBlock - fromBlock + 1) / buckets);
  const cells: { label: string; count: number; title: string; severity: 'info' | 'warning' | 'critical' }[] = [];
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
          : `Blocks ${start.toLocaleString('en-US')}–${end.toLocaleString('en-US')}: ${ops.length} UserOp(s) — ${ops.map((o) => `${o.tag} (block ${o.handleOpsTx.block})`).join(', ')}`,
      severity: ops.some((o) => o.handleOpsTx.status === 0) ? 'critical' : 'info',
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
        ? 'UNAVAILABLE — no indexer; history is not read live'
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
            value={series.data && !series.data.unavailableReason ? formatWei(totals.spend) : '—'}
            source={seriesSource}
          />
          <LedgerRow
            label="Transactions"
            definition={`Σ txCount, ${range} days · included UserOps (count)`}
            value={series.data && !series.data.unavailableReason ? String(totals.tx) : '—'}
            source={seriesSource}
          />
          <LedgerRow
            label="Rejected"
            definition={series.data && !series.data.unavailableReason
              ? `Σ rejectedCount · count — ${totals.rejectionRate.toFixed(1)}% of all attempts (rejected ÷ (transactions + rejected))`
              : 'Σ rejectedCount · count and share of all attempts'}
            value={series.data && !series.data.unavailableReason ? String(totals.rejected) : '—'}
            source={seriesSource}
          />
          <LedgerRow
            label="Avg daily spend"
            definition={`Spend ÷ ${range} days (integer wei division) · PHRS/day`}
            value={series.data && !series.data.unavailableReason ? formatWei(totals.avg) : '—'}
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
          <EmptyState
            title="No utilization history available"
            body={series.data.unavailableReason}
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
            <ProvenanceLine provenance={{ kind: adapter.source === 'demo' ? 'demo' : 'onchain', detail: `utilization series, last ${range} days` }} />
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

      <div className="grid cols-2 section-gap">
        <Card>
          <CardHead title="Live cost comparison" sub="Worst-case reservation vs settled vs realised, per op (gwei)" />
          <CostComparisonChart
            ops={LIVE_OPS.map((op) => {
              const a = opAccounting(op);
              return {
                label: op.tag.replace('-singleton', '').replace('-unit', ''),
                worstCaseGwei: Number(op.worstCaseGwei),
                settledGwei: a === null ? null : Number(a.settledGwei),
                realisedGwei: a === null ? null : Number(a.realisedGwei),
              };
            })}
          />
        </Card>
        <Card>
          <CardHead title="Live settled-cost split" sub="Realised vs unspent reserve across the settled ops" />
          {(() => {
            const t = accountingTotals();
            return (
              <DonutChart
                segments={[
                  { label: 'Realised cost', value: Number(t.realisedGwei), color: 'var(--accent-blue)', detail: `${t.realisedGwei.toLocaleString('en-US')} gwei` },
                  { label: 'Unspent reserve', value: Number(t.unspentGwei), color: 'var(--brand)', detail: `${t.unspentGwei.toLocaleString('en-US')} gwei` },
                ]}
                centerLabel={`${t.settledGwei.toLocaleString('en-US')} gwei`}
                centerSub="settled total"
              />
            );
          })()}
        </Card>
      </div>

      <Card className="section-gap">
        <CardHead
          title="UserOp activity across the monitor scan window"
          sub={`Blocks ${MONITOR_SNAPSHOT.window.fromBlock.toLocaleString('en-US')} → ${MONITOR_SNAPSHOT.window.toBlock.toLocaleString('en-US')} — 3 transactions, all in the final bucket`}
        />
        <EventHeatmap cells={scanWindowHeatCells()} columns={14} />
        <p className="muted text-125 mt-5 mb-0">
          Sparse is honest: in this historical scan window, 26,618 blocks scanned, 2 successful
          UserOps + 1 reverted bundle tx, 0 PostOpRevertReason events, 0 malformed logs. A heatmap
          that looked busy would be invented. The two successes in the window are 75 blocks apart
          (op2 block 34,356,572; op3 block 34,356,647); op1 reverted at block 34,355,831. op4 (real
          target call, block 34,421,761) is outside this historical window and is in the cost panels above.
        </p>
        <ProvenanceLine provenance={{ kind: 'record', detail: `dated monitor snapshot 2026-12-11 ~04:04 Dhaka, block ${snapshotPosture().block.toLocaleString('en-US')}`, age: snapshotPosture().ageLabel }} />
      </Card>
    </div>
  );
}
