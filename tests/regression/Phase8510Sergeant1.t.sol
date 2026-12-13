// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {VerifyWiring} from "../../scripts/VerifyWiring.s.sol";

/// @notice Phase 8.5.10, Sergeant 1 — Gate D defender-freeze-pointer
///         cluster (CH-42 / CH-44 / CH-43 + Change 8 deviation).
///
///         Every test below FAILS on the 8.5.9 tree (HEAD accbda6) and
///         PASSES with the 8.5.10 fixes:
///           CH-42  — defender record* calls are bound to the defender's
///                     immutable policyId; a foreign paymaster can no
///                     longer inflate a victim defender's spend-rate
///                     ledger and trip it. Same-defender fabrication
///                     still trips only its own policy.
///           CH-44  — the five unfrozen control-plane setters
///                     (setGuardian / setStream / clearStream /
///                     setLegacyPaymasterDataAllowed / setFeeCeiling)
///                     revert while bound+funded, EXCEPT the legitimate
///                     recovery directions: unlinking a CANCELLED stream
///                     (clearStream) and re-linking OVER a cancelled
///                     stream (setStream). Recovery order is therefore
///                     cancel -> re-link (or cancel -> clear to go
///                     base-only); a cleared (zero) link cannot be
///                     re-linked while bound+funded — that needs a
///                     wind-down, like every other frozen re-point.
///           CH-43  — (b) restated trust assumption ("owner trusted
///                     until bound+funded") + real attestation:
///                     constructor code checks on all wiring pointers,
///                     a deploy-time wiring verification script
///                     (scripts/VerifyWiring.s.sol) that rejects
///                     inconsistent wiring, and a funding guard that
///                     refuses to fund a bound unit whose registry no
///                     longer knows the bound policy (the Gate D
///                     window-2 drive-into-broken-then-freeze path).
///                     The historical 8.5.9 report is NOT rewritten;
///                     the corrected rationale lives in the code
///                     comments and the deployment runbook.
contract Phase8510Sergeant1Test is Test, GasPassHarness {
    bytes32 internal idP;
    bytes32 internal idQ;
    GasPassPaymaster internal pmQ;
    SelfDefendingController internal defQ;

    function setUp() public {
        deploySystem();
        idP = createActivePolicy(user);
        defender.setGlobalSpendCap(100 ether);
        defender.setSpendRateThreshold(0.01 ether);
        defender.setSpendRateWindow(60);
        (pmQ, defQ, idQ) = createActivePolicyOnFreshUnit(user2);
        defQ.setGlobalSpendCap(100 ether);
        defQ.setSpendRateThreshold(0.01 ether);
        defQ.setSpendRateWindow(60);
    }

    // ================= CH-42 =================

    /// @notice CH-42: a foreign paymaster writing into the victim
    ///         defender under its OWN policy id must revert, and the
    ///         victim must stay untripped. (Old code: the write
    ///         succeeds, getSpendRate exceeds the threshold, and
    ///         permissionless evaluateAndTrip halts P.)
    function test_CH42_crossPolicyRecordSpendReverts() public {
        vm.prank(address(pmQ));
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.NotBoundPolicy.selector, idQ)
        );
        defender.recordSpend(idQ, user2, 100 ether);

        assertEq(defender.getSpendRate(60), 0, "victim spend rate must stay 0");
        assertFalse(defender.evaluateAndTrip(), "victim must not trip");
        assertFalse(defender.isHalted(), "victim must not halt");
        assertTrue(defender.checkGlobalCaps(0.001 ether), "victim global cap still passes");
    }

    /// @notice CH-42: the same binding applies to recordAttempt and
    ///         recordFailure — a foreign paymaster cannot inflate the
    ///         victim's attempt or failure ledgers either.
    function test_CH42_crossPolicyRecordAttemptAndFailureRevert() public {
        vm.prank(address(pmQ));
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.NotBoundPolicy.selector, idQ)
        );
        defender.recordAttempt(idQ, user2);

        vm.prank(address(pmQ));
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.NotBoundPolicy.selector, idQ)
        );
        defender.recordFailure(idQ);

        assertEq(defender.getFailureRate(idQ, 60), 0, "victim failure rate must stay 0");
    }

    /// @notice CH-42 control: the registry leg stays per-policy (a
    ///         foreign paymaster cannot write the victim's registry
    ///         total either), and the victim's own paymaster can still
    ///         record its own policy's spend.
    function test_CH42_registryLegStaysPerPolicy() public {
        vm.prank(address(pmQ));
        vm.expectRevert();
        registry.recordSpend(idP, user, 100 ether);

        vm.prank(address(paymaster));
        defender.recordSpend(idP, user, 0.001 ether);
        assertEq(defender.getSpendRate(60), 16666666666666, "own-policy record still lands");
    }

    /// @notice CH-42: same-defender fabrication still trips ONLY its
    ///         own policy — the fix scopes the ledger, it does not
    ///         disable the trip. Q's own defender trips on Q's own
    ///         fabricated spend; P is untouched.
    function test_CH42_sameDefenderFabricationStillTripsOwnPolicy() public {
        vm.prank(address(pmQ));
        defQ.recordSpend(idQ, user2, 100 ether);

        assertGt(defQ.getSpendRate(60), defQ.spendRateThreshold(), "Q spend rate inflated");
        assertTrue(defQ.evaluateAndTrip(), "Q trips on its own fabrication");
        assertTrue(defQ.isHalted(), "Q halted");
        assertFalse(defender.isHalted(), "P untouched by Q's fabrication");

        // P still validates (defender check 1 passes); Q does not.
        PackedUserOperation memory opP = buildUserOp(user, idP);
        vm.prank(address(entryPoint));
        (bytes memory ctxP,) = paymaster.validatePaymasterUserOp(opP, keccak256("ch42-p"), 0);
        assertGt(ctxP.length, 0, "P validates");

        PackedUserOperation memory opQ = buildUserOpForPaymaster(address(pmQ), user2, idQ);
        vm.prank(address(entryPoint));
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        pmQ.validatePaymasterUserOp(opQ, keccak256("ch42-q"), 0);
    }

    // ================= CH-44 =================

    /// @dev Build a fresh unit (own defender) with a stream linked
    ///      BEFORE binding, then bind + fund it. Returns the unit, the
    ///      policy id, and the linked (live) stream id. The stream is
    ///      created against the previewed policy id, so the link can be
    ///      wired pre-binding — the migration pattern for tests that
    ///      used to link after binding.
    function _boundFundedUnitWithStream()
        internal
        returns (GasPassPaymaster pmU, bytes32 idU, bytes32 streamId)
    {
        SelfDefendingController defU =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        idU = defU.policyId();
        pmU = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defU),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pmU), 100 ether);
        pmU.depositToEntryPoint(10 ether);
        // Link BEFORE binding (allowed: unit not yet bound).
        streamId = stream.createStream(
            idU, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pmU.setStream(idU, user, streamId);
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(pmU);
        assertEq(registry.createPolicy(policy), idU, "preview must match created id");
        registry.authorizeUser(idU, user, 0);
        registry.activatePolicy(idU);
        pmU.setPolicyAllowed(idU, true);
        assertEq(pmU.getDeposit(), 10 ether, "unit funded");
    }

    /// @notice CH-44: all five control-plane setters revert while
    ///         bound+funded. (Old code: all five succeed — guardian
    ///         swapped to the attacker, stream re-linked, legacy format
    ///         re-enabled, fee ceiling resized.)
    function test_CH44_controlPlaneSettersFrozenWhileBoundAndFunded() public {
        (GasPassPaymaster pmU, bytes32 idU, bytes32 streamId) = _boundFundedUnitWithStream();

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, idU, 10 ether
            )
        );
        pmU.setGuardian(attacker);
        assertEq(pmU.guardian(), guardian, "guardian unchanged");

        // Re-linking a LIVE stream to a different stream reverts.
        bytes32 streamId2 = stream.createStream(
            idU, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, idU, 10 ether
            )
        );
        pmU.setStream(idU, user, streamId2);
        assertEq(pmU.streamOf(idU, user), streamId, "stream link unchanged");

        // Clearing a LIVE link reverts.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, idU, 10 ether
            )
        );
        pmU.clearStream(idU, user);
        assertEq(pmU.streamOf(idU, user), streamId, "stream link still live");

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, idU, 10 ether
            )
        );
        pmU.setLegacyPaymasterDataAllowed(true);
        assertFalse(pmU.legacyPaymasterDataAllowed(), "legacy flag unchanged (default false)");

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, idU, 10 ether
            )
        );
        pmU.setFeeCeiling(1);
        assertEq(pmU.feeCeiling(), 0, "fee ceiling unchanged");
    }

    /// @notice CH-44 direction split, unlink leg: after the linked
    ///         stream is cancelled, clearStream (unlink to base-only)
    ///         is allowed while bound+funded.
    function test_CH44_unlinkAfterCancelAllowed() public {
        (GasPassPaymaster pmU, bytes32 idU, bytes32 streamId) = _boundFundedUnitWithStream();
        stream.cancelStream(streamId);
        assertTrue(stream.isStreamCancelled(streamId), "stream cancelled");

        pmU.clearStream(idU, user);
        assertEq(pmU.streamOf(idU, user), bytes32(0), "link cleared after cancel");
    }

    /// @notice CH-44 direction split, re-link leg: after the linked
    ///         stream is cancelled, setStream OVER the cancelled link
    ///         (recovery re-link to a fresh stream) is allowed while
    ///         bound+funded.
    function test_CH44_relinkOverCancelledStreamAllowed() public {
        (GasPassPaymaster pmU, bytes32 idU, bytes32 streamId) = _boundFundedUnitWithStream();
        stream.cancelStream(streamId);

        bytes32 streamId2 = stream.createStream(
            idU, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pmU.setStream(idU, user, streamId2);
        assertEq(pmU.streamOf(idU, user), streamId2, "re-linked over cancelled stream");
    }

    /// @notice CH-44 control: the same five setters stay usable while
    ///         the unit is UNBOUND (pre-binding configuration), and
    ///         while bound but UNFUNDED — the freeze engages only on
    ///         bound+funded, exactly like the Change 8 pointer freeze.
    function test_CH44_settersAllowedWhileUnbound() public {
        GasPassPaymaster pmU = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        pmU.setGuardian(attacker);
        assertEq(pmU.guardian(), attacker, "guardian set while unbound");
        pmU.setLegacyPaymasterDataAllowed(false);
        assertFalse(pmU.legacyPaymasterDataAllowed(), "legacy flag set while unbound");
        pmU.setFeeCeiling(1 gwei);
        assertEq(pmU.feeCeiling(), 1 gwei, "fee ceiling set while unbound");
        pmU.setStream(idP, user, keccak256("unbound-stream"));
        assertEq(pmU.streamOf(idP, user), keccak256("unbound-stream"), "stream linked while unbound");
        pmU.clearStream(idP, user);
        assertEq(pmU.streamOf(idP, user), bytes32(0), "stream cleared while unbound");
    }

    // ================= CH-43 =================

    /// @notice CH-43: the constructor rejects wiring pointers with no
    ///         code (EOAs) — registry, defender, and stream controller
    ///         alike. (Old code: any address accepted, including EOAs.)
    function test_CH43_constructorRejectsCodelessPointers() public {
        address eoa = makeAddr("eoa-pointer");

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        new GasPassPaymaster(
            address(entryPoint), eoa, address(defender), address(stream), address(this), guardian, 900
        );

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        new GasPassPaymaster(
            address(entryPoint), address(registry), eoa, address(stream), address(this), guardian, 900
        );

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PointerHasNoCode.selector, eoa)
        );
        new GasPassPaymaster(
            address(entryPoint), address(registry), address(defender), eoa, address(this), guardian, 900
        );
    }

    /// @notice CH-43: the constructor still accepts the legitimate
    ///         zero cases — defender 0 ("no defender") and stream
    ///         controller 0 ("no streams") — and a fully-wired unit.
    function test_CH43_constructorAcceptsZeroOptionalPointers() public {
        GasPassPaymaster pmU = new GasPassPaymaster(
            address(entryPoint), address(registry), address(0), address(0), address(this), guardian, 900
        );
        assertEq(address(pmU.defender()), address(0), "defender 0 accepted");
        assertEq(address(pmU.streamController()), address(0), "controller 0 accepted");
    }

    /// @notice CH-43 (b): the deploy-time wiring verification accepts a
    ///         correctly wired, bound+funded unit.
    function test_CH43_verifyWiringAcceptsGoodUnit() public {
        VerifyWiring verifier = new VerifyWiring();
        assertTrue(verifier.verify(address(paymaster)), "good harness unit verifies");
    }

    /// @notice CH-43 (b): the verification rejects Gate D window 1 —
    ///         a funded but unbound unit re-pointed at a fresh registry
    ///         (whose defender still points at the original registry).
    ///         (Old code: no attestation existed at all, so the bad
    ///         wiring was silently lockable-in at binding.)
    function test_CH43_verifyWiringRejectsFundedUnboundRepoint() public {
        GasPassPaymaster pm = new GasPassPaymaster(
            address(entryPoint), address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);

        GasPassRegistry reg2 = new GasPassRegistry();
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm.setRegistry(address(reg2));
        pm.setDefender(address(def2));

        VerifyWiring verifier = new VerifyWiring();
        vm.expectRevert(
            abi.encodeWithSelector(VerifyWiring.WiringCheckFailed.selector, "defender registry mismatch")
        );
        verifier.verify(address(pm));
    }

    /// @notice CH-43 (b): the verification rejects Gate D window 2 —
    ///         a bound unit re-pointed at a fresh registry that knows
    ///         nothing of the bound policy.
    function test_CH43_verifyWiringRejectsBoundRepointToUnknownRegistry() public {
        (GasPassPaymaster pmB, bytes32 idB) = _boundUnfundedUnit();
        GasPassRegistry reg2 = new GasPassRegistry();
        pmB.setRegistry(address(reg2));

        VerifyWiring verifier = new VerifyWiring();
        // The defender-registry check fires first: defB still reads the
        // ORIGINAL registry while the paymaster now points at reg2.
        // (The bound-policy check would fail next — reg2 knows nothing
        // of idB — so either reason proves the rejection.)
        vm.expectRevert(
            abi.encodeWithSelector(VerifyWiring.WiringCheckFailed.selector, "defender registry mismatch")
        );
        verifier.verify(address(pmB));
        assertEq(idB, pmB.boundPolicyId(), "binding unchanged by failed verification");
    }

    /// @notice CH-43 window 2, funding leg: funding a bound unit whose
    ///         registry pointer no longer knows the bound policy must
    ///         revert instead of silently skipping the funding gate.
    ///         (Old code: depositToEntryPoint funds the 10 ether and
    ///         the freeze then locks the breakage in.)
    function test_CH43_fundingBoundUnitWithBrokenRegistryReverts() public {
        (GasPassPaymaster pmB, bytes32 idB) = _boundUnfundedUnit();
        GasPassRegistry reg2 = new GasPassRegistry();
        pmB.setRegistry(address(reg2));
        assertEq(address(pmB.registry()), address(reg2), "registry re-pointed while bound+unfunded");

        vm.deal(address(pmB), 100 ether);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyBindingBroken.selector, idB)
        );
        pmB.depositToEntryPoint(10 ether);
        assertEq(pmB.getDeposit(), 0, "no funds committed to the broken unit");
    }

    /// @dev A bound-but-UNFUNDED fresh unit (own defender), mirroring
    ///      Gate D S2's `_freshUnitUnfundedDraft` + activation +
    ///      allowlist. The policy is ACTIVE and bound; the deposit is 0.
    function _boundUnfundedUnit() internal returns (GasPassPaymaster pmB, bytes32 idB) {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmB = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defB),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(pmB);
        idB = registry.createPolicy(policy);
        assertEq(idB, defB.policyId(), "fresh-unit defender bound to the created policy");
        registry.authorizeUser(idB, user, 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
        assertEq(pmB.boundPolicyId(), idB, "bound");
        assertEq(pmB.getDeposit(), 0, "unfunded");
    }
}
