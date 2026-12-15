/** PolicySimulator — dry-run panel for the Policy Engine screen
 * (Phase 8.5.88 Session 3, S2).
 *
 * Pure local simulation against the policy/quota snapshot this screen
 * already loaded through the adapter seam: NO wallet, NO signing, NO
 * transaction, NO network. The panel says so explicitly, labels the
 * snapshot's source and age (stale state is labelled stale and
 * downgrades an accept to LIMITED), and never presents a simulated
 * verdict as an on-chain outcome. Evaluation logic is the app-local
 * mirror of the SDK's simulatePolicy (src/policySimulation.ts). */
import { useMemo, useState } from 'react';
import { formatEther } from 'viem';
import type { Policy, Quota } from '../adapter';
import { formatCount, formatWei, rawValueDetail } from '../format';
import {
  UNLIMITED,
  simulatePolicy,
  type SimulationCheck,
  type SimulationResult,
} from '../policySimulation';
import { explainSimulationResult } from '../quotaExplainability';
import { QuotaExplanationPanel } from './QuotaExplanation';
import { Badge, Card, CardHead } from './ui';

interface Props {
  policy: Policy;
  /** Null while quota is loading/failed — quota then must be typed in. */
  quota: Quota | null;
  /** Queried user address from the query bar, when present. */
  wallet: string | null;
  /** Block timestamp the policy snapshot was evaluated at (unix seconds). */
  evaluatedAt: bigint;
  demo: boolean;
}

/** Exact decimal string -> scaled bigint. Rejects floats/exponents/signs. */
function parseScaled(value: string, decimals: number, label: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`${label} must be a non-negative decimal number, got "${value}".`);
  }
  const [whole, frac = ''] = trimmed.split('.');
  if (frac.length > decimals) {
    throw new Error(`${label} supports at most ${decimals} decimal places.`);
  }
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

function formatCheckValue(check: SimulationCheck, value: bigint | null): string {
  if (value === null) return '—';
  if (check.unit === 'wei') return `${formatWei(value)} (${rawValueDetail(value)} wei)`;
  return formatCount(value);
}

const VERDICT_TONE = { accept: 'success', limited: 'warning', reject: 'danger' } as const;
const STATUS_TONE = { pass: 'success', unknown: 'warning', fail: 'danger' } as const;

