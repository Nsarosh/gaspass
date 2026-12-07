// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Push0Probe
/// @notice Minimal standalone PUSH0 (0x5f, EIP-3855, Shanghai+) compatibility probe
///         for Pharos Atlantic Testnet (chain ID 688689).
/// @dev PURPOSE: determine, with a single tiny deployment + one call, whether the
///      Atlantic EVM executes the PUSH0 opcode. The GasPass production contracts
///      contain 1,450 PUSH0 opcodes in deployed bytecode (paymaster alone: 454,
///      first at pc 0x0d — i.e. in the dispatcher prologue, so ANY call executes
///      PUSH0 almost immediately). If this probe fails, no GasPass contract can
///      deploy or run as currently compiled.
///
///      WHY THIS CONTRACT IS A VALID PROBE:
///      - Under `evm_version = "cancun"` (or "shanghai") solc emits PUSH0 for
///        every literal zero pushed onto the stack. `zero()` therefore executes
///        PUSH0 as (nearly) its first opcode.
///      - Under `evm_version = "paris"` the same source compiles to PUSH1 0x00
///        instead — zero PUSH0 opcodes — so the Paris build is the control that
///        proves the probe discriminates by opcode, not by contract logic.
///      - The creation code ALSO contains PUSH0 (pc 0x0d in the init prologue,
///        same as the paymaster), so deployment itself is test #1: if creation
///        succeeds, PUSH0 executed at deploy time; calling `zero()` is test #2
///        (runtime execution).
///
///      EXPECTED OUTCOMES ON ATLANTIC:
///      - SUPPORTED: deployment succeeds AND `zero()` returns 0 AND
///        `isZero(0)` returns true AND `magic()` returns 0x5055534830.
///      - UNSUPPORTED: deployment reverts/fails, OR any call fails with an
///        invalid-opcode error (execution aborted, no return data). A normal
///        Solidity revert (with reason string / custom error) would NOT
///        indicate missing PUSH0 — only an invalid-opcode failure does.
///
///      TESTNET ONLY. Never deploy to mainnet. This contract holds no funds,
///      has no owner, no upgrade path, and no production role.
contract Push0Probe {
    /// @notice Returns literal zero. Compiled under Cancun/Shanghai this
    ///         function body is essentially `PUSH0; ...; RETURN`.
    function zero() external pure returns (uint256) {
        uint256 x = 0;
        return x;
    }

    /// @notice Compares against literal zero (PUSH0 on the comparison side).
    function isZero(uint256 v) external pure returns (bool) {
        return v == 0;
    }

    /// @notice Returns address(0) (PUSH0) — proves the zero-address push works.
    function zeroAddress() external pure returns (address) {
        return address(0);
    }

    /// @notice Magic constant proving the contract executed and returned
    ///         normally: 0x5055534830 == ASCII "PUSH0".
    function magic() external pure returns (bytes5) {
        return 0x5055534830;
    }

    /// @notice Stores zero to storage (PUSH0 + SSTORE path) and reads it back.
    ///         Exercises PUSH0 in a state-changing call, not just a pure call.
    uint256 public stored;

    function storeZero() external {
        stored = 0;
    }
}
