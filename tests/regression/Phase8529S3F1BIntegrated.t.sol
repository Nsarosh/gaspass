// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";
import {S3Account, INonceManagerS3} from "./Phase8523Sergeant3.t.sol";
import {B1RogueMockController} from "./Phase8529S3F1B.t.sol";

/// @title Phase 8.5.29 Sergeant 1 — S3F1 Architecture B INTEGRATED experiment
/// @notice TRANSIENT ONLY. Runs ONLY under the transient lib patch that
///         adds the debit-path pin check to `debitStream` with
///         `S3F1_PINNED_CONTROLLER_CODEHASH` set to this rig's honest
///         controller codehash (logged by test_BI1_pinValue). Do NOT run
///         on the final tree: without the patch the rogue ops drain and
///         BI3/BI4 fail by design. After the experiment this file is
///         REMOVED from `tests/` (a copy is kept at
///         `logs_8529/Phase8529S3F1BIntegrated.t.sol.txt`) and the lib is
///         restored (sha256-verified). See the S3F1 report §Phase 4b.
contract Phase8529S3F1BIntegratedTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant PIN_FALLBACK =
        keccak256("StreamControllerPinMismatchFallbackToBase(bytes32,uint256)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S3Account internal account;
    B1RogueMockController internal rogue;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    bytes32 internal policyId;
    bytes32 internal streamId;
    bytes32 internal pin;

    // Rogue unit.
    GasPassPaymaster internal pmRogue;
    bytes32 internal pidRogue;
    bytes32 internal sidRogue;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        rogue = new B1RogueMockController();
        rogue.setRegistry(address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));
        vm.deal(address(paymaster), 100 ether);
        account = new S3Account();
        vm.deal(address(account), 1 ether);

        policyId = defender.policyId();
        _createActivePolicy(address(account));
        streamId = stream.createStream(
            policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, address(account), streamId);
        stream.setSpender(address(paymaster), true);
        paymaster.setPolicyAllowed(policyId, true);
        paymaster.depositToEntryPoint(10 ether);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "fixture must accrue 0.1 ether");

        pin = _codehash(address(stream));

        // Rogue unit: same registry, rogue controller, live 0.1-ether stream.
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmRogue = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(def2), address(rogue), address(this), guardian, 900
        );
        vm.deal(address(pmRogue), 100 ether);
        pidRogue = def2.policyId();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pmRogue);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, pidRogue, "previewed policy id went stale");
        registry.authorizeUser(pidRogue, address(account), 0);
        registry.activatePolicy(pidRogue);
        sidRogue = keccak256("bi-rogue-stream");
        rogue.seedStream(sidRogue, address(account), pidRogue, 0.1 ether, block.timestamp + 1 days);
        rogue.setSpender(address(pmRogue), true);
        pmRogue.setStream(pidRogue, address(account), sidRogue);
        pmRogue.setPolicyAllowed(pidRogue, true);
        pmRogue.depositToEntryPoint(10 ether);
    }

    function _codehash(address a) internal view returns (bytes32 h) {
        assembly {
            h := extcodehash(a)
        }
    }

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

    function _createActivePolicy(address who) internal returns (bytes32 id) {
        SponsorshipPolicy memory p = _defaultPolicy();
        id = registry.createPolicy(p);
        registry.authorizeUser(id, who, 0);
        registry.activatePolicy(id);
        paymaster.setPolicyAllowed(id, true);
    }

    function _fooCalldata() internal view returns (bytes memory) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        return abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
    }

    function _buildOpFor(address pmAddr, bytes32 pid, address sender, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory pmData = abi.encodePacked(
            pmAddr, uint128(300_000), uint128(650_000), abi.encode(pid, uint48(block.timestamp + 900))
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: _fooCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _buildOp(address sender, uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        return _buildOpFor(address(paymaster), policyId, sender, nonce, feePerGas);
    }

    function _userOpHash(PackedUserOperation memory op) internal view returns (bytes32) {
        bytes32 pack = keccak256(
            abi.encode(
                op.sender,
                op.nonce,
                keccak256(op.initCode),
                keccak256(op.callData),
                op.accountGasLimits,
                op.preVerificationGas,
                op.gasFees,
                keccak256(op.paymasterAndData)
            )
        );
        return keccak256(abi.encode(pack, ENTRYPOINT, block.chainid));
    }

    function _nonce(address sender) internal view returns (uint256) {
        return INonceManagerS3(ENTRYPOINT).getNonce(sender, 0);
    }

    function _summarize(Vm.Log[] memory logs)
        internal
        pure
        returns (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nPin)
    {
        uint256 nUoe;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == UOE) nUoe++;
        }
        successes = new bool[](nUoe);
        costs = new uint256[](nUoe);
        uint256 k;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == UOE) {
                (, bool success, uint256 aCost,) = abi.decode(logs[i].data, (uint256, bool, uint256, uint256));
                successes[k] = success;
                costs[k] = aCost;
                k++;
            } else if (logs[i].topics[0] == SPEND) {
                nSpend++;
            } else if (logs[i].topics[0] == POSTOP_REVERT_REASON) {
                nPostOpReason++;
            } else if (logs[i].topics[0] == PIN_FALLBACK) {
                nPin++;
            }
        }
    }

    // ============ BI1: report this rig's pin value (patch input) ============

    function test_BI1_pinValue() public {
        emit log_named_bytes32("BI1 honest controller codehash (patch PIN to this)", pin);
        emit log_named_bytes32("BI1 rogue mock codehash (must differ)", _codehash(address(rogue)));
        assertTrue(pin != _codehash(address(rogue)), "pin must differ from the rogue codehash");
    }

    // ============ BI2: honest bundle settles via stream under the pin ============

    function test_BI2_honestBundleSettlesViaStream() public {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        uint256 spentBefore = stream.getStream(streamId).spent;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nPin) =
            _summarize(logs);
        assertTrue(successes[0], "honest op must succeed under the pin");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nPin, 0, "pin fallback must NOT fire for the honest controller");
        assertTrue(paymaster.settled(h), "settled mark set");
        assertGt(stream.getStream(streamId).spent, spentBefore, "stream debited, not base-only");
        emit log_named_uint("BI2 honest bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    // ============ BI3: rogue BURN controller settles base-only via the pin (no drain) ============

    function test_BI3_rogueBurnSettlesBaseOnlyViaPin() public {
        rogue.setMode(1);
        PackedUserOperation memory op =
            _buildOpFor(address(pmRogue), pidRogue, address(account), _nonce(address(account)), 1 gwei);
        uint256 depBefore = entryPoint.balanceOf(address(pmRogue));
        uint256 benBefore = beneficiary.balance;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nPin) =
            _summarize(logs);
        assertTrue(successes[0], "rogue-burn op must SUCCEED (pin fallback, not a revert)");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason: no drain");
        assertEq(nPin, 1, "exactly one pin-fallback event");
        uint256 depAfter = entryPoint.balanceOf(address(pmRogue));
        assertEq(depBefore - depAfter, costs[0], "deposit delta equals the recorded charge");
        assertEq(beneficiary.balance - benBefore, costs[0], "beneficiary paid exactly the charge");
        emit log_named_uint("BI3 rogue-burn-via-pin actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_uint("BI3 rogue-burn-via-pin SHORT_obs-scale charge (wei)", costs[0]);
    }

    // ============ BI4: rogue CHEAP-REVERT controller settles base-only via the pin (A9 closed) ============

    function test_BI4_rogueCheapRevertSettlesBaseOnlyViaPin() public {
        rogue.setMode(3);
        PackedUserOperation memory op =
            _buildOpFor(address(pmRogue), pidRogue, address(account), _nonce(address(account)), 1 gwei);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nPin) =
            _summarize(logs);
        assertTrue(successes[0], "rogue cheap-revert op must SUCCEED (pin fallback, not a revert)");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason: A9 drain closed by the pin");
        assertEq(nPin, 1, "exactly one pin-fallback event");
        emit log_named_uint("BI4 rogue-cheap-revert-via-pin actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    // ============ BI5: cancelled stream on the PINNED controller still reverts loud (R-1) ============

    /// @notice R-1 scenario, in the correct order: validate WHILE the
    ///         stream is live (ctx carries the real streamId), THEN
    ///         cancel, THEN postOp with the original ctx. Cancelling
    ///         BEFORE validation is a different case: validation sees
    ///         `isStreamInactive` and zeroes the streamId in the ctx,
    ///         so postOp settles base-only without ever reaching the
    ///         cancelled branch.
    function test_BI5_cancelledPinnedStreamSettlesViaCancelFallback() public {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = paymaster.validatePaymasterUserOp(op, h, 0);
        stream.cancelStream(streamId);
        vm.prank(ENTRYPOINT);
        (bool ok, bytes memory ret) =
            address(paymaster).call(abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei)));
        // 8.5.96 flip: D2-C shipped — cancelled pinned stream
        // settles base-only recorded via cancel fallback.
        assertTrue(ok, "cancelled pinned stream settles base-only (D2-C)");
        assertEq(ret.length, 0, "no revert returndata");
        assertTrue(paymaster.settled(h), "settled mark set");
        assertEq(registry.getUserSpent(policyId, address(account)), 0.00097 ether, "recorded base-only");
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
    }
}
