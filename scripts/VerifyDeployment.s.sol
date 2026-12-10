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
///               Phase 8.5.48 (M4 = B3 Treatment B): the SAME exemption
///               now applies to the defender, the stream controller and
///               the reservation — all three carry immutables, so their
///               on-chain codehashes can never equal the bare-artifact
///               hashes (demonstrated live in the 8.5.47 ON rehearsal:
///               VerificationFailed(3)). They are verified by getter
///               cross-checks instead (defender.policyId(),
///               reservation.streamController(), stream registry/owner).
///               Phase 8.5.66 (S2, B-01): the defender.policyId() check
///               NEVER silently skips. The expected policyId is derived
///               on-chain — the policy bound to this paymaster
///               (registry.paymasterPolicy), or, when no policy is bound
///               yet (legitimate pre-configure state), the next policyId
///               the registry will assign (the defender was deployed
///               with exactly that preview). A record policyId, when
///               present, must agree with the derived value; any
///               mismatch fails closed.
///               Registry + NFT keep the exact codehash check (0
///               immutable slots — both PASS in the ON rehearsal).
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
        // Phase 8.5.48 (M4): operator-recorded policyId (bytes32(0) when
        // no policy has been recorded yet). Phase 8.5.66 (S2, B-01): the
        // deployment check derives the expected policyId on-chain when
        // the record omits it, so a null record field never skips the
        // defender.policyId() cross-check.
        bytes32 policyId;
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
        // Phase 8.5.48 (M4): the stream is OPTIONAL — null when streams
        // are disabled (no controller deployed).
        (rec.stream,) = _tryRecordAddress(json, ".streamController");
        rec.nft = _recordAddress(json, ".nft");
        rec.paymaster = _recordAddress(json, ".paymaster");
        (rec.reservation,) = _tryRecordAddress(json, ".reservation");
        (rec.trust,) = _tryRecordAddress(json, ".trustRegistry");
        rec.admin = _recordAddress(json, ".admin");
        rec.owner = _recordAddress(json, ".owner");
        (rec.guardian,) = _tryRecordAddress(json, ".guardian");
        // Phase 8.5.48 (M4): optional policyId for the Treatment B check.
        (rec.policyId,) = _tryRecordBytes32(json, ".policyId");
    }

    /// @notice Deployment checks (fatal). Codehashes vs the local build
    ///         artifacts (except the paymaster — immutables, see header),
    ///         getters, and roles.
    function _deploymentChecks(Record memory rec, address entryPoint) internal {
        GasPassRegistry registry = GasPassRegistry(rec.registry);
        _checkCodehash(
            "GasPassRegistry", rec.registry, "GasPassRegistry.sol:GasPassRegistry"
        );
        // Phase 8.5.48 (M4 = B3 Treatment B): the bare-artifact codehash
        // check CANNOT pass for defender / stream / reservation — all three
        // carry immutables, so the on-chain hash never equals the artifact
        // hash (demonstrated live in the 8.5.47 ON rehearsal:
        // VerificationFailed(3)). Treatment B replaces it with a
        // documented exemption + getter cross-checks below. Registry + NFT
        // keep the exact check (0 immutable slots — both PASS in the ON
        // rehearsal).
        _checkCodehash("GasPassNFT", rec.nft, "GasPassNFT.sol:GasPassNFT");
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

        // Phase 8.5.48 (M4): stream getter checks only when a stream exists.
        // (Calling registry() on address(0) would revert the whole script.)
        if (rec.stream != address(0)) {
            GasStreamController stream = GasStreamController(rec.stream);
            _check("stream.registry == record", stream.registry() == rec.registry);
            _check("stream.owner == record", stream.owner() == rec.owner);
        }

        SelfDefendingController defender = SelfDefendingController(rec.defender);
        _check("defender.registry == record", address(defender.registry()) == rec.registry);
        // Phase 8.5.66 (S2, B-01 = B3 Treatment B, getter check 1 of 2):
        // defender.policyId() must equal the policyId derived on-chain
        // (see expectedPolicyId). The check NEVER silently skips: when
        // the record carries no policyId — the normal state at verify
        // time, since the field is filled only by a manual operator
        // copy after ConfigureGasPass — the on-chain derivation is the
        // authority. A record policyId, when present, must agree with
        // the derived value. Any mismatch fails closed: a defender
        // whose immutable policyId points at the wrong policy is the
        // exact substitution case Treatment B was adopted to catch.
        (bytes32 expected,) = expectedPolicyId(rec.registry, rec.paymaster);
        _check(
            "defender.policyId == on-chain policy",
            defender.policyId() == expected
        );
        if (rec.policyId != bytes32(0)) {
            _check(
                "record policyId == on-chain policy", rec.policyId == expected
            );
        }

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
            // Phase 8.5.48 (M4 = B3 Treatment B, getter check 2 of 2):
            // reservation.streamController() must equal the recorded
            // streamController (address(0) when streams are disabled).
            _check(
                "reservation.streamController == record",
                address(reservation.streamController()) == rec.stream
            );
        }

        // (registry declared at the top of _deploymentChecks.)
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

    /// @notice Phase 8.5.66 (S2, B-01): derive the policyId a defender
    ///         must carry, from on-chain state alone — no record field
    ///         needed. `bound` is the policy the registry has bound to
    ///         this paymaster (set once, at createPolicy, first binding
    ///         wins); `expected` is that binding when one exists, else
    ///         the next policyId the registry will assign
    ///         (previewNextPolicyId) — the defender was deployed with
    ///         exactly that preview, so before any policy exists the
    ///         two must still agree. The preview branch fails closed
    ///         when the deploy -> configure ordering was violated (a
    ///         policy created for another paymaster first advances the
    ///         nonce, so the preview no longer matches the defender and
    ///         the defender can never be bound — verify must fail).
    /// @dev Public (not internal) so forge tests can assert the
    ///      derivation directly, following the DeployTimelock
    ///      validateConfig precedent.
    function expectedPolicyId(address registryAddr, address paymasterAddr)
        public
        view
        returns (bytes32 expected, bytes32 bound)
    {
        GasPassRegistry registry = GasPassRegistry(registryAddr);
        bound = registry.paymasterPolicy(paymasterAddr);
        expected = bound != bytes32(0) ? bound : registry.previewNextPolicyId();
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
        // Phase 8.5.48 (M4): the policyId now lives on the record struct
        // (loaded by _loadRecord) — no second read from the JSON.
        // Phase 8.5.66 (S2, B-01): when the record omits the policyId
        // but a policy IS bound on-chain, the deployment check above
        // already passed via the on-chain derivation — warn that the
        // record is stale (update it), not that no policy exists.
        if (rec.policyId != bytes32(0)) {
            _check("recorded policy exists", registry.policyExists(rec.policyId));
        } else if (registry.paymasterPolicy(rec.paymaster) != bytes32(0)) {
            _warn("no policyId in record - policy exists on-chain; update the record from the on-chain binding (deployment check passed via on-chain derivation)");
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
