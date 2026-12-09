// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";
import {
    A2CalibratedAccruedBurnController,
    A2UnconditionalAccruedBurnController
} from "./Phase8522ReviewerA.t.sol";

/// @notice Minimal nonce read against the canonical EntryPoint (NonceManager).
interface INonceManagerS3 {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Minimal 4337 account (same shape as Reviewer A's rig).
contract S3Account {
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

/// @notice Mock controller extending Reviewer A's burn mock with the two
///         guard-discrimination modes the 8.5.22 acceptance plan names:
///           0 HONEST
///           1 BURN_SPEND — infinite keccak burn of the 48k stipend.
///           3 CHEAP-REVERT — `InsufficientQuota` immediately (~1-2k gas).
///           4 BURN_THEN_GARBAGE — burn until ~600 gas remains of the
///             48k stipend, then revert with 4 bytes of garbage
///             (0xdeadbeef, unmatched selector, NON-empty returndata).
///             A reason-based guard would miss this; a gas-based guard
///             must still fall back.
///           5 BURN_JUST_UNDER — burn until ~3,000 gas remains, then
///             revert `InsufficientQuota`. Measured consumption is
///             ~45.3k gas, BELOW the 47,000 threshold: the guard must
///             NOT fire — postOp must still revert loud. This pins the
///             threshold hole's width from below.
///         The view functions never read `mode` (same cold-slot reason
///         as Reviewer A §3.4).
contract S3GuardMockController {
    error StreamIsCancelled();
    error StreamIsPaused();
    error CallerNotPolicyPaymaster(address caller, bytes32 policyId);
    error InsufficientQuota();

    struct MockStream {
        address user;
        bytes32 policyId;
        uint256 accrued;
        uint256 spent;
        uint256 endTime;
        bool cancelled;
        bool paused;
    }

    mapping(bytes32 => MockStream) public streams;
    mapping(address => bool) public authorizedSpenders;
    uint8 public mode;

    /// @notice Phase 8.5.59 (post-merge mock adaptation): the merged
    ///         lib's wiring check reads the controller's `registry()`
    ///         (C5 binding check) and the linked stream's policyId
    ///         via `getStream` (stream-link check) at validation, so
    ///         a mock controller must implement both — the same
    ///         forwarding pattern S2 used for
    ///         `MockLyingStreamController` (C5 `registry()`,
    ///         stream-link `getStream`). This mock reports the REAL
    ///         registry (set via `setRegistry` in the test setUp) and
    ///         builds the `getStream` return from its own stored
    ///         stream: the lie is in the quota/debit, not the
    ///         binding or the wiring. Only field 0 (`policyId`) of
    ///         the returned struct is read by validation; the other
    ///         fields are filled from the stored stream where they
    ///         exist and zero otherwise. Unlike the real controller,
    ///         an unseeded stream id returns a zero-policy struct
    ///         instead of reverting `StreamNotFound` — still
    ///         fail-closed (`StreamPolicyMismatch`); no test
    ///         exercises that path through this mock.
    address public registry;

    function setRegistry(address registry_) external {
        registry = registry_;
    }

    function getStream(bytes32 streamId) external view returns (GasStreamController.Stream memory) {
        MockStream storage s = streams[streamId];
        return GasStreamController.Stream({
            policyId: s.policyId,
            user: s.user,
            accrualRatePerSecond: 0,
            cap: 0,
            startTime: 0,
            endTime: s.endTime,
            spent: s.spent,
            paused: s.paused,
            cancelled: s.cancelled,
            pausedAt: 0,
            totalPaused: 0,
            accruedCheckpoint: s.accrued,
            checkpointAt: 0
        });
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function seedStream(bytes32 sid, address user_, bytes32 pid, uint256 accrued_, uint256 end_) external {
        streams[sid] =
            MockStream({user: user_, policyId: pid, accrued: accrued_, spent: 0, endTime: end_, cancelled: false, paused: false});
    }

    function setSpender(address s, bool v) external {
        authorizedSpenders[s] = v;
    }

    function setAccrued(bytes32 sid, uint256 a) external {
        streams[sid].accrued = a;
    }

    function setCancelled(bytes32 sid, bool c) external {
        streams[sid].cancelled = c;
    }

    function setPaused(bytes32 sid, bool p) external {
        streams[sid].paused = p;
    }

    function accruedQuota(bytes32 streamId) external view returns (uint256 available) {
        MockStream storage s = streams[streamId];
        return s.accrued > s.spent ? s.accrued - s.spent : 0;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY — mock-side mirror of `accruedQuota`
    ///         for E's combined view; no `mode` read, same cold-slot
    ///         shape as `accruedQuota` above). The lib calls
    ///         `accruedQuotaAndSpent` in the merged tree, so a mock
    ///         without it would revert cheap (unknown selector) and
    ///         every P-test would trip N-E1 instead of exercising
    ///         the guard. Behaviour identical to `accruedQuota` +
    ///         the raw `spent`.
    function accruedQuotaAndSpent(bytes32 streamId) external view returns (uint256 available, uint256 spent) {
        MockStream storage s = streams[streamId];
        spent = s.spent;
        available = s.accrued > s.spent ? s.accrued - s.spent : 0;
    }

    function isStreamCancelled(bytes32 streamId) external view returns (bool) {
        return streams[streamId].cancelled;
    }

    function isStreamInactive(bytes32 streamId) external view returns (bool) {
        MockStream storage s = streams[streamId];
        return s.cancelled || s.paused;
    }

    function streamEndTime(bytes32 streamId) external view returns (uint256) {
        return streams[streamId].endTime;
    }

    function spendFromStream(bytes32 streamId, uint256 amount) external returns (uint256 spentAfter) {
        if (mode == 3) {
            revert InsufficientQuota();
        }
        if (mode == 1) {
            uint256 x = 1;
            while (true) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
        }
        if (mode == 4) {
            // Burn-then-garbage: consume (nearly) the whole stipend,
            // then revert with NON-empty, unmatched returndata.
            uint256 x = 1;
            while (gasleft() > 600) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
            assembly {
                mstore(0, 0xdeadbeef00000000000000000000000000000000000000000000000000000000)
                revert(0, 4)
            }
        }
        if (mode == 5) {
            // Burn-just-under: consume ~45k of the 48k stipend, then
            // revert genuinely. Must stay UNDER the 47,000 threshold.
            uint256 x = 1;
            while (gasleft() > 3000) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
            revert InsufficientQuota();
        }
        MockStream storage s = streams[streamId];
        if (!authorizedSpenders[msg.sender]) {
            revert CallerNotPolicyPaymaster(msg.sender, s.policyId);
        }
        if (s.cancelled) revert StreamIsCancelled();
        if (s.paused) revert StreamIsPaused();
        if (amount > s.accrued - s.spent) revert InsufficientQuota();
        s.spent += amount;
        return s.spent;
    }
}

/// @notice State-dependent accrued controller: `accruedQuota` behaviour
///         is flipped AFTER validation (forge-direct postOp shape, like
///         Reviewer A3's cancel pattern), so the accrued guard's
///         discrimination is tested in isolation at postOp:
///           mode 0 HONEST — returns accrued.
///           mode 1 CHEAP-REVERT — reverts immediately (~0.5k gas).
///             The guard must NOT fire; postOp must revert
///             `StreamNotFound` loud.
///           mode 2 BURN_THEN_GARBAGE — burns the 6k stipend down to
///             ~500 gas, then reverts with 4 garbage bytes. Measured
///             consumption ~5.5k >= 5,000: the guard MUST fire and the
///             op must settle base-only.
contract S3StateDependentAccruedController {
    error StreamNotFound();

    uint256 public accrued;
    uint256 public endTime;
    uint8 public mode;

    constructor(uint256 accrued_, uint256 endTime_) {
        accrued = accrued_;
        endTime = endTime_;
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function accruedQuota(bytes32) external view returns (uint256) {
        if (mode == 1) revert StreamNotFound();
        if (mode == 2) {
            uint256 x = 1;
            while (gasleft() > 500) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
            assembly {
                mstore(0, 0xdeadbeef00000000000000000000000000000000000000000000000000000000)
                revert(0, 4)
            }
        }
        return accrued;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY): combined-view mirror of
    ///         `accruedQuota` above — same mode behaviour
    ///         (mode 1 cheap revert, mode 2 burn-then-garbage,
    ///         else `(accrued, 0)`), so the merged lib's combined
    ///         read exercises the same guard discrimination.
    function accruedQuotaAndSpent(bytes32) external view returns (uint256 available, uint256 spent) {
        if (mode == 1) revert StreamNotFound();
        if (mode == 2) {
            uint256 x = 1;
            while (gasleft() > 500) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
            assembly {
                mstore(0, 0xdeadbeef00000000000000000000000000000000000000000000000000000000)
                revert(0, 4)
            }
        }
        return (accrued, 0);
    }

    function isStreamCancelled(bytes32) external pure returns (bool) {
        return false;
    }

    function isStreamInactive(bytes32) external pure returns (bool) {
        return false;
    }

    function streamEndTime(bytes32) external view returns (uint256) {
        return endTime;
    }

    function authorizedSpenders(address) external pure returns (bool) {
        return true;
    }

    function spendFromStream(bytes32, uint256) external returns (uint256) {
        return 0;
    }
}

/// @title Phase 8.5.23 Sergeant 3 — S3F1 Architecture A prototype tests
/// @notice Independent re-measurement of the 8.5.22 Architecture A guard
///         (gas-based stipend-exhaustion guard in `debitStream`), applied
///         fresh on the 0cc4246 baseline in this worktree. Nothing is
///         carried from Reviewer A's prototype numbers: every figure
///         below is MEASURED here unless labelled DERIVED.
///         Baseline reproduction file (Reviewer A, 11 tests) is kept
///         alongside and must keep passing in its DRAIN form — under
///         the guard, A1/A2a/A4/A7/A8/A9 flip to their settle/fallback
///         form, which is itself the evidence; the P-tests below assert
///         the flipped form directly.
///         All gas figures are MEASURED by these tests unless labelled
///         DERIVED. Gas price 1 gwei throughout.
contract Phase8523Sergeant3Test is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant GUARD_FALLBACK =
        keccak256("StreamStipendExhaustionFallbackToBase(bytes32,uint256)");
    bytes32 internal constant PAUSE_FALLBACK =
        keccak256("StreamPausedFallbackToBase(bytes32,uint256)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    S3GuardMockController internal mock;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S3Account internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    bytes32 internal policyId;
    bytes32 internal streamId;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        mock = new S3GuardMockController();
        mock.setRegistry(address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(mock), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);

        account = new S3Account();
        vm.deal(address(account), 1 ether);

        policyId = defender.policyId();
        streamId = keccak256("s3-guard-mock-stream");
        _createActivePolicy(address(account));
        mock.seedStream(streamId, address(account), policyId, 0.1 ether, block.timestamp + 1 days);
        mock.setSpender(address(paymaster), true);
        paymaster.setStream(policyId, address(account), streamId);

        paymaster.depositToEntryPoint(10 ether);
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

    function _buildOp(address sender, uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        return _buildOpFor(address(paymaster), policyId, sender, nonce, feePerGas);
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

    function _deployUnitWithController(address controller)
        internal
        returns (GasPassPaymaster pm2, bytes32 pid2, bytes32 sid2)
    {
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm2 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(def2), controller, address(this), guardian, 900
        );
        vm.deal(address(pm2), 100 ether);
        pid2 = def2.policyId();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pm2);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, pid2, "previewed policy id went stale");
        registry.authorizeUser(pid2, address(account), 0);
        registry.activatePolicy(pid2);
        sid2 = keccak256(abi.encodePacked("s3-alt-stream", pid2));
        pm2.setStream(pid2, address(account), sid2);
        pm2.setPolicyAllowed(pid2, true);
        pm2.depositToEntryPoint(10 ether);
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

    function _deposit() internal view returns (uint256) {
        return entryPoint.balanceOf(address(paymaster));
    }

    function _summarize(Vm.Log[] memory logs)
        internal
        pure
        returns (
            bool[] memory successes,
            uint256[] memory costs,
            uint256 nSpend,
            uint256 nPostOpReason,
            uint256 nGuardFallback,
            uint256 nPauseFallback
        )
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
            } else if (logs[i].topics[0] == GUARD_FALLBACK) {
                nGuardFallback++;
            } else if (logs[i].topics[0] == PAUSE_FALLBACK) {
                nPauseFallback++;
            }
        }
    }

    function _directPostOp(PostOpMode mode, uint256 actualGasCost)
        internal
        returns (uint256 frameGas, bool ok, bytes memory ret)
    {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = paymaster.validatePaymasterUserOp(op, h, 0);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        (ok, ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (mode, ctx, actualGasCost, 1 gwei))
        );
        frameGas = g0 - gasleft();
        _lastHash = h;
    }

    bytes32 internal _lastHash;

    // ============ P1: burn-spend direct frame settles base-only ============

    function test_P1_burnSpend_directFrame_settlesBaseOnly() public {
        mock.setMode(1);
        int256 shortBefore = paymaster.shortObserved();
        vm.recordLogs();
        (uint256 frameGas, bool ok, bytes memory ret) =
            _directPostOp(PostOpMode.opSucceeded, 0.00032 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "guard must settle the burn frame base-only, not revert");
        ret;
        assertTrue(paymaster.settled(_lastHash), "settled mark set");
        // Funding ledger records the reconstructed true charge
        // (actualGasCost + postOp gas actually used): strictly more
        // than the 0.00032 ether passed in, bounded by the 650k
        // reserve. Registry OVER-records settledCost (actualGasCost
        // + reserve), so the base ledger must exceed the funding
        // ledger — the documented over-record invariant.
        uint256 settledSpentNow = paymaster.settledSpent();
        uint256 userSpentNow = registry.getUserSpent(policyId, address(account));
        assertGt(settledSpentNow, 0.00032 ether, "funding ledger records chargeTrue > actualGasCost");
        assertLt(settledSpentNow, 0.00032 ether + 0.00065 ether, "chargeTrue bounded by the reserve");
        assertGt(userSpentNow, settledSpentNow, "registry over-records settledCost > chargeTrue");
        emit log_named_uint("P1 guard burn-spend settledSpent (chargeTrue, wei)", settledSpentNow);
        emit log_named_uint("P1 guard burn-spend registry userSpent (settledCost, wei)", userSpentNow);
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard, uint256 nPause) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one guard-fallback event");
        assertEq(nPause, 0, "no pause fallback");
        // Forge-direct artifact (no EntryPoint charge lands on the
        // deposit in this path): SHORT_obs falls by exactly the
        // recorded chargeTrue — the accounting identity for the
        // direct path. In a real bundle the deposit IS charged and
        // SHORT_obs moves only by the ~2k gwei residue (P2 proves
        // that); a DRAIN would show SHORT_obs rising by the charge.
        assertEq(
            shortBefore - paymaster.shortObserved(),
            int256(settledSpentNow),
            "SHORT_obs falls by exactly chargeTrue (direct-path identity)"
        );
        assertLt(frameGas, 650_000, "guard-burn postOp frame under the 650k floor");
        emit log_named_uint("P1 guard burn-spend direct frame gas", frameGas);
        emit log_named_uint("P1 guard burn-spend frame headroom vs 650k", 650_000 - frameGas);
    }

