// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MinimalERC1155Probe} from "../MinimalERC1155Probe.sol";
import {SelfContainedERC1155} from "../SelfContainedERC1155.sol";
import {MinimalERC721Probe} from "../MinimalERC721Probe.sol";

/// @notice Local gas comparison for the ERC-1155 fallback options.
///         Measured on a local Foundry EVM (Cancun by default) — RELATIVE
///         comparison only, not Atlantic pricing. Run under Paris too
///         (`forge test --evm-version paris`) for the Paris-side numbers.
///         The OZ ERC-1155 probe cannot run under Paris (mcopy compile
///         failure) — that build is expected to fail; the other two run.
contract ProbeGasTest is Test {
    address internal alice = address(0xA11CE);
    address internal bob = address(0xB0B);

    function test_gas_ozERC1155() public {
        uint256 g0 = gasleft();
        MinimalERC1155Probe p = new MinimalERC1155Probe();
        uint256 deployGas = g0 - gasleft();
        emit log_named_uint("OZ-ERC1155 deploy gas", deployGas);
        emit log_named_uint("OZ-ERC1155 deployed bytes", address(p).code.length);

        g0 = gasleft();
        p.mint(alice, 1, 100);
        emit log_named_uint("OZ-ERC1155 mint gas", g0 - gasleft());

        g0 = gasleft();
        p.transfer(alice, bob, 1, 40);
        emit log_named_uint("OZ-ERC1155 transfer gas", g0 - gasleft());

        g0 = gasleft();
        p.burn(bob, 1, 40);
        emit log_named_uint("OZ-ERC1155 burn gas", g0 - gasleft());

        assertEq(p.balanceOf(alice, 1), 60);
        assertTrue(p.supportsInterface(0xd9b67a26));
    }

    function test_gas_selfContainedERC1155() public {
        uint256 g0 = gasleft();
        SelfContainedERC1155 p = new SelfContainedERC1155("");
        uint256 deployGas = g0 - gasleft();
        emit log_named_uint("SelfContained-ERC1155 deploy gas", deployGas);
        emit log_named_uint("SelfContained-ERC1155 deployed bytes", address(p).code.length);

        g0 = gasleft();
        p.mint(alice, 1, 100);
        emit log_named_uint("SelfContained-ERC1155 mint gas", g0 - gasleft());

        g0 = gasleft();
        vm.prank(alice);
        p.safeTransferFrom(alice, bob, 1, 40, "");
        emit log_named_uint("SelfContained-ERC1155 transfer gas", g0 - gasleft());

        g0 = gasleft();
        p.burn(bob, 1, 40);
        emit log_named_uint("SelfContained-ERC1155 burn gas", g0 - gasleft());

        assertEq(p.balanceOf(alice, 1), 60);
        assertTrue(p.supportsInterface(0xd9b67a26));
    }

    function test_gas_ozERC721() public {
        uint256 g0 = gasleft();
        MinimalERC721Probe p = new MinimalERC721Probe();
        uint256 deployGas = g0 - gasleft();
        emit log_named_uint("OZ-ERC721 deploy gas", deployGas);
        emit log_named_uint("OZ-ERC721 deployed bytes", address(p).code.length);

        g0 = gasleft();
        uint256 id = p.mint(alice);
        emit log_named_uint("OZ-ERC721 mint gas", g0 - gasleft());

        g0 = gasleft();
        vm.prank(alice);
        p.transferFrom(alice, bob, id);
        emit log_named_uint("OZ-ERC721 transfer gas", g0 - gasleft());

        g0 = gasleft();
        p.burn(id);
        emit log_named_uint("OZ-ERC721 burn gas", g0 - gasleft());

        assertEq(p.balanceOf(alice), 0);
        assertTrue(p.supportsInterface(0x80ac58cd)); // ERC-721 interface id
    }
}
