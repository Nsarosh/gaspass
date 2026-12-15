/** VerifyAllPanel — one-click Judge Verify-All (A-Z S2 feature).
 *
 * Recomputes every arithmetic identity behind the Proof headline
 * claims in the browser (see ../verifyAll.ts) and shows computed vs
 * expected per check. The tamper toggle re-runs with op2's realised
 * cost raised by 1 gwei in a copy, flipping the affected checks to
 * FAIL — proof the verdicts are computed, not hardcoded badges.
 * Status filter chips (All / Pass / Fail / N/A with counts) let a
 * judge jump straight to the failing rows under tamper instead of
 * scanning all 18. Only the one-line summary sits in the aria-live
 * region — announcing the whole table on every run would bury a
 * screen-reader user; the table itself carries a caption and, on
 * narrow screens, stacks with per-cell labels (index.css
 * .verify-all-table) so the verdict is never behind horizontal
 * scroll. No chain read: the dated verified record only,
 * present-day balances UNKNOWN. Lazy Proof chunk only (bundle
 * budget). */
import { useState } from 'react';
import {
  filterVerifyChecks,
  runVerifyAll,
  verifyAllSummary,
  type VerifyAllResult,
  type VerifyFilter,
} from '../verifyAll';
import { Badge, Card, CardHead, useToast } from './ui';
import { copyText } from '../clipboard';

const STATUS_TONE = { pass: 'success', fail: 'danger', na: 'neutral' } as const;
const STATUS_LABEL = { pass: 'PASS', fail: 'FAIL', na: 'N/A' } as const;

const FILTERS: readonly { id: VerifyFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pass', label: 'Pass' },
  { id: 'fail', label: 'Fail' },
  { id: 'na', label: 'N/A' },
];

export function VerifyAllPanel({ onTamperChange }: { onTamperChange?: (tamper: boolean) => void } = {}) {
  const { push } = useToast();
  const [result, setResult] = useState<VerifyAllResult | null>(null);
  const [tamper, setTamper] = useState(false);
  const [filter, setFilter] = useState<VerifyFilter>('all');
  // Visual P1: each run bumps this so the check-by-check reveal
  // replays per run (row keys carry it). Visual only — every row is
  // in the DOM immediately; reduced-motion shows them all at once.
  const [runCount, setRunCount] = useState(0);

  const run = (nextTamper: boolean) => {
    setResult(runVerifyAll({ tamper: nextTamper }));
    setRunCount((n) => n + 1);
  };
  const toggleTamper = (next: boolean) => {
    setTamper(next);
    // Let the Proof screen disable export while tamper is on, so a
    // tampered copy can never be mistaken for the exported record.
    onTamperChange?.(next);
    if (result !== null) run(next);
  };
  const copySummary = () => {
    if (result === null) return;
    void copyText(verifyAllSummary(result)).then((ok) =>
      push(ok ? 'success' : 'error', ok ? 'Verify-all summary copied.' : 'Copy failed — select the summary text instead.'),
    );
  };

  const counts: Record<VerifyFilter, number> | null = result === null ? null : {
    all: result.checks.length,
    pass: result.passed,
    fail: result.failed,
    na: result.notApplicable,
  };
  const visible = result === null ? [] : filterVerifyChecks(result.checks, filter);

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
        <label className="verify-all-tamper muted text-12">
          <input
            type="checkbox"
            checked={tamper}
            onChange={(e) => toggleTamper(e.target.checked)}
          />
          Tamper test — add 1 gwei to op2 realised (copy only) and watch it FAIL
        </label>
        {result ? (
          <button type="button" className="btn sm" onClick={copySummary}>
            Copy summary
          </button>
        ) : null}
      </div>
      {result === null ? (
        <p className="secondary text-125">
          Not run yet. 18 checks: op1–op5 I1 (op1 honestly N/A — failed bundle, no
          settlement), totals, splits, deposit deltas, native-sponsor arithmetic,
          VerifyDeployment / B2 / ledger counts, gas split and EIP-170 margin.
        </p>
      ) : (
        <>
          <p className="secondary text-125" aria-live="polite" aria-atomic="true">
            <strong>{verifyAllSummary(result)}</strong>
            {result.tampered
              ? ' The record itself was not changed — untick the tamper test to return to PASS.'
              : ' Tick the tamper test to prove these verdicts are computed.'}
          </p>
          <div
            className="verify-all-filters no-print"
            role="group"
            aria-label="Filter checks by verdict"
          >
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="verify-all-chip"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label} · {counts?.[f.id] ?? 0}
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <p className="secondary text-125">
              {filter === 'fail'
                ? 'No failing checks — every recomputed identity holds. Tick the tamper test to see this filter catch the broken rows.'
                : 'No checks with this verdict in the current run.'}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data premium-table verify-all-table">
                <caption className="sr-only">
                  Verify-all results: {visible.length} of {result.checks.length} checks
                  shown ({result.passed} pass, {result.failed} fail,{' '}
                  {result.notApplicable} not applicable), computed versus expected.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Check</th>
                    <th scope="col">Verdict</th>
                    <th scope="col">Computed</th>
                    <th scope="col">Expected</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((c, i) => (
                    <tr
                      key={`${runCount}-${c.id}`}
                      className="verify-all-row"
                      style={{ animationDelay: `${Math.min(i, 17) * 55}ms` }}
                    >
                      <td className="cell-wrap">
                        <strong>{c.label}</strong>
                        <div className="muted text-12">{c.detail}</div>
                      </td>
                      <td data-label="Verdict">
                        <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                      </td>
                      <td className="cell-wrap" data-label="Computed">{c.computed}</td>
                      <td className="cell-wrap" data-label="Expected">{c.expected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
