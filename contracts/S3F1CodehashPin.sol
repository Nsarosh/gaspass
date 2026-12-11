// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title S3F1 Architecture B — immutable codehash pin (ISOLATED PROTOTYPE)
/// @notice Phase 8.5.29, Task A (Sergeant 1). Local only, $0, no deploy,
///         no production-contract change. This file is NEW and standalone:
///         it is NOT imported by any production contract. It implements
///         exactly the two enforcement points of Architecture B
///         (8.5.22 §5.2; 8.5.23 B/D investigation §1) so the mechanism,
///         gas cost, and size cost can be measured in isolation:
///           (1) setter prevention — `requirePinnedController` reverts
///               unless the candidate is address(0) ("no streams
///               configured") or its runtime codehash equals the pin;
///           (2) debit-path defence-in-depth — `isPinnedController` /
///               `mustFallbackToBase` let the debit path fall back to
///               base (recorded, bounded) on a pin mismatch instead of
///               reverting — a revert here would reintroduce exactly
///               the drain the pin exists to close.
///         The pin itself is a `bytes32` VALUE supplied by the caller:
///         in production it is the codehash of the audited
///         `GasStreamController` deployment (per-deployment value —
///         the controller's immutable `registry` address is embedded
///         in its runtime code, so two deployments against different
///         registries have DIFFERENT codehashes; see test B6).
///         A MUTABLE pin is NOT B: if the owner can update the pin, a
///         compromised owner key can pin a rogue controller's codehash
///         and the pin enforces the attacker's choice. The pin must be
///         a compile-time constant (lib form (i)) or a set-once +
///         frozen slot (paymaster form (ii)), never owner-settable.
///         Integration status: NOT integrated. The paymaster setter
///         (`GasPassPaymaster.setStreamController`, L1397) still
///         accepts any contract with code; the lib debit path
///         (`debitStream`) has no pin check. Integrating the setter
///         check needs a slimming pass first: the paymaster has
///         1,056 B of EIP-170 margin (23,520 / 24,576 B, MEASURED;
///         the 24,562 B figure in earlier phases is retired) and the
///         check costs more than that in isolation (see
///         `S3F1SetterPinned` vs `S3F1SetterPlain` sizes, measured in
///         the B test file). The debit-path check is lib-only
///         (paymaster +0 B). The transient integrated experiment
///         (Phase 4b of the S3F1 report) patches the lib with a
///         constant pin for one rig, measures, and restores it.
library S3F1CodehashPin {
    error ControllerCodehashMismatch(address controller, bytes32 actual, bytes32 pinned);
    error ControllerHasNoCode(address controller);

    /// @notice Raw `extcodehash`. Returns bytes32(0) only for a
    ///         NONEXISTENT account; an existing codeless account
    ///         (funded EOA) returns keccak256("") (EIP-1052), which
    ///         still fails the pin comparison and reverts as a
    ///         mismatch rather than `ControllerHasNoCode`.
    function codehashOf(address controller) internal view returns (bytes32 h) {
        assembly {
            h := extcodehash(controller)
        }
    }

    /// @notice Debit-path predicate: true iff `controller` is a
    ///         contract whose runtime codehash equals `pinned`.
    ///         address(0) is NOT pinned (it means "no streams").
    function isPinnedController(address controller, bytes32 pinned) internal view returns (bool) {
        if (controller == address(0)) return false;
        return codehashOf(controller) == pinned;
    }

    /// @notice Debit-path fallback predicate: true iff the debit path
    ///         must fall back to base instead of calling the
    ///         controller. The caller MUST fall back (return 0 +
    ///         event), NOT revert.
    function mustFallbackToBase(address controller, bytes32 pinned) internal view returns (bool) {
        return !isPinnedController(controller, pinned);
    }

    /// @notice Setter guard (B enforcement point 1). Reverts unless
    ///         the candidate is address(0) or its codehash equals the
    ///         pin. Replaces/augments the existing `_requireHasCode`
    ///         check in `setStreamController`.
    function requirePinnedController(address controller, bytes32 pinned) internal view {
        if (controller == address(0)) return;
        bytes32 actual = codehashOf(controller);
        if (actual == bytes32(0)) revert ControllerHasNoCode(controller);
        if (actual != pinned) revert ControllerCodehashMismatch(controller, actual, pinned);
    }
}

/// @notice External wrapper so `vm.expectRevert` can observe the
///         setter guard (an internal library call reverts at the same
///         depth as the test and cannot be caught by the cheatcode).
contract S3F1PinGuardCaller {
    function requirePinned(address controller, bytes32 pin) external view {
        S3F1CodehashPin.requirePinnedController(controller, pin);
    }
}

/// @notice Minimal setter WITHOUT the pin check (the production shape:
///         code-existence only). Size baseline for the check.
contract S3F1SetterPlain {
    address public streamController;

    error NoCode(address candidate);

    function setStreamController(address c) external {
        if (c != address(0) && c.code.length == 0) revert NoCode(c);
        streamController = c;
    }
}

/// @notice Minimal setter WITH the pin check (B enforcement point 1).
///         `PINNED` is a placeholder compile-time value — the size
///         measurement is what matters here, not the value. Compare
///         deployed size against `S3F1SetterPlain` (see the B test).
contract S3F1SetterPinned {
    address public streamController;

    /// @dev Placeholder pin value (codehash of an audited controller
    ///      deployment). In production this is the measured codehash
    ///      of the deployed `GasStreamController` against the live
    ///      registry — a per-deployment constant, never owner-settable.
    bytes32 public constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    error NoCode(address candidate);
    error CodehashMismatch(address candidate, bytes32 actual, bytes32 pinned);

    function setStreamController(address c) external {
        if (c == address(0)) {
            streamController = c;
            return;
        }
        bytes32 actual = S3F1CodehashPin.codehashOf(c);
        if (actual == bytes32(0)) revert NoCode(c);
        if (actual != PINNED) revert CodehashMismatch(c, actual, PINNED);
        streamController = c;
    }
}

/// @notice Gas-metering helper: a NORMAL contract (not the test
///         contract). `gasleft()` metering of calls originating
///         directly from the test contract is PROVEN unreliable in
///         this environment (8.5.23 S3 report §12); all view-cost
///         measurements go through a helper like this one. The first
///         call is cold, the second warm.
contract S3F1PinMeter {
    function measureCheck(address controller, bytes32 pin)
        external
        view
        returns (uint256 cold, uint256 warm)
    {
        uint256 g0 = gasleft();
        bool a = S3F1CodehashPin.isPinnedController(controller, pin);
        cold = g0 - gasleft();
        g0 = gasleft();
        bool b = S3F1CodehashPin.isPinnedController(controller, pin);
        warm = g0 - gasleft();
        require(a == b, "pin predicate must be deterministic");
    }
}
