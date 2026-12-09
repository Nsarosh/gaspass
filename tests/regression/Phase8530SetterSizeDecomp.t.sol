// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {S3F1CodehashPin, S3F1SetterPlain, S3F1SetterPinned} from "../../contracts/S3F1CodehashPin.sol";

/// @title Phase 8.5.30 Task 1 — setter-check size decomposition
/// @notice Measures, one factor at a time, what the +204 B setter-check
///         cost (B9: plain 332 B vs pinned 536 B) is made of. Each
///         variant is a minimal setter contract; sizes are deployed
///         runtime codesizes (`address(x).code.length`), the same
///         instrument as B9. NOT production code — measurement only.
contract SetterV2PrivateConstant {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    error NoCode(address candidate);
    error CodehashMismatch(address candidate, bytes32 actual, bytes32 pinned);
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual = S3F1CodehashPin.codehashOf(c);
        if (actual == bytes32(0)) revert NoCode(c);
        if (actual != PINNED) revert CodehashMismatch(c, actual, PINNED);
        streamController = c;
    }
}

contract SetterV3OneArgError {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    error NoCode(address candidate);
    error CodehashMismatch(address candidate);
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual = S3F1CodehashPin.codehashOf(c);
        if (actual == bytes32(0)) revert NoCode(c);
        if (actual != PINNED) revert CodehashMismatch(c);
        streamController = c;
    }
}

contract SetterV4BareRevert {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual;
        assembly { actual := extcodehash(c) }
        if (actual == bytes32(0)) revert();
        if (actual != PINNED) revert();
        streamController = c;
    }
}

contract SetterV5AsmOneArgRevert {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    // Reuses the production error selector for a codeless pointer:
    // PointerHasNoCode(address) = 0xccf748ac (cast-verified, paymaster).
    // Mismatch reuses the same 36-byte revert shape with a DISTINCT
    // selector so off-chain tooling can tell the cases apart:
    // ControllerCodehashMismatch(address) = keccak256 first 4 bytes.
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual;
        assembly { actual := extcodehash(c) }
        if (actual == bytes32(0)) {
            assembly {
                mstore(0, shl(224, 0xccf748ac))
                mstore(4, c)
                revert(0, 36)
            }
        }
        if (actual != PINNED) {
            assembly {
                // cast-verified: keccak256("ControllerCodehashMismatch(address)")[:4] = 0x10aafa54
                mstore(0, shl(224, 0x10aafa54))
                mstore(4, c)
                revert(0, 36)
            }
        }
        streamController = c;
    }
}

contract SetterV6InlineOneArgError {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    error NoCode(address candidate);
    error CodehashMismatch(address candidate);
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual;
        assembly { actual := extcodehash(c) }
        if (actual == bytes32(0)) revert NoCode(c);
        if (actual != PINNED) revert CodehashMismatch(c);
        streamController = c;
    }
}

contract SetterV7InlineAsmRevert {
    address public streamController;
    bytes32 internal constant PINNED = 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual;
        assembly { actual := extcodehash(c) }
        if (actual == bytes32(0)) {
            assembly {
                mstore(0, shl(224, 0xccf748ac))
                mstore(4, c)
                revert(0, 36)
            }
        }
        if (actual != PINNED) {
            assembly {
                mstore(0, shl(224, 0x10aafa54))
                mstore(4, c)
                revert(0, 36)
            }
        }
        streamController = c;
    }
}

/// @notice Plain setter with NO has-code check at all: prices the
///         existing `_requireHasCode`-equivalent check inside the
///         332 B plain baseline.
contract SetterV9NoCheck {
    address public streamController;
    function setStreamController(address c) external {
        streamController = c;
    }
}

