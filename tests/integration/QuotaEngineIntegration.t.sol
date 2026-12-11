// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";

/// @title QuotaEngine integration tests (Phase 8.5.78, Feature 1, Sergeant S1).
/// @dev Full sponsored UserOp flow through a real harness paymaster unit
///      whose defender is wired to a QuotaEngine. Harness conventions
///      (used across the suite): validate with maxCost 0, settle
///      0.00032 ether. The paymaster COMPUTES the worst-case cost from
///      the op's gas fields: (100k call + 100k verification + 20k
///      preVerification + 300k pmVerification + 650k pmPostOp) x 1 gwei
///      = 0.00117 ether. Passing a nonzero maxCost would ALSO prefund
///      the funding-ledger check and trip UnaccountedSurplus — the
///      prank-simulation path has no real prefund debit.
contract QuotaEngineIntegrationTest is GasPassHarness {
    QuotaEngine internal engine;
    GasPassPaymaster internal pm;
    SelfDefendingController internal unitDefender;
    bytes32 internal policyId;

    // Paymaster-computed worst-case cost (see the file header).
    uint256 internal constant WORST_CASE = 0.00117 ether;
    // Gas cost passed to postOp as `actualGasCost`.
    uint256 internal constant SETTLED_ARG = 0.00032 ether;
    // What the ledgers actually record per op: actualGasCost PLUS the
    // paymaster's postOp gas (650k gas x 1 gwei = 0.00065 ether), i.e.
    // 0.00032 + 0.00065 = 0.00097 ether. The defender forwards this
    // reconstructed settled cost to the engine, so the engine's
    // sponsorSpent matches the registry's userSpent exactly.
    uint256 internal constant SETTLED_RECORDED = 0.00097 ether;

    function setUp() public {
        deploySystem();
        SponsorshipPolicy memory pol = defaultPolicy();
        (pm, unitDefender, policyId) = createActivePolicyOnFreshUnitWith(pol, user);
        engine = new QuotaEngine(address(registry));
        unitDefender.setQuotaEngine(address(engine));
        // Settlement feed: the REGISTRY forwards settled spend to the
        // engine from recordSpend (the defender's 60k recordSpend
        // stipend cannot carry the engine's consume — see
        // QUOTA_ENGINE_SPEC.md §8). Without the consumer wiring,
        // engine.consume reverts NotConsumer, the registry catches it
        // (QuotaEngineConsumeFailed) and the engine never learns about
        // settled spend.
        registry.setQuotaEngine(address(engine));
        engine.setConsumer(address(registry), true);
        engine.registerPolicy(policyId, bytes32(0));
        engine.setSponsorBudget(sponsor, 0.0014 ether);
    }

    function test_sponsorBudget_enforcedEndToEnd() public {
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        assertEq(engine.sponsorSpent(sponsor), SETTLED_RECORDED, "engine consumed the settled cost");
        assertEq(registry.getUserSpent(policyId, user), SETTLED_RECORDED, "registry agrees");

        // Second op: spent 0.00097 + worst case 0.00117 = 0.00214 > 0.0014.
        // (Proves validation prices the WORST case, not the settled
        // amount: two settled ops would only total 0.00194.)
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.DefenderQuotaCheckFailed.selector, policyId, user
            )
        );
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("op2"));
    }

    function test_sponsorBudget_allowsSecondOpWhenHeadroomExists() public {
        engine.setSponsorBudget(sponsor, 0.005 ether);
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        assertEq(engine.sponsorSpent(sponsor), 2 * SETTLED_RECORDED);
    }

    function test_freeze_blocksValidationAndUnfreezeRestores() public {
        engine.freezeSponsor(sponsor);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.DefenderQuotaCheckFailed.selector, policyId, user
            )
        );
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("frozen"));

        engine.unfreezeSponsor(sponsor);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("thawed"));
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx, SETTLED_ARG);
        assertEq(engine.sponsorSpent(sponsor), SETTLED_RECORDED);
    }

    function test_policyFreeze_blocksValidation() public {
        engine.freezePolicy(policyId);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.DefenderQuotaCheckFailed.selector, policyId, user
            )
        );
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("pfrozen"));
    }

    function test_unwireEngine_restoresOldBehavior() public {
        // Unwiring the DEFENDER's engine pointer restores the old
        // VALIDATION behaviour (the defender no longer consults the
        // engine, so the sponsor budget does not deny ops) — but the
        // settlement feed is a SEPARATE wiring, owned by the REGISTRY:
        // it keeps feeding the engine until the registry pointer is
        // unwired too. The two wirings are independent by design.
        unitDefender.setQuotaEngine(address(0));
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        // All three ops validated (old behaviour) AND the engine was
        // still fed via the registry feed.
        assertEq(engine.sponsorSpent(sponsor), 3 * SETTLED_RECORDED, "registry feed still runs");
        // Now unwire the registry pointer as well: the engine stops
        // learning about settled spend.
        registry.setQuotaEngine(address(0));
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        assertEq(engine.sponsorSpent(sponsor), 3 * SETTLED_RECORDED, "unwired registry feed stops");
    }

    function test_unregisteredPolicy_passesEngineCheck() public {
        // A second policy on a second fresh unit, never registered in
        // the engine: the engine check returns true and the op flows.
        // The fresh unit's defender IS wired to the engine here, to
        // prove the pass comes from the engine (unregistered policy),
        // not from absent wiring.
        address sponsor2 = makeAddr("sponsor2");
        SponsorshipPolicy memory pol2 = defaultPolicy();
        pol2.sponsor = sponsor2;
        (GasPassPaymaster pm2,, bytes32 pid2) = createActivePolicyOnFreshUnitWith(pol2, user2);
        _wireEngineTo(pm2);
        sponsoredUserOpOn(pm2, user2, pid2, 0, SETTLED_ARG);
        assertEq(engine.sponsorSpent(sponsor2), 0, "unregistered sponsor untouched");
    }

    function test_engineCheck_costIsWorstCaseNotSettled() public {
        // After one op settles 0.00032 against a 0.0014 budget, the
        // engine admits a 0.00032 worst case (0.00032 + 0.00032 <
        // 0.0014) but denies the paymaster's real worst case 0.00117
        // (0.00032 + 0.00117 = 0.00149 > 0.0014). The decision depends
        // on the WORST-CASE argument, not on the settled amount.
        sponsoredUserOpOn(pm, user, policyId, 0, SETTLED_ARG);
        (bool okSmall,) = engine.check(policyId, user, 0.00032 ether);
        assertTrue(okSmall, "small worst case still fits");
        (bool okReal, bytes32 reason) = engine.check(policyId, user, WORST_CASE);
        assertFalse(okReal, "real worst case no longer fits");
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
    }

    // ---- helpers ----

    /// @notice Wire the engine into the defender of an arbitrary
    ///         harness paymaster unit (`GasPassPaymaster.defender`
    ///         is public and the extended interface carries
    ///         `setQuotaEngine`).
    function _wireEngineTo(GasPassPaymaster pm_) internal {
        pm_.defender().setQuotaEngine(address(engine));
    }
}
