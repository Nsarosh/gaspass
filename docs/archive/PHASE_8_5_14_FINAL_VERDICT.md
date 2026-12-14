# GasPass Phase 8.5.14 — Final Verdict (Closer 13)

**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (`6632520`, "Phase 8.5.13:
fix Closer 12 findings"), branch `master`, repo `~/workspace/pharos-gaspass/`,
working tree clean, no remote, local commits only.
**Date:** 2026-12-08.
**Auditors:** Coordinator + Sergeants 1–3 (fresh independent adversarial re-audit).
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document was modified.
Local only. $0 budget. No deployment, transactions, PHRS, Mainnet, private keys, or
paid services.

## Final verdict: FAIL — Closer 13 does not pass

All three sergeants independently returned FAIL, and the coordinator's independent
verification confirms every ground. The 8.5.13 fixes are largely real, but three
new findings — one High, one Medium, one Low — plus two demotions and a failed
re-enumeration mean Closer 13 is not genuinely complete.

**A PASS does not authorize deployment or submission. A FAIL certainly does not.**

## Exact tests executed and results

| Check | Result |
|---|---|
| Forge full suite (coordinator re-run, repo) | **794 passed / 0 failed / 2 skipped, 52 suites** |
| SDK vitest (coordinator re-run) | **142 passed / 142, 11 files** |
| Contract sizes (coordinator re-measured) | Paymaster **24,557 B** (19 B margin); lib 20,563 B; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B; TrustRegistry 6,253 B |
| S2 EntryPoint harness (coordinator re-run) | **5/5 PASS**, numbers exact (CH-10 sliver 0.307068 ether; prefund probe AA31; D-3 telescoping; halt boundary) |
| S2 MockEntryPoint harness (coordinator re-run) | **5/5 PASS** (sliver state-level; CH-43 fake set; proxy; wrong-interface; T13) |
| CH-49 (coordinator's own fresh test) | **PASS** — arms 294,973 / 304,340 / **435,362** (breach proven) |
| Ledger recount (coordinator's fresh script) | **MATCH** — 166 ids, P58/C50/NP13/R17/S13/D15, no duplicates |
| S1 suites (as reported; harness wiped) | Full 794/0/2; CH-48 8/8; P84 13/13 |
| S3 suites (as reported; harness wiped) | Full 794/0/2; SDK 142/142; sliver suite 21/21 |

Full per-test tables are in `PHASE_8_5_14_REGRESSION_RESULTS.md`.

## Grounds for FAIL (each independently proven)

### G1 — CH-50 (Medium, OPEN): the CH-10 end state is still reachable

Bind-nonzero → update-to-zero while DRAFT → activate → funded zero-cap policy
(`maxSpendPerTx == 0` = unlimited per-op spend). Proven by S2 (one op spends
**0.307 ether**, 30× the original 0.01-ether cap; coordinator re-ran, exact) and
by S3 on a pre-funded unit (0.0117 ether op validates; control reverts). The
binding-time `ZeroMaxSpendPerTx` gate works; the update leg bypasses it. FG-7
exempts DRAFT; `activatePolicy` checks defender params only; legacy funding
skips its gate when the defender is never configured. **CH-10 drops to PARTIAL.**

### G2 — CH-49 (Low, OPEN): validation-gas inflation via an unstipended call

`_boundStreamId` calls `streamController.isStreamCancelled` with no `{gas:}`
stipend on the validation hot path (`GasPassPaymaster.sol:3241`). A 20,000-gas
burn per call pushes worst-case validation to 435,362 (coordinator's own test)
— far past the 300k floor. Even the unstipended site's nominal 20,000 alone
exceeds the honest headroom (294,973 + 20,000 = 314,973 > 300,000).
**CH-46 drops to PARTIAL.** Fix is a one-line stipend.

### G3 — CH-51 (High, OPEN): window policies broken as shipped

First op of a new epoch for any `windowSeconds > 0` policy loses TWO records
(`recordSpend` needs 212,077 vs its 196,000 stipend; `recordStreamDailySpend`
OOGs at 30,000) AND validation breaches the 300k floor (304,594–304,624).
Mechanism corroborated by two sergeants independently measuring the same +24,584
delta by different methods. A supported policy shape cannot validate or settle
its first op of an epoch at SDK defaults.

### G4 — D-13 demoted (P → C) and N-CFG-3 demoted (C → NP)

D-13's derivation is correct only under P-FLOAT-1 (`maxSpendPerTx ≠ 0`), and
P-FLOAT-1 is falsified as a global invariant by CH-50. N-CFG-3's governing
precondition is therefore false, not merely unverified. C12-05 re-opened
(D → P): the finding "zero-cap policy bindable on a pre-funded unit" is true
again; its evidence sentences ("P-FLOAT-1 now satisfied by this fix",
"while UNFUNDED") are struck as false.

### G5 — B2-9r NOT PROVEN

This closer found two new channels (CH-49, CH-50) plus CH-51. The second
consecutive clean re-enumeration failed; the count restarts at zero. A fix phase
cannot prove enumeration completeness.

## Every remaining critical / high / medium risk

| # | Risk | Severity | Status |
|---|---|---|---|
| R-23 | Pause-drain griefing | **Critical** | OPEN, no on-chain fix; bounded + loss-making at equal fees (−139,806 gwei/attempt; profitable only above ~35.07% fee asymmetry) |
| CH-51 | Window policies broken as shipped | **High** | NEW, OPEN |
| F-S1-1 | Permissionless direct deposit above δ permanently bricks the paymaster | **High** | OPEN as accepted default (a); (a)/(b) is a user decision |
| CH-50 | DRAFT cap zeroing → bound+ACTIVE zero-cap policy | **Medium** | NEW, OPEN |
| CH-10 | Zero-cap policy end state (via CH-50) | Medium | PARTIAL |
| CH-43 | Singleton deploy path unattested; fake set; proxies | Medium | Residual |
| CH-17/N3 | Shared reserver key spans policies/units | Medium | OPEN by design |
| CH-22 | No timelock exists; owner is an EOA | Medium | OPEN |
| N-CFG-3 | Re-derivation conditional on a falsified precondition | Medium | NP until CH-50 closed + masking bound re-proven |
| D-13 | Same-bundle bound holds only where P-FLOAT-1 holds | Medium | CONDITIONAL |
| VAL-FLOOR | Validation headroom 0.89% (Method A retired as a meter) | Medium | Thin |
| POSTOP-FLOOR | PostOp headroom 3.62%; burning-defender margin 877 gas | Medium | Thin; 700k optional defense-in-depth |
| CH-49 | Validation-gas inflation via unstipended `isStreamCancelled` | Low | NEW, OPEN |
| CH-46 | Validation-gas inflation (CH-49 instance) | Low | PARTIAL |
| F-858-1 | Paymaster size margin 19 B | Low | Guarded by size test; Atlantic enforcement unverified |

(Low risks and procedure gaps are listed in the coordinator report §8.)

## Direct answers to the required questions

- **Is R-23 closed?** No. Still OPEN (Critical), no on-chain fix. The
  bounded-residual framing is sound at equal fees (operator loses ~139,806 gwei
  per attempt; profitable only above ~35.07% fee asymmetry).
- **Is B2-9r proven complete (second consecutive clean re-enumeration)?** No.
  This closer found CH-49, CH-50, and CH-51. The count restarts at zero; a third
  consecutive clean re-enumeration is required after the next fix phase.
- **Is the D-3 re-derivation proven?** Partly. The code-form `E_p` identity is
  PROVEN (telescoping lemma, exact in wei); D-1 code-form two-sided bound is
  PROVEN; GATE-HOT code form is PROVEN. **D-13 is CONDITIONAL** (holds only
  where P-FLOAT-1 holds); **N-CFG-3 is NP** (governing precondition falsified).
  The D-1 loose form (`F_p ≥ 0` at all times) is REFUTED as a code property.
- **Is the F-S1-1 acceptance correctly bounded?** Yes. The acceptance is a
  default under "Sob pass kor", not an explicit (a)-over-(b) owner choice; the
  brick condition (cumulative surplus `D_live − E_p > δ = 0.001 ether`), the
  detector, and the redeploy runbook are unaffected by this closer's findings.
  The (a)/(b) choice remains a user decision.
- **Is the 700k floor required?** No (coordinator ruling, adopting S1). The
  shipped window failure is stipend-bound (a 700k-cap test still loses
  `recordSpend`); with fixed stipends the worst honest window shape fits 650k
  at 642,595 EP-metered (7,405 headroom) and the worst adversarial shape
  (burning defender, 649,123) fits with 877 headroom. 700k remains optional
  defense-in-depth for the thin 877-gas headroom. Note: no postOp floor change
  fixes the window VALIDATION breach.
- **Is Closer 13 genuinely complete?** No. Three new findings, two demotions,
  B2-9r unproven. **Verdict: FAIL.**

## What 8.5.13 got right (verified)

CH-43 (code checks + VerifyWiring in deployUnit), C12-01 (fee-ceiling
irreversibility, all three legs including the spending leg), C12-02 (drift fix,
+1 gas/op base shape), CH-48 stipends (13 present, sum 565,500; floor binds vs
any single malicious pointer), D-3 code-form `E_p`, D-1/GATE-HOT re-derivations.
These verify — they are not merely unchallenged. The failures are the CH-10
update leg, the missed CH-49 validation site, and the window policy class.

## What must happen before a closer can pass

1. Close **CH-50** (cap check at `validate()` / `activatePolicy`, or remove the
   DRAFT exemption for the `maxSpendPerTx` leg) and re-verify P-FLOAT-1 as a code
   property. Correct C12-05; re-derive D-13 and re-promote N-CFG-3 only after that.
2. Close **CH-49** (one-line stipend on `_boundStreamId`) and re-measure
   validation M2.
3. Close **CH-51** (window stipends ~220k/50k + window validation fix) and
   re-measure both floors on the window shape.
4. Run a **third** consecutive clean re-enumeration (B2-9r needs two consecutive
   clean enumerations; the count restarts).
5. User decisions still pending (not decided here): F-S1-1 explicit (a) vs (b);
   R-23; postOp floor 650k vs 700k (coordinator ruling: 700k NOT REQUIRED).

## Ledger headline after Closer 13

**169 ids — PROVEN 61 / CONDITIONAL 50 / NOT PROVEN 14 / REFUTED 17 /
SPECIFIED 13 / DISCHARGED 14.** (Moves: N-CFG-3 C→NP; D-13 P→C; C12-05 D→P;
+3 new rows C14-01/02/03. Full tables in `PHASE_8_5_14_PROOF_LEDGER.md`.)

## Deliverables (this phase, repo root, commit at end)

1. `PHASE_8_5_14_S1_REPORT.md` — CH-48 stipends + gas (Sergeant 1)
2. `PHASE_8_5_14_S2_REPORT.md` — CH-43/CH-10/C12-01/C12-02 + D-3 (Sergeant 2)
3. `PHASE_8_5_14_S3_REPORT.md` — B2-9r + ledger + sizes (Sergeant 3)
4. `PHASE_8_5_14_COORDINATOR_REPORT.md` — coordinator independent verification
5. `PHASE_8_5_14_PROOF_LEDGER.md` — recount + Closer 13 moves
6. `PHASE_8_5_14_REGRESSION_RESULTS.md` — all test runs
7. `PHASE_8_5_14_FINAL_VERDICT.md` — this file

**Do not begin Phase 8.5.15 or modify implementation. Stop after this report and
commit.**
