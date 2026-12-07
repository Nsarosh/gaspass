// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, DepositInfo, FailedOp} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Minimal ERC-4337 v0.7 account for inclusion tests: accepts
///         every UserOp (returns validationData 0, no time bounds of
///         its own) and executes `execute(address,uint256,bytes)`
///         (selector 0xb61d27f6, the SimpleAccount convention the
///         harness's `executeCalldata` targets). It pays
///         `missingAccountFunds` to the EntryPoint if asked — with a
///         paymaster present that is 0, but the account is funded
///         anyway so the test never depends on that assumption.
contract Mock4337Account {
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

/// @title EntryPointInclusion — Phase 8.3 design test T4
/// @notice Inclusion-time enforcement through the REAL canonical
///         EntryPoint v0.7 bytecode (etched from the Atlantic fixture
///         `tests/fixtures/entrypoint-v07-runtime.hex`, codehash
///         pinned). This is the ONLY test in the suite that executes
///         `handleOps`: it proves the `validUntil` clamp (R1–R3) is
///         enforced at INCLUSION by the EntryPoint itself (AA32 — the
///         paymaster's window; AA22 is the account's own window) —
///         validation returning a past `validUntil` is not an
///         unenforced advisory, and an op validated before an expiry
///         cannot execute after it.
/// @dev This is a LOCAL simulation of inclusion (anvil/forge), NOT a
///      live-network proof and NOT a safe-mode compliance claim: the
///      EntryPoint does not check opcodes — that needs a Debug-API
///      tracer (design T13). What it proves is the AA32 mechanism:
///      the EntryPoint re-runs `validatePaymasterUserOp` at inclusion
///      and rejects ops whose clamped `validUntil` has passed.
contract EntryPointInclusionTest is Test {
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
    Mock4337Account internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

    function setUp() public {
        vm.warp(1_700_000_000);
        // Real canonical EntryPoint v0.7.0 runtime code (live eth_getCode, Atlantic).
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry));
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        // Fund + stake the paymaster against the REAL EntryPoint.
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
        paymaster.addStake{value: 1 ether}(3600);

        account = new Mock4337Account();
        vm.deal(address(account), 1 ether);
    }

    // ---------- local builders (mirroring GasPassHarness) ----------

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
            status: PolicyStatus.DRAFT
        });
    }

    function _createActivePolicy(address who) internal returns (bytes32 policyId) {
        SponsorshipPolicy memory p = _defaultPolicy();
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
    }

    function _createActivePolicyFrom(SponsorshipPolicy memory p, address who)
        internal
        returns (bytes32 policyId)
    {
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
    }

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil)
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
            uint128(500_000),
            abi.encode(policyId, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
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

    // ================= T4: inclusion-time enforcement =================

    /// @notice T4 — an op inside its validity window executes through
    ///         the real EntryPoint: the target is called and the spend
    ///         is recorded.
    function test_t4_handleOpsExecutesOpWithinValidUntil() public {
        bytes32 id = _createActivePolicy(address(account));
        _handleOps(_buildOp(address(account), id, uint48(block.timestamp + 900)));
        assertEq(target.value(), 1, "target.foo() executed");
        assertGt(registry.getUserSpent(id, address(account)), 0, "spend recorded");
    }

    /// @notice T4 — an op whose caller-supplied validUntil has passed
    ///         is rejected by the EntryPoint itself (AA32): nothing
    ///         executes and nothing is recorded. The paymaster's
    ///         validation does not revert for this op — the ENTRYPOINT
    ///         is the enforcer.
    function test_t4_handleOpsRejectsOpPastValidUntil() public {
        bytes32 id = _createActivePolicy(address(account));
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 100));
        vm.warp(block.timestamp + 101);
        vm.expectRevert(abi.encodeWithSelector(FailedOp.selector, 0, "AA32 paymaster expired or not due"));
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
        assertEq(registry.getUserSpent(id, address(account)), 0, "nothing recorded");
    }

    /// @notice T4/R3 — the op's caller anchor is far in the future
    ///         (now+900) but the POLICY expired at now+100: the
    ///         paymaster clamps validUntil to the policy expiry at
    ///         inclusion-time re-validation, and the EntryPoint rejects
    ///         the op (AA32). This is the end-to-end proof that expiry
    ///         enforcement survived the move from a validation revert
    ///         to the validUntil clamp.
    function test_t4_handleOpsRejectsOpPastPolicyExpiryClamp() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.expiry = block.timestamp + 100;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.warp(block.timestamp + 101);
        vm.expectRevert(abi.encodeWithSelector(FailedOp.selector, 0, "AA32 paymaster expired or not due"));
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
    }

    /// @notice T4/R3 — same mechanism for AUTHORIZATION expiry: the
    ///         auth expired at now+50, the op was validated before it,
    ///         and inclusion after it is rejected (AA32).
    function test_t4_handleOpsRejectsOpPastAuthExpiryClamp() public {
        bytes32 id = _createActivePolicy(address(account));
        registry.authorizeUser(id, address(account), block.timestamp + 50);
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 900));
        vm.warp(block.timestamp + 51);
        vm.expectRevert(abi.encodeWithSelector(FailedOp.selector, 0, "AA32 paymaster expired or not due"));
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
    }

    /// @notice T4 — AA32 boundary: at EXACTLY validUntil the op is
    ///         still includable (the EntryPoint rejects only when
    ///         validUntil is strictly in the past). Same convention as
    ///         the registry's exclusive expiry boundary.
    function test_t4_handleOpsAtExactlyValidUntilSucceeds() public {
        bytes32 id = _createActivePolicy(address(account));
        PackedUserOperation memory op =
            _buildOp(address(account), id, uint48(block.timestamp + 100));
        vm.warp(block.timestamp + 100); // exactly at validUntil
        _handleOps(op);
        assertEq(target.value(), 1, "executed at exactly validUntil");
    }

    /// @notice T4/Phase 4 — `getDepositInfo` against the REAL
    ///         canonical EntryPoint bytecode returns the live deposit
    ///         and stake record (not a mock): 10 ether deposited,
    ///         1 ether staked, delay 3600, not yet unlocking.
    function test_t4_realEntryPointDepositInfo() public view {
        DepositInfo memory info = paymaster.getDepositInfo();
        assertEq(info.deposit, 10 ether, "real deposit");
        assertTrue(info.staked, "real stake");
        assertEq(info.stake, 1 ether, "real stake amount");
        assertEq(info.unstakeDelaySec, 3600, "real unstake delay");
        assertEq(info.withdrawTime, 0, "not unlocking");
    }
}
