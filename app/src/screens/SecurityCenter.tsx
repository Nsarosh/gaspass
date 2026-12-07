/** Screen G — Security Center, with Screen H — Attack Replay Center.
 *
 * Tabs:
 * - Overview: circuit breaker status (from the defender via the adapter
 *   — Sergeant 2's `getDefenderStatus`), rejection counts, failed
 *   authorization checks, attack-detection summary. Security posture is
 *   NEVER "Protected" while the state is unknown.
 * - Rejection reference: all 31 typed rejection reasons (sdk/src/errors.ts
 *   GasPassErrorCode) in the 7 brief categories, searchable + filterable,
 *   plus the UNKNOWN_ERROR fallback listed separately. Contract errors
 *   per code come from Sergeant 2's `rejections-reconciliation.ts`.
 * - Events: security event timeline.
 * - Attack replay: Sergeant 2's `AttackReplay` component (animated,
 *   step-through SIMULATIONS — local evaluations of the documented
 *   validation rules, never on-chain proof). Reused, not rebuilt. */
import { useMemo, useState } from 'react';
import { useLoad } from '../hooks';
import { REJECTION_CATEGORIES, REJECTION_REASONS, REJECTION_REASON_COUNT, type RejectionCategory } from '../rejections';
import { contractErrorsFor } from '../rejections-reconciliation';
import { Badge, Card, CardHead, EmptyState, ErrorCard, SkeletonCard, Stat } from '../components/ui';
import { AttackReplay } from './AttackReplay';
import type { ScreenProps } from './common';

type Tab = 'overview' | 'reference' | 'events' | 'replay';

