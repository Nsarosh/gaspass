/**
 * activation-read-integrity.test.ts — Round 23.
 *
 * Every read that drives an activation decision was cast-trusted:
 * a truthy non-boolean isAuthorized/allowedPolicies/isPolicyActive
 * skipped authorization/allowlisting and still reported complete,
 * a garbage defender() address became the target of defender
 * configuration transactions, string/negative fee-ceiling/deposit
 * reads fed funding arithmetic, a PAUSED/REVOKED policy was only
 * refused at the final step (after writes + gated funding), and a
 * foreign-emitter PolicyCreated log could bind activation to
 * another policy. These tests pin the fail-closed replacement
 * with fake clients (no writes may be sent on a malformed read).
 */
import { describe, expect, it } from 'vitest';
import {
  encodeAbiParameters,
  keccak256,
  toHex,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { activateSponsorshipOnce } from '../src/activation.js';
import { ActivationError, ValidationError } from '../src/errors.js';

const REGISTRY = '0x1111111111111111111111111111111111111111' as Address;
const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const DEFENDER = '0x3333333333333333333333333333333333333333' as Address;
const SPONSOR = '0x4444444444444444444444444444444444444444' as Address;
const USER = '0x5555555555555555555555555555555555555555' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const HASH = `0x${'cd'.repeat(32)}` as Hash;
const chain = { id: 688689 } as Chain;

type Reads = Record<string, unknown>;

function harness(overrides: Reads = {}, receiptLogs: unknown[] = []) {
  const reads: Reads = {
    policyExists: true,
    getPolicy: { status: 1, sponsor: SPONSOR, paymaster: PAYMASTER, requiresReservation: true },
    defender: DEFENDER,
    feeCeiling: 5_000_000_000n,
    getDeposit: 2_000_000_000_000_000_000n,
    allowedPolicies: true,
    boundPolicyId: POLICY_ID,
    isAuthorized: true,
    isPolicyActive: true,
    ...overrides,
  };
  const writes: string[] = [];
  const publicClient = {
    readContract: async ({ functionName }: { functionName: string }) => reads[functionName],
    getBalance: async () => 0n,
    waitForTransactionReceipt: async () => ({
      status: 'success',
      transactionHash: HASH,
      gasUsed: 50_000n,
      effectiveGasPrice: 1n,
      logs: receiptLogs,
    }),
  } as unknown as PublicClient;
  const walletClient = {
    account: { address: SPONSOR },
    writeContract: async ({ functionName }: { functionName: string }) => {
      writes.push(functionName);
      return HASH;
    },
    sendTransaction: async () => HASH,
  } as unknown as WalletClient;
  return { publicClient, walletClient, writes };
}

function activate(h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}) {
  return activateSponsorshipOnce({
    publicClient: h.publicClient,
    walletClient: h.walletClient,
    chain,
    registryAddress: REGISTRY,
    paymasterAddress: PAYMASTER,
    policyId: POLICY_ID,
    ...extra,
  } as never);
}

