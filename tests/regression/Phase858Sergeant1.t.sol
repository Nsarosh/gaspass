// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Minimal ERC-4337 v0.7 account (accept-all validateUserOp,
///         SimpleAccount-style `execute`). Local copy of the
///         EntryPointInclusion mock so this file is self-contained.
contract OE1Account {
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

    receive() external payable {}
}

/// @notice Minimal nonce read against the canonical EntryPoint
///         (NonceManager). The local `IEntryPointV07` does not
///         declare it; the etched v0.7 bytecode implements it.
interface INonceManager {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @title Phase858Sergeant1 — O-E1 (closer (b)) evidence tests
/// @notice Real-EntryPoint v0.7 `handleOps` tests for the O-E1 fix:
///         exact-charge reconstruction drift, the reverted-postOp gap
///         (owner-gated trigger class — NOT presented as
///         attacker-reachable), the cross-bundle halt + recovery, the
///         same-bundle prefund counting, withdrawal non-false-halt,
///         direct-deposit lower-side separation, and the legacy-context
///         skip rule. Every test asserts a balance/ledger invariant,
///         not merely a revert.
/// @dev Local Foundry simulation against the etched canonical v0.7
///      bytecode (fixture `tests/fixtures/entrypoint-v07-runtime.hex`),
///      NOT a live-network proof. All gas prices are explicit per op.
///      The paymaster deposit is 10 ether; the fee is 1 gwei unless a
///      test states otherwise. `SHORT_obs` is read via the public
///      view `shortObservedAtValidation(prefund)` (prefund 0 when no
///      validation is running).
contract Phase858Sergeant1Test is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    OE1Account internal account;
    OE1Account internal ownerAccount;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

    // Owner-stream rig for the cancel / pause trigger tests.
    GasStreamController internal stream2;
    bytes32 internal streamId2;

    uint256 internal constant DRIFT_BUDGET_GAS = 11_000;
    uint256 internal constant HALT_BOUND = 0.06 ether;
    uint256 internal constant DELTA = 0.001 ether;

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

