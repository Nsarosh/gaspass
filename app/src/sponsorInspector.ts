/**
 * sponsorInspector.ts — Sponsor Inspector core (Sergeant 2).
 *
 * One question, answered from live read-only RPC at one pinned block:
 * "If this sender sent this call through this native sponsor right
 * now, would sponsorship be approved — and if not, exactly which
 * named rule declines it?"
 *
 * Design (own implementation):
 * - Plain JSON-RPC `eth_chainId` / `eth_blockNumber` / `eth_getCode` /
 *   `eth_getTransactionCount` / `eth_call` view reads only. No wallet,
 *   no signing, no transaction, no quota consumed. The handful of
 *   view selectors below are the sponsor's public read surface
 *   (vaultStatus / remainingBudget / frozen / senderFrozen /
 *   targetAllowlistEnabled / targetAllowed / checkPayment), encoded
 *   and decoded by hand so this lazy chunk carries no chain library.
 * - Every state read is pinned to one fetched block number, so a
 *   verdict never mixes state from two blocks. If the block number
 *   itself cannot be read, no state read is attempted and the
 *   verdict is UNKNOWN — fail closed, never fake data.
 * - A missing, malformed, reverted, or timed-out read stays absent
 *   and its check reports UNKNOWN. Any failed check makes the
 *   verdict BLOCKED with the named decline; any unknown check (and
 *   no failure) makes it UNKNOWN; READY requires every check to
 *   pass, except the locked-balance water level, which no registry
 *   view exposes — that stays a visible WARN, never a silent pass.
 * - Decision codes 0/8/9 are the observed parity codes; 1/2/3/4/6/7
 *   are GasPass-local extensions and are labelled local. Any other
 *   code is reported verbatim with no invented meaning.
 */

import { readBoundedJson, type BoundedBodyResponse } from './boundedBody.ts';

export const INSPECTOR_CHAIN_ID = 688689;
/** Cap on one JSON-RPC response body (eth_getCode is the largest
 * legitimate reply; anything near this is a broken/hostile RPC). */
export const INSPECTOR_MAX_RPC_RESPONSE_BYTES = 1_000_000;

export interface InspectorInput {
  sponsor: string;
  sender: string;
  target: string;
  gasLimit: bigint;
  maxFeeWei: bigint;
}

export interface InspectorReads {
  chainId?: number;
  blockNumber?: bigint;
  hasCode?: boolean;
  lockedWei?: bigint;
  capWei?: bigint;
  pendingExitWei?: bigint;
  frozen?: boolean;
  senderFrozen?: boolean;
  allowlistEnabled?: boolean;
  targetAllowed?: boolean;
  remainingWei?: bigint;
  nonce?: bigint;
  preview?: { decision: number; reserveWei: bigint; remainingWei: bigint };
}

export type InspectorCheckStatus = 'pass' | 'fail' | 'warn' | 'unknown';

export interface InspectorCheck {
  id: string;
  label: string;
  status: InspectorCheckStatus;
  detail: string;
}

export interface InspectorVerdict {
  overall: 'READY' | 'BLOCKED' | 'UNKNOWN';
  reserveWei: bigint;
  checks: InspectorCheck[];
  /** Named decline when the preview (or a blocking check) declines. */
  decline: string | null;
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function isInspectorAddress(value: string): boolean {
  const v = value.trim();
  return ADDRESS_RE.test(v) && v.toLowerCase() !== ZERO_ADDRESS;
}

/** Exact decimal gwei -> wei. Null when malformed or over-precise. */
export function parseGweiToWei(raw: string): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d{1,9})?$/.test(v)) return null;
  const [whole, frac = ''] = v.split('.');
  const wei = BigInt(whole) * 1_000_000_000n + BigInt(frac.padEnd(9, '0') || '0');
  return wei > 0n ? wei : null;
}

/** Positive decimal gas limit within uint64. Null when malformed. */
export function parseGasLimit(raw: string): bigint | null {
  const v = raw.trim().replace(/_/g, '');
  if (!/^\d+$/.test(v)) return null;
  const n = BigInt(v);
  return n > 0n && n <= (1n << 64n) - 1n ? n : null;
}

