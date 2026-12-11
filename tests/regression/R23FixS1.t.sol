// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib, ISelfDefendingControllerLib} from "../../contracts/GasPassPaymasterLib.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Exposes the library's internal `debitStream` so the F-C
///         catch-all (`FallbackDebitFailed`) can be exercised: this
///         harness is NOT the policy paymaster, so both
///         `spendFromStream` and `debitFallback` revert
///         `CallerNotPolicyPaymaster` on the honest pinned
///         controller — the fallback must still return 0 (base
///         settlement) and emit the failure event, never revert.
contract R23LibHarness {
    function debitStream(address controller, bytes32 streamId, uint256 settledCost)
        external
        returns (uint256)
    {
        return GasPassPaymasterLib.debitStream(controller, streamId, settledCost, settledCost);
    }
}

/// @notice CH-48 burning defender: burns on the postOp reporting
///         selectors when enabled, forwards everything else verbatim
///         (same pattern as Phase8513Sergeant1CH48).
contract R23BurningDefender {
    address public immutable real;
    bool public burnEnabled;

    constructor(address real_) {
        real = real_;
    }

    function setBurnEnabled(bool enabled) external {
        burnEnabled = enabled;
    }

    function _burn() internal {
        uint256 end = gasleft() > 200_000 ? gasleft() - 200_000 : 0;
        uint256 x = 1;
        while (gasleft() > end) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }

    fallback() external payable {
        if (
            burnEnabled
                && (
                    msg.sig == ISelfDefendingControllerLib.recordSpend.selector
                        || msg.sig == ISelfDefendingControllerLib.recordAttempt.selector
                        || msg.sig == ISelfDefendingControllerLib.recordFailure.selector
                )
        ) _burn();
        (bool ok, bytes memory ret) = real.call(msg.data);
        assembly {
            if iszero(ok) { revert(add(ret, 32), mload(ret)) }
            return(add(ret, 32), mload(ret))
        }
    }
}

