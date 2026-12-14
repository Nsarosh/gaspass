# Phase 8.5.6 — B-CONFIGURE Rebuild: Configuration Schema Derived from Shipped Solidity

**Phase:** 8.5.6 Sergeant 3 (B-CONFIGURE rebuild).
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `7275456` (Phase 8.5.5, DESIGN FAIL).
`contracts/` byte-identical to `e6c549d` / `425d262` (8.5.5 FINAL_REPORT: "byte-identical").
**Mode:** DESIGN ONLY. No contract, SDK, script, test, or deployment file in the repo was modified.
No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**Closes (in part):** re-audit closer 7 (B-CONFIGURE rewrite) and closer 6 (S3-N6 / S2-N17);
8.5.5 ledger item N-CFG-1 (rewrite specified → **delivered as a verified specification**).
Closer 7 is NOT fully closed: the per-policy deployment procedure is specified in
`PHASE_8_5_6_ARCHITECTURE.md` §5 (design only, not deployment-tested), and the O-F2
ledger-shape decision is an owner decision (`PHASE_8_5_6_ARCHITECTURE.md` §10).
**Rule applied throughout:** NEVER infer a field from documentation or an older design report.
Every row below is derived from shipped source, and every row names the test that checks it.

## 0. Verdict

# B-CONFIGURE v2: FAIL (unchanged) — the 8.5.4 schema is replaced, not repaired

The 8.5.4 §2.1 "exact field-level schema" (`PHASE_8_5_4_ACCOUNTING_MODEL.md` §2.1) is false
in five of its ten rows against shipped code (re-audit S2-N5/S2-N6; 8.5.5 did not touch
closer 7, so the FAIL stands unamended). This document discards that schema and rebuilds it
from the shipped implementation. What survives from 8.5.4: the two-phase structure
(creation-time `validate()` + update-time `isLoosening()`), which is enforced by shipped
code — and `isLoosening()` itself, which is the correct direction oracle the 8.5.4 §5
table should have been derived from.

**What changed vs 8.5.4 (one paragraph):** `maxUsers`/`U_p` is deleted (no such field;
`H_p` must be re-anchored — §7); `maxSpendPerTx == 0` means UNLIMITED (check 8 is skipped,
`WORST_p` is then unbounded); `feeCeiling` is deleted as a per-policy field (no storage;
§8 resolves it as a deployment-wide constant, not a policy field); `window` is
`windowSeconds` with 0 = none and no 600/86400 bounds; cap/threshold/window are GLOBAL
defender parameters on a SINGLE deployed defender instance (no per-policy storage home —
§9); the §5 `updatePolicy` table is completed from `isLoosening()` itself (§6); the
`maxSpendPerTx → 0` direction is corrected (lowering to 0 is loosening — §6.1); the
funding gate is specified as new code with exact checks (§10), because no funding-time
configuration enforcement exists in shipped code at all (§5).

## 1. Method and sources

- Shipped source read in full for this rebuild: `contracts/SponsorshipPolicy.sol` (244 lines),
  `contracts/GasPassRegistry.sol` (889), `contracts/GasPassPaymaster.sol` (2,514),
  `contracts/SelfDefendingController.sol` (729), `contracts/GasStreamController.sol` (532),
  `contracts/GasPassNFT.sol` (283), `contracts/SponsorshipReservation.sol` (935),
  `contracts/TrustRegistry.sol` (462), `scripts/DeployGasPass.s.sol`.
- Canonical EntryPoint v0.7.0: `sdk/node_modules/@account-abstraction/contracts/core/StakeManager.sol`
  (`depositTo` :63, `receive()` :42–44, `addStake` :73–95, `withdrawStake` :112–127).
- Prior findings adopted (not re-derived): re-audit S2-N5/N6/N7/N17, S3-N6, S2-N9, S2-N14;
  8.5.5 U-7 §7–§8 (two-sided check, ledger `min` gate, B-1:1 / B-PM), N1–N15, B-2″, R-01–R-40.
- Every claim below carries: finding ID, root cause, evidence (source lines + test output),
  proof or explicit proof limitation, residual risk.
- Status vocabulary: PROVEN / CONDITIONAL PASS / NOT PROVEN / REFUTED / SPECIFIED
  (same as 8.5.4/8.5.5). A design proposal is NOT proof. A test specification is NOT a test result.

## 2. The discarded schema — what was false, row by row

Quoted from `PHASE_8_5_4_ACCOUNTING_MODEL.md` §2.1; each row refuted against shipped code.

| 8.5.4 row | Claim | Shipped reality | Finding |
|---|---|---|---|
| `policy.maxSpendPerTx` (`WORST_p`) | "> 0 (funding requires it)" | 0 = UNLIMITED. Struct header (`SponsorshipPolicy.sol:66-68`): "for SPENDING and COUNT caps, 0 = UNLIMITED." `validate()` (`:130-146`) rejects only `maxGasPerTx == 0`. Check 8 (`GasPassPaymaster.sol:1618-1619`): `if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) revert` — skipped at 0. | S856-CFG-01 (S2-N5). C-1 REFUTED as stated; qualified claim PROVEN (§3.1). |
| `policy.feeCeiling` | "> 0, default 1 gwei" | No field exists (grep `feeCeiling` in `contracts/` + `scripts/`: zero hits). The 8.5.4 row itself admits "storage location NOT PROVEN" — yet `W′_p`/`H_p`/`C_p`/`T_p` all depend on it. | S856-CFG-02 (S2-N5). C-3/C-6 NOT PROVEN (unsatisfiable as specified). |
| `policy.maxUsers` (`U_p`) | "≥ 1, Policy struct" | No such field exists (grep `maxUsers`: zero hits). No user-count field in the struct. `authorizeUser` (`GasPassRegistry.sol:453`) has no count check. Every formula using `U_p` (`H_p = (10U_p+1)·W′_p`, `δ_race`, count-cap gate) is anchored to a nonexistent parameter. | S856-CFG-03 (S2-N5). D-6/D-8 CONDITIONAL on new code (D-6: code does not exist). |
| `policy.window` (`W_p`) | "600 ≤ W ≤ 86400, W % 60 == 0, Y-10 setter bounds" | The field is **`windowSeconds`** (`SponsorshipPolicy.sol:74`); 0 = none is permitted (`validate()` only requires `windowSeconds > 0` if `maxTxPerWindow > 0`, `:141`). No 600/86400 bounds, no % 60 rule exist anywhere in shipped code. The design conflates policy `windowSeconds` with defender `spendRateWindow` — separate fields, separate setters; `T_p = ⌊4C_p/(5W_p)⌋` never says which `W_p` is. | S856-CFG-04 (S2-N5). C-11 CONDITIONAL (bounds are new-code conditions, not shipped). |
| `policy.cap` (`C_p`) / `policy.threshold` (`T_p`) | "`C_p = D0_p − H_p`, `T_p = ⌊4C_p/(5W_p)⌋`" | Shipped defender params are GLOBAL, not per-policy: `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` (`SelfDefendingController.sol:646-677`) set system-wide values; the defender stores no `policyId` (grep: zero hits) and no per-policy cap. Deploy script deploys a SINGLE defender (`scripts/DeployGasPass.s.sol:273`). Per-policy `C_p`/`T_p` need one defender per policy plus a policy key the defender lacks — a deployment-topology change, not a setter change. | S856-CFG-05 (S2-N6). |
| Cap/threshold/window setters | "plus shape checks: non-zero" | Shipped setters accept 0 with disabling semantics: `setGlobalSpendCap(0)` = unlimited (`:646-652`; `checkGlobalCaps` `:470-474` returns `true` when `globalSpendCap == 0`); `setSpendRateThreshold(0)` = off (`:654-660`; `evaluateAndTrip` `:565-567` no-ops when threshold or window is 0); `setMaxAttemptsPerWindow(0)` = disabled (`:671-677`). The "shape checks" are new-code conditions; N-SET-1–5's "setter reverts" expectation contradicts shipped disabling semantics, unacknowledged as a semantic change. | S856-CFG-06 (S2-N6). |
| `policy.allowedPolicies` | "mapping, Default DENY" | Exists as the paymaster's `allowedPolicies` mapping (`GasPassPaymaster.sol`, public getter in ABI) — this row is CORRECT, but it is a paymaster field, not a policy-struct field; the table misattributes it. | No finding (correct, misattributed). |

