/**
 * errors.ts — typed errors for every GasPass sponsorship rejection reason.
 *
 * Every error the GasPass contracts can revert with (see
 * contracts/GasPassPaymaster.sol, contracts/GasPassRegistry.sol,
 * contracts/GasStreamController.sol) and every ERC-4337 EntryPoint
 * `AAxx` failure maps to a typed subclass of {@link GasPassError}.
 * Each carries:
 * - `code` — a stable, machine-readable string (see {@link GasPassErrorCode});
 * - `message` — a human-readable explanation, including the decoded
 *   revert arguments where they help (e.g. the gas bound that was exceeded).
 *
 * Revert decoding ({@link decodeSponsorshipError}) reads the custom-error
 * fragments from `abis.generated.ts` — generated from the Foundry build
 * output, never hand-written — plus the canonical EntryPoint v0.7 error
 * fragments from viem's `entryPoint07Abi`.
 */
import { BaseError, decodeErrorResult, encodeErrorResult, type Abi, type Hex } from 'viem';
import { entryPoint07Abi } from 'viem/account-abstraction';
import {
  gasPassPaymasterErrorsAbi,
  gasPassRegistryErrorsAbi,
} from './abis.generated.js';
import { gasPassReservationErrorsAbi } from './reservation-abi.generated.js';

/**
 * Redact credentials from untrusted error text before it is embedded
 * in an SDK error message (bughunt 2026-12-12). Bundler/provider/RPC
 * messages routinely echo the endpoint they failed on — including
 * userinfo, path-carried API keys (`/v2/<key>`), query keys,
 * Authorization values and JSON-shaped secrets — and error messages
 * end up in logs. Hosts stay visible (enough to identify the
 * endpoint); credential carriers do not. Length is capped so a
 * hostile endpoint cannot amplify logs through our errors.
 */
/**
 * Redact one URL-ish token (`scheme://authority/rest` or
 * `//authority/rest`) to `prefix + host + /[redacted]` when it
 * carries userinfo or a path/query/fragment carrier; a bare
 * authority with neither is returned unchanged. The authority is
 * split at the LAST '@' so a password containing '@' cannot leak
 * its tail (A-Z S1). Hosts are shown verbatim (underscore hosts
 * included) — enough to identify the endpoint, nothing more.
 */
function redactUrlToken(token: string, prefix: string): string {
  const rest0 = token.slice(prefix.length);
  const delim = rest0.search(/[/?#]/);
  const authority = delim === -1 ? rest0 : rest0.slice(0, delim);
  const rest = delim === -1 ? '' : rest0.slice(delim);
  const at = authority.lastIndexOf('@');
  const host = at === -1 ? authority : authority.slice(at + 1);
  if (host === '') return `${prefix}[redacted]`;
  if (at === -1 && rest === '') return token;
  // A lone trailing sentence punctuation mark is not a carrier.
  if (at === -1 && /^[.,;:]$/.test(rest)) return token;
  return `${prefix}${host}/[redacted]`;
}

export function sanitizeErrorText(text: string): string {
  // Bound the regex work first (bughunt-s1): a hostile endpoint
  // could hand back megabytes of error text and every redaction
  // pass scanned all of it before the 1000-char cap applied.
  const bounded = text.length > 8192 ? text.slice(0, 8192) : text;
  const cleaned = bounded
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    // PEM blocks (deep hunt 2026-12-15): the base64 body is the key;
    // label-only redaction left every body line in the log.
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
      '[redacted-private-key]',
    )
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    // URL token redaction (A-Z S1): parse the authority by the LAST
    // '@' before the first path/query/fragment delimiter — a
    // password containing '@' ("https://user:p@ss@host/v2/<key>")
    // previously split at the first '@', leaking the password tail
    // and the whole path. Underscore hosts ("//my_host/v2/<key>")
    // leaked the protocol-relative form because the host pattern
    // only allowed [a-z0-9-]. A bare "//word" with no carrier still
    // passes through, so prose like "// TODO" is untouched.
    .replace(
      /\b(https?|wss?|ftp):\/\/[^\s'")]+/gi,
      (m: string, scheme: string) => redactUrlToken(m, `${scheme}://`),
    )
    .replace(
      /(^|[\s'"(])\/\/[^\s'")]+/g,
      (m: string, pre: string) => `${pre}${redactUrlToken(m.slice(pre.length), '//')}`,
    )
    // Digest carries several credential fields (response=, nonce=);
    // redacting only the first token leaked the rest. Consume the
    // comma-separated field list only (A-Z S1): the previous
    // whole-rest-of-string rule over-redacted every diagnostic
    // after the header. Bare "Digest response=..." (no
    // Authorization label) is a credential carrier too.
    .replace(
      /\b((?:authorization\s*[:=]\s*)?digest\s+)([A-Za-z][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s,]+)(?:(?:\s*,\s*|\s+)[A-Za-z][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s,]+))*)/gi,
      '$1[redacted]',
    )
    .replace(/\b(authorization\s*[:=]\s*)(?:basic|bearer|token)?\s*(?!\[redacted\]|digest\s+\[redacted\])\S+/gi, '$1[redacted]')
    // Cookie / Set-Cookie headers carry session credentials verbatim;
    // the whole value (every name=value pair) is a credential carrier.
    .replace(/\b((?:set-)?cookie\s*[:=]\s*)[^\s;]+(?:;\s*[^\s;=]+=[^\s;]*)*/gi, '$1[redacted]')
    // Colon/equals with NO following space is still a separator
    // ("bearer:<token>", A-Z S1) — requiring `\s+` after it leaked.
    // "bearer token: <value>" first — the bare bearer rule would
    // redact the word "token" and leave the value behind.
    .replace(/\b(bearer\s+token\s*(?:[:=]\s*|\bis\s+))("[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]')
    .replace(/\bbearer(?:\s*[:=]\s*|\s+)[A-Za-z0-9._~+/=-]{4,}/gi, 'bearer [redacted]')
    .replace(/\bbasic\s+[A-Za-z0-9+/=_-]{8,}/gi, 'basic [redacted]')
    // Bare JWTs (header.payload.signature, base64url): a session token
    // even without a Bearer/label prefix. The eyJ header anchor keeps
    // ordinary dotted identifiers (versions, hostnames) untouched.
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, '[redacted-jwt]')
    // Well-known prefixed secret keys echoed without a label.
    .replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}\b/g, '[redacted]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted]')
    .replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted]')
    // Labelled private key / seed phrase / mnemonic ("private key
    // 0x…", "private key:0x…"): the label makes the value a
    // credential, unlike a bare 32-byte hash (tx/userOp hash), which
    // stays visible for diagnostics. The separator may be whitespace
    // OR colon/equals with no following space (A-Z S1: the old
    // `\s*[:=]?\s+` required a space after the colon and leaked
    // "mnemonic:<value>"). A seed phrase / mnemonic value is a word
    // sequence, so following lowercase words are consumed too —
    // over-redacting trailing prose beats leaking phrase words.
    // Numbered/comma lists too (bug-hunt integration 2026-12-16):
    // "mnemonic: 1. abandon 2. ability ..." and "abandon, ability, ..."
    // leaked every word because the value pattern stopped at the
    // first digit/comma. Each list item may carry an optional
    // "N." / "N)" marker and a trailing comma.
    // Quoted phrase values and the other phrase labels (A-Z S1):
    // 'mnemonic: "abandon ability ..."', "seed: abandon ...",
    // "recovery phrase: ..." and camelCase seedPhrase/recoveryPhrase
    // all leaked verbatim. A quoted value is consumed whole; the
    // bare-label "seed" needs a colon/equals separator (prose about
    // seeds is not a credential), and "<label> is <words>" needs at
    // least four phrase words so "mnemonic is not set" stays prose.
    .replace(
      /\b((?:seed[ _-]?phrase|recovery[ _-]?phrase|mnemonic(?:[ _-]?phrase)?|seed)(?:\s*[:=]\s*|\s+))("[^"]*"|'[^']*')/gi,
      '$1[redacted]',
    )
    .replace(
      /\b((?:seed[ _-]?phrase|recovery[ _-]?phrase|mnemonic(?:[ _-]?phrase)?)\s+is\s+)(?:[A-Za-z]{3,},?\s+){3,}[A-Za-z]{3,},?/gi,
      '$1[redacted]',
    )
    .replace(
      /\b((?:seed[ _-]?phrase|recovery[ _-]?phrase|mnemonic(?:[ _-]?phrase)?)(?:\s*[:=]\s*|\s+)|seed\s*[:=]\s*)(?:(?:\d{1,2}\s*[.)]\s*)?[A-Za-z]{3,},?(?:\s+(?:\d{1,2}\s*[.)]\s*)?[a-z]{3,},?)*|[A-Za-z0-9+/=_-]{3,})/gi,
      '$1[redacted]',
    )
    .replace(
      /\b((?:private[ _-]?key)(?:\s*[:=]\s*|\s+))(?:0x[0-9a-fA-F]{32,}|[A-Za-z0-9+/=_-]{16,})/gi,
      '$1[redacted]',
    )
    // Space-separated compound labels (deep hunt 2026-12-15):
    // "secret key: …", "api key: …", "bearer token: …" leaked
    // because the generic rule only joined labels with [_-].
    .replace(
      /\b((?:secret|api|signing|access|private|session|auth|client|refresh|bearer)\s+(?:key|token|secret|id|phrase)\s*(?:[:=]\s*|\bis\s+))("[^"]*"|'[^']*'|\S+)/gi,
      '$1[redacted]',
    )
    .replace(
      /\b((?:password|passphrase|pass\s+phrase)\s+is\s+)("[^"]*"|'[^']*'|\S+)/gi,
      '$1[redacted]',
    )
    // Compound labels too (bughunt-s1): client_secret / access_token /
    // secret_key leaked because \b does not fire after '_'.
    // Dot-joined labels too (bug-hunt integration 2026-12-16):
    // "api.key: <value>" / '"api.key": "<value>"' leaked because
    // only [_-] joined label parts.
    // CamelCase labels too (A-Z S1): sessionId / signingKey /
    // passwordHash leaked because the core label was followed by a
    // capitalised suffix with no [_.-] separator, so the separator
    // check failed. signingKey is its own core (bare "key" stays
    // unlabelled prose), and a known camel suffix (Id/Hash/Key/
    // Value/Code — not any capitalised tail, so "author:" and
    // "Authorization:" are not swallowed by the auth core) may
    // follow any core.
    .replace(
      /(["']?(?:[A-Za-z0-9]+[_.-])*(?:api[_.-]?key|secretkey|secret|password|passphrase|passwd|token|private[_.-]?key|access[_.-]?key|signing[_.-]?key|session[_.-]?id|auth|credential|session|mnemonic|seed[_.-]?phrase|recovery[_.-]?phrase)(?:[_.-][A-Za-z0-9]+|Id|Hash|Key|Value|Code)*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi,
      '$1[redacted]',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 1000 ? `${cleaned.slice(0, 999)}…` : cleaned;
}

/** True when an object key names a credential carrier (A-Z S1). */
function isCredentialKey(key: string): boolean {
  const joined = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    joined.includes('apikey') || joined.includes('privatekey') ||
    joined.includes('signingkey') || joined.includes('seedphrase') ||
    joined.includes('recoveryphrase') || joined.includes('passwordhash') ||
    joined.includes('sessionid') || joined.includes('accesstoken') ||
    joined.includes('refreshtoken') || joined.includes('clientsecret')
  ) return true;
  const parts = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.toLowerCase())
    .filter(Boolean);
  return parts.some((part) =>
    ['secret', 'password', 'passphrase', 'passwd', 'token', 'credential',
     'credentials', 'session', 'mnemonic', 'cookie', 'authorization', 'auth',
     'seed'].includes(part),
  );
}

