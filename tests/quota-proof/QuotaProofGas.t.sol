// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {QuotaProofHarness} from "./QuotaProofHarness.t.sol";
import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title QuotaProofGas - Phase 8.5.78, Feature 5 (S3)
/// @notice Gas benchmarks for the quota-proof paths: reservation
///         lifecycle calls, validate/postOp with and without a
///         reservation, and the quota read path. Numbers are printed
///         with `emit log` and also recorded by forge's gas reporter
///         (`forge test --match-path tests/quota-proof/QuotaProofGas.t.sol --gas-report`).
///         Baseline comparison (8.5.66, tests/gas/ReservationGas.t.sol)
///         is in GAS_BENCHMARK_REPORT.md - this file measures the same
///         operations on the 8.5.78 tree so the delta is apples-to-apples.
/// @dev Local simulations only.
contract QuotaProofGasTest is QuotaProofHarness {
    bytes32 internal policyId;

    function setUp() public {
        qpSetUp();
        policyId = createActivePolicy(user);
    }

    function _gasReserve(bytes32 h, uint256 amount) internal returns (uint256 used) {
        uint256 g0 = gasleft();
        reservation.reserve(h, policyId, user, amount, bytes32(0), block.timestamp + 600);
        used = g0 - gasleft();
    }

    function test_gas_qp_reserve_firstWrite() public {
        uint256 used = _gasReserve(keccak256("gas-1"), QP_WORST);
        emit log_named_uint("GAS reserve (first write)", used);
    }

    function test_gas_qp_reserve_secondWrite() public {
        _gasReserve(keccak256("gas-1"), QP_WORST);
        uint256 used = _gasReserve(keccak256("gas-2"), QP_WORST);
        emit log_named_uint("GAS reserve (second write, warm aggregates)", used);
    }

    function test_gas_qp_markValidated() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        uint256 g0 = gasleft();
        reservation.markValidated(h);
        emit log_named_uint("GAS markValidated", g0 - gasleft());
    }

    function test_gas_qp_release() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        uint256 g0 = gasleft();
        reservation.release(h);
        emit log_named_uint("GAS release", g0 - gasleft());
    }

    function test_gas_qp_releaseAll10() public {
        bytes32[] memory hs = new bytes32[](10);
        for (uint256 i = 0; i < 10; i++) {
            hs[i] = keccak256(abi.encode("gas-all", i));
            _gasReserve(hs[i], 0.0001 ether);
        }
        uint256 g0 = gasleft();
        reservation.releaseAll(hs);
        emit log_named_uint("GAS releaseAll (10 holds)", g0 - gasleft());
    }

    function test_gas_qp_releaseExpired() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        vm.warp(block.timestamp + 601);
        uint256 g0 = gasleft();
        reservation.releaseExpired(h);
        emit log_named_uint("GAS releaseExpired", g0 - gasleft());
    }

    function test_gas_qp_settleDirect() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        uint256 g0 = gasleft();
        vm.prank(address(paymaster));
        reservation.settle(h, QP_SETTLED);
        emit log_named_uint("GAS settle (direct, paymaster caller)", g0 - gasleft());
    }

    function test_gas_qp_validateWithReservation() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        uint256 g0 = gasleft();
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h);
        emit log_named_uint("GAS validatePaymasterUserOp (with reservation)", g0 - gasleft());
    }

    function test_gas_qp_validateWithoutReservation() public {
        uint256 g0 = gasleft();
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("gas-1"));
        emit log_named_uint("GAS validatePaymasterUserOp (no reservation)", g0 - gasleft());
    }

    function test_gas_qp_postOpWithReservation() public {
        bytes32 h = keccak256("gas-1");
        _gasReserve(h, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h);
        uint256 g0 = gasleft();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        emit log_named_uint("GAS postOp (with reservation)", g0 - gasleft());
    }

    function test_gas_qp_postOpWithoutReservation() public {
        (bytes memory ctx,) =
            validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, keccak256("gas-1"));
        uint256 g0 = gasleft();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        emit log_named_uint("GAS postOp (no reservation)", g0 - gasleft());
    }

    function test_gas_qp_quotaReads() public {
        uint256 g0 = gasleft();
        registry.getRemainingQuota(policyId, user);
        uint256 q = g0 - gasleft();
        g0 = gasleft();
        registry.getRemainingBudget(policyId);
        uint256 b = g0 - gasleft();
        g0 = gasleft();
        registry.getRemainingDailySpend(policyId, user);
        uint256 d = g0 - gasleft();
        g0 = gasleft();
        reservation.reservedFor(policyId, user);
        uint256 r = g0 - gasleft();
        g0 = gasleft();
        reservation.reservedForExcluding(policyId, user, keccak256("gas-1"));
        uint256 e = g0 - gasleft();
        emit log_named_uint("GAS getRemainingQuota (view)", q);
        emit log_named_uint("GAS getRemainingBudget (view)", b);
        emit log_named_uint("GAS getRemainingDailySpend (view)", d);
        emit log_named_uint("GAS reservedFor (view)", r);
        emit log_named_uint("GAS reservedForExcluding (view)", e);
    }

    function test_gas_qp_fullSponsoredOpWithReservation() public {
        bytes32 h = keccak256("gas-1");
        uint256 gReserve = _gasReserve(h, QP_WORST);
        uint256 g0 = gasleft();
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h);
        uint256 gValidate = g0 - gasleft();
        g0 = gasleft();
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        uint256 gPostOp = g0 - gasleft();
        emit log_named_uint("GAS full op: reserve", gReserve);
        emit log_named_uint("GAS full op: validate", gValidate);
        emit log_named_uint("GAS full op: postOp", gPostOp);
        emit log_named_uint("GAS full op: TOTAL", gReserve + gValidate + gPostOp);
    }
}
