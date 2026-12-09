// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {IEntryPointV07} from "../../contracts/IEntryPointV07.sol";
import {B1RogueMockController} from "./Phase8529S3F1B.t.sol";

/// @title Phase 8.5.30 Task 1 — production-setter pin tests
/// @notice Tests the REAL `GasPassPaymaster.setStreamController` under
///         a B prototype (constant pin P-B2/P-B5, storage pin P-B3a/P-B3b).
///         Fixture deploys registry→defender→controller in the BI
///         order, so the honest controller's codehash is the BI pin
///         for the CURRENT build config. At runs=200 (this tree's
///         final state) the pin is `0x9d9e…5147` (MEASURED,
///         `logs_8530/04_BI1_pin_value.log`); at runs=50 (P-B5b) it
///         is `0x2dc9…d31` (MEASURED,
///         `logs_8530/13_PB5b_runs50_BI1_pin.log`). The pin is
///         per-exact-build: recompute via BI1 after ANY rebuild or
///         config change and update `PIN` below AND both production
///         constants (lib + paymaster). A second
///         controller against a SECOND registry has a DIFFERENT
///         codehash (per-deployment pin) and must be REJECTED even
///         though it is the same audited code — S8 pins that.
///         The paymaster is fresh, unfunded and unbound, so the
///         pointer freeze does not engage. Run ONLY under a B setter
///         prototype; on the unpatched tree S2/S8 fail by design
///         (the setter accepts any contract — B8 proves it).
contract Phase8530BSetterTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    bytes32 internal constant PIN =
        0x919f0c6c5cdd735236f7941d43c99774da5e6a04130504630dbe73e2363d01fc;

    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassPaymaster internal paymaster;
    B1RogueMockController internal rogue;
    address internal guardian = makeAddr("guardian");

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        rogue = new B1RogueMockController();
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        assertEq(_codehash(address(stream)), PIN, "fixture pin must be the BI pin");
    }

    function _codehash(address a) internal view returns (bytes32 h) {
        assembly {
            h := extcodehash(a)
        }
    }

    // S1: re-pointing at the SAME honest controller succeeds.
    function test_S1_setterAcceptsPinnedController() public {
        paymaster.setStreamController(address(stream));
        assertEq(address(paymaster.streamController()), address(stream));
    }

    // S2: rogue controller reverts with the exact mismatch error.
    function test_S2_setterRejectsRogueController() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                bytes4(keccak256("ControllerCodehashMismatch(address)")), address(rogue)
            )
        );
        paymaster.setStreamController(address(rogue));
    }

    // S3: address(0) ("no streams configured") still passes.
    function test_S3_setterAcceptsZeroAddress() public {
        paymaster.setStreamController(address(0));
        assertEq(address(paymaster.streamController()), address(0));
        // And back to the honest controller afterwards.
        paymaster.setStreamController(address(stream));
        assertEq(address(paymaster.streamController()), address(stream));
    }

    // S4: codeless address reverts with the pre-existing selector.
    function test_S4_setterRejectsCodelessAddress() public {
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, address(0x1234))
        );
        paymaster.setStreamController(address(0x1234));
    }

    // S5: the mismatch selector is the cast-verified value (guards
    // the assembly hardcoded selector against signature drift).
    function test_S5_mismatchSelectorIsCastVerified() public pure {
        assertEq(
            bytes4(keccak256("ControllerCodehashMismatch(address)")), bytes4(0x10aafa54)
        );
    }

    // S6: setter gas (forge test gas, APPROXIMATE — includes harness
    // overhead; the setter is an admin tx on no gas floor).
    function test_S6_setterGasHonest() public {
        paymaster.setStreamController(address(stream));
    }

    // S7: a paymaster constructed WITHOUT a controller, then pointed
    // at a rogue. Full-strength B (constant pin, P-B2/P-B5) MUST
    // revert. P-B3a (first-set-pins) SUCCEEDS here by design — that
    // is its recorded weakening, and this test FAILS under P-B3a.
    // P-B3b cannot construct such a paymaster at all (constructor
    // requires a controller) — S7 is not runnable there.
    function test_S7_controllerlessPaymasterRejectsRogue() public {
        GasPassPaymaster pm2 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(0), address(this), guardian, 900
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                bytes4(keccak256("ControllerCodehashMismatch(address)")), address(rogue)
            )
        );
        pm2.setStreamController(address(rogue));
    }

    // S8: a SECOND honest controller against a SECOND registry has a
    // different codehash (per-deployment pin) and must be REJECTED
    // even though it is the same audited code.
    function test_S8_setterRejectsSameCodeDifferentRegistry() public {
        GasPassRegistry registry2 = new GasPassRegistry();
        GasStreamController stream2 = new GasStreamController(address(this), address(registry2));
        assertTrue(_codehash(address(stream2)) != PIN, "second-registry controller must differ");
        vm.expectRevert(
            abi.encodeWithSelector(
                bytes4(keccak256("ControllerCodehashMismatch(address)")), address(stream2)
            )
        );
        paymaster.setStreamController(address(stream2));
    }
}
