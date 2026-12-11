// Execute ONE planned ChallengeSponsor 0x53 tx (A run(0) boundary OR B run(1) control).
// Own code; no starter-kit code. Key read from local cohort env file at signing moment only,
// never printed/logged/written. Derived address must match expected wallet or abort.
// Usage: KEY_FILE=~/workspace/user/files/cohort_50_0_uwym.env node execute-sponsored.mjs A-run0|B-run1 out.json
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const require = createRequire(new URL('../../../sdk/package.json', import.meta.url));
const { encodeFunctionData, decodeFunctionResult, keccak256, toRlp, parseSignature } = require('viem');
const { privateKeyToAccount } = require('viem/accounts');

const RPC = 'https://atlantic.dplabs-internal.com';
const CS = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const GAS_LIMIT = 150000n, MAX_FEE = 1000000000n, TIP = 0n; // reserve 0.00015 PROS
const PLANS = {
  'A-run0': { keyVar: 'PRIVATE_KEY_A', expected: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54', runArg: 0, expectStatus: '0x0' },
  'B-run1': { keyVar: 'PRIVATE_KEY_B', expected: '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF', runArg: 1, expectStatus: '0x1' },
};
const plan = PLANS[process.argv[2]];
if (!plan) { console.error('usage: A-run0|B-run1'); process.exit(2); }
const reserve = GAS_LIMIT * MAX_FEE;
if (reserve > 1000000000000000n) { console.error('HARD STOP reserve >0.001 PROS'); process.exit(3); }

let id = 0;
async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ' ' + JSON.stringify(j.error));
  return j.result;
}
const abi = [
  { type:'function', name:'remainingBudgetWei', stateMutability:'view', inputs:[{type:'address'}], outputs:[{type:'uint256'}] },
  { type:'function', name:'paused', stateMutability:'view', inputs:[], outputs:[{type:'bool'}] },
  { type:'function', name:'checkPayment', stateMutability:'view',
    inputs:[{ type:'tuple', components:[
      {name:'chainId',type:'uint256'},{name:'sender',type:'address'},{name:'nonce',type:'uint64'},
      {name:'gasLimit',type:'uint64'},{name:'maxFeePerGas',type:'uint256'},
      {name:'effectivePriorityFeePerGas',type:'uint256'},
      {name:'calls',type:'tuple[]',components:[{name:'to',type:'address'},{name:'value',type:'uint256'},{name:'data',type:'bytes'}]},
      {name:'payerData',type:'bytes'} ]}],
    outputs:[{name:'decision',type:'uint8'},{name:'reserveWei',type:'uint256'},{name:'remainingWei',type:'uint256'}] },
  { type:'function', name:'run', stateMutability:'pure', inputs:[{type:'uint256'}], outputs:[{type:'uint256'}] },
];
async function call(fn, args, tag) {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  const raw = await rpc('eth_call', [{ to: CS, data }, tag]);
  return decodeFunctionResult({ abi, functionName: fn, data: raw });
}
const hexTag = n => '0x' + n.toString(16);
async function snapshot(addr, tag) {
  return { blockTag: tag,
    balanceWei: BigInt(await rpc('eth_getBalance', [addr, tag])).toString(),
    nonce: Number(BigInt(await rpc('eth_getTransactionCount', [addr, tag]))),
    remainingBudgetWei: (await call('remainingBudgetWei', [addr], tag)).toString() };
}
const out = { plan: process.argv[2], recordedAtUtc: new Date().toISOString(), rpc: RPC,
  challengeSponsor: CS, referenceApp: APP, sender: plan.expected, runArg: plan.runArg,
  gasLimit: GAS_LIMIT.toString(), maxFeePerGasWei: MAX_FEE.toString(), maxPriorityFeePerGasWei: '0',
  reserveWei: reserve.toString(), expectStatus: plan.expectStatus };

const chainId = Number(BigInt(await rpc('eth_chainId')));
out.chainId = chainId;
if (chainId !== 688689) throw new Error('chainId mismatch ' + chainId);
const preBlock = Number(BigInt(await rpc('eth_blockNumber')));
out.preBlock = preBlock;
out.before = await snapshot(plan.expected, hexTag(preBlock));
if (await call('paused', [], hexTag(preBlock))) throw new Error('sponsor paused — abort');
const runData = encodeFunctionData({ abi, functionName: 'run', args: [BigInt(plan.runArg)] });
const ctx = { chainId: 688689n, sender: plan.expected, nonce: BigInt(out.before.nonce),
  gasLimit: GAS_LIMIT, maxFeePerGas: MAX_FEE, effectivePriorityFeePerGas: 0n,
  calls: [{ to: APP, value: 0n, data: runData }], payerData: '0x' };
