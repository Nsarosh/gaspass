// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../contracts/GasPassNFT.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";
import {MockEntryPoint} from "../tests/helpers/GasPassHarness.sol";

/// @title QuotaProofSim - Phase 8.5.78, Feature 5 (S3)
/// @notice Deploys the GasPass system on a LOCAL Anvil instance and
///         creates the policies the quota-proof simulation runner
///         needs, then prints every address + policy id as
///         `QP_ADDR <name>=<value>` lines for the bash runner to parse.
/// @dev LOCAL ANVIL ONLY. The broadcaster key is Anvil's well-known
///      test account #0 (public, funded only on local Anvil). Never
///      point this at a live network. No production secrets, no
///      deployment records touched (nothing is written to
///      deployments/; output is stdout only).
contract QuotaProofSim is Script {
    error LocalOnlyScript(uint256 chainId);

    /// @dev Bug hunt 2026-12-12 (B3): local-anvil-only script (the
    ///      A-Z audit guarded its sibling local scripts but missed
    ///      this one) — revert on any other chain BEFORE broadcast,
    ///      so an accidental --broadcast against Atlantic (688689)
    ///      or mainnet cannot deploy the mock-EntryPoint system with
    ///      the well-known anvil key.
    function _requireLocalChain() internal view {
        if (block.chainid != 31337) revert LocalOnlyScript(block.chainid);
    }

    // Anvil account #0 (broadcaster / owner / sponsor).
    address internal constant OWNER = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address internal constant USER = 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC;
    address internal constant USER2 = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;
    address internal constant GUARDIAN = 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65;

    // Anvil account #0 private key (well-known PUBLIC test key,
    // funded only on local Anvil; never use anywhere else).
    uint256 internal constant OWNER_PK =
        0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;

    function run() external {
        _requireLocalChain();
        // Broadcast as OWNER explicitly: forge script's dry-run
        // simulation otherwise uses its default sender, which is not
        // the owner of the deployed contracts, so owner-only calls
        // (setReserver, depositToEntryPoint) would revert.
        vm.startBroadcast(OWNER_PK);

        MockEntryPoint entryPoint = new MockEntryPoint();
        GasPassRegistry registry = new GasPassRegistry();
        GasStreamController stream = new GasStreamController(OWNER, address(registry));
        GasPassNFT nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", OWNER);

        // ONE policy per paymaster (registry F-U7-3 enforcement:
        // `PaymasterAlreadyBound` on a second createPolicy for the
        // same paymaster). Each policy therefore gets its own
        // defender (bound to the id the NEXT createPolicy assigns)
        // and its own paymaster, mirroring the test harness's
        // createActivePolicyOnFreshUnit pattern. All five share the
        // registry, stream, NFT, entry point and reservation.
        // Reserve-level scenarios never touch the EntryPoint, so no
        // paymaster is funded / deposited here.
        bytes32 idTight = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _tightPolicy(address(0)), USER
        );
        bytes32 idDefault = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _defaultPolicy(address(0)), USER
        );
        bytes32 idBudget = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _budgetPolicy(address(0)), USER
        );
        registry.authorizeUser(idBudget, USER2, 0);
        bytes32 idMandatory = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _mandatoryPolicy(address(0)), USER
        );
        bytes32 idBoundary = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _boundaryPolicy(address(0)), USER
        );
        // Dedicated policy for scenario 14 (expiry sweep): the other
        // policies are already committed by earlier scenarios, and a
        // reserve on a committed policy would revert before the
        // scenario even starts.
        bytes32 idSweep = _createPolicyWithPaymaster(
            registry, entryPoint, stream, _sweepPolicy(address(0)), USER2
        );

        // One shared reservation, stored-paymaster = the tight
        // policy's paymaster (the settle gate also accepts the
        // policy's own paymaster from the registry; the Anvil runner
        // only exercises reserve/release/releaseExpired, which do
        // not consult the stored paymaster).
        GasPassPaymaster firstPaymaster = _paymasterFor(idTight);
        SponsorshipReservation reservation = new SponsorshipReservation(
            address(registry), address(stream), address(firstPaymaster), OWNER
        );
        reservation.setReserver(OWNER, true);
        // Point every paymaster at the shared reservation.
        firstPaymaster.setReservation(address(reservation));
        _paymasterFor(idDefault).setReservation(address(reservation));
        _paymasterFor(idBudget).setReservation(address(reservation));
        _paymasterFor(idMandatory).setReservation(address(reservation));
        _paymasterFor(idBoundary).setReservation(address(reservation));
        _paymasterFor(idSweep).setReservation(address(reservation));
        registry.setEntitlementToken(address(nft));

        vm.stopBroadcast();

        console.log("QP_ADDR entryPoint=%s", address(entryPoint));
        console.log("QP_ADDR registry=%s", address(registry));
        console.log("QP_ADDR stream=%s", address(stream));
        console.log("QP_ADDR nft=%s", address(nft));
        console.log("QP_ADDR reservation=%s", address(reservation));
        console.log("QP_ADDR owner=%s", OWNER);
        console.log("QP_ADDR user=%s", USER);
        console.log("QP_ADDR user2=%s", USER2);
        console.log("QP_ADDR policyTight=%s", vm.toString(idTight));
        console.log("QP_ADDR policyDefault=%s", vm.toString(idDefault));
        console.log("QP_ADDR policyBudget=%s", vm.toString(idBudget));
        console.log("QP_ADDR policyMandatory=%s", vm.toString(idMandatory));
        console.log("QP_ADDR policyBoundary=%s", vm.toString(idBoundary));
        console.log("QP_ADDR policySweep=%s", vm.toString(idSweep));
    }

    // policyId -> paymaster deployed for it (one per policy).
    mapping(bytes32 => GasPassPaymaster) internal _paymasters;

    function _paymasterFor(bytes32 id) internal view returns (GasPassPaymaster) {
        return _paymasters[id];
    }

    /// @notice Deploys a defender (bound to the id the next
    ///         createPolicy will assign) + a paymaster for one policy,
    ///         then creates, authorizes and activates the policy.
    function _createPolicyWithPaymaster(
        GasPassRegistry registry,
        MockEntryPoint entryPoint,
        GasStreamController stream,
        SponsorshipPolicy memory p,
        address who
    ) internal returns (bytes32 id) {
        SelfDefendingController defender = new SelfDefendingController(
            address(registry), registry.previewNextPolicyId()
        );
        GasPassPaymaster paymaster = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            OWNER,
            GUARDIAN,
            900
        );
        p.paymaster = address(paymaster);
        id = registry.createPolicy(p);
        registry.authorizeUser(id, who, 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);
        _paymasters[id] = paymaster;
    }

    function _basePolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        address[] memory targets = new address[](1);
        targets[0] = address(0x0000000000000000000000000000000000000001); // placeholder target
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = bytes4(0x00000000);
        p = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: OWNER,
            paymaster: pm,
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 300_000,
            maxVerificationGasLimit: 150_000,
            maxPreVerificationGas: 50_000,
            maxSpendPerTx: 1 ether,
            perUserCap: 10 ether,
            sponsorBudget: 100 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: false
        });
    }

    function _tightPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
        p.perUserCap = 0.0015 ether;
    }

    function _defaultPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
    }

    function _budgetPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
        p.sponsorBudget = 0.0015 ether;
    }

    function _mandatoryPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
        p.requiresReservation = true;
    }

    /// @notice Sweep policy: default caps, reserved for scenario 14.
    function _sweepPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
    }

    /// @notice Exact-boundary policy: every binding cap equals one
    ///         worst-case op cost (1_170_000 gwei).
    function _boundaryPolicy(address pm) internal pure returns (SponsorshipPolicy memory p) {
        p = _basePolicy(pm);
        p.sponsorBudget = 1_170_000 gwei;
        p.perUserCap = 1_170_000 gwei;
        p.maxSpendPerTx = 1_170_000 gwei;
    }
}
