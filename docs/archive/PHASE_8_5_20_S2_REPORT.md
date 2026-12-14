# GasPass Phase 8.5.20 — Sergeant 2 Report: S3F1 Threat-Model Review (Stipend-Burn Drain)

**Role:** Sergeant 2 — S3F1 threat-model review.
**Scope:** READ-ONLY audit of the stipend-burn drain residual. Local only, $0 budget.
No production contracts modified, nothing merged, committed, deployed, or spent.
**Baseline:** `~/workspace/pharos-gaspass/`, master, HEAD `55556f5` (Phase 8.5.19 design).
Audit reference tree for measurements: `~/workspace/8519-combined` (D2-C+D2-R) and
`~/workspace/8519-s3` (baseline `46de9a1` harness tree).
**Scratch measurements:** `/tmp/8520-s2` (throwaway copy of the S3 tree; never merged).

---

## 1. Executive summary

**S3F1 is CONFIRMED and stays HIGH. It is not fixed, not downgraded, and not accepted
by any owner decision.** The stipend-burn drain reproduces on every tree including the
combined D2-C+D2-R tree, exactly as Phase 8.5.19 S3 reported. I reproduced it
independently: **141,060 gas** reverted-postOp frame on the combined tree (exact match).

Three things the 8.5.19 write-up did not spell out change the threat model materially:

1. **The burn is passive and triggerless.** Unlike the R-23 pause/cancel/revoke drains,
   which need an owner-signed trigger transaction per episode (or one pause tx), a
   rogue controller burns on **every sponsored op automatically, with zero further
   action and zero on-chain trigger transactions**. Once the rogue controller is
   pointed at, normal sponsored traffic drains itself.
2. **Key separation is the wrong shape of mitigation for this trigger.** S3F1's trigger
   is controller *code*, not a *key action*. Key separation splits the trigger key
   from the collection key; it cannot split code from the paymaster, because the
   paymaster cannot tell an honest controller from a rogue one at the call site
   (same 6-function interface, no call-time codehash check). Separation raises the
   bar for the *profitable* form (it forces collusion between the controller-owner
   key holder and the bundler key holder) but does nothing against passive griefing,
   against a single operator holding both keys (procedural, unenforced on-chain),
   or against deployment-time substitution by the deployer.
3. **The drain's recovery path walks straight into the F-S1-1 brick.** Each episode
   is capped by the `H_halt` upper halt (~0.06 ether), but recovery from a halt trip
   requires an unfunded direct EntryPoint deposit followed by a rebaseline (S1 N1–N7).
   If that top-up is not rebaselined promptly and exceeds δ = 0.001 ether, it becomes
   unaccounted surplus and permanently bricks the paymaster for that policy under the
   accepted F-S1-1 fail-closed rule. The drain and the brick are composed, not
   independent.

**Quantification (measured + derived, see §3):** per-op drain lower bound **141,060 gas**
(postOp frame only, measured). Full-bundle per-op drain **≈ 414,000 gas** (derived from
the S1 V1 real-EntryPoint total of 382,607 gas plus the measured 34,944-gas frame delta
between burn and cancel; see §3.3 for the derivation and its caveats). At 1 gwei that
is ≈ 0.000414 ether/op: ~145 ops trip the `H_halt` halt, ~2,415 ops drain a 1-ether
deposit. Per-episode loss is bounded by `H_halt` + one charge (≈ 0.0604 ether at
1 gwei); **cumulative loss across halt→recover cycles is NOT bounded** (S1 proved
0.161688 ether over 2 episodes for the pause drain; the burn has the same shape).

**D2-C/D2-R do not touch S3F1.** The burn produces empty returndata, which matches no
fallback selector; no fallback branch ever fires. S3F1 is orthogonal to all three
R-23 trigger classes.

**F-S1-1 owner decision (a) ACCEPT FAIL-CLOSED is respected:** this review proposes no
privileged adopt-surplus/unbrick function, does not reclassify F-S1-1 as fixed, and
does not overturn R-1 or Defect-1 part (2).

---

## 2. Reproduction / inspection evidence

### 2.1 S3M1 reproduced on the combined tree — 141,060 gas (exact match)

```bash
$ cd ~/workspace/8519-combined && export PATH="$HOME/.foundry/bin:$PATH"
$ forge test --match-test "test_S3M1_stipendBurn_stillDrainsOnEveryTree" -vv
[PASS] test_S3M1_stipendBurn_stillDrainsOnEveryTree() (gas: 10228364)
Logs:
  S3M1 reverted postOp gas (lower bound of the drain, gas): 141060
Suite result: ok. 1 passed; 0 failed; 0 skipped
```

