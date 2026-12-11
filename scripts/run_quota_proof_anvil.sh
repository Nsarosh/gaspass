#!/usr/bin/env bash
# Quota Proof - Anvil simulation runner (Phase 8.5.78, Feature 5, S3)
#
# Runs the reserve-level quota-proof scenarios as REAL transactions on a
# local Anvil instance and records, per scenario: setup, command, expected
# outcome, actual outcome, transaction hash, receipt (status/gas/logs),
# and before/after state. Evidence lands in
#   ~/workspace/8578-feature-expansion/s3/evidence/anvil/
#
# LOCAL ANVIL ONLY. Uses Anvil's well-known test account keys (public,
# funded only on local Anvil). Never point this at a live network.
# No live transactions, no deployment records touched.
#
# Usage: ./run_quota_proof_anvil.sh   (run from the worktree root)

set -u
export PATH="$HOME/.foundry/bin:$PATH"

WORKTREE="$(cd "$(dirname "$0")/.." && pwd)"
EVIDENCE="$HOME/workspace/8578-feature-expansion/s3/evidence/anvil"
LOG="$HOME/workspace/8578-feature-expansion/s3/logs/anvil_sim.log"
mkdir -p "$EVIDENCE" "$(dirname "$LOG")"
: > "$LOG"
exec > >(tee -a "$LOG") 2>&1

RPC="http://127.0.0.1:8545"
# Anvil account #0 (owner/broadcaster), #1 (stranger for permissionless sweep).
KEY_OWNER="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
KEY_STRANGER="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
ADDR_OWNER="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
ADDR_STRANGER="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

WORST=1170000000000000        # 1_170_000 gwei in wei (one op worst case)
SETTLED=970000000000000       # 0.00097 ether
ZERO32="0x0000000000000000000000000000000000000000000000000000000000000000"

cd "$WORKTREE" || exit 1

echo "=== Quota Proof Anvil simulation ==="
echo "worktree: $WORKTREE"
echo "evidence: $EVIDENCE"

# --- Start Anvil ------------------------------------------------------------
anvil --port 8545 --silent > "$EVIDENCE/anvil.log" 2>&1 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null; wait $ANVIL_PID 2>/dev/null' EXIT
for _ in $(seq 1 30); do cast client --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
cast client --rpc-url "$RPC" >/dev/null || { echo "FATAL: anvil did not start"; exit 1; }
echo "anvil up (pid $ANVIL_PID)"

# --- Deploy system + policies ----------------------------------------------
echo "--- deploying system (forge script, broadcast to Anvil) ---"
DEPLOY_OUT="$EVIDENCE/deploy.log"
# --sender pins the simulation sender to the owner: forge script's
# dry-run otherwise executes as its default sender (0x7f22...), which
# is not the owner of the deployed contracts, so owner-only setup
# calls (setReserver, depositToEntryPoint) revert in simulation.
forge script scripts/QuotaProofSim.s.sol:QuotaProofSim --rpc-url "$RPC" --broadcast \
    --sender "$ADDR_OWNER" --private-key "$KEY_OWNER" > "$DEPLOY_OUT" 2>&1 || { echo "FATAL: deploy script failed"; tail -30 "$DEPLOY_OUT"; exit 1; }

get_addr() { grep -oP "QP_ADDR $1=\K\S+" "$DEPLOY_OUT" | head -1; }
REGISTRY=$(get_addr registry)
RESERVATION=$(get_addr reservation); ENTRYPOINT=$(get_addr entryPoint)
USER=$(get_addr user); USER2=$(get_addr user2)
POL_TIGHT=$(get_addr policyTight); POL_DEFAULT=$(get_addr policyDefault)
POL_BUDGET=$(get_addr policyBudget); POL_MANDATORY=$(get_addr policyMandatory)
POL_BOUNDARY=$(get_addr policyBoundary); POL_SWEEP=$(get_addr policySweep)
{
  echo "registry=$REGISTRY"; echo "reservation=$RESERVATION"
  echo "entryPoint=$ENTRYPOINT"; echo "user=$USER"; echo "user2=$USER2"
  echo "policyTight=$POL_TIGHT"; echo "policyDefault=$POL_DEFAULT"; echo "policyBudget=$POL_BUDGET"
  echo "policyMandatory=$POL_MANDATORY"; echo "policyBoundary=$POL_BOUNDARY"
  echo "policySweep=$POL_SWEEP"
} > "$EVIDENCE/addresses.txt"
cat "$EVIDENCE/addresses.txt"

