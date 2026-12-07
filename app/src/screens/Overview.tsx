/** Screen A — Overview.
 *
 * Budget availability is the most visually prominent metric (hero card
 * + donut). Security status is NEVER "Protected" when the state is
 * unknown: demo mode, unverified live mode, or a disconnected RPC all
 * render UNKNOWN. "Protected" requires live + verified + paymaster live
 * + no critical recent events. */
import { useMemo } from 'react';
import { useLoad } from '../hooks';
import { formatWei, formatWeiShort } from '../format';
import { Badge, Card, CardHead, EmptyState, ErrorCard, ProgressBar, SkeletonCard, Stat } from '../components/ui';
import { BudgetDonut, SpendBars, phrs } from '../components/charts';
import type { ScreenProps } from './common';

export function Overview({ adapter, query, refreshTick }: ScreenProps) {
  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new Error('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const policy = useLoad(
    () =>
      query.policyId
        ? adapter.getPolicy(query.policyId)
        : Promise.reject(new Error('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new Error('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const events = useLoad(
    () =>
      query.policyId
        ? adapter.listSecurityEvents(query.policyId)
        : Promise.reject(new Error('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const series = useLoad(
    () =>
      query.policyId
        ? adapter.getUtilizationSeries(query.policyId)
        : Promise.reject(new Error('Enter a valid policy ID above.')),
    [adapter, query.policyId, refreshTick],
  );
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);

  const rejectedCount = useMemo(() => {
    if (!events.data) return null;
    return events.data.items.filter((e) => e.kind === 'rejection').length;
  }, [events.data]);
  const criticalCount = useMemo(() => {
    if (!events.data) return null;
    return events.data.items.filter((e) => e.severity === 'critical').length;
  }, [events.data]);

  const security = useMemo(() => {
    if (adapter.source === 'demo') {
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
      return { tone: 'success' as const, label: 'PROTECTED', note: 'Live, verified, paymaster live, no critical events.' };
    }
    return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Paymaster does not report live.' };
  }, [adapter.source, verification.data, paymaster.data, criticalCount]);

  const utilizationPct = useMemo(() => {
    if (!budget.data || budget.data.unlimited || budget.data.total === 0n) return null;
    return Number((budget.data.spent * 10000n) / budget.data.total) / 100;
  }, [budget.data]);

  const loading = budget.loading || policy.loading || paymaster.loading;
  const loadError = budget.error ?? policy.error ?? paymaster.error;

  return (
    <div>
      <div className="page-head">
        <h1>Overview</h1>
        <p>Sponsor budget, streams, and security at a glance.</p>
      </div>

      {loading ? (
        <div className="grid cols-4">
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

          <div className="grid cols-4 section-gap">
            <Card><Stat label="Total budget" value={budget.data.unlimited ? 'Unlimited' : formatWeiShort(budget.data.total)} sub="Policy sponsorBudget" /></Card>
            <Card><Stat label="Spent" value={formatWeiShort(budget.data.spent)} sub={`All policies: ${formatWeiShort(budget.data.totalSpentAllPolicies)}`} /></Card>
            <Card>
              <Stat
                label="Active streams"
                value={quota.data?.streamId ? (quota.data.streamCancelled ? '0' : quota.data.streamPaused ? '0 (paused)' : '1') : '0'}
                sub={quota.data?.streamId ? '1 stream linked to the queried user' : 'No stream linked to the queried user'}
              />
            </Card>
            <Card><Stat label="Rejected requests" value={rejectedCount === null ? '—' : String(rejectedCount)} sub="Security events of kind “rejection”" /></Card>
          </div>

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
              </dl>
            </Card>

            <Card>
              <CardHead title="Sponsorship utilization" sub="Daily sponsor spend, last 14 days" />
              {series.loading ? (
                <SkeletonCard />
              ) : series.error ? (
                <ErrorCard error={series.error} onRetry={series.reload} />
              ) : series.data?.unavailableReason ? (
                <EmptyState title="No utilization history available" body={series.data.unavailableReason} />
              ) : series.data ? (
                <>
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
                    <span>Hover a bar for tx / rejection counts</span>
                  </div>
                </>
              ) : null}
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
        </>
      ) : null}
    </div>
  );
}
