# Phase 8.5.5 — O-E1 Evidence and Result

**Finding ID:** O-E1 (PROOF_OBLIGATIONS.md D-12 / G-10 — the same underlying item, counted twice)
**Phase:** 8.5.5, Sergeant 1 (coordinator synthesis of `/tmp/855-drafts/S1_OE1.md`, 595 lines).
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e6c549d` (re-audit commit; `contracts/`, `tests/`, `scripts/`, `sdk/` byte-identical to `425d262`).
**Mode:** Remediation + reproducible testing ONLY. No repo file modified. All harnesses disposable (`/tmp/855-oe1/`, `~/workspace/854-reaudit-backup/harness/`). No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**EntryPoint source inspected:** canonical eth-infinitism/account-abstraction v0.7.0, cross-checked against the repo's etched bytecode fixture (`tests/fixtures/entrypoint-v07-runtime.hex`, codehash `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`). Foundry 1.10.1.

## Verdict

# O-E1: NOT PROVEN

The trigger **class** is demonstrated twice independently in real `handleOps` with trace + deposit delta (re-audit probe 2/2 PASS, verified by re-running; Sergeant 1 independent probe 13/13 PASS with a different construction; Sergeant 3 R-1/R-2 pause trigger, 9-test suite). But the trigger is **owner-gated and unreachable by the design's adversary (A1, authorised sponsored user) in the default deployment**, and no A1-reachable trigger was found after hunting every candidate class (re-audit T-1–T-11 plus S1 T-12–T-15). VERDICT.md §4 closer (a) is therefore satisfied only in the narrow sense ("a trigger exists"), **not** in the threat-model sense ("the mechanism engages against its adversary"). The honest path is closer (b): restate the float rule and frame B-DRAIN v2 explicitly as defence-in-depth. B-DRAIN v2 as *delivered* is additionally **not implementable as specified** (S1-N2). §9 of the S1 draft gives a redesign that *can* work (stateless validation-time gap check + net-since-reset `N_p` + re-baselining `resetCap()`), proven to engage in a disposable prototype against the real EntryPoint — which proves the redesign, not the delivered design.

Why not REFUTED: the event class is real (demonstrated, with exact deposit deltas, in three independent harnesses); what fails is A1-reachability, and non-existence cannot be proven for v2 `postOp` code that does not exist yet. Why not PROVEN: a trigger that only the operator can pull is not an integration proof for a mechanism whose stated adversary is A1.

## 1. Original failure condition

PHASE_8_5_4_VERDICT.md §1, item 1 (P0-1): *"No reachable real-`handleOps` `postOp`-revert trigger has been demonstrated. The unit-level bound proof is complete (ACCOUNTING_MODEL §2.4); the integration proof — that the mechanism engages in a real bundle — is NOT PROVEN. The stream-spender revocation is caught at validation, not `postOp`; deposit delta 0."* PROOF_OBLIGATIONS.md D-12/G-10: claim *"A reachable real-`handleOps` `postOp`-revert trigger exists"*, status NOT PROVEN. VERDICT.md §4 closer (a) demands *"a demonstrated reachable real-`handleOps` `postOp`-revert trigger (with a trace and a deposit delta)"*, or closer (b), a restatement of the float rule that does not claim a demonstrated loss.

## 2. Threat model

| Adversary | Who | What they control |
|---|---|---|
| **A1** | Authorised sponsored user (B-DRAIN adversary in ATTACK_TRACES A1–A3) | Their own UserOps: callData to allowlisted targets, gas limits (floored), paymasterData (policyId). Cannot call owner-only functions, cannot call protected targets. |
| **A4** | Policy sponsor | Funds the policy; withdrawals go to them (custody-bound). Compromise is a shared-operator trust assumption, not a B-DRAIN hole. |
| **A5** | Operator / admin (deployer, stream-controller owner, paymaster owner) | Stream lifecycle, paymaster/defender/registry wiring, funding. Owner compromise already owns every other control. |

B-DRAIN v2 defends the shared EntryPoint deposit against **A1** causing unrecorded charges via reverted `postOp`s. A trigger that requires A5 is not a trigger against A1.

## 3. Exact root cause of the gap (why no trigger had been demonstrated)

Three independent closures, each verified against source and by test:

1. **Re-validation closes the off-chain window.** `handleOps` validates ALL ops (loop 1) then executes ALL ops (loop 2) in a single transaction (`EntryPoint.sol:174-208`). A stream cancelled between bundler simulation and inclusion is re-validated fresh inside `handleOps`: `_boundStreamId` (`GasPassPaymaster.sol:2432-2442`) returns `bytes32(0)` for a cancelled stream, so `postOp` settles base-only (repo test `test_t4ext_streamCancelledSettlesBaseOnly`). If the base quota does not cover the op, validation rejects it (`InsufficientQuota`). There is no validation→inclusion gap inside one `handleOps` call.
2. **Protected targets close the in-bundle window for the real paymaster.** `_isAllowedTarget` hard-denies four targets for **every** policy regardless of the allowlist: the paymaster itself, the registry, the EntryPoint, and the **stream controller**. A sponsored UserOp can therefore never call `cancelStream` / `pauseStream` / `setSpender` / `createStream`. Sergeant 1's first trigger attempt failed exactly here (`TargetNotAllowed`, selector `0xe356c1d3`).
3. **The stream debit is clamped, and every other `postOp` path is guarded.** `_debitStream` (`GasPassPaymaster.sol:2017-2061`) sets `streamPortion = min(settledCost, streamAvailable)`, so draining a stream by concurrent spending can never make `spendFromStream` revert. Every other external call in `postOp` is `try/catch`'d. The **only** unguarded revert paths in `postOp` are inside `_debitStream`: controller missing/codeless (owner configuration), stream cancelled/paused (owner action), `StreamNotFound` (no delete function exists; or a foreign controller — owner configuration), `spendFromStream` reverting (paused/cancelled — owner action). All owner-gated or impossible for A1.

## 4. Ground truth: the real EntryPoint execution path (canonical v0.7.0)

All line numbers are `account-abstraction-0.7.0/contracts/core/EntryPoint.sol` unless noted.

| Step | Location | Behaviour (verified by reading + by test) |
|---|---|---|
| Prefund debited **before** paymaster validation | `_validatePaymasterPrepayment` L520-556 | `paymasterInfo.deposit -= requiredPreFund`, then `validatePaymasterUserOp(..., requiredPreFund)`. At op `i`'s validation, `A_p` already reflects prefunds of ops `1..i` including op `i`'s own, and `maxCost == prefund_current` exactly. |
| Validation loop precedes execution loop; a failed validation aborts the whole bundle | `handleOps` L174-208 | No try/catch around `_validatePrepayment`. A `DrainHalt` (or any validation) revert at op `i` reverts the entire `handleOps` call — nothing executes, nothing is charged. Verified: prototype aborts a 2-op bundle at op index 1. |
| Execution + postOp run inside one external sub-call | `_executeUserOp` L76-152 → `this.innerHandleOp` L103-117 | `innerHandleOp` (L314-362) executes the account call; a revert only flips `mode` to `opReverted`, it does **not** revert `innerHandleOp`; then calls `_postExecution(mode, ...)` (L358). |
| postOp is tried **once**, gas-limited | `_postExecution` L685-752, esp. L704-711 | `if (mode != postOpReverted) { try postOp{gas: pmPostOpGasLimit}(...) {} catch { revert PostOpReverted(reason); } }`. On revert, `PostOpReverted` is an **error** (`IEntryPoint.sol:126`), not an event. |
| **No postOp retry exists** | L704 guard | In `postOpReverted` mode the `postOp` call is **skipped entirely**. `postOp` is invoked at most once per op, never in `postOpReverted` mode. Proved empirically by the probe in §7. |
| Revert handling in the outer frame | `_executeUserOp` L118-152 | On `innerHandleOp` revert (other than the two 32-byte markers `INNER_OUT_OF_GAS` / `INNER_REVERT_LOW_PREFUND`), emits `PostOpRevertReason(userOpHash, sender, nonce, returnData)` (**this is the event** monitoring must watch — `IEntryPoint.sol:74-79`), then calls `_postExecution(postOpReverted, ...)` in the `handleOps` frame, which charges `min(actualGasCost, prefund)` (L733-740), refunds the remainder, and emits `UserOperationEvent(..., success=false, ...)` (L746). |
| What persists / what rolls back | — | **Persists** (outer `handleOps` frame): the deposit debit (`actualGasCost`, capped at prefund), the `PostOpRevertReason` event, the `UserOperationEvent(success=false)`. **Rolls back** (the reverted `innerHandleOp` frame): the account's execution effects AND every `postOp` write — the `settled[userOpHash]` mark, registry `recordSpend`, stream debit, defender records, `SpendSettled` event. Verified: `settled[hash]==false` and zero `SpendSettled` after a reverting `postOp` in all harnesses. |
| Charge cap | L733-740, L127-133 | Per-op charge ≤ prefund, always. `INNER_REVERT_LOW_PREFUND` is **unreachable on this binary** (re-audit T-9, proved: `pmPostOpGasLimit ≥ 650k` vs max postOp try `431k`). |
| `validatePaymasterUserOp` is `view` | `GasPassPaymaster.sol:1261` | It cannot write storage. Any B-DRAIN check placed there can only **revert** (read-only halt) — it can never set a persistent halt flag. Load-bearing for §9. |

## 5. The demonstrated trigger (trigger class — PROVEN as an event class)

### 5a. Re-audit probe (cited, verified by re-running — not fresh work)

- **Source:** `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol` (`test_oe1_midflight_cancel_reverts_postop` + control), preserved from ephemeral `/tmp/s854-reaudit/`; re-audit `PHASE_8_5_4_REAUDIT.md` §2.2.
- **Construction:** stream controller owned by a 4337 account; op1 (**no paymaster** — the account pays its own prefund) executes `cancelStream(streamId)`; op2 (paymaster-backed, same account, nonce 1) was validated in loop 1 **before** the cancel and executes in loop 2 after it.
- **Verification command:** `cd ~/workspace/854-reaudit-backup/harness && forge test --match-test test_oe1 -vv`
- **Verification output (reproduced exactly):** `test_oe1_control_cancel_before_bundle_is_base_only()` PASS (op2 success 1, `SpendSettled` 1); `test_oe1_midflight_cancel_reverts_postop()` PASS (op1 success 1, op2 success 0, op2 `actualGasCost` 418,674 gwei == paymaster deposit delta, `SpendSettled` 0, `PostOpRevertReason` 1). Suite: 2 passed, 0 failed.
- **Control:** cancel in a separate tx first → validation pins `streamId=0` (base-only), op succeeds, `SpendSettled` emitted — proving the **window** (validation→execution inside one `handleOps`) is the trigger, not the cancel itself. Same class, not separately probed: mid-flight stream **pause** (`spendFromStream` reverts `StreamIsPaused`) and mid-flight `setSpender(paymaster,false)` (owner-only).

### 5b. Sergeant 1 independent reproduction (different construction, same class)

- **Harness:** `/tmp/855-oe1/` (`test/OE1.t.sol`, `src/`), real EntryPoint bytecode etched from the repo fixture, real `GasPassPaymaster` + `GasStreamController`. Cancel op sponsored by a disposable permissive paymaster (real paymaster refuses to sponsor a stream-controller call for any policy).
- **Command:** `cd /tmp/855-oe1 && forge test` → **13/13 PASS** (coordinator independently re-ran: 13 passed, 0 failed).
- **Measured (`test_oe1_sameBundleCancelTrigger`):** bundle `[cancelOp, victimOp]`; victim `UserOperationEvent success=false`; `PostOpRevertReason` emitted; `SpendSettled` absent; `settled[victimHash]==false`; registry spend unchanged; stream spent 0; victim execution rolled back (`target.value()==0`); **deposit delta == victim `actualGasCost` == 394,920 gwei**, prefund 1,170,000 gwei.
- **Ordering control** (`test_oe1_orderingMatters`): bundle `[victimOp, cancelOp]` → victim settles, cancel executes afterwards. Ordering determines the outcome.
- **Repeated failing ops** (`test_oe1_repeatedFailingOps`): `[cancelOp, v(nonce 0), v(nonce 1), v(nonce 2)]` → all three victims fail, zero `SpendSettled`, zero recorded spend; **total unrecorded drain 902,506 gwei** ≤ Σ prefunds 3,510,000 gwei. Without a validation-time check the same-bundle drain is bounded only by Σ prefunds (≤ N × maxSpendPerTx), not by `H_halt`.

### 5c. Sergeant 3 independent trigger (pause, same class)

- **Harness:** `/tmp/855-s3-work/repo/tests/integration/S3_B29_Empirical.t.sol`, R-1/R-2 (9-test suite, all PASS; coordinator independently re-ran: 9 passed, 0 failed).
- **R-1** (`test_s3_oe1_pauseStream_postOpViaRealHandleOps`): stream paused between simulation and inclusion, base exhausted; deposit 10 → 9.999593517 ether, **delta 406,483 gwei**; userSpent Δ 0; policySpent Δ 0; totalSpent Δ 0; defender total Δ 0; stream spent Δ 0. Trace: single `postOp` call → `StreamIsPaused` → `StreamDebitFailed(streamId, 936,021 gwei)` → `innerHandleOp` reverts `PostOpReverted` → beneficiary paid exactly 406,483 gwei.
- **R-2** (`test_s3_oe1_pauseStream_baseCoveredStillReverts`): same with base quota covering the op; **deposit delta 406,679 gwei**; all ledgers Δ 0 — base coverage is irrelevant.

### 5d. Reachability — the decisive qualification (NOT PROVEN for A1)

The trigger requires **all three** of: (1) the stream controller's owner is a UserOp sender (a 4337 account) in the same bundle; (2) that op executes **before** the victim op (bundler ordering); (3) the victim op validated **before** the cancel (automatic — loop 1 precedes loop 2). In the **default deployment this is unreachable**: `DeployGasPass.s.sol:200` + `:278` make the stream owner the deployer/admin address (EOA or timelock contract), which cannot submit a UserOp. The A1 adversary can never be the owner. Additionally, even an owner-account **cannot** stage the cancel through the production paymaster at all: the stream controller is a hard-denied target, so the cancel op would need a second, permissive paymaster or no paymaster, neither of which exists in the production configuration.

## 6. Candidate-class enumeration (what was hunted, what is closed)

Re-audit S1.md §2.2 (T-1–T-11), each verified or reproduced; Sergeant 1 additions marked [S1-855].

| # | Candidate | Result |
|---|---|---|
| T-1 | Stream-spender revocation caught at validation | Dead end (deposit delta 0; `_streamWiringStatus` returns `SpenderNotAuthorized` → validation reverts). |
| T-2 | Stream cancelled **before** validation | Dead end by design: `_boundStreamId` returns `bytes32(0)` → base-only settlement. Control probe confirms. |
| T-3 | **Stream cancelled mid-flight** | **DEMONSTRATED** (§5). Owner-gated. |
| T-4 | Mid-flight stream **pause** | Same class as T-3 (demonstrated by S3 R-1/R-2). Owner-only. |
| T-5 | Mid-flight `setSpender(paymaster,false)` | Same class (not separately probed). Owner-only. |
| T-6 | `_decodeContext` revert | Impossible: context is built by `validatePaymasterUserOp` itself (always 160 bytes); no attacker influence on context bytes. |
| T-7 | Out-of-gas inside `postOp` | Not reachable on this binary: floor `pmPostOpGasLimit ≥ 650,000` vs largest observed real-`handleOps` postOp try frame 431,206; margin ≥ 219k gas. Heaviest constructible path settles at exactly the 650k floor (`actualGas` 707,291 gas total). A 600k declaration is rejected at validation (`PmPostOpGasTooLow`). |
| T-8 | Arithmetic overflow in `postOp` | Not reachable: `actualGasCost ≤ prefund`, reserve bounded by validation checks 8 + prefund cap; EntryPoint requires all gas values ≤ `uint120` (AA94). |
| T-9 | `INNER_REVERT_LOW_PREFUND` (charge == prefund, no `postOp`) | **Unreachable on this binary** (re-audit, proved). A postOp that burns its whole 650k limit still charges only its `actualGasCost` (750,773 gwei < prefund 1,170,000 gwei) — the cap never binds at these limits. |
| T-10 | `StreamControllerNotConfigured` / foreign controller | Configuration state (A5), not A1: validation's `_isStreamWiringOk` fails closed first. Dead end for A1. |
| T-11 | `nonReentrant` / `CallerNotEntryPoint` | `msg.sender` is the EntryPoint in real `handleOps`; single sequential call per op. Dead end. |
| [S1-855] T-12 | Defender as an op target (defender is **not** in the hard-deny list) | Dead end by construction: every `postOp` defender call is `try/catch`'d; no defender state can make `postOp` revert. |
| [S1-855] T-13 | Reservation / NFT / registry-via-helper as op targets | Dead end by construction: reservation settle and `_detectRevocation` are `try/catch`'d or detection-only; registry is hard-denied as a direct target and exposes no `spendFromStream` path. |
| [S1-855] T-14 | Permissionless `checkpointStream` mid-bundle | Dead end: checkpointing only **increases** available quota; it cannot make the debit revert. |
| [S1-855] T-15 | Direct `depositTo` / gas-price games / initCode | No revert path: `depositTo` only raises `A_p` (1:1 self-funded masking, A4); fee bounded by validation; initCode runs at validation and cannot change stream state (onlyOwner). |

**Net:** on the shipped binary, every un-caught `postOp` revert path is owner-gated, configuration-gated, or gas-infeasible. By construction no trigger can be proven not to exist for the v2 `postOp` (which does not exist yet) — what is proven is the closure of every path in the shipped code.

## 7. Corrections to the shipped narrative (proved, not asserted)

### 7a. There is no `postOpReverted` retry — the `settled` guard is dead code (PROVEN)

- **Claim in the code:** `GasPassPaymaster.sol` header decisions 5, 9, 11(c), `_debitStream` doc (L2027-2041), `cancelStream` doc in `GasStreamController.sol`, and the `settled` idempotency comment (L1843-1845) all assume the EntryPoint retries a reverted `postOp` once with mode `postOpReverted`.
- **Source truth:** `_postExecution` L704 skips the `postOp` call entirely in `postOpReverted` mode. The retry call from `_executeUserOp` (L143-152) is a **charge/refund settlement, not a second `postOp` attempt**.
- **Empirical proof (Sergeant 1, `src/RetryProbePaymaster.sol`):** a paymaster whose `postOp` fails on first attempt but **succeeds and sets a persistent marker** if ever called with mode `postOpReverted`. Through real `handleOps`: explicit-revert mode: `probeHit == false`, exactly 1 `PostOpRevertReason`, deposit delta == `actualGasCost` == 167,716 gwei. Burn-the-whole-limit (OOG) mode: `probeHit == false`, exactly 1 `PostOpRevertReason`, deposit delta == `actualGasCost` == 750,773 gwei. Hence: `postOp` is never called with mode `postOpReverted`; the `settled` mapping guards against a call that cannot happen in v0.7; any code conditioned on `postOpReverted` mode is unreachable; the R-1 narrative ("the retry reverts again") is wrong — **there is no second attempt at all**. Corroborates re-audit S3-N11.
- **Sergeant 3 independent confirmation:** `postOp` called exactly once — the `postOpReverted` retry described in repo comments does not happen in canonical v0.7.0; `PostOpReverted` is an error `handleOps` catches per-op.

### 7b. `PostOpReverted` is an error, not an event (PROVEN)

- The paymaster's comments say the failure is *"visible to monitoring via the EntryPoint's `PostOpReverted` event"* — wrong. `PostOpReverted` is an **error** (`IEntryPoint.sol:126`); its revert data is captured into the **`PostOpRevertReason` event** (`IEntryPoint.sol:74-79`) by `_executeUserOp`. Monitoring must watch `PostOpRevertReason` (event) + `UserOperationEvent (success=false)`, never `PostOpReverted`. Off-chain reconciliation (deposit vs `SpendSettled` + `PostOpRevertReason`) is the only record of the unrecorded charge — there is no on-chain callback or event the paymaster can read.

### 7c. No event or callback can activate B-DRAIN (PROVEN)

- A reverted `postOp` produces no on-chain signal readable by any contract: events are not readable on-chain, and the retry path deliberately does not call back into the paymaster. The **only** on-chain-observable consequence is the deposit balance itself (`entryPoint.balanceOf` dropping with no corresponding ledger entry). Any B-DRAIN trigger must therefore be a **validation-time read of the live balance gap** (§9) — never an event, a callback, or a write from inside the failing `postOp`.

## 8. Attack traces

### Before remediation (shipped code, no B-DRAIN check anywhere)

- **A1 — same-bundle multi-revert (authorised user, 30 ops, every `postOp` reverting):** cannot even start — the adversary has no trigger (§6). *If* a trigger existed, the drain would be ≤ Σ prefunds ≤ N × maxSpendPerTx with no `H_halt` bound in code. Measured analogue (owner trigger, §5b): 3 victims drain 902,506 gwei unrecorded in one bundle, each ≤ its prefund.
- **A1′ — the trigger itself:** the adversary's best path (in-bundle cancel) fails at **validation** with `TargetNotAllowed` (protected target) before any execution. The off-chain race fails at **re-validation** (base-only settle or `InsufficientQuota`). The OOG path fails at the **floor** (heaviest path fits in 650k; below-floor declarations rejected).
- **A2 — single-op bundles, repeated:** same — no trigger, no drain.

### After remediation (redesigned B-DRAIN v2, §9, prototype in §10)

- **A1 — same-bundle multi-revert:** op 2's validation sees `SHORT_obs = prefund_1 = 1,170,000 gwei > H_halt = 1,000,000 gwei` → `DrainHalt`, **entire bundle aborts, zero executions, zero drain** (measured, §10). The last passing validation bounds `X_rev + P_N ≤ H_halt`; executions add at most one further prefund. Total ≤ `H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p` (restated D-3, §9).
- **A2 — single-op bundles, repeated:** each bundle's first validation reads `SHORT_obs = gap` exactly; the halt fires at the first bundle with `gap > H_halt` (measured: 5 drain bundles, gap 1,121,160 gwei > 1,000,000 gwei, 6th bundle aborts at op index 1; §10). Last completed bundle adds at most `maxSpendPerTx`.
- **A3 — masking alternation:** bounded delay, not a bypass (re-audit §3.1, verified given the draft's semantics; modulo S1-N3's deposit term, now included in the restated bound).
- **Owner trigger (A5):** still drains one bundle's worth before the halt engages (the halt is cross-bundle by construction — §9). That is the accepted residual: the operator is trusted for funding; the mechanism bounds the damage, it does not prevent an operator from harming their own deposit.

## 9. Redesign (required — the delivered B-DRAIN v2 cannot work as specified)

The task requires a redesign if a `postOp` revert rolls back the state needed to activate B-DRAIN. It does — and the re-audit proves the delivered design is unimplementable on three further counts (S1-N2). The redesign below is the minimal mechanism consistent with the EntryPoint ground truth in §4. It is a **design proposal, SPECIFIED, not an implementation** (no implementation is authorised; the prototype in §10 implements this redesign, not the delivered design).

### 9a. What is wrong with B-DRAIN v2 as delivered (S1-N2, P0, FAIL as delivered)

Deliverable `ACCOUNTING_MODEL.md` §2.2/§3.2 and `TRANSITION_TABLE.md` T-07/T-08/T-53 contradict their own source draft (`/tmp/854-drafts/S1_DRAIN_STALE.md` §2.1, §2.3):

- **(a) Withdrawals false-halt the policy.** Delivered `N_p` is "cumulative paymaster-mediated deposits" with no withdrawal decrement. Every legitimate GATE-HOT withdrawal reduces `A_p` without reducing `E_p`, so `SHORT_obs` grows by the withdrawn amount; withdrawing more than `H_halt` (0.03941 ether) cumulatively — routine float management — halts the policy.
- **(b) `resetCap()` cannot clear the halt as specified.** It posts only "`SHORT_p := 0`; `D_ref_p` set/updated" — no re-baseline of `D0_p`/`N_p`/`X_p`. But the check reads the **live** `SHORT_obs`, which does not depend on the stored `SHORT_p` counter at all. Clearing a stored counter clears nothing.
- **(c) The stored `SHORT_p` is unwritable by any reachable code path.** `postOp` is never invoked in `postOpReverted` mode (§4, §7a), so no code ever records a reverted-`postOp` charge into `SHORT_p`. The ACCOUNTING_MODEL §2.3 sentence "The reconstructed charge is recorded in `X_p` (settled) or `SHORT_p` (reverted)" is unimplementable for the reverted case. The halt-write probe (§10) proves the stronger form: **no** in-`postOp` halt write can survive, even one written as the first statement before the failing call.
- **(d) `D0_p` vs `D_ref_p` are two names for the same concept, never equated;** `resetCap()` updates `D_ref_p` while `E_p` is defined via `D0_p` — the reset's effect on `E_p` is undefined.
- **(e) The `X_p`/`SHORT_p` mode mapping is unspecified.** If `opReverted`-mode charges went to `SHORT_p` instead of `X_p`, every routine execution revert would inflate `SHORT_obs` by its full charge (~725k gas ≈ 0.0007 ether); the policy would halt after ~54 such ops at R1. The mapping must be pinned: `opSucceeded`/`opReverted` charges → `X_p`; reverted-`postOp` charges are **never stored** — they appear only as the live balance gap.
- **(f) `syncDeposits()` is invoked once (ATTACK_TRACES A4) but never specified** — no signature, formula, or access control in any deliverable.

### 9b. The viable mechanism (SPECIFIED)

1. **`SHORT` is derived, never stored.** At validation (view, read-only): `SHORT_obs = E_p − A_p − prefund_current` (signed — `A_p` can exceed `E_p` after a direct deposit), revert `DrainHalt` iff `SHORT_obs > H_halt`. No stored `SHORT_p`, no in-`postOp` halt flag — both are impossible (§4, §7a, §10). The halt is **stateless**: it engages on the next bundle whose first validation observes the gap, and it aborts the whole bundle (§4).
2. **`N_p` is net since last reset (draft's semantics, verbatim).** `N_p` is the signed net paymaster-mediated deposit flow since the last reset (`depositToEntryPoint (+=)`, `withdrawFromEntryPoint (−=)`), reset to 0 at every `resetCap()`. This fixes (a).
3. **`resetCap()` re-baselines (draft's semantics, verbatim).** `D0_p := entryPoint.balanceOf(address(this))` (live); `N_p := 0; X_p := 0`. After a re-baseline `SHORT_obs` recomputes to 0. This fixes (b) and (d) — there is one baseline name, `D0_p`; `D_ref_p` is deleted or equated to it.
4. **Exact-charge reconstruction for settled ops only, with `T` measured last.** `charge_true = preCost + F_PREAMBLE + T + penalty`, `F_PREAMBLE = 1,261`, penalty from the validated formula (GAS_METHODOLOGY §4), `T` measured at the last possible point before the `X_p` write. The mode mapping is pinned: `opSucceeded`/`opReverted` → `X_p`; reverted `postOp` → nothing stored (the gap is the record). This fixes (c) and (e). Measured residual (§10): **6,776 gas/op** warm (within the design's ~11k budget) — but only when `T` is measured late; measuring `T` before terminal stores gave 15,067–27,667 gas/op in the first prototype version (a measurement-point artefact, fixed by moving the measurement; the cold-first-op effect is handled by calibrating on a warm op).
5. **D-3 restated with the deposit term (S1-N3, P0).** `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p` (`maskedAtMost_p` already tracked by B-FUND v2). The delivered `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p`, marked PROVEN, overstates: the check enforces `SHORT_obs ≤ H_halt` where `SHORT_obs = X_rev + P_i − ε_i − D_dep`, so it permits `X_rev ≤ H_halt + D_dep`. Masking stays 1:1 self-funded (not a bypass) — but a bound omitting a term its own design acknowledges is not a proof.
6. **`syncDeposits()` specified or deleted.** Either give it a signature, formula (re-baseline `D0_p` to live `A_p` after reconciling `maskedAtMost_p`), and access control — or remove the invocation.
7. **Monitoring rule (unchanged, corrected):** reconcile the deposit against `SpendSettled` + `PostOpRevertReason` + `SpendRecordFailed` + `StreamDailySpendRecordFailed` — never against `SpendSettled` alone — and watch `PostOpRevertReason`, not the `PostOpReverted` error (§7b).

### 9c. Threat-model consequence of the redesign

The halt cannot engage **within** the bundle whose `postOp`s revert (validations precede executions; the gap is only observable afterwards). Same-bundle protection comes **only** from the prefund-counting conservatism: a validation counts earlier ops' prefunds as drain, so a bundle's total prefunds are bounded by `H_halt + maxSpendPerTx` (proved in §10). The first drain bundle is therefore always possible; the halt bounds the *cumulative* drain, it does not prevent the first one. That is the correct statement of what B-DRAIN v2 can do — and it is why the float must be sized without relying on the halt firing (closer (b)).

## 10. Prototype integration proof (redesigned mechanism, real EntryPoint)

**Harness:** `/tmp/855-oe1/` — `foundry.toml` (solc 0.8.24, Cancun, optimizer 200, `via_ir = true`), `src/DrainPrototypePaymaster.sol` (validation-time gap check + exact-charge reconstruction + `resetBaseline()`, implementing §9b, **not** the delivered design), `src/HaltWriteProbePaymaster.sol` (halt flag written first in `postOp`), `src/RetryProbePaymaster.sol` (§7a), `src/PermissivePaymaster.sol` (cancel-op sponsor), `test/OE1.t.sol` (13 tests), fixture copied from the repo (`fixtures/entrypoint-v07-runtime.hex`, codehash-pinned). No repo file was touched; the harness imports the repo's contracts by absolute remapping.

**Command:** `export PATH="$HOME/.foundry/bin:$PATH" && cd /tmp/855-oe1 && forge test`
**Output:** `Suite result: ok. 13 passed; 0 failed; 0 skipped` (Foundry 1.10.1). Coordinator independently re-ran: **13 passed, 0 failed**.

| # | Test | What it proves | Measured |
|---|---|---|---|
| 1 | `test_oe1_baseline_success` | Real-paymaster success path; deposit delta == charge | `actualGasCost` 599,040 gwei == deposit delta; `SpendSettled` streamPortion 933,149 gwei, basePortion 0 |
| 2 | `test_oe1_directPostOpRevert_control` | Direct-call control (reproduces repo T4-ext 6b) | `postOp` reverts `StreamDebitFailed` after cancel |
| 3 | `test_oe1_sameBundleCancelTrigger` | **Real-`handleOps` trigger, real paymaster** (§5b) | Victim `actualGasCost` **394,920 gwei == deposit delta**; prefund 1,170,000 gwei; `SpendSettled` 0; `settled==false` |
| 4 | `test_oe1_orderingMatters` | Ordering determines outcome | Victim-first settles; cancel-second still executes |
| 5 | `test_oe1_repeatedFailingOps` | Same-bundle bound without a check | 3 victims drain **902,506 gwei** unrecorded, ≤ Σ prefunds 3,510,000 gwei |
| 6 | `test_oe1_noRetry_explicitRevert` | No `postOpReverted` retry (§7a) | `probeHit==false`; charge 167,716 gwei |
| 7 | `test_oe1_noRetry_oog` | No retry on the OOG path (§7a) | `probeHit==false`; charge 750,773 gwei (`actualGas` 750,773) |
| 8 | `test_oe1_haltWriteRollsBack` | **In-`postOp` halt write impossible** | `haltFlag==false` after revert (written first in `postOp`); charge 223,823 gwei |
| 9 | `test_oe1_prototype_drift` | Reconstruction error (design §2.3) | Warm T 45,809 gas; solved `preOpGas` 167,201; calibrated drift **6,776 gas/op** on both ops (budget ~11k) |
| 10 | `test_oe1_prototype_sameBundlePrefundAbort` | Same-bundle bound **with** the check | 2 healthy ops abort at op index 1: `DrainHalt(1,170,000 gwei, 1,000,000 gwei)`; nothing executes, nothing charged |
| 11 | `test_oe1_prototype_crossBundleHaltAndRecovery` | **Protection active after the failure + recovery** | Per-bundle drain 237,912 then 220,812 gwei ×4; gap 1,121,160 gwei > `H_halt` 1,000,000 gwei after 5 bundles; 6th bundle aborts whole at op index 1; `resetBaseline()` forgives the gap; next op executes |
| 12 | `test_oe1_heaviestPostOpFitsFloor` | OOG unreachable (T-7, §6) | Heaviest path settles at 650k floor; `actualGas` 707,291 gas total |
| 13 | `test_oe1_belowFloorRejected` | Floor binds at validation | 600k declaration rejected (`PmPostOpGasTooLow`) |

**What the prototype proves:** the *redesigned* mechanism (§9b) engages after a failure (test 11), bounds the same-bundle drain (test 10), recovers by re-baseline (test 11), and reconstructs charges within budget (test 9) — all against the real EntryPoint control flow. **What it does not prove:** the *delivered* design (which is unimplementable, §9a), nor anything about the shipped paymaster (which contains no B-DRAIN check at all — the protection is demonstrated in a prototype, not in the product).

## 11. Per-item status

| Item | Status | Basis |
|---|---|---|
| Trigger class exists in real `handleOps` (mid-flight stream cancel/pause/`setSpender`) | **PROVEN** | Re-audit probe 2/2 PASS, verified by re-running (§5a); S1 independent reproduction 13/13 (§5b, §10); S3 R-1/R-2 (pause) |
| Trigger reachable by A1 in the default deployment | **NOT PROVEN** (evidence leans negative: every path closed, §6) | Owner must be a 4337 account in the bundle; default owner is deployer/admin EOA or timelock; protected targets block the cancel through the production paymaster |
| `postOp` revert charges the deposit with zero ledger record | **PROVEN** | Deposit delta == `actualGasCost` exactly, `SpendSettled` 0, in all three harnesses (§5a, §5b, S3 R-1/R-2) |
| No `postOpReverted` retry in v0.7 | **PROVEN** | Source L704 + probe paymaster, both modes (§7a); corroborates S3-N11 |
| In-`postOp` halt write can survive a reverting `postOp` | **REFUTED** | Halt-write probe: flag written first still rolls back (§10 test 8); `settled` mark rolls back (§5b) |
| Stored `SHORT_p` can record a reverted-`postOp` charge | **REFUTED** | No reachable code path writes it (S1-N2(d)); `postOp` never runs in `postOpReverted` mode |
| B-DRAIN v2 as delivered is implementable | **REFUTED** (as specified) | S1-N2 (a)–(f): false-halt on withdrawals, `resetCap()` cannot clear, `D0`/`D_ref` unequated, mode mapping unspecified, `syncDeposits()` unspecified |
| D-3 bound as stated (`SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p`, PROVEN) | **REFUTED** (as stated) | Omits the direct-deposit term (S1-N3); restated bound in §9b(5) is SPECIFIED, not yet proven |
| Redesigned B-DRAIN v2 (stateless check + net `N_p` + re-baselining `resetCap()`) engages after a failure | **PROVEN** (prototype only) | §10 tests 10–11 against the real EntryPoint; prototype ≠ shipped code |
| Same-bundle drain bound with the redesigned check | **PROVEN** (prototype only) | §10 test 10: prefund-counting abort; bound `H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p` (restated D-3, SPECIFIED as a bound — its μ coefficients are ESTIMATED, 15B/16B must measure) |
| Reconstruction error ≤ ~11k gas/op | **CONDITIONAL PASS** | 6,776 gas/op warm on the prototype (§10 test 9), conditional on T measured late and a warm-op calibration; cold-first-op and coefficient questions remain with 15B/16B |
| OOG / `INNER_REVERT_LOW_PREFUND` as A1 triggers | **REFUTED** (on this binary) | Floor 650k vs max postOp try 431k (re-audit T-7/T-9); heaviest path settles at the floor (§10 test 12) |
| B-DRAIN v2 integration for the shipped paymaster (O-E1 as asked) | **NOT PROVEN** | Trigger class demonstrated but not A1-reachable; delivered design unimplementable; prototype proves the redesign, not the product |

## 12. Residual risks and open questions (O-E1)

1. **The first drain bundle is always possible.** The halt is cross-bundle by construction (§9c). An A5 operator (or any future A1 trigger) drains up to `H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p` before the halt engages. The float must be sized for that, not for the halt firing.
2. **The halt aborts whole bundles.** A `DrainHalt` at validation reverts the entire `handleOps` call, including innocent ops. Bundlers must drop the offending op and retry; a griefing op that trips the halt bricks the bundle it is in. Liveness cost of the check, unpriced in the design.
3. **False-halt surface of the restated check.** The check counts outstanding prefunds as drain (by design), so a bundle whose cumulative prefunds exceed `H_halt` aborts even when every op would have settled (§10 test 10: two healthy ops abort). At R1 (`H_halt` 0.03941 ether, maxSpendPerTx 0.00122 ether) that admits ~33 max-size ops per bundle; at small `H_halt` it binds tightly.
4. **Direct-deposit masking is bounded, not closed (U-7, separate item).** The restated D-3 carries `+ maskedAtMost_p`; if `maskedAtMost_p` grows without bound, so does the permitted drain. B-FUND closure is the other gap — O-E1 does not close it.
5. **Coefficients are ESTIMATED (D-10).** `CALL_OVERHEAD ≈ 1,000 ± 500`, `EP_OVERHEAD ≤ 5,000` (contradicted cold-first-op, S1-N6), `μ ≈ 0.020` worst-case (≈ 0.001 refined). The bound survives within the stated worst case, but μ is only as tight as these measurements; 15B/16B must measure.
6. **No trigger can be proven not to exist for the v2 `postOp`.** The v2 code does not exist yet. The enumeration in §6 closes every path in the *shipped* code; a future `postOp` change (new external call, new mode mapping) can reopen the question. Any implementation must re-run the §10 suite against the shipping binary.
7. **Owner-fault triggers remain.** A misconfigured/foreign stream controller, or an operator who cancels mid-flight, still produces unrecorded charges — bounded by the redesigned check, but only after the first bundle. Operator key hygiene and controller pinning (codehash in the deployment record) are the mitigations; they are procedural, not on-chain.

## 13. What would change the verdict

- **To PROVEN:** a demonstrated A1-reachable real-`handleOps` `postOp`-revert trigger (trace + deposit delta, with the attacker as an authorised sponsored user in the default deployment) **plus** the redesigned §9b mechanism implemented in the shipping paymaster and re-proven by the §10 suite on the shipping binary. Either leg alone is insufficient.
- **To closer (b) (the honest path if no A1 trigger is found):** restate the float rule without claiming a demonstrated loss; frame B-DRAIN v2 explicitly as defence-in-depth for an owner-fault/operator event; size the float for `H_halt + maxSpendPerTx + μ·C_p + maskedAtMost_p` without relying on the halt firing; adopt the §9b semantics verbatim (net `N_p`, re-baselining `resetCap()`, pinned mode mapping, restated D-3, specified `syncDeposits()`). This is an owner decision, not a proof — and it is the path the re-audit recommends. (Note: Phase 8.5.6, ordered 2026-12-08 ~03:30 Dhaka in parallel with 8.5.5, owns the root-cause remediation and architecture closure; the closer-(b) restatement belongs there / to the parent — not duplicated here.)

## 14. Evidence index (reproducibility)

| Evidence | Location / command | Result |
|---|---|---|
| EntryPoint v0.7.0 source | `/tmp/855-src/account-abstraction-0.7.0/contracts/core/EntryPoint.sol` (GitHub tag v0.7.0) | §4 line refs |
| Re-audit probe (cited) | `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol` | 2/2 PASS, numbers in §5a |
| Re-audit probe run | `cd ~/workspace/854-reaudit-backup/harness && forge test --match-test test_oe1 -vv` | 2 passed, 0 failed |
| Re-audit report | `~/workspace/pharos-gaspass/PHASE_8_5_4_REAUDIT.md` §2, §3, §4.2 | O-E1 NOT PROVEN; S1-N1/N2/N3 |
| Sergeant 1 harness | `/tmp/855-oe1/` (`foundry.toml`, `src/*.sol`, `test/OE1.t.sol`, `fixtures/entrypoint-v07-runtime.hex`) | 13 tests |
| Sergeant 1 suite run | `cd /tmp/855-oe1 && forge test` (Foundry 1.10.1) | **13 passed, 0 failed** (coordinator re-ran: same) |
| Sergeant 3 harness | `/tmp/855-s3-work/repo/tests/integration/S3_B29_Empirical.t.sol` | R-1/R-2 trigger, 9-test suite |
| Repo HEAD | `e6c549d88663efa84e7505a19df0b13093ad2340` (contracts/ identical to `425d262`) | — |
| 8.5.4 design docs | `PHASE_8_5_4_VERDICT.md` §1/§4; `PHASE_8_5_4_PROOF_OBLIGATIONS.md` D-12/G-10; `PHASE_8_5_4_ACCOUNTING_MODEL.md` §2.3–2.4; `PHASE_8_5_4_ATTACK_TRACES.md` §0–§1 | Original failure condition |

## Final verdict

# O-E1: NOT PROVEN

Trigger class demonstrated in real `handleOps` (re-audit probe 2/2 PASS, verified; independent probe 13/13 PASS; S3 pause trigger R-1/R-2) — but owner-gated and unreachable by A1 in the default deployment, with every A1 candidate class hunted to a dead end. B-DRAIN v2 as delivered is additionally unimplementable as specified (S1-N2/S1-N3). The redesigned mechanism (§9b) is proven to engage after a failure in a disposable prototype against the real EntryPoint — which proves the redesign, not the delivered design and not the shipped paymaster. The honest closure is closer (b): restate the float rule, frame B-DRAIN v2 as defence-in-depth, and do not present the owner-gated trigger as attacker-reachable.
