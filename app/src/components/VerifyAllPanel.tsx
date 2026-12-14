/** VerifyAllPanel — one-click Judge Verify-All (A-Z S2 feature).
 *
 * Recomputes every arithmetic identity behind the Proof headline
 * claims in the browser (see ../verifyAll.ts) and shows computed vs
 * expected per check. The tamper toggle re-runs with op2's realised
 * cost raised by 1 gwei in a copy, flipping the affected checks to
 * FAIL — proof the verdicts are computed, not hardcoded badges.
 * No chain read: the dated verified record only, present-day
 * balances UNKNOWN. Lazy Proof chunk only (bundle budget). */
import { useState } from 'react';
import { runVerifyAll, verifyAllSummary, type VerifyAllResult } from '../verifyAll';
import { Badge, Card, CardHead, useToast } from './ui';

const STATUS_TONE = { pass: 'success', fail: 'danger', na: 'neutral' } as const;
const STATUS_LABEL = { pass: 'PASS', fail: 'FAIL', na: 'N/A' } as const;

export function VerifyAllPanel() {
  const { push } = useToast();
  const [result, setResult] = useState<VerifyAllResult | null>(null);
  const [tamper, setTamper] = useState(false);

  const run = (nextTamper: boolean) => setResult(runVerifyAll({ tamper: nextTamper }));
  const toggleTamper = (next: boolean) => {
    setTamper(next);
    if (result !== null) run(next);
  };
  const copySummary = () => {
    if (result === null) return;
    void navigator.clipboard
      .writeText(verifyAllSummary(result))
      .then(() => push('success', 'Verify-all summary copied.'))
      .catch(() => push('error', 'Copy failed — select the summary text instead.'));
  };

  return (
    <Card className="section-gap">
      <CardHead
        eyebrow="Judge verify-all"
        title="Verify every headline claim — computed, not asserted"
        sub="One click recomputes the I1 identities, deposit deltas, Track 1 locked-balance arithmetic and count sums from the dated verified record, in your browser. No chain read; present-day balances stay UNKNOWN."
        right={result ? (
          <Badge tone={result.verdict === 'PASS' ? 'success' : 'danger'}>
            {result.verdict} · {result.passed} pass / {result.failed} fail / {result.notApplicable} N/A
          </Badge>
        ) : undefined}
      />
      <div className="proof-toolbar no-print" role="group" aria-label="Verify-all actions">
        <button type="button" className="btn primary" onClick={() => run(tamper)}>
          Run verify-all
        </button>
        <label className="muted text-12">
          <input
            type="checkbox"
            checked={tamper}
            onChange={(e) => toggleTamper(e.target.checked)}
          />{' '}
          Tamper test — add 1 gwei to op2 realised (copy only) and watch it FAIL
        </label>
        {result ? (
          <button type="button" className="btn sm" onClick={copySummary}>
            Copy summary
          </button>
        ) : null}
      </div>
      <div aria-live="polite">
        {result === null ? (
          <p className="secondary text-125">
            Not run yet. 18 checks: op1–op5 I1 (op1 honestly N/A — failed bundle, no
            settlement), totals, splits, deposit deltas, native-sponsor arithmetic,
            VerifyDeployment / B2 / ledger counts, gas split and EIP-170 margin.
          </p>
        ) : (
          <>
            <p className="secondary text-125">
              <strong>{verifyAllSummary(result)}</strong>
              {result.tampered
                ? ' The record itself was not changed — untick the tamper test to return to PASS.'
                : ' Tick the tamper test to prove these verdicts are computed.'}
            </p>
            <div className="table-wrap">
              <table className="data premium-table">
                <thead>
                  <tr>
                    <th scope="col">Check</th>
                    <th scope="col">Verdict</th>
                    <th scope="col">Computed</th>
                    <th scope="col">Expected</th>
                  </tr>
                </thead>
                <tbody>
                  {result.checks.map((c) => (
                    <tr key={c.id}>
                      <td className="cell-wrap">
                        <strong>{c.label}</strong>
                        <div className="muted text-12">{c.detail}</div>
                      </td>
                      <td><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge></td>
                      <td className="cell-wrap">{c.computed}</td>
                      <td className="cell-wrap">{c.expected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
