/**
 * topology.ts — deployment topology presets + legacy scope-blind
 * deprecation warning.
 *
 * GasPass ships several deployment topologies with materially
 * different safety properties (docs/ARCHITECTURE_OVERVIEW.md,
 * docs/LIMITATIONS.md #2/#13). Integrators previously had to mine
 * prose docs to learn which properties their deployment actually
 * has. A preset names the topology and states, in code:
 * - deposit isolation (per-policy unit vs shared singleton),
 * - whether scoped-grant target/selector scope is enforced per
 *   operation or the unit is legacy scope-blind,
 * - stream/reservation defaults that are safe for that topology,
 * - that legacy 84-byte paymasterData is OFF (116-byte only).
 * Presets carry NO addresses: deployment addresses stay required
 * config (src/config.ts address policy), never baked in here.
 */
import { ConfigurationError } from './errors.js';
import { describeUnknownKey } from './validation.js';

export type GasPassTopologyName =
  | 'per-policy-unit'
  | 'singleton'
  | 'scoped-proof-unit'
  | 'full-stack-unit'
  | 'native-sponsor';

export interface GasPassTopologyPreset {
  name: GasPassTopologyName;
  label: string;
  /** 'per-policy' = B-1:1 bound; 'shared' = one deposit, many policies. */
  depositIsolation: 'per-policy' | 'shared' | 'native-locked-balance';
  /**
   * 'per-operation' = scoped grant target/selector enforced per op;
   * 'scope-blind-legacy' = grant authorizes the whole policy
   * allowlist (singleton/unit, disclosed); 'native' = willPay
   * decision model, no ERC-4337 scoped grants.
   */
  scopeEnforcement: 'per-operation' | 'scope-blind-legacy' | 'native';
  /** Safe default: streams only on a latched (streamBoundsEnforced) unit. */
  streamsDefault: 'off' | 'latched-unit-only';
  /**
   * 'enabled' = reservation layer is part of the topology (still
   * verify wiring); 'off' = topology ships without it (matrix cell
   * 'no') — do not assume pre-reservation protection; 'not-applicable'
   * = non-ERC-4337 topology.
   */
  reservationDefault: 'enabled' | 'off' | 'not-applicable';
  /** Legacy 84-byte paymasterData: off in every current topology. */
  legacyPaymasterDataAllowed: false;
  warnings: readonly string[];
}

/** Frozen safety presets for every known GasPass deployment topology, keyed by topology name. */
export const TOPOLOGY_PRESETS: Readonly<Record<GasPassTopologyName, GasPassTopologyPreset>> =
  Object.freeze({
    'per-policy-unit': Object.freeze({
      name: 'per-policy-unit',
      label: 'Per-policy unit (B-1:1)',
      depositIsolation: 'per-policy',
      scopeEnforcement: 'scope-blind-legacy',
      streamsDefault: 'off',
      reservationDefault: 'enabled',
      legacyPaymasterDataAllowed: false,
      warnings: Object.freeze([
        'Scope-blind legacy unit: a scoped grant authorizes the whole policy allowlist up to maxCost — dedicate one policy per scope.',
        'Streams stay OFF unless this unit is stream-bound latched (enableStreamBounds).',
      ]),
    }),
    singleton: Object.freeze({
      name: 'singleton',
      label: 'Singleton paymaster (shared deposit)',
      depositIsolation: 'shared',
      scopeEnforcement: 'scope-blind-legacy',
      streamsDefault: 'off',
      reservationDefault: 'enabled',
      legacyPaymasterDataAllowed: false,
      warnings: Object.freeze([
        'Shared deposit: the B-1:1 per-policy bound does NOT apply; a compromised sponsor is bounded only by policy caps/defender cap.',
        'Scope-blind legacy unit: a scoped grant authorizes the whole policy allowlist up to maxCost — dedicate one policy per scope.',
        'Streams stay OFF unless this unit is stream-bound latched (enableStreamBounds).',
      ]),
    }),
    'scoped-proof-unit': Object.freeze({
      name: 'scoped-proof-unit',
      label: 'ScopedAuthorization proof unit (minimal)',
      depositIsolation: 'per-policy',
      scopeEnforcement: 'per-operation',
      streamsDefault: 'off',
      // Matrix cell is 'no': the minimal proof unit ships without
      // defender/reservation/stream wiring, so the preset must not
      // claim reservation as a default (preset/matrix consistency).
      reservationDefault: 'off',
      legacyPaymasterDataAllowed: false,
      warnings: Object.freeze([
        'Minimal proof topology: per-operation scope is enforced, but defender/reservation/stream layers may be unwired — verify wiring before relying on them.',
      ]),
    }),
    'full-stack-unit': Object.freeze({
      name: 'full-stack-unit',
      label: 'Full-stack unit (defender + reservation + scoped auth)',
      depositIsolation: 'per-policy',
      scopeEnforcement: 'per-operation',
      streamsDefault: 'latched-unit-only',
      reservationDefault: 'enabled',
      legacyPaymasterDataAllowed: false,
      warnings: Object.freeze([
        'Streams only when the unit is stream-bound latched; otherwise keep streams OFF.',
      ]),
    }),
    'native-sponsor': Object.freeze({
      name: 'native-sponsor',
      label: 'Native sponsor (willPay, type-0x53)',
      depositIsolation: 'native-locked-balance',
      scopeEnforcement: 'native',
      streamsDefault: 'off',
      reservationDefault: 'not-applicable',
      legacyPaymasterDataAllowed: false,
      warnings: Object.freeze([
        'Native sponsorship is organizer-gated: locked-balance funding and allowlisting are not performed by the SDK or the deploy script.',
        'Deploy defaults are permissive in places (senderCallerAllowed=true, no per-tx reserve cap unless set) — see scripts/DeployNativeSponsor.s.sol.',
      ]),
    }),
  });

