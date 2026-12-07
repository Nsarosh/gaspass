// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockEntryPoint, MockTarget, MockRevertingRegistry} from "../helpers/GasPassHarness.sol";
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
///         the 8.5.6 inventory (CH-1–CH-41) against the 8.5.8 tree, in
///         the falsification-test style of 8.5.5: a PASS verdict is a
///         fix demonstrated by execution; an OPEN verdict is the gap
///         demonstrated by execution (not a paper claim). Tests that
///         assert OPEN exist so a future fix flips them — they are
///         named for the channel, not for the fix.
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
            address(entryPoint), address(registry), address(defender), address(stream),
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

    /// @notice N5 CLOSED for per-policy pointers: a policy with
    ///         `entitlementToken` set validates against THAT token
    ///         even after the registry-global pointer is swapped to a
    ///         contract where the user holds nothing.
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
        // Swap the global pointer to a third NFT (user holds nothing there).
        GasPassNFT nft3 = new GasPassNFT("https://example.invalid/3/{id}.json", address(this));
        registry.setEntitlementToken(address(nft3));
        // The per-policy policy still validates: the global swap cannot touch it.
        _validate(pm2, user, id2, HASH_B);
        assertEq(address(registry.entitlementToken()), address(nft3), "global pointer moved");
        assertEq(registry.getPolicy(id2).entitlementToken, address(nft2), "per-policy pointer kept");
    }

    /// @notice N5 OPEN for legacy policies: a policy with
    ///         `entitlementToken == address(0)` follows the global
    ///         pointer — swapping it to a contract where the user holds
    ///         nothing breaks the policy's entitlement check.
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
        registry.setEntitlementToken(address(nft2));
        entryPoint.charge(address(pm2), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id2, user)
        );
        vm.prank(address(entryPoint));
        pm2.validatePaymasterUserOp(buildUserOpForPaymaster(address(pm2), user, id2), HASH_B, WORST);
        entryPoint.depositTo{value: WORST}(address(pm2));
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

    /// @notice CH-26 OPEN: a policy can be re-pointed at a different
    ///         (unaudited) paymaster while PAUSED and reactivated —
    ///         the P-FREEZE-B freeze (block paymaster-field changes
    ///         while D_p > 0) is specified, not shipped, and is NOT
    ///         one of the 22 §9 changes, so this phase does not add it.
    function test_CH26_paymasterRepointWhilePausedSucceeds() public {
        GasPassPaymaster attackerPm = _freshPaymaster();
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.paymaster = address(attackerPm);
        registry.updatePolicy(policyId, p);
        registry.activatePolicy(policyId);
        assertEq(registry.getPolicy(policyId).paymaster, address(attackerPm), "re-point landed");
        // Bound once, forever: the OLD paymaster can never host another policy.
        assertEq(registry.paymasterPolicy(address(paymaster)), policyId, "old record kept");
    }

    // ---- CH-32 / CH-1 / CH-20: unbounded ledger writes ----

    /// @notice CH-32 OPEN (weaponised CH-1/CH-20): a compromised
    ///         policy paymaster calls `recordSpend` directly with an
    ///         unconstrained amount — the shared `_totalSpent`
    ///         explodes and `checkGlobalCaps` returns false for EVERY
    ///         policy. The same fabrication on the defender side
    ///         inflates its own total. No amount bound exists in
    ///         shipped code; the M-A rewire (per-policy totals) is
    ///         pending.
    function test_CH32_recordSpendInflationHaltsEveryone() public {
        defender.setGlobalSpendCap(1 ether);
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(3600);
        assertTrue(defender.checkGlobalCaps(1 wei), "cap check passes before inflation");
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 100 ether);
        assertEq(registry.getTotalSpent(), 100 ether, "shared total inflated");
        assertFalse(defender.checkGlobalCaps(1 wei), "global cap now fails for EVERY policy");
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 100 ether);
        assertEq(defender.getTotalSpent(), 100 ether, "defender total inflated too");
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

    /// @notice CH-27 OPEN: the reservation owner can re-point its
    ///         paymaster while reservations are live — the new
    ///         paymaster gains `settle` authority and settles a live
    ///         reservation. No freeze exists in shipped code.
    function test_CH27_reservationPaymasterRepointTransfersSettle() public {
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        assertTrue(reservation.hasReservation(HASH_A));
        address attacker = makeAddr("attacker-paymaster");
        reservation.setPaymaster(attacker);
        assertEq(reservation.paymaster(), attacker, "paymaster re-pointed");
        vm.prank(attacker);
        reservation.settle(HASH_A, 0.0001 ether);
        assertEq(
            uint8(reservation.getReservation(HASH_A).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "attacker settled the reservation"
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
    ///         Flagged in the S3 draft; the setters are kept.)
    function test_CH28_paymasterDefenderRepointWhileFunded() public {
        SelfDefendingController freshDefender = new SelfDefendingController(address(registry));
        assertEq(paymaster.getDeposit(), 10 ether, "paymaster is funded");
        paymaster.setDefender(address(freshDefender));
        assertEq(address(paymaster.defender()), address(freshDefender), "defender re-pointed while funded");
    }

    // ---- CH-29: defender pointer + parameter re-points ----

    /// @notice CH-29 OPEN: the defender admin can re-point the
    ///         registry at an address with no code — the global-cap
    ///         read then reverts, breaking `checkGlobalCaps`.
    ///         (The cap must be nonzero first: `checkGlobalCaps`
    ///         short-circuits to `true` while `globalSpendCap == 0`,
    ///         before the registry read executes.)
    function test_CH29_defenderRegistryRepointBreaksCapRead() public {
        defender.setGlobalSpendCap(1 ether);
        assertTrue(defender.checkGlobalCaps(1 wei), "cap check passes before re-point");
        address attackerRegistry = makeAddr("attacker-registry");
        defender.setRegistry(attackerRegistry);
        assertEq(address(defender.registry()), attackerRegistry, "registry re-pointed");
        vm.expectRevert();
        defender.checkGlobalCaps(1 wei);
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

    /// @notice CH-36 OPEN: the stream owner can authorise ANY address
    ///         as a spender, and that spender drains the stream's
    ///         accrued quota with no UserOp, no policy-cap check, and
    ///         no EntryPoint involvement. Quota accrues only when a
    ///         checkpoint materialises it (`checkpointStream`), not by
    ///         time passing alone.
    function test_CH36_arbitrarySpenderDrainsStreamQuota() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 3600
        );
        vm.warp(block.timestamp + 100); // 0.1 ether accrues
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "quota accrued");
        address spenderX = makeAddr("spenderX");
        stream.setSpender(spenderX, true);
        vm.prank(spenderX);
        stream.spendFromStream(streamId, 0.1 ether);
        assertEq(stream.getStream(streamId).spent, 0.1 ether, "attacker drained the quota");
        assertEq(stream.accruedQuota(streamId), 0, "nothing left for the legitimate user");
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
        pm2.setReservation(address(reservation));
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

    /// @notice CH-25 OPEN: the registry is auto-authorised as a
    ///         spender (constructor + `onlySpender`'s hardcoded
    ///         `msg.sender != registry` shortcut) and can debit stream
    ///         quota directly with no UserOp. The 8.5.6 §9 change 17
    ///         (remove the registry from the spender set) needs the
    ///         modifier + constructor + setRegistry edits together and
    ///         is flagged pending in the S3 draft.
    function test_CH25_registryIsAutoAuthorizedSpender() public {
        assertTrue(stream.authorizedSpenders(address(registry)), "registry auto-authorised");
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 3600
        );
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "quota accrued");
        vm.prank(address(registry));
        stream.spendFromStream(streamId, 0.05 ether);
        assertEq(stream.getStream(streamId).spent, 0.05 ether, "registry debited quota directly");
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
        bytes32 hash = keccak256("n8-op");
        entryPoint.charge(address(paymaster), WORST);
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), WORST, hash);
        uint256 settledBefore = paymaster.settledSpent();
        MockRevertingRegistry mockRegistry = new MockRevertingRegistry();
        paymaster.setRegistry(address(mockRegistry));
        vm.expectEmit(true, true, false, false, address(paymaster));
        emit GasPassPaymaster.SpendRecordFailed(policyId, user, 0, "");
        vm.prank(address(entryPoint));
        paymaster.postOp(PostOpMode.opSucceeded, context, 0.00032 ether, 1 gwei);
        // postOp completed (did not revert) despite the record failure.
        assertTrue(paymaster.settled(userOpHashOf(context)), "op marked settled");
        // Refund the prefund minus the true charge postOp recorded.
        uint256 fundingCost = paymaster.settledSpent() - settledBefore;
        entryPoint.depositTo{value: WORST - fundingCost}(address(paymaster));
    }

    /// @notice Decode the userOpHash from a postOp context (the context
    ///         is abi.encode(policyId, sender, userOpHash, ...)).
    function userOpHashOf(bytes memory context) internal pure returns (bytes32 hash) {
        (, , hash,,,,,) = abi.decode(
            context, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256)
        );
    }
}
