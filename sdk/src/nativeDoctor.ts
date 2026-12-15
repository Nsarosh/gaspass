/**
 * nativeDoctor.ts — read-only diagnosis for the native (type 0x53)
 * sponsored-transaction rail.
 *
 * `diagnoseNativeSponsorship` is pure: it evaluates supplied reads and
 * names the exact knob that blocks sponsorship. `fetchNativeDoctorReads`
 * is the thin live wrapper — `eth_chainId` / `eth_getCode` / `eth_call`
 * view reads only. No signing, no transaction, no quota consumed.
 *
 * Honesty rules, same as the rest of the SDK: a missing or failed read
 * is `unknown`, never an assumed pass; `ready` is a point-in-time
 * diagnosis at the read block, not a reservation; the `checkPayment`
 * preview is the sponsor's own view function — final approval is the
 * protocol's `willPay` at inclusion.
 */
import type { Address, Hex, PublicClient } from 'viem';
import { PHAROS_ATLANTIC_CHAIN_ID } from './config.js';
import {
  assertHex,
  assertNoUnknownKeys,
  assertNonZeroAddress,
  assertUint256Amount,
} from './validation.js';
import { ValidationError } from './errors.js';

/** Reads a doctor diagnosis is evaluated from; absent = unknown. */
export interface NativeDoctorReads {
  /** Chain id read from the RPC (`eth_chainId`). */
  chainId?: number;
  /** Whether code exists at the sponsor address (`eth_getCode`). */
  sponsorHasCode?: boolean;
  /** SponsorRegistry locked balance for the sponsor, wei. */
  lockedBalanceWei?: bigint;
  /** SponsorRegistry max gas price cap for the sponsor, wei. */
  registryCapWei?: bigint;
  /** Pending full-exit amount, wei; non-zero means exiting. */
  pendingExitWei?: bigint;
  /** Sponsor frozen (globally or for this sender). */
  frozen?: boolean;
  /** Sender's remaining sponsor budget, wei. */
  remainingBudgetWei?: bigint;
  /** Target passes the sponsor allowlist (or allowlist disabled). */
  targetAllowed?: boolean;
  /** `checkPayment` preview Decision code (0 = Approved). */
  previewDecision?: number;
  /** Declared gas limit of the intended sponsored call. */
  gasLimit: bigint;
  /** Max fee per gas of the intended sponsored call, wei. */
  maxFeePerGasWei: bigint;
  /** Provenance of the reads, when known. */
  provenance?: { blockNumber?: bigint; rpcHost?: string };
}

/** One named doctor check outcome. */
export type NativeDoctorCheckStatus = 'pass' | 'fail' | 'unknown';

/** Stable identifiers for the doctor checks. */
export type NativeDoctorCheckId =
  | 'chain'
  | 'sponsor-code'
  | 'locked-balance'
  | 'registry-cap'
  | 'vault-not-exiting'
  | 'not-frozen'
  | 'sender-budget'
  | 'target-allowlist'
  | 'checkpayment-preview';

/** A single named doctor check with remediation when not passing. */
export interface NativeDoctorCheck {
  id: NativeDoctorCheckId;
  status: NativeDoctorCheckStatus;
  detail: string;
  fix?: string;
}

/** Overall doctor verdict: any fail blocks, any unknown stays unknown. */
export type NativeDoctorOverall = 'ready' | 'blocked' | 'unknown';

/** Doctor report: verdict, exact reserve, named checks, provenance. */
export interface NativeDoctorReport {
  overall: NativeDoctorOverall;
  /** Exact reserve `gasLimit * maxFeePerGasWei`, no buffer. */
  reserveWei: bigint;
  checks: NativeDoctorCheck[];
  provenance: { source: 'live-read' | 'supplied'; blockNumber?: bigint; rpcHost?: string };
}

const READ_KEYS = [
  'chainId', 'sponsorHasCode', 'lockedBalanceWei', 'registryCapWei',
  'pendingExitWei', 'frozen', 'remainingBudgetWei', 'targetAllowed',
  'previewDecision', 'gasLimit', 'maxFeePerGasWei', 'provenance',
] as const;