(Note: forge attempted its blocked GitHub auto-clone for the OZ submodule and failed,
but the worktree's `lib/openzeppelin-contracts/` was already populated, so compilation
was skipped and the test ran on cached artifacts. No network fetch succeeded.)

The test asserts the drain shape exactly: postOp reverts with the `StreamDebitFailed`
selector, `registry.getUserSpent` stays 0, the `settled` mark is not set — the charge
lands recorded nowhere.

### 2.2 Independent frame measurements (scratch copy, baseline tree)

To derive the full-bundle drain I measured the forge-direct postOp frames on the
baseline tree (`/tmp/8520-s2`, copy of `~/workspace/8519-s3` at `46de9a1`, standard
fixture, `COST = 0.00032 ether`, 1 gwei). New scratch test only
(`tests/regression/Phase8520S2Measure.t.sol`, never merged):

```bash
$ cd /tmp/8520-s2 && export PATH="$HOME/.foundry/bin:$PATH"
$ forge test --match-test "test_S2M_" -vv
[PASS] test_S2M_honestPostOpFrame()    — S2M honest postOp frame (gas): 470831
[PASS] test_S2M_cancelPostOpFrame()    — S2M cancel-revert postOp frame (gas): 106116
[PASS] test_S2M_pausePostOpFrame()     — S2M pause-fallback postOp frame (gas): 506087
Suite result: ok. 3 passed; 0 failed; 0 skipped
```

| PostOp frame (forge-direct, baseline tree) | Gas |
|---|---|
| Honest settle | 470,831 |
| Cancel revert (`StreamDebitFailed`) | 106,116 |
| Pause fallback settle (D2-P, shipped) | 506,087 |
| **Stipend-burn revert (S3M1, combined tree)** | **141,060** |

The burn frame exceeds the cancel frame by **34,944 gas** — the 48,000-gas stipend
consumed by the burning call plus OOG handling, versus the cancel path's early revert
after the `isStreamCancelled` read.

### 2.3 Code path inspected (not fabricated)

- `contracts/GasPassPaymasterLib.sol:315` — `POSTOP_STREAM_SPEND_CALL_GAS = 48_000`.
  Sizing comment (`:244–314`): honest `spendFromStream` costs 40,808 net + 4,800
  ReentrancyGuard refund = **45,608 gross → 48,000 stipend** (2,392 gas headroom).
- `debitStream` (`GasPassPaymasterLib.sol:920–970`): `isStreamCancelled` (28k stipend)
  → `accruedQuota` (6k stipend) → `spendFromStream` (48k stipend) inside
  `try/catch (bytes memory reason)`. The catch checks **only** the exact
  `StreamIsPaused` selector (`0xe7d84919`); every other failure — including an
  out-of-gas call with **empty returndata** — falls through to
  `revert StreamDebitFailed(streamId, streamPortion)`. There is **no
  stipend-exhaustion guard**: no branch distinguishes "callee ran out of its stipend"
  from "callee reverted with a real error", and no fallback exists for empty reason.
