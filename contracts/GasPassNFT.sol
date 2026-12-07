// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title GasPassNFT
/// @notice ERC-1155 entitlement tokens for GasPass (ARCHITECTURE.md §3.2).
/// @dev One token ID per entitlement type; one entitlement type per policy
///      in the initial design. The token carries NO policy logic and NEVER
///      independently authorizes sponsorship: holding a balance is a
///      *necessary* condition under a policy that requires it, never a
///      sufficient one. The registry re-checks current ownership AND
///      entitlement validity at validation time, so a transfer immediately
///      cuts off the previous owner (Invariant V).
///
///      Per-token controls (all admin-only):
///      - `tokenPolicy`: informational association of a token ID with a
///        policy ID. The registry is the source of truth; this mapping is
///        for the dashboard/SDK and is never read for authorization.
///      - `tokenExpiry`: timestamp after which the token type is expired.
///        Expired tokens cannot be minted or transferred (burn still works).
///      - `transferable`: when false the token type is non-transferable
///        ("soulbound" entitlement) — transfers revert, mint/burn unaffected.
///
///      Minting is MINTER_ROLE only (registry/admin). Burning is the holder
///      themselves or an admin (revocation). Gifting is a standard
///      `safeTransferFrom` / `gift` subject to the transfer restrictions.
///
///      ERC-1155 is NOT explicitly stated in official Pharos docs (Phase 1,
///      §6) — it is inferable only from EVM-equivalence. This contract is
///      standalone OpenZeppelin ERC-1155 and does NOT depend on any
///      pre-existing ERC-1155 deployment on Atlantic. If Phase 2 proves
///      ERC-1155 does not work on Atlantic, the fallback is ERC-721 or a
///      registry-only entitlement, with no change to the registry/paymaster.
contract GasPassNFT is ERC1155, AccessControl, Pausable, ReentrancyGuard {
    // ------------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------------

    /// @notice May mint entitlements (registry/admin). Granted by admin.
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

    /// @notice tokenId => policyId it is associated with (informational only).
    mapping(uint256 => bytes32) public tokenPolicy;

    /// @notice tokenId => expiry timestamp (0 = no expiry).
    mapping(uint256 => uint256) public tokenExpiry;

    /// @notice tokenId => whether the token type may be transferred.
    /// @dev Defaults to true for a token ID that has never been configured
    ///      (see `_isTransferable`); setting false makes it soulbound.
    mapping(uint256 => bool) private _transferRestricted;

    /// @notice tokenId => whether the transferability flag was ever set.
    /// @dev Distinguishes "never configured" (transferable) from
    ///      "explicitly set transferable" — both behave the same; the flag
    ///      exists only so an admin can tell the states apart off-chain.
    mapping(uint256 => bool) private _transferFlagSet;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event EntitlementMinted(address indexed to, uint256 indexed tokenId, uint256 amount);
    event EntitlementBurned(address indexed from, uint256 indexed tokenId, uint256 amount);
    event EntitlementGifted(address indexed from, address indexed to, uint256 indexed tokenId, uint256 amount);
    event TokenPolicySet(uint256 indexed tokenId, bytes32 indexed policyId);
    event TokenExpirySet(uint256 indexed tokenId, uint256 expiry);
    event TokenTransferabilitySet(uint256 indexed tokenId, bool transferable);
    event BaseURIUpdated(string newURI);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    error TokenExpired(uint256 tokenId);
    error TokenNotTransferable(uint256 tokenId);
    error CallerNotHolderOrAdmin(address caller, address holder);

    // ------------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------------

    /// @param baseURI_ Metadata base URI (may be empty; informational only —
    ///        metadata is never read by the paymaster or registry).
    /// @param admin    Holder of DEFAULT_ADMIN_ROLE; also granted MINTER_ROLE.
    constructor(string memory baseURI_, address admin) ERC1155(baseURI_) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, admin);
    }

    // ------------------------------------------------------------------------
    // Admin configuration
    // ------------------------------------------------------------------------

    /// @notice Associate a token ID with a policy (informational only).
    function setTokenPolicy(uint256 tokenId, bytes32 policyId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        tokenPolicy[tokenId] = policyId;
        emit TokenPolicySet(tokenId, policyId);
    }

    /// @notice Set (or clear, with 0) the expiry of a token type.
    function setTokenExpiry(uint256 tokenId, uint256 expiry) external onlyRole(DEFAULT_ADMIN_ROLE) {
        tokenExpiry[tokenId] = expiry;
        emit TokenExpirySet(tokenId, expiry);
    }

    /// @notice Allow or forbid transfers of a token type. When false the
    ///        entitlement is soulbound: it can be minted and burned but
    ///        never transferred.
    function setTokenTransferable(uint256 tokenId, bool transferable) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _transferRestricted[tokenId] = !transferable;
        _transferFlagSet[tokenId] = true;
        emit TokenTransferabilitySet(tokenId, transferable);
    }

    /// @notice Update the metadata base URI (informational only).
    function setBaseURI(string memory newURI) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setURI(newURI);
        emit BaseURIUpdated(newURI);
    }

    /// @notice Emergency pause: blocks mints and transfers, NOT burns
    ///        (an admin must still be able to burn a compromised token).
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /// @notice Resume minting and transfers.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ------------------------------------------------------------------------
    // Reads
    // ------------------------------------------------------------------------

    /// @notice Current entitlement balance (ERC-1155 `balanceOf` alias).
    /// @dev A balance is NOT proof of sponsorship eligibility — the
    ///      registry re-checks ownership + validity at execution time.
    function entitlementOf(address user, uint256 tokenId) external view returns (uint256) {
        return balanceOf(user, tokenId);
    }

    /// @notice Whether a token type has expired at the current time.
    function isExpired(uint256 tokenId) public view returns (bool) {
        uint256 expiry = tokenExpiry[tokenId];
        // wall-clock expiry is mandated by the design (ARCHITECTURE.md §3.1/§3.2).
        // forge-lint: disable-next-line(block-timestamp)
        return expiry != 0 && block.timestamp > expiry;
    }

    /// @notice Whether a token type may currently be transferred.
    function isTransferable(uint256 tokenId) public view returns (bool) {
        return !_transferRestricted[tokenId];
    }

    /// @notice Whether the transferability flag was explicitly configured.
    function isTransferFlagSet(uint256 tokenId) external view returns (bool) {
        return _transferFlagSet[tokenId];
    }

    /// @notice Policy ID associated with a token ID (informational only).
    function policyOf(uint256 tokenId) external view returns (bytes32) {
        return tokenPolicy[tokenId];
    }

    // ------------------------------------------------------------------------
    // Mint / burn
    // ------------------------------------------------------------------------

    /// @notice Mint an entitlement. MINTER_ROLE only (registry/admin).
    /// @dev Reverts if the token type is expired. Minting is blocked while
    ///      paused. The recipient's balance is what the registry reads at
    ///      validation time — minting alone never authorizes sponsorship.
    function mintEntitlement(address to, uint256 tokenId, uint256 amount)
        external
        nonReentrant
        onlyRole(MINTER_ROLE)
        whenNotPaused
    {
        if (to == address(0)) revert ZeroAddress();
        if (isExpired(tokenId)) revert TokenExpired(tokenId);
        // Event first, then the mint: OpenZeppelin emits TransferSingle
        // inside _update BEFORE the receiver acceptance hook, and a
        // revert rolls the log back anyway — so this ordering is both
        // accurate and reentrancy-safe for off-chain log consumers.
        emit EntitlementMinted(to, tokenId, amount);
        _mint(to, tokenId, amount, "");
    }

    /// @notice Burn an entitlement. Callable by the holder themselves or
    ///        by an admin (revocation). Burning is allowed while paused.
    function burnEntitlement(address from, uint256 tokenId, uint256 amount) external nonReentrant {
        if (msg.sender != from && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert CallerNotHolderOrAdmin(msg.sender, from);
        }
        // Event first (see mintEntitlement): a revert rolls the log back.
        emit EntitlementBurned(from, tokenId, amount);
        _burn(from, tokenId, amount);
    }

    // ------------------------------------------------------------------------
    // Controlled transfer / gifting
    // ------------------------------------------------------------------------

    /// @notice Gift (transfer) an entitlement to another address.
    /// @dev Standard ERC-1155 transfer, subject to the per-token transfer
    ///      restrictions enforced in `_update`: the token type must be
    ///      transferable and unexpired, and transfers are blocked while
    ///      paused. The previous owner loses the entitlement immediately —
    ///      the registry reads the CURRENT balance at validation time, so a
    ///      transferred entitlement cannot be double-spent (Invariant V).
    ///      The recipient can only spend under a policy if they are ALSO
    ///      authorized under that policy — possession alone is insufficient.
    function gift(address to, uint256 tokenId, uint256 amount) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        // Event first (see mintEntitlement): a revert rolls the log back.
        emit EntitlementGifted(msg.sender, to, tokenId, amount);
        _safeTransferFrom(msg.sender, to, tokenId, amount, "");
    }

    // ------------------------------------------------------------------------
    // Transfer restrictions (enforced on every balance change)
    // ------------------------------------------------------------------------

    /// @dev Central restriction hook. Applies to transfers only
    ///      (`from != 0 && to != 0`); mints (`from == 0`) and burns
    ///      (`to == 0`) are not transfers. While paused, transfers and
    ///      mints are blocked but burns are allowed (see `pause`).
    function _update(address from, address to, uint256[] memory ids, uint256[] memory values)
        internal
        virtual
        override
    {
        bool isTransfer = from != address(0) && to != address(0);
        bool isMint = from == address(0);

        if (paused() && to != address(0)) {
            // Paused: block mints and transfers, allow burns.
            revert Pausable.EnforcedPause();
        }

        if (isTransfer || isMint) {
            for (uint256 i = 0; i < ids.length; i++) {
                uint256 tokenId = ids[i];
                if (isTransfer) {
                    // fail-fast rejection is intended: one restricted token rejects the whole batch.
                    // forge-lint: disable-next-line(require-revert-in-loop)
                    if (!isTransferable(tokenId)) revert TokenNotTransferable(tokenId);
                    // see above.
                    // forge-lint: disable-next-line(require-revert-in-loop)
                    if (isExpired(tokenId)) revert TokenExpired(tokenId);
                }
            }
        }

        super._update(from, to, ids, values);
    }

    // ------------------------------------------------------------------------
    // Interface support
    // ------------------------------------------------------------------------

    function supportsInterface(bytes4 interfaceId)
        public
        view
        virtual
        override(ERC1155, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
