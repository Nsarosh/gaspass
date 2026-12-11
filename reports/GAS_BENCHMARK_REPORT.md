# Gas Benchmark Report — GasPass Phase 8.5.78, Feature 5 (Sergeant S3)

**Measured:** 2026-12-11, Forge 1.10.1, solc 0.8.24, optimizer on
(200 runs). Per-op numbers are `gasleft()` deltas inside
`tests/quota-proof/QuotaProofGas.t.sol` (13/13 pass); the full-op
numbers are from `QuotaProofScenarios.t.sol`. Log:
`s3/logs/quota_proof_rerun.log`.
**Baseline (8.5.66, from `s3/logs/baseline_full_suite.log`):**
`ReservationGas.t.sol` — postOp with stream+reservation 10,283,067
(floor test); reserve→markValidated→release→settle 896,251;
validate+postOp with reservation 1,068,983; without 537,282.
`GasProfiles.t.sol` — validate baseOnly 232,204; withStream 589,508;
postOp baseOnly 644,680; withStream 1,006,606;
harnessProfileValidatesAndSettles 713,234.

## Per-operation costs (this phase, quota-proof suite)

| Operation | Gas | Notes |
|---|---|---|
| Full op (reserve + validate + postOp) | **1,118,202** | reserve 354,810 + validate 226,866 + postOp 536,526 |
| `reserve` (first write) | 354,810 | cold aggregates |
| `reserve` (second write, warm aggregates) | 294,986 | |
| `reserve` at exact boundary (QP16) | 350,568 | |
| `validatePaymasterUserOp` (with reservation) | 226,877 | |
| `validatePaymasterUserOp` (no reservation) | 230,588 | |
| `postOp` (with reservation) | 536,559 | |
| `postOp` (no reservation) | 459,369 | |
| `markValidated` | 30,949 | |
| `settle` (direct, paymaster caller) | 112,613 | |
| `release` | 76,050 | |
| `releaseAll` (10 holds) | 419,036 | ~42k per hold |
| `releaseExpired` | 76,007 | |
| `getRemainingQuota` (view) | 16,496 | |
| `getRemainingBudget` (view) | 11,959 | |
| `getRemainingDailySpend` (view) | 11,938 | |
| `reservedFor` (view) | 11,938 | |
| `reservedForExcluding` (view) | 35,777 | |

## Baseline vs new (same operations, before vs after S1/S2)

The quota-proof suite adds **no production contract bytes**: the
paymaster, lib, registry, defender, and reservation contracts are
unchanged by Feature 5 (test + script code only). The per-op numbers
above are therefore *new measurements of existing paths*, not a
before/after delta of changed code. Comparison against the 8.5.66
baseline profiles:

- Validate baseOnly: baseline 232,204 vs this phase 226,866–230,588
  (within noise; the reservation path is slightly cheaper than the
  baseline's baseOnly profile because the harness profiles differ in
  setup, not because validation got cheaper).
- Validate+postOp with reservation: baseline 1,068,983 vs this phase
  763,392 (226,866 + 536,526) — the baseline figure is a whole
  test-function gas (includes setUp and assertions), the new figure is
  a `gasleft()` delta of the two calls only. **Not directly
  comparable; do not quote as an improvement.** The honest comparison
  is: no production code changed in these paths, so their gas is
  unchanged; the new numbers are finer-grained measurements of the same
  paths.
- Anvil real-tx check: QP01 reserve gasUsed **344,514** (receipt
  `s3/evidence/anvil/receipt_qp01.json`) vs forge 354,810 — Anvil's
  metering differs slightly from forge's; same order, ~3% lower.

## S1 engine gas (measured by S1, 2026-12-11 — cited, not re-measured by S3)

From `s1/QUOTA_ENGINE_SPEC.md` §9 and S1's probe logs
(`s1/test_consume_trace.log`, `s1/test_probe.log`, `s1/test_gas_vv.log`):

| Call | First-write | Steady-state |
|---|---|---|
| `engine.check(...)` fully configured | — | 107,855 |
| `engine.consume(...)` fully configured | 243,164 | 123,464 |
| `engine.consume(...)` realistic (sponsor budget only) | 88,010 | — |
| `engine.consume(...)` full, steady (probe) | — | 64,514 |
| `engine.consume(...)` no-autoRelease, steady (probe) | — | 34,513 |
| `engine.consume(...)` empty body (probe) | — | 23,852 |
| `defender.recordSpend` engine wired | 288,612 | 147,312 |

Stipends in the tree **as it stands** (the binding constraint behind
the QP03 live-feed defect):

| Stipend | Value | Covers |
|---|---|---|
| lib `VALIDATION_DEFENDER_CALL_GAS` | 100,000 | defender `checkQuota` + engine `check` (60k) |
| lib `POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS` | 60,000 | defender `recordSpend` + engine `consume` (25k) |
| defender `QUOTA_ENGINE_CHECK_CALL_GAS` | 60,000 | engine `check` (fully configured: 107,855 — does NOT fit) |
| defender `QUOTA_ENGINE_CONSUME_CALL_GAS` | 25,000 | engine `consume` (realistic first-write: 88,010 — does NOT fit) |

Measured in the QP03 trace (`s3/logs/qp03_diagnose.log`): the
defender's `recordSpend` is called with 60,000 gas, spends ~59,265 on
its own bookkeeping, and forwards `consume` with **735 gas** → `OutOfGas`.
Even an empty-body `consume` needs 23,852 gas, so the forward cannot
succeed in any configuration while the lib stipend is 60,000.
S1's spec §9 describes raised stipends (150k/300k/250k/350k), but the
code keeps the 8.5.76 values: the raise was tried and reverted because
postOp with a 350k recordSpend stipend measures 730,821 > the 650,000
postOp allocation (CH-48 burning-defender bound). The fully-configured
`check` (107,855) likewise does not fit the 60k check stipend — a
fully configured engine denies every validation (fail-closed).

## Deployment sizes (S1 Phase 0 baseline, unchanged by Feature 5)

GasPassPaymaster 23,520 B locally and live on Atlantic (**1,056 B
EIP-170 margin**; the earlier 24,562 B / 14 B figure was stale and is
retired — corrected 8.5.81); GasPassPaymasterLib
22,545 B; Registry 16,937 B; Defender 10,893 B; Reservation 10,876 B;
StreamController 5,947 B. Feature 5 adds zero bytes to any of these.

## Honest caveats

- Forge `gasleft()` deltas and whole-test-function gas are not the
  same unit; baseline comparisons above are labelled where they are
  not commensurable.
- The S1 engine numbers are S1's measurements, cited here for the
  stipend analysis; S3 verified only the live-feed failure (trace) and
  the 735-gas allocation, not S1's full gas table.
- The full gas-report (`forge test --gas-report`) for the whole suite
  is part of the final battery, which awaits the coordinator's signal.