/**
 * Deep-sanitize an untrusted error value before it is attached as
 * `cause` or embedded in `details` (A-Z S1): sanitizing only the
 * top-level message left nested credentials reachable verbatim via
 * `err.cause.data.apiKey`, `details.data = { nested: { password } }`
 * and friends — and error objects end up in logs. Strings go
 * through {@link sanitizeErrorText}, credential-labelled keys are
 * redacted whole, and the walk is bounded (depth, breadth,
 * cycles, throwing getters) so a hostile error value cannot hang
 * or crash the sanitizer. SDK-built {@link GasPassError}s pass
 * through unchanged (their message/details are SDK-constructed);
 * caller-constructed errors passed directly to a constructor are
 * the caller's own and are not rewritten there.
 */
export function sanitizeErrorValue(
  value: unknown,
  depth = 0,
  seen: Set<object> = new Set(),
): unknown {
  // Total-node budget (bug-hunt round 2): depth (<=7) and breadth
  // (<=100 per level) alone still allow 100^7 nodes from a hostile
  // error graph. One shared counter bounds the whole walk.
  const budget = { nodes: 0 };
  const walk = (v: unknown, d: number): unknown => {
    budget.nodes += 1;
    if (budget.nodes > 2000) return '[truncated]';
    if (typeof v === 'string') return sanitizeErrorText(v);
    if (
      v === null || v === undefined ||
      typeof v === 'number' || typeof v === 'boolean' ||
      typeof v === 'bigint'
    ) return v;
    if (typeof v !== 'object') return `[${typeof v}]`;
    if (v instanceof GasPassError) return v;
    if (d > 6) return '[truncated]';
    if (seen.has(v)) return '[circular]';
    seen.add(v);
    try {
      if (v instanceof Date) {
        // An invalid Date's toISOString() throws RangeError.
        return Number.isNaN(v.getTime()) ? '[invalid-date]' : v.toISOString();
      }
      if (Array.isArray(v)) {
        return v.slice(0, 100).map((entry) => walk(entry, d + 1));
      }
      // Keys are untrusted text too (bug-hunt round 2): a key can BE
      // the credential ("sk_live_...": ...) or carry newlines that
      // forge log lines, so keys go through the same sanitizer and
      // length bound as values. Identifier-shaped keys pass through
      // unchanged, which is every legitimate error field.
      const cleanKey = (key: string): string =>
        // Identifier-shaped secrets (sk_live_...) are still secrets.
        /^[A-Za-z_$][A-Za-z0-9_$.-]{0,39}$/.test(key) &&
        !/^(?:sk|rk|ghp|gho|ghu|ghs|ghr|xox[baprs]|akia|aiza)/i.test(key) &&
        !/(?:secret|password|passwd|token|api[-_]?key|private[-_]?key|mnemonic|credential)/i.test(key) &&
        !/\d{8,}/.test(key)
          ? key
          : sanitizeErrorText(key).slice(0, 64) || '[key]';
      // Assign without invoking setters / prototype mutation: a
      // "__proto__" key assigned with `out[key] = ...` silently
      // replaced the output object's prototype (and a downstream
      // merge could then pollute Object.prototype); defineProperty
      // makes it an ordinary own data property.
      const assign = (target: object, key: string, entry: unknown): void => {
        Object.defineProperty(target, key, {
          value: entry, enumerable: true, writable: true, configurable: true,
        });
      };
      if (v instanceof Error) {
        const clean = new Error(sanitizeErrorText(v.message));
        // name is attacker-controlled text like message: a hostile
        // error named "x\nFAKE LOG LINE" or carrying a credential
        // was copied verbatim (bug-hunt round 2).
        clean.name = sanitizeErrorText(String(v.name)).slice(0, 64) || 'Error';
        let cause: unknown;
        try { cause = (v as { cause?: unknown }).cause; } catch { cause = undefined; }
        if (cause !== undefined) {
          assign(clean, 'cause', walk(cause, d + 1));
        }
        for (const key of Object.keys(v).slice(0, 100)) {
          if (key === 'cause') continue;
          let entry: unknown;
          try { entry = (v as unknown as Record<string, unknown>)[key]; } catch { continue; }
          assign(clean, cleanKey(key), isCredentialKey(key) ? '[redacted]' : walk(entry, d + 1));
        }
        return clean;
      }
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(v).slice(0, 100)) {
        if (isCredentialKey(key)) { assign(out, cleanKey(key), '[redacted]'); continue; }
        let entry: unknown;
        try { entry = (v as Record<string, unknown>)[key]; } catch { assign(out, cleanKey(key), '[unreadable]'); continue; }
        assign(out, cleanKey(key), walk(entry, d + 1));
      }
      return out;
    } finally {
      seen.delete(v);
    }
  };
  return walk(value, depth);
}

