// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";

/// @title Phase859SizeLimit — F-858-1 regression: the paymaster (and its
///         external library) must fit the EIP-170 runtime limit.
/// @notice Phase 8.5.8 shipped `GasPassPaymaster` at 33,693 bytes — 9,117
///         over the 24,576-byte EIP-170 limit, which made deployment on
///         any EIP-170 chain (including Pharos Atlantic) impossible and
///         regressed the SDK vitest suite (`CreateContractSizeLimit`).
///         Phase 8.5.9 extracts logic into the external library
///         `GasPassPaymasterLib` (DELEGATECALL, same context) until the
///         paymaster fits. This test pins the result: if a future change
///         pushes either contract back over the limit, the suite goes
///         red here instead of failing silently at deploy time.
///         The check reads the DEPLOYED runtime code length, which is
///         exactly what EIP-170 limits.
contract Phase859SizeLimitTest is Test, GasPassHarness {
    /// @notice EIP-170 maximum contract runtime size (bytes).
    uint256 internal constant EIP170_RUNTIME_LIMIT = 24_576;

    function setUp() public {
        deploySystem();
    }

    function test_859_paymasterRuntimeFitsEIP170() public view {
        uint256 size = address(paymaster).code.length;
        assertGt(size, 0, "paymaster must be deployed");
        assertLe(size, EIP170_RUNTIME_LIMIT, "paymaster runtime exceeds EIP-170 limit");
    }

    function test_859_libraryRuntimeFitsEIP170() public {
        // The library is itself a deployed contract: it must also fit
        // EIP-170, or it could not be deployed on the target chain.
        // `deployCode` deploys the library's own bytecode from its
        // artifact, so `code.length` measures the library runtime.
        address lib = vm.deployCode("GasPassPaymasterLib.sol:GasPassPaymasterLib", bytes(""));
        uint256 size = lib.code.length;
        assertGt(size, 0, "library must be deployed");
        assertLe(size, EIP170_RUNTIME_LIMIT, "library runtime exceeds EIP-170 limit");
    }
}
