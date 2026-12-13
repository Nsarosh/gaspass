/**
 * Dec13LiveProofs — the 2026-12-13 live proofs, shown next to (never
 * inside) the op1–op5 I1 ledger: op6 through our own self-hosted
 * loopback bundler shim, and the maximal-config QuotaEngine quota
 * unit. Both are evidence-cited records outside the ledger schema,
 * so the I1 totals computed from LIVE_OPS are unchanged by them.
 * Honest scope stays in the strip itself: no public bundler exists
 * for Atlantic, and the quota unit is not dashboard-read.
 */
import {
  DEC13_LIVE_PROOFS,
  explorerAddressUrl,
  explorerTxUrl,
} from '../data/liveEvidence';

export function Dec13LiveProofs() {
  const { op6Bundler, quotaUnit } = DEC13_LIVE_PROOFS;
  return (
    <section
      className="dec13-proofs"
      aria-label="December 13 live proofs, outside the I1 ledger"
    >
      <div className="dec13-head">
        <h2>Dec 13 live proofs</h2>
        <span className="tq-src">OUTSIDE I1 LEDGER</span>
        <span className="dec13-head-note">
          Newer than the op1–op5 ledger — cited here so the first screen
          never implies nothing exists beyond those five.
        </span>
      </div>
      <div className="dec13-grid">
        <article className="dec13-item">
          <h3>op6 · self-hosted bundler transport</h3>
          <p>
            <code className="mono">eth_sendUserOperation</code> through our
            own loopback shim, live on Atlantic — success=true, sender
            spent 0, block {op6Bundler.block.toLocaleString('en-US')}.
          </p>
          <p className="dec13-hash">
            Bundle tx{' '}
            <a
              className="mono"
              href={explorerTxUrl(op6Bundler.bundleTx)}
              target="_blank"
              rel="noreferrer"
              aria-label={`View op6 bundle transaction ${op6Bundler.bundleTx} on the Pharos Atlantic explorer (opens in a new tab)`}
            >
              {op6Bundler.bundleTx}
            </a>
          </p>
          <p className="dec13-scope">
            Scope: own shim only — no public bundler, no mempool or
            ERC-7562 claim. Evidence: <code className="mono">{op6Bundler.evidence}</code>
          </p>
        </article>
        <article className="dec13-item">
          <h3>QuotaEngine maximal · quota unit</h3>
          <p>
            Fully-configured QuotaEngine live and fed by its proof op —
            isLive, streams OFF, engine consumed{' '}
            {quotaUnit.consumedWei.toLocaleString('en-US')} wei.
          </p>
          <p className="dec13-hash">
            Paymaster{' '}
            <a
              className="mono"
              href={explorerAddressUrl(quotaUnit.paymaster)}
              target="_blank"
              rel="noreferrer"
              aria-label={`View quota-unit paymaster ${quotaUnit.paymaster} on the Pharos Atlantic explorer (opens in a new tab)`}
            >
              {quotaUnit.paymaster}
            </a>
          </p>
          <p className="dec13-scope">
            Scope: quota unit only, not dashboard-read; maximal config
            stays advisory-only on the legacy units this dashboard reads.
            Evidence: <code className="mono">{quotaUnit.evidence}</code>
          </p>
        </article>
      </div>
      <p className="dec13-foot">
        I1 totals are unchanged: they cover the settled ledger ops
        (op2–op5) only and exclude both Dec-13 proofs above.
      </p>
    </section>
  );
}
