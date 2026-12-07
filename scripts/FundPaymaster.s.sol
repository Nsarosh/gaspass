// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {IEntryPointV07} from "../contracts/IEntryPointV07.sol";

/// @notice Minimal view of the canonical EntryPoint v0.7.0 deposit info.
/// @dev NOT part of the project's IEntryPointV07 (the project interface
///      covers only what the paymaster needs). getDepositInfo IS part of
///      the canonical EntryPoint v0.7.0 (ERC-4337) — used here read-only,
///      to verify a stake landed with the expected amount and delay.
interface IEntryPointDepositInfo {
    function getDepositInfo(address account)
        external
        view
        returns (
            uint256 deposit,
            bool staked,
            uint112 stake,
            uint32 unstakeDelaySec,
            uint48 withdrawTime
        );
}

/// @title FundPaymaster — fund a deployed GasPassPaymaster's EntryPoint deposit
/// @notice Phase 8.1 (blocker B10). Runs AFTER DeployGasPass + ConfigureGasPass.
///         Moves PHRS into the paymaster's EntryPoint deposit (the only
///         balance the EntryPoint charges) and, optionally, adds an
///         EntryPoint stake (some bundlers' reputation rules require a
///         staked paymaster).
///
///         PROCEDURE (the project's own funding path):
///           1. Transfer FUND_AMOUNT of PHRS to the paymaster (it accepts
///              native PHRS via receive()).
///           2. Call paymaster.depositToEntryPoint(FUND_AMOUNT), which
///              forwards it to entryPoint.depositTo(paymaster) and emits
///              DepositFunded. Anyone may deposit FOR a paymaster, but this
///              script uses the paymaster's own function so the funding is
///              visible in the paymaster's events.
///           3. Optionally call paymaster.addStake{value}(unstakeDelaySec)
///              with STAKE_AMOUNT (requires UNSTAKE_DELAY_SEC > 0).
///           4. Verify: entryPoint.balanceOf(paymaster) increased by
///              EXACTLY FUND_AMOUNT; when staking, getDepositInfo reports
///              staked == true with the exact stake and delay.
///
///         SAFETY PROPERTIES:
///           - The network safety gate runs FIRST (Atlantic Testnet,
///             chain ID 688689, canonical EntryPoint v0.7.0). The gate's
///             paymaster check [7] is enabled by setting PAYMASTER_ADDRESS
///             from the configured paymaster before the gate runs.
///           - The operator must be the paymaster OWNER (depositToEntryPoint
///             and addStake are onlyOwner); otherwise the script reverts
///             BEFORE any broadcast.
///           - The operator's balance is checked BEFORE broadcasting:
///             balance >= FUND_AMOUNT + STAKE_AMOUNT, else revert. (Gas is
///             extra; keep a reserve for it.)
///           - Funding is ADDITIVE and EXPLICIT: every run moves exactly
///             the amount in GASPASS_FUND_AMOUNT_WEI — re-running the script
///             funds AGAIN. That is deliberate (the amount is an explicit
///             operator instruction, not a target balance), and the pre/post
///             balances are logged so the operator can see it. There is no
///             "top up to X" mode, because a target-balance mode would hide
///             an unexpected drain.
///           - Amounts are WEI, always. A zero fund amount reverts. A stake
///             without an unstake delay reverts.
///           - No secrets: addresses and amounts only; signing via
///             Foundry's standard `--account` / `--sender` flow.
///
///         REQUIRED ENV:
///           GASPASS_ENTRYPOINT (gate)
///           PAYMASTER_ADDRESS — the deployed GasPassPaymaster
///           GASPASS_FUND_AMOUNT_WEI — PHRS to deposit, in wei (> 0)
///
///         OPTIONAL ENV:
///           GASPASS_STAKE_AMOUNT_WEI [0 = no stake] — PHRS to stake
///           GASPASS_UNSTAKE_DELAY_SEC [0] — unstake delay, seconds.
///             Required (> 0) when GASPASS_STAKE_AMOUNT_WEI > 0.
///
///         RUN (dry run first):
///           forge script scripts/FundPaymaster.s.sol --rpc-url pharos_atlantic
///           forge script scripts/FundPaymaster.s.sol --rpc-url pharos_atlantic \
///             --broadcast --account <testnet-only-account> --sender <paymaster-owner>
///         NOTE: the forge-script-vs-public-RPC limitation in
///         scripts/README.md applies here too (use an alternate Atlantic
///         RPC endpoint that accepts block-hash objects). AFTER funding,
///         record the new deposit in deployments/atlantic-testnet.json
///         (entryPointDepositWei) from this script's output.
contract FundPaymaster is GasPassDeployBase {
    /// @notice The operator is not the paymaster owner. Only the owner can
    ///         call depositToEntryPoint / addStake.
    error NotPaymasterOwner(address operator, address owner);

    /// @notice The operator's balance cannot cover the funding + stake.
    ///         Fund the operator account first (faucet — see the runbook).
    error InsufficientOperatorBalance(uint256 balance, uint256 required);

    /// @notice The fund amount is zero. Funding zero is a no-op that would
    ///         look like a successful run; require an explicit amount.
    error ZeroFundAmount();

    /// @notice A stake was requested without an unstake delay (or vice
    ///         versa). Both must be set together.
    error StakeNeedsUnstakeDelay();

    /// @notice The EntryPoint deposit did not increase by exactly the
    ///         funded amount. The funding transaction did not land as
    ///         expected — do not proceed.
    error DepositVerificationFailed(uint256 depositBefore, uint256 depositAfter, uint256 expected);

    /// @notice The EntryPoint stake does not match the requested stake and
    ///         delay after addStake.
    error StakeVerificationFailed();

    string internal constant FUND_AMOUNT_ENV = "GASPASS_FUND_AMOUNT_WEI";
    string internal constant STAKE_AMOUNT_ENV = "GASPASS_STAKE_AMOUNT_WEI";
    string internal constant UNSTAKE_DELAY_ENV = "GASPASS_UNSTAKE_DELAY_SEC";

    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address paymasterAddr = _requiredEnvAddress(PAYMASTER_ENV);

        uint256 fundAmount = vm.envUint(FUND_AMOUNT_ENV);
        uint256 stakeAmount = _envUintOr(STAKE_AMOUNT_ENV, 0);
        uint32 unstakeDelay = uint32(_envUintOr(UNSTAKE_DELAY_ENV, 0));

        if (fundAmount == 0) revert ZeroFundAmount();
        if (stakeAmount > 0 && unstakeDelay == 0) revert StakeNeedsUnstakeDelay();
        if (stakeAmount == 0 && unstakeDelay != 0) revert StakeNeedsUnstakeDelay();

        // Enable the gate's paymaster check [7] for the configured paymaster.
        // (PAYMASTER_ENV here is the gate's "PAYMASTER_ADDRESS", inherited
        // from NetworkSafetyGateLive — not the GASPASS_* deployment var.)
        vm.setEnv(PAYMASTER_ENV, _toHex(paymasterAddr));
        runFullGate(_resolveRpcUrl(), entryPoint);

        GasPassPaymaster paymaster = GasPassPaymaster(payable(paymasterAddr));
        IEntryPointV07 entryPointContract = IEntryPointV07(entryPoint);
        address operator = msg.sender;

        // ─── Pre-checks (read-only) ─────────────────────────────────────
        _requireCode(paymasterAddr, "GasPassPaymaster");
        require(
            address(paymaster.entryPoint()) == entryPoint, "paymaster entryPoint mismatch"
        );
        if (paymaster.owner() != operator) {
            revert NotPaymasterOwner(operator, paymaster.owner());
        }
        uint256 required = fundAmount + stakeAmount;
        if (operator.balance < required) {
            revert InsufficientOperatorBalance(operator.balance, required);
        }

        uint256 depositBefore = entryPointContract.balanceOf(paymasterAddr);
        console.log("[FUND] === GasPass paymaster funding ===");
        console.log("[FUND] paymaster:");
        console.log(paymasterAddr);
        console.log("[FUND] EntryPoint deposit before:");
        console.log(depositBefore);
        console.log("[FUND] funding amount (wei):");
        console.log(fundAmount);
        console.log("[FUND] stake amount (wei):");
        console.log(stakeAmount);

        vm.startBroadcast();

        // 1. PHRS to the paymaster (it accepts native PHRS via receive()).
        (bool ok,) = paymasterAddr.call{value: fundAmount}("");
        require(ok, "native transfer to paymaster failed");

        // 2. Paymaster forwards it to the EntryPoint deposit.
        paymaster.depositToEntryPoint(fundAmount);

        // 3. Optional stake (some bundlers require a staked paymaster).
        if (stakeAmount > 0) {
            paymaster.addStake{value: stakeAmount}(unstakeDelay);
        }

        vm.stopBroadcast();

        // ─── Post-checks (read-only): exact verification ────────────────
        uint256 depositAfter = entryPointContract.balanceOf(paymasterAddr);
        if (depositAfter != depositBefore + fundAmount) {
            revert DepositVerificationFailed(depositBefore, depositAfter, fundAmount);
        }
        console.log("[FUND] EntryPoint deposit after:");
        console.log(depositAfter);

        if (stakeAmount > 0) {
            (, bool staked, uint112 stake, uint32 delay,) =
                IEntryPointDepositInfo(entryPoint).getDepositInfo(paymasterAddr);
            if (!staked || stake != stakeAmount || delay != unstakeDelay) {
                revert StakeVerificationFailed();
            }
            console.log("[FUND] stake verified: staked, exact amount and delay.");
        }

        console.log("[FUND] === funding complete ===");
        console.log("[FUND] Record entryPointDepositWei in deployments/atlantic-testnet.json:");
        console.log(depositAfter);
    }
}
