# GasPass — Phase 7.2 Remediation Report: SDK Remediation + Full-System Regression Audit

**Date:** 2026-12-07 · **Priority:** P0 — required before deployment
**Scope:** Dashboard (`app/`), smart contracts (`contracts/`), SDK (`sdk/`), and the three new features (Policy Optimizer, Atomic Sponsorship Reservation, Trust & Reputation Engine).
**Nature:** Remediation and verification only. No new features. No deployment. No redesign.
**Auditors:** Sergeant 1 (SDK defects), Sergeant 2 (ABI reconciliation + postOp accounting), Sergeant 3 (feature audit + cross-feature scenarios + full verification).

**Verdict:** All Phase 7.1 issues are fixed and verified. Two new real defects found in Phase 7.2 (optimizer budget clamp, reservation budget deduction) were proven by failing tests and fixed. Full suite is green: **forge 397/397, fuzz-1000 397/397, vitest 83/83, dashboard build + typecheck clean, UI 32/32 checks.** GasPass is **not** production-ready and **not** deployable yet — deployment blockers (§12) are unchanged and all live-integration items remain unverified.

**Statuses used:** VERIFIED · FIXED AND VERIFIED · OPEN · BLOCKED · NOT TESTED

---

## 1. Every original Phase 7.1 issue

Source: `DASHBOARD_AUDIT.md` (Phase 7.1, 2026-12-07). The audit found 6 UI bugs and 4 ABI/accounting fails; the dashboard-side fixes landed in 7.1, the SDK-side items were left open for this phase (§9 of the audit).

| # | Phase 7.1 issue | Audit ref | Status after 7.2 |
|---|---|---|---|
| T4 | SDK vitest 54/55 — `test/sponsored-call.test.ts` "foo() executes, settles, and debits exactly the charged cost" failing at `expect(status.settlementFound).toBe(true)` | §1.1, §9.1 | **FIXED AND VERIFIED** |
| A4 | Stale hand-written `SpendSettled` fragment — dashboard `liveAdapter.ts` (7 fields, topic0 `0x2424b296…`) and SDK `status.ts` (same). Dashboard fixed in 7.1 (§5.1); SDK copy open | §2.1, §9.1 | **FIXED AND VERIFIED** |
| A5 | Finding 1 errors unmapped in SDK decoder — `PmPostOpGasTooLow` / `PmVerificationGasTooLow` fall through to generic `UNKNOWN_ERROR`; `InvalidStatusTransition` factory reads `a[2]` as "from" and `a[3]` (undefined) as "action" | §2.1, §9.2 | **FIXED AND VERIFIED** |
| A6 | Rejection reconciliation counts stale — `rejections-reconciliation.ts` claimed 80 error declarations | §2.1, §5.4 | **FIXED AND VERIFIED** (count corrected, see §8) |
| B2 | postOp gas excluded from sponsor-cost reporting (dashboard) | §2.1, §5.2 | **FIXED AND VERIFIED** (fixed in 7.1; re-verified end-to-end in 7.2, §9) |
| B1 | Budget `available` definition wrong (dashboard) | §5.3 | **VERIFIED** (fixed in 7.1; re-verified in 7.2) |
| B5 | Note in §2.1 header (dashboard rejection-reference nit) | §2.1 | **VERIFIED** (covered by the §8 reconciliation) |
| U1 | CRITICAL — mobile hamburger did nothing at 375px on all routes (`Layout.tsx` wired it to `onCloseMobile`) | §2.2, §5.5 | **VERIFIED** (fixed in 7.1; re-verified live in 7.2, §6) |
| U2 | HIGH — horizontal page overflow on all 9 routes at 375px and 761–~880px | §2.2, §5.6 | **VERIFIED** (fixed in 7.1; re-verified 0 overflows in 7.2, §6) |
| U3 | HIGH — Policies "Apply changes" (behaviour) | §2.2, §5.7 | **VERIFIED** (fixed in 7.1; re-verified in 7.2) |
| U4 | MEDIUM-HIGH — Analytics overflowed at 1440px; stat values showed raw float noise | §2.2, §5.8 | **VERIFIED** (fixed in 7.1; re-verified in 7.2) |
| U5 | MEDIUM — light-theme muted contrast (2.89–3.1:1, below AA) | §2.2, §5.9 | **VERIFIED** (fixed in 7.1 to ≥4.5:1; re-verified in 7.2) |
| U6 | LOW — favicon | §2.2, §5.10 | **VERIFIED** (fixed in 7.1) |
| P1 | PHRS decimal BigInt fix (`PHRS('42.5')` threw "Cannot convert 42.5 to a BigInt") | §5.11 | **VERIFIED** (holding; re-checked in 7.2 — no other decimal-to-BigInt conversion of the same class found) |

---

## 2. Root cause (per issue)

