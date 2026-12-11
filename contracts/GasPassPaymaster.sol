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
import {GasPassPaymasterLib, ParsedUserOp, PostOpContext, Settlement, StreamWiringStatus, EvalAddrs, EvalCall, SpendCaps, FundingLedger} from "./GasPassPaymasterLib.sol";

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
    /// @notice Phase 8.5.23 (S4F2 Design E): returns the post-debit
    ///         `spent` (see `IGasStreamControllerLib` in
    ///         GasPassPaymasterLib.sol). This interface is only the
    ///         stored-pointer type — the paymaster never calls the
    ///         spend through it (the lib does) — but the signature
    ///         must match the shipped controller.
    function spendFromStream(bytes32 streamId, uint256 amount) external;
    function authorizedSpenders(address spender) external view returns (bool allowed);
    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled);
    /// @notice Phase 8.5.18 (R-23 D1): cancelled OR paused — the
    ///      combined read `_boundStreamId` uses so a paused stream
    ///      pins `bytes32(0)` (base-only) exactly like a cancelled
    ///      one, in a single call.
    function isStreamInactive(bytes32 streamId) external view returns (bool inactive);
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

    // ------------------------------------------------------------------------
    // CH-46 validation-path gas stipends (Phase 8.5.10, Sergeant 2)
    // ------------------------------------------------------------------------
    /// @notice Gas stipends for this contract's side of validation-path
    ///         external reads (see `GasPassPaymasterLib`'s constants
    ///         for the library's side — same values, keep in sync).
    ///         A malicious/slow pointer must not burn unbounded gas
    ///         inside `validatePaymasterUserOp`; exhaustion reverts
    ///         the read (fail-closed with the check's own error) while
    ///         the caller keeps its own gas. Sized from isolated
    ///         honest costs (registry struct reads ~65k, defender halt
    ///         reads ~7.5k, stream/reservation tail reads ~29-31k
    ///         isolated / ~5k warm, EntryPoint balanceOf ~9.8k) plus
    ///         margin; the GasProfiles suite (Method A) arbitrates the
    ///         honest fit. NOTE: the tail stipend (20k) is deliberately
    ///         tight — `_streamEndTime` / `_reservationExpiry` run at
    ///         the END of validation (prefix ~280k in the worst case),
    ///         so only a small stipend keeps a tail burn under the
    ///         floor; the honest tail reads are warm by then (the same
    ///         layers were read earlier in validation).
    uint256 internal constant VALIDATION_REGISTRY_CALL_GAS = 100_000;
    uint256 internal constant VALIDATION_DEFENDER_HALT_CALL_GAS = 20_000;
    uint256 internal constant VALIDATION_STREAM_CALL_GAS = 50_000;
    uint256 internal constant VALIDATION_RESERVATION_CALL_GAS = 50_000;
    uint256 internal constant VALIDATION_ENTRYPOINT_CALL_GAS = 30_000;
    uint256 internal constant VALIDATION_TAIL_CALL_GAS = 20_000;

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
    ///         RECALIBRATION (Phase 8.5.9, F-858-1): 16,000 →
    ///         16,800 (+800). The library extraction moved the
    ///         `recordFundingLedger` DELEGATECALL plus its ABI
    ///         argument/return encoding (~781 gas/op measured) to
    ///         AFTER the measurement point, so the old tail
    ///         under-counted by ~781 gas/op (steady-state error
    ///         883 → 1,664, cumulative SHORT_obs 6,107 → 10,012
    ///         gwei, 91% of budget). +800 re-centres the
    ///         steady-state error at ~864 gas and the cumulative
    ///         at ~6,012 gwei. The library's copy of this constant
    ///         MUST stay identical (it cannot import this contract).
    ///         RECALIBRATION (Phase 8.5.13, C12-02): 16,800 →
    ///         17,944 (+1,144). Closer 12 re-measured the landed
    ///         8.5.11 tree and found the steady-state error was
    ///         +1,030 gas/op, not ~864 as the 8.5.9 note claimed
    ///         (the 8.5.9 S3 re-measurement on the landed tree
    ///         already recorded 1,030; the ~864 figure was a
    ///         pre-land estimate). A +1,030 gas/op systematic
    ///         under-record self-trips the upper halt
    ///         (`SHORT_obs > H_halt`) by volume alone after
    ///         ~58k ops @ 1 gwei / ~5.8k @ 10 gwei / ~580 @
    ///         100 gwei. The reconstruction is linear in this
    ///         constant with slope 0.9 (each +1 gas of tail adds
    ///         +1 gas to the recorded charge and -0.1 gas via the
    ///         10% penalty term), so +1,144 recentres the
    ///         steady-state error at +1 gas/op (measured on the
    ///         8.5.13 tree: 1, 1, 1, 1 steady state; first-op
    ///         1,693, the one-time nonce-0 effect). `H_halt`
    ///         itself is NOT raised: it sits at/below the proven
    ///         gross masking bound (~0.0603 ether), so raising it
    ///         would weaken the halt. The fix is at the drift
    ///         source, not the threshold. Guard:
    ///         `tests/regression/Phase8513Sergeant3.t.sol`
    ///         50-op long-run drift test (cumulative SHORT_obs
    ///         <= 11,000 gas after 50 ops; FAILS on the old
    ///         constant at op 10).
    uint256 public constant OE1_POST_OP_TAIL_GAS = 17_944;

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

    /// @notice R-23 F-A latch: once true, streams on this unit may
    ///         only run under the mandatory cumulative bound
    ///         (defender wired with nonzero `globalSpendCap`,
    ///         reservation layer wired, policy requires reservation
    ///         with finite maxSpendPerTx/perUserCap/sponsorBudget),
    ///         enforced at `enableStreamBounds`, at every later
    ///         pointer/policy/stream config change, and re-checked
    ///         at validation for stream-linked ops. IRREVERSIBLE:
    ///         there is deliberately no disable function — a unit
    ///         that has promised bounded streams cannot silently
    ///         unbound them. Default false preserves legacy unit
    ///         semantics exactly (streams then carry the documented
    ///         R-23 residual); the production deployment sequence
    ///         MUST call `enableStreamBounds()` before linking any
    ///         stream (VerifyDeployment checks this latch).
    bool public streamBoundsEnforced;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event RegistryUpdated(address indexed oldRegistry, address indexed newRegistry);
    event DefenderUpdated(address indexed oldDefender, address indexed newDefender);
    event StreamControllerUpdated(address indexed oldController, address indexed newController);
    event ReservationContractUpdated(address indexed oldReservation, address indexed newReservation);
    event GuardianUpdated(address indexed oldGuardian, address indexed newGuardian);
    event StreamLinked(bytes32 indexed policyId, address indexed user, bytes32 indexed streamId);
    /// @notice R-23 F-A: the stream-bounds latch was enabled.
    ///         `boundPolicyId` is bytes32(0) when enabled before
    ///         binding (the policy leg is then enforced at
    ///         `setPolicyAllowed` / `setStream` / validation).
    event StreamBoundsEnforced(address indexed defender, uint256 globalSpendCap, bytes32 boundPolicyId);
    /// @notice R-23 F-C: fallback quota debit failed; base
    ///         settlement still proceeded and recorded. Emitted
    ///         from library code via DELEGATECALL (declared here
    ///         for the ABI, like the other settlement events).
    event FallbackDebitFailed(bytes32 indexed streamId, uint256 amount);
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
    /// @notice Phase 8.5.30 Task 1 (S3F1 Architecture B, PROTOTYPE
    ///         P-B2 ONLY): the candidate stream controller's runtime
    ///         codehash does not equal the pinned audited
    ///         `GasStreamController` codehash. Declared for source
    ///         readability; the P-B2 setter reverts with this selector
    ///         via assembly (see `setStreamController`). Selector
    ///         cast-verified: `0x10aafa54`.
    error ControllerCodehashMismatch(address controller);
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
    /// @notice R-23 F-A: stream bounds are enforced on this unit
    ///         but a mandatory bound is missing. Reason codes:
    ///         1 defender not configured, 2 defender globalSpendCap
    ///         zero/unreadable, 3 policy does not require
    ///         reservation, 4 maxSpendPerTx zero, 5 perUserCap
    ///         zero, 6 sponsorBudget zero, 7 reservation contract
    ///         not configured, 8 policy unreadable, 9 stream
    ///         controller not configured. Same signature as the
    ///         library's error (identical selector).
    error StreamBoundsNotMet(bytes32 policyId, uint8 reason);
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
    // Phase 8.5.9 (change 8 / CH-28, coordinator integration of the
    // Sergeant 2 freeze draft): pointer re-point refused while the
    // unit is live. DEVIATION from the draft (documented in the fix
    // report): the freeze engages only once a policy is BOUND
    // (`boundPolicyId != 0`) AND (deposit > 0 OR live reservations).
    // The draft froze on deposit alone, which would break the
    // harness/deploy flow that funds in setUp and wires the
    // reservation afterwards (deployReservation, 21 call sites) — all
    // of them run BEFORE any policy is bound.
    // Phase 8.5.10 (CH-43, Sergeant 1) CORRECTS the deviation's
    // justification, which Gate D proved UNSOUND as stated: "no
    // policy's funds are committed yet" is FALSE — the sanctioned
    // bootstrap flow funds via `depositToEntryPoint` BEFORE any
    // policy is bound, so a funded-but-unbound unit CAN hold live
    // funds, and a bound-but-unfunded unit CAN be re-pointed at a
    // registry that knows nothing of its policy and then funded into
    // the broken state, which the freeze locks in. The freeze is
    // therefore sound ONLY under the explicit trust assumption
    // "the OWNER is trusted until the unit is bound+funded" — NOT
    // under a "no funds" rationale. The attestation for that
    // assumption is: (a) constructor code checks (a wiring pointer
    // with no code is rejected at deploy time); (b) the deploy-time
    // verification script `scripts/VerifyWiring.s.sol`, which MUST
    // pass after wiring and before the unit is treated as
    // deployable — it rejects inconsistent wiring (defender /
    // controller / reservation reading a different registry, or a
    // registry that does not know the bound policy); (c) the funding
    // guard in `depositToEntryPoint`, which refuses to fund a bound
    // unit whose registry no longer knows the bound policy
    // (`PolicyBindingBroken`) instead of silently skipping the gate.
    // Once bound and funded, the pointers are frozen; un-freezing
    // requires draining the deposit and settling/releasing
    // reservations first (the same wind-down the allowlist freeze
    // already requires). If the registry/reservation pointer itself
    // is broken (codeless or non-conforming), the reservation leg
    // may revert and the unit must be abandoned (redeploy) — same
    // recovery as F-S1-1.
    error PointersFrozenWhileFunded(bytes32 boundPolicyId, uint256 deposit);
    /// @notice Phase 8.5.8 (U-7, §7.4): `rebaselineDeposit()` must
    ///         run while the paymaster is paused (pause → rebaseline
    ///         → unpause). Re-anchoring live sponsorship would let a
    ///         surplus be adopted while ops are still validating
    ///         against the old anchor.
    error RebaselineRequiresPause();
    /// @notice Phase 8.5.8 (U-7, §6.6): a native withdrawal exceeds
    ///         the paymaster's own PHRS balance.
    error InsufficientNativeBalance(uint256 amount, uint256 balance);
    /// @notice Phase 8.5.31 (S1, V-4b): native withdrawal call failed.
    ///         Custom error replacing the `require(ok, "native transfer
    ///         failed")` string reason — same fail-closed behaviour,
    ///         no string data in the runtime bytecode.
    error NativeTransferFailed();
    /// @notice Phase 8.5.8 (U-7, §7.4): the bound policy no longer
    ///         names this paymaster in the registry, so the 1:1
    ///         binding the funding ledger relies on is broken.
    error PolicyBindingBroken(bytes32 boundPolicyId);
    /// @notice Phase 8.5.10 (CH-43, Sergeant 1): a wiring pointer
    ///      (registry / defender / stream controller) was set to an
    ///      address with no code. Constructor-only attestation: the
    ///      pointer must be a contract (or address(0) where the
    ///      pointer is optional). Costs init code only, never runtime.
    error PointerHasNoCode(address pointer);
    /// @notice Phase 8.5.10 (CH-47, Sergeant 2): the linked
    ///         `GasPassPaymasterLib` did not answer the constructor
    ///         probe correctly (see the constructor) — a fallback-only
    ///         / codeless / stale link. Deployment aborts. This is the
    ///         deploy-time backstop for the link; the primary control
    ///         is the codehash pin (`scripts/VerifyLibraryLink.s.sol`
    ///         + the SDK check in `sdk/examples/local-deploy.ts`).
    error LibraryLinkMismatch();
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
        // Phase 8.5.10 (CH-43): wiring pointers must be contracts,
        // not EOAs — an EOA registry/defender/controller would fail
        // every read or, worse, silently satisfy a code-length skip.
        // Optional pointers (defender / streamController) may still
        // be address(0) ("not configured"). Init code only: this
        // costs nothing against the EIP-170 runtime limit. (The
        // EntryPoint is NOT code-checked here: `DepositInfo` proves
        // `getDepositInfo` fails closed for a codeless EntryPoint,
        // and that test constructs with one.)
        if (registry_.code.length == 0) revert PointerHasNoCode(registry_);
        if (defender_ != address(0) && defender_.code.length == 0) {
            revert PointerHasNoCode(defender_);
        }
        if (streamController_ != address(0) && streamController_.code.length == 0) {
            revert PointerHasNoCode(streamController_);
        }
        if (validityWindow_ < 60 || validityWindow_ > 3600) revert InvalidValidityWindow(validityWindow_);
        // Phase 8.5.10 (CH-47): library-link probe — the linked
        // `GasPassPaymasterLib` must answer a known pure query
        // correctly (`expectedDepositValue(100, 40, 10, 5) == 55`),
        // or deployment aborts. A fallback-only / codeless linked
        // library returns empty returndata and this high-level call
        // reverts; a stale library with a different formula also
        // aborts. Catches fallback-only and stale links at DEPLOY
        // time — not a targeted malicious library that implements
        // the probe correctly (the codehash pin is the primary
        // control for that). Init code only: costs nothing against
        // the EIP-170 runtime limit.
        if (GasPassPaymasterLib.expectedDepositValue(100, 40, 10, 5) != 55) revert LibraryLinkMismatch();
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
    /// @dev Phase 8.5.9 (change 8 / CH-28): frozen while the unit is
    ///      live (see `_requirePointersNotFrozen`).
    function setRegistry(address registry_) external onlyOwner {
        _requirePointersNotFrozen();
        if (registry_ == address(0)) revert ZeroAddress();
        // Phase 8.5.13 (CH-43): a re-point at a codeless address must
        // revert — the freeze below would otherwise lock it in.
        _requireHasCode(registry_);
        address oldRegistry = address(registry);
        registry = IGasPassRegistry(registry_);
        emit RegistryUpdated(oldRegistry, registry_);
    }

    /// @notice Point at a (re)deployed SelfDefendingController (or 0).
    /// @dev Phase 8.5.9 (change 8 / CH-28): frozen while the unit is
    ///      live (see `_requirePointersNotFrozen`).
    function setDefender(address defender_) external onlyOwner {
        _requirePointersNotFrozen();
        // Phase 8.5.13 (CH-43): a re-point at a codeless address must
        // revert; address(0) ("no defender configured") still passes.
        _requireHasCode(defender_);
        // address(0) is intentionally allowed: it means "no defender configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldDefender = address(defender);
        defender = ISelfDefendingControllerExtended(defender_);
        // R-23 F-A: on a bounds-enforced unit the defender leg can
        // never be removed or swapped for an uncapped defender
        // (checked after assignment; a revert rolls it back).
        _requireBoundsFor(boundPolicyId);
        emit DefenderUpdated(oldDefender, defender_);
    }

    /// @notice Phase 8.5.30 Task 1 (S3F1 Architecture B, PROTOTYPE
    ///         P-B2 ONLY): immutable codehash pin of the audited
    ///         `GasStreamController` deployment. PROTOTYPE VALUE: the
    ///         BI-rig pin (`0x9d9e…5147` — see the lib's
    ///         `S3F1_PINNED_CONTROLLER_CODEHASH` note). Per-deployment
    ///         and per-exact-build: recompute from the deployment
    ///         artifact (VerifyDeployment C1) before use. Private, not
    ///         public: a public constant would emit a getter (+65 B,
    ///         measured in the setter-size decomposition) for no
    ///         on-chain benefit.
    bytes32 internal constant S3F1_PINNED_STREAM_CONTROLLER_CODEHASH =
        0x18bd9082d3c5719eb5677f1be48dc3923d20be8d850f2213002e3d477bb1e0eb;

    /// @notice Point at a (re)deployed GasStreamController (or 0).
    /// @dev Phase 8.5.9 (change 8 / CH-28): frozen while the unit is
    ///      live (see `_requirePointersNotFrozen`).
    ///      Phase 8.5.30 Task 1 (S3F1 Architecture B, PROTOTYPE P-B2
    ///      ONLY): setter prevention — the candidate must be
    ///      address(0) ("no streams configured") or a contract whose
    ///      runtime codehash equals the pin. This REPLACES the
    ///      `_requireHasCode` call (subsumed: `extcodehash` returns 0
    ///      for a codeless address, which reverts
    ///      `PointerHasNoCode` with the exact pre-existing selector
    ///      `0xccf748ac`). Hand-written assembly, deliberately — the
    ///      Solidity form costs ~+94 B in isolation and the paymaster
    ///      has 14 B of margin (see the setter-size decomposition).
    function setStreamController(address streamController_) external onlyOwner {
        _requirePointersNotFrozen();
        // Phase 8.5.13 (CH-43): a re-point at a codeless address must
        // revert; address(0) ("no streams configured") still passes.
        // Phase 8.5.31 (S1, V-3): pin check, same two cases as P-B2
        // but with ONE revert block — the selector is picked in
        // assembly (codeless -> PointerHasNoCode 0xccf748ac,
        // mismatch -> ControllerCodehashMismatch 0x10aafa54).
        // Behaviour identical to P-B2; saves the duplicated
        // mstore/revert sequence.
        if (streamController_ != address(0)) {
            assembly {
                let h := extcodehash(streamController_)
                if iszero(eq(h, S3F1_PINNED_STREAM_CONTROLLER_CODEHASH)) {
                    let sel := 0x10aafa54
                    if iszero(h) { sel := 0xccf748ac }
                    mstore(0, shl(224, sel))
                    mstore(4, streamController_)
                    revert(0, 36)
                }
            }
        }
        // address(0) is intentionally allowed: it means "no streams configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldController = address(streamController);
        streamController = IGasStreamControllerMinimal(streamController_);
        // R-23 F-A: any controller change on a bounds-enforced unit
        // re-proves the mandatory bound (checked after assignment;
        // a revert rolls it back). Once a policy is bound, disabling
        // (address(0)) reverts reason 9 — a latched, bound unit
        // cannot shed its controller leg; pre-bind, only the
        // defender leg is checked and binding re-proves the rest.
        _requireBoundsFor(boundPolicyId);
        emit StreamControllerUpdated(oldController, streamController_);
    }

    /// @notice Point at a (re)deployed SponsorshipReservation (or 0).
    /// @dev address(0) disables the reservation layer entirely:
    ///      validation and settlement behave exactly as before the
    ///      layer existed. Takes effect at the NEXT validation.
    ///      Phase 8.5.9 (change 8 / CH-28): frozen while the unit is
    ///      live (see `_requirePointersNotFrozen`).
    function setReservation(address reservation_) external onlyOwner {
        _requirePointersNotFrozen();
        // Phase 8.5.13 (CH-43): a re-point at a codeless address must
        // revert; address(0) ("no reservations configured") still passes.
        _requireHasCode(reservation_);
        // R-23 F-A: the reservation layer is load-bearing for the
        // bundle-proof cap (F-B); it cannot be removed from a
        // bounds-enforced unit.
        if (streamBoundsEnforced && reservation_ == address(0)) {
            revert StreamBoundsNotMet(boundPolicyId, 7);
        }
        // address(0) is intentionally allowed: it means "no reservations configured".
        // forge-lint: disable-next-line(missing-zero-check)
        address oldReservation = address(reservation);
        reservation = ISponsorshipReservation(reservation_);
        emit ReservationContractUpdated(oldReservation, reservation_);
    }

    /// @notice Phase 8.5.13 (CH-43): a wiring pointer being set must be
    ///         a contract when nonzero. address(0) stays allowed for the
    ///         optional pointers (defender / streamController /
    ///         reservation) — it means "not configured"; the registry
    ///         (required) rejects zero separately in its setter. A
    ///         codeless pointer would fail every read or silently
    ///         satisfy a code-length skip, and the Change 8 freeze would
    ///         then lock the bad wiring in permanently once the unit is
    ///         bound+funded. One shared helper, not four inline checks.
    /// @dev SIZE: hand-written assembly, deliberately — the Solidity
    ///         form costs ~109 bytes of runtime across the four call
    ///         sites + helper, enough to push the paymaster over the
    ///         EIP-170 limit (F-858-1 re-opened). The assembly form is
    ///         a single `EXTCODESIZE` + conditional revert with the
    ///         `PointerHasNoCode(address)` selector (`0xccf748ac`,
    ///         verified: `cast sig "PointerHasNoCode(address)"`), no
    ///         ABI-encode/decode machinery — same revert data as the
    ///         constructor's Solidity-form check. Precedent:
    ///         `_linkedStreamCancelled` below uses assembly for the
    ///         same reason. NOTE on the condition: `gt(pointer, 0)`
    ///         (not `and(pointer, ...)` — that would mask to the
    ///         address's lowest bit and only revert for odd addresses).
    function _requireHasCode(address pointer) internal view {
        assembly {
            if and(gt(pointer, 0), iszero(extcodesize(pointer))) {
                mstore(0, shl(224, 0xccf748ac))
                mstore(4, pointer)
                revert(0, 36)
            }
        }
    }

    /// @notice Phase 8.5.31 (S1, V-5): shared EntryPoint-configured
    ///         check — one `EXTCODESIZE` + revert site instead of four
    ///         identical inline checks. Behaviour identical.
    function _requireEntryPoint() internal view {
        if (address(entryPoint).code.length == 0) revert EntryPointNotConfigured();
    }

    /// @notice Phase 8.5.9 (change 8 / CH-28): the pointer setters
    ///         freeze once the unit is LIVE — a policy is bound
    ///         (`boundPolicyId != 0`) AND the unit holds a deposit
    ///         (`getDeposit() > 0`) or live reservations for its
    ///         bound policy. The initial wiring (unfunded, unbound,
    ///         no live reservations) is unaffected. The reservation
    ///         leg is read only when both pointers are live contracts
    ///         (`code.length > 0` — EXTCODESIZE of address(0) is 0,
    ///         so no separate zero check is needed): a codeless
    ///         reservation/registry pointer must NOT brick the repair
    ///         path for an UNFUNDED unit (the deposit leg already
    ///         freezes funded units, so skipping the leg there loses
    ///         nothing). Single revert site (size: the paymaster sits
    ///         240 bytes under the EIP-170 limit — every byte counts).
    function _requirePointersNotFrozen() internal view {
        if (boundPolicyId == bytes32(0)) return;
        uint256 depositLive = getDeposit();
        bool frozen = depositLive > 0;
        if (
            !frozen &&
            address(reservation).code.length > 0 &&
            address(registry).code.length > 0 &&
            reservedTotalForBoundPolicy() > 0
        ) {
            frozen = true;
        }
        if (frozen) revert PointersFrozenWhileFunded(boundPolicyId, depositLive);
    }
    /// @notice Allow or reject a policyId for spending through this paymaster.
    /// @dev Phase 8.5.9 (F-858-1): the body lives in
    ///      `GasPassPaymasterLib.setPolicyAllowed` (external library).
    ///      The 1:1 binding is returned and assigned here (only on allow —
    ///      the binding never changes on a disallow); `onlyOwner` stays here.
    function setPolicyAllowed(bytes32 policyId, bool allowed) external onlyOwner {
        // R-23 F-A: binding a policy on a bounds-enforced unit
        // re-proves the full mandatory bound for that policy.
        if (allowed) _requireBoundsFor(policyId);
        bytes32 newBound = GasPassPaymasterLib.setPolicyAllowed(
            policyId, allowed, address(registry), address(entryPoint), address(defender), boundPolicyId, allowedPolicies
        );
        if (allowed) boundPolicyId = newBound;
    }

    /// @notice Phase 8.3 (R1): allow or reject the legacy 84-byte
    ///         `paymasterAndData` format. Set to false once the SDK has
    ///         shipped the 116-byte format (migration complete) — legacy
    ///         ops are then rejected with `InvalidPaymasterData`.
    ///         Re-enabling (true) is permitted but re-opens the
    ///         TIMESTAMP validation path for legacy ops; it is an ops
    ///         decision, logged by the event.
    ///         Phase 8.5.10 (CH-44): frozen while the unit is live
    ///         (see `_requirePointersNotFrozen`) — toggling the legacy
    ///         format on a funded unit must not be a silent admission
    ///         change.
    function setLegacyPaymasterDataAllowed(bool allowed) external onlyOwner {
        _requirePointersNotFrozen();
        legacyPaymasterDataAllowed = allowed;
        emit LegacyPaymasterDataAllowedUpdated(allowed);
    }

    /// @notice Set the emergency guardian (may be 0 to disable).
    /// @dev Phase 8.5.10 (CH-44): frozen while the unit is live
    ///      (see `_requirePointersNotFrozen`) — swapping in an
    ///      attacker guardian over a funded unit hands them pause
    ///      power over live sponsorship.
    function setGuardian(address guardian_) external onlyOwner {
        _requirePointersNotFrozen();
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

    /// @notice R-23 F-A: irreversibly enable mandatory stream
    ///         bounds on this unit. Reverts unless the defender leg
    ///         holds now (defender wired, `globalSpendCap` nonzero)
    ///         and, when a policy is already bound, the full bound
    ///         holds for it (reservation + controller wired, policy
    ///         requires reservation, finite caps). When enabled
    ///         before binding, the policy leg is enforced at
    ///         `setPolicyAllowed`, `setStream`, and validation.
    ///         Idempotent: enabling an already-enforced unit is a
    ///         no-op success (deployment scripts may re-run).
    ///         There is no disable: see `streamBoundsEnforced`.
    /// @dev Deployment order for a bounded-stream unit: wire
    ///      defender (set cap) + reservation + controller, call
    ///      `enableStreamBounds()`, then create/link/bind/fund —
    ///      every later step re-proves the bound, so no ordering
    ///      can sneak an unbounded stream in after the latch.
    function enableStreamBounds() external onlyOwner {
        if (streamBoundsEnforced) return;
        streamBoundsEnforced = true;
        // Re-prove the bound with the latch on (a revert rolls the
        // latch back): defender leg always, full policy leg when a
        // policy is already bound.
        _requireBoundsFor(boundPolicyId);
        emit StreamBoundsEnforced(
            address(defender), IDefenderParams(address(defender)).globalSpendCap(), boundPolicyId
        );
    }

    /// @notice R-23 F-A config gate with current pointers (no-op on
    ///         a legacy unit). `policyId == bytes32(0)` checks the
    ///         defender leg only.
    function _requireBoundsFor(bytes32 policyId) internal view {
        if (!streamBoundsEnforced) return;
        GasPassPaymasterLib.requireStreamBounds(
            address(registry), address(defender), address(reservation), address(streamController), policyId
        );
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
    ///      Phase 8.5.10 (CH-44): frozen while the unit is live
    ///      (see `_requirePointersNotFrozen`), EXCEPT re-linking OVER
    ///      a cancelled link — that is the legitimate recovery after
    ///      `cancelStream` (see `_linkedStreamCancelled`). A first
    ///      link, or a re-link over a LIVE link, must be wired before
    ///      the unit is bound+funded; a cleared (zero) link cannot be
    ///      re-linked while live — wind the unit down first, like
    ///      every other frozen re-point.
    function setStream(bytes32 policyId, address user, bytes32 streamId) external onlyOwner {
        if (!_linkedStreamCancelled(policyId, user)) _requirePointersNotFrozen();
        if (user == address(0)) revert ZeroAddress();
        // R-23 F-A: linking a stream on a bounds-enforced unit
        // re-proves the full mandatory bound for its policy (the
        // policy must already exist in the registry; create it
        // before linking). Unlinking via a zero streamId here is
        // the safe direction and stays allowed.
        if (streamId != bytes32(0)) _requireBoundsFor(policyId);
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
    ///      Phase 8.5.10 (CH-44): frozen while the unit is live
    ///      (see `_requirePointersNotFrozen`), EXCEPT unlinking a
    ///      CANCELLED link (legitimate recovery after `cancelStream`)
    ///      and clearing an already-zero link (a no-op). Unlinking a
    ///      LIVE link while bound+funded reverts.
    function clearStream(bytes32 policyId, address user) external onlyOwner {
        if (streamOf[policyId][user] != bytes32(0) && !_linkedStreamCancelled(policyId, user)) {
            _requirePointersNotFrozen();
        }
        streamOf[policyId][user] = bytes32(0);
        emit StreamUnlinked(policyId, user);
    }

    /// @notice Phase 8.5.10 (CH-44): true iff the stream currently
    ///         linked to (policyId, user) is CANCELLED. The recovery
    ///         direction for `setStream` / `clearStream` while the
    ///         unit is live. Fail-closed: no link, no controller, or
    ///         an unreadable/unknown stream all report false, so the
    ///         freeze applies.
    /// @dev SIZE: this probe is hand-written assembly, deliberately.
    ///      The Solidity form (`try controller.isStreamCancelled(..)`)
    ///      costs ~291 bytes of runtime — enough, with the rest of the
    ///      8.5.10 freeze, to push the paymaster 317 bytes over the
    ///      EIP-170 limit (F-858-1 re-opened). The assembly form is a
    ///      single `STATICCALL` with a hardcoded selector and a
    ///      32-byte return check, and no ABI-encode/decode or
    ///      try/catch machinery. Selector 0x87c5af1a is
    ///      `isStreamCancelled(bytes32)` (verified: `cast sig
    ///      "isStreamCancelled(bytes32)"`); the return is normalized
    ///      to 0/1 so a misbehaving controller cannot smuggle a
    ///      non-boolean word out. A staticcall to an EOA, to
    ///      address(0), or with an unknown stream id succeeds with
    ///      empty returndata or reverts — both read as "not
    ///      cancelled", so no separate code-length check is needed.
    ///      The call forwards all gas: this runs only in owner-only
    ///      setters (never on the validation path), so a slow
    ///      controller can only burn the owner's own gas (CH-46 is a
    ///      validation-path concern and is untouched by this).
    function _linkedStreamCancelled(bytes32 policyId, address user) private view returns (bool cancelled) {
        bytes32 current = streamOf[policyId][user];
        address controller = address(streamController);
        if (current == bytes32(0) || controller == address(0)) return false;
        assembly {
            mstore(0, shl(224, 0x87c5af1a))
            mstore(4, current)
            let ok := staticcall(gas(), controller, 0, 36, 0, 32)
            cancelled := and(ok, and(eq(returndatasize(), 32), iszero(iszero(mload(0)))))
        }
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
    ///         Phase 8.5.10 (CH-44): frozen while the unit is live
    ///         (see `_requirePointersNotFrozen`) — resizing the gate
    ///         under live funds must not be a silent admission change.
    ///         Phase 8.5.13 (C12-01): there is NO in-place re-setting
    ///         path on a live unit — the freeze binds once bound+funded,
    ///         pause does not unfreeze it, and the deposit can never
    ///         reach 0 (the withdrawal gate always leaves `H` behind),
    ///         so the ceiling is effectively immutable after first
    ///         funding. A ceiling change without a coordinated defender
    ///         re-derivation would brick future funding anyway
    ///         ("defender-cap-mismatch"). If the ceiling must change
    ///         after deployment, redeploy a fresh unit — see runbook
    ///         Step 2d. This corrects the adoption record's D-6
    ///         "re-setting after a base-fee breach is an owner action"
    ///         line, which holds only for never-funded units.
    function setFeeCeiling(uint256 newCeiling) external onlyOwner {
        _requirePointersNotFrozen();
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
        // Phase 8.5.9 (F-858-1): derivation lives in
        // GasPassPaymasterLib (external library — DELEGATECALL, same
        // context, same reverts). Logic unchanged.
        GasPassPaymasterLib.FundingDerivation memory d = GasPassPaymasterLib.deriveFunding(
            address(registry), address(defender), feeCeiling, address(this), policyId, depositTotal
        );
        if (bytes(d.reason).length != 0) revert FundingGateRejected(policyId, d.reason);
        return (d.worst, d.worstPrime, d.holdback, d.cap, d.threshold, d.window);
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
        uint256 newTotal = getDeposit() + additionalAmount;
        reason = GasPassPaymasterLib.fundingGateReason(
            address(registry), address(defender), feeCeiling, address(this), policyId, newTotal
        );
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
        uint256 depositAfter = getDeposit();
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
        uint256 newTotal = getDeposit() + additionalAmount;
        string memory reason = GasPassPaymasterLib.fundingGateReason(
            address(registry), address(defender), feeCeiling, address(this), policyId, newTotal
        );
        if (bytes(reason).length != 0) revert FundingGateRejected(policyId, reason);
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
    ///      Phase 8.5.10 (CH-44 size): the gate + transfer half lives
    ///      in `GasPassPaymasterLib.depositToEntryPoint` (external
    ///      library — DELEGATECALL, same context, same reverts). The
    ///      ledger write and the three events stay here, in the same
    ///      order as before. The wrapper keeps `nonReentrant` +
    ///      `onlyOwner`.
    function depositToEntryPoint(uint256 amount) external nonReentrant onlyOwner {
        bytes32 boundPolicy = GasPassPaymasterLib.depositToEntryPoint(
            address(entryPoint),
            address(registry),
            address(defender),
            feeCeiling,
            address(this),
            boundPolicyId,
            amount
        );
        fundedTotal += amount;
        // the event reports the POST-call deposit, so it must come after the call.
        // forge-lint: disable-next-line(reentrancy-events)
        emit DepositFunded(msg.sender, amount, getDeposit());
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
        uint256 depositAfter = getDeposit();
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
        if (!ok) revert NativeTransferFailed();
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
        _requireEntryPoint();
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
        _requireEntryPoint();
        // Phase 8.5.10 (CH-46): gas-capped EntryPoint read — this is
        // the validation-path deposit read (via `_checkFundingLedger`,
        // check 2b). A burning EntryPoint exhausts the stipend and
        // reverts the op (fail-closed) instead of burning the 300k
        // validation budget. Honest cost ~9.8k (a mapping read).
        return expectedDeposit() - int256(entryPoint.balanceOf{gas: VALIDATION_ENTRYPOINT_CALL_GAS}(address(this)));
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
        _requireEntryPoint();
        // Phase 8.5.9: live allowance via the library's pure math
        // (same formula: live D - R - H, floored at 0).
        allowLive = GasPassPaymasterLib.attributableFloatValue(
            int256(getDeposit()), reservedTotalForBoundPolicy()
        );
    }

    /// @notice The ONLY address a discretionary withdrawal may pay:
    ///         the bound policy's sponsor, read live from the
    ///         registry (8.5.6 §6.6 custody); the owner while no
    ///         policy is bound yet. The sponsor is the funder of the
    ///         policy — returning funds to anyone else is how a
    ///         masker recovers a direct deposit (8.5.5 test 7).
    function custodyRecipient() public view returns (address) {
        // Phase 8.5.9: custody read lives in GasPassPaymasterLib.
        return GasPassPaymasterLib.custodyRecipient(address(registry), boundPolicyId, owner());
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
        // Phase 8.5.9: pre-checks (defender not halted, registry
        // configured, 1:1 binding consistent, conditional funding-gate
        // re-run) live in GasPassPaymasterLib; logic and revert order
        // unchanged.
        GasPassPaymasterLib.rebaselinePrechecks(
            address(registry), address(defender), feeCeiling, address(this), address(entryPoint), boundPolicyId
        );
        // The two-sided check at rebaseline (no op in flight, so the
        // prefund is 0): a rebaseline that would absorb unattributed
        // surplus above δ — or forgive unaccounted outflow above
        // H_halt — reverts with the SAME lower/upper-side halt
        // validation would raise, instead of laundering the gap into
        // the ledger (8.5.5 §7.4). Only a gap inside [-δ, H_halt]
        // reaches the re-anchor below. Pure form via the library (the
        // validation hot path keeps its own inline copy).
        int256 expectedBefore = expectedDeposit();
        // Preserve the original revert: `shortObserved()` reverted
        // EntryPointNotConfigured on a codeless EntryPoint.
        _requireEntryPoint();
        uint256 depositLive = getDeposit();
        GasPassPaymasterLib.checkFundingLedgerValue(expectedBefore, depositLive, 0);
        (int256 adjustment, uint256 adoptedSurplus) =
            GasPassPaymasterLib.rebaselineAdjustment(expectedBefore, depositLive);
        ledgerAdjustment += adjustment;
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
        // Phase 8.5.9: defender-halt read lives in
        // GasPassPaymasterLib (same reads, same fail-closed rule).
        if (address(defender) != address(0) && GasPassPaymasterLib.defenderHalted(address(defender))) {
            return false;
        }
        try entryPoint.balanceOf(address(this)) returns (uint256 bal) {
            return bal > 0;
        } catch {
            return false;
        }
    }

    /// @notice Advisory, read-only eligibility check for the SDK/dashboard.
    /// @dev Phase 8.5.9: the body lives in GasPassPaymasterLib
    ///      (external library). Same checks, same return values, same
    ///      fail-closed behaviour — see there. This wrapper only
    ///      forwards the paymaster's state (addresses, mappings,
    ///      paused flag); the library runs in the paymaster's context
    ///      via DELEGATECALL. The address/call structs are built in
    ///      the helpers below so this wrapper stays under solc's
    ///      16-slot limit.
    function evaluateSponsorship(
        address user,
        address target,
        bytes4 selector,
        uint256 maxGasLimit,
        bytes calldata context
    ) external view override returns (bool eligible, uint256 maxGasLimitAllowed, bytes memory paymasterData) {
        return GasPassPaymasterLib.evaluateSponsorship(
            _evalAddrs(),
            allowedPolicies,
            streamOf,
            paused(),
            _evalCall(user, target, selector, maxGasLimit),
            context
        );
    }

    /// @notice Pack the paymaster's addresses for the advisory library
    ///         call (see `evaluateSponsorship`).
    function _evalAddrs() internal view returns (EvalAddrs memory addrs) {
        addrs = EvalAddrs({
            registry: address(registry),
            defender: address(defender),
            streamController: address(streamController),
            reservation: address(reservation),
            paymaster: address(this),
            entryPoint: address(entryPoint)
        });
    }

    /// @notice Pack the judged call for the advisory library call (see
    ///         `evaluateSponsorship`).
    function _evalCall(address user, address target, bytes4 selector, uint256 maxGasLimit)
        internal
        pure
        returns (EvalCall memory call)
    {
        call = EvalCall({user: user, target: target, selector: selector, maxGasLimit: maxGasLimit});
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
    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.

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
            // Phase 8.5.10 (CH-46): gas-capped halt reads — a burning
            // defender exhausts the stipend and fails closed here
            // (`DefenderHalted`) instead of burning the op's 300k
            // validation budget. Honest cost ~7.5k per read.
            try defender.isPaused{gas: VALIDATION_DEFENDER_HALT_CALL_GAS}() returns (bool p) {
                if (p) revert DefenderHalted();
            } catch {
                revert DefenderHalted();
            }
            try defender.isCircuitBreakerTripped{gas: VALIDATION_DEFENDER_HALT_CALL_GAS}() returns (bool t) {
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

        // --- Checks 3-6: policy active, user authorized FOR THESE
        //     CALLS (per-operation scoped-grant enforcement,
        //     2026-12-11 High fix), entitlement, target/selector
        //     allowlist. The callData is decoded ONCE inside the
        //     helper and the actual (target, selector) pairs bind
        //     both the authorization and the allowlist checks;
        //     undecodable / unknown execution shapes revert
        //     fail-closed before any authorization is granted. ---
        (SponsorshipPolicy memory policy, uint256 authExpiry, uint256 tokenExpiry) =
            _checkPolicyAuthorizationAndAllowlist(parsed.policyId, userOp.sender, userOp.callData);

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
    /// @notice Checks 3-6 combined so the decoded call list lives in
    ///         this frame, not in `validatePaymasterUserOp` (16-slot
    ///         limit): decode the actual calls once, bind them into
    ///         the authorization check, then the allowlist check.
    function _checkPolicyAuthorizationAndAllowlist(bytes32 policyId, address user, bytes calldata callData)
        internal
        view
        returns (SponsorshipPolicy memory policy, uint256 authExpiry, uint256 tokenExpiry)
    {
        (address[] memory targets, bytes4[] memory selectors) = _extractCalls(callData);
        (policy, authExpiry, tokenExpiry) = _checkPolicyAndAuthorization(policyId, user, targets, selectors);
        _checkAllowlist(policy, targets, selectors);
    }

    function _checkPolicyAndAuthorization(
        bytes32 policyId,
        address user,
        address[] memory targets,
        bytes4[] memory selectors
    ) internal view returns (SponsorshipPolicy memory policy, uint256 authExpiry, uint256 tokenExpiry) {
        // Phase 8.5.10 (CH-46): gas-capped plain registry reads (no
        // try/catch here — exhaustion reverts the op, fail-closed).
        if (!registry.isPolicyActiveStored{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId)) revert PolicyNotActive(policyId);
        policy = registry.getPolicy{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId);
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
        // Per-operation binding (2026-12-11 High fix): a scoped-grant
        // user is authorized only for the grant's signed
        // target+selector; every decoded call must match. Registry
        // grants keep their broader OR semantics inside the registry.
        (bool granted, uint256 authExpiry_) = registry.getAuthorizationForCalls{gas: VALIDATION_REGISTRY_CALL_GAS}(
            policyId, user, targets, selectors
        );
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
            (bool entitled, uint256 tokenExpiry_) = registry.checkEntitlementWithExpiry{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user);
            if (!entitled) {
                revert EntitlementInvalid(policyId, user);
            }
            tokenExpiry = tokenExpiry_;
        }
    }

    /// @notice Validation check 6: every (target, selector) the UserOp
    ///         will call must be allowlisted under the policy.
    function _checkAllowlist(
        SponsorshipPolicy memory policy,
        address[] memory targets,
        bytes4[] memory selectors
    ) internal view {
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
    /// @dev Phase 8.5.9 (F-858-1): the body lives in
    ///      `GasPassPaymasterLib.checkSpending` (external library).
    ///      The policy struct itself is NOT passed across the
    ///      DELEGATECALL boundary (ABI-encoding its 20 fields + 2
    ///      dynamic arrays costs ~3,000 gas); only the four fields
    ///      the check reads travel, packed in `SpendCaps`, plus the
    ///      funding-ledger values for the check-10c float cap
    ///      (computed inside the library, last, when the reservation
    ///      layer is warm).
    function _checkSpending(
        bytes32 policyId,
        address user,
        SponsorshipPolicy memory policy,
        uint256 worstCaseCost,
        bytes32 userOpHash
    ) internal view {
        SpendCaps memory caps = SpendCaps({
            maxSpendPerTx: policy.maxSpendPerTx,
            txCountCap: policy.txCountCap,
            dailyTxLimit: policy.dailyTxLimit,
            maxTxPerWindow: policy.maxTxPerWindow,
            boundsFlags: (policy.requiresReservation ? 1 : 0) | (streamBoundsEnforced ? 2 : 0)
        });
        FundingLedger memory ledger = FundingLedger({
            fundedTotal: fundedTotal,
            settledSpent: settledSpent,
            withdrawnTotal: withdrawnTotal,
            ledgerAdjustment: ledgerAdjustment,
            boundPolicyId: boundPolicyId
        });
        GasPassPaymasterLib.checkSpending(
            policyId, user, caps, worstCaseCost, userOpHash, ledger, _evalAddrs(), streamOf
        );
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
        // Phase 8.5.10 (CH-46): tail stipend — this read runs at the
        // END of validation (prefix ~280k worst case), so only a
        // small stipend keeps a tail burn under the floor; the honest
        // read is warm by then (the stream was read earlier).
        try streamController.streamEndTime{gas: VALIDATION_TAIL_CALL_GAS}(streamId) returns (uint256 e) {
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
        // Phase 8.5.10 (CH-46): tail stipend, as `_streamEndTime` —
        // exhaustion fails closed (`ReservationExpiryReadFailed`).
        try reservation.reservationExpiry{gas: VALIDATION_TAIL_CALL_GAS}(userOpHash) returns (uint256 e) {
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
        // Phase 8.5.9 (F-858-1): the start is read BEFORE
        // `decodeContext`, not after it. The old code read it after
        // the internal decode (~100–300 gas, inside the tail
        // budget), but the decode is now a DELEGATECALL into the
        // library: ~2,700 gas cold per tx, ~100 warm. Reading after
        // it excluded that cost from `postOpGasUsed` and the drift
        // test failed (cumulative SHORT_obs 14,114 gwei > 11,000
        // budget; was 6,107 at 8.5.8). Reading before it makes the
        // measured interval cover the whole postOp from entry, so
        // the reconstruction is self-calibrating w.r.t. cold/warm
        // decode instead of baking a cold-every-time assumption
        // into `OE1_POST_OP_TAIL_GAS` (recalibrated Phase 8.5.9 to
        // 16,800 — see the constant's RECALIBRATION note).
        uint256 postOpGasStart = gasleft();
        PostOpContext memory ctx = GasPassPaymasterLib.decodeContext(context, streamOf);
        ctx.postOpGasStart = postOpGasStart;

        // Idempotency: canonical v0.7.0 calls `postOp` exactly ONCE
        // per op — there is NO `postOpReverted` retry (the
        // EntryPoint SKIPS the postOp call entirely in that mode;
        // see the header O-E1 note). The guard is retained as
        // defence-in-depth: a hypothetical second call must not
        // double-count the settlement.
        if (settled[ctx.userOpHash]) return;
        settled[ctx.userOpHash] = true;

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

        (uint256 streamPortion, uint256 basePortion) = GasPassPaymasterLib.settlePostOpLedgers(
            ctx, settledCost, actualGasCost, mode, _evalAddrs()
        );

        // settlement is complete only after the registry/defender calls above, so this event must come last.
        // Phase 8.5.8 (O-E1): record the reconstructed true charge
        // in the funding ledger (X_p) — see the comment at the
        // `settledCost` computation above. Extracted to
        // `_recordFundingLedger` so `postOp` stays under the
        // 16-slot limit.
        // Phase 8.5.9: the reconstruction + ledger write + final
        // event live in `_finishPostOp` below (extracted so `postOp`
        // stays under the 16-slot limit — the library call's return
        // locals overflowed it inline).
        _finishPostOp(ctx, mode, actualGasCost, actualUserOpFeePerGas, streamPortion, basePortion, postOpGasReserveCost);
    }

    /// @notice Tail of `postOp`: record the reconstructed true charge
    ///         in the funding ledger (X_p) and emit `SpendSettled`.
    ///         Extracted from `postOp` (Phase 8.5.9) so `postOp`
    ///         stays under the legacy codegen's 16-slot limit. The
    ///         funding-ledger write + `FundingLedgerUpdated` event
    ///         are the same as the old `_recordFundingLedger` (write
    ///         only when the reconstruction is nonzero; legacy
    ///         contexts skip the write), and `SpendSettled` is
    ///         emitted last, after settlement is complete.
    function _finishPostOp(
        PostOpContext memory ctx,
        PostOpMode mode,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas,
        uint256 streamPortion,
        uint256 basePortion,
        uint256 postOpGasReserveCost
    ) internal {
        // Phase 8.5.9 (63/64 rule): measure `postOpGasUsed` HERE,
        // in the paymaster's frame — never inside the library (see
        // `GasPassPaymasterLib.recordFundingLedger`). Read immediately
        // before the library call, at the same point the old internal
        // `_recordFundingLedger` read `gasleft()`.
        uint256 postOpGasUsed = ctx.postOpGasStart - gasleft();
        uint256 chargeTrue = GasPassPaymasterLib.recordFundingLedger(
            ctx, actualGasCost, actualUserOpFeePerGas, postOpGasUsed, settledSpent
        );
        if (chargeTrue != 0) {
            settledSpent += chargeTrue;
            // forge-lint: disable-next-line(reentrancy-events)
            emit FundingLedgerUpdated(fundedTotal, settledSpent, withdrawnTotal, expectedDeposit());
        }
        // forge-lint: disable-next-line(reentrancy-events)
        _emitSpendSettled(
            Settlement({
                policyId: ctx.policyId,
                user: ctx.user,
                userOpHash: ctx.userOpHash,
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
    // Phase 8.5.9: `_debitStream` lives in GasPassPaymasterLib
    // (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.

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
    // Phase 8.5.9: `_isAllowed` was dead code in the paymaster (no caller:
    // `_checkAllowlist` calls `_isAllowedTarget` + `_isAllowedSelector` directly;
    // the advisory path uses the library's own copy). Deleted; behaviour unchanged.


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
    // Phase 8.5.9: `_availableQuota` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.
    // Phase 8.5.9: `_availableDailySpend` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.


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
        // Phase 8.5.10 (CH-46): gas-capped reservation read —
        // exhaustion fails closed (`ReservationReadFailed`).
        try reservation.hasValidReservation{gas: VALIDATION_RESERVATION_CALL_GAS}(policy.policyId, user, userOpHash, worstCaseCost) returns (bool v) {
            valid = v;
        } catch {
            revert ReservationReadFailed(policy.policyId, user);
        }
        if (!valid) revert ReservationRequired(policy.policyId, userOpHash);
    }
    // Phase 8.5.9: `_reservedForExcluding` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.
    // Phase 8.5.9: `_reservedTotal` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: `_streamAvailableFor` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.
    // Phase 8.5.9: `_streamAvailable` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.


    // Phase 8.5.9: `StreamWiringStatus` moved to GasPassPaymasterLib
    // (shared definition — see there for the full doc comment).
    // Phase 8.5.9: `_streamWiringStatus` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.

    // Phase 8.5.9: `_requireStreamWiring` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.
    // Phase 8.5.9: `_isStreamWiringOk` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.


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
        // Phase 8.5.15 (CH-49): gas-capped like its twin in the lib's
        // `_streamWiringStatus` — an unstipended call here let a
        // burning stream controller inflate validation without bound.
        // Phase 8.5.18 (R-23 D1): pause parity — a PAUSED stream pins
        // `bytes32(0)` exactly like a cancelled one, so the op is
        // authorized and settled base-only. One combined read
        // (`isStreamInactive` = cancelled OR paused) keeps this the
        // same single call (and the same bytecode size) as the
        // cancelled-only read it replaces. A controller that does not
        // implement it falls back to the linked id (pre-D1 behaviour).
        try streamController.isStreamInactive{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (bool inactive) {
            return inactive ? bytes32(0) : streamId;
        } catch {
            return streamId;
        }
    }


    // Phase 8.5.9: moved to GasPassPaymasterLib (external library). Behaviour unchanged; see there.
    // Phase 8.5.9: `_withinRateLimits` lives in GasPassPaymasterLib (external library). Behaviour unchanged; see there.

}
