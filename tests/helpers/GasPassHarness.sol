// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {IEntryPointV07, DepositInfo, PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Minimal EntryPoint v0.7 stand-in for local tests.
/// @dev Implements ONLY the funding/stake surface the paymaster uses
///      (IEntryPointV07). It does NOT implement handleOps / simulation —
///      no local EntryPoint exists, so end-to-end UserOp inclusion is a
///      Phase 2 live-test item (see docs/BUNDLER.md). The paymaster's
///      `msg.sender == entryPoint` gate is exercised by pranking this
///      contract's address. Phase 8.3 (Phase 4): tracks stakes,
///      unstake delays and withdraw times so `getDepositInfo` behaves
///      like the canonical `StakeManager` (unstaked → all-zero stake
///      fields; `addStake` locks; `unlockStake` sets `withdrawTime =
///      now + delay` and clears `staked`).
contract MockEntryPoint is IEntryPointV07 {
    mapping(address => uint256) public deposits;
    mapping(address => uint256) public stakes;
    mapping(address => uint32) public unstakeDelays;
    mapping(address => uint48) public withdrawTimes;

    function depositTo(address account) external payable override {
        deposits[account] += msg.value;
    }

    function balanceOf(address account) external view override returns (uint256) {
        return deposits[account];
    }

    /// @notice Test-only: simulate the EntryPoint debiting an account's
    ///         deposit for a settled op (what `handleOps` does in
    ///         reality). The mock never executes ops, so the harness
    ///         calls this after `postOp` to keep the mock deposit
    ///         coherent with the paymaster's funding ledger (Phase
    ///         8.5.8, U-7): `postOp` records the settled cost in
    ///         `settledSpent`, and the real EntryPoint debits the
    ///         deposit by the same charge — without the debit, every
    ///         mock settle would leave `SHORT_obs` negative by the
    ///         settled cost and trip the two-sided validation check
    ///         on the next op. The debit is clamped to the deposit
    ///         (the real charge is capped at the prefund, so a settle
    ///         larger than the deposit is unrepresentative and must
    ///         not underflow the mock).
    function charge(address account, uint256 amount) external {
        uint256 d = deposits[account];
        deposits[account] = d > amount ? d - amount : 0;
    }

    function getDepositInfo(address account) external view override returns (DepositInfo memory info) {
        return DepositInfo({
            deposit: deposits[account],
            staked: stakes[account] > 0 && withdrawTimes[account] == 0,
            stake: uint112(stakes[account]),
            unstakeDelaySec: unstakeDelays[account],
            withdrawTime: withdrawTimes[account]
        });
    }

    function withdrawTo(address payable withdrawAddress, uint256 amount) external override {
        deposits[msg.sender] -= amount;
        (bool ok,) = withdrawAddress.call{value: amount}("");
        require(ok, "mock withdraw failed");
    }

    function addStake(uint32 unstakeDelaySec) external payable override {
        require(unstakeDelaySec > 0, "must specify unstake delay");
        require(unstakeDelaySec >= unstakeDelays[msg.sender], "cannot decrease unstake time");
        require(msg.value > 0, "no stake specified");
        stakes[msg.sender] += msg.value;
        unstakeDelays[msg.sender] = unstakeDelaySec;
        withdrawTimes[msg.sender] = 0; // re-locking cancels a pending unstake
    }

    function unlockStake() external override {
        require(unstakeDelays[msg.sender] != 0, "not staked");
        require(withdrawTimes[msg.sender] == 0, "already unstaking");
        withdrawTimes[msg.sender] = uint48(block.timestamp) + unstakeDelays[msg.sender];
    }

    function withdrawStake(address payable withdrawAddress) external override {
        uint256 s = stakes[msg.sender];
        require(s > 0, "No stake to withdraw");
        require(withdrawTimes[msg.sender] > 0, "must call unlockStake() first");
        require(withdrawTimes[msg.sender] <= block.timestamp, "Stake withdrawal is not due");
        stakes[msg.sender] = 0;
        unstakeDelays[msg.sender] = 0;
        withdrawTimes[msg.sender] = 0;
        (bool ok,) = withdrawAddress.call{value: s}("");
        require(ok, "mock unstake failed");
    }

    /// @notice Phase 8.3 (Phase 4, T4): `handleOps` is part of the
    ///         `IEntryPointV07` interface, so the mock must implement
    ///         it — but a mock must NEVER pretend to execute UserOps
    ///         (it cannot enforce AA32, nonces, or prefund). It
    ///         reverts; real inclusion tests etch the canonical
    ///         EntryPoint bytecode instead (see
    ///         `tests/integration/EntryPointInclusion.t.sol`).
    function handleOps(PackedUserOperation[] calldata, address payable) external pure override {
        revert("MockEntryPoint does not execute ops");
    }

    receive() external payable {}
}