- `settlePostOpLedgers` (`:1018–1025`) calls `debitStream` first; its revert rolls back
  the whole `postOp` frame, including the `settled` mark (`GasPassPaymaster.sol:2960+`
  comment: "A reverted-`postOp` charge that never reaches this function is still
  caught — the live `D` falls while `E_p` does not, so `SHORT_obs` rises by exactly
  the unrecorded charge").
- The shipped `GasStreamController.spendFromStream` (`contracts/GasStreamController.sol:510–530`)
  is fixed, simple code (`nonReentrant`, `onlyPolicyPaymaster`, three status checks,
  `stream.spent += amount`, one event). **It cannot burn gas by itself.** The burn
  therefore requires a *different controller contract* at the paymaster's
  `streamController` pointer — see §4 for the vectors.
- Canonical EntryPoint v0.7.0 (`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol`,
  `_postExecution` L685–730 and `_executeUserOp` L120–148, verified by read):
  the paymaster's `postOp` is called **exactly once** per op. On revert, the inner
  call fails with `PostOpReverted`, `_executeUserOp` emits `PostOpRevertReason` and
  calls `_postExecution(postOpReverted, …)` — which **skips** the paymaster call
  (L704: `if (mode != PostOpMode.postOpReverted)`). The deposit is still charged
  the full actual gas cost via `_postExecution` and paid to the beneficiary
  (`_compensate`). One burn frame per drained op, not two.

### 2.4 What was NOT directly reproduced

A full-bundle (real-EntryPoint `handleOps`) burn drain was **not** re-run in this audit:
the S3 harness's bundle tests are wired to the real controller, and re-plumbing them to
a mock controller in a shared worktree risked interfering with concurrent agents. The
full-bundle figure in §3.3 is therefore a **derived estimate** from two measured
quantities (S1 V1 real-EntryPoint total + the §2.2 frame delta), explicitly labelled
as such. The hard measured lower bound (141,060 gas) does not depend on that estimate.

---

## 3. Trigger + impact verification

### 3.1 Trigger — VERIFIED

| Element | Finding |
|---|---|
| 48,000-gas stipend | VERIFIED in code (`POSTOP_STREAM_SPEND_CALL_GAS`, lib `:315`) and by the S3M1 mock, which burns exactly its whole stipend with an infinite `keccak256` loop and empty returndata. |
| Empty returndata matches no selector | VERIFIED by code read: the catch checks only `reason.length >= 4 && bytes4(reason) == STREAM_IS_PAUSED_SELECTOR`. Empty reason → `StreamDebitFailed`. |
| PostOp reverts, nothing recorded | VERIFIED by S3M1 assertions (no `SpendSettled`, `settledSpent` unmoved, `settled[hash]` false) and reproduced here. |
| Charge lands on the deposit, beneficiary paid | VERIFIED by mechanism (EntryPoint `_postExecution` + `_compensate`) and by S1 V1–V3, where deposit delta equalled the victim charge exactly and the beneficiary received it. |
| Works with an otherwise-honest-looking stream | VERIFIED: the mock stream is live, accrued 0.1 ether, not paused/cancelled; validation passes normally. A controller that burns **only** `spendFromStream` passes every validation read cleanly — there is **no validation-time signal**. |
| Works in a single-op bundle, no trigger op | VERIFIED by construction: the burn is in the controller, not in a bundle op. No trigger transaction of any kind is needed (contrast S1 V3 pause, which needs one out-of-band pause tx). |

### 3.2 Second drain entry in the same function — `accruedQuota` burn (UNMEASURED, code-verified)

`debitStream`'s `accruedQuota` call (`:945–949`) is also fail-closed:

```solidity
try ...accruedQuota{gas: POSTOP_STREAM_ACCRUED_QUOTA_CALL_GAS}(streamId) ... {
} catch {
    revert StreamNotFound(streamId);
}
```

A controller that burns the 6,000-gas `accruedQuota` stipend also reverts postOp and
drains, with a smaller frame (28k + 6k burned + revert overhead instead of 48k).
Conversely, a burn of the 28,000-gas `isStreamCancelled` call is **caught and treated
as "not cancelled"** (`cancelled = false`), so it proceeds to the spend attempt — it
leaks at most 28k gas of extra postOp cost on an otherwise-settling op, but does not
by itself drain. The other 10 stipended postOp calls (registry, reservation,
defender, revocation detection) are **best-effort with a loud event** and cannot drain
by burning. **Scope statement: the drain class is "any fail-closed postOp controller
call that OOGs"; the 48k spend call is the largest stipend and the measured case.**

Validation-path burns are **not** fund drains: `_boundStreamId`
(`GasPassPaymaster.sol:3243–3260`) catches a burning `isStreamInactive` read and
returns the linked id (proceeds), and a validation revert aborts the whole bundle
with no charge. At most a DoS, bounded by the verification gas limit.

### 3.3 Impact — per-op drain

**Hard lower bound (measured): 141,060 gas/op** — the reverted postOp frame alone.

**Full-bundle estimate: ≈ 414,000 gas/op.** Derivation:
- S1 V1 (real EntryPoint, same victim shape): cancel victim total charge = **382,607 gas**
  (`UserOperationEvent.actualGasCost`, which includes the postOp frame and the 10%
  unused-gas penalty).
- Burn frame exceeds cancel frame by 141,060 − 106,116 = **34,944 gas** (§2.2).
- The extra 34,944 gas of postOp use reduces the 10% unused-gas penalty by ≈ 3,500 gas.
- 382,607 + 34,944 − ~3,500 ≈ **414,000 gas/op**.

Caveats: the frame numbers are forge-direct (cold access lists) while the S1 total is
in-bundle (warm); the two warmth effects pull in opposite directions and roughly
cancel, but the estimate carries a ±10k gas uncertainty. The honest-op analogue
(S1 V10, not re-measured here) is the same order of magnitude. The estimate is used
only for the economics below; every hard claim in this report rests on the measured
141,060 lower bound.

**Economics** (per-op drain ≈ 414k gas; halt bound `H_halt` = 0.06 ether,
`FUNDING_HALT_BOUND`, paymaster `:624`; δ = 0.001 ether):

| Gas price | Per-op drain | Ops to trip `H_halt` | Ops to drain 1 ether deposit |
|---|---|---|---|
| 1 gwei | ≈ 0.000414 ether | ~145 | ~2,415 |
| 10 gwei | ≈ 0.00414 ether | ~15 | ~242 |
| 100 gwei | ≈ 0.0414 ether | ~2 | ~24 |

(The 100-gwei row matches S1 V8, where each pause-drain cost ~0.04 ether.)

**Bounding:** the halt, not the deposit, binds first in every row. A single episode
can drain at most **`H_halt` + one op charge (≈ 0.0604 ether at 1 gwei)** before
validation halts (availability loss, fail-closed). The 650,000-gas postOp floor does
**not** bound the drain — the reverted frame (141k) is far under it; the floor binds
against postOp *completing*, and here postOp reverts. The per-op drain is bounded
above only by the victim op's own declared gas limits (pre-postOp cost + ≤650k
postOp), i.e. by the victim's declared `callGasLimit`/`paymasterPostOpGasLimit`.
**Cumulative loss across halt→recover cycles is NOT bounded** (S1: 0.161688 ether
over 2 pause episodes; the burn has the identical shape — see §3.5).

