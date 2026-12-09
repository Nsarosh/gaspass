// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @notice S2 FIELD-ORDER PIN — Phase 8.5.56, Task 2.
///         Pins `policyId` as field 0 of `GasStreamController.Stream`
///         (`contracts/GasStreamController.sol:67-68`).
///
///         WHY THIS PIN EXISTS: the 8.5.55 stream-link fix
///         (`GasPassPaymasterLib._streamPolicyId`) decodes `policyId`
///         as the FIRST 32-byte word of the `getStream(bytes32)`
///         returndata. If the controller's `Stream` struct is ever
///         reordered, that decode silently reads the wrong word:
///         validation would then reject every honestly-linked stream
///         (the lib reads e.g. the `user` address as the policy id
///         and reports `StreamPolicyMismatch`), or — worse, if the
///         word that lands in slot 0 ever coincides with the op's
///         policy id — accept a mislinked one. The coupling is stated
///         in the lib's code comment (8.5.55 §2/§8.2) but no test
///         pinned the field order. This file is that pin.
///
///         HOW IT PINS THE ORDER: the load-bearing test does NOT go
///         through the controller's own ABI struct definition (a
///         reorder would move both sides of an ABI decode together
///         and the test would still pass). It makes a RAW low-level
///         staticcall to `getStream`, exactly as the lib does, and
///         asserts on the raw words: word 0 MUST be the stream's
///         `policyId` and word 1 MUST be the stream's `user`. A
///         reorder of the first two fields flips both assertions.
///         A second test cross-checks the ABI struct decode against
///         the raw words, and a third test pins the live behaviour:
///         an honestly-linked op validates `Ok` today, and must
///         revert `StreamPolicyMismatch` if the order is flipped
///         (the lib then reads the wrong word as the policy id).
///
///         This file is a PIN test: it must FAIL if the struct
///         field order changes, and PASS on the current struct.
///         It stays in the isolated tree only (merge-time decision
///         for the production tree, like the other S2 probe files).
contract S2FieldOrderPinTest is Phase8518R23PauseFixTest {
    /// @dev Raw `getStream` returndata for the setUp owner stream
    ///      (`stream2`, stream `streamId2`, policy `policyId`,
    ///      user `ownerAccount`). The struct has 13 fields, so the
    ///      returndata is 13 x 32 = 416 bytes.
    function _rawGetStream(address controller, bytes32 streamId)
        internal
        view
        returns (bool success, bytes memory ret)
    {
        (success, ret) = controller.staticcall(
            abi.encodeWithSelector(GasStreamController.getStream.selector, streamId)
        );
    }

    /// @notice PIN-1 (load-bearing) — word 0 of the raw `getStream`
    ///         returndata is the stream's `policyId`; word 1 is the
    ///         stream's `user`. This is exactly the word the lib's
    ///         `_streamPolicyId` decodes, so a reorder that moves
    ///         `policyId` out of slot 0 fails here first.
    function test_FieldOrderPin_getStreamFirstWordIsPolicyId() public {
        (bool success, bytes memory ret) = _rawGetStream(address(stream2), streamId2);
        assertTrue(success, "getStream staticcall must succeed");
        assertEq(ret.length, 13 * 32, "Stream struct must encode as 13 words");

        bytes32 word0;
        bytes32 word1;
        assembly {
            word0 := mload(add(ret, 32))
            word1 := mload(add(ret, 64))
        }
        assertEq(word0, policyId, "PIN FAIL: getStream word 0 must be policyId (field 0)");
        assertEq(
            word1,
            bytes32(uint256(uint160(address(ownerAccount)))),
            "PIN FAIL: getStream word 1 must be user (field 1)"
        );
    }

    /// @notice PIN-2 — the ABI struct decode agrees with the raw
    ///         words: `getStream` decoded through the controller's
    ///         own `Stream` type returns the same `policyId` and
    ///         `user` as the raw words. If the struct is reordered
    ///         AND the test's import follows it, PIN-1 still fails;
    ///         this test additionally guards a hand-edited ABI
    ///         mismatch between the lib's word decode and the
    ///         controller's struct.
    function test_FieldOrderPin_structDecodeAgreesWithRawWords() public {
        GasStreamController.Stream memory s = stream2.getStream(streamId2);
        assertEq(s.policyId, policyId, "ABI-decoded policyId must equal the stream policy");
        assertEq(s.user, address(ownerAccount), "ABI-decoded user must equal the stream user");

        (bool success, bytes memory ret) = _rawGetStream(address(stream2), streamId2);
        assertTrue(success, "getStream staticcall must succeed");
        bytes32 word0;
        assembly {
            word0 := mload(add(ret, 32))
        }
        assertEq(s.policyId, word0, "ABI policyId must equal raw word 0");
    }

    /// @notice PIN-3 (behavioural) — an honestly-linked op validates
    ///         `Ok` through the live validation path: direct
    ///         `validatePaymasterUserOp` from the EntryPoint returns
    ///         validUntil = caller anchor (now+900) with the
    ///         sigFailed bit clear. If the struct order is flipped,
    ///         the lib reads the wrong word as the stream's policy
    ///         id and this call reverts `StreamPolicyMismatch`
    ///         instead — the pin fails at the behaviour level, not
    ///         just at the encoding level.
    function test_FieldOrderPin_honestLinkValidatesOk() public {
        PackedUserOperation memory op = _buildVictimOpFor(
            address(paymaster),
            address(ownerAccount),
            policyId,
            uint48(block.timestamp + 900),
            _nonce(address(ownerAccount)),
            1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory context, uint256 validationData) =
            paymaster.validatePaymasterUserOp(op, hash, 0.0005 ether);
        assertTrue(context.length > 0, "validation must return a postOp context");
        assertEq(
            uint48(validationData >> 160),
            uint48(block.timestamp + 900),
            "PIN FAIL: validUntil must be the caller anchor (now+900)"
        );
        assertEq(validationData & 1, 0, "PIN FAIL: sigFailed bit must be clear");
    }
}
