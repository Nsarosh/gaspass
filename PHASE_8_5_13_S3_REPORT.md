# Sergeant 3 — Final Report: GasPass Phase 8.5.13 (D-3 re-derivation + records + C12-02 + proof ledger)

**Coordinator's note:** Sergeant 3 delivered this report in-chat (no
separate file was written by the sergeant). This file is the
coordinator's transcription of that delivered report, preserved
verbatim on disk. No content was added. Line numbers cited below are
as read at write time and may have shifted at merge (Sergeants 1–2
were editing the same contracts concurrently).

**Scope completed.** HEAD `25534e1`, nothing committed (coordinator commits). Local only, $0 spent, no deployment, no Mainnet, no PHRS, no keys. No `PHASE_8_5_12_*.md` / `GATE_D_*` / `PHASE_8_5_*.md` audit-evidence file was touched. My changes are exactly: 2 contract constants, 1 new test file, 2 new docs, 1 new script, 1 draft ledger file, 2 appended correction sections in living record docs.

## (a) D-3 re-derivation — option (ii) chosen

**Choice: (ii) DELETE the spec-form identity, re-derive from the code form.** Option (i) (make gates read `fundingSnapshot`) was rejected for three proven reasons: (1) `D0_p` cannot be made live without redefining it — the snapshot is written only by `fundPolicy` to the *live* deposit (including unattributed direct deposits), never set by the legacy `depositToEntryPoint` path, never updated by `rebaselineDeposit`; (2) any gate read would cost validation gas on a 0.89% floor (M2 297,329 vs 300k; Method A already breaches at 300,710); (3) it would change the brick condition. Option (ii) changes zero code.

**Derivation doc:** `docs/D3_REDERIVATION_8_5_13.md`

**Key result.** With code-form `E_p = fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal` and `SHORT_obs = E_p − D − prefund_current` (validation) / `E_p − D` (at rest), the telescoping lemma `SHORT_obs = X_rev + E − D_dep` per epoch (pinned by execution — see (c)) yields:
- **D-1 (code form):** two-sided float bound `−δ ≤ SHORT_obs ≤ H_halt`. The 8.5.6 §3 restatement collapses to `D_dep + δ ≥ E`; the loose `F ≥ 0` form is REFUTED as a code property.
- **GATE-HOT (code form):** `min(allowLedger, allowLive)` with `allowLedger = max(E_p − R − H, 0)`, `allowLive = max(D − R − H, 0)`; direct deposits can never fund an op through it (spending half) nor be drained by it (withdrawal half). **No bypass exists** (checked all 15 transitions).
- **D-13 (code form):** same-bundle bound `X_rev ≤ H_halt + maxSpendPerTx`, plus per-epoch T1, under precondition P-FLOAT-1 (`maxSpendPerTx ≠ 0`; check 8 skips zero-cap).
- Masking bound carried from U-7 §7.3 test 9, not re-proven — hence N-CFG-3 moves to CONDITIONAL, not PROVEN. **Caveat:** all `file:line` citations were re-verified at write time; Sergeant 1's concurrent lib edits shifted the lib's lines twice during the phase (lib `OE1_POST_OP_TAIL_GAS` moved `:263 → :266 → :318`, value unchanged). Function names + quoted code are the stable identifiers; the coordinator must re-verify line numbers at merge.

## (b) Record corrections (dated amendments, original text preserved)

- `docs/F_S1_1_ACCEPTANCE.md` **§8 (new):** the §1 claim "settled spend never moves `SHORT_obs`" is FALSE — measured +1,030 gas/op steady state pre-fix (+2,722 first op); after recalibration +1 gas/op. Corrected drift budget: per-op +1 gas/op, cumulative 1,742 gas after 50 ops, ops-to-halt ~60M @ 1 gwei / ~6M @ 10 / ~600k @ 100 (was ~58k / ~5.8k / ~580). F-S1-1 acceptance itself unchanged.
- `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` **D-3 correction (C12-06):** spec-form identity DELETED as an executable definition; `D0_p` recorded dead/stale; code-form `E_p` adopted; re-derivation delivered.
- Same file, **D-6 correction (C12-01):** ceiling effectively IMMUTABLE after first funding; re-setting possible ONLY for never-funded units; deploy procedure must treat the initial value as irreversible. Originally written CONDITIONAL; now **CONFIRMED** by Sergeant 2's landed work (`PHASE_8_5_13_S2_REPORT.md` §0/§3: C12-01 "DOCUMENTED, no code change", proven by test, runbook Step 2d + setter docstring; their only setter change is comment-only).

## (c) C12-02 fix — recalibration at the drift source, NOT a threshold raise

`H_halt` stays 0.06 ether — raising it above ~0.0603 would exceed the proven gross masking bound and weaken the halt; a fixed threshold can never fix unbounded linear drift anyway.

**Exact changes:** `OE1_POST_OP_TAIL_GAS` 16,800 → **17,944** (+1,144) in both copies — `contracts/GasPassPaymaster.sol:744` and `contracts/GasPassPaymasterLib.sol:318` (plus recalibration comments). Reconstruction is linear in that constant with slope 0.9 (+1 tail gas = +1 recorded, −0.1 via the 10% penalty term). Residual +1 gas/op is deliberately the safe side of zero.

