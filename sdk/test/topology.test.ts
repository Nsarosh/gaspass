/**
 * topology.test.ts — topology presets + legacy scope-blind deprecation.
 */
import { describe, expect, it } from 'vitest';
import {
  getTopologyPreset,
  resetLegacyScopeBlindWarnings,
  TOPOLOGY_NAMES,
  TOPOLOGY_PRESETS,
  warnLegacyScopeBlindRead,
} from '../src/topology.js';

describe('topology presets', () => {
  it('covers every named topology with legacy paymasterData off', () => {
    expect(TOPOLOGY_NAMES).toEqual([
      'per-policy-unit',
      'singleton',
      'scoped-proof-unit',
      'full-stack-unit',
      'native-sponsor',
    ]);
    for (const name of TOPOLOGY_NAMES) {
      const preset = getTopologyPreset(name);
      expect(preset.name).toBe(name);
      expect(preset.legacyPaymasterDataAllowed).toBe(false);
      expect(preset.warnings.length).toBeGreaterThan(0);
      expect(Object.isFrozen(preset)).toBe(true);
    }
    expect(Object.isFrozen(TOPOLOGY_PRESETS)).toBe(true);
  });

  it('states the safety differences honestly', () => {
    expect(getTopologyPreset('per-policy-unit').depositIsolation).toBe('per-policy');
    expect(getTopologyPreset('singleton').depositIsolation).toBe('shared');
    expect(getTopologyPreset('singleton').scopeEnforcement).toBe('scope-blind-legacy');
    expect(getTopologyPreset('per-policy-unit').scopeEnforcement).toBe('scope-blind-legacy');
    expect(getTopologyPreset('full-stack-unit').scopeEnforcement).toBe('per-operation');
    expect(getTopologyPreset('native-sponsor').scopeEnforcement).toBe('native');
    expect(getTopologyPreset('singleton').warnings.join(' ')).toContain('B-1:1');
  });

  it('unknown topology fails closed instead of guessing', () => {
    expect(() => getTopologyPreset('mainnet' as never)).toThrow(/Unknown GasPass topology/);
  });
});

describe('legacy scope-blind deprecation warning', () => {
  it('warns once per method and names the replacement', () => {
    resetLegacyScopeBlindWarnings();
    const seen: string[] = [];
    const sink = (m: string) => seen.push(m);
    expect(warnLegacyScopeBlindRead('getAuthorization', sink)).toBe(true);
    expect(warnLegacyScopeBlindRead('getAuthorization', sink)).toBe(false);
    expect(warnLegacyScopeBlindRead('isAuthorized', sink)).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toContain('SCOPE-BLIND');
    expect(seen[0]).toContain('getAuthorizationForCalls');
    resetLegacyScopeBlindWarnings();
  });
});
