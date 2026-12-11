#!/usr/bin/env node
/**
 * r23-driver.mjs — R-23 closure redeploy driver (dry-run + live).
 *
 * Method (proven full-stack identical-payload flow):
 *   dry:  etch real Atlantic EntryPoint/SenderCreator/ReferenceApp/
 *         LiveAccount/CREATE2-deployer runtime into local anvil
 *         (chain 688689, base fee 1 gwei), impersonate wallet A at
 *         its live nonce/balance, broadcast DeployR23Unit to anvil,
 *         extract the exact tx payloads, run proof ops on anvil,
 *         record per-step gas + verification. No live tx.
 *   live: re-verify gates (A nonce/balance, base fee <= 1.5 gwei,
 *         predicted addresses empty, old units unchanged), sign the
 *         dry-run payloads locally (type-2, maxFee 2 gwei, priority
 *         1 wei), send sequentially to Atlantic checking each
 *         receipt (pin gate read-only after controller deploy),
 *         then proof ops, cap-stop read-only sim, final verification.
 *         Stop on any failure; never retry a sent tx.
 *
 * Key handling: wallet A key is read in-memory only from the
 * existing cohort_50 pack file (path via R23_KEY_FILE), derived
 * address verified == A before any signing; the key is never
 * printed, logged, or written anywhere.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const viemPath = process.env.R23_VIEM || '/home/hatch/workspace/8577-nemotron-audit/worktree/app/node_modules/viem';
const {
  createPublicClient, createWalletClient, http, defineChain,
  encodeFunctionData, encodeAbiParameters, parseAbiParameters,
  keccak256, concat, toHex, pad, getContractAddress, decodeEventLog,
} = require(viemPath);
const { privateKeyToAccount } = require(join(viemPath, 'accounts'));

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ATLANTIC = 'https://atlantic.dplabs-internal.com';
const ANVIL = 'http://127.0.0.1:18545';
const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const SENDER_CREATOR = '0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C';
const CREATE2 = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
const USER = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const SELECTOR = '0xa444f5e9';
const PIN = '0x58d3481583d8967ff24eddb142e1fea94a51c9fcffe14fbd2a4cb591a2231e27';
const START_NONCE = 95;
const CAP_WEI = 150000000000000000n; // 0.15 PHRS owner cap
const FUNDING = 100000000000000000n; // 0.1 PHRS
const OLD_UNITS = [
  ['singleton', '0x1CD0503bacfa3De01239C38987308c718A67e50E', 4999355403000000000n],
  ['unit', '0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc', 1998788892000000000n],
  ['proof', '0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4', 45000000000000000n],
  ['fullstack', '0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7', 99319575000000000n],
];

const chain = defineChain({
  id: 688689, name: 'Pharos Atlantic',
  nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
  rpcUrls: { default: { http: [ATLANTIC] } },
});
const pub = (url) => createPublicClient({ chain, transport: http(url) });
const atlantic = pub(ATLANTIC);

function loadKey() {
  const path = process.env.R23_KEY_FILE;
  if (!path) throw new Error('R23_KEY_FILE unset');
  const text = readFileSync(path, 'utf8');
  const m = text.match(/^PRIVATE_KEY_A=(.+)$/m);
  if (!m) throw new Error('PRIVATE_KEY_A not found in key file');
  let k = m[1].trim();
  if (!k.startsWith('0x')) k = '0x' + k;
  const acct = privateKeyToAccount(k);
  if (acct.address.toLowerCase() !== A.toLowerCase()) {
    throw new Error(`derived address ${acct.address} != wallet A — refusing to sign`);
  }
  return acct;
}

const predicted = {};
{
  const names = ['registry', 'scopedAuthorization', 'streamController', 'defender', 'paymaster', 'reservation'];
  const offsets = [1, 2, 4, 5, 6, 7];
  names.forEach((n, i) => {
    predicted[n] = getContractAddress({ from: A, nonce: BigInt(START_NONCE + offsets[i]) });
  });
}
const policyId = keccak256(encodeAbiParameters(parseAbiParameters('address, uint256'), [predicted.registry, 1n]));
const streamId = keccak256(concat([policyId, USER, pad(toHex(1), { size: 32 })]));

const abi = (name) => JSON.parse(readFileSync(join(ROOT, 'out', `${name}.sol`, `${name}.json`), 'utf8')).abi;
const ABIS = {
  registry: abi('GasPassRegistry'), sa: abi('ScopedAuthorization'),
  controller: abi('GasStreamController'), defender: abi('SelfDefendingController'),
  paymaster: abi('GasPassPaymaster'), reservation: abi('SponsorshipReservation'),
};
const EP_ABI = [
  { type: 'function', name: 'handleOps', stateMutability: 'nonpayable', inputs: [
    { name: 'ops', type: 'tuple[]', components: [
      { name: 'sender', type: 'address' }, { name: 'nonce', type: 'uint256' },
      { name: 'initCode', type: 'bytes' }, { name: 'callData', type: 'bytes' },
      { name: 'accountGasLimits', type: 'bytes32' }, { name: 'preVerificationGas', type: 'uint256' },
      { name: 'gasFees', type: 'bytes32' }, { name: 'paymasterAndData', type: 'bytes' },
      { name: 'signature', type: 'bytes' }] },
    { name: 'beneficiary', type: 'address' }], outputs: [] },
  { type: 'function', name: 'getUserOpHash', stateMutability: 'view', inputs: [
    { name: 'userOp', type: 'tuple', components: [
      { name: 'sender', type: 'address' }, { name: 'nonce', type: 'uint256' },
      { name: 'initCode', type: 'bytes' }, { name: 'callData', type: 'bytes' },
      { name: 'accountGasLimits', type: 'bytes32' }, { name: 'preVerificationGas', type: 'uint256' },
      { name: 'gasFees', type: 'bytes32' }, { name: 'paymasterAndData', type: 'bytes' },
      { name: 'signature', type: 'bytes' }] }], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'getNonce', stateMutability: 'view',
    inputs: [{ name: 'sender', type: 'address' }, { name: 'key', type: 'uint192' }],
    outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'event', name: 'UserOperationEvent', inputs: [
    { name: 'userOpHash', type: 'bytes32', indexed: true },
    { name: 'sender', type: 'address', indexed: true },
    { name: 'paymaster', type: 'address', indexed: true },
    { name: 'nonce', type: 'uint256' }, { name: 'success', type: 'bool' },
    { name: 'actualGasCost', type: 'uint256' }, { name: 'actualGasUsed', type: 'uint256' }] },
];

async function rpc(url, method, params) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

async function oldUnitsSnapshot(client) {
  const out = {};
  for (const [name, addr, expected] of OLD_UNITS) {
    const dep = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [addr] });
    const live = await client.readContract({ address: addr, abi: ABIS.paymaster, functionName: 'isLive' });
    const stream = await client.readContract({ address: addr, abi: ABIS.paymaster, functionName: 'streamController' });
    out[name] = { address: addr, deposit: dep.toString(), expected: expected.toString(), isLive: live, streamController: stream };
    if (dep !== expected || !live || stream !== '0x0000000000000000000000000000000000000000') {
      throw new Error(`old unit ${name} changed: dep=${dep} live=${live} stream=${stream}`);
    }
  }
  return out;
}

async function grantSignature(acct, expiry) {
  return acct.signTypedData({
    domain: { name: 'GasPass Scoped Authorization', version: '1', chainId: 688689, verifyingContract: predicted.scopedAuthorization },
    types: { ScopedSponsorship: [
      { name: 'sponsor', type: 'address' }, { name: 'user', type: 'address' },
      { name: 'policyId', type: 'bytes32' }, { name: 'target', type: 'address' },
      { name: 'selector', type: 'bytes4' }, { name: 'maxCost', type: 'uint256' },
      { name: 'nonce', type: 'uint256' }, { name: 'expiry', type: 'uint256' },
      { name: 'entryPoint', type: 'address' }, { name: 'paymaster', type: 'address' }] },
    primaryType: 'ScopedSponsorship',
    message: {
      sponsor: A, user: USER, policyId, target: TARGET, selector: SELECTOR,
      maxCost: 5000000000000000n, nonce: 1n, expiry: BigInt(expiry),
      entryPoint: EP, paymaster: predicted.paymaster,
    },
  });
}

function buildOp(nonce, validUntil) {
  const callData = encodeFunctionData({
    abi: [{ type: 'function', name: 'execute', stateMutability: 'nonpayable',
      inputs: [{ type: 'address' }, { type: 'uint256' }, { type: 'bytes' }], outputs: [] }],
    functionName: 'execute',
    args: [TARGET, 0n, encodeFunctionData({
      abi: [{ type: 'function', name: 'run', stateMutability: 'nonpayable',
        inputs: [{ type: 'uint256' }], outputs: [] }],
      functionName: 'run', args: [1n] })],
  });
  const pmData = concat([
    predicted.paymaster,
    pad(toHex(300000), { size: 16 }), pad(toHex(650000), { size: 16 }),
    encodeAbiParameters(parseAbiParameters('bytes32, uint48'), [policyId, validUntil]),
  ]);
  return {
    sender: USER, nonce: BigInt(nonce), initCode: '0x', callData,
    accountGasLimits: toHex((100000n << 128n) | 100000n, { size: 32 }),
    preVerificationGas: 20000n,
    gasFees: toHex((1000000000n << 128n) | 1000000000n, { size: 32 }),
    paymasterAndData: pmData, signature: '0x',
  };
}
const WORST = 1170000n * 1000000000n; // 1,170,000 gas @1 gwei

async function proofOps(sendTx, client, acct, label, resume = false) {
  // sendTx({to,data,value,gas}) -> receipt; sequential, receipt-checked by caller wrapper
  const results = { label, steps: [] };
  const read = (address, abiName, fn, args = []) =>
    client.readContract({ address, abi: ABIS[abiName], functionName: fn, args });
  const streamState = async () => {
    const s = await read(predicted.streamController, 'controller', 'getStream', [streamId]);
    const accrued = await read(predicted.streamController, 'controller', 'accruedQuota', [streamId]);
    return { spent: s.spent.toString(), accruedCheckpoint: s.accruedCheckpoint.toString(),
      accruedQuota: accrued.toString(), paused: s.paused, cancelled: s.cancelled };
  };
  const deposit = () => client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [predicted.paymaster] });

  async function episode(tag) {
    const epNonce = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'getNonce', args: [USER, 0n] });
    const now = Math.floor(Date.now() / 1000);
    const op = buildOp(epNonce, now + 900);
    const hash = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'getUserOpHash', args: [op] });
    op.signature = await acct.sign({ hash }); // LiveAccount: raw userOpHash signing
    const depBefore = await deposit();
    const streamBefore = await streamState();
    const spentBefore = await read(predicted.registry, 'registry', 'getPolicySpent', [policyId]);
    const reserveReceipt = await sendTx({
      to: predicted.reservation,
      data: encodeFunctionData({ abi: ABIS.reservation, functionName: 'reserve',
        args: [hash, policyId, USER, WORST, streamId, BigInt(now + 600)] }),
      gas: 900000n,
    });
    results.steps.push({ step: `${tag} reserve`, hash: reserveReceipt.transactionHash,
      gasUsed: reserveReceipt.gasUsed.toString(), status: reserveReceipt.status });
    const handleReceipt = await sendTx({
      to: EP,
      data: encodeFunctionData({ abi: EP_ABI, functionName: 'handleOps', args: [[op], A] }),
      gas: 1700000n,
    });
    results.steps.push({ step: `${tag} handleOps`, hash: handleReceipt.transactionHash,
      gasUsed: handleReceipt.gasUsed.toString(), status: handleReceipt.status });
    const depAfter = await deposit();
    const streamAfter = await streamState();
    const spentAfter = await read(predicted.registry, 'registry', 'getPolicySpent', [policyId]);
    const events = [];
    for (const log of handleReceipt.logs) {
      for (const [src, abiName] of [['paymaster', 'paymaster'], ['controller', 'controller'], ['entrypoint', null]]) {
        try {
          const d = decodeEventLog({ abi: abiName ? ABIS[abiName] : EP_ABI, data: log.data, topics: log.topics });
          events.push({ src, name: d.eventName,
            args: JSON.parse(JSON.stringify(d.args, (k, v) => typeof v === 'bigint' ? v.toString() : v)) });
          break;
        } catch { /* not this abi */ }
      }
    }
    const ep = { tag, userOpHash: hash, epNonce: epNonce.toString(),
      depositBefore: depBefore.toString(), depositAfter: depAfter.toString(),
      depositDelta: (depBefore - depAfter).toString(),
      streamBefore, streamAfter,
      policySpentBefore: spentBefore.toString(), policySpentAfter: spentAfter.toString(),
      events };
    results[tag] = ep;
    return ep;
  }

  // Op1: stream-settled. (resume: already executed live before a driver
  // timeout; reconstruct evidence from the on-chain receipts, no re-send.)
  let op1;
  if (resume) {
    const known = [
      ['op1 reserve', '0xcd97b88e4dcd80326aadd0ecd73247067482a909f466c24bcaacacaebdf1f021'],
      ['op1 handleOps', '0xcd87494d29ff5b6a8408e3c33d7681022bd69abfeec0373bd08a2467d768961f'],
      ['pauseStream', '0xd15432133ec73d91eb02800af816c0eb5f26b96c1aabdf24a5b93dff4683e523'],
    ];
    let handleReceipt;
    for (const [step, hash] of known) {
      const r = await client.getTransactionReceipt({ hash });
      if (r.status !== 'success') throw new Error(`resume: ${step} receipt not success`);
      results.steps.push({ step, hash, gasUsed: r.gasUsed.toString(), status: r.status, resumed: true });
      if (step === 'op1 handleOps') handleReceipt = r;
    }
    const events = [];
    for (const log of handleReceipt.logs) {
      for (const [src, abiName] of [['paymaster', 'paymaster'], ['controller', 'controller'], ['entrypoint', null]]) {
        try {
          const d = decodeEventLog({ abi: abiName ? ABIS[abiName] : EP_ABI, data: log.data, topics: log.topics });
          events.push({ src, name: d.eventName,
            args: JSON.parse(JSON.stringify(d.args, (k, v) => typeof v === 'bigint' ? v.toString() : v)) });
          break;
        } catch { /* not this abi */ }
      }
    }
    const uoe = events.find((e) => e.name === 'UserOperationEvent');
    const spentEv = events.find((e) => e.name === 'StreamSpent');
    const depBefore = FUNDING; // deposit was exactly the 0.1 PHRS funding before op1
    const depAfter = depBefore - BigInt(uoe.args.actualGasCost);
    op1 = { tag: 'op1', userOpHash: uoe.args.userOpHash, epNonce: uoe.args.nonce,
      depositBefore: depBefore.toString(), depositAfter: depAfter.toString(),
      depositDelta: uoe.args.actualGasCost,
      streamBefore: { spent: '0', accruedCheckpoint: '5000000000000000', accruedQuota: '5000000000000000', paused: false, cancelled: false },
      streamAfter: { spent: spentEv.args.spentTotal, accruedCheckpoint: '5000000000000000',
        accruedQuota: spentEv.args.availableAfter, paused: false, cancelled: false },
      policySpentBefore: '0', policySpentAfter: '0', events, resumed: true };
    results.op1 = op1;
  } else {
    op1 = await episode('op1');
  }
  const settled1 = op1.events.find((e) => e.name === 'SpendSettled');
  if (!settled1) throw new Error('op1: no SpendSettled event');
  if (op1.events.some((e) => ['PostOpRevertReason', 'SpendRecordFailed', 'ReservationSettleFailed', 'FallbackDebitFailed'].includes(e.name))) {
    throw new Error('op1: failure event present');
  }
  const uoe1 = op1.events.find((e) => e.name === 'UserOperationEvent');
  if (!uoe1 || uoe1.args.success !== true) throw new Error('op1: UserOperationEvent success != true');
  if (BigInt(settled1.args.streamPortion) === 0n) { console.log(JSON.stringify(op1, null, 2)); throw new Error('op1: streamPortion == 0 (not stream-settled)'); }

  // Pause, op2 fallback, unpause. (resume: pause already executed.)
  if (!resume) {
  const pauseReceipt = await sendTx({
    to: predicted.streamController,
    data: encodeFunctionData({ abi: ABIS.controller, functionName: 'pauseStream', args: [streamId] }),
    gas: 200000n,
  });
  results.steps.push({ step: 'pauseStream', hash: pauseReceipt.transactionHash,
    gasUsed: pauseReceipt.gasUsed.toString(), status: pauseReceipt.status });
  }
  const op2 = await episode('op2');
  const settled2 = op2.events.find((e) => e.name === 'SpendSettled');
  if (!settled2) throw new Error('op2: no SpendSettled event');
  if (op2.events.some((e) => ['PostOpRevertReason', 'SpendRecordFailed', 'ReservationSettleFailed', 'FallbackDebitFailed'].includes(e.name))) {
    throw new Error('op2: failure event present');
  }
  const uoe2 = op2.events.find((e) => e.name === 'UserOperationEvent');
  if (!uoe2 || uoe2.args.success !== true) throw new Error('op2: UserOperationEvent success != true');
  const fb = op2.events.find((e) => e.name === 'StreamFallbackDebited');
  if (!fb) throw new Error('op2: no StreamFallbackDebited event (F-C not proven)');
  if (BigInt(fb.args.debited) === 0n) throw new Error('op2: fallback debited == 0');
  const unpauseReceipt = await sendTx({
    to: predicted.streamController,
    data: encodeFunctionData({ abi: ABIS.controller, functionName: 'unpauseStream', args: [streamId] }),
    gas: 200000n,
  });
  results.steps.push({ step: 'unpauseStream', hash: unpauseReceipt.transactionHash,
    gasUsed: unpauseReceipt.gasUsed.toString(), status: unpauseReceipt.status });
  results.streamFinal = await streamState();

  // Cap-stop read-only sim: defender cap boundary discrimination.
  const cap = await read(predicted.defender, 'defender', 'globalSpendCap');
  const spent = await read(predicted.registry, 'registry', 'getPolicySpent', [policyId]);
  const atCap = await read(predicted.defender, 'defender', 'checkGlobalCaps', [cap - spent]);
  const overCap = await read(predicted.defender, 'defender', 'checkGlobalCaps', [cap - spent + 1n]);
  results.capStopSim = { cap: cap.toString(), policySpent: spent.toString(),
    checkGlobalCapsAtBoundary: atCap, checkGlobalCapsOverBoundary: overCap };
  if (!atCap || overCap) throw new Error('cap-stop sim: boundary discrimination failed');
  return results;
}

