// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Phase 8.5.15, Sergeant 1 — CH-49 + CH-51 regression tests
/// @notice CH-49: the `_boundStreamId` `isStreamCancelled` call is
///         now stipended like its twin; the burn test below proves a
///         burn above the stipend cannot reach validation.
/// @notice CH-51: TWO halves, with OPPOSITE resolutions —
///         (1) VALIDATION (real): the window first-op needed
///         304,564 M2 (> 300k floor) and AA36'd through the real
///         EntryPoint at exactly 300k declared. Fixed by cutting
///         validation cost: the registry's single-field getters
///         (`getWindowTxCount`, `getRemainingWindowTx`,
///         `getRemainingQuota`, `getRemainingBudget`,
///         `getRemainingDailySpend`, `getRemainingDailyTx`) no
///         longer copy the whole policy struct. Window M2 is now
///         ~284k.
///         (2) POSTOP (measurement artifact, NO code change): the
///         forge-direct window postOp (671k, SpendRecordFailed) runs
///         validation and postOp as SEPARATE top-level calls, each
///         with a FRESH EIP-2929 access list — proven by the trace
///         (the policy struct reads COLD inside each call). In
///         production `handleOps`, validation + postOp share ONE
///         transaction, so validation warms exactly the slots postOp
///         writes. The real-EntryPoint tests below PROVE the shipped
///         196k/30k stipends already suffice in production
///         (W1: records land via handleOps at 650k declared). A
///         220k/50k raise was MEASURED and REJECTED: it pushes the
///         CH-48 burning-registry postOp to 691,027 (> 650k floor).
///         Forge-direct postOp assertions are therefore deliberately
///         NOT in this file — the real-EP tests are the coverage.

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {Test} from "forge-std/Test.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {
    IGasPassRegistry,
    IGasStreamControllerLib,
    ISelfDefendingControllerLib,
    ISponsorshipReservationLib
} from "../../contracts/GasPassPaymasterLib.sol";
import {PackedUserOperation, IEntryPointV07} from "../../contracts/IEntryPointV07.sol";

/// @notice A validation-pointer stream wrapper that BURNS a chosen
///         amount of gas (when `burnEnabled`) ONLY on
///         `isStreamCancelled`, then forwards everything else verbatim
///         to the real controller. The burn is a `gasleft()`-targeted
///         loop over a live variable so the optimizer cannot remove it
///         (CH-48 pattern). `burnEnabled` is OFF during setup and
///         turned ON only for the measured validation call.
/// @dev Forwarding uses a raw-returndata proxy fallback (assembly
///      `return`/`revert`), so view return values reach the caller
///      uncorrupted. The burn applies to BOTH validation-path
///      `isStreamCancelled` sites: the stipended twin in the lib's
///      `_streamWiringStatus` (50k) and the `_boundStreamId` site in
///      the paymaster (CH-49: unstipended before the fix, 50k after).
///      Burning only on this selector keeps every other validation
///      read honest, so the M2 delta between two burn levels isolates
///      the two `isStreamCancelled` sites.
contract GasBurningValidationStream {
    address public immutable real;
    bool public burnEnabled;
    uint256 public burnGas;

    constructor(address real_, uint256 burnGas_) {
        real = real_;
        burnGas = burnGas_;
    }

    function setBurnEnabled(bool enabled) external {
        burnEnabled = enabled;
    }

    function setBurnGas(uint256 burnGas_) external {
        burnGas = burnGas_;
    }

    function _burn() internal {
        uint256 end = gasleft() > burnGas ? gasleft() - burnGas : 0;
        uint256 x = 1;
        while (gasleft() > end) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }

    fallback() external payable {
        if (burnEnabled && msg.sig == IGasStreamControllerLib.isStreamCancelled.selector) _burn();
        (bool ok, bytes memory ret) = real.call(msg.data);
        assembly {
            if iszero(ok) { revert(add(ret, 32), mload(ret)) }
            return(add(ret, 32), mload(ret))
        }
    }
}

