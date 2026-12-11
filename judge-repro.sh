#!/usr/bin/env bash
# judge-repro.sh — GasPass one-command judge reproduction (Phase 8.5.97).
#
# From a fresh clone, at the repo root:
#
#     ./judge-repro.sh
#
# Runs, in order:
#   1. environment check        Node >= 20.19 (SDK engines floor), npm present
#   2. SDK install if needed    `npm --prefix sdk ci` — the ONE step that
#                               may need network access; everything after
#                               it runs offline. Skipped when the SDK
#                               dependencies are already installed.
#   3. offline quickstart       simulation exact/over edge + wei-exact
#                               receipt reconciliation of the two recorded
#                               Atlantic transactions + 1-wei tamper check
#   4. curated fast tests       simulation / explainability / reconcile /
#                               quickstart / preflight-CLI suites only
#                               (sdk/vitest.judge.config.ts: no Anvil, no
#                               forge artifacts, no submodule needed)
#   5. evidence parity          preflight CLI against the recorded
#                               ChallengeSponsor Decision cases A/B/C,
#                               exact edge, over edge, gas-limit cap
#
# Honest verdict: every step is reported PASS/FAIL, any failure makes
# the final verdict FAIL and the exit code non-zero. Nothing is
# skipped silently and no step is faked. This script sends no
# transaction, needs no wallet/signing/secrets, and does not run the
# full Foundry/app/SDK suites (docs/QUICKSTART.md §3 for those).
# Target runtime: under 5 minutes including a cold install.

set -uo pipefail
cd "$(dirname "$0")"

START_SECONDS=$SECONDS
STEP_NAMES=()
STEP_RESULTS=()
FAILURES=0

step() {
  # step <name> <command...> — run, record PASS/FAIL, keep going so the
  # final summary shows every step's real result.
  local name="$1"
  shift
  echo
  echo "=== ${name} ==="
  echo "\$ $*"
  if "$@"; then
    STEP_NAMES+=("$name")
    STEP_RESULTS+=("PASS")
    echo "--- PASS: ${name}"
  else
    local code=$?
    STEP_NAMES+=("$name")
    STEP_RESULTS+=("FAIL (exit ${code})")
    FAILURES=$((FAILURES + 1))
    echo "--- FAIL: ${name} (exit ${code})"
  fi
}

check_environment() {
  command -v node >/dev/null 2>&1 || { echo "node not found on PATH (need Node >= 20.19)"; return 1; }
  command -v npm >/dev/null 2>&1 || { echo "npm not found on PATH"; return 1; }
  echo "node $(node --version), npm $(npm --version)"
  node -e '
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (!(major > 20 || (major === 20 && minor >= 19))) {
      console.error(`Node >= 20.19 required (sdk/package.json engines), got ${process.version}`);
      process.exit(1);
    }
    console.log(`Node ${process.version} satisfies >= 20.19`);
  '
}

install_sdk_if_needed() {
  if [ -x sdk/node_modules/.bin/tsx ] && [ -x sdk/node_modules/.bin/vitest ]; then
    echo "SDK dependencies already installed (sdk/node_modules present) — skipping install."
    echo "Everything from here runs offline."
    return 0
  fi
  echo "Installing SDK dependencies from the committed lockfile."
  echo "NOTE: this one step may need network access; every later step is offline."
  npm --prefix sdk ci --no-audit --no-fund
}

run_quickstart() {
  local out
  out="$(mktemp)"
  # The example asserts every value itself and exits non-zero on any
  # mismatch; the greps below additionally pin the printed claims so a
  # silently-empty or drifted output cannot pass.
  if ! npm --prefix sdk run --silent example:quickstart 2>&1 | tee "$out"; then
    rm -f "$out"
    return 1
  fi
  local ok=0
  grep -Fq 'verdict=accept decision=0 (Approved) quotaAfter=0 wei' "$out" || ok=1
  grep -Fq 'verdict=reject decision=9 (InsufficientBudget) quotaAfter=-100000 wei' "$out" || ok=1
  grep -Fq 'verdict=reconciled checks: 23 pass, 0 fail, 0 unknown' "$out" || ok=1
  grep -Fq 'verdict=reconciled checks: 21 pass, 0 fail, 0 unknown' "$out" || ok=1
  grep -Fq 'Tamper check: quota-after +1 wei -> verdict=mismatch' "$out" || ok=1
  grep -Fq 'Quickstart OK' "$out" || ok=1
  rm -f "$out"
  if [ "$ok" -ne 0 ]; then
    echo "quickstart output did not contain every pinned claim (see above)"
    return 1
  fi
  echo "quickstart pinned claims verified: exact edge Decision 0 / quotaAfter 0;"
  echo "over edge Decision 9 / shortfall 100,000 wei; boundary reconciled 23/0/0;"
  echo "control reconciled 21/0/0; 1-wei tamper -> mismatch."
}

