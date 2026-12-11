// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {Phase8518R23PauseFixTest} from "./Phase8518R23PauseFix.t.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @title R23ProofS2 — adversarial proof of the R-23 cumulative bound
/// @notice S2 (adversarial proof), 2026-12-12. Written against the
///         F-A/F-B/F-C closure spec in
///         gap-remaining/s1-r23/PLAN.md, on a COMPLIANT rig
///         (defender cap set before stream-enable, mandatory
///         reservations, finite policy caps) so the same tests run
///         pre- and post-fix:
///           F-A stream-enable gate cannot be bypassed;
///           F-B a bundle of fallback ops cannot exceed the cap
///               (validation is view: pre-fix every op in a bundle
///               checks the same pre-bundle recorded spend — the
///               1.71x-cap probe);
///           F-C fallback settlement consumes stream quota exactly
///               (min(settled, accrued)), so pause/revoke episodes
///               leave no double exposure;
///           cumulative fallback loss over repeated episodes and
///           fuzzed bundles/fees stays <= cap;
///           CH-48: fallback postOp (incl. the F-C debit) and
///           validation stay under their gas floors.
///         PRE-FIX (a5afc57) these tests failed 13/22 — that
///         failure was the R-23 exposure. Post-fix (F-A latch +
///         F-B + F-C) the bundle pin is flipped to
///         test_R23Proof_POSTFIX_bundleCannotOvershootCap and the
///         rig follows the production enable sequence
///         (`enableStreamBounds`); no assertion was loosened.
contract R23ProofS2Test is Phase8518R23PauseFixTest {
    struct Unit {
        GasPassPaymaster pm;
        SelfDefendingController def;
        GasStreamController sc;
        SponsorshipReservation res;
        bytes32 id;
        bytes32 sid;
    }

    struct Cfg {
        uint256 cap; // defender globalSpendCap (0 = OFF)
        bool reqRes;
        uint256 maxSpend;
        uint256 perUser;
        uint256 budget;
        bool wireReservation;
        bool zeroDefender;
    }

    function _compliant(uint256 cap) internal pure returns (Cfg memory) {
        return Cfg({
            cap: cap,
            reqRes: true,
            maxSpend: 1 ether,
            perUser: 10 ether,
            budget: 100 ether,
            wireReservation: true,
            zeroDefender: false
        });
    }

    /// @dev Full stream-enable sequence, in the production order
    ///      (runbook): wire defender/reservation/controller, enable
    ///      the F-A latch (`enableStreamBounds`), create+activate
    ///      the policy, create+link the stream, bind. Returns
    ///      ok=false if ANY step reverts — the spec is that a
    ///      non-compliant unit cannot become stream-enabled under
    ///      the production sequence, wherever the gate sits.
    function _attemptEnable(Cfg memory c) internal returns (bool ok, Unit memory u) {
        u.def = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        if (c.cap != 0) u.def.setGlobalSpendCap(c.cap);
        u.sc = new GasStreamController(address(ownerAccount), address(registry));
        address defAddr = c.zeroDefender ? address(0) : address(u.def);
        try new GasPassPaymaster(ENTRYPOINT, address(registry), defAddr, address(u.sc), address(this), guardian, 900)
        returns (GasPassPaymaster pm_) {
            u.pm = pm_;
        } catch {
            return (false, u);
        }
        u.res = new SponsorshipReservation(address(registry), address(u.sc), address(u.pm), address(this));
        if (c.wireReservation) {
            try u.pm.setReservation(address(u.res)) {} catch {
                return (false, u);
            }
        }
        try u.pm.setStreamController(address(u.sc)) {} catch {
            return (false, u);
        }
        vm.deal(address(u.pm), 100 ether);
        u.pm.depositToEntryPoint(10 ether);
        u.id = u.def.policyId();
        // F-A latch (production sequence step): reverts unless the
        // defender leg holds; policy leg re-proved at setStream/bind.
        try u.pm.enableStreamBounds() {} catch {
            return (false, u);
        }
        SponsorshipPolicy memory p = _defaultPolicy(c.reqRes);
        p.paymaster = address(u.pm);
        p.maxSpendPerTx = c.maxSpend;
        p.perUserCap = c.perUser;
        p.sponsorBudget = c.budget;
        try registry.createPolicy(p) returns (bytes32 created) {
            if (created != u.id) return (false, u);
        } catch {
            return (false, u);
        }
        registry.authorizeUser(u.id, address(ownerAccount), 0);
        try registry.activatePolicy(u.id) {} catch {
            return (false, u);
        }
        vm.prank(address(ownerAccount));
        try u.sc.createStream(
            u.id, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        ) returns (bytes32 sid_) {
            u.sid = sid_;
        } catch {
            return (false, u);
        }
        vm.prank(address(ownerAccount));
        u.sc.setSpender(address(u.pm), true);
        try u.pm.setStream(u.id, address(ownerAccount), u.sid) {} catch {
            return (false, u);
        }
        vm.warp(block.timestamp + 100);
        u.sc.checkpointStream(u.sid); // accrued 0.1 ether
        try u.pm.setPolicyAllowed(u.id, true) {} catch {
            return (false, u);
        }
        u.res.setReserver(reserver, true);
        return (true, u);
    }

    function _unit(uint256 cap) internal returns (Unit memory u) {
        bool ok;
        (ok, u) = _attemptEnable(_compliant(cap));
        assertTrue(ok, "compliant unit must enable");
        assertEq(u.sc.accruedQuota(u.sid), 0.1 ether, "accrual fixture");
    }

    /// @dev Victim op declaring exactly the current POST_OP_GAS_FLOOR
    ///      (so a floor raise under F-C is priced in, not assumed).
    function _op(Unit memory u, uint256 nonce, uint256 fee) internal view returns (PackedUserOperation memory op) {
        bytes memory pmData = abi.encodePacked(
            address(u.pm),
            uint128(300_000),
            uint128(u.pm.POST_OP_GAS_FLOOR()),
            abi.encode(u.id, uint48(block.timestamp + 900))
        );
        op = PackedUserOperation({
            sender: address(ownerAccount),
            nonce: nonce,
            initCode: "",
            callData: _fooCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((fee << 128) | fee),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _worst(Unit memory u, uint256 fee) internal view returns (uint256) {
        // 100k call + 100k acct verification + 20k preVerification
        // + 300k pm verification + declared pm postOp floor.
        return (520_000 + u.pm.POST_OP_GAS_FLOOR()) * fee;
    }

    function _reserve(Unit memory u, PackedUserOperation memory op, uint256 fee, bytes32 sid) internal {
        bytes32 hash = _userOpHash(op);
        uint256 amount = _worst(u, fee);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), amount, sid, block.timestamp + 600);
    }

    function _tryReserve(Unit memory u, PackedUserOperation memory op, uint256 fee, bytes32 sid)
        internal
        returns (bool)
    {
        bytes32 hash = _userOpHash(op);
        uint256 amount = _worst(u, fee);
        vm.prank(reserver);
        try u.res.reserve(hash, u.id, address(ownerAccount), amount, sid, block.timestamp + 600) {
            return true;
        } catch {
            return false;
        }
    }

    /// @dev One reserved sponsored episode; returns (charged, settled)
    ///      where settled = streamPortion + basePortion.
    function _episode(Unit memory u, uint256 fee, bytes32 sid)
        internal
        returns (uint256 charged, uint256 settled, uint256 streamPortion)
    {
        PackedUserOperation memory op = _op(u, _nonce(address(ownerAccount)), fee);
        _reserve(u, op, fee, sid);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nReason) = _summarize(logs);
        assertTrue(successes[0], "episode settles");
        assertEq(nSpend, 1, "episode recorded");
        assertEq(nReason, 0, "no PostOpRevertReason");
        charged = costs[0];
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (, , uint256 sp, uint256 bp,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                streamPortion = sp;
                settled = sp + bp;
            }
        }
        assertGt(settled, 0, "settled cost nonzero");
    }

    // ================= F-B: bundle cannot exceed cap =================

    /// @notice POST-FIX FLIP of the pre-fix pin: 10 reserved
    ///         pause-fallback ops in ONE bundle, cap = 2x worst-case.
    ///         Pre-fix this bundle charged MORE than the cap
    ///         (validation is view; every op checked the same
    ///         pre-bundle spend — pinned 1.61-1.71x). With F-B the
    ///         aggregate reservation exposure is counted at
    ///         validation, so the bundle is rejected whole and
    ///         charges 0 (<= cap), with no recorded spend and no
    ///         unrecorded drain.
    function test_R23Proof_POSTFIX_bundleCannotOvershootCap() public {
        Unit memory u = _unit(0.00234 ether); // ~2x worst at 1 gwei, floor 650k
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        PackedUserOperation[] memory ops = new PackedUserOperation[](10);
        uint256 n0 = _nonce(address(ownerAccount));
        for (uint256 i = 0; i < 10; i++) {
            ops[i] = _op(u, n0 + i, 1 gwei);
            _reserve(u, ops[i], 1 gwei, u.sid);
        }
        vm.recordLogs();
        bool ok = _tryHandleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (, uint256[] memory costs, uint256 nSpend, uint256 nReason) = _summarize(logs);
        uint256 total = _sumCosts(costs);
        emit log_named_uint("POSTFIX bundle total charged (wei)", total);
        emit log_named_uint("POSTFIX defender cap (wei)", cap);
        assertFalse(ok, "POST-FIX: overshooting bundle rejected at validation");
        assertEq(nSpend, 0, "nothing recorded for rejected bundle");
        assertEq(nReason, 0, "no unrecorded drain");
        assertEq(depBefore - entryPoint.balanceOf(address(u.pm)), total, "deposit delta == total");
        assertLe(total, cap, "POST-FIX: bundle total within cap (F-B)");
    }

    /// @notice F-B proof: same bundle post-fix must charge <= cap
    ///         (whole-bundle validation revert charging 0 also
    ///         satisfies the bound; partial overshoot does not).
    function test_R23Proof_FB_bundleFallback_cannotExceedCap() public {
        Unit memory u = _unit(0.00234 ether);
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        PackedUserOperation[] memory ops = new PackedUserOperation[](10);
        uint256 n0 = _nonce(address(ownerAccount));
        for (uint256 i = 0; i < 10; i++) {
            ops[i] = _op(u, n0 + i, 1 gwei);
            _reserve(u, ops[i], 1 gwei, u.sid);
        }
        bool ok = _tryHandleOps(ops);
        uint256 charged = depBefore - entryPoint.balanceOf(address(u.pm));
        emit log_named_uint("FB bundle charged (wei)", charged);
        emit log_named_uint("FB cap (wei)", cap);
        emit log_named_string("FB bundle accepted", ok ? "yes" : "no (validation revert)");
        assertLe(charged, cap, "F-B: bundle total must not exceed cap");
        assertLe(registry.getPolicySpent(u.id), cap, "F-B: recorded spend within cap");
    }

    /// @notice F-B post-cancel variant: cancel + clear link, then a
    ///         10-op reserved bundle. Same bound.
    function test_R23Proof_FB_postCancelBundle_cannotExceedCap() public {
        Unit memory u = _unit(0.00234 ether);
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.cancelStream(u.sid);
        u.pm.clearStream(u.id, address(ownerAccount));
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        PackedUserOperation[] memory ops = new PackedUserOperation[](10);
        uint256 n0 = _nonce(address(ownerAccount));
        for (uint256 i = 0; i < 10; i++) {
            ops[i] = _op(u, n0 + i, 1 gwei);
            _reserve(u, ops[i], 1 gwei, bytes32(0));
        }
        _tryHandleOps(ops);
        uint256 charged = depBefore - entryPoint.balanceOf(address(u.pm));
        emit log_named_uint("FB post-cancel bundle charged (wei)", charged);
        assertLe(charged, cap, "F-B: post-cancel bundle must not exceed cap");
    }

    /// @notice Fuzz F-B: random bundle size / fee / cap multiple.
    ///         Charged total never exceeds cap.
    function testFuzz_R23Proof_FB_bundleBound(uint8 nRaw, uint8 feeRaw, uint8 capMultRaw) public {
        uint256 n = bound(uint256(nRaw), 2, 10);
        uint256 fee = bound(uint256(feeRaw), 1, 3) * 1 gwei;
        uint256 capMult = bound(uint256(capMultRaw), 1, 4);
        // Cap sized off a probe unit's floor so a floor raise is priced in.
        Unit memory u = _unit(capMult * (520_000 + 650_000) * fee);
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        PackedUserOperation[] memory ops = new PackedUserOperation[](n);
        uint256 n0 = _nonce(address(ownerAccount));
        for (uint256 i = 0; i < n; i++) {
            ops[i] = _op(u, n0 + i, fee);
            _reserve(u, ops[i], fee, u.sid);
        }
        _tryHandleOps(ops);
        uint256 charged = depBefore - entryPoint.balanceOf(address(u.pm));
        assertLe(charged, cap, "F-B fuzz: bundle charged <= cap");
        assertLe(registry.getPolicySpent(u.id), cap, "F-B fuzz: recorded <= cap");
    }

    // ================= cumulative bound, repeated episodes =================

    /// @notice Sequential post-cancel repetition under a configured
    ///         cap: cumulative charged AND recorded stay <= cap,
    ///         at least one episode settles, later ones reject.
    function test_R23Proof_cumulative_postCancelRepetition_boundedByCap() public {
        Unit memory u = _unit(0.00234 ether);
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.cancelStream(u.sid);
        u.pm.clearStream(u.id, address(ownerAccount));
        uint256 depStart = entryPoint.balanceOf(address(u.pm));
        uint256 settledCount;
        for (uint256 i = 0; i < 20; i++) {
            PackedUserOperation memory op = _op(u, _nonce(address(ownerAccount)), 1 gwei);
            if (!_tryReserve(u, op, 1 gwei, bytes32(0))) continue;
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            if (_tryHandleOps(ops)) settledCount++;
        }
        uint256 charged = depStart - entryPoint.balanceOf(address(u.pm));
        emit log_named_uint("cumulative post-cancel charged (wei)", charged);
        emit log_named_uint("cumulative episodes settled", settledCount);
        assertGt(settledCount, 0, "some episodes settle under cap");
        assertLt(settledCount, 20, "cap stops repetition");
        assertLe(charged, cap, "cumulative charged <= cap");
        assertLe(registry.getPolicySpent(u.id), cap, "cumulative recorded <= cap");
    }

    /// @notice Fuzz sequential cumulative bound over episodes/fees.
    function testFuzz_R23Proof_cumulativeBound(uint8 epRaw, uint8 feeRaw) public {
        uint256 episodes = bound(uint256(epRaw), 1, 12);
        uint256 fee = bound(uint256(feeRaw), 1, 5) * 1 gwei;
        Unit memory u = _unit(2 * (520_000 + 650_000) * fee);
        uint256 cap = u.def.globalSpendCap();
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 depStart = entryPoint.balanceOf(address(u.pm));
        for (uint256 i = 0; i < episodes; i++) {
            PackedUserOperation memory op = _op(u, _nonce(address(ownerAccount)), fee);
            if (!_tryReserve(u, op, fee, u.sid)) continue;
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            _tryHandleOps(ops);
            assertLe(depStart - entryPoint.balanceOf(address(u.pm)), cap, "cumulative <= cap at every step");
        }
        assertLe(registry.getPolicySpent(u.id), cap, "recorded <= cap");
    }

    /// @notice Repeated pause/unpause cycles: quota is monotonic
    ///         (never refunded), cumulative charged <= cap, and no
    ///         cycle re-creates spendable quota (no checkpoint warp).
    function test_R23Proof_pauseCycles_quotaMonotonic_cumulativeBounded() public {
        Unit memory u = _unit(0.02 ether);
        uint256 cap = u.def.globalSpendCap();
        uint256 depStart = entryPoint.balanceOf(address(u.pm));
        uint256 prevAccrued = u.sc.accruedQuota(u.sid);
        uint256 prevSpent = u.sc.getStream(u.sid).spent;
        for (uint256 i = 0; i < 8; i++) {
            vm.prank(address(ownerAccount));
            u.sc.pauseStream(u.sid);
            _episode(u, 2 gwei, u.sid); // distinct hash from the direct-postOp op
            vm.prank(address(ownerAccount));
            u.sc.unpauseStream(u.sid);
            uint256 accrued = u.sc.accruedQuota(u.sid);
            uint256 spent = u.sc.getStream(u.sid).spent;
            assertLe(accrued, prevAccrued, "quota never increases across fallback cycle");
            assertGe(spent, prevSpent, "stream spent monotonic");
            prevAccrued = accrued;
            prevSpent = spent;
        }
        assertLe(depStart - entryPoint.balanceOf(address(u.pm)), cap, "cycles cumulative <= cap");
        emit log_named_uint("pause cycles final accrued (wei)", prevAccrued);
        emit log_named_uint("pause cycles final stream spent (wei)", prevSpent);
    }

    // ================= F-C: quota debit exactness =================

    /// @notice F-C pause: fallback episode reduces accrued quota by
    ///         EXACTLY min(settled, accruedBefore); spent rises by
    ///         the same. No double exposure after unpause.
    function test_R23Proof_FC_pauseFallback_quotaDebitExact() public {
        Unit memory u = _unit(10 ether);
        uint256 accruedBefore = u.sc.accruedQuota(u.sid);
        uint256 spentBefore = u.sc.getStream(u.sid).spent;
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        (, uint256 settled,) = _episode(u, 10 gwei, u.sid);
        vm.prank(address(ownerAccount));
        u.sc.unpauseStream(u.sid);
        uint256 expectedDebit = settled < accruedBefore ? settled : accruedBefore;
        emit log_named_uint("FC pause settled (wei)", settled);
        emit log_named_uint("FC pause expected debit (wei)", expectedDebit);
        assertEq(u.sc.getStream(u.sid).spent - spentBefore, expectedDebit, "F-C: spent += min(settled, accrued)");
        assertEq(accruedBefore - u.sc.accruedQuota(u.sid), expectedDebit, "F-C: accrued -= min(settled, accrued)");
    }

    /// @notice F-C fuzz: exact debit over fees (incl. settled > a
    ///         small accrual via a fresh low-accrual stream is
    ///         covered by min(); here accrual 0.1 ether).
    function testFuzz_R23Proof_FC_quotaDebitExact(uint16 feeRaw) public {
        uint256 fee = bound(uint256(feeRaw), 1, 100) * 1 gwei;
        Unit memory u = _unit(100 ether);
        uint256 accruedBefore = u.sc.accruedQuota(u.sid);
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        (, uint256 settled,) = _episode(u, fee, u.sid);
        vm.prank(address(ownerAccount));
        u.sc.unpauseStream(u.sid);
        uint256 expectedDebit = settled < accruedBefore ? settled : accruedBefore;
        assertEq(accruedBefore - u.sc.accruedQuota(u.sid), expectedDebit, "F-C fuzz: exact quota debit");
    }

    /// @notice F-C revoke in-bundle: [revoke trigger, reserved victim]
    ///         — victim settles base-only AND quota is debited exact.
    function test_R23Proof_FC_revokeInBundle_quotaDebitExact() public {
        Unit memory u = _unit(10 ether);
        uint256 accruedBefore = u.sc.accruedQuota(u.sid);
        uint256 n0 = _nonce(address(ownerAccount));
        PackedUserOperation memory victim = _op(u, n0 + 1, 10 gwei);
        _reserve(u, victim, 10 gwei, u.sid);
        bytes memory revokeCall = _execCalldata(
            address(u.sc), abi.encodeWithSelector(GasStreamController.setSpender.selector, address(u.pm), false)
        );
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = _buildPlainOp(address(ownerAccount), n0, revokeCall, 300_000, 1 gwei);
        ops[1] = victim;
        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes,, uint256 nSpend, uint256 nReason) = _summarize(logs);
        assertTrue(successes[1], "revoke-fallback victim settles");
        assertEq(nSpend, 1, "recorded");
        assertEq(nReason, 0, "no PostOpRevertReason");
        uint256 settled;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (, , uint256 sp, uint256 bp,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                settled = sp + bp;
            }
        }
        uint256 expectedDebit = settled < accruedBefore ? settled : accruedBefore;
        emit log_named_uint("FC revoke settled (wei)", settled);
        assertEq(accruedBefore - u.sc.accruedQuota(u.sid), expectedDebit, "F-C revoke: exact quota debit");
    }

    /// @notice No double exposure end-to-end: pause-fallback debit +
    ///         a later honest stream episode together never debit
    ///         more than the accrual, and spent accounts for both.
    function test_R23Proof_FC_noDoubleExposure_pauseThenHonest() public {
        Unit memory u = _unit(10 ether);
        uint256 accrued0 = u.sc.accruedQuota(u.sid);
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        (, uint256 settledFallback,) = _episode(u, 10 gwei, u.sid);
        vm.prank(address(ownerAccount));
        u.sc.unpauseStream(u.sid);
        (, , uint256 honestStreamPortion) = _episode(u, 10 gwei, u.sid);
        uint256 spent = u.sc.getStream(u.sid).spent;
        uint256 fallbackDebit = settledFallback < accrued0 ? settledFallback : accrued0;
        assertEq(spent, fallbackDebit + honestStreamPortion, "spent = fallback debit + honest portion");
        assertLe(spent, accrued0, "total stream debit never exceeds accrual");
        assertEq(u.sc.accruedQuota(u.sid), accrued0 - spent, "accrued reconciles exactly");
    }

    /// @notice debitFallback (F-C entry) must reject non-paymaster
    ///         callers. Low-level so it compiles pre-fix (where the
    ///         selector simply does not exist — vacuous then, real
    ///         auth check post-fix; labelled as such).
    function test_R23Proof_FC_debitFallback_unauthorizedCallersRejected() public {
        Unit memory u = _unit(10 ether);
        bytes memory cd = abi.encodeWithSignature("debitFallback(bytes32,uint256)", u.sid, 0.01 ether);
        vm.prank(mallory);
        (bool okMallory,) = address(u.sc).call(cd);
        assertFalse(okMallory, "mallory cannot debitFallback");
        vm.prank(address(ownerAccount));
        (bool okOwner,) = address(u.sc).call(cd);
        assertFalse(okOwner, "stream owner cannot debitFallback directly");
        assertEq(u.sc.getStream(u.sid).spent, 0, "no debit landed");
        assertEq(u.sc.accruedQuota(u.sid), 0.1 ether, "quota untouched");
    }

    // ================= F-A: stream-enable gate =================

    function test_R23Proof_FA_gate_capOff_rejected() public {
        Cfg memory c = _compliant(0);
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with defender cap OFF");
    }

    function test_R23Proof_FA_gate_noMandatoryReservation_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.reqRes = false;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable without mandatory reservation");
    }

    function test_R23Proof_FA_gate_unlimitedMaxSpend_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.maxSpend = 0;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with maxSpendPerTx unlimited");
    }

    function test_R23Proof_FA_gate_unlimitedPerUserCap_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.perUser = 0;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with perUserCap unlimited");
    }

    function test_R23Proof_FA_gate_unlimitedBudget_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.budget = 0;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with sponsorBudget unlimited");
    }

    function test_R23Proof_FA_gate_zeroDefender_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.zeroDefender = true;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with no defender");
    }

    function test_R23Proof_FA_gate_reservationUnwired_rejected() public {
        Cfg memory c = _compliant(1 ether);
        c.wireReservation = false;
        (bool ok,) = _attemptEnable(c);
        assertFalse(ok, "F-A: streams must not enable with reservation layer unwired");
    }

    function test_R23Proof_FA_compliantUnit_enables() public {
        (bool ok, Unit memory u) = _attemptEnable(_compliant(1 ether));
        assertTrue(ok, "compliant unit enables (gate is not a blanket ban)");
        assertEq(u.pm.streamOf(u.id, address(ownerAccount)), u.sid, "stream linked");
    }

    /// @notice Bypass after enable: cap removal, defender/stream
    ///         re-point, and live-link clear must all fail while live.
    function test_R23Proof_FA_bypassAfterEnable_blocked() public {
        Unit memory u = _unit(1 ether);
        vm.expectRevert();
        u.def.setGlobalSpendCap(0);
        vm.expectRevert();
        u.pm.setDefender(address(0));
        vm.expectRevert();
        u.pm.setStreamController(address(0));
        vm.expectRevert();
        u.pm.setReservation(address(0));
        vm.expectRevert();
        u.pm.clearStream(u.id, address(ownerAccount));
        assertEq(u.def.globalSpendCap(), 1 ether, "cap intact");
        assertEq(u.pm.streamOf(u.id, address(ownerAccount)), u.sid, "link intact");
    }

    // ================= CH-48 stipend / floor measurement =================

    /// @notice CH-48: validation + pause-fallback postOp (incl. F-C
    ///         debit post-fix) measured directly; both must fit
    ///         their floors. Also an op declaring exactly the floor
    ///         settles recorded through handleOps.
    function test_R23Proof_CH48_fallbackPostOpAndValidation_underFloors() public {
        Unit memory u = _unit(10 ether);
        // Direct validate/postOp measurement is a prank-sim: the
        // EntryPoint never deducts the prefund, so the simulated
        // settlement would leave an unaccounted surplus that halts
        // the next validation. Snapshot and revert the measurement;
        // the integration episode below runs on clean state.
        uint256 snap = vm.snapshotState();
        PackedUserOperation memory op = _op(u, _nonce(address(ownerAccount)), 1 gwei);
        _reserve(u, op, 1 gwei, u.sid);
        bytes32 hash = _userOpHash(op);
        uint256 maxCost = _worst(u, 1 gwei);

        vm.prank(ENTRYPOINT);
        uint256 g0 = gasleft();
        (bytes memory ctx,) = u.pm.validatePaymasterUserOp(op, hash, 0); // prank-sim: no prefund deducted (CH-48 rig convention)
        uint256 vGas = g0 - gasleft();
        emit log_named_uint("CH48 validation gas (fallback-capable op)", vGas);
        emit log_named_uint("CH48 validation floor", u.pm.VALIDATION_GAS_FLOOR());
        assertLt(vGas, u.pm.VALIDATION_GAS_FLOOR(), "validation under floor");

        // Pause between validation and postOp: the F-C path.
        vm.prank(address(ownerAccount));
        u.sc.pauseStream(u.sid);
        uint256 actual = maxCost - u.pm.POST_OP_GAS_FLOOR() * 1 gwei;
        vm.prank(ENTRYPOINT);
        g0 = gasleft();
        u.pm.postOp(PostOpMode.opSucceeded, ctx, actual, 1 gwei);
        uint256 pGas = g0 - gasleft();
        emit log_named_uint("CH48 fallback postOp gas", pGas);
        emit log_named_uint("CH48 postOp floor", u.pm.POST_OP_GAS_FLOOR());
        emit log_named_uint("CH48 postOp margin (gas)", u.pm.POST_OP_GAS_FLOOR() - pGas);
        assertLt(pGas, u.pm.POST_OP_GAS_FLOOR(), "fallback postOp under floor");
        assertTrue(vm.revertToState(snap), "revert prank-sim measurement");

        // Integration: floor-declaring op settles recorded.
        _episode(u, 2 gwei, u.sid);
    }
}
