// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title ScopedAuthorization per-operation scope enforcement (S2 adversarial).
/// @dev LIMITATIONS #13 / THREAT_MODEL T-04: a grant's target/selector were
///      subset-checked at REGISTRATION only; per-operation, a grant signed
///      for (target, foo) authorized EVERY allowlisted call on the policy.
///
///      Discriminating setup: the policy allowlist is deliberately WIDE
///      (targets {target, target2}, selectors {foo, bar}) while the grant
///      is NARROW (target, foo) and is the user's ONLY authorization
///      source. Pre-fix, every op below that stays inside the policy
///      allowlist validates; post-fix, only ops whose every inner call
///      matches the grant scope may validate. A rejection in the
///      out-of-scope tests can therefore only be scope enforcement —
///      the policy allowlist, quota, budget and gas checks all pass.
///
///      These tests intentionally use only stable public surfaces
///      (registerAuthorization / revokeGrant / validatePaymasterUserOp)
///      and generic `vm.expectRevert()` for scope rejections, so they do
///      not pin the error/interface shape chosen by the fix.
contract ScopedAuthorizationScopeEnforcementTest is GasPassHarness {
    ScopedAuthorization internal auth;
    bytes32 internal policyId;

    address internal grantSponsor;
    uint256 internal grantSponsorPk;

    uint256 internal _hashNonce;

    function setUp() public {
        deploySystem();
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("grantSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        // WIDE policy allowlist: both targets, both selectors.
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(target2);
        pol.allowedTargets = targets;
        // defaultPolicy selectors are already {foo, bar}.
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        // NO registry authorizeUser for `user`: grant is the only source.
        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
    }

    // ---- helpers ----

    function _grantFor(
        bytes32 pid,
        address pm,
        address user_,
        address target_,
        bytes4 selector_,
        uint256 maxCost_,
        uint256 nonce_,
        uint256 expiry_
    ) internal view returns (ScopedAuthorization.ScopedSponsorship memory) {
        return ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user_,
            policyId: pid,
            target: target_,
            selector: selector_,
            maxCost: maxCost_,
            nonce: nonce_,
            expiry: expiry_,
            entryPoint: address(entryPoint),
            paymaster: pm
        });
    }

    function _sign(ScopedAuthorization.ScopedSponsorship memory g) internal view returns (bytes memory) {
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        return abi.encodePacked(r, s, v);
    }

    /// @notice Register the canonical narrow grant: (target, foo) for `user`.
    function _registerNarrow(uint256 nonce_) internal {
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.foo.selector,
            0.5 ether,
            nonce_,
            block.timestamp + 1 days
        );
        auth.registerAuthorization(g, _sign(g));
    }

    function _opWithCallData(address sender, bytes memory callData)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        op = buildUserOp(sender, policyId);
        op.callData = callData;
    }

    function _validate(PackedUserOperation memory op) internal returns (uint256 validationData) {
        (, validationData) =
            validateAsEntryPointWithHash(op, 0, keccak256(abi.encode("scope", _hashNonce++)));
    }

    function _expectScopeRevert(bytes memory callData) internal {
        PackedUserOperation memory op = _opWithCallData(user, callData);
        vm.expectRevert();
        _validate(op);
    }

    function _foo() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(MockTarget.foo.selector);
    }

    function _bar() internal pure returns (bytes memory) {
        return abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
    }

    // ============ In-scope accepted ============

    function test_scope_inScopeExecute_validatesAndSettles() public {
        _registerNarrow(1);
        PackedUserOperation memory op =
            _opWithCallData(user, executeCalldata(address(target), _foo()));
        (bytes memory context,) =
            validateAsEntryPointWithHash(op, 0, keccak256("inscope"));
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether);
    }

    function test_scope_inScopeBatchAllMatching_validates() public {
        _registerNarrow(1);
        address[] memory dests = new address[](3);
        bytes[] memory funcs = new bytes[](3);
        for (uint256 i = 0; i < 3; i++) {
            dests[i] = address(target);
            funcs[i] = _foo();
        }
        _validate(_opWithCallData(user, executeBatchCalldata(dests, funcs)));
    }

    /// @notice A large all-in-scope batch must not be denied by the
    ///         gas stipends on the registry/scoped reads (30k scoped
    ///         stipend inside the 100k registry call cap): the scope
    ///         loop + array forwarding must fit, or grant users get a
    ///         silent batch-size ceiling registry users do not have.
    function test_scope_largeInScopeBatch_validates() public {
        _registerNarrow(1);
        uint256 n = 32;
        address[] memory dests = new address[](n);
        bytes[] memory funcs = new bytes[](n);
        for (uint256 i = 0; i < n; i++) {
            dests[i] = address(target);
            funcs[i] = _foo();
        }
        _validate(_opWithCallData(user, executeBatchCalldata(dests, funcs)));
    }

    // ============ Out-of-scope rejected (the #13 hole) ============

    function test_scope_outOfScopeTarget_rejected() public {
        _registerNarrow(1);
        // target2 IS policy-allowlisted; only the grant scope forbids it.
        _expectScopeRevert(executeCalldata(address(target2), _foo()));
    }

    function test_scope_outOfScopeSelector_rejected() public {
        _registerNarrow(1);
        // bar IS policy-allowlisted; only the grant scope forbids it.
        _expectScopeRevert(executeCalldata(address(target), _bar()));
    }

    function test_scope_outOfScopeTargetAndSelector_rejected() public {
        _registerNarrow(1);
        _expectScopeRevert(executeCalldata(address(target2), _bar()));
    }

    function test_scope_batchMixedTarget_rejected() public {
        _registerNarrow(1);
        address[] memory dests = new address[](2);
        bytes[] memory funcs = new bytes[](2);
        dests[0] = address(target);
        funcs[0] = _foo();
        dests[1] = address(target2); // smuggled second call
        funcs[1] = _foo();
        _expectScopeRevert(executeBatchCalldata(dests, funcs));
    }

    function test_scope_batchOutOfScopeFirst_rejected() public {
        _registerNarrow(1);
        address[] memory dests = new address[](2);
        bytes[] memory funcs = new bytes[](2);
        dests[0] = address(target2);
        funcs[0] = _foo();
        dests[1] = address(target);
        funcs[1] = _foo();
        _expectScopeRevert(executeBatchCalldata(dests, funcs));
    }

    function test_scope_batchMixedSelector_rejected() public {
        _registerNarrow(1);
        address[] memory dests = new address[](2);
        bytes[] memory funcs = new bytes[](2);
        dests[0] = address(target);
        funcs[0] = _foo();
        dests[1] = address(target);
        funcs[1] = _bar(); // same target, smuggled selector
        _expectScopeRevert(executeBatchCalldata(dests, funcs));
    }

    /// @notice The out-of-scope element must be caught at ANY batch
    ///         position (no first-element-only or last-element-only check).
    function test_scope_batchOutOfScopeAtEveryPosition_rejected() public {
        _registerNarrow(1);
        for (uint256 pos = 0; pos < 5; pos++) {
            address[] memory dests = new address[](5);
            bytes[] memory funcs = new bytes[](5);
            for (uint256 i = 0; i < 5; i++) {
                dests[i] = i == pos ? address(target2) : address(target);
                funcs[i] = _foo();
            }
            _expectScopeRevert(executeBatchCalldata(dests, funcs));
        }
    }

    /// @notice Nested execute: inner selector is the account's own
    ///         `execute` — must not launder an out-of-scope call.
    function test_scope_nestedExecute_rejected() public {
        _registerNarrow(1);
        bytes memory nested = executeCalldata(address(target2), _foo());
        _expectScopeRevert(executeCalldata(address(target), nested));
    }

    // ============ Malformed / undecodable callData: fail closed ============

    function test_scope_malformedCallData_failClosed() public {
        _registerNarrow(1);
        _expectScopeRevert(bytes("")); // empty
        _expectScopeRevert(hex"aabb"); // < 4 bytes
        _expectScopeRevert(hex"deadbeef"); // unknown execution shape
        // execute selector with truncated args
        _expectScopeRevert(abi.encodePacked(bytes4(0xb61d27f6), address(target)));
        // execute with empty inner call (value-only shape)
        _expectScopeRevert(executeCalldata(address(target), bytes("")));
        // execute with inner call shorter than a selector
        _expectScopeRevert(executeCalldata(address(target), hex"aabbcc"));
        // executeBatch selector with garbage args
        _expectScopeRevert(abi.encodePacked(bytes4(0x47e1da2a), hex"00"));
    }

    function test_scope_batchLengthMismatch_failClosed() public {
        _registerNarrow(1);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        uint256[] memory values = new uint256[](1);
        bytes[] memory funcs = new bytes[](1);
        funcs[0] = _foo();
        bytes memory cd =
            abi.encodeWithSelector(bytes4(0x47e1da2a), dests, values, funcs);
        _expectScopeRevert(cd);
    }

    function test_scope_batchEmptyInnerCall_failClosed() public {
        _registerNarrow(1);
        address[] memory dests = new address[](2);
        bytes[] memory funcs = new bytes[](2);
        dests[0] = address(target);
        funcs[0] = _foo();
        dests[1] = address(target);
        funcs[1] = bytes("");
        _expectScopeRevert(executeBatchCalldata(dests, funcs));
    }

    /// @notice An empty batch executes nothing; sponsoring it burns the
    ///         grant allowance for a no-op and has no in-scope call to
    ///         authorize against. Must fail closed for a grant-only user.
    function test_scope_emptyBatch_failClosed() public {
        _registerNarrow(1);
        address[] memory dests = new address[](0);
        bytes[] memory funcs = new bytes[](0);
        _expectScopeRevert(executeBatchCalldata(dests, funcs));
    }

    // ============ Replay / expiry / revoke still enforced ============

    function test_scope_replaySameSignature_rejected() public {
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.foo.selector,
            0.5 ether,
            7,
            block.timestamp + 1 days
        );
        bytes memory sig = _sign(g);
        auth.registerAuthorization(g, sig);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, uint256(7)
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_scope_expiredGrant_clampsValidUntilToPast() public {
        uint256 expiry = block.timestamp + 100;
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.foo.selector,
            0.5 ether,
            1,
            expiry
        );
        auth.registerAuthorization(g, _sign(g));
        vm.warp(expiry + 1);
        // Stored-state validation still runs, but validUntil is clamped
        // to the (past) grant expiry: EntryPoint rejects at inclusion.
        uint256 vd = _validate(_opWithCallData(user, executeCalldata(address(target), _foo())));
        assertEq(validUntilOf(vd), expiry);
        assertFalse(registry.isAuthorized(policyId, user));
    }

    function test_scope_registerExpiredGrant_rejected() public {
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.foo.selector,
            0.5 ether,
            1,
            block.timestamp // expiry <= now
        );
        bytes memory sig = _sign(g);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.ExpiredGrant.selector, block.timestamp)
        );
        auth.registerAuthorization(g, sig);
    }

    function test_scope_revokedGrant_inScopeOpRejected() public {
        _registerNarrow(1);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        _expectScopeRevert(executeCalldata(address(target), _foo()));
    }

    function test_scope_grantForOtherUser_doesNotAuthorize() public {
        _registerNarrow(1); // grant is for `user`
        PackedUserOperation memory op =
            _opWithCallData(user2, executeCalldata(address(target), _foo()));
        vm.expectRevert();
        _validate(op);
    }

    // ============ Subset rule at registration preserved ============

    function test_scope_registration_targetOutsidePolicy_rejected() public {
        MockTarget outsider = new MockTarget();
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(outsider),
            MockTarget.foo.selector,
            0.5 ether,
            1,
            block.timestamp + 1 days
        );
        bytes memory sig = _sign(g);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector,
                address(outsider),
                MockTarget.foo.selector
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_scope_registration_selectorOutsidePolicy_rejected() public {
        // payMe is not in the policy selector allowlist {foo, bar}.
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.payMe.selector,
            0.5 ether,
            1,
            block.timestamp + 1 days
        );
        bytes memory sig = _sign(g);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector,
                address(target),
                MockTarget.payMe.selector
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_scope_registration_maxCostAbovePolicy_rejected() public {
        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target),
            MockTarget.foo.selector,
            DEFAULT_MAX_SPEND_PER_TX + 1,
            1,
            block.timestamp + 1 days
        );
        bytes memory sig = _sign(g);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.MaxCostExceedsPolicy.selector,
                DEFAULT_MAX_SPEND_PER_TX + 1,
                DEFAULT_MAX_SPEND_PER_TX
            )
        );
        auth.registerAuthorization(g, sig);
    }

    // ============ Grant replacement re-scopes ============

    function test_scope_replacementNarrowsScope() public {
        // First grant: (target2, foo). Op to target2 validates.
        ScopedAuthorization.ScopedSponsorship memory g1 = _grantFor(
            policyId,
            address(paymaster),
            user,
            address(target2),
            MockTarget.foo.selector,
            0.5 ether,
            1,
            block.timestamp + 1 days
        );
        auth.registerAuthorization(g1, _sign(g1));
        _validate(_opWithCallData(user, executeCalldata(address(target2), _foo())));
        // Replacement grant (fresh nonce): (target, foo). The old scope
        // must die immediately; the new scope must work.
        _registerNarrow(2);
        _expectScopeRevert(executeCalldata(address(target2), _foo()));
        _validate(_opWithCallData(user, executeCalldata(address(target), _foo())));
    }

    // ============ Non-grant authorization paths unaffected ============

    /// @notice Registry-authorized user with NO grant keeps full
    ///         policy-allowlist access (scope check must not leak into
    ///         the registry path).
    function test_scope_registryOnlyUser_wideAccessPreserved() public {
        registry.authorizeUser(policyId, user2, 0);
        _validate(_opWithCallData(user2, executeCalldata(address(target2), _bar())));
    }

    /// @notice Dual-authorized user (registry grant AND narrow scoped
    ///         grant): the registry authorization is an independent,
    ///         sponsor/admin-issued authorization for the whole policy
    ///         allowlist, so out-of-grant-scope but in-policy calls
    ///         still validate. If the fix intends the scoped grant to
    ///         RESTRICT a dual-authorized user, this test is the
    ///         decision point — it will fail and the semantics must be
    ///         chosen explicitly, not by accident.
    function test_scope_dualAuthorized_registryScopePreserved() public {
        _registerNarrow(1);
        registry.authorizeUser(policyId, user, 0);
        _validate(_opWithCallData(user, executeCalldata(address(target2), _bar())));
    }

    // ============ Advisory path agrees with validation ============

    /// @notice `evaluateSponsorship` (SDK/dashboard eligibility) must
    ///         not advertise an out-of-scope call as sponsorable for a
    ///         grant-only user.
    function test_scope_evaluateSponsorship_agreesWithValidation() public {
        _registerNarrow(1);
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertTrue(eligible, "in-scope must be eligible");
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target2), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible, "out-of-scope target must be ineligible");
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.bar.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible, "out-of-scope selector must be ineligible");
    }

    // ============ Direct per-call read (fix interface) ============

    function test_scope_isAuthorizedScopedForCalls_direct() public {
        _registerNarrow(1);
        address[] memory targets = new address[](1);
        bytes4[] memory selectors = new bytes4[](1);
        targets[0] = address(target);
        selectors[0] = MockTarget.foo.selector;
        (bool granted, uint256 expiry) =
            auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertTrue(granted);
        assertEq(expiry, block.timestamp + 1 days);

        targets[0] = address(target2);
        (granted,) = auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertFalse(granted, "out-of-scope target");

        targets[0] = address(target);
        selectors[0] = MockTarget.bar.selector;
        (granted,) = auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertFalse(granted, "out-of-scope selector");

        // Empty and length-mismatched call lists fail closed.
        (granted,) = auth.isAuthorizedScopedForCalls(
            policyId, user, new address[](0), new bytes4[](0)
        );
        assertFalse(granted, "empty call list");
        (granted,) =
            auth.isAuthorizedScopedForCalls(policyId, user, targets, new bytes4[](0));
        assertFalse(granted, "length mismatch");

        // Registry-level per-call read agrees.
        targets[0] = address(target);
        selectors[0] = MockTarget.foo.selector;
        (granted,) = registry.getAuthorizationForCalls(policyId, user, targets, selectors);
        assertTrue(granted);
        targets[0] = address(target2);
        (granted,) = registry.getAuthorizationForCalls(policyId, user, targets, selectors);
        assertFalse(granted);
    }

    // ============ Dedicated-policy-per-scope pattern still works ============

    /// @notice The pre-fix mitigation (one narrow policy per scope) must
    ///         keep working after the fix: narrow policy + matching
    ///         grant validates in-scope, rejects everything else.
    function test_scope_dedicatedPolicyPerScope_stillWorks() public {
        GasPassPaymaster pm = freshPaymaster();
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        pol.paymaster = address(pm);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.foo.selector;
        pol.allowedSelectors = selectors;
        // allowedTargets stays {target} (defaultPolicy).
        bytes32 pid = registry.createPolicy(pol);
        registry.activatePolicy(pid);
        pm.setPolicyAllowed(pid, true);

        ScopedAuthorization.ScopedSponsorship memory g = _grantFor(
            pid,
            address(pm),
            user,
            address(target),
            MockTarget.foo.selector,
            0.5 ether,
            1,
            block.timestamp + 1 days
        );
        auth.registerAuthorization(g, _sign(g));

        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, pid);
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("dedicated-ok"));

        op.callData = executeCalldata(address(target), _bar());
        vm.expectRevert();
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("dedicated-bar"));

        op.callData = executeCalldata(address(target2), _foo());
        vm.expectRevert();
        validateAsEntryPointOnWithHash(pm, op, 0, keccak256("dedicated-target2"));
    }
}
