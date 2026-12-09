// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockEntryPoint, MockTarget} from "../helpers/GasPassHarness.sol";
import {DeployGasPass} from "../../scripts/DeployGasPass.s.sol";
import {DeployPerPolicyUnit} from "../../scripts/DeployPerPolicyUnit.s.sol";
import {ConfigureGasPass} from "../../scripts/ConfigureGasPass.s.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @notice Harnesses exposing the scripts' internal resolvers / checks so
///         tests can call them directly. These harnesses reference ONLY
///         functions that exist in the as-shipped code, so this whole file
///         compiles against the BASE tree as well — every test below FAILS
///         on as-shipped code and PASSES on the 8.5.48 fixed code.
contract DeployGasPassHarnessA is DeployGasPass {
    function exposedResolveParams(address entryPoint, address admin)
        external
        view
        returns (DeployGasPass.Params memory)
    {
        return _resolveParams(entryPoint, admin);
    }
}

contract DeployPerPolicyUnitHarnessA is DeployPerPolicyUnit {
    function exposedResolveConfig(address entryPoint, address admin)
        external
        view
        returns (DeployPerPolicyUnit.UnitConfig memory)
    {
        return _resolveConfig(entryPoint, admin);
    }
}

contract ConfigureGasPassHarnessA is ConfigureGasPass {
    function exposedPreChecks(ConfigureGasPass.Config memory cfg, address entryPoint, address operator)
        external
        view
    {
        _preChecks(cfg, entryPoint, operator);
    }
}

