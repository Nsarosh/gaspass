/**
 * nativeDoctor.ts — read-only diagnosis for the native (type 0x53)
 * sponsored-transaction rail.
 *
 * `diagnoseNativeSponsorship` is pure: it evaluates supplied reads and
 * names the exact knob that blocks sponsorship. `fetchNativeDoctorReads`
 * is the thin live wrapper — `eth_chainId` / `eth_getCode` / `eth_call`
 * view reads only, every state read pinned to one fetched block
 * number so a verdict never mixes state from two blocks. No signing,
 * no transaction, no quota consumed.
 *
 * Honesty rules, same as the rest of the SDK: a missing or failed read
 * is `unknown`, never an assumed pass. The locked-balance check is a
 * `warn`, never a silent `pass`, when the lock covers the reserve
 * but no water level was supplied: the registry interface exposes no
 * water-level getter, so it is never guessed or hardcoded here.
 * Callers who know it supply `waterLevelWei`; then the check passes
 * only when the lock stays above that level and fails otherwise. A `warn` alone does not change the overall
 * verdict (it neither blocks nor makes it `unknown`); it stays
 * visible in the checks and formatted report. `ready` is a point-in-time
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
  MAX_TIMER_TIMEOUT_MS,
  MAX_UINT256,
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
  /**
   * SponsorRegistry water level for the sponsor's registry cap, wei:
   * the locked balance must stay above it. Caller-supplied only — no
   * evidenced registry/sponsor view exposes it, and this SDK does not
   * hardcode a cap-dependent figure. Absent = not checked (`warn`,
   * never a silent pass); supplied and not exceeded = `fail`.
   */
  waterLevelWei?: bigint;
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
  /**
   * `checkPayment` preview reserve, wei. Parity-checked against the
   * exact `gasLimit * maxFeePerGasWei` reserve: a sponsor/RPC that
   * approves (Decision 0) while reporting a different reserve is
   * inconsistent and blocks, never ready. Absent = parity not
   * checked (`warn` on an approval, never a silent pass).
   */
  previewReserveWei?: bigint;
  /**
   * `checkPayment` preview remaining sender budget, wei (the
   * sponsor's `_senders[sender].remaining` at preview time).
   * Parity-checked against `remainingBudgetWei` when both are
   * supplied — same sender, same pinned block, so they must agree.
   */
  previewRemainingWei?: bigint;
  /** Declared gas limit of the intended sponsored call. */
  gasLimit: bigint;
  /** Max fee per gas of the intended sponsored call, wei. */
  maxFeePerGasWei: bigint;
  /** Provenance of the reads, when known. */
  provenance?: { blockNumber?: bigint; rpcHost?: string };
}

/** One named doctor check outcome. */
export type NativeDoctorCheckStatus = 'pass' | 'warn' | 'fail' | 'unknown';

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

/**
 * A single named doctor check with remediation when not passing.
 * `warning` is additive and optional: a structured caveat (today: an
 * unchecked registry water level) beside the status.
 */
export interface NativeDoctorCheck {
  id: NativeDoctorCheckId;
  status: NativeDoctorCheckStatus;
  detail: string;
  fix?: string;
  warning?: string;
}

/** Overall doctor verdict: any fail blocks, any unknown stays unknown; a warn alone leaves the verdict ready. */
export type NativeDoctorOverall = 'ready' | 'blocked' | 'unknown';

/** Doctor report: verdict, exact reserve, named checks, provenance. */
export interface NativeDoctorReport {
  overall: NativeDoctorOverall;
  /** Exact reserve `gasLimit * maxFeePerGasWei`, no buffer. */
  reserveWei: bigint;
  checks: NativeDoctorCheck[];
  provenance: { source: 'live-read' | 'supplied'; blockNumber?: bigint; rpcHost?: string };
}

/** checkPayment ctx declares gasLimit/nonce as uint64 (ISponsor). */
const MAX_UINT64 = (1n << 64n) - 1n;

