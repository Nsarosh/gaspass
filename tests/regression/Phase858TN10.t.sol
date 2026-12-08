// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {IEntryPointV07, DepositInfo} from "../../contracts/IEntryPointV07.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @notice A paymaster owner that re-enters `withdrawStake` from its
///         receive() in four modes: 1 = propagate (revert bubbles),
///         2 = catch (record outcome, return), 3 = loop (up to 3
///         attempts, catching each), 4 = cross-function (call
///         `withdrawFromEntryPoint(0)` from inside the withdrawal and
///         record whether the guard reverted it).
contract ReentrantStakeReceiver {
    GasPassPaymaster public paymaster;
    uint8 public mode;
    uint256 public reentryAttempts;
    uint256 public reentrySuccesses;
    bool public crossReverted;
    bytes4 public crossRevertSelector;
    uint256 public constant MAX_LOOP = 3;

    function setPaymaster(address pm) external {
        paymaster = GasPassPaymaster(payable(pm));
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function acceptPaymasterOwnership() external {
        paymaster.acceptOwnership();
    }

    function callWithdrawStake() external {
        paymaster.withdrawStake();
    }

    function callUnlockStake() external {
        paymaster.unlockStake();
    }

    receive() external payable {
        if (mode == 1) {
            reentryAttempts++;
            paymaster.withdrawStake(); // propagates any revert
        } else if (mode == 2) {
            reentryAttempts++;
            try paymaster.withdrawStake() {
                reentrySuccesses++;
            } catch {}
        } else if (mode == 3) {
            for (uint256 i = 0; i < MAX_LOOP; i++) {
                reentryAttempts++;
                try paymaster.withdrawStake() {
                    reentrySuccesses++;
                } catch {}
            }
        } else if (mode == 4) {
            reentryAttempts++;
            try paymaster.withdrawFromEntryPoint(0) {
                reentrySuccesses++;
            } catch (bytes memory reason) {
                crossReverted = true;
                if (reason.length >= 4) crossRevertSelector = bytes4(reason);
            }
        }
    }
}

/// @title Phase858TN10 — withdrawStake reentrancy, rebuilt durably
/// @notice Rebuild of the 8.5.7 T-N10 evidence (6/6 PASS) as repo
///         tests, now against the POST-fix tree: `withdrawStake` is
///         `nonReentrant` (8.5.8 change 11) and pays ONLY
///         `custodyRecipient()` (no `to` parameter). Runs against
///         the REAL canonical EntryPoint v0.7.0 runtime (etched
///         fixture, codehash-pinned) — not the mock.
///         Verdict: stake reentrancy NOT EXPLOITABLE (single
///         withdrawal of exactly the staked amount in every mode);
///         the missing `nonReentrant` guard itself is now CLOSED.
contract Phase858TN10Test is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    ReentrantStakeReceiver internal receiver;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream),
            address(this), guardian, 900
        );
        registry.setEntitlementToken(address(nft));
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
        paymaster.addStake{value: 1 ether}(3600);
        receiver = new ReentrantStakeReceiver();
        receiver.setPaymaster(address(paymaster));
    }

    function _stakeOfPaymaster() internal view returns (uint256 stake) {
        DepositInfo memory info = paymaster.getDepositInfo();
        stake = info.stake;
    }

    /// @notice Baseline: stake is 1 ether and the unstake delay is set.
    function test_TN10_stakeRecorded() public view {
        assertEq(_stakeOfPaymaster(), 1 ether, "stake is 1 ether");
        DepositInfo memory info = paymaster.getDepositInfo();
        assertEq(info.unstakeDelaySec, 3600, "unstake delay 3600");
        assertTrue(info.staked, "staked flag set");
    }

    /// @notice Propagating re-entry: the receiver re-enters
    ///         `withdrawStake` without a try/catch — the guard
    ///         reverts, the revert bubbles through the EntryPoint
    ///         transfer, and the whole withdrawal fails. The stake
    ///         stays put (1 ether), the receiver gets nothing.
    ///         (The re-entry attempt itself is NOT observable in
    ///         post-revert state — the counter increment rolls back
    ///         with the call — but the revert PROVES the path ran: a
    ///         passive receiver would have completed the withdrawal.)
    function test_TN10_propagatingReentryRevertsWholeWithdrawal() public {
        receiver.setMode(1);
        paymaster.unlockStake();
        paymaster.transferOwnership(address(receiver));
        receiver.acceptPaymasterOwnership();
        vm.warp(block.timestamp + 3601);
        vm.expectRevert();
        receiver.callWithdrawStake();
        assertEq(_stakeOfPaymaster(), 1 ether, "stake untouched after reverted withdrawal");
        assertEq(address(receiver).balance, 0, "receiver got nothing");
        assertEq(receiver.reentryAttempts(), 0, "attempt counter rolled back with the revert");
    }

    /// @notice Catching re-entry: the receiver catches the guard
    ///         revert and returns normally — the outer withdrawal
    ///         completes exactly ONCE. Cumulative withdrawals == the
    ///         1 ether stake, no more.
    function test_TN10_catchingReentryWithdrawsExactlyOnce() public {
        receiver.setMode(2);
        paymaster.unlockStake();
        paymaster.transferOwnership(address(receiver));
        receiver.acceptPaymasterOwnership();
        vm.warp(block.timestamp + 3601);
        receiver.callWithdrawStake();
        assertEq(address(receiver).balance, 1 ether, "receiver got exactly the stake");
        assertEq(_stakeOfPaymaster(), 0, "stake fully withdrawn");
        assertEq(receiver.reentryAttempts(), 1, "one re-entry attempt made");
        assertEq(receiver.reentrySuccesses(), 0, "re-entry did NOT succeed");
    }

    /// @notice Looped re-entry: three attempts, all caught — still
    ///         exactly one 1 ether withdrawal lands.
    function test_TN10_loopedReentryWithdrawsExactlyOnce() public {
        receiver.setMode(3);
        paymaster.unlockStake();
        paymaster.transferOwnership(address(receiver));
        receiver.acceptPaymasterOwnership();
        vm.warp(block.timestamp + 3601);
        receiver.callWithdrawStake();
        assertEq(address(receiver).balance, 1 ether, "receiver got exactly the stake");
        assertEq(_stakeOfPaymaster(), 0, "stake fully withdrawn");
        assertEq(receiver.reentryAttempts(), 3, "three re-entry attempts made");
        assertEq(receiver.reentrySuccesses(), 0, "no re-entry succeeded");
    }

    /// @notice Cross-function re-entry (POST-fix): calling
    ///         `withdrawFromEntryPoint(0)` from inside `withdrawStake`
    ///         now reverts with the reentrancy-guard selector —
    ///         8.5.7 recorded this succeeding pre-fix (both functions
    ///         lacked the guard). The stake withdrawal itself still
    ///         completes exactly once.
    function test_TN10_crossFunctionReentryNowReverts() public {
        receiver.setMode(4);
        paymaster.unlockStake();
        paymaster.transferOwnership(address(receiver));
        receiver.acceptPaymasterOwnership();
        vm.warp(block.timestamp + 3601);
        receiver.callWithdrawStake();
        assertEq(address(receiver).balance, 1 ether, "receiver got exactly the stake");
        assertEq(_stakeOfPaymaster(), 0, "stake fully withdrawn");
        assertTrue(receiver.crossReverted(), "cross-function call reverted");
        assertEq(
            receiver.crossRevertSelector(),
            bytes4(keccak256("ReentrancyGuardReentrantCall()")),
            "reverted by the reentrancy guard, not by an amount gate"
        );
        assertEq(receiver.reentrySuccesses(), 0, "cross-function call did NOT succeed");
    }

    /// @notice Custody: with a policy bound, the stake goes ONLY to
    ///         the bound policy's sponsor — never to the caller. A
    ///         non-owner caller cannot withdraw at all.
    function test_TN10_stakePaysCustodyRecipientOnly() public {
        SponsorshipPolicy memory p = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 1 ether,
            maxCallGasLimit: 500_000,
            maxVerificationGasLimit: 500_000,
            maxPreVerificationGas: 0,
            maxSpendPerTx: 1 ether,
            perUserCap: 0,
            sponsorBudget: 0,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            requiresReservation: false,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            allowedTargets: new address[](0),
            allowedSelectors: new bytes4[](0)
        });
        bytes32 policyId = registry.createPolicy(p);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        assertEq(paymaster.custodyRecipient(), sponsor, "custody is the sponsor while bound");
        address nonOwner = makeAddr("nonOwner");
        vm.prank(nonOwner);
        vm.expectRevert(
            abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", nonOwner)
        );
        paymaster.withdrawStake();
        paymaster.unlockStake();
        vm.warp(block.timestamp + 3601);
        uint256 sponsorBefore = sponsor.balance;
        uint256 ownerBefore = address(this).balance;
        paymaster.withdrawStake();
        assertEq(sponsor.balance, sponsorBefore + 1 ether, "stake landed at the sponsor");
        assertEq(address(this).balance, ownerBefore, "owner (caller) got nothing");
        assertEq(_stakeOfPaymaster(), 0, "stake fully withdrawn");
    }
}
