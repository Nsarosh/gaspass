#!/usr/bin/env node
// Independent read-only re-verification of the 2026-12-15 F-sequence
// extended native proof (20 attempts, 18 landed: 13 owner config +
// 5 sponsored; 2 FC10 attempts rejected pre-landing, TX_OVER_SIZE).
// No keys, no signing, no transaction: fresh RPC fetches of every
// landed tx/receipt in results.json, sender balance delta across
// each receipt block, confirmation that the two rejected attempts
// are still absent on-chain (no tx, no receipt for their locally
// computed hash), and historical eth_call reads of the locked
// balance / registry cap / sender budgets at the final-state block.
// Mirrors evidence/native-proof-extended/verify-receipts.mjs (the
// M sequence), which the F sequence previously lacked (audit-fix S3).
// Usage: node evidence/native-proof-extended-f/verify-receipts.mjs [out.json]
//        (default out: verification.json beside this script;
//         RPC override: GASPASS_RPC env)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const results = JSON.parse(readFileSync(join(here, 'results.json'), 'utf8'));
const RPC = process.env.GASPASS_RPC || 'https://atlantic.dplabs-internal.com';
const SPONSOR = results.sponsor.toLowerCase();
let id = 0;
async function rpc(method, params = []) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(method + ' ' + JSON.stringify(j.error));
  return j.result;
}
const hex = (n) => '0x' + n.toString(16);
// eth_call helpers. Selectors: lockedBalanceOf(address)=0x59355736,
// maxGasPriceOf(address)=0xf96f3820 (SponsorRegistry),
// remainingBudget(address)=0x54a2b939 (GasPassNativeSponsor).
async function callUint(to, selector, argAddress, block) {
  const data = selector + argAddress.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const out = await rpc('eth_call', [{ to, data }, hex(block)]);
  return BigInt(out).toString();
}

const chainId = Number(BigInt(await rpc('eth_chainId')));
const cases = [];
for (const e of results.entries) {
  if (e.verdict === 'REJECTED_NOT_LANDED') {
    // The disclosed non-landing must still hold: neither the tx nor
    // a receipt exists for the locally computed hash.
    const tx = await rpc('eth_getTransactionByHash', [e.txHashLocal]);
    const rc = await rpc('eth_getTransactionReceipt', [e.txHashLocal]);
    const rec = {
      step: e.step,
      kind: e.kind,
      verdict: e.verdict,
      hashLocal: e.txHashLocal,
      txOnChain: tx !== null,
      receiptOnChain: rc !== null,
      broadcastError: e.broadcastError,
    };
    rec.ok = rec.txOnChain === false && rec.receiptOnChain === false &&
      typeof e.broadcastError === 'string' && e.broadcastError.includes('TX_OVER_SIZE');
    cases.push(rec);
    console.log(rec.step, rec.kind, 'REJECTED_NOT_LANDED txOnChain', rec.txOnChain,
      'receiptOnChain', rec.receiptOnChain, rec.ok ? 'PASS' : 'FAIL');
    continue;
  }
  const tx = await rpc('eth_getTransactionByHash', [e.txHash]);
  const rc = await rpc('eth_getTransactionReceipt', [e.txHash]);
  if (!tx || !rc) throw new Error('missing tx/receipt for ' + e.step + ' ' + e.txHash);
  const rb = Number(BigInt(rc.blockNumber));
  const balBefore = BigInt(await rpc('eth_getBalance', [tx.from, hex(rb - 1)]));
  const balAfter = BigInt(await rpc('eth_getBalance', [tx.from, hex(rb)]));
  const delta = (balAfter - balBefore).toString();
  const sponsored = e.kind === 'sponsored';
  const rec = {
    step: e.step,
    kind: e.kind,
    hash: e.txHash,
    type: tx.type,
    from: tx.from,
    to: tx.to,
    payer: tx.payer ?? null,
    nonce: Number(BigInt(tx.nonce)),
    block: rb,
    status: rc.status,
    gasUsed: BigInt(rc.gasUsed).toString(),
    effectiveGasPriceWei: rc.effectiveGasPrice ? BigInt(rc.effectiveGasPrice).toString() : null,
    senderBalanceDeltaReceiptBlockWei: delta,
    sponsorLogCount: rc.logs.filter((l) => l.address.toLowerCase() === SPONSOR).length,
    statusOk: Number(BigInt(rc.status)) === e.status,
    typeOk: tx.type === e.txType,
    payerOk: sponsored ? (tx.payer ?? '').toLowerCase() === SPONSOR : tx.payer == null,
    blockOk: rb === e.receiptBlock,
    gasUsedOk: BigInt(rc.gasUsed).toString() === e.gasUsed,
    senderOk: tx.from.toLowerCase() === e.sender.toLowerCase(),
    nonceOk: Number(BigInt(tx.nonce)) === e.nonce,
    // Sponsored senders pay 0 wei; owner config senders pay exactly the
    // recorded config cost (gasUsed x effectiveGasPrice, tip 1 wei incl.).
    senderDeltaOk: sponsored ? delta === '0' : delta === '-' + e.ownerCostWei,
    feeOk: sponsored
      ? BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice) === BigInt(e.lockedFeeWei)
      : BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice) === BigInt(e.ownerCostWei),
    sponsorLogOk: sponsored ? rc.logs.filter((l) => l.address.toLowerCase() === SPONSOR).length === 1 : true,
  };
  rec.ok = rec.statusOk && rec.typeOk && rec.payerOk && rec.blockOk && rec.gasUsedOk &&
    rec.senderOk && rec.nonceOk && rec.senderDeltaOk && rec.feeOk && rec.sponsorLogOk;
  cases.push(rec);
  console.log(rec.step, rec.kind, 'status', rec.status, 'gasUsed', rec.gasUsed,
    'senderDelta', delta, rec.ok ? 'PASS' : 'FAIL');
}

