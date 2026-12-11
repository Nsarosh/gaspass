// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Phase 8.5.10 — Sergeant 2 regression tests. Items 4–7 (Gate D
// funding-gate + library-integrity cluster):
//   CH-29 / CH-10 — defender params zeroed in DRAFT, then activation /
//     legacy funding / pre-funded binding all succeed ungated.
//   CH-34          — first setEntitlementToken is unconstrained (EOA
//     accepted, no recovery).
//   CH-47          — wrong-code library link skips checks 8/9/10/10c
//     silently at validation; no deploy-time pin.
//   CH-46          — validation-path external reads are gas-uncapped;
//     a burning pointer can push validation over the 300k floor.
//
// Each fix test FAILS on the old code (verified fail-before) and PASSES
// on the new code. Tests that document a LIMIT of a fix (rather than
// the fix itself) are marked CONTROL and pass before and after — they
// exist so the boundary is recorded in the suite, not smuggled in prose.
//
// NOTE on error selectors: the new errors (`DefenderParamsRemoved`,
// `EntitlementTokenNotERC1155`) do not exist on the old code, so the
// tests assert their selectors via `bytes4(keccak256(...))` instead of
// a typed selector — the same revert data either way.
import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry, IGasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {VerifyLibraryLink, VerifyLibraryLinkLib} from "../../scripts/VerifyLibraryLink.s.sol";

/// @notice A defender whose selected reads burn a chosen amount of gas
///         (when `burnEnabled`) before forwarding to the real defender.
///         The burn is a `gasleft()`-targeted loop over a live variable
///         so the optimizer cannot remove it. `burnEnabled` is OFF
///         during setup (so activation/allowlisting succeed) and turned
///         ON only for the measured validation call.
contract GasBurningDefender {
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

    function isPaused() external view returns (bool) {
        _burnView();
        return SelfDefendingController(real).isPaused();
    }

    function isCircuitBreakerTripped() external view returns (bool) {
        _burnView();
        return SelfDefendingController(real).isCircuitBreakerTripped();
    }

    function checkQuota(bytes32 policyId, address user, uint256 worstCaseCost)
        external
        view
        returns (bool)
    {
        _burnView();
        return SelfDefendingController(real).checkQuota(policyId, user, worstCaseCost);
    }

    function checkGlobalCaps(uint256 worstCaseCost) external view returns (bool) {
        _burnView();
        return SelfDefendingController(real).checkGlobalCaps(worstCaseCost);
    }

    function checkRateLimit(bytes32 policyId, address user) external view returns (bool) {
        _burnView();
        return SelfDefendingController(real).checkRateLimit(policyId, user);
    }

    // Forward the funding-gate param reads (never burned — the gate
    // must stay readable so setup and honest validation work).
    function globalSpendCap() external view returns (uint256) {
        return SelfDefendingController(real).globalSpendCap();
    }

    function spendRateThreshold() external view returns (uint256) {
        return SelfDefendingController(real).spendRateThreshold();
    }

    function spendRateWindow() external view returns (uint256) {
        return SelfDefendingController(real).spendRateWindow();
    }

    function maxAttemptsPerWindow() external view returns (uint256) {
        return SelfDefendingController(real).maxAttemptsPerWindow();
    }

    function policyId() external view returns (bytes32) {
        return SelfDefendingController(real).policyId();
    }

    // CH-29 latch (Phase 8.5.10): forward to the real defender once it
    // has the function; on the OLD code the staticcall returns empty
    // and the low-level call below reverts, which the caller's
    // try/catch treats as "no removal" — exactly the old behaviour.
    function paramsRemovedAfterConfiguration() external view returns (bool) {
        (bool ok, bytes memory ret) =
            real.staticcall(abi.encodeWithSignature("paramsRemovedAfterConfiguration()"));
        if (!ok || ret.length < 32) return false;
        return abi.decode(ret, (bool));
    }

    function _burnView() internal view {
        if (!burnEnabled) return;
        // Saturating target (see `_burn`): inside a stipend smaller
        // than `burnGas` the loop burns the whole stipend and runs
        // out of gas, instead of panicking on an underflow.
        uint256 end = gasleft() > burnGas ? gasleft() - burnGas : 0;
        uint256 x = 1;
        while (gasleft() > end) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }
}

