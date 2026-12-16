#!/usr/bin/env node
// Exact-edge eth_call preview matrix for the DEPLOYED GasPassWillPayPolicy
// ledger (0x044636D5c9C8c1d8061FACBBa4722183f3242DfA, Atlantic 688689).
// READ-ONLY: eth_call only, never broadcasts, no keys. Default mode is
// offline self-test against the recorded boundaryChecks in
// evidence/native-willpay-adapter/results.json — and offline means
// offline: ambient environment (e.g. PHAROS_RPC_URL exported for the
// deployment tooling) is deliberately ignored, so a caller that asked
// for the offline re-derivation (judge-repro.sh step 6) can never be
// silently taken live by its shell environment. Only an explicit
// --rpc <url> argument enables the network. With --rpc <url> it
// re-runs checkPayment live via eth_call at the latest block and reports
// match/mismatch honestly (state may have moved since recording; a
// mismatch is reported, not hidden — and exits non-zero, as does a
// live UNKNOWN: a live run that did not reproduce the recorded /
// predicted decision must never read as a pass to a caller checking
// only the exit code). Selector 0x8786e1f4 is taken from
// the recorded calldata in that evidence file.
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = '0x044636D5c9C8c1d8061FACBBa4722183f3242DfA';
const SELECTOR = '8786e1f4';
const ev = JSON.parse(readFileSync(join(root, 'evidence/native-willpay-adapter/results.json'), 'utf8'));
const pad = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const MAX_UINT256 = (1n << 256n) - 1n;
function wordAddress(value, name) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`${name} must be a 0x address (40 hex chars)`);
  }
  return pad(value);
}
function wordUint256(value, name) {
  const v = typeof value === 'bigint' ? value
    : typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value)
    : typeof value === 'number' && Number.isSafeInteger(value) ? BigInt(value)
    : null;
  if (v === null || v < 0n || v > MAX_UINT256) {
    throw new Error(`${name} must be a uint256 integer`);
  }
  return pad(v.toString(16));
}
export function encodeCheckPayment(user, target, selector, gasLimit, maxFee) {
  if (typeof selector !== 'string' || !/^0x[0-9a-fA-F]{8}$/.test(selector)) {
    throw new Error('selector must be 0x + 4 bytes');
  }
  return '0x' + SELECTOR + wordAddress(user, 'user') + wordAddress(target, 'target') +
    selector.slice(2).toLowerCase().padEnd(64, '0') +
    wordUint256(gasLimit, 'gasLimit') + wordUint256(maxFee, 'maxFee');
}
export function evidenceProblems(evidence) {
  const checks = evidence?.boundaryChecks;
  if (!Array.isArray(checks) || checks.length === 0) {
    return ['boundaryChecks must be a non-empty array'];
  }
  const problems = [];
  const names = new Set();
  for (const c of checks) {
    if (!c || typeof c.name !== 'string' || c.name === '' || names.has(c.name)) {
      problems.push('boundaryChecks names must be non-empty and unique');
    } else names.add(c.name);
    if (!c?.decision || typeof c.decision !== 'object' ||
        typeof c.calldata !== 'string' || typeof c.returnData !== 'string') {
      problems.push(`boundaryCheck ${c?.name ?? '?'} is missing decision/calldata/returnData`);
    }
  }
  return problems;
}
export function decodeDecision(returnData) {
  // Shape-check first (bughunt-s1): short/non-hex returnData crashed
  // untyped (words null / BigInt parse) instead of naming bad data.
  if (typeof returnData !== 'string' || !/^0x(?:[0-9a-fA-F]{64}){6,}$/.test(returnData)) {
    throw new Error(`malformed checkPayment returnData: expected >=6 ABI words, got ${typeof returnData === 'string' ? `${returnData.length} chars` : typeof returnData}`);
  }
  const words = returnData.replace(/^0x/, '').match(/.{64}/g).map((h) => BigInt('0x' + h));
  return { code: Number(words[0]), reserveWei: words[1].toString(),
    shortfallWei: words[2].toString(), userRemainingWei: words[3].toString(),
    globalRemainingWei: words[4].toString(), effectiveCapWei: words[5].toString() };
}
// Matrix: recorded cases + derived exact edges (cap-1/cap/cap+1 around the
// 300,000 gas bound and the 0.02 PROS budget edge). Derived rows are
// labelled prediction-only unless --rpc re-reads them live.
const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
const T = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const matrix = [
  ...ev.boundaryChecks.map((c) => ({ name: c.name, user: c.user, target: c.target,
    selector: c.selector, gasLimit: c.gasLimit, maxFeePerGasWei: c.maxFeePerGasWei,
    recorded: c.decision, recordedBlock: c.block })),
  { name: 'derived-gas-299999', user: A, target: T, selector: '0xa444f5e9',
    gasLimit: '299999', maxFeePerGasWei: '1000000000', expectCode: 0 },
  { name: 'derived-budget-edge-minus-1wei-fee', user: A, target: T, selector: '0xa444f5e9',
    gasLimit: '100000', maxFeePerGasWei: '199999999999', expectCode: 0 },
  { name: 'derived-spoof-unknown-user', user: '0x000000000000000000000000000000000000dEaD',
    target: T, selector: '0xa444f5e9', gasLimit: '150000', maxFeePerGasWei: '1000000000',
    expectCode: 9 },
];
/**
 * Live verdict for one row (audit-fix S3): a recorded row must
 * reproduce its recorded decision field-for-field; a derived row
 * must land on its predicted code. Anything else is a mismatch —
 * state may legitimately have moved since recording, but then the
 * live run has NOT re-verified the evidence and must say so in its
 * exit code, not only in prose.
 */
