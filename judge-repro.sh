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
#                               quickstart / scoped-grant / preflight-CLI
#                               suites only (sdk/vitest.judge.config.ts:
#                               no Anvil, no forge artifacts, no
#                               submodule needed)
#   5. evidence parity          preflight CLI against the recorded
#                               ChallengeSponsor Decision cases A/B/C,
#                               exact edge, over edge, gas-limit cap
#   6. claims + preview matrix  offline re-derivation of every recorded
#                               wei identity (incl. the op2-op5 I1
#                               aggregate) + willPay preview matrix
#   7. boundary-proof pins      docs/BOUNDARY_PROOF.md still carries the
#                               exact A/B hashes, I1 totals and the
#                               unfunded-sponsor statement; doc-claims
#                               gate when python3 is available
#                               (otherwise the step is recorded
#                               SKIP — never folded into PASS —
#                               and the verdict says PASS WITH
#                               SKIP, not 7/7; that python3-missing
#                               case is the ONLY documented skip —
#                               an unexpected exit 3 from any step
#                               is recorded FAIL, not SKIP)
#
# JUDGE_REPRO_OFFLINE=1 makes step 2 fail fast with a clear message
# instead of attempting a network install when SDK dependencies are
# not already present.
#
# Pinned runtime (docs/QUICKSTART.md §0): Node 22 via .nvmrc (the
# major CI runs; Node >= 20.19 is the floor for this script alone),
# dependencies from the committed sdk/package-lock.json, or the
# container path: docker build -f Dockerfile.judge-repro .
#
# Honest verdict: every step is reported PASS/SKIP/FAIL, any failure makes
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
SKIPS=0
# The ONLY documented skip in this script: step 7's doc-claims gate
# needs python3, and QUICKSTART promises the judge path works without
# it — so run_boundary_pins sets SKIP_REASON to that exact reason and
# returns 3. step() honours exit 3 as SKIP only when SKIP_REASON was
# set by the step itself; an exit 3 from any other step (or without
# the documented reason) is an unexpected failure, recorded FAIL —
# never a silent PASS WITH SKIP.
SKIP_REASON=''

step() {
  # step <name> <command...> — run, record PASS/FAIL, keep going so the
  # final summary shows every step's real result.
  local name="$1"
  shift
  echo
  echo "=== ${name} ==="
  echo "\$ $*"
  SKIP_REASON=''
  "$@"
  local code=$?
  STEP_NAMES+=("$name")
  if [ "$code" -eq 0 ]; then
    STEP_RESULTS+=("PASS")
    echo "--- PASS: ${name}"
  elif [ "$code" -eq 3 ] && [ -n "$SKIP_REASON" ]; then
    # Documented skip (audit-fix S3): recorded as SKIP, never folded
    # into PASS — the summary and verdict must not claim 7/7 when a
    # gate did not run.
    STEP_RESULTS+=("SKIP (${SKIP_REASON})")
    SKIPS=$((SKIPS + 1))
    echo "--- SKIP: ${name} (${SKIP_REASON})"
  else
    # Includes exit 3 without the documented SKIP_REASON: an
    # unexpected exit code is a failure, not a skip.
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
  if [ "${JUDGE_REPRO_OFFLINE:-}" = '1' ]; then
    echo "JUDGE_REPRO_OFFLINE=1 but SDK dependencies are not installed."
    echo "Run once with network (npm --prefix sdk ci), then re-run offline."
    return 1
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
  grep -Fq 'verdict=reconciled checks: 24 pass, 0 fail, 0 unknown' "$out" || ok=1
  grep -Fq 'verdict=reconciled checks: 22 pass, 0 fail, 0 unknown' "$out" || ok=1
  grep -Fq 'Tamper check: quota-after +1 wei -> verdict=mismatch' "$out" || ok=1
  grep -Fq 'Quickstart OK' "$out" || ok=1
  rm -f "$out"
  if [ "$ok" -ne 0 ]; then
    echo "quickstart output did not contain every pinned claim (see above)"
    return 1
  fi
  echo "quickstart pinned claims verified: exact edge Decision 0 / quotaAfter 0;"
  echo "over edge Decision 9 / shortfall 100,000 wei; boundary reconciled 24/0/0;"
  echo "control reconciled 22/0/0; 1-wei tamper -> mismatch."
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
  # Real allowlist: changing the target without allowlisting it must
  # reject (recorded-evidence default list), never assumed-pass.
  parity_case 'unlisted target rejects (real allowlist)' 2 \
    'Allowlist (recorded-evidence-default)' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02 \
    --target 0x000000000000000000000000000000000000dEaD || ok=1
  parity_case 'tx-data run(0) + proof bundle (exact model, unsigned hash)' 0 \
    '"boundaryMarginWei": "19850000000000000"' \
    --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02 \
    --tx-data 0xa444f5e90000000000000000000000000000000000000000000000000000000000000000 \
    --proof-bundle || ok=1
  return "$ok"
}

