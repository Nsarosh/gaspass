// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ReferenceApp (local stand-in)
/// @notice Reproduces only the behaviour observed from the organizer's
///         ReferenceApp on Pharos Atlantic
///         (0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983): `run(0)`
///         reverts, `run(1)` succeeds (docs/BOUNDARY_PROOF.md in the
///         repo root). This is NOT the organizer's source — that source
///         is not in this repo — and it claims nothing beyond those
///         two observed outcomes. Selector: run(uint256) = 0xa444f5e9.
contract ReferenceApp {
    error ZeroRun();

    event Ran(uint256 value);

    uint256 public lastValue;

    function run(uint256 value) external {
        if (value == 0) revert ZeroRun();
        lastValue = value;
        emit Ran(value);
    }
}