/** Exact PROS decimal for a wei amount (no rounding, zeros trimmed). */
export function formatProsExact(wei: bigint): string {
  const sign = wei < 0n ? '-' : '';
  const abs = wei < 0n ? -wei : wei;
  const whole = abs / 1_000_000_000_000_000_000n;
  const frac = (abs % 1_000_000_000_000_000_000n)
    .toString()
    .padStart(18, '0')
    .replace(/0+$/, '');
  return `${sign}${whole.toString()}${frac ? `.${frac}` : ''} PROS`;
}

/** Exact gwei decimal for a per-gas wei amount (cap / fee display). */
export function formatGweiExact(wei: bigint): string {
  const whole = wei / 1_000_000_000n;
  const frac = (wei % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return `${whole.toString()}${frac ? `.${frac}` : ''} gwei`;
}

/** Named checkPayment Decision codes; local codes labelled local. */
export function decisionName(code: number): string {
  switch (code) {
    case 0: return 'Approved';
    case 1: return 'Frozen (GasPass-local)';
    case 2: return 'TargetNotAllowed (GasPass-local)';
    case 3: return 'SelectorCapExceeded (GasPass-local)';
    case 4: return 'PerTxCapExceeded (GasPass-local)';
    case 6: return 'InvalidRequest (GasPass-local)';
    case 7: return 'NonceAlreadyConsumed (GasPass-local)';
    case 8: return 'GasLimitTooHigh';
    case 9: return 'InsufficientBudget';
    default: return `Decision ${code} (unrecognised — reported verbatim, meaning UNKNOWN)`;
  }
}

/** Evaluate pinned reads into a verdict. Pure; absent reads = UNKNOWN. */
export function evaluateInspector(
  reads: InspectorReads,
  input: InspectorInput,
): InspectorVerdict {
  const reserveWei = input.gasLimit * input.maxFeeWei;
  const checks: InspectorCheck[] = [];
  const add = (id: string, label: string, status: InspectorCheckStatus, detail: string) =>
    checks.push({ id, label, status, detail });

  add(
    'chain', 'Chain',
    reads.chainId === undefined ? 'unknown' : reads.chainId === INSPECTOR_CHAIN_ID ? 'pass' : 'fail',
    reads.chainId === undefined
      ? 'chain id not read — RPC unreachable or malformed reply'
      : `chainId ${reads.chainId} (Pharos Atlantic is ${INSPECTOR_CHAIN_ID})`,
  );
  add(
    'code', 'Sponsor contract',
    reads.hasCode === undefined ? 'unknown' : reads.hasCode ? 'pass' : 'fail',
    reads.hasCode === undefined
      ? 'code presence at the sponsor address not read'
      : reads.hasCode
        ? 'contract code exists at the sponsor address'
        : 'no code at this address — a codeless address can never sponsor',
  );
  add(
    'locked', 'Locked balance covers reserve',
    reads.lockedWei === undefined ? 'unknown' : reads.lockedWei < reserveWei ? 'fail' : 'warn',
    reads.lockedWei === undefined
      ? 'vaultStatus() not read (RPC failure, or this sponsor exposes no such view)'
      : reads.lockedWei < reserveWei
        ? `locked ${formatProsExact(reads.lockedWei)} is below the ${formatProsExact(reserveWei)} reserve`
        : `locked ${formatProsExact(reads.lockedWei)} covers the ${formatProsExact(reserveWei)} reserve; registry water level not checked — no view exposes it, so this is a warning, not a pass`,
  );
  add(
    'cap', 'Fee within registry cap',
    reads.capWei === undefined ? 'unknown' : input.maxFeeWei <= reads.capWei ? 'pass' : 'fail',
    reads.capWei === undefined
      ? 'registry cap not read'
      : `maxFee ${formatGweiExact(input.maxFeeWei)} vs registry cap ${formatGweiExact(reads.capWei)}`,
  );
  add(
    'exit', 'Vault not exiting',
    reads.pendingExitWei === undefined ? 'unknown' : reads.pendingExitWei === 0n ? 'pass' : 'fail',
    reads.pendingExitWei === undefined
      ? 'pending-exit state not read'
      : reads.pendingExitWei === 0n
        ? 'no pending vault exit'
        : `pending exit ${formatProsExact(reads.pendingExitWei)} — an exiting sponsor sponsors nothing new`,
  );
  const frozenKnown = reads.frozen !== undefined && reads.senderFrozen !== undefined;
  const anyFrozen = reads.frozen === true || reads.senderFrozen === true;
  add(
    'frozen', 'Not frozen',
    anyFrozen ? 'fail' : frozenKnown ? 'pass' : 'unknown',
    anyFrozen
      ? reads.frozen
        ? 'sponsor is globally frozen'
        : 'this sender is frozen on the sponsor'
      : frozenKnown
        ? 'neither the sponsor nor this sender is frozen'
        : 'freeze flags not fully read',
  );
  add(
    'budget', 'Sender budget covers reserve',
    reads.remainingWei === undefined ? 'unknown' : reads.remainingWei >= reserveWei ? 'pass' : 'fail',
    reads.remainingWei === undefined
      ? 'remainingBudget(sender) not read'
      : reads.remainingWei >= reserveWei
        ? `remaining ${formatProsExact(reads.remainingWei)} covers the ${formatProsExact(reserveWei)} reserve`
        : `remaining ${formatProsExact(reads.remainingWei)} is below the ${formatProsExact(reserveWei)} reserve — fail-closed: no grant, no sponsorship`,
  );
  const allowlistPass =
    reads.allowlistEnabled === false || reads.targetAllowed === true;
  const allowlistFail =
    reads.allowlistEnabled === true && reads.targetAllowed === false;
  add(
    'allowlist', 'Target allowlist',
    allowlistFail ? 'fail' : allowlistPass ? 'pass' : 'unknown',
    allowlistFail
      ? 'allowlist is enabled and this target is not on it (deny-by-default)'
      : reads.allowlistEnabled === false
        ? 'target allowlist is disabled on this sponsor'
        : reads.targetAllowed === true
          ? 'target is allowlisted'
          : 'allowlist state not fully read',
  );
  add(
    'preview', 'checkPayment preview',
    reads.preview === undefined ? 'unknown' : reads.preview.decision === 0 ? 'pass' : 'fail',
    reads.preview === undefined
      ? 'preview not run (chain, nonce, or the call itself could not be read)'
      : reads.preview.decision === 0
        ? `Decision 0 Approved — preview reserve ${formatProsExact(reads.preview.reserveWei)}, remaining after ${formatProsExact(reads.preview.remainingWei)}`
        : `Decision ${reads.preview.decision} ${decisionName(reads.preview.decision)} — the sponsor itself declines this call`,
  );

  const firstFail = checks.find((c) => c.status === 'fail');
  const overall = firstFail
    ? 'BLOCKED'
    : checks.some((c) => c.status === 'unknown')
      ? 'UNKNOWN'
      : 'READY';
  const decline =
    reads.preview && reads.preview.decision !== 0
      ? `Decision ${reads.preview.decision} — ${decisionName(reads.preview.decision)}`
      : firstFail
        ? firstFail.label
        : null;
  return { overall, reserveWei, checks, decline };
}

/* ---------------- minimal ABI encode/decode ---------------- */

const word = (value: bigint): string =>
  value.toString(16).padStart(64, '0');
const addressWord = (address: string): string =>
  address.trim().toLowerCase().slice(2).padStart(64, '0');

/** checkPayment((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes)) */
export const CHECK_PAYMENT_SELECTOR = '0xba6e0dc6';

/**
 * Encode a single-call, zero-value, empty-calldata checkPayment
 * preview. Layout: selector, tuple offset, tuple head (8 words),
 * calls array, payerData. Offsets are byte offsets from the start
 * of the tuple head, per ABI rules for dynamic members.
 */
export function encodeCheckPayment(input: InspectorInput, chainId: number, nonce: bigint): string {
  const headWords = 8;
  const callsOffset = BigInt(headWords * 32);
  // calls: length word + element-offset word + element head
  // (to, value, data-offset) + data length word = 6 words.
  const payerDataOffset = callsOffset + 6n * 32n;
  return (
    CHECK_PAYMENT_SELECTOR +
    word(32n) + // offset to tuple
    word(BigInt(chainId)) +
    addressWord(input.sender) +
    word(nonce) +
    word(input.gasLimit) +
    word(input.maxFeeWei) +
    word(0n) + // effectivePriorityFeePerGas
    word(callsOffset) +
    word(payerDataOffset) +
    word(1n) + // calls length
    word(32n) + // offset to first element (from after length word)
    addressWord(input.target) +
    word(0n) + // call value — sponsorship covers gas, not value
    word(96n) + // data offset within element
    word(0n) + // data length (empty calldata)
    word(0n) // payerData length (empty)
  );
}

function hexWords(hex: unknown): bigint[] | null {
  if (typeof hex !== 'string' || !/^0x(?:[0-9a-fA-F]{64})+$/.test(hex)) return null;
  const body = hex.slice(2);
  const words: bigint[] = [];
  for (let i = 0; i < body.length; i += 64) {
    words.push(BigInt(`0x${body.slice(i, i + 64)}`));
  }
  return words;
}

export function decodeUint(hex: unknown): bigint | undefined {
  const words = hexWords(hex);
  return words && words.length >= 1 ? words[0] : undefined;
}

export function decodeBool(hex: unknown): boolean | undefined {
  const value = decodeUint(hex);
  return value === 0n ? false : value === 1n ? true : undefined;
}

export function decodeVaultStatus(
  hex: unknown,
): { lockedWei: bigint; capWei: bigint; pendingExitWei: bigint } | undefined {
  const words = hexWords(hex);
  if (!words || words.length < 5) return undefined;
  return { lockedWei: words[0], capWei: words[1], pendingExitWei: words[2] };
}

export function decodePreview(
  hex: unknown,
): { decision: number; reserveWei: bigint; remainingWei: bigint } | undefined {
  const words = hexWords(hex);
  if (!words || words.length < 3 || words[0] > 255n) return undefined;
  return { decision: Number(words[0]), reserveWei: words[1], remainingWei: words[2] };
}

/* ---------------- live read-only fetch ---------------- */

export type InspectorFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number } & BoundedBodyResponse>;

