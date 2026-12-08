# Phase 8.5.17 — Proof Ledger (Closer 15)

**Coordinator:** Closer 15 coordinator. **Mode:** READ-ONLY audit.
**Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16
Closer 14). **Base:** the 8.5.15 headline, reproduced exactly by the
coordinator's own fresh recount (see §1).

## Headline — read this first

- **Before this closer: 169 ids — PROVEN 57 / CONDITIONAL 50 / NOT PROVEN 14 /
  REFUTED 17 / SPECIFIED 13 / DISCHARGED 18.**
- **After this closer: 169 ids — PROVEN 58 / CONDITIONAL 50 / NOT PROVEN 13 /
  REFUTED 17 / SPECIFIED 13 / DISCHARGED 18.**
- **One letter move: B2-9r NP→P.** B2-9r is PROVEN by the two-count rule
  (Closer 14 clean re-enumeration count 1 + Closer 15 clean re-enumeration
  count 2), verified by the coordinator (§2).
- No other letter moves. No ids added, dropped, or re-lettered.
- The retired 8.5.5 headline (39+36+9+7+8=99≠89) is not quoted anywhere
  in this file.

## 1. Recount (coordinator's own fresh script)

Script: `/tmp/c17_recount/recount8517_coordinator.py`, written from scratch
for this closer. It parses ONLY `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md`
§§4.1–4.4 (expanding grouped ID cells and `W-1…W-5`-style ranges, taking
the leading status token), then applies the deltas from each later phase's
own ledger file, asserting the old status at every step and the
intermediate headline after every phase. It does NOT read
`scripts/recount_ledger.py` or any prior recount script.

Two parser bugs were found and fixed in the coordinator's OWN script
during the run (not ledger errors): the status regex matched only one
letter (so "NP" read as "N"), and the headline key list contained "N"
instead of "NP". After the fixes the recount reproduces everything
without further adjustment.

```
BASE 8.5.9:    160 ids  P57 / C50 / NP14 / R17 / S13 / D9
Section subtotals (4.1/4.2/4.3/4.4): (89, 34, 7, 30)
8.5.10:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9   (CHG-13 C→P)
8.5.11:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9   (no letter moves)
8.5.12:        166 ids  P64 / C49 / NP14 / R17 / S13 / D9   (+6 C12 rows, P)
8.5.13:        166 ids  P58 / C50 / NP13 / R17 / S13 / D15  (N-CFG-3 NP→C; C12-01…06 P→D)
Closer 13:     169 ids  P61 / C50 / NP14 / R17 / S13 / D14  (N-CFG-3 C→NP; D-13 P→C; C12-05 D→P; +3 C14 rows, P)
8.5.15 FINAL:  169 ids  P57 / C50 / NP14 / R17 / S13 / D18  (C12-05, C14-01/02/03 P→D)
Spot checks: D-13=C, N-CFG-3=NP, F-S1-1=P, F-858-1=D, B2-9r=NP,
             CHG-13=P, C12-05=D, C14-01/02/03=D, N-U7-5/6=S, CHG-7=C, B2-9=R — ALL PASS
RECOUNT EXACT: 169 ids — P57/C50/NP14/R17/S13/D18
```

This independently reproduces S3's recount (its own fresh script,
`recount8517.py`) exactly — same base, same intermediate headlines,
same final headline, same spot checks. Two independent scripts, same
result.

## 2. The one letter move this closer: B2-9r NP→P

| ID | Before | After | Basis |
|---|---|---|---|
| B2-9r | NP | **P** | Closer 14 clean re-enumeration (count 1 of 2) + Closer 15 clean re-enumeration (count 2 of 2, S3, `PHASE_8_5_17_S3_REPORT.md` §§1/3), verified by the coordinator (`PHASE_8_5_17_COORDINATOR_REPORT.md` §4): zero `.sol` diff 9bc8e97..110c7b9; entry-point counts re-derived (paymaster 37, TrustRegistry 15, registry 37); value-primitive inventory re-derived (one low-level `.call{value:}` at Paymaster `:1897`, zero delegatecall / selfdestruct / tx.origin); validation region has no unstipended external call; 13 near-misses examined and rejected, none a channel. |

**Consequence:** B2-9r — the channel-inventory completeness claim — is
PROVEN. The 169-id headline becomes **P58 / C50 / NP13 / R17 / S13 /
D18** (total unchanged at 169).

## 3. Items explicitly NOT moved (with reasons)

