// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, DepositInfo, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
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

    /// @notice ERC-1155 receiver hooks (Phase 8.4): the account must be
    ///         able to HOLD an entitlement NFT for the transfer/expiry
    ///         T4-extension tests. Pure receiver acceptance; no other
    ///         behaviour change.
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
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. Unlike the harness deploySystem()
    ///      rigs, THIS rig's deployment addresses coincide with the
    ///      pinned rig's — its controller codehash EQUALS the merged
    ///      tree's rig pin — so the pin check passes and the CANCEL
    ///      branch fires `StreamCancelledFallbackToBase`, not the
    ///      pin-mismatch fallback (proven by the -vvvv trace: the
    ///      `isStreamCancelled` staticcall is reached and returns
    ///      true). This is the one D2-C pin that asserts the cancel
    ///      selector branch itself, rather than the pin-first
    ///      fallback (see RemediationR1.t.sol header).
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);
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
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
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
        // Phase 8.5 (8.5-CRIT-2): deployment flow — the paymaster
        // owner allowlists the policy (default DENY otherwise).
        paymaster.setPolicyAllowed(policyId, true);
    }

    function _createActivePolicyFrom(SponsorshipPolicy memory p, address who)
        internal
        returns (bytes32 policyId)
    {
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        // Phase 8.5 (8.5-CRIT-2): deployment flow — allowlist (see above).
        // Guarded: a policy bound to ANOTHER paymaster must not be
        // allowlisted here (`setPolicyAllowed` reverts
        // `WrongPaymasterBound` for it) — leave it unallowlisted
        // instead of reverting the helper.
        if (p.paymaster == address(paymaster)) {
            paymaster.setPolicyAllowed(policyId, true);
        }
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
        vm.expectRevert(abi.encodeWithSelector(IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due"));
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
        vm.expectRevert(abi.encodeWithSelector(IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due"));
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
        vm.expectRevert(abi.encodeWithSelector(IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due"));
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

    // ================= T4 extensions (Phase 8.4) =================
    // Each test proves the simulation -> inclusion window is closed
    // for a state change: the op is first validated successfully
    // (the bundler-simulation step, via the same
    // `validatePaymasterUserOp` the EntryPoint runs), the state is
    // then changed, and `handleOps` must reject the op — nothing
    // executes, the sponsor is not charged, and the reservation /
    // stream state stays consistent. A `FailedOp` /
    // `FailedOpWithRevert` log from the canonical EntryPoint is
    // required as the inclusion-rejection signal (custom-error
    // validation reverts are caught by the EntryPoint and reported
    // as events, not as a `handleOps` revert — unlike AA32, which
    // reverts `handleOps` itself).

    uint256 internal constant T4_WORST = 1_170_000 gwei; // default op worst-case
    uint256 internal constant T4_COST = 0.00032 ether;

    /// @notice Run the EntryPoint's inclusion-time validation for `op`
    ///         and require success (the simulation step). Returns the
    ///         `postOp` context.
    /// @dev Phase 8.5.8 (O-E1): `maxCost` is passed as 0, NOT
    ///      `T4_WORST`. The prank call below does NOT debit the
    ///      prefund (only the real EntryPoint's
    ///      `_validatePaymasterPrepayment` does that), so the true
    ///      `prefund_current` for this simulation is 0 — passing
    ///      `T4_WORST` would make the two-sided funding check
    ///      observe a phantom −0.00117 ether gap and halt with
    ///      `UnaccountedSurplus`. The worst-case cost is unaffected
    ///      (`max(maxCost, fullCost) == fullCost == T4_WORST` for
    ///      the default op), so every other check behaves identically.
    ///      Real `handleOps` passes the true prefund; this helper is
    ///      simulation-only.
    function _validateOk(PackedUserOperation memory op, bytes32 userOpHash)
        internal
        returns (bytes memory context)
    {
        vm.prank(ENTRYPOINT);
        (context,) = paymaster.validatePaymasterUserOp(op, userOpHash, 0);
    }

    /// @notice `handleOps` must reject the op: the canonical EntryPoint
    ///         reverts the whole batch with
    ///         `FailedOpWithRevert(0, "AA33 reverted", <paymaster
    ///         revert>)` when paymaster validation reverts with a
    ///         custom error (verified empirically against the etched
    ///         v0.7.0 bytecode — the rejection is a revert, not merely
    ///         a `FailedOp` event). Nothing executes and the sponsor is
    ///         not charged.
    /// @param innerRevert The paymaster's revert data (e.g.
    ///        `abi.encodeWithSelector(PolicyNotActive.selector, id)`).
    function _handleOpsExpectRejection(PackedUserOperation memory op, bytes32 policyId, bytes memory innerRevert)
        internal
    {
        uint256 valueBefore = target.value();
        uint256 spentBefore = registry.getUserSpent(policyId, address(account));
        uint256 policySpentBefore = registry.getPolicySpent(policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOpWithRevert.selector, 0, "AA33 reverted", innerRevert
            )
        );
        _handleOps(op);
        assertEq(target.value(), valueBefore, "rejected op must not execute");
        assertEq(registry.getUserSpent(policyId, address(account)), spentBefore, "sponsor must not be charged");
        assertEq(registry.getPolicySpent(policyId), policySpentBefore, "policy spend must not move");
    }

    /// @notice Canonical v0.7 `getUserOpHash` for a packed op (the
    ///         EntryPoint computes this internally; the SDK reservation
    ///         client must reserve for exactly this hash). Verified by
    ///         the positive-control reservation test below: a wrong
    ///         computation fails validation with ReservationRequired.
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

    function _deployReservation() internal returns (SponsorshipReservation res) {
        res = new SponsorshipReservation(address(registry), address(stream), address(paymaster), address(this));
        res.setReserver(address(this), true);
        paymaster.setReservation(address(res));
    }

    /// @notice T4-ext (1) — policy PAUSED between simulation and
    ///         inclusion: validation passed, then `pausePolicy`, then
    ///         inclusion rejects (stored status re-checked fresh).
    function test_t4ext_policyPausedBetweenSimulationAndInclusion() public {
        bytes32 id = _createActivePolicy(address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-pause"));
        registry.pausePolicy(id);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.PolicyNotActive.selector, id)
        );
    }

    /// @notice T4-ext (2) — authorization REVOKED between simulation
    ///         and inclusion: inclusion rejects, sponsor not charged.
    function test_t4ext_authRevokedBetweenSimulationAndInclusion() public {
        bytes32 id = _createActivePolicy(address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-revoke"));
        registry.revokeAuthorization(id, address(account));
        _handleOpsExpectRejection(
            op,
            id,
            abi.encodeWithSelector(
                GasPassPaymaster.UserNotAuthorized.selector, id, address(account)
            )
        );
    }

    /// @notice T4-ext (3) — entitlement TRANSFERRED between simulation
    ///         and inclusion: the account gifts its NFT away, so
    ///         inclusion re-checks the (now zero) balance and rejects.
    function test_t4ext_nftTransferredBetweenSimulationAndInclusion() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.entitlementTokenId = 1;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        nft.mintEntitlement(address(account), 1, 1);
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-transfer"));
        // The account itself gifts the entitlement away (via its
        // SimpleAccount-style execute).
        bytes memory giftCalldata =
            abi.encodeWithSelector(GasPassNFT.gift.selector, beneficiary, uint256(1), uint256(1));
        bytes memory execCalldata =
            abi.encodeWithSelector(bytes4(0xb61d27f6), address(nft), uint256(0), giftCalldata);
        (bool ok,) = address(account).call(execCalldata);
        require(ok, "account gift failed");
        assertEq(nft.entitlementOf(address(account), 1), 0, "entitlement left the account");
        _handleOpsExpectRejection(
            op,
            id,
            abi.encodeWithSelector(
                GasPassPaymaster.EntitlementInvalid.selector, id, address(account)
            )
        );
    }

    /// @notice T4-ext (4) — entitlement EXPIRED between simulation and
    ///         inclusion: the token expiry clamps `validUntil` (R2),
    ///         and the EntryPoint rejects past it (AA32).
    function test_t4ext_entitlementExpiredBetweenSimulationAndInclusion() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.entitlementTokenId = 1;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        nft.setTokenExpiry(1, block.timestamp + 100);
        nft.mintEntitlement(address(account), 1, 1);
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-token-expiry"));
        vm.warp(block.timestamp + 101);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due"
            )
        );
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
        assertEq(registry.getUserSpent(id, address(account)), 0, "nothing recorded");
    }

    /// @notice T4-ext (5) — policy EXPIRED between simulation and
    ///         inclusion, with budget assertions: the sponsor budget
    ///         and per-user spend do not move (extends the existing
    ///         T4 policy-expiry test, which asserts execution only).
    function test_t4ext_policyExpiredBudgetUnmoved() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.expiry = block.timestamp + 100;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-policy-expiry"));
        vm.warp(block.timestamp + 101);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due"
            )
        );
        _handleOps(op);
        assertEq(target.value(), 0, "nothing executed");
        assertEq(registry.getUserSpent(id, address(account)), 0, "nothing recorded");
        assertEq(registry.getPolicySpent(id), 0, "policy budget unmoved");
    }

    /// @notice T4-ext (6) — stream CANCELLED between simulation and
    ///         inclusion, where the stream quota is LOAD-BEARING: the
    ///         base per-user cap (T4_WORST) is fully spent, so
    ///         validation passes only because the stream accrued 0.1
    ///         ether. After cancellation the inclusion-time
    ///         re-validation sees 0 stream quota and rejects
    ///         (InsufficientQuota) — the op is not executed and the
    ///         stream is never debited.
    /// @dev Phase 8.5 (8.5-LOW-10) moved the load-bearing axis from
    ///      the DAILY limit to the per-user cap: the daily ledger now
    ///      bounds TOTAL spend (base + stream), so stream accrual no
    ///      longer extends daily admission — a daily limit below the
    ///      worst-case cost refuses the op at SIMULATION time too, and
    ///      cancellation cannot flip the daily check. The per-user-cap
    ///      axis carries the same fail-closed property (the defender's
    ///      `checkQuota` counts checkpointed stream quota since the
    ///      Phase 8.4 follow-up fix for F-8.4-1 — see
    ///      `Phase84FollowUpFixes.t.sol::test_f841_streamBackedOpValidatesWhenBaseExhausted`).
    function test_t4ext_streamCancelledBetweenSimulationAndInclusion() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.perUserCap = T4_WORST; // base covers exactly one op
        p.dailySpendLimit = 0; // unlimited: the daily axis must not bind
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        bytes32 streamId = stream.createStream(
            id, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(id, address(account), streamId);
        _createActivePolicyFrom(p, address(account));
        // Base quota fully spent before simulation (after binding:
        // recordSpend needs the policy to exist).
        vm.prank(address(paymaster));
        registry.recordSpend(id, address(account), T4_WORST);
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether of stream quota
        stream.checkpointStream(streamId); // Phase 8.4 R4: materialise accrual (accruedQuota is checkpointed)
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-stream-cancel"));
        stream.cancelStream(streamId);
        _handleOpsExpectRejection(
            op,
            id,
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientQuota.selector, T4_WORST, 0
            )
        );
        assertEq(stream.accruedQuota(streamId), 0, "cancelled stream accrues nothing");
        assertEq(stream.getStream(streamId).spent, 0, "cancelled stream never debited");
    }

    /// @notice T4-ext (6b) — the R-1 `postOp` guard, proved DIRECTLY
    ///         (not via `handleOps`): validate with a live stream
    ///         (context pins the stream), cancel it, then call `postOp`
    ///         with the stale context — it reverts `StreamDebitFailed`
    ///         instead of falling back to the base ledger. HONEST
    ///         LIMIT: through `handleOps` this path is UNREACHABLE —
    ///         inclusion re-runs validation fresh, sees the cancelled
    ///         stream, pins `bytes32(0)`, and settles base-only (see
    ///         `test_t4ext_streamCancelledSettlesBaseOnly`). The
    ///         `postOp` guard is defence-in-depth for a stale context,
    ///         not a path `handleOps` can take.
    /// @notice T4-ext (6b) — FLIPPED by the D2-C overturn (Phase
    ///         8.5.59, gate 5): a stream cancelled between simulation
    ///         and inclusion, where the op is settled DIRECTLY via
    ///         `postOp` (pranked as the EntryPoint), now settles
    ///         base-only, RECORDED — the cancel-branch fallback
    ///         event fires (this rig's controller is PINNED — see
    ///         the contract header), `SpendSettled` records
    ///         streamPortion 0 / basePortion 0.00097 ether, the
    ///         `settled` mark is set, and a retry is an idempotent
    ///         no-op. (Pre-D2-C the postOp was expected to revert
    ///         `StreamDebitFailed`.)
    function test_t4ext_streamCancelledPostOpSettlesBaseOnlyDirectly() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        bytes32 streamId = stream.createStream(
            id, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(id, address(account), streamId);
        _createActivePolicy(address(account));
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        bytes32 userOpHash = keccak256("t4-stream-postop");
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        bytes memory context = _validateOk(op, userOpHash);
        stream.cancelStream(streamId);
        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamCancelledFallbackToBase(streamId, T4_COST + 650_000 gwei);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            id, address(account), userOpHash, PostOpMode.opSucceeded, T4_COST, 0, T4_COST + 650_000 gwei, 650_000 gwei
        );
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.opSucceeded, context, T4_COST, 1 gwei);
        assertEq(
            registry.getUserSpent(id, address(account)), T4_COST + 650_000 gwei,
            "base ledger recorded the settled cost"
        );
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertTrue(paymaster.settled(userOpHash), "settled postOp marks settled");

        // EntryPoint retry is an idempotent no-op: no revert, no
        // second charge.
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.postOpReverted, context, T4_COST, 1 gwei);
        assertEq(
            registry.getUserSpent(id, address(account)), T4_COST + 650_000 gwei, "retry charges nothing"
        );
        assertTrue(paymaster.settled(userOpHash), "retry leaves the settled mark");
    }

    /// @notice T4-ext (6c) — the reachable counterpart of (6b): a
    ///         stream cancelled between simulation and inclusion, where
    ///         the BASE quota alone covers the op, settles base-only —
    ///         the op executes, the base ledger records the full spend,
    ///         and the cancelled stream is never debited.
    function test_t4ext_streamCancelledSettlesBaseOnly() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        bytes32 streamId = stream.createStream(
            id, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(id, address(account), streamId);
        _createActivePolicy(address(account));
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        _validateOk(op, keccak256("t4-stream-baseonly"));
        stream.cancelStream(streamId);
        _handleOps(op);
        assertEq(target.value(), 1, "op executes base-only");
        assertGt(registry.getUserSpent(id, address(account)), 0, "base ledger records the spend");
        assertEq(stream.getStream(streamId).spent, 944497000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
    }

    /// @notice T4-ext (7a) — positive control: a mandatory-policy op
    ///         with a valid pre-reservation for its exact userOpHash
    ///         executes through the real EntryPoint and the reservation
    ///         settles (also proves `_userOpHash` matches the
    ///         EntryPoint's own computation).
    function test_t4ext_reservationValidExecutesAndSettles() public {
        SponsorshipReservation res = _deployReservation();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.requiresReservation = true;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        bytes32 hash = _userOpHash(op);
        res.reserve(hash, id, address(account), T4_WORST, bytes32(0), block.timestamp + 600);
        _handleOps(op);
        assertEq(target.value(), 1, "op executes");
        assertGt(registry.getUserSpent(id, address(account)), 0, "spend recorded");
        assertEq(
            uint256(res.getReservation(hash).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation settles"
        );
        assertEq(res.reservedFor(id, address(account)), 0, "aggregate freed after settle");
    }

    /// @notice T4-ext (7b) — reservation EXPIRED between simulation
    ///         and inclusion: the op was valid, then the reservation's
    ///         stored hour epoch advanced past `expiresEpoch`; inclusion
    ///         rejects (ReservationRequired), the sponsor is not
    ///         charged, and the expired reservation stays committed
    ///         until swept (fail-closed aggregate).
    function test_t4ext_reservationExpiredBetweenSimulationAndInclusion() public {
        SponsorshipReservation res = _deployReservation();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.requiresReservation = true;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        // Far-future caller anchor (no expiries to clamp it): the op
        // stays includable across the hour-boundary warp, so the ONLY
        // reason inclusion rejects is the expired reservation.
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 3500));
        bytes32 hash = _userOpHash(op);
        res.reserve(hash, id, address(account), T4_WORST, bytes32(0), block.timestamp + 600);
        _validateOk(op, hash);
        uint256 expiresEpoch = (block.timestamp + 600) / 1 hours;
        vm.warp((expiresEpoch + 1) * 1 hours + 1);
        registry.rolloverHour();
        _handleOpsExpectRejection(
            op,
            id,
            abi.encodeWithSelector(GasPassPaymaster.ReservationRequired.selector, id, hash)
        );
        assertEq(
            uint256(res.getReservation(hash).status),
            uint256(SponsorshipReservation.ReservationStatus.Pending),
            "expired reservation stays Pending until swept"
        );
        assertEq(res.reservedFor(id, address(account)), T4_WORST, "expired reservation still committed");
    }

    /// @notice T4-ext (7b-stale) — F-EPOCH-1: reservation EXPIRED
    ///         between simulation and inclusion with a STALE stored
    ///         hour epoch (NO rolloverHour). The epoch-based check
    ///         still reads the reservation valid, so inclusion does
    ///         NOT reject with ReservationRequired — it rejects with
    ///         AA32 instead: the paymaster clamped `validUntil` to
    ///         the reservation's stored `expiresAt` at validation,
    ///         and that expiry is now past. The sponsor is not
    ///         charged and nothing executes. This is the end-to-end
    ///         proof that mandatory-reservation expiry enforces even
    ///         when the epoch lags, with no TIMESTAMP on the
    ///         validation path. The far-future caller anchor (+3500)
    ///         proves the clamp — not the anchor — is what rejects.
    function test_t4ext_reservationExpiredStaleEpoch_rejectedAA32() public {
        SponsorshipReservation res = _deployReservation();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.requiresReservation = true;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 3500));
        bytes32 hash = _userOpHash(op);
        res.reserve(hash, id, address(account), T4_WORST, bytes32(0), block.timestamp + 600);
        _validateOk(op, hash);
        // Warp 1s past the reservation expiry — same hour bucket,
        // and deliberately NO rolloverHour: the stored epoch is stale.
        vm.warp(block.timestamp + 601);
        assertTrue(
            res.hasValidReservation(id, address(account), hash, T4_WORST),
            "stale epoch: view still reads true (documented R6 residue)"
        );
        vm.expectRevert(
            abi.encodeWithSelector(IEntryPointV07.FailedOp.selector, 0, "AA32 paymaster expired or not due")
        );
        _handleOps(op);
        assertEq(target.value(), 0, "rejected op must not execute");
        assertEq(registry.getUserSpent(id, address(account)), 0, "sponsor must not be charged");
        assertEq(
            uint256(res.getReservation(hash).status),
            uint256(SponsorshipReservation.ReservationStatus.Pending),
            "expired reservation stays Pending until swept"
        );
    }

    /// @notice T4-ext (7c) — reservation RELEASED between simulation
    ///         and inclusion: inclusion rejects (ReservationRequired),
    ///         sponsor not charged, released amount freed.
    function test_t4ext_reservationReleasedBetweenSimulationAndInclusion() public {
        SponsorshipReservation res = _deployReservation();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.requiresReservation = true;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, uint48(block.timestamp + 900));
        bytes32 hash = _userOpHash(op);
        res.reserve(hash, id, address(account), T4_WORST, bytes32(0), block.timestamp + 600);
        _validateOk(op, hash);
        res.release(hash);
        _handleOpsExpectRejection(
            op,
            id,
            abi.encodeWithSelector(GasPassPaymaster.ReservationRequired.selector, id, hash)
        );
        assertEq(res.reservedFor(id, address(account)), 0, "released amount freed");
    }

    // ================= T4-ext (8) — 8.5-CRIT-1: validUntil = 0 =================
    // A `validUntil` of 0 defeats EVERY expiry clamp in
    // `_packValidationData`: the clamps only move `validUntil`
    // downward, so `expiry < 0` is never true and the EntryPoint
    // treats 0 as "no expiry". The fix (Phase 8.5.1) rejects a zero
    // anchor in `_parseUserOp` on the 116-byte path with
    // `InvalidPaymasterData`, before any check runs — so the
    // EntryPoint reports the op as `FailedOpWithRevert(0, "AA33
    // reverted", InvalidPaymasterData())` and nothing executes.
    // Each test below drives a zero-anchor op through the REAL
    // `handleOps` against one expired expiry source (policy / auth /
    // token / stream end / reservation), plus a no-expiry control
    // proving the rejection is unconditional, plus a legacy-path
    // control proving the 84-byte format is unaffected. Fail-on-old-
    // code: with the fix stashed, every zero-anchor op below
    // EXECUTES (the bypass), so all six rejection tests fail.
    // The fix deliberately does NOT treat 0 as `now + window` —
    // that would reintroduce TIMESTAMP on the new path.

    /// @notice CRIT-1 — policy expiry clamp: the policy expired at
    ///         now+100, the op carries validUntil = 0. Rejected AA33
    ///         (InvalidPaymasterData), nothing executes, sponsor not
    ///         charged. Without the fix the op executes (validation
    ///         returns validationData 0 — "no expiry").
    function test_crit1_validUntilZero_policyExpiry_rejectedAA33() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.expiry = block.timestamp + 100;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        vm.warp(block.timestamp + 1000);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
    }

    /// @notice CRIT-1 — authorization expiry clamp: the authorization
    ///         expired at now+50, the op carries validUntil = 0.
    function test_crit1_validUntilZero_authExpiry_rejectedAA33() public {
        bytes32 id = _createActivePolicy(address(account));
        registry.authorizeUser(id, address(account), block.timestamp + 50);
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        vm.warp(block.timestamp + 1000);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
    }

    /// @notice CRIT-1 — entitlement-token expiry clamp: the token
    ///         expired at now+100, the account still holds it, the op
    ///         carries validUntil = 0.
    function test_crit1_validUntilZero_tokenExpiry_rejectedAA33() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        p.entitlementTokenId = 1;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        nft.setTokenExpiry(1, block.timestamp + 100);
        nft.mintEntitlement(address(account), 1, 1);
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        vm.warp(block.timestamp + 1000);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
    }

    /// @notice CRIT-1 — stream-end clamp: the linked stream ended at
    ///         now+100 (accrued 0.1 ether before then), the op carries
    ///         validUntil = 0.
    function test_crit1_validUntilZero_streamEnd_rejectedAA33() public {
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id
        // is the id the binding call below will mint.
        bytes32 id = defender.policyId();
        bytes32 streamId = stream.createStream(
            id, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 100
        );
        paymaster.setStream(id, address(account), streamId);
        _createActivePolicy(address(account));
        stream.setSpender(address(paymaster), true);
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        vm.warp(block.timestamp + 1000);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
    }

    /// @notice CRIT-1 — reservation-expiry clamp (mandatory policy):
    ///         the reservation expired at now+600 with a STALE stored
    ///         hour epoch (no rolloverHour — the F-EPOCH-1 residue),
    ///         the op carries validUntil = 0. The stale-epoch view
    ///         still reads the reservation valid, so without the fix
    ///         this op executes; with it, AA33 InvalidPaymasterData.
    function test_crit1_validUntilZero_reservationExpiry_rejectedAA33() public {
        SponsorshipReservation res = _deployReservation();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.requiresReservation = true;
        bytes32 id = _createActivePolicyFrom(p, address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        bytes32 hash = _userOpHash(op);
        res.reserve(hash, id, address(account), T4_WORST, bytes32(0), block.timestamp + 600);
        vm.warp(block.timestamp + 601);
        assertTrue(
            res.hasValidReservation(id, address(account), hash, T4_WORST),
            "stale epoch: view still reads true (documented R6 residue)"
        );
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
        assertEq(
            uint256(res.getReservation(hash).status),
            uint256(SponsorshipReservation.ReservationStatus.Pending),
            "expired reservation stays Pending until swept"
        );
    }

    /// @notice CRIT-1 — control: NO expiry is set anywhere (live
    ///         policy, live authorization, no token/stream/
    ///         reservation), yet a validUntil = 0 op is still
    ///         rejected. The zero-anchor rejection is unconditional,
    ///         not conditional on an expiry existing to clamp to.
    function test_crit1_validUntilZero_noExpiry_rejectedAA33() public {
        bytes32 id = _createActivePolicy(address(account));
        PackedUserOperation memory op = _buildOp(address(account), id, 0);
        _handleOpsExpectRejection(
            op, id, abi.encodeWithSelector(GasPassPaymaster.InvalidPaymasterData.selector)
        );
    }

    /// @notice CRIT-1 — legacy-path control: the 84-byte format
    ///         carries NO caller anchor (`callerValidUntil` is 0 by
    ///         construction and unused — the anchor is
    ///         `block.timestamp + validityWindow`), so the zero-anchor
    ///         rejection must NOT touch it. A legacy op still executes
    ///         through the real EntryPoint while
    ///         `legacyPaymasterDataAllowed` is true.
    function test_crit1_legacyPath_unaffected_executes() public {
        // Explicit opt-in before binding (default is now false).
        paymaster.setLegacyPaymasterDataAllowed(true);
        bytes32 id = _createActivePolicy(address(account));
        _handleOps(_buildOpLegacy(address(account), id));
        assertEq(target.value(), 1, "legacy op executes");
        assertGt(registry.getUserSpent(id, address(account)), 0, "spend recorded");
    }

    /// @notice LEGACY 84-byte paymasterAndData: `abi.encode(policyId)`
    ///         only (Phase 8.3, R1 migration format). Accepted only
    ///         while `legacyPaymasterDataAllowed` is true; anchors
    ///         `validUntil` at `block.timestamp + validityWindow`
    ///         inside the paymaster (TIMESTAMP path).
    function _buildOpLegacy(address sender, bytes32 policyId)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory callData =
            abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), policyId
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
}
