#!/usr/bin/env node
/**
 * preflight-cli.ts — GasPass preflight-guard CLI demo (Phase 8.5.97).
 *
 * Wraps `simulatePolicy` + `explainSimulation` /
 * `formatQuotaExplanation` in a small command-line guard:
 *
 *   npm --prefix sdk run preflight -- \
 *     --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
 *
 * PREFLIGHT ONLY — no transaction sent. No network, no wallet, no
 * signing, no secrets, no quota consumed. The snapshot is exactly what
 * the caller passes on the command line (source `manual`); the CLI
 * checks the gas-limit and quota-reserve boundaries and assumes the
 * wallet is authorized, the target/selector are allowlisted, and the
 * sponsor is not paused unless `--paused` is given. It predicts
 * sponsor approval against those supplied values — it does not read
 * chain state and does not prove the values are current. Use
 * `--snapshot-age-seconds` to model a stale snapshot: an otherwise
 * accepting verdict is then downgraded to `limited`, never silently
 * passed.
 *
 * Exit codes: 0 = accept, 2 = reject, 3 = limited, 1 = usage error.
 * A reject/limited exit code is the guard doing its job, not a crash.
 *
 * Defaults mirror the recorded ChallengeSponsor evidence snapshot
 * (evidence/challenge-sponsor/, block 34,405,378): maxGasLimitPerTx
 * 300,000, ReferenceApp target, `run(uint256)` selector 0xa444f5e9.
 * Decision codes are the recorded `checkPayment` parity values:
 * 0 Approved, 8 GasLimitTooHigh, 9 InsufficientBudget.
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  explainSimulation,
  formatQuotaExplanation,
  simulatePolicy,
  type QuotaExplanation,
  type SimulationResult,
} from '../src/index.js';

export const PREFLIGHT_EXIT = { accept: 0, usage: 1, reject: 2, limited: 3 } as const;

const DEFAULT_WALLET = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54'; // evidence wallet A
const DEFAULT_TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983'; // ReferenceApp
const DEFAULT_SELECTOR = '0xa444f5e9'; // run(uint256)
const DEFAULT_MAX_GAS_LIMIT = 300_000n;
const WEI_PER_PROS = 10n ** 18n;

export interface PreflightOptions {
  gasLimit: bigint;
  maxFeePerGasWei: bigint;
  quotaWei: bigint;
  maxGasLimit: bigint;
  wallet: string;
  target: string;
  selector: string;
  paused: boolean;
  snapshotAgeSeconds: bigint;
  json: boolean;
  help: boolean;
}

export class PreflightUsageError extends Error {}

export const PREFLIGHT_HELP = `GasPass preflight guard — PREFLIGHT ONLY, no transaction sent.

Usage:
  npm --prefix sdk run preflight -- --gas-limit <gas> \\
      (--fee-gwei <gwei> | --max-fee-per-gas-wei <wei>) \\
      (--quota-pros <PROS> | --quota-wei <wei>) [options]

Required:
  --gas-limit <gas>              Declared gas limit (integer > 0).
  --fee-gwei <gwei>              Max fee per gas in gwei (up to 9 decimals,
                                 so 200.000000001 is exact to 1 wei).
  --max-fee-per-gas-wei <wei>    Max fee per gas in wei (alternative).
  --quota-pros <PROS>            Remaining quota in PROS (up to 18 decimals).
  --quota-wei <wei>              Remaining quota in wei (alternative).

Options:
  --max-gas-limit <gas>          Per-tx gas cap (default 300000, the
                                 recorded ChallengeSponsor cap).
  --wallet <0x-address>          Wallet label for the snapshot.
  --target <0x-address>          Call target (assumed allowlisted).
  --selector <0x-4-bytes>        Call selector (assumed allowlisted).
  --paused                       Model a paused sponsor.
  --snapshot-age-seconds <n>     Age of the supplied snapshot; > 60
                                 downgrades an accept to limited.
  --json                         Machine-readable output (bigints as strings).
  --help                         This text.

Value flags also accept --flag=value. Thousands separators must be
correctly grouped (150,000); a comma is never a decimal point.

Verdict: accept / reject / limited, with the Decision code
(0 Approved, 8 GasLimitTooHigh, 9 InsufficientBudget) when a recorded
checkPayment boundary decides. Exit codes: 0 accept, 2 reject,
3 limited, 1 usage error. No network, no wallet, no signing, no
transaction sent, no quota consumed.`;

/**
 * Thousands separators are accepted only in correct grouping
 * (`150,000`, `1_000_000`). Stripping every `,`/`_` unconditionally
 * silently re-read a decimal comma as grouping: `--quota-pros 0,02`
 * became 2 PROS (100x the intended quota) and `--fee-gwei 1,5`
 * became 15 gwei — a guard that inflates its own inputs can accept
 * what it should reject. Misplaced separators are a usage error.
 */
