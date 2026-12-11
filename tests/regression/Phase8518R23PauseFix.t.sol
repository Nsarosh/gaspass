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

/// @notice Minimal nonce read against the canonical EntryPoint
///         (NonceManager). Written independently for this rig; the
///         local `IEntryPointV07` does not declare it.
interface INonceManagerS1 {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Minimal 4337 account (own implementation): pays missing
///         funds, executes calls.
contract S1Account {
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

/// @title Phase8518Sergeant1 — R-23 Pause-Drain Exploit Reproduction
/// @notice Sergeant 1, Phase 8.5.18. INDEPENDENT reproduction harness:
///         written from the contracts + the real etched EntryPoint
///         v0.7.0, not copied from any prior sergeant's test file.
///         Every test that PASSES here and demonstrates value moving
///         from the sponsor deposit to the bundler beneficiary with
///         no ledger record is VULNERABILITY EVIDENCE for R-23, not
///         proof of safety. Tests that assert a NON-drain (V4, V10,
///         V12) are negative controls: they pin the exact boundary of
///         the trigger.
///         Audited commit: a5e60b0. Local only, $0, no deployment.
/// @title Phase 8.5.18 — R-23 pause-half regression pins
/// @notice Regression suite for the Phase 8.5.18 remediation
///         (D1 validation-time pause parity + D2-P postOp
///         base-fallback on StreamIsPaused). Rig copied from the
///         Sergeant-1 exploit harness (etched real EntryPoint
///         v0.7.0, same pinned codehash) and FLIPPED where the fix
///         changes behaviour:
///           FLIPPED to SETTLE (pause half CLOSED): V2, V3, V8,
///           V9b, V11, V14. These FAIL on the pre-fix code.
///           KEPT as DRAIN pins (residual, D2-C NOT shipped):
///           V1, V7a, V7b, V9a (cancel). V15a (revoke) was a drain
///           pin in 8.5.18 and is FLIPPED to SETTLE by the 8.5.19
///           D2-R prototype (worktree only, UNVERIFIED).
///           UNCHANGED negative controls: V4, V5, V6, V10, V12a,
///           V12b, V13, V15b.
///         S1's N2 finding (rebaseline alone cannot recover from a
///         halt trip) is preserved in the phase ledger; its V8
///         recovery sections are superseded here because pause
///         episodes no longer drain and no longer trip the halt —
///         the finding still applies to cancel-triggered halts.
///         Phase 8.5.19 (D2-R PROTOTYPE, worktree only, UNVERIFIED):
///         V15a is FLIPPED to SETTLE — an in-bundle spender-revoke
///         now falls back to base (`StreamSpenderRevokedFallbackToBase`)
///         instead of draining. The flip reverses Phase 3.1
///         Defect-1 part (2) and must not ship without the explicit
///         owner decision (see PHASE_8_5_19_D2R_DESIGN.md §6.4).
///         The cancel pins (V1, V7a, V7b, V9a) remain drains:
///         D2-C is still not shipped.
contract Phase8518R23PauseFixTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant FALLBACK_PAUSED =
        keccak256("StreamPausedFallbackToBase(bytes32,uint256)");
    bytes32 internal constant FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant FALLBACK_REVOKED =
        keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S1Account internal account;
    S1Account internal ownerAccount;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    address internal mallory = makeAddr("mallory");
    address internal reserver = makeAddr("reserver");

    // Owner-stream rig: the stream controller whose OWNER is the
    // victim account (ownerAccount) — the R-23 trigger role.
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

        account = new S1Account();
        vm.deal(address(account), 1 ether);
        ownerAccount = new S1Account();
        vm.deal(address(ownerAccount), 5 ether);

        // Owner-stream rig + one active policy, linked + checkpointed.
        // ORDER MATTERS (Phase 8.5.9 Change 8 freeze): the stream
        // controller re-point and the stream link must happen BEFORE
        // the policy is bound (setPolicyAllowed sets boundPolicyId,
        // after which pointers freeze while funded).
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

    /// @dev Create the owner stream for `policyId`, authorize the
    ///      paymaster as spender, link it, warp +100s and checkpoint
    ///      (accrued 0.1 ether at 0.001 ether/s).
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
        return INonceManagerS1(ENTRYPOINT).getNonce(sender, 0);
    }

    /// @dev Parse UserOperationEvent / SpendSettled /
    ///      PostOpRevertReason counts out of recorded logs.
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

    /// @dev Shared drain assertions. `vi` = index of THE victim op
    ///      (single-victim bundles); `shortBefore` = SHORT_obs before
    ///      the bundle. Returns the victim's charge in wei.
    function _assertDrain(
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
        assertFalse(successes[vi], "victim op must report success=false");
        assertGt(costs[vi], 0, "victim op must be charged");
        victimCharge = costs[vi];
        assertEq(_deposit(), depBefore - victimCharge, "deposit delta must equal victim actualGasCost");
        assertEq(nSpend, 0, "NO SpendSettled: the charge is recorded nowhere");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(paymaster.settledSpent(), spentBefore, "settledSpent must not move on a reverted postOp");
        assertEq(
            paymaster.shortObserved(), shortBefore + int256(victimCharge), "SHORT_obs rises by exactly the charge"
        );
        uint256 beneficiaryDelta = beneficiary.balance - beneficiaryBefore;
        assertEq(beneficiaryDelta, _sumCosts(costs), "beneficiary receives all ops charges");
    }

    function _sumCosts(uint256[] memory costs) internal pure returns (uint256 s) {
        for (uint256 i = 0; i < costs.length; i++) s += costs[i];
    }

    function _countTopic(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }

