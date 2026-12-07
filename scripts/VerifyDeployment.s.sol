// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {TrustRegistry} from "../contracts/TrustRegistry.sol";
import {IEntryPointV07} from "../contracts/IEntryPointV07.sol";

/// @title VerifyDeployment — verify a deployed GasPass system on Atlantic
/// @notice Phase 8.1 (blocker B10). Runs AFTER DeployGasPass (and, for the
///         configuration section, after ConfigureGasPass / FundPaymaster).
///         Sends NO transaction and broadcasts NOTHING — every check is a
///         read-only call against the live chain.
///
///         WHAT IT CHECKS (failures revert at the end, after printing ALL
///         of them — the operator sees the whole picture, not just the
///         first failure):
///           DEPLOYMENT (fatal when wrong):
///             - the record itself: network == "pharos-atlantic-testnet",
///               chainId == 688689, entryPoint == canonical v0.7.0.
///             - every recorded contract address carries code.
///             - every recorded contract's on-chain codehash equals the
///               codehash of the LOCAL build artifact
///               (keccak256(vm.getDeployedCode(...))) — i.e. the deployment
///               was built from THIS checkout with THESE compiler settings.
///               EXCEPTION: the paymaster, whose entryPoint and
///               validityWindow are IMMUTABLES embedded in its runtime
///               code, so its on-chain codehash can never equal the
///               artifact's (immutables are zeroed in the artifact). The
///               paymaster is verified by its getters instead (below).
///             - paymaster getters: entryPoint() == canonical EntryPoint,
///               registry()/defender()/streamController() == recorded
///               addresses, owner() == recorded owner,
///               guardian() == recorded guardian (or 0),
///               validityWindow in [60, 3600].
///             - stream getters: registry() == recorded registry,
///               owner() == recorded owner.
///             - defender getter: registry() == recorded registry.
///             - reservation getters (when recorded): registry() ==
///               recorded registry, paymaster() == recorded paymaster,
///               owner() == recorded owner.
///             - roles: registry / defender / trust DEFAULT_ADMIN_ROLE held
///               by the recorded admin; NFT DEFAULT_ADMIN_ROLE and
///               MINTER_ROLE held by the recorded owner.
///           CONFIGURATION (warnings only — reported, never fatal, because
///             VerifyDeployment is also valid right after DeployGasPass,
///             before Configure/Fund have run):
///             - registry.entitlementToken() wired to the recorded NFT?
///             - paymaster.reservation() wired (when a reservation is
///               recorded)?
///             - policy recorded and existing on the registry?
///             - EntryPoint deposit of the paymaster (> 0)?
///
///         SAFETY PROPERTIES:
///           - The network safety gate runs FIRST (Atlantic Testnet,
///             chain ID 688689, canonical EntryPoint v0.7.0). The gate's
///             paymaster check [7] is enabled by setting PAYMASTER_ADDRESS
///             from the record before the gate runs.
///           - No broadcast, no transaction, no private key, no secret.
///           - The record must exist and hold real addresses: running
///             against the all-null template reverts with
///             MissingDeploymentRecord (deploy first).
///           - A codehash mismatch fails closed: a deployment built from
///             different source/settings is NOT silently accepted — rebuild
///             from the recorded commit and re-verify.
///
///         REQUIRED ENV:
///           GASPASS_ENTRYPOINT (gate)
///         REQUIRED FILE:
///           deployments/atlantic-testnet.json (written by DeployGasPass)
///
///         RUN:
///           forge script scripts/VerifyDeployment.s.sol --rpc-url pharos_atlantic
///         NOTE: the forge-script-vs-public-RPC limitation in
///         scripts/README.md applies here too (use an alternate Atlantic
///         RPC endpoint that accepts block-hash objects). The equivalent
///         read-only checks can also be run with `cast` — the runbook
///         lists the commands — but this script is the authoritative check.
contract VerifyDeployment is GasPassDeployBase {
    /// @notice Deployment record, parsed from deployments/atlantic-testnet.json
    ///         (one struct so run() stays small — Solidity's stack is shallow).
    struct Record {
        address entryPoint;
        address registry;
        address defender;
        address stream;
        address nft;
        address paymaster;
        address reservation;
        address trust;
        address admin;
        address owner;
        address guardian;
    }

    /// @notice One or more deployment checks failed. The count is the
    ///         number of failed checks; each failure was printed above.
    error VerificationFailed(uint256 failures);

    /// @notice The record's network/chainId/entryPoint disagrees with the
    ///         expected Atlantic Testnet identity.
    error RecordIdentityMismatch(string field);

    uint256 internal failures;
    uint256 internal warnings;

    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        (bool recordExists, string memory json) = _readRecordFile();
        if (!recordExists) revert MissingDeploymentRecord(DEPLOYMENT_RECORD_PATH);

        Record memory rec = _loadRecord(json, entryPoint);

        // Enable the gate's paymaster check [7] for the recorded paymaster.
        // (PAYMASTER_ENV here is the gate's "PAYMASTER_ADDRESS", inherited
        // from NetworkSafetyGateLive — not the GASPASS_* deployment var.)
        vm.setEnv(PAYMASTER_ENV, _toHex(rec.paymaster));
        runFullGate(_resolveRpcUrl(), entryPoint);

        console.log("[VERIFY] === GasPass deployment verification ===");
        console.log("[VERIFY] network: Pharos Atlantic Testnet (688689)");
        console.log("[VERIFY] record: deployments/atlantic-testnet.json");

        _deploymentChecks(rec, entryPoint);
        _configurationWarnings(rec, json, entryPoint);

        console.log("[VERIFY] === verification complete ===");
        console.log("[VERIFY] failures:");
        console.log(failures);
        console.log("[VERIFY] warnings:");
        console.log(warnings);
        if (failures > 0) {
            revert VerificationFailed(failures);
        }
        console.log("[VERIFY] DEPLOYMENT VERIFIED.");
        if (warnings > 0) {
            console.log("[VERIFY] (warnings above: configuration steps still open - see runbook.)");
        }
    }

    /// @notice Load and validate the deployment record. The record must
    ///         describe Atlantic Testnet and hold real addresses; the
    ///         all-null template reverts with MissingDeploymentRecord.
    function _loadRecord(string memory json, address entryPoint)
        internal
        returns (Record memory rec)
    {
        string memory network = vm.parseJsonString(json, ".network");
        if (keccak256(bytes(network)) != keccak256("pharos-atlantic-testnet")) {
            revert RecordIdentityMismatch("network");
        }
        uint256 recordChainId = vm.parseJsonUint(json, ".chainId");
        if (recordChainId != 688689) revert RecordIdentityMismatch("chainId");
        rec.entryPoint = _recordAddress(json, ".entryPoint");
        if (rec.entryPoint != entryPoint) revert RecordIdentityMismatch("entryPoint");

        rec.registry = _recordAddress(json, ".registry");
        rec.defender = _recordAddress(json, ".defender");
        rec.stream = _recordAddress(json, ".streamController");
        rec.nft = _recordAddress(json, ".nft");
        rec.paymaster = _recordAddress(json, ".paymaster");
        (rec.reservation,) = _tryRecordAddress(json, ".reservation");
        (rec.trust,) = _tryRecordAddress(json, ".trustRegistry");
        rec.admin = _recordAddress(json, ".admin");
        rec.owner = _recordAddress(json, ".owner");
        (rec.guardian,) = _tryRecordAddress(json, ".guardian");
    }

    /// @notice Deployment checks (fatal). Codehashes vs the local build
    ///         artifacts (except the paymaster — immutables, see header),
    ///         getters, and roles.
    function _deploymentChecks(Record memory rec, address entryPoint) internal {
        _checkCodehash(
            "GasPassRegistry", rec.registry, "GasPassRegistry.sol:GasPassRegistry"
        );
        _checkCodehash(
            "SelfDefendingController",
            rec.defender,
            "SelfDefendingController.sol:SelfDefendingController"
        );
        _checkCodehash(
            "GasStreamController", rec.stream, "GasStreamController.sol:GasStreamController"
        );
        _checkCodehash("GasPassNFT", rec.nft, "GasPassNFT.sol:GasPassNFT");
        if (rec.reservation != address(0)) {
            _checkCodehash(
                "SponsorshipReservation",
                rec.reservation,
                "SponsorshipReservation.sol:SponsorshipReservation"
            );
        }
        if (rec.trust != address(0)) {
            _checkCodehash("TrustRegistry", rec.trust, "TrustRegistry.sol:TrustRegistry");
        }
        // Paymaster: no codehash check (immutables — see header). Code
        // existence + full getter verification instead.
        _checkHasCode("GasPassPaymaster", rec.paymaster);

        GasPassPaymaster paymaster = GasPassPaymaster(payable(rec.paymaster));
        _check("paymaster.entryPoint == canonical", address(paymaster.entryPoint()) == entryPoint);
        _check("paymaster.registry == record", address(paymaster.registry()) == rec.registry);
        _check("paymaster.defender == record", address(paymaster.defender()) == rec.defender);
        _check(
            "paymaster.streamController == record",
            address(paymaster.streamController()) == rec.stream
        );
        _check("paymaster.owner == record", paymaster.owner() == rec.owner);
        _check("paymaster.guardian == record", paymaster.guardian() == rec.guardian);
        _check(
            "paymaster.validityWindow in [60, 3600]",
            paymaster.validityWindow() >= 60 && paymaster.validityWindow() <= 3600
        );

        GasStreamController stream = GasStreamController(rec.stream);
        _check("stream.registry == record", stream.registry() == rec.registry);
        _check("stream.owner == record", stream.owner() == rec.owner);

        SelfDefendingController defender = SelfDefendingController(rec.defender);
        _check("defender.registry == record", address(defender.registry()) == rec.registry);

        if (rec.reservation != address(0)) {
            SponsorshipReservation reservation = SponsorshipReservation(rec.reservation);
            _check(
                "reservation.registry == record",
                address(reservation.registry()) == rec.registry
            );
            _check(
                "reservation.paymaster == record", reservation.paymaster() == rec.paymaster
            );
            _check("reservation.owner == record", reservation.owner() == rec.owner);
        }

        GasPassRegistry registry = GasPassRegistry(rec.registry);
        _check(
            "registry admin == record",
            registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), rec.admin)
        );
        _check(
            "defender admin == record",
            defender.hasRole(defender.DEFAULT_ADMIN_ROLE(), rec.admin)
        );
        GasPassNFT nft = GasPassNFT(rec.nft);
        _check("nft admin == record", nft.hasRole(nft.DEFAULT_ADMIN_ROLE(), rec.owner));
        _check("nft minter == record", nft.hasRole(nft.MINTER_ROLE(), rec.owner));
        if (rec.trust != address(0)) {
            TrustRegistry trust = TrustRegistry(rec.trust);
            _check(
                "trust admin == record",
                trust.hasRole(trust.DEFAULT_ADMIN_ROLE(), rec.admin)
            );
        }
    }

    /// @notice Configuration state (warnings only — reported, never fatal).
    function _configurationWarnings(Record memory rec, string memory json, address entryPoint)
        internal
    {
        GasPassRegistry registry = GasPassRegistry(rec.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(rec.paymaster));

        if (address(registry.entitlementToken()) == address(0)) {
            _warn("registry.entitlementToken is UNSET - run ConfigureGasPass");
        } else {
            _check(
                "registry.entitlementToken == record nft",
                address(registry.entitlementToken()) == rec.nft
            );
        }
        if (rec.reservation != address(0)) {
            if (address(paymaster.reservation()) == address(0)) {
                _warn("paymaster.reservation is UNSET - run ConfigureGasPass");
            } else {
                _check(
                    "paymaster.reservation == record",
                    address(paymaster.reservation()) == rec.reservation
                );
            }
        }
        (bytes32 policyId, bool hasPolicy) = _tryRecordBytes32(json, ".policyId");
        if (hasPolicy) {
            _check("recorded policy exists", registry.policyExists(policyId));
        } else {
            _warn("no policyId in record - no policy created yet (ConfigureGasPass)");
        }
        uint256 deposit = IEntryPointV07(entryPoint).balanceOf(rec.paymaster);
        console.log("[VERIFY] paymaster EntryPoint deposit (wei):");
        console.log(deposit);
        if (deposit == 0) {
            _warn("paymaster EntryPoint deposit is 0 - run FundPaymaster");
        }
        (uint256 recordedDeposit, bool hasDeposit) =
            _tryRecordUint(json, ".entryPointDepositWei");
        if (hasDeposit && recordedDeposit != deposit) {
            _warn("recorded entryPointDepositWei differs from the live deposit - update the record");
        }
    }

    /// @notice Record one fatal check. Prints PASS/FAIL per check so the
    ///         operator sees the whole table before the final revert.
    function _check(string memory label, bool passed) internal {
        if (passed) {
            console.log("[VERIFY] PASS:");
            console.log(label);
        } else {
            console.log("[VERIFY] FAIL:");
            console.log(label);
            failures++;
        }
    }

    /// @notice Record one non-fatal warning (configuration not yet done).
    function _warn(string memory label) internal {
        console.log("[VERIFY] WARN:");
        console.log(label);
        warnings++;
    }

    /// @notice Code-exists check (fatal).
    function _checkHasCode(string memory label, address target) internal {
        if (target.code.length == 0) {
            console.log("[VERIFY] FAIL: no code at");
            console.log(label);
            console.log(target);
            failures++;
        } else {
            console.log("[VERIFY] PASS: code present at");
            console.log(label);
        }
    }

    /// @notice Exact codehash check against the local build artifact (fatal).
    /// @dev The artifact must be the build this deployment came from (same
    ///      checkout, same compiler settings). A mismatch fails closed.
    function _checkCodehash(string memory label, address target, string memory artifact)
        internal
    {
        if (target.code.length == 0) {
            console.log("[VERIFY] FAIL: no code at");
            console.log(label);
            failures++;
            return;
        }
        bytes32 onChain = target.codehash;
        bytes32 artifactHash = keccak256(vm.getDeployedCode(artifact));
        if (onChain == artifactHash) {
            console.log("[VERIFY] PASS: codehash matches local artifact:");
            console.log(label);
        } else {
            console.log("[VERIFY] FAIL: codehash MISMATCH (deployment not from this build):");
            console.log(label);
            console.log("[VERIFY] on-chain:");
            console.log(uint256(onChain));
            console.log("[VERIFY] artifact:");
            console.log(uint256(artifactHash));
            failures++;
        }
    }

    // _tryRecordBytes32 / _tryRecordUint live in GasPassDeployBase.
}
