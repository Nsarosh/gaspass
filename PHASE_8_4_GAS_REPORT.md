# Phase 8.4 Gas Report

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689) — all measurements local (Foundry, anvil), no live network.
- **Method:** Method A (`gasleft()` deltas around a direct pranked EntryPoint call, fresh `setUp` = cold storage) in `tests/gas/GasProfilesPhase84.t.sol` (10 tests). The P84 `setUp` deploys the reservation layer, so "normal" figures are reservation-WIRED (the production default). Cross-checks: `tests/gas/GasProfiles.t.sol`, `tests/gas/ReservationGas.t.sol`, T9 (`tests/regression/ERC7562Remediation.t.sol::test_t9_validationAndPostOpGasBelowFloors`).
- **Floors (Phase 8.4, after the coordinator's F-GAS-1 fix):** `VALIDATION_GAS_FLOOR` 300,000; `POST_OP_GAS_FLOOR` **600,000** (raised from 500,000 — see §3). Floors are NEVER lowered.
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## 1. Final re-measured results (Locally verified — re-measured by the coordinator after the floor raise)

Reproduce: `forge test --match-contract GasProfilesPhase84Test -vv`

| Path | Gas | Floor | Verdict |
|---|---|---|---|
| validate — normal sponsorship (base-only) | 186,448 | 300,000 | PASS (1.61×) |
| validate — stream sponsorship (1 h accrued) | 225,750 | 300,000 | PASS (1.33×) |
| validate — NFT entitlement | 203,329 | 300,000 | PASS (1.48×) |
| validate — reservation-enabled (base-only) | 191,440 | 300,000 | PASS (1.57×) |
| validate — reservation-enabled (with-stream) | 230,742 | 300,000 | PASS (1.30×) |
| validate — revoked policy (gas-to-revert) | 36,035 | 300,000 | PASS (reverts as expected) |
| validate — expired entitlement (returns past `validUntil`; EntryPoint AA32 rejects at inclusion, T4) | 200,845 | 300,000 | PASS (1.49×) |
| postOp — success (base-only, `opSucceeded`) | 386,251 | 600,000 | PASS (1.55×) |
| postOp — revert, cancelled stream (`opSucceeded`) | 95,233 (to revert) | 600,000 | PASS |
| postOp — revert, cancelled stream (`postOpReverted` retry) | 86,248 (to revert) | 600,000 | PASS |
| validate — worst-case valid path (entitlement + stream + reservation + 2-call batch) | 252,511 | 300,000 | PASS (1.19×) |
| postOp — worst-case valid path (entitlement + stream split + reservation settle + defender reporting) | 540,810 (checkpointed) / 505,761 (no checkpoint) / 536,308 (live accrual, pre-checkpoint regime) | 600,000 | **PASS — 59,190 gas (10.9%) headroom over the 540,810 checkpointed worst case** |

Per-path log (final run):

```
P84 validate normal (base-only): 186448
P84 validate stream (1h accrued): 225750
P84 validate NFT entitlement: 203329
P84 validate reservation (base-only): 191440
P84 validate reservation (with-stream): 230742
P84 validate revoked policy (gas-to-revert): 36035
P84 validate expired entitlement: 200845
P84 postOp success (base-only): 386251
P84 postOp revert (cancelled stream, opSucceeded): 95233
P84 postOp revert (cancelled stream, postOpReverted retry): 86248
P84 validate worst-case valid path: 252511
P84 postOp worst-case valid path: 540810
```

## 2. Cross-checks (Locally verified)

- `tests/gas/GasProfiles.t.sol` (layer ABSENT): base validate 155,790 / stream 188,251 / worst validate 213,796 / worst postOp 427,431. The reservation layer adds ~30k gas to validation (the `reservedForExcluding` external read, incl. the registry `currentHour()` call) and ~6k to postOp (the `hasReservation` gate) even when the op itself carries no reservation.
- `tests/gas/ReservationGas.t.sol`: reservation base validate 186,038 / postOp 436,706; with-stream validate 218,488 / postOp 427,683. Reservation overhead (cold path): validation +27,768 gas; postOp +75,192 gas (the `hasReservation` read + `settle()` call).
- T9 reproduced exactly: validation 207,742 / postOp 381,550. T9 overstates validation by ~23k because `abi.encodeCall` runs inside its measured `gasleft()` window — methodology note in `docs/GAS_REPORT.md` §12.2. T9 remains a valid floor-guard (207,742 < 300,000; 381,550 < 500,000 — a tighter bound than the 600,000 floor, kept deliberately).
- The validate figures are ~1.5–6k higher than Sergeant 3's first measurement (worst validate 246,683) — the final tree includes the mandatory-reservation check 10b and the checkpointed stream reads, and the worst-case test now checkpoints after the warp (changing storage warmth). The conclusion is unchanged on every path.

## 3. F-GAS-1 (HIGH) — FIXED in Phase 8.4

The combined worst-case postOp — entitlement + stream split + reservation settle + defender reporting — measures **536,308 gas** with live accrual, **540,810 gas** with checkpointed accrual (a checkpoint landed before the op), and **505,761 gas** with NO checkpoint (the stream split not exercised because `accruedQuota` reads 0). ALL THREE exceeded the old `POST_OP_GAS_FLOOR` (500,000): by 36,308 (7.3%), 40,810 (8.2%), and 5,761 (1.2%) respectively. The two previously measured worst paths were each under the floor on their own (456,502 without a reservation; 443,766 with reservation + stream but no entitlement); their combination was never measured before Phase 8.4. The reservation settle alone costs ~75k gas.

**Fix (coordinator decision, 2026-12-07 ~20:10 Dhaka):** the floor was RAISED from 500,000 to **600,000** in one coordinated change — `POST_OP_GAS_FLOOR` (paymaster), `PAYMASTER_POST_OP_GAS_FLOOR` (SDK `config.ts`), `HARNESS_PM_POST_OP_GAS`, every 500k-referencing test assertion (reserve/worst-case/settled values re-derived: reserve 0.0006 ether, worst case 1,120,000 gwei, settled 0.00092 ether per default op), and `docs/GAS_REPORT.md` §12. Raising a minimum floor is a strengthening change, not a weakening: ops must declare MORE gas, which cannot cause underfunding. The floors were NEVER lowered to force a pass. 600,000 gives 59,190 gas (10.9%) headroom over the measured 540,810 checkpointed worst path (the standing worst case — the P84 worst-case test now checkpoints the stream after the warp so it measures the true worst case, not the degraded no-checkpoint path). 550,000 would have left only 1.7% headroom over 540,810 and was NOT used. The default worst-case cost rises from 1,020,000 to 1,120,000 gwei at 1 gwei. `test_p84_worstCase_validPath` now passes (`540,810 < 600,000` checkpointed; `505,761 < 600,000` uncheckpointed).

Consequence the fix removes: an op on this path declaring `pmPostOpGasLimit = 500,000` (the old floor, and the SDK's old fallback) ran OUT OF GAS inside `postOp` at inclusion. The EntryPoint retried once (`postOpReverted`); the retry ran out of gas the same way. The spend was then charged to the paymaster deposit but recorded in NEITHER quota ledger (the Finding 1 residual: a reverting postOp cannot write state), the reservation was never settled (it stayed Reserved until expiry + sweep, locking that quota for up to 1 h), and the only on-chain trace was the EntryPoint's `PostOpReverted` event. Validation did NOT catch it: the same op validates at 252,511 gas (< 300k) and its worst-case cost fit quota/budget, so the failure appeared only at inclusion — after the bundler admitted the op. Mitigation that already existed (why this was HIGH, not CRITICAL): the floor is a MINIMUM, not a maximum — an above-floor bundler estimate passes validation verbatim (SDK clamps UP only).

## 4. What the numbers mean for the sponsor budget (Locally verified)

At a 1 gwei fee, the default op's worst-case cost is now (100k call + 100k verification + 20k preVerification + 300k pmVerification + 600k pmPostOp) × 1 gwei = **1,120,000 gwei (0.00112 ether)**, of which the 600k postOp reserve is 0.0006 ether. The settled cost recorded per default op is the actual pre-postOp cost + the reserve: e.g. actual 0.00032 ether → settled 0.00092 ether. See `SECURITY_REMEDIATION.md` (Finding 1) for the accounting design and the invariant (`invariant_settledSpendWithinWorstCasePerOp`): settled spend never exceeds the worst case validation admitted.

## 5. Not measured / not claimed

- **Per-transaction gas limit:** UNMEASURED — needs Atlantic measurement, not local work (`docs/BUNDLER.md` — the chain-spec `transaction_gas_limit` remains unset until measured on Atlantic).
- **Live Atlantic gas costs:** Not measured — all figures are local Foundry measurements on cold storage (conservative upper bound; a second op in the same block would be warmer and cheaper).
- **Safe-mode bundler acceptance of these gas profiles:** Not tested — T13 BLOCKED.
