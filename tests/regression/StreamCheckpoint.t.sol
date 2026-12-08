// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title StreamCheckpoint — Phase 8.4 checkpoint-accrual tests
/// @notice Proves the checkpoint-based accrual mechanism
///         (`PHASE_8_4_CHECKPOINT_DESIGN.md`): `accruedQuota` reads ONLY
///         the stored checkpoint, so validation executes no TIMESTAMP in
///         `GasStreamController`. Every test names the property it pins.
///
///         Required coverage: normal accrual; before/after checkpoint;
///         multiple checkpoints; stale checkpoint; stream cancellation;
///         stream end; rate changes; concurrent UserOperations; maximum
///         quota boundary; checkpoint replay; unauthorised checkpoint;
///         fuzz + invariant; validation warp-independence with a linked
///         stream; settlement uses the checkpoint.
///
///         Each test FAILS on code that lacks the protection (live
///         `accruedQuota`) and PASSES on the checkpointed code where
///         applicable — the fail-on-old-code direction is asserted in
///         the test comments. Constants: the default harness UserOp has
///         worst-case cost WORST = 1,170,000 gas * 1 gwei = 0.00117 ether;
///         a postOp with actualGasCost 0.00022 ether settles 0.00087 ether
///         (0.00022 actual + 0.00065 postOp gas reserve).
/// @dev No test here weakens an existing assertion. Existing suites that
///      asserted live accrual were updated separately to checkpoint first
///      (same property, new mechanism) — see PHASE_8_4_IMPLEMENTATION_REPORT.md.
contract StreamCheckpointTest is GasPassHarness {
    uint256 internal constant WORST = 0.00117 ether;
    uint256 internal constant SETTLED_PER_OP = 0.00087 ether; // 0.00022 actual + 0.00065 reserve
    uint256 internal constant ACTUAL_GAS_COST = 0.00022 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        stream.setSpender(address(paymaster), true);
        vm.warp(1_700_000_000);
    }

    /// @notice Expected live accrued total (no pause): the value a
    ///         checkpoint materialises. Mirrors `_accruedTotal` for the
    ///         no-pause case, computed off-chain in the test.
    function _expectedLive(uint256 rate, uint256 cap, uint256 start, uint256 end)
        internal
        view
        returns (uint256)
    {
        if (block.timestamp <= start) return 0;
        uint256 windowEnd = block.timestamp < end ? block.timestamp : end;
        if (windowEnd <= start) return 0;
        uint256 accrued = rate * (windowEnd - start);
        return accrued > cap ? cap : accrued;
    }

    /// @notice Create a stream and checkpoint it once at creation time.
    function _streamCheckpointed(bytes32 policyId, address who, uint256 rate, uint256 cap, uint256 start, uint256 end)
        internal
        returns (bytes32 streamId)
    {
        streamId = stream.createStream(policyId, who, rate, cap, start, end);
        stream.checkpointStream(streamId);
    }

    // ================= normal accrual / before-after =================

    /// @notice A never-checkpointed stream reports 0 even though live
    ///         accrual is positive — fail-closed staleness. Fails on old
    ///         code (live `accruedQuota` would read 1000).
    function test_checkpoint_neverCheckpointedReadsZero() public {
        bytes32 streamId = stream.createStream(
            bytes32(uint256(0xC4E)), user, 10, 1000, block.timestamp - 100, block.timestamp + 10_000
        );
        assertEq(stream.accruedQuota(streamId), 0, "no checkpoint yet: 0");
        GasStreamController.Stream memory s = stream.getStream(streamId);
        assertEq(s.accruedCheckpoint, 0, "checkpoint value 0");
        assertEq(s.checkpointAt, 0, "never checkpointed");

        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000, "checkpointed: 10/s x 100s, capped at 1000");
    }

    /// @notice Normal accrual: checkpoint materialises exactly
    ///         rate x elapsed, and a second checkpoint after more time
    ///         adds exactly rate x delta.
    function test_checkpoint_normalAccrualBeforeAndAfter() public {
        bytes32 streamId = stream.createStream(
            bytes32(uint256(0xC4E)), user, 10, 1_000_000, block.timestamp, block.timestamp + 10_000
        );
        vm.warp(block.timestamp + 10);
        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCheckpointed(streamId, 100, block.timestamp);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 100, "10/s x 10s");

        vm.warp(block.timestamp + 40);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 500, "10/s x 50s total");
        assertEq(stream.getStream(streamId).checkpointAt, block.timestamp, "checkpointAt advanced");
    }

    /// @notice Multiple checkpoints: each is exact, and `spent` is
    ///         subtracted from the latest checkpoint.
    function test_checkpoint_multipleCheckpoints() public {
        // Phase 8.5.9 (change 17): spends must come from the stream
        // policy's paymaster, so the stream is created for a REAL policy.
        bytes32 policyId = createActivePolicy(user);
        bytes32 streamId = stream.createStream(
            policyId, user, 10, 1_000_000, block.timestamp, block.timestamp + 10_000
        );
        for (uint256 i = 1; i <= 5; i++) {
            vm.warp(block.timestamp + 10);
            stream.checkpointStream(streamId);
            assertEq(stream.accruedQuota(streamId), 100 * i, "exact after checkpoint");
        }
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 200);
        assertEq(stream.accruedQuota(streamId), 300, "checkpoint 500 - spent 200");
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 400, "checkpoint 600 - spent 200");
    }

    // ================= stale checkpoint =================

    /// @notice STALE CHECKPOINT IS FAIL-CLOSED. Base DAILY spend covers
    ///         exactly one op; the stream has 0.001 ether of LIVE accrual
    ///         but no checkpoint, so the second op is refused even though
    ///         live accrual would admit it. After a checkpoint lands, the
    ///         same op is STILL refused: Phase 8.5 (8.5-LOW-10) moved
    ///         stream spend INSIDE the daily ledger, so the daily limit
    ///         bounds TOTAL spend (base + stream) and checkpointed
    ///         stream quota no longer extends it — the pre-8.5
    ///         expectation (checkpoint admits op 2) was the daily-limit
    ///         bypass LOW-10 closes. The checkpoint-admits behaviour
    ///         survives on the QUOTA axis instead (see the F-8.4-1
    ///         tests). After a day rollover the daily ledger has room
    ///         again: op 2 validates, settles from the stream, and the
    ///         stream portion is recorded in the new day's daily
    ///         ledger (LOW-10 settlement accounting). Also pins the
    ///         under-admission bound: live - checkpointed == rate x
    ///         (now - checkpointAt). Fails on old code (the second op
    ///         would validate without any checkpoint).
    /// @dev The DAILY limit (not the per-user cap) is the binding
    ///      constraint here on purpose: it isolates the paymaster's own
    ///      daily-spend accounting. The per-user-cap axis is covered by
    ///      the F-8.4-1 tests instead — before that fix the defender's
    ///      `checkQuota` re-checked the BASE per-user quota only, so a
    ///      test that exhausted the per-user cap could never validate a
    ///      second op even with ample stream quota; the defender now
    ///      counts checkpointed stream quota (see
    ///      `SelfDefendingController.t.sol::test_checkQuota_countsStreamAccruedQuota`
    ///      and `Phase84FollowUpFixes.t.sol::test_f841_streamBackedOpValidatesWhenBaseExhausted`).
    ///      The daily path now exercises the daily ledger bounding
    ///      total spend (8.5-LOW-10), not combined base+stream
    ///      admission. See the implementation report (open note N-1).
    function test_checkpoint_staleUnderAdmitsThenCheckpointAdmits() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST; // base daily covers exactly one op
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();

        uint256 rate = 0.00001 ether; // per second
        bytes32 streamId =
            stream.createStream(id, user, rate, 10 ether, block.timestamp - 100, block.timestamp + 30 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicyFrom(p, user);
        // Live accrual is 0.001 ether, but nothing is checkpointed.
        assertEq(stream.accruedQuota(streamId), 0, "stale: 0");
        assertEq(_expectedLive(rate, 10 ether, block.timestamp - 100, block.timestamp + 30 days), 0.001 ether);

        // Op 1 settles against the base ledger (stream contributes 0).
        sponsoredUserOp(user, id, 0, ACTUAL_GAS_COST);
        assertEq(stream.getStream(streamId).spent, 0, "stream untouched by op 1");
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "base spent by op 1");

        // Op 2: base daily remaining is WORST - 0.00087 = 0.0003 < WORST,
        // and the checkpoint is still 0 — refused despite 0.001 live.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0.0003 ether
            )
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        // The under-admission gap is exactly rate x (now - checkpointAt):
        // checkpointAt is 0 (never checkpointed), live is 0.001 ether.
        assertEq(_expectedLive(rate, 10 ether, block.timestamp - 100, block.timestamp + 30 days), 0.001 ether);

        // One checkpoint closes the gap to 0 — but op 2 is STILL
        // refused: the daily ledger (0.0003 remaining) bounds TOTAL
        // spend, and checkpointed stream quota does not extend it
        // (8.5-LOW-10). Pre-8.5 this op validated here, letting
        // stream spend bypass the daily limit.
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.001 ether, "checkpointed");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0.0003 ether
            )
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        // A day rollover restores the daily ledger; op 2 now validates
        // and settles from the stream, and the stream portion lands in
        // the new day's daily ledger (LOW-10 settlement accounting).
        vm.warp(block.timestamp + 1 days);
        registry.rollover();
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, keccak256("cp-op2"));
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL_GAS_COST);
        assertEq(stream.getStream(streamId).spent, SETTLED_PER_OP, "op 2 settled from stream");
        assertEq(registry.getUserSpent(id, user), SETTLED_PER_OP, "base unchanged by op 2");
        assertEq(
            registry.getRemainingDailySpend(id, user),
            WORST - SETTLED_PER_OP,
            "stream portion recorded in daily ledger"
        );
    }

    /// @notice T1-extension: with a stream linked AND checkpointed,
    ///         validation is IDENTICAL before and after a +1 day warp
    ///         with no checkpoint in between — wall-clock time cannot
    ///         change the outcome. Fails on old code: live accrual grows
    ///         by rate x 1 day, so the post-warp validation would PASS
    ///         where the pre-warp one REVERTS.
    function test_checkpoint_validationWarpIndependentWithStream() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = WORST; // base covers exactly one op
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        uint256 rate = 0.00001 ether; // per second
        bytes32 streamId =
            stream.createStream(id, user, rate, 10 ether, block.timestamp - 50, block.timestamp + 30 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicyFrom(p, user);
        // Base quota fully spent before simulation (after binding:
        // recordSpend needs the policy to exist).
        vm.prank(address(paymaster));
        registry.recordSpend(id, user, WORST); // base fully spent
        stream.checkpointStream(streamId); // 50s x rate = 0.0005 ether < WORST
        assertEq(stream.accruedQuota(streamId), 0.0005 ether, "checkpointed 0.0005");

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0.0005 ether)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);

        vm.warp(block.timestamp + 1 days); // live accrual would now be ~0.86 ether
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0.0005 ether)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    // ================= cancellation / stream end =================

    /// @notice Cancellation materialises the checkpoint first, so the
    ///         `StreamCancelled` forfeited amount is the TRUE accrued
    ///         remainder (not a stale-checkpoint value). After cancel the
    ///         stream reads 0, checkpointing reverts, and validation
    ///         authorises base-only. Fails on old code at the forfeited
    ///         assertion (old cancel reported live accrual too — the
    ///         new-behaviour pin is the checkpoint event + exact value).
    function test_checkpoint_streamCancellation() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        uint256 rate = 0.001 ether; // per second
        bytes32 streamId =
            stream.createStream(id, user, rate, 10 ether, block.timestamp - 100, block.timestamp + 1 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicy(user);
        stream.checkpointStream(streamId); // 0.1 ether
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "checkpointed 0.1");

        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 0.02 ether); // 0.08 left
        vm.warp(block.timestamp + 50); // live remainder now 0.13, checkpoint still 0.08

        // Cancel WITHOUT a fresh checkpoint: the cancel itself
        // materialises, so forfeited is the true 0.13. Note the
        // checkpoint event carries the TOTAL accrued (0.15 ether) while
        // the cancelled event carries the forfeited remainder (0.15 -
        // 0.02 spent = 0.13).
        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCheckpointed(streamId, 0.15 ether, block.timestamp);
        vm.expectEmit(true, false, false, true, address(stream));
        emit GasStreamController.StreamCancelled(streamId, 0.13 ether);
        stream.cancelStream(streamId);

        assertEq(stream.accruedQuota(streamId), 0, "cancelled: 0");
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.checkpointStream(streamId);

        // Base-only validation still works after cancellation.
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    /// @notice Accrual freezes at endTime: a checkpoint after endTime
    ///         materialises exactly rate x (end - start), and a later
    ///         checkpoint does not add more. `validUntil` still clamps to
    ///         the stream end (T3 behaviour, preserved).
    function test_checkpoint_streamEnd() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        uint256 start = block.timestamp;
        bytes32 streamId = stream.createStream(id, user, 10, 1_000_000, start, start + 100);
        paymaster.setStream(id, user, streamId);
        createActivePolicy(user);

        vm.warp(start + 1000); // far past endTime
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000, "10/s x 100s window only");

        vm.warp(start + 2000);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000, "frozen at endTime");

        (, uint256 vd) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(vd), start + 100, "validUntil clamps to stream end");
    }

    // ================= rates / pause =================

    /// @notice RATE CHANGES: there is no on-chain rate setter (rate is
    ///         immutable at creation), so "rate change" is covered as
    ///         (a) streams created with different rates checkpointing
    ///         exactly per-rate, and (b) pause/resume changing the
    ///         EFFECTIVE rate to 0 while paused. A pause freezes accrual
    ///         across checkpoints; resume restarts it.
    function test_checkpoint_rateChanges() public {
        uint256 t0 = block.timestamp;
        bytes32 fast = stream.createStream(bytes32(uint256(0xF457)), user, 100, 1_000_000, t0, t0 + 10_000);
        bytes32 slow = stream.createStream(bytes32(uint256(0x510)), user, 10, 1_000_000, t0, t0 + 10_000);
        vm.warp(t0 + 50);
        stream.checkpointStream(fast);
        stream.checkpointStream(slow);
        assertEq(stream.accruedQuota(fast), 5000, "100/s x 50s");
        assertEq(stream.accruedQuota(slow), 500, "10/s x 50s");

        // Effective rate 0 while paused: checkpoint during the pause
        // adds nothing; after resume, accrual restarts exactly.
        bytes32 paused = stream.createStream(bytes32(uint256(0x9A05)), user2, 10, 1_000_000, t0, t0 + 10_000);
        vm.warp(t0 + 50);
        stream.checkpointStream(paused);
        assertEq(stream.accruedQuota(paused), 500, "500 before pause");
        stream.pauseStream(paused);
        vm.warp(t0 + 100);
        stream.checkpointStream(paused);
        assertEq(stream.accruedQuota(paused), 500, "frozen while paused");
        stream.unpauseStream(paused);
        vm.warp(t0 + 110);
        stream.checkpointStream(paused);
        assertEq(stream.accruedQuota(paused), 600, "10/s live after resume");
    }

    // ================= concurrent ops / boundary =================

    /// @notice CONCURRENT USEROPERATIONS through the checkpoint path
    ///         (mirror of T8): two ops validated against the SAME
    ///         checkpointed snapshot both settle; the stream is never
    ///         over-drawn (spent == checkpointed accrued), the base
    ///         ledger absorbs the remainder, total reconciles, and the
    ///         overshoot stays <= 1 x maxSpendPerTx.
    function test_checkpoint_concurrentUserOps() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = WORST;
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();

        uint256 rate = 0.00001 ether; // per second
        bytes32 streamId =
            stream.createStream(id, user, rate, 10 ether, block.timestamp - 100, block.timestamp + 1 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicyFrom(p, user);
        stream.checkpointStream(streamId); // exactly 0.001 ether
        assertEq(stream.accruedQuota(streamId), 0.001 ether, "checkpointed before ops");

        bytes32 hash1 = keccak256("cp-conc-1");
        bytes32 hash2 = keccak256("cp-conc-2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, hash2);

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, ACTUAL_GAS_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, ACTUAL_GAS_COST);

        assertEq(stream.getStream(streamId).spent, 0.001 ether, "stream spent == checkpointed");
        uint256 baseSpent = registry.getUserSpent(id, user);
        assertEq(baseSpent, 2 * SETTLED_PER_OP - 0.001 ether, "base absorbs remainder");
        assertLe(baseSpent, WORST, "base remainder <= 1 x maxSpendPerTx");
        assertEq(baseSpent + stream.getStream(streamId).spent, 2 * SETTLED_PER_OP, "total reconciles");
    }

    /// @notice MAXIMUM QUOTA BOUNDARY: accrue past the cap, checkpoint,
    ///         spend exactly the cap, and prove cap+1 reverts. The cap is
    ///         enforced identically in the checkpointed view and the
    ///         spend path (Invariant IV).
    function test_checkpoint_maximumQuotaBoundary() public {
        // Phase 8.5.9 (change 17): spends must come from the stream
        // policy's paymaster, so the stream is created for a REAL policy.
        bytes32 policyId = createActivePolicy(user);
        bytes32 streamId = stream.createStream(
            policyId, user, 10, 1000, block.timestamp, block.timestamp + 10_000
        );
        vm.warp(block.timestamp + 200); // live would be 2000; cap is 1000
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000, "capped at 1000");

        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 1000); // exactly the cap: succeeds
        assertEq(stream.accruedQuota(streamId), 0, "drained to cap");

        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.InsufficientAccruedQuota.selector, uint256(0), uint256(1)
            )
        );
        stream.spendFromStream(streamId, 1);
    }

    // ================= replay / unauthorised =================

    /// @notice CHECKPOINT REPLAY is harmless: repeating a checkpoint in
    ///         the same block is a no-op (same value, same checkpointAt);
    ///         checkpointing after warping time BACKWARDS is a no-op
    ///         (monotone-forward only); a later checkpoint advances
    ///         exactly. There is no nonce or allowance to replay.
    function test_checkpoint_replay() public {
        bytes32 streamId = stream.createStream(
            bytes32(uint256(0xC4E)), user, 10, 1_000_000, block.timestamp, block.timestamp + 10_000
        );
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(streamId);
        uint256 checkpointAt = stream.getStream(streamId).checkpointAt;
        assertEq(stream.accruedQuota(streamId), 100, "first checkpoint");

        // Same-block replay: no-op.
        stream.checkpointStream(streamId);
        assertEq(stream.getStream(streamId).checkpointAt, checkpointAt, "replay: checkpointAt unchanged");
        assertEq(stream.accruedQuota(streamId), 100, "replay: value unchanged");

        // Warp backwards (test-only time travel): no-op, never deflates.
        vm.warp(checkpointAt - 5);
        stream.checkpointStream(streamId);
        assertEq(stream.getStream(streamId).checkpointAt, checkpointAt, "backwards: no-op");
        assertEq(stream.accruedQuota(streamId), 100, "backwards: value unchanged");

        // Forward again: advances exactly.
        vm.warp(checkpointAt + 10);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 200, "advances exactly");
    }

    /// @notice UNAUTHORISED CHECKPOINT: checkpointing is permissionless
    ///         BY DESIGN (like rollover()), so an attacker CAN call it —
    ///         but the value is recomputed absolutely from stored state,
    ///         so the attacker can only materialise the TRUE live
    ///         accrual: no inflation, no quota creation. Attacker calls
    ///         on unknown/cancelled streams revert.
    function test_checkpoint_unauthorizedCheckpoint() public {
        bytes32 id = createActivePolicy(user);
        uint256 rate = 0.001 ether; // per second
        uint256 start = block.timestamp - 100;
        bytes32 streamId = stream.createStream(id, user, rate, 10 ether, start, block.timestamp + 1 days);

        // The attacker checkpoints first: succeeds, but the value is
        // exactly the true live accrual — nothing more.
        vm.prank(attacker);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "attacker checkpoint == true accrual");
        assertEq(
            stream.accruedQuota(streamId),
            _expectedLive(rate, 10 ether, start, block.timestamp + 1 days),
            "no inflation possible"
        );

        // The owner's later checkpoint at the same instant agrees exactly
        // (no double-count, no drift from the attacker's call).
        vm.warp(block.timestamp + 50);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.15 ether, "owner checkpoint agrees");

        // Attacker cannot checkpoint what does not exist / is cancelled.
        vm.prank(attacker);
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.checkpointStream(bytes32(uint256(0xDEAD)));

        bytes32 doomed = stream.createStream(id, user2, rate, 10 ether, start, block.timestamp + 1 days);
        stream.cancelStream(doomed);
        vm.prank(attacker);
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.checkpointStream(doomed);
    }

    // ================= settlement uses the checkpoint =================

    /// @notice SETTLEMENT USES THE CHECKPOINT: uncheckpointed accrual is
    ///         NEVER spent. Op 1 settles from the checkpoint; op 2 (after
    ///         a warp with no checkpoint) settles only the checkpointed
    ///         remainder from the stream even though live accrual is far
    ///         larger; only after a checkpoint does the new accrual
    ///         become spendable. Fails on old code (settlement would use
    ///         live accrual for op 2).
    function test_checkpoint_postOpSettlementUsesCheckpoint() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        uint256 rate = 0.00001 ether; // per second
        bytes32 streamId =
            stream.createStream(id, user, rate, 10 ether, block.timestamp - 100, block.timestamp + 1 days);
        paymaster.setStream(id, user, streamId);
        createActivePolicy(user);
        stream.checkpointStream(streamId); // 0.001 ether

        sponsoredUserOp(user, id, 0, ACTUAL_GAS_COST); // op 1: stream 0.00087
        assertEq(stream.getStream(streamId).spent, SETTLED_PER_OP, "op 1 from stream");
        assertEq(registry.getUserSpent(id, user), 0, "op 1: base untouched");

        vm.warp(block.timestamp + 1000); // live now 0.011 ether; checkpoint still 0.001
        sponsoredUserOp(user, id, 0, ACTUAL_GAS_COST); // op 2
        assertEq(stream.getStream(streamId).spent, 0.001 ether, "op 2: stream capped at checkpoint");
        assertEq(
            registry.getUserSpent(id, user),
            SETTLED_PER_OP - 0.00013 ether,
            "op 2: base absorbs the rest"
        );

        stream.checkpointStream(streamId); // now materialises the 0.011
        assertEq(stream.accruedQuota(streamId), 0.011 ether - 0.001 ether, "new accrual spendable now");
    }

    /// @notice SPEND REQUIRES A CHECKPOINT: `spendFromStream` reverts on
    ///         uncheckpointed accrual (fail-closed at settlement too),
    ///         then succeeds after the checkpoint. Fails on old code
    ///         (spend would succeed on live accrual).
    function test_checkpoint_spendRequiresCheckpoint() public {
        // Phase 8.5.9 (change 17): spends must come from the stream
        // policy's paymaster, so the stream is created for a REAL policy.
        bytes32 policyId = createActivePolicy(user);
        bytes32 streamId = stream.createStream(
            policyId, user, 10, 1_000_000, block.timestamp, block.timestamp + 10_000
        );
        vm.warp(block.timestamp + 50); // live 500, checkpointed 0
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.InsufficientAccruedQuota.selector, uint256(0), uint256(1)
            )
        );
        stream.spendFromStream(streamId, 1);

        stream.checkpointStream(streamId);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 1);
        assertEq(stream.accruedQuota(streamId), 499, "spend after checkpoint");
    }

    // ================= fuzz + invariant =================

    /// @notice FUZZ / INVARIANT: across random rates, caps and checkpoint
    ///         gaps, the checkpoint NEVER decreases, NEVER exceeds the cap,
    ///         and EQUALS min(cap, rate x elapsed) exactly (no pause).
    ///         Fails on old code (no checkpoint exists to assert on).
    function testFuzz_checkpointMonotoneExact(
        uint256 rate,
        uint256 cap,
        uint256 g1,
        uint256 g2,
        uint256 g3
    ) public {
        rate = bound(rate, 1, 1e12);
        cap = bound(cap, 1, 1e18);
        g1 = bound(g1, 0, 30 days);
        g2 = bound(g2, 0, 30 days);
        g3 = bound(g3, 0, 30 days);
        uint256 t0 = block.timestamp;
        uint256 end = t0 + 365 days;
        bytes32 streamId = stream.createStream(bytes32(uint256(0xF)), user2, rate, cap, t0, end);

        uint256 prevCheckpoint = 0;
        uint256 elapsed = 0;
        uint256[3] memory gaps = [g1, g2, g3];
        for (uint256 i = 0; i < 3; i++) {
            vm.warp(t0 + elapsed + gaps[i]);
            elapsed += gaps[i];
            stream.checkpointStream(streamId);
            uint256 cp = stream.getStream(streamId).accruedCheckpoint;
            assertGe(cp, prevCheckpoint, "checkpoint never decreases");
            assertLe(cp, cap, "checkpoint never exceeds cap");
            uint256 expected = rate * elapsed;
            if (expected > cap) expected = cap;
            assertEq(cp, expected, "checkpoint == min(cap, rate x elapsed)");
            assertEq(stream.accruedQuota(streamId), cp, "available == checkpoint while unspent");
            prevCheckpoint = cp;
        }
    }

    /// @notice FUZZ: spend never exceeds the CHECKPOINTED available
    ///         amount (Invariant IV through the checkpoint). Mirrors the
    ///         pre-8.4 fuzz test, with the checkpoint inserted.
    function testFuzz_checkpointSpendNeverExceedsAvailable(
        uint256 rate,
        uint256 cap,
        uint256 warpS,
        uint256 amount
    ) public {
        rate = bound(rate, 1, 1e9);
        cap = bound(cap, 1, 1e15);
        warpS = bound(warpS, 0, 30 days);
        // Phase 8.5.9 (change 17): spends must come from the stream
        // policy's paymaster, so the stream is created for a REAL policy.
        bytes32 policyId = createActivePolicy(user);
        bytes32 streamId =
            stream.createStream(policyId, user2, rate, cap, block.timestamp, block.timestamp + 365 days);
        vm.warp(block.timestamp + warpS);
        stream.checkpointStream(streamId);
        uint256 available = stream.accruedQuota(streamId);
        amount = bound(amount, 0, 2 * cap + 1);
        vm.prank(address(paymaster));
        if (amount <= available) {
            stream.spendFromStream(streamId, amount);
            assertEq(stream.accruedQuota(streamId), available - amount);
        } else {
            vm.expectRevert(
                abi.encodeWithSelector(
                    GasStreamController.InsufficientAccruedQuota.selector, available, amount
                )
            );
            stream.spendFromStream(streamId, amount);
        }
    }

    /// @notice FUZZ / INVARIANT: a checkpoint that would overflow checked
    ///         arithmetic REVERTS (Panic 0x11) and leaves the stored
    ///         checkpoint untouched — overflow never credits quota, and a
    ///         failed checkpoint never corrupts the previous value.
    function testFuzz_checkpointOverflowRevertsAndPreserves(uint256 rate, uint256 elapsed) public {
        rate = bound(rate, 2 ** 255, type(uint256).max);
        elapsed = bound(elapsed, 2, 1000);
        bytes32 streamId = stream.createStream(
            bytes32(uint256(0xF)), user2, rate, type(uint256).max, block.timestamp, block.timestamp + 365 days
        );
        vm.warp(block.timestamp + elapsed);
        vm.expectRevert(); // Panic(0x11) arithmetic overflow
        stream.checkpointStream(streamId);
        assertEq(stream.getStream(streamId).checkpointAt, 0, "failed checkpoint preserves state");
        assertEq(stream.accruedQuota(streamId), 0, "no quota credited by overflow");
    }

    /// @notice FUZZ / INVARIANT: checkpoint values never decrease across
    ///         pause/unpause cycles, and a pause never accrues.
    function testFuzz_checkpointPauseNeverAccrues(uint256 pauseAt, uint256 resumeAt, uint256 checkAt) public {
        pauseAt = bound(pauseAt, 0, 100);
        resumeAt = bound(resumeAt, pauseAt, 200);
        checkAt = bound(checkAt, resumeAt, 300);
        uint256 t0 = block.timestamp;
        bytes32 streamId =
            stream.createStream(bytes32(uint256(0xF)), user2, 10, 1_000_000, t0, t0 + 1000);
        vm.warp(t0 + pauseAt);
        stream.pauseStream(streamId);
        stream.checkpointStream(streamId);
        uint256 atPause = stream.getStream(streamId).accruedCheckpoint;
        vm.warp(t0 + resumeAt);
        stream.checkpointStream(streamId);
        assertEq(stream.getStream(streamId).accruedCheckpoint, atPause, "no accrual while paused");
        stream.unpauseStream(streamId);
        vm.warp(t0 + checkAt);
        stream.checkpointStream(streamId);
        uint256 liveSeconds = checkAt - (resumeAt - pauseAt);
        assertEq(stream.accruedQuota(streamId), 10 * liveSeconds, "exact after resume");
        assertGe(stream.getStream(streamId).accruedCheckpoint, atPause, "checkpoint never decreases");
    }
}
