# Phase 8.5.16 — Closer 14 Final Verdict

**Verdict: CONDITIONAL PASS.**

**Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (Phase 8.5.15 fix phase),
branch `master`, repo `~/workspace/pharos-gaspass/`. **Date:** 2026-12-08.
**Mode:** READ-ONLY audit. Local only, $0 spent, no deployment, transactions, PHRS,
Mainnet, private keys, or paid services.

**A CONDITIONAL PASS does not authorize deployment or submission.** The project verdict
stays **FAIL** until Closer 15 also passes cleanly. Do not begin Phase 8.5.17 or modify
implementation on the strength of this verdict.

## Why CONDITIONAL PASS — and why not PASS, not FAIL

- **Not PASS:** a full PASS would require every required obligation independently proven.
  Three are not: B2-9r is NOT PROVEN (it needs a second consecutive clean audit —
  Closer 15); D-13 is CONDITIONAL and N-CFG-3 is NOT PROVEN (promotion correctly not
  justified); R-23 is OPEN (Critical). A PASS would overclaim.
- **Not FAIL:** a FAIL in this project's lexicon means the audit found new findings or
  refuted claims (Closer 12 found CH-42–CH-47; Closer 13 found CH-49/CH-50/CH-51).
  Closer 14 found **no new channel (no CH-52)**, refuted **no** 8.5.15 claim, and
  verified every fix it was tasked to verify. A FAIL would be dishonest about what
  happened — and it would reset the B2-9r count to 0, destroying the two-consecutive-
  clean structure this audit was explicitly set up to start (count 1 of 2).
- **CONDITIONAL PASS:** the audit's own obligations are all met (fixes verified, clean
  re-enumeration count 1, promotion correctly refused, ledger exact, tests/sizes exact),
  and the remaining opens are the standing residuals the task explicitly told this
  closer to audit *as residuals* rather than to close. The conditions below name them.
  The one tension is stated plainly: R-23 is Critical, so "only non-critical residuals
  remain" is not literally true — R-23 is carried as an *explicitly bounded* residual
  (per-episode bound by H_halt, §9b halt + key separation), which is the project's
  adopted framing, and it is precisely why the project verdict stays FAIL and why a
  full PASS is not given.

## Conditions of this CONDITIONAL PASS

1. **Closer 15 must also be a clean re-enumeration.** B2-9r count is 1 of 2. If Closer 15
   finds any new channel or any incompleteness, the count resets to 0 and this verdict
   is void as a step toward B2-9r.
2. **R-23 stays OPEN (Critical) as a bounded residual** — per-episode drain bounded by
   H_halt; the absolute "griefing loses money" claim is fee-conditional (flips at ~37%
   fee gap) and must not be quoted without the equal-fees condition; repeatable across
   rebaselines (sponsor absorbs the loss per episode).
3. **D-13 stays C, N-CFG-3 stays NP.** Promotion is not justified (see below).
4. **F-S1-1 (a) stays a default**, not an explicit owner choice of (a) over (b). The
   brick remains possible by construction; monitoring + redeploy recovery is the
   mitigation, not a fix.
5. **Thin margins stand:** 14 B EIP-170, 877 gas postOp headroom, 5.2% validation
   headroom. Any paymaster or postOp-affecting change must re-measure them.
6. **The warming dependency is unpinned:** the forge-direct 671k/688,393 failures are
   verified artifacts, but no test asserts "validation warms recordSpend's slots" as an
   invariant. Any validation-path change must re-run the real-EP window tests.
7. **All gas floors rest on the unverified Pharos gas schedule (A5).** If Atlantic
   prices any postOp-path opcode higher, the 877-gas margin evaporates.

## Required answers

