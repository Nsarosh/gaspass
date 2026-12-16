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
 * the caller passes on the command line (source `manual`). The
 * target/selector allowlist is a real check, never an assumed pass:
 * `--allow-target` / `--allow-selector` (repeatable) supply the
 * allowlist; when omitted, the recorded evidence allowlist
 * (ReferenceApp + `run(uint256)`) is used and labelled as such, so
 * changing `--target`/`--selector` without allowlisting the new value
 * rejects. Wallet authorization likewise defaults to the recorded
 * evidence wallet only — any other wallet is `unknown` (limited)
 * unless `--authorized`/`--unauthorized` is given. `--tx-data` parses
 * real calldata and derives the selector from its first 4 bytes.
 * `--proof-bundle` emits a hash-sealed JSON bundle (exact reserve
 * model, no buffer; a SHA-256 hash, explicitly not a signature). The
 * sponsor is modelled not paused unless `--paused` is given. It predicts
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
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createPublicClient, http, type Address, type Hex, type PublicClient } from 'viem';
import {
  diagnoseNativeSponsorship,
  explainSimulation,
  fetchNativeDoctorReads,
  formatNativeDoctorReport,
  formatQuotaExplanation,
  PHAROS_ATLANTIC_CHAIN_ID,
  PHAROS_ATLANTIC_RPC_URL,
  simulatePolicy,
  type NativeDoctorCheckStatus,
  type NativeDoctorReport,
  type QuotaExplanation,
  type SimulationResult,
} from '../src/index.js';

export const PREFLIGHT_EXIT = Object.freeze({ accept: 0, usage: 1, reject: 2, limited: 3 } as const);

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
  /** Caller-supplied allowlist; undefined = recorded evidence default. */
  allowedTargets: string[] | undefined;
  allowedSelectors: string[] | undefined;
  /** undefined = evidence wallet authorized, any other wallet unknown. */
  authorized: boolean | undefined;
  /** Normalized 0x calldata when --tx-data was given. */
  txData: string | undefined;
  selectorSource: 'tx-data' | 'flag' | 'recorded-evidence-default';
  proofBundle: boolean;
}

export class PreflightUsageError extends Error {}

/**
 * Describe a rejected CLI value WITHOUT echoing it (bug-hunt round
 * 2): usage errors land in scrollback/CI logs, and a value pasted
 * into the wrong flag can be a credential. Length is enough to fix
 * the invocation. Likewise an unknown argument is echoed only when
 * it is flag-shaped; a positional secret is described, not printed.
 */
function describeCliValue(raw: string): string {
  return `(value of length ${raw.length} not echoed)`;
}
function describeUnknownArg(arg: string): string {
  return /^--[a-z][a-z0-9-]{0,63}$/.test(arg) ? arg : describeCliValue(arg);
}

/**
 * Closest known flag for a typo'd one (`--gas-lmit` -> `--gas-limit`),
 * or undefined when nothing is close. Only flag-shaped input is ever
 * compared or echoed, so a pasted credential still never prints.
 * Edit distance is capped at 2: beyond that a suggestion is a guess.
 */
function suggestFlag(arg: string, known: Iterable<string>): string | undefined {
  if (!/^--[a-z][a-z0-9-]{0,63}$/.test(arg)) return undefined;
  let best: string | undefined;
  let bestDist = 3;
  for (const flag of known) {
    if (Math.abs(flag.length - arg.length) > 2) continue;
    let prev = Array.from({ length: flag.length + 1 }, (_, i) => i);
    for (let i = 1; i <= arg.length; i += 1) {
      const cur = [i];
      for (let j = 1; j <= flag.length; j += 1) {
        cur.push(Math.min(
          (prev[j] as number) + 1,
          (cur[j - 1] as number) + 1,
          (prev[j - 1] as number) + (arg[i - 1] === flag[j - 1] ? 0 : 1),
        ));
      }
      prev = cur;
    }
    const dist = prev[flag.length] as number;
    if (dist < bestDist) { bestDist = dist; best = flag; }
  }
  return bestDist <= 2 ? best : undefined;
}

function unknownArgError(arg: string, known: Iterable<string>, hint: string): PreflightUsageError {
  const suggestion = suggestFlag(arg, known);
  const didYouMean = suggestion ? ` — did you mean ${suggestion}?` : '';
  return new PreflightUsageError(
    `Unknown argument: ${describeUnknownArg(arg)}${didYouMean} (try ${hint})`,
  );
}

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
  --wallet <0x-address>          Wallet for the snapshot.
  --target <0x-address>          Call target (default: recorded
                                 ReferenceApp). Checked against the
                                 allowlist — never assumed allowlisted.
  --selector <0x-4-bytes>        Call selector (default: recorded
                                 run(uint256) 0xa444f5e9). Checked
                                 against the allowlist.
  --tx-data <0x-calldata>        Real calldata; the selector is its
                                 first 4 bytes. Must agree with
                                 --selector when both are given.
  --allow-target <0x-address>    Allowlisted target (repeatable).
                                 Replaces the recorded-evidence
                                 default allowlist when given.
  --allow-selector <0x-4-bytes>  Allowlisted selector (repeatable).
                                 Replaces the recorded-evidence
                                 default allowlist when given.
  --authorized / --unauthorized  Wallet authorization. Default: the
                                 recorded evidence wallet is
                                 authorized; any other wallet is
                                 unknown (limited) until stated.
  --paused                       Model a paused sponsor.
  --snapshot-age-seconds <n>     Age of the supplied snapshot; > 60
                                 downgrades an accept to limited.
  --json                         Machine-readable output (bigints as
                                 strings), including the proof bundle.
  --proof-bundle                 Print only the hash-sealed proof
                                 bundle JSON (exact reserve model, no
                                 buffer; SHA-256 hash, not a signature).
  --help                         This text (also: help, help doctor,
                                 help audit).
  --version                      Print the gaspass-sdk version and exit.

Value flags also accept --flag=value. Thousands separators must be
correctly grouped (150,000); a comma is never a decimal point.

Verdict: accept / reject / limited, with the Decision code
(0 Approved, 8 GasLimitTooHigh, 9 InsufficientBudget) when a recorded
checkPayment boundary decides. Exit codes: 0 accept, 2 reject,
3 limited, 1 usage error. No network, no wallet, no signing, no
transaction sent, no quota consumed.

