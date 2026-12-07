// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {NetworkSafetyGate} from "../../scripts/NetworkSafetyGate.s.sol";

/// @notice Test-only external wrapper around the gate's internal library functions.
/// @dev `vm.expectRevert` only catches reverts from calls at a deeper call depth
///      than the test itself. The gate's `decide`/`verifyLive` are internal library
///      functions (inlined into the caller), so a test calling them directly can
///      never observe their revert through expectRevert. This harness adds exactly
///      one external call frame and nothing else — it contains no decision logic
///      of its own, so the gate under test is still the real implementation.
///      (Same pattern as the project's GasPassHarness for pranked EntryPoint calls.)
contract GateHarness {
    function decide(
        uint256 chainId,
        address entryPoint,
        bytes32 entryPointCodeHash,
        bool entryPointHasCode,
        bool rpcReachable,
        bool configPresent
    ) external pure returns (bool) {
        return NetworkSafetyGate.decide(
            chainId, entryPoint, entryPointCodeHash, entryPointHasCode, rpcReachable, configPresent
        );
    }

    function verifyLive(address entryPoint) external view returns (bool) {
        return NetworkSafetyGate.verifyLive(entryPoint);
    }

    /// @notice Sergeant 2 extension: multi-read chain-identity decision.
    function decideChainIdentity(uint256 ethChainId, uint256 netVersion, uint256 forkChainId)
        external
        pure
        returns (bool)
    {
        return NetworkSafetyGate.decideChainIdentity(ethChainId, netVersion, forkChainId);
    }

    /// @notice Sergeant 2 extension: canonical-marker codehash decision.
    function decideMarker(
        address marker,
        bytes32 actualCodehash,
        bool hasCode,
        bytes32 expectedCodehash
    ) external pure returns (bool) {
        return NetworkSafetyGate.decideMarker(marker, actualCodehash, hasCode, expectedCodehash);
    }

    /// @notice Sergeant 2 extension: paymaster EntryPoint-binding decision.
    function decidePaymasterBinding(address paymaster, address boundEntryPoint)
        external
        pure
        returns (bool)
    {
        return NetworkSafetyGate.decidePaymasterBinding(paymaster, boundEntryPoint);
    }
}
