/** Analytics — sponsorship utilization over time.
 *
 * Demo mode: 14-day series from the adapter (labeled DEMO). Live mode:
 * no indexer exists, so the adapter reports the series unavailable and
 * this screen renders an explicit empty state — never invented history. */
import { useMemo } from 'react';
import { useLoad } from '../hooks';
import { formatWei } from '../format';
import { Card, CardHead, EmptyState, ErrorCard, SkeletonCard, Stat } from '../components/ui';
import { SpendBars, Sparkline, phrs } from '../components/charts';
import type { ScreenProps } from './common';

export function Analytics({ adapter, query, refreshTick }: ScreenProps) {
  const series = useLoad(
    () => (query.policyId ? adapter.getUtilizationSeries(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  const totals = useMemo(() => {
    const items = series.data?.items ?? [];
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
  }, [series.data]);

  return (
    <div>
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
          <EmptyState
            title="No utilization history available"
            body={series.data.unavailableReason}
          />
        </Card>
      ) : series.data ? (
        <>
          <div className="grid cols-4">
            <Card><Stat label="Spend (14 days)" value={formatWei(totals.spend)} sub="Total sponsor cost" /></Card>
            <Card><Stat label="Transactions" value={String(totals.tx)} sub="Included UserOps, 14 days" /></Card>
            <Card><Stat label="Rejected" value={String(totals.rejected)} sub={`${totals.rejectionRate.toFixed(1)}% of all attempts`} /></Card>
            <Card><Stat label="Avg daily spend" value={formatWei(totals.avg)} sub="14-day average" /></Card>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Daily sponsor spend"
              sub="Last 14 days — hover a bar for tx / rejection counts"
              right={<Sparkline values={series.data.items.map((p) => phrs(p.spentWei))} />}
            />
            <SpendBars
              points={series.data.items.map((p) => ({
                label: p.date,
                value: phrs(p.spentWei),
                secondary: p.rejectedCount,
                txCount: p.txCount,
              }))}
            />
            <div className="chart-legend" style={{ marginTop: 10 }}>
              <span><i style={{ background: 'var(--brand)' }} />Daily spend (PHRS)</span>
              <span>Rejections are counted per day in each bar tooltip</span>
            </div>
          </Card>

          <Card className="section-gap">
            <CardHead title="Daily breakdown" sub="Spend, transactions, and rejections per day" />
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Date</th><th style={{ textAlign: 'right' }}>Spend</th><th style={{ textAlign: 'right' }}>Transactions</th><th style={{ textAlign: 'right' }}>Rejected</th></tr>
                </thead>
                <tbody>
                  {[...series.data.items].reverse().map((p) => (
                    <tr key={p.date}>
                      <td>{p.date}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{formatWei(p.spentWei)}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{p.txCount}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{p.rejectedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