/** Stable, machine-readable code for every failure the SDK can report. */
export const GasPassErrorCode = {
  // Client-side (thrown before anything is sent on-chain).
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONFIGURATION_ERROR: 'CONFIGURATION_ERROR',
  // Registry / activation failures.
  POLICY_INACTIVE: 'POLICY_INACTIVE',
  POLICY_NOT_FOUND: 'POLICY_NOT_FOUND',
  POLICY_EXPIRED: 'POLICY_EXPIRED',
  NOT_SPONSOR_OR_ADMIN: 'NOT_SPONSOR_OR_ADMIN',
  AUTHORIZATION_EXPIRY_IN_PAST: 'AUTHORIZATION_EXPIRY_IN_PAST',
  /** One-time sponsor activation (`sdk/src/activation.ts`) failed fail-closed. */
  ACTIVATION_ERROR: 'ACTIVATION_ERROR',
  // Paymaster validation failures (ARCHITECTURE.md §2.2, checks 1–11).
  PAYMASTER_PAUSED: 'PAYMASTER_PAUSED',
  CIRCUIT_BREAKER_TRIPPED: 'CIRCUIT_BREAKER_TRIPPED',
  USER_NOT_AUTHORIZED: 'USER_NOT_AUTHORIZED',
  ENTITLEMENT_INVALID: 'ENTITLEMENT_INVALID',
  TARGET_NOT_ALLOWED: 'TARGET_NOT_ALLOWED',
  SELECTOR_NOT_ALLOWED: 'SELECTOR_NOT_ALLOWED',
  INVALID_EXECUTION_SHAPE: 'INVALID_EXECUTION_SHAPE',
  INVALID_PAYMASTER_DATA: 'INVALID_PAYMASTER_DATA',
  GAS_BOUND_EXCEEDED: 'GAS_BOUND_EXCEEDED',
  /** Declared paymaster verification gas is below the enforced floor (Finding 1). */
  PM_VERIFICATION_GAS_TOO_LOW: 'PM_VERIFICATION_GAS_TOO_LOW',
  /** Declared postOp gas is below the enforced floor (Finding 1). */
  PM_POST_OP_GAS_TOO_LOW: 'PM_POST_OP_GAS_TOO_LOW',
  MAX_SPEND_PER_TX_EXCEEDED: 'MAX_SPEND_PER_TX_EXCEEDED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  DAILY_SPEND_EXCEEDED: 'DAILY_SPEND_EXCEEDED',
  SPONSOR_BUDGET_EXHAUSTED: 'SPONSOR_BUDGET_EXHAUSTED',
  RATE_LIMITED: 'RATE_LIMITED',
  // Stream failures (incl. R-1: a stream cancelled between validation
  // and inclusion makes `postOp` revert instead of falling back to base).
  STREAM_CANCELLED: 'STREAM_CANCELLED',
  STREAM_ERROR: 'STREAM_ERROR',
  // Reservation failures (ERC-7562 R8, SponsorshipReservation.sol).
  RESERVATION_ALREADY_EXISTS: 'RESERVATION_ALREADY_EXISTS',
  RESERVATION_NOT_FOUND: 'RESERVATION_NOT_FOUND',
  RESERVATION_INVALID_STATUS: 'RESERVATION_INVALID_STATUS',
  RESERVATION_INVALID_AMOUNT: 'RESERVATION_INVALID_AMOUNT',
  RESERVATION_EXPIRY_INVALID: 'RESERVATION_EXPIRY_INVALID',
  RESERVATION_NOT_EXPIRED: 'RESERVATION_NOT_EXPIRED',
  RESERVATION_EXCEEDS_MAX_SPEND: 'RESERVATION_EXCEEDS_MAX_SPEND',
  RESERVATION_INSUFFICIENT_QUOTA: 'RESERVATION_INSUFFICIENT_QUOTA',
  RESERVATION_STREAM_CANCELLED: 'RESERVATION_STREAM_CANCELLED',
  RESERVATION_NOT_CONFIGURED: 'RESERVATION_NOT_CONFIGURED',
  RESERVATION_CALLER_NOT_AUTHORIZED: 'RESERVATION_CALLER_NOT_AUTHORIZED',
  /** Phase 8.4: the policy requires a mandatory pre-reservation but no valid one exists for the UserOp hash. */
  RESERVATION_REQUIRED: 'RESERVATION_REQUIRED',
  RESERVATION_ERROR: 'RESERVATION_ERROR',
  // EntryPoint / account failures (ERC-4337 `AAxx` reasons).
  PAYMASTER_DEPOSIT_TOO_LOW: 'PAYMASTER_DEPOSIT_TOO_LOW',
  PAYMASTER_VALIDATION_EXPIRED: 'PAYMASTER_VALIDATION_EXPIRED',
  SIGNATURE_ERROR: 'SIGNATURE_ERROR',
  REPLAY_DETECTED: 'REPLAY_DETECTED',
  ACCOUNT_FUNDING: 'ACCOUNT_FUNDING',
  // Bundler / submission failures.
  BUNDLER_ERROR: 'BUNDLER_ERROR',
  USEROP_RECEIPT_TIMEOUT: 'USEROP_RECEIPT_TIMEOUT',
  USEROP_REVERTED: 'USEROP_REVERTED',
  // EIP-5792 wallet path (walletSendCalls.ts).
  /** The wallet provider rejected or malformed an EIP-5792 request; provider code in details. */
  WALLET_PROVIDER_ERROR: 'WALLET_PROVIDER_ERROR',
  /** wallet_getCallsStatus stayed pending past the wait budget — not a failure verdict. */
  WALLET_CALLS_TIMEOUT: 'WALLET_CALLS_TIMEOUT',
  // Fallback.
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const;
// Frozen (bughunt-s1): `as const` is type-only; a runtime mutation
// rewrote the code mapping for every later error in the process.
Object.freeze(GasPassErrorCode);

export type GasPassErrorCode =
  (typeof GasPassErrorCode)[keyof typeof GasPassErrorCode];

/**
 * Base class for all GasPass SDK errors. `details` carries the decoded
 * revert arguments (if any) so callers can react programmatically
 * without parsing the message.
 */
export class GasPassError extends Error {
  readonly code: GasPassErrorCode;
  /** Decoded revert arguments, when the failure came from a contract revert. */
  readonly details: unknown;
  /** The contract error name that produced this error, if decoded. */
  readonly revertName: string | undefined;
  /**
   * True when a submission may already have been accepted by the
   * bundler but the SDK could not confirm it (transport failure /
   * timeout on `eth_sendUserOperation`, or a returned hash that does
   * not match the computed one) — Phase 8.5.84, S2. The outcome is
   * UNKNOWN: callers must check for a receipt before re-submitting,
   * and the SDK must not mark the pre-reservation failed (the op may
   * still settle against it).
   */
  readonly ambiguousSubmission: boolean;

  constructor(
    code: GasPassErrorCode,
    message: string,
    options?: {
      details?: unknown;
      revertName?: string;
      cause?: unknown;
      ambiguousSubmission?: boolean;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
    this.details = options?.details;
    this.revertName = options?.revertName;
    this.ambiguousSubmission = options?.ambiguousSubmission ?? false;
  }
}

/** Input failed client-side validation — nothing was sent on-chain. */
export class ValidationError extends GasPassError {
  constructor(message: string, options?: { details?: unknown }) {
    super(GasPassErrorCode.VALIDATION_ERROR, message, options);
  }
}

/**
 * One-time sponsor activation failed fail-closed (`sdk/src/activation.ts`:
 * funding-gate rejection, mis-bound unit, non-activatable policy, ...).
 * Nothing after the failing step ran.
 */
export class ActivationError extends GasPassError {
  constructor(message: string, options?: { details?: unknown }) {
    super(GasPassErrorCode.ACTIVATION_ERROR, message, options);
  }
}

/** The SDK was misconfigured (bad addresses, missing bundler URL, ...). */
export class ConfigurationError extends GasPassError {
  constructor(
    message: string,
    options?: { details?: unknown; cause?: unknown; ambiguousSubmission?: boolean },
  ) {
    super(GasPassErrorCode.CONFIGURATION_ERROR, message, options);
  }
}

/** The policy is not active: paused, revoked, or expired (check 3). */
export class PolicyInactiveError extends GasPassError {
  constructor(
    message: string,
    code: GasPassErrorCode = GasPassErrorCode.POLICY_INACTIVE,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(code, message, options);
  }
}

/** The caller of `activate()` is not the policy sponsor or an admin. */
export class NotAuthorizedCallerError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.NOT_SPONSOR_OR_ADMIN, message, options);
  }
}

/** The user is not authorized under the policy (check 4). */
export class UserNotAuthorizedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.USER_NOT_AUTHORIZED, message, options);
  }
}

/** The entitlement is invalid: missing, expired, or transferred away (check 5). */
export class EntitlementInvalidError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.ENTITLEMENT_INVALID, message, options);
  }
}

/** The call target is not allowlisted, or is a protected contract (check 6). */
export class TargetNotAllowedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.TARGET_NOT_ALLOWED, message, options);
  }
}

/** The function selector is not allowlisted for the target (check 6). */
export class SelectorNotAllowedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.SELECTOR_NOT_ALLOWED, message, options);
  }
}

