// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Phase 8.5.10 — Sergeant 3 regression tests.
//
// Item 8 (CH-45): direct unit tests of the postOp `debitStream`
//   codeless-controller guard (`StreamControllerNotConfigured`,
//   `GasPassPaymasterLib.sol:608-615`). Phase 8.5.9 deleted the
//   `controllerRemoved` test as "unimplementable by construction"
//   (the Change 8 freeze makes removal via the setter impossible),
//   which left the guard itself unexercised by any test in the
//   718-suite. These tests drive the guard WITHOUT the setter path:
//   a harness contract calls the library-internal `debitStream`
//   directly (internal library functions inline into the caller),
//   so the guard is pinned even though no funded flow can reach it.
// Item 9 (CHG-13): port of Gate D Sergeant 2's
//   `test_GD_CHG13_freezeSplitReachable` (+ boundary control) into
//   the repo suite — the first execution of the allowlist
//   freeze-split path in the repo suite.
// Item 12 (CH-29 tightening residual): acceptance test pinning the
//   ACCEPTED behaviour — nonzero -> 1-wei tightening while live
//   succeeds (admin-only, availability effect, same acceptance
//   class as CH-30/CH-33 by design). See the Phase 8.5.10 fix-report
//   section (Sergeant 3) and the 8.5.10 ledger update; if this
//   behaviour is ever gated, this test must be updated deliberately.

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Harness exposing the library-internal `debitStream` as an
///         external call, so the postOp settlement guard can be
///         exercised directly without the (frozen) setter path.
/// @dev `GasPassPaymasterLib.debitStream` is `internal`: calling it
///      here inlines the library code into this contract, exactly as
///      the paymaster's postOp does via DELEGATECALL — same guard,
///      same revert, no setter involved.
contract DebitStreamHarness {
    function debitStream(address controller, bytes32 streamId, uint256 settledCost, uint256 actualGasCost)
        external
        returns (uint256)
    {
        return GasPassPaymasterLib.debitStream(controller, streamId, settledCost, actualGasCost);
    }
}

