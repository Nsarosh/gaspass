// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Minimal ERC-4337 v0.7 account for U-7 inclusion tests
///         (same shape as `EntryPointInclusionTest.Mock4337Account`).
contract U7MockAccount {
    function validateUserOp(PackedUserOperation calldata, bytes32, uint256 missingAccountFunds)
        external
        returns (uint256)
    {
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            require(ok, "account cannot pay missing funds");
        }
        return 0;
    }

    function execute(address dest, uint256 value, bytes calldata func) external {
        (bool ok,) = dest.call{value: value}(func);
        require(ok, "account execute failed");
    }

    receive() external payable {}
}

/// @title U7RealEntryPoint — Phase 8.5.8, Sergeant 2 (U-7 §7 treatment)
/// @notice The same falsification tests as `U7FundingLedger.t.sol`,
///         executed through the REAL canonical EntryPoint v0.7.0
///         bytecode (etched from `tests/fixtures/entrypoint-v07-runtime.hex`,
///         codehash pinned). This is the only place the two-sided
///         check is proven at INCLUSION (not just in a direct
///         validation call): a direct deposit must make `handleOps`
///         revert, and a clean settle must leave `SHORT_obs` inside
///         `[-δ, H_halt]` so the NEXT op still validates (no false
///         halt from the postOp reserve over-record — the real charge
///         is at most the reserve, so the drift is bounded and
///         non-positive).
/// @dev LOCAL simulation (anvil/forge), NOT a live-network proof.
contract U7RealEntryPointTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    U7MockAccount internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal attacker = makeAddr("attacker");
    address internal beneficiary = makeAddr("beneficiary");

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
        paymaster.addStake{value: 1 ether}(3600);

        account = new U7MockAccount();
        vm.deal(address(account), 1 ether);
    }

    // --- builders (mirroring EntryPointInclusionTest) -----------------

    function _defaultPolicy() internal view returns (SponsorshipPolicy memory policy) {
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 500_000,
            maxVerificationGasLimit: 500_000,
            maxPreVerificationGas: 500_000,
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

    function _createActivePolicy(address who) internal returns (bytes32 policyId) {
        SponsorshipPolicy memory p = _defaultPolicy();
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
    }

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        return _buildOpWithNonce(sender, policyId, validUntil, 0);
    }

    function _buildOpWithNonce(address sender, bytes32 policyId, uint48 validUntil, uint256 nonce)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory callData =
            abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
        bytes memory pmData = abi.encodePacked(
            address(paymaster),
            uint128(300_000),
            uint128(650_000),
            abi.encode(policyId, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _handleOps(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    function _directDeposit(uint256 amount) internal {
        vm.deal(attacker, amount);
        vm.prank(attacker);
        entryPoint.depositTo{value: amount}(address(paymaster));
    }

    // --- F-U7-1 at inclusion ------------------------------------------

    function test_u7_realEP_directDepositHaltsInclusion() public {
        bytes32 id = _createActivePolicy(address(account));
        _directDeposit(1 ether);
        assertEq(paymaster.getDeposit(), 11 ether, "real D grew by the direct deposit");
        assertEq(paymaster.fundedTotal(), 10 ether, "ledger did not record it");
        assertEq(paymaster.shortObserved(), int256(-1 ether));

        // Pin the reason at direct validation first (the EntryPoint
        // wraps a validation revert in FailedOp, so the inclusion
        // assertion below is a bare revert + state assertions).
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        vm.prank(ENTRYPOINT);
        paymaster.validatePaymasterUserOp(op, keccak256("u7-op-1"), 0);

        vm.expectRevert();
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
        assertEq(registry.getUserSpent(id, address(account)), 0, "nothing recorded");
        assertEq(paymaster.getDeposit(), 11 ether, "deposit untouched by the rejected op");
    }

    function test_u7_realEP_dustSplitHaltsInclusion() public {
        bytes32 id = _createActivePolicy(address(account));
        for (uint256 i = 0; i < 25; i++) {
            _directDeposit(0.0004 ether);
        }
        assertEq(paymaster.shortObserved(), int256(-0.01 ether), "cumulative dust == 0.01 ether");
        vm.expectRevert();
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 0, "nothing executed");
    }

    // --- Clean settle: no false halt (drift bounded, non-positive) ----

    function test_u7_realEP_cleanSettleKeepsShortInBand() public {
        bytes32 id = _createActivePolicy(address(account));
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 1, "target.foo() executed");
        uint256 spent = registry.getUserSpent(id, address(account));
        assertGt(spent, 0, "spend recorded");
        // The funding ledger records the reconstructed TRUE charge
        // (O-E1 §9b), the registry the reserve over-record: the
        // ledger figure is positive and bounded by the registry one.
        uint256 recorded = paymaster.settledSpent();
        assertGt(recorded, 0, "true charge recorded in the funding ledger");
        assertLe(recorded, spent, "true charge <= settled cost (reserve is the upper bound)");

        // The real charge is at most the recorded settled cost (the
        // reserve is an upper bound), so SHORT_obs drifts DOWN by at
        // most the reserve (0.00065 ether at 1 gwei) and never up
        // past 0 — inside [-δ, H_halt] either way.
        int256 shortObs = paymaster.shortObserved();
        assertGe(shortObs, -int256(paymaster.FUNDING_DELTA()), "drift within dust tolerance");
        assertLe(shortObs, int256(paymaster.FUNDING_HALT_BOUND()), "drift within halt bound");

        // The NEXT op still validates and executes: no false halt.
        // (Second op needs nonce 1 — the first execution consumed nonce 0.)
        _handleOps(_buildOpWithNonce(address(account), id, uint48(block.timestamp + 900), 1));
        assertEq(target.value(), 2, "second op executed after a settle");
    }

    // --- Recovery path end-to-end --------------------------------------

    function test_u7_realEP_rebaselineCannotAdoptSurplusAboveDelta() public {
        // 8.5.6 §9 change 14 / 8.5.5 §7.4: a 1-ether surplus is NOT
        // adoptable — the rebaseline reverts with the lower-side halt
        // instead of laundering it. Inclusion is NOT restored on this
        // unit: recovery is drain-then-abandon (see the mock-EP
        // cannot-adopt test for the full drain assertions).
        bytes32 id = _createActivePolicy(address(account));
        _directDeposit(1 ether);
        vm.expectRevert();
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 0);

        paymaster.pause();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-1 ether), paymaster.FUNDING_DELTA()
            )
        );
        paymaster.rebaselineDeposit();
        assertEq(paymaster.shortObserved(), int256(-1 ether), "surplus still unattributed");
        paymaster.unpause();

        vm.expectRevert();
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 0, "unit stays halted: surplus above delta is never adoptable");
    }

    function test_u7_realEP_rebaselineRestoresInclusionForDust() public {
        // Dust recovery still works end-to-end through the REAL
        // EntryPoint: a within-δ surplus is adopted as a funding
        // event, and the next op executes.
        bytes32 id = _createActivePolicy(address(account));
        _directDeposit(0.0005 ether);
        paymaster.pause();
        paymaster.rebaselineDeposit();
        assertEq(paymaster.shortObserved(), 0, "re-anchored");
        paymaster.unpause();

        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 1, "op executes after reconciliation");
        assertGt(registry.getUserSpent(id, address(account)), 0);
    }
}