const chk = await call('checkPayment', [ctx], hexTag(preBlock));
out.checkPaymentPre = { decision: Number(chk[0]), reserveWei: chk[1].toString(), remainingWei: chk[2].toString() };
if (Number(chk[0]) !== 0) throw new Error('checkPayment not Approved: ' + chk[0] + ' — abort, no broadcast');
if (chk[1] !== reserve) throw new Error('reserve mismatch — abort');

// --- signing moment: read key, verify address, sign, discard ---
const keyFile = process.env.KEY_FILE;
if (!keyFile) throw new Error('KEY_FILE env not set');
let key = null;
for (const line of readFileSync(keyFile, 'utf8').split('\n')) {
  const m = line.match(new RegExp('^' + plan.keyVar + '=(0x[0-9a-fA-F]{64})\\s*$'));
  if (m) key = m[1];
}
if (!key) throw new Error(plan.keyVar + ' not found in key file');
const account = privateKeyToAccount(key);
if (account.address.toLowerCase() !== plan.expected.toLowerCase()) { key = null; throw new Error('derived address mismatch — abort'); }
out.derivedAddressMatches = true;
const enc = x => typeof x === 'bigint' ? (x === 0n ? '0x' : '0x' + x.toString(16)) : x;
const unsigned = [688689n, BigInt(out.before.nonce), TIP, MAX_FEE, GAS_LIMIT, APP, 0n, runData, [], CS, '0x'].map(enc);
const sighash = keccak256('0x53' + toRlp(unsigned).slice(2));
const sigHex = await account.sign({ hash: sighash });
key = null;
const sig = parseSignature(sigHex);
const signed = [...unsigned, enc(BigInt(sig.yParity)), sig.r, sig.s];
const rawTx = '0x53' + toRlp(signed).slice(2);
out.txHashLocal = keccak256(rawTx);
out.nonce = out.before.nonce;
out.broadcastAtUtc = new Date().toISOString();
const hash = await rpc('eth_sendRawTransaction', [rawTx]);
out.txHash = hash;
console.log('broadcast', hash, 'localHashMatch', hash === out.txHashLocal);
// poll receipt (no retry / no rebroadcast)
let receipt = null;
for (let i = 0; i < 60 && !receipt; i++) {
  receipt = await rpc('eth_getTransactionReceipt', [hash]).catch(() => null);
  if (!receipt) await new Promise(r => setTimeout(r, 2000));
}
if (!receipt) { out.receipt = null; out.note = 'no receipt within 120s — inconclusive, NOT retried';
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2)); process.exit(4); }
out.receipt = receipt;
out.tx = await rpc('eth_getTransactionByHash', [hash]);
const rb = Number(BigInt(receipt.blockNumber));
out.receiptBlock = rb;
try { out.beforeReceiptBlock = await snapshot(plan.expected, hexTag(rb - 1)); } catch (e) { out.beforeReceiptBlock = { error: String(e.message) }; }
out.after = await snapshot(plan.expected, hexTag(rb));
out.latestBlock = Number(BigInt(await rpc('eth_blockNumber')));
out.afterLatest = await snapshot(plan.expected, hexTag(out.latestBlock));
out.gasUsed = BigInt(receipt.gasUsed).toString();
out.effectiveGasPriceWei = receipt.effectiveGasPrice ? BigInt(receipt.effectiveGasPrice).toString() : null;
out.feeWei = out.effectiveGasPriceWei ? (BigInt(receipt.gasUsed) * BigInt(out.effectiveGasPriceWei)).toString() : null;
out.quotaDeltaWei = (BigInt(out.before.remainingBudgetWei) - BigInt(out.after.remainingBudgetWei)).toString();
out.senderBalanceDeltaWei = (BigInt(out.after.balanceWei) - BigInt(out.before.balanceWei)).toString();
out.statusMatchesExpectation = receipt.status === plan.expectStatus;
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ txHash: hash, status: receipt.status, block: rb, gasUsed: out.gasUsed,
  effectiveGasPriceWei: out.effectiveGasPriceWei, feeWei: out.feeWei, quotaDeltaWei: out.quotaDeltaWei,
  senderBalanceDeltaWei: out.senderBalanceDeltaWei, before: out.before, after: out.after,
  logs: receipt.logs.length, statusMatchesExpectation: out.statusMatchesExpectation }, null, 2));