export function SecurityCenter({ adapter, query, refreshTick }: ScreenProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const [refSearch, setRefSearch] = useState('');
  const [refCategory, setRefCategory] = useState<'all' | RejectionCategory>('all');

  const paymaster = useLoad(() => adapter.getPaymasterInfo(), [adapter, refreshTick]);
  const verification = useLoad(() => adapter.getVerification(), [adapter, refreshTick]);
  const defender = useLoad(() => adapter.getDefenderStatus(), [adapter, refreshTick]);
  const events = useLoad(
    () => (query.policyId ? adapter.listSecurityEvents(query.policyId) : Promise.reject(new Error('Enter a valid policy ID above.'))),
    [adapter, query.policyId, refreshTick],
  );

  const counts = useMemo(() => {
    const items = events.data?.items ?? [];
    return {
      rejections: items.filter((e) => e.kind === 'rejection').length,
      critical: items.filter((e) => e.severity === 'critical').length,
      authFailures: items.filter((e) => e.kind === 'authorization').length,
      circuitBreaker: items.filter((e) => e.kind === 'circuit-breaker').length,
    };
  }, [events.data]);

  const posture = useMemo(() => {
    if (adapter.source === 'demo') return { tone: 'neutral' as const, label: 'UNKNOWN', note: 'Demo data — security state is not verified against any chain.' };
    if (!verification.data?.verified) return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Deployment unverified — posture cannot be confirmed.' };
    if (defender.data?.halted || paymaster.data?.paused) return { tone: 'warning' as const, label: 'PAUSED', note: 'Paymaster paused or defender halted — sponsorship is refused.' };
    if (counts.critical > 0) return { tone: 'danger' as const, label: 'AT RISK', note: `${counts.critical} critical event(s) in the recent window.` };
    if (paymaster.data?.isLive) return { tone: 'success' as const, label: 'PROTECTED', note: 'Live, verified, defender not halted, no critical events.' };
    return { tone: 'warning' as const, label: 'UNKNOWN', note: 'Paymaster does not report live.' };
  }, [adapter.source, verification.data, defender.data, paymaster.data, counts.critical]);

  const refFiltered = useMemo(() => {
    const q = refSearch.trim().toLowerCase();
    return REJECTION_REASONS.filter((r) => {
      if (refCategory !== 'all' && r.category !== refCategory) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        contractErrorsFor(r.code).some((e) => e.toLowerCase().includes(q))
      );
    });
  }, [refSearch, refCategory]);

  return (
    <div>
      <div className="page-head">
        <h1>Security Center</h1>
        <p>Rejection reference, events, circuit breaker, and attack replay.</p>
      </div>

      <div className="tabs" role="tablist">
        {([
          ['overview', 'Overview'],
          ['reference', `Rejection reference (${REJECTION_REASON_COUNT})`],
          ['events', 'Event timeline'],
          ['replay', 'Attack Replay Center'],
        ] as [Tab, string][]).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="grid cols-2">
            <Card>
              <CardHead title="Security posture" sub="Never “Protected” while the state is unknown" />
              <div className="row-flex">
                <Badge tone={posture.tone}>{posture.label}</Badge>
                {paymaster.data ? <Badge tone={paymaster.data.isLive ? 'success' : 'warning'}>{paymaster.data.isLive ? 'Paymaster live' : 'Paymaster not live'}</Badge> : null}
                {paymaster.data?.paused ? <Badge tone="warning">Paused</Badge> : null}
              </div>
              <p className="secondary" style={{ marginTop: 10, fontSize: 13.5 }}>{posture.note}</p>
              <div className="divider" />
              <dl className="kv">
                <dt>Circuit breaker</dt>
                <dd>
                  {defender.loading ? (
                    'Loading…'
                  ) : defender.error ? (
                    <Badge tone="neutral">UNKNOWN — defender read failed</Badge>
                  ) : defender.data ? (
                    defender.data.circuitBreakerTripped || defender.data.halted ? (
                      <Badge tone="danger">
                        Tripped{defender.data.circuitBreakerReason ? ` — ${defender.data.circuitBreakerReason}` : ''}
                      </Badge>
                    ) : (
                      <Badge tone="success">Not tripped</Badge>
                    )
                  ) : (
                    <Badge tone="neutral">UNKNOWN — no defender configured</Badge>
                  )}
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    From the SelfDefendingController (isHalted / circuit breaker state). When no
                    defender is configured the state is UNKNOWN — never shown as protected.
                  </div>
                </dd>
                <dt>Defender halted</dt>
                <dd>{defender.data ? (defender.data.halted ? 'Yes' : 'No') : '—'}</dd>
                <dt>Global spend cap</dt>
                <dd className="num">{defender.data ? (defender.data.globalSpendCap === 0n ? 'Unlimited / disabled' : `${defender.data.globalSpendCap.toString()} wei`) : '—'}</dd>
                <dt>Spend-rate threshold</dt>
                <dd className="num">{defender.data ? (defender.data.spendRateThreshold === 0n ? 'Disabled' : `${defender.data.spendRateThreshold.toString()} wei/s over ${defender.data.spendRateWindow.toString()}s`) : '—'}</dd>
                <dt>Failed authorizations</dt><dd className="num">{counts.authFailures} event(s) in the recent window</dd>
                <dt>Rejected attempts</dt><dd className="num">{counts.rejections} in the recent window</dd>
                <dt>Critical events</dt><dd className="num">{counts.critical}</dd>
              </dl>
            </Card>
            <Card>
              <CardHead title="Attack detection" sub="What the system watches for" />
              <ul className="list-plain">
                <li><strong>Allowlist probing</strong> — repeated TARGET_NOT_ALLOWED / SELECTOR_NOT_ALLOWED rejections from one sender.</li>
                <li><strong>Quota draining</strong> — a sender burning quota at the window limit (RATE_LIMITED trips).</li>
                <li><strong>Stream games</strong> — cancel-then-spend patterns; R-1 makes postOp revert instead of falling back to base.</li>
                <li><strong>Entitlement churn</strong> — transfers followed by immediate sponsorship attempts (re-checked at validation).</li>
                <li><strong>Gas-limit inflation</strong> — UserOps at the maxGasPerTx edge; the bound is enforced on declared limits.</li>
              </ul>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                Detection today is the rejection log itself (Security Center → Event timeline). A dedicated
                anomaly feed needs an indexer and is not built yet.
              </p>
            </Card>
          </div>
          <div className="grid cols-4 section-gap">
            <Card><Stat label="Rejected attempts" value={String(counts.rejections)} sub="Recent window" /></Card>
            <Card><Stat label="Critical events" value={String(counts.critical)} sub="Recent window" /></Card>
            <Card><Stat label="Failed authorizations" value={String(counts.authFailures)} sub="Recent window" /></Card>
            <Card><Stat label="Circuit-breaker trips" value={String(counts.circuitBreaker)} sub="Recent window" /></Card>
          </div>
        </>
      ) : null}

      {tab === 'reference' ? (
        <Card>
          <CardHead
            title={`Rejection reference — ${REJECTION_REASON_COUNT} reasons + 1 fallback`}
            sub="Canonical SDK codes (sdk/src/errors.ts GasPassErrorCode), reconciled against the contract error declarations. The fallback UNKNOWN_ERROR is not itself a rejection reason."
          />
          <div className="field-row" style={{ marginBottom: 12 }}>
            <div className="field" style={{ flex: 2 }}>
              <input
                className="input"
                placeholder="Search by code, title, description, or contract error…"
                value={refSearch}
                onChange={(e) => setRefSearch(e.target.value)}
                aria-label="Search rejection reasons"
              />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <select className="input" value={refCategory} onChange={(e) => setRefCategory(e.target.value as typeof refCategory)} aria-label="Filter by category">
                <option value="all">All categories</option>
                {REJECTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          {refFiltered.length === 0 ? (
            <EmptyState title="No reasons match" body="Adjust the search or category filter." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Code</th><th>Category</th><th>What it means</th><th>Contract errors</th><th>Source</th><th>Step</th></tr>
                </thead>
                <tbody>
                  {refFiltered.map((r) => {
                    const contractErrors = contractErrorsFor(r.code);
                    return (
                      <tr key={r.code}>
                        <td>
                          <Badge tone={r.fallback ? 'neutral' : 'info'}>{r.code}</Badge>
                          {r.fallback ? <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>Fallback — not a rejection reason</div> : null}
                        </td>
                        <td>{r.category}</td>
                        <td>
                          <strong>{r.title}.</strong> <span className="secondary">{r.description}</span>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {contractErrors.length > 0 ? contractErrors.join(', ') : '—'}
                        </td>
                        <td>{r.source}</td>
                        <td className="num">{r.validationStep !== undefined ? `§2.2 step ${r.validationStep}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'events' ? (
        <Card>
          <CardHead title="Security event timeline" sub="Rejections, pauses, circuit-breaker trips, and activations" />
          {events.loading ? (
            <SkeletonCard />
          ) : events.error ? (
            <ErrorCard error={events.error} onRetry={events.reload} />
          ) : events.data?.unavailableReason ? (
            <EmptyState title="No security events available" body={events.data.unavailableReason} />
          ) : events.data && events.data.items.length === 0 ? (
            <EmptyState title="No security events" body="No events recorded for this policy in the available window." />
          ) : events.data ? (
            <div className="timeline">
              {events.data.items.map((e) => (
                <div key={e.id} className={`timeline-item sev-${e.severity}`}>
                  <div className="row-flex">
                    <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>{e.severity.toUpperCase()}</Badge>
                    <strong>{e.title}</strong>
                    <span className="muted num" style={{ fontSize: 12 }}>{new Date(Number(e.timestamp) * 1000).toLocaleString()}</span>
                  </div>
                  <div className="secondary" style={{ fontSize: 13 }}>{e.detail}</div>
                  {e.rejectionCode ? <div style={{ marginTop: 5 }}><Badge tone="neutral">{e.rejectionCode}</Badge></div> : null}
                </div>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === 'replay' ? (
        <AttackReplay demo={adapter.source === 'demo'} />
      ) : null}
    </div>
  );
}
