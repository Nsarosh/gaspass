/**
 * paymasterRpc.ts — ERC-7677 paymaster web-service adapter.
 *
 * GasPass sponsorship is normally driven through this SDK, but ERC-4337
 * wallets do not speak SDKs: they speak ERC-7677. An app passes a
 * paymaster service URL to the wallet via the EIP-5792
 * `paymasterService` capability, and the wallet calls
 * `pm_getPaymasterStubData` (before gas estimation) and
 * `pm_getPaymasterData` (final fields) on that URL. This module is
 * that service, as a pure JSON-RPC handler the sponsor can mount on
 * any HTTP framework: `createPaymasterRpcHandler(config)` returns
 * `(request) => Promise<response>`; it opens no socket, holds no key,
 * and signs nothing.
 *
 * Why `isFinal: true` is honest here: ERC-7677 allows skipping the
 * second call "when the paymasterData does not contain a signature".
 * GasPass `paymasterData` is exactly `abi.encode(policyId, validUntil)`
 * — no sponsor signature — so the stub IS the final data, byte for
 * byte. The handler still implements `pm_getPaymasterData` for
 * wallets that call it unconditionally.
 *
 * Authorization boundary (read before hosting): because paymasterData
 * carries no signature, anyone can construct it without this service;
 * sponsorship is authorized on-chain by the policy (allowlisted
 * sender/target/selector, caps, budget), never by possession of
 * paymasterData. This handler therefore does NOT widen who can be
 * sponsored — but it must not narrow it silently either, so it pins
 * chain, EntryPoint and policy, rejects a context asking for a
 * different policy, and offers an `authorize` hook for sponsor-side
 * gating (rate limits, app allowlists) before answering.
 *
 * Clock: `validUntil` is enforced against chain time on-chain. The
 * default clock is wall time; the >=60 s validity window absorbs
 * normal skew, but a sponsor who can read the latest block timestamp
 * should inject it via `nowSeconds` for an exact anchor.
 */
import { getAddress, isAddress, isHex, toHex, type Address, type Hex } from 'viem';
import {
  DEFAULT_VALIDITY_WINDOW_SECONDS,
  ENTRYPOINT_V07_ADDRESS,
  MAX_VALIDITY_WINDOW_SECONDS,
  MIN_VALIDITY_WINDOW_SECONDS,
  PAYMASTER_POST_OP_GAS_FLOOR,
  PAYMASTER_VERIFICATION_GAS_FLOOR,
  PHAROS_ATLANTIC_CHAIN_ID,
} from './config.js';
import { ConfigurationError, sanitizeErrorText } from './errors.js';
import { computeValidUntil, encodePaymasterData } from './userOp.js';
import {
  MAX_UINT128,
  assertNonZeroAddress,
  assertNonZeroBytes32,
  assertSecureHttpUrl,
  describeUnknownKey,
} from './validation.js';

/** The unsigned UserOperation shape ERC-7677 wallets send (v0.7 fields). */
export interface PaymasterRpcUserOperation {
  sender: Address;
  nonce?: Hex;
  callData?: Hex;
  [field: string]: unknown;
}

export interface PaymasterRpcConfig {
  /** GasPassPaymaster address returned to wallets. Required, no default. */
  paymasterAddress: Address;
  /** Policy every answer sponsors. Mutually exclusive with `resolvePolicyId`. */
  policyId?: Hex;
  /** Resolve the policy per request (e.g. from context). Mutually exclusive with `policyId`. */
  resolvePolicyId?: (
    context: Record<string, unknown>,
    userOperation: PaymasterRpcUserOperation,
  ) => Hex | Promise<Hex>;
  /** EntryPoint wallets must name. Default: canonical v0.7. */
  entryPointAddress?: Address;
  /** Chain wallets must name (hex in the request). Default: Pharos Atlantic 688689. */
  chainId?: number;
  /** validUntil window in seconds, 60..3600. Default: 900. */
  validityWindowSeconds?: number;
  /** Paymaster validation gas returned. Default: contract floor 300_000. Never below the floor. */
  paymasterVerificationGasLimit?: bigint;
  /** Paymaster postOp gas returned (ERC-7677: MUST return for v0.7). Default: floor 650_000. */
  paymasterPostOpGasLimit?: bigint;
  /** Sponsor display info; `icon` MUST be a data URI per ERC-7677. */
  sponsor?: { name: string; icon?: string };
  /** Sponsor-side gate; return false to refuse sponsorship for this op. */
  authorize?: (
    userOperation: PaymasterRpcUserOperation,
    context: Record<string, unknown>,
  ) => boolean | Promise<boolean>;
  /** Clock override (unix seconds); inject chain time when available. */
  nowSeconds?: () => bigint;
}

