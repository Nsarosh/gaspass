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

    /// @notice C5 probe 1 — MEASUREMENT: with a codeless-registry
    ///         controller, does a validated stream op fall back via the
    ///         D2-R revoke event? (If yes, the widening fires for a
    ///         validated op and validation does not exclude it.)
    function test_S2_widening_codelessRegistryController_fallsBackViaRevokeEvent() public {
        (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB) = _freshBadUnit();

        uint256 spentBefore = scB.getStream(sidB).spent;
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // The op VALIDATED (it executed: settled mark true) and postOp
        // fell back through the D2-R branch — the registry cause of the
        // selector, not a revoke.
        assertTrue(pmB.settled(hash), "op reached postOp: validation passed with codeless controller registry");
        assertEq(_countTopic(logs, SPEND), 1, "one SpendSettled: charge recorded base-only");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one StreamSpenderRevokedFallbackToBase event");
        assertEq(_countTopic(logs, POSTOP_REVERT_REASON), 0, "no postOp revert");
        assertEq(scB.getStream(sidB).spent, spentBefore, "stream quota untouched (never debited)");
    }

    /// @notice C5 probe 2 — MEASUREMENT: no runtime gate excludes the
    ///         misconfiguration. `setStreamController` accepts a
    ///         controller whose registry pointer is an EOA, and the
    ///         controller exposes no `setRegistry` (immutable pointer).
    function test_S2_widening_noRuntimeRegistryCheckOnController() public {
        address eoaRegistry = makeAddr("eoa-registry-2");
        GasStreamController bad = new GasStreamController(address(ownerAccount), eoaRegistry);

        GasPassPaymaster pm3 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        // Unfunded/unbound: pointers not frozen. Must NOT revert:
        // setStreamController checks only that the controller HAS code
        // (CH-43), never what registry it points at.
        pm3.setStreamController(address(bad));
        assertEq(address(pm3.streamController()), address(bad), "misconfigured controller accepted");

        // The controller's registry pointer is immutable: no setter exists.
        (bool ok,) = address(bad).call(
            abi.encodeWithSelector(bytes4(keccak256("setRegistry(address)")), address(registry))
        );
        assertFalse(ok, "no setRegistry function exists on the controller");
        assertEq(bad.registry(), eoaRegistry, "controller registry pointer is the EOA (locked in)");
    }
}
