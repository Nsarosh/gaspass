/**
 * spend-settled.test.ts — the `SpendSettled` event fragment must match
 * the contract exactly (Phase 7.2, defect 1.1).
 *
 * Root cause of the 54/55 vitest stand: the contract's `SpendSettled`
 * event has 8 fields since the Finding 1 fix (`postOpGasReserveCost`
 * added, GasPassPaymaster.sol:384-401), but the hand-written fragment
 * in `src/status.ts` listed 7 — topic0 `0x2424b296…` vs the contract's
 * `0xda666127…`, so `getLogs` matched nothing and no settlement was
 * ever found.
 *
 * These tests pin the fragment to the generated ABI (the Foundry build
 * output, the project's source of truth) without touching a chain:
 * encode a log with the GENERATED paymaster ABI, decode it with the
 * hand-written fragment, and assert all 8 arguments — including the
 * Finding 1 invariant streamPortion + basePortion ==
 * actualGasCost + postOpGasReserveCost.
 */
import { describe, expect, it } from 'vitest';
import {
  decodeEventLog,
  encodeAbiParameters,
  encodeEventTopics,
  parseAbiItem,
  toEventSelector,
  type Hex,
} from 'viem';
import { gasPassPaymasterAbi } from '../src/inspection-abis.generated.js';
import { SPEND_SETTLED_EVENT } from '../src/status.js';

const POLICY_ID = `0x${'11'.repeat(32)}` as Hex;
const USER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
const USER_OP_HASH = `0x${'22'.repeat(32)}` as Hex;

/** The contract's `SpendSettled` topic0 (GasPassPaymaster.sol:384-401). */
const CONTRACT_TOPIC0 =
  '0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216' as Hex;
/** The stale 7-field fragment's topic0 — the drift this test guards against. */
const STALE_TOPIC0 =
  '0x2424b29638bfb6e195259b762f1dd718a65472e7c0ebe923125a368cddcf5846' as Hex;

describe('SPEND_SETTLED_EVENT — ABI drift guard (Phase 7.2, defect 1.1)', () => {
  it('topic0 matches the contract (0xda666127…), not the stale 7-field fragment (0x2424b296…)', () => {
    expect(toEventSelector(SPEND_SETTLED_EVENT)).toBe(CONTRACT_TOPIC0);
    expect(toEventSelector(SPEND_SETTLED_EVENT)).not.toBe(STALE_TOPIC0);
    const stale = parseAbiItem(
      'event SpendSettled(bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, uint8 mode, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion)',
    );
    expect(toEventSelector(stale)).toBe(STALE_TOPIC0);
  });

  it('fragment selector matches the generated paymaster ABI event exactly', () => {
    const generated = gasPassPaymasterAbi.find(
      (e) => e.type === 'event' && e.name === 'SpendSettled',
    );
    expect(generated).toBeDefined();
    expect(toEventSelector(generated as never)).toBe(toEventSelector(SPEND_SETTLED_EVENT));
    expect(generated?.inputs?.length).toBe(8);
    expect(generated?.inputs?.map((i) => i.name)).toEqual([
      'policyId',
      'user',
      'userOpHash',
      'mode',
      'actualGasCost',
      'streamPortion',
      'basePortion',
      'postOpGasReserveCost',
    ]);
  });

  it('a log encoded with the generated ABI decodes through the fragment with all 8 arguments', () => {
    // Test vector from the dashboard audit (§5.2): 1,000,000 + 50,000 = 1,050,000.
    // The log is built ONLY from the generated ABI: topics via
    // `encodeEventTopics`, data via the generated event's own
    // non-indexed inputs — no hand-written encoding anywhere.
    const generated = gasPassPaymasterAbi.find(
      (e) => e.type === 'event' && e.name === 'SpendSettled',
    );
    expect(generated).toBeDefined();
    const topics = encodeEventTopics({
      abi: gasPassPaymasterAbi,
      eventName: 'SpendSettled',
      args: { policyId: POLICY_ID, user: USER, userOpHash: USER_OP_HASH },
    });
    const dataParams = (generated?.inputs ?? [])
      .filter((i) => !i.indexed)
      .map((i) => ({ type: i.type, name: i.name }));
    const data = encodeAbiParameters(dataParams, [
      0,
      1_000_000n,
      250_000n,
      800_000n,
      50_000n,
    ]);
    expect(topics[0]).toBe(CONTRACT_TOPIC0);
    const decoded = decodeEventLog({
      abi: [SPEND_SETTLED_EVENT],
      topics: topics as [`0x${string}`, ...`0x${string}`[]],
      data,
    });
    expect(decoded.eventName).toBe('SpendSettled');
    const a = decoded.args as Record<string, unknown>;
    expect(a['policyId']).toBe(POLICY_ID);
    expect(a['user']).toBe(USER);
    expect(a['userOpHash']).toBe(USER_OP_HASH);
    expect(a['mode']).toBe(0);
    expect(a['actualGasCost']).toBe(1_000_000n);
    expect(a['streamPortion']).toBe(250_000n);
    expect(a['basePortion']).toBe(800_000n);
    expect(a['postOpGasReserveCost']).toBe(50_000n);
    // Finding 1 invariant (contract): split sums to the SETTLED cost.
    expect((a['streamPortion'] as bigint) + (a['basePortion'] as bigint)).toBe(
      (a['actualGasCost'] as bigint) + (a['postOpGasReserveCost'] as bigint),
    );
  });

  it('a log encoded with the stale 7-field fragment does NOT match the contract topic0', () => {
    const stale = parseAbiItem(
      'event SpendSettled(bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, uint8 mode, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion)',
    );
    const topics = encodeEventTopics({
      abi: [stale],
      eventName: 'SpendSettled',
      args: {
        policyId: POLICY_ID,
        user: USER,
        userOpHash: USER_OP_HASH,
      },
    });
    // A `getLogs` filter built from the stale fragment would look for
    // this topic0 — which no real settlement log ever carries.
    expect(topics[0]).toBe(STALE_TOPIC0);
    expect(topics[0]).not.toBe(CONTRACT_TOPIC0);
  });
});
