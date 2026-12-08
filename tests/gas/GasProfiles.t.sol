// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title GasProfiles — Finding 2 (Phase 7): realistic gas profiles
/// @notice The old test harness declared pmVerificationGasLimit /
///         pmPostOpGasLimit = 50k/50k. Real validation needs >100k gas
///         (100k reverts AA33 with an empty inner revert) and real
///         postOp needs >200k (200k runs but settles nothing). Measured
///         locally on 2026-12-07 (cold path — first op in a fresh test
///         state, the conservative upper bound; see docs/GAS_REPORT.md
///         for the full table and method):
///           validatePaymasterUserOp: base-only 155,519; with-stream
///             188,013; worst path (entitlement + stream + 2-call batch)
///             213,558.
///           postOp: base-only 360,241; with-stream 346,583; opReverted
///             360,254; worst path (entitlement + stream split +
///             defender reporting) 426,181.
///         The harness now declares the working local values 300k/650k,
///         which are exactly the paymaster's VALIDATION_GAS_FLOOR /
///         POST_OP_GAS_FLOOR. These tests PIN the profiles: every
///         measured path must fit inside its declared limit with
///         headroom, and must EXCEED the old 50k (and the 150k/250k
///         initial targets) — so a future code change that pushes a
///         path past its floor fails loudly here instead of silently
///         passing with an unrealistic declaration. Gas is measured
///         with gasleft() around the pranked EntryPoint call, i.e.
///         the paymaster function's own execution cost as the
///         EntryPoint would see it (plus ~2.6k CALL overhead, which
///         only makes the bound more conservative).
contract GasProfilesTest is GasPassHarness {
    bytes32 policyId;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // `_makeStream` is cancelled immediately, so the fixture stays base-only;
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

    /// @dev Link + fund a stream (0.001 ether/s, cap 10 ether).
    function _makeStream() internal returns (bytes32 streamId) {
        // Phase 8.5.10 (CH-44): reuse a live link created by an
        // earlier call in this test (linking a second live stream is
        // frozen once bound+funded); a fresh stream is created +
        // linked only when the current link is zero or cancelled
        // (the legitimate recovery path — setUp's pre-link is
        // cancelled, so the first call always creates fresh).
        streamId = paymaster.streamOf(policyId, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
    }

    /// @dev Measure validatePaymasterUserOp gas for `op` (pranked as EntryPoint).
    function _measureValidate(PackedUserOperation memory op, bytes32 userOpHash)
        internal
        returns (uint256 gasUsed, bytes memory context)
    {
        return _measureValidateOn(paymaster, op, userOpHash);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1).
    function _measureValidateOn(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 userOpHash)
        internal
        returns (uint256 gasUsed, bytes memory context)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        (context,) = pm.validatePaymasterUserOp(op, userOpHash, 0);
        gasUsed = g0 - gasleft();
    }

    /// @dev Measure postOp gas for a validated context.
    function _measurePostOp(bytes memory context, uint256 actualGasCost) internal returns (uint256 gasUsed) {
        return _measurePostOpOn(paymaster, context, actualGasCost);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1).
    function _measurePostOpOn(GasPassPaymaster pm, bytes memory context, uint256 actualGasCost)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        pm.postOp(PostOpMode.opSucceeded, context, actualGasCost, 1 gwei);
        gasUsed = g0 - gasleft();
    }

    // ================= validatePaymasterUserOp =================

    function test_gas_validate_baseOnly_fitsDeclaredLimit() public {
        (uint256 gasUsed,) = _measureValidate(buildUserOp(user, policyId), keccak256("g-v-base"));
        emit log_named_uint("validate base-only gas", gasUsed);
        assertGt(gasUsed, 100_000, "real validation needs >100k gas (Finding 2)");
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k declared limit");
    }

    function test_gas_validate_withStream_fitsDeclaredLimit() public {
        _makeStream();
        vm.warp(block.timestamp + 3600);
        (uint256 gasUsed,) = _measureValidate(buildUserOp(user, policyId), keccak256("g-v-stream"));
        emit log_named_uint("validate with-stream gas", gasUsed);
        assertGt(gasUsed, 150_000, "validation with a stream exceeds the 150k target (Finding 2)");
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k declared limit");
    }

    function test_gas_validate_worstPath_fitsDeclaredLimit() public {
        // Worst realistic path: entitlement NFT (balanceOf + tokenExpiry)
        // + linked stream (3 controller reads) + 2-call batch allowlist.
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded).
        (GasPassPaymaster pm2, bytes32 id,) =
            createActivePolicyFromOnFreshPaymasterWithStream(p, user);
        nft.mintEntitlement(user, 1, 1);
        vm.warp(block.timestamp + 3600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 gasUsed,) = _measureValidateOn(pm2, op, keccak256("g-v-worst"));
        emit log_named_uint("validate worst-path gas", gasUsed);
        assertGt(gasUsed, 150_000, "worst-path validation exceeds the 150k target (Finding 2)");
        assertLt(gasUsed, paymaster.VALIDATION_GAS_FLOOR(), "must fit the 300k declared limit");
    }

    // ================= postOp =================

    function test_gas_postOp_baseOnly_fitsDeclaredLimit() public {
        (, bytes memory ctx) = _measureValidate(buildUserOp(user, policyId), keccak256("g-p-base"));
        uint256 gasUsed = _measurePostOp(ctx, 0.001 ether);
        emit log_named_uint("postOp base-only gas", gasUsed);
        assertGt(gasUsed, 250_000, "real postOp needs >250k gas (Finding 2)");
        assertLt(gasUsed, paymaster.POST_OP_GAS_FLOOR(), "must fit the 650k declared limit");
    }

    function test_gas_postOp_withStream_fitsDeclaredLimit() public {
        _makeStream();
        vm.warp(block.timestamp + 3600);
        (, bytes memory ctx) = _measureValidate(buildUserOp(user, policyId), keccak256("g-p-stream"));
        uint256 gasUsed = _measurePostOp(ctx, 0.001 ether);
        emit log_named_uint("postOp with-stream gas", gasUsed);
        assertGt(gasUsed, 250_000, "real postOp needs >250k gas (Finding 2)");
        assertLt(gasUsed, paymaster.POST_OP_GAS_FLOOR(), "must fit the 650k declared limit");
    }

    function test_gas_postOp_worstPath_fitsDeclaredLimit() public {
        // Worst realistic path: entitlement policy + stream split
        // (stream absorbs part, base the rest) + defender reporting.
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded).
        (GasPassPaymaster pm2, bytes32 id,) =
            createActivePolicyFromOnFreshPaymasterWithStream(p, user);
        nft.mintEntitlement(user, 1, 1);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only
        (, bytes memory ctx) = _measureValidateOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), keccak256("g-p-worst"));
        uint256 gasUsed = _measurePostOpOn(pm2, ctx, 0.05 ether);
        emit log_named_uint("postOp worst-path gas", gasUsed);
        assertGt(gasUsed, 250_000, "worst-path postOp exceeds the 250k target (Finding 2)");
        assertLt(gasUsed, paymaster.POST_OP_GAS_FLOOR(), "must fit the 650k declared limit");
    }

    function test_gas_postOp_opReverted_fitsDeclaredLimit() public {
        (, bytes memory ctx) = _measureValidate(buildUserOp(user, policyId), keccak256("g-p-rev"));
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        paymaster.postOp(PostOpMode.opReverted, ctx, 0.001 ether, 1 gwei);
        uint256 gasUsed = g0 - gasleft();
        emit log_named_uint("postOp opReverted gas", gasUsed);
        assertLt(gasUsed, paymaster.POST_OP_GAS_FLOOR(), "must fit the 650k declared limit");
    }

    // ================= the 300k/650k profile, end to end =================

    /// @notice The harness's declared profile (300k verification /
    ///         650k postOp) validates AND settles — the profile the
    ///         whole suite now runs under. The old 50k/50k profile is
    ///         rejected at validation (see RemediationPostOpGasTest).
    function test_gas_harnessProfileValidatesAndSettles() public {
        assertEq(HARNESS_PM_VERIFICATION_GAS, 300_000, "harness declares 300k verification");
        assertEq(HARNESS_PM_POST_OP_GAS, 650_000, "harness declares 650k postOp");
        assertEq(HARNESS_PM_VERIFICATION_GAS, paymaster.VALIDATION_GAS_FLOOR(), "matches the floor");
        assertEq(HARNESS_PM_POST_OP_GAS, paymaster.POST_OP_GAS_FLOOR(), "matches the floor");
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether, "settled with reserve");
    }
}
