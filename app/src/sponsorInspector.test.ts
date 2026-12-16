/**
 * sponsorInspector.test.ts — Sponsor Inspector verdict + ABI + RPC.
 *   node src/sponsorInspector.test.ts
 *
 * The checkPayment encoding is cross-checked against viem's own ABI
 * decoder (independent implementation), and the fetch layer is
 * exercised with a scripted JSON-RPC stub: RPC failure must produce
 * UNKNOWN, never invented values.
 */
import { decodeFunctionData } from 'viem';
import {
  decisionName,
  encodeCheckPayment,
  evaluateInspector,
  fetchInspectorReads,
  formatGweiExact,
  formatProsExact,
  isInspectorAddress,
  parseGasLimit,
  parseGweiToWei,
  type InspectorFetch,
  type InspectorInput,
  type InspectorReads,
} from './sponsorInspector.ts';
import { parseRouteHash } from './routeHash.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}

const input: InspectorInput = {
  sponsor: '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3',
  sender: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
  target: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
  gasLimit: 150_000n,
  maxFeeWei: 1_000_000_000n,
};
const reserve = 150_000_000_000_000n;

check('address validation accepts checksummed, rejects zero/short',
  isInspectorAddress(input.sponsor) &&
  !isInspectorAddress('0x0000000000000000000000000000000000000000') &&
  !isInspectorAddress('0x1234'));
check('gwei parsing is exact', parseGweiToWei('1.5') === 1_500_000_000n &&
  parseGweiToWei('0.000000001') === 1n && parseGweiToWei('1.0000000001') === null &&
  parseGweiToWei('0') === null && parseGweiToWei('-1') === null);
check('gas limit parsing bounds uint64', parseGasLimit('300000') === 300_000n &&
  parseGasLimit('0') === null && parseGasLimit('1.5') === null);
check('PROS formatting is exact, no rounding',
  formatProsExact(204_998_666_748_000_000_000n) === '204.998666748 PROS' &&
  formatProsExact(0n) === '0 PROS' && formatProsExact(1n) === '0.000000000000000001 PROS');
check('gwei formatting is exact', formatGweiExact(10_000_000_000n) === '10 gwei' &&
  formatGweiExact(1_500_000_000n) === '1.5 gwei');
check('decision names: parity, local, verbatim unknown',
  decisionName(0) === 'Approved' && decisionName(9) === 'InsufficientBudget' &&
  decisionName(8) === 'GasLimitTooHigh' &&
  decisionName(1).includes('GasPass-local') && decisionName(42).includes('UNKNOWN'));

// ABI encoding cross-checked with viem's decoder.
const encoded = encodeCheckPayment(input, 688689, 7n);
const decoded = decodeFunctionData({
  abi: [{
    type: 'function', name: 'checkPayment', stateMutability: 'view',
    inputs: [{
      name: 'ctx', type: 'tuple',
      components: [
        { name: 'chainId', type: 'uint256' },
        { name: 'sender', type: 'address' },
        { name: 'nonce', type: 'uint64' },
        { name: 'gasLimit', type: 'uint64' },
        { name: 'maxFeePerGas', type: 'uint256' },
        { name: 'effectivePriorityFeePerGas', type: 'uint256' },
        {
          name: 'calls', type: 'tuple[]',
          components: [
            { name: 'to', type: 'address' },
            { name: 'value', type: 'uint256' },
            { name: 'data', type: 'bytes' },
          ],
        },
        { name: 'payerData', type: 'bytes' },
      ],
    }],
    outputs: [],
  }] as const,
  data: encoded as `0x${string}`,
});
const ctx = decoded.args[0];
check('checkPayment encoding decodes identically in viem',
  ctx.chainId === 688689n &&
  ctx.sender.toLowerCase() === input.sender.toLowerCase() &&
  ctx.nonce === 7n && ctx.gasLimit === 150_000n &&
  ctx.maxFeePerGas === 1_000_000_000n &&
  ctx.calls.length === 1 &&
  ctx.calls[0].to.toLowerCase() === input.target.toLowerCase() &&
  ctx.calls[0].value === 0n && ctx.calls[0].data === '0x' &&
  ctx.payerData === '0x');

// Verdict matrix.
const readyReads: InspectorReads = {
  chainId: 688689, blockNumber: 100n, hasCode: true,
  lockedWei: 205_000_000_000_000_000_000n, capWei: 10_000_000_000n,
  pendingExitWei: 0n, frozen: false, senderFrozen: false,
  allowlistEnabled: true, targetAllowed: true,
  remainingWei: reserve, nonce: 7n,
  preview: { decision: 0, reserveWei: reserve, remainingWei: 0n },
};
const ready = evaluateInspector(readyReads, input);
check('all-pass verdict is READY with exact reserve',
  ready.overall === 'READY' && ready.reserveWei === reserve && ready.decline === null);
check('water level stays a visible WARN, never a silent pass',
  ready.checks.find((c) => c.id === 'locked')?.status === 'warn');

const drained = evaluateInspector(
  { ...readyReads, remainingWei: 0n, preview: { decision: 9, reserveWei: reserve, remainingWei: 0n } },
  input,
);
check('zero budget is BLOCKED with named InsufficientBudget decline',
  drained.overall === 'BLOCKED' && (drained.decline ?? '').includes('InsufficientBudget'));

const unknown = evaluateInspector({}, input);
check('no reads at all is UNKNOWN, every check unknown',
  unknown.overall === 'UNKNOWN' && unknown.checks.every((c) => c.status === 'unknown'));