/** Every known GasPass topology name, in preset definition order. */
export const TOPOLOGY_NAMES = Object.freeze(
  Object.keys(TOPOLOGY_PRESETS) as GasPassTopologyName[],
);

/** Resolve a topology preset by name; unknown names fail closed. */
export function getTopologyPreset(name: GasPassTopologyName): GasPassTopologyPreset {
  // hasOwn, not a bare index (bughunt-s1 2026-12-15): '__proto__' /
  // 'constructor' resolved through Object.prototype and returned a
  // truthy non-preset, so the unknown-name fail-closed never fired.
  const preset = Object.hasOwn(TOPOLOGY_PRESETS, name as string)
    ? TOPOLOGY_PRESETS[name]
    : undefined;
  if (!preset) {
    throw new ConfigurationError(
      `Unknown GasPass topology (known: ${TOPOLOGY_NAMES.join(', ')}). ` +
        'Refusing to guess a topology — its safety properties differ per deployment.',
    );
  }
  return preset;
}

// ---------------------------------------------------------------------------
// Canonical protection matrix
// ---------------------------------------------------------------------------

/**
 * Tri-state protection cell. 'verify-wiring' is deliberately not a
 * yes: the layer exists in the contracts but whether THIS deployment
 * wired it (non-zero pointer + role grants) must be read on-chain
 * (paymaster defender()/reservation()/streamController()) before
 * relying on it. A preset names a topology, never a live deployment.
 */
export type TopologyProtectionState = 'yes' | 'no' | 'verify-wiring' | 'not-applicable';

export interface GasPassTopologyProtectionRow {
  topology: GasPassTopologyName;
  /** Per-policy deposit bound (B-1:1) confines a compromised sponsor. */
  depositIsolation: TopologyProtectionState;
  /** Scoped-grant target/selector enforced per operation. */
  perOperationScope: TopologyProtectionState;
  /** Defender circuit breaker / caps wired. */
  defender: TopologyProtectionState;
  /** Pre-reservation race protection wired. */
  reservation: TopologyProtectionState;
  /** Streams safe to enable (stream-bound latched unit only). */
  streams: TopologyProtectionState;
  /** Legacy 84-byte paymasterData accepted. Always 'no' today. */
  legacyPaymasterData: 'no';
}

/**
 * Canonical matrix: which topology has which protection. This is the
 * single source docs/TOPOLOGY_AND_OWNER_RISK.md renders; if the two
 * disagree, this table wins and the doc is the bug.
 */
export const TOPOLOGY_PROTECTION_MATRIX: readonly GasPassTopologyProtectionRow[] =
  Object.freeze([
    Object.freeze({ topology: 'per-policy-unit', depositIsolation: 'yes', perOperationScope: 'no', defender: 'verify-wiring', reservation: 'verify-wiring', streams: 'no', legacyPaymasterData: 'no' } as const),
    Object.freeze({ topology: 'singleton', depositIsolation: 'no', perOperationScope: 'no', defender: 'verify-wiring', reservation: 'verify-wiring', streams: 'no', legacyPaymasterData: 'no' } as const),
    Object.freeze({ topology: 'scoped-proof-unit', depositIsolation: 'yes', perOperationScope: 'yes', defender: 'no', reservation: 'no', streams: 'no', legacyPaymasterData: 'no' } as const),
    Object.freeze({ topology: 'full-stack-unit', depositIsolation: 'yes', perOperationScope: 'yes', defender: 'yes', reservation: 'yes', streams: 'verify-wiring', legacyPaymasterData: 'no' } as const),
    Object.freeze({ topology: 'native-sponsor', depositIsolation: 'not-applicable', perOperationScope: 'not-applicable', defender: 'not-applicable', reservation: 'not-applicable', streams: 'not-applicable', legacyPaymasterData: 'no' } as const),
  ]);

