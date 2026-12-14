# Phase 8.5.16 — Closer 14 Proof Ledger (Fresh Independent Recount)

**Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (Phase 8.5.15).
**Date:** 2026-12-08. **Method:** S3's fresh script `recount.py` (written from scratch for
this closer; parses ONLY `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 and applies
deltas verified by reading each phase's own ledger file; does NOT read
`scripts/recount_ledger.py` or any prior recount script), re-run by the coordinator,
plus the coordinator's independent row-count cross-check (see §2).

## 1. Headline — UNCHANGED from 8.5.15 (no letter moves in this closer)

| Total ids | P | C | NP | R | S | D |
|---|---|---|---|---|---|---|
| **169** | **57** | **50** | **14** | **17** | **13** | **18** |

Claimed (8.5.15): 169 ids — P57/C50/NP14/R17/S13/D18.
**Reconciliation: EXACT match on every figure.** Sum 57+50+14+17+13+18 = 169 ✓.
No duplicate ids (parser asserts), no missing id (every section subtotal reproduces),
no status mismatch (every delta step asserted the expected old status and reproduced
the phase's own stated intermediate headline).

## 2. Recount trace (S3 script, re-run by the coordinator)

```
BASE 8.5.9 parsed ids: 160
  split: P57 / C50 / NP14 / R17 / S13 / D9
  §4.1: 89 ids  P29 / C36 / NP9  / R11 / S4
  §4.2: 34 ids  P7  / C5  / NP2  / R6  / S6 / D8
  §4.3: 7  ids  P4  / C2  / NP1
  §4.4: 30 ids  P17 / C7  / NP2  / S3 / D1
  duplicates: NONE
