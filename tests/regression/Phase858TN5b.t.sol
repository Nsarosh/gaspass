// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title Phase858TN5b — token-gated validation, rebuilt durably
/// @notice Rebuild of the 8.5.7 T-N5b evidence (4/4 PASS) as repo
///         tests. The original 8.5.7 harness had a `setTokenPolicy`
///         rebind step; that function was DELETED by 8.5.8 (8.5.6 §9
///         change 19 — CH-3 closed by deletion, `tokenPolicy` /
///         `policyOf` / `TokenPolicySet` gone with it), so the rebind
///         step is REMOVED here and the remaining four assertions are
///         kept: a token holder validates, a non-holder fails, and the
///         two sensitivity controls (revoked authorisation, burnt
///         token) each fail. Verdict: the entitlement gate is live
///         and sensitive to both inputs; there is no per-token policy
///         pointer left to rebind.
contract Phase858TN5bTest is GasPassHarness {
    bytes32 internal policyId;
    uint256 internal constant WORST = 1_170_000 gwei;
    bytes32 internal constant HASH = keccak256("tn5b-op");

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        vm.deal(address(this), 100 ether);
        nft.mintEntitlement(user, 1, 1);
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        policyId = createActivePolicyFrom(p, user);
    }

    /// @notice Validate with the prefund simulated and refunded (see
    ///         Phase858Channels for why: the §7 two-sided check
    ///         false-halts a maxCost op when the MockEntryPoint never
    ///         debits the prefund).
    function _validate(address sender, bytes32 hash) internal {
        entryPoint.charge(address(paymaster), WORST);
        validateAsEntryPointWithHash(buildUserOp(sender, policyId), WORST, hash);
        entryPoint.depositTo{value: WORST}(address(paymaster));
    }

    /// @notice A user holding the required token validates.
    function test_TN5b_tokenHolderValidates() public {
        _validate(user, HASH);
        assertTrue(registry.isAuthorized(policyId, user), "user authorised");
        assertEq(nft.balanceOf(user, 1), 1, "user holds token 1");
    }

    /// @notice A user WITHOUT the token fails with EntitlementInvalid.
    function test_TN5b_userWithoutTokenFails() public {
        registry.authorizeUser(policyId, user2, 0);
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, policyId, user2)
        );
        validateAsEntryPointWithHash(buildUserOp(user2, policyId), WORST, HASH);
    }

    /// @notice Sensitivity control 1: revoking the authorisation
    ///         fails validation even though the user still holds the
    ///         token (authorisation and entitlement are independent
    ///         gates).
    function test_TN5b_revokeAuthorizationFails() public {
        registry.revokeAuthorization(policyId, user);
        assertFalse(registry.isAuthorized(policyId, user), "authorisation revoked");
        assertEq(nft.balanceOf(user, 1), 1, "token still held");
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), WORST, HASH);
    }

    /// @notice Sensitivity control 2: burning the token fails
    ///         validation even though the user is still authorised.
    function test_TN5b_burnTokenFails() public {
        nft.burnEntitlement(user, 1, 1);
        assertEq(nft.balanceOf(user, 1), 0, "token burnt");
        assertTrue(registry.isAuthorized(policyId, user), "authorisation kept");
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.EntitlementInvalid.selector, policyId, user)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), WORST, HASH);
    }
}