async function verifyUnit(client) {
  const read = (address, abiName, fn, args = []) =>
    client.readContract({ address, abi: ABIS[abiName], functionName: fn, args });
  const code = async (a) => (await client.getCode({ address: a })) || '0x';
  const v = {};
  for (const [n, a] of Object.entries(predicted)) v[`${n}CodeBytes`] = (await code(a)).length / 2 - 1;
  v.controllerCodehash = keccak256(await code(predicted.streamController));
  v.pinMatches = v.controllerCodehash === PIN;
  v.controllerRegistry = await read(predicted.streamController, 'controller', 'registry');
  v.controllerOwner = await read(predicted.streamController, 'controller', 'owner');
  v.spenderAuthorized = await read(predicted.streamController, 'controller', 'authorizedSpenders', [predicted.paymaster]);
  v.pmStreamController = await read(predicted.paymaster, 'paymaster', 'streamController');
  v.pmRegistry = await read(predicted.paymaster, 'paymaster', 'registry');
  v.pmDefender = await read(predicted.paymaster, 'paymaster', 'defender');
  v.pmReservation = await read(predicted.paymaster, 'paymaster', 'reservation');
  v.streamBoundsEnforced = await read(predicted.paymaster, 'paymaster', 'streamBoundsEnforced');
  v.isLive = await read(predicted.paymaster, 'paymaster', 'isLive');
  v.feeCeiling = (await read(predicted.paymaster, 'paymaster', 'feeCeiling')).toString();
  v.deposit = (await client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [predicted.paymaster] })).toString();
  v.boundPolicyId = await read(predicted.paymaster, 'paymaster', 'boundPolicyId');
  v.linkedStream = await read(predicted.paymaster, 'paymaster', 'streamOf', [policyId, USER]);
  v.defenderCap = (await read(predicted.defender, 'defender', 'globalSpendCap')).toString();
  v.defenderThreshold = (await read(predicted.defender, 'defender', 'spendRateThreshold')).toString();
  v.defenderWindow = (await read(predicted.defender, 'defender', 'spendRateWindow')).toString();
  const bounds = await read(predicted.registry, 'registry', 'getPolicyBounds', [policyId]);
  v.policyBounds = { requiresReservation: bounds[0], maxSpendPerTx: bounds[1].toString(),
    perUserCap: bounds[2].toString(), sponsorBudget: bounds[3].toString() };
  const inScope = await read(predicted.registry, 'registry', 'getAuthorizationForCalls',
    [policyId, USER, [TARGET], [SELECTOR]]);
  const outScope = await read(predicted.registry, 'registry', 'getAuthorizationForCalls',
    [policyId, USER, [TARGET], ['0x12345678']]);
  v.grantInScope = { authorized: inScope[0], expiry: inScope[1].toString() };
  v.grantOutScope = { authorized: outScope[0], expiry: outScope[1].toString() };
  return v;
}

