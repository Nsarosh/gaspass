// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IGasPassWillPayPolicy
/// @notice Original GasPass policy interface for the Pharos native
///         sponsored-transaction path (type 0x53), Phase 8.5.97.
/// @dev HONESTY NOTE: "willPay" is GasPass project terminology for
///      "a sponsor is willing to pay for this transaction" (see
///      contracts/ISponsorshipAdapter.sol and docs/PHAROS_COMPATIBILITY.md
///      §3). It is NOT a published Pharos interface, function, RPC method
///      or transaction field, and this interface does NOT claim to be an
///      official Pharos / ChallengeSponsor interface. The shape is
///      sponsor-style (a read-only payment check plus a reserve-consume
///      step) because that is the seam the native path needs; the naming
///      and design are GasPass's own, derived from GasPass quota concepts.
///
///      Decision-code parity is claimed ONLY where it was observed live
///      against the challenge's ChallengeSponsor contract
///      (0xfa219F1493D5ee63cEbC266327E40F0A299D431B; evidence in
///      evidence/challenge-sponsor/ and README "Quota boundaries"):
///        0 = Approved
///        8 = GasLimitTooHigh   (gasLimit > 300,000)
///        9 = InsufficientBudget (reserve > remaining budget)
///      Every other code below is a GasPass-local extension, chosen in
///      the unused 1..7 range and documented as local. Undocumented
///      upstream codes are never guessed or re-labelled.
interface IGasPassWillPayPolicy {
    /// @notice Explanation-friendly result of a payment check.
    /// @param code Decision code (see header for parity vs local codes).
    /// @param reserve gasLimit * maxFeePerGas, saturating at
    ///        type(uint256).max on overflow (never wraps).
    /// @param shortfall For code 9: reserve minus the binding remaining
    ///        budget (exact wei). For cap codes 3/4: reserve minus the
    ///        cap. Zero otherwise.
    /// @param userRemaining Caller's-user remaining budget at check time.
    /// @param globalRemaining Sponsor-wide remaining budget at check time.
    /// @param effectiveCap Tightest per-transaction cap that applied
    ///        (min of per-tx cap and selector cap; type(uint256).max when
    ///        neither is configured).
    struct Decision {
        uint8 code;
        uint256 reserve;
        uint256 shortfall;
        uint256 userRemaining;
        uint256 globalRemaining;
        uint256 effectiveCap;
    }

    /// @notice Read-only eligibility check for one native sponsored tx.
    /// @dev Pure view: moves no funds, changes no state. The reserve is
    ///      gasLimit * maxFeePerGas because the native path consumes the
    ///      full reserve upfront, even when the target call reverts
    ///      (observed live; see docs/NATIVE_WILLPAY_ADAPTER.md).
    function checkPayment(
        address user,
        address target,
        bytes4 selector,
        uint256 gasLimit,
        uint256 maxFeePerGas
    ) external view returns (Decision memory);

    /// @notice Consume the reserve for an approved payment.
    /// @dev Operator-only. Re-runs the check and reverts unless approved,
    ///      then deducts the reserve from the user and global budgets
    ///      BEFORE execution. There is deliberately no refund path:
    ///      settlement records success/revert for accounting only, which
    ///      models the observed native semantics (reserve kept on
    ///      revert). Returns a reservation id for settlement.
    function consumeReserve(
        address user,
        address target,
        bytes4 selector,
        uint256 gasLimit,
        uint256 maxFeePerGas
    ) external returns (uint256 reservationId, uint256 reserve);

    /// @notice Record the execution outcome of a consumed reservation.
    /// @dev Operator-only, once per reservation. Never refunds: the
    ///      reserve stays consumed whether execution succeeded or
    ///      reverted. Accounting counters only.
    function settleReservation(uint256 reservationId, bool executionSucceeded) external;

    /// @notice Remaining sponsored-gas budget for one user (wei).
    function remainingBudget(address user) external view returns (uint256);

    /// @notice Remaining sponsor-wide sponsored-gas budget (wei).
    function globalRemainingBudget() external view returns (uint256);
}
