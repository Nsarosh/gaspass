// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console} from "forge-std/Test.sol";
import {GasPassHarness, MockEntryPoint, MockTarget} from "../helpers/GasPassHarness.sol";
import {DeployPerPolicyUnit} from "../../scripts/DeployPerPolicyUnit.s.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title Phase858TN1 — per-policy deployment procedure test (8.5.8 S3)
/// @notice T-N1 (8.5.5 N-B29-3, 8.5.6 ARCH §5/§12): the §5 procedure is
///         executed locally against TWO full Option B units (shared
///         registry + NFT; separate paymaster / defender / stream /
///         reservation per policy) so N1 (shared deposit, CH-37) and N2
///         (shared breaker, CH-38) move from CLOSED-BY-ASSUMPTION to
///         demonstrated. Each test redeploys both units from scratch via
///         `DeployPerPolicyUnit.deployUnit` (the procedure script itself
///         — not a hand-rolled copy): deploy-only first, fund the
///         paymaster, then reuse + fund + activate (the live two-step
///         flow, since the paymaster address is unknown before deploy).
/// @dev MockEntryPoint stands in for the canonical EntryPoint: the real
///      prefund debit before validation is simulated explicitly
///      (`entryPoint.charge(pm, maxCost)` before validate, refund of
///      `maxCost - settled` after postOp) because the mock never debits
///      a prefund on its own — without the simulation the §7 two-sided
///      check would false-halt every validation (SHORT_obs = -prefund).
contract Phase858TN1Test is GasPassHarness {
    DeployPerPolicyUnit internal procedure;
    MockTarget internal targetA;
    MockTarget internal targetB;
    address internal sponsorB = makeAddr("sponsorB");

    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant FUND = 10 ether;
    uint256 internal constant WINDOW = 3600;
    uint256 internal constant WORST = 1_170_000 gwei; // maxCost / prefund / reservation amount
    uint256 internal constant ACTUAL_COST = 0.00032 ether; // postOp actualGasCost
    bytes32 internal constant HASH_A = keccak256("tn1-a");
    bytes32 internal constant HASH_B = keccak256("tn1-b");

    DeployPerPolicyUnit.Unit internal unitA;
    DeployPerPolicyUnit.Unit internal unitB;

    function setUp() public {
        vm.deal(address(this), 100 ether);
        vm.warp(1_700_000_000);
        entryPoint = new MockEntryPoint();
        registry = new GasPassRegistry();
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        registry.setEntitlementToken(address(nft));
        targetA = new MockTarget();
        targetB = new MockTarget();
        procedure = new DeployPerPolicyUnit();
        // The procedure script is the operator: registry admin (for
        // createPolicy / authorizeUser / activatePolicy) and owner of
        // every unit contract (wiring, funding, allowlist).
        registry.grantRole(registry.DEFAULT_ADMIN_ROLE(), address(procedure));
        unitA = _deployUnit(true);
        unitB = _deployUnit(false);
    }

    function _config(bool isA) internal view returns (DeployPerPolicyUnit.UnitConfig memory cfg) {
        address[] memory targets = new address[](1);
        targets[0] = address(isA ? targetA : targetB);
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
        cfg.fundingAmount = 0; // deploy-only first; funding is the reuse step
        cfg.sponsor = isA ? sponsor : sponsorB;
        cfg.user = isA ? user : user2;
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

    /// @notice Deploy one full unit via the procedure: deploy-only,
    ///         fund the paymaster, reuse + fund + activate.
    function _deployUnit(bool isA) internal returns (DeployPerPolicyUnit.Unit memory unit) {
        DeployPerPolicyUnit.UnitConfig memory cfg = _config(isA);
        uint256 gasBefore = gasleft();
        unit = procedure.deployUnit(cfg);
        uint256 gasDeployOnly = gasBefore - gasleft();
        // Deploy-only mode: DRAFT, unfunded, defender unconfigured.
        assertEq(uint8(registry.getPolicy(unit.policyId).status), uint8(PolicyStatus.DRAFT));
        assertEq(GasPassPaymaster(payable(unit.paymaster)).getDeposit(), 0);
        // Fund the paymaster, then complete the unit via reuse.
        vm.deal(unit.paymaster, FUND);
        cfg.fundingAmount = FUND;
        cfg.defender = unit.defender;
        cfg.stream = unit.stream;
        cfg.reservation = unit.reservation;
        cfg.paymaster = unit.paymaster;
        gasBefore = gasleft();
        unit = procedure.deployUnit(cfg);
        uint256 gasFund = gasBefore - gasleft();
        console.log(isA ? "T-N1 unit A deploy-only gas:" : "T-N1 unit B deploy-only gas:", gasDeployOnly);
        console.log(isA ? "T-N1 unit A fund+activate gas:" : "T-N1 unit B fund+activate gas:", gasFund);
        // Funded + active, deposit exactly the funding amount.
        assertTrue(registry.isPolicyActive(unit.policyId));
        assertEq(GasPassPaymaster(payable(unit.paymaster)).getDeposit(), FUND);
    }

    function _pm(DeployPerPolicyUnit.Unit memory u) internal pure returns (GasPassPaymaster) {
        return GasPassPaymaster(payable(u.paymaster));
    }

    function _def(DeployPerPolicyUnit.Unit memory u) internal pure returns (SelfDefendingController) {
        return SelfDefendingController(u.defender);
    }

    function _res(DeployPerPolicyUnit.Unit memory u) internal pure returns (SponsorshipReservation) {
        return SponsorshipReservation(u.reservation);
    }

    /// @notice Build a well-formed op for `sender` under `policyId`,
    ///         calling `target_.foo()` through unit paymaster `pm`.
    function _buildOp(address pm, address sender, bytes32 policyId, address target_)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory pmData = abi.encodePacked(
            pm,
            uint128(HARNESS_PM_VERIFICATION_GAS),
            uint128(HARNESS_PM_POST_OP_GAS),
            abi.encode(policyId, defaultValidUntil())
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(target_, inner),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    /// @notice Run one sponsored op on unit `u` end-to-end (validate +
    ///         postOp) with the real-EntryPoint prefund simulated.
    ///         Returns (quotaCost, fundingCost): postOp records TWO
    ///         different amounts by design — the quota ledgers
    ///         (registry/defender/stream) get `settledCost =
    ///         actualGasCost + postOpGasReserveCost` (a deliberate
    ///         OVER-record so quota depletes faster than the deposit,
    ///         never slower), while the funding ledger (`settledSpent`,
    ///         X_p) gets the RECONSTRUCTED true charge. quotaCost >
    ///         fundingCost always; the deposit moves by fundingCost.
    function _sponsoredOp(DeployPerPolicyUnit.Unit memory u, address sender, bytes32 hash)
        internal
        returns (uint256 quotaCost, uint256 fundingCost)
    {
        GasPassPaymaster pm = _pm(u);
        // Reserve for this op (the procedure authorised this contract
        // as the unit's reserver; the reservation is per-unit).
        _res(u).reserve(hash, u.policyId, sender, WORST, bytes32(0), block.timestamp + 600);
        PackedUserOperation memory op = _buildOp(
            u.paymaster, sender, u.policyId, u.paymaster == unitA.paymaster ? address(targetA) : address(targetB)
        );
        // Simulate the EntryPoint debiting the prefund BEFORE validation.
        entryPoint.charge(u.paymaster, WORST);
        vm.prank(address(entryPoint));
        (bytes memory context, uint256 validationData) = pm.validatePaymasterUserOp(op, hash, WORST);
        assertGt(context.length, 0, "validation must return a context");
        // validationData = validUntil << 160 (validAfter 0): the op must
        // be valid into the future.
        assertGt(validationData >> 160, block.timestamp, "validUntil must be in the future");
        uint256 spentBefore = registry.getPolicySpent(u.policyId);
        uint256 settledBefore = pm.settledSpent();
        vm.prank(address(entryPoint));
        pm.postOp(PostOpMode.opSucceeded, context, ACTUAL_COST, 1 gwei);
        quotaCost = registry.getPolicySpent(u.policyId) - spentBefore;
        fundingCost = pm.settledSpent() - settledBefore;
        assertGt(quotaCost, 0, "postOp must record a nonzero quota cost");
        assertGt(fundingCost, 0, "postOp must record a nonzero funding cost");
        assertGt(quotaCost, fundingCost, "quota over-records the funding charge by design");
        assertLe(fundingCost, WORST, "funding cost cannot exceed the prefund");
        // Simulate the EntryPoint refunding the unused prefund.
        entryPoint.depositTo{value: WORST - fundingCost}(u.paymaster);
    }

    // ---- T-N1 (a): two full units, separate everything ----

    /// @notice The procedure deploys two CLOSED units: every per-policy
    ///         component differs, each policy is bound to its own
    ///         paymaster, each deposit is exactly its own funding, and
    ///         each defender holds exactly the derived C_p/T_p/W_def.
    function test_TN1_twoUnits_deployAndFund() public view {
        assertTrue(unitA.paymaster != unitB.paymaster, "distinct paymasters");
        assertTrue(unitA.defender != unitB.defender, "distinct defenders");
        assertTrue(unitA.stream != unitB.stream, "distinct streams");
        assertTrue(unitA.reservation != unitB.reservation, "distinct reservations");
        assertTrue(unitA.policyId != unitB.policyId, "distinct policies");
        assertEq(entryPoint.balanceOf(unitA.paymaster), FUND, "A deposit");
        assertEq(entryPoint.balanceOf(unitB.paymaster), FUND, "B deposit");
        assertEq(_pm(unitA).boundPolicyId(), unitA.policyId, "A binding");
        assertEq(_pm(unitB).boundPolicyId(), unitB.policyId, "B binding");
        assertEq(registry.paymasterPolicy(unitA.paymaster), unitA.policyId, "registry A binding");
        assertEq(registry.paymasterPolicy(unitB.paymaster), unitB.policyId, "registry B binding");
        assertTrue(registry.isPolicyActive(unitA.policyId), "A ACTIVE");
        assertTrue(registry.isPolicyActive(unitB.policyId), "B ACTIVE");
        // Defender params match the derivation for the funding amount.
        (,,, uint256 capA, uint256 thrA, uint256 winA) =
            _pm(unitA).fundingDerivation(unitA.policyId, FUND);
        assertEq(_def(unitA).globalSpendCap(), capA, "A cap = C_p");
        assertEq(_def(unitA).spendRateThreshold(), thrA, "A threshold = T_p");
        assertEq(_def(unitA).spendRateWindow(), winA, "A window = W_def");
        (,,, uint256 capB, uint256 thrB, uint256 winB) =
            _pm(unitB).fundingDerivation(unitB.policyId, FUND);
        assertEq(_def(unitB).globalSpendCap(), capB, "B cap = C_p");
        assertEq(_def(unitB).spendRateThreshold(), thrB, "B threshold = T_p");
        assertEq(_def(unitB).spendRateWindow(), winB, "B window = W_def");
        assertEq(unitA.cap, capA, "procedure recorded A cap");
        assertEq(unitB.cap, capB, "procedure recorded B cap");
        // The units share ONLY the registry + NFT + EntryPoint.
        assertEq(address(_pm(unitA).registry()), address(registry));
        assertEq(address(_pm(unitB).registry()), address(registry));
    }

    // ---- T-N1 (b): N1 — deposits are separate ----

    /// @notice N1: a withdrawal from A moves A's deposit only; B is
    ///         untouched (same for the native balances — the procedure
    ///         funded each paymaster separately).
    function test_TN1_N1_withdrawalMovesOnlyA() public {
        (uint256 allowLedger, uint256 allowLive) = _pm(unitA).withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        assertGt(allowance, 0);
        assertEq(_pm(unitA).custodyRecipient(), sponsor, "A custody is A's sponsor");
        uint256 sponsorBefore = sponsor.balance;
        // withdrawFromEntryPoint is onlyOwner and the unit owner is the
        // procedure script (it deployed the unit).
        vm.prank(address(procedure));
        _pm(unitA).withdrawFromEntryPoint(allowance);
        assertEq(sponsor.balance, sponsorBefore + allowance, "sponsor received the withdrawal");
        assertEq(entryPoint.balanceOf(unitA.paymaster), FUND - allowance, "A deposit reduced");
        assertEq(entryPoint.balanceOf(unitB.paymaster), FUND, "B deposit UNCHANGED");
        assertEq(_pm(unitB).getDeposit(), FUND, "B paymaster view unchanged");
    }

    /// @notice N1: a sponsored op on A spends A's deposit and records
    ///         spend on A's policy/defender ONLY — B's policy spend,
    ///         defender total, and deposit are all exactly unchanged.
    ///         The quota ledgers record the over-recorded `settledCost`;
    ///         the deposit moves by the smaller reconstructed charge.
    function test_TN1_N1_sponsoredOpSpendsOnlyA() public {
        (uint256 quota, uint256 funding) = _sponsoredOp(unitA, user, HASH_A);
        assertEq(registry.getPolicySpent(unitA.policyId), quota, "A policy spend");
        assertEq(registry.getPolicySpent(unitB.policyId), 0, "B policy spend UNCHANGED");
        assertEq(_def(unitA).getTotalSpent(), quota, "A defender total");
        assertEq(_def(unitB).getTotalSpent(), 0, "B defender total UNCHANGED");
        assertEq(entryPoint.balanceOf(unitA.paymaster), FUND - funding, "A deposit reduced by funding cost");
        assertEq(entryPoint.balanceOf(unitB.paymaster), FUND, "B deposit UNCHANGED");
    }

    // ---- T-N1 (c): N2 — breakers are separate ----

    /// @notice N2: tripping A's breaker halts A only — A's validation
    ///         reverts DefenderHalted while B's validation succeeds on
    ///         the same call shape.
    function test_TN1_N2_tripBreakerA_BStillValidates() public {
        vm.prank(address(procedure)); // the procedure deployed the defender: it is the admin
        _def(unitA).tripCircuitBreaker("T-N1: trip unit A only");
        assertTrue(_def(unitA).isCircuitBreakerTripped(), "A breaker tripped");
        assertFalse(_def(unitB).isCircuitBreakerTripped(), "B breaker NOT tripped");
        // A's validation now reverts at the defender check.
        _res(unitA).reserve(HASH_A, unitA.policyId, user, WORST, bytes32(0), block.timestamp + 600);
        PackedUserOperation memory opA =
            _buildOp(unitA.paymaster, user, unitA.policyId, address(targetA));
        entryPoint.charge(unitA.paymaster, WORST);
        vm.prank(address(entryPoint));
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        _pm(unitA).validatePaymasterUserOp(opA, HASH_A, WORST);
        // B validates fine on the identical shape.
        (, uint256 fundingB) = _sponsoredOp(unitB, user2, HASH_B);
        assertGt(fundingB, 0, "B op settles after A halted");
        assertEq(entryPoint.balanceOf(unitB.paymaster), FUND - fundingB, "B deposit moves");
        assertEq(entryPoint.balanceOf(unitA.paymaster), FUND - WORST, "A deposit only lost the simulated prefund");
    }

    // ---- T-N1 (d): F-U7-3 — one policy per paymaster, enforced twice ----

    /// @notice F-U7-3 at creation: a second policy bound to A's
    ///         paymaster reverts PaymasterAlreadyBound.
    function test_TN1_FU73_secondPolicyBindingReverts() public {
        SponsorshipPolicy memory p = registry.getPolicy(unitA.policyId);
        p.policyId = bytes32(0);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterAlreadyBound.selector, unitA.paymaster, unitA.policyId
            )
        );
        registry.createPolicy(p);
    }

    /// @notice F-U7-3, "bound once, forever" (8.5.6 §9 change 1, as
    ///         implemented, hardened by the Phase 8.5.9 CH-26 freeze):
    ///         the registry's `paymasterPolicy` record is NEVER
    ///         cleared — not on a paymaster re-point attempt and not on
    ///         revoke — and the re-point itself now REVERTS
    ///         `PaymasterRepointForbidden` (pre-fix it succeeded while
    ///         PAUSED and the old record was kept). A paymaster that has
    ///         hosted a policy can never host another one; a replacement
    ///         policy needs a fresh per-policy unit (§5 procedure). The
    ///         paymaster's `PolicyRebound` path is therefore unreachable
    ///         via registry operations (defense-in-depth only — it can
    ///         only engage if the paymaster is re-pointed at a different
    ///         registry via `setRegistry`, itself an OPEN channel,
    ///         CH-28). The stale allowlist entry for the re-pointed
    ///         policy persists (residual, asserted).
    function test_TN1_FU73_boundOnceForever() public {
        // Deploy a third, unbound paymaster for the re-point target.
        GasPassPaymaster pmC = new GasPassPaymaster(
            address(entryPoint), address(registry), unitA.defender, unitA.stream,
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        // Phase 8.5.9 (CH-26): pause A, then attempt the re-point —
        // it REVERTS. The binding is set once, at creation, and never
        // moves, not even while PAUSED.
        registry.pausePolicy(unitA.policyId);
        SponsorshipPolicy memory p = registry.getPolicy(unitA.policyId);
        p.paymaster = address(pmC);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterRepointForbidden.selector,
                unitA.policyId,
                unitA.paymaster,
                address(pmC)
            )
        );
        registry.updatePolicy(unitA.policyId, p);
        // The binding never moved: the registry still binds A, and C
        // was never bound.
        assertEq(registry.paymasterPolicy(unitA.paymaster), unitA.policyId, "registry still binds A");
        assertEq(registry.paymasterPolicy(address(pmC)), bytes32(0), "registry never bound C");
        assertEq(
            registry.getPolicy(unitA.policyId).paymaster, unitA.paymaster, "policy still on A"
        );
        // A new policy bound to pmA reverts — even though policyA moved away.
        SponsorshipPolicy memory pD = registry.getPolicy(unitA.policyId);
        pD.policyId = bytes32(0);
        pD.paymaster = unitA.paymaster;
        pD.sponsor = sponsor;
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterAlreadyBound.selector, unitA.paymaster, unitA.policyId
            )
        );
        registry.createPolicy(pD);
        // Revoke A: the record is still never cleared.
        registry.revokePolicy(unitA.policyId);
        assertEq(
            registry.paymasterPolicy(unitA.paymaster),
            unitA.policyId,
            "record survives revoke too"
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterAlreadyBound.selector, unitA.paymaster, unitA.policyId
            )
        );
        registry.createPolicy(pD);
        // The paymaster's own binding was never moved by the re-point
        // attempt or revoke: boundPolicyId is still policyA.
        assertEq(_pm(unitA).boundPolicyId(), unitA.policyId, "paymaster binding untouched by re-point/revoke");
        // Allowlisting the policy on pmC reverts: it is bound to pmA, not pmC.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector,
                unitA.policyId,
                address(pmC),
                unitA.paymaster
            )
        );
        pmC.setPolicyAllowed(unitA.policyId, true);
        assertTrue(_pm(unitA).allowedPolicies(unitA.policyId), "STALE: A still allowlisted on pmA");
    }

    // ---- T-N1 (e): N3 — reservers are scoped per unit ----

    /// @notice N3 (structural): a reserver authorised on unit A's
    ///         reservation can reserve on A only — the same caller on
    ///         unit B reverts CallerNotReserver.
    function test_TN1_N3_reserverScopedPerUnit() public {
        address reserverX = makeAddr("reserverX");
        vm.prank(address(procedure)); // reservation owner is the procedure
        _res(unitA).setReserver(reserverX, true);
        assertTrue(_res(unitA).reservers(reserverX), "X is a reserver on A");
        assertFalse(_res(unitB).reservers(reserverX), "X is NOT a reserver on B");
        vm.prank(reserverX);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, reserverX)
        );
        _res(unitB).reserve(HASH_B, unitB.policyId, user2, WORST, bytes32(0), block.timestamp + 600);
        assertFalse(_res(unitB).hasReservation(HASH_B), "no reservation on B");
        vm.prank(reserverX);
        _res(unitA).reserve(HASH_A, unitA.policyId, user, WORST, bytes32(0), block.timestamp + 600);
        assertTrue(_res(unitA).hasReservation(HASH_A), "reservation on A succeeds");
    }

    // ---- T-N1 (f): CH-1 residual — the shared total couples the units ----

    /// @notice CH-1 CLOSED (Phase 8.5.9, M-A rewire): A's spend moves
    ///         the SHARED registry total (monitoring only), but B's
    ///         defender reads ONLY B's per-policy total — so even a
    ///         LARGE A spend (above B's cap) does not move B's cap
    ///         check. (Flipped from the 8.5.8 residual test, which
    ///         documented the coupling and noted it "must FAIL after
    ///         the M-A rewire ships" — this is that flip: the same
    ///         assertions, plus the decoupling proof.)
    function test_TN1_CH1_residual_globalTotalCoupling() public {
        (uint256 quota, uint256 funding) = _sponsoredOp(unitA, user, HASH_A);
        assertEq(registry.getTotalSpent(), quota, "SHARED total moved by A's spend (monitoring only)");
        assertEq(_def(unitB).getTotalSpent(), 0, "B's own defender total untouched");
        assertTrue(_def(unitB).checkGlobalCaps(1 wei), "B still validates with margin");
        // The decoupling: B's cap check does NOT see A's spend — set
        // B's cap BELOW A's total spend and confirm B still passes.
        // (The procedure deployed B's defender, so the procedure is
        // its admin; 0 -> nonzero is not a removal, so the CH-29
        // guard allows it on the ACTIVE policy.)
        vm.prank(address(procedure));
        _def(unitB).setGlobalSpendCap(quota - 1);
        assertTrue(_def(unitB).checkGlobalCaps(1 wei), "B's check ignores A's spend");
        assertEq(entryPoint.balanceOf(unitA.paymaster), FUND - funding, "A deposit moved by funding cost");
    }

    // ---- T-N1 (g): procedure fail-closed behaviour ----

    /// @notice The procedure refuses a partial unit reuse, a zero fee
    ///         ceiling, a zero maxSpendPerTx, and an unfunded paymaster —
    ///         each with its own error, before any state is created.
    function test_TN1_procedureFailClosed() public {
        DeployPerPolicyUnit.UnitConfig memory cfg = _config(true);
        // PartialUnitReuse fires only in reuse mode (paymaster set but
        // a sibling component missing).
        cfg.paymaster = address(0x5678);
        cfg.defender = address(0x1234);
        vm.expectRevert(DeployPerPolicyUnit.PartialUnitReuse.selector);
        procedure.deployUnit(cfg);

        cfg = _config(true);
        cfg.feeCeiling = 0;
        vm.expectRevert(DeployPerPolicyUnit.ProcedureRequiresFeeCeiling.selector);
        procedure.deployUnit(cfg);

        cfg = _config(true);
        cfg.maxSpendPerTx = 0;
        vm.expectRevert(DeployPerPolicyUnit.ProcedureRequiresNonzeroMaxSpend.selector);
        procedure.deployUnit(cfg);

        // Deploy-only, then try to fund without dealing the paymaster.
        cfg = _config(true);
        DeployPerPolicyUnit.Unit memory u = procedure.deployUnit(cfg);
        cfg.fundingAmount = FUND;
        cfg.defender = u.defender;
        cfg.stream = u.stream;
        cfg.reservation = u.reservation;
        cfg.paymaster = u.paymaster;
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployPerPolicyUnit.UnitPaymasterUnfunded.selector, u.paymaster, 0, FUND
            )
        );
        procedure.deployUnit(cfg);
    }
}
