// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @notice S2 STREAM-LINK CHECK — Phase 8.5.55. Probes asserting
///         the validation-time stream-link check closes the 8.5.54
///         §7.2 gap: `setStream` never checked that the linked
///         stream's `policyId` equals the `policyId` it is linked
///         under, so a policy-A stream linked to policy B passed
///         validation and fell back via D2-R at postOp (measured
///         pre-fix in `S2StreamLinkGap.t.sol`: GAP-1 validation
///         passes and pins the A-stream; GAP-2 settles base-only
///         via exactly one `StreamSpenderRevokedFallbackToBase`).
///
///         The check (lib-only, like the C5 binding check):
///         `GasPassPaymasterLib._streamWiringStatus` reads the
///         linked stream's OWN `policyId` via `getStream` (first
///         word of the returned `Stream` struct) AFTER the
///         inactive/spender/existence reads, and requires it to
///         equal the op's policyId. A mismatch reverts
///         `StreamPolicyMismatch(streamId, streamPolicyId,
///         policyId)` at validation. Placement is LAST
///         deliberately: inactive streams return `Cancelled`
///         before it (safe — `_boundStreamId` pins bytes32(0) for
///         them, so postOp never debits them), nonexistent
///         streams return `StreamNotFound` before it, and the
///         stream's storage slots are already warm from the
///         `isStreamInactive` / `accruedQuota` reads. An unreadable
///         `getStream` fails closed (`ControllerInvalid`).
///
///         EVALUATED AND REJECTED (see the implementation report):
///           (setStream-time check, paymaster) — does not fit:
///             the paymaster has 14 B of EIP-170 margin and the
///             C5 setter experiment measured +189 B for a SIMPLER
///             setter check; a setStream check (controller read +
///             compare + error) is strictly larger. Also needs no
///             ordering assumption the validation form needs none of.
///           (postOp guard) — fires after execution; the D2-R
///             fallback has already fired inside `debitStream`, so
///             a guard can only observe, never prevent the base
///             settlement. Strictly dominated, as C5's (d) was.
///         This file is a MEASUREMENT probe, not a pin. It stays in
///         the isolated tree only.
contract S2StreamLinkTest is Phase8518R23PauseFixTest {
    /// @dev Two-policy mismatch unit — same construction as the gap
    ///      probe (`S2StreamLinkGap.t.sol`): policy A bound to pmA,
    ///      policy B bound to pmB, the policy-A stream sidA on scB
    ///      linked under (B, user). Returns (victim paymaster,
    ///      policy A id, policy B id, victim controller, stream id).
    function _freshMismatchUnit()
        internal
        returns (GasPassPaymaster pmB, bytes32 idA, bytes32 idB, GasStreamController scB, bytes32 sidA)
    {
        idA = registry.previewNextPolicyId();
        SelfDefendingController defA = new SelfDefendingController(address(registry), idA);
        GasStreamController scA = new GasStreamController(address(ownerAccount), address(registry));
        GasPassPaymaster pmA = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defA), address(scA), address(this), guardian, 900
        );
        vm.deal(address(pmA), 100 ether);
        pmA.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory pA = _defaultPolicy(false);
        pA.paymaster = address(pmA);
        bytes32 createdA = registry.createPolicy(pA);
        assertEq(createdA, idA, "policy A preview went stale");
        registry.authorizeUser(idA, address(ownerAccount), 0);
        registry.activatePolicy(idA);

        idB = registry.previewNextPolicyId();
        SelfDefendingController defB = new SelfDefendingController(address(registry), idB);
        scB = new GasStreamController(address(ownerAccount), address(registry));
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(scB), address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        vm.prank(address(ownerAccount));
        sidA = scB.createStream(
            idA, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scB.setSpender(address(pmB), true);
        pmB.setStream(idB, address(ownerAccount), sidA);
        vm.warp(block.timestamp + 100);
        scB.checkpointStream(sidA);
        SponsorshipPolicy memory pB = _defaultPolicy(false);
        pB.paymaster = address(pmB);
        bytes32 createdB = registry.createPolicy(pB);
        assertEq(createdB, idB, "policy B preview went stale");
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    /// @notice SL-a — a mismatched link fails validation with the
    ///         exact mismatch error (direct `validatePaymasterUserOp`
    ///         from the EntryPoint, C5b pattern).
    function test_SLa_mismatchedLink_validationRevertsStreamPolicyMismatch() public {
        (GasPassPaymaster pmB, bytes32 idA, bytes32 idB,, bytes32 sidA) = _freshMismatchUnit();
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.StreamPolicyMismatch.selector, sidA, idA, idB
            )
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
    }

    /// @notice SL-b — through the real EntryPoint the whole bundle
    ///         reverts on validation, so NO validated op exists to
    ///         fall back: 0 `SpendSettled`, 0 revoke-fallback
    ///         events, 0 `PostOpRevertReason`, stream quota
    ///         untouched, deposit unchanged, nonce NOT consumed
    ///         (C5c pattern).
    function test_SLb_mismatchedLink_opNeverValidates_noFallbackEvent() public {
        (GasPassPaymaster pmB, bytes32 idA, bytes32 idB, GasStreamController scB, bytes32 sidA) = _freshMismatchUnit();
        uint256 spentBefore = scB.getStream(sidA).spent;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        uint256 depBefore = entryPoint.balanceOf(address(pmB));

        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.StreamPolicyMismatch.selector, sidA, idA, idB
            )
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.recordLogs();
        bool ok = _tryHandleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertFalse(ok, "handleOps must revert the whole bundle on validation failure");
        assertFalse(pmB.settled(hash), "op never reached postOp");
        assertEq(_countTopic(logs, SPEND), 0, "no SpendSettled: nothing settled");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke fallback event: the widening cannot fire");
        assertEq(_countTopic(logs, POSTOP_REVERT_REASON), 0, "no postOp revert");
        assertEq(scB.getStream(sidA).spent, spentBefore, "stream quota untouched");
        assertEq(entryPoint.balanceOf(address(pmB)), depBefore, "deposit unchanged: no charge on validation failure");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed");
    }

    /// @notice SL-c — CONTROL: a correctly linked unit still
    ///         settles via the stream (the check does not break the
    ///         honest path). Stream quota moves: the debit is a real
    ///         stream debit, not base-only (C5e pattern).
    function test_SLc_correctlyLinkedUnit_stillSettlesViaStream() public {
        (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB) = _freshUnit(100, 1);
        uint256 streamSpentBefore = scB.getStream(sidB).spent;
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        uint256 depBefore = entryPoint.balanceOf(address(pmB));
        uint256 spentBefore = pmB.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.recordLogs();
        _handleOps(ops);
        _verifySLcSettled(
            pmB, scB, sidB, hash, depBefore, spentBefore, beneficiaryBefore, streamSpentBefore, vm.getRecordedLogs()
        );
    }

    /// @dev SL-c assertion tail, split out so the test function stays
    ///      under the stack limit (same pattern as `_verifyC5eSettled`
    ///      in S2C5Check.t.sol).
    function _verifySLcSettled(
        GasPassPaymaster pmB,
        GasStreamController scB,
        bytes32 sidB,
        bytes32 hash,
        uint256 depBefore,
        uint256 spentBefore,
        uint256 beneficiaryBefore,
        uint256 streamSpentBefore,
        Vm.Log[] memory logs
    ) internal {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "victim op must report success=true");
        assertGt(costs[0], 0, "victim op must be charged");
        assertEq(entryPoint.balanceOf(address(pmB)), depBefore - costs[0], "deposit delta must equal victim charge");
        assertEq(nSpend, 1, "exactly one SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertGt(pmB.settledSpent(), spentBefore, "settledSpent must move on a settled postOp");
        int256 shortAfter = pmB.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the victim charge");
        assertGt(target.value(), 0, "victim's action must have happened");
        assertTrue(pmB.settled(hash), "settled mark true");
        assertGt(scB.getStream(sidB).spent, streamSpentBefore, "stream actually debited (not base-only)");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke fallback on the honest path");
    }

    /// @notice SL-d — PLACEMENT PIN: a CANCELLED mismatched link
    ///         still validates base-only (the link check sits AFTER
    ///         the inactive read, so a cancelled stream returns
    ///         `Cancelled` before it). Safe by construction:
    ///         `_boundStreamId` pins bytes32(0) for inactive
    ///         streams, so postOp never debits the cancelled stream
    ///         and the mismatch can never reach
    ///         `onlyPolicyPaymaster`. The op settles base-only with
    ///         0 fallback events.
    function test_SLd_cancelledMismatchedLink_validatesBaseOnly() public {
        (GasPassPaymaster pmB, bytes32 idA, bytes32 idB, GasStreamController scB, bytes32 sidA) = _freshMismatchUnit();
        vm.prank(address(ownerAccount));
        scB.cancelStream(sidA);
        assertTrue(scB.getStream(sidA).cancelled, "stream is cancelled");
        assertEq(scB.getStream(sidA).policyId, idA, "cancelled stream still belongs to A");

        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        // Direct validation PASSES (base-only): the cancelled link
        // is not a wiring failure.
        vm.prank(ENTRYPOINT);
        (bytes memory context,) = pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
        (,,, bytes32 pinned,,,,) = abi.decode(
            context, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256)
        );
        assertEq(pinned, sidA, "R-23 F-C: cancelled stream id pinned; postOp fallback debit is caught if mismatched");

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs,,) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "cancelled-link op settles");
        assertGt(costs[0], 0, "op must be charged");
        assertTrue(pmB.settled(hash), "settled mark true");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke fallback: the cancelled stream is never debited");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback");
        assertEq(scB.getStream(sidA).spent, 0, "cancelled stream spent stays 0");
    }

    /// @notice SL-e — ORDERING PIN: a link to a NONEXISTENT stream
    ///         id still reports `StreamNotFound`, not a policy
    ///         mismatch (the accruedQuota read classifies existence
    ///         before the link check runs). Built on its own unit:
    ///         the (B, user) link points at a fake id from the
    ///         start (re-linking after funding would hit the
    ///         Change-8 pointer freeze).
    function test_SLe_nonexistentStream_stillStreamNotFound() public {
        bytes32 fakeSid = keccak256("no such stream");
        GasPassPaymaster pmB;
        bytes32 idB;
        {
            idB = registry.previewNextPolicyId();
            SelfDefendingController defB = new SelfDefendingController(address(registry), idB);
            GasStreamController scB = new GasStreamController(address(ownerAccount), address(registry));
            pmB = new GasPassPaymaster(
                ENTRYPOINT, address(registry), address(defB), address(scB), address(this), guardian, 900
            );
            vm.deal(address(pmB), 100 ether);
            pmB.depositToEntryPoint(10 ether);
            vm.prank(address(ownerAccount));
            scB.setSpender(address(pmB), true);
            pmB.setStream(idB, address(ownerAccount), fakeSid);
            SponsorshipPolicy memory pB = _defaultPolicy(false);
            pB.paymaster = address(pmB);
            bytes32 createdB = registry.createPolicy(pB);
            assertEq(createdB, idB, "policy B preview went stale");
            registry.authorizeUser(idB, address(ownerAccount), 0);
            registry.activatePolicy(idB);
            pmB.setPolicyAllowed(idB, true);
        }
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymasterLib.StreamNotFound.selector, fakeSid)
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
    }
}
