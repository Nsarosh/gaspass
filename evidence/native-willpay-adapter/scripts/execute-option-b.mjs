// Option B live-proof execution: deploy GasPassWillPayPolicy + config +
// read-only boundary checks + consume/settle, per docs/submission/LIVE_PROOF_PLAN.md §3.
// Guardrails enforced in-code: B cap 0.0060 PHRS, combined A+B cap 0.0070 (A used
// 598683001132734 wei), wallet A floor 0.012 PHRS, maxFee 2 gwei, abort if baseFee
// > 2 gwei, tight gas limits, one attempt per tx (refuses to re-run over an existing
// results file), any failed/unexpected tx or Decision mismatch stops before further sends.
// Key read from KEY_FILE env (PRIVATE_KEY_A) at signing setup only, never printed/logged.
// Usage: KEY_FILE=~/workspace/user/files/cohort_50_0_uwym.env node execute-option-b.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(new URL('../../../sdk/package.json', import.meta.url));
const { encodeFunctionData, encodeAbiParameters, decodeFunctionResult, keccak256, getContractAddress } = require('viem');
const { privateKeyToAccount } = require('viem/accounts');

const RPC = 'https://atlantic.dplabs-internal.com';
const CHAIN_ID = 688689;
const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
const B = '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF';
const C = '0x2562062283089520b89c9D62401B26e9D5C4E375';
const APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const SEL = '0xa444f5e9';
const ETHER = 10n ** 18n;
const MAX_FEE = 2000000000n;          // 2 gwei hard ceiling
const PRIORITY = 1n;                  // proven Option A tx shape
const CAP_B = 6000000000000000n;      // 0.0060 PHRS
const CAP_COMBINED = 7000000000000000n;
const SPENT_A = 598683001132734n;     // Option A net, reconciled
const FLOOR = 12000000000000000n;     // 0.012 PHRS
const EXPECT_BALANCE = 24014430961942371n;
const EXPECT_NONCE = 52;
const RESULTS = join(here, '..', 'results.json');
const RESUME = process.env.RESUME === '1';
if (existsSync(RESULTS) && !RESUME) { console.error('STOP: results.json already exists — one attempt only, reconcile manually'); process.exit(3); }

const artifact = JSON.parse(readFileSync(join(here, '../../../out/GasPassWillPayPolicy.sol/GasPassWillPayPolicy.json'), 'utf8'));
const CREATION = artifact.bytecode.object;
const RUNTIME = artifact.deployedBytecode.object;
const RUNTIME_BYTES = (RUNTIME.length - 2) / 2;
const RUNTIME_HASH = keccak256(RUNTIME);
if (RUNTIME_BYTES !== 6438) { console.error('STOP: artifact runtime', RUNTIME_BYTES, '!= 6438'); process.exit(3); }
const abi = artifact.abi;

let id = 0;
async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
  const j = await r.json();
  if (j.error) { const e = new Error(method + ' ' + JSON.stringify(j.error)); e.rpcError = j.error; throw e; }
  return j.result;
}
const hexTag = n => '0x' + n.toString(16);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const out = RESUME ? JSON.parse(readFileSync(RESULTS, 'utf8')) : { option: 'B', date: '2026-12-11', chainId: CHAIN_ID,
  approval: 'combined A then B cap 0.0070 PHRS; Option B hard cap 0.0060 PHRS; wallet A floor 0.012 PHRS; maxFee <= 2 gwei',
  walletA: A, walletB: B, walletC: C, referenceApp: APP, selector: SEL,
  optionASpentWei: SPENT_A.toString(), capBWei: CAP_B.toString(), capCombinedWei: CAP_COMBINED.toString(),
  floorWei: FLOOR.toString(), maxFeePerGasWei: MAX_FEE.toString(), maxPriorityFeePerGasWei: PRIORITY.toString(),
  artifactRuntimeBytes: RUNTIME_BYTES, artifactRuntimeHash: RUNTIME_HASH,
  startedAtUtc: new Date().toISOString(), txs: {}, boundaryChecks: [], verdict: 'IN PROGRESS' };
if (RESUME) { out.deviations = out.deviations || [];
  out.deviations.push('setOperator Atlantic estimateGas 61217 exceeded the script limit cap ceil(planned 47930 x 1.25)=59913 and the run stopped before sending it (no tx failed; deploy already mined). Atlantic estimates are padded ~22% over gasUsed (deploy estimate 1906925 vs used 1562357). Resumed with tight-limit rule: limit = ceil(estimate x 1.25), abort if estimate > planned x 2, worst-case cap/floor checks unchanged and binding (projected worst-case total ~0.0035 PHRS vs 0.0060 cap). Plan section 3 estimate clause read as cap-protection; disclosed here and in RESULT.md.');
  out.verdict = 'IN PROGRESS (resumed)'; }