| ID | Status | Reason it stays |
|---|---|---|
| D-13 | C | Degraded δ/2 bound still unproven; residue e still unproven in general. S2 re-derived the tail bound (max tail 0.0193714 ether at e = 0.06, Closer 14's correction verified) and proved exact-zero was impossible from Closer 14's reached remainder — but general impossibility is NOT proven, and D-13r / P13-01' is adopted nowhere in code (coordinator verified zero matches in `contracts/`, `scripts/`, `sdk/src/`). |
| N-CFG-3 | NP | Governing precondition P13-01 as stated still false; restated P13-01' missing. Same ground as D-13. |
| R-23 | OPEN (Critical, in §4.4 CH table as OPEN residual) | Pause-drain remains exploitable; economics flip above ~36.5% fee asymmetry (coordinator re-derived 1.36540); pause is the live primitive in both orderings. Per-episode bound sound; cumulative loss unbounded across rebaselines. Acceptable only as a disclosed testnet residual; mainnet needs fix or explicit owner acceptance. |
| F-S1-1 | P, flagged ACCEPTED (a) | Brick remains possible by construction; the acceptance is a DEFAULT under "Sob pass kor", not an explicit owner choice. Correctly bounded (coordinator verified: brick condition, detector thresholds, no-false-Healthy, recovery min-gate, runbook 1:1). |
| CH-49 / CH-50 / CH-51 | D (via C14-01/02/03) | Re-verified CLOSED by S1 with different parameters throughout; coordinator re-ran the harness (25/25 with S2's) and the key measurements. No re-open. |
| CHG-13 | P | Unchanged (8.5.10 move stands). |
| C12-05, C14-01/02/03 | D | Unchanged (8.5.15 moves stand). |
| N-U7-5, N-U7-6 | S | Unchanged; specified falsifications still untested. |

## 4. Wording/count corrections recorded (no letter moves)

From S3, all confirmed by the coordinator's own checks:

1. **Paymaster entry-point count: 37, not 36** (Closer 14 header slip;
   its own list enumerates 37; coordinator's parser counts 37).
2. **TrustRegistry entry-point count: 15, not 13** (Closer 14 header
   slip; its own list enumerates 15; coordinator's parser counts 15).
3. **Registry callable surface: 37 functions + 4 public-var getters =
   41, but `tokenExpiry` is NOT a registry entry point** (it is the
   NFT's getter; the registry only calls it on the token). Closer 14's
   count of 41 coincides but its composition wrongly included
   `tokenExpiry`.
4. **Per-policy topology wording: the registry and NFT are SHARED,
   not per-unit.** `deployUnit` deploys one unit for one policy against
   the shared registry + NFT; per-unit fresh are the defender, stream
   controller, paymaster, and reservation (script docstring `:22-66`,
   verified by the coordinator). Not a channel — the shared registry is
   the documented architecture; its consequences are CH-20/CH-32/
   CH-42/CH-38, all already recorded.
5. **"Six single-slot reads" overstates the CH-51 getter slimming**
   (S1 re-confirmed): five getters read one policy slot;
   `getRemainingWindowTx` reads two (`maxTxPerWindow` +
   `windowSeconds`). No behavioural impact; the phrasing should not be
   repeated as stated.
6. **649,123 is the worst case only among plain-shape pointer tests**
   (S1, adopted by the coordinator): the forge-direct window shape is
   worse (671,024 honest; 688,393 with a burning defender), and only
   the production (real-EP) evidence bounds it. 649,123 must never
   again be quoted as a global worst case. The 877-gas figure is the
   cold forge-direct plain-shape burning-defender margin and must
   always carry that qualifier.
7. **S1 citation imprecisions (trivial):** Registry `:1245` for
   `_requirePaymasterDepositZero` (definition at `:1238`); Lib `:1635`
   for the `_derive` zero-cap check (actual `:1634`). Substance
   verified by the coordinator; not findings.

## 5. Final headline

**169 ids — PROVEN 58 / CONDITIONAL 50 / NOT PROVEN 13 / REFUTED 17 /
SPECIFIED 13 / DISCHARGED 18.** (Sums to 169 ✓.)

## 6. What remains open (for the next phase / deployment decision)

- R-23 OPEN (Critical) — see §3.
- D-13 (C), N-CFG-3 (NP) — promotion not justified.
- F-S1-1 (a) as a DEFAULT, not an explicit owner choice.
- Thin margins: 14 B EIP-170; 877-gas cold postOp headroom (202,527
  production); 5.19% validation headroom; warming dependency unpinned
  (load-bearing step: full-struct `getPolicy` in check 3–5; re-run rule
  recorded in the coordinator report §6.7).
- `recordSpend` 196k stipend tight for first-op window settlements
  (fits in production only via `handleOps` warming).
- Pharos gas schedule unverified (A5).
- Deployment inputs still missing: competition link, testnet-only
  deployer wallet, PHRS funding, alternate Atlantic RPC / Debug-API
  key, git remote URL — plus the user's explicit approval + screenshot
  review before any deployment or submission.
