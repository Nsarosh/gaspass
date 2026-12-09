// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @notice Mock controller whose `registry()` points at a codeless
///         address (the 8.5.52 Probe 1 shape), used to exercise the
///         validation-time binding check without deploying a real
///         controller with an EOA registry (the constructor check (b)
///         forbids that). The other reads look honest — the binding
///         check runs first, so they are never reached.
contract MockCodelessRegistryController {
    address public immutable registry;

    constructor(address registry_) {
        registry = registry_;
    }

    function isStreamInactive(bytes32) external pure returns (bool) {
        return false;
    }

    function authorizedSpenders(address) external pure returns (bool) {
        return true;
    }

    function accruedQuota(bytes32) external pure returns (uint256) {
        return 100 ether;
    }

    function spendFromStream(bytes32, uint256) external pure {
        revert("mock never pays");
    }
}

/// @notice S2 C5 CHECK — Phase 8.5.54. Probes asserting the runtime
///         registry check closes the 8.5.52 C5 gap (the
///         `onlyPolicyPaymaster` widening dismissal's mechanism was
///         wrong as written: validation reads the PAYMASTER's
///         registry, never the CONTROLLER's, so a controller deployed
///         with registry = an EOA let a VALIDATED op fall back via
///         the D2-R revoke event).
///
///         The check is twofold, both measured in this tree:
///           (a-lib) `GasPassPaymasterLib._streamWiringStatus`
///                   verifies the BINDING the controller's registry
///                   reports for the op's policy — the exact
///                   precondition `onlyPolicyPaymaster` enforces at
///                   postOp (`getPolicyPaymaster(policyId) == this
///                   paymaster`). A codeless registry, a binding
///                   naming another paymaster, or an unreadable
///                   binding all fail validation, so no validated op
///                   can reach the D2-R fallback via a registry
///                   cause. A post-validation SPENDER revoke still
///                   falls back via D2-R exactly as designed (the
///                   binding still names this paymaster — only the
///                   switch changed). Pointer equality with the
///                   paymaster's registry was evaluated and REJECTED
///                   as the check: it breaks legitimate adversarial
///                   fixtures (N8, CH48) whose registry pointer is a
///                   forwarding mock while the binding it reports is
///                   correct. The binding check is strictly the
///                   postOp precondition, so it cannot be weaker
///                   than the enforcement it guards.
///           (b)     `GasStreamController` constructor rejects a
///                   codeless registry (`RegistryHasNoCode`) — init
///                   code only, zero runtime-size cost.
///         EVALUATED AND REMOVED:
///           (c)     `GasPassPaymaster` constructor rejecting a
///                   controller whose registry differs — implemented,
///                   measured (+0 runtime bytes, init only) and then
///                   REMOVED: it breaks the same adversarial
///                   fixtures (N8, CH46, CH48) that deliberately
///                   construct registry-mismatched units with
///                   forwarding mock registries. Test C5f records the
///                   removal as passing documentation.
///         RESIDUAL (documented, not hidden — CLOSED for the setter
///         path in 8.5.59): the runtime `setStreamController` setter
///         did NOT carry the check in the C5 tree — the Solidity-form
///         check costs +189 B and puts the paymaster 175 B over
///         EIP-170 (measured, log 03). A misconfigured controller
///         could still be WIRED; it could never VALIDATE (C5b/C5c),
///         so no validated op could fall back. On the MERGED tree
///         the setter pin (8.5.30/8.5.31, merged 8.5.58) closes
///         this residual at install time: the setter now rejects
///         any controller whose codehash is not the rig pin
///         (`ControllerCodehashMismatch`) — see C5d, updated in
///         8.5.59 to assert the rejection. The CONSTRUCTOR path
///         (C5f) remains unchecked by design; validation (C5b/C5c)
///         is the gate there.
///         This file is a MEASUREMENT probe, not a pin. It stays in
///         the isolated tree only.
contract S2C5CheckTest is Phase8518R23PauseFixTest {
    /// @dev Fresh unit modeled on the rig's `_freshUnit`, but the
    ///      paymaster is CONSTRUCTED with `wired_` as its stream
    ///      controller — the controller under test. The stream itself
    ///      lives on a correctly-wired controller, so only the
    ///      binding check can block the unit. Returns the paymaster,
    ///      policy id, the stream's (good) controller and the stream
    ///      id.
    ///      Phase 8.5.59: wired via the CONSTRUCTOR, not the setter.
    ///      The merged tree's setter pin (8.5.30/8.5.31, merged
    ///      8.5.58) rejects any controller whose codehash is not the
    ///      rig pin, so a misconfigured controller can no longer be
    ///      installed through `setStreamController` at all (C5d);
    ///      the constructor path (C5f: unchecked by design) is the
    ///      remaining wiring route, and validation (C5b/C5c) is the
    ///      gate there.
    function _freshUnitWithController(address wired_)
        internal
        returns (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB)
    {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        scB = new GasStreamController(address(ownerAccount), address(registry));
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), wired_, address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        idB = defB.policyId();
        vm.prank(address(ownerAccount));
        sidB = scB.createStream(
            idB, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scB.setSpender(address(pmB), true);
        pmB.setStream(idB, address(ownerAccount), sidB);
        vm.warp(block.timestamp + 100);
        scB.checkpointStream(sidB);
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(pmB);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, idB, "unit preview went stale");
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    /// @dev Fresh unit whose wired controller points at a SECOND LIVE
    ///      registry (has code, wrong registry — the general case
    ///      beyond the codeless EOA shape). The policy lives on the
    ///      paymaster's registry, so the wrong registry reports no
    ///      binding for it. Passes the deploy-time constructor check
    ///      (b) — the registry HAS code — so only the validation-time
    ///      binding check (a-lib) can block it.
    function _freshWrongRegistryUnit()
        internal
        returns (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB)
    {
        GasPassRegistry registry2 = new GasPassRegistry();
        GasStreamController badSc = new GasStreamController(address(ownerAccount), address(registry2));
        return _freshUnitWithController(address(badSc));
    }

    /// @notice C5a — the controller constructor rejects a codeless
    ///         registry at deploy time (check (b)). The 8.5.52 Probe 1
    ///         shape (registry = EOA) can no longer even be deployed.
    function test_C5a_controllerConstructor_rejectsCodelessRegistry() public {
        address eoaRegistry = makeAddr("eoa-registry-c5a");
        vm.expectRevert(
            abi.encodeWithSelector(GasStreamController.RegistryHasNoCode.selector, eoaRegistry)
        );
        new GasStreamController(address(ownerAccount), eoaRegistry);
    }

    /// @notice C5b — a controller whose `registry()` is codeless
    ///         fails validation with the exact mismatch error (check
    ///         (a-lib), codeless branch). Direct
    ///         `validatePaymasterUserOp` call from the EntryPoint,
    ///         V5 pattern. NOTE: maxCost 0.0005 ether (< δ) — the
    ///         funding check (2b) runs before checks 8-10, and on
    ///         this prank-simulation path a maxCost above δ would
    ///         trip `UnaccountedSurplus` first.
    function test_C5b_codelessRegistry_validationRevertsRegistryMismatch() public {
        address eoaRegistry = makeAddr("eoa-registry-c5b");
        MockCodelessRegistryController mock = new MockCodelessRegistryController(eoaRegistry);
        (GasPassPaymaster pmB, bytes32 idB,, bytes32 sidB) = _freshUnitWithController(address(mock));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.StreamControllerRegistryMismatch.selector, sidB, eoaRegistry, address(0)
            )
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
    }

    /// @notice C5c — a controller wired to a DIFFERENT LIVE registry
    ///         never validates: direct validation reverts
    ///         `StreamControllerInvalid` (the wrong registry reports
    ///         no binding for the policy), and through the real
    ///         EntryPoint the whole bundle reverts on validation, so
    ///         NO validated op exists to fall back via the D2-R
    ///         revoke event. No charge, no SpendSettled, no fallback
    ///         event, stream quota untouched, nonce NOT consumed.
    function test_C5c_wrongLiveRegistry_opNeverValidates_noFallbackEvent() public {
        (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB) = _freshWrongRegistryUnit();
        uint256 spentBefore = scB.getStream(sidB).spent;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        uint256 depBefore = entryPoint.balanceOf(address(pmB));

        vm.prank(ENTRYPOINT);
        vm.expectRevert(GasPassPaymasterLib.StreamControllerInvalid.selector);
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
        assertEq(scB.getStream(sidB).spent, spentBefore, "stream quota untouched");
        assertEq(entryPoint.balanceOf(address(pmB)), depBefore, "deposit unchanged: no charge on validation failure");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed");
    }

    /// @notice C5d — the C5d residual is CLOSED on the merged tree:
    ///         the setter pin (8.5.30/8.5.31, merged 8.5.58) makes
    ///         `setStreamController` REJECT a wrong-registry
    ///         controller at install time
    ///         (`ControllerCodehashMismatch`), so the misconfiguration
    ///         can no longer even be WIRED through the setter — the
    ///         old premise ("the setter still accepts it") is false.
    ///         The wired controller is left unchanged, and validation
    ///         (C5b/C5c) remains the gate for the constructor path
    ///         (C5f), which the pin does not cover.
    function test_C5d_setterRejectsWrongRegistryController() public {
        GasStreamController bad = new GasStreamController(address(ownerAccount), address(stream));
        GasPassPaymaster pm3 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ControllerCodehashMismatch.selector, address(bad))
        );
        pm3.setStreamController(address(bad));
        assertEq(address(pm3.streamController()), address(stream), "setter rejection leaves the wired controller unchanged");
    }

    /// @notice C5e — CONTROL: a correctly wired unit still settles
    ///         via the stream (the check does not break the honest
    ///         path). Stream quota moves: the debit is a real stream
    ///         debit, not base-only.
    function test_C5e_correctlyWiredUnit_stillSettlesViaStream() public {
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
        _verifyC5eSettled(
            pmB, scB, sidB, hash, depBefore, spentBefore, beneficiaryBefore, streamSpentBefore, vm.getRecordedLogs()
        );
    }

    /// @dev C5e assertion tail, split out so the test function stays
    ///      under the stack limit (same pattern as `_verifyR3Settled`
    ///      in the D2-R battery). `_assertSettled` is bound to the
    ///      rig's paymaster; this control runs against the fresh
    ///      unit's pmB, so the same settlement assertions are
    ///      spelled out here.
    function _verifyC5eSettled(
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

    /// @notice C5f — RESIDUAL, documented as passing: the paymaster
    ///         CONSTRUCTOR accepts a controller whose registry differs
    ///         from the unit's registry. A deploy-time constructor
    ///         check was implemented, measured (+0 runtime bytes) and
    ///         REMOVED: it breaks legitimate adversarial fixtures
    ///         (N8, CH46, CH48) that deliberately construct
    ///         registry-mismatched units with forwarding mock
    ///         registries. The validation-time binding check (C5b/C5c)
    ///         is the gate for every path that can produce a validated
    ///         op.
    function test_C5f_residual_paymasterConstructorAcceptsMismatchedController() public {
        GasStreamController bad = new GasStreamController(address(ownerAccount), address(stream));
        GasPassPaymaster pm3 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(bad), address(this), guardian, 900
        );
        assertEq(address(pm3.streamController()), address(bad), "RESIDUAL: constructor does not check the binding; validation is the gate");
    }
}
