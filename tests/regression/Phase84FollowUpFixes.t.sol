// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Phase84FollowUpFixes — regression tests for the Phase 8.4
///        follow-up pass (Sergeant 2): F-8.4-1 (defender `checkQuota`
///        stream-blind), F-DEF-1 (`recordFailure` never called),
///        F-GUARD-1 (guardian can unpause), F-OWN-1 (one-step Ownable).
///        Each test FAILS on the pre-fix code and PASSES here — verified
///        by stashing the fixed contract file and re-running (see the
///        sergeant's report). No existing assertion was weakened to make
///        these pass; the one pre-existing test that asserted the old
///        guardian-unpause behaviour
///        (`GasPassPaymaster.t.sol::test_pause_guardianMayPauseNotConfig`)
///        was updated to the fixed behaviour, because that behaviour WAS
///        the finding.
contract Phase84FollowUpFixesTest is GasPassHarness {
    uint256 internal constant WORST = 0.00117 ether; // default op worst-case cost (1,170,000 gas x 1 gwei)
    uint256 internal constant SETTLED_PER_OP = 0.00087 ether; // 0.00022 actual + 0.00065 postOp reserve
    uint256 internal constant ACTUAL_GAS_COST = 0.00022 ether;

    bytes32 internal policyId;
    address internal newOwner = makeAddr("newOwner");

    function setUp() public {
        deploySystem();
        deployReservation();
        stream.setSpender(address(paymaster), true);
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
    }

    // ================= F-8.4-1 (validation level) =================

    /// @notice F-8.4-1, end to end: base per-user cap exhausted, a
    ///         checkpointed stream covers the op's worst-case cost — the
    ///         op VALIDATES and settles from the stream. Pre-fix this
    ///         reverted `DefenderQuotaCheckFailed`: the defender's
    ///         `checkQuota` re-checked ONLY the base remaining quota,
    ///         while the paymaster's own quota check (base + stream)
    ///         passed. The defender-level unit tests for the same fix
    ///         live in `SelfDefendingController.t.sol`
    ///         (`test_checkQuota_countsStreamAccruedQuota`,
    ///         `test_checkQuota_cancelledStreamContributesZero`).
    function test_f841_streamBackedOpValidatesWhenBaseExhausted() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = WORST; // base covers exactly one op
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit; the unit
        // must be an authorized stream spender (setUp only
        // authorizes the harness paymaster).
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded); custom window so
        // the accrual is already materialised at creation.
        (GasPassPaymaster pm2, bytes32 id, bytes32 streamId) =
            createActivePolicyFromOnFreshPaymasterWithStreamParams(
                p, user, 0.00001 ether, 10 ether, block.timestamp - 200, block.timestamp + 30 days
            );
        vm.prank(address(pm2));
        registry.recordSpend(id, user, WORST); // base fully spent
        stream.checkpointStream(streamId); // 200s x rate = 0.002 ether >= WORST
        assertEq(stream.accruedQuota(streamId), 0.002 ether, "checkpointed 0.002");

        (bytes memory ctx,) = validateAsEntryPointOnWithHash(
            pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, keccak256("f841-op"));
        postOpAsEntryPointOn(pm2, PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(stream.getStream(streamId).spent, SETTLED_PER_OP, "op settled from stream");
        assertEq(registry.getUserSpent(id, user), WORST, "base unchanged by op");
    }

    // ================= F-DEF-1 =================

    /// @notice F-DEF-1: an INCLUDED op whose target call reverted
    ///         (`opReverted`) is recorded in the defender's failure
    ///         ledger by `postOp`, so `getFailureRate` reflects real
    ///         included-but-reverted ops. Pre-fix it read 0 forever:
    ///         nothing in the production flow called `recordFailure`.
    ///         Invariant VIII still holds — the reverted op is charged
    ///         and settled in full.
    function test_fdef1_opRevertedPostOpRecordsFailure() public {
        assertEq(defender.getFailureRate(policyId, 1), 0, "no failures yet");

        (bytes memory ctx,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("fdef1-reverted"));
        postOpAsEntryPoint(PostOpMode.opReverted, ctx, ACTUAL_GAS_COST);

        // 1 failure in a 1 s window = 1/s.
        assertEq(defender.getFailureRate(policyId, 1), 1, "reverted op recorded");
        assertEq(registry.getUserSpent(policyId, user), SETTLED_PER_OP, "reverted op still settled");
    }

    /// @notice F-DEF-1, negative control: a successful op records NO
    ///         failure — the feed counts reverted executions only, and
    ///         the success path is unchanged by the new call.
    function test_fdef1_opSucceededPostOpRecordsNoFailure() public {
        (bytes memory ctx,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("fdef1-ok"));
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);

        assertEq(defender.getFailureRate(policyId, 1), 0, "success records no failure");
        assertEq(registry.getUserSpent(policyId, user), SETTLED_PER_OP, "success settled");
        assertEq(defender.getAttempts(policyId, user), 1, "attempt still recorded");
    }

    /// @notice F-DEF-1, feed shape: two reverted ops in the same minute
    ///         bucket read as 2/s over a 1 s window. (A failed
    ///         VALIDATION still cannot be recorded on-chain — see the
    ///         paymaster header decision 6 — so this is a
    ///         reverted-execution rate, not a validation-failure rate.)
    function test_fdef1_twoRevertedOpsCountTwo() public {
        for (uint256 i = 0; i < 2; i++) {
            (bytes memory ctx,) = validateAsEntryPointWithHash(
                buildUserOp(user, policyId), 0, keccak256(abi.encode("fdef1-two", i))
            );
            postOpAsEntryPoint(PostOpMode.opReverted, ctx, ACTUAL_GAS_COST);
        }
        assertEq(defender.getFailureRate(policyId, 1), 2, "two reverted ops recorded");
    }

    // ================= F-GUARD-1 =================

    /// @notice F-GUARD-1: the guardian may PAUSE but may NOT unpause —
    ///         `unpause()` is owner-only. Pre-fix the guardian unpause
    ///         succeeded, so a compromised guardian could undo an
    ///         owner-placed pause.
    function test_fguard1_guardianMayPauseButNotUnpause() public {
        vm.prank(guardian);
        paymaster.pause();
        assertTrue(paymaster.paused());

        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, guardian));
        paymaster.unpause();
        assertTrue(paymaster.paused(), "still paused after guardian unpause attempt");

        paymaster.unpause(); // owner (this test contract) unpauses
        assertFalse(paymaster.paused());

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        paymaster.pause();
    }

    // ================= F-OWN-1 =================

    /// @notice F-OWN-1 (paymaster): two-step ownership. The transfer
    ///         only nominates a pending owner; the old owner keeps
    ///         control until the new owner accepts; a non-pending
    ///         address cannot accept; after acceptance the old owner
    ///         has lost control. Pre-fix the contract had no
    ///         `pendingOwner` / `acceptOwnership` at all (one-step
    ///         `Ownable`), so this file does not compile against it.
    function test_fown1_paymasterTwoStepOwnership() public {
        assertEq(paymaster.owner(), address(this));
        assertEq(paymaster.pendingOwner(), address(0));

        paymaster.transferOwnership(newOwner);
        assertEq(paymaster.owner(), address(this), "owner unchanged until accept");
        assertEq(paymaster.pendingOwner(), newOwner);

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        paymaster.acceptOwnership();

        vm.prank(newOwner);
        paymaster.acceptOwnership();
        assertEq(paymaster.owner(), newOwner);
        assertEq(paymaster.pendingOwner(), address(0), "pending cleared on accept");

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        paymaster.setGuardian(address(0)); // old owner lost control
    }

    /// @notice F-OWN-1 (stream controller): same two-step flow.
    function test_fown1_streamTwoStepOwnership() public {
        assertEq(stream.owner(), address(this));
        assertEq(stream.pendingOwner(), address(0));

        stream.transferOwnership(newOwner);
        assertEq(stream.owner(), address(this), "owner unchanged until accept");
        assertEq(stream.pendingOwner(), newOwner);

        vm.prank(newOwner);
        stream.acceptOwnership();
        assertEq(stream.owner(), newOwner);
        assertEq(stream.pendingOwner(), address(0), "pending cleared on accept");

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        stream.setSpender(address(paymaster), true); // old owner lost control
        // (Phase 8.5.9: the old probe, `stream.setRegistry`, no longer
        // exists — change 17 deleted it; `setSpender` is the
        // equivalent owner-only call for this two-step-ownership test.)
    }

    /// @notice F-OWN-1 (reservation): same two-step flow, plus the
    ///         OZ cancel path — nominating address(0) clears a pending
    ///         transfer, and the cancelled nominee can no longer accept.
    function test_fown1_reservationTwoStepOwnership() public {
        assertEq(reservation.owner(), address(this));
        assertEq(reservation.pendingOwner(), address(0));

        reservation.transferOwnership(newOwner);
        assertEq(reservation.owner(), address(this), "owner unchanged until accept");
        assertEq(reservation.pendingOwner(), newOwner);

        reservation.transferOwnership(address(0)); // cancel the pending transfer
        assertEq(reservation.pendingOwner(), address(0), "pending cleared on cancel");
        vm.prank(newOwner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, newOwner));
        reservation.acceptOwnership();

        reservation.transferOwnership(newOwner);
        vm.prank(newOwner);
        reservation.acceptOwnership();
        assertEq(reservation.owner(), newOwner);
        assertEq(reservation.pendingOwner(), address(0), "pending cleared on accept");

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        reservation.setReserver(address(this), true); // old owner lost control
    }
}
