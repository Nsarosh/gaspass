# Phase 8.5.14 — Proof Ledger (Closer 13)

**Coordinator:** Phase 8.5.14 coordinator (independent verification).
**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (`6632520`).
**Date:** 2026-12-08.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document was modified
by the audit. This file is a deliverable, not a source change.
**Counting rule:** unchanged from 8.5.6 §1 / 8.5.9 §1 — reclassification ONLY on test
evidence. A design proposal is NOT proof. A test specification is NOT a test result.
A passing unit test is NOT an integration proof.

## Headline

- **Recount verified (coordinator's fresh script `/tmp/cl14-recount.py`): 166 ids —
  PROVEN 58 / CONDITIONAL 50 / NOT PROVEN 13 / REFUTED 17 / SPECIFIED 13 /
  DISCHARGED 15.** The claimed 8.5.13 headline reproduces exactly (base 160 +
  deltas). The discrepancy is content, not arithmetic: the C12-05 row's claim that
  P-FLOAT-1 is "now satisfied by this fix" is **false** (falsified by CH-50).
- **Closer 13 moves (this file): N-CFG-3 C→NP; D-13 P→C; C12-05 D→P (re-opened);
  +3 new finding rows C14-01, C14-02, C14-03 (P, flagged OPEN).**
- **New headline after Closer 13: 169 ids — PROVEN 61 / CONDITIONAL 50 /
  NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 14.**
- **Verdict stays FAIL until a closer passes.** Nothing here authorises deployment
  or submission.

## 1. Recount (coordinator, independent)

Method: fresh Python script written for this closer. It parses the authoritative
base tables in `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 from the file itself
(expanding grouped ID cells and `W-1…W-5`-style ranges), then applies the deltas
recorded in the 8.5.10 / 8.5.11 / 8.5.12 / 8.5.13 ledger files (each delta verified
by reading the source file). It does NOT read `scripts/recount_ledger.py` or any
prior recount script.

| Stage | Ids | Split |
|---|---|---|
| 8.5.9 base (§4.1 89 + §4.2 34 + §4.3 7 + §4.4 30) | 160 | P57 / C50 / NP14 / R17 / S13 / D9 |
| 8.5.10 delta: CHG-13 C→P | 160 | P58 / C49 / NP14 / R17 / S13 / D9 |
| 8.5.11 delta: F-S1-1 flag OPEN→ACCEPTED (no letter move) | 160 | unchanged |
| 8.5.12 delta: +6 P rows C12-01…C12-06 | 166 | P64 / C49 / NP14 / R17 / S13 / D9 |
| 8.5.13 delta: N-CFG-3 NP→C; C12-01…C12-06 P→D | **166** | **P58 / C50 / NP13 / R17 / S13 / D15** |

**Result: MATCH.** No duplicate ids, no missing ids. Every section subtotal
reproduces exactly (89/34/7/30). (One parser edge found and fixed mid-run: the
F-S1-1 row's status cell reads "**P, flagged OPEN**" — the fix was in the
coordinator's parser, not in the ledger.)

## 2. Closer 13 moves (this closer)

### 2.1 N-CFG-3 — C → NP

| Field | Content |
|---|---|
| Old | C — re-derivation DELIVERED, conditional on P13-01…P13-07 |
| New | **NP** — re-derivation delivered, governing precondition **falsified** |
| Grounds | P13-01 (P-FLOAT-1, `maxSpendPerTx ≠ 0`) is proven false as a code property by CH-50: bind-nonzero → update-to-zero while DRAFT → activate → funded zero-cap policy, proven by S2 (0.307 ether op), S3 (pre-funded unit, 0.0117 ether op), and the coordinator's re-run of S2's harnesses (exact numbers). A conditional whose governing precondition is false cannot stand as CONDITIONAL PASS. Second, independent promotion blocker stands: P13-03 (masking bound carried from U-7 §7.3 test 9, not re-proven on shipped code). |

### 2.2 D-13 — P → C

| Field | Content |
|---|---|
| Old | P — same-bundle bound (`X_rev ≤ H_halt + maxSpendPerTx`) |
| New | **C** — derivation correct **under P-FLOAT-1 only** |
| Grounds | S2: the derivation is correct given `maxSpendPerTx ≠ 0` (check 8 skips zero-cap, so the per-op tail is unbounded without it). P-FLOAT-1 is false as a global invariant (CH-50). In the sliver state a single op spends 0.307 ether with no per-op cap — the bound is vacuous there. Holds on the subset of states where P-FLOAT-1 holds. |

### 2.3 C12-05 — D → P, flagged OPEN (re-opened)

| Field | Content |
|---|---|
| Old | D — FG-1 leg re-gated at binding (`ZeroMaxSpendPerTx`); residual sliver: bind-nonzero → update-to-zero while UNFUNDED → reactivate → legacy-fund with a never-configured defender |
| New | **P, flagged OPEN** — the finding as titled ("Zero-cap policy bindable on a pre-funded unit") is TRUE again via the DRAFT path (CH-50). The binding-time instance stays fixed (recorded here, not as a D). |
| Corrections struck as false | (a) "P-FLOAT-1 now satisfied by this fix" — falsified by CH-50. (b) "while UNFUNDED" — falsified: S3 proves it on a pre-funded unit; S2 proves legacy funding after activation. Funding state is irrelevant. |

### 2.4 New rows (J32 convention: proven findings, P flagged OPEN)

| ID | Finding | Severity | Evidence |
|---|---|---|---|
| C14-01 | **CH-49:** validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` (`GasPassPaymaster.sol:3241`), the one validation-path external call CH-46's closure missed. CH-46 drops to PARTIAL. | Low | S3 execution (373,762 with 20k burn); coordinator's own fresh test (435,362; arms 294,973 / 304,340 / 435,362). Fix: one-line stipend. |
| C14-02 | **CH-50:** DRAFT-phase cap zeroing reaches the CH-10 end state (bound + ACTIVE policy with `maxSpendPerTx == 0`, unlimited per-op spend) on a pre-funded unit. CH-10 drops to PARTIAL. | Medium | S2 execution (0.307 ether op, coordinator re-ran exact); S3 execution (pre-funded unit, 0.0117 ether op validates). Fix candidates: cap check in `SponsorshipPolicy.validate()` / `activatePolicy`, or remove the DRAFT exemption for the `maxSpendPerTx` leg. |
| C14-03 | **CH-51:** window policies broken as shipped — first op of a new epoch loses TWO records (`recordSpend` needs 212,077 vs 196,000 stipend; `recordStreamDailySpend` OOGs at 30,000) AND validation breaches the 300k floor (304,594–304,624). | High | S1 trace (postOp 671,115; validation 304,594); S3 independent +24,584 delta (direct recordSpend 204,590 vs 180,006); coordinator citation verification (lib `:307`/`:308` stipends; FG-7/window code read). Fix direction: stipends ~220k/50k + window validation fix. |

### 2.5 Resulting headline

| | Ids | P | C | NP | R | S | D |
|---|---|---|---|---|---|---|---|
| Before Closer 13 | 166 | 58 | 50 | 13 | 17 | 13 | 15 |
| N-CFG-3 C→NP | 166 | 58 | 49 | 14 | 17 | 13 | 15 |
| D-13 P→C | 166 | 57 | 50 | 14 | 17 | 13 | 15 |
| C12-05 D→P | 166 | 58 | 50 | 14 | 17 | 13 | 14 |
| +3 new rows (C14-01/02/03) | **169** | **61** | **50** | **14** | **17** | **13** | **14** |

## 3. Rows whose status is carried, with the closer's note

| Row | Status | Closer 13 note |
|---|---|---|
| D-1 (code form, two-sided bound) | P | PROVEN (S2 delta boundaries ±1 wei exact; coordinator re-ran). Loose form (`F_p ≥ 0` at all times) stays REFUTED as a code property. |
| D-3 (spec form) | R | Unchanged (tautological; `D0_p` dead — `fundingSnapshot` written only at paymaster `:1732`, read by no gate, coordinator grep-verified). |
| D-3r / code-form `E_p` | P | Code-form identity PROVEN (S2 telescoping variant, exact in wei; coordinator re-ran). |
| GATE-HOT (code form) | P | PROVEN (both legs; no bypass in code). |
| F-S1-1 | P, flagged ACCEPTED (a) | Unchanged. Acceptance is a default under "Sob pass kor", NOT an explicit (a)-over-(b) owner choice. Brick condition, detector, runbook unaffected by CH-49/50/51. |
| CHG-13 | P | Unchanged. |
| B2-9r | NP | **NOT PROVEN.** This closer found two new channels (CH-49, CH-50) plus CH-51; the second-consecutive-clean-enumeration requirement fails and the count restarts at zero. |
| CH-46 | (channel; no ledger row) | "CLOSED for the validation path" → **PARTIAL** (CH-49 instance). |
| CH-48 | (channel; no ledger row) | CLOSED stands. The window gap is a stipend-sizing failure inside CH-48's closed scope, recorded as C14-03/CH-51, not a CH-48 re-open. |
| CH-43 | (channel; no ledger row) | CLOSED (deployUnit path). Residuals stand: fake set, proxies, singleton unattested. |
| D-4 | C | CONDITIONAL (1:1 enforced at creation; conditional on the registry pointer not being re-pointed — T13, coordinator re-ran). |
| D-5 | (adopted, parameters only) | NOT IMPLEMENTED in code; owner is an EOA. Must not be promoted. |
| D-6 | NP | Value UNSET; behaviour proven (C12-01). |
| R-23 | (finding; Critical) | OPEN, no on-chain fix. Bounded-residual framing sound at equal fees (S3 re-measured −139,806 gwei; five independent measurements all ≈ −139,805). |
| VAL-FLOOR | (measurement) | 0.89% M2 headroom (297,329 vs 300k). Method A (300,710) RETIRED as a meter (S1 real-EP AA36 proof). Floor holds for non-window; breached by window policies and by CH-49. |
| POSTOP-FLOOR | (measurement) | 3.62% headroom (626,456 vs 650k); burning-defender margin 877 gas. 700k NOT REQUIRED (coordinator ruling — see coordinator report §5.1); 700k remains optional defense-in-depth. |
| F-858-1 | D | DISCHARGED stands (paymaster 24,557 B, coordinator re-measured). Margin now 19 B — critically fragile (S1: +32 B for one error + one-line check → over by 13 B). |

## 4. Channel inventory delta (this closer)

Full inventory is in `PHASE_8_5_14_S3_REPORT.md` §3 (CH-1–CH-50, N1–N15).
Changes adjudicated by the coordinator:

| Channel | Old | New | Grounds |
|---|---|---|---|
| CH-10 | OPEN residual | **PARTIAL** | Binding-time instance fixed; end state reachable via CH-50. |
| CH-46 | CLOSED (validation path) | **PARTIAL** | CH-49 is the missed validation-path site. |
| CH-48 | OPEN (Low) → CLOSED (8.5.13) | CLOSED (stands) | Stipends present, sum 565,500 (coordinator verified). Window gap recorded separately as CH-51. |
| CH-49 | — | **NEW, Low, OPEN** | C14-01. |
| CH-50 | — | **NEW, Medium, OPEN** | C14-02. |
| CH-51 | — | **NEW, High, OPEN** | C14-03. Window policies broken as shipped. |

## 5. Judgment calls (coordinator)

- **J-14-01 — N-CFG-3 C→NP (not C with a note).** S2 called the C label "honest"
  because the derivation doc states its conditions precisely. The coordinator
  agrees the doc is honest — and still moves the letter, because the letter
  records the property's standing, not the doc's disclosure quality. A
  conditional whose governing precondition is proven false is NOT PROVEN.
- **J-14-02 — C12-05 D→P (not D with a corrected note).** S3 allowed the D to
  stand as "the disclosed binding-time defect is fixed". The coordinator moves it
  because the row's TITLE describes the end state ("Zero-cap policy bindable on
  a pre-funded unit"), and that end state is reachable again. Keeping a D would
  let a reader conclude the finding is closed. The binding-time fix is preserved
  in the row note.
- **J-14-03 — CH-51 numbered as a channel (not only a finding row).** The window
  validation breach is a validation-gas-inflation instance in the CH-46 family
  with a distinct mechanism (state first-write, not external call) and a distinct
  consequence (a whole policy class cannot validate). It is therefore both a
  ledger finding (C14-03) and a channel (CH-51). S3's "Low" label applied only
  to the postOp recordSpend half; the coordinator rates the combined finding
  High.
- **J-14-04 — 700k floor NOT REQUIRED (adopts S1).** See coordinator report §5.1.
  The ruling is about necessity, not desirability: 700k remains optional
  defense-in-depth for the 877-gas burning-defender headroom.
- **J-14-05 — Method A retired as a meter (adopts S1).** Real-EntryPoint AA36
  proves the 300k floor holds for non-window policies. The VAL-FLOOR risk stays
  Medium on the genuine thinness (0.89% M2 headroom) and on CH-49/CH-51, not on
  Method A.

*End of proof ledger. No fix phase begun. Verdict stays FAIL until a closer passes.*
