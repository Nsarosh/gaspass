/**
 * rpcProbe.test.ts — first-check deadline + background retry.
 *   node src/rpcProbe.test.ts
 */
import {
  BackgroundRetryProbe,
  RPC_BACKGROUND_RETRY_DELAY_MS,
  RPC_BACKGROUND_WATCHDOG_MS,
  RPC_FIRST_CHECK_TIMEOUT_MS,
  RPC_PROBE_TRANSPORT_TIMEOUT_MS,
  RPC_READ_TIMEOUT_MS,
  raceFirstCheck,
} from './rpcProbe.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

check('first check deadline is 6s (5-6s band)', RPC_FIRST_CHECK_TIMEOUT_MS === 6_000);
check('read ceiling cannot reach the old 40s UNKNOWN', RPC_READ_TIMEOUT_MS <= 12_000);
check(
  'probe transport outlives the UI deadline so a slow-but-alive RPC can recover',
  RPC_PROBE_TRANSPORT_TIMEOUT_MS > RPC_FIRST_CHECK_TIMEOUT_MS,
);
check(
  'watchdog exceeds retry delay + transport ceiling with margin (bug-hunt 2026-12-16)',
  RPC_BACKGROUND_WATCHDOG_MS >
    RPC_BACKGROUND_RETRY_DELAY_MS + RPC_PROBE_TRANSPORT_TIMEOUT_MS,
);

const fast = await raceFirstCheck(Promise.resolve('ok'), 50);
check('fast probe settles', fast.status === 'settled' && fast.value === 'ok');
const slow = await raceFirstCheck(sleep(200).then(() => 'late'), 20);
check('slow probe reports pending, never a guessed value', slow.status === 'pending');

// Hung first check -> pending value fast; background settles ->
// onSettled pushes it at once and every caller shares the cached
// result briefly, then later checks re-probe.
let calls = 0;
const pushed: string[] = [];
const probe = new BackgroundRetryProbe<string>({
  probe: async () => {
    calls += 1;
    if (calls === 1) await sleep(120);
    return 'connected';
  },
  isHealthy: (v) => v === 'connected',
  pendingValue: () => 'retrying',
  firstCheckTimeoutMs: 20,
  retryDelayMs: 10,
  settledCacheMs: 300,
  onSettled: (v) => pushed.push(v),
});
const t0 = Date.now();
check('hung first check returns pending value', (await probe.check()) === 'retrying');
check('hung first check returns within deadline band', Date.now() - t0 < 100);
check('retry in flight while background runs', probe.retryInFlight);
check('check during retry answers immediately', (await probe.check()) === 'retrying');
await sleep(160);
check('onSettled pushed the recovery without a poll', pushed.join() === 'connected');
check('settled background result handed out', (await probe.check()) === 'connected');
check('settled result shared, not consumed by first caller', (await probe.check()) === 'connected' && calls === 1);
await sleep(360);
check('after cache window the next check re-probes', (await probe.check()) === 'connected' && calls === 2);

// Unhealthy first check schedules exactly one background retry.
let calls2 = 0;
const probe2 = new BackgroundRetryProbe<string>({
  probe: async () => {
    calls2 += 1;
    return calls2 === 1 ? 'disconnected' : 'connected';
  },
  isHealthy: (v) => v === 'connected',
  pendingValue: () => 'retrying',
  firstCheckTimeoutMs: 50,
  retryDelayMs: 10,
});
check('unhealthy first check returned as-is', (await probe2.check()) === 'disconnected');
await sleep(40);
check('background retry result returned next', (await probe2.check()) === 'connected');
check('exactly one retry ran', calls2 === 2);

// A background attempt that never settles is dropped by the
// watchdog so recovery is not blocked forever.
let calls3 = 0;
const probe3 = new BackgroundRetryProbe<string>({
  probe: async () => {
    calls3 += 1;
    if (calls3 === 1) await sleep(500);
    return 'connected';
  },
  isHealthy: (v) => v === 'connected',
  pendingValue: () => 'retrying',
  firstCheckTimeoutMs: 20,
  retryDelayMs: 10,
  watchdogMs: 60,
});
check('hung probe returns pending', (await probe3.check()) === 'retrying');
await sleep(360);
check('watchdog drops the hung attempt and re-probes', (await probe3.check()) === 'connected' && calls3 === 2);

// Background rejection is never silent (bug-hunt 2026-12-16): the
// retry's failure reaches onError, and the next check re-probes.
let calls4 = 0;
const errors4: string[] = [];
const probe4 = new BackgroundRetryProbe<string>({
  probe: async () => {
    calls4 += 1;
    if (calls4 === 1) return 'disconnected';
    if (calls4 === 2) throw new Error('retry boom');
    return 'connected';
  },
  isHealthy: (v) => v === 'connected',
  pendingValue: () => 'retrying',
  firstCheckTimeoutMs: 50,
  retryDelayMs: 10,
  onError: (e) => errors4.push(e instanceof Error ? e.message : String(e)),
});
check('unhealthy first check before failing retry', (await probe4.check()) === 'disconnected');
await sleep(40);
check('background retry rejection reaches onError', errors4.join() === 'retry boom');
check('check after background rejection re-probes', (await probe4.check()) === 'connected' && calls4 === 3);

// Hung first check that later rejects in the background: onError too.
let calls5 = 0;
const errors5: string[] = [];
const probe5 = new BackgroundRetryProbe<string>({
  probe: async () => {
    calls5 += 1;
    if (calls5 === 1) {
      await sleep(60);
      throw new Error('late boom');
    }
    return 'connected';
  },
  isHealthy: (v) => v === 'connected',
  pendingValue: () => 'retrying',
  firstCheckTimeoutMs: 20,
  retryDelayMs: 10,
  onError: (e) => errors5.push(e instanceof Error ? e.message : String(e)),
});
check('hung first check pending before late rejection', (await probe5.check()) === 'retrying');
await sleep(100);
check('late background rejection reaches onError', errors5.join() === 'late boom');
check('check after late rejection re-probes', (await probe5.check()) === 'connected' && calls5 === 2);

console.log(`rpcProbe: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} rpcProbe test(s) failed`);
