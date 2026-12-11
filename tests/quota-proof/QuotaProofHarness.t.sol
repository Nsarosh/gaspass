// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";

/// @title QuotaProofHarness - Phase 8.5.78, Feature 5 (S3)
/// @notice Shared base for the Public Quota Proof & Adversarial Simulation
///         Suite. Extends the repo's GasPassHarness with:
///         - a before/after state snapshot (quota, budget, daily, reserved
///           aggregates, spend ledgers, EP deposit, settledSpent),
///         - console evidence logging (setup / execution / expected /
///           actual / gas) so every scenario leaves a readable trace in
///           the forge log even though Foundry has no tx hashes,
///         - gas metering helpers (gasleft() deltas) for the benchmark
///           file. S1's contracts (QuotaEngine, ScopedAuthorization)
///           are deployed directly by the scenario tests that need
///           them (landed 2026-12-11); no env-var gating remains.
/// @dev Local Anvil simulations ONLY. No live transactions, no keys, no
///      deployment records touched. Worktree-only test code; no contract
///      in contracts/ is modified by this suite.
contract QuotaProofHarness is GasPassHarness {
    // --- Scenario constants (mirror ReservationRace.t.sol) ---
    uint256 internal constant QP_WORST = 1_170_000 gwei; // default op worst-case cost
    uint256 internal constant QP_COST = 0.00032 ether; // mock actualGasCost per op
    uint256 internal constant QP_RESERVE_COST = 650_000 gwei; // postOp gas reserve
    uint256 internal constant QP_SETTLED = QP_COST + QP_RESERVE_COST; // 0.00097 ether

    struct QpSnapshot {
        uint256 userSpent;
        uint256 policySpent;
        uint256 remainingQuota;
        uint256 remainingBudget;
        uint256 remainingDailySpend;
        uint256 reservedForUser;
        uint256 reservedByPolicy;
        uint256 liveCount;
        uint256 epDeposit;
        uint256 settledSpent;
        uint256 userOpHashReserved;
    }

    function qpSetUp() internal {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    function qpSnapshot(bytes32 policyId, address who) internal view returns (QpSnapshot memory s) {
        s.userSpent = registry.getUserSpent(policyId, who);
        s.policySpent = registry.getPolicySpent(policyId);
        s.remainingQuota = registry.getRemainingQuota(policyId, who);
        s.remainingBudget = registry.getRemainingBudget(policyId);
        s.remainingDailySpend = registry.getRemainingDailySpend(policyId, who);
        s.reservedForUser = reservation.reservedFor(policyId, who);
        s.reservedByPolicy = reservation.reservedByPolicy(policyId);
        s.liveCount = reservation.liveReservationCount(policyId, who);
        s.epDeposit = entryPoint.balanceOf(address(paymaster));
        s.settledSpent = paymaster.settledSpent();
    }

    function qpLogSnapshot(string memory label, QpSnapshot memory s) internal {
        emit log_string(string.concat("--- ", label, " ---"));
        emit log_named_uint("userSpent", s.userSpent);
        emit log_named_uint("policySpent", s.policySpent);
        emit log_named_uint("remainingQuota", s.remainingQuota);
        emit log_named_uint("remainingBudget", s.remainingBudget);
        emit log_named_uint("remainingDailySpend", s.remainingDailySpend);
        emit log_named_uint("reservedForUser", s.reservedForUser);
        emit log_named_uint("reservedByPolicy", s.reservedByPolicy);
        emit log_named_uint("liveReservationCount", s.liveCount);
        emit log_named_uint("epDeposit", s.epDeposit);
        emit log_named_uint("settledSpent", s.settledSpent);
    }

    function qpLogGas(string memory label, uint256 gasUsed) internal {
        emit log_string(string.concat("GAS ", label, ":"));
        emit log_named_uint("gas", gasUsed);
    }

    /// @notice Reserve `amount` for `userOpHash` and return the gas used.
    function qpReserve(bytes32 h, bytes32 policyId, address who, uint256 amount)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        reservation.reserve(h, policyId, who, amount, bytes32(0), block.timestamp + 600);
        gasUsed = g0 - gasleft();
    }

    /// @notice A tight policy: one op's worst case (0.00117 ether) fits,
    ///         two do not. Caller overrides caps as needed.
    function qpTightPolicy() internal view returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.perUserCap = 0.0015 ether;
    }

    /// @notice A policy whose per-user cap is exactly one worst case.
    function qpExactOneOpPolicy() internal view returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.perUserCap = QP_WORST;
    }

    /// @notice A policy whose sponsor budget is exactly one worst case.
    function qpExactBudgetPolicy() internal view returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.sponsorBudget = QP_WORST;
    }

    /// @notice A mandatory-reservation policy (validation rejects every
    ///         op without a valid reservation for its exact hash).
    function qpMandatoryPolicy() internal view returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.requiresReservation = true;
    }
}
