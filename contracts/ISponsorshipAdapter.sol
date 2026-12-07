// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISponsorshipAdapter
/// @notice The single seam between the sponsorship decision logic
///         (registry, policies, quota) and the mechanism that actually pays
///         gas (ARCHITECTURE.md §1).
/// @dev "willPay" is project-defined intent — a name for "a sponsor is
///      willing to pay for this transaction" — and lives ONLY behind this
///      interface. It must NEVER appear as a contract function, an RPC
///      method name, a transaction field, or an assumed Pharos primitive:
///      Phase 1 proved "willPay" does not exist in any official Pharos
///      source, and native "Gas Substitution" has no published interface.
///      The only live implementation is the ERC-4337 paymaster
///      (`GasPassPaymaster`); a future native adapter can be added without
///      touching the registry/policy logic. If `isLive()` is false for
///      every registered adapter, the system reports "sponsorship
///      unavailable" — it never synthesises a "willPay" call.
///
///      Design rules (ARCHITECTURE.md §1.2):
///      1. Decision and payment are separated: `evaluateSponsorship` is a
///         read-only eligibility check; `sponsor` is the execution path.
///      2. The adapter never owns policy: it asks the registry whether a
///         policy is active, whether the user is authorized, and what the
///         remaining quota is. If the registry says no, every adapter
///         must say no.
///      3. Gas bounds cross the seam explicitly: `evaluateSponsorship`
///         returns `maxGasLimitAllowed`, and the execution path enforces it.
///      4. Opaque `paymasterData`: ERC-4337-specific encoding lives inside
///         `paymasterData` and is never parsed by the registry or the SDK.
///      5. No fallback to an unimplemented mechanism.
interface ISponsorshipAdapter {
    /// @notice Decision: is this transaction eligible for sponsorship under
    ///         the caller's policy, and at what maximum gas cost?
    /// @dev Pure view — no state change, no funds moved.
    /// @param user Address whose transaction would be sponsored.
    /// @param target Contract the sponsored call would target.
    /// @param selector Function selector of the sponsored call.
    /// @param maxGasLimit Gas limit the caller proposes for the transaction.
    /// @param context Opaque caller context (for the ERC-4337 adapter:
    ///        `abi.encode(bytes32 policyId)`).
    /// @return eligible True if sponsorship is available for this call.
    /// @return maxGasLimitAllowed Hard bound enforced downstream
    ///         (the policy's `maxGasPerTx`).
    /// @return paymasterData Opaque data consumed by the paymaster
    ///         (for the ERC-4337 adapter: `abi.encode(bytes32 policyId)`).
    function evaluateSponsorship(
        address user,
        address target,
        bytes4 selector,
        uint256 maxGasLimit,
        bytes calldata context
    ) external view returns (
        bool eligible,
        uint256 maxGasLimitAllowed,
        bytes memory paymasterData
    );

    /// @notice Execution hook: the adapter's mechanism pays gas for the
    ///         transaction.
    /// @dev For the ERC-4337 adapter, sponsorship is driven by the
    ///      EntryPoint through `validatePaymasterUserOp` / `postOp`; there
    ///      is no direct-call sponsorship path, so the live implementation
    ///      reverts (fail-closed) if called directly. Returns false (or
    ///      reverts) if sponsorship is refused at execution.
    /// @param user Address whose transaction would be sponsored.
    /// @param sponsorshipContext Opaque context (for the ERC-4337 adapter:
    ///        `abi.encode(bytes32 policyId)`).
    /// @return success True if the mechanism paid (or will pay) gas.
    function sponsor(
        address user,
        bytes calldata sponsorshipContext
    ) external returns (bool success);

    /// @notice Stable identifier of the mechanism this adapter implements.
    /// @dev The live ERC-4337 implementation returns
    ///      `"erc4337-paymaster-v0.7"`.
    function mechanismId() external pure returns (string memory);

    /// @notice Whether the mechanism is currently able to sponsor.
    /// @dev False means "sponsorship unavailable" — callers must not fall
    ///      back to any other mechanism.
    function isLive() external view returns (bool);
}
