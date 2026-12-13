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
  reservationDefault: 'enabled' | 'not-applicable';
  /** Legacy 84-byte paymasterData: off in every current topology. */
  legacyPaymasterDataAllowed: false;
  warnings: readonly string[];
}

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
      reservationDefault: 'enabled',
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

export const TOPOLOGY_NAMES = Object.freeze(
  Object.keys(TOPOLOGY_PRESETS) as GasPassTopologyName[],
);

/** Resolve a topology preset by name; unknown names fail closed. */
export function getTopologyPreset(name: GasPassTopologyName): GasPassTopologyPreset {
  const preset = (TOPOLOGY_PRESETS as Record<string, GasPassTopologyPreset>)[name as string];
  if (!preset) {
    throw new ConfigurationError(
      `Unknown GasPass topology "${String(name)}" (known: ${TOPOLOGY_NAMES.join(', ')}). ` +
        'Refusing to guess a topology — its safety properties differ per deployment.',
    );
  }
  return preset;
}

// ---------------------------------------------------------------------------
// Legacy scope-blind read deprecation
// ---------------------------------------------------------------------------

const warnedScopeBlindMethods = new Set<string>();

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
  if (warnedScopeBlindMethods.has(method)) return false;
  warnedScopeBlindMethods.add(method);
  sink(`${LEGACY_SCOPE_BLIND_DEPRECATION} (called via ${method})`);
  return true;
}

/** Test hook: forget which scope-blind warnings already fired. */
export function resetLegacyScopeBlindWarnings(): void {
  warnedScopeBlindMethods.clear();
}
