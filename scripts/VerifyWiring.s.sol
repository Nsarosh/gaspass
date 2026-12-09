// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";

/// @notice Minimal read-only views of a paymaster unit's wiring, used
///         only by the deploy-time verification below. None of these
///         calls moves funds or changes state.
interface IPaymasterWiring {
    function registry() external view returns (address);
    function defender() external view returns (address);
    function streamController() external view returns (address);
    function reservation() external view returns (address);
    function boundPolicyId() external view returns (bytes32);
}

interface IDefenderWiring {
    function registry() external view returns (address);
    function policyId() external view returns (bytes32);
}

interface IStreamControllerWiring {
    function registry() external view returns (address);
}

interface IReservationWiring {
    function registry() external view returns (address);
    function streamController() external view returns (address);
    function paymaster() external view returns (address);
}

interface IRegistryWiring {
    function getPolicyPaymaster(bytes32 policyId) external view returns (address);
    function policyExists(bytes32 policyId) external view returns (bool);
}

/// @title VerifyWiringLib
/// @notice Phase 8.5.13 (CH-43) — the wiring attestation as an
///         internal library, so deploy scripts can run the check
///         WITHOUT deploying a helper contract (the functions inline
///         into the caller); the `VerifyWiring` Script contract below
///         is the CLI + test-facing wrapper over the same logic.
///         This mirrors the Phase 8.5.10 (CH-47) precedent
///         (`VerifyLibraryLinkLib`): Closer 12 found `VerifyWiring`
///         was invoked by NO deploy script and mentioned NOWHERE in
///         the deployment runbook, so the attestation existed but
///         nothing enforced it. `DeployPerPolicyUnit.deployUnit` now
///         calls `VerifyWiringLib.verify` after wiring (step 5) and
///         after binding (step 8) — a deploy cannot complete without
///         a wiring verification pass. The checks themselves are
///         unchanged from the 8.5.10 script (see the contract doc
///         below); only the call shape moved into the library.
library VerifyWiringLib {
    /// @notice A wiring consistency check failed; `reason` names it.
    /// @dev Same signature as `VerifyWiring.WiringCheckFailed`, so
    ///      the selector — and therefore every test revert match —
    ///      is identical whichever declaration the revert comes from.
    error WiringCheckFailed(string reason);

    /// @notice Verify one deployed paymaster unit. Returns true iff
    ///         every check passes; reverts otherwise.
    function verify(address paymasterAddr) internal view returns (bool) {
        IPaymasterWiring pm = IPaymasterWiring(paymasterAddr);
        address registryAddr = pm.registry();
        address defenderAddr = pm.defender();
        address controllerAddr = pm.streamController();
        address reservationAddr = pm.reservation();
        bytes32 bound = pm.boundPolicyId();

        // 1. Every configured pointer must be a contract.
        if (registryAddr == address(0) || registryAddr.code.length == 0) {
            revert WiringCheckFailed("registry missing or codeless");
        }
        if (defenderAddr != address(0) && defenderAddr.code.length == 0) {
            revert WiringCheckFailed("defender codeless");
        }
        if (controllerAddr != address(0) && controllerAddr.code.length == 0) {
            revert WiringCheckFailed("stream controller codeless");
        }
        if (reservationAddr != address(0) && reservationAddr.code.length == 0) {
            revert WiringCheckFailed("reservation codeless");
        }

        // 2. The defender must read the same registry as the paymaster.
        if (defenderAddr != address(0)) {
            if (IDefenderWiring(defenderAddr).registry() != registryAddr) {
                revert WiringCheckFailed("defender registry mismatch");
            }
        }

        // 3. The stream controller must read the same registry.
        if (controllerAddr != address(0)) {
            if (IStreamControllerWiring(controllerAddr).registry() != registryAddr) {
                revert WiringCheckFailed("stream controller registry mismatch");
            }
        }

        // 4. The reservation (if any) must agree on registry, stream
        //    controller, and paymaster.
        if (reservationAddr != address(0)) {
            IReservationWiring res = IReservationWiring(reservationAddr);
            if (res.registry() != registryAddr) {
                revert WiringCheckFailed("reservation registry mismatch");
            }
            if (res.streamController() != controllerAddr) {
                revert WiringCheckFailed("reservation stream controller mismatch");
            }
            if (res.paymaster() != paymasterAddr) {
                revert WiringCheckFailed("reservation paymaster mismatch");
            }
        }

        // 5. If a policy is bound, the registry must know it and name
        //    this paymaster, and the defender must be bound to it.
        if (bound != bytes32(0)) {
            IRegistryWiring reg = IRegistryWiring(registryAddr);
            if (!reg.policyExists(bound)) {
                revert WiringCheckFailed("registry does not know bound policy");
            }
            if (reg.getPolicyPaymaster(bound) != paymasterAddr) {
                revert WiringCheckFailed("registry names a different paymaster for bound policy");
            }
            if (defenderAddr != address(0)) {
                if (IDefenderWiring(defenderAddr).policyId() != bound) {
                    revert WiringCheckFailed("defender bound to a different policy");
                }
            }
        }

        return true;
    }
}