    // ============ P2: burn-spend full bundle settles base-only ============

    function test_P2_burnSpend_fullBundle_settlesBaseOnly() public {
        mock.setMode(1);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        int256 shortBefore = paymaster.shortObserved();
        uint256 depBefore = _deposit();
        uint256 beneficiaryBefore = beneficiary.balance;

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "victim op succeeds under the guard");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one guard-fallback event");
        assertTrue(paymaster.settled(h), "settled mark set");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary paid the charge");
        // settledSpent records the reconstructed true charge, which
        // differs from the EP-reported charge by the small O-E1
        // residue (~2k gwei/op) — assert closeness, not equality.
        assertLe(costs[0] > paymaster.settledSpent() ? costs[0] - paymaster.settledSpent() : paymaster.settledSpent() - costs[0], 10_000 gwei, "funding ledger records the charge within residue");
        emit log_named_uint("P2 guard burn-spend full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_int("P2 guard SHORT_obs delta (wei)", paymaster.shortObserved() - shortBefore);
    }

    // ============ P3: honest full-bundle delta ============

    function test_P3_honest_fullBundle_delta() public {
        mock.setMode(0);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        int256 shortBefore = paymaster.shortObserved();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertTrue(successes[0], "honest op must succeed");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 0, "guard must NOT fire on the honest path");
        assertTrue(paymaster.settled(h), "settled mark set");
        emit log_named_uint("P3 honest full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_int("P3 honest SHORT_obs delta (wei)", paymaster.shortObserved() - shortBefore);
    }

