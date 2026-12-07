#!/bin/bash
RPC="https://atlantic.dplabs-internal.com"
date -u '+PROBE4_START %Y-%m-%dT%H:%M:%SZ'
LATEST_HEX=$(curl -s -m 20 "$RPC" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' | python3 -c "import sys,json;print(json.load(sys.stdin)['result'])")
LATEST=$((LATEST_HEX))
FROM1000=$(printf '0x%x' $((LATEST-1000))); TO=$(printf '0x%x' $((LATEST-1)))
FROM999=$(printf '0x%x' $((LATEST-999)))
echo "latest=$LATEST_HEX ($LATEST) from1000=$FROM1000 to=$TO from999=$FROM999"
echo "=== eth_getLogs 1000-block range (from=latest-1000 to=latest-1) ==="
curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":31,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"$FROM1000\",\"toBlock\":\"$TO\",\"topics\":[\"0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f\"]}]}"; echo
echo "=== eth_getLogs 999-block range ==="
curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":32,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"$FROM999\",\"toBlock\":\"$TO\",\"topics\":[\"0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f\"]}]}"; echo
echo "=== eth_getLogs 100-block range (sanity) ==="
FROM100=$(printf '0x%x' $((LATEST-100)))
curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":33,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"$FROM100\",\"toBlock\":\"$TO\",\"topics\":[\"0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f\"]}]}"; echo
# Gas-loop probe: init code loops 1,000,000x (~29M gas), returns empty runtime.
# bytes: 6000 5b 600101 80 610f4240 10 6003 57 60006000f3
# pc: 0:6000 2:5b 3:6001 5:01 6:80 7:610f4240 10:10 11:6003 13:57 14:60006000f3
echo "=== eth_estimateGas gas-loop 1M iters (~29M gas) ==="
curl -s -m 120 "$RPC" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":34,"method":"eth_estimateGas","params":[{"from":"0x0000000000000000000000000000000000000000","data":"0x60005b60010180610f42401060035760006000f3"}]}'; echo
date -u '+PROBE4_END %Y-%m-%dT%H:%M:%SZ'
