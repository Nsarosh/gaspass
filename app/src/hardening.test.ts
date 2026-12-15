/**
 * hardening.test.ts — Phase 8.5.84 Sergeant 3 regression tests
 * (frontend/data integrity, performance, DevSecOps).
 *
 * Runnable without any test framework:
 *   node src/hardening.test.ts
 * (Node >= 22.18 strips types natively.)
 *
 * Coverage:
 * - formatWei/formatWeiShort: dust never renders as zero, negative
 *   values keep sign and magnitude (I1 residue display).
 * - formatTimestamp/formatCountdown: out-of-range chain values render
 *   as explicit unknowns instead of throwing / Infinity.
 * - config env parsers: malformed/zero addresses, non-numeric chain
 *   id, non-http(s) RPC all fail closed; missingLiveAddresses treats
 *   zero/malformed as missing.
 * - derivePosture: known-absent defender is DEGRADED (not forever
 *   UNKNOWN/pending); HEALTHY still requires every input known-good.
 * - parseSavedDraft: malformed localStorage drafts are discarded,
 *   legacy drafts parse with source 'unknown'.
 * - InflightDeduper: concurrent identical reads share one loader
 *   invocation; entries evict on settle (resolve AND reject) so a
 *   later refresh always re-reads — no stale cache.
 */
import { readFileSync } from 'node:fs';
import {
  exactValueTitle,
  formatCount,
  formatCountdown,
  formatGas,
  formatRemaining,
  formatTimestamp,
  formatWei,
  formatWeiShort,
  rawValueDetail,
} from './format.ts';
import {
  missingLiveAddresses,
  unconfiguredOptionalLiveAddresses,
  parseEnvAddress,
  parseEnvBytes32,
  parseEnvChainId,
  isPersistableRpcUrl,
  parseEnvRpcUrl,
  redactRpcUrl,
  rpcOriginAllowedByCsp,
  type DashboardConfig,
} from './config.ts';
import { derivePosture } from './trust.ts';
import { parseSavedDraft } from './policyOptimizer/draft.ts';
import { InflightDeduper, LiveAdapter, resolveStreamQuota, sanitizeAdapterErrorText } from './adapters/liveAdapter.ts';
import { depsKey } from './hooks.ts';
import {
  EMPTY_QUERY,
  LIVE_DEFAULT_QUERY,
  hasLiveDefaultQuery,
  isLiveDefaultQuery,
  parseQuery,
} from './query.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed += 1;
    console.log(`  ok - ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL - ${name}${detail ? ` (${detail})` : ''}`);
  }
}
function eq(name: string, actual: unknown, expected: unknown): void {
  check(name, actual === expected, `got ${String(actual)}, want ${String(expected)}`);
}

const PHRS = 10n ** 18n;

// --- formatWei / formatWeiShort ---
eq('formatWei zero', formatWei(0n), '0 PHRS');
eq('formatWei dust is not zero', formatWei(1n), '<0.0001 PHRS');
eq('formatWei negative residue keeps sign', formatWei(-807_000_000_000n), '>-0.0001 PHRS');
eq('formatWei -1.5 PHRS exact', formatWei(-3n * PHRS / 2n), '-1.5 PHRS');
eq('formatWei 1.23456 rounds half-up', formatWei(1234560000000000000n), '1.2346 PHRS');
eq('formatWei -1.23456 rounds on magnitude', formatWei(-1234560000000000000n), '-1.2346 PHRS');
eq('formatWeiShort -5 PHRS', formatWeiShort(-5n * PHRS), '-5.0000 PHRS');
eq('formatWeiShort negative dust', formatWeiShort(-1n), '>-0.0001 PHRS');
eq('formatWeiShort zero', formatWeiShort(0n), '0 PHRS');
// A-Z S2: exact BigInt, never float — huge values must not render in
// exponential notation and 4-decimal rounding is half-up on magnitude.
eq('formatWeiShort huge exact (no 1e+22)', formatWeiShort(10n ** 40n), '10000000000000000000000.0000 PHRS');
eq('formatWeiShort 1.23456 rounds half-up', formatWeiShort(1234560000000000000n), '1.2346 PHRS');
eq('formatWeiShort -1.23456 rounds on magnitude', formatWeiShort(-1234560000000000000n), '-1.2346 PHRS');
eq('formatWeiShort dust rounds to bound, not 0.0000', formatWeiShort(49999999999999n), '<0.0001 PHRS');

