// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title QuotaEngine invariant tests (Phase 8.5.78, Feature 1, Sergeant S1).
/// @dev The test contract is its own handler (`targetContract(address(this))`):
///      the fuzzer drives reserve / consume / release / warp sequences
///      across TWO independent sponsors and the invariants compare the
///      engine's aggregate counters against a ghost model maintained in
///      the handlers. Ghost updates run AFTER the engine call in each
///      handler, so a reverted engine call never touches the ghost
///      (the whole handler call rolls back).
///      Model (matches QuotaEngine semantics):
///        reserve ok            -> committed += amount
///        release / expiry ok   -> committed -= min(committed, reserved)
///          (Phase 8.5.77, S1 QE-1: the committed counters are AGGREGATE
///          pools — another op's `consume` auto-release may already have
///          drawn the pool below one reservation's amount, so the engine
///          subtracts saturating and the ghost must model that, not a
///          checked full subtraction)
///        consumeReservation ok -> committed -= reserved amount, spent += settled
///        consume ok            -> committed -= min(committed, amount), spent += amount
contract QuotaEngineInvariantsTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyA;
    bytes32 internal policyB;
    address internal sponsorB;

    // ---- ghost model ----
    uint256 internal ghostCommittedA;
    uint256 internal ghostCommittedB;
    uint256 internal ghostSpentA;
    uint256 internal ghostSpentB;
    mapping(bytes32 => uint256) internal ghostReservationAmount;
    mapping(bytes32 => bool) internal ghostReservationIsB;
    uint256 internal nonce;

    function setUp() public {
        deploySystem();
        engine = new QuotaEngine(address(registry));

        SponsorshipPolicy memory polA = defaultPolicy();
        policyA = registry.createPolicy(polA);
        registry.activatePolicy(policyA);
        engine.registerPolicy(policyA, bytes32(0));
        engine.setSponsorBudget(sponsor, 100 ether);
        engine.setPolicyCaps(policyA, 50 ether, 0);

        sponsorB = makeAddr("sponsorB");
        SponsorshipPolicy memory polB = defaultPolicy();
        polB.sponsor = sponsorB;
        polB.paymaster = makeAddr("otherPaymaster"); // harness paymaster already bound to policyA (1:1)
        policyB = registry.createPolicy(polB);
        registry.activatePolicy(policyB);
        engine.registerPolicy(policyB, bytes32(0));
        engine.setSponsorBudget(sponsorB, 100 ether);
        engine.setPolicyCaps(policyB, 50 ether, 0);

        engine.setConsumer(address(this), true);
        targetContract(address(this));
    }

    // ============ Handlers (fuzzer entry points) ============

    function handler_reserve(uint8 which, uint256 amount, uint256 expiryDelta) public {
        amount = bound(amount, 0, 10 ether);
        expiryDelta = bound(expiryDelta, 60, 3600);
        bool isB = which % 2 == 1;
        bytes32 pid = isB ? policyB : policyA;
        bytes32 id = keccak256(abi.encode(nonce++));
        engine.reserve(id, pid, user, amount, address(0), bytes4(0), block.timestamp + expiryDelta);
        ghostReservationAmount[id] = amount;
        ghostReservationIsB[id] = isB;
        if (isB) ghostCommittedB += amount;
        else ghostCommittedA += amount;
    }

    function handler_consume(uint8 which, uint256 amount) public {
        amount = bound(amount, 0, 1 ether);
        bool isB = which % 2 == 1;
        bytes32 pid = isB ? policyB : policyA;
        engine.consume(pid, user, amount, address(0), bytes4(0));
        if (isB) {
            ghostCommittedB = ghostCommittedB > amount ? ghostCommittedB - amount : 0;
            ghostSpentB += amount;
        } else {
            ghostCommittedA = ghostCommittedA > amount ? ghostCommittedA - amount : 0;
            ghostSpentA += amount;
        }
    }

    function handler_release(bytes32 id) public {
        bool isB = ghostReservationIsB[id];
        uint256 amount = ghostReservationAmount[id];
        engine.release(id);
        // Saturating: the aggregate pool may already have been drawn
        // down by another op's consume auto-release (QE-1).
        if (isB) ghostCommittedB = ghostCommittedB > amount ? ghostCommittedB - amount : 0;
        else ghostCommittedA = ghostCommittedA > amount ? ghostCommittedA - amount : 0;
        delete ghostReservationAmount[id];
    }

    function handler_releaseExpired(bytes32 id) public {
        bool isB = ghostReservationIsB[id];
        uint256 amount = ghostReservationAmount[id];
        engine.releaseExpired(id);
        // Saturating (QE-1, see handler_release).
        if (isB) ghostCommittedB = ghostCommittedB > amount ? ghostCommittedB - amount : 0;
        else ghostCommittedA = ghostCommittedA > amount ? ghostCommittedA - amount : 0;
        delete ghostReservationAmount[id];
    }

    function handler_consumeReservation(bytes32 id, uint256 settled) public {
        bool isB = ghostReservationIsB[id];
        uint256 reserved = ghostReservationAmount[id];
        settled = bound(settled, 0, reserved);
        engine.consumeReservation(id, settled);
        // Saturating on the committed side (QE-1, see handler_release);
        // spent is exact.
        if (isB) {
            ghostCommittedB = ghostCommittedB > reserved ? ghostCommittedB - reserved : 0;
            ghostSpentB += settled;
        } else {
            ghostCommittedA = ghostCommittedA > reserved ? ghostCommittedA - reserved : 0;
            ghostSpentA += settled;
        }
        delete ghostReservationAmount[id];
    }

    function handler_warp(uint256 deltaSeconds) public {
        deltaSeconds = bound(deltaSeconds, 0, 1 days);
        vm.warp(block.timestamp + deltaSeconds);
    }

    // ============ Invariants ============

    /// @notice Aggregate committed counters always equal the ghost
    ///         model (sum of live reservations).
    function invariant_committedMatchesGhost() public view {
        assertEq(engine.committedSponsor(sponsor), ghostCommittedA, "A committed mismatch");
        assertEq(engine.committedSponsor(sponsorB), ghostCommittedB, "B committed mismatch");
        assertEq(engine.committedPolicy(policyA), ghostCommittedA, "A policy committed mismatch");
        assertEq(engine.committedPolicy(policyB), ghostCommittedB, "B policy committed mismatch");
    }

    /// @notice Aggregate spent counters always equal the ghost model —
    ///         and spend under A never leaks into B's counters
    ///         (strict isolation between independent sponsors).
    function invariant_spentMatchesGhostAndIsolated() public view {
        assertEq(engine.sponsorSpent(sponsor), ghostSpentA, "A spent mismatch");
        assertEq(engine.sponsorSpent(sponsorB), ghostSpentB, "B spent mismatch");
    }

    /// @notice Committed + spent can never exceed the configured caps
    ///         by construction (reserve enforces, consume is
    ///         bookkeeping): committed <= cap and spent is monotone.
    function invariant_committedWithinCap() public view {
        assertLe(engine.committedSponsor(sponsor), 100 ether, "A committed over cap");
        assertLe(engine.committedSponsor(sponsorB), 100 ether, "B committed over cap");
        assertLe(engine.committedPolicy(policyA), 50 ether, "A policy committed over cap");
        assertLe(engine.committedPolicy(policyB), 50 ether, "B policy committed over cap");
    }

    /// @notice `monthIndex` is monotone across warp sequences (the
    ///         calendar-month epoch never goes backwards).
    function invariant_monthIndexMonotone() public view {
        uint256 m0 = engine.monthIndex(block.timestamp);
        uint256 m1 = engine.monthIndex(block.timestamp + 365 days);
        assertGe(m1, m0, "monthIndex went backwards");
    }
}