/// @notice A registry whose `getPolicy` burns a chosen amount of gas
///         (when `burnEnabled`) before forwarding to the real registry;
///         every other selector is forwarded verbatim via fallback.
///         Used for CH-46: the registry reads in validation are PLAIN
///         calls (no try/catch), so a burning `getPolicy` at check 3
///         must be bounded by the call-site stipend.
///         NOTE: the mock writes NO storage in `getPolicy` — validation
///         calls it via STATICCALL (the library's `checkSpending` is
///         `view`, so the compiler emits STATICCALL for its external
///         reads), and any SSTORE there reverts the call outright
///         (`StateChangeDuringStaticCall`). A counting mock (burn only
///         on the Nth call) is therefore impossible for the 10c tail
///         read: the tail burn is reported as a DERIVED bound in the
///         final report, not measured by a mock in this file.
contract GasBurningRegistry {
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

    function getPolicy(bytes32 policyId) external returns (SponsorshipPolicy memory policy) {
        if (burnEnabled) {
            uint256 end = gasleft() > burnGas ? gasleft() - burnGas : 0;
            uint256 x = 1;
            while (gasleft() > end) {
                x = x * 3 + 1;
            }
            x;
        }
        (bool ok, bytes memory ret) =
            real.call(abi.encodeWithSignature("getPolicy(bytes32)", policyId));
        require(ok, "forward getPolicy failed");
        policy = abi.decode(ret, (SponsorshipPolicy));
    }

    fallback(bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = real.call(data);
        require(ok, "forward failed");
        return ret;
    }
}

/// @notice A fallback-only contract: every call returns empty data.
///         Etching this over a linked library address reproduces Gate
///         D's CH-47 wrong-code case — the void-returning
///         `checkSpending` "succeeds" while doing nothing.
contract FallbackOnlyLibrary {
    fallback() external payable {}
}