### 3.4 Interaction with the 650k floor and the δ brick threshold

- **650k floor:** no interaction that helps. The burn frame is 141,060 gas; the floor
  is a *minimum declared* postOp limit, not a cap on reverted charges. A malicious
  controller cannot push the frame above ~141k either — the stipends cap each call
  (28k + 6k + 48k + revert overhead), so the frame is bounded regardless of
  controller behaviour. The floor neither prevents nor worsens the burn.
- **δ = 0.001 ether (F-S1-1 brick):** the burn does **not** itself trip the brick.
  The drain moves `SHORT_obs` **up** (deposit falls, funding ledger unmoved) toward
  the `H_halt` upper halt. The F-S1-1 brick condition (`D_live − E_p > δ`) is the
  **opposite direction** — unaccounted *surplus* from direct deposits. The composition
  risk is in recovery (§3.5), not in the drain itself.
- **Stranded reservation:** as with S1 V1, a drained op strands its reservation
  (Pending forever, quota committed, unusable) — the reservation settle never runs
  because `debitStream` reverts first.

### 3.5 Composition with pause / cancel / revoke and with recovery

- **With D2-C/D2-R/D2-P:** no interaction. The burn produces empty returndata; no
  fallback selector ever matches; the fallbacks never fire. A controller can mix
  modes per op (burn some, redirect others); the burn half survives all three
  shipped/proposed fallbacks.
- **With the R-23 economics:** the burn's per-op charge (≈414k gas) is within ~1% of
  the pause charge (417,045 gas, S1 V3), so S1's fee-conditional conclusions transfer
  approximately: near break-even for a single victim at equal fees (cf. V3 −10,775
  gwei handleOps-only), and the **multi-victim profit mechanism (S1 P1: 10%
  penalty on unused execution gas flowing to the beneficiary, +140,584 gwei at N=5,
  2:1 fees) applies in the same shape**. The multi-victim burn profit was **not**
  independently measured in this audit — flagged as such, not asserted as measured.
- **With halt recovery — the F-S1-1 composition (see finding S2F1):** after the halt
  trips, `rebaselineDeposit()` alone **cannot** recover (S1 N1–N7: it re-anchors only
  gaps inside `[−δ, H_halt]`; the post-trip gap is above `H_halt` by construction).
  Recovery requires an **unfunded direct EntryPoint deposit first, then rebaseline**.
  That direct deposit is exactly the operation the F-S1-1 rule watches: if it is
  not rebaselined promptly and exceeds δ, the paymaster **permanently bricks for
  that policy** (accepted fail-closed outcome). Every burn episode therefore forces
  the operator through a procedure whose failure mode is a permanent brick.

---

## 4. Key-separation analysis

### 4.1 What the keys are