## 3. The rebuilt schema — every field from shipped source

### 3.1 Policy struct: `SponsorshipPolicy` (`contracts/SponsorshipPolicy.sol:57-93`)

Zero semantics (struct header `:19-27`, authoritative): for SPENDING and COUNT caps, 0 = UNLIMITED;
for `expiry`, 0 = NO EXPIRY; for per-component gas caps, 0 = use `maxGasPerTx`;
`maxGasPerTx` itself must be > 0. All amounts wei (PHRS, 18 decimals); all gas in gas units;
all time bounds `block.timestamp` seconds (`:28-30`).

| # | Field | Type / unit | Zero semantics | Creation validation (`validate()`, `:130-146`) | Security impact | Test |
|---|---|---|---|---|---|---|
| P-01 | `policyId` | bytes32 | input must be 0 | assigned by registry (`GasPassRegistry.sol:353`); `createPolicy` reverts `PolicyIdMustBeZero` otherwise (`:344`) | Identity; `updatePolicy` rejects mismatched ids (`:425-427`) | harness (existing) |
| P-02 | `sponsor` | address | — | must be ≠ 0 (`ZeroSponsor`) | Funding admin; change is admin-only (`GasPassRegistry.sol:429-431`) + loosening | S856: `test_validate_*` (via `_base`) |
| P-03 | `paymaster` | address | — | must be ≠ 0 (`ZeroPaymaster`) | The ONE paymaster bound to this policy (struct comment); binding enforced only at allowlist time (`GasPassPaymaster.sol:873-891`) | S856: `test_setPolicyAllowed_trueForForeignBoundPolicyReverts` |
| P-04 | `entitlementTokenId` | uint256 | 0 = none | none | Entitlement gate; change is loosening | S856 (via `isLoosening`) |
| P-05 | `maxGasPerTx` | uint256, gas | MUST be > 0 (only hard zero-rejection in `validate()`) | `== 0` reverts `ZeroMaxGasPerTx` | The single hard gas bound: `callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx` (`GasPassPaymaster.sol:1555-1558`); a policy with no gas bound is unbounded sponsor exposure on Pharos (charge by gas_limit) | S856: `test_validate_rejectsZeroMaxGasPerTx`, `test_registry_createPolicyRejectsZeroMaxGasPerTx`, fuzz F2 (1,000 runs) |
| P-06 | `maxCallGasLimit` | uint256, gas | 0 = use `maxGasPerTx` | must be ≤ `maxGasPerTx` (`ComponentCapExceedsMaxGas`) | Per-component bound; 0 does NOT mean unlimited | S856: `test_validate_acceptsComponentCapZeroMeansUseMaxGas`, `test_validate_rejectsComponentCapAboveMaxGas` |
| P-07 | `maxVerificationGasLimit` | uint256, gas | 0 = use `maxGasPerTx` | must be ≤ `maxGasPerTx` | As P-06 | S856 (same tests) |
| P-08 | `maxPreVerificationGas` | uint256, gas | 0 = use `maxGasPerTx` | must be ≤ `maxGasPerTx` | As P-06 | S856 (same tests) |
| P-09 | `maxSpendPerTx` | uint256, wei | **0 = UNLIMITED** | NO check (`validate()` never rejects 0) | **Load-bearing hole (S856-CFG-01):** check 8 (`GasPassPaymaster.sol:1618-1619`) is `!= 0`-gated, so a zero cap removes the per-op bound entirely. `WORST_p` is then unbounded, not `maxSpendPerTx`. Funding-time `> 0` (C-2) has NO enforcement anywhere. Every sizing formula that reads `maxSpendPerTx` as a bound is void for zero-cap policies. | S856: `test_validate_acceptsZeroMaxSpendPerTx`, `test_check8_zeroCapSkipsBound_hugeMaxCostValidates` (100-ether op validates), `test_check8_nonzeroCapRevertsAboveCap` (control), `test_s3n6_loweringMaxSpendPerTxToZeroWhileFunded` |
| P-10 | `perUserCap` | uint256, wei | 0 = UNLIMITED | NO check | Quota: `getRemainingQuota` returns `type(uint256).max` when 0 (`GasPassRegistry.sol`, verified); `checkQuota` returns `true` when base is max (`SelfDefendingController.sol:396-397`) | S856: `test_validate_acceptsAllZeroSpendingAndCountCaps`, fuzz F1 (1,000 runs) |
| P-11 | `sponsorBudget` | uint256, wei | 0 = UNLIMITED | NO check | Global budget: `getRemainingBudget` returns `type(uint256).max` when 0 (verified); a funding-time unlimited budget is never gated | S856: `test_registry_createPolicyAcceptsZeroBudgetAndZeroExpiry`, fuzz F1 |
| P-12 | `txCountCap` | uint256, count | 0 = UNLIMITED | NO check | Lifetime per-user tx cap (`_checkRateLimit`, `SelfDefendingController.sol:274-276`) | S856: fuzz F1 |
| P-13 | `dailyTxLimit` | uint256, count | 0 = UNLIMITED | NO check | Daily per-user tx cap (`:277-280`) | S856: fuzz F1 |
| P-14 | `dailySpendLimit` | uint256, wei | 0 = UNLIMITED | NO check | Daily per-user spend cap; `getRemainingDailySpend` returns `type(uint256).max` when 0 (verified) | S856: fuzz F1 |
| P-15 | `windowSeconds` | uint256, seconds | **0 = none** (no window) | required `> 0` ONLY if `maxTxPerWindow > 0` (`WindowWithoutLimit`, `:141`) | Window for the per-window tx cap; when 0, attempt buckets fall back to 1-day (`_storedWindowIndex`, `SelfDefendingController.sol:304-311`); `rolloverWindow` no-ops for windowless policies (`GasPassRegistry.sol:556-560`). NO 600/86400 bounds, NO % 60 rule in shipped code. | S856: `test_validate_acceptsWindowSecondsZeroWithNoWindowCap`, `test_validate_rejectsWindowCapWithoutWindow`, `test_registry_createPolicyRejectsWindowCapWithoutWindow`, fuzz F10 (windowSeconds unbounded, 1,000 runs) |
| P-16 | `maxTxPerWindow` | uint256, count | 0 = UNLIMITED | NO check (except via P-15) | Per-window per-user tx cap (`_checkRateLimit` `:282-285`) | S856: fuzz F1/F5 |
| P-17 | `allowedTargets` | address[] | empty = NOTHING allowed (deny-by-default, struct header `:31-35`) | none | Spendable set; additions are loosening, removals tightening | S856: `test_isLoosening_targetAdditionIsLooseningRemovalIsNot` |
| P-18 | `allowedSelectors` | bytes4[] | empty = NOTHING allowed | none | As P-17 (target AND selector must both allow) | S856 (same test) |
| P-19 | `expiry` | uint256, `block.timestamp` seconds | **0 = NO EXPIRY** | `!= 0` and `<= timestamp` reverts `ExpiryInPast` (`:145`) | Lifetime bound; extending/removing expiry while funded extends the policy's life over live funds (omitted from 8.5.4 §5 — S2-N7) | S856: `test_validate_acceptsExpiryZero`, `test_validate_rejectsPastExpiry`, `test_isLoosening_expiryExtensionAndRemovalAreLoosening` |
| P-20 | `status` | enum DRAFT/ACTIVE/PAUSED/REVOKED | — | — (set by lifecycle fns, never by `updatePolicy`: `GasPassRegistry.sol:439`) | REVOKED terminal; EXPIRED derived, never stored | harness (existing) |
| P-21 | `requiresReservation` | bool | default false | none | true→false is loosening (re-opens the validation-vs-inclusion race); false→true tightening (immediate) | S856: `test_isLoosening_requiresReservationOffIsLoosening` |
| P-22 | `sponsor` change / `paymaster` change / `entitlementTokenId` change | — | — | none in `validate()` | Always loosening (`isLoosening` `:196-202`); sponsor change admin-only | S856 (via `isLoosening`) |

