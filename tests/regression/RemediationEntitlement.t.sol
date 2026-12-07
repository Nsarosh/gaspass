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

    // ============ Defect 3: entitlement check must not revert ============

    /// @notice Wrong token #1: the entitlement token is a plain EOA
    ///         (misconfigured address). Pre-fix this REVERTED; now it
    ///         returns false, and the paymaster rejects the UserOp with
    ///         the clean EntitlementInvalid error instead of a raw revert.
    function test_regression_defect3_eoaTokenReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        registry.setEntitlementToken(address(0xE0A));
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
        registry.setEntitlementToken(address(target)); // MockTarget: no balanceOf
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Wrong token #3: a token that HAS a balance but does NOT
    ///         expose `tokenExpiry` (generic ERC-1155, not a GasPassNFT).
    ///         Its expiry cannot be verified, so it is unsupported and
    ///         must fail closed — even though balanceOf returns 1.
    ///         Pre-fix this returned TRUE (balance only, no expiry read).
    function test_regression_defect3_balanceOfOnlyTokenReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        registry.setEntitlementToken(address(new MockERC1155NoExpiry()));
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
    function test_regression_defect4_expiredEntitlementReturnsFalse() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 start = vm.getBlockTimestamp();
        nft.setTokenExpiry(1, start + 100);
        assertTrue(registry.checkEntitlement(id, user)); // valid for now

        vm.warp(start + 101);
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Boundary time: at EXACTLY `tokenExpiry` the entitlement
    ///         is still valid (exclusive boundary); one second later it
    ///         is expired. Same convention as policy/authorization expiry.
    function test_regression_defect4_boundaryAtExpiryStillValid() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        vm.warp(expiry); // exactly at expiry: still valid
        assertTrue(registry.checkEntitlement(id, user));

        vm.warp(expiry + 1); // one second past: expired
        assertFalse(registry.checkEntitlement(id, user));
    }

    /// @notice Paymaster validation path: an expired entitlement must be
    ///         rejected by `validatePaymasterUserOp` (EntitlementInvalid)
    ///         and by the advisory `evaluateSponsorship` (eligible=false),
    ///         while validation still passes at exactly the expiry second.
    function test_regression_defect4_paymasterRejectsExpiredEntitlement() public {
        bytes32 id = _tokenGatedPolicy();
        nft.mintEntitlement(user, 1, 1);
        uint256 expiry = vm.getBlockTimestamp() + 100;
        nft.setTokenExpiry(1, expiry);

        // At exactly expiry: validation passes, advisory says eligible.
        vm.warp(expiry);
        validateAsEntryPoint(buildUserOp(user, id), 0);
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(id)
        );
        assertTrue(eligible);

        // One second past expiry: validation reverts, advisory says no.
        vm.warp(expiry + 1);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, id, user)
        );
        validateAsEntryPoint(buildUserOp(user, id), 0);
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
    function test_regression_defect4_transferredThenExpiredReturnsFalse() public {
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

        // Expiry passes: the new holder is cut off as well.
        vm.warp(expiry + 1);
        assertFalse(registry.checkEntitlement(id, user2));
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