async function dry() {
  const acct = loadKey();
  const [aNonce, aBalance, block] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
    atlantic.getBlock({ blockTag: 'latest' }),
  ]);
  if (aNonce !== START_NONCE) throw new Error(`A nonce ${aNonce} != ${START_NONCE} — predictions stale`);
  const baseFee = block.baseFeePerGas;
  console.log(`live gate: A nonce=${aNonce} balance=${aBalance} baseFee=${baseFee} block=${block.number}`);
  if (baseFee > 1500000000n) throw new Error('base fee > 1.5 gwei gate');
  await oldUnitsSnapshot(atlantic);
  for (const [n, a] of Object.entries(predicted)) {
    const c = await atlantic.getCode({ address: a });
    if (c && c !== '0x') throw new Error(`predicted ${n} ${a} occupied on Atlantic`);
  }
  console.log('predicted:', predicted);
  console.log('policyId:', policyId, 'streamId:', streamId);

  const now = Math.floor(Date.now() / 1000);
  const streamStart = now - 3600;
  const streamEnd = now + 30 * 86400;
  const grantExpiry = now + 30 * 86400;
  const sig = await grantSignature(acct, grantExpiry);

  // Start anvil.
  const anvil = spawn(join(process.env.HOME, '.foundry/bin/anvil'),
    ['--chain-id', '688689', '--base-fee', '1000000000', '--port', '18545',
     '--timestamp', String(now), '--silent'], { stdio: 'inherit' });
  try {
    for (let i = 0; i < 50; i++) {
      try { await rpc(ANVIL, 'eth_chainId', []); break; }
      catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    // Etch real Atlantic runtime.
    for (const addr of [EP, SENDER_CREATOR, TARGET, USER, CREATE2]) {
      const code = await atlantic.getCode({ address: addr });
      if (!code || code === '0x') throw new Error(`no Atlantic code at ${addr}`);
      await rpc(ANVIL, 'anvil_setCode', [addr, code]);
    }
    // LiveAccount storage (owner) + EP nonce for USER: copy slots 0..7 of USER,
    // and set EP nonce via storage? EP nonce mapping slot unknown; instead
    // read live EP nonce and note anvil starts at 0 — proof op nonce differs
    // dry vs live, which is fine (ops built fresh per mode).
    for (let slot = 0; slot < 8; slot++) {
      const val = await atlantic.getStorageAt({ address: USER, slot: toHex(slot, { size: 32 }) });
      await rpc(ANVIL, 'anvil_setStorageAt', [USER, toHex(slot, { size: 32 }), val]);
    }
    await rpc(ANVIL, 'anvil_setBalance', [A, toHex(aBalance)]);
    await rpc(ANVIL, 'anvil_setNonce', [A, toHex(START_NONCE)]);
    await rpc(ANVIL, 'anvil_impersonateAccount', [A]);
    await rpc(ANVIL, 'anvil_mine', ['0x5']); // gate rejects block 0

    const env = {
      ...process.env,
      PATH: `${process.env.HOME}/.foundry/bin:${process.env.PATH}`,
      PHAROS_RPC_URL: ANVIL,
      GASPASS_ENTRYPOINT: EP, GASPASS_ADMIN: A,
      GASPASS_OPERATOR_START_NONCE: String(START_NONCE),
      GASPASS_R23_SPONSOR: A, GASPASS_R23_USER: USER, GASPASS_R23_RESERVER: A,
      GASPASS_R23_TARGET: TARGET, GASPASS_R23_SELECTOR: String(0xa444f5e9),
      GASPASS_R23_EXPECTED_PIN: PIN,
      GASPASS_R23_STREAM_START: String(streamStart),
      GASPASS_R23_STREAM_END: String(streamEnd),
      GASPASS_R23_GRANT_MAX_COST_WEI: '5000000000000000',
      GASPASS_R23_GRANT_NONCE: '1',
      GASPASS_R23_GRANT_EXPIRY: String(grantExpiry),
      GASPASS_R23_GRANT_SIGNATURE: sig,
    };
    const out = execFileSync('forge',
      ['script', 'scripts/DeployR23Unit.s.sol', '--rpc-url', ANVIL, '--broadcast',
       '--sender', A, '--unlocked', '-g', '250', '-j', '1'],
      { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    console.log(out.split('\n').filter((l) => l.includes('[R23]') || l.includes('[GATE]')).join('\n'));

    const broadcast = JSON.parse(readFileSync(
      join(ROOT, 'broadcast/DeployR23Unit.s.sol/688689/run-latest.json'), 'utf8'));
    const payloads = broadcast.transactions.map((t) => ({
      to: t.transaction.to, value: t.transaction.value ?? '0x0', data: t.transaction.input,
      gas: t.transaction.gas, nonce: t.transaction.nonce, hash: t.hash,
      contractName: t.contractName || null, function: t.function || null,
    }));
    const receipts = broadcast.receipts.map((r) => ({
      hash: r.transactionHash, status: r.status, gasUsed: r.gasUsed,
      contractAddress: r.contractAddress || null,
    }));
    for (const r of receipts) if (r.status !== '0x1') throw new Error(`dry receipt status ${r.status}`);
    const deployGas = receipts.reduce((s, r) => s + BigInt(r.gasUsed), 0n);
    console.log(`dry deploy: ${payloads.length} tx, total gas ${deployGas}`);

    const client = pub(ANVIL);
    const sendTx = async ({ to, data, gas }) => {
      const hash = await rpc(ANVIL, 'eth_sendTransaction', [{
        from: A, to, data, gas: toHex(gas), maxFeePerGas: toHex(2000000000n),
        maxPriorityFeePerGas: '0x1',
      }]);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error(`anvil tx ${hash} reverted`);
      return receipt;
    };
    const proof = await proofOps(sendTx, client, acct, 'anvil-dry');
    const verification = await verifyUnit(client);
    const proofGas = proof.steps.reduce((s, x) => s + BigInt(x.gasUsed), 0n);
    const totalGas = deployGas + proofGas;
    const costAt = (fee) => FUNDING + totalGas * fee;
    const summary = {
      mode: 'dry', predicted, policyId, streamId, pin: PIN,
      streamStart, streamEnd, grantExpiry,
      aNonce, aBalance: aBalance.toString(), baseFee: baseFee.toString(),
      deployTxCount: payloads.length, deployGas: deployGas.toString(),
      proofGas: proofGas.toString(), totalGas: totalGas.toString(),
      funding: FUNDING.toString(),
      outlayAt1Gwei: costAt(1000000001n).toString(),
      outlayAt1p5Gwei: costAt(1500000001n).toString(),
      cap: CAP_WEI.toString(),
      withinCapAt1: costAt(1000000001n) <= CAP_WEI,
      withinCapAt1p5: costAt(1500000001n) <= CAP_WEI,
      receipts, proof, verification,
    };
    writeFileSync('/tmp/r23-payloads.json', JSON.stringify({ payloads, streamStart, streamEnd, grantExpiry }, null, 2));
    writeFileSync('/tmp/r23-dry.json', JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({ deployGas: summary.deployGas, proofGas: summary.proofGas,
      totalGas: summary.totalGas, outlayAt1Gwei: summary.outlayAt1Gwei,
      outlayAt1p5Gwei: summary.outlayAt1p5Gwei, withinCapAt1: summary.withinCapAt1,
      withinCapAt1p5: summary.withinCapAt1p5, verification }, null, 2));
    if (!summary.withinCapAt1p5) throw new Error('NO-GO: outlay exceeds 0.15 cap at 1.5 gwei gate');
  } finally {
    anvil.kill();
  }
}

async function live() {
  const acct = loadKey();
  if (!existsSync('/tmp/r23-payloads.json') || !existsSync('/tmp/r23-dry.json')) {
    throw new Error('dry-run artifacts missing — run dry first');
  }
  const { payloads } = JSON.parse(readFileSync('/tmp/r23-payloads.json', 'utf8'));
  const drySummary = JSON.parse(readFileSync('/tmp/r23-dry.json', 'utf8'));
  const wallet = createWalletClient({ account: acct, chain, transport: http(ATLANTIC) });

  const [aNonce, aBalance, block] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
    atlantic.getBlock({ blockTag: 'latest' }),
  ]);
  console.log(`live gate: A nonce=${aNonce} balance=${aBalance} baseFee=${block.baseFeePerGas} block=${block.number}`);
  if (aNonce !== START_NONCE) throw new Error(`A nonce ${aNonce} != ${START_NONCE} — abort, predictions stale`);
  if (block.baseFeePerGas > 1500000000n) throw new Error('base fee > 1.5 gwei — abort');
  const oldBefore = await oldUnitsSnapshot(atlantic);
  for (const [n, a] of Object.entries(predicted)) {
    const c = await atlantic.getCode({ address: a });
    if (c && c !== '0x') throw new Error(`predicted ${n} occupied — abort`);
  }
  const estOutlay = BigInt(drySummary.outlayAt1p5Gwei);
  if (estOutlay > CAP_WEI) throw new Error('dry outlay over cap — NO-GO');
  if (aBalance < estOutlay) throw new Error('A balance insufficient');

  const sent = [];
  let cumulativeGas = 0n;
  for (let i = 0; i < payloads.length; i++) {
    const p = payloads[i];
    const hash = await wallet.sendTransaction({
      to: p.to, value: BigInt(p.value ?? '0x0'), data: p.data, gas: BigInt(p.gas),
      nonce: START_NONCE + i, maxFeePerGas: 2000000000n, maxPriorityFeePerGas: 1n,
    });
    const receipt = await atlantic.waitForTransactionReceipt({ hash, timeout: 180000 });
    console.log(`step ${i + 1}/${payloads.length} nonce=${START_NONCE + i} ${p.contractName || p.function || p.to} hash=${hash} status=${receipt.status} gasUsed=${receipt.gasUsed}`);
    if (receipt.status !== 'success') {
      writeFileSync('/tmp/r23-live-partial.json', JSON.stringify({ sent, failedStep: i + 1, hash }, null, 2));
      throw new Error(`step ${i + 1} reverted — STOP, no retry`);
    }
    cumulativeGas += receipt.gasUsed;
    sent.push({ step: i + 1, nonce: START_NONCE + i, to: p.to, contractName: p.contractName,
      function: p.function, hash, block: receipt.blockNumber.toString(),
      gasUsed: receipt.gasUsed.toString(), status: receipt.status,
      contractAddress: receipt.contractAddress || null,
      effectiveGasPrice: receipt.effectiveGasPrice.toString() });
    // Pin gate 5b: after controller deploy (step 5, nonce 99).
    if (START_NONCE + i === 99) {
      const code = await atlantic.getCode({ address: predicted.streamController });
      const codehash = keccak256(code);
      console.log(`pin gate: controller codehash=${codehash} expected=${PIN}`);
      if (codehash !== PIN) throw new Error('PIN MISMATCH — abort before paymaster deploy');
    }
    const outlaySoFar = FUNDING + cumulativeGas * 1000000001n;
    if (outlaySoFar > CAP_WEI) throw new Error('cumulative outlay would exceed cap — stop');
  }

  const sendTx = async ({ to, data, gas }) => {
    const hash = await wallet.sendTransaction({
      to, data, gas, maxFeePerGas: 2000000000n, maxPriorityFeePerGas: 1n,
    });
    const receipt = await atlantic.waitForTransactionReceipt({ hash, timeout: 180000 });
    console.log(`proof tx ${to} hash=${hash} status=${receipt.status} gasUsed=${receipt.gasUsed}`);
    if (receipt.status !== 'success') throw new Error(`proof tx ${hash} reverted — STOP`);
    cumulativeGas += receipt.gasUsed;
    return receipt;
  };
  const proof = await proofOps(sendTx, atlantic, acct, 'atlantic-live');
  const verification = await verifyUnit(atlantic);
  const oldAfter = await oldUnitsSnapshot(atlantic);
  const [aNonceAfter, aBalanceAfter] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
  ]);
  // Net outlay: funding + all gas - beneficiary refunds (handleOps actualGasCost to A).
  const refunds = [proof.op1, proof.op2].reduce((s, op) => {
    const uoe = op.events.find((e) => e.name === 'UserOperationEvent');
    return s + BigInt(uoe.args.actualGasCost);
  }, 0n);
  const gasCost = cumulativeGas * 1000000001n;
  const netOutlay = FUNDING + gasCost - refunds;
  const summary = {
    mode: 'live', predicted, policyId, streamId, pin: PIN,
    aBefore: { nonce: aNonce, balance: aBalance.toString() },
    aAfter: { nonce: aNonceAfter, balance: aBalanceAfter.toString() },
    balanceDelta: (aBalance - aBalanceAfter).toString(),
    deployTxs: sent, proof, verification,
    oldUnitsBefore: oldBefore, oldUnitsAfter: oldAfter,
    totalGas: cumulativeGas.toString(), gasCostAt1GweiPlus1: gasCost.toString(),
    funding: FUNDING.toString(), beneficiaryRefunds: refunds.toString(),
    netOutlay: netOutlay.toString(), cap: CAP_WEI.toString(),
    withinCap: netOutlay <= CAP_WEI,
  };
  writeFileSync('/tmp/r23-live.json', JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ totalGas: summary.totalGas, netOutlay: summary.netOutlay,
    withinCap: summary.withinCap, balanceDelta: summary.balanceDelta,
    aAfter: summary.aAfter, verification }, null, 2));
  if (!summary.withinCap) throw new Error('net outlay exceeded cap');
  if (BigInt(summary.balanceDelta) !== netOutlay) {
    console.log('WARNING: balance delta != computed net outlay (check effective gas prices)');
  }
}

