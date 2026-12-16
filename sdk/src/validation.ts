/**
 * validation.ts — input validation for every public SDK method.
 *
 * Rule: validate EVERYTHING client-side before anything is built, signed,
 * or sent. A malformed call must throw a {@link ValidationError} here —
 * never a malformed transaction, UserOp, or bundler request.
 *
 * Validation is deliberately strict about the shapes the on-chain code
 * actually accepts:
 * - `to` must be a checksummed-or-lowercase valid address;
 * - `data` must be `0x`-prefixed hex AND at least 4 bytes long, because
 *   the paymaster reverts `EmptyCallData` on an inner call with no
 *   function selector (contracts/GasPassPaymaster.sol `_extractCalls`);
 * - `value` must be a non-negative bigint (no floats, no negative, no
 *   numeric strings — callers pass wei as bigint, unambiguously);
 * - `policyId` must be exactly 32 bytes (`bytes32`);
 * - `expiry` must be 0 (never expires) or a future unix timestamp.
 */
import { getAddress, isAddress, isHex, size, zeroAddress, type Address, type Hash, type Hex } from 'viem';
import { ValidationError } from './errors.js';

/** Largest value that fits an EVM `uint128` (packed UserOp gas/fee fields). */
export const MAX_UINT128 = (1n << 128n) - 1n;
/** Largest value that fits an EVM `uint256`. */
export const MAX_UINT256 = (1n << 256n) - 1n;

/**
 * Largest delay (ms) a platform timer accepts without overflow:
 * `setTimeout` / `AbortSignal.timeout` take a signed 32-bit delay, and
 * Node silently clamps anything above 2^31-1 to 1 ms (with only a
 * TimeoutOverflowWarning). A timeout option above this bound therefore
 * does the opposite of what the caller asked — it fires immediately —
 * so options that feed a platform timer directly are refused above it
 * instead of being silently inverted. (Chunked sleeps that never hand
 * the raw value to a timer are unaffected.)
 */
export const MAX_TIMER_TIMEOUT_MS = 2_147_483_647;

/**
 * Describe a rejected string value WITHOUT echoing it (A-Z S1):
 * validation errors end up in logs, and a caller who pasted a
 * credential into an address/hex field must not have it reflected
 * back verbatim. Type + length is enough to fix the call.
 */
export function describeRejectedValue(value: unknown): string {
  return typeof value === 'string' ? `a string of length ${value.length}` : typeof value;
}

/**
 * Render an unknown option key for an error WITHOUT echoing it raw
 * (bug-hunt round 2): a key can itself be a pasted credential or
 * carry newlines that forge log lines. Identifier-shaped keys (the
 * typo case this guard exists for) stay visible; anything else is
 * described by length only.
 */
export function describeUnknownKey(key: string): string {
  // Identifier-shaped is not enough: a pasted secret key
  // (sk_live_..., ghp_...) is identifier-shaped too. Only short,
  // non-credential-looking identifiers (the typo case) are echoed.
  const credentialLike =
    /^(?:sk|rk|ghp|gho|ghu|ghs|ghr|xox[baprs]|akia|aiza)/i.test(key) ||
    /(?:secret|password|passwd|token|api[-_]?key|private[-_]?key|mnemonic|credential)/i.test(key) ||
    /\d{8,}/.test(key);
  return /^[A-Za-z_$][A-Za-z0-9_$.-]{0,39}$/.test(key) && !credentialLike
    ? `"${key}"`
    : `(unrecognized key, length ${key.length})`;
}

/**
 * Bounded bigint rendering for error messages: a hostile caller can
 * hand in a bigint with millions of digits and `toString()` would
 * amplify it into the log. Values within uint256-ish digit counts
 * render exactly; larger ones are described by digit count.
 */
export function describeBigint(value: bigint): string {
  const digits = value.toString();
  return digits.length <= 80 ? digits : `${digits.slice(0, 20)}…(${digits.length} digits)`;
}