// --- formatTimestamp / formatCountdown ---
eq('formatTimestamp 0 = No expiry', formatTimestamp(0n), 'No expiry');
check(
  'formatTimestamp huge does not throw',
  formatTimestamp(999999999999999n).startsWith('Unknown date'),
);
check(
  'formatTimestamp negative is unknown',
  formatTimestamp(-5n).startsWith('Unknown date'),
);
eq('formatCountdown expired', formatCountdown(100n, 200n), 'expired');
eq('formatCountdown under a minute is <1m, not 0m (A-Z S2)', formatCountdown(159n, 100n), '<1m');
eq('formatRemaining duration carries suffix (A-Z S2)', formatRemaining(3700n, 100n), '1h 0m remaining');
eq('formatRemaining expired has no suffix (A-Z S2)', formatRemaining(100n, 200n), 'expired');
eq('formatRemaining no-expiry has no suffix (A-Z S2)', formatRemaining(0n, 200n), 'No expiry');
eq('formatCountdown 1d2h3m', formatCountdown(86400n + 7200n + 180n, 0n), '1d 2h 3m');
check(
  'formatCountdown far-future stays exact (no Infinity)',
  !formatCountdown(2n ** 200n, 0n).includes('Infinity'),
);

// --- type(uint256).max sentinel: ∞/Unlimited, never 78 raw digits ---
const UINT256_MAX = 2n ** 256n - 1n;
eq('formatWei max = Unlimited', formatWei(UINT256_MAX), 'Unlimited');
eq('formatWeiShort max = ∞', formatWeiShort(UINT256_MAX), '∞');
eq('formatCount max = Unlimited', formatCount(UINT256_MAX), 'Unlimited');
eq('formatGas max = ∞ gas', formatGas(UINT256_MAX), '∞ gas (Unlimited)');
eq(
  'formatTimestamp max is symbolic, not raw digits',
  formatTimestamp(UINT256_MAX),
  'Unknown date (raw type(uint256).max)',
);
eq('formatCountdown max = ∞', formatCountdown(UINT256_MAX, 0n), '∞ (type(uint256).max)');
eq('rawValueDetail max is symbolic', rawValueDetail(UINT256_MAX), 'type(uint256).max');
eq('rawValueDetail ordinary stays exact', rawValueDetail(42n), '42');
check(
  'exactValueTitle carries the exact max for the tooltip',
  (exactValueTitle(UINT256_MAX) ?? '').includes(UINT256_MAX.toString()),
);
eq('exactValueTitle ordinary = no tooltip', exactValueTitle(42n), undefined);