/** The account's callData is not SimpleAccount-style execute/executeBatch. */
export class InvalidExecutionError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.INVALID_EXECUTION_SHAPE, message, options);
  }
}

/** `paymasterAndData` is malformed or names a different paymaster/policy. */
export class InvalidPaymasterDataError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.INVALID_PAYMASTER_DATA, message, options);
  }
}

/**
 * The UserOp's declared gas limits exceed the policy bound (check 7).
 * On Pharos the sponsor is charged by gas_limit, so this bound is a
 * spending cap, not an estimate — see ARCHITECTURE.md §2.3.
 */
export class GasBoundExceededError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.GAS_BOUND_EXCEEDED, message, options);
  }
}

/**
 * The UserOp declares less paymaster gas than the Finding 1 floors
 * (`VALIDATION_GAS_FLOOR` 300k / `POST_OP_GAS_FLOOR` 650k,
 * GasPassPaymaster.sol): validation could not complete inside
 * the declared limit, so the op is rejected at validation instead of
 * failing at settlement. The `code` distinguishes which floor was
 * missed (`PM_VERIFICATION_GAS_TOO_LOW` / `PM_POST_OP_GAS_TOO_LOW`).
 */
export class PaymasterGasFloorError extends GasPassError {
  constructor(
    message: string,
    code: GasPassErrorCode,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(code, message, options);
  }
}

/** Worst-case cost exceeds the policy's per-transaction spend cap. */
export class MaxSpendPerTxExceededError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.MAX_SPEND_PER_TX_EXCEEDED, message, options);
  }
}

/** The user has insufficient (stream + base) quota for the worst-case cost (check 8). */
export class QuotaExceededError extends GasPassError {
  constructor(
    message: string,
    code: GasPassErrorCode = GasPassErrorCode.QUOTA_EXCEEDED,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(code, message, options);
  }
}

/** The sponsor's global budget cannot cover the worst-case cost (check 9). */
export class SponsorBudgetExhaustedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.SPONSOR_BUDGET_EXHAUSTED, message, options);
  }
}

/** Per-user / per-policy rate limits or tx-count caps hit (check 10). */
export class RateLimitedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.RATE_LIMITED, message, options);
  }
}

/** The paymaster is paused (check 1). */
export class PaymasterPausedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.PAYMASTER_PAUSED, message, options);
  }
}

/** The SelfDefendingController is paused or its circuit breaker tripped (check 1). */
export class CircuitBreakerTrippedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.CIRCUIT_BREAKER_TRIPPED, message, options);
  }
}

/**
 * The stream pinned at validation was cancelled before inclusion (R-1):
 * `postOp` reverts instead of silently falling back to the base ledger.
 * Also covers a stream debit that failed at settlement.
 */
export class StreamCancelledError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.STREAM_CANCELLED, message, options);
  }
}

/** The stream wiring is broken (not configured, invalid, not found, ...). */
export class StreamError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.STREAM_ERROR, message, options);
  }
}

/** EntryPoint: the paymaster's deposit is too low to cover the UserOp (AA31). */
export class PaymasterDepositTooLowError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.PAYMASTER_DEPOSIT_TOO_LOW, message, options);
  }
}

/** EntryPoint: the paymaster validation window has passed (AA32). */
export class PaymasterValidationExpiredError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.PAYMASTER_VALIDATION_EXPIRED, message, options);
  }
}

/** EntryPoint: the account's signature failed validation (AA34). */
export class SignatureError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.SIGNATURE_ERROR, message, options);
  }
}

/**
 * The UserOp nonce was already used (AA25) — this exact UserOp cannot
 * execute twice (check 11, Invariant VI).
 */
export class ReplayDetectedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.REPLAY_DETECTED, message, options);
  }
}

/** EntryPoint: the account did not pay its prefund (AA21). */
export class AccountFundingError extends GasPassError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(GasPassErrorCode.ACCOUNT_FUNDING, message, options);
  }
}

/**
 * Reservation failures (ERC-7562 R8, SponsorshipReservation.sol).
 * Base class for every reservation error; the subclasses below carry
 * the specific code so callers can react programmatically (e.g. retry
 * with a fresh hash on ALREADY_EXISTS, sweep on EXPIRY_INVALID).
 */
export class ReservationError extends GasPassError {
  constructor(
    message: string,
    code: GasPassErrorCode = GasPassErrorCode.RESERVATION_ERROR,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(code, message, options);
  }
}

/** A reservation already exists for this userOpHash — including terminal states (replay protection). */
export class ReservationAlreadyExistsError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_ALREADY_EXISTS, options);
  }
}

/** No reservation exists for this userOpHash. */
export class ReservationNotFoundError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_NOT_FOUND, options);
  }
}

/** The reservation is in a status that does not allow this transition (e.g. markValidated on a Settled reservation). */
export class ReservationInvalidStatusError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_INVALID_STATUS, options);
  }
}

/** The reservation was created for an amount that cannot be committed (zero, or above the available quota / maxSpendPerTx). */
export class ReservationAmountError extends ReservationError {
  constructor(
    message: string,
    code: GasPassErrorCode = GasPassErrorCode.RESERVATION_INVALID_AMOUNT,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(message, code, options);
  }
}

/** The reservation expiry is invalid (in the past, or beyond MAX_RESERVATION_TTL 3600 s). */
export class ReservationExpiryError extends ReservationError {
  constructor(
    message: string,
    code: GasPassErrorCode = GasPassErrorCode.RESERVATION_EXPIRY_INVALID,
    options?: { details?: unknown; revertName?: string },
  ) {
    super(message, code, options);
  }
}

/** The reservation contract is not configured (paymaster reservation address is 0, or the address holds no code). */
export class ReservationNotConfiguredError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_NOT_CONFIGURED, options);
  }
}

/** The caller may not perform this reservation action (not an authorized reserver, and not the reservation's user). */
export class ReservationCallerNotAuthorizedError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_CALLER_NOT_AUTHORIZED, options);
  }
}

/**
 * Phase 8.4: the policy requires a mandatory pre-reservation
 * (`requiresReservation == true`) but no valid reservation exists
 * for the UserOp hash — missing, wrong policy/user, terminal status,
 * expired, or committed for less than the worst-case cost. Thrown by
 * the SDK guard in `GasPass.execute()` when an opt-out is requested
 * under a mandatory policy, and decoded from the paymaster's
 * `ReservationRequired` revert when validation rejects the op.
 */
export class ReservationRequiredError extends ReservationError {
  constructor(message: string, options?: { details?: unknown; revertName?: string }) {
    super(message, GasPassErrorCode.RESERVATION_REQUIRED, options);
  }
}

/** The bundler rejected the request or could not be reached. */
export class BundlerError extends GasPassError {
  constructor(
    message: string,
    options?: { details?: unknown; cause?: unknown; ambiguousSubmission?: boolean },
  ) {
    super(GasPassErrorCode.BUNDLER_ERROR, message, options);
  }
}

/** No UserOp receipt arrived within the configured timeout. */
export class UserOpTimeoutError extends GasPassError {
  constructor(message: string, options?: { details?: unknown }) {
    super(GasPassErrorCode.USEROP_RECEIPT_TIMEOUT, message, options);
  }
}

/** The UserOp was included on-chain but its execution reverted. */
export class UserOpRevertedError extends GasPassError {
  constructor(message: string, options?: { details?: unknown }) {
    super(GasPassErrorCode.USEROP_REVERTED, message, options);
  }
}

// ---------------------------------------------------------------------------
// Revert decoding
// ---------------------------------------------------------------------------

/** All error fragments the SDK can decode: project contracts + EntryPoint v0.7. */
const sponsorshipErrorAbi = [
  ...gasPassPaymasterErrorsAbi,
  ...gasPassRegistryErrorsAbi,
  ...gasPassReservationErrorsAbi,
  ...entryPoint07Abi.filter((e) => e.type === 'error'),
] as unknown as Abi;

type ErrorFactory = (args: readonly unknown[], revertName: string) => GasPassError;

const fmtWei = (v: unknown): string => (typeof v === 'bigint' ? v.toString() : String(v));

/**
 * `PolicyStatus` enum names (contracts/SponsorshipPolicy.sol),
 * by uint8 value as viem decodes them. Unknown / non-numeric values
 * fall back to the raw value so a malformed revert never throws here.
 */
const POLICY_STATUS_NAMES = ['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'] as const;
const policyStatusName = (v: unknown): string =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < POLICY_STATUS_NAMES.length
    ? `${POLICY_STATUS_NAMES[v]} (${v})`
    : String(v);

