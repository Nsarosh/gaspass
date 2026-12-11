// Step 0 read-only verification — own code, direct JSON-RPC, NO keys, NO starter-kit code.
// Usage: node step0-readonly.mjs [out.json]
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../sdk/package.json', import.meta.url));
const { encodeFunctionData, decodeFunctionResult, keccak256 } = require('viem');
import { writeFileSync } from 'node:fs';

const RPC = 'https://atlantic.dplabs-internal.com';
const CS = '0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
const APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const REG = '0x6971878d08a820dcd2ac83a879752788ade4f6c5';
const W = {
  A: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
  B: '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF',
  C: '0x2562062283089520b89c9D62401B26e9D5C4E375',
};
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
  { type:'function', name:'granted', stateMutability:'view', inputs:[{type:'address'}], outputs:[{type:'bool'}] },
  { type:'function', name:'paused', stateMutability:'view', inputs:[], outputs:[{type:'bool'}] },
  { type:'function', name:'allowedTarget', stateMutability:'view', inputs:[], outputs:[{type:'address'}] },
  { type:'function', name:'allowedSelector', stateMutability:'view', inputs:[], outputs:[{type:'bytes4'}] },
  { type:'function', name:'maxGasLimitPerTx', stateMutability:'view', inputs:[], outputs:[{type:'uint64'}] },
  { type:'function', name:'owner', stateMutability:'view', inputs:[], outputs:[{type:'address'}] },
  { type:'function', name:'operator', stateMutability:'view', inputs:[], outputs:[{type:'address'}] },
  { type:'function', name:'registry', stateMutability:'view', inputs:[], outputs:[{type:'address'}] },
  { type:'function', name:'lockedBalance', stateMutability:'view', inputs:[], outputs:[{type:'uint256'}] },
  { type:'function', name:'vaultStatus', stateMutability:'view', inputs:[], outputs:[{type:'uint256'},{type:'uint256'},{type:'uint256'},{type:'uint256'}] },
  { type:'function', name:'checkPayment', stateMutability:'view',
    inputs:[{ type:'tuple', components:[
      {name:'chainId',type:'uint256'},{name:'sender',type:'address'},{name:'nonce',type:'uint64'},
      {name:'gasLimit',type:'uint64'},{name:'maxFeePerGas',type:'uint256'},
      {name:'effectivePriorityFeePerGas',type:'uint256'},
      {name:'calls',type:'tuple[]',components:[{name:'to',type:'address'},{name:'value',type:'uint256'},{name:'data',type:'bytes'}]},
      {name:'payerData',type:'bytes'} ]}],
    outputs:[{name:'decision',type:'uint8'},{name:'reserveWei',type:'uint256'},{name:'remainingWei',type:'uint256'}] },
  { type:'function', name:'run', stateMutability:'pure', inputs:[{type:'uint256'}], outputs:[{type:'uint256'}] },
  { type:'function', name:'lockedBalanceOf', stateMutability:'view', inputs:[{type:'address'}], outputs:[{type:'uint256'}] },
  { type:'function', name:'maxGasPriceOf', stateMutability:'view', inputs:[{type:'address'}], outputs:[{type:'uint256'}] },
  { type:'function', name:'withdrawalOf', stateMutability:'view', inputs:[{type:'address'}], outputs:[{type:'uint256'},{type:'uint256'}] },
  { type:'function', name:'getWithdrawDelayBlocks', stateMutability:'view', inputs:[], outputs:[{type:'uint256'}] },
];
async function call(to, fn, args, blockTag) {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  const raw = await rpc('eth_call', [{ to, data }, blockTag]);
  const dec = decodeFunctionResult({ abi, functionName: fn, data: raw });
  return { calldata: data, raw, decoded: JSON.parse(JSON.stringify(dec, (k,v)=>typeof v==='bigint'?v.toString():v)) };
}
const out = { rpc: RPC, recordedAtUtc: new Date().toISOString(), contracts: { challengeSponsor: CS, referenceApp: APP, sponsorRegistry: REG }, wallets: W };
out.chainId = Number(BigInt(await rpc('eth_chainId')));
out.blockNumber = Number(BigInt(await rpc('eth_blockNumber')));
const blk = await rpc('eth_getBlockByNumber', ['0x'+out.blockNumber.toString(16), false]);
out.block = { number: out.blockNumber, hash: blk.hash, timestamp: Number(BigInt(blk.timestamp)),
  baseFeePerGas: blk.baseFeePerGas ? BigInt(blk.baseFeePerGas).toString() : null, gasLimit: BigInt(blk.gasLimit).toString() };