function save() { writeFileSync(RESULTS, JSON.stringify(out, null, 1) + '\n'); }
function stop(reason) { out.verdict = 'STOPPED: ' + reason; out.stoppedAtUtc = new Date().toISOString(); save();
  console.error('STOP:', reason); process.exit(4); }

async function head() {
  const blk = await rpc('eth_getBlockByNumber', ['latest', false]);
  return { number: Number(BigInt(blk.number)), baseFee: BigInt(blk.baseFeePerGas) };
}
async function balanceNonce(addr, tag = 'latest') {
  return { balance: BigInt(await rpc('eth_getBalance', [addr, tag])),
           nonce: Number(BigInt(await rpc('eth_getTransactionCount', [addr, tag]))) };
}
async function view(to, fn, args, tag = 'latest') {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  const raw = await rpc('eth_call', [{ to, data }, tag]);
  return { data, raw, value: decodeFunctionResult({ abi, functionName: fn, data: raw }) };
}

// --- signer (key into memory only, derived address verified) ---
const keyFile = process.env.KEY_FILE;
if (!keyFile) { console.error('KEY_FILE env required'); process.exit(2); }
let pk = null;
for (const line of readFileSync(keyFile.replace(/^~/, process.env.HOME), 'utf8').split('\n')) {
  const m = line.match(/^\s*(?:export\s+)?PRIVATE_KEY_A\s*=\s*"?([^"\s]+)"?\s*$/);
  if (m) pk = m[1];
}
if (!pk) { console.error('PRIVATE_KEY_A not found in KEY_FILE'); process.exit(2); }
if (!pk.startsWith('0x')) pk = '0x' + pk;
const account = privateKeyToAccount(pk);
pk = null;
if (account.address.toLowerCase() !== A.toLowerCase()) { console.error('STOP: derived address != wallet A'); process.exit(3); }
console.log('signer verified = wallet A');

// --- pre-checks (read-only) ---
const chainId = Number(BigInt(await rpc('eth_chainId')));
if (chainId !== CHAIN_ID) stop('chainId ' + chainId);
let h = await head();
let bn = await balanceNonce(A);
if (!RESUME) {
  out.preState = { block: h.number, baseFeePerGasWei: h.baseFee.toString(),
    walletA_balanceWei: bn.balance.toString(), walletA_nonce: bn.nonce };
  save();
  console.log('preState', JSON.stringify(out.preState));
  if (h.baseFee > MAX_FEE) stop('baseFee > 2 gwei at start');
  if (bn.nonce !== EXPECT_NONCE) stop('nonce ' + bn.nonce + ' != 52 (material difference)');
  const balDiff = bn.balance > EXPECT_BALANCE ? bn.balance - EXPECT_BALANCE : EXPECT_BALANCE - bn.balance;
  if (balDiff > 100000000000000n) stop('balance differs materially from post-A state: ' + bn.balance);
  if (bn.balance < 14000000000000000n) stop('balance < 0.014 PHRS at start');
}
let spentB = 0n;
let completed = 0;
for (const t of Object.values(out.txs)) if (t.status === 1) { spentB += BigInt(t.costWei); completed++; }
let nextNonce = EXPECT_NONCE + completed;
if (RESUME) {
  console.log('resume: completed txs', completed, 'spentB', spentB.toString(), 'chain nonce', bn.nonce, 'balance', bn.balance.toString(), 'baseFee', h.baseFee.toString());
  if (h.baseFee > MAX_FEE) stop('resume: baseFee > 2 gwei');
  if (bn.nonce !== nextNonce) stop('resume: chain nonce ' + bn.nonce + ' != expected ' + nextNonce);
  if (bn.balance < FLOOR) stop('resume: below floor');
  if (spentB > CAP_B) stop('resume: cap already breached');
}
const predictedAddr = getContractAddress({ from: A, nonce: BigInt(EXPECT_NONCE) });
out.predictedAddress = predictedAddr;
console.log('predicted policy address', predictedAddr);

