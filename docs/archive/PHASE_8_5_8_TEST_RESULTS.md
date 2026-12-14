# Phase 8.5.8 — Test Results

**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`. **Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, $0.
**Toolchain:** Foundry 1.10.1 (`~/.foundry/bin/`), solc 0.8.24, optimizer 200. Fuzz runs 256 unless stated.
**Logs (durable):** `~/workspace/858-backup/` — `forge-full-858-final.log` (coordinator final run), `sdk-vitest-anvil.log`, `contract-sizes-858-final.txt`, sergeant drafts (S1_OE1.md, S2_U7.md, S3_B29.md), `s3-harnesses/`, `s2-check-tree/`.

## 1. Foundry — full suite (coordinator-verified)

| Run | Command | Result |
|---|---|---|
| Baseline (before any implementation, HEAD `f776954`) | `forge test --fuzz-runs 256` | **601 passed, 0 failed, 2 skipped (603 total), 34 suites** |
| Final (coordinator, 2026-12-08 ~05:53 Dhaka) | `forge test --fuzz-runs 256` | **708 passed, 0 failed, 2 skipped (710 total), 42 suites, exit 0** — log `forge-full-858-final.log` |
| Final (Sergeant 2, shared tree, ~05:41 Dhaka) | `forge test` | 708 passed, 0 failed, 2 skipped (710 total), 42 suites, exit 0 — log `s2-full-shared-4.log` |

Suite grew 603 → 710 tests (+107). **105 new tests in 8 new files, all passing** (see §2). The 2 skipped tests are the baseline skips (unchanged).

### Interim progression (shared tree, explains the mid-phase failure counts)

98 failures (Sergeant 1 / Sergeant 3 runs, before the 1:1 fallout sweep) → 78 (after the prefund + LOW-7 fixes and concurrent fixes) → 1 (`test_CH27_reservationPaymasterRepointTransfersSettle`, the settle-gate conflict) → **0** (Sergeant 2's fallout sweep + two-leg settle gate). The 98 interim failures were dominated by `PaymasterAlreadyBound` (78 — Sergeant 2's F-U7-3 1:1 enforcement vs pre-existing multi-policy tests, migrated to fresh per-policy units), 15 "next call did not revert as expected" (stream-cancel postOp tests — Sergeant 2's harness `postOpAsEntryPoint` view call consuming `vm.expectRevert`, fixed via `vm.load` at slot 13), 3 `UnaccountedSurplus` (mock prefund discipline), 1 stale `MockPartialReservation`, 1 `withdrawStake` custody receiver. **No regressions attributable to Sergeant 1's paymaster changes were found in the final run** (13 failures fixed by Sergeant 1 earlier in the phase did not regress).

## 2. New tests (105, all passing)

| File | Sergeant | Tests | Result |
|---|---|---|---|
| `tests/regression/Phase858Sergeant1.t.sol` | S1 (O-E1) | 10 | 10/10 PASS (`forge test --match-contract Phase858Sergeant1Test --fuzz-runs 256`) |
| `tests/security/U7FundingLedger.t.sol` | S2 (U-7) | 21 | 21/21 PASS |
| `tests/integration/U7RealEntryPoint.t.sol` | S2 (U-7) | 5 | 5/5 PASS (real etched EntryPoint v0.7.0, codehash pinned) |
| `tests/regression/Phase858ConfigGate.t.sol` | S3 (B-CONFIGURE) | 34 | 34/34 PASS |
| `tests/regression/Phase858TN1.t.sol` | S3 (T-N1) | 9 | 9/9 PASS (two full Option B units) |
| `tests/regression/Phase858Channels.t.sol` | S3 (channels) | 16 | 16/16 PASS (CH-1–CH-41 + N1–N6/N8/N15 deltas) |
| `tests/regression/Phase858TN10.t.sol` | S3 (T-N10 rebuilt) | 6 | 6/6 PASS (real canonical EntryPoint v0.7.0) |
| `tests/regression/Phase858TN5b.t.sol` | S3 (T-N5b rebuilt) | 4 | 4/4 PASS |
| **Total** | | **105** | **105/105 PASS** |

What the new tests assert (all meaningful state/balance invariants, not revert-only):
- **S1:** per-op drift ≤ 11,000 gas and cumulative |SHORT_obs| ≤ 11,000 gwei over 5 settled ops; same bound for 300k-call and stream-backed ops; reverted-`postOp` gap is exactly the charge (victim 388,434 gwei, 0 `SpendSettled`, exactly 1 `PostOpRevertReason`, no retry); cross-bundle halt at 0.0638 ether > H_halt with recovery; same-bundle prefund counting aborts at the 3rd op (`UnaccountedShortfall(0.117 ether, 0.06 ether)`); withdrawal does not false-halt; +5 ether direct deposit trips the LOWER side, in-band +0.0005 ether is adopted by rebaseline; legacy context skips the `settledSpent` write.
- **S2:** direct `depositTo` accounting; 25 × 0.0004 ether dust-splitting; reconcile without R == 0; masking bound (gross ≤ ~0.0603 ether, net ≤ H); all funding/withdrawal transitions; shared-deposit double-count; GATE-HOT inflation by exactly X; masker recovery closed by structural custody; harness slot-13 guard test.
- **S3:** funding-gate derivation (WORST/W′/H/C_p/T_p measured); FG-7 generalised cap removal; T-N1 two-unit isolation (N1/N2 demonstrated); channel matrix incl. CH-32 falsification (100 ether fabricated `recordSpend` halts every policy); TN10 re-entrancy (exactly 1 ether once, cross-function revert); TN5b no-op (rebind removed).

Targeted suites green at the end (Sergeant 2): U7 27, GasPassPaymaster 56, GasPassRegistry 46, SelfDefendingController 34, SponsorshipReservation 34, MandatoryReservation 23, Phase85Sergeant3 23, AttackArena 10, RemediationAdversarial 17, GasPassIntegration 15, GasProfilesPhase84 13, GasProfiles 8, CrossFeature 8, RemediationPostOpGas 14, Phase84FollowUpFixes 8, ReservationRace 9, ERC7562Remediation 28.

## 3. SDK vitest — REGRESSION (F-858-1)

| Run | Command | Result |
|---|---|---|
| Without anvil | `cd sdk && npm test` | Test Files **7 failed** \| 4 passed (11); Tests 82 passed, 60 skipped (142) — failures are RPC connection errors to `http://127.0.0.1:8545` (no anvil running) |
| With anvil running (coordinator) | `anvil --port 8545` then `cd sdk && npm test` | Test Files **7 failed** \| 4 passed (11); Tests 82 passed, 60 skipped (142) — failures are `EVM error CreateContractSizeLimit` on deployment — log `sdk-vitest-anvil.log` |