expiry() { echo $(( $(chain_ts) + 600 )); }
chain_ts() { # chain head timestamp (robust to evm_increaseTime)
  cast rpc eth_getBlockByNumber latest false --rpc-url "$RPC" 2>/dev/null \
    | python3 -c "import json,sys; print(int(json.load(sys.stdin)['timestamp'], 16))"
}
h() { cast keccak "$1"; }  # usage: h "qp02-a"

state() { # state <policy> <who> — prints the quota snapshot for one (policy, user)
  local P="$1" W="$2"
  echo "  remainingQuota=$(cast call "$REGISTRY" "getRemainingQuota(bytes32,address)(uint256)" "$P" "$W" --rpc-url "$RPC")"
  echo "  remainingBudget=$(cast call "$REGISTRY" "getRemainingBudget(bytes32)(uint256)" "$P" --rpc-url "$RPC")"
  echo "  userSpent=$(cast call "$REGISTRY" "getUserSpent(bytes32,address)(uint256)" "$P" "$W" --rpc-url "$RPC")"
  echo "  policySpent=$(cast call "$REGISTRY" "getPolicySpent(bytes32)(uint256)" "$P" --rpc-url "$RPC")"
  echo "  reservedFor=$(cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$P" "$W" --rpc-url "$RPC")"
  echo "  reservedByPolicy=$(cast call "$RESERVATION" "reservedByPolicy(bytes32)(uint256)" "$P" --rpc-url "$RPC")"
  echo "  liveCount=$(cast call "$RESERVATION" "liveReservationCount(bytes32,address)(uint256)" "$P" "$W" --rpc-url "$RPC")"
}

reserve() { # reserve <hash> <policy> <who> <amount> — sends the tx, prints hash+receipt path
  local H="$1" P="$2" W="$3" A="$4"
  local OUT="$EVIDENCE/tx_reserve_$(echo "$H" | cut -c3-10).json"
  if ! cast send "$RESERVATION" "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
    "$H" "$P" "$W" "$A" "$ZERO32" "$(expiry)" \
    --private-key "$KEY_OWNER" --rpc-url "$RPC" --json > "$OUT" 2>"$OUT.err"; then
    echo "  RESERVE FAILED for $H (see $OUT.err):" >&2
    head -3 "$OUT.err" >&2
    echo "$OUT"
    return 1
  fi
  echo "  txHash=$(python3 -c "import json;print(json.load(open('$OUT'))['transactionHash'])" 2>/dev/null || grep -oP '"transactionHash": "\K0x[0-9a-f]+' "$OUT")" >&2
  echo "$OUT"
}

expect_revert() { # expect_revert <label> <cast-send-args...>
  local LABEL="$1"; shift
  echo "--- $LABEL (expected: REVERT) ---"
  if cast send "$@" --private-key "$KEY_OWNER" --rpc-url "$RPC" > "$EVIDENCE/revert_$(echo "$LABEL" | tr ' /' '__').log" 2>&1; then
    echo "  RESULT: UNEXPECTED SUCCESS — see $EVIDENCE/revert_$(echo "$LABEL" | tr ' /' '__').log"
  else
    echo "  RESULT: reverted as expected"
    grep -oP "(revert reason:|Error:).*" "$EVIDENCE/revert_$(echo "$LABEL" | tr ' /' '__').log" | head -2 | sed 's/^/  /'
  fi
}

