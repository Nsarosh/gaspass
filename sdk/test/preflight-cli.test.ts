/**
 * preflight-cli.test.ts — preflight-guard CLI (Phase 8.5.97).
 *
 * Parity fixtures are the Session 2 ChallengeSponsor evidence cases
 * (evidence/challenge-sponsor/, block 34,405,378): A quota 0.02 PROS,
 * B 0.01, C 0; maxGasLimitPerTx 300,000. Expected decisions are the
 * recorded checkPayment outcomes. Offline: the CLI sends nothing.
 */
import { describe, expect, it } from 'vitest';
import {
  formatPreflightHuman,
  formatPros,
  main,
  parseDecimalScaled,
  parsePreflightArgs,
  preflightToJson,
  runPreflight,
} from '../examples/preflight-cli.js';

const NOW = 1_800_000_000n;
const run = (argv: string[]) => runPreflight(parsePreflightArgs(argv), NOW);

describe('preflight CLI evidence parity', () => {
  it('A: 150k x 1 gwei, quota 0.02 -> accept Decision 0, leaves 0.01985', () => {
    const o = run(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02']);
    expect(o.result.verdict).toBe('accept');
    expect(o.result.decisionCode).toBe(0);
    expect(o.result.reserveWei).toBe(150_000_000_000_000n);
    expect(o.result.quotaRemainingAfterWei).toBe(19_850_000_000_000_000n);
    expect(o.exitCode).toBe(0);
  });

  it('B: 150k x 1 gwei, quota 0.01 -> accept Decision 0, leaves 0.00985', () => {
    const o = run(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.01']);
    expect(o.result.verdict).toBe('accept');
    expect(o.result.decisionCode).toBe(0);
    expect(o.result.quotaRemainingAfterWei).toBe(9_850_000_000_000_000n);
  });

  it('C: zero quota -> reject Decision 9 with full-reserve shortfall', () => {
    const o = run(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0']);
    expect(o.result.verdict).toBe('reject');
    expect(o.result.decisionCode).toBe(9);
    expect(o.result.quotaRemainingAfterWei).toBe(-150_000_000_000_000n);
    expect(o.exitCode).toBe(2);
    expect(formatPreflightHuman(o)).toContain('Ask the sponsor for quota first');
  });

  it('exact edge: 100k x 200 gwei == quota 0.02 -> accept, leaves 0', () => {
    const o = run(['--gas-limit', '100000', '--fee-gwei', '200', '--quota-pros', '0.02']);
    expect(o.result.verdict).toBe('accept');
    expect(o.result.decisionCode).toBe(0);
    expect(o.result.atQuotaBoundary).toBe(true);
    expect(o.result.quotaRemainingAfterWei).toBe(0n);
  });

  it('over edge: fee +1 wei -> reject Decision 9, shortfall 100,000 wei', () => {
    const o = run([
      '--gas-limit', '100000',
      '--max-fee-per-gas-wei', '200000000001',
      '--quota-pros', '0.02',
    ]);
    expect(o.result.verdict).toBe('reject');
    expect(o.result.decisionCode).toBe(9);
    expect(o.result.quotaRemainingAfterWei).toBe(-100_000n);
    expect(o.result.maxAffordableGasLimit).toBe(99_999n);
    expect(o.result.maxAffordableFeePerGas).toBe(200_000_000_000n);
  });

  it('gas limit 300,001 -> reject Decision 8 (GasLimitTooHigh)', () => {
    const o = run(['--gas-limit', '300001', '--fee-gwei', '1', '--quota-pros', '0.02']);
    expect(o.result.verdict).toBe('reject');
    expect(o.result.decisionCode).toBe(8);
    expect(o.result.decisionName).toBe('GasLimitTooHigh');
    expect(o.exitCode).toBe(2);
  });

  it('stale snapshot downgrades an accept to limited (exit 3)', () => {
    const o = run([
      '--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02',
      '--snapshot-age-seconds', '3600',
    ]);
    expect(o.result.verdict).toBe('limited');
    expect(o.exitCode).toBe(3);
    expect(o.result.provenance.stale).toBe(true);
  });

  it('paused sponsor rejects without inventing a Decision code', () => {
    const o = run([
      '--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02', '--paused',
    ]);
    expect(o.result.verdict).toBe('reject');
    expect(o.result.decisionCode).toBeNull();
  });
});

describe('preflight CLI parsing', () => {
  it('parses exact decimals: 200.000000001 gwei and wei/pros alternatives agree', () => {
    expect(parseDecimalScaled('200.000000001', 9, '--fee-gwei')).toBe(200_000_000_001n);
    expect(parseDecimalScaled('0.01985', 18, '--quota-pros')).toBe(19_850_000_000_000_000n);
    const a = parsePreflightArgs(['--gas-limit', '150,000', '--fee-gwei', '1', '--quota-wei', '20000000000000000']);
    expect(a.gasLimit).toBe(150_000n);
    expect(a.quotaWei).toBe(20_000_000_000_000_000n);
  });

  it('rejects missing/conflicting/malformed input as usage errors', () => {
    expect(() => parsePreflightArgs([])).toThrow('--gas-limit is required');
    expect(() =>
      parsePreflightArgs(['--gas-limit', '1', '--fee-gwei', '1', '--max-fee-per-gas-wei', '1', '--quota-pros', '1']),
    ).toThrow('exactly one of --fee-gwei');
    expect(() =>
      parsePreflightArgs(['--gas-limit', '1', '--fee-gwei', '1', '--quota-pros', '1', '--quota-wei', '1']),
    ).toThrow('exactly one of --quota-pros');
    expect(() =>
      parsePreflightArgs(['--gas-limit', '-5', '--fee-gwei', '1', '--quota-pros', '1']),
    ).toThrow('non-negative integer');
    expect(() =>
      parsePreflightArgs(['--gas-limit', '1.5', '--fee-gwei', '1', '--quota-pros', '1']),
    ).toThrow('non-negative integer');
    expect(() =>
      parsePreflightArgs(['--gas-limit', '1', '--fee-gwei', '0.0000000001', '--quota-pros', '1']),
    ).toThrow('at most 9 decimal places');
    expect(() => parsePreflightArgs(['--bogus'])).toThrow('Unknown argument');
    expect(() => parsePreflightArgs(['--gas-limit'])).toThrow('needs a value');
  });

  it('rejects decimal commas and misplaced separators instead of inflating inputs', () => {
    // Regression: stripping every comma read 0,02 as 2 PROS (100x
    // quota) and 1,5 gwei as 15 — the guard inflated its own inputs.
    expect(() => parseDecimalScaled('0,02', 18, '--quota-pros')).toThrow(
      'misplaced thousands separators',
    );
    expect(() => parseDecimalScaled('1,5', 9, '--fee-gwei')).toThrow(
      'misplaced thousands separators',
    );
    expect(() => parseDecimalScaled('1.000,001', 18, '--quota-pros')).toThrow(
      'non-negative decimal number',
    );
    for (const bad of ['1,,000', ',100', '100,', '1_5', '15,00', '1,000_000']) {
      expect(() =>
        parsePreflightArgs(['--gas-limit', bad, '--fee-gwei', '1', '--quota-pros', '1']),
      ).toThrow('misplaced thousands separators');
    }
    // Correct grouping still parses, in both separator styles.
    const grouped = parsePreflightArgs([
      '--gas-limit', '1,000,000', '--fee-gwei', '1', '--quota-pros', '1,000.5',
    ]);
    expect(grouped.gasLimit).toBe(1_000_000n);
    expect(grouped.quotaWei).toBe(1_000_500_000_000_000_000_000n);
    expect(
      parsePreflightArgs(['--gas-limit', '1_000_000', '--fee-gwei', '1', '--quota-pros', '1'])
        .gasLimit,
    ).toBe(1_000_000n);
  });

  it('supports --flag=value, rejects boolean values and cross-form duplicates', () => {
    const eq = parsePreflightArgs(['--gas-limit=150000', '--fee-gwei=1', '--quota-pros=0.02']);
    expect(eq.gasLimit).toBe(150_000n);
    expect(eq.quotaWei).toBe(20_000_000_000_000_000n);
    expect(() =>
      parsePreflightArgs(['--gas-limit', '1', '--gas-limit=2', '--fee-gwei', '1', '--quota-pros', '1']),
    ).toThrow('given more than once');
    expect(() => parsePreflightArgs(['--json=true'])).toThrow('takes no value');
    expect(() => parsePreflightArgs(['--gas-limit='])).toThrow('needs a value');
    expect(() => parsePreflightArgs(['--bogus=1'])).toThrow('Unknown argument');
  });

  it('bounds numeric length and lets --help win over malformed args', () => {
    expect(() =>
      parsePreflightArgs(['--gas-limit', '9'.repeat(200), '--fee-gwei', '1', '--quota-pros', '1']),
    ).toThrow('implausibly long');
    expect(parsePreflightArgs(['--bogus', '--help']).help).toBe(true);
    expect(parsePreflightArgs(['-h']).help).toBe(true);
  });

  it('formatPros is exact, including negatives and zero', () => {
    expect(formatPros(0n)).toBe('0');
    expect(formatPros(19_850_000_000_000_000n)).toBe('0.01985');
    expect(formatPros(-100_000n)).toBe('-0.0000000000001');
    expect(formatPros(10n ** 18n)).toBe('1');
  });
});

describe('preflight CLI output', () => {
  it('human output states verdict, Decision, quota and preflight-only', () => {
    const text = formatPreflightHuman(
      run(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02']),
    );
    expect(text).toContain('PREFLIGHT ONLY, no transaction sent');
    expect(text).toContain('Verdict: accept  Decision 0 (Approved)');
    expect(text).toContain('Quota after: 19850000000000000 wei (0.01985 PROS)');
  });

  it('JSON output is parseable, bigints as strings, transactionSent false', () => {
    const parsed = JSON.parse(
      preflightToJson(
        run([
          '--gas-limit', '100000', '--max-fee-per-gas-wei', '200000000001',
          '--quota-pros', '0.02', '--json',
        ]),
      ),
    ) as Record<string, unknown>;
    expect(parsed['verdict']).toBe('reject');
    expect(parsed['decisionCode']).toBe(9);
    expect(parsed['shortfallWei']).toBe('100000');
    expect(parsed['transactionSent']).toBe(false);
    expect(parsed['preflightOnly']).toBe(true);
  });

  it('main() returns exit codes and never throws on bad input', () => {
    const sink = { out: (_t: string) => {}, err: (_t: string) => {} };
    expect(main(['--help'], sink)).toBe(0);
    expect(main(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02'], sink)).toBe(0);
    expect(main(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0'], sink)).toBe(2);
    expect(main(['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02', '--snapshot-age-seconds', '3600'], sink)).toBe(3);
    expect(main(['--nope'], sink)).toBe(1);
    expect(
      main(['--gas-limit', '1', '--fee-gwei', '1', '--quota-pros', '1', '--wallet', 'not-an-address'], sink),
    ).toBe(1);
  });
});