// --- config parsers ---
eq('parseEnvAddress unset', parseEnvAddress(undefined), null);
eq('parseEnvAddress empty', parseEnvAddress('  '), null);
eq('parseEnvAddress malformed', parseEnvAddress('0x1234'), null);
eq('parseEnvAddress non-hex', parseEnvAddress('not-an-address'), null);
eq(
  'parseEnvAddress zero = not deployed',
  parseEnvAddress('0x0000000000000000000000000000000000000000'),
  null,
);
eq(
  'parseEnvAddress valid',
  parseEnvAddress('0x0000000071727De22E5E9d8BAf0edAc6f37da032'),
  '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
);
eq('parseEnvBytes32 unset', parseEnvBytes32(undefined), null);
eq('parseEnvBytes32 empty', parseEnvBytes32('  '), null);
eq('parseEnvBytes32 short rejected', parseEnvBytes32('0x1234'), null);
eq('parseEnvBytes32 non-hex rejected', parseEnvBytes32('0x' + 'g'.repeat(64)), null);
eq('parseEnvBytes32 zero rejected', parseEnvBytes32('0x' + '0'.repeat(64)), null);
eq(
  'parseEnvBytes32 valid policy id',
  parseEnvBytes32('0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3'),
  '0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3',
);
eq('parseEnvChainId valid', parseEnvChainId('688689'), 688689);
eq('parseEnvChainId NaN rejected', parseEnvChainId('abc'), null);
eq('parseEnvChainId float rejected', parseEnvChainId('688689.5'), null);
eq('parseEnvChainId zero rejected', parseEnvChainId('0'), null);
eq('parseEnvChainId negative rejected', parseEnvChainId('-1'), null);
eq('parseEnvRpcUrl https', parseEnvRpcUrl('https://example.com'), 'https://example.com');
eq('parseEnvRpcUrl ws rejected', parseEnvRpcUrl('ws://example.com'), null);
eq('parseEnvRpcUrl garbage rejected', parseEnvRpcUrl(':::'), null);
eq('parseEnvRpcUrl remote http rejected (MITM live data)', parseEnvRpcUrl('http://rpc.example.com'), null);
eq('parseEnvRpcUrl localhost http ok', parseEnvRpcUrl('http://127.0.0.1:8545'), 'http://127.0.0.1:8545');
eq('parseEnvRpcUrl embedded credentials rejected', parseEnvRpcUrl('https://user:pass@rpc.example.com'), null);
eq('redactRpcUrl strips key-bearing path/query', redactRpcUrl('https://rpc.example.com/v2/SECRET?k=1'), 'https://rpc.example.com');
// Audit-fix S3: only a bare origin may persist in localStorage; a
// path/query/fragment can carry a provider API key (session-only).
eq('isPersistableRpcUrl bare origin', isPersistableRpcUrl('https://atlantic.dplabs-internal.com'), true);
eq('isPersistableRpcUrl bare origin slash', isPersistableRpcUrl('https://rpc.example.com/'), true);
eq('isPersistableRpcUrl localhost port', isPersistableRpcUrl('http://127.0.0.1:8545'), true);
eq('isPersistableRpcUrl key path refused', isPersistableRpcUrl('https://rpc.example.com/v2/SECRET'), false);
eq('isPersistableRpcUrl query key refused', isPersistableRpcUrl('https://rpc.example.com/?apiKey=SECRET'), false);
eq('isPersistableRpcUrl fragment refused', isPersistableRpcUrl('https://rpc.example.com/#SECRET'), false);
eq('isPersistableRpcUrl garbage refused', isPersistableRpcUrl(':::'), false);

// --- live default inspection query ---
// Under plain Node no VITE_DEFAULT_* env is injected, so the live
// default must fail closed to the empty query (previous behaviour);
// the hosted production build sets both values in .env.production.
eq('live default query unset env = empty query', LIVE_DEFAULT_QUERY, EMPTY_QUERY);
eq('hasLiveDefaultQuery unset env', hasLiveDefaultQuery, false);
eq('isLiveDefaultQuery empty query', isLiveDefaultQuery(EMPTY_QUERY), false);
const parsedDefaults = parseQuery({
  policyId: '0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3',
  user: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
  streamId: '',
});
check(
  'hosted default identifiers parse clean (no gating errors)',
  parsedDefaults.policyId !== null &&
    parsedDefaults.user !== null &&
    parsedDefaults.policyIdError === null &&
    parsedDefaults.userError === null,
);

