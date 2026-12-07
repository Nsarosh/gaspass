// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

/// @title ContextDecodeFallthrough — Phase 8.4 follow-up (F-CTX-1, INFORMATIONAL)
/// @notice Pins the assumption the F-CTX-1 acceptance rests on.
///         `GasPassPaymaster._decodeContext` handles the three known
///         context lengths (160 / 128 / 96 bytes) explicitly and falls
///         through to the 96-byte decode for any other length. These
///         tests prove the two `abi.decode` behaviours that make the
///         fallthrough safe:
///         1. Over-long input decodes the PREFIX and ignores trailing
///            bytes — so a longer-than-known context still yields the
///            correct (policyId, user, userOpHash), which are
///            prefix-identical across all three formats; the stream
///            then comes from the `streamOf` mapping and the R-1
///            cancelled-stream guard + `settled` mark still apply, so
///            no new spending authority is created.
///         2. Too-short input (< 96 bytes) REVERTS (fail-closed) —
///            a truncated context can never decode into a wrong op.
///         The fallthrough is reachable only from a context the
///         EntryPoint did not get from this paymaster's validation
///         (the EntryPoint is the sole `postOp` caller and echoes
///         validation's exact 160-byte return), so the accepted risk
///         is: a foreign/legacy context decodes deterministically
///         from its first 96 bytes instead of reverting.
contract DecodeHelper {
    function decode96(bytes memory data) external pure returns (bytes32, address, bytes32) {
        return abi.decode(data, (bytes32, address, bytes32));
    }
}

contract ContextDecodeFallthroughTest is Test {
    DecodeHelper internal helper;

    function setUp() public {
        helper = new DecodeHelper();
    }

    function test_fctx1_overLongInputDecodesPrefixIgnoringTrailingBytes() public view {
        bytes memory over = abi.encode(
            bytes32(uint256(1)), address(0x1234), bytes32(uint256(3)), bytes32(uint256(4)), uint256(600000)
        );
        bytes memory longer = abi.encodePacked(over, bytes32(uint256(9)), uint64(7));
        assertEq(longer.length, 200);
        (bytes32 a, address b, bytes32 c) = abi.decode(longer, (bytes32, address, bytes32));
        assertEq(a, bytes32(uint256(1)), "policyId prefix");
        assertEq(b, address(0x1234), "user prefix");
        assertEq(c, bytes32(uint256(3)), "userOpHash prefix");
    }

    function test_fctx1_tooShortInputReverts() public {
        bytes memory shortData = abi.encode(bytes32(uint256(1)), address(0x1234));
        vm.expectRevert();
        helper.decode96(shortData);
    }
}