/** Validate an Ethereum address; returns the EIP-55 checksummed form. */
export function assertAddress(value: unknown, name: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) {
    throw new ValidationError(
      `${name} must be a valid Ethereum address, got: ${describeRejectedValue(value)}.`,
      { details: { [name]: describeRejectedValue(value) } },
    );
  }
  return getAddress(value);
}

/**
 * Validate an address that must name a real account/contract: a valid
 * address AND not the zero address (Phase 8.5.84, S2). The zero
 * address is never a deployed registry/paymaster/account/target —
 * accepting it defers a guaranteed failure to a confusing on-chain
 * revert (or, with contract verification disabled, to a transaction
 * sent into the void). Read-only queries ABOUT the zero address keep
 * using {@link assertAddress}.
 */
export function assertNonZeroAddress(value: unknown, name: string): Address {
  const address = assertAddress(value, name);
  if (address === zeroAddress) {
    throw new ValidationError(`${name} must not be the zero address.`, {
      details: { [name]: 'zero-address' },
    });
  }
  return address;
}

/** Validate a `bytes32` value (policy ID, stream ID, ...). */
export function assertBytes32(value: unknown, name: string): Hex {
  // Exact length, not size() (S2 hunt): viem size() rounds UP, so a
  // 63-hex-char value reported 32 bytes and encoders silently
  // nibble-padded it into a DIFFERENT bytes32 (policyId/hash) than
  // the caller wrote. Odd-length hex is not a byte string.
  if (typeof value !== 'string' || !isHex(value) || value.length !== 66) {
    throw new ValidationError(
      `${name} must be a 32-byte hex value (0x + 64 hex characters), got: ${describeRejectedValue(value)}.`,
      { details: { [name]: describeRejectedValue(value) } },
    );
  }
  return value;
}


/** Validate a transaction hash returned by a wallet write (bytes32). */
export function assertTransactionHash(value: unknown, name = 'transactionHash'): Hash {
  return assertBytes32(value, name) as Hash;
}

/**
 * Validate a mined receipt for a transaction this SDK just sent
 * (Round 22). Every write path previously treated any receipt whose
 * status was not exactly 'reverted' as success — so a malformed,
 * pending, or foreign receipt (garbage/missing status, a receipt for
 * a different hash, or a receipt whose `to` is another contract)
 * silently counted as a landed activation / reservation / stream
 * checkpoint, and the caller proceeded against state that may never
 * have changed. Fail closed instead:
 * - receipt must be an object with status exactly 'success'|'reverted'
 *   (the caller still throws its own typed error for 'reverted');
 * - `transactionHash`, when present, must be bytes32 and equal the
 *   hash that was waited on (case-insensitive);
 * - `to`, when present, must equal the expected target (null — a
 *   contract-creation receipt — never matches a contract call);
 * - `gasUsed` / `effectiveGasPrice` / `blockNumber`, when present,
 *   must be non-negative bigints (fee arithmetic must never run on
 *   floats, strings, or negatives from a lying RPC).
 * Absent optional fields stay tolerated for minimal custom clients;
 * present-but-wrong fields never do.
 */
export function assertMinedReceipt(
  receipt: unknown,
  expected: { hash: Hash; to?: Address; label: string },
): 'success' | 'reverted' {
  const fail = (why: string): never => {
    throw new ValidationError(
      `${expected.label} receipt for ${expected.hash} is not trustworthy: ${why}. Refusing to treat the transaction as landed; reconcile ${expected.hash} on-chain before proceeding.`,
      { details: { hash: expected.hash, label: expected.label } },
    );
  };
  if (receipt === null || typeof receipt !== 'object' || Array.isArray(receipt)) {
    fail(`expected a receipt object, got ${receipt === null ? 'null' : typeof receipt}`);
  }
  const r = receipt as Record<string, unknown>;
  if (r.status !== 'success' && r.status !== 'reverted') {
    fail(`status must be 'success' or 'reverted', got ${describeRejectedValue(r.status)}`);
  }
  if (r.transactionHash !== undefined) {
    const txHash = assertBytes32(r.transactionHash, 'receipt.transactionHash');
    if (txHash.toLowerCase() !== expected.hash.toLowerCase()) {
      fail(`receipt is for transaction ${txHash}, not the transaction that was sent`);
    }
  }
  if (expected.to !== undefined && r.to !== undefined) {
    if (r.to === null) fail('receipt is a contract-creation receipt (to=null), not a call to the expected contract');
    const to = assertAddress(r.to, 'receipt.to');
    if (to.toLowerCase() !== expected.to.toLowerCase()) {
      fail(`receipt target ${to} does not match the expected contract ${expected.to}`);
    }
  }
  for (const field of ['gasUsed', 'effectiveGasPrice', 'blockNumber'] as const) {
    if (r[field] !== undefined) assertNonNegativeBigint(r[field], `receipt.${field}`);
  }
  return r.status as 'success' | 'reverted';
}

