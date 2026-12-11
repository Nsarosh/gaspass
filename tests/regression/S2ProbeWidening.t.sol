// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";

/// @notice S2 PROBE — Phase 8.5.52, D-2 condition C5.
///         Measures (not argues) the `onlyPolicyPaymaster` widening on the
///         D2-R tree: `spendFromStream` reverts `CallerNotPolicyPaymaster`
///         not only when the spender was revoked, but also when the stream
///         controller's registry pointer is unset/codeless. The 8.5.36
///         dismissal ("unreachable in the honest deployment: registry
///         pointer frozen after binding; validation itself reads the
///         registry") is re-checked here by EXECUTION:
///         - Probe 1: a controller deployed with registry = an EOA (no
///           code) is wired into a full unit; a stream op is run through
///           the EntryPoint. If validation passes and postOp falls back
///           via `StreamSpenderRevokedFallbackToBase`, the widening is
///           REAL for a validated op and validation does NOT exclude the
///           registry cause (validation reads the PAYMASTER's registry,
///           not the controller's).
///         - Probe 2: no runtime check excludes it — `setStreamController`
///           accepts the misconfigured controller, and the controller has
///           no `setRegistry` (the pointer is immutable, so a wrong
///           pointer at deploy time is locked in, not fixable).
///         This file is a MEASUREMENT probe, not a pin and not part of
///         the D2-R delta. It stays in the isolated tree only.
contract S2ProbeWideningTest is Phase8518R23PauseFixTest {
    /// @dev Fresh unit modeled on the rig's `_freshUnit`, but the stream
    ///      controller is deployed with registry = an EOA (no code).
    function _freshBadUnit() internal returns (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB) {
        address eoaRegistry = makeAddr("eoa-registry");
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        scB = new GasStreamController(address(ownerAccount), eoaRegistry);
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(scB), address(this), guardian, 900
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
        assertEq(created, idB, "bad-unit preview went stale");
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    /// @notice C5 probe 1 — FLIPPED 8.5.96: the widening is closed
    ///         at deploy time. A controller with a codeless registry
    ///         pointer cannot even be constructed
    ///         (`RegistryHasNoCode`, Phase 8.5.54 C5), so no validated
    ///         op can ever reach the D2-R fallback via the registry
    ///         cause. (Pre-fix probe asserted the fallback fired.)
    function test_S2_widening_codelessRegistryController_rejectedAtDeploy() public {
        address eoaRegistry = makeAddr("eoa-registry");
        vm.expectRevert(
            abi.encodeWithSelector(GasStreamController.RegistryHasNoCode.selector, eoaRegistry)
        );
        new GasStreamController(address(ownerAccount), eoaRegistry);
    }

    /// @notice C5 probe 2 — FLIPPED 8.5.96: runtime gates DO exclude
    ///         the misconfiguration now. Construction with an EOA
    ///         registry reverts (above), and `setStreamController`
    ///         rejects any controller whose codehash is not the pin
    ///         (here: an honest controller deployed against a
    ///         different registry). The registry pointer remains
    ///         immutable (no `setRegistry`).
    function test_S2_widening_runtimeRegistryCheckOnController() public {
        GasPassRegistry otherRegistry = new GasPassRegistry();
        GasStreamController bad = new GasStreamController(address(ownerAccount), address(otherRegistry));

        GasPassPaymaster pm3 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ControllerCodehashMismatch.selector, address(bad))
        );
        pm3.setStreamController(address(bad));
        assertEq(address(pm3.streamController()), address(stream), "misconfigured controller NOT installed");

        (bool ok,) = address(bad).call(
            abi.encodeWithSelector(bytes4(keccak256("setRegistry(address)")), address(registry))
        );
        assertFalse(ok, "no setRegistry function exists on the controller");
        assertEq(bad.registry(), address(otherRegistry), "controller registry pointer is immutable");
    }
}