const baseCfg: DashboardConfig = {
  dataSource: 'live',
  rpcUrl: 'https://example.com',
  chainId: 688689,
  entryPointAddress: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  registryAddress: '0x1111111111111111111111111111111111111111',
  paymasterAddress: '0x2222222222222222222222222222222222222222',
  streamControllerAddress: '0x3333333333333333333333333333333333333333',
  nftAddress: '0x4444444444444444444444444444444444444444',
  trustRegistryAddress: null,
  defaultPolicyId: null,
  defaultUserAddress: null,
};
eq('missingLiveAddresses complete config', missingLiveAddresses(baseCfg).length, 0);
// Streams OFF / no TrustRegistry: optional-unconfigured, never core-missing,
// so core live reads are not blocked (LIVE-default hosted build).
const noStreamCfg = {
  ...baseCfg,
  streamControllerAddress:
    '0x0000000000000000000000000000000000000000' as DashboardConfig['streamControllerAddress'],
};
eq('missingLiveAddresses zero stream is NOT core-missing', missingLiveAddresses(noStreamCfg).length, 0);
eq(
  'unconfiguredOptional zero stream + no trust registry',
  unconfiguredOptionalLiveAddresses(noStreamCfg).join(','),
  'VITE_STREAM_CONTROLLER_ADDRESS,VITE_TRUST_REGISTRY_ADDRESS',
);
eq(
  'unconfiguredOptional complete stream, trust still optional',
  unconfiguredOptionalLiveAddresses(baseCfg).join(','),
  'VITE_TRUST_REGISTRY_ADDRESS',
);
eq(
  'missingLiveAddresses missing paymaster = core-missing',
  missingLiveAddresses({ ...baseCfg, paymasterAddress: null }).join(','),
  'VITE_PAYMASTER_ADDRESS',
);
eq(
  'missingLiveAddresses malformed = missing',
  missingLiveAddresses({
    ...baseCfg,
    registryAddress: 'bogus' as DashboardConfig['registryAddress'],
  }).join(','),
  'VITE_REGISTRY_ADDRESS',
);

// --- derivePosture defender-absent ---
const connected = {
  status: 'connected' as const,
  chainId: 688689,
  blockNumber: 1n,
  rpcUrl: 'https://example.com',
  checkedAt: new Date(),
};
const verified = { verified: true, checks: [] };
eq(
  'posture healthy when all known-good',
  derivePosture({
    source: 'live',
    connection: connected,
    verification: verified,
    paymasterLive: true,
    defenderTripped: false,
  }).state,
  'HEALTHY',
);
eq(
  'posture known-absent defender is DEGRADED, not pending',
  derivePosture({
    source: 'live',
    connection: connected,
    verification: verified,
    paymasterLive: true,
    defenderTripped: null,
    defenderAbsent: true,
  }).state,
  'DEGRADED',
);
eq(
  'posture unread defender stays UNKNOWN',
  derivePosture({
    source: 'live',
    connection: connected,
    verification: verified,
    paymasterLive: true,
    defenderTripped: null,
  }).state,
  'UNKNOWN',
);
eq(
  'posture absent defender + unread paymaster stays UNKNOWN',
  derivePosture({
    source: 'live',
    connection: connected,
    verification: verified,
    paymasterLive: null,
    defenderTripped: null,
    defenderAbsent: true,
  }).state,
  'UNKNOWN',
);
eq(
  'posture demo never HEALTHY',
  derivePosture({
    source: 'demo',
    connection: null,
    verification: null,
    paymasterLive: true,
    defenderTripped: false,
  }).state,
  'NOT CONNECTED',
);

// --- parseSavedDraft ---
eq('draft null', parseSavedDraft(null), null);
eq('draft garbage JSON', parseSavedDraft('{nope'), null);
eq('draft missing fields discarded', parseSavedDraft('{"savedAt":"x"}'), null);
eq(
  'draft bad policy id discarded',
  parseSavedDraft(
    JSON.stringify({ savedAt: new Date().toISOString(), policyId: '0x12', recommendations: [] }),
  ),
  null,
);
eq(
  'draft bad recommendation discarded',
  parseSavedDraft(
    JSON.stringify({
      savedAt: new Date().toISOString(),
      policyId: `0x${'1'.repeat(64)}`,
      recommendations: [{ field: 'x' }],
    }),
  ),
  null,
);
const legacy = parseSavedDraft(
  JSON.stringify({
    savedAt: new Date().toISOString(),
    policyId: `0x${'1'.repeat(64)}`,
    recommendations: [{ field: 'perUserCap', from: '1', to: '2' }],
  }),
);
eq('legacy draft source unknown', legacy?.source, 'unknown');
const demoDraft = parseSavedDraft(
  JSON.stringify({
    savedAt: new Date().toISOString(),
    policyId: `0x${'1'.repeat(64)}`,
    source: 'demo',
    recommendations: [],
  }),
);
eq('demo draft source preserved', demoDraft?.source, 'demo');

