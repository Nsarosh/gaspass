// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassNativeSponsor} from "../src/GasPassNativeSponsor.sol";
import {ReferenceApp} from "../src/ReferenceApp.sol";

/// @notice Minimal cheatcode surface so this example needs no
///         forge-std checkout. Signing uses Foundry's standard
///         --account/--sender flow; no key is read or printed here.
interface Vm {
    function envAddress(string calldata name) external view returns (address);
    function startBroadcast() external;
    function stopBroadcast() external;
}

/// @title DeployExample — slim native-sponsor deploy + configure.
/// @notice Deploys GasPassNativeSponsor + the ReferenceApp stand-in,
///         enables the deny-by-default target allowlist, allowlists
///         the app, and grants the owner the exact-edge example budget
///         (150,000 x 1 gwei). It does NOT fund/lock anything in a
///         SponsorRegistry, does not register with any organizer, and
///         sends no sponsored transaction — deployment alone claims no
///         live sponsorship. For the production-shaped script see
///         scripts/DeployNativeSponsor.s.sol in the repo root.
///
///         Chain gate: Pharos Atlantic (688689) or local anvil (31337)
///         only; every other chain reverts. The sponsor always expects
///         Atlantic contexts (expectedChainId = 688689), so a local
///         rehearsal configures exactly what production would.
///
///         Usage (dry-run first, no --broadcast):
///           EXAMPLE_OWNER=0x... forge script script/DeployExample.s.sol \
///             --rpc-url https://atlantic.dplabs-internal.com
///         EXAMPLE_OWNER must be the broadcasting account: the
///         configuration calls are onlyOwner.
contract DeployExample {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    uint256 internal constant ATLANTIC_CHAIN_ID = 688689;
    uint256 internal constant ANVIL_CHAIN_ID = 31337;
    uint256 internal constant EXAMPLE_BUDGET = 150_000_000_000_000; // 0.00015 PROS

    error UnsupportedChain(uint256 chainId);
    error ZeroOwner();

    event ExampleDeployed(address sponsor, address referenceApp, address owner);

    function run() external returns (address sponsorAddr, address appAddr) {
        if (block.chainid != ATLANTIC_CHAIN_ID && block.chainid != ANVIL_CHAIN_ID) {
            revert UnsupportedChain(block.chainid);
        }
        address owner = vm.envAddress("EXAMPLE_OWNER");
        if (owner == address(0)) revert ZeroOwner();

        vm.startBroadcast();
        GasPassNativeSponsor sponsor = new GasPassNativeSponsor(owner, ATLANTIC_CHAIN_ID, 0);
        ReferenceApp app = new ReferenceApp();
        sponsor.setTargetAllowlistEnabled(true);
        sponsor.setTargetAllowed(address(app), true);
        sponsor.grantSenderBudget(owner, EXAMPLE_BUDGET);
        vm.stopBroadcast();

        // Read-back: fail loudly rather than report a half-configured
        // deployment as ready.
        require(sponsor.owner() == owner, "owner read-back mismatch");
        require(sponsor.targetAllowlistEnabled(), "allowlist must be enabled");
        require(sponsor.targetAllowed(address(app)), "app must be allowlisted");
        require(sponsor.remainingBudget(owner) == EXAMPLE_BUDGET, "budget read-back mismatch");

        emit ExampleDeployed(address(sponsor), address(app), owner);
        return (address(sponsor), address(app));
    }
}
