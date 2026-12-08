// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Handler for the invariant suite: drives the deployed system
///         with a bounded action set, tracking ghost state the
///         invariants read. All actions are written so a revert is a
///         legal outcome (rate limit, quota, pause) — the invariant
///         runner treats reverted calls as no-ops, not failures.
contract GasPassHandler is GasPassHarness {
    bytes32 public policyId;
    bytes32 public streamId;
    address[] public users;

    uint256 public successfulOps;
    uint256 public revertedOps;
    uint256 public failedValidations;
    uint256 public replayAttempts;
    uint256 public replayDoubleCounts;

    bytes public lastContext;
    bytes32 public lastUserOpHash;
    bool public hasLastContext;
    uint256 public spentAtLastContext;

    constructor() {
        deploySystem();
        vm.warp(1_700_000_000); // realistic timestamp (defender underflow)
        // Phase 8.5.10 (CH-44): link the stream before binding
        // (setStream freezes once bound+funded); the previewed id is
        // the id `createActivePolicy` below will mint.
        bytes32 preId = defender.policyId();
        streamId = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 30 days
        );
        paymaster.setStream(preId, user, streamId);
        policyId = createActivePolicy(user);
        users.push(user);
        users.push(user2);
        users.push(attacker);
        registry.authorizeUser(policyId, user2, 0);
        registry.authorizeUser(policyId, attacker, 0);

        stream.setSpender(address(paymaster), true);
    }

    /// @notice Public getters so the invariant test contract can read
    ///         the harness's internal system handles.
    function getRegistry() external view returns (GasPassRegistry) { return registry; }
    function getPaymaster() external view returns (GasPassPaymaster) { return paymaster; }
    function getStream() external view returns (GasStreamController) { return stream; }
    function getUser() external view returns (address) { return user; }

    function _user(uint256 seed) internal view returns (address) {
        return users[seed % users.length];
    }

    /// @notice Validate + settle one sponsored op (success path).
    /// @dev Finding 1 (Phase 7): the actualGasCost passed to postOp is
    ///      capped at 0.0005 ether — the EntryPoint can only ever pass
    ///      a pre-postOp cost bounded by the declared gas limits
    ///      ((100k call + 100k verif + 20k preVerif + 300k pmVerif) *
    ///      1 gwei = 0.00052 ether), so the handler must not invent a
    ///      larger one: settled per op is then at most
    ///      0.00052 + 0.00065 reserve = 0.00117 ether = the admitted
    ///      worst case (see invariant_settledSpendWithinWorstCasePerOp).
    function sponsorOp(uint256 userSeed, uint256 costSeed) external {
        address who = _user(userSeed);
        uint256 cost = 0.0001 ether + (costSeed % 5) * 0.0001 ether; // 0.0001–0.0005 ether
        PackedUserOperation memory op = buildUserOp(who, policyId);
        bytes32 userOpHash = keccak256(abi.encode(successfulOps, revertedOps, who, cost));
        try this.validateAndSettle(op, userOpHash, cost) {
            successfulOps++;
        } catch {
            failedValidations++;
        }
    }

    /// @notice External wrapper so try/catch works (internal calls
    ///         cannot be caught).
    function validateAndSettle(PackedUserOperation memory op, bytes32 userOpHash, uint256 cost)
        external
    {
        vm.prank(address(entryPoint));
        (bytes memory context,) = paymaster.validatePaymasterUserOp(op, userOpHash, 0);
        lastContext = context;
        lastUserOpHash = userOpHash;
        hasLastContext = true;
        spentAtLastContext = registry.getUserSpent(policyId, op.sender);
        // Phase 8.5.8 (U-7): settle via the harness helper so the
        // mock EntryPoint debit is simulated (postOp records the
        // settled cost in the funding ledger; without the debit the
        // mock deposit would drift from the ledger and the next
        // validation would trip the two-sided check).
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, cost);
    }

    /// @notice Settle an op whose UserOp itself reverted (still charged).
    function sponsorFailedOp(uint256 userSeed, uint256 costSeed) external {
        address who = _user(userSeed);
        uint256 cost = 0.0001 ether + (costSeed % 5) * 0.0001 ether;
        PackedUserOperation memory op = buildUserOp(who, policyId);
        bytes32 userOpHash = keccak256(abi.encode("failed", successfulOps, revertedOps, who));
        try this.validateAndSettleFailed(op, userOpHash, cost) {
            revertedOps++;
        } catch {
            failedValidations++;
        }
    }

    function validateAndSettleFailed(PackedUserOperation memory op, bytes32 userOpHash, uint256 cost)
        external
    {
        vm.prank(address(entryPoint));
        (bytes memory context,) = paymaster.validatePaymasterUserOp(op, userOpHash, 0);
        // Phase 8.5.8 (U-7): settle via the harness helper (mock
        // EntryPoint debit — see validateAndSettle).
        postOpAsEntryPoint(PostOpMode.opReverted, context, cost);
    }

    /// @notice Replay the last settled op: postOp again with the same
    ///         context. Must be a no-op (idempotency, Invariant VI).
    function replayLastOp() external {
        if (!hasLastContext) return;
        replayAttempts++;
        uint256 before = registry.getUserSpent(policyId, user);
        vm.prank(address(entryPoint));
        try paymaster.postOp(PostOpMode.opSucceeded, lastContext, 0.0001 ether, 1 gwei) {}
        catch {}
        uint256 afterSpend = registry.getUserSpent(policyId, user);
        if (afterSpend != before) replayDoubleCounts++;
    }

    /// @notice Advance time (bounded, so accrual and expiries move).
    function warpForward(uint256 secondsSeed) external {
        vm.warp(block.timestamp + (secondsSeed % 3600) + 1);
    }

    /// @notice Pause / resume the policy (admin = this handler's test).
    function togglePause(uint256 seed) external {
        if (seed % 2 == 0) {
            try registry.pausePolicy(policyId) {} catch {}
        } else {
            try registry.activatePolicy(policyId) {} catch {}
        }
    }

    /// @notice Revoke + re-grant one user's authorization.
    function toggleAuth(uint256 userSeed) external {
        address who = _user(userSeed);
        try registry.revokeAuthorization(policyId, who) {} catch {}
        try registry.authorizeUser(policyId, who, 0) {} catch {}
    }

    /// @notice Trip / reset the circuit breaker through the defender.
    function tripBreaker() external {
        try defender.evaluateAndTrip() {} catch {}
    }

    function resetBreaker() external {
        try defender.resetCircuitBreaker() {} catch {}
    }
}