const GROUPED_INTEGER = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:_\d{3})+)$/;
// uint256 max is 78 digits; anything far longer is a typo or abuse,
// not a gas/quota value. Bound it before BigInt() chews on it.
const MAX_NUMERIC_LENGTH = 128;

function stripGroupedSeparators(raw: string, flag: string): string {
  if (raw.length > MAX_NUMERIC_LENGTH) {
    throw new PreflightUsageError(
      `${flag} value is implausibly long (${raw.length} characters, max ${MAX_NUMERIC_LENGTH}).`,
    );
  }
  if (!GROUPED_INTEGER.test(raw)) {
    throw new PreflightUsageError(
      `${flag} has misplaced thousands separators: ${raw} ` +
        '(use plain digits or grouped thousands like 150,000; ' +
        'a comma is never a decimal point — write 0.02, not 0,02)',
    );
  }
  return raw.replace(/[,_]/g, '');
}

/** Exact decimal-string -> scaled bigint. Rejects floats/signs/exponents. */
export function parseDecimalScaled(
  raw: string,
  scaleDecimals: number,
  flag: string,
): bigint {
  if (raw.length > MAX_NUMERIC_LENGTH) {
    throw new PreflightUsageError(
      `${flag} value is implausibly long (${raw.length} characters, max ${MAX_NUMERIC_LENGTH}).`,
    );
  }
  const match = /^([0-9,_]+)(?:\.(\d+))?$/.exec(raw);
  if (match === null) {
    throw new PreflightUsageError(
      `${flag} expects a non-negative decimal number, got: ${raw}`,
    );
  }
  const whole = stripGroupedSeparators(match[1] as string, flag);
  const frac = match[2] ?? '';
  if (frac.length > scaleDecimals) {
    throw new PreflightUsageError(
      `${flag} supports at most ${scaleDecimals} decimal places (exact integer arithmetic, no rounding), got: ${raw}`,
    );
  }
  const scale = 10n ** BigInt(scaleDecimals);
  return BigInt(whole) * scale + BigInt(frac.padEnd(scaleDecimals, '0') || '0');
}

function parseInteger(raw: string, flag: string): bigint {
  if (!/^[0-9,_]+$/.test(raw)) {
    throw new PreflightUsageError(`${flag} expects a non-negative integer, got: ${raw}`);
  }
  return BigInt(stripGroupedSeparators(raw, flag));
}

const VALUE_FLAGS = new Set([
  '--gas-limit',
  '--fee-gwei',
  '--max-fee-per-gas-wei',
  '--quota-pros',
  '--quota-wei',
  '--max-gas-limit',
  '--wallet',
  '--target',
  '--selector',
  '--snapshot-age-seconds',
]);

