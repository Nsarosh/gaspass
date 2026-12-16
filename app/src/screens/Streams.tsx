/** Screen D — Gas Streams (Phase 8.5.79 rework, Sergeant 2).
 *
 * Stream lifecycle as a visual interface: Created → Active → Paused →
 * Cancelled/Revoked → Settled, with stream configuration, lifecycle
 * history, remaining budget, settled spending, transaction hashes,
 * event timestamps, and fallback status.
 *
 * CRITICAL HONESTY RULE — streams are OFF on the live deployment:
 * the stream controller is the zero address (no controller, no pin),
 * all settled live UserOps settled base-only (stream portion 0), and the
 * stream-settled I1 variant is unproven. In live mode with no
 * controller configured this screen therefore shows an INFORMATIVE
 * DISABLED STATE — never fake charts, never empty widgets pretending
 * a stream exists. Demo mode still renders the demo stream, labelled
 * DEMO. A live deployment with a real controller configured renders
 * the full lifecycle UI.
 */
import { useEffect, useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { ZERO_ADDRESS } from '../config';
import { formatRemaining, formatTimestamp, formatWei, shortAddress } from '../format';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard } from '../components/ui';
import { CircularGauge, StackedBudgetChart } from '../components/charts';
import {
  LIVE_ADDRESSES,
  LIVE_OPS,
  OPEN_LIMITATIONS,
  explorerTxUrl,
  formatGwei,
  opAccounting,
} from '../data/liveEvidence';
import { ProvenanceLine } from '../components/TrustStatus';
import type { ScreenProps } from './common';
import type { StreamInspection } from '../adapter';

const LIFECYCLE_BADGE: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  ACCRUING: 'success',
  PAUSED: 'warning',
  CANCELLED: 'danger',
  ENDED: 'neutral',
  NOT_STARTED: 'info',
};

type StageState = 'done' | 'current' | 'failed' | 'not-reached' | 'not-applicable';

const LIFECYCLE_STAGES = ['Created', 'Active', 'Paused', 'Cancelled / Revoked', 'Settled'] as const;