Subcommands (live read-only, same bin):
  gaspass-sdk doctor --sender <0x-address> --gas-limit <gas> \\
      (--fee-gwei <gwei> | --max-fee-per-gas-wei <wei>) [options]
      Diagnose one intended native sponsored call (doctor --help).
  gaspass-sdk audit --sponsor <0x-address> [--json]
      Sponsor-level audit from the sponsor address alone: locked
      balance, registry cap, frozen/paused, vault exit, water-level
      warning and verdict (audit --help).`;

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
// Numeric bounds (A-Z round 2): only --water-level-* was checked
// against uint256 at parse time; every other wei/gas/nonce flag
// was accepted above its on-chain bound and only failed later
// inside simulate/doctor (or, for a >uint64 native gas limit /
// nonce, inside the checkPayment encoder). Parse now refuses
// exactly what the downstream layer refuses, with the flag named.
const MAX_UINT256_CLI = (1n << 256n) - 1n;
const MAX_UINT64_CLI = (1n << 64n) - 1n;

function assertCliBound(value: bigint, flag: string, max: bigint, label: string): bigint {
  if (value > max) {
    throw new PreflightUsageError(`${flag} exceeds ${label}.`);
  }
  return value;
}

function stripGroupedSeparators(raw: string, flag: string): string {
  if (raw.length > MAX_NUMERIC_LENGTH) {
    throw new PreflightUsageError(
      `${flag} value is implausibly long (${raw.length} characters, max ${MAX_NUMERIC_LENGTH}).`,
    );
  }
  if (!GROUPED_INTEGER.test(raw)) {
    throw new PreflightUsageError(
      `${flag} has misplaced thousands separators ${describeCliValue(raw)} ` +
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
      `${flag} expects a non-negative decimal number ${describeCliValue(raw)}`,
    );
  }
  const whole = stripGroupedSeparators(match[1] as string, flag);
  const frac = match[2] ?? '';
  if (frac.length > scaleDecimals) {
    throw new PreflightUsageError(
      `${flag} supports at most ${scaleDecimals} decimal places (exact integer arithmetic, no rounding) ${describeCliValue(raw)}`,
    );
  }
  const scale = 10n ** BigInt(scaleDecimals);
  return BigInt(whole) * scale + BigInt(frac.padEnd(scaleDecimals, '0') || '0');
}

function parseInteger(raw: string, flag: string): bigint {
  if (raw.length > MAX_NUMERIC_LENGTH) {
    throw new PreflightUsageError(
      `${flag} value is implausibly long (${raw.length} characters, max ${MAX_NUMERIC_LENGTH}).`,
    );
  }
  if (!/^[0-9,_]+$/.test(raw)) {
    throw new PreflightUsageError(`${flag} expects a non-negative integer ${describeCliValue(raw)}`);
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
  '--tx-data',
]);

/** Repeatable allowlist flags: each occurrence adds one entry. */
const REPEATABLE_FLAGS = new Set(['--allow-target', '--allow-selector']);
const BOOLEAN_FLAGS = new Set([
  '--json',
  '--paused',
  '--help',
  '--authorized',
  '--unauthorized',
  '--proof-bundle',
]);

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SELECTOR_RE = /^0x[0-9a-fA-F]{8}$/;
// Calldata beyond 32 KiB is not a preflight input, it is a paste error;
// bound it before hashing/echoing anything derived from it.
const MAX_TX_DATA_BYTES = 32_768;

function parseAddress(raw: string, flag: string): string {
  if (!ADDRESS_RE.test(raw)) {
    throw new PreflightUsageError(`${flag} expects a 0x address (40 hex chars) ${describeCliValue(raw)}`);
  }
  return raw;
}

function parseSelector(raw: string, flag: string): string {
  if (!SELECTOR_RE.test(raw)) {
    throw new PreflightUsageError(`${flag} expects a 0x 4-byte selector (8 hex chars) ${describeCliValue(raw)}`);
  }
  return raw.toLowerCase();
}

/**
 * Parse --tx-data calldata: even-length 0x hex, at least the 4-byte
 * selector. Returns normalized lowercase hex. A bare value transfer
 * (empty/short data) has no selector to allowlist-check, so it is a
 * usage error here rather than a silently invented selector.
 */
export function parseTxData(raw: string): string {
  if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(raw)) {
    throw new PreflightUsageError(
      `--tx-data expects even-length 0x hex calldata ${describeCliValue(raw)}`,
    );
  }
  const bytes = (raw.length - 2) / 2;
  if (bytes < 4) {
    throw new PreflightUsageError(
      `--tx-data is ${bytes} byte(s): at least 4 bytes are needed for a selector.`,
    );
  }
  if (bytes > MAX_TX_DATA_BYTES) {
    throw new PreflightUsageError(
      `--tx-data is ${bytes} bytes, over the ${MAX_TX_DATA_BYTES}-byte preflight bound.`,
    );
  }
  return raw.toLowerCase();
}

export function parsePreflightArgs(argv: readonly string[]): PreflightOptions {
  const values = new Map<string, string>();
  const allowTargets: string[] = [];
  const allowSelectors: string[] = [];
  let json = false;
  let paused = false;
  let help = false;
  let authorized: boolean | undefined;
  let proofBundle = false;
  const setAuthorized = (value: boolean) => {
    if (authorized !== undefined && authorized !== value) {
      throw new PreflightUsageError('--authorized and --unauthorized conflict.');
    }
    authorized = value;
  };
  // Set-backed dedupe (bug-hunt round 2): list.some() per entry was
  // quadratic in the number of --allow-* flags, and the list itself
  // was unbounded. 1024 entries is far above a real allowlist.
  const seenAllowTargets = new Set<string>();
  const seenAllowSelectors = new Set<string>();
  const addAllowlist = (flag: string, value: string) => {
    const list = flag === '--allow-target' ? allowTargets : allowSelectors;
    const seen = flag === '--allow-target' ? seenAllowTargets : seenAllowSelectors;
    const parsed =
      flag === '--allow-target' ? parseAddress(value, flag) : parseSelector(value, flag);
    const key = parsed.toLowerCase();
    if (!seen.has(key)) {
      if (list.length >= 1024) {
        throw new PreflightUsageError(`${flag} given more than 1024 distinct values.`);
      }
      seen.add(key);
      list.push(parsed);
    }
  };
  // --help wins over other arguments (including malformed ones):
  // asking for help must never be a usage error.
  if (argv.includes('--help') || argv.includes('-h')) help = true;
  for (let i = 0; i < argv.length && !help; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--json') json = true;
    else if (arg === '--paused') paused = true;
    else if (arg === '--authorized') setAuthorized(true);
    else if (arg === '--unauthorized') setAuthorized(false);
    else if (arg === '--proof-bundle') proofBundle = true;
    else if (REPEATABLE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new PreflightUsageError(`${arg} needs a value.`);
      }
      addAllowlist(arg, value);
      i += 1;
    } else if (VALUE_FLAGS.has(arg)) {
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
      if (BOOLEAN_FLAGS.has(name)) {
        throw new PreflightUsageError(`${name} takes no value.`);
      }
      if (!VALUE_FLAGS.has(name) && !REPEATABLE_FLAGS.has(name)) {
        throw unknownArgError(name, [...VALUE_FLAGS, ...REPEATABLE_FLAGS, ...BOOLEAN_FLAGS, '--version'], '--help');
      }
      if (value === '') throw new PreflightUsageError(`${name} needs a value.`);
      if (REPEATABLE_FLAGS.has(name)) {
        addAllowlist(name, value);
      } else {
        if (values.has(name)) throw new PreflightUsageError(`${name} given more than once.`);
        values.set(name, value);
      }
    } else {
      throw unknownArgError(arg, [...VALUE_FLAGS, ...REPEATABLE_FLAGS, ...BOOLEAN_FLAGS, '--version'], '--help');
    }
  }
  if (help) {
    return {
      gasLimit: 0n, maxFeePerGasWei: 0n, quotaWei: 0n,
      maxGasLimit: DEFAULT_MAX_GAS_LIMIT, wallet: DEFAULT_WALLET,
      target: DEFAULT_TARGET, selector: DEFAULT_SELECTOR,
      paused, snapshotAgeSeconds: 0n, json, help,
      allowedTargets: undefined, allowedSelectors: undefined,
      authorized, txData: undefined,
      selectorSource: 'recorded-evidence-default', proofBundle,
    };
  }

  const gasRaw = values.get('--gas-limit');
  if (gasRaw === undefined) throw new PreflightUsageError('--gas-limit is required (try --help).');
  const gasLimit = assertCliBound(
    parseInteger(gasRaw, '--gas-limit'), '--gas-limit', MAX_UINT256_CLI, 'uint256',
  );
  if (gasLimit === 0n) throw new PreflightUsageError('--gas-limit must be > 0.');

  const feeGwei = values.get('--fee-gwei');
  const feeWei = values.get('--max-fee-per-gas-wei');
  if ((feeGwei === undefined) === (feeWei === undefined)) {
    throw new PreflightUsageError('Give exactly one of --fee-gwei / --max-fee-per-gas-wei.');
  }
  const maxFeePerGasWei = assertCliBound(
    feeGwei !== undefined
      ? parseDecimalScaled(feeGwei, 9, '--fee-gwei')
      : parseInteger(feeWei as string, '--max-fee-per-gas-wei'),
    feeGwei !== undefined ? '--fee-gwei' : '--max-fee-per-gas-wei',
    MAX_UINT256_CLI,
    'uint256',
  );
  // Reserve product bound, mirroring simulatePolicy: individually
  // uint256-valid gas/fee can still multiply past uint256, which
  // no on-chain quota could cover.
  if (gasLimit * maxFeePerGasWei > MAX_UINT256_CLI) {
    throw new PreflightUsageError(
      'reserve (--gas-limit x max fee per gas) exceeds uint256 — no on-chain quota could cover it.',
    );
  }

  const quotaPros = values.get('--quota-pros');
  const quotaWeiRaw = values.get('--quota-wei');
  if ((quotaPros === undefined) === (quotaWeiRaw === undefined)) {
    throw new PreflightUsageError('Give exactly one of --quota-pros / --quota-wei.');
  }
  const quotaWei = assertCliBound(
    quotaPros !== undefined
      ? parseDecimalScaled(quotaPros, 18, '--quota-pros')
      : parseInteger(quotaWeiRaw as string, '--quota-wei'),
    quotaPros !== undefined ? '--quota-pros' : '--quota-wei',
    MAX_UINT256_CLI,
    'uint256',
  );

  const maxGasRaw = values.get('--max-gas-limit');
  const maxGasLimit = assertCliBound(
    maxGasRaw === undefined ? DEFAULT_MAX_GAS_LIMIT : parseInteger(maxGasRaw, '--max-gas-limit'),
    '--max-gas-limit',
    MAX_UINT256_CLI,
    'uint256',
  );
  if (maxGasLimit === 0n) throw new PreflightUsageError('--max-gas-limit must be > 0.');

  const ageRaw = values.get('--snapshot-age-seconds');
  const snapshotAgeSeconds = assertCliBound(
    ageRaw === undefined ? 0n : parseInteger(ageRaw, '--snapshot-age-seconds'),
    '--snapshot-age-seconds',
    MAX_UINT256_CLI,
    'uint256',
  );

  const walletRaw = values.get('--wallet');
  const targetRaw = values.get('--target');
  const selectorRaw = values.get('--selector');
  const txDataRaw = values.get('--tx-data');
  const txData = txDataRaw === undefined ? undefined : parseTxData(txDataRaw);
  const txSelector = txData === undefined ? undefined : txData.slice(0, 10);
  const flagSelector =
    selectorRaw === undefined ? undefined : parseSelector(selectorRaw, '--selector');
  if (txSelector !== undefined && flagSelector !== undefined && txSelector !== flagSelector) {
    throw new PreflightUsageError(
      `--selector ${flagSelector} disagrees with --tx-data selector ${txSelector}; ` +
        'give only one, or make them agree.',
    );
  }

  return {
    gasLimit,
    maxFeePerGasWei,
    quotaWei,
    maxGasLimit,
    wallet: walletRaw === undefined ? DEFAULT_WALLET : parseAddress(walletRaw, '--wallet'),
    target: targetRaw === undefined ? DEFAULT_TARGET : parseAddress(targetRaw, '--target'),
    selector: txSelector ?? flagSelector ?? DEFAULT_SELECTOR,
    paused,
    snapshotAgeSeconds,
    json,
    help,
    allowedTargets: allowTargets.length === 0 ? undefined : allowTargets,
    allowedSelectors: allowSelectors.length === 0 ? undefined : allowSelectors,
    authorized,
    txData,
    selectorSource:
      txSelector !== undefined
        ? 'tx-data'
        : flagSelector !== undefined
          ? 'flag'
          : 'recorded-evidence-default',
    proofBundle,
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
  // Age bound (A-Z round 2): an age beyond nowSeconds would date
  // the snapshot before the epoch; name the flag instead of
  // surfacing simulatePolicy's negative-capturedAt error.
  if (options.snapshotAgeSeconds > nowSeconds) {
    throw new PreflightUsageError(
      '--snapshot-age-seconds exceeds the current unix time; the snapshot would predate the epoch.',
    );
  }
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
      // Real allowlist check: caller-supplied lists replace the
      // recorded evidence allowlist; the call's own target/selector
      // are never auto-added (that was the assumed-allowlisted
      // fake-pass this guard previously shipped).
      allowedTargets: (options.allowedTargets ?? [DEFAULT_TARGET]) as SimulationResult['target'][],
      allowedSelectors: (options.allowedSelectors ?? [DEFAULT_SELECTOR]) as SimulationResult['selector'][],
      // Authorization defaults only for the recorded evidence wallet;
      // any other wallet stays unknown (limited) until stated.
      authorized:
        options.authorized ??
        (options.wallet.toLowerCase() === DEFAULT_WALLET.toLowerCase() ? true : undefined),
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
  // Magnitude bound (bug-hunt round 2): toString() on a bigint with
  // millions of digits amplifies into output/logs.
  if (wei > 10n ** 200n || wei < -(10n ** 200n)) {
    throw new PreflightUsageError('formatPros value is implausibly large.');
  }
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

/** Allowlist provenance label shared by human/JSON/bundle output. */
export function allowlistSource(options: PreflightOptions): string {
  const targets = options.allowedTargets !== undefined;
  const selectors = options.allowedSelectors !== undefined;
  if (targets && selectors) return 'caller-supplied';
  if (!targets && !selectors) return 'recorded-evidence-default';
  return 'mixed (one list caller-supplied, one recorded-evidence-default)';
}

export function effectiveAllowlist(options: PreflightOptions): {
  allowedTargets: string[];
  allowedSelectors: string[];
} {
  return {
    allowedTargets: options.allowedTargets ?? [DEFAULT_TARGET],
    allowedSelectors: options.allowedSelectors ?? [DEFAULT_SELECTOR],
  };
}

/** Canonical JSON: recursively sorted keys, no whitespace. */
export function canonicalJson(value: unknown): string {
  // Depth/node bounds (bug-hunt round 2): unbounded recursion on a
  // deeply nested value overflowed the stack. Proof bundles are
  // small; these bounds are generous.
  let nodes = 0;
  const walk = (v: unknown, depth: number): string => {
    nodes += 1;
    if (nodes > 8192 || depth > 64) {
      throw new PreflightUsageError('canonicalJson value is too large or too deeply nested.');
    }
    if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
    if (Array.isArray(v)) return `[${v.map((item) => walk(item, depth + 1)).join(',')}]`;
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, entry]) => `${JSON.stringify(k)}:${walk(entry, depth + 1)}`).join(',')}}`;
  };
  return walk(value, 0);
}

