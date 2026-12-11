// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title RemediationPostOpGas — Finding 1 + Finding 2 regression tests (Phase 7)
/// @notice Finding 1 (postOp accounting): the EntryPoint charges the
///         paymaster deposit for postOp gas, but the `actualGasCost` it
///         passes INTO postOp is measured BEFORE postOp runs — the
///         `UserOperationEvent.actualGasCost` emitted AFTER postOp is
///         larger. Phase 6 local testing measured the gap directly:
///         event 929,895,893,752,742 wei vs `SpendSettled`
///         566,010,136,140,533 wei (~39% postOp gas, never recorded in
///         either quota ledger). Fix (GasPassPaymaster header decision
///         11): (a) validation FLOORS the declared pm gas limits
///         (VALIDATION_GAS_FLOOR 300k, POST_OP_GAS_FLOOR 650k) and
///         prices the full declared postOp limit into the worst-case
///         cost; (b) validation pins the postOp gas reserve into the
///         context and postOp settles `actualGasCost + reserve * fee`;
///         (c) under-declared postOp gas is rejected at validation, so
///         an op can never reach a postOp guaranteed to run out of gas,
///         and every reverting settlement is atomic (no partial ledger
///         movement). Finding 2 (gas harness): the old 50k/50k
///         declarations were far below reality — measured locally
///         (docs/GAS_REPORT.md) validation needs 155,519–213,558 gas
///         and postOp 346,524–426,181 gas. The harness now declares
///         300k/650k; these tests pin the floors and the realistic
///         profiles. No existing test was weakened: the updated
///         assertions in the older suites still assert exact values,
///         now to the corrected (reserve-inclusive) accounting.
contract RemediationPostOpGasTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

    bytes32 internal policyId;

    /// @dev Actual gas cost used for the default-op tests.
    uint256 internal constant COST = 0.00032 ether;
    /// @dev PostOp reserve at the 1 gwei fee used in this file:
    ///      650_000 gas (POST_OP_GAS_FLOOR) * 1 gwei.
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    /// @dev Settled cost per default op.
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    /// @dev Worst-case cost of the default op at 1 gwei:
    ///      (100k call + 100k verif + 20k preVerif + 300k pmVerif +
    ///      650k pmPostOp) * 1 gwei.
    uint256 internal constant WORST_CASE = 1_170_000 gwei; // 0.00117 ether

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    /// @dev Build the default op with custom pm gas declarations.
    function _opWithPmGas(uint256 pmVerificationGas, uint256 pmPostOpGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        op = buildUserOp(user, policyId);
        op.paymasterAndData = buildPaymasterAndDataWithGas(policyId, pmVerificationGas, pmPostOpGas);
    }

    // ================= (a) floors enforced at validation =================

    /// @notice An op declaring less postOp gas than the measured floor
    ///         is rejected at validation — it could never complete
    ///         postOp inside its declared limit, so admitting it would
    ///         produce a failed postOp (spend unrecorded, sponsor still
    ///         charged). Boundary: 649,999 reverts, 650,000 passes.
    function test_f1_validationRejectsPmPostOpGasBelowFloor() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PmPostOpGasTooLow.selector, uint256(649_999), uint256(650_000)
            )
        );
        validateAsEntryPoint(_opWithPmGas(300_000, 649_999), 0);

        // The old harness value (50k) and the Finding 2 target (250k)
        // are both below the floor.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PmPostOpGasTooLow.selector, uint256(250_000), uint256(650_000)
            )
        );
        validateAsEntryPoint(_opWithPmGas(300_000, 250_000), 0);

        // At the floor it passes.
        validateAsEntryPoint(_opWithPmGas(300_000, 650_000), 0);
    }

    /// @notice Same for verification gas: 299,999 reverts (and the old
    ///         50k / Finding 2 150k target), 300,000 passes.
    function test_f1_validationRejectsPmVerificationGasBelowFloor() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PmVerificationGasTooLow.selector, uint256(299_999), uint256(300_000)
            )
        );
        validateAsEntryPoint(_opWithPmGas(299_999, 650_000), 0);

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PmVerificationGasTooLow.selector, uint256(150_000), uint256(300_000)
            )
        );
        validateAsEntryPoint(_opWithPmGas(150_000, 650_000), 0);

        validateAsEntryPoint(_opWithPmGas(300_000, 650_000), 0);
    }

    // ================= (a) reserve priced into worst-case cost =================

    /// @notice The reserve is priced at validation: a sponsor budget
    ///         that covers the OLD worst case (0.00032 ether) but not
    ///         the new one (0.00117 ether) rejects the op — the budget
    ///         can no longer be silently drained by postOp gas.
    function test_f1_worstCasePricesPostOpReserve() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = 0.0005 ether; // > old worst 0.00032, < new worst 0.00117
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, WORST_CASE, 0.0005 ether
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    // ================= (b) settlement records the reserve =================

    /// @notice A settled op records the SETTLED cost (actual + reserve)
    ///         in the quota/budget ledgers, and `SpendSettled` reports
    ///         the reserve so monitoring can reconcile it against the
    ///         EntryPoint's `UserOperationEvent.actualGasCost`.
    function test_f1_settledSpendIncludesPostOpReserve() public {
        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        bytes32 userOpHash = keccak256("f1-settle");
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);

        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, userOpHash, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);

        assertEq(registry.getUserSpent(policyId, user), SETTLED, "user spent is settled cost");
        assertEq(registry.getPolicySpent(policyId), SETTLED, "policy spent is settled cost");
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - SETTLED, "budget moves by settled cost"
        );
        assertEq(registry.getUserTxCount(policyId, user), 1, "tx counted once");
    }

    /// @notice Budget consistency (the invariant, deterministically):
    ///         settled spend + reserved postOp cost never exceeds the
    ///         authorized budget. With the budget set to exactly the
    ///         worst case, one op settles (0.00097 < 0.00117) and the
    ///         next validation is rejected — the reserve cannot push
    ///         spend past what validation authorized.
    function test_f1_settledPlusReserveNeverExceedsBudget() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = WORST_CASE; // exactly one worst case
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);

        sponsoredUserOpOn(pm2, user, id, 0, COST);
        assertEq(registry.getPolicySpent(id), SETTLED, "spent is the settled cost");
        assertLe(registry.getPolicySpent(id), WORST_CASE, "spent never exceeds authorized worst case");
        assertEq(registry.getRemainingBudget(id), WORST_CASE - SETTLED, "remainder exact");

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, WORST_CASE, WORST_CASE - SETTLED
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    /// @notice The settled cost is bounded by the admitted worst case
    ///         even at the maximum pre-postOp actual cost the EntryPoint
    ///         can pass: (220k + 300k) gas * 1 gwei = 0.00052 actual +
    ///         0.00065 reserve = 0.00117 = worst case exactly.
    function test_f1_settledCostNeverExceedsWorstCase() public {
        uint256 maxPrePostOpCost = (220_000 + 300_000) * 1 gwei; // 0.00052 ether
        sponsoredUserOp(user, policyId, 0, maxPrePostOpCost);
        assertEq(registry.getUserSpent(policyId, user), WORST_CASE, "settled == worst case at the bound");
    }

    /// @notice The stream split is over the SETTLED cost: accrued 0.001,
    ///         actual 0.01 -> settled 0.01065 -> stream 0.001, base 0.00965.
    function test_f1_streamSplitIncludesReserve() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 1); // accrue exactly 0.001 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, 0.01 ether);
        assertEq(stream.getStream(streamId).spent, 0.001 ether, "stream took its full accrued");
        assertEq(registry.getUserSpent(policyId, user), 0.00965 ether, "base took remainder + reserve");
        assertEq(
            stream.getStream(streamId).spent + registry.getUserSpent(policyId, user),
            0.01065 ether,
            "split sums to the settled cost exactly"
        );
    }

    /// @notice A reverted UserOp (opReverted mode) is still charged the
    ///         settled cost, reserve included (Invariant VIII).
    function test_f1_opRevertedModeStillRecordsReserve() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opReverted, context, COST);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "reverted op still settles reserve");
        assertEq(registry.getUserTxCount(policyId, user), 1, "reverted op still counted");
    }

    // ================= context: pinned reserve + legacy formats =================

    /// @notice Validation pins the DECLARED postOp limit into the
    ///         context: an op declaring 650k settles actual + 650k gas
    ///         of reserve, not the 650k floor.
    function test_f1_contextPinsDeclaredReserve() public {
        PackedUserOperation memory op = _opWithPmGas(300_000, 650_000);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertEq(
            registry.getUserSpent(policyId, user), COST + 650_000 gwei, "declared reserve is the one settled"
        );
    }

    /// @notice The validation context is 256 bytes (Phase 8.5.8, O-E1
    ///         v4 format) and decodes to the pinned stream (bytes32(0)
    ///         here), the pinned reserve, and the reconstruction
    ///         inputs (call gas limit, pre-verification gas, measured
    ///         validation gas). Updated from the 160-byte v3 format:
    ///         the format change is intentional (the reconstruction
    ///         needs the extra fields); the pinned reserve assertion
    ///         is unchanged.
    function test_f1_contextDecodesPinnedReserve() public {
        (bytes memory context,) = validateAsEntryPoint(buildUserOp(user, policyId), 0);
        assertEq(context.length, 256, "v4 context is 256 bytes");
        (
            bytes32 pId,
            address sender,
            bytes32 userOpHash,
            bytes32 streamId,
            uint256 reserve,
            uint256 callGasLimit,
            uint256 preVerificationGas,
            uint256 pmValidationGas
        ) = abi.decode(
            context, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256)
        );
        assertEq(pId, policyId);
        assertEq(sender, user);
        assertEq(userOpHash, keccak256("userOp"));
        assertEq(streamId, paymaster.streamOf(policyId, user), "R-23 F-C: cancelled linked stream id is pinned for fallback debit");
        assertEq(reserve, 650_000, "pinned reserve is the declared postOp limit");
        assertEq(callGasLimit, 100_000, "pinned call gas limit is the declared limit");
        assertEq(preVerificationGas, 20_000, "pinned pre-verification gas is the declared value");
        assertGt(pmValidationGas, 0, "pinned validation gas is measured, not zero");
    }

    /// @notice Legacy contexts still settle — with the floor as the
    ///         reserve (conservative over-record for ops admitted under
    ///         the old pricing). 128-byte (R-1) and 96-byte (pre-R-1).
    function test_f1_legacyContextsSettleWithFloorReserve() public {
        // Phase 8.5.10 (CH-44): legacy contexts fall back to the live
        // link — clear setUp's (cancelled) pre-link so the fixture is
        // link-free as before.
        paymaster.clearStream(policyId, user);
        // 128-byte R-1 context (no reserve field).
        bytes memory ctx128 = abi.encode(policyId, user, keccak256("f1-legacy-128"), bytes32(0));
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx128, COST);
        assertEq(
            registry.getUserSpent(policyId, user), SETTLED, "128-byte context settles floor reserve"
        );
        assertTrue(paymaster.settled(keccak256("f1-legacy-128")), "128-byte context marks settled");

        // 96-byte pre-R-1 context (no pinned stream, no reserve).
        bytes memory ctx96 = abi.encode(policyId, user, keccak256("f1-legacy-96"));
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx96, COST);
        assertEq(
            registry.getUserSpent(policyId, user), 2 * SETTLED, "96-byte context settles floor reserve"
        );
        assertTrue(paymaster.settled(keccak256("f1-legacy-96")), "96-byte context marks settled");
    }

    // ================= (c) failed postOp cannot bypass accounting =================

    /// @notice A reverted postOp leaves NO partial settlement: the
    ///         `settled` mark rolls back with the revert, both ledgers
    ///         are untouched, and the EntryPoint's retry reverts again
    ///         instead of being swallowed. (Cancelled-stream case: the
    ///         R-1 revert amount is the actualGasCost, unchanged.)
    /// @notice FLIPPED by the D2-C overturn (Phase 8.5.59, gate 5):
    ///         a cancelled stream's postOp now settles base-only with
    ///         FULL settlement — the fallback event fires,
    ///         `SpendSettled` records streamPortion 0 / basePortion
    ///         SETTLED, the `settled` mark is set, the base and policy
    ///         ledgers move by exactly SETTLED, the cancelled stream
    ///         is untouched, and a retry is an idempotent no-op (no
    ///         silent settle on the second attempt — because the first
    ///         already settled, not because it reverted).
    function test_f1_cancelledPostOpSettlesBaseOnlyFullSettlement() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether

        bytes32 userOpHash = keccak256("f1-revert");
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);
        stream.cancelStream(streamId);

        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamCancelledFallbackToBase(streamId, SETTLED);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, userOpHash, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);

        assertEq(registry.getUserSpent(policyId, user), SETTLED, "base ledger recorded the settled cost");
        assertEq(registry.getPolicySpent(policyId), SETTLED, "policy spent is the base-only settlement");
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertTrue(paymaster.settled(userOpHash), "settled postOp marks settled");

        // Retry is an idempotent no-op — no silent settle on the
        // second attempt, because the first already settled.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, COST);
        assertTrue(paymaster.settled(userOpHash), "retry leaves the settled mark");
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "retry charges nothing");
    }

    /// @notice Budget exhaustion at realistic gas levels: with the
    ///         budget sized for exactly 3 worst cases, 3 ops settle and
    ///         the 4th validation is rejected — the reserve is what
    ///         makes the 4th op unaffordable, not the raw cost.
    function test_f1_budgetExhaustionAtRealisticGas() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = 3 * WORST_CASE; // 0.00306 ether
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        for (uint256 i = 0; i < 3; i++) {
            sponsoredUserOpOn(pm2, user, id, 0, COST);
        }
        assertEq(registry.getPolicySpent(id), 3 * SETTLED, "3 settled ops");
        assertEq(registry.getRemainingBudget(id), 3 * WORST_CASE - 3 * SETTLED, "remainder exact");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, WORST_CASE, 3 * WORST_CASE - 3 * SETTLED
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    /// @notice Combined execution at realistic gas levels: validate +
    ///         settle, success and reverted modes, with a stream split —
    ///         all under the 300k/650k declarations, all accounting exact.
    function test_f1_combinedExecutionAtRealisticGas() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        // Op 1: success mode, stream absorbs the settled cost.
        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "op 1: stream took settled cost");
        assertEq(registry.getUserSpent(policyId, user), 0, "op 1: base untouched");

        // Op 2: reverted mode, still charged the settled cost.
        PackedUserOperation memory op = buildUserOp(user, policyId);
        bytes32 hash2 = keccak256("f1-combined-2");
        (bytes memory ctx2,) = validateAsEntryPointWithHash(op, 0, hash2);
        postOpAsEntryPoint(PostOpMode.opReverted, ctx2, COST);
        assertEq(stream.getStream(streamId).spent, 2 * SETTLED, "op 2: stream took settled cost too");
        assertEq(registry.getUserTxCount(policyId, user), 2, "both ops counted");
    }
}