export interface PaymasterRpcResult {
  paymaster: Address;
  paymasterData: Hex;
  paymasterVerificationGasLimit: Hex;
  paymasterPostOpGasLimit: Hex;
  sponsor?: { name: string; icon?: string };
  /** Only on stub responses: true — no second call needed (no signature in paymasterData). */
  isFinal?: boolean;
}

export type PaymasterRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: PaymasterRpcResult }
  | {
      jsonrpc: '2.0';
      id: string | number | null;
      error: { code: number; message: string; data?: unknown };
    };

class RpcRejection extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const invalidParams = (message: string): RpcRejection => new RpcRejection(-32602, message);

/**
 * Bounded deep snapshot of a JSON-shaped request value (bug-hunt
 * round 2): the ERC-7677 handler previously handed the caller's
 * userOperation/context objects to hooks by reference with no
 * size/depth bound — a deeply nested context overflowed hooks that
 * stringify it, a huge callData/string amplified memory, getters
 * could answer differently on the read that matters, and a
 * `toJSON` could rewrite the validated policyId at serialization
 * time. Only plain JSON data survives: plain objects/arrays,
 * strings, finite numbers, booleans, null; getters, symbol keys,
 * non-enumerable properties, class instances (Date/Map/...),
 * functions (incl. toJSON), bigint/undefined and cycles refuse.
 * Depth, node count and string length are all bounded.
 */
function snapshotJson(
  value: unknown,
  label: string,
  bounds: { maxDepth: number; maxNodes: number; maxString: number },
): unknown {
  let nodes = 0;
  const seen = new Set<object>();
  const walk = (v: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > bounds.maxNodes || depth > bounds.maxDepth) {
      throw invalidParams(`${label} is too large or too deeply nested.`);
    }
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      if (v.length > bounds.maxString) {
        throw invalidParams(`${label} contains a string above the ${bounds.maxString}-character bound.`);
      }
      return v;
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw invalidParams(`${label} must contain only finite JSON numbers.`);
      return v;
    }
    if (Array.isArray(v) || (v !== null && typeof v === 'object')) {
      if (seen.has(v)) throw invalidParams(`${label} is circular; JSON values only.`);
      if (!Array.isArray(v)) {
        const proto: unknown = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) {
          throw invalidParams(`${label} must contain plain JSON objects only.`);
        }
      }
      if (Object.getOwnPropertySymbols(v).length > 0) {
        throw invalidParams(`${label} must not contain symbol-keyed properties.`);
      }
      seen.add(v);
      try {
        if (Array.isArray(v)) {
          if (Object.keys(v).length !== v.length) {
            throw invalidParams(`${label} arrays must be dense JSON arrays.`);
          }
          return v.map((item) => walk(item, depth + 1));
        }
        const entries: Array<[string, unknown]> = [];
        for (const key of Object.getOwnPropertyNames(v)) {
          if (key.length > 256) throw invalidParams(`${label} contains an over-long key.`);
          const desc = Object.getOwnPropertyDescriptor(v, key);
          if (desc === undefined || !desc.enumerable || !('value' in desc)) {
            throw invalidParams(`${label} must contain plain JSON data, not getters or hidden properties.`);
          }
          entries.push([key, walk(desc.value, depth + 1)]);
        }
        return Object.fromEntries(entries);
      } finally {
        seen.delete(v);
      }
    }
    throw invalidParams(`${label} must contain JSON values only.`);
  };
  return walk(value, 0);
}