export interface ProofBundle {
  [key: string]: unknown;
  bundleHash: string;
}

/**
 * Hash-sealed proof bundle: the exact inputs, the exact reserve model
 * (maxReserveWei = gasLimit x maxFeePerGasWei — no buffer is applied
 * anywhere, so there is deliberately no buffered-gas figure), the
 * boundary margins, and the verdict/Decision. `bundleHash` is SHA-256
 * over the canonical JSON of every other field. It is a hash, NOT a
 * signature: it proves the bundle was not altered after generation,
 * and proves neither authorship nor on-chain state. Anyone can
 * recompute it; nobody should trust a bundle whose inputs they did
 * not supply or verify.
 */
export function buildProofBundle(outcome: PreflightOutcome): ProofBundle {
  const { options, result, exitCode } = outcome;
  const { allowedTargets, allowedSelectors } = effectiveAllowlist(options);
  const maxReserveWei = options.gasLimit * options.maxFeePerGasWei;
  const txDataHash =
    options.txData === undefined
      ? null
      : createHash('sha256')
          .update(Buffer.from(options.txData.slice(2), 'hex'))
          .digest('hex');
  const body: Record<string, unknown> = {
    bundleVersion: 1,
    tool: 'gaspass-preflight',
    kind: 'preflight-proof-bundle',
    signed: false,
    signature: null,
    hashAlgorithm: 'sha256',
    hashNote:
      'Unsigned hash: proves bundle contents were not altered after ' +
      'generation; proves neither authorship nor on-chain state.',
    preflightOnly: true,
    transactionSent: false,
    verdict: result.verdict,
    decisionCode: result.decisionCode,
    decisionName: result.decisionName,
    exitCode,
    gasModel: 'exact: maxReserveWei = gasLimit * maxFeePerGasWei; no buffer applied',
    bufferApplied: false,
    input: {
      gasLimit: options.gasLimit.toString(),
      maxFeePerGasWei: options.maxFeePerGasWei.toString(),
      quotaWei: options.quotaWei.toString(),
      maxGasLimit: options.maxGasLimit.toString(),
      wallet: options.wallet,
      target: options.target,
      selector: options.selector,
      selectorSource: options.selectorSource,
      txDataBytes: options.txData === undefined ? null : (options.txData.length - 2) / 2,
      txDataHash,
      allowedTargets,
      allowedSelectors,
      allowlistSource: allowlistSource(options),
      authorized:
        options.authorized ??
        (options.wallet.toLowerCase() === DEFAULT_WALLET.toLowerCase() ? true : null),
      paused: options.paused,
      snapshotAgeSeconds: options.snapshotAgeSeconds.toString(),
    },
    maxReserveWei: maxReserveWei.toString(),
    boundaryMarginWei: (options.quotaWei - maxReserveWei).toString(),
    gasLimitMargin: (options.maxGasLimit - options.gasLimit).toString(),
    quotaAfterWei:
      result.quotaRemainingAfterWei === null
        ? null
        : result.quotaRemainingAfterWei.toString(),
    atQuotaBoundary: result.atQuotaBoundary,
    checks: result.checks.map((c) => ({ id: c.id, status: c.status })),
  };
  const bundleHash = createHash('sha256').update(canonicalJson(body)).digest('hex');
  return { ...body, bundleHash };
}

/** Recompute a bundle's hash; true only if contents are unaltered. */
export function verifyProofBundle(bundle: ProofBundle): boolean {
  if (bundle === null || typeof bundle !== 'object' || Array.isArray(bundle)) return false;
  const { bundleHash, ...body } = bundle;
  if (typeof bundleHash !== 'string' || !/^[0-9a-f]{64}$/.test(bundleHash)) return false;
  try {
    return createHash('sha256').update(canonicalJson(body)).digest('hex') === bundleHash;
  } catch {
    return false;
  }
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
    `Allowlist (${allowlistSource(options)}): targets=[${effectiveAllowlist(options).allowedTargets.join(', ')}]` +
      ` selectors=[${effectiveAllowlist(options).allowedSelectors.join(', ')}]` +
      ` call target=${options.target} selector=${options.selector} (${options.selectorSource})`,
    ...(options.txData === undefined
      ? []
      : [`TxData: ${(options.txData.length - 2) / 2} bytes, selector ${options.selector} from calldata`]),
    `Proof bundle: sha256:${buildProofBundle(outcome).bundleHash} (unsigned hash, not a signature; --proof-bundle for the JSON)`,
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
        selectorSource: options.selectorSource,
        txDataBytes: options.txData === undefined ? null : (options.txData.length - 2) / 2,
        allowedTargets: effectiveAllowlist(options).allowedTargets,
        allowedSelectors: effectiveAllowlist(options).allowedSelectors,
        allowlistSource: allowlistSource(options),
        authorized:
          options.authorized ??
          (options.wallet.toLowerCase() === DEFAULT_WALLET.toLowerCase() ? true : null),
      },
      proofBundle: buildProofBundle(outcome),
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
    io.out(
      options.proofBundle
        ? JSON.stringify(buildProofBundle(outcome), null, 2)
        : options.json
          ? preflightToJson(outcome)
          : formatPreflightHuman(outcome),
    );
    return outcome.exitCode;
  } catch (error) {
    // simulatePolicy throws typed ValidationError on malformed input
    // (e.g. a bad address) — that is a usage error, never an accept.
    io.err(`preflight: ${error instanceof Error ? error.message : String(error)}`);
    return PREFLIGHT_EXIT.usage;
  }
}

export const DOCTOR_EXIT = Object.freeze({ ready: 0, usage: 1, blocked: 2, unknown: 3 } as const);

const DEFAULT_SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3'; // recorded Atlantic native sponsor

export const DOCTOR_HELP = `GasPass native doctor — READ-ONLY diagnosis, no transaction sent.

Usage:
  npx gaspass-sdk doctor --sender <0x-address> --gas-limit <gas> \\
      (--fee-gwei <gwei> | --max-fee-per-gas-wei <wei>) [options]

Required:
  --sender <0x-address>          Sender whose sponsor budget is checked.
  --gas-limit <gas>              Declared gas limit (integer > 0).
  --fee-gwei <gwei>              Max fee per gas in gwei.
  --max-fee-per-gas-wei <wei>    Max fee per gas in wei (alternative).

Options:
  --sponsor <0x-address>         Native sponsor (default: recorded
                                 Atlantic sponsor ${DEFAULT_SPONSOR}).
  --target <0x-address>          Call target (default: recorded
                                 ReferenceApp).
  --rpc-url <url>                RPC endpoint (default: Atlantic
                                 public RPC). Reads only.
  --nonce <n>                    Sender nonce for the checkPayment
                                 preview (default: read from chain).
  --value-wei <wei>              Native value the call carries
                                 (sender-funded; default 0).
  --tx-data <0x-calldata>        Calldata for the preview call.
  --priority-fee-gwei <gwei>     Effective priority fee (default 0).
  --water-level-wei <wei>        Caller-known SponsorRegistry water
  --water-level-pros <PROS>      level for the sponsor's registry
                                 cap (at most one of the two). The
                                 registry exposes no water-level
                                 view, so without this the water
                                 level is UNKNOWN — a warning,
                                 never a silent pass (audit parity).
  --timeout-ms <ms>              Total budget for the live reads
                                 (default 30000).
  --json                         Machine-readable report (bigints as
                                 strings), for CI gating.
  --help                         This text.

Checks: chain, sponsor code, locked balance, registry cap, vault
exit state, frozen, sender budget, target allowlist, checkPayment
preview. A failed/missing read is unknown, never a pass. Exit codes:
0 ready, 2 blocked (named check + fix), 3 unknown, 1 usage error.
Read-only: eth_chainId/eth_getCode/eth_call only — no signing, no
transaction, no quota consumed. A ready verdict is a point-in-time
diagnosis, not a reservation; final approval is the protocol
willPay at inclusion.`;

export interface DoctorOptions {
  sponsor: string;
  sender: string;
  target: string;
  gasLimit: bigint;
  maxFeePerGasWei: bigint;
  rpcUrl: string;
  nonce: bigint | undefined;
  valueWei: bigint;
  txData: string | undefined;
  priorityFeePerGasWei: bigint;
  waterLevelWei: bigint | undefined;
  timeoutMs: number;
  json: boolean;
  help: boolean;
}

const DOCTOR_VALUE_FLAGS = new Set([
  '--sponsor', '--sender', '--target', '--gas-limit', '--fee-gwei',
  '--max-fee-per-gas-wei', '--rpc-url', '--nonce', '--value-wei',
  '--tx-data', '--priority-fee-gwei', '--water-level-wei',
  '--water-level-pros', '--timeout-ms',
]);

