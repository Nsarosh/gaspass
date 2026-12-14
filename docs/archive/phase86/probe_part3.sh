#!/bin/bash
# Part 3: cosmostation endpoint + logs-range redo + gas-loop per-tx-limit probe
date -u '+PROBE3_START %Y-%m-%dT%H:%M:%SZ'
COS="https://rpc.evm.pharos.testnet.cosmostation.io"
echo "=== COSMOSTATION eth_chainId ==="
curl -s -m 20 "$COS" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'; echo " rc=$?"
echo "=== COSMOSTATION eth_blockNumber ==="
curl -s -m 20 "$COS" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"eth_blockNumber","params":[]}'; echo " rc=$?"
echo "=== COSMOSTATION debug_traceCall callTracer ==="
curl -s -m 20 "$COS" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":3,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"callTracer"}]}'; echo " rc=$?"
echo "=== COSMOSTATION debug_traceCall JS tracer ==="
curl -s -m 20 "$COS" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":4,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"{fault:function(){},step:function(){},result:function(){return {};}}"}]}'; echo " rc=$?"
echo "=== COSMOSTATION DNS/TLS check ==="
getent hosts rpc.evm.pharos.testnet.cosmostation.io; curl -s -m 10 -o /dev/null -w 'https_code=%{http_code} time=%{time_total}s\n' "$COS" || echo "curl failed rc=$?"
date -u '+PROBE3_END %Y-%m-%dT%H:%M:%SZ'
