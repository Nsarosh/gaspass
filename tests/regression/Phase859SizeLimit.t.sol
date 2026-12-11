// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {VerifyLibraryLink} from "../../scripts/VerifyLibraryLink.s.sol";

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

    /// @notice Phase 8.5.10 (CH-47): init/creation code must fit the
    ///         EIP-3860 limit (49,152 bytes). `vm.getCode` returns the
    ///         linked creation code WITHOUT constructor args, so the
    ///         paymaster's 7 ABI-encoded args (7 x 32 bytes) are added
    ///         explicitly — the EIP-3860 limit covers initcode
    ///         INCLUDING args. The library takes no constructor args.
    function test_8510_initCodeFitsEIP3860() public {
        uint256 eip3860 = 49_152;
        uint256 pmCreation = vm.getCode("GasPassPaymaster.sol:GasPassPaymaster").length;
        uint256 pmInit = pmCreation + 7 * 32; // 7 constructor args
        assertGt(pmCreation, 0, "paymaster creation code must exist");
        assertLe(pmInit, eip3860, "paymaster init code exceeds EIP-3860 limit");
        uint256 libCreation = vm.getCode("GasPassPaymasterLib.sol:GasPassPaymasterLib").length;
        assertGt(libCreation, 0, "library creation code must exist");
        assertLe(libCreation, eip3860, "library init code exceeds EIP-3860 limit");
        emit log_named_uint("paymaster init code (incl. args)", pmInit);
        emit log_named_uint("library init code", libCreation);
        // Informational only — no combined limit applies (the two
        // contracts deploy separately); the lib runtime is the
        // deployed-code length, not the creation length.
        emit log_named_uint(
            "combined runtime (paymaster + lib, informational)",
            address(paymaster).code.length + vm.getDeployedCode("GasPassPaymasterLib.sol:GasPassPaymasterLib").length
        );
    }

    /// @notice Phase 8.5.10 (CH-47): the harness paymaster's linked
    ///         library codehash (normalized — see `VerifyLibraryLink`)
    ///         must equal the artifact's. This is the size test's
    ///         deploy-time codehash assertion: if the link ever points
    ///         at a wrong/stale library, the suite goes red here.
    function test_8510_linkedLibraryCodehashMatchesArtifact() public {
        VerifyLibraryLink verifier = new VerifyLibraryLink();
        // Expected normalized hash = the artifact's plain keccak (its
        // deployed bytecode already carries zeros at the self-address
        // site, so plain keccak IS the normalized hash).
        bytes32 expectedHash = keccak256(vm.getDeployedCode("GasPassPaymasterLib.sol:GasPassPaymasterLib"));
        address libAddr = verifier.findLinkedLibrary(address(paymaster), expectedHash);
        assertEq(verifier.verify(address(paymaster), libAddr, expectedHash), 17);
    }
}