/**
 * Validate an RPC URL without ever echoing it (A-Z S1): a malformed
 * or wrong-scheme URL can still carry userinfo/path/query
 * credentials, and usage errors end up in scrollback and CI logs.
 * Shared by the doctor and audit subcommands; only the host is ever
 * recorded in provenance/output.
 */
export function parseRpcUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new PreflightUsageError('--rpc-url expects an http(s) URL.');
  }
  if (parsed.host === '' || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    throw new PreflightUsageError('--rpc-url expects an http(s) URL.');
  }
  return raw;
}

export function parseDoctorArgs(argv: readonly string[]): DoctorOptions {
  const values = new Map<string, string>();
  let json = false;
  let help = false;
  if (argv.includes('--help') || argv.includes('-h')) help = true;
  for (let i = 0; i < argv.length && !help; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--json') {
      json = true;
    } else if (DOCTOR_VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new PreflightUsageError(`${arg} needs a value.`);
      }
      if (values.has(arg)) throw new PreflightUsageError(`${arg} given more than once.`);
      values.set(arg, value);
      i += 1;
    } else if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      const name = arg.slice(0, eq);
      const value = arg.slice(eq + 1);
      if (name === '--json' || name === '--help') {
        throw new PreflightUsageError(`${name} takes no value.`);
      }
      if (!DOCTOR_VALUE_FLAGS.has(name)) {
        throw unknownArgError(name, [...DOCTOR_VALUE_FLAGS, '--json', '--help'], 'doctor --help');
      }
      if (value === '') throw new PreflightUsageError(`${name} needs a value.`);
      if (values.has(name)) throw new PreflightUsageError(`${name} given more than once.`);
      values.set(name, value);
    } else {
      throw unknownArgError(arg, [...DOCTOR_VALUE_FLAGS, '--json', '--help'], 'doctor --help');
    }
  }
  const base: DoctorOptions = {
    sponsor: DEFAULT_SPONSOR,
    sender: DEFAULT_WALLET,
    target: DEFAULT_TARGET,
    gasLimit: 0n,
    maxFeePerGasWei: 0n,
    rpcUrl: PHAROS_ATLANTIC_RPC_URL,
    nonce: undefined,
    valueWei: 0n,
    txData: undefined,
    priorityFeePerGasWei: 0n,
    waterLevelWei: undefined,
    timeoutMs: 30_000,
    json,
    help,
  };
  if (help) return base;

  const senderRaw = values.get('--sender');
  if (senderRaw === undefined) {
    throw new PreflightUsageError('--sender is required (try doctor --help).');
  }
  const gasRaw = values.get('--gas-limit');
  if (gasRaw === undefined) throw new PreflightUsageError('--gas-limit is required (try doctor --help).');
  // Native checkPayment ctx declares gasLimit/nonce as uint64;
  // wei fields are uint256 (same bounds fetchNativeDoctorReads
  // enforces, now named at parse time).
  const gasLimit = assertCliBound(
    parseInteger(gasRaw, '--gas-limit'), '--gas-limit', MAX_UINT64_CLI, 'uint64',
  );
  if (gasLimit === 0n) throw new PreflightUsageError('--gas-limit must be > 0.');
  const feeGwei = values.get('--fee-gwei');
  const feeWei = values.get('--max-fee-per-gas-wei');
  if ((feeGwei === undefined) === (feeWei === undefined)) {
    throw new PreflightUsageError('Give exactly one of --fee-gwei / --max-fee-per-gas-wei.');
  }
  const maxFeePerGasWei = assertCliBound(
    feeGwei !== undefined
      ? parseDecimalScaled(feeGwei, 9, '--fee-gwei')
      : parseInteger(feeWei as string, '--max-fee-per-gas-wei'),
    feeGwei !== undefined ? '--fee-gwei' : '--max-fee-per-gas-wei',
    MAX_UINT256_CLI,
    'uint256',
  );
  if (maxFeePerGasWei === 0n) throw new PreflightUsageError('max fee per gas must be > 0.');
  const rpcUrl = parseRpcUrl(values.get('--rpc-url') ?? PHAROS_ATLANTIC_RPC_URL);
  const nonceRaw = values.get('--nonce');
  const valueRaw = values.get('--value-wei');
  const priorityRaw = values.get('--priority-fee-gwei');
  const txDataRaw = values.get('--tx-data');
  // Water level + timeout (bug-hunt 2026-12-16): the audit
  // subcommand exposed both, doctor did not — so a doctor user could
  // never verify the lock stays above the registry water level, and
  // could not bound the live reads. Same parsing/bounds as audit;
  // fetchNativeDoctorReads already accepts both.
  const waterWeiRaw = values.get('--water-level-wei');
  const waterProsRaw = values.get('--water-level-pros');
  if (waterWeiRaw !== undefined && waterProsRaw !== undefined) {
    throw new PreflightUsageError(
      'Give at most one of --water-level-wei / --water-level-pros.',
    );
  }
  const waterLevelWei =
    waterWeiRaw !== undefined
      ? parseInteger(waterWeiRaw, '--water-level-wei')
      : waterProsRaw !== undefined
        ? parseDecimalScaled(waterProsRaw, 18, '--water-level-pros')
        : undefined;
  if (waterLevelWei !== undefined && waterLevelWei > MAX_UINT256_CLI) {
    throw new PreflightUsageError('water level exceeds uint256.');
  }
  const timeoutRaw = values.get('--timeout-ms');
  let timeoutMs = 30_000;
  if (timeoutRaw !== undefined) {
    const parsed = parseInteger(timeoutRaw, '--timeout-ms');
    if (parsed === 0n || parsed > 2_147_483_647n) {
      throw new PreflightUsageError('--timeout-ms must be between 1 and 2147483647.');
    }
    timeoutMs = Number(parsed);
  }
  return {
    sponsor: values.has('--sponsor')
      ? parseAddress(values.get('--sponsor') as string, '--sponsor')
      : DEFAULT_SPONSOR,
    sender: parseAddress(senderRaw, '--sender'),
    target: values.has('--target')
      ? parseAddress(values.get('--target') as string, '--target')
      : DEFAULT_TARGET,
    gasLimit,
    maxFeePerGasWei,
    rpcUrl,
    nonce: nonceRaw === undefined
      ? undefined
      : assertCliBound(parseInteger(nonceRaw, '--nonce'), '--nonce', MAX_UINT64_CLI, 'uint64'),
    valueWei: assertCliBound(
      valueRaw === undefined ? 0n : parseInteger(valueRaw, '--value-wei'),
      '--value-wei',
      MAX_UINT256_CLI,
      'uint256',
    ),
    txData: txDataRaw === undefined ? undefined : parseTxData(txDataRaw),
    priorityFeePerGasWei: assertCliBound(
      priorityRaw === undefined
        ? 0n
        : parseDecimalScaled(priorityRaw, 9, '--priority-fee-gwei'),
      '--priority-fee-gwei',
      MAX_UINT256_CLI,
      'uint256',
    ),
    waterLevelWei,
    timeoutMs,
    json,
    help,
  };
}

export interface DoctorOutcome {
  options: DoctorOptions;
  report: NativeDoctorReport;
  exitCode: number;
}

/** Run the doctor against a read client. Sends nothing. */
export async function runDoctor(
  options: DoctorOptions,
  client?: PublicClient,
): Promise<DoctorOutcome> {
  const readClient = client ?? createPublicClient({ transport: http(options.rpcUrl) });
  const reads = await fetchNativeDoctorReads({
    client: readClient,
    sponsor: options.sponsor as Address,
    sender: options.sender as Address,
    target: options.target as Address,
    gasLimit: options.gasLimit,
    maxFeePerGasWei: options.maxFeePerGasWei,
    ...(options.nonce === undefined ? {} : { nonce: options.nonce }),
    valueWei: options.valueWei,
    ...(options.txData === undefined ? {} : { data: options.txData as Hex }),
    effectivePriorityFeePerGasWei: options.priorityFeePerGasWei,
    ...(options.waterLevelWei === undefined ? {} : { waterLevelWei: options.waterLevelWei }),
    timeoutMs: options.timeoutMs,
    rpcHost: new URL(options.rpcUrl).host,
  });
  const report = diagnoseNativeSponsorship(reads);
  const exitCode = report.overall === 'ready'
    ? DOCTOR_EXIT.ready
    : report.overall === 'blocked'
      ? DOCTOR_EXIT.blocked
      : DOCTOR_EXIT.unknown;
  return { options, report, exitCode };
}

export function doctorToJson(outcome: DoctorOutcome): string {
  const { options, report, exitCode } = outcome;
  return JSON.stringify(
    {
      tool: 'gaspass-doctor',
      readOnly: true,
      transactionSent: false,
      verdict: report.overall,
      exitCode,
      input: {
        sponsor: options.sponsor,
        sender: options.sender,
        target: options.target,
        gasLimit: options.gasLimit.toString(),
        maxFeePerGasWei: options.maxFeePerGasWei.toString(),
        waterLevelWei: options.waterLevelWei?.toString() ?? null,
        timeoutMs: options.timeoutMs,
        rpcHost: new URL(options.rpcUrl).host,
      },
      reserveWei: report.reserveWei.toString(),
      checks: report.checks,
      provenance: {
        source: report.provenance.source,
        blockNumber: report.provenance.blockNumber?.toString() ?? null,
        rpcHost: report.provenance.rpcHost ?? null,
      },
    },
    null,
    2,
  );
}

/** Doctor CLI entry: returns the exit code instead of process.exit. */
export async function mainDoctor(
  argv: readonly string[],
  io: PreflightIo = {
    out: (t) => console.log(t),
    err: (t) => console.error(t),
  },
  client?: PublicClient,
): Promise<number> {
  let options: DoctorOptions;
  try {
    options = parseDoctorArgs(argv);
  } catch (error) {
    io.err(`doctor: ${error instanceof Error ? error.message : String(error)}`);
    return DOCTOR_EXIT.usage;
  }
  if (options.help) {
    io.out(DOCTOR_HELP);
    return DOCTOR_EXIT.ready;
  }
  try {
    const outcome = await runDoctor(options, client);
    io.out(options.json ? doctorToJson(outcome) : formatNativeDoctorReport(outcome.report));
    return outcome.exitCode;
  } catch (error) {
    io.err(`doctor: ${error instanceof Error ? error.message : String(error)}`);
    return DOCTOR_EXIT.usage;
  }
}

