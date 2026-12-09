// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployGasPass} from "../../scripts/DeployGasPass.s.sol";

/// @title Phase8548F2F3 — merge-time items F2 + F3 regression tests
/// @notice Phase 8.5.48 (S3). Each test FAILS on the as-shipped (base)
///         writer and PASSES on the fixed writer:
///           - F2: the writer emits `streamControllerCodehash` +
///             `streamControllerDeploymentTx`; null when streams are
///             disabled (even when a stale completed value is preserved);
///             operator-completed values preserved when streams are on;
///             null until completed.
///           - F3: `commit` is stamped from GASPASS_BUILD_COMMIT (unset
///             or empty fails loudly with MissingBuildCommit — never a
///             silent empty or the literal string "null"); the template
///             record's "no deployment has happened yet" note is never
///             carried over a real deployment, and a re-run cannot
///             resurrect it; genuine operator notes are preserved.
///
///         The tests assert on DeployGasPass._buildDeploymentRecord's
///         output (the single layout shared by the writer and by
///         CompleteDeploymentRecord) plus the F3 resolvers, via a harness
///         that exposes the internal functions. The completion script
///         itself is exercised end-to-end in the Anvil rehearsal (it
///         needs a real broadcast artifact + a forked chain).
contract DeployGasPassHarness is DeployGasPass {
    function exposedBuildRecord(
        Params memory params,
        Deployed memory deployed,
        Preserved memory keep,
        string memory commit,
        string memory notesJson
    ) external view returns (string memory) {
        return _buildDeploymentRecord(params, deployed, keep, commit, notesJson);
    }

    function exposedResolveBuildCommit() external view returns (string memory) {
        return _resolveBuildCommit();
    }

    function exposedResolveNotes(Preserved memory keep) external returns (string memory) {
        return _resolveNotes(keep);
    }

    function exposedIsTemplateNote(string memory notes) external pure returns (bool) {
        return _isTemplateNote(notes);
    }
}