// --- InflightDeduper ---
async function deduperTests(): Promise<void> {
  const d = new InflightDeduper();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return calls;
  };
  const [a, b, c] = await Promise.all([
    d.run('k', loader),
    d.run('k', loader),
    d.run('k', loader),
  ]);
  eq('dedupe: 3 concurrent same-key reads = 1 loader call', calls, 1);
  check('dedupe: all awaiters share the result', a === 1 && b === 1 && c === 1);
  eq('dedupe: entry evicted after settle', d.size, 0);
  const again = await d.run('k', loader);
  eq('dedupe: post-settle call re-reads (no stale cache)', again, 2);

  let failCalls = 0;
  const failing = async () => {
    failCalls += 1;
    throw new Error('boom');
  };
  const results = await Promise.allSettled([d.run('f', failing), d.run('f', failing)]);
  eq('dedupe: concurrent failures share 1 call', failCalls, 1);
  check(
    'dedupe: both awaiters see the rejection',
    results.every((r) => r.status === 'rejected'),
  );
  eq('dedupe: failed entry evicted', d.size, 0);
  await d.run('f', failing).catch(() => undefined);
  eq('dedupe: retry after failure re-invokes loader', failCalls, 2);

  const [x, y] = await Promise.all([
    d.run('a', async () => 'a'),
    d.run('b', async () => 'b'),
  ]);
  check('dedupe: distinct keys do not collide', x === 'a' && y === 'b');
}

await deduperTests();

// --- LiveAdapter per-read configuration (no network touched) ---
async function liveAdapterConfigTests(): Promise<void> {
  const hostedCfg: DashboardConfig = {
    ...baseCfg,
    streamControllerAddress: null,
    trustRegistryAddress: null,
  };
  const adapter = new LiveAdapter(hostedCfg);
  // Stream read stays UNCONFIGURED (streams OFF) without any RPC call.
  const streamErr = await adapter
    .getStream(('0x' + '2'.repeat(64)) as never)
    .then(() => null, (e: unknown) => e as { code?: string; message?: string });
  eq('live getStream without controller = UNCONFIGURED', streamErr?.code, 'UNCONFIGURED');
  check(
    'live getStream error names the stream controller var',
    (streamErr?.message ?? '').includes('VITE_STREAM_CONTROLLER_ADDRESS'),
  );
  // History lists are unavailable (no indexer), not blocked by stream absence.
  const history = await adapter.listTransactions(('0x' + '1'.repeat(64)) as never);
  check(
    'live history unavailableReason is no-indexer, not stream UNCONFIGURED',
    history.items.length === 0 &&
      (history.unavailableReason ?? '').includes('indexer'),
  );
  // Trust reads stay UNCONFIGURED (no TrustRegistry deployed).
  const trustErr = await adapter
    .getTrustOverview(('0x' + '1'.repeat(64)) as never)
    .then(() => null, (e: unknown) => e as { code?: string });
  eq('live trust overview = UNCONFIGURED', trustErr?.code, 'UNCONFIGURED');
  // A core-missing config still fails closed on core reads, pre-network.
  const bare = new LiveAdapter({ ...hostedCfg, paymasterAddress: null });
  const pmErr = await bare
    .getPaymasterInfo()
    .then(() => null, (e: unknown) => e as { code?: string; message?: string });
  eq('live paymaster read without address = UNCONFIGURED', pmErr?.code, 'UNCONFIGURED');
  check(
    'live paymaster error names only the needed var',
    (pmErr?.message ?? '').includes('VITE_PAYMASTER_ADDRESS') &&
      !(pmErr?.message ?? '').includes('VITE_STREAM_CONTROLLER_ADDRESS is'),
  );
}
await liveAdapterConfigTests();