| Key / role | Powers relevant to S3F1 |
|---|---|
| Paymaster `owner` (Ownable) | `setStreamController`, `setStream`, `setPolicyAllowed`, `withdrawFromEntryPoint`, funding, config. |
| Stream controller `owner` (Ownable, `GasStreamController`) | `pauseStream`, `cancelStream`, `setSpender`, `createStream`. (In the shipped deployment the paymaster owner and the controller owner are the same recorded address — `VerifyDeployment` checks `stream.owner == record`, i.e. it *expects* them to coincide.) |
| `guardian` | `pause()` on the paymaster only (`GasPassPaymaster.sol:1620`, `onlyOwnerOrGuardian`); `unpause` is owner-only. Cannot change pointers or the controller. |
| Bundler-beneficiary | Not a contract role at all. Whoever calls `handleOps` chooses the `beneficiary` address per bundle and receives `collected`. No key, no registration, no on-chain identity. |

The documented separation rule (8.5.18 S1 §5; S2 D4): **the stream-controller owner key
must never be the bundler-beneficiary key**. The attack it targets needs one operator
to hold both (trigger the drain *and* collect the beneficiary payment).

### 4.2 What key separation prevents (for S3F1)

- **Single-key profitable burn.** An operator holding only the controller-owner key
  can deploy/point a rogue controller but cannot collect the drained charges; an
  operator holding only the bundler key can collect from any bundle but cannot
  install the rogue controller. The *profitable* form requires both keys, i.e.
  collusion between two key holders (or one holder of both).
- Nothing else. See §4.3.

### 4.3 What key separation does NOT prevent

1. **Passive griefing — no bundler involvement needed.** Once the rogue controller is
   pointed at, **any** bundler submitting **any** victim op drains the sponsor. The
   controller owner need not submit anything, sign anything, or collect anything.
   The drain is self-executing on normal sponsored traffic. Key separation is
   irrelevant to this form because there is no second key to separate from.
2. **A single operator holding both keys.** Separation is purely procedural. Nothing
   on-chain prevents one person from holding the owner key and the bundler key,
   and nothing on-chain can detect it — the beneficiary is chosen per bundle by
   whoever calls `handleOps`, and the controller owner is a plain address.
3. **Deployment-time substitution by the deployer.** At deployment, the deployer
   chooses the controller address *and* holds the owner key *and* (typically) runs
   the bundler. The separation rule has no meaning before the first funding; the
   only control at this point is the off-chain `VerifyDeployment` codehash pin (§5).
4. **Owner-key compromise followed by unfund → swap → refund.** `setStreamController`
   is owner-only and frozen while funded (`_requirePointersNotFrozen`,
   paymaster `:1467–1479`: frozen while `depositLive > 0` or reservations are
   outstanding). But the owner can `withdrawFromEntryPoint` to 0 (`:1819`,
   owner-only), swap in a rogue controller (no codehash check — only
   `_requireHasCode`, `:1391–1399`), and re-fund. All three steps are legitimate
   owner functions; on-chain they look identical to a legitimate rotation.
5. **A compromised controller-owner key is indistinguishable from a malicious
   controller operator.** Both produce identical owner-signed transactions
   (`pauseStream` / `cancelStream` / `setSpender` / `setStreamController`). The
   paymaster cannot distinguish them, and off-chain there is no signal either —
   intent is unobservable. The response (guardian pause, unfund, redeploy) is the
   same in both cases, so the distinction has no operational content.

### 4.4 Enforceability — NOT technically enforceable

- **The paymaster cannot distinguish an honest controller from a malicious one.**
  It calls a fixed 6-function interface (`accruedQuota`, `spendFromStream`,
  `authorizedSpenders`, `isStreamCancelled`, `isStreamInactive`, `streamEndTime`).
  A rogue controller implementing the same interface is indistinguishable at the
  call site. There is **no call-time codehash check** on the controller (the
  codehash pin in the codebase covers the *library link* — `VerifyLibraryLink.s.sol`,
  CH-47 — and `VerifyDeployment` covers defender/registry/controller *at deploy
  time only*, off-chain).
- **The beneficiary is unenforceable by construction.** It is a per-call parameter
  of `handleOps`, not a registered identity. No contract can constrain who the
  bundler pays.
- **The separation rule is therefore a deployment-runbook discipline, not a
  control.** It is as strong as the operator's key custody and as weak as a single
  person holding both keys. It must never be cited as if it were an on-chain guarantee.