/// @title VerifyWiring
/// @notice Phase 8.5.10 (CH-43, option (b)) — deploy-time wiring
///         attestation for a GasPassPaymaster unit.
///
///         WHY THIS EXISTS: the Change 8 freeze makes pre-binding
///         pointer choices permanent once the unit is bound+funded,
///         and the 8.5.9 deviation justification ("no funds committed
///         before binding") is UNSOUND — `depositToEntryPoint` is
///         ungated before binding, so a funded-but-unbound unit CAN
///         hold live funds, and a bound-but-unfunded unit CAN be
///         re-pointed at a registry that knows nothing of its policy
///         and then funded into the broken state (Gate D §3, Change 8).
///         The corrected trust assumption is: **the owner is trusted
///         until the unit is bound+funded**. This script is the
///         attestation that must run — and PASS — after wiring and
///         before the unit is treated as deployable, so a wrong
///         pre-binding choice cannot be silently locked in.
///
///         WHAT IT CHECKS (all reads, no state changes):
///           1. Every configured pointer has code (no EOA / 0-code).
///           2. The defender reads the SAME registry as the paymaster
///              (catches Gate D window 1: registry re-pointed while
///              the defender still points at the old registry).
///           3. The stream controller reads the SAME registry.
///           4. The reservation (if configured) reads the SAME
///              registry and names THIS paymaster (and the same
///              stream controller).
///           5. If a policy is bound: the registry knows it AND names
///              THIS paymaster, and the defender's immutable policyId
///              IS the bound policy (catches Gate D window 2: bound
///              unit re-pointed at a fresh registry).
///
///         WHAT IT CANNOT CHECK: two distinct deployments of the SAME
///         audited bytecode are indistinguishable on-chain (a fresh
///         `GasPassRegistry` has the same runtime code as the audited
///         one — the registry carries no immutables). A re-point to an
///         identical-but-wrong registry is therefore caught only by
///         the CONSISTENCY checks above (defender / controller /
///         reservation / bound-policy agreement), not by a codehash.
///         The deployment record must additionally pin the intended
///         registry ADDRESS (see docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md
///         §5); this script verifies the unit is self-consistent,
///         the record verifies it is the INTENDED unit.
///
///         USAGE (read-only, no broadcast):
///           `forge script scripts/VerifyWiring.s.sol --rpc-url <url>`
///         with `GASPASS_PAYMASTER` set to the unit's address, or
///         call `verify(paymaster)` from a test / another script.
///         Any failure REVERTS with `WiringCheckFailed(reason)`.
contract VerifyWiring is Script {
    /// @notice A wiring consistency check failed; `reason` names it.
    error WiringCheckFailed(string reason);

    /// @notice Verify one deployed paymaster unit. Returns true iff
    ///         every check passes; reverts otherwise.
    /// @dev Thin wrapper over `VerifyWiringLib.verify` — the checks
    ///      live in the library so deploy scripts can call them
    ///      without deploying this contract (Phase 8.5.13, CH-43).
    function verify(address paymasterAddr) external view returns (bool) {
        return VerifyWiringLib.verify(paymasterAddr);
    }

    /// @notice `forge script` entrypoint: verify the paymaster in
    ///         `GASPASS_PAYMASTER`. Read-only; no broadcast.
    /// @dev Phase 8.5.48 (W1): `run()` calls `VerifyWiringLib.verify`
    ///      DIRECTLY. The previous shape — `this.verify(paymasterAddr)`
    ///      — made `forge script` (Foundry 1.10.1) revert with
    ///      "Usage of `address(this)` detected in script contract.
    ///      Script contracts are ephemeral and their addresses should
    ///      not be relied upon." (8.5.47 rehearsal evidence:
    ///      off-verifywiring-unit.log). The external `verify()` wrapper
    ///      below is kept for tests / other scripts; the script
    ///      entrypoint no longer goes through it.
    function run() external view {
        address paymasterAddr = vm.envAddress("GASPASS_PAYMASTER");
        VerifyWiringLib.verify(paymasterAddr);
    }
}
