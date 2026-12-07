// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @notice Unit tests for GasPassNFT (ARCHITECTURE.md §3.2).
/// @dev The token NEVER independently authorizes sponsorship — these
///      tests cover mint/burn/transfer mechanics and the per-token
///      controls (expiry, soulbound, pause). Registry integration is
///      covered in the registry + integration tests.
contract GasPassNFTTest is GasPassHarness {
    uint256 internal constant TOKEN = 1;

    function setUp() public {
        deploySystem();
    }

    function test_mintEntitlement_minterOnly() public {
        nft.mintEntitlement(user, TOKEN, 5);
        assertEq(nft.entitlementOf(user, TOKEN), 5);
        assertEq(nft.balanceOf(user, TOKEN), 5);

        // Cache the role BEFORE prank: the getter call itself would consume it.
        bytes32 minterRole = nft.MINTER_ROLE();
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                minterRole
            )
        );
        nft.mintEntitlement(user, TOKEN, 1);
    }

    function test_mintEntitlement_rejectsZeroRecipient() public {
        vm.expectRevert(GasPassNFT.ZeroAddress.selector);
        nft.mintEntitlement(address(0), TOKEN, 1);
    }

    function test_mintEntitlement_rejectsExpiredToken() public {
        nft.setTokenExpiry(TOKEN, block.timestamp + 100);
        nft.mintEntitlement(user, TOKEN, 1);
        vm.warp(block.timestamp + 101);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, TOKEN));
        nft.mintEntitlement(user, TOKEN, 1);
    }

    function test_burnEntitlement_holderOrAdmin() public {
        nft.mintEntitlement(user, TOKEN, 5);
        vm.prank(user);
        nft.burnEntitlement(user, TOKEN, 2);
        assertEq(nft.entitlementOf(user, TOKEN), 3);

        // Admin may burn on behalf (revocation).
        nft.burnEntitlement(user, TOKEN, 3);
        assertEq(nft.entitlementOf(user, TOKEN), 0);

        // A stranger may not burn someone else's tokens.
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassNFT.CallerNotHolderOrAdmin.selector, attacker, user
            )
        );
        nft.burnEntitlement(user, TOKEN, 1);
    }

    function test_burnEntitlement_burnMoreThanBalanceReverts() public {
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(user);
        vm.expectRevert();
        nft.burnEntitlement(user, TOKEN, 2);
    }

    function test_gift_transfersBalance() public {
        nft.mintEntitlement(user, TOKEN, 5);
        vm.prank(user);
        nft.gift(user2, TOKEN, 3);
        assertEq(nft.entitlementOf(user, TOKEN), 2);
        assertEq(nft.entitlementOf(user2, TOKEN), 3);
    }

    function test_gift_rejectsZeroRecipient() public {
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(user);
        vm.expectRevert(GasPassNFT.ZeroAddress.selector);
        nft.gift(address(0), TOKEN, 1);
    }

    function test_safeTransferFrom_alsoRestricted() public {
        // The restrictions live in _update, so the standard ERC-1155
        // transfer path is restricted exactly like gift().
        nft.setTokenTransferable(TOKEN, false);
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenNotTransferable.selector, TOKEN));
        nft.safeTransferFrom(user, user2, TOKEN, 1, "");
    }

    function test_soulbound_blocksTransfersNotMintBurn() public {
        nft.setTokenTransferable(TOKEN, false);
        assertFalse(nft.isTransferable(TOKEN));
        assertTrue(nft.isTransferFlagSet(TOKEN));

        nft.mintEntitlement(user, TOKEN, 2); // mint still works
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenNotTransferable.selector, TOKEN));
        nft.gift(user2, TOKEN, 1);

        vm.prank(user);
        nft.burnEntitlement(user, TOKEN, 1); // burn still works
        assertEq(nft.entitlementOf(user, TOKEN), 1);

        // Re-enabling transfers works.
        nft.setTokenTransferable(TOKEN, true);
        assertTrue(nft.isTransferable(TOKEN));
        vm.prank(user);
        nft.gift(user2, TOKEN, 1);
        assertEq(nft.entitlementOf(user2, TOKEN), 1);
    }

    function test_transferBlockedWhenTokenExpired() public {
        nft.mintEntitlement(user, TOKEN, 1);
        nft.setTokenExpiry(TOKEN, block.timestamp + 100);
        vm.warp(block.timestamp + 101);
        assertTrue(nft.isExpired(TOKEN));
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenExpired.selector, TOKEN));
        nft.gift(user2, TOKEN, 1);
        // Burning an expired token still works (revocation path).
        vm.prank(user);
        nft.burnEntitlement(user, TOKEN, 1);
        assertEq(nft.entitlementOf(user, TOKEN), 0);
    }

    function test_pauseToken_blocksMintAndTransferNotBurn() public {
        nft.mintEntitlement(user, TOKEN, 2);
        nft.pauseToken(TOKEN);
        assertTrue(nft.tokenPaused(TOKEN));
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenTypePaused.selector, TOKEN));
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenTypePaused.selector, TOKEN));
        nft.gift(user2, TOKEN, 1);
        // Burns still work while the token type is paused (admin must
        // be able to burn a compromised token).
        vm.prank(user);
        nft.burnEntitlement(user, TOKEN, 1);
        assertEq(nft.entitlementOf(user, TOKEN), 1);

        nft.unpauseToken(TOKEN);
        assertFalse(nft.tokenPaused(TOKEN));
        nft.mintEntitlement(user, TOKEN, 1);
        assertEq(nft.entitlementOf(user, TOKEN), 2);
    }

    /// @notice Phase 8.5.8 (N6): pausing one token type leaves every
    ///         other type mintable and transferable — the old global
    ///         pause (one call halting ALL types) is gone.
    function test_pauseToken_isPerToken_otherTypesUnaffected() public {
        uint256 other = TOKEN + 1;
        nft.mintEntitlement(user, TOKEN, 1);
        nft.mintEntitlement(user, other, 1);
        nft.pauseToken(TOKEN);
        assertTrue(nft.tokenPaused(TOKEN));
        assertFalse(nft.tokenPaused(other));
        // The other type still mints and transfers.
        nft.mintEntitlement(user, other, 1);
        vm.prank(user);
        nft.gift(user2, other, 1);
        assertEq(nft.entitlementOf(user2, other), 1);
        // The paused type still cannot mint or transfer.
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenTypePaused.selector, TOKEN));
        nft.mintEntitlement(user, TOKEN, 1);
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(GasPassNFT.TokenTypePaused.selector, TOKEN));
        nft.gift(user2, TOKEN, 1);
    }

    function test_pauseToken_onlyAdmin() public {
        bytes32 adminRole = nft.DEFAULT_ADMIN_ROLE();
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                adminRole
            )
        );
        nft.pauseToken(TOKEN);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                adminRole
            )
        );
        nft.unpauseToken(TOKEN);
    }

    /// @notice Phase 8.5.8 (change 19): `setTokenPolicy` / `tokenPolicy` /
    ///         `policyOf` are DELETED. T-N5b proved the mapping had zero
    ///         on-chain readers (a write that looked like a control was
    ///         a trap for operators); the association now lives only in
    ///         the policy struct's `entitlementTokenId` field, read by
    ///         the registry at validation time.
    function test_tokenConfig_adminOnlyAndEvents() public {
        nft.setTokenExpiry(TOKEN, 12345);
        assertEq(nft.tokenExpiry(TOKEN), 12345);
        nft.setBaseURI("https://example.invalid/v2/{id}.json");
        assertEq(nft.uri(TOKEN), "https://example.invalid/v2/{id}.json");

        bytes32 adminRole = nft.DEFAULT_ADMIN_ROLE();
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector,
                attacker,
                adminRole
            )
        );
        nft.setTokenExpiry(TOKEN, 99999);
    }

    function test_supportsInterface_erc1155AndAccessControl() public {
        assertTrue(nft.supportsInterface(0xd9b67a26)); // ERC1155
        assertTrue(nft.supportsInterface(0x7965db0b)); // AccessControl
    }

    function test_mintBatchViaStandardERC1155() public {
        // The standard batch transfer path also goes through _update.
        nft.mintEntitlement(user, TOKEN, 7);
        uint256[] memory tIds = new uint256[](1);
        tIds[0] = TOKEN;
        uint256[] memory tAmounts = new uint256[](1);
        tAmounts[0] = 7;
        vm.prank(user);
        nft.safeBatchTransferFrom(user, user2, tIds, tAmounts, "");
        assertEq(nft.entitlementOf(user2, TOKEN), 7);
    }

    function test_unconfiguredTokenIsTransferableByDefault() public {
        // A token ID that was never configured is transferable.
        assertTrue(nft.isTransferable(999));
        assertFalse(nft.isTransferFlagSet(999));
        nft.mintEntitlement(user, 999, 1);
        vm.prank(user);
        nft.gift(user2, 999, 1);
        assertEq(nft.entitlementOf(user2, 999), 1);
    }
}
