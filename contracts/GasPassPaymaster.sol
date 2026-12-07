// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISponsorshipAdapter} from "./ISponsorshipAdapter.sol";
import {IGasPassRegistry} from "./GasPassRegistry.sol";
import {SponsorshipPolicy, PolicyStatus} from "./SponsorshipPolicy.sol";
import {ISponsorshipReservation} from "./SponsorshipReservation.sol";
import {ISelfDefendingController} from "./SelfDefendingController.sol";
import {IPaymasterV07, IEntryPointV07, DepositInfo, PackedUserOperation, PostOpMode} from "./IEntryPointV07.sol";

/// @notice Minimal stream-controller surface the paymaster needs.
/// @dev The full interface lives in `GasStreamController.sol` (§3.3); the
///      paymaster reads accrued quota, reports spends, and — since the
///      Phase 3.1 security remediation — verifies the stream-spender
///      wiring (`authorizedSpenders`) so a missed `setSpender` step fails
///      loud instead of silently falling back to the base ledger.
///      Since the R-1 remediation it also reads `isStreamCancelled`:
///      `accruedQuota` returns 0 for a cancelled stream AND for a live
///      stream that accrued nothing, so only this read can tell
///      "cancelled after validation" (revert settlement) apart from
///      "legitimately drained" (settle normally). A controller that does
///      not implement it is treated as "not cancelled" and the debit
///      remains authoritative — but only `GasStreamController` (or a
///      controller implementing this full minimal interface) is a
///      supported deployment target.
interface IGasStreamControllerMinimal {
    function accruedQuota(bytes32 streamId) external view returns (uint256 available);
    function spendFromStream(bytes32 streamId, uint256 amount) external;
    function authorizedSpenders(address spender) external view returns (bool allowed);
    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled);
    /// @notice Phase 8.3 (R4): stream end time, for the paymaster's
    ///         `validUntil` clamp. TIMESTAMP-free (stored value only).
    function streamEndTime(bytes32 streamId) external view returns (uint256 endTime);
}

/// @notice Defender interface PLUS the two reporting functions the
///         implementation contract adds beyond the doc's §3.5 interface
///         (`recordSpend` / `recordFailure` are EXTRA in
///         `SelfDefendingController.sol`, not in `ISelfDefendingController`).
/// @dev The paymaster calls both only inside try/catch in `postOp`, so a
///      defender that does not implement them fails closed into an event,
///      never into a settlement revert.
interface ISelfDefendingControllerExtended is ISelfDefendingController {
    function recordSpend(bytes32 policyId, address user, uint256 amount) external;
    function recordFailure(bytes32 policyId) external;
}

/// @notice Minimal view of a defender's configured parameters, read by
///      the funding gate (Phase 8.5.8, B-CONFIGURE FG-5). The defender's
///      setters accept 0 with disabling semantics (shipped); the gate —
///      not the setters — enforces nonzero, exactly-derived values at
///      funding time.
interface IDefenderParams {
    function globalSpendCap() external view returns (uint256);
    function spendRateThreshold() external view returns (uint256);
    function spendRateWindow() external view returns (uint256);
    function maxAttemptsPerWindow() external view returns (uint256);
}

