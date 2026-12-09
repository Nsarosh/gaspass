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

/// @notice Minimal nonce read against the canonical EntryPoint (NonceManager).
interface INonceManagerA2 {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Minimal 4337 account: pays missing funds, executes calls.
contract A2Account {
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

/// @notice Burning-controller mock implementing exactly the 6-function
///         minimal interface the paymaster calls. Written independently
///         for this audit (Reviewer A, Phase 8.5.22); it is NOT copied
///         from the S3 harness.
///         Modes:
///           0 HONEST — behaves like the shipped GasStreamController.
///           1 BURN_SPEND — `spendFromStream` burns its whole 48k
///             stipend in an infinite keccak loop (empty returndata).
///         There is intentionally NO accrued-burn mode in this mock:
///         the view functions must not read `mode` (one extra cold
///         SLOAD would OOG the honest 6k-stipend `accruedQuota` read
///         in a forge-direct postOp — see the note on `accruedQuota`
///         below). The accrued-burn shapes live in the dedicated
///         `A2CalibratedAccruedBurnController` /
///         `A2UnconditionalAccruedBurnController` contracts below.
///         The stream is live, accrued 0.1 ether, not paused/cancelled
///         unless explicitly set — so validation passes cleanly and the
///         burn is invisible until postOp.
contract A2BurnMockController {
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
        // NOTE: no `mode` read here on purpose. The postOp stipend for
        // this call is only 6,000 gas; in a forge-direct postOp (fresh
        // access list) even one extra cold SLOAD (2,100) on top of the
        // two struct reads (4,200) OOGs the honest read. The S3 mock
        // has the same shape. The shipped controller's read is sized
        // on the same assumption (lib:302: warm 2,152, cold ~26,095)
        // and relies on validation warming the slots in the same tx.
        MockStream storage s = streams[streamId];
        return s.accrued > s.spent ? s.accrued - s.spent : 0;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY): combined-view mirror of
    ///         `accruedQuota` above — same no-`mode`-read shape, so
    ///         the merged lib's combined read costs the same as the
    ///         old accrued read. Returns the raw `spent` as well.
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
            // CHEAP-REVERT: revert InsufficientQuota immediately
            // (~1-2k gas). The guard must NOT treat this as
            // exhaustion — postOp must still revert loud.
            revert InsufficientQuota();
        }
        if (mode == 1) {
            // BURN_SPEND: exhaust the 48k stipend; OOG, empty returndata.
            uint256 x = 1;
            while (true) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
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

/// @notice Accrued-burn mock with a CALIBRATED fixed-cost burn: each
///         `accruedQuota` call runs a bounded keccak loop tuned to cost
///         ~8,000 gas — comfortably inside validation's 50,000-gas
///         stipend, but over postOp's 6,000-gas stipend. A controller
///         that can calibrate its burn this way passes validation and
///         still OOGs the postOp read. The loop count is tuned
///         empirically (see A2 test logs); the mock reports its own
///         measured call cost so the calibration is checkable.
contract A2CalibratedAccruedBurnController {
    uint256 public immutable burnIterations;
    uint256 public accrued;
    uint256 public endTime;

    constructor(uint256 burnIterations_, uint256 accrued_, uint256 endTime_) {
        burnIterations = burnIterations_;
        accrued = accrued_;
        endTime = endTime_;
    }

    function accruedQuota(bytes32) external view returns (uint256) {
        uint256 x = 1;
        for (uint256 i = 0; i < burnIterations; i++) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
        return accrued;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY): combined-view mirror of
    ///         `accruedQuota` above — same calibrated burn, so the
    ///         merged lib's combined read OOGs exactly as the old
    ///         accrued read did.
    function accruedQuotaAndSpent(bytes32) external view returns (uint256 available, uint256 spent) {
        uint256 x = 1;
        for (uint256 i = 0; i < burnIterations; i++) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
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

/// @notice Accrued-burn mock with an UNCONDITIONAL infinite burn:
///         every `accruedQuota` call exhausts whatever stipend it is
///         given. Validation's 50k stipend is exhausted first, so this
///         shape is caught at validation (no drain). Negative control
///         for the calibrated shape above.
contract A2UnconditionalAccruedBurnController {
    function accruedQuota(bytes32) external view returns (uint256) {
        uint256 x = 1;
        while (true) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }

    /// @notice Phase 8.5.24 (R2-10 merged E+A tree, HARNESS
    ///         ADAPTATION ONLY): combined-view mirror of
    ///         `accruedQuota` above — same unconditional burn.
    function accruedQuotaAndSpent(bytes32) external view returns (uint256 available, uint256 spent) {
        uint256 x = 1;
        while (true) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }

    function isStreamCancelled(bytes32) external pure returns (bool) {
        return false;
    }

    function isStreamInactive(bytes32) external pure returns (bool) {
        return false;
    }

    function streamEndTime(bytes32) external view returns (uint256) {
        return block.timestamp + 1 days;
    }

    function authorizedSpenders(address) external pure returns (bool) {
        return true;
    }

    function spendFromStream(bytes32, uint256) external returns (uint256) {
        return 0;
    }
}

/// @title Phase 8.5.22 Reviewer A — S3F1 stipend-burn drain reproduction
/// @notice Independent reproduction harness for the S3F1 finding, run
///         against the Phase 8.5.20 baseline (commit 0cc4246). Local
///         only, $0, no deployment, no production-contract change.
///         A test that PASSES here and shows value moving from the
///         sponsor deposit to the bundler beneficiary with no ledger
///         record is VULNERABILITY EVIDENCE, not proof of safety.
///         All gas figures below are MEASURED by these tests unless
///         explicitly labelled DERIVED.
contract Phase8522ReviewerATest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes32 internal constant UOE =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");
    bytes32 internal constant POSTOP_REVERT_REASON =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant FAILED_OP =
        keccak256("FailedOp(uint256,string)");

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    A2BurnMockController internal mock;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    A2Account internal account;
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
        mock = new A2BurnMockController();
        mock.setRegistry(address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(mock), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);

        account = new A2Account();
        vm.deal(address(account), 1 ether);

        // Policy + live stream with 0.1 ether accrued, paymaster authorized.
        // ORDER MATTERS (Change 8 freeze): link the stream and bind the
        // policy BEFORE funding — once bound+funded the pointers freeze.
        policyId = defender.policyId();
        streamId = keccak256("a2-mock-stream");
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

    /// @dev Deploy a second, independent paymaster unit (fresh defender
    ///      + paymaster + policy) on the same registry, wired to an
    ///      arbitrary controller contract. Funds it with 10 ether and
    ///      links a live stream for the shared test account. Used for
    ///      the accrued-burn shapes, which need a different controller
    ///      than the setUp unit's mock.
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
        // Link + bind BEFORE funding (Change 8 freeze).
        sid2 = keccak256(abi.encodePacked("a2-alt-stream", pid2));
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
        return INonceManagerA2(ENTRYPOINT).getNonce(sender, 0);
    }

    function _deposit() internal view returns (uint256) {
        return entryPoint.balanceOf(address(paymaster));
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

    /// @dev Forge-direct postOp call from the EntryPoint address, with
    ///      the validation context obtained by calling
    ///      validatePaymasterUserOp as the EntryPoint. Returns the
    ///      postOp frame gas and (ok, returndata).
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
        // Keep the settled-mark assertion meaningful: expose the hash.
        _lastHash = h;
    }

    bytes32 internal _lastHash;

    // ============ A1: forge-direct spend-burn frame (S3M1-equivalent) ============

    /// @notice A1 — BURN_SPEND, forge-direct postOp frame on the 0cc4246
    ///         baseline. Expectation: postOp reverts with exactly
    ///         `StreamDebitFailed`, nothing recorded, settled mark false.
    ///         The frame gas is the MEASURED lower bound of the drain.
    function test_A1_burnSpend_forgeDirectFrame() public {
        mock.setMode(1);
        (uint256 frameGas, bool ok, bytes memory ret) = _directPostOp(PostOpMode.opSucceeded, 0.00032 ether);
        assertFalse(ok, "burning spend must revert postOp (drain reproduces)");
        assertGe(ret.length, 4, "revert carries returndata");
        assertEq(bytes4(ret), GasPassPaymaster.StreamDebitFailed.selector, "revert is exactly StreamDebitFailed");
        assertEq(registry.getUserSpent(policyId, address(account)), 0, "nothing recorded");
        assertFalse(paymaster.settled(_lastHash), "settled mark not set (rolls back with the revert)");
        emit log_named_uint("A1 burn-spend reverted postOp frame gas", frameGas);
    }

    // ============ A2: accruedQuota burn — calibrated vs unconditional ============

    /// @notice A2a — CALIBRATED accrued burn, full bundle. The mock's
    ///         `accruedQuota` costs ~8k gas: inside validation's 50k
    ///         stipend, over postOp's 6k stipend. Expectation: validation
    ///         PASSES, postOp reverts `StreamNotFound`, and the op
    ///         drains exactly like the spend burn (deposit delta ==
    ///         actualGasCost, no SpendSettled, SHORT_obs rises).
    ///         The test first measures the mock's own call cost and
    ///         asserts the calibration window (6,000 < cost < 50,000)
    ///         so the premise is checked, not assumed.
    function test_A2a_calibratedAccruedBurn_fullBundle() public {
        A2CalibratedAccruedBurnController cal =
            new A2CalibratedAccruedBurnController(40, 0.1 ether, block.timestamp + 1 days);

        // Measure the mock's own accruedQuota cost (cold, direct call).
        uint256 g0 = gasleft();
        uint256 q = cal.accruedQuota(bytes32(0));
        uint256 callCost = g0 - gasleft();
        assertEq(q, 0.1 ether, "calibrated mock returns the accrued amount");
        emit log_named_uint("A2a calibrated accruedQuota direct-call cost (gas)", callCost);
        assertGt(callCost, 6_000, "calibration premise: call costs MORE than the 6k postOp stipend");
        assertLt(callCost, 50_000, "calibration premise: call costs LESS than the 50k validation stipend");

        (GasPassPaymaster pm2, bytes32 pid2,) = _deployUnitWithController(address(cal));
        PackedUserOperation memory op =
            _buildOpFor(address(pm2), pid2, address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);

        uint256 depBefore = entryPoint.balanceOf(address(pm2));
        uint256 spentBefore = pm2.settledSpent();
        int256 shortBefore = pm2.shortObserved();

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertFalse(successes[0], "victim op must report success=false");
        assertEq(entryPoint.balanceOf(address(pm2)), depBefore - costs[0], "deposit delta equals victim charge");
        assertEq(nSpend, 0, "NO SpendSettled: the charge is recorded nowhere");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(pm2.settledSpent(), spentBefore, "settledSpent must not move");
        assertEq(pm2.shortObserved(), shortBefore + int256(costs[0]), "SHORT_obs rises by exactly the charge");
        assertFalse(pm2.settled(h), "settled mark must be false");
        emit log_named_uint("A2a calibrated-accrued full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    /// @notice A2b — UNCONDITIONAL accrued burn, full bundle. The mock
    ///         burns every stipend it is given, including validation's
    ///         50k. Expectation: VALIDATION reverts (`StreamNotFound`
    ///         via the wiring check), the op never reaches postOp, and
    ///         there is NO drain — no PostOpRevertReason, no SpendSettled,
    ///         SHORT_obs unmoved, deposit unmoved. This is the negative
    ///         control that refines S2F4: the accrued entry needs a
    ///         CALIBRATED burn, not an unconditional one.
    function test_A2b_unconditionalAccruedBurn_caughtAtValidation() public {
        A2UnconditionalAccruedBurnController unc = new A2UnconditionalAccruedBurnController();
        (GasPassPaymaster pm2, bytes32 pid2,) = _deployUnitWithController(address(unc));
        PackedUserOperation memory op =
            _buildOpFor(address(pm2), pid2, address(account), _nonce(address(account)), 1 gwei);

        uint256 depBefore = entryPoint.balanceOf(address(pm2));
        int256 shortBefore = pm2.shortObserved();

        // EntryPoint v0.7.0 validates the WHOLE bundle first
        // (`handleOps` L174-200: `_validatePrepayment` loop), and a
        // paymaster-validation revert throws `FailedOpWithRevert(op,
        // "AA33 reverted", ...)` (L546-547) — the whole bundle
        // reverts, nothing executes, nothing is charged.
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        (bool ok, bytes memory ret) = address(entryPoint).call(
            abi.encodeCall(entryPoint.handleOps, (ops, payable(beneficiary)))
        );
        assertFalse(ok, "handleOps must revert on the AA33 validation failure");
        assertEq(bytes4(ret), IEntryPointV07.FailedOpWithRevert.selector, "revert is FailedOpWithRevert");
        assertEq(entryPoint.balanceOf(address(pm2)), depBefore, "deposit unmoved: no charge, no drain");
        assertEq(pm2.shortObserved(), shortBefore, "SHORT_obs unmoved");
        assertEq(pm2.settledSpent(), 0, "settledSpent unmoved");
        emit log_named_uint("A2b unconditional-accrued deposit delta (wei)", 0);
    }

    // ============ A3: honest + cancel comparison frames ============

    /// @notice A3 — comparison frames on the same rig: honest settle,
    ///         and cancel-revert (stream cancelled, spend reverts
    ///         StreamIsCancelled -> StreamDebitFailed). Same measurement
    ///         method as A1/A2.
    function test_A3_honestAndCancelFrames() public {
        // Honest.
        mock.setMode(0);
        (uint256 honestGas, bool okH, bytes memory retH) = _directPostOp(PostOpMode.opSucceeded, 0.00032 ether);
        assertTrue(okH, "honest postOp must succeed");
        retH;
        emit log_named_uint("A3 honest postOp frame gas", honestGas);

        // Cancel: validate while the stream is LIVE (the context
        // pins the stream id), THEN cancel, then run postOp. This is
        // the in-bundle ordering (S1 V1): cancel-before-validation
        // pins streamId bytes32(0) in the context (D1) and settles
        // base-only with no revert, so it cannot measure the
        // cancel-revert frame.
        // NOTE: nonce+1 — the honest measurement above already
        // settled this hash; postOp's `settled[]` idempotency guard
        // would return early on a reused hash.
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)) + 1, 1 gwei);
        bytes32 h = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = paymaster.validatePaymasterUserOp(op, h, 0);
        mock.setCancelled(streamId, true);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        (bool ok, bytes memory ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, 0.00032 ether, 1 gwei))
        );
        uint256 cancelGas = g0 - gasleft();
        assertFalse(ok, "cancelled stream must revert postOp");
        assertEq(bytes4(ret), GasPassPaymaster.StreamDebitFailed.selector, "revert is exactly StreamDebitFailed");
        emit log_named_uint("A3 cancel-revert postOp frame gas", cancelGas);
    }

    // ============ A4: full-bundle real-EntryPoint burn drain ============

    /// @notice A4 — BURN_SPEND through the real etched EntryPoint
    ///         `handleOps`, single-op bundle, 1 gwei. Expectation:
    ///         UserOperationEvent success=false, actualGasCost charged
    ///         in full (deposit delta == actualGasCost), beneficiary
    ///         paid, NO SpendSettled, SHORT_obs rises by exactly the
    ///         charge, victim execution rolled back.
    function test_A4_burnSpend_fullBundle() public {
        mock.setMode(1);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertFalse(successes[0], "victim op must report success=false");
        assertGt(costs[0], 0, "victim op must be charged");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta must equal victim actualGasCost");
        assertEq(nSpend, 0, "NO SpendSettled: the charge is recorded nowhere");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(paymaster.settledSpent(), spentBefore, "settledSpent must not move on a reverted postOp");
        assertEq(paymaster.shortObserved(), shortBefore + int256(costs[0]), "SHORT_obs rises by exactly the charge");
        assertEq(beneficiary.balance - beneficiaryBefore, costs[0], "beneficiary receives the victim charge");
        assertFalse(paymaster.settled(h), "settled mark must be false");
        assertEq(target.value(), 0, "victim execution rolled back");

        emit log_named_uint("A4 burn-spend full-bundle actualGasCost (wei)", costs[0]);
        emit log_named_uint("A4 burn-spend full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    // ============ A5: honest full-bundle control ============

    /// @notice A5 — HONEST through the real EntryPoint, single-op
    ///         bundle. Negative control: settles normally, SpendSettled
    ///         fires once, SHORT_obs moves only by the known small drift.
    function test_A5_honest_fullBundle_control() public {
        mock.setMode(0);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);

        int256 shortBefore = paymaster.shortObserved();
        uint256 depBefore = _deposit();

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 1, "one UserOperationEvent");
        assertTrue(successes[0], "honest op must succeed");
        assertEq(nSpend, 1, "one SpendSettled");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertTrue(paymaster.settled(h), "settled mark set");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals charge");
        emit log_named_uint("A5 honest full-bundle actualGasCost (wei)", costs[0]);
        emit log_named_uint("A5 honest full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
        emit log_named_int("A5 honest SHORT_obs delta (wei)", paymaster.shortObserved() - shortBefore);
    }

    // ============ A6: trigger-condition precision ============

    /// @notice A6a — BURN_SPEND mock but ZERO accrued quota: the debit
    ///         computes streamPortion = 0 and never calls
    ///         `spendFromStream`, so the op settles base-only and the
    ///         burn never fires. Proves the drain requires
    ///         streamPortion > 0 (i.e. accrued quota > 0).
    function test_A6a_zeroAccrued_burnMock_settlesBaseOnly() public {
        mock.setMode(1);
        mock.setAccrued(streamId, 0);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);

        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();

        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[0], "zero-accrued op must succeed despite burning mock");
        assertEq(nSpend, 1, "SpendSettled fires (base-only settle)");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertTrue(paymaster.settled(h), "settled mark set");
        costs;
        emit log_named_uint("A6a zero-accrued burn-mock actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }

    /// @notice A6b — BURN_SPEND in opReverted mode (user op itself
    ///         reverts during execution): postOp still runs the debit,
    ///         so the burn still drains. The drain does not depend on
    ///         the user op succeeding.
    function test_A6b_burnSpend_opRevertedMode_stillDrains() public {
        mock.setMode(1);
        (uint256 frameGas, bool ok, bytes memory ret) = _directPostOp(PostOpMode.opReverted, 0.00032 ether);
        assertFalse(ok, "burning spend must revert postOp in opReverted mode too");
        assertEq(bytes4(ret), GasPassPaymaster.StreamDebitFailed.selector, "revert is exactly StreamDebitFailed");
        assertFalse(paymaster.settled(_lastHash), "settled mark not set");
        emit log_named_uint("A6b burn-spend opReverted postOp frame gas", frameGas);
    }

    // ============ A7: ops-to-halt loop ============

    /// @notice A7 — Repeated single-op burn bundles until validation
    ///         halts (SHORT_obs > H_halt = 0.06 ether). Counts the
    ///         burn ops that landed. Directly measures the ops-to-halt
    ///         figure at 1 gwei. Loop cap 300; the test FAILS if the
    ///         halt never trips within the cap.
    /// @dev Run single-op burn bundles until validation halts
    ///      (SHORT_obs > H_halt). Returns (ops landed, total charged,
    ///      first-op charge, last-op charge). Shared by A7 and A8.
    function _burnUntilHalt() internal returns (uint256 landed, uint256 totalCharged, uint256 firstOpCharge, uint256 lastOpCharge) {
        for (uint256 i = 0; i < 300; i++) {
            int256 shortBefore = paymaster.shortObserved();
            if (shortBefore > 0.06 ether) break; // halt already tripped
            PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            entryPoint.handleOps(ops, payable(beneficiary));
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            if (nPostOpReason == 0) {
                // Op never reached postOp: validation rejected it
                // (the halt). Stop counting.
                successes;
                break;
            }
            assertFalse(successes[0], "burn op must report success=false");
            assertEq(nSpend, 0, "no SpendSettled on a burn op");
            if (landed == 0) firstOpCharge = costs[0];
            lastOpCharge = costs[0];
            landed++;
            totalCharged += costs[0];
        }
    }

    function test_A7_opsToHalt_burnLoop() public {
        mock.setMode(1);
        (uint256 landed, uint256 totalCharged, uint256 firstOpCharge, uint256 lastOpCharge) = _burnUntilHalt();
        int256 shortAfter = paymaster.shortObserved();
        assertGt(shortAfter, 0.06 ether, "halt must have tripped (SHORT_obs > H_halt)");
        emit log_named_uint("A7 first op charge (gas at 1 gwei)", firstOpCharge / 1 gwei);
        emit log_named_uint("A7 last op charge (gas at 1 gwei)", lastOpCharge / 1 gwei);
        emit log_named_uint("A7 burn ops landed before halt", landed);
        // Post-halt proof: one more op must fail VALIDATION (AA33,
        // whole bundle reverts) — the halt is a live gate, not just a
        // ledger number.
        PackedUserOperation memory extraOp = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        PackedUserOperation[] memory extraOps = new PackedUserOperation[](1);
        extraOps[0] = extraOp;
        (bool extraOk, bytes memory extraRet) = address(entryPoint).call(
            abi.encodeCall(entryPoint.handleOps, (extraOps, payable(beneficiary)))
        );
        assertFalse(extraOk, "post-halt op must fail validation");
        assertEq(bytes4(extraRet), IEntryPointV07.FailedOpWithRevert.selector, "post-halt revert is FailedOpWithRevert");
        emit log_named_uint("A7 post-halt deposit delta (wei)", 0);
        emit log_named_uint("A7 total charged (wei)", totalCharged);
        emit log_named_uint("A7 mean per-op charge (gas at 1 gwei)", landed > 0 ? totalCharged / landed / 1 gwei : 0);
        emit log_named_int("A7 SHORT_obs after halt (wei)", shortAfter);
    }

    // ============ A8: cumulative loss across halt->recover cycles ============

    /// @notice A8 — TWO burn episodes with the S1 N1-N7 recovery
    ///         between them (pause -> unfunded direct EntryPoint
    ///         deposit -> rebaseline -> unpause). Expectation: episode
    ///         2 drains again to the same halt bound, so the TOTAL
    ///         sponsor loss is ~2x the per-episode bound — cumulative
    ///         loss across halt->recover cycles is NOT bounded. The
    ///         recovery top-up is deliberately small (0.001 ether):
    ///         just enough to pull SHORT_obs back inside the band
    ///         (0.060363 - 0.001 = 0.059363 < H_halt, still positive,
    ///         so no F-S1-1 surplus is created — an over-deposit
    ///         would brick the unit, S2F1).
    function test_A8_twoEpisodes_cumulativeLossUnbounded() public {
        mock.setMode(1);
        uint256 depBefore = _deposit();

        (uint256 landed1, uint256 charged1,,) = _burnUntilHalt();
        assertGt(paymaster.shortObserved(), 0.06 ether, "episode 1 must trip the halt");
        emit log_named_uint("A8 episode 1 ops", landed1);
        emit log_named_uint("A8 episode 1 charged (wei)", charged1);

        // Recovery (S1 N1-N7): pause, direct unfunded deposit,
        // rebaseline, unpause.
        paymaster.pause();
        address funder = makeAddr("a8-funder");
        vm.deal(funder, 1 ether);
        vm.prank(funder);
        entryPoint.depositTo{value: 0.001 ether}(address(paymaster));
        int256 shortAfterTopUp = paymaster.shortObserved();
        assertGt(shortAfterTopUp, -0.001 ether, "top-up must not create surplus (S2F1 brick)");
        assertLe(shortAfterTopUp, 0.06 ether, "top-up must pull the gap back inside the band");
        paymaster.rebaselineDeposit();
        paymaster.unpause();
        assertLe(paymaster.shortObserved(), 0.06 ether, "validation must pass again after recovery");

        (uint256 landed2, uint256 charged2,,) = _burnUntilHalt();
        assertGt(paymaster.shortObserved(), 0.06 ether, "episode 2 must trip the halt again");
        emit log_named_uint("A8 episode 2 ops", landed2);
        emit log_named_uint("A8 episode 2 charged (wei)", charged2);

        uint256 totalLost = depBefore - _deposit();
        emit log_named_uint("A8 TOTAL sponsor loss, 2 episodes (wei)", totalLost);
        // Total loss must exceed the single-episode bound (H_halt +
        // one charge ~0.0604 ether): the second episode re-drains.
        assertGt(totalLost, 0.10 ether, "cumulative loss exceeds any single-episode bound");
        // And it must equal the two episode charges minus the 0.001
        // recovery top-up (the top-up is sponsor money too, but it
        // sits in the deposit, not lost to the beneficiary).
        assertEq(totalLost, charged1 + charged2 - 0.001 ether, "loss accounting closes");
    }

    // ============ A9: cheap unknown-selector revert (attacker adaptation) ============

    /// @notice A9 — CHEAP unknown-selector revert, full bundle. The
    ///         mock's `spendFromStream` reverts `InsufficientQuota`
    ///         immediately (~1-2k gas, no burn). Expectation: postOp
    ///         still reverts `StreamDebitFailed` and the op drains —
    ///         the fail-closed catch matches ONLY the pause selector.
    ///         This pins the boundary of any reason-based guard: the
    ///         drain class is "any unmatched spend failure", and the
    ///         burn is its most expensive member, not its only one.
    function test_A9_cheapUnknownRevert_fullBundle() public {
        mock.setMode(3);
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        uint256 depBefore = _deposit();
        int256 shortBefore = paymaster.shortObserved();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertFalse(successes[0], "victim op must report success=false");
        assertEq(nSpend, 0, "NO SpendSettled");
        assertEq(nPostOpReason, 1, "exactly one PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[0], "deposit delta equals victim charge");
        assertEq(paymaster.shortObserved(), shortBefore + int256(costs[0]), "SHORT_obs rises by exactly the charge");
        emit log_named_uint("A9 cheap-revert full-bundle actualGasCost (gas at 1 gwei)", costs[0] / 1 gwei);
    }
}
