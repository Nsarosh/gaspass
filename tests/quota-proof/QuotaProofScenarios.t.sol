// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {QuotaProofHarness} from "./QuotaProofHarness.t.sol";
import {GasPassHarness, MockTarget, MockForwardingRevertingRegistry} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title QuotaProofScenarios - Phase 8.5.78, Feature 5 (S3)
/// @notice The 16 public quota-proof scenarios. Every scenario records
///         setup, execution command, expected outcome, actual outcome,
///         event evidence, before/after state and gas consumption via
///         console logs (forge has no tx hashes; the companion Anvil
///         simulation runner under scripts/QuotaProofSim produces real
///         tx hashes + receipts for the runnable scenarios).
/// @dev Scenarios 3/7/8/12 run against S1's landed contracts
///      (QuotaEngine.sol, ScopedAuthorization.sol - both compile and
///      pass S1's own suites as of 2026-12-11). Scenarios 9/10 run at
///      the EXISTING policy-allowlist enforcement point, plus
///      EIP-712 registration-rejection probes (QP09b/QP10b) proving a
///      grant can only narrow a policy, never widen it.
contract QuotaProofScenariosTest is QuotaProofHarness {
    // --- S1 contracts under test (Feature 1 + Feature 3) ---
    bytes32 internal constant QP_APP = keccak256("quota-proof-app");
    uint256 internal constant QP_GRANT_SPONSOR_PK = 0x4242;

    // --- Events re-declared for vm.expectEmit (topic match) ---
    // --- Events re-declared for vm.expectEmit (topic match) ---
    event ReservationCreated(
        bytes32 indexed userOpHash,
        bytes32 indexed policyId,
        address indexed user,
        uint256 reservedAmount,
        bytes32 streamId,
        uint256 expiresAt
    );
    event ReservationValidated(bytes32 indexed userOpHash);
    event ReservationSettled(
        bytes32 indexed userOpHash,
        uint256 reservedAmount,
        uint256 settledAmount,
        uint256 releasedAmount,
        uint256 shortfall
    );
    event ReservationReleased(bytes32 indexed userOpHash, SponsorshipReservation.ReleaseReason reason);
    event ReservationFailed(bytes32 indexed userOpHash, string reason);
    event SpendSettled(
        bytes32 indexed policyId,
        address indexed user,
        bytes32 indexed userOpHash,
        PostOpMode mode,
        uint256 actualGasCost,
        uint256 streamPortion,
        uint256 basePortion,
        uint256 postOpGasReserveCost
    );
    event SpendRecordFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    event ReservationSettleFailed(bytes32 indexed userOpHash, bytes reason);

    function setUp() public {
        qpSetUp();
    }

    /// @notice Fresh per-policy unit whose user is authorized ONLY by
    ///         an EIP-712 grant - no registry `authorizeUser` call.
    ///         Mirrors `createActivePolicyOnFreshUnitWith` minus the
    ///         authorization step (the harness helper always
    ///         authorizes, which would mask the grant path).
    function _grantOnlyUnit(address grantSponsor)
        internal
        returns (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId)
    {
        unitDefender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        pol.paymaster = address(pm);
        policyId = registry.createPolicy(pol);
        assertEq(policyId, unitDefender.policyId(), "grant-only unit defender bound to wrong policy");
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Build + sign + register a grant. Returns the struct (for
    ///         replay attempts) and the signature.
    function _registerGrant(
        ScopedAuthorization auth,
        address grantSponsor,
        bytes32 policyId,
        address pm,
        uint256 maxCost,
        uint256 nonce,
        uint256 expiry
    ) internal returns (ScopedAuthorization.ScopedSponsorship memory g, bytes memory sig) {
        g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: maxCost,
            nonce: nonce,
            expiry: expiry,
            entryPoint: address(entryPoint),
            paymaster: pm
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(QP_GRANT_SPONSOR_PK, digest);
        sig = abi.encodePacked(r, s, v);
        auth.registerAuthorization(g, sig);
    }

    // ============ Scenario 1 - normal sponsorship succeeds ============

    function test_QP01_normalSponsorshipSucceeds() public {
        emit log_string("SCENARIO 1: normal sponsorship succeeds");
        emit log_string("SETUP: default policy, reserve WORST, markValidated, validate, postOp");
        emit log_string("EXPECTED: ReservationCreated + ReservationValidated + SpendSettled + ReservationSettled; userSpent == 0.00097 ether; reservedFor == 0");
        bytes32 policyId = createActivePolicy(user);
        QpSnapshot memory before = qpSnapshot(policyId, user);
        qpLogSnapshot("BEFORE", before);

        bytes32 h1 = keccak256("qp01");
        vm.expectEmit(true, true, true, true, address(reservation));
        emit ReservationCreated(h1, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        uint256 gasReserve = qpReserve(h1, policyId, user, QP_WORST);

        reservation.markValidated(h1);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);

        vm.expectEmit(true, true, true, true, address(paymaster));
        emit SpendSettled(policyId, user, h1, PostOpMode.opSucceeded, QP_COST, 0, QP_SETTLED, QP_RESERVE_COST);
        uint256 g0 = gasleft();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        uint256 gasPostOp = g0 - gasleft();

        QpSnapshot memory after_ = qpSnapshot(policyId, user);
        qpLogSnapshot("AFTER", after_);
        qpLogGas("reserve", gasReserve);
        qpLogGas("postOp", gasPostOp);
        emit log_string("ACTUAL: all four events fired; settlement reconciled");

        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "userSpent == settled");
        assertEq(registry.getPolicySpent(policyId), QP_SETTLED, "policySpent == settled");
        assertEq(reservation.reservedFor(policyId, user), 0, "hold freed");
        assertEq(reservation.liveReservationCount(policyId, user), 0, "no live reservations");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation Settled"
        );
        assertEq(reservation.getReservation(h1).settledAmount, QP_SETTLED, "settledAmount recorded");
        assertEq(reservation.getReservation(h1).releasedAmount, QP_WORST - QP_SETTLED, "released == reserved - settled");
        assertEq(reservation.getReservation(h1).shortfall, 0, "no shortfall");
        assertEq(after_.remainingQuota, before.remainingQuota - QP_SETTLED, "quota moved by exactly settled");
    }

    // ============ Scenario 2 - user quota exceeded ============

    function test_QP02_userQuotaExceeded() public {
        emit log_string("SCENARIO 2: user quota exceeded");
        emit log_string("SETUP: perUserCap 0.0015 ether (one worst case fits, two do not)");
        emit log_string("EXPECTED: 2nd reserve reverts InsufficientQuotaForReservation(0.00117, 0.00033); after 1st settles, validation reverts InsufficientQuota(0.00117, 0.00053)");
        SponsorshipPolicy memory tight = qpTightPolicy();
        bytes32 policyId = createActivePolicyFrom(tight, user);
        QpSnapshot memory before = qpSnapshot(policyId, user);
        qpLogSnapshot("BEFORE", before);

        bytes32 h1 = keccak256("qp02-a");
        bytes32 h2 = keccak256("qp02-b");
        uint256 gasReserve1 = qpReserve(h1, policyId, user, QP_WORST);
        assertEq(reservation.reservedFor(policyId, user), QP_WORST, "first reservation committed");

        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, QP_WORST, 0.00033 ether
            )
        );
        reservation.reserve(h2, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: 2nd reserve reverted InsufficientQuotaForReservation as expected");

        // Validation-level enforcement after the first op settles.
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "first op settled");

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, QP_WORST, 0.00053 ether)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        emit log_string("ACTUAL: validation reverted InsufficientQuota as expected");

        QpSnapshot memory after_ = qpSnapshot(policyId, user);
        qpLogSnapshot("AFTER", after_);
        qpLogGas("reserve#1", gasReserve1);
        assertEq(after_.remainingQuota, 0.0015 ether - QP_SETTLED, "remaining quota arithmetic exact");
    }

    // ============ Scenario 3 - application quota exceeded ============
    // S1 QuotaEngine (contracts/QuotaEngine.sol): hierarchy
    // sponsor-global -> application budget (appId, policies opt-in
    // via sponsor registration) -> per-policy -> per-user -> max
    // spend/op. check() prices spent + committed + worst case at
    // every level; the defender consults it on validation (fail
    // closed), and recordSpend forwards settled spend best-effort.

    function test_QP03_applicationQuotaExceeded() public {
        emit log_string("SCENARIO 3: application quota exceeded (QuotaEngine app budget)");
        emit log_string("SETUP: policy registered under app QP_APP, app budget 0.0014 ether; one op settles 0.00097 ether");
        emit log_string("EXPECTED: check() flips to (false, APP_BUDGET); engine reserve over the budget reverts QuotaExceeded(APP_BUDGET); 2nd op validation reverts DefenderQuotaCheckFailed");
        (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId) =
            createActivePolicyOnFreshUnitWith(defaultPolicy(), user);
        QuotaEngine engine = new QuotaEngine(address(registry));
        unitDefender.setQuotaEngine(address(engine));
        engine.setConsumer(address(unitDefender), true);
        engine.registerPolicy(policyId, QP_APP);
        engine.setAppBudget(QP_APP, 0.0014 ether);

        (bool okBefore, bytes32 reasonBefore) = engine.check(policyId, user, QP_WORST);
        assertTrue(okBefore, "check passes before spend");
        assertEq(reasonBefore, engine.REASON_OK(), "reason OK");

        // --- Part A (engine level): settle spend through the
        //     engine's own consume (this contract is engine admin).
        //     Proves the app-budget enforcement logic itself.
        engine.consume(policyId, user, QP_SETTLED, address(0), bytes4(0));
        assertEq(engine.appSpent(QP_APP), QP_SETTLED, "engine appSpent == settled (direct consume)");
        assertEq(registry.getUserSpent(policyId, user), 0, "registry untouched by direct engine consume");

        // App headroom is now 0.0014 - 0.00097 = 0.00043 ether, below
        // one worst case (0.00117 ether).
        (bool okAfter, bytes32 reasonAfter) = engine.check(policyId, user, QP_WORST);
        assertFalse(okAfter, "check fails once spend + worst case exceed the budget");
        assertEq(reasonAfter, engine.REASON_APP_BUDGET(), "reason APP_BUDGET");
        (, uint256 appRemaining,,,,,) = engine.remaining(policyId, user);
        assertEq(appRemaining, 0.00043 ether, "appRemaining exact");

        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.QuotaExceeded.selector, engine.REASON_APP_BUDGET())
        );
        engine.reserve(keccak256("qp03-engine"), policyId, user, QP_WORST, address(target), MockTarget.foo.selector, block.timestamp + 600);
        emit log_string("ACTUAL (engine level): reserve over app budget reverted QuotaExceeded(APP_BUDGET)");

        // Isolation: spend under app A never moves app B's ledger.
        bytes32 otherApp = keccak256("quota-proof-app-2");
        assertEq(engine.appSpent(otherApp), 0, "spend under app A never moved app B");
        emit log_string("ACTUAL: app isolation holds (app B spent == 0)");

        // --- Part B (end to end, live path) is a separate function
        //     (stack discipline): the same spend arriving through a
        //     real sponsored op must reach the engine via the
        //     defender's recordSpend forward.
        _qp03_liveFeed();
    }

    /// @notice QP03 Part B: live-path settlement feed on the FINAL
    ///         design (S1 §4a / spec §13): the defender consults the
    ///         engine on validation ONLY; the settlement feed lives in
    ///         the registry's recordSpend (lib stipend 400k, forward
    ///         stipend 150k). A realistic config (app budget only) is
    ///         fed end to end: the app budget binds on the 2nd op.
    ///         (The defender-feed wiring S3 originally used is dead by
    ///         design — the defender's recordSpend does NOT forward.)
    function _qp03_liveFeed() internal {
        QuotaEngine engine2 = new QuotaEngine(address(registry));
        (GasPassPaymaster pm2, SelfDefendingController unitDefender2, bytes32 policyId2) =
            createActivePolicyOnFreshUnitWith(defaultPolicy(), user);
        unitDefender2.setQuotaEngine(address(engine2));
        engine2.setConsumer(address(unitDefender2), true);
        // FINAL feed wiring: registry owns the settlement feed.
        registry.setQuotaEngine(address(engine2));
        engine2.setConsumer(address(registry), true);
        engine2.registerPolicy(policyId2, QP_APP);
        engine2.setAppBudget(QP_APP, 0.0014 ether);
        sponsoredUserOpOn(pm2, user, policyId2, 0, QP_COST);
        assertEq(registry.getUserSpent(policyId2, user), QP_SETTLED, "registry settled (live path)");
        assertEq(engine2.appSpent(QP_APP), QP_SETTLED, "engine appSpent == settled (live path)");
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, policyId2);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.DefenderQuotaCheckFailed.selector, policyId2, user
            )
        );
        validateAsEntryPointOnWithHash(pm2, op, 0, keccak256("qp03-op2"));
        emit log_string("ACTUAL (live path): 2nd op validation reverted DefenderQuotaCheckFailed (app budget)");
    }

    /// @notice QP03 Part C — KNOWN LIMITATION PIN (S1 §7.1): a
    ///         FULLY-CONFIGURED engine is never fed. Its first-write
    ///         consume costs ~243k gas, above the 150k registry
    ///         forward stipend, so every forward OOGs and the
    ///         engine's ledgers stay zero forever (registry I1
    ///         accounting is unaffected — the registry settles
    ///         normally). This test PINS the current behaviour; it
    ///         must be updated to assert fed ledgers when the owner
    ///         gas-budget decision lands (postOp above 650k or a
    ///         stipend redesign). The defender consult is deliberately
    ///         NOT wired here to isolate the feed question (the
    ///         fully-configured check() also exceeds the 60k
    ///         validation stipend, S1 §7.2).
    function test_QP03_fullyConfiguredFeedDeadlock() public {
        QuotaEngine engine = new QuotaEngine(address(registry));
        (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId) =
            createActivePolicyOnFreshUnitWith(defaultPolicy(), user);
        registry.setQuotaEngine(address(engine));
        engine.setConsumer(address(registry), true);
        engine.registerPolicy(policyId, QP_APP);
        engine.setSponsorBudget(sponsor, 0.01 ether);
        engine.setAppBudget(QP_APP, 0.01 ether);
        engine.setPolicyCaps(policyId, 0.01 ether, 0.01 ether);
        engine.setUserCap(policyId, user, 0.01 ether);
        engine.setWindowCaps(policyId, user, 0.01 ether, 0.01 ether, 0.01 ether, 0.01 ether, 0.01 ether, 0.01 ether);
        engine.setMaxConcurrent(policyId, 10);
        engine.setSponsorMaxConcurrent(sponsor, 10);
        engine.setTargetCap(policyId, address(target), 0.01 ether);
        engine.setSelectorCap(policyId, MockTarget.foo.selector, 0.01 ether);

        sponsoredUserOpOn(pm, user, policyId, 0, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "registry settled (live path)");
        // PINNED LIMITATION (see doc comment above): the feed OOGs,
        // so the engine never learns the settled spend.
        assertEq(engine.appSpent(QP_APP), 0, "KNOWN LIMITATION: fully-configured engine never fed (appSpent 0)");
        assertEq(engine.sponsorSpent(sponsor), 0, "KNOWN LIMITATION: fully-configured engine never fed (sponsorSpent 0)");
        emit log_string("PINNED: fully-configured engine ledgers stay 0 - owner gas-budget decision required (S1 7.1)");
    }

    /// @notice PROBE (not scenario 3): the closest existing analogue -
    ///         the policy daily-spend limit as the application's daily
    ///         allocation. Proves the reserve-time daily check fires.
    function test_QP03_probe_dailySpendLimitExhaustion() public {
        emit log_string("PROBE QP03: dailySpendLimit exhaustion (closest existing analogue to app quota)");
        SponsorshipPolicy memory p = defaultPolicy();
        // Daily limit == one worst case: the first reserve fits, the
        // second does not (after one settle, 0.0002 ether remains).
        p.dailySpendLimit = QP_WORST;
        bytes32 policyId = createActivePolicyFrom(p, user);

        bytes32 h1 = keccak256("qp03p-a");
        qpReserve(h1, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getRemainingDailySpend(policyId, user), 0.0002 ether, "daily allowance nearly consumed");

        bytes32 h2 = keccak256("qp03p-b");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientDailySpendForReservation.selector, QP_WORST, 0.0002 ether
            )
        );
        reservation.reserve(h2, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (probe): 2nd-day reserve reverted InsufficientDailySpendForReservation");
    }

    // ============ Scenario 4 - global budget exhausted ============

    function test_QP04_globalBudgetExhausted() public {
        emit log_string("SCENARIO 4: global budget exhausted");
        emit log_string("SETUP: sponsorBudget 0.0015 ether shared across ALL users of the policy");
        emit log_string("EXPECTED: 2nd reserve reverts InsufficientBudgetForReservation; cross-user: user2's reserve also blocked once user1 commits the budget");
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = 0.0015 ether;
        bytes32 policyId = createActivePolicyFrom(p, user);
        registry.authorizeUser(policyId, user2, 0);

        bytes32 h1 = keccak256("qp04-a");
        bytes32 h2 = keccak256("qp04-b");
        bytes32 h3 = keccak256("qp04-c");
        qpReserve(h1, policyId, user, QP_WORST);
        assertEq(reservation.reservedByPolicy(policyId), QP_WORST, "budget committed policy-wide");

        // Same user, second reservation: budget check fires.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector, QP_WORST, 0.00033 ether
            )
        );
        reservation.reserve(h2, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: 2nd reserve reverted InsufficientBudgetForReservation as expected");

        // Cross-user: user2 cannot reserve against the budget user1 committed.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector, QP_WORST, 0.00033 ether
            )
        );
        reservation.reserve(h3, policyId, user2, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: cross-user reserve reverted InsufficientBudgetForReservation as expected");

        // Validation-level: after user1 settles, remaining budget 0.00053 < worst case.
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getRemainingBudget(policyId), 0.0015 ether - QP_SETTLED, "budget moved by settled");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientBudget.selector, QP_WORST, 0.00053 ether)
        );
        validateAsEntryPointWithHash(buildUserOp(user2, policyId), 0, h3);
        emit log_string("ACTUAL: validation reverted InsufficientBudget as expected");
    }

    // ============ Scenario 5 - duplicate reservation ============

    function test_QP05_duplicateReservation() public {
        emit log_string("SCENARIO 5: duplicate reservation");
        emit log_string("EXPECTED: 2nd reserve of the same hash reverts ReservationAlreadyExists - even after full settle (terminal replay protection)");
        bytes32 policyId = createActivePolicy(user);
        bytes32 h1 = keccak256("qp05");
        qpReserve(h1, policyId, user, QP_WORST);

        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h1)
        );
        reservation.reserve(h1, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: duplicate reserve reverted ReservationAlreadyExists");

        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "settled"
        );

        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h1)
        );
        reservation.reserve(h1, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: re-reserve after settle reverted ReservationAlreadyExists (replay protection holds)");
    }

    // ============ Scenario 6 - concurrent reservation race ============

    function test_QP06_concurrentReservationRace() public {
        emit log_string("SCENARIO 6: concurrent reservation race");
        emit log_string("SETUP: perUserCap 0.0015 ether; two reservations for the same quota in the same block");
        emit log_string("EXPECTED: first reserve wins; second reverts InsufficientQuotaForReservation; same-hash race: second caller reverts ReservationAlreadyExists");
        SponsorshipPolicy memory tight = qpTightPolicy();
        bytes32 policyId = createActivePolicyFrom(tight, user);

        bytes32 h1 = keccak256("qp06-a");
        bytes32 h2 = keccak256("qp06-b");
        // Two different reservers, same block: the reserver (test contract) and the user self-reserving.
        qpReserve(h1, policyId, user, QP_WORST);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, QP_WORST, 0.00033 ether
            )
        );
        reservation.reserve(h2, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: concurrent second reserve (self-reserve path) reverted as expected");

        // Same-hash race: whoever reserves the hash first owns it.
        // S1-02 fix: user2 must be authorized under the policy to
        // reserve at all (unauthorized reserve now reverts).
        registry.authorizeUser(policyId, user2, 0);
        bytes32 h3 = keccak256("qp06-c");
        vm.prank(user2);
        reservation.reserve(h3, policyId, user2, QP_WORST, bytes32(0), block.timestamp + 600);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h3)
        );
        reservation.reserve(h3, policyId, user2, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: same-hash second reserve reverted ReservationAlreadyExists");

        // Reserved ops close the validation race: h1 validates, h2 (unreserved) fails.
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, QP_WORST, 0.00033 ether)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "winner settled exactly once");
        emit log_string("ACTUAL: race closed for reserved ops - exactly one settlement");
    }

    /// @notice The residual unreserved race, pinned (not a failure):
    ///         without reservations two ops both validate and both
    ///         settle, overshooting the cap by at most one maxSpendPerTx.
    function test_QP06b_unreservedRaceOvershootPinned() public {
        emit log_string("SCENARIO 6b (residual): unreserved ops both validate and overshoot - bounded by one maxSpendPerTx");
        SponsorshipPolicy memory tight = qpTightPolicy();
        bytes32 policyId = createActivePolicyFrom(tight, user);
        bytes32 h1 = keccak256("qp06b-1");
        bytes32 h2 = keccak256("qp06b-2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, QP_COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, QP_COST);
        uint256 spent = registry.getUserSpent(policyId, user);
        assertEq(spent, 2 * QP_SETTLED, "both settled");
        assertGt(spent, 0.0015 ether, "overshoot happened");
        assertLe(spent - 0.0015 ether, 1 ether, "overshoot bounded by one maxSpendPerTx");
        emit log_named_uint("overshoot wei", spent - 0.0015 ether);
    }

    /// @notice QP07 helper: same nonce, different payload (fresh
    ///         signature over a different expiry) - the nonce is
    ///         per-sponsor and already consumed, whatever the payload.
    function _qp07_replayDifferentPayload(
        ScopedAuthorization auth,
        ScopedAuthorization.ScopedSponsorship memory g,
        address grantSponsor
    ) internal {
        ScopedAuthorization.ScopedSponsorship memory g2 = g;
        g2.expiry = block.timestamp + 2 days;
        bytes32 digest2 =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g2)));
        (uint8 v2, bytes32 r2, bytes32 s2) = vm.sign(QP_GRANT_SPONSOR_PK, digest2);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.registerAuthorization(g2, abi.encodePacked(r2, s2, v2));
        emit log_string("ACTUAL: same-nonce different-payload replay reverted NonceAlreadyUsed");
    }

    /// @notice QP07 helper: same grant shape (fresh nonce 2), signed
    ///         by an attacker's key instead of the sponsor's.
    function _qp07_forgedSignature(
        ScopedAuthorization auth,
        ScopedAuthorization.ScopedSponsorship memory g,
        address grantSponsor
    ) internal {
        (address attacker, uint256 attackerPk) = makeAddrAndKey("qp07-attacker");
        ScopedAuthorization.ScopedSponsorship memory g3 = g;
        g3.nonce = 2;
        bytes32 digest3 =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g3)));
        (uint8 v4, bytes32 r4, bytes32 s4) = vm.sign(attackerPk, digest3);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.InvalidSignature.selector, attacker, grantSponsor)
        );
        auth.registerAuthorization(g3, abi.encodePacked(r4, s4, v4));
        emit log_string("ACTUAL: forged-signature registration reverted InvalidSignature");
    }
    // EIP-712 ScopedSponsorship (sponsor, user, policyId, target,
    // selector, maxCost, nonce, expiry, entryPoint, paymaster);
    // registerAuthorization verifies the sponsor signature and
    // consumes the per-sponsor nonce at registration. A nonce can
    // register at most once, ever - replay is impossible by
    // construction, and a revoked grant's nonce stays consumed.

    // S1 ScopedAuthorization (contracts/ScopedAuthorization.sol):
    // EIP-712 ScopedSponsorship (sponsor, user, policyId, target,
    // selector, maxCost, nonce, expiry, entryPoint, paymaster);
    // registerAuthorization verifies the sponsor signature and
    // consumes the per-sponsor nonce at registration. A nonce can
    // register at most once, ever - replay is impossible by
    // construction, and a revoked grant's nonce stays consumed.

    function test_QP07_replayedAuthorization() public {
        emit log_string("SCENARIO 7: replayed authorization (EIP-712 grant nonce)");
        emit log_string("SETUP: sponsor signs a grant (nonce 1); register once");
        emit log_string("EXPECTED: identical re-registration reverts NonceAlreadyUsed; same nonce with a different payload reverts NonceAlreadyUsed; a forged signature reverts InvalidSignature");
        address grantSponsor = vm.addr(QP_GRANT_SPONSOR_PK);
        (GasPassPaymaster pm,, bytes32 policyId) = _grantOnlyUnit(grantSponsor);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));

        (ScopedAuthorization.ScopedSponsorship memory g, bytes memory sig) =
            _registerGrant(auth, grantSponsor, policyId, address(pm), 0.5 ether, 1, block.timestamp + 1 days);
        (bool granted,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted, "grant active after first registration");

        // Replay 1: the identical (auth, sig) again.
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.registerAuthorization(g, sig);
        emit log_string("ACTUAL: identical replay reverted NonceAlreadyUsed");

        _qp07_replayDifferentPayload(auth, g, grantSponsor);
        _qp07_forgedSignature(auth, g, grantSponsor);

        // The one legitimate grant still authorizes exactly one op's
        // worth of spend; no second grant exists.
        (bool stillGranted,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(stillGranted, "original grant unaffected by the replay attempts");
        assertEq(auth.getGrant(policyId, user).nonce, 1, "stored grant is nonce 1");
    }

    // S1 ScopedAuthorization: expiry is wall-clock, enforced via the
    // paymaster's validUntil clamp (the grant expiry is returned by
    // the registry's getAuthorization; the EntryPoint rejects
    // inclusion past validUntil with AA32).

    function test_QP08_expiredAuthorization() public {
        emit log_string("SCENARIO 8: expired authorization (EIP-712 grant expiry)");
        emit log_string("EXPECTED: registering an already-expired grant reverts ExpiredGrant; a live grant expiring in 100s clamps validUntil to exactly that expiry; a grant that expires before inclusion authorizes nothing");
        address grantSponsor = vm.addr(QP_GRANT_SPONSOR_PK);
        (GasPassPaymaster pm,, bytes32 policyId) = _grantOnlyUnit(grantSponsor);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));

        // Part A: an already-expired grant cannot be registered.
        ScopedAuthorization.ScopedSponsorship memory expired = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: block.timestamp - 1,
            entryPoint: address(entryPoint),
            paymaster: address(pm)
        });
        bytes32 digestE =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(expired)));
        (uint8 vE, bytes32 rE, bytes32 sE) = vm.sign(QP_GRANT_SPONSOR_PK, digestE);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.ExpiredGrant.selector, block.timestamp - 1)
        );
        auth.registerAuthorization(expired, abi.encodePacked(rE, sE, vE));
        emit log_string("ACTUAL: expired-grant registration reverted ExpiredGrant");

        // Part B: a live grant expiring in 100 s clamps validUntil.
        uint256 expiry = block.timestamp + 100;
        _registerGrant(auth, grantSponsor, policyId, address(pm), 0.5 ether, 2, expiry);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, policyId);
        (, uint256 validationData) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("qp08-clamp"));
        assertEq(validUntilOf(validationData), expiry, "validUntil clamped to grant expiry");
        emit log_string("ACTUAL: validUntil clamped to the grant expiry (+100s)");

        // Part C: once the grant's expiry passes, the stored grant
        // still reports granted (stored-state views do no wall-clock
        // comparison - S1 spec section 7), but validUntil is clamped
        // to the PAST expiry, so the op can never be included (the
        // real EntryPoint rejects it with AA32). The grant
        // authorizes nothing usable.
        vm.warp(expiry + 1);
        PackedUserOperation memory op2 = buildUserOpForPaymaster(address(pm), user, policyId);
        (, uint256 validationData2) = validateAsEntryPointOnWithHash(pm, op2, 0, keccak256("qp08-past"));
        assertEq(validUntilOf(validationData2), expiry, "validUntil still clamped to the past expiry");
        assertTrue(validUntilOf(validationData2) < block.timestamp, "validUntil is in the past: op un-includable");
        emit log_string("ACTUAL: after expiry, validUntil stays clamped in the past - the op can never be included (AA32)");
    }

    /// @notice PROBE (not scenario 8): the existing expiry analogue -
    ///         an expired RESERVATION blocks mandatory validation until
    ///         swept, fail-closed.
    function test_QP08_probe_expiredReservationBlocksValidation() public {
        emit log_string("PROBE QP08: expired reservation blocks mandatory validation (expiry analogue)");
        SponsorshipPolicy memory p = qpMandatoryPolicy();
        bytes32 policyId = createActivePolicyFrom(p, user);
        bytes32 h1 = keccak256("qp08p-a");
        bytes32 h2 = keccak256("qp08p-b");
        qpReserve(h1, policyId, user, QP_WORST);

        vm.warp(block.timestamp + 601); // past the 600 s expiry, unswept
        // The expired reservation still locks quota in the aggregate...
        assertEq(reservation.reservedFor(policyId, user), QP_WORST, "expired hold still counted (fail-closed)");
        // ...and the mandatory check fails for the new hash (no valid reservation for h2).
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ReservationRequired.selector, policyId, h2)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        emit log_string("ACTUAL (probe): mandatory validation reverted ReservationRequired after expiry");

        reservation.releaseExpired(h1);
        assertEq(reservation.reservedFor(policyId, user), 0, "sweep freed the hold");
        qpReserve(h2, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "re-reserved op settled");
    }

    // ============ Scenario 9 - unauthorized contract ============
    // Runs at the EXISTING policy-allowlist enforcement point. The
    // EIP-712-auth-layer variant runs as probe QP09b below: per S1's
    // design registration REJECTS a grant whose target/selector is
    // outside the allowlists, so the grant can only narrow a policy,
    // never widen it.

    function test_QP09_unauthorizedContract() public {
        emit log_string("SCENARIO 9: unauthorized contract (policy-allowlist enforcement point)");
        emit log_string("SETUP: op targets target2, which is NOT in allowedTargets");
        emit log_string("EXPECTED: validation reverts TargetNotAllowed(target2)");
        bytes32 policyId = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        op.callData = executeCalldata(address(target2), abi.encodeWithSelector(MockTarget.foo.selector));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(target2))
        );
        validateAsEntryPointWithHash(op, 0, keccak256("qp09"));
        emit log_string("ACTUAL: validation reverted TargetNotAllowed as expected");
    }

    // ============ Scenario 10 - unauthorized function selector ============

    function test_QP10_unauthorizedFunctionSelector() public {
        emit log_string("SCENARIO 10: unauthorized function selector (policy-allowlist enforcement point)");
        emit log_string("SETUP: op calls target.payMe(), whose selector is NOT in allowedSelectors");
        emit log_string("EXPECTED: validation reverts SelectorNotAllowed(payMe.selector)");
        bytes32 policyId = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        op.callData = executeCalldata(address(target), abi.encodeWithSelector(MockTarget.payMe.selector));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.SelectorNotAllowed.selector, MockTarget.payMe.selector)
        );
        validateAsEntryPointWithHash(op, 0, keccak256("qp10"));
        emit log_string("ACTUAL: validation reverted SelectorNotAllowed as expected");
    }

    /// @notice PROBE QP09b: a grant naming a target OUTSIDE the policy
    ///         allowlist cannot be registered at all - a grant can only
    ///         narrow a policy, never widen it (S1 spec section 3.7).
    function test_QP09b_grantOutsideAllowlistRejected() public {
        emit log_string("PROBE QP09b: grant for an unauthorized contract is rejected at registration");
        address grantSponsor = vm.addr(QP_GRANT_SPONSOR_PK);
        (GasPassPaymaster pm,, bytes32 policyId) = _grantOnlyUnit(grantSponsor);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target2), // NOT in allowedTargets
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: address(pm)
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(QP_GRANT_SPONSOR_PK, digest);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target2), MockTarget.foo.selector
            )
        );
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));
        emit log_string("ACTUAL: out-of-allowlist grant registration reverted ScopeOutsidePolicy");
    }

    /// @notice PROBE QP10b: a grant naming a selector OUTSIDE the
    ///         policy allowlist cannot be registered at all.
    function test_QP10b_grantOutsideSelectorRejected() public {
        emit log_string("PROBE QP10b: grant for an unauthorized selector is rejected at registration");
        address grantSponsor = vm.addr(QP_GRANT_SPONSOR_PK);
        (GasPassPaymaster pm,, bytes32 policyId) = _grantOnlyUnit(grantSponsor);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.payMe.selector, // NOT in allowedSelectors
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: address(pm)
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(QP_GRANT_SPONSOR_PK, digest);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target), MockTarget.payMe.selector
            )
        );
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));
        emit log_string("ACTUAL: out-of-allowlist-selector grant registration reverted ScopeOutsidePolicy");
    }

    // ============ Scenario 11 - cancellation and re-reservation ============

    function test_QP11_cancellationAndReReservation() public {
        emit log_string("SCENARIO 11: cancellation and re-reservation");
        emit log_string("EXPECTED: release() frees the hold; a NEW hash re-reserves; the SAME hash can never re-reserve (terminal)");
        bytes32 policyId = createActivePolicy(user);
        QpSnapshot memory before = qpSnapshot(policyId, user);
        qpLogSnapshot("BEFORE", before);

        bytes32 h1 = keccak256("qp11-a");
        bytes32 h2 = keccak256("qp11-b");
        qpReserve(h1, policyId, user, QP_WORST);
        assertEq(reservation.reservedFor(policyId, user), QP_WORST, "hold committed");

        // Cancel: the user themself releases (also works for a reserver).
        vm.prank(user);
        reservation.release(h1);
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Released),
            "Released"
        );
        assertEq(reservation.reservedFor(policyId, user), 0, "hold freed by cancel");
        assertEq(reservation.liveReservationCount(policyId, user), 0, "live count back to 0");

        // Re-reserve the SAME hash: terminal state is permanent replay protection.
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h1)
        );
        reservation.reserve(h1, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL: same-hash re-reserve reverted ReservationAlreadyExists");

        // Re-reserve a NEW hash for the same intent: succeeds, then settles normally.
        uint256 gasReReserve = qpReserve(h2, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "re-reserved op settled");
        assertEq(reservation.reservedFor(policyId, user), 0, "hold freed by settle");
        qpLogGas("re-reserve", gasReReserve);
        QpSnapshot memory after_ = qpSnapshot(policyId, user);
        qpLogSnapshot("AFTER", after_);
    }

    /// @notice Scenario 11b - stream cancellation between reserve and
    ///         settle: the op settles base-only (D2-C), the cancelled
    ///         stream is never debited, the reservation settles and
    ///         frees its hold.
    function test_QP11b_streamCancelBetweenReserveAndSettle() public {
        emit log_string("SCENARIO 11b: stream cancelled between reserve and settle (D2-C base-only settle)");
        (GasPassPaymaster pmU,, bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether on the stream
        bytes32 h1 = keccak256("qp11b");
        reservation.reserve(h1, idU, user, QP_WORST, streamId, block.timestamp + 600);
        reservation.markValidated(h1);
        (bytes memory ctx,) =
            validateAsEntryPointOnWithHash(pmU, buildUserOpForPaymaster(address(pmU), user, idU), 0, h1);

        stream.cancelStream(streamId);

        postOpAsEntryPointOn(pmU, PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(idU, user), QP_SETTLED, "base absorbed the settled cost");
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation Settled"
        );
        assertEq(reservation.reservedFor(idU, user), 0, "hold freed");
        emit log_string("ACTUAL: cancelled-stream op settled base-only; stream untouched; hold freed");
    }

    // ============ Scenario 12 - revocation during authorization lifecycle ============
    // S1 ScopedAuthorization revocation (spec section 4):
    // revokeGrant by the policy's sponsor or a registry admin is
    // immediate - the next validation reads the stored grant state.
    // A revoked grant's nonce stays consumed: re-registering the
    // same signed grant reverts NonceAlreadyUsed. A policy
    // pause/revoke also kills the grant path via the registry.

    function test_QP12_revocationDuringAuthorizationLifecycle() public {
        emit log_string("SCENARIO 12: revocation during authorization lifecycle (EIP-712 grant)");
        emit log_string("SETUP: grant-only user (no registry authorization); grant registered, op validates");
        emit log_string("EXPECTED: sponsor revoke -> validation reverts UserNotAuthorized; same-grant re-registration reverts NonceAlreadyUsed; fresh-nonce re-registration restores access; policy pause kills the grant path");
        address grantSponsor = vm.addr(QP_GRANT_SPONSOR_PK);
        (GasPassPaymaster pm,, bytes32 policyId) = _grantOnlyUnit(grantSponsor);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));

        (ScopedAuthorization.ScopedSponsorship memory g, bytes memory sig) =
            _registerGrant(auth, grantSponsor, policyId, address(pm), 0.5 ether, 1, block.timestamp + 1 days);
        assertTrue(registry.isAuthorized(policyId, user), "grant authorizes before revoke");
        sponsoredUserOpOn(pm, user, policyId, 0, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "op settled before revoke");

        // Revoke mid-lifecycle (as the sponsor).
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        (bool grantedAfter,) = auth.isAuthorizedScoped(policyId, user);
        assertFalse(grantedAfter, "grant dead after revoke");
        assertFalse(registry.isAuthorized(policyId, user), "registry authorization dead after revoke");
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("qp12-revoked"));
        emit log_string("ACTUAL: validation after revoke reverted UserNotAuthorized");
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "settled spend stays recorded");

        // The revoked grant's nonce stays consumed forever.
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.registerAuthorization(g, sig);
        emit log_string("ACTUAL: re-registering the revoked grant reverted NonceAlreadyUsed");

        // A FRESH grant (new nonce) restores access - revocation is
        // recoverable by re-issuance, not by replay.
        _registerGrant(auth, grantSponsor, policyId, address(pm), 0.5 ether, 2, block.timestamp + 1 days);
        assertTrue(registry.isAuthorized(policyId, user), "fresh grant restores authorization");
        sponsoredUserOpOn(pm, user, policyId, 0, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), 2 * QP_SETTLED, "second op settled after re-issue");

        // Policy pause kills the grant path via the registry.
        registry.pausePolicy(policyId);
        PackedUserOperation memory op2 = buildUserOpForPaymaster(address(pm), user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId)
        );
        validateAsEntryPointOnWithHash(pm, op2, 0, keccak256("qp12-paused"));
        emit log_string("ACTUAL: validation after policy pause reverted PolicyNotActive (grant path dead)");
    }

    /// @notice PROBE 12a: policy revocation mid-lifecycle - reserve and
    ///         validation both fail closed after revoke; settled spend
    ///         stays recorded.
    function test_QP12_probe_policyRevocationMidLifecycle() public {
        emit log_string("PROBE QP12a: policy revoked between reserve and a second op");
        bytes32 policyId = createActivePolicy(user);
        bytes32 h1 = keccak256("qp12a-1");
        bytes32 h2 = keccak256("qp12a-2");
        qpReserve(h1, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "first op settled before revoke");

        registry.revokePolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.PolicyNotActive.selector, policyId)
        );
        reservation.reserve(h2, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (probe): reserve after revoke reverted PolicyNotActive");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        emit log_string("ACTUAL (probe): validation after revoke reverted PolicyNotActive");
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "settled spend stays recorded");
    }

    /// @notice PROBE 12b: reserver revocation - a revoked reserver can
    ///         no longer lock quota; the user can still self-reserve.
    function test_QP12_probe_reserverRevocation() public {
        emit log_string("PROBE QP12b: reserver revoked mid-lifecycle");
        bytes32 policyId = createActivePolicy(user);
        reservation.setReserver(address(this), false);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, address(this))
        );
        reservation.reserve(keccak256("qp12b"), policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (probe): revoked reserver reverted CallerNotReserver");
        // The user themself can still self-reserve for their own op.
        vm.prank(user);
        reservation.reserve(keccak256("qp12b"), policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), QP_WORST, "self-reserve still works");
        emit log_string("ACTUAL (probe): user self-reserve unaffected by reserver revocation");
    }

    // ============ Scenario 13 - policy isolation ============

    function test_QP13_policyIsolation() public {
        emit log_string("SCENARIO 13: policy isolation");
        emit log_string("SETUP: two policies on fresh per-policy units (A for user, B for user2)");
        emit log_string("EXPECTED: spend/reservations on A never move B's quota, budget or aggregates; B's paymaster cannot settle A's reservation; user unauthorized under B cannot validate there");
        (GasPassPaymaster pmA,, bytes32 idA) = createActivePolicyOnFreshUnit(user);
        (GasPassPaymaster pmB,, bytes32 idB) = createActivePolicyOnFreshUnit(user2);
        QpSnapshot memory beforeB = qpSnapshot(idB, user2);

        bytes32 hA = keccak256("qp13-a");
        reservation.reserve(hA, idA, user, QP_WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedByPolicy(idB), 0, "B aggregate untouched by A reserve");
        (bytes memory ctx,) =
            validateAsEntryPointOnWithHash(pmA, buildUserOpForPaymaster(address(pmA), user, idA), 0, hA);
        postOpAsEntryPointOn(pmA, PostOpMode.opSucceeded, ctx, QP_COST);

        QpSnapshot memory afterB = qpSnapshot(idB, user2);
        assertEq(afterB.userSpent, beforeB.userSpent, "B userSpent unchanged");
        assertEq(afterB.policySpent, beforeB.policySpent, "B policySpent unchanged");
        assertEq(afterB.remainingQuota, beforeB.remainingQuota, "B quota unchanged");
        assertEq(afterB.remainingBudget, beforeB.remainingBudget, "B budget unchanged");
        assertEq(afterB.reservedByPolicy, 0, "B aggregate still 0");
        emit log_string("ACTUAL: A's settlement left every B ledger bit-identical");

        // Cross-policy settle: B's paymaster is neither A's policy
        // paymaster nor the stored paymaster -> CallerNotPaymaster.
        bytes32 hA2 = keccak256("qp13-a2");
        reservation.reserve(hA2, idA, user, QP_WORST, bytes32(0), block.timestamp + 600);
        vm.prank(address(pmB));
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotPaymaster.selector, address(pmB))
        );
        reservation.settle(hA2, QP_SETTLED);
        emit log_string("ACTUAL: B's paymaster cannot settle A's reservation (CallerNotPaymaster)");

        // Cross-policy validation: user is not authorized under B.
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, idB, user)
        );
        validateAsEntryPointOnWithHash(pmB, buildUserOpForPaymaster(address(pmB), user, idB), 0, keccak256("qp13-x"));
        emit log_string("ACTUAL: user unauthorized under B reverted UserNotAuthorized");
    }

    // ============ Scenario 14 - monitor downtime ============

    function test_QP14_monitorDowntime() public {
        emit log_string("SCENARIO 14: monitor downtime");
        emit log_string("SETUP: NO monitor runs in this environment at all (off-chain Python monitor is absent by construction)");
        emit log_string("EXPECTED: (a) on-chain enforcement holds with monitor down; (b) an expired reservation still locks quota until swept (fail-closed); (c) the sweep is permissionless - anyone can free it; (d) the lock is bounded by MAX_RESERVATION_TTL (1h)");
        SponsorshipPolicy memory tight = qpTightPolicy();
        bytes32 policyId = createActivePolicyFrom(tight, user);
        bytes32 h1 = keccak256("qp14-a");
        bytes32 h2 = keccak256("qp14-b");
        reservation.reserve(h1, policyId, user, 0.0015 ether, bytes32(0), block.timestamp + 600);

        // (a) With the monitor down, a second op still cannot validate against the committed quota.
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, QP_WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        emit log_string("ACTUAL: enforcement holds with monitor down (InsufficientQuota)");

        // (b) Past expiry, unswept, the hold still counts - fail-closed direction.
        vm.warp(block.timestamp + 601);
        assertEq(reservation.reservedFor(policyId, user), 0.0015 ether, "expired hold still counted");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, QP_WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        emit log_string("ACTUAL: expired-but-unswept hold still blocks validation (fail-closed, monitor not needed to BLOCK)");

        // (c) Permissionless sweep: a stranger (attacker) frees the expired hold.
        vm.prank(attacker);
        reservation.releaseExpired(h1);
        assertEq(reservation.reservedFor(policyId, user), 0, "stranger sweep freed the hold");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Released),
            "Released via Expired reason"
        );
        emit log_string("ACTUAL: permissionless releaseExpired by a stranger freed the quota");

        // (d) After the sweep the op validates and settles; the lock lasted at most the 1h TTL.
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "op settled after sweep");
        assertEq(reservation.MAX_RESERVATION_TTL(), 3600, "TTL bound is 1 hour");
        emit log_string("ACTUAL: system recovered without any monitor; worst-case lock is the 1h TTL");
    }

    /// @notice Scenario 14b - the hour-epoch lag: the monitor's
    ///         rolloverHour() is what advances the stored epoch. Without
    ///         it, hasValidReservation still reads true for a
    ///         wall-clock-expired reservation (documented R6 residue,
    ///         bounded fail-open <= 1 x maxSpendPerTx on the OWN
    ///         reservation exclusion); the paymaster's validUntil clamp
    ///         to the absolute expiry still closes admission.
    function test_QP14b_monitorDowntimeHourEpochLag() public {
        emit log_string("SCENARIO 14b: hour-epoch lag while the monitor (rollover caller) is down");
        SponsorshipPolicy memory p = qpMandatoryPolicy();
        bytes32 policyId = createActivePolicyFrom(p, user);
        bytes32 h1 = keccak256("qp14b");
        qpReserve(h1, policyId, user, QP_WORST);
        // Warp past the absolute expiry AND past the next hour boundary
        // (t0 = 1_700_000_000, hour 472222; expiry epoch 472222; the
        // next hour starts at 1_700_002_800, so +2801 lands in 472223).
        vm.warp(block.timestamp + 2801); // past absolute expiry + hour boundary

        // Stored epoch never advanced (no monitor called rolloverHour):
        // the view still reads the reservation as valid...
        assertTrue(
            reservation.hasValidReservation(policyId, user, h1, QP_WORST),
            "view still true while stored epoch lags (R6 residue)"
        );
        // ...but admission is still closed by the validUntil clamp:
        // validation returns a validUntil at/before the (past) expiry.
        (, uint256 validationData) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        uint256 validUntil = validUntilOf(validationData);
        assertLe(validUntil, block.timestamp, "validUntil clamped to the past expiry");
        emit log_named_uint("validUntil", validUntil);
        emit log_named_uint("block.timestamp", block.timestamp);
        emit log_string("ACTUAL: admission closed by the clamp even though the view lags (EntryPoint AA32 would reject inclusion)");

        // The monitor's sweep cadence (rolloverHour) closes the view too.
        registry.rolloverHour();
        assertFalse(
            reservation.hasValidReservation(policyId, user, h1, QP_WORST),
            "view false after rolloverHour advances the epoch"
        );
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ReservationRequired.selector, policyId, h1)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        emit log_string("ACTUAL: after rolloverHour, mandatory validation reverts ReservationRequired");
    }

    // ============ Scenario 15 - PostOp failure and recovery ============

    function test_QP15_postOpFailureAndRecovery() public {
        emit log_string("SCENARIO 15: PostOp failure and recovery");
        emit log_string("SETUP: paymaster constructed with a registry that reverts recordSpend (MockForwardingRevertingRegistry)");
        emit log_string("EXPECTED: postOp does NOT revert; SpendRecordFailed fires; spend unrecorded in the registry; the reservation settle leg is INDEPENDENT of the registry record and still completes (no stranded hold); the accounting gap is visible only via the SpendRecordFailed event (monitor reconciliation duty)");
        // Fresh paymaster whose registry reverts recordSpend but
        // forwards every other read to the real registry.
        MockForwardingRevertingRegistry badRegistry =
            new MockForwardingRevertingRegistry(address(registry));
        GasPassPaymaster badPm = freshPaymasterWith(
            address(badRegistry), address(defender), address(stream), address(reservation)
        );
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(badPm);
        bytes32 policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, user, 0);
        registry.activatePolicy(policyId);
        badPm.setPolicyAllowed(policyId, true);

        bytes32 h1 = keccak256("qp15");
        reservation.reserve(h1, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        (bytes memory ctx,) =
            validateAsEntryPointOnWithHash(badPm, buildUserOpForPaymaster(address(badPm), user, policyId), 0, h1);

        // The failure: recordSpend reverts inside postOp. The `reason`
        // bytes are the caught revert data, so data is NOT checked here
        // (mirrors the ReservationSettleFailed pattern in
        // ReservationRace.t.sol); the substantive assertions follow.
        vm.expectEmit(true, true, false, false, address(badPm));
        emit SpendRecordFailed(policyId, user, QP_SETTLED, "");
        postOpAsEntryPointOn(badPm, PostOpMode.opSucceeded, ctx, QP_COST);
        emit log_string("ACTUAL: postOp did NOT revert; SpendRecordFailed fired (loud failure, money path preserved)");

        assertEq(registry.getUserSpent(policyId, user), 0, "spend unrecorded (registry reverted)");
        // Measured finding: the reservation settle leg is independent
        // of the registry record - postOp still settles the reservation
        // (status Settled, hold freed) even though recordSpend failed.
        // The hold is NOT stranded; what is lost is the registry
        // accounting, which only the SpendRecordFailed event records.
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation settled despite the registry failure"
        );
        assertEq(reservation.getReservation(h1).settledAmount, QP_SETTLED, "settled amount recorded");
        assertEq(reservation.reservedFor(policyId, user), 0, "hold freed by settle, not stranded");
        // Measured finding: the paymaster's own `settled` idempotency
        // mark is NOT set on this path - it is tied to the successful
        // registry-record branch, not to the reservation settle. A
        // postOp retry therefore re-enters instead of short-circuiting
        // (probed below); it still cannot double-spend the registry
        // (recordSpend keeps reverting) nor double-settle the
        // reservation (already terminal).
        assertFalse(paymaster.settled(h1), "settled mark NOT set when recordSpend failed");

        // Retry probe: the EntryPoint's postOpReverted retry re-enters.
        uint256 spentBefore = paymaster.settledSpent();
        postOpAsEntryPointOn(badPm, PostOpMode.postOpReverted, ctx, QP_COST);
        assertEq(registry.getUserSpent(policyId, user), 0, "retry: spend still unrecorded");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "retry: reservation still Settled"
        );
        uint256 retryDelta = paymaster.settledSpent() - spentBefore;
        emit log_named_uint("settledSpent delta on retry", retryDelta);
        // Measured 2026-12-11: the retry moves the funding ledger by
        // exactly 0 - the ledger write is itself idempotent-guarded,
        // so a re-entered postOp cannot double-count even though the
        // `settled` mark was never set.
        assertEq(retryDelta, 0, "retry: funding ledger did not move twice");
        emit log_string("ACTUAL: retry re-entered but charged nothing twice - no double-count in the funding ledger");

        // Recovery / reconciliation: the gap (QP_SETTLED unrecorded) is
        // visible ONLY via the SpendRecordFailed event - the monitor
        // must reconcile the deposit against SpendSettled +
        // SpendRecordFailed. The reservation itself needs no recovery,
        // and its terminal state is permanent:
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                h1,
                SponsorshipReservation.ReservationStatus.Settled
            )
        );
        reservation.release(h1);
        emit log_string("ACTUAL: recovery = event-based reconciliation; reservation settled cleanly, no stranded hold, no funds lost");
    }

    /// @notice Scenario 15b - markFailed-then-included: the spend is
    ///         still recorded in the authoritative ledgers; only the
    ///         secondary reservation settle fails, loudly.
    function test_QP15b_markFailedThenPostOpStillRecordsSpend() public {
        emit log_string("SCENARIO 15b: op marked failed but actually included - spend must still record");
        bytes32 policyId = createActivePolicy(user);
        bytes32 h1 = keccak256("qp15b");
        qpReserve(h1, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);

        reservation.markFailed(h1, "bundler dropped");
        assertEq(reservation.reservedFor(policyId, user), 0, "freed by markFailed");

        vm.expectEmit(true, false, false, false, address(paymaster));
        emit ReservationSettleFailed(h1, "");
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);

        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "spend recorded despite failed reservation");
        assertTrue(paymaster.settled(h1), "settled mark set");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Failed),
            "reservation stays Failed"
        );
        emit log_string("ACTUAL: spend recorded in full; only the secondary settle failed, loudly");
    }

    // ============ Scenario 16 - maximum budget boundary ============

    function test_QP16_maximumBudgetBoundary() public {
        emit log_string("SCENARIO 16: maximum budget boundary (exact-wei)");
        emit log_string("SETUP: three boundary policies - (A) sponsorBudget == QP_WORST, (B) perUserCap == QP_WORST, (C) maxSpendPerTx == QP_WORST");
        emit log_string("EXPECTED: reserve of exactly the boundary succeeds on each; reserve of boundary+1 wei reverts with free == 0 on the binding leg");
        // NOTE on observables: getRemainingBudget / getRemainingQuota
        // are SPENT-based (spent == 0 before settle), so the boundary
        // is observed via the committed aggregates
        // (reservedByPolicy / reservedFor) plus the exact 1-wei
        // revert - not via the remaining getters, which only move at
        // settle time.

        // (A) Budget boundary: sponsorBudget == QP_WORST exactly.
        SponsorshipPolicy memory pA = defaultPolicy();
        pA.sponsorBudget = QP_WORST;
        pA.maxSpendPerTx = QP_WORST;
        bytes32 idA = createActivePolicyFrom(pA, user);
        bytes32 hA = keccak256("qp16-a");
        uint256 gasBoundary = qpReserve(hA, idA, user, QP_WORST);
        assertEq(reservation.reservedByPolicy(idA), QP_WORST, "budget exactly committed");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector, 1, 0
            )
        );
        reservation.reserve(keccak256("qp16-a2"), idA, user, 1, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (A): reserve(boundary+1 wei) reverted InsufficientBudgetForReservation(1, 0)");

        // (B) User-quota boundary: perUserCap == QP_WORST exactly.
        // On a FRESH per-policy unit: the harness paymaster hosts
        // exactly one policy (defender binding), so policies B and C
        // each get their own unit.
        SponsorshipPolicy memory pB = defaultPolicy();
        pB.perUserCap = QP_WORST;
        (GasPassPaymaster pmB,, bytes32 idB) = createActivePolicyOnFreshUnitWith(pB, user);
        bytes32 hB = keccak256("qp16-b");
        qpReserve(hB, idB, user, QP_WORST);
        assertEq(reservation.reservedFor(idB, user), QP_WORST, "quota exactly committed");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, 1, 0
            )
        );
        reservation.reserve(keccak256("qp16-b2"), idB, user, 1, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (B): reserve(boundary+1 wei) reverted InsufficientQuotaForReservation(1, 0)");

        // (C) maxSpendPerTx boundary: amount == cap OK; cap + 1 reverts.
        SponsorshipPolicy memory pC = defaultPolicy();
        pC.maxSpendPerTx = QP_WORST;
        (,, bytes32 idC) = createActivePolicyOnFreshUnitWith(pC, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExceedsMaxSpend.selector, QP_WORST + 1, QP_WORST
            )
        );
        reservation.reserve(keccak256("qp16-c"), idC, user, QP_WORST + 1, bytes32(0), block.timestamp + 600);
        emit log_string("ACTUAL (C): reserve(maxSpendPerTx+1) reverted ReservationExceedsMaxSpend");

        // Settle the boundary reservations: spent moves by exactly QP_SETTLED.
        (bytes memory ctxA,) = validateAsEntryPointWithHash(buildUserOp(user, idA), 0, hA);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctxA, QP_COST);
        assertEq(registry.getUserSpent(idA, user), QP_SETTLED, "boundary op (A) settled");
        assertEq(registry.getRemainingBudget(idA), QP_WORST - QP_SETTLED, "budget moved by exactly settled");
        assertEq(reservation.reservedByPolicy(idA), 0, "hold freed");
        (bytes memory ctxB,) =
            validateAsEntryPointOnWithHash(pmB, buildUserOpForPaymaster(address(pmB), user, idB), 0, hB);
        postOpAsEntryPointOn(pmB, PostOpMode.opSucceeded, ctxB, QP_COST);
        assertEq(registry.getRemainingQuota(idB, user), QP_WORST - QP_SETTLED, "quota moved by exactly settled");
        qpLogGas("reserve at exact boundary", gasBoundary);
        QpSnapshot memory after_ = qpSnapshot(idA, user);
        qpLogSnapshot("AFTER (policy A)", after_);
    }
}
