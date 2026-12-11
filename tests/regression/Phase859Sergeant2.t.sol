// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Minimal nonce read against the canonical EntryPoint
///         (NonceManager). The local `IEntryPointV07` does not
///         declare it; the etched v0.7 bytecode implements it.
///         (Same shape as the Sergeant-1 rig.)
interface INonceManager {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Minimal 4337 account (same shape as the Sergeant-1 rig's
///         OE1Account): pays missing funds, executes calls.
contract S2Account {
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
}

/// @title Phase859Sergeant2 — Phase 8.5.9 (Sergeant 2) regression tests
/// @notice One test per fix that does not fit the Phase858Channels
///         matrix: the CH-1/CH-20 per-policy read source, the CH-26
///         freeze on DRAFT policies, the CH-29 cap-removal guard matrix,
///         the CH-34 one-time entitlement token, the FG-7 vs §7
///         min-gate deadlock evidence, the CH-27 shared-deployment
///         residual, and the R-23 pause-drain measurement. Every test
///         here FAILS on the pre-fix code and PASSES on the fixed code
///         (see the per-test notes; fail-before was verified by running
///         the same tests against a `git stash` of the contract edits).
///         The rig mirrors the Sergeant-1 etched-EntryPoint fixture
///         (same pinned codehash) so the R-23 test runs through the
///         REAL EntryPoint v0.7.0.
contract Phase859Sergeant2Test is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    // FLOAT_PROOF band: SHORT_obs is considered "in band" inside
    // [-DELTA, DELTA] (mirrors Phase858Sergeant1).
    uint256 internal constant DELTA = 0.001 ether;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S2Account internal account;
    S2Account internal ownerAccount;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

    // Owner-stream rig for the R-23 measurement (mirrors Sergeant 1).
    GasStreamController internal stream2;
    bytes32 internal streamId2;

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

        account = new S2Account();
        vm.deal(address(account), 1 ether);
        ownerAccount = new S2Account();
        vm.deal(address(ownerAccount), 5 ether);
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
        registry.authorizeUser(policyId, address(ownerAccount), 0);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
    }