**New tests** — `tests/regression/Phase8513Sergeant3.t.sol`, **3/3 PASS** (targeted re-run in the current tree: 13/13 incl. the 10 existing drift-shape tests):
1. 50-op long-run drift — per-op errors 1,693 first, then 1,1,1…; cumulative `SHORT_obs` **1,742 gas** after 50 ops.
2. Halt still trips on genuine shortfall — 10 drift ops execute, then a 3-op bundle at 50 gwei aborts with `UnaccountedShortfall`; deposit/target/ledger unchanged.
3. Telescoping lemma — `SHORT_obs == Σ(true−recorded) − D_dep` exact in wei; `fundingSnapshot == 0` on the legacy path.
**Fail-on-old demonstrated** (disposable copy `~/workspace/tmp-8513-mut/`, constants reverted, repo untouched): 50-op test FAILS at op 10 (cumulative 11,992 > 11,000 gas); halt + lemma tests PASS on old code, as designed. Existing drift tests now read 1,693 / 1 / 1 / 1 / 1 (was 2,722 / 1,030 × 4); 300k-call op 1,693; stream op 2,002.

## (d) Proof ledger — recount by script

**Script:** `scripts/recount_ledger.py` (durable in-repo; exit 0; reproduces every headline stage-by-stage from the 8.5.9 master tables, and the section sums cross-check independently). **Draft deliverable:** `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`

**Headline (Sergeant-3 scope only): 166 ids, P 62 / C 50 / NP 13 / R 17 / S 13 / D 11** (baseline after Closer 12: 166 ids, P 64 / C 49 / NP 14 / R 17 / S 13 / D 9 — reproduced exactly). **Three moves, all mine:**
- **N-CFG-3 NP→C** — re-derivation delivered, conditional on P13-01…P13-07 (J-13-03: not P, because the masking bound is carried and P-FLOAT-1 depends on C12-05).
- **C12-02 P→D** — fixed at source + guarded by the 50-op test (J-13-01).
- **C12-06 P→D** — spec form deleted + re-derivation delivered (J-13-02).
**No moves:** D-3 (R), D-3r (C), D-1 ledger row (C), D-13 (P), D-10 (P, note updated with recalibrated coefficients), D-6 (NP), F-S1-1 (P, ACCEPTED (a)), C12-01 (P flagged OPEN — S2 claims no letter move). Merge arithmetic for S1/S2 moves is in the ledger update §2.5 (each further P→D is P−1/D+1; if all four close, merged headline would be P 58 / C 50 / NP 13 / R 17 / S 13 / D 15).

## Paymaster size

- **With only my change** (disposable cal copy, clean tree + TAIL 17,944): **24,490 B, margin 86 B — identical to baseline.** My change is size-neutral.
- **Combined tree:** **24,557 B, margin 19 B** (lib 20,507 B). The +67 B is Sergeant 2's assembly `_requireHasCode` helper + setter call sites (S2 independently measured 24,557/19 B). ⚠️ **FLAG: 19 B margin is critically thin — any further paymaster growth re-opens F-858-1.**

## Full suite + what was NOT fixed

- Last full run with a captured summary: **789 passed, 4 failed, 2 skipped, 795 total, 52 suites** (baseline 769/0/2). Latest run re-confirmed the same 4 failures, all **Sergeant 2's CH-43 scope, not mine, and not caused by my change** (all `PointerHasNoCode` from the new setter code checks; my change cannot produce that error): `test_postOp_codelessRegistryEmitsAndSettles`, `test_med2_codelessDefenderCheck1FailsClosed`, `test_mandatory_codelessReservationAddress_reverts`, `test_regression_stream_eoaControllerValidationReverts`. All four are pre-existing tests S2 adapted (stdstore slot-write bypass) — the adaptation is in the tree but the tests still revert before their downstream assertions. **Do not merge with these 4 red; Sergeant 2 owns the fix.** S2's own suite is 14/14 green.
- **Not fixed (out of scope):** CH-48/C12-03 (Sergeant 1), CH-43/C12-04 (Sergeant 2 — fix claimed, 4 tests still red), CH-10/C12-05 (Sergeant 2 — fix claimed, pending coordinator verification; satisfies precondition P13-01 if accepted), C12-01 letter move (coordinator's call).
- **Not decided (user decisions):** F-S1-1 (a) vs (b); R-23 pause-drain (Critical, OPEN).
- **Remaining risks in my scope:** masking-bound interleave not re-measured on shipped code (blocks N-CFG-3/D-3r promotion to P); validation headroom 0.89% (Method A still breaches by 710 gas) and postOp 3.62% — both thin, not re-measured here (no validation-path code changed); the 50-op drift guard must be re-run after merging S1/S2 (their postOp-path changes could shift steady-state error — the guard catches it).

**Coordinator's postscript (not Sergeant 3's words):** the 4 red tests
above were repaired by Sergeant 2 and the merged suite is green —
coordinator-verified 794 passed / 0 failed / 2 skipped (796 total,
52 suites). See `PHASE_8_5_13_TEST_RESULTS.md` §5. The lib size in
the combined tree is 20,563 B at merge (not 20,507 B as measured
mid-phase — Sergeant 1's stipends added the difference). The 50-op
drift guard was re-run as part of the green full suite.
