/** Screen D — Stream Monitor.
 *
 * Stream state, remaining quota, accrued quota, cancellation status,
 * connection health, lifecycle history. A cancelled, disconnected, or
 * invalid stream NEVER appears healthy: lifecycle is rendered from the
 * struct + explicit isStreamCancelled read (R-1), and a disconnected
 * RPC renders DISCONNECTED, never a stale "healthy". */
import { useMemo } from 'react';
import { useLoad } from '../hooks';
import { formatCountdown, formatTimestamp, formatWei, shortAddress } from '../format';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard } from '../components/ui';
import type { ScreenProps } from './common';

const LIFECYCLE_BADGE: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  ACCRUING: 'success',
  PAUSED: 'warning',
  CANCELLED: 'danger',
  ENDED: 'neutral',
  NOT_STARTED: 'info',
};

export function Streams({ adapter, query, refreshTick }: ScreenProps) {
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new Error('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick]);
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const events = useLoad(
    () => (query.policyId ? adapter.listSecurityEvents(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  // The stream to inspect: the query field wins; otherwise the stream
  // the paymaster links for (policy, user).
  const streamId = query.streamId ?? quota.data?.streamId ?? null;
  const stream = useLoad(
    () =>
      streamId
        ? adapter.getStream(streamId)
        : Promise.reject(new Error('No stream is linked for this policy and user.')),
    [adapter, streamId, refreshTick],
  );

  const now = useMemo(() => BigInt(Math.floor(Date.now() / 1000)), [refreshTick]);
  const streamEvents = useMemo(
    () => (events.data?.items ?? []).filter((e) => e.kind === 'stream' || e.rejectionCode === 'STREAM_CANCELLED' || e.rejectionCode === 'STREAM_ERROR'),
    [events.data],
  );

  const rpcHealthy = adapter.source === 'demo' ? null : connection.data?.status === 'connected';

  return (
    <div>
      <div className="page-head">
        <h1>Stream Monitor</h1>
        <p>Time-based quota streams and their lifecycle.</p>
      </div>

      {quota.loading || stream.loading ? (
        <SkeletonCard />
      ) : quota.error ? (
        <ErrorCard error={quota.error} onRetry={quota.reload} />
      ) : stream.error ? (
        <ErrorCard error={stream.error} onRetry={stream.reload} />
      ) : stream.data ? (
        <>
          <div className="grid cols-2">
            <Card>
              <CardHead
                title="Stream state"
                sub={`Stream ${shortAddress(stream.data.stream.policyId)}`}
                right={<Badge tone={LIFECYCLE_BADGE[stream.data.lifecycle]}>{stream.data.lifecycle}</Badge>}
              />
              {stream.data.lifecycle === 'CANCELLED' ? (
                <div className="banner danger" style={{ marginBottom: 12 }}>
                  <span><strong>Cancelled — terminal.</strong> Accrued quota is forfeited (available reads 0). A cancelled stream never appears healthy and contributes no quota from the next validation.</span>
                </div>
              ) : null}
              {stream.data.lifecycle === 'PAUSED' ? (
                <div className="banner demo" style={{ marginBottom: 12 }}>
                  <span><strong>Paused.</strong> Accrual is frozen and spending from this stream is blocked while paused.</span>
                </div>
              ) : null}
              <dl className="kv">
                <dt>Stream ID</dt><dd><span className="mono">{shortAddress(streamId ?? '')}</span> <CopyButton value={streamId ?? ''} label="Copy" /></dd>
                <dt>User</dt><dd className="mono">{shortAddress(stream.data.stream.user)}</dd>
                <dt>Accrual rate</dt><dd className="num">{formatWei(stream.data.stream.accrualRatePerSecond)} / second</dd>
                <dt>Cap</dt><dd className="num">{formatWei(stream.data.stream.cap)}</dd>
                <dt>Accrued available</dt><dd className="num"><strong>{formatWei(stream.data.available)}</strong></dd>
                <dt>Spent (cumulative)</dt><dd className="num">{formatWei(stream.data.stream.spent)}</dd>
                <dt>Start</dt><dd className="num">{formatTimestamp(stream.data.stream.startTime)}</dd>
                <dt>End</dt><dd className="num">{formatTimestamp(stream.data.stream.endTime)} ({formatCountdown(stream.data.stream.endTime, now)} remaining)</dd>
                <dt>Paused</dt><dd>{stream.data.stream.paused ? `Yes — since ${formatTimestamp(stream.data.stream.pausedAt)}` : 'No'}</dd>
                <dt>Total paused</dt><dd className="num">{stream.data.stream.totalPaused.toString()}s inside the window</dd>
                <dt>Cancelled</dt><dd>{stream.data.cancelled ? <Badge tone="danger">Cancelled</Badge> : <Badge tone="success">No</Badge>}</dd>
              </dl>
            </Card>

            <div className="grid" style={{ alignContent: 'start' }}>
              <Card>
                <CardHead title="Connection health" sub="Stream reads depend on the RPC and the controller wiring" />
                <dl className="kv">
                  <dt>RPC</dt>
                  <dd>
                    {adapter.source === 'demo' ? (
                      <Badge tone="neutral">DEMO — no connection</Badge>
                    ) : rpcHealthy === true ? (
                      <Badge tone="success">Connected</Badge>
                    ) : rpcHealthy === false ? (
                      <Badge tone="danger">DISCONNECTED</Badge>
                    ) : (
                      <Badge tone="neutral">UNKNOWN</Badge>
                    )}
                  </dd>
                  <dt>Stream controller</dt>
                  <dd className="mono">{paymaster.data?.streamControllerAddress ? shortAddress(paymaster.data.streamControllerAddress) : 'Not wired'}</dd>
                  <dt>Paymaster live</dt>
                  <dd>{paymaster.data ? (paymaster.data.isLive ? <Badge tone="success">Live</Badge> : <Badge tone="warning">Not live</Badge>) : '—'}</dd>
                </dl>
                {adapter.source === 'live' && rpcHealthy === false ? (
                  <div className="banner danger" style={{ marginTop: 12, marginBottom: 0 }}>
                    <span><strong>RPC disconnected.</strong> Stream state is UNKNOWN — the last known values are not shown as current.</span>
                  </div>
                ) : null}
              </Card>

              <Card>
                <CardHead title="Remaining quota" sub="Base quota + stream accrued for the queried user" />
                {quota.data ? (
                  <dl className="kv">
                    <dt>Base remaining</dt><dd className="num">{quota.data.baseUnlimited ? 'Unlimited' : formatWei(quota.data.baseRemaining)}</dd>
                    <dt>Stream accrued</dt><dd className="num">{formatWei(quota.data.streamAccrued)}{quota.data.streamCancelled ? ' (cancelled — contributes 0)' : ''}</dd>
                    <dt>Combined remaining</dt><dd className="num"><strong>{quota.data.baseUnlimited ? 'Unlimited' : formatWei(quota.data.combinedRemaining)}</strong></dd>
                    <dt>Stream paused</dt><dd>{quota.data.streamPaused ? 'Yes' : 'No'}</dd>
                  </dl>
                ) : (
                  <EmptyState title="Quota unavailable" body="The quota read failed — see the error above." />
                )}
              </Card>
            </div>
          </div>

          <Card className="section-gap">
            <CardHead title="Lifecycle history" sub="Stream-related security events for this policy" />
            {events.loading ? (
              <SkeletonCard />
            ) : events.error ? (
              <ErrorCard error={events.error} onRetry={events.reload} />
            ) : events.data?.unavailableReason ? (
              <EmptyState title="No lifecycle history available" body={events.data.unavailableReason} />
            ) : streamEvents.length === 0 ? (
              <EmptyState title="No stream events" body="No stream pauses, cancellations, or stream failures recorded for this policy in the available window." />
            ) : (
              <div className="timeline">
                {streamEvents.map((e) => (
                  <div key={e.id} className={`timeline-item sev-${e.severity}`}>
                    <div className="row-flex">
                      <strong>{e.title}</strong>
                      <span className="muted num" style={{ fontSize: 12 }}>{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                    </div>
                    <div className="secondary" style={{ fontSize: 13 }}>{e.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