**Fields that do not exist (do not use in any formula, test, or funding check):**
`maxUsers` / `U_p` (zero hits in `contracts/` + `scripts/`); `feeCeiling` / `feeCeiling_p`
(zero hits); per-policy `cap` / `threshold` (defender params are global — §3.2);
`setRequiresReservation` setter (zero hits; the flag lives in the struct via `updatePolicy`).

**Derived quantity — `worstCaseCost` (the actual per-op bound, shipped):**
`worstCaseCost = max(maxCost, (totalGasLimit + pmVerificationGasLimit + pmPostOpGasLimit) × maxFeePerGas)`
(`GasPassPaymaster.sol:1589-1594`, `_checkGasBoundAndCost`; checked math, overflow reverts fail-closed).
Check 8 compares `worstCaseCost` against `maxSpendPerTx` **only when `maxSpendPerTx != 0`**.
Consequence: `WORST_p` is well-defined ONLY for `maxSpendPerTx ≠ 0`; for zero-cap policies
there is no `WORST_p`, and every downstream quantity (`W′_p`, `H_p`, `C_p`, `T_p`) is undefined
for that policy. A funding gate MUST reject zero-cap policies (C-2, new code — §10) before
any of those quantities is computed.

### 3.2 Defender globals: `SelfDefendingController` (`:193-198`, `:646-677`)