export const AUDIT_EXIT = Object.freeze({ healthy: 0, usage: 1, blocked: 2, unknown: 3 } as const);

export const AUDIT_HELP = `GasPass sponsor audit — READ-ONLY, no transaction sent.

Usage:
  npx gaspass-sdk audit --sponsor <0x-address> [options]

Required:
  --sponsor <0x-address>         Native sponsor contract to audit.
                                 That address alone is enough: no
                                 sender, target, gas limit or fee.

Options:
  --rpc-url <url>                RPC endpoint (default: Atlantic
                                 public RPC). Reads only.
  --water-level-wei <wei>        Caller-known SponsorRegistry water
  --water-level-pros <PROS>      level for the sponsor's registry
                                 cap (give at most one). The registry
                                 exposes no water-level view, so
                                 without this the audit warns that
                                 the water level is UNKNOWN — it is
                                 never guessed, hardcoded or silently
                                 passed. With it, the lock must stay
                                 strictly above the level.
  --timeout-ms <ms>              Total budget for the live reads
                                 (default 30000). A read that
                                 outlives it stays unknown.
  --json                         Machine-readable report (bigints as
                                 strings), for CI gating.
  --help                         This text.

Checks: chain, sponsor code, locked balance (with the water-level
warning above), registry cap, vault exit state, frozen, paused,
target-allowlist enabled. The native sponsor halts via frozen and
exposes no paused() view, so an unreadable paused() is reported as
UNKNOWN with a warning, never assumed false; a sponsor that does
expose paused() is failed by name when it reads true. A failed,
malformed or timed-out read is unknown, never a pass, and every
state read is pinned to one fetched block number.

Verdict: healthy / healthy-with-warnings (exit 0), blocked (exit 2,
named check + fix), unknown (exit 3), usage error (exit 1).
Sponsor-level only: it does not check any sender budget, target or
checkPayment preview — use doctor for one intended call. Read-only:
eth_chainId/eth_getCode/eth_call only — no signing, no transaction,
no quota consumed, no config changed. A healthy verdict is a
point-in-time read, not a reservation; final approval is the
protocol willPay at inclusion.`;

/** Sponsor-level audit verdict; a warn alone never blocks or unknowns. */
export type SponsorAuditVerdict =
  | 'healthy'
  | 'healthy-with-warnings'
  | 'blocked'
  | 'unknown';

/** Stable identifiers for the sponsor audit checks. */
export type SponsorAuditCheckId =
  | 'chain'
  | 'sponsor-code'
  | 'locked-balance'
  | 'registry-cap'
  | 'vault-not-exiting'
  | 'not-frozen'
  | 'not-paused'
  | 'target-allowlist';

/** One named sponsor audit check, mirroring the doctor check shape. */
export interface SponsorAuditCheck {
  id: SponsorAuditCheckId;
  status: NativeDoctorCheckStatus;
  detail: string;
  fix?: string;
  warning?: string;
}

/**
 * Reads a sponsor audit is evaluated from; absent = unknown. The
 * water level is caller-supplied only, exactly as in the doctor:
 * no evidenced registry/sponsor view exposes it.
 */
export interface SponsorAuditReads {
  chainId?: number;
  sponsorHasCode?: boolean;
  /** SponsorRegistry locked balance for the sponsor, wei. */
  lockedBalanceWei?: bigint;
  /** SponsorRegistry max gas price cap for the sponsor, wei. */
  registryCapWei?: bigint;
  /** Pending full-exit amount, wei; non-zero means exiting. */
  pendingExitWei?: bigint;
  exitReadyBlock?: bigint;
  withdrawDelayBlocks?: bigint;
  /** Sponsor frozen (the native sponsor's halt flag). */
  frozen?: boolean;
  /**
   * paused() when the sponsor exposes it. Absent means unreadable /
   * not exposed (the native sponsor has no paused view): reported
   * UNKNOWN with a warning, never assumed false.
   */
  paused?: boolean;
  targetAllowlistEnabled?: boolean;
  owner?: string;
  sponsorRegistry?: string;
  perTxReserveCapWei?: bigint;
  /** Caller-known registry water level, wei; absent = not checked. */
  waterLevelWei?: bigint;
  provenance?: { blockNumber?: bigint; rpcHost?: string };
}

/** Sponsor audit report: verdict, named checks, values, provenance. */
export interface SponsorAuditReport {
  sponsor: string;
  verdict: SponsorAuditVerdict;
  checks: SponsorAuditCheck[];
  /** Every warn's structured warning, in check order. */
  warnings: string[];
  chainId: number | null;
  lockedBalanceWei: bigint | null;
  registryCapWei: bigint | null;
  pendingExitWei: bigint | null;
  frozen: boolean | null;
  /** null = paused() unreadable/not exposed (UNKNOWN, not false). */
  paused: boolean | null;
  targetAllowlistEnabled: boolean | null;
  owner: string | null;
  sponsorRegistry: string | null;
  perTxReserveCapWei: bigint | null;
  waterLevel: {
    /** 'unknown' = not supplied/not checked; never a silent pass. */
    status: 'unknown' | 'verified-above' | 'not-above';
    suppliedWei: bigint | null;
    warning: string | null;
  };
  provenance: { source: 'live-read' | 'supplied'; blockNumber?: bigint; rpcHost?: string };
}

const MAX_UINT256_AUDIT = (1n << 256n) - 1n;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function auditUint(value: bigint | undefined, name: string): bigint | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'bigint' || value < 0n || value > MAX_UINT256_AUDIT) {
    throw new PreflightUsageError(`${name} must be a uint256 bigint when supplied.`);
  }
  return value;
}

function auditBool(value: boolean | undefined, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new PreflightUsageError(`${name} must be a boolean when supplied.`);
  }
  return value;
}

function auditAddress(value: string | undefined, name: string): string | undefined {
  return value === undefined ? undefined : parseAddress(value, name);
}