/// @title R23FixS1 — R-23 closure fix (F-A / F-B / F-C) regression suite
/// @notice F-A mandatory bound at stream-enable (irreversible
///         `enableStreamBounds` latch + config/validation re-checks),
///         F-B bundle-proof defender cap check (policy-wide
///         reservations counted), F-C fallback consumes stream
///         quota (`debitFallback`). Local Foundry only.
contract R23FixS1Test is GasPassHarness {
    uint256 internal constant WORST = 1_170_000 gwei; // harness op worst case @1 gwei
    uint256 internal constant ACTUAL = 0.00032 ether;
    // settledCost = actual + postOpGasReserveCost (650k gas @1 gwei)
    uint256 internal constant SETTLED = ACTUAL + 650_000 gwei;

    bytes32 internal policyId;
    bytes32 internal streamId;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    /// @dev Bounded-stream unit: defender cap set, latch enabled,
    ///      mandatory-reservation policy with finite caps, stream
    ///      linked + checkpointed at 0.1 ether accrued.
    function _setupBoundedUnit(uint256 cap) internal {
        defender.setGlobalSpendCap(cap);
        paymaster.enableStreamBounds();
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        policyId = registry.createPolicy(p);
        registry.authorizeUser(policyId, user, 0);
        registry.authorizeUser(policyId, user2, 0);
        registry.activatePolicy(policyId);
        streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId); // accrued 0.1 ether
        paymaster.setStream(policyId, user, streamId);
        paymaster.setPolicyAllowed(policyId, true);
    }

    function _reserve(bytes32 h, address who) internal {
        reservation.reserve(h, policyId, who, WORST, who == user ? streamId : bytes32(0), block.timestamp + 600);
    }

    function _validate(bytes32 h, address who) internal returns (bytes memory ctx) {
        (ctx,) = validateAsEntryPointWithHash(buildUserOp(who, policyId), 0, h);
    }

    function _spent() internal view returns (uint256) {
        return stream.getStream(streamId).spent;
    }

    // ---------------- F-A ----------------

    function test_FA_enableRevertsWhenCapZero() public {
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, bytes32(0), uint8(2))
        );
        paymaster.enableStreamBounds();
        assertFalse(paymaster.streamBoundsEnforced());
    }

    function test_FA_enableSucceedsAndIsIdempotent() public {
        defender.setGlobalSpendCap(1 ether);
        paymaster.enableStreamBounds();
        assertTrue(paymaster.streamBoundsEnforced());
        paymaster.enableStreamBounds(); // no-op success
        assertTrue(paymaster.streamBoundsEnforced());
    }

    function test_FA_pointerRemovalBlockedAfterEnable() public {
        // Pre-bind (post-bind the CH-28 pointer freeze is stronger
        // still): the latch alone must block defender/reservation
        // removal, while controller disable/re-enable stays gated.
        defender.setGlobalSpendCap(10 ether);
        paymaster.enableStreamBounds();
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, bytes32(0), uint8(1))
        );
        paymaster.setDefender(address(0));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, bytes32(0), uint8(7))
        );
        paymaster.setReservation(address(0));
        paymaster.setStreamController(address(0));
        paymaster.setStreamController(address(stream));
        assertEq(address(paymaster.streamController()), address(stream));
        // And the unit still completes bounded setup afterwards.
        _setupBoundedUnit(10 ether);
        assertTrue(paymaster.streamBoundsEnforced());
    }

    function test_FA_bindNonCompliantPolicyReverts() public {
        defender.setGlobalSpendCap(10 ether);
        paymaster.enableStreamBounds();
        // requiresReservation = false -> code 3
        SponsorshipPolicy memory p = defaultPolicy();
        bytes32 id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, id, uint8(3)));
        paymaster.setPolicyAllowed(id, true);
        // finite-cap legs -> codes 4 / 5 / 6 (fresh unit per policy:
        // the registry binds one policy per paymaster, F-U7-3)
        uint8[3] memory codes = [uint8(4), uint8(5), uint8(6)];
        for (uint256 i = 0; i < 3; i++) {
            GasPassPaymaster pm = freshPaymasterWith(
                address(registry), address(defender), address(stream), address(reservation)
            );
            pm.enableStreamBounds();
            SponsorshipPolicy memory q = defaultPolicy();
            q.paymaster = address(pm);
            q.requiresReservation = true;
            if (i == 0) q.maxSpendPerTx = 0;
            if (i == 1) q.perUserCap = 0;
            if (i == 2) q.sponsorBudget = 0;
            bytes32 qid = registry.createPolicy(q);
            registry.authorizeUser(qid, user, 0);
            registry.activatePolicy(qid);
            vm.expectRevert(
                abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, qid, codes[i])
            );
            pm.setPolicyAllowed(qid, true);
        }
    }

    function test_FA_setStreamNonCompliantPolicyReverts() public {
        defender.setGlobalSpendCap(10 ether);
        paymaster.enableStreamBounds();
        SponsorshipPolicy memory p = defaultPolicy(); // requiresReservation false
        bytes32 id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        bytes32 sid = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, id, uint8(3)));
        paymaster.setStream(id, user, sid);
    }

    function test_FA_validationRecheckAfterLoosening() public {
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("fa-loosen");
        _reserve(h, user);
        _validate(h, user); // compliant: passes
        // Loosen: pause -> requiresReservation off -> reactivate.
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.requiresReservation = false;
        registry.pausePolicy(policyId);
        registry.updatePolicy(policyId, p);
        registry.activatePolicy(policyId);
        bytes32 h2 = keccak256("fa-loosen-2");
        _reserve(h2, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.StreamBoundsNotMet.selector, policyId, uint8(3))
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
    }

    // ---------------- F-C ----------------

    function test_FC_pauseFallbackConsumesQuota() public {
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("fc-pause");
        _reserve(h, user);
        bytes memory ctx = _validate(h, user);
        stream.pauseStream(streamId);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL);
        assertEq(_spent(), SETTLED, "fallback must consume stream quota");
        assertEq(registry.getPolicySpent(policyId), SETTLED, "base ledger records full settled");
        stream.unpauseStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether - SETTLED, "no double exposure after unpause");
    }

    function test_FC_cancelFallbackConsumesForfeitedQuota() public {
        _setupBoundedUnit(10 ether);
        bytes32 h1 = keccak256("fc-cancel-1");
        bytes32 h2 = keccak256("fc-cancel-2");
        _reserve(h1, user);
        _reserve(h2, user);
        bytes memory ctx1 = _validate(h1, user);
        bytes memory ctx2 = _validate(h2, user);
        stream.cancelStream(streamId);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, ACTUAL);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, ACTUAL);
        assertEq(_spent(), 2 * SETTLED, "each cancel episode consumes forfeited quota");
        assertLe(_spent(), 0.1 ether, "consumption bounded by accrual");
        assertEq(registry.getPolicySpent(policyId), 2 * SETTLED);
    }

    function test_FC_revokeFallbackConsumesQuota() public {
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("fc-revoke");
        _reserve(h, user);
        bytes memory ctx = _validate(h, user);
        stream.setSpender(address(paymaster), false);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, ACTUAL);
        assertEq(_spent(), SETTLED, "revoke fallback must consume quota despite switch off");
        stream.setSpender(address(paymaster), true);
        assertEq(stream.accruedQuota(streamId), 0.1 ether - SETTLED, "no double exposure after re-authorize");
    }

    function test_FC_excessOverAccrualDebitsOnlyAccrual() public {
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("fc-excess");
        _reserve(h, user);
        bytes memory ctx = _validate(h, user);
        stream.pauseStream(streamId);
        uint256 bigActual = 0.2 ether; // settled >> 0.1 ether accrual
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, bigActual);
        assertEq(_spent(), 0.1 ether, "debit capped at checkpointed accrual");
        assertEq(
            registry.getPolicySpent(policyId), bigActual + 650_000 gwei, "excess stays base, still recorded"
        );
    }

    function test_FC_debitFallbackAuthAndStates() public {
        _setupBoundedUnit(10 ether);
        // Only the policy-bound paymaster may debit.
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, attacker, policyId
            )
        );
        stream.debitFallback(streamId, 1 ether);
        // Paused: debit works, min(amount, available).
        stream.pauseStream(streamId);
        vm.prank(address(paymaster));
        uint256 debited = stream.debitFallback(streamId, 1 ether);
        assertEq(debited, 0.1 ether);
        assertEq(_spent(), 0.1 ether);
        // Cancelled + exhausted: debits 0, never reverts.
        stream.unpauseStream(streamId);
        stream.cancelStream(streamId);
        vm.prank(address(paymaster));
        assertEq(stream.debitFallback(streamId, 1 ether), 0);
    }

    function test_FC_debitFailureCaughtAndSettlesBase() public {
        _setupBoundedUnit(10 ether);
        R23LibHarness harness = new R23LibHarness();
        vm.recordLogs();
        uint256 portion = harness.debitStream(address(stream), streamId, SETTLED);
        assertEq(portion, 0, "fallback returns base-only");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("FallbackDebitFailed(bytes32,uint256)");
        uint256 n;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
        assertEq(n, 1, "FallbackDebitFailed must fire exactly once");
        assertEq(_spent(), 0, "failed debit consumes nothing (loud, bounded by F-A/F-B)");
    }

    // ---------------- F-B ----------------

    function test_FB_reservedByPolicyExcluding() public {
        _setupBoundedUnit(10 ether);
        bytes32 h1 = keccak256("fb-1");
        bytes32 h2 = keccak256("fb-2");
        _reserve(h1, user);
        _reserve(h2, user2);
        assertEq(reservation.reservedByPolicy(policyId), 2 * WORST);
        assertEq(reservation.reservedByPolicyExcluding(policyId, user, h1), WORST, "own excluded");
        assertEq(
            reservation.reservedByPolicyExcluding(policyId, user2, h1),
            2 * WORST,
            "another user's reservation under the hash is never excluded"
        );
        assertEq(reservation.reservedByPolicyExcluding(policyId, user, keccak256("none")), 2 * WORST);
    }

    function test_FB_bundleOvershootRejectedAtValidation() public {
        // Cap fits ONE worst case, not two: pre-F-B both ops passed
        // validation against the same recorded spend (0) and their
        // sum overshot the cap in one bundle.
        _setupBoundedUnit(0.002 ether);
        bytes32 h1 = keccak256("fb-bundle-1");
        bytes32 h2 = keccak256("fb-bundle-2");
        _reserve(h1, user);
        _reserve(h2, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, WORST)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        // Releasing the other reservation makes the single op fit.
        reservation.release(h2);
        _validate(h1, user);
    }

    function testFuzz_FC_cumulativeFallbackBoundedByCap(uint256 actualSeed, uint256 episodesSeed) public {
        uint256 cap = 0.005 ether;
        _setupBoundedUnit(cap);
        uint256 episodes = bound(episodesSeed, 1, 12);
        for (uint256 i = 0; i < episodes; i++) {
            bytes32 h = keccak256(abi.encode("fc-fuzz", i));
            _reserve(h, user);
            bytes memory ctx;
            try this.validateExternal(h) returns (bytes memory c) {
                ctx = c;
            } catch {
                break; // cap reached: validation fails closed
            }
            stream.pauseStream(streamId);
            uint256 actual = bound(actualSeed >> (i * 8), 0, 0.0005 ether);
            postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, actual);
            stream.unpauseStream(streamId);
            assertLe(registry.getPolicySpent(policyId), cap, "cumulative fallback <= defender cap");
            assertLe(_spent(), 0.1 ether, "stream consumption <= accrual");
        }
    }

    function validateExternal(bytes32 h) external returns (bytes memory ctx) {
        (ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h);
    }

    // ---------------- CH-48 stipend measurement ----------------

    function test_CH48_pauseFallbackPostOpFitsFloor() public {
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("ch48-fallback");
        _reserve(h, user);
        bytes memory ctx = _validate(h, user);
        stream.pauseStream(streamId);
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        paymaster.postOp(PostOpMode.opReverted, ctx, ACTUAL, 1 gwei);
        uint256 used = g0 - gasleft();
        emit log_named_uint("CH48 pause-fallback+debitFallback postOp (opReverted)", used);
        assertLt(used, paymaster.POST_OP_GAS_FLOOR(), "fallback postOp must fit the 650k floor");
        assertEq(_spent(), SETTLED);
    }

    function test_CH48_pauseFallbackBurningDefenderFitsFloor() public {
        R23BurningDefender burnDef = new R23BurningDefender(address(defender));
        paymaster.setDefender(address(burnDef));
        _setupBoundedUnit(10 ether);
        bytes32 h = keccak256("ch48-fallback-burning-defender");
        _reserve(h, user);
        bytes memory ctx = _validate(h, user);
        stream.pauseStream(streamId);
        burnDef.setBurnEnabled(true);
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        paymaster.postOp(PostOpMode.opReverted, ctx, ACTUAL, 1 gwei);
        uint256 used = g0 - gasleft();
        emit log_named_uint("CH48 pause-fallback+debitFallback burning-defender postOp", used);
        assertLt(used, paymaster.POST_OP_GAS_FLOOR(), "burning-defender fallback postOp must fit floor");
        assertEq(_spent(), SETTLED, "quota consumed even when defender burns");
        assertEq(registry.getPolicySpent(policyId), SETTLED, "settlement recorded");
    }
}