/**
 * Map from contract error name → typed SDK error. Every revert reason
 * defined in the GasPass contracts that can surface during sponsorship
 * is listed here; names are taken verbatim from the contracts (see the
 * `error` declarations in contracts/GasPassPaymaster.sol,
 * contracts/GasPassRegistry.sol, contracts/GasStreamController.sol).
 * Unknown names fall through to a generic {@link GasPassError}.
 */
const ERROR_MAP: Record<string, ErrorFactory> = {
  // --- Paymaster: liveness / global pause (check 1) ---
  PaymasterPaused: (_a, n) =>
    new PaymasterPausedError('The GasPass paymaster is paused; all sponsorship is halted.', { revertName: n }),
  DefenderHalted: (_a, n) =>
    new CircuitBreakerTrippedError(
      'The SelfDefendingController is paused or its circuit breaker is tripped; all sponsorship is halted.',
      { revertName: n },
    ),
  // --- Paymaster: policy / authorization / entitlement (checks 3–5) ---
  PolicyNotActive: (a, n) =>
    new PolicyInactiveError(`Policy ${String(a[0])} is not active (paused, revoked, or expired).`, GasPassErrorCode.POLICY_INACTIVE, {
      details: { policyId: a[0] },
      revertName: n,
    }),
  // Phase 8.5 (8.5-CRIT-2): the policy is ACTIVE in the registry but
  // not on this paymaster's allowlist (default DENY) — it cannot spend
  // the shared EntryPoint deposit until the paymaster owner allowlists
  // it via `setPolicyAllowed`. Same code as PolicyNotActive: the policy
  // is not sponsorable, whatever the reason.
  PolicyNotAllowlisted: (a, n) =>
    new PolicyInactiveError(
      `Policy ${String(a[0])} is not allowlisted on this paymaster (paymaster policy allowlist, default DENY). The policy may be ACTIVE in the registry, but the paymaster owner has not allowlisted it, so it cannot spend the paymaster's EntryPoint deposit.`,
      GasPassErrorCode.POLICY_INACTIVE,
      {
        details: { policyId: a[0] },
        revertName: n,
      },
    ),
  WrongPaymasterBound: (a, n) =>
    new InvalidPaymasterDataError(
      `Policy ${String(a[0])} is bound to a different paymaster (${String(a[2])}); this paymaster (${String(a[1])}) cannot sponsor it.`,
      { details: { policyId: a[0], expected: a[1], actual: a[2] }, revertName: n },
    ),
  WrongPaymasterInData: (a, n) =>
    new InvalidPaymasterDataError(
      `paymasterAndData names paymaster ${String(a[1])}, but the validating paymaster is ${String(a[0])}.`,
      { details: { expected: a[0], actual: a[1] }, revertName: n },
    ),
  InvalidPaymasterData: (_a, n) =>
    new InvalidPaymasterDataError(
      'paymasterAndData is malformed: expected 116 bytes (paymaster + pmVerificationGasLimit + pmPostOpGasLimit + abi.encode(policyId, validUntil)); the 84-byte legacy format (abi.encode(policyId) only) is accepted only while legacyPaymasterDataAllowed is true.',
      { revertName: n },
    ),
  UserNotAuthorized: (a, n) =>
    new UserNotAuthorizedError(`User ${String(a[1])} is not authorized under policy ${String(a[0])} (or the authorization expired / was revoked).`, {
      details: { policyId: a[0], user: a[1] },
      revertName: n,
    }),
  // S1-02 fix (Day 1 hardening): reserve() for a user with no
  // authorization under the policy (Sybil budget-lock / hash-squat).
  UserNotAuthorizedForReservation: (a, n) =>
    new UserNotAuthorizedError(
      `User ${String(a[1])} is not authorized under policy ${String(a[0])}, so no reservation can be created for them — authorize the user (registry grant or scoped grant) before pre-reserving.`,
      {
        details: { policyId: a[0], user: a[1] },
        revertName: n,
      },
    ),
  EntitlementInvalid: (a, n) =>
    new EntitlementInvalidError(
      `User ${String(a[1])} does not currently hold a valid entitlement for policy ${String(a[0])} (missing, expired, or transferred away).`,
      { details: { policyId: a[0], user: a[1] }, revertName: n },
    ),
  // --- Paymaster: allowlist / execution shape (check 6) ---
  TargetNotAllowed: (a, n) =>
    new TargetNotAllowedError(`Call target ${String(a[0])} is not allowlisted under the policy.`, {
      details: { target: a[0] },
      revertName: n,
    }),
  ProtectedTarget: (a, n) =>
    new TargetNotAllowedError(
      `Call target ${String(a[0])} is a protected contract (paymaster, registry, EntryPoint, or stream controller) and can never be allowlisted.`,
      { details: { target: a[0] }, revertName: n },
    ),
  SelectorNotAllowed: (a, n) =>
    new SelectorNotAllowedError(`Function selector ${String(a[0])} is not allowlisted under the policy.`, {
      details: { selector: a[0] },
      revertName: n,
    }),
  UnknownExecutionShape: (_a, n) =>
    new InvalidExecutionError(
      'The account callData is not a SimpleAccount-style execute / executeBatch call; the paymaster rejects it.',
      { revertName: n },
    ),
  EmptyCallData: (_a, n) =>
    new InvalidExecutionError(
      'The inner call has empty calldata (no function selector); the paymaster rejects value-only sponsored calls.',
      { revertName: n },
    ),
  BatchLengthMismatch: (_a, n) =>
    new InvalidExecutionError('executeBatch destinations and calldata arrays have different lengths.', { revertName: n }),
  // --- Paymaster: gas bounds (check 7) — Pharos charges by gas_limit ---
  GasBoundExceeded: (a, n) =>
    new GasBoundExceededError(
      `Total declared gas limit ${fmtWei(a[0])} exceeds the policy's maxGasPerTx ${fmtWei(a[1])}. On Pharos the sponsor is charged by gas_limit, so the bound is enforced on declared limits.`,
      { details: { totalGasLimit: a[0], maxGasPerTx: a[1] }, revertName: n },
    ),
  CallGasLimitExceeded: (a, n) =>
    new GasBoundExceededError(`callGasLimit ${fmtWei(a[0])} exceeds the policy's per-component cap ${fmtWei(a[1])}.`, {
      details: { callGasLimit: a[0], cap: a[1] },
      revertName: n,
    }),
  VerificationGasLimitExceeded: (a, n) =>
    new GasBoundExceededError(
      `verificationGasLimit ${fmtWei(a[0])} exceeds the policy's per-component cap ${fmtWei(a[1])}.`,
      { details: { verificationGasLimit: a[0], cap: a[1] }, revertName: n },
    ),
  PreVerificationGasExceeded: (a, n) =>
    new GasBoundExceededError(
      `preVerificationGas ${fmtWei(a[0])} exceeds the policy's per-component cap ${fmtWei(a[1])}.`,
      { details: { preVerificationGas: a[0], cap: a[1] }, revertName: n },
    ),
  // --- Paymaster: Finding 1 gas floors (validation) ---
  // The UserOp declares less paymaster gas than the measured floors
  // (VALIDATION_GAS_FLOOR 300k / POST_OP_GAS_FLOOR 650k); rejected at
  // validation so settlement cannot fail silently. Args per
  // GasPassPaymaster.sol: (uint256 declared, uint256 floor).
  PmVerificationGasTooLow: (a, n) =>
    new PaymasterGasFloorError(
      `Declared paymaster verification gas ${fmtWei(a[0])} is below the enforced floor ${fmtWei(a[1])} (Finding 1: validation could not complete inside the declared limit, so the op is rejected at validation instead of failing at settlement). Check the SDK's configured paymaster gas floors (PAYMASTER_VERIFICATION_GAS_FLOOR in config.ts) — the SDK clamps bundler estimates up to the floor, so a value below the floor means the config or the estimate predates the fix.`,
      GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW,
      { details: { declared: a[0], floor: a[1] }, revertName: n },
    ),
  PmPostOpGasTooLow: (a, n) =>
    new PaymasterGasFloorError(
      `Declared postOp gas ${fmtWei(a[0])} is below the enforced floor ${fmtWei(a[1])} (Finding 1: postOp could not complete inside the declared limit, so settlement would fail and the spend would go unrecorded). Check the SDK's configured paymaster gas floors (PAYMASTER_POST_OP_GAS_FLOOR in config.ts) — the SDK clamps bundler estimates up to the floor, so a value below the floor means the config or the estimate predates the fix.`,
      GasPassErrorCode.PM_POST_OP_GAS_TOO_LOW,
      { details: { declared: a[0], floor: a[1] }, revertName: n },
    ),
  // --- Paymaster: spending (checks 8–9) ---
  MaxSpendPerTxExceeded: (a, n) =>
    new MaxSpendPerTxExceededError(
      `Worst-case cost ${fmtWei(a[0])} wei exceeds the policy's maxSpendPerTx ${fmtWei(a[1])} wei.`,
      { details: { worstCaseCost: a[0], maxSpendPerTx: a[1] }, revertName: n },
    ),
  InsufficientQuota: (a, n) =>
    new QuotaExceededError(
      `Worst-case cost ${fmtWei(a[0])} wei exceeds the user's remaining quota ${fmtWei(a[1])} wei under this policy.`,
      GasPassErrorCode.QUOTA_EXCEEDED,
      { details: { worstCaseCost: a[0], available: a[1] }, revertName: n },
    ),
  InsufficientDailySpend: (a, n) =>
    new QuotaExceededError(
      `Worst-case cost ${fmtWei(a[0])} wei exceeds the user's remaining daily spend ${fmtWei(a[1])} wei under this policy.`,
      GasPassErrorCode.DAILY_SPEND_EXCEEDED,
      { details: { worstCaseCost: a[0], available: a[1] }, revertName: n },
    ),
  DefenderQuotaCheckFailed: (a, n) =>
    new QuotaExceededError(
      `The SelfDefendingController's independent quota check failed for user ${String(a[1])} under policy ${String(a[0])}.`,
      GasPassErrorCode.QUOTA_EXCEEDED,
      { details: { policyId: a[0], user: a[1] }, revertName: n },
    ),
  InsufficientBudget: (a, n) =>
    new SponsorBudgetExhaustedError(
      `Worst-case cost ${fmtWei(a[0])} wei exceeds the sponsor's remaining budget ${fmtWei(a[1])} wei for this policy.`,
      { details: { worstCaseCost: a[0], available: a[1] }, revertName: n },
    ),
  GlobalCapExceeded: (a, n) =>
    new SponsorBudgetExhaustedError(
      `Worst-case cost ${fmtWei(a[0])} wei exceeds the system's global spend cap.`,
      { details: { worstCaseCost: a[0] }, revertName: n },
    ),
  // --- Paymaster: rate limits (check 10) ---
  RateLimited: (a, n) =>
    new RateLimitedError(`User ${String(a[1])} is rate-limited under policy ${String(a[0])} (tx-count / time-window cap).`, {
      details: { policyId: a[0], user: a[1] },
      revertName: n,
    }),
  // --- Paymaster: streams (R-1) ---
  StreamDebitFailed: (a, n) =>
    new StreamCancelledError(
      `Stream ${String(a[0])} could not be debited ${fmtWei(a[1])} wei at settlement — it was cancelled between validation and inclusion (R-1), so postOp reverts instead of falling back to the base ledger.`,
      { details: { streamId: a[0], amount: a[1] }, revertName: n },
    ),
  StreamControllerNotConfigured: (_a, n) =>
    new StreamError('No stream controller is configured on the paymaster, but the policy expects stream quota.', { revertName: n }),
  StreamControllerInvalid: (_a, n) =>
    new StreamError('The configured stream controller has no code or is not a valid stream controller.', { revertName: n }),
  StreamNotFound: (a, n) =>
    new StreamError(`Stream ${String(a[0])} does not exist.`, { details: { streamId: a[0] }, revertName: n }),
  StreamSpenderNotAuthorized: (a, n) =>
    new StreamError(`The paymaster (${String(a[1])}) is not an authorized spender on stream ${String(a[0])}.`, {
      details: { streamId: a[0], spender: a[1] },
      revertName: n,
    }),
  // --- Reservation (ERC-7562 R8, SponsorshipReservation.sol) ---
  // Args per the contract: ReservationAlreadyExists(bytes32),
  // ReservationNotFound(bytes32), InvalidReservationStatus(bytes32,
  // uint8), InvalidReservationAmount(uint256),
  // ReservationExpiryInvalid(uint256), ReservationExceedsMaxSpend
  // (uint256, uint256), InsufficientQuotaForReservation(uint256,
  // uint256), ReservationStreamCancelled(bytes32),
  // ReservationStreamNotConfigured(), ReservationStreamNotFound(bytes32),
  // ReservationStreamMismatch(bytes32, bytes32),
  // InsufficientBudgetForReservation(uint256, uint256),
  // InsufficientDailySpendForReservation(uint256, uint256),
  // TooManyLiveReservations(bytes32, address, uint256),
  // ReservationExpiryReadFailed(bytes32), ReservationNotConfigured(),
  // CallerNotReserver(address), CallerNotPaymaster(address). Note:
  // PolicyNotActive is already mapped above (same name, same shape, in
  // the paymaster too).
  ReservationAlreadyExists: (a, n) =>
    new ReservationAlreadyExistsError(
      `A reservation already exists for userOpHash ${String(a[0])} — including terminal states (Settled / Released / Failed), which are permanent replay protection. A userOpHash can hold a reservation at most once, ever; use a fresh UserOp (new nonce) for a new reservation.`,
      { details: { userOpHash: a[0] }, revertName: n },
    ),
  ReservationNotFound: (a, n) =>
    new ReservationNotFoundError(`No reservation exists for userOpHash ${String(a[0])}.`, {
      details: { userOpHash: a[0] },
      revertName: n,
    }),
  InvalidReservationStatus: (a, n) =>
    new ReservationInvalidStatusError(
      `Reservation ${String(a[0])} is in status ${String(a[1])}, which does not allow this transition (markValidated needs Pending; release / markFailed need Pending or Reserved; settle needs Pending or Reserved).`,
      { details: { userOpHash: a[0], status: a[1] }, revertName: n },
    ),
  InvalidReservationAmount: (a, n) =>
    new ReservationAmountError(`Reservation amount ${fmtWei(a[0])} is invalid (must be > 0).`, GasPassErrorCode.RESERVATION_INVALID_AMOUNT, {
      details: { amount: a[0] },
      revertName: n,
    }),
  ReservationExpiryInvalid: (a, n) =>
    new ReservationExpiryError(
      `Reservation expiry ${fmtWei(a[0])} is invalid (must be in the future and within MAX_RESERVATION_TTL 3600 s; releaseExpired also reverts with this when the reservation has not expired yet).`,
      GasPassErrorCode.RESERVATION_EXPIRY_INVALID,
      { details: { expiresAt: a[0] }, revertName: n },
    ),
  ReservationExceedsMaxSpend: (a, n) =>
    new ReservationAmountError(
      `Reservation amount ${fmtWei(a[0])} exceeds the policy's maxSpendPerTx ${fmtWei(a[1])}.`,
      GasPassErrorCode.RESERVATION_EXCEEDS_MAX_SPEND,
      { details: { amount: a[0], maxSpendPerTx: a[1] }, revertName: n },
    ),
  InsufficientQuotaForReservation: (a, n) =>
    new ReservationAmountError(
      `Reservation amount ${fmtWei(a[0])} exceeds the free quota ${fmtWei(a[1])} (available minus already-committed reservations).`,
      GasPassErrorCode.RESERVATION_INSUFFICIENT_QUOTA,
      { details: { amount: a[0], available: a[1] }, revertName: n },
    ),
  // Phase 8.5 (8.5-LOW-5): the reservation named a stream that is not
  // the paymaster-linked stream for (policyId, user).
  ReservationStreamMismatch: (a, n) =>
    new ReservationError(
      `Reservation names stream ${String(a[0])}, but the paymaster links stream ${String(a[1])} for this (policy, user) — a reservation may only draw on the linked stream (or on no stream when nothing is linked).`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { streamId: a[0], linkedStreamId: a[1] }, revertName: n },
    ),
  // Phase 8.5 (8.5-LOW-6): reserve-time budget / daily mirrors of the
  // paymaster's checks 8–9.
  InsufficientBudgetForReservation: (a, n) =>
    new SponsorBudgetExhaustedError(
      `Reservation amount ${fmtWei(a[0])} exceeds the free sponsor budget ${fmtWei(a[1])} (remaining budget minus reservations already committed across all users of the policy) — the reservation could never validate.`,
      { details: { amount: a[0], freeBudget: a[1] }, revertName: n },
    ),
  InsufficientDailySpendForReservation: (a, n) =>
    new QuotaExceededError(
      `Reservation amount ${fmtWei(a[0])} exceeds the free daily spend ${fmtWei(a[1])} (remaining daily spend minus this user's already-committed reservations) — the reservation could never validate.`,
      GasPassErrorCode.DAILY_SPEND_EXCEEDED,
      { details: { amount: a[0], freeDailySpend: a[1] }, revertName: n },
    ),
  // Phase 8.5 (8.5-LOW-4): the per-(policy, user) live-reservation cap.
  TooManyLiveReservations: (a, n) =>
    new ReservationError(
      `Policy ${String(a[0])} already has ${String(a[2])} live reservations for user ${String(a[1])} (the per-user cap) — release some (releaseAll frees them in one transaction) or wait for expiry before reserving again.`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { policyId: a[0], user: a[1], limit: a[2] }, revertName: n },
    ),
  ReservationStreamCancelled: (a, n) =>
    new ReservationError(
      `Stream ${String(a[0])} is cancelled — a reservation can never be created or settled against a cancelled stream (R-1).`,
      GasPassErrorCode.RESERVATION_STREAM_CANCELLED,
      { details: { streamId: a[0] }, revertName: n },
    ),
  ReservationStreamNotConfigured: (_a, n) =>
    new ReservationError(
      'No stream controller is configured on the reservation contract, but the reservation names a stream.',
      GasPassErrorCode.RESERVATION_ERROR,
      { revertName: n },
    ),
  ReservationStreamNotFound: (a, n) =>
    new ReservationError(`Stream ${String(a[0])} does not exist.`, GasPassErrorCode.RESERVATION_ERROR, {
      details: { streamId: a[0] },
      revertName: n,
    }),
  ReservationNotConfigured: (_a, n) =>
    new ReservationNotConfiguredError(
      'No reservation contract is configured (the paymaster reservation address is 0, or the registry address holds no code).',
      { revertName: n },
    ),
  CallerNotReserver: (a, n) =>
    new ReservationCallerNotAuthorizedError(
      `Caller ${String(a[0])} is not an authorized reserver for this reservation contract (and is not the reservation's user). The owner must grant the reserver role (setReserver) before the SDK can pre-reserve — reserve() is a transaction sent from the wallet account.`,
      { details: { caller: a[0] }, revertName: n },
    ),
  // Phase 8.4: mandatory reservation missing / invalid / expired /
  // under-reserved for this UserOp hash (paymaster check 10b).
  ReservationRequired: (a, n) =>
    new ReservationRequiredError(
      `Policy ${String(a[0])} requires a mandatory pre-reservation, but no valid reservation exists for UserOp ${String(a[1])} (missing, wrong policy/user, terminal status, expired, or committed for less than the worst-case cost).`,
      { details: { policyId: a[0], userOpHash: a[1] }, revertName: n },
    ),
  // Phase 8.5 (8.5-LOW-7): the reservation layer is wired but its
  // `reservationExpiry` read failed or is not implemented — the
  // F-EPOCH-1 validUntil clamp depends on it, so a mandatory
  // policy's op fails closed instead of being admitted unclamped.
  ReservationExpiryReadFailed: (a, n) =>
    new ReservationError(
      `The reservation layer could not be read for UserOp ${String(a[0])} (reservationExpiry failed or is not implemented — foreign / pre-fix reservation contract). A mandatory policy's op cannot be admitted without the F-EPOCH-1 expiry clamp.`,
      GasPassErrorCode.RESERVATION_ERROR,
      { details: { userOpHash: a[0] }, revertName: n },
    ),
  CallerNotPaymaster: (a, n) =>
    new ReservationCallerNotAuthorizedError(
      `Caller ${String(a[0])} is not the configured paymaster — only the paymaster may call settle().`,
      { details: { caller: a[0] }, revertName: n },
    ),
  ZeroAddress: (_a, n) =>
    new ValidationError('A zero address was supplied where a real address is required.', { details: { revertName: n } }),
  // Phase 8.5 (8.5-MED-1): ERC-7562 safe-mode stake minimums.
  // (ConfigurationError takes no revertName option — the decoded
  // args are in details.)
  StakeBelowMinimum: (a, n) =>
    new ConfigurationError(
      `Stake ${fmtWei(a[0])} is below the paymaster's safe-mode minimum stake ${fmtWei(a[1])} — a paymaster that reads non-associated storage must be staked (see the deployment runbook for the recommended >= 1 PHRS stake).`,
      { details: { staked: a[0], minimum: a[1], revertName: n } },
    ),
  UnstakeDelayBelowMinimum: (a, n) =>
    new ConfigurationError(
      `Unstake delay ${String(a[0])} s is below the paymaster's safe-mode minimum ${String(a[1])} s (the runbook recommends >= 24 h).`,
      { details: { delaySec: a[0], minimum: a[1], revertName: n } },
    ),
  // --- Paymaster: misc ---
  DirectSponsorshipNotSupported: (_a, n) =>
    new InvalidPaymasterDataError('Direct (non-ERC-4337) sponsorship is not supported; submit a UserOp through a bundler.', {
      revertName: n,
    }),
  CallerNotEntryPoint: (_a, n) =>
    new InvalidPaymasterDataError('validatePaymasterUserOp was called by someone other than the EntryPoint.', { revertName: n }),
  // --- Registry (activate() path) ---
  PolicyNotFound: (a, n) =>
    new PolicyInactiveError(`Policy ${String(a[0])} does not exist in the registry.`, GasPassErrorCode.POLICY_NOT_FOUND, {
      details: { policyId: a[0] },
      revertName: n,
    }),
  PolicyExpired: (a, n) =>
    new PolicyInactiveError(`Policy ${String(a[0])} has expired.`, GasPassErrorCode.POLICY_EXPIRED, {
      details: { policyId: a[0] },
      revertName: n,
    }),
  // Contract declaration (GasPassRegistry.sol):
  // `error InvalidStatusTransition(bytes32 policyId, PolicyStatus from, string action)`
  // — a[0] is the policy, a[1] the status it is IN, a[2] the attempted
  // action. (Previously read a[2]/a[3]: "from" was the action string
  // and "action" was always undefined.)
  InvalidStatusTransition: (a, n) =>
    new PolicyInactiveError(
      `Policy ${String(a[0])} cannot move from ${policyStatusName(a[1])}: ${sanitizeErrorText(String(a[2] ?? ''))}.`,
      GasPassErrorCode.POLICY_INACTIVE,
      { details: { policyId: a[0], from: a[1], action: typeof a[2] === 'string' ? sanitizeErrorText(a[2]) : a[2] }, revertName: n },
    ),
  NotSponsorOrAdmin: (a, n) =>
    new NotAuthorizedCallerError(
      `Caller ${String(a[0])} is not the sponsor of policy ${String(a[1])} or an admin; only the sponsor/admin can authorize users.`,
      { details: { caller: a[0], policyId: a[1] }, revertName: n },
    ),
  AuthorizationExpiryInPast: (_a, n) =>
    new GasPassError(
      GasPassErrorCode.AUTHORIZATION_EXPIRY_IN_PAST,
      'The authorization expiry is in the past; use 0 for no expiry or a future timestamp.',
      { revertName: n },
    ),
  ZeroUser: (_a, n) =>
    new ValidationError('Cannot authorize the zero address.', { details: { revertName: n } }),
  // --- EntryPoint v0.7 (FailedOp wraps paymaster validation failures) ---
  FailedOp: (a, n) => {
    const reason = String(a[1] ?? '');
    const aa = matchAaReason(reason);
    if (aa) return aa;
    return new GasPassError(
      GasPassErrorCode.UNKNOWN_ERROR,
      `EntryPoint rejected the UserOp (op ${String(a[0])}): ${sanitizeErrorText(reason) || 'no reason given'}.`,
      { details: { opIndex: a[0], reason: sanitizeErrorText(reason) }, revertName: n },
    );
  },
  FailedOpWithRevert: (a, n) => {
    // args: (opIndex, reason, revertData) — the inner revert data is the
    // paymaster/registry revert; decode it recursively.
    const inner = a[2];
    if (typeof inner === 'string' && inner.startsWith('0x') && inner.length >= 10) {
      const decoded = tryDecodeRevertData(inner as Hex);
      if (decoded) return decoded;
    }
    const aa = matchAaReason(String(a[1] ?? ''));
    if (aa) return aa;
    return new GasPassError(
      GasPassErrorCode.UNKNOWN_ERROR,
      `EntryPoint rejected the UserOp (op ${String(a[0])}): ${sanitizeErrorText(String(a[1] ?? 'no reason given'))}.`,
      { details: { opIndex: a[0], reason: typeof a[1] === 'string' ? sanitizeErrorText(a[1]) : a[1] }, revertName: n },
    );
  },
};