run_curated_tests() {
  # Offline subset only — see sdk/vitest.judge.config.ts. The full SDK
  # suite additionally needs Anvil + forge artifacts (QUICKSTART §3).
  (cd sdk && ./node_modules/.bin/vitest run \
    --config vitest.judge.config.ts \
    test/simulate.test.ts \
    test/explain.test.ts \
    test/reconcile.test.ts \
    test/quickstart.test.ts \
    test/scoped-grant.test.ts \
    test/preflight-cli.test.ts)
}

# One preflight parity case: <label> <expected-exit> <expected-substring> <args...>
parity_case() {
  local label="$1" expected_exit="$2" expected="$3"
  shift 3
  local out code
  out="$(npm --prefix sdk run --silent preflight -- "$@" 2>&1)"
  code=$?
  if [ "$code" -ne "$expected_exit" ]; then
    echo "FAIL ${label}: exit ${code}, expected ${expected_exit}"
    echo "$out" | head -n 6
    return 1
  fi
  if ! printf '%s\n' "$out" | grep -Fq "$expected"; then
    echo "FAIL ${label}: output missing: ${expected}"
    echo "$out" | head -n 6
    return 1
  fi
  echo "PASS ${label} (exit ${code}): ${expected}"
}

run_evidence_parity() {
  # Recorded ChallengeSponsor checkPayment outcomes (Session 2 evidence,
  # block 34,405,378; maxGasLimitPerTx 300,000). Preflight only — the
  # CLI sends no transaction.
  local ok=0
  parity_case 'A 150k x 1gwei quota 0.02' 0 \
    'Verdict: accept  Decision 0 (Approved)' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02 || ok=1
  parity_case 'A quota after 0.01985' 0 \
    'Quota after: 19850000000000000 wei (0.01985 PROS)' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02 || ok=1
  parity_case 'B 150k x 1gwei quota 0.01 leaves 0.00985' 0 \
    'Quota after: 9850000000000000 wei (0.00985 PROS)' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0.01 || ok=1
  parity_case 'C zero quota' 2 \
    'Verdict: reject  Decision 9 (InsufficientBudget)' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0 || ok=1
  parity_case 'exact edge 100k x 200gwei == quota' 0 \
    'Quota after: 0 wei (0 PROS)  (exact quota edge)' \
    --gas-limit 100000 --fee-gwei 200 --quota-pros 0.02 || ok=1
  parity_case 'over edge fee +1 wei, shortfall 100,000 wei' 2 \
    'shortfall=100000 wei' \
    --gas-limit 100000 --max-fee-per-gas-wei 200000000001 --quota-pros 0.02 || ok=1
  parity_case 'gasLimit 300,001 over cap' 2 \
    'Verdict: reject  Decision 8 (GasLimitTooHigh)' \
    --gas-limit 300001 --fee-gwei 1 --quota-pros 0.02 || ok=1
  return "$ok"
}

run_claims() {
  node scripts/verify-claims.mjs && node scripts/willpay-preview-matrix.mjs
}

if [ "${1:-}" = '--help' ] || [ "${1:-}" = '-h' ]; then
  sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
fi
if [ $# -ne 0 ]; then
  echo "judge-repro.sh takes no arguments (try --help)" >&2
  exit 1
fi

echo "GasPass judge repro — one command, offline after the one-time install."
echo "No transaction sent, no wallet, no signing, no secrets."

step '1. Environment (Node >= 20.19)' check_environment
step '2. SDK install (only if needed; may need network once)' install_sdk_if_needed
step '3. Offline quickstart (simulation + receipt reconciliation)' run_quickstart
step '4. Curated fast tests (simulate/explain/reconcile/quickstart/preflight)' run_curated_tests
step '5. Evidence parity via preflight CLI (Decisions 0/8/9)' run_evidence_parity
step '6. Claims + willPay preview matrix (offline re-derivation)' run_claims

ELAPSED=$((SECONDS - START_SECONDS))
echo
echo "================ Judge repro summary ================"
for i in "${!STEP_NAMES[@]}"; do
  printf '  %-4s %s\n' "${STEP_RESULTS[$i]%% *}" "${STEP_NAMES[$i]}"
  if [ "${STEP_RESULTS[$i]}" != 'PASS' ]; then
    printf '       (%s)\n' "${STEP_RESULTS[$i]}"
  fi
done
echo "  Elapsed: ${ELAPSED}s"
if [ "$FAILURES" -eq 0 ]; then
  echo "  VERDICT: PASS — quickstart, curated tests and evidence parity all verified."
  echo "====================================================="
  exit 0
fi
echo "  VERDICT: FAIL — ${FAILURES} step(s) failed (see above). Nothing was skipped or faked."
echo "====================================================="
exit 1