/// @notice Minimal 4337 account for the real-EntryPoint bundle test.
contract R23Account {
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
}

/// @title R23FixS1Bundle — F-B probe inversion on the real EntryPoint
/// @notice The pre-fix probe charged 3,420,395,000,000,000 wei
///         (1.71x a 0.002 ether cap) with 12 post-cancel ops in one
///         bundle. Post-fix, the same shape (12 reserved ops, cap
///         0.002 ether) cannot validate as a bundle at all, and a
///         fitting subset settles with total charged <= cap.
contract R23FixS1BundleTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    uint256 internal constant WORST = 1_170_000 gwei;
    uint256 internal constant CAP = 0.002 ether;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassPaymaster internal paymaster;
    SponsorshipReservation internal reservation;
    MockTarget internal target;
    bytes32 internal policyId;
    bytes32 internal streamId;
    address internal beneficiary = makeAddr("beneficiary");
    address internal sponsor = makeAddr("sponsor");

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);
        registry = new GasPassRegistry(); // first CREATE: pin registry
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), makeAddr("guardian"), 900
        );
        reservation = new SponsorshipReservation(
            address(registry), address(stream), address(paymaster), address(this)
        );
        reservation.setReserver(address(this), true);
        paymaster.setReservation(address(reservation));
        target = new MockTarget();
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);

        defender.setGlobalSpendCap(CAP);
        paymaster.enableStreamBounds();

        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.foo.selector;
        SponsorshipPolicy memory p = SponsorshipPolicy({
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
            requiresReservation: true
        });
        policyId = registry.createPolicy(p);
        registry.activatePolicy(policyId);
    }

    function _op(address sender) internal view returns (PackedUserOperation memory op) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory callData = abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(0), inner);
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), abi.encode(policyId, uint48(block.timestamp + 900))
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

    function _hash(PackedUserOperation memory op) internal view returns (bytes32) {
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

    function test_FB_twelveOpBundleCannotOvershootCap() public {
        PackedUserOperation[] memory ops = new PackedUserOperation[](12);
        bytes32[] memory hashes = new bytes32[](12);
        for (uint256 i = 0; i < 12; i++) {
            R23Account account = new R23Account();
            vm.deal(address(account), 1 ether);
            registry.authorizeUser(policyId, address(account), 0);
            if (i == 0) {
                streamId = stream.createStream(
                    policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
                );
                stream.setSpender(address(paymaster), true);
                vm.warp(block.timestamp + 100);
                stream.checkpointStream(streamId);
                paymaster.setStream(policyId, address(account), streamId);
                paymaster.setPolicyAllowed(policyId, true);
            }
            ops[i] = _op(address(account));
            hashes[i] = _hash(ops[i]);
            reservation.reserve(
                hashes[i],
                policyId,
                address(account),
                WORST,
                i == 0 ? streamId : bytes32(0),
                block.timestamp + 600
            );
        }
        // Cancel after reserving: the probe's post-cancel shape.
        // Validation pins base-only; F-B must still bound the bundle.
        stream.cancelStream(streamId);
        uint256 depositBefore = entryPoint.balanceOf(address(paymaster));
        // The 12-op bundle cannot validate: each op's cap exposure
        // counts the other 11 reservations (12 x WORST >> CAP).
        vm.expectRevert();
        entryPoint.handleOps(ops, payable(beneficiary));
        assertEq(entryPoint.balanceOf(address(paymaster)), depositBefore, "nothing charged");
        assertEq(registry.getPolicySpent(policyId), 0);

        // A fitting subset settles: release the other reservations,
        // submit one op, total charged <= cap.
        for (uint256 i = 1; i < 12; i++) {
            reservation.release(hashes[i]);
        }
        PackedUserOperation[] memory one = new PackedUserOperation[](1);
        one[0] = ops[0];
        entryPoint.handleOps(one, payable(beneficiary));
        uint256 charged = depositBefore - entryPoint.balanceOf(address(paymaster));
        emit log_named_uint("F-B single-op charged (cap 0.002 ether)", charged);
        assertGt(charged, 0);
        assertLe(charged, CAP, "total charged within defender cap");
        assertLe(registry.getPolicySpent(policyId), CAP);
    }
}