const DEPLOY_HASHES = [
  '0xc556817b108a78a7897af3dc061006d4af76a15189a8f946818a133ecae990f4',
  '0x1dc06fa154b3dbffaca6e3944f99b3c4193ea7f6c70854749e1ec136a6161ebb',
  '0x0259cbf7aea696ff793190c44f7188e80ffb427ebacbac07ddfaefa32fa3c046',
  '0x4d6753a832b00419abecfa7058a50a1955ac693adae86c5c9821212ef238525f',
  '0xb661327291505ab5effbcf18c8eca7dd4bec74f8213aef14f3c28e2327adf6a4',
  '0x656c52b987df5b9f22543763ea745160474fd8f7be5a43669b868d9db14313e7',
  '0x1226bc002525bb9112c4a9ef37a57deaa19e1535ada6d26d5ccc3bfba6d70ab9',
  '0xb07d1d1de5ed6d6287c0b59409ff44636a37a4d7f7c46096f22880c7832c3527',
  '0x995064350598dd508ea2fa17f19cab00eb09295ef5757e2972361a9b67150848',
  '0x2b1a78935c04f12c08f9d79a96eb27083d6639d62bec9166feaff2e1eb97094b',
  '0x76fac6812e7991b3324ff5b45b2796c3b00d225c70849c4145b65ca5cdf5d921',
  '0xd05bfad62141b2d4d25a8da3c2074388fb0b7384a62f6008c36829cac7747a35',
  '0x3efd0977fb83ebe7976a0697d8b920512a908a76089e14b95e59bc5b8b19607d',
  '0x6c24a4d289a67b3ca7b4a293a4606bf14d549c7f37b6c7ac136a7bc045a9d6c0',
  '0xcff9eaabb781ca2dd672dceb389c7d0b298e4e3bdbb3e13e48ffad3fd7e4711e',
  '0xb3004f27f05900811f9b55da70724edac538635c2cebeea7df38134c448b394f',
  '0x350aa4e0c402f83d0dd7195302f367babedfcc3a65975e1685151ed5b0031094',
  '0x565b99e0594037959265fcd84013a1f618f0ddfe0bc8bc37b46b43e295d06ca1',
  '0xc4aba129fcdc5d06d0811200ae7e510e0c0e4becc4104956a726708485669312',
  '0x7fe0ea33dd7ac05ff5378665359197cc30143630af47c52c33ee8c2ebbc55866',
  '0xf629c5d5cd38ca8181431bd47371cb9f9fb6a2648d093eb3f37ab0bbecff086e',
  '0xa86a5c99c9205f43e45f06646e7440e9c7516d05dabea615f01a33e39781090d',
  '0x2e6d0a3c41dd44134a2852c294d8531ef645b9f7a9e8a60ffe61e6b9e0e71deb',
  '0x36f8e752da901a98e8777ab0a5e8e9d0d5c3d9246cf32fe98c29aa5c741b5ee1',
  '0xc55404ab1915807ec6d76b4b1bc040bb49987a09f81872ced37377c8ab16eca2',
];

