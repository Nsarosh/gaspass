// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockEntryPoint, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassDeployBase} from "../../scripts/GasPassDeployBase.s.sol";
import {DeployGasPass} from "../../scripts/DeployGasPass.s.sol";
import {DeployPerPolicyUnit} from "../../scripts/DeployPerPolicyUnit.s.sol";
import {StreamControllerPreflight} from "../../scripts/RunPreflight.s.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @notice Harness for the NEW 8.5.48 helper (does not exist on BASE).
contract RequiredBoolHarness is GasPassDeployBase {
    function requiredBool(string memory name) external view returns (bool) {
        return _requiredEnvBool(name);
    }
}

contract DeployGasPassHarnessB is DeployGasPass {
    function exposedResolveParams(address entryPoint, address admin)
        external
        view
        returns (DeployGasPass.Params memory)
    {
        return _resolveParams(entryPoint, admin);
    }

    function exposedResolveReuse(DeployGasPass.Params memory params)
        external
        view
        returns (DeployGasPass.Deployed memory, uint256)
    {
        return _resolveReuse(params);
    }
}

/// @notice External wrapper for the preflight library's internal check
///         (vm.expectRevert applies only to the next EXTERNAL call).
contract PreflightHarness {
    function checkExternal(StreamControllerPreflight.Inputs memory inp)
        external
        view
        returns (bool)
    {
        return StreamControllerPreflight.check(inp);
    }
}

