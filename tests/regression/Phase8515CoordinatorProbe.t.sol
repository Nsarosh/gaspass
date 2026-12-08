// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Phase 8.5.15 — Coordinator verification: CH-51 second record
/// @notice Added by the coordinator during the 8.5.15 merge verification.
///         Sergeant 1's W1 asserts recordSpend landing (userTxCount /
///         userSpent) but does NOT assert the second CH-51 record
///         (recordStreamDailySpend into the registry's daily bucket).
///         These tests close that gap by asserting
///         registry.getDailySpent > 0 after the same window first-op
///         handleOps — at 400k validation (postOp isolation) and at
///         the 300k validation floor. If either record failed to land,
///         the corresponding assertion fails.
import {Phase8515Sergeant1RealEPTest} from "./Phase8515Sergeant1CH49CH51.t.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {Test} from "forge-std/Test.sol";

contract Phase8515CoordinatorProbeTest is Phase8515Sergeant1RealEPTest {
    function test_probe_streamDailySpendLandsViaHandleOps() public {
        (PackedUserOperation memory op, bytes32 id) = _windowOp(400_000, 650_000);
        _handleOps(op);
        emit log_named_uint("probe dailySpent", registry.getDailySpent(id, address(account)));
        emit log_named_uint("probe userTxCount", registry.getUserTxCount(id, address(account)));
        assertGt(registry.getDailySpent(id, address(account)), 0, "probe: stream daily spend record must land via handleOps");
        assertEq(registry.getUserTxCount(id, address(account)), 1, "probe: recordSpend must land");
    }

    function test_probe_streamDailySpendLandsAt300kValidation() public {
        (PackedUserOperation memory op, bytes32 id) = _windowOp(300_000, 650_000);
        _handleOps(op);
        emit log_named_uint("probe300 dailySpent", registry.getDailySpent(id, address(account)));
        assertGt(registry.getDailySpent(id, address(account)), 0, "probe300: stream daily spend record must land at 300k validation");
        assertEq(registry.getUserTxCount(id, address(account)), 1, "probe300: recordSpend must land");
    }
}
