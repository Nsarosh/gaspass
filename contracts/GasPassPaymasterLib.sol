// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IGasPassRegistry} from "./GasPassRegistry.sol";
import {SponsorshipPolicy} from "./SponsorshipPolicy.sol";
import {PostOpMode, PackedUserOperation} from "./IEntryPointV07.sol";

/// @notice Outcome of the stream-wiring check for one linked stream.
///         (Moved here from `GasPassPaymaster.sol` in Phase 8.5.9;
///         the paymaster's validation helpers and the library's
///         advisory helpers share this one definition.)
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
    ControllerRegistryMismatch,
    StreamPolicyMismatch,
    SpenderNotAuthorized,
    StreamNotFound,
    Cancelled,
    // Phase 8.5.84 (S1): appended (existing values unchanged) —
    // the linked stream belongs to a different USER than the op
    // sender (same policy). See `_streamWiringStatus`.
    StreamUserMismatch
}

/// @notice The paymaster addresses the advisory evaluation reads.
///         (Phase 8.5.9: packed into one struct so
///         `evaluateSponsorship` stays under solc's 16-slot limit
///         with 13 logical inputs.)
struct EvalAddrs {
    address registry;
    address defender;
    address streamController;
    address reservation;
    address paymaster;
    address entryPoint;
}

/// @notice The call the advisory evaluation judges. (Phase 8.5.9:
///         packed into one struct so `evaluateSponsorship` and its
///         tail stay under solc's 16-slot limit.)
struct EvalCall {
    address user;
    address target;
    bytes4 selector;
    uint256 maxGasLimit;
}

/// @notice The four `SponsorshipPolicy` fields `checkSpending` actually
///         reads, packed so the policy struct itself (20 fields + 2
///         dynamic arrays, ~3,000 gas to ABI-encode/decode per
///         DELEGATECALL) never crosses the library boundary.
///         (Phase 8.5.9.)
struct SpendCaps {
    uint256 maxSpendPerTx;
    uint256 txCountCap;
    uint256 dailyTxLimit;
    uint256 maxTxPerWindow;
    // R-23 F-A: the finite-bound fields + mandatory-reservation flag
    // + the paymaster's stream-bounds latch, read by `checkSpending`
    // only when the latch is on and a stream is linked (validation-
    // time re-check, so a post-enable policy loosening or cap
    // removal cannot silently unbound the fallback). Internal
    // library-boundary struct only — no external ABI change.
    uint256 boundsFlags; // bit0 requiresReservation, bit1 streamBoundsEnforced
}

/// @notice The funding-ledger values `checkSpending` needs for the
///         check-10c attributable-float cap, packed so the float is
///         computed INSIDE the library at the 10c point (when the
///         reservation layer is already warm from the quota reads),
///         instead of being read by the paymaster before the call
///         (when the reservation call is still cold, ~2,500 gas).
///         (Phase 8.5.9.)
struct FundingLedger {
    uint256 fundedTotal;
    uint256 settledSpent;
    uint256 withdrawnTotal;
    int256 ledgerAdjustment;
    bytes32 boundPolicyId;
}


/// @notice Parsed gas fields and policy ID from a UserOp (keeps
///         `validatePaymasterUserOp` small enough to avoid
///         stack-too-deep). Moved here from `GasPassPaymaster.sol`
///         in Phase 8.5.9 so the library functions that build/consume
///         it share one definition.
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
    // context as `pmValidationGas`.
    uint256 validationGasStart;
}

/// @notice The decoded `postOp` context, as ONE memory struct so
///         `postOp` spends one stack slot on it instead of five.
///         (Moved here from `GasPassPaymaster.sol` in Phase 8.5.9.)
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
    uint256 postOpGasStart;
}

/// @notice The eight `SpendSettled` fields, packed into one memory
///         struct so `postOp` passes a single argument to the emit
///         helper. (Moved here from `GasPassPaymaster.sol` in
///         Phase 8.5.9.)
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

/// @notice Minimal view of a defender's configured parameters, read by
///         the funding gate (Phase 8.5.8, B-CONFIGURE FG-5). Mirrors
///         `IDefenderParams` in `GasPassPaymaster.sol`; kept as a
///         separate definition here so this library does not import
///         the paymaster (the paymaster imports this library).
interface IDefenderParamsLib {
    function globalSpendCap() external view returns (uint256);
    function spendRateThreshold() external view returns (uint256);
    function spendRateWindow() external view returns (uint256);
    function maxAttemptsPerWindow() external view returns (uint256);
}

/// @notice Minimal view of a defender's CH-29 latch (Phase 8.5.10):
///         true iff the defender's funding-gate params were configured
///         at least once and at least one of them is now 0. Mirrors
///         `IDefenderLatchView` in `GasPassRegistry.sol`.
interface IDefenderLatchLib {
    function paramsRemovedAfterConfiguration() external view returns (bool);
}