/// @title Phase8548Sergeant1 — 8.5.48 S1 regression (new-tree-only)
/// @notice Pins the NEW 8.5.48 behaviour: the required-bool env helper,
///         the streams-on unit path, the two contradiction guards
///         (independent-verification additions), the M2f negative, and
///         the M5 preflight library as vendored in this tree. This file
///         references new fields/functions, so it compiles ONLY on the
///         fixed code. The dual-tree file
///         (Phase8548Sergeant1DualTree.t.sol) carries the fail-on-old
///         evidence through the pre-existing interface.
contract Phase8548Sergeant1Test is GasPassHarness {
    DeployPerPolicyUnit internal procedure;
    MockTarget internal targetA;

    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant FUND = 10 ether;
    uint256 internal constant WINDOW = 3600;

    // --- M5 fixture (mirrors the 8.5.39 S2 setUp) ---
    GasStreamController internal controllerA;
    SponsorshipReservation internal reservationA;
    SponsorshipReservation internal reservationZero;
    GasPassPaymaster internal paymasterA;
    GasPassPaymaster internal paymasterZero;
    bytes32 internal hashA;
    PreflightHarness internal preflight;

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

        controllerA = new GasStreamController(address(this), address(registry));
        bytes memory artifactCode =
            vm.getDeployedCode("GasStreamController.sol:GasStreamController");
        hashA = StreamControllerPreflight.deriveExpectedCodehash(artifactCode, address(registry));
        reservationA = new SponsorshipReservation(
            address(registry), address(controllerA), address(this), address(this)
        );
        reservationZero = new SponsorshipReservation(
            address(registry), address(0), address(this), address(this)
        );
        // Paymaster constructor: entryPoint is zero-checked only; the
        // defender arg stands in as the registry (a contract with code).
        paymasterA = new GasPassPaymaster(
            address(registry), address(registry), address(0), address(controllerA),
            address(this), address(0), 900
        );
        paymasterZero = new GasPassPaymaster(
            address(registry), address(registry), address(0), address(0),
            address(this), address(0), 900
        );
        preflight = new PreflightHarness();
    }

    // ================= M1: _requiredEnvBool =================

    /// @notice Unset → MissingConfig; "1"/"true"/"TRUE" → true;
    ///         "0"/"false"/"FALSE" → false; anything else →
    ///         MalformedBoolEnv. Fail closed on every malformed input.
    function test_M1_requiredEnvBoolValues() public {
        RequiredBoolHarness harness = new RequiredBoolHarness();

        vm.expectRevert(
            abi.encodeWithSignature("MissingConfig(string)", "GASPASS_8548_PROBE_UNSET_A")
        );
        harness.requiredBool("GASPASS_8548_PROBE_UNSET_A");

        vm.setEnv("GASPASS_8548_PROBE_SET_B", "1");
        assertTrue(harness.requiredBool("GASPASS_8548_PROBE_SET_B"));
        vm.setEnv("GASPASS_8548_PROBE_SET_B", "0");
        assertFalse(harness.requiredBool("GASPASS_8548_PROBE_SET_B"));
        vm.setEnv("GASPASS_8548_PROBE_SET_B", "true");
        assertTrue(harness.requiredBool("GASPASS_8548_PROBE_SET_B"));
        vm.setEnv("GASPASS_8548_PROBE_SET_B", "FALSE");
        assertFalse(harness.requiredBool("GASPASS_8548_PROBE_SET_B"));
        vm.setEnv("GASPASS_8548_PROBE_SET_B", "yes");
        vm.expectRevert(
            abi.encodeWithSignature(
                "MalformedBoolEnv(string,string)", "GASPASS_8548_PROBE_SET_B", "yes"
            )
        );
        harness.requiredBool("GASPASS_8548_PROBE_SET_B");
    }

    // ================= M1: streams-on unit path =================

    /// @notice Streams ON (explicit flag): the unit deploys a real
    ///         controller, wires it into paymaster + reservation, and
    ///         funds + activates. The M1 change must not regress the
    ///         on-path (this is what T-N1 exercises with the flag set).
    function test_M1_streamsOnUnitFullLifecycle() public {
        DeployPerPolicyUnit.UnitConfig memory cfg = _configOn();
        DeployPerPolicyUnit.Unit memory unit = procedure.deployUnit(cfg);

        assertTrue(unit.stream != address(0), "streams-on unit must have a stream");
        assertEq(
            address(GasPassPaymaster(payable(unit.paymaster)).streamController()),
            unit.stream,
            "paymaster wired to unit stream"
        );
        assertEq(
            address(SponsorshipReservation(unit.reservation).streamController()),
            unit.stream,
            "reservation wired to unit stream"
        );

        vm.deal(unit.paymaster, FUND);
        cfg.fundingAmount = FUND;
        cfg.defender = unit.defender;
        cfg.stream = unit.stream;
        cfg.reservation = unit.reservation;
        cfg.paymaster = unit.paymaster;
        unit = procedure.deployUnit(cfg);

        assertTrue(registry.isPolicyActive(unit.policyId), "unit must activate");
        assertEq(GasPassPaymaster(payable(unit.paymaster)).getDeposit(), FUND);
    }

    // ================= M1: contradiction guards =================

    /// @notice Independent-verification addition (not in the OFF
    ///         reference): a supplied unit stream under a streams-off
    ///         declaration contradicts the run's own record — fail closed.
    function test_M1_deployUnitRejectsConfiguredStreamWhenOff() public {
        DeployPerPolicyUnit.Unit memory unit = procedure.deployUnit(_configOn());
        DeployPerPolicyUnit.UnitConfig memory cfg = _configOn();
        cfg.streamsEnabled = false; // declared off...
        cfg.stream = unit.stream; // ...but a real controller is supplied
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployPerPolicyUnit.StreamsDisabledButStreamConfigured.selector, unit.stream
            )
        );
        procedure.deployUnit(cfg);
    }

    /// @notice Independent-verification addition: the same contradiction
    ///         at the singleton level — GASPASS_STREAM_ADDRESS set while
    ///         streams are declared off. Positive control: with the flag
    ///         true the same address is accepted as a reuse.
    /// @dev The Params are built IN MEMORY (streamsEnabled set directly)
    ///      on purpose: this test must never `vm.setEnv` the
    ///      GASPASS_STREAMS_ENABLED var — forge runs suites in parallel
    ///      and setEnv leaks across suites, which would break the
    ///      dual-tree "unset env fails closed" tests (they depend on the
    ///      var being absent). The "1"/"0" parsing itself is covered by
    ///      test_M1_requiredEnvBoolValues.
    function test_M1_deployGasPassRejectsConfiguredStreamWhenOff() public {
        DeployGasPassHarnessB harness = new DeployGasPassHarnessB();
        vm.setEnv("GASPASS_STREAM_ADDRESS", vm.toString(address(controllerA)));
        DeployGasPass.Params memory params;
        params.streamsEnabled = false;
        params.deployReservation = true;
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployGasPass.StreamsDisabledButStreamConfigured.selector, address(controllerA)
            )
        );
        harness.exposedResolveReuse(params);

        params.streamsEnabled = true;
        (DeployGasPass.Deployed memory deployed, uint256 reuseMask) =
            harness.exposedResolveReuse(params);
        assertEq(deployed.stream, address(controllerA), "reuse accepts the stream");
        assertTrue(reuseMask & 4 == 4, "MASK_STREAM set");
    }

    // ================= M2f negative =================

    /// @notice M2f: reuse with streams ON and a ZERO stream is partial
    ///         reuse — PartialUnitReuse must fire.
    function test_M2f_reuseRejectsZeroStreamWhenOn() public {
        DeployPerPolicyUnit.Unit memory unit = procedure.deployUnit(_configOn());
        DeployPerPolicyUnit.UnitConfig memory cfg = _configOn();
        cfg.fundingAmount = FUND;
        cfg.defender = unit.defender;
        cfg.stream = address(0); // missing stream, streams on
        cfg.reservation = unit.reservation;
        cfg.paymaster = unit.paymaster;
        vm.expectRevert(DeployPerPolicyUnit.PartialUnitReuse.selector);
        procedure.deployUnit(cfg);
    }

    // ================= M5: preflight library as vendored =================

    /// @notice M5: the C1 §5.3 derivation reproduces the on-chain
    ///         EXTCODEHASH for the controller deployed in this tree, and
    ///         differs from the bare artifact hash (0x12f7eb70…).
    function test_M5_derivationReproducesOnChainHash() public view {
        bytes memory artifactCode =
            vm.getDeployedCode("GasStreamController.sol:GasStreamController");
        assertEq(hashA, address(controllerA).codehash, "derived != on-chain");
        assertTrue(
            hashA != keccak256(artifactCode), "derived != bare artifact hash"
        );
        assertEq(
            keccak256(artifactCode),
            // Phase 8.5.54 (C5): artifact hash re-pinned — the
            // controller source gained a deploy-time codeless-registry
            // rejection (constructor + `RegistryHasNoCode` error).
            // The runtime executable code is byte-identical to the
            // 8.5.52 artifact (5,894 bytes excl. metadata); only the
            // CBOR metadata hash changed, which moves this pin.
            // Previous pin: 0x12f7eb70a005dbe85ecbf67e4c380bf20370c5147af4e30f6121a6f33cf98aa8.
            // A-Z audit S1 (F2): re-pinned again — _accruedTotal now
            // saturates at the cap instead of panicking on overflow.
            // Previous pin: 0xb393a4297040746b6212c59651a15fd527b6265dcbf42ac9af39c7097b36f46a.
            0x17dde9334e2bfdfe90a8301b7ebd78bc7fe23c6b6464a14c3d5742cfbc0554d6,
            "artifact hash pin"
        );
    }

    /// @notice M5: streams ON, correct controller + codehash → PASS.
    function test_M5_streamsOnCorrectPasses() public view {
        StreamControllerPreflight.Inputs memory inp = StreamControllerPreflight.Inputs({
            streamsEnabled: true,
            expectedRegistry: address(registry),
            expectedController: address(controllerA),
            expectedCodehash: hashA,
            reservation: address(reservationA),
            paymaster: address(paymasterA)
        });
        assertTrue(preflight.checkExternal(inp));
    }

    /// @notice M5: streams OFF, zero controller everywhere → PASS.
    function test_M5_streamsOffZeroControllerPasses() public view {
        StreamControllerPreflight.Inputs memory inp = StreamControllerPreflight.Inputs({
            streamsEnabled: false,
            expectedRegistry: address(registry),
            expectedController: address(0),
            expectedCodehash: bytes32(0),
            reservation: address(reservationZero),
            paymaster: address(paymasterZero)
        });
        assertTrue(preflight.checkExternal(inp));
    }

    /// @notice M5: streams ON, zero controller → FAIL CLOSED (check 1).
    function test_M5_streamsOnZeroControllerFails() public {
        StreamControllerPreflight.Inputs memory inp = StreamControllerPreflight.Inputs({
            streamsEnabled: true,
            expectedRegistry: address(registry),
            expectedController: address(controllerA),
            expectedCodehash: hashA,
            reservation: address(reservationZero),
            paymaster: address(paymasterZero)
        });
        vm.expectRevert(
            StreamControllerPreflight.StreamsEnabledButZeroController.selector
        );
        preflight.checkExternal(inp);
    }

    /// @notice M5: streams OFF, nonzero controller wired → FAIL CLOSED
    ///         (check 2).
    function test_M5_streamsOffNonzeroControllerFails() public {
        StreamControllerPreflight.Inputs memory inp = StreamControllerPreflight.Inputs({
            streamsEnabled: false,
            expectedRegistry: address(registry),
            expectedController: address(0),
            expectedCodehash: bytes32(0),
            reservation: address(reservationA),
            paymaster: address(paymasterA)
        });
        vm.expectRevert(
            abi.encodeWithSelector(
                StreamControllerPreflight.StreamsDisabledButControllerWired.selector,
                address(controllerA)
            )
        );
        preflight.checkExternal(inp);
    }

    function _configOn() internal view returns (DeployPerPolicyUnit.UnitConfig memory cfg) {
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
        cfg.streamsEnabled = true;
    }
}
