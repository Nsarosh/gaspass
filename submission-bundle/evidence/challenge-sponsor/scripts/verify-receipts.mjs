// Independent receipt/state verification via direct RPC (no keys, no kit code).
// Usage: node verify-receipts.mjs out.json
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(new URL('../../../sdk/package.json', import.meta.url));
const { encodeFunctionData, decodeFunctionResult, keccak256, toHex } = require('viem');
const RPC='https://atlantic.dplabs-internal.com';
const CS='0xfa219F1493D5ee63cEbC266327E40F0A299D431B';
let id=0;
async function rpc(m,p=[]){const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method:m,params:p})});const j=await r.json();if(j.error)throw new Error(m+' '+JSON.stringify(j.error));return j.result;}
const abi=[{type:'function',name:'remainingBudgetWei',stateMutability:'view',inputs:[{type:'address'}],outputs:[{type:'uint256'}]},
{type:'function',name:'lockedBalance',stateMutability:'view',inputs:[],outputs:[{type:'uint256'}]}];
async function call(fn,args,tag){const data=encodeFunctionData({abi,functionName:fn,args});
 return decodeFunctionResult({abi,functionName:fn,data:await rpc('eth_call',[{to:CS,data},tag])});}
const topic=keccak256(toHex('QuotaReserved(address,uint64,uint256,uint256)'));
const cases=[
 {label:'boundary1-A-run0',hash:'0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d',sender:'0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',expectStatus:'0x0'},
 {label:'control-B-run1',hash:'0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61',sender:'0xEf2a814B2e8Ac9343A641f81C66622C826a256eF',expectStatus:'0x1'}];
const out={recordedAtUtc:new Date().toISOString(),rpc:RPC,quotaReservedTopic:topic,cases:[]};
for(const c of cases){
  const tx=await rpc('eth_getTransactionByHash',[c.hash]);
  const rc=await rpc('eth_getTransactionReceipt',[c.hash]);
  const rb=Number(BigInt(rc.blockNumber));
  const log=rc.logs.find(l=>l.topics[0]===topic);
  const snap=async tag=>({balanceWei:BigInt(await rpc('eth_getBalance',[c.sender,tag])).toString(),
    nonce:Number(BigInt(await rpc('eth_getTransactionCount',[c.sender,tag]))),
    remainingBudgetWei:(await call('remainingBudgetWei',[c.sender],tag)).toString(),
    vaultLockedWei:(await call('lockedBalance',[],tag)).toString()});
  const before=await snap('0x'+(rb-1).toString(16));
  const after=await snap('0x'+rb.toString(16));
  out.cases.push({...c,block:rb,txType:tx.type,from:tx.from,to:tx.to,payer:tx.payer,payerData:tx.payerData,
    nonce:Number(BigInt(tx.nonce)),gasLimit:BigInt(tx.gas).toString(),maxFeePerGasWei:BigInt(tx.maxFeePerGas).toString(),
    maxPriorityFeePerGasWei:BigInt(tx.maxPriorityFeePerGas).toString(),valueWei:BigInt(tx.value).toString(),input:tx.input,
    receiptStatus:rc.status,statusMatches:rc.status===c.expectStatus,gasUsed:BigInt(rc.gasUsed).toString(),
    effectiveGasPriceWei:BigInt(rc.effectiveGasPrice).toString(),
    feeWei:(BigInt(rc.gasUsed)*BigInt(rc.effectiveGasPrice)).toString(),
    quotaReservedLog: log?{address:log.address,senderTopic:log.topics[1],nonceTopic:log.topics[2],
      reservedWei:BigInt('0x'+log.data.slice(2,66)).toString(),remainingWei:BigInt('0x'+log.data.slice(66)).toString()}:null,
    stateAtBlockMinus1:before,stateAtReceiptBlock:after,
    quotaDeltaWei:(BigInt(before.remainingBudgetWei)-BigInt(after.remainingBudgetWei)).toString(),
    senderBalanceDeltaWei:(BigInt(after.balanceWei)-BigInt(before.balanceWei)).toString(),
    vaultLockedDeltaWei:(BigInt(after.vaultLockedWei)-BigInt(before.vaultLockedWei)).toString()});
}
out.latestBlock=Number(BigInt(await rpc('eth_blockNumber')));
console.log(JSON.stringify(out,null,2));
if(process.argv[2]) writeFileSync(process.argv[2],JSON.stringify(out,null,2)+'\n');
