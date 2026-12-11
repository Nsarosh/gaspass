// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";

/// @title DeployR23Unit — R-23 closure unit (streams ON under F-A bound)
/// @notice Executable form of evidence/r23-redeploy-prep/RUNBOOK.md
///         §3 (with the F-A latch step inserted after binding):
///         fresh registry + ScopedAuthorization + GasStreamController
///         + defender + paymaster + reservation as ONE unit, streams
///         ENABLED under the mandatory bound (defender cap derived
///         and nonzero, reservation mandatory, finite policy caps,
///         `enableStreamBounds()` latched before the stream link),
///         proof stream created/linked/checkpointed BEFORE funding
///         (pointer-freeze rule), funding through the gated
///         `fundPolicy` path, activation, and (only when a sponsor
///         signature is supplied) registration of the scoped grant.
///
///         Pin gate: the controller's extcodehash must equal
///         GASPASS_R23_EXPECTED_PIN (recomputed for the predicted
///         registry + exact build) immediately after deployment,
///         before the paymaster is deployed — mismatch reverts the
///         whole script run; in the identical-payload live flow the
///         same check is repeated read-only between steps.
///
///         Predicted addresses are enforced from the operator start
///         nonce (offsets: 0 lib, 1 registry, 2 SA, 3 setSA,
///         4 controller, 5 defender, 6 paymaster, 7 reservation).
///
///         REQUIRED ENV: GASPASS_ENTRYPOINT, GASPASS_ADMIN (operator),
///         GASPASS_OPERATOR_START_NONCE, GASPASS_R23_SPONSOR,
///         GASPASS_R23_USER, GASPASS_R23_RESERVER, GASPASS_R23_TARGET,
///         GASPASS_R23_SELECTOR (uint32), GASPASS_R23_EXPECTED_PIN
///         (bytes32), GASPASS_R23_STREAM_START, GASPASS_R23_STREAM_END.
///         Optional: GASPASS_R23_FUND_AMOUNT_WEI (default 0.1 ether),
///         GASPASS_R23_STREAM_CAP_WEI (default 0.005 ether),
///         GASPASS_R23_STREAM_RATE (default cap/3600),
///         grant: GASPASS_R23_GRANT_MAX_COST_WEI / _NONCE / _EXPIRY /
///         _SIGNATURE.
contract DeployR23Unit is GasPassDeployBase {
    error PredictionMismatch(string what, address predicted, address actual);
    error PredictedAddressOccupied(string what, address predicted);
    error PinMismatch(bytes32 expected, bytes32 actual);
    error WiringMismatch(string what);
    error FundingGateFailed(bytes32 policyId, string reason);

    struct Cfg {
        address entryPoint;
        address admin;
        address sponsor;
        address user;
        address reserver;
        address target;
        bytes4 selector;
        bytes32 expectedPin;
        uint256 fundingAmount;
        uint256 streamCap;
        uint256 streamRate;
        uint256 streamStart;
        uint256 streamEnd;
        uint256 grantMaxCost;
        uint256 grantNonce;
        uint256 grantExpiry;
        bytes grantSignature;
    }

    struct Unit {
        address registry;
        address scopedAuthorization;
        address streamController;
        address defender;
        address paymaster;
        address reservation;
        bytes32 policyId;
        bytes32 streamId;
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
            address streamController,
            address defender,
            address paymaster,
            address reservation
        )
    {
        registry = _createAddress(operator, startNonce + 1);
        scopedAuthorization = _createAddress(operator, startNonce + 2);
        streamController = _createAddress(operator, startNonce + 4);
        defender = _createAddress(operator, startNonce + 5);
        paymaster = _createAddress(operator, startNonce + 6);
        reservation = _createAddress(operator, startNonce + 7);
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
        cfg.sponsor = _requiredEnvAddress("GASPASS_R23_SPONSOR");
        cfg.user = _requiredEnvAddress("GASPASS_R23_USER");
        cfg.reserver = _requiredEnvAddress("GASPASS_R23_RESERVER");
        cfg.target = _requiredEnvAddress("GASPASS_R23_TARGET");
        cfg.selector = bytes4(uint32(_envUintOr("GASPASS_R23_SELECTOR", 0)));
        cfg.expectedPin = vm.envBytes32("GASPASS_R23_EXPECTED_PIN");
        cfg.fundingAmount = _envUintOr("GASPASS_R23_FUND_AMOUNT_WEI", 0.1 ether);
        cfg.streamCap = _envUintOr("GASPASS_R23_STREAM_CAP_WEI", 0.005 ether);
        cfg.streamRate = _envUintOr("GASPASS_R23_STREAM_RATE", cfg.streamCap / 3600);
        cfg.streamStart = _envUintOr("GASPASS_R23_STREAM_START", 0);
        cfg.streamEnd = _envUintOr("GASPASS_R23_STREAM_END", 0);
        cfg.grantMaxCost = _envUintOr("GASPASS_R23_GRANT_MAX_COST_WEI", 0);
        cfg.grantNonce = _envUintOr("GASPASS_R23_GRANT_NONCE", 0);
        cfg.grantExpiry = _envUintOr("GASPASS_R23_GRANT_EXPIRY", 0);
        if (vm.envExists("GASPASS_R23_GRANT_SIGNATURE")) {
            cfg.grantSignature = vm.envBytes("GASPASS_R23_GRANT_SIGNATURE");
        }
        uint256 startNonce = _envUintOr("GASPASS_OPERATOR_START_NONCE", type(uint256).max);
        if (startNonce == type(uint256).max) revert WiringMismatch("GASPASS_OPERATOR_START_NONCE unset");

        vm.startBroadcast();
        Unit memory unit = deployR23Unit(cfg, startNonce);
        vm.stopBroadcast();

        console.log("[R23] registry:");
        console.log(unit.registry);
        console.log("[R23] scopedAuthorization:");
        console.log(unit.scopedAuthorization);
        console.log("[R23] streamController:");
        console.log(unit.streamController);
        console.log("[R23] defender:");
        console.log(unit.defender);
        console.log("[R23] paymaster:");
        console.log(unit.paymaster);
        console.log("[R23] reservation:");
        console.log(unit.reservation);
        console.log("[R23] policyId:");
        console.logBytes32(unit.policyId);
        console.log("[R23] streamId:");
        console.logBytes32(unit.streamId);
        console.log("[R23] defender cap:");
        console.log(unit.cap);
        console.log("[R23] defender threshold:");
        console.log(unit.threshold);
        console.log("[R23] grant registered:");
        console.log(unit.grantRegistered);
    }

    function deployR23Unit(Cfg memory cfg, uint256 startNonce) public returns (Unit memory unit) {
        _deploy(cfg, startNonce, unit);
        _configure(cfg, unit);
        _fundGrant(cfg, unit);
        return unit;
    }

    function _deploy(Cfg memory cfg, uint256 startNonce, Unit memory unit) internal {
        address[6] memory pred;
        (pred[0], pred[1], pred[2], pred[3], pred[4], pred[5]) =
            predictAddresses(cfg.admin, startNonce);
        string[6] memory names = [
            "registry", "scopedAuthorization", "streamController",
            "defender", "paymaster", "reservation"
        ];
        for (uint256 i = 0; i < 6; i++) _assertEmpty(names[i], pred[i]);

        // Steps 2-4: registry, SA, wiring.
        GasPassRegistry registry = new GasPassRegistry();
        unit.registry = address(registry);
        _assertPredicted(names[0], pred[0], unit.registry);
        unit.scopedAuthorization = address(new ScopedAuthorization(unit.registry, cfg.entryPoint));
        _assertPredicted(names[1], pred[1], unit.scopedAuthorization);
        registry.setScopedAuthorization(unit.scopedAuthorization);
        if (registry.scopedAuthorization() != unit.scopedAuthorization) {
            revert WiringMismatch("registry.scopedAuthorization");
        }

        // Step 5 + 5b pin gate.
        unit.streamController = address(new GasStreamController(cfg.admin, unit.registry));
        _assertPredicted(names[2], pred[2], unit.streamController);
        bytes32 actualPin = unit.streamController.codehash;
        if (actualPin != cfg.expectedPin) revert PinMismatch(cfg.expectedPin, actualPin);
        if (GasStreamController(unit.streamController).registry() != unit.registry) {
            revert WiringMismatch("controller.registry");
        }

        // Steps 6-8: defender, paymaster (controller wired), reservation.
        unit.defender =
            address(new SelfDefendingController(unit.registry, registry.previewNextPolicyId()));
        _assertPredicted(names[3], pred[3], unit.defender);
        unit.paymaster = address(
            new GasPassPaymaster(
                cfg.entryPoint, unit.registry, unit.defender, unit.streamController, cfg.admin, address(0), 900
            )
        );
        _assertPredicted(names[4], pred[4], unit.paymaster);
        unit.reservation = address(
            new SponsorshipReservation(unit.registry, unit.streamController, unit.paymaster, cfg.admin)
        );
        _assertPredicted(names[5], pred[5], unit.reservation);

        // Steps 9-11: wiring.
        GasPassPaymaster(payable(unit.paymaster)).setReservation(unit.reservation);
        SponsorshipReservation(unit.reservation).setReserver(cfg.reserver, true);
        GasStreamController(unit.streamController).setSpender(unit.paymaster, true);
    }

    function _configure(Cfg memory cfg, Unit memory unit) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        GasStreamController controller = GasStreamController(unit.streamController);

        // Step 12: policy (finite caps, mandatory reservation — F-A).
        address[] memory targets = new address[](1);
        targets[0] = cfg.target;
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = cfg.selector;
        SponsorshipPolicy memory policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: cfg.sponsor,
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

        // Steps 13-16: fee ceiling + derived defender cap/threshold.
        paymaster.setFeeCeiling(5 gwei);
        SelfDefendingController defender = SelfDefendingController(unit.defender);
        defender.setSpendRateWindow(3600);
        (, , , unit.cap, unit.threshold, ) = paymaster.fundingDerivation(unit.policyId, cfg.fundingAmount);
        defender.setGlobalSpendCap(unit.cap);
        defender.setSpendRateThreshold(unit.threshold);
        if (unit.cap == 0) revert WiringMismatch("derived defender cap is zero (F-A)");

        // Step 17: bind, then latch the F-A bound (full leg re-proved).
        paymaster.setPolicyAllowed(unit.policyId, true);
        paymaster.enableStreamBounds();
        if (!paymaster.streamBoundsEnforced()) revert WiringMismatch("stream bounds latch not set");

        // Steps 18-20: stream create/link/checkpoint BEFORE funding.
        unit.streamId =
            controller.createStream(unit.policyId, cfg.user, cfg.streamRate, cfg.streamCap, cfg.streamStart, cfg.streamEnd);
        paymaster.setStream(unit.policyId, cfg.user, unit.streamId);
        controller.checkpointStream(unit.streamId);
        if (controller.accruedQuota(unit.streamId) == 0) {
            revert WiringMismatch("stream accrued quota is zero at checkpoint");
        }

    }

    function _fundGrant(Cfg memory cfg, Unit memory unit) internal {
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        ScopedAuthorization auth = ScopedAuthorization(unit.scopedAuthorization);
        // Steps 21-23: fund + activate.
        if (unit.paymaster.balance < cfg.fundingAmount) {
            (bool sent,) = unit.paymaster.call{value: cfg.fundingAmount - unit.paymaster.balance}("");
            if (!sent) revert WiringMismatch("funding transfer failed");
        }
        (bool ok, string memory reason) = paymaster.checkFundingGate(unit.policyId, cfg.fundingAmount);
        if (!ok) revert FundingGateFailed(unit.policyId, reason);
        paymaster.fundPolicy(unit.policyId, cfg.fundingAmount);
        registry.activatePolicy(unit.policyId);
        if (!paymaster.isLive()) revert WiringMismatch("paymaster not live after funding");

        // Step 24 (optional): sponsor-signed scoped grant.
        if (cfg.grantSignature.length > 0) {
            ScopedAuthorization.ScopedSponsorship memory grant = ScopedAuthorization.ScopedSponsorship({
                sponsor: cfg.sponsor,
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
            (bool inScope,) = registry.getAuthorizationForCalls(unit.policyId, cfg.user, t, inSel);
            if (!inScope) revert WiringMismatch("grant does not authorize in-scope");
            bytes4[] memory outSel = new bytes4[](1);
            outSel[0] = bytes4(uint32(cfg.selector) ^ 1);
            (bool outScope,) = registry.getAuthorizationForCalls(unit.policyId, cfg.user, t, outSel);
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
