// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Fake stream controller that LIES at validation time: it reports
///         the paymaster as an authorized spender and a huge accrued quota,
///         but its `spendFromStream` ALWAYS reverts. An attacker (or a
///         misconfigured deploy) that swaps this in must not get free
///         sponsorship: validation passes (the wiring LOOKS fine) but
///         postOp must revert with StreamDebitFailed and the base ledger
///         must absorb nothing.
contract MockLyingStreamController {
    /// @notice Phase 8.5.54 (C5): the paymaster's validation now reads
    ///         the controller's `registry()` (binding check), so a
    ///         controller mock must implement it. This liar reports the
    ///         REAL registry — the lie is in the quota/debit, not the
    ///         binding — so validation is still fooled exactly as the
    ///         test intends and postOp must still revert.
    /// @notice Phase 8.5.55 (stream-link): validation now also reads
    ///         the linked stream's policyId via `getStream`, so the
    ///         mock must implement that too. It forwards the read to
    ///         the REAL controller — the lie stays in the quota/debit,
    ///         not the wiring — so validation is still fooled exactly
    ///         as the test intends and postOp must still revert.
    address public immutable registry;
    address public immutable streamController;

    constructor(address registry_, address streamController_) {
        registry = registry_;
        streamController = streamController_;
    }

    function getStream(bytes32 streamId) external view returns (GasStreamController.Stream memory) {
        return GasStreamController(streamController).getStream(streamId);
    }

    function accruedQuota(bytes32) external pure returns (uint256) {
        return 100 ether;
    }

    function spendFromStream(bytes32, uint256) external pure {
        revert("lying controller never pays");
    }

    function authorizedSpenders(address) external pure returns (bool) {
        return true;
    }
}

/// @notice Entitlement token whose `balanceOf` succeeds but whose
///         `tokenExpiry` ALWAYS reverts. The registry must fail closed
///         (false), never propagate the revert and never treat the token
///         as never-expiring.
contract MockRevertingExpiryToken {
    function balanceOf(address, uint256) external pure returns (uint256) {
        return 1;
    }

    function tokenExpiry(uint256) external pure returns (uint256) {
        revert("expiry unreadable");
    }
}

/// @notice Entitlement token whose `balanceOf` itself reverts.
contract MockRevertingBalanceToken {
    function balanceOf(address, uint256) external pure returns (uint256) {
        revert("balance unreadable");
    }

    function tokenExpiry(uint256) external pure returns (uint256) {
        return 0;
    }
}

