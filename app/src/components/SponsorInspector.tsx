/** Sponsor Inspector — lazy tab on the Sponsor Intelligence route.
 *
 * Paste a native sponsor address (sender / target / gas / fee are
 * editable, prefilled with the deployed GasPass sponsor, the public
 * operator, and the proof ReferenceApp) and get a point-in-time
 * verdict from live read-only RPC at one pinned block: READY,
 * BLOCKED with the named decline, or UNKNOWN when the RPC or a view
 * cannot be read. Demo mode never touches the network and says so;
 * no wallet, signing, or transaction exists here.
 *
 * This component is dynamically imported by the (already lazy)
 * Sponsor Intelligence screen, so neither it nor its RPC core is in
 * the eager index chunk or the stylesheet — bundle budget untouched.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { config } from '../config';
import { Badge, Card, CardHead } from './ui';
import { copyText } from '../clipboard';
import {
  evaluateInspector,
  fetchInspectorReads,
  formatGweiExact,
  formatProsExact,
  isInspectorAddress,
  parseGasLimit,
  parseGweiToWei,
  type InspectorInput,
  type InspectorReads,
  type InspectorVerdict,
} from '../sponsorInspector';

const DEFAULT_SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3';
const DEFAULT_TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';

interface Result {
  input: InspectorInput;
  reads: InspectorReads;
  verdict: InspectorVerdict;
  failures: string[];
  checkedAt: Date;
}

const statusTone = (status: string) =>
  status === 'pass' ? 'success' as const
    : status === 'fail' ? 'danger' as const
      : status === 'warn' ? 'warning' as const
        : 'neutral' as const;

export function SponsorInspector({
  source,
  rpcUrl,
  refreshTick,
}: {
  source: 'live' | 'demo';
  rpcUrl: string | null;
  refreshTick: number;
}) {
  const [sponsor, setSponsor] = useState(DEFAULT_SPONSOR);
  const [sender, setSender] = useState(config.defaultUserAddress ?? '');
  const [target, setTarget] = useState(DEFAULT_TARGET);
  const [gasLimit, setGasLimit] = useState('150000');
  const [feeGwei, setFeeGwei] = useState('1');
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const runSeq = useRef(0);

  const inspect = useCallback(async () => {
    if (source !== 'live' || !rpcUrl) return;
    const gas = parseGasLimit(gasLimit);
    const fee = parseGweiToWei(feeGwei);
    const bad = !isInspectorAddress(sponsor)
      ? 'Sponsor must be a non-zero 0x address (42 characters).'
      : !isInspectorAddress(sender)
        ? 'Sender must be a non-zero 0x address (42 characters).'
        : !isInspectorAddress(target)
          ? 'Target must be a non-zero 0x address (42 characters).'
          : gas === null
            ? 'Gas limit must be a positive whole number.'
            : fee === null
              ? 'Max fee must be a positive gwei amount (up to 9 decimals).'
              : null;
    if (bad || gas === null || fee === null) {
      setInputError(bad);
      return;
    }
    setInputError(null);
    setCopied('idle');
    const input: InspectorInput = {
      sponsor: sponsor.trim(), sender: sender.trim(), target: target.trim(),
      gasLimit: gas, maxFeeWei: fee,
    };
    const seq = ++runSeq.current;
    setLoading(true);
    try {
      const { reads, failures } = await fetchInspectorReads(rpcUrl, input);
      if (runSeq.current !== seq) return;
      setResult({
        input, reads, failures,
        verdict: evaluateInspector(reads, input),
        checkedAt: new Date(),
      });
    } catch {
      // fetchInspectorReads never throws for RPC problems, but an
      // unexpected throw must not leave the previous verdict on
      // screen as if it were the new read (stale-verdict honesty).
      if (runSeq.current === seq) {
        setInputError('Inspector read failed unexpectedly — previous verdict cleared, press Inspect sponsor to retry.');
        setResult(null);
      }
    } finally {
      if (runSeq.current === seq) setLoading(false);
    }
  }, [source, rpcUrl, sponsor, sender, target, gasLimit, feeGwei]);

  // Inspect on open (and on shell Refresh) so the verdict is the
  // first thing seen, not a blank form. Field edits alone never
  // fire RPC — only the Inspect button / Refresh re-reads.
  const inspectRef = useRef(inspect);
  inspectRef.current = inspect;
  useEffect(() => {
    void inspectRef.current();
  }, [refreshTick, source, rpcUrl]);

  if (source !== 'live' || !rpcUrl) {
    return (
      <Card hero>
        <CardHead
          title="Sponsor Inspector"
          sub="Live read-only verdict for one native sponsor — READY, BLOCKED with the named decline, or UNKNOWN"
          right={<Badge tone="neutral">UNKNOWN</Badge>}
        />
        <p className="secondary" style={{ fontSize: 13.5 }}>
          The Inspector reads the chain, so it does not run in the DEMO
          environment — no RPC connection is attempted and no sample
          verdict is invented. Switch to live in Settings, then open
          this tab: it inspects the deployed GasPass native sponsor by
          default, or any sponsor address you paste.
        </p>
      </Card>
    );
  }

  const verdict = result?.verdict;
  const verdictTone = verdict?.overall === 'READY' ? 'success' as const
    : verdict?.overall === 'BLOCKED' ? 'danger' as const
      : 'neutral' as const;

  // A verdict belongs to the exact inputs that produced it. If the
  // judge edits a field afterwards, say so on the hero instead of
  // letting the old verdict be read as the new sponsor's. Address
  // identity is case-insensitive: re-checksumming the same address
  // is not an input change.
  const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
  const stale = result !== null && (
    !sameAddress(sponsor, result.input.sponsor)
    || !sameAddress(sender, result.input.sender)
    || !sameAddress(target, result.input.target)
    || parseGasLimit(gasLimit) !== result.input.gasLimit
    || parseGweiToWei(feeGwei) !== result.input.maxFeeWei
  );

  const resetDefaults = () => {
    setSponsor(DEFAULT_SPONSOR);
    setSender(config.defaultUserAddress ?? '');
    setTarget(DEFAULT_TARGET);
    setGasLimit('150000');
    setFeeGwei('1');
    setInputError(null);
    setCopied('idle');
  };

  const onEnter = (e: { key: string }) => {
    if (e.key === 'Enter' && !loading) void inspect();
  };
  const inputA11y = {
    onKeyDown: onEnter,
    autoCapitalize: 'none' as const,
    autoCorrect: 'off' as const,
    'aria-describedby': inputError ? 'insp-error' : undefined,
  };

  const copySummary = async () => {
    if (!result || !verdict) return;
    const lines = [
      `GasPass Sponsor Inspector: ${verdict.overall}`
        + (verdict.decline ? ` — decline: ${verdict.decline}` : ''),
      `Sponsor ${result.input.sponsor}`,
      `Sender ${result.input.sender} · Target ${result.input.target}`,
      `Call ${result.input.gasLimit.toString()} gas × max fee `
        + `${formatGweiExact(result.input.maxFeeWei)}`
        + ` · reserve ${formatProsExact(verdict.reserveWei)}`,
      `Locked ${result.reads.lockedWei !== undefined
        ? formatProsExact(result.reads.lockedWei) : 'UNKNOWN'}`,
      result.reads.blockNumber !== undefined
        ? `Read at block ${result.reads.blockNumber.toString()}`
        : 'No pinned block (RPC unreachable) — verdict UNKNOWN, not guessed',
      `Checked ${result.checkedAt.toLocaleString()}. Point-in-time `
        + 'read-only preview, not a reservation; final approval is the '
        + 'protocol willPay at inclusion.',
    ];
    // copyText never throws synchronously (clipboard.ts): outside a
    // secure context navigator.clipboard is undefined.
    setCopied(await copyText(lines.join('\n')) ? 'done' : 'failed');
  };

  return (
    <>
      <Card hero>
        {/* aria-busy on inner div: Card (ui.tsx) takes no aria props */}
        <div className="row-flex" aria-busy={loading} style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 520px', minWidth: 0 }}>
            <div className="stat-label">Sponsor Inspector verdict</div>
            <div className="stat-value hero" role="status" aria-live="polite">
              {/* While re-reading (Refresh / RPC or source switch) the
                  previous READY/BLOCKED must not sit in the hero as
                  the current verdict; its timestamped detail stays
                  in the sub-line below. */}
              {loading ? 'Reading…' : verdict ? verdict.overall : 'UNKNOWN'}
            </div>
            <div className="stat-sub">
              {/* Same stale-verdict rule as the hero value above: while
                  re-reading, the previous decline/READY sentence must
                  not read as the current verdict. */}
              {loading
                ? 'Re-reading over RPC — the previous verdict is not current. '
                : verdict?.decline
                  ? <>Decline: <strong>{verdict.decline}</strong>. </>
                  : verdict?.overall === 'READY'
                    ? 'Every check passed at the read block (water-level warning below still applies). '
                    : 'A required read could not be completed — no verdict is guessed. '}
              {result
                ? <>
                    {loading ? 'Previous read — reserve ' : 'Reserve '}
                    {formatProsExact(verdict?.reserveWei ?? 0n)} (
                    {result.input.gasLimit.toString()} gas × max fee), read at{' '}
                    {result.reads.blockNumber !== undefined
                      ? `block ${result.reads.blockNumber.toString()}`
                      : 'no pinned block (RPC unreachable)'}{' '}
                    · {result.checkedAt.toLocaleString()}. Point-in-time
                    preview, not a reservation: budget and lock can change
                    before inclusion.
                  </>
                : 'Reading the sponsor over read-only RPC…'}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
            <Badge tone={verdictTone}>{loading ? 'READING' : verdict ? verdict.overall : 'UNKNOWN'}</Badge>
            {stale ? <Badge tone="warning">INPUTS CHANGED — RE-INSPECT</Badge> : null}
          </div>
        </div>
        {stale ? (
          <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 10 }}>
            The verdict above is for the previous inputs, not the fields
            now shown. Press Inspect sponsor to read the edited call.
          </p>
        ) : null}
        {!loading && result && result.failures.length > 0 ? (
          <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
            Reads that failed and stay UNKNOWN (never filled in):{' '}
            {[...new Set(result.failures)].join(', ')}.
          </p>
        ) : null}
      </Card>

      <Card className="section-gap">
        <CardHead
          title="Inspect a sponsor"
          sub="Read-only eth_call previews at one pinned block — no wallet, no signing, no transaction, no quota consumed"
        />
        <div className="field">
          <label className="field-label" htmlFor="insp-sponsor">Sponsor address</label>
          <input id="insp-sponsor" className="input mono" value={sponsor}
            onChange={(e) => { setSponsor(e.target.value); setInputError(null); }} spellCheck={false}
            autoComplete="off" placeholder="0x…" {...inputA11y} />
        </div>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="insp-sender">Sender address</label>
            <input id="insp-sender" className="input mono" value={sender}
              onChange={(e) => { setSender(e.target.value); setInputError(null); }} spellCheck={false}
              autoComplete="off" placeholder="0x…" {...inputA11y} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="insp-target">Call target</label>
            <input id="insp-target" className="input mono" value={target}
              onChange={(e) => { setTarget(e.target.value); setInputError(null); }} spellCheck={false}
              autoComplete="off" placeholder="0x…" {...inputA11y} />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="insp-gas">Gas limit</label>
            <input id="insp-gas" className="input mono" value={gasLimit}
              onChange={(e) => { setGasLimit(e.target.value); setInputError(null); }} inputMode="numeric"
              spellCheck={false} autoComplete="off" {...inputA11y} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="insp-fee">Max fee (gwei)</label>
            <input id="insp-fee" className="input mono" value={feeGwei}
              onChange={(e) => { setFeeGwei(e.target.value); setInputError(null); }} inputMode="decimal"
              spellCheck={false} autoComplete="off" {...inputA11y} />
          </div>
          <div className="field" style={{ flex: '0 1 auto', alignSelf: 'flex-end' }}>
            <button type="button" className="btn primary" disabled={loading}
              onClick={() => void inspect()}>
              {loading ? 'Inspecting…' : 'Inspect sponsor'}
            </button>
          </div>
          <div className="field" style={{ flex: '0 1 auto', alignSelf: 'flex-end' }}>
            <button type="button" className="btn" disabled={loading}
              onClick={resetDefaults}>
              Reset to deployed sponsor
            </button>
          </div>
          {result ? (
            <div className="field" style={{ flex: '0 1 auto', alignSelf: 'flex-end' }}>
              <button type="button" className="btn" disabled={stale || loading}
                onClick={() => void copySummary()}>
                {copied === 'done' ? 'Summary copied'
                  : copied === 'failed' ? 'Copy failed — select text manually'
                    : 'Copy verdict summary'}
              </button>
            </div>
          ) : null}
        </div>
        {inputError ? <div className="inline-error" role="alert" id="insp-error">{inputError}</div> : null}
        <p className="secondary" style={{ fontSize: 12.5 }}>
          Prefilled with the deployed GasPass native sponsor, the public
          operator sender, and the proof ReferenceApp target — edit any
          field to inspect another sponsor, sender, or call. The preview
          is a single zero-value, empty-calldata call; selector caps for
          real calldata are therefore not exercised here.
        </p>
      </Card>

      {result ? (
        <>
          <div className="kv-grid section-gap" role="group" aria-label="Inspector live figures">
            <div className="kv-cell">
              <div className="kv-label">Locked balance</div>
              <div className="kv-value num">{result.reads.lockedWei !== undefined ? formatProsExact(result.reads.lockedWei) : 'UNKNOWN'}</div>
              <div className="kv-sub">vaultStatus() at the pinned block</div>
            </div>
            <div className="kv-cell">
              <div className="kv-label">Registry cap</div>
              <div className="kv-value num">{result.reads.capWei !== undefined ? formatGweiExact(result.reads.capWei) : 'UNKNOWN'}</div>
              <div className="kv-sub">max gas price the registry allows</div>
            </div>
            <div className="kv-cell">
              <div className="kv-label">Sender budget remaining</div>
              <div className="kv-value num">{result.reads.remainingWei !== undefined ? formatProsExact(result.reads.remainingWei) : 'UNKNOWN'}</div>
              <div className="kv-sub">remainingBudget(sender); 0 = fail-closed</div>
            </div>
            <div className="kv-cell">
              <div className="kv-label">Reserve for this call</div>
              <div className="kv-value num">{formatProsExact(result.verdict.reserveWei)}</div>
              <div className="kv-sub">gas limit × max fee, exact, no buffer</div>
            </div>
          </div>

          <Card className="section-gap">
            <CardHead
              title="Named checks"
              sub="Every rule that decides the verdict, in order — a decline names its rule, an unread rule says UNKNOWN"
            />
            <ul className="list-plain">
              {result.verdict.checks.map((check) => (
                <li key={check.id}>
                  <div className="row-flex">
                    <Badge tone={statusTone(check.status)}>{check.status.toUpperCase()}</Badge>
                    <strong style={{ fontSize: 13.5 }}>{check.label}</strong>
                  </div>
                  <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>
                    {check.detail}
                  </div>
                </li>
              ))}
            </ul>
            <p className="secondary" style={{ fontSize: 12.5, marginTop: 10 }}>
              Decision codes 0 Approved, 8 GasLimitTooHigh, and 9
              InsufficientBudget are the observed parity codes; 1, 2, 3, 4,
              6, and 7 are GasPass-local extensions and are labelled local.
              The registry water level has no view, so locked-balance
              cover is a warning, never a silent pass. Final approval is
              the protocol willPay at inclusion — this preview reserves
              nothing.
            </p>
          </Card>
        </>
      ) : null}
    </>
  );
}