/** ERC-4337 `AAxx` reason strings → typed errors (EntryPoint v0.7.0). */
const AA_REASONS: Record<string, (reason: string) => GasPassError> = {
  AA21: (r) => new AccountFundingError(`The smart account did not pay its prefund (AA21): ${r}`),
  AA25: (r) => new ReplayDetectedError(`Invalid account nonce — this UserOp was already executed or the nonce is stale (AA25): ${r}`),
  AA31: (r) => new PaymasterDepositTooLowError(`The paymaster's EntryPoint deposit is too low to cover the UserOp (AA31): ${r}`),
  AA32: (r) => new PaymasterValidationExpiredError(`The paymaster validation window expired or is not yet due (AA32): ${r}`),
  AA33: (r) =>
    new GasPassError(
      GasPassErrorCode.UNKNOWN_ERROR,
      `The paymaster reverted during validation (AA33): ${r}. The inner revert (if any) is reported by the bundler separately.`,
    ),
  AA34: (r) => new SignatureError(`The account signature failed validation (AA34): ${r}`),
  AA36: (r) =>
    new GasBoundExceededError(`The UserOp exceeded the verification gas limit (AA36): ${r}.`),
};

function matchAaReason(text: string): GasPassError | undefined {
  // Word-boundary match (Phase 8.5.84, S2): a bare /AA(\d{2})/ also
  // fires inside hex strings ('0xdeadAA25beef'), misclassifying an
  // unrelated failure as a replay.
  const m = /\bAA(\d{2})\b/.exec(text);
  if (!m) return undefined;
  const factory = Object.hasOwn(AA_REASONS, `AA${m[1]}`) ? AA_REASONS[`AA${m[1]}`] : undefined;
  return factory ? factory(sanitizeErrorText(text)) : undefined;
}

