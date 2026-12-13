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

/// @title DeployGasPass — deploy the GasPass system on Pharos Atlantic Testnet
/// @notice Phase 8.1 (blocker B10). Deploys contracts ONLY — wiring,
///         policies, funding, and verification live in ConfigureGasPass,
///         FundPaymaster, and VerifyDeployment respectively.
///
///         SAFETY PROPERTIES (all enforced in code, not just documented):
///           - The network safety gate runs FIRST (Atlantic Testnet,
///             chain ID 688689, canonical EntryPoint v0.7.0 + SenderCreator
///             codehashes). Mainnet and unknown networks are rejected.
///           - Deployment order is fixed and dependency-correct:
///               1. GasPassRegistry (no constructor args; deployer becomes
///                  DEFAULT_ADMIN_ROLE holder)
///               2. SelfDefendingController (registry)
///               3. GasStreamController (owner, registry) — SKIPPED
///                  when GASPASS_STREAMS_ENABLED=0 (8.5.48 M1); the
///                  paymaster and reservation then take address(0)
///                  as the stream controller ("no streams")
///               4. GasPassNFT (base URI, admin)
///               5. GasPassPaymaster (entryPoint, registry, defender,
///                  streamController, owner, guardian, validityWindow)
///               6. SponsorshipReservation (registry, stream, paymaster,
///                  owner) — optional, default ON
///               7. TrustRegistry (no constructor args; deployer becomes
///                  DEFAULT_ADMIN_ROLE holder) — optional, default ON
///             This is the same order as tests/helpers/GasPassHarness.sol
///             `deploySystem()` (+ `deployReservation()`), and the same
///             order as sdk/examples/local-deploy.ts.
///           - IDEMPOTENT where possible: a GASPASS_*_ADDRESS env var that
///             names an address carrying code REUSES that deployment.
///             A named address with NO code reverts (fail closed).
///           - NEVER silently redeploys over an existing deployment: if
///             deployments/atlantic-testnet.json already holds addresses
///             that differ from this run's, the script reverts BEFORE any
///             broadcast (DeploymentRecordConflict).
///           - The deployment record is written ONLY on a real
///             `--broadcast` run. A dry run prints the record but never
///             writes it, so simulated addresses can never be recorded.
///           - Ownership: constructor owners are GASPASS_OWNER (default
///             GASPASS_ADMIN). The deployer (msg.sender) becomes admin of
///             the Registry / Defender / TrustRegistry by construction; when
///             GASPASS_ADMIN differs from the deployer, the script ALSO
///             grants DEFAULT_ADMIN_ROLE to GASPASS_ADMIN on all three, so
///             the admin can operate the system. The deployer's own admin
///             role is deliberately NOT renounced here — see the runbook
///             (§7, post-deploy hardening) for the deliberate transfer step.
///           - No secrets: the script reads addresses and parameters only.
///             Signing uses Foundry's standard `--account` / `--sender`
///             flow. Nothing in this file prints or handles a private key.
///
///         REQUIRED ENV:
///           GASPASS_ENTRYPOINT — canonical EntryPoint v0.7.0 address
///             (0x0000000071727De22E5E9d8BAf0edAc6f37da032; the gate checks it)
///           GASPASS_ADMIN — admin address (registry/defender/trust admin,
///             default owner)
///           GASPASS_BUILD_COMMIT — the git commit this deployment was built
///             from (e.g. `git rev-parse HEAD`). Merge-time item F3 (S3):
///             the record's `commit` is stamped from this var and the run
///             FAILS LOUDLY when it is unset or empty — a record must never
///             again carry the literal string "null" as its commit (the base
///             writer's behaviour over the template record).
///           GASPASS_STREAMS_ENABLED — "1"/"0" (8.5.48 M1, REQUIRED, no
///             default): the owner-declared streams intent. "1" deploys
///             the GasStreamController; "0" skips it and passes
///             address(0) to the paymaster + reservation. Unset fails
///             closed (MissingConfig) before any broadcast.
///
///         OPTIONAL ENV (defaults in brackets):
///           GASPASS_OWNER [GASPASS_ADMIN] — owner of NFT / stream / paymaster / reservation
///           GASPASS_GUARDIAN [address(0) = no guardian] — paymaster guardian
///           GASPASS_NFT_BASE_URI [""] — NFT metadata base URI (informational
///             only; never read by the paymaster or registry)
///           GASPASS_VALIDITY_WINDOW [900] — paymaster validity window, seconds (60–3600)
///           GASPASS_DEPLOY_RESERVATION [1] — deploy SponsorshipReservation
///           GASPASS_DEPLOY_TRUST [0] — deploy TrustRegistry (Phase 8.5.9,
///             change 20: the TrustRegistry is excluded from deployment by
///             default — no contract reads it, and the live per-policy
///             procedure never deploys it. Set to 1 to opt back in.)
///           GASPASS_REGISTRY_ADDRESS / GASPASS_DEFENDER_ADDRESS /
///           GASPASS_STREAM_ADDRESS / GASPASS_NFT_ADDRESS /
///           GASPASS_PAYMASTER_ADDRESS / GASPASS_RESERVATION_ADDRESS /
///           GASPASS_TRUST_ADDRESS — reuse an existing deployment at that
///             address instead of deploying a fresh copy
///
///         RUN (dry run first — this is the required order):
///           forge script scripts/DeployGasPass.s.sol --rpc-url pharos_atlantic
///           forge script scripts/DeployGasPass.s.sol --rpc-url pharos_atlantic \
///             --broadcast --account <testnet-only-account> --sender <deployer>
///         NOTE (known environment limitation, scripts/README.md §Known
///         limitations 1): `forge script --rpc-url pharos_atlantic` cannot
///         run against the public Atlantic RPC today — the node rejects
///         block-hash objects (PARAM_VERIFY_ERROR) during fork setup. Use
///         an alternate Atlantic RPC endpoint that accepts them (the
///         runbook lists how to obtain one) until that is fixed. The gate
///         itself is unaffected (it uses only string block tags).
contract DeployGasPass is GasPassDeployBase {
    /// @notice Deployment parameters, resolved from env (one struct so
    ///         run() stays small — Solidity's stack is shallow).
    struct Params {
        address entryPoint;
        address deployer;
        address admin;
        address owner;
        address guardian;
        string nftBaseUri;
        uint48 validityWindow;
        bool deployReservation;
        bool deployTrust;
        // 8.5.48 (M1): owner-declared streams intent. false = no
        // controller deployed or wired anywhere in this run.
        bool streamsEnabled;
    }

    /// @notice Deployed (or reused) addresses. A zero entry means "deploy
    ///         fresh" until _deployFresh fills it in.
    struct Deployed {
        address registry;
        address defender;
        address stream;
        address nft;
        address paymaster;
        address reservation;
        address trust;
    }

    /// @notice Bit layout of the reuse/fresh masks (shared with
    ///         GasPassDeployBase._assertRecordCompatible):
    ///         0 registry, 1 defender, 2 stream, 3 nft, 4 paymaster,
    ///         5 reservation, 6 trust.
    uint256 internal constant MASK_REGISTRY = 1;
    uint256 internal constant MASK_DEFENDER = 2;
    uint256 internal constant MASK_STREAM = 4;
    uint256 internal constant MASK_NFT = 8;
    uint256 internal constant MASK_PAYMASTER = 16;
    uint256 internal constant MASK_RESERVATION = 32;
    uint256 internal constant MASK_TRUST = 64;

    /// @notice The validity window is outside the paymaster's accepted range
    ///         (60–3600 s). Checked before any broadcast so a bad value
    ///         fails in simulation, not in a reverted deployment tx.
    error InvalidValidityWindow(uint48 window);

    /// @notice A freshly deployed contract carries no code — the deployment
    ///         transaction did not land as expected. Never continue past this.
    error DeploymentHasNoCode(string label, address deployed);

    /// @notice Merge-time item F3: GASPASS_BUILD_COMMIT is unset or empty.
    ///         The deployment record's `commit` must be stamped from the
    ///         build; a run that cannot name its build fails here — before
    ///         any broadcast — instead of writing a record with an empty
    ///         or literal-"null" commit.
    error MissingBuildCommit();

    /// @notice Env var carrying the git commit the deployment was built
    ///         from (merge-time item F3). Set to `git rev-parse HEAD`
    ///         before running this script.
    string internal constant BUILD_COMMIT_ENV = "GASPASS_BUILD_COMMIT";

    /// @notice Default `notes` for a record written by a real deployment
    ///         (merge-time item F3). Replaces the template record's
    ///         "no deployment has happened yet" text whenever the writer
    ///         has no genuine operator note to preserve.
    string internal constant REAL_DEPLOYMENT_NOTES =
        "Written by DeployGasPass on broadcast. verified=false until VerifyDeployment passes. policyId and entryPointDepositWei are filled by ConfigureGasPass / FundPaymaster runs (operator updates this file from their output). commit is stamped from GASPASS_BUILD_COMMIT.";

    /// @notice 8.5.48 (M1, independent-verification addition): streams
    ///         were declared disabled, but a stream-controller address was
    ///         configured for reuse. A streams-off run must pass address(0)
    ///         to the paymaster + reservation — wiring a real controller
    ///         under a streams-off declaration contradicts the record the
    ///         run would write, so the run fails closed instead.
    error StreamsDisabledButStreamConfigured(address stream);

    function run() external virtual {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address admin = _requiredEnvAddress(ADMIN_ENV);
        string memory rpcUrl = _resolveRpcUrl();

        // [GATE FIRST] Any failure here aborts before any deployment step.
        runFullGate(rpcUrl, entryPoint);

        Params memory params = _resolveParams(entryPoint, admin);
        (Deployed memory deployed, uint256 reuseMask) = _resolveReuse(params);

        // The record-conflict check (pre-broadcast): a fresh deployment
        // planned over an already-recorded address reverts HERE, before any
        // transaction is sent. Skipped components are not "fresh" and do
        // not conflict.
        uint256 freshMask = _freshMask(params, reuseMask);
        _assertRecordCompatible(
            deployed.registry,
            deployed.defender,
            deployed.stream,
            deployed.nft,
            deployed.paymaster,
            deployed.reservation,
            deployed.trust,
            freshMask
        );

        console.log("[DEPLOY] === GasPass deployment ===");
        console.log("[DEPLOY] network: Pharos Atlantic Testnet (688689)");
        console.log("[DEPLOY] deployer:");
        console.log(params.deployer);
        console.log("[DEPLOY] admin:");
        console.log(params.admin);
        console.log("[DEPLOY] owner:");
        console.log(params.owner);
        console.log("[DEPLOY] guardian:");
        console.log(params.guardian);

        vm.startBroadcast();
        _deployFresh(params, deployed, reuseMask);
        _grantAdminRoles(params, deployed);
        vm.stopBroadcast();

        // Phase 8.5.10 (CH-47): the paymaster's library link is
        // verified per unit (fresh or reused) before any wiring or
        // funding — a bad link aborts the procedure here.
        _verifyLibraryLink(deployed.paymaster);
        _verifyDeploymentWiring(params, deployed);
        _writeDeploymentRecord(params, deployed);

        _logSummary(deployed);
        console.log("[DEPLOY] Next: run ConfigureGasPass, then FundPaymaster, then VerifyDeployment.");
        console.log("[DEPLOY] See docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md.");
    }

    /// @notice Resolve deployment parameters from env (validating the
    ///         validity window before any broadcast).
    function _resolveParams(address entryPoint, address admin)
        internal
        view
        returns (Params memory params)
    {
        params.entryPoint = entryPoint;
        params.deployer = msg.sender;
        params.admin = admin;
        params.owner = _envAddressOr(OWNER_ENV, admin);
        params.guardian = _envAddressOr(GUARDIAN_ENV, address(0));
        params.nftBaseUri = _envStringOr(NFT_BASE_URI_ENV, "");
        params.validityWindow = uint48(_envUintOr(VALIDITY_WINDOW_ENV, 900));
        params.deployReservation = _envBoolOr(DEPLOY_RESERVATION_ENV, true);
        // Phase 8.5.9 (change 20): TrustRegistry is excluded from deployment
        // by default — no contract reads it. Opt back in with
        // GASPASS_DEPLOY_TRUST=1.
        params.deployTrust = _envBoolOr(DEPLOY_TRUST_ENV, false);
        // 8.5.48 (M1): REQUIRED, no default — an undeclared streams
        // intent fails closed before any broadcast.
        params.streamsEnabled = _requiredEnvBool("GASPASS_STREAMS_ENABLED");
        if (params.validityWindow < 60 || params.validityWindow > 3600) {
            revert InvalidValidityWindow(params.validityWindow);
        }
    }

    /// @notice Resolve reuse decisions (read-only; no broadcast yet). A
    ///         configured address with no code reverts here, before
    ///         anything is deployed.
    function _resolveReuse(Params memory params)
        internal
        view
        returns (Deployed memory deployed, uint256 reuseMask)
    {
        deployed.registry = _envAddressOr(REGISTRY_ENV, address(0));
        deployed.defender = _envAddressOr(DEFENDER_ENV, address(0));
        deployed.stream = _envAddressOr(STREAM_ENV, address(0));
        deployed.nft = _envAddressOr(NFT_ENV, address(0));
        deployed.paymaster = _envAddressOr(GASPASS_PAYMASTER_ENV, address(0));
        deployed.reservation = _envAddressOr(RESERVATION_ENV, address(0));
        deployed.trust = _envAddressOr(TRUST_ENV, address(0));

        // 8.5.48 (M1, independent-verification addition): a configured
        // stream address under a streams-off declaration is a
        // contradiction — this run must wire address(0), not a real
        // controller. Fail closed before any reuse decision is taken.
        if (!params.streamsEnabled && deployed.stream != address(0)) {
            revert StreamsDisabledButStreamConfigured(deployed.stream);
        }

        if (_reuseConfigured(deployed.registry, REGISTRY_ENV)) reuseMask |= MASK_REGISTRY;
        if (_reuseConfigured(deployed.defender, DEFENDER_ENV)) reuseMask |= MASK_DEFENDER;
        if (_reuseConfigured(deployed.stream, STREAM_ENV)) reuseMask |= MASK_STREAM;
        if (_reuseConfigured(deployed.nft, NFT_ENV)) reuseMask |= MASK_NFT;
        if (_reuseConfigured(deployed.paymaster, GASPASS_PAYMASTER_ENV)) {
            reuseMask |= MASK_PAYMASTER;
        }
        if (params.deployReservation && _reuseConfigured(deployed.reservation, RESERVATION_ENV)) {
            reuseMask |= MASK_RESERVATION;
        }
        if (params.deployTrust && _reuseConfigured(deployed.trust, TRUST_ENV)) {
            reuseMask |= MASK_TRUST;
        }
        if (!params.deployReservation) deployed.reservation = address(0);
        if (!params.deployTrust) deployed.trust = address(0);
    }

    /// @notice Fresh-deployment mask: every contract this run will deploy
    ///         (not reused, not skipped).
    function _freshMask(Params memory params, uint256 reuseMask)
        internal
        pure
        returns (uint256 freshMask)
    {
        if (reuseMask & MASK_REGISTRY == 0) freshMask |= MASK_REGISTRY;
        if (reuseMask & MASK_DEFENDER == 0) freshMask |= MASK_DEFENDER;
        if (params.streamsEnabled && reuseMask & MASK_STREAM == 0) freshMask |= MASK_STREAM;
        if (reuseMask & MASK_NFT == 0) freshMask |= MASK_NFT;
        if (reuseMask & MASK_PAYMASTER == 0) freshMask |= MASK_PAYMASTER;
        if (params.deployReservation && reuseMask & MASK_RESERVATION == 0) {
            freshMask |= MASK_RESERVATION;
        }
        if (params.deployTrust && reuseMask & MASK_TRUST == 0) freshMask |= MASK_TRUST;
    }

    /// @notice Deploy every contract not being reused, in dependency order.
    function _deployFresh(Params memory params, Deployed memory deployed, uint256 reuseMask)
        internal
    {
        // 1. Registry — no constructor args; deployer is DEFAULT_ADMIN_ROLE.
        if (reuseMask & MASK_REGISTRY == 0) {
            deployed.registry = address(new GasPassRegistry());
            _assertCode(deployed.registry, "GasPassRegistry");
        }
        // 2. Defender — registry (required, non-zero) + the policy ID
        //    the next createPolicy will assign (Phase 8.5.9 M-A rewire:
        //    previewed here; the first policy created on this registry
        //    takes that ID, and the procedure asserts the binding).
        if (reuseMask & MASK_DEFENDER == 0) {
            deployed.defender = address(
                new SelfDefendingController(
                    deployed.registry,
                    GasPassRegistry(deployed.registry).previewNextPolicyId()
                )
            );
            _assertCode(deployed.defender, "SelfDefendingController");
        }
        // 3. Stream controller — owner, registry.
        // 8.5.48 (M1): skipped entirely when streams are disabled
        // (owner decision: no controller deployed or wired). deployed.stream
        // stays address(0) and is passed as 0 to paymaster + reservation
        // (both constructors deliberately allow 0 = no streams).
        if (params.streamsEnabled && reuseMask & MASK_STREAM == 0) {
            deployed.stream = address(new GasStreamController(params.owner, deployed.registry));
            _assertCode(deployed.stream, "GasStreamController");
        }
        // 4. NFT — base URI, admin.
        if (reuseMask & MASK_NFT == 0) {
            deployed.nft = address(new GasPassNFT(params.nftBaseUri, params.owner));
            _assertCode(deployed.nft, "GasPassNFT");
        }
        // 5. Paymaster — entryPoint, registry, defender, stream, owner,
        //    guardian, validityWindow.
        if (reuseMask & MASK_PAYMASTER == 0) {
            deployed.paymaster = address(
                new GasPassPaymaster(
                    params.entryPoint,
                    deployed.registry,
                    deployed.defender,
                    deployed.stream,
                    params.owner,
                    params.guardian,
                    params.validityWindow
                )
            );
            _assertCode(deployed.paymaster, "GasPassPaymaster");
        }
        // 6. Reservation — registry, stream, paymaster, owner (optional).
        if (params.deployReservation && reuseMask & MASK_RESERVATION == 0) {
            deployed.reservation = address(
                new SponsorshipReservation(
                    deployed.registry, deployed.stream, deployed.paymaster, params.owner
                )
            );
            _assertCode(deployed.reservation, "SponsorshipReservation");
        }
        // 7. Trust registry — no constructor args (optional).
        if (params.deployTrust && reuseMask & MASK_TRUST == 0) {
            deployed.trust = address(new TrustRegistry());
            _assertCode(deployed.trust, "TrustRegistry");
        }
    }

    /// @notice Admin wiring: when the admin differs from the deployer, grant
    ///         the admin DEFAULT_ADMIN_ROLE on the three contracts whose
    ///         admin is fixed to the deployer at construction. (The
    ///         deployer's own role is NOT renounced here — see the header
    ///         note and the runbook.)
    function _grantAdminRoles(Params memory params, Deployed memory deployed) internal {
        if (params.admin == params.deployer) return;
        GasPassRegistry registry = GasPassRegistry(deployed.registry);
        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), params.admin)) {
            registry.grantRole(registry.DEFAULT_ADMIN_ROLE(), params.admin);
            console.log("[DEPLOY] granted DEFAULT_ADMIN_ROLE on registry to admin");
        }
        SelfDefendingController defender = SelfDefendingController(deployed.defender);
        if (!defender.hasRole(defender.DEFAULT_ADMIN_ROLE(), params.admin)) {
            defender.grantRole(defender.DEFAULT_ADMIN_ROLE(), params.admin);
            console.log("[DEPLOY] granted DEFAULT_ADMIN_ROLE on defender to admin");
        }
        if (params.deployTrust) {
            TrustRegistry trust = TrustRegistry(deployed.trust);
            if (!trust.hasRole(trust.DEFAULT_ADMIN_ROLE(), params.admin)) {
                trust.grantRole(trust.DEFAULT_ADMIN_ROLE(), params.admin);
                console.log("[DEPLOY] granted DEFAULT_ADMIN_ROLE on trust registry to admin");
            }
        }
    }

    function _assertCode(address deployed, string memory label) internal view {
        if (deployed.code.length == 0) revert DeploymentHasNoCode(label, deployed);
    }

    /// @notice Post-deployment wiring checks (read-only). Every getter must
    ///         agree with the addresses/parameters of this deployment.
    ///         This also validates REUSED addresses — a wrong contract at a
    ///         reused address fails here instead of silently joining the
    ///         system.
    function _verifyDeploymentWiring(Params memory params, Deployed memory deployed)
        internal
        view
    {
        GasPassPaymaster paymaster = GasPassPaymaster(payable(deployed.paymaster));
        require(
            address(paymaster.entryPoint()) == params.entryPoint, "paymaster entryPoint mismatch"
        );
        require(
            address(paymaster.registry()) == deployed.registry, "paymaster registry mismatch"
        );
        require(
            address(paymaster.defender()) == deployed.defender, "paymaster defender mismatch"
        );
        require(
            address(paymaster.streamController()) == deployed.stream,
            "paymaster streamController mismatch"
        );
        require(paymaster.owner() == params.owner, "paymaster owner mismatch");
        // Legacy 84-byte paymasterData must be OFF on a fresh deploy
        // (contract default false; verify-only here because the
        // paymaster owner may differ from the deployer, so this script
        // cannot flip it — a reused paymaster with the migration
        // window open fails wiring instead of joining silently).
        require(
            !paymaster.legacyPaymasterDataAllowed(),
            "legacyPaymasterDataAllowed must be false (116-byte paymasterData only)"
        );
        require(paymaster.guardian() == params.guardian, "paymaster guardian mismatch");
        require(
            paymaster.validityWindow() == params.validityWindow,
            "paymaster validityWindow mismatch"
        );
        if (deployed.reservation != address(0)) {
            require(
                address(paymaster.reservation()) == address(0)
                    || address(paymaster.reservation()) == deployed.reservation,
                "paymaster reservation mismatch (ConfigureGasPass wires it)"
            );
        }

        // 8.5.48 (M1): no stream checks when streams are disabled.
        if (deployed.stream != address(0)) {
            GasStreamController stream = GasStreamController(deployed.stream);
            require(stream.registry() == deployed.registry, "stream registry mismatch");
            require(stream.owner() == params.owner, "stream owner mismatch");
        }

        SelfDefendingController defender = SelfDefendingController(deployed.defender);
        require(address(defender.registry()) == deployed.registry, "defender registry mismatch");

        GasPassNFT nft = GasPassNFT(deployed.nft);
        require(
            nft.hasRole(nft.DEFAULT_ADMIN_ROLE(), params.owner)
                || nft.hasRole(nft.DEFAULT_ADMIN_ROLE(), params.deployer),
            "nft admin missing"
        );

        if (deployed.reservation != address(0)) {
            SponsorshipReservation reservation = SponsorshipReservation(deployed.reservation);
            require(
                address(reservation.registry()) == deployed.registry,
                "reservation registry mismatch"
            );
            require(
                reservation.paymaster() == deployed.paymaster, "reservation paymaster mismatch"
            );
            require(reservation.owner() == params.owner, "reservation owner mismatch");
        }

        if (deployed.trust != address(0)) {
            TrustRegistry trust = TrustRegistry(deployed.trust);
            require(
                trust.hasRole(trust.DEFAULT_ADMIN_ROLE(), params.deployer)
                    || trust.hasRole(trust.DEFAULT_ADMIN_ROLE(), params.owner),
                "trust admin missing"
            );
        }

        console.log("[DEPLOY] post-deployment wiring checks passed.");
    }

    /// @notice Operator-recorded fields carried over when the deployment
    ///         record is rewritten (see _writeDeploymentRecord).
    struct Preserved {
        bytes32 policyId;
        uint256 deposit;
        bool hasDeposit;
        string commit;
        bool hasCommit;
        bool verified;
        bool hasVerified;
        string notes;
        bool hasNotes;
        // Merge-time item F2 (B2 provenance, S3): operator-completed
        // stream-controller codehash + deployment tx (B2 design option
        // (iii), completed by CompleteDeploymentRecord from the broadcast
        // artifact). Preserved across re-runs so a later DeployGasPass
        // re-run (e.g. pure reuse) does not wipe completed values back to
        // null. Forced to null at write time when streams are disabled
        // (see _buildDeploymentRecord) — a stale streams-on value must
        // never survive into a streams-off record.
        bytes32 streamControllerCodehash;
        bool hasStreamControllerCodehash;
        bytes32 streamControllerDeploymentTx;
        bool hasStreamControllerDeploymentTx;
    }

    /// @notice Read the operator-recorded fields from the existing record
    ///         (all-absent when there is no record yet).
    function _readPreserved() internal returns (Preserved memory keep) {
        (bool exists, string memory json) = _readRecordFile();
        if (!exists) return keep;
        (keep.policyId,) = _tryRecordBytes32(json, ".policyId");
        (keep.deposit, keep.hasDeposit) = _tryRecordUint(json, ".entryPointDepositWei");
        (keep.commit, keep.hasCommit) = _tryRecordString(json, ".commit");
        (keep.verified, keep.hasVerified) = _tryRecordBool(json, ".verified");
        (keep.notes, keep.hasNotes) = _tryRecordString(json, ".notes");
        // Merge-time item F2: operator-completed B2 provenance.
        (keep.streamControllerCodehash, keep.hasStreamControllerCodehash) =
            _tryRecordBytes32(json, ".streamControllerCodehash");
        (keep.streamControllerDeploymentTx, keep.hasStreamControllerDeploymentTx) =
            _tryRecordBytes32(json, ".streamControllerDeploymentTx");
    }

    /// @notice Merge-time item F3: resolve the build commit for the record.
    ///         GASPASS_BUILD_COMMIT is REQUIRED — unset or empty reverts
    ///         with MissingBuildCommit before any broadcast, so the writer
    ///         can never silently leave `commit` empty or stamp the literal
    ///         string "null" (the base writer's behaviour when the previous
    ///         record's commit was JSON null). A previously recorded commit
    ///         is deliberately NOT reused: the commit must describe the
    ///         build that produced THIS run.
    function _resolveBuildCommit() internal view returns (string memory) {
        if (!vm.envExists(BUILD_COMMIT_ENV)) revert MissingBuildCommit();
        string memory commit = vm.envString(BUILD_COMMIT_ENV);
        if (bytes(commit).length == 0) revert MissingBuildCommit();
        return commit;
    }

    /// @notice Merge-time item F3: true when a note is the template
    ///         record's placeholder text ("TEMPLATE — no deployment has
    ///         happened yet..."). Matches on the "TEMPLATE" prefix or on
    ///         the template's tell-tale phrase, so either wording (or a
    ///         re-serialised copy of it) is caught.
    function _isTemplateNote(string memory notes) internal pure returns (bool) {
        bytes memory n = bytes(notes);
        bytes memory marker = bytes("TEMPLATE");
        if (n.length >= marker.length) {
            bool prefix = true;
            for (uint256 i = 0; i < marker.length; i++) {
                if (n[i] != marker[i]) {
                    prefix = false;
                    break;
                }
            }
            if (prefix) return true;
        }
        bytes memory phrase = bytes("no deployment has happened yet");
        if (n.length >= phrase.length) {
            for (uint256 i = 0; i + phrase.length <= n.length; i++) {
                bool found = true;
                for (uint256 j = 0; j < phrase.length; j++) {
                    if (n[i + j] != phrase[j]) {
                        found = false;
                        break;
                    }
                }
                if (found) return true;
            }
        }
        return false;
    }

    /// @notice Merge-time item F3: resolve the record's `notes` JSON value.
    ///         A genuine operator note is preserved verbatim (the documented
    ///         preservation behaviour). A TEMPLATE note carried over from
    ///         the template record is dropped and replaced with the
    ///         real-deployment note — a real deployment must never claim
    ///         "no deployment has happened yet". A re-run over an existing
    ///         record therefore cannot resurrect the template note.
    function _resolveNotes(Preserved memory keep) internal returns (string memory) {
        if (keep.hasNotes && !_isTemplateNote(keep.notes)) {
            return _jsonStringOrNull(keep.notes, true);
        }
        if (keep.hasNotes) {
            console.log(
                "[RECORD] F3: dropping template note carried over from the template record; stamping a real-deployment note."
            );
        }
        return _jsonStringOrNull(REAL_DEPLOYMENT_NOTES, true);
    }

    /// @notice Build the deployment-record JSON string (extracted from
    ///         _writeDeploymentRecord so the layout is defined in exactly
    ///         one place: the writer and CompleteDeploymentRecord share it,
    ///         and the regression tests assert on its output directly).
    ///         The record is built in small appends: one giant string.concat
    ///         overflows Solidity's stack.
    /// @dev `commit` is the build commit resolved by _resolveBuildCommit
    ///      (never the preserved value — see F3); `notesJson` is the JSON
    ///      fragment resolved by _resolveNotes. Merge-time item F2: the B2
    ///      provenance fields are null when streams are disabled (no
    ///      controller exists — a preserved streams-on value would be stale
    ///      and is forced to null); when streams are enabled an
    ///      operator-completed value is emitted, else null until the
    ///      operator completes it via CompleteDeploymentRecord.
    function _buildDeploymentRecord(
        Params memory params,
        Deployed memory deployed,
        Preserved memory keep,
        string memory commit,
        string memory notesJson
    ) internal view returns (string memory) {
        string memory codehashJson = (!params.streamsEnabled || !keep.hasStreamControllerCodehash)
            ? "null"
            : _jsonBytes32OrNull(keep.streamControllerCodehash);
        string memory deploymentTxJson = (!params.streamsEnabled
                || !keep.hasStreamControllerDeploymentTx)
            ? "null"
            : _jsonBytes32OrNull(keep.streamControllerDeploymentTx);

        string memory record = string.concat(
            "{\n",
            '  "network": "pharos-atlantic-testnet",\n',
            '  "chainId": 688689,\n',
            '  "entryPoint": "',
            _toHex(params.entryPoint),
            '",\n'
        );
        record = string.concat(
            record,
            '  "deployer": "',
            _toHex(params.deployer),
            '",\n',
            '  "admin": "',
            _toHex(params.admin),
            '",\n',
            '  "owner": "',
            _toHex(params.owner),
            '",\n'
        );
        record = string.concat(
            record, '  "guardian": ', _jsonAddressOrNull(params.guardian), ",\n"
        );
        record = string.concat(
            record,
            '  "registry": "',
            _toHex(deployed.registry),
            '",\n',
            '  "defender": "',
            _toHex(deployed.defender),
            '",\n',
            '  "streamController": ',
            _jsonAddressOrNull(deployed.stream),
            ',\n'
        );
        record = string.concat(
            record,
            '  "nft": "',
            _toHex(deployed.nft),
            '",\n',
            '  "paymaster": "',
            _toHex(deployed.paymaster),
            '",\n'
        );
        record = string.concat(
            record,
            '  "reservation": ',
            _jsonAddressOrNull(deployed.reservation),
            ",\n",
            '  "trustRegistry": ',
            _jsonAddressOrNull(deployed.trust),
            ",\n"
        );
        record = string.concat(
            record,
            '  "policyId": ',
            _jsonBytes32OrNull(keep.policyId),
            ",\n",
            '  "entryPointDepositWei": ',
            _jsonUintOrNull(keep.deposit, keep.hasDeposit),
            ",\n"
        );
        // Merge-time item F2 (B2 provenance, S3 — the fields themselves are
        // this item, not M1): the writer emits the fields; with streams
        // disabled both are null (no controller exists); with streams
        // enabled they carry the operator-completed values when present,
        // else null until CompleteDeploymentRecord fills them. The writer
        // itself has no access to the deployment tx hash inside its own
        // run, so it never invents a value here.
        record = string.concat(
            record,
            '  "streamsEnabled": ',
            _jsonBool(params.streamsEnabled),
            ",\n",
            '  "streamControllerCodehash": ',
            codehashJson,
            ",\n",
            '  "streamControllerDeploymentTx": ',
            deploymentTxJson,
            ",\n",
            '  "broadcastArtifact": "',
            DEPLOY_BROADCAST_ARTIFACT,
            '",\n',
            '  "commit": ',
            _jsonStringOrNull(commit, true),
            ",\n",
            '  "verified": ',
            _jsonBool(keep.hasVerified && keep.verified),
            ",\n",
            '  "notes": ',
            notesJson,
            "\n",
            "}\n"
        );
        return record;
    }

    /// @notice Write the deployment record — broadcast runs ONLY.
    /// @dev Re-checks record compatibility with the FINAL addresses (fresh
    ///      deployments were unknown pre-broadcast), then writes the file.
    ///      A dry run logs the record and returns without writing.
    ///      The record is built in small appends: one giant string.concat
    ///      overflows Solidity's stack.
    ///      PRESERVATION: a re-run (e.g. pure reuse, or adding a missing
    ///      component) must NOT wipe what the operator recorded after the
    ///      first deployment — policyId, entryPointDepositWei, verified,
    ///      notes, and the operator-completed B2 provenance fields are
    ///      carried over from the existing record when present. `commit`
    ///      is NOT preserved (merge-time item F3): every run stamps the
    ///      commit it was built from, via GASPASS_BUILD_COMMIT, and fails
    ///      loudly when that var is unset. A TEMPLATE note is never
    ///      preserved (F3) — it is replaced with a real-deployment note.
    ///      A re-run over a record with the SAME addresses is an idempotent
    ///      re-run, so a preserved verified=true stays valid; a record
    ///      with DIFFERENT addresses never reaches this write (the conflict
    ///      check reverts first).
    function _writeDeploymentRecord(Params memory params, Deployed memory deployed) internal {
        Preserved memory keep = _readPreserved();
        // Merge-time items F2/F3: commit is stamped from the build (fails
        // loudly when unset) and notes are resolved through _resolveNotes
        // (template text dropped, genuine operator notes preserved).
        // keep.commit is intentionally NOT reused here — see F3.
        string memory commit = _resolveBuildCommit();
        string memory notesJson = _resolveNotes(keep);
        string memory record =
            _buildDeploymentRecord(params, deployed, keep, commit, notesJson);

        if (!_isBroadcast()) {
            console.log("[RECORD] dry run: deployment record NOT written (no broadcast).");
            console.log("[RECORD] record that WOULD be written on --broadcast:");
            console.log(record);
            return;
        }

        // Final conflict check with the real (freshly deployed) addresses,
        // now as a pure equality comparison (freshMask == 0): a record
        // holding the SAME addresses passes (idempotent re-run); a record
        // holding DIFFERENT addresses reverts instead of being overwritten.
        _assertRecordCompatible(
            deployed.registry,
            deployed.defender,
            deployed.stream,
            deployed.nft,
            deployed.paymaster,
            deployed.reservation,
            deployed.trust,
            0
        );
        vm.writeFile(DEPLOYMENT_RECORD_PATH, record);
        console.log("[RECORD] deployment record written to");
        console.log(DEPLOYMENT_RECORD_PATH);
        console.log("[RECORD] NOTE: verified=false until VerifyDeployment passes.");
    }

    function _logSummary(Deployed memory deployed) internal view {
        console.log("[DEPLOY] === deployment complete ===");
        console.log("[DEPLOY] registry:");
        console.log(deployed.registry);
        console.log("[DEPLOY] defender:");
        console.log(deployed.defender);
        console.log("[DEPLOY] streamController:");
        console.log(deployed.stream);
        console.log("[DEPLOY] nft:");
        console.log(deployed.nft);
        console.log("[DEPLOY] paymaster:");
        console.log(deployed.paymaster);
        console.log("[DEPLOY] reservation:");
        console.log(deployed.reservation);
        console.log("[DEPLOY] trustRegistry:");
        console.log(deployed.trust);
    }
}
