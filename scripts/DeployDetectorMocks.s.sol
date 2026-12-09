// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MockPaymaster, MockDefender, MockCode, MockMalformed} from "../tests/detector/mocks/MockPaymaster.sol";

/// @title DeployDetectorMocks - deploy the detector test doubles on anvil
/// @notice LOCAL ONLY. Deploys MockPaymaster + MockDefender + MockCode
///         (EntryPoint stand-in) + MockMalformed, all with zero value.
///         The Python integration tests run this with
///         `forge script ... --broadcast` against a local anvil and
///         read the deployed addresses from the broadcast JSON.
///         Env knobs (all optional):
///           DETECTOR_MOCK_EXPECTED  - int256, initial expectedDeposit (default 0)
///           DETECTOR_MOCK_LIVE      - uint256, initial liveDeposit (default 0)
///           DETECTOR_MOCK_WINDOW    - uint256, defender spendRateWindow seconds (default 120)
contract DeployDetectorMocks is Script {
    function run() external {
        uint256 window = vm.envOr("DETECTOR_MOCK_WINDOW", uint256(120));
        vm.startBroadcast();
        MockCode entryPoint = new MockCode();
        MockDefender defender = new MockDefender(window);
        MockPaymaster pm = new MockPaymaster(address(entryPoint), address(defender));
        MockMalformed malformed = new MockMalformed();
        int256 expectedDeposit = vm.envOr("DETECTOR_MOCK_EXPECTED", int256(0));
        uint256 liveDeposit = vm.envOr("DETECTOR_MOCK_LIVE", uint256(0));
        pm.setLedger(expectedDeposit, liveDeposit);
        vm.stopBroadcast();
        console.log("[MOCK] paymaster:");
        console.log(address(pm));
        console.log("[MOCK] entryPoint:");
        console.log(address(entryPoint));
        console.log("[MOCK] defender:");
        console.log(address(defender));
        console.log("[MOCK] malformed:");
        console.log(address(malformed));
    }
}
