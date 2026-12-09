// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Minimal nonce read against the canonical EntryPoint (NonceManager).
interface INonceManagerD2C {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Minimal 4337 account (own implementation): pays missing funds, executes calls.
contract D2CAccount {
    function validateUserOp(PackedUserOperation calldata, bytes32, uint256 missingAccountFunds)
        external
        returns (uint256)
    {
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            require(ok, "account cannot pay missing funds");
        }
        return 0;
    }

    function execute(address dest, uint256 value, bytes calldata func) external {
        (bool ok,) = dest.call{value: value}(func);
        require(ok, "account execute failed");
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return 0xf23a6e61;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return 0xbc197c81;
    }
}

/// @notice Mock stream controller for the S3R13 coverage test: forwards
///         everything to the real controller EXCEPT `isStreamCancelled`
///         (always reverts — the read-failure fault) and `accruedQuota`
///         (returns a STALE nonzero value even after cancel — the
///         lying-read fault). Together they force the postOp path past
///         the cancelled-read catch and into `spendFromStream`, which
///         EMULATES the real controller's `StreamIsCancelled` revert
///         (a forward is impossible: `onlyPolicyPaymaster` requires
///         msg.sender to be the policy paymaster). Under D2-C the
///         secondary selector branch must catch that revert and fall
///         back to base; on current code the op drains.
contract D2CFaultyCancelledReadController {
    GasStreamController public immutable real;
    uint256 public immutable staleAccrued;

    error StreamIsCancelled();

    constructor(GasStreamController real_, uint256 staleAccrued_) {
        real = real_;
        staleAccrued = staleAccrued_;
    }

    function isStreamCancelled(bytes32) external pure returns (bool) {
        revert("mock: cancelled read fails");
    }

    function isStreamInactive(bytes32 streamId) external view returns (bool) {
        return real.isStreamInactive(streamId);
    }

    function accruedQuota(bytes32) external view returns (uint256) {
        return staleAccrued;
    }

    function spendFromStream(bytes32 streamId, uint256) external view {
        // EMULATION (not a forward): `onlyPolicyPaymaster` on the
        // real controller requires msg.sender to be the policy's
        // paymaster read live from the registry — a forward from
        // this wrapper would revert `CallerNotPolicyPaymaster`
        // before reaching the cancelled check. Read the real state
        // and reproduce the EXACT revert the real controller
        // produces for a cancelled stream. The S3R13 test only
        // exercises the cancelled case (the stream is cancelled
        // before postOp), so the emulation is complete for it.
        if (real.isStreamCancelled(streamId)) revert StreamIsCancelled();
        revert("mock: cannot forward a live spend (onlyPolicyPaymaster)");
    }

    function authorizedSpenders(address spender) external view returns (bool) {
        return real.authorizedSpenders(spender);
    }

    function streamEndTime(bytes32 streamId) external view returns (uint256) {
        return real.streamEndTime(streamId);
    }
}