const partial = evaluateInspector({ ...readyReads, lockedWei: undefined, capWei: undefined, pendingExitWei: undefined }, input);
check('approved preview but unread vault is UNKNOWN, not READY',
  partial.overall === 'UNKNOWN');

const frozen = evaluateInspector(
  { ...readyReads, senderFrozen: true, preview: { decision: 1, reserveWei: reserve, remainingWei: reserve } },
  input,
);
check('frozen sender is BLOCKED naming Frozen',
  frozen.overall === 'BLOCKED' && (frozen.decline ?? '').includes('Frozen'));

const overCap = evaluateInspector({ ...readyReads, capWei: 500_000_000n }, input);
check('fee above registry cap is BLOCKED',
  overCap.overall === 'BLOCKED' &&
  overCap.checks.find((c) => c.id === 'cap')?.status === 'fail');

const wrongChain = evaluateInspector({ ...readyReads, chainId: 1 }, input);
check('wrong chain is BLOCKED', wrongChain.overall === 'BLOCKED');

const codeless = evaluateInspector({ ...readyReads, hasCode: false }, input);
check('codeless sponsor is BLOCKED', codeless.overall === 'BLOCKED');

// Fetch layer with a scripted JSON-RPC stub.
const word = (v: bigint) => v.toString(16).padStart(64, '0');
function stubFetch(handlers: Record<string, (params: unknown[]) => unknown>): InspectorFetch {
  return async (_url, init) => {
    const body = JSON.parse(init.body) as { method: string; params: unknown[] };
    const handler = handlers[body.method];
    if (!handler) throw new Error(`no stub for ${body.method}`);
    return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: handler(body.params) }) };
  };
}
const callResults: Record<string, string> = {
  '0x24a8166e': `0x${word(204_998_666_748_000_000_000n)}${word(10_000_000_000n)}${word(0n)}${word(0n)}${word(0n)}`,
  '0x54a2b939': `0x${word(0n)}`,
  '0x054f7d9c': `0x${word(0n)}`,
  '0x79c355c7': `0x${word(0n)}`,
  '0xfc433297': `0x${word(0n)}`,
  '0xabe2fde4': `0x${word(0n)}`,
  '0xba6e0dc6': `0x${word(9n)}${word(reserve)}${word(0n)}`,
};
const liveStub = stubFetch({
  eth_chainId: () => '0xa8231',
  eth_blockNumber: () => '0x64',
  eth_getCode: () => '0x6001',
  eth_getTransactionCount: () => '0x7',
  eth_call: (params) => {
    const data = (params[0] as { data: string }).data;
    const result = callResults[data.slice(0, 10)];
    if (!result) throw new Error(`unexpected call ${data.slice(0, 10)}`);
    return result;
  },
});
const fetched = await fetchInspectorReads('https://rpc.example', input, liveStub);
check('live stub reads pin block and decode vault exactly',
  fetched.reads.blockNumber === 100n &&
  fetched.reads.lockedWei === 204_998_666_748_000_000_000n &&
  fetched.reads.capWei === 10_000_000_000n &&
  fetched.reads.preview?.decision === 9 && fetched.failures.length === 0);
check('fetched zero-budget state verdicts BLOCKED InsufficientBudget',
  evaluateInspector(fetched.reads, input).overall === 'BLOCKED');

const deadFetch: InspectorFetch = async () => { throw new Error('network down'); };
const dead = await fetchInspectorReads('https://rpc.example', input, deadFetch);
check('unreachable RPC yields no state reads and UNKNOWN verdict',
  dead.reads.blockNumber === undefined && dead.reads.lockedWei === undefined &&
  evaluateInspector(dead.reads, input).overall === 'UNKNOWN' && dead.failures.length > 0);

const revertingStub = stubFetch({
  eth_chainId: () => '0xa8231',
  eth_blockNumber: () => '0x64',
  eth_getCode: () => '0x6001',
  eth_getTransactionCount: () => '0x7',
  eth_call: () => { throw new Error('execution reverted'); },
});
const reverted = await fetchInspectorReads('https://rpc.example', input, revertingStub);
check('reverting views stay absent/UNKNOWN, code+chain still read',
  reverted.reads.hasCode === true && reverted.reads.lockedWei === undefined &&
  reverted.reads.preview === undefined &&
  evaluateInspector(reverted.reads, input).overall === 'UNKNOWN');

// Bounded body (bug-hunt 2026-12-16): an RPC streaming an endless /
// oversized body must be cut at the cap, not downloaded whole via
// res.json(). The stream below would yield ~5 MB if read to the end.
let streamCancelled = false;
let chunksPulled = 0;
const floodFetch: InspectorFetch = async () => ({
  ok: true,
  status: 200,
  body: new ReadableStream<Uint8Array>({
    pull(controller) {
      chunksPulled += 1;
      controller.enqueue(new TextEncoder().encode('x'.repeat(65_536)));
      if (chunksPulled > 80) controller.close();
    },
    cancel() { streamCancelled = true; },
  }),
});
const flooded = await fetchInspectorReads('https://rpc.example', input, floodFetch);
check('oversized RPC body cut at cap, reads stay UNKNOWN',
  flooded.reads.blockNumber === undefined && flooded.failures.length > 0 &&
  evaluateInspector(flooded.reads, input).overall === 'UNKNOWN');
check('oversized RPC stream cancelled, not drained',
  streamCancelled && chunksPulled < 80);

check('inspector alias hash resolves to the intelligence route',
  parseRouteHash('#/inspector') === 'intelligence' &&
  parseRouteHash('#/intelligence?tab=inspector') === 'intelligence');

console.log(`sponsorInspector: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} sponsorInspector test(s) failed`);