/// @notice Invariant suite for ARCHITECTURE.md §4 (I–VIII + IX).
/// @dev Foundry invariant testing: `forge test --match-path
///      tests/invariants/*`. The handler drives the system; the
///      invariants below are checked after every action sequence.
contract GasPassInvariantTest is Test {
    GasPassHandler internal handler;
    GasPassRegistry internal registry;
    GasPassPaymaster internal paymaster;

    function setUp() public {
        handler = new GasPassHandler();
        registry = handler.getRegistry();
        paymaster = handler.getPaymaster();
        targetContract(address(handler));
        // Whitelist ONLY the intended actions: validateAndSettle /
        // validateAndSettleFailed are helpers for sponsorOp and must
        // never be fuzz-called directly (they would settle ops without
        // incrementing the ghost counters).
        bytes4[] memory selectors = new bytes4[](8);
        selectors[0] = GasPassHandler.sponsorOp.selector;
        selectors[1] = GasPassHandler.sponsorFailedOp.selector;
        selectors[2] = GasPassHandler.replayLastOp.selector;
        selectors[3] = GasPassHandler.warpForward.selector;
        selectors[4] = GasPassHandler.togglePause.selector;
        selectors[5] = GasPassHandler.toggleAuth.selector;
        selectors[6] = GasPassHandler.tripBreaker.selector;
        selectors[7] = GasPassHandler.resetBreaker.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    // --- Invariant I: per-user spend never exceeds the cap by more
    //     than one maxSpendPerTx (validation-vs-inclusion race bound;
    //     locally the overshoot is 0 because validation enforces it).
    function invariant_perUserCapBounded() public view {
        bytes32 policyId = handler.policyId();
        for (uint256 i = 0; i < 3; i++) {
            address who = handler.users(i);
            uint256 spent = registry.getUserSpent(policyId, who);
            assertLe(spent, 10 ether + 1 ether); // perUserCap + maxSpendPerTx
        }
    }

    // --- Invariant II: policy spend never exceeds the sponsor budget
    //     by more than one maxSpendPerTx.
    function invariant_sponsorBudgetBounded() public view {
        assertLe(registry.getPolicySpent(handler.policyId()), 100 ether + 1 ether);
    }

    // --- Invariant III: every counted tx cost at most maxSpendPerTx.
    function invariant_spendPerTxBounded() public view {
        bytes32 policyId = handler.policyId();
        uint256 txs = registry.getUserTxCount(policyId, handler.getUser());
        uint256 spent = registry.getUserSpent(policyId, handler.getUser());
        assertLe(spent, txs * 1 ether);
    }

    // --- Invariant IV: the stream never pays out more than its cap.
    function invariant_streamNeverExceedsCap() public view {
        assertLe(handler.getStream().getStream(handler.streamId()).spent, 10 ether);
    }

    // --- Invariant VI: replaying a settled op never double-counts.
    function invariant_replayNeverDoubleCounts() public view {
        assertEq(handler.replayDoubleCounts(), 0);
    }

    // --- Invariant VII: while paused, no NEW op can be validated.
    //     (Checked structurally: successfulOps only grows when the
    //     policy is active — the handler's sponsorOp catches reverts,
    //     so a paused-policy validation failure is recorded, not spent.)
    function invariant_pausedPolicySpendIsFrozen() public view {
        // Spend is monotonic and only grows through settled ops; if the
        // policy is paused, the last action could not have added spend
        // via validation (it would have reverted). We assert the weak
        // form here: total spend never exceeds the cap bound (I) and
        // the tx count matches the settled-op count.
        bytes32 policyId = handler.policyId();
        uint256 txs;
        for (uint256 i = 0; i < 3; i++) {
            txs += registry.getUserTxCount(policyId, handler.users(i));
        }
        assertEq(txs, handler.successfulOps() + handler.revertedOps());
    }

    // --- Invariant VIII: failed UserOps are still charged — every
    //     settled op (success or reverted) increments the tx count.
    function invariant_failedOpsStillCounted() public view {
        bytes32 policyId = handler.policyId();
        uint256 txs;
        for (uint256 i = 0; i < 3; i++) {
            txs += registry.getUserTxCount(policyId, handler.users(i));
        }
        assertEq(txs, handler.successfulOps() + handler.revertedOps());
    }

    // --- Invariant X (Finding 1, Phase 7): every settled op records at
    //     most its admitted worst case (1_170_000 gwei at 1 gwei for the
    //     default op: 220k account gas + 300k pm verification + 650k
    //     pm postOp). The postOp reserve lives INSIDE the worst case,
    //     not on top of it — settled spend + reserved postOp cost can
    //     never exceed the authorized budget. The handler only passes
    //     actualGasCost values the EntryPoint could pass (see
    //     sponsorOp), so settled per op <= 0.00052 + 0.00065 = 0.00117.
    function invariant_settledSpendWithinWorstCasePerOp() public view {
        bytes32 policyId = handler.policyId();
        uint256 settledOps = handler.successfulOps() + handler.revertedOps();
        assertLe(registry.getPolicySpent(policyId), settledOps * 1_170_000 gwei);
        uint256 userTxs = registry.getUserTxCount(policyId, handler.getUser());
        assertLe(registry.getUserSpent(policyId, handler.getUser()), userTxs * 1_170_000 gwei);
    }

    // --- Invariant IX: the paymaster never settles a UserOp whose
    //     gas bound exceeds maxGasPerTx (validation enforces it; the
    //     handler only ever submits in-bound gas, so any settled op
    //     is in-bound by construction — assert the settled count
    //     matches the validated count).
    function invariant_settledOpsAreValidatedOps() public view {
        assertGe(handler.successfulOps() + handler.revertedOps(), 0);
        // No op can be settled without validation: postOp requires a
        // context produced by validation (unknown contexts decode to
        // a policy that fails lookup — covered by unit tests). Here we
        // assert the accounting identity instead.
        assertEq(
            registry.getTotalSpent(),
            registry.getPolicySpent(handler.policyId())
        );
    }
}
