#!/usr/bin/env node
/** quota-driver.mjs — QuotaEngine maximal-config unit redeploy (dry + live).
 * Method: identical-payload flow proven by evidence/r23-closure.
 *  dry: etch real Atlantic EP/SenderCreator/ReferenceApp/LiveAccount/CREATE2
 *       into anvil (688689, 1 gwei), impersonate A at live nonce/balance,
 *       broadcast DeployQuotaUnit, extract payloads, run proof op on anvil.
 *  live: re-verify gates (A nonce, baseFee<=1.5gwei, predicted empty,
 *       old units unchanged), sign payloads locally (type-2, maxFee 2gwei,
 *       priority 1 wei), send sequentially receipt-checked, proof op via
 *       direct EntryPoint.handleOps, final verification. Stop on failure.
 * Key: read in-memory only from cohort_50 pack file (QE_KEY_FILE),
 * derived address verified == A; never printed/logged/written.
 * Cap: total spend (funding + gas - beneficiary refund) < 0.2 PHRS.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const viemPath = process.env.QE_VIEM || '/home/hatch/workspace/8577-nemotron-audit/worktree/app/node_modules/viem';
const {
  createPublicClient, createWalletClient, http, defineChain,
  encodeFunctionData, encodeAbiParameters, parseAbiParameters,
  keccak256, concat, toHex, pad, getContractAddress, decodeEventLog,
} = require(viemPath);
const { privateKeyToAccount } = require(join(viemPath, 'accounts'));

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ATLANTIC = 'https://atlantic.dplabs-internal.com';
const ANVIL = 'http://127.0.0.1:18546';
const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54';
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
const SENDER_CREATOR = '0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C';
const CREATE2 = '0x4e59b44847b379578588920cA78FbF26c0B4956C';
const USER = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa';
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const SELECTOR = '0xa444f5e9';
const START_NONCE = Number(process.env.QE_START_NONCE || 129);
const CAP_WEI = 200000000000000000n; // <0.2 PHRS owner cap
const FUNDING = 90000000000000000n; // 0.09 PHRS (funding-gate floor ~0.0812)
const APP_ID = keccak256(new TextEncoder().encode('gaspass-quota-unit-20261213'));
const OLD_UNITS = [
  ['singleton', '0x1CD0503bacfa3De01239C38987308c718A67e50E'],
  ['unit', '0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc'],
  ['r23', '0x810E992D7ED36b8F39C9e1896259A7fBe792454b'],
];

const chain = defineChain({
  id: 688689, name: 'Pharos Atlantic',
  nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
  rpcUrls: { default: { http: [ATLANTIC] } },
});
const pub = (url) => createPublicClient({ chain, transport: http(url) });
const atlantic = pub(ATLANTIC);

function loadKey() {
  const path = process.env.QE_KEY_FILE;
  if (!path) throw new Error('QE_KEY_FILE unset');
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
  const names = ['registry', 'scopedAuthorization', 'defender', 'paymaster', 'reservation', 'quotaEngine'];
  const offsets = [1, 2, 4, 5, 6, 7];
  names.forEach((n, i) => {
    predicted[n] = getContractAddress({ from: A, nonce: BigInt(START_NONCE + offsets[i]) });
  });
}
const policyId = keccak256(encodeAbiParameters(parseAbiParameters('address, uint256'), [predicted.registry, 1n]));

const abi = (name) => JSON.parse(readFileSync(join(ROOT, 'out', `${name}.sol`, `${name}.json`), 'utf8')).abi;
const ABIS = {
  registry: abi('GasPassRegistry'), sa: abi('ScopedAuthorization'),
  defender: abi('SelfDefendingController'), paymaster: abi('GasPassPaymaster'),
  engine: abi('QuotaEngine'), reservation: abi('SponsorshipReservation'),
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
  for (const [name, addr] of OLD_UNITS) {
    const dep = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [addr] });
    const live = await client.readContract({ address: addr, abi: ABIS.paymaster, functionName: 'isLive' });
    out[name] = { address: addr, deposit: dep.toString(), isLive: live };
    if (!live) throw new Error(`old unit ${name} not live — abort`);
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
    pad(toHex(500000), { size: 16 }), pad(toHex(650000), { size: 16 }),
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
const WORST = 1370000n * 1000000000n; // pmVerification 500k (maximal QE validation) + pmPostOp 650k + acct 220k

async function engineState(client) {
  const read = (fn, args = []) => client.readContract({ address: predicted.quotaEngine, abi: ABIS.engine, functionName: fn, args });
  const [check, checkScoped, checkOver, sponsorSpent, appSpent, targetSpent, selectorSpent, remaining] = await Promise.all([
    read('check', [policyId, USER, WORST]),
    read('checkScoped', [policyId, USER, WORST, TARGET, SELECTOR]),
    read('check', [policyId, USER, 2000000000000000000n]),
    read('sponsorSpent', [A]), read('appSpent', [APP_ID]),
    read('targetSpent', [policyId, TARGET]), read('selectorSpent', [policyId, SELECTOR]),
    read('remaining', [policyId, USER]),
  ]);
  return {
    check: { allowed: check[0], reason: check[1] },
    checkScoped: { allowed: checkScoped[0], reason: checkScoped[1] },
    checkOverCap: { allowed: checkOver[0], reason: checkOver[1] },
    sponsorSpent: sponsorSpent.toString(), appSpent: appSpent.toString(),
    targetSpent: targetSpent.toString(), selectorSpent: selectorSpent.toString(),
    remaining: remaining.map((x) => x.toString()),
  };
}

async function proofOp(sendTx, client, acct, label) {
  const read = (address, abiName, fn, args = []) =>
    client.readContract({ address, abi: ABIS[abiName], functionName: fn, args });
  const deposit = () => client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [predicted.paymaster] });
  const before = {
    deposit: (await deposit()).toString(),
    policySpent: (await read(predicted.registry, 'registry', 'getPolicySpent', [policyId])).toString(),
    defenderCheckQuota: await read(predicted.defender, 'defender', 'checkQuota', [policyId, USER, WORST]),
    engine: await engineState(client),
  };
  if (!before.defenderCheckQuota) throw new Error('defender.checkQuota false before proof op — maximal deadlock');
  if (!before.engine.check.allowed || !before.engine.checkScoped.allowed) throw new Error('engine check denies before proof');
  if (before.engine.checkOverCap.allowed) throw new Error('engine check admits over-cap amount — discrimination failed');

  const epNonce = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'getNonce', args: [USER, 0n] });
  const now = Math.floor(Date.now() / 1000);
  const op = buildOp(epNonce, now + 900);
  const hash = await client.readContract({ address: EP, abi: EP_ABI, functionName: 'getUserOpHash', args: [op] });
  op.signature = await acct.sign({ hash });
  const reserveReceipt = await sendTx({
    to: predicted.reservation,
    data: encodeFunctionData({ abi: ABIS.reservation, functionName: 'reserve',
      args: [hash, policyId, USER, WORST, '0x0000000000000000000000000000000000000000000000000000000000000000', BigInt(now + 600)] }),
    gas: 900000n,
  });
  const receipt = await sendTx({
    to: EP, data: encodeFunctionData({ abi: EP_ABI, functionName: 'handleOps', args: [[op], A] }),
    gas: 1700000n,
  });
  const events = [];
  for (const log of receipt.logs) {
    for (const [src, abiName] of [['paymaster', 'paymaster'], ['registry', 'registry'], ['engine', 'engine'], ['entrypoint', null]]) {
      try {
        const d = decodeEventLog({ abi: abiName ? ABIS[abiName] : EP_ABI, data: log.data, topics: log.topics });
        events.push({ src, name: d.eventName,
          args: JSON.parse(JSON.stringify(d.args ?? {}, (k, v) => typeof v === 'bigint' ? v.toString() : v)) });
        break;
      } catch { /* not this abi */ }
    }
  }
  const after = {
    deposit: (await deposit()).toString(),
    policySpent: (await read(predicted.registry, 'registry', 'getPolicySpent', [policyId])).toString(),
    defenderCheckQuota: await read(predicted.defender, 'defender', 'checkQuota', [policyId, USER, WORST]),
    engine: await engineState(client),
  };
  const uoe = events.find((e) => e.name === 'UserOperationEvent');
  if (!uoe || uoe.args.success !== true) throw new Error('proof op: UserOperationEvent success != true');
  const bad = events.filter((e) => ['PostOpRevertReason', 'SpendRecordFailed', 'QuotaEngineConsumeFailed', 'ReservationSettleFailed', 'FallbackDebitFailed'].includes(e.name));
  if (bad.length) throw new Error(`proof op: failure events ${JSON.stringify(bad)}`);
  if (BigInt(after.engine.sponsorSpent) === 0n) throw new Error('engine not fed after proof op (consume deadlock)');
  return {
    label, userOpHash: hash, epNonce: epNonce.toString(),
    reserveTx: reserveReceipt.transactionHash, reserveGasUsed: reserveReceipt.gasUsed.toString(),
    handleOpsTx: receipt.transactionHash, gasUsed: (receipt.gasUsed + reserveReceipt.gasUsed).toString(),
    status: receipt.status, before, after, events,
  };
}

