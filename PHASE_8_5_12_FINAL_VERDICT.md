# Phase 8.5.12 — Closer 12 Final Verdict

**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11, HEAD `master`)
**Audit:** Fresh independent adversarial re-audit — coordinator + 3 sergeants, read-only, local only, $0.
**Date:** 2026-12-08

## Verdict

# CLOSER 12: FAIL

## Why FAIL (each driver is independently sufficient)

1. **B2-9r (channel-inventory completeness) is NOT PROVEN.** Sergeant 3's fresh enumeration found a **new channel, CH-48** (postOp gas inflation via uncapped external calls), and downgraded two 8.5.10 closure claims (CH-43 PARTIAL, CH-10 MISCLASSIFIED). This is the fourth consecutive phase in which a fresh enumeration finds something the previous one missed (8.5.4 re-audit: CH-12–CH-25; 8.5.6: CH-26–CH-41; Gate D: CH-42–CH-47; this pass: CH-48). A method that misses something on every application cannot be claimed complete on the strength of its latest application.
2. **The D-3 re-derivation is NOT PROVEN.** The re-derivation of D-1, GATE-HOT, and the D-13 bound from the single code-form `E_p` was explicitly closer 12's job (8.5.11 ledger §2.2) and was **not attempted** by Sergeant 2 (stated explicitly in its report) or by the coordinator. The code-form identity itself is PROVEN across all 15 transitions, but the spec-form identity `E_p ≡ D0_p + N_p − X_p` is NOT PROVEN — it is tautological because `D0_p` (`fundingSnapshot`) is dead/stale and never read by any gate (C12-06, grep-verified by the coordinator).
3. **New OPEN findings, including two Mediums.** C12-01 (fee ceiling not resettable on a live funded unit — the adoption doc's "resettable" claim is false in place); C12-04 (CH-43 pre-binding window open on-chain — the 8.5.10 "closed" claim overstated); C12-05 (CH-10 zero-cap policy bindable on a pre-funded unit — the 8.5.10 "re-gating" claim misclassified); C12-03 (CH-48, new channel); C12-02 (settled-spend drift self-trips the upper halt — the acceptance doc's invariance premise is false).
4. **F-S1-1 rests on a default, not an explicit owner choice.** The option (a) acceptance is mechanically correctly bounded (Sergeant 1, coordinator-verified) — but the acceptance record itself states it is a default taken under the general directive "Sob pass kor", explicitly NOT an owner choice of (a) over (b). Closer 12 should not certify a HIGH finding closed on a default.
5. **R-23 remains OPEN (Critical).** No on-chain fix exists. Re-measured by Sergeant 1 and the coordinator: victim 398,726 gas / bundle 538,531 gas / net −139,805 gwei at equal fees; bounded by `H_halt + one max charge`; insider-role only; loss-making at equal fees but profitable above a ~35% fee asymmetry (F12-S1-2). (Per J33, R-23 is not used as a standalone FAIL driver — it predates Closer 12 — but a future PASS cannot carry a Critical OPEN item without either closing it or an explicit owner acceptance of it as a bounded residual.)

## What was independently proven in this audit

- **Full suite 769 passed / 0 failed / 2 skipped (49 suites), SDK vitest 142/142** — re-run by the coordinator and by Sergeants 2 and 3 independently; all claimed numbers reproduce exactly.
- **Contract sizes re-measured:** paymaster 24,490 B (86 B margin under EIP-170); library 20,467 B.
- **Gas floors re-measured:** validate worst case M2 **297,329** (4/4 tests, deterministic); postOp opReverted **626,456**. **Method A worst-case validate 300,710 reproduced by the coordinator in a disposable copy — the floor is breached by 710 gas under Method A; the pass depends entirely on J27/M2.**
- **Proof ledger headline reproduced exactly** by the coordinator's own recount script (`~/workspace/cl12-recount.py`; the 8.5.11 `/tmp` script is missing and was not relied upon): 160 ids, **P58 / C49 / NP14 / R17 / S13 / D9**. New headline after Closer 12's six new finding rows: **166 ids — P64 / C49 / NP14 / R17 / S13 / D9**.
- **F-S1-1 option (a) acceptance is mechanically correctly bounded:** brick condition, detector thresholds (read from the paymaster, pinned to 1 wei), drain gate (`amount ≤ E_p − H`, recipient fixed to the sponsor), and runbook 1:1 binding all match the code.
- **D-3 code identity PROVEN** across all 15 transitions; check 2b / rebaseline / withdrawal gate mutually consistent; D-4 B-1:1 enforced (registry + allowlist); D-6 fail-closed on unset.
- **8.5.10 fixes for CH-42, CH-44, CH-45, CH-29, CH-34, CH-46 (validation leg) are real**, code-verified and test-backed. 11 of the 14 Gate D items are confirmed fixed/closed as claimed. **CH-37 is CLOSED by code**, stronger than Gate D recorded (on-chain at `createPolicy`).

## Remaining critical / high / medium risks