function optionalBool(value: unknown, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${name} must be a boolean when supplied, got ${typeof value}.`, {
      details: { [name]: value },
    });
  }
  return value;
}

function optionalUint256(value: unknown, name: string): bigint | undefined {
  return value === undefined ? undefined : assertUint256Amount(value, name);
}

/**
 * Diagnose whether a native sponsored call is set up to work, from
 * supplied reads. Pure and offline; missing reads are `unknown`.
 */
export function diagnoseNativeSponsorship(reads: NativeDoctorReads): NativeDoctorReport {
  if (reads === null || typeof reads !== 'object' || Array.isArray(reads)) {
    throw new ValidationError('diagnoseNativeSponsorship reads must be an object.', {
      details: { reads: typeof reads },
    });
  }
  assertNoUnknownKeys(reads, 'diagnoseNativeSponsorship reads', READ_KEYS);
  const gasLimit = assertUint256Amount(reads.gasLimit, 'reads.gasLimit', { positive: true });
  const maxFeePerGasWei = assertUint256Amount(reads.maxFeePerGasWei, 'reads.maxFeePerGasWei', {
    positive: true,
  });
  const reserveWei = gasLimit * maxFeePerGasWei;

  const chainId = reads.chainId;
  if (chainId !== undefined && (!Number.isSafeInteger(chainId) || chainId <= 0)) {
    throw new ValidationError(`reads.chainId must be a positive integer, got ${String(chainId)}.`, {
      details: { chainId },
    });
  }
  const previewDecision = reads.previewDecision;
  if (
    previewDecision !== undefined &&
    (!Number.isSafeInteger(previewDecision) || previewDecision < 0 || previewDecision > 255)
  ) {
    throw new ValidationError(
      `reads.previewDecision must be a uint8 Decision code, got ${String(previewDecision)}.`,
      { details: { previewDecision } },
    );
  }
  const sponsorHasCode = optionalBool(reads.sponsorHasCode, 'reads.sponsorHasCode');
  const frozen = optionalBool(reads.frozen, 'reads.frozen');
  const targetAllowed = optionalBool(reads.targetAllowed, 'reads.targetAllowed');
  const lockedBalanceWei = optionalUint256(reads.lockedBalanceWei, 'reads.lockedBalanceWei');
  const registryCapWei = optionalUint256(reads.registryCapWei, 'reads.registryCapWei');
  const pendingExitWei = optionalUint256(reads.pendingExitWei, 'reads.pendingExitWei');
  const remainingBudgetWei = optionalUint256(reads.remainingBudgetWei, 'reads.remainingBudgetWei');

  const checks: NativeDoctorCheck[] = [];
  const add = (
    id: NativeDoctorCheckId,
    status: NativeDoctorCheckStatus,
    detail: string,
    fix?: string,
  ) => {
    checks.push(status === 'pass' || fix === undefined ? { id, status, detail } : { id, status, detail, fix });
  };

  add(
    'chain',
    chainId === undefined ? 'unknown' : chainId === PHAROS_ATLANTIC_CHAIN_ID ? 'pass' : 'fail',
    chainId === undefined
      ? 'chain id not read'
      : `chainId=${chainId} (Pharos Atlantic=${PHAROS_ATLANTIC_CHAIN_ID})`,
    'Point the RPC at Pharos Atlantic (688689); never sponsor against another chain.',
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
  add(
    'locked-balance',
    lockedBalanceWei === undefined ? 'unknown' : lockedBalanceWei >= reserveWei ? 'pass' : 'fail',
    lockedBalanceWei === undefined
      ? 'lockedBalanceOf not read'
      : `locked=${lockedBalanceWei} wei, reserve=${reserveWei} wei`,
    'Lock more PROS for the sponsor in SponsorRegistry, or lower gasLimit x maxFeePerGas.',
  );
  add(
    'registry-cap',
    registryCapWei === undefined ? 'unknown' : maxFeePerGasWei <= registryCapWei ? 'pass' : 'fail',
    registryCapWei === undefined
      ? 'maxGasPriceOf not read'
      : `maxFeePerGas=${maxFeePerGasWei} wei, registry cap=${registryCapWei} wei`,
    'Lower maxFeePerGas to at most the registry cap; above-cap fees are never sponsored.',
  );
  add(
    'vault-not-exiting',
    pendingExitWei === undefined ? 'unknown' : pendingExitWei === 0n ? 'pass' : 'fail',
    pendingExitWei === undefined
      ? 'pending-exit state not read'
      : pendingExitWei === 0n
        ? 'no pending vault exit'
        : `pending exit=${pendingExitWei} wei; sponsor is exiting and sponsors nothing new`,
    'Wait for the exit to claim and re-lock, or use a sponsor that is not exiting.',
  );
  add(
    'not-frozen',
    frozen === undefined ? 'unknown' : frozen ? 'fail' : 'pass',
    frozen === undefined ? 'frozen flag not read' : frozen ? 'sponsor is frozen' : 'sponsor not frozen',
    'Guardian/owner must unfreeze; do not retry until then.',
  );
  add(
    'sender-budget',
    remainingBudgetWei === undefined
      ? 'unknown'
      : remainingBudgetWei >= reserveWei
        ? 'pass'
        : 'fail',
    remainingBudgetWei === undefined
      ? 'remainingBudget(sender) not read'
      : `remaining=${remainingBudgetWei} wei, reserve=${reserveWei} wei`,
    'Owner grants sender budget (grantSenderBudget), or shrink the reserve. Zero grant = Decision 9 by design.',
  );
  add(
    'target-allowlist',
    targetAllowed === undefined ? 'unknown' : targetAllowed ? 'pass' : 'fail',
    targetAllowed === undefined
      ? 'allowlist state not read'
      : targetAllowed
        ? 'target passes the sponsor allowlist'
        : 'target not allowlisted',
    'Owner allowlists the target, or call an allowlisted app. Deny-by-default is intentional.',
  );
  add(
    'checkpayment-preview',
    previewDecision === undefined ? 'unknown' : previewDecision === 0 ? 'pass' : 'fail',
    previewDecision === undefined
      ? 'checkPayment preview not run'
      : `Decision ${previewDecision} (0=Approved; 8=GasLimitTooHigh; 9=InsufficientBudget; other codes are sponsor-local and reported verbatim)`,
    'Follow the named Decision: 8 -> lower gasLimit; 9 -> grant budget / shrink reserve; other codes stay uninterpreted.',
  );

  const overall: NativeDoctorOverall = checks.some((c) => c.status === 'fail')
    ? 'blocked'
    : checks.some((c) => c.status === 'unknown')
      ? 'unknown'
      : 'ready';
  const provenance = reads.provenance;
  return {
    overall,
    reserveWei,
    checks,
    provenance: {
      source: provenance === undefined ? 'supplied' : 'live-read',
      ...(provenance?.blockNumber === undefined ? {} : { blockNumber: provenance.blockNumber }),
      ...(provenance?.rpcHost === undefined ? {} : { rpcHost: provenance.rpcHost }),
    },
  };
}

/** Render a doctor report as plain text for terminals and logs. */
export function formatNativeDoctorReport(report: NativeDoctorReport): string {
  const lines = [
    `GasPass native doctor — READ-ONLY diagnosis, no transaction sent.`,
    `Verdict: ${report.overall}  reserve=${report.reserveWei} wei (gasLimit x maxFeePerGas, exact, no buffer)`,
    ...(report.provenance.blockNumber === undefined
      ? []
      : [`Read at block ${report.provenance.blockNumber}${report.provenance.rpcHost ? ` via ${report.provenance.rpcHost}` : ''} — point-in-time diagnosis, not a reservation.`]),
    '',
    ...report.checks.map(
      (c) => `[${c.status}] ${c.id}: ${c.detail}${c.fix === undefined ? '' : `\n  fix: ${c.fix}`}`,
    ),
    '',
    'A ready verdict is a point-in-time read; budget/lock can change before inclusion. Final approval is the protocol willPay at inclusion.',
  ];
  return lines.join('\n');
}

/** Arguments for the live read-only doctor fetch wrapper. */
export interface FetchNativeDoctorReadsArgs {
  /** viem public client; only read methods are called. */
  client: PublicClient;
  /** Native sponsor contract address. */
  sponsor: Address;
  /** Sender whose budget is checked. */
  sender: Address;
  /** Intended call target. */
  target: Address;
  /** Declared gas limit of the intended call. */
  gasLimit: bigint;
  /** Max fee per gas of the intended call, wei. */
  maxFeePerGasWei: bigint;
  /** Sender nonce for the preview; read from chain when omitted. */
  nonce?: bigint;
  /** Native value the call carries, wei (default 0; sender-funded). */
  valueWei?: bigint;
  /** Calldata for the preview call (default '0x'). */
  data?: Hex;
  /** Effective priority fee for the preview, wei (default 0). */
  effectivePriorityFeePerGasWei?: bigint;
  /** RPC host label recorded in provenance (host only, no credentials). */
  rpcHost?: string;
}

const NATIVE_SPONSOR_ABI = [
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
    type: 'function', name: 'remainingBudget', stateMutability: 'view',
    inputs: [{ name: 'sender', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function', name: 'frozen', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'senderFrozen', stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'targetAllowlistEnabled', stateMutability: 'view', inputs: [],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'targetAllowed', stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function', name: 'checkPayment', stateMutability: 'view',
    inputs: [{
      name: 'ctx', type: 'tuple',
      components: [
        { name: 'chainId', type: 'uint256' },
        { name: 'sender', type: 'address' },
        { name: 'nonce', type: 'uint64' },
        { name: 'gasLimit', type: 'uint64' },
        { name: 'maxFeePerGas', type: 'uint256' },
        { name: 'effectivePriorityFeePerGas', type: 'uint256' },
        {
          name: 'calls', type: 'tuple[]',
          components: [
            { name: 'to', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'data', type: 'bytes' },
          ],
        },
        { name: 'payerData', type: 'bytes' },
      ],
    }],
    outputs: [
      { name: 'decision', type: 'uint8' },
      { name: 'reserveWei', type: 'uint256' },
      { name: 'remainingWei', type: 'uint256' },
    ],
  },
] as const;

async function tryRead<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

/**
 * Fetch doctor reads live with view calls only. Any failed read stays
 * absent, so the diagnosis reports it `unknown` instead of guessing.
 */
export async function fetchNativeDoctorReads(
  args: FetchNativeDoctorReadsArgs,
): Promise<NativeDoctorReads> {
  assertNoUnknownKeys(args, 'fetchNativeDoctorReads args', [
    'client', 'sponsor', 'sender', 'target', 'gasLimit', 'maxFeePerGasWei',
    'nonce', 'valueWei', 'data', 'effectivePriorityFeePerGasWei', 'rpcHost',
  ]);
  const sponsor = assertNonZeroAddress(args.sponsor, 'args.sponsor');
  const sender = assertNonZeroAddress(args.sender, 'args.sender');
  const target = assertNonZeroAddress(args.target, 'args.target');
  const gasLimit = assertUint256Amount(args.gasLimit, 'args.gasLimit', { positive: true });
  const maxFeePerGasWei = assertUint256Amount(args.maxFeePerGasWei, 'args.maxFeePerGasWei', {
    positive: true,
  });
  const valueWei = args.valueWei === undefined
    ? 0n
    : assertUint256Amount(args.valueWei, 'args.valueWei');
  const priorityWei = args.effectivePriorityFeePerGasWei === undefined
    ? 0n
    : assertUint256Amount(
        args.effectivePriorityFeePerGasWei,
        'args.effectivePriorityFeePerGasWei',
      );
  const data = args.data === undefined ? ('0x' as Hex) : assertHex(args.data, 'args.data');
  const client = args.client;

  const [chainId, code, vault, remainingBudgetWei, frozen, senderFrozen, allowlistEnabled, allowed, blockNumber, nonce] =
    await Promise.all([
      tryRead(() => client.getChainId()),
      // viem returns undefined for a codeless address; normalize that
      // to '0x' so undefined here means only "read failed" (unknown).
      tryRead(async () => (await client.getCode({ address: sponsor })) ?? ('0x' as Hex)),
      tryRead(() =>
        client.readContract({ address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'vaultStatus' }),
      ),
      tryRead(() =>
        client.readContract({
          address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'remainingBudget', args: [sender],
        }),
      ),
      tryRead(() =>
        client.readContract({ address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'frozen' }),
      ),
      tryRead(() =>
        client.readContract({
          address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'senderFrozen', args: [sender],
        }),
      ),
      tryRead(() =>
        client.readContract({
          address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'targetAllowlistEnabled',
        }),
      ),
      tryRead(() =>
        client.readContract({
          address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'targetAllowed', args: [target],
        }),
      ),
      tryRead(() => client.getBlockNumber()),
      args.nonce === undefined
        ? tryRead(async () => BigInt(await client.getTransactionCount({ address: sender })))
        : Promise.resolve(assertUint256Amount(args.nonce, 'args.nonce')),
    ]);

  // Preview only when chain + nonce are actually known; inventing a
  // nonce could preview a replayed context and mislead the diagnosis.
  let previewDecision: number | undefined;
  if (chainId !== undefined && nonce !== undefined) {
    const preview = await tryRead(() =>
      client.readContract({
        address: sponsor,
        abi: NATIVE_SPONSOR_ABI,
        functionName: 'checkPayment',
        args: [{
          chainId: BigInt(chainId),
          sender,
          nonce,
          gasLimit,
          maxFeePerGas: maxFeePerGasWei,
          effectivePriorityFeePerGas: priorityWei,
          calls: [{ to: target, value: valueWei, data }],
          payerData: '0x',
        }],
      }),
    );
    if (preview !== undefined) previewDecision = Number(preview[0]);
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
        }),
    // A partial read never flatters: frozen=false needs both reads,
    // while either true settles it. Same for the allowlist pair.
    ...(frozen === true || senderFrozen === true
      ? { frozen: true }
      : frozen === false && senderFrozen === false
        ? { frozen: false }
        : {}),
    ...(remainingBudgetWei === undefined ? {} : { remainingBudgetWei }),
    ...(allowlistEnabled === false || allowed === true
      ? { targetAllowed: true }
      : allowlistEnabled === true && allowed === false
        ? { targetAllowed: false }
        : {}),
    ...(previewDecision === undefined ? {} : { previewDecision }),
    gasLimit,
    maxFeePerGasWei,
    provenance: {
      ...(blockNumber === undefined ? {} : { blockNumber }),
      ...(args.rpcHost === undefined ? {} : { rpcHost: args.rpcHost }),
    },
  };
}