// --- Round 24: paused-stream quota (R-23 D1 mirror) ---
{
  const policyId = ('0x' + 'ab'.repeat(32)) as never;
  const user = '0x7777777777777777777777777777777777777777' as never;
  const stream = (o: Record<string, unknown> = {}) => ({
    policyId, user, paused: false, cancelled: false, ...o,
  });
  const paused = resolveStreamQuota({
    accrued: 300n, cancelled: false, streamRaw: stream({ paused: true }), policyId, user,
  });
  eq('paused stream contributes 0 spendable quota', paused.streamAccrued, 0n);
  eq('paused flag preserved', paused.streamPaused, true);
  const live = resolveStreamQuota({
    accrued: 300n, cancelled: false, streamRaw: stream(), policyId, user,
  });
  eq('live stream accrued counts', live.streamAccrued, 300n);
  const throws = (fn: () => unknown) => { try { fn(); return false; } catch { return true; } };
  check('foreign linked stream refused', throws(() => resolveStreamQuota({
    accrued: 300n, cancelled: false,
    streamRaw: stream({ policyId: '0x' + 'cd'.repeat(32) }), policyId, user,
  })));
  check('cancelled with accrued refused', throws(() => resolveStreamQuota({
    accrued: 300n, cancelled: true, streamRaw: stream({ cancelled: true }), policyId, user,
  })));
  check('negative accrued refused', throws(() => resolveStreamQuota({
    accrued: -1n, cancelled: false, streamRaw: stream(), policyId, user,
  })));
  check('cancelled flag contradiction refused', throws(() => resolveStreamQuota({
    accrued: 0n, cancelled: true, streamRaw: stream(), policyId, user,
  })));
}

// --- CSP RPC-override honesty (Settings warning gate) ---
eq('csp allows Atlantic origin', rpcOriginAllowedByCsp('https://atlantic.dplabs-internal.com'), true);
eq('csp allows Atlantic with path', rpcOriginAllowedByCsp('https://atlantic.dplabs-internal.com/rpc'), true);
eq('csp blocks other https origin', rpcOriginAllowedByCsp('https://rpc.example.com'), false);
eq('csp allows localhost http', rpcOriginAllowedByCsp('http://localhost:8545'), true);
eq('csp allows 127.0.0.1 http', rpcOriginAllowedByCsp('http://127.0.0.1:8545'), true);
eq('csp blocks lookalike subdomain', rpcOriginAllowedByCsp('https://atlantic.dplabs-internal.com.evil.example'), false);
eq('csp blocks garbage', rpcOriginAllowedByCsp('not a url'), false);



// --- S2b integrity: Settings never renders the raw configured RPC URL
// (a path/query API key in VITE_RPC_URL must not reach screen/screenshot) ---
{
  const settings = readFileSync(new URL('./screens/Settings.tsx', import.meta.url), 'utf8');
  check('Settings placeholder redacts rpc url', !settings.includes('placeholder={config.rpcUrl}'));
  check('Settings default line redacts rpc url', !settings.includes('Default: {config.rpcUrl}'));
  check('Settings uses redactRpcUrl', settings.includes('redactRpcUrl(config.rpcUrl)'));
}

