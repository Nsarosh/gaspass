// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {IEntryPointV07} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @title Phase 8.5.30 Task 1 — fleet migration gas measurement
/// @notice Measures the per-unit and per-user gas cost of migrating ONE
///         policy unit to a new (pinned) build: deploy defender +
///         controller + paymaster + reservation, create + authorize +
///         activate a policy, create + link a stream, fund, and retire
///         the old unit (withdraw-to-0 + revoke). Each step is its OWN
///         test so forge's per-test gas report isolates it; M0 is the
///         empty-test harness overhead, subtracted from every step.
///         INSTRUMENT NOTE (8.5.23 §12): `gasleft()` metering from the
///         test contract is UNRELIABLE in this environment, so no
///         in-test metering is used — only forge's reported per-test
///         gas minus the M0 baseline. All figures are forge-local
///         (chain 31337); live Atlantic gas may differ by init-code
///         and gas-price conditions — the PHRS column assumes 1 gwei
///         (the prior phases' convention) and is labelled DERIVED.
///         The lib deployment is one-time per fleet (not per unit)
///         and cannot be `new`-ed in a test (libraries have no
///         constructor call); its cost is DERIVED from the build
///         artifact in the report, not measured here.
contract Phase8530MigrationTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassPaymaster internal paymaster;
    SponsorshipReservation internal reservation;
    GasPassNFT internal nft;
    MockTarget internal target;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal user = makeAddr("mig-user");
    bytes32 internal policyId;
    bytes32 internal streamId;
    // Pre-staged in setUp (setUp gas is excluded from forge's
    // per-test gas report) so each M-test measures ONE operation:
    bytes32 internal draftPolicyId; // DRAFT, for M7 (activate only)
    bytes32 internal streamId2; // stream for 0x1234, for M9a (link only)
    GasPassPaymaster internal pmNew2; // second unfunded paymaster,
    // for M5 (one policy per paymaster — F-U7-3)
    GasPassPaymaster internal pmNew; // unfunded, unbound (setStream
    // is CH-44-frozen while funded — the new unit links streams in
    // its unfund window, before funding)
    GasStreamController internal stream2; // second controller, for M9b

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        reservation =
            new SponsorshipReservation(address(registry), address(stream), address(paymaster), address(this));
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));
        vm.deal(address(paymaster), 100 ether);
        // Old (live) unit: active policy, funded, one stream linked.
        policyId = _createActivePolicy(user);
        streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
        paymaster.setPolicyAllowed(policyId, true);
        paymaster.depositToEntryPoint(10 ether);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        // Pre-stage one-operation fixtures (see the state-var note).
        // NOTE (F-U7-3): `createPolicy` reverts `PaymasterAlreadyBound`
        // for a SECOND policy naming an already-bound paymaster — so
        // the draft policy (M7) and M5's policy name pmNew (unbound),
        // never the fixture paymaster.
        pmNew = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        pmNew2 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        SponsorshipPolicy memory draft = _defaultPolicy();
        draft.paymaster = address(pmNew);
        draftPolicyId = registry.createPolicy(draft);
        streamId2 = stream.createStream(
            policyId, address(0x1234), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        stream2 = new GasStreamController(address(this), address(registry));
    }

    function _defaultPolicy() internal view returns (SponsorshipPolicy memory policy) {
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 500_000,
            maxVerificationGasLimit: 500_000,
            maxPreVerificationGas: 500_000,
            maxSpendPerTx: 1 ether,
            perUserCap: 10 ether,
            sponsorBudget: 100 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: false
        });
    }

    function _createActivePolicy(address who) internal returns (bytes32 id) {
        SponsorshipPolicy memory p = _defaultPolicy();
        id = registry.createPolicy(p);
        registry.authorizeUser(id, who, 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);
    }

    // M0: harness overhead baseline (empty test).
    function test_M0_emptyBaseline() public pure {}

    // M1: deploy a defender (previewed to the NEXT policy id).
    function test_M1_deployDefender() public {
        new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    // M2: deploy a controller.
    function test_M2_deployController() public {
        new GasStreamController(address(this), address(registry));
    }

    // M3: deploy a paymaster (against the fixture defender/controller).
    function test_M3_deployPaymaster() public {
        new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
    }

    // M4: deploy a reservation.
    function test_M4_deployReservation() public {
        new SponsorshipReservation(address(registry), address(stream), address(paymaster), address(this));
    }

    // M5: create a policy (names pmNew2 — F-U7-3 forbids a second
    // policy naming any already-named paymaster: the fixture
    // paymaster is bound to policyId, pmNew is named by the draft).
    function test_M5_createPolicy() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pmNew2);
        registry.createPolicy(p);
    }

    // M6: authorize one user on the fixture policy.
    function test_M6_authorizeUser() public {
        registry.authorizeUser(policyId, address(0x1234), 0);
    }

    // M7: activate a policy (pre-created DRAFT in setUp).
    function test_M7_activatePolicy() public {
        registry.activatePolicy(draftPolicyId);
    }

    // M8: create a stream (1 user, fixture controller).
    function test_M8_createStream() public {
        stream.createStream(
            policyId, address(0x1234), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
    }

    // M9a: link a stream to a user (setStream only; stream
    // pre-created in setUp; runs on the UNFUNDED pmNew — CH-44
    // freezes setStream while funded).
    function test_M9a_setStream() public {
        pmNew.setStream(policyId, address(0x1234), streamId2);
    }

    // M9b: authorize the paymaster as a spender (fresh controller
    // pre-deployed in setUp; setSpender only).
    function test_M9b_setSpender() public {
        stream2.setSpender(address(paymaster), true);
    }

    // M10: fund the new unit (deposit 10 ether to the EntryPoint).
    function test_M10_depositToEntryPoint() public {
        paymaster.depositToEntryPoint(1 ether);
    }

    // M11: retire the old unit — withdraw the FULL attributable
    // float. NOTE: withdrawing the whole 10-ether deposit reverts
    // `WithdrawalExceedsAttributableFloat(10 ether, ~9.959 ether)`:
    // the funding gate holds back H (D - R - H) for in-flight ops,
    // so withdraw-to-0 in one step is impossible while the holdback
    // applies. The test withdraws the full allowance and logs the
    // residual left behind (recoverability of the residual — after
    // the 900 s validity window lapses / policy revocation — is an
    // OPEN follow-up, not measured here).
    function test_M11_withdrawFromEntryPoint() public {
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 amount = allowLedger < allowLive ? allowLedger : allowLive;
        emit log_named_uint("M11 withdrawal allowance (wei)", amount);
        emit log_named_uint("M11 residual left behind (wei)", 10 ether - amount);
        paymaster.withdrawFromEntryPoint(amount);
    }

    // M12: retire the old policy — revoke it.
    function test_M12_revokePolicy() public {
        registry.revokePolicy(policyId);
    }
}
