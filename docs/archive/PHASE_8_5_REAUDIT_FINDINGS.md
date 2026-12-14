# Phase 8.5 Re-Audit — Findings Register

**Project:** Pharos GasPass (Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state:** HEAD `7305845`, working tree clean.

Each finding carries: ID, severity, classification, exact file and line, vulnerable function, root cause, reproducible attack scenario, realistic impact, evidence, recommended remediation.

Classification legend: **CONFIRMED** = vulnerability reproduced against code and/or tests. **POTENTIAL** = plausible but not empirically proven. **DOC** = documentation/display issue. **INFRA** = infrastructure blocker. **ASSUMPTION** = unverified assumption.

Re-proof status of the Phase 8.5 findings is recorded first; new findings follow.

---

## A. Phase 8.5 findings — re-proof status

| ID | Phase 8.5 severity | Re-audit verdict |
|---|---|---|
| 8.5-CRIT-1 (`validUntil = 0` bypass) | Critical | **CLOSED — re-proven** (Sergeant 1, 8 probes + sensitivity) |
| 8.5-CRIT-2 (self-created-policy drain) | Critical | **CLOSED for arbitrary-attacker drain — re-proven** (Sergeant 1, 8 probes + sensitivity). Residual blast radius is new finding 8.5.1-MED-1 |
| 8.5-HIGH-1 (postOp floor headroom) | High | **CLOSED — re-proven** (Sergeant 2, re-measured; thin, see NEW-LOW-1) |
| 8.5-MED-1 (ERC-7562 safe-mode) | Medium | **CODE + DOCS CLOSED; COMPLIANCE CLAIM STILL OPEN** (T13 blocked — INFRA) |
| 8.5-MED-2 (defender/registry DoS) | Medium | **CLOSED — re-proven** |
| 8.5-MED-3 (rotated-out registry rights) | Medium | **CLOSED — re-proven** |
| 8.5-LOW-1 … LOW-7, LOW-10 | Low | **FIXED — verified** (Sergeant 3) |
| 8.5-LOW-8, LOW-9, LOW-11, LOW-12 | Low | **ACCEPTED-DEFENSIBLE** (Sergeant 3; LOW-11 contingent on the legacy-flag flip actually happening) |
| 8.5-INFO-1 … INFO-8 | Informational | **FIXED / ACCEPTED — verified** (Sergeant 3) |

---

## B. New findings from this re-audit

### 8.5.1-MED-1 — No per-policy funding isolation: one allowlisted policy can still drain the entire shared deposit
- **Severity:** Medium. **Classification:** CONFIRMED (residual; requires trusted-party failure, not an arbitrary attacker).
- **File/line:** `contracts/GasPassPaymaster.sol:1491` (allowlist is the only per-policy spend gate); `contracts/GasPassRegistry.sol:420–447` (`updatePolicy`); `contracts/GasPassRegistry.sol:342` (admin gate).
- **Vulnerable function:** `updatePolicy` + `validatePaymasterUserOp` (via allowlisted policy).
- **Root cause:** With escrow (verdict condition 2, part b) unimplemented, caps remain self-declared accounting, not collateral, and the deposit is per-paymaster. A sponsor of an allowlisted policy can pause it, loosen caps to unlimited (`updatePolicy` loosening requires PAUSED only; sponsor-or-admin; sponsor change alone is admin-only, caps are not), reactivate, and spend up to the whole deposit. The only bound is the defender's `globalSpendCap`/`spendRateThreshold`, which default to 0 = disabled (see 8.5.1-LOW-1).
- **Reproducible attack scenario:** (i) admin is tricked into creating a policy naming the attacker as sponsor and the owner allowlists it (or an allowlisted sponsor's key is compromised); (ii) sponsor pauses → `updatePolicy` with `maxSpendPerTx/perUserCap/sponsorBudget = 0` (unlimited) → reactivates; (iii) submits sponsored ops in a loop until `entryPoint.balanceOf(paymaster)` is empty. Sergeant 1's positive-control probe proves step (iii) spends once allowlisted; the drain-loop probe proves only the allowlist stops it.
- **Realistic impact:** Full-deposit loss from a single trusted-party failure (admin error, owner allowlist error, or one sponsor-key compromise). This is the remaining half of the original CRIT-2 impact, narrowed from "any address" to "any allowlisted sponsor".
- **Evidence:** code reads above; `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b) options A/B/C; probe results (allowlisted policy spends; 5-op drain loop blocked only by the allowlist).
- **Recommended remediation:** Implement escrow option A or B, or at minimum enforce a non-zero defender cap on-chain (e.g. refuse first deposit / first allowlist while `globalSpendCap == 0`), and route `setPolicyAllowed` + `createPolicy` for attacker-named sponsors through a timelock/multisig with a documented blast-radius note in the runbook. At minimum, record this residual explicitly in the deployment verdict rather than treating CRIT-2 as fully closed.

### 8.5.1-LOW-1 — Defender backstop is deployment-time configuration only and defaults OFF; it can silently be absent
- **Severity:** Low. **Classification:** CONFIRMED (defence-in-depth gap).
- **File/line:** `scripts/ConfigureGasPass.s.sol:337–339, 356–391` (`_defenderSettings`); `contracts/SelfDefendingController.sol` (caps default 0).
- **Vulnerable function:** `_defenderSettings` (deployment configuration).
- **Root cause:** All three defender values default to 0 = disabled; the script only prints `WARNING` lines when env vars (`GASPASS_GLOBAL_SPEND_CAP`, `GASPASS_SPEND_RATE_THRESHOLD`, `GASPASS_SPEND_RATE_WINDOW`) are unset and continues. A threshold without a window can never trip. `evaluateAndTrip()` is permissionless but nothing in the system calls it — a monitor outage means the rate trip never fires.
- **Realistic impact:** The third defence layer may be absent in production with no on-chain signal. Does NOT reopen CRIT-2 (gates (a)+(c) hold independently), but it removes the only bound in 8.5.1-MED-1.
- **Evidence:** script read; the fix report itself states the backstop is "enabled via deployment-time configuration, NOT constructor defaults". The in-test trip (`PolicyAllowlistTest.test_crit2_spendRateThresholdTripsBreaker`, passing) sets the threshold inside the test, proving the mechanism but not the deployment default.
- **Recommended remediation:** Fail the Configure script (or refuse the first funded deployment) when the cap/window env vars are unset for a funded deployment; add a monitor-liveness check that `evaluateAndTrip()` is being called on cadence.

### 8.5.1-NEW-3 — Defender spend backstop is opt-in; it is the only quantitative bound on an allowlisted policy's drain
- **Severity:** Low. **Classification:** POTENTIAL (documented residual, NOT a regression).
- **File/line:** `scripts/ConfigureGasPass.s.sol` (env-gated `GASPASS_GLOBAL_SPEND_CAP` / `GASPASS_SPEND_RATE_THRESHOLD` / `GASPASS_SPEND_RATE_WINDOW`, all default 0 = disabled, loud warnings only); `contracts/GasPassRegistry.sol:417–441` (`updatePolicy`).
- **Root cause:** Per-policy escrow was explicitly deferred (documented follow-up), so an admin-created, allowlisted policy's spend is bounded only by its own caps — and a sponsor can loosen their own caps via `updatePolicy`, requiring only a pause first (`isLoosening` + `PolicyMustBePausedForLoosening`), which is observable (events) but needs no admin approval and no timelock. With defender caps unset (the default), a compromised or malicious allowlisted sponsor can drain up to the shared deposit.
- **Realistic impact:** Bounded by the fact that the sponsor is admin-vetted at creation and any loosening is on-chain visible via pause + `PolicyUpdated(loosening=true)`; the defender cap, if configured, binds cumulatively (proven by `test_crit2_globalSpendCapBindsCumulatively` / `test_crit2_spendRateThresholdTripsBreaker`, re-run by Sergeant 2). This is the accepted design consequence of deferring escrow, not a new hole — but the deploy script's warnings-only posture means the backstop can ship disabled by inaction.
- **Evidence:** code + script reads; the two cap tests re-run by Sergeant 2.
- **Recommended remediation:** Make setting `globalSpendCap` + `spendRateThreshold` + window a **mandatory** (not warned-optional) deployment step, derived from the funded deposit (cap = deposit, window = 3600 s, threshold = cap/window, as the sergeant report already derives); keep the per-policy escrow follow-up open.

### NEW-LOW-1 — PostOp headroom "10.1%" uses a different convention than the 4.9% it replaced
- **Severity:** Low. **Classification:** DOC (documentation/measurement).
- **File/line:** `PHASE_8_5_1_FIX_REPORT.md` §2 + `docs/GAS_REPORT.md` §12.5.
- **Root cause:** Headroom quoted as (floor−measured)/measured (10.15%) while the Phase 8.5 audit quoted (floor−measured)/floor (4.88%). Under the floor-relative convention used for the original 4.9% figure, headroom is 59,896/650,000 = **9.21% — below 10%**.
- **Realistic impact:** The report's claim that 10.1% "clears the ≥10% bar only just" is false under the original convention; the margin is thinner than the headline suggests and one more postOp feature (~20k gas, cf. the +19,387 growth this pass) breaches it.
- **Evidence:** Sergeant 3 independently re-measured worst-case `opReverted` 590,104 via `forge test --match-contract GasProfilesPhase84Test -vv` (13/13, exit 0); Sergeant 2 reproduced the same number.
- **Recommended remediation:** State both conventions, adopt floor-relative as canonical, and weigh the recorded 700,000-floor option (would restore ~18.6% floor-relative headroom).

### 8.5.1-NEW-1 — Settle-revert gas measured only in `opSucceeded` mode
- **Severity:** Informational (was Low; closed by Sergeant 2's probe). **Classification:** POTENTIAL → disproven by measurement.
- **File/line:** `tests/gas/GasProfilesPhase84.t.sol:326` (`test_p84_postOp_worstCase_settleRevert`).
- **Root cause:** Test 12 releases the reservation but calls `_measurePostOp(..., PostOpMode.opSucceeded)`; the `opReverted` failure-feed path (+29,779 gas observed between tests 9/10) was never combined with a settle-revert.
- **Evidence:** Sergeant 2's disposable-copy probe (combined settle-revert + tripwire + `opReverted`) measured **489,646 gas** — well under the 650k floor, spend recorded in full.
- **Recommended remediation:** Fold the combined variant into the committed gas suite as test 13 (one-line addition to the existing pattern); no contract change needed.

### NEW-INFO-1 — Dashboard reconciliation table omits `PolicyNotAllowlisted`
- **Severity:** Informational. **Classification:** DOC.
- **File/line:** `app/src/rejections-reconciliation.ts:26`.
- **Root cause:** `POLICY_INACTIVE` lists `['PolicyNotActive', 'InvalidStatusTransition']` only, though the SDK decoder maps `PolicyNotAllowlisted` to the same code.
- **Realistic impact:** None live today — Sergeant 3 verified the dashboard has no revert decoder of its own (`TransactionExplorer.tsx:109` renders `record.rejectionCode`, and in live mode that field is only ever set to `USEROP_REVERTED` or left undefined; a validation-rejected op never becomes a tx record). The defect is a stale reconciliation table / latent trap for any future name-based decode path.
- **Recommended remediation:** Add `'PolicyNotAllowlisted'` to `REJECTION_CONTRACT_ERRORS['POLICY_INACTIVE']`.

### NEW-INFO-2 — Fix-report commit hash does not match HEAD
- **Severity:** Informational. **Classification:** DOC.
- **File/line:** `PHASE_8_5_1_FIX_REPORT.md` footer claims commit `2a424dc`; actual HEAD is `7305845` with the identical message.
- **Realistic impact:** Breaks report-to-commit traceability. Likely an amend/re-commit.
- **Recommended remediation:** Correct the footer.

### NEW-INFO-3 — LOW-3 fix has an undocumented carve-out for explicitly pinned reservation addresses
- **Severity:** Informational. **Classification:** DOC.
- **File/line:** `sdk/src/client.ts:284-285` uses `cfg.reservation.address` when set and never re-reads `paymaster.reservation()`; `sdk/src/config.ts:183-185` documents the override as a config choice.
- **Realistic impact:** A pinned stale address is the user's explicit choice, but the fix report does not mention this path.
- **Recommended remediation:** Document it in the LOW-3 row of the fix report.

### NEW-INFO-4 — No SDK helper or dashboard surface for the MED-1 stake floor
- **Severity:** Informational. **Classification:** DOC (process).
- **File/line:** `MIN_STAKE_WEI`/`MIN_UNSTAKE_DELAY_SEC` (`GasPassPaymaster.sol:481,486`) and `addStake` exist on-chain with error mappings (`sdk/src/errors.ts:779`), but there is no SDK `addStake` wrapper and no dashboard stake display/verification UI; the runbook covers verification via `cast`.
- **Realistic impact:** A deployer must use raw calls to stake and verify the stake.
- **Recommended remediation:** Consider a thin SDK helper or dashboard stake readout before deployment.

### 8.5.1-INFO-1 — Allowlist concentrates drain authority in the single paymaster owner (no new trust assumption)
- **Severity:** Informational. **Classification:** DOC.
- **File/line:** `contracts/GasPassPaymaster.sol:873` (`setPolicyAllowed`, `onlyOwner`).
- **Root cause / note:** A compromised paymaster owner key alone can allowlist an attacker policy and drain the deposit. This adds no new trust class — the owner was already god-mode (`setRegistry`/`setDefender`/`setReservation`, all owner-only) — and `Ownable2Step` mitigates fat-finger transfers.
- **Recommended remediation:** One line in the deployment guidance (prefer multisig/timelock owner), not a code change.

### 8.5.1-NEW-2 — Stale line references in `sdk/src/config.ts` floor comment
- **Severity:** Informational. **Classification:** DOC.
- **File/line:** `sdk/src/config.ts:55–56` — cites `contracts/GasPassPaymaster.sol:340,366` for the floors (actual: `VALIDATION_GAS_FLOOR` at `:428`, `POST_OP_GAS_FLOOR` at `:471`) and `_checkGasBoundAndCost (:1053–1058)` (actual function at `:1549`).
- **Realistic impact:** Doc-only; the guard test (`userop.test.ts:461`) enforces the live values, so drift cannot silently pass.
- **Recommended remediation:** Correct the two line refs.
