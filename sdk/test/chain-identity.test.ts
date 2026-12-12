/**
 * chain-identity.test.ts — improve2 S1.
 *
 * Standalone reservation/stream writes previously trusted
 * caller-supplied chain identity completely: a wrong-chain RPC or
 * wallet, a codeless/wrong contract address, or a reservation
 * ledger the paymaster is not wired to would all proceed to a
 * transaction (or report quota committed in a ledger validation
 * never reads). These tests pin the fail-closed replacement with
 * fake clients: live `eth_chainId` on BOTH clients must equal the
 * expected chain (Atlantic 688689 by default; any other chain is
 * an explicit `expectedChainId` opt-in), target/binding contracts
 * must hold code, identity getters must form a coherent unit, and
 * wiring must still hold after mining. Lifecycle cleanup after a
 * paymaster unwire must keep working.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Chain, Hash, Hex, PublicClient, WalletClient } from 'viem';
import { GasPassReservationClient, ReservationStatus } from '../src/reservation.js';
import { checkpointLinkedStream } from '../src/stream.js';
import { ConfigurationError } from '../src/errors.js';

const HASH = `0x${'ab'.repeat(32)}` as Hash;
const OP_HASH = `0x${'11'.repeat(32)}` as Hex;
const POLICY_ID = `0x${'44'.repeat(32)}` as Hex;
const STREAM_ID = `0x${'33'.repeat(32)}` as Hex;
const OTHER_STREAM = `0x${'55'.repeat(32)}` as Hex;
const ZERO32 = `0x${'00'.repeat(32)}` as Hex;
const RESERVATION = '0x1111111111111111111111111111111111111111' as Address;
const PAYMASTER = '0x3333333333333333333333333333333333333333' as Address;
const CONTROLLER = '0x4444444444444444444444444444444444444444' as Address;
const ACCOUNT = '0x5555555555555555555555555555555555555555' as Address;
const OTHER = '0x6666666666666666666666666666666666666666' as Address;
const REGISTRY = '0x7777777777777777777777777777777777777777' as Address;
const ZERO_ADDR = '0x0000000000000000000000000000000000000000' as Address;
const NOW = 1_750_000_000n;
const ATLANTIC = 688689;

type Rec = Record<string, unknown>;

function record(overrides: Rec = {}): Rec {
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

function streamRecord(overrides: Rec = {}): Rec {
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

interface State {
  publicChainId: unknown;
  walletChainId: unknown;
  publicHasGetChainId: boolean;
  publicHasGetCode: boolean;
  code: Map<string, unknown>;
  identity: Map<string, unknown>;
  current: Rec | null;
  linkedStreamId: Hex;
  controller: Address;
  receiptTo: Address;
  writes: Array<{ functionName: string; chainId: unknown }>;
  onWrite?: (functionName: string) => void;
}

function makeState(overrides: Partial<State> = {}): State {
  return {
    publicChainId: ATLANTIC,
    walletChainId: ATLANTIC,
    publicHasGetChainId: true,
    publicHasGetCode: true,
    code: new Map(),
    identity: new Map(),
    current: null,
    linkedStreamId: ZERO32,
    controller: CONTROLLER,
    receiptTo: RESERVATION,
    writes: [],
    ...overrides,
  };
}

function clients(st: State) {
  const identityDefault = (functionName: string): unknown => {
    switch (functionName) {
      case 'registry':
        return REGISTRY;
      case 'paymaster':
        return PAYMASTER;
      case 'reservation':
        return RESERVATION;
      case 'streamController':
        return st.controller;
      default:
        return undefined;
    }
  };
  const publicClient = {
    ...(st.publicHasGetChainId ? { getChainId: async () => st.publicChainId } : {}),
    ...(st.publicHasGetCode
      ? {
          getCode: async ({ address }: { address: Address }) =>
            st.code.has(address.toLowerCase()) ? st.code.get(address.toLowerCase()) : '0x6000',
        }
      : {}),
    readContract: async ({ address, functionName }: { address: Address; functionName: string }) => {
      if (functionName === 'getReservation') {
        if (st.current === null) throw new Error('ReservationNotFound');
        return st.current;
      }
      if (functionName === 'hasReservation') return st.current !== null;
      if (functionName === 'streamOf') return st.linkedStreamId;
      if (functionName === 'getStream') return streamRecord();
      const key = `${address.toLowerCase()}:${functionName}`;
      if (st.identity.has(key)) return st.identity.get(key);
      const dflt = identityDefault(functionName);
      if (dflt !== undefined) return dflt;
      throw new Error(`unexpected read ${functionName}`);
    },
    getBlock: async () => ({ timestamp: NOW }),
    waitForTransactionReceipt: async () => ({
      status: 'success',
      transactionHash: HASH,
      to: st.receiptTo,
      gasUsed: 50_000n,
    }),
  } as unknown as PublicClient;
  const walletClient = {
    account: { address: ACCOUNT },
    chain: undefined,
    getChainId: async () => st.walletChainId,
    writeContract: async ({ functionName, chain }: { functionName: string; chain?: Chain | null }) => {
      st.writes.push({ functionName, chainId: chain?.id });
      st.onWrite?.(functionName);
      return HASH;
    },
  } as unknown as WalletClient;
  return { publicClient, walletClient };
}

function reservationClient(st: State, config: Rec = {}) {
  const { publicClient, walletClient } = clients(st);
  return new GasPassReservationClient({
    publicClient,
    walletClient,
    reservationAddress: RESERVATION,
    policyId: POLICY_ID,
    accountAddress: ACCOUNT,
    paymasterAddress: PAYMASTER,
    ...config,
  } as never);
}

function reserving(st: State) {
  st.onWrite = () => {
    st.current = record();
  };
  return st;
}

describe('reservation write chain identity', () => {
  it('reserves on Atlantic by default and binds the tx to the Atlantic chain object', async () => {
    const st = reserving(makeState());
    const created = await reservationClient(st).reserve(OP_HASH, 1_000n);
    expect(created.status).toBe(ReservationStatus.Pending);
    expect(st.writes).toEqual([{ functionName: 'reserve', chainId: ATLANTIC }]);
  });

  it.each([
    ['publicClient on mainnet', { publicChainId: 1 }],
    ['walletClient on mainnet', { walletChainId: 1 }],
    ['publicClient on anvil without opt-in', { publicChainId: 31337, walletChainId: 31337 }],
  ])('refuses to reserve with %s, sending nothing', async (_label, overrides) => {
    const st = reserving(makeState(overrides as Partial<State>));
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      ConfigurationError,
    );
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(/wrong chain/);
    expect(st.writes).toEqual([]);
  });

  it('a declared non-Atlantic chain object alone does not opt in (migration error); reads still work', async () => {
    const st = reserving(makeState({ publicChainId: 31337, walletChainId: 31337 }));
    st.current = record();
    const client = reservationClient(st, { chain: { id: 31337 } as Chain });
    await expect(client.getReservation(OP_HASH)).resolves.toMatchObject({ reservedAmount: 1_000n });
    st.current = null;
    await expect(client.reserve(OP_HASH, 1_000n)).rejects.toThrow(/expectedChainId: 31337/);
    expect(st.writes).toEqual([]);
  });

  it('explicit expectedChainId opts a non-Atlantic deployment in', async () => {
    const st = reserving(makeState({ publicChainId: 31337, walletChainId: 31337 }));
    const client = reservationClient(st, {
      chain: { id: 31337 } as Chain,
      expectedChainId: 31337,
    });
    await expect(client.reserve(OP_HASH, 1_000n)).resolves.toMatchObject({
      status: ReservationStatus.Pending,
    });
    expect(st.writes).toEqual([{ functionName: 'reserve', chainId: 31337 }]);
    expect(client.expectedChainId).toBe(31337);
  });

  it('non-Atlantic expectedChainId without any chain object refuses (nothing truthful to sign with)', async () => {
    const st = reserving(makeState({ publicChainId: 31337, walletChainId: 31337 }));
    const client = reservationClient(st, { expectedChainId: 31337 });
    await expect(client.reserve(OP_HASH, 1_000n)).rejects.toThrow(/no chain object/);
    expect(st.writes).toEqual([]);
  });

  it.each([0, -1, 1.5, '688689', Number.MAX_SAFE_INTEGER + 1])(
    'rejects malformed expectedChainId %s at construction',
    (value) => {
      const st = makeState();
      expect(() => reservationClient(st, { expectedChainId: value })).toThrow(ConfigurationError);
    },
  );

  it('rejects expectedChainId contradicting the declared chain at construction', () => {
    const st = makeState();
    expect(() =>
      reservationClient(st, { chain: { id: 31337 } as Chain, expectedChainId: ATLANTIC }),
    ).toThrow(/inconsistent chain identity/);
  });

  it('refuses when a client cannot report its chain id, or reports a malformed one', async () => {
    const noGetter = reserving(makeState({ publicHasGetChainId: false }));
    await expect(reservationClient(noGetter).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /cannot report its chain ID/,
    );
    expect(noGetter.writes).toEqual([]);
    for (const bad of ['688689', 0, -5, 1.5, null]) {
      const st = reserving(makeState({ walletChainId: bad }));
      await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
        /malformed chain ID/,
      );
      expect(st.writes).toEqual([]);
    }
  });

  it('re-verifies live chain ids on every write (wallet chain switch between reserves)', async () => {
    const st = reserving(makeState());
    const client = reservationClient(st);
    await client.reserve(OP_HASH, 1_000n);
    expect(st.writes).toHaveLength(1);
    st.current = null;
    st.walletChainId = 1;
    await expect(client.reserve(OP_HASH, 1_000n)).rejects.toThrow(/wrong chain/);
    expect(st.writes).toHaveLength(1);
  });
});

describe('reservation write contract identity', () => {
  it.each([
    ['codeless ledger', (st: State) => st.code.set(RESERVATION.toLowerCase(), '0x')],
    ['codeless registry', (st: State) => st.code.set(REGISTRY.toLowerCase(), undefined)],
    ['codeless paymaster', (st: State) => st.code.set(PAYMASTER.toLowerCase(), '0x')],
    [
      'zero registry binding',
      (st: State) => st.identity.set(`${RESERVATION.toLowerCase()}:registry`, ZERO_ADDR),
    ],
    [
      'zero stored paymaster',
      (st: State) => st.identity.set(`${RESERVATION.toLowerCase()}:paymaster`, ZERO_ADDR),
    ],
    [
      'fabricated registry address',
      (st: State) => st.identity.set(`${RESERVATION.toLowerCase()}:registry`, 'not-an-address'),
    ],
    ['malformed bytecode answer', (st: State) => st.code.set(RESERVATION.toLowerCase(), '0xzz')],
    ['non-string bytecode answer', (st: State) => st.code.set(RESERVATION.toLowerCase(), 123)],
  ])('refuses to reserve with %s, sending nothing', async (_label, mutate) => {
    const st = reserving(makeState());
    (mutate as (s: State) => void)(st);
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      ConfigurationError,
    );
    expect(st.writes).toEqual([]);
  });

  it('refuses when the client cannot read contract code', async () => {
    const st = reserving(makeState({ publicHasGetCode: false }));
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /cannot read contract code/,
    );
    expect(st.writes).toEqual([]);
  });

  it('refuses to reserve into a ledger the paymaster is not wired to', async () => {
    const st = reserving(makeState());
    st.identity.set(`${PAYMASTER.toLowerCase()}:reservation`, OTHER);
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /never reads/,
    );
    expect(st.writes).toEqual([]);
  });

  it('refuses a paymaster/ledger registry or stream-controller unit mismatch', async () => {
    const reg = reserving(makeState());
    reg.identity.set(`${PAYMASTER.toLowerCase()}:registry`, OTHER);
    await expect(reservationClient(reg).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /not the same GasPass unit/,
    );
    expect(reg.writes).toEqual([]);

    const ctl = reserving(makeState());
    ctl.identity.set(`${PAYMASTER.toLowerCase()}:streamController`, OTHER);
    await expect(reservationClient(ctl).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /different controller/,
    );
    expect(ctl.writes).toEqual([]);
  });

  it('refuses a stream reservation when the ledger has no stream controller', async () => {
    const st = reserving(makeState({ controller: ZERO_ADDR }));
    await expect(
      reservationClient(st).reserve(OP_HASH, 1_000n, { streamId: STREAM_ID }),
    ).rejects.toThrow(/no stream controller/);
    expect(st.writes).toEqual([]);
  });

  it('refuses to report committed when the paymaster unwires mid-flight', async () => {
    const st = makeState();
    st.onWrite = () => {
      st.current = record();
      st.identity.set(`${PAYMASTER.toLowerCase()}:reservation`, ZERO_ADDR);
    };
    await expect(reservationClient(st).reserve(OP_HASH, 1_000n)).rejects.toThrow(
      /invisible to validation/,
    );
    expect(st.writes).toHaveLength(1);
  });

  it('reserves without a configured paymaster (ledger identity only)', async () => {
    const st = reserving(makeState());
    const client = reservationClient(st, { paymasterAddress: undefined });
    await expect(client.reserve(OP_HASH, 1_000n)).resolves.toMatchObject({
      status: ReservationStatus.Pending,
    });
  });

  it('lifecycle cleanup still works after the paymaster unwires the ledger', async () => {
    const st = makeState({ current: record({ status: ReservationStatus.Reserved }) });
    st.identity.set(`${PAYMASTER.toLowerCase()}:reservation`, ZERO_ADDR);
    st.onWrite = () => {
      st.current = record({ status: ReservationStatus.Released, releasedAmount: 1_000n });
    };
    await expect(reservationClient(st).release(OP_HASH)).resolves.toMatchObject({
      status: ReservationStatus.Released,
    });
    expect(st.writes).toEqual([{ functionName: 'release', chainId: ATLANTIC }]);
  });

  it('lifecycle writes refuse on the wrong chain and against a codeless ledger', async () => {
    const wrongChain = makeState({
      current: record({ status: ReservationStatus.Reserved }),
      walletChainId: 1,
    });
    await expect(reservationClient(wrongChain).release(OP_HASH)).rejects.toThrow(/wrong chain/);
    expect(wrongChain.writes).toEqual([]);

    const codeless = makeState({ current: record({ status: ReservationStatus.Reserved }) });
    codeless.code.set(RESERVATION.toLowerCase(), '0x');
    await expect(reservationClient(codeless).markFailed(OP_HASH, 'dropped')).rejects.toThrow(
      /holds no code/,
    );
    expect(codeless.writes).toEqual([]);
  });

  it('sweepExpired refuses outright on the wrong chain instead of per-hash failures', async () => {
    const st = makeState({ publicChainId: 1, current: record() });
    await expect(reservationClient(st).sweepExpired([OP_HASH])).rejects.toThrow(/wrong chain/);
    expect(st.writes).toEqual([]);
  });
});

describe('checkpointLinkedStream chain/contract identity', () => {
  function streamState(overrides: Partial<State> = {}): State {
    return makeState({ linkedStreamId: STREAM_ID, receiptTo: CONTROLLER, ...overrides });
  }
  function checkpoint(st: State, config: Rec = {}) {
    const { publicClient, walletClient } = clients(st);
    return checkpointLinkedStream({
      publicClient,
      walletClient,
      paymasterAddress: PAYMASTER,
      policyId: POLICY_ID,
      accountAddress: ACCOUNT,
      ...config,
    } as never);
  }

  it('checkpoints on Atlantic by default, tx bound to the Atlantic chain', async () => {
    const st = streamState();
    const out = await checkpoint(st);
    expect(out.checkpointed).toBe(true);
    expect(st.writes).toEqual([{ functionName: 'checkpointStream', chainId: ATLANTIC }]);
  });

  it('refuses on the wrong chain even when no stream is linked (no silent base-only no-op)', async () => {
    const st = streamState({ linkedStreamId: ZERO32, publicChainId: 1, walletChainId: 1 });
    await expect(checkpoint(st)).rejects.toThrow(/wrong chain/);
    expect(st.writes).toEqual([]);
  });

  it('refuses with a wrong-chain wallet', async () => {
    const st = streamState({ walletChainId: 137 });
    await expect(checkpoint(st)).rejects.toThrow(/wrong chain/);
    expect(st.writes).toEqual([]);
  });

  it.each([
    ['codeless paymaster', (st: State) => st.code.set(PAYMASTER.toLowerCase(), '0x')],
    ['codeless controller', (st: State) => st.code.set(CONTROLLER.toLowerCase(), undefined)],
    [
      'zero paymaster registry',
      (st: State) => st.identity.set(`${PAYMASTER.toLowerCase()}:registry`, ZERO_ADDR),
    ],
    [
      'foreign-unit controller registry',
      (st: State) => st.identity.set(`${CONTROLLER.toLowerCase()}:registry`, OTHER),
    ],
  ])('refuses to checkpoint with %s, sending nothing', async (_label, mutate) => {
    const st = streamState();
    (mutate as (s: State) => void)(st);
    await expect(checkpoint(st)).rejects.toThrow(ConfigurationError);
    expect(st.writes).toEqual([]);
  });

  it('declared anvil chain needs explicit expectedChainId; with it, checkpoint proceeds', async () => {
    const st = streamState({ publicChainId: 31337, walletChainId: 31337 });
    await expect(checkpoint(st, { chain: { id: 31337 } as Chain })).rejects.toThrow(
      /expectedChainId: 31337/,
    );
    expect(st.writes).toEqual([]);
    const out = await checkpoint(st, {
      chain: { id: 31337 } as Chain,
      expectedChainId: 31337,
    });
    expect(out.checkpointed).toBe(true);
    expect(st.writes).toEqual([{ functionName: 'checkpointStream', chainId: 31337 }]);
  });

  it('refuses to report checkpointed when the link changes mid-flight', async () => {
    const st = streamState();
    st.onWrite = () => {
      st.linkedStreamId = OTHER_STREAM;
    };
    await expect(checkpoint(st)).rejects.toThrow(/now linked to stream/);
    expect(st.writes).toHaveLength(1);
  });

  it('refuses to report checkpointed when the controller rewires mid-flight', async () => {
    const st = streamState();
    st.onWrite = () => {
      st.controller = OTHER;
    };
    await expect(checkpoint(st)).rejects.toThrow(/now wired to controller/);
    expect(st.writes).toHaveLength(1);
  });
});
