// Independent read-only re-verification of S1 native live proof txs.
// No keys. Usage: node verify-receipts.mjs [out.json]
import { writeFileSync } from 'node:fs';
const RPC = 'https://atlantic.dplabs-internal.com';
const SPONSOR = '0x1f875f066c88ae71d2a1dd69f49babc75cf32db3';
const CASES = [
  { label: 'grant', hash: '0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740', expectStatus: '0x1', expectType: '0x2' },
  { label: 'boundaryA_run0', hash: '0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992', expectStatus: '0x0', expectType: '0x53' },
  { label: 'controlB_run1', hash: '0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af', expectStatus: '0x1', expectType: '0x53' },
];
let id = 0;
async function rpc(m, p = []) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: m, params: p }) });
  const j = await r.json();
  if (j.error) throw new Error(m + ' ' + JSON.stringify(j.error));
  return j.result;
}
const out = { verifiedAtUtc: new Date().toISOString(), rpc: RPC, cases: [] };
for (const c of CASES) {
  const tx = await rpc('eth_getTransactionByHash', [c.hash]);
  const rc = await rpc('eth_getTransactionReceipt', [c.hash]);
  const rb = Number(BigInt(rc.blockNumber));
  const balBefore = BigInt(await rpc('eth_getBalance', [tx.from, '0x' + (rb - 1).toString(16)]));
  const balAfter = BigInt(await rpc('eth_getBalance', [tx.from, '0x' + rb.toString(16)]));
  const rec = { label: c.label, hash: c.hash, type: tx.type, from: tx.from, to: tx.to,
    payer: tx.payer ?? null, nonce: Number(BigInt(tx.nonce)), block: rb,
    status: rc.status, gasUsed: BigInt(rc.gasUsed).toString(),
    effectiveGasPriceWei: rc.effectiveGasPrice ? BigInt(rc.effectiveGasPrice).toString() : null,
    senderBalanceDeltaReceiptBlockWei: (balAfter - balBefore).toString(),
    sponsorLogCount: rc.logs.filter(l => l.address.toLowerCase() === SPONSOR).length,
    statusOk: rc.status === c.expectStatus, typeOk: tx.type === c.expectType,
    payerOk: c.expectType !== '0x53' || (tx.payer ?? '').toLowerCase() === SPONSOR };
  out.cases.push(rec);
  console.log(JSON.stringify(rec));
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n');
const ok = out.cases.every(c => c.statusOk && c.typeOk && c.payerOk) &&
  out.cases[1].senderBalanceDeltaReceiptBlockWei === '0' &&
  out.cases[2].senderBalanceDeltaReceiptBlockWei === '0';
console.log('INDEPENDENT_VERIFY', ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