- **T4 / A4 — SpendSettled drift.** The contract's `SpendSettled` event gained an 8th field, `postOpGasReserveCost`, in the Finding 1 fix (`contracts/GasPassPaymaster.sol:384-401`). The hand-written fragments in `sdk/src/status.ts:56-58` (7 fields) and the dashboard's `liveAdapter.ts` were never updated. Topic0 of the stale 7-field fragment is `0x2424b296…`; the contract's is `0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216`. `getLogs` therefore matched nothing and settlement was never found. Proven with viem against the contract and the Foundry artifact (`out/GasPassPaymaster.sol/GasPassPaymaster.json`).
- **A5 (decoder gaps).** `PmVerificationGasTooLow(uint256 declared, uint256 floor)` and `PmPostOpGasTooLow(uint256 declared, uint256 floor)` (`GasPassPaymaster.sol:439,444`) were present in the generated `gasPassPaymasterErrorsAbi`, so viem could decode them, but `ERROR_MAP` in `sdk/src/errors.ts` had no entries — they fell through to generic `UNKNOWN_ERROR`. The `InvalidStatusTransition` factory read `a[2]` as "from" (actually the action string) and `a[3]` (always `undefined`) as "action", against the contract declaration `InvalidStatusTransition(bytes32 policyId, PolicyStatus from, string action)` (`contracts/GasPassRegistry.sol:140`; `PolicyStatus` enum `DRAFT=0, ACTIVE=1, PAUSED=2, REVOKED=3`, `contracts/SponsorshipPolicy.sol:44-49`).
- **A6 (counts).** The reconciliation was hand-counted and went stale as contracts grew. The audit's "82" was itself wrong: verified by parsing `contracts/*.sol` and computing selectors, the repo has **101 declarations**; **84 across the audit's six-file scope** (the paymaster declares **38**, not 36 — the audit missed `ReservationNotConfigured` / `ReservationReadFailed`). Distinct names: **92**.
- **B2 / B1.** Dashboard accounting predated the Finding 1 reserve; sponsor cost was reported as `actualGasCost` only, and `available` was computed without the reserve. Both were fixed in 7.1 (§5.2, §5.3) and re-verified in 7.2 (§9).
- **U1–U6.** Dashboard wiring/CSS defects, all fixed in 7.1 (§5.5–§5.10); re-verified live in 7.2 (§6).
- **New defects found in 7.2 (not Phase 7.1 issues):** S1 — the Policy Optimizer engine recommended caps above a finite sponsor budget (root cause: no budget clamp in the recommendation path); S5 — `GasPassPaymaster._checkSpending` Check 9 compared worst-case cost against the *full* remaining budget instead of the budget net of committed reservations (root cause: the reservation deduction was applied to quota, daily spend, and the advisory `_evaluateCosts`, but not to the budget check). Both proven by failing tests before the fix (see §5).

---

## 3. Files changed