/// @title Phase 8.5.19 — D2-C fail-before / pass-after harness (Sergeant 1)
/// @notice Rig copied from Phase8518R23PauseFix (etched real EntryPoint
///         v0.7.0, same pinned codehash). Every test asserts the NEW
///         D2-C behaviour (in-bundle cancel settles base-only,
///         recorded, with a `StreamCancelledFallbackToBase` event).
///         On the current code (46de9a1, D1+D2-P only) every test
///         FAILS — the cancel drain reproduces. After the D2-C
///         prototype lands in the worktree, every test must PASS.
///         A PASS here before the fix would mean the harness is
///         wrong, not that the fix is unnecessary.
contract Phase8519D2CTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant FALLBACK_PAUSED =
        keccak256("StreamPausedFallbackToBase(bytes32,uint256)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    D2CAccount internal account;
    D2CAccount internal ownerAccount;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    address internal reserver = makeAddr("reserver");

    GasStreamController internal stream2;
    bytes32 internal streamId2;
    bytes32 internal policyId;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);

        account = new D2CAccount();
        vm.deal(address(account), 1 ether);
        ownerAccount = new D2CAccount();
        vm.deal(address(ownerAccount), 5 ether);

        stream2 = new GasStreamController(address(ownerAccount), address(registry));
        paymaster.setStreamController(address(stream2));
        policyId = defender.policyId();
        _linkOwnerStream(policyId);
        assertEq(_createActivePolicy(address(ownerAccount), false), policyId, "previewed policy id went stale");
    }

    // ---------- builders ----------

    function _defaultPolicy(bool requiresReservation) internal view returns (SponsorshipPolicy memory policy) {
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 500_000,
            maxVerificationGasLimit: 500_000,
            maxPreVerificationGas: 500_000,
            maxSpendPerTx: 1 ether,
            perUserCap: 10 ether,
            sponsorBudget: 100 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: requiresReservation
        });
    }

    function _createActivePolicy(address who, bool requiresReservation) internal returns (bytes32 id) {
        SponsorshipPolicy memory p = _defaultPolicy(requiresReservation);
        id = registry.createPolicy(p);
        registry.authorizeUser(id, who, 0);
        registry.authorizeUser(id, address(ownerAccount), 0);
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);
    }

    function _linkOwnerStream(bytes32 pid) internal {
        vm.prank(address(ownerAccount));
        streamId2 = stream2.createStream(
            pid, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), true);
        paymaster.setStream(pid, address(ownerAccount), streamId2);
        vm.warp(block.timestamp + 100);
        stream2.checkpointStream(streamId2);
    }

    function _fooCalldata() internal view returns (bytes memory) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        return abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
    }

    function _execCalldata(address dest, bytes memory inner) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(0xb61d27f6), dest, uint256(0), inner);
    }

    function _buildVictimOp(address sender, bytes32 pid, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), abi.encode(pid, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: _fooCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _buildVictimOpFor(address pm, address sender, bytes32 pid, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory pmData = abi.encodePacked(
            pm, uint128(300_000), uint128(650_000), abi.encode(pid, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: _fooCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _buildPlainOp(address sender, uint256 nonce, bytes memory callData, uint256 callGas, uint256 feePerGas)
        internal
        pure
        returns (PackedUserOperation memory op)
    {
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | callGas),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: "",
            signature: ""
        });
    }

    function _pauseTriggerOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory call = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.pauseStream.selector, streamId2)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    function _cancelTriggerOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory call = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, streamId2)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    function _handleOps(PackedUserOperation[] memory ops) internal {
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    function _userOpHash(PackedUserOperation memory op) internal view returns (bytes32) {
        bytes32 pack = keccak256(
            abi.encode(
                op.sender,
                op.nonce,
                keccak256(op.initCode),
                keccak256(op.callData),
                op.accountGasLimits,
                op.preVerificationGas,
                op.gasFees,
                keccak256(op.paymasterAndData)
            )
        );
        return keccak256(abi.encode(pack, ENTRYPOINT, block.chainid));
    }

    function _deposit() internal view returns (uint256) {
        return entryPoint.balanceOf(address(paymaster));
    }

    function _nonce(address sender) internal view returns (uint256) {
        return INonceManagerD2C(ENTRYPOINT).getNonce(sender, 0);
    }

    function _summarize(Vm.Log[] memory logs)
        internal
        pure
        returns (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason)
    {
        uint256 nUoe;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == UOE) nUoe++;
        }
        successes = new bool[](nUoe);
        costs = new uint256[](nUoe);
        uint256 k;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == UOE) {
                (, bool success, uint256 aCost,) = abi.decode(logs[i].data, (uint256, bool, uint256, uint256));
                successes[k] = success;
                costs[k] = aCost;
                k++;
            } else if (logs[i].topics[0] == SPEND) {
                nSpend++;
            } else if (logs[i].topics[0] == POSTOP_REVERT_REASON) {
                nPostOpReason++;
            }
        }
    }

    function _sumCosts(uint256[] memory costs) internal pure returns (uint256 s) {
        for (uint256 i = 0; i < costs.length; i++) s += costs[i];
    }

    function _countTopic(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }

    /// @dev Shared SETTLEMENT assertions (mirror of the 8.5.18
    ///      `_assertSettled`): op SUCCEEDS, cost RECORDED
    ///      (SpendSettled), no PostOpRevertReason, SHORT_obs in
    ///      band, deposit falls by exactly the charge, victim's
    ///      action happened.
    function _assertSettled(
        Vm.Log[] memory logs,
        uint256 depBefore,
        uint256 spentBefore,
        uint256 beneficiaryBefore,
        int256 shortBefore,
        uint256 vi,
        uint256 nOps
    ) internal view returns (uint256 victimCharge) {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, nOps, "one UserOperationEvent per op");
        assertTrue(successes[vi], "victim op must report success=true");
        assertGt(costs[vi], 0, "victim op must be charged");
        victimCharge = costs[vi];
        assertEq(_deposit(), depBefore - victimCharge, "deposit delta must equal victim actualGasCost");
        assertEq(nSpend, 1, "exactly one SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent must move on a settled postOp");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        uint256 beneficiaryDelta = beneficiary.balance - beneficiaryBefore;
        assertEq(beneficiaryDelta, _sumCosts(costs), "beneficiary receives all ops charges");
        assertGt(target.value(), 0, "victim's action must have happened");
        shortBefore;
    }

    // ================= D2-C1: single-victim in-bundle cancel =================

    /// @notice D2-C1 — FLIP of V1: bundle [cancel-stream op, victim
    ///         op]. On current code (46de9a1) this DRAINS (postOp
    ///         reverts StreamDebitFailed, charge unrecorded, victim
    ///         charge 382,607 gas). With D2-C the cancelled-stream
    ///         debit falls back to base: the victim SETTLES,
    ///         `SpendSettled` IS emitted, exactly one
    ///         `StreamCancelledFallbackToBase` event fires, the
    ///         cancelled stream's `spent` stays 0 and its accrued
    ///         quota stays forfeited (0), and the victim's action
    ///         happened. FAILS on pre-fix code.
    function test_D2C_V1_cancelInBundle_nowSettlesBaseOnly() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _cancelTriggerOp(nonce0, 1 gwei);
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
        bytes32 hash2 = _userOpHash(op2);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        uint256 gasBefore = gasleft();
        _handleOps(ops);
        uint256 txGas = gasBefore - gasleft();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 victimCharge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);
        assertTrue(stream2.isStreamCancelled(streamId2), "trigger: stream is cancelled");
        assertTrue(paymaster.settled(hash2), "settled mark must be true");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one StreamCancelledFallbackToBase event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback event");
        // R-1 replacement invariants: the cancelled stream is never
        // debited and its forfeited quota never comes back.
        assertEq(stream2.getStream(streamId2).spent, 0, "cancelled stream never debited");
        assertEq(stream2.accruedQuota(streamId2), 0, "forfeited quota stays 0");
        // The base ledger absorbed exactly the settled cost.
        assertGt(registry.getUserSpent(policyId, address(ownerAccount)), 0, "base ledger recorded the charge");
        emit log_named_uint("D2C-V1 victim charge (wei)", victimCharge);
        emit log_named_uint("D2C-V1 victim gas (at 1 gwei)", victimCharge / 1 gwei);
        emit log_named_uint("D2C-V1 bundle tx gas", txGas);
        emit log_named_int("D2C-V1 SHORT_obs after (wei)", paymaster.shortObserved());
    }

    // ================= D2-C2: one cancel, three victims =================

    /// @notice D2-C2 — FLIP of V7a: bundle [cancel, v1, v2, v3].
    ///         On current code all three victims drain (885,395
    ///         gwei total, 0 SpendSettled, 3 PostOpRevertReason).
    ///         With D2-C all three SETTLE base-only, recorded.
    ///         FAILS on pre-fix code.
    function test_D2C_V7a_oneCancelThreeVictims_allSettle() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](4);
        ops[0] = _cancelTriggerOp(nonce0, 1 gwei);
        for (uint256 i = 0; i < 3; i++) {
            ops[i + 1] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1 + i, 1 gwei
            );
        }

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[0], "cancel op succeeds");
        uint256 totalVictimCharge;
        for (uint256 i = 1; i < 4; i++) {
            assertTrue(successes[i], "every victim reports success=true");
            assertGt(costs[i], 0, "every victim is charged");
            totalVictimCharge += costs[i];
        }
        assertEq(_deposit(), depBefore - totalVictimCharge, "deposit delta equals the SUM of victim charges");
        assertEq(nSpend, 3, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 3, "one cancel-fallback event per victim");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertLe(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs in band");
        assertGe(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertEq(target.value(), 3, "all three victims' executions persist");
        assertEq(stream2.getStream(streamId2).spent, 0, "cancelled stream never debited");
        emit log_named_uint("D2C-V7a total victim charge, 3 victims (wei)", totalVictimCharge);
    }

    // ================= D2-C3: trigger in the middle =================

    /// @notice D2-C3 — FLIP of V7b: bundle [v1, cancel, v2]. v1
    ///         settles normally (postOp before the cancel); v2 —
    ///         validated before the cancel but executed after it —
    ///         now ALSO settles (base-only via D2-C) instead of
    ///         draining. On current code v2 drains (1 SpendSettled,
    ///         1 PostOpRevertReason). FAILS on pre-fix code.
    function test_D2C_V7b_triggerInMiddle_bothVictimsSettle() public {
        {
            uint256 n0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops0 = new PackedUserOperation[](1);
            ops0[0] = _cancelTriggerOp(n0, 1 gwei);
            _handleOps(ops0);
            assertTrue(stream2.isStreamCancelled(streamId2), "first stream cancelled");
        }
        vm.prank(address(ownerAccount));
        bytes32 sidB = stream2.createStream(
            policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, address(ownerAccount), sidB);
        vm.warp(block.timestamp + 100);
        stream2.checkpointStream(sidB);

        bytes memory cancelCall = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, sidB)
        );
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        ops[1] = _buildPlainOp(address(ownerAccount), nonce0 + 1, cancelCall, 300_000, 1 gwei);
        ops[2] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[0], "v1 (BEFORE trigger) SETTLES normally");
        assertTrue(successes[1], "cancel op succeeds");
        assertTrue(successes[2], "v2 (AFTER trigger) now SETTLES via D2-C");
        assertEq(nSpend, 2, "two SpendSettled: v1 normal + v2 fallback");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one cancel-fallback event (v2 only)");
        assertEq(_deposit(), depBefore - (costs[0] + costs[2]), "deposit delta equals both victims' charges");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertLe(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs in band");
        assertGe(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertEq(target.value(), 2, "both victims' executions persist");
        emit log_named_uint("D2C-V7b v1 recorded charge (wei)", costs[0]);
        emit log_named_uint("D2C-V7b v2 fallback charge (wei)", costs[2]);
    }

    // ================= D2-C4: fee flip no longer unrecorded =================

    /// @notice D2-C4 — FLIP of V9a: victim at 2 gwei, bundle tx at
    ///         1 gwei. On current code the operator PROFITS
    ///         (+246,504 gwei) from an UNRECORDED charge. With
    ///         D2-C the victim executes and SETTLES, recorded
    ///         against the sponsor budget — the same wei moves to
    ///         the beneficiary, but it is now honest, recorded
    ///         bundler economics (identical in shape to a 2-gwei
    ///         honest op), not an unaccounted drain. The test
    ///         asserts settlement + recording, and logs the net
    ///         for the record. FAILS on pre-fix code (success=false,
    ///         0 SpendSettled).
    function test_D2C_V9a_feeFlip_cancelBundle_nowRecorded() public {
        vm.fee(1 gwei);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _cancelTriggerOp(nonce0, 1 gwei);
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 2 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        uint256 gasBefore = gasleft();
        _handleOps(ops);
        uint256 txGas = gasBefore - gasleft();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[1], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire: the charge is recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[1], "deposit delta equals the victim charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0] + costs[1], "beneficiary receives both charges");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves: the charge is recorded");
        assertGt(target.value(), 0, "victim's action happened");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "one cancel-fallback event");
        assertLe(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs in band");
        assertGe(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs in band");

        uint256 victimGas = costs[1] / 2 gwei;
        int256 net = int256(victimGas * 2 gwei) - int256(txGas * 1 gwei);
        emit log_named_uint("D2C-V9a victim gas", victimGas);
        emit log_named_uint("D2C-V9a bundle tx gas", txGas);
        emit log_named_int("D2C-V9a operator net at 2:1 fees (wei, now recorded)", net);
    }

    // ================= D2-C5: P1 amortization, cancel variant =================

    /// @notice D2-C5 — the P1 amortization, cancel variant: 1
    ///         cancel op + 5 victims. S2's P1 proved the pause
    ///         variant PROFITABLE at equal fees (+140,584 gwei at
    ///         N=5); the cancel variant has the same shape (one
    ///         trigger, N masked charges, 10% unused-gas penalty
    ///         per victim). With D2-C all five SETTLE, recorded,
    ///         SHORT_obs in band — the amortization is closed.
    ///         FAILS on pre-fix code.
    function test_D2C_P1_oneCancelOpFiveVictims_allSettle() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](6);
        ops[0] = _cancelTriggerOp(nonce0, 1 gwei);
        for (uint256 i = 0; i < 5; i++) {
            ops[i + 1] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1 + i, 1 gwei
            );
        }

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        uint256 totalVictimCharge;
        for (uint256 i = 1; i < 6; i++) {
            assertTrue(successes[i], "every victim reports success=true");
            totalVictimCharge += costs[i];
        }
        assertEq(_deposit(), depBefore - totalVictimCharge, "deposit delta equals the SUM of victim charges");
        assertEq(nSpend, 5, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 5, "one cancel-fallback event per victim");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertLe(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs in band");
        assertGe(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertEq(target.value(), 5, "all five victims' executions persist");
        assertEq(stream2.getStream(streamId2).spent, 0, "cancelled stream never debited");
        emit log_named_uint("D2C-P1 total victim charge, 5 victims (wei)", totalVictimCharge);
        emit log_named_int("D2C-P1 SHORT_obs after (wei)", paymaster.shortObserved());
    }

    // ================= D2-C6: reservation settles after cancel =================

    struct ResUnit {
        GasPassPaymaster pm;
        bytes32 id;
        GasStreamController sc;
        bytes32 sid;
        SponsorshipReservation res;
    }

    /// @dev Fresh unit with a reservation layer wired pre-binding,
    ///      policy requiresReservation=true, stream linked +
    ///      checkpointed. (Copied from Phase8518R23PauseFix.)
    function _freshReservationUnit() internal returns (ResUnit memory u) {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        u.sc = new GasStreamController(address(ownerAccount), address(registry));
        u.pm = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(u.sc), address(this), guardian, 900
        );
        u.res = new SponsorshipReservation(address(registry), address(u.sc), address(u.pm), address(this));
        u.pm.setReservation(address(u.res));
        u.pm.setStreamController(address(u.sc));
        vm.deal(address(u.pm), 100 ether);
        u.pm.depositToEntryPoint(10 ether);
        u.id = defB.policyId();
        vm.prank(address(ownerAccount));
        u.sid = u.sc.createStream(
            u.id, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        u.sc.setSpender(address(u.pm), true);
        u.pm.setStream(u.id, address(ownerAccount), u.sid);
        vm.warp(block.timestamp + 100);
        u.sc.checkpointStream(u.sid);
        SponsorshipPolicy memory p = _defaultPolicy(true);
        p.paymaster = address(u.pm);
        assertEq(registry.createPolicy(p), u.id, "preview went stale");
        registry.authorizeUser(u.id, address(ownerAccount), 0);
        registry.activatePolicy(u.id);
        u.pm.setPolicyAllowed(u.id, true);
        u.res.setReserver(reserver, true);
    }

    /// @notice D2-C6 — S1 N4 fixed for CANCEL: on a policy with
    ///         `requiresReservation == true`, a drained op stranded
    ///         its reservation Pending forever (quota locked until
    ///         manual release; S1 V11 measured the pause variant at
    ///         470,250 gwei). With D2-C the in-bundle-cancel victim
    ///         SETTLES base-only, postOp reaches the reservation
    ///         reconcile, and the reservation is SETTLED with the
    ///         quota freed. FAILS on pre-fix code.
    function test_D2C_V11_reservationSettlesAfterCancel() public {
        ResUnit memory u = _freshReservationUnit();

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory victim = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        bytes32 hash = _userOpHash(victim);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the op");
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0.002 ether, "quota committed");

        PackedUserOperation memory trigger = _buildPlainOp(
            address(ownerAccount),
            nonce0,
            _execCalldata(address(u.sc), abi.encodeWithSelector(GasStreamController.cancelStream.selector, u.sid)),
            300_000,
            1 gwei
        );

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = trigger;
        ops[1] = victim;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[1], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        // Fresh unit: deposit starts at exactly 10 ether, settledSpent at 0.
        assertEq(entryPoint.balanceOf(address(u.pm)), 10 ether - costs[1], "deposit falls by exactly the charge");
        assertGt(u.pm.settledSpent(), 0, "settledSpent moves");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "one cancel-fallback event");
        emit log_named_uint("D2C-V11 settled victim charge (wei)", costs[1]);

        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation must be Settled after a settled op"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "quota freed after settlement");
        assertEq(_nonce(address(ownerAccount)), nonce0 + 2, "nonces consumed by the settled ops");
    }

    // ================= D2-C7: pause-then-cancel =================

    /// @notice D2-C7 — R-1 leg (e) at bundle level: the stream is
    ///         PAUSED and then CANCELLED inside one bundle before
    ///         the victim's postOp. On current code the victim
    ///         drains (the cancelled read fires first in
    ///         debitStream). With D2-C the victim settles base-only
    ///         via the cancel fallback (the pause fallback must NOT
    ///         fire — the cancel branch is reached first). FAILS on
    ///         pre-fix code.
    function test_D2C_pauseThenCancel_settlesBaseOnly() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _pauseTriggerOp(nonce0, 1 gwei);
        PackedUserOperation memory op2 = _cancelTriggerOp(nonce0 + 1, 1 gwei);
        PackedUserOperation memory op3 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei);
        bytes32 hash3 = _userOpHash(op3);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = op1;
        ops[1] = op2;
        ops[2] = op3;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[2], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[2], "deposit delta equals the victim charge");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertTrue(paymaster.settled(hash3), "settled mark must be true");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "cancel fallback fires (cancel branch first)");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "pause fallback must NOT fire");
        assertTrue(stream2.isStreamCancelled(streamId2), "stream is cancelled");
        assertEq(stream2.getStream(streamId2).spent, 0, "cancelled stream never debited");
        assertGt(target.value(), 0, "victim's action happened");
    }

    // ================= D2-C8: S3R13 — cancelled-read failure =================

    /// @notice D2-C8 — S3R13 closure (secondary selector branch):
    ///         a controller whose `isStreamCancelled` read REVERTS
    ///         and whose `accruedQuota` returns a STALE nonzero
    ///         value. S3 proved the primary-branch-only design
    ///         drains here (383,442 gwei): the catch sets
    ///         cancelled=false, the stale accrued forces a
    ///         `spendFromStream` call, which reverts
    ///         `StreamIsCancelled` — a selector no D2-P branch
    ///         matches. D2-C's secondary branch must match that
    ///         selector in the spend catch and fall back to base.
    ///         FAILS on pre-fix code (drain).
    struct FaultyUnit {
        GasPassPaymaster pm;
        bytes32 id;
        GasStreamController sc;
        bytes32 sid;
    }

    /// @dev Fresh unit whose paymaster talks to the faulty-read
    ///      wrapper (isStreamCancelled reverts, accruedQuota stale).
    ///      The stream itself lives on the inner controller.
    function _freshFaultyUnit() internal returns (FaultyUnit memory u) {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasStreamController scInner = new GasStreamController(address(ownerAccount), address(registry));
        D2CFaultyCancelledReadController wrapper =
            new D2CFaultyCancelledReadController(scInner, 0.1 ether);
        u.pm = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(wrapper), address(this), guardian, 900
        );
        vm.deal(address(u.pm), 100 ether);
        u.pm.depositToEntryPoint(10 ether);
        u.id = defB.policyId();
        vm.prank(address(ownerAccount));
        u.sid = scInner.createStream(
            u.id, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scInner.setSpender(address(u.pm), true);
        u.pm.setStream(u.id, address(ownerAccount), u.sid);
        vm.warp(block.timestamp + 100);
        scInner.checkpointStream(u.sid);
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(u.pm);
        assertEq(registry.createPolicy(p), u.id, "preview went stale");
        registry.authorizeUser(u.id, address(ownerAccount), 0);
        registry.activatePolicy(u.id);
        u.pm.setPolicyAllowed(u.id, true);
        u.sc = scInner;
    }

    function test_D2C_S3R13_cancelledReadFails_stillSettles() public {
        FaultyUnit memory u = _freshFaultyUnit();

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory trigger = _buildPlainOp(
            address(ownerAccount),
            nonce0,
            _execCalldata(address(u.sc), abi.encodeWithSelector(GasStreamController.cancelStream.selector, u.sid)),
            300_000,
            1 gwei
        );
        PackedUserOperation memory victim = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        bytes32 hash = _userOpHash(victim);

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = trigger;
        ops[1] = victim;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[1], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        // Fresh unit: deposit starts at exactly 10 ether, settledSpent at 0.
        assertEq(entryPoint.balanceOf(address(u.pm)), 10 ether - costs[1], "deposit falls by exactly the charge");
        assertGt(u.pm.settledSpent(), 0, "settledSpent moves");
        assertTrue(u.pm.settled(hash), "settled mark must be true");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "cancel fallback fires via the selector branch");
        assertLe(u.pm.shortObserved(), int256(0.001 ether), "SHORT_obs in band");
        assertGe(u.pm.shortObserved(), -int256(0.001 ether), "SHORT_obs in band");
        assertEq(beneficiary.balance, _sumCosts(costs), "beneficiary receives all charges");
        assertGt(target.value(), 0, "victim's action happened");
        emit log_named_uint("D2C-S3R13 victim charge (wei)", costs[1]);
    }

    // ================= D2-C9: repeated cancel episodes (loop check) =================

    /// @notice D2-C9 — the D2-loop question for CANCEL: does the
    ///         fallback leave a per-op SHORT_obs residue that
    ///         ACCUMULATES across episodes? Cancel is one-shot per
    ///         stream, so each episode uses a FRESH stream (the
    ///         legitimate recovery path: cancel + re-link). Three
    ///         sequential in-bundle-cancel episodes must all settle
    ///         with SHORT_obs staying inside [-delta, delta]; the
    ///         per-episode residue is logged. Compare S3's pause
    ///         loop: -446 gwei/episode, ~2,240 episodes to -delta.
    function test_D2C_loop_threeCancelEpisodes_noResidueAccumulation() public {
        int256 shortBefore = paymaster.shortObserved();
        for (uint256 i = 0; i < 3; i++) {
            // Fresh stream for this episode (current link is
            // cancelled after episode 0).
            if (i > 0) {
                vm.prank(address(ownerAccount));
                bytes32 sid = stream2.createStream(
                    policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
                );
                vm.prank(address(ownerAccount));
                stream2.setSpender(address(paymaster), true);
                paymaster.setStream(policyId, address(ownerAccount), sid);
                vm.warp(block.timestamp + 100);
                stream2.checkpointStream(sid);
            }
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation memory op1 = _cancelTriggerOp(nonce0, 1 gwei);
            // The cancel trigger targets streamId2 — re-point it at
            // the current link for episodes > 0.
            if (i > 0) {
                bytes32 cur = paymaster.streamOf(policyId, address(ownerAccount));
                bytes memory cancelCall = _execCalldata(
                    address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, cur)
                );
                op1 = _buildPlainOp(address(ownerAccount), nonce0, cancelCall, 300_000, 1 gwei);
            }
            PackedUserOperation memory op2 =
                _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
            bytes32 hash2 = _userOpHash(op2);
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](2);
            ops[0] = op1;
            ops[1] = op2;
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            assertTrue(successes[1], "episode victim must succeed");
            assertEq(nSpend, 1, "SpendSettled must fire");
            assertEq(nPostOpReason, 0, "no PostOpRevertReason");
            assertTrue(paymaster.settled(hash2), "settled mark must be true");
            assertEq(_deposit(), depBefore - costs[1], "deposit delta equals the charge");
            assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
            assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "one cancel-fallback event");
            emit log_named_int("D2C-loop SHORT_obs after episode (wei)", paymaster.shortObserved());
        }
        int256 shortAfter = paymaster.shortObserved();
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band after 3 cancel episodes");
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band after 3 cancel episodes");
        emit log_named_int("D2C-loop SHORT_obs delta over 3 episodes (wei)", shortAfter - shortBefore);
    }
}
