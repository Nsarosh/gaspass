// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title ReservationGas — Feature 2 gas overhead (Method A: gasleft deltas)
/// @notice Measures what the reservation layer costs, on the same
///         method as docs/GAS_REPORT.md (gasleft() around the pranked
///         EntryPoint call, fresh setUp = cold storage, conservative
///         upper bound). Two things are pinned, not just measured:
///         with the layer enabled, validation must still fit inside
///         the 300k VALIDATION_GAS_FLOOR and postOp inside the 500k
///         POST_OP_GAS_FLOOR (Finding 1) — if a future change pushes
///         either path past its floor, this fails loudly instead of
///         silently passing with an unrealistic declaration. The
///         no-layer baseline is a second paymaster (same registry /
///         defender / stream, no reservation contract) under an
///         identical policy, so the delta is the layer's own cost.
contract ReservationGasTest is GasPassHarness {
    bytes32 internal policyId;
    bytes32 internal policyId2;
    GasPassPaymaster internal paymaster2;

    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant WORST = 1_170_000 gwei;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
        paymaster2 = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(freshDefender()),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(paymaster2), 100 ether);
        paymaster2.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p2 = defaultPolicy();
        p2.paymaster = address(paymaster2);
        policyId2 = createActivePolicyFrom(p2, user2);
        // Phase 8.5 (8.5-CRIT-2): the policy bound to the SECOND
        // paymaster must be allowlisted ON that paymaster (the
        // harness helper only allowlists policies bound to the
        // harness paymaster). Deployment-flow step for paymaster2.
        paymaster2.setPolicyAllowed(policyId2, true);
    }

    function test_gas_reserveMarkValidatedReleaseSettle() public {
        bytes32 h = keccak256("gas-1");
        uint256 g0 = gasleft();
        reservation.reserve(h, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        uint256 reserveGas = g0 - gasleft();
        emit log_named_uint("reserve gas", reserveGas);

        g0 = gasleft();
        reservation.markValidated(h);
        uint256 validatedGas = g0 - gasleft();
        emit log_named_uint("markValidated gas", validatedGas);

        g0 = gasleft();
        vm.prank(address(paymaster));
        reservation.settle(h, COST);
        uint256 settleGas = g0 - gasleft();
        emit log_named_uint("settle gas", settleGas);

        bytes32 h2 = keccak256("gas-2");
        reservation.reserve(h2, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        g0 = gasleft();
        reservation.release(h2);
        uint256 releaseGas = g0 - gasleft();
        emit log_named_uint("release gas", releaseGas);

        // Sanity bounds: lifecycle calls are separate transactions
        // paid by the reserver/user — NOT part of the UserOp's gas
        // limits and NOT charged to the sponsor — so their bound is
        // only a "stays reasonable" guard, not a security floor.
        // reserve() is the expensive one (cold first-writes: the
        // reservation struct + aggregates + registry/stream reads):
        // measured 365,409 cold, hence the 400k bound. (Phase 8.5:
        // the 8.5-LOW-4/5/6 checks added two new aggregate slots —
        // per-policy reserved total + per-user live count — plus
        // the budget/daily/stream-ownership reads, raising the
        // cold first reserve from 276,391 to 365,409.)
        assertLt(reserveGas, 400_000, "reserve must stay cheap");
        assertLt(validatedGas, 100_000, "markValidated must stay cheap");
        assertLt(settleGas, 200_000, "settle must stay cheap");
        assertLt(releaseGas, 100_000, "release must stay cheap");
    }

    function _measureValidate(
        GasPassPaymaster pm,
        PackedUserOperation memory op,
        bytes32 userOpHash
    ) internal returns (uint256 gasUsed, bytes memory context) {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        (context,) = pm.validatePaymasterUserOp(op, userOpHash, 0);
        gasUsed = g0 - gasleft();
    }

    function _measurePostOp(GasPassPaymaster pm, bytes memory context, uint256 actualGasCost)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        pm.postOp(PostOpMode.opSucceeded, context, actualGasCost, 1 gwei);
        gasUsed = g0 - gasleft();
    }

    /// @notice Base-only path, layer ON. Measured in its own test so
    ///         the state is cold (fresh setUp), exactly like
    ///         docs/GAS_REPORT.md Method A — the OFF baseline below
    ///         runs in its own test for the same reason, so the delta
    ///         compares two cold-path upper bounds.
    function test_gas_validateAndPostOpWithReservation() public {
        bytes32 h1 = keccak256("gas-on");
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        (uint256 validateOn, bytes memory ctxOn) =
            _measureValidate(paymaster, buildUserOp(user, policyId), h1);
        uint256 postOpOn = _measurePostOp(paymaster, ctxOn, COST);
        emit log_named_uint("validate WITH reservation (base-only)", validateOn);
        emit log_named_uint("postOp WITH reservation (base-only)", postOpOn);

        // Floors must still hold WITH the layer enabled (Finding 1).
        assertLt(validateOn, paymaster.VALIDATION_GAS_FLOOR(), "validate must fit the 300k floor");
        assertLt(postOpOn, paymaster.POST_OP_GAS_FLOOR(), "postOp must fit the 500k floor");
    }

    /// @notice Base-only path, layer OFF (second paymaster, identical
    ///         policy, no reservation contract) — the no-layer baseline
    ///         for the delta. Fresh setUp, cold path, same method.
    function test_gas_validateAndPostOpWithoutReservation() public {
        (uint256 validateOff, bytes memory ctxOff) = _measureValidate(
            paymaster2, buildUserOpForPaymaster(address(paymaster2), user2, policyId2), keccak256("gas-off")
        );
        uint256 postOpOff = _measurePostOp(paymaster2, ctxOff, COST);
        emit log_named_uint("validate WITHOUT reservation (base-only)", validateOff);
        emit log_named_uint("postOp WITHOUT reservation (base-only)", postOpOff);

        assertLt(validateOff, paymaster2.VALIDATION_GAS_FLOOR(), "baseline fits the 300k floor");
        assertLt(postOpOff, paymaster2.POST_OP_GAS_FLOOR(), "baseline fits the 500k floor");
    }

    /// @notice With-stream split path, layer ON: the most expensive
    ///         realistic settlement (stream debit + registry record +
    ///         reservation settle + defender reporting) must still fit
    ///         the 500k postOp floor.
    function test_gas_postOpWithStreamAndReservationFitsFloor() public {
        // Phase 8.5.10 (CH-44): the stream must be linked before
        // binding, and this file's fixture must stay link-free (the
        // reservation ownership check reads the raw link) — so the
        // stream test runs on a fresh unit with a pre-linked stream.
        (GasPassPaymaster pmU, , bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether

        bytes32 h1 = keccak256("gas-stream");
        reservation.reserve(h1, idU, user, WORST, streamId, block.timestamp + 600);
        (uint256 validateOn, bytes memory ctxOn) =
            _measureValidate(pmU, buildUserOpForPaymaster(address(pmU), user, idU), h1);
        uint256 postOpOn = _measurePostOp(pmU, ctxOn, COST);
        emit log_named_uint("validate WITH reservation (with-stream)", validateOn);
        emit log_named_uint("postOp WITH reservation (with-stream)", postOpOn);

        assertLt(validateOn, paymaster.VALIDATION_GAS_FLOOR(), "validate must fit the 300k floor");
        assertLt(postOpOn, paymaster.POST_OP_GAS_FLOOR(), "postOp must fit the 500k floor");
    }
}
