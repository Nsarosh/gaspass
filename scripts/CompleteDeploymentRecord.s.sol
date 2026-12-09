// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {DeployGasPass} from "./DeployGasPass.s.sol";

/// @title CompleteDeploymentRecord — B2 option (iii) operator completion
/// @notice Merge-time item F2 (Phase 8.5.48, S3). Fills
///         `streamControllerCodehash` + `streamControllerDeploymentTx` in
///         the deployment record from the broadcast artifact and the
///         on-chain codehash — the mechanical form of B2 design option
///         (iii) demonstrated by hand in the 8.5.47 rehearsal
///         (evidence/on-record-completed-b2.json).
///
///         WHY A SEPARATE STEP: the DeployGasPass writer itself has no
///         access to its own deployment tx hash inside its own run, so it
///         writes both fields as null and the operator completes them
///         afterwards. B2 design options (i)/(ii) remain OPEN owner
///         decisions; this script implements option (iii) only.
///
///         SAFETY PROPERTIES (all enforced in code, not just documented):
///           - The broadcast artifact must be pinned by EXACT file
///             (GASPASS_BROADCAST_ARTIFACT), never the `run-latest.json`
///             pointer — a funding re-run overwrites run-latest, so the
///             pointer can name the WRONG run (F7 corollary, 8.5.47 §3).
///             A path ending in run-latest.json is rejected outright.
///           - The controller's CREATE transaction is found by matching
///             `contractAddress` against the record's streamController —
///             never by contract-name order or by position (the artifact
///             also lists later CALLs under the same contract name; the
///             8.5.47 rehearsal mis-attributed the tx once before the
///             correction). The entry must also be a CREATE of
///             GasStreamController; anything else reverts.
///           - The codehash is read ON-CHAIN (extcodehash via the
///             `.codehash` member) from a fork of the deployment RPC, so
///             the recorded value is the deployed contract's hash, not
///             the artifact's (the two differ for every contract with
///             immutables — B3). The fork's chain id must be 688689.
///           - Refuses streams-off records (no controller exists — the
///             fields must stay null) and records with no streamController.
///           - Refuses records with no usable `commit` — including the
///             literal string "null" the base writer stamped over the
///             template record (F3). Re-run DeployGasPass with
///             GASPASS_BUILD_COMMIT set instead of completing a record
///             that cannot name its build.
///           - Every other record field is preserved verbatim (policyId,
///             entryPointDepositWei, commit, verified, notes — with the
///             F3 template-note rule applied, so a stale template note
///             cannot survive the rewrite). The record layout is rebuilt
///             by DeployGasPass._buildDeploymentRecord, the same builder
///             the writer uses, so the two can never drift apart.
///           - This script sends NO transaction and deploys nothing: it
///             forks the RPC read-only and rewrites one local JSON file.
///             No key, no signing, no wallet use.
///
///         REQUIRED ENV:
///           GASPASS_BROADCAST_ARTIFACT — exact broadcast artifact file,
///             e.g. broadcast/DeployGasPass.s.sol/688689/run-1796821314688.json
///           PHAROS_RPC_URL — RPC endpoint to fork for the on-chain
///             codehash read (or the `pharos_atlantic` endpoint from
///             foundry.toml when unset; local Anvil rehearsal sets it to
///             the Anvil URL).
///
///         OPTIONAL ENV:
///           GASPASS_DEPLOYMENT_RECORD — record file to complete
///             [deployments/atlantic-testnet.json].
///
///         RUN (after a streams-on DeployGasPass --broadcast):
///           GASPASS_BROADCAST_ARTIFACT=broadcast/DeployGasPass.s.sol/688689/run-<ts>.json \
///           PHAROS_RPC_URL=<rpc> \
///           forge script scripts/CompleteDeploymentRecord.s.sol -vvv
///         NOTE: foundry.toml grants this script read access to
///         ./broadcast (fs_permissions) — without it the artifact file
///         cannot be read.
contract CompleteDeploymentRecord is DeployGasPass {
    /// @notice GASPASS_BROADCAST_ARTIFACT is unset or empty.
    error MissingBroadcastArtifact();

    /// @notice The artifact path is the run-latest.json pointer, not an
    ///         exact run file. The pointer is overwritten by later runs
    ///         (F7) and must never be used to attribute a deployment tx.
    error RunLatestArtifactNotAllowed(string artifact);

    /// @notice The record declares streams disabled (or carries no
    ///         streamsEnabled flag): there is no controller to complete
    ///         and the B2 fields must stay null.
    error StreamsDisabledCannotComplete();

    /// @notice The record carries no streamController address.
    error MissingStreamController();

    /// @notice No CREATE transaction in the artifact deploys the recorded
    ///         stream controller.
    error ControllerTxNotFoundInArtifact(address streamController);

    /// @notice The recorded stream controller carries no code on the
    ///         forked chain (wrong network, or not deployed yet).
    error ControllerHasNoCode(address streamController);

    /// @notice The record carries no usable `commit` (absent, empty, or
    ///         the literal string "null" the base writer stamped). The
    ///         record must first be rewritten by DeployGasPass with
    ///         GASPASS_BUILD_COMMIT set (merge-time item F3).
    error MissingCommitInRecord();

    /// @notice The forked chain is not Pharos Atlantic Testnet (688689).
    error WrongChainId(uint256 chainId);

    /// @notice Env var carrying the EXACT broadcast artifact file.
    string internal constant BROADCAST_ARTIFACT_ENV = "GASPASS_BROADCAST_ARTIFACT";

    /// @notice Env var overriding the record file to complete.
    string internal constant DEPLOYMENT_RECORD_ENV = "GASPASS_DEPLOYMENT_RECORD";

    /// @notice Upper bound on broadcast-artifact transactions scanned.
    ///         The scan stops at the first unparseable index (end of the
    ///         array); the bound only guards against a malformed artifact
    ///         that never terminates the array.
    uint256 internal constant MAX_ARTIFACT_TRANSACTIONS = 4096;

    function run() external override {
        string memory artifactPath = _requiredArtifactPath();
        string memory recordPath = _envStringOr(DEPLOYMENT_RECORD_ENV, DEPLOYMENT_RECORD_PATH);
        string memory record = _completeRecord(artifactPath, recordPath);
        vm.writeFile(recordPath, record);
        console.log("[COMPLETE] B2 option (iii): deployment record completed");
        console.log("[COMPLETE] record:");
        console.log(recordPath);
    }

    /// @notice Complete the record in memory and return the new JSON.
    ///         (Split out of run() so no single function holds the record
    ///         fields, the artifact lookup and the fork read live at once
    ///         — a single run() with all of them hit solc's "stack too
    ///         deep" limit. The split changes no behaviour.)
    function _completeRecord(string memory artifactPath, string memory recordPath)
        internal
        returns (string memory record)
    {
        (bool exists, string memory json) = _readRecordFileAt(recordPath);
        if (!exists) revert MissingDeploymentRecord(recordPath);

        // The record must describe a streams-on deployment with a real
        // controller; anything else fails closed here.
        (bool streamsEnabled, bool hasStreamsEnabled) = _tryRecordBool(json, ".streamsEnabled");
        if (!hasStreamsEnabled || !streamsEnabled) revert StreamsDisabledCannotComplete();
        (address streamController, bool hasStream) =
            _tryRecordAddress(json, ".streamController");
        if (!hasStream) revert MissingStreamController();

        // The controller's CREATE tx, matched by contractAddress.
        bytes32 deploymentTx = _findControllerDeploymentTx(artifactPath, streamController);

        // The on-chain codehash, read from a fork of the deployment RPC.
        bytes32 codehash = _readControllerCodehash(streamController);

        record = _rebuildRecordWithB2(json, deploymentTx, codehash);
        console.log("[COMPLETE] streamController:");
        console.log(streamController);
        console.log("[COMPLETE] streamControllerCodehash:");
        console.logBytes32(codehash);
        console.log("[COMPLETE] streamControllerDeploymentTx:");
        console.logBytes32(deploymentTx);
    }

    /// @notice Fork the deployment RPC and read the controller's on-chain
    ///         codehash (extcodehash). The fork's chain id must be 688689.
    function _readControllerCodehash(address streamController)
        internal
        returns (bytes32 codehash)
    {
        string memory rpcUrl = _resolveRpcUrl();
        vm.createSelectFork(rpcUrl);
        if (block.chainid != 688689) revert WrongChainId(block.chainid);
        if (streamController.code.length == 0) revert ControllerHasNoCode(streamController);
        codehash = streamController.codehash;
        if (codehash == bytes32(0)) revert ControllerHasNoCode(streamController);
    }

    /// @notice Rebuild the record JSON with the completed B2 fields,
    ///         preserving every other field verbatim.
    function _rebuildRecordWithB2(string memory json, bytes32 deploymentTx, bytes32 codehash)
        internal
        returns (string memory record)
    {
        Preserved memory keep = _readPreservedAt(json);
        if (!keep.hasCommit || bytes(keep.commit).length == 0) revert MissingCommitInRecord();
        if (keccak256(bytes(keep.commit)) == keccak256(bytes("null"))) {
            revert MissingCommitInRecord();
        }
        keep.streamControllerCodehash = codehash;
        keep.hasStreamControllerCodehash = true;
        keep.streamControllerDeploymentTx = deploymentTx;
        keep.hasStreamControllerDeploymentTx = true;

        Params memory params = _recordParams(json);
        Deployed memory deployed = _recordDeployed(json);
        params.streamsEnabled = true;
        string memory notesJson = _resolveNotes(keep);
        record = _buildDeploymentRecord(params, deployed, keep, keep.commit, notesJson);
    }

    /// @notice Require GASPASS_BROADCAST_ARTIFACT and reject the
    ///         run-latest.json pointer (F7).
    function _requiredArtifactPath() internal view returns (string memory) {
        if (!vm.envExists(BROADCAST_ARTIFACT_ENV)) revert MissingBroadcastArtifact();
        string memory artifact = vm.envString(BROADCAST_ARTIFACT_ENV);
        if (bytes(artifact).length == 0) revert MissingBroadcastArtifact();
        if (_endsWith(artifact, "run-latest.json")) {
            revert RunLatestArtifactNotAllowed(artifact);
        }
        return artifact;
    }

    /// @notice Scan the broadcast artifact for the CREATE transaction
    ///         whose contractAddress is the recorded stream controller.
    ///         Matched by address, never by position or contract-name
    ///         order. Reverts when no such transaction exists.
    function _findControllerDeploymentTx(string memory artifactPath, address streamController)
        internal
        returns (bytes32)
    {
        string memory artifactJson = vm.readFile(artifactPath);
        for (uint256 i = 0; i < MAX_ARTIFACT_TRANSACTIONS; i++) {
            string memory index = vm.toString(i);
            address deployedAt;
            try vm.parseJsonAddress(
                artifactJson, string.concat(".transactions[", index, "].contractAddress")
            ) returns (address parsed) {
                deployedAt = parsed;
            } catch {
                break; // End of the transactions array.
            }
            if (deployedAt != streamController) continue;
            string memory txType =
                vm.parseJsonString(artifactJson, string.concat(".transactions[", index, "].transactionType"));
            require(
                keccak256(bytes(txType)) == keccak256(bytes("CREATE")),
                "B2 artifact entry for the stream controller is not a CREATE"
            );
            string memory contractName =
                vm.parseJsonString(artifactJson, string.concat(".transactions[", index, "].contractName"));
            require(
                keccak256(bytes(contractName)) == keccak256(bytes("GasStreamController")),
                "B2 artifact entry for the stream controller is not a GasStreamController"
            );
            return vm.parseJsonBytes32(
                artifactJson, string.concat(".transactions[", index, "].hash")
            );
        }
        revert ControllerTxNotFoundInArtifact(streamController);
    }

    /// @notice Read the deployment record from an explicit path.
    function _readRecordFileAt(string memory path)
        internal
        returns (bool exists, string memory json)
    {
        if (!vm.exists(path)) return (false, "");
        return (true, vm.readFile(path));
    }

    /// @notice Read the operator-recorded fields from an already-read
    ///         record JSON string (same fields as _readPreserved, which
    ///         reads the default record path).
    function _readPreservedAt(string memory json) internal returns (Preserved memory keep) {
        (keep.policyId,) = _tryRecordBytes32(json, ".policyId");
        (keep.deposit, keep.hasDeposit) = _tryRecordUint(json, ".entryPointDepositWei");
        (keep.commit, keep.hasCommit) = _tryRecordString(json, ".commit");
        (keep.verified, keep.hasVerified) = _tryRecordBool(json, ".verified");
        (keep.notes, keep.hasNotes) = _tryRecordString(json, ".notes");
        (keep.streamControllerCodehash, keep.hasStreamControllerCodehash) =
            _tryRecordBytes32(json, ".streamControllerCodehash");
        (keep.streamControllerDeploymentTx, keep.hasStreamControllerDeploymentTx) =
            _tryRecordBytes32(json, ".streamControllerDeploymentTx");
    }

    /// @notice Rebuild DeployGasPass.Params from the record (only the
    ///         fields _buildDeploymentRecord reads: addresses, owner,
    ///         guardian, streamsEnabled).
    function _recordParams(string memory json) internal returns (Params memory params) {
        params.entryPoint = _recordAddress(json, ".entryPoint");
        params.deployer = _recordAddress(json, ".deployer");
        params.admin = _recordAddress(json, ".admin");
        params.owner = _recordAddress(json, ".owner");
        (params.guardian,) = _tryRecordAddress(json, ".guardian");
        params.nftBaseUri = "";
        params.validityWindow = 0;
        params.deployReservation = false;
        params.deployTrust = false;
        (params.streamsEnabled,) = _tryRecordBool(json, ".streamsEnabled");
    }

    /// @notice Rebuild DeployGasPass.Deployed from the record.
    function _recordDeployed(string memory json) internal returns (Deployed memory deployed) {
        deployed.registry = _recordAddress(json, ".registry");
        deployed.defender = _recordAddress(json, ".defender");
        (deployed.stream,) = _tryRecordAddress(json, ".streamController");
        deployed.nft = _recordAddress(json, ".nft");
        deployed.paymaster = _recordAddress(json, ".paymaster");
        (deployed.reservation,) = _tryRecordAddress(json, ".reservation");
        (deployed.trust,) = _tryRecordAddress(json, ".trustRegistry");
    }

    /// @notice True when `s` ends with `suffix` (byte comparison).
    function _endsWith(string memory s, string memory suffix) internal pure returns (bool) {
        bytes memory a = bytes(s);
        bytes memory b = bytes(suffix);
        if (a.length < b.length) return false;
        for (uint256 i = 0; i < b.length; i++) {
            if (a[a.length - b.length + i] != b[i]) return false;
        }
        return true;
    }
}
