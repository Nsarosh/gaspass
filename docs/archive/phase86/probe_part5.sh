#!/bin/bash
RPC="https://atlantic.dplabs-internal.com"
date -u '+PROBE5_START %Y-%m-%dT%H:%M:%SZ'
LATEST_HEX=$(curl -s -m 20 "$RPC" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' | python3 -c "import sys,json;print(json.load(sys.stdin)['result'])")
LATEST=$((LATEST_HEX))
# Boundary: inclusive 1001 blocks (to-from=1000) vs 1000 (to-from=999)
FROM1001=$(printf '0x%x' $((LATEST-1001))); TO=$(printf '0x%x' $((LATEST-1)))
echo "latest=$LATEST_HEX from1001=$FROM1001 to=$TO (inclusive 1001 blocks)"
curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":41,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"$FROM1001\",\"toBlock\":\"$TO\",\"topics\":[\"0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f\"]}]}"; echo
# 2000-block range
FROM2000=$(printf '0x%x' $((LATEST-2000)))
echo "from2000=$FROM2000 (inclusive 2000 blocks)"
curl -s -m 30 "$RPC" -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":42,\"method\":\"eth_getLogs\",\"params\":[{\"fromBlock\":\"$FROM2000\",\"toBlock\":\"$TO\",\"topics\":[\"0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f\"]}]}"; echo
# Gas-loop fixed: JUMPDEST at pc 2, dest=0x02. 1M iters.
# bytes: 6000 5b 600101 80 610f4240 10 6002 57 60006000f3
echo "=== eth_estimateGas gas-loop 1M iters fixed ==="
curl -s -m 120 "$RPC" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id\":43,"method":"eth_estimateGas","params":[{"from":"0x0000000000000000000000000000000000000000","data":"0x60005b60010180610f42401060025760006000f3"}]}'; echo
date -u '+PROBE5_END %Y-%m-%dT%H:%M:%SZ'
