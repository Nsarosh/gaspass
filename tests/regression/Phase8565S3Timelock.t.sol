// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {DeployTimelock} from "../../scripts/DeployTimelock.s.sol";

/// @title MockMultisig — 2-of-3 approval multisig double (TEST ONLY)
/// @notice Simulates the owner-created deployer multisig (Step 1 of the
///         8.5.46 design) on Anvil. It is NOT a production multisig and NOT
///         a Safe: it exists only so the timelock's 2-of-3 wiring can be
///         proven end-to-end. The real multisig is an owner act, created
///         with the wallet software of their choice; its address is supplied
///         to the deploy script via TIMELOCK_PROPOSER.
contract MockMultisig {
    address[3] public signers;
    uint256 public constant THRESHOLD = 2;
    TimelockController public timelock;

    mapping(bytes32 => uint256) public approvalCount;
    mapping(bytes32 => mapping(address => bool)) public hasApproved;
    mapping(bytes32 => bool) public scheduled;

    error NotSigner(address caller);
    error AlreadyApproved(address signer, bytes32 opId);
    error AlreadyScheduled(bytes32 opId);
    error NotScheduled(bytes32 opId);

    constructor(address[3] memory signers_, address timelock_) {
        signers = signers_;
        timelock = TimelockController(payable(timelock_));
    }

    /// @notice One-time timelock pointer (test wiring only): deploy the
    ///         multisig first, deploy the timelock with the multisig as
    ///         proposer, then point the multisig at the timelock. This
    ///         resolves the create-address circle without prediction.
    function setTimelock(address timelock_) external {
        require(address(timelock) == address(0), "timelock already set");
        timelock = TimelockController(payable(timelock_));
    }

    function isSigner(address a) public view returns (bool) {
        return a == signers[0] || a == signers[1] || a == signers[2];
    }

    /// @notice First signer proposes: records their approval; schedules the
    ///         operation on the timelock only when the threshold is reached.
    function propose(
        address target,
        uint256 value,
        bytes calldata data,
        bytes32 predecessor,
        bytes32 salt,
        uint256 delay
    ) external returns (bytes32 opId) {
        if (!isSigner(msg.sender)) revert NotSigner(msg.sender);
        opId = timelock.hashOperation(target, value, data, predecessor, salt);
        _approve(opId, msg.sender);
        _maybeSchedule(opId, target, value, data, predecessor, salt, delay);
    }

    /// @notice A further signer approves; schedules once 2-of-3 is reached.
    function approve(
        bytes32 opId,
        address target,
        uint256 value,
        bytes calldata data,
        bytes32 predecessor,
        bytes32 salt,
        uint256 delay
    ) external {
        if (!isSigner(msg.sender)) revert NotSigner(msg.sender);
        if (scheduled[opId]) revert AlreadyScheduled(opId);
        _approve(opId, msg.sender);
        _maybeSchedule(opId, target, value, data, predecessor, salt, delay);
    }

    function _approve(bytes32 opId, address signer) internal {
        if (hasApproved[opId][signer]) revert AlreadyApproved(signer, opId);
        hasApproved[opId][signer] = true;
        approvalCount[opId] += 1;
    }

    function _maybeSchedule(
        bytes32 opId,
        address target,
        uint256 value,
        bytes calldata data,
        bytes32 predecessor,
        bytes32 salt,
        uint256 delay
    ) internal {
        if (approvalCount[opId] >= THRESHOLD && !scheduled[opId]) {
            timelock.schedule(target, value, data, predecessor, salt, delay);
            scheduled[opId] = true;
        }
    }

    /// @notice Execute a ready operation (executor role is open: anyone may
    ///         execute after the delay; the mock is just a caller).
    function execute(
        address target,
        uint256 value,
        bytes calldata data,
        bytes32 predecessor,
        bytes32 salt
    ) external {
        timelock.execute(target, value, data, predecessor, salt);
    }

    /// @notice Cancel a pending operation (mock holds CANCELLER_ROLE as the
    ///         proposer address; a signer must authorize the cancellation).
    function cancel(bytes32 opId) external {
        if (!isSigner(msg.sender)) revert NotSigner(msg.sender);
        timelock.cancel(opId);
    }
}

