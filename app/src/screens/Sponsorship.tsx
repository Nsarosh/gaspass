/** Screen — Sponsorship (Phase 8.5.79, brief §4).
 *
 * Sponsor balance overview, deposit history, used / reserved /
 * available balance, settled cost, fee ceiling, budget utilization
 * meter, spending history, and the sponsorship transaction explorer
 * (summary here; the full explorer is the Transactions screen).
 *
 * Actual vs estimate vs indexed, labelled on every value:
 * - ACTUAL (on-chain read): EntryPoint deposit, policy caps, budget
 *   spent/total (registry views).
 * - ESTIMATE / DERIVED: the reserved and available figures — the
 *   registry has no global "reserved" counter; reserved-for-queried-
 *   user is a dashboard-side derivation (see adapter.ts Budget docs).
 * - INDEXED HISTORY: spending / deposit history from the adapter list
 *   methods. In live mode those are unavailable (no indexer) — the
 *   screen shows the reason, and the settled cost falls back to the
 *   verified live record (op2 + op3 + op4 + op5 settled costs, computed from
 *   `src/data/liveEvidence.ts`), never an invented history.
 * - Demo mode values are labelled DEMO throughout.
 *
 * Sensitive actions (pause, top-up, revoke) are shown DISABLED with
 * the reason: this dashboard is read-only and has no wallet. Every
 * visible button either works or is clearly disabled. */
import { useMemo } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatTimestamp, formatWei, formatWeiShort, shortAddress } from '../format';
import {
  Badge, Card, CardHead, CopyButton, EditorialHead, EditorialSectionHead, EmptyState, ErrorCard, MetricCard,
  ProgressBar, SkeletonCard, Stat, Tooltip, type SourceKind,
} from '../components/ui';
import { accountingTotals, formatGweiAsPhrs, LIVE_OPS, opAccounting } from '../data/liveEvidence';
import { ProvenanceLine } from '../components/TrustStatus';
import type { ScreenProps } from './common';

