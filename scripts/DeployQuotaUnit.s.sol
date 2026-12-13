// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {QuotaEngine} from "../contracts/QuotaEngine.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";

/// @title DeployQuotaUnit — fixed QuotaEngine unit (maximal config, streams OFF)
/// @notice Fresh registry + ScopedAuthorization + defender + paymaster
///         (streamController = address(0), streams OFF — no controller
///         codehash pin is engaged on this unit) + QuotaEngine wired into
///         BOTH the registry (settlement feed, 210k forward stipend) and
///         the defender (validation consult, 125k stipend), configured
///         MAXIMALLY: sponsor budget, app budget, policy budget,
///         max-per-op, user cap, all six spend windows, both concurrency
///         caps, target cap, selector cap, reservations-never flag and
///         sentinel warm-up — the configuration that deadlocked before
///         the Sergeant-2b fix. Existing live units are untouched.
///         Predicted addresses enforced from operator start nonce
///         (offsets: 0 lib, 1 registry, 2 SA, 3 setSA, 4 defender,
///         5 paymaster, 6 reservation, 7 quotaEngine). Policy
///         requiresReservation=true (funding gate); the ENGINE's
///         reservations-never flag is a separate layer (engine
///         reservations are never used; SponsorshipReservation is).
///         REQUIRED ENV: GASPASS_ENTRYPOINT, GASPASS_ADMIN,
///         GASPASS_OPERATOR_START_NONCE, GASPASS_QE_USER,
///         GASPASS_QE_TARGET, GASPASS_QE_SELECTOR (uint32).
///         Optional: GASPASS_QE_FUND_AMOUNT_WEI (default 0.09 ether; gate floor ~0.0812),
///         grant: GASPASS_QE_GRANT_MAX_COST_WEI / _NONCE / _EXPIRY /
///         _SIGNATURE.
contract DeployQuotaUnit is GasPassDeployBase {
    error PredictionMismatch(string what, address predicted, address actual);
    error PredictedAddressOccupied(string what, address predicted);
    error WiringMismatch(string what);
    error FundingGateFailed(bytes32 policyId, string reason);

    bytes32 internal constant APP_ID = keccak256("gaspass-quota-unit-20261213");
    uint256 internal constant WORST_OP_WEI = 1_370_000 * 1 gwei;

    struct Cfg {
        address entryPoint;
        address admin;
        address user;
        address target;
        bytes4 selector;
        uint256 fundingAmount;
        uint256 grantMaxCost;
        uint256 grantNonce;
        uint256 grantExpiry;
        bytes grantSignature;
    }

    struct Unit {
        address registry;
        address scopedAuthorization;
        address defender;
        address paymaster;
        address reservation;
        address quotaEngine;
        bytes32 policyId;
        uint256 cap;
        uint256 threshold;
        bool grantRegistered;
    }

    function predictAddresses(address operator, uint256 startNonce)
        public
        pure
        returns (
            address registry,
            address scopedAuthorization,
            address defender,
            address paymaster,
            address reservation,
            address quotaEngine
        )
    {
        registry = _createAddress(operator, startNonce + 1);
        scopedAuthorization = _createAddress(operator, startNonce + 2);
        defender = _createAddress(operator, startNonce + 4);
        paymaster = _createAddress(operator, startNonce + 5);
        reservation = _createAddress(operator, startNonce + 6);
        quotaEngine = _createAddress(operator, startNonce + 7);
    }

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
        runFullGate(rpcUrl, entryPoint);

        Cfg memory cfg;
        cfg.entryPoint = entryPoint;
        cfg.admin = admin;
        cfg.user = _requiredEnvAddress("GASPASS_QE_USER");
        cfg.target = _requiredEnvAddress("GASPASS_QE_TARGET");
        cfg.selector = bytes4(uint32(_envUintOr("GASPASS_QE_SELECTOR", 0)));
        cfg.fundingAmount = _envUintOr("GASPASS_QE_FUND_AMOUNT_WEI", 0.09 ether);
        cfg.grantMaxCost = _envUintOr("GASPASS_QE_GRANT_MAX_COST_WEI", 0);
        cfg.grantNonce = _envUintOr("GASPASS_QE_GRANT_NONCE", 0);
        cfg.grantExpiry = _envUintOr("GASPASS_QE_GRANT_EXPIRY", 0);
        if (vm.envExists("GASPASS_QE_GRANT_SIGNATURE")) {
            cfg.grantSignature = vm.envBytes("GASPASS_QE_GRANT_SIGNATURE");
        }
        uint256 startNonce = _envUintOr("GASPASS_OPERATOR_START_NONCE", type(uint256).max);
        if (startNonce == type(uint256).max) revert WiringMismatch("GASPASS_OPERATOR_START_NONCE unset");

        vm.startBroadcast();
        Unit memory unit = deployQuotaUnit(cfg, startNonce);
        vm.stopBroadcast();

        console.log("[QE] registry:");
        console.log(unit.registry);
        console.log("[QE] scopedAuthorization:");
        console.log(unit.scopedAuthorization);
        console.log("[QE] defender:");
        console.log(unit.defender);
        console.log("[QE] paymaster:");
        console.log(unit.paymaster);
        console.log("[QE] reservation:");
        console.log(unit.reservation);
        console.log("[QE] quotaEngine:");
        console.log(unit.quotaEngine);
        console.log("[QE] policyId:");
        console.logBytes32(unit.policyId);
        console.log("[QE] defender cap:");
        console.log(unit.cap);
        console.log("[QE] defender threshold:");
        console.log(unit.threshold);
        console.log("[QE] grant registered:");
        console.log(unit.grantRegistered);
    }

    function deployQuotaUnit(Cfg memory cfg, uint256 startNonce) public returns (Unit memory unit) {
        _deploy(cfg, startNonce, unit);
        _configure(cfg, unit);
        _configureQuota(cfg, unit);
        _fundGrant(cfg, unit);
        return unit;
    }

    function _deploy(Cfg memory cfg, uint256 startNonce, Unit memory unit) internal {
        address[6] memory pred;
        (pred[0], pred[1], pred[2], pred[3], pred[4], pred[5]) = predictAddresses(cfg.admin, startNonce);
        string[6] memory names =
            ["registry", "scopedAuthorization", "defender", "paymaster", "reservation", "quotaEngine"];
        for (uint256 i = 0; i < 6; i++) _assertEmpty(names[i], pred[i]);

        GasPassRegistry registry = new GasPassRegistry();
        unit.registry = address(registry);
        _assertPredicted(names[0], pred[0], unit.registry);
        unit.scopedAuthorization = address(new ScopedAuthorization(unit.registry, cfg.entryPoint));
        _assertPredicted(names[1], pred[1], unit.scopedAuthorization);
        registry.setScopedAuthorization(unit.scopedAuthorization);
        if (registry.scopedAuthorization() != unit.scopedAuthorization) {
            revert WiringMismatch("registry.scopedAuthorization");
        }

        unit.defender = address(new SelfDefendingController(unit.registry, registry.previewNextPolicyId()));
        _assertPredicted(names[2], pred[2], unit.defender);
        // Streams OFF: streamController = address(0) engages no codehash pin.
        unit.paymaster = address(
            new GasPassPaymaster(cfg.entryPoint, unit.registry, unit.defender, address(0), cfg.admin, address(0), 900)
        );
        _assertPredicted(names[3], pred[3], unit.paymaster);
        unit.reservation =
            address(new SponsorshipReservation(unit.registry, address(0), unit.paymaster, cfg.admin));
        _assertPredicted(names[4], pred[4], unit.reservation);
        unit.quotaEngine = address(new QuotaEngine(unit.registry));
        _assertPredicted(names[5], pred[5], unit.quotaEngine);
        GasPassPaymaster(payable(unit.paymaster)).setReservation(unit.reservation);
        SponsorshipReservation(unit.reservation).setReserver(cfg.admin, true);
    }

    function _configure(Cfg memory cfg, Unit memory unit) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));

        address[] memory targets = new address[](1);
        targets[0] = cfg.target;
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = cfg.selector;
        SponsorshipPolicy memory policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: cfg.admin,
            paymaster: unit.paymaster,
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 0,
            maxVerificationGasLimit: 0,
            maxPreVerificationGas: 0,
            maxSpendPerTx: 0.01 ether,
            perUserCap: 0.05 ether,
            sponsorBudget: 1 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: true
        });
        unit.policyId = registry.createPolicy(policy);
        if (SelfDefendingController(unit.defender).policyId() != unit.policyId) {
            revert WiringMismatch("defender.policyId != created policyId");
        }

        paymaster.setFeeCeiling(5 gwei);
        SelfDefendingController defender = SelfDefendingController(unit.defender);
        defender.setSpendRateWindow(3600);
        (, , , unit.cap, unit.threshold, ) = paymaster.fundingDerivation(unit.policyId, cfg.fundingAmount);
        defender.setGlobalSpendCap(unit.cap);
        defender.setSpendRateThreshold(unit.threshold);
        if (unit.cap == 0) revert WiringMismatch("derived defender cap is zero");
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

    /// @notice Maximal QuotaEngine configuration (every level at once) +
    ///         reservations-never + sentinel warm-up, wired into registry
    ///         (settlement) and defender (validation) BEFORE funding.
    function _configureQuota(Cfg memory cfg, Unit memory unit) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        SelfDefendingController defender = SelfDefendingController(unit.defender);
        QuotaEngine engine = QuotaEngine(unit.quotaEngine);

        registry.setQuotaEngine(unit.quotaEngine);
        defender.setQuotaEngine(unit.quotaEngine);
        engine.setConsumer(unit.registry, true);
        engine.setReserver(cfg.admin, true);
        engine.registerPolicy(unit.policyId, APP_ID);
        engine.setSponsorBudget(cfg.admin, 1 ether);
        engine.setAppBudget(APP_ID, 1 ether);
        engine.setPolicyCaps(unit.policyId, 1 ether, 0.01 ether);
        engine.setUserCap(unit.policyId, cfg.user, 0.05 ether);
        engine.setWindowCaps(unit.policyId, cfg.user, 0.05 ether, 0.1 ether, 0.2 ether, 0.05 ether, 0.1 ether, 0.2 ether);
        engine.setMaxConcurrent(unit.policyId, 10);
        engine.setSponsorMaxConcurrent(cfg.admin, 10);
        engine.setTargetCap(unit.policyId, cfg.target, 0.05 ether);
        engine.setSelectorCap(unit.policyId, cfg.selector, 0.05 ether);
        engine.setReservationsNever(unit.policyId, true);
        engine.warmUp(unit.policyId, cfg.user, cfg.target, cfg.selector);

        if (registry.quotaEngine() != unit.quotaEngine) revert WiringMismatch("registry.quotaEngine");
        if (defender.quotaEngine() != unit.quotaEngine) revert WiringMismatch("defender.quotaEngine");
        if (!engine.reservationsNever(unit.policyId)) revert WiringMismatch("reservationsNever not set");
        (bool ok, ) = engine.check(unit.policyId, cfg.user, WORST_OP_WEI);
        if (!ok) revert WiringMismatch("engine.check denies worst-case op under maximal config");
        (bool okScoped, ) = engine.checkScoped(unit.policyId, cfg.user, WORST_OP_WEI, cfg.target, cfg.selector);
        if (!okScoped) revert WiringMismatch("engine.checkScoped denies worst-case op under maximal config");
    }

    function _fundGrant(Cfg memory cfg, Unit memory unit) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        ScopedAuthorization auth = ScopedAuthorization(unit.scopedAuthorization);

        if (unit.paymaster.balance < cfg.fundingAmount) {
            (bool sent, ) = unit.paymaster.call{value: cfg.fundingAmount - unit.paymaster.balance}("");
            if (!sent) revert WiringMismatch("funding transfer failed");
        }
        (bool ok, string memory reason) = paymaster.checkFundingGate(unit.policyId, cfg.fundingAmount);
        if (!ok) revert FundingGateFailed(unit.policyId, reason);
        paymaster.fundPolicy(unit.policyId, cfg.fundingAmount);
        registry.activatePolicy(unit.policyId);
        if (!paymaster.isLive()) revert WiringMismatch("paymaster not live after funding");
        if (!SelfDefendingController(unit.defender).checkQuota(unit.policyId, cfg.user, WORST_OP_WEI)) {
            revert WiringMismatch("defender.checkQuota denies worst-case op (maximal deadlock?)");
        }

        if (cfg.grantSignature.length > 0) {
            ScopedAuthorization.ScopedSponsorship memory grant = ScopedAuthorization.ScopedSponsorship({
                sponsor: cfg.admin,
                user: cfg.user,
                policyId: unit.policyId,
                target: cfg.target,
                selector: cfg.selector,
                maxCost: cfg.grantMaxCost,
                nonce: cfg.grantNonce,
                expiry: cfg.grantExpiry,
                entryPoint: cfg.entryPoint,
                paymaster: unit.paymaster
            });
            auth.registerAuthorization(grant, cfg.grantSignature);
            unit.grantRegistered = true;
            address[] memory t = new address[](1);
            t[0] = cfg.target;
            bytes4[] memory inSel = new bytes4[](1);
            inSel[0] = cfg.selector;
            (bool inScope, ) = registry.getAuthorizationForCalls(unit.policyId, cfg.user, t, inSel);
            if (!inScope) revert WiringMismatch("grant does not authorize in-scope");
            bytes4[] memory outSel = new bytes4[](1);
            outSel[0] = bytes4(uint32(cfg.selector) ^ 1);
            (bool outScope, ) = registry.getAuthorizationForCalls(unit.policyId, cfg.user, t, outSel);
            if (outScope) revert WiringMismatch("grant authorizes out-of-scope selector");
        }
    }

    function _assertEmpty(string memory what, address predicted) internal view {
        if (predicted.code.length != 0) revert PredictedAddressOccupied(what, predicted);
    }

    function _assertPredicted(string memory what, address predicted, address actual) internal pure {
        if (predicted != actual) revert PredictionMismatch(what, predicted, actual);
    }
}