/** Visual lifecycle stepper. In streams-OFF mode every stage is not-applicable. */
function LifecycleStepper({
  lifecycle,
  disabled,
}: {
  lifecycle: StreamInspection['lifecycle'] | null;
  disabled: boolean;
}) {
  const states: StageState[] = LIFECYCLE_STAGES.map((stage) => {
    if (disabled) return 'not-applicable';
    if (lifecycle === 'CANCELLED') {
      return stage === 'Cancelled / Revoked' ? 'failed' : stage === 'Created' || stage === 'Active' ? 'done' : 'not-reached';
    }
    if (lifecycle === 'PAUSED') {
      return stage === 'Paused' ? 'current' : stage === 'Created' || stage === 'Active' ? 'done' : 'not-reached';
    }
    if (lifecycle === 'ENDED') {
      return stage === 'Settled' ? 'current' : stage === 'Created' || stage === 'Active' ? 'done' : 'not-reached';
    }
    if (lifecycle === 'NOT_STARTED') {
      return stage === 'Created' ? 'current' : 'not-reached';
    }
    // ACCRUING (or unknown lifecycle with a linked stream): active.
    return stage === 'Active' ? 'current' : stage === 'Created' ? 'done' : 'not-reached';
  });
  const notes: Record<(typeof LIFECYCLE_STAGES)[number], string> = {
    Created: 'Stream created on the controller with an accrual rate and cap.',
    Active: 'Accruing quota over time; spending may draw from the stream.',
    Paused: 'Accrual frozen; spending from this stream is blocked while paused.',
    'Cancelled / Revoked': 'Terminal. Accrued quota is forfeited; postOp reverts instead of falling back to base (R-1).',
    Settled: 'Stream window ended; final spending reconciled against the stream ledger.',
  };
  return (
    <div className="flow" role="list" aria-label="Stream lifecycle">
      {LIFECYCLE_STAGES.map((stage, i) => (
        <div
          key={stage}
          className={`flow-step state-${states[i]}`}
          role="listitem"
        >
          <div className="flow-label">{stage}</div>
          <div className="flow-value">
            {states[i] === 'done'
              ? '✓ Done'
              : states[i] === 'current'
                ? '● Current'
                : states[i] === 'failed'
                  ? '✗ Reached (terminal)'
                  : states[i] === 'not-applicable'
                    ? '— Not applicable'
                    : '— Not reached'}
          </div>
          <div className="secondary text-12 mt-2">
            {disabled ? 'Streams are OFF — no stream exists to occupy this stage.' : notes[stage]}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Informative disabled state for streams-OFF live deployments. */
function StreamsOffPanel() {
  const settled = LIVE_OPS.filter((o) => o.settlement !== null);
  return (
    <div>
      <div className="banner info" role="note">
        <span>
          <strong>Streams are OFF on the live deployment.</strong> No stream controller is configured
          (zero address, no pin), so no stream exists, no quota accrues, and nothing here is a live
          stream. This panel states that plainly instead of showing fake charts or empty widgets.
        </span>
      </div>

      <Card className="section-gap">
        <CardHead
          title="Why there is no stream to show"
          sub="Deployment state verified in the dated Phase 8.5.76 live proof (2026-12-11); current reads above/below are separate"
        />
        <dl className="kv">
          <dt>Stream controller</dt>
          <dd className="mono">{LIVE_ADDRESSES.streamController} (zero address — none configured)</dd>
          <dt>Stream pin</dt>
          <dd>None — there is no controller to pin</dd>
          <dt>Streams linked</dt>
          <dd>0 — the quota read links no stream for any user</dd>
          <dt>Settlement mode</dt>
          <dd>Base-only — all settled verified live UserOps in the dated record (op2/op3/op4/op5, 2026-12-11/12) settled with stream portion 0</dd>
          <dt>Stream-settled I1</dt>
          <dd>Unproven — needs a stream controller plus a stream-settled op</dd>
        </dl>
        <p className="secondary text-13 mb-0">
          {OPEN_LIMITATIONS.streamsOff.body}
        </p>
        <ProvenanceLine provenance={{ kind: 'record', detail: 'Phase 8.5.76 live proof (2026-12-11, dated) — zero-address controller' }} />
      </Card>

      <Card className="section-gap">
        <CardHead
          title="Stream lifecycle — not applicable"
          sub="The lifecycle has no live instance while streams are OFF"
        />
        <LifecycleStepper lifecycle={null} disabled />
      </Card>

      <Card className="section-gap">
        <CardHead
          title="What the live ops did instead — base-only settlement"
          sub="The settled live UserOps (op2/op3/op4/op5). Fallback status: base-only by design, not by fallback — no D2 fallback event fired, because there was no stream to fall back from."
        />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th scope="col">Operation</th><th scope="col" className="num-right">Block</th><th scope="col">Transaction</th><th scope="col" className="num-right">Settled (base)</th><th scope="col" className="num-right">Stream portion</th><th scope="col">Fallback status</th></tr>
            </thead>
            <tbody>
              {settled.map((op) => {
                const a = opAccounting(op)!;
                return (
                  <tr key={op.tag}>
                    <td><strong>{op.tag}</strong><div className="muted text-12">{op.paymasterKind} paymaster</div></td>
                    <td className="num">{op.handleOpsTx.block}</td>
                    <td className="mono">
                      <a href={explorerTxUrl(op.handleOpsTx.hash)} target="_blank" rel="noreferrer" aria-label={`${shortAddress(op.handleOpsTx.hash)} — view ${op.tag} handleOps transaction ${op.handleOpsTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
                        {shortAddress(op.handleOpsTx.hash)}
                      </a>
                    </td>
                    <td className="num">{formatGwei(a.settledGwei)}</td>
                    <td className="num">0 gwei</td>
                    <td><Badge tone="neutral">Base-only by design</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="secondary text-125 mt-5 mb-0">
          Reserve transactions:{' '}
          {settled.map((op, i) => (
            <span key={op.tag}>
              {i > 0 ? ', ' : ''}{op.tag}{' '}
              <span className="mono">{shortAddress(op.reserveTx.hash)}</span>{' '}
              (block {op.reserveTx.block})
            </span>
          ))}
          . Full hashes are in the Accounting screen and in s1/results.json.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead title="What would turn streams on" sub="Owner / deployment decisions, not UI work" />
        <ul className="list-plain">
          <li>Deploy (or configure) a stream controller and pin it on the paymaster.</li>
          <li>Link a stream to a policy + user, then run a stream-settled UserOp to prove the stream-settled I1 variant.</li>
          <li>Until then, this screen stays in this disabled state — a stream is never drawn from demo or sample data in live mode.</li>
        </ul>
      </Card>
    </div>
  );
}

export function Streams({ adapter, query, refreshTick, connectionTick }: ScreenProps) {
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const connection = useLoad(() => adapter.getConnection(), [adapter, refreshTick, connectionTick]);
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const events = useLoad(
    () => (query.policyId ? adapter.listSecurityEvents(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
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

  // N18: countdown clock ticks every 30s (and on refresh) instead of
  // going stale between manual refreshes.
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    setNow(BigInt(Math.floor(Date.now() / 1000)));
    const id = window.setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 30_000);
    return () => window.clearInterval(id);
  }, [refreshTick]);
  const streamEvents = useMemo(
    () => (events.data?.items ?? []).filter((e) => e.kind === 'stream' || e.rejectionCode === 'STREAM_CANCELLED' || e.rejectionCode === 'STREAM_ERROR'),
    [events.data],
  );

  const rpcHealthy = adapter.source === 'demo' ? null : connection.data?.status === 'connected';
  const controller = paymaster.data?.streamControllerAddress ?? null;
  const streamsOffLive =
    adapter.source === 'live' &&
    paymaster.data !== null &&
    (controller === null || controller.toLowerCase() === ZERO_ADDRESS);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Gas Streams</h1>
        <p>Stream lifecycle — honestly OFF on the live deployment; demo stream labelled as sample data.</p>
      </div>

      {paymaster.loading ? (
        <SkeletonCard />
      ) : paymaster.error ? (
        <ErrorCard error={paymaster.error} onRetry={paymaster.reload} />
      ) : streamsOffLive ? (
        <StreamsOffPanel />
      ) : quota.loading || stream.loading ? (
        <SkeletonCard />
      ) : quota.error ? (
        <ErrorCard error={quota.error} onRetry={quota.reload} />
      ) : stream.error ? (
        <ErrorCard error={stream.error} onRetry={stream.reload} />
      ) : stream.data ? (
        <>
          {adapter.source === 'demo' ? (
            <div className="banner demo mb-7" role="note">
              <span>
                <strong>DEMO DATA.</strong> The stream below is invented sample data for exercising
                the UI — it is not a live stream. The live deployment has streams OFF (see the
                disabled state in live mode).
              </span>
            </div>
          ) : null}

          <Card>
            <CardHead title="Lifecycle" sub="Created → Active → Paused → Cancelled / Revoked → Settled" />
            <LifecycleStepper lifecycle={stream.data.lifecycle} disabled={false} />
          </Card>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead
                title="Stream state"
                sub={`Stream ${shortAddress(stream.data.stream.policyId)}`}
                right={<Badge tone={LIFECYCLE_BADGE[stream.data.lifecycle]}>{stream.data.lifecycle}</Badge>}
              />
              {stream.data.lifecycle === 'CANCELLED' ? (
                <div className="banner danger mb-5">
                  <span><strong>Cancelled — terminal.</strong> Accrued quota is forfeited (available reads 0). A cancelled stream never appears healthy and contributes no quota from the next validation.</span>
                </div>
              ) : null}
              {stream.data.lifecycle === 'PAUSED' ? (
                <div className="banner demo mb-5">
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
                <dt>End</dt><dd className="num">{formatTimestamp(stream.data.stream.endTime)} ({formatRemaining(stream.data.stream.endTime, now)})</dd>
                <dt>Paused</dt><dd>{stream.data.stream.paused ? `Yes — since ${formatTimestamp(stream.data.stream.pausedAt)}` : 'No'}</dd>
                <dt>Total paused</dt><dd className="num">{stream.data.stream.totalPaused.toString()}s inside the window</dd>
                <dt>Cancelled</dt><dd>{stream.data.cancelled ? <Badge tone="danger">Cancelled</Badge> : <Badge tone="success">No</Badge>}</dd>
              </dl>
            </Card>

            <div className="grid align-start">
              <Card>
                <CardHead title="Remaining budget" sub="Accrued quota against the stream cap" />
                <div className="row-flex row-center gap-lg">
                  <CircularGauge
                    fraction={stream.data.stream.cap === 0n ? 0 : Number(stream.data.available * 10000n / stream.data.stream.cap) / 10000}
                    centerLabel={stream.data.stream.cap === 0n ? '—' : `${Math.round(Number(stream.data.available * 100n / stream.data.stream.cap))}%`}
                    centerSub="accrued"
                    ariaLabel="Accrued quota as a percentage of the stream cap"
                  />
                  <div className="flex-1-min">
                    <StackedBudgetChart
                      segments={[
                        { label: 'Accrued available', value: Number(stream.data.available / 10n ** 12n), color: 'var(--chart-blue)', detail: formatWei(stream.data.available) },
                        { label: 'Spent', value: Number(stream.data.stream.spent / 10n ** 12n), color: 'var(--chart-sky)', detail: formatWei(stream.data.stream.spent) },
                      ]}
                      totalLabel="Cap — values shown in 10^12-wei units for charting; exact values are in the table"
                      emptyTitle="No stream budget to chart"
                      emptyBody="Accrued and spent are both zero for this stream."
                    />
                  </div>
                </div>
              </Card>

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
                  <div className="banner danger mt-6 mb-0">
                    <span><strong>RPC disconnected.</strong> Stream state is UNKNOWN — the last known values are not shown as current.</span>
                  </div>
                ) : null}
              </Card>

              <Card>
                <CardHead title="Remaining quota" sub="Base quota + stream accrued for the queried user" />
                {quota.data ? (
                  <dl className="kv">
                    <dt>Base remaining</dt><dd className="num">{quota.data.baseUnlimited ? 'Unlimited' : formatWei(quota.data.baseRemaining)}</dd>
                    <dt>Stream accrued</dt><dd className="num">{formatWei(quota.data.streamAccrued)}{quota.data.streamCancelled ? ' (cancelled — contributes 0)' : quota.data.streamPaused ? ' (paused — contributes 0)' : ''}</dd>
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
                      <span className="muted num text-12">{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                    </div>
                    <div className="secondary text-13">{e.detail}</div>
                  </div>
                ))}
              </div>
            )}
            <p className="muted text-125 mt-6 mb-0">
              Fallback status: {adapter.source === 'demo'
                ? 'demo data — any fallback rows above are labelled DEMO sample events.'
                : 'detector-inferred D2 fallback episodes are unavailable live (no dedicated fallback event in the contracts); observed fallback-kind events from the bounded browser-local feed are on Sponsor Intelligence.'}
            </p>
          </Card>
        </>
      ) : null}
    </div>
  );
}