/// @title TimelockOwnedTarget — Ownable stand-in for a per-policy unit (TEST ONLY)
/// @notice Proves Step 4 wiring: a unit whose owner() is the timelock can
///         only change state through a timelocked operation.
contract TimelockOwnedTarget is Ownable {
    uint256 public value;

    constructor(address owner_) Ownable(owner_) {}

    function setValue(uint256 v) external onlyOwner {
        value = v;
    }
}

/// @title Phase8565S3Timelock — timelock deployment + 2-of-3 wiring tests
/// @notice Phase 8.5.65, Sergeant 3. Proves each step of the 8.5.46 7-step
///         timelock design on Anvil against the real OpenZeppelin v5.7.0
///         TimelockController (vendored lib — no minimal re-implementation
///         was needed). Production contracts are untouched: every new
///         contract here is a test double. Step 1 (multisig creation) is an
///         owner act; the MockMultisig simulates it 2-of-3 on Anvil only.
contract Phase8565S3TimelockTest is Test {
    DeployTimelock internal script;
    TimelockController internal timelock;
    MockMultisig internal multisig;
    TimelockOwnedTarget internal target;

    address internal signerA = makeAddr("signerA");
    address internal signerB = makeAddr("signerB");
    address internal signerC = makeAddr("signerC");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant MIN_DELAY = 86400;

    bytes32 internal constant PROPOSER_ROLE = keccak256("PROPOSER_ROLE");
    bytes32 internal constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 internal constant CANCELLER_ROLE = keccak256("CANCELLER_ROLE");
    bytes32 internal constant DEFAULT_ADMIN_ROLE = 0x00;

    function setUp() public {
        script = new DeployTimelock();
        // Deploy order resolves the proposer/timelock circle: the multisig
        // is deployed first (timelock unset), the timelock is deployed with
        // the multisig as proposer, then the multisig is pointed at it.
        multisig = new MockMultisig([signerA, signerB, signerC], address(0));
        DeployTimelock.TimelockConfig memory cfg = _cfg(address(multisig));
        timelock = script.deployTimelock(cfg);
        multisig.setTimelock(address(timelock));
        target = new TimelockOwnedTarget(address(this));
        target.transferOwnership(address(timelock));
    }

    function _cfg(address proposer) internal pure returns (DeployTimelock.TimelockConfig memory) {
        return DeployTimelock.TimelockConfig({
            minDelay: MIN_DELAY,
            proposer: proposer,
            executor: address(0),
            admin: address(0),
            allowNonstandardDelay: false
        });
    }

    function _setValueCall(uint256 v) internal pure returns (bytes memory) {
        return abi.encodeCall(TimelockOwnedTarget.setValue, (v));
    }

    function _scheduleViaMultisig(uint256 v, bytes32 salt)
        internal
        returns (bytes32 opId)
    {
        bytes memory data = _setValueCall(v);
        vm.prank(signerA);
        opId = multisig.propose(address(target), 0, data, bytes32(0), salt, MIN_DELAY);
        vm.prank(signerB);
        multisig.approve(opId, address(target), 0, data, bytes32(0), salt, MIN_DELAY);
    }

    // ─── Step 0 — config validation ─────────────────────────────────────────

    function test_Step0_ValidateAdoptedConfigPasses() public view {
        script.validateConfig(_cfg(address(multisig)));
    }

    function test_Step0_NonAdoptedDelayReverts() public {
        DeployTimelock.TimelockConfig memory cfg = _cfg(address(multisig));
        cfg.minDelay = 3600;
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.MinDelayNotAdopted.selector, 3600, MIN_DELAY)
        );
        script.validateConfig(cfg);
        cfg.allowNonstandardDelay = true;
        script.validateConfig(cfg); // explicit override passes
    }

    function test_Step0_ZeroProposerReverts() public {
        vm.expectRevert(DeployTimelock.ZeroProposer.selector);
        script.validateConfig(_cfg(address(0)));
    }

    /// @notice Phase 8.5.66 (S2, B-03): a nonzero admin is rejected at
    ///         config validation — there is no ack escape hatch any more.
    ///         The old TIMELOCK_ADMIN_NONZERO_ACK path was dead: the
    ///         deploy and the Step-3 read-back run in the same script
    ///         run, so no window existed for an out-of-band renounce
    ///         and the deploy always reverted AdminStillHeld at Step 3.
    ///         The only supported deploy-time admin is address(0).
    function test_Step0_NonzeroAdminRevertsNoAckEscape() public {
        DeployTimelock.TimelockConfig memory cfg = _cfg(address(multisig));
        cfg.admin = stranger;
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.NonzeroAdminNotSupported.selector, stranger)
        );
        script.validateConfig(cfg);
        // The deploy entry point enforces the same rule (deployTimelock
        // calls validateConfig): the nonzero-admin path can never
        // execute, and it fails at validation with a clear error
        // instead of at the Step-3 read-back.
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.NonzeroAdminNotSupported.selector, stranger)
        );
        script.deployTimelock(cfg);
    }

    // ─── Step 2 — deploy ────────────────────────────────────────────────────

    function test_Step2_DeployAdoptedParams() public view {
        assertEq(timelock.getMinDelay(), MIN_DELAY);
        assertTrue(timelock.hasRole(PROPOSER_ROLE, address(multisig)));
        assertTrue(timelock.hasRole(CANCELLER_ROLE, address(multisig)));
        assertTrue(timelock.hasRole(EXECUTOR_ROLE, address(0)));
        assertTrue(timelock.hasRole(DEFAULT_ADMIN_ROLE, address(timelock)));
        assertEq(address(timelock).code.length > 0, true);
    }

    function test_Step2_ProposerIsDeployerReverts() public {
        // The deployer (this test contract) passed as proposer: a single
        // key could propose, so deployment fails closed with a clear error
        // instead of a confusing role read-back mismatch.
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.ProposerIsDeployer.selector, address(this))
        );
        script.deployTimelock(_cfg(address(this)));
    }

    // ─── Step 3 — role read-back ────────────────────────────────────────────

    function test_Step3_RoleReadbackPasses() public view {
        assertTrue(script.verifyRoles(address(timelock), _cfg(address(multisig)), address(this)));
    }

    function test_Step3_RoleReadbackDetectsWrongProposer() public {
        DeployTimelock.TimelockConfig memory wrong = _cfg(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployTimelock.RoleReadbackMismatch.selector, "proposer", stranger, false
            )
        );
        script.verifyRoles(address(timelock), wrong, address(this));
    }

    function test_Step3_AdminIsSelfOnly() public view {
        // No external admin: the timelock administers itself, the deployer
        // and a stranger hold no admin role.
        assertTrue(timelock.hasRole(DEFAULT_ADMIN_ROLE, address(timelock)));
        assertFalse(timelock.hasRole(DEFAULT_ADMIN_ROLE, address(this)));
        assertFalse(timelock.hasRole(DEFAULT_ADMIN_ROLE, stranger));
        assertFalse(timelock.hasRole(DEFAULT_ADMIN_ROLE, address(multisig)));
    }

    // ─── Step 4 — ownership ─────────────────────────────────────────────────

    function test_Step4_TargetOwnedByTimelock() public view {
        assertEq(target.owner(), address(timelock));
        assertTrue(script.verifyOwnership(address(target), address(timelock)));
    }

    function test_Step4_WrongOwnerReverts() public {
        TimelockOwnedTarget other = new TimelockOwnedTarget(address(this));
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployTimelock.OwnershipMismatch.selector,
                address(other),
                address(this),
                address(timelock)
            )
        );
        script.verifyOwnership(address(other), address(timelock));
    }

    function test_Step4_NonOwnableTargetReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.TargetHasNoOwner.selector, address(timelock))
        );
        script.verifyOwnership(address(timelock), address(timelock));
    }

    // ─── Step 5 — renouncement read-back ────────────────────────────────────

    function test_Step5_DeployerHoldsNoRoles() public view {
        assertFalse(timelock.hasRole(PROPOSER_ROLE, address(this)));
        assertFalse(timelock.hasRole(CANCELLER_ROLE, address(this)));
        assertFalse(timelock.hasRole(EXECUTOR_ROLE, address(this)));
        assertFalse(timelock.hasRole(DEFAULT_ADMIN_ROLE, address(this)));
    }

    // ─── Step 6 — 2-of-3 propose / execute / cancel ────────────────────────

    function test_Step6_TwoOfThreeSchedules() public {
        bytes32 salt = bytes32(uint256(1));
        bytes memory data = _setValueCall(42);
        vm.prank(signerA);
        bytes32 opId = multisig.propose(address(target), 0, data, bytes32(0), salt, MIN_DELAY);
        // 1-of-3: recorded, NOT scheduled.
        assertEq(multisig.approvalCount(opId), 1);
        assertFalse(timelock.isOperation(opId));
        vm.prank(signerB);
        multisig.approve(opId, address(target), 0, data, bytes32(0), salt, MIN_DELAY);
        // 2-of-3: scheduled, waiting, ready exactly at now + 86400.
        assertEq(multisig.approvalCount(opId), 2);
        assertTrue(timelock.isOperationPending(opId));
        assertEq(uint256(timelock.getOperationState(opId)), 1); // Waiting
        assertEq(timelock.getTimestamp(opId), block.timestamp + MIN_DELAY);
    }

    function test_Step6_OneOfThreeCannotSchedule() public {
        bytes32 salt = bytes32(uint256(2));
        bytes memory data = _setValueCall(7);
        vm.prank(signerA);
        bytes32 opId = multisig.propose(address(target), 0, data, bytes32(0), salt, MIN_DELAY);
        assertEq(multisig.approvalCount(opId), 1);
        assertFalse(timelock.isOperation(opId));
        assertFalse(timelock.isOperationPending(opId));
        // A third signer approving the SAME op id a second time reverts.
        vm.prank(signerA);
        vm.expectRevert(
            abi.encodeWithSelector(MockMultisig.AlreadyApproved.selector, signerA, opId)
        );
        multisig.approve(opId, address(target), 0, data, bytes32(0), salt, MIN_DELAY);
    }

    function test_Step6_NonSignerCannotPropose() public {
        bytes memory data = _setValueCall(9);
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(MockMultisig.NotSigner.selector, stranger)
        );
        multisig.propose(address(target), 0, data, bytes32(0), bytes32(uint256(3)), MIN_DELAY);
    }

    function test_Step6_NonProposerCannotScheduleDirectly() public {
        bytes memory data = _setValueCall(11);
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, PROPOSER_ROLE
            )
        );
        timelock.schedule(address(target), 0, data, bytes32(0), bytes32(uint256(4)), MIN_DELAY);
    }

    function test_Step6_ScheduleBelowMinDelayReverts() public {
        bytes memory data = _setValueCall(13);
        bytes32 salt = bytes32(uint256(5));
        vm.prank(signerA);
        bytes32 opId = multisig.propose(address(target), 0, data, bytes32(0), salt, 3600);
        // Two approvals are needed to reach schedule(); the revert surfaces
        // on the second approval, inside timelock.schedule.
        vm.prank(signerB);
        vm.expectRevert(
            abi.encodeWithSelector(
                TimelockController.TimelockInsufficientDelay.selector, 3600, MIN_DELAY
            )
        );
        multisig.approve(opId, address(target), 0, data, bytes32(0), salt, 3600);
    }

    function test_Step6_EarlyExecuteReverts() public {
        bytes32 opId = _scheduleViaMultisig(42, bytes32(uint256(6)));
        bytes memory data = _setValueCall(42);
        vm.expectRevert(
            abi.encodeWithSelector(
                TimelockController.TimelockUnexpectedOperationState.selector,
                opId,
                bytes32(uint256(1) << 2) // Ready bitmap
            )
        );
        multisig.execute(address(target), 0, data, bytes32(0), bytes32(uint256(6)));
        assertEq(target.value(), 0);
    }

    function test_Step6_ExecuteAfterDelay() public {
        bytes32 opId = _scheduleViaMultisig(42, bytes32(uint256(7)));
        // One second early still reverts.
        vm.warp(block.timestamp + MIN_DELAY - 1);
        bytes memory data = _setValueCall(42);
        vm.expectRevert();
        multisig.execute(address(target), 0, data, bytes32(0), bytes32(uint256(7)));
        // At the delay, anyone may execute (executor is address(0)).
        vm.warp(block.timestamp + 1);
        assertTrue(timelock.isOperationReady(opId));
        multisig.execute(address(target), 0, data, bytes32(0), bytes32(uint256(7)));
        assertEq(target.value(), 42);
        assertTrue(timelock.isOperationDone(opId));
    }

    function test_Step6_CancelByProposer() public {
        bytes32 opId = _scheduleViaMultisig(42, bytes32(uint256(8)));
        assertTrue(timelock.isOperationPending(opId));
        vm.prank(signerC);
        multisig.cancel(opId);
        assertEq(uint256(timelock.getOperationState(opId)), 0); // Unset
        assertFalse(timelock.isOperation(opId));
    }

    function test_Step6_NonSignerCannotCancel() public {
        bytes32 opId = _scheduleViaMultisig(42, bytes32(uint256(9)));
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(MockMultisig.NotSigner.selector, stranger)
        );
        multisig.cancel(opId);
        assertTrue(timelock.isOperationPending(opId));
    }

    function test_Step6_ProofOperationExecutes() public {
        (
            address pTarget,
            uint256 pValue,
            bytes memory pData,
            bytes32 pPredecessor,
            bytes32 pSalt,
            bytes32 pOpId
        ) = script.proofOperation(address(timelock));
        assertEq(pTarget, address(timelock));
        assertEq(pValue, 0);
        assertEq(pPredecessor, bytes32(0));
        assertEq(pSalt, bytes32(0));
        assertEq(pOpId, timelock.hashOperation(pTarget, pValue, pData, pPredecessor, pSalt));
        // The proof op is updateDelay(86400) on the timelock itself.
        vm.prank(signerA);
        bytes32 scheduled = multisig.propose(pTarget, pValue, pData, pPredecessor, pSalt, MIN_DELAY);
        assertEq(scheduled, pOpId);
        vm.prank(signerB);
        multisig.approve(pOpId, pTarget, pValue, pData, pPredecessor, pSalt, MIN_DELAY);
        vm.warp(block.timestamp + MIN_DELAY);
        multisig.execute(pTarget, pValue, pData, pPredecessor, pSalt);
        assertTrue(timelock.isOperationDone(pOpId));
        assertEq(timelock.getMinDelay(), MIN_DELAY); // no-op value change
    }

    function test_Step6_ProofOperationUsesLiveDelay() public {
        // Phase 8.5.66 (S2, B-04): with a nonstandard delay the proof
        // op must encode the LIVE delay — the old code encoded
        // updateDelay(86400) unconditionally, which would have CHANGED
        // a 3600 s timelock's delay instead of proving a no-op.
        DeployTimelock.TimelockConfig memory cfg = _cfg(address(multisig));
        cfg.minDelay = 3600;
        cfg.allowNonstandardDelay = true;
        TimelockController tl3600 = script.deployTimelock(cfg);
        assertEq(tl3600.getMinDelay(), 3600);
        (address pTarget, uint256 pValue, bytes memory pData,,,) =
            script.proofOperation(address(tl3600));
        assertEq(pTarget, address(tl3600));
        assertEq(pValue, 0);
        bytes memory expected = abi.encodeCall(TimelockController.updateDelay, (uint256(3600)));
        assertEq(keccak256(pData), keccak256(expected));
        // The standard-delay proof op still encodes 86400 (a true
        // no-op there).
        (,, bytes memory pData86400,,,) = script.proofOperation(address(timelock));
        bytes memory expected86400 =
            abi.encodeCall(TimelockController.updateDelay, (uint256(86400)));
        assertEq(keccak256(pData86400), keccak256(expected86400));
    }

    // ─── Verify mode (Phase 8.5.66 S2, B-02) ─────────────────────────────

    function _setVerifyEnv(address tlAddr, address deployer, address admin) internal {
        vm.setEnv("TIMELOCK_MODE", "verify");
        vm.setEnv("TIMELOCK_PROPOSER", vm.toString(address(multisig)));
        vm.setEnv("TIMELOCK_ADDRESS", vm.toString(tlAddr));
        vm.setEnv("TIMELOCK_DEPLOYER", vm.toString(deployer));
        vm.setEnv("TIMELOCK_ADMIN", vm.toString(admin));
    }

    /// @notice B-02 positive: verify mode completes (VERIFY_DONE) for
    ///         the clean setUp timelock when the deployer is stated.
    function test_VerifyMode_CleanTimelockPasses() public {
        _setVerifyEnv(address(timelock), address(this), address(0));
        script.run();
    }

    /// @notice B-02: verify mode without TIMELOCK_DEPLOYER fails closed
    ///         instead of silently skipping the deployer-holds-no-role
    ///         check — that silent skip was the bug.
    /// @dev vm.setEnv leaks across tests in a run, so "unset" is
    ///      simulated with an empty value: envAddress cannot parse it
    ///      and the read fails exactly as a missing variable would.
    function test_VerifyMode_MissingDeployerReverts() public {
        vm.setEnv("TIMELOCK_MODE", "verify");
        vm.setEnv("TIMELOCK_PROPOSER", vm.toString(address(multisig)));
        vm.setEnv("TIMELOCK_ADDRESS", vm.toString(address(timelock)));
        vm.setEnv("TIMELOCK_DEPLOYER", "");
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.MissingConfig.selector, "TIMELOCK_DEPLOYER")
        );
        script.run();
    }

    /// @notice B-02 (S1 probe P2, now a regression test): a timelock
    ///         deployed out-of-band with a stranger holding
    ///         DEFAULT_ADMIN_ROLE must NOT pass verify. On the old code
    ///         _runVerify returned VERIFY_DONE for exactly this
    ///         timelock; now it reverts AdminStillHeld(stranger).
    function test_VerifyMode_StrangerAdminFails() public {
        address[] memory proposers = new address[](1);
        proposers[0] = address(multisig);
        address[] memory executors = new address[](1);
        executors[0] = address(0);
        TimelockController foreign =
            new TimelockController(MIN_DELAY, proposers, executors, stranger);
        assertTrue(foreign.hasRole(DEFAULT_ADMIN_ROLE, stranger));
        _setVerifyEnv(address(foreign), address(this), stranger);
        vm.expectRevert(
            abi.encodeWithSelector(DeployTimelock.AdminStillHeld.selector, stranger)
        );
        script.run();
    }

    /// @notice B-02: verify mode catches a deployer that still holds a
    ///         role (granted out-of-band after deploy). The old code
    ///         never checked the deployer in verify mode.
    function test_VerifyMode_DeployerHoldsRoleFails() public {
        // Out-of-band grant: the timelock itself (self-admin) grants
        // the deployer PROPOSER_ROLE.
        vm.prank(address(timelock));
        timelock.grantRole(PROPOSER_ROLE, address(this));
        assertTrue(timelock.hasRole(PROPOSER_ROLE, address(this)));
        _setVerifyEnv(address(timelock), address(this), address(0));
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployTimelock.RoleReadbackMismatch.selector,
                "deployer-proposer",
                address(this),
                true
            )
        );
        script.run();
    }

    // ─── Anvil-only gate ────────────────────────────────────────────────────

    function test_AnvilGate_RejectsAtlanticAndMainnet() public {
        DeployTimelock.TimelockConfig memory cfg = _cfg(address(multisig));
        vm.chainId(688689);
        vm.expectRevert(DeployTimelock.AtlanticRejected.selector);
        script.deployTimelock(cfg);
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(DeployTimelock.MainnetRejected.selector, 1));
        script.deployTimelock(cfg);
        vm.chainId(1672);
        vm.expectRevert(abi.encodeWithSelector(DeployTimelock.MainnetRejected.selector, 1672));
        script.deployTimelock(cfg);
        vm.chainId(31337);
        script.deployTimelock(cfg); // Anvil passes again
    }
}