- **Note the tension in the deployment record itself:** `VerifyDeployment` *expects*
  `stream.owner == paymaster.owner` (same recorded owner). The separation rule does
  not separate the paymaster owner from the controller owner — it separates the
  (combined) owner key from the bundler key. The owner key remains a single point
  of total control (cf. 8.5.12 S1: "Owner compromise is total by design (single
  operator key until the TimelockController exists, CH-22 open)").

---

## 5. Required operational controls — implemented vs proposed

| # | Control | Status | Evidence |
|---|---|---|---|
| C1 | `VerifyDeployment` codehash pin for `GasStreamController` vs local artifact + `paymaster.streamController == record` + `stream.owner == record` | **IMPLEMENTED** (forge script, point-in-time at deploy) | `scripts/VerifyDeployment.s.sol:165–222` (`_checkCodehash("GasStreamController", …)`). Catches deployment-time substitution **if run** against the deployment record. |
| C2 | Pointer freeze while funded (`setStreamController` / `setStream` / `setRegistry` / `setDefender` revert `PointersFrozenWhileFunded` while deposit > 0 or reservations outstanding) | **IMPLEMENTED** (on-chain) | `GasPassPaymaster.sol:1467–1479`, `:1391–1399`. Forces any controller swap through an unfunded window — visible on-chain, but not alarming by itself. |
| C3 | `H_halt` upper halt (0.06 ether) — caps each episode, fails closed to availability loss | **IMPLEMENTED** (on-chain) | `FUNDING_HALT_BOUND = 0.06 ether` (paymaster `:624`); validation halts when `SHORT_obs > H_halt`. |
| C4 | Guardian `pause()` — emergency stop of sponsorship | **IMPLEMENTED** (on-chain) | `GasPassPaymaster.sol:1620`, `onlyOwnerOrGuardian`. Pause-only; cannot change pointers or the controller. |
| C5 | `DetectBrickedPaymaster` detector script (F-S1-1 brick + halt-band detection) | **IMPLEMENTED** (forge script, point-in-time) | `scripts/DetectBrickedPaymaster.s.sol`; acceptance doc: "Run the detector on a schedule (before every funding/top-up and on a …)". Detects the *brick/halt state after the fact*; does not detect the burn cause and is not a live watcher. |
| C6 | Live monitor reconciling EntryPoint deposit vs `SpendSettled` + `SpendRecordFailed` + `StreamDailySpendRecordFailed` + `PostOpReverted` events, watching `PostOpRevertReason` / `StreamDebitFailed` for the paymaster | **PROPOSED ONLY** | Runbook §8.4: "The monitor MUST reconcile …" — a MUST in prose. **No monitor implementation exists in the repo** (no service/script watches these events; `grep` over `scripts/`, `sdk/src/`, `app/` finds only the dashboard's `TransactionExplorer` UI and the point-in-time scripts above). Detection latency is therefore the detector-script schedule, or manual. |
| C7 | Re-verification of the controller codehash after any pointer swap (re-run `VerifyDeployment` + dry-run validation probe before the re-wired unit serves traffic) | **PROPOSED ONLY** | Runbook §8.3 specifies this discipline for defender/registry rotation ("confirm those checks pass after any rotation") but **does not mention the stream controller** in that section, even though `VerifyDeployment` checks it. No recurring/CI enforcement exists. |
| C8 | Key separation (controller-owner key ≠ bundler-beneficiary key), incl. separate custody, no single operator holding both | **PROPOSED ONLY** (procedural) | Specified in 8.5.18 S1 §5 / S2 D4. No on-chain enforcement is possible (§4.4); no custody evidence, multisig, or timelock exists in the repo (CH-22 open). |
| C9 | Halt-recovery runbook: unfunded direct EntryPoint deposit → `rebaselineDeposit()` → verify, with the F-S1-1 brick tripwire (top-up must be rebaselined promptly, must not exceed δ unreconciled) | **PARTLY IMPLEMENTED** | Recovery procedure documented in S1 (N1–N7) and `docs/F_S1_1_REDEPLOY_RECOVERY.md`; the detector script exists (C5). No runbook step explicitly warns that the *recovery top-up itself* can brick the paymaster if the rebaseline is missed — see finding S2F1. |
| C10 | Stipend-exhaustion guard (distinguish callee-OOG/empty-returndata from a real revert; e.g. fall back to base or halt with a distinct signal instead of the silent `StreamDebitFailed` drain) | **NOT IMPLEMENTED, NOT PROPOSED AS A DESIGN** | No such branch exists in `debitStream`. A guard would be a design change (and would need to reckon with Defect 1: a blanket fallback reopens the fail-open). Out of scope for 8.5.19; listed here as the missing on-chain control, not as a recommendation to ship one without review. |

**Bottom line on controls:** the on-chain controls (C2, C3, C4) bound each episode and
stop the bleeding; the only control that can *prevent* the burn (C1, codehash pin at
deploy) is point-in-time and procedural; the only control that can *detect* it while
it happens (C6, live monitor) does not exist as an implementation; and the control
most often cited (C8, key separation) is unenforceable and wrong-shaped for a
code trigger (§4).

---

## 6. Severity-graded finding list

### S3F1 — HIGH (confirmed, unchanged) — stipend-burn drain persists on ALL trees

A malicious controller that burns the whole 48,000-gas `spendFromStream` stipend and
returns empty returndata makes `postOp` revert `StreamDebitFailed` with no settlement
recorded. Reproduced here on the combined tree: **141,060 gas** reverted-postOp frame
(lower bound); full-bundle drain ≈ 414,000 gas/op (derived, §3.3). D2-C/D2-R/D2-P do
not touch it (empty returndata matches no selector). **Not fixed. Not downgraded.
Not accepted by any owner decision.** R-23's closure remains conditional on the
honest-controller assumption, and S3F1 is the reason that assumption carries weight.

### S2F1 — HIGH (new, composition) — halt recovery walks into the F-S1-1 brick

Each burn episode ends in an `H_halt` trip. Recovery requires an unfunded direct
EntryPoint deposit followed by `rebaselineDeposit()` (S1 N1–N7). If that top-up is
not rebaselined promptly and exceeds δ = 0.001 ether, it becomes unaccounted surplus
and **permanently bricks the paymaster for that policy** under the accepted F-S1-1
fail-closed rule. The drain's own recovery procedure is therefore a brick vector.
The recovery runbook must carry an explicit tripwire for this step; currently no
runbook step names it. Does not violate any F-S1-1 condition (no adopt-surplus /
unbrick function is proposed); it states a composition the owner acceptance should
be aware of.

### S2F2 — MEDIUM (new) — no live detection of the burn; detection is point-in-time only

No monitor implementation watches `PostOpRevertReason` / `StreamDebitFailed` /
`UserOperationEvent(success=false)` for the paymaster, despite runbook §8.4 making
live reconciliation a MUST. The only detector is the point-in-time
`DetectBrickedPaymaster` forge script, which reports the halt/brick *state*, not the
burn *cause*, and only when run. A passive burn (§4.3.1) can therefore run for a
whole detector-schedule interval — up to `H_halt` per interval, repeatedly — before
anyone notices. Detection latency is unbounded by any implemented control.

### S2F3 — MEDIUM (new) — key separation is unenforceable and wrong-shaped for S3F1

As analysed in §4: separation prevents only the single-key profitable form; it does
not prevent passive griefing, a single operator holding both keys, deployment-time
substitution, or owner-key compromise followed by unfund→swap→refund. It must not be
cited as *the* mitigation for S3F1 — the mitigation that actually addresses a code
trigger is code verification (C1/C7) plus monitoring (C6). Citing key separation as
the S3F1 mitigation overstates the coverage and understates the residual.

### S2F4 — MEDIUM (new) — second drain entry: `accruedQuota` stipend burn (unmeasured)

`debitStream`'s `accruedQuota` call is also fail-closed (`catch { revert
StreamNotFound }`). A controller burning the 6,000-gas stipend drains with a smaller
frame. Code-verified, not independently measured. Same fix class as S3F1; any future
stipend-exhaustion guard must cover both calls, not just `spendFromStream`.

### S2F5 — LOW (doc) — `ARCHITECTURE.md:173` states the EntryPoint "retries `postOp` once"

Verified against the canonical v0.7.0 source: the paymaster's `postOp` is called
exactly once per op (`_postExecution` L704 skips the call in `postOpReverted` mode).
The doc sentence is stale/misleading for drain accounting (it would imply two burn
frames per op). Fix the sentence; the drain math in this report uses one frame.

### S2F6 — LOW (doc/process) — runbook §8.3 pinning omits the stream controller

Runbook §8.3 ("Defender / registry SPOF pinning") specifies re-verification after
rotation for defender/registry only, although `VerifyDeployment` does check the
controller codehash. The controller — the one pointer whose substitution enables
S3F1 — is the one the rotation discipline forgets to name. Add the controller to
§8.3 and require a `VerifyDeployment` re-run after any `setStreamController`.

### Preserved (not downgraded)

- **S3F2 (MEDIUM)** silent zero-accrued settle and **S3F3 (MEDIUM)** misbehaving-
  controller redirection (bounded by sponsor budget, visible via fallback events):
  both confirmed pre-existing by the 8.5.19 adversarial review; nothing in this
  audit changes them. Note S3F3 and S3F1 compose: a rogue controller can redirect
  *and* burn, and the burn half is invisible in the fallback-event log (no event
  fires on the burn path — the only signal is EntryPoint's `PostOpRevertReason`).
- **F-S1-1 (accepted residual, option (a)):** all 6 conditions intact; no new
  function, no privileged path, no reclassification proposed in this report.
- **R-23:** closes on the combined tree *conditional on the honest-controller
  assumption* (8.5.19 S3). S3F1 is exactly the residual that makes that condition
  load-bearing.

---

## 7. Ship-gate statement (S2 scope only)

S3F1 **blocks any claim that the system is safe against a malicious controller**.
A ship decision must do at least one of:

1. **Explicitly accept S3F1 as a disclosed residual** (owner decision on the record,
   naming the passive-triggerless form, the per-episode `H_halt` bound, the unbounded
   cumulative loss across recoveries, and the S2F1 brick-composition risk) — with
   C6 (live monitor) and C7 (post-swap re-verification) implemented first, since
   acceptance without detection is blind acceptance; **or**
2. **Scope a stipend-exhaustion guard** (C10) as a design task with its own
   adversarial review, reckoning explicitly with Defect 1 (a blanket fallback
   reopens the fail-open) — not a ship-time patch.

Key separation (C8) **alone is not sufficient acceptance evidence** for S3F1, for the
reasons in §4. `VerifyDeployment` (C1) must be run and passing against the deployment
record before any deployment, and re-run after any controller pointer change (C7).

---

## 8. Reproduction

```bash
export PATH="$HOME/.foundry/bin:$PATH"
# S3M1 on the combined tree (this audit, §2.1):
cd ~/workspace/8519-combined && forge test --match-test "test_S3M1_stipendBurn_stillDrainsOnEveryTree" -vv
# → [PASS], "S3M1 reverted postOp gas (lower bound of the drain, gas): 141060"

