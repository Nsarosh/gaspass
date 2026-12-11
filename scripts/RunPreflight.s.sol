// SPDX-License-Identifier: MIT
// 8.5.48 (M5) — ISOLATED implementation. Lives ONLY in
// ~/workspace/8548-fixtime/s1/. NOT merged into the repo; no deploy, no
// broadcast, no live transaction. The StreamControllerPreflight library
// below is the 8.5.39 S2 checker
// (~/workspace/8539-preflight/scratch/s2-preflight/tests/StreamControllerPreflight.t.sol,
// SHA-256 2c73763014011adc58d348436394709821d9f66acb9ef186467925ee0e821eac)
// reproduced BYTE-IDENTICAL (verified: library + interface blocks match
// the 8.5.39 source exactly; see S1 report §M5). The RunPreflight
// wrapper is this phase's own implementation: it feeds the library
// values from the deployment record + operator-declared env vars.
// Inputs are operator-declared (record values + GASPASS_STREAMS_ENABLED
// flag), never read back from the chain as their own expected value.
//
// DEVIATION FROM THE 8.5.47 REFERENCE (deliberate, reviewable): the
// reference wrapper read GASPASS_STREAMS_ENABLED with a default of
// false (_envBoolOr), while its own doc called the var REQUIRED. This
// implementation uses _requiredEnvBool (M1): a missing flag reverts
// MissingConfig, so the preflight can never silently assume
// streams-off. All 7 checks are unchanged.

pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";

/// @notice Minimal controller surface the preflight needs: the immutable
///         registry binding. (The full controller interface is not needed.)
interface IPreflightController {
    function registry() external view returns (address);
}

/// @notice Fail-closed deployment-preflight checker for the streamController
///         wiring. Pure/view logic only: it reads on-chain state and compares
///         it against OPERATOR-DECLARED expected values. It deploys nothing,
///         writes nothing, and signs nothing. (Byte-identical to 8.5.39 S2.)
library StreamControllerPreflight {
    error StreamsEnabledButZeroController();
    error StreamsDisabledButControllerWired(address wired);
    error ControllerHasNoCode(address controller);
    error ControllerAddressMismatch(address reservationWired, address paymasterWired, address expected);
    error ControllerRegistryMismatch(address controllerRegistry, address expectedRegistry);
    error ControllerCodehashMismatch(bytes32 actual, bytes32 expected);
    error ReservationRegistryMismatch(address reservationRegistry, address expectedRegistry);
    error PaymasterRegistryMismatch(address paymasterRegistry, address expectedRegistry);

    struct Inputs {
        bool streamsEnabled; // operator-declared deployment intent
        address expectedRegistry; // operator-declared, from the deployment record
        address expectedController; // operator-declared; address(0) iff streams off
        bytes32 expectedCodehash; // operator-declared, C1 §5.3 derivation; bytes32(0) iff streams off
        address reservation; // deployed reservation (must be nonzero)
        address paymaster; // deployed paymaster, or address(0) to skip paymaster checks
    }

    /// @notice Run every check in order. Reverts on the FIRST failure with a
    ///         specific error. Returns true only if every check passes.
    function check(Inputs memory inp) internal view returns (bool) {
        SponsorshipReservation reservation = SponsorshipReservation(inp.reservation);
        address resController = address(reservation.streamController());
        address payController = inp.paymaster == address(0)
            ? address(0)
            : address(GasPassPaymaster(payable(inp.paymaster)).streamController());

        // 1. Config consistency, streams-ON direction: a zero controller
        //    with streams enabled is a fail-closed deployment error.
        if (inp.streamsEnabled && resController == address(0)) {
            revert StreamsEnabledButZeroController();
        }
        // 2. Config consistency, streams-OFF direction: a wired controller
        //    with streams disabled contradicts the declared configuration.
        if (!inp.streamsEnabled && resController != address(0)) {
            revert StreamsDisabledButControllerWired(resController);
        }
        if (!inp.streamsEnabled && payController != address(0)) {
            revert StreamsDisabledButControllerWired(payController);
        }
        // Streams OFF + zero everywhere: nothing further to validate.
        if (!inp.streamsEnabled) return true;

        // 3. The wired controller must be a contract (catches EOA / wrong
        //    address substitution at the reservation layer, which has no
        //    constructor code check of its own).
        if (resController.code.length == 0) revert ControllerHasNoCode(resController);
        // 4. Reservation and paymaster must agree with each other AND with
        //    the operator-declared expected controller (substitution check).
        if (resController != inp.expectedController || payController != inp.expectedController) {
            revert ControllerAddressMismatch(resController, payController, inp.expectedController);
        }
        // 5. The controller must be bound to the expected registry
        //    (its single immutable). A controller deployed against a
        //    different registry fails here even if its codehash matches.
        address controllerRegistry = IPreflightController(inp.expectedController).registry();
        if (controllerRegistry != inp.expectedRegistry) {
            revert ControllerRegistryMismatch(controllerRegistry, inp.expectedRegistry);
        }
        // 6. On-chain EXTCODEHASH must equal the independently derived
        //    expected hash (C1 §5.3: artifact + registry at the 4 immutable
        //    slots -> keccak256). Missing expected hash fails closed.
        if (inp.expectedCodehash == bytes32(0)) {
            revert ControllerCodehashMismatch(inp.expectedController.codehash, inp.expectedCodehash);
        }
        if (inp.expectedController.codehash != inp.expectedCodehash) {
            revert ControllerCodehashMismatch(inp.expectedController.codehash, inp.expectedCodehash);
        }
        // 7. Wiring cross-checks: reservation and paymaster must both point
        //    at the expected registry.
        if (address(reservation.registry()) != inp.expectedRegistry) {
            revert ReservationRegistryMismatch(address(reservation.registry()), inp.expectedRegistry);
        }
        if (inp.paymaster != address(0)) {
            if (address(GasPassPaymaster(payable(inp.paymaster)).registry()) != inp.expectedRegistry) {
                revert PaymasterRegistryMismatch(
                    address(GasPassPaymaster(payable(inp.paymaster)).registry()), inp.expectedRegistry
                );
            }
        }
        return true;
    }

    /// @notice C1 §5.3 derivation, reproduced as the preflight's expected-
    ///         hash computation: patch the registry address into the 4
    ///         immutable slots of the artifact's deployed bytecode and hash.
    ///         Slot starts (artifact immutableReferences key 12726):
    ///         [478, 3372, 3429, 3533]; the address occupies bytes
    ///         start+12 .. start+31 of each 32-byte slot.
    function deriveExpectedCodehash(bytes memory artifactCode, address registryAddr)
        internal
        pure
        returns (bytes32)
    {
        bytes memory code = artifactCode;
        uint256[6] memory starts = [uint256(504), uint256(848), uint256(964), uint256(3937), uint256(3994), uint256(4098)];
        for (uint256 s = 0; s < 6; s++) {
            uint256 off = starts[s] + 12;
            for (uint256 i = 0; i < 20; i++) {
                code[off + i] = bytes20(registryAddr)[i];
            }
        }
        return keccak256(code);
    }
}