    // ============ P4: calibrated-accrued full bundle settles base-only ============

    function test_P4_calibratedAccrued_fullBundle_settlesBaseOnly() public {
        A2CalibratedAccruedBurnController cal =
            new A2CalibratedAccruedBurnController(40, 0.1 ether, block.timestamp + 1 days);
        (GasPassPaymaster pm2, bytes32 pid2,) = _deployUnitWithController(address(cal));
        PackedUserOperation memory op =
            _buildOpFor(address(pm2), pid2, address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        int256 shortBefore = pm2.shortObserved();
        uint256 depBefore = entryPoint.balanceOf(address(pm2));

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "calibrated-accrued op settles under the guard");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one guard-fallback event (accrued leg)");
        assertTrue(pm2.settled(h), "settled mark set");
        assertEq(entryPoint.balanceOf(address(pm2)), depBefore - costs[0], "deposit delta equals charge");
        assertLe(costs[0] > pm2.settledSpent() ? costs[0] - pm2.settledSpent() : pm2.settledSpent() - costs[0], 10_000 gwei, "funding ledger records the charge within residue");
        emit log_named_uint("P4 guard calibrated-accrued full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_int("P4 guard calibrated-accrued SHORT_obs delta (wei)", pm2.shortObserved() - shortBefore);
    }

    // ============ P5: honest direct frame delta ============

    function test_P5_honest_directFrame_delta() public {
        mock.setMode(0);
        (uint256 frameGas, bool ok,) = _directPostOp(PostOpMode.opSucceeded, 0.00032 ether);
        assertTrue(ok, "honest postOp must succeed");
        assertTrue(paymaster.settled(_lastHash), "settled mark set");
        assertLt(frameGas, 650_000, "honest postOp frame under the 650k floor");
        emit log_named_uint("P5 honest direct postOp frame gas", frameGas);
    }

    // ============ P6: cheap genuine revert still reverts loud ============

    function test_P6_cheapGenuineRevert_stillRevertsLoud() public {
        // NOTE on instrumentation (measured 2026-12-08): a gasleft()
        // metering of the mock's spend call taken from the TEST
        // contract frame over-reads wildly (cheap revert read 26,835
        // gas there, vs 2,434 for the same call inside postOp per the
        // -vvvv trace) — test-frame try/catch metering is not a valid
        // instrument for the guard's in-postOp measurement. The
        // decisive evidence is behavioural and in-situ: the guard
        // fires (P2/P7) or not (P6/P8/P9) in the real postOp path.
        mock.setMode(3);
        (uint256 frameGas, bool ok, bytes memory ret) = _directPostOp(PostOpMode.opSucceeded, 0.00032 ether);
        assertFalse(ok, "cheap genuine revert must still revert postOp loud");
        assertEq(bytes4(ret), GasPassPaymaster.StreamDebitFailed.selector, "revert is exactly StreamDebitFailed");
        assertFalse(paymaster.settled(_lastHash), "settled mark not set");
        assertLt(frameGas, 650_000, "cheap-revert frame under the 650k floor");
        emit log_named_uint("P6 cheap-revert postOp frame gas", frameGas);
    }

    // ============ P7: burn-then-revert-with-garbage still falls back ============

    function test_P7_burnThenGarbage_fullBundle_settlesBaseOnly() public {
        // Behavioural calibration (in-situ): the bundle settling
        // proves the guard measured >= 47,000 gas consumed by the
        // burn-then-garbage spend call; a reason-based guard would
        // have missed the non-empty garbage returndata and drained.
        mock.setMode(4);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        int256 shortBefore = paymaster.shortObserved();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertTrue(successes[0], "burn-then-garbage op settles under the gas-based guard");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one guard-fallback event");
        assertTrue(paymaster.settled(h), "settled mark set");
        assertLe(paymaster.shortObserved() - shortBefore, 10_000 gwei, "SHORT_obs drift is honest-level only");
        emit log_named_uint("P7 burn-then-garbage full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_int("P7 burn-then-garbage SHORT_obs delta (wei)", paymaster.shortObserved() - shortBefore);
    }

    // ============ P8: burn-just-under-threshold reverts loud (hole pin) ============

    function test_P8_burnJustUnderThreshold_stillRevertsLoud() public {
        // Behavioural calibration (in-situ): the bundle draining
        // proves the guard measured < 47,000 gas consumed by the
        // just-under burn — pinning the threshold hole from below.
        mock.setMode(5);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        int256 shortBefore = paymaster.shortObserved();
        uint256 depBefore = _deposit();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertFalse(successes[0], "just-under burn must still drain (threshold hole, by design)");
        assertEq(nSpend, 0, "NO SpendSettled: the charge is recorded nowhere");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(nGuard, 0, "guard must NOT fire below the threshold");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals victim charge");
        assertEq(paymaster.shortObserved(), shortBefore + int256(costs[0]), "SHORT_obs rises by exactly the charge");
        emit log_named_uint("P8 burn-just-under full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    // ============ P9: A9 cheap unknown-selector revert STILL DRAINS ============

    function test_P9_cheapUnknownRevert_stillDrains_A9() public {
        // Mode 3 IS the A9 shape (cheap unknown-selector revert, no
        // burn). The guard must not close it: this test pins the
        // residual vulnerability with measured evidence.
        mock.setMode(3);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        uint256 depBefore = _deposit();
        int256 shortBefore = paymaster.shortObserved();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertFalse(successes[0], "A9 cheap revert still drains under the guard (OPEN residual)");
        assertEq(nSpend, 0, "NO SpendSettled");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(nGuard, 0, "guard does not fire on a cheap revert");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals victim charge");
        assertEq(paymaster.shortObserved(), shortBefore + int256(costs[0]), "SHORT_obs rises by exactly the charge");
        emit log_named_uint("P9 A9 cheap-revert full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    // ============ P10: repeated burn episodes settle, no halt ============

    function test_P10_repeatedBurnOps_settleNoHalt() public {
        mock.setMode(1);
        uint256 n = 10;
        uint256 totalCharged;
        for (uint256 i = 0; i < n; i++) {
            PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            entryPoint.handleOps(ops, payable(beneficiary));
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
                _summarize(logs);
            assertTrue(successes[0], "burn op must settle under the guard");
            assertEq(nSpend, 1, "SpendSettled fires");
            assertEq(nPostOpReason, 0, "no PostOpRevertReason");
            assertEq(nGuard, 1, "guard fires once per op");
            totalCharged += costs[0];
        }
        assertLe(paymaster.shortObserved(), 0.06 ether, "SHORT_obs stays in band after repeated burns");
        // Reconstructed-charge residue accumulates (~2k gwei/op);
        // assert closeness over 10 ops, not exact equality.
        assertLe(totalCharged > paymaster.settledSpent() ? totalCharged - paymaster.settledSpent() : paymaster.settledSpent() - totalCharged, 100_000 gwei, "funding ledger records every charge within residue");
        emit log_named_uint("P10 repeated burn ops settled", n);
        emit log_named_uint("P10 total charged (wei)", totalCharged);
        emit log_named_int("P10 SHORT_obs after 10 burn ops (wei)", paymaster.shortObserved());
        emit log_named_uint("P10 base ledger user spent (wei)", registry.getUserSpent(policyId, address(account)));
    }

    // ============ P11: accrued-guard discrimination (forge-direct) ============

    function test_P11a_accruedCheapRevert_stillRevertsLoud() public {
        S3StateDependentAccruedController c =
            new S3StateDependentAccruedController(0.1 ether, block.timestamp + 1 days);
        (GasPassPaymaster pm2, bytes32 pid2,) = _deployUnitWithController(address(c));
        // Validate with the accrued read healthy (mode 0).
        PackedUserOperation memory op =
            _buildOpFor(address(pm2), pid2, address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = pm2.validatePaymasterUserOp(op, h, 0);
        // Flip to cheap-revert AFTER validation, before postOp.
        c.setMode(1);
        vm.prank(ENTRYPOINT);
        (bool ok, bytes memory ret) = address(pm2).call(
            abi.encodeCall(pm2.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        assertFalse(ok, "cheap accrued revert must still revert postOp loud");
        assertEq(bytes4(ret), GasPassPaymaster.StreamNotFound.selector, "revert is StreamNotFound");
        assertFalse(pm2.settled(h), "settled mark not set");
    }

    function test_P11b_accruedBurnThenGarbage_settlesBaseOnly() public {
        S3StateDependentAccruedController c =
            new S3StateDependentAccruedController(0.1 ether, block.timestamp + 1 days);
        (GasPassPaymaster pm2, bytes32 pid2,) = _deployUnitWithController(address(c));
        PackedUserOperation memory op =
            _buildOpFor(address(pm2), pid2, address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = pm2.validatePaymasterUserOp(op, h, 0);
        // Flip to burn-then-garbage AFTER validation, before postOp.
        // Behavioural calibration: settling proves the guard measured
        // >= 5,000 gas consumed by the accrued call.
        c.setMode(2);
        vm.recordLogs();
        vm.prank(ENTRYPOINT);
        (bool ok, bytes memory ret) = address(pm2).call(
            abi.encodeCall(pm2.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "accrued burn-then-garbage must settle base-only under the guard");
        ret;
        assertTrue(pm2.settled(h), "settled mark set");
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one guard-fallback event (accrued leg)");
    }

    // ============ P12: validation gas (M2 shape) under the 300k floor ============

    function test_P12_validationGas_under300k() public {
        mock.setMode(0);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        (bytes memory ctx, uint256 validationData) = paymaster.validatePaymasterUserOp(op, h, 0);
        uint256 validationGas = g0 - gasleft();
        ctx;
        validationData;
        assertLt(validationGas, 300_000, "validation under the 300k floor");
        emit log_named_uint("P12 validation gas, honest op (measured, pranked direct call)", validationGas);
    }

    // ============ P13: opReverted-mode burn settles under the guard ============

    function test_P13_burnSpend_opRevertedMode_settlesBaseOnly() public {
        mock.setMode(1);
        (uint256 frameGas, bool ok,) = _directPostOp(PostOpMode.opReverted, 0.00032 ether);
        assertTrue(ok, "burn in opReverted mode must settle base-only under the guard");
        assertTrue(paymaster.settled(_lastHash), "settled mark set");
        assertLt(frameGas, 650_000, "opReverted guard-burn frame under the 650k floor");
        emit log_named_uint("P13 guard burn-spend opReverted frame gas", frameGas);
    }
}
