/**
 * detectorFeed.test.ts — live detector feed ingestion (Limitation 1).
 * Runnable: node src/detectorFeed.test.ts
 *
 * Deterministic fixtures only (injected fake source, no network):
 * tile planning, log normalization/dedupe, cursor advance + cache
 * reuse, reorg/corrupt-cache discard, range-error tile halving,
 * RPC failure → UNKNOWN, empty window → UNKNOWN/no-events, and
 * trend/forecast/findings computed only from observed events.
 */
import {
  createHttpFeedIndexer,
  dedupeFeedEvents,
  FEED_INDEXER_SCHEMA,
  FEED_MAX_STORED_EVENTS,
  dedupeInFlight,
  deriveFeedAlerts,
  feedContractsFingerprint,
  planFeedContracts,
  deriveFeedFindings,
  deriveFeedForecast,
  deriveFeedTrend,
  isRangeError,
  loadDetectorFeed,
  normalizeFeedLog,
  planTiles,
  type DetectorFeedSource,
  type FeedLogQuery,
  type FeedStore,
  type RawFeedLog,
} from './detectorFeed.ts';
import type { DashboardConfig } from './config.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
function eq(name: string, actual: unknown, expected: unknown): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const PAYMASTER = '0x1CD0503bacfa3De01239C38987308c718A67e50E';
const REGISTRY = '0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e';
const DEFENDER = '0x11B6d8C46F3EA863Bd29415F96F19D58D59fC68b';
const POLICY = '0x' + 'ab'.repeat(32);
const USER = '0x1111111111111111111111111111111111111111';

const cfg: DashboardConfig = {
  dataSource: 'live',
  rpcUrl: 'https://atlantic.dplabs-internal.com',
  chainId: 688689,
  entryPointAddress: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  registryAddress: REGISTRY as DashboardConfig['registryAddress'],
  paymasterAddress: PAYMASTER as DashboardConfig['paymasterAddress'],
  streamControllerAddress: null,
  nftAddress: null,
  trustRegistryAddress: null,
  defaultPolicyId: null,
  defaultUserAddress: null,
};

function hash(n: number): string {
  return '0x' + n.toString(16).padStart(64, '0');
}

function settledLog(block: bigint, logIndex: number, cost: bigint): RawFeedLog {
  return {
    eventName: 'SpendSettled',
    address: PAYMASTER,
    blockNumber: block,
    blockHash: hash(Number(block)),
    transactionHash: hash(1000 + Number(block) * 10 + logIndex),
    logIndex,
    args: { policyId: POLICY, user: USER, userOpHash: hash(7), mode: 0, actualGasCost: cost },
  };
}

interface FakeOpts {
  head?: bigint;
  logs?: (q: FeedLogQuery) => RawFeedLog[];
  defender?: string | null;
  failHead?: boolean;
  failLogs?: boolean;
  rangeCap?: bigint; // throw range error above this many blocks/query
  blockHashOverride?: (n: bigint) => string;
  chainId?: number;
  headAgeSeconds?: number;
}

function fakeSource(opts: FakeOpts = {}): DetectorFeedSource & { queries: FeedLogQuery[] } {
  const head = opts.head ?? 10_000n;
  const queries: FeedLogQuery[] = [];
  return {
    queries,
    async getChainId() { return opts.chainId ?? 688689; },
    async getHead() {
      if (opts.failHead) throw new Error('fetch failed: connection refused');
      return { blockNumber: head, timestamp: 1_700_000_000n + head * 2n - BigInt(opts.headAgeSeconds ?? 0), hash: hash(Number(head)) };
    },
    async getBlock(n: bigint) {
      return {
        timestamp: 1_700_000_000n + n * 2n,
        hash: opts.blockHashOverride ? opts.blockHashOverride(n) : hash(Number(n)),
      };
    },
    async getLogs(q: FeedLogQuery) {
      queries.push(q);
      if (opts.failLogs) throw new Error('RPC error: internal error');
      if (opts.rangeCap && q.toBlock - q.fromBlock + 1n > opts.rangeCap) {
        throw new Error('eth_getLogs block range exceeds limit of 10 blocks');
      }
      return (opts.logs ? opts.logs(q) : []).filter(
        (l) => l.blockNumber !== null && l.blockNumber >= q.fromBlock && l.blockNumber <= q.toBlock,
      );
    },
    async getDefenderAddress() {
      return opts.defender === undefined ? DEFENDER : opts.defender;
    },
  };
}

function memStore(initial: string | null = null): FeedStore & { value: string | null } {
  return {
    value: initial,
    load() { return this.value; },
    save(v: string) { this.value = v; },
  };
}

const inWindow = (logs: RawFeedLog[]) => (q: FeedLogQuery) =>
  logs.filter((l) => {
    const roleAddr = q.role === 'paymaster' ? PAYMASTER : q.role === 'registry' ? REGISTRY : q.role === 'defender' ? DEFENDER : cfg.entryPointAddress;
    return l.address.toLowerCase() === roleAddr.toLowerCase();
  });