/// @title RunPreflight — forge-script wrapper over StreamControllerPreflight
/// @notice 8.5.48 (M5). Reads the deployment record
///         (deployments/atlantic-testnet.json) for registry / streamController,
///         takes the operator-declared intent from env, and runs the 7 checks.
///         Read-only: sends no transaction, writes nothing.
///         ENV:
///           GASPASS_STREAMS_ENABLED — "1"/"true" or "0"/"false" (REQUIRED,
///             no default — M1; unset reverts MissingConfig)
///           GASPASS_PREFLIGHT_RESERVATION — reservation to check (default:
///             record .reservation)
///           GASPASS_PREFLIGHT_PAYMASTER — paymaster to check (default:
///             record .paymaster)
///           GASPASS_PREFLIGHT_CONTROLLER — expected controller (default:
///             record .streamController; ignored when streams are off)
///         RUN:
///           forge script scripts/RunPreflight.s.sol:RunPreflight --rpc-url <rpc> -vvv
///         (the `:RunPreflight` suffix is REQUIRED — the file also holds
///         the IPreflightController interface and the
///         StreamControllerPreflight library, so a bare path is ambiguous
///         to forge script.)
///         Exit 0 + "PREFLIGHT PASSED" iff all 7 checks pass; any failure
///         reverts with the check's specific error — STOP the deployment.
contract RunPreflight is GasPassDeployBase {
    function run() external {
        bool streamsEnabled = _requiredEnvBool("GASPASS_STREAMS_ENABLED");
        (bool recordExists, string memory json) = _readRecordFile();
        if (!recordExists) revert MissingDeploymentRecord(DEPLOYMENT_RECORD_PATH);

        address registry = _recordAddress(json, ".registry");
        (address recordController,) = _tryRecordAddress(json, ".streamController");
        (address recordReservation,) = _tryRecordAddress(json, ".reservation");
        (address recordPaymaster,) = _tryRecordAddress(json, ".paymaster");

        address reservation = _envAddressOr("GASPASS_PREFLIGHT_RESERVATION", recordReservation);
        address paymaster = _envAddressOr("GASPASS_PREFLIGHT_PAYMASTER", recordPaymaster);
        address expectedController =
            _envAddressOr("GASPASS_PREFLIGHT_CONTROLLER", recordController);
        if (reservation == address(0)) revert MissingDeploymentRecord(".reservation");

        bytes32 expectedCodehash = bytes32(0);
        if (streamsEnabled) {
            bytes memory artifactCode =
                vm.getDeployedCode("GasStreamController.sol:GasStreamController");
            expectedCodehash =
                StreamControllerPreflight.deriveExpectedCodehash(artifactCode, registry);
            console.log("[PREFLIGHT] streamsEnabled: true");
            console.log("[PREFLIGHT] expected controller:");
            console.log(expectedController);
            console.log("[PREFLIGHT] derived expected codehash (C1 5.3):");
            console.logBytes32(expectedCodehash);
            console.log("[PREFLIGHT] on-chain codehash:");
            console.logBytes32(expectedController.codehash);
        } else {
            console.log("[PREFLIGHT] streamsEnabled: false");
            console.log("[PREFLIGHT] expected controller: address(0)");
        }
        console.log("[PREFLIGHT] registry:");
        console.log(registry);
        console.log("[PREFLIGHT] reservation:");
        console.log(reservation);
        console.log("[PREFLIGHT] paymaster:");
        console.log(paymaster);

        StreamControllerPreflight.Inputs memory inp = StreamControllerPreflight.Inputs({
            streamsEnabled: streamsEnabled,
            expectedRegistry: registry,
            expectedController: streamsEnabled ? expectedController : address(0),
            expectedCodehash: expectedCodehash,
            reservation: reservation,
            paymaster: paymaster
        });
        require(StreamControllerPreflight.check(inp), "preflight failed");
        console.log("[PREFLIGHT] PREFLIGHT PASSED - all 7 checks green.");
    }
}