/// @notice Phase 8.5.9 (F-858-1): external library holding the
///         Phase 8.5.8 funding-gate (B-CONFIGURE) and funding-ledger
///         (U-7 §7) apparatus that used to live inside
///         `GasPassPaymaster.sol` and pushed it 9,117 bytes over the
///         EIP-170 runtime limit (33,693 bytes).
///
///         Extraction is BYTE-FOR-BYTE logic-preserving: every
///         function below is the paymaster's original code moved
///         verbatim, with storage reads replaced by explicit
///         parameters (the paymaster passes its own state values and
///         contract addresses). No rule, bound, check order, error,
///         or return value changed; see `S1_SIZE_REPORT.md` for the
///         per-step measurements.
///
///         Why an EXTERNAL library: internal libraries are inlined
///         and save nothing. External library functions run via
///         DELEGATECALL in the paymaster's context, so `address(this)`
///         is still the paymaster, events emitted here are attributed
///         to the paymaster, and reverts propagate with identical
///         selectors. The library holds NO state of its own.
///
///         Gas note: every function in this library is called from
///         owner-only or view paths (`fundPolicy`,
///         `depositToEntryPoint`, `rebaselineDeposit`,
///         `fundingDerivation`, `checkFundingGate`,
///         `withdrawalAllowance`, `custodyRecipient`) — NONE of them
///         is on the `validatePaymasterUserOp` / `postOp` hot path,
///         so the DELEGATECALL overhead (one cold address access,
///         ~2,600 gas, on first touch per tx) never touches the
///         300k validation floor or the 650k postOp floor. The two
///         hot-path ledger reads (`_checkFundingLedger`,
///         `attributableFloat`) deliberately stay INLINE in the
///         paymaster for exactly that reason; the pure math they
///         share is duplicated as `expectedDepositValue` /
///         `checkFundingLedgerValue` here for the owner paths.
///
///         Trust note: the library is deployed alongside the
///         paymaster and linked at deploy time (forge links it
///         automatically for tests/scripts; the SDK's
///         `deployLocalSystem` deploys + links it explicitly). A
///         paymaster linked to a different library address would
///         run different gate/ledger code — the deployment procedure
///         must pin the library address exactly like any other
///         dependency (registry, defender, EntryPoint).
library GasPassPaymasterLib {
    // ------------------------------------------------------------------------
    // Constants (identical values to GasPassPaymaster's public constants)
    // ------------------------------------------------------------------------

    /// @notice Dust tolerance δ for the two-sided check (U-7 §7.1).
    uint256 internal constant FUNDING_DELTA = 0.001 ether;
    /// @notice Upper halt bound H_halt for the two-sided check.
    uint256 internal constant FUNDING_HALT_BOUND = 0.06 ether;
    /// @notice Float target H (8.5.6 §4).
    uint256 internal constant FUNDING_FLOAT_TARGET = 0.0406286 ether;
    /// @notice Extra gas priced into the worst-case cost (ADDON_GAS).
    uint256 internal constant FUNDING_ADDON_GAS = 90_600;
    /// @notice Masking-error bound added to the holdback (8.5.5 §7.3).
    uint256 internal constant FUNDING_MASKING_BOUND_WEI = 0.0603 ether;
    /// @notice Maximum spend-rate window the gate accepts (1 day).
    uint256 internal constant FUNDING_MAX_RATE_WINDOW = 1 days;

    // ------------------------------------------------------------------------
    // CH-46 validation-path gas stipends (Phase 8.5.10, Sergeant 2)
    // ------------------------------------------------------------------------
    /// @notice Gas stipends for validation-path external reads. A
    ///         malicious/slow pointer must not burn unbounded gas
    ///         inside `validatePaymasterUserOp` — the op declares the
    ///         300k floor and an uncapped read would push validation
    ///         over it (fail-closed availability loss). Each stipend
    ///         bounds the callee's burn; exhaustion reverts the read
    ///         (fail-closed with the check's own error) while the
    ///         caller keeps its own gas. Sized from isolated honest
    ///         costs (registry struct reads ~65k, defender quota reads
    ///         ~80k, stream/reservation reads ~30-39k) plus margin;
    ///         the GasProfiles suite (Method A) arbitrates the honest
    ///         fit — if a stipend ever binds an honest read, the
    ///         worst-case test goes red first. The paymaster defines
    ///         its own copies for its side of validation (same
    ///         values); keep the two sets in sync.
    uint256 internal constant VALIDATION_REGISTRY_CALL_GAS = 100_000;
    uint256 internal constant VALIDATION_DEFENDER_CALL_GAS = 100_000;
    /// @notice Sergeant 2b: checkQuota-ONLY defender stipend, raised
    ///         above `VALIDATION_DEFENDER_CALL_GAS` because `checkQuota`
    ///         now consults a maximally-configured quota engine
    ///         (defender-internal engine stipend 125k; measured maximal
    ///         `checkQuota` total 143,209 reservation mode / ~127k
    ///         reservations-never). `checkGlobalCaps` /
    ///         `checkRateLimit` keep the 100k stipend — only the call
    ///         that carries the engine consult gets the larger bound,
    ///         so the CH-46 burning-defender validation bound grows by
    ///         exactly this one call's delta (55k), inside the op's
    ///         declared pmVerificationGasLimit (300k floor); exhaustion
    ///         still fails closed with DefenderQuotaCheckFailed.
    uint256 internal constant VALIDATION_DEFENDER_QUOTA_CALL_GAS = 155_000;
    uint256 internal constant VALIDATION_STREAM_CALL_GAS = 50_000;
    uint256 internal constant VALIDATION_RESERVATION_CALL_GAS = 50_000;

    /// @notice Phase 8.5.13 (CH-48): gas stipends for EVERY external
    ///         call `settlePostOpLedgers` makes in `postOp` (via
    ///         `debitStream` / `detectRevocation` / the settlement
    ///         body). Closer 12 proved 6 uncapped calls let a
    ///         malicious/slow pointer inflate postOp gas without bound;
    ///         the audit found 7 more in the same function, for 13
    ///         call sites total. Each stipend bounds one call: a
    ///         burning callee consumes at most its stipend, then the
    ///         try/catch fires (fail-closed for the stream debit,
    ///         best-effort event for registry / reservation /
    ///         defender reporting and revocation detection).
    /// @dev Sizing (measured, worst-case shapes, Foundry trace
    ///      subcall gas — cold/first-write state). CRITICAL: the trace
    ///      bracket is NET of the 4,800 gas refund the storage-based
    ///      `ReentrancyGuard` earns when its `_status` slot is reset
    ///      (2→1) at the end of a `nonReentrant` call — but the refund
    ///      is only realised at transaction end, so the call needs the
    ///      GROSS gas (net + 4,800) to complete. Sizing from the net
    ///      trace value UNDER-sizes every `nonReentrant` callee by
    ///      4,800 and makes it OOG on the unlock SSTORE (this is what
    ///      the v1 stipends did — see the Phase 8.5.13 S1 report).
    ///      GROSS costs: isStreamCancelled 26,095 (view) -> 28,000;
    ///      accruedQuota 2,152 warm (always follows isStreamCancelled,
    ///      which warms the struct; cold would be ~26,095) -> 6,000;
    ///      spendFromStream 40,808 net + 4,800 = 45,608 -> 48,000;
    ///      registry recordSpend 191,493 max across shapes (187,493
    ///      P84 worst-case, 191,493 base-only) -> 196,000;
    ///      recordStreamDailySpend 27,799 FIRST-WRITE (see below) ->
    ///      30,000; hasReservation
    ///      2,577 -> 3,500; settle 81,627 -> 85,000; defender
    ///      recordSpend 53,979 + 4,800 = 58,779 -> 60,000;
    ///      recordAttempt 41,084 + 4,800 = 45,884 -> 47,000;
    ///      recordFailure 29,173 + 4,800 = 33,973 -> 35,000;
    ///      isPolicyActiveStored 748 warm (recordSpend runs first;
    ///      cold 4,748) -> 3,000; getAuthorization 5,011 -> 6,000;
    ///      checkEntitlement 16,320 -> 18,000. Sum of stipends =
    ///      565,500. FIRST-WRITE NOTE: recordStreamDailySpend costs
    ///      only 7,899 when `recordSpend` (same op, nonzero amount)
    ///      already did the first-write to `_dailySpent` — but when
    ///      `recordSpend` is called with amount 0 (stream-only split,
    ///      LOW-10 shape), its `_dailySpent += 0` is a no-op and
    ///      recordStreamDailySpend pays the full first-write SSTORE
    ///      (22,100) for 27,799 total. The v1 9,000 stipend OOGed
    ///      exactly there (3 tests failed: low10 x2, checkpoint x1).
    ///      The 30,000 stipend covers the 27,799 first-write with
    ///      2,201 margin. KNOWN GAPS (see the S1 report): (a) CLOSED
    ///      as a measurement artifact in Phase 8.5.15 (CH-51): a
    ///      `windowSeconds > 0` policy pays one extra
    ///      `_windowTxCount` SSTORE in recordSpend (~+20,000
    ///      first-write) that the 196,000 stipend does NOT cover
    ///      WHEN validation and postOp run as SEPARATE top-level
    ///      calls with fresh access lists (the forge-direct
    ///      measurement: 212,077 trace / 671k postOp,
    ///      SpendRecordFailed). In production `handleOps` they share
    ///      ONE transaction, so validation warms exactly the slots
    ///      postOp writes, and the shipped stipends suffice — PROVEN
    ///      by the real-EntryPoint test
    ///      (`test_8515_realEP_windowFirstOp_postOpIsolated`: records
    ///      land via handleOps at 650k declared). Do NOT "fix" this
    ///      by raising the stipends: 220k/50k was measured to push
    ///      the CH-48 burning-registry postOp to 691,027 (> 650k
    ///      floor). (b) The all-pointers-burning aggregate (base
    ///      ~131,490 + 565,500 = ~696,990) exceeds the 650,000 floor
    ///      — the floor binds against any SINGLE malicious pointer
    ///      (the realistic CH-48 threat; measured per-pointer in the
    ///      S1 report) but not against all five pointers burning
    ///      simultaneously (which also cannot complete: the stream
    ///      fail-closed reverts first). Raising the postOp floor to
    ///      700k would cover both gaps.
    uint256 internal constant POSTOP_STREAM_IS_CANCELLED_CALL_GAS = 28_000;
    uint256 internal constant POSTOP_STREAM_ACCRUED_QUOTA_CALL_GAS = 6_000;
    uint256 internal constant POSTOP_STREAM_SPEND_CALL_GAS = 48_000;
    /// @notice R-23 F-C: stipend for the fallback quota debit
    ///         (`debitFallback`) on the pause/cancel/revoke fallback
    ///         branches. Same shape as `spendFromStream` (registry
    ///         binding read + `spent` SSTORE + event, nonReentrant
    ///         gross incl. the 4,800 unlock refund), so it carries
    ///         the same 48,000 stipend; the honest gross cost is
    ///         measured in the R-23 fix suite (CH-48 fallback rig)
    ///         and this constant must be re-derived if that
    ///         measurement exceeds it. A burning callee consumes at
    ///         most this stipend, then `FallbackDebitFailed` fires
    ///         and base settlement proceeds — the debit is
    ///         best-effort by design (reverting postOp would
    ///         resurrect the unrecorded drain); F-B still caps the
    ///         cumulative base charge.
    uint256 internal constant POSTOP_STREAM_FALLBACK_DEBIT_CALL_GAS = 48_000;
    /// @notice Phase 8.5.78 (Feature 1): raised 196k -> 400k. The registry's
    ///         `recordSpend` now forwards settled spend to the quota
    ///         engine (150k stipend; sponsor-only first-write 88k,
    ///         fully-configured steady-state 123k) on top of its own
    ///         ledger writes. MEASURED 2026-12-11 (direct calls):
    ///         sponsor-only recordSpend totals 288,941 gas first-write
    ///         / 169,244 steady-state; fully configured 376,729 /
    ///         278,129. The stipend must cover the TOTAL (own work +
    ///         forward), because the forward lives INSIDE recordSpend:
    ///         if the total exceeded the stipend, the WHOLE call would
    ///         revert and the registry would lose the spend recording
    ///         (that is what happened at 250k in testing). 400k covers
    ///         the measured fully-configured first-write (376,729).
    ///         Worst-case postOp with an engine wired is ~570k, inside
    ///         the 650k postOp allocation. The stipend is a CAP, not
    ///         spend: with no engine wired the registry uses exactly
    ///         what it used before (the forward is skipped), so the
    ///         CH-48 burning-defender postOp (649,123 vs the 650k
    ///         allocation) is unchanged.
    uint256 internal constant POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS = 400_000;
    uint256 internal constant POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS = 30_000;
    uint256 internal constant POSTOP_RESERVATION_HAS_CALL_GAS = 3_500;
    uint256 internal constant POSTOP_RESERVATION_SETTLE_CALL_GAS = 85_000;
    uint256 internal constant POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS = 60_000;
    uint256 internal constant POSTOP_DEFENDER_RECORD_ATTEMPT_CALL_GAS = 47_000;
    uint256 internal constant POSTOP_DEFENDER_RECORD_FAILURE_CALL_GAS = 35_000;
    uint256 internal constant POSTOP_REGISTRY_IS_ACTIVE_CALL_GAS = 3_000;
    /// @notice Phase 8.5.78 (Feature 3): raised 6k -> 10k. The registry's
    ///         `getAuthorization` now also consults the optional scoped-
    ///         authorization pointer when no registry grant exists (one
    ///         extra storage read on the revoked / never-authorized path);
    ///         at 6k the revocation-detection call OOG'd and the R9
    ///         tripwire event was silently skipped. The granted path is
    ///         unchanged (it returns before touching the pointer). The
    ///         extra actual gas (~2k) is paid ONLY on the revoked path.
    uint256 internal constant POSTOP_REGISTRY_GET_AUTH_CALL_GAS = 10_000;
    uint256 internal constant POSTOP_REGISTRY_CHECK_ENTITLEMENT_CALL_GAS = 18_000;

    // ------------------------------------------------------------------------
    // O-E1 exact-charge reconstruction constants (identical values to
    // GasPassPaymaster's public constants)
    // ------------------------------------------------------------------------

    /// @notice Minimum `pmPostOpGasLimit` / postOp gas reserve floor.
    uint256 internal constant POST_OP_GAS_FLOOR = 650_000;
    /// @notice Minimum `pmVerificationGasLimit` a UserOp must declare.
    uint256 internal constant VALIDATION_GAS_FLOOR = 300_000;
    /// @notice EntryPoint v0.7 preamble gas (F_PREAMBLE).
    uint256 internal constant OE1_PREAMBLE_GAS = 1_261;
    /// @notice Calibrated account + EntryPoint overhead inside `preOpGas`.
    uint256 internal constant OE1_PREOP_ACCOUNT_OVERHEAD_GAS = 40_000;
    /// @notice Post-measurement tail gas inside `postOp` (warm tail only).
    ///         MUST stay identical to `GasPassPaymaster.OE1_POST_OP_TAIL_GAS`.
    ///         Recalibrated Phase 8.5.9: 16,000 → 16,800 (+800) — the
    ///         `recordFundingLedger` DELEGATECALL + ABI encoding now sit
    ///         after the measurement point (see the paymaster constant's
    ///         RECALIBRATION note for the measured numbers).
    ///         Recalibrated Phase 8.5.13 (C12-02): 16,800 → 17,944
    ///         (+1,144) — steady-state error +1,030 → +1 gas/op
    ///         (see the paymaster constant's note). `H_halt` NOT raised.
    uint256 internal constant OE1_POST_OP_TAIL_GAS = 17_944;
    /// @notice First-write premium for the `settledSpent` SSTORE.
    uint256 internal constant OE1_FIRST_WRITE_PREMIUM_GAS = 17_200;

    // ------------------------------------------------------------------------
    // Errors (identical signatures to GasPassPaymaster's errors, so
    // selectors — and therefore every test/SDK revert match — are
    // unchanged). Defined here because the library cannot import the
    // paymaster (circular).
    // ------------------------------------------------------------------------

    error FundingGateRejected(bytes32 policyId, string reason);
    error FundingDefenderUnreadable(bytes32 policyId);
    error DefenderHalted();
    /// @notice Phase 8.5.10 (CH-29, Sergeant 2): a defender whose
    ///         funding-gate params were configured at least once and
    ///         at least one of them is now 0 (configured-then-removed)
    ///         blocked activation, binding, legacy funding or a
    ///         rebaseline. Same signature as the registry's error, so
    ///         one selector names the condition everywhere. `policyId`
    ///         is bytes32(0) on the unbound legacy-funding path (no
    ///         policy bound yet — the DRAFT policy exists but is not
    ///         allowlisted).
    error DefenderParamsRemoved(bytes32 policyId);
    error RegistryNotConfigured();
    error PolicyBindingBroken(bytes32 boundPolicyId);
    error ReservationNotConfigured();
    error WrongPaymasterBound(bytes32 policyId, address expected, address actual);
    /// @notice Phase 8.5.13 (CH-10): a zero per-tx spend cap
    ///         (`maxSpendPerTx == 0`, i.e. UNLIMITED in check 8) may
    ///         not bind to a paymaster. Same condition the funding gate
    ///         rejects as `"maxSpendPerTx-zero"`, re-checked here because
    ///         the pre-funded path never runs the funding gate.
    error ZeroMaxSpendPerTx(bytes32 policyId);
    error PolicyAllowlistFrozenWhileFunded(bytes32 policyId, uint256 deposit);
    error PolicyBindingConflict(bytes32 boundPolicyId, bytes32 policyId);
    error MaxSpendPerTxExceeded(uint256 worstCaseCost, uint256 maxSpendPerTx);
    error InsufficientQuota(uint256 worstCaseCost, uint256 available);
    error InsufficientDailySpend(uint256 worstCaseCost, uint256 available);
    error InsufficientBudget(uint256 worstCaseCost, uint256 available);
    error GlobalCapExceeded(uint256 worstCaseCost);
    error RateLimited(bytes32 policyId, address user);
    error DefenderQuotaCheckFailed(bytes32 policyId, address user);
    error ReservationReadFailed(bytes32 policyId, address user);
    error InsufficientAttributableFloat(uint256 worstCaseCost, uint256 available);
    error UnaccountedSurplus(int256 shortObserved, uint256 delta);
    error UnaccountedShortfall(int256 shortObserved, uint256 haltBound);
    error StreamControllerNotConfigured();
    error StreamControllerInvalid();
    /// @notice Phase 8.5.54 (C5): the stream controller's registry
    ///         does not name this paymaster for this policy — either
    ///         the registry pointer is codeless (the 8.5.52 Probe 1
    ///         shape) or the binding it reports names another
    ///         paymaster. `reportedPaymaster` is address(0) when no
    ///         binding could be read. A validated op whose postOp
    ///         debit would revert `CallerNotPolicyPaymaster` for a
    ///         registry cause — and (with D2-R) fall back to base —
    ///         is rejected here instead, at validation.
    error StreamControllerRegistryMismatch(bytes32 streamId, address controllerRegistry, address reportedPaymaster);
    /// @notice Phase 8.5.55 (stream-link): the stream linked to
    ///         (policyId, user) belongs to a DIFFERENT policy — its
    ///         `policyId` (field 0 of `GasStreamController.Stream`)
    ///         is not the op's policyId. `onlyPolicyPaymaster`
    ///         enforces the STREAM's policy at postOp, so a
    ///         validated op on such a link would revert
    ///         `CallerNotPolicyPaymaster` and (with D2-R) fall back
    ///         to base. Rejected here instead, at validation.
    error StreamPolicyMismatch(bytes32 streamId, bytes32 streamPolicyId, bytes32 policyId);
    /// @notice Phase 8.5.84 (S1): the stream linked to
    ///         (policyId, user) belongs to a DIFFERENT user — its
    ///         `user` (field 1 of `GasStreamController.Stream`)
    ///         is not the op sender. The policy check alone let
    ///         one user's accrued stream quota fund another
    ///         user's ops (cross-user quota confusion: validation
    ///         counted it, postOp debited it, because
    ///         `spendFromStream` gates only on the policy's
    ///         paymaster). Rejected at validation, like the
    ///         policy mismatch.
    error StreamUserMismatch(bytes32 streamId, address streamUser, address user);
    error StreamSpenderNotAuthorized(bytes32 streamId, address spender);
    error StreamDebitFailed(bytes32 streamId, uint256 amount);
    error StreamNotFound(bytes32 streamId);
    /// @notice R-23 F-A: stream bounds are enforced on this unit but
    ///         a mandatory bound is missing. `reason` codes:
    ///         1 defender not configured, 2 defender globalSpendCap
    ///         zero/unreadable, 3 policy does not require
    ///         reservation, 4 maxSpendPerTx zero, 5 perUserCap
    ///         zero, 6 sponsorBudget zero, 7 reservation contract
    ///         not configured, 8 policy unreadable, 9 stream
    ///         controller not configured. Same signature as the
    ///         paymaster's error (identical selector).
    error StreamBoundsNotMet(bytes32 policyId, uint8 reason);

    /// @notice Revocation tripwire (Phase 8.3, R9). Emitted from
    ///         library code via DELEGATECALL, so the log is attributed
    ///         to the paymaster exactly as before.
    event SpendRecordFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    event StreamDailySpendRecordFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    event ReservationSettleFailed(bytes32 indexed userOpHash, bytes reason);
    event DefenderReportFailed(bytes32 indexed policyId, address indexed user, string what);
    event PolicyRebound(bytes32 indexed oldPolicyId, bytes32 indexed newPolicyId);
    event PolicyAllowlistUpdated(bytes32 indexed policyId, bool allowed);

    event SpendSettledAfterRevoke(
        bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, string reason
    );

    /// @notice Phase 8.5.18 (R-23 D2-P): a stream debit fell back to
    ///         the base ledger instead of reverting settlement. Emitted
    ///         from library code via DELEGATECALL, attributed to the
    ///         paymaster. The fallback is SILENT in the funding
    ///         ledger by design (SHORT_obs does not move — the charge
    ///         is recorded, not lost), so it must be LOUD here: a
    ///         monitor keys on this event, never on SHORT_obs, to
    ///         detect pause masking attempts. `amount` is the
    ///         settled cost the base ledger absorbed.
    ///         NOTE: the cancel fallback (D2-C) and revoke fallback
    ///         (D2-R) are NOT shipped — they reverse R-1 and
    ///         Defect-1 part (2) respectively and need explicit owner
    ///         decisions first (see Phase 8.5.18 final verdict).
    event StreamPausedFallbackToBase(bytes32 indexed streamId, uint256 amount);

    /// @notice Phase 8.5.19 (R-23 D2-C, PROTOTYPE — design only,
    ///         NOT shipped): a stream cancelled between validation
    ///         and postOp fell back to the base ledger instead of
    ///         reverting. `amount` is the settled cost the base
    ///         ledger absorbed. The event is the detection signal
    ///         for the fallback (monitor keys on it, never on
    ///         SHORT_obs, which does not move on a recorded
    ///         settlement). Topic (cast-keccak verified):
    ///         0x38e50b68fd37be27d22a7f762122656527468c1abb3f1166aab3bb7e065cd6d3.
    ///         REVERSES R-1 — needs an explicit owner decision
    ///         before it may ship.
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

    /// @notice Phase 8.5.19 (R-23 D2-R, PROTOTYPE — design only,
    ///         NOT shipped; hand-merged into this combined tree
    ///         by Sergeant 3): a stream debit fell back to the base
    ///         ledger because the paymaster's spender authorization
    ///         was revoked between validation and postOp. Same
    ///         convention as `StreamPausedFallbackToBase`: `amount`
    ///         is the settled cost the base ledger absorbed.
    ///         REVERSES Defect-1 part (2) — needs an explicit owner
    ///         decision before it may ship.
    event StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount);

    /// @notice R-23 F-C: the fallback quota debit
    ///         (`debitFallback`) reverted or burned its stipend.
    ///         Settlement still proceeded base-only and recorded —
    ///         this event is the detection signal that stream quota
    ///         was NOT consumed for this episode, so a monitor can
    ///         alert on possible double exposure. The cumulative
    ///         base charge remains bounded by F-A/F-B.
    event FallbackDebitFailed(bytes32 indexed streamId, uint256 amount);

    // ------------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------------

    /// @notice The six sizing outputs of `_deriveFunding` plus the
    ///         failing rule id ("" on success).
    struct FundingDerivation {
        uint256 worst;
        uint256 worstPrime;
        uint256 holdback;
        uint256 cap;
        uint256 threshold;
        uint256 window;
        string reason;
    }

    // ------------------------------------------------------------------------
    // Funding gate (B-CONFIGURE) — moved verbatim from GasPassPaymaster
    // ------------------------------------------------------------------------

    /// @notice Core derivation. Returns the six sizing quantities and
    ///         the first failing rule id, or "" on success. Never
    ///         reverts for a rule failure (only for an unreadable
    ///         defender, via FundingDefenderUnreadable).
    function deriveFunding(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 policyId,
        uint256 depositTotal
    ) external view returns (FundingDerivation memory d) {
        return _derive(registry, defender, feeCeiling, paymaster, policyId, depositTotal);
    }

    /// @notice The full gate as a reason string: "" = pass. Single
    ///         source of truth for `checkFundingGate` (diagnostic) and
    ///         the reverting gate check (fundPolicy /
    ///         depositToEntryPoint / rebaselineDeposit).
    function fundingGateReason(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 policyId,
        uint256 newTotal
    ) external view returns (string memory) {
        return _fundingGateReason(registry, defender, feeCeiling, paymaster, policyId, newTotal);
    }

    /// @notice Sizing half of the gate: reads the policy and the
    ///         defender's window, derives (cap, threshold) and returns
    ///         the first failing rule id, or "" on success.
    function deriveFundingChecked(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 policyId,
        uint256 newTotal
    ) external view returns (uint256 cap, uint256 threshold, string memory reason) {
        FundingDerivation memory d = _derive(registry, defender, feeCeiling, paymaster, policyId, newTotal);
        return (d.cap, d.threshold, d.reason);
    }

    /// @notice R-23 F-A: revert unless the mandatory stream bound
    ///         holds. `policyId == bytes32(0)` checks the defender
    ///         leg only (enable-before-bind); otherwise EVERY leg:
    ///         defender wired with nonzero `globalSpendCap`,
    ///         reservation + controller wired, policy requires
    ///         reservation with finite `maxSpendPerTx` /
    ///         `perUserCap` / `sponsorBudget` (0 = unlimited here,
    ///         so 0 anywhere leaves cumulative fallback loss
    ///         bounded only by the deposit). With F-B (bundle-proof
    ///         cap) and F-C (fallback consumes quota), cumulative
    ///         fallback loss is then <= min(defender cap,
    ///         sponsorBudget) with no double exposure.
    ///         Owner/config paths only; validation re-checks the
    ///         load-bearing legs in `checkSpending`.
    function requireStreamBounds(
        address registry,
        address defender,
        address reservation,
        address streamController,
        bytes32 policyId
    ) external view {
        if (defender == address(0)) _boundsRevert(policyId, 1);
        uint256 cap;
        try IDefenderParamsLib(defender).globalSpendCap() returns (uint256 c) {
            cap = c;
        } catch {
            _boundsRevert(policyId, 2);
        }
        if (cap == 0) _boundsRevert(policyId, 2);
        if (policyId == bytes32(0)) return;
        // Zero-address legs only: a codeless-but-nonzero pointer
        // cannot be wired through the paymaster setters (CH-43
        // code checks), and validation fails closed on it anyway.
        if (reservation == address(0)) _boundsRevert(policyId, 7);
        if (streamController == address(0)) _boundsRevert(policyId, 9);
        bool requiresReservation;
        uint256 maxSpendPerTx;
        uint256 perUserCap;
        uint256 sponsorBudget;
        try IGasPassRegistry(registry).getPolicyBounds(policyId) returns (
            bool rr, uint256 mst, uint256 puc, uint256 sb
        ) {
            requiresReservation = rr;
            maxSpendPerTx = mst;
            perUserCap = puc;
            sponsorBudget = sb;
        } catch {
            _boundsRevert(policyId, 8);
        }
        if (!requiresReservation) _boundsRevert(policyId, 3);
        if (maxSpendPerTx == 0) _boundsRevert(policyId, 4);
        if (perUserCap == 0) _boundsRevert(policyId, 5);
        if (sponsorBudget == 0) _boundsRevert(policyId, 6);
    }

    /// @notice Compact F-A revert (size: one revert site for the
    ///         nine bound legs in `requireStreamBounds`).
    function _boundsRevert(bytes32 policyId, uint8 reason) internal pure {
        revert StreamBoundsNotMet(policyId, reason);
    }

    /// @notice Read the defender's stored cap/threshold. Reverts
    ///         `FundingDefenderUnreadable` when the defender cannot be
    ///         read (codeless or non-conforming address) — the gate
    ///         fails closed rather than assuming a match.
    function defenderCapAndThreshold(address defender, bytes32 policyId)
        external
        view
        returns (uint256 cap, uint256 threshold)
    {
        return _defenderCapAndThreshold(defender, policyId);
    }

    /// @notice Read the defender's stored (cap, threshold, window).
    ///         Reverts `FundingDefenderUnreadable` when unreadable.
    function defenderParams(address defender, bytes32 policyId)
        external
        view
        returns (uint256 cap, uint256 threshold, uint256 window)
    {
        return _defenderParams(defender, policyId);
    }

    /// @notice Internal form of `defenderParams` (same body), so the
    ///         moved `depositToEntryPoint` can call it without an
    ///         external `this.` call (external functions are not
    ///         visible to internal calls).
    function _defenderParams(address defender, bytes32 policyId)
        internal
        view
        returns (uint256 cap, uint256 threshold, uint256 window)
    {
        (cap, threshold) = _defenderCapAndThreshold(defender, policyId);
        try IDefenderParamsLib(defender).spendRateWindow() returns (uint256 w) {
            window = w;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
    }

    /// @notice The policy currently bound to this paymaster AND still
    ///         pointing at it. `bytes32(0)` when no live binding exists.
    function boundLivePolicy(address registry, address paymaster, bytes32 boundPolicyId)
        external
        view
        returns (bytes32 policyId)
    {
        return _boundLivePolicy(registry, paymaster, boundPolicyId);
    }

    /// @notice Internal form of `boundLivePolicy` (same body) — see
    ///         `_defenderParams` for why the internal copy exists.
    function _boundLivePolicy(address registry, address paymaster, bytes32 boundPolicyId)
        internal
        view
        returns (bytes32 policyId)
    {
        if (boundPolicyId == bytes32(0)) return bytes32(0);
        try IGasPassRegistry(registry).getPolicy(boundPolicyId) returns (SponsorshipPolicy memory p) {
            if (p.paymaster != paymaster) return bytes32(0);
            return boundPolicyId;
        } catch {
            return bytes32(0);
        }
    }

    /// @notice Phase 8.5.10 (CH-29, Sergeant 2): revert
    ///         `DefenderParamsRemoved(policyId)` iff the defender
    ///         reports configured-then-removed params. Every read is
    ///         try/catch; a missing/unreadable function (pre-8.5.10
    ///         defender, codeless pointer, non-conforming defender)
    ///         is treated as "not removed", so an old defender can
    ///         never brick funding/binding/rebaseline. The bool is
    ///         captured OUTSIDE the try body (a revert inside a try
    ///         body would be swallowed by its own catch).
    function _requireDefenderParamsNotRemoved(address defender, bytes32 policyId) internal view {
        if (defender == address(0) || defender.code.length == 0) return;
        bool removed = false;
        bool readable = false;
        try IDefenderLatchLib(defender).paramsRemovedAfterConfiguration() returns (bool r) {
            removed = r;
            readable = true;
        } catch {}
        if (readable && removed) revert DefenderParamsRemoved(policyId);
    }

    /// @notice Legacy funding path (Phase 8.5.8, U-7 §6.5): the GATE +
    ///         EntryPoint transfer half, moved here from the paymaster
    ///         in Phase 8.5.10 (CH-44 size). The paymaster body is 913
    ///         bytes; moving the gate + transfer pays for the Change 8
    ///         freeze extension (five more setters) under the EIP-170
    ///         limit. Only value parameters cross the DELEGATECALL —
    ///         external library functions cannot take `uint256 storage`
    ///         refs (Solidity: storage location is only valid for
    ///         internal functions, and internal library functions are
    ///         inlined back into the caller, defeating the split) — so
    ///         the ledger write (`fundedTotal += amount`) and the three
    ///         events stay in the paymaster wrapper, in the same order
    ///         as before (deposit first, ledger second, events last).
    ///         Returns the live-bound policy (0 when unbound) for the
    ///         wrapper's `DepositRecorded` event.
    ///         Behaviour, unchanged: the funding gate engages only once
    ///         the unit is configured (a policy is live-bound AND the
    ///         defender holds nonzero cap/threshold/window); bootstrap
    ///         funding with no policy bound stays ungated. Phase 8.5.10
    ///         (CH-43, Gate D window 2): a BOUND unit whose registry no
    ///         longer knows the bound policy is NOT funded — the old
    ///         code silently skipped the gate there (`boundLivePolicy`
    ///         returns 0 for an unknown policy) and the freeze then
    ///         locked the breakage in. Funding into a broken binding
    ///         fails closed (`PolicyBindingBroken`).
    function depositToEntryPoint(
        address entryPoint,
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 boundPolicyId,
        uint256 amount
    ) external returns (bytes32 boundPolicy) {
        boundPolicy = _boundLivePolicy(registry, paymaster, boundPolicyId);
        if (boundPolicyId != bytes32(0) && boundPolicy == bytes32(0)) {
            revert PolicyBindingBroken(boundPolicyId);
        }
        // Phase 8.5.10 (CH-29, Sergeant 2): the legacy path must
        // AGREE with the gated `fundPolicy` — a defender whose params
        // were configured and then removed must not fund, even when no
        // policy is bound yet (the S2 legacy-fund case: boundPolicyId
        // == 0, a DRAFT policy exists but is not allowlisted) or when
        // the bound policy is still DRAFT. The check is defender-only,
        // not bound-policy-gated (the removal is a property of the
        // defender, and the unit must not accumulate funds its gate
        // can never engage on); it names the bound policy when one
        // exists, else bytes32(0). Never-configured params pass.
        _requireDefenderParamsNotRemoved(defender, boundPolicy);
        // Phase 8.5.15 (CH-50): close the legacy gate skip. The full
        // gate below runs only once the defender holds nonzero
        // cap/threshold/window, so a bound + ACTIVE zero-cap policy
        // on a never-configured-defender unit funded ungated (the S2
        // sequence: bind-nonzero DRAFT -> zero the cap over a zero
        // deposit -> activate -> legacy-fund). The per-op cap is the
        // one gate input that needs no defender: reject a zero-cap
        // bound policy here, unconditionally, with the same reason
        // string `_derive` uses ("maxSpendPerTx-zero") — the
        // `checkFundingGate` diagnostic already reports it. Bootstrap
        // funding (no policy bound) is unaffected, and a nonzero-cap
        // bound policy funds exactly as before.
        if (boundPolicy != bytes32(0)) {
            SponsorshipPolicy memory bound = IGasPassRegistry(registry).getPolicy(boundPolicy);
            if (bound.maxSpendPerTx == 0) {
                revert FundingGateRejected(boundPolicy, "maxSpendPerTx-zero");
            }
        }
        if (boundPolicy != bytes32(0) && defender != address(0)) {
            (uint256 capCfg, uint256 thrCfg, uint256 winCfg) = _defenderParams(defender, boundPolicy);
            if (capCfg != 0 && thrCfg != 0 && winCfg != 0) {
                uint256 newTotal =
                    IEntryPointBalanceLib(entryPoint).balanceOf(paymaster) + amount;
                string memory reason =
                    _fundingGateReason(registry, defender, feeCeiling, paymaster, boundPolicy, newTotal);
                if (bytes(reason).length != 0) revert FundingGateRejected(boundPolicy, reason);
            }
        }
        IEntryPointDepositLib(entryPoint).depositTo{value: amount}(paymaster);
    }

    // ------------------------------------------------------------------------
    // Funding ledger (U-7 §7) — pure math + owner-path reads, moved
    // verbatim from GasPassPaymaster
    // ------------------------------------------------------------------------

    /// @notice Expected EntryPoint deposit from the mediated ledger
    ///         only: `fundedTotal - settledSpent - withdrawnTotal +
    ///         ledgerAdjustment`. Pure form of `expectedDeposit()`.
    function expectedDepositValue(uint256 funded, uint256 settled, uint256 withdrawn, int256 adj)
        external
        pure
        returns (int256)
    {
        return int256(funded) + adj - int256(settled) - int256(withdrawn);
    }

    /// @notice Two-sided validation check, pure form of
    ///         `_checkFundingLedger`: revert unless
    ///         `-δ <= SHORT_obs <= H_halt`, where
    ///         `SHORT_obs = expected - liveDeposit - prefund`.
    ///         Used by the owner paths (rebaseline); the validation
    ///         hot path keeps its own inline copy in the paymaster so
    ///         no DELEGATECALL lands in `validatePaymasterUserOp`.
    function checkFundingLedgerValue(int256 expected, uint256 liveDeposit, uint256 prefund) external pure {
        int256 shortObs = expected - int256(liveDeposit) - int256(prefund);
        if (shortObs < -int256(FUNDING_DELTA)) {
            revert UnaccountedSurplus(shortObs, FUNDING_DELTA);
        }
        if (shortObs > int256(FUNDING_HALT_BOUND)) {
            revert UnaccountedShortfall(shortObs, FUNDING_HALT_BOUND);
        }
    }

    /// @notice Attributable float above committed reservations and
    ///         the float target: `E_p - R - H`, floored at 0. Pure
    ///         form of `attributableFloat()`.
    function attributableFloatValue(int256 expected, uint256 reserved) external pure returns (uint256) {
        int256 avail = expected - int256(reserved) - int256(FUNDING_FLOAT_TARGET);
        return avail > 0 ? uint256(avail) : 0;
    }

    /// @notice The ONLY address a discretionary withdrawal may pay:
    ///         the bound policy's sponsor, read live from the
    ///         registry; the owner while no policy is bound yet.
    function custodyRecipient(address registry, bytes32 boundPolicyId, address owner)
        external
        view
        returns (address)
    {
        if (boundPolicyId == bytes32(0)) return owner;
        if (registry == address(0) || registry.code.length == 0) {
            revert RegistryNotConfigured();
        }
        return IGasPassRegistry(registry).getPolicy(boundPolicyId).sponsor;
    }

    /// @notice Committed reservations for the bound policy (0 when
    ///         no reservation layer is configured or no policy is
    ///         bound). R is read ONLY when the bound policy REQUIRES
    ///         reservations; an unreadable aggregate is treated as
    ///         R = 0 (the mandatory checks that follow read the same
    ///         layer fail-closed). See `reservedTotalForBoundPolicy`
    ///         in the paymaster for the full rationale.
    function _reservedTotalForBoundPolicy(address reservation, address registry, bytes32 boundPolicyId)
        internal
        view
        returns (uint256)
    {
        if (reservation == address(0) || boundPolicyId == bytes32(0)) return 0;
        if (reservation.code.length == 0) revert ReservationNotConfigured();
        if (registry == address(0) || registry.code.length == 0) {
            revert RegistryNotConfigured();
        }
        // Phase 8.5.10 (CH-46): gas-capped reads. NOTE — this helper
        // is shared by check 10c (validation) and by the paymaster's
        // owner/view paths, so the registry stipend is the full
        // 100k (a cold honest owner read is ~65k); the 10c tail
        // burn is therefore bounded per-read but can still push the
        // WORST-case proxy over the floor — see the 8.5.10 fix
        // report. Production bounds the total at
        // `pmVerificationGasLimit` either way (fail-closed).
        if (!IGasPassRegistry(registry).getPolicy{gas: VALIDATION_REGISTRY_CALL_GAS}(boundPolicyId).requiresReservation) return 0;
        try ISponsorshipReservationLib(reservation).reservedByPolicy{gas: VALIDATION_RESERVATION_CALL_GAS}(boundPolicyId) returns (uint256 r) {
            return r;
        } catch {
            return 0;
        }
    }

    /// @notice Committed reservations for the bound policy (0 when
    ///         no reservation layer / no bound policy / non-mandatory
    ///         policy). External wrapper around `_reservedTotalForBoundPolicy`
    ///         (the paymaster's owner/view paths call this; `checkSpending`
    ///         uses the internal form).
    function reservedTotalForBoundPolicy(address reservation, address registry, bytes32 boundPolicyId)
        external
        view
        returns (uint256)
    {
        return _reservedTotalForBoundPolicy(reservation, registry, boundPolicyId);
    }


    /// @notice True when the defender is halted, codeless, or
    ///         unreadable. Shared read for `isLive()` (returns false)
    ///         and `rebaselineDeposit()` (reverts DefenderHalted).
    function defenderHalted(address defender) external view returns (bool) {
        return _defenderHalted(defender);
    }

    /// @notice The rebaseline pre-checks (first half of
    ///         `rebaselineDeposit`): defender not halted, registry
    ///         configured, 1:1 binding still consistent, plus the
    ///         conditional funding-gate re-run once the unit is
    ///         configured. Reverts with the same errors the inline
    ///         code reverted with. The two-sided check and the
    ///         re-anchor itself stay in the paymaster (they touch
    ///         `ledgerAdjustment`).
    function rebaselinePrechecks(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        address entryPoint,
        bytes32 boundPolicyId
    ) external view {
        if (defender != address(0) && _defenderHalted(defender)) revert DefenderHalted();
        // Phase 8.5.10 (CH-29): a rebaseline IS a funding event — a
        // defender in the configured-then-removed state must not
        // rebaseline (it would re-anchor a unit whose gate can never
        // engage). Bound-gated like the funding-gate re-run below; an
        // unbound unit's rebaseline moves no money and the deposit
        // latch already bars funding it.
        if (boundPolicyId != bytes32(0)) _requireDefenderParamsNotRemoved(defender, boundPolicyId);
        if (registry == address(0) || registry.code.length == 0) {
            revert RegistryNotConfigured();
        }
        if (boundPolicyId != bytes32(0)) {
            SponsorshipPolicy memory bound = IGasPassRegistry(registry).getPolicy(boundPolicyId);
            if (bound.paymaster != paymaster) revert PolicyBindingBroken(boundPolicyId);
            // Phase 8.5.15 (CH-50): same gate skip as the legacy
            // funding path — the full gate below runs only once the
            // defender is configured, so a rebaseline could otherwise
            // adopt a direct deposit (F-S1-1) into E_p under a zero-cap
            // bound policy, after which check 2b alone caps the tail
            // at delta per op instead of maxSpendPerTx. A zero-cap
            // bound policy must never gain ledger backing.
            if (bound.maxSpendPerTx == 0) {
                revert FundingGateRejected(boundPolicyId, "maxSpendPerTx-zero");
            }
        }
        // A rebaseline IS a funding event — re-run the funding gate
        // against the CURRENT policy and defender params. The gate
        // engages only once the unit is configured (same rule as
        // `depositToEntryPoint`); bootstrap / legacy units rebaseline
        // ungated. `additionalAmount` is 0: the rebaseline moves no
        // money, so the gate's new total is the live deposit itself
        // (read here, after the checks above, exactly as the inline
        // code's `_requireFundingGate(boundPolicyId, 0)` did).
        if (boundPolicyId != bytes32(0) && defender != address(0)) {
            (uint256 capCfg, uint256 thrCfg) = _defenderCapAndThreshold(defender, boundPolicyId);
            uint256 winCfg;
            // defenderParams' window read shares the same revert;
            // re-read it here exactly as the inline code did.
            try IDefenderParamsLib(defender).spendRateWindow() returns (uint256 w) {
                winCfg = w;
            } catch {
                revert FundingDefenderUnreadable(boundPolicyId);
            }
            if (capCfg != 0 && thrCfg != 0 && winCfg != 0) {
                uint256 liveDeposit = IEntryPointBalanceLib(entryPoint).balanceOf(paymaster);
                string memory reason =
                    _fundingGateReason(registry, defender, feeCeiling, paymaster, boundPolicyId, liveDeposit);
                if (bytes(reason).length != 0) revert FundingGateRejected(boundPolicyId, reason);
            }
        }
    }

    /// @notice The re-anchor math: `adjustment = -(E_p - D_live)`,
    ///         `adoptedSurplus` = the surplus part of the gap, if any.
    function rebaselineAdjustment(int256 expected, uint256 live)
        external
        pure
        returns (int256 adjustment, uint256 adoptedSurplus)
    {
        int256 shortObs = expected - int256(live);
        adjustment = -shortObs;
        adoptedSurplus = shortObs < 0 ? uint256(-shortObs) : 0;
    }

    // ------------------------------------------------------------------------
    // postOp settlement helpers — moved verbatim from GasPassPaymaster
    // ------------------------------------------------------------------------

    /// @notice Decode a `postOp` context (256-byte current format, or
    ///         the 160/128/96-byte legacy formats). The 96-byte branch
    ///         reads the linked stream from the paymaster's `streamOf`
    ///         mapping (passed as a storage reference — DELEGATECALL
    ///         keeps it on the paymaster's storage).
    function decodeContext(
        bytes calldata context,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf
    ) external view returns (PostOpContext memory ctx) {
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

    /// @notice Debit the pinned stream's share of the settled cost.
    ///         A linked stream is a MANDATORY dependency — ANY failure
    ///         REVERTS the settlement, so the base ledger NEVER
    ///         silently absorbs a stream debit. A cancelled stream
    ///         reverts `StreamDebitFailed` with the FULL actual gas
    ///         cost (R-1).
    ///         Phase 8.5.18 (R-23 D2-P, SHIPPED): one narrow
    ///         exception — `spendFromStream` reverting with the exact
    ///         `StreamIsPaused` selector falls back to the base
    ///         ledger (streamPortion 0) and emits
    ///         `StreamPausedFallbackToBase`. D2-P does not touch R-1
    ///         (R-1 is about cancellation). The cancel and revoke
    ///         fallbacks (D2-C, D2-R) are NOT shipped: D2-C reverses
    ///         the R-1 fail-closed decision and D2-R reverses
    ///         Defect-1 part (2); both need explicit owner decisions
    ///         first. Every OTHER failure still reverts
    ///         `StreamDebitFailed` — a blanket fallback would reopen
    ///         the Phase 3.1 Defect 1 fail-open (a never-debitable
    ///         stream granting infinite quota).
    ///         Phase 8.5.19 (R-23 D2-C, PROTOTYPE — design only,
    ///         NOT shipped): a SECOND narrow exception, mirroring
    ///         D2-P — a stream cancelled between validation and
    ///         postOp falls back to the base ledger (streamPortion
    ///         0) and emits `StreamCancelledFallbackToBase`. This
    ///         REVERSES the R-1 fail-closed decision (see
    ///         PHASE_8_5_19_D2C_DESIGN.md for the replacement
    ///         invariants R-1-C1..C7) and needs an explicit owner
    ///         decision before it may ship. The fallback has TWO
    ///         branches: (1) PRIMARY — the postOp
    ///         `isStreamCancelled` read returns true; (2)
    ///         SECONDARY — the read failed or lied (S3R13) and
    ///         `spendFromStream` reverts with the exact
    ///         `StreamIsCancelled` selector. Both emit the same
    ///         event. A cancelled stream's accrued quota is 0, so
    ///         a read that returns false AND an accrued read of 0
    ///         settles base-only silently (the pre-existing
    ///         zero-accrued path) — recorded, but without the
    ///         event; that is a detection gap, not an accounting
    ///         gap. Every OTHER failure still reverts
    ///         `StreamDebitFailed`, including a burning
    ///         `spendFromStream` (empty reason, S3R14) — by
    ///         design (Defect-1 fail-closed).
    ///         Phase 8.5.19 (R-23 D2-R, PROTOTYPE — design only,
    ///         NOT shipped): a THIRD narrow exception —
    ///         `spendFromStream` reverting with the exact
    ///         `CallerNotPolicyPaymaster` selector falls back to the
    ///         base ledger and emits
    ///         `StreamSpenderRevokedFallbackToBase`. D2-R reverses
    ///         Phase 3.1 Defect-1 part (2) ("fail loud on
    ///         post-validation revoke") and must not ship without
    ///         the explicit owner decision (see
    ///         PHASE_8_5_19_D2R_DESIGN.md §6.4). Defect-1 part (1)
    ///         is KEPT: validation still denies a never-authorized
    ///         stream outright (`SpenderNotAuthorized`), so a
    ///         `CallerNotPolicyPaymaster` at postOp proves the
    ///         spender WAS authorized at validation and was revoked
    ///         after it — the fallback cannot reopen Defect 1.
    ///         Phase 8.5.30 Task 1 (S3F1 Architecture B, P-B1 ONLY):
    ///         debit-path codehash pin. Before ANY controller call
    ///         (after the not-configured revert), `debitStream`
    ///         refuses an unpinned controller: it emits
    ///         `StreamControllerPinMismatchFallbackToBase` and falls
    ///         back to base (return 0), never reverts, never calls
    ///         the controller. Pin-first, not cancelled-read-first
    ///         (a rogue controller's cancelled read could revert
    ///         loud = drain). For an unpinned controller the R-1
    ///         cancel-revert is replaced by base-only settlement;
    ///         for the PINNED controller R-1 still holds. The pin
    ///         value is the A1 recomputed value (see the constant
    ///         below); it is per-deployment and per-exact-build.
    /// @dev `STREAM_IS_PAUSED_SELECTOR` is the first 4 bytes of
    ///      `keccak256("StreamIsPaused()")` (cast-keccak verified).
    ///      `STREAM_IS_CANCELLED_SELECTOR` is the first 4 bytes of
    ///      `keccak256("StreamIsCancelled()")` (cast-keccak verified:
    ///      0xa209a345).
    ///      `CALLER_NOT_POLICY_PAYMASTER_SELECTOR` is the first 4
    ///      bytes of
    ///      `keccak256("CallerNotPolicyPaymaster(address,bytes32)")`
    ///      (cast-keccak verified, Phase 8.5.18 S2). The error is
    ///      declared at GasStreamController.sol:169; note its second
    ///      argument is the stream's POLICY id, not the stream id —
    ///      only the 4-byte selector is matched, and the fallback
    ///      event records the stream id pinned in the validation
    ///      context.
    bytes4 internal constant STREAM_IS_PAUSED_SELECTOR = 0xe7d84919;
    bytes4 internal constant STREAM_IS_CANCELLED_SELECTOR = 0xa209a345;
    bytes4 internal constant CALLER_NOT_POLICY_PAYMASTER_SELECTOR = 0x74ce0695;
    /// @dev `GET_STREAM_SELECTOR` is the first 4 bytes of
    ///      `keccak256("getStream(bytes32)")` (cast-verified
    ///      0x1290abe8, Phase 8.5.55). The stream's `policyId` is
    ///      the first word of the `Stream` struct it returns.
    bytes4 internal constant GET_STREAM_SELECTOR = 0x1290abe8;

    /// @notice Phase 8.5.30 Task 1 (S3F1 Architecture B, P-B1
    ///         ONLY): immutable codehash pin of the audited
    ///         `GasStreamController` deployment. VALUE (8.5.58 S1
    ///         merge execution): set by the A1 recompute step — the
    ///         on-chain `extcodehash` of the baseline controller as
    ///         deployed by the sanctioned flow on local Anvil
    ///         (`DeployGasPass.s.sol`, `cast extcodehash`), recorded
    ///         in the S1 A1 pin record with registry/controller/tx.
    ///         REHEARSAL-ONLY: the production pin MUST be recomputed
    ///         from the production deployment artifact
    ///         (VerifyDeployment C1) before use. The pin is
    ///         per-deployment (the controller's immutable `registry`
    ///         address is embedded in its runtime code) and
    ///         per-exact-build: ANY rebuild or redeployment against
    ///         a different registry changes it.
    bytes32 internal constant S3F1_PINNED_CONTROLLER_CODEHASH =
        0xd473a3f258c89d8071e6eaba4ab2d219861259aa66e699de16421c7cb92cc935;

    /// @notice Phase 8.5.30 Task 1 (S3F1 Architecture B, P-B1 ONLY): emitted when `debitStream` refuses to call
    ///         an unpinned controller and falls back to base. The
    ///         fallback NEVER reverts — a revert here would reintroduce
    ///         exactly the drain the pin exists to close.
    event StreamControllerPinMismatchFallbackToBase(bytes32 indexed streamId, uint256 amount);

    function debitStream(address streamController, bytes32 streamId, uint256 settledCost, uint256 actualGasCost)
        internal
        returns (uint256 streamPortion)
    {
        if (streamId == bytes32(0)) return 0;
        if (streamController == address(0) || streamController.code.length == 0) {
            revert StreamControllerNotConfigured();
        }
        bool cancelled;
        // Phase 8.5.30 Task 1 (S3F1 Architecture B, P-B1
        // ONLY): debit-path pin check, PIN-FIRST relative to every
        // controller call (the cancelled read below is the first one)
        // but AFTER the not-configured revert above, so an
        // unconfigured (zero/codeless) controller still reverts loud
        // exactly as before. Any coded-but-unpinned controller is
        // NEVER called at all: fall back to base (return 0 + event),
        // never revert. Placement consequence, recorded (8.5.29 §6.2):
        // for unpinned controllers the R-1 cancel-revert is replaced
        // by base-only settlement (bounded, recorded, one
        // maxSpendPerTx per op); for the PINNED controller R-1 still
        // holds (BI5). The alternative (cancelled-read first) would
        // let a rogue controller's cancelled read revert loud — i.e.
        // drain — so pin-first is the correct order.
        if (streamController.codehash != S3F1_PINNED_CONTROLLER_CODEHASH) {
            // forge-lint: disable-next-line(reentrancy-events)
            emit StreamControllerPinMismatchFallbackToBase(streamId, settledCost);
            return 0;
        }
        try IGasStreamControllerLib(streamController).isStreamCancelled{gas: POSTOP_STREAM_IS_CANCELLED_CALL_GAS}(streamId) returns (bool c) {
            cancelled = c;
        } catch {
            cancelled = false;
        }
        // Phase 8.5.19 (R-23 D2-C, PROTOTYPE — design only, NOT
        // shipped): the cancel fallback. REVERSES the R-1
        // fail-closed decision — needs an explicit owner decision
        // before it may ship. A stream cancelled between
        // validation and postOp falls back to the base ledger
        // (streamPortion 0) instead of reverting
        // `StreamDebitFailed`, mirroring D2-P for pause. The
        // base budget already admitted the full worst-case cost
        // (check 9), and the per-user quota overrun is bounded
        // by one maxSpendPerTx per in-flight op (the accepted
        // race bound). The funding ledger records the charge, so
        // SHORT_obs does not move; the event is the detection
        // signal. The cancelled stream's `spent` never moves and
        // its forfeited accrued quota stays 0 (see the R-1
        // replacement invariants in PHASE_8_5_19_D2C_DESIGN.md).
        // `actualGasCost` is retained in the signature (it fed
        // the R-1 revert this branch replaces) and is now unused
        // on this path.
        if (cancelled) {
            // forge-lint: disable-next-line(reentrancy-events)
            emit StreamCancelledFallbackToBase(streamId, settledCost);
            // R-23 F-C: consume the forfeited checkpointed quota so
            // repeated in-flight cancel episodes cannot each charge
            // base against the same accrual.
            _debitFallback(streamController, streamId, settledCost);
            return 0;
        }
        uint256 streamAvailable;
        try IGasStreamControllerLib(streamController).accruedQuota{gas: POSTOP_STREAM_ACCRUED_QUOTA_CALL_GAS}(streamId) returns (uint256 available) {
            streamAvailable = available;
        } catch {
            revert StreamNotFound(streamId);
        }
        streamPortion = settledCost < streamAvailable ? settledCost : streamAvailable;
        if (streamPortion > 0) {
            try IGasStreamControllerLib(streamController).spendFromStream{gas: POSTOP_STREAM_SPEND_CALL_GAS}(streamId, streamPortion) {} catch (bytes memory reason) {
                // Phase 8.5.18 (R-23 D2-P, SHIPPED): NARROW pause
                // fallback — ONLY the exact `StreamIsPaused` revert
                // falls back to base. Any other failure (misconfigured
                // spender, insufficient quota, controller burn / empty
                // reason) still reverts `StreamDebitFailed`. Pause is
                // reversible and its quota survives, so the fallback
                // cannot strand quota; the base budget already
                // admitted the full worst-case cost (check 9), and the
                // per-user quota overrun is bounded by one
                // maxSpendPerTx per in-flight op (the accepted race
                // bound). The funding ledger records the charge, so
                // SHORT_obs does not move; the event above is the
                // detection signal.
                // Phase 8.5.19 (R-23 D2-C + D2-R, COMBINED prototype
                // by Sergeant 3): three narrow, selector-exact
                // fallbacks — pause (D2-P, shipped), cancel (D2-C),
                // revoke (D2-R). Each falls back to base and emits
                // its own event. Every OTHER failure still reverts
                // `StreamDebitFailed`.
                // (Phase 8.5.18 S3b N-S3-2: the pre-D2-R comment
                // claimed "misconfigured spender" still reverted —
                // after D2-R that is false for a spender revoked
                // AFTER validation; a NEVER-authorized spender still
                // cannot reach postOp at all, because validation
                // denies it via `SpenderNotAuthorized`.) A revoked
                // spender's quota likewise survives (spent unmoved)
                // and remains spendable after re-authorization.
                if (reason.length >= 4) {
                    bytes4 sel = bytes4(reason);
                    if (sel == STREAM_IS_PAUSED_SELECTOR) {
                        // forge-lint: disable-next-line(reentrancy-events)
                        emit StreamPausedFallbackToBase(streamId, settledCost);
                        // R-23 F-C: consume quota (see cancelled branch).
                        _debitFallback(streamController, streamId, settledCost);
                        return 0;
                    }
                    // Phase 8.5.19 (R-23 D2-C, PROTOTYPE — design only,
                    // NOT shipped): SECONDARY cancel branch (S3R13
                    // closure). If the postOp `isStreamCancelled` read
                    // failed or lied, a cancelled stream reaches this
                    // catch with the exact `StreamIsCancelled` revert
                    // from `spendFromStream`. That selector can only
                    // fire for a stream cancelled after validation:
                    // validation pins bytes32(0) for a stream cancelled
                    // BEFORE validation (D1), so a pinned non-zero id
                    // was live at validation. Falling back on it is
                    // therefore as narrow as the primary branch, and
                    // it closes the read-failure drain S3 proved
                    // (383,442 gwei). Same event, same accounting.
                    if (sel == STREAM_IS_CANCELLED_SELECTOR) {
                        // forge-lint: disable-next-line(reentrancy-events)
                        emit StreamCancelledFallbackToBase(streamId, settledCost);
                        // R-23 F-C: consume quota (see cancelled branch).
                        _debitFallback(streamController, streamId, settledCost);
                        return 0;
                    }
                    // Phase 8.5.19 (R-23 D2-R, PROTOTYPE — design only,
                    // NOT shipped): revoke branch. `spendFromStream`
                    // reverting with the exact
                    // `CallerNotPolicyPaymaster` selector proves the
                    // spender WAS authorized at validation and was
                    // revoked after it (validation denies a
                    // never-authorized stream outright). Falls back to
                    // base; REVERSES Defect-1 part (2), owner-gated.
                    if (sel == CALLER_NOT_POLICY_PAYMASTER_SELECTOR) {
                        // forge-lint: disable-next-line(reentrancy-events)
                        emit StreamSpenderRevokedFallbackToBase(streamId, settledCost);
                        // R-23 F-C: consume quota (see cancelled branch).
                        _debitFallback(streamController, streamId, settledCost);
                        return 0;
                    }
                }
                revert StreamDebitFailed(streamId, streamPortion);
            }
        }
    }

    /// @notice R-23 F-C: best-effort fallback quota debit. Called on
    ///         every pause/cancel/revoke fallback branch (NOT the
    ///         pin-mismatch branch: an unpinned controller is never
    ///         called at all, pin-first — that episode stays
    ///         base-only and is bounded by F-A/F-B instead).
    ///         Catches ALL failures (revert or stipend burn): the
    ///         caller still settles base and records, because
    ///         reverting `postOp` would resurrect the unrecorded
    ///         drain. Failure is loud (`FallbackDebitFailed`).
    function _debitFallback(address streamController, bytes32 streamId, uint256 amount) internal {
        try IGasStreamControllerLib(streamController).debitFallback{gas: POSTOP_STREAM_FALLBACK_DEBIT_CALL_GAS}(
            streamId, amount
        ) returns (uint256) {} catch {
            // forge-lint: disable-next-line(reentrancy-events)
            emit FallbackDebitFailed(streamId, amount);
        }
    }

    /// @notice Phase 8.3 (R9): detect a stored-status change between
    ///         validation and inclusion and emit
    ///         `SpendSettledAfterRevoke`. Detection ONLY — never
    ///         reverts, never skips settlement.
    function detectRevocation(address registry, bytes32 policyId, address user, bytes32 userOpHash) internal {
        if (registry.code.length == 0) return;
        try IGasPassRegistry(registry).isPolicyActiveStored{gas: POSTOP_REGISTRY_IS_ACTIVE_CALL_GAS}(policyId) returns (bool active) {
            if (!active) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "policy inactive");
                return;
            }
        } catch {
            return;
        }
        try IGasPassRegistry(registry).getAuthorization{gas: POSTOP_REGISTRY_GET_AUTH_CALL_GAS}(policyId, user) returns (bool granted, uint256) {
            if (!granted) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "authorization revoked");
                return;
            }
        } catch {
            return;
        }
        // Entitlement re-check: balance + stored status (TIMESTAMP-free).
        try IGasPassRegistry(registry).checkEntitlement{gas: POSTOP_REGISTRY_CHECK_ENTITLEMENT_CALL_GAS}(policyId, user) returns (bool entitled) {
            if (!entitled) {
                emit SpendSettledAfterRevoke(policyId, user, userOpHash, "entitlement invalid");
            }
        } catch {}
    }

    /// @notice Settle a UserOp's quota ledgers in `postOp` (Phase 8.5.9,
    ///         F-858-1): the stream debit + registry record + reservation
    ///         reconcile + defender reporting + revocation detection,
    ///         moved verbatim from `GasPassPaymaster.postOp`. The funding
    ///         ledger write (`settledSpent`) is NOT here — it lives in
    ///         `_finishPostOp` in the paymaster (measured gas must be read
    ///         in the paymaster's frame; see the 63/64-rule note on
    ///         `recordFundingLedger`). One external call replaces the
    ///         three library calls postOp used to make (`debitStream` +
    ///         `detectRevocation` are now internal here).
    /// @dev Behaviour unchanged: stream debit is fail-closed (any failure
    ///      REVERTS the settlement) except the two narrow, selector-exact
    ///      fallbacks — D2-P (pause, shipped 8.5.18) and D2-C (cancel,
    ///      PROTOTYPE 8.5.19, reverses R-1, owner-gated); registry /
    ///      reservation / defender reporting is best-effort with a loud
    ///      event (never breaks settlement); revocation detection only
    ///      emits the tripwire.
    ///      Events are emitted from library code via DELEGATECALL, so
    ///      they are attributed to the paymaster, with identical
    ///      signatures to the paymaster's events.
    function settlePostOpLedgers(
        PostOpContext memory ctx,
        uint256 settledCost,
        uint256 actualGasCost,
        PostOpMode mode,
        EvalAddrs memory addrs
    ) external returns (uint256 streamPortion, uint256 basePortion) {
    streamPortion = debitStream(addrs.streamController, ctx.streamId, settledCost, actualGasCost);

    basePortion = settledCost - streamPortion;
    if (addrs.registry.code.length == 0) {
        // Codeless registry: nothing to record into; surface via event (no external call happens on this path).
        // forge-lint: disable-next-line(reentrancy-events)
        emit SpendRecordFailed(ctx.policyId, ctx.user, basePortion, "registry has no code");
    } else {
        try IGasPassRegistry(addrs.registry).recordSpend{gas: POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS}(ctx.policyId, ctx.user, basePortion) {} catch (bytes memory reason) {
            // this event is the ONLY record of a failed settlement; it must be emitted from the catch block, i.e. after the failed call.
            // forge-lint: disable-next-line(reentrancy-events)
            emit SpendRecordFailed(ctx.policyId, ctx.user, basePortion, reason);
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
            try IGasPassRegistry(addrs.registry).recordStreamDailySpend{gas: POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS}(ctx.policyId, ctx.user, streamPortion) {} catch (
                bytes memory reason
            ) {
                // forge-lint: disable-next-line(reentrancy-events)
                emit StreamDailySpendRecordFailed(ctx.policyId, ctx.user, streamPortion, reason);
            }
        }
    }

    // Feature 2 — reconcile the op's reservation, if any, against
    // the settled cost (Finding 1: settledCost = actualGasCost +
    // postOpGasReserveCost). BEST-EFFORT with a loud event, by
    // design (header decision 12): the money accounting above is
    // authoritative and must never be lost because secondary
    // reservation bookkeeping failed. Phase 8.5.19 (D2-C,
    // PROTOTYPE): a cancelled stream CAN now reach settle through
    // postOp — the D2-C fallback settles base-only and the
    // reservation reconciles (its R-1 defence-in-depth was
    // removed in SponsorshipReservation.settle for the same
    // reason: the CallerNotPaymaster gate already restricts
    // callers, and settle never debits the stream). A settle
    // that reverts here means the reservation was
    // released/failed concurrently (reserver racing settlement)
    // or the ledger misbehaved — the spend stays recorded in the
    // ledgers, the reservation stays terminal, and monitoring
    // reconciles via ReservationSettleFailed. Ops with no
    // reservation skip this entirely (hasReservation gate).
    if (addrs.reservation != address(0)) {
        if (addrs.reservation.code.length == 0) {
            // Codeless reservation contract: nothing to settle into; surface via event (no external call happens on this path).
            // forge-lint: disable-next-line(reentrancy-events)
            emit ReservationSettleFailed(ctx.userOpHash, "reservation has no code");
        } else {
            try ISponsorshipReservationLib(addrs.reservation).hasReservation{gas: POSTOP_RESERVATION_HAS_CALL_GAS}(ctx.userOpHash) returns (bool exists) {
                if (exists) {
                    try ISponsorshipReservationLib(addrs.reservation).settle{gas: POSTOP_RESERVATION_SETTLE_CALL_GAS}(ctx.userOpHash, settledCost) {} catch (bytes memory reason) {
                        // this event is the ONLY record of a failed reservation settle; it must be emitted from the catch block.
                        // forge-lint: disable-next-line(reentrancy-events)
                        emit ReservationSettleFailed(ctx.userOpHash, reason);
                    }
                }
            } catch (bytes memory reason) {
                // see above.
                // forge-lint: disable-next-line(reentrancy-events)
                emit ReservationSettleFailed(ctx.userOpHash, reason);
            }
        }
    }

    // Defender reporting (best-effort; never breaks settlement).
    // See header decision 6 for why attempts are recorded here and
    // not during validation.
    if (addrs.defender != address(0)) {
        if (addrs.defender.code.length == 0) {
            // Codeless defender: nothing to report to; surface via event (no external call happens on this path).
            // forge-lint: disable-next-line(reentrancy-events)
            emit DefenderReportFailed(ctx.policyId, ctx.user, "defender has no code");
        } else {
            try ISelfDefendingControllerLib(addrs.defender).recordSpend{gas: POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS}(ctx.policyId, ctx.user, settledCost) {} catch {
                // see above.
                // forge-lint: disable-next-line(reentrancy-events)
                emit DefenderReportFailed(ctx.policyId, ctx.user, "recordSpend");
            }
            try ISelfDefendingControllerLib(addrs.defender).recordAttempt{gas: POSTOP_DEFENDER_RECORD_ATTEMPT_CALL_GAS}(ctx.policyId, ctx.user) {} catch {
                // see above.
                // forge-lint: disable-next-line(reentrancy-events)
                emit DefenderReportFailed(ctx.policyId, ctx.user, "recordAttempt");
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
                try ISelfDefendingControllerLib(addrs.defender).recordFailure{gas: POSTOP_DEFENDER_RECORD_FAILURE_CALL_GAS}(ctx.policyId) {} catch {
                    // forge-lint: disable-next-line(reentrancy-events)
                    emit DefenderReportFailed(ctx.policyId, ctx.user, "recordFailure");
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
    detectRevocation(addrs.registry, ctx.policyId, ctx.user, ctx.userOpHash);
    }

    /// @notice Record the reconstructed true charge in the funding
    ///         ledger (X_p = `settledSpent`). Returns the charge; the
    ///         CALLER adds it to `settledSpent` and emits
    ///         `FundingLedgerUpdated` (the write is unconditional in
    ///         the paymaster's storage — NOT via the external
    ///         `recordSpend` try/catch, CH-14). Returns 0 — i.e. no
    ///         write, no event — when the reconstruction returns 0
    ///         (legacy contexts carry no inputs; a fabricated charge
    ///         is worse than a visible gap). The late `gasleft()`
    ///         measurement makes T cover the whole settlement; the
    ///         tail after it is `OE1_POST_OP_TAIL_GAS`.
    /// @dev 63/64 RULE (Phase 8.5.9, found by the 5-test OE1
    ///      regression): `postOpGasUsed` MUST be measured by the
    ///      CALLER in the paymaster's frame and passed in — it must
    ///      NEVER be computed as `postOpGasStart - gasleft()` inside
    ///      this library. A DELEGATECALL forwards only 63/64 of the
    ///      remaining gas (EIP-150), so `gasleft()` inside the
    ///      library is ~1/64 of the remaining gas LOWER than in the
    ///      paymaster frame: at forge's ~1.056B-gas test limit that
    ///      inflated every reconstructed charge by ~16.9M gas
    ///      (26.9M gwei recorded vs ~10.4M expected, 5 tests
    ///      failed); on a real 30M-gas block it would still inflate
    ///      it by ~450k gas — far outside the 11,000-gas drift
    ///      budget. The caller reads `gasleft()` immediately before
    ///      this call, at the same point the old internal
    ///      `_recordFundingLedger` read it, so the measurement
    ///      point — and the tail constant — are unchanged.
    function recordFundingLedger(
        PostOpContext memory ctx,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas,
        uint256 postOpGasUsed,
        uint256 settledSpent
    ) external view returns (uint256 chargeTrue) {
        // First-ever `settledSpent` write costs 17,200 gas more
        // than the warm write (EIP-2929); the tail constant is
        // warm-only, so the premium is added to the measured gas
        // here — exactly once per paymaster, never again.
        if (settledSpent == 0) postOpGasUsed += OE1_FIRST_WRITE_PREMIUM_GAS;
        chargeTrue = _reconstructSettledCharge(ctx, actualGasCost, actualUserOpFeePerGas, postOpGasUsed);
    }


    /// @notice Validation checks 8-10 (Phase 8.5.9, F-858-1: moved
    ///         verbatim from `GasPassPaymaster._checkSpending`): per-user quota (incl. daily
    ///         spend), sponsor budget, and rate limits.
    /// @dev Feature 2: committed reservations for OTHER UserOps are
    ///      subtracted from the available quota and daily spend before
    ///      the worst-case cost is compared (the op's OWN reservation
    ///      is excluded — see `_reservedForExcluding`). A validation
    ///      read failure reverts (fail-closed). When no reservation
    ///      contract is configured the deduction is 0 and behaviour
    ///      is exactly the pre-Feature-2 behaviour.
    function checkSpending(
        bytes32 policyId,
        address user,
        SpendCaps memory caps,
        uint256 worstCaseCost,
        bytes32 userOpHash,
        FundingLedger memory ledger,
        EvalAddrs memory addrs,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf
    ) external view {
        // --- Stream wiring (fail closed, remediation defect 1): a linked
        //      stream must be debitable, or the UserOp is denied outright.
        //      Validating against stream quota that postOp cannot debit
        //      is what made the stream effectively infinite.
        _requireStreamWiring(policyId, user, streamOf, addrs);

        // --- R-23 F-A validation re-check: on a bounds-enforced
        //      unit, a stream-linked op re-proves the mandatory
        //      bound at validation, so a post-enable policy
        //      loosening (caps -> 0 while paused, reservation flag
        //      off) or defender-cap removal cannot silently unbound
        //      the fallback between enablement and inclusion.
        //      Base-only ops (no link) and legacy units (latch off)
        //      are untouched. The defender cap read is stipend-
        //      capped and fail-closed like every validation read.
        if (caps.boundsFlags & 2 != 0 && streamOf[policyId][user] != bytes32(0)) {
            if (caps.boundsFlags & 1 == 0) _boundsRevert(policyId, 3);
            if (caps.maxSpendPerTx == 0) _boundsRevert(policyId, 4);
            if (addrs.defender == address(0)) _boundsRevert(policyId, 1);
        }

        // --- Check 8: per-user quota (worst-case, limit-based cost). ---
        if (caps.maxSpendPerTx != 0 && worstCaseCost > caps.maxSpendPerTx) {
            revert MaxSpendPerTxExceeded(worstCaseCost, caps.maxSpendPerTx);
        }
        uint256 reserved = _reservedForExcluding(policyId, user, userOpHash, addrs);
        uint256 availableQuota = _availableQuota(policyId, user, addrs.registry, streamOf, addrs.streamController);
        availableQuota = availableQuota > reserved ? availableQuota - reserved : 0;
        if (worstCaseCost > availableQuota) {
            revert InsufficientQuota(worstCaseCost, availableQuota);
        }
        uint256 dailyAvailable = _availableDailySpend(policyId, user, addrs.registry);
        dailyAvailable = dailyAvailable > reserved ? dailyAvailable - reserved : 0;
        if (worstCaseCost > dailyAvailable) {
            revert InsufficientDailySpend(worstCaseCost, dailyAvailable);
        }
        // Phase 8.5 (8.5-MED-2): a defender read failure fails closed
        // with the check's own error, never with an uncaught revert
        // and never by passing the check. A codeless defender is
        // treated as a failed read (see check 1: try/catch does not
        // catch calls to addresses without code).
        if (addrs.defender != address(0)) {
            if (addrs.defender.code.length == 0) revert DefenderQuotaCheckFailed(policyId, user);
            // Phase 8.5.10 (CH-46): gas-capped — a burning defender
            // exhausts the stipend and fails closed here instead of
            // burning the op's 300k validation budget.
            try ISelfDefendingControllerLib(addrs.defender).checkQuota{gas: VALIDATION_DEFENDER_QUOTA_CALL_GAS}(policyId, user, worstCaseCost) returns (bool ok) {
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
        // Phase 8.5.10 (CH-46): gas-capped plain registry read (no
        // try/catch here — a burning registry must not push validation
        // over the floor; exhaustion reverts the op, fail-closed).
        uint256 remainingBudget =
            IGasPassRegistry(addrs.registry).getRemainingBudget{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId);
        remainingBudget = remainingBudget > reserved ? remainingBudget - reserved : 0;
        if (worstCaseCost > remainingBudget) {
            revert InsufficientBudget(worstCaseCost, remainingBudget);
        }
        // Phase 8.5 (8.5-MED-2): same fail-closed try/catch as the
        // quota check above — a defender read failure (or a codeless
        // defender) rejects the op with `GlobalCapExceeded`, never
        // with an uncaught revert and never by passing the cap.
        if (addrs.defender != address(0)) {
            if (addrs.defender.code.length == 0) revert GlobalCapExceeded(worstCaseCost);
            // R-23 F-B bundle-proof cap check: validation is `view`,
            // so every op in one bundle checks against the same
            // pre-bundle recorded spend — N ops could each pass a
            // cap that their SUM overshoots (probe: 12 post-cancel
            // ops charged 1.71x a 0.002 ether cap in one bundle).
            // Counting every OTHER op's committed reservation
            // (policy-wide, own excluded — this op's worst case is
            // counted directly) makes the aggregate in-flight worst
            // case visible to each validation: with mandatory
            // reservations >= worst case per op (F-A), recorded +
            // worst_i + sum_{j != i} reserved_j <= cap for each i
            // implies the bundle's total actual charge <= cap -
            // recorded. The reservation read is stipend-capped and
            // fail-closed; a reservation contract without the F-B
            // getter fails closed here (migration: redeploy the
            // reservation layer with the paymaster unit). With no
            // reservation layer configured there is nothing to add
            // and behaviour is exactly the pre-F-B check.
            uint256 capExposure = _capExposure(policyId, user, userOpHash, worstCaseCost, addrs);
            // Phase 8.5.10 (CH-46): gas-capped, as checkQuota above.
            try ISelfDefendingControllerLib(addrs.defender).checkGlobalCaps{gas: VALIDATION_DEFENDER_CALL_GAS}(capExposure) returns (bool ok) {
                if (!ok) revert GlobalCapExceeded(worstCaseCost);
            } catch {
                revert GlobalCapExceeded(worstCaseCost);
            }
        }

        // --- Check 10: rate limits / tx-count caps. ---
        if (!_withinRateLimits(policyId, user, caps, addrs)) revert RateLimited(policyId, user);

        // --- Check 10c (Phase 8.5.8, U-7 §7.2/§6.5): attributable-
        //      funds cap. The op's worst-case cost must fit the
        //      ledger-attributed float (`E_p - R - H`, where R is
        //      ALL committed reservations for this policy, not just
        //      this user's). Direct deposits raise live `D` but not
        //      `E_p`, so they can never fund an op through this cap
        //      — the spending half of the §7 treatment. Placed last
        //      so the existing quota/budget/rate-limit errors keep
        //      their precedence.
        // Check 10c, computed HERE (last, when the reservation layer
        // is warm from the quota reads above): expected deposit from the
        // ledger values minus the bound policy's committed reservations
        // minus the float target — the same math as the paymaster's
        // `attributableFloat()` (which stays inline for the hot path).
        int256 expected =
            int256(ledger.fundedTotal) + ledger.ledgerAdjustment - int256(ledger.settledSpent) - int256(ledger.withdrawnTotal);
        int256 avail =
            expected - int256(_reservedTotalForBoundPolicy(addrs.reservation, addrs.registry, ledger.boundPolicyId))
            - int256(FUNDING_FLOAT_TARGET);
        uint256 attributableAvailable = avail > 0 ? uint256(avail) : 0;
        if (worstCaseCost > attributableAvailable) {
            revert InsufficientAttributableFloat(worstCaseCost, attributableAvailable);
        }
    }


    /// @notice R-23 F-B: worst-case cost plus every OTHER op's
    ///         committed policy-wide reservation (own excluded),
    ///         saturating at uint256 max. Split out of
    ///         `checkSpending` (stack depth). Fail-closed: a
    ///         codeless or unreadable reservation layer (including
    ///         a pre-F-B contract without the getter) reverts
    ///         `GlobalCapExceeded`.
    function _capExposure(
        bytes32 policyId,
        address user,
        bytes32 userOpHash,
        uint256 worstCaseCost,
        EvalAddrs memory addrs
    ) internal view returns (uint256) {
        if (addrs.reservation == address(0)) return worstCaseCost;
        uint256 reservedPolicy;
        try ISponsorshipReservationLib(addrs.reservation).reservedByPolicyExcluding{
            gas: VALIDATION_RESERVATION_CALL_GAS
        }(policyId, user, userOpHash) returns (uint256 r) {
            reservedPolicy = r;
        } catch {
            revert GlobalCapExceeded(worstCaseCost);
        }
        return reservedPolicy > type(uint256).max - worstCaseCost
            ? type(uint256).max
            : worstCaseCost + reservedPolicy;
    }

    /// @notice Committed reservations for (policy, user), EXCLUDING
    ///         the op's own active, unexpired reservation for
    ///         `userOpHash` (Feature 2, header decision 12).
    /// @dev 0 when no reservation contract is configured. REVERTS
    ///      when a configured contract has no code or cannot be read
    ///      (fail-closed: ignoring committed reservations would
    ///      overstate available quota).
    function _reservedForExcluding(bytes32 policyId, address user, bytes32 userOpHash, EvalAddrs memory addrs)
        internal
        view
        returns (uint256 reserved)
    {
        if (addrs.reservation == address(0)) return 0;
        if (addrs.reservation.code.length == 0) revert ReservationNotConfigured();
        // Phase 8.5.10 (CH-46): gas-capped reservation read.
        try ISponsorshipReservationLib(addrs.reservation).reservedForExcluding{gas: VALIDATION_RESERVATION_CALL_GAS}(policyId, user, userOpHash) returns (uint256 r) {
            return r;
        } catch {
            revert ReservationReadFailed(policyId, user);
        }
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
    function _availableDailySpend(bytes32 policyId, address user, address registry) internal view returns (uint256) {
        // Phase 8.5.10 (CH-46): gas-capped plain registry read.
        return IGasPassRegistry(registry).getRemainingDailySpend{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user);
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
    function _withinRateLimits(bytes32 policyId, address user, SpendCaps memory caps, EvalAddrs memory addrs)
        internal
        view
        returns (bool)
    {
        if (addrs.defender != address(0)) {
            if (addrs.defender.code.length == 0) return false;
            // Phase 8.5.10 (CH-46): gas-capped defender read.
            try ISelfDefendingControllerLib(addrs.defender).checkRateLimit{gas: VALIDATION_DEFENDER_CALL_GAS}(policyId, user) returns (bool ok) {
                return ok;
            } catch {
                return false;
            }
        }
        // Phase 8.5.10 (CH-46): gas-capped plain registry reads (no
        // try/catch here — exhaustion reverts the op, fail-closed).
        if (caps.txCountCap != 0 && IGasPassRegistry(addrs.registry).getUserTxCount{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user) >= caps.txCountCap) return false;
        if (caps.dailyTxLimit != 0 && IGasPassRegistry(addrs.registry).getRemainingDailyTx{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user) == 0) return false;
        if (caps.maxTxPerWindow != 0 && IGasPassRegistry(addrs.registry).getRemainingWindowTx{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user) == 0) return false;
        return true;
    }


    /// @notice Revert unless the stream linked to (policy, user) is fully
    ///         wired (see `_streamWiringStatus`). Called from validation
    ///         before any quota is counted. A cancelled link passes: it
    ///         contributes 0 quota and the op is authorized base-only.
    function _requireStreamWiring(
        bytes32 policyId,
        address user,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        EvalAddrs memory addrs
    ) internal view {
        StreamWiringStatus status = _streamWiringStatus(policyId, user, streamOf, addrs);
        if (status == StreamWiringStatus.Ok) return;
        if (status == StreamWiringStatus.Cancelled) return;
        if (status == StreamWiringStatus.ControllerNotConfigured) revert StreamControllerNotConfigured();
        if (status == StreamWiringStatus.ControllerInvalid) revert StreamControllerInvalid();
        if (status == StreamWiringStatus.ControllerRegistryMismatch) {
            // Re-read: warm (just read in `_streamWiringStatus`),
            // so this costs one warm call, not a second cold read.
            // Cannot revert here in practice — the reads succeeded
            // one call ago — and any revert would fail validation
            // closed anyway.
            (address controllerRegistry, address reportedPaymaster) =
                _controllerRegistryBinding(addrs.streamController, policyId);
            revert StreamControllerRegistryMismatch(streamOf[policyId][user], controllerRegistry, reportedPaymaster);
        }
        if (status == StreamWiringStatus.StreamPolicyMismatch) {
            // Re-read: warm (just read in `_streamWiringStatus`),
            // so this costs one warm call, not a second cold read.
            // Cannot fail here in practice — the read succeeded one
            // call ago — and any failure would fail validation
            // closed anyway.
            (bool policyOk, bytes32 streamPolicyId,) =
                _streamPolicyAndUser(addrs.streamController, streamOf[policyId][user]);
            if (!policyOk) revert StreamControllerInvalid();
            revert StreamPolicyMismatch(streamOf[policyId][user], streamPolicyId, policyId);
        }
        if (status == StreamWiringStatus.StreamUserMismatch) {
            (bool userOk,, address streamUser) =
                _streamPolicyAndUser(addrs.streamController, streamOf[policyId][user]);
            if (!userOk) revert StreamControllerInvalid();
            revert StreamUserMismatch(streamOf[policyId][user], streamUser, user);
        }
        if (status == StreamWiringStatus.SpenderNotAuthorized) {
            revert StreamSpenderNotAuthorized(streamOf[policyId][user], address(this));
        }
        revert StreamNotFound(streamOf[policyId][user]);
    }


    /// @notice Phase 8.5.9 (F-858-1): moved verbatim from `GasPassPaymaster.setPolicyAllowed`.
    ///         Returns the (possibly re-bound) `boundPolicyId` — the paymaster assigns it
    ///         (a storage scalar cannot be passed by reference); the `allowedPolicies`
    ///         mapping IS passed by reference. `onlyOwner` stays on the paymaster wrapper.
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
    function setPolicyAllowed(
        bytes32 policyId,
        bool allowed,
        address registry,
        address entryPoint,
        address defender,
        bytes32 boundPolicyId,
        mapping(bytes32 => bool) storage allowedPolicies
    ) external returns (bytes32 newBoundPolicyId) {
        if (allowed) {
            SponsorshipPolicy memory policy = IGasPassRegistry(registry).getPolicy(policyId);
            if (policy.paymaster != address(this)) {
                revert WrongPaymasterBound(policyId, address(this), policy.paymaster);
            }
            // Phase 8.5.13 (CH-10, Sergeant 2): re-gate the FG-1 leg
            // at binding — a zero-cap policy (`maxSpendPerTx == 0`
            // means UNLIMITED in check 8) must never bind, so a
            // pre-funded / bootstrap unit cannot take it ungated. The
            // funding gate already rejects zero-cap at funding time
            // ("maxSpendPerTx-zero"), but it never runs on the
            // pre-funded path: `depositToEntryPoint` is ungated while
            // unbound, and binding imposed no cap check. A full
            // funding-gate re-run at binding is infeasible — deploy-only
            // mode binds before defender params exist, so it would fail
            // "defender-cap-zero" on every two-step deploy. Rejecting
            // zero in `SponsorshipPolicy.validate()` was rejected
            // instead: zero-cap policies are legitimately creatable
            // (`test_gate_maxSpendPerTxZero` pins creation + gate
            // rejection) and activation must keep accepting them
            // (`test_crit2_attackerSponsorActivateAuthorizeCannotSpend`
            // pins ACTIVE + authorized-but-not-allowlisted). Binding is
            // the paymaster-exposure choke point: nothing can sponsor
            // without it. The update path needs no extra gate: FG-7
            // blocks cap-removal-to-zero on any non-DRAFT policy while
            // the deposit is nonzero, and the deposit can never reach
            // zero (`test_FG7_stillBlockedAfterMaxWithdrawal`).
            if (policy.maxSpendPerTx == 0) revert ZeroMaxSpendPerTx(policyId);
            // Phase 8.5.10 (CH-29, Sergeant 2): re-gate a
            // pre-funded/bootstrap unit binding — a defender in the
            // configured-then-removed state must not be bound. (The
            // 8.5.10 comment here previously cited CH-10 as well; that
            // was the misclassification Closer 12 corrected — the
            // defender latch never checked the policy's own
            // maxSpendPerTx. The zero-cap check is the new block
            // above.) The check runs after the binding is confirmed
            // (WrongPaymasterBound first) and before the freeze /
            // 1:1-topology checks below. Never-configured params pass.
            _requireDefenderParamsNotRemoved(defender, policyId);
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
                uint256 depositLive = IEntryPointBalanceLib(entryPoint).balanceOf(address(this));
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
                try IGasPassRegistry(registry).getPolicy(boundPolicyId) returns (SponsorshipPolicy memory bound) {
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
        return boundPolicyId;
    }

    // ------------------------------------------------------------------------
    // Advisory evaluation (ISponsorshipAdapter.evaluateSponsorship) —
    // moved verbatim from GasPassPaymaster
    // ------------------------------------------------------------------------

    /// @notice Advisory, read-only eligibility check for the
    ///         SDK/dashboard. Runs the same read-only checks as
    ///         validation (policy active, authorized, entitlement,
    ///         allowlist, gas bound, quota/budget). `context` must be
    ///         `abi.encode(bytes32 policyId)`. ADVISORY ONLY — never a
    ///         substitute for `validatePaymasterUserOp`.
    /// @dev The read helpers below (`_isAllowed*`,
    ///      `_streamWiringStatus`, `_reservedTotal`,
    ///      `_availableQuota`) are SEPARATE internal copies of the
    ///      paymaster's validation helpers, kept here so the advisory
    ///      path never pulls a DELEGATECALL into validation: the
    ///      paymaster's validation keeps its own inline copies. The
    ///      two copies MUST stay identical — the advisory path mirrors
    ///      validation's fail-closed rules, and any drift between
    ///      them is a bug. (The duplication is the price of keeping
    ///      the 300k validation floor intact; see S1_SIZE_REPORT.md.)
    function evaluateSponsorship(
        EvalAddrs memory addrs,
        mapping(bytes32 => bool) storage allowedPolicies,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        bool paused_,
        EvalCall memory call,
        bytes calldata context
    ) external view returns (bool eligible, uint256 maxGasLimitAllowed, bytes memory paymasterData) {
        if (context.length != 32) return (false, 0, "");
        bytes32 policyId = abi.decode(context, (bytes32));
        paymasterData = abi.encode(policyId);

        if (paused_) return (false, 0, paymasterData);
        if (addrs.defender != address(0)) {
            try ISelfDefendingControllerLib(addrs.defender).isPaused() returns (bool p) {
                if (p) return (false, 0, paymasterData);
            } catch {
                return (false, 0, paymasterData);
            }
            try ISelfDefendingControllerLib(addrs.defender).isCircuitBreakerTripped() returns (bool t) {
                if (t) return (false, 0, paymasterData);
            } catch {
                return (false, 0, paymasterData);
            }
        }
        if (!IGasPassRegistry(addrs.registry).isPolicyActive(policyId)) return (false, 0, paymasterData);
        SponsorshipPolicy memory policy = IGasPassRegistry(addrs.registry).getPolicy(policyId);
        maxGasLimitAllowed = policy.maxGasPerTx;
        if (policy.paymaster != addrs.paymaster) return (false, policy.maxGasPerTx, paymasterData);
        // Phase 8.5 (8.5-CRIT-2): advisory mirror of the validation
        // allowlist — a policy not allowlisted on this paymaster is
        // ineligible, so the SDK/dashboard never advertise it as
        // sponsorable. Advisory only; validation enforces it.
        if (!allowedPolicies[policyId]) return (false, policy.maxGasPerTx, paymasterData);
        // Tail (authorization → entitlement → allowlist → wiring →
        // cost checks) lives in `_evaluateSponsorshipTail`: this
        // function is at solc's 16-slot limit with all 13 logical
        // inputs live at once.
        return _evaluateSponsorshipTail(addrs, streamOf, policy, policyId, paymasterData, call);
    }

    /// @notice Tail of `evaluateSponsorship` (see above): authorization,
    ///         entitlement, allowlist, gas bound, stream wiring, cost
    ///         checks. Split out so neither function exceeds the legacy
    ///         codegen's 16-slot limit.
    function _evaluateSponsorshipTail(
        EvalAddrs memory addrs,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        SponsorshipPolicy memory policy,
        bytes32 policyId,
        bytes memory paymasterData,
        EvalCall memory call
    ) internal view returns (bool eligible, uint256 maxGasLimitAllowed, bytes memory paymasterDataOut) {
        paymasterDataOut = paymasterData;
        // Advisory mirror of validation's per-operation authorization
        // (2026-12-11 High fix): a scoped-grant-only user is eligible
        // only for the grant's signed target+selector. The expiry
        // comparison `isAuthorized` used to do lives here (advisory
        // path may read `block.timestamp`).
        {
            address[] memory targets = new address[](1);
            targets[0] = call.target;
            bytes4[] memory selectors = new bytes4[](1);
            selectors[0] = call.selector;
            (bool granted, uint256 authExpiry) =
                IGasPassRegistry(addrs.registry).getAuthorizationForCalls(policyId, call.user, targets, selectors);
            // forge-lint: disable-next-line(block-timestamp)
            if (!granted || (authExpiry != 0 && block.timestamp > authExpiry)) {
                return (false, policy.maxGasPerTx, paymasterDataOut);
            }
        }
        if (policy.entitlementTokenId != 0) {
            // Advisory path (Phase 8.3, R2): `checkEntitlement` itself
            // is TIMESTAMP-free, so the wall-clock token-expiry check
            // lives HERE, in the advisory function, where
            // `block.timestamp` is allowed — an expired entitlement
            // must still report ineligible to the SDK/dashboard.
            (bool entitled, uint256 tokenExpiry) =
                IGasPassRegistry(addrs.registry).checkEntitlementWithExpiry(policyId, call.user);
            // forge-lint: disable-next-line(block-timestamp)
            if (!entitled || (tokenExpiry != 0 && block.timestamp > tokenExpiry)) {
                return (false, policy.maxGasPerTx, paymasterData);
            }
        }
        if (!_isAllowed(policy, addrs, call)) {
            return (false, policy.maxGasPerTx, paymasterData);
        }
        if (call.maxGasLimit > policy.maxGasPerTx) return (false, policy.maxGasPerTx, paymasterData);
        // A linked stream with broken wiring is not eligible: the
        // advisory path mirrors validation's fail-closed wiring check
        // (remediation defect 1) instead of advertising stream quota
        // that postOp could never debit.
        if (!_isStreamWiringOk(policyId, call.user, streamOf, addrs)) {
            return (false, policy.maxGasPerTx, paymasterData);
        }

        // Cost checks only when a gas price is visible (skipped in eth_call).
        if (tx.gasprice > 0) {
            uint256 worstCaseCost =
                (call.maxGasLimit + VALIDATION_GAS_FLOOR + POST_OP_GAS_FLOOR) * tx.gasprice;
            if (!_evaluateCosts(policyId, policy, worstCaseCost, addrs, streamOf, call)) {
                return (false, policy.maxGasPerTx, paymasterDataOut);
            }
        }
        return (true, policy.maxGasPerTx, paymasterDataOut);
    }

    // ------------------------------------------------------------------------
    // Internal shared logic (inlined into THIS library's bytecode only)
    // ------------------------------------------------------------------------

    function _derive(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 policyId,
        uint256 depositTotal
    ) internal view returns (FundingDerivation memory d) {
        SponsorshipPolicy memory policy;
        try IGasPassRegistry(registry).getPolicy(policyId) returns (SponsorshipPolicy memory p) {
            policy = p;
        } catch {
            d.reason = "unknown-policy";
            return d;
        }
        if (policy.paymaster != paymaster) {
            d.reason = "wrong-paymaster-bound";
            return d;
        }
        if (policy.maxSpendPerTx == 0) {
            d.reason = "maxSpendPerTx-zero";
            return d;
        }
        if (policy.maxGasPerTx == 0) {
            d.reason = "maxGasPerTx-zero";
            return d;
        }
        if (policy.maxTxPerWindow > 0 && policy.windowSeconds == 0) {
            d.reason = "window-without-limit";
            return d;
        }
        if (policy.expiry != 0 && policy.expiry <= block.timestamp) {
            d.reason = "expiry-in-past";
            return d;
        }
        if (!policy.requiresReservation) {
            d.reason = "requiresReservation-false";
            return d;
        }
        if (defender == address(0)) {
            d.reason = "defender-zero";
            return d;
        }
        if (feeCeiling == 0) {
            d.reason = "feeCeiling-unset";
            return d;
        }
        if (feeCeiling > type(uint256).max / FUNDING_ADDON_GAS) {
            d.reason = "feeCeiling-overflow";
            return d;
        }
        if (block.basefee > feeCeiling) {
            d.reason = "basefee-above-feeCeiling";
            return d;
        }
        try IDefenderParamsLib(defender).spendRateWindow() returns (uint256 w) {
            d.window = w;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
        if (d.window == 0) {
            d.reason = "defender-window-zero";
            return d;
        }
        if (d.window > FUNDING_MAX_RATE_WINDOW) {
            d.reason = "defender-window-too-long";
            return d;
        }
        d.worst = policy.maxSpendPerTx;
        uint256 addonCost = FUNDING_ADDON_GAS * feeCeiling;
        if (d.worst > type(uint256).max - addonCost) {
            d.reason = "worstPrime-overflow";
            return d;
        }
        d.worstPrime = d.worst + addonCost;
        if (d.worstPrime > type(uint256).max - FUNDING_MASKING_BOUND_WEI) {
            d.reason = "holdback-overflow";
            return d;
        }
        d.holdback = d.worstPrime + FUNDING_MASKING_BOUND_WEI;
        if (depositTotal < d.holdback + d.worstPrime) {
            d.reason = "deposit-below-floor";
            return d;
        }
        d.cap = depositTotal - d.holdback;
        if (d.cap > type(uint256).max / 4) {
            d.reason = "cap-overflow";
            return d;
        }
        d.threshold = (4 * d.cap) / (5 * d.window);
        return d;
    }

    function _fundingGateReason(
        address registry,
        address defender,
        uint256 feeCeiling,
        address paymaster,
        bytes32 policyId,
        uint256 newTotal
    ) internal view returns (string memory) {
        FundingDerivation memory d = _derive(registry, defender, feeCeiling, paymaster, policyId, newTotal);
        if (bytes(d.reason).length != 0) return d.reason;
        (uint256 actualCap, uint256 actualThreshold) = _defenderCapAndThreshold(defender, policyId);
        if (actualCap == 0) return "defender-cap-zero";
        if (actualThreshold == 0) return "defender-threshold-zero";
        if (actualCap != d.cap) return "defender-cap-mismatch";
        if (actualThreshold != d.threshold) return "defender-threshold-mismatch";
        return "";
    }

    function _defenderCapAndThreshold(address defender, bytes32 policyId)
        internal
        view
        returns (uint256 cap, uint256 threshold)
    {
        try IDefenderParamsLib(defender).globalSpendCap() returns (uint256 c) {
            cap = c;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
        try IDefenderParamsLib(defender).spendRateThreshold() returns (uint256 t) {
            threshold = t;
        } catch {
            revert FundingDefenderUnreadable(policyId);
        }
    }

    function _defenderHalted(address defender) internal view returns (bool) {
        if (defender.code.length == 0) return true;
        try ISelfDefendingControllerLib(defender).isPaused() returns (bool p) {
            if (p) return true;
        } catch {
            return true;
        }
        try ISelfDefendingControllerLib(defender).isCircuitBreakerTripped() returns (bool t) {
            if (t) return true;
        } catch {
            return true;
        }
        return false;
    }

    /// @notice Reconstruct the EntryPoint's true deposit charge for
    ///         this op, in wei (8.5.8 O-E1). Returns 0 when the
    ///         context carries no reconstruction inputs
    ///         (`callGasLimit == 0`) or when the fee is zero.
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

    // --------------------------------------------------------------------
    // Advisory-path read helpers (internal copies of the paymaster's
    // validation helpers — see the evaluateSponsorship note above).
    // --------------------------------------------------------------------

    /// @notice Advisory cost checks for `evaluateSponsorship`.
    ///         Committed reservations are already spent for admission
    ///         purposes (full aggregate deducted — conservative, no
    ///         userOpHash to exclude). A reservation-contract read
    ///         failure makes the op ineligible rather than overstating
    ///         quota.
    function _evaluateCosts(
        bytes32 policyId,
        SponsorshipPolicy memory policy,
        uint256 worstCaseCost,
        EvalAddrs memory addrs,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        EvalCall memory call
    ) internal view returns (bool) {
        if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) return false;
        (bool reservedOk, uint256 reserved) = _reservedTotal(policyId, call.user, addrs.reservation);
        if (!reservedOk) return false;
        uint256 availableQuota = _availableQuota(policyId, call.user, addrs.registry, streamOf, addrs.streamController);
        availableQuota = availableQuota > reserved ? availableQuota - reserved : 0;
        if (worstCaseCost > availableQuota) return false;
        // Phase 8.5.10 (CH-46): same stipend as the validation path —
        // the advisory read shares `_availableQuota`'s capped helpers
        // and must not let a burning registry hang an off-chain call.
        uint256 remainingBudget =
            IGasPassRegistry(addrs.registry).getRemainingBudget{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId);
        remainingBudget = remainingBudget > reserved ? remainingBudget - reserved : 0;
        if (worstCaseCost > remainingBudget) return false;
        return true;
    }

    /// @notice True if (target, selector) is allowlisted under the policy.
    /// @dev CROSS-PRODUCT allowlist (Phase 8.5, 8.5-LOW-9): any allowed
    ///      selector is usable on ANY allowed target; no per-(target,
    ///      selector) pairing. The paymaster, registry, EntryPoint and
    ///      stream controller can NEVER be allowlisted.
    function _isAllowed(SponsorshipPolicy memory policy, EvalAddrs memory addrs, EvalCall memory call)
        internal
        view
        returns (bool)
    {
        return _isAllowedTarget(policy, call.target, addrs) && _isAllowedSelector(policy, call.selector);
    }

    function _isAllowedTarget(SponsorshipPolicy memory policy, address target, EvalAddrs memory addrs)
        internal
        view
        returns (bool)
    {
        if (target == addrs.paymaster) return false;
        if (target == addrs.registry) return false;
        if (target == addrs.entryPoint) return false;
        if (target == addrs.streamController) return false;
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
    function _availableQuota(
        bytes32 policyId,
        address user,
        address registry,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        address streamController
    ) internal view returns (uint256) {
        // Phase 8.5.10 (CH-46): gas-capped plain registry read.
        uint256 base = IGasPassRegistry(registry).getRemainingQuota{gas: VALIDATION_REGISTRY_CALL_GAS}(policyId, user);
        if (base == type(uint256).max) return type(uint256).max;
        uint256 streamAvailable = _streamAvailableFor(policyId, user, streamOf, streamController);
        // Phase 8.5.81 (S1): genuinely saturating — the checked add
        // panicked on overflow before the saturation test could run.
        unchecked {
            uint256 total = base + streamAvailable;
            return total < base ? type(uint256).max : total;
        }
    }

    /// @notice Total committed reservations for (policy, user) — the
    ///         advisory path, which has no userOpHash to exclude and
    ///         must never revert.
    /// @return ok False when the reservation contract is configured
    ///         but unreadable (caller treats the op as ineligible).
    function _reservedTotal(bytes32 policyId, address user, address reservation)
        internal
        view
        returns (bool ok, uint256 reserved)
    {
        if (reservation == address(0)) return (true, 0);
        if (reservation.code.length == 0) return (false, 0);
        // Phase 8.5.10 (CH-46): gas-capped advisory read.
        try ISponsorshipReservationLib(reservation).reservedFor{gas: VALIDATION_RESERVATION_CALL_GAS}(policyId, user) returns (uint256 r) {
            return (true, r);
        } catch {
            return (false, 0);
        }
    }

    /// @notice Accrued quota of the stream linked to (policy, user), or 0.
    function _streamAvailableFor(
        bytes32 policyId,
        address user,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        address streamController
    ) internal view returns (uint256) {
        bytes32 streamId = streamOf[policyId][user];
        if (streamId == bytes32(0)) return 0;
        return _streamAvailable(streamId, streamController);
    }

    function _streamAvailable(bytes32 streamId, address streamController) internal view returns (uint256) {
        if (streamController == address(0)) return 0;
        if (streamController.code.length == 0) return 0;
        // Phase 8.5.18 (R-23 D1): a paused stream contributes 0 quota.
        // `accruedQuota` still returns the checkpointed amount for a
        // paused stream (pause freezes accrual, it does not zero the
        // return), so without this read validation would authorize the
        // op against stream quota `postOp` can never debit, and the
        // op would settle base-only against a base quota that never
        // admitted it. A controller that does not implement the read
        // falls through to the accruedQuota read below (pre-D1
        // behaviour). The read is warm by the time this runs: the
        // wiring check above already read the same stream.
        try IGasStreamControllerLib(streamController).isStreamInactive{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (bool inactive) {
            if (inactive) return 0;
        } catch {}
        // Phase 8.5.10 (CH-46): gas-capped stream read.
        try IGasStreamControllerLib(streamController).accruedQuota{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (uint256 available) {
            return available;
        } catch {
            return 0;
        }
    }

    /// @notice Phase 8.5.54 (C5): read the binding the CONTROLLER's
    ///         registry reports for `policyId` — the exact precondition
    ///         `onlyPolicyPaymaster` will enforce at postOp. Returns
    ///         `(controllerRegistry, reportedPaymaster)`; either is
    ///         address(0) when that read failed (no `registry()`, a
    ///         codeless registry, a non-registry pointer, an unknown
    ///         policy, a burning callee). The caller classifies: a
    ///         zero `controllerRegistry` or a zero `reportedPaymaster`
    ///         (with a live registry pointer) is unreadable ->
    ///         ControllerInvalid; a codeless registry pointer, or a
    ///         reported paymaster that is not this paymaster, is a
    ///         mismatch -> ControllerRegistryMismatch. Trusts the
    ///         registry's answer exactly as far as postOp does: a
    ///         registry that lies consistently ("this paymaster")
    ///         makes postOp agree, so no fallback can fire — the
    ///         check cannot be weaker than the enforcement it guards.
    ///         Both reads gas-capped (CH-46); the second call is
    ///         warm when `_requireStreamWiring` re-reads for the
    ///         revert args.
    function _controllerRegistryBinding(address streamController, bytes32 policyId)
        internal
        view
        returns (address controllerRegistry, address reportedPaymaster)
    {
        try IGasStreamControllerLib(streamController).registry{gas: VALIDATION_STREAM_CALL_GAS}() returns (
            address reg
        ) {
            controllerRegistry = reg;
        } catch {
            return (address(0), address(0));
        }
        if (controllerRegistry.code.length == 0) return (controllerRegistry, address(0));
        try IGasPassRegistry(controllerRegistry).getPolicyPaymaster{gas: VALIDATION_STREAM_CALL_GAS}(policyId) returns (
            address pm
        ) {
            reportedPaymaster = pm;
        } catch {
            return (controllerRegistry, address(0));
        }
    }

    /// @notice Phase 8.5.55 (stream-link): read the `policyId` the
    ///         linked stream itself belongs to — field 0 of
    ///         `GasStreamController.Stream` (`contracts/
    ///         GasStreamController.sol:67-68`), returned first by
    ///         `getStream(bytes32)`. Only the first 32-byte word of
    ///         the returndata is decoded, so the read is robust to
    ///         later fields being appended to the struct; it does
    ///         depend on `policyId` staying the struct's first
    ///         field. Low-level staticcall (no 13-field struct
    ///         duplication in this library, no controller change):
    ///         the selector is `GET_STREAM_SELECTOR` above.
    ///         Gas-capped like the other stream reads (CH-46).
    ///         Returns `(false, 0)` when the read fails (no
    ///         `getStream`, a burning controller, short returndata,
    ///         a nonexistent stream — `getStream` reverts
    ///         `StreamNotFound` for one); the caller fails closed
    ///         (`ControllerInvalid`). A real `GasStreamController`
    ///         always implements `getStream`, so an unreadable read
    ///         means the wired controller is not one.
    function _streamPolicyAndUser(address streamController, bytes32 streamId)
        internal
        view
        returns (bool ok, bytes32 streamPolicyId, address streamUser)
    {
        (bool success, bytes memory ret) = streamController.staticcall{gas: VALIDATION_STREAM_CALL_GAS}(
            abi.encodeWithSelector(GET_STREAM_SELECTOR, streamId)
        );
        // Phase 8.5.84 (S1): both leading words are required —
        // policyId (field 0) and user (field 1). A short return
        // fails closed exactly like an unreadable read.
        if (!success || ret.length < 64) return (false, bytes32(0), address(0));
        streamPolicyId = abi.decode(ret, (bytes32));
        assembly {
            // Second word of the returned struct, masked to an address.
            streamUser := and(mload(add(ret, 64)), 0xffffffffffffffffffffffffffffffffffffffff)
        }
        return (true, streamPolicyId, streamUser);
    }

    /// @notice Verify the wiring of the stream linked to (policy, user).
    ///         `Cancelled` is NOT a wiring failure: a cancelled stream
    ///         contributes 0 quota, so the op is authorized on the base
    ///         ledger only.
    function _streamWiringStatus(
        bytes32 policyId,
        address user,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        EvalAddrs memory addrs
    ) internal view returns (StreamWiringStatus) {
        bytes32 streamId = streamOf[policyId][user];
        if (streamId == bytes32(0)) return StreamWiringStatus.Ok;
        if (addrs.streamController == address(0) || addrs.streamController.code.length == 0) {
            return StreamWiringStatus.ControllerNotConfigured;
        }
        // Phase 8.5.54 (C5): the CONTROLLER's registry must name
        // THIS paymaster for this policy. `onlyPolicyPaymaster`
        // reads the CONTROLLER's registry live at postOp, while
        // validation reads the PAYMASTER's registry (check 9) — a
        // controller whose registry does not name this paymaster
        // makes a validated op's postOp debit revert
        // `CallerNotPolicyPaymaster` and (with D2-R) fall back to
        // base instead of debiting the stream. The check verifies
        // the EXACT precondition postOp will enforce (the binding
        // the controller's registry reports), not pointer equality
        // with the paymaster's registry: pointer equality would
        // also reject units whose registry pointer is a forwarding
        // test double (N8, CH48) while the binding it reports is
        // correct. A controller that fails this check can never
        // validate, so no validated op can reach the fallback via a
        // registry cause; a post-validation SPENDER revoke still
        // falls back via D2-R exactly as designed (the binding
        // still names this paymaster — only the switch changed).
        // Placed FIRST, before the inactive/spender reads: a
        // miswired controller is a wiring failure even for a
        // cancelled stream. Gas-capped like the other stream reads
        // (CH-46). Classification (see `_controllerRegistryBinding`):
        // unreadable `registry()` / unreadable binding ->
        // ControllerInvalid (fail closed); codeless registry or a
        // binding naming another paymaster ->
        // ControllerRegistryMismatch.
        (address controllerRegistry, address reportedPaymaster) =
            _controllerRegistryBinding(addrs.streamController, policyId);
        if (controllerRegistry == address(0)) return StreamWiringStatus.ControllerInvalid;
        if (controllerRegistry.code.length == 0) return StreamWiringStatus.ControllerRegistryMismatch;
        if (reportedPaymaster == address(0)) return StreamWiringStatus.ControllerInvalid;
        if (reportedPaymaster != addrs.paymaster) return StreamWiringStatus.ControllerRegistryMismatch;
        // R-1: a cancelled stream is not a wiring failure — it simply
        // contributes 0 quota. Check it BEFORE the spender read.
        // Phase 8.5.18 (R-23 D1): a PAUSED stream is treated exactly
        // like a cancelled one here (one combined `isStreamInactive`
        // read): it contributes 0 quota, so the op is authorized
        // base-only. `accruedQuota` still returns the checkpointed
        // amount for a paused stream while `spendFromStream` reverts
        // `StreamIsPaused` — without this, validation would admit an
        // op against quota `postOp` can never debit.
        // Phase 8.5.10 (CH-46): all three stream reads gas-capped —
        // a burning controller fails closed here (cancelled read:
        // treated as not-cancelled, then the spender read decides;
        // spender/accrued reads: ControllerInvalid / StreamNotFound)
        // instead of burning the op's validation budget.
        try IGasStreamControllerLib(addrs.streamController).isStreamInactive{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (bool inactive) {
            if (inactive) return StreamWiringStatus.Cancelled;
        } catch {}
        bool authorized;
        try IGasStreamControllerLib(addrs.streamController).authorizedSpenders{gas: VALIDATION_STREAM_CALL_GAS}(addrs.paymaster) returns (bool ok) {
            authorized = ok;
        } catch {
            return StreamWiringStatus.ControllerInvalid;
        }
        if (!authorized) return StreamWiringStatus.SpenderNotAuthorized;
        try IGasStreamControllerLib(addrs.streamController).accruedQuota{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (uint256) {
            // Phase 8.5.55 (stream-link): the stream's OWN policyId
            // must equal the op's policyId. Placed LAST, after the
            // inactive/spender/existence reads, deliberately: those
            // reads already classify Cancelled / SpenderNotAuthorized
            // / StreamNotFound, and this check fires only for a
            // stream that would otherwise validate Ok — exactly the
            // gap shape (active, authorized, existing stream with
            // the wrong policy). An INACTIVE stream never reaches
            // this line (it returns Cancelled above); since R-23 F-C
            // `_boundStreamId` pins inactive ids so postOp can
            // debitFallback, and a mismatched cancelled/paused link
            // reaching `debitFallback` is safe: the controller
            // requires the caller to be the paymaster bound to the
            // stream's OWN policy, and the lib catches any revert
            // (`FallbackDebitFailed`) while base settlement records. Placed last also keeps the
            // `getStream` call cheap: the stream's storage slots
            // are already warm from the `isStreamInactive` /
            // `accruedQuota` reads above. An unreadable read fails
            // closed (`ControllerInvalid`): a real
            // `GasStreamController` always implements `getStream`.
            (bool policyOk, bytes32 streamPolicyId, address streamUser) =
                _streamPolicyAndUser(addrs.streamController, streamId);
            if (!policyOk) return StreamWiringStatus.ControllerInvalid;
            if (streamPolicyId != policyId) return StreamWiringStatus.StreamPolicyMismatch;
            // Phase 8.5.84 (S1): the stream's OWN user must equal
            // the op sender — same placement rationale as the
            // policy check above (inactive streams never reach
            // here; a mismatched cancelled link settles base-only
            // with the F-C debit attempt caught as above).
            if (streamUser != user) return StreamWiringStatus.StreamUserMismatch;
            return StreamWiringStatus.Ok;
        } catch {
            return StreamWiringStatus.StreamNotFound;
        }
    }

    /// @notice Boolean form of `_streamWiringStatus` for the advisory
    ///         path, which must never revert. A cancelled link is "ok":
    ///         the op is eligible base-only.
    function _isStreamWiringOk(
        bytes32 policyId,
        address user,
        mapping(bytes32 => mapping(address => bytes32)) storage streamOf,
        EvalAddrs memory addrs
    ) internal view returns (bool) {
        StreamWiringStatus status = _streamWiringStatus(policyId, user, streamOf, addrs);
        return status == StreamWiringStatus.Ok || status == StreamWiringStatus.Cancelled;
    }
}

/// @notice Minimal EntryPoint deposit read used by the funding ledger.
interface IEntryPointBalanceLib {
    function balanceOf(address account) external view returns (uint256);
}

/// @notice Minimal EntryPoint deposit write used by the moved legacy
///         funding path (Phase 8.5.10).
interface IEntryPointDepositLib {
    function depositTo(address account) external payable;
}

/// @notice Minimal reservation read used by the funding ledger.
interface ISponsorshipReservationLib {
    function reservedByPolicy(bytes32 policyId) external view returns (uint256);
    function reservedFor(bytes32 policyId, address user) external view returns (uint256);
    function reservedForExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved);
    /// @notice R-23 F-B: policy-wide committed reservations
    ///         excluding the op's own (see SponsorshipReservation).
    function reservedByPolicyExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved);
    function hasReservation(bytes32 userOpHash) external view returns (bool exists);
    function settle(bytes32 userOpHash, uint256 settledAmount) external;
}

/// @notice Minimal stream-controller surface used by the paymaster.
interface IGasStreamControllerLib {
    function accruedQuota(bytes32 streamId) external view returns (uint256 available);
    function spendFromStream(bytes32 streamId, uint256 amount) external;
    /// @notice R-23 F-C: fallback quota consumption (see
    ///         GasStreamController.debitFallback).
    function debitFallback(bytes32 streamId, uint256 amount) external returns (uint256 debited);
    function authorizedSpenders(address spender) external view returns (bool allowed);
    /// @notice Phase 8.5.54 (C5): the controller's registry pointer,
    ///         read at validation so a controller wired to a different
    ///         registry (or a codeless one) can never validate.
    function registry() external view returns (address);
    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled);
    /// @notice Phase 8.5.18 (R-23 D1): cancelled OR paused.
    function isStreamInactive(bytes32 streamId) external view returns (bool inactive);
    function streamEndTime(bytes32 streamId) external view returns (uint256 endTime);
}

/// @notice Minimal defender halt reads used by the funding ledger.
interface ISelfDefendingControllerLib {
    function isPaused() external view returns (bool);
    function isCircuitBreakerTripped() external view returns (bool);
    function recordSpend(bytes32 policyId, address user, uint256 amount) external;
    function recordAttempt(bytes32 policyId, address user) external;
    function recordFailure(bytes32 policyId) external;
    function checkQuota(bytes32 policyId, address user, uint256 worstCaseCost) external view returns (bool allowed);
    function checkGlobalCaps(uint256 worstCaseCost) external view returns (bool allowed);
    function checkRateLimit(bytes32 policyId, address user) external view returns (bool allowed);
}