# Scratch frame measurements (this audit, §2.2; throwaway copy, never merged):
cp -r ~/workspace/8519-s3 /tmp/8520-s2   # baseline 46de9a1
# add tests/regression/Phase8520S2Measure.t.sol (3 tests, honest/cancel/pause frames)
cd /tmp/8520-s2 && forge test --match-test "test_S2M_" -vv
# → honest 470831, cancel-revert 106116, pause-fallback 506087

# Full S3 harness on any tree:
forge test --match-contract "Phase8519S3AdversarialTest|Phase8519S3AdversarialGasTest"
# Sizes:
forge build --sizes
```

**Key code references:** `contracts/GasPassPaymasterLib.sol:244–315` (stipend table),
`:315` (`POSTOP_STREAM_SPEND_CALL_GAS = 48_000`), `:920–970` (`debitStream`),
`:945–949` (`accruedQuota` fail-closed catch), `:1018–1025` (`settlePostOpLedgers`);
`contracts/GasStreamController.sol:510–530` (honest `spendFromStream`);
`contracts/GasPassPaymaster.sol:1467–1479` (pointer freeze), `:1391–1399`
(`setStreamController`, code-existence check only), `:1620` (guardian `pause`),
`:624` (`FUNDING_HALT_BOUND = 0.06 ether`), `:1819` (`withdrawFromEntryPoint`,
owner-only); `scripts/VerifyDeployment.s.sol:165–222` (controller codehash pin);
`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md §8.3–§8.4` (pinning / monitor MUST);
`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol:685–730, 120–148`
(postOp called exactly once; beneficiary paid on revert).

**Prior evidence relied on (not re-measured):** S1 V1–V3 totals (382,607 / 392,496 /
417,045 gas), V8 (~0.04 ether/episode at 100 gwei), P1 multi-victim profit
(+140,584 gwei at N=5, 2:1 fees), N1–N7 rebaseline recovery gap, 0.161688 ether /
2 episodes cumulative loss — all from `PHASE_8_5_18_S1_EXPLOIT_PROOF.md`.
