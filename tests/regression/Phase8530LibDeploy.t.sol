// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// @title Phase 8.5.30 Task 1 — library deployment gas (one-time fleet cost)
/// @notice The `GasPassPaymasterLib` is deployed ONCE per fleet (not
///         per unit) and linked into every paymaster. Libraries cannot
///         be `new`-ed, so this deploys its creation bytecode (from
///         the build artifact via `vm.getCode`) with a raw CREATE and
///         measures forge's per-test gas minus the M0 baseline (the
///         same instrument as the migration tests). Run under the
///         P-B5b build (runs=50, pin in the lib) for the
///         recommended-config figure; the runs=200 figure differs by
///         the optimizer setting and is NOT separately measured here
///         (the lib is ~21.6 kB runtime in both configs; the creation
///         cost is dominated by 200 gas/byte of init code).
contract Phase8530LibDeployTest is Test {
    function test_M0_emptyBaseline() public pure {}

    function test_L1_deployLib() public {
        bytes memory creation = vm.getCode("GasPassPaymasterLib");
        emit log_named_uint("L1 lib creation code size (bytes)", creation.length);
        address lib;
        assembly {
            lib := create(0, add(creation, 0x20), mload(creation))
        }
        require(lib != address(0), "lib CREATE failed");
        emit log_named_address("L1 deployed lib", lib);
    }
}