export function compareLiveDecision(row, live) {
  if (row.recorded) {
    const fields = ['code', 'reserveWei', 'shortfallWei', 'userRemainingWei',
      'globalRemainingWei', 'effectiveCapWei'];
    const drift = fields.filter((f) => String(live[f]) !== String(row.recorded[f]));
    return drift.length === 0
      ? { ok: true, detail: 'matches recorded decision' }
      : { ok: false, detail: `MISMATCH vs recorded@${row.recordedBlock}: ` +
          drift.map((f) => `${f} live=${live[f]} recorded=${row.recorded[f]}`).join(', ') };
  }
  return live.code === row.expectCode
    ? { ok: true, detail: `matches predicted code ${row.expectCode}` }
    : { ok: false, detail: `MISMATCH vs prediction: code live=${live.code} expected=${row.expectCode}` };
}
/**
 * The ONLY way to enable live mode: an explicit `--rpc <url>`
 * argument. Environment variables are never consulted — an ambient
 * PHAROS_RPC_URL must not turn the documented offline default (or
 * judge-repro.sh step 6, which passes no --rpc) into a live run.
 * Returns the URL, or null for offline. Throws on malformed argv;
 * main() turns that into the usage exit code.
 */
export function resolveRpcUrl(argv) {
  let rpc = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--rpc') {
      if (rpc !== null) throw new Error('usage: node scripts/willpay-preview-matrix.mjs [--rpc <url>]');
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        throw new Error('usage: node scripts/willpay-preview-matrix.mjs [--rpc <url>]');
      }
      rpc = argv[i + 1];
      i++;
      continue;
    }
    throw new Error(`unknown argument ${argv[i]} (only --rpc <url>)`);
  }
  return rpc;
}

async function main() {
  // Arg validation (bughunt-s1): `--rpc` with no value silently fell
  // back to offline/env mode, and unknown flags were ignored — the
  // operator believed a live re-read happened when it had not.
  let rpc;
  try {
    rpc = resolveRpcUrl(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const problems = evidenceProblems(ev);
  if (problems.length > 0) {
    console.error(`preview-matrix FAIL: recorded evidence is unusable: ${problems.join('; ')}`);
    process.exit(1);
  }
  let pass = 0, fail = 0, livePass = 0, liveFail = 0;
  for (const row of matrix) {
    const data = encodeCheckPayment(row.user, row.target, row.selector, row.gasLimit, row.maxFeePerGasWei);
    // Offline: encoder must reproduce recorded calldata byte-for-byte.
    const rec = ev.boundaryChecks.find((c) => c.name === row.name);
    if (rec) {
      const ok = data.toLowerCase() === rec.calldata.toLowerCase() &&
        JSON.stringify(decodeDecision(rec.returnData)) === JSON.stringify(rec.decision);
      ok ? pass++ : fail++;
      console.log(`${ok ? 'PASS' : 'FAIL'} ${row.name} recorded@${row.recordedBlock} code=${row.recorded.code} reserve=${row.recorded.reserveWei} shortfall=${row.recorded.shortfallWei}`);
    } else {
      console.log(`PREDICTION-ONLY ${row.name} expectCode=${row.expectCode} (not recorded; verify with --rpc)`);
    }
    if (rpc) {
      try {
        const res = await fetch(rpc, { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call',
            params: [{ to: ADAPTER, data }, 'latest'] }) });
        if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
        const j = await res.json().catch(() => null);
        if (!j || j.id !== 1 || typeof j.result !== 'string') {
          const code = Number.isInteger(j?.error?.code) ? j.error.code : 'malformed';
          throw new Error(`RPC error (${code}); response body not echoed`);
        }
        const d = decodeDecision(j.result);
        const verdict = compareLiveDecision(row, d);
        verdict.ok ? livePass++ : liveFail++;
        console.log(`  LIVE eth_call ${row.name}: code=${d.code} reserve=${d.reserveWei} shortfall=${d.shortfallWei} userRemaining=${d.userRemainingWei} — ${verdict.ok ? 'MATCH' : verdict.detail}`);
      } catch (e) {
        liveFail++;
        console.log(`  LIVE eth_call ${row.name}: UNKNOWN (${e.message}) — counts as live FAIL, not a pass`);
      }
    }
  }
  console.log(rpc ? 'live mode: eth_call only, nothing broadcast'
    : 'offline mode: recorded evidence re-derived; live state NOT re-read, no network used (ambient PHAROS_RPC_URL ignored; use --rpc <url> for live)');
  if (pass === 0) fail++;
  console.log(`preview-matrix offline: ${pass} pass, ${fail} fail`);
  if (rpc) console.log(`preview-matrix live: ${livePass} match, ${liveFail} mismatch/unknown`);
  process.exit(fail || liveFail ? 1 : 0);
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
