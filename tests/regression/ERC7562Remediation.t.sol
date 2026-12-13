// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title ERC7562Remediation — Phase 8.3 regression tests (design tests T1/T3/T5–T12)
/// @notice Covers the ERC-7562 remediation design
///         (`ERC7562_REMEDIATION_DESIGN.md`, R1–R10) at the paymaster
///         level. Each test names the design test it implements.
///         Constants: the default harness UserOp has worst-case cost
///         WORST = 1,170,000 gas * 1 gwei = 0.00117 ether (call 100k +
///         verification 100k + preVerification 20k + pmVerification
///         300k + pmPostOp 650k); a postOp with actualGasCost 0.00022
///         ether settles 0.00087 ether (0.00022 actual + 0.00065 postOp
///         gas reserve).
/// @dev T2 (opcode-trace scan) is a script, not a Foundry test — see
///         `scripts/erc7562_timestamp_scan.py`. T4 (handleOps inclusion
///         enforcement) is attempted separately — see
///         `tests/integration/EntryPointInclusion.t.sol` if present.
///         T13 (live safe-mode verdict) is blocked on a Debug-API
///         endpoint and is NOT runnable locally.
contract ERC7562RemediationTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

    uint256 internal constant WORST = 0.00117 ether;
    uint256 internal constant SETTLED_PER_OP = 0.00087 ether; // 0.00022 actual + 0.00065 reserve
    uint256 internal constant ACTUAL_GAS_COST = 0.00022 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        stream.setSpender(address(paymaster), true);
        // Realistic wall-clock time: several tests create streams that
        // started in the past (`block.timestamp - 1000`), which would
        // underflow at Foundry's default timestamp of 1.
        vm.warp(1_700_000_000);
    }

    /// @notice Token-gated policy for `user` on token ID 1.
    function _tokenGatedPolicy() internal returns (bytes32 id) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        id = createActivePolicyFrom(p, user);
    }

    /// @notice A UserOp with arbitrary paymasterAndData (T5 length tests).
    function _opWithPaymasterData(address sender, bytes32 policyId, bytes memory pmData)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    /// @notice Truncate `data` to `len` bytes (T5 malformed-length tests).
    function _truncate(bytes memory data, uint256 len) internal pure returns (bytes memory out) {
        out = new bytes(len);
        for (uint256 i = 0; i < len; i++) out[i] = data[i];
    }

    // ================= T1: warp-independence of validation =================

    /// @notice T1 — the SAME UserOp validates identically before and
    ///         after a +1 day warp (no rollover, no stream, no
    ///         reservation): validation reads stored state only, so
    ///         wall-clock time cannot change its outcome.
    function test_t1_validationIdenticalAcrossWarp() public {
        bytes32 id = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, id);
        (, uint256 vdBefore) = validateAsEntryPoint(op, 0);

        vm.warp(block.timestamp + 1 days);
        (, uint256 vdAfter) = validateAsEntryPoint(op, 0);

        assertEq(vdAfter, vdBefore, "validationData must be warp-independent");
        assertEq(validUntilOf(vdAfter), validUntilOf(vdBefore), "validUntil unchanged by warp");
    }

    /// @notice T1 — a daily cap hit BEFORE a warp stays hit AFTER the
    ///         warp (no rollover): the stored bucket does not move with
    ///         wall-clock time. The fail-closed direction is pinned:
    ///         time passing alone never re-admits a capped user.
    function test_t1_dailyCapStaysHitAcrossWarpUntilRollover() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST;
        bytes32 id = createActivePolicyFrom(p, user);
        vm.prank(address(paymaster));
        registry.recordSpend(id, user, WORST);

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        registry.rollover();
        validateAsEntryPoint(buildUserOp(user, id), 0); // fresh day: passes
    }

    // ================= T3: validUntil clamping =================

    /// @notice T3 — validUntil clamps to the POLICY expiry.
    function test_t3_validUntilClampedToPolicyExpiry() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.expiry = block.timestamp + 100;
        bytes32 id = createActivePolicyFrom(p, user);
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 100, "clamped to policy expiry");
    }

    /// @notice T3 — validUntil clamps to the AUTHORIZATION expiry.
    function test_t3_validUntilClampedToAuthExpiry() public {
        bytes32 id = createActivePolicy(user);
        registry.authorizeUser(id, user, block.timestamp + 50);
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 50, "clamped to auth expiry");
    }

    /// @notice T3 — validUntil clamps to the TOKEN expiry.
    function test_t3_validUntilClampedToTokenExpiry() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        nft.setTokenExpiry(1, block.timestamp + 75);
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 75, "clamped to token expiry");
    }

    /// @notice T3/T8 — validUntil clamps to the STREAM end time.
    function test_t3_validUntilClampedToStreamEnd() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        uint256 start = block.timestamp - 1000;
        bytes32 streamId = stream.createStream(id, user, 0.001 ether, 10 ether, start, block.timestamp + 200);
        paymaster.setStream(id, user, streamId);
        createActivePolicy(user);
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 200, "clamped to stream end");
    }

    /// @notice T3 — the caller-supplied validUntil passes through
    ///         unchanged when it is BELOW every expiry (and below the
    ///         default 900s window).
    function test_t3_callerValidUntilPassesThroughWhenLowest() public {
        bytes32 id = createActivePolicy(user);
        uint48 anchor = uint48(block.timestamp + 100);
        (, uint256 vd) = validateAsEntryPoint(buildUserOpWithValidUntil(user, id, anchor), 0);
        assertEq(validUntilOf(vd), anchor, "caller anchor passes through");
    }

    /// @notice T3 — with NO expiry anywhere (policy/auth/token/stream
    ///         all unset), the caller anchor is the validUntil.
    function test_t3_allZeroExpiriesNoClamp() public {
        bytes32 id = createActivePolicy(user);
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 900, "default 900s window");
    }

    // ================= T5: paymasterData format + migration flag =================

    /// @notice T5 — the 116-byte format (policyId + validUntil) is
    ///         accepted and the caller anchor is honoured.
    function test_t5_116ByteFormatAccepted() public {
        bytes32 id = createActivePolicy(user);
        assertFalse(paymaster.legacyPaymasterDataAllowed(), "legacy flag defaults false (116-byte only)");
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 900);
    }

    /// @notice T5 — the legacy 84-byte format is accepted while the
    ///         migration flag is true, and its validUntil is computed
    ///         the old way (`block.timestamp + validityWindow`).
    function test_t5_legacyAcceptedWhileFlagTrue() public {
        // Explicit opt-in BEFORE binding freezes the setter: the
        // default is now false (SDK ships the 116-byte format).
        paymaster.setLegacyPaymasterDataAllowed(true);
        bytes32 id = createActivePolicy(user);
        (, uint256 vd) = validateAsEntryPoint(buildUserOpLegacy(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 900, "legacy anchor = now + window");
    }

    /// @notice T5 — after the owner flips the migration flag, legacy
    ///         ops are rejected with `InvalidPaymasterData`, while
    ///         116-byte ops keep working.
    function test_t5_legacyRejectedAfterFlagFlip() public {
        // Phase 8.5.10 (CH-44): the legacy-data flag is a frozen
        // control-plane setter once bound+funded, so flip it BEFORE
        // binding (same outcome: legacy ops rejected after the flip).
        paymaster.setLegacyPaymasterDataAllowed(false);
        assertFalse(paymaster.legacyPaymasterDataAllowed());
        bytes32 id = createActivePolicy(user);

        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(buildUserOpLegacy(user, id), 0);

        // The new format is unaffected by the flip.
        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 900);
    }

    /// @notice T5 — paymasterData of any length other than 84 (legacy,
    ///         flag-gated) or 116 (current) is rejected.
    function test_t5_wrongLengthsRejected() public {
        bytes32 id = createActivePolicy(user);
        bytes memory good = buildPaymasterAndData(id);
        assertEq(good.length, 116, "harness builds 116-byte data");

        // 100 bytes: neither format.
        PackedUserOperation memory op100 = _opWithPaymasterData(user, id, _truncate(good, 100));
        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(op100, 0);

        // 52 bytes: exactly the 20-byte paymaster + 32-byte policyId,
        // but missing the validUntil word.
        PackedUserOperation memory op52 = _opWithPaymasterData(user, id, _truncate(good, 52));
        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(op52, 0);

        // 117 bytes: one byte too many.
        bytes memory long = new bytes(117);
        for (uint256 i = 0; i < 116; i++) long[i] = good[i];
        PackedUserOperation memory op117 = _opWithPaymasterData(user, id, long);
        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(op117, 0);
    }

    /// @notice T5/DP-2 edge, DOCUMENTED not hidden: a far-future
    ///         caller anchor (now + 365 days, no expiries anywhere)
    ///         passes through unclamped — the paymaster never invents
    ///         a tighter bound than the expiries it knows. Enforcement
    ///         of such an anchor is the EntryPoint's AA32 check plus
    ///         inclusion-time re-validation; the clamp only ever LOWERS
    ///         validUntil, never raises it.
    function test_t5_farFutureValidUntilPassesThroughDocumented() public {
        bytes32 id = createActivePolicy(user);
        uint48 farFuture = uint48(block.timestamp + 365 days);
        (, uint256 vd) = validateAsEntryPoint(buildUserOpWithValidUntil(user, id, farFuture), 0);
        assertEq(validUntilOf(vd), farFuture, "far-future anchor passes through (DP-2 edge)");
    }

    // ================= T6: stored-epoch rollover =================

    /// @notice T6 — the WINDOW bucket at validation level: after one
    ///         spend the window is exhausted; a warp alone does NOT
    ///         reopen it (fail-closed); `rolloverWindow` does. The
    ///         defender's stored-epoch attempt/window ledgers are the
    ///         authority on the validation path (`_withinRateLimits`).
    function test_t6_windowBucketRolloverAtValidation() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.windowSeconds = 3600;
        p.maxTxPerWindow = 1;
        bytes32 id = createActivePolicyFrom(p, user);
        vm.prank(address(paymaster));
        registry.recordSpend(id, user, 0.01 ether);

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        // Warp alone: still rate-limited (fail-closed staleness).
        vm.warp(block.timestamp + 3600);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        // Rollover advances the stored window epoch: fresh window.
        registry.rolloverWindow(id);
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    /// @notice T6 — the defender ATTEMPT bucket follows the same
    ///         stored epoch: attempts recorded in the old window keep
    ///         blocking validation after a warp, until `rolloverWindow`.
    ///         A second rollover in the same window no-ops (monotone).
    function test_t6_attemptBucketFollowsStoredEpoch() public {
        defender.setMaxAttemptsPerWindow(1);
        SponsorshipPolicy memory p = defaultPolicy();
        p.windowSeconds = 3600;
        bytes32 id = createActivePolicyFrom(p, user);

        vm.prank(address(paymaster));
        defender.recordAttempt(id, user);

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        vm.warp(block.timestamp + 3600);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        registry.rolloverWindow(id);
        validateAsEntryPoint(buildUserOp(user, id), 0);
        registry.rolloverWindow(id); // no-op: still the same window
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    /// @notice T6 — `rollover()` is permissionless: anyone (not just
    ///         the owner/admin) may advance the stored day epoch, and
    ///         it can only move forward to the true current day.
    function test_t6_rolloverIsPermissionlessAndMonotone() public {
        vm.prank(attacker);
        registry.rollover();
        assertEq(registry.currentDay(), block.timestamp / 1 days);

        uint256 dayBefore = registry.currentDay();
        vm.warp(block.timestamp + 1 days);
        vm.prank(attacker);
        registry.rollover();
        assertGt(registry.currentDay(), dayBefore);
        assertEq(registry.currentDay(), block.timestamp / 1 days);

        // Rolling over again in the same day no-ops.
        vm.prank(attacker);
        registry.rollover();
        assertEq(registry.currentDay(), block.timestamp / 1 days);
    }

    // ================= T7: reservation expiry epoch =================

    /// @notice T7 — an op's OWN reservation is excluded from the quota
    ///         check while its hour epoch is live, so the op validates
    ///         even when the committed amount equals the whole daily
    ///         limit; a SECOND op (no reservation of its own) sees the
    ///         committed amount and is rejected — two reserved ops
    ///         cannot both validate against the same budget.
    function test_t7_twoReservedOpsCannotBothValidate() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST;
        p.perUserCap = WORST;
        bytes32 id = createActivePolicyFrom(p, user);

        bytes32 hash1 = keccak256("t7-op1");
        bytes32 hash2 = keccak256("t7-op2");
        reservation.reserve(hash1, id, user, WORST, bytes32(0), block.timestamp + 600);
        reservation.markValidated(hash1);

        // Op 1 (own reservation excluded): validates.
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        // Op 2 (no reservation; op 1's commitment counts against it):
        // rejected — the budget is already committed. (The per-user
        // quota check fires before the daily-spend check.)
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash2);
    }

    /// @notice T7 — R6 epoch semantics at validation level: after the
    ///         reservation's ABSOLUTE expiry passes but BEFORE the hour
    ///         rolls over, the own reservation is STILL excluded
    ///         (bounded fail-open, <= 1 x maxSpendPerTx — accepted by
    ///         the design); once the hour rolls over past the expiry
    ///         hour, the reservation counts in full (fail-closed) until
    ///         the monitor sweep (`releaseExpired`) frees it.
    function test_t7_reservationEpochStalenessAtValidation() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST;
        p.perUserCap = WORST;
        bytes32 id = createActivePolicyFrom(p, user);

        registry.rolloverHour(); // establish the true current hour
        bytes32 hash1 = keccak256("t7-epoch");
        reservation.reserve(hash1, id, user, WORST, bytes32(0), block.timestamp + 600);
        reservation.markValidated(hash1);

        // Absolute expiry passes, hour epoch not yet advanced: the own
        // reservation is still excluded — the op validates.
        vm.warp(block.timestamp + 601);
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        // The hour rolls over past the expiry hour: the reservation now
        // counts — the op is rejected until swept. (The per-user quota
        // check fires before the daily-spend check.)
        vm.warp(block.timestamp + 3600);
        registry.rolloverHour();
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        // The monitor sweep frees the aggregate: the op validates again.
        reservation.releaseExpired(hash1);
        assertEq(reservation.reservedFor(id, user), 0, "aggregate freed after sweep");
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);
    }

    // ================= T8: stream-accrual residue =================

    /// @notice T8 — stream accrual drift is EXACTLY rate x elapsed
    ///         time (no pause): the checkpoint materialises the same
    ///         value live accrual used to report, and the accrued amount
    ///         never exceeds the stream cap. Phase 8.4: the drift bound
    ///         is now about CHECKPOINTED accrual (validation reads the
    ///         stored value); uncheckpointed drift is invisible to
    ///         validation by design — see StreamCheckpoint.t.sol for the
    ///         stale-checkpoint bound (over-admission exactly 0).
    function test_t8_streamAccrualDriftBoundedByRateTimesWindow() public {
        bytes32 id = createActivePolicy(user);
        uint256 rate = 0.001 ether; // per second
        uint256 start = block.timestamp - 100;
        bytes32 streamId = stream.createStream(id, user, rate, 10 ether, start, block.timestamp + 1 days);
        // Accrued so far: 100s x 0.001 = 0.1 ether — invisible until checkpointed.
        assertEq(stream.accruedQuota(streamId), 0, "uncheckpointed: 0");
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "accrued at start");

        vm.warp(block.timestamp + 50);
        // Drift over the 50s window: exactly rate x 50 = 0.05 ether.
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.15 ether, "drift == rate x window");
        assertLe(stream.accruedQuota(streamId), 10 ether, "never above cap");
    }

    /// @notice T8 — two ops validated against the SAME stream snapshot
    ///         both settle; the stream is never over-drawn (its spent
    ///         equals its accrued amount), and the BASE ledger absorbs
    ///         the remainder — bounded by 1 x maxSpendPerTx.
    ///         Phase 8.4: the snapshot is now the CHECKPOINT, not live time.
    function test_t8_concurrentDrainBaseAbsorbsRemainderBounded() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = WORST;
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();

        // Accrued exactly 0.001 ether: less than two ops' settled
        // cost (2 x 0.00072), more than one op's.
        uint256 rate = 0.00001 ether; // per second
        uint256 start = block.timestamp - 100; // 100s x 0.00001 = 0.001 ether
        bytes32 streamId = stream.createStream(id, user, rate, 10 ether, start, block.timestamp + 1 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicyFrom(p, user);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.001 ether, "accrued before ops");

        // Both ops validate against the same snapshot (no settlement
        // between validations — the race).
        bytes32 hash1 = keccak256("t8-op1");
        bytes32 hash2 = keccak256("t8-op2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash2);

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, ACTUAL_GAS_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, ACTUAL_GAS_COST);

        // The stream was spent exactly to its accrued amount — never
        // over-drawn — and the base ledger absorbed the remainder.
        assertEq(stream.getStream(streamId).spent, 0.001 ether, "stream spent == accrued");
        uint256 baseSpent = registry.getUserSpent(id, user);
        assertEq(baseSpent, 2 * SETTLED_PER_OP - 0.001 ether, "base absorbs remainder");
        assertLe(baseSpent, WORST, "base remainder <= 1 x maxSpendPerTx");
        assertEq(baseSpent + stream.getStream(streamId).spent, 2 * SETTLED_PER_OP, "total reconciles");
    }

    /// @notice T8/R-1 — a stream cancelled between validation and
    ///         inclusion makes postOp REVERT (StreamDebitFailed): the
    ///         cancelled stream can never fall back to silent base
    ///         sponsorship, and the spend stays unrecorded in BOTH
    ///         ledgers (fail-loud).
    /// @notice T8 — FLIPPED by the D2-C overturn (Phase 8.5.59, gate
    ///         5): a stream cancelled between validation and postOp
    ///         now settles base-only, RECORDED — the fallback event
    ///         fires, `SpendSettled` records streamPortion 0 /
    ///         basePortion SETTLED_PER_OP (0.00087 ether), the
    ///         `settled` mark is set, and a retry is an idempotent
    ///         no-op. (Pre-D2-C the postOp was expected to revert
    ///         `StreamDebitFailed`.)
    function test_t8_cancelledStreamPostOpSettlesBaseOnly() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        bytes32 streamId = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp - 1000, block.timestamp + 1 days
        );
        paymaster.setStream(id, user, streamId);
        createActivePolicy(user);
        stream.checkpointStream(streamId); // op validates against real stream quota

        bytes32 hash1 = keccak256("t8-cancel");
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        stream.cancelStream(streamId);

        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamCancelledFallbackToBase(streamId, SETTLED_PER_OP);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            id, user, hash1, PostOpMode.opSucceeded, ACTUAL_GAS_COST, 0, SETTLED_PER_OP, 0.00065 ether
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "base ledger recorded the settled cost");
        assertEq(stream.getStream(streamId).spent, 870000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertTrue(paymaster.settled(hash1), "settled postOp marks settled");

        // EntryPoint retry is an idempotent no-op: no revert, no
        // second charge.
        postOpAsEntryPoint(PostOpMode.postOpReverted, ctx, ACTUAL_GAS_COST);
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "retry charges nothing");
        assertTrue(paymaster.settled(hash1), "retry leaves the settled mark");
    }

    // ================= T9: gas re-measurement =================

    /// @notice T9 — measured validation gas stays below the 300k
    ///         pmVerificationGas floor, and postOp gas stays below
    ///         the 650k pmPostOpGas floor. Measured with a low-level
    ///         call (pranked as the EntryPoint) so the number is the
    ///         gas the EntryPoint itself would pay.
    function test_t9_validationAndPostOpGasBelowFloors() public {
        bytes32 id = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, id);
        bytes32 hash1 = keccak256("t9-gas");

        vm.prank(address(entryPoint));
        uint256 g0 = gasleft();
        (bool ok,) = address(paymaster).call(
            abi.encodeCall(GasPassPaymaster.validatePaymasterUserOp, (op, hash1, 0))
        );
        uint256 validationGas = g0 - gasleft();
        assertTrue(ok, "validation call succeeds");
        assertLt(validationGas, 300_000, "validation gas below the 300k verification floor");
        emit log_named_uint("validation gas (T9)", validationGas);

        // PostOp gas: validate first for a real context, then measure.
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);
        vm.prank(address(entryPoint));
        g0 = gasleft();
        (ok,) = address(paymaster).call(
            abi.encodeCall(GasPassPaymaster.postOp, (PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST, 1 gwei))
        );
        uint256 postOpGas = g0 - gasleft();
        assertTrue(ok, "postOp call succeeds");
        assertLt(postOpGas, 500_000, "postOp gas below 500k (tighter than the 650k floor)");
        emit log_named_uint("postOp gas (T9)", postOpGas);
    }

    // ================= T11: N-op race =================

    /// @notice T11 — THREE ops validated against the SAME snapshot
    ///         (no settlement between validations) all pass, then all
    ///         settle: total settled EXCEEDS the daily limit — the race
    ///         is real (overshoot > 0) — but the overshoot is bounded
    ///         by (N-1) x maxSpendPerTx (design RISK-4).
    function test_t11_threeOpsSameSnapshotOvershootBounded() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = WORST;
        p.dailySpendLimit = 2 * SETTLED_PER_OP; // 0.00144: two ops fit, three do not
        p.perUserCap = 2 * SETTLED_PER_OP;
        bytes32 id = createActivePolicyFrom(p, user);

        // All three validate against the same snapshot.
        bytes32 h1 = keccak256("t11-1");
        bytes32 h2 = keccak256("t11-2");
        bytes32 h3 = keccak256("t11-3");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h2);
        (bytes memory ctx3,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h3);

        // All three settle.
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, ACTUAL_GAS_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, ACTUAL_GAS_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx3, ACTUAL_GAS_COST);

        uint256 spent = registry.getUserSpent(id, user);
        assertEq(spent, 3 * SETTLED_PER_OP, "three ops settled");
        uint256 limit = 2 * SETTLED_PER_OP;
        assertGt(spent, limit, "race overshoots the limit (real, not zero)");
        assertLe(spent - limit, 2 * WORST, "overshoot <= (N-1) x maxSpendPerTx");
    }

    /// @notice T11/R8 — WITH pre-validation reservation (the default
    ///         SDK path), the same three ops cannot overshoot: the
    ///         third reservation itself is refused (the budget is
    ///         already committed), the third op is rejected at
    ///         VALIDATION, and the two that settle never exceed the
    ///         limit. Overshoot is exactly 0.
    function test_t11_withPreReservationNoOvershoot() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = WORST;
        p.dailySpendLimit = 2 * WORST;
        p.perUserCap = 2 * WORST;
        bytes32 id = createActivePolicyFrom(p, user);

        bytes32 h1 = keccak256("t11r-1");
        bytes32 h2 = keccak256("t11r-2");
        bytes32 h3 = keccak256("t11r-3");

        // SDK path: reserve before submit, markValidated after simulation.
        reservation.reserve(h1, id, user, WORST, bytes32(0), block.timestamp + 600);
        reservation.markValidated(h1);
        reservation.reserve(h2, id, user, WORST, bytes32(0), block.timestamp + 600);
        reservation.markValidated(h2);

        // The third reservation is refused: nothing is left to commit.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, WORST, 0
            )
        );
        reservation.reserve(h3, id, user, WORST, bytes32(0), block.timestamp + 600);

        // The two reserved ops validate; the third is rejected at
        // validation (its budget is committed to the first two).
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h2);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, h3);

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, ACTUAL_GAS_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, ACTUAL_GAS_COST);

        uint256 spent = registry.getUserSpent(id, user);
        assertEq(spent, 2 * SETTLED_PER_OP, "two ops settled");
        assertLe(spent, 2 * WORST, "no overshoot with pre-reservation");
    }

    // ================= T12: tx.gasprice independence =================

    /// @notice T12 — the SAME UserOp validates to IDENTICAL
    ///         validationData at tx.gasprice 1 gwei and 100 gwei:
    ///         validation never depends on `tx.gasprice` (it is read
    ///         only by the advisory `evaluateSponsorship` path).
    function test_t12_validationIdenticalAcrossGasPrice() public {
        bytes32 id = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, id);

        vm.txGasPrice(1 gwei);
        (, uint256 vdLow) = validateAsEntryPoint(op, 0);
        vm.txGasPrice(100 gwei);
        (, uint256 vdHigh) = validateAsEntryPoint(op, 0);

        assertEq(vdHigh, vdLow, "validationData must not depend on tx.gasprice");
    }

    // ================= R9: postOp revocation detection =================

    /// @notice R9 — authorization revoked between validation and
    ///         inclusion: postOp still SETTLES (never skips
    ///         `recordSpend`) AND emits `SpendSettledAfterRevoke`
    ///         with reason "authorization revoked" (detection only).
    function test_r9_postOpDetectsRevocationAndStillSettles() public {
        bytes32 id = createActivePolicy(user);
        bytes32 hash1 = keccak256("r9-revoke");
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        registry.revokeAuthorization(id, user);

        vm.recordLogs();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "settlement NOT skipped");

        // Find the SpendSettledAfterRevoke log (selector + indexed
        // policyId/user/userOpHash, reason in data).
        bytes32 selector = keccak256("SpendSettledAfterRevoke(bytes32,address,bytes32,string)");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found = _findRevokeLog(logs, selector, id, user, hash1, "authorization revoked");
        assertTrue(found, "SpendSettledAfterRevoke emitted with the right reason");
    }

    /// @notice R9 — no revocation: postOp settles and emits NO
    ///         `SpendSettledAfterRevoke` event.
    function test_r9_noEventWhenNothingRevoked() public {
        bytes32 id = createActivePolicy(user);
        bytes32 hash1 = keccak256("r9-clean");
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        vm.recordLogs();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "settled");

        bytes32 selector = keccak256("SpendSettledAfterRevoke(bytes32,address,bytes32,string)");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertFalse(_findRevokeLog(logs, selector, id, user, hash1, ""), "no revoke event when clean");
    }

    /// @notice R9 — policy REVOKED between validation and inclusion:
    ///         postOp still settles, event reason "policy inactive".
    function test_r9_postOpDetectsPolicyRevoke() public {
        bytes32 id = createActivePolicy(user);
        bytes32 hash1 = keccak256("r9-policy");
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);

        registry.revokePolicy(id);

        vm.recordLogs();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "settlement NOT skipped");

        bytes32 selector = keccak256("SpendSettledAfterRevoke(bytes32,address,bytes32,string)");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(_findRevokeLog(logs, selector, id, user, hash1, "policy inactive"), "policy-inactive event");
    }

    /// @dev Scan recorded logs for a SpendSettledAfterRevoke event with
    ///      the given indexed fields and (when non-empty) reason string.
    ///      The event's indexed topics are (policyId, user, userOpHash);
    ///      the reason is abi-encoded in the log data.
    function _findRevokeLog(
        Vm.Log[] memory logs,
        bytes32 selector,
        bytes32 policyId,
        address user_,
        bytes32 userOpHash,
        string memory reason
    ) internal pure returns (bool) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics.length != 4) continue;
            if (logs[i].topics[0] != selector) continue;
            if (logs[i].topics[1] != policyId) continue;
            if (logs[i].topics[2] != bytes32(uint256(uint160(user_)))) continue;
            if (logs[i].topics[3] != userOpHash) continue;
            if (bytes(reason).length == 0) return true;
            string memory logged = abi.decode(logs[i].data, (string));
            if (keccak256(bytes(logged)) == keccak256(bytes(reason))) return true;
        }
        return false;
    }
}
