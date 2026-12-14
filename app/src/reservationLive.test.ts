/**
 * reservationLive.test.ts — live Reservation Monitor read.
 *
 * Regression: listReservations used to return unavailable in live
 * mode claiming "no SponsorshipReservation contract is deployed",
 * while the singleton deployment record (deployments/
 * atlantic-testnet.json) has one wired to the configured paymaster.
 * The live adapter now discovers it via paymaster.reservation(),
 * scans a bounded ReservationCreated window, and reads each record
 * back — coverage labelled, never full history.
 *   node src/reservationLive.test.ts
 */
import { readFileSync } from 'node:fs';
import type { Address, Hex, PublicClient } from 'viem';
import {
  LiveAdapter,
  mapReservationRecord,
  reservationScanWindow,
  RESERVATION_MAX_BLOCKS_PER_QUERY,
  RESERVATION_WINDOW_BLOCKS,
} from './adapters/liveAdapter.ts';
import { config, type DashboardConfig } from './config.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}
function throws(name: string, fn: () => unknown): void {
  try {
    fn();
    check(name, false);
  } catch {
    check(name, true);
  }
}

const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const HASH_A = `0x${'11'.repeat(32)}` as Hex;
const HASH_B = `0x${'22'.repeat(32)}` as Hex;
const USER = '0x1111111111111111111111111111111111111111' as Address;
const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const RESERVATION = '0x3333333333333333333333333333333333333333' as Address;
const STREAM_CTRL = '0x4444444444444444444444444444444444444444' as Address;
const ZERO32 = `0x${'00'.repeat(32)}` as Hex;

function rawRecord(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    policyId: POLICY,
    user: USER,
    reservedAmount: 1000n,
    settledAmount: 900n,
    releasedAmount: 100n,
    shortfall: 0n,
    createdAt: 1_700_000_000n,
    expiresAt: 1_700_003_600n,
    expiresEpoch: 472_223n,
    streamId: ZERO32,
    status: 3, // Settled
    ...over,
  };
}

/* Window math: inclusive, bounded, genesis-clamped. */
{
  const w = reservationScanWindow(25_000n);
  check('window ends at head', w.toBlock === 25_000n);
  check('window is exactly the bounded size', w.toBlock - w.fromBlock + 1n === RESERVATION_WINDOW_BLOCKS);
  const early = reservationScanWindow(5n);
  check('window clamps at genesis', early.fromBlock === 0n && early.toBlock === 5n);
  throws('negative head refused', () => reservationScanWindow(-1n));
}

/* Record mapping: exact fields, derived flags, refusals. */
{
  const settled = mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord(),
    nowSeconds: 1_700_010_000n, streamCancelled: false,
  });
  check('settled status mapped', settled.status === 'Settled');
  check('amounts exact', settled.reservedAmount === 1000n && settled.settledAmount === 900n && settled.releasedAmount === 100n);
  check('zero streamId is null, not cancelled', settled.streamId === null && !settled.streamCancelled);
  check('settled past expiry is not expired-unswept', !settled.expiredUnswept);
  check('no shortfall, no race flag', !settled.raceDetected);

  const under = mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY,
    raw: rawRecord({ settledAmount: 1200n, releasedAmount: 0n, shortfall: 200n }),
    nowSeconds: 1_700_010_000n, streamCancelled: false,
  });
  check('shortfall is the race signal', under.raceDetected && under.shortfall === 200n);

  const pending = mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord({ status: 1 }),
    nowSeconds: 1_700_003_601n, streamCancelled: false,
  });
  check('pending past expiry is expired-unswept', pending.status === 'Pending' && pending.expiredUnswept);
  const pendingLive = mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord({ status: 2 }),
    nowSeconds: 1_700_003_600n, streamCancelled: false,
  });
  check('reserved at expiry second still valid', pendingLive.status === 'Reserved' && !pendingLive.expiredUnswept);

  throws('foreign policy refused', () => mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY,
    raw: rawRecord({ policyId: `0x${'cd'.repeat(32)}` }),
    nowSeconds: 0n, streamCancelled: false,
  }));
  throws('status None refused', () => mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord({ status: 0 }),
    nowSeconds: 0n, streamCancelled: false,
  }));
  throws('unknown status refused', () => mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord({ status: 9 }),
    nowSeconds: 0n, streamCancelled: false,
  }));
  throws('negative amount refused', () => mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord({ reservedAmount: -1n }),
    nowSeconds: 0n, streamCancelled: false,
  }));
  throws('cancelled-without-stream contradiction refused', () => mapReservationRecord({
    userOpHash: HASH_A, policyId: POLICY, raw: rawRecord(),
    nowSeconds: 0n, streamCancelled: true,
  }));
}

/* Live adapter against a mock RPC client (no network). */
function mockAdapter(opts: {
  reservation: Address;
  logsByTile?: (from: bigint, to: bigint) => unknown[];
  records?: Record<string, Record<string, unknown>>;
  streamController?: Address;
  streamCancelled?: boolean;
}): { adapter: LiveAdapter; logCalls: { from: bigint; to: bigint }[] } {
  const logCalls: { from: bigint; to: bigint }[] = [];
  const cfg: DashboardConfig = {
    ...config,
    dataSource: 'live',
    paymasterAddress: PAYMASTER,
    registryAddress: '0x5555555555555555555555555555555555555555' as Address,
    nftAddress: '0x6666666666666666666666666666666666666666' as Address,
  };
  const client = {
    getChainId: async () => cfg.chainId,
    getBlock: async () => ({ number: 25_000n, timestamp: 1_700_010_000n }),
    getLogs: async (q: { fromBlock: bigint; toBlock: bigint }) => {
      logCalls.push({ from: q.fromBlock, to: q.toBlock });
      return opts.logsByTile ? opts.logsByTile(q.fromBlock, q.toBlock) : [];
    },
    readContract: async (q: { functionName: string; args?: unknown[] }) => {
      if (q.functionName === 'reservation') return opts.reservation;
      if (q.functionName === 'getReservation') {
        const hash = String(q.args?.[0]).toLowerCase();
        const rec = opts.records?.[hash];
        if (!rec) throw new Error('ReservationNotFound');
        return rec;
      }
      if (q.functionName === 'streamController') {
        return opts.streamController ?? '0x0000000000000000000000000000000000000000';
      }
      if (q.functionName === 'isStreamCancelled') return opts.streamCancelled ?? false;
      throw new Error(`unexpected read ${q.functionName}`);
    },
  };
  return {
    adapter: new LiveAdapter(cfg, client as unknown as PublicClient),
    logCalls,
  };
}

