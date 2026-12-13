// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {NetworkSafetyGate} from "./NetworkSafetyGate.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";
import {VerifyWiringLib} from "./VerifyWiring.s.sol";

/// @title DeployFullStackUnit — full-stack redeploy procedure (plan gap G-1)
/// @notice Closes gap G-1 of docs/submission/FULL_STACK_REDEPLOY_PLAN.md
///         IN CODE ONLY: this script is the executable form of the plan's
///         19-transaction sequence — a FRESH registry + ScopedAuthorization
///         (deployed AND wired via `registry.setScopedAuthorization`) +
///         defender + paymaster + reservation as ONE unit, streams OFF
///         (stream controller = address(0); R-23 stays OPEN), policy with
///         `requiresReservation = true`, funding through the gated
///         `fundPolicy` path, activation, and (only when a sponsor
///         signature is supplied) registration of the scoped grant as the
///         user's ONLY authorization source.
///
///         NOTHING here has been broadcast. A live run remains owner-gated:
///         explicit approval naming the step, the outlay cap, and the
///         wallet (plan §2 G-2/G-3, §4, §9). The grant signature is a
///         separate signing approval; without it the procedure stops
///         after activation with `grantRegistered = false`.
///
///         Transaction sequence (broadcast, one operator wallet, sequential
///         nonces — exactly the plan §1 table):
///           1  CREATE2 GasPassPaymasterLib (forge library deployment)
///           2  CREATE GasPassRegistry
///           3  CREATE ScopedAuthorization(registry, entryPoint)
///           4  registry.setScopedAuthorization(SA)   <-- the G-1 wiring
///           5  CREATE SelfDefendingController(registry, previewed policyId)
///           6  CREATE GasPassPaymaster (stream = address(0))
///           7  CREATE SponsorshipReservation (stream = address(0))
///           8  paymaster.setReservation(reservation)
///           9  reservation.setReserver(reserver, true)
///          10  registry.createPolicy (requiresReservation = true)
///          11  paymaster.setFeeCeiling
///          12  defender.setSpendRateWindow
///          13  defender.setGlobalSpendCap (derived, FG-5)
///          14  defender.setSpendRateThreshold (derived, FG-5)
///          15  paymaster.setPolicyAllowed(policyId, true) (binds/freezes)
///          16  transfer funding -> paymaster (shortfall only; see below)
///          17  paymaster.fundPolicy (funding gate checked first)
///          18  registry.activatePolicy
///          19  SA.registerAuthorization(grant, sponsorSig) [if supplied]
///
///         Predicted addresses: `predictAddresses(operator, startNonce)`
///         derives the CREATE addresses for steps 2/3/5/6/7 from the
///         operator's starting nonce (step 1's library deployment also
///         consumes one operator nonce). When expected addresses are
///         supplied in the config, the procedure (a) reverts BEFORE any
///         deployment if a predicted address already carries code, and
///         (b) reverts on any deployed-vs-predicted mismatch — a nonce
///         drift mid-sequence stops the procedure, never silently
///         continues (plan §4 abort conditions). `run()` requires the
///         operator address + starting nonce from env so predictions are
///         always computed, logged, and enforced in a live run.
///
///         Stop conditions (all fail closed, revert — never warn-and-go):
///         streams declared on; zero sponsor/user/reserver (plan G-2
///         identities must be named); empty target/selector allowlist;
///         zero maxSpendPerTx / feeCeiling; funding above the declared
///         outlay cap; admin/owner different from the operator (the
///         exact 19-tx sequence has no role-grant tx — a different admin
///         identity is an owner decision requiring a re-costed plan);
///         partial reuse; reuse whose registry SA pointer disagrees;
///         any wiring read-back mismatch; funding-gate failure; grant
///         signature supplied without funding (grant registers only
///         after activation, plan §4) or with a scope outside the
///         policy allowlist.
///
///         Reuse (two-invocation live flow, mirroring DeployPerPolicyUnit):
///         supply ALL FIVE unit addresses to re-run funding/activation
///         against a deployed-but-unfunded unit; supply none for fresh.
///         A deploy-only run is `fundingAmount = 0` (steps 1-15, no
///         funding/activation/grant). Step 16 transfers only the
///         shortfall, so a reuse run whose paymaster was pre-funded by
///         a plain operator transfer sends no step-16 tx — predictions
///         only bind the fresh sequence, where the shortfall is the
///         full funding amount.
///
///         Backward compatibility: DeployGasPass / DeployPerPolicyUnit are
///         untouched; this is an additional procedure for the fresh
///         full-stack unit only.
///
///         REQUIRED ENV (live run): GASPASS_ENTRYPOINT, GASPASS_ADMIN
///         (= operator), GASPASS_OPERATOR_START_NONCE,
///         GASPASS_FULLSTACK_SPONSOR, GASPASS_FULLSTACK_USER,
///         GASPASS_FULLSTACK_RESERVER, GASPASS_FULLSTACK_TARGET,
///         GASPASS_FULLSTACK_SELECTOR (uint32), GASPASS_STREAMS_ENABLED
///         (must be "0"), GASPASS_FULLSTACK_MAX_SPEND_PER_TX_WEI,
///         GASPASS_FULLSTACK_FEE_CEILING_WEI,
///         GASPASS_FULLSTACK_OUTLAY_CAP_WEI.
contract DeployFullStackUnit is GasPassDeployBase {
    struct FullStackConfig {
        address entryPoint;
        address admin; // must equal the operator (msg.sender) or zero
        address guardian;
        uint48 validityWindow;
        uint256 feeCeiling;
        uint256 fundingAmount; // 0 = deploy-only (steps 1-15)
        uint256 outlayCap; // funding must not exceed this (0 = unset, fresh run reverts)
        address sponsor;
        address user; // scoped-grant user; NEVER registry-authorized here
        address reserver;
        uint256 maxSpendPerTx;
        uint256 maxGasPerTx;
        uint256 perUserCap;
        uint256 sponsorBudget;
        uint256 spendRateWindow;
        address[] allowedTargets;
        bytes4[] allowedSelectors;
        bool streamsEnabled; // must be false (plan: streams OFF, R-23 OPEN)
        // Optional step 19: sponsor-signed scoped grant. Empty signature
        // = stop after activation (signing is a separate approval, G-2).
        uint256 grantMaxCost;
        uint256 grantNonce;
        uint256 grantExpiry;
        bytes grantSignature;
        // Optional predicted addresses (zero = not enforced). run()
        // always fills these from predictAddresses().
        address expectedRegistry;
        address expectedScopedAuthorization;
        address expectedDefender;
        address expectedPaymaster;
        address expectedReservation;
        // Reuse: all five set = reuse; all zero = fresh.
        address registry;
        address scopedAuthorization;
        address defender;
        address paymaster;
        address reservation;
    }

    struct FullStackUnit {
        address registry;
        address scopedAuthorization;
        address defender;
        address paymaster;
        address reservation;
        bytes32 policyId;
        uint256 worstPrime;
        uint256 holdback;
        uint256 cap;
        uint256 threshold;
        uint256 window;
        uint256 depositAfter;
        bool grantRegistered;
    }

    error StreamsMustBeOff();
    error MissingIdentity(string role);
    error EmptyAllowlist();
    error AllowlistLengthMismatch();
    error ProcedureRequiresNonzeroMaxSpend();
    error ProcedureRequiresFeeCeiling();
    error OutlayCapUnset();
    error FundingExceedsOutlayCap(uint256 funding, uint256 cap);
    error AdminMustBeOperator(address admin, address operator);
    error PartialUnitReuse();
    error PredictedAddressOccupied(string what, address predicted);
    error PredictionMismatch(string what, address predicted, address actual);
    error WiringMismatch(string what);
    error FundingGateFailed(bytes32 policyId, string reason);
    error GrantRequiresFunding();
    error GrantScopeOutsideAllowlist();
    error InvalidValidityWindow(uint48 window);

    /// @notice CREATE addresses for the fresh sequence from the
    ///         operator's starting nonce. Nonce offsets count every
    ///         broadcast tx: 0 = lib deployment, 1 = registry,
    ///         2 = SA, 3 = setScopedAuthorization, 4 = defender,
    ///         5 = paymaster, 6 = reservation.
    function predictAddresses(address operator, uint256 startNonce)
        public
        pure
        returns (
            address registry,
            address scopedAuthorization,
            address defender,
            address paymaster,
            address reservation
        )
    {
        registry = _createAddress(operator, startNonce + 1);
        scopedAuthorization = _createAddress(operator, startNonce + 2);
        defender = _createAddress(operator, startNonce + 4);
        paymaster = _createAddress(operator, startNonce + 5);
        reservation = _createAddress(operator, startNonce + 6);
    }

    /// @dev CREATE address: keccak256(rlp([sender, nonce]))[12:].
    function _createAddress(address sender, uint256 nonce) internal pure returns (address) {
        bytes memory rlp;
        if (nonce == 0) {
            rlp = abi.encodePacked(bytes1(0xd6), bytes1(0x94), sender, bytes1(0x80));
        } else if (nonce < 0x80) {
            rlp = abi.encodePacked(bytes1(0xd6), bytes1(0x94), sender, bytes1(uint8(nonce)));
        } else {
            bytes memory n = _minimalBytes(nonce);
            rlp = abi.encodePacked(
                bytes1(uint8(0xd6 + n.length)), bytes1(0x94), sender, bytes1(uint8(0x80 + n.length)), n
            );
        }
        return address(uint160(uint256(keccak256(rlp))));
    }

    function _minimalBytes(uint256 v) internal pure returns (bytes memory out) {
        uint256 len = 0;
        for (uint256 t = v; t != 0; t >>= 8) len++;
        out = new bytes(len);
        for (uint256 i = len; i > 0; i--) {
            out[i - 1] = bytes1(uint8(v));
            v >>= 8;
        }
    }

    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address admin = _requiredEnvAddress(ADMIN_ENV);
        string memory rpcUrl = _resolveRpcUrl();

        // [GATE FIRST] Any failure here aborts before any deployment step.
        runFullGate(rpcUrl, entryPoint);

        FullStackConfig memory cfg = _resolveConfig(entryPoint, admin);

        // Predictions are mandatory in a live run: computed from the
        // operator's declared starting nonce, logged before broadcast,
        // and enforced inside deployFullStack (occupied/mismatch stops).
        uint256 startNonce = _envUintOr("GASPASS_OPERATOR_START_NONCE", type(uint256).max);
        if (startNonce == type(uint256).max) {
            revert NetworkSafetyGate.MissingConfig("GASPASS_OPERATOR_START_NONCE");
        }
        if (cfg.registry == address(0)) {
            (
                cfg.expectedRegistry,
                cfg.expectedScopedAuthorization,
                cfg.expectedDefender,
                cfg.expectedPaymaster,
                cfg.expectedReservation
            ) = predictAddresses(admin, startNonce);
            console.log("[FULLSTACK] predicted registry:");
            console.log(cfg.expectedRegistry);
            console.log("[FULLSTACK] predicted scopedAuthorization:");
            console.log(cfg.expectedScopedAuthorization);
            console.log("[FULLSTACK] predicted defender:");
            console.log(cfg.expectedDefender);
            console.log("[FULLSTACK] predicted paymaster:");
            console.log(cfg.expectedPaymaster);
            console.log("[FULLSTACK] predicted reservation:");
            console.log(cfg.expectedReservation);
        }

        vm.startBroadcast();
        FullStackUnit memory unit = deployFullStack(cfg);
        vm.stopBroadcast();

        _logSummary(cfg, unit);
    }

    /// @notice The procedure itself. Callable directly from tests (no
    ///         broadcast) and from run(). In a broadcast run the
    ///         operator EOA is msg.sender for every step; in tests this
    ///         script contract is the operator, so it must hold the
    ///         funding amount when fundingAmount > 0.
    function deployFullStack(FullStackConfig memory cfg)
        public
        returns (FullStackUnit memory unit)
    {
        _validateConfig(cfg);
        bool reuse = cfg.paymaster != address(0);
        if (reuse) {
            _loadReuse(cfg, unit);
        } else {
            _assertPredictedEmpty(cfg);
            _deployFresh(cfg, unit);
        }
        _verifyLibraryLink(unit.paymaster);
        _wireAndAssert(cfg, unit, reuse);
        _policyAndConfigure(cfg, unit, reuse);
        if (cfg.fundingAmount == 0) return unit; // deploy-only stop
        _fundActivateGrant(cfg, unit);
        return unit;
    }

    function _validateConfig(FullStackConfig memory cfg) internal view {
        if (cfg.streamsEnabled) revert StreamsMustBeOff();
        if (cfg.sponsor == address(0)) revert MissingIdentity("sponsor");
        if (cfg.user == address(0)) revert MissingIdentity("user");
        if (cfg.reserver == address(0)) revert MissingIdentity("reserver");
        if (cfg.allowedTargets.length == 0) revert EmptyAllowlist();
        if (cfg.allowedTargets.length != cfg.allowedSelectors.length) {
            revert AllowlistLengthMismatch();
        }
        if (cfg.maxSpendPerTx == 0) revert ProcedureRequiresNonzeroMaxSpend();
        if (cfg.feeCeiling == 0) revert ProcedureRequiresFeeCeiling();
        if (cfg.validityWindow < 60 || cfg.validityWindow > 3600) {
            revert InvalidValidityWindow(cfg.validityWindow);
        }
        if (cfg.admin == address(0)) revert MissingIdentity("admin/operator");
        // In a broadcast run the operator EOA is msg.sender and every
        // step executes as its transaction; in tests this script
        // contract is the operator (cfg.admin = address(this)) and the
        // wiring read-backs below enforce that it holds the roles.
        if (_isBroadcast() && cfg.admin != msg.sender) {
            revert AdminMustBeOperator(cfg.admin, msg.sender);
        }
        _requireCode(cfg.entryPoint, "EntryPoint");
        if (cfg.fundingAmount > 0) {
            if (cfg.outlayCap == 0) revert OutlayCapUnset();
            if (cfg.fundingAmount > cfg.outlayCap) {
                revert FundingExceedsOutlayCap(cfg.fundingAmount, cfg.outlayCap);
            }
        }
        if (cfg.grantSignature.length > 0) {
            if (cfg.fundingAmount == 0) revert GrantRequiresFunding();
            // Grant scope is the first allowlist pair by construction;
            // a zero target/selector there can never be a valid scope.
            if (cfg.allowedTargets[0] == address(0) || cfg.allowedSelectors[0] == bytes4(0)) {
                revert GrantScopeOutsideAllowlist();
            }
        }
    }

    function _assertPredictedEmpty(FullStackConfig memory cfg) internal view {
        _assertEmpty("registry", cfg.expectedRegistry);
        _assertEmpty("scopedAuthorization", cfg.expectedScopedAuthorization);
        _assertEmpty("defender", cfg.expectedDefender);
        _assertEmpty("paymaster", cfg.expectedPaymaster);
        _assertEmpty("reservation", cfg.expectedReservation);
    }

    function _assertEmpty(string memory what, address predicted) internal view {
        if (predicted != address(0) && predicted.code.length != 0) {
            revert PredictedAddressOccupied(what, predicted);
        }
    }

    function _assertPredicted(string memory what, address predicted, address actual)
        internal
        pure
    {
        if (predicted != address(0) && predicted != actual) {
            revert PredictionMismatch(what, predicted, actual);
        }
    }

    function _deployFresh(FullStackConfig memory cfg, FullStackUnit memory unit) internal {
        // Steps 2-4: registry, SA, and the G-1 wiring between them.
        // (Step 1, the library deployment, is inserted by forge before
        // the paymaster CREATE in a broadcast run.)
        GasPassRegistry registry = new GasPassRegistry();
        unit.registry = address(registry);
        _assertPredicted("registry", cfg.expectedRegistry, unit.registry);

        ScopedAuthorization auth = new ScopedAuthorization(unit.registry, cfg.entryPoint);
        unit.scopedAuthorization = address(auth);
        _assertPredicted(
            "scopedAuthorization", cfg.expectedScopedAuthorization, unit.scopedAuthorization
        );

        registry.setScopedAuthorization(unit.scopedAuthorization);
        if (registry.scopedAuthorization() != unit.scopedAuthorization) {
            revert WiringMismatch("registry.scopedAuthorization after set");
        }

        // Step 5: defender bound to the previewed next policy id.
        unit.defender =
            address(new SelfDefendingController(unit.registry, registry.previewNextPolicyId()));
        _assertPredicted("defender", cfg.expectedDefender, unit.defender);

        // Steps 6-7: paymaster + reservation, streams OFF (address(0)).
        unit.paymaster = address(
            new GasPassPaymaster(
                cfg.entryPoint,
                unit.registry,
                unit.defender,
                address(0),
                cfg.admin,
                cfg.guardian,
                cfg.validityWindow
            )
        );
        _assertPredicted("paymaster", cfg.expectedPaymaster, unit.paymaster);

        unit.reservation = address(
            new SponsorshipReservation(unit.registry, address(0), unit.paymaster, cfg.admin)
        );
        _assertPredicted("reservation", cfg.expectedReservation, unit.reservation);
    }

    function _loadReuse(FullStackConfig memory cfg, FullStackUnit memory unit) internal view {
        if (
            cfg.registry == address(0) || cfg.scopedAuthorization == address(0)
                || cfg.defender == address(0) || cfg.reservation == address(0)
        ) revert PartialUnitReuse();
        unit.registry = cfg.registry;
        unit.scopedAuthorization = cfg.scopedAuthorization;
        unit.defender = cfg.defender;
        unit.paymaster = cfg.paymaster;
        unit.reservation = cfg.reservation;
        _requireCode(unit.registry, "registry");
        _requireCode(unit.scopedAuthorization, "scopedAuthorization");
        _requireCode(unit.defender, "defender");
        _requireCode(unit.paymaster, "paymaster");
        _requireCode(unit.reservation, "reservation");
        // A reuse run never rewires the SA pointer silently: if the
        // registry does not already point at this SA, stop (the unit
        // is not the one this procedure deployed).
        if (GasPassRegistry(unit.registry).scopedAuthorization() != unit.scopedAuthorization) {
            revert WiringMismatch("reuse registry.scopedAuthorization");
        }
    }

    function _wireAndAssert(FullStackConfig memory cfg, FullStackUnit memory unit, bool reuse)
        internal
    {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        ScopedAuthorization auth = ScopedAuthorization(unit.scopedAuthorization);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        SelfDefendingController defender = SelfDefendingController(unit.defender);
        SponsorshipReservation reservation = SponsorshipReservation(unit.reservation);

        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), cfg.admin)) {
            revert WiringMismatch("operator is not registry admin");
        }
        // SA back-pointers must name THIS registry + EntryPoint.
        if (address(auth.registry()) != unit.registry) {
            revert WiringMismatch("SA.registry");
        }
        if (auth.entryPoint() != cfg.entryPoint) revert WiringMismatch("SA.entryPoint");
        if (registry.scopedAuthorization() != unit.scopedAuthorization) {
            revert WiringMismatch("registry.scopedAuthorization");
        }

        // Steps 8-9 (idempotent on reuse).
        if (address(paymaster.reservation()) != unit.reservation) {
            paymaster.setReservation(unit.reservation);
        }
        if (!reservation.reservers(cfg.reserver)) {
            reservation.setReserver(cfg.reserver, true);
        }

        // Read-back closure: no pointer to any other unit's component,
        // streams OFF everywhere.
        if (address(paymaster.registry()) != unit.registry) {
            revert WiringMismatch("paymaster.registry");
        }
        if (address(paymaster.defender()) != unit.defender) {
            revert WiringMismatch("paymaster.defender");
        }
        if (address(paymaster.streamController()) != address(0)) {
            revert WiringMismatch("paymaster.streamController must be 0 (streams OFF)");
        }
        if (address(paymaster.reservation()) != unit.reservation) {
            revert WiringMismatch("paymaster.reservation");
        }
        if (address(defender.registry()) != unit.registry) {
            revert WiringMismatch("defender.registry");
        }
        if (address(reservation.registry()) != unit.registry) {
            revert WiringMismatch("reservation.registry");
        }
        if (address(reservation.paymaster()) != unit.paymaster) {
            revert WiringMismatch("reservation.paymaster");
        }
        if (!reservation.reservers(cfg.reserver)) {
            revert WiringMismatch("reservation reserver not authorised");
        }
        // Cross-component attestation (pre-binding; re-run post-binding).
        VerifyWiringLib.verify(unit.paymaster);
        if (reuse) {
            unit.policyId = registry.paymasterPolicy(unit.paymaster);
            if (unit.policyId == bytes32(0)) {
                revert WiringMismatch("no policy bound to reused paymaster");
            }
        }
    }

    function _policyAndConfigure(
        FullStackConfig memory cfg,
        FullStackUnit memory unit,
        bool reuse
    ) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        SelfDefendingController defender = SelfDefendingController(unit.defender);

        if (!reuse) {
            // Step 10: policy, requiresReservation, narrow allowlist.
            SponsorshipPolicy memory policy = SponsorshipPolicy({
                policyId: bytes32(0),
                sponsor: cfg.sponsor,
                paymaster: unit.paymaster,
                entitlementTokenId: 0,
                entitlementToken: address(0),
                maxGasPerTx: cfg.maxGasPerTx,
                maxCallGasLimit: 0,
                maxVerificationGasLimit: 0,
                maxPreVerificationGas: 0,
                maxSpendPerTx: cfg.maxSpendPerTx,
                perUserCap: cfg.perUserCap,
                sponsorBudget: cfg.sponsorBudget,
                txCountCap: 0,
                dailyTxLimit: 0,
                dailySpendLimit: 0,
                windowSeconds: 0,
                maxTxPerWindow: 0,
                allowedTargets: cfg.allowedTargets,
                allowedSelectors: cfg.allowedSelectors,
                expiry: 0,
                status: PolicyStatus.DRAFT,
                requiresReservation: true
            });
            unit.policyId = registry.createPolicy(policy);
            if (defender.policyId() != unit.policyId) {
                revert WiringMismatch("defender.policyId != created policyId (preview stale)");
            }
        }
        if (registry.getPolicy(unit.policyId).paymaster != unit.paymaster) {
            revert WiringMismatch("policy.paymaster");
        }
        if (registry.getPolicy(unit.policyId).sponsor != cfg.sponsor) {
            revert WiringMismatch("policy.sponsor");
        }
        if (!registry.getPolicy(unit.policyId).requiresReservation) {
            revert WiringMismatch("policy.requiresReservation must be true");
        }
        if (defender.policyId() != unit.policyId) {
            revert WiringMismatch("defender.policyId");
        }

        // Steps 11-14: fee ceiling, defender window, derived cap/threshold.
        if (paymaster.feeCeiling() != cfg.feeCeiling) {
            paymaster.setFeeCeiling(cfg.feeCeiling);
        }
        if (defender.spendRateWindow() != cfg.spendRateWindow) {
            defender.setSpendRateWindow(cfg.spendRateWindow);
        }
        if (cfg.fundingAmount > 0) {
            (, unit.worstPrime, unit.holdback, unit.cap, unit.threshold, unit.window) =
                paymaster.fundingDerivation(unit.policyId, cfg.fundingAmount);
            if (defender.globalSpendCap() != unit.cap) {
                defender.setGlobalSpendCap(unit.cap);
            }
            if (defender.spendRateThreshold() != unit.threshold) {
                defender.setSpendRateThreshold(unit.threshold);
            }
            if (defender.globalSpendCap() != unit.cap) {
                revert WiringMismatch("defender.globalSpendCap");
            }
            if (defender.spendRateThreshold() != unit.threshold) {
                revert WiringMismatch("defender.spendRateThreshold");
            }
            if (defender.spendRateWindow() != unit.window) {
                revert WiringMismatch("defender.spendRateWindow");
            }
        } else {
            unit.window = cfg.spendRateWindow;
        }

        // Step 15: allowlist (binds the paymaster, freezes pointers).
        if (!paymaster.allowedPolicies(unit.policyId)) {
        // Legacy 84-byte paymasterData OFF (116-byte only): contract
        // default is false; flip explicitly + read back before binding
        // freezes the setter, so a reused/older paymaster cannot join
        // this unit with the migration window still open.
        if (paymaster.legacyPaymasterDataAllowed()) {
            paymaster.setLegacyPaymasterDataAllowed(false);
        }
        if (paymaster.legacyPaymasterDataAllowed()) revert WiringMismatch("legacyPaymasterDataAllowed");
            paymaster.setPolicyAllowed(unit.policyId, true);
        }
        if (paymaster.boundPolicyId() != unit.policyId) {
            revert WiringMismatch("boundPolicyId");
        }
        VerifyWiringLib.verify(unit.paymaster);
        // NOTE: cfg.user is deliberately NOT registry-authorized. The
        // scoped grant must remain the only authorization source or the
        // scope proof is void (OR semantics, plan §4).
    }

    function _fundActivateGrant(FullStackConfig memory cfg, FullStackUnit memory unit)
        internal
    {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));

        // Step 16: transfer the funding shortfall to the paymaster.
        uint256 balance = unit.paymaster.balance;
        if (balance < cfg.fundingAmount) {
            (bool sent,) = unit.paymaster.call{value: cfg.fundingAmount - balance}("");
            if (!sent) revert WiringMismatch("funding transfer failed");
        }

        // Step 17: funding gate, then fundPolicy into the EP deposit.
        (bool ok, string memory reason) =
            paymaster.checkFundingGate(unit.policyId, cfg.fundingAmount);
        if (!ok) revert FundingGateFailed(unit.policyId, reason);
        paymaster.fundPolicy(unit.policyId, cfg.fundingAmount);
        unit.depositAfter = paymaster.getDeposit();
        if (unit.depositAfter != cfg.fundingAmount) {
            revert WiringMismatch("depositAfter != funding");
        }
        if (paymaster.fundingSnapshot(unit.policyId) != cfg.fundingAmount) {
            revert WiringMismatch("fundingSnapshot != funding");
        }

        // Step 18: activate; the unit must read live.
        if (!registry.isPolicyActive(unit.policyId)) {
            registry.activatePolicy(unit.policyId);
        }
        if (!registry.isPolicyActive(unit.policyId)) {
            revert WiringMismatch("policy not ACTIVE");
        }
        if (!paymaster.isLive()) revert WiringMismatch("paymaster not live after funding");

        // Step 19 (optional): register the sponsor-signed scoped grant.
        if (cfg.grantSignature.length == 0) return;
        ScopedAuthorization.ScopedSponsorship memory grant = ScopedAuthorization
            .ScopedSponsorship({
            sponsor: cfg.sponsor,
            user: cfg.user,
            policyId: unit.policyId,
            target: cfg.allowedTargets[0],
            selector: cfg.allowedSelectors[0],
            maxCost: cfg.grantMaxCost,
            nonce: cfg.grantNonce,
            expiry: cfg.grantExpiry,
            entryPoint: cfg.entryPoint,
            paymaster: unit.paymaster
        });
        ScopedAuthorization(unit.scopedAuthorization)
            .registerAuthorization(grant, cfg.grantSignature);
        unit.grantRegistered = true;

        // Scope discrimination read-back: in-scope authorizes, a
        // different selector does not (the grant is the only source).
        address[] memory targets = new address[](1);
        targets[0] = cfg.allowedTargets[0];
        bytes4[] memory inSel = new bytes4[](1);
        inSel[0] = cfg.allowedSelectors[0];
        (bool inScope,) =
            registry.getAuthorizationForCalls(unit.policyId, cfg.user, targets, inSel);
        if (!inScope) revert WiringMismatch("registered grant does not authorize in-scope");
        bytes4[] memory outSel = new bytes4[](1);
        outSel[0] = bytes4(uint32(cfg.allowedSelectors[0]) ^ 1);
        (bool outScope,) =
            registry.getAuthorizationForCalls(unit.policyId, cfg.user, targets, outSel);
        if (outScope) revert WiringMismatch("grant authorizes out-of-scope selector");
    }

    function _resolveConfig(address entryPoint, address admin)
        internal
        view
        returns (FullStackConfig memory cfg)
    {
        cfg.entryPoint = entryPoint;
        cfg.admin = admin;
        cfg.guardian = _envAddressOr(GUARDIAN_ENV, address(0));
        cfg.validityWindow = uint48(_envUintOr(VALIDITY_WINDOW_ENV, 900));
        cfg.streamsEnabled = _requiredEnvBool("GASPASS_STREAMS_ENABLED");
        cfg.sponsor = _requiredEnvAddress("GASPASS_FULLSTACK_SPONSOR");
        cfg.user = _requiredEnvAddress("GASPASS_FULLSTACK_USER");
        cfg.reserver = _requiredEnvAddress("GASPASS_FULLSTACK_RESERVER");
        cfg.feeCeiling = _envUintOr("GASPASS_FULLSTACK_FEE_CEILING_WEI", 0);
        cfg.fundingAmount = _envUintOr("GASPASS_FULLSTACK_FUND_AMOUNT_WEI", 0);
        cfg.outlayCap = _envUintOr("GASPASS_FULLSTACK_OUTLAY_CAP_WEI", 0);
        cfg.maxSpendPerTx = _envUintOr("GASPASS_FULLSTACK_MAX_SPEND_PER_TX_WEI", 0);
        cfg.maxGasPerTx = _envUintOr("GASPASS_FULLSTACK_MAX_GAS_PER_TX", 500_000);
        cfg.perUserCap = _envUintOr("GASPASS_FULLSTACK_PER_USER_CAP_WEI", 0.05 ether);
        cfg.sponsorBudget = _envUintOr("GASPASS_FULLSTACK_SPONSOR_BUDGET_WEI", 1 ether);
        cfg.spendRateWindow = _envUintOr("GASPASS_FULLSTACK_SPEND_RATE_WINDOW", 3600);
        address target = _requiredEnvAddress("GASPASS_FULLSTACK_TARGET");
        cfg.allowedTargets = new address[](1);
        cfg.allowedTargets[0] = target;
        cfg.allowedSelectors = new bytes4[](1);
        cfg.allowedSelectors[0] =
            bytes4(uint32(_envUintOr("GASPASS_FULLSTACK_SELECTOR", 0)));
        cfg.grantMaxCost = _envUintOr("GASPASS_FULLSTACK_GRANT_MAX_COST_WEI", 0);
        cfg.grantNonce = _envUintOr("GASPASS_FULLSTACK_GRANT_NONCE", 0);
        cfg.grantExpiry = _envUintOr("GASPASS_FULLSTACK_GRANT_EXPIRY", 0);
        if (vm.envExists("GASPASS_FULLSTACK_GRANT_SIGNATURE")) {
            cfg.grantSignature = vm.envBytes("GASPASS_FULLSTACK_GRANT_SIGNATURE");
        }
        cfg.registry = _envAddressOr("GASPASS_FULLSTACK_REGISTRY_ADDRESS", address(0));
        cfg.scopedAuthorization =
            _envAddressOr("GASPASS_FULLSTACK_SCOPED_AUTH_ADDRESS", address(0));
        cfg.defender = _envAddressOr("GASPASS_FULLSTACK_DEFENDER_ADDRESS", address(0));
        cfg.paymaster = _envAddressOr("GASPASS_FULLSTACK_PAYMASTER_ADDRESS", address(0));
        cfg.reservation =
            _envAddressOr("GASPASS_FULLSTACK_RESERVATION_ADDRESS", address(0));
    }

    function _logSummary(FullStackConfig memory cfg, FullStackUnit memory unit)
        internal
        view
    {
        console.log("[FULLSTACK] === full-stack unit ===");
        console.log("[FULLSTACK] registry:");
        console.log(unit.registry);
        console.log("[FULLSTACK] scopedAuthorization (wired):");
        console.log(unit.scopedAuthorization);
        console.log("[FULLSTACK] defender:");
        console.log(unit.defender);
        console.log("[FULLSTACK] paymaster:");
        console.log(unit.paymaster);
        console.log("[FULLSTACK] reservation:");
        console.log(unit.reservation);
        console.log("[FULLSTACK] policyId:");
        console.logBytes32(unit.policyId);
        if (cfg.fundingAmount == 0) {
            console.log("[FULLSTACK] deploy-only: NOT funded, NOT activated, no grant.");
        } else {
            console.log("[FULLSTACK] deposit after funding (wei):");
            console.log(unit.depositAfter);
            console.log("[FULLSTACK] grant registered:");
            console.log(unit.grantRegistered);
        }
    }
}
