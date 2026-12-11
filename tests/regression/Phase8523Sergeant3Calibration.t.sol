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

/// @notice Metering helper: a NORMAL contract (not the test contract).
///         Gasleft() metering of calls originating directly from the
///         test contract is PROVEN unreliable in this environment
///         (constant inflated readings, no warming visible — probed
///         2026-12-08: Solidity staticcall read 31,437 cold AND warm
///         from the test frame, while the same call from a helper read
///         29,169 cold / 2,669 warm). All view-cost measurements go
///         through this helper; the test contract only reads the
///         returned numbers.
contract S3ViewMeter {
    function measure(bytes4 sel, address ctrl, bytes32 sid)
        external
        view
        returns (uint256 cold, uint256 warm)
    {
        bytes memory cd = abi.encodeWithSelector(sel, sid);
        uint256 g0 = gasleft();
        (bool okCold,) = ctrl.staticcall(cd);
        cold = g0 - gasleft();
        require(okCold, "cold view read must succeed");
        g0 = gasleft();
        (bool okWarm,) = ctrl.staticcall(cd);
        warm = g0 - gasleft();
        require(okWarm, "warm view read must succeed");
    }
}

/// @notice Mock whose `accruedQuota` reads THREE extra cold storage
///         slots beyond its accrued value (replaying Reviewer A's
///         §3.4 artifact shape: 3 cold SLOADs = 6,300 > 6,000). The
///         postOp cancelled read warms only the stream-struct slots,
///         NOT these extra slots, so the accrued read genuinely OOGs
///         cold in the postOp frame. Without the guard this drains
///         (StreamNotFound revert); with the guard it must settle
///         base-only. (Three extra slots, not two: the constructor
///         writes `accrued` in the test tx, warming it — the three
///         never-written extras stay cold.)
contract S3ExtraSlotAccruedController {
    uint256 public extra1;
    uint256 public extra2;
    uint256 public extra3;
    uint256 public accrued;
    uint256 public endTime;

    constructor(uint256 accrued_, uint256 endTime_) {
        accrued = accrued_;
        endTime = endTime_;
    }

    function accruedQuota(bytes32) external view returns (uint256) {
        // Three cold storage reads in the postOp frame: extra1,
        // extra2, extra3 = 6,300 gas > the 6,000 stipend.
        return accrued + extra1 + extra2 + extra3 - extra1 - extra2 - extra3;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY): combined-view mirror of
    ///         `accruedQuota` above — same three cold reads, so the
    ///         merged lib's combined read genuinely OOGs cold in
    ///         the postOp frame exactly as the old accrued read did.
    function accruedQuotaAndSpent(bytes32) external view returns (uint256 available, uint256 spent) {
        return (accrued + extra1 + extra2 + extra3 - extra1 - extra2 - extra3, 0);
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

/// @title Phase 8.5.23 Sergeant 3 — real-controller calibration
/// @notice Measures the REAL `GasStreamController`'s costs, which are
///         the load-bearing inputs for the Architecture A guard
///         thresholds (§10.6 items 3–4):
///         (1) max genuine-revert cost at the spend call (the guard
///             threshold must sit above it with a measured margin);
///         (2) honest accrued/spend/cancelled-read costs against
///             their 6k/48k/28k stipends under COLD slots (the pin
///             test) and warm slots (the production case).
///         Instruments: low-level STATICCALL metering for the view
///         reads (proven sane in probing: cold staticcall ≈ 2,600 +
///         callee cost), forge-direct postOp frames + full bundles
///         for the spend path, and forge -vvvv traces for subcall
///         costs inside postOp. Test-frame high-level try/catch
///         metering is NOT used (proven to over-read by ~5–24k gas
///         in this environment — see Phase8523Sergeant3.t.sol P6
///         note). All figures MEASURED unless labelled DERIVED.
contract Phase8523Sergeant3CalibrationTest is Test {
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
        keccak256("StreamControllerPinMismatchFallbackToBase(bytes32,uint256)");
    bytes32 internal constant REVOKE_FALLBACK =
        keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)");
    function _countTopic(Vm.Log[] memory logs, bytes32 t) internal pure returns (uint256 n) { for (uint256 i=0;i<logs.length;i++) if (logs[i].topics[0]==t) n++; }
    bytes32 internal constant PAUSE_FALLBACK =
        keccak256("StreamPausedFallbackToBase(bytes32,uint256)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    S3ViewMeter internal meter;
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
        stream = new GasStreamController(address(this), address(registry));
        meter = new S3ViewMeter();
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
        // Rate 0.001 ether/s; warp +100 s and checkpoint => 0.1 ether accrued.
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
        // Probe streams for C1, created HERE (setUp runs as a
        // separate top-level call from the test, so their storage
        // slots are COLD when the test first reads them — creating
        // them inside the test would warm their slots via the
        // createStream writes and the "cold" reading would be false).
        sidAcc = stream.createStream(
            policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        sidCan = stream.createStream(
            policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        sidIna = stream.createStream(
            policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        sidEnd = stream.createStream(
            policyId, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        // C6 fixtures (built HERE, in setUp = a separate top-level
        // call, so their slots are cold when the test's postOp runs):
        // a unit whose paymaster is NOT an authorized spender
        // (genuine CallerNotPolicyPaymaster revert, cold), and a unit
        // whose stream is paused (genuine StreamIsPaused revert,
        // cold). Both are exercised with hand-built contexts and NO
        // validation call, so the postOp frame is fully cold.
        (pmUnauth, pidUnauth, sidUnauth) = _deployRealUnit(false, false);
        (pmPaused, pidPaused, sidPaused) = _deployRealUnit(true, true);
    }

    bytes32 internal sidAcc;
    bytes32 internal sidCan;
    bytes32 internal sidIna;
    bytes32 internal sidEnd;
    GasPassPaymaster internal pmUnauth;
    bytes32 internal pidUnauth;
    bytes32 internal sidUnauth;
    GasPassPaymaster internal pmPaused;
    bytes32 internal pidPaused;
    bytes32 internal sidPaused;

    /// @dev Deploy a fresh real-controller paymaster unit. If
    ///      `authorize` is false the paymaster is never added to the
    ///      controller's authorizedSpenders (spend reverts
    ///      CallerNotPolicyPaymaster). If `pauseAfter` is true the
    ///      stream is checkpointed (0.1 ether accrued) then paused.
    function _deployRealUnit(bool authorize, bool pauseAfter)
        internal
        returns (GasPassPaymaster pm, bytes32 pid, bytes32 sid)
    {
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(def2), address(stream), address(this), guardian, 900
        );
        vm.deal(address(pm), 100 ether);
        pid = def2.policyId();
        SponsorshipPolicy memory p = _defaultPolicy();
        p.paymaster = address(pm);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, pid, "previewed policy id went stale");
        registry.authorizeUser(pid, address(account), 0);
        registry.activatePolicy(pid);
        sid = stream.createStream(
            pid, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(pid, address(account), sid);
        if (authorize) stream.setSpender(address(pm), true);
        pm.setPolicyAllowed(pid, true);
        pm.depositToEntryPoint(10 ether);
        // Always checkpoint (0.1 ether accrued) so the postOp
        // streamPortion is > 0 and the spend call actually runs —
        // otherwise the `streamPortion > 0` guard skips it and a
        // genuine-revert test would pass vacuously.
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(sid);
        if (pauseAfter) {
            stream.pauseStream(sid);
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

    function _buildOp(address sender, uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), abi.encode(policyId, uint48(block.timestamp + 900))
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
        returns (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard, uint256 nPause)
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
                nGuard++;
            } else if (logs[i].topics[0] == PAUSE_FALLBACK) {
                nPause++;
            }
        }
    }

    /// @dev View-cost metering goes through the S3ViewMeter helper
    ///      (a normal contract — see its note): the helper's first
    ///      call on a fresh stream is cold, the second is warm.
    ///      Probe streams were created in setUp (separate top-level
    ///      call), so their slots are cold at the helper's first read.
    ///      NOTE: the FIRST helper call of the test also pays the cold
    ///      account access (2,600) for the controller; later first
    ///      reads pay cold slots only. The accrued number is measured
    ///      first (fully cold) — it is the binding one against the 6k
    ///      stipend.
    function _measureView(bytes4 sel, bytes32 sid, string memory label)
        internal
        returns (uint256 cold, uint256 warm)
    {
        (cold, warm) = meter.measure(sel, address(stream), sid);
        emit log_named_uint(string.concat(label, " COLD cost (gas, via helper)"), cold);
        emit log_named_uint(string.concat(label, " WARM cost (gas, via helper)"), warm);
    }

    // ============ C1: honest view-read costs, cold vs warm ============

    function test_C1_honestViewCosts_coldVsWarm() public {
        (uint256 accCold, uint256 accWarm) =
            _measureView(GasStreamController.accruedQuota.selector, sidAcc, "C1 accruedQuota");
        (uint256 canCold, uint256 canWarm) =
            _measureView(GasStreamController.isStreamCancelled.selector, sidCan, "C1 isStreamCancelled");
        (uint256 inaCold, uint256 inaWarm) =
            _measureView(GasStreamController.isStreamInactive.selector, sidIna, "C1 isStreamInactive");
        (uint256 endCold, uint256 endWarm) =
            _measureView(GasStreamController.streamEndTime.selector, sidEnd, "C1 streamEndTime");

        // Pin assertions (§10.6 item 4): warm honest reads must fit
        // their postOp stipends; cold accrued is EXPECTED to exceed
        // the 6k stipend (whole-struct memory copy) — that is the pin
        // itself, and C3 shows the guard converts it to a recorded
        // fallback instead of a drain.
        assertLt(accWarm, 6_000, "warm honest accruedQuota must fit the 6k postOp stipend");
        assertLt(canWarm, 28_000, "warm honest isStreamCancelled must fit the 28k postOp stipend");
        assertGt(accCold, 6_000, "cold honest accruedQuota EXCEEDS the 6k stipend (pin: cold OOG is real)");
        canCold;
        inaCold;
        inaWarm;
        endCold;
        endWarm;
    }

    // ============ C2: real-controller genuine-revert costs at spend ============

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

    /// @dev Forge-direct postOp with the stream state flipped after
    ///      validation; returns the frame gas and whether postOp
    ///      succeeded. Mirrors Reviewer A3's cancel pattern.
    function _directPostOpFlipped(PostOpMode mode, uint256 actualGasCost)
        internal
        returns (uint256 frameGas, bool ok, bytes memory ret)
    {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = paymaster.validatePaymasterUserOp(op, h, 0);
        _flipState();
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        (ok, ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (mode, ctx, actualGasCost, 1 gwei))
        );
        frameGas = g0 - gasleft();
        _lastHash = h;
    }

    bytes32 internal _lastHash;
    uint8 internal _flipKind; // 1 pause, 2 un-authorize spender

    function _flipState() internal {
        if (_flipKind == 1) {
            stream.pauseStream(streamId);
        } else if (_flipKind == 2) {
            stream.setSpender(address(paymaster), false);
        }
    }

    function test_C2a_pauseSpendGenuineRevert_fallsBackViaPauseBranch() public {
        _flipKind = 1;
        vm.recordLogs();
        (uint256 frameGas, bool ok,) = _directPostOpFlipped(PostOpMode.opSucceeded, 0.00032 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "paused stream settles base-only via the D2-P pause branch (guard never reached)");
        assertTrue(paymaster.settled(_lastHash), "settled mark set");
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard, uint256 nPause) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPause, 1, "pause fallback event fires (not the guard event)");
        assertEq(nGuard, 0, "guard must NOT fire on the pause path");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertLt(frameGas, 650_000, "paused postOp frame under the 650k floor");
        emit log_named_uint("C2a paused-spend postOp frame gas", frameGas);
    }

    function test_C2b_revokedSpender_fallsBackViaRevokeBranch() public {
        // 8.5.96 flip: D2-R shipped — spender revoked after
        // validation settles base-only via revoke fallback.
        _flipKind = 2;
        vm.recordLogs();
        (uint256 frameGas, bool ok, bytes memory ret) = _directPostOpFlipped(PostOpMode.opSucceeded, 0.00032 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "revoked spender settles base-only via D2-R");
        assertEq(ret.length, 0, "no revert");
        assertTrue(paymaster.settled(_lastHash), "settled mark set");
        assertEq(_countTopic(logs, REVOKE_FALLBACK), 1, "exactly one revoke-fallback event");
        assertEq(registry.getUserSpent(policyId, address(account)), 0.00097 ether, "recorded base-only");
        assertLt(frameGas, 650_000, "revoke-fallback frame under the 650k floor");
        emit log_named_uint("C2b revoke-fallback postOp frame gas", frameGas);
    }

    // ============ C3: cold honest accrued OOG -> guard fallback ============

    function test_C3a_coldRealController_settlesViaStream_cancelledReadWarms() public {
        // TRUE cold frame, real controller: the postOp context is
        // hand-built (160-byte Finding-1 format) and NO validation
        // call runs in this test, so the controller's slots are cold
        // in the postOp frame. EXPECTATION (corrected by measurement):
        // the op settles VIA THE STREAM, with NO guard event — the
        // cancelled read (28k stipend) runs FIRST, copies the whole
        // struct, and WARMS all its slots, so the accrued read that
        // follows runs warm (~2,669) and fits its 6k stipend. The
        // accrued read is therefore NEVER cold in the postOp flow, as
        // long as the cancelled read itself succeeds — and it does,
        // with ~1,600 gas of headroom (cold internal ~26,400 vs the
        // 28,000 stipend, DERIVED from C1's 29,128 caller-seen cold
        // cost minus ~2,600 cold account access). C3b proves the
        // guard still catches a genuinely-cold accrued read (extra
        // slots the cancelled read cannot warm).
        bytes32 h = keccak256("s3-cold-pin-op");
        bytes memory ctx = abi.encode(policyId, address(account), h, streamId, uint256(650_000));
        uint256 spentBefore = stream.getStream(streamId).spent;
        vm.recordLogs();
        vm.prank(ENTRYPOINT);
        (bool ok,) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "cold-frame real-controller postOp must succeed");
        assertTrue(paymaster.settled(h), "settled mark set");
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 0, "guard must NOT fire: the accrued read runs warm after the cancelled read");
        uint256 spentAfter = stream.getStream(streamId).spent;
        assertEq(spentAfter - spentBefore, 0.00097 ether, "stream debited the full settledCost (0.00032 + 0.00065 reserve)");
    }

    function test_C3b_extraSlotAccrued_coldOOG_settlesBaseOnlyViaGuard() public {
        // Genuinely-cold accrued read: the mock's accruedQuota reads
        // two extra slots the cancelled read cannot warm (3 cold
        // SLOADs = 6,300 > 6,000 stipend). Hand-built context, no
        // validation call — the extra slots are cold in postOp.
        S3ExtraSlotAccruedController c =
            new S3ExtraSlotAccruedController(0.1 ether, block.timestamp + 1 days);
        (GasPassPaymaster pm2, bytes32 pid2, bytes32 sid2) = _deployUnitWithController(address(c));
        bytes32 h = keccak256("s3-cold-pin-op-extra-slot");
        bytes memory ctx = abi.encode(pid2, address(account), h, sid2, uint256(650_000));
        vm.recordLogs();
        vm.prank(ENTRYPOINT);
        (bool ok,) = address(pm2).call(
            abi.encodeCall(pm2.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "cold extra-slot accrued OOG must settle base-only via the guard, not revert");
        assertTrue(pm2.settled(h), "settled mark set");
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 1, "exactly one pin-fallback event (unpinned extra-slot mock)");
    }

    // ============ C4: warm honest full bundle settles via STREAM ============

    function test_C4_warmHonest_fullBundle_settlesViaStream() public {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        uint256 spentBefore = stream.getStream(streamId).spent;
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason, uint256 nGuard,) =
            _summarize(logs);
        assertTrue(successes[0], "warm honest op must succeed");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(nGuard, 0, "guard must NOT fire on the warm honest path");
        assertTrue(paymaster.settled(h), "settled mark set");
        uint256 spentAfter = stream.getStream(streamId).spent;
        assertGt(spentAfter, spentBefore, "controller spent increases: stream debited, not base-only");
        emit log_named_uint("C4 warm honest full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_uint("C4 controller spent delta (wei)", spentAfter - spentBefore);
    }

    // ============ C6: COLD genuine-revert costs (threshold worst case) ============

    function test_C6a_coldUnauthorizedSpender_fallsBackViaRevokeBranch() public {
        bytes32 h = keccak256("s3-cold-unauth-op");
        bytes memory ctx = abi.encode(pidUnauth, address(account), h, sidUnauth, uint256(650_000));
        vm.recordLogs();
        vm.prank(ENTRYPOINT);
        (bool ok, bytes memory ret) = address(pmUnauth).call(
            abi.encodeCall(pmUnauth.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "cold unauthorized spender settles base-only via D2-R revoke branch");
        assertEq(ret.length, 0, "no revert");
        assertTrue(pmUnauth.settled(h), "settled mark set");
        assertEq(_countTopic(logs, REVOKE_FALLBACK), 1, "exactly one revoke-fallback event");
        assertEq(registry.getUserSpent(pidUnauth, address(account)), 0.00097 ether, "recorded base-only");
    }

    function test_C6b_coldPausedSpend_fallsBackViaPauseBranch() public {
        bytes32 h = keccak256("s3-cold-paused-op");
        bytes memory ctx = abi.encode(pidPaused, address(account), h, sidPaused, uint256(650_000));
        vm.recordLogs();
        vm.prank(ENTRYPOINT);
        (bool ok,) = address(pmPaused).call(
            abi.encodeCall(pmPaused.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertTrue(ok, "cold paused spend settles base-only via the pause branch");
        assertTrue(pmPaused.settled(h), "settled mark set");
        (, , uint256 nSpend, uint256 nPostOpReason, uint256 nGuard, uint256 nPause) = _summarize(logs);
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPause, 1, "pause fallback event fires (not the guard event)");
        assertEq(nGuard, 0, "guard must NOT fire on the pause path");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
    }

    // ============ C5: validation gas with the real controller ============

    function test_C5_validationGas_under300k() public {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        (bytes memory ctx, uint256 validationData) = paymaster.validatePaymasterUserOp(op, h, 0);
        uint256 validationGas = g0 - gasleft();
        ctx;
        validationData;
        assertLt(validationGas, 300_000, "validation under the 300k floor");
        emit log_named_uint("C5 validation gas, real controller (measured, pranked direct call)", validationGas);
    }
}