# ============ Scenario 1 (reserve leg): normal reservation ============
echo
echo "=== SCENARIO 1 (reserve leg): normal sponsorship reservation ==="
echo "BEFORE (default policy, user):"; state "$POL_DEFAULT" "$USER"
H1=$(h "qp01-anvil")
OUT=$(reserve "$H1" "$POL_DEFAULT" "$USER" "$WORST")
TX=$(python3 -c "import json;print(json.load(open('$OUT'))['transactionHash'])" 2>/dev/null || true)
echo "  reserve tx: $TX"
[ -n "$TX" ] && cast receipt "$TX" --rpc-url "$RPC" --json > "$EVIDENCE/receipt_qp01.json" 2>/dev/null
echo "AFTER:"; state "$POL_DEFAULT" "$USER"
cast call "$RESERVATION" "hasReservation(bytes32)(bool)" "$H1" --rpc-url "$RPC"

# ============ Scenario 2: user quota exceeded ============
echo
echo "=== SCENARIO 2: user quota exceeded (tight policy, perUserCap 0.0015 ether) ==="
echo "BEFORE:"; state "$POL_TIGHT" "$USER"
H2A=$(h "qp02-anvil-a"); H2B=$(h "qp02-anvil-b")
reserve "$H2A" "$POL_TIGHT" "$USER" "$WORST" >/dev/null
echo "  first reserve committed; reservedFor now:"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_TIGHT" "$USER" --rpc-url "$RPC"
expect_revert "QP02 second reserve over quota" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H2B" "$POL_TIGHT" "$USER" "$WORST" "$ZERO32" "$(expiry)"
echo "AFTER:"; state "$POL_TIGHT" "$USER"

# ============ Scenario 4: global budget exhausted ============
echo
echo "=== SCENARIO 4: global budget exhausted (sponsorBudget 0.0015 ether) ==="
echo "BEFORE:"; state "$POL_BUDGET" "$USER"
H4A=$(h "qp04-anvil-a"); H4B=$(h "qp04-anvil-b"); H4C=$(h "qp04-anvil-c")
reserve "$H4A" "$POL_BUDGET" "$USER" "$WORST" >/dev/null
expect_revert "QP04 second reserve over budget (same user)" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H4B" "$POL_BUDGET" "$USER" "$WORST" "$ZERO32" "$(expiry)"
expect_revert "QP04 second reserve over budget (user2, cross-user)" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H4C" "$POL_BUDGET" "$USER2" "$WORST" "$ZERO32" "$(expiry)"
echo "AFTER:"; state "$POL_BUDGET" "$USER"

# ============ Scenario 5: duplicate reservation ============
echo
echo "=== SCENARIO 5: duplicate reservation ==="
H5=$(h "qp05-anvil")
reserve "$H5" "$POL_DEFAULT" "$USER" "$WORST" >/dev/null
expect_revert "QP05 duplicate reserve" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H5" "$POL_DEFAULT" "$USER" "$WORST" "$ZERO32" "$(expiry)"

# ============ Scenario 6: concurrent reservation race ============
echo
echo "=== SCENARIO 6: concurrent reservation race ==="
echo "  (same-hash race on the tight policy: second caller loses)"
H6=$(h "qp06-anvil")
reserve "$H6" "$POL_TIGHT" "$USER2" "$WORST" >/dev/null
expect_revert "QP06 same-hash race" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H6" "$POL_TIGHT" "$USER2" "$WORST" "$ZERO32" "$(expiry)"
echo "  (quota race already shown in QP02: second distinct-hash reserve over the same quota reverts)"