| Risk | Severity | Status |
|---|---|---|
| R-23 pause-drain (charge path, no on-chain fix) | **Critical** | OPEN — bounded, insider-only, loss-making at equal fees (fee-conditional above ~35% asymmetry) |
| B2-9r enumeration completeness | **Critical (proof)** | NOT PROVEN — CH-48 found; count restarts |
| D-3 re-derivation (D-1, GATE-HOT, D-13 bound) | **High (proof)** | NOT PROVEN — not attempted |
| F-S1-1 decision provenance (default, not explicit choice) | **High** | ACCEPTED as default — needs an explicit owner decision |
| C12-01 — fee ceiling not resettable on live unit | **Medium** | OPEN |
| C12-04 — CH-43 funded-unbound re-point window | **Medium** | PARTIAL (was claimed CLOSED) |
| C12-05 — CH-10 zero-cap policy bindable pre-funded | **Medium** | OPEN residual (was claimed fixed) |
| C12-03 — CH-48 postOp gas inflation | **Low** | OPEN (new channel) |
| C12-02 — settled-spend drift self-trips upper halt | **Low** | OPEN (record correction + drift budget) |
| C12-06 — `D0_p` dead; spec-form D-3 tautological | **Low** (proof integrity) | NOT PROVEN (spec form) |
| Validation headroom 0.89% (M2) / breach under Method A | **FLAG** | CONDITIONAL — pass depends on J27/M2 |
| EIP-170 size margin 86 B | **FLAG** | Thin; Atlantic enforcement UNVERIFIED |
| PostOp headroom 3.62% (honest pointers only; CH-48 unmeasured) | **FLAG** | CONDITIONAL |
| CH-47 codehash pin procedure-only; CH-38 defender 1:1 procedure-only; D-5 timelock not instantiated; D-6 value unset; D-4 live PHRS cost unmeasured | **Residuals** | OPEN / deployment-time pending |

## Is R-23 closed?

**No.** R-23 remains OPEN (Critical, no on-chain fix). The charge path works (proven by re-executed measurement), is bounded by `H_halt + one max charge`, is insider-role only (stream owner + operator-bundler), and loses money at equal fees (−139,805 gwei measured) but becomes profitable above a ~35% fee asymmetry. There is no on-chain fix within this architecture (the charge is EntryPoint protocol; the beneficiary is a `handleOps` parameter invisible to validation).

## Is B2-9r proven complete?

**No.** A new channel (CH-48) was found in this pass, and two closure claims were downgraded. Completeness is NOT PROVEN. What would change it: an exhaustive enumeration method with a machine-checkable completeness argument, or a second consecutive independent re-enumeration finding zero new channels and zero downgraded closure claims.

## Is the D-3 re-derivation proven?

**No.** The code-form identity `E_p = fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal` is PROVEN. The re-derivation of D-1, GATE-HOT, and the D-13 bound from it was not attempted and remains NOT PROVEN. The spec-form identity is not executable (`D0_p` is dead).

## Is the F-S1-1 acceptance correctly bounded?

**Mechanically, yes; as a decision, it rests on a default.** The brick condition, detection, drain bounding, and redeploy runbook are all correctly implemented and match the acceptance record (verified by Sergeant 1 and the coordinator). Two record corrections are needed (C12-02 drift premise; the monitoring schedule needs a drift budget). But the acceptance itself is a fail-closed **default** under "Sob pass kor", not an explicit owner choice of (a) over (b) — and a HIGH finding should not be certified closed on a default.

## Is Closer 12 genuinely complete?

**No.** Closer 12 is NOT complete. The audit found a new channel, downgraded two closure claims, surfaced a Medium finding and two Medium residuals, and left the D-3 re-derivation unattempted. The project verdict stays **FAIL**.

## What must happen before a future closer can pass

1. Fix CH-48 (stipend the postOp settlement calls; re-measure the 650k floor against adversarial pointers).
2. Fix CH-43 (enforce `VerifyWiring` in the deploy scripts before funding/binding; code-check `setReservation` and the pre-binding setters; name `VerifyWiring` REQUIRED in the deployment runbook).
3. Fix CH-10 (reject `maxSpendPerTx == 0` in `SponsorshipPolicy.validate()`, or re-run the funding gate at binding/activation).
4. Correct the records: fee ceiling effectively immutable after first funding (C12-01); acceptance doc §1 drift premise + monitoring drift budget (C12-02); `D0_p` dead / spec-form D-3 not executable (C12-06).
5. **Re-derive D-1, GATE-HOT, and the D-13 bound from the single code-form `E_p`.**
6. Second consecutive independent re-enumeration with zero new channels and zero downgraded claims (B2-9r).
7. Explicit owner decision on F-S1-1 (a) vs (b).
8. R-23: close it, or obtain an explicit owner acceptance of it as a bounded residual.
9. Record explicitly that the CH-47 codehash pin and the CH-38 defender 1:1 are procedure-enforced (or enforce them on-chain).

**Do NOT begin Phase 8.5.13 or modify implementation in this phase. Stop after this report and its commit.**

## A PASS does not authorize deployment or submission

Even a future PASS would not by itself authorise deployment or submission. Deployment additionally needs: the competition link, a testnet-only deployer wallet, PHRS funding, a Debug-API endpoint, a git remote URL, the user's explicit approval, and the pre-submission screenshot review. None of those is in place. **Nothing is deployed. Nothing has been submitted.**
