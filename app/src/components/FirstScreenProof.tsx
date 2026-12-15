/**
 * FirstScreenProof — Day 2 UX: the proof a judge needs above the fold
 * on Overview, before any budget panel loads:
 *   environment word (LIVE / DEMO / UNKNOWN, one visual language) ·
 *   5 I1-ledger UserOps (op1–op5) + Dec-13 live-proofs strip ·
 *   I1 identity computed wei-exact (totals unchanged by Dec-13) ·
 *   live paymaster size margin · evidence links ·
 *   guided "Verify in 2 minutes" path · honest limitations.
 * Every number is computed from the evidence bases (liveEvidence /
 * proofEvidence), never hardcoded here. The historical record is
 * labelled as a record in both environments; it never upgrades the
 * environment word.
 */
import { useMemo } from 'react';
import {
  LIVE_OPS,
  accountingTotals,
  formatGwei,
  formatWeiExact,
  gweiToWei,
  verifyLiveEvidence,
} from '../data/liveEvidence';
import { CONTRACT_SIZES } from '../data/proofEvidence';
import {
  JUDGE_STEPS,
  LIMITATIONS_SUMMARY,
  deriveEnvironmentKind,
} from '../judgePath';
import { EnvironmentPill } from './TrustStatus';
import { Dec13LiveProofs } from './Dec13LiveProofs';

export function FirstScreenProof({
  source,
  connectionStatus,
  connectionLoading,
  blockNumber,
}: {
  source: 'live' | 'demo';
  connectionStatus: 'connected' | 'disconnected' | 'error' | null;
  connectionLoading: boolean;
  blockNumber?: bigint;
}) {
  const kind = deriveEnvironmentKind({ source, connectionStatus, connectionLoading });
  const included = LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success).length;
  const totals = useMemo(() => accountingTotals(), []);
  const failures = useMemo(() => verifyLiveEvidence(), []);
  const i1Holds = failures.length === 0;

  return (
    <section id="proof-first" tabIndex={-1} className="card first-proof premium-proof-strip editorial-section cinematic-panel inverse-panel" aria-label="First-screen proof and guided verification">
      <div className="first-proof-head">
        <h2 className="display-title" style={{ fontSize: 'clamp(2rem, 6vw, 4rem)', lineHeight: 1, textTransform: 'uppercase', letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>Proof first</h2>
        <EnvironmentPill kind={kind} />
        <span className="secondary text-125">
          {kind === 'live'
            ? `RPC connected${blockNumber !== undefined ? ` · block ${blockNumber.toLocaleString('en-US')}` : ''} · read-only, no wallet`
            : kind === 'demo'
              ? 'Sample data on this screen; the record below is historical evidence, not a live value'
              : 'RPC check pending or not connected — current values are UNKNOWN, never stale or invented'}
        </span>
        <span className="spacer" />
        <a href="#/proof">Proof &amp; Verification</a>
      </div>

      <dl className="first-proof-grid">
        <div>
          <dt className="editorial-eyebrow"> Verified live UserOps · I1 ledger</dt>
          <dd>
            <strong>
              {LIVE_OPS.length} ops · {included} included · {LIVE_OPS.length - included} failed
              bundle
            </strong>
            <span>
              Bounded I1 ledger, op1–op5; no indexer. Dec-13 proofs (op6 bundler + quota unit) sit outside it, below.{' '}
              <a href="#/transactions">Look up by hash</a>
            </span>
          </dd>
        </div>
        <div>
          <dt className="editorial-eyebrow"> I1 accounting identity (computed)</dt>
          <dd>
            <strong>{i1Holds ? 'Holds wei-exact' : 'FAILS — see Proof'}</strong>
            <span>
              {formatGwei(totals.realisedGwei)} + {formatGwei(totals.unspentGwei)} ={' '}
              {formatGwei(totals.settledGwei)} settled ({formatWeiExact(gweiToWei(totals.settledGwei))}),
              recomputed here by <code className="mono">verifyLiveEvidence()</code>
              {i1Holds ? '' : `: ${failures.join('; ')}`}.
            </span>
          </dd>
        </div>
        <div>
          <dt className="editorial-eyebrow"> Live paymaster size</dt>
          <dd>
            <strong>
              {CONTRACT_SIZES.livePaymaster.toLocaleString('en-US')} B ·{' '}
              {CONTRACT_SIZES.livePaymasterMargin.toLocaleString('en-US')} B margin
            </strong>
            <span>
              EIP-170 limit {CONTRACT_SIZES.eip170Limit.toLocaleString('en-US')} B, verified by{' '}
              <code className="mono">eth_getCode</code>; the stale 24,562 B figure is retired.
            </span>
          </dd>
        </div>
        <div>
          <dt className="editorial-eyebrow"> Honest limits</dt>
          <dd>
            <strong>R-23 closed on closure unit only · streams OFF on dashboard-read units · QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units</strong>
            <span>
              No production-ready claim. <a href="#/proof?tab=limitations">Full list →</a>
            </span>
          </dd>
        </div>
      </dl>

      <Dec13LiveProofs />

      <details className="judge-path">
        <summary>Verify in 2 minutes — guided judge path</summary>
        <ol className="judge-steps">
          {JUDGE_STEPS.map((step) => (
            <li key={step.title}>
              <div className="row-flex">
                <strong>{step.title}</strong>
                <span className="muted text-12">{step.budget}</span>
                <span className="spacer" />
                {step.external ? (
                  <a href={step.href} target="_blank" rel="noreferrer" aria-label={`${step.linkLabel} (opens in a new tab)`}>
                    {step.linkLabel}
                  </a>
                ) : (
                  <a href={step.href}>{step.linkLabel}</a>
                )}
              </div>
              <p className="secondary text-125">{step.detail}</p>
              <p className="secondary text-125">
                <em>Not proven by this step:</em> {step.notProven}
              </p>
            </li>
          ))}
        </ol>
        <h3 className="subhead">Limitations, stated plainly</h3>
        <ul className="list-plain">
          {LIMITATIONS_SUMMARY.map((row) => (
            <li key={row.title}>
              <strong>{row.title}.</strong> {row.detail}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
