# Phase 8.5.12 — Closer 12 Regression Results

**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11)
**Toolchain:** forge 1.10.1 (commit `7c15a1dd`), cast 1.10.1, node v24.22.1, npm 10.9.4
**Mode:** READ-ONLY. No source file was modified. `forge test` / `npx vitest` only regenerated gitignored build artifacts. Disposable probes ran in copies outside the repo (`~/workspace/tmp-gas12/`, `~/workspace/tmp-mut12/`).

## 1. Coordinator independent re-runs

| # | Command | Result |
|---|---|---|
| 1.1 | `forge test` (full suite) | **769 passed / 0 failed / 2 skipped (771 total), 49 suites, 133.15 s, exit 0** — matches the claimed 8.5.11 state exactly |
| 1.2 | `cd sdk && npx vitest run` | **142 passed (142), 11 files, exit 0** — matches exactly |
| 1.3 | `forge build --sizes` | Paymaster **24,490 B** (86 B margin); library 20,467 B; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B — matches 8.5.10 exactly |
| 1.4 | `forge test --match-test "test_p84_worstCase_validPath\|test_p84_postOp_worstCase_opReverted\|test_p84_postOp_worstCase_revokeTripwire_opReverted\|test_p84_postOp_worstCase_settleRevert" -vv` | **4/4 pass.** Validate worst case (M2): **297,329** in all 4 tests (deterministic). PostOp: valid path 596,858; opReverted **626,456**; tripwire 604,306; settle-revert 516,755. All under their floors. |
| 1.5 | Disposable copy `~/workspace/tmp-gas12/` — test (9) patched to `_measureValidateOn` (Method A), no floor assert, value logged | **Method A worst-case validate: 300,710 gas — BREACHES the 300k floor by 710 gas.** Reproduced exactly. (Repo untouched; probe lives only in the disposable copy.) |
| 1.6 | `forge test --match-test "test_oe1_drift\|test_R23_pauseDrainMeasurement" -vv` | **3/3 pass.** R-23: victim 398,726 gas / bundle 538,531 gas / net **−139,805 gwei**. Drift: `2722, 1030, 1030, 1030, 1030` (all positive; steady state +1,030 gas/op). |
| 1.7 | `forge test --match-contract "Phase8510Sergeant1Test\|Phase8510Sergeant2Test\|Phase8510Sergeant3Test\|Phase859SizeLimitTest"` | **45/45 pass** |
| 1.8 | `forge test --match-contract "Phase8511BrickDetectorTest\|Phase8511D3D6AdoptionTest"` | **8/8 pass** (6 detector + 2 adoption) |
| 1.9 | Ledger recount — `python3 ~/workspace/cl12-recount.py` (fresh script, parses `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §4.1–§4.4) | **160 ids — P 57 / C 50 / NP 14 / R 17 / S 13 / D 9** at 8.5.9; after CHG-13 C→P: **P 58 / C 49 / NP 14 / R 17 / S 13 / D 9** — claimed headline reproduced exactly; 160 unique ids, no duplicates |

## 2. Sergeant 1 re-runs (F-S1-1 + R-23)

| Command | Result |
|---|---|
| `forge test --match-contract Phase8511BrickDetectorTest -vv` | **6/6 pass.** Boundaries pinned to 1 wei (`SHORT_obs == −δ` healthy, `−δ − 1 wei` bricked, `H_halt` healthy vs `H_halt + 1 wei` shortfall halt). The bricked-above-δ test cross-checks the brick is real: `rebaselineDeposit()` on the 0.002-ether-bricked unit reverts `UnaccountedSurplus(-0.002 ether, 0.001 ether)`. |
| `forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv` | **1/1 pass.** Victim 398,726 gas / bundle 538,531 gas / net −139,805 gwei. Assertions confirmed by execution: cancel succeeds; victim charged; deposit falls by exactly the charge; zero `SpendSettled`; exactly one `PostOpRevertReason`; `settledSpent` unmoved; `SHORT_obs` rises by exactly the charge. |
| `forge test --match-test "test_oe1_directDeposit\|test_oe1_drift\|test_R23\|test_detector"` | **11/11 pass** (6 detector + 1 R-23 + 4 direct-deposit/drift). Drift logs: `2722, 1030, 1030, 1030, 1030` — the evidence for F12-S1-1. |

**Not re-run by S1:** the full suite and SDK vitest (out of S1's scope; covered by the coordinator §1.1–1.2).

## 3. Sergeant 2 re-runs (D-3–D-6 + accounting)

| Command | Result |
|---|---|
| `forge test --match-contract Phase8511D3D6AdoptionTest -vv` | **2/2 pass.** `test_d3_singleEpIdentityAcrossTransitions` (gas 1,371,859); `test_d3_epIsNotTheEscrowSetAside` (gas 39,111). |
| Mutation re-check in disposable copy `~/workspace/tmp-mut12/` (repo untouched): dropped `- int256(settledSpent)` from `expectedDeposit()` | **1 passed, 1 failed** — `test_d3_singleEpIdentityAcrossTransitions` FAILS with `11000000000000000000 != 10989618722000000000`, exactly the values quoted in the adoption doc. `test_d3_epIsNotTheEscrowSetAside` still passes under this mutation (it does not touch `settledSpent`). Mutation sensitivity verified for the identity test, not for the escrow test. Disposable copy left in place for inspection. |
| `forge test` (full suite) | **769 passed / 0 failed / 2 skipped (771 total), 49 suites, exit 0, 246.41 s** — matches the claimed state exactly. (A first attempt was lost to a runtime restart with an empty log; the figure is from a clean re-run.) |

## 4. Sergeant 3 re-runs (B2-9r + channel enumeration)

| Command | Result |
|---|---|
| `forge test --match-contract "Phase8510Sergeant1Test\|Phase8510Sergeant2Test\|Phase8510Sergeant3Test\|Phase859SizeLimitTest"` | **45/45 pass** (4 suites). Includes all CH-42 (4), CH-44 (4), CH-43 (6), CH-29 latch (9), CH-34 (3), CH-47 (3), CH-46 burning-pointer (4), CH-45 (5), CHG-13 (2), CH-29 tightening (1), size (4). |
| `forge test` (full suite) | **769 passed / 0 failed / 2 skipped (771 total), 49 suites, 246.91 s, exit 0** — matches exactly. (A first attempt was killed by a VM/runtime restart with an empty log; cleanly re-run.) The 2 skips are the live-gate skips in `NetworkSafetyGateRpc.t.sol` (correctly skipped; live tests prohibited). |
| `cd sdk && npx vitest run` | **142 passed (142), 11 files, exit 0** — matches exactly. |
| `forge build --sizes` | Paymaster **24,490 B** (86 B margin); library 20,467 B; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B — matches 8.5.10 exactly. |

**Falsification-test semantics (stated explicitly):** the following passing tests prove the *vulnerability / residual*, not safety — `test_CH42_sameDefenderFabricationStillTripsOwnPolicy` (same-policy fabrication still trips its own policy), `test_CH44_settersAllowedWhileUnbound` (setters succeed while unbound — the pre-binding window), `test_8510_CH47_wrongCodeSkipsChecks_control` (wrong-code library skips checks 8–10c in validation), `test_CH43_verifyWiringRejectsFundedUnboundRepoint` (the script detects the bad state — it does not prevent it on-chain). The CH-47 wrong-code test passes by demonstrating the attack works when the link is wrong; the *closure* is the deploy-time verifier (`test_8510_CH47_verifierRejectsWrongCodeLibrary`), not the probe alone.

**Not re-run by S3:** the gas-floor measurements (validate 297,329 M2 / 300,710 Method A; postOp 626,456) and the ledger recount — outside S3's scope; both re-measured by the coordinator (§1.4–1.5, §1.9).

## 5. Gas measurements — consolidated (coordinator-verified)

| Measurement | Value | Floor | Headroom | Method |
|---|---|---|---|---|
| Validate worst-case valid path | **297,329** | 300,000 | 2,671 gas = **0.89% — FLAG critically thin** | M2 (pre-encoded raw staticcall, mimicking the EntryPoint) |
| Validate worst-case valid path | **300,710** | 300,000 | **BREACH by 710 gas** | Method A (direct pranked Solidity call) — reproduced by coordinator in a disposable copy |
| Validate frame (inside either measurement) | 291,752 | — | — | S1 bisect: 291,688 old = 291,688 new; +64 since (CH-46 stipend shift) |
| PostOp worst-case (opReverted) | **626,456** | 650,000 | 23,544 gas = **3.62%** | Method A, honest pointers only — never measured against adversarial pointers (CH-48) |
| PostOp worst-case (revoke tripwire) | 604,306 | 650,000 | 45,694 gas | Method A |
| PostOp worst-case (valid path) | 596,858 | 650,000 | 53,142 gas | Method A |
| PostOp worst-case (settle revert) | 516,755 | 650,000 | 133,245 gas | Method A |
| 700k floor (retained) | 626,456 vs 700,000 | 700,000 | 10.5% | — |

**Methodology note (M2 vs Method A, recorded for the record):** the 300k floor is unchanged; no test was deleted; the 4 worst-case tests measure via M2 with a comment documenting why — CH-44 forced a fixture reorder (the old fixture order now reverts `PointersFrozenWhileFunded`), so the fixture must pre-link the stream, leaving the Method A wrapper paying ~4,500 gas of struct encoding/decoding the EntryPoint never pays. M2 pre-encodes the calldata outside the measured window and measures only the raw staticcall; the validate frame is byte-identical. An earlier S1 probe reported M2 = 299,806 on this tree; neither the 8.5.10 verification probe (297,331) nor this audit (297,329, 4/4 tests) could reproduce it — the probe source is deleted, so the +2,475 gap is **unconfirmable and recorded as such, not assumed**. Both values are under the floor; the landed tests assert the independently reproduced value. **If M2 is rejected, the 4 worst-case tests stay red under Method A (J27).**

## 6. What was NOT re-run or verified in this phase

- **D-3 re-derivation (D-1, GATE-HOT, D-13 bound from the single `E_p`)** — not attempted by S2 (stated explicitly) or by the coordinator. Remains NOT PROVEN.
- **CH-47 normalized codehash value** (`0x8e5d…` per the 8.5.10 report) — not independently recomputed by S3 or the coordinator. The verifier test passes end-to-end, but the value itself is taken on the 8.5.10 report's word.
- **Live Atlantic measurements** — none (prohibited: no deployment, no live transactions). All measurements are local Foundry executions.
- **Dashboard typecheck** — not re-run in this phase (8.5.10 reported it clean; out of the Closer 12 sergeant scopes). SDK + dashboard typechecks were reported clean at 8.5.10/8.5.11 and no app file changed since.