function parseUserOperation(value: unknown): PaymasterRpcUserOperation {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidParams('params[0] (userOperation) must be an object.');
  }
  const op = value as Record<string, unknown>;
  if (typeof op.sender !== 'string' || !isAddress(op.sender)) {
    throw invalidParams('userOperation.sender must be a valid address.');
  }
  if (getAddress(op.sender) === '0x0000000000000000000000000000000000000000') {
    throw invalidParams('userOperation.sender must not be the zero address.');
  }
  // Even length required (Round 18, same rule assertHex enforces):
  // viem's isHex accepts odd-length '0x123', which is not a byte
  // string — answering isFinal for calldata no encoder can emit
  // verbatim would sponsor a different op than the wallet showed.
  // Empty '0x' stays allowed: ERC-7677 stub calls may carry dummy
  // calldata during gas estimation.
  if (
    op.callData !== undefined &&
    (typeof op.callData !== 'string' || !isHex(op.callData) || op.callData.length % 2 !== 0)
  ) {
    throw invalidParams('userOperation.callData must be even-length hex bytes.');
  }
  if (
    op.nonce !== undefined &&
    (typeof op.nonce !== 'string' ||
      !/^0x[0-9a-fA-F]+$/.test(op.nonce) ||
      op.nonce.length > 2 + 64)
  ) {
    throw invalidParams('userOperation.nonce must be a hex quantity fitting uint256.');
  }
  return { ...op, sender: getAddress(op.sender) } as PaymasterRpcUserOperation;
}

/**
 * True only for an SVG data URI with no scriptable content (A-Z
 * S1). Decodes base64 / percent-encoded payloads and refuses
 * script elements, event-handler attributes, foreignObject,
 * javascript: or external hrefs, and DOCTYPE/ENTITY (XXE /
 * entity-expansion in XML parsers). Undecodable payloads refuse.
 */
