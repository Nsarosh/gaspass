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
  buildProofBundle,
  formatPreflightHuman,
  formatPros,
  cliVersion,
  main,
  mainCli,
  parseDecimalScaled,
  parsePreflightArgs,
  parseTxData,
  preflightToJson,
  runPreflight,
  verifyProofBundle,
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

describe('preflight CLI real allowlist (no assumed pass)', () => {
  const base = ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02'];
  const DEAD = '0x000000000000000000000000000000000000dEaD';

  it('changing --target without allowlisting it rejects (evidence default list)', () => {
    const o = run([...base, '--target', DEAD]);
    expect(o.result.verdict).toBe('reject');
    expect(o.exitCode).toBe(2);
    expect(o.result.checks.find((c) => c.id === 'target-allowlist')?.status).toBe('fail');
    expect(formatPreflightHuman(o)).toContain('Allowlist (recorded-evidence-default)');
  });

  it('caller-supplied --allow-target/--allow-selector replace the defaults', () => {
    const o = run([
      ...base, '--target', DEAD, '--selector', '0xdeadbeef',
      '--allow-target', DEAD, '--allow-selector', '0xdeadbeef',
    ]);
    expect(o.result.verdict).toBe('accept');
    expect(o.result.decisionCode).toBe(0);
    expect(formatPreflightHuman(o)).toContain('Allowlist (caller-supplied)');
    // The recorded ReferenceApp is no longer allowlisted once replaced.
    const replaced = run([...base, '--allow-target', DEAD]);
    expect(replaced.result.verdict).toBe('reject');
  });

  it('repeatable allowlist flags dedupe and accept --flag=value', () => {
    const o = parsePreflightArgs([
      ...base, `--allow-target=${DEAD}`, '--allow-target', DEAD.toLowerCase(),
      '--allow-selector=0xA444F5E9',
    ]);
    expect(o.allowedTargets).toEqual([DEAD]);
    expect(o.allowedSelectors).toEqual(['0xa444f5e9']);
  });

  it('malformed allowlist entries are usage errors, never passes', () => {
    expect(() => parsePreflightArgs([...base, '--allow-target', 'not-an-address'])).toThrow(
      'expects a 0x address',
    );
    expect(() => parsePreflightArgs([...base, '--allow-selector', '0x1234'])).toThrow(
      '4-byte selector',
    );
    expect(() => parsePreflightArgs([...base, '--target', '0x123'])).toThrow('0x address');
  });

  it('non-evidence wallet is unknown (limited) until authorization is stated', () => {
    const unknown = run([...base, '--wallet', DEAD]);
    expect(unknown.result.verdict).toBe('limited');
    expect(unknown.exitCode).toBe(3);
    expect(run([...base, '--wallet', DEAD, '--authorized']).result.verdict).toBe('accept');
    const denied = run([...base, '--wallet', DEAD, '--unauthorized']);
    expect(denied.result.verdict).toBe('reject');
    expect(() => parsePreflightArgs([...base, '--authorized', '--unauthorized'])).toThrow(
      'conflict',
    );
  });
});

describe('preflight CLI --tx-data parsing', () => {
  const base = ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02'];
  const RUN0 =
    '0xa444f5e90000000000000000000000000000000000000000000000000000000000000000';
  const RUN1 =
    '0xa444f5e90000000000000000000000000000000000000000000000000000000000000001';

  it('derives the selector from calldata (run(0) and run(1) both parse)', () => {
    for (const data of [RUN0, RUN1]) {
      const o = run([...base, '--tx-data', data]);
      expect(o.options.selector).toBe('0xa444f5e9');
      expect(o.options.selectorSource).toBe('tx-data');
      expect(o.result.verdict).toBe('accept');
    }
    expect(parseTxData('0xA444F5E9')).toBe('0xa444f5e9');
  });

  it('calldata selector is allowlist-checked like any other selector', () => {
    const o = run([...base, '--tx-data', '0xdeadbeef00000000']);
    expect(o.options.selector).toBe('0xdeadbeef');
    expect(o.result.verdict).toBe('reject');
    const allowed = run([...base, '--tx-data', '0xdeadbeef00000000', '--allow-selector', '0xdeadbeef']);
    expect(allowed.result.verdict).toBe('accept');
  });

  it('rejects short, odd-length, non-hex and oversized calldata', () => {
    expect(() => parseTxData('0x')).toThrow('even-length');
    expect(() => parseTxData('0xa444f5')).toThrow('at least 4 bytes');
    expect(() => parseTxData('0xa444f5e')).toThrow('even-length');
    expect(() => parseTxData('a444f5e9')).toThrow('even-length');
    expect(() => parseTxData(`0x${'ab'.repeat(32_769)}`)).toThrow('over the');
  });

  it('--selector disagreeing with --tx-data is a usage error', () => {
    expect(() =>
      parsePreflightArgs([...base, '--tx-data', RUN0, '--selector', '0xdeadbeef']),
    ).toThrow('disagrees with --tx-data selector');
    expect(
      parsePreflightArgs([...base, '--tx-data', RUN0, '--selector', '0xa444f5e9']).selector,
    ).toBe('0xa444f5e9');
  });
});