async function verifyUnit(client) {
  const read = (address, abiName, fn, args = []) =>
    client.readContract({ address, abi: ABIS[abiName], functionName: fn, args });
  const code = async (a) => (await client.getCode({ address: a })) || '0x';
  const v = {};
  for (const [n, a] of Object.entries(predicted)) v[`${n}CodeBytes`] = (await code(a)).length / 2 - 1;
  v.isLive = await read(predicted.paymaster, 'paymaster', 'isLive');
  v.streamController = await read(predicted.paymaster, 'paymaster', 'streamController');
  v.pmRegistry = await read(predicted.paymaster, 'paymaster', 'registry');
  v.pmDefender = await read(predicted.paymaster, 'paymaster', 'defender');
  v.pmReservation = await read(predicted.paymaster, 'paymaster', 'reservation');
  v.feeCeiling = (await read(predicted.paymaster, 'paymaster', 'feeCeiling')).toString();
  v.deposit = (await client.readContract({ address: EP, abi: EP_ABI, functionName: 'balanceOf', args: [predicted.paymaster] })).toString();
  v.boundPolicyId = await read(predicted.paymaster, 'paymaster', 'boundPolicyId');
  v.registryQuotaEngine = await read(predicted.registry, 'registry', 'quotaEngine');
  v.defenderQuotaEngine = await read(predicted.defender, 'defender', 'quotaEngine');
  v.defenderCap = (await read(predicted.defender, 'defender', 'globalSpendCap')).toString();
  v.defenderThreshold = (await read(predicted.defender, 'defender', 'spendRateThreshold')).toString();
  const bounds = await read(predicted.registry, 'registry', 'getPolicyBounds', [policyId]);
  v.policyBounds = { requiresReservation: bounds[0], maxSpendPerTx: bounds[1].toString(),
    perUserCap: bounds[2].toString(), sponsorBudget: bounds[3].toString() };
  const inScope = await read(predicted.registry, 'registry', 'getAuthorizationForCalls', [policyId, USER, [TARGET], [SELECTOR]]);
  const outScope = await read(predicted.registry, 'registry', 'getAuthorizationForCalls', [policyId, USER, [TARGET], ['0x12345678']]);
  v.grantInScope = { authorized: inScope[0], expiry: inScope[1].toString() };
  v.grantOutScope = { authorized: outScope[0], expiry: outScope[1].toString() };
  const reg = await read(predicted.quotaEngine, 'engine', 'registration', [policyId]);
  v.engineRegistration = { sponsor: reg[0], appId: reg[1], registered: reg[2] };
  v.reservationsNever = await read(predicted.quotaEngine, 'engine', 'reservationsNever', [policyId]);
  v.engineIsConsumerRegistry = await read(predicted.quotaEngine, 'engine', 'isConsumer', [predicted.registry]);
  v.engineState = await engineState(client);
  return v;
}

