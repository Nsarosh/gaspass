// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockEntryPoint - adversarial EntryPoint double for the REAL
///         GasPassPaymaster (Phase 8.5.25, Sergeant 2)
/// @notice Drives the detector against the GENUINE paymaster reads
///         (expectedDeposit / getDeposit / shortObserved /
///         FUNDING_DELTA / FUNDING_HALT_BOUND) instead of S1's
///         MockPaymaster. The ledger starts at zero (fundedTotal = 0),
///         so SHORT_obs = -balanceOf: the balance alone drives
///         HEALTHY (balance <= delta) vs BRICKED (balance > delta).
///
///         MODES (setMode):
///           0 NORMAL   - balanceOf returns `balance` (settable).
///           1 GAS_BURN - balanceOf burns > 30,000 gas before returning.
///             The real shortObserved() reads balanceOf with a 30,000-gas
///             cap (VALIDATION_ENTRYPOINT_CALL_GAS), so it REVERTS, while
///             the detector's own getDeposit() (uncapped) SUCCEEDS. The
///             detector must report UNKNOWN, never a classification.
///           2 GASLEFT  - balanceOf returns `balanceA` when called with a
///             small gas budget (the gas-capped read inside
///             shortObserved) and `balanceB` otherwise (the detector's
///             direct getDeposit call). The two reads DISAGREE, so the
///             detector's independent recomputation (E_p - D_live vs
///             shortObserved) must fire -> UNKNOWN (INCONSISTENT).
///             This is the exact inconsistency class the recomputation
///             check exists for, exercised against the real contract.
///
///         depositTo / withdrawTo are no-op stubs (the detector never
///         triggers funding flows; SHORT is driven purely by balanceOf).
///         getDepositInfo is intentionally NOT implemented: nothing in
///         this test calls it, and a stub would hide a real revert.
contract MockEntryPoint {
    uint256 public balance;
    uint256 public balanceA;
    uint256 public balanceB;
    uint256 public mode; // 0 normal, 1 gas-burn, 2 gasleft-discriminated

    function setBalance(uint256 _balance) external {
        balance = _balance;
    }

    function setSplitBalances(uint256 _a, uint256 _b) external {
        balanceA = _a;
        balanceB = _b;
    }

    function setMode(uint256 _mode) external {
        require(_mode <= 2, "bad mode");
        mode = _mode;
    }

    function balanceOf(address) external view returns (uint256) {
        if (mode == 1) {
            // Burn comfortably more than the 30,000-gas cap the real
            // shortObserved() imposes, WITHOUT growing memory (a
            // memory-growing loop would OOG the uncapped call too and
            // hide the asymmetry). Fixed 64-byte scratch: ~60 gas per
            // iteration, 2,000 iterations ~= 120k gas.
            assembly {
                let x := 0x1234
                for { let i := 0 } lt(i, 2000) { i := add(i, 1) } {
                    mstore(0, x)
                    mstore(32, i)
                    x := keccak256(0, 64)
                }
            }
            return balance;
        }
        if (mode == 2) {
            // The gas-capped call inside shortObserved() arrives with
            // <= 30,000 gas left; a direct eth_call arrives with millions.
            if (gasleft() < 1_000_000) return balanceA;
            return balanceB;
        }
        return balance;
    }

    function depositTo(address) external payable {}

    function withdrawTo(address payable, uint256) external {}
}