export function PolicySimulator({ policy, quota, wallet, evaluatedAt, demo }: Props) {
  const [walletInput, setWalletInput] = useState(wallet ?? '');
  const [target, setTarget] = useState<string>(policy.allowedTargets[0] ?? '');
  const [selector, setSelector] = useState<string>(policy.allowedSelectors[0] ?? '0x');
  const [gasLimit, setGasLimit] = useState('150000');
  const [feeGwei, setFeeGwei] = useState('1');
  const [amountPhrs, setAmountPhrs] = useState('0');
  const [quotaPhrs, setQuotaPhrs] = useState(
    quota && quota.combinedRemaining !== UNLIMITED ? formatEther(quota.combinedRemaining) : '',
  );
  const [quotaUnlimited, setQuotaUnlimited] = useState(quota?.combinedRemaining === UNLIMITED);
  const [authorized, setAuthorized] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [tick, setTick] = useState(0);

  const outcome = useMemo((): { result: SimulationResult } | { error: string } => {
    try {
      if (!quotaUnlimited && quotaPhrs.trim() === '') {
        throw new Error('Enter the remaining quota (PHRS), or mark it unlimited — simulation never guesses quota.');
      }
      const result = simulatePolicy({
        wallet: walletInput.trim() as `0x${string}`,
        snapshot: {
          kind: 'gaspass-policy',
          maxGasLimit: policy.maxGasPerTx,
          quotaRemainingWei: quotaUnlimited ? UNLIMITED : parseScaled(quotaPhrs, 18, 'Remaining quota'),
          capturedAt: evaluatedAt,
          source: demo ? 'demo' : 'live-read',
          maxSpendPerTxWei: policy.maxSpendPerTx,
          sponsorBudgetRemainingWei: quota?.sponsorBudgetRemaining,
          dailySpendRemainingWei: quota?.dailySpendRemaining,
          dailyTxRemaining: quota?.dailyTxRemaining,
          windowTxRemaining: quota?.windowTxRemaining,
          allowedTargets: policy.allowedTargets,
          allowedSelectors: policy.allowedSelectors,
          authorized: authorized === 'unknown' ? undefined : authorized === 'yes',
          policyStatus: policy.status,
          policyExpiry: policy.expiry,
        },
        gasLimit: parseScaled(gasLimit, 0, 'Gas limit'),
        maxFeePerGas: parseScaled(feeGwei, 9, 'Max fee per gas'),
        target: target.trim() as `0x${string}`,
        selector: selector.trim() as `0x${string}`,
        amountWei: parseScaled(amountPhrs, 18, 'Call value'),
      });
      return { result };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick is the intentional re-evaluate trigger
  }, [tick, walletInput, target, selector, gasLimit, feeGwei, amountPhrs, quotaPhrs, quotaUnlimited, authorized, policy, quota, evaluatedAt, demo]);

  const result = 'result' in outcome ? outcome.result : null;

  return (
    <Card className="section-gap">
      <CardHead
        title="Policy simulator (dry-run)"
        sub="Would this call be sponsored under the loaded policy/quota snapshot?"
        right={<Badge tone="info">Simulation — no transaction sent</Badge>}
      />
      <div className="evidence-strip mb-7" role="note" aria-label="Simulation honesty">
        <span><strong>Simulation — no transaction sent.</strong></span>
        <span>Local evaluation only: no wallet, no signing, no broadcast, no quota consumed.</span>
        <span>
          Snapshot: {demo ? 'DEMO data' : 'live adapter read'} captured at unix {evaluatedAt.toString()}
          {result ? ` · age ${result.provenance.ageSeconds.toString()}s${result.provenance.stale ? ' · STALE — state may have changed; verdict downgraded to LIMITED' : ''}` : ''}
        </span>
        <span>Editing inputs does not refresh the snapshot — reload the screen for fresh reads.</span>
      </div>

      <div className="field-row">
        <div className="field">
          <label className="field-label" htmlFor="sim-wallet">Wallet</label>
          <input id="sim-wallet" className="input mono" value={walletInput} onChange={(e) => setWalletInput(e.target.value)} placeholder="0x…" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-target">Target contract</label>
          <input id="sim-target" className="input mono" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0x…" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-selector">Function selector</label>
          <input id="sim-selector" className="input mono" value={selector} onChange={(e) => setSelector(e.target.value)} placeholder="0xa444f5e9" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label className="field-label" htmlFor="sim-gas">Gas limit</label>
          <input id="sim-gas" className="input num" value={gasLimit} onChange={(e) => setGasLimit(e.target.value)} inputMode="numeric" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-fee">Max fee per gas (gwei)</label>
          <input id="sim-fee" className="input num" value={feeGwei} onChange={(e) => setFeeGwei(e.target.value)} inputMode="decimal" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-amount">Call value (PHRS, not sponsored)</label>
          <input id="sim-amount" className="input num" value={amountPhrs} onChange={(e) => setAmountPhrs(e.target.value)} inputMode="decimal" />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label className="field-label" htmlFor="sim-quota">Remaining quota (PHRS)</label>
          <input id="sim-quota" className="input num" value={quotaPhrs} onChange={(e) => setQuotaPhrs(e.target.value)} inputMode="decimal" disabled={quotaUnlimited} placeholder={quota ? '' : 'Quota not loaded — type it in'} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-quota-unlimited">Quota unlimited</label>
          <input id="sim-quota-unlimited" className="checkbox-lg" type="checkbox" checked={quotaUnlimited} onChange={(e) => setQuotaUnlimited(e.target.checked)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="sim-authorized">Wallet authorized?</label>
          <select id="sim-authorized" className="input" value={authorized} onChange={(e) => setAuthorized(e.target.value as typeof authorized)}>
            <option value="unknown">Unknown (not loaded on this screen)</option>
            <option value="yes">Yes — holds a grant</option>
            <option value="no">No grant</option>
          </select>
        </div>
      </div>
      <p className="secondary text-125">
        Reserve = gas limit × max fee per gas. Exact edge (reserve == remaining quota) approves;
        one wei over rejects. Boundaries the snapshot cannot answer are shown as UNKNOWN and
        downgrade an accept to LIMITED — they never silently pass.
      </p>
      <button type="button" className="btn sm" onClick={() => setTick((t) => t + 1)}>
        Re-evaluate (refresh snapshot age)
      </button>

      <div aria-live="polite" className="mt-7">
        {'error' in outcome ? (
          <div className="inline-error" role="alert">Cannot simulate: {outcome.error}</div>
        ) : result ? (
          <>
            <div className="row-flex row-between mb-2">
              <span>
                <Badge tone={VERDICT_TONE[result.verdict]}>{result.verdict.toUpperCase()}</Badge>{' '}
                <span className="secondary text-13">{result.explanation.summary}</span>
              </span>
            </div>
            <dl className="kv">
              <dt>Reserve estimate</dt>
              <dd className="num">{formatWei(result.reserveWei)} ({result.reserveWei.toString()} wei = {result.gasLimit.toString()} gas × {result.maxFeePerGas.toString()} wei/gas)</dd>
              <dt>Quota after reserve</dt>
              <dd className="num">{result.quotaRemainingAfterWei === null ? 'Unlimited quota' : `${formatWei(result.quotaRemainingAfterWei)} (${result.quotaRemainingAfterWei.toString()} wei)${result.atQuotaBoundary ? ' — exact edge, nothing left' : ''}`}</dd>
              <dt>Max affordable gas limit</dt>
              <dd className="num">{result.maxAffordableGasLimit === null ? '— (unlimited quota or zero fee)' : result.maxAffordableGasLimit.toString()}</dd>
              <dt>Max affordable fee</dt>
              <dd className="num">{result.maxAffordableFeePerGas === null ? '— (unlimited quota)' : `${result.maxAffordableFeePerGas.toString()} wei/gas`}</dd>
              <dt>Snapshot provenance</dt>
              <dd className="num">{result.provenance.source} · captured unix {result.provenance.capturedAt.toString()} · age {result.provenance.ageSeconds.toString()}s{result.provenance.stale ? ' · STALE' : ''}</dd>
            </dl>
            <QuotaExplanationPanel
              explanation={explainSimulationResult(result, {
                window: { windowSeconds: policy.windowSeconds },
              })}
            />
            {result.warnings.map((w) => (
              <p key={w} className="secondary text-125 mt-2">{w}</p>
            ))}
            <div className="table-scroll mt-7" tabIndex={0} role="region" aria-label="Boundary checks (scrollable table)">
            <table className="data">
              <thead>
                <tr><th scope="col">Boundary</th><th scope="col">Status</th><th scope="col" className="num-right">Current</th><th scope="col" className="num-right">Limit</th><th scope="col" className="num-right">Remaining</th><th scope="col">Explanation / remediation</th></tr>
              </thead>
              <tbody>
                {result.checks.map((c) => (
                  <tr key={c.id}>
                    <td>{c.boundary}</td>
                    <td><Badge tone={STATUS_TONE[c.status]}>{c.status.toUpperCase()}</Badge></td>
                    <td className="num">{formatCheckValue(c, c.current)}</td>
                    <td className="num">{formatCheckValue(c, c.limit)}</td>
                    <td className="num">{formatCheckValue(c, c.remaining)}</td>
                    <td>{c.message}{c.remediation ? <> <strong>Fix:</strong> {c.remediation}</> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        ) : null}
      </div>
    </Card>
  );
}