run_claims() {
  node scripts/verify-claims.mjs && node scripts/willpay-preview-matrix.mjs
}

run_boundary_pins() {
  # The one-page boundary proof must not drift from the recorded
  # evidence: pin the exact hashes/totals/status a reviewer spot-checks.
  local doc='docs/BOUNDARY_PROOF.md' ok=0 pin
  for pin in \
    '0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d' \
    '0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61' \
    'https://atlantic.pharosscan.xyz/tx/0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d' \
    '2,536,130' '1,119,249' '3,655,379' \
    '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' \
    '0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8' \
    '204.999772581' 'funding' 'UNKNOWN' \
    'claims: 99 pass, 0 fail (20 claims)'; do
    if ! grep -Fq "$pin" "$doc"; then
      echo "FAIL boundary pin missing from ${doc}: ${pin}"
      ok=1
    fi
  done
  [ "$ok" -eq 0 ] && echo "boundary pins verified in ${doc} (A/B hashes + explorer link, I1 totals, funded sponsor lock tx + locked-after figure)."
  if command -v python3 >/dev/null 2>&1; then
    python3 scripts/check_doc_claims.py || ok=1
  else
    echo "SKIP doc-claims gate: python3 not on PATH (explicit skip; run"
    echo "     python3 scripts/check_doc_claims.py where python3 exists)."
    # Pins passed but the gate did not run: report SKIP (exit 3 +
    # the documented SKIP_REASON step() requires), not PASS. A pin
    # failure still wins (exit 1).
    if [ "$ok" -eq 0 ]; then
      SKIP_REASON='doc-claims gate did not run: python3 not on PATH'
      return 3
    fi
  fi
  return "$ok"
}

if [ "${1:-}" = '--help' ] || [ "${1:-}" = '-h' ]; then
  sed -n '2,50p' "$0" | sed 's/^# \{0,1\}//'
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
step '7. Boundary-proof pins + doc-claims gate' run_boundary_pins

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
  if [ "$SKIPS" -gt 0 ]; then
    echo "  VERDICT: PASS WITH SKIP — ${SKIPS} step(s) had a sub-check that did NOT run (see SKIP above); this is not a full 7/7."
  else
    echo "  VERDICT: PASS — quickstart, curated tests and evidence parity all verified."
  fi
  echo "  Spot-check on the explorer (docs/BOUNDARY_PROOF.md):"
  echo "    A run(0) status 0: https://atlantic.pharosscan.xyz/tx/0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d"
  echo "    B run(1) status 1: https://atlantic.pharosscan.xyz/tx/0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61"
  echo "  Then read the limits before scoring depth: docs/LIMITATIONS.md"
  echo "====================================================="
  exit 0
fi
echo "  VERDICT: FAIL — ${FAILURES} step(s) failed (see above). Nothing was skipped or faked."
echo "====================================================="
exit 1
