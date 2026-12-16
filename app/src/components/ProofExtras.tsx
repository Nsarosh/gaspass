/**
 * ProofExtras — Native Proof Timeline + Claim → Evidence Index.
 *
 * Rendered ONLY by the Proof screen (route-lazy chunk), so neither
 * section adds a byte to the homepage/index bundle. Styling reuses
 * existing classes plus inline layout styles on purpose: the global
 * stylesheet is part of the initial load, and this feature must not
 * grow it. No new dependency, no chart library.
 */
import { useMemo, useState } from 'react';
import { Badge, Card, CardHead, CopyButton } from './ui';
import { explorerTx } from '../data/proofEvidence';
import {
  NATIVE_LOCK,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeLockedAfterWei,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from '../data/nativeProof';
import {
  CLAIM_STATE_LABEL,
  buildClaimIndex,
  filterClaimIndex,
  type ClaimState,
} from '../data/claimIndex';

type TimelineFilter = 'all' | 'succeeded' | 'reverted';

export function NativeProofTimeline() {
  const [filter, setFilter] = useState<TimelineFilter>('all');
  const lockedAfter = useMemo(() => nativeLockedAfterWei(), []);
  const succeeded = NATIVE_PROOF_TXS.filter((tx) => tx.status === 1).length;
  const reverted = NATIVE_PROOF_TXS.length - succeeded;
  const visible = NATIVE_PROOF_TXS.filter((tx) =>
    filter === 'all' ? true : filter === 'succeeded' ? tx.status === 1 : tx.status === 0,
  );
  const chips: { id: TimelineFilter; label: string }[] = [
    { id: 'all', label: `All ${NATIVE_PROOF_TXS.length}` },
    { id: 'succeeded', label: `Succeeded ${succeeded}` },
    { id: 'reverted', label: `Reverted as expected ${reverted}` },
  ];
  return (
    <Card className="section-gap">
      <div id="native-proof-timeline" tabIndex={-1}>
        <CardHead
          eyebrow="Track 1 · Native rail (type 0x53)"
          title={`Native proof timeline — ${NATIVE_PROOF_TXS.length} sponsored transactions`}
          sub="Every sponsored native transaction in the verified record, in order. The sender paid 0 wei of gas on each one; fees came from the organizer-locked balance. This is a dated record, not a live registry read — the present-day locked balance is UNKNOWN here."
          right={<Badge tone="neutral">Historical</Badge>}
        />
        <div role="group" aria-label="Filter native proof transactions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`btn sm${filter === chip.id ? ' primary' : ''}`}
              aria-pressed={filter === chip.id}
              onClick={() => setFilter(chip.id)}
              style={{ minHeight: 44 }}
            >
              {chip.label}
            </button>
          ))}
          <span className="muted" role="status" style={{ alignSelf: 'center', fontSize: 12.5 }}>
            {visible.length} of {NATIVE_PROOF_TXS.length} shown · sender delta 0 wei on {NATIVE_PROOF_TXS.filter((tx) => tx.senderDeltaWei === 0n).length}/{NATIVE_PROOF_TXS.length}
          </span>
        </div>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {visible.map((tx) => (
            <li
              key={tx.hash}
              style={{ borderLeft: '2px solid var(--border, #d7deea)', padding: '10px 0 10px 16px', position: 'relative' }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <strong>Step {tx.step} · {tx.label}</strong>
                {tx.status === 1
                  ? <Badge tone="success">Status 1 — succeeded</Badge>
                  : <Badge tone="warning">Status 0 — reverted as expected</Badge>}
                <Badge tone="info">Sender delta: 0 wei</Badge>
                <span className="muted" style={{ fontSize: 12.5 }}>{tx.date} · block {tx.block.toLocaleString('en-US')} · {tx.gasUsed.toLocaleString('en-US')} gas</span>
              </div>
              <div className="num" style={{ fontSize: 13, marginTop: 4 }}>
                Fee from locked balance: {formatPros(tx.feeWei)} PROS · Locked after: {formatPros(lockedAfter[tx.step - 1])} PROS
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 4 }}>
                <a
                  className="mono"
                  href={explorerTx(tx.hash)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Step ${tx.step} transaction ${tx.hash} on Pharosscan (opens in a new tab)`}
                >
                  {tx.hash.slice(0, 10)}…{tx.hash.slice(-6)} · View on Pharosscan <span aria-hidden="true">↗</span>
                </a>
                <CopyButton value={tx.hash} label="Copy hash" />
              </div>
            </li>
          ))}
        </ol>
        <div className="divider" />
        <p className="num" style={{ fontSize: 13.5, margin: 0 }}>
          {formatPros(NATIVE_LOCK.lockedWei)} PROS locked − {formatPros(nativeTotalFeesWei())} PROS total sponsored fees = {formatPros(nativeRemainingWei())} PROS remaining
        </p>
        <p className="secondary" style={{ fontSize: 12.5, marginTop: 6 }}>
          Recomputed in your browser from the rows above. Locked is not spent: the remainder
          returns to the Event Treasury after judging. Lock tx{' '}
          <a className="mono" href={explorerTx(NATIVE_LOCK.lockTx)} target="_blank" rel="noreferrer" aria-label={`Lock transaction ${NATIVE_LOCK.lockTx} on Pharosscan (opens in a new tab)`}>
            {NATIVE_LOCK.lockTx.slice(0, 10)}…{NATIVE_LOCK.lockTx.slice(-6)} <span aria-hidden="true">↗</span>
          </a>{' '}
          (block {NATIVE_LOCK.lockBlock.toLocaleString('en-US')}, registry cap {NATIVE_LOCK.registryCapGwei} gwei).
          Sources: evidence/native-funding-live/ (steps 1–2), evidence/native-proof-extended/ (steps 3–8), evidence/native-proof-extended-f/ (steps 9–13) and evidence/native-round3/ (steps 14–21).
        </p>
      </div>
    </Card>
  );
}

const STATE_TONE: Record<ClaimState, 'success' | 'info' | 'neutral' | 'warning' | 'danger'> = {
  verified: 'success',
  'implemented-not-deployed': 'info',
  historical: 'neutral',
  limited: 'warning',
  unavailable: 'danger',
};

export function ClaimEvidenceIndex() {
  const rows = useMemo(() => buildClaimIndex(), []);
  const [query, setQuery] = useState('');
  const visible = filterClaimIndex(rows, query);
  return (
    <Card className="section-gap">
      <div id="claim-index" tabIndex={-1}>
        <CardHead
          eyebrow="Traceability"
          title="Every headline number, traced to its evidence"
          sub="Search any number you have seen on this site or in the README. Each row shows where it comes from and how to check it yourself. Values are imported from the same record the rest of this page renders — never retyped here. The index is a pointer, not new proof."
        />
        <div className="field" style={{ maxWidth: 520, marginBottom: 10 }}>
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a number or claim — e.g. 205, sender delta, 99/99"
            aria-label="Search the claim index"
            style={{ minHeight: 44 }}
          />
          <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 6 }}>
            {visible.length} of {rows.length} claim(s) shown.
          </p>
        </div>
        {visible.length === 0 ? (
          <p className="secondary" role="note" style={{ fontSize: 13.5 }}>
            No matching claim in the index. That means the index does not cover it — not that
            the claim is verified. Check the Open limitations tab.
          </p>
        ) : (
          <div>
            {visible.map((row) => (
              <article key={row.id} style={{ borderTop: '1px solid var(--border, #d7deea)', padding: '12px 0' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <strong>{row.claim}</strong>
                  <Badge tone={STATE_TONE[row.state]}>{CLAIM_STATE_LABEL[row.state]}</Badge>
                </div>
                <div className="num" style={{ fontSize: 15, fontWeight: 600, marginTop: 4, overflowWrap: 'anywhere' }}>{row.value}</div>
                <div className="secondary" style={{ fontSize: 12.5, marginTop: 4, overflowWrap: 'anywhere' }}>
                  <strong>Source:</strong> {row.source}
                </div>
                <div className="secondary" style={{ fontSize: 12.5, marginTop: 2, overflowWrap: 'anywhere' }}>
                  <strong>How to verify:</strong> {row.verify}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