describe('preflight CLI hash proof bundle', () => {
  const base = ['--gas-limit', '150000', '--fee-gwei', '1', '--quota-pros', '0.02'];

  it('carries decisionCode, exact maxReserveWei and boundaryMarginWei, no buffer', () => {
    const bundle = buildProofBundle(run(base));
    expect(bundle['decisionCode']).toBe(0);
    expect(bundle['maxReserveWei']).toBe('150000000000000');
    expect(bundle['boundaryMarginWei']).toBe('19850000000000000');
    expect(bundle['gasLimitMargin']).toBe('150000');
    expect(bundle['bufferApplied']).toBe(false);
    expect(String(bundle['gasModel'])).toContain('no buffer applied');
    expect(bundle).not.toHaveProperty('bufferedGasLimit');
    expect(bundle['signed']).toBe(false);
    expect(bundle['signature']).toBeNull();
    expect(bundle['hashAlgorithm']).toBe('sha256');
    expect(bundle['transactionSent']).toBe(false);
  });

  it('hash verifies, is deterministic, and tampering breaks it', () => {
    const a = buildProofBundle(run(base));
    const b = buildProofBundle(run(base));
    expect(a.bundleHash).toBe(b.bundleHash);
    expect(a.bundleHash).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyProofBundle(a)).toBe(true);
    expect(verifyProofBundle({ ...a, decisionCode: 9 })).toBe(false);
    expect(verifyProofBundle({ ...a, boundaryMarginWei: '0' })).toBe(false);
  });

  it('over-edge bundle records Decision 9 and the negative margin exactly', () => {
    const bundle = buildProofBundle(
      run([
        '--gas-limit', '100000', '--max-fee-per-gas-wei', '200000000001',
        '--quota-pros', '0.02',
      ]),
    );
    expect(bundle['decisionCode']).toBe(9);
    expect(bundle['maxReserveWei']).toBe('20000000000100000');
    expect(bundle['boundaryMarginWei']).toBe('-100000');
    expect(verifyProofBundle(bundle)).toBe(true);
  });

  it('--json embeds the bundle; --proof-bundle prints only the bundle', () => {
    const parsed = JSON.parse(preflightToJson(run([...base, '--json']))) as Record<string, unknown>;
    const embedded = parsed['proofBundle'] as Record<string, unknown>;
    expect(embedded['decisionCode']).toBe(0);
    expect(typeof embedded['bundleHash']).toBe('string');

    let printed = '';
    const code = main([...base, '--proof-bundle'], {
      out: (t: string) => { printed = t; },
      err: (_t: string) => {},
    });
    expect(code).toBe(0);
    const only = JSON.parse(printed) as Record<string, unknown>;
    expect(only['kind']).toBe('preflight-proof-bundle');
    expect(only).not.toHaveProperty('explanation');
  });
});

describe('CLI first-run DX (version, help topics, flag suggestions)', () => {
  const capture = () => {
    const lines: string[] = [];
    return {
      lines,
      io: { out: (t: string) => lines.push(t), err: (t: string) => lines.push(t) },
    };
  };

  it('--version prints the package version and exits 0', async () => {
    const { lines, io } = capture();
    expect(await mainCli(['--version'], io)).toBe(0);
    expect(lines).toEqual([`gaspass-sdk ${cliVersion()}`]);
    expect(cliVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('help / help doctor / help audit print the matching help, exit 0', async () => {
    for (const [argv, marker] of [
      [['help'], 'preflight guard'],
      [['help', 'doctor'], 'native doctor'],
      [['help', 'audit'], 'sponsor audit'],
    ] as const) {
      const { lines, io } = capture();
      expect(await mainCli([...argv], io)).toBe(0);
      expect(lines.join('\n')).toContain(marker);
    }
  });

  it('unknown help topic is a usage error and is not echoed', async () => {
    const { lines, io } = capture();
    expect(await mainCli(['help', 's3cret-topic'], io)).toBe(1);
    expect(lines.join('\n')).not.toContain('s3cret-topic');
    expect(lines.join('\n')).toContain('help doctor');
  });

  it('typo flag suggests the closest known flag (preflight/doctor/audit)', async () => {
    for (const [argv, suggestion] of [
      [['--gas-lmit', '150000'], '--gas-limit'],
      [['doctor', '--senderr', '0x0'], '--sender'],
      [['audit', '--sponso', '0x0'], '--sponsor'],
    ] as const) {
      const { lines, io } = capture();
      expect(await mainCli([...argv], io)).toBe(1);
      expect(lines.join('\n')).toContain(`did you mean ${suggestion}?`);
    }
  });

  it('unrelated unknown flag gets no suggestion and secrets stay unprinted', async () => {
    const { lines, io } = capture();
    expect(await mainCli(['--zzzzzz'], io)).toBe(1);
    expect(lines.join('\n')).not.toContain('did you mean');
    const secret = capture();
    expect(await mainCli(['correct-horse-battery-staple'], secret.io)).toBe(1);
    expect(secret.lines.join('\n')).not.toContain('correct-horse');
  });
});
