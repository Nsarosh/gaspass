// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";

/// @title Phase8515Sergeant2 — Closer 13 CH-50 / C12-05 fix regressions
/// @notice Phase 8.5.15, Sergeant 2. Every `test_8515_CH50_*` below
///         FAILS on the 8.5.14 tree (HEAD a6f0741) and PASSES with the
///         8.5.15 fixes; the `test_8515_CH50_*_still*` positives PASS on
///         both trees and pin that the fix changes nothing legitimate.
///
///         CH-50 — the CH-10 end state was still reachable through the
///         DRAFT-update leg: bind-nonzero DRAFT -> zero the cap while
///         DRAFT (FG-7 exempt) -> activate -> fund (legacy path, gate
///         skipped while the defender is never configured) reaches a
///         bound + ACTIVE zero-cap policy, and one op then spends
///         0.307 ether, 30x the original 0.01-ether cap (Closer 13,
///         S2 end-to-end + S3 pre-funded proofs; coordinator re-ran
///         exact). Two legs, both closed here:
///         (a) FG-7 in `GasPassRegistry.updatePolicy`: the
///             maxSpendPerTx leg has NO DRAFT exemption any more — a
///             DRAFT zeroing over a nonzero deposit reverts
///             `CapRemovedWhileFunded`. (The other caps keep the DRAFT
///             exemption: only maxSpendPerTx feeds check 8 / P-FLOAT-1.)
///         (b) `GasPassPaymasterLib.depositToEntryPoint`: when a policy
///             is live-bound, a zero cap now reverts
///             `FundingGateRejected(policyId, "maxSpendPerTx-zero")`
///             unconditionally — the legacy gate skip while the
///             defender is never configured is closed for the cap leg.
///             Bootstrap funding (no policy bound) is unaffected.
///         (c) Same skip, same reason, in
///             `GasPassPaymasterLib.rebaselinePrechecks`: a rebaseline
///             must not adopt a direct deposit (F-S1-1) into E_p under
///             a zero-cap bound policy.
///         WHY this split, not a validate()/activatePolicy check: the
///         8.5.13 design deliberately keeps zero-cap creation AND
///         activation legal (`test_gate_maxSpendPerTxZero`,
///         `test_crit2_attackerSponsorActivateAuthorizeCannotSpend`,
///         `test_8513_CH10_prefundedZeroCapPolicyCannotBind` all pin
///         it — the allowlist is the choke point, and an unbound
///         zero-cap policy sponsors nothing). A blanket activation
///         gate would break those pinned properties; a validate-time
///         check would cost paymaster bytes (19 B of headroom) and
///         would leave the broken state in place instead of closing
///         the transitions into it. The two registry/lib gates close
///         every transition into bound+ACTIVE+funded+zero-cap, keep
///         every pinned property, and cost the paymaster 0 bytes
///         (registry + lib only).
///         P-FLOAT-1 after the fix: no UserOp can settle under a bound
///         policy with maxSpendPerTx == 0 — see the report for the
///         exact statement and proof (funding gates + deposit-zero
///         update gate + check 2b lower side).
contract Phase8515Sergeant2Test is GasPassHarness {
    uint256 internal constant FUND = 10 ether;
    uint256 internal constant ORIGINAL_CAP = 0.01 ether;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

    // ================= CH-50 leg (a): FG-7, pre-funded DRAFT =================

    /// @notice CH-50, S3 sequence: on a unit pre-funded with 10 ether
    ///         while unbound, bind a 0.01-ether DRAFT policy, then zero
    ///         its cap while DRAFT. OLD code: the update succeeds
    ///         (FG-7 exempts DRAFT) and activation then reaches the
    ///         CH-10 end state. NEW code: the update reverts
    ///         `CapRemovedWhileFunded` — the deposit is nonzero.
    function test_8515_CH50_prefundedDraftCapZeroingReverts() public {
        assertEq(paymaster.getDeposit(), FUND, "unit pre-funded while unbound");
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        paymaster.setPolicyAllowed(id, true);
        assertEq(paymaster.boundPolicyId(), id, "policy bound while DRAFT");

        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, id)
        );
        registry.updatePolicy(id, upd);
        assertEq(
            registry.getPolicy(id).maxSpendPerTx, ORIGINAL_CAP, "cap unchanged after revert"
        );
        assertEq(paymaster.getDeposit(), FUND, "deposit untouched");
    }

    // ================= CH-50 leg (b): legacy funding gate =================

    /// @notice CH-50, S2 sequence (state level): on an UNFUNDED unit,
    ///         bind a 0.01-ether DRAFT policy, zero the cap while DRAFT
    ///         (deposit is zero, so leg (a) passes), activate — then
    ///         legacy-fund 1 ether with the defender never configured.
    ///         OLD code: the deposit succeeds (gate skipped) and the
    ///         unit is bound + ACTIVE + funded + zero-cap. NEW code:
    ///         the deposit reverts
    ///         `FundingGateRejected(id, "maxSpendPerTx-zero")`.
    function test_8515_CH50_unfundedDraftZeroingThenLegacyFundReverts() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        assertEq(pm2.boundPolicyId(), id, "policy bound while DRAFT");

        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(id, upd); // deposit is zero: leg (a) passes
        assertEq(registry.getPolicy(id).maxSpendPerTx, 0, "cap zeroed while DRAFT");
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        assertTrue(registry.isPolicyActive(id), "zero-cap policy ACTIVE");

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.FundingGateRejected.selector, id, "maxSpendPerTx-zero"
            )
        );
        pm2.depositToEntryPoint(1 ether);
        assertEq(pm2.getDeposit(), 0, "no deposit landed");
        assertEq(pm2.expectedDeposit(), 0, "no ledger backing");
    }

    // ================= CH-50 leg (c): rebaseline adoption =================

    /// @notice CH-50, rebaseline leg: the S2 sliver state (bound +
    ///         ACTIVE + zero-cap, unfunded) plus a within-delta direct
    ///         deposit (0.0005 ether < delta) plus an owner rebaseline.
    ///         OLD code: the rebaseline succeeds and adopts the dust
    ///         surplus into E_p (expectedDeposit becomes 0.0005 ether),
    ///         giving the zero-cap policy ledger backing. NEW code:
    ///         the rebaseline reverts
    ///         `FundingGateRejected(id, "maxSpendPerTx-zero")`.
    function test_8515_CH50_zeroCapBoundPolicyCannotGainLedgerBackingViaRebaseline() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(id, upd);
        registry.activatePolicy(id);

        vm.deal(attacker, 1 ether);
        vm.prank(attacker);
        entryPoint.depositTo{value: 0.0005 ether}(address(pm2));
        assertEq(pm2.getDeposit(), 0.0005 ether, "direct deposit landed");
        assertEq(pm2.expectedDeposit(), 0, "ledger still zero before rebaseline");

        pm2.pause();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.FundingGateRejected.selector, id, "maxSpendPerTx-zero"
            )
        );
        pm2.rebaselineDeposit();
        assertEq(pm2.expectedDeposit(), 0, "no ledger backing adopted");
    }

    // ================= Positives: nothing legitimate changes =================

    /// @notice Leg (a) is deposit-gated, not status-gated: a DRAFT
    ///         zeroing over a ZERO deposit still succeeds — the
    ///         legitimate unfunded-DRAFT workflow is unchanged.
    ///         (Passes on both trees.)
    function test_8515_CH50_draftCapZeroingOverZeroDepositStillAllowed() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(id, upd);
        assertEq(registry.getPolicy(id).maxSpendPerTx, 0, "DRAFT zeroing over zero deposit ok");
    }

    /// @notice The DRAFT exemption survives for the OTHER caps: on a
    ///         FUNDED unit, a DRAFT policy's perUserCap can still be
    ///         zeroed — only maxSpendPerTx lost the exemption.
    ///         (Passes on both trees.)
    function test_8515_CH50_otherCapDraftZeroingStillExempt() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.perUserCap = 0;
        registry.updatePolicy(id, upd);
        assertEq(registry.getPolicy(id).perUserCap, 0, "other-cap DRAFT zeroing still exempt");
        assertEq(
            registry.getPolicy(id).maxSpendPerTx, ORIGINAL_CAP, "maxSpendPerTx untouched"
        );
    }

    /// @notice Leg (b) is cap-gated, not defender-gated: a bound
    ///         NONZERO-cap policy on a never-configured-defender unit
    ///         still legacy-funds exactly as before (bootstrap/legacy
    ///         funding unchanged). (Passes on both trees.)
    function test_8515_CH50_nonzeroCapLegacyFundStillUngated() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        registry.activatePolicy(id);
        pm2.depositToEntryPoint(1 ether);
        assertEq(pm2.getDeposit(), 1 ether, "nonzero-cap legacy funding unchanged");
        assertEq(pm2.expectedDeposit(), 1 ether, "ledger tracks it");
    }

    /// @notice The `checkFundingGate` diagnostic already reported the
    ///         zero-cap rejection before this fix (`_derive` checks the
    ///         cap first); leg (b) aligns enforcement with it. A
    ///         zero-cap bound policy reports (false,
    ///         "maxSpendPerTx-zero") on both trees.
    function test_8515_CH50_checkFundingGateReportsZeroCap() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = ORIGINAL_CAP;
        bytes32 id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(id, upd);
        (bool ok, string memory reason) = pm2.checkFundingGate(id, 0);
        assertFalse(ok, "gate must not pass a zero-cap policy");
        assertEq(reason, "maxSpendPerTx-zero", "diagnostic names the cap");
    }

    /// @dev A fresh paymaster unit with NO EntryPoint deposit (unlike
    ///     `freshPaymaster`, which funds 10 ether): the S2 sequence
    ///     needs the zero-deposit start.
    function _freshUnfundedPaymaster() internal returns (GasPassPaymaster pm) {
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pm), 100 ether);
        assertEq(pm.getDeposit(), 0, "fresh unit unfunded");
    }
}