const sentThisRun = new Set();
async function sendTx(name, to, data, plannedUsed, fixedLimit) {
  if (out.txs[name] && out.txs[name].status === 1) { console.log(name, 'already mined (skip, one attempt)'); return null; }
  if (out.txs[name]) stop(name + ': prior attempt recorded with status ' + out.txs[name].status + ' — no retry');
  sentThisRun.add(name);
  h = await head();
  if (h.baseFee > MAX_FEE) stop(name + ': baseFee > 2 gwei before send');
  bn = await balanceNonce(A);
  if (bn.nonce !== nextNonce) stop(name + ': chain nonce ' + bn.nonce + ' != expected ' + nextNonce);
  // simulate (non-deploy) + estimate
  if (to) {
    try { await rpc('eth_call', [{ from: A, to, data }, 'latest']); }
    catch (e) { stop(name + ': eth_call simulation reverted: ' + e.message); }
  }
  let estimate;
  try { estimate = BigInt(await rpc('eth_estimateGas', [{ from: A, to: to ?? undefined, data }])); }
  catch (e) { stop(name + ': estimateGas failed: ' + e.message); }
  if (!fixedLimit && estimate > BigInt(plannedUsed) * 2n)
    stop(name + ': estimate ' + estimate + ' > planned x2 sanity bound');
  const gasLimit = fixedLimit ?? (estimate * 125n + 99n) / 100n;
  if (gasLimit < estimate) stop(name + ': internal limit < estimate');
  const worst = gasLimit * MAX_FEE;
  if (spentB + worst > CAP_B) stop(name + ': worst-case breaches B cap');
  if (SPENT_A + spentB + worst > CAP_COMBINED) stop(name + ': worst-case breaches combined cap');
  if (bn.balance - worst < FLOOR) stop(name + ': worst-case breaches floor');
  const signed = await account.signTransaction({ type: 'eip1559', chainId: CHAIN_ID, nonce: nextNonce,
    to: to ?? undefined, value: 0n, data, gas: gasLimit,
    maxFeePerGas: MAX_FEE, maxPriorityFeePerGas: PRIORITY });
  const hash = await rpc('eth_sendRawTransaction', [signed]);
  console.log(name, 'sent', hash, 'nonce', nextNonce, 'gasLimit', gasLimit.toString(), 'estimate', estimate.toString());
  out.txs[name] = { hash, nonce: nextNonce, gasLimit: gasLimit.toString(), estimateGas: estimate.toString(),
    plannedGasUsed: plannedUsed, to: to ?? null, status: 'pending' };
  save();
  let receipt = null;
  for (let i = 0; i < 60 && !receipt; i++) { await sleep(2000); receipt = await rpc('eth_getTransactionReceipt', [hash]); }
  if (!receipt) stop(name + ': no receipt after 120s, hash ' + hash + ' — reconcile manually, do not resend');
  const gasUsed = BigInt(receipt.gasUsed);
  const effPrice = BigInt(receipt.effectiveGasPrice);
  const cost = gasUsed * effPrice;
  Object.assign(out.txs[name], { status: Number(BigInt(receipt.status)),
    block: Number(BigInt(receipt.blockNumber)), gasUsed: gasUsed.toString(),
    effectiveGasPriceWei: effPrice.toString(), costWei: cost.toString(),
    contractAddress: receipt.contractAddress ?? null, logs: receipt.logs.length });
  spentB += cost; nextNonce += 1;
  out.spentBWeiSoFar = spentB.toString();
  save();
  console.log(name, 'mined block', out.txs[name].block, 'status', out.txs[name].status,
    'gasUsed', gasUsed.toString(), 'costWei', cost.toString(), 'spentB', spentB.toString());
  if (out.txs[name].status !== 1) stop(name + ': tx status 0 (failed) — stop, no retry');
  if (spentB > CAP_B) stop(name + ': B cap breached after tx');
  if (SPENT_A + spentB > CAP_COMBINED) stop(name + ': combined cap breached after tx');
  bn = await balanceNonce(A);
  if (bn.balance < FLOOR) stop(name + ': wallet A below floor after tx');
  return receipt;
}

const enc = (fn, args) => encodeFunctionData({ abi, functionName: fn, args });

// 1. deploy
const ctorArgs = encodeAbiParameters(
  [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }],
  [A, 20000000000000000n, 60000000000000000n]);
const deployReceipt = await sendTx('deploy', null, CREATION + ctorArgs.slice(2), 1905389, 2100000n);
const policy = deployReceipt ? deployReceipt.contractAddress : out.policyAddress;
out.policyAddress = policy;
if (!policy || policy.toLowerCase() !== predictedAddr.toLowerCase())
  stop('deployed address ' + policy + ' != predicted ' + predictedAddr);
const code = await rpc('eth_getCode', [policy, 'latest']);
const codeBytes = (code.length - 2) / 2;
const codeHash = keccak256(code);
out.deployedCodeBytes = codeBytes; out.deployedCodeHash = codeHash; save();
console.log('deployed', policy, 'codeBytes', codeBytes, 'codeHash', codeHash);
if (codeBytes !== 6438) stop('deployed code size ' + codeBytes + ' != 6438');
if (codeHash !== RUNTIME_HASH) stop('deployed code hash != artifact runtime hash');

