// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";

/// @title Phase8515Sergeant3Fixed — D-13 degraded-bound probe
/// @notice Phase 8.5.15, Sergeant 3. Passes on BOTH trees (verified
///         3/3 on base a6f0741 AND on the S2 fixed tree f608452) — the
///         e = 0 operational block it pins is the PRE-EXISTING check
///         10c, not part of S2's fix. What S2's fix changes is which
///         zero-cap states are reachable at all: on base the FUNDED
///         zero-cap state (E_p = 10 ether) is reachable and the op
///         settles there (Closer 13: 0.307 ether); on the fixed tree
///         only the e = 0 (modulo residue) state is reachable, and
///         check 10c blocks every op there. Do NOT read a pass here
///         as evidence for the fixed tree specifically — the fixed-tree
///         evidence is the sliver test FAILING there (§8.1).
///
///         Question probed: in the S2 zero-cap state (bound + ACTIVE +
///         zero-cap, NO ledger backing — legs (b)/(c) block funding and
///         rebaseline adoption), can a UserOp validate/settle against a
///         within-delta direct deposit (δ/2 = 0.0005 ether)?
///
///         The op is built small on purpose so its worst-case cost fits
///         under δ/2 at a faithful EntryPoint prefund: call 10k +
///         verification 10k + preVerification 2k + pmVerification 300k
///         (floor) + pmPostOp 650k (floor) = 972,000 gas x 0.5 gwei =
///         0.000486 ether = maxCost. Check 2b then reads
///         SHORT_obs = 0 − 0.0005 − 0.000486 = −0.000986 ≥ −δ, so the
///         funding-ledger check PASSES — the δ/2 bound is what check 2b
///         alone would allow. What blocks the op is check 10c, the
///         attributable-float cap: worstCaseCost 0.000486 > available 0
///         (E_p = 0, float target H = 0.0406286 ether).
///
///         Expected on the fixed tree: validate reverts
///         `InsufficientAttributableFloat(0.000486 ether, 0)` — proving
///         S2's operational claim ("no UserOp can settle under a bound
///         zero-cap policy") IN THE e = 0 CASE (no ledger residue).
///         It does NOT prove the claim for e > H (residue left by a
///         masked drain before zeroing — exactly P13-03, carried and
///         unproven on shipped code). See the S3 draft ledger §2.4.
contract Phase8515Sergeant3FixedTest is GasPassHarness {
    uint256 internal constant DELTA_HALF = 0.0005 ether;
    uint256 internal constant OP_FEE = 0.5 gwei;
    // (10_000 + 10_000 + 2_000 + 300_000 + 650_000) gas x 0.5 gwei
    // = 972,000 gas x 0.5 gwei = 486,000 gwei = 0.000486 ether.
    uint256 internal constant OP_WORST_CASE = 486_000 gwei;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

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

    function _zeroCapState() internal returns (GasPassPaymaster pm2, bytes32 id) {
        pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = 0.01 ether;
        id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(id, upd); // deposit zero: leg (a) passes
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        assertEq(pm2.expectedDeposit(), 0, "no ledger backing");
        assertEq(pm2.getDeposit(), 0, "no live deposit");
    }

    function _smallOp(address pm, bytes32 policyId) internal view returns (PackedUserOperation memory op) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory pmData = abi.encodePacked(
            pm,
            uint128(300_000),
            uint128(650_000),
            abi.encode(policyId, defaultValidUntil())
        );
        op = PackedUserOperation({
            sender: user,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((uint256(10_000) << 128) | 10_000),
            preVerificationGas: 2_000,
            gasFees: bytes32((uint256(OP_FEE) << 128) | OP_FEE),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    /// @notice Zero-cap state + within-delta direct deposit: check 2b
    ///         passes (SHORT_obs −0.000986 ≥ −δ) but check 10c blocks
    ///         the op — no ledger backing, no settle.
    function test_8515_D13_zeroCapDirectDepositOpBlockedByFloatCap() public {
        (GasPassPaymaster pm2, bytes32 id) = _zeroCapState();
        vm.deal(attacker, 1 ether);
        vm.prank(attacker);
        entryPoint.depositTo{value: DELTA_HALF}(address(pm2));
        assertEq(pm2.getDeposit(), DELTA_HALF, "direct deposit landed");
        assertEq(pm2.expectedDeposit(), 0, "ledger still zero");

        PackedUserOperation memory op = _smallOp(address(pm2), id);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.InsufficientAttributableFloat.selector,
                OP_WORST_CASE,
                0
            )
        );
        vm.prank(address(entryPoint));
        pm2.validatePaymasterUserOp(op, keccak256("s3-degraded-1"), OP_WORST_CASE);
    }

    /// @notice Same, with NO direct deposit at all: the op is still
    ///         blocked by check 10c (available 0). The direct deposit
    ///         is irrelevant to the block — only E_p matters.
    function test_8515_D13_zeroCapNoDepositOpBlockedByFloatCap() public {
        (GasPassPaymaster pm2, bytes32 id) = _zeroCapState();
        PackedUserOperation memory op = _smallOp(address(pm2), id);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.InsufficientAttributableFloat.selector,
                OP_WORST_CASE,
                0
            )
        );
        vm.prank(address(entryPoint));
        pm2.validatePaymasterUserOp(op, keccak256("s3-degraded-2"), OP_WORST_CASE);
    }

    /// @notice Control: the same small op shape validates fine under a
    ///         NONZERO-cap bound policy with ledger backing (1 ether
    ///         legacy-funded). Pins that the revert above is the float
    ///         cap, not a malformed op.
    function test_8515_D13_smallOpValidatesUnderFundedNonzeroCap() public {
        GasPassPaymaster pm2 = _freshUnfundedPaymaster();
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        p.maxSpendPerTx = 0.01 ether;
        bytes32 id = registry.createPolicy(p);
        pm2.setPolicyAllowed(id, true);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        pm2.depositToEntryPoint(1 ether);
        assertEq(pm2.expectedDeposit(), 1 ether, "ledger backing present");

        PackedUserOperation memory op = _smallOp(address(pm2), id);
        vm.prank(address(entryPoint));
        (bytes memory context, uint256 validationData) =
            pm2.validatePaymasterUserOp(op, keccak256("s3-degraded-3"), OP_WORST_CASE);
        assertGt(context.length, 0, "context returned");
        assertGt(validationData, 0, "validation data returned");
    }
}