/**
 * Warnings for a planned use of a topology. Returns [] only when the
 * topology actually carries every requested protection; a
 * 'verify-wiring' cell always warns (read the pointers on-chain).
 * Never throws for a known topology — the caller decides policy;
 * unknown names fail closed via getTopologyPreset.
 */
export function topologyUseWarnings(
  name: GasPassTopologyName,
  use: { scopedGrants?: boolean; streams?: boolean; sharedDepositOk?: boolean } = {},
): string[] {
  const preset = getTopologyPreset(name);
  // Typo guard (bughunt-s1): `{ stream: true }` / a truthy string
  // silently read as "not requested", dropping the exact warning
  // this helper exists to emit.
  if (use === null || typeof use !== 'object' || Array.isArray(use)) {
    throw new ConfigurationError('topologyUseWarnings use must be an object { scopedGrants?, streams?, sharedDepositOk? }.');
  }
  for (const key of Object.keys(use)) {
    if (!['scopedGrants', 'streams', 'sharedDepositOk'].includes(key)) {
      throw new ConfigurationError(
        `topologyUseWarnings use has unknown option ${describeUnknownKey(key)} (allowed: scopedGrants, streams, sharedDepositOk); refusing to silently ignore it — check for a typo.`,
      );
    }
    if (typeof (use as Record<string, unknown>)[key] !== 'boolean') {
      throw new ConfigurationError(`topologyUseWarnings use.${key} must be a boolean when supplied.`);
    }
  }
  const row = TOPOLOGY_PROTECTION_MATRIX.find((r) => r.topology === name);
  const out: string[] = [...preset.warnings];
  if (use.scopedGrants && row?.perOperationScope !== 'yes') {
    out.push(
      `Scoped grants on ${name}: per-operation scope is ${row?.perOperationScope ?? 'unknown'} — ` +
        'a grant may authorize the whole policy allowlist up to maxCost. Dedicate one policy per scope, or use a per-operation topology.',
    );
  }
  if (use.streams && row?.streams !== 'yes') {
    out.push(
      `Streams on ${name}: streams cell is ${row?.streams ?? 'unknown'} — enable only on a stream-bound latched unit, otherwise keep streams OFF.`,
    );
  }
  if (!use.sharedDepositOk && row?.depositIsolation === 'no') {
    out.push(
      `${name} has a shared deposit: no B-1:1 per-policy bound; a compromised sponsor is bounded only by policy/defender caps.`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Legacy scope-blind read deprecation
// ---------------------------------------------------------------------------

const warnedScopeBlindMethods = new Set<string>();

/** Deprecation warning text for the legacy scope-blind authorization reads, emitted once per method per process. */
export const LEGACY_SCOPE_BLIND_DEPRECATION =
  'GasPass SDK deprecation: getAuthorization()/isAuthorized() are legacy ' +
  'SCOPE-BLIND existence reads — they do not check a scoped grant\'s signed ' +
  'target/selector. Never gate sponsorship on them alone; use ' +
  'getAuthorizationForCalls(policyId, user, calls) for the per-operation ' +
  'read. This warning fires once per method per process.';

/**
 * Emit the scope-blind deprecation warning once per method per
 * process. `sink` is injectable for tests/logging; default
 * `console.warn`. Returns true when a warning was emitted.
 */
export function warnLegacyScopeBlindRead(
  method: 'getAuthorization' | 'isAuthorized',
  sink: (message: string) => void = (m) => console.warn(m),
): boolean {
  // Runtime allowlist (bug-hunt round 2): the TS union does not stop
  // a JS caller passing arbitrary strings — each unique one grew
  // the warned-set without bound and was interpolated into the
  // warning, so a newline-bearing "method" forged log lines. Only
  // the two real methods warn; anything else is a caller bug and
  // the raw value is never echoed.
  if (method !== 'getAuthorization' && method !== 'isAuthorized') {
    throw new ConfigurationError(
      "warnLegacyScopeBlindRead method must be 'getAuthorization' or 'isAuthorized'.",
    );
  }
  if (typeof sink !== 'function') {
    throw new ConfigurationError('warnLegacyScopeBlindRead sink must be a function.');
  }
  if (warnedScopeBlindMethods.has(method)) return false;
  // Mark warned only after the sink accepts it (bughunt-s1): a
  // throwing sink previously consumed the once-per-process warning,
  // so no later call ever emitted it.
  sink(`${LEGACY_SCOPE_BLIND_DEPRECATION} (called via ${method})`);
  warnedScopeBlindMethods.add(method);
  return true;
}

/** Test hook: forget which scope-blind warnings already fired. */
export function resetLegacyScopeBlindWarnings(): void {
  warnedScopeBlindMethods.clear();
}
