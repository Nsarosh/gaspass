/**
 * reservation-read-integrity.test.ts — aro-improve S1.
 *
 * Reservation + stream-checkpoint read/write integrity with fake
 * clients (no anvil): cast-trusted boolean/bigint reads, fabricated
 * reservation records, and post-write read-backs that do not show
 * the requested commitment/transition must all fail closed. Before
 * this change, hasReservation/isActive/reservedFor were raw casts
 * (a truthy "false" read as active; a string/negative reservedFor
 * understated committed quota), parseReservation accepted status
 * None / zero user / zero amount / >1h expiry / non-reconciling
 * settled accounting, reserve() returned whatever record read back
 * after mining, lifecycle calls returned records that never
 * transitioned, and checkpointLinkedStream reported checkpointed
 * without verifying the materialised stream was this policy/user's.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem';
import { GasPassReservationClient, ReservationStatus } from '../src/reservation.js';
import { checkpointLinkedStream } from '../src/stream.js';
import { ReservationError, StreamError, ValidationError } from '../src/errors.js';

const HASH = `0x${'ab'.repeat(32)}` as Hash;
const OP_HASH = `0x${'11'.repeat(32)}` as Hex;
const POLICY_ID = `0x${'44'.repeat(32)}` as Hex;
const STREAM_ID = `0x${'33'.repeat(32)}` as Hex;
const ZERO32 = `0x${'00'.repeat(32)}` as Hex;
const RESERVATION = '0x1111111111111111111111111111111111111111' as Address;
const PAYMASTER = '0x3333333333333333333333333333333333333333' as Address;
const CONTROLLER = '0x4444444444444444444444444444444444444444' as Address;
const ACCOUNT = '0x5555555555555555555555555555555555555555' as Address;
const OTHER = '0x6666666666666666666666666666666666666666' as Address;
const REGISTRY = '0x7777777777777777777777777777777777777777' as Address;
const NOW = 1_750_000_000n;

type Record_ = Record<string, unknown>;

function record(overrides: Record_ = {}): Record_ {
  const expiresAt = NOW + 900n;
  return {
    policyId: POLICY_ID,
    user: ACCOUNT,
    reservedAmount: 1_000n,
    settledAmount: 0n,
    releasedAmount: 0n,
    shortfall: 0n,
    createdAt: NOW,
    expiresAt,
    expiresEpoch: expiresAt / 3600n,
    streamId: ZERO32,
    status: ReservationStatus.Pending,
    ...overrides,
  };
}

interface FakeState {
  reads: Record<string, unknown>;
  current: Record_ | null;
  timestamp: unknown;
  writes: string[];
  onWrite?: (functionName: string) => void;
}

function makeClient(state: Partial<FakeState> = {}) {
  const st: FakeState = {
    reads: {},
    current: record(),
    timestamp: NOW,
    writes: [],
    ...state,
  };
  const publicClient = {
    // Chain/contract identity surface (improve2 S1): live Atlantic
    // chain id, code everywhere, coherent unit bindings.
    getChainId: async () => 688689,
    getCode: async () => '0x6000',
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === 'registry') return REGISTRY;
      if (functionName === 'paymaster') return PAYMASTER;
      if (functionName === 'reservation') return RESERVATION;
      if (functionName === 'streamController') return CONTROLLER;
      if (functionName === 'getReservation') {
        if (st.current === null) throw new Error('ReservationNotFound');
        return st.current;
      }
      if (functionName in st.reads) return st.reads[functionName];
      if (functionName === 'hasReservation') return st.current !== null;
      if (functionName === 'streamOf') return ZERO32;
      throw new Error(`unexpected read ${functionName}`);
    },
    getBlock: async () => ({ timestamp: st.timestamp }),
    waitForTransactionReceipt: async () => ({
      status: 'success',
      transactionHash: HASH,
      to: RESERVATION,
      gasUsed: 50_000n,
    }),
  } as unknown as PublicClient;
  const walletClient = {
    account: { address: ACCOUNT },
    chain: undefined,
    getChainId: async () => 688689,
    writeContract: async ({ functionName }: { functionName: string }) => {
      st.writes.push(functionName);
      st.onWrite?.(functionName);
      return HASH;
    },
  } as unknown as WalletClient;
  const client = new GasPassReservationClient({
    publicClient,
    walletClient,
    reservationAddress: RESERVATION,
    policyId: POLICY_ID,
    accountAddress: ACCOUNT,
    paymasterAddress: PAYMASTER,
  });
  return { client, st, publicClient, walletClient };
}

describe('reservation boolean/bigint reads are strict (no cast-trust)', () => {
  it.each([
    ['truthy string "false"', 'false'],
    ['falsy zero', 0],
    ['truthy one', 1],
    ['null', null],
    ['object', {}],
  ])('hasReservation rejects %s', async (_label, value) => {
    const { client } = makeClient({ reads: { hasReservation: value } });
    await expect(client.hasReservation(OP_HASH)).rejects.toThrow(ReservationError);
  });

  it.each([
    ['truthy string', 'true'],
    ['falsy empty string', ''],
  ])('isActive rejects %s', async (_label, value) => {
    const { client } = makeClient({ reads: { isActive: value } });
    await expect(client.isActive(OP_HASH)).rejects.toThrow(/non-boolean/);
  });

  it('accepts genuine booleans', async () => {
    const { client } = makeClient({ reads: { hasReservation: true, isActive: false } });
    await expect(client.hasReservation(OP_HASH)).resolves.toBe(true);
    await expect(client.isActive(OP_HASH)).resolves.toBe(false);
  });

  it.each([
    ['string amount', '0'],
    ['negative bigint (understates committed quota)', -5n],
    ['float number', 1.5],
    ['above uint256', 2n ** 256n],
    ['null', null],
  ])('reservedFor rejects %s', async (_label, value) => {
    const { client } = makeClient({ reads: { reservedFor: value } });
    await expect(client.reservedFor()).rejects.toThrow(ReservationError);
  });

  it('reservedForExcluding rejects a string and accepts a uint256', async () => {
    const bad = makeClient({ reads: { reservedForExcluding: '1000' } });
    await expect(bad.client.reservedForExcluding(OP_HASH)).rejects.toThrow(/not a uint256/);
    const good = makeClient({ reads: { reservedForExcluding: 1_000n } });
    await expect(good.client.reservedForExcluding(OP_HASH)).resolves.toBe(1_000n);
  });
});

describe('reservation record invariants (contract-derived)', () => {
  it.each([
    ['status None (getReservation reverts for it on-chain)', { status: 0 }],
    ['zero user', { user: '0x0000000000000000000000000000000000000000' }],
    ['zero policyId', { policyId: ZERO32 }],
    ['zero reservedAmount', { reservedAmount: 0n }],
    ['zero createdAt', { createdAt: 0n }],
    ['expiry at/before creation', { expiresAt: NOW, expiresEpoch: NOW / 3600n }],
    [
      'expiry window beyond MAX_RESERVATION_TTL',
      { expiresAt: NOW + 3601n, expiresEpoch: (NOW + 3601n) / 3600n },
    ],
    ['expiresEpoch mismatch', { expiresEpoch: (NOW + 900n) / 3600n + 1n }],
    ['Pending with settled amount', { settledAmount: 1n }],
    ['Reserved with released amount', { status: 2, releasedAmount: 1n }],
    ['Failed with shortfall', { status: 5, shortfall: 1n }],
    ['Released freeing less than reserved', { status: 4, releasedAmount: 999n }],
    ['Released with settled amount', { status: 4, releasedAmount: 1_000n, settledAmount: 1n }],
    [
      'Settled fabricating freed quota (released too large)',
      { status: 3, settledAmount: 400n, releasedAmount: 900n },
    ],
    [
      'Settled hiding a shortfall',
      { status: 3, settledAmount: 1_400n, releasedAmount: 0n, shortfall: 0n },
    ],
    ['amount above uint256', { reservedAmount: 2n ** 256n }],
  ])('getReservation rejects %s', async (_label, overrides) => {
    const { client } = makeClient({ current: record(overrides) });
    await expect(client.getReservation(OP_HASH)).rejects.toThrow(/malformed/);
  });

  it('accepts reconciling Settled records (under- and over-spend)', async () => {
    const under = makeClient({
      current: record({ status: 3, settledAmount: 400n, releasedAmount: 600n }),
    });
    await expect(under.client.getReservation(OP_HASH)).resolves.toMatchObject({
      status: ReservationStatus.Settled,
      releasedAmount: 600n,
    });
    const over = makeClient({
      current: record({ status: 3, settledAmount: 1_400n, shortfall: 400n }),
    });
    await expect(over.client.getReservation(OP_HASH)).resolves.toMatchObject({
      shortfall: 400n,
    });
  });
});

describe('reserve() post-write read-back identity', () => {
  function reserving() {
    return makeClient({
      current: null,
      onWrite: () => undefined,
      reads: { hasReservation: false },
    });
  }

  it('accepts a read-back matching the requested commitment', async () => {
    const { client, st } = reserving();
    st.onWrite = () => {
      st.current = record();
    };
    const created = await client.reserve(OP_HASH, 1_000n);
    expect(created.status).toBe(ReservationStatus.Pending);
    expect(st.writes).toEqual(['reserve']);
  });

  it.each([
    ['different amount', { reservedAmount: 1n }],
    ['different user', { user: OTHER }],
    ['different policy', { policyId: `0x${'99'.repeat(32)}` }],
    ['different stream', { streamId: STREAM_ID }],
    [
      'different expiry',
      { expiresAt: NOW + 600n, expiresEpoch: (NOW + 600n) / 3600n },
    ],
    ['already Released (quota not committed)', { status: 4, releasedAmount: 1_000n }],
    ['already Failed (quota not committed)', { status: 5 }],
  ])('refuses a read-back with %s', async (_label, overrides) => {
    const { client, st } = reserving();
    st.onWrite = () => {
      st.current = record(overrides);
    };
    await expect(client.reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /does not match the requested commitment/,
    );
  });

  it('refuses a malformed chain timestamp before sending any transaction', async () => {
    const { client, st } = makeClient({
      current: null,
      reads: { hasReservation: false },
      timestamp: '1750000000',
    });
    await expect(client.reserve(OP_HASH, 1_000n)).rejects.toThrow(/timestamp is malformed/);
    expect(st.writes).toEqual([]);
  });
});

describe('lifecycle post-write read-back must show the transition', () => {
  it('release refuses a record still Reserved after mining', async () => {
    const { client } = makeClient({ current: record({ status: 2 }) });
    await expect(client.release(OP_HASH)).rejects.toThrow(/expected transition/);
  });

  it('release accepts a Released read-back with immutable fields intact', async () => {
    const { client, st } = makeClient({ current: record({ status: 2 }) });
    st.onWrite = () => {
      st.current = record({ status: 4, releasedAmount: 1_000n });
    };
    await expect(client.release(OP_HASH)).resolves.toMatchObject({
      status: ReservationStatus.Released,
    });
  });

  it('markValidated refuses a record still Pending after mining', async () => {
    const { client } = makeClient({ current: record() });
    await expect(client.markValidated(OP_HASH)).rejects.toThrow(/expected transition/);
  });

  it('markFailed refuses a read-back whose amount changed', async () => {
    const { client, st } = makeClient({ current: record() });
    st.onWrite = () => {
      st.current = record({ status: 5, reservedAmount: 2_000n });
    };
    await expect(client.markFailed(OP_HASH, 'dropped')).rejects.toThrow(/immutable fields/);
  });
});

describe('reservation config/options typo guards', () => {
  it('rejects an unknown config key and a zero policyId', () => {
    const { publicClient, walletClient } = makeClient();
    expect(
      () =>
        new GasPassReservationClient({
          publicClient,
          walletClient,
          reservationAddress: RESERVATION,
          policyId: POLICY_ID,
          accountAddress: ACCOUNT,
          // @ts-expect-error deliberate typo
          paymasterAdress: PAYMASTER,
        }),
    ).toThrow(ValidationError);
    expect(
      () =>
        new GasPassReservationClient({
          publicClient,
          walletClient,
          reservationAddress: RESERVATION,
          policyId: ZERO32,
          accountAddress: ACCOUNT,
        }),
    ).toThrow(/must not be zero/);
  });

  it('rejects a typo’d reserve option instead of using defaults', async () => {
    const { client, st } = makeClient({ current: null, reads: { hasReservation: false } });
    await expect(
      // @ts-expect-error deliberate typo
      client.reserve(OP_HASH, 1_000n, { ttlSecond: 60 }),
    ).rejects.toThrow(/unknown option/);
    expect(st.writes).toEqual([]);
  });
});

describe('checkpointLinkedStream identity read-back', () => {
  function streamRecord(overrides: Record_ = {}): Record_ {
    return {
      policyId: POLICY_ID,
      user: ACCOUNT,
      accrualRatePerSecond: 10n,
      cap: 1_000n,
      startTime: NOW - 10_000n,
      endTime: NOW + 10_000n,
      spent: 0n,
      paused: false,
      cancelled: false,
      pausedAt: 0n,
      totalPaused: 0n,
      accruedCheckpoint: 500n,
      checkpointAt: NOW,
      ...overrides,
    };
  }

  function clients(stream: unknown) {
    const publicClient = {
      getChainId: async () => 688689,
      getCode: async () => '0x6000',
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === 'streamOf'
          ? STREAM_ID
          : functionName === 'getStream'
            ? stream
            : functionName === 'registry'
              ? REGISTRY
              : CONTROLLER,
      waitForTransactionReceipt: async () => ({
        status: 'success',
        transactionHash: HASH,
        to: CONTROLLER,
        gasUsed: 50_000n,
      }),
    } as unknown as PublicClient;
    const walletClient = {
      account: { address: ACCOUNT },
      chain: undefined,
      getChainId: async () => 688689,
      writeContract: async () => HASH,
    } as unknown as WalletClient;
    return {
      publicClient,
      walletClient,
      paymasterAddress: PAYMASTER,
      policyId: POLICY_ID,
      accountAddress: ACCOUNT,
    };
  }

  it('accepts a checkpoint reading back as this policy/user’s stream', async () => {
    const out = await checkpointLinkedStream(clients(streamRecord()));
    expect(out.checkpointed).toBe(true);
  });

  it.each([
    ['another user’s stream (wrong-controller wiring)', { user: OTHER }],
    ['another policy’s stream', { policyId: `0x${'99'.repeat(32)}` }],
  ])('refuses %s', async (_label, overrides) => {
    await expect(checkpointLinkedStream(clients(streamRecord(overrides)))).rejects.toThrow(
      /wrong stream controller/,
    );
  });

  it.each([
    ['cancelled after checkpoint', { cancelled: true }],
    ['checkpoint never materialised (checkpointAt 0)', { checkpointAt: 0n }],
    ['accrued checkpoint above cap', { accruedCheckpoint: 1_001n }],
    ['spent above checkpoint', { spent: 501n }],
    ['zero cap', { cap: 0n, accruedCheckpoint: 0n }],
    ['non-boolean cancelled flag', { cancelled: 'false' }],
    ['string checkpoint amount', { accruedCheckpoint: '500' }],
  ])('refuses a read-back with %s', async (_label, overrides) => {
    await expect(checkpointLinkedStream(clients(streamRecord(overrides)))).rejects.toThrow(
      StreamError,
    );
  });

  it('rejects a zero policyId and unknown config keys before any read', async () => {
    await expect(
      checkpointLinkedStream({ ...clients(streamRecord()), policyId: ZERO32 }),
    ).rejects.toThrow(/must not be zero/);
    await expect(
      // @ts-expect-error deliberate typo
      checkpointLinkedStream({ ...clients(streamRecord()), accountAdress: ACCOUNT }),
    ).rejects.toThrow(/unknown option/);
  });
});