export function parsePreflightArgs(argv: readonly string[]): PreflightOptions {
  const values = new Map<string, string>();
  let json = false;
  let paused = false;
  let help = false;
  // --help wins over other arguments (including malformed ones):
  // asking for help must never be a usage error.
  if (argv.includes('--help') || argv.includes('-h')) help = true;
  for (let i = 0; i < argv.length && !help; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--json') json = true;
    else if (arg === '--paused') paused = true;
    else if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new PreflightUsageError(`${arg} needs a value.`);
      }
      if (values.has(arg)) throw new PreflightUsageError(`${arg} given more than once.`);
      values.set(arg, value);
      i += 1;
    } else if (arg.startsWith('--') && arg.includes('=')) {
      // --flag=value form, equivalent to --flag value.
      const eq = arg.indexOf('=');
      const name = arg.slice(0, eq);
      const value = arg.slice(eq + 1);
      if (name === '--json' || name === '--paused' || name === '--help') {
        throw new PreflightUsageError(`${name} takes no value.`);
      }
      if (!VALUE_FLAGS.has(name)) {
        throw new PreflightUsageError(`Unknown argument: ${name} (try --help)`);
      }
      if (value === '') throw new PreflightUsageError(`${name} needs a value.`);
      if (values.has(name)) throw new PreflightUsageError(`${name} given more than once.`);
      values.set(name, value);
    } else {
      throw new PreflightUsageError(`Unknown argument: ${arg} (try --help)`);
    }
  }
  if (help) {
    return {
      gasLimit: 0n, maxFeePerGasWei: 0n, quotaWei: 0n,
      maxGasLimit: DEFAULT_MAX_GAS_LIMIT, wallet: DEFAULT_WALLET,
      target: DEFAULT_TARGET, selector: DEFAULT_SELECTOR,
      paused, snapshotAgeSeconds: 0n, json, help,
    };
  }

  const gasRaw = values.get('--gas-limit');
  if (gasRaw === undefined) throw new PreflightUsageError('--gas-limit is required (try --help).');
  const gasLimit = parseInteger(gasRaw, '--gas-limit');
  if (gasLimit === 0n) throw new PreflightUsageError('--gas-limit must be > 0.');

  const feeGwei = values.get('--fee-gwei');
  const feeWei = values.get('--max-fee-per-gas-wei');
  if ((feeGwei === undefined) === (feeWei === undefined)) {
    throw new PreflightUsageError('Give exactly one of --fee-gwei / --max-fee-per-gas-wei.');
  }
  const maxFeePerGasWei =
    feeGwei !== undefined
      ? parseDecimalScaled(feeGwei, 9, '--fee-gwei')
      : parseInteger(feeWei as string, '--max-fee-per-gas-wei');

  const quotaPros = values.get('--quota-pros');
  const quotaWeiRaw = values.get('--quota-wei');
  if ((quotaPros === undefined) === (quotaWeiRaw === undefined)) {
    throw new PreflightUsageError('Give exactly one of --quota-pros / --quota-wei.');
  }
  const quotaWei =
    quotaPros !== undefined
      ? parseDecimalScaled(quotaPros, 18, '--quota-pros')
      : parseInteger(quotaWeiRaw as string, '--quota-wei');

  const maxGasRaw = values.get('--max-gas-limit');
  const maxGasLimit =
    maxGasRaw === undefined ? DEFAULT_MAX_GAS_LIMIT : parseInteger(maxGasRaw, '--max-gas-limit');
  if (maxGasLimit === 0n) throw new PreflightUsageError('--max-gas-limit must be > 0.');

  const ageRaw = values.get('--snapshot-age-seconds');
  const snapshotAgeSeconds =
    ageRaw === undefined ? 0n : parseInteger(ageRaw, '--snapshot-age-seconds');

  return {
    gasLimit,
    maxFeePerGasWei,
    quotaWei,
    maxGasLimit,
    wallet: values.get('--wallet') ?? DEFAULT_WALLET,
    target: values.get('--target') ?? DEFAULT_TARGET,
    selector: values.get('--selector') ?? DEFAULT_SELECTOR,
    paused,
    snapshotAgeSeconds,
    json,
    help,
  };
}

export interface PreflightOutcome {
  options: PreflightOptions;
  result: SimulationResult;
  explanation: QuotaExplanation;
  exitCode: number;
}

