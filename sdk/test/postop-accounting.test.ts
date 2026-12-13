/**
 * postop-accounting.test.ts — Phase 7.2 postOp accounting regression.
 *
 * Verifies the complete sponsor-cost accounting path at the SDK
 * settlement-lookup layer (`getSpendSettlement`, src/status.ts):
 *   totalSponsorCost = actualGasCost + postOpGasReserveCost
 *   streamPortion + basePortion == totalSponsorCost   (contract invariant,
 *   GasPassPaymaster.sol:384-401, SpendSettled)
 *
 * Two halves:
 * 1. Mocked-RPC tests — `getSpendSettlement` against an in-memory log
 *    store that simulates `eth_getLogs` topic filtering HONESTLY: it
 *    computes topic0 from the `event` fragment the SDK passes in
 *    (via viem's `toEventSelector`) and decodes matching logs with that
 *    same fragment (via `decodeEventLog`), exactly like viem's real
 *    `getLogs`. Logs are built ONLY from the generated paymaster ABI
 *    (Foundry build output) — no hand-written encoding. A stale
 *    fragment therefore matches nothing, a wrong topic matches
 *    nothing, and a tampered reserve is refused (Round 21: the
 *    Finding 1 invariant is enforced in getSpendSettlement itself).
 * 2. Anvil test — one real sponsored op on the local chain pins the
 *    invariant against genuine values (whatever the local gas price
 *    makes the reserve: the invariant holds for reserve == 0 and for
 *    reserve > 0 alike).
 *
 * No test here touches the chain state, a wallet, or a deployment
 * beyond the shared local anvil the suite already starts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  decodeEventLog,
  encodeAbiParameters,
  encodeEventTopics,
  toEventSelector,
  type Hex,
  type Log,
} from 'viem';
import { gasPassPaymasterAbi } from '../src/inspection-abis.generated.js';
import { SPEND_SETTLED_EVENT, getSpendSettlement, type SpendSettlement } from '../src/status.js';
import type { GasPassInspector } from '../src/inspection.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  submitUserOpDirect,
  type LocalDeployment,
} from '../examples/local-deploy.js';
import { GasPass, GasPassInspector as RealInspector, packUserOperation } from '../src/index.js';
import { encodeFunctionData, parseAbi } from 'viem';

const POLICY_ID = `0x${'11'.repeat(32)}` as Hex;
const USER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
const USER_OP_HASH = `0x${'22'.repeat(32)}` as Hex;
const OTHER_OP_HASH = `0x${'33'.repeat(32)}` as Hex;
const PAYMASTER = '0x00000000000000000000000000000000000000aa' as const;

/** The contract's SpendSettled topic0 (GasPassPaymaster.sol:384-401). */
const CONTRACT_TOPIC0 =
  '0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216' as Hex;
/** The stale 7-field fragment's topic0 — the drift this suite guards against. */
const STALE_TOPIC0 =
  '0x2424b29638bfb6e195259b762f1dd718a65472e7c0ebe923125a368cddcf5846' as Hex;

interface SettlementValues {
  mode?: number;
  actualGasCost?: bigint;
  streamPortion?: bigint;
  basePortion?: bigint;
  postOpGasReserveCost?: bigint;
  userOpHash?: Hex;
  topic0?: Hex;
  blockNumber?: bigint;
}

const DEFAULTS: Required<Omit<SettlementValues, 'topic0'>> = {
  mode: 0,
  actualGasCost: 1_000_000n,
  streamPortion: 250_000n,
  basePortion: 800_000n,
  postOpGasReserveCost: 50_000n,
  userOpHash: USER_OP_HASH,
  blockNumber: 1000n,
};

/** Build one SpendSettled log from the GENERATED paymaster ABI only. */
function makeSettlementLog(overrides: SettlementValues = {}): Log {
  const v = { ...DEFAULTS, ...overrides };
  const generated = gasPassPaymasterAbi.find(
    (e) => e.type === 'event' && e.name === 'SpendSettled',
  );
  if (!generated) throw new Error('SpendSettled missing from generated ABI');
  const topics = encodeEventTopics({
    abi: gasPassPaymasterAbi,
    eventName: 'SpendSettled',
    args: { policyId: POLICY_ID, user: USER, userOpHash: v.userOpHash },
  });
  if (overrides.topic0 !== undefined) topics[0] = overrides.topic0;
  const dataParams = (generated.inputs ?? [])
    .filter((i) => !i.indexed)
    .map((i) => ({ type: i.type, name: i.name }));
  const data = encodeAbiParameters(dataParams, [
    v.mode,
    v.actualGasCost,
    v.streamPortion,
    v.basePortion,
    v.postOpGasReserveCost,
  ]);
  return {
    address: PAYMASTER,
    blockHash: `0x${'44'.repeat(32)}` as Hex,
    blockNumber: v.blockNumber,
    data,
    index: 0,
    logIndex: 0,
    removed: false,
    topics: topics as [Hex, ...Hex[]],
    transactionHash: `0x${'55'.repeat(32)}` as Hex,
    transactionIndex: 0,
  } as Log;
}