/// @notice V7 shape but with the pin read from STORAGE (form (ii):
///         pin set in constructor — constructor code is init code
///         and does NOT count toward the EIP-170 runtime limit; the
///         runtime cost is one SLOAD instead of one PUSH32).
contract SetterV8StoragePin {
    address public streamController;
    bytes32 internal _pinned;
    constructor(bytes32 pin_) { _pinned = pin_; }
    function setStreamController(address c) external {
        if (c == address(0)) { streamController = c; return; }
        bytes32 actual;
        assembly { actual := extcodehash(c) }
        if (actual == bytes32(0)) {
            assembly {
                mstore(0, shl(224, 0xccf748ac))
                mstore(4, c)
                revert(0, 36)
            }
        }
        if (actual != _pinned) {
            assembly {
                mstore(0, shl(224, 0x10aafa54))
                mstore(4, c)
                revert(0, 36)
            }
        }
        streamController = c;
    }
}

contract Phase8530SetterSizeDecompTest is Test {
    bytes32 internal constant PIN =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    function test_sizes() public {
        S3F1SetterPlain plain = new S3F1SetterPlain();
        S3F1SetterPinned v1 = new S3F1SetterPinned();
        SetterV2PrivateConstant v2 = new SetterV2PrivateConstant();
        SetterV3OneArgError v3 = new SetterV3OneArgError();
        SetterV4BareRevert v4 = new SetterV4BareRevert();
        SetterV5AsmOneArgRevert v5 = new SetterV5AsmOneArgRevert();
        SetterV6InlineOneArgError v6 = new SetterV6InlineOneArgError();
        SetterV7InlineAsmRevert v7 = new SetterV7InlineAsmRevert();
        SetterV8StoragePin v8 = new SetterV8StoragePin(PIN);
        SetterV9NoCheck v9 = new SetterV9NoCheck();
        uint256 plainSize = address(plain).code.length;
        emit log_named_uint("V0 plain (B9 baseline)", plainSize);
        emit log_named_uint("V1 pinned as-is (public const, 3-arg err, lib call)", address(v1).code.length);
        emit log_named_uint("V2 private constant (no getter)", address(v2).code.length);
        emit log_named_uint("V3 V2 + 1-arg mismatch error", address(v3).code.length);
        emit log_named_uint("V4 V2 + bare revert(0,0)", address(v4).code.length);
        emit log_named_uint("V5 V2 + asm 1-arg reverts", address(v5).code.length);
        emit log_named_uint("V6 inline extcodehash + 1-arg err", address(v6).code.length);
        emit log_named_uint("V7 inline + asm 1-arg reverts (minimal const-pin)", address(v7).code.length);
        emit log_named_uint("V8 storage pin + asm 1-arg reverts (form ii)", address(v8).code.length);
        emit log_named_uint("V9 no check at all", address(v9).code.length);
        // Behaviour spot-checks on the minimal form (V7): zero passes,
        // codeless reverts, wrong-codehash reverts, matching codehash passes.
        address honest = address(new S3F1SetterPlain());
        bytes32 h;
        assembly { h := extcodehash(honest) }
        // V7's PIN is a placeholder and does not match `honest`; use a
        // fresh V7-shaped check via the storage-pin twin instead: V8
        // with pin = h must accept `honest` and reject anything else.
        SetterV8StoragePin v8b = new SetterV8StoragePin(h);
        v8b.setStreamController(address(0));
        assertEq(v8b.streamController(), address(0));
        v8b.setStreamController(honest);
        assertEq(v8b.streamController(), honest);
        vm.expectRevert();
        v8b.setStreamController(address(0x1234));
        // A DIFFERENT contract (different codehash) must revert; note a
        // second deployment of the SAME contract shares the codehash and
        // must PASS, so the negative case uses S3F1SetterPinned.
        // (Deploy BEFORE expectRevert: `new` inside the expected call
        // would make the deployment itself the "next call".)
        address pinnedOther = address(new S3F1SetterPinned());
        vm.expectRevert();
        v8b.setStreamController(pinnedOther);
        // Same-contract redeploy shares the codehash: must PASS.
        address honest2 = address(new S3F1SetterPlain());
        v8b.setStreamController(honest2);
        assertEq(v8b.streamController(), honest2);
    }
}