/** Run the guard. `nowSeconds` is injectable for deterministic tests. */
export function runPreflight(
  options: PreflightOptions,
  nowSeconds: bigint = BigInt(Math.floor(Date.now() / 1000)),
): PreflightOutcome {
  const result = simulatePolicy({
    wallet: options.wallet as SimulationResult['wallet'],
    target: options.target as SimulationResult['target'],
    selector: options.selector as SimulationResult['selector'],
    gasLimit: options.gasLimit,
    maxFeePerGas: options.maxFeePerGasWei,
    nowSeconds,
    snapshot: {
      kind: 'challenge-sponsor',
      maxGasLimit: options.maxGasLimit,
      quotaRemainingWei: options.quotaWei,
      capturedAt: nowSeconds - options.snapshotAgeSeconds,
      source: 'manual',
      allowedTargets: [options.target as SimulationResult['target']],
      allowedSelectors: [options.selector as SimulationResult['selector']],
      authorized: true,
      paused: options.paused,
    },
  });
  const explanation = explainSimulation(result);
  const exitCode =
    result.verdict === 'accept'
      ? PREFLIGHT_EXIT.accept
      : result.verdict === 'reject'
        ? PREFLIGHT_EXIT.reject
        : PREFLIGHT_EXIT.limited;
  return { options, result, explanation, exitCode };
}

/** Exact PROS rendering of a wei amount (no floats, trailing zeros trimmed). */
export function formatPros(wei: bigint): string {
  const sign = wei < 0n ? '-' : '';
  const abs = wei < 0n ? -wei : wei;
  const whole = abs / WEI_PER_PROS;
  const frac = (abs % WEI_PER_PROS).toString().padStart(18, '0').replace(/0+$/, '');
  return `${sign}${whole.toString()}${frac === '' ? '' : `.${frac}`}`;
}

/**
 * Remediation text, with one presentation fix: at zero quota the
 * generic "lower gasLimit to at most 0" is true but useless — say so.
 */
export function remediationDetail(outcome: PreflightOutcome): string | null {
  const { options, result, explanation } = outcome;
  if (explanation.remediation === null) return null;
  if (options.quotaWei === 0n && result.decisionCode === 9) {
    return (
      `Ask the sponsor for quota first: at least ${result.reserveWei} wei ` +
      `(${formatPros(result.reserveWei)} PROS) for this call — no positive ` +
      'gasLimit fits a zero quota.'
    );
  }
  return explanation.remediation.detail;
}

export function formatPreflightHuman(outcome: PreflightOutcome): string {
  const { options, result, explanation } = outcome;
  const shortfall =
    result.quotaRemainingAfterWei !== null && result.quotaRemainingAfterWei < 0n
      ? -result.quotaRemainingAfterWei
      : null;
  const lines = [
    'GasPass preflight guard — PREFLIGHT ONLY, no transaction sent.',
    `Input: gasLimit=${options.gasLimit} maxFeePerGas=${options.maxFeePerGasWei} wei` +
      ` quota=${options.quotaWei} wei (${formatPros(options.quotaWei)} PROS)` +
      ` maxGasLimit=${options.maxGasLimit}${options.paused ? ' paused=true' : ''}` +
      ` snapshotAge=${options.snapshotAgeSeconds}s`,
    `Reserve: ${result.reserveWei} wei (${formatPros(result.reserveWei)} PROS)` +
      ` = gasLimit x maxFeePerGas (Pharos charges by declared gas_limit)`,
    `Verdict: ${result.verdict}` +
      (result.decisionCode !== null
        ? `  Decision ${result.decisionCode} (${result.decisionName})`
        : '  Decision n/a (no recorded checkPayment boundary decides)'),
    `Quota after: ${result.quotaRemainingAfterWei} wei` +
      (result.quotaRemainingAfterWei !== null
        ? ` (${formatPros(result.quotaRemainingAfterWei)} PROS)`
        : '') +
      (shortfall !== null ? `  shortfall=${shortfall} wei` : '') +
      (result.atQuotaBoundary ? '  (exact quota edge)' : ''),
    '',
    formatQuotaExplanation(explanation),
  ];
  const remediation = remediationDetail(outcome);
  if (remediation !== null) {
    lines.push(`Remediation: ${remediation}`);
  }
  lines.push(
    '',
    'Preflight only — no transaction sent, no quota consumed, no chain state read.',
  );
  return lines.join('\n');
}