The defender stores NO `policyId` (grep: zero hits) and NO per-policy cap. All four
parameters are system-wide, default 0 = DISABLED / UNLIMITED (contract header `:140-145`:
"They cannot be set from first principles — ARCHITECTURE.md §7 Q5 says they need Phase 2
load-test data. An admin must set them deliberately; until then the hard defences are the
registry's per-user quota, the per-policy sponsor budget, and manual pause/trip").

| # | Field | Type / unit | Zero semantics (shipped) | Setter | Enforcement read | Security impact | Test |
|---|---|---|---|---|---|---|---|
| D-01 | `globalSpendCap` | uint256, wei | 0 = unlimited (disabled until set) | `setGlobalSpendCap` (`:646-652`), `DEFAULT_ADMIN_ROLE`, accepts 0 | `checkGlobalCaps` (`:470-474`): returns `true` when 0; else `registry.getTotalSpent() + worstCaseCost <= globalSpendCap` | The ONLY system-wide spend cap, and it defaults OFF. Reads the registry's SHARED `_totalSpent` (`GasPassRegistry.sol:761`) — the CH-1 coupling. Under B-1:1 each defender instance has its own cap, so the read must be re-pointed at per-policy totals (M-A rewire) or the cap stays global (see §9). | S856: `test_defender_setGlobalSpendCapZeroAcceptedAndDisablesCap` (cap 0 admits `type(uint256).max`), `test_defender_capEnforcedWhenNonzero`, fuzz F6/F7 (1,000 runs each) |
| D-02 | `spendRateThreshold` | uint256, wei/second | 0 = off | `setSpendRateThreshold` (`:654-660`), admin, accepts 0 | `evaluateAndTrip` (`:565-567`): no-ops when threshold OR window is 0 | Auto-trip is OFF until an admin sets both threshold and window deliberately. No trip has ever fired by default. | S856: `test_defender_thresholdAndWindowZeroDisableAutoTrip`, fuzz F7 |
| D-03 | `spendRateWindow` | uint256, seconds | 0 = off (with threshold) | `setSpendRateWindow` (`:662-668`), admin, accepts 0 | `getSpendRate(spendRateWindow)` (`:591-605`); window must be > 0 and ≤ 1 day (`MAX_RATE_WINDOW`), else reverts `ZeroWindow` / `WindowTooLong` | Distinct from policy `windowSeconds` (P-15). The 8.5.4 `T_p` formula never says which window it uses — resolved in §7: `T_p` is defined over the DEFENDER window, and the policy window plays no role in the trip math. | S856: `test_defender_getSpendRateBounds`, fuzz F8 |
| D-04 | `maxAttemptsPerWindow` | uint256, count | 0 = disabled (attempts still counted, never capped) | `setMaxAttemptsPerWindow` (`:671-677`), admin, accepts 0 | `_checkRateLimit` (`:293-297`): skipped when 0 | Validation-attempt cap; bucket index is the STORED epoch (`_storedWindowIndex`), never wall-clock | S856: `test_defender_maxAttemptsZeroDisablesCap` |

**Rate computation (shipped):** `getSpendRate(windowSeconds)` sums 1-minute buckets
(`RATE_BUCKET = 60`) over `windowSeconds / 60 + 1` buckets, returns `total / windowSeconds`
— FLOOR division, so the rate is never overstated for tripping purposes (trips marginally
late, never early; contract comment `:578-589`). Buckets before genesis do not exist; the
loop stops at bucket 0 instead of underflowing. `MAX_RATE_WINDOW = 1 days` bounds the loop.

### 3.3 Paymaster pointers and money buckets (`GasPassPaymaster.sol`)

| # | Field / function | Shipped semantics | Zero semantics | Security impact |
|---|---|---|---|---|
| M-01 | `registry` | `setRegistry` (`:818`), `onlyOwner`, reverts on 0 | 0 rejected | Validation truth; re-pointing while funded is the N7/N8 channel (freeze required) |
| M-02 | `defender` | `setDefender` (`:826`), `onlyOwner` | **0 intentionally allowed** ("no defender configured", `:826-829`); validation skips defender checks when 0 (`:1283`, `:1668`) | Making defender-zero revert (as U-6's F-2 expects) is a COMPATIBILITY BREAK the design never flags (S2-N9). The funding gate must decide: defender-less units are either forbidden at funding or explicitly permitted with no caps. This schema forbids them at funding (§10, rule FG-9). |
| M-03 | `streamController` | `setStreamController` (`:835`), `onlyOwner` | 0 allowed ("no streams configured") | Stream wiring is fail-closed at validation (`_requireStreamWiring`) |
| M-04 | `reservation` | `setReservation` (`:847-856`), `onlyOwner` | **0 allowed** ("reservation layer disabled"; validation behaves pre-layer) | The 8.5.4 freeze's "`reservation == 0` fail-closed" rule would permanently freeze legitimately reservation-less units (S2-N14) — the rule is DELETED in this rebuild (§10, rule FG-10). |
| M-05 | `allowedPolicies` | mapping, default DENY (`:873-891`) | — | `setPolicyAllowed(true)` requires the policy to exist and be bound to THIS paymaster (`WrongPaymasterBound`); `setPolicyAllowed(false)` needs no check — denial is always safe, including for unknown ids (S2-N10; the inventory's P-5 "reverts always for p != POLICY_ID" is false). **Direction split required:** freeze `false → true` while funded; permit `true → false` (emergency cutoff). |
| M-06 | `guardian` | `setGuardian`, `onlyOwner` | 0 disables the guardian | Guardian can `pause()` but NOT `unpause()` (`:947-960`) — asymmetric by design |
| M-07 | `validityWindow` | uint48, seconds; deploy default 900 (`scripts/DeployGasPass.s.sol:201`) | — | Legacy 84-byte anchor (`block.timestamp + validityWindow`); 116-byte path uses caller-supplied `validUntil` clamped to stored expiries |
| M-08 | `B_p` (native balance) | `receive()` (`:815`, empty, forwards nothing) IN; `withdrawNative` (`:1020`, arbitrary `to`, raw `call`) OUT; `depositToEntryPoint` (`:966`) / `addStake` (`:996`) convert `B_p → D_p` / `St_p` | — | Plain transfers to the paymaster land in `B_p`, emit no `Deposited` event, are invisible to `SHORT_obs` and to the B-FUND monitor (S3-N3, CH-12/N13). Architecture doc §7 states the `B_p` rule (transit-only, must be 0 at rest). |
| M-09 | `D_p` (EntryPoint deposit) | `depositToEntryPoint` (owner-only, `:966`) IN, mediated; `entryPoint.depositTo` (permissionless, anyone) IN, unmediated; `withdrawFromEntryPoint(to, amount)` (owner-only, `:974`, arbitrary `to`) OUT; EntryPoint settlement charges OUT | — | The B-FUND primitive (U-7): unmediated inflow is unattributed and spendable (8.5.5 tests 1, 5, 7, 8). No paymaster-side record exists. |
| M-10 | `St_p` (EntryPoint stake) | `addStake` (`:996`, `msg.value ≥ MIN_STAKE_WEI = 0.1 ether`, `unstakeDelaySec ≥ MIN_UNSTAKE_DELAY_SEC = 3600`) IN; `unlockStake` (`:1008`) arms; `withdrawStake(to)` (`:1013`, whole stake, arbitrary `to`, **NO `nonReentrant`**) OUT | — | Stake is NOT part of `D_p`/`F_p`; `withdrawStake` has no amount parameter, so no amount-based gate can bind it (S2-N3). Resolution in architecture doc §9 (timelock-only drain + add `nonReentrant`, T-N10 to prove exploitability). |
| M-11 | `VALIDATION_GAS_FLOOR` / `POST_OP_GAS_FLOOR` | 300,000 / 650,000 gas (measured; `GasPassPaymaster.sol:96-97`) | — | Ops declaring less are rejected at validation; the floors are also the postOp gas reserve (worst-case cost always prices ≥ 650k postOp gas) |

### 3.4 Registry, reservation, stream, NFT — configuration-adjacent fields

| # | Field | Source | Shipped semantics | Security impact |
|---|---|---|---|---|
| R-01 | `entitlementToken` (registry-global) | `GasPassRegistry.sol:315`, `setEntitlementToken` (`:811`, admin) | SINGLE token address for ALL token-gated policies; `address(0)` unwires all | N5: one admin call changes the entitlement gate for every token-gated policy or unwires them all. FAILS under both topologies. Resolution: per-policy token pointer (§9 / architecture doc). |
| R-02 | `currentDay` / `currentHour` / `_currentWindowEpoch[policyId]` | `GasPassRegistry.sol:287/299/310` | Stored epochs advanced only by permissionless `rollover()` / `rolloverHour()` / `rolloverWindow(policyId)` (`:543-583`); monotone-forward-only | Validation reads STORED epochs, never wall-clock (R5). `rolloverWindow` is per-policy, NOT simultaneous (S3-N5: T-69 lumps three functions). |
| R-03 | `_totalSpent` / `_policySpent` / `_userSpent` | `GasPassRegistry.sol:268` et al.; `recordSpend` (`:755-761`, paymaster-only) | Monotonic counters; `recordSpend` reverts unless `msg.sender == policy.paymaster` (`:757`) | CH-1/CH-20: the global total is the write side of the defender's read. `postOp` try/catch swallows record failures (N8). |
| R-04 | `MAX_RESERVATION_TTL` / `MAX_LIVE_RESERVATIONS_PER_USER` | `SponsorshipReservation.sol:273` (3600 s) / `:284` (10) | Reservation TTL cap; per-(policy,user) live cap 10; NO cap on distinct users | The "10" in `H_p = (10U_p+1)·W′_p` is this per-user live cap — but `U_p` (user count) has no bound, so the product is unbounded. Re-anchoring in §7. Chained self-reservations can keep `R_p > 0` alive indefinitely (S2-N15). |
| R-05 | `authorizedSpenders` (stream) | `GasStreamController.sol`, `setSpender` (`:203`, global, not per-stream) | `setRegistry` auto-authorises the new registry as spender and revokes the old (`:191-197`) | N4/CH-7: latent channel — the registry is auto-authorised yet never calls `spendFromStream`. |
| R-06 | `tokenPolicy` / `policyOf` (NFT) | `GasPassNFT.sol:51`, `setTokenPolicy` (`:106`), `policyOf` (`:173`) | `policyOf` has ZERO on-chain readers (verified by grep this phase) — `setTokenPolicy` changes a mapping nothing on-chain reads | CH-3 vacuous (8.5.5). `setTokenPolicy` is a no-op on-chain (T-N5b to prove). The entitlement check reads `balanceOf` + `tokenExpiry` (`GasPassRegistry.sol:720,731`), never `policyOf`. |
| R-07 | `tokenExpiry` / `_transferRestricted` (NFT) | `GasPassNFT.sol`, `setTokenExpiry` (`:116`), `setTokenTransferable` (`:124`) | Per-token expiry (0 = none); per-token transferability (false = soulbound) | N6-adjacent: `pause()` is GLOBAL (all tokenIds); per-token controls exist for expiry/transferability but NOT for pause. Resolution in architecture doc §9. |
| R-08 | `TrustRegistry` (whole contract, 462 lines) | `contracts/TrustRegistry.sol` | ZERO on-chain callers (verified by grep; 8.5.5 §2.3) | Dormant. Excluded from deployment (architecture doc §8); the exclusion is load-bearing and must be revisited the moment trust is wired in. |

## 4. Zero-value semantics — complete table

| Value | Meaning (shipped) | Where it bites |
|---|---|---|
| `maxSpendPerTx == 0` | UNLIMITED per-tx spend; check 8 skipped | S856-CFG-01. The single most dangerous zero in the system: it deletes the bound every sizing formula assumes. |
| `perUserCap / sponsorBudget / txCountCap / dailyTxLimit / dailySpendLimit / maxTxPerWindow == 0` | UNLIMITED (each independently) | Remaining-* functions return `type(uint256).max`; defender `checkQuota` returns `true` on max base. A zero in any of these is a deliberate unlimited, never a "not set". |
| `maxCallGasLimit / maxVerificationGasLimit / maxPreVerificationGas == 0` | USE `maxGasPerTx` | NOT unlimited. The only zero that means "inherit", not "unlimited". |
| `windowSeconds == 0` | NO WINDOW | Attempt buckets fall back to 1-day; `rolloverWindow` no-ops; `maxTxPerWindow > 0` with `windowSeconds == 0` is the only window defect `validate()` catches. |
| `expiry == 0` | NO EXPIRY | Policy lives forever (until revoked). Funding a no-expiry policy over live funds is a deliberate choice, never a default to overlook. |
| `globalSpendCap == 0` | UNLIMITED (cap disabled) | The system-wide cap defaults OFF. |
| `spendRateThreshold == 0` or `spendRateWindow == 0` | AUTO-TRIP OFF | `evaluateAndTrip` no-ops. Both must be set deliberately. |
| `maxAttemptsPerWindow == 0` | ATTEMPT CAP DISABLED (attempts still counted) | Counting continues; capping does not. |
| `defender == 0` | NO DEFENDER CONFIGURED (checks skipped) | Intentionally allowed; funding gate must decide (§10 FG-9). |
| `streamController == 0` | NO STREAMS CONFIGURED | Stream wiring check skipped for unlinked users. |
| `reservation == 0` | RESERVATION LAYER DISABLED | Validation behaves pre-layer. NOT a miswire (§10 FG-10). |
| `entitlementToken == 0` (registry) | NO ENTITLEMENT TOKEN (all token-gated policies unwired) | N5: a single admin call unwires every token-gated policy. |
| `entitlementTokenId == 0` (policy) | NO ENTITLEMENT REQUIRED | Policy sponsors without NFT. |
| `guardian == 0` | NO GUARDIAN | Pause power is owner-only. |
| `sponsor / paymaster == 0` | REJECTED at creation (`ZeroSponsor` / `ZeroPaymaster`) | The only address zeros `validate()` rejects. |
| `maxGasPerTx == 0` | REJECTED at creation (`ZeroMaxGasPerTx`) | The only numeric zero `validate()` rejects. |

## 5. Funding-time vs update-time validation — what is enforced, and what is not

**Creation (`createPolicy` → `validate()`, `GasPassRegistry.sol:342-360`):** enforces
P-02/P-03 non-zero, P-05 > 0, P-06/P-07/P-08 ≤ P-05, P-15 > 0 if P-16 > 0, P-19 future-or-zero.
Enforces NOTHING about: `maxSpendPerTx > 0`, any spending/count cap being finite,
`feeCeiling`, per-policy cap/threshold equality, defender presence, deposit size,
`requiresReservation`, allowlist contents, or the funding gate (which does not exist).

**Funding (`depositToEntryPoint`, `GasPassPaymaster.sol:966`):** enforces NOTHING about
configuration — `onlyOwner` + `nonReentrant` only, no parameter checks. Any owner can fund
any policy configuration, including a zero-cap policy, a defender-less policy, or a policy
whose caps contradict the defender's globals. The 8.5.4 funding gate (C-2/C-5/C-6) has no
function to live in. **Every funded policy must satisfy the enforced configuration
constraints (§10) — today none are enforced, so "funded" currently means "owner chose to
fund it", nothing more.**

**Update (`updatePolicy` → `validate()` + `isLoosening()`, `GasPassRegistry.sol:417-452`):**
enforces the same `validate()` checks, plus: loosening requires PAUSED (unless DRAFT);
REVOKED cannot be updated; sponsor change is admin-only; `status` is never changed here.
`isLoosening()` (`SponsorshipPolicy.sol:166-215`) is the CORRECT direction oracle — it
compares EFFECTIVE caps (0 = `type(uint256).max`), covers expiry, window shortening,
binding/identity changes, allowlist additions, and `requiresReservation` off. The 8.5.4 §5
table should have been derived from it; it was not (S2-N7/S2-N17).

**Top-up:** there is no top-up function. A second `depositToEntryPoint` call is just another
funding with no gate re-run, no `D0`/`N_p`/`D_ref`/`C_p` update defined (S2-N13). Top-ups
are funding events and must re-run the funding gate (§10, rule FG-11).

## 6. The corrected `updatePolicy` field-gate table (complete — derived from `isLoosening()`)

This table REPLACES 8.5.4 SETTER_INVENTORY.md §5 ("exhaustive"). It is complete over the
22 struct fields: every field appears, with its direction judged on EFFECTIVE caps.
Status: SPECIFIED (the table is a specification; `isLoosening()` already implements it in
shipped code, so the implementation burden is a freeze check that calls it — see §10).

| Field | Loosening (reverts while funded) | Tightening (permitted while funded) | Evidence |
|---|---|---|---|
| `maxSpendPerTx` | Raise; **lower TO 0** (effective cap → `type(uint256).max`) | Lower to a nonzero value | `isLoosening` `:177`; `effectiveCap` `:122-124`. S2-N17/S3-N6 corrected here. |
| `maxGasPerTx` / `maxCallGasLimit` / `maxVerificationGasLimit` / `maxPreVerificationGas` | Raise any | Lower any | `isLoosening` `:171-175` |
| `perUserCap` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:178` — note: setting a cap from 0 (unlimited) to ANY finite value is TIGHTENING, not loosening (fuzz F4/F5) |
| `sponsorBudget` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:179` |
| `txCountCap` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:180` |
| `dailyTxLimit` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:181` |
| `dailySpendLimit` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:182` |
| `maxTxPerWindow` | Raise (incl. finite → 0) | Lower (incl. 0 → finite) | `isLoosening` `:183` |
| `windowSeconds` | Shorten while `maxTxPerWindow > 0` (same count, less time); lengthen is NOT loosening per `isLoosening` (it only flags shortening) — see note below | Lengthen; shorten with `maxTxPerWindow == 0` | `isLoosening` `:186-188`. NOTE: lengthening the window dilutes the per-window rate limit's time-density but does not change the count bound; the 8.5.4 "Change (any)" row was wrong in both directions. The freeze must ALSO consider: lengthening the window extends the attempt-bucket epoch (staleness fail-closed — attempts accumulate, ops eventually rejected, never over-admitted). |
| `expiry` | Extend; remove (set 0) | Shorten | `isLoosening` `:191-193`. OMITTED from 8.5.4 §5 (S2-N7) — restored here. |
| `sponsor` | Change (any) | — (no tightening direction; admin-only; requires `D_p == 0` per freeze) | `isLoosening` `:198` |
| `paymaster` | Change (any) | — (requires `D_p == 0`) | `isLoosening` `:197` |
| `entitlementTokenId` | Change (any) | — (requires `D_p == 0`) | `isLoosening` `:200` |
| `allowedTargets` / `allowedSelectors` | Add any target/selector | Remove any (pure removals only) | `isLoosening` `:205-208` (`_isSubset`) |
| `requiresReservation` | `true → false` | `false → true` | `isLoosening` `:212-214` |
| `status` | — | — | Never changed by `updatePolicy` (`GasPassRegistry.sol:439`) |
| `policyId` | — | — | Mismatch reverts (`:425-427`) |

### 6.1 The `maxSpendPerTx → 0` hole, demonstrated live (S3-N6, closer 6)

Shipped code permits lowering `maxSpendPerTx` to 0 on a FUNDED policy via pause → update →
reactivate, because the shipped gate is PAUSED-only, not `D_p == 0`. Demonstrated in the
disposable harness (`S856ConfigSchemaTest.test_s3n6_loweringMaxSpendPerTxToZeroWhileFunded`):
10-ether deposit, pause, `updatePolicy(maxSpendPerTx = 0)`, reactivate — succeeds; a 2-ether
worst-case op (above the old 1-ether cap) then validates. The per-op bound is gone while the
funds are live. **Fix (specified, §10 FG-7):** treat lowering `maxSpendPerTx` to 0 as
loosening that ALSO requires `D_p == 0` (not merely PAUSED), or impose a non-zero floor
(`maxSpendPerTx ≥ W′_min > 0`) on any funded policy. The floor is preferred: it is a single
numeric check at the funding gate and in the field gate, and it preserves the pause→update→
reactivate path for legitimate nonzero changes.

## 7. Derived quantities — re-anchored (all SPECIFIED, none PROVEN)

The 8.5.4 derivations are arithmetic over inputs that do not exist. This section restates
them over inputs that do, and marks each as SPECIFIED until measured/proven.

| Quantity | 8.5.4 definition | Status | Re-anchored definition (this rebuild) |
|---|---|---|---|
| `WORST_p` | `maxSpendPerTx` | REFUTED as stated; **PROVEN as qualified**: `WORST_p = maxSpendPerTx` iff `maxSpendPerTx ≠ 0`; UNBOUNDED otherwise (check 8, `:1618-1619`). Funding gate must enforce `≠ 0` (§10 FG-1). | Unchanged, qualified. |
| `W′_p` | `WORST_p + ADDON_GAS × feeCeiling_p` (ADDON_GAS = 90,600, PROVISIONAL) | NOT PROVEN (C-3) — `feeCeiling_p` has no storage. | `W′_p = WORST_p + ADDON_GAS × FEE_CEILING` where `FEE_CEILING` is a **deployment-wide constant** (§8), not a per-policy field. ADDON_GAS stays PROVISIONAL until test 19B runs on the B binary (G-15, SPECIFIED). |
| `H_p` | `(10·U_p + 1)·W′_p` | NOT PROVEN — `U_p` does not exist. | **Re-anchored (recommended):** with `requiresReservation == true` mandated at funding (§10 FG-8), the validation-vs-inclusion race term vanishes (unreserved ops are rejected; the `(N−1)·W′` term has no `N`). `H_p = W′_p + μ·C_p + δ_margin`, where `μ·C_p` is the masking error and `δ_margin` is the measured lower-side tolerance (16B). **Fallback:** if mandatory reservation is not mandated, `H_p` needs an enforced authorised-user cap `U*_p` — a NEW policy field + `authorizeUser` count check (D-6, new code) — and `H_p = (10·U*_p + 1)·W′_p`. The fallback is NOT recommended: it adds a field, a counter, and an expiry-sweep interaction (§8.2, unspecified) for a bound the mandate removes. |
| `H_halt_p` | `H_p − maxSpendPerTx_p` | CONDITIONAL (on the `H_p` re-anchor) | `H_halt_p = H_p − WORST_p` (unchanged form, new inputs). |
| `C_p` | `D0_p − H_p` | CONDITIONAL (on per-policy defender storage — §9) | `C_p = D0_p − H_p` per policy, stored on the policy's OWN defender instance (B-1:1). No global-cap reading. |
| `T_p` | `⌊4C_p/(5W_p)⌋` | CONDITIONAL (on §9 + the window disambiguation) | `T_p = ⌊4·C_p / (5·W_def)⌋` where `W_def` is the DEFENDER's `spendRateWindow` (D-03), NOT the policy's `windowSeconds`. The policy window plays no role in trip math. |
| `H_MIN` | 0.013106 ether (absolute admission floor) | CONDITIONAL (derived from `W′`; W-4 PROVEN as argument) | Unchanged; re-derive from the re-anchored `W′_p` once ADDON_GAS is measured. |

**Rounding and overflow (verified):** all divisions are floor divisions on uint256
(Solidity 0.8 checked arithmetic — overflow reverts, fail-closed). `getSpendRate` floors,
understating the rate (trips late, never early). **The `H_p` overflow bound is asserted
without bounds (N-OVF-1/2):** the formula `(10·U+1)·W′` CAN overflow uint256 for
adversarially large inputs — proven by fuzz F9 (`test_overflow_hpFormulaOverflowsWithoutBounds`:
`U = type(uint256).max / 10`, `W′ = 2` → checked-math revert). Any funding gate computing
`H_p` MUST use checked math (Solidity 0.8 default) or an explicit pre-check; no input bound
exists in the design. The bound "U_p and W′_p are bounded so the product cannot overflow"
is false as stated — `U_p` has no field and `W′_p` has no cap.

## 8. The `feeCeiling` resolution

**Decision (SPECIFIED): drop `feeCeiling` as a per-policy field.** Rationale: a fee ceiling
is a property of the CHAIN (base fee at inclusion), not of a policy; per-policy fee ceilings
would need new struct storage, new validation, new funding-gate reads, and a new update
direction — for a quantity the paymaster already prices live. At validation, `worstCaseCost`
already uses the op's own `maxFeePerGas` (`GasPassPaymaster.sol:1589-1594`), so the live
bound needs no static ceiling. The static ceiling is needed ONLY for sizing (`W′_p`, `H_p`,
floors) at funding time, before any op exists. For sizing, use a single deployment-wide
constant `FEE_CEILING` (wei/gas), recorded in the deployment record, set from the live
Atlantic base fee at deploy time plus a safety multiple, and re-checked (not silently
changed) at every funding/rebaseline event. If the live base fee exceeds `FEE_CEILING`,
funding/rebaseline reverts (fail-closed) rather than silently under-sizing the float.
**Rejected alternative:** adding a per-policy `feeCeiling` field to the struct — more
storage, more update directions, and a per-policy fee assumption that has no on-chain
meaning (the EntryPoint charges the live base fee regardless). **Residual risk:** a
sustained base-fee regime above `FEE_CEILING` halts new fundings until the constant is
re-set by an admin action (deployment-record update + funding-gate re-run); existing
funded policies are unaffected (their float was sized at funding).

## 9. The per-policy cap/threshold storage problem (S2-N6) and its resolution

**Problem restated:** the defender's cap/threshold/window are global, the deploy script
deploys ONE defender, and the defender stores no `policyId`. Per-policy `C_p`/`T_p` have
no storage home. There are exactly two resolutions; this rebuild chooses one.

| Resolution | How | Cost | Chosen? |
|---|---|---|---|
| **A. One defender per policy (B-1:1)** | The deployment procedure (§5 of the architecture doc) deploys one `SelfDefendingController` per policy, each with its own `globalSpendCap` / `spendRateThreshold` / `spendRateWindow` / `maxAttemptsPerWindow`. The existing global setters become per-instance setters (no code change to the defender itself — the "global" in the name becomes "per-unit"). `checkGlobalCaps` reads the policy's own registry totals via the M-A rewire (per-policy totals) or, until the rewire ships, the shared total (with the CH-1 coupling explicitly acknowledged as a residual). | One defender deployment per policy (gas at deploy time only; $0 testnet budget unaffected — deploy cost is PHRS, not dollars, and is a deployment-time cost the user must fund: see architecture doc §10). | **CHOSEN.** No defender code change; the topology change carries the semantics. |
| B. Per-policy mapping in the defender | Add `mapping(bytes32 => Params)` + a `policyId` key to the defender; setters take a `policyId`. | New code in the defender (the most security-critical contract after the paymaster); every setter gains a key parameter; the freeze must cover per-policy setter rows. | REJECTED — more new code in a hot contract for the same semantics resolution A achieves by deployment. |

**Consequence for the funding gate (§10 FG-5/FG-6):** funding a policy requires its OWN
defender instance to exist and to hold exactly the derived `C_p`/`T_p`/`W_def` values;
the gate reads them from the instance and compares against the derivation. A policy whose
defender is the shared singleton (or whose params differ) cannot be funded.

## 10. The funding gate (SPECIFIED — new code; no funding-time enforcement exists today)

A funding event is `depositToEntryPoint` (first funding AND every top-up) and
`rebaselineDeposit()` (which §7.4 of the 8.5.5 U-7 doc re-specifies as a funding event).
The gate is a new function (paymaster-side, owner-called, before any `entryPoint.depositTo`
call). It MUST enforce all of FG-1–FG-11; any violation reverts the funding. Until it
ships, NO funded policy satisfies enforced configuration constraints — "funded" today means
only "the owner chose to fund it".

| # | Rule | Enforcement | Source |
|---|---|---|---|
| FG-1 | `maxSpendPerTx ≠ 0` | Funding reverts on a zero cap (C-2, now enforceable — the check lives in the gate, not in `validate()`). | S856-CFG-01 |
| FG-2 | `maxGasPerTx > 0` (already in `validate()`; re-checked at funding) | Funding reverts. | P-05 |
| FG-3 | `windowSeconds > 0` iff `maxTxPerWindow > 0` (already in `validate()`; re-checked) | Funding reverts. | P-15 |
| FG-4 | `expiry` is future-or-zero (already in `validate()`; re-checked) | Funding reverts. | P-19 |
| FG-5 | The policy's defender instance holds exactly `C_p`/`T_p`/`W_def` as derived in §7 (from the funding amount `D0_p` and the policy's caps) | Funding reverts on any mismatch (C-6, restated over real storage). | §9, resolution A |
| FG-6 | `C_p ≥ W′_p` (degenerate floor, wei-denominated) | Funding reverts below the floor (C-5). | §7 |
| FG-7 | `maxSpendPerTx ≥ W′_min > 0` (non-zero floor; `W′_min` a deployment constant) AND lowering `maxSpendPerTx` to 0 while funded requires `D_p == 0` (not merely PAUSED) | Funding reverts; field gate reverts (§6.1). Closes S3-N6 / closer 6. | §6.1 |
| FG-8 | `requiresReservation == true` (mandatory reservation at funding — the `H_p` re-anchor depends on it) | Funding reverts if false. If the owner does not mandate it, the fallback `U*_p` field + count check must ship first (§7). | §7 |
| FG-9 | Defender is non-zero (defender-less units cannot be funded) | Funding reverts on `defender == 0`. Resolves the S2-N9 compatibility question by decision: defender-less operation remains possible for UNFUNDED units (validation skips checks) but never for funded ones. | S2-N9, M-02 |
| FG-10 | `reservation == 0` is PERMITTED (reservation-less funded units are legitimate) — the freeze's fail-closed rule for `reservation == 0` is DELETED. The freeze read for such units is `R_p == 0` (vacuously true — no reservation contract, no live reservations). | No funding check. Corrects S2-N14's permanent-freeze trap. | M-04 |
| FG-11 | Every top-up and every `rebaselineDeposit()` re-runs FG-1–FG-9 against the CURRENT policy and defender params, and updates `D0_p`/`N_p`/`D_ref` per the §2.3 state semantics (net since-reset `N_p`, re-baselining `resetCap()` — closer 2, adopted verbatim from the S1 draft). A top-up that would violate any rule reverts; a rebaseline that would absorb unattributed surplus above δ triggers the lower-side halt instead (§7.4 of the 8.5.5 U-7 doc). | Funding/top-up/rebaseline reverts. Closes S2-N13 (top-up transitions undefined). | S2-N13 |

**What the gate does NOT do:** it does not prevent direct `depositTo` (impossible — U-1
PROVEN). It prevents a direct deposit from being SPENT or WITHDRAWN as if it were
attributed funding: the two-sided validation check (§7.1 of the 8.5.5 U-7 doc) fires on
`SHORT_obs < −δ`, and the ledger-based `min` withdrawal gate (§7.2) never lets a
withdrawal rest on unattributed live `D`. Those two mechanisms are SPECIFIED, not built
(8.5.5); this schema only states the gate they depend on.

## 11. Test evidence — what was actually run (not specified)

Disposable harness: `/tmp/s856-s3/harness/` (copy of the repo at HEAD `7275456`;
`contracts/` unmodified; new tests only in `tests/s856/`). Foundry 1.10.1, solc 0.8.24,
optimizer 200, Cancun. No repo file touched (`git status` clean in the repo except the
8.5.6 deliverables).

| Command | Result |
|---|---|
| `cd /tmp/s856-s3/harness && forge test --match-contract "S856" --fuzz-runs 1000` | **45 passed, 0 failed** (34 unit + 11 fuzz; each fuzz test 1,000 runs). Full log: `/tmp/s856-s3/run4.log`. |
| `cd /tmp/s856-s3/harness && forge test --fuzz-runs 256` (full baseline incl. all pre-existing suites) | **646 passed, 0 failed, 2 skipped (648 total)**, 36 suites, 148.94 s. Full log: `/tmp/s856-s3/full.log`. The pre-existing suite is green with the new tests present; no contract was modified. |

**Key test results (security assertions, all PASS):**

| Test | Assertion | Result |
|---|---|---|
| `test_check8_zeroCapSkipsBound_hugeMaxCostValidates` | Policy with `maxSpendPerTx == 0`, all caps 0: a 100-ether worst-case op VALIDATES (no per-tx bound exists) | PASS |
| `test_check8_nonzeroCapRevertsAboveCap` / `test_check8_nonzeroCapPassesBelowCap` | Control: 1-ether cap reverts a 2-ether op, passes a 0.5-ether op | PASS |
| `test_s3n6_loweringMaxSpendPerTxToZeroWhileFunded` | FUNDED (10 ether) policy: pause → `maxSpendPerTx = 0` → reactivate succeeds; a 2-ether op (above the old 1-ether cap) then validates | PASS (demonstrates the hole) |
| `test_validate_acceptsZeroMaxSpendPerTx` / `test_registry_createPolicyAcceptsZeroMaxSpendPerTx` | Zero cap passes `validate()` AND `createPolicy` — no funding-time `> 0` enforcement exists | PASS |
| `test_isLoosening_loweringMaxSpendPerTxToZeroIsLoosening` | Lowering to 0 IS loosening (`effectiveCap` 0 → max) | PASS |
| `testFuzz_isLoosening_lowerAnyCapToZeroIsLoosening` (1,000 runs) | Lowering ANY spending/count cap to 0 is loosening (for old ∉ {0, max}) | PASS |
| `testFuzz_isLoosening_capDirection` (1,000 runs) | Raising a cap is loosening; lowering to nonzero is not (effective-cap direction) | PASS |
| `testFuzz_validate_neverRejectsZeroCaps` (1,000 runs) | `validate()` never rejects for zero spending/count caps | PASS |
| `testFuzz_validate_windowSecondsUnbounded` (1,000 runs) | `windowSeconds` accepts any value > 0 (no 600/86400 bounds) | PASS |
| `testFuzz_defender_globalCapZeroUnlimited` (1,000 runs) | `globalSpendCap == 0` admits any worst-case cost, incl. `type(uint256).max` | PASS |
| `test_defender_setGlobalSpendCapZeroAcceptedAndDisablesCap` | Setter accepts 0; `checkGlobalCaps` returns `true` | PASS |
| `test_defender_thresholdAndWindowZeroDisableAutoTrip` | `evaluateAndTrip` no-ops when threshold or window is 0 | PASS |
| `test_twoPoliciesShareOnePaymasterDeposit` | Two ACTIVE allowlisted policies on one paymaster both validate against the SAME 10-ether deposit (S2-N2 live) | PASS |
| `test_setPolicyAllowed_falseForForeignIdSucceeds` | `setPolicyAllowed(false)` for an unknown id succeeds (P-5 false) | PASS |
| `test_overflow_hpFormulaOverflowsWithoutBounds` | `(10·U+1)·W′` overflows uint256 checked math for adversarial inputs — no input bound exists | PASS (revert as expected) |
| `testFuzz_effectiveCap_zeroIsMaximum` (1,000 runs) | `effectiveCap(0) = type(uint256).max ≥ effectiveCap(x)` for all x | PASS |

**Two test failures during development, fixed by correcting the TESTS (not the code) —
recorded, not hidden:** (1) `test_isLoosening_raisingAnyCapIsLoosening` first asserted
raising a 0 (unlimited) count cap to 1 is loosening — it is TIGHTENING (effective cap falls
from max to 1); the test was corrected to use nonzero baselines. (2)
`test_s3n6_loweringMaxSpendPerTxToZeroWhileFunded` first used a 100-ether op, which failed
at the QUOTA check (`InsufficientQuota(100 ether, 10 ether)`) — check 8 was skipped, but
the 10-ether `perUserCap` still bound the op; corrected to a 2-ether op (above the old
1-ether cap, inside the 10-ether quota). Both corrections sharpen the findings: zero means
unlimited in EVERY cap, and the per-op bound and the quota bound are independent checks.

**Incidental finding (S856-CAUTION-1, PROVEN behavior, not a shipped-code vulnerability):**
in solc 0.8.24, memory-to-memory struct assignment ALIASES: `SponsorshipPolicy memory b = a;
b.perUserCap = v;` mutates `a` too (verified with scalar-only control structs, optimizer on
and off; only explicit reconstruction copies). Shipped code is unaffected — `createPolicy`
and `updatePolicy` assign from CALLDATA to memory (a copy). But any future code (including
the field-gate implementation) that copies a policy in memory and mutates one copy will
silently mutate the other. The field gate MUST compare old/new policies without mutating
via aliased copies, or reconstruct explicitly. Repro: `/tmp/s856-s3/alias/Alias.t.sol`
(removed from the harness after verification; behavior is compiler-level, not test-level).

**Still SPECIFIED (not built):** the corrected C-12 test vectors (below, §12); the funding
gate FG-1–FG-11 (no code exists); F-U7-1–F-U7-7 (8.5.5 §8); T-N1/T-N5b/T-N10 (8.5.5 §6);
tests 14B–22B (gas program, O-E2). Nothing in this section counts unexecuted specifications
as coverage.

## 12. Corrected C-12 test vectors (SPECIFIED)

The 8.5.4 vectors (9 positive + 27 negative) are SPECIFIED, not built, and insufficient
(S2-N7/N17 + this rebuild). The corrected vector set below REPLACES them. Vectors marked
[NEW] were missing; [FIXED] corrects an 8.5.4 vector; [KEPT] is unchanged.

**Positive (must fund / must update):** P-VEC-0 baseline valid policy [KEPT]; P-VEC-1
`maxSpendPerTx` nonzero, all caps finite [KEPT]; P-VEC-2 zero `perUserCap` + zero
`sponsorBudget` (unlimited, deliberate) [FIXED — 8.5.4 treated zero caps as defects];
P-VEC-3 `windowSeconds == 0`, `maxTxPerWindow == 0` [KEPT]; P-VEC-4 `expiry == 0`
(no expiry, deliberate) [FIXED]; P-VEC-5 component caps 0 (= use `maxGasPerTx`) [KEPT];
P-VEC-6 `requiresReservation == true` [NEW — the FG-8 mandate]; P-VEC-7 defender instance
holds exactly derived `C_p`/`T_p` [NEW]; P-VEC-8 top-up re-runs the funding gate and passes
[NEW]; P-VEC-9 `setPolicyAllowed(false)` for a foreign id succeeds [NEW — S2-N10].

**Negative (must revert):** N-FUND-1 `maxSpendPerTx == 0` at funding [FIXED — 8.5.4 had no
such vector because it believed funding required `> 0`]; N-FUND-2 `maxGasPerTx == 0` [KEPT];
N-FUND-3 `maxTxPerWindow > 0`, `windowSeconds == 0` [KEPT]; N-FUND-4 expiry in the past
[KEPT]; N-FUND-5 component cap > `maxGasPerTx` [KEPT]; N-FUND-6 defender params mismatch
derived `C_p`/`T_p` [NEW]; N-FUND-7 `defender == 0` at funding [NEW]; N-FUND-8
`requiresReservation == false` at funding (without the `U*_p` fallback shipped) [NEW];
N-FUND-9 top-up violating FG-1–FG-9 [NEW]; N-FUND-10 `sponsorBudget == 0` funded WITHOUT
an explicit unlimited-budget acknowledgement — see note [NEW — a zero budget is unlimited;
the gate must require the sponsor to acknowledge unlimited exposure explicitly, or the
vector is positive; this is a POLICY decision for the funding-gate author, recorded here
rather than silently decided]; N-SET-1–5 defender setters accept 0 (NOT reverts — the
8.5.4 "setter reverts" expectation is WRONG; the vectors must assert ACCEPTANCE with
disabling semantics) [FIXED]; N-RST-1–3 reset semantics [KEPT, pending closer 2];
N-OVF-1–2 `H_p` overflow (checked-math revert on adversarial inputs; no input bound
exists) [FIXED — 8.5.4 tested a language property as if it were a design bound];
N-FEE-1–3 DELETED — `feeCeiling` does not exist; replaced by N-FEE-1′ live base fee above
`FEE_CEILING` reverts funding [NEW]; N-U-1–2 `U_p` vectors DELETED — the field does not
exist [FIXED]; N-DRACE-1–2 race vectors [KEPT, re-anchored to the FG-8 mandate];
N-DIR-1 lowering `maxSpendPerTx` to 0 while funded reverts (FG-7) [NEW — closer 6];
N-DIR-2 raising any effective cap while funded reverts [NEW]; N-DIR-3 extending/removing
`expiry` while funded reverts [NEW — S2-N7]; N-DIR-4 `setPolicyAllowed(false)` (own policy,
funded) SUCCEEDS — emergency cutoff must never be frozen [NEW — S2-N10 direction split];
N-MULTI-1 second policy binding to an already-bound paymaster reverts (F-U7-3) [NEW].

## 13. Findings register (this document)

| ID | Finding | Root cause | Evidence | Status | Residual risk |
|---|---|---|---|---|---|
| S856-CFG-01 | `maxSpendPerTx == 0` = unlimited; check 8 skipped; no funding-time `> 0` enforcement | Struct 0-means-unlimited convention + `!= 0`-gated check + no funding gate | `SponsorshipPolicy.sol:66-68,130-146`; `GasPassPaymaster.sol:1618-1619`; S856 tests (100-ether op validates) | PROVEN (behavior); fix SPECIFIED (FG-1/FG-7) | Until the gate ships, any owner can fund a zero-cap policy and any funded policy can be lowered to 0 via pause. |
| S856-CFG-02 | `feeCeiling` has no storage; `W′_p`/`H_p`/`C_p`/`T_p` depend on it | 8.5.4 specified a field that was never added to the struct | grep zero hits; `PHASE_8_5_4_ACCOUNTING_MODEL.md:49` admits "storage location NOT PROVEN" | PROVEN (absence); resolution SPECIFIED (§8, deployment-wide constant) | If the constant is set wrong, all sizing is wrong in the same direction. |
| S856-CFG-03 | `maxUsers`/`U_p` does not exist; `H_p` anchored to nothing | 8.5.4 invented a struct field | grep zero hits; `authorizeUser` has no count check | PROVEN (absence); re-anchor SPECIFIED (§7) | The re-anchor depends on the FG-8 mandate; without it, `H_p` needs the `U*_p` fallback (new code). |
| S856-CFG-04 | `window` is `windowSeconds`, 0 = none, no bounds; two different windows conflated | 8.5.4 renamed the field and invented Y-10 bounds | `SponsorshipPolicy.sol:74,141`; `SelfDefendingController.sol:198` | PROVEN | `T_p` must state which window (resolved: defender window). |
| S856-CFG-05 | Cap/threshold are global; single defender instance; no per-policy storage | Defender design + deploy script singletons | `SelfDefendingController.sol:193-198,646-677`; `DeployGasPass.s.sol:273` | PROVEN; resolution SPECIFIED (§9, resolution A) | Until per-policy defenders deploy, `C_p`/`T_p` cannot be enforced per policy at all. |
| S856-CFG-06 | Defender setters accept 0 with disabling semantics | Shipped 0-means-disabled convention | `SelfDefendingController.sol:646-677,470-474,565-567`; S856 tests | PROVEN | A "non-zero shape check" would be a semantic change, not a bugfix — it must be decided, not assumed. |
| S856-CFG-07 | No funding-time configuration enforcement exists at all | No funding gate function exists; `depositToEntryPoint` has no parameter checks | `GasPassPaymaster.sol:966` | PROVEN (absence); gate SPECIFIED (§10) | Every funded policy today is funded on trust in the owner alone. |
| S856-CFG-08 | 8.5.4 §5 `updatePolicy` table omits 8+ fields and gets the `maxSpendPerTx → 0` direction wrong | Table written from the design, not from `isLoosening()` | `SETTER_INVENTORY.md §5` vs `SponsorshipPolicy.sol:166-215`; S856 tests | PROVEN (omission + direction error); corrected table SPECIFIED (§6) | A literal implementation of §5 would leave expiry extension and budget/cap raises ungated while funded. |
| S856-CFG-09 | `H_p` overflow bound asserted without bounds; formula inputs unbounded | N-OVF-1/2 asserted "U_p and W′_p are bounded" with no bound on either | Fuzz F9 (overflow reachable); `U_p` nonexistent | PROVEN (overflow reachable); fix SPECIFIED (checked math + funding-gate pre-check) | — |
| S856-CAUTION-1 | Memory struct assignment aliases in solc 0.8.24 | Structs are reference types in memory | Repro `/tmp/s856-s3/alias/Alias.t.sol` (scalar-only control also aliases; optimizer on/off) | PROVEN (compiler behavior) | Future field-gate code must not mutate via aliased copies. Shipped code unaffected (calldata→memory copies). |

## 14. What this closes, and what it does not

- **Closer 6 (S3-N6/S2-N17): CLOSED as a specification.** The `maxSpendPerTx → 0`
  direction is corrected (§6.1), demonstrated live, and fixed by FG-7 (non-zero floor +
  `D_p == 0` requirement). Implementation remains unauthorised; the fix is specified, not built.
- **Closer 7 (B-CONFIGURE rewrite): PARTIALLY CLOSED.** The §2.1 schema is rewritten
  against the actual struct (this document); the §5 table is completed (§6); the stake/native
  gate contradictions are resolved in the architecture doc (§9: timelock-only drain +
  custody+balance, `nonReentrant` on `withdrawStake`); the per-policy cap/threshold storage
  is resolved (§9, resolution A). REMAINING under closer 7: the per-policy deployment
  procedure must be deployment-tested (T-N1 — architecture doc §5 specifies it, it is not
  run); O-F2 (one ledger shape) is decided in the architecture doc (§3) but the re-derivation
  of D-1/GATE-HOT from the new definition is a proof task for the re-audit, not claimed here.
- **N-CFG-1 (8.5.5 §6): SPECIFIED → specification DELIVERED and verified** (this document;
  verified against shipped source + 45 executed tests). The obligation as a *specification*
  is satisfied; as an *implementation* it is not authorised and not built.
- **NOT closed by this document:** O-E1 (NOT PROVEN), U-7 (NOT PROVEN), B2-9 (REFUTED),
  the 8.5.1-MED-1 MUST-FIX, the gas program 14B–22B, the timelock instantiation, the
  M-A rewire, the freeze key maintainability. See the proof ledger for the full status.

*End of document. No repo file modified except this deliverable; no transaction, key, or
PHRS used; $0. Harness disposable in `/tmp/s856-s3/harness/` (45 tests, all passing;
full baseline 646 passed, 0 failed, 2 skipped).*
