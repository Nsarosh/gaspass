/**
 * detectorFeed.ts — live detector/monitor evidence feed for the
 * Sponsor Intelligence screen (Limitation 1 fix: dashboard detector
 * feed was unwired, so live trend/forecast were always UNKNOWN).
 *
 * WHAT THIS IS
 * - Read-only browser ingestion of GasPass events straight from the
 *   configured Atlantic RPC (public RPC by default): singleton
 *   paymaster, per-policy unit + ScopedAuthorization proof paymasters
 *   when configured (VITE_UNIT_PAYMASTER_ADDRESS /
 *   VITE_PROOF_PAYMASTER_ADDRESS — detector-feed coverage only, never
 *   the adapter's paymaster), registry, defender (discovered via
 *   paymaster.defender()), and EntryPoint UserOperationEvent filtered
 *   per paymaster. Every contract carries a role + provenance label;
 *   duplicate addresses are scanned once. Sponsor Intelligence
 *   loads it through loadLiveDetectorFeed's in-flight dedupe +
 *   cursor checkpoint, so one refresh never issues duplicate scans.
 * - Bounded eth_getLogs tiles (≤999 blocks per query, halved on
 *   provider range errors down to a 10-block floor — Alchemy Free
 *   caps at 10), bounded total window (default last 10,000 blocks),
 *   bounded concurrency. No hosted backend, no indexer claim.
 * - Cursor/checkpoint in localStorage (chainId + contract addresses
 *   pinned; corrupt/mismatched/reorged state is discarded and the
 *   window rescanned — never silently trusted). A single corrupt
 *   checkpoint entry that fails validation discards the WHOLE
 *   candidate (named partial error + RPC rescan) rather than being
 *   silently dropped beside trusted siblings — a checkpoint that
 *   lost one entry cannot attest the completeness of the rest.
 *   Entries that merely aged out of the window are still filtered.
 *   Events deduplicated
 *   by (blockHash, logIndex), falling back to (txHash, logIndex).
 *   Sergeant 2b: the checkpoint is compact tuple encoding (v2) with
 *   a 4,000-event / 1.5M-char bound (was 500 events of verbose JSON,
 *   above which every load rescanned the full window), and an
 *   optional operator INDEXER seam (VITE_DETECTOR_INDEXER_URL) can
 *   serve a shared checkpoint so the cache is no longer browser-
 *   local. An indexer checkpoint is treated exactly like the local
 *   cache — untrusted, hash-verified against the RPC, emitter-
 *   allowlisted — except completeness inside its range is indexer-
 *   ATTESTED, not RPC-verified, and the result says so
 *   (`checkpointSource: 'indexer'` + a partial-error note). No
 *   indexer is configured by default; the hosted dashboard remains
 *   browser-local with no hosted backend.
 * - Every event carries provenance: block number/hash, tx hash, log
 *   index, emitter, source contract role. Output follows the shared
 *   `ai-intelligence/1` schema (detector/intelligence/contracts.py):
 *   advisoryOnly, deterministic rules, UNKNOWN never fabricated.
 *
 * HONESTY RULES
 * - RPC failure / incomplete scan → status 'unknown' with the reason;
 *   partial scans are never presented as a complete window, and the
 *   cursor does not advance past an unscanned gap.
 * - A successfully scanned window with zero events is an explicit
 *   no-events UNKNOWN for trend/forecast — not "zero risk live".
 * - Trend/forecast/findings derive ONLY from observed events in the
 *   labelled window. No signing, no writes, no secrets.
 */
import {
  createPublicClient,
  defineChain,
  http,
  parseAbiItem,
  type Address,
  type PublicClient,
} from 'viem';
import {
  gasPassPaymasterAbi,
  gasPassRegistryAbi,
  selfDefendingControllerAbi,
} from './abis.generated.ts';
import {
  config as defaultConfig,
  parseEnvAddress,
  PHAROS_ATLANTIC_EXPLORER_URL,
  type DashboardConfig,
} from './config.ts';
import { RPC_READ_TIMEOUT_MS } from './rpcProbe.ts';
import { readBoundedText } from './boundedBody.ts';

export const FEED_SCHEMA_VERSION = 'ai-intelligence/1';
export const FEED_WINDOW_BLOCKS = 10_000n;
export const FEED_MAX_BLOCKS_PER_QUERY = 999n;
export const FEED_MIN_BLOCKS_PER_QUERY = 10n;
const FEED_CONCURRENCY = 4;
export const FEED_MAX_STORED_EVENTS = 4_000;
/** Serialized checkpoint size bound (chars). localStorage quotas are
 *  ~5M chars/origin; 1.5M leaves room for the app's other keys. A
 *  checkpoint above either bound is not saved (named partial error,
 *  next load rescans) — never truncated into a false complete window. */
export const FEED_MAX_STORED_CHARS = 1_500_000;
const FEED_MAX_CHECKPOINT_JSON_CHARS = 2_000_000;
const FEED_MAX_TIMESTAMP_BLOCKS = 32;
const FEED_MAX_EVENTS = 10_000;
/** Head older than this (or implausibly future) is stale, not live. */
export const FEED_MAX_HEAD_AGE_SECONDS = 900;
const FEED_STORE_KEY = 'gaspass.detectorFeed.v1';

export type FeedEventKind = 'settled' | 'failed' | 'fallback' | 'security' | 'info';
export type FeedSeverity = 'info' | 'warning' | 'critical';
export type FeedContractRole =
  | 'paymaster' | 'unit-paymaster' | 'proof-paymaster'
  | 'registry' | 'defender' | 'entrypoint';

/** Human provenance label per role — rendered next to every event so
 *  a unit/proof event is never mistaken for a singleton event. */
export const FEED_ROLE_LABELS: Record<FeedContractRole, string> = {
  paymaster: 'singleton paymaster',
  'unit-paymaster': 'per-policy unit paymaster',
  'proof-paymaster': 'ScopedAuthorization proof paymaster',
  registry: 'registry',
  defender: 'defender',
  entrypoint: 'EntryPoint',
};

export interface FeedEvent {
  /** Dedupe identity: blockHash|logIndex (or txHash|logIndex). */
  id: string;
  name: string;
  kind: FeedEventKind;
  severity: FeedSeverity;
  role: FeedContractRole;
  /** Provenance label of the emitting contract (FEED_ROLE_LABELS, or
   *  "EntryPoint · <paymaster label>" for UserOperationEvents). */
  contractLabel: string;
  emitter: string;
  blockNumber: bigint;
  blockHash: string | null;
  txHash: string | null;
  logIndex: number | null;
  /** Block timestamp when read (bounded lookups); null = not read. */
  timestamp: bigint | null;
  policyId: string | null;
  user: string | null;
  userOpHash: string | null;
  gasCostWei: bigint | null;
  success: boolean | null;
  /** Sanitized untrusted reason/label text, when the event has one. */
  detail: string | null;
}

export interface FeedWindow {
  fromBlock: bigint;
  toBlock: bigint;
  headBlock: bigint;
  tiles: number;
  queries: number;
  /** Blocks served from the local cursor cache (not rescanned). */
  cachedBlocks: bigint;
}

export interface DetectorFeedResult {
  schemaVersion: typeof FEED_SCHEMA_VERSION;
  /** 'live' only when the full window scanned and ≥1 event observed. */
  status: 'live' | 'unknown';
  sourceKind: 'live' | 'unknown';
  chainId: number;
  /** Host only — never credentials, path, or query. */
  rpcHost: string | null;
  window: FeedWindow | null;
  events: FeedEvent[];
  counts: { total: number; settled: number; failed: number; fallback: number; security: number };
  unavailableReason?: string;
  /** Non-fatal gaps (e.g. defender not configured), named, not hidden. */
  partialErrors: string[];
  /** Contracts actually scanned (role + label + address), so the UI
   *  can state coverage exactly instead of implying it. Empty when
   *  no scan was attempted. */
  contracts: { role: FeedContractRole; label: string; address: string }[];
  cursor: { block: bigint; hash: string | null } | null;
  /** Where the reused checkpoint prefix came from (Sergeant 2b):
   *  'indexer' = operator indexer-attested completeness for the
   *  cached range (hash-verified, not RPC-rescanned); 'browser-cache'
   *  = this browser's localStorage checkpoint; 'none' = full RPC scan. */
  checkpointSource: 'none' | 'browser-cache' | 'indexer';
  /** Observed seconds/block across the window; null when unread. */
  blockIntervalSeconds: number | null;
  capturedAt: number; // unix seconds
  advisoryOnly: true;
  engine: 'deterministic-rules';
}