export function preflightToJson(outcome: PreflightOutcome): string {
  const { options, result, explanation, exitCode } = outcome;
  const shortfall =
    result.quotaRemainingAfterWei !== null && result.quotaRemainingAfterWei < 0n
      ? (-result.quotaRemainingAfterWei).toString()
      : null;
  return JSON.stringify(
    {
      tool: 'gaspass-preflight',
      preflightOnly: true,
      transactionSent: false,
      verdict: result.verdict,
      decisionCode: result.decisionCode,
      decisionName: result.decisionName,
      exitCode,
      input: {
        gasLimit: options.gasLimit.toString(),
        maxFeePerGasWei: options.maxFeePerGasWei.toString(),
        quotaWei: options.quotaWei.toString(),
        quotaPros: formatPros(options.quotaWei),
        maxGasLimit: options.maxGasLimit.toString(),
        wallet: options.wallet,
        target: options.target,
        selector: options.selector,
        paused: options.paused,
        snapshotAgeSeconds: options.snapshotAgeSeconds.toString(),
      },
      reserveWei: result.reserveWei.toString(),
      reservePros: formatPros(result.reserveWei),
      quotaAfterWei:
        result.quotaRemainingAfterWei === null
          ? null
          : result.quotaRemainingAfterWei.toString(),
      quotaAfterPros:
        result.quotaRemainingAfterWei === null
          ? null
          : formatPros(result.quotaRemainingAfterWei),
      shortfallWei: shortfall,
      atQuotaBoundary: result.atQuotaBoundary,
      maxAffordableGasLimit:
        result.maxAffordableGasLimit === null ? null : result.maxAffordableGasLimit.toString(),
      maxAffordableFeePerGasWei:
        result.maxAffordableFeePerGas === null ? null : result.maxAffordableFeePerGas.toString(),
      explanation: {
        outcome: explanation.outcome,
        headline: explanation.headline,
        summary: explanation.summary,
        triggeredRule: explanation.triggeredRule,
        remediation:
          explanation.remediation === null
            ? null
            : {
                action: explanation.remediation.action,
                detail: remediationDetail(outcome) ?? explanation.remediation.detail,
                maxGasLimit:
                  explanation.remediation.maxGasLimit === null
                    ? null
                    : explanation.remediation.maxGasLimit.toString(),
                maxFeePerGasWei:
                  explanation.remediation.maxFeePerGasWei === null
                    ? null
                    : explanation.remediation.maxFeePerGasWei.toString(),
                additionalQuotaWei:
                  explanation.remediation.additionalQuotaWei === null
                    ? null
                    : explanation.remediation.additionalQuotaWei.toString(),
              },
        confidence: explanation.confidence,
        warnings: explanation.warnings,
      },
      checks: result.checks.map((c) => ({
        id: c.id,
        status: c.status,
        current: c.current === null ? null : c.current.toString(),
        limit: c.limit === null ? null : c.limit.toString(),
        remaining: c.remaining === null ? null : c.remaining.toString(),
        unit: c.unit,
        message: c.message,
        remediation: c.remediation,
      })),
      provenance: {
        source: result.provenance.source,
        ageSeconds: result.provenance.ageSeconds.toString(),
        stale: result.provenance.stale,
      },
    },
    null,
    2,
  );
}

export interface PreflightIo {
  out: (text: string) => void;
  err: (text: string) => void;
}

/** CLI entry: returns the exit code instead of calling process.exit. */
export function main(
  argv: readonly string[],
  io: PreflightIo = {
    out: (t) => console.log(t),
    err: (t) => console.error(t),
  },
): number {
  let options: PreflightOptions;
  try {
    options = parsePreflightArgs(argv);
  } catch (error) {
    io.err(`preflight: ${error instanceof Error ? error.message : String(error)}`);
    return PREFLIGHT_EXIT.usage;
  }
  if (options.help) {
    io.out(PREFLIGHT_HELP);
    return PREFLIGHT_EXIT.accept;
  }
  try {
    const outcome = runPreflight(options);
    io.out(options.json ? preflightToJson(outcome) : formatPreflightHuman(outcome));
    return outcome.exitCode;
  } catch (error) {
    // simulatePolicy throws typed ValidationError on malformed input
    // (e.g. a bad address) — that is a usage error, never an accept.
    io.err(`preflight: ${error instanceof Error ? error.message : String(error)}`);
    return PREFLIGHT_EXIT.usage;
  }
}

// Resolve symlinks: npm installs bins as node_modules/.bin symlinks, so
// argv[1] is the link path while import.meta.url is the real path.
const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  process.exitCode = main(process.argv.slice(2));
}