/// @title Phase8548Sergeant1DualTree — 8.5.48 S1 regression (dual-tree)
/// @notice M1 / M2e / M2f / M2g / M3 regression tests that FAIL on the
///         as-shipped (BASE) code and PASS on the 8.5.48 fixed code. This file
///         deliberately references NO new field or function (no
///         `streamsEnabled`, no `_requiredEnvBool`): the streams-off
///         behaviour is exercised through the pre-existing public
///         interface, with the new field left at its default (false).
///         The new-field / new-function behaviour is pinned by
///         Phase8548Sergeant1.t.sol (new-tree-only).
/// @dev Run against the base tree to see the failures:
///      copy base/ to a scratch project, add this file, `forge test
///      --match-contract Phase8548Sergeant1DualTreeTest`.
contract Phase8548Sergeant1DualTreeTest is GasPassHarness {
    DeployPerPolicyUnit internal procedure;
    MockTarget internal targetA;

    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant FUND = 10 ether;
    uint256 internal constant WINDOW = 3600;

    function setUp() public {
        vm.deal(address(this), 100 ether);
        vm.warp(1_700_000_000);
        entryPoint = new MockEntryPoint();
        registry = new GasPassRegistry();
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        registry.setEntitlementToken(address(nft));
        targetA = new MockTarget();
        procedure = new DeployPerPolicyUnit();
        registry.grantRole(registry.DEFAULT_ADMIN_ROLE(), address(procedure));
    }

    /// @notice M1: DeployGasPass with GASPASS_STREAMS_ENABLED unset must
    ///         fail closed (MissingConfig) instead of silently deploying
    ///         with a defaulted streams intent.
    ///         OLD CODE: _resolveParams returns normally (no such check) —
    ///         the expectRevert is unmet and this test FAILS.
    function test_M1_deployGasPass_unsetStreamsEnvFailsClosed() public {
        DeployGasPassHarnessA harness = new DeployGasPassHarnessA();
        vm.expectRevert(
            abi.encodeWithSignature("MissingConfig(string)", "GASPASS_STREAMS_ENABLED")
        );
        harness.exposedResolveParams(address(0x1234), address(0x5678));
    }

    /// @notice M1: DeployPerPolicyUnit with GASPASS_STREAMS_ENABLED unset
    ///         must fail closed (MissingConfig). The other required env
    ///         vars are set so the call reaches the streams check.
    ///         OLD CODE: _resolveConfig returns normally — FAILS.
    function test_M1_deployUnit_unsetStreamsEnvFailsClosed() public {
        vm.setEnv("GASPASS_REGISTRY_ADDRESS", vm.toString(address(registry)));
        vm.setEnv("GASPASS_NFT_ADDRESS", vm.toString(address(nft)));
        vm.setEnv("GASPASS_UNIT_SPONSOR", vm.toString(sponsor));
        DeployPerPolicyUnitHarnessA harness = new DeployPerPolicyUnitHarnessA();
        vm.expectRevert(
            abi.encodeWithSignature("MissingConfig(string)", "GASPASS_STREAMS_ENABLED")
        );
        harness.exposedResolveConfig(address(entryPoint), address(this));
    }

    /// @notice M1 + M2e + M2f + M2g: a full unit lifecycle with streams
    ///         OFF (the new `streamsEnabled` field left at its default
    ///         false): deploy-only wires address(0) everywhere, and the
    ///         funding re-run reuses the zero-stream unit instead of
    ///         reverting. The unit funds and activates exactly like a
    ///         streams-on unit.
    ///         OLD CODE: the fresh deploy creates a stream controller, so
    ///         `unit.stream == address(0)` FAILS (and the M2e read-back
    ///         / M2f reuse paths are never reached streams-off).
    function test_M1_M2_streamsOffUnitFullLifecycle() public {
        DeployPerPolicyUnit.UnitConfig memory cfg = _config();
        DeployPerPolicyUnit.Unit memory unit = procedure.deployUnit(cfg);

        // Deploy-only: DRAFT, unfunded, NO stream anywhere.
        assertEq(uint8(registry.getPolicy(unit.policyId).status), uint8(PolicyStatus.DRAFT));
        assertEq(unit.stream, address(0), "M1: unit stream must be address(0)");
        assertEq(
            address(GasPassPaymaster(payable(unit.paymaster)).streamController()),
            address(0),
            "M1: paymaster streamController must be address(0)"
        );
        assertEq(
            address(SponsorshipReservation(unit.reservation).streamController()),
            address(0),
            "M1: reservation streamController must be address(0)"
        );
        assertEq(GasPassPaymaster(payable(unit.paymaster)).getDeposit(), 0);

        // Fund the paymaster, then complete the unit via reuse (the live
        // two-step flow): zero stream must be accepted as complete reuse
        // (M2f) with no code check on it (M2g) and no registry() read-back
        // on it (M2e).
        vm.deal(unit.paymaster, FUND);
        cfg.fundingAmount = FUND;
        cfg.defender = unit.defender;
        cfg.stream = unit.stream; // address(0) by design
        cfg.reservation = unit.reservation;
        cfg.paymaster = unit.paymaster;
        unit = procedure.deployUnit(cfg);

        assertTrue(registry.isPolicyActive(unit.policyId), "unit must activate");
        assertEq(GasPassPaymaster(payable(unit.paymaster)).getDeposit(), FUND);
        assertEq(unit.stream, address(0), "M2f: reused stream stays address(0)");
    }

    /// @notice M3: ConfigureGasPass _preChecks with an UNSET stream
    ///         (address(0)) must pass — the stream code / owner /
    ///         registry checks are skipped when streams are off.
    ///         OLD CODE: _requireCode(address(0)) reverts
    ///         MarkerHasNoCode — this test FAILS.
    function test_M3_configurePreChecksWithUnsetStream() public {
        SelfDefendingController defender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasPassPaymaster paymaster = new GasPassPaymaster(
            address(registry), // entryPoint stand-in (zero-checked only)
            address(registry),
            address(defender),
            address(0), // streamController: streams off
            address(this),
            address(0),
            900
        );
        ConfigureGasPass.Config memory cfg = ConfigureGasPass.Config({
            registry: address(registry),
            defender: address(defender),
            stream: address(0),
            nft: address(nft),
            paymaster: address(paymaster),
            reservation: address(0),
            trust: address(0)
        });
        ConfigureGasPassHarnessA harness = new ConfigureGasPassHarnessA();
        // No expectRevert: on fixed code this returns; on old code it reverts.
        harness.exposedPreChecks(cfg, address(registry), address(this));
    }

    /// @notice Control: the same _preChecks with a REAL stream still
    ///         passes on both trees (M3 must not break the streams-on
    ///         path). The stream is owned by this contract, so the
    ///         owner check passes.
    function test_M3_configurePreChecksWithRealStreamControl() public {
        SelfDefendingController defender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasStreamController stream = new GasStreamController(address(this), address(registry));
        GasPassPaymaster paymaster = new GasPassPaymaster(
            address(registry),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            address(0),
            900
        );
        ConfigureGasPass.Config memory cfg = ConfigureGasPass.Config({
            registry: address(registry),
            defender: address(defender),
            stream: address(stream),
            nft: address(nft),
            paymaster: address(paymaster),
            reservation: address(0),
            trust: address(0)
        });
        ConfigureGasPassHarnessA harness = new ConfigureGasPassHarnessA();
        harness.exposedPreChecks(cfg, address(registry), address(this));
    }

    function _config() internal view returns (DeployPerPolicyUnit.UnitConfig memory cfg) {
        address[] memory targets = new address[](1);
        targets[0] = address(targetA);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        cfg.entryPoint = address(entryPoint);
        cfg.registry = address(registry);
        cfg.nft = address(nft);
        cfg.admin = address(this);
        cfg.owner = address(procedure);
        cfg.guardian = guardian;
        cfg.validityWindow = DEFAULT_VALIDITY_WINDOW;
        cfg.feeCeiling = FEE_CEILING;
        cfg.fundingAmount = 0; // deploy-only first; funding is the reuse step
        cfg.sponsor = sponsor;
        cfg.user = user;
        cfg.entitlementTokenId = 0;
        cfg.entitlementToken = address(0);
        cfg.maxSpendPerTx = DEFAULT_MAX_SPEND_PER_TX;
        cfg.maxGasPerTx = DEFAULT_MAX_GAS_PER_TX;
        cfg.perUserCap = DEFAULT_PER_USER_CAP;
        cfg.sponsorBudget = DEFAULT_SPONSOR_BUDGET;
        cfg.spendRateWindow = WINDOW;
        cfg.maxAttemptsPerWindow = 0;
        cfg.allowedTargets = targets;
        cfg.allowedSelectors = selectors;
        cfg.reserver = address(this);
        // NOTE: no `streamsEnabled` assignment on purpose — this file
        // must compile against the BASE tree, where the field does not
        // exist. The default (false) IS the streams-off case.
    }
}
