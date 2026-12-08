// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @notice ERC-1155-shaped token that exposes `balanceOf` but NOT
///         `tokenExpiry` — i.e. a generic ERC-1155, not a GasPassNFT.
///         Used to prove the registry fails closed on an entitlement
///         token whose expiry cannot be verified.
contract MockERC1155NoExpiry {
    function balanceOf(address, uint256) external pure returns (uint256) {
        return 1;
    }
}

/// @title RemediationEntitlement — Phase 3.1 regression tests, Defects 3 + 4
/// @notice Every test in this file FAILS on the pre-remediation code and
///         PASSES on the fixed code:
///         - Defect 3 (pre-fix): `checkEntitlement` REVERTED on a
///           non-contract / unsupported token address instead of returning
///           false — the try/catch around `balanceOf` cannot catch the
///           extcodesize check solc emits for a codeless target.
///         - Defect 4 (pre-fix): `checkEntitlement` read only
///           `balanceOf > 0` and never read `tokenExpiry`, so an expired
///           entitlement kept sponsoring.
///         Phase 8.3 (R2) mechanism change, property unchanged:
///         `checkEntitlement` is now TIMESTAMP-free by design (stored
///         status + balance only), so an expired-but-held token still
///         returns TRUE there. Expiry is enforced by the `validUntil`
///         clamp in paymaster validation instead: after expiry the
///         validation returns a PAST `validUntil`, so the EntryPoint
///         rejects the op at inclusion (AA32). The Defect 4 tests
///         below assert the clamp, not the old boolean — an expired
///         entitlement still cannot sponsor.
///         Boundary convention (fixed code, documented in
///         `GasPassRegistry.checkEntitlement`): expiry is EXCLUSIVE —
///         the entitlement is valid THROUGH its expiry timestamp
///         (`block.timestamp == tokenExpiry` is still valid) and expires
///         at `tokenExpiry + 1`, matching policy expiry, authorization
///         expiry, and `GasPassNFT.isExpired`.
contract RemediationEntitlementTest is GasPassHarness {
    function setUp() public {
        deploySystem();
    }

    /// @notice Token-gated policy for `user` on token ID 1.
    function _tokenGatedPolicy() internal returns (bytes32 id) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        id = createActivePolicyFrom(p, user);
    }

    /// @notice Point ONE policy's entitlement token at `token` via
    ///         `updatePolicy` (Phase 8.5.9, CH-34: the GLOBAL pointer
    ///         is one-time, so a per-policy pointer is the only way to
    ///         aim a policy at a different token). Changing the token
    ///         is a loosening, so the policy is paused first and
    ///         reactivated after.
    function _setPolicyToken(bytes32 id, address token) internal {
        registry.pausePolicy(id);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.entitlementToken = token;
        registry.updatePolicy(id, upd);
        registry.activatePolicy(id);
    }

    // ============ Defect 3: entitlement check must not revert ============

    /// @notice Wrong token #1: the entitlement token is a plain EOA
    ///         (misconfigured address). Pre-fix this REVERTED; now it
    ///         returns false, and the paymaster rejects the UserOp with
    ///         the clean EntitlementInvalid error instead of a raw revert.
    function test_regression_defect3_eoaTokenReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        _setPolicyToken(id, address(0xE0A));
        assertFalse(registry.checkEntitlement(id, user));

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);
    }

    /// @notice Nonexistent / wrong token #2: the entitlement token is a
    ///         live contract that is NOT an ERC-1155 at all (no
    ///         `balanceOf`). Pre-fix this returned false only via the
    ///         try/catch — kept here as a regression guard that the
    ///         code-length guard did not disturb the reverting-call path.
    function test_regression_defect3_nonERC1155ContractReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        _setPolicyToken(id, address(target)); // MockTarget: no balanceOf
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Wrong token #3: a token that HAS a balance but does NOT
    ///         expose `tokenExpiry` (generic ERC-1155, not a GasPassNFT).
    ///         Its expiry cannot be verified, so it is unsupported and
    ///         must fail closed — even though balanceOf returns 1.
    ///         Pre-fix this returned TRUE (balance only, no expiry read).
    function test_regression_defect3_balanceOfOnlyTokenReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        _setPolicyToken(id, address(new MockERC1155NoExpiry()));
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Wrong token #4: the user holds a balance of a DIFFERENT
    ///         token ID than the policy requires. No balance of the
    ///         required ID means no entitlement.
    function test_regression_defect3_wrongTokenIdReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 2, 1); // holds token 2, policy wants token 1
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Unauthorized owner: the user HOLDS the entitlement but was
    ///         never authorized under the policy. Possession alone is
    ///         never sufficient.
    function test_regression_defect3_unauthorizedHolderReturnsFalse() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        bytes32 id = registry.createPolicy(p);
        registry.activatePolicy(id);
        // Deliberately NOT authorizing `user` under this policy.
        nft.mintEntitlement(user, 1, 1);
        assertFalse(registry.checkEntitlement(id, user));
    }

    // ============ Defect 4: NFT expiry must end sponsorship ============

    /// @notice Expired NFT: mint, set an expiry, warp past it.
    ///         Pre-fix `checkEntitlement` still returned TRUE (balance
    ///         only); now it returns false.
    /// @notice Phase 8.3 (R2): `checkEntitlement` is now TIMESTAMP-free
    ///         by design — it answers only stored status + balance, so
    ///         an expired (but still held) token still returns TRUE
    ///         here. Expiry is enforced by the `validUntil` CLAMP in
    ///         validation instead: `checkEntitlementWithExpiry` returns
    ///         `(true, expiry)`, and once wall-clock time passes the
    ///         expiry, validation returns a `validUntil` AT the (past)
    ///         expiry — the op is unusable, because the EntryPoint
    ///         rejects inclusion past `validUntil` (AA32). The security
    ///         property is unchanged (an expired entitlement cannot
    ///         sponsor); only the enforcement point moved, so that no
    ///         validation read executes TIMESTAMP.
    function test_regression_defect4_expiredEntitlementClampsValidUntil() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 start = vm.getBlockTimestamp();
        nft.setTokenExpiry(1, start + 100);
        assertTrue(registry.checkEntitlement(id, user)); // valid for now

        vm.warp(start + 101);
        // Stored status + balance still true — but the expiry is
        // visible to the clamp, and validation returns a past
        // validUntil: the op cannot be included (AA32).
        (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(id, user);
        assertTrue(entitled);
        assertEq(tokenExpiry, start + 100);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(validationData), start + 100);
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    /// @notice Boundary time (Phase 8.3, R2): at EXACTLY `tokenExpiry`
    ///         the entitlement is still valid (exclusive boundary);
    ///         one second later it is expired. Same convention as
    ///         policy/authorization expiry. Enforcement is now the
    ///         `validUntil` clamp: at exactly the expiry second the
    ///         clamp is AT the expiry (the op is still includable at
    ///         that second — AA32 boundary); one second past, the
    ///         clamp is in the past and the op is unusable.
    function test_regression_defect4_boundaryAtExpiryStillValid() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        vm.warp(expiry); // exactly at expiry: still valid
        (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(id, user);
        assertTrue(entitled);
        assertEq(tokenExpiry, expiry);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(validationData), expiry);

        vm.warp(expiry + 1); // one second past: expired
        (entitled, tokenExpiry) = registry.checkEntitlementWithExpiry(id, user);
        assertTrue(entitled); // stored status unchanged — the clamp enforces
        assertEq(tokenExpiry, expiry);
        (, validationData) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        assertLt(validUntilOf(validationData), block.timestamp);
    }

    /// @notice Paymaster validation path (Phase 8.3, R2): an expired
    ///         entitlement is cut off by the `validUntil` clamp, NOT
    ///         by a revert — validation returns `validUntil ==
    ///         tokenExpiry` (in the past), so the EntryPoint rejects
    ///         the op at inclusion (AA32) — and by the advisory
    ///         `evaluateSponsorship` (eligible=false), while validation
    ///         still passes at exactly the expiry second.
    function test_regression_defect4_paymasterRejectsExpiredEntitlement() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        // At exactly expiry: validation passes, advisory says eligible.
        vm.warp(expiry);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(id)
        );
        assertTrue(eligible);

        // One second past expiry: validation returns a PAST validUntil
        // (op unusable — AA32), advisory says no.
        vm.warp(expiry + 1);
        (, validationData) = validateAsEntryPoint(buildUserOp(user, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        assertLt(validUntilOf(validationData), block.timestamp);
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(id)
        );
        assertFalse(eligible);
    }

    /// @notice Transferred-then-expired NFT: the entitlement is gifted to
    ///         a second wallet BEFORE expiry (legal transfer), the second
    ///         wallet is authorized, then expiry passes. The new holder
    ///         must be cut off too — expiry travels with the token type
    ///         and a transfer neither resets nor extends it — and a
    ///         transfer attempted AFTER expiry must revert.
    function test_regression_defect4_transferredThenExpiredClampsValidUntil() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        // Transfer before expiry: legal, and expiry is unchanged by it.
        vm.prank(user);
        nft.gift(user2, 1, 1);
        assertEq(nft.tokenExpiry(1), expiry);
        registry.authorizeUser(id, user2, 0);
        assertTrue(registry.checkEntitlement(id, user2)); // valid for now

        // Expiry passes: the new holder is cut off as well — by the
        // validUntil clamp (validation returns a past validUntil).
        vm.warp(expiry + 1);
        (bool entitled, uint256 tokenExpiry) = registry.checkEntitlementWithExpiry(id, user2);
        assertTrue(entitled); // stored status unchanged — the clamp enforces
        assertEq(tokenExpiry, expiry);
        (, uint256 validationData) = validateAsEntryPoint(buildUserOp(user2, id), 0);
        assertEq(validUntilOf(validationData), expiry);
        assertLt(validUntilOf(validationData), block.timestamp);
        assertEq(nft.tokenExpiry(1), expiry); // still unchanged

        // And the dead entitlement cannot be transferred onward.
        vm.prank(user2);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, 1));
        nft.safeTransferFrom(user2, attacker, 1, 1, "");
    }

    /// @notice Guard: a token type with NO expiry (`tokenExpiry == 0`)
    ///         keeps working — the fix must not break never-expiring
    ///         entitlements.
    function test_regression_defect4_noExpiryTokenStillValid() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        assertEq(nft.tokenExpiry(1), 0);
        assertTrue(registry.checkEntitlement(id, user));

        vm.warp(vm.getBlockTimestamp() + 365 days);
        assertTrue(registry.checkEntitlement(id, user));
    }
}
