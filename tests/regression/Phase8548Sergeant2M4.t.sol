// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockTarget, MockEntryPoint} from "../helpers/GasPassHarness.sol";
import {VerifyDeployment} from "../../scripts/VerifyDeployment.s.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @notice Test-facing wrapper over the VerifyDeployment script: exposes
///         the internal record loader / deployment checks so the M4
///         Treatment B behaviour is assertable without the network safety
///         gate or a live RPC (those are exercised by the Anvil replay).
contract VerifyDeploymentHarness is VerifyDeployment {
    function loadRecord(string memory json, address entryPoint)
        external
        returns (VerifyDeployment.Record memory)
    {
        return _loadRecord(json, entryPoint);
    }

    function deploymentChecks(VerifyDeployment.Record memory rec, address entryPoint) external {
        _deploymentChecks(rec, entryPoint);
    }

    function failureCount() external view returns (uint256) {
        return failures;
    }

    function warningCount() external view returns (uint256) {
        return warnings;
    }
}

/// @title Phase8548Sergeant2M4 — B3 Treatment B regression tests (8.5.48, S2)
/// @notice M4 replaces the bare-artifact `_checkCodehash` for defender /
///         stream / reservation (all three carry immutables, so the check
///         can never pass — demonstrated live in the 8.5.47 ON rehearsal
///         as `VerificationFailed(3)`) with getter cross-checks
///         (`defender.policyId()`, `reservation.streamController()`),
///         makes the stream optional in the record, and loads `policyId`
///         into the record struct.
/// @dev Every test here FAILS on as-shipped code: `_loadRecord` reverts
///      on a null `.streamController` (`_recordAddress` requires the key),
///      and even with a stream present the defender / reservation
///      codehash checks fail on their immutables. Verified by running
///      this file against a pristine copy of the base tree (see the S2
///      report).
contract Phase8548Sergeant2M4Test is GasPassHarness {
    VerifyDeploymentHarness internal verifier;
    GasPassPaymaster internal offPaymaster;
    SponsorshipReservation internal offReservation;
    bytes32 internal policyId;

    function setUp() public {
        verifier = new VerifyDeploymentHarness();
        entryPoint = new MockEntryPoint();
        registry = new GasPassRegistry();
        defender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        // Streams OFF: the paymaster and the reservation both take
        // address(0) as their stream controller (both constructors
        // deliberately allow 0 = no streams).
        offPaymaster = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(0),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));
        offReservation = new SponsorshipReservation(
            address(registry), address(0), address(offPaymaster), address(this)
        );
        offPaymaster.setReservation(address(offReservation));
        // First policy after the defender deploy takes the previewed ID.
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(offPaymaster);
        p.requiresReservation = true; // FG-8
        policyId = registry.createPolicy(p);
        assertEq(policyId, defender.policyId(), "defender bound to wrong policy");
        registry.activatePolicy(policyId);
        offPaymaster.setPolicyAllowed(policyId, true);
    }

    /// @notice Build a deployment-record JSON for the streams-off system.
    /// @dev `streamAddr` is address(0) for "null" (streams off), or a
    ///      real controller address. `pid` is bytes32(0) for "no policyId".
    ///      `defenderAddr` is the defender to record (usually the
    ///      setUp defender; a different address for the B-01
    ///      wrong-policy test).
    function _recordJson(
        address paymasterAddr,
        address reservationAddr,
        address streamAddr,
        bytes32 pid,
        bool includePolicyId,
        address defenderAddr
    ) internal view returns (string memory) {
        string memory streamJson = streamAddr == address(0)
            ? "null"
            : string.concat('"', vm.toString(streamAddr), '"');
        string memory policyJson = includePolicyId
            ? string.concat('"', vm.toString(pid), '"')
            : "null";
        return string.concat(
            '{"network":"pharos-atlantic-testnet","chainId":688689',
            ',"entryPoint":"',
            vm.toString(address(entryPoint)),
            '","registry":"',
            vm.toString(address(registry)),
            '","defender":"',
            vm.toString(defenderAddr),
            '","streamController":',
            streamJson,
            ',"nft":"',
            vm.toString(address(nft)),
            '","paymaster":"',
            vm.toString(paymasterAddr),
            '","reservation":"',
            vm.toString(reservationAddr),
            '","trustRegistry":null',
            ',"admin":"',
            vm.toString(address(this)),
            '","owner":"',
            vm.toString(address(this)),
            '","guardian":"',
            vm.toString(guardian),
            '","policyId":',
            policyJson,
            "}"
        );
    }

    /// @notice M4 positive case: a streams-off record (null stream,
    ///         real policyId) verifies with ZERO failures. On as-shipped
    ///         code this reverts in `_loadRecord` (null stream) — and
    ///         even past that, the defender / reservation codehash
    ///         checks fail on their immutables.
    function test_M4_streamsOffRecordPasses() public {
        string memory json = _recordJson(
            address(offPaymaster),
            address(offReservation),
            address(0),
            policyId,
            true,
            address(defender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        assertEq(rec.stream, address(0), "stream must load as address(0)");
        assertEq(rec.policyId, policyId, "policyId must load into the record");
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(verifier.failureCount(), 0, "streams-off record must verify clean");
        assertEq(verifier.warningCount(), 0, "no warnings when policyId is recorded");
    }

    /// @notice Phase 8.5.66 (S2, B-01): a record with no policyId yet
    ///         still verifies (failures 0) — but the defender.policyId
    ///         cross-check is NO LONGER SKIPPED: it runs against the
    ///         on-chain derivation (registry.paymasterPolicy), so there
    ///         is no skip warning either (warnings 0). This test
    ///         REPLACES the 8.5.48 warn-not-fail expectation, which
    ///         asserted the buggy skip.
    function test_B01_recordWithoutPolicyIdDerivesOnChain() public {
        string memory json = _recordJson(
            address(offPaymaster),
            address(offReservation),
            address(0),
            bytes32(0),
            false,
            address(defender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        assertEq(rec.policyId, bytes32(0), "policyId must load as bytes32(0)");
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(verifier.failureCount(), 0, "missing policyId must not fail verification");
        assertEq(
            verifier.warningCount(),
            0,
            "no skip warning: the check ran via on-chain derivation"
        );
    }

    /// @notice Phase 8.5.66 (S2, B-01): the S1 scenario — a defender
    ///         whose immutable policyId points at the WRONG policy, with
    ///         NO policyId in the record. On the old code this verified
    ///         clean (the check was skipped); now it must fail. The
    ///         wrong defender is deployed after the policy was created,
    ///         so its previewed policyId is the NEXT id, not the bound
    ///         one. Two checks trip: paymaster.defender != record
    ///         (the paymaster still names the real defender) AND
    ///         defender.policyId != on-chain policy. Exactly 2 proves
    ///         the new check contributed one failure.
    function test_B01_wrongPolicyDefenderFailsWithoutRecordPolicyId() public {
        SelfDefendingController wrongDefender = new SelfDefendingController(
            address(registry), registry.previewNextPolicyId()
        );
        assertTrue(
            wrongDefender.policyId() != policyId,
            "wrong defender must carry a different policyId"
        );
        string memory json = _recordJson(
            address(offPaymaster),
            address(offReservation),
            address(0),
            bytes32(0),
            false,
            address(wrongDefender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(
            verifier.failureCount(),
            2,
            "wrong-policy defender must fail paymaster.defender + policyId checks"
        );
    }

    /// @notice Phase 8.5.66 (S2, B-01): expectedPolicyId, bound branch —
    ///         with a policy bound to the paymaster, the derivation
    ///         returns the bound id.
    function test_B01_expectedPolicyIdBoundBranch() public view {
        (bytes32 expected, bytes32 bound) =
            verifier.expectedPolicyId(address(registry), address(offPaymaster));
        assertEq(bound, policyId, "bound must be the created policy");
        assertEq(expected, policyId, "expected must be the bound policy");
        assertEq(defender.policyId(), expected, "defender must match the derivation");
    }

    /// @notice Phase 8.5.66 (S2, B-01): expectedPolicyId, preview branch
    ///         — with NO policy bound yet, the derivation returns the
    ///         registry's next id, which is exactly what the defender
    ///         was deployed with.
    function test_B01_expectedPolicyIdPreviewBranch() public {
        GasPassRegistry fresh = new GasPassRegistry();
        SelfDefendingController freshDefender = new SelfDefendingController(
            address(fresh), fresh.previewNextPolicyId()
        );
        (bytes32 expected, bytes32 bound) =
            verifier.expectedPolicyId(address(fresh), address(offPaymaster));
        assertEq(bound, bytes32(0), "nothing bound yet");
        assertEq(expected, fresh.previewNextPolicyId(), "expected must be the preview");
        assertEq(freshDefender.policyId(), expected, "defender must match the preview");
    }

    /// @notice Phase 8.5.66 (S2, B-01): the preview branch fails closed
    ///         when the deploy -> configure ordering was violated — a
    ///         policy created for ANOTHER paymaster first advances the
    ///         nonce, so the defender's previewed id can never be bound
    ///         and the derivation no longer matches it.
    function test_B01_expectedPolicyIdFailsClosedAfterForeignPolicy() public {
        GasPassRegistry fresh = new GasPassRegistry();
        SelfDefendingController freshDefender = new SelfDefendingController(
            address(fresh), fresh.previewNextPolicyId()
        );
        bytes32 deployedId = freshDefender.policyId();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(0x1234); // a different paymaster binds first
        bytes32 foreignId = fresh.createPolicy(p);
        // The foreign policy is the FIRST policy on this registry, so it
        // takes the previewed id — it stole the defender's id. The
        // defender can now never be bound to any policy.
        assertEq(foreignId, deployedId, "foreign policy stole the defender's previewed id");
        (bytes32 expected, bytes32 bound) =
            verifier.expectedPolicyId(address(fresh), address(offPaymaster));
        assertEq(bound, bytes32(0), "this paymaster still has no binding");
        assertTrue(expected != deployedId, "preview moved on: derivation must not match");
    }

    /// @notice M4 getter check 1 of 2: a tampered policyId in the record
    ///         is caught by `record.policyId == on-chain policy`
    ///         (8.5.66 B-01: the defender matches the derivation, the
    ///         record does not) — exactly one failure, and nothing else
    ///         trips.
    function test_M4_tamperedPolicyIdFails() public {
        bytes32 tampered = bytes32(uint256(0xdead));
        string memory json = _recordJson(
            address(offPaymaster),
            address(offReservation),
            address(0),
            tampered,
            true,
            address(defender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(verifier.failureCount(), 1, "tampered policyId must fail exactly one check");
    }

    /// @notice M4 getter check 2 of 2: a record whose streamController
    ///         disagrees with the deployed unit is caught by BOTH the
    ///         paymaster and the reservation getter checks (the spare
    ///         controller agrees on registry + owner, so only the two
    ///         pointer checks trip).
    function test_M4_tamperedStreamControllerFails() public {
        GasStreamController spare =
            new GasStreamController(address(this), address(registry));
        string memory json = _recordJson(
            address(offPaymaster),
            address(offReservation),
            address(spare),
            policyId,
            true,
            address(defender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(
            verifier.failureCount(),
            2,
            "tampered streamController must fail paymaster + reservation checks"
        );
    }

    /// @notice M4 streams-on case: with a real controller deployed and
    ///         recorded, the guarded stream getter checks run and pass —
    ///         the stream is optional, not ignored.
    function test_M4_streamsOnRecordPasses() public {
        deploySystem();
        deployReservation();
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true; // FG-8
        bytes32 onPolicyId = createActivePolicyFrom(p, user);
        string memory json = _recordJson(
            address(paymaster),
            address(reservation),
            address(stream),
            onPolicyId,
            true,
            address(defender)
        );
        VerifyDeployment.Record memory rec =
            verifier.loadRecord(json, address(entryPoint));
        assertEq(rec.stream, address(stream), "stream must load from the record");
        assertEq(rec.policyId, onPolicyId, "policyId must load into the record");
        verifier.deploymentChecks(rec, address(entryPoint));
        assertEq(verifier.failureCount(), 0, "streams-on record must verify clean");
        assertEq(verifier.warningCount(), 0, "no warnings when policyId is recorded");
    }
}
