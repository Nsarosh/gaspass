// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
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
contract GasPassNFT is ERC1155, AccessControl, ReentrancyGuard {
    // ------------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------------

    /// @notice May mint entitlements (registry/admin). Granted by admin.
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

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

    /// @notice tokenId => whether this token type is paused (Phase
    ///      8.5.8, N6 — per-token pause). A paused type cannot be minted
    ///      or transferred, but CAN still be burned (revocation must
    ///      never be blocked by a pause). This REPLACES the old global
    ///      `pause()`/`unpause()`, which halted every token type at
    ///      once (one admin call froze all token-gated policies — N6).
    ///      There is no global pause anymore: halting one token type
    ///      cannot halt the others. An emergency halt of ALL types is
    ///      N separate `pauseToken` calls (an operator runbook step,
    ///      not a single on-chain switch).
    mapping(uint256 => bool) public tokenPaused;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event EntitlementMinted(address indexed to, uint256 indexed tokenId, uint256 amount);
    event EntitlementBurned(address indexed from, uint256 indexed tokenId, uint256 amount);
    event EntitlementGifted(address indexed from, address indexed to, uint256 indexed tokenId, uint256 amount);
    event TokenExpirySet(uint256 indexed tokenId, uint256 expiry);
    event TokenTransferabilitySet(uint256 indexed tokenId, bool transferable);
    event TokenPaused(uint256 indexed tokenId);
    event TokenUnpaused(uint256 indexed tokenId);
    event BaseURIUpdated(string newURI);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    error TokenExpired(uint256 tokenId);
    error TokenNotTransferable(uint256 tokenId);
    error TokenTypePaused(uint256 tokenId);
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

    /// @notice Pause ONE token type: blocks its mints and transfers,
    ///         NOT its burns (an admin must still be able to burn a
    ///         compromised token). Phase 8.5.8 (N6): per-token scope —
    ///         pausing token 1 leaves every other token type mintable
    ///         and transferable. The old global `pause()` is DELETED;
    ///         there is no single call that halts all types anymore.
    function pauseToken(uint256 tokenId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        tokenPaused[tokenId] = true;
        emit TokenPaused(tokenId);
    }

    /// @notice Resume minting and transfers for ONE token type.
    function unpauseToken(uint256 tokenId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        tokenPaused[tokenId] = false;
        emit TokenUnpaused(tokenId);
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

    // ------------------------------------------------------------------------
    // Mint / burn
    // ------------------------------------------------------------------------

    /// @notice Mint an entitlement. MINTER_ROLE only (registry/admin).
    /// @dev Reverts if the token type is expired or paused. Minting is
    ///      blocked while the TOKEN TYPE is paused. The recipient's
    ///      balance is what the registry reads at validation time —
    ///      minting alone never authorizes sponsorship.
    function mintEntitlement(address to, uint256 tokenId, uint256 amount)
        external
        nonReentrant
        onlyRole(MINTER_ROLE)
    {
        if (to == address(0)) revert ZeroAddress();
        if (isExpired(tokenId)) revert TokenExpired(tokenId);
        if (tokenPaused[tokenId]) revert TokenTypePaused(tokenId);
        // Event first, then the mint: OpenZeppelin emits TransferSingle
        // inside _update BEFORE the receiver acceptance hook, and a
        // revert rolls the log back anyway — so this ordering is both
        // accurate and reentrancy-safe for off-chain log consumers.
        emit EntitlementMinted(to, tokenId, amount);
        _mint(to, tokenId, amount, "");
    }

    /// @notice Burn an entitlement. Callable by the holder themselves or
    ///        by an admin (revocation). Burning is allowed while the token
    ///        type is paused.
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
    ///      transferable and unexpired and unpaused, and transfers are
    ///      blocked while the token type is paused. The previous owner
    ///      loses the entitlement immediately —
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
    ///      (`to == 0`) are not transfers. A paused token type blocks
    ///      mints and transfers, but burns are allowed (see `pauseToken`).
    function _update(address from, address to, uint256[] memory ids, uint256[] memory values)
        internal
        virtual
        override
    {
        bool isTransfer = from != address(0) && to != address(0);
        bool isMint = from == address(0);

        if (isTransfer || isMint) {
            for (uint256 i = 0; i < ids.length; i++) {
                uint256 tokenId = ids[i];
                // forge-lint: disable-next-line(require-revert-in-loop)
                if (tokenPaused[tokenId]) revert TokenTypePaused(tokenId);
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