/** Zero bytes32 — never a registry-assigned policy ID. */
export const ZERO_BYTES32 = `0x${'00'.repeat(32)}` as Hex;

/**
 * Validate a policy ID: bytes32 AND non-zero (Round 18). The registry
 * assigns real policy IDs at creation, so zero is always a config
 * mistake — yet it was accepted by the client config, the ERC-7677
 * handler (pinned and resolved) and `encodePaymasterData`, producing
 * sponsorship answers (`isFinal: true`) for a policy that cannot
 * exist on-chain; every such op would fail at validation. The
 * agent-scoped path already rejected zero; this makes it uniform.
 * Read-only queries ABOUT a policy keep {@link assertBytes32}.
 */
export function assertNonZeroBytes32(value: unknown, name: string): Hex {
  const bytes32 = assertBytes32(value, name);
  if (bytes32.toLowerCase() === ZERO_BYTES32) {
    throw new ValidationError(
      `${name} must not be zero; the registry assigns real policy IDs at creation.`,
      { details: { [name]: 'zero-bytes32' } },
    );
  }
  return bytes32;
}

/** Validate `0x`-prefixed hex (calldata, signatures, init code). */
export function assertHex(value: unknown, name: string): Hex {
  // Even length is required (Phase 8.5.84, S2): viem's isHex accepts
  // odd-length hex ('0x123'), which is not a byte string — encoders
  // either throw a raw error or silently pad, altering the calldata.
  if (typeof value !== 'string' || !isHex(value) || value.length % 2 !== 0) {
    throw new ValidationError(`${name} must be 0x-prefixed hex, got: ${describeRejectedValue(value)}.`, {
      details: { [name]: describeRejectedValue(value) },
    });
  }
  return value;
}

/** Validate a non-negative bigint amount (wei, gas, ...). No floats, no strings. */
export function assertNonNegativeBigint(value: unknown, name: string): bigint {
  if (typeof value !== 'bigint') {
    throw new ValidationError(
      `${name} must be a bigint (wei as a whole number), got ${typeof value}. Pass e.g. 0n or 1000000000000000000n — never a float or a decimal string.`,
      // Type only (A-Z S1): the raw value may be an object/string
      // carrying a credential; details end up in logs.
      { details: { [name]: typeof value } },
    );
  }
  if (value < 0n) {
    throw new ValidationError(`${name} must not be negative, got: ${describeBigint(value)}.`, {
      details: { [name]: describeBigint(value) },
    });
  }
  return value;
}

/** Validate a positive bigint (gas limits, ...). */
export function assertPositiveBigint(value: unknown, name: string): bigint {
  const v = assertNonNegativeBigint(value, name);
  if (v === 0n) {
    throw new ValidationError(`${name} must be greater than 0, got 0.`, { details: { [name]: '0' } });
  }
  return v;
}

/**
 * Reject unknown option keys (Rounds 15/18/19/24 typo-guard pattern,
 * shared Round 25). A misspelled optional field (`reservdWei`) must
 * never be silently dropped: in decision inputs that omission reads
 * as "zero / not reserved / not spent" and flatters the result.
 */