async function liveResume() {
  const acct = loadKey();
  const wallet = createWalletClient({ account: acct, chain, transport: http(ATLANTIC) });
  const [aNonce, aBalance, block] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
    atlantic.getBlock({ blockTag: 'latest' }),
  ]);
  console.log(`resume gate: A nonce=${aNonce} balance=${aBalance} baseFee=${block.baseFeePerGas} block=${block.number}`);
  if (aNonce !== 123) throw new Error(`A nonce ${aNonce} != 123 expected after deploy+op1+pause — abort`);
  if (block.baseFeePerGas > 1500000000n) throw new Error('base fee > 1.5 gwei — abort');
  const oldBefore = await oldUnitsSnapshot(atlantic);
  const stream = await atlantic.readContract({ address: predicted.streamController, abi: ABIS.controller, functionName: 'getStream', args: [streamId] });
  console.log(`stream paused=${stream.paused} spent=${stream.spent} checkpoint=${stream.accruedCheckpoint}`);
  if (!stream.paused) throw new Error('stream not paused — resume state mismatch, abort');
  const epNonce = await atlantic.readContract({ address: EP, abi: EP_ABI, functionName: 'getNonce', args: [USER, 0n] });
  if (epNonce !== 5n) throw new Error(`EP nonce ${epNonce} != 5 — abort`);
  const latch = await atlantic.readContract({ address: predicted.paymaster, abi: ABIS.paymaster, functionName: 'streamBoundsEnforced' });
  if (!latch) throw new Error('latch off — abort');
  // Cumulative gas already spent: deploy 25 + op1 reserve/handle + pause.
  let cumulativeGas = 0n;
  const sent = [];
  for (let i = 0; i < DEPLOY_HASHES.length; i++) {
    const r = await atlantic.getTransactionReceipt({ hash: DEPLOY_HASHES[i] });
    if (r.status !== 'success') throw new Error(`deploy step ${i + 1} receipt not success`);
    cumulativeGas += r.gasUsed;
    sent.push({ step: i + 1, nonce: START_NONCE + i, hash: DEPLOY_HASHES[i],
      block: r.blockNumber.toString(), gasUsed: r.gasUsed.toString(), status: r.status,
      contractAddress: r.contractAddress || null, effectiveGasPrice: r.effectiveGasPrice.toString() });
  }
  for (const h of ['0xcd97b88e4dcd80326aadd0ecd73247067482a909f466c24bcaacacaebdf1f021',
                   '0xcd87494d29ff5b6a8408e3c33d7681022bd69abfeec0373bd08a2467d768961f',
                   '0xd15432133ec73d91eb02800af816c0eb5f26b96c1aabdf24a5b93dff4683e523']) {
    const r = await atlantic.getTransactionReceipt({ hash: h });
    cumulativeGas += r.gasUsed;
  }
  console.log(`gas already spent: ${cumulativeGas}`);
  const sendTx = async ({ to, data, gas }) => {
    const hash = await wallet.sendTransaction({ to, data, gas, maxFeePerGas: 2000000000n, maxPriorityFeePerGas: 1n });
    const receipt = await atlantic.waitForTransactionReceipt({ hash, timeout: 180000 });
    console.log(`proof tx ${to} hash=${hash} status=${receipt.status} gasUsed=${receipt.gasUsed}`);
    if (receipt.status !== 'success') throw new Error(`proof tx ${hash} reverted — STOP`);
    cumulativeGas += receipt.gasUsed;
    return receipt;
  };
  const proof = await proofOps(sendTx, atlantic, acct, 'atlantic-live', true);
  const verification = await verifyUnit(atlantic);
  const oldAfter = await oldUnitsSnapshot(atlantic);
  const [aNonceAfter, aBalanceAfter] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
  ]);
  const refunds = [proof.op1, proof.op2].reduce((s2, op) => {
    const uoe = op.events.find((e) => e.name === 'UserOperationEvent');
    return s2 + BigInt(uoe.args.actualGasCost);
  }, 0n);
  const gasCost = cumulativeGas * 1000000001n;
  const netOutlay = FUNDING + gasCost - refunds;
  const aBalanceBeforeAll = 2016174751918422267n;
  const summary = {
    mode: 'live', resumedAfterDriverTimeout: true, predicted, policyId, streamId, pin: PIN,
    aBefore: { nonce: START_NONCE, balance: aBalanceBeforeAll.toString() },
    aAfter: { nonce: aNonceAfter, balance: aBalanceAfter.toString() },
    balanceDelta: (aBalanceBeforeAll - aBalanceAfter).toString(),
    deployTxs: sent, proof, verification,
    oldUnitsBefore: oldBefore, oldUnitsAfter: oldAfter,
    totalGas: cumulativeGas.toString(), gasCostAt1GweiPlus1: gasCost.toString(),
    funding: FUNDING.toString(), beneficiaryRefunds: refunds.toString(),
    netOutlay: netOutlay.toString(), cap: CAP_WEI.toString(),
    withinCap: netOutlay <= CAP_WEI,
  };
  writeFileSync('/tmp/r23-live.json', JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ totalGas: summary.totalGas, netOutlay: summary.netOutlay,
    withinCap: summary.withinCap, balanceDelta: summary.balanceDelta,
    aAfter: summary.aAfter, verification }, null, 2));
  if (!summary.withinCap) throw new Error('net outlay exceeded cap');
  if (BigInt(summary.balanceDelta) !== netOutlay) {
    console.log('WARNING: balance delta != computed net outlay (check effective gas prices)');
  }
}


const mode = process.argv[2];
if (mode === 'dry') await dry();
else if (mode === 'live') await live();
else if (mode === 'live-resume') await liveResume();
else { console.error('usage: r23-driver.mjs dry|live|live-resume'); process.exit(1); }
