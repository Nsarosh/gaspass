/**
 * scoped-grant.test.ts — per-operation scoped authorization helper +
 * example stay runnable and fail-closed (offline; recorded responses,
 * no chain access). Live discrimination evidence:
 * evidence/full-stack-redeploy/GRANT_STEP19_S1.md and
 * evidence/scoped-authorization-deploy/RESULT.md.
 */
import { describe, expect, it } from 'vitest';
import type { PublicClient } from 'viem';
import { GasPassInspector, ValidationError } from '../src/index.js';
import {
  GRANT_SELECTOR,
  GRANT_TARGET,
  GRANT_USER,
  SCOPED_UNITS,
  runScopedGrantExample,
} from '../examples/scoped-grant.js';

describe('scoped-grant example (offline)', () => {
  it('discriminates in-scope vs out-of-scope for both live units', async () => {
    const summary = await runScopedGrantExample('offline');
    expect(summary.mode).toBe('offline');
    for (const unit of SCOPED_UNITS) {
      expect(summary.results[`${unit.name}:in-scope run(uint256)`]).toBe(true);
      expect(summary.results[`${unit.name}:out-of-scope target`]).toBe(false);
      expect(summary.results[`${unit.name}:out-of-scope selector`]).toBe(false);
      expect(summary.results[`${unit.name}:mixed batch (one in, one out)`]).toBe(false);
      expect(
        summary.results[`${unit.name}:empty call list rejected locally`],
      ).toBe(true);
    }
    expect(summary.lines.join('\n')).toContain('Scoped-grant OK');
    // Both deployment records are cited, with their paymasters.
    const text = summary.lines.join('\n');
    expect(text).toContain('0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7');
    expect(text).toContain('0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4');
  });
});

describe('getAuthorizationForCalls validation', () => {
  function countingInspector() {
    let rpcCalls = 0;
    const client = {
      readContract: async () => {
        rpcCalls += 1;
        return [true, 0n];
      },
      getBlock: async () => ({ timestamp: 1_700_000_000n }),
    } as unknown as PublicClient;
    const inspector = new GasPassInspector(
      { registryAddress: SCOPED_UNITS[0]!.registryAddress },
      client,
    );
    return { inspector, calls: () => rpcCalls };
  }

  it('rejects empty/malformed call lists before any RPC', async () => {
    const { inspector, calls } = countingInspector();
    const policyId = SCOPED_UNITS[0]!.policyId;
    await expect(
      inspector.getAuthorizationForCalls(policyId, GRANT_USER, []),
    ).rejects.toThrow(ValidationError);
    await expect(
      inspector.getAuthorizationForCalls(policyId, GRANT_USER, [
        { target: '0x1234' as never, selector: GRANT_SELECTOR },
      ]),
    ).rejects.toThrow(ValidationError);
    await expect(
      inspector.getAuthorizationForCalls(policyId, GRANT_USER, [
        { target: GRANT_TARGET, selector: '0xZZZZZZZZ' as never },
      ]),
    ).rejects.toThrow(ValidationError);
    await expect(
      inspector.getAuthorizationForCalls(policyId, GRANT_USER, [
        { target: GRANT_TARGET, selector: '0xa444f5' as never },
      ]),
    ).rejects.toThrow(ValidationError);
    expect(calls()).toBe(0);
  });

  it('derives expired from the latest block timestamp (valid through expiry second)', async () => {
    const expiry = 1_700_000_000n;
    const client = {
      readContract: async () => [true, expiry],
      getBlock: async () => ({ timestamp: expiry }),
    } as unknown as PublicClient;
    const inspector = new GasPassInspector(
      { registryAddress: SCOPED_UNITS[0]!.registryAddress },
      client,
    );
    const auth = await inspector.getAuthorizationForCalls(
      SCOPED_UNITS[0]!.policyId,
      GRANT_USER,
      [{ target: GRANT_TARGET, selector: GRANT_SELECTOR }],
    );
    expect(auth).toEqual({ granted: true, expiry, expired: false });
  });

  it('concurrent expiry derivations share one getBlock RPC (in-flight dedupe)', async () => {
    let blockCalls = 0;
    const client = {
      readContract: async () => [true, 0n],
      getBlock: async () => {
        blockCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { timestamp: 1_700_000_000n };
      },
    } as unknown as PublicClient;
    const inspector = new GasPassInspector(
      { registryAddress: SCOPED_UNITS[0]!.registryAddress },
      client,
    );
    const policyId = SCOPED_UNITS[0]!.policyId;
    await Promise.all([
      inspector.getAuthorization(policyId, GRANT_USER),
      inspector.getAuthorizationForCalls(policyId, GRANT_USER, [
        { target: GRANT_TARGET, selector: GRANT_SELECTOR },
      ]),
    ]);
    expect(blockCalls).toBe(1);
    // Settled promises are dropped: a later read fetches fresh.
    await inspector.getAuthorization(policyId, GRANT_USER);
    expect(blockCalls).toBe(2);
  });
});
