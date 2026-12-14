# Phase 8.4 Stream Checkpoint Design — Checkpoint-Based Stream Accrual (P0: Stream TIMESTAMP / ERC-7562 Remediation)

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY — no deployment, no transactions, no private keys, no Mainnet
- **Status:** IMPLEMENTED and verified locally (design record + implementation in this phase). The project remains NOT READY FOR DEPLOYMENT (T13 live tracer verdict still blocked).
- **Basis:** this document consolidates `PHASE_8_4_CHECKPOINT_DESIGN.md` (Sergeant 2's design record) with the implementation report. It builds on `ERC7562_REMEDIATION_DESIGN.md` §3 R4 (checkpoint-accrual fallback, specified-but-unbuilt in Phase 8.2, pending the T13 live tracer verdict) and Phase 8.3 (R1–R10 implemented; residue: stream accrual TIMESTAMP only).
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## 1. Problem statement

After Phase 8.3, exactly **two** validation-reachable TIMESTAMP executions remained (T2 scan, `scripts/erc7562_timestamp_scan.py`, 33 tokens):

1. `GasPassPaymaster._packValidationData` — legacy 84-byte `paymasterData` path ONLY, flag-gated (`legacyPaymasterDataAllowed`, default true). The new 116-byte path executes no TIMESTAMP. Disappears when the flag flips (an on-chain owner transaction — prohibited in this phase).
2. `GasStreamController._accruedTotal` — reached from validation via `accruedQuota`, called by the paymaster's `_streamAvailable` / `_streamWiringStatus` / `_debitStream`. This is the residue this phase removes.

Staking does **not** permit TIMESTAMP or any other banned opcode (ERC-7562 bans opcodes outright; staking only resolves the non-associated-storage rule). The residue therefore cannot be argued away — it must be removed by construction, or the blocker must be documented and the unsafe implementation refused.

## 2. Design decision: checkpointed (materialised) accrual

### 2.1 What changes

`accruedQuota` no longer computes live wall-clock accrual. It returns a **stored, checkpointed** value:

```
available = accruedCheckpoint == 0 && checkpointAt == 0 && never checkpointed
            ? 0                                     // fail-closed: no checkpoint yet
            : max(0, min(cap, accruedCheckpoint) - spent)
```

i.e. `available = accruedCheckpoint - spent`, floored at 0, where `accruedCheckpoint = min(cap, rate × elapsed-as-of-checkpointAt)` was materialised by an execution-phase transaction. A cancelled stream still returns 0.

New state on `Stream` (appended at the end of the struct, existing field order preserved):

| Field | Meaning |
|---|---|
| `uint256 accruedCheckpoint` | Total accrued quota (before `spent`) as of `checkpointAt`. Absolute snapshot, never incremented — always recomputed from scratch by `_accruedTotal`. |
| `uint256 checkpointAt` | `block.timestamp` at which `accruedCheckpoint` was materialised. `0` = never checkpointed. |

New function (execution-phase, permissionless):

```solidity
function checkpointStream(bytes32 streamId) external;
```

- Reverts `StreamNotFound` for an unknown id, `StreamIsCancelled` for a cancelled stream.
- No-ops (returns, no state change, no event) when `block.timestamp <= checkpointAt` — same-block / repeat calls are idempotent and cannot move the checkpoint backwards.
- Otherwise sets `accruedCheckpoint = _accruedTotal(now)` and `checkpointAt = block.timestamp`, and emits `StreamCheckpointed(streamId, accruedCheckpoint, checkpointAt)`.

`cancelStream` materialises the checkpoint before computing `forfeited` (execution phase, TIMESTAMP allowed there), so the `StreamCancelled` event reports the true forfeited amount, not a stale-checkpoint value.

### 2.2 What does NOT change

- `GasPassPaymaster.sol`: **zero changes**. It calls `accruedQuota`, which is now TIMESTAMP-free. Validation, `_streamWiringStatus`, `_boundStreamId`, `_debitStream` and the R-1 cancellation semantics are untouched.
- `_accruedTotal`: unchanged arithmetic (checked multiplication, floor rounding, cap, pause handling). It is now called **only** from execution-phase functions (`checkpointStream`, `cancelStream` materialisation). Its TIMESTAMP tokens remain in the source but are no longer validation-reachable.
- `spendFromStream`: unchanged — it debits against `accruedQuota`, i.e. now the checkpointed value. Validation and settlement therefore use the **same** value: the split an op was validated against is the split it settles against. Uncheckpointed accrual is never spent; it becomes spendable only after a checkpoint lands, and only for ops validated afterwards.
- `pauseStream` / `unpauseStream`: unchanged (execution phase). Pausing does not checkpoint and does not change the stored checkpoint (past accrual is unaffected by a pause — correct).
- `createStream`: new fields initialise to `0` (never checkpointed). A stream that has accrued live but was never checkpointed reports `0` — fail-closed by design.
- Rate, cap, start/end times: immutable after creation (no setters exist); there is no "rate change" operation to checkpoint around. Rate-change tests therefore cover streams created with different rates and pause/resume (effective rate 0 while paused).

### 2.3 Who can checkpoint, and when

- **Anyone, permissionless** — exactly like `rollover()` (R5 stored epochs) and `releaseExpired` (reservation sweep). No owner/admin role, no allowlist.
- **Only as an execution-phase transaction.** `checkpointStream` writes state, so it cannot be called from `validatePaymasterUserOp` (a `view` context); a bundler simulating validation can never trigger it, and it can never appear in a validation trace.
- **Monotone-forward only.** The checkpoint timestamp never moves backwards (no-op when `block.timestamp <= checkpointAt`) and the checkpointed amount never decreases (proof in §3.2).

### 2.4 Why permissionless checkpointing cannot be abused

An attacker calling `checkpointStream` can only set the checkpoint to the **true live accrued value** `_accruedTotal(now)`:

- **Cannot inflate:** the value is recomputed absolutely from stored `rate / startTime / endTime / totalPaused / pausedAt` — the caller supplies no input that enters the computation. The checkpoint can never exceed `min(cap, rate × elapsed)`, and never exceed what live accrual would report at the same instant.
- **Cannot deflate below the stored value:** `_accruedTotal` is monotone non-decreasing in time (§3.2), and the update is gated on `block.timestamp > checkpointAt`, so the new value is always ≥ the old one. An attacker cannot reduce available quota.
- **Cannot replay:** checkpointing is idempotent — repeating it at the same timestamp is a no-op; repeating it later recomputes the same function of the same stored state. There is no nonce, allowance, or one-shot authorisation to replay.
- **Cannot grief:** the caller pays their own gas. Checkpointing early only makes truly-accrued quota visible sooner (a liveness gain for the user, never a sponsor loss). Front-running a checkpoint is harmless — the result is identical.
- **Cannot create spending authority:** a checkpoint moves quota from "accrued but not yet admittable" to "admittable". It never creates quota beyond `min(cap, rate × elapsed)`, never extends a validity window, never revives a cancelled stream, never changes the base ledger.

## 3. Mathematical bounds

Notation: `r` = `accrualRatePerSecond`, `T0` = `startTime`, `T1` = `endTime`, `C` = `cap`, `S(t)` = `spent` at time `t`, `A(t)` = live accrued total `min(C, r × elapsed(t))` where `elapsed(t)` excludes paused time and is clamped to `[T0, T1]`, `K(t)` = stored `accruedCheckpoint` at time `t`, `Tc(t)` = stored `checkpointAt` at time `t`.

### 3.1 Stale-checkpoint under-admission (liveness only)

For any time `t ≥ Tc`, the quota validation can admit from the stream is `K(t) - S(t)`, while live accrual would admit `A(t) - S(t)`. The gap is

```
under-admission(t) = A(t) - K(t) = A(t) - A(Tc) ≤ r × (t - Tc)
```

also bounded by `C - K(t)` (the cap). The gap is **availability loss only**: ops that live accrual would admit are rejected until a checkpoint lands. No sponsor money is at risk in this direction, and the gap closes to exactly `0` the moment a checkpoint transaction lands. The worst case is unbounded in wall-clock time (a stream never checkpointed never admits), which is why checkpointing is a **monitor/SDK liveness dependency** — same standing as `rollover()` for stored epochs (R5). It is fail-closed, never fail-open.

### 3.2 Checkpoint monotonicity (no deflation, no over-admission)

**Lemma 1 (live accrual is monotone).** `A(t)` is non-decreasing in `t`. `elapsed(t) = (min(t,T1) - T0)⁺ - pausedOverlap(t)`; the first term grows by `Δt` and the paused overlap grows by at most `Δt` (a pause can cover at most the elapsed interval). Unpausing moves an in-progress pause into `totalPaused` without changing the total. Hence `elapsed`, and therefore `A`, never decreases.

**Lemma 2 (checkpoint never decreases).** A checkpoint at time `t > Tc` sets `K = A(t) ≥ A(Tc) = K_old` (Lemma 1). A call at `t ≤ Tc` no-ops. Therefore `K(t)` is non-decreasing, and `K(t) ≤ A(t)` for all `t` (checkpoint equals live accrual at its own timestamp, and live accrual only grows afterwards).

**Theorem (zero over-admission from staleness).** For any validation at time `t`, the stream quota admitted is `K(t) - S(t) ≤ A(t) - S(t)` = the live-accrued available quota. **The stale-checkpoint over-admission bound is exactly 0.** A stale checkpoint can only ever *under*-admit relative to live accrual — never over-admit. This is the opposite direction from the pre-checkpoint residue (drift `≤ r × window` in the over-admission direction) and strictly safer.

**Corollary (checkpoint between validation and inclusion).** If a checkpoint lands between validation at `t0` and inclusion at `t1`, the stream's available quota may grow from `K(t0)` to `A(t1)`. `postOp` debits at most the op's settled cost, which validation already bounded by `baseRemaining + (K(t0) - S(t0))`. Total spend is therefore still bounded by what validation admitted; only the stream/base split may shift toward the stream. No additional spendable quota is created: the checkpoint only materialises accrual that had already truly accrued.

### 3.3 Bounds that are unchanged

- **N-op concurrent race (RISK-4):** unchanged — `(N-1) × maxSpendPerTx` pairwise-generalised bound, closed to 0 by pre-reservation (R8). Checkpointing does not widen it: all N ops validate against the same stored `K`, and `spent` only grows between validations.
- **Stream-end clamp:** unchanged — `validUntil` still clamps to `streamEndTime`, so the validation→inclusion window stays bounded.
- **Cancellation (R-1):** unchanged — a cancelled stream contributes 0 from the next validation; an op validated before cancellation still reverts `StreamDebitFailed` at settlement (checkpoint state is irrelevant to the cancellation check, which reads the stored `cancelled` flag).
- **Cap (Invariant IV):** `available ≤ C` at all times — the checkpoint itself is capped by `_accruedTotal`, and `spendFromStream` still reverts on over-spend.

## 4. Fail-closed properties

| Situation | Behaviour | Direction |
|---|---|---|
| Stream never checkpointed | `accruedQuota` = 0; stream-backed ops validate base-only (or reject if base is insufficient) | fail-closed |
| Checkpoint stale (old `Tc`) | Validation admits only `K - S`; uncheckpointed accrual invisible | fail-closed (under-admit) |
| Checkpoint call with `t ≤ Tc` | No-op; stored value untouched | fail-closed |
| Checkpoint on unknown id | Reverts `StreamNotFound` | fail-closed |
| Checkpoint on cancelled stream | Reverts `StreamIsCancelled` | fail-closed |
| Stream paused | Checkpoint materialises accrual excluding paused time; `spendFromStream` still reverts while paused | fail-closed |
| Checkpoint lands mid-flight | `postOp` debits ≤ settled cost (already validation-bounded) | bounded (§3.2 corollary) |
| Monitor/SDK never checkpoints | Stream quota unavailable; base ledger unaffected; no over-spend possible | fail-closed (liveness loss) |
| `_accruedTotal` overflow (`r × elapsed`) | Checked arithmetic reverts (unchanged); checkpoint tx reverts, stored value untouched | fail-closed |

## 5. Implementation status (Locally verified)

- **Contract change:** `contracts/GasStreamController.sol` only (+116/−9 lines). `GasPassPaymaster.sol`: zero changes. Scanner: `scripts/erc7562_timestamp_scan.py` reclassified `_accruedTotal` (`VALIDATION-RESIDUE-R4` → `EXECUTION`) and fixed a latent metadata-disassembly bug (see timestamp scan report).
- **ABI:** `checkpointStream`, `StreamCheckpointed`, `accruedCheckpoint`, `checkpointAt` present in `sdk/src/inspection-abis.generated.ts` and `app/src/abis.generated.ts` (regenerated, deterministic).
- **Docs:** `docs/ARCHITECTURE.md` §3.3 rewritten for checkpoint semantics; Invariant IV enforcement line updated to the checkpointed formula. `ERC7562_REMEDIATION_DESIGN.md` (Phase 8.2 dated record) left untouched, as in Phase 8.3.
- **Tests:** 18 new tests in `tests/regression/StreamCheckpoint.t.sol` (all pass); 38 existing tests updated to checkpoint-first (same properties, no assertion weakened); fail-on-old-code proven with 3 probe tests against a pristine Phase 8.3 checkout. Full list in `PHASE_8_4_TEST_RESULTS.md` §2.3.
- **T2 scan:** exit 0 — 35 occurrences, all classified, bytecode counts match. Validation-reachable TIMESTAMP: exactly one (legacy 84-byte path, `GasPassPaymaster.sol:1400`).
- **Behaviour note:** with a zero/stale checkpoint, a mid-flight PAUSE no longer makes `postOp` revert — the stream portion is 0, so no debit is attempted and settlement proceeds base-only. Consistent with validation (admitted against checkpointed 0 + base). The R-1 CANCEL path still reverts unconditionally.

## 6. What this does NOT claim

- **No live safe-mode compliance claim.** Static scanning (T2) plus this construction proves validation *executes no TIMESTAMP in the stream controller*. Safe-mode acceptance still requires the live tracer verdict (T13), which remains **BLOCKED** on an external Debug-API endpoint (plus stake + funding). The claim "validation is TIMESTAMP-free except the legacy 84-byte path" is a static + construction claim, not a bundler verdict.
- **No claim about the legacy 84-byte path.** It still executes TIMESTAMP in validation while `legacyPaymasterDataAllowed` is true. That residue disappears only when the flag flips (on-chain owner transaction, prohibited in this phase).
- **No SDK integration in this phase (F-STREAM-1, HIGH, OPEN).** The SDK/dashboard currently read `accruedQuota` as if it were live accrual. After this change those reads return the checkpointed value (stale until a checkpoint lands). The SDK must call `checkpointStream` (and wait for confirmation) before submitting stream-backed ops and before displaying live accrual — exactly as it already does for `reserve()`. This is a **required follow-up**, not silently done here. Until it lands, stream-linked sponsorship sees 0 stream quota in the default flow (fail-closed, never over-admitting).

## 7. Alternatives considered and rejected

- **Keep live `accruedQuota` and bet on tracer leniency.** Rejected: the residue is a strict HIGH violation by design; the Phase 8.2 design explicitly prefers removing the violation over betting on leniency.
- **Dual views (live `accruedQuota` + checkpointed `accruedQuotaAt`).** Rejected: leaves a TIMESTAMP-executing view in the controller that future code could wire back into validation; the single checkpointed `accruedQuota` makes the TIMESTAMP-free property structural, and `_accruedTotal` survives only behind execution-phase entry points.
- **Checkpoint inside validation (a `poke` callable from `view`).** Impossible: checkpointing writes state; validation is `view`. Any "checkpoint during simulation" would revert or be unobservable.
- **Block-number-based accrual.** Rejected in Phase 8.2 (NUMBER is also a banned validation opcode; Pharos block times are not a documented constant).
- **Removing the stream check from validation.** Rejected (DP-1): the check protects sponsor money and `postOp` cannot un-spend.