// Final-state reads at the recorded final block (historical, reproducible
// after judging even if the vault is later exited).
const fb = results.finalState.block;
const finalState = {
  block: fb,
  lockedBalanceWei: await callUint(results.registry, '0x59355736', results.sponsor, fb),
  registryCapWei: await callUint(results.registry, '0xf96f3820', results.sponsor, fb),
  budgetAWei: await callUint(results.sponsor, '0x54a2b939', results.senderA, fb),
  budgetBWei: await callUint(results.sponsor, '0x54a2b939', results.senderB, fb),
};
finalState.ok =
  finalState.lockedBalanceWei === results.summary.lockedAfterWei &&
  finalState.lockedBalanceWei === results.finalState.lockedWei &&
  finalState.registryCapWei === results.summary.registryCapWei &&
  finalState.budgetAWei === '0' && finalState.budgetBWei === '0';
console.log('finalState', JSON.stringify(finalState));

const landed = cases.filter((c) => c.verdict !== 'REJECTED_NOT_LANDED');
const rejected = cases.filter((c) => c.verdict === 'REJECTED_NOT_LANDED');
const sponsored = landed.filter((c) => c.kind === 'sponsored');
const ok = chainId === results.chainId && cases.length === 20 &&
  landed.length === 18 && rejected.length === 2 && cases.every((c) => c.ok) &&
  sponsored.length === 5 &&
  sponsored.every((c) => c.type === '0x53' && c.senderBalanceDeltaReceiptBlockWei === '0') &&
  finalState.ok;
const out = {
  verifiedAtUtc: new Date().toISOString(),
  rpc: RPC,
  chainId,
  attempts: cases.length,
  broadcasts: landed.length,
  rejectedNotLanded: rejected.length,
  sponsored: sponsored.length,
  allOk: ok,
  cases,
  finalState,
};
const outPath = process.argv[2] || join(here, 'verification.json');
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
console.log('INDEPENDENT_VERIFY', ok ? 'PASS' : 'FAIL',
  `(${landed.filter((c) => c.ok).length}/18 landed receipts, ` +
  `${rejected.filter((c) => c.ok).length}/2 rejected-not-landed confirmed, ` +
  `finalState ${finalState.ok ? 'PASS' : 'FAIL'})`);
process.exit(ok ? 0 : 1);
