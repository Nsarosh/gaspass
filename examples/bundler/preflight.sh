#!/bin/sh
# GasPass bundler preflight — read-only checks BEFORE starting Rundler.
#
# Why: the most common self-host failure on Pharos Atlantic is pointing
# the bundler at an RPC endpoint without the Debug API
# (debug_traceCall). The public RPC does not expose it
# (docs/BUNDLER.md §3), and without this check you only find out from
# container logs after `docker compose up`. This script answers, in
# seconds and with no transaction, no wallet and no key:
#
#   1. NODE_HTTP is set (its value is never printed — it may carry an
#      API key in the URL).
#   2. The endpoint answers eth_chainId = 0xa8231 (688689, Atlantic).
#   3. EntryPoint v0.7.0 code exists at the canonical address.
#   4. debug_traceCall with callTracer answers (safe-mode simulation
#      prerequisite; see the tracer caveat printed on success).
#   5. Docker + Compose are present (warning only — the RPC checks
#      above are the gating ones).
#
# Usage:
#   NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
#     sh examples/bundler/preflight.sh
#
# Exit 0 = all gating checks pass; exit 1 = at least one failed.
# This script sends only read-only JSON-RPC (eth_chainId, eth_getCode,
# debug_traceCall on a no-op call). It reads no private key and sends
# no transaction.

set -u

ENTRY_POINT="0x0000000071727De22E5E9d8BAf0edAc6f37da032"
FAIL=0

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; FAIL=1; }
warn() { echo "WARN: $1"; }

rpc() {
  # rpc <method> <params-json> — prints the raw JSON-RPC response.
  # NODE_HTTP is passed to curl only; never echoed.
  curl -s --max-time 15 -X POST "$NODE_HTTP" \
    -H 'content-type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}" 2>/dev/null
}

if [ -z "${NODE_HTTP:-}" ]; then
  fail "NODE_HTTP is not set. Set it to an Atlantic RPC endpoint WITH the Debug API (the public RPC https://atlantic.dplabs-internal.com has no debug_traceCall and will not work in safe mode — docs/BUNDLER.md §3)."
  echo "VERDICT: FAIL — fix the item above, then re-run. Nothing was sent."
  exit 1
fi
pass "NODE_HTTP is set (value not printed)"

command -v curl >/dev/null 2>&1 || { fail "curl not found on PATH"; echo "VERDICT: FAIL"; exit 1; }

# 1. Chain ID must be Atlantic 688689 (0xa8231). 688688 is a known
#    docs typo; a bundler configured for it signs for the wrong chain.
RESP=$(rpc eth_chainId '[]')
case "$RESP" in
  *'"result":"0xa8231"'*|*'"result": "0xa8231"'*)
    pass "eth_chainId = 0xa8231 (688689, Pharos Atlantic)" ;;
  *'"result"'*)
    fail "eth_chainId answered but is not 0xa8231 (688689). Wrong chain — do not start the bundler against this endpoint." ;;
  *)
    fail "eth_chainId did not answer (endpoint unreachable, wrong URL, or auth rejected). Check NODE_HTTP; the value is intentionally not printed here." ;;
esac

# 2. EntryPoint v0.7.0 must have code at the canonical address.
RESP=$(rpc eth_getCode "[\"$ENTRY_POINT\",\"latest\"]")
case "$RESP" in
  *'"result":"0x"'*|*'"result": "0x"'*)
    fail "eth_getCode: no code at EntryPoint $ENTRY_POINT on this endpoint — not Atlantic, or the endpoint is not synced." ;;
  *'"result":"0x'*|*'"result": "0x'*)
    pass "EntryPoint v0.7.0 code present at $ENTRY_POINT" ;;
  *)
    fail "eth_getCode did not return code for the EntryPoint (endpoint error)." ;;
esac

# 3. debug_traceCall (callTracer) — the safe-mode simulation gate.
#    A no-op call to the EntryPoint address; read-only, no state change.
RESP=$(rpc debug_traceCall "[{\"from\":\"0x0000000000000000000000000000000000000001\",\"to\":\"$ENTRY_POINT\",\"data\":\"0x\"},\"latest\",{\"tracer\":\"callTracer\"}]")
case "$RESP" in
  *'"error"'*)
    fail "debug_traceCall is not available on this endpoint. Safe-mode ERC-7562 simulation cannot run here (this is the expected result on the public Atlantic RPC). Use a Debug-API endpoint (e.g. Alchemy Pharos RPC) or a self-hosted node with debug methods enabled — docs/BUNDLER.md §3.1. The time-boxed smoke override (compose.smoke.yml) skips this gate for a first loopback smoke test only." ;;
  *'"result"'*)
    pass "debug_traceCall (callTracer) answers on this endpoint"
    echo "      Caveat: callTracer answering does not by itself prove Rundler's simulation tracer works here — Pharos docs state only callTracer is supported where debug methods are enabled (docs/BUNDLER.md §3.1). Confirm in the first smoke test; do not assume it." ;;
  *)
    fail "debug_traceCall gave no usable response (endpoint error or timeout)." ;;
esac

# 4. Docker / Compose presence — warning only.
if command -v docker >/dev/null 2>&1; then
  if docker compose version >/dev/null 2>&1; then
    pass "docker + compose plugin present"
  else
    warn "docker present but 'docker compose' not available — install the Compose plugin before starting the bundler."
  fi
else
  warn "docker not found — needed to run examples/bundler/compose.yml (the RPC checks above still stand)."
fi

echo
if [ "$FAIL" -eq 0 ]; then
  echo "VERDICT: PASS — endpoint is Atlantic, EntryPoint present, Debug API answers."
  echo "Next (docs/BUNDLER.md §0): supply a funded TESTNET-ONLY builder key and run"
  echo "  docker compose -f examples/bundler/compose.yml up -d"
  echo "then smoke-test eth_supportedEntryPoints / eth_chainId on http://127.0.0.1:3000."
  exit 0
else
  echo "VERDICT: FAIL — do not start the bundler yet; fix the FAIL item(s) above."
  echo "No transaction was sent and no key was read."
  exit 1
fi
