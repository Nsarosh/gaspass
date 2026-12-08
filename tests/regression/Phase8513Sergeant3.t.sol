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

/// @notice Minimal ERC-4337 v0.7 account (accept-all validateUserOp,
///         SimpleAccount-style `execute`). Local copy of the
///         EntryPointInclusion mock so this file is self-contained
///         (same shape as tests/regression/Phase858Sergeant1.t.sol).
contract S8513Account {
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

    function onERC1155Received(address, address, uint256, uint256, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return 0xf23a6e61;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return 0xbc197c81;
    }

    receive() external payable {}
}

/// @notice Minimal nonce read against the canonical EntryPoint
///         (NonceManager). The local `IEntryPointV07` does not
///         declare it; the etched v0.7 bytecode implements it.
interface S8513NonceManager {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @title Phase8513Sergeant3 — C12-02 drift fix + D-3 code-form derivation pins
/// @notice Phase 8.5.13, Sergeant 3 (D-3 re-derivation + records + C12-02 +
///         proof ledger). Real-EntryPoint v0.7 `handleOps` tests.
///         (1) C12-02: the 50-op long-run drift test — the guard for the
///         `OE1_POST_OP_TAIL_GAS` 16,800 → 17,944 recalibration. On the
///         OLD constant this test FAILS (cumulative SHORT_obs crosses
///         the 11,000-gas budget at op 10: 2,722 + 9 x 1,030 = 11,992,
///         op 10 = 11,992 > 11,000); on the fixed constant it passes
///         (cumulative ~1,742 gas after 50 ops). Fail-on-old was
///         demonstrated in a disposable copy outside the repo
///         (~/workspace/tmp-8513-mut/), never by touching the repo.
///         (2) C12-02, other direction: after settled volume the halt
///         still trips on a genuine shortfall (3-op bundle at 50 gwei:
///         op 3 sees SHORT_obs = S0 + 2 prefunds > H_halt and the
///         bundle aborts with `UnaccountedShortfall`).
///         (3) D-3: the code-form telescoping lemma, pinned by execution:
///         per epoch (since last rebaseline) SHORT_obs =
///         X_rev + E - D_dep, where X_rev = cumulative true charge of
///         reverted postOps (0 in this test — that leg is pinned by the
///         existing test_oe1_revertedPostOp_gapIsExactlyTheCharge),
///         E = cumulative net reconstruction error over settled ops,
///         D_dep = cumulative direct deposits. This test pins the
///         settled + direct-deposit legs exactly (integer-wei equality).
///         It is a derivation pin, NOT a fix regression test: the
///         identity holds on the old constant too (it is accounting,
///         not calibration).
/// @dev Local Foundry simulation against the etched canonical v0.7
///      bytecode (fixture `tests/fixtures/entrypoint-v07-runtime.hex`),
///      NOT a live-network proof. Fee is 1 gwei unless a test states
///      otherwise. `SHORT_obs` is read via the public view
///      `shortObservedAtValidation(prefund)` (prefund 0 when no
///      validation is running).
contract Phase8513Sergeant3Test is Test {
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
    S8513Account internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

    uint256 internal constant DRIFT_BUDGET_GAS = 11_000;
    uint256 internal constant HALT_BOUND = 0.06 ether;
    uint256 internal constant DELTA = 0.001 ether;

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

        account = new S8513Account();
        vm.deal(address(account), 1 ether);
    }

    // ---------- builders ----------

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

