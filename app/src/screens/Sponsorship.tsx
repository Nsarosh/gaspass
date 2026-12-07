/** Screen B — Sponsorship.
 *
 * Sponsor account, activation status, sponsor balance, spending limits,
 * activation + execution history. Sensitive actions (pause, top-up) are
 * shown DISABLED with the reason: this dashboard is read-only and has
 * no wallet. Every visible button either works or is clearly disabled. */
import { useLoad } from '../hooks';
import { formatTimestamp, formatWei, shortAddress } from '../format';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard, Stat, Tooltip } from '../components/ui';
import type { ScreenProps } from './common';

export function Sponsorship({ adapter, query, refreshTick }: ScreenProps) {
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const history = useLoad(
    () => (query.policyId ? adapter.listPolicyHistory(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const txs = useLoad(
    () => (query.policyId ? adapter.listTransactions(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  const loading = policy.loading || paymaster.loading;
  const loadError = policy.error ?? paymaster.error;

  return (
    <div>
      <div className="page-head">
        <h1>Sponsorship</h1>
        <p>Paymaster, sponsor account, limits, and history.</p>
      </div>

      {loading ? (
        <div className="grid cols-2"><SkeletonCard /><SkeletonCard /></div>
      ) : loadError ? (
        <ErrorCard error={loadError} onRetry={() => { policy.reload(); paymaster.reload(); }} />
      ) : policy.data && paymaster.data ? (
        <>
          <div className="grid cols-2">
            <Card>
              <CardHead
                title="Sponsor account"
                sub="Who funds and administers this policy"
                right={<Badge tone={policy.data.active ? 'success' : 'warning'}>{policy.data.active ? 'Active' : policy.data.policy.status}</Badge>}
              />
              <dl className="kv">
                <dt>Sponsor</dt>
                <dd>
                  <span className="mono">{shortAddress(policy.data.policy.sponsor)}</span>{' '}
                  <CopyButton value={policy.data.policy.sponsor} label="Copy" />
                </dd>
                <dt>Paymaster</dt>
                <dd>
                  <span className="mono">{shortAddress(policy.data.policy.paymaster)}</span>{' '}
                  <CopyButton value={policy.data.policy.paymaster} label="Copy" />
                </dd>
                <dt>Mechanism</dt><dd>{paymaster.data.mechanismId}</dd>
                <dt>Activation status</dt>
                <dd>
                  {policy.data.active ? (
                    <Badge tone="success">Activated — sponsoring now</Badge>
                  ) : (
                    <Badge tone="warning">Not sponsoring — {policy.data.policy.status}{policy.data.expired ? ' · expired' : ''}</Badge>
                  )}
                </dd>
                <dt>Policy expiry</dt>
                <dd className="num">{formatTimestamp(policy.data.policy.expiry)}</dd>
              </dl>
            </Card>

            <Card>
              <CardHead title="Sponsor balance" sub="PHRS the paymaster holds in the EntryPoint" />
              <Stat label="EntryPoint deposit" value={formatWei(paymaster.data.deposit)} hero sub="Physical backstop behind the registry budget — if this is lower than the remaining budget, the EntryPoint itself rejects UserOps." />
              <div className="divider" />
              <dl className="kv">
                <dt>Paymaster live</dt><dd>{paymaster.data.isLive ? <Badge tone="success">Live</Badge> : <Badge tone="warning">Not live</Badge>}</dd>
                <dt>Paused</dt><dd>{paymaster.data.paused ? <Badge tone="warning">Paused</Badge> : <Badge tone="success">Not paused</Badge>}</dd>
                <dt>Registry</dt><dd className="mono">{paymaster.data.registryAddress ? shortAddress(paymaster.data.registryAddress) : 'Not wired'}</dd>
                <dt>Stream controller</dt><dd className="mono">{paymaster.data.streamControllerAddress ? shortAddress(paymaster.data.streamControllerAddress) : 'Not wired'}</dd>
              </dl>
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead title="Spending limits" sub="Per-transaction, per-user, and global bounds for this policy" />
            <div className="grid cols-4">
              <Stat label="Max spend / tx" value={formatWei(policy.data.policy.maxSpendPerTx)} sub="0 = unlimited" />
              <Stat label="Per-user cap" value={formatWei(policy.data.policy.perUserCap)} sub="Lifetime per user" />
              <Stat label="Sponsor budget" value={formatWei(policy.data.policy.sponsorBudget)} sub="Global, all users" />
              <Stat label="Daily spend limit" value={formatWei(policy.data.policy.dailySpendLimit)} sub="Per user, per day" />
            </div>
            <div className="divider" />
            <dl className="kv">
              <dt>Max gas / tx</dt><dd className="num">{policy.data.policy.maxGasPerTx.toString()} gas (hard bound)</dd>
              <dt>Daily tx limit</dt><dd className="num">{policy.data.policy.dailyTxLimit === 0n ? 'Unlimited' : policy.data.policy.dailyTxLimit.toString()}</dd>
              <dt>Tx count cap</dt><dd className="num">{policy.data.policy.txCountCap === 0n ? 'Unlimited' : policy.data.policy.txCountCap.toString()}</dd>
              <dt>Time window</dt><dd className="num">{policy.data.policy.windowSeconds === 0n ? 'None' : `${policy.data.policy.windowSeconds.toString()}s · max ${policy.data.policy.maxTxPerWindow.toString()} tx`}</dd>
            </dl>
          </Card>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead title="Activation history" sub="Lifecycle events for this policy" />
              {history.loading ? <SkeletonCard /> : history.error ? <ErrorCard error={history.error} onRetry={history.reload} /> : history.data?.unavailableReason ? (
                <EmptyState title="No activation history available" body={history.data.unavailableReason} />
              ) : history.data && history.data.items.length === 0 ? (
                <EmptyState title="No history" body="No lifecycle events recorded for this policy." />
              ) : history.data ? (
                <div className="timeline">
                  {history.data.items.map((h) => (
                    <div key={h.id} className="timeline-item sev-info">
                      <div className="row-flex"><strong>{h.kind}</strong><span className="muted num" style={{ fontSize: 12 }}>{new Date(Number(h.timestamp) * 1000).toLocaleString()}</span></div>
                      <div className="secondary" style={{ fontSize: 13 }}>{h.detail}</div>
                    </div>
                  ))}
                </div>
              ) : null}
            </Card>

            <Card>
              <CardHead title="Execution history" sub="Recent sponsored UserOperations" />
              {txs.loading ? <SkeletonCard /> : txs.error ? <ErrorCard error={txs.error} onRetry={txs.reload} /> : txs.data?.unavailableReason ? (
                <EmptyState title="No execution history available" body={txs.data.unavailableReason} />
              ) : txs.data && txs.data.items.length === 0 ? (
                <EmptyState title="No executions" body="No UserOperations recorded for this policy in the available window." />
              ) : txs.data ? (
                <ul className="list-plain">
                  {txs.data.items.slice(0, 5).map((t) => (
                    <li key={t.userOpHash}>
                      <div className="row-flex">
                        <Badge tone={t.status === 'included' ? 'success' : t.status === 'rejected-preflight' ? 'warning' : 'danger'}>
                          {t.status === 'included' ? 'Included' : t.status === 'rejected-preflight' ? 'Rejected — preflight' : 'Rejected — on-chain'}
                        </Badge>
                        <span className="mono">{shortAddress(t.userOpHash)}</span>
                        <span className="spacer" />
                        <span className="num secondary">{formatWei(t.totalCostWei)}</span>
                      </div>
                      <div className="secondary" style={{ fontSize: 13, marginTop: 3 }}>
                        {new Date(Number(t.timestamp) * 1000).toLocaleString()}
                        {t.rejectionCode ? ` · ${t.rejectionCode}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>
          </div>

          <Card className="section-gap">
            <CardHead title="Sensitive actions" sub="On-chain writes — disabled in this read-only build" />
            <p className="secondary" style={{ fontSize: 13.5, marginBottom: 12 }}>
              This dashboard has no wallet and performs reads only. The actions below are shown
              so their availability is explicit — they cannot be executed from here.
            </p>
            <div className="row-flex">
              <span title="Requires a connected wallet — the dashboard is read-only">
                <button type="button" className="btn danger" disabled>Pause paymaster</button>
              </span>
              <Tooltip text="Pausing stops all sponsorship under this paymaster. It is an owner/guardian write and needs a wallet — not available in this read-only build." />
              <span title="Requires a connected wallet — the dashboard is read-only">
                <button type="button" className="btn" disabled>Top up EntryPoint deposit</button>
              </span>
              <Tooltip text="Depositing PHRS into the EntryPoint is an on-chain transfer from the sponsor wallet. Not available in this read-only build." />
              <span title="Requires a connected wallet — the dashboard is read-only">
                <button type="button" className="btn" disabled>Revoke policy</button>
              </span>
              <Tooltip text="Revocation is terminal — a revoked policy can never be re-activated. It is a sponsor write and needs a wallet." />
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