function isBenignSvgDataUri(icon: string): boolean {
  const comma = icon.indexOf(',');
  if (comma === -1) return false;
  const meta = icon.slice(0, comma).toLowerCase();
  const payload = icon.slice(comma + 1);
  let svg: string;
  try {
    if (meta.includes(';base64')) {
      const binary = atob(payload.replace(/\s/g, ''));
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      svg = new TextDecoder().decode(bytes);
    } else {
      svg = decodeURIComponent(payload);
    }
  } catch {
    return false;
  }
  // Entity-decode before checking (bug-hunt round 2, HIGH): XML/HTML
  // parsers decode character references in attribute values, so
  // href="&#106;avascript:..." or href="jav&#x09;ascript:..." is a
  // javascript: URL to the parser but invisible to a raw regex.
  // Decode numeric (dec/hex) and the common named references,
  // repeatedly for double-encoding, then check the decoded text.
  const named: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':',
    tab: '\t', newline: '\n', sol: '/', bsol: '\\', equals: '=',
    lpar: '(', rpar: ')', semi: ';', num: '#',
  };
  for (let round = 0; round < 3; round += 1) {
    const decoded = svg
      .replace(/&#x([0-9a-fA-F]+);?/g, (_m, hex: string) => {
        const n = parseInt(hex, 16);
        return n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
      .replace(/&#(\d+);?/g, (_m, dec: string) => {
        const n = parseInt(dec, 10);
        return n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
      .replace(/&([A-Za-z]+);/g, (m, name: string) => named[name.toLowerCase()] ?? m);
    if (decoded === svg) break;
    svg = decoded;
  }
  if (!/<svg[\s/>]/i.test(svg)) return false;
  // Scriptable elements. The separator class includes '/' (bug-hunt
  // round 2): HTML parsing treats <svg/onload=...> and
  // <script/src=...> as the element with attributes, so requiring
  // whitespace after the tag name / before an attribute was a bypass.
  if (
    /<!doctype|<!entity|<\?xml-stylesheet/i.test(svg) ||
    /<(?:script|foreignobject|iframe|object|embed|a|animate|set|handler|form|base|link|meta|mpath|discard)[\s/>]/i.test(svg)
  ) {
    return false;
  }
  // Event-handler attributes, whitespace- or slash-separated.
  if (/[\s/]on\w+\s*=/i.test(svg)) return false;
  // href/src-style attributes: quoted OR unquoted (bug-hunt round 2:
  // <image href=https://evil> bypassed the quote-requiring check).
  // Only same-document fragments (#id) and raster data URIs are
  // benign references for an icon; every scheme (javascript:,
  // https:, data:text/html, //host, relative paths) refuses.
  const refRe =
    /[\s/](?:xlink:href|href|src|srcset|poster|action|formaction|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (let m = refRe.exec(svg); m !== null; m = refRe.exec(svg)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').replace(/[\u0000-\u0020\u007f]/g, '');
    if (raw.startsWith('#')) continue;
    if (/^data:image\/(?:png|jpeg|gif|webp);/i.test(raw)) continue;
    return false;
  }
  // CSS references: only url(#fragment) is benign; @import and
  // expression() never are.
  if (/@import|expression\s*\(/i.test(svg)) return false;
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi;
  for (let m = urlRe.exec(svg); m !== null; m = urlRe.exec(svg)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim().replace(/[\u0000-\u0020\u007f]/g, '');
    if (!raw.startsWith('#')) return false;
  }
  return true;
}

/**
 * Build the ERC-7677 handler. Configuration is validated eagerly and
 * throws {@link ConfigurationError}; per-request failures are returned
 * as JSON-RPC errors, never thrown, so the handler can sit directly
 * behind an HTTP route.
 */
export function createPaymasterRpcHandler(
  config: PaymasterRpcConfig,
): (request: unknown) => Promise<PaymasterRpcResponse> {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new ConfigurationError(
      `createPaymasterRpcHandler expects a config object, got ${config === null ? 'null' : typeof config}.`,
    );
  }
  // Unknown keys are a typo, not a feature (Round 18; same rule the
  // EIP-5792 options got in Round 15): `validtyWindowSeconds` would
  // otherwise fall back to the default window silently, and a
  // misspelled `authorize` would drop the sponsor's gate entirely.
  const CONFIG_KEYS = new Set([
    'paymasterAddress', 'policyId', 'resolvePolicyId', 'entryPointAddress',
    'chainId', 'validityWindowSeconds', 'paymasterVerificationGasLimit',
    'paymasterPostOpGasLimit', 'sponsor', 'authorize', 'nowSeconds',
  ]);
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.has(key)) {
      throw new ConfigurationError(
        `Unknown createPaymasterRpcHandler config key: ${describeUnknownKey(key)} (typo? it would otherwise be ignored silently).`,
      );
    }
  }
  for (const hook of ['resolvePolicyId', 'authorize', 'nowSeconds'] as const) {
    if (config[hook] !== undefined && typeof config[hook] !== 'function') {
      throw new ConfigurationError(`${hook} must be a function when given.`);
    }
  }
  const paymaster = assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
  if ((config.policyId === undefined) === (config.resolvePolicyId === undefined)) {
    throw new ConfigurationError(
      'Provide exactly one of policyId (pin one policy) or resolvePolicyId (choose per request).',
    );
  }
  const pinnedPolicyId =
    config.policyId === undefined ? undefined : assertNonZeroBytes32(config.policyId, 'policyId');
  // Only `undefined` defaults (bug-hunt 2026-12-16, config.ts rule):
  // `chainId: null` / `entryPointAddress: null` fell through `??` to
  // Atlantic / the canonical EntryPoint, silently re-pointing the
  // service at an identity the sponsor never named. Null now reaches
  // the validators and throws.
  const entryPoint = assertNonZeroAddress(
    config.entryPointAddress === undefined ? ENTRYPOINT_V07_ADDRESS : config.entryPointAddress,
    'entryPointAddress',
  );
  if (paymaster.toLowerCase() === entryPoint.toLowerCase()) {
    // Same-address config (A-Z S1): the paymaster can never be the
    // EntryPoint; answering wallets with it sponsors nothing.
    throw new ConfigurationError(
      'paymasterAddress and entryPointAddress are the same address; the GasPass paymaster is a distinct deployment from the EntryPoint.',
    );
  }
  const chainId = config.chainId === undefined ? PHAROS_ATLANTIC_CHAIN_ID : config.chainId;
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new ConfigurationError(`chainId must be a positive integer, got: ${typeof chainId === 'number' ? String(chainId) : typeof chainId}.`);
  }
  const validityWindowSeconds = config.validityWindowSeconds === undefined ? DEFAULT_VALIDITY_WINDOW_SECONDS : config.validityWindowSeconds;
  if (
    !Number.isInteger(validityWindowSeconds) ||
    validityWindowSeconds < MIN_VALIDITY_WINDOW_SECONDS ||
    validityWindowSeconds > MAX_VALIDITY_WINDOW_SECONDS
  ) {
    throw new ConfigurationError(
      `validityWindowSeconds must be an integer in ${MIN_VALIDITY_WINDOW_SECONDS}..${MAX_VALIDITY_WINDOW_SECONDS}, got: ${typeof validityWindowSeconds === 'number' ? String(validityWindowSeconds) : typeof validityWindowSeconds}.`,
    );
  }
  const verificationGas = config.paymasterVerificationGasLimit === undefined ? PAYMASTER_VERIFICATION_GAS_FLOOR : config.paymasterVerificationGasLimit;
  const postOpGas = config.paymasterPostOpGasLimit === undefined ? PAYMASTER_POST_OP_GAS_FLOOR : config.paymasterPostOpGasLimit;
  // Packed v0.7 paymaster gas fields are uint128 (Round 18): a JS
  // number, or a bigint past uint128, was returned verbatim as hex
  // for the wallet/bundler to reject — or worse, truncate. Fail at
  // config time, where the sponsor can fix it.
  for (const [name, gas] of [
    ['paymasterVerificationGasLimit', verificationGas],
    ['paymasterPostOpGasLimit', postOpGas],
  ] as const) {
    if (typeof gas !== 'bigint' || gas > MAX_UINT128) {
      throw new ConfigurationError(
        `${name} must be a bigint fitting uint128 (packed v0.7 field), got: ${typeof gas === 'bigint' ? gas.toString() : typeof gas}.`,
      );
    }
  }
  if (verificationGas < PAYMASTER_VERIFICATION_GAS_FLOOR) {
    throw new ConfigurationError(
      `paymasterVerificationGasLimit ${verificationGas} is below the paymaster's enforced floor ${PAYMASTER_VERIFICATION_GAS_FLOOR}; every sponsored op would revert.`,
    );
  }
  if (postOpGas < PAYMASTER_POST_OP_GAS_FLOOR) {
    throw new ConfigurationError(
      `paymasterPostOpGasLimit ${postOpGas} is below the paymaster's enforced floor ${PAYMASTER_POST_OP_GAS_FLOOR}; every sponsored op would revert.`,
    );
  }
  if (config.sponsor !== undefined) {
    if (
      config.sponsor !== null &&
      typeof config.sponsor === 'object' &&
      Object.keys(config.sponsor).some((k) => k !== 'name' && k !== 'icon')
    ) {
      throw new ConfigurationError(
        'sponsor has unknown option(s) (allowed: name, icon); refusing to silently ignore a typo.',
      );
    }
    if (
      config.sponsor === null ||
      typeof config.sponsor !== 'object' ||
      typeof config.sponsor.name !== 'string' ||
      config.sponsor.name.length === 0 ||
      config.sponsor.name.length > 128 ||
      /[\u0000-\u001f\u007f]/.test(config.sponsor.name)
    ) {
      throw new ConfigurationError('sponsor.name must be a non-empty string of at most 128 characters with no control characters.');
    }
    // Image data URI only (Round 18): any `data:` was accepted, so
    // `data:text/html,...` would be handed to wallets as the sponsor
    // icon. ERC-7677 icons are images; bound the size too, since the
    // value rides in every response.
    if (
      config.sponsor.icon !== undefined &&
      (typeof config.sponsor.icon !== 'string' ||
        config.sponsor.icon.length > 512 * 1024 ||
        !/^data:image\/(?:png|jpeg|gif|webp|svg\+xml)[;,]/.test(config.sponsor.icon))
    ) {
      throw new ConfigurationError(
        'sponsor.icon must be an image data URI (data:image/png|jpeg|gif|webp|svg+xml, ERC-7677 MUST); remote URLs and non-image data URIs are not accepted.',
      );
    }
    if (
      typeof config.sponsor.icon === 'string' &&
      /^data:image\/svg\+xml[;,]/i.test(config.sponsor.icon) &&
      !isBenignSvgDataUri(config.sponsor.icon)
    ) {
      // SVG is XML, not a raster (A-Z S1): a script-bearing icon
      // handed to wallets is stored XSS in any surface that inlines
      // or navigates to it instead of rendering via <img>. Benign
      // SVG stays accepted; script/event-handler/foreignObject/
      // external-reference/DOCTYPE payloads are refused.
      throw new ConfigurationError(
        'sponsor.icon SVG must be a benign image: no <script>, event handlers, <foreignObject>, javascript:/external references, or DOCTYPE/ENTITY declarations. Use a raster icon (png/jpeg/gif/webp) if in doubt.',
      );
    }
  }
  // Snapshot (bughunt-s1): the sponsor object was returned by
  // reference in every response, so mutating config.sponsor after
  // creation bypassed the name/icon validation above (e.g. swapping
  // in a data:text/html icon handed to wallets).
  const sponsorSnapshot =
    config.sponsor === undefined ? undefined : Object.freeze({ ...config.sponsor });
  const nowSeconds = config.nowSeconds ?? (() => BigInt(Math.floor(Date.now() / 1000)));
  // Snapshot hooks (deep hunt 2026-12-15): reading config.authorize /
  // config.resolvePolicyId per request let a post-creation mutation
  // swap the sponsor's gate for an always-true one.
  const authorize = config.authorize;
  const resolvePolicyId = config.resolvePolicyId;

  return async (request: unknown): Promise<PaymasterRpcResponse> => {
    const req =
      request !== null && typeof request === 'object' && !Array.isArray(request)
        ? (request as Record<string, unknown>)
        : undefined;
    // JSON-RPC id bound (deep hunt): NaN/Infinity serialize to null
    // and a megabyte string is reflected verbatim; only a finite
    // number or a short string is echoed, anything else is null.
    const id =
      req !== undefined &&
      ((typeof req.id === 'number' && Number.isFinite(req.id)) ||
        (typeof req.id === 'string' && req.id.length <= 128))
        ? req.id
        : null;
    const fail = (code: number, message: string): PaymasterRpcResponse => ({
      jsonrpc: '2.0',
      id,
      error: { code, message },
    });
    try {
      if (req === undefined || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
        return fail(-32600, 'Invalid Request: expected a JSON-RPC 2.0 object with a method.');
      }
      const isStub = req.method === 'pm_getPaymasterStubData';
      if (!isStub && req.method !== 'pm_getPaymasterData') {
        return fail(-32601, `Method not found: ${sanitizeErrorText(req.method).slice(0, 64)}. This service implements ERC-7677 pm_getPaymasterStubData and pm_getPaymasterData only.`);
      }
      if (!Array.isArray(req.params) || req.params.length < 3 || req.params.length > 4) {
        throw invalidParams('params must be [userOperation, entryPoint, chainId, context?].');
      }
      const [rawOp, rawEntryPoint, rawChainId, rawContext] = req.params as unknown[];
      // Bounded snapshot before any hook sees it (bug-hunt round 2):
      // callData is the one legitimately large string (128 KiB hex
      // bound); everything else in a v0.7 op is short.
      const userOperation = parseUserOperation(
        snapshotJson(rawOp, 'params[0] (userOperation)', {
          maxDepth: 8, maxNodes: 512, maxString: 262_144,
        }),
      );
      if (typeof rawEntryPoint !== 'string' || !isAddress(rawEntryPoint)) {
        throw invalidParams('params[1] (entryPoint) must be a valid address.');
      }
      if (getAddress(rawEntryPoint).toLowerCase() !== entryPoint.toLowerCase()) {
        throw invalidParams(
          `Unsupported EntryPoint ${rawEntryPoint}; this service sponsors through ${entryPoint} (v0.7) only.`,
        );
      }
      if (
        typeof rawChainId !== 'string' ||
        !/^0x[0-9a-fA-F]+$/.test(rawChainId) ||
        rawChainId.length > 2 + 64
      ) {
        throw invalidParams('params[2] (chainId) must be a hex quantity.');
      }
      if (BigInt(rawChainId) !== BigInt(chainId)) {
        throw invalidParams(
          `Unsupported chainId ${rawChainId}; this service sponsors on chain ${chainId} only.`,
        );
      }
      if (
        rawContext !== undefined &&
        (rawContext === null || typeof rawContext !== 'object' || Array.isArray(rawContext))
      ) {
        throw invalidParams('params[3] (context) must be an object when present.');
      }
      // Snapshot (bug-hunt round 2): hooks receive this copy, so a
      // getter/toJSON cannot answer the policyId pin check one way
      // and the authorize/resolve read another, and depth/size are
      // bounded before sponsor code touches it.
      const context = (
        rawContext === undefined
          ? {}
          : snapshotJson(rawContext, 'params[3] (context)', {
              maxDepth: 8, maxNodes: 512, maxString: 8192,
            })
      ) as Record<string, unknown>;

      let policyId: Hex;
      if (pinnedPolicyId !== undefined) {
        // A context naming a different policy is a mismatch, not an
        // instruction: answering with the pinned policy would sponsor
        // something other than what the app asked for, and answering
        // with the requested one would break the sponsor's pin.
        if (
          context.policyId !== undefined &&
          (typeof context.policyId !== 'string' ||
            context.policyId.toLowerCase() !== pinnedPolicyId.toLowerCase())
        ) {
          throw invalidParams(
            'context.policyId does not match the policy this service sponsors; refusing rather than sponsoring a different policy than requested.',
          );
        }
        policyId = pinnedPolicyId;
      } else {
        policyId = assertNonZeroBytes32(
          await resolvePolicyId!(context, userOperation),
          'resolvePolicyId result',
        );
      }

      if (authorize !== undefined) {
        const authorized: unknown = await authorize(userOperation, context);
        // Strict boolean (Round 18): a hook returning 'false'/1/{}
        // is a sponsor bug — truthiness would approve sponsorship
        // the gate meant to refuse. Fail closed as internal error.
        if (typeof authorized !== 'boolean') {
          return fail(-32603, 'Internal error.');
        }
        if (!authorized) {
          return fail(-32000, 'Sponsorship refused for this UserOperation by the sponsor policy gate.');
        }
      }

      // Clock sanity (bughunt 2026-12-12): an injected clock
      // returning 0, milliseconds-since-epoch, or an absurd year
      // produced an isFinal:true answer whose validUntil was
      // already expired (AA32) or effectively unbounded. Chain time
      // for any real deployment sits in a sane unix-seconds range;
      // outside it the sponsor's clock is broken and the honest
      // answer is an internal error, not a doomed anchor.
      const now = nowSeconds();
      if (typeof now !== 'bigint' || now < 1_577_836_800n || now > 4_102_444_800n) {
        throw new Error('nowSeconds clock outside sane unix-seconds range');
      }
      const validUntil = computeValidUntil(now, validityWindowSeconds);
      const result: PaymasterRpcResult = {
        paymaster,
        paymasterData: encodePaymasterData(policyId, validUntil),
        paymasterVerificationGasLimit: toHex(verificationGas),
        paymasterPostOpGasLimit: toHex(postOpGas),
        ...(sponsorSnapshot !== undefined ? { sponsor: sponsorSnapshot } : {}),
        ...(isStub ? { isFinal: true } : {}),
      };
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      if (err instanceof RpcRejection) return fail(err.code, err.message);
      // Round 9 S1: never echo the exception to the caller. The
      // authorize/resolvePolicyId hooks are sponsor-side code whose
      // errors routinely embed config (DB URLs, upstream endpoints);
      // this handler sits behind a public HTTP route, so the wire
      // answer is generic — exactly what the example server already
      // promised ("internals never leak"). Log server-side instead.
      return fail(-32603, 'Internal error.');
    }
  };
}