- **Exact audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b`.
- **Tests executed and results:**
  - Full forge suite: **816 passed / 0 failed / 2 skipped (818 total), 59 suites** —
    run independently by the coordinator (392.66 s) and by S3 (393.48 s); S1/S2 runs
    reconcile exactly (835 and 842 with their own harnesses present). Exact match.
  - SDK vitest: **142 passed / 142, 11 files** — run independently by coordinator, S1, S3.
  - S1 harness (8 tests): **8/8 PASS** — re-run by the coordinator.
  - S2 harnesses (26 tests): **26/26 PASS** — re-run by the coordinator.
  - S3 recount script: **exact match** (169 ids) — re-run by the coordinator.
  - Full detail: `PHASE_8_5_16_REGRESSION_RESULTS.md`.
- **R-23: OPEN (Critical), NOT closed; soundly bounded only per-episode.** No on-chain
  fix exists. The per-episode drain is bounded by H_halt (≈ 0.06 ether + one op charge;
  S2 C3 measured net 0.0601054432 over 476 cycles, formula holds). The absolute
  "griefing loses money" claim is **fee-conditional** (S3: flips when the victim op's
  fee exceeds the bundle tx price by > ~37%) and must not be quoted without the
  equal-fees condition. The bound is per funding episode, not per sponsor lifetime —
  after the halt trips, the owner rebaselines (sponsor absorbs the loss) and the
  episode can repeat. The live masking primitive is **pause**, not cancel (S2 C1/C1b:
  validation does not check paused; cancel cannot land between on-chain validation
  and postOp of the same op from outside). Mitigations remain the §9b halt + key
  separation.
- **B2-9r: CLEAN re-enumeration — count is now 1 of 2 (NOT reset to 0).** S3's fresh
  enumeration from shipped source found no CH-52, no missing/duplicate channel, no
  vacuous claim. B2-9r itself stays NOT PROVEN until Closer 15 is also clean.
- **D-13 / N-CFG-3 promotion: NOT justified. Both stay (C / NP).** The masking
  interleave (P13-03) was re-measured on shipped code and its bound holds (S2 C3),
  but the residue-e construction's key step (settling D_live to exactly 0) was NOT
  achieved in a systematic attempt (S2 C4: best remainder 0.001783651994628895 after
  16 divisor searches), so e in the zero-cap state is still unproven. The restated
  D-13r / P13-01' is sound as a statement but **not adopted** anywhere. Correction
  recorded: even at e = 0.06 the true max tail is **0.0193714 ether** (check 10c caps
  it), not 0.0305.
- **CH-51 postOp artifact claim: HOLDS (verified at trace level).** Forge-direct window
  postOp 671,048 (honest) / 688,393 (burning-defender) fails with both records lost
  because `recordSpend` consumes its full 196,000 stipend OOG on a cold access list;
  inside real `handleOps` the same calls cost 160,077 / 7,899 — validation warms exactly
  the slots postOp writes (52,000 saved). Real-EP W1'/W3/W4 (shipped 300k/650k floors,
  both records landing, incl. burning defender in both postOp modes) prove the shipped
  196k/30k stipends suffice in production. The 220k/50k raise was re-tested and
  correctly rejected at exactly 691,027. The 700k floor is NOT required. Caveat: the
  warming dependency is structural, not pinned as an invariant (condition 6 above).
- **Closer 14 genuinely complete: YES, as an audit.** All three Closer 13 findings
  (CH-49/CH-50/CH-51) verified closed by independent re-measurement; the B2-9r
  re-enumeration is clean (count 1 of 2); the ledger recount is exact; forge 816/0/2
  and SDK 142/142 reproduce exactly; all sizes reproduce exactly. What is NOT complete
  is the *project*: B2-9r needs Closer 15, R-23/D-13/N-CFG-3/F-S1-1 remain as residuals,
  and deployment still needs the user's inputs (competition link, testnet wallet, PHRS,
  Debug API key, git remote) plus explicit approval with screenshot review.

## Every remaining critical / high / medium risk

| # | Item | Severity | Note |
|---|---|---|---|
| 1 | R-23 pause-drain | **Critical, OPEN** | Per-episode bound sound (H_halt); absolute "loses money" fee-conditional; repeatable across rebaselines; live primitive is pause. |
| 2 | B2-9r | NOT PROVEN | Count 1 of 2; Closer 15 must also be clean. |
| 3 | D-13 / N-CFG-3 | C / NP | Promotion not justified; residue e unproven; D-13r/P13-01' not adopted. |
| 4 | F-S1-1 (a) | Accepted residual (DEFAULT) | Brick possible by construction; not an explicit owner choice. |
| 5 | Paymaster size margin 14 B | High (fragility) | Any paymaster addition > 14 B re-opens F-858-1; solc/optimizer drift (1000 runs = 26,909 B); Atlantic EIP-170 enforcement unverified; size test is a cliff test, no early warning. |
| 6 | PostOp headroom 877 gas | High (thin) | Adequate as a cold-case bound given production warming evidence; not comfortable; rests on unverified Pharos gas schedule (A5). |
| 7 | Validation headroom 5.19% | Low (cleared) | 0.89% flag genuinely cleared; still re-measure on any validation change. |
| 8 | Warming dependency unpinned | Medium | No invariant pins "validation warms recordSpend's slots"; a validation-path change could silently turn the forge-direct artifact into a production failure. |
| 9 | Pharos gas schedule unverified (A5) | Medium (project-level) | Qualifies every gas floor in the project. |
| 10 | CH-38 residual (defender↔policy 1:1 procedure-only) | Low | Requires deliberate mis-wiring against procedure. |
| 11 | CH-43 singleton-path residual | Medium | DeployGasPass/ConfigureGasPass do not call VerifyWiring; setter checks still cover it. |
| 12 | CH-27 residual (one reservation, two units) | Low | Procedure-only fix (per-unit reservations). |
| 13 | Failure-feed loss under burning defender | Low–Medium | Silent by design (`failureRate == 0` while `DefenderReportFailed` ×3); monitor the events, not the feed. |
| 14 | Exact-zero (D-13 residue) not proven impossible | Low–Medium | Longer divisor search might find it; if it does, the tail (≤ 0.0193714 at e = 0.06) becomes reachable and D-13r needs re-examination. |
| 15 | Cancel-via-allowlisted-helper | Low (note) | In-`handleOps` cancel is blocked by the target denylist, but an allowlisted helper contract calling `cancelStream` would open it — a sponsor-trust-boundary decision, not a code defect. |

## What Closer 14 verified closed (from Closer 13)

- **CH-49 — CLOSED.** Stipend present at Paymaster `:3244` (50,000, matching the lib
  twin); burn delta 9 (wider burn range than the original test); old delta 140,123
  reproduced exactly on `a6f0741`.
- **CH-50 — CLOSED.** All four legs verified in code; 19/19 attack paths revert
  (mock EntryPoint); exact 0.307-ether scenario reverts on the real EntryPoint
  (`MaxSpendPerTxExceeded`, 0.30654 ether vs 0.01 cap). Extra defence found: binding
  itself reverts `ZeroMaxSpendPerTx` on a zero-cap policy.
- **CH-51 — CLOSED.** Six getters slimmed (wording correction: five read one policy
  slot, `getRemainingWindowTx` reads two); window M2 284,416 / plain 278,846 reproduced
  exactly; postOp artifact proven at trace level; 220k/50k raise correctly rejected
  at 691,027; 700k floor not required.
- **CH-10 — CLOSED. CH-46 — CLOSED. C12-05 — DISCHARGED (genuinely).**

## Deliverables (this phase, repo root)

1. `PHASE_8_5_16_S1_REPORT.md` (Sergeant 1 — CH-49/CH-51 gas + stipends)
2. `PHASE_8_5_16_S2_REPORT.md` (Sergeant 2 — CH-50/C12-05 + D-13/N-CFG-3)
3. `PHASE_8_5_16_S3_REPORT.md` (Sergeant 3 — B2-9r enumeration + ledger + sizes)
4. `PHASE_8_5_16_COORDINATOR_REPORT.md` (Step 0 baseline + Step 4 independent verification)
5. `PHASE_8_5_16_PROOF_LEDGER.md` (fresh recount — 169 ids, exact match, no letter moves)
6. `PHASE_8_5_16_REGRESSION_RESULTS.md` (all runs, measurements, sizes)
7. `PHASE_8_5_16_FINAL_VERDICT.md` (this file)

Harnesses (durable, outside the repo): `~/workspace/8516-backup/s1/`,
`~/workspace/8516-backup/s2/`, `~/workspace/8516-backup/s3/`.

## Next step

**Closer 15** — the second consecutive clean re-enumeration B2-9r requires. Do NOT begin
Phase 8.5.17 or modify implementation. Project verdict stays FAIL until Closer 15
passes; deployment/submission remain unauthorized.
