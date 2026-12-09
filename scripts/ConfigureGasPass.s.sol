// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {TrustRegistry} from "../contracts/TrustRegistry.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";

/// @title ConfigureGasPass — wire and initialize a deployed GasPass system
/// @notice Phase 8.1 (blocker B10). Runs AFTER DeployGasPass. Performs the
///         deployment-critical wiring and the optional initial policy setup.
///         Deploys NOTHING and funds NOTHING (see DeployGasPass and
///         FundPaymaster). Every step is idempotent: a value that already
///         matches the target is skipped, never rewritten.
///
///         SAFETY PROPERTIES:
///           - The network safety gate runs FIRST (Atlantic Testnet,
///             chain ID 688689, canonical EntryPoint v0.7.0). The gate's
///             paymaster check [7] is enabled by setting PAYMASTER_ADDRESS
///             from the configured paymaster before the gate runs.
///           - The operator must hold DEFAULT_ADMIN_ROLE on the registry
///             (and be owner of the paymaster / stream controller, admin of
///             the defender / trust registry) for the steps that touch
///             those contracts; otherwise the script reverts BEFORE any
///             broadcast with a named error.
///           - Wiring is verified BEFORE broadcasting (read the current
///             value; broadcast only the changes) and AFTER broadcasting
///             (re-read and assert the final state).
///           - The optional initial policy is DENY-BY-DEFAULT: its
///             allowedTargets / allowedSelectors lists are EMPTY, so it
///             sponsors nothing until targets are added with
///             `registry.updatePolicy` (a deliberate, separate step — see
///             the runbook). Phase 8.5.48 (F1 = FG-8): the policy is
///             created with `requiresReservation: true`, so the
///             as-shipped Configure → Fund order works (with `false` the
///             Fund step reverts `FundingGateRejected(...,
///             "requiresReservation-false")`). Its caps default to the tested harness
///             defaults (tests/helpers/GasPassHarness.sol): maxGasPerTx
///             500,000; maxCallGasLimit 300,000; maxVerificationGasLimit
///             150,000; maxPreVerificationGas 50,000; maxSpendPerTx 1 ether;
///             perUserCap 10 ether; sponsorBudget 100 ether. These are
///             TESTNET starting caps, not a production recommendation —
///             tune them per policy before mainnet-shaped use.
///           - Phase 8.5 (8.5-CRIT-2): policy creation is ADMIN-ONLY —
///             a non-admin cannot self-create a policy bound to the
///             live paymaster and drain its shared EntryPoint deposit
///             (the old sponsor-or-admin rule is gone). The operator
///             runs this script as the admin, so creation here is
///             unaffected. A created policy still sponsors NOTHING
///             until the paymaster owner allowlists it
///             (`setPolicyAllowed`, GASPASS_ALLOWLIST_POLICY) — the
///             second, independent gate. The defender backstop
///             (globalSpendCap / spendRateThreshold / spendRateWindow)
///             is REQUIRED deployment configuration, not optional:
///             all three default to 0 = disabled in the contracts,
///             and this script warns loudly for each unset value.
///           - Trust rules are configured ONLY when GASPASS_TRUST_POLICY_ID
///             is set, and they only ever ADD a gate: thresholds default to
///             0 (disabled) and allowUnknownTargets defaults to false
///             (fail closed). Trust is NOT wired into the paymaster by
///             design (blocker B12) — configuring rules does not change
///             paymaster behaviour; it only populates the trust registry
///             for the SDK / dashboard.
///           - No secrets: addresses and parameters only; signing via
///             Foundry's standard `--account` / `--sender` flow.
///
///         REQUIRED ENV:
///           GASPASS_ENTRYPOINT, GASPASS_ADMIN (gate)
///           GASPASS_REGISTRY_ADDRESS, GASPASS_DEFENDER_ADDRESS,
///           GASPASS_NFT_ADDRESS, GASPASS_PAYMASTER_ADDRESS
///           (GASPASS_STREAM_ADDRESS is OPTIONAL since 8.5.48 M3 —
///           see below.)
///
///         OPTIONAL ENV:
///           GASPASS_STREAM_ADDRESS — the stream controller to check
///             against (8.5.48 M3: optional, default address(0) =
///             streams disabled; the stream code / owner / registry
///             checks are skipped when it is unset).
///           GASPASS_RESERVATION_ADDRESS — wire the reservation layer into
///             the paymaster (paymaster.setReservation). When unset, the
///             reservation layer stays disabled (address 0) by design.
///           GASPASS_TRUST_ADDRESS — trust registry for optional rules.
///           GASPASS_GLOBAL_SPEND_CAP — defender global spend cap, wei
///             (0 = unlimited). Only applied when set AND different.
///             Phase 8.5 (8.5-CRIT-2): REQUIRED at deployment — set it
///             to the funded EntryPoint deposit (see the runbook).
///             Unset means the backstop stays DISABLED; the script
///             warns loudly in that case.
///           GASPASS_SPEND_RATE_THRESHOLD — defender spend-rate trip
///             threshold, wei/second (0 = off). Only applied when set AND
///             different. Phase 8.5 (8.5-CRIT-2): REQUIRED at deployment —
///             set it to `globalSpendCap / spendRateWindow` (see runbook).
///           GASPASS_SPEND_RATE_WINDOW — window the spend rate is measured
///             over, seconds (0 = unset). Phase 8.5 (8.5-CRIT-2): REQUIRED
///             at deployment (start: 3600) — WITHOUT a window,
///             `evaluateAndTrip()` can never fire even with a threshold
///             set. The monitor must call `evaluateAndTrip()` on its
///             cadence; nothing calls it automatically.
///           GASPASS_DEFENDER_GUARDIAN — grant GUARDIAN_ROLE on the
///             defender to this address (deliberate; the role is NOT
///             granted at deployment by design).
///           GASPASS_CREATE_POLICY [0] — create the initial deny-by-default
///             policy (DRAFT). GASPASS_POLICY_ID must NOT be set at the
///             same time (conflicting instructions → revert).
///           GASPASS_POLICY_ID — reuse an existing policy for the
///             authorize/activate/trust steps instead of creating one.
///           GASPASS_SPONSOR [GASPASS_ADMIN] — sponsor of the created policy.
///           GASPASS_POLICY_MAX_GAS_PER_TX [500000],
///           GASPASS_POLICY_MAX_CALL_GAS [300000],
///           GASPASS_POLICY_MAX_VERIFICATION_GAS [150000],
///           GASPASS_POLICY_MAX_PRE_VERIFICATION_GAS [50000],
///           GASPASS_POLICY_MAX_SPEND_PER_TX_WEI [1 ether],
///           GASPASS_POLICY_PER_USER_CAP_WEI [10 ether],
///           GASPASS_POLICY_SPONSOR_BUDGET_WEI [100 ether],
///           GASPASS_POLICY_ENTITLEMENT_TOKEN_ID [0],
///           GASPASS_POLICY_EXPIRY [0 = no expiry].
///           GASPASS_POLICY_USER — authorize this user under the policy
///             (expiry 0 = no expiry). Requires a policy (created or via
///             GASPASS_POLICY_ID).
///           GASPASS_ACTIVATE_POLICY [0] — activate the policy (DRAFT →
///             ACTIVE). Requires a policy.
///           GASPASS_ALLOWLIST_POLICY [0] — allowlist the policy on the
///             paymaster (`paymaster.setPolicyAllowed(policyId, true)`).
///             Requires a policy. Phase 8.5 (8.5-CRIT-2): the paymaster
///             allowlist defaults to DENY — a policy spends NOTHING
///             until allowlisted, even when ACTIVE. Set this to 1
///             together with GASPASS_ACTIVATE_POLICY=1 for a policy
///             that must sponsor immediately; leave 0 and allowlist
///             later as a deliberate owner step.
///           GASPASS_TRUST_POLICY_ID — policy to configure trust rules for.
///             Requires GASPASS_TRUST_ADDRESS.
///           GASPASS_TRUST_MAX_SPEND_VELOCITY_PER_HOUR_WEI [0 = disabled],
///           GASPASS_TRUST_MAX_QUOTA_EXHAUSTIONS_PER_DAY [0 = disabled],
///           GASPASS_TRUST_MAX_FAILURES_PER_HOUR [0 = disabled],
///           GASPASS_TRUST_ALLOW_UNKNOWN_TARGETS [0 = fail closed].
///
///         RUN (dry run first):
///           forge script scripts/ConfigureGasPass.s.sol --rpc-url pharos_atlantic
///           forge script scripts/ConfigureGasPass.s.sol --rpc-url pharos_atlantic \
///             --broadcast --account <testnet-only-account> --sender <admin>
///         NOTE: the forge-script-vs-public-RPC limitation in
///         scripts/README.md applies here too (use an alternate Atlantic
///         RPC endpoint that accepts block-hash objects).
contract ConfigureGasPass is GasPassDeployBase {
    /// @notice Deployed addresses this script configures (one struct so
    ///         run() stays small — Solidity's stack is shallow).
    struct Config {
        address registry;
        address defender;
        address stream;
        address nft;
        address paymaster;
        address reservation;
        address trust;
    }

    /// @notice Policy-step inputs, resolved from env before any broadcast.
    struct PolicyInput {
        bool create;
        bytes32 existingId;
        address user;
        bool activate;
        bool allowlist;
        bytes32 trustPolicyId;
    }

    /// @notice The operator lacks the role/ownership a configuration step
    ///         needs. Run as the deployment admin/owner, or grant the role
    ///         first. `step` names the blocked step.
    error NotAuthorizedForStep(string step, address operator);

    /// @notice GASPASS_CREATE_POLICY=1 and GASPASS_POLICY_ID are both set.
    ///         Creating a policy while naming an existing one is
    ///         contradictory — pick one.
    error ConflictingPolicyConfig();

    /// @notice A policy step (authorize / activate / trust) needs a policy,
    ///         but none was created and GASPASS_POLICY_ID is unset.
    error NoPolicySelected();

    /// @notice The named policy does not exist on the registry.
    error PolicyDoesNotExist(bytes32 policyId);

    /// @notice Trust rules were requested but no trust registry is configured.
    error TrustRegistryNotConfigured();

    /// @notice Policy caps are incoherent (a per-component cap above
    ///         maxGasPerTx, or maxGasPerTx == 0). Checked before any
    ///         broadcast; the registry's own validate() would also reject.
    error IncoherentPolicyCaps();

    string internal constant SPONSOR_ENV = "GASPASS_SPONSOR";
    string internal constant GLOBAL_SPEND_CAP_ENV = "GASPASS_GLOBAL_SPEND_CAP";
    string internal constant SPEND_RATE_THRESHOLD_ENV = "GASPASS_SPEND_RATE_THRESHOLD";
    string internal constant SPEND_RATE_WINDOW_ENV = "GASPASS_SPEND_RATE_WINDOW";
    string internal constant DEFENDER_GUARDIAN_ENV = "GASPASS_DEFENDER_GUARDIAN";
    string internal constant CREATE_POLICY_ENV = "GASPASS_CREATE_POLICY";
    string internal constant POLICY_ID_ENV = "GASPASS_POLICY_ID";
    string internal constant POLICY_USER_ENV = "GASPASS_POLICY_USER";
    string internal constant ACTIVATE_POLICY_ENV = "GASPASS_ACTIVATE_POLICY";
    string internal constant ALLOWLIST_POLICY_ENV = "GASPASS_ALLOWLIST_POLICY";
    string internal constant TRUST_POLICY_ID_ENV = "GASPASS_TRUST_POLICY_ID";

    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address admin = _requiredEnvAddress(ADMIN_ENV);

        Config memory cfg = Config({
            registry: _requiredEnvAddress(REGISTRY_ENV),
            defender: _requiredEnvAddress(DEFENDER_ENV),
            // 8.5.48 (M1/M3): the stream is OPTIONAL — address(0) when
            // streams are disabled (no controller deployed).
            stream: _envAddressOr(STREAM_ENV, address(0)),
            nft: _requiredEnvAddress(NFT_ENV),
            paymaster: _requiredEnvAddress(GASPASS_PAYMASTER_ENV),
            reservation: _envAddressOr(RESERVATION_ENV, address(0)),
            trust: _envAddressOr(TRUST_ENV, address(0))
        });

        // Enable the gate's paymaster check [7] for the configured paymaster.
        // (PAYMASTER_ENV here is the gate's "PAYMASTER_ADDRESS", inherited
        // from NetworkSafetyGateLive — not the GASPASS_* deployment var.)
        vm.setEnv(PAYMASTER_ENV, _toHex(cfg.paymaster));
        runFullGate(_resolveRpcUrl(), entryPoint);

        PolicyInput memory input = _resolvePolicyInput(cfg);
        _preChecks(cfg, entryPoint, msg.sender);
        SponsorshipPolicy memory policy;
        if (input.create) policy = _buildPolicy(admin, cfg.paymaster);

        console.log("[CONFIG] === GasPass configuration ===");
        console.log("[CONFIG] operator (must be admin/owner):");
        console.log(msg.sender);

        vm.startBroadcast();
        _wire(cfg);
        _defenderSettings(cfg);
        bytes32 policyId = _policyStep(cfg, input, policy);
        _trustStep(cfg, input);
        vm.stopBroadcast();

        _postChecks(cfg, policyId, input.trustPolicyId, input.allowlist);
        console.log("[CONFIG] === configuration complete; post-checks passed ===");
        if (policyId != bytes32(0)) {
            console.log("[CONFIG] policyId (record it):");
            console.log(uint256(policyId));
        }
    }

    /// @notice Resolve and validate the policy-step inputs (before broadcast).
    function _resolvePolicyInput(Config memory cfg) internal view returns (PolicyInput memory input) {
        input.create = _envBoolOr(CREATE_POLICY_ENV, false);
        input.existingId = _envBytes32Or(POLICY_ID_ENV, bytes32(0));
        if (input.create && input.existingId != bytes32(0)) revert ConflictingPolicyConfig();
        input.user = _envAddressOr(POLICY_USER_ENV, address(0));
        input.activate = _envBoolOr(ACTIVATE_POLICY_ENV, false);
        input.allowlist = _envBoolOr(ALLOWLIST_POLICY_ENV, false);
        input.trustPolicyId = _envBytes32Or(TRUST_POLICY_ID_ENV, bytes32(0));
        if (
            (input.user != address(0) || input.activate || input.allowlist) && !input.create
                && input.existingId == bytes32(0)
        ) revert NoPolicySelected();
        if (input.trustPolicyId != bytes32(0) && cfg.trust == address(0)) {
            revert TrustRegistryNotConfigured();
        }
    }

    /// @notice Read-only pre-checks: code at every address, operator
    ///         authorization for every step, and wiring that must already
    ///         agree (anything else disagreeing is a wrong-address
    ///         configuration, not something to paper over).
    function _preChecks(Config memory cfg, address entryPoint, address operator) internal view {
        _requireCode(cfg.registry, "GasPassRegistry");
        _requireCode(cfg.defender, "SelfDefendingController");
        // 8.5.48 (M1): no code check when streams are disabled.
        if (cfg.stream != address(0)) _requireCode(cfg.stream, "GasStreamController");
        _requireCode(cfg.nft, "GasPassNFT");
        _requireCode(cfg.paymaster, "GasPassPaymaster");
        if (cfg.reservation != address(0)) _requireCode(cfg.reservation, "SponsorshipReservation");
        if (cfg.trust != address(0)) _requireCode(cfg.trust, "TrustRegistry");

        GasPassRegistry registry = GasPassRegistry(cfg.registry);
        SelfDefendingController defender = SelfDefendingController(cfg.defender);
        GasStreamController stream = GasStreamController(cfg.stream);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(cfg.paymaster));

        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), operator)) {
            revert NotAuthorizedForStep("registry admin (DEFAULT_ADMIN_ROLE)", operator);
        }
        if (paymaster.owner() != operator) {
            revert NotAuthorizedForStep("paymaster owner", operator);
        }
        // 8.5.48 (M1): no stream-owner check when streams are off.
        if (cfg.stream != address(0) && stream.owner() != operator) {
            revert NotAuthorizedForStep("stream controller owner", operator);
        }
        if (!defender.hasRole(defender.DEFAULT_ADMIN_ROLE(), operator)) {
            revert NotAuthorizedForStep("defender admin (DEFAULT_ADMIN_ROLE)", operator);
        }
        if (cfg.trust != address(0)) {
            TrustRegistry trust = TrustRegistry(cfg.trust);
            if (!trust.hasRole(trust.DEFAULT_ADMIN_ROLE(), operator)) {
                revert NotAuthorizedForStep("trust registry admin (DEFAULT_ADMIN_ROLE)", operator);
            }
        }

        require(address(paymaster.entryPoint()) == entryPoint, "paymaster entryPoint mismatch");
        require(address(paymaster.registry()) == cfg.registry, "paymaster registry mismatch");
        require(address(paymaster.defender()) == cfg.defender, "paymaster defender mismatch");
        require(
            address(paymaster.streamController()) == cfg.stream,
            "paymaster streamController mismatch"
        );
        require(address(defender.registry()) == cfg.registry, "defender registry mismatch");
        // 8.5.48 (M1): no stream-registry check when streams are off.
        if (cfg.stream != address(0)) {
            require(stream.registry() == cfg.registry, "stream registry mismatch");
        }
    }

    /// @notice Wiring steps: registry → NFT, paymaster → reservation.
    ///         Each is skipped when already correct (idempotent).
    function _wire(Config memory cfg) internal {
        GasPassRegistry registry = GasPassRegistry(cfg.registry);
        if (address(registry.entitlementToken()) != cfg.nft) {
            registry.setEntitlementToken(cfg.nft);
            console.log("[CONFIG] registry.setEntitlementToken(nft)");
        } else {
            console.log("[CONFIG] registry entitlement token already set; skipped");
        }

        if (cfg.reservation != address(0)) {
            GasPassPaymaster paymaster = GasPassPaymaster(payable(cfg.paymaster));
            if (address(paymaster.reservation()) != cfg.reservation) {
                paymaster.setReservation(cfg.reservation);
                console.log("[CONFIG] paymaster.setReservation(reservation)");
            } else {
                console.log("[CONFIG] paymaster reservation already set; skipped");
            }
        } else {
            console.log("[CONFIG] no reservation configured; reservation layer stays disabled");
        }
    }

    /// @notice Defender settings: global caps (only when the env var is set
    ///         AND the value differs) and the deliberate guardian grant.
    /// @dev Phase 8.5 (8.5-CRIT-2): the defender backstop MUST be
    ///      configured at deployment — `globalSpendCap`,
    ///      `spendRateThreshold` AND `spendRateWindow` all default to 0
    ///      = disabled, and a threshold without a window can NEVER trip
    ///      (`evaluateAndTrip` no-ops when the window is 0). The script
    ///      therefore warns LOUDLY for each unset value and documents
    ///      the required derivation in the runbook (cap = funded
    ///      deposit; window = 3600 s; threshold = cap / window). The
    ///      values stay env-driven (not constructor defaults): they
    ///      must derive from the deployment's own funding, which the
    ///      contracts cannot know — a hard-coded default would be
    ///      either meaningless (too high) or bricking (too low), and
    ///      ARCHITECTURE.md §7 Q5 requires load-test data for any
    ///      stronger claim. The monitor must call
    ///      `defender.evaluateAndTrip()` on its cadence — the trip is
    ///      permissionless, but nothing calls it automatically.
    function _defenderSettings(Config memory cfg) internal {
        SelfDefendingController defender = SelfDefendingController(cfg.defender);
        if (vm.envExists(GLOBAL_SPEND_CAP_ENV)) {
            uint256 cap = vm.envUint(GLOBAL_SPEND_CAP_ENV);
            if (defender.globalSpendCap() != cap) {
                defender.setGlobalSpendCap(cap);
                console.log("[CONFIG] defender.setGlobalSpendCap:");
                console.log(cap);
            }
        } else {
            console.log("[CONFIG] WARNING: GASPASS_GLOBAL_SPEND_CAP unset - the defender global");
            console.log("[CONFIG] WARNING: spend cap stays DISABLED (0 = unlimited). Set it to the");
            console.log("[CONFIG] WARNING: funded EntryPoint deposit (see runbook sec. 3 step 2).");
        }
        if (vm.envExists(SPEND_RATE_THRESHOLD_ENV)) {
            uint256 threshold = vm.envUint(SPEND_RATE_THRESHOLD_ENV);
            if (defender.spendRateThreshold() != threshold) {
                defender.setSpendRateThreshold(threshold);
                console.log("[CONFIG] defender.setSpendRateThreshold:");
                console.log(threshold);
            }
        } else {
            console.log("[CONFIG] WARNING: GASPASS_SPEND_RATE_THRESHOLD unset - the spend-rate");
            console.log("[CONFIG] WARNING: trip stays DISABLED (0 = off). Set it to cap / window.");
        }
        if (vm.envExists(SPEND_RATE_WINDOW_ENV)) {
            uint256 window = vm.envUint(SPEND_RATE_WINDOW_ENV);
            if (defender.spendRateWindow() != window) {
                defender.setSpendRateWindow(window);
                console.log("[CONFIG] defender.setSpendRateWindow:");
                console.log(window);
            }
        } else {
            console.log("[CONFIG] WARNING: GASPASS_SPEND_RATE_WINDOW unset - without a window");
            console.log("[CONFIG] WARNING: evaluateAndTrip() can NEVER fire, even with a threshold.");
        }
        if (vm.envExists(DEFENDER_GUARDIAN_ENV)) {
            address defenderGuardian = vm.envAddress(DEFENDER_GUARDIAN_ENV);
            if (defenderGuardian != address(0)) {
                bytes32 guardianRole = defender.GUARDIAN_ROLE();
                if (!defender.hasRole(guardianRole, defenderGuardian)) {
                    defender.grantRole(guardianRole, defenderGuardian);
                    console.log("[CONFIG] defender granted GUARDIAN_ROLE to:");
                    console.log(defenderGuardian);
                }
            }
        }
    }

    /// @notice Policy step: create (DRAFT, deny-by-default) or reuse, then
    ///         authorize and/or activate as instructed, then allowlist on
    ///         the paymaster as instructed. Returns the policyId
    ///         (bytes32(0) when no policy step was requested).
    /// @dev Phase 8.5 (8.5-CRIT-2): creation is ADMIN-ONLY (the
    ///      operator is the registry admin — see `_preChecks`), and a
    ///      policy spends the paymaster's deposit ONLY after the
    ///      paymaster owner allowlists it
    ///      (`paymaster.setPolicyAllowed`, default DENY). The
    ///      allowlist step is therefore part of the deployment flow:
    ///      set GASPASS_ALLOWLIST_POLICY=1 together with
    ///      GASPASS_ACTIVATE_POLICY=1 for a policy that must sponsor
    ///      immediately; omit it (default 0) and the policy stays
    ///      inert until an owner allowlists it deliberately.
    function _policyStep(Config memory cfg, PolicyInput memory input, SponsorshipPolicy memory policy)
        internal
        returns (bytes32 policyId)
    {
        GasPassRegistry registry = GasPassRegistry(cfg.registry);
        policyId = input.existingId;
        if (input.create) {
            policyId = registry.createPolicy(policy);
            console.log("[CONFIG] policy created (DRAFT, deny-by-default):");
            console.log(uint256(policyId));
            console.log("[CONFIG] RECORD THIS policyId in deployments/atlantic-testnet.json");
        }
        if (policyId != bytes32(0)) {
            if (!registry.policyExists(policyId)) revert PolicyDoesNotExist(policyId);
            if (input.user != address(0)) {
                registry.authorizeUser(policyId, input.user, 0);
                console.log("[CONFIG] authorized user under policy:");
                console.log(input.user);
            }
            if (input.activate) {
                registry.activatePolicy(policyId);
                console.log("[CONFIG] policy ACTIVATED (still deny-by-default until targets are added)");
            }
            if (input.allowlist) {
                GasPassPaymaster paymaster = GasPassPaymaster(payable(cfg.paymaster));
                paymaster.setPolicyAllowed(policyId, true);
                console.log("[CONFIG] policy ALLOWLISTED on the paymaster (may now sponsor):");
                console.log(uint256(policyId));
            } else {
                console.log("[CONFIG] policy NOT allowlisted (GASPASS_ALLOWLIST_POLICY=0) - it");
                console.log("[CONFIG] cannot spend the deposit until the paymaster owner allowlists it.");
            }
        }
    }

    /// @notice Trust-rules step (only when GASPASS_TRUST_POLICY_ID is set).
    ///         Thresholds default to 0 (disabled); unknown targets fail closed.
    function _trustStep(Config memory cfg, PolicyInput memory input) internal {
        if (input.trustPolicyId == bytes32(0)) return;
        TrustRegistry trust = TrustRegistry(cfg.trust);
        TrustRegistry.TrustRules memory rules = TrustRegistry.TrustRules({
            maxSpendVelocityPerHour: _envUintOr(
                "GASPASS_TRUST_MAX_SPEND_VELOCITY_PER_HOUR_WEI", 0
            ),
            maxQuotaExhaustionsPerDay: _envUintOr(
                "GASPASS_TRUST_MAX_QUOTA_EXHAUSTIONS_PER_DAY", 0
            ),
            maxFailuresPerHour: _envUintOr("GASPASS_TRUST_MAX_FAILURES_PER_HOUR", 0),
            allowUnknownTargets: _envBoolOr("GASPASS_TRUST_ALLOW_UNKNOWN_TARGETS", false),
            configured: false // setTrustRules forces configured = true
        });
        trust.setTrustRules(input.trustPolicyId, rules);
        console.log("[CONFIG] trust rules configured for policy:");
        console.log(uint256(input.trustPolicyId));
        console.log("[CONFIG] NOTE: trust is NOT wired into the paymaster (by design, B12).");
    }

    /// @notice Post-checks (read-only): assert the final state.
    function _postChecks(Config memory cfg, bytes32 policyId, bytes32 trustPolicyId, bool allowlisted)
        internal
        view
    {
        GasPassRegistry registry = GasPassRegistry(cfg.registry);
        require(
            address(registry.entitlementToken()) == cfg.nft, "post-check: entitlement token"
        );
        if (cfg.reservation != address(0)) {
            GasPassPaymaster paymaster = GasPassPaymaster(payable(cfg.paymaster));
            require(
                address(paymaster.reservation()) == cfg.reservation,
                "post-check: paymaster reservation"
            );
        }
        if (policyId != bytes32(0)) {
            require(registry.policyExists(policyId), "post-check: policy exists");
            if (allowlisted) {
                GasPassPaymaster paymaster = GasPassPaymaster(payable(cfg.paymaster));
                require(
                    paymaster.allowedPolicies(policyId),
                    "post-check: policy allowlisted on paymaster"
                );
            }
        }
        if (trustPolicyId != bytes32(0)) {
            TrustRegistry.TrustRules memory stored =
                TrustRegistry(cfg.trust).getTrustRules(trustPolicyId);
            require(stored.configured, "post-check: trust rules configured");
        }
    }

    /// @notice Build the initial policy from env vars (defaults = tested
    ///         harness defaults). allowedTargets / allowedSelectors are
    ///         EMPTY (deny-by-default) — targets are added later with
    ///         registry.updatePolicy as a deliberate step.
    function _buildPolicy(address admin, address paymasterAddr)
        internal
        view
        returns (SponsorshipPolicy memory policy)
    {
        address sponsor = _envAddressOr(SPONSOR_ENV, admin);
        uint256 maxGasPerTx = _envUintOr("GASPASS_POLICY_MAX_GAS_PER_TX", 500_000);
        uint256 maxCallGas = _envUintOr("GASPASS_POLICY_MAX_CALL_GAS", 300_000);
        uint256 maxVerificationGas = _envUintOr("GASPASS_POLICY_MAX_VERIFICATION_GAS", 150_000);
        uint256 maxPreVerificationGas =
            _envUintOr("GASPASS_POLICY_MAX_PRE_VERIFICATION_GAS", 50_000);
        if (
            maxGasPerTx == 0 || maxCallGas > maxGasPerTx || maxVerificationGas > maxGasPerTx
                || maxPreVerificationGas > maxGasPerTx
        ) revert IncoherentPolicyCaps();

        policy = SponsorshipPolicy({
            policyId: bytes32(0), // registry assigns the real ID
            sponsor: sponsor,
            paymaster: paymasterAddr,
            entitlementTokenId: _envUintOr("GASPASS_POLICY_ENTITLEMENT_TOKEN_ID", 0),
            entitlementToken: _envAddressOr("GASPASS_POLICY_ENTITLEMENT_TOKEN", address(0)),
            maxGasPerTx: maxGasPerTx,
            maxCallGasLimit: maxCallGas,
            maxVerificationGasLimit: maxVerificationGas,
            maxPreVerificationGas: maxPreVerificationGas,
            maxSpendPerTx: _envUintOr("GASPASS_POLICY_MAX_SPEND_PER_TX_WEI", 1 ether),
            perUserCap: _envUintOr("GASPASS_POLICY_PER_USER_CAP_WEI", 10 ether),
            sponsorBudget: _envUintOr("GASPASS_POLICY_SPONSOR_BUDGET_WEI", 100 ether),
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: new address[](0),
            allowedSelectors: new bytes4[](0),
            expiry: _envUintOr("GASPASS_POLICY_EXPIRY", 0),
            status: PolicyStatus.DRAFT, // createPolicy forces DRAFT regardless
            // Phase 8.5.48 (F1 = FG-8): the policy MUST require a
            // reservation. With requiresReservation == false the later
            // FundPaymaster step reverts
            // FundingGateRejected(policyId, "requiresReservation-false")
            // (demonstrated live in the 8.5.47 ON rehearsal, Step 3
            // dry-run) — the as-shipped Configure -> Fund order only
            // works with this set to true. Do NOT work around a funding
            // failure by zeroing defender params (the latch blocks that:
            // CapRemovalWhilePolicyLive). Fallback if this fix is ever
            // reverted: fund BEFORE Configure (runbook order swap,
            // FundPaymaster first while no policy is bound, so the gate
            // is skipped) — see the deployment runbook §9, item F1.
            requiresReservation: true
        });
    }

    /// @notice bytes32 env var with a default (hex string, e.g. a policyId).
    function _envBytes32Or(string memory name, bytes32 defaultValue)
        internal
        view
        returns (bytes32)
    {
        return vm.envOr(name, defaultValue);
    }
}