function createdLog(hash: Hex, block: bigint, over: Record<string, unknown> = {}): unknown {
  return {
    address: RESERVATION,
    removed: false,
    blockNumber: block,
    args: { userOpHash: hash, policyId: POLICY, user: USER },
    ...over,
  };
}

{
  // Two reservations, one duplicated log line, out of order tiles.
  const { adapter, logCalls } = mockAdapter({
    reservation: RESERVATION,
    logsByTile: (from) => {
      if (from === 15_001n) return [createdLog(HASH_B, 15_100n)];
      if (from === 24_001n) return [createdLog(HASH_A, 24_500n), createdLog(HASH_A, 24_500n)];
      return [];
    },
    records: {
      [HASH_A.toLowerCase()]: rawRecord(),
      [HASH_B.toLowerCase()]: rawRecord({ status: 4, settledAmount: 0n, releasedAmount: 1000n }),
    },
  });
  const list = await adapter.listReservations(POLICY);
  check('live list returns both records', list.items.length === 2);
  check('records sorted by creation block', list.items[0]?.userOpHash === HASH_B && list.items[1]?.userOpHash === HASH_A);
  check('duplicate log deduped', list.items.filter((r) => r.userOpHash === HASH_A).length === 1);
  check('no unavailableReason when wired', list.unavailableReason === undefined);
  check('coverage note labels the window', (list.coverageNote ?? '').includes('15001') && (list.coverageNote ?? '').includes('25000'));
  check('coverage note admits indexer gap', (list.coverageNote ?? '').includes('indexer'));
  check('log queries chunked', logCalls.length > 1 && logCalls.every((c) => c.to - c.from <= RESERVATION_MAX_BLOCKS_PER_QUERY));
  check('scan stays inside the window', logCalls.every((c) => c.from >= 15_001n && c.to <= 25_000n));
}

{
  // Paymaster with no reservation wired: honest unavailable, no scan.
  const { adapter, logCalls } = mockAdapter({
    reservation: '0x0000000000000000000000000000000000000000' as Address,
  });
  const list = await adapter.listReservations(POLICY);
  check('zero reservation pointer is unavailable', list.items.length === 0 && (list.unavailableReason ?? '').includes('zero address'));
  check('zero reservation pointer does not scan', logCalls.length === 0);
}

{
  // Foreign emitter log: fail closed, never a partial list.
  const { adapter } = mockAdapter({
    reservation: RESERVATION,
    logsByTile: (from) => (from === 15_001n
      ? [createdLog(HASH_A, 15_100n, { address: '0x7777777777777777777777777777777777777777' })]
      : []),
    records: { [HASH_A.toLowerCase()]: rawRecord() },
  });
  let code = '';
  try {
    await adapter.listReservations(POLICY);
  } catch (err) {
    code = (err as { code?: string }).code ?? '';
  }
  check('foreign log fails closed READ_FAILED', code === 'READ_FAILED');
}

{
  // Stream-backed record: cancelled flag comes from the controller.
  const streamId = `0x${'99'.repeat(32)}` as Hex;
  const { adapter } = mockAdapter({
    reservation: RESERVATION,
    logsByTile: (from) => (from === 15_001n ? [createdLog(HASH_A, 15_100n)] : []),
    records: { [HASH_A.toLowerCase()]: rawRecord({ status: 2, streamId }) },
    streamController: STREAM_CTRL,
    streamCancelled: true,
  });
  const list = await adapter.listReservations(POLICY);
  check('stream cancelled read from controller', list.items[0]?.streamId === streamId && list.items[0]?.streamCancelled === true);
}

{
  // Stream-backed record but no controller wired: UNKNOWN, not false.
  const streamId = `0x${'99'.repeat(32)}` as Hex;
  const { adapter } = mockAdapter({
    reservation: RESERVATION,
    logsByTile: (from) => (from === 15_001n ? [createdLog(HASH_A, 15_100n)] : []),
    records: { [HASH_A.toLowerCase()]: rawRecord({ status: 2, streamId }) },
  });
  let code = '';
  try {
    await adapter.listReservations(POLICY);
  } catch (err) {
    code = (err as { code?: string }).code ?? '';
  }
  check('unreadable stream-cancelled fails closed', code === 'READ_FAILED');
}

/* The stale false claim must not come back. */
{
  const live = readFileSync(new URL('./adapters/liveAdapter.ts', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('./screens/Reservations.tsx', import.meta.url), 'utf8');
  check('stale no-contract claim gone from adapter', !live.includes('no SponsorshipReservation contract is deployed'));
  check('stale no-contract claim gone from screen', !screen.includes('no\n * reservation contract deployed'));
  check('screen renders coverage note', screen.includes('coverageNote'));
}

console.log(`reservationLive: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} reservationLive test(s) failed`);
