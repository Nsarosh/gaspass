# Phase 8.5.17 — Closer 15 Final Verdict

## Verdict: CLOSER 15: CONDITIONAL PASS

**Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16
Closer 14, verdict CONDITIONAL PASS), branch `master`, repo
`~/workspace/pharos-gaspass/`. **Date:** 2026-12-08.

**What this verdict means:** the audit passed — no new channel was found,
no claim was refuted, and every assigned obligation was independently
proven or definitively ruled. **B2-9r is now PROVEN** (count 2 of 2
consecutive clean re-enumerations). The pass is CONDITIONAL, not full,
because a Critical channel (R-23) remains open and three obligations
remain unproven as properties (D-13, N-CFG-3) or accepted only as a
default (F-S1-1). The conditions are listed in §2 and gate any
deployment decision.

**This verdict does NOT authorise deployment or submission.** Deployment
additionally needs the competition link, testnet-only deployer wallet,
PHRS funding, alternate Atlantic RPC / Debug-API key, git remote URL,
and the user's explicit approval + screenshot review.

---

## 1. What was proven in this closer

| Obligation | Result | Evidence |
|---|---|---|
| **B2-9r — channel-inventory completeness** | **PROVEN (count 2 of 2)** | S3 fresh re-enumeration CLEAN (no CH-52); coordinator verified the load-bearing pillars independently: zero `.sol` diff 9bc8e97..110c7b9; entry-point counts re-derived (paymaster 37, TrustRegistry 15, registry 37); value-primitive inventory re-derived (one `.call{value:}`, zero delegatecall / selfdestruct / tx.origin); validation region has no unstipended external call. Letter move B2-9r NP→P; new headline 169 ids — **P58 / C50 / NP13 / R17 / S13 / D18**. |
| CH-49 (validation-gas stipend) | CLOSED — re-verified | Stipend present (`:3244`, 50,000); burn delta 9 gas on a window unit at wider burn levels (coordinator re-ran: 388,029 / 388,038). |
| CH-50 (DRAFT cap zeroing) | CLOSED — re-verified | All four gates present in code (coordinator verified each line); 19/19 attack paths + exact 0.307-ether real-EP scenario + new variants all pass (coordinator re-ran the harness 25/25 with S2's). |
| CH-51 (window policies) | CLOSED — re-verified | Six getters slimmed; window M2 284,416 / plain 278,846 reproduced exactly (coordinator); postOp artifact proven at trace level in both directions (cold OOG + warm fits); 220k/50k raise rejected at exactly 691,027 (coordinator's own worktree probe). |
| Proof ledger | Recount EXACT | Two independent fresh scripts (S3's and the coordinator's) reproduce 169 ids — P57/C50/NP14/R17/S13/D18, every intermediate headline, section subtotals 89/34/7/30, all spot checks. |
| Full forge suite | **816 / 0 / 2, 59 suites** | Coordinator's own clean-tree run, exit 0. Exact match. |
| SDK vitest | **142 / 142, 11 files** | Coordinator's own run. Exact match. |
| Contract sizes | All 8 exact | Coordinator's own runs, two methods. Paymaster 24,562 B (14 B margin). |
| 650k postOp floor adequate; 700k NOT REQUIRED | Ruled a third time | Governing basis is real-EP `handleOps` (W1 window postOp 447,473 gas, 202,527 margin — coordinator's own trace); forge-direct 671,024 / 688,393 measure failed settlements in a cold frame. Conditions C1–C5 recorded (coordinator report §6.2). |
| D-13 / N-CFG-3 promotion | Ruled: DO NOT PROMOTE | Tail bound re-derived (0.0193714 ether at e = 0.06 — Closer 14's correction verified); factorings verified exactly by the coordinator; exact-zero impossible from Closer 14's remainder, but general impossibility NOT proven; D-13r / P13-01' adopted nowhere in code. |
| F-S1-1 (a) boundedness | Ruled: CORRECTLY BOUNDED as a DEFAULT | Brick condition, detector thresholds, no-false-Healthy, recovery min-gate, runbook 1:1 all verified against code; brick-detector tests 6/6 (coordinator re-ran). Still a default under "Sob pass kor", not an explicit owner choice. |
| Warming dependency | Ruled: structural + unpinned, acceptable residual | Load-bearing step identified (full-struct `getPolicy` in check 3–5); re-run rule recorded. |

**No new channel. No refuted claim. Zero failures on the committed
tree in every run.**

---

## 2. Conditions of this pass (all must be honoured)

### C15-1 — R-23 (Critical, OPEN) — the binding condition

R-23 pause-drain stays OPEN. It is acceptable ONLY as a DISCLOSED
residual for a TESTNET deployment, and only if (i) the §9b halt +
detector monitoring + redeploy runbook are live, (ii) the
stream-controller owner key is separated from the
bundler-beneficiary key, and (iii) the fee-conditional economics are
recorded with the deployment. **Before any MAINNET or value-bearing
deployment it MUST be fixed** (pause treated like cancel at validation
— needs a new `isStreamPaused` getter; the paymaster's 14 B margin
makes any paymaster change a tight fit) **or explicitly accepted by
the owner on the record.** The cancel half has NO on-chain fix
consistent with R-1's fail-closed design. "Griefing loses money" is
FEE-CONDITIONAL (flips above ~36.5% fee asymmetry) and must never be
quoted without the equal-fees condition.

### C15-2 — D-13 stays C, N-CFG-3 stays NP

Promotion is NOT justified. Residue e is unproven in general;
D-13r / P13-01' is adopted nowhere. These stay as documented
conditional / not-proven obligations.

### C15-3 — F-S1-1 (a) remains a DEFAULT

The fail-closed acceptance was taken under the user's "Sob pass kor"
directive after two unanswered option questions — recorded as a
default, NOT as an explicit owner choice of (a) over (b). The owner
may override to (b) later via the recorded override path (fresh
security review, regression tests, closer re-run).

### C15-4 — Thin margins and unpinned warming persist

- Paymaster 14 B under the EIP-170 limit (thinnest recorded).
- PostOp cold headroom 877 gas (plain burning-defender, forge-direct);
  production margin 202,527 gas on the heaviest measured shape.
  The 877 figure must always carry its qualifier.
- Validation headroom 5.19% (window M2 284,416 vs 300k floor).
- Warming dependency unpinned; the re-run rule (coordinator report
  §6.7) must be followed on any validation-path change.
- Pharos gas schedule unverified (A5) — all gas floors measured on
  Foundry's Cancun schedule.
- `recordSpend` 196k stipend tight for first-op window settlements
  (fits in production only via `handleOps` warming); if it ever bites,
  fix the stipend, not the floor.

### C15-5 — Deployment inputs and approval still required

Nothing in this verdict authorises deployment or submission. Still
needed: competition link, testnet-only deployer wallet, PHRS funding,
alternate Atlantic RPC / Debug-API key, git remote URL, and the user's
explicit approval + screenshot review.

---

## 3. Explicit answers (as required by the brief)

- **Exact audited commit hash:**
  `110c7b9ad1e5e45f88c64f124afb2682085aca17`.
- **Exact tests executed and results:** full forge suite **816 passed /
  0 failed / 2 skipped, 59 suites** (coordinator's clean-tree run,
  139.75 s, exit 0); SDK vitest **142 / 142, 11 files**; sergeant
  harnesses re-run **25 / 25 PASS**; CH-48 honest 626,543 / burning
  registry 647,172 / burning defender 649,123; R-23 victim 382,607 /
  tx 522,413 / net −139,806 gwei; brick detector **6 / 6 PASS**;
  real-EP W1 window postOp **447,473 gas** (records land); 220k/50k
  raise rejected at exactly **691,027**; ledger recount **EXACT**
  (169 ids P57/C50/NP14/R17/S13/D18). Full detail:
  `PHASE_8_5_17_REGRESSION_RESULTS.md`.
- **Every remaining critical/high/medium risk:** R-23 (Critical, OPEN);
  14 B size margin (High fragility); D-13 (C) / N-CFG-3 (NP); F-S1-1
  (a) as a default; 877-gas cold postOp headroom; unpinned warming;
  tight 196k `recordSpend` stipend; unverified Pharos gas schedule
  (A5); CH-38 / CH-43 / CH-27 residuals; CH-30/CH-33 open by design.
  Consolidated list: coordinator report §7.
- **Whether R-23 is closed or soundly bounded:** NOT closed. Soundly
  bounded per-episode (≈H_halt + one op, fee-independent); cumulative
  loss across rebaselines NOT bounded; economics fee-conditional
  (flips above ~36.5%).
- **Whether B2-9r is PROVEN:** **YES — count 2 of 2 consecutive clean
  re-enumerations (Closer 14 + Closer 15), verified by the
  coordinator. Letter move NP→P recorded.**
- **Whether D-13/N-CFG-3 promotion is justified:** **NO.** Both stay
  (C / NP).
- **Whether F-S1-1 acceptance is correctly bounded:** **YES, as a
  DEFAULT** — correctly bounded, not an explicit owner choice.
- **Whether the 688,393 worst case changes the floor adequacy:** **NO.**
  649,123 is corrected to plain-shape only; the 650k floor is adequate
  under conditions C1–C5, governed by the real-EP basis (202,527 gas
  production margin on the heaviest measured shape).
- **Whether Closer 15 is genuinely complete:** **YES.** All three
  sergeant scopes completed; the coordinator independently re-ran every
  material measurement, recount, and citation; all contradictions
  between the three reports were found and resolved (coordinator report
  §5); no claim rests on a missing `/tmp` file or an unverified
  external assumption. The audit stops here — no Phase 8.5.18, no
  implementation changes.

---

## 4. Why CONDITIONAL PASS and not PASS

All assigned audit obligations were independently proven or
definitively ruled, and B2-9r — the defining gate of this closer — is
PROVEN. The pass is nevertheless CONDITIONAL because a Critical
channel (R-23) remains open, two obligations remain unproven as
properties (D-13, N-CFG-3), and F-S1-1 remains a default rather than
an explicit owner choice. Closer 14 returned CONDITIONAL PASS with the
identical residual set; the only status change in Closer 15 is B2-9r
NP→P, which does not address R-23, D-13, or N-CFG-3. Upgrading to a
full PASS while a Critical channel is open would be an optimistic
reinterpretation of missing evidence. The conditions in §2 are explicit
and finite; the project verdict for deployment purposes remains gated
by them.

---

## 5. Deliverables (repo root, committed locally)

1. `PHASE_8_5_17_S1_REPORT.md` — CH-49/50/51 + gas, 688,393, sizes, warming.
2. `PHASE_8_5_17_S2_REPORT.md` — D-13/N-CFG-3 + R-23 + F-S1-1 + floor.
3. `PHASE_8_5_17_S3_REPORT.md` — B2-9r re-enumeration + ledger + sizes.
4. `PHASE_8_5_17_COORDINATOR_REPORT.md` — Step 0, independent verification, cross-checks, rulings.
5. `PHASE_8_5_17_PROOF_LEDGER.md` — B2-9r NP→P; headline 169 ids — P58/C50/NP13/R17/S13/D18.
6. `PHASE_8_5_17_REGRESSION_RESULTS.md` — all test/measurement results.
7. `PHASE_8_5_17_FINAL_VERDICT.md` — this file.

Local commits only; no remote exists; nothing pushed. No deployment,
no submission, no Phase 8.5.18.
