// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation} from "../contracts/IEntryPointV07.sol";

/// @notice Phase 8.5.65 S2 (I1 realised side) — wire ONE paymaster unit
///         on Anvil so a REAL UserOp can be submitted through the real
///         EntryPoint v0.7.0. Mirrors the forge rig
///         (tests/regression/Phase8518R23PauseFix.t.sol setUp +
///         _linkOwnerStream) exactly: same policy caps, same stream
///         rate/cap, same paymasterAndData gas floors (300k / 650k).
///
///         Modes (S2_REUSE=false/true, S2_POLICY2=false/true):
///           create — deploy sender account + MockTarget, create the
///             FIRST policy on the registry (asserts it equals
///             defender.policyId()), authorize the sender, activate,
///             allowlist on THIS paymaster, create the stream
///             (start = now-100s, rate 0.001 ether/s, cap 10 ether),
///             authorize the paymaster as spender, link the stream,
///             checkpoint (accrued 0.1 ether).
///           reuse  — reuse S2_SENDER / S2_TARGET / S2_POLICY_ID /
///             S2_STREAM_ID; only authorize THIS paymaster as spender,
///             link the stream, allowlist the policy, checkpoint.
///             KNOWN-BROKEN for a second paymaster: policies are
///             paymaster-bound (setPolicyAllowed reverts
///             WrongPaymasterBound) and streams are policy-bound
///             (StreamPolicyMismatch). Do NOT use reuse for paymaster 2.
///           policy2 — reuse S2_SENDER / S2_TARGET; create a FRESH
///             policy bound to THIS paymaster (asserts it equals
///             defender.policyId(), the next id) + a FRESH stream
///             bound to that policy, authorize/activate/allowlist/
///             link/checkpoint. This is the correct mode for paymaster 2.
///
///         Funding is NOT done here — run scripts/FundPaymaster.s.sol
///         after wiring (it verifies the deposit exactly).
///         Broadcast sender must be the paymaster/controller owner
///         (the Anvil admin account).
contract S2RealisedAccount {
    /// @dev Same semantics as the forge rig's S1Account: the signature
    ///      is never verified; missing prefund is paid from the
    ///      account's own balance (0 for a sponsored op).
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

    /// @dev Accept native funds (the wire script funds the account with
    ///      a plain transfer; the forge rig uses vm.deal instead, which
    ///      needs no receive function).
    receive() external payable {}
}

/// @dev Minimal call target: foo() records one call (mirrors
///      tests/helpers/GasPassHarness.sol MockTarget.foo).
contract S2MockTarget {
    uint256 public value;

    function foo() external {
        value += 1;
    }

    function bar(uint256 x) external {
        value += x;
    }
}