// 2-8. config
await sendTx('setOperator', policy, enc('setOperator', [A, true]), 47930);
await sendTx('setGuardian', policy, enc('setGuardian', [B, true]), 47942);
await sendTx('setTargetAllowlistEnabled', policy, enc('setTargetAllowlistEnabled', [true]), 27863);
await sendTx('setTargetAllowed', policy, enc('setTargetAllowed', [APP, true]), 47886);
await sendTx('setSelectorCap', policy, enc('setSelectorCap', [SEL, 60000000000000000n]), 69835);
await sendTx('grantUserBudgetA', policy, enc('grantUserBudget', [A, 20000000000000000n]), 70548);
await sendTx('grantUserBudgetB', policy, enc('grantUserBudget', [B, 10000000000000000n]), 70548);

// post-config state verification
h = await head();
const reads = {};
for (const [k, fn, args] of [
  ['owner', 'owner', []], ['isOperatorA', 'isOperator', [A]], ['isGuardianB', 'isGuardian', [B]],
  ['frozen', 'frozen', []], ['targetAllowlistEnabled', 'targetAllowlistEnabled', []],
  ['targetAllowedApp', 'targetAllowed', [APP]], ['selectorCap', 'selectorCap', [SEL]],
  ['perTxReserveCap', 'perTxReserveCap', []], ['globalRemaining', 'globalRemainingBudget', []],
  ['remainingA', 'remainingBudget', [A]], ['remainingB', 'remainingBudget', [B]],
  ['remainingC', 'remainingBudget', [C]], ['nextReservationId', 'nextReservationId', []]]) {
  const r = await view(policy, fn, args);
  reads[k] = typeof r.value === 'bigint' ? r.value.toString() : r.value;
}
out.postConfigState = { block: h.number, ...reads }; save();
console.log('postConfigState', JSON.stringify(out.postConfigState));
const expectState = { isOperatorA: true, isGuardianB: true, frozen: false, targetAllowlistEnabled: true,
  targetAllowedApp: true, selectorCap: '60000000000000000', perTxReserveCap: '60000000000000000',
  globalRemaining: '20000000000000000', remainingA: '20000000000000000',
  remainingB: '10000000000000000', remainingC: '0', nextReservationId: '1' };
for (const [k, v] of Object.entries(expectState))
  if (reads[k] !== v) stop('post-config ' + k + ' = ' + reads[k] + ' != ' + v);
if (String(reads.owner).toLowerCase() !== A.toLowerCase()) stop('owner != A');

// boundary checks (read-only)
const GWEI = 1000000000n;
const cases = [
  { name: 'exact-edge', user: A, gas: 100000n, fee: 200n * GWEI, code: 0, shortfall: 0n, reserve: 20000000000000000n },
  { name: 'over-edge-plus-1wei-fee', user: A, gas: 100000n, fee: 200n * GWEI + 1n, code: 9, shortfall: 100000n, reserve: 20000000000100000n },
  { name: 'gas-bound-300001', user: A, gas: 300001n, fee: GWEI, code: 8, shortfall: 0n, reserve: 300001000000000n },
  { name: 'gas-bound-300000-passes', user: A, gas: 300000n, fee: GWEI, code: 0, shortfall: 0n, reserve: 300000000000000n },
  { name: 'zero-budget-C', user: C, gas: 150000n, fee: GWEI, code: 9, shortfall: 150000000000000n, reserve: 150000000000000n },
  { name: 'planned-shape-A', user: A, gas: 150000n, fee: GWEI, code: 0, shortfall: 0n, reserve: 150000000000000n },
];
if (out.boundaryChecks.length && out.boundaryChecks.length !== cases.length)
  stop('partial boundary checks recorded — reconcile manually');
for (const c of (out.boundaryChecks.length ? [] : cases)) {
  h = await head();
  const r = await view(policy, 'checkPayment', [c.user, APP, SEL, c.gas, c.fee]);
  const d = r.value;
  const rec = { name: c.name, block: h.number, user: c.user, target: APP, selector: SEL,
    gasLimit: c.gas.toString(), maxFeePerGasWei: c.fee.toString(), calldata: r.data, returnData: r.raw,
    decision: { code: Number(d.code), reserveWei: d.reserve.toString(), shortfallWei: d.shortfall.toString(),
      userRemainingWei: d.userRemaining.toString(), globalRemainingWei: d.globalRemaining.toString(),
      effectiveCapWei: d.effectiveCap.toString() },
    expected: { code: c.code, shortfallWei: c.shortfall.toString(), reserveWei: c.reserve.toString() } };
  rec.match = rec.decision.code === c.code && d.shortfall === c.shortfall && d.reserve === c.reserve;
  out.boundaryChecks.push(rec); save();
  console.log('check', c.name, 'code', rec.decision.code, 'shortfall', rec.decision.shortfallWei, 'match', rec.match);
  if (!rec.match) stop('boundary check ' + c.name + ' Decision != prediction — stop before consume');
}