describe('activateSponsorshipOnce read integrity (Round 23)', () => {
  it('completes with no writes on well-formed already-active reads', async () => {
    const h = harness();
    const report = await activate(h, { users: [USER] });
    expect(report.complete).toBe(true);
    expect(report.defenderAddress).toBe(DEFENDER);
    expect(h.writes).toEqual([]);
  });

  it.each([
    ['policyExists', 'yes'],
    ['allowedPolicies', 1],
    ['isPolicyActive', 'true'],
  ])('refuses truthy non-boolean %s instead of skipping/reporting complete', async (fn, bad) => {
    const h = harness({ [fn]: bad });
    await expect(activate(h)).rejects.toThrow(ActivationError);
    expect(h.writes).toEqual([]);
  });

  it('refuses truthy non-boolean isAuthorized instead of skipping authorization', async () => {
    const h = harness({ isAuthorized: 'yes' });
    await expect(activate(h, { users: [USER] })).rejects.toThrow(/isAuthorized/);
    expect(h.writes).toEqual([]);
  });

  it.each([
    ['defender', 'not-an-address'],
    ['feeCeiling', '5000000000'],
    ['feeCeiling', -1n],
    ['getDeposit', -5n],
    ['getDeposit', '2000000000000000000'],
    ['boundPolicyId', '0x1234'],
    ['boundPolicyId', 42],
  ])('refuses malformed %s read (%s) before any write', async (fn, bad) => {
    const h = harness({ [fn]: bad });
    await expect(activate(h)).rejects.toThrow(/malformed|must be|not a uint256|32-byte/);
    expect(h.writes).toEqual([]);
  });

  it.each([2, 3])(
    'refuses status %i (PAUSED/REVOKED) before any write or funding',
    async (status) => {
      const h = harness({
        getPolicy: { status, sponsor: SPONSOR, paymaster: PAYMASTER, requiresReservation: true },
        getDeposit: 0n,
      });
      await expect(
        activate(h, { fundingAmount: 1_000_000_000_000_000_000n, feeCeiling: 5_000_000_000n }),
      ).rejects.toThrow(/before any activation write or funding/);
      expect(h.writes).toEqual([]);
    },
  );

  it('refuses an out-of-range policy status as a malformed record', async () => {
    const h = harness({
      getPolicy: { status: 9, sponsor: SPONSOR, paymaster: PAYMASTER, requiresReservation: true },
    });
    await expect(activate(h)).rejects.toThrow(/malformed policy record/);
    expect(h.writes).toEqual([]);
  });

  it('refuses above-uint256 feeCeiling / fundingAmount config', async () => {
    const h = harness();
    await expect(activate(h, { feeCeiling: 1n << 256n })).rejects.toThrow(/exceeds uint256/);
    await expect(activate(h, { fundingAmount: 1n << 256n })).rejects.toThrow(/exceeds uint256/);
    expect(h.writes).toEqual([]);
  });
});

describe('created-policy event integrity (Round 23)', () => {
  const topic0 = keccak256(toHex('PolicyCreated(bytes32,address,address)'));
  const log = (emitter: Address, policyId: Hex, paymaster: Address = PAYMASTER) => ({
    address: emitter,
    topics: [
      topic0,
      policyId,
      encodeAbiParameters([{ type: 'address' }], [SPONSOR]),
      encodeAbiParameters([{ type: 'address' }], [paymaster]),
    ],
    data: '0x',
  });
  const create = (h: ReturnType<typeof harness>) =>
    activateSponsorshipOnce({
      publicClient: h.publicClient,
      walletClient: h.walletClient,
      chain,
      registryAddress: REGISTRY,
      paymasterAddress: PAYMASTER,
      template: 'conservative',
      policyBindings: {
        sponsor: SPONSOR,
        paymaster: PAYMASTER,
        allowedTargets: [USER],
        allowedSelectors: ['0x12345678' as Hex],
      },
    });

  it('binds to the PolicyCreated ID from this registry for this paymaster', async () => {
    const h = harness({}, [log(REGISTRY, POLICY_ID)]);
    const report = await create(h);
    expect(report.policyId).toBe(POLICY_ID);
    expect(report.complete).toBe(true);
  });

  it('refuses a foreign-emitter PolicyCreated log', async () => {
    const h = harness({}, [log(USER, POLICY_ID)]);
    await expect(create(h)).rejects.toThrow(/no PolicyCreated event from this registry/);
  });

  it('refuses PolicyCreated naming a different paymaster', async () => {
    const h = harness({}, [log(REGISTRY, POLICY_ID, USER)]);
    await expect(create(h)).rejects.toThrow(/not the configured paymaster/);
  });

  it('refuses conflicting PolicyCreated IDs and a zero ID', async () => {
    const other = `0x${'ef'.repeat(32)}` as Hex;
    await expect(
      create(harness({}, [log(REGISTRY, POLICY_ID), log(REGISTRY, other)])),
    ).rejects.toThrow(/conflicting PolicyCreated/);
    await expect(
      create(harness({}, [log(REGISTRY, `0x${'00'.repeat(32)}` as Hex)])),
    ).rejects.toThrow(ValidationError);
  });
});
