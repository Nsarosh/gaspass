// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {GasPassHarness, MockEntryPoint, MockTarget} from "../helpers/GasPassHarness.sol";

/// @title Phase 8.5.64 S3 — T2/T5 execution follow-up (trap-registry rig)
/// @notice TEST-ONLY scaffold. Executes the two B2-9r transitions that
///         are code-read only on the file-2 tree (8.5.63 §7.1) by
///         constructing a PINNED controller whose `spendFromStream`
///         fails in the required way:
///
///         The pin (`S3F1_PINNED_CONTROLLER_CODEHASH`) is the codehash
///         of the REAL `GasStreamController` runtime code with ONE
///         immutable embedded: the registry address. The BI1 rig
///         (Phase8529S3F1BIntegrated) proves the pin reproduces
///         exactly when the controller is deployed against the
///         registry at 0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f
///         (CREATE of forge's deterministic test-contract address,
///         nonce 1). This rig therefore etches a TRAP REGISTRY at
///         exactly that address and deploys the REAL controller
///         against it: `extcodehash(controller) == PIN` is asserted
///         in setUp, so the lib's pin-first check PASSES and the
///         debit path actually calls `spendFromStream`.
///
///         The trap registry is a delegatecall proxy over a real
///         `GasPassRegistry` implementation: every registry function
///         EXCEPT `getPolicyPaymaster` is forwarded verbatim (real
///         code, real behaviour, state in the trap's storage), so
///         validation, recording, the defender and the paymaster all
///         see a genuine registry. `getPolicyPaymaster` is
///         intercepted ONLY when the caller is the controller itself
///         — i.e. inside `spendFromStream`'s `onlyPolicyPaymaster`
///         modifier, which is the single place the real controller
///         consults the registry live. The pin constrains the
///         CONTROLLER's code, not the registry it points at, so a
///         registry-side failure IS a `spendFromStream` failure of
///         the pinned controller, by the controller's own code.
///
///         Modes (armed AFTER validation, BEFORE postOp):
///           CANCEL — the registry tries to cancel the stream
///             mid-spend. BLOCKED: the controller consults the
///             registry via STATICCALL, so the cancel reverts
///             `StateChangeDuringStaticCall` and postOp reverts
///             `StreamDebitFailed` instead (locked in as the blocker
///             test below). This mode is the honest negative result.
///           REVERT_CANCELLED — the registry reverts with the exact
///             `StreamIsCancelled` selector: the only executable
///             trigger for T2's secondary branch on the pinned
///             controller. The stream itself stays LIVE — the trigger
///             is selector-shaped, not a real cancellation (report
///             §3 explains why a real one cannot reach the branch).
///           REVERT — the registry reverts with an unrecognized
///             custom error: T5's shared-`if` fallthrough.
///           BURN   — the registry burns the 48k spend stipend, so
///             `spendFromStream` fails out-of-gas with EMPTY
///             returndata: T5 via the S3M1 shape.
///
///         No repo contract is modified. The trap lives only in this
///         file (worktree test), the controller/paymaster/registry
///         under test are the real artifacts at HEAD 2ef23a6.
contract TrapRegistry {
    error TrapRegistryBoom();
    /// @notice Selector-identical to the real controller's
    ///         `StreamIsCancelled()` (0xa209a345, verified in 8.5.63
    ///         via `cast keccak`). Used ONLY to deliver that exact
    ///         selector out of `spendFromStream` for the T2 branch
    ///         test — see the report for why a genuinely-cancelled
    ///         stream cannot reach the branch.
    error StreamIsCancelled();

    /// @notice Namespaced config slots (EIP-7201-style). The trap's
    ///         storage ALSO hosts the real registry's state (via
    ///         delegatecall), so the trap's own config must never use
    ///         a sequential slot: every slot below is a keccak of a
    ///         unique string and cannot collide with the registry
    ///         layout (slots 0..16 + mapping hashes).
    bytes32 public constant TRAP_ADMIN_SLOT = keccak256("phase8564.s3.trap.admin");
    bytes32 public constant TRAP_CONTROLLER_SLOT = keccak256("phase8564.s3.trap.controller");
    bytes32 public constant TRAP_STREAM_SLOT = keccak256("phase8564.s3.trap.stream");
    bytes32 public constant TRAP_MODE_SLOT = keccak256("phase8564.s3.trap.mode");

    uint8 public constant MODE_OFF = 0;
    uint8 public constant MODE_CANCEL = 1;
    uint8 public constant MODE_REVERT = 2;
    uint8 public constant MODE_BURN = 3;
    /// @notice MODE 4: revert with the exact `StreamIsCancelled`
    ///         selector from inside `spendFromStream`'s registry
    ///         read — the only executable trigger for T2's secondary
    ///         branch on the pinned controller (see report §3).
    uint8 public constant MODE_REVERT_CANCELLED = 4;

    bytes4 internal constant GET_POLICY_PAYMASTER_SELECTOR = bytes4(keccak256("getPolicyPaymaster(bytes32)"));

    /// @notice The real registry implementation. IMMUTABLE (embedded
    ///         in the runtime code): the trap is etched at REG0, so
    ///         its config must travel with the code, and an immutable
    ///         read costs ~3 gas versus a cold SLOAD (2,100) on every
    ///         forwarded call — the lib's postOp gas caps were
    ///         calibrated for direct registry calls with ~4.5k of
    ///         slack, so every gas unit of proxy overhead matters.
    address public immutable impl;

    constructor(address impl_) {
        impl = impl_;
    }

    function _slot(bytes32 s) internal view returns (bytes32 v) {
        assembly {
            v := sload(s)
        }
    }

    function _setSlot(bytes32 s, bytes32 v) internal {
        assembly {
            sstore(s, v)
        }
    }

    function _onlyAdmin() internal view {
        require(
            msg.sender == address(uint160(uint256(_slot(TRAP_ADMIN_SLOT)))),
            "trap: not admin"
        );
    }

    function _controller() internal view returns (address a) {
        a = address(uint160(uint256(_slot(TRAP_CONTROLLER_SLOT))));
    }

    function trapSetController(address controller) external {
        _onlyAdmin();
        _setSlot(TRAP_CONTROLLER_SLOT, bytes32(uint256(uint160(controller))));
    }

    function trapSetStreamId(bytes32 streamId) external {
        _onlyAdmin();
        _setSlot(TRAP_STREAM_SLOT, streamId);
    }

    function trapSetMode(uint8 mode) external {
        _onlyAdmin();
        _setSlot(TRAP_MODE_SLOT, bytes32(uint256(mode)));
    }

    /// @notice Accept the controller's pending ownership (the trap
    ///         must own the controller so it can cancel the stream
    ///         from inside `getPolicyPaymaster`).
    function trapAcceptControllerOwnership() external {
        _onlyAdmin();
        GasStreamController(_controller()).acceptOwnership();
    }

    /// @notice Intercepted registry read. The paymaster value is
    ///         read from the REAL registry code (delegatecall, state
    ///         in this trap's storage) FIRST, then — only when the
    ///         caller is the controller itself, i.e. inside
    ///         `spendFromStream`'s `onlyPolicyPaymaster` modifier —
    ///         the armed trap fires. Every other caller (paymaster
    ///         validation, defender, test) gets the plain passthrough.
    function getPolicyPaymaster(bytes32 policyId) external returns (address pm) {
        (bool ok, bytes memory ret) =
            impl.delegatecall(abi.encodeWithSelector(GET_POLICY_PAYMASTER_SELECTOR, policyId));
        if (ok && ret.length >= 32) pm = abi.decode(ret, (address));
        address controller = _controller();
        if (msg.sender == controller && controller != address(0)) {
            uint8 mode = uint8(uint256(_slot(TRAP_MODE_SLOT)));
            if (mode == MODE_CANCEL) {
                GasStreamController(controller).cancelStream(_slot(TRAP_STREAM_SLOT));
            } else if (mode == MODE_REVERT) {
                revert TrapRegistryBoom();
            } else if (mode == MODE_REVERT_CANCELLED) {
                revert StreamIsCancelled();
            } else if (mode == MODE_BURN) {
                uint256 x = 1;
                while (true) {
                    x = uint256(keccak256(abi.encodePacked(x)));
                }
            }
        }
    }

    /// @notice Everything else is the real registry, verbatim:
    ///         delegatecall preserves msg.sender (so the paymaster's
    ///         `recordSpend` still sees the paymaster) and executes
    ///         the real code against this trap's storage.
    fallback() external payable {
        address implAddr = impl;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let result := delegatecall(gas(), implAddr, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch result
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}

/// @notice Phase 8.5.64 S3: T2/T5 execution against the PINNED
///         controller. Inherits the harness only for its driving
///         helpers (`buildUserOpForPaymaster`,
///         `validateAsEntryPointOnWithHash`, `postOpAsEntryPointOn`,
///         `defaultPolicy`); setUp is fully custom because the trap
///         must sit at the pinned registry address.
contract Phase8564S3T2T5Test is GasPassHarness {
    bytes32 internal constant PIN =
        0x18bd9082d3c5719eb5677f1be48dc3923d20be8d850f2213002e3d477bb1e0eb;
    /// @notice The registry address embedded in the pinned
    ///         controller bytecode (BI1 rig: forge's deterministic
    ///         test-contract address, CREATE nonce 1; reproduced by
    ///         the S3 probe, 2026-12-10).
    address payable internal constant REG0 = payable(0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f);
    uint256 internal constant COST = 0.00032 ether;

    bytes32 internal constant T_FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant T_PIN_FALLBACK =
        keccak256("StreamControllerPinMismatchFallbackToBase(bytes32,uint256)");
    bytes32 internal constant T_STREAM_CANCELLED = keccak256("StreamCancelled(bytes32,uint256)");
    bytes32 internal constant T_STREAM_SPENT = keccak256("StreamSpent(bytes32,uint256,uint256,uint256)");
    bytes32 internal constant T_SPEND_SETTLED =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");

    TrapRegistry internal trapCode;
    bytes32 internal pid;
    bytes32 internal sid;

    function setUp() public {
        vm.warp(1_700_000_000);
        // (1) Real registry implementation (CREATE2, so it never
        // occupies the trap's address) + trap code; etch the trap
        // at the pinned registry address REG0. The etched trap's
        // storage starts empty: grant this test contract the admin
        // slot (the real registry's constructor grant — its only
        // storage write — is replicated here by hand, see report).
        GasPassRegistry impl = new GasPassRegistry{salt: bytes32(uint256(0x8564))}();
        trapCode = new TrapRegistry(address(impl));
        vm.etch(REG0, address(trapCode).code);
        vm.store(REG0, trapCode.TRAP_ADMIN_SLOT(), bytes32(uint256(uint160(address(this)))));
        // Replicate the real registry constructor's ONLY storage
        // write (`_grantRole(DEFAULT_ADMIN_ROLE, deployer)`) in the
        // trap's storage, so admin-gated registry calls
        // (`setEntitlementToken`, `createPolicy`, ...) work through
        // the delegatecall proxy. AccessControl layout: `_roles`
        // mapping slot 0; RoleData.members is the struct's first
        // member, so the member slot is
        // keccak256(account, keccak256(role, 0)).
        bytes32 roleStructSlot = keccak256(abi.encode(bytes32(0), uint256(0)));
        bytes32 adminMemberSlot = keccak256(abi.encode(address(this), roleStructSlot));
        vm.store(REG0, adminMemberSlot, bytes32(uint256(1)));
        TrapRegistry trap = TrapRegistry(REG0);

        // (2) Harness pointers, all aimed at the trap / the real
        // controller deployed against it.
        entryPoint = new MockEntryPoint();
        registry = GasPassRegistry(REG0);
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        // PIN PROOF: setUp fails loud if this rig ever stops
        // reproducing the pinned codehash.
        bytes32 h;
        address streamAddr = address(stream);
        assembly {
            h := extcodehash(streamAddr)
        }
        assertEq(address(registry), REG0, "trap must sit at the pinned registry address");
        assertEq(h, PIN, "rig must reproduce the pinned controller codehash");
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            address(entryPoint), address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);

        // (3) Policy + live stream (0.1 ether accrued), mirroring
        // the S3 mock-unit wiring.
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(paymaster);
        pid = registry.createPolicy(p);
        assertEq(pid, defender.policyId(), "defender bound to wrong policy");
        registry.authorizeUser(pid, user, 0);
        registry.activatePolicy(pid);
        sid = stream.createStream(pid, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days);
        paymaster.setStream(pid, user, sid);
        stream.setSpender(address(paymaster), true);
        paymaster.setPolicyAllowed(pid, true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(sid);
        assertEq(stream.accruedQuota(sid), 0.1 ether, "fixture must accrue 0.1 ether");

        // (4) Trap wiring + controller ownership to the trap, so the
        // registry can cancel the stream from inside spendFromStream.
        trap.trapSetController(address(stream));
        trap.trapSetStreamId(sid);
        stream.transferOwnership(REG0);
        trap.trapAcceptControllerOwnership();
        assertEq(stream.owner(), REG0, "trap must own the controller");
    }

    function _countTopic(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }

    /// @dev Decode the (single) SpendSettled event in `logs` into
    ///      (streamPortion, basePortion). Topics: policyId, user,
    ///      userOpHash; data: mode, actualGasCost, streamPortion,
    ///      basePortion, postOpGasReserveCost.
    function _spendSettled(Vm.Log[] memory logs)
        internal
        pure
        returns (uint256 streamPortion, uint256 basePortion)
    {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == T_SPEND_SETTLED) {
                (, , streamPortion, basePortion,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                return (streamPortion, basePortion);
            }
        }
        revert("no SpendSettled event in logs");
    }

    /// @notice T2 — SECONDARY cancel branch (lib :1171-1174),
    ///         EXECUTED on the pinned controller. The stream is LIVE
    ///         at the `isStreamCancelled` read and reports accrued >
    ///         0, so `debitStream` proceeds to `spendFromStream`;
    ///         the registry — consulted by the spend's
    ///         `onlyPolicyPaymaster` check — reverts with the exact
    ///         `StreamIsCancelled` selector, so the secondary branch
    ///         catches it and falls back to base.
    ///         TRIGGER, STATED PLAINLY: the selector is delivered by
    ///         the registry, not by a cancelled stream — the stream
    ///         stays live throughout (asserted below: no
    ///         `StreamCancelled` event, `isStreamCancelled` false
    ///         after). A genuinely-cancelled stream cannot reach this
    ///         branch on the pinned controller (report §3: the
    ///         controller consults the registry via STATICCALL, and
    ///         no other interleaving state change exists between the
    ///         cancelled-read and the spend). What this test proves
    ///         is the branch itself on the pinned controller: exact
    ///         selector match → cancel-fallback event → return 0 →
    ///         base-only settlement, no drain.
    ///         Expected: postOp SUCCEEDS, one cancel-fallback event,
    ///         SpendSettled streamPortion 0 / basePortion ==
    ///         settledCost, stream spent 0, stream still live.
    function test_T2_secondaryCancelBranch_executesWithNoDrain() public {
        assertFalse(stream.isStreamCancelled(sid), "stream live before postOp");
        assertEq(stream.getStream(sid).spent, 0, "stream unspent before postOp");
        PackedUserOperation memory op = buildUserOpForPaymaster(address(paymaster), user, pid);
        bytes32 h = keccak256("t2-cancel");
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(paymaster, op, 0, h);
        // Arm AFTER validation: the trap fires only on the
        // controller-originated registry read inside spendFromStream.
        // PRIMER (rig artifact, report §4): the trap proxy adds
        // ~5k gas per registry call, but the lib's recordSpend cap
        // (196,000) was calibrated for direct calls with only ~4.5k
        // of slack, so a first-ever (cold-slot) recordSpend OOGs
        // through the proxy and the best-effort recording is
        // skipped. Warm the registry's and defender's spend slots
        // once, directly as the paymaster, with 1 wei — then the T2
        // op's recording is all warm writes and fits. S3M5 (direct
        // registry) proves the recording itself works.
        vm.prank(address(paymaster));
        registry.recordSpend(pid, user, 1);
        vm.prank(address(paymaster));
        defender.recordSpend(pid, user, 1);
        TrapRegistry(REG0).trapSetMode(trapCode.MODE_REVERT_CANCELLED());
        vm.recordLogs();
        postOpAsEntryPointOn(paymaster, PostOpMode.opSucceeded, ctx, COST);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(_countTopic(logs, T_FALLBACK_CANCELLED), 1, "T2: one secondary cancel fallback event");
        assertEq(_countTopic(logs, T_PIN_FALLBACK), 0, "T2: pin check passed, no pin fallback");
        assertEq(_countTopic(logs, T_STREAM_CANCELLED), 0, "T2: no real cancellation happened (selector trigger)");
        assertEq(_countTopic(logs, T_STREAM_SPENT), 0, "T2: no StreamSpent event");
        assertEq(stream.getStream(sid).spent, 0, "T2: stream spent stays 0");
        (uint256 streamPortion, uint256 basePortion) = _spendSettled(logs);
        assertEq(streamPortion, 0, "T2: SpendSettled streamPortion 0");
        assertEq(basePortion, COST + 650_000 gwei, "T2: SpendSettled basePortion == settledCost");
        assertEq(registry.getUserSpent(pid, user), 1 + COST + 650_000 gwei, "T2: base absorbed the full settled cost (plus the 1-wei primer)");
        assertTrue(paymaster.settled(h), "T2: settled mark set");
        assertFalse(stream.isStreamCancelled(sid), "T2: stream still live after postOp (selector trigger, not a cancel)");
        assertEq(stream.accruedQuota(sid), 0.1 ether, "T2: accrued quota untouched");
    }

    /// @notice T2 BLOCKER, locked in as a test: the honest
    ///         construction — cancelling the stream mid-spend via
    ///         the registry — is IMPOSSIBLE on the pinned
    ///         controller. The controller consults the registry via
    ///         STATICCALL (Solidity compiles the `view` interface
    ///         call as a staticcall), so the registry's
    ///         `cancelStream` reverts `StateChangeDuringStaticCall`,
    ///         `spendFromStream` fails with a reason matching no
    ///         selector, and postOp reverts the exact
    ///         `StreamDebitFailed`. The stream is NOT cancelled
    ///         afterwards: the cancel never landed. This is the
    ///         exact blocker for the genuinely-cancelled-stream
    ///         reading of T2 (report §3).
    function test_T2_cancelViaRegistry_blockedByStaticCall() public {
        PackedUserOperation memory op = buildUserOpForPaymaster(address(paymaster), user, pid);
        bytes32 h = keccak256("t2-blocker");
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(paymaster, op, 0, h);
        TrapRegistry(REG0).trapSetMode(trapCode.MODE_CANCEL());
        vm.prank(address(entryPoint));
        (bool ok, bytes memory ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, COST, 1 gwei))
        );
        assertFalse(ok, "T2-blocker: postOp must revert (cancel cannot land inside a staticcall)");
        assertEq(
            ret,
            abi.encodeWithSelector(
                GasPassPaymaster.StreamDebitFailed.selector, sid, COST + 650_000 gwei
            ),
            "T2-blocker: revert is exactly StreamDebitFailed(streamId, settledCost)"
        );
        assertFalse(stream.isStreamCancelled(sid), "T2-blocker: stream NOT cancelled (cancel never landed)");
        assertEq(stream.getStream(sid).spent, 0, "T2-blocker: stream spent stays 0");
        assertEq(registry.getUserSpent(pid, user), 0, "T2-blocker: nothing recorded (revert rolls back)");
        assertFalse(paymaster.settled(h), "T2-blocker: settled mark not set (rolls back with the revert)");
    }

    /// @notice T5a — shared-`if` fallthrough (lib :1190) via an
    ///         UNRECOGNIZED revert. The registry reverts with a
    ///         custom error whose selector matches none of the three
    ///         recognized fallbacks, so `spendFromStream` fails
    ///         unrecognized and `debitStream` reverts the exact
    ///         `StreamDebitFailed(streamId, streamPortion)`.
    ///         Expected: postOp REVERTS with that selector, stream
    ///         spent 0, nothing recorded, settled mark unset (the
    ///         fail-closed outcome, not a funding channel).
    function test_T5a_unrecognizedRevert_executesStreamDebitFailed() public {
        PackedUserOperation memory op = buildUserOpForPaymaster(address(paymaster), user, pid);
        bytes32 h = keccak256("t5a-revert");
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(paymaster, op, 0, h);
        TrapRegistry(REG0).trapSetMode(trapCode.MODE_REVERT());
        vm.prank(address(entryPoint));
        (bool ok, bytes memory ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, COST, 1 gwei))
        );
        assertFalse(ok, "T5a: postOp must revert");
        assertEq(
            ret,
            abi.encodeWithSelector(
                GasPassPaymaster.StreamDebitFailed.selector, sid, COST + 650_000 gwei
            ),
            "T5a: revert is exactly StreamDebitFailed(streamId, settledCost)"
        );
        assertEq(stream.getStream(sid).spent, 0, "T5a: stream spent stays 0 (no drain)");
        assertEq(registry.getUserSpent(pid, user), 0, "T5a: nothing recorded (revert rolls back)");
        assertFalse(paymaster.settled(h), "T5a: settled mark not set (rolls back with the revert)");
    }

    /// @notice T5b — shared-`if` fallthrough (lib :1190) via
    ///         out-of-gas, the S3M1 shape on the PINNED controller.
    ///         The registry burns the 48k spend stipend, so
    ///         `spendFromStream` fails with EMPTY returndata, which
    ///         matches no selector and falls through to the exact
    ///         `StreamDebitFailed` revert. Same expectations as T5a.
    function test_T5b_gasBurn_executesStreamDebitFailed() public {
        PackedUserOperation memory op = buildUserOpForPaymaster(address(paymaster), user, pid);
        bytes32 h = keccak256("t5b-burn");
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(paymaster, op, 0, h);
        TrapRegistry(REG0).trapSetMode(trapCode.MODE_BURN());
        vm.prank(address(entryPoint));
        (bool ok, bytes memory ret) = address(paymaster).call(
            abi.encodeCall(paymaster.postOp, (PostOpMode.opSucceeded, ctx, COST, 1 gwei))
        );
        assertFalse(ok, "T5b: postOp must revert");
        assertEq(
            ret,
            abi.encodeWithSelector(
                GasPassPaymaster.StreamDebitFailed.selector, sid, COST + 650_000 gwei
            ),
            "T5b: revert is exactly StreamDebitFailed(streamId, settledCost)"
        );
        assertEq(stream.getStream(sid).spent, 0, "T5b: stream spent stays 0 (no drain)");
        assertEq(registry.getUserSpent(pid, user), 0, "T5b: nothing recorded (revert rolls back)");
        assertFalse(paymaster.settled(h), "T5b: settled mark not set (rolls back with the revert)");
    }
}