export function Sponsorship({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';
  const src: SourceKind = demo ? 'demo' : 'onchain';
  const policy = useLoad(
    () => (query.policyId ? adapter.getPolicy(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const budget = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getBudget(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const quota = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getQuota(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above.')),
    [adapter, query.policyId, query.user, refreshTick],
  );
  const history = useLoad(
    () => (query.policyId ? adapter.listPolicyHistory(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );
  const txs = useLoad(
    () => (query.policyId ? adapter.listTransactions(query.policyId) : Promise.reject(new NoQueryError('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  const utilizationPct = useMemo(() => {
    const b = budget.data;
    if (!b || b.unlimited || b.total === 0n) return null;
    return Number((b.spent * 10000n) / b.total) / 100;
  }, [budget.data]);

  /** Settled sponsor cost: adapter history when available, else the verified live record. */
  const settled = useMemo(() => {
    if (txs.data && !txs.data.unavailableReason) {
      const included = txs.data.items.filter((t) => t.status === 'included');
      const total = included.reduce((s, t) => s + t.totalCostWei, 0n);
      return {
        label: formatWei(total),
        note: `${included.length} included op(s) in the available history window`,
        source: 'demo' as SourceKind,
      };
    }
    if (!demo && txs.data?.unavailableReason) {
      const t = accountingTotals();
      return {
        label: formatGweiAsPhrs(t.settledGwei),
        note: 'Settled cost of the four successful verified live ops (op2 + op3 + op4 + op5, dated record 2026-12-11/12) — computed from that record, not from a history feed',
        source: 'record' as SourceKind,
      };
    }
    return null;
  }, [txs.data, demo]);

  const loading = policy.loading || paymaster.loading;
  const loadError = policy.error ?? paymaster.error;

  return (
    <div className="route-screen">
      <EditorialHead
        index="01"
        eyebrow="Budget ledger"
        title="Sponsorship"
        lede="Budget ledger — actual, derived, and settled figures kept apart, each with provenance."
      />

      {loading ? (
        <div className="metric-grid"><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>
      ) : loadError ? (
        <ErrorCard error={loadError} onRetry={() => { policy.reload(); paymaster.reload(); }} />
      ) : policy.data && paymaster.data ? (
        <>
          <EditorialSectionHead index="01" title="Budget ledger" sub="Actual on-chain reads vs derived estimates vs settled record" />
          {/* Balance overview — actual, derived, and settled, each labelled */}
          <div className="metric-grid">
            <MetricCard
              hero
              label="Sponsor balance"
              icon="wallet"
              value={formatWeiShort(paymaster.data.deposit)}
              sub="EntryPoint deposit — actual on-chain balance held for this paymaster"
              source={src}
            />
            <MetricCard
              label="Used (this policy)"
              icon="activity"
              value={budget.data ? formatWeiShort(budget.data.spent) : '—'}
              sub={budget.data ? `Cumulative spend under this policy · all policies: ${formatWeiShort(budget.data.totalSpentAllPolicies)}` : 'Budget unavailable for this query'}
              source={budget.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Reserved"
              icon="layers"
              value={budget.data ? formatWeiShort(budget.data.reservedForQueriedUser) : '—'}
              sub="Derived, not a contract value — worst-case exposure already committed to the queried user (their remaining quota)"
              source={budget.data ? 'estimate' : 'unavailable'}
            />
            <MetricCard
              label="Available"
              icon="check"
              value={budget.data ? (budget.data.unlimited ? 'Unlimited' : formatWeiShort(budget.data.available)) : '—'}
              sub="Derived: total − spent − reserved for the queried user. Per-user availability, not the policy-wide free budget"
              source={budget.data ? 'estimate' : 'unavailable'}
            />
            <MetricCard
              label="Settled cost"
              icon="doc"
              value={settled ? settled.label : '—'}
              sub={settled?.note ?? 'Settled cost unavailable for this query'}
              source={settled?.source ?? 'unavailable'}
            />
            <MetricCard
              label="Fee ceiling"
              icon="gauge"
              value={formatWeiShort(policy.data.policy.maxSpendPerTx)}
              sub={`Max sponsor spend per tx · gas ceiling ${policy.data.policy.maxGasPerTx.toString()} gas (0 = unlimited)`}
              source={src}
            />
            <MetricCard
              label="Remaining quota (user)"
              icon="clock"
              value={quota.data ? (quota.data.baseUnlimited ? 'Unlimited' : formatWeiShort(quota.data.combinedRemaining)) : '—'}
              sub={quota.data ? `Base ${formatWeiShort(quota.data.baseRemaining)} + stream accrued ${formatWeiShort(quota.data.streamAccrued)}` : 'Quota unavailable for this query'}
              source={quota.data ? src : 'unavailable'}
            />
            <MetricCard
              label="Paymaster status"
              icon="shield"
              iconTone={paymaster.data.paused ? 'warn' : ''}
              value={paymaster.data.paused ? 'Paused' : paymaster.data.isLive ? 'Live' : 'Not live'}
              sub={paymaster.data.paused ? 'Sponsorship is refused while paused' : paymaster.data.mechanismId}
              source={src}
            />
          </div>

          <ProvenanceLine provenance={{ kind: demo ? 'demo' : 'onchain', detail: demo ? 'all figures are sample data' : 'deposit/caps are reads; reserved & available are derived estimates' }} />
          {/* Budget utilization meter */}
          <Card className="section-gap" variant="cinematic">
            <CardHead
              index="02"
              eyebrow="Utilization"
              title="Budget utilization"
              sub="Spent vs total sponsor budget for this policy"
              right={utilizationPct !== null ? <Badge tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'}>{utilizationPct.toFixed(1)}% used</Badge> : <Badge tone="neutral">Unlimited</Badge>}
            />
            {budget.data && !budget.data.unlimited && utilizationPct !== null ? (
              <>
                <ProgressBar value={utilizationPct} tone={utilizationPct > 90 ? 'danger' : utilizationPct > 70 ? 'warning' : 'success'} />
                <div className="row-flex row-between mt-5">
                  <span className="secondary text-125">
                    Spent {formatWei(budget.data.spent)} of {formatWei(budget.data.total)}
                  </span>
                  <span className="secondary text-125">
                    Remaining (queried user) {formatWei(budget.data.available)}
                  </span>
                </div>
                <p className="secondary text-125 mt-4">
                  If the EntryPoint deposit above is lower than the remaining budget, the
                  EntryPoint itself rejects UserOps — the deposit is the physical backstop,
                  the budget is the registry cap.
                </p>
              </>
            ) : (
              <EmptyState title="No utilization meter" body="This policy sets no global budget cap (sponsorBudget = 0), so utilization has no denominator. The EntryPoint deposit above is still the binding backstop." />
            )}
          </Card>

          <div className="grid cols-2 section-gap">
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
                <dt>Registry</dt><dd className="mono">{paymaster.data.registryAddress ? shortAddress(paymaster.data.registryAddress) : 'Not wired'}</dd>
                <dt>Stream controller</dt><dd className="mono">{paymaster.data.streamControllerAddress ? shortAddress(paymaster.data.streamControllerAddress) : 'Not wired'}</dd>
              </dl>
            </Card>

            <Card>
              <CardHead index="03" eyebrow="Limits" title="Spending limits" sub="Per-transaction, per-user, and global bounds for this policy" />
              <div className="grid cols-2">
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
          </div>

          <div className="grid cols-2 section-gap">
            <Card>
              <CardHead index="04" eyebrow="History" title="Deposit history" sub="Top-ups and lifecycle events — history needs an indexer" />
              {history.loading ? <SkeletonCard /> : history.error ? <ErrorCard error={history.error} onRetry={history.reload} /> : history.data?.unavailableReason ? (
                <EmptyState title="No deposit history available" body={history.data.unavailableReason} />
              ) : history.data && history.data.items.length === 0 ? (
                <EmptyState title="No history" body="No lifecycle events recorded for this policy." />
              ) : history.data ? (
                <div className="timeline">
                  {history.data.items.map((h) => (
                    <div key={h.id} className="timeline-item sev-info">
                      <div className="row-flex"><strong>{h.kind}</strong><span className="muted num text-12">{new Date(Number(h.timestamp) * 1000).toLocaleString()}</span></div>
                      <div className="secondary text-13">{h.detail}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="secondary text-125 mt-5">
                Only the current deposit (metric card above) is an on-chain read. Past top-ups
                are history, not state — without an indexer they cannot be listed.
              </p>
            </Card>

            <Card>
              <CardHead
                title="Spending history"
                sub="Recent sponsored UserOperations — the explorer summary"
                right={<a href="#/transactions">Open Transaction Explorer →</a>}
              />
              {txs.loading ? <SkeletonCard /> : txs.error ? <ErrorCard error={txs.error} onRetry={txs.reload} /> : txs.data?.unavailableReason ? (
                demo ? (
                  <EmptyState title="No execution history available" body={txs.data.unavailableReason} />
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className="data table-compact">
                        <thead><tr><th scope="col">Op</th><th scope="col">Outcome</th><th scope="col" className="num-right">Settled cost</th></tr></thead>
                        <tbody>
                          {LIVE_OPS.map((op) => {
                            const acct = opAccounting(op);
                            return (
                              <tr key={op.tag}>
                                <td><strong>{op.tag.split('-')[0]}</strong> <span className="muted">· {op.paymasterKind}</span></td>
                                <td>
                                  <Badge tone={op.handleOpsTx.status === 1 ? 'success' : 'danger'}>
                                    {op.handleOpsTx.status === 1 ? 'Included' : 'Failed'}
                                  </Badge>
                                </td>
                                <td className="num">{acct ? formatGweiAsPhrs(acct.settledGwei) : '— (no settlement)'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <p className="secondary text-125 mt-5">
                      Live spending history is unavailable (no indexer). The table above is the
                      dated verified record (2026-12-11/12) — op1 failed with no settlement, op2 + op3 + op4 + op5
                      settled base-only (streams OFF; op4/op5 real target calls via direct handleOps, bundler
                      unproven). Verify any op by hash in the Transaction Explorer.
                    </p>
                  </>
                )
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
                      <div className="secondary text-13 mt-1">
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
            <CardHead index="05" eyebrow="Read-only" title="Sensitive actions" sub="On-chain writes — disabled in this read-only build" />
            <p className="secondary text-135 mb-5">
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