export function assertNoUnknownKeys(
  value: object,
  label: string,
  allowed: readonly string[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new ValidationError(
        `${label} has unknown option ${describeUnknownKey(key)} (allowed: ${allowed.join(', ')}); refusing to silently ignore it — check for a typo.`,
        { details: { [label]: describeUnknownKey(key) } },
      );
    }
  }
}

/**
 * Wei/count amount that must fit the on-chain `uint256` it describes
 * (Round 25). Above-uint256 figures cannot exist on-chain; accepting
 * them fabricates runway/coverage arithmetic no balance can back.
 */
export function assertUint256Amount(
  value: unknown,
  name: string,
  opts: { positive?: boolean } = {},
): bigint {
  const v = opts.positive
    ? assertPositiveBigint(value, name)
    : assertNonNegativeBigint(value, name);
  if (v > MAX_UINT256) {
    throw new ValidationError(`${name} exceeds uint256, got: ${describeBigint(v)}.`, {
      details: { [name]: describeBigint(v) },
    });
  }
  return v;
}

/** Validate an HTTP(S) URL (bundler URL, RPC URL). */
export function assertHttpUrl(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${name} must be an HTTP(S) URL string, got ${typeof value}.`, {
      details: { [name]: describeRejectedValue(value) },
    });
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Never echo the raw value (A-Z S2): a malformed bundler/RPC URL
    // can still carry an embedded credential, and errors end up in
    // logs — same rule redactUrlForDisplay applies to valid URLs.
    throw new ValidationError(`${name} must be a valid URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError(
      `${name} must use http:// or https://, got: ${redactUrlForDisplay(value)}.`,
      { details: { [name]: redactUrlForDisplay(value) } },
    );
  }
  return value;
}

/**
 * Validate a URL that will be handed to a third party (Round 9 S1):
 * the ERC-7677 paymaster-service URL is given to the user's wallet,
 * which POSTs the unsigned UserOperation to it. Plain http to a
 * remote host lets a network attacker observe/replace that exchange,
 * and embedded userinfo credentials would be disclosed to the wallet
 * and anything logging the capability — so remote URLs must be
 * https and credential-free; http is accepted only for loopback
 * development (mirrors the dashboard's RPC-URL rule). Error messages
 * never echo the raw value, which may itself carry the credential.
 * Operator-configured bundler/RPC endpoints keep using
 * {@link assertHttpUrl}: a self-hosted bundler on a LAN is a
 * deliberate operator choice, not a URL handed to a wallet.
 */
export function assertSecureHttpUrl(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${name} must be an HTTPS URL string, got ${typeof value}.`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError(`${name} must be a valid URL.`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new ValidationError(
      `${name} must not embed credentials (userinfo); the URL is handed to the wallet — use a credential-free https URL.`,
    );
  }
  // Query/fragment are credential carriers too (S2 hunt): the common
  // hosted-paymaster shape `?apiKey=...` would be disclosed to the
  // wallet (and its logs) exactly like userinfo. redactUrlForDisplay
  // already treats query/fragment as credential-bearing; a URL handed
  // to a third party must carry neither.
  if (url.search !== '' || url.hash !== '') {
    throw new ValidationError(
      `${name} must not carry a query string or fragment (credential carriers such as ?apiKey=...); the URL is handed to the wallet — use a credential-free https URL.`,
    );
  }
  // Path-carried keys are the same carrier (A-Z S1): the hosted-RPC
  // shape https://host/v2/<api-key> passed the userinfo/query checks
  // and handed the key to the wallet. Block a version segment
  // followed by a key-like segment, a credential-labelled segment
  // pair (/apiKey/<value>), and any long token-like segment; plain
  // service paths (/rpc, /api/paymaster, /v1/paymaster) stay valid.
  const segments = url.pathname.split('/').filter(Boolean).map((seg) => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  });
  const keyLike = (seg: string): boolean => /^[A-Za-z0-9][A-Za-z0-9_-]{15,}$/.test(seg);
  const pathCarriesKey = segments.some((seg, i) => {
    const next = segments[i + 1];
    if (next !== undefined && /^v\d+$/i.test(seg) && keyLike(next)) return true;
    if (
      next !== undefined &&
      /^(?:api[-_]?key|access[-_]?token|auth|secret|token|key)$/i.test(seg)
    ) return true;
    return seg.length >= 32 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(seg) && /\d/.test(seg) && /[A-Za-z]/.test(seg);
  });
  if (pathCarriesKey) {
    throw new ValidationError(
      `${name} must not carry a credential in its path (such as /v2/<api-key>); the URL is handed to the wallet — use a credential-free https URL.`,
    );
  }
  const loopback =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) return value;
  throw new ValidationError(
    `${name} must use https:// (http:// is accepted only for loopback development), got: ${url.protocol}//${url.host}.`,
  );
}

