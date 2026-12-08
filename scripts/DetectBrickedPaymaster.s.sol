// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";

/// @title DetectBrickedPaymaster — F-S1-1 (option (a)) brick monitor
/// @notice Phase 8.5.11, Sergeant 1. OFF-CHAIN ONLY — no contract
///         code is added or changed, no on-chain property is weakened,
///         and the paymaster bytecode / size is untouched.
///
///         WHAT IT DETECTS: the F-S1-1 brick. Any permissionless
///         direct `depositTo` into the EntryPoint for a paymaster
///         moves live `D` without moving the mediated ledger `E_p`
///         (`fundedTotal - settledSpent - withdrawnTotal +
///         ledgerAdjustment`). The two-sided validation check
///         (`-δ <= SHORT_obs <= H_halt`, `SHORT_obs = E_p - D_live
///         - prefund`, δ = 0.001 ether, H_halt = 0.06 ether) then
///         reverts every sponsored-op validation with
///         `UnaccountedSurplus`, and `rebaselineDeposit()` reverts
///         with the same error (a surplus above δ is never adoptable)
///         — so the unit is halted for that policy permanently.
///         See docs/F_S1_1_ACCEPTANCE.md for the full record.
///
///         HOW IT DETECTS IT: it reads the SAME quantities the
///         on-chain check reads, from the SAME paymaster:
///           * `shortObserved()` — the exact validation quantity at
///             prefund 0 (E_p - D_live). Classification uses this
///             value, not a re-derived one, so the detector cannot
///             disagree with validation about whether an op would halt.
///           * `FUNDING_DELTA()` / `FUNDING_HALT_BOUND()` — read
///             from the paymaster itself, never hard-coded here, so
///             the detector's band can never drift from the shipped
///             check's band. (δ and H_halt are NOT changed by this
///             work; they are read, not set.)
///           * `expectedDeposit()` / `getDeposit()` — reported alongside
///             so an operator can see E_p and D_live separately.
///
///         CLASSIFICATION (exact mirror of `_checkFundingLedger`
///         with prefund 0):
///           SHORT_obs < -δ            -> BrickedSurplus (F-S1-1 brick)
///           SHORT_obs > H_halt        -> HaltedShortfall (unaccounted
///                                        outflow; a halt, but NOT the
///                                        F-S1-1 donation brick)
///           -δ <= SHORT_obs <= H_halt -> Healthy
///         Note the boundaries are INCLUSIVE on the healthy side:
///         SHORT_obs == -δ and SHORT_obs == H_halt both validate
///         (the on-chain check reverts only on strict `< -δ` /
///         `> H_halt`). A direct deposit of exactly δ is therefore
///         healthy; δ + 1 wei is bricked. The test suite
///         (tests/regression/Phase8511BrickDetector.t.sol) pins both
///         boundaries, so an off-by-one detector fails loudly.
///
///         RUN (read-only; no broadcast, no transaction, $0):
///           GASPASS_PAYMASTER_ADDRESS=<paymaster> \
///             forge script scripts/DetectBrickedPaymaster.s.sol \
///             --rpc-url pharos_atlantic
///         Exit code is non-zero when the unit is bricked or halted
///         (so cron / alerting can key on it); set
///         GASPASS_BRICK_REPORT_ONLY=1 to log the verdict without
///         reverting. A healthy unit exits 0.
///
///         FALSE-POSITIVE SAFETY: a healthy unit (SHORT_obs == 0 in
///         a clean mediated-only flow) and an in-band gap
///         (|surplus| <= δ, e.g. a 0.0005 ether direct deposit) are
///         both reported Healthy — the same band validation itself
///         tolerates. The detector never flags a unit validation
///         would accept, and never clears a unit validation would
///         reject: it classifies the exact check value.
///
///         LIMITS: this is a point-in-time read. A brick can only be
///         caused by a direct deposit (or, on the shortfall side, by
///         unaccounted outflow); between polls a fresh direct deposit
///         can brick a unit that was healthy at the last poll. Run it
///         on a schedule (e.g. before every funding/top-up and on a
///         short interval while a policy is live) and ALSO watch the
///         EntryPoint `Deposited` event with no accompanying
///         `FundingLedgerUpdated` from the paymaster — that event
///         pair is the earliest tripwire (see the acceptance record).
///         The detector cannot distinguish an attacker's direct
///         deposit from the owner's own mistaken direct deposit
///         (U-1/U-2: `depositTo` carries no sender tag); it reports
///         the brick either way, which is the correct fail-closed
///         behaviour.
interface IBrickCheckPaymaster {
    function expectedDeposit() external view returns (int256);
    function getDeposit() external view returns (uint256);
    function shortObserved() external view returns (int256);
    function FUNDING_DELTA() external view returns (uint256);
    function FUNDING_HALT_BOUND() external view returns (uint256);
    function boundPolicyId() external view returns (bytes32);
    function paused() external view returns (bool);
}