/* ------------------------------------------------------------------ */
/* Event catalogue (names verified against abis.generated.ts)          */
/* ------------------------------------------------------------------ */

const KIND_BY_EVENT: Record<string, { kind: FeedEventKind; severity: FeedSeverity }> = {
  SpendSettled: { kind: 'settled', severity: 'info' },
  UserOperationEvent: { kind: 'settled', severity: 'info' }, // success=false → failed/critical below
  SpendSettledAfterRevoke: { kind: 'fallback', severity: 'warning' },
  SpendRecordFailed: { kind: 'fallback', severity: 'warning' },
  DefenderReportFailed: { kind: 'fallback', severity: 'warning' },
  CircuitBreakerTripped: { kind: 'security', severity: 'critical' },
  GlobalPaused: { kind: 'security', severity: 'warning' },
  Paused: { kind: 'security', severity: 'warning' },
  PolicyPaused: { kind: 'security', severity: 'warning' },
  PolicyRevoked: { kind: 'security', severity: 'warning' },
  FailureRecorded: { kind: 'security', severity: 'warning' },
  Unpaused: { kind: 'info', severity: 'info' },
  GlobalUnpaused: { kind: 'info', severity: 'info' },
  CircuitBreakerReset: { kind: 'info', severity: 'info' },
  PolicyActivated: { kind: 'info', severity: 'info' },
  AttemptRecorded: { kind: 'info', severity: 'info' },
};

const PAYMASTER_EVENT_NAMES: readonly string[] = [
  'SpendSettled', 'SpendSettledAfterRevoke', 'SpendRecordFailed',
  'DefenderReportFailed', 'Paused', 'Unpaused',
];

export const FEED_EVENT_NAMES: Record<FeedContractRole, readonly string[]> = {
  paymaster: PAYMASTER_EVENT_NAMES,
  'unit-paymaster': PAYMASTER_EVENT_NAMES,
  'proof-paymaster': PAYMASTER_EVENT_NAMES,
  registry: ['PolicyActivated', 'PolicyPaused', 'PolicyRevoked'],
  defender: ['CircuitBreakerTripped', 'CircuitBreakerReset', 'FailureRecorded', 'AttemptRecorded', 'GlobalPaused', 'GlobalUnpaused', 'Paused', 'Unpaused'],
  entrypoint: ['UserOperationEvent'],
};

/* ------------------------------------------------------------------ */
/* Source seam (injectable for deterministic tests)                    */
/* ------------------------------------------------------------------ */

export interface RawFeedLog {
  eventName: string;
  address: string;
  blockNumber: bigint | null;
  blockHash: string | null;
  transactionHash: string | null;
  logIndex: number | null;
  removed?: boolean;
  args: Record<string, unknown>;
}

export interface FeedLogQuery {
  role: FeedContractRole;
  /** Provenance label carried onto every event this query returns. */
  label: string;
  address: string;
  eventNames: readonly string[];
  fromBlock: bigint;
  toBlock: bigint;
  /** EntryPoint only: indexed paymaster topic filter. */
  paymasterFilter?: string;
}

export interface DetectorFeedSource {
  /** Optional but the real viem source implements it: wrong-network
   *  RPC data must never be labelled live for cfg.chainId. */
  getChainId?(): Promise<number>;
  getHead(): Promise<{ blockNumber: bigint; timestamp: bigint; hash: string | null }>;
  getBlock(blockNumber: bigint): Promise<{ timestamp: bigint; hash: string | null }>;
  getLogs(query: FeedLogQuery): Promise<RawFeedLog[]>;
  /** Defender address from paymaster.defender(); null = none configured. */
  getDefenderAddress(): Promise<string | null>;
}

export interface FeedStore {
  load(): string | null;
  save(value: string): void;
}

const browserStore: FeedStore = {
  load() {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(FEED_STORE_KEY) : null;
    } catch {
      return null;
    }
  },
  save(value: string) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(FEED_STORE_KEY, value);
    } catch {
      /* cache is an optimisation; failure must not break the scan */
    }
  },
};

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

/** Inclusive tiles of at most `maxBlocks` blocks covering [from, to]. */
export function planTiles(from: bigint, to: bigint, maxBlocks: bigint = FEED_MAX_BLOCKS_PER_QUERY): { fromBlock: bigint; toBlock: bigint }[] {
  if (to < from) return [];
  const span = maxBlocks < 1n ? 1n : maxBlocks;
  const tiles: { fromBlock: bigint; toBlock: bigint }[] = [];
  for (let start = from; start <= to; start += span) {
    const end = start + span - 1n;
    tiles.push({ fromBlock: start, toBlock: end > to ? to : end });
  }
  return tiles;
}

const RANGE_ERROR_HINTS = ['range', 'too many blocks', 'block range', 'exceeds', 'span', 'limit', '10 blocks', 'query returned more', '-32602'];
export function isRangeError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  // DAY1-S2: "rate limit exceeded" contains range hints (limit/exceeds)
  // but halving tiles on a 429 multiplies queries against an already
  // throttling provider. Rate limiting is never a range error.
  if (/rate.?limit|too many requests|\b429\b/.test(msg)) return false;
  return RANGE_ERROR_HINTS.some((h) => msg.includes(h));
}