/// @notice A registry whose recordSpend always reverts — used to prove
///         postOp's try/catch path (postOp must not revert on the success
///         path when the registry misbehaves).
contract MockRevertingRegistry {
    function recordSpend(bytes32, address, uint256) external pure {
        revert("mock registry boom");
    }
}

/// @notice A registry that forwards every call EXCEPT `recordSpend`
///         to a real registry, and reverts `recordSpend` itself.
///         Phase 8.5.9 (Change 8 freeze): the pointer setters are
///         frozen once a unit is live, so a test that needs a
///         record-failing registry at postOp time can no longer swap
///         the pointer in after validation — it must CONSTRUCT the
///         paymaster with this mock, and the mock must still answer
///         the policy reads validation needs (hence the forwarding
///         fallback; a plain `MockRevertingRegistry` has no
///         `getPolicy` and validation would revert on the read).
///         Forwarding uses a plain CALL (not delegatecall) so the
///         real registry's own storage is read.
contract MockForwardingRevertingRegistry {
    address internal immutable _registry;

    constructor(address registry_) {
        _registry = registry_;
    }

    function recordSpend(bytes32, address, uint256) external pure {
        revert("mock registry boom");
    }

    fallback() external payable {
        (bool ok, bytes memory ret) = _registry.call(msg.data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        assembly {
            return(add(ret, 32), mload(ret))
        }
    }
}

/// @notice Allowlisted call target for paymaster tests.
contract MockTarget {
    uint256 public value;

    event Called(address indexed sender, uint256 amount);

    function foo() external returns (uint256) {
        value += 1;
        emit Called(msg.sender, 0);
        return value;
    }

    function bar(uint256 x) external returns (uint256) {
        value += x;
        emit Called(msg.sender, x);
        return value;
    }

    function payMe() external payable returns (uint256) {
        value += msg.value;
        return value;
    }
}

/// @notice Shared deployment + UserOp builders for every GasPass test.
/// @dev The test contract itself is the deployer/admin/owner everywhere
///      (registry DEFAULT_ADMIN_ROLE, stream owner, NFT admin, paymaster
///      owner). Named actors (sponsor/user/attacker/...) are separate
///      addresses created with makeAddr.
contract GasPassHarness is Test {
    // --- System under test ---
    MockEntryPoint internal entryPoint;
    GasPassRegistry internal registry;
    GasPassNFT internal nft;
    GasStreamController internal stream;
    SelfDefendingController internal defender;
    GasPassPaymaster internal paymaster;
    SponsorshipReservation internal reservation;
    MockTarget internal target;
    MockTarget internal target2;

    // --- Actors ---
    address internal sponsor = makeAddr("sponsor");
    address internal user = makeAddr("user");
    address internal user2 = makeAddr("user2");
    address internal attacker = makeAddr("attacker");
    address internal guardian = makeAddr("guardian");

    // --- Default policy parameters (generous; individual tests tighten) ---
    uint256 internal constant DEFAULT_MAX_GAS_PER_TX = 500_000;
    uint256 internal constant DEFAULT_MAX_CALL_GAS = 300_000;
    uint256 internal constant DEFAULT_MAX_VERIFICATION_GAS = 150_000;
    uint256 internal constant DEFAULT_MAX_PRE_VERIFICATION_GAS = 50_000;
    uint256 internal constant DEFAULT_MAX_SPEND_PER_TX = 1 ether;
    uint256 internal constant DEFAULT_PER_USER_CAP = 10 ether;
    uint256 internal constant DEFAULT_SPONSOR_BUDGET = 100 ether;
    uint48 internal constant DEFAULT_VALIDITY_WINDOW = 900; // 15 min

    function deploySystem() internal {
        // Phase 8.5.96: registry MUST be the first CREATE. The S3F1
        // controller-codehash pin baked into paymaster+lib is the
        // codehash of GasStreamController deployed against the forge
        // rig registry at 0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f
        // (test contract CREATE nonce 1; controller embeds registry
        // as immutable). Deploying MockEntryPoint first shifted the
        // registry to nonce 2, so every honest stream debit hit the
        // pin-mismatch fallback and settled base-only (56-failure
        // baseline root cause). Production deployments splice the
        // per-deployment pin (sdk local-deploy / C1 procedure).
        registry = new GasPassRegistry();
        entryPoint = new MockEntryPoint();
        // Phase 8.5.9 (M-A rewire): the defender is bound at deploy to
        // the policy the NEXT `createPolicy` call will assign
        // (`previewNextPolicyId`). The first policy created after this
        // call takes that ID; `createActivePolicy{,From}` assert the
        // binding for harness-paymaster policies, so an ordering
        // mistake (creating another policy first) fails loud instead
        // of silently binding the defender to the wrong policy.
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        target = new MockTarget();
        target2 = new MockTarget();

        registry.setEntitlementToken(address(nft));

        // Fund the paymaster's EntryPoint deposit (the physical backstop).
        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
    }

    /// @notice Deploy the Feature 2 reservation ledger and wire it into
    ///         the paymaster. The test contract is the reservation owner
    ///         AND an authorized reserver, so tests can call reserve()
    ///         directly; users self-reserve via vm.prank(user).
    ///         Call AFTER deploySystem(). Existing tests do not call
    ///         this, so the reservation layer stays disabled (address 0)
    ///         for them — their behaviour is unchanged.
    function deployReservation() internal {
        reservation = new SponsorshipReservation(
            address(registry), address(stream), address(paymaster), address(this)
        );
        reservation.setReserver(address(this), true);
        paymaster.setReservation(address(reservation));
    }

    /// @notice A valid default policy. Caller overrides fields as needed.
    /// @dev status is forced to DRAFT by createPolicy regardless.
    function defaultPolicy() internal view returns (SponsorshipPolicy memory policy) {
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
            maxGasPerTx: DEFAULT_MAX_GAS_PER_TX,
            maxCallGasLimit: DEFAULT_MAX_CALL_GAS,
            maxVerificationGasLimit: DEFAULT_MAX_VERIFICATION_GAS,
            maxPreVerificationGas: DEFAULT_MAX_PRE_VERIFICATION_GAS,
            maxSpendPerTx: DEFAULT_MAX_SPEND_PER_TX,
            perUserCap: DEFAULT_PER_USER_CAP,
            sponsorBudget: DEFAULT_SPONSOR_BUDGET,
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

    /// @notice Create + activate a policy with the default parameters,
    ///         and authorize `who` (no expiry) under it.
    /// @dev Phase 8.5 (8.5-CRIT-2): the policy is ALSO allowlisted on
    ///      the paymaster — the deployment flow is admin creates the
    ///      policy, then the paymaster owner allowlists it
    ///      (`setPolicyAllowed`). The harness test contract is both,
    ///      so this helper performs both steps — BUT only when the
    ///      policy is bound to THIS paymaster: allowlisting a policy
    ///      bound to another paymaster reverts (`WrongPaymasterBound`),
    ///      so foreign-bound policies are deliberately NOT allowlisted
    ///      here (tests that need one must use raw registry calls —
    ///      see `test_validate_revertsWhenPolicyBoundToAnotherPaymaster`).
    ///      Tests that probe the allowlist itself must NOT use this
    ///      helper — create the policy with raw registry calls instead
    ///      (see tests/regression/PolicyAllowlist.t.sol).
    function createActivePolicy(address who) internal returns (bytes32 policyId) {
        SponsorshipPolicy memory policy = defaultPolicy();
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        if (policy.paymaster == address(paymaster)) {
            // Phase 8.5.9 (M-A rewire): the harness defender is bound
            // to the first-created policy ID; a harness-paymaster
            // policy must BE that policy, or its `checkGlobalCaps`
            // reads another policy's spend.
            assertEq(policyId, defender.policyId(), "harness defender bound to wrong policy");
            paymaster.setPolicyAllowed(policyId, true);
        }
    }

    /// @notice Create + activate a policy from a caller-supplied struct.
    /// @dev Phase 8.5 (8.5-CRIT-2): also allowlists the policy on the
    ///      paymaster when it is bound to this paymaster — see
    ///      `createActivePolicy` (a foreign-bound policy is left
    ///      unallowlisted instead of reverting).
    function createActivePolicyFrom(SponsorshipPolicy memory policy, address who)
        internal
        returns (bytes32 policyId)
    {
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        if (policy.paymaster == address(paymaster)) {
            // Phase 8.5.9 (M-A rewire): see `createActivePolicy`.
            assertEq(policyId, defender.policyId(), "harness defender bound to wrong policy");
            paymaster.setPolicyAllowed(policyId, true);
        }
    }

    /// @notice Deploy a FRESH per-policy paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1): one paymaster hosts exactly one policy,
    ///         so a test that needs a second live policy must deploy a
    ///         second unit instead of binding it to this paymaster.
    ///         The unit is funded with a 10-ether EntryPoint deposit
    ///         (the same as `deploySystem`) and wired to the reservation
    ///         layer when one is deployed. The test contract is the
    ///         owner, as for the harness paymaster.
    /// @notice Round 8 (S1-8584-5): a fresh per-policy defender bound
    ///         to the policy the NEXT `createPolicy` call will assign.
    ///         Use wherever a fixture constructs a second unit with
    ///         explicit pointers (`freshPaymasterWith` / raw
    ///         constructor): wiring the harness defender (bound to
    ///         the first policy) into a second unit is a miswire the
    ///         defender's checks now deny. The unit's policy must be
    ///         created next, before any other policy.
    function freshDefender() internal returns (SelfDefendingController) {
        return new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    function freshPaymaster() internal returns (GasPassPaymaster pm) {
        // Round 8 (S1, S1-8584-5 harness migration): the fresh unit
        // gets its OWN defender, bound to the policy the NEXT
        // `createPolicy` call will assign — the production topology
        // (one defender per policy, B-1:1). The old shared harness
        // defender is bound to the FIRST policy only; since the
        // defender's read checks now deny foreign policyIds (as the
        // write paths always did, CH-42), reusing it here made every
        // fresh unit a miswire. Callers must create this unit's
        // policy next (every `createActivePolicy*OnFreshPaymaster`
        // helper does); a caller that creates another policy first
        // fails loud at validation instead of silently miswiring.
        SelfDefendingController unitDefender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
    }

    /// @notice Fresh paymaster with caller-supplied pointers (Phase
    ///         8.5.9, Change 8 freeze: the pointer setters are frozen
    ///         once a unit is live, so a test that needs a non-default
    ///         pointer — a mock/broken defender, controller or
    ///         registry — must CONSTRUCT the paymaster with it; the
    ///         constructor takes all four pointers). Funded with a
    ///         10-ether deposit like `freshPaymaster`. The reservation
    ///         is wired (before funding, while unbound) only when the
    ///         supplied address is non-zero — pass address(0) for no
    ///         reservation layer.
    function freshPaymasterWith(
        address registry_,
        address defender_,
        address streamController_,
        address reservation_
    ) internal returns (GasPassPaymaster pm) {
        pm = new GasPassPaymaster(
            address(entryPoint),
            registry_,
            defender_,
            streamController_,
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (reservation_ != address(0)) {
            pm.setReservation(reservation_);
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
    }

    /// @notice Create + activate a default policy on an EXISTING
    ///         paymaster unit and allowlist it (its initial binding,
    ///         never frozen). Use with a unit from `freshPaymaster`,
    ///         `freshPaymasterWith` or `createActivePolicyOnFreshUnit`
    ///         when the test needs the policy on a specific unit.
    function createActivePolicyOnPaymaster(GasPassPaymaster pm, address who)
        internal
        returns (bytes32 policyId)
    {
        return createActivePolicyOnPaymasterWith(pm, who, defaultPolicy());
    }

    /// @notice Same as `createActivePolicyOnPaymaster` but with a
    ///         caller-supplied policy struct (e.g. a mandatory policy
    ///         for the LOW-7 tests). `policy.paymaster` is overwritten
    ///         with `pm` — the caller supplies the rest.
    function createActivePolicyOnPaymasterWith(
        GasPassPaymaster pm,
        address who,
        SponsorshipPolicy memory policy
    ) internal returns (bytes32 policyId) {
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Create + activate a default policy on a FRESH paymaster
    ///         unit. Returns the unit and the policy id. The policy is
    ///         allowlisted on the fresh unit (its initial binding, never
    ///         frozen). Use this wherever a test needs a second LIVE
    ///         policy (validate/settle through it); for pure registry
    ///         fixtures (no paymaster interaction) bind the policy to a
    ///         dummy address instead — cheaper and sufficient.
    function createActivePolicyOnFreshPaymaster(address who)
        internal
        returns (GasPassPaymaster pm, bytes32 policyId)
    {
        pm = freshPaymaster();
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Create + activate a caller-supplied policy on a FRESH
    ///         paymaster unit (the struct's paymaster field is
    ///         overwritten with the fresh unit). Returns the unit and
    ///         the policy id.
    function createActivePolicyFromOnFreshPaymaster(SponsorshipPolicy memory policy, address who)
        internal
        returns (GasPassPaymaster pm, bytes32 policyId)
    {
        pm = freshPaymaster();
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Create + activate a default policy on a FRESH unit with
    ///         its OWN defender (Phase 8.5.9, M-A rewire): the defender
    ///         is deployed bound to the previewed next policy ID, the
    ///         paymaster is wired to it, and the policy is created
    ///         immediately after — atomically, so the preview cannot
    ///         go stale. Returns the unit, its defender, and the
    ///         policy id; asserts the defender's binding equals the
    ///         created ID. Use this wherever a test needs a second
    ///         policy whose `checkGlobalCaps` must read THAT policy's
    ///         spend (e.g. the CH-32 isolation proof) and needs the
    ///         defender handle itself (`freshPaymaster()` also deploys
    ///         a per-unit defender since Round 8, but does not return
    ///         it — read it via `pm.defender()`).
    function createActivePolicyOnFreshUnit(address who)
        internal
        returns (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId)
    {
        unitDefender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        assertEq(policyId, unitDefender.policyId(), "fresh-unit defender bound to wrong policy");
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Same as `createActivePolicyOnFreshUnit`, but with a
    ///         caller-supplied policy struct (e.g. a policy with a
    ///         nonzero `windowSeconds` for rate-limit tests). The
    ///         struct's paymaster field is overwritten with the fresh
    ///         unit. Returns the unit, its defender, and the policy id.
    function createActivePolicyOnFreshUnitWith(SponsorshipPolicy memory policy, address who)
        internal
        returns (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId)
    {
        unitDefender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        assertEq(policyId, unitDefender.policyId(), "fresh-unit defender bound to wrong policy");
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Phase 8.5.10 (CH-44): same as
    ///         `createActivePolicyOnFreshUnit`, but with a stream
    ///         created + linked BEFORE binding — `setStream` freezes
    ///         once bound+funded, so a stream test cannot link after
    ///         binding. The stream is for `who` at 0.001 ether/s, cap
    ///         10 ether, live now; the unit is authorized as a spender.
    ///         Returns the unit, its defender, the policy id and the
    ///         stream id. Use this wherever a test needs a LIVE linked
    ///         stream on a fixture that must otherwise stay link-free
    ///         (base-only reservation tests: the reservation ownership
    ///         check reads the raw link, so any pre-link — live or
    ///         cancelled — breaks a base-only reserve).
    function createActivePolicyOnFreshUnitWithStream(address who)
        internal
        returns (
            GasPassPaymaster pm,
            SelfDefendingController unitDefender,
            bytes32 policyId,
            bytes32 streamId
        )
    {
        unitDefender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        assertEq(policyId, unitDefender.policyId(), "fresh-unit defender bound to wrong policy");
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        // Pre-link BEFORE binding (frozen after): the unit is already
        // funded (deposit above), so the freeze engages the moment
        // `setPolicyAllowed` binds — the link must precede it. The
        // order mirrors the old flow (link just before binding).
        streamId = stream.createStream(
            policyId, who, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(policyId, who, streamId);
        stream.setSpender(address(pm), true);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Phase 8.5.10 verification (CH-42): same as
    ///         `createActivePolicyOnFreshUnitWithStream`, but with a
    ///         caller-supplied policy struct (e.g. entitlement).
    ///         Needed because CH-42 binds each defender to exactly one
    ///         policy id: before Round 8 the shared-defender
    ///         fresh-paymaster path could not record
    ///         spend/attempt/failure for a fresh unit's policy (the
    ///         records reverted, caught + evented in postOp), so
    ///         worst-case gas tests that must measure the
    ///         TRUE production path — defender writes succeeding —
    ///         must use a per-policy unit defender, i.e. this helper.
    ///         Production wiring is identical (DeployPerPolicyUnit
    ///         deploys one defender per policy, bound to
    ///         previewNextPolicyId).
    function createActivePolicyOnFreshUnitWithStreamPolicy(SponsorshipPolicy memory policy, address who)
        internal
        returns (
            GasPassPaymaster pm,
            SelfDefendingController unitDefender,
            bytes32 policyId,
            bytes32 streamId
        )
    {
        unitDefender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(unitDefender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (address(reservation) != address(0)) {
            pm.setReservation(address(reservation));
        }
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(10 ether);
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        assertEq(policyId, unitDefender.policyId(), "fresh-unit defender bound to wrong policy");
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        // Pre-link BEFORE binding (frozen after): the unit is already
        // funded (deposit above), so the freeze engages the moment
        // `setPolicyAllowed` binds — the link must precede it.
        streamId = stream.createStream(
            policyId, who, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(policyId, who, streamId);
        stream.setSpender(address(pm), true);
        pm.setPolicyAllowed(policyId, true);
    }

    /// @notice Phase 8.5.10 (CH-44): same as
    ///         `createActivePolicyFromOnFreshPaymaster`, but with a
    ///         stream created + linked BEFORE binding (see above).
    ///         Returns the unit, the policy id and the stream id.
    function createActivePolicyFromOnFreshPaymasterWithStream(SponsorshipPolicy memory policy, address who)
        internal
        returns (GasPassPaymaster pm, bytes32 policyId, bytes32 streamId)
    {
        return createActivePolicyFromOnFreshPaymasterWithStreamParams(
            policy, who, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
    }

    /// @notice Phase 8.5.10 (CH-44): the parameterized form of the
    ///         above, for tests whose stream needs a custom rate /
    ///         window (e.g. a stream that started in the past so its
    ///         accrual is already materialised at creation).
    function createActivePolicyFromOnFreshPaymasterWithStreamParams(
        SponsorshipPolicy memory policy,
        address who,
        uint256 rate,
        uint256 cap,
        uint256 start,
        uint256 end
    ) internal returns (GasPassPaymaster pm, bytes32 policyId, bytes32 streamId) {
        pm = freshPaymaster();
        policy.paymaster = address(pm);
        policyId = registry.createPolicy(policy);
        registry.authorizeUser(policyId, who, 0);
        registry.activatePolicy(policyId);
        // Pre-link BEFORE binding (frozen after): the unit is already
        // funded (freshPaymaster deposits 10 ether), so the freeze
        // engages the moment `setPolicyAllowed` binds — the link must
        // precede it. The order mirrors the old flow (link just before
        // binding, right where the old flow's late setStream warmed
        // the gas measurement).
        streamId = stream.createStream(policyId, who, rate, cap, start, end);
        pm.setStream(policyId, who, streamId);
        stream.setSpender(address(pm), true);
        pm.setPolicyAllowed(policyId, true);
    }

    // --- UserOp builders (ERC-4337 v0.7 packing) ---

    /// @notice v0.7 paymasterAndData: paymaster (20) | pmVerificationGas
    ///         (16) | pmPostOpGas (16) | abi.encode(policyId, validUntil)
    ///         (64) = 116 bytes (Phase 8.3, R1).
    /// @dev The validity anchor is caller-supplied: the harness sets
    ///      `validUntil = block.timestamp + validityWindow` (the SDK's
    ///      default) at build time — test code may use `block.timestamp`
    ///      freely; the CONTRACT under test never does on this path.
    ///      Use `buildPaymasterAndDataWithValidUntil` for explicit
    ///      anchors (clamp tests) and `buildPaymasterAndDataLegacy`
    ///      for the 84-byte migration format.
    ///      Finding 2 (Phase 7): the old 50k/50k declarations were far
    ///      below reality — real `validatePaymasterUserOp` needs
    ///      >100k gas (100k reverts AA33) and real `postOp` needs
    ///      >200k (200k runs but settles nothing). Measured locally
    ///      (docs/GAS_REPORT.md): validation 155,519–213,558 gas,
    ///      postOp 346,524–426,181 gas (cold path). The harness now
    ///      declares the working local values 300k/650k, which are
    ///      exactly the paymaster's `VALIDATION_GAS_FLOOR` /
    ///      `POST_OP_GAS_FLOOR` — an op declaring less is rejected at
    ///      validation, so no test can accidentally pass with an
    ///      unrealistic profile. Use `buildPaymasterAndDataWithGas`
    ///      for below-floor / boundary tests.
    uint256 internal constant HARNESS_PM_VERIFICATION_GAS = 300_000;
    uint256 internal constant HARNESS_PM_POST_OP_GAS = 650_000;

    /// @notice Default validity anchor for harness-built ops: now +
    ///         the paymaster's validity window (the SDK default).
    function defaultValidUntil() internal view returns (uint48) {
        return uint48(block.timestamp + DEFAULT_VALIDITY_WINDOW);
    }

    function buildPaymasterAndData(bytes32 policyId) internal view returns (bytes memory) {
        return buildPaymasterAndDataWithValidUntil(policyId, defaultValidUntil());
    }

    /// @notice 116-byte paymasterAndData with an explicit `validUntil`
    ///         anchor (clamp / warp-independence tests).
    function buildPaymasterAndDataWithValidUntil(bytes32 policyId, uint48 validUntil)
        internal
        view
        returns (bytes memory)
    {
        return buildPaymasterAndDataWithGasAndValidUntil(
            policyId, HARNESS_PM_VERIFICATION_GAS, HARNESS_PM_POST_OP_GAS, validUntil
        );
    }

    /// @notice LEGACY 84-byte paymasterAndData: `abi.encode(policyId)`
    ///         only (Phase 8.3, R1 migration format). Accepted only
    ///         while `legacyPaymasterDataAllowed` is true; anchors
    ///         `validUntil` at `block.timestamp + validityWindow`
    ///         inside the paymaster (TIMESTAMP path).
    function buildPaymasterAndDataLegacy(bytes32 policyId) internal view returns (bytes memory) {
        return abi.encodePacked(
            address(paymaster), uint128(HARNESS_PM_VERIFICATION_GAS), uint128(HARNESS_PM_POST_OP_GAS), policyId
        );
    }

    function buildPaymasterAndDataWithGas(bytes32 policyId, uint256 pmVerificationGas, uint256 pmPostOpGas)
        internal
        view
        returns (bytes memory)
    {
        return buildPaymasterAndDataWithGasAndValidUntil(
            policyId, pmVerificationGas, pmPostOpGas, defaultValidUntil()
        );
    }

    function buildPaymasterAndDataWithGasAndValidUntil(
        bytes32 policyId,
        uint256 pmVerificationGas,
        uint256 pmPostOpGas,
        uint48 validUntil
    ) internal view returns (bytes memory) {
        return abi.encodePacked(
            address(paymaster),
            uint128(pmVerificationGas),
            uint128(pmPostOpGas),
            abi.encode(policyId, validUntil)
        );
    }

    /// @notice SimpleAccount-style execute(address,uint256,bytes) callData.
    function executeCalldata(address dest, bytes memory inner) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(0xb61d27f6), dest, uint256(0), inner);
    }

    /// @notice SimpleAccount-style executeBatch callData.
    function executeBatchCalldata(address[] memory dests, bytes[] memory funcs)
        internal
        pure
        returns (bytes memory)
    {
        uint256[] memory values = new uint256[](dests.length);
        return abi.encodeWithSelector(bytes4(0x47e1da2a), dests, values, funcs);
    }

    /// @notice A well-formed UserOp for `sender` under `policyId`, calling
    ///         `target.foo()` with the default gas limits.
    function buildUserOp(address sender, bytes32 policyId) internal view returns (PackedUserOperation memory op) {
        return buildUserOpWithGas(sender, policyId, 100_000, 100_000, 20_000, 1 gwei, 1 gwei);
    }

    /// @notice Same as `buildUserOp`, but naming an explicit paymaster in
    ///         paymasterAndData (needed when a test drives a second
    ///         paymaster, e.g. the Feature 2 no-layer gas baseline).
    ///         116-byte format (Phase 8.3, R1).
    function buildUserOpForPaymaster(address pm, address sender, bytes32 policyId)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory pmData = abi.encodePacked(
            pm,
            uint128(HARNESS_PM_VERIFICATION_GAS),
            uint128(HARNESS_PM_POST_OP_GAS),
            abi.encode(policyId, defaultValidUntil())
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    /// @notice A well-formed UserOp with an explicit `validUntil` anchor
    ///         (116-byte format; clamp / warp tests).
    function buildUserOpWithValidUntil(address sender, bytes32 policyId, uint48 validUntil)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: buildPaymasterAndDataWithValidUntil(policyId, validUntil),
            signature: ""
        });
    }

    /// @notice A well-formed UserOp in the LEGACY 84-byte format
    ///         (migration tests only).
    function buildUserOpLegacy(address sender, bytes32 policyId)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: buildPaymasterAndDataLegacy(policyId),
            signature: ""
        });
    }

    function buildUserOpWithGas(
        address sender,
        bytes32 policyId,
        uint256 callGasLimit,
        uint256 verificationGasLimit,
        uint256 preVerificationGas,
        uint256 maxFeePerGas,
        uint256 maxPriorityFeePerGas
    ) internal view returns (PackedUserOperation memory op) {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        op = PackedUserOperation({
            sender: sender,
            nonce: 0,
            initCode: "",
            callData: executeCalldata(address(target), inner),
            accountGasLimits: bytes32((verificationGasLimit << 128) | callGasLimit),
            preVerificationGas: preVerificationGas,
            gasFees: bytes32((maxPriorityFeePerGas << 128) | maxFeePerGas),
            paymasterAndData: buildPaymasterAndData(policyId),
            signature: ""
        });
    }

    /// @notice Call validatePaymasterUserOp as the EntryPoint (prank).
    function validateAsEntryPoint(PackedUserOperation memory op, uint256 maxCost)
        internal
        returns (bytes memory context, uint256 validationData)
    {
        return validateAsEntryPointWithHash(op, maxCost, keccak256("userOp"));
    }

    /// @notice Same, with an explicit userOpHash (needed when several ops
    ///         share one test: postOp is idempotent per hash, so reusing a
    ///         hash would swallow later spends).
    function validateAsEntryPointWithHash(PackedUserOperation memory op, uint256 maxCost, bytes32 userOpHash)
        internal
        returns (bytes memory context, uint256 validationData)
    {
        vm.prank(address(entryPoint));
        (context, validationData) = paymaster.validatePaymasterUserOp(op, userOpHash, maxCost);
    }

    /// @notice Validate through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1): tests that created their policy on a
    ///         fresh per-policy unit (see `createActivePolicyOnFresh-
    ///         Paymaster`) must validate against THAT unit, not the
    ///         harness paymaster. The op must be built with
    ///         `buildUserOpForPaymaster(address(pm), ...)`.
    function validateAsEntryPointOn(GasPassPaymaster pm, PackedUserOperation memory op, uint256 maxCost)
        internal
        returns (bytes memory context, uint256 validationData)
    {
        vm.prank(address(entryPoint));
        (context, validationData) = pm.validatePaymasterUserOp(op, keccak256("userOp"), maxCost);
    }

    /// @notice Same, with an explicit userOpHash.
    function validateAsEntryPointOnWithHash(
        GasPassPaymaster pm,
        PackedUserOperation memory op,
        uint256 maxCost,
        bytes32 userOpHash
    ) internal returns (bytes memory context, uint256 validationData) {
        vm.prank(address(entryPoint));
        (context, validationData) = pm.validatePaymasterUserOp(op, userOpHash, maxCost);
    }

    /// @notice Slot of `GasPassPaymaster.settledSpent` (from
    ///         `forge inspect GasPassPaymaster storage-layout`).
    ///         The funding-ledger reads in `postOpAsEntryPoint` use
    ///         `vm.load` (raw storage, NO external call) instead of
    ///         the `settledSpent()` view: a view call placed before
    ///         `postOp` would CONSUME a `vm.expectRevert` set by the
    ///         caller, so every postOp-must-revert test would fail
    ///         with "next call did not revert as expected" (the
    ///         expectation would be spent on the `settledSpent()`
    ///         staticcall, not on `postOp`). If the paymaster's
    ///         storage layout changes, the guard test
    ///         `test_u7_harnessSettledSpentSlotMatches` (in
    ///         `U7FundingLedger.t.sol`) fails loudly instead of the
    ///         mock debit silently reading the wrong slot.
    uint256 internal constant SETTLED_SPENT_SLOT = 13;

    /// @notice Call postOp as the EntryPoint (prank), then simulate
    ///         the EntryPoint's deposit debit (see `MockEntryPoint.charge`).
    ///         The debited amount is EXACTLY what `postOp` recorded
    ///         in the funding ledger this call — read as the
    ///         `settledSpent` delta across the call — so mock `D` and
    ///         `E_p` stay coherent whatever the recording rule is
    ///         (reserve over-record, reconstructed true charge, or a
    ///         skipped write for a legacy context, in which case the
    ///         delta — and the debit — are 0). The real EntryPoint
    ///         debits the deposit by the true charge during
    ///         `handleOps`; the mock never debits, so without this
    ///         every mock settle would leave `SHORT_obs` off by the
    ///         recorded amount and trip the two-sided validation
    ///         check on the next op. A reverted `postOp` reverts the
    ///         whole helper (no partial debit); an idempotent retry
    ///         records nothing, so its delta — and debit — are 0.
    ///         The delta reads use `vm.load` (see SETTLED_SPENT_SLOT):
    ///         a `settledSpent()` view call here would consume a
    ///         caller's `vm.expectRevert` before `postOp` runs.
    function postOpAsEntryPoint(PostOpMode mode, bytes memory context, uint256 actualGasCost) internal {
        postOpAsEntryPointOn(paymaster, mode, context, actualGasCost);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1 — the fresh-unit counterpart of
    ///         `postOpAsEntryPoint`; the mock debit targets that unit's
    ///         deposit). The delta reads use `vm.load` (see
    ///         SETTLED_SPENT_SLOT).
    function postOpAsEntryPointOn(GasPassPaymaster pm, PostOpMode mode, bytes memory context, uint256 actualGasCost)
        internal
    {
        uint256 spentBefore = uint256(vm.load(address(pm), bytes32(SETTLED_SPENT_SLOT)));
        vm.prank(address(entryPoint));
        pm.postOp(mode, context, actualGasCost, 1 gwei);
        uint256 recorded = uint256(vm.load(address(pm), bytes32(SETTLED_SPENT_SLOT))) - spentBefore;
        if (recorded > 0) {
            entryPoint.charge(address(pm), recorded);
        }
    }

    uint256 internal _opNonce;

    /// @notice Drive a full sponsored UserOp: validate then settle.
    ///         Each call uses a fresh userOpHash so postOp idempotency does
    ///         not swallow repeated spends in one test.
    /// @return context The validation context (for postOp).
    function sponsoredUserOp(address sender, bytes32 policyId, uint256 maxCost, uint256 actualGasCost)
        internal
        returns (bytes memory context)
    {
        PackedUserOperation memory op = buildUserOp(sender, policyId);
        bytes32 userOpHash = keccak256(abi.encode(_opNonce++));
        (context,) = validateAsEntryPointWithHash(op, maxCost, userOpHash);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, actualGasCost);
    }

    /// @notice Same, through a SPECIFIC paymaster unit (Phase 8.5.8,
    ///         U-7 §7 / B-1:1 — the fresh-unit counterpart of
    ///         `sponsoredUserOp`).
    function sponsoredUserOpOn(
        GasPassPaymaster pm,
        address sender,
        bytes32 policyId,
        uint256 maxCost,
        uint256 actualGasCost
    ) internal returns (bytes memory context) {
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), sender, policyId);
        bytes32 userOpHash = keccak256(abi.encode(_opNonce++));
        (context,) = validateAsEntryPointOnWithHash(pm, op, maxCost, userOpHash);
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, context, actualGasCost);
    }

    /// @notice Decode validUntil (bits [160:208)) from validationData.
    function validUntilOf(uint256 validationData) internal pure returns (uint256) {
        return uint256(uint48(validationData >> 160));
    }
}