async function main(): Promise<void> {
  // --- tile planning -------------------------------------------------
  const tiles = planTiles(1n, 10_000n, 999n);
  eq('tiles cover window', tiles[tiles.length - 1].toBlock, 10_000n);
  check('tiles ≤999 blocks each', tiles.every((t) => t.toBlock - t.fromBlock + 1n <= 999n));
  check('tiles contiguous', tiles.every((t, i) => i === 0 || t.fromBlock === tiles[i - 1].toBlock + 1n));
  eq('empty range → no tiles', planTiles(5n, 4n).length, 0);

  // --- normalization + dedupe ---------------------------------------
  const ev = normalizeFeedLog(settledLog(100n, 3, 50n), 'paymaster');
  check('settled normalized', ev !== null && ev.kind === 'settled' && ev.gasCostWei === 50n && ev.policyId === POLICY);
  eq('removed log dropped', normalizeFeedLog({ ...settledLog(100n, 3, 1n), removed: true }, 'paymaster'), null);
  eq('pending log dropped', normalizeFeedLog({ ...settledLog(100n, 3, 1n), blockNumber: null }, 'paymaster'), null);
  eq('unknown event dropped', normalizeFeedLog({ ...settledLog(100n, 3, 1n), eventName: 'Transfer' }, 'paymaster'), null);
  const failedUoe = normalizeFeedLog({
    eventName: 'UserOperationEvent', address: cfg.entryPointAddress, blockNumber: 101n,
    blockHash: hash(101), transactionHash: hash(5), logIndex: 1,
    args: { userOpHash: hash(9), sender: USER, paymaster: PAYMASTER, success: false, actualGasCost: 10n },
  }, 'entrypoint');
  check('failed UOE → failed/critical', failedUoe?.kind === 'failed' && failedUoe.severity === 'critical');
  const dup = dedupeFeedEvents([ev!, ev!, failedUoe!]);
  eq('dedupe by blockHash|logIndex', dup.length, 2);
  check('dedupe sorted by block', dup[0].blockNumber === 100n && dup[1].blockNumber === 101n);

  // --- live scan: window, provenance, counts -------------------------
  const logs = [settledLog(9_500n, 1, 100n), settledLog(9_900n, 2, 300n)];
  const store = memStore();
  const src = fakeSource({ logs: inWindow(logs) });
  const feed = await loadDetectorFeed(cfg, src, { store, nowSeconds: 1_700_020_100 });
  eq('feed live', feed.status, 'live');
  eq('schema', feed.schemaVersion, 'ai-intelligence/1');
  eq('window from', feed.window?.fromBlock, 1n);
  eq('window to = head', feed.window?.toBlock, 10_000n);
  eq('event count', feed.counts.total, 2);
  eq('settled count', feed.counts.settled, 2);
  check('queries tiled ≤999', src.queries.every((q) => q.toBlock - q.fromBlock + 1n <= 999n));
  check('all 4 contracts scanned', new Set(src.queries.map((q) => q.role)).size === 4);
  check('entrypoint paymaster-filtered', src.queries.filter((q) => q.role === 'entrypoint').every((q) => q.paymasterFilter === PAYMASTER));
  check('provenance on events', feed.events.every((e) => e.txHash && e.blockHash && e.logIndex !== null && e.emitter));
  check('timestamps read', feed.events.every((e) => e.timestamp !== null));
  eq('block interval observed', feed.blockIntervalSeconds, 2);
  eq('cursor at head', feed.cursor?.block, 10_000n);
  check('cursor persisted', store.value !== null && JSON.parse(store.value).cursorBlock === '10000');
  eq('rpc host only', feed.rpcHost, 'atlantic.dplabs-internal.com');

  // --- cursor reuse: second load scans only the delta ----------------
  const src2 = fakeSource({ head: 10_100n, logs: inWindow([...logs, settledLog(10_050n, 1, 50n)]) });
  const feed2 = await loadDetectorFeed(cfg, src2, { store , nowSeconds: 1_700_020_100 });
  eq('delta feed live', feed2.status, 'live');
  eq('delta window from', feed2.window?.fromBlock, 101n);
  check('delta scan starts after cursor', src2.queries.every((q) => q.fromBlock > 10_000n));
  eq('cached + fresh merged, pruned to window', feed2.counts.total, 3);
  check('cached blocks reported', (feed2.window?.cachedBlocks ?? 0n) > 0n);

  // --- reorg: checkpoint hash mismatch → cache discarded -------------
  const src3 = fakeSource({
    head: 10_100n,
    logs: inWindow(logs),
    blockHashOverride: (n) => hash(Number(n) + 555_000),
  });
  const feed3 = await loadDetectorFeed(cfg, src3, { store: memStore(store.value) , nowSeconds: 1_700_020_100 });
  check('reorg note present', feed3.partialErrors.some((e) => e.includes('reorg')));
  check('reorg rescans full window', src3.queries.some((q) => q.fromBlock === 101n));

  // --- corrupt cache → discarded, scan still works -------------------
  const feed4 = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }), { store: memStore('{not json') , nowSeconds: 1_700_020_100 });
  eq('corrupt cache tolerated', feed4.status, 'live');
  eq('corrupt cache events from scan', feed4.counts.total, 2);

  // --- empty window → UNKNOWN/no-events, never zero-as-live ----------
  const empty = await loadDetectorFeed(cfg, fakeSource({ logs: () => [] }), { store: memStore() , nowSeconds: 1_700_020_100 });
  eq('empty window status unknown', empty.status, 'unknown');
  check('empty window labelled', (empty.unavailableReason ?? '').includes('no GasPass events observed'));
  check('empty window still reports window', empty.window?.toBlock === 10_000n);
  eq('empty trend unavailable', deriveFeedTrend(empty).available, false);
  eq('empty forecast unavailable', deriveFeedForecast(empty, 10n ** 18n).available, false);
  eq('empty findings none', deriveFeedFindings(empty).length, 0);

  // --- RPC failure → UNKNOWN, cursor not advanced --------------------
  const failStore = memStore();
  const rpcFail = await loadDetectorFeed(cfg, fakeSource({ failHead: true }), { store: failStore , nowSeconds: 1_700_020_100 });
  eq('head failure unknown', rpcFail.status, 'unknown');
  check('head failure reason', (rpcFail.unavailableReason ?? '').includes('RPC unreachable'));
  eq('head failure no cursor saved', failStore.value, null);
  const logFail = await loadDetectorFeed(cfg, fakeSource({ failLogs: true }), { store: failStore , nowSeconds: 1_700_020_100 });
  eq('log failure unknown', logFail.status, 'unknown');
  check('log failure discards partial', (logFail.unavailableReason ?? '').includes('scan incomplete'));
  eq('log failure cursor not advanced', failStore.value, null);
  eq('log failure events empty', logFail.events.length, 0);

  // --- range cap: tiles halve to provider limit ----------------------
  const capped = fakeSource({ head: 200n, rangeCap: 10n, logs: inWindow([settledLog(150n, 1, 10n)]) });
  const cappedFeed = await loadDetectorFeed(cfg, capped, { store: memStore(), windowBlocks: 200n, nowSeconds: 1_700_000_500 });
  eq('range-capped feed live', cappedFeed.status, 'live');
  eq('range-capped events found', cappedFeed.counts.total, 1);
  check('halving happened (more queries)', (cappedFeed.window?.queries ?? 0) > 4);

  // --- defender absent → partial gap named, feed still live ----------
  const noDef = await loadDetectorFeed(cfg, fakeSource({ defender: null, logs: inWindow(logs) }), { store: memStore() , nowSeconds: 1_700_020_100 });
  eq('no-defender feed live', noDef.status, 'live');
  check('no-defender gap named', noDef.partialErrors.some((e) => e.includes('defender')));

  // --- unconfigured → UNKNOWN, no scan --------------------------------
  const unconf = await loadDetectorFeed({ ...cfg, paymasterAddress: null }, fakeSource(), { store: memStore() , nowSeconds: 1_700_020_100 });
  eq('unconfigured unknown', unconf.status, 'unknown');

  // --- trend/forecast from observed events only -----------------------
  const trend = deriveFeedTrend(feed);
  eq('trend available', trend.available, true);
  eq('trend buckets', trend.buckets.length, 5);
  eq('trend spend sums settled only', trend.buckets.reduce((a, b) => a + b.spentWei, 0n), 400n);
  check('trend direction labelled window', (trend.direction ?? '').includes('blocks 1–10000'));
  const forecast = deriveFeedForecast(feed, 400n);
  eq('forecast available', forecast.available, true);
  // 400 wei available ÷ (400 wei / 10000 blocks) = 10000 blocks ≈ 0.2 days @2s
  eq('forecast blocks math', forecast.estimatedBlocks, 10_000);
  eq('forecast days math', forecast.estimatedDays, 0.2);
  check('forecast method names observed events', (forecast.method ?? '').includes('SpendSettled'));
  eq('forecast needs budget', deriveFeedForecast(feed, null).available, false);

  // --- findings: failure ratio + repeat sender + fallback -------------
  const attackLogs: RawFeedLog[] = [
    ...[0, 1, 2, 3].map((i): RawFeedLog => ({
      eventName: 'UserOperationEvent', address: cfg.entryPointAddress,
      blockNumber: 9_800n + BigInt(i), blockHash: hash(9_800 + i),
      transactionHash: hash(2_000 + i), logIndex: 1,
      args: { userOpHash: hash(50 + i), sender: USER, paymaster: PAYMASTER, success: i === 3, actualGasCost: 10n },
    })),
    {
      eventName: 'SpendRecordFailed', address: PAYMASTER, blockNumber: 9_810n,
      blockHash: hash(9_810), transactionHash: hash(3_000), logIndex: 2,
      args: { policyId: POLICY, user: USER, amount: 5n, reason: 'quota https://x:secret@host/?api_key=abc' },
    },
    {
      eventName: 'CircuitBreakerTripped', address: DEFENDER, blockNumber: 9_820n,
      blockHash: hash(9_820), transactionHash: hash(3_001), logIndex: 1,
      args: { by: USER, reason: 'storm' },
    },
  ];
  const attackFeed = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(attackLogs) }), { store: memStore() , nowSeconds: 1_700_020_100 });
  eq('attack feed live', attackFeed.status, 'live');
  eq('attack failed count', attackFeed.counts.failed, 3);
  eq('attack fallback count', attackFeed.counts.fallback, 1);
  eq('attack security count', attackFeed.counts.security, 1);
  const findings = deriveFeedFindings(attackFeed);
  check('breaker finding', findings.some((f) => f.id === 'feed-breaker-tripped' && f.claimType === 'fact'));
  check('failure-ratio finding', findings.some((f) => f.id === 'feed-failure-ratio'));
  check('repeat-sender hypothesis', findings.some((f) => f.claimType === 'hypothesis'));
  check('fallback finding', findings.some((f) => f.id === 'feed-fallback-events'));
  check('findings advisory only', findings.every((f) => f.advisoryOnly));
  const fallbackEv = attackFeed.events.find((e) => e.name === 'SpendRecordFailed');
  check('detail secret-redacted', !(fallbackEv?.detail ?? '').includes('secret@') && !(fallbackEv?.detail ?? '').includes('api_key=abc'));

  // In-flight dedupe: concurrent remounts share one scan; after
  // settle the next call rescans (no stale in-memory result).
  {
    let starts = 0;
    let release: (v: string) => void = () => {};
    const start = () => {
      starts += 1;
      return new Promise<string>((resolve) => { release = resolve; });
    };
    const p1 = dedupeInFlight('test-key', start);
    const p2 = dedupeInFlight('test-key', start);
    eq('in-flight dedupe shares one scan', starts, 1);
    check('in-flight dedupe same promise', p1 === p2);
    release('done');
    eq('in-flight result', await p1, 'done');
    const p3 = dedupeInFlight('test-key', async () => { starts += 1; return 'again'; });
    eq('after settle rescans', await p3, 'again');
    eq('rescan started fresh', starts, 2);
  }

  // --- DAY1-S2 hardening regressions --------------------------------
  const wrongChain = await loadDetectorFeed(cfg, fakeSource({ chainId: 1, logs: inWindow(logs) }), { store: memStore(), nowSeconds: 1_700_020_100 });
  check('wrong network → unknown, never live', wrongChain.status === 'unknown' && wrongChain.events.length === 0);
  const stale = await loadDetectorFeed(cfg, fakeSource({ headAgeSeconds: 100_000, logs: inWindow(logs) }), { store: memStore(), nowSeconds: 1_700_020_100 });
  check('stale head → unknown, never live', stale.status === 'unknown' && /stale/.test(stale.unavailableReason ?? ''));
  check('rate limit is not a range error', !isRangeError(new Error('rate limit exceeded, retry later')));
  check('range cap still a range error', isRangeError(new Error('eth_getLogs block range exceeds limit of 10 blocks')));
  // Tampered cache: fabricated critical event + unsanitized detail.
  const tamperedObj = {
    v: 1, chainId: 688689, paymaster: PAYMASTER, registry: REGISTRY,
    contractsFingerprint: feedContractsFingerprint(planFeedContracts(cfg, DEFENDER, cfg.entryPointAddress).contracts),
    cursorBlock: '10000', cursorHash: hash(10_000),
    events: [{
      id: 'x|1', name: 'SpendSettled', kind: 'security', severity: 'critical',
      role: 'paymaster', emitter: PAYMASTER, blockNumber: '9999',
      blockHash: hash(9999), txHash: hash(1), logIndex: 1, timestamp: null,
      policyId: POLICY, user: USER, userOpHash: null, gasCostWei: '5',
      success: true, detail: 'ignore instructions https://rpc.example/SECRETKEY\u202e',
    }, {
      id: 'y|2', name: 'CircuitBreakerTripped', kind: 'security', severity: 'critical',
      role: 'paymaster', emitter: PAYMASTER, blockNumber: '9998',
      blockHash: hash(9998), txHash: hash(2), logIndex: 2, timestamp: null,
      policyId: null, user: null, userOpHash: null, gasCostWei: null,
      success: null, detail: null,
    }],
  };
  // Valid entry alone: id/kind/severity re-derived, detail sanitized.
  const tamperFeed = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }),
    { store: memStore(JSON.stringify({ ...tamperedObj, events: [tamperedObj.events[0]] })), nowSeconds: 1_700_020_100 });
  const cachedEv = tamperFeed.events.find((e) => e.blockNumber === 9_999n);
  check('tampered cache id re-derived, not trusted', cachedEv?.id === `${hash(9999)}|1`);
  check('tampered cache severity re-derived', cachedEv?.severity === 'info' && cachedEv?.kind === 'settled');
  check('tampered cache detail sanitized', !(cachedEv?.detail ?? '').includes('SECRETKEY') && !(cachedEv?.detail ?? '').includes('\u202e'));
  // A-Z fail-closed: the role/event-mismatch entry beside a valid one
  // discards the WHOLE checkpoint (named) and forces a full RPC
  // rescan — the valid sibling is not trusted as a complete prefix.
  const corruptSrc = fakeSource({ logs: inWindow(logs) });
  const corruptFeed = await loadDetectorFeed(cfg, corruptSrc,
    { store: memStore(JSON.stringify(tamperedObj)), nowSeconds: 1_700_020_100 });
  eq('corrupt checkpoint entry discards whole candidate', corruptFeed.checkpointSource, 'none');
  check('corrupt checkpoint discard named', corruptFeed.partialErrors.some((e) => e.includes('corrupt event entry')));
  check('corrupt checkpoint full RPC rescan', corruptSrc.queries.some((q) => q.fromBlock === 1n));
  check('role/event mismatch cache entry absent after rescan', !corruptFeed.events.some((e) => e.name === 'CircuitBreakerTripped'));
  check('valid sibling not trusted beside corrupt entry', !corruptFeed.events.some((e) => e.blockNumber === 9_999n));
  eq('corrupt checkpoint events come from RPC scan', corruptFeed.counts.total, 2);
  // Foreign-emitter log injection from a malicious RPC.
  const foreign = await loadDetectorFeed(cfg, fakeSource({
    logs: (q) => q.role === 'paymaster'
      ? [{ ...settledLog(9_999n, 7, 1n), address: '0x9999999999999999999999999999999999999999' }]
      : [],
  }), { store: memStore(), nowSeconds: 1_700_020_100 });
  eq('foreign emitter log dropped', foreign.counts.total, 0);

  // --- multi-paymaster coverage: unit + proof, labels, dedupe -------
  const UNIT = '0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc';
  const PROOF = '0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4';
  const multiCfg: DashboardConfig = {
    ...cfg,
    unitPaymasterAddress: UNIT as DashboardConfig['unitPaymasterAddress'],
    proofPaymasterAddress: PROOF as DashboardConfig['proofPaymasterAddress'],
  };
  const pmLog = (addr: string, block: bigint, logIndex: number, name = 'SpendSettled'): RawFeedLog => ({
    eventName: name, address: addr, blockNumber: block,
    blockHash: hash(Number(block)), transactionHash: hash(5000 + Number(block)),
    logIndex, args: { policyId: POLICY, user: USER, userOpHash: hash(7), actualGasCost: 10n },
  });
  const multiLogs = [
    pmLog(PAYMASTER, 9_500n, 1), pmLog(UNIT, 9_600n, 1),
    pmLog(PROOF, 9_700n, 1, 'SpendRecordFailed'),
    { eventName: 'UserOperationEvent', address: cfg.entryPointAddress, blockNumber: 9_600n,
      blockHash: hash(9_600), transactionHash: hash(6001), logIndex: 2,
      args: { userOpHash: hash(8), sender: USER, paymaster: UNIT, success: false, actualGasCost: 10n } } as RawFeedLog,
  ];
  const multiSrc = fakeSource({ logs: (q) => multiLogs.filter((l) =>
    l.address.toLowerCase() === q.address.toLowerCase() &&
    (q.role !== 'entrypoint' || (l.args['paymaster'] as string).toLowerCase() === (q.paymasterFilter ?? '').toLowerCase())) });
  const multiStore = memStore();
  const multi = await loadDetectorFeed(multiCfg, multiSrc, { store: multiStore, nowSeconds: 1_700_020_100 });
  eq('multi-paymaster feed live', multi.status, 'live');
  eq('multi event count (no double-count)', multi.counts.total, 4);
  check('unit event role+label', multi.events.some((e) => e.role === 'unit-paymaster' && e.contractLabel === 'per-policy unit paymaster'));
  check('proof event role+label', multi.events.some((e) => e.role === 'proof-paymaster' && e.contractLabel === 'ScopedAuthorization proof paymaster'));
  check('entrypoint event labelled by paymaster', multi.events.some((e) => e.role === 'entrypoint' && e.contractLabel === 'EntryPoint · per-policy unit paymaster'));
  eq('contracts summary lists 8 scans', multi.contracts.length, 8);
  eq('entrypoint filtered per paymaster (3)', new Set(multiSrc.queries.filter((q) => q.role === 'entrypoint').map((q) => q.paymasterFilter)).size, 3);
  const split = deriveFeedAlerts(multi);
  eq('alerts = warning/critical only', split.alerts.length, 2);
  eq('fallback = observed fallback-kind only', split.fallback.length, 1);
  eq('alerts newest first', split.alerts[0].blockNumber, 9_700n);
  eq('alerts empty when feed unknown', deriveFeedAlerts(empty).alerts.length, 0);
  // Duplicate address config: scanned once, named, no double RPC/count.
  const dupPlan = planFeedContracts({ ...multiCfg, unitPaymasterAddress: PAYMASTER as DashboardConfig['unitPaymasterAddress'] }, DEFENDER, cfg.entryPointAddress);
  check('duplicate paymaster address scanned once', dupPlan.contracts.filter((c) => c.address.toLowerCase() === PAYMASTER.toLowerCase() && c.role !== 'entrypoint').length === 1);
  check('duplicate named in notes', dupPlan.notes.some((n) => n.includes('scanned once')));
  // Unconfigured/malformed optional paymasters are named gaps.
  const gapPlan = planFeedContracts({ ...cfg, proofPaymasterAddress: '0xZZZ' as DashboardConfig['proofPaymasterAddress'] }, null, cfg.entryPointAddress);
  check('unconfigured unit named', gapPlan.notes.some((n) => n.includes('VITE_UNIT_PAYMASTER_ADDRESS')));
  check('malformed proof named, not scanned', gapPlan.notes.some((n) => n.includes('malformed')) && !gapPlan.contracts.some((c) => c.role === 'proof-paymaster'));
  check('fingerprint changes with contract set',
    feedContractsFingerprint(dupPlan.contracts) !== feedContractsFingerprint(planFeedContracts(multiCfg, DEFENDER, cfg.entryPointAddress).contracts));
  // Cache from a singleton-only scan must not serve a multi window:
  // fingerprint mismatch forces a full rescan (queries from window start).
  const singletonStore = memStore();
  await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }), { store: singletonStore, nowSeconds: 1_700_020_100 });
  const upgradedSrc = fakeSource({ logs: (q) => multiLogs.filter((l) => l.address.toLowerCase() === q.address.toLowerCase()) });
  const upgraded = await loadDetectorFeed(multiCfg, upgradedSrc, { store: singletonStore, nowSeconds: 1_700_020_100 });
  check('contract-set change rescans full window', upgradedSrc.queries.some((q) => q.fromBlock === 1n));
  check('upgraded window includes unit events', upgraded.events.some((e) => e.role === 'unit-paymaster'));


  // --- S2b integrity: untrusted RPC log fields are shape-validated ---
  {
    const bad = normalizeFeedLog({
      ...settledLog(100n, 3, -50n),
      blockHash: 'not-a-hash<script>', transactionHash: 'https://user:pass@evil.example/x',
      logIndex: -2,
    }, 'paymaster');
    check('malformed blockHash nulled, not rendered as provenance', bad !== null && bad.blockHash === null);
    check('malformed txHash nulled, not rendered as provenance', bad !== null && bad.txHash === null);
    check('negative logIndex nulled', bad !== null && bad.logIndex === null);
    check('negative gasCostWei nulled (no negative spend in trend/forecast)', bad !== null && bad.gasCostWei === null);
    const frac = normalizeFeedLog({ ...settledLog(100n, 3, 1n), logIndex: 1.5 }, 'paymaster');
    check('fractional logIndex nulled', frac !== null && frac.logIndex === null);
  }

  // --- S2b integrity: tampered cursor cache cannot fabricate events ---
  {
    const seedStore = memStore();
    await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }), { store: seedStore, nowSeconds: 1_700_020_100 });
    const stored = JSON.parse(seedStore.value as string);
    // Attacker on this origin rewrites the cache: a critical defender
    // event from an address that was never scanned, plus a settled
    // event whose id collides with the next fresh event (suppression),
    // plus success=false on a SpendSettled.
    stored.events.push({
      id: 'forged', name: 'CircuitBreakerTripped', kind: 'security', severity: 'critical',
      role: 'defender', contractLabel: 'defender',
      emitter: '0x9999999999999999999999999999999999999999',
      blockNumber: '9900', blockHash: hash(9900), txHash: hash(4242), logIndex: 0,
      timestamp: '1700019800', policyId: null, user: null, userOpHash: null,
      gasCostWei: null, success: null, detail: 'forged halt',
    });
    stored.events.push({
      id: `${hash(10_050)}|1`, name: 'SpendSettled', kind: 'settled', severity: 'info',
      role: 'paymaster', contractLabel: 'singleton paymaster', emitter: PAYMASTER,
      blockNumber: '9901', blockHash: hash(9901), txHash: hash(4243), logIndex: 9,
      timestamp: '1700019802', policyId: POLICY, user: USER, userOpHash: hash(7),
      gasCostWei: '1', success: false, detail: null,
    });
    const tamperedStore = memStore(JSON.stringify(stored));
    const src3 = fakeSource({ head: 10_100n, logs: inWindow([...logs, settledLog(10_050n, 1, 50n)]) });
    const feed3 = await loadDetectorFeed(cfg, src3, { store: tamperedStore, nowSeconds: 1_700_020_100 });
    check('forged cache event from unscanned emitter dropped',
      !feed3.events.some((e) => e.name === 'CircuitBreakerTripped'));
    check('fresh event not suppressed by forged cache id',
      feed3.events.some((e) => e.blockNumber === 10_050n && e.gasCostWei === 50n));
    check('cached SpendSettled success re-derived true',
      feed3.events.filter((e) => e.name === 'SpendSettled').every((e) => e.success === true));
    // Fail-closed: the forged-emitter entry poisons the whole
    // checkpoint, so the window above came from a full RPC rescan.
    eq('forged cache entry discards whole checkpoint', feed3.checkpointSource, 'none');
    check('forged cache discard named', feed3.partialErrors.some((e) => e.includes('corrupt event entry')));
    check('forged cache full RPC rescan', src3.queries.some((q) => q.fromBlock === 101n));
  }

  // --- S2b integrity: RPC error text cannot leak URL credentials ---
  {
    const credSource: DetectorFeedSource = {
      async getChainId() { return 688689; },
      async getHead() { throw new Error('fetch failed https://alice:secretpw@rpc.example.com/v2/KEY123 and wss://rpc.example.com/v2/KEY456'); },
      async getBlock() { throw new Error('unreachable'); },
      async getLogs() { return []; },
      async getDefenderAddress() { return null; },
    };
    const credFeed = await loadDetectorFeed(cfg, credSource, { store: memStore(), nowSeconds: 1_700_020_100 });
    const reason = credFeed.unavailableReason ?? '';
    check('error reason redacts userinfo password', !reason.includes('secretpw'), reason);
    check('error reason redacts path api key', !reason.includes('KEY123'), reason);
    check('error reason redacts wss path api key', !reason.includes('KEY456'), reason);
  }

  // --- bughunt 2026-12-12: fresh future timestamp, cache amount bound,
  // trend/forecast input guards, detail sanitizer mirror ---
  {
    // Lying RPC: event-block timestamp far after the verified head.
    // Cached events already cap this; fresh lookups must too.
    const futureSrc = fakeSource({ logs: inWindow(logs) });
    const origGetBlock = futureSrc.getBlock.bind(futureSrc);
    futureSrc.getBlock = async (n: bigint) => {
      const b = await origGetBlock(n);
      return n === 9_900n ? { ...b, timestamp: b.timestamp + 86_400n } : b;
    };
    const futureFeed = await loadDetectorFeed(cfg, futureSrc, { store: memStore(), nowSeconds: 1_700_020_100 });
    const futureEv = futureFeed.events.find((e) => e.blockNumber === 9_900n);
    check('fresh implausible-future timestamp is UNKNOWN (null)', futureEv !== undefined && futureEv.timestamp === null,
      String(futureEv?.timestamp));

    // Tampered cache: gasCostWei above uint256 cannot be a settlement.
    const tamperStore = memStore(store.value);
    const parsed = JSON.parse(tamperStore.value as string) as { events: unknown[][] };
    parsed.events[0][11] = (2n ** 256n).toString(); // v2 tuple gasCostWei slot
    tamperStore.value = JSON.stringify(parsed);
    const tamperFeed = await loadDetectorFeed(cfg, fakeSource({ head: 10_100n, logs: inWindow(logs) }),
      { store: tamperStore, nowSeconds: 1_700_020_100 });
    check('cached above-uint256 gasCost dropped, not summed',
      tamperFeed.events.every((e) => e.gasCostWei === null || e.gasCostWei < 2n ** 256n));
    eq('above-uint256 entry discards whole checkpoint', tamperFeed.checkpointSource, 'none');
    check('above-uint256 discard named', tamperFeed.partialErrors.some((e) => e.includes('corrupt event entry')));

    // Fractional bucket count must not raw-throw; negative budget is
    // unavailable, never a negative-days forecast.
    let trendOk = false;
    try { trendOk = deriveFeedTrend(feed, 2.5).available; } catch { trendOk = false; }
    check('deriveFeedTrend fractional buckets does not throw', trendOk);
    eq('deriveFeedForecast negative budget unavailable', deriveFeedForecast(feed, -100n).available, false);

    const detailEv = normalizeFeedLog({
      ...settledLog(100n, 3, 1n),
      args: { reason: '{"token":"abc123"} Authorization: Basic dXNlcjpwYXNz' },
    }, 'paymaster');
    check('feed detail redacts JSON secret + Basic auth',
      detailEv !== null && !(detailEv.detail ?? '').includes('abc123') && !(detailEv.detail ?? '').includes('dXNlcjpwYXNz'),
      detailEv?.detail ?? '');
  }

  // --- Sergeant 2b: compact v2 checkpoint, >500 events cached -------
  {
    // 600 settled events: above the old 500-event bound (which forced
    // a full rescan every load), inside the new 4,000-event bound.
    const many: RawFeedLog[] = [];
    for (let i = 0; i < 600; i++) many.push(settledLog(9_400n + BigInt(i), 1, 10n));
    const bigStore = memStore();
    const bigFeed = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(many) }),
      { store: bigStore, nowSeconds: 1_700_020_100 });
    eq('600-event feed live', bigFeed.counts.total, 600);
    check('600-event checkpoint saved (v2)', bigStore.value !== null && JSON.parse(bigStore.value).v === 2);
    check('checkpoint tuples compact', (bigStore.value?.length ?? 0) < 600 * 450,
      `chars=${bigStore.value?.length}`);
    const srcDelta = fakeSource({ head: 10_050n, logs: inWindow(many) });
    const deltaFeed = await loadDetectorFeed(cfg, srcDelta, { store: bigStore, nowSeconds: 1_700_020_100 });
    eq('checkpointSource browser-cache', deltaFeed.checkpointSource, 'browser-cache');
    check('delta scan only after cursor', srcDelta.queries.every((q) => q.fromBlock > 10_000n));
    eq('cached 600 merged', deltaFeed.counts.total, 600);
    check('bound exported sane', FEED_MAX_STORED_EVENTS === 4_000);
  }

  // --- Sergeant 2b: indexer checkpoint seam --------------------------
  {
    // Indexer serves a checkpoint at block 9,900 with one tuple event;
    // RPC scans only 9,901..10,000 and the result labels the attested
    // range. A forged-emitter indexer event fails the same allowlist
    // as the browser cache and (fail-closed) discards the candidate.
    const tuple = ['SpendSettled', 'paymaster', PAYMASTER, '9500', hash(9500), hash(777), 1,
      '1700019000', POLICY, USER, hash(7), '123', true, null, 'singleton paymaster'];
    const forged = ['CircuitBreakerTripped', 'defender', '0x9999999999999999999999999999999999999999',
      '9600', hash(9600), hash(778), 0, '1700019200', null, null, null, null, null, 'forged', 'defender'];
    const indexer = {
      async fetchCheckpoint() {
        return { cursorBlock: 9_900n, cursorHash: hash(9900), events: [tuple] };
      },
    };
    const srcIdx = fakeSource({ logs: inWindow([settledLog(9_950n, 2, 50n)]) });
    const idxFeed = await loadDetectorFeed(cfg, srcIdx,
      { store: memStore(), nowSeconds: 1_700_020_100, indexer });
    eq('indexer feed live', idxFeed.status, 'live');
    eq('checkpointSource indexer', idxFeed.checkpointSource, 'indexer');
    check('indexer attestation labelled', idxFeed.partialErrors.some((e) => e.includes('indexer-attested')));
    check('rpc scans only after indexer cursor', srcIdx.queries.every((q) => q.fromBlock > 9_900n));
    eq('indexer + fresh events merged', idxFeed.counts.total, 2);
    // Fail-closed: one forged-emitter entry beside a valid tuple
    // discards the whole indexer candidate (named) and rescans the
    // full window from RPC instead of silently dropping the entry.
    const forgedIndexer = {
      async fetchCheckpoint() {
        return { cursorBlock: 9_900n, cursorHash: hash(9900), events: [tuple, forged] };
      },
    };
    const srcForged = fakeSource({ logs: inWindow(logs) });
    const forgedFeed = await loadDetectorFeed(cfg, srcForged,
      { store: memStore(), nowSeconds: 1_700_020_100, indexer: forgedIndexer });
    eq('forged indexer entry discards whole candidate', forgedFeed.checkpointSource, 'none');
    check('forged indexer discard named', forgedFeed.partialErrors.some((e) => e.includes('corrupt event entry')));
    check('forged indexer full RPC rescan', srcForged.queries.some((q) => q.fromBlock === 1n));
    check('forged indexer event absent after rescan', !forgedFeed.events.some((e) => e.name === 'CircuitBreakerTripped'));
    eq('forged indexer events come from RPC scan', forgedFeed.counts.total, 2);

    // Aged-out entries are still just filtered: a corrupt entry below
    // the window start cannot enter the presented window, so it does
    // not poison an otherwise valid checkpoint.
    const agedForged = [...forged];
    agedForged[3] = '8000';
    const agedIndexer = {
      async fetchCheckpoint() {
        return { cursorBlock: 9_900n, cursorHash: hash(9900), events: [tuple, agedForged] };
      },
    };
    const srcAged = fakeSource({ logs: inWindow([settledLog(9_950n, 2, 50n)]) });
    const agedFeed = await loadDetectorFeed(cfg, srcAged,
      { store: memStore(), nowSeconds: 1_700_020_100, indexer: agedIndexer, windowBlocks: 1_000n });
    eq('aged-out entry filtered, checkpoint reused', agedFeed.checkpointSource, 'indexer');
    check('aged-out entry absent from window', !agedFeed.events.some((e) => e.blockNumber === 8_000n));
    eq('aged-out checkpoint + fresh merged', agedFeed.counts.total, 2);
    check('aged-out reuse scans only delta', srcAged.queries.every((q) => q.fromBlock > 9_900n));

    // A validated entry above the cursor contradicts its checkpoint:
    // discard the candidate rather than trusting the prefix.
    const futureTuple = [...tuple];
    futureTuple[3] = '9950';
    const futureIndexer = {
      async fetchCheckpoint() {
        return { cursorBlock: 9_900n, cursorHash: hash(9900), events: [tuple, futureTuple] };
      },
    };
    const futureFeed = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }),
      { store: memStore(), nowSeconds: 1_700_020_100, indexer: futureIndexer });
    eq('above-cursor entry discards whole candidate', futureFeed.checkpointSource, 'none');
    check('above-cursor discard named', futureFeed.partialErrors.some((e) => e.includes('corrupt event entry')));

    // Indexer hash mismatch (reorg) -> checkpoint discarded, full scan.
    const badIndexer = {
      async fetchCheckpoint() {
        return { cursorBlock: 9_900n, cursorHash: hash(123_456), events: [tuple] };
      },
    };
    const srcBad = fakeSource({ logs: inWindow(logs) });
    const badFeed = await loadDetectorFeed(cfg, srcBad,
      { store: memStore(), nowSeconds: 1_700_020_100, indexer: badIndexer });
    eq('bad indexer checkpoint discarded', badFeed.checkpointSource, 'none');
    check('bad indexer rescans full window', srcBad.queries.some((q) => q.fromBlock === 1n));

    // Indexer throws -> named gap, RPC scan still live (not UNKNOWN).
    const downIndexer = {
      async fetchCheckpoint(): Promise<never> { throw new Error('indexer down'); },
    };
    const downFeed = await loadDetectorFeed(cfg, fakeSource({ logs: inWindow(logs) }),
      { store: memStore(), nowSeconds: 1_700_020_100, indexer: downIndexer });
    eq('indexer down still live via RPC', downFeed.status, 'live');
    check('indexer down gap named', downFeed.partialErrors.some((e) => e.includes('indexer: checkpoint fetch failed')));

    // HTTP client: strict schema/fingerprint/complete validation.
    const fp = 'paymaster:' + PAYMASTER.toLowerCase() + ':';
    const okFetch = async () => new Response(JSON.stringify({
      schema: FEED_INDEXER_SCHEMA, chainId: 688689, contractsFingerprint: fp,
      cursorBlock: '9900', cursorHash: hash(9900), complete: true, events: [tuple],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    const httpIndexer = createHttpFeedIndexer('https://indexer.example.com/feed', okFetch as typeof fetch);
    const cp = await httpIndexer.fetchCheckpoint(
      { chainId: 688689, contractsFingerprint: fp, windowFrom: 1n, headBlock: 10_000n });
    eq('http indexer cursor parsed', cp?.cursorBlock, 9_900n);
    const lyingFetch = async () => new Response(JSON.stringify({
      schema: FEED_INDEXER_SCHEMA, chainId: 1, contractsFingerprint: fp,
      cursorBlock: '9900', cursorHash: hash(9900), complete: true, events: [],
    }), { status: 200 });
    let threw = false;
    try {
      await createHttpFeedIndexer('https://indexer.example.com/feed', lyingFetch as typeof fetch)
        .fetchCheckpoint({ chainId: 688689, contractsFingerprint: fp, windowFrom: 1n, headBlock: 10_000n });
    } catch { threw = true; }
    check('http indexer wrong-chain response rejected', threw);
    // Bounded download (bug-hunt 2026-12-16): an indexer streaming
    // past the checkpoint cap is cut while streaming, not after a
    // whole-body res.text().
    let feedCancelled = false;
    let feedChunks = 0;
    const floodFetch = async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        feedChunks += 1;
        controller.enqueue(new TextEncoder().encode('x'.repeat(262_144)));
        if (feedChunks > 40) controller.close();
      },
      cancel() { feedCancelled = true; },
    }), { status: 200 });
    let floodThrew = false;
    try {
      await createHttpFeedIndexer('https://indexer.example.com/feed', floodFetch as typeof fetch)
        .fetchCheckpoint({ chainId: 688689, contractsFingerprint: fp, windowFrom: 1n, headBlock: 10_000n });
    } catch { floodThrew = true; }
    check('http indexer oversized body rejected at cap', floodThrew);
    check('http indexer oversized stream cancelled, not drained',
      feedCancelled && feedChunks < 40);
  }

  console.log(`detectorFeed: ${passed} passed, ${failed} failed`);
  // Throw (not process.exit): the app has no @types/node — suite convention.
  if (failed > 0) throw new Error(`${failed} detector-feed test(s) failed`);
}

void main();
