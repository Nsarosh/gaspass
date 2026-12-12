// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {IEntryPointV07, PackedUserOperation} from "../contracts/IEntryPointV07.sol";
import {S2MockTarget} from "./S2WireUnit.s.sol";

/// @notice Minimal nonce read against the canonical EntryPoint
///         (NonceManager). Same shape as the forge rig's
///         INonceManagerS1.
interface INonceManagerS2 {
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// @notice Phase 8.5.65 S2 (I1 realised side) — submit ONE real UserOp
///         through the real EntryPoint v0.7.0 on Anvil. The op is built
///         exactly like the forge rig's _buildVictimOp
///         (tests/regression/Phase8518R23PauseFix.t.sol): execute the
///         MockTarget.foo() call, 100k/100k account gas, 20k
///         preVerificationGas, paymasterAndData = paymaster |
///         300_000 verification | 650_000 postOp |
///         abi.encode(policyId, validUntil), empty signature (the
///         S2RealisedAccount never verifies one).
///
///         Pre-state is logged BEFORE the broadcast; post-state is read
///         by the driver with `cast` after the receipt lands (script
///         post-broadcast reads are simulation state, not chain state).
///         The handleOps tx hash comes from the broadcast artifact.
contract S2SubmitUserOp is Script {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;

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
        address paymasterAddr = vm.envAddress("S2_PAYMASTER");
        address sender = vm.envAddress("S2_SENDER");
        (PackedUserOperation memory op, bytes32 userOpHash, uint48 validUntil) = _buildOp(paymasterAddr, sender);
        _logPre(paymasterAddr, sender, userOpHash, validUntil, op.nonce);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.startBroadcast();
        IEntryPointV07(ENTRYPOINT).handleOps(ops, payable(vm.envAddress("S2_BENEFICIARY")));
        vm.stopBroadcast();
        console.log("S2_SUBMIT SENT");
    }

    function _buildOp(address paymasterAddr, address sender)
        internal
        view
        returns (PackedUserOperation memory op, bytes32 userOpHash, uint48 validUntil)
    {
        uint256 fee = vm.envUint("S2_FEE_PER_GAS");
        validUntil = uint48(block.timestamp + 900);
        op = PackedUserOperation({
            sender: sender,
            nonce: INonceManagerS2(ENTRYPOINT).getNonce(sender, 0),
            initCode: "",
            callData: _victimCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(fee) << 128) | fee),
            paymasterAndData: _pmData(paymasterAddr, validUntil),
            signature: ""
        });
        userOpHash = _userOpHash(op);
    }

    function _victimCalldata() internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            bytes4(0xb61d27f6),
            vm.envAddress("S2_TARGET"),
            uint256(0),
            abi.encodeWithSelector(S2MockTarget.foo.selector)
        );
    }

    function _pmData(address paymasterAddr, uint48 validUntil) internal view returns (bytes memory) {
        return abi.encodePacked(
            paymasterAddr, uint128(300_000), uint128(650_000), abi.encode(vm.envBytes32("S2_POLICY_ID"), validUntil)
        );
    }

    function _logPre(address paymasterAddr, address sender, bytes32 userOpHash, uint48 validUntil, uint256 nonce)
        internal
        view
    {
        console.log("S2_SUBMIT PRE");
        console.log("S2_SUBMIT USEROP_HASH:");
        console.logBytes32(userOpHash);
        console.log("S2_SUBMIT NONCE:");
        console.log(nonce);
        console.log("S2_SUBMIT FEE_WEI_PER_GAS:");
        console.log(vm.envUint("S2_FEE_PER_GAS"));
        console.log("S2_SUBMIT VALID_UNTIL:");
        console.log(validUntil);
        _logPreState(paymasterAddr, sender);
    }

    function _logPreState(address paymasterAddr, address sender) internal view {
        bytes32 policyId = vm.envBytes32("S2_POLICY_ID");
        bytes32 streamId = vm.envBytes32("S2_STREAM_ID");
        console.log("S2_SUBMIT DEP_BEFORE_WEI:");
        console.log(IEntryPointV07(ENTRYPOINT).balanceOf(paymasterAddr));
        console.log("S2_SUBMIT SETTLED_SPENT_BEFORE_WEI:");
        console.log(GasPassPaymaster(payable(paymasterAddr)).settledSpent());
        console.log("S2_SUBMIT SHORT_BEFORE_WEI:");
        console.log(GasPassPaymaster(payable(paymasterAddr)).shortObserved());
        console.log("S2_SUBMIT REG_BEFORE_WEI:");
        console.log(GasPassRegistry(vm.envAddress("S2_REGISTRY")).getUserSpent(policyId, sender));
        console.log("S2_SUBMIT STREAM_SPENT_BEFORE_WEI:");
        console.log(GasStreamController(vm.envAddress("S2_STREAM")).getStream(streamId).spent);
        console.log("S2_SUBMIT ACCRUED_QUOTA_WEI:");
        console.log(GasStreamController(vm.envAddress("S2_STREAM")).accruedQuota(streamId));
        console.log("S2_SUBMIT TARGET_VALUE_BEFORE:");
        console.log(S2MockTarget(vm.envAddress("S2_TARGET")).value());
        console.log("S2_SUBMIT BENEFICIARY_BEFORE_WEI:");
        console.log(vm.envAddress("S2_BENEFICIARY").balance);
    }

    /// @dev Same packing as the forge rig's _userOpHash.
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
}