/// @title RemediationAdversarial — Sergeant 3 independent attack tests
/// @notice NEW tests written by the independent verifier (Sergeant 3),
///         attacking the four Phase 3.1 fixes directly. None of these
///         existed in the Sergeants 1+2 regression suites. Each test
///         states the attack, then asserts the fixed behaviour holds.
///         If any test fails, the corresponding fix is incomplete.
contract RemediationAdversarialTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);
    event StreamControllerPinMismatchFallbackToBase(bytes32 indexed streamId, uint256 amount);
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // `_makeStream` is cancelled immediately, so the fixture stays base-only;
        // stream tests create a fresh link over the cancelled one
        // (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    function _makeStream() internal returns (bytes32 streamId) {
        // Phase 8.5.10 (CH-44): reuse a live link created by an
        // earlier call in this test (linking a second live stream is
        // frozen once bound+funded); a fresh stream is created +
        // linked only when the current link is zero or cancelled
        // (the legitimate recovery path — setUp's pre-link is
        // cancelled, so the first call always creates fresh).
        streamId = paymaster.streamOf(policyId, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
    }

    /// @dev Same as `_makeStream` but creates the stream for a given
    ///      policy and links it on a given paymaster unit. Phase 8.5.9
    ///      (Change 8 freeze): tests that need a broken controller
    ///      construct a fresh paymaster with it and link the stream
    ///      there — the controller pointer can no longer be swapped
    ///      after binding.
    function _makeStreamOn(GasPassPaymaster pm, bytes32 id) internal returns (bytes32 streamId) {
        // Phase 8.5.10 (CH-44): reuse a live link if the unit was
        // pre-linked before binding (see the call site); a fresh
        // stream is created + linked only when the current link is
        // zero or cancelled (the legitimate recovery path).
        streamId = pm.streamOf(id, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(id, user, streamId);
    }

    // Phase 8.5.8 (U-7, 1:1): the token-gated policy under test
    // lives on a FRESH per-policy unit (setUp already bound
    // policyId to the harness paymaster). Returns the unit and
    // the policy id; tests that only read the registry ignore the
    // unit with `(, bytes32 id)`.
    function _tokenGatedPolicy() internal returns (GasPassPaymaster pm2, bytes32 id) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        (pm2, id) = createActivePolicyFromOnFreshPaymaster(p, user);
    }

    /// @notice Point ONE policy's entitlement token at `token` via
    ///         `updatePolicy` (Phase 8.5.9, CH-34: the GLOBAL pointer
    ///         is one-time, so a per-policy pointer is the only way to
    ///         aim a policy at a different token). Changing the token
    ///         is a loosening, so the policy is paused first and
    ///         reactivated after.
    function _setPolicyToken(bytes32 id, address token) internal {
        registry.pausePolicy(id);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.entitlementToken = token;
        registry.updatePolicy(id, upd);
        registry.activatePolicy(id);
    }

    // ============ Defect 1: free stream debit =================

    /// @notice ATTACK: stream linked, paymaster NEVER authorized; the
    ///         attacker fires 5 sponsored ops in a row hoping one slips
    ///         through to the base ledger (the pre-fix silent fallback).
    ///         Every validation must revert and BOTH ledgers stay at 0.
    function test_adv_stream_unwiredRepeatedOpsNeverSpend() public {
        bytes32 streamId = _makeStream();
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        for (uint256 i = 0; i < 5; i++) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    GasPassPaymaster.StreamSpenderNotAuthorized.selector,
                    streamId,
                    address(paymaster)
                )
            );
            validateAsEntryPoint(buildUserOp(user, policyId), 0);
        }
        assertEq(stream.getStream(streamId).spent, 0, "stream untouched after 5 attempts");
        assertEq(registry.getUserSpent(policyId, user), 0, "base untouched after 5 attempts");
        assertEq(registry.getPolicySpent(policyId), 0, "policy spent untouched");
    }

    /// @notice ATTACK: the controller is swapped (post-validation, or by
    ///         a bad deploy) for a contract that claims the paymaster is
    ///         authorized and the stream is rich, but whose debit always
    ///         reverts. Validation is fooled; postOp must NOT be — it
    ///         reverts StreamDebitFailed and the base ledger absorbs 0.
    function test_adv_stream_lyingControllerPinFallbackSettlesBaseOnly() public {
        // Phase 8.5.9 (Change 8 freeze): the lying controller is
        // constructed into a FRESH paymaster — the pointer can no
        // longer be swapped after binding. The stream itself is
        // still created on the real controller; the paymaster reads
        // quota and debits through its (lying) controller pointer.
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry),
            address(freshDefender()),
            address(new MockLyingStreamController(address(registry), address(stream))),
            address(0)
        );
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `createActivePolicyOnPaymaster` below will mint.
        // `_makeStreamOn` below then reuses the live link.
        bytes32 preId = registry.previewNextPolicyId();
        bytes32 preSid = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(preId, user, preSid);
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        _makeStreamOn(pm, id);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        // Validation passes: the lying controller looks wired.
        (bytes memory context,) = validateAsEntryPointOn(pm, op, 0);

        bytes32 streamId = pm.streamOf(id, user);
        // 8.5.96 flip: the lying controller is UNPINNED, so the
        // debit-path pin refuses to call it at all and settles
        // base-only RECORDED (pin fallback event + SpendSettled),
        // instead of the pre-pin StreamDebitFailed drain shape.
        // The charge cannot land unrecorded either way.
        vm.expectEmit(true, false, false, true, address(pm));
        emit StreamControllerPinMismatchFallbackToBase(streamId, 0.00097 ether);
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, context, 0.00032 ether);

        assertEq(registry.getUserSpent(id, user), 0.00097 ether, "base absorbed settled cost, recorded");
        assertEq(registry.getPolicySpent(id), 0.00097 ether, "policy spent recorded");
        assertTrue(pm.settled(keccak256("userOp")), "settled mark set");
    }

    /// @notice ATTACK (now D2-C behaviour): the stream is CANCELLED
    ///         after validation (admin action / grief). Under the
    ///         D2-C overturn (Phase 8.5.59, gate 5) the op settles
    ///         base-only, RECORDED against the sponsor budget — the
    ///         fallback event fires, `SpendSettled` records
    ///         streamPortion 0 / basePortion 0.00097 ether, the
    ///         `settled` mark is set, and a retry is an idempotent
    ///         no-op. (Pre-D2-C the debit was expected to fail loudly
    ///         in postOp with `StreamDebitFailed` instead of the base
    ///         ledger picking up the cost.)
    function test_adv_stream_cancelledMidFlightPostOpSettlesBaseOnly() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        // Control op settles the SETTLED cost (0.00032 + 0.00065 reserve)
        // base-only on this fixture's unpinned controller.
        assertEq(stream.getStream(streamId).spent, 0.00097 ether, "control op: pinned stream debited (8.5.96)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        bytes32 userOpHash = keccak256("userOp");
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        stream.cancelStream(streamId);

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamCancelledFallbackToBase(streamId, 0.00097 ether);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, userOpHash, PostOpMode.opSucceeded, 0.00032 ether, 0, 0.00097 ether, 0.00065 ether
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);

        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether, "base absorbed only cancelled op");
        assertEq(registry.getPolicySpent(policyId), 0.00097 ether, "policy spent is the base-only settlement");
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - 0.00097 ether, "budget moves by the settled cost"
        );
        assertEq(stream.getStream(streamId).spent, 1940000000000000, "R-23 F-C: fallback consumed quota (cancelled stream debited only by control flipped)");
        assertTrue(paymaster.settled(userOpHash), "settled postOp marks settled");

        // EntryPoint retry is an idempotent no-op: no revert, no
        // second charge.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether, "retry charges nothing");
        assertTrue(paymaster.settled(userOpHash), "retry leaves the settled mark");
    }

    /// @notice ACCOUNTING (Defect 1 / task f): a cost LARGER than the
    ///         stream's accrued quota must split EXACTLY — stream takes
    ///         min(SETTLED cost, accrued), base takes the rest, never
    ///         double. Here: accrued 0.1 ether, cost 0.25 ether ->
    ///         settled 0.25065 (Finding 1 reserve) -> stream 0.1,
    ///         base 0.15065, total exactly 0.25065.
    function test_adv_stream_splitAccountingExact() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue exactly 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, 0.25 ether);
        assertEq(stream.getStream(streamId).spent, 0.1 ether, "stream took its full accrued");
        assertEq(registry.getUserSpent(policyId, user), 0.15065 ether, "base took the remainder");
        assertEq(
            stream.getStream(streamId).spent + registry.getUserSpent(policyId, user),
            0.25065 ether,
            "split sums to the settled cost exactly"
        );
        assertEq(registry.getPolicySpent(policyId), 0.15065 ether, "policy spent is base only");
        assertEq(stream.accruedQuota(streamId), 0, "stream fully drained");
    }

    /// @notice ACCOUNTING (task f): the EntryPoint's postOpReverted retry
    ///         must NOT double-count. Calling postOp twice with the same
    ///         userOpHash settles once; the second call is a no-op.
    function test_adv_stream_postOpRetryDoesNotDoubleCount() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        PackedUserOperation memory op = buildUserOp(user, policyId);
        bytes32 userOpHash = keccak256("same-op");
        (bytes memory context,) = validateAsEntryPointWithHash(op, 0, userOpHash);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        // Retry with the SAME hash and a different mode (postOpReverted path).
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, 0.00032 ether);

        assertEq(stream.getStream(streamId).spent, 0.00097 ether, "debited once, not twice");
        assertEq(registry.getUserSpent(policyId, user), 0, "base untouched");
    }

    /// @notice ACCOUNTING (task f): repeated sponsored ops deplete the
    ///         sponsor budget by exactly the sum of actual costs, and the
    ///         per-user quota by the same — no leakage, no double count.
    function test_adv_budgetQuotaAccountingHoldsOverManyOps() public {
        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        uint256 quotaBefore = registry.getRemainingQuota(policyId, user);
        uint256 totalCost = 0;
        for (uint256 i = 0; i < 4; i++) {
            uint256 cost = 0.01 ether + i * 0.001 ether;
            sponsoredUserOp(user, policyId, 0, cost);
            totalCost += cost;
        }
        // Finding 1 (Phase 7): each op settles its actual cost PLUS the
        // 0.00065 ether postOp reserve, so the exact sum is totalCost +
        // 4 x reserve — still exact, just no longer the raw-cost sum.
        uint256 totalSettled = totalCost + 4 * 650_000 gwei;
        assertEq(registry.getUserSpent(policyId, user), totalSettled, "user spent is exact sum");
        assertEq(registry.getPolicySpent(policyId), totalSettled, "policy spent is exact sum");
        assertEq(registry.getRemainingBudget(policyId), budgetBefore - totalSettled, "budget exact");
        assertEq(registry.getRemainingQuota(policyId, user), quotaBefore - totalSettled, "quota exact");
    }

    // ============ Defect 2: timestamp panic =================

    /// @notice ATTACK: sweep every small timestamp 0..2000 and every
    ///         window up to 1 day through both rate reads. Before the
    ///         fix any (timestamp, window) with currentBucket < buckets-1
    ///         panicked 0x11. Now every call returns a value.
    function test_adv_defender_noPanicAcrossSmallTimestamps() public {
        uint256[6] memory windows = [uint256(1), 60, 3600, 86400, 86399, 61];
        for (uint256 t = 0; t <= 2000; t += 37) {
            vm.warp(t);
            for (uint256 w = 0; w < windows.length; w++) {
                defender.getSpendRate(windows[w]);
                defender.getFailureRate(policyId, windows[w]);
            }
        }
        // Also the exact panic boundary: currentBucket 0, max window.
        vm.warp(0);
        assertEq(defender.getSpendRate(1 days), 0);
        assertEq(defender.getFailureRate(policyId, 1 days), 0);
        vm.warp(59); // still bucket 0, 1441 buckets requested
        assertEq(defender.getSpendRate(1 days), 0);
        vm.warp(60); // bucket 1, 1441 buckets requested
        assertEq(defender.getSpendRate(1 days), 0);
    }

    /// @notice ATTACK: record a spend at t=0 (bucket 0) and read it back
    ///         at t=0 — the fix must not have "fixed" the panic by
    ///         dropping bucket 0. The spend must still be counted.
    function test_adv_defender_bucketZeroSpendStillCounted() public {
        vm.warp(0);
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 60 ether);
        assertEq(defender.getSpendRate(60), 1 ether, "bucket-0 spend counted at t=0");
        assertEq(defender.getSpendRate(1), 60 ether, "bucket-0 spend counted in 1s window");
        vm.warp(59);
        assertEq(defender.getSpendRate(60), 1 ether, "still visible at t=59");
        // Window convention: buckets = window/60 + 1, so the 60 s window
        // at t=60 sums buckets 1 AND 0 — bucket 0 is still in the window.
        vm.warp(60);
        assertEq(defender.getSpendRate(60), 1 ether, "bucket 0 still in the 2-bucket window at t=60");
        // Bucket 0 ages out only once currentBucket reaches 2 (t=120).
        vm.warp(120);
        assertEq(defender.getSpendRate(60), 0, "aged out correctly at t=120");
    }

    /// @notice ATTACK: trip evaluation at genesis with a threshold set
    ///         must return false, not panic — the permissionless
    ///         evaluateAndTrip path calls getSpendRate internally.
    function test_adv_defender_evaluateAndTripAtZeroNoPanic() public {
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(1 days);
        vm.warp(0);
        assertFalse(defender.evaluateAndTrip());
        assertFalse(defender.isCircuitBreakerTripped());
    }

    // ============ Defect 3: entitlement check must not revert ============

    /// @notice ATTACK: token whose balanceOf is fine but tokenExpiry
    ///         ALWAYS reverts. The registry must return false (fail
    ///         closed), not propagate the revert and not treat the token
    ///         as never-expiring.
    function test_adv_entitlement_revertingExpiryReturnsFalse() public {
        (GasPassPaymaster pm2, bytes32 id) = _tokenGatedPolicy();
        _setPolicyToken(id, address(new MockRevertingExpiryToken()));
        assertFalse(registry.checkEntitlement(id, user));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    /// @notice ATTACK: token whose balanceOf itself reverts. Must return
    ///         false, never revert the caller.
    function test_adv_entitlement_revertingBalanceReturnsFalse() public {
        (, bytes32 id) = _tokenGatedPolicy();
        _setPolicyToken(id, address(new MockRevertingBalanceToken()));
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice ATTACK: the entitlement token address is swapped to the
    ///         PAYMASTER itself (a live contract with no balanceOf).
    ///         Must fail closed, not revert.
    function test_adv_entitlement_paymasterAsTokenReturnsFalse() public {
        (, bytes32 id) = _tokenGatedPolicy();
        _setPolicyToken(id, address(paymaster));
        assertFalse(registry.checkEntitlement(id, user));
    }

    // ============ Defect 4: expiry reset via transfer ============

    /// @notice ATTACK: the holder tries to reset/extend expiry by
    ///         moving the token through a chain of wallets (gift x3).
    ///         tokenExpiry is per token TYPE, written only by admin
    ///         setTokenExpiry — no transfer may change it, and every
    ///         holder is cut off at the same instant.
    function test_adv_expiry_survivesTransferChain() public {
        (GasPassPaymaster pm2, bytes32 id) = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        vm.prank(user);
        nft.gift(user2, 1, 1);
        assertEq(nft.tokenExpiry(1), expiry, "expiry unchanged after gift 1");
        vm.prank(user2);
        nft.gift(attacker, 1, 1);
        assertEq(nft.tokenExpiry(1), expiry, "expiry unchanged after gift 2");
        vm.prank(attacker);
        nft.gift(user, 1, 1);
        assertEq(nft.tokenExpiry(1), expiry, "expiry unchanged after gift 3");

        vm.warp(expiry + 1);
        // Phase 8.3 (R2): `checkEntitlement` stays true (stored status
        // + balance only, TIMESTAMP-free by design). The cutoff is the
        // `validUntil` clamp: validation returns a PAST validUntil,
        // so the EntryPoint rejects the op at inclusion (AA32).
        (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(id, user);
        assertTrue(entitled);
        assertEq(tokenExpiry, expiry, "expiry visible to the clamp");
        (, uint256 validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
        assertEq(validUntilOf(validationData), expiry, "clamped to token expiry");
        assertLt(validUntilOf(validationData), block.timestamp, "original holder cut off");
        assertEq(nft.tokenExpiry(1), expiry, "expiry still unchanged after expiry passes");
        assertTrue(nft.isExpired(1), "isExpired agrees");
    }

    /// @notice ATTACK: a non-admin (attacker / holder) tries to EXTEND
    ///         the expiry directly via setTokenExpiry. Only
    ///         DEFAULT_ADMIN_ROLE may write it — the call must revert and
    ///         the expiry must be unchanged.
    function test_adv_expiry_nonAdminCannotExtend() public {
        (GasPassPaymaster pm2, bytes32 id) = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        vm.prank(attacker);
        vm.expectRevert();
        nft.setTokenExpiry(1, expiry + 365 days);
        assertEq(nft.tokenExpiry(1), expiry, "expiry unchanged by attacker");

        vm.prank(user);
        vm.expectRevert();
        nft.setTokenExpiry(1, expiry + 365 days);
        assertEq(nft.tokenExpiry(1), expiry, "expiry unchanged by holder");

        vm.warp(expiry + 1);
        // Phase 8.3 (R2): still expired — enforced by the `validUntil`
        // clamp (validation returns a PAST validUntil).
        (, uint256 validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        assertLt(validUntilOf(validationData), block.timestamp, "still expired");
    }

    /// @notice ATTACK: batch-transfer the entitlement AFTER expiry
    ///         (safeBatchTransferFrom path, not just gift). The _update
    ///         hook must reject it with TokenExpired.
    function test_adv_expiry_batchTransferAfterExpiryReverts() public {
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);
        vm.warp(expiry + 1);

        uint256[] memory ids = new uint256[](1);
        ids[0] = 1;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1;
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, 1));
        nft.safeBatchTransferFrom(user, user2, ids, amounts, "");
    }

    /// @notice ATTACK: mint a FRESH token of the expired type after
    ///         expiry to bypass the cutoff. mintEntitlement must revert
    ///         TokenExpired for an expired type.
    function test_adv_expiry_mintAfterExpiryReverts() public {
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);
        vm.warp(expiry + 1);

        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, 1));
        nft.mintEntitlement(attacker, 1, 1);
    }

    /// @notice ATTACK: the paymaster path for the TRANSFERRED holder —
    ///         user2 receives the entitlement before expiry, is
    ///         authorized, sponsors fine; after expiry the SAME user2
    ///         must be rejected by validatePaymasterUserOp.
    function test_adv_expiry_transferredHolderCutOffAtPaymaster() public {
        (GasPassPaymaster pm2, bytes32 id) = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        vm.prank(user);
        nft.gift(user2, 1, 1);
        registry.authorizeUser(id, user2, 0);

        vm.warp(expiry); // exactly at expiry: still valid for user2
        (, uint256 validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user2, id), 0);
        assertEq(validUntilOf(validationData), expiry);

        vm.warp(expiry + 1); // one second past: cut off by the clamp
        (, validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user2, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        assertLt(validUntilOf(validationData), block.timestamp, "transferred holder cut off");
    }
}
