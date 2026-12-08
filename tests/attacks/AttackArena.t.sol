// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Attack Arena — ALL 10 scenarios from ARCHITECTURE.md §5.1.
/// @dev Every test asserts a REAL revert reason or a REAL state change.
///      No faked rejections, no manufactured transaction hashes. The
///      attacker is a distinct address (`attacker`) that is authorized
///      on the policy where the scenario needs an authorized-but-hostile
///      user, and unauthorized where the scenario tests the auth gate.
contract AttackArenaTest is GasPassHarness {
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000); // realistic timestamp (defender underflow)
        // Phase 8.5.10 (CH-44): the attacker's stream link must
        // precede binding+funding (setStream freezes once bound+funded),
        // so it is created + linked HERE, against the defender's
        // previewed policy id, before the binding below.
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, attacker, 0.001 ether, 1 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, attacker, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
        registry.authorizeUser(policyId, attacker, 0);
        registry.authorizeUser(policyId, user2, 0);
    }

    // --- (1) Quota exhaustion -------------------------------------------
    // Attacker drains their per-user quota, then keeps submitting: the
    // next validation MUST revert instead of sponsoring beyond the cap.
    function test_attack1_quotaExhaustion() public {
        SponsorshipPolicy memory p = defaultPolicy();
        // Finding 1 (Phase 7): each op settles 0.00097 ether (0.00032
        // actual + 0.00065 postOp reserve) and the worst case is
        // 0.00117 ether, so the cap is sized for 3 settled ops
        // (3 x 0.00097 = 0.00291, 0.00059 left — below one more worst
        // case). (Phase 8.5.1: the 650k floor raised settled-per-op
        // 0.00092 -> 0.00097, so the old 0.003 cap admitted only 2
        // validations, not 3.)
        p.perUserCap = 0.0035 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, attacker);
        for (uint256 i = 0; i < 3; i++) {
            sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        }
        assertEq(registry.getRemainingQuota(id, attacker), 0.00059 ether);
        // 4th op needs 0.00117 ether worst-case > 0.00059 remaining.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientQuota.selector, 1_170_000 gwei, 0.00059 ether
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0);
        assertEq(registry.getUserSpent(id, attacker), 0.00291 ether);
    }

    // --- (2) Rapid transaction spam --------------------------------------
    // Attacker fires ops as fast as possible; the per-policy tx-count
    // cap (and daily limit) must stop them after N.
    function test_attack2_rapidTxSpam() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.txCountCap = 3;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, attacker);
        for (uint256 i = 0; i < 3; i++) {
            sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        }
        assertEq(registry.getUserTxCount(id, attacker), 3);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, attacker)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0);

        // Daily limit is a second, independent brake.
        SponsorshipPolicy memory p2 = defaultPolicy();
        p2.dailyTxLimit = 2;
        // Phase 8.5.8 (U-7, 1:1): a second fresh per-policy unit.
        (GasPassPaymaster pm3, bytes32 id2) = createActivePolicyFromOnFreshPaymaster(p2, attacker);
        sponsoredUserOpOn(pm3, attacker, id2, 0, 0.00032 ether);
        sponsoredUserOpOn(pm3, attacker, id2, 0, 0.00032 ether);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id2, attacker)
        );
        validateAsEntryPointOn(pm3, buildUserOpForPaymaster(address(pm3), attacker, id2), 0);
        // ...but the limit is per-day: tomorrow the attacker may try again
        // — after the stored day epoch is rolled over (Phase 8.3, R5;
        // warp alone no longer resets the bucket).
        vm.warp(block.timestamp + 1 days);
        registry.rollover();
        validateAsEntryPointOn(pm3, buildUserOpForPaymaster(address(pm3), attacker, id2), 0);
    }

    // --- (3) Oversized gas request ---------------------------------------
    // Attacker asks for more gas than the policy allows (Pharos charges
    // by gas_limit, so an unbounded limit is unbounded sponsor cost).
    function test_attack3_oversizedGasRequest() public {
        // Total limit 500_001 > maxGasPerTx 500_000: one wei over.
        PackedUserOperation memory op = buildUserOpWithGas(
            attacker, policyId, 300_001, 150_000, 50_000, 1 gwei, 1 gwei
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GasBoundExceeded.selector, 500_001, 500_000
            )
        );
        validateAsEntryPoint(op, 0);

        // Absurd request: 2,000,000 call gas.
        op = buildUserOpWithGas(attacker, policyId, 2_000_000, 100_000, 20_000, 1 gwei, 1 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GasBoundExceeded.selector, 2_120_000, 500_000
            )
        );
        validateAsEntryPoint(op, 0);

        // Component cap breach even when the total is in bound.
        op = buildUserOpWithGas(attacker, policyId, 300_001, 100_000, 20_000, 1 gwei, 1 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.CallGasLimitExceeded.selector, 300_001, 300_000
            )
        );
        validateAsEntryPoint(op, 0);
    }

    // --- (4) Unauthorized wallet -----------------------------------------
    // A wallet that was never authorized (or was revoked) gets nothing.
    function test_attack4_unauthorizedWallet() public {
        address stranger = makeAddr("stranger");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UserNotAuthorized.selector, policyId, stranger
            )
        );
        validateAsEntryPoint(buildUserOp(stranger, policyId), 0);

        // Revocation is live: authorize, spend once, revoke, retry.
        registry.authorizeUser(policyId, stranger, 0);
        validateAsEntryPoint(buildUserOp(stranger, policyId), 0);
        registry.revokeAuthorization(policyId, stranger);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UserNotAuthorized.selector, policyId, stranger
            )
        );
        validateAsEntryPoint(buildUserOp(stranger, policyId), 0);
    }

    // --- (5) Replay attempt ----------------------------------------------
    // The paymaster's validation is stateless (no nonce is consumed
    // there — the EntryPoint nonce is the replay defence, and there is
    // no local EntryPoint). What the paymaster DOES guarantee is that
    // postOp is idempotent per userOpHash: settling the same op twice
    // must not double-charge. And paymasterData binds the op to one
    // policy/user: swapping the sender after validation changes the
    // context, so the replayed context does not settle for the other user.
    function test_attack5_replayAttempt() public {
        PackedUserOperation memory op = buildUserOp(attacker, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        // Settled = 0.00032 actual + 0.00065 postOp reserve (Finding 1).
        assertEq(registry.getUserSpent(policyId, attacker), 0.00097 ether);
        assertEq(registry.getUserTxCount(policyId, attacker), 1);

        // Replay the SAME settled op: no-op, no double charge.
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, attacker), 0.00097 ether);
        assertEq(registry.getUserTxCount(policyId, attacker), 1);

        // Replay it a third time with a different (inflated) cost: still
        // a no-op — the settled flag is checked before any accounting.
        vm.prank(address(entryPoint));
        paymaster.postOp(PostOpMode.opSucceeded, context, 10 ether, 1 gwei);
        assertEq(registry.getUserSpent(policyId, attacker), 0.00097 ether);

        // A fresh op for the same user settles normally (not a replay).
        sponsoredUserOp(attacker, policyId, 0, 0.00032 ether);
        assertEq(registry.getUserTxCount(policyId, attacker), 2);
    }

    // --- (6) Expired entitlement -----------------------------------------
    // FIXED (Phase 3.1 remediation, Defect 4): token expiry is now
    // enforced at SPONSORSHIP time, not only on mint/transfer.
    // `checkEntitlement` reads `tokenExpiry` as well as `balanceOf`, so
    // a holder whose entitlement has expired is cut off immediately
    // (paymaster validation reverts EntitlementInvalid). The NFT's own
    // transfer gate still stands: the attacker cannot pass the dead
    // entitlement to a fresh wallet either. (This test previously
    // asserted the buggy behaviour — validation passing after expiry —
    // under the FINDING comment above; it was updated to assert the
    // fixed behaviour.)
    function test_attack6_expiredEntitlement() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, attacker);
        nft.mintEntitlement(attacker, 1, 1);
        nft.setTokenExpiry(1, block.timestamp + 100);
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0); // valid for now

        vm.warp(block.timestamp + 101);
        // Expired — the holder is cut off by the `validUntil` clamp
        // (Phase 8.3, R2): validation returns a PAST validUntil, so
        // the EntryPoint rejects the op at inclusion (AA32). No
        // revert here by design — the clamp IS the enforcement.
        (, uint256 validationData) = validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0);
        assertEq(validUntilOf(validationData), block.timestamp - 1);
        assertLt(validUntilOf(validationData), block.timestamp);
        // `checkEntitlement` itself stays true (stored status + balance
        // only — TIMESTAMP-free by design); the expiry is visible via
        // `checkEntitlementWithExpiry`.
        assertTrue(registry.checkEntitlement(id, attacker));
        (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(id, attacker);
        assertTrue(entitled);
        assertEq(tokenExpiry, block.timestamp - 1);

        // The NFT itself DOES block transfers of an expired token, so
        // the attacker cannot pass the dead entitlement to a fresh wallet.
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, 1));
        nft.safeTransferFrom(attacker, user2, 1, 1, "");
    }

    // --- (7) Double-spend after transfer ---------------------------------
    // Attacker spends, then transfers the entitlement NFT to a second
    // wallet and tries to spend AGAIN from the first wallet (and from
    // the second, without authorization).
    function test_attack7_doubleSpendAfterTransfer() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, attacker);
        nft.mintEntitlement(attacker, 1, 1);
        sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        // Settled = 0.00032 actual + 0.00065 postOp reserve (Finding 1).
        assertEq(registry.getUserSpent(id, attacker), 0.00097 ether);

        // Transfer the entitlement away.
        vm.prank(attacker);
        nft.safeTransferFrom(attacker, user2, 1, 1, "");

        // The original wallet is now entitlement-less: rejected.
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, attacker)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0);
        assertEq(registry.getUserSpent(id, attacker), 0.00097 ether); // unchanged

        // The receiving wallet holds the NFT but was never authorized
        // under this policy: also rejected (entitlement != authorization).
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, id, user2)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user2, id), 0);

        // Only after the sponsor authorizes user2 does the transferred
        // entitlement sponsor again — and the spend is charged to user2.
        registry.authorizeUser(id, user2, 0);
        sponsoredUserOpOn(pm2, user2, id, 0, 0.00032 ether);
        assertEq(registry.getUserSpent(id, user2), 0.00097 ether);
    }

    // --- (8) Sponsor global budget exhaustion ----------------------------
    // Attacker drains the sponsor's whole budget; further validations
    // must revert instead of spending the sponsor into the negative.
    function test_attack8_sponsorBudgetExhaustion() public {
        SponsorshipPolicy memory p = defaultPolicy();
        // Finding 1 (Phase 7): each op settles 0.00097 ether (0.00032
        // actual + 0.00065 postOp reserve), worst case 0.00117 ether.
        // Budget sized for 3 settled ops (3 x 0.00097 = 0.00291) with
        // 0.00059 left — still below one more worst case (0.00117),
        // so the 4th validation fails. (Phase 8.5.1: the 650k floor
        // raised settled-per-op 0.00092 -> 0.00097, so the old 0.003
        // budget admitted only 2 validations, not 3.)
        p.sponsorBudget = 0.0035 ether;
        p.perUserCap = 10 ether; // user cap is NOT the binding constraint
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, attacker);
        sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        sponsoredUserOpOn(pm2, attacker, id, 0, 0.00032 ether);
        assertEq(registry.getPolicySpent(id), 0.00291 ether);
        assertEq(registry.getRemainingBudget(id), 0.00059 ether);

        // 4th op needs 0.00117 ether worst-case > 0.00059 remaining.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, 1_170_000 gwei, 0.00059 ether
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), attacker, id), 0);

        // The budget is global: a DIFFERENT user is blocked too.
        registry.authorizeUser(id, user2, 0);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, 1_170_000 gwei, 0.00059 ether
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user2, id), 0);
    }

    // --- (9) Streaming quota boundary ------------------------------------
    // Attacker with a stream: spends exactly up to the accrued quota,
    // then tries to spend past it. The stream must never pay more than
    // accrued, and the excess must come from the base ledger (or revert
    // if the base cannot cover it).
    function test_attack9_streamingQuotaBoundary() public {
        bytes32 streamId = stream.createStream(
            policyId, attacker, 0.001 ether, 1 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, attacker, streamId);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 10); // accrue exactly 0.01 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.01 ether);

        // Op 1 costs exactly the accrued amount — but the SETTLED cost
        // is 0.01065 (0.01 actual + 0.00065 postOp reserve, Finding 1), so
        // the stream pays its 0.01 cap and the 0.00065 reserve spills to
        // the base ledger: the boundary is now a SPLIT, not a clean
        // stream-only settle, and the stream still never over-pays.
        sponsoredUserOp(attacker, policyId, 0, 0.01 ether);
        assertEq(stream.getStream(streamId).spent, 0.01 ether);
        assertEq(registry.getUserSpent(policyId, attacker), 0.00065 ether);
        assertEq(stream.accruedQuota(streamId), 0);

        // Op 2: stream is empty, so the base ledger pays all (0.005
        // actual + 0.00065 reserve = 0.00565; total base 0.0063).
        sponsoredUserOp(attacker, policyId, 0, 0.005 ether);
        assertEq(stream.getStream(streamId).spent, 0.01 ether); // unchanged
        assertEq(registry.getUserSpent(policyId, attacker), 0.0063 ether);

        // Direct over-spend against the stream reverts (never negative).
        // The paymaster is the authorized spender, so prank as it.
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.InsufficientAccruedQuota.selector, 0, 0.001 ether
            )
        );
        stream.spendFromStream(streamId, 0.001 ether);

        // Stream cap is a hard ceiling even after long accrual.
        vm.warp(block.timestamp + 365 days);
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 1 ether - 0.01 ether); // capped at 1 ether
    }

    // --- (10) Circuit breaker bypass -------------------------------------
    // Attacker tries every route around a tripped breaker: validating
    // anyway, unpausing as guardian, resetting as guardian. Only the
    // admin may reset; validation stays blocked until then.
    function test_attack10_circuitBreakerBypass() public {
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(60);
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, attacker, 61 ether);
        assertTrue(defender.evaluateAndTrip());
        assertTrue(defender.isCircuitBreakerTripped());

        // (a) Validation is blocked while tripped.
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPoint(buildUserOp(attacker, policyId), 0);

        // (b) The attacker cannot reset the breaker (admin only).
        vm.prank(attacker);
        vm.expectRevert();
        defender.resetCircuitBreaker();
        assertTrue(defender.isCircuitBreakerTripped());

        // (c) The guardian can pause but CANNOT reset or unpause.
        vm.prank(guardian);
        vm.expectRevert();
        defender.resetCircuitBreaker();
        assertTrue(defender.isCircuitBreakerTripped());

        // (d) evaluateAndTrip is permissionless but cannot UN-trip.
        assertFalse(defender.evaluateAndTrip());
        assertTrue(defender.isCircuitBreakerTripped());

        // (e) Only the admin reset restores service.
        defender.resetCircuitBreaker();
        assertFalse(defender.isCircuitBreakerTripped());
        validateAsEntryPoint(buildUserOp(attacker, policyId), 0);
    }
}
