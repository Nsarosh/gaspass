// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @notice S2 STREAM-LINK GAP REPRODUCTION — Phase 8.5.55 (pre-fix).
///         Proves the 8.5.54 §7.2 / §8.2 gap BY EXECUTION (it was
///         unmeasured there): `setStream` never checks that the
///         linked stream's `policyId` equals the `policyId` it is
///         linked under. Validation checks the OP's policy (the C5
///         binding check reads the binding for the op's policyId);
///         `onlyPolicyPaymaster` checks the STREAM's policy. So a
///         policy-A stream linked to policy B passes validation,
///         then `spendFromStream` reverts `CallerNotPolicyPaymaster`
///         at postOp and D2-R falls back to base.
///
///         Setup (two paymasters, one controller, one stream):
///           - Policy A is bound in the registry to pmA (a second,
///             otherwise unused paymaster). The stream sidA is
///             created on scB FOR policy A.
///           - Policy B is bound in the registry to pmB (the victim
///             unit). pmB's (B, user) link points at sidA — the
///             mismatched link. pmB's defender is bound to B, so
///             validation's defender reads and postOp's defender
///             reporting both work for B; only the stream debit can
///             tell the link is wrong.
///           - A and B MUST name different paymasters: if both named
///             pmB, `onlyPolicyPaymaster` (which reads the binding
///             for the STREAM's policy A) would be satisfied by pmB
///             and the debit would succeed against A's quota — a
///             cross-policy quota confusion, but NOT the D2-R
///             fallback shape this file measures.
///
///         Expected (pre-fix) behaviour, asserted here:
///           GAP-1: direct validation of a B-op PASSES and pins
///                  sidA in the postOp context.
///           GAP-2: through the real EntryPoint the victim op
///                  settles base-only via EXACTLY ONE
///                  `StreamSpenderRevokedFallbackToBase` event, 1
///                  `SpendSettled`, 0 `PostOpRevertReason`;
///                  the stream's `spent` is untouched; the charge
///                  lands on B's BASE ledger; `settled(hash)` true.
///         This file is a MEASUREMENT probe, not a pin. It stays in
///         the isolated tree only; after the fix its 2 tests FAIL
///         BY DESIGN (the fixed behaviour is asserted in
///         `S2StreamLink.t.sol`), in the same sense as the D2-R
///         pins and the 8.5.54 original C5 probes.
contract S2StreamLinkGapTest is Phase8518R23PauseFixTest {
    /// @dev Two-policy mismatch unit. Returns (victim paymaster,
    ///      policy A id, policy B id, victim controller, stream id
    ///      of the policy-A stream). The stream is created for A,
    ///      checkpointed (accrued quota > 0), and linked under B.
    function _freshMismatchUnit()
        internal
        returns (GasPassPaymaster pmB, bytes32 idA, bytes32 idB, GasStreamController scB, bytes32 sidA)
    {
        // Policy A — bound to pmA. pmA runs no op; only its
        // registry binding matters (A names pmA, not pmB).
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

        // Policy B — the victim unit. The stream is created on
        // scB FOR policy A, then linked under (B, user): the
        // mismatched link. `setStream` never reads the stream.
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

    /// @notice GAP-1 — direct validation of a B-op whose (B, user)
    ///         link points at a policy-A stream PASSES pre-fix (the
    ///         C5 binding check reads the binding for B, which names
    ///         pmB; nothing reads the stream's own policyId). The
    ///         pinned stream id in the context is sidA.
    function test_SLgap_directValidationRevertsStreamPolicyMismatch() public {
        (GasPassPaymaster pmB, bytes32 idA, bytes32 idB,, bytes32 sidA) = _freshMismatchUnit();
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        // Direct `validatePaymasterUserOp` from the EntryPoint, V5
        // pattern (maxCost 0.0005 ether < delta, C5b pattern).
        bytes32 hash = _userOpHash(op);
        // 8.5.96 flip: the stream-link check now reads the linked
        // stream's policyId at validation and reverts loud.
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.StreamPolicyMismatch.selector, sidA, idA, idB
            )
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
    }

    /// @dev Pre-`handleOps` snapshot, carried as one memory struct
    ///      so the test function stays under the stack limit.
    struct GapBefore {
        uint256 streamSpent;
        uint256 baseSpent;
        uint256 deposit;
        uint256 settledSpent;
        uint256 beneficiary;
    }

    /// @notice GAP-2 — through the real EntryPoint the victim op
    ///         settles base-only via the D2-R revoke fallback:
    ///         exactly one `StreamSpenderRevokedFallbackToBase`, 1
    ///         `SpendSettled`, 0 `PostOpRevertReason`, stream quota
    ///         untouched, charge on B's base ledger.
    function test_SLgap_handleOps_rejectedAA33StreamPolicyMismatch() public {
        (GasPassPaymaster pmB, bytes32 idA, bytes32 idB, GasStreamController scB, bytes32 sidA) = _freshMismatchUnit();
        GapBefore memory before = GapBefore({
            streamSpent: scB.getStream(sidA).spent,
            baseSpent: registry.getUserSpent(idB, address(ownerAccount)),
            deposit: entryPoint.balanceOf(address(pmB)),
            settledSpent: pmB.settledSpent(),
            beneficiary: beneficiary.balance
        });
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        // 8.5.96 flip: validation reverts StreamPolicyMismatch, so
        // the EntryPoint rejects the bundle AA33 — nothing settles,
        // nothing is charged, stream/base untouched.
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector,
                uint256(0),
                "AA33 reverted",
                abi.encodeWithSelector(
                    GasPassPaymasterLib.StreamPolicyMismatch.selector, sidA, idA, idB
                )
            )
        );
        _handleOps(ops);
        assertFalse(pmB.settled(hash), "op never settled");
        assertEq(scB.getStream(sidA).spent, before.streamSpent, "stream quota untouched");
        assertEq(registry.getUserSpent(idB, address(ownerAccount)), before.baseSpent, "base ledger untouched");
        assertEq(entryPoint.balanceOf(address(pmB)), before.deposit, "deposit untouched");
        assertEq(pmB.settledSpent(), before.settledSpent, "settledSpent untouched");
        assertEq(beneficiary.balance, before.beneficiary, "beneficiary untouched");
    }

    /// @dev GAP-2 assertion tail, split out so the test function stays
    ///      under the stack limit (same pattern as `_verifyC5eSettled`
    ///      in S2C5Check.t.sol).
    function _verifyGapSettled(
        GasPassPaymaster pmB,
        bytes32 idA,
        bytes32 idB,
        GasStreamController scB,
        bytes32 sidA,
        bytes32 hash,
        GapBefore memory before,
        Vm.Log[] memory logs
    ) internal {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "GAP: victim op reports success=true (postOp did not revert: it fell back)");
        assertGt(costs[0], 0, "victim op must be charged");
        assertEq(entryPoint.balanceOf(address(pmB)), before.deposit - costs[0], "deposit delta must equal victim charge");
        assertEq(nSpend, 1, "exactly one SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertGt(pmB.settledSpent(), before.settledSpent, "settledSpent must move on a settled postOp");
        assertEq(beneficiary.balance - before.beneficiary, costs[0], "beneficiary receives the victim charge");
        assertGt(target.value(), 0, "victim's action must have happened");
        assertTrue(pmB.settled(hash), "settled mark true");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "GAP: exactly one StreamSpenderRevokedFallbackToBase");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback: the revoke selector surfaces");
        assertEq(scB.getStream(sidA).spent, before.streamSpent, "GAP: stream quota untouched (debit never landed)");
        // The settled cost is NOT the EntryPoint's UserOperationEvent
        // cost: `settledCost = actualGasCost + postOpGasReserveCost`
        // (an over-record by construction), while the UOE cost is the
        // true charge. So the base ledger must equal the
        // SpendSettled event's basePortion — decoded here — with a
        // ZERO stream portion: the fallback settles base-only.
        (uint256 streamPortion, uint256 basePortion) = _spendSettledPortions(logs);
        assertEq(streamPortion, 0, "GAP: stream portion is 0 - the fallback settles base-only");
        assertGt(basePortion, 0, "GAP: base portion carries the full settled cost");
        assertEq(registry.getUserSpent(idB, address(ownerAccount)), before.baseSpent + basePortion, "GAP: full settled cost lands on B's BASE ledger");
        // The pinned stream's policy is A, not B — the link itself.
        assertEq(scB.getStream(sidA).policyId, idA, "linked stream belongs to policy A");
        assertTrue(scB.getStream(sidA).policyId != idB, "linked stream does NOT belong to policy B");
        emit log_named_uint("SLgap victim charge (wei)", costs[0]);
    }

    /// @dev (streamPortion, basePortion) of the single SpendSettled
    ///      event in log order. SpendSettled data is (mode,
    ///      actualGasCost, streamPortion, basePortion,
    ///      postOpGasReserveCost); (policyId, user, userOpHash) are
    ///      indexed topics. Same decode shape as `_spendPortions` in
    ///      the D2-R battery.
    function _spendSettledPortions(Vm.Log[] memory logs)
        internal
        pure
        returns (uint256 streamPortion, uint256 basePortion)
    {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (,, streamPortion, basePortion,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                return (streamPortion, basePortion);
            }
        }
        revert("no SpendSettled event");
    }
}
