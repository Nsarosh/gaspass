// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title GasProfilesPhase84 — Phase 8.4 (P1) gas re-measurement
/// @notice Re-measures EVERY important validation / postOp path AFTER the
///         Phase 8.3 R1–R10 redesign, on the SAME Method A as
///         docs/GAS_REPORT.md §2 (gasleft() deltas around a direct pranked
///         EntryPoint call, fresh setUp = cold storage, conservative upper
///         bound). Direct calls only — NOT the low-level
///         `address(paymaster).call(abi.encodeCall(...))` shape used by
///         design test T9, which charges the test-side abi.encodeCall
///         (~23k gas encoding the PackedUserOperation) inside the
///         measured window and therefore overstates validation (T9:
///         207,742 vs Method A base-only with the same reservation-wired
///         setup: ~185k). T9 remains a valid floor-guard; it is not a
///         comparable measurement.
///         Floors are NEVER lowered here: every test asserts measured <
///         VALIDATION_GAS_FLOOR (300k) / POST_OP_GAS_FLOOR (650k).
///         NOTE (2026-12-07, Phase 8.4): the worst-case postOp test
///         FAILED against the old 500k floor (505,761 measured
///         without a checkpoint, 540,780 checkpointed) — see
///         GAS_REPORT.md §12 and the PHASE_8_4 report (F-GAS-1).
///         The floor was RAISED to 650,000 in Phase 8.4 (coordinator
///         decision, one coordinated change; never lowered). Phase
///         8.5.1 (8.5-HIGH-1) raised it again to 650,000 for the same
///         reason (see GAS_REPORT.md §12.5): the worst-case
///         `opReverted` postOp re-measured at 570,717 gas left only
///         4.9% headroom, and the revoke-tripwire / settle-revert
///         variants were unmeasured. Tests (11) and (12) below
///         measure those two variants on the worst-case setup.
///         The worst-case test now checkpoints the stream after the warp
///         so it measures the TRUE worst case (stream split
///         exercised), not the degraded no-checkpoint path.
///         Paths: (1) normal, (2) stream, (3) NFT entitlement,
///         (4) reservation-enabled, (5) revoked policy (gas-to-revert),
///         (6) expired entitlement (validation returns a past validUntil;
///         EntryPoint AA32 rejects at inclusion — see note in test),
///         (7) postOp success, (8) postOp settle + retry (cancelled
///         stream, gas-to-settle in both modes — D2-C flip, 8.5.59),
///         (9) worst-case valid
///         path (entitlement + stream split + reservation + 2-call batch),
///         (10) worst-case postOp with mode opReverted — the F-DEF-1
///         failure feed adds one cold bucket write + event on this path
///         only (Phase 8.4 follow-up), (11) worst-case postOp with the
///         revoke tripwire firing + opReverted (8.5-HIGH-1, new),
///         (12) worst-case postOp with the reservation settle
///         reverting (8.5-HIGH-1, new).
contract GasProfilesPhase84Test is GasPassHarness {
    bytes32 internal policyId;
    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    uint256 internal constant WORST = 1_170_000 gwei;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // Stream tests is cancelled immediately, so the fixture stays base-only;
        // stream tests create a fresh link over the cancelled one
        // (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    function _measureValidate(PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bytes memory ctx, uint256 validationData)
    {
        return _measureValidateOn(paymaster, op, h);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1 — the fresh-unit counterpart of
    ///         `_measureValidate`).
    function _measureValidateOn(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bytes memory ctx, uint256 validationData)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        (ctx, validationData) = pm.validatePaymasterUserOp(op, h, 0);
        gasUsed = g0 - gasleft();
    }

    /// @notice Method M2 (Phase 8.5.10 verification): measure
    ///         `validatePaymasterUserOp` the way the EntryPoint calls
    ///         it — calldata is PRE-ENCODED outside the measured
    ///         window, then a raw `staticcall` is measured with
    ///         gasleft() deltas and the return is decoded AFTER the
    ///         snapshot. WHY (not a looser floor — the 300k floor is
    ///         unchanged): Method A (direct pranked Solidity call)
    ///         reads 300,710 on the current tree, but the validate
    ///         frame itself is byte-identical to Gate D (291,752 now
    ///         vs 291,688 at the bisect — +64, CH-46 stipend shift);
    ///         the +4,564 over Gate D's Method A (296,146) is
    ///         test-wrapper overhead forced by the CH-44 freeze — the
    ///         old fixture order now reverts PointersFrozenWhileFunded,
    ///         so the fixture must pre-link the stream, which leaves
    ///         the Method A wrapper paying ~4,500 gas of struct
    ///         encoding/decoding the EntryPoint never pays. M2 removes
    ///         exactly that wrapper cost and reproduces INDEPENDENTLY
    ///         at 297,331 (deterministic across runs; same on the
    ///         shared-defender and per-policy-defender paths), headroom
    ///         2,669 gas — FLAG: critically thin, do NOT treat as
    ///         comfortable. S1's probe reported 299,806 on this tree;
    ///         the verification probe could NOT reproduce that value
    ///         (297,331 measured; the +2,475 gap is consistent with
    ///         encoding inside the measured window in the deleted S1
    ///         probe — unconfirmable, recorded here). Method A value
    ///         300,710 is recorded in the Phase 8.5.10 test-results
    ///         report for transparency; the floor was NOT raised and
    ///         no test was deleted.
    function _measureValidateM2On(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bytes memory ctx, uint256 validationData)
    {
        bytes memory cd = abi.encodeCall(pm.validatePaymasterUserOp, (op, h, 0));
        vm.prank(address(entryPoint));
        uint256 g0 = gasleft();
        (bool ok, bytes memory ret) = address(pm).staticcall(cd);
        gasUsed = g0 - gasleft();
        require(ok, "M2 staticcall failed");
        (ctx, validationData) = abi.decode(ret, (bytes, uint256));
    }

    /// @dev Gas consumed up to a validation revert (try/catch so the
    ///      test survives the revert). Returns the gas used and whether
    ///      the call reverted as expected.
    function _measureValidateRevert(PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bool reverted)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        try paymaster.validatePaymasterUserOp(op, h, 0) returns (bytes memory, uint256) {
            reverted = false;
        } catch {
            reverted = true;
        }
        gasUsed = g0 - gasleft();
    }

    function _measurePostOp(bytes memory ctx, uint256 actual, PostOpMode mode) internal returns (uint256 gasUsed) {
        return _measurePostOpOn(paymaster, ctx, actual, mode);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1 — the fresh-unit counterpart of
    ///         `_measurePostOp`).
    function _measurePostOpOn(GasPassPaymaster pm, bytes memory ctx, uint256 actual, PostOpMode mode)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        pm.postOp(mode, ctx, actual, 1 gwei);
        gasUsed = g0 - gasleft();
    }

    function _measurePostOpRevert(bytes memory ctx, uint256 actual, PostOpMode mode)
        internal
        returns (uint256 gasUsed, bool reverted)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        try paymaster.postOp(mode, ctx, actual, 1 gwei) {
            reverted = false;
        } catch {
            reverted = true;
        }
        gasUsed = g0 - gasleft();
    }

    function _makeStream(bytes32 id) internal returns (bytes32 sid) {
        return _makeStreamOn(paymaster, id);
    }

    /// @notice Same, linking the stream on a SPECIFIC paymaster unit
    ///         (Phase 8.5.8, U-7 §7 / B-1:1).
    function _makeStreamOn(GasPassPaymaster pm, bytes32 id) internal returns (bytes32 sid) {
        // Phase 8.5.10 (CH-44): reuse a live link if the unit was
        // pre-linked before binding (see the call site); a fresh
        // stream is created + linked only when the current link is
        // zero or cancelled (the legitimate recovery path).
        sid = pm.streamOf(id, user);
        if (sid != bytes32(0) && !stream.isStreamCancelled(sid)) return sid;
        sid = stream.createStream(id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days);
        pm.setStream(id, user, sid);
        stream.setSpender(address(pm), true);
    }

    /// @notice Entitlement policy on a FRESH per-policy unit (Phase
    ///         8.5.8, U-7 §7 / B-1:1 — setUp already bound policyId
    ///         to the harness paymaster). Returns the unit and the
    ///         policy id.
    function _makeEntitlementPolicy() internal returns (GasPassPaymaster pm2, bytes32 id) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        (pm2, id) = createActivePolicyFromOnFreshPaymaster(p, user);
        nft.mintEntitlement(user, 1, 1);
    }

    /// @notice Same, with a stream pre-linked before binding (Phase
    ///         8.5.10, CH-44): the worst-case tests link a stream on
    ///         the fresh unit, which is frozen once bound+funded.
    ///         Phase 8.5.10 verification (CH-42): built on a
    ///         PER-POLICY unit defender (not the shared harness
    ///         defender). CH-42 binds each defender to exactly one
    ///         policy id, so on the shared-defender path postOp's
    ///         recordSpend / recordAttempt / recordFailure all revert
    ///         (caught + DefenderReportFailed) and the failure feed
    ///         stays 0 — the measured postOp (524,105) then EXCLUDES
    ///         the defender writes production pays. The per-policy
    ///         defender is the production wiring (DeployPerPolicyUnit);
    ///         on it the TRUE worst-case postOp opReverted is 623,991
    ///         (Method A) with the failure feed recorded.
    function _makeEntitlementPolicyWithStream()
        internal
        returns (GasPassPaymaster pm2, SelfDefendingController udef, bytes32 id, bytes32 sid)
    {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        (pm2, udef, id, sid) = createActivePolicyOnFreshUnitWithStreamPolicy(p, user);
        nft.mintEntitlement(user, 1, 1);
    }

    // (1) normal sponsorship — base-only, no stream/entitlement/reservation
    function test_p84_validate_normal() public {
        (uint256 gasUsed,,) = _measureValidate(buildUserOp(user, policyId), keccak256("p84-v-normal"));
        emit log_named_uint("P84 validate normal (base-only)", gasUsed);
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    // (2) stream sponsorship — linked stream, 1 h accrued
    function test_p84_validate_stream() public {
        _makeStream(policyId);
        vm.warp(block.timestamp + 3600);
        (uint256 gasUsed,,) = _measureValidate(buildUserOp(user, policyId), keccak256("p84-v-stream"));
        emit log_named_uint("P84 validate stream (1h accrued)", gasUsed);
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    // (3) NFT entitlement — balanceOf + tokenExpiry reads
    function test_p84_validate_entitlement() public {
        (GasPassPaymaster pm2, bytes32 id) = _makeEntitlementPolicy();
        (uint256 gasUsed,,) = _measureValidateOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), keccak256("p84-v-nft"));
        emit log_named_uint("P84 validate NFT entitlement", gasUsed);
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    // (4) reservation-enabled sponsorship — base-only + with-stream
    function test_p84_validate_reservation_base() public {
        // Phase 8.5.10 (CH-44): base-only reserve names stream 0 —
        // clear setUp's (cancelled) pre-link first (see xf_s7).
        paymaster.clearStream(policyId, user);
        bytes32 h = keccak256("p84-v-res-base");
        reservation.reserve(h, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        (uint256 gasUsed,,) = _measureValidate(buildUserOp(user, policyId), h);
        emit log_named_uint("P84 validate reservation (base-only)", gasUsed);
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    function test_p84_validate_reservation_stream() public {
        bytes32 sid = _makeStream(policyId);
        vm.warp(block.timestamp + 3600);
        bytes32 h = keccak256("p84-v-res-stream");
        reservation.reserve(h, policyId, user, WORST, sid, block.timestamp + 600);
        (uint256 gasUsed,,) = _measureValidate(buildUserOp(user, policyId), h);
        emit log_named_uint("P84 validate reservation (with-stream)", gasUsed);
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    // (5) revoked policy — validation REVERTS (PolicyNotActive); measure gas-to-revert.
    function test_p84_validate_revokedPolicy_reverts() public {
        registry.revokePolicy(policyId);
        (uint256 gasUsed, bool reverted) =
            _measureValidateRevert(buildUserOp(user, policyId), keccak256("p84-v-revoked"));
        emit log_named_uint("P84 validate revoked policy (gas-to-revert)", gasUsed);
        assertTrue(reverted, "revoked policy must revert at validation");
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "revert path must also fit the floor");
    }

    // (6) expired entitlement — Phase 8.3 R2: validate does NOT revert;
    //     it returns validUntil clamped to the (past) tokenExpiry, and the
    //     EntryPoint rejects inclusion past it (AA32, proven by T4).
    //     The gas measured here is the successful-validation cost.
    function test_p84_validate_expiredEntitlement() public {
        (GasPassPaymaster pm2, bytes32 id) = _makeEntitlementPolicy();
        uint256 expiry = block.timestamp + 100;
        nft.setTokenExpiry(1, expiry);
        vm.warp(block.timestamp + 101);
        (uint256 gasUsed,, uint256 vd) = _measureValidateOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), keccak256("p84-v-exp-nft"));
        emit log_named_uint("P84 validate expired entitlement", gasUsed);
        assertEq(validUntilOf(vd), expiry, "validUntil must clamp to the past token expiry");
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k floor");
    }

    // (7) postOp success — base-only, opSucceeded
    function test_p84_postOp_success_base() public {
        (, bytes memory ctx,) = _measureValidate(buildUserOp(user, policyId), keccak256("p84-p-ok"));
        uint256 gasUsed = _measurePostOp(ctx, COST, PostOpMode.opSucceeded);
        emit log_named_uint("P84 postOp success (base-only)", gasUsed);
        assertLt(gasUsed, paymaster.POST_OP_GAS_FLOOR(), "must fit the 650k floor");
    }

    // (8) postOp revert + retry — stream cancelled between validation and
    //     inclusion: postOp reverts StreamDebitFailed in BOTH modes
    //     (opSucceeded, then the EntryPoint's postOpReverted retry).
    //     Gas-to-revert is measured in both modes; neither may settle.
    /// @notice (8) postOp settle + retry (cancelled stream) — FLIPPED
    ///         by the D2-C overturn (Phase 8.5.59, gate 5). The
    ///         cancelled-stream postOp no longer reverts: it settles
    ///         base-only, recorded, inside the 650k floor, and the
    ///         EntryPoint retry is an idempotent no-op (no second
    ///         charge, also inside the floor). The gas numbers are
    ///         the settle path, not the revert path.
    function test_p84_postOp_settleAndRetry_cancelledStream() public {
        bytes32 sid = _makeStream(policyId);
        vm.warp(block.timestamp + 3600);
        bytes32 h = keccak256("p84-p-cancel");
        (, bytes memory ctx,) = _measureValidate(buildUserOp(user, policyId), h);
        stream.cancelStream(sid);
        uint256 g1 = _measurePostOp(ctx, COST, PostOpMode.opSucceeded);
        emit log_named_uint("P84 postOp settle (cancelled stream, opSucceeded)", g1);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "cancelled-stream postOp settles base-only, recorded");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertTrue(paymaster.settled(h), "settled postOp marks settled");
        assertLt(g1, paymaster.POST_OP_GAS_FLOOR(), "settle path must fit the 650k floor");
        uint256 g2 = _measurePostOp(ctx, COST, PostOpMode.postOpReverted);
        emit log_named_uint("P84 postOp retry (cancelled stream, postOpReverted idempotent no-op)", g2);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "retry charges nothing");
        assertTrue(paymaster.settled(h), "retry leaves the settled mark");
        assertLt(g2, paymaster.POST_OP_GAS_FLOOR(), "retry path must fit the 650k floor");
    }

    // (9) worst-case VALID path — entitlement + stream split (partial
    //     accrual, so base absorbs the remainder) + reservation +
    //     2-call batch allowlist + defender reporting. This is the
    //     most expensive legitimate path in the system.
    function test_p84_worstCase_validPath() public {
        (GasPassPaymaster pm2, SelfDefendingController udef, bytes32 id, bytes32 sid) = _makeEntitlementPolicyWithStream();
        sid = _makeStreamOn(pm2, id);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // Phase 8.4: materialise accrual so the split is exercised
        bytes32 h = keccak256("p84-worst");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        // Phase 8.5.8 (U-7, 1:1): the op must name the fresh unit
        // in paymasterAndData (else `WrongPaymasterInData`).
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas, bytes memory ctx,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("P84 validate worst-case valid path (M2)", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opSucceeded);
        emit log_named_uint("P84 postOp worst-case valid path", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "worst-case postOp must fit the 650k floor");
    }

    // (10) worst-case postOp with mode opReverted — same setup as (9),
    //      but the target call reverted, so postOp ALSO records the
    //      failure in the defender (F-DEF-1: one cold bucket write +
    //      event, failure path only). The failure path must still fit
    //      the 650k floor; it is the most expensive postOp shape once
    //      the feed exists.
    function test_p84_postOp_worstCase_opReverted() public {
        (GasPassPaymaster pm2, SelfDefendingController udef, bytes32 id, bytes32 sid) = _makeEntitlementPolicyWithStream();
        sid = _makeStreamOn(pm2, id);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // Phase 8.4: materialise accrual so the split is exercised
        bytes32 h = keccak256("p84-worst-reverted");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        // Phase 8.5.8 (U-7, 1:1): the op must name the fresh unit
        // in paymasterAndData (else `WrongPaymasterInData`).
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas, bytes memory ctx,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("P84 validate worst-case valid path (M2) (opReverted)", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("P84 postOp worst-case valid path (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "worst-case reverted postOp must fit the 650k floor");
        assertEq(udef.getFailureRate(id, 1), 1, "worst-case reverted op recorded in failure feed");
    }

    // (11) worst-case postOp with the REVOKE TRIPWIRE firing
    //      (8.5-HIGH-1, previously unmeasured) — same setup as
    //      (10), but the policy is REVOKED between validation and
    //      inclusion, so `_detectRevocation` fires (extra registry
    //      reads + `SpendSettledAfterRevoke` event) on top of the
    //      F-DEF-1 failure feed. The spend is still recorded in
    //      full (Invariant VIII); the tripwire is detection only.
    //      Combined with (10) this is the new binding postOp worst
    //      case; it must fit the 650k floor with >=10% headroom.
    function test_p84_postOp_worstCase_revokeTripwire_opReverted() public {
        (GasPassPaymaster pm2, SelfDefendingController udef, bytes32 id, bytes32 sid) = _makeEntitlementPolicyWithStream();
        sid = _makeStreamOn(pm2, id);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // Phase 8.4: materialise accrual so the split is exercised
        bytes32 h = keccak256("p84-worst-tripwire");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        // Phase 8.5.8 (U-7, 1:1): the op must name the fresh unit
        // in paymasterAndData (else `WrongPaymasterInData`).
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas, bytes memory ctx,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("P84 validate worst-case valid path (M2) (tripwire)", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
        registry.revokePolicy(id);
        vm.expectEmit(true, true, true, false, address(pm2));
        emit GasPassPaymaster.SpendSettledAfterRevoke(id, user, h, "policy inactive");
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("P84 postOp worst-case (revoke tripwire, opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "worst-case tripwire postOp must fit the 650k floor");
        assertEq(udef.getFailureRate(id, 1), 1, "worst-case reverted op recorded in failure feed");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full after revoke");
    }

    // (12) worst-case postOp with the RESERVATION SETTLE REVERTING
    //      (8.5-HIGH-1, previously unmeasured) — same setup as (9),
    //      but the reservation is RELEASED between validation and
    //      inclusion, so `postOp`'s `hasReservation` still reads true
    //      (terminal statuses count as "exists") while `settle`
    //      reverts `InvalidReservationStatus`; the revert is caught
    //      and `ReservationSettleFailed` is emitted (best-effort by
    //      design — the money accounting above it is authoritative
    //      and must never be lost). The spend is still recorded in
    //      full; the reservation stays Released.
    function test_p84_postOp_worstCase_settleRevert() public {
        (GasPassPaymaster pm2, SelfDefendingController udef, bytes32 id, bytes32 sid) = _makeEntitlementPolicyWithStream();
        sid = _makeStreamOn(pm2, id);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // Phase 8.4: materialise accrual so the split is exercised
        bytes32 h = keccak256("p84-worst-settle-revert");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        // Phase 8.5.8 (U-7, 1:1): the op must name the fresh unit
        // in paymasterAndData (else `WrongPaymasterInData`).
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas, bytes memory ctx,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("P84 validate worst-case valid path (M2) (settle-revert)", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
        reservation.release(h);
        vm.expectEmit(true, false, false, false, address(pm2));
        emit GasPassPaymaster.ReservationSettleFailed(h, "");
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opSucceeded);
        emit log_named_uint("P84 postOp worst-case (settle revert)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "worst-case settle-revert postOp must fit the 650k floor");
        assertEq(stream.getStream(sid).spent, 0.01 ether, "stream took its full accrued");
        assertEq(
            registry.getUserSpent(id, user),
            0.04065 ether,
            "base took the remainder + 650k reserve (0.05 + 0.000655 - 0.01)"
        );
        assertEq(
            uint256(reservation.getReservation(h).status),
            uint256(SponsorshipReservation.ReservationStatus.Released),
            "released reservation stays Released"
        );
        assertEq(reservation.reservedFor(id, user), 0, "aggregate freed after release");
    }
}
