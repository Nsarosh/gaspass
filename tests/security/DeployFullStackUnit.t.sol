// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployFullStackUnit} from "../../scripts/DeployFullStackUnit.s.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @title DeployFullStackUnitTest — local rehearsal of the G-1 fix:
///        scripts/DeployFullStackUnit.s.sol executes the full-stack
///        redeploy sequence of docs/submission/FULL_STACK_REDEPLOY_PLAN.md
///        (fresh registry + ScopedAuthorization deployed AND wired +
///        defender + paymaster + reservation, streams OFF) against the
///        pinned real EntryPoint v0.7.0 runtime etched locally.
/// @notice Deploys NOTHING live. Proves: sequence end-state wiring,
///         predicted-address derivation + enforcement, and every stop
///         condition fails closed before/without funding.
contract DeployFullStackUnitTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    uint256 internal constant EIP170 = 24_576;
    uint256 internal constant FUNDING = 0.1 ether;

    DeployFullStackUnit internal procedure;
    MockTarget internal target;
    address internal sponsor;
    uint256 internal sponsorPk;
    address internal user;
    address internal reserver;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "pinned EntryPoint fixture");
        vm.etch(ENTRYPOINT, epCode);
        procedure = new DeployFullStackUnit();
        target = new MockTarget();
        (sponsor, sponsorPk) = makeAddrAndKey("fullStackSponsor");
        user = makeAddr("fullStackUser");
        reserver = makeAddr("fullStackReserver");
        vm.deal(address(procedure), 10 ether);
    }

    function _cfg() internal returns (DeployFullStackUnit.FullStackConfig memory cfg) {
        cfg.entryPoint = ENTRYPOINT;
        cfg.admin = address(procedure);
        cfg.guardian = makeAddr("fullStackGuardian");
        cfg.validityWindow = 900;
        cfg.feeCeiling = 5 gwei;
        cfg.fundingAmount = FUNDING;
        cfg.outlayCap = 0.13 ether;
        cfg.sponsor = sponsor;
        cfg.user = user;
        cfg.reserver = reserver;
        cfg.maxSpendPerTx = 0.01 ether;
        cfg.maxGasPerTx = 500_000;
        cfg.perUserCap = 0.05 ether;
        cfg.sponsorBudget = 1 ether;
        cfg.spendRateWindow = 3600;
        cfg.allowedTargets = new address[](1);
        cfg.allowedTargets[0] = address(target);
        cfg.allowedSelectors = new bytes4[](1);
        cfg.allowedSelectors[0] = MockTarget.foo.selector;
        cfg.streamsEnabled = false;
    }

    // ---- Sequence + wiring (steps 1-18, no grant signature) ----

    function test_freshFullStack_fundedLiveSaWired() public {
        DeployFullStackUnit.FullStackUnit memory unit = procedure.deployFullStack(_cfg());
        GasPassRegistry registry = GasPassRegistry(unit.registry);
        ScopedAuthorization auth = ScopedAuthorization(unit.scopedAuthorization);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        SelfDefendingController defender = SelfDefendingController(unit.defender);
        SponsorshipReservation reservation = SponsorshipReservation(unit.reservation);

        // G-1 core: SA deployed and wired into the fresh registry.
        assertEq(registry.scopedAuthorization(), unit.scopedAuthorization, "SA wired");
        assertEq(address(auth.registry()), unit.registry, "SA.registry");
        assertEq(auth.entryPoint(), ENTRYPOINT, "SA.entryPoint");

        // Full topology, streams OFF.
        assertEq(address(paymaster.registry()), unit.registry);
        assertEq(address(paymaster.defender()), unit.defender);
        assertEq(address(paymaster.reservation()), unit.reservation);
        assertEq(address(paymaster.streamController()), address(0), "streams OFF");
        assertEq(address(defender.registry()), unit.registry);
        assertEq(defender.policyId(), unit.policyId, "defender preview binding");
        assertEq(address(reservation.registry()), unit.registry);
        assertEq(reservation.paymaster(), unit.paymaster);
        assertTrue(reservation.reservers(reserver), "reserver authorised");

        // Policy + funding end-state.
        assertTrue(registry.getPolicy(unit.policyId).requiresReservation);
        assertEq(registry.getPolicy(unit.policyId).sponsor, sponsor);
        assertTrue(registry.isPolicyActive(unit.policyId), "policy ACTIVE");
        assertEq(paymaster.boundPolicyId(), unit.policyId);
        assertEq(paymaster.feeCeiling(), 5 gwei);
        assertTrue(paymaster.isLive(), "unit live");
        assertEq(paymaster.getDeposit(), FUNDING, "deposit == funding");
        assertEq(unit.depositAfter, FUNDING);
        assertFalse(unit.grantRegistered, "no signature, no grant");

        // Derived defender params match the paymaster derivation.
        (, , , uint256 cap, uint256 threshold, ) =
            paymaster.fundingDerivation(unit.policyId, FUNDING);
        assertEq(defender.globalSpendCap(), cap);
        assertEq(defender.spendRateThreshold(), threshold);
        assertEq(unit.cap, cap);

        // The user holds NO authorization yet: no registry grant was
        // created (OR semantics would void the scope proof).
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory sels = new bytes4[](1);
        sels[0] = MockTarget.foo.selector;
        (bool granted,) = registry.getAuthorizationForCalls(unit.policyId, user, targets, sels);
        assertFalse(granted, "user must not be authorized before the scoped grant");

        // Every runtime under EIP-170.
        assertLt(unit.registry.code.length, EIP170);
        assertLt(unit.scopedAuthorization.code.length, EIP170);
        assertLt(unit.defender.code.length, EIP170);
        assertLt(unit.paymaster.code.length, EIP170);
        assertLt(unit.reservation.code.length, EIP170);
    }

    function test_deployOnly_stopsBeforeFunding() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.fundingAmount = 0;
        cfg.outlayCap = 0;
        DeployFullStackUnit.FullStackUnit memory unit = procedure.deployFullStack(cfg);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        assertEq(
            GasPassRegistry(unit.registry).scopedAuthorization(),
            unit.scopedAuthorization,
            "SA wired even deploy-only"
        );
        assertFalse(paymaster.isLive(), "not funded, not live");
        assertEq(paymaster.getDeposit(), 0);
        assertFalse(
            GasPassRegistry(unit.registry).isPolicyActive(unit.policyId), "not activated"
        );
    }

    // ---- Step 19 via reuse run (two-invocation flow) ----

    function test_reuseRun_fundsActivatesRegistersGrant() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.fundingAmount = 0;
        cfg.outlayCap = 0;
        DeployFullStackUnit.FullStackUnit memory unit = procedure.deployFullStack(cfg);

        // Sponsor signs the scoped grant (separate approval live; a
        // throwaway key here).
        ScopedAuthorization auth = ScopedAuthorization(unit.scopedAuthorization);
        ScopedAuthorization.ScopedSponsorship memory grant = ScopedAuthorization
            .ScopedSponsorship({
            sponsor: sponsor,
            user: user,
            policyId: unit.policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.01 ether,
            nonce: 1,
            expiry: block.timestamp + 30 days,
            entryPoint: ENTRYPOINT,
            paymaster: unit.paymaster
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(grant)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sponsorPk, digest);

        cfg = _cfg();
        cfg.registry = unit.registry;
        cfg.scopedAuthorization = unit.scopedAuthorization;
        cfg.defender = unit.defender;
        cfg.paymaster = unit.paymaster;
        cfg.reservation = unit.reservation;
        cfg.grantMaxCost = 0.01 ether;
        cfg.grantNonce = 1;
        cfg.grantExpiry = block.timestamp + 30 days;
        cfg.grantSignature = abi.encodePacked(r, s, v);
        DeployFullStackUnit.FullStackUnit memory done = procedure.deployFullStack(cfg);

        assertTrue(done.grantRegistered, "grant registered");
        assertEq(done.policyId, unit.policyId, "same policy, no second create");
        assertTrue(GasPassPaymaster(payable(done.paymaster)).isLive());
        assertEq(GasPassPaymaster(payable(done.paymaster)).getDeposit(), FUNDING);

        GasPassRegistry registry = GasPassRegistry(done.registry);
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory inSel = new bytes4[](1);
        inSel[0] = MockTarget.foo.selector;
        (bool inScope,) = registry.getAuthorizationForCalls(done.policyId, user, targets, inSel);
        assertTrue(inScope, "in-scope grant authorizes");
        bytes4[] memory outSel = new bytes4[](1);
        outSel[0] = MockTarget.bar.selector;
        (bool outScope,) = registry.getAuthorizationForCalls(done.policyId, user, targets, outSel);
        assertFalse(outScope, "out-of-scope selector denied");
    }

    // ---- Predicted addresses ----

    function test_predictAddresses_matchesCreateDerivation() public {
        address operator = makeAddr("operator");
        uint256[6] memory starts = [uint256(0), 1, 126, 127, 254, 100_000];
        for (uint256 i = 0; i < starts.length; i++) {
            uint256 n = starts[i];
            (address reg, address sa, address def, address pm, address res) =
                procedure.predictAddresses(operator, n);
            assertEq(reg, vm.computeCreateAddress(operator, n + 1), "registry offset");
            assertEq(sa, vm.computeCreateAddress(operator, n + 2), "SA offset");
            assertEq(def, vm.computeCreateAddress(operator, n + 4), "defender offset");
            assertEq(pm, vm.computeCreateAddress(operator, n + 5), "paymaster offset");
            assertEq(res, vm.computeCreateAddress(operator, n + 6), "reservation offset");
        }
    }

    function test_predictedOccupied_stopsBeforeDeploy() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.expectedRegistry = ENTRYPOINT; // carries code
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployFullStackUnit.PredictedAddressOccupied.selector, "registry", ENTRYPOINT
            )
        );
        procedure.deployFullStack(cfg);
    }

    function test_predictionMismatch_stops() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.expectedRegistry = makeAddr("wrongPrediction"); // empty but wrong
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployFullStackUnit.PredictionMismatch.selector,
                "registry",
                cfg.expectedRegistry,
                vm.computeCreateAddress(address(procedure), vm.getNonce(address(procedure)))
            )
        );
        procedure.deployFullStack(cfg);
    }

    // ---- Stop conditions ----

    function test_streamsOn_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.streamsEnabled = true;
        vm.expectRevert(DeployFullStackUnit.StreamsMustBeOff.selector);
        procedure.deployFullStack(cfg);
    }

    function test_missingIdentities_revert() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.sponsor = address(0);
        vm.expectRevert(
            abi.encodeWithSelector(DeployFullStackUnit.MissingIdentity.selector, "sponsor")
        );
        procedure.deployFullStack(cfg);

        cfg = _cfg();
        cfg.user = address(0);
        vm.expectRevert(
            abi.encodeWithSelector(DeployFullStackUnit.MissingIdentity.selector, "user")
        );
        procedure.deployFullStack(cfg);

        cfg = _cfg();
        cfg.reserver = address(0);
        vm.expectRevert(
            abi.encodeWithSelector(DeployFullStackUnit.MissingIdentity.selector, "reserver")
        );
        procedure.deployFullStack(cfg);
    }

    function test_emptyAllowlist_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.allowedTargets = new address[](0);
        cfg.allowedSelectors = new bytes4[](0);
        vm.expectRevert(DeployFullStackUnit.EmptyAllowlist.selector);
        procedure.deployFullStack(cfg);
    }

    function test_fundingAboveCap_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.fundingAmount = 0.14 ether; // cap is 0.13
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployFullStackUnit.FundingExceedsOutlayCap.selector, 0.14 ether, 0.13 ether
            )
        );
        procedure.deployFullStack(cfg);
    }

    function test_fundingWithoutCap_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.outlayCap = 0;
        vm.expectRevert(DeployFullStackUnit.OutlayCapUnset.selector);
        procedure.deployFullStack(cfg);
    }

    function test_adminNotOperator_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.admin = makeAddr("otherAdmin");
        // Fresh registry admin is the deploying operator; a different
        // declared admin fails the wiring read-back and stops.
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployFullStackUnit.WiringMismatch.selector,
                "operator is not registry admin"
            )
        );
        procedure.deployFullStack(cfg);
    }

    function test_grantWithoutFunding_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.fundingAmount = 0;
        cfg.grantSignature = hex"1234";
        vm.expectRevert(DeployFullStackUnit.GrantRequiresFunding.selector);
        procedure.deployFullStack(cfg);
    }

    function test_partialReuse_reverts() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.paymaster = address(target); // only one of five set
        vm.expectRevert(DeployFullStackUnit.PartialUnitReuse.selector);
        procedure.deployFullStack(cfg);
    }

    function test_reuseSaPointerMismatch_stops() public {
        DeployFullStackUnit.FullStackConfig memory cfg = _cfg();
        cfg.fundingAmount = 0;
        cfg.outlayCap = 0;
        DeployFullStackUnit.FullStackUnit memory unit = procedure.deployFullStack(cfg);
        // Tamper: registry admin (the procedure) unwires the SA.
        vm.prank(address(procedure));
        GasPassRegistry(unit.registry).setScopedAuthorization(address(0));

        cfg = _cfg();
        cfg.registry = unit.registry;
        cfg.scopedAuthorization = unit.scopedAuthorization;
        cfg.defender = unit.defender;
        cfg.paymaster = unit.paymaster;
        cfg.reservation = unit.reservation;
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployFullStackUnit.WiringMismatch.selector,
                "reuse registry.scopedAuthorization"
            )
        );
        procedure.deployFullStack(cfg);
    }
}
