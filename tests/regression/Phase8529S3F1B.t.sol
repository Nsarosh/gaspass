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
import {S3F1CodehashPin, S3F1PinMeter, S3F1SetterPlain, S3F1SetterPinned, S3F1PinGuardCaller} from "../../contracts/S3F1CodehashPin.sol";

/// @notice Rogue-controller mock for the B rig: the two S3F1 members.
///         Modes: 0 HONEST, 1 BURN_SPEND (infinite keccak burn of the
///         48k stipend), 3 CHEAP-REVERT (`InsufficientQuota`, ~1-2k).
///         Implements the 6-function minimal interface + E's combined
///         view `accruedQuotaAndSpent`.
contract B1RogueMockController {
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
    ///         stream: the rogue behaviour is in the quota/debit, not
    ///         the binding or the wiring. Only field 0 (`policyId`) of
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

    function accruedQuota(bytes32 streamId) external view returns (uint256 available) {
        MockStream storage s = streams[streamId];
        return s.accrued > s.spent ? s.accrued - s.spent : 0;
    }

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
        if (mode == 3) revert InsufficientQuota();
        if (mode == 1) {
            uint256 x = 1;
            while (true) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
        }
        MockStream storage s = streams[streamId];
        if (!authorizedSpenders[msg.sender]) revert CallerNotPolicyPaymaster(msg.sender, s.policyId);
        if (s.cancelled) revert StreamIsCancelled();
        if (s.paused) revert StreamIsPaused();
        if (amount > s.accrued - s.spent) revert InsufficientQuota();
        s.spent += amount;
        return s.spent;
    }
}