contract S2WireUnit is Script {
    error LocalOnlyScript(uint256 chainId);

    /// @dev A-Z audit S1 (F3): local-anvil-only script — revert on any
    ///      other chain BEFORE env reads / broadcast, so an accidental
    ///      --broadcast against Atlantic (688689) or mainnet cannot
    ///      deploy mocks, wire/fund a unit, or submit a UserOp.
    function _requireLocalChain() internal view {
        if (block.chainid != 31337) revert LocalOnlyScript(block.chainid);
    }

    function run() external {
        _requireLocalChain();
        bool reuse = vm.envBool("S2_REUSE");
        bool policy2 = vm.envBool("S2_POLICY2");
        address paymasterAddr = vm.envAddress("S2_PAYMASTER");
        address streamAddr = vm.envAddress("S2_STREAM");
        vm.startBroadcast();
        (address sender, address target, bytes32 policyId, bytes32 streamId) =
            policy2 ? _policy2(paymasterAddr, streamAddr)
            : reuse ? _reuse(paymasterAddr, streamAddr) : _create(paymasterAddr, streamAddr);
        GasStreamController(streamAddr).checkpointStream(streamId);
        vm.stopBroadcast();

        uint256 accrued = GasStreamController(streamAddr).accruedQuota(streamId);
        console.log("S2_WIRE OK");
        console.log("S2_WIRE SENDER:");
        console.log(sender);
        console.log("S2_WIRE TARGET:");
        console.log(target);
        console.log("S2_WIRE POLICY:");
        console.logBytes32(policyId);
        console.log("S2_WIRE STREAM:");
        console.logBytes32(streamId);
        console.log("S2_WIRE ACCRUED_QUOTA_WEI:");
        console.log(accrued);
        console.log("S2_WIRE PAYMASTER:");
        console.log(paymasterAddr);
    }

    function _create(address paymasterAddr, address streamAddr)
        internal
        returns (address sender, address target, bytes32 policyId, bytes32 streamId)
    {
        (sender, target, policyId) = _createPolicy(paymasterAddr);
        streamId = _createStream(policyId, sender, paymasterAddr, streamAddr);
    }

    function _createPolicy(address paymasterAddr)
        internal
        returns (address sender, address target, bytes32 policyId)
    {
        sender = address(new S2RealisedAccount());
        target = address(new S2MockTarget());
        (bool ok,) = payable(sender).call{value: 5 ether}("");
        require(ok, "fund sender failed");
        bytes32 expectedPolicy = SelfDefendingController(vm.envAddress("S2_DEFENDER")).policyId();
        policyId = GasPassRegistry(vm.envAddress("S2_REGISTRY")).createPolicy(_defaultPolicy(paymasterAddr, target));
        require(policyId == expectedPolicy, "first policy must equal defender.policyId()");
        GasPassRegistry(vm.envAddress("S2_REGISTRY")).authorizeUser(policyId, sender, 0);
        GasPassRegistry(vm.envAddress("S2_REGISTRY")).activatePolicy(policyId);
        GasPassPaymaster(payable(paymasterAddr)).setPolicyAllowed(policyId, true);
    }

    function _createStream(bytes32 policyId, address sender, address paymasterAddr, address streamAddr)
        internal
        returns (bytes32 streamId)
    {
        uint256 start = block.timestamp - 100;
        uint256 end = block.timestamp + 1 days;
        streamId = GasStreamController(streamAddr).createStream(policyId, sender, 0.001 ether, 10 ether, start, end);
        GasStreamController(streamAddr).setSpender(paymasterAddr, true);
        GasPassPaymaster(payable(paymasterAddr)).setStream(policyId, sender, streamId);
    }

    /// @dev Second-paymaster wiring: fresh policy bound to THIS
    ///      paymaster + fresh stream bound to THAT policy, reusing the
    ///      sender/target from wire 1. (Policies are paymaster-bound
    ///      and streams are policy-bound; reusing policy 1 / stream 1
    ///      on paymaster 2 reverts WrongPaymasterBound, proven live
    ///      2026-12-10 in run 5 wire2.)
    function _policy2(address paymasterAddr, address streamAddr)
        internal
        returns (address sender, address target, bytes32 policyId, bytes32 streamId)
    {
        sender = vm.envAddress("S2_SENDER");
        target = vm.envAddress("S2_TARGET");
        // NOTE: defender.policyId() is FIXED to policy 1 (the defender's
        // bound policy) — it is NOT the "next" id, so it cannot predict
        // policy 2. The authoritative id is createPolicy's return value;
        // verify the binding by reading the policy back instead.
        policyId = GasPassRegistry(vm.envAddress("S2_REGISTRY")).createPolicy(_defaultPolicy(paymasterAddr, target));
        require(policyId != bytes32(0), "policy 2 id must be non-zero");
        require(policyId != vm.envBytes32("S2_POLICY_ID"), "policy 2 must differ from policy 1");
        require(
            GasPassRegistry(vm.envAddress("S2_REGISTRY")).getPolicy(policyId).paymaster == paymasterAddr,
            "policy 2 must be bound to this paymaster"
        );
        GasPassRegistry(vm.envAddress("S2_REGISTRY")).authorizeUser(policyId, sender, 0);
        GasPassRegistry(vm.envAddress("S2_REGISTRY")).activatePolicy(policyId);
        uint256 start = block.timestamp - 100;
        uint256 end = block.timestamp + 1 days;
        streamId = GasStreamController(streamAddr).createStream(policyId, sender, 0.001 ether, 10 ether, start, end);
        GasStreamController(streamAddr).setSpender(paymasterAddr, true);
        GasPassPaymaster(payable(paymasterAddr)).setStream(policyId, sender, streamId);
        GasPassPaymaster(payable(paymasterAddr)).setPolicyAllowed(policyId, true);
    }

    function _reuse(address paymasterAddr, address streamAddr)
        internal
        returns (address sender, address target, bytes32 policyId, bytes32 streamId)
    {
        sender = vm.envAddress("S2_SENDER");
        target = vm.envAddress("S2_TARGET");
        policyId = vm.envBytes32("S2_POLICY_ID");
        streamId = vm.envBytes32("S2_STREAM_ID");
        GasStreamController(streamAddr).setSpender(paymasterAddr, true);
        GasPassPaymaster(payable(paymasterAddr)).setStream(policyId, sender, streamId);
        GasPassPaymaster(payable(paymasterAddr)).setPolicyAllowed(policyId, true);
    }

    /// @dev Forge rig _defaultPolicy values (Phase8518R23PauseFix):
    ///      sponsor = msg.sender (admin), maxGasPerTx 500k, component
    ///      caps 500k/500k/500k, maxSpendPerTx 1 ether, perUserCap
    ///      10 ether, sponsorBudget 100 ether, no caps/windows/expiry,
    ///      no entitlement token, no reservation requirement.
    function _defaultPolicy(address paymasterAddr, address target)
        internal
        view
        returns (SponsorshipPolicy memory policy)
    {
        address[] memory targets = new address[](1);
        targets[0] = target;
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = S2MockTarget.foo.selector;
        selectors[1] = S2MockTarget.bar.selector;
        policy = SponsorshipPolicy({
            policyId: bytes32(0),
            sponsor: msg.sender,
            paymaster: paymasterAddr,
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
}
