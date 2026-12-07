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

/// @notice Canonical EntryPoint v0.7.0 deposit/stake record.
/// @dev VERIFIED against the canonical EntryPoint v0.7.0 source
///      (eth-infinitism/account-abstraction v0.7.0,
///      `contracts/interfaces/IStakeManager.sol`, `DepositInfo`):
///      field order and types are `uint256 deposit; bool staked;
///      uint112 stake; uint32 unstakeDelaySec; uint48 withdrawTime`.
///      The selector `getDepositInfo(address)` = 0x5287ce12 was verified
///      live on Atlantic (`PHASE_8_2_BUNDLER_FEASIBILITY_REPORT.md`
///      §1.1 #8), and `scripts/FundPaymaster.s.sol` already decodes the
///      same 5-tuple. `staked` is false once `unlockStake` has been
///      called (withdraw pending); `withdrawTime` is 0 while locked.
///      The struct is returned as 5 ABI words; a caller that decodes
///      fewer fields (or a stale ABI) reads garbage — always decode the
///      full struct.
struct DepositInfo {
    uint256 deposit;
    bool staked;
    uint112 stake;
    uint32 unstakeDelaySec;
    uint48 withdrawTime;
}

/// @notice The EntryPoint's per-op failure errors.
/// @dev Phase 8.4: declared INSIDE `IEntryPointV07` (not file-level).
///      The canonical EntryPoint v0.7.0 (`IEntryPoint.sol`,
///      eth-infinitism/account-abstraction v0.7.0) declares both
///      errors inside the interface; solc does NOT emit file-level
///      errors into an interface's generated ABI, so the file-level
///      `error FailedOp(...)` that lived here through Phase 8.3 was
///      absent from `out/IEntryPointV07.sol/IEntryPointV07.json`
///      (8 entries, 0 errors) and therefore from every generated
///      ABI that copies it — the SDK could only decode `FailedOp`
///      via its hardcoded fragment in `sdk/src/errors.ts`. Declaring
///      them in the interface makes the generator emit them verbatim.
///      `FailedOp(0, "AA32 paymaster expired or not due")` is the
///      paymaster-window failure (AA22 is the ACCOUNT's window).
///      Verified empirically against canonical v0.7.0 bytecode
///      (design test T4).

/// @notice Minimal EntryPoint v0.7.0 interface — only the functions the
///         paymaster (and its ops flows) need: funding, withdrawal, stake.
interface IEntryPointV07 {
   /// @notice A UserOp failed validation or execution: `opIndex` is
   ///         its index in the `handleOps` batch, `reason` is the
   ///         EntryPoint's `AAxx` string (e.g. "AA32 paymaster
   ///         expired or not due").
    error FailedOp(uint256 opIndex, string reason);

   /// @notice As `FailedOp`, but the inner call reverted with data:
   ///         `revertData` is the inner revert (e.g. the paymaster's
   ///         custom error). Canonical v0.7.0 companion error.
    error FailedOpWithRevert(uint256 opIndex, string reason, bytes revertData);

   /// @notice Deposit native token (PHRS) into the EntryPoint for `account`.
    function depositTo(address account) external payable;

   /// @notice Native-token balance the EntryPoint holds for `account`.
    function balanceOf(address account) external view returns (uint256);

   /// @notice Full deposit + stake record for `account`.
   /// @dev The ONLY on-chain way to verify the paymaster's stake and
   ///      unstake delay before a safe-mode submission (ERC-7562
   ///      stake gate, R7). Added in Phase 8.3 (Phase 4); verified
   ///      against the canonical v0.7.0 `IStakeManager` (see
   ///      `DepositInfo` above) and the live Atlantic selector
   ///      0x5287ce12. Callers must fail closed when this call
   ///      reverts or returns malformed data — never treat a missing
   ///      answer as "unstaked but usable".
    function getDepositInfo(address account) external view returns (DepositInfo memory info);

   /// @notice The EntryPoint's bundler entry point: execute a batch of
   ///         UserOperations, charging prefund from the account or its
   ///         paymaster and settling via `postOp`.
   /// @dev Added in Phase 8.3 (Phase 4, design test T4) so tests can
   ///      drive the REAL canonical EntryPoint v0.7 bytecode (etched
   ///      from the Atlantic fixture) and prove inclusion-time
   ///      `validUntil` enforcement (AA32 — the paymaster's window;
   ///      AA22 is the account's own window) end to end. Verified
   ///      against the canonical v0.7.0 `IEntryPoint`
   ///      (`handleOps(PackedUserOperation[] calldata, address
   ///      payable)`).
    function handleOps(PackedUserOperation[] calldata ops, address payable beneficiary) external;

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