/// @title Phase 8.5.29 Sergeant 1 — S3F1 Architecture B (codehash pin) prototype tests
/// @notice Isolated prototype, worktree only. The pin mechanism is proven
///         at unit level + rig level here; it is NOT integrated into the
///         paymaster setter or the lib debit path (see
///         `contracts/S3F1CodehashPin.sol` header: the setter check needs
///         a slimming pass first — paymaster margin is 14 B). The
///         transient integrated experiment (lib patched with a constant
///         pin for this rig) is recorded in the S3F1 report §Phase 4b
///         with its log in `logs_8529/`; the lib was restored after it
///         (sha256-verified), so this file passes on the final tree.
contract Phase8529S3F1BTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    S3F1PinMeter internal meter;
    S3F1PinGuardCaller internal guardCaller;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S3Account internal account;
    B1RogueMockController internal rogue;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    bytes32 internal policyId;
    bytes32 internal streamId;

    /// @notice The pin for THIS rig: the runtime codehash of the honest
    ///         `GasStreamController` deployed in setUp. Per-deployment
    ///         value (see B6) — in production it is the codehash of the
    ///         audited controller against the live registry, computed
    ///         at deploy time and pinned as a constant.
    bytes32 internal pin;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        meter = new S3F1PinMeter();
        guardCaller = new S3F1PinGuardCaller();
        rogue = new B1RogueMockController();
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

        pin = _codehash(address(stream));
    }

    function _codehash(address a) internal view returns (bytes32 h) {
        assembly {
            h := extcodehash(a)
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

    // ============ B1: pin matches the honest controller ============

    function test_B1_pinMatchesHonestController() public {
        emit log_named_bytes32("B1 honest controller codehash (this rig's pin)", pin);
        assertTrue(S3F1CodehashPin.isPinnedController(address(stream), pin), "honest controller must match the pin");
        S3F1CodehashPin.requirePinnedController(address(stream), pin);
    }

    // ============ B2: pin rejects the rogue controller ============

    function test_B2_pinRejectsRogueController() public {
        bytes32 rogueHash = _codehash(address(rogue));
        emit log_named_bytes32("B2 rogue mock codehash", rogueHash);
        assertTrue(rogueHash != pin, "rogue codehash must differ from the pin");
        assertFalse(S3F1CodehashPin.isPinnedController(address(rogue), pin), "rogue must NOT match the pin");
        vm.expectRevert(
            abi.encodeWithSelector(
                S3F1CodehashPin.ControllerCodehashMismatch.selector, address(rogue), rogueHash, pin
            )
        );
        guardCaller.requirePinned(address(rogue), pin);
    }

    // ============ B3: address(0) stays allowed ("no streams configured") ============

    function test_B3_zeroAddressAllowed() public {
        S3F1CodehashPin.requirePinnedController(address(0), pin);
        assertFalse(S3F1CodehashPin.isPinnedController(address(0), pin), "address(0) is not pinned, just allowed");
    }

    // ============ B4: codeless address rejected ============

    function test_B4_codelessAddressRejected() public {
        address eoa = makeAddr("plain-eoa");
        vm.expectRevert(abi.encodeWithSelector(S3F1CodehashPin.ControllerHasNoCode.selector, eoa));
        guardCaller.requirePinned(eoa, pin);
    }

    // ============ B5: pin-check gas (cold / warm), via the normal-contract meter ============

    function test_B5_pinCheckGas_coldVsWarm() public {
        (uint256 cold, uint256 warm) = meter.measureCheck(address(stream), pin);
        emit log_named_uint("B5 pin check COLD gas (via helper)", cold);
        emit log_named_uint("B5 pin check WARM gas (via helper)", warm);
        assertLe(cold, 2900, "cold extcodehash check must stay near the 2,600 cold-access cost");
        assertLe(warm, 300, "warm extcodehash check must stay near the 100 warm cost");
    }

    // ============ B6: the pin is per-deployment (different registry => different codehash) ============

    function test_B6_pinIsPerDeployment() public {
        GasPassRegistry registry2 = new GasPassRegistry();
        GasStreamController stream2 = new GasStreamController(address(this), address(registry2));
        bytes32 pin2 = _codehash(address(stream2));
        emit log_named_bytes32("B6 controller-1 codehash (registry 1)", pin);
        emit log_named_bytes32("B6 controller-2 codehash (registry 2)", pin2);
        assertTrue(pin2 != pin, "controllers against different registries must have different codehashes");
        assertFalse(
            S3F1CodehashPin.isPinnedController(address(stream2), pin),
            "a controller pinned for registry 1 must NOT match under registry 2's deployment"
        );
    }

    // ============ B7: honest path still settles via stream (rig sanity, guard-ON tree) ============

    function test_B7_honestBundleSettlesViaStream() public {
        PackedUserOperation memory op = _buildOp(address(account), _nonce(address(account)), 1 gwei);
        bytes32 h = _userOpHash(op);
        uint256 spentBefore = stream.getStream(streamId).spent;
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
        assertTrue(paymaster.settled(h), "settled mark set");
        uint256 spentAfter = stream.getStream(streamId).spent;
        assertGt(spentAfter, spentBefore, "controller spent increases: stream debited, not base-only");
        emit log_named_uint("B7 honest bundle controller spent delta (wei)", spentAfter - spentBefore);
    }

    // ============ B8: the PRODUCTION setter accepts a rogue controller today ============

    function test_B8_productionSetterRejectsRogue() public {
        SelfDefendingController def2 =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasPassPaymaster pm2 = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(def2), address(stream), address(this), guardian, 900
        );
        // Unfunded unit: pointers not frozen, setter pin runs and
        // REJECTS the rogue (8.5.96 flip: pin shipped in setter).
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ControllerCodehashMismatch.selector, address(rogue))
        );
        pm2.setStreamController(address(rogue));
        assertEq(address(pm2.streamController()), address(stream), "rogue NOT installed");
    }

    // ============ B9: setter-check size cost (runtime codesize, on-chain) ============

    function test_B9_setterCheckSizeCost() public {
        S3F1SetterPlain plain = new S3F1SetterPlain();
        S3F1SetterPinned pinned = new S3F1SetterPinned();
        uint256 plainSize = address(plain).code.length;
        uint256 pinnedSize = address(pinned).code.length;
        emit log_named_uint("B9 plain setter runtime size (bytes)", plainSize);
        emit log_named_uint("B9 pinned setter runtime size (bytes)", pinnedSize);
        emit log_named_uint("B9 pin-check size delta (bytes)", pinnedSize - plainSize);
        assertGt(pinnedSize - plainSize, 14, "pin check costs more than the 14 B paymaster margin: slimming pass required");
    }
}
