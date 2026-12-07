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
    uint256 internal constant RESERVE_COST = 600_000 gwei; // 0.0006 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00092 ether
    uint256 internal constant WORST = 1_120_000 gwei; // default op worst-case
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        trust = new TrustRegistry();
        trust.grantRole(trust.TRUST_RECORDER_ROLE(), address(this));
        vm.warp(1_700_000_000);
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = 0.0015 ether;
        policyId = createActivePolicyFrom(tight, user);
    }

    function _makeStream() internal returns (bytes32 streamId) {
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
        bytes32 id = createActivePolicyFrom(p, user);

        trust.setTrustRules(id, _trustRules());
        trust.setAllowlisted(id, address(target), true);
        assertEq(
            uint256(trust.evaluateTrust(id, address(target), WORST)),
            uint256(TrustRegistry.TrustDecision.Trusted),
            "trust says Trusted before spend"
        );

        sponsoredUserOp(user, id, 0, COST);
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
        validateAsEntryPoint(buildUserOp(user, id), 0);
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

    /// @notice S3 — reserve() enforces quota + maxSpendPerTx ONLY: a
    ///         reservation above the daily spend limit SUCCEEDS, and
    ///         validation then fails InsufficientDailySpend. The
    ///         reservation must be freed explicitly (markFailed) — it
    ///         locks quota until then (bounded: <= maxSpendPerTx, own
    ///         quota only, <= 1h TTL). Daily/budget are deliberately
    ///         NOT checked at reserve time: they are validation-time
    ///         snapshots (a reservation made at 23:30 may execute after
    ///         the midnight bucket rollover; a budget may be raised
    ///         after reserving), so a reserve-time check would wrongly
    ///         reject reservations that could still validate.
    ///         Enforcement: daily limit ON-CHAIN at validation;
    ///         reservation-time daily/budget check: NONE (documented).
    function test_xf_s3_reserveAboveDailyLimitSucceedsButValidationFails() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 10 ether;
        p.dailySpendLimit = 0.0005 ether;
        bytes32 id = createActivePolicyFrom(p, user);

        bytes32 h1 = keccak256("s3");
        reservation.reserve(h1, id, user, 0.001 ether, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(id, user), 0.001 ether, "reservation committed");

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, WORST, 0.0005 ether
            )
        );
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, h1);

        reservation.markFailed(h1, "daily limit");
        assertEq(reservation.reservedFor(id, user), 0, "freed by markFailed");
    }

    // ============ S4b: stream cancelled BEFORE validation ============

    /// @notice S4b — cancel after reserve but BEFORE validation: the
    ///         op still validates and settles, but ONLY against the
    ///         base ledger (validation pins stream bytes32(0) for a
    ///         cancelled stream — it never bricks base sponsorship).
    ///         The reservation's settle then reverts (cancelled stream,
    ///         defence in depth) and postOp records it via
    ///         ReservationSettleFailed; the reservation stays Reserved
    ///         and keeps counting against available quota until the
    ///         permissionless expiry sweep frees it. Net effect is
    ///         fail-CLOSED (availability understated: the settled spend
    ///         is in the base ledger AND the reservation still counts),
    ///         never a silent fallback and never a double spend.
    function test_xf_s4b_cancelBeforeValidationSettlesBaseOnlyReservationStaysReserved() public {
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
        assertEq(stream.getStream(streamId).spent, 0, "stream untouched");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Reserved),
            "reservation stays Reserved (settle reverted on cancelled stream)"
        );
        assertEq(
            reservation.reservedFor(policyId, user), WORST, "still counted until swept (fail-closed)"
        );

        vm.warp(block.timestamp + 601);
        reservation.releaseExpired(h1);
        assertEq(reservation.reservedFor(policyId, user), 0, "freed by expiry sweep");
    }

    // ============ S5: two reserved ops compete for the final budget ============

    /// @notice S5 — two ops that BOTH pre-reserve compete for the
    ///         final sponsor budget: the second validation MUST fail
    ///         InsufficientBudget once the first op's committed amount
    ///         is subtracted from the remaining budget. (Pre-fix the
    ///         paymaster subtracted reservations from quota and daily
    ///         spend but NOT from the sponsor budget, so both ops
    ///         validated and the budget overshot by up to one
    ///         maxSpendPerTx. Fixed in GasPassPaymaster._checkSpending
    ///         to match the advisory _evaluateCosts path, which already
    ///         deducted reservations from the budget.)
    ///         Enforcement: ON-CHAIN at validation.
    function test_xf_s5_twoReservedOpsSecondValidationFailsOnBudget() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 10 ether;
        p.sponsorBudget = 0.0015 ether;
        bytes32 id = createActivePolicyFrom(p, user);

        bytes32 h1 = keccak256("s5-1");
        bytes32 h2 = keccak256("s5-2");
        reservation.reserve(h1, id, user, WORST, bytes32(0), block.timestamp + 600);

        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, id), 0, h1);

        // The second op reserves only after the first validated; its
        // validation must now see the first op's committed budget.
        reservation.reserve(h2, id, user, WORST, bytes32(0), block.timestamp + 600);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientBudget.selector, WORST, 0.00038 ether
            )
        );
        validateAsEntryPointWithHash(buildUserOp(user, id), 0, h2);

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        assertEq(registry.getUserSpent(id, user), SETTLED, "first op settled exactly");
        assertLe(registry.getPolicySpent(id), 0.0015 ether, "budget never overshot");
    }

    // ============ S7: postOp gas exceeds the reserved estimate ============

    /// @notice S7 — an UNDER-reserved op (reserved 0.0005 < settled
    ///         0.00092): the paymaster still settles the FULL cost
    ///         (actualGasCost + postOpGasReserveCost, Finding 1) and
    ///         the reservation records the difference as a shortfall
    ///         (monitoring signal, not a second charge). Invariant:
    ///         reserved + shortfall == settled; aggregate freed.
    ///         Enforcement: ON-CHAIN (paymaster postOp + ledger).
    function test_xf_s7_underReservedSettleRecordsShortfallButSpendInFull() public {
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
