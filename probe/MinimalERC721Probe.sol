// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @title MinimalERC721Probe
/// @notice Minimal isolated ERC-721 compatibility probe AND fallback-architecture
///         candidate for Pharos Atlantic Testnet (chain ID 688689).
/// @dev Fallback option B (see ERC1155_COMPATIBILITY_REPORT.md §5): one
///      ERC-721 token per entitlement instead of one ERC-1155 token id per
///      entitlement type. OZ v5.7.0 ERC721 does NOT import `utils/Arrays.sol`
///      and contains no MCOPY, so — unlike OZ ERC-1155 — it compiles under
///      `evm_version = "paris"` with the CURRENT OZ version (verified in
///      this probe project: `forge build --evm-version paris`).
///      TESTNET ONLY. Throwaway probe; anyone can mint/burn.
contract MinimalERC721Probe is ERC721 {
    uint256 public nextTokenId;

    constructor() ERC721("GasPass Entitlement Probe", "GPEP") {}

    /// @notice Mint one entitlement token to `to`; returns the token id.
    function mint(address to) external returns (uint256 tokenId) {
        tokenId = ++nextTokenId;
        _safeMint(to, tokenId);
    }

    /// @notice Burn (revoke) an entitlement token.
    function burn(uint256 tokenId) external {
        _burn(tokenId);
    }
}