/**
 * Redact a URL for display in error messages (Phase 8.5.84, S2):
 * bundler/RPC URLs routinely carry credentials (userinfo, `?apiKey=`),
 * and error messages end up in logs. Keep scheme/host/port only —
 * enough to identify the endpoint — and drop userinfo, path, query,
 * and fragment: hosted RPC keys live in the PATH too
 * (`/v2/<api-key>`, S2 hunt), so keeping the pathname leaked them.
 * Non-URL input is returned as a fixed placeholder rather than echoed.
 */
export function redactUrlForDisplay(value: string): string {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}`;
  } catch {
    return '<invalid-url>';
  }
}

/**
 * Validate an authorization expiry: `0n` (or omitted) means the
 * authorization never expires; any other value must be a unix timestamp
 * in the future. The registry reverts `AuthorizationExpiryInPast` for a
 * past expiry — catch it here instead of on-chain.
 */
export function assertExpiry(value: unknown, name = 'expiry'): bigint {
  const expiry = assertNonNegativeBigint(value, name);
  if (expiry > MAX_UINT256) {
    throw new ValidationError(`${name} exceeds uint256 (the registry expiry field), got: ${describeBigint(expiry)}.`, {
      details: { [name]: describeBigint(expiry) },
    });
  }
  if (expiry !== 0n) {
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (expiry <= now) {
      throw new ValidationError(
        `${name} must be 0 (never expires) or a future unix timestamp; got ${expiry.toString()} (now is ${now.toString()}).`,
        { details: { [name]: expiry.toString(), now: now.toString() } },
      );
    }
  }
  return expiry;
}

/** The single call `execute()` will sponsor: target, calldata, value. */
export interface ExecuteCall {
  /** Target contract address (must be allowlisted under the policy). */
  to: Address;
  /** Calldata — at least a 4-byte function selector (paymaster rejects empty inner calls). */
  data: Hex;
  /** PHRS value in wei; always present after validation (defaults to 0n). */
  value: bigint;
}

export function assertExecuteCall(call: unknown): ExecuteCall {
  if (call === null || typeof call !== 'object' || Array.isArray(call)) {
    throw new ValidationError(`execute() expects an object { to, data, value? }, got ${typeof call}.`, {
      details: { call: describeRejectedValue(call) },
    });
  }
  // Typo guard (A-Z S2): `{ valu: 5n }` must fail loudly, not
  // execute with value silently defaulted to 0.
  assertNoUnknownKeys(call, 'execute call', ['to', 'data', 'value']);
  const { to, data, value } = call as Record<string, unknown>;
  const validTo = assertNonZeroAddress(to, 'to');
  const validData = assertHex(data, 'data');
  if (size(validData) < 4) {
    throw new ValidationError(
      'data must be at least 4 bytes (a function selector). The paymaster reverts EmptyCallData on an inner call with no selector — a value-only sponsored call is not allowed.',
      { details: { data: `hex(${validData.length} chars)` } },
    );
  }
  const validValue = value === undefined ? 0n : assertNonNegativeBigint(value, 'value');
  if (validValue > MAX_UINT256) {
    throw new ValidationError(`value exceeds uint256 (the EVM word size), got: ${describeBigint(validValue)}.`, {
      details: { value: describeBigint(validValue) },
    });
  }
  return { to: validTo, data: validData, value: validValue };
}
