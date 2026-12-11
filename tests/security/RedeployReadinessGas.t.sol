// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @title RedeployReadinessGas — offline rehearsal + gas measurement of
///        the FULL-STACK redeploy sequence (current HEAD contracts:
///        ScopedAuthorization per-op scope + S1-02/03/04) as one
///        production-topology unit: lib + registry + SA + defender +
///        paymaster + reservation, streams OFF (stream = address(0),
///        R-23 stays OPEN), requiresReservation = true.
/// @notice This is the exact transaction sequence costed in
///         docs/submission/FULL_STACK_REDEPLOY_PLAN.md. It deploys
///         NOTHING live: the real EntryPoint v0.7.0 runtime is etched
///         locally (pinned fixture, same as the R-23 rig) and every
///         step's gas is measured with gasleft() deltas. A live tx
///         additionally pays the 21,000 intrinsic + calldata, which
///         the plan adds per transaction. The lib is deployed with
///         vm.deployCode (CREATE); live it was CREATE2 via the
///         deterministic deployer — same code-deposit cost class,
///         calibrated against the proof unit's actual 5,090,912 gas.
/// @dev Assertions pin: every runtime under the EIP-170 limit with
///      margin, the wired unit isLive with the funding deposit, the
///      scoped grant is the user's ONLY authorization source, and the
///      measured total stays under the plan's ceiling so a future
///      bytecode growth that breaks the costed plan fails here first.
contract RedeployReadinessGasTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    uint256 internal constant EIP170 = 24_576;
    uint256 internal constant FUNDING = 0.1 ether;
    /// @dev Plan ceiling for the measured (ex-intrinsic) total. The
    ///      proof unit's 12 txs measured 17,411,819 in fork dry-run
    ///      and used 17,411,603 live; this full stack adds defender +
    ///      reservation + SA/registry growth + defender configuration.
    uint256 internal constant MEASURED_CEILING = 26_000_000;

    GasPassRegistry internal registry;
    ScopedAuthorization internal auth;
    SelfDefendingController internal defender;
    GasPassPaymaster internal paymaster;
    SponsorshipReservation internal reservation;
    MockTarget internal target;
    address internal sponsor;
    uint256 internal sponsorPk;
    address internal user;
    bytes32 internal policyId;

    uint256 internal totalMeasured;
    uint256 internal stepCount;

    function _step(string memory label, uint256 gasBefore) internal {
        uint256 used = gasBefore - gasleft();
        totalMeasured += used;
        stepCount++;
        console.log(label, used);
    }

    function test_fullStackRedeploySequence_measuredAndLive() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "pinned EntryPoint fixture");
        vm.etch(ENTRYPOINT, epCode);

        (sponsor, sponsorPk) = makeAddrAndKey("redeploySponsor");
        user = makeAddr("redeployUser");
        target = new MockTarget();
        vm.deal(address(this), 10 ether);

        _deployCore();
        _createPolicyAndConfigure();
        _fundAndActivate();
        _registerGrant();
        _assertEndState();
    }

    function _deployCore() internal {
        uint256 g;

        // 1. GasPassPaymasterLib (live: CREATE2 deterministic deployer).
        g = gasleft();
        address lib = vm.deployCode("GasPassPaymasterLib.sol:GasPassPaymasterLib");
        _step("01 deploy lib", g);
        assertLt(lib.code.length, EIP170, "lib over EIP-170");

        // 2. GasPassRegistry (S1-03 merge logic included).
        g = gasleft();
        registry = new GasPassRegistry();
        _step("02 deploy registry", g);
        assertLt(address(registry).code.length, EIP170, "registry over EIP-170");

        // 3. ScopedAuthorization (S1-04 pre-revoke/cancelNonce included).
        g = gasleft();
        auth = new ScopedAuthorization(address(registry), ENTRYPOINT);
        _step("03 deploy scopedAuthorization", g);
        assertLt(address(auth).code.length, EIP170, "SA over EIP-170");

        // 4. Wire SA into registry (no deploy script does this today —
        //    see plan §2 gap G-1).
        g = gasleft();
        registry.setScopedAuthorization(address(auth));
        _step("04 registry.setScopedAuthorization", g);

        // 5. Defender bound to the previewed next policy id.
        g = gasleft();
        defender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        _step("05 deploy defender", g);
        assertLt(address(defender).code.length, EIP170, "defender over EIP-170");

        // 6. Paymaster (streams OFF: stream controller = address(0)).
        g = gasleft();
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(0), address(this), makeAddr("redeployGuardian"), 900
        );
        _step("06 deploy paymaster", g);
        assertLt(address(paymaster).code.length, EIP170, "paymaster over EIP-170");
        console.log("paymaster runtime bytes", address(paymaster).code.length);
        console.log("paymaster EIP-170 margin", EIP170 - address(paymaster).code.length);

        // 7. Reservation (S1-02 authorization gate included), stream 0.
        g = gasleft();
        reservation =
            new SponsorshipReservation(address(registry), address(0), address(paymaster), address(this));
        _step("07 deploy reservation", g);
        assertLt(address(reservation).code.length, EIP170, "reservation over EIP-170");

        // 8-9. Wire reservation + authorise the unit reserver.
        g = gasleft();
        paymaster.setReservation(address(reservation));
        _step("08 paymaster.setReservation", g);
        g = gasleft();
        reservation.setReserver(makeAddr("redeployReserver"), true);
        _step("09 reservation.setReserver", g);

    }

    function _createPolicyAndConfigure() internal {
        uint256 g;
        // 10. Policy: requiresReservation, narrow allowlist.
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.foo.selector;
        SponsorshipPolicy memory policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 0,
            maxVerificationGasLimit: 0,
            maxPreVerificationGas: 0,
            maxSpendPerTx: 0.01 ether,
            perUserCap: 0.05 ether,
            sponsorBudget: 1 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: true
        });
        g = gasleft();
        policyId = registry.createPolicy(policy);
        _step("10 registry.createPolicy", g);
        assertEq(defender.policyId(), policyId, "defender preview binding");

        // 11. Fee ceiling (5x the 1 gwei Atlantic base fee, as live).
        g = gasleft();
        paymaster.setFeeCeiling(5 gwei);
        _step("11 paymaster.setFeeCeiling", g);

        // 12-14. Defender configuration derived from the funding
        //        amount (funding gate FG-5), window first.
        g = gasleft();
        defender.setSpendRateWindow(3600);
        _step("12 defender.setSpendRateWindow", g);
        (, , , uint256 cap, uint256 threshold, ) = paymaster.fundingDerivation(policyId, FUNDING);
        g = gasleft();
        defender.setGlobalSpendCap(cap);
        _step("13 defender.setGlobalSpendCap", g);
        g = gasleft();
        defender.setSpendRateThreshold(threshold);
        _step("14 defender.setSpendRateThreshold", g);
        console.log("derived defender cap (wei)", cap);
        console.log("derived defender threshold (wei)", threshold);

        // 15. Allowlist the policy (binds the paymaster, freezes pointers).
        g = gasleft();
        paymaster.setPolicyAllowed(policyId, true);
        _step("15 paymaster.setPolicyAllowed", g);

    }

    function _fundAndActivate() internal {
        uint256 g;
        // 16. Transfer funding to the paymaster (plain value transfer).
        g = gasleft();
        (bool sent,) = address(paymaster).call{value: FUNDING}("");
        require(sent, "funding transfer failed");
        _step("16 transfer funding to paymaster", g);

        // 17. Funding gate + fundPolicy into the EntryPoint deposit.
        (bool gateOk, string memory reason) = paymaster.checkFundingGate(policyId, FUNDING);
        assertTrue(gateOk, reason);
        g = gasleft();
        paymaster.fundPolicy(policyId, FUNDING);
        _step("17 paymaster.fundPolicy", g);

        // 18. Activate.
        g = gasleft();
        registry.activatePolicy(policyId);
        _step("18 registry.activatePolicy", g);

    }

    function _registerGrant() internal {
        uint256 g;
        // 19. Register the scoped grant — the user's ONLY authorization
        //     source (no registry authorizeUser, which would OR-broaden).
        ScopedAuthorization.ScopedSponsorship memory grant = ScopedAuthorization.ScopedSponsorship({
            sponsor: sponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.01 ether,
            nonce: 1,
            expiry: block.timestamp + 30 days,
            entryPoint: ENTRYPOINT,
            paymaster: address(paymaster)
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(grant)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(sponsorPk, digest);
        g = gasleft();
        auth.registerAuthorization(grant, abi.encodePacked(r, s, v));
        _step("19 SA.registerAuthorization", g);

    }

    function _assertEndState() internal {
        // ---- End-state assertions (the plan's verification checklist) ----
        assertTrue(paymaster.isLive(), "unit must be live");
        assertEq(paymaster.getDeposit(), FUNDING, "deposit equals funding");
        assertEq(address(paymaster.defender()), address(defender), "defender wired");
        assertEq(address(paymaster.reservation()), address(reservation), "reservation wired");
        assertEq(address(paymaster.streamController()), address(0), "streams OFF");
        assertEq(registry.scopedAuthorization(), address(auth), "SA wired");
        assertTrue(registry.isPolicyActive(policyId), "policy ACTIVE");
        assertEq(paymaster.boundPolicyId(), policyId, "bound policy");
        // Scoped-only authorization: in-scope yes, out-of-scope no.
        address[] memory inT = new address[](1);
        inT[0] = address(target);
        bytes4[] memory inS = new bytes4[](1);
        inS[0] = MockTarget.foo.selector;
        (bool inScope,) = registry.getAuthorizationForCalls(policyId, user, inT, inS);
        assertTrue(inScope, "in-scope grant must authorize");
        bytes4[] memory outS = new bytes4[](1);
        outS[0] = MockTarget.bar.selector;
        (bool outScope,) = registry.getAuthorizationForCalls(policyId, user, inT, outS);
        assertFalse(outScope, "out-of-scope selector must not authorize");

        console.log("TOTAL measured gas (ex-intrinsic/calldata)", totalMeasured);
        console.log("steps", stepCount);
        console.log("TOTAL + 21k intrinsic per step", totalMeasured + stepCount * 21_000);
        assertLt(totalMeasured, MEASURED_CEILING, "redeploy sequence over plan ceiling");
    }
}