contract Phase8510Sergeant2Test is GasPassHarness {
    // Selectors for the NEW errors (do not exist on the old code).
    bytes4 internal constant DEFENDER_PARAMS_REMOVED_SEL =
        bytes4(keccak256("DefenderParamsRemoved(bytes32)"));
    bytes4 internal constant ENTITLEMENT_NOT_ERC1155_SEL =
        bytes4(keccak256("EntitlementTokenNotERC1155(address)"));

    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant WINDOW = 3600;
    uint256 internal constant FUND = 10 ether;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @notice A fresh per-policy unit (own defender, bound to the
    ///         next policy id) with NO EntryPoint deposit yet — the
    ///         draft-zeroing tests fund it explicitly so the funding
    ///         path under test is visible in the test.
    function _freshUnitUnfunded()
        internal
        returns (GasPassPaymaster pm, SelfDefendingController unitDefender, bytes32 policyId)
    {
        return _freshUnitUnfundedWith(false);
    }

    function _freshUnitUnfundedWith(bool requiresReservation)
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
        vm.deal(address(pm), 100 ether);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm);
        p.requiresReservation = requiresReservation;
        policyId = registry.createPolicy(p);
        assertEq(policyId, unitDefender.policyId(), "unit defender bound to wrong policy");
    }

    function _setDefender(SelfDefendingController d, uint256 cap, uint256 threshold, uint256 window)
        internal
    {
        d.setGlobalSpendCap(cap);
        d.setSpendRateThreshold(threshold);
        d.setSpendRateWindow(window);
    }

    function _zeroDefender(SelfDefendingController d) internal {
        d.setGlobalSpendCap(0);
        d.setSpendRateThreshold(0);
        d.setSpendRateWindow(0);
    }

    /// @notice The library address linked into the harness paymaster.
    ///         Foundry links the library at deploy time and exposes no
    ///         getter for it, so it is recovered via the verifier's
    ///         `findLinkedLibrary` (scan for the candidate whose
    ///         NORMALIZED codehash equals the artifact's). The plain
    ///         codehash cannot be used: solc embeds the library's own
    ///         address in its code, so two deployments of the same
    ///         library have different plain codehashes.
    function _linkedLibAddress(VerifyLibraryLink verifier) internal returns (address libAddr) {
        bytes32 expectedHash = keccak256(vm.getDeployedCode("GasPassPaymasterLib.sol:GasPassPaymasterLib"));
        return verifier.findLinkedLibrary(address(paymaster), expectedHash);
    }

    /// @notice Validate `op` through `pm` as the EntryPoint and return
    ///         (gas consumed, whether it reverted).
    function _measureValidateRevertOn(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bool reverted)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        try pm.validatePaymasterUserOp(op, h, 0) returns (bytes memory, uint256) {
            reverted = false;
        } catch {
            reverted = true;
        }
        gasUsed = g0 - gasleft();
    }

    // ------------------------------------------------------------------
    // CH-29 / CH-10 — defender params zeroed in DRAFT
    // ------------------------------------------------------------------

    /// @notice Gate D S2 test 1, flipped: zeroing defender params in
    ///         DRAFT then activating must REVERT (DefenderParamsRemoved).
    function test_8510_CH29_draftZeroingThenActivateReverts() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        pm.depositToEntryPoint(FUND); // bootstrap fund, params never configured
        registry.authorizeUser(id, user, 0);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW);
        _zeroDefender(unitDef); // DRAFT zeroing is allowed by the removal guard
        vm.expectRevert(abi.encodeWithSelector(DEFENDER_PARAMS_REMOVED_SEL, id));
        registry.activatePolicy(id);
    }

    /// @notice Gate D S2 test 2, flipped: zeroing defender params in
    ///         DRAFT then legacy-funding must REVERT — the legacy path
    ///         must AGREE with the gated fundPolicy (which reverts
    ///         `defender-window-zero` on the same state).
    function test_8510_CH29_draftZeroingThenLegacyFundReverts() public {
        // requiresReservation=true so the fundPolicy control reaches
        // the window check (mirrors the S2 fixture).
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfundedWith(true);
        registry.authorizeUser(id, user, 0);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW);
        _zeroDefender(unitDef);
        // No policy is bound yet (the DRAFT policy is not allowlisted),
        // so the revert names bytes32(0) — see DefenderParamsRemoved.
        vm.expectRevert(abi.encodeWithSelector(DEFENDER_PARAMS_REMOVED_SEL, bytes32(0)));
        pm.depositToEntryPoint(FUND);
        // CONTROL: the gated path on the same state reverts too.
        pm.setFeeCeiling(100 gwei);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymasterLib.FundingGateRejected.selector, id, "defender-window-zero")
        );
        pm.fundPolicy(id, 1 ether);
    }

    /// @notice CH-10: a pre-funded/bootstrap unit binding a zero-cap
    ///         policy must be re-gated — `setPolicyAllowed` reverts.
    function test_8510_CH29_prefundedBindingZeroCapReverts() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        pm.depositToEntryPoint(FUND); // bootstrap, params never configured
        registry.authorizeUser(id, user, 0);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW);
        _zeroDefender(unitDef);
        vm.expectRevert(abi.encodeWithSelector(DEFENDER_PARAMS_REMOVED_SEL, id));
        pm.setPolicyAllowed(id, true);
    }

    /// @notice Legitimate flow (ConfigGate pattern): fundPolicy with
    ///         derived params, then activate + allowlist — must WORK.
    ///         This is the gated funding path the deployment procedure
    ///         uses; the latch must not block it.
    function test_8510_CH29_legitimateNonzeroFlowWorks() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfundedWith(true);
        registry.authorizeUser(id, user, 0);
        pm.setFeeCeiling(FEE_CEILING);
        unitDef.setSpendRateWindow(WINDOW);
        (,,, uint256 cap, uint256 threshold,) = pm.fundingDerivation(id, FUND);
        unitDef.setGlobalSpendCap(cap);
        unitDef.setSpendRateThreshold(threshold);
        pm.fundPolicy(id, FUND);
        registry.activatePolicy(id); // nonzero params: activation succeeds
        pm.setPolicyAllowed(id, true); // binding succeeds
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.ACTIVE));
        assertEq(entryPoint.balanceOf(address(pm)), FUND);
    }

    /// @notice Legitimate LEGACY flow: bootstrap fund (params never
    ///         configured) → set nonzero params → activate + allowlist
    ///         → validate succeeds. Must WORK.
    function test_8510_CH29_legitimateLegacyFlowWorks() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        pm.depositToEntryPoint(FUND); // bootstrap, latch false
        registry.authorizeUser(id, user, 0);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW);
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.ACTIVE));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx, ) = validateAsEntryPointOn(pm, op, 0);
        assertGt(ctx.length, 0, "validation must succeed with nonzero params");
    }

    /// @notice CONTROL — never-configured params (the harness flow):
    ///         zero caps from birth are the legitimate DISABLED
    ///         decision, NOT removal; the harness flow must keep
    ///         working. Passes before and after the fix.
    function test_8510_CH29_neverConfiguredFlowWorks() public {
        bytes32 id = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, id);
        (bytes memory ctx, ) = validateAsEntryPoint(op, 0);
        assertGt(ctx.length, 0, "harness flow must validate with never-configured params");
    }

    /// @notice CONTROL — re-setting nonzero params after zeroing
    ///         recovers the unit: activation + binding succeed.
    function test_8510_CH29_reSetAfterZeroingRecovers() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        pm.depositToEntryPoint(FUND);
        registry.authorizeUser(id, user, 0);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW);
        _zeroDefender(unitDef);
        _setDefender(unitDef, 1 ether, 1 ether, WINDOW); // re-set recovers
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.ACTIVE));
    }

    /// @notice REGRESSION (Phase858TN1 setUp): PARTIAL configuration
    ///         must NOT trip the latch. The deployment procedure sets
    ///         the window FIRST and derives cap/threshold afterwards —
    ///         and deploy-only mode sets the window alone (cap /
    ///         threshold are skipped until the funding run). A
    ///         window-only defender is staged, not "removed": activation
    ///         + binding must succeed and the latch must report false.
    ///         (The first latch design — any single nonzero param —
    ///         broke TN1's setUp here; the latch now means FULLY
    ///         configured, all three nonzero at once.)
    function test_8510_CH29_partialConfigurationDoesNotTripLatch() public {
        (GasPassPaymaster pm, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        registry.authorizeUser(id, user, 0);
        unitDef.setSpendRateWindow(WINDOW); // window only — deploy-only state
        assertFalse(unitDef.paramsRemovedAfterConfiguration(), "window-only is staged, not removed");
        assertFalse(unitDef.defenderParamsConfigured(), "latch needs all three nonzero at once");
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        assertEq(uint256(registry.getPolicy(id).status), uint256(PolicyStatus.ACTIVE));
    }

    /// @notice Staged configuration then zeroing: window first, then
    ///         cap + threshold (fully configured), then zero the cap
    ///         in DRAFT — activation must REVERT. The latch still
    ///         catches the demonstrated Gate D hole once full
    ///         configuration has happened, even via the staged path.
    function test_8510_CH29_stagedConfigurationThenZeroingReverts() public {
        (, SelfDefendingController unitDef, bytes32 id) = _freshUnitUnfunded();
        registry.authorizeUser(id, user, 0);
        unitDef.setSpendRateWindow(WINDOW); // staged: latch still false
        assertFalse(unitDef.defenderParamsConfigured(), "staged window alone must not latch");
        unitDef.setGlobalSpendCap(1 ether);
        unitDef.setSpendRateThreshold(1 ether); // fully configured now
        assertTrue(unitDef.defenderParamsConfigured(), "all three nonzero must latch");
        unitDef.setGlobalSpendCap(0); // DRAFT removal of the cap
        assertTrue(unitDef.paramsRemovedAfterConfiguration(), "cap removed after full config");
        vm.expectRevert(abi.encodeWithSelector(DEFENDER_PARAMS_REMOVED_SEL, id));
        registry.activatePolicy(id);
    }

    // ------------------------------------------------------------------
    // CH-34 — first setEntitlementToken
    // ------------------------------------------------------------------

    /// @notice Gate D S2 evidence, flipped: the FIRST set to an EOA
    ///         (no code) must REVERT — the token pointer gates legacy
    ///         policies' entitlement checks, so a codeless first set
    ///         must never land.
    function test_8510_CH34_firstSetToEOAReverts() public {
        GasPassRegistry fresh = new GasPassRegistry();
        address eoa = address(0xE0A);
        assertEq(eoa.code.length, 0, "fixture EOA must have no code");
        vm.expectRevert(abi.encodeWithSelector(ENTITLEMENT_NOT_ERC1155_SEL, eoa));
        fresh.setEntitlementToken(eoa);
        assertEq(address(fresh.entitlementToken()), address(0), "bad first set must not land");
    }

    /// @notice The FIRST set to a contract that is NOT ERC-1155 (no
    ///         supportsInterface / wrong interface) must REVERT.
    function test_8510_CH34_firstSetToNonERC1155Reverts() public {
        GasPassRegistry fresh = new GasPassRegistry();
        vm.expectRevert(abi.encodeWithSelector(ENTITLEMENT_NOT_ERC1155_SEL, address(target)));
        fresh.setEntitlementToken(address(target));
        assertEq(address(fresh.entitlementToken()), address(0), "bad first set must not land");
    }

    /// @notice CONTROL — the FIRST set to a real ERC-1155 (the
    ///         deployed GasPassNFT) succeeds, and a different second
    ///         set still reverts `EntitlementTokenAlreadySet`. Passes
    ///         before and after the fix.
    function test_8510_CH34_firstSetToRealNFTSucceeds() public {
        GasPassRegistry fresh = new GasPassRegistry();
        GasPassNFT nft2 = new GasPassNFT("https://example.invalid/2/{id}.json", address(this));
        fresh.setEntitlementToken(address(nft));
        assertEq(address(fresh.entitlementToken()), address(nft));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.EntitlementTokenAlreadySet.selector, address(nft), address(nft2)
            )
        );
        fresh.setEntitlementToken(address(nft2));
    }

    // ------------------------------------------------------------------
    // CH-47 — library codehash pin at deploy
    // ------------------------------------------------------------------

    /// @notice Deploy-time smoke test: a quota-violating op must be
    ///         REJECTED at validation (check 8 fires) when the
    ///         paymaster is linked to the correct library. The
    ///         per-user cap (0.0001 ether) is far below the worst-case
    ///         cost of the harness op (~0.00117 ether).
    function test_8510_CH47_quotaViolatingOpRejected() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 0.0001 ether;
        bytes32 id = createActivePolicyFrom(p, user);
        PackedUserOperation memory op = buildUserOp(user, id);
        // Full revert data (this Foundry version's `expectRevert`
        // (bytes4) compares the WHOLE revert payload, so the selector
        // alone does not match): worstCaseCost = (100k+100k+20k+300k
        // +650k) * 1 gwei = 1.17e15; available = perUserCap = 1e14.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.InsufficientQuota.selector,
                1_170_000_000_000_000,
                100_000_000_000_000
            )
        );
        validateAsEntryPoint(op, 0);
    }

    /// @notice The VerifyLibraryLink verifier must ACCEPT the honest
    ///         link (control) and REJECT a wrong-code library: etching
    ///         fallback-only code over the linked library address must
    ///         make `verify` revert with the codehash mismatch — the
    ///         pin, not validation, is the defense.
    function test_8510_CH47_verifierRejectsWrongCodeLibrary() public {
        VerifyLibraryLink verifier = new VerifyLibraryLink();
        address libAddr = _linkedLibAddress(verifier);
        bytes32 expectedHash = verifier.normalizedCodehash(libAddr);
        // The expected hash must equal the artifact's plain keccak —
        // the artifact already carries zeros at the self-address site,
        // so its plain keccak IS the normalized hash.
        assertEq(
            expectedHash, keccak256(vm.getDeployedCode("GasPassPaymasterLib.sol:GasPassPaymasterLib"))
        );
        // Control: the honest link verifies, at all 17 link sites.
        assertEq(verifier.verify(address(paymaster), libAddr, expectedHash), 17);
        assertEq(verifier.linkSites(address(paymaster), libAddr), 17);
        // Wrong code: etch fallback-only code over the library address.
        // The link sites still hold libAddr (17 occurrences), but the
        // normalized codehash no longer matches — the pin fires.
        FallbackOnlyLibrary wrong = new FallbackOnlyLibrary();
        vm.etch(libAddr, address(wrong).code);
        assertTrue(verifier.normalizedCodehash(libAddr) != expectedHash, "etched codehash must differ");
        vm.expectRevert(
            abi.encodeWithSelector(VerifyLibraryLinkLib.LibraryLinkFailed.selector, "library codehash mismatch")
        );
        verifier.verify(address(paymaster), libAddr, expectedHash);
    }

    /// @notice CONTROL — documents Gate D's S1 finding and WHY the pin
    ///         is the defense: with a wrong-code (fallback-only) library
    ///         etched over the link, validation of a quota-violating op
    ///         SUCCEEDS (check 8 silently skipped). Passes before and
    ///         after the fix — the fix is at DEPLOY/LINK time (the
    ///         constructor probe + the verifier above), not in
    ///         validation, which cannot detect a void-returning no-op.
    function test_8510_CH47_wrongCodeSkipsChecks_control() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 0.0001 ether;
        bytes32 id = createActivePolicyFrom(p, user);
        VerifyLibraryLink verifier = new VerifyLibraryLink();
        address libAddr = _linkedLibAddress(verifier);
        FallbackOnlyLibrary wrong = new FallbackOnlyLibrary();
        vm.etch(libAddr, address(wrong).code);
        PackedUserOperation memory op = buildUserOp(user, id);
        (bytes memory ctx, ) = validateAsEntryPoint(op, 0);
        assertGt(ctx.length, 0, "wrong-code lib: validation must succeed (checks skipped)");
    }

    // ------------------------------------------------------------------
    // CH-46 — cap validation-path external-call gas
    // ------------------------------------------------------------------

    /// @notice A burning defender at check 1 (isPaused /
    ///         isCircuitBreakerTripped) must fail closed as
    ///         `DefenderHalted` with validation gas-to-revert under the
    ///         300k floor. The mock burns 200k gas per read — far more
    ///         than any honest defender read (~7.5k).
    function test_8510_CH46_burningDefenderCheck1Bounded() public {
        SelfDefendingController realDef =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasBurningDefender burnDef = new GasBurningDefender(address(realDef), 200_000);
        GasPassPaymaster pm = new GasPassPaymaster(
            address(entryPoint), address(registry), address(burnDef), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(FUND);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm);
        bytes32 id = registry.createPolicy(p);
        assertEq(id, realDef.policyId(), "burning-defender unit bound to wrong policy");
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        burnDef.setBurnEnabled(true);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (uint256 gasUsed, bool reverted) = _measureValidateRevertOn(pm, op, keccak256("burn-def-1"));
        assertTrue(reverted, "burning defender must fail closed");
        assertLt(gasUsed, 300_000, "burning defender must not push validation over the floor");
        emit log_named_uint("CH46 check1 burning-defender gas-to-revert", gasUsed);
    }

    /// @notice A burning registry at check 3 (`getPolicy`, plain call,
    ///         no try/catch) must fail closed with validation
    ///         gas-to-revert under the 300k floor. The mock burns 200k
    ///         gas per read — far more than any honest read (~65k).
    function test_8510_CH46_burningRegistryGetPolicyBounded() public {
        GasBurningRegistry burnReg = new GasBurningRegistry(address(registry), 200_000);
        GasPassPaymaster pm = new GasPassPaymaster(
            address(entryPoint), address(burnReg), address(defender), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(FUND);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm);
        bytes32 id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        burnReg.setBurnEnabled(true);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (uint256 gasUsed, bool reverted) = _measureValidateRevertOn(pm, op, keccak256("burn-reg-3"));
        assertTrue(reverted, "burning registry must fail closed");
        assertLt(gasUsed, 300_000, "burning registry must not push validation over the floor");
        emit log_named_uint("CH46 check3 burning-registry gas-to-revert", gasUsed);
    }

    /// @notice A burning defender at check 8 (`checkQuota`, try/catch)
    ///         must fail closed as `DefenderQuotaCheckFailed` with
    ///         validation gas-to-revert under the 300k floor.
    function test_8510_CH46_burningDefenderCheckQuotaBounded() public {
        SelfDefendingController realDef =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        GasBurningDefender burnDef = new GasBurningDefender(address(realDef), 200_000);
        GasPassPaymaster pm = new GasPassPaymaster(
            address(entryPoint), address(registry), address(burnDef), address(stream),
            address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        vm.deal(address(pm), 100 ether);
        pm.depositToEntryPoint(FUND);
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm);
        bytes32 id = registry.createPolicy(p);
        assertEq(id, realDef.policyId(), "burning-defender unit bound to wrong policy");
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        pm.setPolicyAllowed(id, true);
        burnDef.setBurnEnabled(true);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (uint256 gasUsed, bool reverted) = _measureValidateRevertOn(pm, op, keccak256("burn-def-8"));
        assertTrue(reverted, "burning defender checkQuota must fail closed");
        assertLt(gasUsed, 300_000, "burning checkQuota must not push validation over the floor");
        emit log_named_uint("CH46 check8 burning-checkQuota gas-to-revert", gasUsed);
    }

    /// @notice Honest validation must still fit the 300k floor after
    ///         the caps are added (base path, no layers).
    function test_8510_CH46_honestValidationFitsFloor() public {
        bytes32 id = createActivePolicy(user);
        PackedUserOperation memory op = buildUserOp(user, id);
        uint256 g0 = gasleft();
        validateAsEntryPoint(op, 0);
        uint256 gasUsed = g0 - gasleft();
        assertLt(gasUsed, 300_000, "honest base validation must fit the floor");
        emit log_named_uint("CH46 honest base validation gas", gasUsed);
    }
    /// @notice The 10c TAIL limitation (documented, NOT mock-measured):
    ///         a burning registry at the LAST validation read (check
    ///         10c's `getPolicy` in `_reservedTotalForBoundPolicy`)
    ///         burns its full 100k stipend on top of the ~265k
    ///         worst-case prefix, so validation gas-to-revert is
    ///         ~365k in the proxy — OVER the 300k floor. The per-read
    ///         cap bounds the burn, but the tail position means the
    ///         proxy total exceeds the floor. This is fail-closed
    ///         (validation reverts) and production bounds the total
    ///         at `pmVerificationGasLimit`, so the impact is
    ///         availability only. A direct mock measurement was
    ///         attempted and REMOVED: the library's `checkSpending`
    ///         is `view`, so the compiler emits STATICCALL for its
    ///         registry reads, and any counting mock reverts on its
    ///         own SSTORE (`StateChangeDuringStaticCall`, proven by
    ///         trace) — the mock cannot distinguish the 1st/2nd/3rd
    ///         `getPolicy` (check 3, check-9 float, 10c). The ~365k
    ///         figure is therefore DERIVED (honest worst-case 300,710
    ///         minus the honest warm 10c read plus the tail after it,
    ///         plus the 100k stipend), not directly measured — see the
    ///         final report. The shared-helper constraint (the 10c
    ///         read shares `_reservedTotalForBoundPolicy` with
    ///         owner/view paths, so its stipend is the full 100k, not
    ///         a tighter tail cap) is why the tail cannot be capped
    ///         harder without breaking honest owner reads.
}