function assertGasLimitUint64(value: bigint, name: string): bigint {
  if (value > MAX_UINT64) {
    throw new ValidationError(
      `${name} exceeds uint64 (${value}); the native checkPayment context cannot declare it, so no reserve/preview from it is meaningful.`,
      { details: { [name]: value.toString() } },
    );
  }
  return value;
}

const READ_KEYS = [
  'chainId', 'sponsorHasCode', 'lockedBalanceWei', 'registryCapWei',
  'waterLevelWei', 'pendingExitWei', 'frozen', 'remainingBudgetWei', 'targetAllowed',
  'previewDecision', 'previewReserveWei', 'previewRemainingWei',
  'gasLimit', 'maxFeePerGasWei', 'provenance',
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
 * Validate an RPC host label: host (or [IPv6]) with an optional port,
 * and nothing else. A full URL here would carry userinfo/path/query
 * credentials straight into reports and logs (A-Z S1), so anything
 * with a scheme, `@`, `/`, `?`, `#`, or whitespace is refused — the
 * value itself is never echoed in the error.
 */
function assertRpcHost(value: unknown, name: string): string {
  const match =
    typeof value === 'string' && value.length <= 255
      ? /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(value)
      : null;
  if (match === null || (match[2] !== undefined && Number(match[2]) > 65_535)) {
    throw new ValidationError(
      `${name} must be a bare host[:port] label (no scheme, credentials, path, or query).`,
    );
  }
  return value as string;
}

function assertProvenance(
  value: NativeDoctorReads['provenance'],
): { blockNumber?: bigint; rpcHost?: string } | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('reads.provenance must be an object { blockNumber?, rpcHost? }.');
  }
  assertNoUnknownKeys(value, 'reads.provenance', ['blockNumber', 'rpcHost']);
  return {
    ...(value.blockNumber === undefined
      ? {}
      : { blockNumber: assertUint256Amount(value.blockNumber, 'reads.provenance.blockNumber') }),
    ...(value.rpcHost === undefined
      ? {}
      : { rpcHost: assertRpcHost(value.rpcHost, 'reads.provenance.rpcHost') }),
  };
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
  const gasLimit = assertGasLimitUint64(
    assertUint256Amount(reads.gasLimit, 'reads.gasLimit', { positive: true }),
    'reads.gasLimit',
  );
  const maxFeePerGasWei = assertUint256Amount(reads.maxFeePerGasWei, 'reads.maxFeePerGasWei', {
    positive: true,
  });
  const reserveWei = gasLimit * maxFeePerGasWei;

  const chainId = reads.chainId;
  if (chainId !== undefined && (!Number.isSafeInteger(chainId) || chainId <= 0)) {
    throw new ValidationError(`reads.chainId must be a positive integer, got ${typeof chainId === 'number' ? String(chainId) : typeof chainId}.`, {
      details: { chainId },
    });
  }
  const previewDecision = reads.previewDecision;
  if (
    previewDecision !== undefined &&
    (!Number.isSafeInteger(previewDecision) || previewDecision < 0 || previewDecision > 255)
  ) {
    throw new ValidationError(
      `reads.previewDecision must be a uint8 Decision code, got ${typeof previewDecision === 'number' ? String(previewDecision) : typeof previewDecision}.`,
      { details: { previewDecision } },
    );
  }
  const sponsorHasCode = optionalBool(reads.sponsorHasCode, 'reads.sponsorHasCode');
  const frozen = optionalBool(reads.frozen, 'reads.frozen');
  const targetAllowed = optionalBool(reads.targetAllowed, 'reads.targetAllowed');
  const lockedBalanceWei = optionalUint256(reads.lockedBalanceWei, 'reads.lockedBalanceWei');
  const registryCapWei = optionalUint256(reads.registryCapWei, 'reads.registryCapWei');
  const waterLevelWei = optionalUint256(reads.waterLevelWei, 'reads.waterLevelWei');
  const pendingExitWei = optionalUint256(reads.pendingExitWei, 'reads.pendingExitWei');
  const remainingBudgetWei = optionalUint256(reads.remainingBudgetWei, 'reads.remainingBudgetWei');
  const previewReserveWei = optionalUint256(reads.previewReserveWei, 'reads.previewReserveWei');
  const previewRemainingWei = optionalUint256(reads.previewRemainingWei, 'reads.previewRemainingWei');

  const checks: NativeDoctorCheck[] = [];
  const add = (
    id: NativeDoctorCheckId,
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
  // Locked balance has two floors: this call's exact reserve and the
  // SponsorRegistry water level for the sponsor's registry cap (lock
  // must stay above it). No evidenced view exposes the water level:
  // absent `waterLevelWei` = `warn` + explicit warning, never a
  // silent pass; supplied and not exceeded (equal included) = fail.
  const waterLevelWarning =
    lockedBalanceWei === undefined || waterLevelWei !== undefined
      ? undefined
      : 'water level unknown/not checked: SponsorRegistry exposes no water-level view, so ' +
        'locked >= reserve alone does not prove the lock stays above the registry water level' +
        (registryCapWei === undefined
          ? ' for the sponsor registry cap'
          : ` for registry cap=${registryCapWei} wei`) +
        '; keep the lock above that cap\'s water level, or supply waterLevelWei to verify it.';
  add(
    'locked-balance',
    lockedBalanceWei === undefined
      ? 'unknown'
      : lockedBalanceWei < reserveWei ||
          (waterLevelWei !== undefined && lockedBalanceWei <= waterLevelWei)
        ? 'fail'
        : waterLevelWei === undefined
          ? 'warn'
          : 'pass',
    lockedBalanceWei === undefined
      ? 'lockedBalanceOf not read; registry water level not checked (no water-level getter in the registry interface)'
      : `locked=${lockedBalanceWei} wei, reserve=${reserveWei} wei` +
        (waterLevelWei === undefined
          ? `; registry water level not checked (no water-level getter in the registry interface)${registryCapWei === undefined ? '' : ` — the lock must also stay above the registry water level for registry cap=${registryCapWei} wei`}`
          : `, waterLevel=${waterLevelWei} wei` +
            (lockedBalanceWei > waterLevelWei
              ? ' (locked above water level)'
              : '; locked is not above the registry water level')),
    waterLevelWei !== undefined &&
      lockedBalanceWei !== undefined &&
      lockedBalanceWei >= reserveWei &&
      lockedBalanceWei <= waterLevelWei
      ? 'Lock more PROS for the sponsor in SponsorRegistry so locked stays above the water level for its registry cap; raising the cap raises the water level, so set the cap before locking.'
      : lockedBalanceWei !== undefined && lockedBalanceWei >= reserveWei
        ? 'Confirm with the registry/organizer that the locked balance stays above the registry water level for its cap, or supply waterLevelWei; this doctor cannot read that level.'
        : 'Lock more PROS for the sponsor in SponsorRegistry, or lower gasLimit x maxFeePerGas.',
    waterLevelWarning,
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
  // Preview parity: checkPayment returns (decision, reserveWei,
  // remainingWei), and the contract sets reserveWei =
  // previewReserve(gasLimit, maxFeePerGas) and remainingWei =
  // _senders[sender].remaining. A Decision 0 whose reserve
  // disagrees with the exact gasLimit x maxFeePerGas, or whose
  // remaining disagrees with the remainingBudget read at the same
  // pinned block, is a sponsor/RPC inconsistency — blocked, never
  // ready. Parity fields absent on an approval is `warn` (not
  // checked), mirroring the water-level rule; the live fetch always
  // supplies both from the same tuple.
  const previewReserveMismatch =
    previewReserveWei !== undefined && previewReserveWei !== reserveWei;
  const previewRemainingMismatch =
    previewRemainingWei !== undefined &&
    remainingBudgetWei !== undefined &&
    previewRemainingWei !== remainingBudgetWei;
  const previewParityMismatch = previewReserveMismatch || previewRemainingMismatch;
  const previewParityUnchecked =
    previewDecision === 0 &&
    !previewParityMismatch &&
    (previewReserveWei === undefined ||
      previewRemainingWei === undefined ||
      remainingBudgetWei === undefined);
  add(
    'checkpayment-preview',
    previewDecision === undefined
      ? 'unknown'
      : previewParityMismatch || previewDecision !== 0
        ? 'fail'
        : previewParityUnchecked
          ? 'warn'
          : 'pass',
    previewDecision === undefined
      ? 'checkPayment preview not run'
      : `Decision ${previewDecision} (0=Approved; 8=GasLimitTooHigh; 9=InsufficientBudget; other codes are sponsor-local and reported verbatim)` +
        (previewReserveWei === undefined
          ? '; preview reserve not supplied — reserve parity not checked'
          : `; preview reserve=${previewReserveWei} wei vs exact reserve=${reserveWei} wei${previewReserveMismatch ? ' — MISMATCH' : ' (parity holds)'}`) +
        (previewRemainingWei === undefined
          ? '; preview remaining not supplied — remaining parity not checked'
          : remainingBudgetWei === undefined
            ? `; preview remaining=${previewRemainingWei} wei, remainingBudget not read — remaining parity not checked`
            : `; preview remaining=${previewRemainingWei} wei vs remainingBudget=${remainingBudgetWei} wei${previewRemainingMismatch ? ' — MISMATCH' : ' (parity holds)'}`),
    previewParityMismatch
      ? 'Do not trust this sponsor/RPC verdict: checkPayment reserve/remaining disagrees with the exact reserve / remainingBudget at the same block. Re-read pinned to one block, confirm the sponsor address and code, and treat sponsorship as blocked until parity holds.'
      : previewParityUnchecked
        ? 'Supply previewReserveWei and previewRemainingWei from the checkPayment tuple (fetchNativeDoctorReads does) so approval parity is checked, not assumed.'
        : 'Follow the named Decision: 8 -> lower gasLimit; 9 -> grant budget / shrink reserve; other codes stay uninterpreted.',
    previewParityUnchecked
      ? 'preview parity not checked: checkPayment reserve/remaining were not supplied, so Decision 0 was not cross-checked against the exact reserve and remainingBudget.'
      : undefined,
  );

  const overall: NativeDoctorOverall = checks.some((c) => c.status === 'fail')
    ? 'blocked'
    : checks.some((c) => c.status === 'unknown')
      ? 'unknown'
      : 'ready';
  const provenance = assertProvenance(reads.provenance);
  return {
    overall,
    reserveWei,
    checks,
    provenance: {
      // `live-read` is earned by a pinned block number, not by the
      // mere presence of a provenance object: an empty/host-only
      // provenance is caller-supplied labelling (A-Z S1).
      source: provenance?.blockNumber === undefined ? 'supplied' : 'live-read',
      ...(provenance?.blockNumber === undefined ? {} : { blockNumber: provenance.blockNumber }),
      ...(provenance?.rpcHost === undefined ? {} : { rpcHost: provenance.rpcHost }),
    },
  };
}

/** Render a doctor report as plain text for terminals and logs. */
export function formatNativeDoctorReport(report: NativeDoctorReport): string {
  // Tamper guard (bug-hunt integration 2026-12-16), same discipline
  // as the other format* renderers: refuse an invented overall
  // verdict, unknown check statuses, and any overall that
  // contradicts its own checks (fail -> blocked, unknown ->
  // unknown, otherwise ready).
  if (
    report === null || typeof report !== 'object' ||
    !['ready', 'blocked', 'unknown'].includes(report.overall) ||
    typeof report.reserveWei !== 'bigint' || report.reserveWei < 0n ||
    // Reserve bound (A-Z round 2): diagnoseNativeSponsorship
    // derives reserveWei = gasLimit (<= uint64) x maxFeePerGasWei
    // (<= uint256), so a validly diagnosed report can carry a
    // reserve above uint256 — capping it at uint256 made this
    // formatter reject the doctor's own output (the JSON path
    // rendered it fine). The producer's exact derived bound
    // still refuses a tampered larger reserve; such a reserve
    // simply exceeds every uint256 lock/budget read, so the
    // checks already fail closed on it.
    report.reserveWei > MAX_UINT64 * MAX_UINT256 ||
    report.provenance === null || typeof report.provenance !== 'object' ||
    !Array.isArray(report.checks) ||
    // Empty-checks / rendered-field guard (A-Z S1): checks: []
    // derived 'ready' from no evidence at all, and id/detail/
    // warning/fix/provenance rendered verbatim (newline forging).
    report.checks.length === 0 || report.checks.length > 64 ||
    !['live-read', 'supplied'].includes(report.provenance.source) ||
    // Provenance consistency (bug-hunt round 2): 'live-read' is
    // earned by a pinned block number; claiming it without one (or
    // 'supplied' with one) is a forged provenance label. rpcHost
    // must be a bare host — userinfo@host rendered credentials.
    (report.provenance.source === 'live-read') !==
      (report.provenance.blockNumber !== undefined) ||
    (report.provenance.blockNumber !== undefined &&
      (typeof report.provenance.blockNumber !== 'bigint' ||
        report.provenance.blockNumber < 0n ||
        report.provenance.blockNumber > MAX_UINT256)) ||
    (report.provenance.rpcHost !== undefined &&
      (typeof report.provenance.rpcHost !== 'string' ||
        report.provenance.rpcHost.length > 255 ||
        /[\u0000-\u001f\u007f\s/@?#]/.test(report.provenance.rpcHost) ||
        report.provenance.rpcHost.includes('://'))) ||
    report.checks.some(
      (c) =>
        c === null || typeof c !== 'object' ||
        !['pass', 'warn', 'fail', 'unknown'].includes(c.status) ||
        typeof c.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(c.id) ||
        typeof c.detail !== 'string' || c.detail.length > 4096 ||
        /[\u0000-\u001f\u007f]/.test(c.detail) ||
        (c.warning !== undefined &&
          (typeof c.warning !== 'string' || c.warning.length > 4096 ||
            /[\u0000-\u001f\u007f]/.test(c.warning))) ||
        (c.fix !== undefined &&
          (typeof c.fix !== 'string' || c.fix.length > 4096 ||
            /[\u0000-\u001f\u007f]/.test(c.fix))),
    )
  ) {
    throw new ValidationError('formatNativeDoctorReport expects a well-formed report; refusing to render it.');
  }
  // Duplicate check ids (bug-hunt round 2): the builder emits each
  // check once; a duplicated id let a forged report bury a fail
  // under repeated passes with the same name.
  if (new Set(report.checks.map((c) => c.id)).size !== report.checks.length) {
    throw new ValidationError('formatNativeDoctorReport expects a well-formed report; refusing to render it.');
  }
  const derivedOverall = report.checks.some((c) => c.status === 'fail')
    ? 'blocked'
    : report.checks.some((c) => c.status === 'unknown')
      ? 'unknown'
      : 'ready';
  if (report.overall !== derivedOverall) {
    throw new ValidationError(
      `doctor overall '${report.overall}' contradicts its checks (derived '${derivedOverall}'); refusing to render it.`,
    );
  }
  const lines = [
    `GasPass native doctor — READ-ONLY diagnosis, no transaction sent.`,
    `Verdict: ${report.overall}  reserve=${report.reserveWei} wei (gasLimit x maxFeePerGas, exact, no buffer)`,
    ...(report.provenance.blockNumber === undefined
      ? []
      : [`Read at block ${report.provenance.blockNumber}${report.provenance.rpcHost ? ` via ${report.provenance.rpcHost}` : ''} — point-in-time diagnosis, not a reservation.`]),
    '',
    ...report.checks.map(
      (c) =>
        `[${c.status}] ${c.id}: ${c.detail}` +
        (c.warning === undefined ? '' : `\n  warning: ${c.warning}`) +
        (c.fix === undefined ? '' : `\n  fix: ${c.fix}`),
    ),
    '',
    'A warn check is not a silent pass: it names what was not checked and does not by itself change the verdict. A ready verdict is a point-in-time read; budget/lock can change before inclusion. Final approval is the protocol willPay at inclusion.',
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
  /**
   * Caller-known SponsorRegistry water level for the sponsor's
   * registry cap, wei, passed through to the returned reads. The
   * registry exposes no water-level view to fetch it from; omit it
   * and the diagnosis warns that the water level was not checked.
   */
  waterLevelWei?: bigint;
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
  /**
   * Total budget for the live reads, ms (default 30_000, max
   * 2_147_483_647). A read that outlives the budget stays absent, so
   * the diagnosis reports it `unknown` instead of hanging forever on
   * a stuck RPC. The underlying request is not cancelled — viem read
   * calls take no AbortSignal here — only the wait is bounded.
   */
  timeoutMs?: number;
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

/**
 * One bounded read: a throw, a malformed shape (checked by the
 * caller-supplied `accept` guard), or outliving the shared deadline
 * all mean the read stays absent (`unknown`), never a guessed pass
 * and never an exception escaping the fetch wrapper (A-Z S1).
 */
async function tryRead<T>(
  deadlineMs: number,
  read: () => Promise<unknown>,
  accept: (value: unknown) => T | undefined,
): Promise<T | undefined> {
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
}

const isUint256 = (value: unknown): value is bigint =>
  typeof value === 'bigint' && value >= 0n && value <= MAX_UINT256;
const asUint256 = (value: unknown): bigint | undefined =>
  isUint256(value) ? value : undefined;
const asBool = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

/**
 * Fetch doctor reads live with view calls only. Every state read is
 * pinned to one block number (fetched first): unpinned reads could
 * straddle a block boundary and combine, say, a pre-freeze budget
 * with a post-freeze lock into a `ready` that was true at no single
 * block (A-Z S1). If the block number itself cannot be read, state
 * reads are skipped entirely and diagnose `unknown` — fail closed,
 * never mixed-state. Any failed/malformed/timed-out read likewise
 * stays absent.
 */
export async function fetchNativeDoctorReads(
  args: FetchNativeDoctorReadsArgs,
): Promise<NativeDoctorReads> {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new ValidationError('fetchNativeDoctorReads args must be an object.');
  }
  assertNoUnknownKeys(args, 'fetchNativeDoctorReads args', [
    'client', 'sponsor', 'sender', 'target', 'gasLimit', 'maxFeePerGasWei',
    'waterLevelWei', 'nonce', 'valueWei', 'data', 'effectivePriorityFeePerGasWei', 'rpcHost',
    'timeoutMs',
  ]);
  const sponsor = assertNonZeroAddress(args.sponsor, 'args.sponsor');
  const sender = assertNonZeroAddress(args.sender, 'args.sender');
  const target = assertNonZeroAddress(args.target, 'args.target');
  const gasLimit = assertGasLimitUint64(
    assertUint256Amount(args.gasLimit, 'args.gasLimit', { positive: true }),
    'args.gasLimit',
  );
  const maxFeePerGasWei = assertUint256Amount(args.maxFeePerGasWei, 'args.maxFeePerGasWei', {
    positive: true,
  });
  const waterLevelWei = optionalUint256(args.waterLevelWei, 'args.waterLevelWei');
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
  const rpcHost = args.rpcHost === undefined ? undefined : assertRpcHost(args.rpcHost, 'args.rpcHost');
  const timeoutMs = args.timeoutMs === undefined ? 30_000 : args.timeoutMs;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMER_TIMEOUT_MS) {
    throw new ValidationError(
      `args.timeoutMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof timeoutMs === 'number' ? String(timeoutMs) : typeof timeoutMs}.`,
    );
  }
  // uint64 (bughunt-s1): a wider nonce was accepted, then viem's
  // encoder threw inside tryRead and the preview silently vanished
  // to unknown instead of naming the malformed input.
  const suppliedNonce =
    args.nonce === undefined
      ? undefined
      : assertGasLimitUint64(assertUint256Amount(args.nonce, 'args.nonce'), 'args.nonce');
  const client = args.client;
  const deadlineMs = Date.now() + timeoutMs;

  // Pin first. Chain id is not block state, so it rides along; every
  // state read below waits for the block number and is pinned to it.
  const [chainId, blockNumber] = await Promise.all([
    tryRead(deadlineMs, () => client.getChainId(), (value) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined,
    ),
    tryRead(deadlineMs, () => client.getBlockNumber(), asUint256),
  ]);

  let code: Hex | undefined;
  let vault: readonly [bigint, bigint, bigint] | undefined;
  let remainingBudgetWei: bigint | undefined;
  let frozen: boolean | undefined;
  let senderFrozen: boolean | undefined;
  let allowlistEnabled: boolean | undefined;
  let allowed: boolean | undefined;
  let nonce = suppliedNonce;
  let preview: readonly [number, bigint, bigint] | undefined;

  if (blockNumber !== undefined) {
    [code, vault, remainingBudgetWei, frozen, senderFrozen, allowlistEnabled, allowed, nonce] =
      await Promise.all([
        // viem returns undefined for a codeless address; normalize that
        // to '0x' so undefined here means only "read failed" (unknown).
        // Malformed (non-hex / odd-length) code is unknown, not code.
        tryRead(
          deadlineMs,
          async () => (await client.getCode({ address: sponsor, blockNumber })) ?? ('0x' as Hex),
          (value) =>
            typeof value === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(value)
              ? (value as Hex)
              : undefined,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'vaultStatus', blockNumber,
            }),
          (value) =>
            Array.isArray(value) && value.length === 5 && value.every(isUint256)
              ? ([value[0], value[1], value[2]] as unknown as readonly [bigint, bigint, bigint])
              : undefined,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'remainingBudget',
              args: [sender], blockNumber,
            }),
          asUint256,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'frozen', blockNumber,
            }),
          asBool,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'senderFrozen',
              args: [sender], blockNumber,
            }),
          asBool,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI,
              functionName: 'targetAllowlistEnabled', blockNumber,
            }),
          asBool,
        ),
        tryRead(
          deadlineMs,
          () =>
            client.readContract({
              address: sponsor, abi: NATIVE_SPONSOR_ABI, functionName: 'targetAllowed',
              args: [target], blockNumber,
            }),
          asBool,
        ),
        suppliedNonce !== undefined
          ? Promise.resolve(suppliedNonce)
          : tryRead(
              deadlineMs,
              () => client.getTransactionCount({ address: sender, blockNumber }),
              (value) =>
                typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
                  ? BigInt(value)
                  : undefined,
            ),
      ]);

    // Preview only when chain + nonce are actually known, at the same
    // pinned block; inventing a nonce could preview a replayed
    // context and mislead the diagnosis.
    const previewNonce = nonce;
    if (chainId !== undefined && previewNonce !== undefined) {
      preview = await tryRead(
        deadlineMs,
        () =>
          client.readContract({
            address: sponsor,
            abi: NATIVE_SPONSOR_ABI,
            functionName: 'checkPayment',
            blockNumber,
            args: [{
              chainId: BigInt(chainId),
              sender,
              nonce: previewNonce,
              gasLimit,
              maxFeePerGas: maxFeePerGasWei,
              effectivePriorityFeePerGas: priorityWei,
              calls: [{ to: target, value: valueWei, data }],
              payerData: '0x',
            }],
          }),
        (value) =>
          Array.isArray(value) &&
          value.length === 3 &&
          typeof value[0] === 'number' &&
          Number.isSafeInteger(value[0]) &&
          value[0] >= 0 &&
          value[0] <= 255 &&
          isUint256(value[1]) &&
          isUint256(value[2])
            ? ([value[0], value[1], value[2]] as unknown as readonly [number, bigint, bigint])
            : undefined,
      );
    }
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
    ...(preview === undefined
      ? {}
      : {
          previewDecision: preview[0],
          previewReserveWei: preview[1],
          previewRemainingWei: preview[2],
        }),
    ...(waterLevelWei === undefined ? {} : { waterLevelWei }),
    gasLimit,
    maxFeePerGasWei,
    provenance: {
      ...(blockNumber === undefined ? {} : { blockNumber }),
      ...(rpcHost === undefined ? {} : { rpcHost }),
    },
  };
}