    function _fooCalldata() internal view returns (bytes memory) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        return abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
    }

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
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
            callData: _fooCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _deposit() internal view returns (uint256) {
        return entryPoint.balanceOf(address(paymaster));
    }

    function _shortObs(uint256 prefund) internal view returns (int256) {
        return paymaster.shortObservedAtValidation(prefund);
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return x >= 0 ? uint256(x) : uint256(-x);
    }

    /// @notice Settle one base-shape op at 1 gwei and return its
    ///         reconstruction error in gas (true charge - recorded).
    function _settleOne(bytes32 policyId) internal returns (int256 errGas) {
        uint256 nonce = S8513NonceManager(ENTRYPOINT).getNonce(address(account), 0);
        PackedUserOperation memory op =
            _buildOp(address(account), policyId, uint48(block.timestamp + 900), nonce, 1 gwei);
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        entryPoint.handleOps(_single(op), payable(beneficiary));
        uint256 trueCharge = depBefore - _deposit();
        uint256 recorded = paymaster.settledSpent() - spentBefore;
        errGas = int256(trueCharge / 1 gwei) - int256(recorded / 1 gwei);
    }

    function _single(PackedUserOperation memory op) internal pure returns (PackedUserOperation[] memory ops) {
        ops = new PackedUserOperation[](1);
        ops[0] = op;
    }

    // ================= (1) C12-02: long-run drift =================

    /// @notice LONG-RUN DRIFT (C12-02 guard): 50 settled base-only ops
    ///         via real `handleOps` (fee 1 gwei). Per op, the
    ///         reconstruction error must stay within the 11,000-gas
    ///         design budget AND the cumulative SHORT_obs must stay
    ///         within the same budget after EVERY op — i.e. the
    ///         reconstruction is (near-)unbiased over a long run, not
    ///         merely bounded per op. On the OLD tail constant
    ///         (16,800) the steady-state error is +1,030 gas/op, so
    ///         the cumulative crosses 11,000 gas at op 10 and this
    ///         test FAILS; on the recalibrated constant (17,944) the
    ///         steady-state error is +1 gas/op and the cumulative
    ///         after 50 ops is ~1,742 gas. The first op carries the
    ///         one-time nonce-0 effect (~1,693 gas) and is NOT
    ///         cumulative drift: it happens once per account, not
    ///         once per op.
    function test_c1202_longRunDrift_50opsWithinBudget() public {
        bytes32 id = _createActivePolicy(address(account));
        for (uint256 i = 0; i < 50; i++) {
            int256 errGas = _settleOne(id);
            emit log_named_int("C12-02 drift op error (gas)", errGas);
            assertLe(_abs(errGas), DRIFT_BUDGET_GAS, "per-op reconstruction error within budget");
            assertLe(
                _abs(_shortObs(0)), DRIFT_BUDGET_GAS * 1 gwei, "cumulative SHORT_obs within budget after every op"
            );
        }
        assertEq(target.value(), 50, "all fifty ops executed");
        emit log_named_int("C12-02 cumulative SHORT_obs after 50 ops (gas)", _shortObs(0) / 1 gwei);
        // Horizon at the measured residual (+1 gas/op steady state):
        // H_halt / (1 gas x fee) = ~60M ops @ 1 gwei — volume alone
        // can no longer self-trip the upper halt on any realistic
        // horizon. (Pre-fix: +1,030 gas/op -> ~58k @ 1 gwei.)
        assertLe(_abs(_shortObs(0)), 2_000 * 1 gwei, "cumulative drift after 50 ops is ~1.7k gas, not ~53k");
    }

    // ================= (2) C12-02: halt still trips =================

    /// @notice HALT STILL BINDS (C12-02, other direction): after 10
    ///         settled ops (drift does not trip — all 10 execute), a
    ///         3-op bundle at 50 gwei still aborts at validation with
    ///         `UnaccountedShortfall`. Op 3's validation sees
    ///         SHORT_obs = S0 + 2 prefunds (S0 = the small drift
    ///         residue from the 10 settled ops), which exceeds
    ///         H_halt — the halt's security function is intact: it
    ///         still trips on a genuine shortfall (here, two
    ///         outstanding prefunds inside one bundle). Deposit,
    ///         target and ledger are unchanged by the aborted bundle.
    function test_c1202_haltStillTripsOnGenuineShortfall() public {
        bytes32 id = _createActivePolicy(address(account));
        for (uint256 i = 0; i < 10; i++) {
            _settleOne(id);
        }
        // All 10 executed: drift did not trip the halt (had it
        // tripped, `handleOps` would have reverted). No cumulative
        // bound is asserted here — that is the 50-op test's job, and
        // it is the only assertion that differs between the old and
        // new constants. This test passes on the old constant too:
        // the halt mechanism itself is unchanged by the fix.
        assertEq(target.value(), 10, "ten drift ops executed without tripping");

        uint256 fee = 50 gwei;
        uint256 prefund = 1_170_000 * fee; // 0.0585 ether per op
        int256 s0 = _shortObs(0);
        uint256 nonce0 = S8513NonceManager(ENTRYPOINT).getNonce(address(account), 0);
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        for (uint256 i = 0; i < 3; i++) {
            ops[i] = _buildOp(address(account), id, uint48(block.timestamp + 900), nonce0 + i, fee);
        }
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector,
                2,
                "AA33 reverted",
                abi.encodeWithSelector(
                    GasPassPaymaster.UnaccountedShortfall.selector, s0 + int256(2 * prefund), HALT_BOUND
                )
            )
        );
        entryPoint.handleOps(ops, payable(beneficiary));
        assertEq(_deposit(), depBefore, "deposit unchanged by an aborted bundle");
        assertEq(target.value(), 10, "nothing executes in an aborted bundle");
        assertEq(paymaster.settledSpent(), spentBefore, "ledger unchanged by an aborted bundle");
    }

    // ================= (3) D-3: code-form telescoping lemma =================

    /// @notice TELESCOPING LEMMA (D-3 re-derivation pin): per epoch
    ///         (since deployment — no rebaseline has run here),
    ///         SHORT_obs = X_rev + E - D_dep exactly, in wei.
    ///         X_rev = 0 here (no reverted postOp — that leg is
    ///         pinned by the existing
    ///         test_oe1_revertedPostOp_gapIsExactlyTheCharge, which
    ///         proves SHORT_obs rises by exactly the unrecorded
    ///         charge); E = the summed per-op reconstruction errors;
    ///         D_dep = the in-band direct deposit (0.0005 ether,
    ///         inside [-delta, H_halt], so ops still validate).
    ///         Also pins the code-form E_p identity at the end state:
    ///         expectedDeposit() == fundedTotal + ledgerAdjustment
    ///         - settledSpent - withdrawnTotal. This test is a
    ///         derivation pin, NOT a fix regression test: the
    ///         identity holds on the old tail constant too.
    function test_d3_telescopingLemma_codeFormEp() public {
        bytes32 id = _createActivePolicy(address(account));
        // In-band direct deposit: moves SHORT_obs by exactly -D_dep.
        uint256 directDeposit = 0.0005 ether;
        vm.deal(address(this), directDeposit);
        entryPoint.depositTo{value: directDeposit}(address(paymaster));
        assertEq(_shortObs(0), -int256(directDeposit), "direct deposit moves SHORT_obs by exactly -D_dep");

        // Settle 5 ops, summing the per-op reconstruction errors.
        int256 sumErrWei;
        for (uint256 i = 0; i < 5; i++) {
            uint256 nonce = S8513NonceManager(ENTRYPOINT).getNonce(address(account), 0);
            PackedUserOperation memory op =
                _buildOp(address(account), id, uint48(block.timestamp + 900), nonce, 1 gwei);
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            entryPoint.handleOps(_single(op), payable(beneficiary));
            sumErrWei += int256(depBefore - _deposit()) - int256(paymaster.settledSpent() - spentBefore);
        }
        assertEq(target.value(), 5, "all five ops executed");

        // SHORT_obs = E - D_dep exactly (X_rev = 0 in this test).
        assertEq(_shortObs(0), sumErrWei - int256(directDeposit), "telescoping lemma holds exactly");
        // Code-form E_p identity at the end state.
        int256 formula = int256(paymaster.fundedTotal()) + paymaster.ledgerAdjustment()
            - int256(paymaster.settledSpent()) - int256(paymaster.withdrawnTotal());
        assertEq(paymaster.expectedDeposit(), formula, "code-form E_p identity holds");
        // fundingSnapshot (D0_p) is NOT part of the identity: it is
        // still 0 for this policy (legacy funding path never sets
        // it) while E_p and SHORT_obs are correct — the spec-form
        // identity that needs D0_p is not executable; see
        // docs/D3_REDERIVATION_8_5_13.md.
        assertEq(paymaster.fundingSnapshot(id), 0, "D0_p is 0 on the legacy funding path");
    }
}