/** Exact gwei rendering of a wei amount (no floats). */
export function formatGwei(wei: bigint): string {
  if (wei > 10n ** 200n || wei < -(10n ** 200n)) {
    throw new PreflightUsageError('formatGwei value is implausibly large.');
  }
  const sign = wei < 0n ? '-' : '';
  const abs = wei < 0n ? -wei : wei;
  const whole = abs / 1_000_000_000n;
  const frac = (abs % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return `${sign}${whole.toString()}${frac === '' ? '' : `.${frac}`}`;
}

/**
 * Evaluate a sponsor-level audit from supplied reads. Pure and
 * offline; missing reads are `unknown`, never an assumed pass. This
 * is the sponsor-level counterpart of the doctor: doctor answers
 * for one intended call (sender/target/gas/fee), audit answers
 * whether the sponsor itself looks funded, capped and unhalted.
 */
export function evaluateSponsorAudit(
  sponsor: string,
  reads: SponsorAuditReads,
): SponsorAuditReport {
  parseAddress(sponsor, '--sponsor');
  if (sponsor.toLowerCase() === ZERO_ADDRESS) {
    throw new PreflightUsageError('--sponsor must not be the zero address.');
  }
  if (reads === null || typeof reads !== 'object' || Array.isArray(reads)) {
    throw new PreflightUsageError('evaluateSponsorAudit reads must be an object.');
  }
  const chainId = reads.chainId;
  if (chainId !== undefined && (!Number.isSafeInteger(chainId) || chainId <= 0)) {
    throw new PreflightUsageError('reads.chainId must be a positive integer when supplied.');
  }
  const sponsorHasCode = auditBool(reads.sponsorHasCode, 'reads.sponsorHasCode');
  const lockedBalanceWei = auditUint(reads.lockedBalanceWei, 'reads.lockedBalanceWei');
  const registryCapWei = auditUint(reads.registryCapWei, 'reads.registryCapWei');
  const pendingExitWei = auditUint(reads.pendingExitWei, 'reads.pendingExitWei');
  const exitReadyBlock = auditUint(reads.exitReadyBlock, 'reads.exitReadyBlock');
  const withdrawDelayBlocks = auditUint(reads.withdrawDelayBlocks, 'reads.withdrawDelayBlocks');
  const frozen = auditBool(reads.frozen, 'reads.frozen');
  const paused = auditBool(reads.paused, 'reads.paused');
  const targetAllowlistEnabled = auditBool(
    reads.targetAllowlistEnabled,
    'reads.targetAllowlistEnabled',
  );
  const owner = auditAddress(reads.owner, 'reads.owner');
  const sponsorRegistry = auditAddress(reads.sponsorRegistry, 'reads.sponsorRegistry');
  const perTxReserveCapWei = auditUint(reads.perTxReserveCapWei, 'reads.perTxReserveCapWei');
  const waterLevelWei = auditUint(reads.waterLevelWei, 'reads.waterLevelWei');

  const checks: SponsorAuditCheck[] = [];
  const add = (
    id: SponsorAuditCheckId,
    status: NativeDoctorCheckStatus,
    detail: string,
    fix?: string,
    warning?: string,
  ) => {
    checks.push({
      id,
      status,
      detail,
      ...(status === 'pass' || fix === undefined ? {} : { fix }),
      ...(warning === undefined ? {} : { warning }),
    });
  };

  add(
    'chain',
    chainId === undefined ? 'unknown' : chainId === PHAROS_ATLANTIC_CHAIN_ID ? 'pass' : 'fail',
    chainId === undefined
      ? 'chain id not read'
      : `chainId=${chainId} (Pharos Atlantic=${PHAROS_ATLANTIC_CHAIN_ID})`,
    'Point the RPC at Pharos Atlantic (688689); never audit against another chain.',
  );
  add(
    'sponsor-code',
    sponsorHasCode === undefined ? 'unknown' : sponsorHasCode ? 'pass' : 'fail',
    sponsorHasCode === undefined
      ? 'code presence at sponsor not read'
      : sponsorHasCode
        ? 'sponsor contract has code'
        : 'no code at sponsor address',
    'Check the sponsor address; a codeless address can never willPay.',
  );
  // Water level, doctor parity: the registry exposes no getter, so
  // an unsupplied level is a warn with a structured warning, never
  // a silent pass and never a hardcoded figure. A supplied level
  // must be strictly exceeded (equality fails).
  const waterLevelWarning =
    lockedBalanceWei === undefined || lockedBalanceWei === 0n || waterLevelWei !== undefined
      ? undefined
      : 'water level unknown/not checked: SponsorRegistry exposes no water-level view, so ' +
        'a positive locked balance alone does not prove the lock stays above the registry ' +
        'water level' +
        (registryCapWei === undefined
          ? ' for the sponsor registry cap'
          : ` for registry cap=${registryCapWei} wei (${formatGwei(registryCapWei)} gwei)`) +
        '; keep the lock above that cap\'s water level, or supply ' +
        '--water-level-wei/--water-level-pros to verify it.';
  add(
    'locked-balance',
    lockedBalanceWei === undefined
      ? 'unknown'
      : lockedBalanceWei === 0n ||
          (waterLevelWei !== undefined && lockedBalanceWei <= waterLevelWei)
        ? 'fail'
        : waterLevelWei === undefined
          ? 'warn'
          : 'pass',
    lockedBalanceWei === undefined
      ? 'lockedBalanceOf not read; registry water level not checked (no water-level getter in the registry interface)'
      : `locked=${lockedBalanceWei} wei (${formatPros(lockedBalanceWei)} PROS)` +
        (lockedBalanceWei === 0n
          ? '; nothing is locked, so this sponsor sponsors nothing'
          : waterLevelWei === undefined
            ? `; registry water level not checked (no water-level getter in the registry interface)${registryCapWei === undefined ? '' : ` — the lock must also stay above the registry water level for registry cap=${registryCapWei} wei (${formatGwei(registryCapWei)} gwei)`}`
            : `, waterLevel=${waterLevelWei} wei (${formatPros(waterLevelWei)} PROS)` +
              (lockedBalanceWei > waterLevelWei
                ? ' (locked above water level)'
                : '; locked is not above the registry water level')),
    waterLevelWei !== undefined &&
      lockedBalanceWei !== undefined &&
      lockedBalanceWei > 0n &&
      lockedBalanceWei <= waterLevelWei
      ? 'Lock more PROS for the sponsor in SponsorRegistry so locked stays above the water level for its registry cap; raising the cap raises the water level, so set the cap before locking.'
      : lockedBalanceWei !== undefined && lockedBalanceWei > 0n
        ? 'Confirm with the registry/organizer that the locked balance stays above the registry water level for its cap, or supply --water-level-wei/--water-level-pros; this audit cannot read that level.'
        : 'Lock PROS for the sponsor in SponsorRegistry before relying on it.',
    waterLevelWarning,
  );
  add(
    'registry-cap',
    registryCapWei === undefined ? 'unknown' : registryCapWei === 0n ? 'fail' : 'pass',
    registryCapWei === undefined
      ? 'maxGasPriceOf not read'
      : `registry cap=${registryCapWei} wei (${formatGwei(registryCapWei)} gwei)` +
        (registryCapWei === 0n
          ? '; a zero cap sponsors no positive fee'
          : '; fees above the cap are never sponsored'),
    'Set a positive registry max gas price cap for the sponsor; above-cap fees are never sponsored.',
  );
  add(
    'vault-not-exiting',
    pendingExitWei === undefined ? 'unknown' : pendingExitWei === 0n ? 'pass' : 'fail',
    pendingExitWei === undefined
      ? 'pending-exit state not read'
      : pendingExitWei === 0n
        ? 'no pending vault exit'
        : `pending exit=${pendingExitWei} wei (${formatPros(pendingExitWei)} PROS)` +
          (exitReadyBlock === undefined ? '' : `, exitReadyBlock=${exitReadyBlock}`) +
          (withdrawDelayBlocks === undefined
            ? ''
            : `, withdrawDelayBlocks=${withdrawDelayBlocks}`) +
          '; sponsor is exiting and sponsors nothing new',
    'Wait for the exit to claim and re-lock, or use a sponsor that is not exiting.',
  );
  add(
    'not-frozen',
    frozen === undefined ? 'unknown' : frozen ? 'fail' : 'pass',
    frozen === undefined ? 'frozen flag not read' : frozen ? 'sponsor is frozen' : 'sponsor not frozen',
    'Guardian/owner must unfreeze; do not retry until then.',
  );
  // Paused: the native sponsor halts via frozen and exposes no
  // paused() view. An unreadable paused() is therefore UNKNOWN
  // with a warning — never assumed false, and never allowed to
  // mask the frozen read beside it. A sponsor that does expose
  // paused() fails by name when it reads true.
  add(
    'not-paused',
    paused === undefined ? 'warn' : paused ? 'fail' : 'pass',
    paused === undefined
      ? 'paused() not readable/not exposed; paused state UNKNOWN (not assumed false) — the native sponsor halts via frozen, checked above'
      : paused
        ? 'sponsor is paused'
        : 'sponsor not paused',
    paused === undefined
      ? 'Rely on the frozen check for the native sponsor; for a sponsor that exposes paused(), investigate why it could not be read.'
      : 'Owner/guardian must unpause; do not retry until then.',
    paused === undefined
      ? 'paused state unknown/not checked: paused() could not be read (the native sponsor exposes no paused view and halts via frozen); this audit does not assume paused=false.'
      : undefined,
  );
  add(
    'target-allowlist',
    targetAllowlistEnabled === undefined
      ? 'unknown'
      : targetAllowlistEnabled
        ? 'pass'
        : 'warn',
    targetAllowlistEnabled === undefined
      ? 'target allowlist state not read'
      : targetAllowlistEnabled
        ? 'target allowlist enabled (deny-by-default)'
        : 'target allowlist disabled; any target may be sponsored subject to the other checks',
    'Owner enables the target allowlist if deny-by-default is intended.',
    targetAllowlistEnabled === false
      ? 'target allowlist disabled: sponsorship is not restricted to allowlisted targets.'
      : undefined,
  );

  const verdict: SponsorAuditVerdict = checks.some((c) => c.status === 'fail')
    ? 'blocked'
    : checks.some((c) => c.status === 'unknown')
      ? 'unknown'
      : checks.some((c) => c.status === 'warn')
        ? 'healthy-with-warnings'
        : 'healthy';
  const blockNumber = auditUint(reads.provenance?.blockNumber, 'reads.provenance.blockNumber');
  const rpcHost = reads.provenance?.rpcHost;
  if (
    rpcHost !== undefined &&
    (typeof rpcHost !== 'string' || /[\s/@?#]/.test(rpcHost) || rpcHost.includes('://'))
  ) {
    throw new PreflightUsageError(
      'reads.provenance.rpcHost must be a bare host[:port] label (no scheme, credentials, path, or query).',
    );
  }
  return {
    sponsor,
    verdict,
    checks,
    warnings: checks.flatMap((c) => (c.warning === undefined ? [] : [c.warning])),
    chainId: chainId ?? null,
    lockedBalanceWei: lockedBalanceWei ?? null,
    registryCapWei: registryCapWei ?? null,
    pendingExitWei: pendingExitWei ?? null,
    frozen: frozen ?? null,
    paused: paused ?? null,
    targetAllowlistEnabled: targetAllowlistEnabled ?? null,
    owner: owner ?? null,
    sponsorRegistry: sponsorRegistry ?? null,
    perTxReserveCapWei: perTxReserveCapWei ?? null,
    waterLevel: {
      status:
        waterLevelWei === undefined || lockedBalanceWei === undefined
          ? 'unknown'
          : lockedBalanceWei > waterLevelWei
            ? 'verified-above'
            : 'not-above',
      suppliedWei: waterLevelWei ?? null,
      warning: waterLevelWarning ?? null,
    },
    provenance: {
      source: blockNumber === undefined ? 'supplied' : 'live-read',
      ...(blockNumber === undefined ? {} : { blockNumber }),
      ...(rpcHost === undefined ? {} : { rpcHost }),
    },
  };
}

export interface AuditOptions {
  sponsor: string;
  rpcUrl: string;
  waterLevelWei: bigint | undefined;
  timeoutMs: number;
  json: boolean;
  help: boolean;
}

const AUDIT_VALUE_FLAGS = new Set([
  '--sponsor', '--rpc-url', '--water-level-wei', '--water-level-pros', '--timeout-ms',
]);

export function parseAuditArgs(argv: readonly string[]): AuditOptions {
  const values = new Map<string, string>();
  let json = false;
  let help = false;
  if (argv.includes('--help') || argv.includes('-h')) help = true;
  for (let i = 0; i < argv.length && !help; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--json') {
      json = true;
    } else if (AUDIT_VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new PreflightUsageError(`${arg} needs a value.`);
      }
      if (values.has(arg)) throw new PreflightUsageError(`${arg} given more than once.`);
      values.set(arg, value);
      i += 1;
    } else if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      const name = arg.slice(0, eq);
      const value = arg.slice(eq + 1);
      if (name === '--json' || name === '--help') {
        throw new PreflightUsageError(`${name} takes no value.`);
      }
      if (!AUDIT_VALUE_FLAGS.has(name)) {
        throw unknownArgError(name, [...AUDIT_VALUE_FLAGS, '--json', '--help'], 'audit --help');
      }
      if (value === '') throw new PreflightUsageError(`${name} needs a value.`);
      if (values.has(name)) throw new PreflightUsageError(`${name} given more than once.`);
      values.set(name, value);
    } else {
      throw unknownArgError(arg, [...AUDIT_VALUE_FLAGS, '--json', '--help'], 'audit --help');
    }
  }
  const base: AuditOptions = {
    sponsor: DEFAULT_SPONSOR,
    rpcUrl: PHAROS_ATLANTIC_RPC_URL,
    waterLevelWei: undefined,
    timeoutMs: 30_000,
    json,
    help,
  };
  if (help) return base;

  const sponsorRaw = values.get('--sponsor');
  if (sponsorRaw === undefined) {
    throw new PreflightUsageError('--sponsor is required (try audit --help).');
  }
  const sponsor = parseAddress(sponsorRaw, '--sponsor');
  if (sponsor.toLowerCase() === ZERO_ADDRESS) {
    throw new PreflightUsageError('--sponsor must not be the zero address.');
  }
  const waterWeiRaw = values.get('--water-level-wei');
  const waterProsRaw = values.get('--water-level-pros');
  if (waterWeiRaw !== undefined && waterProsRaw !== undefined) {
    throw new PreflightUsageError(
      'Give at most one of --water-level-wei / --water-level-pros.',
    );
  }
  const waterLevelWei =
    waterWeiRaw !== undefined
      ? parseInteger(waterWeiRaw, '--water-level-wei')
      : waterProsRaw !== undefined
        ? parseDecimalScaled(waterProsRaw, 18, '--water-level-pros')
        : undefined;
  if (waterLevelWei !== undefined && waterLevelWei > MAX_UINT256_AUDIT) {
    throw new PreflightUsageError('water level exceeds uint256.');
  }
  const timeoutRaw = values.get('--timeout-ms');
  let timeoutMs = 30_000;
  if (timeoutRaw !== undefined) {
    const parsed = parseInteger(timeoutRaw, '--timeout-ms');
    if (parsed === 0n || parsed > 2_147_483_647n) {
      throw new PreflightUsageError('--timeout-ms must be between 1 and 2147483647.');
    }
    timeoutMs = Number(parsed);
  }
  return {
    sponsor,
    rpcUrl: parseRpcUrl(values.get('--rpc-url') ?? PHAROS_ATLANTIC_RPC_URL),
    waterLevelWei,
    timeoutMs,
    json,
    help,
  };
}