# ============ Scenario 11: cancellation and re-reservation ============
echo
echo "=== SCENARIO 11: cancellation and re-reservation ==="
echo "BEFORE:"; state "$POL_DEFAULT" "$USER"
H11A=$(h "qp11-anvil-a"); H11B=$(h "qp11-anvil-b")
reserve "$H11A" "$POL_DEFAULT" "$USER" "$WORST" >/dev/null
echo "  reserved; now release (cancel) as the reserver:"
cast send "$RESERVATION" "release(bytes32)" "$H11A" --private-key "$KEY_OWNER" --rpc-url "$RPC" --json > "$EVIDENCE/tx_qp11_release.json" 2>/dev/null
echo "  reservedFor after release:"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_DEFAULT" "$USER" --rpc-url "$RPC"
expect_revert "QP11 same-hash re-reserve after cancel" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$H11A" "$POL_DEFAULT" "$USER" "$WORST" "$ZERO32" "$(expiry)"
reserve "$H11B" "$POL_DEFAULT" "$USER" "$WORST" >/dev/null
echo "  new-hash re-reserve succeeded; reservedFor:"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_DEFAULT" "$USER" --rpc-url "$RPC"

# ============ Scenario 14: monitor downtime (expiry sweep) ============
echo
echo "=== SCENARIO 14: monitor downtime — expired hold blocks, stranger sweep frees ==="
echo "  (no monitor runs against this Anvil instance at all)"
H14=$(h "qp14-anvil")
reserve "$H14" "$POL_SWEEP" "$USER2" "$WORST" >/dev/null
echo "  reservedFor (live hold on the sweep policy):"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_SWEEP" "$USER2" --rpc-url "$RPC"
echo "  advancing time 601s past the 600s expiry and mining:"
cast rpc evm_increaseTime 601 --rpc-url "$RPC" >/dev/null
cast rpc evm_mine --rpc-url "$RPC" >/dev/null
echo "  reservedFor (expired, unswept) — still counted (fail-closed):"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_SWEEP" "$USER2" --rpc-url "$RPC"
echo "  stranger (account #1) runs the permissionless sweep:"
cast send "$RESERVATION" "releaseExpired(bytes32)" "$H14" --private-key "$KEY_STRANGER" --rpc-url "$RPC" --json > "$EVIDENCE/tx_qp14_sweep.json" 2>/dev/null
echo "  sweep tx:"
python3 -c "import json;d=json.load(open('$EVIDENCE/tx_qp14_sweep.json'));print(' ',d.get('transactionHash'),'status',d.get('status'))" 2>/dev/null || cat "$EVIDENCE/tx_qp14_sweep.json"
echo "  reservedFor after sweep:"
cast call "$RESERVATION" "reservedFor(bytes32,address)(uint256)" "$POL_SWEEP" "$USER2" --rpc-url "$RPC"

# ============ Scenario 16: maximum budget boundary ============
echo
echo "=== SCENARIO 16: maximum budget boundary (exact-wei) ==="
echo "BEFORE (boundary policy: sponsorBudget == perUserCap == maxSpendPerTx == 0.00117 ether):"
state "$POL_BOUNDARY" "$USER"
H16=$(h "qp16-anvil")
reserve "$H16" "$POL_BOUNDARY" "$USER" "$WORST" >/dev/null
echo "  reservedByPolicy now:"
cast call "$RESERVATION" "reservedByPolicy(bytes32)(uint256)" "$POL_BOUNDARY" --rpc-url "$RPC"
expect_revert "QP16 boundary+1 wei" "$RESERVATION" \
  "reserve(bytes32,bytes32,address,uint256,bytes32,uint256)" \
  "$(h "qp16-anvil-b")" "$POL_BOUNDARY" "$USER" 1 "$ZERO32" "$(expiry)"
echo "AFTER:"; state "$POL_BOUNDARY" "$USER"

echo
echo "=== Anvil simulation complete ==="
echo "evidence dir: $EVIDENCE"
echo "log: $LOG"
ls -la "$EVIDENCE"