function tryDecodeRevertData(data: Hex, exactLength = false): GasPassError | undefined {
  // Odd-length hex is not a byte string (A-Z S1): viem tolerates it
  // by nibble-padding, which can turn a truncated/foreign blob
  // into a known selector.
  if (data.length % 2 !== 0) return undefined;
  try {
    const decoded = decodeErrorResult({ abi: sponsorshipErrorAbi, data });
    // Exact-length check for FREE-TEXT extraction only (A-Z S1
    // decode misclassification): a long hex blob found in prose
    // (calldata, a signature, a hash with trailing bytes) whose
    // first four bytes coincide with a known error selector
    // previously decoded as that error, with arguments read out of
    // the unrelated blob. Real revert data is exactly the
    // canonical ABI encoding of (error, args), so re-encode and
    // require the same byte length. Structured revert data (the
    // input itself, a `data` field, FailedOp inner data) keeps the
    // historical tolerance for trailing bytes — the intact args
    // still decode and garbage cannot change them.
    if (exactLength) {
      const canonical = encodeErrorResult({
        abi: sponsorshipErrorAbi,
        errorName: decoded.errorName,
        args: decoded.args as readonly unknown[],
      } as Parameters<typeof encodeErrorResult>[0]);
      if (canonical.length !== data.length) return undefined;
    }
    const factory = Object.hasOwn(ERROR_MAP, decoded.errorName)
      ? ERROR_MAP[decoded.errorName]
      : undefined;
    if (factory) return factory(decoded.args as readonly unknown[], decoded.errorName);
    return new GasPassError(
      GasPassErrorCode.UNKNOWN_ERROR,
      `Contract reverted with unmapped error ${decoded.errorName}.`,
      { details: { args: decoded.args }, revertName: decoded.errorName },
    );
  } catch {
    return undefined;
  }
}

