// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockEntryPoint, MockTarget, MockForwardingRevertingRegistry} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";

/// @title Phase858Channels — channel matrix for the 8.5.8 S3 changes
/// @notice Each test asserts the CURRENT verdict for one channel from
///         the 8.5.6 inventory (CH-1–CH-41) against the 8.5.9 tree, in
///         the falsification-test style of 8.5.5: a PASS verdict is a
///         fix demonstrated by execution; an OPEN verdict is the gap
///         demonstrated by execution (not a paper claim). Tests that
///         assert OPEN exist so a future fix flips them — they are
///         named for the channel, not for the fix. Phase 8.5.9
///         (Sergeant 2) flipped CH-25/26/27/29/32/34/36 to CLOSED;
///         CH-28, CH-30, CH-33 remain OPEN (see the report).
///
///         Prefund note (S2 §7 two-sided check): the MockEntryPoint
///         never debits a prefund, so validation of a maxCost op
///         computes SHORT_obs = (E - D) - prefund with prefund =
///         maxCost; with WORST = 1,170,000 gwei = 0.00117 ether >
///         FUNDING_DELTA = 0.001 ether the check false-halts. Every
///         validating test therefore simulates the prefund first
///         (`entryPoint.charge(pm, WORST)`) and refunds it after
///         (`entryPoint.depositTo{value: WORST}(pm)`) — the same
///         pattern T-N1 uses around postOp.
contract Phase858ChannelsTest is GasPassHarness {
    bytes32 internal policyId;
    uint256 internal constant WORST = 1_170_000 gwei;
    bytes32 internal constant HASH_A = keccak256("channels-a");
    bytes32 internal constant HASH_B = keccak256("channels-b");

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        vm.deal(address(this), 100 ether);
        policyId = createActivePolicy(user);
    }

    /// @notice Fresh unit paymaster (owner = this test) for tests
    ///         that must create a second policy (F-U7-3 forbids two
    ///         policies on one paymaster). Funded with a 10 ether
    ///         deposit so the §7 two-sided check can pass under a
    ///         simulated prefund (an unfunded paymaster false-halts
    ///         every validation with UnaccountedSurplus).
    function _freshPaymaster() internal returns (GasPassPaymaster pm) {
        pm = new GasPassPaymaster(
            address(entryPoint), address(registry), address(freshDefender()), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
    }

    /// @notice Validate an op under `pm` with the prefund simulated
    ///         and refunded (validate-only; no postOp).
    function _validate(GasPassPaymaster pm, address sender, bytes32 id, bytes32 hash)
        internal
        returns (bytes memory context, uint256 validationData)
    {
        entryPoint.charge(address(pm), WORST);
        vm.prank(address(entryPoint));
        (context, validationData) = pm.validatePaymasterUserOp(
            buildUserOpForPaymaster(address(pm), sender, id), hash, WORST
        );
        entryPoint.depositTo{value: WORST}(address(pm));
    }

    /// @notice Validate under the harness paymaster (same prefund
    ///         discipline as `_validate`).
    function _validateHarness(address sender, bytes32 id, bytes32 hash)
        internal
        returns (bytes memory context, uint256 validationData)
    {
        entryPoint.charge(address(paymaster), WORST);
        (context, validationData) = validateAsEntryPointWithHash(buildUserOp(sender, id), WORST, hash);
        entryPoint.depositTo{value: WORST}(address(paymaster));
    }

    // ---- N5 / CH-34: global entitlement-token swap ----

    /// @notice N5 CLOSED for per-policy pointers + CH-34 (Phase
    ///         8.5.9): a policy with `entitlementToken` set validates
    ///         against THAT token — and the global pointer is now
    ///         ONE-TIME, so a swap ATTEMPT reverts and the global
    ///         cannot move at all. The per-policy pointer is untouched
    ///         by construction.
    function test_N5_perPolicyToken_survivesGlobalSwap() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));
        nft2.mintEntitlement(user, 1, 1);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.entitlementTokenId = 1;
        p.entitlementToken = address(nft2);
        bytes32 id2 = createActivePolicyFrom(p, user);
        pm2.setPolicyAllowed(id2, true);
        // Validates against nft2 before the swap.
        _validate(pm2, user, id2, HASH_A);
        // Phase 8.5.9 (CH-34): the global pointer is ONE-TIME — the
        // swap ATTEMPT reverts, so the global cannot move and the
        // per-policy pointer is untouched by construction.
        GasPassNFT nft3 = new GasPassNFT("https://example.invalid/3/{id}.json", address(this));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.EntitlementTokenAlreadySet.selector, address(nft), address(nft3)
            )
        );
        registry.setEntitlementToken(address(nft3));
        assertEq(address(registry.entitlementToken()), address(nft), "global pointer unchanged");
        // The per-policy policy still validates after the attempt.
        _validate(pm2, user, id2, HASH_B);
        assertEq(registry.getPolicy(id2).entitlementToken, address(nft2), "per-policy pointer kept");
    }

    /// @notice N5 CLOSED for legacy policies (Phase 8.5.9, CH-34): a
    ///         policy with `entitlementToken == address(0)` used to
    ///         follow the global pointer — swapping it to a contract
    ///         where the user holds nothing broke its entitlement
    ///         check. The swap is now impossible: the attempt reverts,
    ///         the global pointer stays put, and the legacy policy
    ///         keeps validating against the ORIGINAL token. (The only
    ///         way to move a legacy policy's token is now a per-policy
    ///         `updatePolicy` — a loosening, PAUSED first.)
    function test_N5_legacyPolicy_followsGlobalSwap() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        nft.mintEntitlement(user, 1, 1);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.entitlementTokenId = 1;
        p.entitlementToken = address(0); // legacy: use the global fallback
        bytes32 id2 = createActivePolicyFrom(p, user);
        pm2.setPolicyAllowed(id2, true);
        _validate(pm2, user, id2, HASH_A);
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.EntitlementTokenAlreadySet.selector, address(nft), address(nft2)
            )
        );
        registry.setEntitlementToken(address(nft2));
        assertEq(address(registry.entitlementToken()), address(nft), "global pointer unchanged");
        // The legacy policy still validates against the ORIGINAL
        // token after the attempt (no re-point, no breakage).
        _validate(pm2, user, id2, HASH_B);
    }

    /// @notice N5: changing `entitlementToken` is LOOSENING — an ACTIVE
    ///         policy cannot be re-pointed until PAUSED; after pausing
    ///         the change lands. (FG-7 does not block it: it is not a
    ///         cap removal. The 8.5.6 spec additionally requires D_p ==
    ///         0 for this change; the shipped rule is PAUSED-only —
    ///         flagged as a divergence in the S3 draft.)
    function test_N5_entitlementTokenChange_isLoosening() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.entitlementTokenId = 1;
        p.entitlementToken = address(nft);
        bytes32 id2 = createActivePolicyFrom(p, user);
        pm2.setPolicyAllowed(id2, true);
        SponsorshipPolicy memory upd = registry.getPolicy(id2);
        upd.entitlementToken = address(nft2);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.PolicyMustBePausedForLoosening.selector, id2)
        );
        registry.updatePolicy(id2, upd);
        registry.pausePolicy(id2);
        registry.updatePolicy(id2, upd);
        assertEq(registry.getPolicy(id2).entitlementToken, address(nft2), "pointer moved while PAUSED");
    }

    // ---- N6 / CH-30: NFT per-token pause ----

    /// @notice N6 semantics: pausing a token type blocks mints and
    ///         transfers for THAT type — it does NOT revoke existing
    ///         holders' entitlements. A holder still validates while
    ///         the type is paused (pause != revocation; revocation is
    ///         `burnEntitlement`).
    function test_N6_pauseIsNotRevocation_holderStillValidates() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        nft.mintEntitlement(user, 1, 1);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.entitlementTokenId = 1;
        bytes32 id2 = createActivePolicyFrom(p, user);
        pm2.setPolicyAllowed(id2, true);
        _validate(pm2, user, id2, HASH_A);
        nft.pauseToken(1);
        assertTrue(nft.tokenPaused(1));
        // The holder still validates: the entitlement check reads
        // balance + expiry, never the paused flag.
        _validate(pm2, user, id2, HASH_B);
        // But no new holder can be minted while paused.
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenTypePaused.selector, 1));
        nft.mintEntitlement(user2, 1, 1);
    }

    // ---- CH-26: policy -> paymaster re-binding ----

    /// @notice CH-26 CLOSED (Phase 8.5.9, Sergeant 2): a policy can
    ///         NO LONGER be re-pointed at a different paymaster —
    ///         `updatePolicy` reverts `PaymasterRepointForbidden`
    ///         on ANY paymaster change, PAUSED or not. The binding is
    ///         set once, at creation, and never moves. (Flipped from
    ///         the 8.5.8 OPEN test `...WhilePausedSucceeds`.)
    function test_CH26_paymasterRepointWhilePausedReverts() public {
        GasPassPaymaster attackerPm = _freshPaymaster();
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.paymaster = address(attackerPm);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterRepointForbidden.selector,
                policyId,
                address(paymaster),
                address(attackerPm)
            )
        );
        registry.updatePolicy(policyId, p);
        // The binding did not move, and the policy reactivates on the
        // ORIGINAL paymaster.
        assertEq(registry.getPolicy(policyId).paymaster, address(paymaster), "binding unchanged");
        registry.activatePolicy(policyId);
        // Bound once, forever: the OLD paymaster can never host another policy.
        assertEq(registry.paymasterPolicy(address(paymaster)), policyId, "old record kept");
    }

    // ---- CH-32 / CH-1 / CH-20: unbounded ledger writes ----

    /// @notice CH-32 CLOSED (Phase 8.5.9, M-A rewire, Sergeant 2):
    ///         a compromised policy paymaster can still fabricate a
    ///         100 ether `recordSpend` — but the blast radius is now
    ///         ONE policy. `checkGlobalCaps` reads the defender's own
    ///         bound policy's spend (`getPolicySpent(policyId)`), so
    ///         the inflated policy halts while a sibling policy on
    ///         its own unit keeps validating. The shared
    ///         `getTotalSpent()` is now monitoring-only. The same
    ///         isolation holds on the defender side: a fabricated
    ///         `defender.recordSpend` inflates only THAT defender's
    ///         total and trips only THAT defender's breaker.
    ///         (Flipped from the 8.5.8 OPEN test
    ///         `...HaltsEveryone`.)
    function test_CH32_recordSpendInflationHaltsOnlyItsOwnPolicy() public {
        // Unit B: a fresh unit with its OWN defender, bound to idB.
        (GasPassPaymaster pmB, SelfDefendingController defB, bytes32 idB) =
            createActivePolicyOnFreshUnit(user2);
        defender.setGlobalSpendCap(1 ether);
        defB.setGlobalSpendCap(1 ether);
        assertTrue(defender.checkGlobalCaps(1 wei), "A cap passes before inflation");
        assertTrue(defB.checkGlobalCaps(1 wei), "B cap passes before inflation");

        // Compromised A paymaster fabricates a 100 ether recordSpend.
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 100 ether);
        assertEq(registry.getPolicySpent(policyId), 100 ether, "A policy total inflated");
        assertEq(registry.getPolicySpent(idB), 0, "B policy total untouched");
        assertEq(registry.getTotalSpent(), 100 ether, "shared total still inflated (monitoring only)");
        assertFalse(defender.checkGlobalCaps(1 wei), "A halts (its own policy)");
        assertTrue(defB.checkGlobalCaps(1 wei), "B unaffected - M-A isolation");

        // Defender-side fabrication is likewise per-unit: inflate B's
        // defender record and trip ITS breaker only.
        vm.prank(address(pmB));
        defB.recordSpend(idB, user2, 100 ether);
        assertEq(defB.getTotalSpent(), 100 ether, "B defender total inflated");
        assertEq(defender.getTotalSpent(), 0, "A defender total untouched");
        defB.setSpendRateThreshold(1 ether);
        defB.setSpendRateWindow(60); // 100 ether / 60 s > 1 ether/s
        assertTrue(defB.evaluateAndTrip(), "B breaker trips on its own fabricated rate");
        assertTrue(defB.isHalted(), "B halted");
        assertFalse(defender.isHalted(), "A breaker untouched");
    }

    // ---- CH-12 / N13: paymaster native balance ----

    /// @notice CH-12 OPEN: a plain transfer lands in the paymaster's
    ///         native balance B_p and is invisible to every ledger —
    ///         the deposit D and the expected deposit E do not move.
    function test_CH12_plainTransferInvisibleToLedger() public {
        uint256 balanceBefore = address(paymaster).balance;
        (bool ok,) = address(paymaster).call{value: 1 ether}("");
        assertTrue(ok, "plain transfer accepted by receive()");
        assertEq(address(paymaster).balance, balanceBefore + 1 ether, "B_p grew");
        assertEq(paymaster.getDeposit(), 10 ether, "D unchanged");
        assertEq(paymaster.expectedDeposit(), 10 ether, "E unchanged");
        assertEq(paymaster.shortObserved(), 0, "SHORT_obs blind to B_p");
    }

    // ---- CH-27: reservation pointer re-points ----

    /// @notice CH-27 transfer half CLOSED (Phase 8.5.9, Sergeant 2):
    ///         the reservation's paymaster pointer is constructor-fixed
    ///         (`setPaymaster` deleted) — there is no re-point to make,
    ///         so a stranger can never gain `settle` authority over a
    ///         live reservation. The stored (deploy-time) paymaster
    ///         still settles, and the two-leg gate still admits the
    ///         policy's paymaster. (Flipped from the 8.5.8 OPEN test
    ///         `...RepointTransfersSettle`. The shared-deployment
    ///         residual — one reservation serving two units — is
    ///         unchanged; see CH-17 / the report.)
    function test_CH27_reservationPaymasterIsConstructorFixed() public {
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        assertTrue(reservation.hasReservation(HASH_A));
        // The stored (deploy-time) paymaster settles the live reservation.
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, 0.0001 ether);
        assertEq(
            uint8(reservation.getReservation(HASH_A).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "stored paymaster settles"
        );
        // A stranger cannot: settle authority is fixed at deploy.
        reservation.reserve(HASH_B, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        address attacker = makeAddr("attacker-paymaster");
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotPaymaster.selector, attacker)
        );
        reservation.settle(HASH_B, 0.0001 ether);
        // `reserve` leaves the reservation Pending; the failed
        // settle leaves it untouched (not Settled).
        assertEq(
            uint8(reservation.getReservation(HASH_B).status),
            uint8(SponsorshipReservation.ReservationStatus.Pending),
            "stranger settled nothing"
        );
    }

    // ---- CH-28: paymaster pointer re-points ----

    /// @notice CH-28 OPEN: the paymaster owner can re-point the
    ///         defender while the paymaster holds a 10 ether deposit —
    ///         no freeze check fires. (The 8.5.6 §9 change 8 — delete
    ///         the pointer setters — is unimplementable as specified
    ///         for `setReservation`: the constructor takes no
    ///         reservation parameter and the reservation's constructor
    ///         needs the paymaster address, a circular dependency.
    ///         The freeze alternative is drafted for the coordinator
    ///         in `~/workspace/859-s2-work/PAYMASTER_PATCH_CHANGE_8.md`
    ///         — the paymaster is Sergeant 1's file; see the report.)
    /// @notice CH-28 CLOSED (Phase 8.5.9, coordinator — Change 8
    ///         freeze): the paymaster's pointer setters freeze once
    ///         the unit is live (policy bound + funded). All four
    ///         setters revert `PointersFrozenWhileFunded` and the
    ///         pointers do not move. (Flipped from the 8.5.8 OPEN test
    ///         `...RepointWhileFunded`, which asserted the re-point
    ///         succeeded. The freeze is bound-gated by design — see
    ///         the 8.5.9 fix report: pre-binding re-pointing is
    ///         configuration, and the harness wires the reservation
    ///         before binding.)
    function test_CH28_paymasterPointersFreezeWhileBoundAndFunded() public {
        SelfDefendingController freshDefender = new SelfDefendingController(
            address(registry), registry.previewNextPolicyId()
        );
        assertEq(paymaster.getDeposit(), 10 ether, "paymaster is funded");
        assertEq(paymaster.boundPolicyId(), policyId, "policy is bound");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, policyId, 10 ether
            )
        );
        paymaster.setDefender(address(freshDefender));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, policyId, 10 ether
            )
        );
        paymaster.setRegistry(address(registry));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, policyId, 10 ether
            )
        );
        paymaster.setStreamController(address(stream));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PointersFrozenWhileFunded.selector, policyId, 10 ether
            )
        );
        paymaster.setReservation(address(reservation));
        assertEq(address(paymaster.defender()), address(defender), "defender unchanged");
        assertEq(address(paymaster.registry()), address(registry), "registry unchanged");
        assertEq(
            address(paymaster.streamController()), address(stream), "stream controller unchanged"
        );
        assertEq(address(paymaster.reservation()), address(reservation), "reservation unchanged");
    }

    // ---- CH-29: defender pointer + parameter re-points ----

    /// @notice CH-29 CLOSED (Phase 8.5.9, Sergeant 2): the defender's
    ///         registry pointer is constructor-fixed — `setRegistry`
    ///         is deleted (8.5.6 change 16), so there is no re-point
    ///         to make. The cap read still follows the ORIGINAL
    ///         registry: a spend recorded there moves the check, and
    ///         a second registry cannot be substituted. (Flipped from
    ///         the 8.5.8 OPEN test `...RepointBreaksCapRead`.)
    function test_CH29_defenderRegistryIsConstructorFixed() public {
        defender.setGlobalSpendCap(1 ether);
        assertTrue(defender.checkGlobalCaps(1 wei), "cap check passes before spend");
        GasPassRegistry decoy = new GasPassRegistry();
        assertEq(address(defender.registry()), address(registry), "registry is the deploy-time one");
        assertTrue(address(defender.registry()) != address(decoy), "decoy is not the registry");
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 100 ether);
        assertEq(registry.getPolicySpent(policyId), 100 ether, "spend on original registry");
        assertFalse(defender.checkGlobalCaps(1 wei), "cap read follows the original registry");
    }

    // ---- CH-30: shared halt channels ----

    /// @notice CH-30 (documented behaviour): the guardian can pause
    ///         the paymaster but CANNOT unpause it — only the owner
    ///         can. While paused, validation reverts.
    function test_CH30_guardianPausesButCannotUnpause() public {
        vm.prank(guardian);
        paymaster.pause();
        assertTrue(paymaster.paused(), "paymaster paused by guardian");
        vm.prank(guardian);
        vm.expectRevert(
            abi.encodeWithSignature("OwnableUnauthorizedAccount(address)", guardian)
        );
        paymaster.unpause();
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert();
        validateAsEntryPointWithHash(buildUserOp(user, policyId), WORST, HASH_A);
        entryPoint.depositTo{value: WORST}(address(paymaster));
        paymaster.unpause();
        assertFalse(paymaster.paused(), "owner unpaused");
        _validateHarness(user, policyId, HASH_B);
    }

    // ---- CH-33: sponsor lifecycle ----

    /// @notice CH-33 OPEN: the sponsor can pause the policy (blocking
    ///         all validation) and authorise arbitrary users (admission)
    ///         at will — no on-chain check constrains either power.
    function test_CH33_sponsorPausesAndAuthorizesAtWill() public {
        vm.prank(sponsor);
        registry.pausePolicy(policyId);
        assertEq(uint8(registry.getPolicy(policyId).status), uint8(PolicyStatus.PAUSED));
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), WORST, HASH_A);
        entryPoint.depositTo{value: WORST}(address(paymaster));
        vm.prank(sponsor);
        registry.activatePolicy(policyId);
        vm.prank(sponsor);
        registry.authorizeUser(policyId, attacker, 0);
        assertTrue(registry.isAuthorized(policyId, attacker), "attacker authorised by sponsor");
        _validateHarness(attacker, policyId, HASH_B);
    }

    // ---- CH-36: stream setSpender ----

    /// @notice CH-36 CLOSED (Phase 8.5.9, Sergeant 2): the stream
    ///         owner can still authorise any address as a spender —
    ///         but authorisation no longer confers a debit capability.
    ///         `spendFromStream` now requires BOTH the on/off switch
    ///         AND `msg.sender == registry.getPolicyPaymaster(stream's
    ///         policyId)`. An arbitrary authorised spender reverts
    ///         `CallerNotPolicyPaymaster`, and only the policy's
    ///         paymaster (with its switch set) can debit the quota.
    ///         Quota accrues only when a checkpoint materialises it
    ///         (`checkpointStream`), not by time passing alone.
    ///         (Flipped from the 8.5.8 OPEN test
    ///         `...DrainsStreamQuota`.)
    function test_CH36_onlyPolicyPaymasterCanDebitStream() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 3600
        );
        vm.warp(block.timestamp + 100); // 0.1 ether accrues
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "quota accrued");
        address spenderX = makeAddr("spenderX");
        stream.setSpender(spenderX, true);
        // Authorised but NOT the policy paymaster: cannot debit.
        vm.prank(spenderX);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, spenderX, policyId
            )
        );
        stream.spendFromStream(streamId, 0.1 ether);
        assertEq(stream.getStream(streamId).spent, 0, "quota untouched by arbitrary spender");
        // The registry cannot debit either (CH-25) — it is not the
        // policy paymaster and is no longer auto-authorised.
        vm.prank(address(registry));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, address(registry), policyId
            )
        );
        stream.spendFromStream(streamId, 0.1 ether);
        // The policy's paymaster CAN debit — but only while its
        // on/off switch is set (kill-switch semantics).
        stream.setSpender(address(paymaster), true);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 0.1 ether);
        assertEq(stream.getStream(streamId).spent, 0.1 ether, "policy paymaster debits");
        assertEq(stream.accruedQuota(streamId), 0, "quota consumed by the legitimate debit");
    }

    // ---- CH-17 / N3: shared reserver (singleton) ----

    /// @notice CH-17 OPEN under the singleton: one reserver authorised
    ///         once on the SHARED reservation can reserve for TWO
    ///         policies on two paymasters that point at it. (T-N1
    ///         shows the per-unit fix: separate reservations per unit.)
    function test_CH17_sharedReserverServesTwoPolicies() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p2 = defaultPolicy();
        p2.paymaster = address(pm2);
        p2.requiresReservation = true;
        bytes32 id2 = registry.createPolicy(p2);
        registry.authorizeUser(id2, user2, 0);
        registry.activatePolicy(id2);
        pm2.setPolicyAllowed(id2, true);
        address reserverR = makeAddr("reserverR");
        reservation.setReserver(reserverR, true);
        vm.prank(reserverR);
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        vm.prank(reserverR);
        reservation.reserve(HASH_B, id2, user2, WORST, bytes32(0), block.timestamp + 600);
        assertTrue(reservation.hasReservation(HASH_A), "reserved for policy 1");
        assertTrue(reservation.hasReservation(HASH_B), "reserved for policy 2");
    }

    // ---- CH-25: direct spendFromStream by the registry ----

    /// @notice CH-25 CLOSED (Phase 8.5.9, Sergeant 2): the registry
    ///         is NO LONGER auto-authorised as a spender (constructor
    ///         auto-auth removed, `onlySpender`'s registry shortcut
    ///         deleted, `setRegistry` deleted — 8.5.6 §9 change 17).
    ///         A registry debit reverts `CallerNotPolicyPaymaster`;
    ///         only the stream policy's paymaster can debit, with its
    ///         switch set. (Flipped from the 8.5.8 OPEN test
    ///         `...IsAutoAuthorizedSpender`.)
    function test_CH25_registryCannotDebitStream() public {
        assertFalse(stream.authorizedSpenders(address(registry)), "registry NOT auto-authorised");
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 3600
        );
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "quota accrued");
        vm.prank(address(registry));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, address(registry), policyId
            )
        );
        stream.spendFromStream(streamId, 0.05 ether);
        assertEq(stream.getStream(streamId).spent, 0, "registry debited nothing");
        // The policy paymaster CAN debit once its switch is set.
        stream.setSpender(address(paymaster), true);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 0.05 ether);
        assertEq(stream.getStream(streamId).spent, 0.05 ether, "policy paymaster debits");
    }

    // ---- N8 / CH-14: postOp failure-swallow ----

    /// @notice N8: a `recordSpend` failure inside `postOp` is swallowed
    ///         (the op is still charged) — but it is NOT silent: the
    ///         shipped code emits `SpendRecordFailed` from the catch
    ///         branch. The 8.5.6 §9 change 5 (`SpendFailed` event) is
    ///         therefore satisfied under the shipped name
    ///         `SpendRecordFailed`. The swallow itself remains by
    ///         design (a failed ledger write must never lose the money
    ///         accounting).
    function test_N8_postOpSwallowEmitsSpendRecordFailed() public {
        // Phase 8.5.9 (Change 8 freeze): the registry pointer can no
        // longer be swapped after validation — the paymaster is
        // CONSTRUCTED with a forwarding mock registry (policy reads
        // are forwarded to the real registry, `recordSpend` reverts)
        // and a policy is bound on it.
        bytes32 hash = keccak256("n8-op");
        GasPassPaymaster pm = freshPaymasterWith(
            address(new MockForwardingRevertingRegistry(address(registry))),
            address(freshDefender()),
            address(stream),
            address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        entryPoint.charge(address(pm), WORST);
        (bytes memory context,) =
            validateAsEntryPointOnWithHash(pm, buildUserOpForPaymaster(address(pm), user, id), WORST, hash);
        uint256 settledBefore = pm.settledSpent();
        vm.expectEmit(true, true, false, false, address(pm));
        emit GasPassPaymaster.SpendRecordFailed(id, user, 0, "");
        vm.prank(address(entryPoint));
        pm.postOp(PostOpMode.opSucceeded, context, 0.00032 ether, 1 gwei);
        // postOp completed (did not revert) despite the record failure.
        assertTrue(pm.settled(userOpHashOf(context)), "op marked settled");
        // Refund the prefund minus the true charge postOp recorded.
        uint256 fundingCost = pm.settledSpent() - settledBefore;
        entryPoint.depositTo{value: WORST - fundingCost}(address(pm));
    }

    /// @notice Decode the userOpHash from a postOp context (the context
    ///         is abi.encode(policyId, sender, userOpHash, ...)).
    function userOpHashOf(bytes memory context) internal pure returns (bytes32 hash) {
        (, , hash,,,,,) = abi.decode(
            context, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256)
        );
    }
}
