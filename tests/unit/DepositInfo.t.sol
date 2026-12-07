// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {DepositInfo} from "../../contracts/IEntryPointV07.sol";

/// @notice EntryPoint whose `getDepositInfo` always reverts — the
///         paymaster must propagate the failure (fail closed), never
///         report a fabricated zero deposit.
contract RevertingEntryPoint {
    function getDepositInfo(address) external pure returns (DepositInfo memory) {
        revert("mock: deposit info unavailable");
    }
}

/// @notice EntryPoint with no `getDepositInfo` implementation whose
///         fallback returns 3 bytes — too short to decode a
///         `DepositInfo` (5 words). The paymaster must revert on the
///         malformed response (fail closed), never report garbage.
contract TruncatedEntryPoint {
    fallback() external payable {
        assembly {
            return(0, 3)
        }
    }
}

/// @title DepositInfo — Phase 4 (EntryPoint interface) tests
/// @notice Verifies `GasPassPaymaster.getDepositInfo()` against the
///         canonical EntryPoint v0.7 `IStakeManager.getDepositInfo`:
///         `DepositInfo { uint256 deposit; bool staked; uint112 stake;
///         uint32 unstakeDelaySec; uint48 withdrawTime; }`, selector
///         0x5287ce12 (verified against eth-infinitism/account-
///         abstraction v0.7.0 `StakeManager.sol` / `IStakeManager.sol`
///         and the live Atlantic probe). Every failure mode fails
///         CLOSED: an unverifiable stake/deposit is reported as an
///         error, never as a zero.
contract DepositInfoTest is GasPassHarness {
    /// @notice The test contract must be able to receive ETH: under
    ///         §9 change 11 `withdrawStake()` pays the custody
    ///         recipient, which is the owner (this contract) while no
    ///         policy is bound — the harness test contract itself has
    ///         no receive/fallback (the `receive()` in this file's
    ///         helpers belongs to the MockEntryPoint, not the test
    ///         contract), so without this the stake payout reverts
    ///         with "mock unstake failed".
    receive() external payable {}

    function setUp() public {
        deploySystem(); // paymaster funded: 10 ether EntryPoint deposit
    }

    /// @notice Deploy a second paymaster against an arbitrary
    ///         EntryPoint address (same registry/defender/stream).
    function _paymasterWithEntryPoint(address entryPoint_) internal returns (GasPassPaymaster pm) {
        pm = new GasPassPaymaster(
            entryPoint_,
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
    }

    // ================= deposit inspection =================

    /// @notice The deposit funded at setUp (10 ether) is visible with
    ///         the exact canonical field order and types.
    function test_depositInfo_returnsDeposit() public view {
        DepositInfo memory info = paymaster.getDepositInfo();
        assertEq(info.deposit, 10 ether, "deposit");
        assertFalse(info.staked, "not staked yet");
        assertEq(info.stake, 0, "stake");
        assertEq(info.unstakeDelaySec, 0, "unstake delay");
        assertEq(info.withdrawTime, 0, "withdraw time");
    }

    // ================= stake inspection =================

    /// @notice After `addStake`, the full stake record is visible:
    ///         staked=true, stake amount, delay, withdrawTime == 0
    ///         (still locked, not unlocking).
    function test_depositInfo_returnsStakeAfterAddStake() public {
        paymaster.addStake{value: 1 ether}(3600);
        DepositInfo memory info = paymaster.getDepositInfo();
        assertEq(info.deposit, 10 ether, "deposit unchanged by staking");
        assertTrue(info.staked, "staked");
        assertEq(info.stake, 1 ether, "stake amount");
        assertEq(info.unstakeDelaySec, 3600, "unstake delay");
        assertEq(info.withdrawTime, 0, "not unlocking");
    }

    /// @notice The stake lifecycle is visible through the same view:
    ///         after `unlockStake` the paymaster is no longer
    ///         `staked` and `withdrawTime` is set (now + delay); after
    ///         the delay and `withdrawStake` the stake is 0.
    function test_depositInfo_stakeLifecycleVisible() public {
        paymaster.addStake{value: 1 ether}(3600);
        paymaster.unlockStake();

        DepositInfo memory info = paymaster.getDepositInfo();
        assertFalse(info.staked, "unlocking: not staked");
        assertEq(info.stake, 1 ether, "stake still locked");
        assertEq(info.withdrawTime, block.timestamp + 3600, "withdraw time = now + delay");

        vm.warp(block.timestamp + 3600);
        // §9 change 11: no `to` parameter — the stake pays the custody
        // recipient. No policy is bound in this test, so custody is the
        // owner (this test contract, which has a payable fallback).
        uint256 ownerBefore = address(this).balance;
        paymaster.withdrawStake();
        assertEq(address(this).balance - ownerBefore, 1 ether, "stake paid out to the owner");
        info = paymaster.getDepositInfo();
        assertEq(info.stake, 0, "stake withdrawn");
        assertFalse(info.staked, "unstaked after withdrawal");
        assertEq(info.deposit, 10 ether, "deposit untouched by stake withdrawal");
    }

    // ================= unstaked paymaster =================

    /// @notice A paymaster that never staked reports staked=false /
    ///         stake=0 — the absence of a stake is VISIBLE, not an
    ///         error: safe-mode bundlers treat unstaked paymasters as
    ///         reputation-limited, and the SDK must be able to see that.
    function test_depositInfo_unstakedPaymaster() public {
        GasPassPaymaster fresh = _paymasterWithEntryPoint(address(entryPoint));
        DepositInfo memory info = fresh.getDepositInfo();
        assertEq(info.deposit, 0, "fresh paymaster: no deposit");
        assertFalse(info.staked, "fresh paymaster: unstaked");
        assertEq(info.stake, 0, "fresh paymaster: zero stake");
    }

    // ================= insufficient deposit =================

    /// @notice A deposit below one op's worst-case cost (0.00117 ether
    ///         for the default harness op) is visible through the view:
    ///         the SDK/ops can see the shortfall BEFORE submitting,
    ///         instead of discovering it at inclusion time.
    function test_depositInfo_insufficientDepositVisible() public {
        GasPassPaymaster thin = _paymasterWithEntryPoint(address(entryPoint));
        vm.deal(address(thin), 1 ether);
        thin.depositToEntryPoint(0.0001 ether); // far below one op's worst case
        DepositInfo memory info = thin.getDepositInfo();
        assertEq(info.deposit, 0.0001 ether, "thin deposit");
        assertLt(info.deposit, 0.00117 ether, "deposit below one op's worst-case cost");
    }

    /// @notice A paymaster with NO deposit at all reports deposit == 0
    ///         (not an error): the zero is a real, inspectable value.
    function test_depositInfo_zeroDepositVisible() public {
        GasPassPaymaster empty = _paymasterWithEntryPoint(address(entryPoint));
        assertEq(empty.getDepositInfo().deposit, 0, "zero deposit");
    }

    // ================= invalid response handling (fail closed) =================

    /// @notice The EntryPoint address has no code: `getDepositInfo`
    ///         reverts `EntryPointNotConfigured` instead of returning
    ///         a fabricated zero record.
    function test_depositInfo_entryPointNotConfigured() public {
        GasPassPaymaster broken = _paymasterWithEntryPoint(address(0xDEAD));
        vm.expectRevert(GasPassPaymaster.EntryPointNotConfigured.selector);
        broken.getDepositInfo();
    }

    /// @notice The EntryPoint's `getDepositInfo` reverts: the failure
    ///         propagates — the paymaster never reports a zero deposit
    ///         for a paymaster whose real record cannot be read.
    function test_depositInfo_revertingEntryPointPropagates() public {
        RevertingEntryPoint bad = new RevertingEntryPoint();
        GasPassPaymaster pm = _paymasterWithEntryPoint(address(bad));
        vm.expectRevert("mock: deposit info unavailable");
        pm.getDepositInfo();
    }

    /// @notice The EntryPoint returns a malformed (truncated)
    ///         response: the ABI decode reverts — the paymaster never
    ///         reports garbage as a deposit record.
    function test_depositInfo_truncatedResponseReverts() public {
        TruncatedEntryPoint bad = new TruncatedEntryPoint();
        GasPassPaymaster pm = _paymasterWithEntryPoint(address(bad));
        vm.expectRevert();
        pm.getDepositInfo();
    }

    // ================= selector / ABI evidence =================

    /// @notice The `getDepositInfo(address)` selector is 0x5287ce12 —
    ///         the same selector the live Atlantic probe found on the
    ///         canonical EntryPoint v0.7 (`eth-infinitism/
    ///         account-abstraction` v0.7.0, `IStakeManager.sol`).
    function test_depositInfo_selectorMatchesCanonicalV07() public pure {
        assertEq(
            bytes4(keccak256("getDepositInfo(address)")),
            bytes4(0x5287ce12),
            "selector must be 0x5287ce12"
        );
    }
}
