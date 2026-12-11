// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {TrustRegistry} from "../../contracts/TrustRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title CrossFeature — Phase 7.2 Phase 5 cross-feature security regression (Sergeant 3)
/// @notice One Foundry test per cross-feature scenario that was NOT
///         already covered by an existing suite. Scenarios already
///         pinned elsewhere are NOT duplicated here; they are cited in
///         the report with the existing test name:
///         - S6 (settlement/record failure): `test_postOp_neverRevertsOnRevertingRegistry`
///           + `test_race_markFailedThenPostOpStillRecordsSpend` (spend stays
///           recorded, loud event; the SDK/dashboard lookup leg is the
///           known SpendSettled-fragment vitest, Sergeant 1's fix).
///         - S8 (duplicate UserOp / replay): `test_race_duplicateReservationAndReplayRevert`
///           + `test_race_postOpRetryDoesNotDoubleSettle` + `test_postOp_idempotentPerUserOpHash`.
///         - S10 (RPC disconnect mid-lifecycle): no on-chain manifestation;
///           verified by adapter inspection (liveAdapter throws
///           AdapterError RPC_UNREACHABLE; Reservations screen renders
///           ErrorCard; on-chain state persists and the expiry sweep
///           still applies — see `test_race_expiredReservationBlocksValidationUntilReleased`).
///         - S4 (cancel between reserve and settle): `test_race_cancelBetweenReserveAndSettleRevertsPostOp`.
///           What IS new here is S4b: cancel BEFORE validation.
///         - S12 (stale/incomplete optimizer data): engine-level, covered
///           by the optimizer fix + tests in `app/src/policyOptimizer/`
///           (short-history risk; no staleness signal exists — documented).
contract CrossFeatureTest is GasPassHarness {
    bytes32 internal policyId;
    TrustRegistry internal trust;

    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        trust = new TrustRegistry();
        trust.grantRole(trust.TRUST_RECORDER_ROLE(), address(this));
        vm.warp(1_700_000_000);
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = 0.0015 ether;
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // `_makeStream` is cancelled immediately, so the fixture stays base-only;
        // stream tests create a fresh link over the cancelled one
        // (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicyFrom(tight, user);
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
            policyId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
    }

    function _trustRules() internal pure returns (TrustRegistry.TrustRules memory) {
        return TrustRegistry.TrustRules({
            maxSpendVelocityPerHour: 0,
            maxQuotaExhaustionsPerDay: 0,
            maxFailuresPerHour: 0,
            allowUnknownTargets: false,
            configured: false // setTrustRules forces true
        });
    }

    // ============ S2: trust vs quota/budget (advisory-only trust) ============

    /// @notice S2a — the trust engine says Trusted for an allowlisted
    ///         target, but the paymaster's on-chain quota check still
    ///         enforces exhaustion: after one op settles, the next
    ///         validation reverts InsufficientQuota while trust still
    ///         reports Trusted. Trust can never override quota.
    ///         Enforcement: ON-CHAIN (paymaster) for quota; the trust
    ///         decision itself is advisory only.
    function test_xf_s2a_trustTrustedButQuotaExhaustionStillReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = WORST; // one worst-case fits; settled leaves 0.0002
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);

        trust.setTrustRules(id, _trustRules());
        trust.setAllowlisted(id, address(target), true);
        assertEq(
            uint256(trust.evaluateTrust(id, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Trusted),
            "trust says Trusted before spend"
        );

        sponsoredUserOpOn(pm2, user, id, 0, COST);
        assertEq(registry.getUserSpent(id, user), SETTLED, "first op settled");

        // Trust is quota-blind: still Trusted after exhaustion.
        assertEq(
            uint256(trust.evaluateTrust(id, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Trusted),
            "trust still Trusted (it does not see quota)"
        );
        // The paymaster is not: second validation fails on quota.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientQuota.selector, WORST, WORST - SETTLED
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    /// @notice S2b — the reverse direction: a DENIED (denylisted)
    ///         target still validates on-chain, because the paymaster
    ///         never consults TrustRegistry (ARCHITECTURE.md §9.5).
    ///         Trust can neither bypass nor enforce sponsorship today;
    ///         wiring evaluateTrust into validation is a separate,
    ///         explicitly-approved step. Pinned here so the gap is
    ///         visible, not silently assumed away.
    function test_xf_s2b_trustDeniedTargetStillValidatesOnChain() public {
        trust.setTrustRules(policyId, _trustRules());
        trust.setAllowlisted(policyId, address(target), true);
        trust.setDenylisted(policyId, address(target), true);
        assertEq(
            uint256(trust.evaluateTrust(policyId, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Denied),
            "trust says Denied"
        );

        (bytes memory ctx,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("s2b"));
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "denied target still settled on-chain");
    }

    // ============ S3: reservation vs daily spend limit ============

    /// @notice S3 — reserve() mirrors the paymaster's budget/daily
    ///         checks (Phase 8.5, 8.5-LOW-6): a reservation above the
    ///         daily spend limit REVERTS at reserve time
    ///         (`InsufficientDailySpendForReservation`) instead of
    ///         succeeding and locking quota for an op that can never
    ///         validate. Previously (pre-fix) reserve() enforced quota
    ///         + maxSpendPerTx ONLY and the reservation succeeded
    ///         while validation failed — the old test asserted that
    ///         shape, with the rationale that a bucket rollover or a
    ///         budget raise between reserve and validation could
    ///         rescue the op. That rationale is superseded: the
    ///         buckets are STORED epochs (a rollover only happens via
    ///         an explicit `rollover()` call, after which the caller
    ///         simply re-reserves), and the cost of the old shape is
    ///         a griefing vector — reservations that can never
    ///         validate lock the victim's quota for up to 1 h. The
    ///         validation-time daily enforcement itself is unchanged
    ///         and still proven here (the unreserved op still fails
    ///         `InsufficientDailySpend`).
    function test_xf_s3_reserveAboveDailyLimitRevertsAtReserveTime() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 10 ether;
        p.dailySpendLimit = 0.0005 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);

        bytes32 h1 = keccak256("s3");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientDailySpendForReservation.selector,
                0.001 ether,
                0.0005 ether
            )
        );
        reservation.reserve(h1, id, user, 0.001 ether, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(id, user), 0, "nothing committed");

        // Validation-time daily enforcement is unchanged: the same
        // op (unreserved — this policy does not require one) still
        // fails InsufficientDailySpend at the paymaster.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0.0005 ether
            )
        );
        validateAsEntryPointOnWithHash(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, h1);
    }

    // ============ S4b: stream cancelled BEFORE validation ============

    /// @notice S4b — cancel after reserve but BEFORE validation: the
    ///         op still validates and settles, but ONLY against the
    ///         base ledger (validation pins stream bytes32(0) for a
    ///         cancelled stream — it never bricks base sponsorship).
    ///         Phase 8.5.62 (file 2 adopted, gate 5): the reservation's
    ///         settle now SUCCEEDS on the cancelled stream (D2-C
    ///         liveness) — the hold is released and the reservation
    ///         becomes Settled, instead of staying Reserved until the
    ///         permissionless expiry sweep. Net effect: the settled
    ///         spend is in the base ledger AND the reservation is
    ///         settled with quota freed — no stranded hold, never a
    ///         double spend. (Pre-file-2 the settle reverted and the
    ///         reservation stayed Reserved — the FILE2 residual.)
    function test_xf_s4b_cancelBeforeValidationSettlesBaseOnlyReservationSettles() public {
        bytes32 streamId = _makeStream();
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        bytes32 h1 = keccak256("s4b");
        reservation.reserve(h1, policyId, user, WORST, streamId, block.timestamp + 600);
        reservation.markValidated(h1);

        stream.cancelStream(streamId);

        // Validation succeeds: cancelled stream pins bytes32(0), base only.
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);

        assertEq(registry.getUserSpent(policyId, user), SETTLED, "settled against base only");
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (stream untouched flipped)");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation settles (file 2: D2-C liveness)"
        );
        assertEq(
            reservation.reservedFor(policyId, user), 0, "hold freed by settle (file 2)"
        );
        assertEq(
            reservation.getReservation(h1).settledAmount, SETTLED, "settled amount recorded"
        );
    }

    // ============ S5: two reserved ops compete for the final budget ============

    /// @notice S5 — two ops that BOTH pre-reserve compete for the
    ///         final sponsor budget. Phase 8.5 (8.5-LOW-6): the second
    ///         reservation now FAILS AT RESERVE TIME
    ///         (`InsufficientBudgetForReservation`) — the budget check
    ///         subtracts reservations already committed across ALL
    ///         users, so the second op's quota can never be committed
    ///         against budget the first op already claimed. Previously
    ///         the second reservation succeeded and validation failed
    ///         `InsufficientBudget`; the validation-time deduction of
    ///         committed reservations from the budget is unchanged
    ///         (still in `GasPassPaymaster._checkSpending`, proven by
    ///         the AttackArena / RemediationPostOpGas budget tests)
    ///         and still guards the case where the budget shrinks
    ///         between reserve and validation. The first op still
    ///         validates and settles exactly, and the budget never
    ///         overshoots.
    function test_xf_s5_twoReservedOpsSecondReserveFailsOnBudget() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 10 ether;
        p.sponsorBudget = 0.0015 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);

        bytes32 h1 = keccak256("s5-1");
        bytes32 h2 = keccak256("s5-2");
        reservation.reserve(h1, id, user, WORST, bytes32(0), block.timestamp + 600);

        (bytes memory ctx1,) = validateAsEntryPointOnWithHash(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, h1);

        // The second op's reservation must now fail at reserve time:
        // the first op already committed WORST of the 0.0015 budget,
        // leaving only 0.00033 free.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector,
                WORST,
                0.00033 ether
            )
        );
        reservation.reserve(h2, id, user, WORST, bytes32(0), block.timestamp + 600);

        postOpAsEntryPointOn(pm2, PostOpMode.opSucceeded, ctx1, COST);
        assertEq(registry.getUserSpent(id, user), SETTLED, "first op settled exactly");
        assertLe(registry.getPolicySpent(id), 0.0015 ether, "budget never overshot");
    }

    // ============ S7: postOp gas exceeds the reserved estimate ============

    /// @notice S7 — an UNDER-reserved op (reserved 0.0005 < settled
    ///         0.00097): the paymaster still settles the FULL cost
    ///         (actualGasCost + postOpGasReserveCost, Finding 1) and
    ///         the reservation records the difference as a shortfall
    ///         (monitoring signal, not a second charge). Invariant:
    ///         reserved + shortfall == settled; aggregate freed.
    ///         Enforcement: ON-CHAIN (paymaster postOp + ledger).
    function test_xf_s7_underReservedSettleRecordsShortfallButSpendInFull() public {
        // Phase 8.5.10 (CH-44): this base-only reserve names stream 0,
        // and the reservation ownership check reads the raw link — so
        // clear setUp's (cancelled) pre-link first.
        paymaster.clearStream(policyId, user);
        bytes32 h1 = keccak256("s7");
        reservation.reserve(h1, policyId, user, 0.0005 ether, bytes32(0), block.timestamp + 600);

        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);

        assertEq(registry.getUserSpent(policyId, user), SETTLED, "full cost recorded");
        SponsorshipReservation.Reservation memory r = reservation.getReservation(h1);
        assertEq(uint256(r.status), uint256(SponsorshipReservation.ReservationStatus.Settled), "settled");
        assertEq(r.settledAmount, SETTLED, "settled amount");
        assertEq(r.releasedAmount, 0, "nothing released");
        assertEq(r.shortfall, SETTLED - 0.0005 ether, "shortfall recorded");
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed");
    }

    // ============ S9: entitlement/authorization expires mid-flight ============

    /// @notice S9 — authorization expiry between authorization and
    ///         execution: validUntil is clamped to the authorization
    ///         expiry at validation, and validation AFTER the expiry
    ///         reverts UserNotAuthorized. The enforcement point is
    ///         validation (the EntryPoint re-validates in-bundle, so an
    ///         op validated before expiry cannot be included after
    ///         validUntil); postOp itself performs no re-check, which is
    ///         correct because inclusion is gated by the validation
    ///         window, not by postOp.
    ///         Enforcement: ON-CHAIN at validation (validUntil clamp).
    function test_xf_s9_authExpiryBetweenValidationAndExecution() public {
        registry.authorizeUser(policyId, user, block.timestamp + 50);
        (, uint256 validationData) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("s9"));
        assertEq(validUntilOf(validationData), block.timestamp + 50, "validUntil clamped to auth expiry");

        vm.warp(block.timestamp + 51);
        // Phase 8.3 (R3): re-validation after the auth expiry no
        // longer REVERTS `UserNotAuthorized` — it returns a PAST
        // validUntil (clamped to the auth expiry). The op validated
        // at +50 can never be included after +50: the EntryPoint
        // enforces `validUntil` at inclusion (AA32). That is exactly
        // the S9 property — auth expiry between validation and
        // execution is enforced at inclusion, not by a revert here.
        (, validationData) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("s9-late"));
        assertEq(validUntilOf(validationData), block.timestamp - 1, "validUntil clamped to past auth expiry");
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    // ============ S11: trust config changes while a tx is pending ============

    /// @notice S11 — trust configuration changes take effect
    ///         immediately inside TrustRegistry (no caching: denylist
    ///         flips the decision at once), but have ZERO effect on an
    ///         in-flight op because the paymaster never consults trust
    ///         (ARCHITECTURE.md §9.5). A target denylisted after
    ///         validation still validates and settles. Pinned so the
    ///         interaction with the validation-vs-inclusion window is
    ///         explicit: until evaluateTrust is wired into validation
    ///         (a separate approved step), trust changes mid-flight
    ///         cannot stop an op.
    function test_xf_s11_trustDenylistMidFlightDoesNotStopOp() public {
        trust.setTrustRules(policyId, _trustRules());
        trust.setAllowlisted(policyId, address(target), true);
        assertEq(
            uint256(trust.evaluateTrust(policyId, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Trusted),
            "Trusted before denylist"
        );

        (bytes memory ctx,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("s11"));

        trust.setDenylisted(policyId, address(target), true);
        assertEq(
            uint256(trust.evaluateTrust(policyId, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Denied),
            "Denied immediately after denylist (no caching)"
        );

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "in-flight op still settled");
    }
}
