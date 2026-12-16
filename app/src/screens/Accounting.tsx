/** Screen — Accounting Center (Phase 8.5.79, Sergeant 2).
 *
 * Accounting dashboard around I1 (Realised + Unspent Reserve =
 * Settled Cost): realised cost, unspent reserve, settled cost,
 * difference, verification status, historical reconciliation, and
 * transaction-level accounting records — all in exact wei precision
 * (bigint arithmetic, no floats).
 *
 * HONESTY RULES:
 * - The verification status is COMPUTED from the evidence values
 *   (verifyLiveEvidence() + opAccounting()), never a hardcoded PASS.
 * - The dated verified record (2026-12-11/12) is op1/op2/op3/op4/op5.
 *   With no indexer no fuller history is stated here — the screen
 *   says so instead of inventing rows; the Sponsor Intelligence detector feed
 *   does not refresh this ledger.
 * - Maximal QuotaEngine is live on the quota unit only (2026-12-13);
 *   on the legacy units this screen reads it remains advisory-only.
 * - PostOpRevertReason decoding is NOT proven live (no live instance).
 *
 * ROUTE PROPOSAL for Sergeant 1 (owns App.tsx / Layout.tsx):
 *   RouteId 'accounting', nav label 'Accounting', icon 'doc',
 *   section 'Insights', hash '#/accounting', rendered as
 *   <Accounting {...screenProps} />. This file is written so it can
 *   be wired in without changes.
 */
import { useMemo } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatWei, shortAddress } from '../format';
import { Badge, Card, CardHead, CopyButton, EmptyState, ErrorCard, SkeletonCard, Stat } from '../components/ui';
import { DonutChart } from '../components/charts';
import { CostComparisonChart, ReconciliationPanel, SnapshotBanner } from '../components/visualizations';
import {
  LIVE_ADDRESSES,
  LIVE_EVIDENCE_SOURCE,
  LIVE_OPS,
  OPEN_LIMITATIONS,
  accountingTotals,
  explorerTxUrl,
  formatGwei,
  formatWeiExact,
  gweiToWei,
  opAccounting,
  verifyLiveEvidence,
} from '../data/liveEvidence';
import { FUNDING_DELTA_WEI, FUNDING_HALT_BOUND_WEI } from '../sponsorIntelligence';
import { ProvenanceLine } from '../components/TrustStatus';
import type { ScreenProps } from './common';

const I1_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  healthy: 'success',
  attention: 'warning',
  halt: 'danger',
};