contract Phase8515Sergeant1CH49CH51Test is GasPassHarness {
    uint256 internal constant WORST = 1_170_000 gwei;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    // ---- measurement helpers (copied from GasProfilesPhase84) ----

    function _measureValidateM2On(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bytes memory ctx, uint256 validationData)
    {
        bytes memory cd = abi.encodeCall(pm.validatePaymasterUserOp, (op, h, 0));
        vm.prank(address(entryPoint));
        uint256 g0 = gasleft();
        (bool ok, bytes memory ret) = address(pm).staticcall(cd);
        gasUsed = g0 - gasleft();
        require(ok, "M2 staticcall failed");
        (ctx, validationData) = abi.decode(ret, (bytes, uint256));
    }

    // ---- worst-case fixture (P84 test 10 shape, injectable pointers) ----

    /// @notice Same as the CH-48 `_makeWorstCaseUnit`, but the policy
    ///         carries `windowSeconds = 60, maxTxPerWindow = 5` and the
    ///         stored window epoch is rolled forward, so the measured
    ///         op is the FIRST op of a NEW window epoch (the CH-51
    ///         shape: `_windowTxCount` first-write in `recordSpend`).
    function _makeWindowUnit(
        address registry_,
        address defender_,
        address stream_,
        address reservation_
    ) internal returns (GasPassPaymaster pm2, bytes32 id, bytes32 sid) {
        pm2 = new GasPassPaymaster(
            address(entryPoint),
            registry_,
            defender_,
            stream_,
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (reservation_ != address(0)) {
            pm2.setReservation(reservation_);
        }
        vm.deal(address(pm2), 100 ether);
        pm2.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        p.paymaster = address(pm2);
        p.windowSeconds = 60;
        p.maxTxPerWindow = 5;
        id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        sid = stream.createStream(
            // LOW stream rate (1e12 wei/s, S1's CH-51 shape): over the
            // ~80 s fixture timeline only ~8e13 wei accrues, so the
            // settled cost is almost entirely the BASE portion and
            // `recordSpend` pays every SSTORE plus the window
            // first-write. A high rate would let the stream cover the
            // whole cost (basePortion == 0), turning the spend writes
            // into no-ops and hiding the stipend shortfall.
            id, user, 1e12, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm2.setStream(id, user, sid);
        stream.setSpender(address(pm2), true);
        pm2.setPolicyAllowed(id, true);
        nft.mintEntitlement(user, 1, 1);
        // Advance into a new window epoch so the measured op is the
        // first op of that epoch (cold `_windowTxCount` slot).
        vm.warp(block.timestamp + 70);
        registry.rolloverWindow(id);
    }

    /// @notice Non-window twin of `_makeWindowUnit` (same shape, plain
    ///         `defaultPolicy` window fields) — the A/B control for the
    ///         window validation delta.
    function _makePlainUnit(
        address registry_,
        address defender_,
        address stream_,
        address reservation_
    ) internal returns (GasPassPaymaster pm2, bytes32 id, bytes32 sid) {
        pm2 = new GasPassPaymaster(
            address(entryPoint),
            registry_,
            defender_,
            stream_,
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        if (reservation_ != address(0)) {
            pm2.setReservation(reservation_);
        }
        vm.deal(address(pm2), 100 ether);
        pm2.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        p.paymaster = address(pm2);
        id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        sid = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm2.setStream(id, user, sid);
        stream.setSpender(address(pm2), true);
        pm2.setPolicyAllowed(id, true);
        nft.mintEntitlement(user, 1, 1);
    }

    function _freshUnitDefender() internal returns (SelfDefendingController udef) {
        udef = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    /// @notice The P84 worst-case op (entitlement + stream split +
    ///         reservation + 2-call batch), validated through M2.
    function _worstCaseCtx(GasPassPaymaster pm2, bytes32 id, bytes32 sid, bytes32 h)
        internal
        returns (bytes memory ctx, uint256 vGas)
    {
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // materialise accrual so the split is exercised
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        bytes memory c;
        (vGas, c,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("8515 validate worst-case (M2)", vGas);
        ctx = c;
    }

    // ---- CH-51 (a): window validation must fit the 300k floor ----

    function test_8515_window_validateM2UnderFloor() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWindowUnit(address(registry), address(udef), address(stream), address(reservation));
        (bytes memory ctx, uint256 vGas) = _worstCaseCtx(pm2, id, sid, keccak256("8515-win-v"));
        ctx;
        emit log_named_uint("8515 window validate M2", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "window first-op validation must fit the 300k floor");
    }

    /// @notice A/B control: the same worst-case op WITHOUT a window
    ///         must fit the floor (it does on shipped code, ~294,973)
    ///         — pins the window delta as the regression.
    function test_8515_plain_validateM2UnderFloor() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makePlainUnit(address(registry), address(udef), address(stream), address(reservation));
        (bytes memory ctx, uint256 vGas) = _worstCaseCtx(pm2, id, sid, keccak256("8515-plain-v"));
        ctx;
        emit log_named_uint("8515 plain validate M2", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "plain worst-case validation must fit the 300k floor");
    }

// ---- CH-49: the _boundStreamId isStreamCancelled burn must be BOUNDED ----

    function test_8515_ch49_burnBoundedByStipend() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningValidationStream burnStream = new GasBurningValidationStream(address(stream), 60_000);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makePlainUnit(address(registry), address(udef), address(burnStream), address(reservation));
        // Build the op once (burn OFF); validation is a staticcall and
        // repeatable, so the same op is measured at two burn levels.
        bytes32 h = keccak256("8515-ch49");
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(sid);
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);

        burnStream.setBurnEnabled(true);
        burnStream.setBurnGas(60_000);
        (uint256 m2_60k,,) = _measureValidateM2On(pm2, op, h);
        burnStream.setBurnGas(200_000);
        (uint256 m2_200k,,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("8515 CH49 M2 burn=60k", m2_60k);
        emit log_named_uint("8515 CH49 M2 burn=200k", m2_200k);
        // The stipended twin caps at 50k at both levels, so the ONLY
        // site that can pass the extra 140k through is the
        // _boundStreamId call. After the CH-49 fix it is stipended
        // at 50k too, so raising the burn from 60k to 200k must not
        // move M2 (tolerance 5k covers frame noise). On shipped code
        // the delta is ~140k and this assertion fails.
        assertLe(
            m2_200k, m2_60k + 5_000, "CH-49: burn above the stipend must not reach validation (M2 must be bounded)"
        );
    }
}

/// @notice Minimal ERC-4337 v0.7 account for the real-EntryPoint
///         window probe: single + batch execution, ERC-1155 receiver
///         (so it can hold the entitlement NFT), trivial validation.
contract S1RealEPAccount {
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

    function executeBatch(address[] calldata dests, uint256[] calldata values, bytes[] calldata funcs) external {
        require(dests.length == values.length && dests.length == funcs.length, "length mismatch");
        for (uint256 i = 0; i < dests.length; i++) {
            (bool ok,) = dests[i].call{value: values[i]}(funcs[i]);
            require(ok, "account batch execute failed");
        }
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

    receive() external payable {}
}

/// @notice Real-EntryPoint window probe (decisive for CH-51's postOp
///         half): the forge direct-call measurements run validation
///         and postOp as separate top-level calls, each with a FRESH
///         EIP-2929 access list (proven by the trace: the registry
///         policy struct reads COLD inside each call). In production
///         `handleOps`, validation + execution + postOp share ONE
///         transaction, so validation warms exactly the slots postOp
///         writes. This contract runs the window first-op through the
///         REAL etched canonical EntryPoint v0.7.0, which is the only
///         measurement that reproduces the production access list.
///         Two probes, both declaring pmPostOpGasLimit = 650,000:
///         (W1) pmVerification = 400,000 isolates postOp — if the
///         records land, the 196k/30k stipends already suffice in
///         production and the forge-direct postOp failure is a
///         measurement artifact; (W2) pmVerification = 300,000 tests
///         the validation floor in production terms.
contract Phase8515Sergeant1RealEPTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;
    uint256 internal constant WORST = 1_170_000 gwei;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    SponsorshipReservation internal reservation;
    GasPassPaymaster internal paymaster;
    MockTarget internal target;
    S1RealEPAccount internal account;
    address internal guardian = makeAddr("guardian");
    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");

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
        reservation = new SponsorshipReservation(
            address(registry), address(stream), address(paymaster), address(this)
        );
        reservation.setReserver(address(this), true);
        paymaster.setReservation(address(reservation));
        target = new MockTarget();
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
        paymaster.addStake{value: 1 ether}(3600);

        account = new S1RealEPAccount();
        vm.deal(address(account), 1 ether);
    }

    function _windowPolicy() internal view returns (SponsorshipPolicy memory policy) {
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.bar.selector;
        policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: sponsor,
            paymaster: address(paymaster),
            entitlementTokenId: 1,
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
            windowSeconds: 60,
            maxTxPerWindow: 5,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.DRAFT,
            requiresReservation: false
        });
    }

    /// @notice Build the window first-op fixture (policy + stream +
    ///         reservation) and return the op ready for handleOps.
    ///         The reservation is keyed by the REAL userOpHash
    ///         (entryPoint.getUserOpHash), as in production.
    function _windowOp(uint128 pmVerificationGas, uint128 pmPostOpGas)
        internal
        returns (PackedUserOperation memory op, bytes32 id)
    {
        SponsorshipPolicy memory p = _windowPolicy();
        id = registry.createPolicy(p);
        registry.authorizeUser(id, address(account), 0);
        registry.activatePolicy(id);
        bytes32 sid = stream.createStream(
            id, address(account), 1e12, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(id, address(account), sid);
        stream.setSpender(address(paymaster), true);
        paymaster.setPolicyAllowed(id, true);
        nft.mintEntitlement(address(account), 1, 1);
        vm.warp(block.timestamp + 70);
        registry.rolloverWindow(id);
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(sid);

        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        uint256[] memory values = new uint256[](2);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        bytes memory callData =
            abi.encodeWithSelector(bytes4(0x47e1da2a), dests, values, funcs);
        bytes memory pmData = abi.encodePacked(
            address(paymaster),
            pmVerificationGas,
            pmPostOpGas,
            abi.encode(id, uint48(block.timestamp + 900))
        );
        op = PackedUserOperation({
            sender: address(account),
            nonce: 0,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: pmData,
            signature: ""
        });
        bytes32 h = _userOpHash(op);
        reservation.reserve(h, id, address(account), WORST, sid, block.timestamp + 600);
    }

    /// @notice Canonical v0.7 `getUserOpHash` for a packed op (the
    ///         EntryPoint computes this internally; copied from
    ///         EntryPointInclusionTest).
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

    function _handleOps(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        entryPoint.handleOps(ops, payable(beneficiary));
    }

    /// @notice W1 — postOp isolation: validation gets 400k (plenty),
    ///         postOp gets exactly the 650k floor. If the window
    ///         first-op records land, the shipped 196k/30k stipends
    ///         already suffice in production (same-tx warming) and no
    ///         stipend raise is needed.
    function test_8515_realEP_windowFirstOp_postOpIsolated() public {
        (PackedUserOperation memory op, bytes32 id) = _windowOp(400_000, 650_000);
        _handleOps(op);
        emit log_named_uint("8515 realEP W1 userTxCount", registry.getUserTxCount(id, address(account)));
        emit log_named_uint("8515 realEP W1 remainingWindowTx", registry.getRemainingWindowTx(id, address(account)));
        emit log_named_uint("8515 realEP W1 userSpent", registry.getUserSpent(id, address(account)));
        assertEq(registry.getUserTxCount(id, address(account)), 1, "W1: window first-op recordSpend must land via handleOps");
        assertEq(registry.getRemainingWindowTx(id, address(account)), 4, "W1: window first-op must consume one window tx");
        assertGt(registry.getUserSpent(id, address(account)), 0, "W1: window first-op spend must be recorded");
    }

    /// @notice W2 — validation floor in production terms: validation
    ///         gets exactly the 300k SDK-default floor. If this fails
    ///         (op skipped, counts stay 0), the window validation
    ///         breach is production-real and must be fixed by cutting
    ///         validation cost.
    function test_8515_realEP_windowFirstOp_validationFloor300k() public {
        (PackedUserOperation memory op, bytes32 id) = _windowOp(300_000, 650_000);
        _handleOps(op);
        emit log_named_uint("8515 realEP W2 userTxCount", registry.getUserTxCount(id, address(account)));
        emit log_named_uint("8515 realEP W2 remainingWindowTx", registry.getRemainingWindowTx(id, address(account)));
        assertEq(registry.getUserTxCount(id, address(account)), 1, "W2: window first-op must validate at the 300k floor via handleOps");
        assertEq(registry.getRemainingWindowTx(id, address(account)), 4, "W2: window first-op must consume one window tx");
    }
}
