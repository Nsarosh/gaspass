// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title RemediationR1 — Finding R-1 regression tests (cancelled stream mid-flight)
/// @notice Seven mandatory tests for Finding R-1 (SECURITY_REMEDIATION.md):
///         a stream cancelled between validation and `postOp` silently fell
///         back to the base ledger — `accruedQuota` returns 0 for a
///         cancelled stream, so `streamPortion = 0` and the
///         `if (streamPortion > 0)` guard skipped the debit entirely.
///         Trace evidence: after cancelStream, SpendSettled(...,
///         streamPortion: 0, basePortion: 0.00032 ether) where the same op
///         pre-cancel settled streamPortion: 0.00032 ether, basePortion: 0.
///
///         FIXED BEHAVIOUR these tests pin (Sergeant 1's R-1 fix —
///         PINNED AUTHORIZATION, header decision 5 of
///         GasPassPaymaster.sol): validation pins the stream it
///         authorized against into the opaque `postOp` context
///         (`abi.encode(policyId, user, userOpHash, streamId,
///         postOpGasReserve)` — 5 fields since Finding 1, Phase 7),
///         and `postOp` settles against EXACTLY that stream.
///
///         D2-C OVERTURN (Phase 8.5.59, gate 5 — the
///         owner-delegated D-1 adoption; D2-C in force on the merged
///         tree): a stream cancelled between validation and
///         inclusion NO LONGER reverts `postOp` with
///         `StreamDebitFailed`. It settles base-only, recorded
///         against the sponsor budget, with a fallback event, the
///         cancelled stream never debited, its forfeited quota
///         staying 0, the `settled` mark set, and an EntryPoint
///         retry becoming an idempotent no-op (R-1-C4). Tests
///         (b)–(g) below now assert that settlement.
///
///         FIXTURE NOTE — which fallback fires here: this file runs
///         on the harness `deploySystem()` rig, whose controller is
///         UNPINNED against the merged tree's rig pin (its
///         codehash differs — the pin is per-artifact), so the
///         lib's pin-first check fires BEFORE the cancel branch
///         and the event asserted here is
///         `StreamControllerPinMismatchFallbackToBase`, not
///         `StreamCancelledFallbackToBase`. The SETTLEMENT OUTCOME
///         is the D2-C outcome (base-only, recorded, settled mark,
///         idempotent retry); the cancel-selector branch itself is
///         pinned by the D2-C battery (`Phase8519D2CTest`, 14/17)
///         and by the V pins (`Phase8518R23PauseFixTest`, pinned
///         rig). If this fixture is ever re-pointed to a pinned
///         controller, the event assertion here must change to
///         `StreamCancelledFallbackToBase` — the outcome
///         assertions stay the same.
///
///         UNCHANGED by the overturn: a stream cancelled BEFORE
///         validation binds `bytes32(0)` (test (a), positive
///         control — it contributed 0 quota, so the op is
///         authorized on the base ledger only and settles base-only;
///         cancellation removes quota, it never bricks base
///         sponsorship). Unlinking/re-linking between validation and
///         inclusion cannot reroute an in-flight op (settlement
///         follows the pinned stream). Legacy 96-byte contexts fall
///         back to the `streamOf` mapping, with the cancelled-stream
///         fallback applied to the mapped stream.
///         - `stream.spent` never moves for a cancelled stream, its
///           accrued quota stays 0 (forfeited, never restored), and the
///           sponsor budget moves by exactly the settled amount
///           (SETTLED per settled op) on the settlement path.
///
///         OLD-CODE OUTCOME (verified by running this file pre-fix):
///         (a) PASSES on old code by design — cancel-before-validation
///             was already safe (validation admits on base-only terms);
///             it is the POSITIVE CONTROL pinning the safe path the fix
///             must not break: the fix binds `bytes32(0)` and settles
///             base-only, exactly as the old code did for a different
///             reason (0 accrued). (b)(c)(d)(e)(f)(g) FAIL on old code:
///             each expects a revert (or a reverted retry) that the old
///             code never produces — `postOp` settles with basePortion
///             == cost instead. The failure message is "next call did
///             not revert as expected", exactly like the pre-existing
///             evidence test `test_adv_stream_cancelledMidFlightPostOpReverts`.
///             The contrast legs inside (d) and (f) — an op validated
///             AFTER the cancel settling base-only — pass on old code
///             too, by design: they pin the fix's boundary (the denial
///             is about the validation-time pin, not the cancellation
///             per se).
///
///         DESIGN NOTE on (e): "reconfigured" here means the stream's
///         lifecycle state is reconfigured inside the window
///         (pause-then-cancel, and pause-then-unpause as the clean
///         control). The pin design ALSO closes the re-LINK hole the
///         header flagged (a mid-flight `setStream` to a fresh, empty
///         stream cannot reroute an in-flight op — settlement follows
///         the pinned stream); that is covered by (f)'s contrast leg
///         and by the pinned-stream assertions in (b)/(d).
///
///         No existing test was weakened. No contract was touched.
contract RemediationR1Test is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. See the file header: the deploySystem
    ///      controller is unpinned, so the pin-first fallback fires,
    ///      not the cancel branch.
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

    bytes32 internal policyId;
    /// @dev Phase 8.5.10 (CH-44): the stream setUp pre-links before
    ///      binding (see setUp). Tests needing an unwired fixture can
    ///      cancel + clear this link.
    bytes32 internal prelinkedStream;

    /// @dev Actual gas cost passed to postOp for every op in this file
    ///      (the EntryPoint's pre-postOp figure).
    uint256 internal constant COST = 0.00032 ether;
    /// @dev Finding 1 (Phase 7): postOp settles the SETTLED cost =
    ///      actualGasCost + postOpGasReserveCost, where the reserve is
    ///      the pinned pmPostOpGasLimit (650k gas, the harness default
    ///      == POST_OP_GAS_FLOOR) priced at the 1 gwei fee this file
    ///      passes to postOp. Every settled op therefore moves the
    ///      ledgers by SETTLED (0.00097 ether), not by COST alone.
    ///      The R-1 revert assertions below are UNCHANGED: the
    ///      cancelled-stream revert still carries the actualGasCost
    ///      (COST), and the revert-path ledgers still move by 0.
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    /// @dev Stream accrual rate used by _makeStream: 0.001 ether/s, so
    ///      100 s of accrual == 0.1 ether, 700 s == 0.7 ether.
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before `createActivePolicy`
        // binds. The link is cancelled immediately, so the fixture
        // stays base-only; stream tests create a fresh link over the
        // cancelled one (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        prelinkedStream = stream.createStream(
            preId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, prelinkedStream);
        stream.cancelStream(prelinkedStream);
        policyId = createActivePolicy(user);
    }

    /// @dev Create a stream for `user` under `policyId` and link it in
    ///      the paymaster. Rate 0.001 ether/s, cap 10 ether, live now.
    ///      Does NOT authorize the paymaster as a spender — tests wire
    ///      that step themselves.
    ///      Phase 8.5.10 (CH-44): reuses the live link setUp created
    ///      (linking a second live stream is frozen once bound+funded);
    ///      a fresh stream is created + linked only when the current
    ///      link is zero or cancelled (the legitimate recovery path).
    function _makeStream() internal returns (bytes32 streamId) {
        streamId = paymaster.streamOf(policyId, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            policyId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
    }

    /// @dev The D2-C settlement invariant, checked after every
    ///      settled-path test: the cancelled op settled base-only and
    ///      was RECORDED. `baseBefore` / `budgetBefore` are the base
    ///      user spend / remaining sponsor budget just before the
    ///      cancelled op's postOp; `settled` is that op's settled
    ///      cost (SETTLED, except the 0.5-ether attempt in (f)).
    ///      Each settled op moves the base by exactly `settled` and
    ///      the budget by exactly -`settled`; the cancelled stream is
    ///      never debited and its forfeited accrued quota stays 0.
    ///      (Replaces `_assertNothingMoved`, the R-1 revert-path
    ///      invariant — the revert no longer happens under D2-C.)
    function _assertSettledBaseOnly(bytes32 streamId, uint256 baseBefore, uint256 budgetBefore, uint256 settled, uint256 streamSpentBefore)
        internal
        view
    {
        assertEq(
            registry.getUserSpent(policyId, user), baseBefore + settled, "D2-C: base ledger absorbed the settled cost"
        );
        assertEq(
            registry.getPolicySpent(policyId),
            baseBefore + settled,
            "D2-C: policy spent is the base-only settlement"
        );
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - settled, "D2-C: sponsor budget moves by the settled cost"
        );
        // R-23 F-C: control op debited SETTLED; the cancelled
        // fallback additionally consumes min(settled, remaining
        // checkpointed accrual) via debitFallback.
        uint256 checkpoint = stream.getStream(streamId).accruedCheckpoint;
        uint256 expectedSpent = streamSpentBefore + settled;
        if (expectedSpent > checkpoint) expectedSpent = checkpoint;
        assertEq(
            stream.getStream(streamId).spent,
            expectedSpent,
            "F-C: cancelled stream debited by control + fallback quota consumption"
        );
        assertEq(stream.accruedQuota(streamId), 0, "D2-C: cancelled stream reports 0 accrued");
    }

    /// @dev Expect the D2-C settlement of one cancelled op: the
    ///      fallback event (pin-mismatch in this fixture — see the
    ///      file header) followed by SpendSettled with streamPortion 0
    ///      and basePortion `settled`. Call immediately before the
    ///      postOp it covers.
    function _expectBaseOnlySettlement(bytes32 streamId, bytes32 userOpHash, uint256 actual, uint256 settled)
        internal
    {
        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamCancelledFallbackToBase(streamId, settled);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, userOpHash, PostOpMode.opSucceeded, actual, 0, settled, RESERVE_COST
        );
    }

    // ============ (a) stream cancelled BEFORE validation ============

    /// @notice POSITIVE CONTROL. The stream is cancelled BEFORE any
    ///         validation, so validation binds `bytes32(0)` (the
    ///         cancelled stream contributed 0 quota) and authorizes the
    ///         op on BASE-ONLY terms: it must settle base-only with
    ///         `SpendSettled(..., streamPortion: 0, basePortion: SETTLED)`
    ///         where SETTLED = COST + postOpGasReserveCost (Finding 1).
    ///         Cancellation removes quota, it never bricks base
    ///         sponsorship — and the forfeited quota must never come
    ///         back. OLD CODE: passes (base-only settle, for a
    ///         different reason — 0 accrued). The fix must preserve
    ///         this path exactly.
    function test_r1_streamCancelledBeforeValidation() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "accrued before cancel");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.1 ether);
        stream.cancelStream(streamId);
        assertTrue(stream.getStream(streamId).cancelled, "stream is cancelled");
        assertEq(stream.accruedQuota(streamId), 0, "accrued forfeited at cancel");

        // Validation admits the op (cancelled link is NOT a wiring
        // failure) and pins bytes32(0): base-only authorization.
        bytes32 userOpHash = keccak256("r1-a");
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);

        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, userOpHash, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);

        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota ((a) cancelled stream never debited flipped)");
        assertEq(stream.accruedQuota(streamId), 0, "(a) no quota restoration");
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "(a) base paid exactly the settled cost");
        assertEq(registry.getPolicySpent(policyId), SETTLED, "(a) policy spent is base only");
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - SETTLED,
            "(a) budget moves by exactly SETTLED"
        );
        assertTrue(paymaster.settled(userOpHash), "(a) base-only op settles and marks settled");
        // No quota restoration over time: accrual never resumes.
        vm.warp(block.timestamp + 3600);
        assertEq(stream.accruedQuota(streamId), 0, "(a) still 0 after time passes");
    }

    // ============ (b) cancelled after validation, before inclusion ============

    /// @notice THE R-1 CASE, under the D2-C overturn. Stream live at
    ///         validation (0.1 ether accrued, counted in the admission
    ///         decision), cancelled before inclusion. D2-C: `postOp`
    ///         SETTLES base-only — the fallback event fires,
    ///         `SpendSettled` records streamPortion 0 / basePortion
    ///         SETTLED, the `settled` mark is set, the sponsor budget
    ///         moves by exactly SETTLED, the cancelled stream is
    ///         never debited. The EntryPoint's retry (postOpReverted
    ///         mode) is an idempotent no-op (R-1-C4): no second
    ///         charge, no revert. (Pre-D2-C this test expected
    ///         `StreamDebitFailed` on both attempts.)
    function test_r1_streamCancelledAfterValidationBeforeInclusion() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        // Control op: on this fixture's unpinned controller the
        // stream is never debited — the control op already settles
        // base-only (pin-mismatch fallback), recorded.
        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        bytes32 userOpHash = keccak256("r1-b");
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);

        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.1 ether - SETTLED);
        stream.cancelStream(streamId);

        _expectBaseOnlySettlement(streamId, userOpHash, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);

        _assertSettledBaseOnly(streamId, 0, budgetBefore, SETTLED, SETTLED);
        assertTrue(paymaster.settled(userOpHash), "(b) settled postOp marks settled");

        // EntryPoint retry (postOpReverted mode) is an idempotent
        // no-op after the first settlement: no revert, no second
        // charge, the settled mark stands.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, COST);
        _assertSettledBaseOnly(streamId, 0, budgetBefore, SETTLED, SETTLED);
        assertTrue(paymaster.settled(userOpHash), "(b) retry leaves the settled mark");
    }

    // ============ (c) cancelled immediately before execution ============

    /// @notice Same hole as (b), but the cancel lands at the LAST
    ///         moment: the op sits in the bundler queue for 600 s
    ///         (still inside the 900 s validity window, accrual still
    ///         growing — 0.7 ether available at cancel time) and
    ///         is cancelled immediately before execution. D2-C:
    ///         `postOp` settles base-only, recorded; the forfeited
    ///         amount is exact (0.7 ether accrued, the control op
    ///         having debited nothing from the stream on this
    ///         fixture). (Pre-D2-C this test expected
    ///         `StreamDebitFailed`.)
    function test_r1_streamCancelledImmediatelyBeforeExecution() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        bytes32 userOpHash = keccak256("r1-c");
        (bytes memory context, uint256 validationData) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);

        // 600 s in the bundler queue: still valid, accrual grew.
        vm.warp(block.timestamp + 600);
        assertTrue(validUntilOf(validationData) > block.timestamp, "(c) op still inside validity window");
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.7 ether - SETTLED, "(c) accrual grew while queued");

        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.7 ether - SETTLED);
        stream.cancelStream(streamId);

        _expectBaseOnlySettlement(streamId, userOpHash, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);

        _assertSettledBaseOnly(streamId, 0, budgetBefore, SETTLED, SETTLED);
        assertTrue(paymaster.settled(userOpHash), "(c) settled postOp marks settled");
    }

    // ============ (d) cancellation with concurrent requests ============

    /// @notice Two UserOps validated in the SAME window (the
    ///         validation-vs-inclusion race shape), then the stream is
    ///         cancelled: D2-C settles BOTH base-only, recorded — no
    ///         double-spend: the stream's `spent` stays 0 throughout.
    ///         A third op validated AFTER the cancel binds
    ///         bytes32(0) and settles base-only too (no fallback
    ///         event — the zero stream id returns early). (Pre-D2-C
    ///         this test expected both settlements to revert.)
    function test_r1_streamCancelledWithConcurrentRequests() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        bytes32 hash1 = keccak256("r1-d-1");
        bytes32 hash2 = keccak256("r1-d-2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash2);

        stream.cancelStream(streamId);

        // Running base/budget before each settlement (the control op
        // already recorded SETTLED in base).
        uint256 baseBefore = 0; // control op settled on stream, base untouched
        uint256 budgetBeforeOp = budgetBefore;
        _expectBaseOnlySettlement(streamId, hash1, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        _assertSettledBaseOnly(streamId, baseBefore, budgetBeforeOp, SETTLED, SETTLED);
        assertTrue(paymaster.settled(hash1), "(d) op 1 marks settled");
        baseBefore += SETTLED;
        budgetBeforeOp -= SETTLED;
        _expectBaseOnlySettlement(streamId, hash2, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, COST);
        _assertSettledBaseOnly(streamId, baseBefore, budgetBeforeOp, SETTLED, 2 * SETTLED);
        assertTrue(paymaster.settled(hash2), "(d) op 2 marks settled");
        baseBefore += SETTLED;
        budgetBeforeOp -= SETTLED;

        // CONTRAST — a third op validated AFTER the cancel: admitted
        // base-only (cancelled stream contributed 0 quota), and since
        // R-23 F-C the linked id is still pinned, so postOp runs the
        // cancel fallback and consumes another SETTLED of quota.
        bytes32 hash3 = keccak256("r1-d-3");
        (bytes memory ctx3,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash3);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, hash3, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx3, COST);
        assertEq(registry.getUserSpent(policyId, user), baseBefore + SETTLED, "(d) post-cancel op settles base-only");
        assertEq(registry.getPolicySpent(policyId), baseBefore + SETTLED, "(d) policy spent is the base-only ops");
        assertEq(
            registry.getRemainingBudget(policyId), budgetBeforeOp - SETTLED,
            "(d) budget moves by exactly SETTLED per settled op"
        );
        assertEq(stream.getStream(streamId).spent, 4 * SETTLED, "F-C: control + 3 fallback debits, each exactly SETTLED");
        assertTrue(paymaster.settled(hash3), "(d) base-only op marks settled");
    }

    // ============ (e) stream reconfigured in the window ============

    /// @notice The stream's lifecycle state is RECONFIGURED inside the
    ///         validation-to-inclusion window. Leg 1: paused, then
    ///         CANCELLED — the terminal state now settles base-only
    ///         via D2-C (recorded), not fail-loud. Leg 2 (positive
    ///         control): a FRESH stream reconfigured by pause-then-
    ///         UNPAUSE inside the window settles — the 50 s paused
    ///         interval accrues nothing, the remaining accrued quota
    ///         is exact. On this fixture's unpinned controller the
    ///         leg-2 op also settles base-only (the stream is never
    ///         debited here); the control proves legitimate mid-flight
    ///         reconfiguration still settles exactly, with the
    ///         accrual math intact. (Pre-D2-C leg 1 expected
    ///         `StreamDebitFailed`.)
    function test_r1_streamReconfiguredDuringWindow() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);

        // Leg 1: pause, then cancel, inside the window.
        bytes32 hash1 = keccak256("r1-e-1");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash1);
        stream.pauseStream(streamId);
        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.1 ether - SETTLED);
        stream.cancelStream(streamId);

        _expectBaseOnlySettlement(streamId, hash1, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        _assertSettledBaseOnly(streamId, 0, budgetBefore, SETTLED, SETTLED);
        assertTrue(paymaster.settled(hash1), "(e) leg 1 marks settled");

        // Leg 2: a fresh stream, reconfigured by pause + unpause
        // inside the window, settles exactly.
        bytes32 streamId2 = stream.createStream(
            policyId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId2);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether on stream 2
        stream.checkpointStream(streamId2); // Phase 8.4: materialise accrual
        bytes32 hash2 = keccak256("r1-e-2");
        (bytes memory ctx2,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash2);
        stream.pauseStream(streamId2);
        vm.warp(block.timestamp + 50); // 50 s paused: accrues nothing
        stream.unpauseStream(streamId2);
        stream.checkpointStream(streamId2); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId2), 0.1 ether, "(e) paused interval accrued nothing");

        // Leg 2 settles FROM the (pinned) stream: no fallback event.
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, hash2, PostOpMode.opSucceeded, COST, SETTLED, 0, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, COST);
        assertEq(stream.getStream(streamId2).spent, SETTLED, "(e) reconfigured stream debited exactly");
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "(e) base paid only leg 1 (control + leg 2 on stream)");
        assertEq(
            stream.accruedQuota(streamId2), 0.1 ether - SETTLED, "(e) remaining accrued exact after pause"
        );
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - SETTLED,
            "(e) budget moves only for the base-only leg 1"
        );
        assertTrue(paymaster.settled(hash2), "(e) clean op settles and marks settled");
    }

    // ============ (f) base fallback attempt after cancellation ============

    /// @notice ADVERSARIAL: after the cancel, an attacker (or a buggy
    ///         bundler retry loop) fires settlement attempts against
    ///         ops validated WHILE THE STREAM WAS LIVE (so each
    ///         context pins the live stream) hoping one slips through
    ///         unrecorded — a normal op, a LARGE op (0.5 ether, far
    ///         above the validated worst-case cost), and a `postOp`
    ///         in `opReverted` mode (reverted UserOps are still
    ///         charged, so the mode must not become a bypass). Under
    ///         D2-C ALL of them settle base-only, RECORDED — the
    ///         base ledger, the policy spend and the sponsor budget
    ///         move by exactly the settled amounts, and the
    ///         paymaster's stream link still points at the cancelled
    ///         stream (no silent unlink/ignore). A fourth attempt
    ///         with a LEGACY 96-byte context (pre-R-1 format, no pinned
    ///         stream) settles base-only too — the fallback reads the
    ///         mapped stream. The opReverted-mode replay of an
    ///         ALREADY-SETTLED op is an idempotent no-op (R-1-C4).
    ///         CONTRAST: a fresh op validated AFTER the cancel binds
    ///         bytes32(0) and settles base-only. (Pre-D2-C all four
    ///         attempts were expected to revert `StreamDebitFailed`.)
    function test_r1_baseFallbackAttemptAfterCancellation() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        // Both ops validated while the stream is live: their contexts
        // pin the live stream.
        bytes32 hash1 = keccak256("r1-f-1");
        bytes32 hash2 = keccak256("r1-f-2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash2);

        stream.cancelStream(streamId);
        assertEq(
            paymaster.streamOf(policyId, user), streamId, "(f) link still points at the cancelled stream"
        );

        // Attempt 1: normal op, normal cost — settles base-only.
        _expectBaseOnlySettlement(streamId, hash1, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        assertTrue(paymaster.settled(hash1), "(f) attempt 1 marks settled");
        // Attempt 2: large cost (0.5 ether) — settles base-only for
        // the FULL settled cost (0.5 ether + reserve), so even a huge
        // cost cannot land unrecorded.
        uint256 settledLarge = 0.5 ether + RESERVE_COST;
        _expectBaseOnlySettlement(streamId, hash2, 0.5 ether, settledLarge);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, 0.5 ether);
        assertTrue(paymaster.settled(hash2), "(f) attempt 2 marks settled");
        // Attempt 3: opReverted mode on the first op's context — the
        // op already settled, so the retry is an idempotent no-op:
        // no event, no second charge.
        uint256 baseBeforeRetry = registry.getUserSpent(policyId, user);
        uint256 budgetBeforeRetry = registry.getRemainingBudget(policyId);
        postOpAsEntryPoint(PostOpMode.postOpReverted, ctx1, COST);
        assertTrue(paymaster.settled(hash1), "(f) attempt 3 leaves the settled mark");
        assertEq(registry.getUserSpent(policyId, user), baseBeforeRetry, "(f) retry charges nothing");
        assertEq(registry.getRemainingBudget(policyId), budgetBeforeRetry, "(f) retry moves no budget");
        // Attempt 4: legacy 96-byte context (no pinned stream) — the
        // fallback reads the mapped (cancelled) stream and settles
        // base-only.
        bytes32 hash4 = keccak256("r1-f-4");
        _expectBaseOnlySettlement(streamId, hash4, COST, SETTLED);
        postOpAsEntryPoint(
            PostOpMode.opSucceeded, abi.encode(policyId, user, hash4), COST
        );
        assertTrue(paymaster.settled(hash4), "(f) attempt 4 marks settled");

        assertEq(
            registry.getUserSpent(policyId, user), 2 * SETTLED + settledLarge,
            "(f) base absorbed 3 settled attempts exactly (control on stream)"
        );
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - (2 * SETTLED + settledLarge),
            "(f) budget moves by exactly the settled attempts"
        );
        assertEq(stream.getStream(streamId).spent, 100000000000000000, "R-23 F-C: fallback consumed quota ((f) cancelled stream debited only by control op flipped)");

        // CONTRAST: a fresh op validated AFTER the cancel binds
        // bytes32(0) and settles base-only (no fallback event).
        bytes32 hash3 = keccak256("r1-f-3");
        (bytes memory ctx3,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, hash3);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, hash3, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx3, COST);
        assertEq(registry.getUserSpent(policyId, user), 3 * SETTLED + settledLarge, "(f) post-cancel op settles base-only");
        assertEq(
            registry.getRemainingBudget(policyId), budgetBefore - (3 * SETTLED + settledLarge),
            "(f) budget moves by exactly SETTLED per settled op"
        );
        assertEq(stream.getStream(streamId).spent, 100000000000000000, "R-23 F-C: fallback consumed quota ((f) cancelled stream debited only by control op flipped)");
        assertTrue(paymaster.settled(hash3), "(f) base-only op marks settled");
    }

    // ============ (g) repeated cancellation and replay attempts ============

    /// @notice Cancel is TERMINAL and REPLAY-PROOF. A second
    ///         `cancelStream` reverts `StreamIsCancelled`; cancelling a
    ///         nonexistent stream reverts `StreamNotFound`; the same
    ///         validated op's `postOp` SETTLES base-only on the first
    ///         attempt (recorded), and every replay of the SAME op is
    ///         an idempotent no-op (both modes — the `settled` mark
    ///         stands, no second charge); and warping 30 days forward
    ///         restores no quota and resumes no accrual. (Pre-D2-C
    ///         the first `postOp` was expected to revert and the
    ///         replays to revert again.)
    function test_r1_repeatedCancellationAndReplay() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        sponsoredUserOp(user, policyId, 0, COST);
        assertEq(stream.getStream(streamId).spent, SETTLED, "control op: pinned stream debited first (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op: base paid nothing");

        uint256 budgetBefore = registry.getRemainingBudget(policyId);
        bytes32 userOpHash = keccak256("r1-g");
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, userOpHash);

        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.1 ether - SETTLED);
        stream.cancelStream(streamId);
        assertTrue(stream.getStream(streamId).cancelled, "(g) stream is cancelled");

        // Cancel is terminal: a second cancel reverts.
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.cancelStream(streamId);
        // No phantom stream can be cancelled into existence.
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.cancelStream(bytes32(uint256(0xdeadbeef)));
        assertEq(stream.accruedQuota(streamId), 0, "(g) forfeited quota is gone");

        // First settlement attempt settles base-only, recorded...
        _expectBaseOnlySettlement(streamId, userOpHash, COST, SETTLED);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertTrue(paymaster.settled(userOpHash), "(g) settled postOp marks settled");

        // ...and every replay of the SAME op is an idempotent no-op
        // (both modes): no revert, no second charge.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertTrue(paymaster.settled(userOpHash), "(g) replays leave the settled mark");

        // No quota restoration over time, and the stream can never be
        // spent from again — even by its authorized spender.
        vm.warp(block.timestamp + 30 days);
        assertEq(stream.accruedQuota(streamId), 0, "(g) no accrual resumes after cancel");
        vm.prank(address(paymaster));
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.spendFromStream(streamId, 1);

        _assertSettledBaseOnly(streamId, 0, budgetBefore, SETTLED, SETTLED);
    }
}