/// @notice Pure/view classification of a paymaster's funding gap.
///         Kept as a library with internal functions so the Foundry
///         test suite can call `classify` directly (boundary tests)
///         and the script can call `detect` against a live paymaster
///         — one implementation, two callers, no drift between them.
library BrickDetector {
    enum Status {
        Healthy,
        BrickedSurplus,
        HaltedShortfall
    }

    struct Report {
        Status status;
        int256 shortObserved;
        int256 expectedDeposit;
        uint256 liveDeposit;
        uint256 delta;
        uint256 haltBound;
        bytes32 boundPolicyId;
        bool paused;
    }

    /// @notice Exact mirror of `GasPassPaymaster._checkFundingLedger`
    ///         at prefund 0. Strict inequalities on both sides:
    ///         `shortObs < -δ` bricks, `shortObs > H_halt` halts;
    ///         the band edges themselves are healthy.
    function classify(int256 shortObs, uint256 delta, uint256 haltBound)
        internal
        pure
        returns (Status)
    {
        if (shortObs < -int256(delta)) return Status.BrickedSurplus;
        if (shortObs > int256(haltBound)) return Status.HaltedShortfall;
        return Status.Healthy;
    }

    /// @notice Read a paymaster's funding state and classify it.
    ///         `shortObserved` is taken from the paymaster itself
    ///         (the exact validation quantity); `expectedDeposit`
    ///         and `getDeposit` are reported for the operator.
    ///         δ and H_halt are read from the paymaster, never
    ///         hard-coded.
    function detect(address paymaster) internal view returns (Report memory report) {
        IBrickCheckPaymaster pm = IBrickCheckPaymaster(paymaster);
        report.delta = pm.FUNDING_DELTA();
        report.haltBound = pm.FUNDING_HALT_BOUND();
        report.expectedDeposit = pm.expectedDeposit();
        report.liveDeposit = pm.getDeposit();
        report.shortObserved = pm.shortObserved();
        report.boundPolicyId = pm.boundPolicyId();
        report.paused = pm.paused();
        report.status = classify(report.shortObserved, report.delta, report.haltBound);
    }
}

/// @title DetectBrickedPaymaster (script entry point)
contract DetectBrickedPaymaster is Script {
    error MissingPaymasterAddress();
    error PaymasterHasNoCode(address paymaster);
    error PaymasterBricked(address paymaster, bytes32 policyId, int256 shortObserved, uint256 delta);
    error PaymasterHaltedShortfall(address paymaster, bytes32 policyId, int256 shortObserved, uint256 haltBound);

    function run() external view {
        address paymasterAddr = vm.envOr("GASPASS_PAYMASTER_ADDRESS", address(0));
        if (paymasterAddr == address(0)) revert MissingPaymasterAddress();
        if (paymasterAddr.code.length == 0) revert PaymasterHasNoCode(paymasterAddr);
        bool reportOnly = vm.envOr("GASPASS_BRICK_REPORT_ONLY", uint256(0)) != 0;

        BrickDetector.Report memory r = BrickDetector.detect(paymasterAddr);

        console.log("[BRICK] paymaster:");
        console.log(paymasterAddr);
        console.log("[BRICK] boundPolicyId:");
        console.logBytes32(r.boundPolicyId);
        console.log("[BRICK] paused:");
        console.log(r.paused);
        console.log("[BRICK] expectedDeposit E_p (wei, signed):");
        console.logInt(r.expectedDeposit);
        console.log("[BRICK] liveDeposit D_live (wei):");
        console.log(r.liveDeposit);
        console.log("[BRICK] SHORT_obs = E_p - D_live (wei, signed):");
        console.logInt(r.shortObserved);
        console.log("[BRICK] delta (wei):");
        console.log(r.delta);
        console.log("[BRICK] haltBound H_halt (wei):");
        console.log(r.haltBound);

        if (r.status == BrickDetector.Status.Healthy) {
            console.log("[BRICK] VERDICT: HEALTHY - SHORT_obs inside [-delta, H_halt]; validation accepts ops.");
            return;
        }
        if (r.status == BrickDetector.Status.BrickedSurplus) {
            console.log("[BRICK] VERDICT: BRICKED (F-S1-1) - unattributed surplus above delta.");
            console.log("[BRICK] Sponsored ops for this policy HALT (UnaccountedSurplus).");
            console.log("[BRICK] Do NOT attempt rebaselineDeposit(): it reverts on this gap.");
            console.log("[BRICK] Recover per docs/F_S1_1_REDEPLOY_RECOVERY.md (drain attributed float, deploy a fresh unit).");
            if (!reportOnly) {
                revert PaymasterBricked(paymasterAddr, r.boundPolicyId, r.shortObserved, r.delta);
            }
            return;
        }
        console.log("[BRICK] VERDICT: HALTED (shortfall) - unaccounted outflow above H_halt.");
        console.log("[BRICK] This is NOT the F-S1-1 donation brick; investigate the outflow before any recovery.");
        if (!reportOnly) {
            revert PaymasterHaltedShortfall(paymasterAddr, r.boundPolicyId, r.shortObserved, r.haltBound);
        }
    }
}