// --- bughunt 2026-12-12: live reads verify chain, errors redact,
// tx lookup refuses contradictions, useLoad deps cannot collide ---
{
  const s = sanitizeAdapterErrorText(
    'fetch https://user:pass@rpc.example/v2/KEY123?apiKey=ABC failed {"token":"tok-9"}',
  );
  check('adapter error text redacts credentials', !s.includes('pass@') && !s.includes('KEY123') && !s.includes('ABC') && !s.includes('tok-9'), s);
  // top1-s3 QA: live UNKNOWN banner dumped raw viem boilerplate
  // (URL/Request body/Details/Version) twice on the first screen.
  const v = sanitizeAdapterErrorText(
    'HTTP request failed. URL: https://rpc.example Request body: {"method":"eth_chainId"} Details: Failed to fetch Version: viem@2.58.10',
  );
  check('adapter error text strips viem boilerplate', v === 'HTTP request failed.', v);

  const a1 = { source: 'live' };
  const a2 = { source: 'live' };
  check('depsKey distinguishes adapter instances (RPC switch reloads)', depsKey([a1, 1]) !== depsKey([a2, 1]));
  check('depsKey distinguishes typed primitives', depsKey([1, '23']) !== depsKey(['1', 23]));
  check('depsKey separator cannot collide', depsKey(['a|b', 'c']) !== depsKey(['a', 'b|c']));

  const fakeClient = (chainId: number, logs: unknown[] = []) => ({
    getChainId: async () => chainId,
    getBlockNumber: async () => 100n,
    getBlock: async () => ({ timestamp: 1_700_000_000n }),
    getCode: async () => '0x6000',
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === 'mechanismId' ? 'gaspass' : functionName === 'getDeposit' ? 5n : true,
    getLogs: async () => logs,
  }) as never;

  // Wrong-chain RPC: paymaster read must refuse, not label foreign
  // chain data LIVE (previously only getConnection checked).
  const wrongChain = new LiveAdapter(baseCfg, fakeClient(1));
  const wcErr = await wrongChain.getPaymasterInfo().then(() => null, (e: unknown) => e as { code?: string; message?: string });
  eq('live read on wrong chain refused', wcErr?.code, 'CHAIN_MISMATCH');

  // Tx lookup: removed/foreign/contradictory logs are not inclusion.
  const HASH = ('0x' + 'cd'.repeat(32)) as never;
  const uoe = (over: Record<string, unknown> = {}) => ({
    address: baseCfg.entryPointAddress,
    blockNumber: 90n,
    transactionHash: '0x' + 'ef'.repeat(32),
    removed: false,
    args: {
      userOpHash: HASH, sender: '0x7777777777777777777777777777777777777777',
      paymaster: baseCfg.paymasterAddress, nonce: 0n, success: true,
      actualGasCost: 100n, actualGasUsed: 50n,
    },
    ...over,
  });
  const removed = new LiveAdapter(baseCfg, fakeClient(688689, [uoe({ removed: true })]));
  const remErr = await removed.getTransactionByHash(HASH).then(() => null, (e: unknown) => e as { code?: string });
  eq('removed UserOperationEvent refused', remErr?.code, 'READ_FAILED');
  const foreign = new LiveAdapter(baseCfg, fakeClient(688689, [
    uoe({ args: { userOpHash: HASH, sender: '0x7777777777777777777777777777777777777777', paymaster: '0x9999999999999999999999999999999999999999', nonce: 0n, success: true, actualGasCost: 100n, actualGasUsed: 50n } }),
  ]));
  const forErr = await foreign.getTransactionByHash(HASH).then(() => null, (e: unknown) => e as { code?: string });
  eq('foreign-paymaster UserOperationEvent refused for GasPass lookup', forErr?.code, 'READ_FAILED');
  const dup = new LiveAdapter(baseCfg, fakeClient(688689, [
    uoe(),
    uoe({ args: { userOpHash: HASH, sender: '0x7777777777777777777777777777777777777777', paymaster: baseCfg.paymasterAddress, nonce: 1n, success: false, actualGasCost: 200n, actualGasUsed: 60n } }),
  ]));
  const dupErr = await dup.getTransactionByHash(HASH).then(() => null, (e: unknown) => e as { code?: string });
  eq('two distinct inclusions for one hash refused', dupErr?.code, 'READ_FAILED');
}

console.log(`\nhardening.test.ts: ${passed} passed, ${failed} failed`);
// Throw (not process.exit): the app has no @types/node (see
// rejections.test.ts); an uncaught throw exits Node non-zero.
if (failed > 0) throw new Error(`${failed} hardening check(s) failed`);