const AUDIT_SPONSOR_ABI = [
  {
    type: 'function', name: 'vaultStatus', stateMutability: 'view', inputs: [],
    outputs: [
      { name: 'lockedWei', type: 'uint256' },
      { name: 'maxGasPriceWei', type: 'uint256' },
      { name: 'pendingExitWei', type: 'uint256' },
      { name: 'exitReadyBlock', type: 'uint256' },
      { name: 'withdrawDelayBlocks', type: 'uint256' },
    ],
  },
  {
    type: 'function', name: 'frozen', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'paused', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'targetAllowlistEnabled', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'owner', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function', name: 'sponsorRegistry', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function', name: 'perTxReserveCap', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

/**
 * Fetch sponsor audit reads live with view calls only, mirroring
 * fetchNativeDoctorReads: every state read pinned to one fetched
 * block number, a failed/malformed/timed-out read stays absent
 * (`unknown`), and an unreadable block number skips state reads
 * entirely rather than mixing state from two blocks.
 */
export async function fetchSponsorAuditReads(
  options: AuditOptions,
  client: PublicClient,
): Promise<SponsorAuditReads> {
  const sponsor = options.sponsor as Address;
  const deadlineMs = Date.now() + options.timeoutMs;
  const tryRead = async <T>(
    read: () => Promise<unknown>,
    accept: (value: unknown) => T | undefined,
  ): Promise<T | undefined> => {
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([
        read(),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), remainingMs);
        }),
      ]);
      return value === undefined ? undefined : accept(value);
    } catch {
      return undefined;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
  const asUint = (value: unknown): bigint | undefined =>
    typeof value === 'bigint' && value >= 0n && value <= MAX_UINT256_AUDIT ? value : undefined;
  const asBool = (value: unknown): boolean | undefined =>
    typeof value === 'boolean' ? value : undefined;
  const asAddress = (value: unknown): string | undefined =>
    typeof value === 'string' && ADDRESS_RE.test(value) ? value : undefined;
  const readView = (functionName: string, blockNumber: bigint) =>
    client.readContract({
      address: sponsor,
      abi: AUDIT_SPONSOR_ABI,
      functionName: functionName as 'frozen',
      blockNumber,
    });

  const [chainId, blockNumber] = await Promise.all([
    tryRead(() => client.getChainId(), (value) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined,
    ),
    tryRead(() => client.getBlockNumber(), asUint),
  ]);

  let code: Hex | undefined;
  let vault: readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
  let frozen: boolean | undefined;
  let paused: boolean | undefined;
  let targetAllowlistEnabled: boolean | undefined;
  let owner: string | undefined;
  let sponsorRegistry: string | undefined;
  let perTxReserveCapWei: bigint | undefined;

  if (blockNumber !== undefined) {
    [code, vault, frozen, paused, targetAllowlistEnabled, owner, sponsorRegistry, perTxReserveCapWei] =
      await Promise.all([
        tryRead(
          async () => (await client.getCode({ address: sponsor, blockNumber })) ?? ('0x' as Hex),
          (value) =>
            typeof value === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(value)
              ? (value as Hex)
              : undefined,
        ),
        tryRead(
          () => readView('vaultStatus', blockNumber),
          (value) =>
            Array.isArray(value) && value.length === 5 && value.every((v) => asUint(v) !== undefined)
              ? (value as unknown as readonly [bigint, bigint, bigint, bigint, bigint])
              : undefined,
        ),
        tryRead(() => readView('frozen', blockNumber), asBool),
        tryRead(() => readView('paused', blockNumber), asBool),
        tryRead(() => readView('targetAllowlistEnabled', blockNumber), asBool),
        tryRead(() => readView('owner', blockNumber), asAddress),
        tryRead(() => readView('sponsorRegistry', blockNumber), asAddress),
        tryRead(() => readView('perTxReserveCap', blockNumber), asUint),
      ]);
  }

  return {
    ...(chainId === undefined ? {} : { chainId }),
    ...(code === undefined ? {} : { sponsorHasCode: code !== '0x' }),
    ...(vault === undefined
      ? {}
      : {
          lockedBalanceWei: vault[0],
          registryCapWei: vault[1],
          pendingExitWei: vault[2],
          exitReadyBlock: vault[3],
          withdrawDelayBlocks: vault[4],
        }),
    ...(frozen === undefined ? {} : { frozen }),
    ...(paused === undefined ? {} : { paused }),
    ...(targetAllowlistEnabled === undefined ? {} : { targetAllowlistEnabled }),
    ...(owner === undefined ? {} : { owner }),
    ...(sponsorRegistry === undefined ? {} : { sponsorRegistry }),
    ...(perTxReserveCapWei === undefined ? {} : { perTxReserveCapWei }),
    ...(options.waterLevelWei === undefined ? {} : { waterLevelWei: options.waterLevelWei }),
    provenance: {
      ...(blockNumber === undefined ? {} : { blockNumber }),
      rpcHost: new URL(options.rpcUrl).host,
    },
  };
}

export interface AuditOutcome {
  options: AuditOptions;
  report: SponsorAuditReport;
  exitCode: number;
}

/** Run the sponsor audit against a read client. Sends nothing. */
export async function runAudit(
  options: AuditOptions,
  client?: PublicClient,
): Promise<AuditOutcome> {
  const readClient = client ?? createPublicClient({ transport: http(options.rpcUrl) });
  const reads = await fetchSponsorAuditReads(options, readClient);
  const report = evaluateSponsorAudit(options.sponsor, reads);
  const exitCode =
    report.verdict === 'healthy' || report.verdict === 'healthy-with-warnings'
      ? AUDIT_EXIT.healthy
      : report.verdict === 'blocked'
        ? AUDIT_EXIT.blocked
        : AUDIT_EXIT.unknown;
  return { options, report, exitCode };
}