out.gasPriceWei = BigInt(await rpc('eth_gasPrice')).toString();
const tag = '0x'+out.blockNumber.toString(16);
out.blockTag = tag;
for (const [name, addr] of Object.entries({ challengeSponsor: CS, referenceApp: APP, sponsorRegistry: REG })) {
  const code = await rpc('eth_getCode', [addr, tag]);
  out[name] = { address: addr, codeBytes: (code.length-2)/2, codeHash: keccak256(code),
    balanceWei: BigInt(await rpc('eth_getBalance',[addr,tag])).toString(),
    nonce: Number(BigInt(await rpc('eth_getTransactionCount',[addr,tag]))) };
}
out.config = {};
for (const fn of ['paused','allowedTarget','allowedSelector','maxGasLimitPerTx','owner','operator','registry','lockedBalance','vaultStatus'])
  out.config[fn] = await call(CS, fn, [], tag);
out.registryState = {};
for (const fn of ['lockedBalanceOf','maxGasPriceOf','withdrawalOf'])
  out.registryState[fn] = await call(REG, fn, [CS], tag);
out.registryState.getWithdrawDelayBlocks = await call(REG, 'getWithdrawDelayBlocks', [], tag);
out.walletState = {};
for (const [k, addr] of Object.entries(W)) {
  out.walletState[k] = { address: addr,
    balanceWei: BigInt(await rpc('eth_getBalance',[addr,tag])).toString(),
    nonce: Number(BigInt(await rpc('eth_getTransactionCount',[addr,tag]))),
    remainingBudgetWei: await call(CS,'remainingBudgetWei',[addr],tag),
    granted: await call(CS,'granted',[addr],tag) };
}
// ReferenceApp behaviour via eth_call (run(1) ok, run(0) revert)
for (const n of [1,0]) {
  const data = encodeFunctionData({ abi, functionName:'run', args:[BigInt(n)] });
  try { out['referenceAppRun'+n] = { calldata:data, raw: await rpc('eth_call',[{to:APP,data},tag]) }; }
  catch(e){ out['referenceAppRun'+n] = { calldata:data, error: String(e.message) }; }
}
// gas estimate for plain run(1) call (sizing input only)
try {
  const data = encodeFunctionData({ abi, functionName:'run', args:[1n] });
  out.estimateGasRun1FromB = BigInt(await rpc('eth_estimateGas',[{from:W.B,to:APP,data}])).toString();
} catch(e){ out.estimateGasRun1FromB = { error: String(e.message) }; }

const runData = n => encodeFunctionData({ abi, functionName:'run', args:[BigInt(n)] });
async function check(label, sender, nonce, gasLimit, maxFee, n) {
  const ctx = { chainId: 688689n, sender, nonce: BigInt(nonce), gasLimit: BigInt(gasLimit),
    maxFeePerGas: BigInt(maxFee), effectivePriorityFeePerGas: 0n,
    calls: [{ to: APP, value: 0n, data: runData(n) }], payerData: '0x' };
  const r = await call(CS, 'checkPayment', [ctx], tag);
  return { label, sender, nonce, gasLimit: String(gasLimit), maxFeePerGasWei: String(maxFee), runArg: n,
    reserveWei: (BigInt(gasLimit)*BigInt(maxFee)).toString(), ...r };
}
const remA = BigInt(out.walletState.A.remainingBudgetWei.decoded);
const remB = BigInt(out.walletState.B.remainingBudgetWei.decoded);
out.checkPayment = [];
out.checkPayment.push(await check('planned-A-run0-150k-1gwei', W.A, out.walletState.A.nonce, 150000, 1000000000n, 0));
out.checkPayment.push(await check('planned-B-run1-150k-1gwei', W.B, out.walletState.B.nonce, 150000, 1000000000n, 1));
out.checkPayment.push(await check('boundary-C-run1-150k-1gwei', W.C, out.walletState.C.nonce, 150000, 1000000000n, 1));
out.checkPayment.push(await check('boundary-gaslimit-300001-A', W.A, out.walletState.A.nonce, 300001, 1000000000n, 1));
// exact edge: gasLimit 300000, maxFee = remA/300000 exactly if divisible; else use gasLimit=100000
// Choose gasLimit g dividing remA: try 100000, 200000, 250000, 300000, 50000
let edge = null;
for (const g of [100000n,200000n,250000n,300000n,50000n,10000n]) if (remA>0n && remA % g === 0n) { edge = { g, fee: remA/g }; break; }
if (edge) {
  out.checkPayment.push(await check('boundary-A-exact-edge', W.A, out.walletState.A.nonce, edge.g, edge.fee, 1));
  out.checkPayment.push(await check('boundary-A-over-edge-plus1wei-fee', W.A, out.walletState.A.nonce, edge.g, edge.fee+1n, 1));
} else out.checkPayment.push({ label:'boundary-A-exact-edge', error:'no tested gasLimit divides remainingA='+remA });
console.log(JSON.stringify(out, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out,null,2)+'\n');
