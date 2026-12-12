// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";

/// @title U7FundingLedger — Phase 8.5.8, Sergeant 2 (U-7 §7 treatment)
/// @notice Falsification tests for the enforceable §7 mechanism
///         (8.5.5 §10.4, F-U7-1..F-U7-7), run against the mock
///         EntryPoint. The mock deposit is kept coherent with the
///         funding ledger by the harness (`postOpAsEntryPoint`
///         simulates the EntryPoint's deposit debit — see
///         `MockEntryPoint.charge`); without that debit every mock
///         settle would drift `SHORT_obs` negative and trip the
///         two-sided check, which is a mock artifact, not a ledger
///         bug (the real EntryPoint debits the deposit during
///         `handleOps` — see `U7RealEntryPoint.t.sol` for the live
///         proof). Every test asserts a state/balance invariant, not
///         merely a revert.
/// @dev Pre-fix halves (8.5.5 harness tests 1, 5–9) demonstrated the
///      attacks; these are the POST-fix halves: the same attacks now
///      revert or cannot move attributed money.
contract U7FundingLedgerTest is GasPassHarness {
    bytes32 internal policyId;

    function setUp() public {
        deploySystem(); // funds 10 ether via depositToEntryPoint (mediated)
        policyId = createActivePolicy(user);
    }

    // --- helpers -------------------------------------------------------

    /// @notice Direct, permissionless EntryPoint deposit by the
    ///         attacker — the B-FUND primitive (U-1: unpreventable).
    function _directDeposit(uint256 amount) internal {
        vm.deal(attacker, amount);
        vm.prank(attacker);
        entryPoint.depositTo{value: amount}(address(paymaster));
    }

    /// @notice A contract that selfdestructs to a target (forced
    ///         native inflow: no function call, no ledger record).
    function _selfdestructTo(address payable to, uint256 amount) internal {
        SelfDestructor d = new SelfDestructor();
        vm.deal(address(d), amount);
        d.boom(to);
    }

    // --- Harness guard: the vm.load slot for settledSpent ----------

    function test_u7_harnessSettledSpentSlotMatches() public view {
        // Guard for the `vm.load` reads in `postOpAsEntryPoint`: if
        // the paymaster's storage layout shifts, this fails loudly
        // instead of the mock debit silently reading the wrong slot
        // (which would corrupt every mock settle's SHORT_obs).
        assertEq(
            uint256(vm.load(address(paymaster), bytes32(SETTLED_SPENT_SLOT))),
            paymaster.settledSpent(),
            "SETTLED_SPENT_SLOT must match the paymaster layout"
        );
    }

    // --- ledger baseline ----------------------------------------------

    function test_u7_ledgerInitialState() public view {
        assertEq(paymaster.fundedTotal(), 10 ether, "mediated funding recorded");
        assertEq(paymaster.settledSpent(), 0, "nothing settled yet");
        assertEq(paymaster.withdrawnTotal(), 0, "nothing withdrawn yet");
        assertEq(paymaster.expectedDeposit(), int256(10 ether), "E_p == D at funding");
        assertEq(paymaster.shortObserved(), 0, "clean flow: SHORT_obs == 0");
        assertEq(paymaster.getDeposit(), 10 ether, "live deposit");
        assertEq(paymaster.boundPolicyId(), policyId, "1:1 binding set by allowlist");
        assertEq(paymaster.custodyRecipient(), sponsor, "custody is the bound sponsor");
        assertEq(
            paymaster.attributableFloat(),
            10 ether - paymaster.FUNDING_FLOAT_TARGET(),
            "float above reservations (0) and H"
        );
    }

    // --- F-U7-1: direct deposit halts validation ----------------------

    function test_u7_directDepositIsUnrecorded() public {
        _directDeposit(1 ether);
        assertEq(paymaster.getDeposit(), 11 ether, "D grew by the direct deposit");
        assertEq(paymaster.fundedTotal(), 10 ether, "ledger did NOT record it");
        assertEq(paymaster.expectedDeposit(), int256(10 ether), "E_p unchanged");
        assertEq(paymaster.shortObserved(), int256(-1 ether), "SHORT_obs == -X");
    }

    function test_u7_directDepositHaltsValidation() public {
        _directDeposit(1 ether);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_u7_subDustDirectDepositPasses() public {
        // 0.0005 ether < DELTA (0.001): tolerated, validation passes.
        _directDeposit(0.0005 ether);
        assertEq(paymaster.shortObserved(), int256(-0.0005 ether));
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    // --- F-U7-6: dust-splitting (cumulative, not per-event) -----------

    function test_u7_dustSplittingTripsCumulativeCheck() public {
        // 25 x 0.0004 ether, each below the old per-event threshold
        // H/100 (~0.0004 ether): no per-event rule could ever fire.
        // The cumulative ledger check trips once the TOTAL passes δ.
        for (uint256 i = 0; i < 2; i++) {
            _directDeposit(0.0004 ether);
        }
        // -0.0008 ether: still within δ — validation passes.
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
        for (uint256 i = 0; i < 23; i++) {
            _directDeposit(0.0004 ether);
        }
        assertEq(paymaster.getDeposit(), 10.01 ether, "25 x 0.0004 == 0.01 ether in D");
        assertEq(paymaster.fundedTotal(), 10 ether, "none of it recorded");
        assertEq(paymaster.shortObserved(), int256(-0.01 ether), "cumulative SHORT_obs");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-0.01 ether), paymaster.FUNDING_DELTA()
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    // --- F-U7-2: withdrawal allowance cannot be inflated --------------

    function test_u7_directDepositCannotInflateWithdrawalAllowance() public {
        (uint256 allowLedgerBefore, uint256 allowLiveBefore) = paymaster.withdrawalAllowance();
        _directDeposit(1 ether);
        (uint256 allowLedgerAfter, uint256 allowLiveAfter) = paymaster.withdrawalAllowance();
        assertEq(allowLedgerAfter, allowLedgerBefore, "ledger allowance UNCHANGED by direct deposit");
        assertEq(allowLiveAfter, allowLiveBefore + 1 ether, "live allowance grew by X (as before)");
        uint256 minBefore = allowLedgerBefore < allowLiveBefore ? allowLedgerBefore : allowLiveBefore;
        uint256 minAfter = allowLedgerAfter < allowLiveAfter ? allowLedgerAfter : allowLiveAfter;
        assertEq(minAfter, minBefore, "min() gate: withdrawable amount unchanged (post-fix test 5)");

        // The owner CAN still withdraw ledger funds to the sponsor...
        // (no `to` parameter: the recipient is the custody sponsor
        // by construction — §9 change 10.)
        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(paymaster.getDeposit(), 10 ether, "D: 11 - 1 withdrawn");
        assertEq(paymaster.withdrawnTotal(), 1 ether, "ledger debited by the withdrawal");
        assertEq(paymaster.expectedDeposit(), int256(9 ether), "E_p: 10 - 1 withdrawn");
        assertEq(sponsor.balance, 1 ether, "sponsor received the withdrawal");
        // ...but the unattributed 1 ether is STILL in D, so validation
        // still halts until the owner reconciles (it is quarantined,
        // not spendable and not withdrawable beyond the ledger).
        assertEq(paymaster.shortObserved(), int256(-1 ether), "surplus remains unattributed");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_u7_withdrawalAboveLedgerAllowanceReverts() public {
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        // 9.9593714 ether is the allowance (10 - H); one wei more reverts.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WithdrawalExceedsAttributableFloat.selector, allowance + 1, allowance
            )
        );
        paymaster.withdrawFromEntryPoint(allowance + 1);
        assertEq(paymaster.getDeposit(), 10 ether, "no funds moved on a reverted withdrawal");
    }

    // --- U-7-F6 (post-fix): the masker cannot recover X ---------------

    function test_u7_maskerCannotRecoverDirectDeposit() public {
        _directDeposit(1 ether);
        address custody = paymaster.custodyRecipient();
        assertEq(custody, sponsor, "custody is the sponsor, not the attacker");
        // §9 changes 10/12: there is NO `to` parameter to misuse —
        // custody is structural. Withdrawing pays the sponsor (the
        // ledger funds), never the attacker; the unattributed ether
        // stays quarantined in D (see the allowance test above).
        uint256 sponsorBefore = sponsor.balance;
        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(sponsor.balance, sponsorBefore + 1 ether, "withdrawal pays the sponsor");
        assertEq(attacker.balance, 0, "masker recovered nothing");
        assertEq(paymaster.getDeposit(), 10 ether, "D: 11 - 1 withdrawn to the sponsor");
        assertEq(paymaster.shortObserved(), int256(-1 ether), "surplus still unattributed");
        uint256 paymasterNativeBefore = address(paymaster).balance;
        paymaster.withdrawNative(1 ether);
        assertEq(
            sponsor.balance, sponsorBefore + 2 ether, "native withdrawal also pays the sponsor"
        );
        assertEq(address(paymaster).balance, paymasterNativeBefore - 1 ether);
        assertEq(attacker.balance, 0, "masker recovered nothing from B either");
    }

    // --- F-U7-3 / F-U7-7: 1:1 topology --------------------------------

    function test_u7_secondPolicyBindingReverts() public {
        // The double-count (F_p + F_q = 20 ether claimed vs 10 real)
        // cannot even be constructed: a second policy bound to the
        // same paymaster reverts at creation.
        SponsorshipPolicy memory p2 = defaultPolicy();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterAlreadyBound.selector, address(paymaster), policyId
            )
        );
        registry.createPolicy(p2);
        assertEq(registry.paymasterPolicy(address(paymaster)), policyId, "first binding stands");
    }

    function test_u7_bindingNeverClearedOnRevoke() public {
        // 8.5.6 §9 change 1: bound once, forever. Revoking the bound
        // policy does NOT release the binding — the record keeps
        // pointing at the revoked policy, so no replacement policy
        // can ever be created on this paymaster.
        registry.revokePolicy(policyId);
        assertEq(
            registry.paymasterPolicy(address(paymaster)), policyId, "revoke does NOT release the binding"
        );
        assertEq(
            registry.getPolicyOfPaymaster(address(paymaster)),
            policyId,
            "named view agrees: still bound to the revoked policy"
        );
        SponsorshipPolicy memory p2 = defaultPolicy();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterAlreadyBound.selector, address(paymaster), policyId
            )
        );
        registry.createPolicy(p2);
        assertEq(registry.paymasterPolicy(address(paymaster)), policyId, "record unchanged");
        // The revoked policy sponsors nothing, and the paymaster's
        // own binding still points at it (no rebind is possible).
        assertEq(paymaster.boundPolicyId(), policyId, "paymaster binding unchanged");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_u7_replacementPolicyNeedsFreshUnit() public {
        // The replacement flow under B-1:1 is a FRESH per-policy unit
        // (§5 procedure), not a rebind: a second paymaster funds a
        // second policy and sponsors through it, while the first unit
        // keeps its (revoked) binding.
        registry.revokePolicy(policyId);
        GasPassPaymaster paymaster2 = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(freshDefender()),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(paymaster2), 100 ether);
        paymaster2.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p2 = defaultPolicy();
        p2.paymaster = address(paymaster2);
        bytes32 id2 = registry.createPolicy(p2);
        registry.authorizeUser(id2, user, 0);
        registry.activatePolicy(id2);
        paymaster2.setPolicyAllowed(id2, true);
        assertEq(paymaster2.boundPolicyId(), id2, "second unit bound to the replacement");
        assertEq(registry.paymasterPolicy(address(paymaster2)), id2, "registry record for the new unit");
        assertEq(
            registry.paymasterPolicy(address(paymaster)), policyId, "first unit still bound to revoked"
        );
        vm.prank(address(entryPoint));
        (bytes memory context,) = paymaster2.validatePaymasterUserOp(
            buildUserOpForPaymaster(address(paymaster2), user, id2), keccak256("u7-replacement"), 0
        );
        assertGt(context.length, 0, "replacement unit validates");
        assertEq(abi.decode(context, (bytes32)), id2);
    }

    function test_u7_secondAllowlistWhileBoundReverts() public {
        // A policy bound to ANOTHER paymaster cannot be allowlisted
        // here at all (the pre-existing WrongPaymasterBound gate) —
        // and the registry blocks creating the second same-paymaster
        // policy in the first place (see test_u7_secondPolicyBindingReverts).
        address otherPm = makeAddr("other-paymaster");
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = otherPm;
        bytes32 foreignId = registry.createPolicy(p);
        registry.authorizeUser(foreignId, user, 0);
        registry.activatePolicy(foreignId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector, foreignId, address(paymaster), otherPm
            )
        );
        paymaster.setPolicyAllowed(foreignId, true);
        assertEq(paymaster.boundPolicyId(), policyId, "binding unchanged");
    }

    // --- F-U7-4: miswired unit cannot spend ---------------------------

    function test_u7_miswiredPolicyCannotSpend() public {
        address otherPm = makeAddr("other-paymaster-2");
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = otherPm;
        bytes32 foreignId = registry.createPolicy(p);
        registry.authorizeUser(foreignId, user, 0);
        registry.activatePolicy(foreignId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector, foreignId, address(paymaster), otherPm
            )
        );
        validateAsEntryPoint(buildUserOp(user, foreignId), 0);
    }

    // --- F-U7-5: gated rebaseline -------------------------------------

    function test_u7_rebaselineRequiresPause() public {
        _directDeposit(1 ether);
        vm.expectRevert(GasPassPaymaster.RebaselineRequiresPause.selector);
        paymaster.rebaselineDeposit();
        assertEq(paymaster.fundedTotal(), 10 ether, "no silent absorb while unpaused");
    }

    function test_u7_rebaselineCannotAdoptSurplusAboveDelta() public {
        // 8.5.6 §9 change 14 / 8.5.5 §7.4: a rebaseline that would
        // absorb unattributed surplus above δ triggers the lower-side
        // halt INSTEAD of laundering it into the ledger.
        _directDeposit(1 ether);
        paymaster.pause();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        paymaster.rebaselineDeposit();
        assertEq(paymaster.fundedTotal(), 10 ether, "no silent absorb on a reverted rebaseline");
        assertEq(paymaster.shortObserved(), int256(-1 ether), "surplus still unattributed");
        paymaster.unpause();
        // Recovery is drain-then-abandon, not adoption: the attributed
        // float is still withdrawable to the sponsor through the
        // `min` gate, but every withdrawal debits E_p and D together,
        // so SHORT_obs never moves — the surplus stays quarantined
        // and validation stays halted forever on this unit.
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        uint256 sponsorBefore = sponsor.balance;
        paymaster.withdrawFromEntryPoint(allowance);
        assertEq(sponsor.balance, sponsorBefore + allowance, "attributed float drained to sponsor");
        assertEq(paymaster.shortObserved(), int256(-1 ether), "surplus quarantined, not removed");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_u7_rebaselineAdoptsSurplusUpToDelta() public {
        // Dust adoption still works: a surplus WITHIN δ is adopted
        // as a funding event (pause → rebaseline → unpause), and
        // validation passes again. (The re-anchor writes
        // `ledgerAdjustment`, NOT `fundedTotal` — the ledger totals
        // are cumulative; `expectedDeposit()` is what moves.)
        _directDeposit(0.0005 ether);
        paymaster.pause();
        paymaster.rebaselineDeposit();
        assertEq(paymaster.fundedTotal(), 10 ether, "fundedTotal is cumulative, untouched by rebaseline");
        assertEq(paymaster.shortObserved(), 0, "re-anchored: E_p == D");
        assertEq(paymaster.expectedDeposit(), int256(10.0005 ether));
        paymaster.unpause();
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_u7_rebaselineNotBlockedByReservations() public {
        // Phase 8.5.9 (Change 8 freeze): the reservation is wired on
        // a FRESH unit before its policy is bound — the harness
        // paymaster already has a policy and is frozen, so
        // `deployReservation()` in the test body can no longer
        // re-point it. (The reservation is constructed with the
        // fresh paymaster as its paymaster, then wired while the
        // unit is still unbound.)
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(freshDefender()), address(stream), address(0)
        );
        SponsorshipReservation res = new SponsorshipReservation(
            address(registry), address(stream), address(pm), address(this)
        );
        pm.setReservation(address(res));
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        bytes32 userOpHash = keccak256("u7-reserve");
        vm.prank(user);
        res.reserve(userOpHash, id, user, 1_170_000 gwei, bytes32(0), block.timestamp + 600);
        uint256 reserved = res.reservedByPolicy(id);
        assertGt(reserved, 0, "a live reservation is committed (R > 0)");
        vm.deal(attacker, 0.0005 ether);
        vm.prank(attacker);
        entryPoint.depositTo{value: 0.0005 ether}(address(pm));
        // The old design required R_p == 0 to reconcile — blockable
        // forever via chained self-reservations. The §7 rebaseline
        // has no R precondition: it reconciles the funding ledger
        // only, and reservations keep their own accounting. (Surplus
        // is 0.0005 ether, WITHIN δ, so the change-14 halt does not
        // engage — see the cannot-adopt test for the above-δ case.)
        pm.pause();
        pm.rebaselineDeposit();
        assertEq(pm.fundedTotal(), 10 ether, "rebaseline writes ledgerAdjustment, not fundedTotal");
        assertEq(pm.expectedDeposit(), int256(10.0005 ether), "reconciled despite live reservations");
        assertEq(pm.shortObserved(), 0);
        assertEq(res.reservedByPolicy(id), reserved, "reservation untouched by rebaseline");
        pm.unpause();
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    // --- Funding / withdrawal transition matrix ------------------------

    function test_u7_fundingTransitions() public {
        // (a) Mediated funding credits the ledger and the deposit together.
        paymaster.depositToEntryPoint(2 ether);
        assertEq(paymaster.fundedTotal(), 12 ether);
        assertEq(paymaster.getDeposit(), 12 ether);
        assertEq(paymaster.shortObserved(), 0);

        // (b) Gated withdrawal debits both together.
        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(paymaster.withdrawnTotal(), 1 ether);
        assertEq(paymaster.expectedDeposit(), int256(11 ether));
        assertEq(paymaster.getDeposit(), 11 ether);
        assertEq(paymaster.shortObserved(), 0);

        // (c) Stake is outside the funding ledger (S2-N3).
        paymaster.addStake{value: 1 ether}(3600);
        assertEq(paymaster.fundedTotal(), 12 ether, "stake does not fund E_p");
        assertEq(paymaster.getDeposit(), 11 ether, "stake does not move D");
        assertEq(entryPoint.stakes(address(paymaster)), 1 ether);
        paymaster.unlockStake();
        vm.warp(block.timestamp + 3600);
        paymaster.withdrawStake();
        assertEq(entryPoint.stakes(address(paymaster)), 0);
        assertEq(paymaster.fundedTotal(), 12 ether, "stake withdrawal does not touch the ledger");
        assertEq(paymaster.getDeposit(), 11 ether);

        // (d) Native withdrawal moves B only (P-16 form, S2-N4).
        uint256 paymasterNativeBefore = address(paymaster).balance;
        paymaster.withdrawNative(1 ether);
        assertEq(address(paymaster).balance, paymasterNativeBefore - 1 ether);
        assertEq(paymaster.getDeposit(), 11 ether, "native withdrawal does not move D");
        assertEq(paymaster.fundedTotal(), 12 ether);

        // (e) Settlement records the reconstructed TRUE charge in
        // the funding ledger (O-E1 §9b: `settledSpent` is the exact
        // charge, NOT the reserve over-record — the registry record
        // still uses settledCost, so it stays the conservative
        // upper bound). The mock debit mirrors exactly what was
        // recorded, so D and E_p move together and SHORT_obs stays 0.
        uint256 spentBefore = paymaster.settledSpent();
        sponsoredUserOp(user, policyId, 0, 0.01 ether);
        uint256 recorded = paymaster.settledSpent() - spentBefore;
        assertGt(recorded, 0, "a true charge was recorded");
        assertLe(recorded, 0.01065 ether, "true charge <= settled cost (reserve is the upper bound)");
        assertEq(registry.getUserSpent(policyId, user), 0.01065 ether, "registry keeps the reserve over-record");
        assertEq(paymaster.shortObserved(), 0, "no drift after a clean settle");
        assertEq(paymaster.getDeposit(), uint256(paymaster.expectedDeposit()), "D == E_p after settle");
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // (f) Withdrawal above the ledger allowance reverts (min gate).
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WithdrawalExceedsAttributableFloat.selector, allowance + 1, allowance
            )
        );
        paymaster.withdrawFromEntryPoint(allowance + 1);
    }

    // --- Masking bound (§7.3 constants, pinned) -----------------------

    function test_u7_maskingBoundConstants() public view {
        // The 8.5.5 §7.3 proven bound: gross masked drain
        // <= ~0.0603 ether at R1, net <= H. The implemented halt
        // bound must sit at/below the proven gross bound, and δ
        // must sit above the old per-event threshold but below the
        // dust-split total — otherwise the constants would not
        // enforce the bound they cite.
        assertLe(paymaster.FUNDING_HALT_BOUND(), 0.0603 ether, "halt bound <= proven gross bound");
        assertLt(paymaster.FUNDING_DELTA(), 0.01 ether, "delta below the 25x dust-split total");
        assertGt(paymaster.FUNDING_DELTA(), 0.0004 ether, "delta above the old H/100 per-event rule");
        assertEq(paymaster.FUNDING_FLOAT_TARGET(), 0.0406286 ether, "H is the design float target");
    }

    // --- Forced native inflows (U-7-F9) --------------------------------

    function test_u7_forcedNativeInflowsAreInvisibleToDeposit() public {
        // Selfdestruct -> paymaster: B grows, D and ledger do not.
        _selfdestructTo(payable(address(paymaster)), 0.7 ether);
        assertEq(paymaster.getDeposit(), 10 ether, "D unchanged by forced inflow to paymaster");
        assertEq(paymaster.fundedTotal(), 10 ether);
        assertEq(paymaster.shortObserved(), 0, "no false halt from forced native inflow");
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        // Plain transfer -> paymaster receive(): same.
        vm.deal(attacker, 0.5 ether);
        vm.prank(attacker);
        (bool ok,) = address(paymaster).call{value: 0.5 ether}("");
        assertTrue(ok);
        assertEq(paymaster.getDeposit(), 10 ether);
        assertEq(paymaster.shortObserved(), 0);

        // Selfdestruct -> EntryPoint: raw balance grows, every
        // balanceOf unchanged (unattributed native surplus — the
        // ledger cannot see it, and no gate may spend it: the
        // spending cap reads E_p, never the raw balance).
        uint256 epBalanceBefore = address(entryPoint).balance;
        _selfdestructTo(payable(address(entryPoint)), 0.3 ether);
        assertEq(address(entryPoint).balance, epBalanceBefore + 0.3 ether, "raw surplus landed");
        assertEq(entryPoint.deposits(address(paymaster)), 10 ether, "no balanceOf moved");
        assertEq(paymaster.shortObserved(), 0, "surplus invisible to the ledger by construction");
    }

    // --- Zero-value noise (8.5.5 test 10) ------------------------------

    function test_u7_zeroValueDirectDepositIsNoise() public {
        vm.prank(attacker);
        entryPoint.depositTo{value: 0}(address(paymaster));
        assertEq(paymaster.getDeposit(), 10 ether);
        assertEq(paymaster.shortObserved(), 0);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }
}

/// @notice Helper: a contract that destroys itself into a target,
///         forcing native value in with no function call on the
///         recipient (the U-7-F9 primitive).
contract SelfDestructor {
    function boom(address payable to) external {
        selfdestruct(to);
    }

    receive() external payable {}
}
