# Phase 8.5 Re-Audit — Deployment Verdict

**Project:** Pharos GasPass (Pharos Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state audited:** HEAD `7305845` (Phase 8.5.1 fix pass)
**Auditors:** Independent re-audit sergeants, coordinated independently of both the Phase 8.5 audit team and the Phase 8.5.1 fix team.

## Verdict: CONDITIONAL PASS

The re-audit found **no unresolved Critical or High findings**, and the audit evidence is sufficient. The three Phase 8.5 blockers (CRIT-1, CRIT-2, HIGH-1) were each re-proven closed by independent reproduction against the real canonical EntryPoint v0.7.0 bytecode, with fail-on-old-code sensitivity checks.

A full PASS is not warranted: one new confirmed **Medium** residual (8.5.1-MED-1) and documented Lows and verification limitations remain, and they must be conditions on deployment, not footnotes.

## Why CONDITIONAL PASS (not PASS, not FAIL)

**Not FAIL:** CRIT-1 is re-proven closed (zero-anchor reject verified at the code line and by 6 independent real-`handleOps` rejection probes across all five clamps, sensitivity proven). CRIT-2 is re-proven closed for the arbitrary-attacker drain (admin gate + default-deny allowlist verified by code read and by independent probes with sensitivity proven; allowlisted policies still work). HIGH-1 is re-proven closed (floor 650,000 coordinated; binding worst case re-measured at 590,104 gas). No serious unexplained test failure: the full suite was run independently three times with exact match (601/0/2). The evidence is sufficient.

**Not PASS:** the re-audit found one new confirmed Medium and several documented Lows and verification limitations:

- **8.5.1-MED-1 (Medium, confirmed):** Without per-policy escrow, a single allowlisted (compromised or mistakenly approved) sponsor can still drain the entire shared deposit, and the only bound (defender caps) defaults to OFF. This is the remaining half of the original CRIT-2 impact, narrowed from "any address" to "any allowlisted sponsor". It does not re-open CRIT-2, but it must be addressed or explicitly accepted before deployment.
- **8.5.1-LOW-1 / 8.5.1-NEW-3 (Low):** the defender spend backstop is deployment-time configuration only, defaults OFF, and can silently be absent.
- **NEW-LOW-1 (Low):** postOp headroom is 9.21% floor-relative, not 10.1% — the ≥10% bar is not cleared under the original convention; the margin is thin (one more ~20k postOp feature breaches it).
- **Verification limitations:** T13 live tracer verdict still BLOCKED; no live Atlantic tests; per-tx gas limit unmeasured; live-accrual / no-checkpoint postOp regimes not re-measured (arithmetic only); the legacy TIMESTAMP path is still live until the flag flip.

## What this verdict does and does not mean

- **It does not mean the project is deployment-ready.** The deployment conditions in §4 must be met first, and the external blockers in §5 are unchanged.
- **It does not prove live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration.** Nothing in this re-audit does — those require the still-blocked T13 live verification, and this verdict is a CONDITIONAL PASS regardless.
- **It does not authorize deployment.** Do not deploy. Do not fund the paymaster with real PHRS. Do not run a live UserOperation against these contracts until the §4 conditions are met.
- **It does mean the Phase 8.5 FAIL is lifted at the code level.** The two Criticals and the High that caused the FAIL are closed, proven by independent reproduction — not by trusting the fix team's report.

## Conditions for deployment (all must be met)

1. **Close or explicitly accept 8.5.1-MED-1:** implement per-policy escrow (option A or B from `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b)), OR enforce a non-zero defender cap as a mandatory deployment step (refuse the first funded deployment while `globalSpendCap == 0`), OR record a documented acceptance of the residual blast radius (one allowlisted sponsor can drain the shared deposit) with the owner's explicit approval.
2. **Make the defender backstop mandatory, not warned-optional:** `globalSpendCap` + `spendRateThreshold` + window must be set at deployment, derived from the funded deposit (cap = deposit, window = 3600 s, threshold = cap/window); add a monitor-liveness check that `evaluateAndTrip()` is called on cadence.
3. **PostOp floor:** re-measure before any deployment; if `postOp` grows, raise the floor with it (never lower it); weigh the recorded 700,000-floor option (would restore ~18.6% floor-relative headroom). Adopt the floor-relative headroom convention as canonical and correct the 10.1% claim.
4. **Legacy-flag flip:** execute as a verified deployment step per runbook §8.2 (owner tx `setLegacyPaymasterDataAllowed(false)`, verify `false` + legacy op reverts). Until the flip, the legacy TIMESTAMP path is live and LOW-11's acceptance window never closes.
5. **Stake floors:** verify the deployed stake (≥ 1 PHRS recommended, ≥ 24 h unstake delay) via `getDepositInfo` before the first UserOp; the on-chain floors (0.1 ether / 3600 s) block only the degenerate case.
6. **Re-measure the two unmeasured postOp regimes** (live-accrual, no-checkpoint) before any deployment.
7. **Fix the Informational items** (dashboard `PolicyNotAllowlisted` reconciliation entry; fix-report commit-hash footer; LOW-3 pinned-address carve-out documentation; `sdk/src/config.ts` stale line references) — all doc-only, none gating, but none should ship stale.
8. **Obtain the T13 live safe-mode verdict** (still BLOCKED — needs a Debug-API endpoint + testnet wallet + PHRS) before claiming safe-mode compliance or running live UserOperations through a safe-mode bundler.

## External blockers (unchanged, still gate any live deployment)

- T13 live safe-mode verdict — **BLOCKED** (needs a Debug-API endpoint).
- Testnet deployer wallet — **BLOCKED** (needs the user, via a secure channel, never chat).
- PHRS funding — **BLOCKED** (needs the user).
- Alternate Atlantic RPC account key with Debug API + block-hash-object support — **BLOCKED** (needs the user).
- Official competition link/source, or standalone-build confirmation — **BLOCKED** (needs the user).
- Git remote URL — **BLOCKED** (needs the user).
- Per-transaction gas limit — **UNMEASURED** (needs live verification).

## Evidence

- Full re-audit: `PHASE_8_5_REAUDIT.md`
- Findings register: `PHASE_8_5_REAUDIT_FINDINGS.md`
- Independent test results: `PHASE_8_5_REAUDIT_TEST_RESULTS.md`
- Prior reports verified (not trusted): `PHASE_8_5_1_FIX_REPORT.md`, `PHASE_8_5_DEPLOYMENT_VERDICT.md`, `PHASE_8_5_FINDINGS.md`, `PHASE_8_5_INDEPENDENT_AUDIT.md`, `PHASE_8_5_TEST_RESULTS.md`, `PHASE_8_4_1_FIX_REPORT.md`