Failed files (identical in both runs): `test/inspection.test.ts`, `test/mandatory-reservation.test.ts`, `test/phase85-sergeant3.test.ts`, `test/postop-accounting.test.ts`, `test/reservation.test.ts`, `test/sponsored-call.test.ts`, `test/stream-checkpoint.test.ts`. All 7 are the anvil-deployment tests (`deployLocalSystem` in `examples/local-deploy.js` deploys the full local system, including the paymaster, via CREATE).

**Root cause (coordinator-measured):** `GasPassPaymaster` runtime bytecode is **33,693 bytes**, exceeding the EIP-170 limit of **24,576 bytes by 9,117 bytes**. At HEAD `63899ca` it was **24,151 bytes (margin +425)**. The 8.5.8 additions (+1,380 source lines, 2,514 → 3,894) pushed it over. The SDK unit tests (82 passed) are unaffected; only the deployment-dependent files fail. At Phase 8.5.1 the SDK suite was 142/142 — this is a NEW regression introduced by 8.5.8. See FIX_REPORT §2.2 (F-858-1).

## 4. SDK typecheck + dashboard typecheck — CLEAN

| Check | Command | Result |
|---|---|---|
| SDK typecheck | `cd sdk && npm run typecheck` (`tsc -p tsconfig.json --noEmit`) | **Clean, exit 0** |
| Dashboard typecheck | `cd app && npm run typecheck` (`tsc -p tsconfig.json --noEmit`) | **Clean, exit 0** |