contract Phase8510Sergeant3Test is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    DebitStreamHarness internal debitHarness;
    MockTarget internal target;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal account = makeAddr("account");

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        debitHarness = new DebitStreamHarness();
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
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

    function _createActivePolicy(address who) internal returns (bytes32 policyId) {
        SponsorshipPolicy memory p = _defaultPolicy();
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
    }

    function _freshUnitUnfundedDraft(address who, bool res)
        internal
        returns (GasPassPaymaster pmB, SelfDefendingController defB, bytes32 idB)
    {
        defB = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(stream), address(this), guardian, 900
        );
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pmB);
        p.requiresReservation = res;
        idB = registry.createPolicy(p);
        assertEq(idB, defB.policyId(), "fresh-unit defender bound to the created policy");
        registry.authorizeUser(idB, who, 0);
    }

    // ============ Item 8 (CH-45): debitStream controller guard ============

    /// @notice CH-45: the postOp guard reverts `StreamControllerNotConfigured`
    ///         when the controller is the zero address, exercised directly
    ///         through the harness — no setter path involved.
    function test_8510_CH45_debitStreamZeroControllerReverts() public {
        bytes32 streamId = keccak256("8510-ch45-stream");
        vm.expectRevert(GasPassPaymasterLib.StreamControllerNotConfigured.selector);
        debitHarness.debitStream(address(0), streamId, 0.001 ether, 100_000);
    }

    /// @notice CH-45: the same guard reverts for a codeless (EOA)
    ///         controller — the guard keys on `code.length == 0`, not
    ///         on the zero address alone.
    function test_8510_CH45_debitStreamCodelessControllerReverts() public {
        address eoaController = makeAddr("eoa-controller");
        assertEq(eoaController.code.length, 0, "EOA has no code");
        bytes32 streamId = keccak256("8510-ch45-stream");
        vm.expectRevert(GasPassPaymasterLib.StreamControllerNotConfigured.selector);
        debitHarness.debitStream(eoaController, streamId, 0.001 ether, 100_000);
    }

    /// @notice CH-45 control: `streamId == 0` returns 0 before the
    ///         guard is reached, so the two revert tests above prove
    ///         the guard fires — not that the harness is broken.
    function test_8510_CH45_debitStreamZeroStreamIdReturnsZero() public {
        uint256 portion = debitHarness.debitStream(address(0), bytes32(0), 0.001 ether, 100_000);
        assertEq(portion, 0, "no stream, no debit");
    }

    /// @notice CH-45 control: a REAL controller with an unknown stream
    ///         reaches the quota check and reverts `StreamNotFound` —
    ///         the harness is live-wired to the controller, so the
    ///         codeless-controller reverts above are the guard doing
    ///         its job, not a harness wiring failure.
    function test_8510_CH45_debitStreamUnknownStreamRevertsNotFound() public {
        bytes32 unknownStream = keccak256("8510-ch45-unknown-stream");
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymasterLib.StreamNotFound.selector, unknownStream)
        );
        debitHarness.debitStream(address(stream), unknownStream, 0.001 ether, 100_000);
    }

    /// @notice CH-45 positive control: a real stream debits through the
    ///         harness end to end. The policy's paymaster IS the harness
    ///         (a registry policy may name any nonzero paymaster), the
    ///         harness is authorised via `setSpender`, the stream is
    ///         checkpointed to 0.1 ether accrued, and a 0.05 ether
    ///         settled cost debits exactly 0.05 ether from the stream.
    function test_8510_CH45_debitStreamRealStreamDebits() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(debitHarness);
        bytes32 id = registry.createPolicy(p);
        stream.setSpender(address(debitHarness), true);
        bytes32 streamId = stream.createStream(
            id, account, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "100s accrued");

        uint256 portion = debitHarness.debitStream(address(stream), streamId, 0.05 ether, 100_000);
        assertEq(portion, 0.05 ether, "settled cost debited in full");
        assertEq(stream.getStream(streamId).spent, 0.05 ether, "stream spent updated");
        assertEq(stream.accruedQuota(streamId), 0.05 ether, "remainder still accrued");
    }

    // ============ Item 9 (CHG-13): allowlist freeze-split, ported ============
    // Ported from Gate D Sergeant 2's disposable harness
    // (`test_GD_CHG13_freezeSplitReachable` +
    // `test_GD_CHG13_unfundedReallowOkForeignWrongBound_Control`,
    // /tmp/gate-d-s2/work/tests/regression/GateD_S2.t.sol) into the
    // repo suite. First execution of this path in the repo suite;
    // CHG-13 moves CONDITIONAL -> PROVEN on this evidence.

    /// @notice CHG-13 branch IS reachable: a funded unit's allowlist
    ///         can be cut off (disallow succeeds) but NOT re-enabled —
    ///         re-enabling the already-bound policy while funded reverts
    ///         PolicyAllowlistFrozenWhileFunded.
    function test_8510_CHG13_freezeSplitReachable() public {
        bytes32 id = _createActivePolicy(account);
        assertEq(paymaster.getDeposit(), 10 ether, "funded");
        paymaster.setPolicyAllowed(id, false); // cutoff: one-way while funded
        assertFalse(paymaster.allowedPolicies(id), "cut off");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PolicyAllowlistFrozenWhileFunded.selector, id, 10 ether
            )
        );
        paymaster.setPolicyAllowed(id, true); // re-enable: frozen
    }

    /// @notice CHG-13 boundary: with NO deposit the same disallow /
    ///         re-allow round-trips fine (not frozen); and a FOREIGN policy
    ///         hits WrongPaymasterBound BEFORE the freeze check (ordering).
    function test_8510_CHG13_unfundedReallowOkForeignWrongBound_Control() public {
        (GasPassPaymaster pmB,, bytes32 idB) = _freshUnitUnfundedDraft(account, false);
        // Bind B (deposit 0): activate + allowlist.
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
        assertEq(pmB.getDeposit(), 0, "unfunded");
        pmB.setPolicyAllowed(idB, false);
        pmB.setPolicyAllowed(idB, true); // succeeds: not frozen while unfunded
        assertTrue(pmB.allowedPolicies(idB), "re-allowed while unfunded");

        // Foreign policy on the funded main paymaster: WrongPaymasterBound,
        // not the freeze error (ordering: binding check precedes freeze).
        bytes32 idA = _createActivePolicy(account);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector, idB, address(paymaster), address(pmB)
            )
        );
        paymaster.setPolicyAllowed(idB, true);
        assertEq(paymaster.boundPolicyId(), idA, "binding unchanged");
    }

    // ============ Item 12 (CH-29 tightening residual): ACCEPTED ============
    // Acceptance pinned by this test (see the 8.5.10 fix-report section
    // and ledger update): nonzero -> 1-wei / 1-second tightening while
    // the policy is ACTIVE succeeds. Admin-only, availability effect
    // only, same acceptance class as CH-30 / CH-33 by design. Gating
    // every reduction would block legitimate cap tuning with no
    // principled threshold (any reduction below the live spend rate
    // halts); the zero-removal guard (`CapRemovalWhilePolicyLive`)
    // already covers the unlimited case.

    /// @notice CH-29 residual, ACCEPTED: tightening all four defender
    ///         parameters to their minimum nonzero values while the
    ///         policy is ACTIVE succeeds — no gate, by design.
    function test_8510_CH29_tighteningWhileLiveAccepted() public {
        bytes32 id = _createActivePolicy(account);
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.ACTIVE), "policy live");

        defender.setGlobalSpendCap(1);
        assertEq(defender.globalSpendCap(), 1, "cap tightened to 1 wei");
        defender.setSpendRateThreshold(1);
        assertEq(defender.spendRateThreshold(), 1, "threshold tightened to 1 wei/s");
        defender.setSpendRateWindow(1);
        assertEq(defender.spendRateWindow(), 1, "window tightened to 1s");
        defender.setMaxAttemptsPerWindow(1);
        assertEq(defender.maxAttemptsPerWindow(), 1, "attempts tightened to 1");
    }
}