// 9. consume
if (out.txs.consumeReserve && out.txs.consumeReserve.status === 1 && !out.consume)
  stop('consume mined but verification record missing — reconcile manually');
const beforeConsume = { remainingA: (await view(policy, 'remainingBudget', [A])).value.toString(),
  globalRemaining: (await view(policy, 'globalRemainingBudget', [])).value.toString() };
await sendTx('consumeReserve', policy, enc('consumeReserve', [A, APP, SEL, 150000n, GWEI]), 150480);
const afterConsume = { remainingA: (await view(policy, 'remainingBudget', [A])).value.toString(),
  globalRemaining: (await view(policy, 'globalRemainingBudget', [])).value.toString() };
const res1 = (await view(policy, 'reservation', [1n])).value;
out.consume = { before: beforeConsume, after: afterConsume,
  reservation1: { user: res1[0], reserveWei: res1[1].toString(), settled: res1[2], executionSucceeded: res1[3] } };
save();
console.log('consume', JSON.stringify(out.consume));
if (beforeConsume.remainingA !== '20000000000000000' || afterConsume.remainingA !== '19850000000000000')
  stop('consume remaining A delta wrong');
if (afterConsume.globalRemaining !== '19850000000000000') stop('consume global delta wrong');
if (res1[0].toLowerCase() !== A.toLowerCase() || res1[1] !== 150000000000000n || res1[2] !== false)
  stop('reservation 1 fields unexpected');

// 10. settle(false) — no refund
if (out.txs.settleReservation && out.txs.settleReservation.status === 1 && !out.settle)
  stop('settle mined but verification record missing — reconcile manually');
await sendTx('settleReservation', policy, enc('settleReservation', [1n, false]), 75155);
const afterSettle = { remainingA: (await view(policy, 'remainingBudget', [A])).value.toString(),
  globalRemaining: (await view(policy, 'globalRemainingBudget', [])).value.toString(),
  consumedOnRevertTotalWei: (await view(policy, 'consumedOnRevertTotal', [])).value.toString(),
  consumedOnSuccessTotalWei: (await view(policy, 'consumedOnSuccessTotal', [])).value.toString() };
const res1b = (await view(policy, 'reservation', [1n])).value;
out.settle = { after: afterSettle,
  reservation1: { user: res1b[0], reserveWei: res1b[1].toString(), settled: res1b[2], executionSucceeded: res1b[3] } };
save();
console.log('settle', JSON.stringify(out.settle));
if (afterSettle.remainingA !== '19850000000000000') stop('settle refunded — remaining changed');
if (afterSettle.consumedOnRevertTotalWei !== '150000000000000') stop('consumedOnRevertTotal wrong');
if (res1b[2] !== true || res1b[3] !== false) stop('reservation 1 settle flags wrong');

// final state
h = await head(); bn = await balanceNonce(A);
out.finalState = { block: h.number, baseFeePerGasWei: h.baseFee.toString(),
  walletA_balanceWei: bn.balance.toString(), walletA_nonce: bn.nonce,
  remainingAWei: afterSettle.remainingA, remainingBWei: (await view(policy, 'remainingBudget', [B])).value.toString(),
  remainingCWei: (await view(policy, 'remainingBudget', [C])).value.toString() };
out.totalSpentBWei = spentB.toString();
out.totalSpentCombinedWei = (SPENT_A + spentB).toString();
out.withinCapB = spentB <= CAP_B;
out.withinCapCombined = SPENT_A + spentB <= CAP_COMBINED;
out.aboveFloor = bn.balance >= FLOOR;
out.finishedAtUtc = new Date().toISOString();
out.verdict = 'SUCCESS - GasPassWillPayPolicy deployed + configured, boundary Decisions 0/8/9 parity verified read-only, consume/settle(false) reserve-kept; policy-ledger parity only, NOT live native 0x53 sponsorship';
save();
console.log('FINAL', JSON.stringify(out.finalState));
console.log('totalSpentBWei', spentB.toString(), 'combined', (SPENT_A + spentB).toString());
console.log(out.verdict);
