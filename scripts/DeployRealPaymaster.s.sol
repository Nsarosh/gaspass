// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {MockDefender} from "../tests/detector/mocks/MockPaymaster.sol";
import {MockEntryPoint} from "../tests/detector/mocks/MockEntryPoint.sol";

/// @title DeployRealPaymaster - deploy the REAL GasPassPaymaster on anvil
///         with an adversarial mock EntryPoint (Phase 8.5.25, Sergeant 2)
/// @notice Local only. Deploys:
///           1. MockEntryPoint (adversarial balanceOf: normal / gas-burn /
///              gasleft-discriminated — see mocks/MockEntryPoint.sol)
///           2. GasPassRegistry (REAL — no constructor args)
///           3. MockDefender(120) (S1's double for spendRateWindow)
///           4. GasPassPaymaster (REAL — entryPoint, registry, defender,
///              streamController = 0, owner = deployer, guardian = 0,
///              validityWindow = 300)
///         The ledger starts at zero (fundedTotal = 0), so the detector's
///         SHORT_obs = -balanceOf: the mock balance alone drives the
///         classification. No funding flow is exercised (fundPolicy would
///         need the registry funding gate); HALTED states on the real
///         contract are out of scope for this script — see
///         test_real_paymaster.py for what is and is not covered.
///         Prints [REAL] lines the Python test parses for addresses.
///         STATUS — NOT RUN (see ADVERSARIAL_RESULTS.md §0).
///         Run: forge script tests_adversarial/DeployRealPaymaster.s.sol
///              --rpc-url <anvil> --broadcast --private-key <anvil-key>
contract DeployRealPaymaster is Script {
    error LocalOnlyScript(uint256 chainId);

    /// @dev A-Z audit S1 (F3): local-anvil-only script — revert on any
    ///      other chain BEFORE env reads / broadcast, so an accidental
    ///      --broadcast against Atlantic (688689) or mainnet cannot
    ///      deploy mocks, wire/fund a unit, or submit a UserOp.
    function _requireLocalChain() internal view {
        if (block.chainid != 31337) revert LocalOnlyScript(block.chainid);
    }

    function run() external {
        _requireLocalChain();
        vm.startBroadcast();
        MockEntryPoint ep = new MockEntryPoint();
        GasPassRegistry registry = new GasPassRegistry();
        MockDefender defender = new MockDefender(120);
        GasPassPaymaster paymaster = new GasPassPaymaster(
            address(ep),
            address(registry),
            address(defender),
            address(0), // streamController: not configured
            msg.sender, // owner
            address(0), // guardian
            300 // validityWindow (60..3600)
        );
        vm.stopBroadcast();

        // Wiring assertions (read-only): the detector's identify() reads
        // must agree with this deployment.
        require(address(paymaster.entryPoint()) == address(ep), "EP mismatch");
        require(address(paymaster.registry()) == address(registry), "registry mismatch");
        require(address(paymaster.defender()) == address(defender), "defender mismatch");
        require(address(paymaster.streamController()) == address(0), "stream mismatch");
        require(paymaster.FUNDING_DELTA() == 0.001 ether, "delta mismatch");
        require(paymaster.FUNDING_HALT_BOUND() == 0.06 ether, "halt mismatch");
        require(paymaster.expectedDeposit() == 0, "ledger must start at zero");

        console.log("[REAL] entryPoint:");
        console.log(address(ep));
        console.log("[REAL] registry:");
        console.log(address(registry));
        console.log("[REAL] defender:");
        console.log(address(defender));
        console.log("[REAL] paymaster:");
        console.log(address(paymaster));
    }
}