        // Fund the paymaster THROUGH its own function so the funding
        // ledger records it (fundedTotal = 10 ether, E_p == D_live).
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);

        account = new OE1Account();
        vm.deal(address(account), 1 ether);
        ownerAccount = new OE1Account();
        vm.deal(address(ownerAccount), 5 ether);
    }

    // ---------- builders ----------

    function _defaultPolicy() internal view returns (SponsorshipPolicy memory policy) {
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
            requiresReservation: false
        });
    }

    function _createActivePolicy(address who) internal returns (bytes32 policyId) {
        SponsorshipPolicy memory p = _defaultPolicy();
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.authorizeUser(policyId, address(ownerAccount), 0);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
    }

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        return _buildOpCall(sender, policyId, validUntil, nonce, feePerGas, 100_000, _fooCalldata());
    }

    function _fooCalldata() internal view returns (bytes memory) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        return abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
    }

    function _buildOpCall(
        address sender,
        bytes32 policyId,
        uint48 validUntil,
        uint256 nonce,
        uint256 feePerGas,
        uint256 callGas,
        bytes memory callData
    ) internal view returns (PackedUserOperation memory op) {
        bytes memory pmData = abi.encodePacked(
            address(paymaster),
            uint128(300_000),
            uint128(650_000),
            abi.encode(policyId, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | callGas),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _opNoPaymaster(address sender, uint256 nonce, bytes memory callData, uint256 callGas, uint256 feePerGas)
        internal
        view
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

    function _execCalldata(address dest, bytes memory inner) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(0xb61d27f6), dest, uint256(0), inner);
    }

    function _handleOps(PackedUserOperation[] memory ops) internal {
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    function _handleOpsSingle(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
    }

    /// @notice Canonical v0.7 `getUserOpHash` (must match the
    ///         EntryPoint's own computation — used for the
    ///         `settled` mapping reads).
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

    function _shortObs(uint256 prefund) internal view returns (int256) {
        return paymaster.shortObservedAtValidation(prefund);
    }

    /// @notice Summarise recorded logs: per-op success flags and
    ///         actualGasCosts (in UserOperationEvent order),
    ///         SpendSettled count, PostOpRevertReason count.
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

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }

    // ---------- owner-stream rig (cancel / pause triggers) ----------

    /// @notice Deploy a second stream controller owned by the
    ///         `ownerAccount` 4337 account and re-point the paymaster
    ///         at it, then create + link a stream for the owner
    ///         account. The stream owner is the account itself, so a
    ///         self-paid op from that account can pause/cancel it
    ///         mid-bundle — the OWNER-GATED trigger class (8.5.5 OE1
    ///         §5, re-audit probe). NOT attacker-reachable: the
    ///         stream controller is a hard-denied protected target,
    ///         so no sponsored op can call it.
    /// @dev Deploy the owner stream controller and re-point the
    ///      paymaster at it. Phase 8.5.9 (Change 8 freeze): the
    ///      re-point MUST happen BEFORE any policy is bound on the
    ///      paymaster — call this before `_createActivePolicy`, then
    ///      `_linkOwnerStream` after the policy exists.
    function _deployOwnerStream() internal {
        stream2 = new GasStreamController(address(ownerAccount), address(registry));
        paymaster.setStreamController(address(stream2));
    }

    /// @dev Create the owner stream for `policyId`, authorize the
    ///      paymaster as its spender, link it, and checkpoint the
    ///      accrual. Call AFTER `_deployOwnerStream` + policy
    ///      creation. `setStream` is a link, not a pointer setter,
    ///      so it stays allowed once bound.
    function _linkOwnerStream(bytes32 policyId) internal {
        vm.prank(address(ownerAccount));
        streamId2 = stream2.createStream(
            policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), true);
        paymaster.setStream(policyId, address(ownerAccount), streamId2);
        vm.warp(block.timestamp + 100);
        stream2.checkpointStream(streamId2);
    }

    function _pauseOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory pauseCall = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.pauseStream.selector, streamId2)
        );
        return _opNoPaymaster(address(ownerAccount), nonce, pauseCall, 300_000, feePerGas);
    }

    /// @notice Phase 8.5.18: cancel-trigger op (mirror of
    ///         `_pauseOp`). The pause half is CLOSED by D1+D2-P,
    ///         so the halt test below drives the gap with CANCEL
    ///         drains (the still-open half) instead.
    function _cancelOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory cancelCall = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, streamId2)
        );
        return _opNoPaymaster(address(ownerAccount), nonce, cancelCall, 300_000, feePerGas);
    }

    function _unpauseStream() internal {
        vm.prank(address(ownerAccount));
        stream2.unpauseStream(streamId2);
    }

    function _tryHandleOps(PackedUserOperation[] memory ops)
        internal
        returns (bool reverted, bytes memory revertData)
    {
        try entryPoint.handleOps(ops, payable(beneficiary)) {
            reverted = false;
        } catch (bytes memory reason) {
            reverted = true;
            revertData = reason;
        }
    }

    function _revertSelector(bytes memory revertData) internal pure returns (bytes4 sel) {
        assembly {
            sel := mload(add(revertData, 32))
        }
    }

    // ================= (1) reconstruction drift =================

    /// @notice DRIFT: five settled base-only ops via real `handleOps`
    ///         (fee 1 gwei). Per op, |true deposit charge − recorded
    ///         `settledSpent` delta| must be ≤ 11,000 gas (the 8.5.4
    ///         §2.5 design budget), and the cumulative SHORT_obs
    ///         must stay within the same bound — i.e. the
    ///         reconstruction is (near-)unbiased, not merely bounded
    ///         per op. The first op exercises the first-write
    ///         premium (`OE1_FIRST_WRITE_PREMIUM_GAS`); ops 2–5 are
    ///         the warm steady state (incl. the nonce-0 → nonce-1
    ///         preOpGas step, S856-NEW-1: ±1,710 gas penalty error).
    function test_oe1_drift_settledOpsWithinBudget() public {
        bytes32 id = _createActivePolicy(address(account));
        for (uint256 i = 0; i < 5; i++) {
            uint256 nonce = INonceManager(ENTRYPOINT).getNonce(address(account), 0);
            PackedUserOperation memory op =
                _buildOp(address(account), id, uint48(block.timestamp + 900), nonce, 1 gwei);
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            vm.recordLogs();
            _handleOpsSingle(op);
            (bool[] memory successes,, uint256 nSpend,) = _summarize(vm.getRecordedLogs());
            assertTrue(successes[0], "op must succeed");
            assertEq(nSpend, 1, "one SpendSettled per settled op");
            uint256 trueCharge = depBefore - _deposit();
            uint256 recorded = paymaster.settledSpent() - spentBefore;
            int256 errGas = int256(trueCharge / 1 gwei) - int256(recorded / 1 gwei);
            emit log_named_int("OE1 drift op error (gas)", errGas);
            assertLe(_abs(errGas), DRIFT_BUDGET_GAS, "per-op reconstruction error within budget");
            assertLe(_abs(_shortObs(0)), DRIFT_BUDGET_GAS * 1 gwei, "cumulative SHORT_obs within budget");
        }
        assertEq(target.value(), 5, "all five ops executed");
    }

    /// @notice DRIFT (shapes): a batch-call op and a stream-backed op
    ///         settle with the same error bound — the reconstruction
    ///         must not depend on the op shape. The stream op uses
    ///         the owner stream (accrued quota covers the cost).
    function test_oe1_drift_batchAndStreamShapesWithinBudget() public {
        _deployOwnerStream();
        // Phase 8.5.10 (CH-44): link the owner stream BEFORE binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `_createActivePolicy` below will mint.
        bytes32 id = defender.policyId();
        _linkOwnerStream(id);
        assertEq(_createActivePolicy(address(account)), id, "previewed policy id went stale");
        // Batch op (executeBatch selector is not allowlisted for the
        // base account path — use a second foo call via a fresh op
        // shape instead: a higher callGas op). Here: callGas 300k.
        uint256 nonce = INonceManager(ENTRYPOINT).getNonce(address(account), 0);
        PackedUserOperation memory op = _buildOpCall(
            address(account), id, uint48(block.timestamp + 900), nonce, 1 gwei, 300_000, _fooCalldata()
        );
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        _handleOpsSingle(op);
        int256 errGas =
            int256((depBefore - _deposit()) / 1 gwei) - int256((paymaster.settledSpent() - spentBefore) / 1 gwei);
        emit log_named_int("OE1 drift 300k-call op error (gas)", errGas);
        assertLe(_abs(errGas), DRIFT_BUDGET_GAS, "300k-call op within budget");

        // Stream-backed op from the owner account (stream absorbs
        // min(settledCost, accrued); the funding ledger still
        // records the reconstructed true charge).
        nonce = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
        PackedUserOperation memory sop =
            _buildOp(address(ownerAccount), id, uint48(block.timestamp + 900), nonce, 1 gwei);
        depBefore = _deposit();
        spentBefore = paymaster.settledSpent();
        vm.recordLogs();
        _handleOpsSingle(sop);
        (bool[] memory successes,, uint256 nSpend,) = _summarize(vm.getRecordedLogs());
        assertTrue(successes[0], "stream op must succeed");
        assertEq(nSpend, 1, "stream op settles once");
        errGas =
            int256((depBefore - _deposit()) / 1 gwei) - int256((paymaster.settledSpent() - spentBefore) / 1 gwei);
        emit log_named_int("OE1 drift stream op error (gas)", errGas);
        assertLe(_abs(errGas), DRIFT_BUDGET_GAS, "stream op within budget");
        assertGt(stream2.getStream(streamId2).spent, 0, "stream was debited");
    }

    // ================= (3) reverted-postOp gap (owner-gated) =================

    /// @notice GAP (owner-gated trigger class, 8.5.5 OE1 §5 /
    ///         re-audit probe 2/2, FLOAT_PROOF §3): op1 (self-paid)
    ///         cancels the owner stream mid-bundle; op2 (validated
    ///         BEFORE the cancel, stream pinned) executes, then its
    ///         postOp reverts `StreamDebitFailed`. The deposit is
    ///         charged EXACTLY the actual gas cost, zero
    ///         `SpendSettled` is emitted, the `settled` mark is
    ///         false, `X_p` does not move, and SHORT_obs rises by
    ///         exactly the unrecorded charge. Exactly ONE
    ///         `PostOpRevertReason` is emitted — canonical v0.7.0
    ///         calls postOp exactly once (NO `postOpReverted`
    ///         retry). HONEST LABELLING: the trigger is OWNER-GATED
    ///         (the stream owner cancels) and unreachable by A1 in
    ///         the default deployment — this test demonstrates the
    ///         accounting consequence, not an attacker exploit.
    function test_oe1_revertedPostOp_gapIsExactlyTheCharge() public {
        _deployOwnerStream();
        // Phase 8.5.10 (CH-44): link the owner stream BEFORE binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `_createActivePolicy` below will mint.
        bytes32 id = defender.policyId();
        _linkOwnerStream(id);
        assertEq(_createActivePolicy(address(account)), id, "previewed policy id went stale");
        uint256 nonce0 = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
        bytes memory cancelCall = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, streamId2)
        );
        PackedUserOperation memory op1 =
            _opNoPaymaster(address(ownerAccount), nonce0, cancelCall, 300_000, 1 gwei);
        PackedUserOperation memory op2 = _buildOp(
            address(ownerAccount), id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        bytes32 hash2 = _userOpHash(op2);
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        _handleOps(ops);
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
            _summarize(vm.getRecordedLogs());
        assertTrue(successes[0], "cancel op must succeed");
        assertFalse(successes[1], "victim op must report success=false");
        assertGt(costs[1], 0, "victim op must be charged");
        assertEq(_deposit(), depBefore - costs[1], "deposit delta must equal actualGasCost");
        assertEq(nSpend, 0, "NO SpendSettled: the charge is recorded nowhere");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason: no postOp retry");
        assertFalse(paymaster.settled(hash2), "settled mark must be false (frame rolled back)");
        assertEq(paymaster.settledSpent(), spentBefore, "X_p must not move on a reverted postOp");
        assertEq(_shortObs(0), int256(costs[1]), "SHORT_obs rises by exactly the unrecorded charge");
        emit log_named_uint("OE1 victim actualGasCost (wei)", costs[1]);
    }

    // ================= (4) cross-bundle halt + recovery =================

    /// @notice HALT (FLOAT_PROOF §7.2, F1-protected): repeated
    ///         CANCEL-triggered victims (fee 10 gwei, ~0.00419
    ///         ether each) accrue unrecorded charges until
    ///         SHORT_obs exceeds H_halt (0.06 ether). The NEXT
    ///         bundle then aborts at validation with
    ///         `UnaccountedShortfall` — nothing executes, the
    ///         deposit does not move, no new `SpendSettled`
    ///         appears — and the halt persists until the owner
    ///         pauses + `rebaselineDeposit()` re-anchors, after
    ///         which a healthy op executes again.
    /// @dev Phase 8.5.18 (R-23 D1+D2-P): this test originally
    ///         drove the gap with PAUSE triggers. Pause victims
    ///         now SETTLE (D1 pre-validation parity + D2-P
    ///         postOp fallback), so pause can no longer trip the
    ///         halt — the gap is driven with CANCEL triggers
    ///         instead (the still-open half; D2-C was NOT shipped,
    ///         R-1 preserved). Cancel is one-shot per stream, so
    ///         after each drain a FRESH stream is linked on the
    ///         same (policy, user) — allowed while the unit is
    ///         live because the linked stream is cancelled
    ///         (`setStream` bypasses the CH-44 freeze for a
    ///         cancelled link). The halt + recovery mechanics
    ///         themselves are unchanged.
    function test_oe1_crossBundleHaltAndRecovery() public {
        _deployOwnerStream();
        // Phase 8.5.10 (CH-44): link the owner stream BEFORE binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `_createActivePolicy` below will mint.
        bytes32 id = defender.policyId();
        _linkOwnerStream(id);
        assertEq(_createActivePolicy(address(account)), id, "previewed policy id went stale");
        uint256 fee = 10 gwei;
        uint256 totalVictimCharge;
        uint256 victims;
        // Accrue unrecorded charges until SHORT_obs > H_halt.
        while (_shortObs(0) <= int256(HALT_BOUND)) {
            uint256 nonce0 = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
            PackedUserOperation memory cancelOp = _cancelOp(nonce0, fee);
            PackedUserOperation memory victimOp = _buildOp(
                address(ownerAccount), id, uint48(block.timestamp + 900), nonce0 + 1, fee
            );
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](2);
            ops[0] = cancelOp;
            ops[1] = victimOp;
            _handleOps(ops);
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend,) =
                _summarize(vm.getRecordedLogs());
            assertTrue(successes[0], "cancel op must succeed");
            assertFalse(successes[1], "victim op must report success=false");
            assertEq(nSpend, 0, "no SpendSettled for victims");
            totalVictimCharge += costs[1];
            victims++;
            assertEq(_shortObs(0), int256(totalVictimCharge), "SHORT_obs tracks the accrued gap");
            // Re-link a FRESH stream for the next victim: the
            // drained stream is cancelled, so `setStream` is
            // allowed despite the CH-44 freeze. (Warp +
            // checkpoint inside re-accrue the fresh stream.)
            _linkOwnerStream(id);
            assertLt(victims, 40, "halt must engage within 40 victims");
        }
        emit log_named_uint("OE1 victims to trip", victims);
        emit log_named_uint("OE1 total unrecorded charge (wei)", totalVictimCharge);
        assertGt(uint256(_shortObs(0)), HALT_BOUND, "gap exceeds the halt bound");
        _assertHaltedBundle(id, fee);
        _recoverAfterHalt(id);
    }

    /// @notice The next bundle aborts at validation: nothing
    ///         executes, deposit unchanged, no new SpendSettled.
    ///         (S856-NONCE: the aborted bundle does not consume its
    ///         nonce.)
    function _assertHaltedBundle(bytes32 id, uint256 fee) internal {
        uint256 nonce0 = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
        PackedUserOperation memory pauseOp = _pauseOp(nonce0, fee);
        PackedUserOperation memory victimOp = _buildOp(
            address(ownerAccount), id, uint48(block.timestamp + 900), nonce0 + 1, fee
        );
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 targetBefore = target.value();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = pauseOp;
        ops[1] = victimOp;
        (bool reverted, bytes memory revertData) = _tryHandleOps(ops);
        assertTrue(reverted, "halted bundle must revert");
        assertEq(
            _revertSelector(revertData),
            IEntryPointV07.FailedOpWithRevert.selector,
            "halt surfaces as FailedOpWithRevert"
        );
        assertEq(_deposit(), depBefore, "deposit frozen at the trip point");
        assertEq(paymaster.settledSpent(), spentBefore, "ledger frozen at the trip point");
        assertEq(target.value(), targetBefore, "nothing executes in a halted bundle");
    }

    /// @notice Recovery (S2 `rebaselineDeposit()` forgives a gap
    ///         ONLY inside [-δ, H_halt] — out-of-band gaps are NOT
    ///         forgiven, by design, so the operator must first
    ///         cover the excess: a direct deposit of
    ///         (SHORT_obs − H_halt + margin) pulls the gap back
    ///         inside the band, the rebaseline then re-anchors
    ///         E_p := D (forgiving the remaining ≤ H_halt gap),
    ///         and healthy ops resume. The covering donation is
    ///         the operator absorbing the unrecorded outflow —
    ///         the money really left, so someone must pay for it.
    function _recoverAfterHalt(bytes32 id) internal {
        uint256 targetBefore = target.value();
        int256 shortObs = _shortObs(0);
        assertGt(shortObs, int256(HALT_BOUND), "gap is out of band before recovery");
        uint256 cover = uint256(shortObs) - HALT_BOUND + 0.0005 ether;
        vm.deal(address(this), cover);
        entryPoint.depositTo{value: cover}(address(paymaster));
        int256 shortAfterCover = _shortObs(0);
        assertLe(shortAfterCover, int256(HALT_BOUND), "cover pulls the gap back inside the band");
        assertGe(shortAfterCover, -int256(DELTA), "cover does not overshoot into the lower side");
        paymaster.pause();
        paymaster.rebaselineDeposit();
        assertEq(_shortObs(0), 0, "re-anchored: SHORT_obs == 0");
        paymaster.unpause();
        uint256 nonce0 = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
        uint256 streamSpentBefore = stream2.getStream(streamId2).spent;
        PackedUserOperation memory healthy =
            _buildOp(address(ownerAccount), id, uint48(block.timestamp + 900), nonce0, 1 gwei);
        _handleOpsSingle(healthy);
        assertEq(target.value(), targetBefore + 1, "healthy op executes after recovery");
        // The healthy op is stream-backed: its cost is recorded
        // on the STREAM (not the registry quota ledger).
        assertGt(stream2.getStream(streamId2).spent, streamSpentBefore, "recovered op settles on the stream");
    }

    // ================= (5) same-bundle prefund counting =================

    /// @notice SAME-BUNDLE (FLOAT_PROOF §7.2, 8.5.5 OE1 §9c): three
    ///         healthy ops in ONE bundle at 50 gwei (prefund
    ///         0.0585 ether each). Op 1 validates (SHORT_obs 0), op 2
    ///         validates (SHORT_obs 0.0585 ≤ 0.06), op 3's validation
    ///         sees SHORT_obs = 0.117 > 0.06 and reverts
    ///         `UnaccountedShortfall` — the whole bundle aborts
    ///         before execution. Deposit, target and registry spend
    ///         are unchanged. The first drain bundle is always
    ///         possible; the halt bounds the CUMULATIVE drain.
    function test_oe1_sameBundlePrefundCounting_abortsAtThirdOp() public {
        bytes32 id = _createActivePolicy(address(account));
        uint256 fee = 50 gwei;
        uint256 prefund = 1_170_000 * fee; // 0.0585 ether per op
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        for (uint256 i = 0; i < 3; i++) {
            ops[i] = _buildOp(address(account), id, uint48(block.timestamp + 900), i, fee);
        }
        uint256 depBefore = _deposit();
        // opIndex 2: the EntryPoint reports the index of the op
        // whose validation failed (the third op), and the inner
        // shortObs is exactly 2 prefunds (the current op's own
        // prefund cancels against the deposit debit; the two PRIOR
        // ops' prefunds are what the check sees).
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector,
                2,
                "AA33 reverted",
                abi.encodeWithSelector(
                    GasPassPaymaster.UnaccountedShortfall.selector,
                    int256(2 * prefund),
                    HALT_BOUND
                )
            )
        );
        _handleOps(ops);
        assertEq(_deposit(), depBefore, "deposit unchanged by an aborted bundle");
        assertEq(target.value(), 0, "nothing executes in an aborted bundle");
        assertEq(registry.getUserSpent(id, address(account)), 0, "no spend recorded");
    }

    /// @notice SAME-BUNDLE control: TWO healthy ops at 50 gwei in
    ///         one bundle execute (SHORT_obs at op 2 is 0.0585 ≤
    ///         0.06) — proving the abort above is the third op's
    ///         prefund, not the fee itself.
    function test_oe1_sameBundlePrefundCounting_twoOpsSucceed() public {
        bytes32 id = _createActivePolicy(address(account));
        uint256 fee = 50 gwei;
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        for (uint256 i = 0; i < 2; i++) {
            ops[i] = _buildOp(address(account), id, uint48(block.timestamp + 900), i, fee);
        }
        _handleOps(ops);
        assertEq(target.value(), 2, "both ops execute");
        assertGt(registry.getUserSpent(id, address(account)), 0, "spend recorded");
    }

    // ================= (6) withdrawal does not false-halt =================

    /// @notice WITHDRAWAL (FLOAT_PROOF §8, F3 — delivered formula
    ///         false-halts, corrected formula does not): settle two
    ///         ops, withdraw 1 ether to the sponsor (custody), then
    ///         the next op still validates and executes — a
    ///         legitimate withdrawal must not move SHORT_obs.
    function test_oe1_withdrawalDoesNotFalseHalt() public {
        bytes32 id = _createActivePolicy(address(account));
        for (uint256 i = 0; i < 2; i++) {
            uint256 nonce = INonceManager(ENTRYPOINT).getNonce(address(account), 0);
            _handleOpsSingle(_buildOp(address(account), id, uint48(block.timestamp + 900), nonce, 1 gwei));
        }
        int256 shortBefore = _shortObs(0);
        uint256 depBefore = _deposit();
        uint256 sponsorBefore = sponsor.balance;
        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(sponsor.balance, sponsorBefore + 1 ether, "withdrawal reaches the sponsor");
        assertEq(_deposit(), depBefore - 1 ether, "deposit falls by the withdrawal");
        assertEq(_shortObs(0), shortBefore, "SHORT_obs unmoved by a legitimate withdrawal");
        uint256 nonce = INonceManager(ENTRYPOINT).getNonce(address(account), 0);
        _handleOpsSingle(_buildOp(address(account), id, uint48(block.timestamp + 900), nonce, 1 gwei));
        assertEq(target.value(), 3, "op executes after a withdrawal");
    }

    // ================= (7) direct deposit: lower-side separation =================

    /// @notice DIRECT DEPOSIT (U-7 §7.1, FLOAT_PROOF §4.3): a +5
    ///         ether permissionless direct deposit makes SHORT_obs
    ///         −5 ether. The next op is REJECTED with
    ///         `UnaccountedSurplus` (the LOWER side) — unattributed
    ///         money can never buy a sponsored op — and NOT with the
    ///         upper-side `UnaccountedShortfall` (the two sides are
    ///         separated). Recovery is the owner pausing +
    ///         `rebaselineDeposit()`, after which the op executes.
    ///         (An earlier draft of this test expected the op to
    ///         still execute; that was wrong — the lower side is
    ///         DESIGNED to halt on direct deposits until reconciled.)
    function test_oe1_directDepositTripsLowerSideNotUpper() public {
        bytes32 id = _createActivePolicy(address(account));
        vm.deal(address(this), 5 ether);
        entryPoint.depositTo{value: 5 ether}(address(paymaster));
        assertEq(_deposit(), 15 ether, "direct deposit lands");
        uint256 maxCost = 1_170_000 * 1 gwei;
        // The VIEW at prefund=maxCost reads the deposit WITHOUT the
        // debit (-5.00117 ether); INSIDE handleOps validation the EP
        // has already debited this op's prefund, so the value the
        // check actually sees is the prefund-0 view, -5 ether.
        assertEq(_shortObs(maxCost), -int256(5 ether) - int256(maxCost), "view at maxCost shifts by the prefund");
        int256 shortObsInside = _shortObs(0);
        assertEq(shortObsInside, -int256(5 ether), "value seen inside validation");
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900), 0, 1 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector,
                0,
                "AA33 reverted",
                abi.encodeWithSelector(
                    GasPassPaymaster.UnaccountedSurplus.selector, shortObsInside, DELTA
                )
            )
        );
        _handleOpsSingle(op);
        assertEq(target.value(), 0, "rejected op must not execute");
        assertEq(_deposit(), 15 ether, "deposit unchanged by a rejected op");
        // STICKY HALT (S2 `rebaselineDeposit()` design, 8.5.5
        // §7.4): the re-anchor refuses to absorb unattributed
        // surplus above δ — so a >δ direct deposit can NOT be
        // reconciled by rebaselining. SHORT_obs is invariant
        // under every ledger-tracked flow (ledger deposits,
        // withdrawals and settled ops all move E_p and D_live
        // together), and `ledgerAdjustment` has no other writer,
        // so the -5 ether gap is PERMANENT with the shipped
        // code: the paymaster stays halted for this policy.
        // This is a FINDING for the coordinator / re-audit, not
        // a bug in the O-E1 check itself: ANY permissionless
        // direct deposit above δ (0.001 ether) bricks the
        // paymaster (donation griefing). The fix — an
        // adopt-surplus rebaseline or a raw surplus withdrawal
        // — belongs to the U-7 §7 owner, not to O-E1.
        paymaster.pause();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, shortObsInside, DELTA
            )
        );
        paymaster.rebaselineDeposit();
        paymaster.unpause();
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector,
                0,
                "AA33 reverted",
                abi.encodeWithSelector(
                    GasPassPaymaster.UnaccountedSurplus.selector, shortObsInside, DELTA
                )
            )
        );
        _handleOpsSingle(op);
        assertEq(target.value(), 0, "still halted after the failed rebaseline");
    }

    /// @notice DIRECT DEPOSIT, IN-BAND (control for the test
    ///         above): a +0.0005 ether direct deposit — inside
    ///         [-δ, H_halt] — IS adopted by `rebaselineDeposit()`
    ///         (E_p re-anchors to D_live, SHORT_obs returns to 0)
    ///         and the next op executes. This proves the band
    ///         boundary is real: small unattributed surplus is
    ///         reconcilable, large surplus is not.
    function test_oe1_directDepositInBandAdoptedByRebaseline() public {
        bytes32 id = _createActivePolicy(address(account));
        vm.deal(address(this), 0.0005 ether);
        entryPoint.depositTo{value: 0.0005 ether}(address(paymaster));
        assertEq(_shortObs(0), -int256(0.0005 ether), "small surplus inside the band");
        paymaster.pause();
        paymaster.rebaselineDeposit();
        assertEq(_shortObs(0), 0, "re-anchored");
        assertEq(paymaster.expectedDeposit(), int256(10.0005 ether), "surplus adopted as funding");
        paymaster.unpause();
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900), 0, 1 gwei);
        _handleOpsSingle(op);
        assertEq(target.value(), 1, "op executes after in-band reconciliation");
    }

    // ================= (8) legacy context skips the write =================

    /// @notice LEGACY CONTEXT: a 160-byte (Finding-1) context carries
    ///         no reconstruction inputs, so `postOp` must SKIP the
    ///         `settledSpent` write rather than record a fabricated
    ///         charge — while the quota ledgers still settle the
    ///         reserve over-record. The gap stays visible to the
    ///         validation-time halt check instead of being papered
    ///         over by a made-up number.
    function test_oe1_legacyContextSkipsSettledSpentWrite() public {
        bytes32 id = _createActivePolicy(address(account));
        bytes memory ctx160 =
            abi.encode(id, address(account), keccak256("oe1-legacy-160"), bytes32(0), uint256(650_000));
        uint256 spentBefore = paymaster.settledSpent();
        uint256 userSpentBefore = registry.getUserSpent(id, address(account));
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.opSucceeded, ctx160, 0.00032 ether, 1 gwei);
        assertEq(paymaster.settledSpent(), spentBefore, "no fabricated charge for a legacy context");
        assertEq(
            registry.getUserSpent(id, address(account)),
            userSpentBefore + 0.00032 ether + 650_000 gwei,
            "quota ledgers still settle the reserve over-record"
        );
        assertTrue(paymaster.settled(keccak256("oe1-legacy-160")), "settled mark still set");
    }
}
