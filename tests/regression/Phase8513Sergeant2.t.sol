// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {DeployPerPolicyUnit} from "../../scripts/DeployPerPolicyUnit.s.sol";
import {VerifyWiring} from "../../scripts/VerifyWiring.s.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title Phase8513Sergeant2 — Closer 12 fix regressions (CH-43 / CH-10 / C12-01)
/// @notice Phase 8.5.13, Sergeant 2. Every test below FAILS on the 8.5.12
///         tree (HEAD 25534e1) and PASSES with the 8.5.13 fixes — except
///         the C12-01 tests, which PIN behaviour that justifies the
///         documentation outcome (no code change for C12-01; see the
///         report): they pass on both trees and prove the freeze binds,
///         the deposit can never reach zero, pause is not an escape
///         hatch, and a ceiling change without coordinated defender
///         re-derivation bricks future funding (the desync proof).
///
///         CH-43 — (a) the four pre-binding pointer setters reject
///                     codeless addresses; (b) `DeployPerPolicyUnit`
///                     runs `VerifyWiringLib.verify` after wiring and
///                     after binding, so a deploy cannot complete
///                     without a wiring verification pass.
///         CH-10 — a zero-cap policy (`maxSpendPerTx == 0`) cannot
///                     bind to a paymaster, so a pre-funded unit cannot
///                     take it ungated. The check is the FG-1 leg at
///                     binding — NOT a `validate()` rejection (creation
///                     of zero-cap policies stays legal) and NOT an
///                     activation gate (activation of zero-cap policies
///                     stays legal; the allowlist is the choke point).
///         C12-01 — the fee ceiling is effectively immutable after
///                     first funding: no in-place re-setting path
///                     exists, and none can be added safely inside the
///                     freeze architecture (see the report + runbook).
contract Phase8513Sergeant2Test is GasPassHarness {
    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant FUND = 10 ether;
    uint256 internal constant WINDOW = 3600;

    DeployPerPolicyUnit internal procedure;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

    // ================= CH-43: setter code checks =================

    /// @notice CH-43: `setReservation` rejects a codeless address.
    ///         (Old code: any address accepted, including an EOA; the
    ///         freeze would then lock the bad wiring in permanently.)
    ///         Each setter test tries TWO codeless addresses of opposite
    ///         parity (a `makeAddr` label and `0x1234`): the first
    ///         assembly form of this check masked to the address's
    ///         lowest bit and only reverted for odd addresses — the
    ///         even-address case is what caught it.
    function test_8513_CH43_setReservationRejectsCodelessAddress() public {
        address eoa = makeAddr("eoa-reservation");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        paymaster.setReservation(eoa);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointerHasNoCode.selector, address(0x1234)
            )
        );
        paymaster.setReservation(address(0x1234));
        assertEq(address(paymaster.reservation()), address(0), "reservation unchanged");
    }

    /// @notice CH-43: `setRegistry` rejects a codeless address.
    function test_8513_CH43_setRegistryRejectsCodelessAddress() public {
        address eoa = makeAddr("eoa-registry");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        paymaster.setRegistry(eoa);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointerHasNoCode.selector, address(0x1234)
            )
        );
        paymaster.setRegistry(address(0x1234));
        assertEq(address(paymaster.registry()), address(registry), "registry unchanged");
    }

    /// @notice CH-43: `setDefender` rejects a codeless address.
    function test_8513_CH43_setDefenderRejectsCodelessAddress() public {
        address eoa = makeAddr("eoa-defender");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        paymaster.setDefender(eoa);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointerHasNoCode.selector, address(0x1234)
            )
        );
        paymaster.setDefender(address(0x1234));
        assertEq(address(paymaster.defender()), address(defender), "defender unchanged");
    }

    /// @notice CH-43: `setStreamController` rejects a codeless address.
    function test_8513_CH43_setStreamControllerRejectsCodelessAddress() public {
        address eoa = makeAddr("eoa-controller");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        paymaster.setStreamController(eoa);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointerHasNoCode.selector, address(0x1234)
            )
        );
        paymaster.setStreamController(address(0x1234));
        assertEq(
            address(paymaster.streamController()), address(stream), "controller unchanged"
        );
    }

    /// @notice CH-43 positive: address(0) ("not configured") is still
    ///         accepted for the three optional pointers.
    function test_8513_CH43_zeroOptionalPointersStillAllowed() public {
        paymaster.setDefender(address(0));
        assertEq(address(paymaster.defender()), address(0), "defender 0 accepted");
        paymaster.setStreamController(address(0));
        assertEq(address(paymaster.streamController()), address(0), "controller 0 accepted");
        paymaster.setReservation(address(0));
        assertEq(address(paymaster.reservation()), address(0), "reservation 0 accepted");
    }

    /// @notice CH-43 positive: code-bearing pointers are still
    ///         accepted — the check rejects codeless addresses only.
    function test_8513_CH43_codeBearingPointersStillAccepted() public {
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        paymaster.setDefender(address(def2));
        assertEq(address(paymaster.defender()), address(def2), "defender re-pointed");

        SponsorshipReservation res2 = new SponsorshipReservation(
            address(registry), address(stream), address(paymaster), address(this)
        );
        paymaster.setReservation(address(res2));
        assertEq(address(paymaster.reservation()), address(res2), "reservation wired");

        paymaster.setRegistry(address(registry));
        assertEq(address(paymaster.registry()), address(registry), "registry unchanged");
    }

    // ================= CH-43: deploy-time wiring enforcement =================

    /// @notice CH-43: `deployUnit` in reuse mode with a FOREIGN
    ///         reservation (unit B's reservation wired onto unit A's
    ///         paymaster) reverts with `WiringCheckFailed`. The old
    ///         read-backs cannot catch this: `paymaster.reservation()`
    ///         equals the passed address, so every pre-8.5.13 check
    ///         passes and the cross-wired unit deploys. The attestation
    ///         catches it — the reservation's own back-pointers name
    ///         unit B's stream controller, not unit A's. (Old code:
    ///         the reuse call succeeds.)
    function test_8513_CH43_deployUnitRejectsForeignReservation() public {
        _initProcedure();
        DeployPerPolicyUnit.Unit memory unitA = _deployOnlyUnit();
        DeployPerPolicyUnit.Unit memory unitB = _deployOnlyUnit();
        assertTrue(unitA.paymaster != unitB.paymaster, "two distinct units");
        assertTrue(unitA.reservation != unitB.reservation, "two distinct reservations");

        DeployPerPolicyUnit.UnitConfig memory cfg = _unitConfig();
        cfg.defender = unitA.defender;
        cfg.stream = unitA.stream;
        cfg.reservation = unitB.reservation; // foreign: B's reservation on A's unit
        cfg.paymaster = unitA.paymaster;

        vm.expectRevert(
            abi.encodeWithSelector(
                VerifyWiring.WiringCheckFailed.selector,
                "reservation stream controller mismatch"
            )
        );
        procedure.deployUnit(cfg);
    }

    /// @notice CH-43 positive: the two deploy-only runs in the test
    ///         above already pass the attestation twice each (after
    ///         wiring and after binding) — a correctly wired unit
    ///         deploys. Pinned explicitly here so a future attestation
    ///         change that false-rejects cannot hide behind the
    ///         negative test.
    function test_8513_CH43_deployUnitAcceptsGoodUnit() public {
        _initProcedure();
        DeployPerPolicyUnit.Unit memory unit = _deployOnlyUnit();
        assertTrue(unit.policyId != bytes32(0), "policy created");
        assertEq(
            GasPassPaymaster(payable(unit.paymaster)).boundPolicyId(),
            unit.policyId,
            "policy bound"
        );
        assertEq(
            GasPassPaymaster(payable(unit.paymaster)).getDeposit(), 0, "deploy-only: unfunded"
        );
    }

    /// @dev Deploy-only config for the procedure (funding 0). The
    ///      procedure is the unit owner; this test contract is the
    ///      registry admin (deployer) — same shape as T-N1.
    function _unitConfig() internal view returns (DeployPerPolicyUnit.UnitConfig memory cfg) {
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        cfg.entryPoint = address(entryPoint);
        cfg.registry = address(registry);
        cfg.nft = address(nft);
        cfg.admin = address(this);
        cfg.owner = address(procedure);
        cfg.guardian = guardian;
        cfg.validityWindow = DEFAULT_VALIDITY_WINDOW;
        cfg.feeCeiling = FEE_CEILING;
        cfg.fundingAmount = 0; // deploy-only; the attestation runs before any funding
        cfg.sponsor = sponsor;
        cfg.user = user;
        cfg.entitlementTokenId = 0;
        cfg.entitlementToken = address(0);
        cfg.maxSpendPerTx = DEFAULT_MAX_SPEND_PER_TX;
        cfg.maxGasPerTx = DEFAULT_MAX_GAS_PER_TX;
        cfg.perUserCap = DEFAULT_PER_USER_CAP;
        cfg.sponsorBudget = DEFAULT_SPONSOR_BUDGET;
        cfg.spendRateWindow = WINDOW;
        cfg.maxAttemptsPerWindow = 0;
        cfg.allowedTargets = targets;
        cfg.allowedSelectors = selectors;
        cfg.reserver = address(this);
        // 8.5.48 (M1): streams-on path — the procedure deploys a unit
        // stream controller. (Default false would deploy a streams-off
        // unit; the streams-off path is covered by Phase8548Sergeant1.)
        cfg.streamsEnabled = true;
    }

    function _initProcedure() internal {
        procedure = new DeployPerPolicyUnit();
        registry.grantRole(registry.DEFAULT_ADMIN_ROLE(), address(procedure));
    }

    function _deployOnlyUnit() internal returns (DeployPerPolicyUnit.Unit memory unit) {
        unit = procedure.deployUnit(_unitConfig());
        assertEq(uint8(registry.getPolicy(unit.policyId).status), uint8(PolicyStatus.DRAFT));
    }

    // ================= CH-10: zero-cap binding gate =================

    /// @notice CH-10: the exact Closer 12 hole — a unit pre-funded
    ///         while unbound (the harness `deploySystem` funds 10 ether
    ///         via the ungated legacy path before any policy exists)
    ///         can create and ACTIVATE a zero-cap policy, but binding
    ///         it must revert. (Old code: `setPolicyAllowed` succeeds
    ///         and check 8 is then skipped — unlimited per-op spend
    ///         against a live deposit.)
    function test_8513_CH10_prefundedZeroCapPolicyCannotBind() public {
        assertEq(paymaster.getDeposit(), 10 ether, "unit pre-funded while unbound");
        assertEq(paymaster.boundPolicyId(), bytes32(0), "unit unbound");

        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = 0; // unlimited
        bytes32 id = registry.createPolicy(p); // creation stays legal
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id); // activation stays legal (CRIT-2 property)
        assertTrue(registry.isPolicyActive(id), "zero-cap policy is ACTIVE in the registry");

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymasterLib.ZeroMaxSpendPerTx.selector, id)
        );
        paymaster.setPolicyAllowed(id, true);

        assertFalse(paymaster.allowedPolicies(id), "allowlist stays DENY");
        assertEq(paymaster.boundPolicyId(), bytes32(0), "nothing bound");
    }

    /// @notice CH-10 positive: a legitimate nonzero-cap policy still
    ///         binds to the same pre-funded unit, and the funding gate
    ///         passes for it at the current deposit — then a top-up
    ///         funds through the gate after the FG-11 re-derivation.
    ///         (The binding gate must reject zero caps only, never a
    ///         legitimate cap.)
    function test_8513_CH10_nonzeroCapPrefundedPolicyBindsAndFunds() public {
        paymaster.setFeeCeiling(FEE_CEILING); // before binding (unbound: unfrozen)
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true; // FG-8: the gate requires it
        bytes32 id = createActivePolicyFrom(p, user);
        assertTrue(paymaster.allowedPolicies(id), "nonzero-cap policy allowlisted");
        assertEq(paymaster.boundPolicyId(), id, "nonzero-cap policy bound");

        defender.setSpendRateWindow(WINDOW);
        (,,, uint256 cap, uint256 threshold,) = paymaster.fundingDerivation(id, FUND);
        defender.setGlobalSpendCap(cap);
        defender.setSpendRateThreshold(threshold);
        (bool ok, string memory reason) = paymaster.checkFundingGate(id, 0);
        assertTrue(ok, reason);
        assertEq(reason, "");

        // FG-11 top-up: re-derive at the new total, update the
        // defender, then fund.
        (,,, uint256 cap11, uint256 thr11,) = paymaster.fundingDerivation(id, FUND + 1 ether);
        defender.setGlobalSpendCap(cap11);
        defender.setSpendRateThreshold(thr11);
        paymaster.fundPolicy(id, 1 ether);
        assertEq(paymaster.getDeposit(), FUND + 1 ether, "top-up funded");
    }

    // ================= C12-01: fee ceiling is immutable after funding =================

    /// @dev Bound+funded unit: the harness paymaster (10 ether
    ///      pre-funded) with a 1 ether-cap policy bound to it.
    function _boundFundedUnit() internal returns (bytes32 id) {
        paymaster.setFeeCeiling(FEE_CEILING); // before binding (unbound: unfrozen)
        id = createActivePolicy(user);
        assertEq(paymaster.boundPolicyId(), id, "policy bound");
        assertEq(paymaster.getDeposit(), FUND, "unit funded");
    }

    /// @notice C12-01 (pin): `setFeeCeiling` reverts on a bound+funded
    ///         unit — the freeze binds. There is no in-place path to
    ///         change the ceiling on a live unit.
    function test_8513_C1201_feeCeilingFrozenOnBoundFundedUnit() public {
        bytes32 id = _boundFundedUnit();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, id, FUND
            )
        );
        paymaster.setFeeCeiling(2 gwei);
        assertEq(paymaster.feeCeiling(), FEE_CEILING, "ceiling unchanged");
    }

    /// @notice C12-01 (pin): pausing does NOT unfreeze the ceiling —
    ///         `_requirePointersNotFrozen` does not read `paused`, so
    ///         pause is not an escape hatch for a re-set. (A paused-only
    ///         bypass would be theater: the ceiling is unread on the
    ///         validation path, so pause changes nothing about what a
    ///         re-set could affect.)
    function test_8513_C1201_pauseDoesNotUnfreezeFeeCeiling() public {
        bytes32 id = _boundFundedUnit();
        paymaster.pause();
        assertTrue(paymaster.paused(), "unit paused");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, id, FUND
            )
        );
        paymaster.setFeeCeiling(2 gwei);
        assertEq(paymaster.feeCeiling(), FEE_CEILING, "ceiling unchanged while paused");
    }

    /// @notice C12-01 (pin): even a maximal withdrawal cannot drain
    ///         the deposit to zero — the withdrawal gate always leaves
    ///         `H` (0.0406286 ether) behind — so the freeze can never
    ///         be escaped by draining. The ceiling stays frozen after
    ///         the drain.
    function test_8513_C1201_maxWithdrawalCannotReachZeroDeposit() public {
        bytes32 id = _boundFundedUnit();
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        assertGt(allowance, 0, "some withdrawal is allowed");
        assertLt(allowance, FUND, "the min-gate never lets the full deposit out");
        paymaster.withdrawFromEntryPoint(allowance);
        uint256 remaining = paymaster.getDeposit();
        assertGt(remaining, 0, "H remains - deposit never reaches 0");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, id, remaining
            )
        );
        paymaster.setFeeCeiling(2 gwei);
        assertEq(paymaster.feeCeiling(), FEE_CEILING, "ceiling still frozen after max drain");
    }

    /// @notice C12-01 (desync proof): on a bound-but-UNFUNDED unit a
    ///         ceiling change DOES succeed — but it desynchronizes the
    ///         defender: the funding gate then fails with
    ///         "defender-cap-mismatch", because the stored cap was
    ///         derived under the old ceiling. A ceiling re-set without
    ///         a coordinated defender re-derivation does not recover a
    ///         unit — it bricks future funding a different way. The
    ///         coordinated procedure (re-derive + update the defender)
    ///         restores the gate — but only while the unit is unfunded,
    ///         because `setFeeCeiling` itself is frozen once funded.
    ///         Hence no safe in-place re-setting path exists for a live
    ///         unit: the ceiling is a deployment-time constant (see the
    ///         runbook Step 2c / §6 note and the 8.5.13 report).
    function test_8513_C1201_ceilingChangeWithoutDefenderRederivationBricksFunding() public {
        // Bound-but-UNFUNDED fresh unit (own paymaster, shared defender).
        GasPassPaymaster pm2 = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        pm2.setFeeCeiling(FEE_CEILING);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.requiresReservation = true; // FG-8
        bytes32 id2 = registry.createPolicy(p);
        registry.authorizeUser(id2, user, 0);
        registry.activatePolicy(id2);
        pm2.setPolicyAllowed(id2, true);
        assertEq(pm2.getDeposit(), 0, "unit unfunded");

        // Configure the defender from the 1 gwei derivation; gate passes.
        defender.setSpendRateWindow(WINDOW);
        (,,, uint256 cap, uint256 threshold,) = pm2.fundingDerivation(id2, FUND);
        defender.setGlobalSpendCap(cap);
        defender.setSpendRateThreshold(threshold);
        (bool ok, string memory reason) = pm2.checkFundingGate(id2, FUND);
        assertTrue(ok, reason);
        assertEq(reason, "");

        // The ceiling CAN be re-set while unfunded — and that is the trap.
        pm2.setFeeCeiling(2 gwei);
        assertEq(pm2.feeCeiling(), 2 gwei, "ceiling re-set while unfunded");
        (bool ok2, string memory reason2) = pm2.checkFundingGate(id2, FUND);
        assertFalse(ok2, "gate must fail after an uncoordinated ceiling change");
        assertEq(reason2, "defender-cap-mismatch");

        // Coordinated recovery works — re-derive + update the defender.
        (,,, uint256 cap2, uint256 thr2,) = pm2.fundingDerivation(id2, FUND);
        defender.setGlobalSpendCap(cap2);
        defender.setSpendRateThreshold(thr2);
        (bool ok3, string memory reason3) = pm2.checkFundingGate(id2, FUND);
        assertTrue(ok3, reason3);
        assertEq(reason3, "");
    }
}