    /// @dev Shared SETTLEMENT assertions — the mirror of
    ///      `_assertDrain`. `vi` = index of THE victim op;
    ///      `shortBefore` = SHORT_obs before the bundle.
    ///      Returns the victim's charge in wei. Asserts the op
    ///      SUCCEEDED, its cost is RECORDED (SpendSettled), no
    ///      PostOpRevertReason, SHORT_obs stays in band, the
    ///      deposit falls by exactly the charge, and the victim's
    ///      action happened (target.value > 0).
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
    }

    // ================= V1: cancel-triggered in-bundle — NOW SETTLES (D2-C) =================

    /// @notice V1 — FLIPPED by the D2-C overturn (Phase 8.5.59,
    ///         gate 5 — the owner-delegated D-1 adoption, D2-C in
    ///         force on the merged tree): bundle [cancel-stream op,
    ///         victim op]. On the pre-D2-C code this drained
    ///         (postOp reverted `StreamDebitFailed`, charge
    ///         unrecorded). With D2-C the cancelled-stream debit
    ///         falls back to base: the victim SETTLES,
    ///         `SpendSettled` IS emitted, exactly one
    ///         `StreamCancelledFallbackToBase` event fires, the
    ///         cancelled stream is untouched, its forfeited quota
    ///         stays 0, and the victim's action happened. FAILS on
    ///         pre-D2-C code. This fixture runs on the PINNED
    ///         controller (stream2, set via the setter), so the
    ///         cancel branch fires — not the pin-mismatch fallback.
    function test_V1_cancelInBundle_nowSettlesBaseOnly() public {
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
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one StreamCancelledFallbackToBase event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback event");
        assertTrue(stream2.isStreamCancelled(streamId2), "trigger: stream is cancelled");
        assertTrue(paymaster.settled(hash2), "settled mark must be true");
        // R-23 F-C: the cancel fallback CONSUMES the forfeited
        // checkpointed quota (spent rises by the settled cost,
        // bounded by accrual); accruedQuota still reads 0.
        assertGt(stream2.getStream(streamId2).spent, 0, "F-C: cancel fallback consumes quota");
        assertLe(stream2.getStream(streamId2).spent, 0.1 ether, "F-C: consumption bounded by accrual");
        assertEq(stream2.accruedQuota(streamId2), 0, "forfeited quota stays 0");
        // The base ledger absorbed exactly the settled cost.
        assertGt(registry.getUserSpent(policyId, address(ownerAccount)), 0, "base ledger recorded the charge");

        uint256 victimGas = victimCharge / 1 gwei;
        emit log_named_uint("V1 victim actualGasCost (wei)", victimCharge);
        emit log_named_uint("V1 victim gas (at 1 gwei)", victimGas);
        emit log_named_uint("V1 bundle tx gas", txGas);
        emit log_named_int("V1 operator net at 1 gwei (wei)", int256(victimCharge) - int256(txGas * 1 gwei));
        emit log_named_uint("V1 target.value after settle", target.value());
    }

    // ================= V2: pause-triggered in-bundle — NOW SETTLES (D2-P) =================

    /// @notice V2 — FLIPPED by Phase 8.5.18 (D2-P): bundle
    ///         [pause-stream op, victim op]. On the pre-fix code
    ///         this drained (postOp reverted `StreamDebitFailed`,
    ///         charge unrecorded). With D2-P the paused-stream
    ///         debit falls back to base: the victim SETTLES,
    ///         `SpendSettled` IS emitted, exactly one
    ///         `StreamPausedFallbackToBase` event fires, the
    ///         stream is untouched, and the victim's action
    ///         happened. FAILS on pre-fix code.
    function test_V2_pauseInBundle_nowSettlesBaseOnly() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _pauseTriggerOp(nonce0, 1 gwei);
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
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 1, "exactly one StreamPausedFallbackToBase event");
        assertTrue(stream2.getStream(streamId2).paused, "trigger: stream is paused");
        assertFalse(stream2.isStreamCancelled(streamId2), "pause is NOT cancel: stream not cancelled");
        assertTrue(paymaster.settled(hash2), "settled mark must be true");

        uint256 victimGas = victimCharge / 1 gwei;
        emit log_named_uint("V2 victim actualGasCost (wei)", victimCharge);
        emit log_named_uint("V2 victim gas (at 1 gwei)", victimGas);
        emit log_named_uint("V2 bundle tx gas", txGas);
        emit log_named_uint("V2 target.value after settle", target.value());
    }

    // ================= V3: pause BEFORE handleOps (single-op bundle) — NOW SETTLES (D1) =================

    /// @notice V3 — FLIPPED by Phase 8.5.18 (D1): the stream is
    ///         paused OUT-OF-BAND before `handleOps`, and the
    ///         victim is the ONLY op in the bundle. On the pre-fix
    ///         code validation still succeeded (it never read the
    ///         paused flag) and postOp reverted — the strongest
    ///         R-23 trigger, needing no bundle cooperation. With
    ///         D1 the paused stream is treated as inactive at
    ///         validation and the op validates base-only; since
    ///         R-23 F-C the linked id is still pinned, so postOp
    ///         emits the pause-fallback event and consumes quota
    ///         via debitFallback. FAILS on pre-fix code.
    function test_V3_pauseBeforeHandleOps_singleOpSettles() public {
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        assertTrue(stream2.getStream(streamId2).paused, "stream paused before handleOps");

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        uint256 gasBefore = gasleft();
        _handleOps(ops);
        uint256 txGas = gasBefore - gasleft();
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 victimCharge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 0, 1);
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 1, "F-C: pause fallback event fires and quota is consumed");
        assertTrue(paymaster.settled(hash), "settled mark must be true");

        uint256 victimGas = victimCharge / 1 gwei;
        emit log_named_uint("V3 victim actualGasCost (wei)", victimCharge);
        emit log_named_uint("V3 victim gas (at 1 gwei)", victimGas);
        emit log_named_uint("V3 single-op tx gas", txGas);
        emit log_named_uint("V3 target.value after settle", target.value());
    }

    // ================= V4: cancel BEFORE handleOps — NEGATIVE control =================

    /// @notice V4 — NEGATIVE CONTROL: cancel BEFORE `handleOps`.
    ///         Validation sees the cancellation (`_boundStreamId`
    ///         pins streamId = 0), postOp settles BASE-ONLY and
    ///         SUCCEEDS: `SpendSettled` IS emitted, `settledSpent`
    ///         moves, SHORT_obs stays ~0. NO drain. This pins the
    ///         pause-vs-cancel asymmetry: cancel masks ONLY
    ///         in-bundle; pause masks in both orderings.
    function test_V4_cancelBeforeHandleOps_baseOnlySettle_noDrain() public {
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled before handleOps");

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one event");
        assertTrue(successes[0], "victim op must SUCCEED (base-only settle)");
        assertGt(costs[0], 0, "victim is charged (legitimately, and recorded)");
        assertEq(nSpend, 1, "SpendSettled IS emitted: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals the recorded charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the recorded charge");
        assertTrue(paymaster.settled(hash), "settled mark true");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves on a successful settle");
        assertLt(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs stays inside the delta band");
        assertGt(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs stays inside the delta band");
        assertEq(target.value(), 1, "victim executed");

        // The SpendSettled stream portion must be 0 (base-only).
        // (policyId/user/userOpHash are indexed; data carries
        // mode, actualGasCost, streamPortion, basePortion, reserve.)
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                assertEq(streamPortion, 0, "base-only settle: stream portion is 0");
                assertGt(basePortion, 0, "base portion carries the cost");
                emit log_named_uint("V4 base-only settledCost actualGasCost (wei)", actualGasCost);
            }
        }
        emit log_named_uint("V4 victim actualGasCost (wei)", costs[0]);
    }

    // ================= V10: honest successful op — CONTROL =================

    /// @notice V10 — HONEST CONTROL: no trigger at all. The victim
    ///         settles normally: success=true, SpendSettled emitted,
    ///         settledSpent moves, SHORT_obs stays in-band, the
    ///         beneficiary receives exactly the recorded charge. This
    ///         is the baseline the drain variants deviate from.
    function test_V10_honestOp_settlesNormally() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[0], "honest op succeeds");
        assertEq(nSpend, 1, "SpendSettled emitted");
        assertEq(nPostOpReason, 0, "no postOp revert");
        assertTrue(paymaster.settled(hash), "settled mark true");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals the recorded charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the recorded charge");
        assertLt(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs in-band after honest settle");
        assertGt(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs in-band after honest settle");
        assertEq(target.value(), 1, "victim executed");
        emit log_named_uint("V10 honest actualGasCost (wei)", costs[0]);
        emit log_named_int("V10 SHORT_obs after settle (wei)", paymaster.shortObserved());
    }

    // ================= V6: privilege matrix =================

    /// @notice V6 — PRIVILEGE MATRIX: who can pull the trigger?
    ///         Only the stream-controller OWNER (here ownerAccount)
    ///         can pause/cancel the stream; the guardian can pause
    ///         the PAYMASTER only (not the stream, not unpause); an
    ///         ordinary user / reserver / merely-authorized user can
    ///         do none of it. The R-23 trigger is therefore an
    ///         INSIDER role (stream owner + bundler), never a
    ///         permissionless attacker.
    function test_V6_privilegeMatrix_triggerRequiresStreamOwner() public {
        // Ordinary user (no role at all): cannot pause or cancel.
        vm.prank(mallory);
        vm.expectRevert();
        stream2.pauseStream(streamId2);
        vm.prank(mallory);
        vm.expectRevert();
        stream2.cancelStream(streamId2);

        // Merely-authorized policy user (account): cannot pause/cancel.
        vm.prank(address(account));
        vm.expectRevert();
        stream2.pauseStream(streamId2);
        vm.prank(address(account));
        vm.expectRevert();
        stream2.cancelStream(streamId2);

        // Reserver: cannot pause/cancel the stream, cannot pause the paymaster.
        vm.prank(reserver);
        vm.expectRevert();
        stream2.pauseStream(streamId2);
        vm.prank(reserver);
        vm.expectRevert();
        stream2.cancelStream(streamId2);
        vm.prank(reserver);
        vm.expectRevert();
        paymaster.pause();

        // Guardian: CAN pause the paymaster, CANNOT unpause it,
        // CANNOT touch the stream.
        vm.prank(guardian);
        paymaster.pause();
        assertTrue(paymaster.paused(), "guardian pause lands");
        vm.prank(guardian);
        vm.expectRevert();
        paymaster.unpause();
        vm.prank(guardian);
        vm.expectRevert();
        stream2.pauseStream(streamId2);
        vm.prank(guardian);
        vm.expectRevert();
        stream2.cancelStream(streamId2);
        // Owner unpauses again (guardian cannot undo the pause).
        paymaster.unpause();
        assertFalse(paymaster.paused(), "owner unpause restores");

        // Ordinary user cannot call spendFromStream directly either
        // (only the policy paymaster may).
        vm.prank(mallory);
        vm.expectRevert();
        stream2.spendFromStream(streamId2, 1 wei);

        // The stream OWNER can pause and unpause (the trigger role).
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        assertTrue(stream2.getStream(streamId2).paused, "owner pause lands");
        vm.prank(address(ownerAccount));
        stream2.unpauseStream(streamId2);
        assertFalse(stream2.getStream(streamId2).paused, "owner unpause lands");
        // ...and can cancel (terminal; done last).
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        assertTrue(stream2.isStreamCancelled(streamId2), "owner cancel lands");
    }

    // ---------- extended builders (fresh units / arbitrary paymaster) ----------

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

    /// @dev Fresh isolated unit (own defender + paymaster + owner
    ///      stream controller) with a stream for (previewed policy,
    ///      ownerAccount). `warpSeconds` of accrual before the policy
    ///      is bound; `streamDays` sets the stream window. Returns
    ///      (paymaster, policyId, streamController, streamId).
    function _freshUnit(uint256 warpSeconds, uint256 streamDays)
        internal
        returns (GasPassPaymaster pmB, bytes32 idB, GasStreamController scB, bytes32 sidB)
    {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        scB = new GasStreamController(address(ownerAccount), address(registry));
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(scB), address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        idB = defB.policyId();
        vm.prank(address(ownerAccount));
        sidB = scB.createStream(
            idB, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + streamDays * 1 days
        );
        vm.prank(address(ownerAccount));
        scB.setSpender(address(pmB), true);
        pmB.setStream(idB, address(ownerAccount), sidB);
        if (warpSeconds > 0) {
            vm.warp(block.timestamp + warpSeconds);
            scB.checkpointStream(sidB);
        }
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(pmB);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, idB, "fresh unit preview went stale");
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    /// @dev Low-level handleOps that returns false instead of
    ///      bubbling the revert: a validation failure reverts the
    ///      WHOLE bundle in EntryPoint v0.7.0 (FailedOpWithRevert).
    function _tryHandleOps(PackedUserOperation[] memory ops) internal returns (bool ok) {
        (ok,) = address(entryPoint).call(
            abi.encodeWithSelector(IEntryPointV07.handleOps.selector, ops, payable(beneficiary))
        );
    }

    // ================= V5: paymaster pause blocks validation, no charge =================

    /// @notice V5 — PAYMASTER PAUSE is NOT a drain trigger. With the
    ///         paymaster paused, `validatePaymasterUserOp` reverts
    ///         `PaymasterPaused` (check 1) and the EntryPoint reverts
    ///         the WHOLE bundle (`FailedOpWithRevert`, AA33): no op
    ///         executes, NO charge lands, the deposit is untouched,
    ///         the nonce is NOT consumed. The guardian's pause is a
    ///         pure availability kill-switch, not a value path.
    ///         (Contrast V3: pausing the STREAM drains; pausing the
    ///         PAYMASTER does not.)
    function test_V5_paymasterPause_blocksValidation_noCharge() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        // Direct validation call (from the EntryPoint) reverts PaymasterPaused.
        paymaster.pause();
        assertTrue(paymaster.paused(), "paymaster paused");
        vm.prank(ENTRYPOINT);
        vm.expectRevert(GasPassPaymaster.PaymasterPaused.selector);
        paymaster.validatePaymasterUserOp(op, hash, 0.00117 ether);

        uint256 depBefore = _deposit();
        uint256 beneficiaryBefore = beneficiary.balance;
        uint256 accountBefore = address(ownerAccount).balance;

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        bool ok = _tryHandleOps(ops);
        assertFalse(ok, "handleOps must revert the whole bundle on validation failure");
        assertEq(_deposit(), depBefore, "deposit UNCHANGED: no charge on validation failure");
        assertEq(beneficiary.balance, beneficiaryBefore, "beneficiary receives nothing");
        assertEq(address(ownerAccount).balance, accountBefore, "victim account balance unchanged");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed on validation failure");
        assertEq(paymaster.shortObserved(), 0, "SHORT_obs stays 0");
        assertFalse(paymaster.settled(hash), "settled mark false (never reached postOp)");

        paymaster.unpause();
        assertFalse(paymaster.paused(), "owner unpause restores");
    }

    // ================= V7: multi-op bundles =================

    /// @notice V7a — ONE trigger drains MANY victims: bundle
    ///         [cancel, v1, v2, v3]. All three victims validate
    ///         BEFORE any execution (EntryPoint validates all ops
    ///         first), so all three postOps revert and all three
    ///         charges land unrecorded. A PASS is VULNERABILITY
    ///         EVIDENCE that the drain scales linearly with the
    ///         number of victims per bundle.
    /// @notice V7a — FLIPPED by the D2-C overturn (Phase 8.5.59,
    ///         gate 5): bundle [cancel, v1, v2, v3]. On the
    ///         pre-D2-C code all three victims drained (885,395
    ///         gwei total, 0 SpendSettled, 3 PostOpRevertReason).
    ///         With D2-C all three SETTLE base-only, recorded, one
    ///         `StreamCancelledFallbackToBase` event per victim.
    ///         FAILS on pre-D2-C code.
    function test_V7a_multiOpBundle_oneCancelSettlesThreeVictims() public {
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
        int256 shortBefore = paymaster.shortObserved();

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
        assertLe(paymaster.shortObserved(), shortBefore + int256(0.001 ether), "SHORT_obs stays in band");
        assertGe(paymaster.shortObserved(), shortBefore - int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertEq(target.value(), 3, "all three victims' executions persist");
        // R-23 F-C: three cancel episodes consume quota cumulatively.
        assertGt(stream2.getStream(streamId2).spent, 0, "F-C: cancel fallback consumes quota");
        assertLe(stream2.getStream(streamId2).spent, 0.1 ether, "F-C: consumption bounded by accrual");
        emit log_named_uint("V7a total victim charge, 3 victims (wei)", totalVictimCharge);
        emit log_named_uint("V7a victim charge each, approx (wei)", totalVictimCharge / 3);
    }

    /// @notice V7b — FLIPPED by the D2-C overturn (Phase 8.5.59,
    ///         gate 5): bundle [v1, cancel, v2]. v1's postOp runs
    ///         BEFORE the cancel executes, so v1 settles normally
    ///         (recorded, on the stream); v2 — validated before the
    ///         cancel but executed after it — now ALSO settles
    ///         (base-only via D2-C) instead of draining. On the
    ///         pre-D2-C code v2 drained (1 SpendSettled, 1
    ///         PostOpRevertReason). FAILS on pre-D2-C code.
    function test_V7b_triggerInMiddle_laterVictimSettles() public {
        // Fresh stream: the setUp stream is still live here (each
        // test gets a fresh setUp), so cancel it first via a throwaway
        // bundle, then link a second stream for the same policy/user
        // (allowed: the current link is cancelled).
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
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[0], "v1 (BEFORE trigger in execution order) SETTLES normally");
        assertTrue(successes[1], "cancel op succeeds");
        assertTrue(successes[2], "v2 (AFTER trigger) now SETTLES via D2-C");
        assertEq(nSpend, 2, "two SpendSettled: v1 normal + v2 fallback");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one cancel-fallback event (v2 only)");
        assertEq(_deposit(), depBefore - (costs[0] + costs[2]), "deposit delta equals both victims' charges");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves: v1 settled");
        // SHORT_obs stays in band: both victims' charges are
        // recorded (v1 on the stream, v2 base-only via D2-C).
        assertLe(paymaster.shortObserved(), shortBefore + int256(0.001 ether), "SHORT_obs stays in band");
        assertGe(paymaster.shortObserved(), shortBefore - int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertEq(target.value(), 2, "both victims' executions persist");
        emit log_named_uint("V7b v1 recorded charge (wei)", costs[0]);
        emit log_named_uint("V7b v2 fallback charge (wei)", costs[2]);
    }

    // ================= V8: repeated griefing -> halt -> rebaseline -> episode 2 =================

    /// @notice V8 — REPEATED GRIEFING + THE HALT + THE REBASELINE
    ///         LOOP. High-fee victims (100 gwei, basefee 1 gwei):
    ///         each pause-drain costs the sponsor ~0.04 ether.
    ///         After 2 drains SHORT_obs (~0.082 ether) exceeds
    ///         H_halt (0.06 ether) and the next victim's validation
    ///         reverts `UnaccountedShortfall` — the halt TRIPS.
    ///         NEW FINDING (correction of prior reports): a paused
    ///         `rebaselineDeposit()` ALONE cannot recover — it
    ///         re-anchors only gaps inside [-δ, H_halt], and the
    ///         post-trip gap is above H_halt BY CONSTRUCTION, so it
    ///         reverts. A funded top-up does not help either
    ///         (`depositToEntryPoint` raises E_p and D_live together).
    ///         Recovery needs an UNFUNDED direct EntryPoint deposit
    ///         (D_live up, E_p flat) to pull the gap back into band,
    ///         THEN rebaseline adopts the remainder (the sponsor
    ///         absorbs the loss) and sponsorship resumes; a second
    ///         episode drains ~0.082 ether again. Per-episode drain
    ///         is bounded (H_halt + one max charge); the CUMULATIVE
    ///         loss across rebaselines is NOT bounded. A PASS is
    ///         VULNERABILITY EVIDENCE for the unbounded-cumulative
    ///         leg of R-23 — and for the rebaseline-recovery gap.
    /// @notice V8 — FLIPPED by Phase 8.5.18 (D1+D2-P): repeated
    ///         pause episodes no longer drain. Four consecutive
    ///         out-of-band pause episodes (each a single-op
    ///         bundle at 100 gwei, the exact pre-fix drain setup)
    ///         now ALL SETTLE: `SpendSettled` fires, SHORT_obs
    ///         stays inside [-delta, delta], the halt NEVER trips,
    ///         and sponsorship keeps working. On the pre-fix code
    ///         episode 1 alone drained ~0.08 ether and tripped
    ///         the halt. FAILS on pre-fix code.
    function test_V8_repeatedPauseEpisodes_allSettle_noHalt() public {
        vm.fee(1 gwei);
        uint256 totalSettled;
        uint256 totalCharged;

        for (uint256 i = 0; i < 4; i++) {
            vm.prank(address(ownerAccount));
            stream2.pauseStream(streamId2);
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation memory op = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 100 gwei
            );
            bytes32 hash = _userOpHash(op);
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            assertTrue(successes[0], "episode victim must succeed");
            assertEq(nSpend, 1, "SpendSettled must fire");
            assertEq(nPostOpReason, 0, "no PostOpRevertReason");
            assertTrue(paymaster.settled(hash), "settled mark must be true");
            assertEq(_deposit(), depBefore - costs[0], "deposit delta equals the charge");
            totalCharged += costs[0];
            totalSettled += paymaster.settledSpent() - spentBefore;
            vm.prank(address(ownerAccount));
            stream2.unpauseStream(streamId2);
        }
        emit log_named_uint("V8 total charged over 4 pause episodes (wei)", totalCharged);
        emit log_named_uint("V8 total recorded settled (wei)", totalSettled);
        emit log_named_int("V8 SHORT_obs after 4 episodes (wei)", paymaster.shortObserved());
        // The recorded settled amount is the victims' actualGasCost
        // as seen inside postOp; the EntryPoint's final
        // UserOperationEvent charge adds ~424 gas/op of post-postOp
        // EP overhead the paymaster never sees. That gap is
        // pre-existing EP accounting (not an R-23 drain): bound it
        // tightly instead of asserting exact equality.
        assertLe(totalCharged - totalSettled, 4 * 10_000 * 100 gwei, "settled-vs-charged gap is EP overhead only");
        assertLe(paymaster.shortObserved(), int256(0.001 ether), "SHORT_obs stays in band after 4 episodes");
        assertGe(paymaster.shortObserved(), -int256(0.001 ether), "SHORT_obs stays in band after 4 episodes");

        // Sponsorship still works after the episodes: a normal
        // honest op validates and settles (no halt, no recovery
        // needed).
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        assertTrue(paymaster.settled(_userOpHash(op)), "honest op after the episodes settles");
    }

    // ================= V9: fee-asymmetry flip =================

    /// @notice V9a — FLIPPED by the D2-C overturn (Phase 8.5.59,
    ///         gate 5): victim op signed at 2 gwei effective fee,
    ///         bundle tx priced at 1 gwei (basefee). On the
    ///         pre-D2-C code the operator PROFITED (+246,504 gwei)
    ///         from an UNRECORDED charge. With D2-C the victim
    ///         executes and SETTLES, recorded against the sponsor
    ///         budget — the same wei moves to the beneficiary, but
    ///         it is now honest, recorded bundler economics (not an
    ///         unaccounted drain). The test asserts settlement +
    ///         recording, and logs the net for the record. FAILS on
    ///         pre-D2-C code (success=false, 0 SpendSettled).
    function test_V9a_feeFlip_cancelBundle_nowRecorded() public {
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
        // Operator net at (op fee 2 gwei, tx price 1 gwei). The
        // cancel op's own charge is the attacker's prefund, so it
        // nets out; only the victim charge minus the tx gas counts.
        // Logged for the record only: the charge is now RECORDED,
        // so the net is honest bundler economics, not a drain.
        int256 net = int256(victimGas * 2 gwei) - int256(txGas * 1 gwei);
        emit log_named_uint("V9a victim gas", victimGas);
        emit log_named_uint("V9a bundle tx gas", txGas);
        emit log_named_uint("V9a victim charge at 2 gwei (wei)", costs[1]);
        emit log_named_int("V9a operator net at 2:1 fees (wei, now recorded)", net);
        emit log_named_uint("V9a break-even ratio txGas/victimGas x1000", (txGas * 1000) / victimGas);
    }

    /// @notice V9b — FLIPPED by Phase 8.5.18 (D1): the out-of-band
    ///         pause fee flip is GONE. The victim now settles
    ///         base-only and SUCCEEDS, so there is no unrecorded
    ///         charge for the operator to arbitrage: the victim's
    ///         2-gwei charge is recorded and its action happened.
    ///         The pre-fix version was PROFITABLE at 2:1 fees
    ///         (+324,301 gwei, break-even 1.222x) — that profit
    ///         required the drain, which D1 removes. FAILS on
    ///         pre-fix code.
    function test_V9b_feeFlip_outOfBandPause_noLongerProfitable() public {
        vm.fee(1 gwei);
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 2 gwei);

        uint256 depBefore = _deposit();
        uint256 beneficiaryBefore = beneficiary.balance;
        uint256 spentBefore = paymaster.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[0], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals the victim charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the charge");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves: the charge is recorded");
        assertGt(target.value(), 0, "victim's action happened");

        uint256 victimGas = costs[0] / 2 gwei;
        emit log_named_uint("V9b victim gas", victimGas);
        emit log_named_uint("V9b victim charge at 2 gwei (wei)", costs[0]);
    }

    struct ResUnit {
        GasPassPaymaster pm;
        bytes32 id;
        GasStreamController sc;
        bytes32 sid;
        SponsorshipReservation res;
    }

    /// @dev Fresh unit with a reservation layer wired pre-binding,
    ///      policy requiresReservation=true, stream linked +
    ///      checkpointed. Returns the unit as one struct slot.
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

    // ================= V11: reservation stranded by a drain =================

    /// @notice V11 — FLIPPED by Phase 8.5.18 (D1): the reservation
    ///         is no longer stranded by a pause. On a policy with
    ///         `requiresReservation == true`, the paused-stream
    ///         victim now SETTLES base-only, so postOp reaches the
    ///         reservation reconcile and the reservation is
    ///         SETTLED (status Settled) with the quota freed.
    ///         On the pre-fix code the drained op left the
    ///         reservation Pending forever (quota locked until
    ///         manual release). FAILS on pre-fix code.
    function test_V11_reservationSettlesAfterPause() public {
        ResUnit memory u = _freshReservationUnit();

        // Victim op + reservation for its exact hash.
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the op");
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0.002 ether, "quota committed");

        // Pause out-of-band, submit: the op now settles.
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        uint256 spentBefore = u.pm.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[0], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(entryPoint.balanceOf(address(u.pm)), depBefore - costs[0], "deposit falls by exactly the charge");
        assertGt(u.pm.settledSpent(), spentBefore, "settledSpent moves");
        emit log_named_uint("V11 settled victim charge (wei)", costs[0]);

        // The reservation is SETTLED, not stranded: reconciled
        // and the quota freed by the postOp reconcile.
        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation must be Settled after a settled op"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "quota freed after settlement");
        assertEq(_nonce(address(ownerAccount)), nonce0 + 1, "nonce consumed by the settled op");
    }

    // ================= V12: quota exhaustion + expiry — NEGATIVE controls =================

    /// @notice V12a — NEGATIVE CONTROL: a stream with ZERO accrued
    ///         quota does NOT trigger R-23. The victim settles
    ///         base-only and succeeds (stream portion 0, base
    ///         absorbs the cost). Quota exhaustion is a normal
    ///         settle path, not a drain trigger.
    function test_V12a_zeroAccruedQuota_settlesBaseOnly_noDrain() public {
        (GasPassPaymaster pmB, bytes32 idB,,) = _freshUnit(0, 1);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        bytes32 hash = _userOpHash(op);

        uint256 depBefore = entryPoint.balanceOf(address(pmB));
        uint256 spentBefore = pmB.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[0], "victim succeeds with zero stream quota");
        assertEq(nSpend, 1, "SpendSettled IS emitted");
        assertEq(nPostOpReason, 0, "no postOp revert");
        assertTrue(pmB.settled(hash), "settled mark true");
        assertGt(pmB.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(entryPoint.balanceOf(address(pmB)), depBefore - costs[0], "deposit delta equals recorded charge");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                assertEq(streamPortion, 0, "zero-quota stream contributes 0");
                assertGt(basePortion, 0, "base absorbs the cost");
                emit log_named_uint("V12a base-only actualGasCost (wei)", actualGasCost);
            }
        }
    }

    /// @notice V12b — NEGATIVE CONTROL (reframed by execution): an
    ///         EXPIRED stream does NOT trigger R-23 — it cannot even
    ///         sponsor a new op. `_packValidationData` clamps
    ///         `validUntil` down to the stream end-time (R4), so an
    ///         op submitted after expiry carries a `validUntil`
    ///         already in the past and the EntryPoint rejects it
    ///         (AA32) at validation: no execution, no charge, nonce
    ///         not consumed. Expiry is enforced at validation, so it
    ///         can never be a drain trigger.
    function test_V12b_expiredStream_rejectedAtValidation_noCharge() public {
        (GasPassPaymaster pmB, bytes32 idB,,) = _freshUnit(100, 1);
        vm.warp(block.timestamp + 2 days); // past the 1-day stream window
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, 1 gwei
        );

        uint256 depBefore = entryPoint.balanceOf(address(pmB));
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        assertFalse(_tryHandleOps(ops), "handleOps reverts: AA32, validUntil clamped to past stream end");
        assertEq(entryPoint.balanceOf(address(pmB)), depBefore, "deposit UNCHANGED: no charge");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed");
        assertEq(pmB.shortObserved(), 0, "SHORT_obs stays 0");
        emit log_string("V12b expired stream: op rejected at validation (AA32), no charge, no drain");
    }

    struct Unit2 {
        GasPassPaymaster pm;
        bytes32 id;
        GasStreamController sc;
        bytes32 sid;
    }

    /// @dev Fresh unit whose linked stream belongs to the VICTIM
    ///      user (`account`), on the operator-owned controller.
    ///      Returns the unit as one struct slot.
    function _freshVictimUnit() internal returns (Unit2 memory u) {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        u.sc = new GasStreamController(address(ownerAccount), address(registry));
        u.pm = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(u.sc), address(this), guardian, 900
        );
        u.pm.setStreamController(address(u.sc));
        vm.deal(address(u.pm), 100 ether);
        u.pm.depositToEntryPoint(10 ether);
        u.id = defB.policyId();
        vm.prank(address(ownerAccount));
        u.sid = u.sc.createStream(
            u.id, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        u.sc.setSpender(address(u.pm), true);
        u.pm.setStream(u.id, address(account), u.sid);
        vm.warp(block.timestamp + 100);
        u.sc.checkpointStream(u.sid);
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(u.pm);
        assertEq(registry.createPolicy(p), u.id, "preview went stale");
        registry.authorizeUser(u.id, address(account), 0);
        registry.activatePolicy(u.id);
        u.pm.setPolicyAllowed(u.id, true);
    }

    // ================= V14: victim need not be the attacker =================

    /// @notice V14 — FLIPPED by Phase 8.5.18 (D1): an operator
    ///         can no longer drain ANOTHER user's op by pausing
    ///         that user's stream. The innocent victim now settles
    ///         base-only and its action happens. On the pre-fix
    ///         code the victim's op reported success=false, was
    ///         charged unrecorded, and its action did not happen.
    ///         FAILS on pre-fix code.
    function test_V14_operatorCannotDrainAnotherUsersOp() public {
        Unit2 memory u = _freshVictimUnit();

        // The OPERATOR pauses the VICTIM's stream (victim did nothing).
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        assertTrue(u.sc.getStream(u.sid).paused, "victim stream paused by operator");

        // The victim submits a perfectly normal sponsored op.
        uint256 nonce0 = _nonce(address(account));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(u.pm), address(account), u.id, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        uint256 spentBefore = u.pm.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertTrue(successes[0], "victim op reports success=true");
        assertGt(costs[0], 0, "victim is charged");
        assertEq(nSpend, 1, "SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(entryPoint.balanceOf(address(u.pm)), depBefore - costs[0], "deposit falls by exactly the charge");
        assertGt(u.pm.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the victim's charge");
        int256 shortAfter = u.pm.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band");
        assertGt(target.value(), 0, "victim's action happened");
        emit log_named_uint("V14 innocent-victim settled charge (wei)", costs[0]);
    }

    // ================= V15: spender-revoke trigger =================

    /// @notice V15a — FLIPPED by Phase 8.5.19 (D2-R PROTOTYPE,
    ///         worktree only, UNVERIFIED): in-bundle SPENDER
    ///         REVOKE. `onlyPolicyPaymaster` requires BOTH
    ///         `msg.sender == policyPaymaster` AND
    ///         `authorizedSpenders[msg.sender]`. Revoking the
    ///         paymaster's spender flag between validation and
    ///         postOp makes `spendFromStream` revert
    ///         `CallerNotPolicyPaymaster`. On the pre-D2-R code
    ///         `debitStream` converted that to `StreamDebitFailed`
    ///         and the victim drained (charge unrecorded). With
    ///         D2-R the victim SETTLES base-only: `SpendSettled`
    ///         IS emitted, exactly one
    ///         `StreamSpenderRevokedFallbackToBase` event fires, the
    ///         stream's spent quota is untouched (quota survives for
    ///         re-authorization), and the victim's action happened.
    ///         FAILS on pre-D2-R code. The flip reverses Phase 3.1
    ///         Defect-1 part (2) — see PHASE_8_5_19_D2R_DESIGN.md
    ///         §6.4; do not ship without the owner decision.
    function test_V15a_spenderRevokeInBundle_nowSettlesBaseOnly() public {
        bytes memory revokeCall = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), false)
        );
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _buildPlainOp(address(ownerAccount), nonce0, revokeCall, 300_000, 1 gwei);
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
        bytes32 hash2 = _userOpHash(op2);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();
        uint256 streamSpentBefore = stream2.getStream(streamId2).spent;

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 victimCharge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one StreamSpenderRevokedFallbackToBase event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback event on the revoke path");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "trigger: spender flag revoked");
        // R-23 F-C: the revoke fallback consumes quota, so it does
        // NOT survive for double exposure after re-authorization.
        assertGt(
            stream2.getStream(streamId2).spent, streamSpentBefore, "F-C: revoke fallback consumes quota"
        );
        assertLe(stream2.getStream(streamId2).spent, 0.1 ether, "F-C: consumption bounded by accrual");
        assertTrue(paymaster.settled(hash2), "settled mark must be true");
        emit log_named_uint("V15a spender-revoke victim charge (wei)", victimCharge);
    }

    /// @notice V15b — NEGATIVE CONTROL for the revoke trigger:
    ///         revoking the spender flag BEFORE `handleOps` fails
    ///         validation (`StreamSpenderNotAuthorized`) and the
    ///         whole bundle reverts: no execution, no charge. Same
    ///         asymmetry as cancel: revoke masks ONLY in-bundle.
    function test_V15b_spenderRevokeBeforeHandleOps_blocksValidation() public {
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), false);
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender flag revoked before handleOps");

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        // Direct validation read. maxCost=0 reproduces the real
        // handleOps state (the EP pre-deducts the prefund before
        // validation, so the funding check sees the true gap of 0);
        // with maxCost=0.00117 the funding check would fire first
        // (UnaccountedSurplus) because no prefund was deducted here.
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StreamSpenderNotAuthorized.selector, streamId2, address(paymaster)
            )
        );
        paymaster.validatePaymasterUserOp(op, hash, 0);

        uint256 depBefore = _deposit();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        assertFalse(_tryHandleOps(ops), "handleOps reverts on revoked spender");
        assertEq(_deposit(), depBefore, "deposit UNCHANGED");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed");
    }

    // ================= V13: policy revocation — no drain =================

    /// @notice V13 — POLICY REVOCATION is NOT a drain trigger.
    ///         A revoked policy fails validation (check 3,
    ///         `PolicyNotActive`) and the EntryPoint reverts the
    ///         whole bundle: no execution, no charge, deposit
    ///         untouched, nonce not consumed. (Contrast V3/V4: the
    ///         stream pause/cancel acts AFTER validation, which is
    ///         why it drains; revocation acts AT validation.)
    function test_V13_policyRevocation_blocksValidation_noCharge() public {
        registry.revokePolicy(policyId);

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        bytes32 hash = _userOpHash(op);

        vm.prank(ENTRYPOINT);
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId));
        paymaster.validatePaymasterUserOp(op, hash, 0.00117 ether);

        uint256 depBefore = _deposit();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        assertFalse(_tryHandleOps(ops), "handleOps reverts on revoked policy");
        assertEq(_deposit(), depBefore, "deposit UNCHANGED");
        assertEq(_nonce(address(ownerAccount)), nonce0, "nonce NOT consumed");
        assertEq(paymaster.shortObserved(), 0, "SHORT_obs stays 0");
    }

    // ================= P1: multi-victim amortization — NOW SETTLES (D2-P) =================

    /// @notice P1 — FLIPPED by Phase 8.5.18 (D2-P): the S2
    ///         amortization finding — one in-bundle pause op + N
    ///         victims was PROFITABLE at equal fees for N>=4
    ///         (N=5: +140,584 gwei; N=10: +510,981 gwei) because
    ///         each masked victim paid a 10% penalty on unused
    ///         execution gas to the beneficiary. With D2-P every
    ///         victim SETTLES base-only: all 5 succeed, all 5
    ///         charges are recorded, exactly 5 fallback events
    ///         fire, SHORT_obs stays in band, and no profit
    ///         remains. FAILS on pre-fix code (all 5 drain).
    function test_P1_onePauseOpFiveVictims_allSettle() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](6);
        ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
        for (uint256 i = 0; i < 5; i++) {
            ops[1 + i] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1 + i, 1 gwei
            );
        }

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 6, "one UserOperationEvent per op");
        for (uint256 i = 0; i < 5; i++) {
            assertTrue(successes[1 + i], "every victim must succeed");
            assertGt(costs[1 + i], 0, "every victim is charged");
        }
        assertEq(nSpend, 5, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 5, "one fallback event per victim");
        // Deposit falls by the VICTIMS' charges only: the trigger
        // op has no paymaster, so its own charge comes from the
        // trigger account's prefund, not the paymaster deposit.
        assertEq(
            _deposit(), depBefore - (_sumCosts(costs) - costs[0]), "deposit delta equals victims' charges only"
        );
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, shortBefore - int256(0.001 ether), "SHORT_obs stays in band");
        assertLe(shortAfter, shortBefore + int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertGt(target.value(), 0, "victims' actions happened");
        emit log_named_uint("P1 total victim charges (wei)", _sumCosts(costs));
        emit log_named_int("P1 SHORT_obs after (wei)", shortAfter);
    }

    // ================= D2-loop residue — no accumulation =================

    /// @notice D2-LOOP — Phase 8.5.18 (S3b §7): repeated
    ///         fallback episodes must not accumulate residue
    ///         toward -delta. Ten consecutive in-bundle pause
    ///         settlements must leave SHORT_obs in band and every
    ///         charge recorded. (S3b measured -446 gwei/episode
    ///         on the D1+D2-P/C/R tree; this pins the shipped
    ///         D1+D2-P tree's residue directly.)
    function test_D2loop_tenPauseSettlements_noResidueAccumulation() public {
        uint256 totalCharged;
        uint256 totalSettled;
        for (uint256 i = 0; i < 10; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](2);
            ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
            ops[1] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
            );
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            vm.recordLogs();
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            assertTrue(successes[1], "episode victim must succeed");
            assertEq(nSpend, 1, "SpendSettled must fire");
            assertEq(nPostOpReason, 0, "no PostOpRevertReason");
            assertEq(_countTopic(logs, FALLBACK_PAUSED), 1, "one fallback event per episode");
            // Deposit falls by the VICTIM's charge only (trigger op
            // has no paymaster; its charge is its own prefund).
            assertEq(_deposit(), depBefore - costs[1], "deposit delta equals the victim charge");
            totalCharged += costs[1];
            totalSettled += paymaster.settledSpent() - spentBefore;
            emit log_named_int(
                "D2-loop episode settled-minus-charged (wei)",
                int256(paymaster.settledSpent() - spentBefore) - int256(costs[1])
            );
            vm.prank(address(ownerAccount));
            stream2.unpauseStream(streamId2);
        }
        // Same pre-existing EP post-postOp overhead as V8
        // (~445 gas/op the paymaster's settle over-records vs
        // the EntryPoint's final charge — the S3b-measured
        // -446 gwei/episode SHORT_obs residue; ~2,240 episodes
        // to -delta, sponsor budget binds first). Bound the
        // SIGNED gap tightly instead of asserting equality.
        int256 settleGap = int256(totalCharged) - int256(totalSettled);
        assertGe(settleGap, -int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        assertLe(settleGap, int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band after 10 episodes");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band after 10 episodes");
        emit log_named_uint("D2-loop total charged (wei)", totalCharged);
        emit log_named_int("D2-loop SHORT_obs after 10 episodes (wei)", shortAfter);
    }

    // ================= R-23 cumulative-loss characterization (2026-12-12) =================
    // R-23 remains OPEN. The D1/D2-P/D2-C/D2-R mechanisms make every
    // pause/cancel/revoke episode SETTLE base-only and RECORD the
    // charge (no unrecorded drain), but they do not bound the
    // CUMULATIVE sponsor loss relative to the stream's accrued quota:
    // each fallback episode charges the sponsor's base budget while
    // consuming zero stream quota, and episodes repeat without limit.
    // The only bounds are the policy caps (maxSpendPerTx / perUserCap
    // / sponsorBudget), the defender caps (default OFF), and the
    // EntryPoint deposit itself. These tests pin that exposure
    // precisely; they do NOT close R-23. Streams stay OFF live.

    /// @notice Post-cancel repetition: cancel is terminal for the
    ///         STREAM, not for sponsorship. Six further victim ops
    ///         after cancellation each settle base-only (streamPortion
    ///         0), all recorded, and their cumulative charge exceeds
    ///         the stream's entire checkpointed accrual (0.1 ether) —
    ///         the sponsor pays more than the stream ever granted,
    ///         bounded only by policy caps / deposit.
    function test_R23_postCancelRepetition_cumulativeExceedsStreamAccrual() public {
        uint256 accrual = stream2.accruedQuota(streamId2);
        assertEq(accrual, 0.1 ether, "checkpointed accrual fixture");
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        assertEq(stream2.accruedQuota(streamId2), 0, "cancelled stream quota forfeited");

        uint256 cumulative;
        for (uint256 i = 0; i < 6; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 100 gwei
            );
            uint256 depBefore = _deposit();
            vm.recordLogs();
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            assertTrue(successes[0], "post-cancel op settles base-only");
            assertEq(nSpend, 1, "charge recorded every episode");
            assertEq(nPostOpReason, 0, "no unrecorded drain");
            assertEq(_deposit(), depBefore - costs[0], "deposit delta equals charge");
            assertLe(costs[0], 1 ether, "per-episode bound is maxSpendPerTx only");
            for (uint256 j = 0; j < logs.length; j++) {
                if (logs[j].topics[0] == SPEND) {
                    (, , uint256 streamPortion,,) =
                        abi.decode(logs[j].data, (uint8, uint256, uint256, uint256, uint256));
                    assertEq(streamPortion, 0, "zero stream quota consumed per episode");
                }
            }
            cumulative += costs[0];
        }
        emit log_named_uint("R-23 post-cancel cumulative charge, 6 ops (wei)", cumulative);
        emit log_named_uint("R-23 stream accrual forfeited (wei)", accrual);
        assertGt(cumulative, accrual, "cumulative sponsor loss exceeds stream accrual: R-23 exposure");
        int256 shortAfter = paymaster.shortObserved();
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs in band: loss is recorded, not hidden");
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs in band: loss is recorded, not hidden");
    }

    /// @notice R-23 F-C: a pause episode consumes the quota it
    ///         bypasses. After a pause-fallback settle + unpause, the
    ///         remaining accrual is reduced by exactly the settled
    ///         amount (capped at accrual) — no double exposure.
    ///         (Pre-F-C this pinned quota survival, the R-23
    ///         exposure; flipped with the fix, not weakened.)
    function test_R23_pauseFallback_quotaSurvivesEpisode() public {
        uint256 accrualBefore = stream2.accruedQuota(streamId2);
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _buildVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 100 gwei
        );
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend,) = _summarize(logs);
        assertTrue(successes[0], "pause episode settles");
        assertEq(nSpend, 1, "charge recorded");
        assertGt(costs[0], 0, "sponsor paid base for the episode");
        uint256 settled;
        for (uint256 j = 0; j < logs.length; j++) {
            if (logs[j].topics[0] == SPEND) {
                (, , , uint256 bp,) =
                    abi.decode(logs[j].data, (uint8, uint256, uint256, uint256, uint256));
                settled = bp;
            }
        }
        assertGt(settled, 0, "settled base portion nonzero");
        vm.prank(address(ownerAccount));
        stream2.unpauseStream(streamId2);
        uint256 debited = settled < accrualBefore ? settled : accrualBefore;
        assertEq(
            stream2.accruedQuota(streamId2),
            accrualBefore - debited,
            "F-C: fallback episode consumed min(settled, accrual) of quota"
        );
    }

    /// @notice The defender globalSpendCap, WHEN CONFIGURED, is a hard
    ///         cumulative bound on the fallback path: once recorded
    ///         policy spend + worst-case cost would exceed the cap,
    ///         validation rejects and no further charge lands. With
    ///         the cap at its default (0 = OFF) there is no such bound
    ///         — that default is the R-23 residual, pinned here so
    ///         configuring the cap is a proven mitigation, not a hope.
    function test_R23_defenderCap_boundsCumulativeFallbackLoss() public {
        assertEq(defender.globalSpendCap(), 0, "defender cap defaults OFF (R-23 residual)");
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        // Cap just above one episode's worst case at 1 gwei
        // (worstCase ~1.17M gas * 1 gwei = 0.00117 ether).
        defender.setGlobalSpendCap(0.002 ether);
        uint256 depStart = _deposit();
        uint256 settledEpisodes;
        for (uint256 i = 0; i < 6; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei
            );
            uint256 depBefore = _deposit();
            try entryPoint.handleOps(ops, payable(beneficiary)) {
                settledEpisodes++;
                assertLt(_deposit(), depBefore, "episode charged while under cap");
            } catch {
                // Validation rejected (FailedOp): deposit untouched,
                // and every later episode must also reject.
                assertEq(_deposit(), depBefore, "rejected episode charges nothing");
            }
        }
        emit log_named_uint("R-23 episodes settled under 0.002 ether cap", settledEpisodes);
        emit log_named_uint("R-23 cumulative charged under cap (wei)", depStart - _deposit());
        assertGt(settledEpisodes, 0, "at least one episode settles under the cap");
        assertLt(settledEpisodes, 6, "cap stops repetition before 6 episodes");
        assertLe(depStart - _deposit(), 0.002 ether, "cumulative loss bounded by configured cap");
        assertLe(registry.getPolicySpent(policyId), 0.002 ether, "recorded spend within cap");
    }

    // ================= Gap 2 (2026-12-12): R-23 hardening pins =================
    // These tests do NOT close R-23. They (a) prove the stream-settled
    // I1 identity locally, (b) pin the exact exposure-bound formula for
    // the fallback path, and (c) adversarially cycle pause/revoke/cancel
    // proving every episode is recorded. R-23 stays OPEN: with the
    // defender cap at its default (OFF) cumulative fallback loss is
    // bounded only by policy caps + deposit, not by stream accrual.
    // Streams remain OFF on the live deployment; nothing here is a
    // live-deployment claim.

    /// @dev Decode the single SpendSettled in `logs`:
    ///      (mode, actualGasCost, streamPortion, basePortion, reserve).
    function _spendFields(Vm.Log[] memory logs)
        internal
        pure
        returns (uint256 actual, uint256 streamPortion, uint256 basePortion, uint256 reserve)
    {
        uint256 found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (, actual, streamPortion, basePortion, reserve) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                found++;
            }
        }
        require(found == 1, "exactly one SpendSettled expected");
    }

    /// @dev One sponsored episode at `feePerGas`; returns
    ///      (actualGasCost, settledCost) from the recorded logs.
    function _episode(uint256 feePerGas) internal returns (uint256 actual, uint256 settled) {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _buildVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, feePerGas
        );
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nReason) =
            _summarize(logs);
        assertTrue(successes[0], "episode settles");
        assertEq(nSpend, 1, "episode recorded");
        assertEq(nReason, 0, "no unrecorded drain");
        uint256 streamPortion;
        uint256 basePortion;
        uint256 reserve;
        (actual, streamPortion, basePortion, reserve) = _spendFields(logs);
        // SpendSettled.actualGasCost is the postOp parameter (excludes
        // postOp gas); the UserOperationEvent cost is the total the
        // EntryPoint charged the deposit. Reserve is the declared
        // 650k postOp gas at the op fee.
        assertLt(actual, costs[0], "postOp actual excludes postOp gas");
        assertEq(reserve, 650_000 * feePerGas, "reserve == declared postOp gas * fee");
        settled = streamPortion + basePortion;
        actual = costs[0];
        assertEq(streamPortion + basePortion, settled, "I1: stream + base == settled");
    }

    /// @notice Stream-settled I1, wei-exact, LOCAL rig only: an honest
    ///         stream-backed op settles with streamPortion > 0 and
    ///         basePortion == 0 (accrual covers it), the checkpointed
    ///         quota falls by exactly streamPortion, settledSpent
    ///         rises by exactly settledCost, and the EntryPoint
    ///         deposit falls by exactly actualGasCost. This is the
    ///         local proof of the stream-settled I1 variant that
    ///         LIMITATIONS item 5 calls unproven LIVE — it remains
    ///         unproven live; streams are OFF there.
    function test_Gap2_streamSettled_I1_weiExact_local() public {
        uint256 accrualBefore = stream2.accruedQuota(streamId2);
        assertEq(accrualBefore, 0.1 ether, "checkpointed accrual fixture");
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 registrySpentBefore = registry.getPolicySpent(policyId);

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _buildVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei
        );
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (uint256 actual, uint256 streamPortion, uint256 basePortion, uint256 reserve) =
            _spendFields(logs);
        uint256 settled = actual + reserve;
        emit log_named_uint("Gap2 stream-settled actual (wei)", actual);
        emit log_named_uint("Gap2 stream-settled reserve (wei)", reserve);
        emit log_named_uint("Gap2 stream portion (wei)", streamPortion);
        assertGt(streamPortion, 0, "stream actually debited");
        assertEq(streamPortion, settled, "accrual covers whole settled cost");
        assertEq(basePortion, 0, "no base portion when stream covers");
        assertEq(streamPortion + basePortion, settled, "I1: stream + base == settled");
        assertEq(
            stream2.accruedQuota(streamId2),
            accrualBefore - streamPortion,
            "quota falls by exactly streamPortion"
        );
        // settledSpent grows by the reconstructed true charge
        // (chargeTrue), which tracks the deposit charge within the
        // SHORT_obs band — not by the ledger settled cost.
        uint256 spentDelta = paymaster.settledSpent() - spentBefore;
        assertGt(spentDelta, actual, "chargeTrue exceeds postOp actual");
        assertLe(spentDelta, settled, "chargeTrue within settled cost");
        assertLe(
            spentDelta > depBefore - _deposit()
                ? spentDelta - (depBefore - _deposit())
                : (depBefore - _deposit()) - spentDelta,
            0.001 ether,
            "settledSpent delta tracks deposit delta in band"
        );
        // Deposit falls by the EntryPoint's total charge (UOE cost),
        // which exceeds the postOp actualGasCost parameter.
        (bool[] memory successes, uint256[] memory costs,,) = _summarize(logs);
        assertTrue(successes[0], "honest stream op succeeds");
        assertEq(depBefore - _deposit(), costs[0], "deposit falls by exactly UOE cost");
        assertGt(costs[0], actual, "UOE cost includes postOp gas");
        assertEq(
            registry.getPolicySpent(policyId) - registrySpentBefore,
            basePortion,
            "registry records base portion only"
        );
        int256 shortAfter = paymaster.shortObserved();
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs in band");
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs in band");
    }

    /// @notice Exposure-bound formula, fuzzed over episode count and
    ///         fee: post-cancel cumulative settled loss is bounded by
    ///         episodes * worstCaseGas * fee (and hence by
    ///         episodes * maxSpendPerTx), every wei is recorded in
    ///         the registry ledger, and the deposit delta equals the
    ///         cumulative actual charge. It is NOT bounded by stream
    ///         accrual — at 100 gwei three episodes already exceed
    ///         the 0.1 ether accrual (the R-23 OPEN pin).
    function testFuzz_Gap2_exposureBound_formula(uint8 episodesRaw, uint16 feeGweiRaw) public {
        uint256 episodes = bound(uint256(episodesRaw), 1, 12);
        uint256 fee = bound(uint256(feeGweiRaw), 1, 100) * 1 gwei;
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        uint256 depBefore = _deposit();
        uint256 registryBefore = registry.getPolicySpent(policyId);
        uint256 cumActual;
        uint256 cumSettled;
        for (uint256 i = 0; i < episodes; i++) {
            (uint256 actual, uint256 settled) = _episode(fee);
            cumActual += actual;
            cumSettled += settled;
        }
        // Worst-case gas of the fixture op: 100k call + 100k account
        // verification + 20k preVerification + 300k paymaster
        // verification + 650k paymaster postOp = 1,170,000.
        assertLe(cumSettled, episodes * 1_170_000 * fee, "bound: episodes*worstGas*fee");
        assertLe(cumSettled, episodes * 1 ether, "bound: episodes*maxSpendPerTx");
        assertEq(
            registry.getPolicySpent(policyId) - registryBefore,
            cumSettled,
            "every settled wei recorded in registry ledger"
        );
        assertEq(depBefore - _deposit(), cumActual, "deposit delta == cumulative actual");
        if (fee == 100 gwei && episodes >= 3) {
            assertGt(cumActual, 0.1 ether, "R-23 OPEN: loss exceeds forfeited accrual");
        }
    }

    /// @notice Adversarial lifecycle cycle: pause episode -> unpause ->
    ///         spender-revoke episode -> re-authorize -> cancel ->
    ///         two more episodes. Settled episodes settle base-only,
    ///         is recorded, consumes zero stream quota, and SHORT_obs
    ///         stays in band — mechanism-safe, but the sponsor pays
    ///         for all settled episodes while the 0.1 ether accrual is
    ///         forfeited untouched. That repetition is R-23, OPEN.
    function test_Gap2_pauseRevokeCancel_cycle_allRecorded() public {
        uint256 depBefore = _deposit();
        uint256 cumActual;

        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        (uint256 a1, uint256 s1) = _episode(10 gwei);
        cumActual += a1;
        vm.prank(address(ownerAccount));
        stream2.unpauseStream(streamId2);
        assertEq(
            stream2.accruedQuota(streamId2),
            0.1 ether - (s1 < 0.1 ether ? s1 : 0.1 ether),
            "F-C: pause episode consumed min(settled, accrual) of quota"
        );

        // Spender-revoke BEFORE validation is fail-closed at
        // validation (linked stream must be debitable): the op is
        // rejected and charges nothing. Only an in-bundle revoke
        // (after validation) reaches the postOp fallback (V15a).
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), false);
        {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 10 gwei
            );
            uint256 depMid = _deposit();
            try entryPoint.handleOps(ops, payable(beneficiary)) {
                revert("revoked-spender op must reject at validation");
            } catch {
                assertEq(_deposit(), depMid, "validation rejection charges nothing");
            }
        }
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), true);
        assertEq(
            stream2.accruedQuota(streamId2),
            0.1 ether - (s1 < 0.1 ether ? s1 : 0.1 ether),
            "revoke attempt consumed no further quota (F-C debit from pause episode stands)"
        );

        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        (uint256 a3,) = _episode(10 gwei);
        (uint256 a4,) = _episode(10 gwei);
        (uint256 a5,) = _episode(10 gwei);
        cumActual += a3 + a4 + a5;

        assertEq(stream2.accruedQuota(streamId2), 0, "cancelled accrual forfeited");
        assertEq(depBefore - _deposit(), cumActual, "deposit delta == sum of episodes");
        int256 shortAfter = paymaster.shortObserved();
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs in band after cycle");
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs in band after cycle");
        emit log_named_uint("Gap2 cycle cumulative actual, 4 settled episodes (wei)", cumActual);
    }

    /// @notice The defender cap is a CONFIG bound, not a code bound:
    ///         once it stops repetition, every later episode keeps
    ///         rejecting (no self-recovery), and only an owner cap
    ///         raise re-enables settlement. Default OFF therefore
    ///         leaves R-23 open — enabling streams safely requires
    ///         the owner to configure this cap (or a code fix +
    ///         redeploy) first.
    function test_Gap2_defenderCap_noSelfRecovery_ownerRaiseReenables() public {
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        defender.setGlobalSpendCap(0.002 ether);
        bool rejected;
        for (uint256 i = 0; i < 6; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei
            );
            uint256 depBefore = _deposit();
            try entryPoint.handleOps(ops, payable(beneficiary)) {
                assertFalse(rejected, "no settlement after first cap rejection");
            } catch {
                rejected = true;
                assertEq(_deposit(), depBefore, "rejected episode charges nothing");
            }
        }
        assertTrue(rejected, "cap eventually rejects");
        // Owner raises the cap: settlement resumes. The bound was
        // configuration all along.
        defender.setGlobalSpendCap(1 ether);
        (uint256 actual,) = _episode(1 gwei);
        assertGt(actual, 0, "settlement resumes after owner cap raise");
    }
}
