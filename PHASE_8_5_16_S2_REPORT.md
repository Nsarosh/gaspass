# Phase 8.5.16 — Closer 14, Sergeant 2 Report

**Fresh independent adversarial re-audit of the Phase 8.5.15 fixes (CH-49 / CH-50 / CH-51).**

- **Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (`Phase 8.5.15: fix Closer 13 findings (CH-49/CH-50/CH-51); forge 816/0/2, SDK 142/142`), branch `master`, repo `~/workspace/pharos-gaspass/`. Working tree was clean at audit start except untracked `tests/regression/Phase8516Sergeant1.t.sol` (another sergeant's file, not touched; it was removed by its owner before my final run) and the untracked S1/S3 reports.
- **Auditor:** Sergeant 2 (Closer 14). **READ-ONLY audit.** No contract, test, SDK, script, or document in the repo was modified except this report. No deployment, transaction, PHRS, mainnet, private key, or paid service was used. $0 budget. Nothing was committed.
- **Toolchain:** forge 1.10.1 (`~/.foundry/bin`). Real canonical EntryPoint v0.7.0 bytecode etched from `tests/fixtures/entrypoint-v07-runtime.hex`, codehash pinned `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`.
- **Method:** prior-phase reports were treated as CLAIMS, not proof. I read the code (`GasPassPaymaster.sol`, `GasPassPaymasterLib.sol`, `GasPassRegistry.sol`, `GasStreamController.sol`, deployment scripts) and built my own harnesses. All numbers below are measured live in my tests; nothing is carried from earlier phases except where explicitly marked as a re-run of an existing suite.
- **Harnesses (durable copies):** `~/workspace/8516-backup/s2/Phase8516Sergeant2CH50.t.sol` (19 tests, mock-EntryPoint `GasPassHarness`) and `~/workspace/8516-backup/s2/Phase8516Sergeant2Masking.t.sol` (7 tests, real EntryPoint). Both were run from `tests/regression/` temporarily and **deleted afterwards**; `git status --short` after cleanup shows only the pre-existing untracked S1/S3 reports plus this report.
- **Constants used throughout:** δ (`FUNDING_DELTA`) = 0.001 ether; `FUNDING_HALT_BOUND` (H_halt) = 0.06 ether; `FUNDING_FLOAT_TARGET` (H) = 0.0406286 ether. Standard op shape: 1,170,000 declared gas (100k call + 100k verification + 20k preVerification + 300k pmVerification + 650k pmPostOp).

## Verdicts at a glance

| Item | Verdict |
|---|---|
| (a) CH-50 re-attack (every path) | **VERIFIED FIXED** — all 17 attack paths + 2 positive controls revert or behave as designed; the exact 0.307-ether scenario reverts on the real EntryPoint. One additional defence found (binding-time `ZeroMaxSpendPerTx`) that the fix report did not credit. |
| (b) FG-7 exemption removal — regressions | **NO REGRESSION** — full suite 842 passed / 0 failed / 2 skipped (61 suites) with my 26 audit tests included; 842 − 26 = 816, reproducing the 8.5.15 base claim exactly. Targeted funding / reservation / stream / defender suites all pass. Contract sizes unchanged from the 8.5.15 claims. |
| (c) D-13 / N-CFG-3 promotion | **DO NOT PROMOTE — D-13 stays C, N-CFG-3 stays NP.** The masking interleave (P13-03) is now re-measured on shipped code and its bound holds in the measured form, but the residue-e construction's key step (settling D_live to exactly 0) was NOT achieved in a systematic attempt, so e in the zero-cap state is still unproven. The restated D-13r / P13-01' is sound as a statement but **not adopted** anywhere. Correction: even at e = 0.06 the true max tail is min((e+δ)/2, e−H) = 0.0193714 ether, not S3's 0.0305 — check 10c caps it. |
| (d) C12-05 | **CLOSED (genuinely, for the titled instance)** — zero-cap policy bindable on a pre-funded unit is closed from every direction; the remaining unfunded zero-cap state is sterile (can never gain ledger backing). |
| (e) CH-10 / CH-46 | **CH-10 CLOSED, CH-46 CLOSED** — both supported by re-run evidence on shipped code, including re-measured M2 validation gas (plain 278,846; window 284,416, both under the 300k floor). |

---

## (a) CH-50 re-attack — VERIFIED FIXED

### A. Mock-EntryPoint harness — 19/19 PASS

`Phase8516Sergeant2CH50Test` (`GasPassHarness` / `MockEntryPoint`). Original cap 0.01 ether unless noted. Command: `forge test --match-contract Phase8516Sergeant2CH50Test`.

| # | Path attempted | Result |
|---|---|---|
| A1 | Pre-funded DRAFT zeroing (deposit 1 ether, cap → 0 via `updatePolicy`) | **REVERTS** — `CapRemovedWhileFunded(policyId)` (FG-7 leg (a)) |
| A2 | Unfunded DRAFT zeroing (bind, zero, activate) + legacy `depositToEntryPoint` | **REVERTS** — `FundingGateRejected(id, "maxSpendPerTx-zero")`; deposit stays 0 (leg (b)) |
| A3 | Same + gated `fundPolicy` | **REVERTS** — same `FundingGateRejected`; `_derive` checks the cap FIRST, before any defender/fee rule |
| A4 | Zeroing on ACTIVE policy over live funds | **REVERTS** — `PolicyMustBePausedForLoosening` (cap→0 counts as loosening, blocked before FG-7) |
| A5 | Zeroing on PAUSED policy over live funds | **REVERTS** — `CapRemovedWhileFunded` |
| A6 | Cap LOWERED (not zeroed) 0.01 → 0.001 in DRAFT, then activated/funded | Lowered cap is the live ceiling: 1-gwei op **REVERTS** `MaxSpendPerTxExceeded(0.00117 ether, 0.001 ether)`; 0.5-gwei op validates |
| A7 | Max withdrawal, then zeroing (PAUSED) | Withdrawal floors D_live at H = 0.0406286 ether (D_live = E_p = H); zeroing still **REVERTS** `CapRemovedWhileFunded` — withdrawal can never reach D = 0 |
| A8 | `rebaselineDeposit` under zero-cap + 0.0005 direct deposit | **REVERTS** — `FundingGateRejected`; E_p stays 0 (leg (c)) |
| A9 | `rebaselineDeposit` under NONZERO cap + dust | Succeeds; dust adopted (positive control) |
| A10 | Zero-cap sliver (E_p = 0) + 0.0005 direct deposit + op | **REVERTS** at check 10c — `InsufficientAttributableFloat(0.000468 ether, 0)` |
| A11 | Same + 1 ether direct deposit + op | **REVERTS** at check 2b — `UnaccountedSurplus(-1 ether, δ)` |
| A12 | Combined zeroing (maxSpendPerTx + perUserCap) over funded DRAFT | **REVERTS** — `CapRemovedWhileFunded`, atomic |
| A13 | DRAFT zeroing BEFORE binding on a pre-funded paymaster | **REVERTS** — `CapRemovedWhileFunded` (FG-7 reads the deposit, not the binding) |
| A14 | Second policy on the same paymaster | **REVERTS** — `PaymasterAlreadyBound` at creation |
| A15 | Allowlist remove then re-add while funded | **REVERTS** — `PolicyAllowlistFrozenWhileFunded` |
| A16 | Policy created with maxSpendPerTx = 0, then bind | **REVERTS** — `ZeroMaxSpendPerTx` (binding-time gate) |
| A17 | Reservation + stream on a zero-cap sliver | Create no backing (E_p and D stay 0); op still blocked at 10c |
| P1 | Legitimate DRAFT policy: fund / activate / settle | Works (positive control) |
| P2 | Legitimate rebaseline + withdraw | Works (positive control) |

Harness note (learned the hard way): for direct (pranked) validation calls, pass `maxCost = 0` — no prefund was debited, so SHORT = gap. Passing the real prefund double-counts and trips check 2b's lower side. The real EntryPoint debits the prefund first, then passes it, so SHORT = gap in both cases.

### B. Real-EntryPoint exact reproduction of the 0.307-ether scenario — PASS

`test_8516_A_exactRepro0307` in `Phase8516Sergeant2Masking.t.sol`. Independent re-run with a different shape from S2's 500-gwei version: standard 1.17M-gas op at **262 gwei** → worst-case cost **0.30654 ether** (≈ 0.307) against an original cap of **0.01 ether**. Command: `forge test --match-contract Phase8516Sergeant2MaskingTest --match-test A_exactRepro`.

1. **Fund first, then zero in DRAFT** (paymaster funded 0.5 ether, bootstrap, no policy bound; DRAFT policy cap 0.01): `updatePolicy` zeroing the cap **REVERTS** `CapRemovedWhileFunded(0xe135b438163c07f06263f9c7a911682b41bdc632d00c89620a1db653a7041b6a)`.
2. **Cap intact, the 0.307-ether op**: after `activatePolicy` + `setPolicyAllowed`, the op **REVERTS** — trace-pinned reason `MaxSpendPerTxExceeded(306540000000000000 [0.30654 ether], 10000000000000000 [0.01 ether])`, wrapped in `FailedOpWithRevert(0, "AA33 reverted", …)`. Deposit unchanged at 0.5 ether; `settledSpent` 0.
3. **Bind-then-zero while unfunded, then fund**: second paymaster, policy bound in DRAFT with a nonzero cap, cap zeroed while D = 0 (succeeds), activated, then `depositToEntryPoint(0.5 ether)` **REVERTS** `FundingGateRejected(id2, "maxSpendPerTx-zero")`; deposit 0, `expectedDeposit` 0.

**Additional defence found (not credited in the fix report):** zeroing the cap *before* binding is blocked even earlier — `setPolicyAllowed` itself reverts `ZeroMaxSpendPerTx` on a zero-cap policy (observed in the trace of my first attempt at step 3). So the only ordering that reaches the funding gate is bind-then-zero, and the gate holds there too. The zero-cap bound+ACTIVE state is therefore reachable only via the zero-deposit path, where it can never gain ledger backing (A2/A3/A8 + repro step 3).

**Judgment (a): VERIFIED.** The CH-50 fix (FG-7 maxSpendPerTx leg losing the DRAFT exemption + legacy-funding + rebaseline cap checks) holds on every path I could construct, on both the mock and the real EntryPoint. The exact Closer 13 scenario (0.307 ether against a 0.01 cap) reverts.

---

## (b) FG-7 exemption removal — no regression — VERIFIED

- **Full suite:** `forge test` → **842 passed, 0 failed, 2 skipped (61 suites)**, with my 26 audit tests included. 842 − 26 = **816**, reproducing the 8.5.15 base claim exactly. Confirmed directly on the clean tree (my harness files deleted): **`forge test` → 816 passed, 0 failed, 2 skipped (59 suites)**.
- **S2's 8.5.15 tests (the 8/8 claim):** `Phase8515Sergeant2Test` 7/7 + `Phase8515Sergeant2EntryPointTest` 1/1 = **8/8 PASS**, including `test_8515_CH50_draftCapZeroingOverZeroDepositStillAllowed`, `test_8515_CH50_otherCapDraftZeroingStillExempt`, and `test_8515_CH50_nonzeroCapLegacyFundStillUngated` — the pinned legitimate behaviours the exemption removal must not break.
- **Targeted suites (all PASS, 0 failed):** `Phase8513Sergeant1CH48Test` 8/8 (postOp gas / defender), `Phase8515Sergeant1CH49CH51Test` 3/3 + `Phase8515Sergeant1RealEPTest` 2/2, `MandatoryReservationTest` 23/23, `EntryPointInclusionTest` 25/25, `Phase858ChannelsTest` 16/16, `CrossFeatureTest` 8/8, `GasPassIntegrationTest` 15/15, `U7RealEntryPointTest` 5/5.
- **Contract sizes** (`forge build --sizes`, re-measured by me): paymaster **24,562 B** (margin **14 B** to EIP-170), lib 20,846 B, registry 16,937 B — identical to the 8.5.15 claims (0-byte paymaster delta for the CH-50 fix).
- **Legitimate flows confirmed working by my own tests:** DRAFT policies fund/activate/settle with a nonzero cap (P1), rebaseline + withdraw (P2), lowered (nonzero) caps remain the live ceiling (A6), reservations settle (MandatoryReservation 23/23), stream checkpointing works (C1–C4 setups checkpoint 10 ether accrued and settle from it).

**Judgment (b): NO REGRESSION.** No legitimate flow now reverts.

---

## (c) D-13 / N-CFG-3 promotion path — DO NOT PROMOTE

### C1. The pause primitive, one op, real EntryPoint — the masking mechanism, measured

`test_8516_C1_pausedStreamMakesPostOpRevertAndChargeLandsUnrecorded`. Setup: 10 ether funded, stream (owner = op-sender account) checkpointed to 10 ether accrued, 1-gwei foo op. Stream paused by its owner before `handleOps`. Command: `forge test --match-contract Phase8516Sergeant2MaskingTest --match-test C1_paused`.

- Masked charge landed: **424,904 gwei = 0.000424904 ether** (deposit delta).
- `settledSpent` unchanged (0); registry `getUserSpent` 0; `SHORT_obs` rose by exactly the charge; `E_p` unchanged (10 ether); beneficiary gained exactly the masked charge.
- **Execution effects roll back:** the real EntryPoint runs the op in `innerHandleOp` (a self-call); a reverted postOp reverts that whole inner frame, so `foo()`'s increment is undone even though `foo()` ran (trace: `foo()` returned 1, then postOp reverted `StreamDebitFailed`, then `innerHandleOp` reverted `PostOpReverted`). `handleOps` catches it, emits `UserOperationEvent(success=false)`, and charges the gas. The masked op therefore has **no execution effect — only the unrecorded charge**. The next (normal, unpaused) op settles normally (value 1, SHORT back within band).
- The pause primitive works because validation does **not** check the paused flag: `_streamWiringStatus` checks cancelled / spender / accrued only. This settles the contradictory comments: the paymaster header is right — canonical v0.7.0 calls postOp exactly once and does not retry it; the `cancelStream` doc's "EntryPoint retries postOp once" is wrong on this EntryPoint.

### C1b(i). Cancel BEFORE validation settles from base — the R-1 window does not open this way

`test_8516_C1b_cancelBeforeValidationSettlesFromBase`. Stream cancelled before `handleOps`: the op **settles the full charge from the base ledger — RECORDED**. Measured: charge 648,011 gwei, settled 646,318 gwei (difference 1,693 gas = the EntryPoint's post-postOp overhead, inside the documented 11k-gas reconstruction budget); SHORT within band; `target.value()` 1. The R-1 revert does **not** fire here because `handleOps` re-validates: on-chain validation re-pins the wiring status to `Cancelled`, and postOp skips the stream (contributes 0).

### C1b2. Pinned-Ok context + cancel → postOp reverts (unit-level R-1 primitive)

`test_8516_C1b2_pinnedOkContextThenCancelMakesPostOpRevert`. Direct pranked calls: `validatePaymasterUserOp` (EntryPoint as sender, `maxCost = 0`) pins the context while the stream is ACTIVE, then the stream is cancelled, then `postOp(opSucceeded, context, 300_000 gwei, 1 gwei)` **reverts with the exact error `StreamDebitFailed(streamId, 300_000 gwei)`** (selector matched). This isolates the postOp-level primitive. It does **not** prove an end-to-end `handleOps` interleaving: `handleOps` re-validates (C1b(i)) and the op's own execution cannot cancel (C2(ii) below), so from outside `handleOps` the cancel cannot land between validation and postOp of the same op.

### C2. Non-owner cannot use the primitive; the stream controller is hard-denied as a target

`test_8516_C2_nonOwnerCannotPauseOrCancel` (stream owned by the test contract, op sender a plain user account).

- (i) A non-owner cannot pause the stream: `pauseStream` reverts (`onlyOwner`).
- (ii) An op **cannot target the stream controller at all**: `_isAllowedTarget` hard-denies the stream controller (like the paymaster / registry / EntryPoint) as a call target, so the cancel-via-execution path reverts at **validation** with `FailedOpWithRevert(0, "AA33 reverted", TargetNotAllowed(streamController))` (trace-pinned); the whole `handleOps` reverts, no charge lands, nothing is masked, stream not cancelled. (Side finding: a `handleOps` that reverts at validation consumes no nonce — the whole call rolls back — so the next op must reuse the failed op's nonce.)
- (iii) Positive control: a normal foo op settles fine (`settledSpent` increases, value 1, SHORT within band).

**Adversary model (measured, not assumed):** the masking adversary is the **operator** (stream-controller owner, `GASPASS_OWNER`), who recovers the gas as bundler beneficiary. A mere user-attacker cannot pause/cancel (onlyOwner) and cannot target the stream controller. Direct deposits are permissionless (F-S1-1) and are the masking fuel.

### C3. The interleave, measured on shipped code — P13-03 RE-MEASURED

`test_8516_C3_maskingInterleaveMeasured`. 10 ether funded, price **0.8 gwei** (prefund 0.000936 ether < δ), direct deposit **d = 0.0002 ether** per cycle, cycle 0 op-only then deposit+op per cycle, stream paused during each op. Command: `forge test --match-contract Phase8516Sergeant2MaskingTest --match-test C3_`.

| Measurement | Value |
|---|---|
| Cycles completed / halted at | **476 / 476** |
| Gross masked drain V | **155,305,443,200,000,000 wei = 0.1553054432 ether** |
| Total direct deposits | 95,200,000,000,000,000 wei = 0.0952 ether |
| Net drain V − deposits (= final gap g) | **60,105,443,200,000,000 wei = 0.0601054432 ether** |
| Final `SHORT_obs` | 0.0601054432 ether (= net drain) |
| Beneficiary gain | 0.1553054432 ether (= gross drain) |
| Mean per-op masked charge c | **326,271,939,495,798 wei = 0.000326271939495798 ether** |
| `settledSpent` throughout | 0 (masked ops record nothing) |

**Formula check with MEASURED c:** V_pred = c·H_halt/(c−d) + c = 0.000326271939495798 × 0.06 / 0.000126271939495798 + 0.000326271939495798 = **0.1553592622 ether**. Measured V = 0.1553054432 ≤ V_pred ✓. Net = H_halt + 0.0001054432 (one cycle's overshoot, c−d = 0.0001262719). **Halt reason pinned:** the next op's validation reverts `UnaccountedShortfall(60105443200000000, 60000000000000000)` (exact args matched).

Note: the carried numbers (gross ≤ 0.0603, net ≤ H) were measured on the R1 fixture with a different op shape/price; on shipped code with these parameters the gross reaches 0.1553. The gross bound is **parameter-dependent (the formula)**, not a fixed 0.0603. The **net bound (≈ H_halt) holds** — that is the load-bearing part.

### C4. Residue e: can D_live be settled to exactly 0? — NOT ACHIEVED

`test_8516_C4_residueE_exactZeroAttempt`. The S3 §8.3 construction (fund → masked drain → withdraw/settle to D_live = 0 → zero the cap → activate) hinges on the settle-to-zero step, because `_requirePaymasterDepositZero` requires `deposit == 0` **exactly** (registry:1245) and withdrawal floors at H. Command: `forge test --match-contract Phase8516Sergeant2MaskingTest --match-test C4_`.

- **Phase A (masked drain):** fund 0.1 ether, masked-drain at 1 gwei to V = **50,176,992,000,000,000 wei = 0.050176992 ether** (123 ops). D_live = 0.049823008 ether.
- **Phase B (withdraw):** D_live lands on **H = 40,628,600,000,000,000 wei = 0.0406286 ether exactly**; E_p = V + H. Withdrawal cannot go below H (A7, re-confirmed).
- **Phase C (settle-drain):** 79 foo ops at 1 gwei drain H to a remainder of **1,783,652,000,000,000 wei** (0.001783652 ether). (Loop stops above prefund + one charge, else the next op AA31s with "paymaster deposit too low".)
- **Phase D (fine-tune):** calibrated the settling burn op live (base gas g0 = 514,833; 222 gas/iteration; widened config — first config g0 = 486,833, step 113). Searched the reachable gas set for a divisor of the remainder (an op with gas g and price r/g drains exactly r): **8 attempts, no divisor found** in either configuration; nudges barely moved the remainder.
- **Best remainder: 1,783,651,994,628,895 wei = 0.001783651994628895 ether. Exact zero NOT reached.** FG-7 zeroing still reverts at that remainder (`CapRemovedWhileFunded`, asserted).
- The Phase-E tail branch (zero cap → activate → direct deposit → spend through the zero-cap policy) did not run because its precondition (D_live = 0) was not met.

### Judgment on the D-13r / P13-01' proposal

- **Is the restatement sound?** As a statement, yes: D-13r (`X_rev ≤ H_halt + (e + δ)/2`, or `H_halt + δ/2` if e is proven negligible) is coherent, and P13-01' (tail charge ≤ (e + δ)/2) is the matching operational precondition. My C3 measurement supplies the previously missing P13-03 piece **for the interleave bound itself** (net ≤ H_halt + one cycle).
- **Is it adopted in code?** **No.** No code or ledger change adopts D-13r or P13-01' — `validate()` / `activatePolicy` still have no zero-cap check (verified by code read), and the 8.5.15 ledger states the restatement "do[es] not exist"; the 8.5.16 S3 report likewise records "restated P13-01' still missing".
- **Does the evidence support promotion?** **No.** Promotion needs e bounded **in the zero-cap state**. C4 shows the construction step that puts e there (settling D_live to exactly 0) was not achieved in a systematic attempt (16 divisor searches across two gas configurations + nudges). The residue is therefore **still unproven — neither demonstrated reachable nor proven negligible**. A narrowed gap is not a proof.
- **Correction to S3 §8.3:** even if e = 0.06 were reached, check 10c caps the tail at e − H as well as (e + δ)/2, so the true max tail is **min((e + δ)/2, e − H) = 0.0193714 ether** for e = 0.06 — not S3's 0.0305. (Verified by code read: `worstCaseCost` must fit `E_p − R − H`.)
- **Pause vs cancel asymmetry (new):** the end-to-end masking primitive on shipped code is **pause** (validation does not check paused; C1). The **cancel** variant needs the cancel to land between on-chain validation and postOp of the same op, which `handleOps` does not permit from outside (re-validation + target denylist); its only in-tx path would be an allowlisted helper contract — a sponsor-trust-boundary decision, not an operator timing window.

**Judgment (c): D-13 stays C, N-CFG-3 stays NP. Do not promote either.** The interleave re-measurement (P13-03) is now done and its bound holds in measured form, but the promotion path still needs (i) a residue bound in the zero-cap state (C4 did not supply it) and (ii) adoption of the restated row — neither exists.

---

## (d) C12-05 — CLOSED (genuinely, for the titled instance)

**What C12-05 was:** "Zero-cap policy bindable on a pre-funded unit — CH-10 MISCLASSIFIED (Medium)". Binding-time instance fixed in 8.5.13 (`ZeroMaxSpendPerTx` at `setPolicyAllowed`); Closer 13 re-opened it (D→P) because the DRAFT-update leg reached the same end state (a DRAFT policy zeroed, then activated/bound/funded, spending 0.307 ether).

**What closed it (8.5.15, re-verified by me):** all three legs, both directions —
- **Binding leg:** A16 (policy created with cap 0 cannot bind — `ZeroMaxSpendPerTx`) + the new finding that zero-before-bind is blocked at `setPolicyAllowed` itself.
- **DRAFT-update leg:** A1 (pre-funded → `CapRemovedWhileFunded`) and A2/A3 (unfunded-but-unfundable → `FundingGateRejected`), re-run on the real EntryPoint in the A-repro (steps 1 and 3).
- **Funding legs:** legacy (A2), gated (A3), rebaseline (A8) — all reject a zero-cap policy.
- **Withdrawal cannot open it:** A7 — withdrawal floors at H, never 0, so FG-7's `deposit == 0` check can never be satisfied from a funded unit.

**Complete or partial?** Complete for the titled instance: a zero-cap policy **cannot be bound on a pre-funded unit** by any path I could construct. The residual is a different, sterile state: a bound+ACTIVE+zero-cap policy remains reachable via the **zero-deposit** path (bind nonzero → zero while D = 0 → activate), where it can never gain ledger backing (every funding entry point rejects it) and where check 10c blocks ops when E_p = 0 (A10). That residual belongs to CH-10 / D-13 scope, not to C12-05's title.

**Judgment (d): C12-05 CLOSED.**

---

## (e) CH-10 / CH-46 cross-check — both genuinely CLOSED

- **CH-10 CLOSED.** Not closed-by-assumption: every path to a *funded* zero-cap policy reverts on shipped code — binding gate (A16 + the zero-before-bind finding), FG-7 DRAFT-update leg both directions (A1, A2/A3, A-repro steps 1+3 on the real EntryPoint), legacy/gated/rebaseline funding gates (A2/A3/A8), and the withdrawal floor (A7) blocking the D = 0 precondition. The only reachable zero-cap state is the unfunded one, which is sterile.
- **CH-46 CLOSED (validation path).** Closer 13 demoted it to PARTIAL because CH-49 was the missed validation-path site; the CH-49 one-line stipend (`GasPassPaymaster.sol:3241`) closes it. Re-verified by re-running the CH-49/CH-51 suites on shipped code: `Phase8515Sergeant1CH49CH51Test` 3/3 + `Phase8515Sergeant1RealEPTest` 2/2, including the re-measured M2 validation gas — **plain 278,846; window 284,416** (both under the 300k floor, exactly the 8.5.15 claimed numbers) — and CH-49 burn M2 382,459 / 382,468 (bounded by the stipend). The full suite (842/0/2) passes with these tests included.

**Judgment (e): both genuinely CLOSED on shipped code.**

---

## Remaining risks (in my scope)

1. **R-23 pause-drain is Critical and OPEN** (out of my scope, but adjacent): the pause primitive I verified in C1 **is** the masking primitive — an operator-owned stream, paused before inclusion, makes postOp revert and the charge land unrecorded. C3 bounds the net drain at ≈ H_halt per interleave cycle, but the operator can repeat the interleave after the sponsor re-funds; the bound is per funding episode, not per sponsor lifetime. No on-chain fix exists in this phase.
2. **Exact-zero is not proven impossible.** C4's systematic attempt (16 divisor searches, two gas configurations, nudges) failed, but a longer search — wider gas set, more op shapes, a price-descent ladder — might find an exact hit. If it does, the D-13 tail (≤ 0.0193714 ether at e = 0.06, per the check-10c correction) becomes reachable and D-13r promotion would need re-examination. This is the single open term for D-13.
3. **Paymaster size margin is 14 B** (24,562 / 24,576). Any future change to the paymaster risks an EIP-170 breach; the 8.5.15 fix itself cost 0 bytes only because it reused existing checks.
4. **PostOp thinnest margin (877 gas, burning-defender 649,123 vs the 650k floor) is carried, not re-measured by me.** The CH-48 suite passes (8/8), but I did not independently re-measure the burning-defender postOp gas in this session.
5. **F-S1-1 direct deposits remain the masking fuel** (permissionless; sub-δ deposits pass check 2b). C3's interleave depends on them. This is an accepted residual under option (a) fail-closed (a DEFAULT under "Sob pass kor", not an explicit user choice — unchanged by this audit).
6. **Cancel-via-helper-contract:** the in-`handleOps` cancel path is blocked by the target denylist, but an *allowlisted* helper contract calling `cancelStream` would open it — that is a sponsor-trust-boundary decision (what the sponsor allowlists), not a code defect. Worth a note in the allowlist review, not a finding against this phase.

## Appendix — reproduction commands

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/pharos-gaspass
git rev-parse HEAD  # 9bc8e975d5de0019f3cb8b3e0ff67594073ae61b
# CH-50 attacks (mock EntryPoint):
forge test --match-contract Phase8516Sergeant2CH50Test
# Masking + 0.307 repro (real EntryPoint v0.7.0, codehash pinned):
forge test --match-contract Phase8516Sergeant2MaskingTest
forge test --match-contract Phase8516Sergeant2MaskingTest --match-test C3_
forge test --match-contract Phase8516Sergeant2MaskingTest --match-test C4_
# Targeted pinned suites:
forge test --match-contract "Phase8515Sergeant2Test|Phase8515Sergeant2EntryPointTest|Phase8513Sergeant1CH48Test|Phase8515Sergeant1CH49CH51Test|Phase8515Sergeant1RealEPTest|MandatoryReservationTest|EntryPointInclusionTest"
# Full suite + sizes:
forge test
forge build --sizes
```

Harness sources: `~/workspace/8516-backup/s2/Phase8516Sergeant2CH50.t.sol`, `~/workspace/8516-backup/s2/Phase8516Sergeant2Masking.t.sol`. To re-run, copy either file to `tests/regression/` and run the matching `forge test` command above, then delete it and check `git status --short` is clean.
