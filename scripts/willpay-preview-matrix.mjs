#!/usr/bin/env node
// Exact-edge eth_call preview matrix for the DEPLOYED GasPassWillPayPolicy
// ledger (0x044636D5c9C8c1d8061FACBBa4722183f3242DfA, Atlantic 688689).
// READ-ONLY: eth_call only, never broadcasts, no keys. Default mode is
// offline self-test against the recorded boundaryChecks in
// evidence/native-willpay-adapter/results.json. With --rpc <url> it
// re-runs checkPayment live via eth_call at the latest block and reports
// match/mismatch honestly (state may have moved since recording; a
// mismatch is reported, not hidden — and exits non-zero, as does a
// live UNKNOWN: a live run that did not reproduce the recorded /
// predicted decision must never read as a pass to a caller checking
// only the exit code). Selector 0x8786e1f4 is taken from
// the recorded calldata in that evidence file.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = '0x044636D5c9C8c1d8061FACBBa4722183f3242DfA';
const SELECTOR = '8786e1f4';
const ev = JSON.parse(readFileSync(join(root, 'evidence/native-willpay-adapter/results.json'), 'utf8'));
const pad = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
export function encodeCheckPayment(user, target, selector, gasLimit, maxFee) {
  return '0x' + SELECTOR + pad(user) + pad(target) + selector.replace(/^0x/,'').padEnd(64,'0') +
    pad(BigInt(gasLimit).toString(16)) + pad(BigInt(maxFee).toString(16));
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
async function main() {
  // Arg validation (bughunt-s1): `--rpc` with no value silently fell
  // back to offline/env mode, and unknown flags were ignored — the
  // operator believed a live re-read happened when it had not.
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--rpc') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
        console.error('usage: node scripts/willpay-preview-matrix.mjs [--rpc <url>]');
        process.exit(2);
      }
      i++;
      continue;
    }
    console.error(`unknown argument ${argv[i]} (only --rpc <url>)`);
    process.exit(2);
  }
  const rpcIdx = process.argv.indexOf('--rpc');
  const rpc = rpcIdx >= 0 ? process.argv[rpcIdx + 1] : process.env.PHAROS_RPC_URL;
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
        const j = await res.json();
        if (!j.result) throw new Error(JSON.stringify(j.error ?? j));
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
    : 'offline mode: recorded evidence re-derived; live state NOT re-read (use --rpc <url>)');
  console.log(`preview-matrix offline: ${pass} pass, ${fail} fail`);
  if (rpc) console.log(`preview-matrix live: ${livePass} match, ${liveFail} mismatch/unknown`);
  process.exit(fail || liveFail ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
