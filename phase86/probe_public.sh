#!/bin/bash
# Phase 8.6 Sergeant 1 — read-only probes, public Atlantic RPC only. No tx, no keys.
RPC="https://atlantic.dplabs-internal.com"
EP="0x0000000071727De22E5E9d8BAf0edAc6f37da032"
rpc() { # $1=id $2=method $3=params-json
  echo "=== id=$1 method=$2 ==="
  curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":$1,\"method\":\"$2\",\"params\":$3}"
  echo
}
date -u '+PROBE_START %Y-%m-%dT%H:%M:%SZ'
rpc 1 eth_chainId '[]'
rpc 2 eth_blockNumber '[]'
rpc 3 eth_getCode "[\"$EP\",\"latest\"]"
rpc 4 eth_getBlockByNumber '["latest",false]'
rpc 5 eth_gasPrice '[]'
rpc 6 eth_maxPriorityFeePerGas '[]'
rpc 7 eth_feeHistory '["0x4","latest",[25,50,75]]'
# eth_call: EntryPoint balanceOf(address(0)) -> 0x70a08231 + 32-byte zero address
rpc 8 eth_call '[{"to":"'$EP'","data":"0x70a082310000000000000000000000000000000000000000000000000000000000000000"},"latest"]'
# eth_estimateGas: simple value transfer to zero address (read-only estimation, no broadcast)
rpc 9 eth_estimateGas '[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000000000000000000000000000000000001","value":"0x0"}]'
# eth_getLogs: small 10-block range, UserOperationEvent topic
rpc 10 eth_getLogs '[{"fromBlock":"latest","toBlock":"latest","topics":["0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f"]}]'
# eth_getTransactionReceipt: a known old tx hash from explorer docs (may not exist) -> use zero hash to observe error shape; also fetch latest block tx hash first
date -u '+PROBE_END %Y-%m-%dT%H:%M:%SZ'
