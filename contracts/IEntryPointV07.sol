// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IEntryPointV07 — minimal ERC-4337 EntryPoint v0.7.0 interfaces
/// @notice Local minimal interfaces for the canonical EntryPoint v0.7.0.
/// @dev DECISION (documented): OpenZeppelin v5.7.0 does not ship the
///      EntryPoint v0.7 `IPaymaster` interface, so the project defines the
///      minimal surface it needs locally instead of installing
///      eth-infinitism/account-abstraction. The v0.7 interface is small,
///      stable, and fully specified by ERC-4337; pulling in the whole
///      account-abstraction repo for two functions and one struct would
///      add a large dependency for no benefit. These definitions were
///      written against the EntryPoint v0.7.0 specification and the
///      on-chain bytecode evidence in docs/BUNDLER.md §3 (live
///      `eth_getCode` on Atlantic returned v0.7 bytecode with the
///      `AA31`–`AA36` error strings and the canonical SenderCreator
///      reference). They must be re-verified against a live UserOp round
///      trip in Phase 2 before any deployment depends on them.
///
///      Canonical EntryPoint v0.7.0 on Pharos Atlantic Testnet
///      (verified, Canonical Contracts page + live eth_getCode):
///      0x0000000071727De22E5E9d8BAf0edAc6f37da032
///      The paymaster takes the EntryPoint address as a constructor
///      argument — it is NOT hard-coded — so a different EntryPoint
///      (or a future version) requires an explicit re-deployment and
///      re-audit, never a silent switch.
///
///      Packing rules (ERC-4337 v0.7, `PackedUserOperation`):
///      - `accountGasLimits` (bytes32): HIGH 128 bits =
///        verificationGasLimit, LOW 128 bits = callGasLimit.
///      - `gasFees` (bytes32): HIGH 128 bits = maxPriorityFeePerGas,
///        LOW 128 bits = maxFeePerGas.
///      - `paymasterAndData` (bytes): [0:20] paymaster address,
///        [20:36] paymasterVerificationGasLimit (uint128),
///        [36:52] paymasterPostOpGasLimit (uint128),
///        [52:] paymasterData (opaque to the EntryPoint).
///      - `validationData` (uint256) returned by validation:
///        bits [0:160) aggregator address (0 = none; address(1) =
///        signature validation failed), bits [160:208) validUntil
///        (uint48), bits [208:256) validAfter (uint48).

/// @notice ERC-4337 v0.7.0 packed UserOperation.
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// @notice Post-operation modes passed to `IPaymasterV07.postOp`.
/// @dev `postOpReverted` is the mode the EntryPoint uses when a previous
///      `postOp` call reverted: the paymaster gets a second chance to
///      settle. `GasPassPaymaster` is idempotent across retries (it
///      marks each UserOp hash settled once).
enum PostOpMode {
    opSucceeded,
    opReverted,
    postOpReverted
}

/// @notice ERC-4337 v0.7.0 paymaster interface (the part the EntryPoint
///         calls on the paymaster).
interface IPaymasterV07 {
    /// @notice Validate a UserOp on behalf of the paymaster.
    /// @param userOp The UserOperation to sponsor.
    /// @param userOpHash Hash of the UserOperation (EIP-712 style).
    /// @param maxCost Maximum cost (wei) the EntryPoint may charge the
    ///        paymaster for this UserOp, as computed by the EntryPoint.
    /// @return context Opaque bytes passed back to `postOp`.
    /// @return validationData Packed validity window (see file header).
    function validatePaymasterUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 maxCost)
        external
        returns (bytes memory context, uint256 validationData);

    /// @notice Settle a UserOp after execution.
    /// @param mode Whether execution succeeded, reverted, or a previous
    ///        `postOp` call reverted.
    /// @param context The bytes returned by `validatePaymasterUserOp`.
    /// @param actualGasCost Actual gas cost (wei) charged by the EntryPoint.
    /// @param actualUserOpFeePerGas Actual fee per gas (wei) applied.
    function postOp(PostOpMode mode, bytes calldata context, uint256 actualGasCost, uint256 actualUserOpFeePerGas)
        external;
}

/// @notice Minimal EntryPoint v0.7.0 interface — only the functions the
///         paymaster (and its ops flows) need: funding, withdrawal, stake.
interface IEntryPointV07 {
    /// @notice Deposit native token (PHRS) into the EntryPoint for `account`.
    function depositTo(address account) external payable;

    /// @notice Native-token balance the EntryPoint holds for `account`.
    function balanceOf(address account) external view returns (uint256);

    /// @notice Withdraw `amount` of the caller's deposit to `withdrawAddress`.
    function withdrawTo(address payable withdrawAddress, uint256 amount) external;

    /// @notice Add stake (locks native token; required by some bundlers'
    ///         reputation rules for paymasters). `unstakeDelaySec` is the
    ///         delay before the stake can be withdrawn.
    function addStake(uint32 unstakeDelaySec) external payable;

    /// @notice Begin the unstake delay for the caller's stake.
    function unlockStake() external;

    /// @notice Withdraw the caller's stake (after the unstake delay) to
    ///         `withdrawAddress`.
    function withdrawStake(address payable withdrawAddress) external;
}