/** Collect every plausible revert-data hex string out of an unknown error value. */
function* extractHexData(
  err: unknown,
  depth = 0,
  seen: Set<object> = new Set(),
): Generator<{ hex: Hex; exactLength: boolean }> {
  if (depth > 6 || err === null || err === undefined) return;
  if (typeof err === 'string') {
    // A string that IS revert data (structured) vs prose that
    // merely contains a hex blob (free text, exact-length only).
    const structured = /^0x[0-9a-fA-F]+$/.test(err.trim());
    const m = err.slice(0, 8192).match(/0x[0-9a-fA-F]{8,}/g);
    if (m) {
      for (const h of m) {
        // Skip bare addresses (42 chars) and hashes (66 chars) found in
        // free text (Phase 8.5.84, S2): they are identifiers, not
        // revert data, and a coincidental selector prefix would
        // misdecode them. Structured `data` fields are still yielded
        // below regardless of length.
        if (h.length === 42 || h.length === 66) continue;
        yield { hex: h as Hex, exactLength: !structured };
      }
    }
    return;
  }
  if (typeof err !== 'object') return;
  // Cycle/branch guard (deep hunt): a self-referential cause graph
  // re-walked exponentially within the depth cap.
  if (seen.has(err)) return;
  seen.add(err);
  const obj = err as Record<string, unknown>;
  // Getter-safe reads: a throwing accessor must not break the
  // never-throws contract of decodeSponsorshipError.
  const read = (key: string): unknown => {
    try {
      return obj[key];
    } catch {
      return undefined;
    }
  };
  const data = read('data');
  if (typeof data === 'string' && data.startsWith('0x')) yield { hex: data as Hex, exactLength: false };
  const cause = read('cause');
  if (cause !== undefined) yield* extractHexData(cause, depth + 1, seen);
  for (const key of ['details', 'message', 'shortMessage'] as const) {
    const value = read(key);
    if (typeof value === 'string') yield* extractHexData(value, depth + 1, seen);
  }
}

/**
 * Decode any failure — a viem error, a bundler JSON-RPC error, raw revert
 * data, or a plain message — into the most specific typed {@link GasPassError}.
 * Never throws; unknown failures become a {@link BundlerError} /
 * {@link GasPassError} with code `UNKNOWN_ERROR` and a deep-sanitized
 * copy of the original error as cause (nested credentials redacted).
 */
export function decodeSponsorshipError(err: unknown): GasPassError {
  try {
    return decodeSponsorshipErrorInner(err);
  } catch {
    // Hostile getters/proxies/toJSON (deep hunt): never-throws is
    // the contract, so any escape becomes a plain unknown.
    return new GasPassError(
      GasPassErrorCode.UNKNOWN_ERROR,
      'Unknown failure: the error value could not be inspected safely.',
    );
  }
}

function decodeSponsorshipErrorInner(err: unknown): GasPassError {
  if (err instanceof GasPassError) return err;

  // viem already decoded the revert (e.g. writeContract with the registry ABI).
  if (err instanceof BaseError) {
    const cause = (err as { cause?: unknown }).cause as Record<string, unknown> | undefined;
    const errorName = (err as unknown as { errorName?: unknown }).errorName;
    const args = (err as unknown as { args?: unknown }).args;
    if (typeof errorName === 'string' && Array.isArray(args) && Object.hasOwn(ERROR_MAP, errorName)) {
      const factory = ERROR_MAP[errorName];
      if (factory) return factory(args as readonly unknown[], errorName);
    }
    if (cause && typeof cause === 'object') {
      const cName = (cause as { errorName?: unknown }).errorName;
      const cArgs = (cause as { args?: unknown }).args;
      if (typeof cName === 'string' && Array.isArray(cArgs) && Object.hasOwn(ERROR_MAP, cName)) {
        const factory = ERROR_MAP[cName];
        if (factory) return factory(cArgs as readonly unknown[], cName);
      }
    }
  }

  // Safe stringify (Phase 8.5.84, S2): JSON.stringify throws on
  // circular structures and bigint values, which would break this
  // function's never-throws contract exactly when the failure is
  // already unusual.
  let message: string;
  if (err instanceof Error) {
    message = err.message;
  } else if (typeof err === 'string') {
    message = err;
  } else {
    try {
      message =
        JSON.stringify(err, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) ??
        'Unknown error';
    } catch {
      message = 'Unknown error (unserializable failure value)';
    }
  }

  // Raw revert data anywhere in the error (bundler `data`, viem cause chain, message).
  for (const { hex, exactLength } of extractHexData(err)) {
    const decoded = tryDecodeRevertData(hex, exactLength);
    if (decoded) return decoded;
  }

  // ERC-4337 AAxx reason strings.
  const aa = matchAaReason(message);
  if (aa) return aa;

  // Bundler JSON-RPC errors that carry no revert data.
  if (err instanceof Error) {
    return new BundlerError(`Bundler / submission failed: ${sanitizeErrorText(message)}`, { cause: sanitizeErrorValue(err) });
  }
  return new GasPassError(GasPassErrorCode.UNKNOWN_ERROR, `Unknown failure: ${sanitizeErrorText(message)}`, { cause: sanitizeErrorValue(err) });
}