/**
 * In-memory `eth_getLogs` stand-in. Filters by the topic0 of the event
 * fragment the caller passes in (like a real node filtering on the
 * requested topic), by the indexed `userOpHash` arg (topics[3]), and by
 * block range — then decodes with the caller's fragment (like viem).
 * Returns viem-shaped decoded logs (`args` populated).
 */
function makeMockInspector(stored: Log[]) {
  const getLogs = vi.fn(async (params: {
    address?: unknown;
    event: typeof SPEND_SETTLED_EVENT;
    args?: { userOpHash?: Hex };
    fromBlock?: bigint;
    toBlock?: bigint | 'latest';
  }) => {
    const wantedTopic0 = toEventSelector(params.event);
    return stored
      .filter((l) => l.topics[0] === wantedTopic0)
      .filter((l) =>
        params.args?.userOpHash === undefined
          ? true
          : (l.topics[3] as string).toLowerCase() === params.args.userOpHash.toLowerCase(),
      )
      .filter((l) => (params.fromBlock === undefined ? true : (l.blockNumber ?? 0n) >= params.fromBlock))
      .filter((l) =>
        params.toBlock === undefined || params.toBlock === 'latest'
          ? true
          : (l.blockNumber ?? 0n) <= (params.toBlock as bigint),
      )
      .map((l) => {
        const decoded = decodeEventLog({ abi: [params.event], topics: l.topics, data: l.data });
        return { ...l, args: decoded.args, eventName: 'SpendSettled' };
      });
  });
  const client = {
    getBlockNumber: async () => 1000n,
    getLogs,
  };
  const inspector = {
    config: { paymasterAddress: PAYMASTER },
    client,
  } as unknown as GasPassInspector;
  return { inspector, getLogs };
}

/** The Finding 1 reconciliation a consumer runs on a settlement. */
function reconciles(s: SpendSettlement): boolean {
  return s.streamPortion + s.basePortion === s.actualGasCost + s.postOpGasReserveCost;
}