### SDK (Sergeant 1 + Sergeant 2)
- `sdk/src/status.ts` — 8-field `SpendSettled` fragment; `SpendSettlement` gained `postOpGasReserveCost: bigint`; `pendingStatus`/`withSettlement`/both wait paths carry it through; stale header comment corrected (split sums to the *settled* cost, not `actualGasCost` alone).
- `sdk/src/types.ts` — `SponsoredTransactionStatus` gained `postOpGasReserveCost: bigint | null`; doc corrected to the Finding 1 invariant.
- `sdk/src/errors.ts` — new codes `PM_VERIFICATION_GAS_TOO_LOW` / `PM_POST_OP_GAS_TOO_LOW`; new `PaymasterGasFloorError` class; `ERROR_MAP` entries for both with `(declared, floor)` decoding; `InvalidStatusTransition` factory fixed to `a[0]`→policyId, `a[1]`→from, `a[2]`→action; new `policyStatusName` helper.
- `sdk/src/index.ts` — `PaymasterGasFloorError` exported.
- `sdk/src/abis.generated.ts`, `sdk/src/inspection-abis.generated.ts` — **regenerated only** (were stale: 41 paymaster errors vs the artifact's 43, missing the 2 reservation errors; idempotent on second run).
- `sdk/README.md` — 2 new codes + corrected counts/notes.

### Contracts (Sergeant 3)
- `contracts/GasPassPaymaster.sol` — `_checkSpending` Check 9 now deducts committed reservations from remaining budget before the check (`remainingBudget = remainingBudget > reserved ? remainingBudget - reserved : 0`, same saturating pattern as `_evaluateCosts`). No ABI surface change.

### Dashboard (Sergeant 2 + Sergeant 3)
- `app/src/rejections.ts`, `app/src/rejections-reconciliation.ts` — all 34 SDK codes listed; corrected counts/notes.
- `app/src/policyOptimizer/engine.ts` — `capAtBudget()` clamps `maxSpendPerTx` / `dailySpendLimit` / `perUserCap` to a finite sponsor budget and states the cap in the recommendation's `why`; short-history info risk when `seriesDays < 7`.
- `app/src/screens/PolicyOptimizer.tsx` — footer method note (budget cap).
- `app/src/policyOptimizer/engine.test.ts` — 2 new tests + fuzz budget invariant (see §5).

### Docs
- `ABI_ERROR_RECONCILIATION.md` (new) — full 92-row per-error table: name, file, signature, selector, SDK mapping, dashboard mapping, test coverage, gaps.
- `docs/ARCHITECTURE.md` — §2.6 (budget deduction from reservations) and §8 (budget cap, short-history risk).

### Tests (new files)
- `sdk/test/spend-settled.test.ts` (new, 4 tests) — topic0 + fragment-vs-generated-ABI drift guard.
- `sdk/test/postop-accounting.test.ts` (new, 14 tests) — settlement lookup + accounting (§9).
- `tests/integration/CrossFeature.t.sol` (new, 8 tests) — cross-feature scenarios (§10).
- Additions to `sdk/test/errors.test.ts` (+10 tests for the two gas-floor errors) and `sdk/test/errors.test.ts` (InvalidStatusTransition regression tests), `app/src/policyOptimizer/engine.test.ts` (+2 tests + fuzz invariant).

---

## 4. Exact remediation (per issue)

- **T4 / A4:** Replaced the stale 7-field hand-written `SpendSettled` fragment in `sdk/src/status.ts` with the 8-field definition byte-identical to the dashboard's fixed fragment (`app/src/adapters/liveAdapter.ts:97`) and to the generated ABI (`src/inspection-abis.generated.ts:872`). Verified topic0 `0xda666127…` against the contract and the Foundry artifact. `SpendSettlement` now carries `postOpGasReserveCost`, decoded via the existing `reqBigint` guard. The previously failing test's sum/quota assertions were **corrected** to the contract's verified invariant (`stream+base == actualGasCost + postOpGasReserveCost`, Foundry `test_f1_settledSpendIncludesPostOpReserve`, `GasPassPaymaster.sol:396`) — exact equality preserved — and **strengthened** with `postOpGasReserveCost > 0` and `status.postOpGasReserveCost == settlement.postOpGasReserveCost` assertions. No assertion was loosened or removed. The pre-Finding-1 assertions could never have passed against the current contract (they were unreachable before, since the test failed earlier at `settlementFound`).
- **A5:** Added `PM_VERIFICATION_GAS_TOO_LOW` / `PM_POST_OP_GAS_TOO_LOW` codes and `PaymasterGasFloorError` to `sdk/src/errors.ts`, with `(declared, floor)` decoded into typed `details` and the floor values in the message. Fixed the `InvalidStatusTransition` factory to `a[0]`/`a[1]`/`a[2]`; added `policyStatusName` mapping the decoded uint8 to `DRAFT/ACTIVE/PAUSED/REVOKED (n)` (falls back to the raw value for non-numeric/malformed input so the factory never throws).
- **A6:** Re-counted from source (101 repo-wide, 84 in scope, 92 distinct names) and corrected `rejections-reconciliation.ts`, the dashboard `rejections.ts`, and `sdk/README.md`. Full table in `ABI_ERROR_RECONCILIATION.md`.
- **B2 / B1:** No further code change in 7.2 — the 7.1 dashboard fixes were re-verified end-to-end (see §9): dashboard `totalCostWei = actual + reserve`; budget `available = total − spent − reserved` (saturating).
- **U1–U6, P1:** No further code change in 7.2 — re-verified live (see §6); the PHRS decimal fix was re-checked and no other decimal-to-BigInt conversion of the same class exists in the dashboard.
- **S1 (new, optimizer):** `capAtBudget()` in `app/src/policyOptimizer/engine.ts` clamps all spend-cap recommendations to a finite sponsor budget and states the cap in the `why`. **S12 (new, optimizer):** info risk "Short utilization history (N days)" when `seriesDays < 7`.
- **S5 (new, reservation):** `_checkSpending` Check 9 in `contracts/GasPassPaymaster.sol` deducts committed reservations from remaining budget before the check. `docs/ARCHITECTURE.md` §2.6 updated to state the budget deduction.

---

## 5. Regression tests added

| Test file | Tests | Covers |
|---|---|---|
| `sdk/test/spend-settled.test.ts` (new) | 4 | topic0 equals `0xda666127…` and not stale `0x2424b296…`; fragment selector matches the generated paymaster ABI event exactly (8 inputs, names in order); a log encoded **only from the generated ABI** decodes through the hand-written fragment with all 8 arguments correct and the Finding 1 invariant holding; a log from the stale 7-field fragment carries the wrong topic0. (`encodeEventLog` does not exist in this repo's viem 2.58.10 — the log is built from `encodeEventTopics`/`encodeAbiParameters`.) |
| `sdk/test/errors.test.ts` (extended) | +10 (12→22) | Both gas-floor errors decode to `PaymasterGasFloorError` with correct code/revertName/details/message (never `UNKNOWN_ERROR`); boundary `declared == floor`; `FailedOpWithRevert` wrapping `PmPostOpGasTooLow` decodes the inner revert; malformed cases — truncated selector-only payload degrades to `UNKNOWN_ERROR` without throwing; trailing garbage after a valid payload still decodes the intact args (viem's decoder ignores trailing bytes; the test asserts the actual behaviour). Plus `InvalidStatusTransition`: all three decoded values for `from=3`/`'activate revoked policy'` (message contains `REVOKED` and the action); all four `PolicyStatus` values × distinct actions; truncated data degrades to `UNKNOWN_ERROR` without throwing; short-args viem-decoded error invokes the factory without throwing and returns a typed error with `from`/`action` as `undefined`. |
| `sdk/test/postop-accounting.test.ts` (new) | 14 | Missing log → null; valid log → full settlement incl. reserve; stale-topic and unrelated-topic logs → null (never mis-decoded); wrong-hash → null; tampered reserve → mismatch detectable from the returned settlement; `postOpReverted` mode decodes; failed postOp that never settles → null; repeated lookup idempotent (3 queries, same result); duplicate logs → first only, never summed; stream/base split reconciliation (stream-linked, base-only, zero-reserve edge); plus one real anvil op. The mocked RPC simulates `eth_getLogs` topic filtering honestly (topic0 from the fragment passed in, decode with that fragment); all logs are built from the generated ABI only. |
| `tests/integration/CrossFeature.t.sol` (new) | 8 | S2a, S2b, S3, S4b, S5, S7, S9, S11 (see §10). S5 was observed failing pre-fix. |
| `app/src/policyOptimizer/engine.test.ts` (extended) | +2 + fuzz | Budget clamp test incl. unlimited-budget no-clamp case; fuzz invariant that no spend-cap recommendation exceeds a finite budget (1000 cases); short-history info risk (3-day raises it, 7-day does not). |
| `sdk/test/sponsored-call.test.ts` (corrected, not weakened) | 0 new | Assertions corrected to the Finding 1 invariant (exact equality preserved) and strengthened with `postOpGasReserveCost > 0` and cross-field equality assertions. |

No existing test was deleted, skipped, downgraded, loosened, or replaced with an easier test. No security control was weakened.

---

## 6. Exact commands and exit codes

All commands run 2026-12-07 from `~/workspace/pharos-gaspass/` unless noted. Foundry 1.10.1.

| # | Command | Exit | Result |
|---|---|---|---|
| V1 | `npx tsc -p tsconfig.json --noEmit` in `sdk/` | 0 | clean (run before and after test edits) |
| V2 | `npx vitest run` in `sdk/` (baseline, before fixes) | 1 | **54 passed / 1 failed (55)** — settlement test failing at `expect(status.settlementFound).toBe(true)` |
| V3 | `npx vitest run` in `sdk/` (after Sergeant 1 fixes) | 0 | **69 passed / 0 failed (69)** — run twice consecutively, identical |
| V4 | `npx vitest run` in `sdk/` (after Sergeant 2 additions) | 0 | **83 passed / 0 failed, 7 files** |
| V5 | `forge test` (baseline, before 7.2 changes) | 0 | **389 passed, 0 failed, 0 skipped, 20 suites** |
| V6 | `forge test` (after 7.2 changes) | 0 | **397 passed, 0 failed, 0 skipped, 21 suites, 253.33 s** |
| V7 | `forge test --fuzz-runs 1000` | 0 | **397 passed, 0 failed, 0 skipped, 21 suites, 134.12 s** — no suite reduced, no fuzz runs lowered |
| V8 | `forge build` | 0 | clean (lint advisory only) |
| V9 | `npm run build` in `app/` | 0 | vite built in 4.55 s. Advisory only: main chunk 776.21 kB (gzip 219.40 kB) > 500 kB warning (was 716.82 kB in 7.1; growth is the three new screens) |
| V10 | `npm run typecheck` in `app/` | 0 | clean, no errors |
| V11 | `npm run test:optimizer` in `app/` | 0 | **19 passed, 0 failed** (was 17; +2 new) |
| V12 | `npm run generate:abis` + diff in `app/` | 0 | **Byte-identical** — dashboard ABIs current (registry 70, paymaster 100, stream 39, NFT 65, defender 80, trust 36, reservation 51, entrypoint 6). The paymaster change adds no ABI surface. |
| V13 | Dashboard UI — CDP, headless Chromium 1255, production build via `vite preview` | 0 | **32/32 checks pass, 0 JS exceptions.** All 12 routes render at 1440px dark (h1 + text present, `scrollWidth` 1425 ≤ 1440) and at 375px (`scrollWidth` 375 = `innerWidth` 375, no overflow); light theme toggles (`data-theme=light`, no overflow); live mode shows UNCONFIGURED + disconnected banner on Overview; hamburger opens drawer (scrim), navigates to Trust, closes drawer; optimizer/reservations/trust screens show all key sections; Trust "Apply changes" disabled; transactions no-match empty state renders. Screenshots: `/tmp/gaspass-72/shots/` (+ `ui-report.json`). Notes: first run showed 3 FAILs, all harness artifacts, each re-verified — uppercase CSS labels broke case-sensitive matching, nav items are `<button>`s not `<a>`s, and one hamburger run was a timing flake (detailed debug run proved every step; re-run 3/3 pass). 16 failed requests, all `net::ERR_TUNNEL_CONNECTION_FAILED`, all during the live-mode check (sandbox has no route to the Atlantic RPC); **0 failed requests in demo mode**. Preview + Chrome shut down afterwards. |

---

## 7. Test results before and after

| Suite | Before (Phase 7.1 end) | After (Phase 7.2) | Delta |
|---|---|---|---|
| `forge test` (contracts) | 297 passed, 0 failed, 15 suites | — | — |
| `forge test` (after three features, 7.2 baseline) | 389 passed, 0 failed, 20 suites | **397 passed, 0 failed, 21 suites** | +8 cross-feature tests |
| `forge test --fuzz-runs 1000` | 297 passed | **397 passed, 0 failed** | +100 (features + cross-feature) |
| Invariants | 9/9 | **9/9** (included in the 397) | 0 |
| Attack Arena | 10/10 | **10/10** (included in the 397) | 0 |
| Adversarial | 17/17 | **17/17** (included in the 397) | 0 |
| SDK `vitest run` | 54 passed / 1 failed (55) | **83 passed / 0 failed (7 files)** | +14 spend-settled/postop/decoder tests, +1 fixed settlement test, +14 postop-accounting tests |
| SDK `tsc --noEmit` | exit 0 | **exit 0** | 0 |
| Dashboard `npm run build` | exit 0 | **exit 0** | 0 |
| Dashboard `npm run typecheck` | exit 0 | **exit 0** | 0 |
| Optimizer engine tests | 17 passed | **19 passed** | +2 |
| Dashboard UI (CDP) | 32/32 (7.1, after fixes) | **32/32, 0 JS exceptions** | 0 |

---

## 8. ABI reconciliation status

**Status: FIXED AND VERIFIED** (full detail in `ABI_ERROR_RECONCILIATION.md`).

- **Counts (corrected):** 101 custom-error declarations repo-wide; **84 across the audit's six-file scope** (paymaster 38, not 36 — the audit missed `ReservationNotConfigured` / `ReservationReadFailed`); **92 distinct names**. The audit's "82" is wrong.
- **Artifacts vs source: PASS.** All source errors present in `out/`; extras are only inherited OpenZeppelin errors and `SponsorshipPolicyLib` errors pulled into the registry artifact.
- **Generated ABIs:** SDK was **STALE — proven and fixed** (regenerated; `abis.generated.ts` had 41 paymaster errors vs the artifact's 43). The audit's §8 "CURRENT (not stale)" claim does not hold against current artifacts. App ABIs were already current; regenerate-and-diff is byte-identical.
- **`SpendSettled` topic0 agrees on all layers:** `0xda666127…` (contract artifact, both generated ABIs, SDK fragment, dashboard fragment). The stale `0x2424b296…` matches nothing. Dashboard decode round-trip verified independently (all 8 fields, 1,000,000 + 50,000 = 250,000 + 800,000).
- **Decoder:** `ERROR_MAP` now **42 entries (40 names → 34 codes)**. `PmPostOpGasTooLow` / `PmVerificationGasTooLow` map to dedicated codes; `InvalidStatusTransition` indices fixed; every other `ERROR_MAP` factory was checked against its contract signature — no other index bug. Dashboard updated to list all 34 codes; the only SDK-mapped names absent from the dashboard map are the `FailedOp` wrappers (correct — they decode to an inner error). **No known typed error can render as generic `UNKNOWN_ERROR` anymore.**
- **Unmapped: 59 declarations by signature, all accounted for** — 41 previously documented + **18 newly documented** (reservation 14 + paymaster reservation 2 + trust 2, previously reconciled nowhere). Also corrected the audit's defender note (its `PolicyNotFound` shares the registry selector and IS decoded) and flagged the `StreamNotFound(bytes32)` vs `StreamNotFound()` name collision (different selectors — any future mapping must be by selector).

---

## 9. postOp accounting verification

**Status: FIXED AND VERIFIED.**

Verified end-to-end by code + tests: `settledCost = actualGasCost + postOpGasReserveCost` (`GasPassPaymaster.sol:1212-1213`); `stream + base == settledCost`; stream debit `min(settled, available)`; base = settled − stream; `settled[userOpHash]` guard makes the EntryPoint `postOpReverted` retry idempotent; registry `recordSpend` monotonic; `reservation.settle` called with the reserve-inclusive cost; dashboard `totalCostWei = actual + reserve`; budget `available = total − spent − reserved` (saturating).

**Regression coverage (14 new tests, `sdk/test/postop-accounting.test.ts`, all pass):** missing log → null; valid log → full settlement incl. reserve; stale-topic and unrelated-topic logs → null (never mis-decoded); wrong-hash → null; tampered reserve → mismatch detectable from the returned settlement; `postOpReverted` mode decodes; failed postOp that never settles → null; repeated lookup idempotent (3 queries, same result); duplicate logs → first only, never summed; stream/base split reconciliation (stream-linked, base-only, zero-reserve edge); plus one real anvil op.

**Real anvil numbers (probe-verified):** actual 569,765,007,007,488 + reserve 593,030,791,000,000 = base 1,162,795,798,007,488 — the reserve is ~51% of the settled cost here, so the old actual-only reporting would have undercounted by about half. `quota.userSpent` equals the base portion (the settled cost), never `actualGasCost` alone. No estimated gas is presented as actual gas anywhere in the accounting path.

**Residual (inherent to ERC-4337, documented in Phase 7):** a `postOp` reverting in *both* modes leaves the charge unrecorded in the quota ledgers — loud (`StreamDebitFailed` + `PostOpReverted`), not silent; monitoring must reconcile deposit vs `SpendSettled` + `PostOpReverted`.

---

## 10. Three-feature regression results

### 10.1 Smart Sponsorship Policy Optimizer

| Check | Result | Status |
|---|---|---|
| Recommendations based on actual available data | Yes — engine consumes measured usage + configured limits only | VERIFIED |
| Unknown/missing data never produces false confidence | Null series withholds all run-rate output with an explicit reason; **fixed:** <7-day series now raises info risk "Short utilization history" | FIXED AND VERIFIED |
| Current vs recommended policies compared correctly | Yes; comparison table exact on the demo fixture (145.2 PHRS / 607 tx / runway 69 d) | VERIFIED |
| Spending projections use correct accounting | Yes — projections use the reserve-inclusive settled cost | VERIFIED |
| Recommendations never automatically modify on-chain policy | Yes — no write path anywhere; "Apply" saves a localStorage draft only | VERIFIED |
| No unauthorized write path exists | Yes — no wallet, no contract call from the optimizer | VERIFIED |
| Recommendations explain their assumptions | Yes — every recommendation cites its basis in `why` | VERIFIED |
| Recommendations only tighten | Fuzz-pinned, 1000 cases | VERIFIED |
| Budget rec never below spent + reserved | Pinned | VERIFIED |
| **S1 — recommendations could exceed the sponsor budget** | Was: per-user cap 160 PHRS / daily limit 112.5 PHRS vs 100 PHRS budget (proven by probe). **Fixed:** `capAtBudget()` clamps all spend caps to a finite budget and states the cap in the `why`; probe re-run: per-user cap 100 PHRS | **FIXED AND VERIFIED** |
| `maxGasPerTx` never changed by recommendations | Yes | VERIFIED |
| Optimizer staleness signal | **OPEN** — `OptimizerInput` carries no `asOf`/timestamp; safe today only because no caching exists anywhere (re-confirmed by inspection of `useLoad`) | OPEN |
| `ASSUMED_GAS_PRICE_WEI` exported but unused | Dead code, left untouched (cosmetic) | OPEN (cosmetic) |

### 10.2 Atomic Sponsorship Reservation

| Check | Result | Status |
|---|---|---|
| Reservation before authorized execution where the architecture permits it | Yes — off-chain pre-reservation via `reserve()`; validation deducts committed reservations | VERIFIED |
| Settlement accounts for actual execution and postOp costs | Yes — `settled + released == reserved` / `reserved + shortfall == settled` (fuzz-pinned) | VERIFIED |
| Unused reservation released correctly | Yes — `release` / `releaseExpired` / `markFailed` free the aggregate | VERIFIED |
| Failed execution does not create inconsistent accounting | Yes — `postOp` retry idempotent (`settled[]`); failed postOp leaves no partial settlement | VERIFIED |
| Concurrent requests cannot overspend the same budget | **Was: both validated (bug). Fixed:** `_checkSpending` Check 9 deducts committed reservations from remaining budget; 2nd op reverts `InsufficientBudget(0.00102, 0.00048)`; settled total ≤ budget | **FIXED AND VERIFIED** |
| Duplicate requests / replay cannot double-reserve or double-settle | Yes — duplicate hash reverts forever incl. terminal states; postOp retry is a no-op | VERIFIED |
| Stream cancellation cannot silently fall back to base sponsorship | Yes — R-1: `_debitStream` reverts, settle defence-in-depth reverts | VERIFIED |
| Validation-to-inclusion races handled per the actual ERC-4337 lifecycle | Yes — no atomicity claimed anywhere (contract header, ARCHITECTURE §2.6, dashboard screen all state validation is `view`-only and "validation + inclusion" can never be atomic); residual race bounded by one `maxSpendPerTx` | VERIFIED |
| `reserve()` enforces quota + `maxSpendPerTx` only (daily/budget check at reserve-time: none) | **Documented, deliberate** — a reservation above the daily limit or budget *succeeds* and validation then fails (`InsufficientDailySpend`); a reserve-time daily/budget check would be wrong (daily buckets roll over within the 1 h TTL; budgets can be raised after reserving). The lock is bounded (own quota only, ≤ `maxSpendPerTx`, ≤ 1 h TTL, freed by `markFailed`). Pinned by test S3 | VERIFIED (by design) |
| No `willPay` call exists anywhere | Confirmed — only doc/adapter naming, per `docs/PHAROS_COMPATIBILITY.md` | VERIFIED |
| `catch { cancelled = false; }` on stream-controller reads (`settle()`, `_debitStream`, `_boundStreamId`) | **OPEN (LOW)** — unreachable with the deployed `GasStreamController` (it implements the read) and the paymaster check is authoritative, but a foreign/failing controller would fail open in these defence-in-depth paths. Documented trade-off, out of minimal scope | OPEN |
| SDK exposes no reservation API | **OPEN (MEDIUM)** — `sdk/src/` contains zero `reserve`/`Reservation` code; the design's off-chain trigger ("the user's SDK calls `reserve()` before the bundler simulates the op") has no implementation in the project's own SDK, so the race-closing benefit is unreachable through the SDK today. Recommend a follow-up task (SDK `reserve()`/`markValidated`/`markFailed` client). Not built in 7.2 (no new features) | OPEN |

### 10.3 Sponsorship Trust & Reputation Engine

| Check | Result | Status |
|---|---|---|
| Trust decisions use explicit, verifiable signals | Yes — named threshold rules with `explainTrust` citing lists, fired triggers, counters, evidence status | VERIFIED |
| No arbitrary or manipulable reputation score | Yes — no numeric score anywhere (only comments stating its absence) | VERIFIED |
| Allowlist / denylist enforced consistently | Yes — denylist always wins (incl. over allowlist + clean history, fuzz-pinned) | VERIFIED |
| Unauthorized users cannot modify trust configuration | Yes — config is admin-only (`DEFAULT_ADMIN_ROLE`); recording is recorder-or-admin only (`TRUST_RECORDER_ROLE`, revocable) | VERIFIED |
| Policy violations explainable and traceable | Yes — `explainTrust` cites rules, counters, evidence | VERIFIED |
| Missing evidence → UNKNOWN, not TRUSTED | Yes — missing evidence yields `Unverified`, never `Trusted` | VERIFIED |
| Trust checks cannot bypass core sponsorship security controls | Yes — trust is advisory-only; paymaster does not consult it | VERIFIED |
| Unknown target fails closed unless explicitly allowed | Yes — unless `allowUnknownTargets` is explicitly set | VERIFIED |
| Velocity counts the candidate op's own worst-case cost | Yes | VERIFIED |
| Failed outcomes count toward spend velocity | Yes | VERIFIED |
| **Paymaster never consults `TrustRegistry` (design limit)** | **OPEN (by design, ARCHITECTURE.md §9.5)** — a `Denied` target still validates and settles on-chain; a trust change mid-flight cannot stop an in-flight op. Wiring `evaluateTrust` into validation is a separate, explicitly-approved step. The dashboard never claims otherwise | OPEN (by design) |
| SDK exposes no trust API | **OPEN (MEDIUM)** — same gap as §10.2 (no `evaluateTrust` read in the SDK). Recommend the same follow-up task | OPEN |

### 10.4 Cross-feature scenarios (Phase 5) — all 12 run

New suite `tests/integration/CrossFeature.t.sol`: **8/8 pass** (`forge test --match-contract CrossFeatureTest`, exit 0). Scenarios already pinned elsewhere were cited, not duplicated.

| # | Scenario | Expected | Actual | Enforcement |
|---|---|---|---|---|
| 1 | Optimizer recommends quota exceeding sponsor budget | No recommendation above finite budget | Was 160 / 112.5 PHRS vs 100 budget; now clamped to 100, reason stated | Engine (fixed) + new tests; on-chain budget still authoritative |
| 2 | Trust allows app whose quota is exhausted | Trust Trusted, paymaster still blocks | Trust stays Trusted (quota-blind); 2nd validation reverts `InsufficientQuota(WORST, 0.0002)`; reverse: Denied target still settles on-chain (trust unwired) | **On-chain** (paymaster); trust advisory-only |
| 3 | Reservation exceeds daily spending limits | Reserve is quota-only; validation enforces daily | `reserve(0.001)` succeeds vs 0.0005 daily limit; validation reverts `InsufficientDailySpend`; `markFailed` frees aggregate | **On-chain at validation**; reserve-time check none (documented) |
| 4 | Stream cancellation after reservation | No silent base fallback; fail-closed | Cancel *between* reserve and settle: `postOp` reverts `StreamDebitFailed`, nothing moves (pre-existing test). **New S4b** cancel *before* validation: op validates/settles base-only, reservation settle reverts, reservation stays Reserved and keeps counting until expiry sweep (availability understated — fail-closed) | **On-chain** (paymaster + ledger) |
| 5 | Two concurrent requests compete for final budget | 2nd validation fails on budget | **Was: both validated (bug). Now: 2nd reverts `InsufficientBudget(0.00102, 0.00048)`; settled total ≤ budget** | **On-chain at validation** (fixed) |
| 6 | Tx executes but settlement lookup fails | Spend never lost silently | On-chain: `postOp` with reverting registry emits `SpendRecordFailed`, never reverts (pre-existing test); reservation-settle failure emits `ReservationSettleFailed`, spend stays recorded (pre-existing test). Lookup leg: SDK fragment fixed, now 83/83 with regression tests | On-chain best-effort by design + SDK (fixed) |
| 7 | postOp gas exceeds reserved estimate | Full cost settles; shortfall recorded | Reserved 0.0005, settled 0.00082 → spend recorded in full, `shortfall 0.00032`, `released 0`, aggregate freed | **On-chain** (paymaster + ledger) |
| 8 | Duplicate UserOp reuses reservation | Reverts; no double-settle | `ReservationAlreadyExists` on 2nd reserve incl. after settle; postOp retry is a no-op (pre-existing tests) | **On-chain** |
| 9 | Entitlement expires between authorization and execution | Cannot execute after expiry | `validUntil` clamped to auth expiry (+50 s); validation after expiry reverts `UserNotAuthorized`; enforcement point is validation (EntryPoint re-validates in-bundle) | **On-chain at validation** |
| 10 | RPC disconnects during reservation lifecycle | No invented state; on-chain state persists | No on-chain manifestation (nothing to test in Foundry). Dashboard: live adapter throws `AdapterError RPC_UNREACHABLE`, Reservations renders ErrorCard; reservation persists, expiry sweep still applies (pre-existing test) | UI/SDK only; on-chain N/A |
| 11 | Trust config changes while tx pending | Decision flips at once; in-flight op unaffected | `evaluateTrust` flips Trusted→Denied immediately (no caching); validated op still settles | Trust module immediate; **no on-chain effect** (unwired, §9.5) |
| 12 | Optimizer uses stale/incomplete data | No false confidence | Null series → all run-rate output withheld. **Fixed:** <7-day series now raises info risk "Short utilization history". **Open:** no staleness/`asOf` signal in the engine (safe today only because no caching exists) | Engine (fixed) + open limitation |

---

## 11. Remaining known limitations

- **Controller-repoint edge** (from R-1, documented, unchanged): stream ids are `keccak256(policyId, user, streamCounter)` per controller instance, so a different controller could mint the same id; an owner-only `setStreamController` re-point mid-flight could make `postOp` debit a same-user/same-policy stream on the new controller. Needs three contrived preconditions (trusted-owner action in the validation→inclusion window + colliding stream id + new controller authorizing the paymaster); no user-side attacker path. Binding the controller address into the pinned context would close it — noted as follow-up hardening. **OPEN**
- **Optimizer staleness signal** — no `asOf` on inputs; safe today (no caching), fragile if an adapter ever caches. **OPEN**
- **`catch { cancelled = false; }` on stream-controller reads** — fail-open only for foreign/failing controllers; deployed controller implements the read. **OPEN (LOW)**
- **Trust unwired into paymaster** (by design, §9.5) — a `Denied` target still settles on-chain. Wiring needs explicit approval + validation-vs-inclusion semantics specified first. **OPEN (by design)**
- **SDK reservation/trust client missing** (MEDIUM) — the pre-reservation flow has no SDK trigger; the race-closing benefit is unreachable through the SDK today. Recommend a follow-up task (SDK `reserve()`/`markValidated`/`markFailed` client + `evaluateTrust` read). **OPEN**
- **PostOp floor headroom 17%** on the worst path (427,431 vs 500,000) — if a future change makes `postOp` more expensive, the gas-profile tests fail loudly, but the floor and reserve must then be re-measured and raised together. **OPEN (monitored)**
- **Reserve is a deliberate over-record** (~39–51% higher budget consumption per op than the pre-fix under-recorded numbers at 1 gwei) — that is the corrected figure, not new spend. **VERIFIED (by design)**
- **Production bundle ~776 kB JS** (viem; was 716.82 kB in 7.1; growth is the three new screens) — code-splitting is a possible follow-up. **OPEN (cosmetic)**
- **`ASSUMED_GAS_PRICE_WEI` dead export** in the optimizer engine — cosmetic. **OPEN (cosmetic)**
- **Live dashboard mode untested against a real deployment** (by design: UNCONFIGURED until the four `VITE_*_ADDRESS` values are set after a verified deployment); live `getTransactionByHash` scans from genesis and may be slow/rate-limited on the public RPC; live history needs an indexer that does not exist yet. **NOT TESTED**
- **Validation-failure floods invisible on-chain** (defender `recordAttempt`/`recordFailure` run only in `postOp`; failed validations roll back) — a monitoring gap, by design. **OPEN (by design)**
- **Validation-vs-inclusion race accepted and bounded** (up to one `maxSpendPerTx` overshoot per quota/budget for concurrent drain; cancellation overshoot is zero after R-1). **VERIFIED (accepted, bounded)**

---

## 12. Deployment blockers

All unchanged by this phase. **Do not proceed to deployment or claim production readiness merely because local tests pass.**

| # | Blocker | Status |
|---|---|---|
| 1 | Official competition link/source — no official "Gasless Sponsorship competition" was verified (Agent Arena is closed, no gas task); Account A/B roles, `SUBMISSION_PROOF.md`, and quota-proof requirements are brief-supplied, not verified | **BLOCKED** — needs the user to supply the official link/source, or confirm a standalone build |
| 2 | Testnet-only deployer wallet (private key via a secure channel, never in chat) | **BLOCKED** — not provided |
| 3 | Testnet PHRS funding for deployment + paymaster | **BLOCKED** — not provided |
| 4 | Bundler — no public ERC-4337 bundler for Pharos Atlantic exists; must self-host (Alchemy Rundler v0.10.1 via Docker, or Pimlico Alto) | **BLOCKED** — needs the bundler + Debug-API endpoint decision |
| 5 | Public Pharos RPC does not expose `debug_traceCall` (error -32012), which every bundler needs for ERC-7562 simulation — bundler must point at a Debug-API endpoint or a self-hosted node | **BLOCKED** |
| 6 | PUSH0 on Atlantic unverified — Cancun-targeted bytecode contains PUSH0; must verify it executes on Atlantic before any deployment | **BLOCKED** |
| 7 | ERC-1155 unproven live on Atlantic (compiles locally only; explorer token-list reads 403'd) | **BLOCKED** |
| 8 | No live EntryPoint round-trip yet — end-to-end UserOp inclusion, bundler round-trip, and `handleOps` gas are live-test items | **BLOCKED** |
| 9 | ERC-7562 simulation vs registry reads unproven — `validatePaymasterUserOp` reads the registry during validation; whether a self-hosted bundler's simulation accepts this needs the live bundler test | **BLOCKED** |
| 10 | Trust wiring into the paymaster (if wanted) — needs explicit approval + validation-vs-inclusion semantics specified first | **OPEN** (by design; not a deployment gate unless the user wants trust enforced on-chain) |
| 11 | SDK reservation/trust client (if the race-closing benefit is wanted through the SDK) | **OPEN** (follow-up task; not a deployment gate for direct contract use) |

---

## Appendix — evidence separation

- **Local contract tests:** `forge test` 397/397, `forge test --fuzz-runs 1000` 397/397, invariants 9/9, Attack Arena 10/10, adversarial 17/17 — all local Foundry EVM, no live chain.
- **SDK tests:** `vitest run` 83/83 (7 files), `tsc --noEmit` exit 0 — local, incl. one real anvil op for the settlement path.
- **Dashboard tests:** `npm run build` exit 0, `npm run typecheck` exit 0, optimizer engine tests 19/19, CDP headless-Chromium UI checks 32/32 with 0 JS exceptions — local production build only.
- **Mock/demo behavior:** all dashboard data shown is DEMO DATA (labelled on every screen) unless live mode is configured; the Attack Replay Center scenarios are simulations, labelled as such; the Reservations screen's sample rows are invented demo rows, labelled as such.
- **Actual Pharos testnet evidence:** none. No deployment, no bundler, no indexer, no live EntryPoint round-trip, no PUSH0/ERC-1155 live proof. Nothing in this report claims otherwise.