/**
 * The EIP-5792 `wallet_sendCalls` capability that points a wallet at
 * a hosted ERC-7677 service (see {@link createPaymasterRpcHandler}).
 * Returns `{ paymasterService: { url, context } }` ready to merge
 * into the call's `capabilities`.
 */
export function buildPaymasterServiceCapability(
  url: string,
  context: Record<string, unknown> = {},
): { paymasterService: { url: string; context: Record<string, unknown> } } {
  if (context === null || typeof context !== 'object' || Array.isArray(context)) {
    throw new ConfigurationError('paymasterService context must be an object when given.');
  }
  // Bounded plain-JSON snapshot (bug-hunt round 2): JSON.stringify
  // invoked a caller-supplied toJSON, so the policyId validated
  // above could be swapped for a different one in the serialized
  // capability the wallet actually receives. The snapshot rejects
  // toJSON/getters/class instances outright, and policyId is
  // validated on the SNAPSHOT — the exact object handed out.
  let contextCopy: Record<string, unknown>;
  try {
    contextCopy = snapshotJson(context, 'paymasterService context', {
      maxDepth: 8, maxNodes: 512, maxString: 8192,
    }) as Record<string, unknown>;
  } catch (err) {
    throw new ConfigurationError(
      err instanceof RpcRejection
        ? err.message
        : 'paymasterService context must be plain JSON data.',
    );
  }
  if (contextCopy.policyId !== undefined) {
    assertNonZeroBytes32(contextCopy.policyId, 'paymasterService context.policyId');
  }
  return {
    paymasterService: {
      url: assertSecureHttpUrl(url, 'paymasterService url'),
      context: contextCopy,
    },
  };
}
