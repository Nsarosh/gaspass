// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";

/// @title MinimalERC1155Probe
/// @notice Minimal isolated ERC-1155 compatibility probe for Pharos Atlantic
///         Testnet (chain ID 688689). Thin wrapper over OpenZeppelin v5.7.0
///         ERC-1155 — the SAME dependency and base contract GasPassNFT uses.
/// @dev PURPOSE: determine whether a standard OZ ERC-1155 deploys and runs on
///      Atlantic (mint / transfer / burn / balanceOf / supportsInterface),
///      independently of any GasPass policy/registry logic.
///
///      DEPENDENCY NOTE: OZ v5.7.0 ERC1155 imports `utils/Arrays.sol`, whose
///      `slice`/`splice` helpers use the Cancun-only MCOPY opcode. solc 0.8.24
///      therefore REFUSES to compile this contract under `evm_version =
///      "paris"` ("Function mcopy not found") — see the Paris-build failure
///      recorded in ERC1155_COMPATIBILITY_REPORT.md. This probe therefore
///      tests TWO things at once: (a) the OZ dependency compiles only under
///      Cancun/Shanghai+, and (b) the resulting bytecode (which contains
///      PUSH0 but, after optimisation, no MCOPY) executes on Atlantic.
///
///      EXPECTED OUTCOMES ON ATLANTIC:
///      - SUPPORTED: deployment succeeds; `mint` emits TransferSingle and
///        `balanceOf` reads back the minted amount; `transfer` moves the
///        balance and emits TransferSingle; `burn` reduces it to zero;
///        `supportsInterface(0xd9b67a26)` returns true (ERC-1155 interface
///        id) and `supportsInterface(0x01ffc9a7)` returns true (ERC-165).
///      - UNSUPPORTED: deployment fails, or any of mint/transfer/burn fails
///        with an invalid-opcode error. A normal revert (e.g. insufficient
///        balance) would NOT indicate missing ERC-1155 support.
///
///      TESTNET ONLY. Never deploy to mainnet. No owner, no admin, no fees.
///      Anyone can mint/burn — this is a throwaway probe, not a token.
contract MinimalERC1155Probe is ERC1155 {
    constructor() ERC1155("") {}

    /// @notice Mint `amount` of token `id` to `to`.
    function mint(address to, uint256 id, uint256 amount) external {
        _mint(to, id, amount, "");
    }

    /// @notice Burn `amount` of token `id` from `from`.
    function burn(address from, uint256 id, uint256 amount) external {
        _burn(from, id, amount);
    }

    /// @notice Transfer `amount` of token `id` from `from` to `to`.
    /// @dev Caller must be `from` or approved; mirrors the standard
    ///      `safeTransferFrom` path including the ERC1155Receiver check.
    function transfer(address from, address to, uint256 id, uint256 amount) external {
        _safeTransferFrom(from, to, id, amount, "");
    }

    /// @notice Batch mint, exercising the multi-token `_update` path
    ///         (the path GasPassNFT's restriction hook overrides).
    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts) external {
        _mintBatch(to, ids, amounts, "");
    }
}