describe('getSpendSettlement — postOp accounting regression (Phase 7.2)', () => {
  it('SpendSettled topic0 is pinned: generated ABI and SDK fragment both equal the contract topic', () => {
    const generated = gasPassPaymasterAbi.find(
      (e) => e.type === 'event' && e.name === 'SpendSettled',
    );
    expect(generated).toBeDefined();
    // The 8-field event the deployed paymaster emits; a fragment
    // drift (e.g. back to the stale 7-field form) changes topic0 and
    // would make every settlement lookup silently return null.
    expect(toEventSelector(generated!)).toBe(CONTRACT_TOPIC0);
    expect(toEventSelector(SPEND_SETTLED_EVENT)).toBe(CONTRACT_TOPIC0);
    expect(CONTRACT_TOPIC0).not.toBe(STALE_TOPIC0);
  });

  it('missing settlement log → null (not settled yet, never a phantom settlement)', async () => {
    const { inspector } = makeMockInspector([]);
    const found = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(found).toBeNull();
  });

  it('valid settlement log → full settlement incl. postOpGasReserveCost; split sums to the settled cost', async () => {
    const { inspector } = makeMockInspector([makeSettlementLog()]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect(s?.policyId).toBe(POLICY_ID);
    expect(s?.user).toBe(USER);
    expect(s?.userOpHash).toBe(USER_OP_HASH);
    expect(s?.mode).toBe('opSucceeded');
    expect(s?.actualGasCost).toBe(1_000_000n);
    expect(s?.streamPortion).toBe(250_000n);
    expect(s?.basePortion).toBe(800_000n);
    expect(s?.postOpGasReserveCost).toBe(50_000n);
    expect(s?.blockNumber).toBe(1000n);
    // Finding 1 invariant: 250,000 + 800,000 == 1,000,000 + 50,000.
    expect(reconciles(s as SpendSettlement)).toBe(true);
    // Dashboard formula (liveAdapter getTransactionByHash):
    // totalSponsorCost = actualGasCost + postOpGasReserveCost.
    expect((s as SpendSettlement).actualGasCost + (s as SpendSettlement).postOpGasReserveCost).toBe(
      1_050_000n,
    );
  });

  it('incorrect event topic → null, never a mis-decoded settlement (stale-topic log)', async () => {
    // A log carrying the STALE 7-field topic0 (e.g. emitted before the
    // Finding 1 fix, or by a foreign paymaster) must not match the
    // corrected fragment — the lookup returns null, not garbage.
    const { inspector } = makeMockInspector([makeSettlementLog({ topic0: STALE_TOPIC0 })]);
    const found = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(found).toBeNull();
  });

  it('incorrect event topic → null (unrelated topic0)', async () => {
    const { inspector } = makeMockInspector([
      makeSettlementLog({ topic0: `0x${'99'.repeat(32)}` as Hex }),
    ]);
    expect(await getSpendSettlement(inspector, USER_OP_HASH, 900n)).toBeNull();
  });

  it('a log for a DIFFERENT UserOp hash → null (no cross-op leakage)', async () => {
    const { inspector } = makeMockInspector([makeSettlementLog({ userOpHash: OTHER_OP_HASH })]);
    expect(await getSpendSettlement(inspector, USER_OP_HASH, 900n)).toBeNull();
  });

  it('incorrect decoded reserve → refused, never surfaced as a settlement (Round 21)', async () => {
    // Tampered log: the split (250,000 + 800,000 = 1,050,000) does NOT
    // equal actual + reserve (1,000,000 + 999,000 = 1,999,000). Before
    // Round 21 the SDK surfaced it faithfully and relied on every
    // caller reconciling; waitForUserOperation attached such portions
    // with settlementFound=true. A non-reconciling SpendSettled cannot
    // come from the real paymaster, so it is now refused outright.
    const { inspector } = makeMockInspector([
      makeSettlementLog({ postOpGasReserveCost: 999_000n }),
    ]);
    await expect(getSpendSettlement(inspector, USER_OP_HASH, 900n)).rejects.toThrow(
      /not a reconciled GasPass settlement/,
    );
  });

  it('failed postOp → a postOpReverted settlement decodes with mode postOpReverted', async () => {
    // The EntryPoint retries a reverted postOp once with mode
    // postOpReverted; a retry that settles emits SpendSettled with
    // mode 2. The split still reconciles — a failed first attempt
    // never double-counts (the `settled` guard rolls back with it).
    const { inspector } = makeMockInspector([makeSettlementLog({ mode: 2 })]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect(s?.mode).toBe('postOpReverted');
    expect(reconciles(s as SpendSettlement)).toBe(true);
  });

  it('failed postOp that never settles → null on every lookup (no phantom settlement)', async () => {
    // postOp reverted on BOTH attempts (e.g. cancelled stream, R-1):
    // no SpendSettled is ever emitted — the spend stays unrecorded in
    // BOTH ledgers by design (fail-loud). The lookup must stay null.
    const { inspector } = makeMockInspector([]);
    expect(await getSpendSettlement(inspector, USER_OP_HASH, 900n)).toBeNull();
    expect(await getSpendSettlement(inspector, USER_OP_HASH, 900n)).toBeNull();
  });

  it('repeated lookup → identical settlement every time (idempotent, no accumulation)', async () => {
    const { inspector, getLogs } = makeMockInspector([makeSettlementLog()]);
    const first = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    const second = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    const third = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    // No caching: each lookup re-queries the logs.
    expect(getLogs).toHaveBeenCalledTimes(3);
  });

  it('duplicate settlement attempt → exactly ONE settlement, never a sum (no double-counting)', async () => {
    // Two SpendSettled logs for the same UserOp hash (impossible from
    // the real paymaster — the `settled` guard — but reachable via a
    // reorg or a foreign emitter). The lookup returns the first only;
    // a consumer must never see the two portions added together.
    const { inspector } = makeMockInspector([makeSettlementLog(), makeSettlementLog()]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect(s?.streamPortion).toBe(250_000n); // first log's value, NOT 500,000
    expect(s?.basePortion).toBe(800_000n); // NOT 1,600,000
    expect(reconciles(s as SpendSettlement)).toBe(true);
  });

  it('stream and base split reconciliation — stream-linked op', async () => {
    // Stream absorbs 600,000 of the 1,050,000 settled cost; base takes
    // the remaining 450,000. The split sums to the SETTLED cost
    // (actual + reserve), NOT to actualGasCost alone: reporting
    // actualGasCost alone would undercount the sponsor charge by the
    // 50,000 reserve (the pre-Finding-1 bug).
    const { inspector } = makeMockInspector([
      makeSettlementLog({
        actualGasCost: 1_000_000n,
        streamPortion: 600_000n,
        basePortion: 450_000n,
        postOpGasReserveCost: 50_000n,
      }),
    ]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect((s as SpendSettlement).streamPortion + (s as SpendSettlement).basePortion).toBe(1_050_000n);
    expect((s as SpendSettlement).streamPortion + (s as SpendSettlement).basePortion).not.toBe(
      (s as SpendSettlement).actualGasCost,
    );
    expect((s as SpendSettlement).basePortion).toBe(
      (s as SpendSettlement).actualGasCost +
        (s as SpendSettlement).postOpGasReserveCost -
        (s as SpendSettlement).streamPortion,
    );
    expect(reconciles(s as SpendSettlement)).toBe(true);
  });

  it('stream and base split reconciliation — base-only op (no stream)', async () => {
    const { inspector } = makeMockInspector([
      makeSettlementLog({
        streamPortion: 0n,
        basePortion: 1_050_000n,
        postOpGasReserveCost: 50_000n,
      }),
    ]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect(s?.streamPortion).toBe(0n);
    expect(s?.basePortion).toBe(1_050_000n); // the whole settled cost
    expect(reconciles(s as SpendSettlement)).toBe(true);
  });

  it('stream and base split reconciliation — zero reserve edge (reserve == 0)', async () => {
    // Degenerate case (e.g. zero gas price on local anvil): the split
    // then equals actualGasCost exactly. The invariant is the same.
    const { inspector } = makeMockInspector([
      makeSettlementLog({
        streamPortion: 300_000n,
        basePortion: 700_000n,
        postOpGasReserveCost: 0n,
      }),
    ]);
    const s = await getSpendSettlement(inspector, USER_OP_HASH, 900n);
    expect(s).not.toBeNull();
    expect(reconciles(s as SpendSettlement)).toBe(true);
    expect((s as SpendSettlement).streamPortion + (s as SpendSettlement).basePortion).toBe(
      (s as SpendSettlement).actualGasCost,
    );
  });
});

describe('postOp accounting — real settlement on local anvil', () => {
  const targetAbi = parseAbi(['function foo() returns (uint256)']);
  let d: LocalDeployment;
  let user: GasPass;
  let inspector: RealInspector;

  beforeAll(async () => {
    d = await deployLocalSystem(LOCAL_RPC_URL);
    inspector = new RealInspector(
      {
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        streamControllerAddress: d.streamControllerAddress,
        defenderAddress: d.defenderAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      d.publicClient,
    );
    const sponsor = await GasPass.init({
      walletClient: d.deployerClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    await sponsor.activate({ user: d.accountAddress });
    user = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
  }, 180_000);

  it('a real sponsored op settles with the reserve-inclusive invariant (no undercounting)', async () => {
    const fromBlock = await d.publicClient.getBlockNumber();
    const { userOp, userOpHash } = await user.buildUserOp({
      to: d.targetAddress,
      data: encodeFunctionData({ abi: targetAbi, functionName: 'foo' }),
    });
    await submitUserOpDirect(d, packUserOperation(userOp));
    const s = await getSpendSettlement(inspector, userOpHash, fromBlock);
    expect(s).not.toBeNull();
    // Record the real numbers — the reserve on local anvil depends on
    // the chain's gas price (0 on a default anvil → reserve cost 0).
    console.log(
      'anvil settlement:',
      `actual=${String(s?.actualGasCost)} reserve=${String(s?.postOpGasReserveCost)} ` +
        `stream=${String(s?.streamPortion)} base=${String(s?.basePortion)} mode=${s?.mode}`,
    );
    expect(s?.mode).toBe('opSucceeded');
    expect(s?.streamPortion).toBe(0n); // no stream linked: base only
    expect(reconciles(s as SpendSettlement)).toBe(true);
    expect((s as SpendSettlement).basePortion).toBe(
      (s as SpendSettlement).actualGasCost + (s as SpendSettlement).postOpGasReserveCost,
    );
    // The registry ledger records exactly the base portion (the settled
    // cost when no stream is linked) — never actualGasCost alone when
    // a reserve was charged.
    const quota = await inspector.getQuota(d.policyId, d.accountAddress);
    expect(quota.userSpent).toBe(s?.basePortion);
  });
});