contract Phase8548F2F3Test is Test {
    DeployGasPassHarness internal harness;

    /// @notice The template record's notes, verbatim from
    ///         deployments/atlantic-testnet.json (base).
    string internal constant TEMPLATE_NOTES =
        "TEMPLATE \u2014 no deployment has happened yet. DeployGasPass overwrites this file (broadcast runs only) with the real addresses after a deployment. policyId is filled from ConfigureGasPass output; entryPointDepositWei from FundPaymaster output; commit with the git commit the deployment was built from; verified becomes true only after VerifyDeployment passes. NEVER fill in addresses or transaction hashes by hand \u2014 copy them from the script output and the broadcast artifact, and cross-check them on the explorer.";

    /// @notice Repo HEAD at 8.5.48 (base 0cc4246).
    string internal constant HEAD_COMMIT = "0cc4246d2e3085381de27bdd31d7c0490d95f283";

    /// @notice Rehearsal values from 8.5.47 evidence/on-record-completed-b2.json.
    bytes32 internal constant REHEARSAL_CODEHASH =
        0x6017b849f200580647c4237ec1041db0c90903030ec507ec0d4e65e0a74f399e;
    bytes32 internal constant REHEARSAL_DEPLOYMENT_TX =
        0x794049fa1b1b9b2f2dac6b6e11dae040fcfc2007d81db6b0cde458127e947dcc;

    function setUp() public {
        harness = new DeployGasPassHarness();
    }

    // ─── Helpers ────────────────────────────────────────────────────────

    function _params(bool streamsEnabled) internal pure returns (DeployGasPass.Params memory p) {
        p = DeployGasPass.Params({
            entryPoint: 0x0000000071727De22E5E9d8BAf0edAc6f37da032,
            deployer: address(0x1111111111111111111111111111111111111111),
            admin: address(0x2222222222222222222222222222222222222222),
            owner: address(0x3333333333333333333333333333333333333333),
            guardian: address(0),
            nftBaseUri: "",
            validityWindow: 900,
            deployReservation: true,
            deployTrust: false,
            streamsEnabled: streamsEnabled
        });
    }

    function _deployed(bool streamsEnabled) internal pure returns (DeployGasPass.Deployed memory d) {
        d = DeployGasPass.Deployed({
            registry: address(0x4444444444444444444444444444444444444444),
            defender: address(0x5555555555555555555555555555555555555555),
            stream: streamsEnabled
                ? address(0x6666666666666666666666666666666666666666)
                : address(0),
            nft: address(0x7777777777777777777777777777777777777777),
            paymaster: address(0x8888888888888888888888888888888888888888),
            reservation: address(0x9999999999999999999999999999999999999999),
            trust: address(0)
        });
    }

    function _emptyKeep() internal pure returns (DeployGasPass.Preserved memory k) {
        k = DeployGasPass.Preserved({
            policyId: bytes32(0),
            deposit: 0,
            hasDeposit: false,
            commit: "",
            hasCommit: false,
            verified: false,
            hasVerified: false,
            notes: "",
            hasNotes: false,
            streamControllerCodehash: bytes32(0),
            hasStreamControllerCodehash: false,
            streamControllerDeploymentTx: bytes32(0),
            hasStreamControllerDeploymentTx: false
        });
    }

    function _completedKeep() internal pure returns (DeployGasPass.Preserved memory k) {
        k = _emptyKeep();
        k.streamControllerCodehash = REHEARSAL_CODEHASH;
        k.hasStreamControllerCodehash = true;
        k.streamControllerDeploymentTx = REHEARSAL_DEPLOYMENT_TX;
        k.hasStreamControllerDeploymentTx = true;
    }

    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length == 0) return true;
        if (h.length < n.length) return false;
        for (uint256 i = 0; i + n.length <= h.length; i++) {
            bool found = true;
            for (uint256 j = 0; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    found = false;
                    break;
                }
            }
            if (found) return true;
        }
        return false;
    }

    // ─── F3: commit stamping ────────────────────────────────────────────

    function testF3_CommitStampedFromEnv() public {
        vm.setEnv("GASPASS_BUILD_COMMIT", HEAD_COMMIT);
        assertEq(harness.exposedResolveBuildCommit(), HEAD_COMMIT);

        DeployGasPass.Preserved memory keep = _emptyKeep();
        string memory record = harness.exposedBuildRecord(
            _params(true), _deployed(true), keep, HEAD_COMMIT, '"Written by DeployGasPass."'
        );
        assertEq(vm.parseJsonString(record, ".commit"), HEAD_COMMIT);
    }

    function testF3_EmptyBuildCommitReverts() public {
        vm.setEnv("GASPASS_BUILD_COMMIT", "");
        vm.expectRevert(DeployGasPass.MissingBuildCommit.selector);
        harness.exposedResolveBuildCommit();
    }

    function testF3_LiteralNullCommitNeverEmitted() public {
        // The base writer stamped the literal string "null" as commit when
        // the previous record's commit was JSON null (proved by the 8.5.47
        // OFF writer-produced record). The fixed writer stamps the build
        // commit instead — a preserved "null" must never reach the record.
        DeployGasPass.Preserved memory keep = _emptyKeep();
        keep.commit = "null";
        keep.hasCommit = true;
        string memory record = harness.exposedBuildRecord(
            _params(false), _deployed(false), keep, HEAD_COMMIT, '"Written by DeployGasPass."'
        );
        assertEq(vm.parseJsonString(record, ".commit"), HEAD_COMMIT);
        assertFalse(_contains(record, '"commit": "null"'));
    }

    // ─── F3: notes handling ─────────────────────────────────────────────

    function testF3_TemplateNoteDetected() public view {
        assertTrue(harness.exposedIsTemplateNote(TEMPLATE_NOTES));
        assertTrue(harness.exposedIsTemplateNote("TEMPLATE - placeholder"));
        assertTrue(harness.exposedIsTemplateNote("note: no deployment has happened yet, see runbook"));
        assertFalse(harness.exposedIsTemplateNote("Operator note: first deployment, 5 ether funded."));
        assertFalse(harness.exposedIsTemplateNote(""));
    }

    function testF3_WriterDropsTemplateNote() public {
        DeployGasPass.Preserved memory keep = _emptyKeep();
        keep.notes = TEMPLATE_NOTES;
        keep.hasNotes = true;
        string memory notesJson = harness.exposedResolveNotes(keep);
        assertFalse(_contains(notesJson, "no deployment has happened yet"));
        assertFalse(_contains(notesJson, "TEMPLATE"));
        assertTrue(_contains(notesJson, "Written by DeployGasPass on broadcast"));
    }

    function testF3_RecordHasRealCommitAndNoTemplateNote() public {
        DeployGasPass.Preserved memory keep = _emptyKeep();
        keep.notes = TEMPLATE_NOTES;
        keep.hasNotes = true;
        string memory notesJson = harness.exposedResolveNotes(keep);
        string memory record = harness.exposedBuildRecord(
            _params(false), _deployed(false), keep, HEAD_COMMIT, notesJson
        );
        assertEq(vm.parseJsonString(record, ".commit"), HEAD_COMMIT);
        string memory notes = vm.parseJsonString(record, ".notes");
        assertFalse(_contains(notes, "no deployment has happened yet"));
        assertFalse(_contains(notes, "TEMPLATE"));
    }

    function testF3_ReRunDoesNotResurrectTemplateNote() public {
        // Step 1: a fresh deployment over the template record — the
        // template note is replaced with a real-deployment note.
        DeployGasPass.Preserved memory keep = _emptyKeep();
        keep.notes = TEMPLATE_NOTES;
        keep.hasNotes = true;
        string memory firstNotes = harness.exposedResolveNotes(keep);
        assertFalse(_contains(firstNotes, "no deployment has happened yet"));

        // Step 2: a re-run over the record written in step 1 carries the
        // real note forward verbatim — the template text never comes back.
        DeployGasPass.Preserved memory keep2 = _emptyKeep();
        keep2.notes = vm.parseJsonString(
            harness.exposedBuildRecord(
                _params(false), _deployed(false), keep, HEAD_COMMIT, firstNotes
            ),
            ".notes"
        );
        keep2.hasNotes = true;
        string memory secondNotes = harness.exposedResolveNotes(keep2);
        assertEq(secondNotes, firstNotes);
        assertFalse(_contains(secondNotes, "no deployment has happened yet"));
    }

    function testF3_GenuineOperatorNotePreserved() public {
        DeployGasPass.Preserved memory keep = _emptyKeep();
        keep.notes = "Operator note: singleton funded 5 ether, staked 1 ether.";
        keep.hasNotes = true;
        string memory notesJson = harness.exposedResolveNotes(keep);
        // No escapable characters in this note, so the JSON fragment is
        // the note wrapped in double quotes, verbatim.
        assertEq(notesJson, '"Operator note: singleton funded 5 ether, staked 1 ether."');
    }

    // ─── F2: B2 provenance fields ───────────────────────────────────────

    function testF2_B2NullWhenStreamsOff() public view {
        // Even a preserved (stale) completed value must be forced to null
        // when streams are disabled — no controller exists in this record.
        string memory record = harness.exposedBuildRecord(
            _params(false), _deployed(false), _completedKeep(), HEAD_COMMIT, '"n"'
        );
        assertTrue(_contains(record, '"streamControllerCodehash": null'));
        assertTrue(_contains(record, '"streamControllerDeploymentTx": null'));
        assertFalse(_contains(record, "6017b849"));
        assertFalse(_contains(record, "794049fa"));
    }

    function testF2_B2PreservedWhenStreamsOn() public {
        string memory record = harness.exposedBuildRecord(
            _params(true), _deployed(true), _completedKeep(), HEAD_COMMIT, '"n"'
        );
        assertEq(vm.parseJsonBytes32(record, ".streamControllerCodehash"), REHEARSAL_CODEHASH);
        assertEq(vm.parseJsonBytes32(record, ".streamControllerDeploymentTx"), REHEARSAL_DEPLOYMENT_TX);
    }

    function testF2_B2NullWhenStreamsOnAndNotCompleted() public view {
        // Streams on, operator has not completed the fields yet: null
        // (never an invented value — the writer has no access to the tx).
        string memory record = harness.exposedBuildRecord(
            _params(true), _deployed(true), _emptyKeep(), HEAD_COMMIT, '"n"'
        );
        assertTrue(_contains(record, '"streamControllerCodehash": null'));
        assertTrue(_contains(record, '"streamControllerDeploymentTx": null'));
    }

    function testF2_StreamsEnabledRecorded() public {
        string memory onRecord = harness.exposedBuildRecord(
            _params(true), _deployed(true), _emptyKeep(), HEAD_COMMIT, '"n"'
        );
        assertTrue(vm.parseJsonBool(onRecord, ".streamsEnabled"));
        string memory offRecord = harness.exposedBuildRecord(
            _params(false), _deployed(false), _emptyKeep(), HEAD_COMMIT, '"n"'
        );
        assertFalse(vm.parseJsonBool(offRecord, ".streamsEnabled"));
    }
}
