// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";

/// @notice Unit + fuzz tests for GasPassRegistry (ARCHITECTURE.md §3.1).
/// @dev Covers the policy lifecycle, authorization, quota/budget reads,
///      recordSpend access control + monotonicity, and the entitlement
///      re-check (Invariant V).
contract GasPassRegistryTest is GasPassHarness {
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        policyId = createActivePolicy(user);
    }

    uint256 internal _dummyPmNonce;

    /// @notice Fresh dummy paymaster address for fixture policies
    ///         (Phase 8.5.8, U-7 §7 / B-1:1): a second policy bound
    ///         to the harness paymaster reverts
    ///         `PaymasterAlreadyBound`, so registry-fixture policies
    ///         — which never sponsor through the paymaster — are
    ///         bound to distinct dummy addresses instead. No
    ///         paymaster is deployed at the address; `recordSpend`
    ///         callers prank it (see the recordSpend tests).
    function _dummyPaymaster() internal returns (address) {
        return address(
            uint160(uint256(keccak256(abi.encodePacked("registry-dummy-pm", ++_dummyPmNonce))))
        );
    }

    /// @notice A default policy bound to a fresh dummy paymaster.
    function _policy() internal returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.paymaster = _dummyPaymaster();
    }

    // --- createPolicy ---

    function test_createPolicy_assignsIdAndStartsDraft() public {
        SponsorshipPolicy memory p = _policy();
        bytes32 id = registry.createPolicy(p);
        assertTrue(registry.policyExists(id));
        SponsorshipPolicy memory stored = registry.getPolicy(id);
        assertEq(stored.policyId, id);
        assertEq(uint256(stored.status), uint256(PolicyStatus.DRAFT));
        assertEq(stored.sponsor, sponsor);
        assertFalse(registry.isPolicyActive(id));
    }

    function test_createPolicy_rejectsNonzeroInputId() public {
        SponsorshipPolicy memory p = _policy();
        p.policyId = bytes32(uint256(123));
        vm.expectRevert(GasPassRegistry.PolicyIdMustBeZero.selector);
        registry.createPolicy(p);
    }

    function test_createPolicy_rejectsStranger() public {
        // Neither admin nor the policy's sponsor. Phase 8.5
        // (8.5-CRIT-2): creation is admin-only — a stranger reverts
        // NotAdmin, not NotSponsorOrAdmin.
        SponsorshipPolicy memory p = _policy();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, attacker));
        registry.createPolicy(p);
    }

    /// @notice Phase 8.5 (8.5-CRIT-2): the sponsor may NOT create
    ///         their own policy. Any address naming itself sponsor
    ///         of a policy bound to the live paymaster could
    ///         authorize itself, activate, and drain the paymaster's
    ///         shared EntryPoint deposit (caps are self-declared
    ///         accounting, 0 = unlimited — not collateral). This test
    ///         replaces `test_createPolicy_sponsorMayCreateOwnPolicy`,
    ///         which asserted the vulnerable behaviour.
    function test_createPolicy_sponsorMayNotCreateOwnPolicy() public {
        SponsorshipPolicy memory p = _policy();
        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, sponsor));
        registry.createPolicy(p);
    }

    /// @notice Phase 8.5 (8.5-CRIT-2): the admin CAN create a policy
    ///         naming any sponsor — creation is the admin gate, and
    ///         the named sponsor manages the policy afterwards.
    function test_createPolicy_adminMayCreatePolicyForAnySponsor() public {
        SponsorshipPolicy memory p = _policy();
        bytes32 id = registry.createPolicy(p);
        assertTrue(registry.policyExists(id));
        assertEq(registry.getPolicy(id).sponsor, sponsor);
    }

    function test_createPolicy_rejectsInvalidPolicy() public {
        SponsorshipPolicy memory p = _policy();
        p.maxGasPerTx = 0; // no gas bound: unbounded Pharos exposure
        vm.expectRevert();
        registry.createPolicy(p);
    }

    function test_createPolicy_idsAreUnique() public {
        bytes32 a = registry.createPolicy(_policy());
        bytes32 b = registry.createPolicy(_policy());
        assertTrue(a != b);
    }

    // --- Lifecycle ---

    function test_lifecycle_draftActivePausedActiveRevoked() public {
        SponsorshipPolicy memory p = _policy();
        bytes32 id = registry.createPolicy(p);
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.DRAFT));

        registry.activatePolicy(id);
        assertTrue(registry.isPolicyActive(id));

        registry.pausePolicy(id);
        assertFalse(registry.isPolicyActive(id));
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.PAUSED));

        registry.activatePolicy(id);
        assertTrue(registry.isPolicyActive(id));

        registry.revokePolicy(id);
        assertFalse(registry.isPolicyActive(id));
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.REVOKED));
    }

    function test_lifecycle_revokedIsTerminal() public {
        registry.revokePolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.InvalidStatusTransition.selector,
                policyId,
                PolicyStatus.REVOKED,
                "activate revoked policy"
            )
        );
        registry.activatePolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.InvalidStatusTransition.selector,
                policyId,
                PolicyStatus.REVOKED,
                "revoke already-revoked policy"
            )
        );
        registry.revokePolicy(policyId);
    }

    function test_lifecycle_pauseRequiresActive() public {
        SponsorshipPolicy memory p = _policy();
        bytes32 id = registry.createPolicy(p); // DRAFT
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.InvalidStatusTransition.selector,
                id,
                PolicyStatus.DRAFT,
                "pause non-active policy"
            )
        );
        registry.pausePolicy(id);
    }

    function test_lifecycle_activateRequiresNotExpired() public {
        SponsorshipPolicy memory p = _policy();
        p.expiry = block.timestamp + 100;
        bytes32 id = registry.createPolicy(p);
        vm.warp(block.timestamp + 101);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.PolicyExpired.selector, id));
        registry.activatePolicy(id);
    }

    function test_lifecycle_expiryDerivedNotStored() public {
        // EXPIRED is derived from block.timestamp, never a stored state.
        SponsorshipPolicy memory p = _policy();
        p.expiry = block.timestamp + 100;
        bytes32 id = registry.createPolicy(p);
        registry.activatePolicy(id);
        assertTrue(registry.isPolicyActive(id));
        vm.warp(block.timestamp + 101);
        assertFalse(registry.isPolicyActive(id));
        // Status field itself is still ACTIVE — expiry is derived.
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.ACTIVE));
    }

    function test_lifecycle_onlySponsorOrAdmin() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.NotSponsorOrAdmin.selector, attacker, policyId)
        );
        registry.pausePolicy(policyId);
    }

    function test_lifecycle_unknownPolicyReverts() public {
        bytes32 ghost = bytes32(uint256(0xDEAD));
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.PolicyNotFound.selector, ghost));
        registry.activatePolicy(ghost);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.PolicyNotFound.selector, ghost));
        registry.getPolicy(ghost);
    }

    // --- updatePolicy: tightening vs loosening ---

    function test_updatePolicy_tighteningImmediateOnActive() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.perUserCap = 1 ether; // tighten: 10 ether -> 1 ether
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).perUserCap, 1 ether);
        assertTrue(registry.isPolicyActive(policyId)); // still active
    }

    function test_updatePolicy_looseningRequiresPaused() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.perUserCap = 20 ether; // loosen
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.PolicyMustBePausedForLoosening.selector, policyId)
        );
        registry.updatePolicy(policyId, p);

        registry.pausePolicy(policyId);
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).perUserCap, 20 ether);
        // Stays PAUSED after a loosening update; needs re-activation.
        assertFalse(registry.isPolicyActive(policyId));
        registry.activatePolicy(policyId);
        assertTrue(registry.isPolicyActive(policyId));
    }

    function test_updatePolicy_looseningAllowedOnDraft() public {
        SponsorshipPolicy memory p = _policy();
        bytes32 id = registry.createPolicy(p); // DRAFT, never sponsored
        SponsorshipPolicy memory updated = registry.getPolicy(id);
        updated.perUserCap = 50 ether; // loosening, but DRAFT is harmless
        registry.updatePolicy(id, updated);
        assertEq(registry.getPolicy(id).perUserCap, 50 ether);
    }

    function test_updatePolicy_revokedRefuses() public {
        registry.revokePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.InvalidStatusTransition.selector,
                policyId,
                PolicyStatus.REVOKED,
                "update revoked policy"
            )
        );
        registry.updatePolicy(policyId, p);
    }

    function test_updatePolicy_sponsorChangeRequiresAdmin() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.sponsor = attacker;
        // The sponsor themself may NOT hand the policy to someone else.
        vm.prank(sponsor);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.SponsorChangeRequiresAdmin.selector, sponsor)
        );
        registry.updatePolicy(policyId, p);
        // An admin may — but only while the policy is PAUSED, because a
        // sponsor change is a loosening (isLoosening: sponsor change).
        registry.pausePolicy(policyId);
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).sponsor, attacker);
    }

    function test_updatePolicy_idMismatchReverts() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.policyId = bytes32(uint256(0xBEEF));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PolicyIdMismatch.selector, policyId, bytes32(uint256(0xBEEF))
            )
        );
        registry.updatePolicy(policyId, p);
    }

    function test_updatePolicy_statusNeverChangesViaUpdate() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.status = PolicyStatus.PAUSED; // attempt to smuggle a status change
        registry.updatePolicy(policyId, p);
        assertEq(uint256(registry.getPolicy(policyId).status), uint256(PolicyStatus.ACTIVE));
    }

    // --- Authorization ---

    function test_authorizeUser_andIsAuthorized() public {
        assertTrue(registry.isAuthorized(policyId, user));
        assertFalse(registry.isAuthorized(policyId, user2));
        registry.authorizeUser(policyId, user2, 0);
        assertTrue(registry.isAuthorized(policyId, user2));
    }

    function test_authorizeUser_expiry() public {
        registry.authorizeUser(policyId, user2, block.timestamp + 100);
        assertTrue(registry.isAuthorized(policyId, user2));
        vm.warp(block.timestamp + 101);
        assertFalse(registry.isAuthorized(policyId, user2));
    }

    function test_authorizeUser_rejectsPastExpiry() public {
        vm.expectRevert(GasPassRegistry.AuthorizationExpiryInPast.selector);
        registry.authorizeUser(policyId, user2, block.timestamp);
    }

    function test_authorizeUser_rejectsZeroUser() public {
        vm.expectRevert(GasPassRegistry.ZeroUser.selector);
        registry.authorizeUser(policyId, address(0), 0);
    }

    function test_revokeAuthorization_takesEffectImmediately() public {
        assertTrue(registry.isAuthorized(policyId, user));
        registry.revokeAuthorization(policyId, user);
        assertFalse(registry.isAuthorized(policyId, user));
        // Re-authorizing works.
        registry.authorizeUser(policyId, user, 0);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_authorizeUnderRevokedPolicyReverts() public {
        registry.revokePolicy(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.InvalidStatusTransition.selector,
                policyId,
                PolicyStatus.REVOKED,
                "authorize under revoked policy"
            )
        );
        registry.authorizeUser(policyId, user2, 0);
    }

    function test_getAuthorization_returnsRecord() public {
        (bool granted, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertTrue(granted);
        assertEq(expiry, 0);
        registry.authorizeUser(policyId, user2, block.timestamp + 500);
        (granted, expiry) = registry.getAuthorization(policyId, user2);
        assertTrue(granted);
        assertEq(expiry, block.timestamp + 500);
    }

    // --- Quota / budget reads ---

    function test_getRemainingQuota_unlimitedAndCapped() public {
        // Default perUserCap = 10 ether.
        assertEq(registry.getRemainingQuota(policyId, user), 10 ether);
        // Unlimited cap reads as max.
        SponsorshipPolicy memory p = _policy();
        p.perUserCap = 0;
        bytes32 id = registry.createPolicy(p);
        assertEq(registry.getRemainingQuota(id, user), type(uint256).max);
    }

    function test_getRemainingBudget_unlimitedAndCapped() public {
        assertEq(registry.getRemainingBudget(policyId), 100 ether);
        SponsorshipPolicy memory p = _policy();
        p.sponsorBudget = 0;
        bytes32 id = registry.createPolicy(p);
        assertEq(registry.getRemainingBudget(id), type(uint256).max);
    }

    function test_getRemainingDailySpend_andWindowTx() public {
        assertEq(registry.getRemainingDailySpend(policyId, user), type(uint256).max); // 0 = unlimited
        assertEq(registry.getRemainingWindowTx(policyId, user), type(uint256).max);
        assertEq(registry.getRemainingDailyTx(policyId, user), type(uint256).max);
    }

    // --- recordSpend ---

    function test_recordSpend_onlyPolicyPaymaster() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.NotPolicyPaymaster.selector, address(this), policyId
            )
        );
        registry.recordSpend(policyId, user, 1 ether);

        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 1 ether);
        assertEq(registry.getUserSpent(policyId, user), 1 ether);
        assertEq(registry.getPolicySpent(policyId), 1 ether);
        assertEq(registry.getTotalSpent(), 1 ether);
    }

    function test_recordSpend_monotonicAndCounts() public {
        vm.startPrank(address(paymaster));
        registry.recordSpend(policyId, user, 1 ether);
        registry.recordSpend(policyId, user, 2 ether);
        registry.recordSpend(policyId, user2, 0.5 ether);
        vm.stopPrank();

        assertEq(registry.getUserSpent(policyId, user), 3 ether);
        assertEq(registry.getPolicySpent(policyId), 3.5 ether);
        assertEq(registry.getTotalSpent(), 3.5 ether);
        assertEq(registry.getUserTxCount(policyId, user), 2);
        assertEq(registry.getDailySpent(policyId, user), 3 ether);
        assertEq(registry.getDailyTxCount(policyId, user), 2);
        // Quota saturates at zero, never underflows.
        assertEq(registry.getRemainingQuota(policyId, user), 7 ether);
    }

    function test_recordSpend_stillRecordsWhenPolicyPaused() public {
        // The spend already happened on-chain; hiding it would understate
        // exposure (Invariant VIII). recordSpend deliberately does not
        // revert for a paused policy.
        registry.pausePolicy(policyId);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 1 ether);
        assertEq(registry.getUserSpent(policyId, user), 1 ether);
    }

    function test_recordSpend_quotaCanOvershootByOneTx() public {
        // Known, bounded, accepted race (ARCHITECTURE.md §2.5): the
        // registry records what the EntryPoint charged; it cannot prevent
        // two concurrently validated UserOps from both being included.
        // recordSpend therefore does NOT revert past the cap.
        vm.startPrank(address(paymaster));
        registry.recordSpend(policyId, user, 10 ether); // exactly the cap
        registry.recordSpend(policyId, user, 1 ether); // one tx over
        vm.stopPrank();
        assertEq(registry.getUserSpent(policyId, user), 11 ether);
        assertEq(registry.getRemainingQuota(policyId, user), 0); // saturates
    }

    function test_recordSpend_dailyAndWindowBuckets() public {
        SponsorshipPolicy memory p = _policy();
        p.dailySpendLimit = 5 ether;
        p.dailyTxLimit = 3;
        p.windowSeconds = 3600;
        p.maxTxPerWindow = 2;
        bytes32 id = createActivePolicyFrom(p, user);

        vm.startPrank(p.paymaster);
        registry.recordSpend(id, user, 1 ether);
        registry.recordSpend(id, user, 1 ether);
        vm.stopPrank();

        assertEq(registry.getRemainingDailySpend(id, user), 3 ether);
        assertEq(registry.getRemainingDailyTx(id, user), 1);
        assertEq(registry.getRemainingWindowTx(id, user), 0); // 2/2 used
        assertEq(registry.getWindowTxCount(id, user), 2);

        // Next window (wall clock): the count does NOT reset until the
        // stored window epoch is rolled over (Phase 8.3, R5/T6) —
        // fail-closed staleness: validation still sees the old bucket.
        vm.warp(block.timestamp + 3600);
        assertEq(registry.getWindowTxCount(id, user), 2);
        assertEq(registry.getRemainingWindowTx(id, user), 0);
        // Rollover advances the stored window epoch: the new bucket
        // applies, and the old bucket's spends stay in the old bucket.
        registry.rolloverWindow(id);
        assertEq(registry.getWindowTxCount(id, user), 0);
        assertEq(registry.getRemainingWindowTx(id, user), 2);
        // A second rollover in the same bucket no-ops (monotone).
        registry.rolloverWindow(id);
        assertEq(registry.getWindowTxCount(id, user), 0);
        // Next day: daily counters do NOT reset on warp alone either.
        vm.warp(block.timestamp + 1 days);
        assertEq(registry.getDailySpent(id, user), 2 ether);
        assertEq(registry.getRemainingDailySpend(id, user), 3 ether);
        assertEq(registry.getDailyTxCount(id, user), 2);
        // Rollover advances the stored day epoch: the new day applies.
        registry.rollover();
        assertEq(registry.getDailySpent(id, user), 0);
        assertEq(registry.getRemainingDailySpend(id, user), 5 ether);
        assertEq(registry.getDailyTxCount(id, user), 0);
    }

    // --- checkEntitlement (Invariant V) ---

    function test_checkEntitlement_noTokenRequired() public {
        // entitlementTokenId == 0: authorization alone is sufficient.
        assertTrue(registry.checkEntitlement(policyId, user));
        assertFalse(registry.checkEntitlement(policyId, user2)); // not authorized
    }

    function test_checkEntitlement_tokenGated() public {
        SponsorshipPolicy memory p = _policy();
        p.entitlementTokenId = 1;
        bytes32 id = createActivePolicyFrom(p, user);

        assertFalse(registry.checkEntitlement(id, user)); // no balance yet
        nft.mintEntitlement(user, 1, 1);
        assertTrue(registry.checkEntitlement(id, user));
    }

    function test_checkEntitlement_transferCutsOffPreviousOwner() public {
        // Invariant V: transfer immediately cuts off the previous owner.
        SponsorshipPolicy memory p = _policy();
        p.entitlementTokenId = 1;
        bytes32 id = createActivePolicyFrom(p, user);
        nft.mintEntitlement(user, 1, 1);
        assertTrue(registry.checkEntitlement(id, user));

        vm.prank(user);
        nft.gift(user2, 1, 1);
        assertFalse(registry.checkEntitlement(id, user)); // lost it
        assertFalse(registry.checkEntitlement(id, user2)); // holds it but not authorized
        registry.authorizeUser(id, user2, 0);
        assertTrue(registry.checkEntitlement(id, user2));
    }

    function test_checkEntitlement_failsClosedWhenTokenUnwired() public {
        SponsorshipPolicy memory p = _policy();
        p.entitlementTokenId = 1;
        bytes32 id = createActivePolicyFrom(p, user);
        nft.mintEntitlement(user, 1, 1);
        assertTrue(registry.checkEntitlement(id, user));

        // Phase 8.5.9 (CH-34): the global pointer is one-time — it
        // can no longer be unwired. The unwire case is therefore a
        // registry that was NEVER wired: a fresh registry's policy
        // fails closed the same way, and the wired policy keeps
        // validating against its token.
        GasPassRegistry fresh = new GasPassRegistry();
        SponsorshipPolicy memory p2 = _policy();
        p2.entitlementTokenId = 1;
        bytes32 id2 = fresh.createPolicy(p2);
        fresh.authorizeUser(id2, user, 0);
        fresh.activatePolicy(id2);
        assertFalse(fresh.checkEntitlement(id2, user));
        assertTrue(registry.checkEntitlement(id, user));
    }

    /// @notice FIXED (Phase 3.1 remediation, Defect 3): the registry
    ///         header's fail-closed claim now holds for a non-contract
    ///         token address too. Previously this call REVERTED with
    ///         "call to non-contract address" — the try/catch around
    ///         balanceOf did not catch it, because solc emits the
    ///         extcodesize check outside the try region. The registry now
    ///         guards with an explicit `address.code.length` check first
    ///         (mirroring the paymaster's codeless-dependency pattern),
    ///         so a misconfigured / EOA token returns false instead of
    ///         reverting. (This test previously asserted the revert under
    ///         the name `..._documentedGap`; it was updated to assert the
    ///         fixed behaviour.)
    function test_checkEntitlement_returnsFalseOnNonContractToken() public {
        SponsorshipPolicy memory p = _policy();
        p.entitlementTokenId = 1;
        bytes32 id = createActivePolicyFrom(p, user);
        // Point the POLICY at a plain EOA (Phase 8.5.9, CH-34: the
        // global pointer is one-time; a per-policy pointer is the
        // only way to aim a policy at a different token).
        registry.pausePolicy(id);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.entitlementToken = address(0xE0A);
        registry.updatePolicy(id, upd);
        registry.activatePolicy(id);
        assertFalse(registry.checkEntitlement(id, user)); // false, NOT a revert
    }

    function test_checkEntitlement_inactivePolicyOrRevokedAuth() public {
        SponsorshipPolicy memory p = _policy();
        p.entitlementTokenId = 1;
        bytes32 id = createActivePolicyFrom(p, user);
        nft.mintEntitlement(user, 1, 1);
        assertTrue(registry.checkEntitlement(id, user));

        registry.pausePolicy(id);
        assertFalse(registry.checkEntitlement(id, user));
        registry.activatePolicy(id);
        assertTrue(registry.checkEntitlement(id, user));

        registry.revokeAuthorization(id, user);
        assertFalse(registry.checkEntitlement(id, user));
    }

    function test_setEntitlementToken_onlyAdmin() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, attacker));
        registry.setEntitlementToken(address(nft));
        // Phase 8.5.9 (CH-34): the token is one-time — even the admin
        // cannot move it; re-setting the SAME value is an idempotent
        // no-op, and any other value reverts.
        registry.setEntitlementToken(address(nft));
        assertEq(address(registry.entitlementToken()), address(nft), "same-value re-set is a no-op");
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.EntitlementTokenAlreadySet.selector, address(nft), address(nft2)
            )
        );
        registry.setEntitlementToken(address(nft2));
    }

    // --- Fuzz: quota math ---

    function testFuzz_remainingQuotaSaturates(uint256 cap, uint256 spent) public {
        cap = bound(cap, 1, 1000 ether);
        spent = bound(spent, 0, 2000 ether);
        SponsorshipPolicy memory p = _policy();
        p.perUserCap = cap;
        bytes32 id = createActivePolicyFrom(p, user);
        vm.prank(p.paymaster);
        registry.recordSpend(id, user, spent);
        uint256 remaining = registry.getRemainingQuota(id, user);
        if (spent >= cap) {
            assertEq(remaining, 0);
        } else {
            assertEq(remaining, cap - spent);
        }
        assertEq(registry.getUserSpent(id, user), spent); // exact accounting
    }

    function testFuzz_remainingBudgetSaturates(uint256 budget, uint256 spent) public {
        budget = bound(budget, 1, 1000 ether);
        spent = bound(spent, 0, 2000 ether);
        SponsorshipPolicy memory p = _policy();
        p.sponsorBudget = budget;
        bytes32 id = createActivePolicyFrom(p, user);
        vm.prank(p.paymaster);
        registry.recordSpend(id, user, spent);
        uint256 remaining = registry.getRemainingBudget(id);
        if (spent >= budget) {
            assertEq(remaining, 0);
        } else {
            assertEq(remaining, budget - spent);
        }
    }

    function testFuzz_spendIsMonotonic(uint256 a, uint256 b) public {
        a = bound(a, 0, 100 ether);
        b = bound(b, 0, 100 ether);
        vm.startPrank(address(paymaster));
        registry.recordSpend(policyId, user, a);
        uint256 afterFirst = registry.getTotalSpent();
        registry.recordSpend(policyId, user, b);
        vm.stopPrank();
        assertEq(registry.getTotalSpent(), afterFirst + b);
        assertGe(registry.getTotalSpent(), afterFirst); // never decreases
    }
}