async function dry() {
  const acct = loadKey();
  const [aNonce, aBalance, block] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
    atlantic.getBlock({ blockTag: 'latest' }),
  ]);
  if (aNonce !== START_NONCE) throw new Error(`A nonce ${aNonce} != ${START_NONCE} — predictions stale`);
  console.log(`live gate: A nonce=${aNonce} balance=${aBalance} baseFee=${block.baseFeePerGas} block=${block.number}`);
  if (block.baseFeePerGas > 1500000000n) throw new Error('base fee > 1.5 gwei gate');
  await oldUnitsSnapshot(atlantic);
  for (const [n, a] of Object.entries(predicted)) {
    const c = await atlantic.getCode({ address: a });
    if (c && c !== '0x') throw new Error(`predicted ${n} ${a} occupied on Atlantic`);
  }
  console.log('predicted:', predicted);
  console.log('policyId:', policyId, 'appId:', APP_ID);

  const now = Math.floor(Date.now() / 1000);
  const grantExpiry = now + 30 * 86400;
  const sig = await grantSignature(acct, grantExpiry);

  const anvil = spawn(join(process.env.HOME, '.foundry/bin/anvil'),
    ['--chain-id', '688689', '--base-fee', '1000000000', '--port', '18546',
     '--timestamp', String(now), '--silent'], { stdio: 'inherit' });
  try {
    for (let i = 0; i < 50; i++) {
      try { await rpc(ANVIL, 'eth_chainId', []); break; }
      catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    for (const addr of [EP, SENDER_CREATOR, TARGET, USER, CREATE2]) {
      const code = await atlantic.getCode({ address: addr });
      if (!code || code === '0x') throw new Error(`no Atlantic code at ${addr}`);
      await rpc(ANVIL, 'anvil_setCode', [addr, code]);
    }
    for (let slot = 0; slot < 8; slot++) {
      const val = await atlantic.getStorageAt({ address: USER, slot: toHex(slot, { size: 32 }) });
      await rpc(ANVIL, 'anvil_setStorageAt', [USER, toHex(slot, { size: 32 }), val]);
    }
    await rpc(ANVIL, 'anvil_setBalance', [A, toHex(aBalance)]);
    await rpc(ANVIL, 'anvil_setNonce', [A, toHex(START_NONCE)]);
    await rpc(ANVIL, 'anvil_impersonateAccount', [A]);
    await rpc(ANVIL, 'anvil_mine', ['0x5']);

    const env = {
      ...process.env,
      PATH: `${process.env.HOME}/.foundry/bin:${process.env.PATH}`,
      PHAROS_RPC_URL: ANVIL,
      GASPASS_ENTRYPOINT: EP, GASPASS_ADMIN: A,
      GASPASS_OPERATOR_START_NONCE: String(START_NONCE),
      GASPASS_QE_USER: USER, GASPASS_QE_TARGET: TARGET,
      GASPASS_QE_SELECTOR: String(0xa444f5e9),
      GASPASS_QE_FUND_AMOUNT_WEI: FUNDING.toString(),
      GASPASS_QE_GRANT_MAX_COST_WEI: '5000000000000000',
      GASPASS_QE_GRANT_NONCE: '1',
      GASPASS_QE_GRANT_EXPIRY: String(grantExpiry),
      GASPASS_QE_GRANT_SIGNATURE: sig,
    };
    const out = execFileSync('forge',
      ['script', 'scripts/DeployQuotaUnit.s.sol', '--rpc-url', ANVIL, '--broadcast',
       '--sender', A, '--unlocked', '-g', '250', '-j', '1'],
      { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    console.log(out.split('\n').filter((l) => l.includes('[QE]') || l.includes('[GATE]')).join('\n'));

    const broadcast = JSON.parse(readFileSync(
      join(ROOT, 'broadcast/DeployQuotaUnit.s.sol/688689/run-latest.json'), 'utf8'));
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
    const proof = await proofOp(sendTx, client, acct, 'anvil-dry');
    const verification = await verifyUnit(client);
    const totalGas = deployGas + BigInt(proof.gasUsed);
    const costAt = (fee) => FUNDING + totalGas * fee;
    const summary = {
      mode: 'dry', predicted, policyId, appId: APP_ID, grantExpiry,
      aNonce, aBalance: aBalance.toString(), baseFee: block.baseFeePerGas.toString(),
      deployTxCount: payloads.length, deployGas: deployGas.toString(),
      proofGas: proof.gasUsed, totalGas: totalGas.toString(),
      funding: FUNDING.toString(),
      outlayAt1Gwei: costAt(1000000001n).toString(),
      outlayAt1p5Gwei: costAt(1500000001n).toString(),
      cap: CAP_WEI.toString(),
      withinCapAt1p5: costAt(1500000001n) < CAP_WEI,
      receipts, proof, verification,
    };
    writeFileSync('/tmp/qe-payloads.json', JSON.stringify({ payloads, grantExpiry }, null, 2));
    writeFileSync('/tmp/qe-dry.json', JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({ deployGas: summary.deployGas, proofGas: summary.proofGas,
      totalGas: summary.totalGas, outlayAt1Gwei: summary.outlayAt1Gwei,
      outlayAt1p5Gwei: summary.outlayAt1p5Gwei, withinCapAt1p5: summary.withinCapAt1p5,
      verification }, null, 2));
    if (!summary.withinCapAt1p5) throw new Error('NO-GO: outlay >= 0.2 cap at 1.5 gwei gate');
  } finally {
    anvil.kill();
  }
}

async function live() {
  const acct = loadKey();
  if (!existsSync('/tmp/qe-payloads.json') || !existsSync('/tmp/qe-dry.json')) {
    throw new Error('dry-run artifacts missing — run dry first');
  }
  const { payloads } = JSON.parse(readFileSync('/tmp/qe-payloads.json', 'utf8'));
  const drySummary = JSON.parse(readFileSync('/tmp/qe-dry.json', 'utf8'));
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
  if (BigInt(drySummary.outlayAt1p5Gwei) >= CAP_WEI) throw new Error('dry outlay over cap — NO-GO');
  if (aBalance < BigInt(drySummary.outlayAt1p5Gwei)) throw new Error('A balance insufficient');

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
      writeFileSync('/tmp/qe-live-partial.json', JSON.stringify({ sent, failedStep: i + 1, hash }, null, 2));
      throw new Error(`step ${i + 1} reverted — STOP, no retry`);
    }
    cumulativeGas += receipt.gasUsed;
    sent.push({ step: i + 1, nonce: START_NONCE + i, to: p.to, contractName: p.contractName,
      function: p.function, hash, block: receipt.blockNumber.toString(),
      gasUsed: receipt.gasUsed.toString(), status: receipt.status,
      contractAddress: receipt.contractAddress || null,
      effectiveGasPrice: receipt.effectiveGasPrice.toString() });
    if (FUNDING + cumulativeGas * 1500000001n >= CAP_WEI) throw new Error('cumulative outlay would reach cap — stop');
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
  const proof = await proofOp(sendTx, atlantic, acct, 'atlantic-live');
  const verification = await verifyUnit(atlantic);
  const oldAfter = await oldUnitsSnapshot(atlantic);
  const [aNonceAfter, aBalanceAfter] = await Promise.all([
    atlantic.getTransactionCount({ address: A }), atlantic.getBalance({ address: A }),
  ]);
  const uoe = proof.events.find((e) => e.name === 'UserOperationEvent');
  const refunds = BigInt(uoe.args.actualGasCost);
  const gasCost = cumulativeGas * 1000000001n;
  const netOutlay = FUNDING + gasCost - refunds;
  const summary = {
    mode: 'live', predicted, policyId, appId: APP_ID,
    aBefore: { nonce: aNonce, balance: aBalance.toString() },
    aAfter: { nonce: aNonceAfter, balance: aBalanceAfter.toString() },
    balanceDelta: (aBalance - aBalanceAfter).toString(),
    deployTxs: sent, proof, verification,
    oldUnitsBefore: oldBefore, oldUnitsAfter: oldAfter,
    totalGas: cumulativeGas.toString(), gasCostAt1GweiPlus1: gasCost.toString(),
    funding: FUNDING.toString(), beneficiaryRefunds: refunds.toString(),
    netOutlay: netOutlay.toString(), cap: CAP_WEI.toString(),
    withinCap: netOutlay < CAP_WEI,
  };
  writeFileSync('/tmp/qe-live.json', JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ totalGas: summary.totalGas, netOutlay: summary.netOutlay,
    withinCap: summary.withinCap, balanceDelta: summary.balanceDelta,
    aAfter: summary.aAfter, verification }, null, 2));
  if (!summary.withinCap) throw new Error('net outlay reached cap');
}

const mode = process.argv[2];
if (mode === 'dry') await dry();
else if (mode === 'live') await live();
else { console.error('usage: quota-driver.mjs dry|live'); process.exit(1); }