/// @title GasPassPaymaster — ERC-4337 EntryPoint v0.7.0 paymaster
/// @notice The ONLY live implementation of `ISponsorshipAdapter`
///         (ARCHITECTURE.md §1.3): a project-deployed ERC-4337 paymaster
///         that validates sponsorship against `GasPassRegistry` and pays
///         gas in PHRS from its EntryPoint deposit. There is no native
///         Pharos sponsorship interface and no "willPay" primitive —
///         this contract IS the sponsorship mechanism.
/// @dev Implements ARCHITECTURE.md §2 (validatePaymasterUserOp, 11 ordered
///      checks), §2.3 (per-policy gas bounds), §2.4 (validity windows),
///      §2.5 (postOp settlement), §4 invariants I–IX, and the Attack Arena
///      defences of §5.
///
///      KEY DESIGN DECISIONS (read before integrating):
///      1. ENTRYPOINT INTERFACE: minimal local interfaces in
///         `IEntryPointV07.sol` — OpenZeppelin v5.7.0 ships no v0.7
///         `IPaymaster`. No eth-infinitism install (see that file).
///         The EntryPoint address is a constructor argument, NOT
///         hard-coded; the Atlantic canonical address is
///         0x0000000071727De22E5E9d8BAf0edAc6f37da032 (verified live).
///      2. SIGNED vs REGISTRY-ONLY paymasterData (ARCHITECTURE.md §7 Q2):
///         REGISTRY-ONLY, decided explicitly. `paymasterData` is
///         `abi.encode(bytes32 policyId, uint48 validUntil)` (64 bytes;
///         `paymasterAndData` 116 bytes total — Phase 8.3, R1). The
///         legacy 84-byte format (`abi.encode(policyId)` only) is
///         accepted while `legacyPaymasterDataAllowed` is true
///         (migration window) and rejected after the owner flips it.
///         Replay protection rests on:
///         (a) ERC-4337 account nonces (EntryPoint-enforced),
///         (b) the blob binding the policy ID, and the per-sender
///         authorization check binding the sender, (c) `validationData`
///         expiry clamping. No signature is verified, so the defender's
///         `markUsed`/`isReplayed` replay marking is a NO-OP by explicit
///         decision (ARCHITECTURE.md §3.5, Invariant VI).
///      3. WORST-CASE COST: the doc (§2.2 steps 8–9) defines worst-case
///         cost as `totalGasLimit * maxFeePerGas`. The paymaster uses
///         `max(maxCost, (totalGasLimit + pmVerificationGas +
///         pmPostOpGas) * maxFeePerGas)`, where `maxCost` is the
///         EntryPoint-provided figure. This is a conservative SUPERSET
///         of the doc's formula: it additionally covers the paymaster's
///         own verification/postOp gas, which the EntryPoint also
///         charges the sponsor for. The gas BOUND (step 7) itself is
///         exactly the doc's three-component sum.
///         FINDING 1 (Phase 7): the declared pm gas limits are
///         FLOORED at validation - `pmVerificationGasLimit` must be
///         >= `VALIDATION_GAS_FLOOR` (300k) and `pmPostOpGasLimit`
///         >= `POST_OP_GAS_FLOOR` (650k), both measured locally
///         (docs/GAS_REPORT.md). An op declaring less is rejected
///         here (`PmVerificationGasTooLow` / `PmPostOpGasTooLow`)
///         instead of being admitted and then failing at inclusion
///         (AA33) or at settlement (out-of-gas postOp, spend
///         unrecorded). The floors are therefore BOTH a liveness
///         guard AND the postOp gas reserve: the worst-case cost
///         priced against quota/budget always includes at least
///         650k gas of postOp cost, and `postOp` records
///         `actualGasCost + reserve * actualUserOpFeePerGas`
///         (see decision 11).
///      4. QUOTA IS CHECKED IN VALIDATION, DEDUCTED IN postOp (§2.5).
///         The validation-vs-inclusion race (two validated UserOps both
///         included) can overshoot a quota/budget by up to one
///         `maxSpendPerTx` — known, bounded, accepted (Invariant I/II).
///         That "one maxSpendPerTx" is the PAIRWISE bound: N ops
///         validated against the same quota snapshot can overshoot by
///         up to (N-1) x `maxSpendPerTx` (Phase 8.2, RISK-4). The only
///         mechanism that closes the race exactly is pre-reservation
///         (Feature 2 / R8): reserved ops cannot both be admitted
///         against the same quota.
///      5. STREAM ACCOUNTING: available quota = registry base remaining
///         + stream accrued (Sergeant 1's registry notes this exact
///         integration point). `postOp` splits each spend: the stream
///         absorbs `min(actualCost, streamAvailable)` first, the base
///         ledger absorbs the remainder — so the combined available
///         quota is EXACT, never double-counted. `recordSpend` is called
///         with the base portion ALWAYS (even 0) so tx counts stay
///         exact. Phase 8.5 (8.5-LOW-10): the stream portion ALSO
///         consumes the DAILY ledger — `postOp` calls the registry's
///         `recordStreamDailySpend` with the settled stream portion
///         (daily bucket only, no quota counters, no tx counts) — so
///         `_availableDailySpend` is now the registry's daily
///         remaining alone, and a stream-backed user can no longer
///         exceed `dailySpendLimit` by the stream amount. Before this
///         fix the stream portion consumed no daily ledger and
///         `_availableDailySpend` added stream accrued instead.
///         Since Finding 1 (Phase 7) the split is over the
///         SETTLED cost `actualGasCost + postOpGasReserveCost`, not
///         over `actualGasCost` alone: the EntryPoint's
///         `actualGasCost` is measured BEFORE postOp runs, so the
///         postOp gas itself (~39% of the charged cost in Phase 6
///         local testing) was previously never recorded anywhere.
///         NOTE: Sergeant 1's registry has NO stream hook, so
///         the paymaster reports stream spend DIRECTLY to the stream
///         controller (which authorizes the paymaster as a spender) —
///         not via the registry as §3.3's wording suggests.
///         REMEDIATION (Phase 3.1, defect 1): a linked stream is a
///         MANDATORY dependency, never an optional top-up. The wiring
///         is verified at validation (`_requireStreamWiring`) and the
///         debit is mandatory in `postOp`: if the stream controller is
///         missing/codeless, the paymaster is not an authorized spender,
///         or the stream is unreadable, validation REVERTS; if the
///         `spendFromStream` debit itself fails, `postOp` REVERTS.
///         The base ledger NEVER silently absorbs a stream debit — the
///         old try/catch fallback let a missed `setSpender(paymaster,
///         true)` step grant effectively infinite stream quota
///         (validation kept advertising the stream's accrued amount
///         while `postOp` never debited it, so the base cap was
///         overshot without bound). A reverted `postOp` is
///         TERMINAL for that op — canonical EntryPoint v0.7.0
///         calls `postOp` exactly ONCE and, when it reverts, SKIPS
///         the postOp call entirely in `postOpReverted` mode
///         (`_postExecution` returns early; there is NO retry).
///         A persistent failure therefore leaves the spend
///         unrecorded in BOTH ledgers rather than mis-recorded —
///         loud, and visible to monitoring via the EntryPoint's
///         `PostOpRevertReason` event plus
///         `UserOperationEvent(success=false)` (`PostOpReverted`
///         is an ERROR, not an event).
///         REMEDIATION (R-1 — cancelled stream mid-flight): validation
///         is view-only, so no true reservation can be written at
///         validation time (ERC-7562 forbids validation state writes,
///         and a validated-but-never-included op must not consume
///         quota). The enforceable equivalent is a PINNED
///         AUTHORIZATION: validation pins the stream it authorized
///         against into the opaque `postOp` context
///         (`abi.encode(policyId, user, userOpHash, streamId)`), and
///         `postOp` settles against EXACTLY that stream, re-validating
///         it. If the pinned stream was cancelled between validation
///         and inclusion, `postOp` reverts `StreamDebitFailed` with the
///         full actual gas cost — `accruedQuota` reads 0 for a
///         cancelled stream, so without an explicit cancelled check
///         the debit would be skipped (portion 0) and the base ledger
///         would silently absorb the whole cost, the same fail-open
///         Defect 1 closed. A stream cancelled BEFORE validation binds
///         `bytes32(0)` instead: it contributed 0 quota, so the op is
///         authorized on the base ledger only and settles base-only —
///         cancellation removes quota, it never bricks base
///         sponsorship. Unlinking (`clearStream`) or re-linking a
///         stream between validation and inclusion likewise cannot
///         reroute an in-flight op: settlement follows the pinned
///         stream, and the mapping change applies from the next
///         validation. The residual race — a live stream drained by a
///         concurrent op between validation and settlement — is the
///         already-accepted validation-vs-inclusion race, bounded by
///         one `maxSpendPerTx` (decision 4); it is distinguished from
///         cancellation by the explicit `isStreamCancelled` read.
///      6. DEFENDER RECORDING: `recordAttempt` / `recordFailure` CANNOT
///         be called on failed validations — the EntryPoint wraps each
///         UserOp in `this.innerHandleOp` (try/catch), so a failed
///         validation rolls back ALL of its state changes. The
///         defender's "record on EVERY validation, pass or fail" (§3.5)
///         is therefore unimplementable on-chain for failures. The
///         paymaster records attempts and spends in `postOp` (execution
///         phase, where writes persist) instead; the attempt ledger
///         counts executed UserOps. Phase 8.4 follow-up (F-DEF-1):
///         `recordFailure` IS called from `postOp`, but only for
///         INCLUDED ops whose target call reverted
///         (`PostOpMode.opReverted`) — so `getFailureRate` is a
///         reverted-execution rate, fed on-chain. Validation-failure
///         floods are visible only off-chain (bundler logs) — a
///         monitoring gap, recorded here, not hidden. A validation-phase
///         write to another contract's storage would also risk ERC-7562
///         simulation rejection by the bundler.
///      7. EXECUTION SHAPE: the allowlist check (step 6) understands
///         SimpleAccount-style `execute(address,uint256,bytes)` and
///         `executeBatch(address[],uint256[],bytes[])` callData only.
///         Any other account execution shape is REJECTED (fail-closed).
///         Value-only calls (empty inner calldata) are rejected: they
///         carry no selector to allowlist.
///      8. ZERO SEMANTICS follow Sergeant 1's `SponsorshipPolicy.sol`:
///         spending/count caps 0 = UNLIMITED; `expiry` 0 = NO EXPIRY;
///         per-component gas caps 0 = use `maxGasPerTx`. `maxGasPerTx`
///         itself must be > 0 (enforced at policy creation).
///      9. postOp NEVER REVERTS on the success path for the registry
///         and defender calls: they are try/catch'd and failures are
///         emitted. EXCEPTION (remediation defect 1): a LINKED STREAM
///         debit failure DOES revert — the stream is mandatory, and
///         swallowing its failure granted infinite stream quota.
///         NOTE (verified empirically, 2026-12-07): a high-level
///         `try IContract(addr).fn()` call to an address WITHOUT CODE
///         (EOA / not-yet-deployed) REVERTS the caller and is NOT
///         caught by try/catch — solc emits an extcodesize check
///         outside the try region. So postOp ALSO guards every
///         external call with an `address.code.length > 0` check
///         first; a codeless target is reported via event, never by
///         revert — except the stream controller, where a codeless
///         target with a linked stream reverts outright
///         (`StreamControllerNotConfigured`). Accounting is idempotent
///         per UserOp hash (defence-in-depth: canonical v0.7.0
///         calls `postOp` exactly once, so the guard's job is a
///         hypothetical second call, not an EntryPoint retry —
///         there is none).
///      10. FUNDING: the paymaster holds PHRS only via its EntryPoint
///         deposit (standard ERC-4337 model). `sponsorBudget` is an
///         accounting cap; the deposit is the physical backstop — ops
///         must reconcile the two (§3.4). Direct PHRS held by the
///         paymaster contract itself is forwarded to the EntryPoint by
///         the owner via `depositToEntryPoint`.
///      11. POSTOP GAS RESERVE (Finding 1, Phase 7): the EntryPoint
///         charges the paymaster deposit for postOp gas, but the
///         `actualGasCost` it passes INTO postOp is measured BEFORE
///         postOp runs and the `UserOperationEvent.actualGasCost` it
///         emits AFTER postOp includes it. Phase 6 local testing
///         measured the gap directly: event 929,895,893,752,742 wei
///         vs `SpendSettled` 566,010,136,140,533 wei (~39% postOp
///         gas, never recorded). The fix has three parts.
///         (a) VALIDATION reserves it: the declared pm gas limits
///         are floored (`VALIDATION_GAS_FLOOR` 300k,
///         `POST_OP_GAS_FLOOR` 650k, measured in docs/GAS_REPORT.md)
///         and the worst-case cost priced against quota/budget
///         always includes the full declared postOp limit, so an op
///         can never be admitted whose postOp share would exceed
///         the authorized budget. (b) SETTLEMENT records it:
///         validation pins the reserved postOp gas (units) into the
///         opaque context and `postOp` settles
///         `settledCost = actualGasCost + reserve * actualFee`,
///         splitting that across the stream/base ledgers and
///         reporting it in `SpendSettled.postOpGasReserveCost`, so
///         streamPortion + basePortion == actualGasCost +
///         postOpGasReserveCost by construction. The reserve is a
///         deliberate OVER-record (upper bound): the deposit is
///         charged actuals by the EntryPoint, but the ledger is
///         charged the reserve, so the budget can only deplete
///         faster than the deposit, never slower - the fail-closed
///         direction. The reserve is valid as an upper bound only
///         while measured postOp gas stays below the floor; the
///         gas-profile tests (`tests/gas/GasProfiles.t.sol`) fail
///         loudly if a code change pushes postOp past it.
///         (c) A FAILED postOp cannot silently bypass accounting:
///         under-declared postOp gas is rejected at validation (a),
///         so an op can never reach a postOp that is guaranteed to
///         run out of gas; and every reverting settlement is
///         atomic - the `settled` mark and all ledger writes roll
///         back together, so a reverted postOp leaves NO partial
///         settlement behind. Residual, inherent to ERC-4337: a
///         postOp that reverts leaves the charge unrecorded in
///         the quota ledgers - a reverting postOp cannot write
///         state, and recording the spend into the base ledger on
///         the failure path would reintroduce the silent fallback
///         Defect 1 / R-1 closed. (There is no second attempt:
///         canonical v0.7.0 calls `postOp` exactly once and skips
///         it in `postOpReverted` mode.) The failure is LOUD, not
///         silent: the revert carries the stream id and amount
///         (`StreamDebitFailed`), and the EntryPoint emits
///         `PostOpRevertReason` (event) plus
///         `UserOperationEvent(success=false)` — `PostOpReverted`
///         is an error, not an event. Monitoring must reconcile
///         the deposit against `SpendSettled` +
///         `PostOpRevertReason`, never against `SpendSettled`
///         alone. Phase 8.5 (8.5-INFO-7): PAUSING
///         the pinned stream between validation and inclusion is a
///         second trigger for this same residual, alongside
///         cancellation — `spendFromStream` reverts
///         `StreamIsPaused`, `_debitStream` turns it into
///         `StreamDebitFailed`, and the spend stays unrecorded in
///         both ledgers. Pause is owner-only, so this is not
///         attacker-reachable. Phase 8.5 (8.5-LOW-8): the same
///         reconciliation rule covers a failed registry record —
///         a `SpendRecordFailed` event means the base portion of
///         that op is recorded NOWHERE, and a
///         `StreamDailySpendRecordFailed` event means the daily
///         ledger understates that op's stream portion; monitoring
///         must reconcile the deposit against `SpendSettled` +
///         `SpendRecordFailed` +
///         `StreamDailySpendRecordFailed` + `PostOpRevertReason`.
///         There is NO on-chain repair path for an unrecorded base
///         portion: re-recording would double-count the tx counts
///         `recordSpend` maintains, so the loud event plus
///         off-chain reconciliation is the accepted residual.
///      12. ATOMIC SPONSORSHIP RESERVATION (Feature 2,
///          `SponsorshipReservation.sol`): validation is view-only,
///          so NO reservation can be created atomically inside it
///          and "validation + inclusion" can NEVER be atomic — this
///          design does not claim otherwise (see that contract's
///          header for the full honest accounting). What the layer
///          adds: an EXPLICIT pre-reservation, created by the SDK
///          or the user in a separate transaction BEFORE the
///          bundler simulates the UserOp, which validation subtracts
///          from the available quota (`reservedForExcluding`, own
///          reservation excluded so an op is not charged for its
///          own commitment). Two ops that BOTH pre-reserve cannot
///          both be admitted against the same quota — the second
///          validation fails `InsufficientQuota`. The residual race
///          is unchanged for ops that SKIP pre-reservation (bounded
///          by one `maxSpendPerTx`, decision 4). `postOp` reconciles
///          the reservation against the settled cost AFTER the
///          stream debit and the registry record: settle is
///          BEST-EFFORT with a loud event (`ReservationSettleFailed`)
///          — a reservation bookkeeping failure must never lose the
///          money accounting in the registry/stream ledgers, which
///          is authoritative. The cancelled-stream fail-closed path
///          already ran in `_debitStream` before settle is
///          attempted, so a cancelled stream can never reach
///          settle through `postOp`. A validation-time reservation
///          read failure REVERTS (fail-closed: quota must never be
///          overstated). The reservation layer is OPT-IN per op and
///          disabled when the reservation address is `address(0)`.
///          PHASE 8.4 — MANDATORY MODE: a policy may set
///          `requiresReservation == true` (SponsorshipPolicy.sol);
///          the paymaster then REJECTS every UserOp under that
///          policy without a valid pre-reservation for its exact
///          userOpHash (`_requireReservationIfMandatory`, check
///          10b after the quota/budget checks). The reservation
///          must be Pending/Reserved, bound to exactly this
///          (policy, user), committed for at least the op's
///          worst-case cost, and unexpired by the stored hour
///          epoch. SDK opt-outs (`reserve: false`,
///          `reservation.enabled: false`), a zero/disconnected
///          reservation layer, and direct UserOp submissions that
///          skip the SDK all fail closed at the CONTRACT — an SDK
///          bypass can never become a contract-level bypass.
///          Policies with `requiresReservation == false` keep the
///          opt-in behaviour above.
///      13. PAYMASTER POLICY ALLOWLIST (Phase 8.5, 8.5-CRIT-2):
///          `allowedPolicies[policyId]` (default DENY) is the
///          paymaster's own admission gate, independent of the
///          registry. A policy spends this paymaster's shared
///          EntryPoint deposit ONLY while allowlisted here AND
///          ACTIVE in the registry AND bound to this paymaster
///          (check 3, `_checkPolicyAndAuthorization`). The registry
///          gate is admin-only `createPolicy`; this gate is
///          owner-only `setPolicyAllowed`. Either gate alone closes
///          the CRIT-2 chain (an attacker who can create a policy
///          still cannot spend without the allowlist; an allowlisted
///          policy still cannot be created by a non-admin); both
///          together are defence in depth. Allowlisting requires
///          the policy to exist and be bound to THIS paymaster
///          (fail-closed against typos / wrong-paymaster ids);
///          removal needs no check (denial is always safe).
///          Deployment-time step: after creating + activating a
///          policy, the paymaster owner MUST allowlist it — see
///          `scripts/ConfigureGasPass.s.sol` (GASPASS_ALLOWLIST_POLICY)
///          and the runbook. Policies created before this gate
///          existed are DENIED until explicitly allowlisted.
///          NOTE (deliberately NOT implemented here): per-policy
///          escrow/funding before activation. The EntryPoint
///          deposit is per-paymaster, not per-policy, so per-policy
///          collateral would be a NEW funding model (a second
///          collateral pool with its own debit/reconcile logic at
///          validation + settlement) — it is documented as a
///          follow-up in PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md,
///          not invented in this pass.
///      14. DEFENDER / REGISTRY LIVENESS (Phase 8.5, 8.5-MED-2):
///          validation depends on the defender and the registry
///          being live and correct — a single point of failure by
///          design (both are owner-wired dependencies). The
///          defender reads on the validation path are fail-closed
///          try/catch (check 1, checks 8–10): a reverting or
///          codeless defender halts sponsorship with the check's
///          own error instead of an uncaught revert. The registry
///          reads are NOT wrapped: a reverting registry already
///          fails validation closed (the revert propagates), and
///          wrapping every registry read would trade one failure
///          mode for a larger, unprovable change to validation
///          semantics. The residual SPOF is documented, not hidden:
///          a buggy registry/defender upgrade bricks ALL
///          sponsorship until the owner re-wires it (`setDefender`
///          / `setRegistry`); a compromised owner could do the same
///          deliberately, but owner compromise already owns every
///          other control. Mitigations are procedural: pin the
///          deployed defender/registry addresses AND codehashes in
///          the deployment record, verify them in
///          `VerifyDeployment`, and never rotate either without a
///          dry-run validation probe (see the runbook).
///      15. FLOAT RULE, RESTATED (Phase 8.5.8, O-E1 closer (b) —
///          8.5.5 §9b, 8.5.6 ARCHITECTURE §3/§7, implemented in
///          check 2b + `_reconstructSettledCharge`). The paymaster
///          holds ONE shared EntryPoint deposit D (per-paymaster,
///          not per-policy) and ONE funding ledger E_p =
///          fundedTotal + ledgerAdjustment - settledSpent -
///          withdrawnTotal. The validation-time gap is SHORT_obs
///          = E_p - D_live - prefund_current, where prefund_current
///          is the EntryPoint-provided maxCost of the op being
///          validated (the live D already reflects it). Validation
///          admits an op ONLY while -δ <= SHORT_obs <= H_halt
///          (δ = 0.001 ether, H_halt = 0.06 ether, the U-7 §7
///          values): the lower side catches unattributed INFLOW
///          (direct deposits, cumulative, dust-splitting-proof);
///          the upper side catches unattributed OUTFLOW (charges
///          the ledger never recorded). Corrected D-3 (Theorem T1,
///          8.5.6 FLOAT_PROOF §5.6): X_rev <= H_halt +
///          maxSpendPerTx + D_dep + E_mask, where D_dep is direct
///          deposits since last reset (= maskedAtMost_p) and E_mask
///          the cumulative net masking-direction reconstruction
///          error (<= μ·C_p). The delivered 8.5.5 form WITHOUT the
///          D_dep term is REFUTED as stated. With the two-sided
///          check the PROVEN masking bound applies instead: gross
///          <= 0.0603 ether, net <= H ≈ 0.04063 ether at R1.
///          D-4's 0.00403-ether margin must NOT be used (~15x
///          smaller than the proven gross bound). Maximum loss
///          during a monitor outage is C_p + H_p + μ·C_p.
///          The funding ledger records the RECONSTRUCTED true
///          charge (not the Finding-1 reserve over-record, which
///          drifts SHORT_obs NEGATIVE ~269k gas/op and false-halts
///          validation after ~4 settled ops): charge_true =
///          A0 + F_PREAMBLE + T + penalty, with A0 =
///          actualGasCost / fee (exact), F_PREAMBLE = 1,261 gas,
///          T the measured postOp gas plus tail, penalty 10% of
///          the unused declared execution gas; error budget
///          ~11k gas/op. The FIRST drain bundle is ALWAYS possible
///          (the halt is cross-bundle by construction); the
///          defence is detection + halt + owner re-anchor
///          (`rebaselineDeposit`, paused only), NOT prevention.
///          A reverted postOp leaves its charge unrecorded in the
///          quota ledgers AND in X_p (the revert rolls back the
///          whole frame) — the live D falls while E_p does not, so
///          SHORT_obs rises by exactly the unrecorded charge and
///          the next validation halts once it exceeds H_halt.
///          The mid-flight stream-cancellation trigger (op1
///          cancels/pauses the stream, op2's postOp reverts
///          StreamDebitFailed, deposit charged exactly the actual
///          gas cost, zero SpendSettled) is DEMONSTRATED but
///          OWNER-GATED and unreachable by A1 in the default
///          deployment (stream owner is the deployer/admin EOA or
///          timelock; the stream controller is a hard-denied
///          protected target). Canonical v0.7.0 calls postOp
///          exactly once — there is NO postOpReverted retry; a
///          reverted postOp is terminal for that op, and
///          monitoring must watch `PostOpRevertReason` +
///          `UserOperationEvent(success=false)` +
///          `SpendSettled` + `SpendRecordFailed` +
///          `StreamDailySpendRecordFailed` (never `PostOpReverted`,
///          which is an error). F_p := D_p - E_p - SHORT_p is a
///          MONITORING quantity, never a gate input.
/// @dev Ownership is two-step (`Ownable2Step`, Phase 8.4 follow-up
///      F-OWN-1): `transferOwnership` only nominates a pending owner;
///      the new owner must call `acceptOwnership`. A typo'd transfer
///      can no longer brick admin control.
contract GasPassPaymaster is IPaymasterV07, ISponsorshipAdapter, Ownable2Step, Pausable, ReentrancyGuard {
    // ------------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------------

    /// @notice SimpleAccount-style single execution selector.
    bytes4 internal constant EXECUTE_SELECTOR = 0xb61d27f6;
    /// @notice SimpleAccount-style batch execution selector.
    bytes4 internal constant EXECUTE_BATCH_SELECTOR = 0x47e1da2a;

    /// @notice Minimum `pmVerificationGasLimit` a UserOp must declare
    ///         (Finding 1/2, Phase 7). Measured locally (cold path,
    ///         worst realistic validation: entitlement + linked stream +
    ///         2-call batch): 213,558 gas — see docs/GAS_REPORT.md.
    ///         Phase 8.4 re-measured the COMBINED worst valid path
    ///         (entitlement + stream + reservation + 2-call batch) at
    ///         246,683 gas (GAS_REPORT.md §12) — still under this floor.
    ///         The floor sits ~22% above that so validation can never
    ///         be admitted with a limit that guarantees an AA33
    ///         (out-of-gas validation) at inclusion.
    uint256 public constant VALIDATION_GAS_FLOOR = 300_000;

    /// @notice Minimum `pmPostOpGasLimit` a UserOp must declare, and
    ///         the floor of the postOp gas reserve priced into the
    ///         sponsor budget at validation and recorded at settlement
    ///         (Finding 1, Phase 7). Measured locally (cold path,
    ///         worst realistic postOp: entitlement + stream split +
    ///         defender reporting): 426,181 gas — see
    ///         docs/GAS_REPORT.md. Phase 8.4 (F-GAS-1, FIXED): the
    ///         COMBINED worst valid path (that path PLUS a
    ///         reservation settle) re-measured at 536,308 gas live
    ///         (540,810 checkpointed, 505,761 with no checkpoint —
    ///         GAS_REPORT.md §12) — ABOVE the old 500,000 floor in all
    ///         three regimes. The floor was therefore RAISED to
    ///         600,000 in Phase 8.4 (coordinator decision, one
    ///         coordinated change across contract + SDK + harness +
    ///         tests + docs; never lowered): 600,000 gives 59,190 gas
    ///         (10.9%) headroom over the 540,810 checkpointed worst
    ///         path. An op declaring exactly the floor can no longer
    ///         run out of gas in postOp on that path. The floor is a
    ///         minimum, not a maximum — an above-floor estimate passes
    ///         validation verbatim.
    ///         Phase 8.5 (8.5-HIGH-1): the worst-case `opReverted`
    ///         postOp re-measured at 570,717 gas — only 29,283 gas
    ///         (4.9%) under the 600,000 floor — and the
    ///         revoke-tripwire / settle-revert variants were
    ///         unmeasured. The floor was therefore RAISED again to
    ///         650,000 in Phase 8.5.1 (same coordinated change;
    ///         never lowered): 650,000 gives 59,896 gas (10.1%)
    ///         headroom over the 590,104 binding worst case
    ///         (`opReverted`, GAS_REPORT.md §12.5). The tripwire
    ///         (565,984) and settle-revert (477,488) variants were
    ///         measured in the same pass and sit further under the
    ///         floor. Watch item: the margin is thin — any further
    ///         `postOp` growth must raise the floor (and the reserve)
    ///         with it, never lower it.
    ///         The EntryPoint charges the paymaster's deposit for
    ///         postOp gas but passes `postOp` an `actualGasCost`
    ///         measured BEFORE postOp runs, so without this reserve
    ///         the postOp share (~39% of the charged cost in Phase 6
    ///         local testing) was never recorded in either quota
    ///         ledger and the sponsor budget could be silently
    ///         drained by it.
    uint256 public constant POST_OP_GAS_FLOOR = 650_000;

    /// @notice Minimum stake `addStake` accepts (Phase 8.5, 8.5-MED-1).
    /// @dev ERC-7562 safe-mode floor: the on-chain minimum blocks
    ///      only the degenerate case (0 / dust stake). The deployment
    ///      runbook requires the stronger recommended values (stake
    ///      >= 1 PHRS, unstake delay >= 24 h) and verification via
    ///      `getDepositInfo` before the first UserOp; the live
    ///      bundler/tracer verdict (T13) is still required to claim
    ///      safe-mode compliance.
    uint256 public constant MIN_STAKE_WEI = 0.1 ether;

    /// @notice Minimum unstake delay `addStake` accepts (Phase 8.5,
    ///         8.5-MED-1). Same note as `MIN_STAKE_WEI`: the on-chain
    ///         floor is 1 hour; the runbook recommends >= 24 hours.
    uint32 public constant MIN_UNSTAKE_DELAY_SEC = 3600;

    /// @notice Phase 8.5.8 (U-7, §7.1): dust tolerance δ for the
    ///         two-sided validation check (`-δ <= SHORT_obs <=
    ///         HALT_BOUND`). A direct deposit smaller than δ is
    ///         tolerated (it cannot buy a meaningful op and the
    ///         masking bound absorbs it); anything larger halts
    ///         validation with `UnaccountedSurplus`. δ sits ABOVE the
    ///         old per-event dust threshold H/100 (~0.0004 ether) on
    ///         purpose: the check is CUMULATIVE (it reads the ledger
    ///         difference, not one event), so splitting a deposit
    ///         into 25 x 0.0004 ether = 0.01 ether trips it exactly
    ///         like one 0.01 ether deposit (8.5.5 test 6).
    uint256 public constant FUNDING_DELTA = 0.001 ether;

    /// @notice Phase 8.5.8 (U-7, §7.1): upper halt bound H_halt for
    ///         the two-sided validation check. `SHORT_obs` above this
    ///         means unaccounted OUTFLOW (charges the ledger never
    ///         recorded, e.g. reverted-`postOp` charges beyond the
    ///         reserve over-record) — validation halts with
    ///         `UnaccountedShortfall`. 0.06 ether sits at/below the
    ///         8.5.5 §7.3 proven gross masking bound (~0.0603 ether
    ///         at R1): the halt fires before unaccounted outflow can
    ///         exceed the proven bound.
    uint256 public constant FUNDING_HALT_BOUND = 0.06 ether;

    /// @notice Phase 8.5.8 (U-7, §7.2): float target H (the design's
    ///         H_p = 0.0406286 ether, 8.5.6 §4). The ledger-based
    ///         withdrawal gate and the validation funding cap both
    ///         keep at least H of attributable float above committed
    ///         reservations: an op validates / a withdrawal clears
    ///         only while `E_p - R - H` still covers it.
    uint256 public constant FUNDING_FLOAT_TARGET = 0.0406286 ether;

    // --------------------------------------------------------------------
    // Funding-gate constants (Phase 8.5.8, B-CONFIGURE §7–§8)
    // --------------------------------------------------------------------
    /// @notice Extra gas priced into the worst-case cost beyond the
    ///         op's own gas limits (ADDON_GAS, 8.5.6 schema §7).
    ///         PROVISIONAL: 90,600 gas, carried from the 8.5.4 design;
    ///         stays provisional until test 19B runs on the B binary
    ///         (G-15, SPECIFIED). Every sizing quantity derived from it
    ///         inherits that status.
    uint256 public constant FUNDING_ADDON_GAS = 90_600;

    /// @notice Masking-error bound added to the holdback (8.5.5 U-7
    ///         §7.3, measured: gross masked drain ≤ ~0.0603 ether at
    ///         R1, net ≤ H). Measured under the SPECIFIED §7 treatment,
    ///         not under shipped code — the gate uses it as the
    ///         holdback's masking term, and the re-audit must confirm
    ///         the value for the B-1:1 topology.
    uint256 public constant FUNDING_MASKING_BOUND_WEI = 0.0603 ether;

    /// @notice Maximum spend-rate window the gate accepts (the
    ///         defender's own MAX_RATE_WINDOW = 1 day, shipped).
    uint256 public constant FUNDING_MAX_RATE_WINDOW = 1 days;

    // --------------------------------------------------------------------
    // O-E1 exact-charge reconstruction constants (Phase 8.5.8, O-E1)
    // --------------------------------------------------------------------
    /// @notice EntryPoint v0.7 preamble gas (F_PREAMBLE, 8.5.4
    ///         GAS_METHODOLOGY §4): the gas between `actualGasCost`
    ///         being measured and execution gas starting — measured
    ///         1,257–1,261 gas on the v0.7 binary (max 1,261 taken).
    uint256 public constant OE1_PREAMBLE_GAS = 1_261;

    /// @notice Calibrated account + EntryPoint overhead inside
    ///         `preOpGas` (8.5.4 ACCOUNTING_MODEL §2.3): the account's
    ///         `validateUserOp` gas plus the EntryPoint's
    ///         `_validateAccountPrepayment` /
    ///         `_validateAccountAndPaymasterValidationData` overhead
    ///         plus the unmeasured validation tail (stream binding,
    ///         packing, return) after the `pmValidationGas`
    ///         measurement point. CALIBRATED on the test binary
    ///         (Mock4337Account); see
    ///         tests/regression/Phase858Sergeant1.t.sol. The
    ///         reconstruction's error is only 0.1x this constant's
    ///         miss (the 10% penalty leverage), so a ±100k-gas
    ///         account difference moves the per-op error by at most
    ///         ~10k gas — inside the 11k-gas design budget only
    ///         for accounts near the calibration point. preOpGas
    ///         also varies with account nonce state (8.5.6
    ///         S856-NEW-1, PROVEN: Δ exactly 17,100 gas, nonce 0
    ///         vs nonce 1) — a ±1,710-gas penalty error, absorbed
    ///         in the budget. A production account with materially
    ///         heavier validation MUST be re-calibrated (residual
    ///         risk, see the O-E1 draft). NOTE: 8.5.6's measured
    ///         preOpGas values (63,422 / 46,322) are against
    ///         pinned contracts and do NOT transfer to this tree —
    ///         this constant is calibrated on the shipping binary
    ///         by tests/regression/Phase858Sergeant1.t.sol.
    uint256 public constant OE1_PREOP_ACCOUNT_OVERHEAD_GAS = 40_000;

    /// @notice Post-measurement tail gas inside `postOp`
    ///         (8.5.4 GAS_METHODOLOGY §4): the gas between the late
    ///         `gasleft()` measurement and the EntryPoint's final
    ///         charge — the `settledSpent` SSTORE (~2,900 warm /
    ///         ~22,100 cold-first-write), the `SpendSettled` event,
    ///         the reconstruction computation and the return.
    ///         NOTE: the first-ever-write case is handled separately
    ///         by `OE1_FIRST_WRITE_PREMIUM_GAS` (below) — this
    ///         constant is the WARM tail only. Jointly calibrated
    ///         with `OE1_PREOP_ACCOUNT_OVERHEAD_GAS` on the test
    ///         binary; only their SUM is identified by the drift
    ///         test. CALIBRATION (Phase 8.5.8, this tree,
    ///         Mock4337Account, fee 1 gwei): 7,000 under-counted
    ///         by ~9,000 gas/op (steady-state error 8,983 gas);
    ///         16,000 centres the steady-state error at 883 gas
    ///         and the first-op error at 2,575 gas (first-write
    ///         premium + nonce-0 effect), cumulative SHORT_obs
    ///         after 5 ops 6,107 gwei — all inside the 11,000-gas
    ///         design budget. See
    ///         tests/regression/Phase858Sergeant1.t.sol.
    uint256 public constant OE1_POST_OP_TAIL_GAS = 16_000;

    /// @notice First-write premium for the `settledSpent` SSTORE
    ///         (EIP-2929). The slot is warmed by validation (the
    ///         two-sided check reads it via `expectedDeposit()` in
    ///         the same tx), so the first-ever write (slot still
    ///         zero) costs 20,000 gas and every later write
    ///         (nonzero → nonzero, warm) costs 2,900 — a 17,200-gas
    ///         premium that applies EXACTLY ONCE per paymaster
    ///         (`settledSpent` only ever increases; it is never
    ///         reset). `_recordFundingLedger` adds it when
    ///         `settledSpent == 0` and never again. The 100-gas
    ///         warm-access rounding is absorbed in the calibrated
    ///         tail (negligible vs the 11,000-gas budget).
    uint256 public constant OE1_FIRST_WRITE_PREMIUM_GAS = 17_200;

    /// @notice paymasterAndData layout (v0.7): 20 paymaster + 16
    ///         pmVerificationGasLimit + 16 pmPostOpGasLimit + 32 policyId.
    /// @dev LEGACY layout (84 bytes), kept during the Phase 8.3 (R1)
    ///      migration: `paymasterData = abi.encode(bytes32 policyId)`.
    ///      The legacy path anchors `validUntil` at `block.timestamp +
    ///      validityWindow` and therefore still executes TIMESTAMP in
    ///      validation — safe-mode tracers will flag legacy ops. New
    ///      ops use `PAYMASTER_AND_DATA_LENGTH` (116 bytes) below.
    uint256 internal constant PAYMASTER_AND_DATA_LENGTH_LEGACY = 84;

    /// @notice paymasterAndData layout (v0.7, Phase 8.3 R1): 20 paymaster
    ///         + 16 pmVerificationGasLimit + 16 pmPostOpGasLimit + 64
    ///         paymasterData, where paymasterData =
    ///         `abi.encode(bytes32 policyId, uint48 validUntil)`.
    ///         The validity-window anchor moved OFF-chain: the SDK sets
    ///         `validUntil = now + validityWindow` from its own clock at
    ///         UserOp construction, and the paymaster clamps it to the
    ///         stored expiries (policy / auth / token / stream end) —
    ///         enforced by the EntryPoint (AA32) at inclusion. No
    ///         `block.timestamp` executes on the new-format path.
    uint256 internal constant PAYMASTER_AND_DATA_LENGTH = 116;

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

    /// @notice Canonical EntryPoint v0.7.0 (set at deployment; the
    ///         Atlantic address is 0x0000000071727De22E5E9d8BAf0edAc6f37da032).
    IEntryPointV07 public immutable entryPoint;

    /// @notice Single source of truth for policies, authorization, quota.
    IGasPassRegistry public registry;

    /// @notice Defensive layer (may be address(0) = not configured; the
    ///         paymaster's own pause + local rate-limit fallback apply).
    ISelfDefendingControllerExtended public defender;

    /// @notice Time-based quota controller (may be address(0) = no streams).
    IGasStreamControllerMinimal public streamController;

    /// @notice Reservation ledger (may be address(0) = no reservation
    ///         layer; see header decision 12). When set, validation
    ///         subtracts committed reservations from available quota
    ///         and `postOp` settles the op's reservation against the
    ///         settled cost.
    ISponsorshipReservation public reservation;

    /// @notice Guardian: may pause (emergency), cannot unpause or change config.
    /// @dev Phase 8.4 follow-up (F-GUARD-1): `unpause()` is owner-only —
    ///      a compromised guardian must not be able to undo an
    ///      owner-placed pause. Mirrors the defender, where `unpauseAll`
    ///      and breaker reset are admin-only ("a guardian cannot unpause
    ///      its own trip").
    address public guardian;

    /// @notice Maximum validity window for `validationData.validUntil`
    ///         (seconds). Set at deployment; 5–15 min is the design's
    ///         starting point (ARCHITECTURE.md §7 Q4) — short enough to
    ///         bound the validation-vs-inclusion window, long enough to
    ///         survive bundler queueing.
    uint48 public immutable validityWindow;

    /// @notice (policyId, user) => streamId linked for quota purposes.
    /// @dev Set by the owner when a stream is created for a user under a
    ///      policy; bytes32(0) = no stream (base quota only).
    mapping(bytes32 => mapping(address => bytes32)) public streamOf;

    /// @notice Deployment-wide fee ceiling in wei/gas (Phase 8.5.8,
    ///         B-CONFIGURE §8 — the `feeCeiling` resolution). There is
    ///         NO per-policy `feeCeiling` field anywhere in shipped
    ///         code (zero grep hits); `W'_p`, `H_p`, `C_p`, `T_p` all
    ///         depend on it, so the gate resolves it as ONE constant
    ///         for the whole deployment, set by the owner from the live
    ///         Atlantic base fee at deploy time plus a safety multiple
    ///         and recorded in the deployment record. 0 = UNSET: the
    ///         funding gate fails closed until the owner sets it.
    ///         If the live base fee exceeds it, funding/rebaseline
    ///         reverts (fail-closed) until the constant is re-set.
    uint256 public feeCeiling;

    /// @notice Cumulative paymaster-mediated funding per policy
    ///         (Phase 8.5.8). Written ONLY by `fundPolicy` (the gated
    ///         funding path): the EntryPoint deposit total immediately
    ///         after that funding. Direct `depositTo` inflows and legacy
    ///         `depositToEntryPoint` calls do NOT update it — it is the
    ///         gate's `D0_p` snapshot (8.5.6 arch §3: the deposit at
    ///         funding), not a live balance. A policy funded only via
    ///         legacy paths has snapshot 0.
    mapping(bytes32 => uint256) public fundingSnapshot;

    /// @notice Phase 8.5 (8.5-CRIT-2): per-policy allowlist for this
    ///         paymaster. DEFAULT DENY: a policy sponsors NOTHING
    ///         through this paymaster until the owner explicitly
    ///         allowlists it via `setPolicyAllowed`. This is the
    ///         second, independent gate behind admin-only policy
    ///         creation in the registry — even an admin-created,
    ///         ACTIVE policy whose sponsor authorized the sender
    ///         cannot spend this paymaster's shared EntryPoint
    ///         deposit unless it is on this list. Removing a policy
    ///         from the list takes effect at the NEXT validation
    ///         (an already-validated op still settles per
    ///         Invariant VIII — the money is spent; use pause/revoke
    ///         for an immediate kill, and the allowlist for the
    ///         admission gate). Deployment-time step: after creating
    ///         + activating a policy, the paymaster owner MUST call
    ///         `setPolicyAllowed(policyId, true)` (see
    ///         `scripts/ConfigureGasPass.s.sol`, GASPASS_ALLOWLIST_POLICY,
    ///         and docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md) — policies
    ///         created before this gate existed are DENIED until
    ///         explicitly allowlisted (fail-closed migration).
    mapping(bytes32 => bool) public allowedPolicies;

    /// @notice UserOp hashes already settled in `postOp`
    ///         (idempotency guard — defence-in-depth: canonical
    ///         v0.7.0 calls `postOp` exactly once per op, so this
    ///         guards a hypothetical second call, not an EntryPoint
    ///         retry — there is none).
    mapping(bytes32 => bool) public settled;

    // ------------------------------------------------------------------------
    // Phase 8.5.8 (U-7, §7) — funding ledger (ONE coherent E_p)
    // ------------------------------------------------------------------------
    /// @notice The 8.5.4 design defined `E_p` twice, incompatibly
    ///         (8.5.6 §1), and shipped code had no funding ledger at
    ///         all — every B-FUND v2 variable was a zero-hit grep.
    ///         This ledger fixes ONE definition (8.5.4 ACCOUNTING_MODEL
    ///         §2.2, Definition 1, made coherent):
    ///             E_p = fundedTotal - settledSpent - withdrawnTotal
    ///                 + ledgerAdjustment
    ///         `fundedTotal` (N_p) grows ONLY on the one funding path
    ///         the paymaster observes (`depositToEntryPoint`,
    ///         owner-only). `settledSpent` (X_p) grows ONLY in `postOp`
    ///         by the recorded settled cost. `withdrawnTotal` (W_p)
    ///         grows ONLY in the gated `withdrawFromEntryPoint`.
    ///         A direct `depositTo` (anyone, permissionless) moves
    ///         live `D` but NONE of these — that is exactly what
    ///         `SHORT_obs = E_p - D` detects (see `shortObserved`).
    ///         Stake (`addStake` / `withdrawStake`) is NOT in E_p:
    ///         stake is outside the D_p/F_p accounting (8.5.6 §4,
    ///         S2-N3) and never affects the float.
    uint256 public fundedTotal;
    uint256 public settledSpent;
    uint256 public withdrawnTotal;
    /// @notice Signed re-anchor correction, written ONLY by
    ///         `rebaselineDeposit()` (owner-only, requires paused).
    ///         Lets the owner re-anchor E_p to live D after
    ///         investigating a halt, absorbing drift (postOp reserve
    ///         over-record) or adopting a small surplus as a logged
    ///         funding event. Never written by any spending path.
    int256 public ledgerAdjustment;
    /// @notice The ONE policy bound to this paymaster (1:1 topology,
    ///         8.5.5 §8.2). Set lazily on the first
    ///         `setPolicyAllowed(policyId, true)`; a second, different
    ///         policy can never be allowlisted while the bound policy
    ///         is live (it must be REVOKED first, which releases the
    ///         binding). `bytes32(0)` = no policy bound yet. The
    ///         registry enforces the same 1:1 at activation
    ///         (`paymasterPolicy`); the two records must agree — a
    ///         mismatch reverts in `rebaselineDeposit`'s 1:1 check.
    bytes32 public boundPolicyId;

    /// @notice Phase 8.3 (R1): whether the legacy 84-byte
    ///         `paymasterAndData` format (`abi.encode(policyId)` only)
    ///         is still accepted. True during the migration window
    ///         (default); the owner flips it to false once the SDK has
    ///         shipped the 116-byte format, after which legacy ops are
    ///         rejected with `InvalidPaymasterData`. Legacy ops execute
    ///         TIMESTAMP in validation and are safe-mode-incompatible
    ///         by design — this flag is the time-box, not a permanent
    ///         dual-format commitment.
    bool public legacyPaymasterDataAllowed = true;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event RegistryUpdated(address indexed oldRegistry, address indexed newRegistry);
    event DefenderUpdated(address indexed oldDefender, address indexed newDefender);
    event StreamControllerUpdated(address indexed oldController, address indexed newController);
    event ReservationContractUpdated(address indexed oldReservation, address indexed newReservation);
    event GuardianUpdated(address indexed oldGuardian, address indexed newGuardian);
    event StreamLinked(bytes32 indexed policyId, address indexed user, bytes32 indexed streamId);
    event StreamUnlinked(bytes32 indexed policyId, address indexed user);
    event SpendSettled(
        bytes32 indexed policyId,
        address indexed user,
        bytes32 indexed userOpHash,
        PostOpMode mode,
        uint256 actualGasCost,
        uint256 streamPortion,
        uint256 basePortion,
        /// @notice Conservative postOp gas reserve charged to the
        ///         ledgers with this settlement, in wei
        ///         (`postOpGasReserve` gas units × the EntryPoint's
        ///         `actualUserOpFeePerGas`). Invariant: streamPortion +
        ///         basePortion == actualGasCost + postOpGasReserveCost.
        ///         The reserve is what the EntryPoint charges the
        ///         paymaster deposit for postOp gas but never passes
        ///         into `postOp` (Finding 1, Phase 7).
        uint256 postOpGasReserveCost
    );
    event SpendRecordFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    /// @notice Phase 8.5 (8.5-LOW-10): the stream portion of a settled
    ///         spend could not be recorded against the registry's
    ///         daily ledger (`recordStreamDailySpend` failed). The
    ///         base record above is authoritative for quota/budget;
    ///         this event is the ONLY record that the daily ledger
    ///         understates the day's spend by `amount` — monitoring
    ///         must reconcile the daily ledger against `SpendSettled`
    ///         + this event, never against `SpendSettled` alone.
    event StreamDailySpendRecordFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    event ReservationSettleFailed(bytes32 indexed userOpHash, bytes reason);
    event DefenderReportFailed(bytes32 indexed policyId, address indexed user, string what);
    event DepositFunded(address indexed from, uint256 amount, uint256 depositAfter);
    event DepositWithdrawn(address indexed to, uint256 amount, uint256 depositAfter);
    /// @notice Mediated funding, per policy (8.5.6 §9 change 9):
    ///         `policyId` is the paymaster's live-bound policy
    ///         (`bytes32(0)` when funding precedes binding, e.g.
    ///         bootstrap funding). `netFunded` is the SIGNED
    ///         cumulative net mediated flow
    ///         `fundedTotal - withdrawnTotal` in this implementation's
    ///         cumulative decomposition (the spec's since-reset `N_p`
    ///         is `netFunded - D0_p + ledgerAdjustment` at the last
    ///         rebaseline; the identity
    ///         `E_p = fundedTotal - withdrawnTotal + ledgerAdjustment
    ///         - settledSpent ≡ D0_p + N_p - X_p` is the D-3
    ///         equivalence — see the funding-ledger header).
    event DepositRecorded(bytes32 indexed policyId, uint256 amount, int256 netFunded);
    /// @notice Gated EntryPoint withdrawal, per policy (8.5.6 §9
    ///         change 10). The recipient is always the custody
    ///         recipient by construction (no `to` parameter exists);
    ///         `policyId` is the bound policy (`bytes32(0)` while
    ///         unbound).
    event WithdrawalRecorded(bytes32 indexed policyId, uint256 amount, uint256 depositAfter);
    /// @notice Phase 8.5.8 (U-7, §7): the funding ledger moved.
    ///         Emitted by `depositToEntryPoint` (credit),
    ///         `withdrawFromEntryPoint` (debit) and `postOp`
    ///         (settlement debit) — the three ledger writes. A direct
    ///         `depositTo` emits NOTHING here: the EntryPoint's own
    ///         `Deposited` event is the only record, and no contract
    ///         reads it (8.5.5 §5.2). Off-chain monitors must treat a
    ///         `D` increase with no `FundingLedgerUpdated` as a
    ///         direct-deposit tripwire.
    event FundingLedgerUpdated(uint256 fundedTotal, uint256 settledSpent, uint256 withdrawnTotal, int256 expectedDeposit);
    /// @notice Phase 8.5.8 (U-7, §7.4): the owner re-anchored the
    ///         ledger to the live deposit (a funding event, never a
    ///         silent absorb). `adoptedSurplus` is the unattributed
    ///         surplus adopted as funded (0 when the re-anchor only
    ///         corrected over-record drift); `adjustment` is the
    ///         signed correction applied to `ledgerAdjustment`.
    event DepositRebaselined(int256 expectedBefore, uint256 depositLive, int256 adjustment, uint256 adoptedSurplus);
    /// @notice Phase 8.5.8 (U-7, §8.2): the 1:1 binding was released
    ///         and a new policy bound (the old policy was REVOKED).
    event PolicyRebound(bytes32 indexed oldPolicyId, bytes32 indexed newPolicyId);
    /// @notice Phase 8.5.8: the deployment-wide fee ceiling changed.
    event FeeCeilingUpdated(uint256 oldCeiling, uint256 newCeiling);
    /// @notice Phase 8.5.8: a gated funding landed. `depositAfter` is
    ///         the live EntryPoint deposit total (the new `D0_p`
    ///         snapshot for this policy, also stored in
    ///         `fundingSnapshot[policyId]`).
    event PolicyFunded(bytes32 indexed policyId, address indexed from, uint256 amount, uint256 depositAfter);
    event StakeAdded(uint256 amount, uint32 unstakeDelaySec);
    event NativeWithdrawn(address indexed to, uint256 amount);
    /// @notice Phase 8.3 (R1): the legacy 84-byte `paymasterData`
    ///         migration flag changed. `false` means legacy ops are now
    ///         rejected (migration complete).
    event LegacyPaymasterDataAllowedUpdated(bool allowed);
    /// @notice Phase 8.3 (R9): `postOp` settled a UserOp whose policy /
    ///         authorization / entitlement stored status had changed
    ///         between validation and inclusion (pause, revoke, or
    ///         transfer). The spend is STILL recorded in full
    ///         (Invariant VIII — the money is spent; recording is
    ///         mandatory); this event is the monitoring tripwire, not a
    ///         revert and not a skipped settlement. `reason` is one of
    ///         "policy inactive" / "authorization revoked" /
    ///         "entitlement invalid" (first failing check, in that
    ///         order). Expiry changes are NOT reported here — expiry is
    ///         enforced by `validUntil` (EntryPoint AA32) at inclusion.
    event SpendSettledAfterRevoke(
        bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, string reason
    );
    /// @notice Phase 8.5 (8.5-CRIT-2): the paymaster's per-policy
    ///         allowlist changed for `policyId`. `allowed == true`
    ///         admits the policy to sponsorship (subject to every
    ///         other validation check); `false` denies it.
    event PolicyAllowlistUpdated(bytes32 indexed policyId, bool allowed);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    error InvalidValidityWindow(uint48 window);
    /// @notice Phase 8.5 (8.5-MED-1): `addStake` value is below the
    ///         safe-mode minimum (`MIN_STAKE_WEI`).
    error StakeBelowMinimum(uint256 staked, uint256 minimum);
    /// @notice Phase 8.5 (8.5-MED-1): `addStake` unstake delay is
    ///         below the safe-mode minimum (`MIN_UNSTAKE_DELAY_SEC`).
    error UnstakeDelayBelowMinimum(uint32 delaySec, uint32 minimum);
    error PaymasterPaused();
    error DefenderHalted();
    error CallerNotEntryPoint();
    error InvalidPaymasterData();
    error WrongPaymasterInData(address expected, address actual);
    error PolicyNotActive(bytes32 policyId);
    error WrongPaymasterBound(bytes32 policyId, address expected, address actual);
    /// @notice Phase 8.5 (8.5-CRIT-2): the policy is not on this
    ///         paymaster's allowlist (`allowedPolicies`). The policy
    ///         may be ACTIVE in the registry and bound to this
    ///         paymaster, but the paymaster owner has not (or no
    ///         longer) allowlisted it, so it cannot spend the shared
    ///         EntryPoint deposit. Ask the paymaster owner to call
    ///         `setPolicyAllowed(policyId, true)`.
    error PolicyNotAllowlisted(bytes32 policyId);
    error UserNotAuthorized(bytes32 policyId, address user);
    error EntitlementInvalid(bytes32 policyId, address user);
    error UnknownExecutionShape();
    error EmptyCallData();
    error BatchLengthMismatch();
    error TargetNotAllowed(address target);
    error SelectorNotAllowed(bytes4 selector);
    error ProtectedTarget(address target);
    error GasBoundExceeded(uint256 totalGasLimit, uint256 maxGasPerTx);
    error CallGasLimitExceeded(uint256 callGasLimit, uint256 cap);
    error VerificationGasLimitExceeded(uint256 verificationGasLimit, uint256 cap);
    error PreVerificationGasExceeded(uint256 preVerificationGas, uint256 cap);
    /// @notice The UserOp declares less paymaster-verification gas
    ///         than the measured floor: validation could not complete
    ///         inside the declared limit (AA33 at inclusion), so the
    ///         op is rejected here instead of failing at settlement.
    error PmVerificationGasTooLow(uint256 declared, uint256 floor);
    /// @notice The UserOp declares less postOp gas than the measured
    ///         floor: `postOp` could not complete inside the declared
    ///         limit, so settlement would fail and the spend would go
    ///         unrecorded (Finding 1). Rejected at validation.
    error PmPostOpGasTooLow(uint256 declared, uint256 floor);
    error MaxSpendPerTxExceeded(uint256 worstCaseCost, uint256 maxSpendPerTx);
    error InsufficientQuota(uint256 worstCaseCost, uint256 available);
    error InsufficientDailySpend(uint256 worstCaseCost, uint256 available);
    error InsufficientBudget(uint256 worstCaseCost, uint256 available);
    error GlobalCapExceeded(uint256 worstCaseCost);
    /// @notice Phase 8.5.8 (B-CONFIGURE FG-1–FG-11): the funding gate
    ///         rejected a funding. `reason` is the machine-readable
    ///         rule id (see `_fundingGateReason`); the full rule text
    ///         lives in the gate's documentation. Any rejection reverts
    ///         the funding — there is no partial funding.
    error FundingGateRejected(bytes32 policyId, string reason);
    /// @notice The funding gate was asked about a policy this paymaster
    ///         does not fund (no binding recorded in the registry).
    error FundingNoPolicyBound();
    /// @notice The defender's parameters could not be read (codeless
    ///         or non-conforming defender address).
    error FundingDefenderUnreadable(bytes32 policyId);
    error RateLimited(bytes32 policyId, address user);
    error DefenderQuotaCheckFailed(bytes32 policyId, address user);
    error DirectSponsorshipNotSupported();
    /// @notice A stream is linked for (policy, user) but no stream
    ///         controller is configured (address(0)) or it has no code.
    error StreamControllerNotConfigured();
    /// @notice The configured stream controller does not behave like a
    ///         GasStreamController (its `authorizedSpenders` read failed).
    error StreamControllerInvalid();
    /// @notice The paymaster is not an authorized spender on the stream
    ///         controller — the `setSpender(paymaster, true)` wiring step
    ///         was missed or revoked.
    error StreamSpenderNotAuthorized(bytes32 streamId, address spender);
    /// @notice The linked stream does not exist or cannot be read.
    error StreamNotFound(bytes32 streamId);
    /// @notice The mandatory stream debit in `postOp` failed; the
    ///         settlement reverts instead of falling back to the base ledger.
    error StreamDebitFailed(bytes32 streamId, uint256 amount);
    /// @notice A reservation contract is configured but has no code
    ///         (not deployed / wrong address) at validation time.
    error ReservationNotConfigured();
    /// @notice The EntryPoint address has no code (not deployed / wrong
    ///         address). `getDepositInfo()` fails closed with this error
    ///         instead of returning a fabricated zero record — stake /
    ///         deposit information that cannot be verified must never be
    ///         reported as "unstaked but usable" (Phase 8.3, Phase 4).
    error EntryPointNotConfigured();
    /// @notice A configured reservation contract could not be read at
    ///         validation time (fail-closed: quota must never be
    ///         overstated by ignoring committed reservations).
    error ReservationReadFailed(bytes32 policyId, address user);
    /// @notice Phase 8.5 (8.5-LOW-7): the reservation layer is wired
    ///         but its `reservationExpiry` read failed or is not
    ///         implemented (foreign / pre-fix contract). The F-EPOCH-1
    ///         `validUntil` clamp depends on this read, so a
    ///         mandatory policy's op reverts fail-closed instead of
    ///         being admitted unclamped.
    error ReservationExpiryReadFailed(bytes32 userOpHash);
    /// @notice Phase 8.4: the policy requires a mandatory pre-reservation
    ///         (`policy.requiresReservation == true`) but no VALID
    ///         reservation exists for this UserOp hash. "Valid" means
    ///         Pending/Reserved, bound to exactly this (policy, user),
    ///         committed for at least the op's worst-case cost, and
    ///         unexpired by the stored hour epoch. Covers missing,
    ///         wrong-policy/user, terminal (Settled/Released/Failed),
    ///         expired, and under-reserved cases — all fail closed.
    error ReservationRequired(bytes32 policyId, bytes32 userOpHash);
    /// @notice Phase 8.5.8 (U-7, §7.1, lower side): the ledger
    ///         expects less deposit than the EntryPoint holds —
    ///         unattributed money entered the deposit (direct
    ///         `depositTo`, i.e. 8.5.5 test 1) by more than the dust
    ///         tolerance δ. Validation halts; the surplus is
    ///         unspendable until the owner pauses and reconciles via
    ///         `rebaselineDeposit()`.
    error UnaccountedSurplus(int256 shortObserved, uint256 delta);
    /// @notice Phase 8.5.8 (U-7, §7.1, upper side): the ledger
    ///         expects more deposit than the EntryPoint holds —
    ///         unaccounted outflow (charges never recorded in the
    ///         ledger) above the halt bound. Validation halts.
    error UnaccountedShortfall(int256 shortObserved, uint256 haltBound);
    /// @notice Phase 8.5.8 (U-7, §7.2): the op's worst-case cost
    ///         does not fit the attributable float (`E_p - R - H`).
    ///         Direct deposits cannot buy sponsored ops: they raise
    ///         live `D` but not `E_p`, so this cap never counts them.
    error InsufficientAttributableFloat(uint256 worstCaseCost, uint256 available);
    /// @notice Phase 8.5.8 (U-7, §7.2): a discretionary EntryPoint
    ///         withdrawal exceeds `min(allowLedger, allowLive)` — a
    ///         direct deposit can never inflate what a withdrawal may
    ///         take (8.5.5 test 5, post-fix).
    error WithdrawalExceedsAttributableFloat(uint256 amount, uint256 allowance);
    /// @notice Phase 8.5.8 (U-7, §6.4/§6.6): a discretionary
    ///         withdrawal named a recipient other than the custody
    ///         address (the bound policy's sponsor, or the owner
    ///         while no policy is bound). The masker cannot recover
    ///         a direct deposit to an arbitrary `to` (8.5.5 test 7,
    ///         post-fix).
    error WithdrawalCustodyViolation(address to, address custody);
    /// @notice Phase 8.5.8 (U-7, §8.2): a second, different policy
    ///         was allowlisted while this paymaster is already bound
    ///         to a live policy. One paymaster funds at most one
    ///         policy at a time.
    error PolicyBindingConflict(bytes32 boundPolicyId, bytes32 policyId);
    /// @notice Phase 8.5.6 §9 change 13 / schema M-05: `false -> true`
    ///         on the allowlist is frozen while a policy is bound and
    ///         the live deposit is non-zero. `deposit` is the live
    ///         `D_p` at the attempt. `true -> false` (emergency
    ///         cutoff) is never frozen.
    error PolicyAllowlistFrozenWhileFunded(bytes32 policyId, uint256 deposit);
    /// @notice Phase 8.5.8 (U-7, §7.4): `rebaselineDeposit()` must
    ///         run while the paymaster is paused (pause → rebaseline
    ///         → unpause). Re-anchoring live sponsorship would let a
    ///         surplus be adopted while ops are still validating
    ///         against the old anchor.
    error RebaselineRequiresPause();
    /// @notice Phase 8.5.8 (U-7, §6.6): a native withdrawal exceeds
    ///         the paymaster's own PHRS balance.
    error InsufficientNativeBalance(uint256 amount, uint256 balance);
    /// @notice Phase 8.5.8 (U-7, §7.4): the bound policy no longer
    ///         names this paymaster in the registry, so the 1:1
    ///         binding the funding ledger relies on is broken.
    error PolicyBindingBroken(bytes32 boundPolicyId);
    /// @notice Phase 8.5.8 (U-7): the registry address is unset or
    ///         has no code, so a registry-dependent funding read
    ///         (custody, 1:1 binding) cannot be evaluated. Fails
    ///         closed instead of assuming an owner/sponsor.
    error RegistryNotConfigured();

    // ------------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------------

    modifier onlyOwnerOrGuardian() {
        if (msg.sender != owner() && msg.sender != guardian) revert Ownable.OwnableUnauthorizedAccount(msg.sender);
        _;
    }

    // ------------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------------

    /// @param entryPoint_ Canonical EntryPoint v0.7.0 address.
    /// @param registry_ GasPassRegistry address (required).
    /// @param defender_ SelfDefendingController address (may be 0).
    /// @param streamController_ GasStreamController address (may be 0).
    /// @param owner_ Admin (policy ops, config, funding).
    /// @param guardian_ Emergency pause role (may be 0).
    /// @param validityWindow_ Seconds for `validationData.validUntil`
    ///        (60–3600). Starting point per design: 900 (15 min).
    constructor(
        address entryPoint_,
        address registry_,
        address defender_,
        address streamController_,
        address owner_,
        address guardian_,
        uint48 validityWindow_
    ) Ownable(owner_) {
        if (entryPoint_ == address(0)) revert ZeroAddress();
        if (registry_ == address(0)) revert ZeroAddress();
        if (owner_ == address(0)) revert ZeroAddress();
        if (validityWindow_ < 60 || validityWindow_ > 3600) revert InvalidValidityWindow(validityWindow_);
        entryPoint = IEntryPointV07(entryPoint_);
        registry = IGasPassRegistry(registry_);
        defender = ISelfDefendingControllerExtended(defender_);
        streamController = IGasStreamControllerMinimal(streamController_);
        // guardian_ == address(0) intentionally means "no guardian";
        // the guard makes the zero case explicit (guardian defaults to 0).
        if (guardian_ != address(0)) guardian = guardian_;
        validityWindow = validityWindow_;
    }

    // ------------------------------------------------------------------------
    // Admin / config
    // ------------------------------------------------------------------------

    /// @notice Accept native PHRS sent directly to the paymaster.
    /// @dev Funds must be forwarded to the EntryPoint via
    ///      `depositToEntryPoint` — the EntryPoint only charges the
    ///      paymaster's deposit, never this contract's raw balance.
    receive() external payable {}

    /// @notice Point at a (re)deployed registry.
    function setRegistry(address registry_) external onlyOwner {
        if (registry_ == address(0)) revert ZeroAddress();
        address oldRegistry = address(registry);
        registry = IGasPassRegistry(registry_);
        emit RegistryUpdated(oldRegistry, registry_);
    }

    /// @notice Point at a (re)deployed SelfDefendingController (or 0).
    function setDefender(address defender_) external onlyOwner {
        // address(0) is intentionally allowed: it means "no defender configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldDefender = address(defender);
        defender = ISelfDefendingControllerExtended(defender_);
        emit DefenderUpdated(oldDefender, defender_);
    }

    /// @notice Point at a (re)deployed GasStreamController (or 0).
    function setStreamController(address streamController_) external onlyOwner {
        // address(0) is intentionally allowed: it means "no streams configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldController = address(streamController);
        streamController = IGasStreamControllerMinimal(streamController_);
        emit StreamControllerUpdated(oldController, streamController_);
    }

    /// @notice Point at a (re)deployed SponsorshipReservation (or 0).
    /// @dev address(0) disables the reservation layer entirely:
    ///      validation and settlement behave exactly as before the
    ///      layer existed. Takes effect at the NEXT validation.
    function setReservation(address reservation_) external onlyOwner {
        // address(0) is intentionally allowed: it means "no reservations configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldReservation = address(reservation);
        reservation = ISponsorshipReservation(reservation_);
        emit ReservationContractUpdated(oldReservation, reservation_);
    }

    /// @notice Phase 8.5 (8.5-CRIT-2): admit or remove a policy from
    ///         this paymaster's sponsorship allowlist. Owner-only.
    /// @dev DEFAULT DENY: `allowedPolicies[policyId]` starts false
    ///      for every policy, including policies created before this
    ///      gate existed. A policy spends this paymaster's shared
    ///      EntryPoint deposit ONLY while allowlisted here AND active
    ///      in the registry AND bound to this paymaster (checked in
    ///      `_checkPolicyAndAuthorization`, check 3).
    ///      Fail-closed against operator error: allowlisting (`allowed
    ///      == true`) requires the policy to EXIST in the registry
    ///      and to be bound to THIS paymaster — `registry.getPolicy`
    ///      reverts `PolicyNotFound` for an unknown id, and a
    ///      mismatched binding reverts `WrongPaymasterBound`. A
    ///      typo'd id or a policy bound to another paymaster can
    ///      never be silently "allowlisted". Removing a policy
    ///      (`allowed == false`) needs no such check: denial is
    ///      always safe, including for ids that never existed.
    ///      Takes effect at the NEXT validation.
    function setPolicyAllowed(bytes32 policyId, bool allowed) external onlyOwner {
        if (allowed) {
            SponsorshipPolicy memory policy = registry.getPolicy(policyId);
            if (policy.paymaster != address(this)) {
                revert WrongPaymasterBound(policyId, address(this), policy.paymaster);
            }
            // Phase 8.5.6 §9 change 13 / schema M-05: freeze
            // direction split. `false -> true` is frozen while a
            // policy is already bound AND the live deposit is
            // non-zero: a funded unit's allowlist cannot be swapped
            // or re-enabled over live funds (the emergency cutoff
            // below is one-way while funded — restoring sponsorship
            // requires draining first, so a cutoff can never be
            // silently undone). The INITIAL binding
            // (`boundPolicyId == 0`) is never frozen: the §5
            // procedure allowlists before funding, and pre-funded
            // units (bootstrap / legacy flow, where the deposit
            // pre-dates the first binding) must be able to take
            // their first binding. "While funded" is therefore read
            // as "a policy is bound and D_p > 0", not "D_p > 0"
            // alone — the bare-deposit reading would freeze the
            // first binding of every pre-funded unit.
            if (boundPolicyId != bytes32(0)) {
                uint256 depositLive = getDeposit();
                if (depositLive > 0) {
                    revert PolicyAllowlistFrozenWhileFunded(policyId, depositLive);
                }
            }
            // Phase 8.5.8 (U-7, §8.2; 8.5.6 §9 change 1): 1:1
            // topology, enforced at the allowlist — the second,
            // independent gate behind admin-only creation. The first
            // allowlisted policy binds this paymaster; a second,
            // different policy can never be allowlisted. The binding
            // is set once, forever (mirroring the registry's
            // never-cleared `paymasterPolicy`): a REVOKED bound
            // policy does NOT release it — the paymaster can never
            // be re-bound, because the registry can never create a
            // second policy on it and `WrongPaymasterBound` above
            // already rejects any policy bound elsewhere. The only
            // release is a registry read failure (e.g. the paymaster
            // was re-pointed at a new registry via `setRegistry`):
            // an unknown bound id cannot be a live binding, and
            // treating it as live would brick every rebind (and,
            // via custody, every withdrawal) with no recovery path.
            if (boundPolicyId == bytes32(0)) {
                boundPolicyId = policyId;
            } else if (boundPolicyId != policyId) {
                bool released = false;
                try registry.getPolicy(boundPolicyId) returns (SponsorshipPolicy memory bound) {
                    // The registry knows the bound id: the binding
                    // stands. `bound.status` is deliberately NOT a
                    // release condition — even a REVOKED bound
                    // policy holds its paymaster forever (§9 change 1).
                    released = bound.policyId != boundPolicyId;
                } catch {
                    released = true;
                }
                if (released) {
                    bytes32 oldPolicyId = boundPolicyId;
                    boundPolicyId = policyId;
                    emit PolicyRebound(oldPolicyId, policyId);
                } else {
                    revert PolicyBindingConflict(boundPolicyId, policyId);
                }
            }
        }
        allowedPolicies[policyId] = allowed;
        emit PolicyAllowlistUpdated(policyId, allowed);
    }

    /// @notice Phase 8.3 (R1): allow or reject the legacy 84-byte
    ///         `paymasterAndData` format. Set to false once the SDK has
    ///         shipped the 116-byte format (migration complete) — legacy
    ///         ops are then rejected with `InvalidPaymasterData`.
    ///         Re-enabling (true) is permitted but re-opens the
    ///         TIMESTAMP validation path for legacy ops; it is an ops
    ///         decision, logged by the event.
    function setLegacyPaymasterDataAllowed(bool allowed) external onlyOwner {
        legacyPaymasterDataAllowed = allowed;
        emit LegacyPaymasterDataAllowedUpdated(allowed);
    }

    /// @notice Set the emergency guardian (may be 0 to disable).
    function setGuardian(address guardian_) external onlyOwner {
        address oldGuardian = guardian;
        // Both branches check guardian_ against address(0) explicitly:
        // zero intentionally clears (disables) the guardian.
        if (guardian_ == address(0)) {
            guardian = address(0);
        } else {
            guardian = guardian_;
        }
        emit GuardianUpdated(oldGuardian, guardian_);
    }

    /// @notice Link a stream to (policy, user) for quota purposes.
    /// @dev The stream itself is created in the GasStreamController by
    ///      its owner; this only records which stream the paymaster must
    ///      read/debit for this user under this policy. The wiring is
    ///      enforced when the link is USED, not here: validation reverts
    ///      if the controller is missing/codeless, the paymaster is not
    ///      an authorized spender, or the stream is unreadable, and
    ///      `postOp` reverts if the stream debit fails — so link the
    ///      stream AND authorize the paymaster via
    ///      `stream.setSpender(paymaster, true)` before sponsoring, or
    ///      every UserOp under this link is denied (remediation defect 1).
    ///      The link takes effect at the NEXT validation: a UserOp
    ///      already validated settles against the stream pinned in its
    ///      context, not against a stream linked afterwards (R-1).
    ///      Cancelling the stream does NOT unlink it — a cancelled link
    ///      authorizes base-only for future ops until `clearStream` is
    ///      called; an op validated before the cancellation reverts at
    ///      settlement instead of falling back to base (R-1).
    function setStream(bytes32 policyId, address user, bytes32 streamId) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        streamOf[policyId][user] = streamId;
        emit StreamLinked(policyId, user, streamId);
    }

    /// @notice Unlink a stream from (policy, user) (base quota only).
    /// @dev Takes effect at the NEXT validation: a UserOp already
    ///      validated against the stream still settles against it in
    ///      `postOp` (the stream is pinned in the validation context),
    ///      so unlinking cannot reroute an in-flight op onto the base
    ///      ledger (R-1). Use this after `cancelStream` to remove the
    ///      stale link; until then a cancelled link simply contributes
    ///      0 quota and future ops are authorized base-only.
    function clearStream(bytes32 policyId, address user) external onlyOwner {
        streamOf[policyId][user] = bytes32(0);
        emit StreamUnlinked(policyId, user);
    }

    /// @notice Emergency pause: rejects ALL UserOps (validation step 1).
    function pause() external onlyOwnerOrGuardian {
        _pause();
    }

    /// @notice Resume after a pause. OWNER-ONLY (Phase 8.4 follow-up,
    ///         F-GUARD-1): a guardian can pause but cannot unpause — a
    ///         compromised guardian must not undo an owner-placed pause.
    ///         The owner can re-pause and revoke the guardian via
    ///         `setGuardian` (owner-only).
    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------------
    // Funding gate (Phase 8.5.8, B-CONFIGURE FG-1–FG-11)
    // ------------------------------------------------------------------------
    /// @notice Set the deployment-wide fee ceiling (wei/gas) used by
    ///         the funding gate's sizing math. Owner-only. 0 = UNSET
    ///         (the gate fails closed until set). Set from the live
    ///         Atlantic base fee at deploy time plus a safety multiple
    ///         and record the value in the deployment record (8.5.6
    ///         schema §8). Re-setting it does NOT re-run the gate on
    ///         already-funded policies — it applies to the next funding
    ///         or rebaseline only.
    function setFeeCeiling(uint256 newCeiling) external onlyOwner {
        uint256 oldCeiling = feeCeiling;
        feeCeiling = newCeiling;
        emit FeeCeilingUpdated(oldCeiling, newCeiling);
    }

    /// @notice Derive the funding quantities for a policy at a given
    ///         deposit total, WITHOUT comparing them to the defender's
    ///         stored values. Pure sizing (8.5.6 schema §7, re-anchored):
    ///         `WORST_p = maxSpendPerTx`; `W'_p = WORST_p + ADDON_GAS
    ///         × FEE_CEILING`; `H_p = W'_p + MASKING_BOUND`;
    ///         `C_p = D0_p − H_p`; `T_p = ⌊4·C_p / (5·W_def)⌋` where
    ///         `W_def` is the DEFENDER's `spendRateWindow`, never the
    ///         policy's `windowSeconds`. Reverts `FundingGateRejected`
    ///         with the failing rule id when the inputs cannot be sized
    ///         (zero cap, unset fee ceiling, base fee above the ceiling,
    ///         deposit below the floor, unreadable defender window).
    ///         `maxAttemptsPerWindow` is deliberately NOT part of the
    ///         derivation: 0 = disabled is shipped semantics, and the
    ///         attempt cap is an operator choice, not a sizing input.
    function fundingDerivation(bytes32 policyId, uint256 depositTotal)
        external
        view
        returns (
            uint256 worst,
            uint256 worstPrime,
            uint256 holdback,
            uint256 cap,
            uint256 threshold,
            uint256 window
        )
    {
        string memory reason;
        (worst, worstPrime, holdback, cap, threshold, window, reason) =
            _deriveFunding(policyId, depositTotal);
        if (bytes(reason).length != 0) revert FundingGateRejected(policyId, reason);
    }

    /// @notice Non-reverting funding-gate diagnostic for scripts and
    ///         the deployment procedure. `additionalAmount` is the
    ///         funding that WOULD be added (0 = "is the current deposit
    ///         sufficient?"). Returns `(true, "")` when every FG rule
    ///         passes for `policyId` at `current deposit +
    ///         additionalAmount`, else `(false, <rule id>)`. The rule
    ///         ids are the same strings `_requireFundingGate` reverts
    ///         with. This function never moves funds.
    function checkFundingGate(bytes32 policyId, uint256 additionalAmount)
        external
        view
        returns (bool ok, string memory reason)
    {
        uint256 newTotal = entryPoint.balanceOf(address(this)) + additionalAmount;
        reason = _fundingGateReason(policyId, newTotal);
        return (bytes(reason).length == 0, reason);
    }

    /// @notice Gated funding (Phase 8.5.8): run the funding gate for
    ///         `policyId` at the new deposit total, then forward
    ///         `amount` of this contract's PHRS balance into the
    ///         EntryPoint deposit. This is the ONLY funding path the
    ///         per-policy deployment procedure uses. On success it
    ///         records `fundingSnapshot[policyId]` (the new `D0_p`).
    ///         Every top-up re-runs the gate against the CURRENT policy
    ///         and defender params (FG-11) — a top-up that would violate
    ///         any rule reverts, so the operator must re-derive `C_p` /
    ///         `T_p` and update the defender BEFORE topping up.
    function fundPolicy(bytes32 policyId, uint256 amount) external nonReentrant onlyOwner {
        if (amount == 0) revert FundingGateRejected(policyId, "amount-zero");
        _requireFundingGate(policyId, amount);
        entryPoint.depositTo{value: amount}(address(this));
        uint256 depositAfter = entryPoint.balanceOf(address(this));
        fundingSnapshot[policyId] = depositAfter;
        // Keep the §7 funding ledger (Sergeant 2) coherent: a gated
        // funding is paymaster-mediated funding, so it grows
        // `fundedTotal` exactly like the legacy path. Without this,
        // the two-sided validation check would read SHORT_obs = -D
        // (unaccounted surplus) and halt every validation on a
        // gated-funded unit.
        fundedTotal += amount;
        // forge-lint: disable-next-line(reentrancy-events)
        emit FundingLedgerUpdated(fundedTotal, settledSpent, withdrawnTotal, expectedDeposit());
        // forge-lint: disable-next-line(reentrancy-events)
        emit DepositRecorded(policyId, amount, int256(fundedTotal) - int256(withdrawnTotal));
        // forge-lint: disable-next-line(reentrancy-events)
        emit PolicyFunded(policyId, msg.sender, amount, depositAfter);
    }

    /// @notice Reverting gate check used by `fundPolicy` and by the
    ///         legacy `depositToEntryPoint` once a unit is configured.
    function _requireFundingGate(bytes32 policyId, uint256 additionalAmount) internal view {
        uint256 newTotal = entryPoint.balanceOf(address(this)) + additionalAmount;
        string memory reason = _fundingGateReason(policyId, newTotal);
        if (bytes(reason).length != 0) revert FundingGateRejected(policyId, reason);
    }

    /// @notice The full gate as a reason string: "" = pass. Single
    ///         source of truth for `checkFundingGate` (diagnostic) and
    ///         `_requireFundingGate` (reverting). Rule ids, in check
    ///         order (FG numbers per 8.5.6 schema §10):
    ///         unknown-policy, wrong-paymaster-bound, maxSpendPerTx-zero
    ///         (FG-1), maxGasPerTx-zero (FG-2), window-without-limit
    ///         (FG-3), expiry-in-past (FG-4), requiresReservation-false
    ///         (FG-8), defender-zero (FG-9), feeCeiling-unset /
    ///         feeCeiling-overflow / basefee-above-feeCeiling (§8),
    ///         worstPrime-overflow / holdback-overflow,
    ///         defender-unreadable / defender-window-zero /
    ///         defender-window-too-long, deposit-below-floor (FG-6),
    ///         cap-overflow, defender-cap-zero /
    ///         defender-threshold-zero / defender-cap-mismatch /
    ///         defender-threshold-mismatch (FG-5).
    ///         NOT checked here (documented gaps): direct `depositTo`
    ///         inflows (U-1, unpreventable — the gate bounds what can
    ///         be SPENT/WITHDRAWN as attributed funding only via the
    ///         §7 treatment, which is not in this contract);
    ///         `maxAttemptsPerWindow` (0 = disabled by design);
    ///         `reservation == 0` (FG-10: PERMITTED — reservation-less
    ///         funded units are legitimate).
    function _fundingGateReason(bytes32 policyId, uint256 newTotal)
        internal
        view
        returns (string memory)
    {
        (uint256 cap, uint256 threshold, string memory reason) =
            _deriveFundingChecked(policyId, newTotal);
        if (bytes(reason).length != 0) return reason;
        (uint256 actualCap, uint256 actualThreshold) = _defenderCapAndThreshold(policyId);
        // _defenderCapAndThreshold reverts FundingDefenderUnreadable
        // when the defender cannot be read, so reaching here means
        // both reads succeeded.
        if (actualCap == 0) return "defender-cap-zero";
        if (actualThreshold == 0) return "defender-threshold-zero";
        if (actualCap != cap) return "defender-cap-mismatch";
        if (actualThreshold != threshold) return "defender-threshold-mismatch";
        return "";
    }

    /// @notice Sizing half of the gate: reads the policy and the
    ///         defender's window, derives (cap, threshold) and returns
    ///         the first failing rule id, or "" on success. Never
    ///         reverts for a rule failure (only for an unreadable
    ///         defender, via FundingDefenderUnreadable — the defender
    ///         read is a view on a possibly non-conforming address).
    function _deriveFundingChecked(bytes32 policyId, uint256 newTotal)
        internal
        view
        returns (uint256 cap, uint256 threshold, string memory reason)
    {
        (, , , cap, threshold, , reason) = _deriveFunding(policyId, newTotal);
    }

    /// @notice Core derivation. Returns (worst, worstPrime, holdback,
    ///         cap, threshold, window, reason); on any rule failure the
    ///         numeric outputs are 0 and `reason` names the rule.
    function _deriveFunding(bytes32 policyId, uint256 depositTotal)
        internal
        view
        returns (
            uint256 worst,
            uint256 worstPrime,
            uint256 holdback,
            uint256 cap,
            uint256 threshold,
            uint256 window,
            string memory reason
        )
    {
        SponsorshipPolicy memory policy;
        try registry.getPolicy(policyId) returns (SponsorshipPolicy memory p) {
            policy = p;
        } catch {
            return (0, 0, 0, 0, 0, 0, "unknown-policy");
        }
        if (policy.paymaster != address(this)) return (0, 0, 0, 0, 0, 0, "wrong-paymaster-bound");
        if (policy.maxSpendPerTx == 0) return (0, 0, 0, 0, 0, 0, "maxSpendPerTx-zero");
        if (policy.maxGasPerTx == 0) return (0, 0, 0, 0, 0, 0, "maxGasPerTx-zero");
        if (policy.maxTxPerWindow > 0 && policy.windowSeconds == 0) {
            return (0, 0, 0, 0, 0, 0, "window-without-limit");
        }
        if (policy.expiry != 0 && policy.expiry <= block.timestamp) {
            return (0, 0, 0, 0, 0, 0, "expiry-in-past");
        }
        if (!policy.requiresReservation) return (0, 0, 0, 0, 0, 0, "requiresReservation-false");
        if (address(defender) == address(0)) return (0, 0, 0, 0, 0, 0, "defender-zero");
        if (feeCeiling == 0) return (0, 0, 0, 0, 0, 0, "feeCeiling-unset");
        if (feeCeiling > type(uint256).max / FUNDING_ADDON_GAS) {
            return (0, 0, 0, 0, 0, 0, "feeCeiling-overflow");
        }
        if (block.basefee > feeCeiling) return (0, 0, 0, 0, 0, 0, "basefee-above-feeCeiling");
        // The defender window is the trip window (D-03), never the
        // policy's windowSeconds (P-15): the policy window plays no
        // role in trip math (8.5.6 schema §7).
        try IDefenderParams(address(defender)).spendRateWindow() returns (uint256 w) {
            window = w;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
        if (window == 0) return (0, 0, 0, 0, 0, 0, "defender-window-zero");
        if (window > FUNDING_MAX_RATE_WINDOW) return (0, 0, 0, 0, 0, 0, "defender-window-too-long");
        worst = policy.maxSpendPerTx;
        uint256 addonCost = FUNDING_ADDON_GAS * feeCeiling;
        if (worst > type(uint256).max - addonCost) return (0, 0, 0, 0, 0, 0, "worstPrime-overflow");
        worstPrime = worst + addonCost;
        if (worstPrime > type(uint256).max - FUNDING_MASKING_BOUND_WEI) {
            return (0, 0, 0, 0, 0, 0, "holdback-overflow");
        }
        holdback = worstPrime + FUNDING_MASKING_BOUND_WEI;
        // FG-6: C_p >= W'_p, i.e. depositTotal >= H_p + W'_p.
        if (depositTotal < holdback + worstPrime) return (0, 0, 0, 0, 0, 0, "deposit-below-floor");
        cap = depositTotal - holdback;
        if (cap > type(uint256).max / 4) return (0, 0, 0, 0, 0, 0, "cap-overflow");
        threshold = (4 * cap) / (5 * window);
        return (worst, worstPrime, holdback, cap, threshold, window, "");
    }

    /// @notice Read the defender's stored cap/threshold. Reverts
    ///         `FundingDefenderUnreadable` when the defender cannot be
    ///         read (codeless or non-conforming address) — the gate
    ///         fails closed rather than assuming a match.
    function _defenderCapAndThreshold(bytes32 policyId)
        internal
        view
        returns (uint256 cap, uint256 threshold)
    {
        try IDefenderParams(address(defender)).globalSpendCap() returns (uint256 c) {
            cap = c;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
        try IDefenderParams(address(defender)).spendRateThreshold() returns (uint256 t) {
            threshold = t;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
    }

    /// @notice Read the defender's stored (cap, threshold, window) for
    ///         the legacy-deposit gate-engagement check. Reverts
    ///         `FundingDefenderUnreadable` when unreadable.
    function _defenderParams(bytes32 policyId)
        internal
        view
        returns (uint256 cap, uint256 threshold, uint256 window)
    {
        (cap, threshold) = _defenderCapAndThreshold(policyId);
        try IDefenderParams(address(defender)).spendRateWindow() returns (uint256 w) {
            window = w;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
    }

    /// @notice The policy currently bound to this paymaster AND still
    ///         pointing at it (Phase 8.5.8). `bytes32(0)` when no live
    ///         binding exists — e.g. funding before any policy is
    ///         allowlisted, or after the bound policy was re-pointed to
    ///         another paymaster. Reads the paymaster-local `boundPolicyId`
    ///         (set by `setPolicyAllowed`, 8.5.8 Sergeant 2's 1:1
    ///         enforcement) rather than the registry-side first-binding
    ///         record, so the two records cannot disagree here: the
    ///         spending binding is the allowlist binding. The legacy
    ///         `depositToEntryPoint` gate engages only for a live binding.
    function _boundLivePolicy() internal view returns (bytes32 policyId) {
        if (boundPolicyId == bytes32(0)) return bytes32(0);
        try registry.getPolicy(boundPolicyId) returns (SponsorshipPolicy memory p) {
            if (p.paymaster != address(this)) return bytes32(0);
            return boundPolicyId;
        } catch {
            return bytes32(0);
        }
    }

    // ------------------------------------------------------------------------
    // Funding (EntryPoint deposit model)
    // ------------------------------------------------------------------------

    /// @notice Forward `amount` of this contract's PHRS balance into the
    ///         EntryPoint deposit (the only balance the EntryPoint charges).
    /// @dev Phase 8.5.8 (U-7, §6.5): the ONLY funding path the ledger
    ///      records — `fundedTotal` grows by exactly `amount` here, so
    ///      `E_p` and live `D` move together and `SHORT_obs` is
    ///      unchanged. A direct `depositTo` (anyone) moves `D` only.
    function depositToEntryPoint(uint256 amount) external nonReentrant onlyOwner {
        // Phase 8.5.8 (B-CONFIGURE): the funding gate engages on this
        // legacy path only once the unit is configured — a policy is
        // live-bound to this paymaster AND the unit defender holds
        // nonzero cap, threshold and window. Before that (bootstrap
        // funding with no policy bound, or an unconfigured defender)
        // the legacy path is ungated, exactly as shipped; the gated
        // path is `fundPolicy`, and the per-policy procedure always
        // uses it. A configured unit's top-up through this legacy path
        // re-runs the gate against the NEW total, so the operator must
        // re-derive C_p/T_p first (FG-11) — otherwise the
        // defender-cap-mismatch rule reverts the top-up.
        bytes32 boundPolicy = _boundLivePolicy();
        if (boundPolicy != bytes32(0) && address(defender) != address(0)) {
            (uint256 capCfg, uint256 thrCfg, uint256 winCfg) = _defenderParams(boundPolicy);
            if (capCfg != 0 && thrCfg != 0 && winCfg != 0) {
                _requireFundingGate(boundPolicy, amount);
            }
        }
        entryPoint.depositTo{value: amount}(address(this));
        fundedTotal += amount;
        // the event reports the POST-call deposit, so it must come after the call.
        // forge-lint: disable-next-line(reentrancy-events)
        emit DepositFunded(msg.sender, amount, entryPoint.balanceOf(address(this)));
        // forge-lint: disable-next-line(reentrancy-events)
        emit DepositRecorded(boundPolicy, amount, int256(fundedTotal) - int256(withdrawnTotal));
        // forge-lint: disable-next-line(reentrancy-events)
        emit FundingLedgerUpdated(fundedTotal, settledSpent, withdrawnTotal, expectedDeposit());
    }

    /// @notice Withdraw `amount` of the EntryPoint deposit.
    /// @dev Phase 8.5.8 (U-7, §7.2/§6.6; 8.5.6 §9 change 10): NO `to`
    ///      parameter — the recipient is `custodyRecipient()` (the
    ///      bound policy's sponsor, read live; the owner while no
    ///      policy is bound), derived here, never caller-supplied.
    ///      Custody is structural now: there is no recipient argument
    ///      to misuse, so a masker cannot recover a direct deposit by
    ///      naming themselves (8.5.5 test 7 is unconstructible).
    ///      `amount` must fit `min(allowLedger, allowLive)` — a direct
    ///      deposit can never inflate the allowance (the live
    ///      allowance grows by X, the ledger allowance does not, and
    ///      the `min` is the ledger one). The withdrawal debits the
    ///      ledger by the same amount (`withdrawnTotal += amount`), so
    ///      `E_p` and live `D` move together and `SHORT_obs` is
    ///      unchanged (this is what keeps the two-sided check clean of
    ///      legitimate-withdrawal pollution, S3-N2). Timelock-only in
    ///      the deployed topology: the owner IS the timelock (§9
    ///      change 10) — no code change beyond the timelock owning
    ///      the unit (D-5 pending; the owner is the timelock at
    ///      deployment, not a bare EOA).
    function withdrawFromEntryPoint(uint256 amount) external nonReentrant onlyOwner {
        address custody = custodyRecipient();
        (uint256 allowLedger, uint256 allowLive) = withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        if (amount > allowance) revert WithdrawalExceedsAttributableFloat(amount, allowance);
        entryPoint.withdrawTo(payable(custody), amount);
        withdrawnTotal += amount;
        uint256 depositAfter = entryPoint.balanceOf(address(this));
        // the events report the POST-call deposit, so they must come after the call.
        // forge-lint: disable-next-line(reentrancy-events)
        emit DepositWithdrawn(payable(custody), amount, depositAfter);
        // forge-lint: disable-next-line(reentrancy-events)
        emit WithdrawalRecorded(boundPolicyId, amount, depositAfter);
        // forge-lint: disable-next-line(reentrancy-events)
        emit FundingLedgerUpdated(fundedTotal, settledSpent, withdrawnTotal, expectedDeposit());
    }

    /// @notice Add stake to the EntryPoint (some bundlers' reputation
    ///         rules require a staked paymaster). `msg.value` is staked.
    /// @dev Phase 8.5 (8.5-MED-1): ERC-7562 safe-mode floor — a
    ///      paymaster that reads non-associated storage (registry /
    ///      defender / stream / reservation) must be staked, and
    ///      `addStake` previously accepted any value including 0.
    ///      The on-chain floor blocks only the degenerate case
    ///      (0 / near-0 stake, 0 delay); the deployment runbook
    ///      requires the stronger recommended values (stake >= 1
    ///      PHRS, unstake delay >= 24 h) and verification via
    ///      `getDepositInfo` before the first UserOp. The live
    ///      bundler/tracer verdict (T13) is still required to claim
    ///      safe-mode compliance — this floor is necessary, not
    ///      sufficient.
    function addStake(uint32 unstakeDelaySec) external payable onlyOwner {
        if (msg.value < MIN_STAKE_WEI) revert StakeBelowMinimum(msg.value, MIN_STAKE_WEI);
        if (unstakeDelaySec < MIN_UNSTAKE_DELAY_SEC) {
            revert UnstakeDelayBelowMinimum(unstakeDelaySec, MIN_UNSTAKE_DELAY_SEC);
        }
        entryPoint.addStake{value: msg.value}(unstakeDelaySec);
        // the event confirms the stake landed, so it must come after the call.
        // forge-lint: disable-next-line(reentrancy-events)
        emit StakeAdded(msg.value, unstakeDelaySec);
    }

    /// @notice Begin the unstake delay for the paymaster's stake.
    function unlockStake() external onlyOwner {
        entryPoint.unlockStake();
    }

    /// @notice Withdraw the paymaster's stake (after the delay).
    /// @dev Phase 8.5.8 (U-7, §6.6; 8.5.6 §9 change 11): NO `to`
    ///      parameter — the recipient is `custodyRecipient()`
    ///      (the bound policy's sponsor, read live; the owner while
    ///      unbound). `nonReentrant` (the shipped function lacked
    ///      it — the only discretionary withdrawal without the
    ///      guard). Stake is NOT in the funding ledger (`E_p`): a
    ///      stake move never touches `fundedTotal` / `settledSpent` /
    ///      `withdrawnTotal`, and no float gate applies to it (8.5.6
    ///      §4, S2-N3 — the stake gate is the timelock-only drain
    ///      procedure, i.e. the EntryPoint's own unstake delay).
    ///      Stake withdrawal is a whole-stake operation (no amount
    ///      parameter exists in the EntryPoint), so no amount-based
    ///      gate can bind it — the gate is the timelock + custody,
    ///      not a number.
    function withdrawStake() external nonReentrant onlyOwner {
        address custody = custodyRecipient();
        entryPoint.withdrawStake(payable(custody));
    }

    /// @notice Withdraw PHRS held directly by this contract (not in the
    ///         EntryPoint).
    /// @dev Phase 8.5.8 (U-7, §6.6, OUT-3, P-16 form; 8.5.6 §9 change
    ///      12): NO `to` parameter — the recipient is
    ///      `custodyRecipient()` by construction. `amount <= B` only.
    ///      The "native-adjusted float" is abandoned as undefined
    ///      (8.5.6 §4, S2-N4): native balance is a separate bucket
    ///      from the EntryPoint deposit, so no float gate applies —
    ///      but the amount is checked explicitly instead of relying
    ///      on the low-level call to revert. Forced native inflows
    ///      (plain transfer / selfdestruct → paymaster) land in `B`
    ///      with no ledger record; structural custody is what stops
    ///      them being paid out to anyone but the sponsor.
    function withdrawNative(uint256 amount) external nonReentrant onlyOwner {
        address custody = custodyRecipient();
        if (amount > address(this).balance) revert InsufficientNativeBalance(amount, address(this).balance);
        (bool ok,) = payable(custody).call{value: amount}("");
        require(ok, "native transfer failed");
        // the event confirms the transfer succeeded, so it must come after the call.
        // forge-lint: disable-next-line(reentrancy-events)
        emit NativeWithdrawn(payable(custody), amount);
    }

    /// @notice Current EntryPoint deposit backing this paymaster.
    function getDeposit() public view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    /// @notice Full EntryPoint deposit + stake record for this paymaster
    ///         (Phase 8.3, Phase 4): `(deposit, staked, stake,
    ///         unstakeDelaySec, withdrawTime)` — the ONLY on-chain way
    ///         to verify the paymaster's stake and unstake delay before
    ///         a safe-mode submission (ERC-7562 stake gate, R7).
    /// @dev FAIL-CLOSED: reverts `EntryPointNotConfigured` when the
    ///      EntryPoint address has no code, and propagates any revert
    ///      or malformed response from the EntryPoint itself (ABI
    ///      decode failure reverts) — stake/deposit information that
    ///      cannot be verified is never reported as a zero record.
    ///      `staked == false` with `stake > 0` means `unlockStake`
    ///      was called and the stake is pending withdrawal at
    ///      `withdrawTime`; `withdrawTime == 0` while locked.
    function getDepositInfo() external view returns (DepositInfo memory info) {
        if (address(entryPoint).code.length == 0) revert EntryPointNotConfigured();
        return entryPoint.getDepositInfo(address(this));
    }

    // ------------------------------------------------------------------------
    // Phase 8.5.8 (U-7, §7) — funding ledger reads + gated rebaseline
    // ------------------------------------------------------------------------

    /// @notice Expected EntryPoint deposit from the mediated ledger
    ///         only: `fundedTotal - settledSpent - withdrawnTotal +
    ///         ledgerAdjustment`. A direct `depositTo` never moves
    ///         this — it moves live `D` only — so the difference
    ///         between this and `getDeposit()` IS the unattributed
    ///         money (see `shortObserved`).
    /// @dev Signed: the gates guarantee `E_p >= 0` while the ledger
    ///      is coherent, but the read itself must never revert on a
    ///      negative value — a negative expectation is evidence (it
    ///      trips the upper-side halt), not a reason to brick reads.
    function expectedDeposit() public view returns (int256) {
        return int256(fundedTotal) + ledgerAdjustment - int256(settledSpent) - int256(withdrawnTotal);
    }

    /// @notice `SHORT_obs = E_p - D_live` (8.5.5 §7.1). Negative =
    ///         unattributed surplus in the deposit (direct deposit);
    ///         positive = unaccounted outflow (ledger over-states
    ///         the deposit). Zero in a clean mediated-only flow.
    function shortObserved() public view returns (int256) {
        if (address(entryPoint).code.length == 0) revert EntryPointNotConfigured();
        return expectedDeposit() - int256(entryPoint.balanceOf(address(this)));
    }

    /// @notice Committed reservations for the bound policy (0 when
    ///         no reservation layer is configured or no policy is
    ///         bound). A reservation commits spend `postOp` will
    ///         deduct, so both the withdrawal gate and the validation
    ///         funding cap subtract it.
    /// @dev Phase 8.5.8 (LOW-7 control): the reservation layer is
    ///      OPTIONAL for non-mandatory policies — validation of a
    ///      non-mandatory op must not depend on the layer's
    ///      accounting (a partial layer need not implement
    ///      `reservedByPolicy`; calling it would bare-revert).
    ///      R is therefore read ONLY when the bound policy REQUIRES
    ///      reservations; for non-mandatory policies it is 0 by
    ///      construction of the gates. The funding cap and the
    ///      withdrawal gate do not honor reservation claims the
    ///      policy never required (and for non-mandatory policies
    ///      ops do not reserve, so R is 0 in practice anyway).
    function reservedTotalForBoundPolicy() public view returns (uint256) {
        if (address(reservation) == address(0) || boundPolicyId == bytes32(0)) return 0;
        if (address(reservation).code.length == 0) revert ReservationNotConfigured();
        if (address(registry) == address(0) || address(registry).code.length == 0) {
            revert RegistryNotConfigured();
        }
        if (!registry.getPolicy(boundPolicyId).requiresReservation) return 0;
        // Phase 8.5.8 (LOW-7): the aggregate read is the funding
        // cap's ONLY reservation read, and it runs BEFORE the
        // mandatory checks. A partial / non-conforming layer that
        // does not implement `reservedByPolicy` must NOT bare-revert
        // here — that would mask the mandatory checks' NAMED
        // fail-closed errors (`ReservationRequired`,
        // `ReservationExpiryReadFailed`) behind an opaque revert.
        // An unreadable aggregate is therefore treated as R = 0:
        // the mandatory checks that follow read the same layer
        // fail-closed, so a broken layer still cannot validate an
        // op for a mandatory policy, and for a non-mandatory policy
        // this function already returns 0 above. The R term is
        // never the operative gate for a layer that cannot report
        // it. Residual: a layer that implements
        // `hasValidReservation` + `reservationExpiry` but NOT
        // `reservedByPolicy` admits ops with R ignored by the cap
        // (the per-user quota check, the defender global cap, and
        // the two-sided ledger check still bind); the real
        // `SponsorshipReservation` implements the aggregate.
        try reservation.reservedByPolicy(boundPolicyId) returns (uint256 r) {
            return r;
        } catch {
            return 0;
        }
    }

    /// @notice Attributable float above committed reservations and
    ///         the float target: `E_p - R - H`, floored at 0. This
    ///         is the spendable / withdrawable headroom that rests on
    ///         owner-recorded funding ONLY — never on live `D`.
    function attributableFloat() public view returns (uint256) {
        int256 avail = expectedDeposit() - int256(reservedTotalForBoundPolicy())
            - int256(FUNDING_FLOAT_TARGET);
        return avail > 0 ? uint256(avail) : 0;
    }

    /// @notice The two allowances the withdrawal gate takes the
    ///         `min` of (§7.2): the ledger allowance (mediated
    ///         funding only) and the live allowance (live `D`).
    ///         A direct deposit raises ONLY the live allowance, so
    ///         the `min` — and therefore the withdrawal — never
    ///         grows by it (8.5.5 test 5, post-fix).
    function withdrawalAllowance() public view returns (uint256 allowLedger, uint256 allowLive) {
        allowLedger = attributableFloat();
        if (address(entryPoint).code.length == 0) revert EntryPointNotConfigured();
        int256 liveAvail = int256(entryPoint.balanceOf(address(this)))
            - int256(reservedTotalForBoundPolicy()) - int256(FUNDING_FLOAT_TARGET);
        allowLive = liveAvail > 0 ? uint256(liveAvail) : 0;
    }

    /// @notice The ONLY address a discretionary withdrawal may pay:
    ///         the bound policy's sponsor, read live from the
    ///         registry (8.5.6 §6.6 custody); the owner while no
    ///         policy is bound yet. The sponsor is the funder of the
    ///         policy — returning funds to anyone else is how a
    ///         masker recovers a direct deposit (8.5.5 test 7).
    function custodyRecipient() public view returns (address) {
        if (boundPolicyId == bytes32(0)) return owner();
        if (address(registry) == address(0) || address(registry).code.length == 0) {
            revert RegistryNotConfigured();
        }
        return registry.getPolicy(boundPolicyId).sponsor;
    }

    /// @notice Gated reconciliation (8.5.5 §7.4, U-7-F7 fix; 8.5.6 §9
    ///         change 14, FG-11): re-anchors the ledger to the live
    ///         deposit as a FUNDING EVENT, never as a silent absorb.
    /// @dev Owner-only. Requires paused (pause → rebaseline →
    ///      unpause); re-runs the funding gate (defender not halted,
    ///      registry configured, 1:1 binding still consistent, plus
    ///      the full FG-1–FG-11 derivation once the unit is
    ///      configured); re-anchors `E_p := D_live` via
    ///      `ledgerAdjustment` and emits `DepositRebaselined`.
    ///      It does NOT require `R == 0`: the old design's
    ///      reconcile gate was blockable forever via chained
    ///      self-reservations (`reserve` is callable by any user for
    ///      themselves, TTL 3600, no cap on distinct users). A
    ///      re-anchor touches the funding ledger only — reservations
    ///      keep their own accounting — so live reservations never
    ///      block reconciliation.
    ///      SURPLUS CAP (the change-14 rule): a rebaseline can adopt
    ///      unattributed surplus ONLY up to δ (dust). A surplus above
    ///      δ — or an unaccounted outflow above H_halt — reverts with
    ///      the same lower/upper-side halt validation would raise
    ///      (`UnaccountedSurplus` / `UnaccountedShortfall`), instead
    ///      of being laundered into the ledger. A >δ surplus is
    ///      therefore NEVER adoptable: the unit stays halted, its
    ///      attributed funds remain drainable through the `min` gate,
    ///      and the surplus itself is locked in the deposit (no
    ///      withdrawal debits D without debiting E_p by the same
    ///      amount, so SHORT_obs never moves) — the unit is
    ///      abandoned, never repaired in place (8.5.6 §5). Recovery
    ///      for a poisoned unit is: drain the attributed float to
    ///      the sponsor, abandon the unit, deploy a fresh unit.
    ///      HONEST LIMIT: this cannot distinguish an attacker's
    ///      direct deposit from the owner's own mistaken direct
    ///      deposit (U-1/U-2: `depositTo` carries no sender tag and
    ///      no contract can intercept it). Adoption ≤ δ is an
    ///      owner-signed, logged decision made while paused — the
    ///      protection is that WITHOUT this call the surplus is
    ///      unspendable (lower-side halt + `min` withdrawal gate),
    ///      not that adoption is magically safe.
    function rebaselineDeposit() external onlyOwner {
        if (!paused()) revert RebaselineRequiresPause();
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) revert DefenderHalted();
            try defender.isPaused() returns (bool p) {
                if (p) revert DefenderHalted();
            } catch {
                revert DefenderHalted();
            }
            try defender.isCircuitBreakerTripped() returns (bool t) {
                if (t) revert DefenderHalted();
            } catch {
                revert DefenderHalted();
            }
        }
        if (address(registry) == address(0) || address(registry).code.length == 0) {
            revert RegistryNotConfigured();
        }
        if (boundPolicyId != bytes32(0)) {
            SponsorshipPolicy memory bound = registry.getPolicy(boundPolicyId);
            if (bound.paymaster != address(this)) revert PolicyBindingBroken(boundPolicyId);
        }
        // Phase 8.5.6 §9 change 14 / FG-11: a rebaseline IS a funding
        // event — re-run the funding gate against the CURRENT policy
        // and defender params. The gate engages only once the unit is
        // configured (same rule as `depositToEntryPoint`); bootstrap /
        // legacy units rebaseline ungated. `additionalAmount` is 0:
        // the rebaseline moves no money, so the gate's new total is
        // the live deposit itself (the new D0_p).
        if (boundPolicyId != bytes32(0) && address(defender) != address(0)) {
            (uint256 capCfg, uint256 thrCfg, uint256 winCfg) = _defenderParams(boundPolicyId);
            if (capCfg != 0 && thrCfg != 0 && winCfg != 0) {
                _requireFundingGate(boundPolicyId, 0);
            }
        }
        // The two-sided check at rebaseline (no op in flight, so the
        // prefund is 0): a rebaseline that would absorb unattributed
        // surplus above δ — or forgive unaccounted outflow above
        // H_halt — reverts with the SAME lower/upper-side halt
        // validation would raise, instead of laundering the gap into
        // the ledger (8.5.5 §7.4). Only a gap inside [-δ, H_halt]
        // reaches the re-anchor below.
        _checkFundingLedger(0);
        int256 expectedBefore = expectedDeposit();
        uint256 depositLive = entryPoint.balanceOf(address(this));
        int256 shortObs = expectedBefore - int256(depositLive);
        int256 adjustment = -shortObs;
        ledgerAdjustment += adjustment;
        uint256 adoptedSurplus = shortObs < 0 ? uint256(-shortObs) : 0;
        emit DepositRebaselined(expectedBefore, depositLive, adjustment, adoptedSurplus);
    }

    /// @notice Validation-time observation of the funding gap:
    ///         `SHORT_obs = E_p - D_live - prefund_current`
    ///         (8.5.5 §9b(1), U-7 §7.1). `prefund_current` is the
    ///         prefund the EntryPoint has ALREADY deducted for the
    ///         op currently being validated (its `maxCost`): the
    ///         live `D` the paymaster reads already reflects it, so
    ///         the raw `E_p - D_live` observation must be corrected
    ///         by the prefund to recover the true gap. The
    ///         rebaseline-time view `shortObserved()` is the same
    ///         quantity with `prefund_current = 0` (no op is being
    ///         validated when the owner re-anchors).
    function shortObservedAtValidation(uint256 prefundCurrent) public view returns (int256) {
        return shortObserved() - int256(prefundCurrent);
    }

    /// @notice Two-sided validation check (8.5.5 §7.1 + O-E1 §9b):
    ///         revert unless `-δ <= SHORT_obs <= H_halt`, where
    ///         `SHORT_obs = E_p - D_live - prefund_current`
    ///         (see `shortObservedAtValidation`). Called from
    ///         `validatePaymasterUserOp` (check 2b) before any quota
    ///         or budget read, so a direct deposit can never buy a
    ///         sponsored op in the same or any later validation
    ///         until reconciled. View-only: reads live `D` and the
    ///         ledger, writes nothing.
    function _checkFundingLedger(uint256 prefundCurrent) internal view {
        int256 shortObs = shortObservedAtValidation(prefundCurrent);
        if (shortObs < -int256(FUNDING_DELTA)) {
            revert UnaccountedSurplus(shortObs, FUNDING_DELTA);
        }
        if (shortObs > int256(FUNDING_HALT_BOUND)) {
            revert UnaccountedShortfall(shortObs, FUNDING_HALT_BOUND);
        }
    }

    // ------------------------------------------------------------------------
    // ISponsorshipAdapter
    // ------------------------------------------------------------------------

    /// @inheritdoc ISponsorshipAdapter
    function mechanismId() external pure override returns (string memory) {
        return "erc4337-paymaster-v0.7";
    }

    /// @notice True if this paymaster can sponsor right now: not paused,
    ///         registry configured, defender (if any) not halted, and a
    ///         nonzero EntryPoint deposit.
    /// @dev Fail-closed: any failed read returns false, never reverts.
    function isLive() external view override returns (bool) {
        if (paused()) return false;
        if (address(registry) == address(0)) return false;
        if (address(defender) != address(0)) {
            try defender.isPaused() returns (bool p) {
                if (p) return false;
            } catch {
                return false;
            }
            try defender.isCircuitBreakerTripped() returns (bool t) {
                if (t) return false;
            } catch {
                return false;
            }
        }
        try entryPoint.balanceOf(address(this)) returns (uint256 bal) {
            return bal > 0;
        } catch {
            return false;
        }
    }

    /// @notice Advisory, read-only eligibility check for the SDK/dashboard.
    /// @dev Runs the same read-only checks as validation (policy active,
    ///      authorized, entitlement, allowlist, gas bound, quota/budget).
    ///      Worst-case cost is priced at `tx.gasprice`; in a static
    ///      `eth_call` that is usually 0, so the cost checks are skipped
    ///      there — this function is ADVISORY, never a substitute for
    ///      `validatePaymasterUserOp`. `context` must be
    ///      `abi.encode(bytes32 policyId)`. The returned `paymasterData`
    ///      is `abi.encode(policyId)` (32 bytes, advisory encoding); the
    ///      UserOp's `paymasterData` is 64 bytes — `abi.encode(policyId,
    ///      validUntil)` (Phase 8.3, R1) — and the SDK appends
    ///      `validUntil` when it builds the UserOp.
    ///      NOTE (Phase 8.3, R2): the validation path no longer branches
    ///      on `block.timestamp` for token expiry (the paymaster clamps
    ///      `validUntil` instead), but THIS advisory function still
    ///      applies the wall-clock expiry check — it is an off-chain
    ///      read, never simulated by a bundler, so `block.timestamp`
    ///      here is free and `eligible` stays accurate for expired
    ///      entitlements. `tx.gasprice` below is likewise advisory-only
    ///      (V-LAT-1, `ERC7562_REMEDIATION_DESIGN.md` §2): it must NEVER
    ///      be wired into `validatePaymasterUserOp` — validation prices
    ///      off `maxFeePerGas`, never `tx.gasprice`.
    function evaluateSponsorship(
        address user,
        address target,
        bytes4 selector,
        uint256 maxGasLimit,
        bytes calldata context
    ) external view override returns (bool eligible, uint256 maxGasLimitAllowed, bytes memory paymasterData) {
        if (context.length != 32) return (false, 0, "");
        bytes32 policyId = abi.decode(context, (bytes32));
        paymasterData = abi.encode(policyId);

        if (paused()) return (false, 0, paymasterData);
        if (address(defender) != address(0)) {
            try defender.isPaused() returns (bool p) {
                if (p) return (false, 0, paymasterData);
            } catch {
                return (false, 0, paymasterData);
            }
            try defender.isCircuitBreakerTripped() returns (bool t) {
                if (t) return (false, 0, paymasterData);
            } catch {
                return (false, 0, paymasterData);
            }
        }
        if (!registry.isPolicyActive(policyId)) return (false, 0, paymasterData);
        SponsorshipPolicy memory policy = registry.getPolicy(policyId);
        maxGasLimitAllowed = policy.maxGasPerTx;
        if (policy.paymaster != address(this)) return (false, policy.maxGasPerTx, paymasterData);
        // Phase 8.5 (8.5-CRIT-2): advisory mirror of the validation
        // allowlist — a policy not allowlisted on this paymaster is
        // ineligible, so the SDK/dashboard never advertise it as
        // sponsorable. Advisory only; validation enforces it.
        if (!allowedPolicies[policyId]) return (false, policy.maxGasPerTx, paymasterData);
        if (!registry.isAuthorized(policyId, user)) return (false, policy.maxGasPerTx, paymasterData);
        if (policy.entitlementTokenId != 0) {
            // Advisory path (Phase 8.3, R2): `checkEntitlement` itself
            // is TIMESTAMP-free, so the wall-clock token-expiry check
            // lives HERE, in the advisory function, where
            // `block.timestamp` is allowed — an expired entitlement
            // must still report ineligible to the SDK/dashboard.
            (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(policyId, user);
            // forge-lint: disable-next-line(block-timestamp)
            if (!entitled || (tokenExpiry != 0 && block.timestamp > tokenExpiry)) {
                return (false, policy.maxGasPerTx, paymasterData);
            }
        }
        if (!_isAllowed(policy, target, selector)) return (false, policy.maxGasPerTx, paymasterData);
        if (maxGasLimit > policy.maxGasPerTx) return (false, policy.maxGasPerTx, paymasterData);
        // A linked stream with broken wiring is not eligible: the
        // advisory path mirrors validation's fail-closed wiring check
        // (remediation defect 1) instead of advertising stream quota
        // that postOp could never debit.
        if (!_isStreamWiringOk(policyId, user)) return (false, policy.maxGasPerTx, paymasterData);

        // Cost checks only when a gas price is visible (skipped in eth_call).
        // Finding 1 (Phase 7): the advisory worst case prices the
        // paymaster gas floors too (validation + postOp reserve), so
        // the SDK never reports an op eligible that validation would
        // reject on quota/budget once the reserve is counted. This is
        // an approximation - the advisory path knows only the call
        // gas limit, not the full UserOp gas fields - and remains
        // advisory only, never a substitute for validation.
        if (tx.gasprice > 0) {
            uint256 worstCaseCost =
                (maxGasLimit + VALIDATION_GAS_FLOOR + POST_OP_GAS_FLOOR) * tx.gasprice;
            // Extracted into _evaluateCosts: evaluateSponsorship is
            // already near solc's 16-slot limit and the reservation
            // deduction needs headroom of its own.
            if (!_evaluateCosts(policyId, user, policy, worstCaseCost)) {
                return (false, policy.maxGasPerTx, paymasterData);
            }
        }
        return (true, policy.maxGasPerTx, paymasterData);
    }

    /// @notice Advisory cost checks for `evaluateSponsorship`
    ///         (extracted: that function is near solc's 16-slot limit).
    /// @dev Feature 2: committed reservations are already spent for
    ///      admission purposes. This advisory path has no userOpHash
    ///      to exclude, so the FULL aggregate is deducted
    ///      (conservative). A reservation-contract read failure makes
    ///      the op ineligible rather than overstating quota.
    function _evaluateCosts(bytes32 policyId, address user, SponsorshipPolicy memory policy, uint256 worstCaseCost)
        internal
        view
        returns (bool)
    {
        if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) return false;
        (bool reservedOk, uint256 reserved) = _reservedTotal(policyId, user);
        if (!reservedOk) return false;
        uint256 availableQuota = _availableQuota(policyId, user);
        availableQuota = availableQuota > reserved ? availableQuota - reserved : 0;
        if (worstCaseCost > availableQuota) return false;
        uint256 remainingBudget = registry.getRemainingBudget(policyId);
        remainingBudget = remainingBudget > reserved ? remainingBudget - reserved : 0;
        if (worstCaseCost > remainingBudget) return false;
        return true;
    }

    /// @notice No direct-call sponsorship path exists for the ERC-4337
    ///         mechanism: gas is paid only through the EntryPoint's
    ///         `validatePaymasterUserOp` / `postOp` flow. Always reverts
    ///         (fail-closed) so no caller can mistake this for a payment.
    function sponsor(address, bytes calldata) external pure override returns (bool) {
        revert DirectSponsorshipNotSupported();
    }

    // ------------------------------------------------------------------------
    // IPaymasterV07 — validatePaymasterUserOp (11 ordered checks, §2.2)
    // ------------------------------------------------------------------------

    /// @notice Validate a UserOp for sponsorship. Called ONLY by the
    ///         EntryPoint. Runs the 11 ordered checks of ARCHITECTURE.md
    ///         §2.2 and returns the ERC-4337 success context +
    ///         `validationData` (validUntil = caller-supplied anchor
    ///         from the 116-byte paymasterData, clamped to policy /
    ///         authorization / token / stream-end expiries; legacy
    ///         84-byte ops anchor at now + validityWindow).
    /// @dev Reverts (or returns the failure path) at the FIRST failed
    ///      check. This function writes NO state — quota is only CHECKED
    ///      here; it is deducted in `postOp` (§2.5).
    /// @notice Parsed gas fields and policy ID from a UserOp (keeps
    ///         `validatePaymasterUserOp` small enough to avoid
    ///         stack-too-deep).
    /// @dev Phase 8.3 (R1): `callerValidUntil` is the caller-supplied
    ///      validity anchor from the 116-byte format; `legacyFormat`
    ///      marks the 84-byte migration format (anchor falls back to
    ///      `block.timestamp + validityWindow`).
    struct ParsedUserOp {
        uint256 callGasLimit;
        uint256 verificationGasLimit;
        uint256 preVerificationGas;
        uint256 maxFeePerGas;
        uint256 pmVerificationGasLimit;
        uint256 pmPostOpGasLimit;
        bytes32 policyId;
        uint48 callerValidUntil;
        bool legacyFormat;
        // Phase 8.5.8 (O-E1): gasleft() at the start of the
        // validation body (after parsing), pinned into the postOp
        // context as `pmValidationGas`. Stored in the struct
        // (memory) rather than a stack local: this function is at
        // the 16-slot limit and a plain local overflows it.
        uint256 validationGasStart;
    }

    /// @notice Validate a UserOp for sponsorship. Called ONLY by the
    ///         EntryPoint. Runs the 11 ordered checks of ARCHITECTURE.md
    ///         §2.2 and returns the ERC-4337 success context +
    ///         `validationData` (validUntil = caller-supplied anchor
    ///         from the 116-byte paymasterData, clamped to policy /
    ///         authorization / token / stream-end expiries; legacy
    ///         84-byte ops anchor at now + validityWindow).
    /// @dev Reverts (or returns the failure path) at the FIRST failed
    ///      check. This function writes NO state — quota is only CHECKED
    ///      here; it is deducted in `postOp` (§2.5). It is therefore
    ///      marked `view` (stricter than the interface): the compiler
    ///      will reject any future edit that tries to write state here.
    function validatePaymasterUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 maxCost)
        external
        view
        override
        returns (bytes memory context, uint256 validationData)
    {
        // Phase 8.5.8 (O-E1): pin the paymaster-validation gas
        // (gasleft delta) for the postOp exact-charge reconstruction
        // (see `_reconstructSettledCharge`). The measurement starts
        // AFTER `_parseUserOp` — the parse gas (~2–4k, format
        // dependent) is folded into
        // `OE1_PREOP_ACCOUNT_OVERHEAD_GAS` instead. Stored in the
        // `parsed` struct (memory), not a stack local: this
        // function is at the 16-slot limit. The context built
        // below carries it; postOp adds `preVerificationGas` and
        // the calibrated account/EntryPoint overhead to form
        // `preOpGas`.
        ParsedUserOp memory parsed = _parseUserOp(userOp);
        parsed.validationGasStart = gasleft();

        // --- Check 1: liveness / global pause (before anything else). ---
        // Phase 8.5 (8.5-MED-2): the defender reads are fail-closed
        // try/catch, matching the advisory pattern (`isLive` /
        // `evaluateSponsorship`): a defender that reverts (bug,
        // upgrade, misconfiguration) halts sponsorship with
        // `DefenderHalted` instead of bricking validation with an
        // uncaught revert — the outcome is the same fail-closed
        // direction, but the error is the contract's own. A codeless
        // defender address is treated the same way: a high-level
        // call to an address without code is NOT caught by try/catch
        // (solc emits the extcodesize check outside the try region,
        // header decision 9), so the code-length guard runs first.
        if (paused()) revert PaymasterPaused();
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) revert DefenderHalted();
            try defender.isPaused() returns (bool p) {
                if (p) revert DefenderHalted();
            } catch {
                revert DefenderHalted();
            }
            try defender.isCircuitBreakerTripped() returns (bool t) {
                if (t) revert DefenderHalted();
            } catch {
                revert DefenderHalted();
            }
        }

        // --- Check 2: caller is the EntryPoint. ---
        if (msg.sender != address(entryPoint)) revert CallerNotEntryPoint();

        // --- Check 2b (Phase 8.5.8, U-7 §7.1 + O-E1 §9b(1)): two-sided
        //      funding check. Reverts unless `-δ <= SHORT_obs <=
        //      H_halt`, where `SHORT_obs = E_p - D_live -
        //      prefund_current` and `prefund_current` is the
        //      EntryPoint-provided `maxCost` of THIS op (8.5.5 §9b(1),
        //      U-7 §7.1). The prefund term is load-bearing on BOTH
        //      sides: without it the upper side is one prefund
        //      stricter than the D-3 proof form (a policy with
        //      maxSpendPerTx > H_halt would false-halt max-size ops),
        //      and the lower side is WEAKENED — the current op's
        //      prefund masks unattributed surplus by up to
        //      maxSpendPerTx. A direct deposit (anyone,
        //      permissionless) makes SHORT_obs negative by exactly
        //      the deposited amount — cumulative, so dust-splitting
        //      cannot evade it — and validation halts until the
        //      owner pauses and reconciles. Unaccounted outflow
        //      beyond the halt bound halts the same way.
        //      PLACEMENT (Phase 8.5.8, O-E1): the call itself sits
        //      AFTER check 7 below, not here. Check 7 is pure
        //      arithmetic on the op's declared limits (it admits
        //      nothing), and an op whose prefund exceeds
        //      maxSpendPerTx must report `MaxSpendPerTxExceeded`,
        //      not `UnaccountedSurplus`: in real `handleOps` the
        //      EntryPoint deducted that prefund before validation,
        //      so the funding check would pass and check 7 would
        //      fire — the prank-simulation path (no debit) must
        //      report the same error. The funding check still runs
        //      before ANY quota/budget read (checks 8–10): no op is
        //      admitted without passing it. See
        //      `testFuzz_validate_maxCostDominates`.
        //      (Call site: after check 7.)

        // --- Checks 3-5: policy active, user authorized, entitlement. ---
        (SponsorshipPolicy memory policy, uint256 authExpiry, uint256 tokenExpiry) =
            _checkPolicyAndAuthorization(parsed.policyId, userOp.sender);

        // --- Check 6: target and selector allowlist. ---
        _checkAllowlist(policy, userOp.callData);

        // --- Check 7: per-transaction gas bound + worst-case cost. ---
        uint256 worstCaseCost = _checkGasBoundAndCost(policy, parsed, maxCost);

        // --- Check 2b call site (see the note above): the two-sided
        //      funding check runs here — after the gas-bound check,
        //      before any quota/budget read. ---
        _checkFundingLedger(maxCost);

        // --- Checks 8-10: quota, budget, rate limits. ---
        // Feature 2: the op's own userOpHash is passed so the
        // reservation committed for THIS op is excluded from the
        // deduction (an op must not be charged for its own
        // reservation); other ops' reservations ARE deducted.
        _checkSpending(parsed.policyId, userOp.sender, policy, worstCaseCost, userOpHash);

        // --- Check 10b (Phase 8.4): mandatory reservation. ---
        // When the policy requires it, an op WITHOUT a valid
        // pre-reservation for its exact userOpHash is rejected here —
        // at the contract, not merely in the SDK. A zero/disconnected
        // reservation layer, `reserve: false`, a disabled SDK flag, or
        // a direct UserOp submission that skips the SDK all fail
        // closed with ReservationRequired / ReservationNotConfigured.
        // Policies with requiresReservation == false keep the opt-in
        // behaviour (unreserved ops race, bounded by (N-1) x
        // maxSpendPerTx, decision 4).
        _requireReservationIfMandatory(policy, userOp.sender, userOpHash, worstCaseCost);

        // --- Check 11: replay protection (registry-only, by design). ---
        // No signed paymasterData is used, so there is no blob to mark.
        // Replay defence is structural: (a) the EntryPoint enforces the
        // account nonce, so this exact UserOp cannot execute twice;
        // (b) paymasterData binds the policy ID, and the authorization
        // check binds the sender — a blob for user A / policy P cannot
        // validate for user B / policy Q; (c) validUntil (below) bounds
        // the validation-vs-inclusion window. See header decision 2.

        // --- Success: context for postOp + packed validity window. ---
        // The context pins the stream this validation authorized
        // against (R-1): `postOp` settles against EXACTLY this stream
        // and reverts if it was cancelled in the meantime, instead of
        // re-reading `streamOf` (which an unlink/re-link/cancel in the
        // validation→inclusion window could have changed). `bytes32(0)`
        // means "base only": no stream linked, or the linked stream was
        // already cancelled at validation (it contributed 0 quota).
        // Finding 1 (Phase 7): the context ALSO pins the postOp gas
        // reserve (gas units): the declared `pmPostOpGasLimit`
        // (>= POST_OP_GAS_FLOOR, enforced above). `postOp` settles
        // `actualGasCost + reserve * actualUserOpFeePerGas`, so the
        // postOp gas the EntryPoint charges the deposit for is
        // recorded in the ledgers instead of vanishing between the
        // `actualGasCost` passed INTO postOp and the
        // `UserOperationEvent.actualGasCost` emitted AFTER it.
        // NOTE: contexts produced before this change are 96 bytes
        // (3 fields) or 128 bytes (4 fields, R-1); `postOp` still
        // accepts them (reserve falls back to POST_OP_GAS_FLOOR,
        // stream falls back to the `streamOf` mapping), so a
        // paymaster upgrade does not strand ops validated within
        // the validity window.
        // Phase 8.5.8 (O-E1): the context ALSO pins the three
        // reconstruction inputs (256 bytes total): the call gas
        // limit and pre-verification gas (declared in the UserOp)
        // and the paymaster-validation gas measured above
        // (`validationGasStart - gasleft()` at this point, i.e.
        // the validation work before the context build; the
        // small tail after it — stream binding, packing, return —
        // is folded into PREOP_ACCOUNT_OVERHEAD_GAS). `postOp`
        // uses them to reconstruct the EntryPoint's true charge
        // (see `_reconstructSettledCharge`); contexts produced
        // before this change are 96/128/160 bytes and `postOp`
        // still accepts them, but WITHOUT the reconstruction
        // inputs it skips the `settledSpent` write rather than
        // recording a fabricated charge (the gap stays visible
        // to the validation-time halt check).
        // Phase 8.5.8 (stack-too-deep): the context build + validity
        // packing live in `_finishValidation` below — this function
        // grew past the legacy codegen's 16-slot limit once the O-E1
        // reconstruction inputs joined the context (8 fields). The
        // helper is a behavior-preserving move: same encoding, same
        // packing, only evaluated with fewer live locals.
        (context, validationData) = _finishValidation(
            parsed, userOp.sender, userOpHash, policy, authExpiry, tokenExpiry
        );
    }

    /// @notice Tail of `validatePaymasterUserOp`: build the postOp
    ///         context + packed validity window (extracted Phase
    ///         8.5.8 — see the call site note; the context semantics
    ///         documented above are unchanged).
    /// @dev The context pins the stream this validation authorized
    ///      against (R-1) and the postOp gas reserve (Finding 1),
    ///      plus the O-E1 reconstruction inputs (call gas limit,
    ///      pre-verification gas, paymaster-validation gas). The
    ///      `validationData` packing clamps the caller anchor to
    ///      every stored expiry (policy / auth / token / stream end /
    ///      reservation).
    function _finishValidation(
        ParsedUserOp memory parsed,
        address sender,
        bytes32 userOpHash,
        SponsorshipPolicy memory policy,
        uint256 authExpiry,
        uint256 tokenExpiry
    ) internal view returns (bytes memory context, uint256 validationData) {
        bytes32 streamId;
        (context, streamId) = _buildPostOpContext(parsed, sender, userOpHash);
        validationData =
            _packValidationData(
                policy,
                authExpiry,
                tokenExpiry,
                _streamEndTime(streamId),
                policy.requiresReservation ? _reservationExpiry(userOpHash) : 0,
                parsed
            );
    }

    /// @notice Build the opaque postOp context (256 bytes, Phase
    ///         8.5.8 O-E1). Extracted from `_finishValidation` so
    ///         neither function exceeds the legacy codegen's 16-slot
    ///         limit: the 8-argument `abi.encode` plus the
    ///         validation-gas measurement cannot live in
    ///         `_finishValidation` alongside the
    ///         `_packValidationData` call (stack-too-deep at the
    ///         last encode argument). Returns the context and the
    ///         bound stream id (the caller also needs the stream id
    ///         for `_streamEndTime`). The measurement
    ///         (`parsed.validationGasStart - gasleft()`, last encode
    ///         argument) runs after `_boundStreamId`, as before —
    ///         the small internal-call overhead folds into
    ///         `OE1_PREOP_ACCOUNT_OVERHEAD_GAS`. Contexts produced
    ///         before this change are 96/128/160 bytes and `postOp`
    ///         still accepts them, but WITHOUT the reconstruction
    ///         inputs it skips the `settledSpent` write rather than
    ///         recording a fabricated charge (the gap stays visible
    ///         to the validation-time halt check).
    function _buildPostOpContext(
        ParsedUserOp memory parsed,
        address sender,
        bytes32 userOpHash
    ) internal view returns (bytes memory context, bytes32 streamId) {
        streamId = _boundStreamId(parsed.policyId, sender);
        context = abi.encode(
            parsed.policyId,
            sender,
            userOpHash,
            streamId,
            parsed.pmPostOpGasLimit,
            parsed.callGasLimit,
            parsed.preVerificationGas,
            parsed.validationGasStart - gasleft()
        );
    }

    /// @notice Parse a UserOp's gas fields and paymasterData (pure).
    /// @dev paymasterAndData layout (v0.7): [0:20] paymaster,
    ///      [20:36] pmVerificationGasLimit, [36:52] pmPostOpGasLimit,
    ///      [52:] paymasterData. Phase 8.3 (R1) accepts TWO
    ///      paymasterData formats:
    ///      - 116 bytes total: paymasterData =
    ///        `abi.encode(bytes32 policyId, uint48 validUntil)` — the
    ///        new format; the validity anchor is caller-supplied and
    ///        validation executes NO `block.timestamp` for it.
    ///      - 84 bytes total: paymasterData = `abi.encode(bytes32
    ///        policyId)` — the LEGACY format, accepted only while
    ///        `legacyPaymasterDataAllowed` is true; the anchor falls
    ///        back to `block.timestamp + validityWindow` (TIMESTAMP
    ///        executes on this path — safe-mode-incompatible by design).
    ///      Any other length reverts `InvalidPaymasterData`. The
    ///      caller-supplied `validUntil` is NEVER trusted as an expiry
    ///      bound on its own: `_packValidationData` clamps it down to
    ///      every stored expiry (policy / auth / token / stream end),
    ///      and the EntryPoint enforces the clamped value (AA32) at
    ///      inclusion. A far-future caller value is bounded by the
    ///      clamps whenever any expiry is set, and inclusion-time
    ///      re-validation re-checks quota/policy/auth/entitlement
    ///      fresh — the sponsor-money risk of a far-future
    ///      `validUntil` is ~0 (design RISK-3); the residual is
    ///      bundler-mempool staleness, at the account's expense.
    ///      A `validUntil` of 0 is rejected outright with
    ///      `InvalidPaymasterData` (Phase 8.5, 8.5-CRIT-1): 0 would
    ///      defeat every downward-only clamp and the EntryPoint
    ///      treats it as "no expiry", so a zero anchor is never a
    ///      valid bound. The legacy 84-byte path is unaffected — it
    ///      carries no caller anchor at all.
    function _parseUserOp(PackedUserOperation calldata userOp) internal view returns (ParsedUserOp memory parsed) {
        // exact-width unpacking of the v0.7 packed fields (low 128 bits = callGasLimit).
        // forge-lint: disable-next-line(unsafe-typecast)
        parsed.callGasLimit = uint128(bytes16(userOp.accountGasLimits << 128));
        // exact-width unpacking (high 128 bits = verificationGasLimit).
        // forge-lint: disable-next-line(unsafe-typecast)
        parsed.verificationGasLimit = uint128(bytes16(userOp.accountGasLimits));
        parsed.preVerificationGas = userOp.preVerificationGas;
        // exact-width unpacking (low 128 bits of gasFees = maxFeePerGas).
        // forge-lint: disable-next-line(unsafe-typecast)
        parsed.maxFeePerGas = uint128(bytes16(userOp.gasFees << 128));

        if (userOp.paymasterAndData.length == PAYMASTER_AND_DATA_LENGTH) {
            parsed.legacyFormat = false;
        } else if (
            userOp.paymasterAndData.length == PAYMASTER_AND_DATA_LENGTH_LEGACY && legacyPaymasterDataAllowed
        ) {
            parsed.legacyFormat = true;
        } else {
            revert InvalidPaymasterData();
        }
        address namedPaymaster = address(bytes20(userOp.paymasterAndData[0:20]));
        if (namedPaymaster != address(this)) {
            revert WrongPaymasterInData(address(this), namedPaymaster);
        }
        parsed.pmVerificationGasLimit = uint128(bytes16(userOp.paymasterAndData[20:36]));
        parsed.pmPostOpGasLimit = uint128(bytes16(userOp.paymasterAndData[36:52]));
        if (parsed.legacyFormat) {
            parsed.policyId = abi.decode(userOp.paymasterAndData[52:], (bytes32));
            parsed.callerValidUntil = 0; // unused on the legacy path
        } else {
            (parsed.policyId, parsed.callerValidUntil) =
                abi.decode(userOp.paymasterAndData[52:], (bytes32, uint48));
            // Phase 8.5 (8.5-CRIT-1): a zero anchor defeats EVERY
            // expiry clamp in `_packValidationData` — the clamps only
            // move `validUntil` downward, so `expiry < 0` is never
            // true and the EntryPoint treats 0 as "no expiry". Reject
            // here, before any check runs. Do NOT "fix" this by
            // treating 0 as `now + window` — that would reintroduce
            // TIMESTAMP on the new path. The legacy 84-byte path is
            // unaffected: it never sets `callerValidUntil` from input
            // (it is 0 by construction and unused — the anchor is
            // `block.timestamp + validityWindow` instead).
            if (parsed.callerValidUntil == 0) revert InvalidPaymasterData();
        }
    }

    /// @notice Validation checks 3-5: policy active + bound to this
    ///         paymaster, user authorized, entitlement re-checked.
    /// @return policy The stored policy (for later checks).
    /// @return authExpiry The user's authorization expiry (0 = none),
    ///         used to clamp `validationData.validUntil`.
    /// @return tokenExpiry The policy token type's expiry (0 = none),
    ///         used to clamp `validationData.validUntil` (Phase 8.3, R2).
    /// @dev Phase 8.3 (R2/R3): NO `block.timestamp` executes here.
    ///      Policy activity uses the STORED status
    ///      (`isPolicyActiveStored`); authorization uses the stored
    ///      `granted` flag only — the `block.timestamp > authExpiry_`
    ///      comparison is REMOVED, and expiry is enforced by the
    ///      `validUntil` clamp (EntryPoint AA32 at inclusion). A
    ///      revoked authorization (`granted == false`) still reverts
    ///      immediately — revocation is stored state, not time. The
    ///      entitlement check returns the token expiry alongside the
    ///      boolean; an expired token no longer reverts here — it
    ///      clamps `validUntil` to the (possibly past) expiry, and the
    ///      EntryPoint rejects inclusion past it.
    function _checkPolicyAndAuthorization(bytes32 policyId, address user)
        internal
        view
        returns (SponsorshipPolicy memory policy, uint256 authExpiry, uint256 tokenExpiry)
    {
        if (!registry.isPolicyActiveStored(policyId)) revert PolicyNotActive(policyId);
        policy = registry.getPolicy(policyId);
        if (policy.paymaster != address(this)) {
            revert WrongPaymasterBound(policyId, address(this), policy.paymaster);
        }
        // Phase 8.5 (8.5-CRIT-2): paymaster-side policy allowlist,
        // default DENY. Registry ACTIVE + bound to this paymaster is
        // NOT enough: the paymaster owner must have explicitly
        // allowlisted this policyId, or the op cannot spend the
        // shared EntryPoint deposit. This is the second, independent
        // gate behind admin-only policy creation — it holds even if
        // a policy was created before the gate existed, or if an
        // admin was tricked into creating a policy for an attacker
        // sponsor (the attacker can activate + authorize themself
        // under it, and still cannot spend through this paymaster).
        if (!allowedPolicies[policyId]) revert PolicyNotAllowlisted(policyId);
        // Single call for both the authorization decision and the expiry:
        // this mirrors registry.isAuthorized (granted AND not expired)
        // and avoids a second external call on the hot path. Phase 8.3
        // (R3): only the STORED granted flag is enforced here — the
        // expiry comparison against `block.timestamp` is removed; the
        // expiry is enforced by the validUntil clamp instead.
        (bool granted, uint256 authExpiry_) = registry.getAuthorization(policyId, user);
        if (!granted) {
            revert UserNotAuthorized(policyId, user);
        }
        authExpiry = authExpiry_;
        // Entitlement (check 5): delegated to
        // `registry.checkEntitlementWithExpiry`, which returns BOTH
        // the current balance AND the token type's expiry. An expired
        // entitlement does NOT fail here: its expiry is RETURNED and
        // the paymaster enforces it via the `validUntil` clamp below
        // (Phase 8.3, R2 — the clamp, not a `block.timestamp`
        // comparison, is the enforcement point; the EntryPoint
        // rejects inclusion past it with AA32). A codeless /
        // unsupported token still fails closed instead of reverting
        // (Phase 3.1 remediation, Defects 3 + 4).
        // The paymaster holds no NFT address of its own, so there is
        // no second entitlement read to keep in sync: this call IS the
        // paymaster's validation path, and `evaluateSponsorship` above
        // uses the same call for its advisory check.
        if (policy.entitlementTokenId != 0) {
            (bool entitled, uint256 tokenExpiry_) = registry.checkEntitlementWithExpiry(policyId, user);
            if (!entitled) {
                revert EntitlementInvalid(policyId, user);
            }
            tokenExpiry = tokenExpiry_;
        }
    }

    /// @notice Validation check 6: every (target, selector) the UserOp
    ///         will call must be allowlisted under the policy.
    function _checkAllowlist(SponsorshipPolicy memory policy, bytes calldata callData) internal view {
        (address[] memory targets, bytes4[] memory selectors) = _extractCalls(callData);
        for (uint256 i = 0; i < targets.length; i++) {
            // fail-fast rejection is intended: one disallowed call rejects the whole UserOp.
            // forge-lint: disable-next-line(require-revert-in-loop)
            if (!_isAllowedTarget(policy, targets[i])) revert TargetNotAllowed(targets[i]);
            // see above.
            // forge-lint: disable-next-line(require-revert-in-loop)
            if (!_isAllowedSelector(policy, selectors[i])) revert SelectorNotAllowed(selectors[i]);
        }
    }

    /// @notice Validation check 7: per-transaction gas bound (the
    ///         Pharos-critical check). Pharos charges by gas_limit at
    ///         inclusion, so the bound is on the UserOp's DECLARED
    ///         limits, never on an estimate. totalGasLimit = call +
    ///         verification + preVerification.
    /// @return worstCaseCost Limit-based worst-case cost (wei) for the
    ///         quota/budget checks: max of the EntryPoint's `maxCost`
    ///         and our own computation including the paymaster's
    ///         verification/postOp gas (see header decision 3).
    function _checkGasBoundAndCost(SponsorshipPolicy memory policy, ParsedUserOp memory parsed, uint256 maxCost)
        internal
        pure
        returns (uint256 worstCaseCost)
    {
        uint256 totalGasLimit =
            parsed.callGasLimit + parsed.verificationGasLimit + parsed.preVerificationGas; // checked math
        if (totalGasLimit > policy.maxGasPerTx) {
            revert GasBoundExceeded(totalGasLimit, policy.maxGasPerTx);
        }
        uint256 callCap = policy.maxCallGasLimit == 0 ? policy.maxGasPerTx : policy.maxCallGasLimit;
        if (parsed.callGasLimit > callCap) revert CallGasLimitExceeded(parsed.callGasLimit, callCap);
        uint256 verificationCap =
            policy.maxVerificationGasLimit == 0 ? policy.maxGasPerTx : policy.maxVerificationGasLimit;
        if (parsed.verificationGasLimit > verificationCap) {
            revert VerificationGasLimitExceeded(parsed.verificationGasLimit, verificationCap);
        }
        uint256 preVerificationCap =
            policy.maxPreVerificationGas == 0 ? policy.maxGasPerTx : policy.maxPreVerificationGas;
        if (parsed.preVerificationGas > preVerificationCap) {
            revert PreVerificationGasExceeded(parsed.preVerificationGas, preVerificationCap);
        }

        // Finding 1 (Phase 7): the declared paymaster gas limits are
        // FLOORED at the measured values (docs/GAS_REPORT.md). An op
        // declaring less could never complete validation / postOp
        // inside its declared limit: validation would AA33 at
        // inclusion, and postOp would run out of gas, leaving the
        // spend unrecorded while the sponsor was still charged. The
        // floors are also the postOp gas RESERVE: because the
        // declared limits are >= the floors, the worst-case cost
        // below always prices at least POST_OP_GAS_FLOOR of postOp
        // gas against quota/budget.
        if (parsed.pmVerificationGasLimit < VALIDATION_GAS_FLOOR) {
            revert PmVerificationGasTooLow(parsed.pmVerificationGasLimit, VALIDATION_GAS_FLOOR);
        }
        if (parsed.pmPostOpGasLimit < POST_OP_GAS_FLOOR) {
            revert PmPostOpGasTooLow(parsed.pmPostOpGasLimit, POST_OP_GAS_FLOOR);
        }

        // Checked math: an overflow reverts, which is fail-closed.
        uint256 fullCost = (totalGasLimit + parsed.pmVerificationGasLimit + parsed.pmPostOpGasLimit)
            * parsed.maxFeePerGas;
        worstCaseCost = maxCost > fullCost ? maxCost : fullCost;
    }

    /// @notice Validation checks 8-10: per-user quota (incl. daily
    ///         spend), sponsor budget, and rate limits.
    /// @dev Feature 2: committed reservations for OTHER UserOps are
    ///      subtracted from the available quota and daily spend before
    ///      the worst-case cost is compared (the op's OWN reservation
    ///      is excluded — see `_reservedForExcluding`). A validation
    ///      read failure reverts (fail-closed). When no reservation
    ///      contract is configured the deduction is 0 and behaviour
    ///      is exactly the pre-Feature-2 behaviour.
    function _checkSpending(
        bytes32 policyId,
        address user,
        SponsorshipPolicy memory policy,
        uint256 worstCaseCost,
        bytes32 userOpHash
    ) internal view {
        // --- Stream wiring (fail closed, remediation defect 1): a linked
        //      stream must be debitable, or the UserOp is denied outright.
        //      Validating against stream quota that postOp cannot debit
        //      is what made the stream effectively infinite.
        _requireStreamWiring(policyId, user);

        // --- Check 8: per-user quota (worst-case, limit-based cost). ---
        if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) {
            revert MaxSpendPerTxExceeded(worstCaseCost, policy.maxSpendPerTx);
        }
        uint256 reserved = _reservedForExcluding(policyId, user, userOpHash);
        uint256 availableQuota = _availableQuota(policyId, user);
        availableQuota = availableQuota > reserved ? availableQuota - reserved : 0;
        if (worstCaseCost > availableQuota) {
            revert InsufficientQuota(worstCaseCost, availableQuota);
        }
        uint256 dailyAvailable = _availableDailySpend(policyId, user);
        dailyAvailable = dailyAvailable > reserved ? dailyAvailable - reserved : 0;
        if (worstCaseCost > dailyAvailable) {
            revert InsufficientDailySpend(worstCaseCost, dailyAvailable);
        }
        // Phase 8.5 (8.5-MED-2): a defender read failure fails closed
        // with the check's own error, never with an uncaught revert
        // and never by passing the check. A codeless defender is
        // treated as a failed read (see check 1: try/catch does not
        // catch calls to addresses without code).
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) revert DefenderQuotaCheckFailed(policyId, user);
            try defender.checkQuota(policyId, user, worstCaseCost) returns (bool ok) {
                if (!ok) revert DefenderQuotaCheckFailed(policyId, user);
            } catch {
                revert DefenderQuotaCheckFailed(policyId, user);
            }
        }

        // --- Check 9: sponsor global budget. ---
        // Feature 2: committed reservations for OTHER UserOps are
        // subtracted from the remaining budget exactly as they are
        // from quota and daily spend above — a reservation commits
        // spend that postOp will deduct from the budget, so an op
        // must not validate against budget already committed to
        // another op. (Previously this check compared against the
        // full remaining budget, so two reserved ops could both
        // validate against the same final budget and overshoot it by
        // up to one maxSpendPerTx; the advisory _evaluateCosts path
        // already deducted reservations here.)
        uint256 remainingBudget = registry.getRemainingBudget(policyId);
        remainingBudget = remainingBudget > reserved ? remainingBudget - reserved : 0;
        if (worstCaseCost > remainingBudget) {
            revert InsufficientBudget(worstCaseCost, remainingBudget);
        }
        // Phase 8.5 (8.5-MED-2): same fail-closed try/catch as the
        // quota check above — a defender read failure (or a codeless
        // defender) rejects the op with `GlobalCapExceeded`, never
        // with an uncaught revert and never by passing the cap.
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) revert GlobalCapExceeded(worstCaseCost);
            try defender.checkGlobalCaps(worstCaseCost) returns (bool ok) {
                if (!ok) revert GlobalCapExceeded(worstCaseCost);
            } catch {
                revert GlobalCapExceeded(worstCaseCost);
            }
        }

        // --- Check 10: rate limits / tx-count caps. ---
        if (!_withinRateLimits(policyId, user, policy)) revert RateLimited(policyId, user);

        // --- Check 10c (Phase 8.5.8, U-7 §7.2/§6.5): attributable-
        //      funds cap. The op's worst-case cost must fit the
        //      ledger-attributed float (`E_p - R - H`, where R is
        //      ALL committed reservations for this policy, not just
        //      this user's). Direct deposits raise live `D` but not
        //      `E_p`, so they can never fund an op through this cap
        //      — the spending half of the §7 treatment. Placed last
        //      so the existing quota/budget/rate-limit errors keep
        //      their precedence.
        uint256 attributableAvailable = attributableFloat();
        if (worstCaseCost > attributableAvailable) {
            revert InsufficientAttributableFloat(worstCaseCost, attributableAvailable);
        }
    }

    /// @notice Pack `validationData` (v0.7): validUntil in bits [160:208),
    ///         validAfter = 0 in bits [208:256), aggregator = 0.
    /// @dev Phase 8.3 (R1–R4): `validUntil` is the CALLER-supplied anchor
    ///      from the 116-byte `paymasterData`, clamped down to every
    ///      stored expiry — policy expiry, authorization expiry, token
    ///      expiry (R2), stream end-time (R4), and (fix pass, F-EPOCH-1)
    ///      the mandatory reservation's stored `expiresAt`. The
    ///      EntryPoint enforces the clamped value (AA32) at inclusion;
    ///      inclusion-time re-validation re-checks the underlying state
    ///      fresh. On the legacy 84-byte path the anchor is
    ///      `block.timestamp + validityWindow` (TIMESTAMP executes —
    ///      the documented migration deviation). No `block.timestamp`
    ///      executes on the new-format path: every clamp compares
    ///      stored/caller values only. A clamped expiry already in the
    ///      past yields a `validUntil` in the past — the EntryPoint
    ///      rejects such an op (AA32) at inclusion/simulation; the
    ///      paymaster does not need `now` to enforce it. That is what
    ///      closes F-EPOCH-1: a wall-clock-expired reservation whose
    ///      stored hour epoch has not advanced still reads valid in
    ///      `hasValidReservation`, but the op's `validUntil` is clamped
    ///      to its (past) `expiresAt`, so the EntryPoint rejects it
    ///      anyway — with stored state only, no validation TIMESTAMP.
    function _packValidationData(
        SponsorshipPolicy memory policy,
        uint256 authExpiry,
        uint256 tokenExpiry,
        uint256 streamEnd,
        uint256 reservationExpiry,
        ParsedUserOp memory parsed
    ) internal view returns (uint256 validationData) {
        uint256 validUntil;
        if (parsed.legacyFormat) {
            // Legacy migration path: anchor at now by design
            // (ARCHITECTURE.md §2.4) — the only TIMESTAMP left in the
            // paymaster frame, and only for legacy ops.
            // forge-lint: disable-next-line(block-timestamp)
            validUntil = block.timestamp + uint256(validityWindow);
        } else {
            // New path: caller-supplied anchor; no TIMESTAMP executes.
            validUntil = uint256(parsed.callerValidUntil);
        }
        if (policy.expiry != 0 && policy.expiry < validUntil) validUntil = policy.expiry;
        if (authExpiry != 0 && authExpiry < validUntil) validUntil = authExpiry;
        if (tokenExpiry != 0 && tokenExpiry < validUntil) validUntil = tokenExpiry;
        if (streamEnd != 0 && streamEnd < validUntil) validUntil = streamEnd;
        if (reservationExpiry != 0 && reservationExpiry < validUntil) validUntil = reservationExpiry;
        if (validUntil > type(uint48).max) validUntil = type(uint48).max;
        // Safe: the line above clamps validUntil to uint48.max, so the cast cannot truncate.
        // forge-lint: disable-next-line(unsafe-typecast)
        validationData = uint256(uint48(validUntil)) << 160;
    }

    /// @notice End time of the stream validation authorized against, for
    ///         the `validUntil` clamp (Phase 8.3, R4). Returns 0 (no
    ///         clamp) when no stream is bound, the controller is unset /
    ///         codeless, or the controller does not implement the read
    ///         (pre-R4 / foreign controller) — the wiring check already
    ///         proved the stream debitable, so a missing end-time read
    ///         degrades to the pre-R4 behaviour (no clamp) rather than
    ///         bricking the op.
    function _streamEndTime(bytes32 streamId) internal view returns (uint256 endTime) {
        if (streamId == bytes32(0)) return 0;
        if (address(streamController) == address(0) || address(streamController).code.length == 0) return 0;
        try streamController.streamEndTime(streamId) returns (uint256 e) {
            return e;
        } catch {
            return 0;
        }
    }

    /// @notice Absolute expiry (`expiresAt`) of the live reservation
    ///         for `userOpHash`, for the `validUntil` clamp (fix pass,
    ///         F-EPOCH-1). Returns 0 (no clamp) when no reservation
    ///         layer is wired, the layer is codeless, or no live
    ///         reservation exists for the hash. The reservation
    ///         contract itself returns 0 for terminal/unknown hashes,
    ///         so a settled/released reservation never clamps an op.
    ///         The caller passes a non-zero value ONLY for
    ///         mandatory-reservation policies: a non-mandatory op with
    ///         an (expired) reservation must NOT be clamped to it,
    ///         because it does not need a reservation to be admitted.
    /// @dev Phase 8.5 (8.5-LOW-7): a FAILED/UNIMPLEMENTED read no
    ///      longer degrades to 0 for a MANDATORY policy — the F-EPOCH-1
    ///      clamp that closes the stale-epoch fail-open depends on
    ///      this read, so an unreadable layer under a mandatory
    ///      policy reverts `ReservationExpiryReadFailed`
    ///      (fail-closed) instead of admitting the op unclamped. The
    ///      caller invokes this helper ONLY for mandatory-reservation
    ///      policies (non-mandatory ops pass a literal 0 and never
    ///      call it), so the revert can only fire under a mandatory
    ///      policy, against a non-conforming (foreign / pre-fix)
    ///      reservation layer: `_requireReservationIfMandatory`
    ///      already proved a live reservation exists for this hash
    ///      before packing, and the shipped
    ///      `SponsorshipReservation` implements the read. The
    ///      pre-fix 0-on-failed-read degradation is gone on every
    ///      reachable path (8.5-INFO-6 is closed by this fix). The
    ///      single argument is deliberate: validation is near solc's
    ///      16-slot limit and this helper is called with the full
    ///      validation frame live.
    function _reservationExpiry(bytes32 userOpHash) internal view returns (uint256 expiresAt) {
        if (address(reservation) == address(0) || address(reservation).code.length == 0) return 0;
        try reservation.reservationExpiry(userOpHash) returns (uint256 e) {
            return e;
        } catch {
            revert ReservationExpiryReadFailed(userOpHash);
        }
    }

    // ------------------------------------------------------------------------
    // IPaymasterV07 — postOp settlement (§2.5)
    // ------------------------------------------------------------------------

    /// @notice Settle a UserOp after execution: deduct the ACTUAL charged
    ///         cost from quota/budget. Called ONLY by the EntryPoint.
    /// @dev Invariant VIII: reverted UserOps (`opReverted`) are still
    ///      charged — the sponsor paid the gas, so the spend is still
    ///      recorded. Registry/defender calls are try/catch'd and failures
    ///      are emitted — EXCEPT the stream debit: a linked stream is a
    ///      mandatory dependency, so a failed `spendFromStream` REVERTS
    ///      the settlement (remediation defect 1) instead of silently
    ///      falling back to the base ledger. Accounting is idempotent per
    ///      UserOp hash (defence-in-depth; canonical v0.7.0 calls
    ///      `postOp` exactly once — there is no `postOpReverted`
    ///      retry).
    ///      Stream split (Finding 1, Phase 7): the stream absorbs
    ///      min(SETTLED cost, streamAvailable) first, where the settled
    ///      cost is `actualGasCost + postOpGasReserveCost`; the registry
    ///      absorbs the remainder. `recordSpend` is always called
    ///      (even with 0) so the registry's tx counts stay exact.
    ///      Invariant: streamPortion + basePortion == actualGasCost +
    ///      postOpGasReserveCost (see `SpendSettled`).
    ///      R-1: the stream settled against is the one PINNED in the
    ///      validation context, not the current `streamOf` mapping — an
    ///      unlink/re-link between validation and inclusion cannot
    ///      reroute an in-flight op. If the pinned stream was CANCELLED
    ///      in that window, settlement REVERTS `StreamDebitFailed` with
    ///      the full actual gas cost: `accruedQuota` reads 0 for a
    ///      cancelled stream, so without this check the debit would be
    ///      skipped (portion 0) and the base ledger would silently
    ///      absorb the whole cost. A live stream drained to 0 by a
    ///      concurrent op is different — that is the accepted
    ///      validation-vs-inclusion race (bounded by one maxSpendPerTx
    ///      PAIRWISE — (N−1) × maxSpendPerTx for N ops, Phase 8.2
    ///      RISK-4 / design test T11) and settles normally. The two
    ///      are distinguished by the explicit `isStreamCancelled` read,
    ///      not by the quota value.
    function postOp(PostOpMode mode, bytes calldata context, uint256 actualGasCost, uint256 actualUserOpFeePerGas)
        external
        override
        nonReentrant
    {
        if (msg.sender != address(entryPoint)) revert CallerNotEntryPoint();
        // Phase 8.5.8 (O-E1): measure the postOp gas from here —
        // every gas unit spent below (decode, settle, registry,
        // defender, revocation detection) is charged to the deposit
        // by the EntryPoint, and the exact-charge reconstruction
        // (see `_reconstructSettledCharge`) needs the total. The
        // measurement is taken again just before the `settledSpent`
        // write, late in this function; the small tail after it is
        // `OE1_POST_OP_TAIL_GAS`. Stored in the `ctx` struct
        // (memory), not a stack local — see the struct note.
        PostOpContext memory ctx = _decodeContext(context);
        ctx.postOpGasStart = gasleft();
        bytes32 policyId = ctx.policyId;
        address user = ctx.user;
        bytes32 userOpHash = ctx.userOpHash;

        // Idempotency: canonical v0.7.0 calls `postOp` exactly ONCE
        // per op — there is NO `postOpReverted` retry (the
        // EntryPoint SKIPS the postOp call entirely in that mode;
        // see the header O-E1 note). The guard is retained as
        // defence-in-depth: a hypothetical second call must not
        // double-count the settlement.
        if (settled[userOpHash]) return;
        settled[userOpHash] = true;

        // Finding 1 (Phase 7): settle the SETTLED cost, not the
        // pre-postOp `actualGasCost` alone. The EntryPoint charges
        // the paymaster deposit for postOp gas but measures
        // `actualGasCost` BEFORE postOp runs; the reserve pinned at
        // validation (gas units, >= POST_OP_GAS_FLOOR) prices that
        // share at the actual fee. The reserve is a deliberate
        // OVER-record (upper bound on the true postOp charge) for
        // the QUOTA ledgers (registry, defender, stream, event):
        // quota can only deplete faster than the deposit, never
        // slower. settledCost <= worstCaseCost by construction:
        // actualGasCost is bounded by the declared pre-postOp limits
        // and the reserve by the declared postOp limit, both priced
        // at maxFeePerGas in validation, while settlement prices at
        // actualUserOpFeePerGas <= maxFeePerGas.
        uint256 postOpGasReserveCost = ctx.postOpGasReserve * actualUserOpFeePerGas;
        uint256 settledCost = actualGasCost + postOpGasReserveCost;

        // Phase 8.5.8 (O-E1): the paymaster's OWN funding ledger
        // (`settledSpent`, i.e. X_p) does NOT use the reserve
        // over-record. It did in the U-7 step-3 write, and that was
        // WRONG for the funding ledger: the reserve over-records
        // the true charge by ~269k gas/op (19B control: settled
        // 994,431 vs true 725,345), so X_p ran ahead of the live
        // deposit and `SHORT_obs = E_p - D_live - prefund`
        // drifted NEGATIVE ~269k gas/op — past the -δ lower side
        // after ~4 settled ops, false-halting validation (the
        // pre-fix comment claimed the opposite sign). The funding
        // ledger instead records the RECONSTRUCTED true charge
        // (`_reconstructSettledCharge`, written late below, after
        // the settlement work, so the measured postOp gas T
        // covers it). The quota ledgers above/below keep
        // `settledCost` deliberately. A reverted-`postOp` charge
        // that never reaches this function is still caught — the
        // live `D` falls while `E_p` does not, so `SHORT_obs`
        // rises by exactly the unrecorded charge (the upper side
        // of the two-sided check; the reason the halt bound
        // exists). A `postOp` that reverts AFTER this point rolls
        // back the whole frame including the `settled` mark, so
        // there is no double-count — and no retry re-attempts it:
        // v0.7 calls `postOp` exactly once.
        // (The `settledSpent` write + `FundingLedgerUpdated`
        // event live at the end of this function, next to
        // `_emitSpendSettled`.)

        uint256 streamPortion = _debitStream(ctx.streamId, settledCost, actualGasCost);

        uint256 basePortion = settledCost - streamPortion;
        if (address(registry).code.length == 0) {
            // Codeless registry: nothing to record into; surface via event (no external call happens on this path).
            // forge-lint: disable-next-line(reentrancy-events)
            emit SpendRecordFailed(policyId, user, basePortion, "registry has no code");
        } else {
            try registry.recordSpend(policyId, user, basePortion) {} catch (bytes memory reason) {
                // this event is the ONLY record of a failed settlement; it must be emitted from the catch block, i.e. after the failed call.
                // forge-lint: disable-next-line(reentrancy-events)
                emit SpendRecordFailed(policyId, user, basePortion, reason);
            }
            // Phase 8.5 (8.5-LOW-10): the stream portion of the
            // settled cost consumes the DAILY ledger too, via the
            // registry's `recordStreamDailySpend` (daily bucket
            // only — no quota counters, no tx counts; the base
            // `recordSpend` above already counted the tx exactly
            // once). Previously the stream portion consumed no daily
            // ledger, so a stream-backed user could exceed
            // `dailySpendLimit` by the stream amount. Best-effort
            // with a loud event, like the base record: a failed
            // daily record must never lose the money accounting
            // above. Gas note: one extra external call per
            // stream-settled op — the postOp gas floor dependency
            // is tracked in the Phase 8.5 fix-pass report (the floor
            // was raised to 650k by the HIGH-1 fix in this pass).
            if (streamPortion > 0) {
                try registry.recordStreamDailySpend(policyId, user, streamPortion) {} catch (
                    bytes memory reason
                ) {
                    // forge-lint: disable-next-line(reentrancy-events)
                    emit StreamDailySpendRecordFailed(policyId, user, streamPortion, reason);
                }
            }
        }

        // Feature 2 — reconcile the op's reservation, if any, against
        // the settled cost (Finding 1: settledCost = actualGasCost +
        // postOpGasReserveCost). BEST-EFFORT with a loud event, by
        // design (header decision 12): the money accounting above is
        // authoritative and must never be lost because secondary
        // reservation bookkeeping failed. The cancelled-stream
        // fail-closed path already ran in _debitStream above, so a
        // cancelled stream can never reach settle through postOp.
        // A settle that reverts here means the reservation was
        // released/failed concurrently (reserver racing settlement)
        // or the ledger misbehaved — the spend stays recorded in the
        // ledgers, the reservation stays terminal, and monitoring
        // reconciles via ReservationSettleFailed. Ops with no
        // reservation skip this entirely (hasReservation gate).
        if (address(reservation) != address(0)) {
            if (address(reservation).code.length == 0) {
                // Codeless reservation contract: nothing to settle into; surface via event (no external call happens on this path).
                // forge-lint: disable-next-line(reentrancy-events)
                emit ReservationSettleFailed(userOpHash, "reservation has no code");
            } else {
                try reservation.hasReservation(userOpHash) returns (bool exists) {
                    if (exists) {
                        try reservation.settle(userOpHash, settledCost) {} catch (bytes memory reason) {
                            // this event is the ONLY record of a failed reservation settle; it must be emitted from the catch block.
                            // forge-lint: disable-next-line(reentrancy-events)
                            emit ReservationSettleFailed(userOpHash, reason);
                        }
                    }
                } catch (bytes memory reason) {
                    // see above.
                    // forge-lint: disable-next-line(reentrancy-events)
                    emit ReservationSettleFailed(userOpHash, reason);
                }
            }
        }

        // Defender reporting (best-effort; never breaks settlement).
        // See header decision 6 for why attempts are recorded here and
        // not during validation.
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) {
                // Codeless defender: nothing to report to; surface via event (no external call happens on this path).
                // forge-lint: disable-next-line(reentrancy-events)
                emit DefenderReportFailed(policyId, user, "defender has no code");
            } else {
                try defender.recordSpend(policyId, user, settledCost) {} catch {
                    // see above.
                    // forge-lint: disable-next-line(reentrancy-events)
                    emit DefenderReportFailed(policyId, user, "recordSpend");
                }
                try defender.recordAttempt(policyId, user) {} catch {
                    // see above.
                    // forge-lint: disable-next-line(reentrancy-events)
                    emit DefenderReportFailed(policyId, user, "recordAttempt");
                }
                // Phase 8.4 follow-up (F-DEF-1): the failure feed. A
                // failed validation can never be recorded on-chain
                // (decision 6), but an INCLUDED op whose target call
                // reverted IS observable here — record it so the
                // defender's `getFailureRate` reflects real
                // included-but-reverted ops instead of reading 0
                // forever. Only `opReverted` records: `opSucceeded`
                // is not a failure, and `postOpReverted` can never
                // reach this block — canonical v0.7.0 SKIPS the
                // postOp call entirely in that mode (there is no
                // retry), so no failure recording is due for it.
                // Best-effort like
                // the other defender calls: a failed record is an
                // event, never a settlement revert. Gas: one cold
                // bucket write + event, failure path only — the
                // worst-case `opReverted` postOp is measured in
                // GasProfilesPhase84 (still under the 650k floor).
                if (mode == PostOpMode.opReverted) {
                    try defender.recordFailure(policyId) {} catch {
                        // forge-lint: disable-next-line(reentrancy-events)
                        emit DefenderReportFailed(policyId, user, "recordFailure");
                    }
                }
            }
        }

        // Phase 8.3 (R9): detection only — if the policy was paused /
        // revoked, the authorization revoked, or the entitlement
        // transferred away between validation and inclusion, emit the
        // tripwire event. This runs AFTER settlement: the spend is
        // recorded in full either way (Invariant VIII), and this check
        // can never revert postOp or skip a settlement (every read is
        // try/catch'd; on any read failure the event is simply skipped
        // — an undetectable change is not an unrecorded spend).
        _detectRevocation(policyId, user, userOpHash);

        // settlement is complete only after the registry/defender calls above, so this event must come last.
        // Phase 8.5.8 (O-E1): record the reconstructed true charge
        // in the funding ledger (X_p) — see the comment at the
        // `settledCost` computation above. Extracted to
        // `_recordFundingLedger` so `postOp` stays under the
        // 16-slot limit.
        _recordFundingLedger(ctx, actualGasCost, actualUserOpFeePerGas, ctx.postOpGasStart);
        // forge-lint: disable-next-line(reentrancy-events)
        _emitSpendSettled(
            Settlement({
                policyId: policyId,
                user: user,
                userOpHash: userOpHash,
                mode: mode,
                actualGasCost: actualGasCost,
                streamPortion: streamPortion,
                basePortion: basePortion,
                postOpGasReserveCost: postOpGasReserveCost
            })
        );
    }

    /// @notice Debit the pinned stream's share of the settled cost.
    /// @dev Extracted from `postOp` so `postOp` stays under the 16-slot
    ///      stack limit. Behaviour is unchanged: a linked stream is a
    ///      MANDATORY dependency (remediation defect 1) — ANY failure
    ///      REVERTS the settlement, so the base ledger NEVER silently
    ///      absorbs a stream debit. A revert here rolls back the whole
    ///      `postOp` (including the `settled` mark) and is terminal:
    ///      canonical v0.7.0 calls `postOp` exactly once and never
    ///      re-attempts the debit (there is no `postOpReverted`
    ///      retry).
    /// @param streamId The stream validation pinned (bytes32(0) = base only).
    /// @param settledCost The full settled cost (actual + postOp reserve).
    /// @param actualGasCost The EntryPoint's pre-postOp cost, used as the
    ///      amount in the R-1 `StreamDebitFailed` revert (unchanged).
    /// @return streamPortion min(settledCost, streamAvailable), 0 when no stream.
    function _debitStream(bytes32 streamId, uint256 settledCost, uint256 actualGasCost)
        internal
        returns (uint256 streamPortion)
    {
        if (streamId == bytes32(0)) return 0;
        if (address(streamController) == address(0) || address(streamController).code.length == 0) {
            revert StreamControllerNotConfigured();
        }
        // R-1: a stream cancelled after validation must fail LOUD.
        // `accruedQuota` returns 0 for a cancelled stream, so the
        // portion below would be 0, the debit would be skipped
        // entirely, and the base ledger would silently absorb the
        // whole cost — the same fail-open Defect 1 closed, reached
        // through a state change instead of a wiring miss. The
        // amount is the FULL actual gas cost: a cancelled stream can
        // absorb none of it, and the whole cost was authorized
        // against a stream that no longer exists. Cancellation is
        // terminal: there is no `postOpReverted` retry that would
        // re-attempt the debit, and the spend stays unrecorded in
        // BOTH ledgers (fail-loud, same trade-off as Defect 1) —
        // the live deposit falls while `E_p` does not, so the
        // validation-time halt check catches the gap at the next
        // op. The
        // try/catch only covers controllers that do not implement
        // the read (pre-R-1 / foreign controllers): for those the
        // debit below stays authoritative — `spendFromStream`
        // reverts on a cancelled stream whenever the portion is
        // nonzero. `GasStreamController` implements this read.
        bool cancelled;
        try streamController.isStreamCancelled(streamId) returns (bool c) {
            cancelled = c;
        } catch {
            cancelled = false;
        }
        if (cancelled) revert StreamDebitFailed(streamId, actualGasCost);
        uint256 streamAvailable;
        try streamController.accruedQuota(streamId) returns (uint256 available) {
            streamAvailable = available;
        } catch {
            revert StreamNotFound(streamId);
        }
        streamPortion = settledCost < streamAvailable ? settledCost : streamAvailable;
        if (streamPortion > 0) {
            try streamController.spendFromStream(streamId, streamPortion) {} catch {
                revert StreamDebitFailed(streamId, streamPortion);
            }
        }
    }

    /// @notice Reconstruct the EntryPoint's true deposit charge for
    ///         this op, in wei (8.5.8 O-E1; 8.5.4 ACCOUNTING_MODEL
    ///         §2.3, GAS_METHODOLOGY §4). The EntryPoint charges
    ///         `A0 + F_PREAMBLE + T + penalty` gas at
    ///         `actualUserOpFeePerGas`, where A0 is the pre-postOp
    ///         gas, F_PREAMBLE the v0.7 preamble, T the postOp
    ///         execution gas and penalty 10% of the unused declared
    ///         execution gas. The paymaster reconstructs it as:
    ///         - `A0_gas = actualGasCost / actualUserOpFeePerGas`
    ///           (exact: the EntryPoint computed actualGasCost as
    ///           A0_gas * fee);
    ///         - `preOpGas = pmValidationGas + preVerificationGas
    ///           + OE1_PREOP_ACCOUNT_OVERHEAD_GAS` (pinned /
    ///           declared / calibrated);
    ///         - `T_eff = postOpGasUsed + OE1_POST_OP_TAIL_GAS`;
    ///         - `penalty = 0.1 * max(0, (callGasLimit +
    ///           postOpGasReserve) - max(0, A0_gas - preOpGas +
    ///           OE1_PREAMBLE_GAS + T_eff))`.
    ///         Returns 0 (caller skips the write) when the context
    ///         carries no reconstruction inputs (96/128/160-byte
    ///         legacy contexts: `callGasLimit == 0`) or when the fee
    ///         is zero (a zero-fee op cannot be charged). The
    ///         design error budget is ~11,000 gas/op (8.5.4 §2.5);
    ///         the residual is dominated by the account-validation
    ///         gas the paymaster cannot observe (0.1x leverage).
    /// @param ctx The decoded postOp context (256-byte format).
    /// @param actualGasCost The EntryPoint's pre-postOp cost (wei).
    /// @param actualUserOpFeePerGas The fee the EntryPoint charged at.
    /// @param postOpGasUsed postOp gas measured from entry to the
    ///        late measurement point (excludes the tail; the
    ///        first-write premium is added by the caller when
    ///        `settledSpent == 0`).
    /// @return chargeTrue The reconstructed true charge in wei.
    function _reconstructSettledCharge(
        PostOpContext memory ctx,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas,
        uint256 postOpGasUsed
    ) internal pure returns (uint256 chargeTrue) {
        if (ctx.callGasLimit == 0) return 0;
        if (actualUserOpFeePerGas == 0) return 0;
        uint256 actualGas = actualGasCost / actualUserOpFeePerGas;
        uint256 preOpGas = ctx.pmValidationGas + ctx.preVerificationGas + OE1_PREOP_ACCOUNT_OVERHEAD_GAS;
        uint256 postOpGasEff = postOpGasUsed + OE1_POST_OP_TAIL_GAS;
        // Execution gas used by the op's own call + the postOp work
        // (saturating: a calibration overshoot must not underflow).
        uint256 executionGasUsed = actualGas + OE1_PREAMBLE_GAS + postOpGasEff;
        if (executionGasUsed > preOpGas) {
            executionGasUsed -= preOpGas;
        } else {
            executionGasUsed = 0;
        }
        uint256 executionGasLimit = ctx.callGasLimit + ctx.postOpGasReserve;
        uint256 penalty = 0;
        if (executionGasLimit > executionGasUsed) {
            penalty = (executionGasLimit - executionGasUsed) / 10;
        }
        uint256 chargeTrueGas = actualGas + OE1_PREAMBLE_GAS + postOpGasEff + penalty;
        chargeTrue = chargeTrueGas * actualUserOpFeePerGas;
    }

    /// @notice Record the reconstructed true charge in the funding
    ///         ledger (X_p = `settledSpent`). Extracted from
    ///         `postOp` for the stack limit. The late `gasleft()`
    ///         measurement makes T cover the whole settlement; the
    ///         tail after it is `OE1_POST_OP_TAIL_GAS`. Skips the
    ///         write (no event) when the reconstruction returns 0:
    ///         legacy contexts carry no inputs, and a fabricated
    ///         charge is worse than a visible gap — the
    ///         validation-time halt check (`_checkFundingLedger`)
    ///         catches the unrecorded outflow at the next op. The
    ///         write is unconditional in this contract's storage —
    ///         NOT via the external `recordSpend` try/catch (CH-14).
    ///         A `postOp` revert anywhere rolls this back too.
    function _recordFundingLedger(
        PostOpContext memory ctx,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas,
        uint256 postOpGasStart
    ) internal {
        uint256 postOpGasUsed = postOpGasStart - gasleft();
        // First-ever `settledSpent` write costs 17,200 gas more
        // than the warm write (EIP-2929, see
        // `OE1_FIRST_WRITE_PREMIUM_GAS`); the tail constant is
        // warm-only, so the premium is added to the measured gas
        // here — exactly once per paymaster, never again.
        if (settledSpent == 0) postOpGasUsed += OE1_FIRST_WRITE_PREMIUM_GAS;
        uint256 chargeTrue = _reconstructSettledCharge(
            ctx, actualGasCost, actualUserOpFeePerGas, postOpGasUsed
        );
        if (chargeTrue == 0) return;
        settledSpent += chargeTrue;
        // forge-lint: disable-next-line(reentrancy-events)
        emit FundingLedgerUpdated(fundedTotal, settledSpent, withdrawnTotal, expectedDeposit());
    }

    /// @notice Phase 8.3 (R9): detect a stored-status change between
    ///         validation and inclusion and emit `SpendSettledAfterRevoke`.
    /// @dev Detection ONLY — never reverts, never skips settlement.
    ///      Checks stored status (policy ACTIVE, authorization granted,
    ///      entitlement balance), NOT expiry: expiry is already enforced
    ///      by `validUntil` (EntryPoint AA32) at inclusion, so a
    ///      `postOp` expiry check would be defence-in-depth only. First
    ///      failing check wins (policy → authorization → entitlement).
    ///      Every external read is guarded (codeless registry → skip;
    ///      reverting read → skip): an unreadable registry must not
    ///      break settlement. The spend was already recorded by the
    ///      caller before this runs.
    function _detectRevocation(bytes32 policyId, address user, bytes32 userOpHash) internal {
        if (address(registry).code.length == 0) return;
        try registry.isPolicyActiveStored(policyId) returns (bool active) {
            if (!active) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "policy inactive");
                return;
            }
        } catch {
            return;
        }
        try registry.getAuthorization(policyId, user) returns (bool granted, uint256) {
            if (!granted) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "authorization revoked");
                return;
            }
        } catch {
            return;
        }
        // Entitlement re-check: balance + stored status (TIMESTAMP-free).
        // A `false` here means the entitlement was transferred away or
        // the token was unwired between validation and inclusion.
        try registry.checkEntitlement(policyId, user) returns (bool entitled) {
            if (!entitled) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "entitlement invalid");
            }
        } catch {}
    }

    /// @notice The eight `SpendSettled` fields, packed into one memory
    ///         struct so `postOp` passes a single argument to the emit
    ///         helper: the 8-argument call next to the settlement
    ///         locals trips solc's 16-slot "stack too deep" limit.
    struct Settlement {
        bytes32 policyId;
        address user;
        bytes32 userOpHash;
        PostOpMode mode;
        uint256 actualGasCost;
        uint256 streamPortion;
        uint256 basePortion;
        uint256 postOpGasReserveCost;
    }

    /// @notice Emit `SpendSettled` from a memory struct (see above).
    function _emitSpendSettled(Settlement memory st) internal {
        emit SpendSettled(
            st.policyId, st.user, st.userOpHash, st.mode, st.actualGasCost, st.streamPortion, st.basePortion,
            st.postOpGasReserveCost
        );
    }

    // ------------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------------

    /// @notice Decode the account's execution callData into the list of
    ///         (target, selector) pairs it will call.
    /// @dev Supports SimpleAccount-style `execute` / `executeBatch` only.
    ///      Any other shape reverts (fail-closed). A value-only inner
    ///      call (empty calldata) has no selector to allowlist and reverts.
    function _extractCalls(bytes calldata callData)
        internal
        pure
        returns (address[] memory targets, bytes4[] memory selectors)
    {
        if (callData.length < 4) revert UnknownExecutionShape();
        // safe: the length check above guarantees at least 4 bytes; the first 4 bytes ARE the function selector.
        // forge-lint: disable-next-line(unsafe-typecast)
        bytes4 selector = bytes4(callData[:4]);

        if (selector == EXECUTE_SELECTOR) {
            (address dest,, bytes memory func) = abi.decode(callData[4:], (address, uint256, bytes));
            if (func.length < 4) revert EmptyCallData();
            targets = new address[](1);
            targets[0] = dest;
            selectors = new bytes4[](1);
            // safe: the length check above guarantees at least 4 bytes; the first 4 bytes ARE the inner call's selector.
            // forge-lint: disable-next-line(unsafe-typecast)
            selectors[0] = bytes4(func);
        } else if (selector == EXECUTE_BATCH_SELECTOR) {
            (address[] memory dests,, bytes[] memory funcs) =
                abi.decode(callData[4:], (address[], uint256[], bytes[]));
            if (dests.length != funcs.length) revert BatchLengthMismatch();
            targets = dests;
            selectors = new bytes4[](funcs.length);
            for (uint256 i = 0; i < funcs.length; i++) {
                // fail-fast rejection is intended: one empty inner call rejects the whole batch.
                // forge-lint: disable-next-line(require-revert-in-loop)
                if (funcs[i].length < 4) revert EmptyCallData();
                // safe: the length check above guarantees at least 4 bytes.
                // forge-lint: disable-next-line(unsafe-typecast)
                selectors[i] = bytes4(funcs[i]);
            }
        } else {
            revert UnknownExecutionShape();
        }
    }

    /// @notice True if (target, selector) is allowlisted under the policy.
    /// @dev CROSS-PRODUCT allowlist (Phase 8.5, 8.5-LOW-9 — accepted
    ///      design choice, see runbook §8.5): any allowed selector is
    ///      usable on ANY allowed target; there is no per-(target,
    ///      selector) pairing. Sponsors must only allowlist a selector
    ///      that is safe on every allowlisted target. The paymaster,
    ///      registry, EntryPoint and stream controller can NEVER be
    ///      allowlisted (defence in depth — even if an admin adds them,
    ///      the check below still rejects). An empty allowlist means
    ///      "nothing allowed" (deny-by-default).
    function _isAllowed(SponsorshipPolicy memory policy, address target, bytes4 selector)
        internal
        view
        returns (bool)
    {
        return _isAllowedTarget(policy, target) && _isAllowedSelector(policy, selector);
    }

    function _isAllowedTarget(SponsorshipPolicy memory policy, address target) internal view returns (bool) {
        if (target == address(this)) return false;
        if (target == address(registry)) return false;
        if (target == address(entryPoint)) return false;
        if (target == address(streamController)) return false;
        for (uint256 i = 0; i < policy.allowedTargets.length; i++) {
            if (policy.allowedTargets[i] == target) return true;
        }
        return false;
    }

    function _isAllowedSelector(SponsorshipPolicy memory policy, bytes4 selector) internal pure returns (bool) {
        for (uint256 i = 0; i < policy.allowedSelectors.length; i++) {
            if (policy.allowedSelectors[i] == selector) return true;
        }
        return false;
    }

    /// @notice Combined available quota: registry base remaining + stream
    ///         accrued (0 if no stream is linked). Saturates at
    ///         type(uint256).max; an unlimited base cap stays unlimited.
    function _availableQuota(bytes32 policyId, address user) internal view returns (uint256) {
        uint256 base = registry.getRemainingQuota(policyId, user);
        if (base == type(uint256).max) return type(uint256).max;
        uint256 streamAvailable = _streamAvailableFor(policyId, user);
        uint256 total = base + streamAvailable;
        return total < base ? type(uint256).max : total; // saturating add
    }

    /// @notice Available DAILY spend: the registry's daily remaining
    ///         (Phase 8.5, 8.5-LOW-10). The stream portion of a spend
    ///         now consumes the daily ledger at settlement
    ///         (`recordStreamDailySpend` in `postOp`), so the daily
    ///         remaining already reflects stream spend and the stream
    ///         accrued amount must NOT be added here again — adding
    ///         it would double-count the stream portion (once via
    ///         the ledger, once via the accrual) and understate the
    ///         daily remaining. Before this fix the stream portion
    ///         consumed no daily ledger, so this function added the
    ///         stream accrued amount; that shape is what let a
    ///         stream-backed user exceed `dailySpendLimit` by the
    ///         stream amount. Quota (`_availableQuota`) still adds
    ///         stream accrued — quota and daily spend are separate
    ///         ledgers with separate settlement paths.
    function _availableDailySpend(bytes32 policyId, address user) internal view returns (uint256) {
        return registry.getRemainingDailySpend(policyId, user);
    }

    /// @notice Phase 8.4 — mandatory reservation enforcement.
    /// @dev Runs AFTER the quota/budget checks so `worstCaseCost` is
    ///      known: a valid reservation must cover at least the op's
    ///      worst-case cost, otherwise a token reservation (e.g. 1 wei)
    ///      would satisfy the presence check while the race it exists
    ///      to close stayed open. TIMESTAMP-free: validity (including
    ///      expiry) is judged inside the reservation contract against
    ///      the registry's STORED hour epoch. Fail-closed at every
    ///      step: no reservation layer wired, codeless layer, unreadable
    ///      layer, or an invalid reservation all revert — never pass.
    ///      A policy with `requiresReservation == false` returns
    ///      immediately (explicitly authorized non-reservation policy).
    ///      F-EPOCH-1 (fix pass): the stored-epoch judgement can still
    ///      read true for a wall-clock-expired reservation while the
    ///      epoch lags. That staleness is closed at ADMISSION, not in
    ///      this view: `_packValidationData` clamps `validUntil` to
    ///      the reservation's stored `expiresAt`, so the EntryPoint
    ///      rejects the op (AA32) even when this check passes on a
    ///      stale epoch. No `block.timestamp` is read on this path.
    function _requireReservationIfMandatory(
        SponsorshipPolicy memory policy,
        address user,
        bytes32 userOpHash,
        uint256 worstCaseCost
    ) internal view {
        if (!policy.requiresReservation) return;
        if (address(reservation) == address(0)) revert ReservationNotConfigured();
        if (address(reservation).code.length == 0) revert ReservationNotConfigured();
        bool valid;
        try reservation.hasValidReservation(policy.policyId, user, userOpHash, worstCaseCost) returns (bool v) {
            valid = v;
        } catch {
            revert ReservationReadFailed(policy.policyId, user);
        }
        if (!valid) revert ReservationRequired(policy.policyId, userOpHash);
    }

    /// @notice Committed reservations for (policy, user), EXCLUDING
    ///         the op's own active, unexpired reservation for
    ///         `userOpHash` (Feature 2, header decision 12).
    /// @dev 0 when no reservation contract is configured. REVERTS
    ///      when a configured contract has no code or cannot be read
    ///      (fail-closed: ignoring committed reservations would
    ///      overstate available quota).
    function _reservedForExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        internal
        view
        returns (uint256 reserved)
    {
        if (address(reservation) == address(0)) return 0;
        if (address(reservation).code.length == 0) revert ReservationNotConfigured();
        try reservation.reservedForExcluding(policyId, user, userOpHash) returns (uint256 r) {
            return r;
        } catch {
            revert ReservationReadFailed(policyId, user);
        }
    }

    /// @notice Total committed reservations for (policy, user) — the
    ///         advisory `evaluateSponsorship` path, which has no
    ///         userOpHash to exclude and must never revert.
    /// @return ok False when the reservation contract is configured
    ///         but unreadable (caller treats the op as ineligible).
    function _reservedTotal(bytes32 policyId, address user)
        internal
        view
        returns (bool ok, uint256 reserved)
    {
        if (address(reservation) == address(0)) return (true, 0);
        if (address(reservation).code.length == 0) return (false, 0);
        try reservation.reservedFor(policyId, user) returns (uint256 r) {
            return (true, r);
        } catch {
            return (false, 0);
        }
    }

    /// @notice Accrued quota of the stream linked to (policy, user), or 0.
    /// @dev Fail-closed on the stream component only: an unreadable
    ///      stream contributes 0, the registry base quota still applies.
    function _streamAvailableFor(bytes32 policyId, address user) internal view returns (uint256) {
        bytes32 streamId = streamOf[policyId][user];
        if (streamId == bytes32(0)) return 0;
        return _streamAvailable(streamId);
    }

    function _streamAvailable(bytes32 streamId) internal view returns (uint256) {
        if (address(streamController) == address(0)) return 0;
        // A high-level try/catch does NOT catch a call to an address
        // without code (see header decision 9) — check first, so a
        // codeless controller contributes 0 instead of reverting.
        if (address(streamController).code.length == 0) return 0;
        try streamController.accruedQuota(streamId) returns (uint256 available) {
            return available;
        } catch {
            return 0;
        }
    }

    /// @notice Outcome of the stream-wiring check for one linked stream.
    /// @dev Single source of truth for `_requireStreamWiring` (reverting,
    ///      validation path) and `_isStreamWiringOk` (boolean, advisory
    ///      path) so the two can never drift apart. `Cancelled` is NOT a
    ///      wiring failure: a cancelled stream contributes 0 quota
    ///      (`accruedQuota` reads 0), so the op is authorized on the base
    ///      ledger only and `_boundStreamId` pins `bytes32(0)` — the
    ///      link is stale but harmless until the owner calls
    ///      `clearStream`. Treating it as a failure would brick base-only
    ///      sponsorship the moment a stream is cancelled.
    enum StreamWiringStatus {
        Ok,
        ControllerNotConfigured,
        ControllerInvalid,
        SpenderNotAuthorized,
        StreamNotFound,
        Cancelled
    }

    /// @notice Verify the wiring of the stream linked to (policy, user).
    /// @dev Returns `Ok` when no stream is linked (base quota only) or
    ///      when the linked stream is fully wired: controller configured
    ///      and live, this paymaster authorized as a spender, and the
    ///      stream readable. `Cancelled` when the linked stream was
    ///      cancelled (it contributes 0 quota; wiring is irrelevant).
    ///      Any other outcome means stream quota the paymaster counted
    ///      at validation could never be debited in `postOp` — the
    ///      fail-closed direction is to refuse the op.
    function _streamWiringStatus(bytes32 policyId, address user) internal view returns (StreamWiringStatus) {
        bytes32 streamId = streamOf[policyId][user];
        if (streamId == bytes32(0)) return StreamWiringStatus.Ok;
        if (address(streamController) == address(0) || address(streamController).code.length == 0) {
            return StreamWiringStatus.ControllerNotConfigured;
        }
        // R-1: a cancelled stream is not a wiring failure — it simply
        // contributes 0 quota. Check it BEFORE the spender read, so a
        // cancelled stream whose spender was also revoked does not
        // brick base-only sponsorship. If the controller does not
        // implement the read (pre-R-1 / foreign controller) the call
        // reverts and we fall through to the legacy checks below, which
        // produce the same outcomes as before this change.
        try streamController.isStreamCancelled(streamId) returns (bool cancelled) {
            if (cancelled) return StreamWiringStatus.Cancelled;
        } catch {}
        // NOTE: the authorization result is captured outside the try's
        // returns-block on purpose — a revert inside that block would
        // be caught by the catch clause and misreported as invalid.
        bool authorized;
        try streamController.authorizedSpenders(address(this)) returns (bool ok) {
            authorized = ok;
        } catch {
            return StreamWiringStatus.ControllerInvalid;
        }
        if (!authorized) return StreamWiringStatus.SpenderNotAuthorized;
        try streamController.accruedQuota(streamId) returns (uint256) {
            return StreamWiringStatus.Ok;
        } catch {
            return StreamWiringStatus.StreamNotFound;
        }
    }

    /// @notice Revert unless the stream linked to (policy, user) is fully
    ///         wired (see `_streamWiringStatus`). Called from validation
    ///         before any quota is counted. A cancelled link passes: it
    ///         contributes 0 quota and the op is authorized base-only.
    function _requireStreamWiring(bytes32 policyId, address user) internal view {
        StreamWiringStatus status = _streamWiringStatus(policyId, user);
        if (status == StreamWiringStatus.Ok) return;
        if (status == StreamWiringStatus.Cancelled) return;
        if (status == StreamWiringStatus.ControllerNotConfigured) revert StreamControllerNotConfigured();
        if (status == StreamWiringStatus.ControllerInvalid) revert StreamControllerInvalid();
        if (status == StreamWiringStatus.SpenderNotAuthorized) {
            revert StreamSpenderNotAuthorized(streamOf[policyId][user], address(this));
        }
        revert StreamNotFound(streamOf[policyId][user]);
    }

    /// @notice Boolean form of `_streamWiringStatus` for the advisory
    ///         `evaluateSponsorship` path, which must never revert.
    ///         A cancelled link is "ok": the op is eligible base-only.
    function _isStreamWiringOk(bytes32 policyId, address user) internal view returns (bool) {
        StreamWiringStatus status = _streamWiringStatus(policyId, user);
        return status == StreamWiringStatus.Ok || status == StreamWiringStatus.Cancelled;
    }

    /// @notice The stream id validation authorized against, pinned into
    ///         the `postOp` context (R-1, see header decision 5).
    /// @dev Returns `bytes32(0)` (base only) when no stream is linked
    ///      or the linked stream was already cancelled at validation
    ///      time — a cancelled stream contributed 0 quota, so there is
    ///      nothing for `postOp` to settle against it. Otherwise returns
    ///      the linked stream id. A controller that does not implement
    ///      `isStreamCancelled` falls back to the linked id (the debit
    ///      in `postOp` stays authoritative for it).
    function _boundStreamId(bytes32 policyId, address user) internal view returns (bytes32) {
        bytes32 streamId = streamOf[policyId][user];
        if (streamId == bytes32(0)) return bytes32(0);
        if (address(streamController) == address(0) || address(streamController).code.length == 0) {
            return bytes32(0);
        }
        try streamController.isStreamCancelled(streamId) returns (bool cancelled) {
            return cancelled ? bytes32(0) : streamId;
        } catch {
            return streamId;
        }
    }

    /// @notice Decode a `postOp` context into its fields.
    /// @dev Current format (Phase 8.5.8, O-E1): `abi.encode(policyId,
    ///      user, userOpHash, streamId, postOpGasReserve,
    ///      callGasLimit, preVerificationGas, pmValidationGas)` —
    ///      256 bytes. The last three fields are the exact-charge
    ///      reconstruction inputs (`_reconstructSettledCharge`):
    ///      the declared call gas limit and pre-verification gas
    ///      plus the paymaster-validation gas measured at
    ///      validation. Previous format (Finding 1): 160 bytes
    ///      (first five fields); R-1 format: 128 bytes (first
    ///      four); legacy format (pre-R-1): 96 bytes (first three).
    ///      Shorter contexts still decode — the reconstruction
    ///      fields default to 0, and `postOp` SKIPS the
    ///      `settledSpent` write for them (see
    ///      `_reconstructSettledCharge`) instead of recording a
    ///      fabricated charge. Any other length reverts via
    ///      `abi.decode` (fail-closed).
    /// @notice The decoded `postOp` context, as ONE memory struct so
    ///         `postOp` spends one stack slot on it instead of five
    ///         (see `postOp`).
    struct PostOpContext {
        bytes32 policyId;
        address user;
        bytes32 userOpHash;
        bytes32 streamId;
        uint256 postOpGasReserve;
        uint256 callGasLimit;
        uint256 preVerificationGas;
        uint256 pmValidationGas;
        // Phase 8.5.8 (O-E1): gasleft() at postOp entry, for the
        // exact-charge reconstruction. NOT decoded from the
        // context — set by `postOp` right after `_decodeContext`.
        // Stored in the struct (memory) rather than a stack local:
        // `postOp` is at the 16-slot limit and a plain local
        // overflows it.
        uint256 postOpGasStart;
    }

    function _decodeContext(bytes calldata context) internal view returns (PostOpContext memory ctx) {
        if (context.length == 256) {
            // Current format (Phase 8.5.8, O-E1): all eight fields,
            // including the reconstruction inputs.
            (
                ctx.policyId,
                ctx.user,
                ctx.userOpHash,
                ctx.streamId,
                ctx.postOpGasReserve,
                ctx.callGasLimit,
                ctx.preVerificationGas,
                ctx.pmValidationGas
            ) = abi.decode(context, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256));
        } else if (context.length == 160) {
            // Finding-1 format: policyId, user, userOpHash,
            // streamId, postOpGasReserve (gas units, pinned at validation).
            (ctx.policyId, ctx.user, ctx.userOpHash, ctx.streamId, ctx.postOpGasReserve) =
                abi.decode(context, (bytes32, address, bytes32, bytes32, uint256));
        } else if (context.length == 128) {
            // R-1 format: no reserve pinned; use the floor (conservative
            // over-record for an op admitted under the old pricing).
            (ctx.policyId, ctx.user, ctx.userOpHash, ctx.streamId) =
                abi.decode(context, (bytes32, address, bytes32, bytes32));
            ctx.postOpGasReserve = POST_OP_GAS_FLOOR;
        } else {
            // Pre-R-1 format (96 bytes): stream from the mapping, reserve
            // at the floor.
            (ctx.policyId, ctx.user, ctx.userOpHash) = abi.decode(context, (bytes32, address, bytes32));
            ctx.streamId = streamOf[ctx.policyId][ctx.user];
            ctx.postOpGasReserve = POST_OP_GAS_FLOOR;
        }
    }

    /// @notice Rate-limit check (validation step 10).
    /// @dev With a defender configured, its `checkRateLimit` is the
    ///      authority (it reads the registry's exact tx-count ledgers
    ///      plus its attempt ledger). Without one, the same caps are
    ///      enforced directly against the registry's remaining-count
    ///      reads (0 = unlimited, per Sergeant 1's zero semantics).
    ///      Phase 8.5 (8.5-MED-2): a defender read failure (or a
    ///      codeless defender) fails closed — the op is rate-limited
    ///      (`false`), never admitted on an unreadable limit and
    ///      never bricked by an uncaught revert.
    function _withinRateLimits(bytes32 policyId, address user, SponsorshipPolicy memory policy)
        internal
        view
        returns (bool)
    {
        if (address(defender) != address(0)) {
            if (address(defender).code.length == 0) return false;
            try defender.checkRateLimit(policyId, user) returns (bool ok) {
                return ok;
            } catch {
                return false;
            }
        }
        if (policy.txCountCap != 0 && registry.getUserTxCount(policyId, user) >= policy.txCountCap) return false;
        if (policy.dailyTxLimit != 0 && registry.getRemainingDailyTx(policyId, user) == 0) return false;
        if (policy.maxTxPerWindow != 0 && registry.getRemainingWindowTx(policyId, user) == 0) return false;
        return true;
    }
}