export interface InspectorFetchResult {
  reads: InspectorReads;
  /** Names of reads that failed; each stays UNKNOWN in the verdict. */
  failures: string[];
}

const SELECTORS = {
  vaultStatus: '0x24a8166e',
  remainingBudget: '0x54a2b939',
  frozen: '0x054f7d9c',
  senderFrozen: '0x79c355c7',
  targetAllowlistEnabled: '0xfc433297',
  targetAllowed: '0xabe2fde4',
} as const;

/**
 * Fetch inspector reads from a JSON-RPC endpoint. View calls only,
 * pinned to one block; any failure leaves that read absent and names
 * it in `failures`. Never throws for RPC problems.
 */
export async function fetchInspectorReads(
  rpcUrl: string,
  input: InspectorInput,
  fetchFn: InspectorFetch = fetch as unknown as InspectorFetch,
  timeoutMs = 12_000,
): Promise<InspectorFetchResult> {
  const failures: string[] = [];
  const deadline = Date.now() + timeoutMs;
  let nextId = 1;

  async function rpc(method: string, params: unknown[]): Promise<unknown> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('deadline');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const res = await fetchFn(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      // Bounded download: never res.json() an unbounded RPC body.
      const payload = (await readBoundedJson(
        res, INSPECTOR_MAX_RPC_RESPONSE_BYTES,
      )) as { result?: unknown; error?: unknown };
      if (payload === null || typeof payload !== 'object' || 'error' in payload && payload.error) {
        throw new Error('rpc error');
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async function tryRead<T>(
    name: string,
    run: () => Promise<unknown>,
    accept: (value: unknown) => T | undefined,
  ): Promise<T | undefined> {
    try {
      const value = accept(await run());
      if (value === undefined) failures.push(name);
      return value;
    } catch {
      failures.push(name);
      return undefined;
    }
  }

  const parseQuantity = (value: unknown): bigint | undefined =>
    typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)
      ? BigInt(value)
      : undefined;

  const [chainIdRaw, blockNumber] = await Promise.all([
    tryRead('chainId', () => rpc('eth_chainId', []), (v) => {
      const n = parseQuantity(v);
      return n !== undefined && n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(n)
        : undefined;
    }),
    tryRead('blockNumber', () => rpc('eth_blockNumber', []), parseQuantity),
  ]);

  const reads: InspectorReads = {};
  if (chainIdRaw !== undefined) reads.chainId = chainIdRaw;
  if (blockNumber === undefined) {
    // No pin, no state reads: a mixed-block verdict could claim a
    // READY that was true at no single block. UNKNOWN it is.
    return { reads, failures };
  }
  reads.blockNumber = blockNumber;
  const blockTag = `0x${blockNumber.toString(16)}`;
  const sponsor = input.sponsor.trim();
  const call = (data: string) =>
    rpc('eth_call', [{ to: sponsor, data }, blockTag]);

  const [hasCode, vault, remainingWei, frozen, senderFrozen, allowlistEnabled, targetAllowed, nonce] =
    await Promise.all([
      tryRead('sponsorCode', () => rpc('eth_getCode', [sponsor, blockTag]), (v) =>
        typeof v === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(v) ? v !== '0x' : undefined,
      ),
      tryRead('vaultStatus', () => call(SELECTORS.vaultStatus), decodeVaultStatus),
      tryRead(
        'remainingBudget',
        () => call(SELECTORS.remainingBudget + addressWord(input.sender)),
        decodeUint,
      ),
      tryRead('frozen', () => call(SELECTORS.frozen), decodeBool),
      tryRead(
        'senderFrozen',
        () => call(SELECTORS.senderFrozen + addressWord(input.sender)),
        decodeBool,
      ),
      tryRead('targetAllowlistEnabled', () => call(SELECTORS.targetAllowlistEnabled), decodeBool),
      tryRead(
        'targetAllowed',
        () => call(SELECTORS.targetAllowed + addressWord(input.target)),
        decodeBool,
      ),
      tryRead(
        'senderNonce',
        () => rpc('eth_getTransactionCount', [input.sender.trim(), blockTag]),
        parseQuantity,
      ),
    ]);

  if (hasCode !== undefined) reads.hasCode = hasCode;
  if (vault) {
    reads.lockedWei = vault.lockedWei;
    reads.capWei = vault.capWei;
    reads.pendingExitWei = vault.pendingExitWei;
  }
  if (remainingWei !== undefined) reads.remainingWei = remainingWei;
  if (frozen !== undefined) reads.frozen = frozen;
  if (senderFrozen !== undefined) reads.senderFrozen = senderFrozen;
  if (allowlistEnabled !== undefined) reads.allowlistEnabled = allowlistEnabled;
  if (targetAllowed !== undefined) reads.targetAllowed = targetAllowed;
  if (nonce !== undefined) reads.nonce = nonce;

  // Preview only with a known chain and the sender's real nonce at
  // the pinned block — an invented nonce could preview a replayed
  // context and mislead the verdict.
  if (reads.chainId !== undefined && nonce !== undefined) {
    const preview = await tryRead(
      'checkPaymentPreview',
      () => call(encodeCheckPayment(input, reads.chainId as number, nonce)),
      decodePreview,
    );
    if (preview) reads.preview = preview;
  } else {
    failures.push('checkPaymentPreview');
  }

  return { reads, failures };
}
