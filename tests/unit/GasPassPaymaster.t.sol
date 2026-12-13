// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget, MockRevertingRegistry} from "../helpers/GasPassHarness.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {ISponsorshipAdapter} from "../../contracts/ISponsorshipAdapter.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Unit + fuzz tests for GasPassPaymaster (ARCHITECTURE.md §2).
/// @dev Exercises all 11 ordered validatePaymasterUserOp checks, the
///      validity-window packing, postOp settlement (incl. reverted
///      UserOps, Invariant VIII), the ISponsorshipAdapter surface, and
///      the funding functions. EntryPoint calls are simulated by
///      pranking the MockEntryPoint address — there is no local
///      EntryPoint; full handleOps inclusion is a Phase 2 live test.
contract GasPassPaymasterTest is GasPassHarness {
    // Phase 8.5.13 (CH-43): stdstore bypass for the codeless-registry
    // state the setter now rejects — see
    // test_postOp_codelessRegistryEmitsAndSettles below.
    using stdStorage for StdStorage;
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        policyId = createActivePolicy(user);
    }

    // --- Happy path ---

    function test_validate_successReturnsContextAndWindow() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context, uint256 validationData) = validateAsEntryPoint(op, 0);
        (bytes32 pId, address sender, bytes32 userOpHash) =
            abi.decode(context, (bytes32, address, bytes32));
        assertEq(pId, policyId);
        assertEq(sender, user);
        assertEq(userOpHash, keccak256("userOp"));
        // validUntil = now + 900 (validityWindow), validAfter = 0.
        assertEq(validUntilOf(validationData), block.timestamp + 900);
        assertEq(validationData >> 208, 0); // validAfter
        assertEq(uint160(validationData), 0); // aggregator = 0
    }

    function test_validate_writesNoState() public {
        // Validation only CHECKS quota; it must not deduct anything.
        PackedUserOperation memory op = buildUserOp(user, policyId);
        validateAsEntryPoint(op, 0);
        assertEq(registry.getUserSpent(policyId, user), 0);
        assertEq(registry.getPolicySpent(policyId), 0);
    }

    function test_validate_validUntilClampedToPolicyExpiry() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.expiry = block.timestamp + 100; // sooner than now + 900
        // Phase 8.5.8 (U-7, 1:1; 8.5.6 §9 change 1, bound once,
        // forever): setUp already bound policyId to this paymaster,
        // and revoking it no longer releases the binding — so the
        // policy under test lives on a FRESH per-policy unit (the
        // B-1:1 replacement flow), not on this paymaster.
        GasPassPaymaster paymaster2 = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(freshDefender()),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(paymaster2), 100 ether);
        paymaster2.depositToEntryPoint(10 ether);
        p.paymaster = address(paymaster2);
        bytes32 id = createActivePolicyFrom(p, user);
        paymaster2.setPolicyAllowed(id, true);
        vm.prank(address(entryPoint));
        (bytes memory context, uint256 validationData) = paymaster2.validatePaymasterUserOp(
            buildUserOpForPaymaster(address(paymaster2), user, id), keccak256("expiry-clamp"), 0
        );
        assertEq(validUntilOf(validationData), block.timestamp + 100);
        assertEq(abi.decode(context, (bytes32)), id);
    }

    function test_validate_validUntilClampedToAuthExpiry() public {
        registry.authorizeUser(policyId, user, block.timestamp + 50);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user, policyId), 0);
        assertEq(validUntilOf(validationData), block.timestamp + 50);
    }

    function test_postOp_recordsSpendAndCounts() public {
        // Finding 1 (Phase 7): the settled cost is the actual cost PLUS
        // the postOp gas reserve (650k gas x 1 gwei = 0.00065 ether).
        sponsoredUserOp(user, policyId, 0, 0.01 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.01065 ether);
        assertEq(registry.getPolicySpent(policyId), 0.01065 ether);
        assertEq(registry.getTotalSpent(), 0.01065 ether);
        assertEq(registry.getUserTxCount(policyId, user), 1);
        assertEq(registry.getDailySpent(policyId, user), 0.01065 ether);
        assertEq(defender.getTotalSpent(), 0.01065 ether);
    }

    function test_postOp_revertedUserOpStillCharged() public {
        // Invariant VIII: a reverted sponsored UserOp still costs the
        // sponsor gas, and the spend is still recorded.
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opReverted, context, 0.02 ether);
        // Settled = 0.02 actual + 0.00065 postOp reserve (Finding 1).
        assertEq(registry.getUserSpent(policyId, user), 0.02065 ether);
        assertEq(registry.getUserTxCount(policyId, user), 1);
    }

    function test_postOp_idempotentPerUserOpHash() public {
        // The EntryPoint may retry postOp with mode postOpReverted; the
        // second call must not double-count.
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.01 ether);
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, 0.01 ether);
        // Settled once: 0.01 actual + 0.00065 postOp reserve (Finding 1).
        assertEq(registry.getUserSpent(policyId, user), 0.01065 ether);
        assertEq(registry.getUserTxCount(policyId, user), 1);
        assertTrue(paymaster.settled(keccak256("userOp")));
    }

    function test_postOp_onlyEntryPoint() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        vm.expectRevert(GasPassPaymaster.CallerNotEntryPoint.selector);
        paymaster.postOp(PostOpMode.opSucceeded, context, 0.01 ether, 1 gwei);
    }

    function test_postOp_neverRevertsOnRevertingRegistry() public {
        // postOp must never revert on the success path: registry calls
        // are try/catch'd. Point a fresh paymaster at a registry contract
        // whose recordSpend always reverts.
        MockRevertingRegistry badRegistry = new MockRevertingRegistry();
        GasPassPaymaster broken = new GasPassPaymaster(
            address(entryPoint), address(badRegistry), address(0), address(0), address(this), address(0), 900
        );
        bytes memory context = abi.encode(policyId, user, keccak256("x"));
        vm.prank(address(entryPoint));
        // Must not revert even though recordSpend reverts.
        broken.postOp(PostOpMode.opSucceeded, context, 0.01 ether, 1 gwei);
    }

    /// @notice The paymaster guards codeless dependencies explicitly
    ///         (address.code.length checks, header 9): with a registry
    ///         that is a non-contract address, postOp does NOT call it —
    ///         it emits SpendRecordFailed and settles normally. (An
    ///         earlier build without the guard reverted here; the guard
    ///         is what the current code does. The registry's
    ///         checkEntitlement uses the same guard pattern since the
    ///         Phase 3.1 remediation — see the registry test
    ///         `test_checkEntitlement_returnsFalseOnNonContractToken`.)
    function test_postOp_codelessRegistryEmitsAndSettles() public {
        // Phase 8.5.10 (CH-43): the constructor now rejects a
        // codeless registry — construct valid, then swap the pointer
        // while unbound+unfunded (the freeze engages only once
        // bound+funded).
        // Phase 8.5.13 (CH-43): the setter now rejects codeless
        // addresses too, so the swap is a direct slot write (test-only
        // bypass — no public path can wire it anymore). The downstream
        // assertion below (postOp emits SpendRecordFailed and settles)
        // is unchanged.
        GasPassPaymaster broken = new GasPassPaymaster(
            address(entryPoint), address(registry), address(0), address(0), address(this), address(0), 900
        );
        stdstore.target(address(broken)).sig("registry()").checked_write(address(0xB0B));
        bytes memory context = abi.encode(policyId, user, keccak256("x"));
        vm.prank(address(entryPoint));
        // Must not revert even though the registry has no code.
        broken.postOp(PostOpMode.opSucceeded, context, 0.01 ether, 1 gwei);
        assertTrue(broken.settled(keccak256("x")));
    }

    // --- Check 1: liveness / pause ---

    function test_validate_revertsWhenPaymasterPaused() public {
        paymaster.pause();
        vm.expectRevert(GasPassPaymaster.PaymasterPaused.selector);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
        paymaster.unpause();
        validateAsEntryPoint(buildUserOp(user, policyId), 0); // works again
    }

    function test_validate_revertsWhenDefenderPausedOrTripped() public {
        defender.pauseAll();
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
        defender.unpauseAll();

        defender.tripCircuitBreaker("test");
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    /// @notice Phase 8.4 follow-up (F-GUARD-1): the guardian may PAUSE
    ///         but may NOT unpause — `unpause()` is owner-only, so a
    ///         compromised guardian cannot undo an owner-placed pause.
    ///         (Pre-fix this test asserted the guardian COULD unpause;
    ///         that was the finding, not the intended behaviour.)
    function test_pause_guardianMayPauseNotUnpause() public {
        vm.prank(guardian);
        paymaster.pause();
        assertTrue(paymaster.paused());

        // Guardian unpause reverts; the pause stands.
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, guardian));
        paymaster.unpause();
        assertTrue(paymaster.paused());

        // Owner unpauses.
        paymaster.unpause();
        assertFalse(paymaster.paused());

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        paymaster.pause();
    }

    // --- Check 2: caller is EntryPoint ---

    function test_validate_revertsWhenCallerNotEntryPoint() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        vm.expectRevert(GasPassPaymaster.CallerNotEntryPoint.selector);
        paymaster.validatePaymasterUserOp(op, keccak256("userOp"), 0);
    }

    // --- Parse errors (before check 1) ---

    function test_validate_revertsOnBadPaymasterAndDataLength() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        op.paymasterAndData = new bytes(10);
        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(op, 0);
    }

    function test_validate_revertsOnWrongPaymasterInData() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        bytes memory bad = abi.encodePacked(address(0xBAD), uint128(50_000), uint128(50_000), policyId);
        op.paymasterAndData = bad;
        // Legacy format is off by default on a fresh deployment, so the
        // 84-byte payload is rejected before the paymaster-address check.
        vm.expectRevert(GasPassPaymaster.InvalidPaymasterData.selector);
        validateAsEntryPoint(op, 0);
    }

    // --- Checks 3-5: policy / authorization / entitlement ---

    function test_validate_revertsWhenPolicyPaused() public {
        registry.pausePolicy(policyId);
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId));
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_validate_revertsWhenPolicyRevoked() public {
        registry.revokePolicy(policyId);
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, policyId));
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    /// @notice Phase 8.3 (R3): an EXPIRED policy no longer reverts at
    ///         validation — the stored status is still ACTIVE, and the
    ///         expiry is enforced by the `validUntil` clamp instead.
    ///         Validation returns a `validUntil` AT the (past) expiry,
    ///         so the EntryPoint rejects inclusion past it (AA32) and
    ///         the op can never execute after expiry. A PAUSED or
    ///         REVOKED policy still reverts `PolicyNotActive` (stored
    ///         status — see `test_validate_revertsWhenPolicyPaused` /
    ///         `...Revoked`).
    function test_validate_expiredPolicyClampsValidUntilToExpiry() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.expiry = block.timestamp + 100;
        // Phase 8.5.8 (U-7, 1:1): setUp already bound policyId to
        // this paymaster — the policy under test lives on a FRESH
        // per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.warp(block.timestamp + 101);
        (, uint256 validationData) =
            validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
        // validUntil is clamped to the (already past) policy expiry:
        // the op is unusable — the EntryPoint rejects it at inclusion
        // (AA32) — without the paymaster executing TIMESTAMP.
        assertEq(validUntilOf(validationData), p.expiry);
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    function test_validate_revertsWhenPolicyBoundToAnotherPaymaster() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(0x9A7);
        // Raw registry calls, NOT createActivePolicyFrom: the harness
        // helper allowlists the policy on THIS paymaster (Phase 8.5,
        // 8.5-CRIT-2), and allowlisting a policy bound to ANOTHER
        // paymaster reverts — so a foreign-bound policy cannot be set
        // up through the helper. The validation check itself is what
        // this test proves (see the harness note on createActivePolicy).
        bytes32 id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WrongPaymasterBound.selector, id, address(paymaster), address(0x9A7)
            )
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    function test_validate_revertsWhenUserNotAuthorized() public {
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user2)
        );
        validateAsEntryPoint(buildUserOp(user2, policyId), 0);
    }

    function test_validate_revertsAfterAuthorizationRevoked() public {
        registry.revokeAuthorization(policyId, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    function test_validate_revertsWhenEntitlementMissing() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit (see
        // `test_validate_expiredPolicyClampsValidUntilToExpiry`).
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);

        nft.mintEntitlement(user, 1, 1);
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0); // now passes
    }

    // --- Check 6: allowlist ---

    function test_validate_revertsOnDisallowedTarget() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        op.callData = executeCalldata(address(target2), inner); // target2 not allowlisted
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(target2))
        );
        validateAsEntryPoint(op, 0);
    }

    function test_validate_revertsOnDisallowedSelector() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        bytes memory inner = abi.encodeWithSelector(MockTarget.payMe.selector);
        op.callData = executeCalldata(address(target), inner); // payMe not allowlisted
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.SelectorNotAllowed.selector, MockTarget.payMe.selector
            )
        );
        validateAsEntryPoint(op, 0);
    }

    function test_validate_rejectsProtectedTargetsEvenIfAllowlisted() public {
        // Defence in depth: the paymaster, registry, EntryPoint and
        // stream controller can NEVER be allowlisted, even by an admin.
        // Phase 8.5.8 (U-7, 1:1): the policy under test lives on a
        // FRESH per-policy unit, so the protected paymaster target
        // is THAT unit's own address (the check rejects
        // `address(this)`), not the harness paymaster's.
        GasPassPaymaster pm2 = freshPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(pm2);
        p.allowedTargets = targets;
        p.paymaster = address(pm2);
        bytes32 id = createActivePolicyFrom(p, user);
        pm2.setPolicyAllowed(id, true);

        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        bytes memory inner = abi.encodeWithSelector(bytes4(0x12345678));
        op.callData = executeCalldata(address(pm2), inner);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(pm2))
        );
        validateAsEntryPointOn(pm2, op, 0);

        op.callData = executeCalldata(address(registry), inner);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(registry))
        );
        validateAsEntryPointOn(pm2, op, 0);
    }

    function test_validate_rejectsUnknownExecutionShape() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        op.callData = abi.encodeWithSelector(bytes4(0xdeadbeef), uint256(1));
        vm.expectRevert(GasPassPaymaster.UnknownExecutionShape.selector);
        validateAsEntryPoint(op, 0);

        op.callData = new bytes(2); // < 4 bytes
        vm.expectRevert(GasPassPaymaster.UnknownExecutionShape.selector);
        validateAsEntryPoint(op, 0);
    }

    function test_validate_rejectsEmptyInnerCalldata() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        op.callData = executeCalldata(address(target), "");
        vm.expectRevert(GasPassPaymaster.EmptyCallData.selector);
        validateAsEntryPoint(op, 0);
    }

    function test_validate_batchAllowlistChecksEveryCall() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target2); // second call disallowed
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.foo.selector);
        op.callData = executeBatchCalldata(dests, funcs);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(target2))
        );
        validateAsEntryPoint(op, 0);

        // All-allowed batch passes.
        dests[1] = address(target);
        op.callData = executeBatchCalldata(dests, funcs);
        validateAsEntryPoint(op, 0);
    }

    function test_validate_batchLengthMismatchReverts() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](1);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        // abi.decode of mismatched arrays reverts inside _extractCalls.
        op.callData = abi.encodeWithSelector(
            bytes4(0x47e1da2a), dests, new uint256[](2), funcs
        );
        vm.expectRevert();
        validateAsEntryPoint(op, 0);
    }

    function test_validate_emptyAllowlistDeniesEverything() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.allowedTargets = new address[](0);
        p.allowedSelectors = new bytes4[](0);
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.TargetNotAllowed.selector, address(target))
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    // --- Check 7: gas bound (the Pharos-critical check) ---

    function test_validate_gasBound_exactlyAtCapPasses() public {
        // call 300_000 + verification 150_000 + preVerification 50_000
        // == maxGasPerTx 500_000 exactly: the boundary passes.
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 300_000, 150_000, 50_000, 1 gwei, 1 gwei
        );
        validateAsEntryPoint(op, 0);
    }

    function test_validate_gasBound_oneOverCapReverts() public {
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 300_001, 150_000, 50_000, 1 gwei, 1 gwei
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GasBoundExceeded.selector, uint256(500_001), uint256(500_000)
            )
        );
        validateAsEntryPoint(op, 0);
    }

    function test_validate_gasBound_componentCaps() public {
        // Sum is within the total but the call component exceeds its cap.
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 300_001, 100_000, 20_000, 1 gwei, 1 gwei
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.CallGasLimitExceeded.selector, uint256(300_001), uint256(300_000)
            )
        );
        validateAsEntryPoint(op, 0);

        op = buildUserOpWithGas(user, policyId, 100_000, 150_001, 20_000, 1 gwei, 1 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.VerificationGasLimitExceeded.selector,
                uint256(150_001),
                uint256(150_000)
            )
        );
        validateAsEntryPoint(op, 0);

        op = buildUserOpWithGas(user, policyId, 100_000, 100_000, 50_001, 1 gwei, 1 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.PreVerificationGasExceeded.selector, uint256(50_001), uint256(50_000)
            )
        );
        validateAsEntryPoint(op, 0);
    }

    function test_validate_gasBound_hugeCallGasLimitReverts() public {
        // Attack Arena #3: an attacker sets an enormous callGasLimit so
        // the sponsor would be charged the full limit on Pharos.
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 2_000_000, 100_000, 20_000, 1 gwei, 1 gwei
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GasBoundExceeded.selector, uint256(2_120_000), uint256(500_000)
            )
        );
        validateAsEntryPoint(op, 0);
    }

    // --- Check 8: quota / spend ---

    function test_validate_maxSpendPerTxEnforced() public {
        // Worst-case cost = (220_000 + 300_000 + 650_000) * maxFeePerGas
        // (Finding 1/2: harness declares 300k/650k pm gas, floored).
        // At 1 gwei: 1_170_000 gwei = 0.00117 ether < 1 ether cap: passes.
        // At 1 ether/gas: 1_170_000 ether > 1 ether cap: reverts.
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 100_000, 100_000, 20_000, 1 ether, 1 ether
        );
        vm.expectRevert();
        validateAsEntryPoint(op, 0);
    }

    function test_validate_insufficientQuotaReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 0.0001 ether; // tiny quota
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        // Worst case at 1 gwei: 1_170_000 gwei = 0.00117 ether > 0.0001.
        vm.expectRevert();
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_validate_insufficientDailySpendReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = 0.0002 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        // First UserOp: 0.00117 ether worst case > 0.0002 daily limit.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, uint256(1_170_000 gwei), uint256(0.0002 ether)
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_validate_quotaDrainsAfterSpends() public {
        SponsorshipPolicy memory p = defaultPolicy();
        // Cap sized for 3 settled ops (3 x 0.00097 = 0.00291) with
        // 0.00059 left — still below one more worst case (0.00117),
        // so the 4th validation fails. (Phase 8.5.1: the 650k floor
        // raised settled-per-op 0.00092 -> 0.00097, so the old 0.003
        // cap admitted only 2 validations, not 3.)
        p.perUserCap = 0.0035 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        // Each sponsored UserOp settles 0.00097 ether at 1 gwei
        // (0.00032 actual + 0.00065 postOp reserve, Finding 1);
        // settle 3 of them (0.00291 ether spent, 0.00059 left).
        for (uint256 i = 0; i < 3; i++) {
            sponsoredUserOpOn(pm2, user, id, 0, 0.00032 ether);
        }
        assertEq(registry.getRemainingQuota(id, user), 0.00059 ether);
        // A 4th UserOp needs 0.00117 ether worst-case > 0.00059 remaining.
        vm.expectRevert();
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    // --- Check 9: budget ---

    function test_validate_insufficientBudgetReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = 0.0001 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.expectRevert();
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_validate_globalCapViaDefender() public {
        defender.setGlobalSpendCap(0.0001 ether);
        // Worst-case cost for the default op: (100k call + 100k verif +
        // 20k preVerif + 300k pmVerif + 650k pmPostOp) * 1 gwei = 1_170_000 gwei.
        uint256 worstCase = (100_000 + 100_000 + 20_000 + 300_000 + 650_000) * 1 gwei;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, worstCase)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    // --- Check 10: rate limits ---

    function test_validate_rateLimitedByTxCountCap() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.txCountCap = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        sponsoredUserOpOn(pm2, user, id, 0, 0.00032 ether);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    function test_validate_rateLimitedByDailyTxLimit() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailyTxLimit = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        sponsoredUserOpOn(pm2, user, id, 0, 0.00032 ether);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0);
    }

    // --- ISponsorshipAdapter ---

    function test_adapter_mechanismIdAndLive() public {
        assertEq(paymaster.mechanismId(), "erc4337-paymaster-v0.7");
        assertTrue(paymaster.isLive()); // funded deposit, not paused
        paymaster.pause();
        assertFalse(paymaster.isLive());
        paymaster.unpause();
        assertTrue(paymaster.isLive());
    }

    function test_adapter_isLiveFalseWhenDepositEmpty() public {
        GasPassPaymaster unfunded = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            address(0),
            900
        );
        assertFalse(unfunded.isLive()); // no EntryPoint deposit
    }

    function test_adapter_sponsorAlwaysReverts() public {
        vm.expectRevert(GasPassPaymaster.DirectSponsorshipNotSupported.selector);
        paymaster.sponsor(user, abi.encode(policyId));
    }

    function test_adapter_evaluateSponsorship() public {
        (bool eligible, uint256 maxGas, bytes memory data) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertTrue(eligible);
        assertEq(maxGas, DEFAULT_MAX_GAS_PER_TX);
        assertEq(abi.decode(data, (bytes32)), policyId);

        // Over the gas bound: ineligible.
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 600_000, abi.encode(policyId)
        );
        assertFalse(eligible);

        // Unauthorized user: ineligible.
        (eligible,,) = paymaster.evaluateSponsorship(
            user2, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible);

        // Bad context length: ineligible.
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, new bytes(10)
        );
        assertFalse(eligible);

        // Paused: ineligible.
        paymaster.pause();
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible);
    }

    function test_adapter_evaluateSponsorship_costCheckWithGasPrice() public {
        // With a visible gas price, the cost checks run.
        vm.txGasPrice(1 ether); // absurd price: worst case explodes
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible);
        vm.txGasPrice(0);
    }

    // --- Funding ---

    function test_funding_depositAndWithdraw() public {
        assertEq(paymaster.getDeposit(), 10 ether);
        vm.deal(address(paymaster), 5 ether);
        paymaster.depositToEntryPoint(2 ether);
        assertEq(paymaster.getDeposit(), 12 ether);
        assertEq(entryPoint.deposits(address(paymaster)), 12 ether);

        // Phase 8.5.8 (U-7, §6.6; 8.5.6 §9 change 10): discretionary
        // withdrawals pay ONLY the custody recipient (the bound
        // policy's sponsor) — structurally, by construction: there
        // is no `to` parameter to misuse (see U7FundingLedgerTest).
        // setUp already bound policyId, so custody is `sponsor`.
        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(paymaster.getDeposit(), 11 ether);
        assertEq(sponsor.balance, 1 ether);
    }

    /// @notice Phase 8.3 (Phase 4): the mock EntryPoint now enforces
    ///         the canonical stake lifecycle — `withdrawStake` before
    ///         the unstake delay has passed reverts ("Stake withdrawal
    ///         is not due"), exactly like the canonical `StakeManager`.
    ///         The withdrawal succeeds only after warping past the delay.
    function test_funding_stakeLifecycle() public {
        vm.deal(address(paymaster), 5 ether);
        paymaster.addStake{value: 1 ether}(3600);
        assertEq(entryPoint.stakes(address(paymaster)), 1 ether);
        paymaster.unlockStake();
        // Phase 8.5.8 (U-7, §6.6; 8.5.6 §9 change 11): stake
        // withdrawal pays ONLY the custody recipient — setUp already
        // bound policyId, so custody is the sponsor (the test
        // contract itself cannot receive ETH).
        // Too early: the delay has not passed — fail closed.
        vm.expectRevert("Stake withdrawal is not due");
        paymaster.withdrawStake();
        // After the delay: withdrawal succeeds.
        vm.warp(block.timestamp + 3600);
        paymaster.withdrawStake();
        assertEq(entryPoint.stakes(address(paymaster)), 0);
        assertEq(sponsor.balance, 1 ether);
    }

    function test_funding_onlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.depositToEntryPoint(1 ether);
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.withdrawNative(1 ether);
    }

    function test_constructor_rejectsBadParams() public {
        vm.expectRevert(GasPassPaymaster.ZeroAddress.selector);
        new GasPassPaymaster(
            address(0), address(registry), address(0), address(0), address(this), address(0), 900
        );
        vm.expectRevert(GasPassPaymaster.ZeroAddress.selector);
        new GasPassPaymaster(
            address(entryPoint), address(0), address(0), address(0), address(this), address(0), 900
        );
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.InvalidValidityWindow.selector, 59));
        new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(0),
            address(0),
            address(this),
            address(0),
            59
        );
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InvalidValidityWindow.selector, 3601)
        );
        new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(0),
            address(0),
            address(this),
            address(0),
            3601
        );
    }

    // --- Config ---

    function test_config_settersOnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.setRegistry(address(registry));
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.setDefender(address(0));
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.setStreamController(address(0));
        vm.prank(attacker);
        vm.expectRevert();
        paymaster.setGuardian(attacker);
    }

    // --- Fuzz: gas bound (Invariant III / IX) ---

    /// @notice For fuzzed gas limits, validation fails with the gas-bound
    ///         error exactly when the declared limits exceed the policy.
    function testFuzz_validate_gasBound(uint256 callGas, uint256 verGas, uint256 preGas) public {
        callGas = bound(callGas, 0, 2_000_000);
        verGas = bound(verGas, 0, 2_000_000);
        preGas = bound(preGas, 0, 2_000_000);
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, callGas, verGas, preGas, 1 gwei, 1 gwei
        );
        uint256 total = callGas + verGas + preGas;
        bool overTotal = total > DEFAULT_MAX_GAS_PER_TX;
        bool overCall = callGas > DEFAULT_MAX_CALL_GAS;
        bool overVer = verGas > DEFAULT_MAX_VERIFICATION_GAS;
        bool overPre = preGas > DEFAULT_MAX_PRE_VERIFICATION_GAS;
        if (overTotal || overCall || overVer || overPre) {
            vm.expectRevert();
            validateAsEntryPoint(op, 0);
        } else {
            // Within every bound: validation passes (quota is generous).
            validateAsEntryPoint(op, 0);
        }
    }

    /// @notice Worst-case cost scales with maxFeePerGas: at a high enough
    ///         fee the same UserOp exceeds maxSpendPerTx.
    function testFuzz_validate_spendBoundScalesWithFee(uint256 feePerGas) public {
        feePerGas = bound(feePerGas, 1, 10_000 gwei);
        PackedUserOperation memory op = buildUserOpWithGas(
            user, policyId, 100_000, 100_000, 20_000, feePerGas, feePerGas
        );
        // worstCase = max(0, (220_000 + 300_000 + 650_000) * fee) = 1_170_000 * fee.
        uint256 worst = 1_170_000 * feePerGas;
        if (worst > DEFAULT_MAX_SPEND_PER_TX) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    GasPassPaymaster.MaxSpendPerTxExceeded.selector, worst, DEFAULT_MAX_SPEND_PER_TX
                )
            );
            validateAsEntryPoint(op, 0);
        } else if (worst > DEFAULT_PER_USER_CAP) {
            vm.expectRevert();
            validateAsEntryPoint(op, 0);
        } else {
            validateAsEntryPoint(op, 0);
        }
    }

    /// @notice maxCost from the EntryPoint dominates when it is larger
    ///         than the locally computed worst case.
    /// @dev Phase 8.5.8 (O-E1): the mock deposit is debited by
    ///      `maxCost` first — the real EntryPoint debits the prefund
    ///      BEFORE `validatePaymasterUserOp`, and the two-sided
    ///      funding check observes `E_p - D_live - maxCost`. Without
    ///      the debit the prank would present a phantom surplus and
    ///      halt with `UnaccountedSurplus` for any `maxCost > δ`,
    ///      masking the `MaxSpendPerTxExceeded` this test proves.
    ///      (The debit is clamped to the deposit by the mock; the
    ///      fuzz bound keeps `maxCost` below the 10-ether deposit.)
    function testFuzz_validate_maxCostDominates(uint256 maxCost) public {
        maxCost = bound(maxCost, 0, 5 ether);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        uint256 localWorst = 1_170_000 * 1 gwei; // 0.00117 ether
        uint256 worst = maxCost > localWorst ? maxCost : localWorst;
        entryPoint.charge(address(paymaster), maxCost);
        if (worst > DEFAULT_MAX_SPEND_PER_TX) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    GasPassPaymaster.MaxSpendPerTxExceeded.selector, worst, DEFAULT_MAX_SPEND_PER_TX
                )
            );
            validateAsEntryPoint(op, maxCost);
        } else {
            validateAsEntryPoint(op, maxCost);
        }
    }
}
