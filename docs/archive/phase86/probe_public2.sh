#!/bin/bash
RPC="https://atlantic.dplabs-internal.com"
EP="0x0000000071727De22E5E9d8BAf0edAc6f37da032"
rpc() { echo "=== id=$1 method=$2 ==="; curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":$1,\"method\":\"$2\",\"params\":$3}"; echo; }
date -u '+PROBE2_START %Y-%m-%dT%H:%M:%SZ'
# eth_getTransactionReceipt: real tx (PharosPay settlement, Atlantic) + nonexistent hash
rpc 11 eth_getTransactionReceipt '["0xd95c1836af9e44fe9c5795bbf736548040ae2426742b7dd99572ba21200621c8"]'
rpc 12 eth_getTransactionReceipt '["0x0000000000000000000000000000000000000000000000000000000000000000"]'
# eth_getBalance / eth_getTransactionCount
rpc 13 eth_getBalance '["0x0000000000000000000000000000000000000000","latest"]'
rpc 14 eth_getTransactionCount '["0x0000000000000000000000000000000000000000","latest"]'
# debug_traceCall callTracer (re-probe)
rpc 15 debug_traceCall '[{"from":"0x0000000000000000000000000000000000000000","to":"'$EP'","data":"0x"},"latest",{"tracer":"callTracer"}]'
# debug_traceCall JS tracer (decisive)
rpc 16 debug_traceCall '[{"from":"0x0000000000000000000000000000000000000000","to":"'$EP'","data":"0x"},"latest",{"tracer":"{fault:function(){},step:function(){},result:function(){return {};}}"}]'
# debug_traceTransaction on the real tx
rpc 17 debug_traceTransaction '["0xd95c1836af9e44fe9c5795bbf736548040ae2426742b7dd99572ba21200621c8",{"tracer":"callTracer"}]'
# EIP-1898 block-hash object (re-probe)
rpc 18 eth_getBlockByNumber '[{"blockHash":"0x6a09d59a0567ba172b8c91df202d8270797adbcfff1c8dd33a297268dc339cd9"},false]'
# eth_getLogs 1000-block range (re-probe cap) — use recent range
rpc 19 eth_getLogs '[{"fromBlock":"0x208e000","toBlock":"0x208e3e7","topics":["0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f"]}]'
# eth_getLogs 999-block range (should pass if cap is <1000)
rpc 20 eth_getLogs '[{"fromBlock":"0x208e000","toBlock":"0x208e3e6","topics":["0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f"]}]'
# Opcode probes via eth_estimateGas (init code returning empty runtime)
rpc 21 eth_estimateGas '[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f60005260006000f3"}]'
rpc 22 eth_estimateGas '[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f5f5f2760006000f3"}]'
rpc 23 eth_estimateGas '[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f5f5d5f5c60006000f3"}]'
# Per-tx gas limit probe: eth_call with explicit gas values on a trivial call
rpc 24 eth_call '[{"to":"'$EP'","data":"0x70a082310000000000000000000000000000000000000000000000000000000000000000","gas":"0x5f5e100"},"latest"]'
rpc 25 eth_call '[{"to":"'$EP'","data":"0x70a082310000000000000000000000000000000000000000000000000000000000000000","gas":"0x3b9aca00"},"latest"]'
date -u '+PROBE2_END %Y-%m-%dT%H:%M:%SZ'