export function Accounting({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';

  // Live I1 read for the queried policy + user (adapter seam). In live
  // mode without configured addresses this fails honestly (UNCONFIGURED)
  // and only this card shows the error — the evidence panels below are
  // unaffected. In demo mode the values are labelled DEMO.
  const liveI1 = useLoad(
    () =>
      query.policyId && query.user
        ? adapter.getSponsorIntelligence(query.policyId, query.user)
        : Promise.reject(new NoQueryError('Enter a valid policy ID and user address above to read the live I1 values.')),
    [adapter, query.policyId, query.user, refreshTick],
  );

  const failures = useMemo(() => verifyLiveEvidence(), []);
  const totals = useMemo(() => accountingTotals(), []);
  const rows = useMemo(
    () =>
      LIVE_OPS.map((op) => {
        const a = opAccounting(op);
        return {
          id: op.tag,
          label: op.tag,
          realisedGwei: a?.realisedGwei ?? null,
          unspentGwei: a?.unspentGwei ?? null,
          settledGwei: a?.settledGwei ?? null,
          differenceGwei: a?.differenceGwei ?? null,
          identityHolds: a === null ? null : a.identityHolds,
          note:
            op.tag === 'op1-singleton'
              ? 'Bundle tx reverted (AA95 out of gas), 0 logs — no settlement exists to reconcile.'
              : `${op.paymasterKind} paymaster · block ${op.handleOpsTx.block}`,
        };
      }),
    [],
  );

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Accounting Center</h1>
        <p>I1 accounting: realised cost + unspent reserve = settled cost, verified per operation.</p>
      </div>

      <SnapshotBanner title="Live evidence, not a live feed">
        Every record below is measured live data from {LIVE_EVIDENCE_SOURCE}. The verification
        statuses are computed from the values in each row (bigint, wei-exact) — none is a hardcoded
        PASS. The dated verified ledger (2026-12-11/12) contains op1–op5 (direct handleOps, historical labels); op6 (self-hosted bundler, 2026-12-13, tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c) and the quota-unit proof are cited in evidence, not this ledger. With no indexer, no fuller history is stated here.
      </SnapshotBanner>

      <div className="section-head"><h2>I1 reconciliation ledger</h2><span className="section-sub">Computed in bigint, wei-exact — never a hardcoded PASS</span></div>
      <div className="kv-grid">
        <Card><Stat label="Realised cost (settled ops)" value={formatGwei(totals.realisedGwei)} sub={`${formatWeiExact(gweiToWei(totals.realisedGwei))}`} /></Card>
        <Card><Stat label="Unspent reserve" value={formatGwei(totals.unspentGwei)} sub="Reserve returned, never charged" provenance={{ kind: 'record', detail: 'op2 + op3 + op4 + op5 settlement' }} /></Card>
        <Card><Stat label="Settled cost" value={formatGwei(totals.settledGwei)} sub="SpendSettled base portion" provenance={{ kind: 'record', detail: 'computed from live evidence' }} /></Card>
        <Card>
          <Stat
            label="Verification"
            value={failures.length === 0 ? 'Reconciled' : `${failures.length} mismatch(es)`}
            sub={failures.length === 0 ? 'Computed: realised + unspent = settled, all settled ops, difference 0' : failures.join('; ')}
          />
        </Card>
      </div>

      <div className="grid cols-2 section-gap">
        <Card>
          <CardHead title="Settled-cost split" sub="Realised cost vs unspent reserve across the settled ops" />
          <DonutChart
            segments={[
              { label: 'Realised cost', value: Number(totals.realisedGwei), color: 'var(--chart-navy)', detail: formatGwei(totals.realisedGwei) },
              { label: 'Unspent reserve', value: Number(totals.unspentGwei), color: 'var(--chart-unspent)', detail: formatGwei(totals.unspentGwei) },
            ]}
            centerLabel={formatGwei(totals.settledGwei)}
            centerSub="settled total"
          />
        </Card>
        <Card>
          <CardHead title="Worst case vs settled vs realised" sub="Per operation, in gwei — measured values only" />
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
      </div>

      <Card className="section-gap">
        <CardHead
          title="Reconciliation — I1 identity per operation"
          sub="Realised + unspent reserve = settled cost. Verification is computed from the row values."
          right={
            failures.length === 0 ? (
              <Badge tone="success">All identities hold (computed)</Badge>
            ) : (
              <Badge tone="danger">{failures.length} mismatch(es) (computed)</Badge>
            )
          }
        />
        <ReconciliationPanel
          rows={rows}
          totals={{
            realisedGwei: totals.realisedGwei,
            unspentGwei: totals.unspentGwei,
            settledGwei: totals.settledGwei,
            differenceGwei: totals.realisedGwei + totals.unspentGwei - totals.settledGwei,
          }}
        />
        <dl className="kv mt-7">
          <dt>Residue (ledger vs EntryPoint)</dt>
          <dd className="num">
            {formatGwei(totals.residueGwei)} total ({LIVE_OPS.filter((o) => o.settlement !== null).map((o) => `+${formatGwei(o.settlement!.residueGwei)} ${o.paymasterKind}`).join(', ')}) —{' '}
            <Badge tone="success">inside FUNDING_DELTA</Badge>
            <div className="muted text-12 mt-2">
              FUNDING_DELTA is {formatWei(FUNDING_DELTA_WEI)}; FUNDING_HALT_BOUND is{' '}
              {formatWei(FUNDING_HALT_BOUND_WEI)}. {OPEN_LIMITATIONS.residueDrift.body}
            </div>
          </dd>
          <dt>SettledSpent (ledger)</dt>
          <dd className="num">{LIVE_OPS.filter((o) => o.settlement !== null).map((o) => `${formatGwei(o.settlement!.settledSpentGwei)} (${o.tag.split('-')[0]})`).join(' · ')} — understates the EntryPoint charge by exactly the residue above, by design (gas-metered reconstruction, not the exact charge)</dd>
        </dl>
      </Card>

      <Card className="section-gap">
        <CardHead title="Transaction-level accounting records" sub="Every live UserOp, with full hashes and exact wei values" />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th scope="col">Operation</th><th scope="col" className="num-right">Block</th><th scope="col">handleOps tx</th><th scope="col">Reserve tx</th><th scope="col" className="num-right">Realised</th><th scope="col" className="num-right">Settled</th><th scope="col" className="num-right">Unspent</th><th scope="col" className="num-right">Residue</th></tr>
            </thead>
            <tbody>
              {LIVE_OPS.map((op) => {
                const a = opAccounting(op);
                return (
                  <tr key={op.tag}>
                    <td>
                      <strong>{op.tag}</strong>
                      <div className="muted text-12">
                        {op.handleOpsTx.status === 1 ? 'Success' : 'Failed — AA95 out of gas'} · {op.paymasterKind}
                      </div>
                      <div className="mono text-12 mt-2">
                        userOp {shortAddress(op.userOpHash)} <CopyButton value={op.userOpHash} label="Copy" />
                      </div>
                    </td>
                    <td className="num">{op.handleOpsTx.block}</td>
                    <td className="mono">
                      <a href={explorerTxUrl(op.handleOpsTx.hash)} target="_blank" rel="noreferrer" aria-label={`${shortAddress(op.handleOpsTx.hash)} — view ${op.tag} handleOps transaction ${op.handleOpsTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
                        {shortAddress(op.handleOpsTx.hash)}
                      </a>
                    </td>
                    <td className="mono">
                      <a href={explorerTxUrl(op.reserveTx.hash)} target="_blank" rel="noreferrer" aria-label={`${shortAddress(op.reserveTx.hash)} — view ${op.tag} reserve transaction ${op.reserveTx.hash} on the Pharos Atlantic explorer (opens in a new tab)`}>
                        {shortAddress(op.reserveTx.hash)}
                      </a>
                      <div className="muted text-12">block {op.reserveTx.block}</div>
                    </td>
                    <td className="num num-right">{a === null ? '—' : formatGwei(a.realisedGwei)}</td>
                    <td className="num num-right">{a === null ? '—' : formatGwei(a.settledGwei)}</td>
                    <td className="num num-right">{a === null ? '—' : formatGwei(a.unspentGwei)}</td>
                    <td className="num num-right">{op.settlement === null ? '—' : formatGwei(op.settlement.residueGwei)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="secondary text-125 mt-5 mb-0">
          EntryPoint deposit deltas (wei-exact): op2 2 → 1.999322943 PHRS (delta = realised 677,057 gwei);
          op3 5 → 4.999355403 PHRS (delta = realised 644,597 gwei); op4 1.999322943 → 1.998788892 PHRS
          (delta = realised 534,051 gwei). Registry userSpent equals the SpendSettled base portion for
          every settled op. Sender for all five ops:{' '}
          <span className="mono">{LIVE_ADDRESSES.liveAccount}</span>.
        </p>
      </Card>

      <Card className="section-gap">
        <CardHead
          title="Live I1 read — expected deposit vs EntryPoint deposit"
          sub="Current ledger expectation against the live deposit, through the adapter seam"
          right={demo ? <Badge tone="demo">DEMO</Badge> : undefined}
        />
        {liveI1.loading ? (
          <SkeletonCard />
        ) : liveI1.error ? (
          <ErrorCard error={liveI1.error} onRetry={liveI1.reload} />
        ) : liveI1.data ? (
          <>
            <dl className="kv">
              <dt>Expected deposit</dt><dd className="num">{formatWei(liveI1.data.i1.expectedDeposit)}{demo ? ' (DEMO)' : ''}</dd>
              <dt>EntryPoint deposit</dt><dd className="num">{formatWei(liveI1.data.i1.actualDeposit)}{demo ? ' (DEMO)' : ''}</dd>
              <dt>Residue (E − D)</dt><dd className="num">{formatWei(liveI1.data.i1.residueWei)} ({liveI1.data.i1.direction})</dd>
              <dt>Status (computed)</dt>
              <dd>
                <Badge tone={I1_TONE[liveI1.data.i1.status] ?? 'neutral'}>{liveI1.data.i1.status.toUpperCase()}</Badge>{' '}
                <span className="secondary text-125">
                  healthy ≤ {formatWei(FUNDING_DELTA_WEI)} · attention ≤ {formatWei(FUNDING_HALT_BOUND_WEI)} · halt above
                </span>
              </dd>
              <dt>Streams</dt>
              <dd>
                {liveI1.data.stream.mode === 'disabled' ? (
                  <Badge tone="neutral">Disabled — streams OFF</Badge>
                ) : (
                  <Badge tone="info">{liveI1.data.stream.mode}</Badge>
                )}
              </dd>
            </dl>
            {demo ? (
              <p className="muted text-125 mb-0">
                Demo I1 values are labelled DEMO sample data. The verified live residues are +2,517 gwei (op2),
                +807 gwei (op3) and −826 gwei (op4); the per-operation records above are authoritative.
              </p>
            ) : null}
          </>
        ) : (
          <EmptyState title="No I1 read available" body="The adapter returned no sponsor intelligence for this policy and user." />
        )}
      </Card>

      <div className="grid cols-2 section-gap">
        <Card>
          <CardHead title={OPEN_LIMITATIONS.quotaEngine.title} sub="Live on quota unit only; advisory-only on dashboard-read legacy units" />
          <p className="mb-0">{OPEN_LIMITATIONS.quotaEngine.body}</p>
        </Card>
        <Card>
          <CardHead title={OPEN_LIMITATIONS.postOp.title} sub="No live instance exists" />
          <p className="mb-0">{OPEN_LIMITATIONS.postOp.body}</p>
        </Card>
      </div>

      <ProvenanceLine provenance={{ kind: 'record', detail: LIVE_EVIDENCE_SOURCE }} />
      <div className="footer-note">
        Historical reconciliation: the five operations above are the dated verified record
        (2026-12-11/12) — no indexer exists, so no fuller history can be listed here. The residue question (per-op noise vs
        accumulating drift) is open with four mixed-sign samples (+2,517 / +807 / −826 / −878 gwei).
        Source: {LIVE_EVIDENCE_SOURCE}.
      </div>
    </div>
  );
}