/// @notice Minimal ERC-4337 v0.7 account for the CH-50 inclusion test
///         (same shape as `U7MockAccount` in
///         `tests/integration/U7RealEntryPoint.t.sol`).
contract CH50MockAccount {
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

/// @title Phase8515Sergeant2EntryPoint — CH-50 end-to-end (real EntryPoint)
/// @notice The exact Closer 13 S2 reproduction, now reverting: the
///         500-gwei op shape whose worst-case cost is
///         1,170,000 gas x 500 gwei = 0.585 ether (30x the 0.01-ether
///         cap as a worst case; true charge 0.307068 ether on the old
///         code) is built and submitted through the REAL canonical
///         EntryPoint v0.7.0 bytecode (etched, codehash pinned — same
///         fixture as `U7RealEntryPointTest`). On the old code the
///         DRAFT cap-zeroing succeeds and this op settles; on the fixed
///         code the zeroing reverts at `updatePolicy` (leg (a)) and the
///         op itself reverts `MaxSpendPerTxExceeded` under the intact
///         0.01-ether cap.
contract Phase8515Sergeant2EntryPointTest is Test {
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
    CH50MockAccount internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

    uint256 internal constant ORIGINAL_CAP = 0.01 ether;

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

        account = new CH50MockAccount();
        vm.deal(address(account), 1 ether);
    }

    function _policyWithCap(uint256 cap) internal view returns (SponsorshipPolicy memory policy) {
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
            maxSpendPerTx: cap,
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

    /// @dev The S2 op shape (U7 builder at 500 gwei): call 100,000 +
    ///      verification 100,000 + preVerification 20,000 = 220,000,
    ///      so check 8 sees worstCaseCost = (220,000 + 300,000 +
    ///      650,000) x 500 gwei = 1,170,000 x 500 gwei = 0.585 ether.
    function _buildOp500gwei(address sender, bytes32 policyId, uint48 validUntil)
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
            nonce: 0,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(500 gwei) << 128) | 500 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _handleOps(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    /// @notice CH-50 end-to-end: the DRAFT cap-zeroing that used to
    ///         unlock the 0.307-ether settle now reverts
    ///         `CapRemovedWhileFunded`; the control op under the intact
    ///         0.01-ether cap then reverts `MaxSpendPerTxExceeded` with
    ///         the exact S2 worst-case figure, and nothing executes or
    ///         moves.
    function test_8515_CH50_sliverEndToEndNowReverts() public {
        SponsorshipPolicy memory p = _policyWithCap(ORIGINAL_CAP);
        bytes32 id = registry.createPolicy(p);
        registry.authorizeUser(id, address(account), 0);
        paymaster.setPolicyAllowed(id, true);
        assertEq(paymaster.boundPolicyId(), id, "policy bound while DRAFT");

        PackedUserOperation memory op =
            _buildOp500gwei(address(account), id, uint48(block.timestamp + 900));

        // The sliver attempt: zero the cap while DRAFT over live funds.
        // OLD code: succeeds, and the op below then settles at a true
        // charge of 0.307068 ether. NEW code: reverts here.
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        bool reverted = false;
        try registry.updatePolicy(id, upd) {
            reverted = false;
        } catch {
            reverted = true;
        }
        assertTrue(reverted, "CH-50: DRAFT cap-zeroing over live funds must revert");
        assertEq(
            registry.getPolicy(id).maxSpendPerTx, ORIGINAL_CAP, "cap unchanged after revert"
        );

        // Activate, then the control op under the intact 0.01-ether
        // cap: pin the exact worst-case figure at direct validation
        // first (the S2 control shape).
        registry.activatePolicy(id);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.MaxSpendPerTxExceeded.selector,
                uint256(1_170_000) * 500 gwei,
                ORIGINAL_CAP
            )
        );
        vm.prank(ENTRYPOINT);
        paymaster.validatePaymasterUserOp(op, keccak256("ch50-op-1"), 0);

        // The op still reverts under the intact cap: nothing executes,
        // nothing moves.
        vm.expectRevert();
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
        assertEq(paymaster.getDeposit(), 10 ether, "deposit untouched");
        assertEq(paymaster.settledSpent(), 0, "nothing settled");
    }
}