/** Render a sponsor audit report as plain text for terminals/logs. */
export function formatSponsorAuditReport(report: SponsorAuditReport): string {
  // Tamper guard (bug-hunt round 2): this renderer previously had
  // none — a hand-built report rendered verdict 'healthy' beside
  // failing checks, newline-forged detail lines, a credential-
  // bearing rpcHost, and unbounded bigint/array amplification.
  // Refuse anything evaluateSponsorAudit could not have produced:
  // verdict derived from checks, known check ids/statuses, clean
  // bounded text, uint256-or-null figures, boolean-or-null flags,
  // water-level status consistent with locked/supplied, warnings
  // exactly the checks' warnings, provenance source earned by a
  // block number, bare rpcHost.
  const bad = (): never => {
    throw new PreflightUsageError('formatSponsorAuditReport expects a well-formed report; refusing to render it.');
  };
  const cleanText = (v: unknown): boolean =>
    typeof v === 'string' && v.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(v);
  const optUint = (v: unknown): boolean =>
    v === null || (typeof v === 'bigint' && v >= 0n && v <= MAX_UINT256_AUDIT);
  const optBool = (v: unknown): boolean => v === null || typeof v === 'boolean';
  const optAddress = (v: unknown): boolean =>
    v === null || (typeof v === 'string' && ADDRESS_RE.test(v));
  if (
    report === null || typeof report !== 'object' ||
    typeof report.sponsor !== 'string' || !ADDRESS_RE.test(report.sponsor) ||
    report.sponsor.toLowerCase() === ZERO_ADDRESS ||
    !['healthy', 'healthy-with-warnings', 'blocked', 'unknown'].includes(report.verdict) ||
    !Array.isArray(report.checks) || report.checks.length === 0 || report.checks.length > 64 ||
    !Array.isArray(report.warnings) || report.warnings.length > 64 ||
    !report.warnings.every(cleanText) ||
    !(report.chainId === null || (Number.isSafeInteger(report.chainId) && report.chainId > 0)) ||
    !optUint(report.lockedBalanceWei) || !optUint(report.registryCapWei) ||
    !optUint(report.pendingExitWei) || !optUint(report.perTxReserveCapWei) ||
    !optBool(report.frozen) || !optBool(report.paused) ||
    !optBool(report.targetAllowlistEnabled) ||
    !optAddress(report.owner) || !optAddress(report.sponsorRegistry) ||
    report.waterLevel === null || typeof report.waterLevel !== 'object' ||
    !['unknown', 'verified-above', 'not-above'].includes(report.waterLevel.status) ||
    !optUint(report.waterLevel.suppliedWei) ||
    !(report.waterLevel.warning === null || cleanText(report.waterLevel.warning)) ||
    report.provenance === null || typeof report.provenance !== 'object' ||
    !['live-read', 'supplied'].includes(report.provenance.source) ||
    (report.provenance.source === 'live-read') !== (report.provenance.blockNumber !== undefined) ||
    (report.provenance.blockNumber !== undefined &&
      (typeof report.provenance.blockNumber !== 'bigint' ||
        report.provenance.blockNumber < 0n ||
        report.provenance.blockNumber > MAX_UINT256_AUDIT)) ||
    (report.provenance.rpcHost !== undefined &&
      (typeof report.provenance.rpcHost !== 'string' ||
        report.provenance.rpcHost.length > 255 ||
        /[\s/@?#]/.test(report.provenance.rpcHost) ||
        report.provenance.rpcHost.includes('://')))
  ) bad();
  const checkIds = new Set<string>();
  for (const c of report.checks) {
    if (
      c === null || typeof c !== 'object' ||
      !['chain', 'sponsor-code', 'locked-balance', 'registry-cap', 'vault-not-exiting', 'not-frozen', 'not-paused', 'target-allowlist'].includes(c.id) ||
      checkIds.has(c.id) ||
      !['pass', 'warn', 'fail', 'unknown'].includes(c.status) ||
      !cleanText(c.detail) ||
      (c.fix !== undefined && !cleanText(c.fix)) ||
      (c.warning !== undefined && !cleanText(c.warning))
    ) bad();
    checkIds.add(c.id);
  }
  const derivedVerdict = report.checks.some((c) => c.status === 'fail')
    ? 'blocked'
    : report.checks.some((c) => c.status === 'unknown')
      ? 'unknown'
      : report.checks.some((c) => c.status === 'warn')
        ? 'healthy-with-warnings'
        : 'healthy';
  const derivedWarnings = report.checks.flatMap((c) => (c.warning === undefined ? [] : [c.warning]));
  if (
    report.verdict !== derivedVerdict ||
    derivedWarnings.length !== report.warnings.length ||
    derivedWarnings.some((w, i) => w !== report.warnings[i])
  ) bad();
  const wl = report.waterLevel;
  const derivedWater =
    wl.suppliedWei === null || report.lockedBalanceWei === null
      ? 'unknown'
      : report.lockedBalanceWei > wl.suppliedWei
        ? 'verified-above'
        : 'not-above';
  if (wl.status !== derivedWater) bad();
  const locked =
    report.lockedBalanceWei === null
      ? 'UNKNOWN (not read)'
      : `${report.lockedBalanceWei} wei (${formatPros(report.lockedBalanceWei)} PROS)`;
  const cap =
    report.registryCapWei === null
      ? 'UNKNOWN (not read)'
      : `${report.registryCapWei} wei (${formatGwei(report.registryCapWei)} gwei)`;
  const lines = [
    'GasPass sponsor audit — READ-ONLY, no transaction sent.',
    `Sponsor: ${report.sponsor}`,
    `Verdict: ${report.verdict}`,
    ...(report.provenance.blockNumber === undefined
      ? []
      : [`Read at block ${report.provenance.blockNumber}${report.provenance.rpcHost ? ` via ${report.provenance.rpcHost}` : ''} — point-in-time audit, not a reservation.`]),
    `Locked balance: ${locked}`,
    `Registry cap: ${cap}`,
    `Frozen: ${report.frozen === null ? 'UNKNOWN (not read)' : String(report.frozen)}` +
      `  Paused: ${report.paused === null ? 'UNKNOWN (paused() not readable/not exposed; not assumed false)' : String(report.paused)}`,
    `Pending exit: ${report.pendingExitWei === null ? 'UNKNOWN (not read)' : `${report.pendingExitWei} wei (${formatPros(report.pendingExitWei)} PROS)`}` +
      `  Target allowlist enabled: ${report.targetAllowlistEnabled === null ? 'UNKNOWN (not read)' : String(report.targetAllowlistEnabled)}`,
    ...(report.owner === null ? [] : [`Owner: ${report.owner}`]),
    ...(report.sponsorRegistry === null ? [] : [`SponsorRegistry: ${report.sponsorRegistry}`]),
    ...(report.perTxReserveCapWei === null
      ? []
      : [`Per-tx reserve cap: ${report.perTxReserveCapWei} wei (${formatPros(report.perTxReserveCapWei)} PROS)${report.perTxReserveCapWei === 0n ? ' (0 = no cap beyond the gas bound and sender budget)' : ''}`]),
    report.waterLevel.status === 'unknown'
      ? 'Water level: UNKNOWN/not checked — SponsorRegistry exposes no water-level view; supply --water-level-wei/--water-level-pros to verify the lock stays above it. This is a warning, never a silent pass.'
      : `Water level: supplied ${report.waterLevel.suppliedWei} wei (${formatPros(report.waterLevel.suppliedWei ?? 0n)} PROS), status ${report.waterLevel.status}.`,
    '',
    ...report.checks.map(
      (c) =>
        `[${c.status}] ${c.id}: ${c.detail}` +
        (c.warning === undefined ? '' : `\n  warning: ${c.warning}`) +
        (c.fix === undefined ? '' : `\n  fix: ${c.fix}`),
    ),
    '',
    'Sponsor-level only: no sender budget, target or checkPayment preview was audited — use `gaspass-sdk doctor` for one intended call. A warn check is not a silent pass: it names what was not checked. Final approval is the protocol willPay at inclusion.',
  ];
  return lines.join('\n');
}

export function auditToJson(outcome: AuditOutcome): string {
  const { options, report, exitCode } = outcome;
  return JSON.stringify(
    {
      tool: 'gaspass-audit',
      readOnly: true,
      transactionSent: false,
      sponsor: report.sponsor,
      verdict: report.verdict,
      exitCode,
      input: {
        sponsor: options.sponsor,
        rpcHost: new URL(options.rpcUrl).host,
        waterLevelWei: options.waterLevelWei?.toString() ?? null,
      },
      chainId: report.chainId,
      lockedBalanceWei: report.lockedBalanceWei?.toString() ?? null,
      lockedBalancePros:
        report.lockedBalanceWei === null ? null : formatPros(report.lockedBalanceWei),
      registryCapWei: report.registryCapWei?.toString() ?? null,
      registryCapGwei:
        report.registryCapWei === null ? null : formatGwei(report.registryCapWei),
      pendingExitWei: report.pendingExitWei?.toString() ?? null,
      frozen: report.frozen,
      paused: report.paused,
      pausedNote:
        report.paused === null
          ? 'UNKNOWN: paused() not readable/not exposed (native sponsor halts via frozen); not assumed false'
          : null,
      targetAllowlistEnabled: report.targetAllowlistEnabled,
      owner: report.owner,
      sponsorRegistry: report.sponsorRegistry,
      perTxReserveCapWei: report.perTxReserveCapWei?.toString() ?? null,
      waterLevel: {
        status: report.waterLevel.status,
        suppliedWei: report.waterLevel.suppliedWei?.toString() ?? null,
        warning: report.waterLevel.warning,
      },
      warnings: report.warnings,
      checks: report.checks,
      provenance: {
        source: report.provenance.source,
        blockNumber: report.provenance.blockNumber?.toString() ?? null,
        rpcHost: report.provenance.rpcHost ?? null,
      },
    },
    null,
    2,
  );
}

/** Audit CLI entry: returns the exit code instead of process.exit. */
export async function mainAudit(
  argv: readonly string[],
  io: PreflightIo = {
    out: (t) => console.log(t),
    err: (t) => console.error(t),
  },
  client?: PublicClient,
): Promise<number> {
  let options: AuditOptions;
  try {
    options = parseAuditArgs(argv);
  } catch (error) {
    io.err(`audit: ${error instanceof Error ? error.message : String(error)}`);
    return AUDIT_EXIT.usage;
  }
  if (options.help) {
    io.out(AUDIT_HELP);
    return AUDIT_EXIT.healthy;
  }
  try {
    const outcome = await runAudit(options, client);
    io.out(options.json ? auditToJson(outcome) : formatSponsorAuditReport(outcome.report));
    return outcome.exitCode;
  } catch (error) {
    io.err(`audit: ${error instanceof Error ? error.message : String(error)}`);
    return AUDIT_EXIT.usage;
  }
}

/**
 * Package version for `--version`, read from the package.json beside
 * this file's parent directory — the same relative layout in a clone
 * (sdk/examples/ -> sdk/package.json), in the shipped bin
 * (sdk/bin/ -> sdk/package.json), and in the npm tarball. A developer
 * comparing the installed CLI against the docs (published v0.1.36 vs
 * a repo checkout) needs this without opening node_modules. Any read
 * or shape failure reports 'unknown' rather than crashing the CLI.
 */
export function cliVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { version?: unknown };
    return typeof pkg.version === 'string' && pkg.version !== ''
      ? pkg.version
      : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Whole-CLI dispatch: subcommands, `help [doctor|audit]`, and
 * `--version`/`-v` beside the default preflight guard. Returns the
 * exit code instead of calling process.exit, like the mains above.
 */
export async function mainCli(
  argv: readonly string[],
  io: PreflightIo = {
    out: (t) => console.log(t),
    err: (t) => console.error(t),
  },
): Promise<number> {
  const [first, second] = argv;
  if (first === '--version' || first === '-v') {
    io.out(`gaspass-sdk ${cliVersion()}`);
    return PREFLIGHT_EXIT.accept;
  }
  if (first === 'help') {
    if (second === undefined) { io.out(PREFLIGHT_HELP); return PREFLIGHT_EXIT.accept; }
    if (second === 'doctor') { io.out(DOCTOR_HELP); return PREFLIGHT_EXIT.accept; }
    if (second === 'audit') { io.out(AUDIT_HELP); return PREFLIGHT_EXIT.accept; }
    io.err(`preflight: Unknown help topic: ${describeCliValue(second)} (try help, help doctor, or help audit).`);
    return PREFLIGHT_EXIT.usage;
  }
  if (first === 'audit') return mainAudit(argv.slice(1), io);
  if (first === 'doctor') return mainDoctor(argv.slice(1), io);
  return main(argv, io);
}

// Resolve symlinks: npm installs bins as node_modules/.bin symlinks, so
// argv[1] is the link path while import.meta.url is the real path.
const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  mainCli(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => {
      console.error(`gaspass-sdk: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = PREFLIGHT_EXIT.usage;
    },
  );
}
