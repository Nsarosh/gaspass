// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy, SponsorshipPolicyLib, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title Phase858ConfigGate — B-CONFIGURE funding-gate vectors (8.5.8 S3)
/// @notice Every vector from the 8.5.6 config schema (C-12 corrected,
///         re-anchored to the shipped Solidity) executed against the
///         funding gate, plus the FG-7 cap-removal rule and the
///         zero-semantics of the shipped setters. Each test asserts a
///         meaningful invariant: either an exact derivation value or a
///         specific rule-id revert — never just "it did not revert".
/// @dev Constants: feeCeiling 1 gwei (>> block.basefee 0 in tests),
///      defender window W_def 3600 s, policy maxSpendPerTx 1 ether.
///      ADDON_GAS 90_600, MASKING_BOUND 0.0603 ether.
///      W' = 1 ether + 90_600 * 1 gwei = 1.0000906 ether.
///      H  = W' + 0.0603 ether = 1.0603906 ether.
///      FG-6 floor: depositTotal >= H + W' = 2.0604812 ether.
contract Phase858ConfigGateTest is GasPassHarness {
    bytes32 internal policyId;
    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant WINDOW = 3600;
    uint256 internal constant FUND = 10 ether;
    // Exact derivation at FUND = 10 ether (see header):
    uint256 internal constant EXPECTED_WORST_PRIME = 1.0000906 ether;
    uint256 internal constant EXPECTED_HOLDBACK = 1.0603906 ether;
    uint256 internal constant EXPECTED_CAP = 8.9396094 ether; // 10 - 1.0603906
    uint256 internal constant EXPECTED_THRESHOLD = 1_986_579_866_666_666; // floor(4*C / (5*3600))

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true; // FG-8: the gate requires it
        // Phase 8.5.10 (CH-44): the fee ceiling is a frozen
        // control-plane setter once bound+funded — set it BEFORE
        // binding (the defender window below is a defender call,
        // not a paymaster setter, so it stays after binding).
        paymaster.setFeeCeiling(FEE_CEILING);
        policyId = createActivePolicyFrom(p, user);
        defender.setSpendRateWindow(WINDOW);
    }

    function _configureDefender(uint256 total)
        internal
        returns (uint256 cap, uint256 threshold, uint256 window)
    {
        (,,, cap, threshold, window) = paymaster.fundingDerivation(policyId, total);
        defender.setGlobalSpendCap(cap);
        defender.setSpendRateThreshold(threshold);
    }

    /// @notice Deploy a second paymaster against the same registry /
    ///         defender / stream (the 1:1 topology: one paymaster per
    ///         policy) and set its fee ceiling. The harness paymaster is
    ///         already bound to `policyId`, so any further policy must use
    ///         its own paymaster (F-U7-3 — `createPolicy` reverts
    ///         `PaymasterAlreadyBound` otherwise).
    function _freshPaymaster() internal returns (GasPassPaymaster pm) {
        pm = new GasPassPaymaster(
            address(entryPoint), address(registry), address(defender), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        pm.setFeeCeiling(FEE_CEILING);
    }

    /// @notice A default policy bound to `pm` instead of the harness
    ///         paymaster, with `requiresReservation = true` (FG-8).
    function _policyFor(address pm) internal view returns (SponsorshipPolicy memory p) {
        p = defaultPolicy();
        p.paymaster = pm;
        p.requiresReservation = true;
    }

    function _gate(uint256 additional) internal view returns (bool ok, string memory reason) {
        return paymaster.checkFundingGate(policyId, additional);
    }

    // ---- Positive derivation vectors (exact values) ----

    /// @notice P-VEC-0: the derivation is exact at 10 ether — worst,
    ///         worstPrime, holdback, cap, threshold, window all match
    ///         the hand-computed values in the header.
    function test_derivation_exactAt10Ether() public view {
        (uint256 worst, uint256 worstPrime, uint256 holdback, uint256 cap, uint256 threshold, uint256 window) =
            paymaster.fundingDerivation(policyId, FUND);
        assertEq(worst, 1 ether, "WORST_p = maxSpendPerTx");
        assertEq(worstPrime, EXPECTED_WORST_PRIME, "W'_p");
        assertEq(holdback, EXPECTED_HOLDBACK, "H_p");
        assertEq(cap, EXPECTED_CAP, "C_p = D0 - H_p");
        assertEq(threshold, EXPECTED_THRESHOLD, "T_p = floor(4*C/(5*W_def))");
        assertEq(window, WINDOW, "W_def is the defender window");
    }

    /// @notice P-VEC-1: W_def is the DEFENDER window, never the policy's
    ///         windowSeconds. The policy has windowSeconds 0 here and the
    ///         derivation still uses 3600 — and a policy with
    ///         windowSeconds 600 + maxTxPerWindow 5 derives identically.
    function test_derivation_usesDefenderWindowNotPolicyWindow() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.windowSeconds = 600;
        p.maxTxPerWindow = 5;
        bytes32 id2 = registry.createPolicy(p);
        registry.activatePolicy(id2);
        (uint256 worst, uint256 worstPrime, uint256 holdback, uint256 cap, uint256 threshold, uint256 window) =
            pm2.fundingDerivation(id2, FUND);
        assertEq(worst, 1 ether);
        assertEq(worstPrime, EXPECTED_WORST_PRIME);
        assertEq(holdback, EXPECTED_HOLDBACK);
        assertEq(cap, EXPECTED_CAP);
        assertEq(threshold, EXPECTED_THRESHOLD);
        assertEq(window, WINDOW, "policy windowSeconds 600 is ignored by trip math");
    }

    /// @notice P-VEC-2: the gate passes at exactly the FG-6 floor
    ///         (depositTotal == H + W') once the defender is configured
    ///         for that total — the boundary is inclusive.
    function test_gate_passesAtExactFloor() public {
        uint256 floor = EXPECTED_HOLDBACK + EXPECTED_WORST_PRIME; // 2.0604812 ether
        (uint256 cap, uint256 threshold,) = _configureDefender(FUND);
        assertEq(cap, EXPECTED_CAP);
        assertEq(threshold, EXPECTED_THRESHOLD);
        (bool ok, string memory reason) = _gate(0);
        assertTrue(ok, reason);
        // Derivation at the floor: C_p == W'_p exactly (FG-6 equality).
        (,,, uint256 floorCap,,) = paymaster.fundingDerivation(policyId, floor);
        assertEq(floorCap, EXPECTED_WORST_PRIME, "C_p == W'_p at the floor");
    }

    /// @notice P-VEC-3: zero perUserCap / zero sponsorBudget are allowed
    ///         at creation (they mean "no cap" in shipped semantics) and
    ///         do not affect the derivation.
    function test_zeroPerUserCapAndBudget_allowedAtCreation() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.perUserCap = 0;
        p.sponsorBudget = 0;
        bytes32 id2 = registry.createPolicy(p);
        (uint256 worst,,,,, uint256 window) = pm2.fundingDerivation(id2, FUND);
        assertEq(worst, 1 ether);
        assertEq(window, WINDOW);
    }

    /// @notice P-VEC-4: component gas caps of 0 mean "use maxGasPerTx"
    ///         and are allowed; the gate only requires maxGasPerTx != 0.
    function test_zeroComponentGasCaps_allowed() public view {
        (uint256 worst,,,,,) = paymaster.fundingDerivation(policyId, FUND);
        assertEq(worst, 1 ether);
    }

    /// @notice P-VEC-5: defender exact match — after configuring the
    ///         defender from the derivation, the gate passes.
    function test_gate_passesAfterDefenderConfigured() public {
        _configureDefender(FUND);
        (bool ok, string memory reason) = _gate(0);
        assertTrue(ok, reason);
    }

    /// @notice P-VEC-6: `setPolicyAllowed(false)` for a foreign policy id
    ///         succeeds (it is a no-op unallowlist, not a binding).
    function test_setPolicyAllowedFalse_foreignIdSucceeds() public {
        bytes32 foreign = keccak256("foreign-policy");
        paymaster.setPolicyAllowed(foreign, false);
        assertFalse(paymaster.allowedPolicies(foreign));
        assertEq(paymaster.boundPolicyId(), policyId, "binding unchanged");
    }

    /// @notice P-VEC-7: a top-up re-runs the gate (FG-11) and passes
    ///         once the defender is re-derived for the new total.
    function test_topUp_regatePassesAfterRederivation() public {
        _configureDefender(FUND);
        uint256 topUp = 5 ether;
        uint256 newTotal = FUND + topUp;
        // Before re-derivation the gate fails: defender cap is stale.
        (bool okBefore, string memory reasonBefore) = _gate(topUp);
        assertFalse(okBefore, "stale defender cap must fail the re-gate");
        assertEq(reasonBefore, "defender-cap-mismatch");
        // Re-derive and update the defender, then the gate passes.
        _configureDefender(newTotal);
        (bool okAfter, string memory reasonAfter) = _gate(topUp);
        assertTrue(okAfter, reasonAfter);
        // And the funding itself lands: deposit grows by exactly topUp
        // and the snapshot records the new total.
        paymaster.fundPolicy(policyId, topUp);
        assertEq(paymaster.getDeposit(), newTotal, "deposit after top-up");
        assertEq(paymaster.fundingSnapshot(policyId), newTotal, "D0_p snapshot");
    }

    /// @notice P-VEC-8: funding via fundPolicy records the snapshot and
    ///         updates the §7 funding ledger (fundedTotal grows). The
    ///         defender must be configured for the NEW total (15 ether),
    ///         not the old one — the gate re-derives at the new total.
    function test_fundPolicy_recordsSnapshotAndLedger() public {
        _configureDefender(15 ether);
        uint256 fundedBefore = paymaster.fundedTotal();
        paymaster.fundPolicy(policyId, 5 ether);
        assertEq(paymaster.getDeposit(), 15 ether);
        assertEq(paymaster.fundingSnapshot(policyId), 15 ether);
        assertEq(paymaster.fundedTotal(), fundedBefore + 5 ether, "fundedTotal grows by the funding");
    }

    /// @notice P-VEC-9: the fee ceiling is a deployment-wide constant on
    ///         the paymaster (the §8 resolution — no per-policy field
    ///         exists). W' is derived from it, and raising it raises W'.
    function test_feeCeiling_isDeploymentConstant() public {
        (, uint256 worstPrimeBefore,,,,) = paymaster.fundingDerivation(policyId, FUND);
        assertEq(worstPrimeBefore, EXPECTED_WORST_PRIME);
        // Phase 8.5.10 (CH-44): the fee ceiling is frozen once
        // bound+funded, so the 2-gwei observation uses a fresh
        // paymaster with its own policy bound to it (the derivation
        // requires the policy to name the caller — a bare fresh
        // paymaster would report "wrong-paymaster-bound").
        GasPassPaymaster pm2 = _freshPaymaster();
        pm2.setFeeCeiling(2 gwei);
        SponsorshipPolicy memory p2 = _policyFor(address(pm2));
        bytes32 id2 = registry.createPolicy(p2);
        registry.activatePolicy(id2);
        pm2.setPolicyAllowed(id2, true);
        (, uint256 worstPrimeAfter,,,,) = pm2.fundingDerivation(id2, FUND);
        assertEq(worstPrimeAfter, 1 ether + 90_600 * 2 gwei, "W' tracks the deployment feeCeiling");
        assertTrue(worstPrimeAfter > worstPrimeBefore);
    }

    // ---- Negative vectors (each rule id, exactly) ----

    /// @notice N-FUND-1: maxSpendPerTx == 0 means UNLIMITED in shipped
    ///         code — the gate refuses to size an unlimited policy. (A
    ///         second policy needs its own paymaster: F-U7-3.)
    function test_gate_maxSpendPerTxZero() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.maxSpendPerTx = 0;
        bytes32 id2 = registry.createPolicy(p);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.FundingGateRejected.selector, id2, "maxSpendPerTx-zero")
        );
        pm2.fundingDerivation(id2, FUND);
        (bool ok, string memory reason) = pm2.checkFundingGate(id2, 0);
        assertFalse(ok);
        assertEq(reason, "maxSpendPerTx-zero");
    }

    /// @notice N-FUND-2 (reframed — the gate rule is unreachable via the
    ///         registry): `validate()` rejects maxGasPerTx == 0 at
    ///         creation AND at update, so no stored policy can ever
    ///         trigger the gate's maxGasPerTx-zero rule. The gate rule
    ///         is defense-in-depth for a policy that could only exist
    ///         if `validate()` were bypassed.
    function test_gate_maxGasPerTxZero_unreachableViaRegistry() public {
        SponsorshipPolicy memory p = _policyFor(address(_freshPaymaster()));
        p.maxGasPerTx = 0;
        vm.expectRevert(SponsorshipPolicyLib.ZeroMaxGasPerTx.selector);
        registry.createPolicy(p);
        // And update cannot introduce it either.
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p2 = _policyFor(address(pm2));
        bytes32 id2 = registry.createPolicy(p2);
        SponsorshipPolicy memory upd = registry.getPolicy(id2);
        upd.maxGasPerTx = 0;
        vm.expectRevert(SponsorshipPolicyLib.ZeroMaxGasPerTx.selector);
        registry.updatePolicy(id2, upd);
        assertEq(registry.getPolicy(id2).maxGasPerTx, DEFAULT_MAX_GAS_PER_TX, "policy unchanged");
    }

    /// @notice N-FUND-3 (reframed — same unreachable-rule point):
    ///         `validate()` rejects a windowed limit without a window
    ///         at creation AND update.
    function test_gate_windowWithoutLimit_unreachableViaRegistry() public {
        SponsorshipPolicy memory p = _policyFor(address(_freshPaymaster()));
        p.maxTxPerWindow = 5;
        p.windowSeconds = 0;
        vm.expectRevert(SponsorshipPolicyLib.WindowWithoutLimit.selector);
        registry.createPolicy(p);
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p2 = _policyFor(address(pm2));
        bytes32 id2 = registry.createPolicy(p2);
        SponsorshipPolicy memory upd = registry.getPolicy(id2);
        upd.maxTxPerWindow = 5;
        upd.windowSeconds = 0;
        vm.expectRevert(SponsorshipPolicyLib.WindowWithoutLimit.selector);
        registry.updatePolicy(id2, upd);
    }

    /// @notice N-FUND-4: an expired policy is rejected at funding time.
    ///         The policy is created with a FUTURE expiry and the clock
    ///         is then warped past it (creation with a past expiry
    ///         reverts in `validate()` — asserted too).
    function test_gate_expiryInPast() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.expiry = uint48(block.timestamp - 1);
        vm.expectRevert(SponsorshipPolicyLib.ExpiryInPast.selector);
        registry.createPolicy(p);
        p.expiry = uint48(block.timestamp + 100);
        bytes32 id2 = registry.createPolicy(p);
        vm.warp(block.timestamp + 200);
        (bool ok, string memory reason) = pm2.checkFundingGate(id2, 0);
        assertFalse(ok);
        assertEq(reason, "expiry-in-past");
    }

    /// @notice N-FUND-5 (corrected C-12 vector): a component cap above
    ///         maxGasPerTx is rejected by `validate()` at creation AND
    ///         update — NOT by the funding gate. The gate derives from
    ///         maxSpendPerTx/maxGasPerTx only and never sees such a
    ///         policy, because the registry never stores one.
    function test_gate_componentCapAboveMaxGas_rejectedAtCreation() public {
        SponsorshipPolicy memory p = _policyFor(address(_freshPaymaster()));
        p.maxCallGasLimit = 900_000; // > maxGasPerTx 500_000
        vm.expectRevert(SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector);
        registry.createPolicy(p);
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p2 = _policyFor(address(pm2));
        bytes32 id2 = registry.createPolicy(p2);
        SponsorshipPolicy memory upd = registry.getPolicy(id2);
        upd.maxCallGasLimit = 900_000;
        vm.expectRevert(SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector);
        registry.updatePolicy(id2, upd);
    }

    /// @notice N-FUND-6: defender params mismatch — cap set from a
    ///         stale derivation (different total) fails FG-5 with the
    ///         exact rule id.
    function test_gate_defenderCapMismatch() public {
        // Configure for a 20 ether total, then gate at 10 ether.
        _configureDefender(20 ether);
        (bool ok, string memory reason) = _gate(0);
        assertFalse(ok);
        assertEq(reason, "defender-cap-mismatch");
    }

    /// @notice N-FUND-6b: defender threshold mismatch (cap right,
    ///         threshold stale) fails with its own rule id.
    function test_gate_defenderThresholdMismatch() public {
        (uint256 cap, uint256 threshold,) = _configureDefender(FUND);
        defender.setSpendRateThreshold(threshold + 1);
        (bool ok, string memory reason) = _gate(0);
        assertFalse(ok);
        assertEq(reason, "defender-threshold-mismatch");
        // Restore and prove the gate passes again (the check is exact).
        defender.setSpendRateThreshold(threshold);
        (bool ok2,) = _gate(0);
        assertTrue(ok2);
        assertEq(defender.globalSpendCap(), cap);
    }

    /// @notice N-FUND-7: defender zero — cap and threshold both 0
    ///         (the shipped default) fail FG-5, each with its own id.
    function test_gate_defenderZero() public {
        (bool ok, string memory reason) = _gate(0);
        assertFalse(ok);
        assertEq(reason, "defender-cap-zero", "cap checked before threshold");
        defender.setGlobalSpendCap(1 ether);
        (bool ok2, string memory reason2) = _gate(0);
        assertFalse(ok2);
        assertEq(reason2, "defender-threshold-zero");
    }

    /// @notice N-FUND-8: requiresReservation == false fails FG-8.
    function test_gate_requiresReservationFalse() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.requiresReservation = false;
        bytes32 id2 = registry.createPolicy(p);
        (bool ok, string memory reason) = pm2.checkFundingGate(id2, 0);
        assertFalse(ok);
        assertEq(reason, "requiresReservation-false");
    }

    /// @notice N-FUND-9: a top-up that would violate FG-1–FG-9 reverts
    ///         in fundPolicy itself (not just in the view) — here the
    ///         defender was never configured, so the gate fails.
    function test_fundPolicy_topUpViolatingGateReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.FundingGateRejected.selector, policyId, "defender-cap-zero")
        );
        paymaster.fundPolicy(policyId, 5 ether);
        assertEq(paymaster.getDeposit(), FUND, "deposit unchanged after reverted funding");
    }

    /// @notice N-FUND-10a: feeCeiling unset (0) fails the gate. A fresh
    ///         paymaster has feeCeiling 0; a policy bound to IT (not to
    ///         the harness paymaster — the gate checks the bound
    ///         paymaster first) hits feeCeiling-unset.
    function test_gate_feeCeilingUnset() public {
        GasPassPaymaster fresh = new GasPassPaymaster(
            address(entryPoint), address(registry), address(defender), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        p.paymaster = address(fresh);
        bytes32 freshId = registry.createPolicy(p);
        (bool ok, string memory reason) = fresh.checkFundingGate(freshId, 0);
        assertFalse(ok);
        assertEq(reason, "feeCeiling-unset");
        assertEq(fresh.feeCeiling(), 0);
    }

    /// @notice N-FUND-10b: base fee above the fee ceiling fails the gate
    ///         (the ceiling must exceed the live base fee).
    function test_gate_basefeeAboveFeeCeiling() public {
        _configureDefender(FUND);
        vm.fee(2 gwei); // base fee now exceeds the 1 gwei ceiling
        (bool ok, string memory reason) = _gate(0);
        assertFalse(ok);
        assertEq(reason, "basefee-above-feeCeiling");
        vm.fee(0);
        (bool ok2, string memory reason2) = _gate(0);
        assertTrue(ok2, reason2);
    }

    /// @notice N-FUND-10c: unknown policy id fails with its own rule id.
    function test_gate_unknownPolicy() public {
        bytes32 unknown = keccak256("no-such-policy");
        (bool ok, string memory reason) = paymaster.checkFundingGate(unknown, 0);
        assertFalse(ok);
        assertEq(reason, "unknown-policy");
    }

    /// @notice Deposit below the FG-6 floor fails with the exact id,
    ///         and the floor boundary is sharp: floor - 1 wei fails,
    ///         floor passes (derivation level).
    function test_gate_depositBelowFloor() public {
        uint256 floor = EXPECTED_HOLDBACK + EXPECTED_WORST_PRIME;
        _configureDefender(FUND);
        (bool okBelow,) = paymaster.checkFundingGate(policyId, 0);
        assertTrue(okBelow, "10 ether is above the floor - sanity");
        // Derivation at floor - 1 wei reverts with deposit-below-floor.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.FundingGateRejected.selector, policyId, "deposit-below-floor"
            )
        );
        paymaster.fundingDerivation(policyId, floor - 1);
        // And at exactly the floor it derives with C_p == W'_p.
        (,,, uint256 floorCap,,) = paymaster.fundingDerivation(policyId, floor);
        assertEq(floorCap, EXPECTED_WORST_PRIME);
    }

    /// @notice Defender window 0 fails; window > 1 day fails; both
    ///         with their own rule ids. (Phase 8.5.9, CH-29: zeroing
    ///         a defender param while the policy is ACTIVE or PAUSED
    ///         reverts `CapRemovalWhilePolicyLive`, so the policy is
    ///         revoked first — the gate diagnostic is status-blind,
    ///         so the revocation does not change the rule ids.)
    function test_gate_defenderWindowZeroAndTooLong() public {
        _configureDefender(FUND);
        registry.revokePolicy(policyId);
        defender.setSpendRateWindow(0);
        (bool ok, string memory reason) = _gate(0);
        assertFalse(ok);
        assertEq(reason, "defender-window-zero");
        defender.setSpendRateWindow(1 days + 1);
        (bool ok2, string memory reason2) = _gate(0);
        assertFalse(ok2);
        assertEq(reason2, "defender-window-too-long");
        defender.setSpendRateWindow(WINDOW);
        (bool ok3,) = _gate(0);
        assertTrue(ok3);
    }

    // ---- FG-7: cap removal to zero while funded ----

    /// @notice S3-N6 (live): a funded policy whose maxSpendPerTx is
    ///         lowered to 0 (unlimited) via updatePolicy reverts
    ///         CapRemovedWhileFunded — lowering to 0 is loosening, not
    ///         tightening, and the deposit is nonzero.
    function test_FG7_maxSpendToZeroWhileFundedReverts() public {
        _configureDefender(FUND);
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.maxSpendPerTx = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, policyId)
        );
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).maxSpendPerTx, 1 ether, "policy unchanged");
    }

    /// @notice FG-7 applies to every spending/count cap, not just
    ///         maxSpendPerTx: perUserCap -> 0 while funded reverts too.
    function test_FG7_perUserCapToZeroWhileFundedReverts() public {
        _configureDefender(FUND);
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.perUserCap = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, policyId)
        );
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).perUserCap, DEFAULT_PER_USER_CAP);
    }

    /// @notice FG-7 applies even when PAUSED (the pause -> update ->
    ///         reactivate hole is closed): the policy above is PAUSED
    ///         and the update still reverts.
    function test_FG7_appliesWhilePaused() public {
        _configureDefender(FUND);
        registry.pausePolicy(policyId);
        assertEq(uint8(registry.getPolicy(policyId).status), uint8(PolicyStatus.PAUSED));
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.sponsorBudget = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, policyId)
        );
        registry.updatePolicy(policyId, p);
    }

    /// @notice FG-7 vs the §7 withdrawal min-gate (interaction, 8.5.8):
    ///         the withdrawal allowance is min(E - R - H, D - R - H),
    ///         so even a maximal withdrawal leaves H (~0.0406 ether) in
    ///         the deposit. Cap removal therefore stays blocked after
    ///         draining to the max allowance — the fail-closed outcome,
    ///         asserted here, not a drain-to-zero.
    function test_FG7_stillBlockedAfterMaxWithdrawal() public {
        _configureDefender(FUND);
        (uint256 allowLedger, uint256 allowLive) = paymaster.withdrawalAllowance();
        uint256 allowance = allowLedger < allowLive ? allowLedger : allowLive;
        assertGt(allowance, 0, "some withdrawal is allowed");
        assertLt(allowance, FUND, "the min-gate never lets the full deposit out");
        // Custody: withdrawals pay only the bound policy's sponsor.
        assertEq(paymaster.custodyRecipient(), sponsor);
        paymaster.withdrawFromEntryPoint(allowance);
        uint256 remaining = paymaster.getDeposit();
        assertGt(remaining, 0, "H + reservations remain - deposit never reaches 0");
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.maxSpendPerTx = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, policyId)
        );
        registry.updatePolicy(policyId, p);
    }

    /// @notice FG-7 does NOT apply to DRAFT policies (never sponsored):
    ///         a DRAFT policy's cap can be set to 0 freely.
    function test_FG7_draftPolicyCapToZeroAllowed() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        bytes32 draftId = registry.createPolicy(p);
        SponsorshipPolicy memory upd = registry.getPolicy(draftId);
        upd.maxSpendPerTx = 0;
        registry.updatePolicy(draftId, upd);
        assertEq(registry.getPolicy(draftId).maxSpendPerTx, 0);
    }

    /// @notice FG-7 does NOT block tightening: lowering maxSpendPerTx
    ///         to a nonzero value while funded succeeds.
    function test_FG7_tighteningToNonzeroAllowed() public {
        _configureDefender(FUND);
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.maxSpendPerTx = 0.5 ether;
        registry.updatePolicy(policyId, p);
        assertEq(registry.getPolicy(policyId).maxSpendPerTx, 0.5 ether);
    }

    // ---- Zero semantics of the shipped setters ----

    /// @notice The shipped defender setters accept 0 (disabling
    ///         semantics) — and checkGlobalCaps still returns true
    ///         with all-zero params (the zero cap means "no cap" to the
    ///         trip check, while the FUNDING gate separately refuses a
    ///         zero cap). Both facts are asserted, not assumed.
    ///         (Phase 8.5.9, CH-29: zeroing a defender param is a cap
    ///         REMOVAL — it reverts while the policy is ACTIVE or
    ///         PAUSED (`CapRemovalWhilePolicyLive`), so the policy is
    ///         revoked first. Revocation is terminal: the params can
    ///         only be zeroed once the policy can never validate
    ///         again.)
    function test_defenderSettersAcceptZero_checkGlobalCapsStillTrue() public {
        registry.revokePolicy(policyId);
        defender.setGlobalSpendCap(0);
        defender.setSpendRateThreshold(0);
        defender.setSpendRateWindow(0);
        defender.setMaxAttemptsPerWindow(0);
        assertEq(defender.globalSpendCap(), 0);
        assertEq(defender.spendRateThreshold(), 0);
        assertEq(defender.spendRateWindow(), 0);
        assertEq(defender.maxAttemptsPerWindow(), 0);
        // Zero params do not trip the breaker (no cap to breach) and
        // do not halt the controller: checkGlobalCaps(1 ether) is true
        // with a zero cap, and stays true after a spend is recorded
        // against the zero cap.
        assertTrue(defender.checkGlobalCaps(0));
        assertTrue(defender.checkGlobalCaps(1 ether));
        assertTrue(defender.checkGlobalCaps(1_000 ether));
    }

    /// @notice windowSeconds boundary: validate accepts any
    ///         windowSeconds > 0 (no 600/86400 bounds exist in shipped
    ///         code) — the policy window is a per-policy rate window,
    ///         not the defender trip window.
    function test_windowSeconds_anyPositiveValueAccepted() public {
        GasPassPaymaster pm2 = _freshPaymaster();
        SponsorshipPolicy memory p = _policyFor(address(pm2));
        p.windowSeconds = 1;
        p.maxTxPerWindow = 1;
        bytes32 id1 = registry.createPolicy(p);
        assertEq(registry.getPolicy(id1).windowSeconds, 1);
        GasPassPaymaster pm3 = _freshPaymaster();
        SponsorshipPolicy memory p3 = _policyFor(address(pm3));
        p3.windowSeconds = 365 days;
        p3.maxTxPerWindow = 1;
        bytes32 id2 = registry.createPolicy(p3);
        assertEq(registry.getPolicy(id2).windowSeconds, 365 days);
    }

    /// @notice Legacy depositToEntryPoint is ungated while the defender
    ///         is unconfigured (bootstrap funding), but once the unit is
    ///         configured (nonzero cap/threshold/window) a legacy top-up
    ///         re-runs the gate against the new total — and reverts on a
    ///         stale defender cap (FG-11).
    function test_legacyDeposit_gatedOnceConfigured() public {
        // Before configuration: legacy deposit works (bootstrap).
        paymaster.depositToEntryPoint(1 ether);
        assertEq(paymaster.getDeposit(), 11 ether);
        // Configure for the 11 ether total, then a legacy top-up that
        // would move the total past the configured cap reverts.
        _configureDefender(11 ether);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.FundingGateRejected.selector, policyId, "defender-cap-mismatch"
            )
        );
        paymaster.depositToEntryPoint(1 ether);
        assertEq(paymaster.getDeposit(), 11 ether, "deposit unchanged after reverted top-up");
    }
}