8.5.10 CHG-13 C->P:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.11 (no letter move):   160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.12 +6 C12 rows P:      166 ids  P64 / C49 / NP14 / R17 / S13 / D9
8.5.13 merged:             166 ids  P58 / C50 / NP13 / R17 / S13 / D15
Closer 13 moves:           166 ids  P58 / C50 / NP14 / R17 / S13 / D14
Closer 13 +3 C14 rows:     169 ids  P61 / C50 / NP14 / R17 / S13 / D14
8.5.15 4x P->D:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
FINAL HEADLINE:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
CLAIMED:                   169 ids  P57 / C50 / NP14 / R17 / S13 / D18
```

Spot checks (all as claimed): D-13 C, N-CFG-3 NP, F-S1-1 P (flagged ACCEPTED (a)),
F-858-1 D, B2-9r NP, CHG-13 P, C12-05 D, C14-01/02/03 D, N-U7-5 S, N-U7-6 S.
The retired 8.5.5 headline (39+36+9+7+8 = 99 ≠ 89) is not quoted anywhere.

**Coordinator independent cross-check:** my own naive parser initially gave §4.1 = 124
vs the script's 89 — traced to my parser's bug (it read the ID `B2-3` as range 2..3).
Correcting the B2 cells (3+1+1+1+1+1 = 8, not 36) gives 49 grouped + 40 single = **89,
exact**; §4.3 = 7 rows and §4.4 = 30 rows match exactly by direct row count; the §4.1
section header itself says "Baseline-89". Three-way agreement (header, S3 script,
corrected manual count).

## 3. Status of the Closer 14 scope items (no letter moves)

| Item | Status | Basis |
|---|---|---|
| CH-49 (validation-gas inflation via unstipended `isStreamCancelled`) | **CLOSED** (unchanged) | Stipend at Paymaster `:3244` verified in code; burn delta 9 re-measured by S1 and re-run by coordinator; old delta 140,123 reproduced on `a6f0741`. |
| CH-50 (DRAFT-phase cap zeroing → CH-10 end state) | **CLOSED** (unchanged) | Four legs verified in code (binding `:1420`, DRAFT leg Registry `:656`, legacy-funding Lib `:629`, rebaseline Lib `:793`); 19/19 S2 attacks revert; exact 0.307-ether real-EP repro reverts; coordinator re-ran 26/26. |
| CH-51 (window policies broken) | **CLOSED** (unchanged) | Six getters slimmed (Registry `:824/:841/:858/:871/:887/:1180`); window M2 284,416 / plain 278,846 reproduced exactly by S1 and coordinator; real-EP W1'/W3/W4 pass. |
| CH-10 (zero-cap policy) | **CLOSED** (unchanged) | Every path to a *funded* zero-cap policy reverts (S2 A1–A17 + real-EP repro). Only reachable zero-cap state is unfunded and sterile. |
| CH-46 (validation-gas inflation) | **CLOSED** (unchanged) | Full hot-path sweep (S3 §3.2): every validation external call stipended; CH-49 was the last gap. |
| C12-05 (zero-cap bindable on pre-funded unit) | **D (DISCHARGED)** (unchanged) | Genuinely closed: binding, DRAFT-update both directions, all three funding legs verified (S2 §(d)). |
| D-13 (float-rule bound) | **C (CONDITIONAL)** — NOT promoted | Interleave bound (P13-03) re-measured on shipped code and holds (S2 C3: 476 cycles, gross 0.1553054432, net 0.0601054432 ≈ H_halt, formula holds). Residue e in the zero-cap state still unproven (S2 C4: exact-zero not achieved, best remainder 0.001783651994628895). Restated D-13r / P13-01' sound as statements but **not adopted** anywhere. |
| N-CFG-3 (config precondition) | **NP (NOT PROVEN)** — NOT promoted | Governing precondition P13-01 as stated still false; restated P13-01' missing (S2 §(c)). |
| B2-9r (channel-inventory completeness) | **NP (NOT PROVEN)** — count **1 of 2** | S3 fresh enumeration CLEAN (no CH-52, no missing/duplicate channel, no vacuous claim). Count advances to 1 of 2; a second consecutive clean audit (Closer 15) is still required. Resets to 0 if Closer 15 finds any new channel or incompleteness. |
| R-23 (pause-drain) | **OPEN (Critical)** | No on-chain fix. Per-episode bound sound (drain ≤ H_halt + one op charge); absolute "griefing loses money" is **fee-conditional** (S3: flips at ~37% fee gap) and must not be quoted without the equal-fees condition. Live primitive is pause, not cancel (S2 C1/C1b). |
| F-S1-1 (direct-deposit brick) | **P (PROVEN), flagged ACCEPTED (a)** | Brick remains possible by construction; acceptance is a DEFAULT under "Sob pass kor", not an explicit owner choice. Detector is view-only; no new channel (S3 §7). |
| F-858-1 (EIP-170 size) | **D (DISCHARGED)** | Paymaster 24,562 B — but margin is now only **14 B** (thinnest yet). Size test is the guard. |

## 4. Corrections recorded in this closer (no letter moves, wording/figure fixes)

1. **Max tail at e = 0.06: 0.0193714 ether, not 0.0305** (S2 correction of Closer 13 S3
   §8.3). Check 10c caps the tail at e − H as well as (e + δ)/2:
   min((0.06+0.001)/2, 0.06−0.0406286) = min(0.0305, 0.0193714) = **0.0193714**.
   Verified by code read.
2. **"Six single-slot reads" overstates the CH-51 getter slimming** (S1 wording
   correction). Five getters read one policy slot; `getRemainingWindowTx` reads two
   (`maxTxPerWindow` + `windowSeconds`). No behavioural impact.
3. **649,123 is the worst case only among plain-shape postOp pointer tests** (S1).
   The true forge-direct worst is the window+burning-defender shape at **688,393**
   (records lost, cold-access artifact). Production evidence (real-EP W3/W4) bounds
   the window shape inside 650k declared.
4. **R-23 absolute "loses money" claim is fee-conditional** (S3 refinement). The
   per-episode bound (H_halt) is sound; the absolute claim flips at ~37% fee gap.

## 5. What this closer did NOT change

- No id added, removed, or re-lettered. No channel added (no CH-52). No assumption
  promoted to PROVEN. D-13, N-CFG-3, B2-9r, R-23, F-S1-1 all carry their prior status.
- The next ledger move, if any, belongs to Closer 15 (B2-9r count 2 of 2 would still
  leave B2-9r NP until a second consecutive clean audit is *recorded* — the letter
  moves only when the two-count rule is satisfied, which is Closer 15's verdict to make).
