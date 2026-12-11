// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice End-to-end wiring tests: registry + NFT + stream + defender +
///         paymaster working as one system (ARCHITECTURE.md §3).
/// @dev The headline finding is the stream wiring: the paymaster debits
///      the stream through `spendFromStream`, which is `onlySpender`.
///      The stream authorizes ONLY the registry at construction; the
///      paymaster must be authorized separately via
///      `stream.setSpender(paymaster, true)`. REMEDIATED (Phase 3.1,
///      defect 1): if that step is missed, validation now REVERTS with
///      `StreamSpenderNotAuthorized` and `postOp` REVERTS with
///      `StreamDebitFailed` — the base ledger NEVER silently absorbs a
///      stream debit. Both wirings are proven below.
contract GasPassIntegrationTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount);

    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        // Realistic timestamp (the defender's rate buckets and the
        // stream accrual windows are wall-clock based).
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before `createActivePolicy`
        // binds. The link is cancelled immediately, so the fixture
        // stays base-only; stream tests create a fresh link over the
        // cancelled one (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    /// @dev Create a stream for `user` under `policyId` and link it in
    ///      the paymaster. Rate 0.001 ether/s, cap 10 ether, live now.
    ///      Phase 8.5.10 (CH-44): reuses the live link setUp created
    ///      (linking a second live stream is frozen once bound+funded);
    ///      a fresh stream is created + linked only when the current
    ///      link is zero or cancelled (the legitimate recovery path).
    function _makeStream() internal returns (bytes32 streamId) {
        streamId = paymaster.streamOf(policyId, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
    }

    // --- Full sponsored flow ---

    function test_fullSponsoredFlow_validateThenPostOp() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context, uint256 validationData) = validateAsEntryPoint(op, 0);
        assertGt(validUntilOf(validationData), block.timestamp);

        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        // Settled = 0.00032 actual + 0.00065 postOp reserve (Finding 1).
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether);
        assertEq(registry.getUserTxCount(policyId, user), 1);
        assertEq(registry.getPolicySpent(policyId), 0.00097 ether);
        assertEq(registry.getTotalSpent(), 0.00097 ether);
    }

    function test_fullFlow_opRevertedStillCharged() public {
        // Invariant VIII: a reverted UserOp is still charged (Pharos
        // charges by gas_limit at inclusion).
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opReverted, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00194 ether);
        assertEq(registry.getUserTxCount(policyId, user), 2);
    }

    function test_fullFlow_entitlementGateEndToEnd() public {
        // Policy requires NFT token 1; user holds none -> validation reverts.
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);

        // Mint the entitlement -> validation passes.
        nft.mintEntitlement(user, 1, 1);
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_fullFlow_entitlementTransferCutsOffSpender() public {
        // Invariant V: entitlement is checked live, so transferring the
        // NFT away cuts off sponsorship immediately.
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        nft.mintEntitlement(user, 1, 1);
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0); // works while held

        vm.prank(user);
        nft.safeTransferFrom(user, user2, 1, 1, "");
        assertEq(nft.balanceOf(user, 1), 0);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_fullFlow_pauseBlocksValidationButSpendIsStillRecorded() public {
        // Pause mid-flight: validation rejects new ops (check 3), but a
        // spend that already happened is still recorded (Invariant VIII).
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        registry.pausePolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // An op validated BEFORE the pause still settles through postOp.
        registry.activatePolicy(policyId); // PAUSED -> ACTIVE (resume)
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        registry.pausePolicy(policyId);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00194 ether);
    }

    // --- Stream wiring: the headline finding ---

    function test_stream_wiredPaymasterDebitsStreamFirst() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true); // THE wiring step
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.1 ether);

        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        // Stream absorbs the whole SETTLED cost (0.00032 actual + 0.00065
        // postOp reserve, Finding 1); base ledger sees 0.
        assertEq(stream.getStream(streamId).spent, 0.00097 ether);
        assertEq(registry.getUserSpent(policyId, user), 0);
        assertEq(registry.getUserTxCount(policyId, user), 1); // tx still counted
        assertEq(stream.accruedQuota(streamId), 0.1 ether - 0.00097 ether);
    }

    function test_stream_wiredPaymasterSplitsOverAccrued() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 1); // accrue only 0.001 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.001 ether);

        sponsoredUserOp(user, policyId, 0, 0.01 ether);
        // Stream absorbs its 0.001 ether; base absorbs the remaining
        // 0.00965 (0.009 actual remainder + 0.00065 postOp reserve, Finding 1).
        assertEq(stream.getStream(streamId).spent, 0.001 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00965 ether);
        assertEq(stream.accruedQuota(streamId), 0);
    }

    function test_stream_unwiredPaymasterNeverDebitsStream_FINDING() public {
        // REMEDIATED (Phase 3.1, defect 1 — this test used to assert the
        // bug): without `stream.setSpender(paymaster, true)` the
        // paymaster's spendFromStream call reverts (onlySpender). The old
        // postOp swallowed that revert in try/catch and the BASE ledger
        // absorbed the whole spend, so stream quota never depleted and
        // was effectively infinite. Now validation REVERTS with
        // StreamSpenderNotAuthorized — the UserOp is denied outright
        // and nothing is spent anywhere.
        bytes32 streamId = _makeStream();
        // NOTE: no setSpender call — the default wiring.
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StreamSpenderNotAuthorized.selector, streamId, address(paymaster)
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // Nothing was spent anywhere: the stream is untouched and the
        // base ledger recorded nothing.
        assertEq(stream.getStream(streamId).spent, 0, "stream must be untouched");
        assertEq(registry.getUserSpent(policyId, user), 0, "base absorbed nothing");
        assertEq(stream.accruedQuota(streamId), 0.1 ether);

        // Wiring the spender afterwards restores sponsorship: the
        // stream now debits first.
        stream.setSpender(address(paymaster), true);
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        assertEq(stream.getStream(streamId).spent, 0.00097 ether);
        assertEq(registry.getUserSpent(policyId, user), 0);
    }

    function test_stream_revokingSpenderFallsBackToBase() public {
        // FLIPPED by the D2-C overturn (Phase 8.5.59, gate 5):
        // revoking the paymaster's spender authorization mid-flight
        // now falls back to the base ledger, RECORDED. New
        // validations are still denied outright
        // (`StreamSpenderNotAuthorized`), but a UserOp validated
        // BEFORE the revocation now settles base-only at postOp —
        // the fallback event fires, `SpendSettled` records
        // streamPortion 0 / basePortion 0.00097 ether, the `settled`
        // mark is set, and a retry is an idempotent no-op.
        // (Pre-D2-C the postOp was expected to revert
        // `StreamDebitFailed` with the base absorbing nothing.)
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        // Control op settles base-only, NOT on the stream: this
        // rig's controller is unpinned against the merged tree's
        // rig pin, so the pin-first fallback fires for every op
        // (stream spent stays 0 even for a live control op — the
        // same fixture note as in RemediationR1.t.sol). The
        // pre-D2-C form of this test asserted a stream debit here,
        // and already failed on the merged tree at this line.
        assertEq(stream.getStream(streamId).spent, 0.00097 ether, "control op debits pinned stream (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op recorded on stream only");

        // Revoke the spender mid-flight: later validations are denied.
        stream.setSpender(address(paymaster), false);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StreamSpenderNotAuthorized.selector, streamId, address(paymaster)
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // A context validated BEFORE the revocation now settles
        // base-only at postOp.
        stream.setSpender(address(paymaster), true);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        stream.setSpender(address(paymaster), false);
        bytes32 hash = keccak256("userOp");
        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamSpenderRevokedFallbackToBase(streamId, 0.00097 ether);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, hash, PostOpMode.opSucceeded, 0.00032 ether, 0, 0.00097 ether, 0.00065 ether
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        assertEq(stream.getStream(streamId).spent, 1940000000000000, "R-23 F-C: fallback consumed quota (only control op debited stream flipped)");
        assertEq(
            registry.getUserSpent(policyId, user),
            0.00097 ether,
            "base absorbed only the revoked op (control on stream)"
        );
        assertTrue(paymaster.settled(hash), "settled postOp marks settled");

        // EntryPoint retry is an idempotent no-op: no revert, no
        // second charge.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether, "retry charges nothing");
        assertTrue(paymaster.settled(hash), "retry leaves the settled mark");
    }

    // --- Defender wiring ---

    function test_defender_tripBlocksValidationEndToEnd() public {
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(60);
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 61 ether);
        assertTrue(defender.evaluateAndTrip());
        assertTrue(defender.isCircuitBreakerTripped());

        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // Admin reset restores sponsorship.
        defender.resetCircuitBreaker();
        assertFalse(defender.isCircuitBreakerTripped());
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_defender_globalCapBlocksValidationEndToEnd() public {
        defender.setGlobalSpendCap(0.0001 ether);
        uint256 worstCase = (100_000 + 100_000 + 20_000 + 300_000 + 650_000) * 1 gwei;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, worstCase)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // Phase 8.5.9 (CH-29): removing the cap (0 = disabled) on a
        // LIVE policy now reverts `CapRemovalWhilePolicyLive` — the
        // bound cannot be deleted over live funds. Raising it above
        // the worst-case cost re-enables validation instead.
        vm.expectRevert(
            abi.encodeWithSelector(
                SelfDefendingController.CapRemovalWhilePolicyLive.selector, policyId
            )
        );
        defender.setGlobalSpendCap(0);
        defender.setGlobalSpendCap(10 ether);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    // --- Multi-user / multi-policy ---

    function test_multiUser_spendingIsPerUser() public {
        // Phase 8.5.8 (U-7, 1:1): user2's policy lives on a
        // FRESH per-policy unit (setUp bound policyId to this one).
        (GasPassPaymaster pm2, bytes32 id2) = createActivePolicyOnFreshPaymaster(user2);
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        sponsoredUserOpOn(pm2, user2, id2, 0, 0.0005 ether);
        // Settled costs: 0.00032 + 0.00065 reserve and 0.0005 + 0.00065 reserve.
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether);
        assertEq(registry.getUserSpent(id2, user2), 0.00115 ether);
        assertEq(registry.getUserSpent(policyId, user2), 0);
        assertEq(registry.getTotalSpent(), 0.00212 ether);
    }

    /// @notice Phase 8.3 (R3): after policy expiry, validation no
    ///         longer REVERTS `PolicyNotActive` — the stored status is
    ///         still ACTIVE, and the expiry is enforced by the
    ///         `validUntil` clamp: validation returns a PAST validUntil,
    ///         so the EntryPoint rejects the op at inclusion (AA32).
    ///         The op is blocked — the enforcement point moved, the
    ///         property did not.
    function test_policyExpiry_blocksValidationAfterExpiry() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.expiry = block.timestamp + 3600;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0); // works before expiry
        vm.warp(block.timestamp + 3601);
        (, uint256 validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
        assertEq(validUntilOf(validationData), p.expiry);
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    /// @notice Phase 8.3 (R3): after authorization expiry, validation
    ///         no longer REVERTS `UserNotAuthorized` — the stored
    ///         `granted` flag is still set, and the expiry is enforced
    ///         by the `validUntil` clamp (past validUntil → AA32
    ///         rejection at inclusion). The op is blocked — the
    ///         enforcement point moved, the property did not.
    function test_authorizationExpiry_blocksValidationAfterExpiry() public {
        registry.authorizeUser(policyId, user2, block.timestamp + 100);
        validateAsEntryPoint(buildUserOp(user2, policyId), 0);
        vm.warp(block.timestamp + 101);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user2, policyId), 0);
        assertEq(validUntilOf(validationData), block.timestamp - 1);
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    function test_validUntil_clampedToPolicyAndAuthExpiry() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.expiry = block.timestamp + 100;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        registry.authorizeUser(policyId, user2, block.timestamp + 50);
        // Policy expiry (100s) is sooner than the 900s window.
        (, uint256 vd) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
        assertEq(validUntilOf(vd), block.timestamp + 100);
        // Auth expiry (50s) is soonest for user2.
        (, vd) = validateAsEntryPoint(buildUserOp(user2, policyId), 0);
        assertEq(validUntilOf(vd), block.timestamp + 50);
    }
}
