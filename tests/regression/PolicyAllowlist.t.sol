// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";
import {Mock4337Account} from "../integration/EntryPointInclusion.t.sol";

/// @title PolicyAllowlist — Phase 8.5 (8.5-CRIT-2) regression tests
/// @notice Proves the self-created-policy drain is closed, in defence
///         in depth, through the REAL canonical EntryPoint v0.7.0
///         bytecode (etched from `tests/fixtures/entrypoint-v07-runtime.hex`,
///         codehash pinned — same fixture as EntryPointInclusionTest):
///         (a) `createPolicy` is admin-only — a non-admin cannot create
///         a policy that spends the deposit; (b) a non-admin sponsor
///         who activates + authorizes themself under an admin-created
///         policy STILL cannot spend — the paymaster allowlist
///         (default DENY) is the second gate; (c) an allowlisted
///         policy works end-to-end through real `handleOps`; (d) a
///         policy NOT on the paymaster allowlist is rejected even
///         when ACTIVE in the registry; (e) the defender backstop
///         caps spending (global cap binds cumulatively, spend-rate
///         threshold trips the breaker).
/// @dev This is a LOCAL simulation (anvil/forge), NOT a live-network
///      proof. The deposit assertions read the REAL EntryPoint's
///      `balanceOf(paymaster)` — the physical backstop the finding
///      is about — so "deposit unchanged" is a real charge proof,
///      not a mock.
///      Fail-on-old-code: on the pre-fix contracts these tests fail —
///      (1)/(2) because `createPolicy` accepted a self-named sponsor,
///      (4) because no allowlist check existed, (5)/(6) because the
///      defender caps were 0 (disabled) and never set. Verified by
///      the coordinator's stash check (see
///      PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md).
contract PolicyAllowlistTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    Mock4337Account internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal attacker = makeAddr("attacker");
    address internal beneficiary = makeAddr("beneficiary");

    /// @notice Worst-case cost of the standard test op (call 100k +
    ///         verification 100k + preVerification 20k + pmVerification
    ///         300k + pmPostOp 650k = 1,170,000 gas at 1 gwei).
    uint256 internal constant WORST = 0.00117 ether;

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
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
        paymaster.addStake{value: 1 ether}(3600);

        account = new Mock4337Account();
        vm.deal(address(account), 1 ether);
    }

    // ---------- builders ----------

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

    /// @notice The CRIT-2 attack policy: the attacker names themself
    ///         sponsor, binds the LIVE paymaster, sets every cap to
    ///         0/unlimited, and allowlists only their own target.
    function _attackerPolicy() internal view returns (SponsorshipPolicy memory policy) {
        policy = _defaultPolicy();
        policy.sponsor = attacker;
        policy.maxSpendPerTx = 0; // unlimited
        policy.perUserCap = 0; // unlimited
        policy.sponsorBudget = 0; // unlimited
    }

    /// @notice Admin creates a policy (DRAFT). Deliberately does NOT
    ///         authorize / activate / allowlist — each test performs
    ///         exactly the steps its scenario needs, so no test can
    ///         pass by inheriting a gate it should have failed.
    function _createDraft(SponsorshipPolicy memory p) internal returns (bytes32 policyId) {
        policyId = registry.createPolicy(p);
    }

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory callData =
            abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
        bytes memory pmData = abi.encodePacked(
            address(paymaster),
            uint128(300_000),
            uint128(650_000),
            abi.encode(policyId, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _handleOps(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    /// @notice Drive `op` through the real EntryPoint and require the
    ///         paymaster validation to revert with `innerRevert`
    ///         (surfaced as `FailedOpWithRevert(0, "AA33 reverted",
    ///         ...)`), with nothing executed and the deposit untouched.
    function _handleOpsExpectRejection(
        PackedUserOperation memory op,
        bytes32 policyId,
        bytes memory innerRevert
    ) internal {
        uint256 valueBefore = target.value();
        uint256 depositBefore = entryPoint.balanceOf(address(paymaster));
        uint256 spentBefore = registry.getPolicySpent(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector, 0, "AA33 reverted", innerRevert
            )
        );
        _handleOps(op);
        assertEq(target.value(), valueBefore, "rejected op must not execute");
        assertEq(registry.getPolicySpent(policyId), spentBefore, "sponsor must not be charged");
        assertEq(
            entryPoint.balanceOf(address(paymaster)),
            depositBefore,
            "deposit must not move on a rejected op"
        );
    }

    /// @notice Direct validation call (simulation step) as the EntryPoint.
    function _validate(PackedUserOperation memory op, bytes32 userOpHash) internal {
        // Phase 8.5.8 (U-7, §7.1; S856-PREFUND): the two-sided check
        // subtracts the prefund (`maxCost`) because the real EntryPoint
        // debits it BEFORE validation. This helper calls validation
        // DIRECTLY (no `handleOps`), so no prefund was ever debited —
        // passing WORST would false-halt with `UnaccountedSurplus`.
        // Passing 0 is the faithful equivalent: the check then reads
        // the pre-debit gap, exactly as the real flow does after the
        // debit and the subtraction cancel. (`_handleOps` below uses
        // the real EntryPoint, which debits for real.)
        vm.prank(ENTRYPOINT);
        paymaster.validatePaymasterUserOp(op, userOpHash, 0);
    }

    // ================= (1) non-admin cannot create =================

    /// @notice 8.5-CRIT-2 (a): the exact attack first step — the
    ///         attacker creates a policy naming themself sponsor,
    ///         bound to the live paymaster, all caps unlimited.
    ///         Pre-fix this SUCCEEDED; now it reverts `NotAdmin`.
    function test_crit2_nonAdminCannotCreatePolicy() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, attacker));
        registry.createPolicy(_attackerPolicy());
    }

    /// @notice 8.5-CRIT-2 (a): a legitimate sponsor (non-admin) also
    ///         cannot self-create — creation is the admin gate, and
    ///         the named sponsor manages the policy only AFTER an
    ///         admin creates it.
    function test_crit2_sponsorCannotSelfCreatePolicy() public {
        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, sponsor));
        registry.createPolicy(_defaultPolicy());
    }

    /// @notice Positive control for (a): the admin CAN create a policy
    ///         naming any sponsor — the gate is "admin", not "nobody".
    function test_crit2_adminCanCreatePolicyForAnySponsor() public {
        bytes32 id = _createDraft(_attackerPolicy());
        assertTrue(registry.policyExists(id));
        assertEq(registry.getPolicy(id).sponsor, attacker);
    }

    // ================= (2) non-admin activate/authorize cannot spend =================

    /// @notice 8.5-CRIT-2 (a)+(c): worst case — an admin was tricked
    ///         (or a sponsor is compromised) into creating a policy
    ///         naming the attacker as sponsor. The attacker activates
    ///         it and authorizes themself (both succeed — sponsor
    ///         manages their own policy), but the op STILL cannot
    ///         spend the deposit: the paymaster allowlist (default
    ///         DENY) is the second, independent gate. Deposit
    ///         unchanged through real `handleOps`.
    function test_crit2_attackerSponsorActivateAuthorizeCannotSpend() public {
        bytes32 id = _createDraft(_attackerPolicy());
        vm.prank(attacker);
        registry.activatePolicy(id);
        vm.prank(attacker);
        registry.authorizeUser(id, address(account), 0);
        assertTrue(registry.isPolicyActive(id), "policy is ACTIVE in the registry");
        assertTrue(registry.isAuthorized(id, address(account)), "attacker authorized themself");
        assertFalse(paymaster.allowedPolicies(id), "allowlist defaults to DENY");

        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotAllowlisted.selector, id)
        );
        _validate(op, keccak256("crit2-attacker"));
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.PolicyNotAllowlisted.selector, id)
        );
    }

    /// @notice 8.5-CRIT-2: a non-admin can neither activate nor
    ///         authorize under a VICTIM's policy (sponsor-or-admin
    ///         gate, unchanged) — the attacker cannot hijack an
    ///         existing policy's lifecycle either.
    function test_crit2_nonAdminCannotActivateOrAuthorizeVictimPolicy() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.activatePolicy(id);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.NotSponsorOrAdmin.selector, attacker, id)
        );
        registry.authorizeUser(id, address(account), 0);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.NotSponsorOrAdmin.selector, attacker, id)
        );
        registry.pausePolicy(id);
    }

    // ================= (3) allowlisted policy works end-to-end =================

    /// @notice 8.5-CRIT-2 (c): the full legitimate flow — admin
    ///         creates, sponsor authorizes, admin/sponsor activates,
    ///         paymaster owner allowlists — executes through the REAL
    ///         EntryPoint: target called, spend recorded, deposit
    ///         charged exactly the settled cost.
    function test_crit2_allowlistedPolicyWorksEndToEnd() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);
        assertTrue(paymaster.allowedPolicies(id));

        uint256 depositBefore = entryPoint.balanceOf(address(paymaster));
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 1, "target.foo() executed");
        assertGt(registry.getUserSpent(id, address(account)), 0, "spend recorded");
        assertLt(
            entryPoint.balanceOf(address(paymaster)), depositBefore, "deposit charged for the op"
        );
    }

    // ================= (4) non-allowlisted ACTIVE policy rejected =================

    /// @notice 8.5-CRIT-2 (c): an ACTIVE, authorized policy that is
    ///         NOT on the paymaster allowlist is rejected at
    ///         validation AND at inclusion, and the advisory
    ///         `evaluateSponsorship` agrees (eligible = false) — the
    ///         SDK/dashboard never advertise it as sponsorable.
    ///         Removing a policy from the allowlist takes effect at
    ///         the next validation.
    function test_crit2_nonAllowlistedActivePolicyRejected() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        assertTrue(registry.isPolicyActive(id), "policy is ACTIVE");

        (bool eligible,,) = paymaster.evaluateSponsorship(
            address(account), address(target), MockTarget.foo.selector, 100_000, abi.encode(id)
        );
        assertFalse(eligible, "advisory must agree: not allowlisted => ineligible");

        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotAllowlisted.selector, id)
        );
        _validate(op, keccak256("crit2-noallow"));
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.PolicyNotAllowlisted.selector, id)
        );

        // Allowlist, then remove: removal takes effect immediately.
        paymaster.setPolicyAllowed(id, true);
        (eligible,,) = paymaster.evaluateSponsorship(
            address(account), address(target), MockTarget.foo.selector, 100_000, abi.encode(id)
        );
        assertTrue(eligible, "allowlisted => eligible");
        paymaster.setPolicyAllowed(id, false);
        assertFalse(paymaster.allowedPolicies(id));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.PolicyNotAllowlisted.selector, id)
        );
        _validate(op, keccak256("crit2-removed"));
    }

    /// @notice 8.5-CRIT-2 (c): the allowlist setter itself is
    ///         fail-closed — owner-only, and allowlisting requires
    ///         the policy to exist AND be bound to THIS paymaster
    ///         (a typo'd id or a policy bound to another paymaster
    ///         can never be silently "allowlisted"). Removal needs
    ///         no check: denial is always safe.
    function test_crit2_setPolicyAllowedIsOwnerOnlyAndBindingChecked() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker)
        );
        paymaster.setPolicyAllowed(id, true);

        // Unknown policy id: registry reverts PolicyNotFound.
        bytes32 unknown = bytes32(uint256(0xdead));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.PolicyNotFound.selector, unknown)
        );
        paymaster.setPolicyAllowed(unknown, true);

        // Policy bound to ANOTHER paymaster cannot be allowlisted here.
        GasPassPaymaster otherPaymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        SponsorshipPolicy memory p2 = _defaultPolicy();
        p2.paymaster = address(otherPaymaster);
        bytes32 id2 = registry.createPolicy(p2);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector,
                id2,
                address(paymaster),
                address(otherPaymaster)
            )
        );
        paymaster.setPolicyAllowed(id2, true);

        // Removal of an unknown id is safe (denial is always safe).
        paymaster.setPolicyAllowed(unknown, false);
        assertFalse(paymaster.allowedPolicies(unknown));
    }

    // ================= (5) defender backstop caps spending =================

    /// @notice 8.5-CRIT-2 backstop (i): the defender's global spend
    ///         cap binds CUMULATIVELY. A cap below one op's worst-case
    ///         cost rejects immediately; a cap above admits; and after
    ///         one real op settles, lowering the cap to
    ///         `totalSpent + WORST - 1` rejects the NEXT op — the cap
    ///         is measured against the registry's authoritative total,
    ///         not a per-op snapshot. (Pre-fix the cap defaulted to 0
    ///         = disabled, and no deployment step set it.)
    function test_crit2_globalSpendCapBindsCumulatively() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);

        // Cap below one op's worst-case cost: rejected.
        defender.setGlobalSpendCap(WORST - 1);
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, WORST)
        );
        _validate(op, keccak256("crit2-cap-low"));

        // Cap above: admitted, and the op settles for real.
        defender.setGlobalSpendCap(10 ether);
        _handleOps(op);
        assertEq(target.value(), 1, "op executed once the cap covers it");
        uint256 totalSpent = registry.getTotalSpent();
        assertGt(totalSpent, 0, "spend recorded");

        // Lower the cap to just below totalSpent + one more worst-case
        // op: the next op is rejected (cumulative, not per-op).
        defender.setGlobalSpendCap(totalSpent + WORST - 1);
        PackedUserOperation memory op2 =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, WORST)
        );
        _validate(op2, keccak256("crit2-cap-cumulative"));
    }

    /// @notice 8.5-CRIT-2 backstop (ii): the spend-rate threshold
    ///         trips the latching circuit breaker. One real settled
    ///         op feeds the defender's spend buckets via postOp's
    ///         `recordSpend`; with threshold 1 wei/s over a 60 s
    ///         window the rate is far above it, `evaluateAndTrip()`
    ///         trips, and the NEXT validation reverts `DefenderHalted`
    ///         (check 1) — the drain stops even if the attacker holds
    ///         a valid allowlisted policy. (Pre-fix the threshold AND
    ///         the window both defaulted to 0 = disabled, so
    ///         `evaluateAndTrip` could never fire.)
    function test_crit2_spendRateThresholdTripsBreaker() public {
        bytes32 id = _createDraft(_defaultPolicy());
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);

        defender.setSpendRateThreshold(1); // 1 wei/second
        defender.setSpendRateWindow(60); // 60-second window
        assertFalse(defender.isCircuitBreakerTripped());

        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 1, "first op executed");
        assertGt(defender.getSpendRate(60), 1, "spend rate exceeds the 1 wei/s threshold");

        assertTrue(defender.evaluateAndTrip(), "auto-trip must fire");
        assertTrue(defender.isCircuitBreakerTripped(), "breaker latched");

        PackedUserOperation memory op2 =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        _validate(op2, keccak256("crit2-rate-tripped"));
    }
}