Note: neither the SDK nor the dashboard source was changed in this phase. The SDK's generated ABIs are now stale relative to the new contracts (new functions/errors, deleted `setTokenPolicy`, per-token pause) — regenerating them (`npm run generate:abis`) is required before any SDK use of the new interfaces, and was NOT done in this phase (8.5.6 change 22: SDK no change).

## 5. Contract sizes (coordinator-measured, `forge build --sizes`)

| Contract | Runtime size (bytes) | Runtime margin vs 24,576 |
|---|---|---|
| GasPassPaymaster | **33,693** | **−9,117 (OVER)** |
| GasPassRegistry | 19,183 | +5,393 |
| GasPassNFT | 7,716 | +16,860 |
| SponsorshipPolicy | (see log) | — |
| SponsorshipReservation | 11,064 | +13,512 |
| GasStreamController | 5,692 | +18,884 |
| SelfDefendingController | 9,721 | +14,855 |
| TrustRegistry | 6,253 | +18,323 |

At HEAD `63899ca` (verified in a temporary worktree, since removed): GasPassPaymaster 24,151 (margin +425), GasPassRegistry 17,950, GasPassNFT 7,921. Only the paymaster is over the limit. Full output: `~/workspace/858-backup/contract-sizes-858-final.txt`.

## 6. Gas re-measurements on the fixed tree (8.5.6 numbers do NOT transfer)

Measured by Sergeant 2 (Method A, `GasProfilesPhase84Test`, fresh-unit measurements) and Sergeant 1 (drift calibration):

| Path | Measured (gas) | Floor | Headroom |
|---|---|---|---|
| Validate worst-case valid path (entitlement + stream split + reservation + 2-call batch) | 295,431 | 300,000 | **1.5% (4,569) — FLAG** |
| Validate normal (base-only) | 227,774 | 300,000 | pass |
| Validate NFT entitlement / expired entitlement | 237,755 / 237,771 | 300,000 | pass |
| Validate reservation base-only / with-stream | 230,266 / 275,590 | 300,000 | pass |
| PostOp worst-case opReverted (**binding**) | 626,208 | 650,000 | **3.7% (23,792)** |
| PostOp worst-case valid path | 596,363 | 650,000 | pass |
| PostOp revoke-tripwire / settle-revert | 603,786 / 511,966 | 650,000 | pass |
| PostOp success (base-only) | 418,509 | 650,000 | pass |
| PostOp cancelled-stream revert | 93,641 / 87,140 | 650,000 | pass |

**700k floor RETAINED (not lowered).** No floor was changed by any sergeant. The 8.5.6 binding postOp figure (431,206, pinned contracts) does NOT apply to this tree.

**Drift calibration (Sergeant 1, fixed tree):** `OE1_POST_OP_TAIL_GAS` 7,000 → 16,000; steady-state reconstruction error 8,983 → **883 gas/op**; first-op error 10,675 → 2,575 gas; cumulative SHORT_obs after 5 ops 19,658 → **6,107 gwei** (budget 11,000). 19B control reproduced inside the drift tests (S=994,431 vs A=725,345; 19B solve ≈ 39,932 preOp overhead). A standalone 19B/FRAME re-measurement was NOT re-executed in this phase — the 8.5.6 reconciled FRAME (constant 6,569 cold = warm; ≤5,000 bound REFUTED) stands as the last full measurement.

## 7. What was NOT run / limitations

- **No live / Atlantic tests** (prohibited — local only). No deployment, no bundler, no T13.
- **No standalone 19B/FRAME re-measurement** on the fixed tree (see §6).
- **SDK anvil tests cannot pass** until F-858-1 is resolved (paymaster size).
- **Mock fidelity limits (Sergeant 2, §1.1):** the mock delta-debit makes mock SHORT_obs 0 by construction — mock flows verify check logic but cannot detect ledger/D divergence; only the real-EntryPoint tests measure reconstruction accuracy.
- **Calibration is account-specific** (Mock4337Account); re-calibration required for any other account implementation.