function sanitizeDetail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  // Mirror of the evidence sanitiser (bughunt
  // 2026-12-12): JSON-shaped secrets, Authorization/Basic values,
  // scheme-relative/ftp credential URLs and zero-width-split key
  // names must not leak through feed detail/error text either.
  const cleaned = value
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\b(https?|wss?|ftp):\/\/(?:[^\s/@]+@)?(\[[0-9a-fA-F:]+\](?::\d+)?|[^\s/:?#@]+(?::\d+)?)([/?#][^\s'")\]]*)?/gi,
      (m: string, scheme: string, host: string, rest?: string) =>
        rest || m.includes('@') ? `${scheme}://${host}/[redacted]` : m)
    .replace(/(^|[\s'"(])\/\/(?:[^\s/@]+@)?([a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?)([/?#][^\s'")\]]*)?/gi,
      (m: string, pre: string, host: string, rest?: string) =>
        rest || m.includes('@') ? `${pre}//${host}/[redacted]` : m)
    .replace(/\b(authorization\s*[:=]\s*)(?:basic|bearer|digest|token)?\s*\S+/gi, '$1[redacted]')
    .replace(/\bbearer\s*[:=]?\s+[A-Za-z0-9._~+/=-]{4,}/gi, 'bearer [redacted]')
    .replace(/\bbasic\s+[A-Za-z0-9+/=_-]{8,}/gi, 'basic [redacted]')
    .replace(/(["']?\b(?:api[_-]?key|secret|password|passwd|token|private[_-]?key|access[_-]?key)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > 200 ? `${cleaned.slice(0, 199)}…` : cleaned;
}

function rpcHostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

function strArg(args: Record<string, unknown>, key: string): string | null {
  const v = args[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Identifier args are only trusted in exact hex shape (DAY1-S2): a
 *  malformed/malicious RPC must not inject arbitrary strings into
 *  provenance fields that the UI renders as addresses/hashes. */
function hexArg(args: Record<string, unknown>, key: string, hexLen: number): string | null {
  const v = strArg(args, key);
  return v && new RegExp(`^0x[0-9a-fA-F]{${hexLen}}$`).test(v) ? v : null;
}

/** Normalize one raw log; null when it cannot be placed (pending/removed/unknown event). */
export function normalizeFeedLog(raw: RawFeedLog, role: FeedContractRole, label: string = FEED_ROLE_LABELS[role]): FeedEvent | null {
  if (raw.removed) return null; // reorged-out logs are never alerted as new
  if (raw.blockNumber === null) return null; // pending: unknown position, fail closed
  const meta = KIND_BY_EVENT[raw.eventName];
  if (!meta) return null;
  let { kind, severity } = meta;
  let success: boolean | null = null;
  if (raw.eventName === 'UserOperationEvent') {
    success = typeof raw.args['success'] === 'boolean' ? (raw.args['success'] as boolean) : null;
    if (success === false) {
      kind = 'failed';
      severity = 'critical';
    } else if (success === null) {
      kind = 'info';
      severity = 'warning';
    }
  }
  if (raw.eventName === 'SpendSettled') success = true;
  const gas = raw.args['actualGasCost'];
  // S2b: provenance fields from an untrusted RPC are shape-validated
  // like identifier args — a malformed hash/logIndex must not be
  // rendered as provenance, and a negative gas cost must not enter
  // trend/forecast sums as negative spend. Invalid = UNKNOWN (null).
  const hashOrNull = (v: string | null): string | null =>
    v !== null && /^0x[0-9a-fA-F]{64}$/.test(v) ? v : null;
  const blockHash = hashOrNull(raw.blockHash);
  const txHash = hashOrNull(raw.transactionHash);
  const logIndex =
    raw.logIndex !== null && Number.isSafeInteger(raw.logIndex) && raw.logIndex >= 0
      ? raw.logIndex
      : null;
  const id =
    blockHash && logIndex !== null
      ? `${blockHash.toLowerCase()}|${logIndex}`
      : txHash && logIndex !== null
        ? `${txHash.toLowerCase()}|${logIndex}`
        : `${raw.address.toLowerCase()}|${raw.blockNumber.toString()}|${raw.eventName}|${String(logIndex)}`;
  return {
    id,
    name: raw.eventName,
    kind,
    severity,
    role,
    contractLabel: label,
    emitter: raw.address,
    blockNumber: raw.blockNumber,
    blockHash,
    txHash,
    logIndex,
    timestamp: null,
    policyId: hexArg(raw.args, 'policyId', 64),
    user: hexArg(raw.args, 'user', 40) ?? hexArg(raw.args, 'sender', 40),
    userOpHash: hexArg(raw.args, 'userOpHash', 64),
    gasCostWei: typeof gas === 'bigint' && gas >= 0n ? gas : null,
    success,
    detail: sanitizeDetail(raw.args['reason'] ?? raw.args['what']),
  };
}

/** Dedupe by identity, keep first, sort by (block, logIndex). */
export function dedupeFeedEvents(events: FeedEvent[]): FeedEvent[] {
  const seen = new Map<string, FeedEvent>();
  for (const e of events) if (!seen.has(e.id)) seen.set(e.id, e);
  return [...seen.values()].sort((a, b) =>
    a.blockNumber !== b.blockNumber
      ? a.blockNumber < b.blockNumber ? -1 : 1
      : (a.logIndex ?? 0) - (b.logIndex ?? 0),
  );
}

function countEvents(events: FeedEvent[]): DetectorFeedResult['counts'] {
  return {
    total: events.length,
    settled: events.filter((e) => e.kind === 'settled').length,
    failed: events.filter((e) => e.kind === 'failed').length,
    fallback: events.filter((e) => e.kind === 'fallback').length,
    security: events.filter((e) => e.kind === 'security').length,
  };
}

/* ------------------------------------------------------------------ */
/* Cursor cache (localStorage checkpoint)                              */
/* ------------------------------------------------------------------ */

interface StoredFeed {
  v: 1 | 2;
  chainId: number;
  paymaster: string;
  registry: string;
  /** Fingerprint of the scanned contract set (role:address list).
   *  A cache written by a singleton-only scan must never be reused
   *  as a complete window once unit/proof contracts are added (or
   *  vice versa) — mismatch discards the cache and rescans. */
  contractsFingerprint?: string;
  cursorBlock: string;
  cursorHash: string | null;
  /** v1: verbose event records. v2 (Sergeant 2b): compact tuples
   *  [name, role, emitter, blockNumber, blockHash, txHash, logIndex,
   *  timestamp, policyId, user, userOpHash, gasCostWei, success,
   *  detail, contractLabel] — id/kind/severity are re-derived on
   *  load, never stored or trusted. */
  events: unknown[];
}

type StoredEventTuple = [
  string, string, string, string, string | null, string | null,
  number | null, string | null, string | null, string | null,
  string | null, string | null, boolean | null, string | null, string,
];

function serializeEventTuple(e: FeedEvent): StoredEventTuple {
  return [
    e.name, e.role, e.emitter, e.blockNumber.toString(), e.blockHash,
    e.txHash, e.logIndex, e.timestamp?.toString() ?? null, e.policyId,
    e.user, e.userOpHash, e.gasCostWei?.toString() ?? null, e.success,
    e.detail, e.contractLabel,
  ];
}

/** Tuple -> verbose record shape for the shared untrusted-input
 *  validator (`deserializeEvent` re-derives id/kind/severity and
 *  re-validates every field; a malformed tuple yields null there). */
function tupleToRecord(t: unknown): Record<string, unknown> | null {
  if (!Array.isArray(t) || t.length !== 15) return null;
  const [name, role, emitter, blockNumber, blockHash, txHash, logIndex,
    timestamp, policyId, user, userOpHash, gasCostWei, success, detail,
    contractLabel] = t as unknown[];
  return {
    id: 're-derived', name, role, emitter, blockNumber, blockHash,
    txHash, logIndex, timestamp, policyId, user, userOpHash,
    gasCostWei, success, detail, contractLabel,
  };
}

/** Normalize one stored/indexer event entry (v1 record or v2 tuple). */
function deserializeStoredEvent(
  raw: unknown,
  allowedEmitters?: ReadonlyMap<FeedContractRole, ReadonlySet<string>>,
): FeedEvent | null {
  const record = Array.isArray(raw) ? tupleToRecord(raw)
    : (typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : null);
  return record ? deserializeEvent(record, allowedEmitters) : null;
}

function deserializeEvent(
  raw: Record<string, unknown>,
  allowedEmitters?: ReadonlyMap<FeedContractRole, ReadonlySet<string>>,
): FeedEvent | null {
  // DAY1-S2: the localStorage cache is untrusted input (any script or
  // user on this origin can write it). Every field is re-validated and
  // kind/severity are re-derived from the event name — a tampered
  // cache must not fabricate "live" critical events or unsanitized text.
  try {
    if (typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string') return null;
    const meta = KIND_BY_EVENT[raw['name'] as string];
    if (!meta) return null;
    const roles: FeedContractRole[] = ['paymaster', 'unit-paymaster', 'proof-paymaster', 'registry', 'defender', 'entrypoint'];
    if (!roles.includes(raw['role'] as FeedContractRole)) return null;
    if (!FEED_EVENT_NAMES[raw['role'] as FeedContractRole].includes(raw['name'] as string)) return null;
    const emitter = raw['emitter'];
    if (typeof emitter !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(emitter)) return null;
    // S2b: the emitter must be one of the contracts this scan actually
    // covers for that role — shape-valid alone let a tampered cache
    // fabricate a critical event from an address never scanned.
    if (allowedEmitters && !allowedEmitters.get(raw['role'] as FeedContractRole)?.has(emitter.toLowerCase())) return null;
    const decimalBigint = (v: unknown): bigint | null =>
      typeof v === 'string' && /^\d+$/.test(v) ? BigInt(v) : null;
    const blockNumber = decimalBigint(raw['blockNumber']);
    if (blockNumber === null) return null;
    const hashOrNull = (v: unknown): string | null | undefined =>
      v === null ? null : typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v) ? v : undefined;
    const blockHash = hashOrNull(raw['blockHash']);
    const txHash = hashOrNull(raw['txHash']);
    const policyId = hashOrNull(raw['policyId']);
    const userOpHash = hashOrNull(raw['userOpHash']);
    if (blockHash === undefined || txHash === undefined || policyId === undefined || userOpHash === undefined) return null;
    const user = raw['user'] === null ? null
      : typeof raw['user'] === 'string' && /^0x[0-9a-fA-F]{40}$/.test(raw['user']) ? raw['user'] : undefined;
    if (user === undefined) return null;
    const logIndex = raw['logIndex'] === null ? null
      : Number.isSafeInteger(raw['logIndex']) && (raw['logIndex'] as number) >= 0 ? raw['logIndex'] as number : undefined;
    if (logIndex === undefined) return null;
    const success = raw['success'] === null || typeof raw['success'] === 'boolean' ? raw['success'] as boolean | null : undefined;
    if (success === undefined) return null;
    let { kind, severity } = meta;
    if (raw['name'] === 'UserOperationEvent') {
      if (success === false) { kind = 'failed'; severity = 'critical'; }
      else if (success === null) { kind = 'info'; severity = 'warning'; }
    }
    // S2b: success is re-derived, never trusted from cache (a cached
    // SpendSettled with success=false contradicted normalizeFeedLog).
    const derivedSuccess = raw['name'] === 'SpendSettled' ? true : success;
    const gasCostWei = raw['gasCostWei'] === null ? null : decimalBigint(raw['gasCostWei']);
    // Above-uint256 amounts cannot be settlements (bughunt
    // 2026-12-12): a tampered cache must not inject a fabricated
    // spend figure into trend/forecast sums.
    if (raw['gasCostWei'] !== null && (gasCostWei === null || gasCostWei >= 2n ** 256n)) return null;
    const timestamp = raw['timestamp'] === null ? null : decimalBigint(raw['timestamp']);
    if (raw['timestamp'] !== null && (timestamp === null || timestamp >= 2n ** 64n)) return null;
    // contractLabel is display provenance from an untrusted cache:
    // only exact allowlisted labels survive, anything else falls
    // back to the role label (never arbitrary cached text).
    const allowedLabels = new Set<string>([
      ...Object.values(FEED_ROLE_LABELS),
      ...(['paymaster', 'unit-paymaster', 'proof-paymaster'] as FeedContractRole[])
        .map((r) => `EntryPoint · ${FEED_ROLE_LABELS[r]}`),
    ]);
    const role = raw['role'] as FeedContractRole;
    // S2b: id is re-derived from validated fields, never trusted — a
    // forged cache id colliding with a fresh event's id would suppress
    // the real event in dedupe (cached events come first).
    const id =
      blockHash && logIndex !== null
        ? `${blockHash.toLowerCase()}|${logIndex}`
        : txHash && logIndex !== null
          ? `${txHash.toLowerCase()}|${logIndex}`
          : `${emitter.toLowerCase()}|${blockNumber.toString()}|${raw['name'] as string}|${String(logIndex)}`;
    return {
      id,
      name: raw['name'] as string,
      kind, severity,
      role,
      contractLabel: typeof raw['contractLabel'] === 'string' && allowedLabels.has(raw['contractLabel'])
        ? raw['contractLabel'] : FEED_ROLE_LABELS[role],
      emitter, blockNumber, blockHash, txHash, logIndex, timestamp,
      policyId, user, userOpHash, gasCostWei, success: derivedSuccess,
      detail: sanitizeDetail(raw['detail']),
    };
  } catch {
    return null;
  }
}

function parseStoredFeed(json: string | null, chainId: number, paymaster: string, registry: string, contractsFingerprint: string): StoredFeed | null {
  if (!json || json.length > FEED_MAX_CHECKPOINT_JSON_CHARS) return null;
  try {
    const s = JSON.parse(json) as StoredFeed;
    if ((s.v !== 1 && s.v !== 2) || s.chainId !== chainId) return null;
    if (s.paymaster?.toLowerCase() !== paymaster.toLowerCase()) return null;
    if (s.registry?.toLowerCase() !== registry.toLowerCase()) return null;
    if (s.contractsFingerprint !== contractsFingerprint) return null;
    BigInt(s.cursorBlock); // throws on corrupt cursor
    if (!Array.isArray(s.events) || s.events.length > FEED_MAX_STORED_EVENTS) return null;
    return s;
  } catch {
    return null; // corrupt state: discard, rescan window, never guess
  }
}

/* ------------------------------------------------------------------ */
/* Ingestion                                                           */
/* ------------------------------------------------------------------ */

/**
 * Indexer seam (Sergeant 2b). An operator-run indexer may serve a
 * shared checkpoint (cursor + serialized events in v1-record or
 * v2-tuple shape) so detector history is not browser-local. The
 * checkpoint is UNTRUSTED input: it is hash-verified against the RPC
 * and every event passes the same validation as the local cache.
 * Completeness inside the checkpoint range cannot be RPC-verified
 * without rescanning it, so it is labelled indexer-attested in the
 * result. Any indexer failure falls back to the browser cache / full
 * RPC scan with the gap named — never to invented data.
 */
export interface FeedIndexerCheckpoint {
  cursorBlock: bigint;
  cursorHash: string;
  events: unknown[];
}

export interface DetectorFeedIndexer {
  fetchCheckpoint(req: {
    chainId: number;
    contractsFingerprint: string;
    windowFrom: bigint;
    headBlock: bigint;
  }): Promise<FeedIndexerCheckpoint | null>;
}

export const FEED_INDEXER_SCHEMA = 'gaspass-detector-indexer/1';

/**
 * HTTP indexer client for the seam above. Expected response JSON:
 * { schema: 'gaspass-detector-indexer/1', chainId, contractsFingerprint,
 *   cursorBlock: '<decimal>', cursorHash: '0x<64 hex>', complete: true,
 *   events: [<v1 record | v2 tuple>, ...] }
 * Strictly validated (schema/chain/fingerprint echo, bounds, timeout);
 * any mismatch throws and the caller falls back to RPC scanning.
 * Note: production CSP connect-src must allow the indexer origin
 * (same-origin or localhost by default) or the browser blocks it —
 * the fallback then applies and the gap is named.
 */
export function createHttpFeedIndexer(
  url: string,
  fetchFn: typeof fetch = fetch,
): DetectorFeedIndexer {
  return {
    async fetchCheckpoint(req) {
      const u = new URL(url);
      u.searchParams.set('chainId', String(req.chainId));
      u.searchParams.set('fingerprint', req.contractsFingerprint);
      u.searchParams.set('fromBlock', req.windowFrom.toString());
      u.searchParams.set('toBlock', req.headBlock.toString());
      const res = await fetchFn(u.toString(), {
        signal: AbortSignal.timeout(10_000),
        headers: { accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`indexer HTTP ${res.status}`);
      // Bounded download: the cap is enforced while streaming, not
      // after res.text() has already pulled an unbounded body in.
      const text = await readBoundedText(res, FEED_MAX_CHECKPOINT_JSON_CHARS);
      if (text.length > FEED_MAX_CHECKPOINT_JSON_CHARS) {
        throw new Error(`indexer response above the ${FEED_MAX_CHECKPOINT_JSON_CHARS}-char bound`);
      }
      const body = JSON.parse(text) as Record<string, unknown>;
      if (body['schema'] !== FEED_INDEXER_SCHEMA) throw new Error('indexer schema mismatch');
      if (body['chainId'] !== req.chainId) throw new Error('indexer chainId mismatch');
      if (body['contractsFingerprint'] !== req.contractsFingerprint) {
        throw new Error('indexer contracts fingerprint mismatch');
      }
      if (body['complete'] !== true) throw new Error('indexer did not attest completeness');
      const cursorBlockRaw = body['cursorBlock'];
      if (typeof cursorBlockRaw !== 'string' || !/^\d+$/.test(cursorBlockRaw)) {
        throw new Error('indexer cursorBlock malformed');
      }
      const cursorHash = body['cursorHash'];
      if (typeof cursorHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(cursorHash)) {
        throw new Error('indexer cursorHash malformed');
      }
      const events = body['events'];
      if (!Array.isArray(events) || events.length > FEED_MAX_STORED_EVENTS) {
        throw new Error('indexer events missing or above bound');
      }
      return { cursorBlock: BigInt(cursorBlockRaw), cursorHash, events };
    },
  };
}

export interface LoadFeedOptions {
  windowBlocks?: bigint;
  maxBlocksPerQuery?: bigint;
  store?: FeedStore;
  nowSeconds?: number;
  /** Optional operator indexer checkpoint source (see seam above). */
  indexer?: DetectorFeedIndexer;
}

async function scanTile(
  source: DetectorFeedSource,
  base: Omit<FeedLogQuery, 'fromBlock' | 'toBlock'>,
  fromBlock: bigint,
  toBlock: bigint,
  counters: { queries: number },
): Promise<FeedEvent[]> {
  counters.queries += 1;
  try {
    const logs = await source.getLogs({ ...base, fromBlock, toBlock });
    if (logs.length > FEED_MAX_EVENTS) throw new Error(`log query returned ${logs.length} logs, above the ${FEED_MAX_EVENTS} bound — refusing an unbounded result`);
    return logs
      // DAY1-S2: a buggy/malicious RPC must not inject logs from other
      // emitters, outside the queried tile, or of unrequested events.
      .filter((l) =>
        l.address.toLowerCase() === base.address.toLowerCase() &&
        base.eventNames.includes(l.eventName) &&
        l.blockNumber !== null && l.blockNumber >= fromBlock && l.blockNumber <= toBlock)
      .map((l) => normalizeFeedLog(l, base.role, base.label))
      .filter((e): e is FeedEvent => e !== null);
  } catch (err) {
    const size = toBlock - fromBlock + 1n;
    if (isRangeError(err) && size > FEED_MIN_BLOCKS_PER_QUERY) {
      // Provider span cap tighter than our tile: halve and retry the
      // same range (mirrors detector/monitor learned-span behaviour).
      const mid = fromBlock + size / 2n - 1n;
      const left = await scanTile(source, base, fromBlock, mid, counters);
      const right = await scanTile(source, base, mid + 1n, toBlock, counters);
      return [...left, ...right];
    }
    throw err;
  }
}

/**
 * Pure contract plan for one feed scan (exported for tests).
 * Singleton + optional unit/proof paymasters (each with its own
 * EntryPoint paymaster-filtered query), registry, defender.
 * Duplicate addresses across paymaster roles are scanned ONCE (the
 * first role wins, the duplicate is named in `notes`) so a
 * misconfigured unit==singleton cannot double-count events or RPC.
 * Malformed optional addresses are named gaps, never scanned.
 */
export function planFeedContracts(
  cfg: DashboardConfig,
  defenderAddr: string | null,
  entryPoint: string | null,
): { contracts: Omit<FeedLogQuery, 'fromBlock' | 'toBlock'>[]; notes: string[] } {
  const notes: string[] = [];
  const paymaster = parseEnvAddress(cfg.paymasterAddress ?? undefined);
  const registry = parseEnvAddress(cfg.registryAddress ?? undefined);
  const contracts: Omit<FeedLogQuery, 'fromBlock' | 'toBlock'>[] = [];
  const seenPaymasters = new Map<string, FeedContractRole>();
  const paymasterRoles: { role: FeedContractRole; raw: string | null | undefined; env: string }[] = [
    { role: 'paymaster', raw: paymaster, env: 'VITE_PAYMASTER_ADDRESS' },
    { role: 'unit-paymaster', raw: cfg.unitPaymasterAddress, env: 'VITE_UNIT_PAYMASTER_ADDRESS' },
    { role: 'proof-paymaster', raw: cfg.proofPaymasterAddress, env: 'VITE_PROOF_PAYMASTER_ADDRESS' },
  ];
  const scannedPaymasters: { role: FeedContractRole; address: string }[] = [];
  for (const { role, raw, env } of paymasterRoles) {
    if (!raw) {
      if (role !== 'paymaster') notes.push(`${FEED_ROLE_LABELS[role]}: not configured (${env} unset) — its events are not scanned`);
      continue;
    }
    const addr = parseEnvAddress(raw);
    if (!addr) {
      notes.push(`${FEED_ROLE_LABELS[role]}: configured address malformed/zero — its events are not scanned`);
      continue;
    }
    const dupOf = seenPaymasters.get(addr.toLowerCase());
    if (dupOf) {
      notes.push(`${FEED_ROLE_LABELS[role]}: same address as ${FEED_ROLE_LABELS[dupOf]} — scanned once, not double-counted`);
      continue;
    }
    seenPaymasters.set(addr.toLowerCase(), role);
    scannedPaymasters.push({ role, address: addr });
    contracts.push({ role, label: FEED_ROLE_LABELS[role], address: addr, eventNames: FEED_EVENT_NAMES[role] });
  }
  if (registry) {
    contracts.push({ role: 'registry', label: FEED_ROLE_LABELS.registry, address: registry, eventNames: FEED_EVENT_NAMES.registry });
  }
  if (defenderAddr) {
    contracts.push({ role: 'defender', label: FEED_ROLE_LABELS.defender, address: defenderAddr, eventNames: FEED_EVENT_NAMES.defender });
  }
  if (entryPoint) {
    for (const pm of scannedPaymasters) {
      contracts.push({
        role: 'entrypoint',
        label: `EntryPoint · ${FEED_ROLE_LABELS[pm.role]}`,
        address: entryPoint,
        eventNames: FEED_EVENT_NAMES.entrypoint,
        paymasterFilter: pm.address,
      });
    }
  }
  return { contracts, notes };
}

/** Stable fingerprint of a contract plan for the cursor cache. */
export function feedContractsFingerprint(
  contracts: readonly Omit<FeedLogQuery, 'fromBlock' | 'toBlock'>[],
): string {
  return contracts
    .map((c) => `${c.role}:${c.address.toLowerCase()}:${(c.paymasterFilter ?? '').toLowerCase()}`)
    .sort()
    .join('|');
}

/**
 * Alert/fallback split for summary screens (Sponsor Intelligence):
 * warning/critical observed events are alerts; fallback-kind events
 * are OBSERVED fallback signals (SpendSettledAfterRevoke etc.) —
 * explicitly not detector-inferred D2 episodes. Newest first.
 */
export function deriveFeedAlerts(feed: DetectorFeedResult | null): {
  alerts: FeedEvent[];
  fallback: FeedEvent[];
} {
  if (!feed || feed.status !== 'live') return { alerts: [], fallback: [] };
  const newestFirst = [...feed.events].reverse();
  return {
    alerts: newestFirst.filter((e) => e.severity === 'warning' || e.severity === 'critical'),
    fallback: newestFirst.filter((e) => e.kind === 'fallback'),
  };
}

export async function loadDetectorFeed(
  cfg: DashboardConfig,
  source: DetectorFeedSource,
  opts: LoadFeedOptions = {},
): Promise<DetectorFeedResult> {
  const capturedAt = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const base: Omit<DetectorFeedResult, 'status' | 'sourceKind' | 'window' | 'events' | 'counts' | 'cursor' | 'contracts' | 'checkpointSource'> = {
    schemaVersion: FEED_SCHEMA_VERSION,
    chainId: cfg.chainId,
    rpcHost: rpcHostOf(cfg.rpcUrl),
    partialErrors: [],
    blockIntervalSeconds: null,
    capturedAt,
    advisoryOnly: true,
    engine: 'deterministic-rules',
  };
  const unknown = (reason: string, partialErrors: string[] = []): DetectorFeedResult => ({
    ...base,
    status: 'unknown',
    sourceKind: 'unknown',
    window: null,
    events: [],
    counts: countEvents([]),
    unavailableReason: reason,
    partialErrors,
    contracts: [],
    cursor: null,
    checkpointSource: 'none',
  });

  const paymaster = parseEnvAddress(cfg.paymasterAddress ?? undefined);
  const registry = parseEnvAddress(cfg.registryAddress ?? undefined);
  if (!paymaster || !registry) {
    return unknown('detector feed not configured: paymaster/registry address missing — no scan attempted, nothing invented');
  }

  let head: { blockNumber: bigint; timestamp: bigint; hash: string | null };
  try {
    head = await source.getHead();
  } catch (err) {
    return unknown(`detector feed RPC unreachable: ${sanitizeDetail(err instanceof Error ? err.message : String(err)) ?? 'head read failed'}`);
  }

  if (source.getChainId) {
    let actualChain: number;
    try {
      actualChain = await source.getChainId();
    } catch (err) {
      return unknown(`detector feed chain id read failed: ${sanitizeDetail(err instanceof Error ? err.message : String(err)) ?? 'error'} — network unverified, nothing labelled live`);
    }
    if (actualChain !== cfg.chainId) {
      return unknown(`detector feed wrong network: RPC reports chain ${actualChain}, expected ${cfg.chainId} — events from another chain are never labelled live`);
    }
  }
  const headAge = capturedAt - Number(head.timestamp);
  if (!Number.isFinite(headAge) || headAge > FEED_MAX_HEAD_AGE_SECONDS || headAge < -300) {
    return unknown(`detector feed head is stale or implausible (block ${head.blockNumber.toString()}, age ${Number.isFinite(headAge) ? `${headAge}s` : 'unknown'}) — a lagging RPC is UNKNOWN, not live`);
  }

  const windowBlocks = opts.windowBlocks ?? FEED_WINDOW_BLOCKS;
  const windowFrom = head.blockNumber >= windowBlocks - 1n ? head.blockNumber - windowBlocks + 1n : 0n;
  const partialErrors: string[] = [];

  // Defender discovery is a partial source: absence/failure is named,
  // the remaining contracts still scan (window stays complete for them).
  let defender: string | null = null;
  try {
    defender = await source.getDefenderAddress();
    if (!defender) partialErrors.push('defender: none configured on the paymaster — defender events do not exist to scan');
  } catch (err) {
    partialErrors.push(`defender: address read failed (${sanitizeDetail(err instanceof Error ? err.message : String(err)) ?? 'error'}) — defender events not scanned`);
  }

  const defenderAddr = defender ? parseEnvAddress(defender) : null;
  if (defender && !defenderAddr) partialErrors.push('defender: address read returned a malformed/zero address — defender events not scanned');
  const entryPoint = parseEnvAddress(cfg.entryPointAddress ?? undefined);
  if (!entryPoint) partialErrors.push('entrypoint: configured address malformed/zero — UserOperationEvents not scanned');
  const { contracts, notes } = planFeedContracts(cfg, defenderAddr, entryPoint);
  partialErrors.push(...notes);
  const contractsFingerprint = feedContractsFingerprint(contracts);
  const contractsSummary = contracts.map((c) => ({ role: c.role, label: c.label, address: c.address }));

  // Cursor: reuse cached events only when the checkpoint hash still
  // matches the chain (reorg check), the scanned contract set is
  // unchanged (fingerprint), and the cursor is inside/near the
  // window. Otherwise full-window rescan.
  const store = opts.store ?? browserStore;
  const stored = parseStoredFeed(store.load(), cfg.chainId, paymaster, registry, contractsFingerprint);
  // Checkpoint candidates (Sergeant 2b): browser cache and/or the
  // optional operator indexer. Both are untrusted; the furthest
  // cursor whose hash verifies against the RPC wins. Indexer failure
  // is a named gap with RPC fallback, never an UNKNOWN by itself.
  interface CheckpointCandidate {
    source: 'browser-cache' | 'indexer';
    cursorBlock: bigint;
    cursorHash: string | null;
    events: unknown[];
  }
  const candidates: CheckpointCandidate[] = [];
  if (stored) {
    candidates.push({
      source: 'browser-cache',
      cursorBlock: BigInt(stored.cursorBlock),
      cursorHash: stored.cursorHash,
      events: stored.events,
    });
  }
  if (opts.indexer) {
    try {
      const cp = await opts.indexer.fetchCheckpoint({
        chainId: cfg.chainId,
        contractsFingerprint,
        windowFrom,
        headBlock: head.blockNumber,
      });
      if (cp) {
        candidates.push({ source: 'indexer', cursorBlock: cp.cursorBlock, cursorHash: cp.cursorHash, events: cp.events });
      } else {
        partialErrors.push('indexer: no checkpoint served — browser cache / RPC scan used');
      }
    } catch (err) {
      partialErrors.push(`indexer: checkpoint fetch failed (${sanitizeDetail(err instanceof Error ? err.message : String(err)) ?? 'error'}) — browser cache / RPC scan used`);
    }
  }
  candidates.sort((a, b) => (a.cursorBlock > b.cursorBlock ? -1 : a.cursorBlock < b.cursorBlock ? 1 : 0));
  let cachedEvents: FeedEvent[] = [];
  let scanFrom = windowFrom;
  let checkpointSource: DetectorFeedResult['checkpointSource'] = 'none';
  for (const cand of candidates) {
    if (cand.cursorBlock < windowFrom || cand.cursorBlock > head.blockNumber) continue;
    let hashOk = false; // no checkpoint hash = continuity unverifiable, rescan
    if (cand.cursorHash) {
      try {
        const atCursor = await source.getBlock(cand.cursorBlock);
        hashOk = atCursor.hash?.toLowerCase() === cand.cursorHash.toLowerCase();
      } catch {
        hashOk = false;
      }
    }
    if (!hashOk) {
      partialErrors.push(`${cand.source} checkpoint hash mismatch (possible reorg or stale checkpoint) — checkpoint discarded`);
      continue;
    }
    const allowedEmitters = new Map<FeedContractRole, Set<string>>();
    for (const c of contracts) {
      const set = allowedEmitters.get(c.role) ?? new Set<string>();
      set.add(c.address.toLowerCase());
      allowedEmitters.set(c.role, set);
    }
    // Fail-closed checkpoint reuse (A-Z fix round): a corrupt entry
    // that fails deserialize/validation must not be silently dropped
    // while its siblings are trusted as a complete prefix — the whole
    // candidate is discarded (named) and the window is rescanned from
    // RPC (or served by the next valid candidate). The one exception
    // is an entry that merely aged out of the window: a parseable
    // blockNumber below windowFrom is filtered as before, corrupt or
    // not, because it cannot enter the presented window either way.
    // A validated entry above the cursor is likewise inconsistent
    // with the checkpoint it rode in on, so it discards the candidate.
    const rawBlockOf = (raw: unknown): bigint | null => {
      const v = Array.isArray(raw) ? raw[3]
        : (typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)['blockNumber'] : null);
      return typeof v === 'string' && /^\d+$/.test(v) ? BigInt(v) : null;
    };
    const decoded: FeedEvent[] = [];
    let corruptEntry = false;
    for (const raw of cand.events) {
      const rawBlock = rawBlockOf(raw);
      if (rawBlock !== null && rawBlock < windowFrom) continue; // aged out: filter
      const e = deserializeStoredEvent(raw, allowedEmitters);
      if (e === null || e.blockNumber > cand.cursorBlock) { corruptEntry = true; break; }
      decoded.push(e);
    }
    if (corruptEntry) {
      partialErrors.push(
        `${cand.source} checkpoint contains a corrupt event entry that failed validation — ` +
        'whole checkpoint discarded (not silently dropped) and the window rescanned from RPC',
      );
      continue;
    }
    cachedEvents = decoded
      // A cached timestamp implausibly after the verified head is
      // UNKNOWN, not a displayed fact.
      .map((e) => (e.timestamp !== null && e.timestamp > head.timestamp + 300n ? { ...e, timestamp: null } : e));
    scanFrom = cand.cursorBlock + 1n;
    checkpointSource = cand.source;
    if (cand.source === 'indexer') {
      partialErrors.push(
        `indexer checkpoint used for blocks ${windowFrom.toString()}–${cand.cursorBlock.toString()}: ` +
        'cursor hash verified against RPC, event completeness in that range is indexer-attested (not RPC-rescanned)' +
        (scanFrom <= head.blockNumber ? `; blocks ${scanFrom.toString()}–${head.blockNumber.toString()} RPC-scanned` : ''),
      );
    }
    break;
  }

  const counters = { queries: 0 };
  const tiles = planTiles(scanFrom, head.blockNumber, opts.maxBlocksPerQuery ?? FEED_MAX_BLOCKS_PER_QUERY);
  const jobs: (() => Promise<FeedEvent[]>)[] = [];
  for (const c of contracts) {
    for (const t of tiles) jobs.push(() => scanTile(source, c, t.fromBlock, t.toBlock, counters));
  }

  const fresh: FeedEvent[] = [];
  try {
    for (let i = 0; i < jobs.length; i += FEED_CONCURRENCY) {
      const batch = await Promise.all(jobs.slice(i, i + FEED_CONCURRENCY).map((j) => j()));
      for (const part of batch) fresh.push(...part);
    }
  } catch (err) {
    // Incomplete scan: UNKNOWN, cursor not advanced, no partial window
    // presented as complete.
    return unknown(
      `detector feed scan incomplete (blocks ${windowFrom.toString()}–${head.blockNumber.toString()}): ${sanitizeDetail(err instanceof Error ? err.message : String(err)) ?? 'log query failed'}. Partial results are discarded rather than shown as a complete window.`,
      partialErrors,
    );
  }

  let events = dedupeFeedEvents([...cachedEvents, ...fresh]).filter(
    (e) => e.blockNumber >= windowFrom && e.blockNumber <= head.blockNumber,
  );
  if (events.length > FEED_MAX_EVENTS) {
    return unknown(`detector feed window holds ${events.length} events, above the ${FEED_MAX_EVENTS} bound — refusing to present a truncated window as complete`, partialErrors);
  }

  // Bounded block-timestamp lookups for the most recent event blocks.
  const needTs = [...new Set(events.filter((e) => e.timestamp === null).map((e) => e.blockNumber))]
    .sort((a, b) => (a > b ? -1 : 1))
    .slice(0, FEED_MAX_TIMESTAMP_BLOCKS);
  if (needTs.length > 0) {
    const tsByBlock = new Map<string, bigint>();
    await Promise.all(
      needTs.map(async (b) => {
        try {
          const blk = await source.getBlock(b);
          tsByBlock.set(b.toString(), blk.timestamp);
        } catch {
          /* timestamp stays null = UNKNOWN, never invented */
        }
      }),
    );
    events = events.map((e) => {
      if (e.timestamp !== null || !tsByBlock.has(e.blockNumber.toString())) return e;
      const ts = tsByBlock.get(e.blockNumber.toString()) as bigint;
      // Same plausibility cap cached events get (bughunt
      // 2026-12-12): a lying RPC returning a far-future timestamp
      // for an event block at/below head is UNKNOWN, not a fact.
      return { ...e, timestamp: ts > head.timestamp + 300n || ts < 0n ? null : ts };
    });
  }

  // Observed block interval from window endpoints (for forecast days).
  let blockIntervalSeconds: number | null = null;
  if (head.blockNumber > windowFrom) {
    try {
      const start = await source.getBlock(windowFrom);
      const secs = Number(head.timestamp - start.timestamp);
      const blocks = Number(head.blockNumber - windowFrom);
      if (secs > 0 && blocks > 0) blockIntervalSeconds = secs / blocks;
    } catch {
      blockIntervalSeconds = null;
    }
  }

  const cursor = { block: head.blockNumber, hash: head.hash };
  // DAY1-S2 + Sergeant 2b: a truncated checkpoint would make the
  // next load claim a complete window from incomplete cached events.
  // Above the event/char bounds the checkpoint is skipped (named),
  // never truncated; compact v2 tuples keep 4,000 events inside the
  // char bound for typical provenance shapes.
  if (events.length > FEED_MAX_STORED_EVENTS) {
    partialErrors.push(`event count ${events.length} exceeds the ${FEED_MAX_STORED_EVENTS}-event cache bound — checkpoint not saved, next load rescans the full window`);
  } else {
    const serialized = JSON.stringify({
      v: 2,
      chainId: cfg.chainId,
      paymaster,
      registry,
      contractsFingerprint,
      cursorBlock: head.blockNumber.toString(),
      cursorHash: head.hash,
      events: events.map(serializeEventTuple),
    } satisfies StoredFeed);
    if (serialized.length > FEED_MAX_STORED_CHARS) {
      partialErrors.push(`serialized checkpoint ${serialized.length} chars exceeds the ${FEED_MAX_STORED_CHARS}-char cache bound — checkpoint not saved, next load rescans the full window`);
    } else {
      store.save(serialized);
    }
  }

  const window: FeedWindow = {
    fromBlock: windowFrom,
    toBlock: head.blockNumber,
    headBlock: head.blockNumber,
    tiles: tiles.length,
    queries: counters.queries,
    cachedBlocks: scanFrom > windowFrom ? scanFrom - windowFrom : 0n,
  };
  const counts = countEvents(events);
  if (events.length === 0) {
    return {
      ...base,
      status: 'unknown',
      sourceKind: 'live',
      window,
      events,
      counts,
      unavailableReason: `no GasPass events observed in scanned window blocks ${windowFrom.toString()}–${head.blockNumber.toString()} (${contracts.length} contracts, ${counters.queries} log queries). Trend/forecast are UNKNOWN — an empty window is not presented as zero risk.`,
      partialErrors,
      contracts: contractsSummary,
      cursor,
      checkpointSource,
      blockIntervalSeconds,
    };
  }
  return {
    ...base,
    status: 'live',
    sourceKind: 'live',
    window,
    events,
    counts,
    partialErrors,
    contracts: contractsSummary,
    cursor,
    checkpointSource,
    blockIntervalSeconds,
  };
}

/* ------------------------------------------------------------------ */
/* Trend / forecast / findings — observed events only                  */
/* ------------------------------------------------------------------ */

export interface FeedTrendBucket {
  label: string;
  fromBlock: bigint;
  toBlock: bigint;
  spentWei: bigint;
  settledCount: number;
  failedCount: number;
  fallbackCount: number;
}

export interface FeedTrend {
  available: boolean;
  unavailableReason?: string;
  buckets: FeedTrendBucket[];
  direction?: string;
}

export function deriveFeedTrend(feed: DetectorFeedResult | null, bucketCount = 5): FeedTrend {
  if (!feed || !feed.window) {
    return { available: false, unavailableReason: feed?.unavailableReason ?? 'detector feed not loaded', buckets: [] };
  }
  if (feed.events.length === 0) {
    return { available: false, unavailableReason: feed.unavailableReason ?? 'no events observed in the scanned window', buckets: [] };
  }
  const { fromBlock, toBlock } = feed.window;
  const totalBlocks = toBlock - fromBlock + 1n;
  const wanted = Number.isFinite(bucketCount) ? Math.floor(bucketCount) : 5;
  const n = Math.max(2, Math.min(wanted, Number(totalBlocks)));
  const buckets: FeedTrendBucket[] = [];
  for (let i = 0; i < n; i++) {
    const bFrom = fromBlock + (totalBlocks * BigInt(i)) / BigInt(n);
    const bTo = fromBlock + (totalBlocks * BigInt(i + 1)) / BigInt(n) - 1n;
    const inBucket = feed.events.filter((e) => e.blockNumber >= bFrom && e.blockNumber <= bTo);
    buckets.push({
      label: `blocks ${bFrom.toString()}–${bTo.toString()}`,
      fromBlock: bFrom,
      toBlock: bTo,
      // SpendSettled only — UserOperationEvent would double-count the
      // same sponsorship (EntryPoint total vs paymaster settlement).
      spentWei: inBucket
        .filter((e) => e.name === 'SpendSettled')
        .reduce((a, e) => a + (e.gasCostWei ?? 0n), 0n),
      settledCount: inBucket.filter((e) => e.name === 'SpendSettled').length,
      failedCount: inBucket.filter((e) => e.kind === 'failed').length,
      fallbackCount: inBucket.filter((e) => e.kind === 'fallback').length,
    });
  }
  const half = Math.floor(n / 2);
  const sum = (xs: FeedTrendBucket[], f: (b: FeedTrendBucket) => number) => xs.reduce((a, b) => a + f(b), 0);
  const badFirst = sum(buckets.slice(0, half), (b) => b.failedCount + b.fallbackCount);
  const badSecond = sum(buckets.slice(half), (b) => b.failedCount + b.fallbackCount);
  const spendFirst = buckets.slice(0, half).reduce((a, b) => a + b.spentWei, 0n);
  const spendSecond = buckets.slice(half).reduce((a, b) => a + b.spentWei, 0n);
  const dir = (a: number | bigint, b: number | bigint) => (b > a ? 'rising' : b < a ? 'falling' : 'flat');
  return {
    available: true,
    buckets,
    direction:
      `Observed window blocks ${fromBlock.toString()}–${toBlock.toString()} (${feed.counts.total} event(s), LIVE chain reads): ` +
      `failed+fallback ${dir(badFirst, badSecond)} (${badFirst} in the first half → ${badSecond} in the second), ` +
      `settled sponsor spend ${dir(spendFirst, spendSecond)}. Half-over-half description of observed events only — not a prediction.`,
  };
}

export interface FeedForecast {
  available: boolean;
  unavailableReason?: string;
  estimatedBlocks?: number;
  estimatedDays?: number;
  method?: string;
}

export function deriveFeedForecast(
  feed: DetectorFeedResult | null,
  availableWei: bigint | null,
): FeedForecast {
  if (!feed || !feed.window) {
    return { available: false, unavailableReason: feed?.unavailableReason ?? 'detector feed not loaded' };
  }
  if (availableWei === null || availableWei < 0n) {
    return { available: false, unavailableReason: 'budget available amount not loaded — no exhaustion forecast is invented' };
  }
  const settled = feed.events.filter((e) => e.name === 'SpendSettled' && e.gasCostWei !== null);
  const totalSpent = settled.reduce((a, e) => a + (e.gasCostWei as bigint), 0n);
  const windowBlocks = feed.window.toBlock - feed.window.fromBlock + 1n;
  if (settled.length === 0 || totalSpent === 0n) {
    return {
      available: false,
      unavailableReason: `no settled sponsor spend observed in window blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()} — a spend rate cannot be derived, so no forecast is invented`,
    };
  }
  // blocks = available / (spent per block), kept in bigint until the end.
  const estimatedBlocks = Number((availableWei * windowBlocks) / totalSpent);
  const estimatedDays =
    feed.blockIntervalSeconds && feed.blockIntervalSeconds > 0
      ? Math.round(((estimatedBlocks * feed.blockIntervalSeconds) / 86_400) * 10) / 10
      : undefined;
  return {
    available: true,
    estimatedBlocks,
    ...(estimatedDays !== undefined ? { estimatedDays } : {}),
    method:
      `Linear estimate from observed events only: ${settled.length} SpendSettled event(s) totalling ` +
      `${totalSpent.toString()} wei over ${windowBlocks.toString()} blocks (blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()}); ` +
      `budget available ÷ that per-block rate ≈ ${estimatedBlocks.toLocaleString('en-US')} block(s)` +
      (estimatedDays !== undefined
        ? ` ≈ ${estimatedDays} day(s) at the observed ${feed.blockIntervalSeconds?.toFixed(2)}s/block`
        : ' (block interval unread — days not estimated)') +
      `. Assumes future spend equals the observed window rate.`,
  };
}

export interface FeedFinding {
  id: string;
  category: 'failures' | 'attack_pattern' | 'data_quality';
  claimType: 'fact' | 'anomaly' | 'hypothesis';
  severity: FeedSeverity;
  title: string;
  explanation: string;
  evidenceIds: string[];
  advisoryOnly: true;
}

/** Deterministic attack-pattern checks over observed events only. */
export function deriveFeedFindings(feed: DetectorFeedResult | null): FeedFinding[] {
  if (!feed || !feed.window || feed.events.length === 0) return [];
  const findings: FeedFinding[] = [];
  const win = `blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()}`;

  const trips = feed.events.filter((e) => e.name === 'CircuitBreakerTripped');
  if (trips.length > 0) {
    findings.push({
      id: 'feed-breaker-tripped',
      category: 'attack_pattern',
      claimType: 'fact',
      severity: 'critical',
      title: `Circuit breaker tripped ${trips.length} time(s) in the observed window`,
      explanation: `Observed on-chain in ${win}. Sponsorship is fail-closed while halted; investigate the recorded reason before any reset (recommendation only).`,
      evidenceIds: trips.map((e) => e.id),
      advisoryOnly: true,
    });
  }

  const failed = feed.events.filter((e) => e.kind === 'failed');
  const uoe = feed.events.filter((e) => e.name === 'UserOperationEvent');
  if (uoe.length >= 4 && failed.length / uoe.length >= 0.5) {
    findings.push({
      id: 'feed-failure-ratio',
      category: 'failures',
      claimType: 'anomaly',
      severity: 'warning',
      title: `High UserOp failure ratio: ${failed.length}/${uoe.length} in the observed window`,
      explanation: `Rule: ≥50% of ≥4 observed UserOperationEvents with success=false (${win}). Consistent with probing, a broken target, or misconfigured clients — the events alone cannot distinguish these (hypothesis space, not established).`,
      evidenceIds: failed.map((e) => e.id),
      advisoryOnly: true,
    });
  }

  const bySender = new Map<string, FeedEvent[]>();
  for (const e of failed) {
    if (!e.user) continue;
    const key = e.user.toLowerCase();
    bySender.set(key, [...(bySender.get(key) ?? []), e]);
  }
  for (const [sender, evs] of bySender) {
    if (evs.length >= 3) {
      findings.push({
        id: `feed-repeat-failures-${sender.slice(2, 10)}`,
        category: 'attack_pattern',
        claimType: 'hypothesis',
        severity: 'warning',
        title: `Repeated failed UserOps from one sender (${evs.length})`,
        explanation: `HYPOTHESIS (not established): sender ${sender} has ${evs.length} failed UserOps in ${win}. Repeated probing and a misconfigured client look identical in these events.`,
        evidenceIds: evs.map((e) => e.id),
        advisoryOnly: true,
      });
    }
  }

  if (feed.counts.fallback > 0) {
    findings.push({
      id: 'feed-fallback-events',
      category: 'attack_pattern',
      claimType: 'fact',
      severity: 'warning',
      title: `${feed.counts.fallback} fallback/settlement-failure event(s) observed`,
      explanation: `SpendRecordFailed / DefenderReportFailed / SpendSettledAfterRevoke in ${win} — D2 fallback-class signals observed directly on-chain, not inferred.`,
      evidenceIds: feed.events.filter((e) => e.kind === 'fallback').map((e) => e.id),
      advisoryOnly: true,
    });
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* Real viem source (read-only; same transport bounds as liveAdapter)  */
/* ------------------------------------------------------------------ */

const USER_OPERATION_EVENT = parseAbiItem(
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
);

function abiEvents(abi: readonly unknown[], names: readonly string[]): unknown[] {
  return abi.filter(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      (item as { type?: string }).type === 'event' &&
      names.includes((item as { name?: string }).name ?? ''),
  );
}

export function createViemFeedSource(cfg: DashboardConfig = defaultConfig): DetectorFeedSource {
  const chain = defineChain({
    id: cfg.chainId,
    name: 'Pharos Atlantic Testnet',
    nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
    rpcUrls: { default: { http: [cfg.rpcUrl] } },
    blockExplorers: { default: { name: 'PharosScan', url: PHAROS_ATLANTIC_EXPLORER_URL } },
  });
  const client: PublicClient = createPublicClient({
    chain,
    transport: http(cfg.rpcUrl, { timeout: RPC_READ_TIMEOUT_MS, retryCount: 0 }),
  });
  const paymasterEvents = abiEvents(gasPassPaymasterAbi as readonly unknown[], FEED_EVENT_NAMES.paymaster);
  const eventsByRole: Record<FeedContractRole, unknown[]> = {
    paymaster: paymasterEvents,
    'unit-paymaster': paymasterEvents,
    'proof-paymaster': paymasterEvents,
    registry: abiEvents(gasPassRegistryAbi as readonly unknown[], FEED_EVENT_NAMES.registry),
    defender: abiEvents(selfDefendingControllerAbi as readonly unknown[], FEED_EVENT_NAMES.defender),
    entrypoint: [USER_OPERATION_EVENT],
  };
  return {
    async getChainId() {
      return client.getChainId();
    },
    async getHead() {
      const block = await client.getBlock();
      return { blockNumber: block.number, timestamp: block.timestamp, hash: block.hash };
    },
    async getBlock(blockNumber: bigint) {
      const block = await client.getBlock({ blockNumber });
      return { timestamp: block.timestamp, hash: block.hash };
    },
    async getLogs(query: FeedLogQuery) {
      const logs = await client.getLogs({
        address: query.address as Address,
        events: eventsByRole[query.role] as never,
        ...(query.paymasterFilter ? { args: { paymaster: query.paymasterFilter as Address } } : {}),
        fromBlock: query.fromBlock,
        toBlock: query.toBlock,
      } as never);
      return (logs as unknown as Record<string, unknown>[]).map((l) => ({
        eventName: String(l['eventName'] ?? ''),
        address: String(l['address'] ?? query.address),
        blockNumber: (l['blockNumber'] as bigint | null) ?? null,
        blockHash: (l['blockHash'] as string | null) ?? null,
        transactionHash: (l['transactionHash'] as string | null) ?? null,
        logIndex: (l['logIndex'] as number | null) ?? null,
        removed: l['removed'] === true,
        args: (l['args'] as Record<string, unknown>) ?? {},
      }));
    },
    async getDefenderAddress() {
      const paymaster = parseEnvAddress(cfg.paymasterAddress ?? undefined);
      if (!paymaster) return null;
      const defender = (await client.readContract({
        address: paymaster,
        abi: gasPassPaymasterAbi,
        functionName: 'defender',
      })) as Address;
      return parseEnvAddress(defender);
    },
  };
}

/**
 * In-flight dedupe: concurrent callers (e.g. a screen remount or
 * React StrictMode double-effect) share one scan instead of issuing
 * duplicate eth_getLogs tiles. The entry is cleared as soon as the
 * scan settles, so a later refresh always rescans — no stale result
 * is ever served from memory.
 */
const inFlight = new Map<string, Promise<unknown>>();
export function dedupeInFlight<T>(key: string, start: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = start().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

/** Convenience: load with the dashboard config + real RPC source. */
export function loadLiveDetectorFeed(cfg: DashboardConfig = defaultConfig): Promise<DetectorFeedResult> {
  const key = [
    cfg.chainId, cfg.rpcUrl, cfg.paymasterAddress ?? '',
    cfg.unitPaymasterAddress ?? '', cfg.proofPaymasterAddress ?? '',
    cfg.registryAddress ?? '', cfg.entryPointAddress ?? '',
    cfg.detectorIndexerUrl ?? '',
  ].join('|');
  const indexer = cfg.detectorIndexerUrl ? createHttpFeedIndexer(cfg.detectorIndexerUrl) : undefined;
  return dedupeInFlight(key, () => loadDetectorFeed(cfg, createViemFeedSource(cfg), { indexer }));
}