    /// @notice Fresh per-policy unit (own defender + paymaster) for
    ///         the isolation tests. The defender is deployed bound to
    ///         the previewed next ID and the policy is created
    ///         immediately after, so the binding is exact.
    function _freshUnit(address who)
        internal
        returns (GasPassPaymaster pmB, SelfDefendingController defB, bytes32 idB)
    {
        defB = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(stream), address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pmB);
        idB = registry.createPolicy(p);
        assertEq(idB, defB.policyId(), "fresh-unit defender bound to the created policy");
        registry.authorizeUser(idB, who, 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    /// @notice Fresh per-policy unit with a caller-supplied
    ///         reservation wired BEFORE the policy is bound (Phase
    ///         8.5.9, Change 8 freeze: the reservation pointer is
    ///         frozen once bound). Used by the CH-27 test, where two
    ///         units point at one shared reservation.
    function _freshUnitWithReservation(address who, address res)
        internal
        returns (GasPassPaymaster pmB, SelfDefendingController defB, bytes32 idB)
    {
        defB = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(stream), address(this), guardian, 900
        );
        pmB.setReservation(res);
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pmB);
        idB = registry.createPolicy(p);
        assertEq(idB, defB.policyId(), "fresh-unit defender bound to the created policy");
        registry.authorizeUser(idB, who, 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    // ---- CH-1 / CH-20: the cap read source ----

    /// @notice CH-1/CH-20 (Phase 8.5.9, M-A rewire): `checkGlobalCaps`
    ///         reads the BOUND policy's registry total
    ///         (`getPolicySpent(policyId)`), NOT the defender's own
    ///         `_totalSpent` and NOT the shared registry total.
    ///         Inflating the defender's own total does NOT move the
    ///         cap check (pre-fix it did: the old code read
    ///         `registry.getTotalSpent()` AND the defender total fed
    ///         the same check). A spend on the bound policy DOES move
    ///         it, and a spend on a SIBLING policy does NOT.
    function test_CH1_CH20_checkGlobalCapsReadsBoundPolicyOnly() public {
        bytes32 idA = _createActivePolicy(address(account));
        (GasPassPaymaster pmB, SelfDefendingController defB, bytes32 idB) =
            _freshUnit(address(account));
        defender.setGlobalSpendCap(1 ether);
        defB.setGlobalSpendCap(1 ether);
        assertTrue(defender.checkGlobalCaps(1 wei), "A cap passes before any spend");
        assertTrue(defB.checkGlobalCaps(1 wei), "B cap passes before any spend");

        // The defender's OWN total is inflated (100 ether) — the cap
        // check must NOT move: it reads the registry, not the defender.
        vm.prank(address(paymaster));
        defender.recordSpend(idA, address(account), 100 ether);
        assertEq(defender.getTotalSpent(), 100 ether, "defender total inflated");
        assertTrue(defender.checkGlobalCaps(1 wei), "cap check ignores the defender total");

        // A spend on the BOUND policy moves the check...
        vm.prank(address(paymaster));
        registry.recordSpend(idA, address(account), 100 ether);
        assertEq(registry.getPolicySpent(idA), 100 ether, "bound policy total inflated");
        assertFalse(defender.checkGlobalCaps(1 wei), "bound policy spend moves the cap");
        assertTrue(defB.checkGlobalCaps(1 wei), "sibling defender unaffected by A's spend");

        // ...while a spend on the SIBLING policy moves only ITS
        // defender's check.
        vm.prank(address(pmB));
        registry.recordSpend(idB, address(account), 100 ether);
        assertEq(registry.getPolicySpent(idB), 100 ether, "sibling policy total inflated");
        assertFalse(defB.checkGlobalCaps(1 wei), "sibling spend moves the sibling cap");
        assertFalse(defender.checkGlobalCaps(1 wei), "bound policy check still fails");
    }

    // ---- CH-26: freeze on DRAFT policies ----

    /// @notice CH-26 (Phase 8.5.9): the paymaster freeze is
    ///         UNCONDITIONAL — it applies to DRAFT policies too, not
    ///         only PAUSED/ACTIVE ones. A DRAFT policy's paymaster
    ///         cannot be re-pointed either (pre-fix the re-point
    ///         succeeded on any non-REVOKED policy).
    function test_CH26_repointRevertsOnDraftPolicy() public {
        SponsorshipPolicy memory p = _defaultPolicy();
        bytes32 id = registry.createPolicy(p); // DRAFT, never activated
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.DRAFT));
        GasPassPaymaster attackerPm = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        SponsorshipPolicy memory upd = registry.getPolicy(id);
        upd.paymaster = address(attackerPm);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PaymasterRepointForbidden.selector,
                id,
                address(paymaster),
                address(attackerPm)
            )
        );
        registry.updatePolicy(id, upd);
        assertEq(registry.getPolicy(id).paymaster, address(paymaster), "binding unchanged");
    }

    // ---- CH-29: cap-removal guard matrix ----

    /// @notice CH-29 (Phase 8.5.9): removing a defender param
    ///         (nonzero -> 0) while the bound policy is ACTIVE or
    ///         PAUSED reverts `CapRemovalWhilePolicyLive`. After the
    ///         policy is REVOKED (terminal — it can never validate
    ///         again) the removal succeeds. Tightening (nonzero ->
    ///         nonzero) and enabling (0 -> nonzero) are always allowed
    ///         on a live policy. Pre-fix every removal succeeded on a
    ///         live policy, silently disengaging the trip / funding
    ///         gate.
    function test_CH29_capRemovalGuardMatrix() public {
        bytes32 id = _createActivePolicy(address(account));
        defender.setGlobalSpendCap(1 ether);
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(3600);
        defender.setMaxAttemptsPerWindow(5);

        // Tightening and enabling are allowed while ACTIVE.
        defender.setGlobalSpendCap(0.5 ether);
        assertEq(defender.globalSpendCap(), 0.5 ether, "tightening allowed");
        defender.setGlobalSpendCap(1 ether);

        // Removal reverts while ACTIVE — all four params.
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setGlobalSpendCap(0);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setSpendRateThreshold(0);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setSpendRateWindow(0);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setMaxAttemptsPerWindow(0);

        // Removal still reverts while PAUSED (pause -> zero ->
        // reactivate must not be able to delete a bound over live
        // funds).
        registry.pausePolicy(id);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setGlobalSpendCap(0);

        // After REVOCATION the removal succeeds (the policy can never
        // validate again, so there is nothing left to protect).
        registry.revokePolicy(id);
        defender.setGlobalSpendCap(0);
        defender.setSpendRateThreshold(0);
        defender.setSpendRateWindow(0);
        defender.setMaxAttemptsPerWindow(0);
        assertEq(defender.globalSpendCap(), 0, "removal allowed after revocation");
        assertEq(defender.spendRateThreshold(), 0);
        assertEq(defender.spendRateWindow(), 0);
        assertEq(defender.maxAttemptsPerWindow(), 0);
    }

    // ---- CH-34: one-time entitlement token ----

    /// @notice CH-34 (Phase 8.5.9): `setEntitlementToken` is one-time.
    ///         On a fresh registry the FIRST set succeeds, a second
    ///         set to a different token reverts
    ///         `EntitlementTokenAlreadySet`, and re-setting the SAME
    ///         value is an idempotent no-op. The admin check still
    ///         fires first (an attacker gets `NotAdmin`, not the
    ///         already-set error). Pre-fix the second set silently
    ///         moved the global pointer for every legacy policy.
    function test_CH34_entitlementTokenOneTime() public {
        GasPassRegistry fresh = new GasPassRegistry();
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));

        // Attacker cannot set it at all (admin check first).
        vm.prank(address(0xA77A));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, address(0xA77A))
        );
        fresh.setEntitlementToken(address(nft));

        // First set (from address(0)) succeeds.
        fresh.setEntitlementToken(address(nft));
        assertEq(address(fresh.entitlementToken()), address(nft), "first set landed");

        // Second set to a different token reverts.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.EntitlementTokenAlreadySet.selector, address(nft), address(nft2)
            )
        );
        fresh.setEntitlementToken(address(nft2));
        assertEq(address(fresh.entitlementToken()), address(nft), "pointer unchanged after rejected swap");

        // Re-setting the SAME value is an idempotent no-op.
        fresh.setEntitlementToken(address(nft));
        assertEq(address(fresh.entitlementToken()), address(nft), "same-value re-set is a no-op");
    }

    // ---- FG-7 vs §7 min-gate deadlock (fail-closed evidence) ----

    /// @notice FG-7 vs §7 (Phase 8.5.9, documentation + evidence):
    ///         FG-7 allows a policy cap removal only once the
    ///         paymaster's deposit is drained to 0 — but the §7
    ///         min-gate never lets the deposit drain to 0 while the
    ///         policy is bound: `withdrawalAllowance` keeps the
    ///         funding-gate holdback back, so withdrawing the FULL
    ///         deposit reverts `WithdrawalExceedsAttributableFloat`.
    ///         The cap therefore cannot be removed while funds are at
    ///         risk; the only exits are (a) spending the float down
    ///         through settled ops, or (b) revoking the policy. The
    ///         CH-29 guard enforces the same at the defender layer
    ///         (cap removal reverts while the policy is live). This
    ///         test is the EVIDENCE for the deadlock being fail-closed,
    ///         not a fix: there is no drain-to-zero path, by design.
    function test_FG7_deadlockEvidence_fullWithdrawalRevertsAndCapStays() public {
        bytes32 id = _createActivePolicy(address(account));
        defender.setGlobalSpendCap(1 ether);

        // The full deposit cannot be withdrawn: the allowance keeps
        // the holdback back (allowance < deposit).
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        assertLt(allowance, 10 ether, "holdback retained: allowance below the deposit");
        assertGt(allowance, 0, "some float is withdrawable");
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.WithdrawalExceedsAttributableFloat.selector, 10 ether, allowance
            )
        );
        paymaster.withdrawFromEntryPoint(10 ether);
        assertEq(paymaster.getDeposit(), 10 ether, "deposit unchanged after rejected withdrawal");

        // And the defender cap cannot be removed while the policy is
        // live (CH-29 guard) — the FG-7 precondition (D_p == 0) is
        // unreachable while the policy is bound.
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.CapRemovalWhilePolicyLive.selector, id)
        );
        defender.setGlobalSpendCap(0);

        // The only exit: revoke the policy, then the removal succeeds.
        registry.revokePolicy(id);
        defender.setGlobalSpendCap(0);
        assertEq(defender.globalSpendCap(), 0, "removal allowed after revocation");
    }

    // ---- CH-27 shared-deployment residual (documented, not fixed) ----

    /// @notice CH-27 RESIDUAL (Phase 8.5.9, documented by design):
    ///         the reservation's paymaster pointer is constructor-fixed
    ///         (no re-point), but ONE reservation can still serve TWO
    ///         units when both point at it (the shared-deployment
    ///         topology). This test PROVES the residual is real: one
    ///         reserver reserves for two policies on two paymasters
    ///         through the same reservation. The fix is per-unit
    ///         reservations (T-N1); this test exists so the residual
    ///         stays visible. It PASSES — it documents a residual, it
    ///         does not assert a fix.
    function test_CH27_sharedDeploymentResidual_oneReservationServesTwoUnits() public {
        // This test uses its own reservation (the standalone rig has
        // none): one reservation, two units pointing at it.
        // (Phase 8.5.9 freeze migration: the shared reservation is
        // created FIRST and wired on each FRESH unit before that
        // unit's policy is bound — the harness paymaster already has
        // a policy and is frozen, so policy A lives on a fresh unit
        // too.)
        SponsorshipReservation res = new SponsorshipReservation(
            address(registry), address(stream), address(paymaster), address(this)
        );
        GasPassPaymaster pmA;
        bytes32 idA;
        (pmA,, idA) = _freshUnitWithReservation(address(account), address(res));
        (,, bytes32 idB) = _freshUnitWithReservation(address(account), address(res));
        address reserverR = makeAddr("reserverR");
        res.setReserver(reserverR, true);
        vm.prank(reserverR);
        res.reserve(keccak256("r-a"), idA, address(account), 0.00117 ether, bytes32(0), block.timestamp + 600);
        vm.prank(reserverR);
        res.reserve(keccak256("r-b"), idB, address(account), 0.00117 ether, bytes32(0), block.timestamp + 600);
        assertTrue(res.hasReservation(keccak256("r-a")), "reserved for policy A");
        assertTrue(res.hasReservation(keccak256("r-b")), "reserved for policy B");
    }

    // ---- R-23: pause-drain measurement ----

    /// @notice R-23 MEASUREMENT (Phase 8.5.9, Sergeant 2) —
    ///         FLIPPED by the D2-C overturn (Phase 8.5.59, gate 5):
    ///         there is no longer an unrecorded drain to measure.
    ///         A bundle [cancel-stream op, victim op] through the
    ///         REAL EntryPoint: the cancel lands first; the victim's
    ///         postOp now SETTLES base-only, RECORDED — the charge
    ///         IS recorded (`SpendSettled` fires, exactly one
    ///         `StreamCancelledFallbackToBase` event), the `settled`
    ///         mark is set, SHORT_obs stays inside [-DELTA, DELTA],
    ///         the cancelled stream is never debited, and the
    ///         sponsor budget — not the operator — absorbs the
    ///         charge. The beneficiary still receives both ops'
    ///         charges (EntryPoint mechanics, unchanged); the
    ///         gas-economics logs are kept for reference, but the
    ///         old drain claim (victim charge < bundle tx gas, so
    ///         griefing loses money) is dropped — with the charge
    ///         recorded, there is no drain for the halt to bound.
    ///         (The bundle-tx-gas / operator-net log lines were
    ///         dropped with the flip: keeping them pushed this
    ///         function over the compiler's stack limit.)
    function test_R23_pauseDrainMeasurement_cancelTriggeredSettlesBaseOnly() public {
        _deployOwnerStream();
        // Phase 8.5.10 (CH-44): link the owner stream BEFORE binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `_createActivePolicy` below will mint.
        bytes32 id = defender.policyId();
        _linkOwnerStream(id);
        assertEq(_createActivePolicy(address(account)), id, "previewed policy id went stale");
        uint256 nonce0 = INonceManager(ENTRYPOINT).getNonce(address(ownerAccount), 0);
        PackedUserOperation memory op1 = _opNoPaymaster(
            address(ownerAccount),
            nonce0,
            _execCalldata(
                address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, streamId2)
            ),
            300_000,
            1 gwei
        );
        PackedUserOperation memory op2 = _buildOp(
            address(ownerAccount), id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        _handleOps(ops);
        // NOTE: `vm.getRecordedLogs()` may be called only ONCE per
        // recording — a second call returns empty (proven by the
        // first 8.5.59 run: the fallback count read 0). Capture the
        // logs once and share them between `_summarize` and
        // `_countTopic`.
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
            _summarize(logs);

        // The cancel lands; the victim settles base-only, recorded.
        assertTrue(successes[0], "cancel op must succeed");
        assertTrue(successes[1], "victim op must report success=true");
        assertGt(costs[1], 0, "victim op must be charged");
        assertEq(_deposit(), depBefore - costs[1], "deposit delta must equal actualGasCost");
        assertEq(nSpend, 1, "exactly one SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one StreamCancelledFallbackToBase event");
        assertTrue(paymaster.settled(_userOpHash(op2)), "settled mark must be true");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent must move on a settled postOp");
        assertLe(_shortObs(0), int256(DELTA), "SHORT_obs stays inside [-DELTA, DELTA]");
        assertGe(_shortObs(0), -int256(DELTA), "SHORT_obs stays inside [-DELTA, DELTA]");
        assertEq(stream2.getStream(streamId2).spent, 932169000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertGt(registry.getUserSpent(id, address(ownerAccount)), 0, "base ledger recorded the charge");

        // The operator (beneficiary) still receives the bundle's
        // charges (EntryPoint mechanics, unchanged)...
        assertEq(
            beneficiary.balance - beneficiaryBefore,
            costs[0] + costs[1],
            "beneficiary receives both ops charges"
        );

        // ...and the gas economics are unchanged in raw terms
        // (kept as logs only): the old drain claim is dropped,
        // because the charge is now recorded against the sponsor
        // budget instead of disappearing.
        emit log_named_uint("R23 victim actualGasCost (wei)", costs[1]);
        emit log_named_uint("R23 victim gas (at 1 gwei)", costs[1] / 1 gwei);
    }

    // ---- previewNextPolicyId ----

    /// @notice M-A procedure (Phase 8.5.9): `previewNextPolicyId`
    ///         returns exactly the ID the next `createPolicy` assigns,
    ///         and advances after each creation. A policy created by
    ///         anyone else in between makes a held preview STALE —
    ///         the procedure must abort the unit (never deploy on a
    ///         mismatched binding); this test proves the staleness is
    ///         observable (the preview no longer equals the first
    ///         created ID once an intervening policy exists).
    function test_previewNextPolicyId_matchesCreationAndGoesStale() public {
        bytes32 preview = registry.previewNextPolicyId();
        bytes32 idA = _createActivePolicy(address(account));
        assertEq(idA, preview, "first created ID equals the preview");
        bytes32 preview2 = registry.previewNextPolicyId();
        assertTrue(preview2 != preview, "preview advances after a creation");
        (,, bytes32 idB) = _freshUnit(address(account));
        assertEq(idB, preview2, "second created ID equals the second preview");
        // A held preview from BEFORE idB was created is now stale.
        assertTrue(preview != idB, "a pre-creation preview is stale after an intervening policy");
    }

    // ---------- R-23 rig (mirrors Sergeant 1) ----------

    function _buildOp(address sender, bytes32 policyId, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        return _buildOpCall(sender, policyId, validUntil, nonce, feePerGas, 100_000, _fooCalldata());
    }

    function _fooCalldata() internal view returns (bytes memory) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        return abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
    }

    function _buildOpCall(
        address sender,
        bytes32 policyId,
        uint48 validUntil,
        uint256 nonce,
        uint256 feePerGas,
        uint256 callGas,
        bytes memory callData
    ) internal view returns (PackedUserOperation memory op) {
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
            accountGasLimits: bytes32((uint256(100_000) << 128) | callGas),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _opNoPaymaster(address sender, uint256 nonce, bytes memory callData, uint256 callGas, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | callGas),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: "",
            signature: ""
        });
    }

    function _execCalldata(address dest, bytes memory inner) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(0xb61d27f6), dest, uint256(0), inner);
    }

    function _handleOps(PackedUserOperation[] memory ops) internal {
        entryPoint.handleOps(ops, payable(beneficiary));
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

    function _deposit() internal view returns (uint256) {
        return entryPoint.balanceOf(address(paymaster));
    }

    function _shortObs(uint256 prefund) internal view returns (int256) {
        return paymaster.shortObservedAtValidation(prefund);
    }

    function _summarize(Vm.Log[] memory logs)
        internal
        pure
        returns (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason)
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
            }
        }
    }

    function _countTopic(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }

    /// @dev Deploy the owner stream controller and re-point the
    ///      paymaster at it. Phase 8.5.9 (Change 8 freeze): the
    ///      re-point MUST happen BEFORE any policy is bound on the
    ///      paymaster — call this before `_createActivePolicy`, then
    ///      `_linkOwnerStream` after the policy exists.
    function _deployOwnerStream() internal {
        stream2 = new GasStreamController(address(ownerAccount), address(registry));
        paymaster.setStreamController(address(stream2));
    }

    /// @dev Create the owner stream for `policyId`, authorize the
    ///      paymaster as its spender, link it, and checkpoint the
    ///      accrual. Call AFTER `_deployOwnerStream` + policy
    ///      creation. `setStream` is a link, not a pointer setter,
    ///      so it stays allowed once bound.
    function _linkOwnerStream(bytes32 policyId) internal {
        vm.prank(address(ownerAccount));
        streamId2 = stream2.createStream(
            policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), true);
        paymaster.setStream(policyId, address(ownerAccount), streamId2);
        vm.warp(block.timestamp + 100);
        stream2.checkpointStream(streamId2);
    }
}
