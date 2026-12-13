// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {GasPassDeployBase} from "./GasPassDeployBase.s.sol";
import {GasPassRegistry} from "../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy, PolicyStatus} from "../contracts/SponsorshipPolicy.sol";
import {VerifyWiringLib} from "./VerifyWiring.s.sol";

/// @title DeployPerPolicyUnit — per-policy (Option B / B-1:1) deployment procedure
/// @notice Phase 8.5.8, Sergeant 3 (B2-9 + B-CONFIGURE). The procedure that
///         did not exist: `scripts/DeployGasPass.s.sol` deploys SINGLETONS
///         (one registry, one defender, one stream, one NFT, one paymaster,
///         one reservation). Every per-policy isolation claim (N1 shared
///         deposit, N2 shared breaker, per-policy C_p/T_p) rested on a
///         1:1 topology with no deployment procedure — until this script.
///
///         One invocation deploys ONE unit for ONE policy against the
///         SHARED registry + NFT:
///           1. SelfDefendingController (unit defender, registry = shared)
///           2. GasStreamController (unit stream, owner, registry = shared)
///              — SKIPPED when GASPASS_STREAMS_ENABLED=0 (8.5.48 M1); the
///              unit paymaster + reservation then take address(0)
///           3. GasPassPaymaster (entryPoint, registry, unit defender,
///              unit stream, owner, guardian, validityWindow)
///           4. SponsorshipReservation (registry, unit stream, unit
///              paymaster, owner)
///           5. Wire: paymaster.setReservation(unit reservation);
///              stream.setSpender(unit paymaster, true) so future
///              streams can be debited by this unit's paymaster.
///           6. Create the policy (registry.createPolicy) bound to the
///              unit paymaster, `requiresReservation = true` (FG-8),
///              `maxSpendPerTx != 0` (FG-1), per-policy entitlement
///              token when supplied (N5).
///           7. Configure the UNIT defender: set the operator-chosen
///              spendRateWindow W_def FIRST, derive (C_p, T_p) from the
///              funding amount via the paymaster's funding gate, then
///              set globalSpendCap = C_p and spendRateThreshold = T_p
///              (FG-5). Read every value back; any mismatch STOPS the
///              procedure — a mis-wired unit is abandoned, never repaired
///              in place (it holds no deposit yet: funding is step 10).
///           8. Allowlist the policy on the unit paymaster
///              (setPolicyAllowed — this sets the paymaster's
///              `boundPolicyId`; a second live policy can never be
///              allowlisted here, F-U7-3 at the allowlist).
///           9. Authorize the policy's user(s).
///           10. FUNDING GATE (FG-1–FG-11): `checkFundingGate` must pass;
///              then `fundPolicy` moves the funding into the EntryPoint
///              deposit and records the D0_p snapshot. A top-up re-runs
///              the gate (FG-11): re-derive C_p/T_p and update the
///              defender BEFORE topping up.
///           11. Activate the policy. The unit is live.
///
///         Wiring attestation (CH-43, Phase 8.5.13):
///         `VerifyWiringLib.verify` runs after step 5 (pre-binding)
///         and after step 8 (post-binding, pre-funding); either
///         failure aborts the procedure — a deploy cannot complete
///         without a wiring verification pass (see runbook Step 2c).
///
///         SHARED components (never deployed per policy): GasPassRegistry
///         (the policyId namespace + spend ledgers), GasPassNFT (token
///         types; per-token pause, N6), EntryPoint v0.7.0, and the
///         TimelockController once it exists (it does not yet — CH-22;
///         until then the single operator holds every unit's keys, A5).
///         TrustRegistry is NOT deployed (dormant, zero on-chain callers).
///
///         OPERATOR REQUIREMENTS (fail closed, checked in code): the
///         caller must be the registry admin (createPolicy), the owner
///         of every unit contract (wiring, funding, allowlist), and the
///         defender admin (parameter setters) — in the current deployment
///         that is ONE address, the key collapse of CH-9, stated not
///         hidden. The unit paymaster must already hold >= fundingAmount
///         of native PHRS before the funding step (plain transfer to the
///         paymaster address — its `receive()` — or, in tests, `vm.deal`).
///         In a live run the paymaster address is unknown until the unit
///         is deployed, so the live flow is TWO invocations: first run
///         with GASPASS_UNIT_FUND_AMOUNT_WEI=0 (deploy-only: steps 1–9,
///         funding skipped, paymaster address printed), transfer PHRS to
///         that paymaster, then re-run with the unit addresses in
///         GASPASS_UNIT_*_ADDRESS (reuse) and the funding amount set.
///         A dry run (`forge script` without `--broadcast`) simulates
///         everything and writes nothing.
///
///         SAFETY: the network safety gate runs FIRST (Atlantic Testnet,
///         chain ID 688689, canonical EntryPoint + SenderCreator
///         codehashes). Mainnet and unknown networks are rejected. No
///         secrets: addresses and parameters only; signing uses Foundry's
///         standard `--account` / `--sender` flow.
///
///         REQUIRED ENV (live run):
///           GASPASS_ENTRYPOINT, GASPASS_ADMIN, GASPASS_REGISTRY_ADDRESS,
///           GASPASS_NFT_ADDRESS, GASPASS_UNIT_SPONSOR,
///           GASPASS_STREAMS_ENABLED — "1"/"0" (8.5.48 M1, REQUIRED, no
///             default): the owner-declared streams intent for this unit.
///             "1" deploys the unit controller; "0" skips it and passes
///             address(0) to the unit paymaster + reservation. Unset
///             fails closed (MissingConfig) before any broadcast.
///           GASPASS_UNIT_MAX_SPEND_PER_TX_WEI (> 0),
///           GASPASS_UNIT_FEE_CEILING_WEI (> 0, deployment-wide constant,
///           live Atlantic base fee at deploy time plus a safety multiple)
///         OPTIONAL ENV (defaults in brackets):
///           GASPASS_OWNER [GASPASS_ADMIN], GASPASS_GUARDIAN [0],
///           GASPASS_VALIDITY_WINDOW [900],
///           GASPASS_UNIT_FUND_AMOUNT_WEI [0 = deploy-only, no funding],
///           GASPASS_UNIT_USER [0 = authorize nobody],
///           GASPASS_UNIT_ENTITLEMENT_TOKEN_ID [0 = no token required],
///           GASPASS_UNIT_ENTITLEMENT_TOKEN [0 = registry-global fallback],
///           GASPASS_UNIT_MAX_GAS_PER_TX [500000],
///           GASPASS_UNIT_PER_USER_CAP_WEI [10 ether],
///           GASPASS_UNIT_SPONSOR_BUDGET_WEI [100 ether],
///           GASPASS_UNIT_SPEND_RATE_WINDOW [3600],
///           GASPASS_UNIT_MAX_ATTEMPTS [0 = disabled],
///           GASPASS_UNIT_TARGET [0 = empty allowlist; add targets later
///             via updatePolicy (loosening: PAUSED first) before the unit
///             can sponsor anything],
///           GASPASS_UNIT_SELECTOR [0x00000000 = none],
///           GASPASS_UNIT_RESERVER [0 = authorise nobody on the unit
///             reservation; the unit cannot sponsor reservation-gated
///             ops until a reserver is authorised]
///           GASPASS_UNIT_DEFENDER_ADDRESS / GASPASS_UNIT_STREAM_ADDRESS /
///           GASPASS_UNIT_RESERVATION_ADDRESS /
///           GASPASS_UNIT_PAYMASTER_ADDRESS [reuse a deployed unit]
///
///         RUN (dry run first — this is the required order):
///           forge script scripts/DeployPerPolicyUnit.s.sol --rpc-url pharos_atlantic
///           forge script scripts/DeployPerPolicyUnit.s.sol --rpc-url pharos_atlantic \
///             --broadcast --account <testnet-only-account> --sender <operator>
///         TESTS: `deployUnit` is a plain public function — the T-N1 suite
///         (`tests/regression/Phase858TN1.t.sol`) calls it directly twice
///         (two full units, no broadcast) and proves N1/N2 by execution.
contract DeployPerPolicyUnit is GasPassDeployBase {
    /// @notice All inputs for one unit. `allowedTargets` /
    ///         `allowedSelectors` are the policy's spendable set
    ///         (deny-by-default: empty = nothing allowed).
    struct UnitConfig {
        address entryPoint;
        address registry;
        address nft;
        address admin;
        address owner;
        address guardian;
        uint48 validityWindow;
        uint256 feeCeiling;
        uint256 fundingAmount;
        address sponsor;
        address user;
        uint256 entitlementTokenId;
        address entitlementToken;
        uint256 maxSpendPerTx;
        uint256 maxGasPerTx;
        uint256 perUserCap;
        uint256 sponsorBudget;
        uint256 spendRateWindow;
        uint256 maxAttemptsPerWindow;
        address[] allowedTargets;
        bytes4[] allowedSelectors;
        /// @notice Optional reserver to authorise on the unit reservation
        ///         at deploy time (address(0) = authorise nobody — the
        ///         unit cannot sponsor reservation-gated ops until a
        ///         reserver is authorised by the reservation owner).
        ///         The reserver role is per-unit (N3): a reserver
        ///         authorised here can reserve ONLY on this unit.
        address reserver;
        // 8.5.48 (M1): owner-declared streams intent for this unit.
        // false = no unit controller deployed or wired (address(0) passed
        // to the unit paymaster + reservation instead).
        bool streamsEnabled;
        // Reuse: all four set = reuse a deployed unit (funding-only
        // re-run); all four zero = deploy a fresh unit.
        address defender;
        address stream;
        address reservation;
        address paymaster;
    }

    /// @notice Everything a deployed unit is: its components, its
    ///         policy, and the derived funding numbers (FG-5/FG-6).
    struct Unit {
        address defender;
        address stream;
        address reservation;
        address paymaster;
        bytes32 policyId;
        uint256 worstPrime;
        uint256 holdback;
        uint256 cap;
        uint256 threshold;
        uint256 window;
        uint256 depositAfter;
    }

    error UnitPaymasterUnfunded(address paymaster, uint256 balance, uint256 required);
    error ProcedureRequiresReservation();
    error ProcedureRequiresNonzeroMaxSpend();
    error ProcedureRequiresFeeCeiling();
    error FundingGateFailed(bytes32 policyId, string reason);
    error WiringMismatch(string what);
    error PartialUnitReuse();
    error NotAuthorizedForStep(string step, address operator);
    error InvalidValidityWindow(uint48 window);
    /// @notice 8.5.48 (M1, independent-verification addition): streams
    ///         were declared disabled, but a unit stream-controller
    ///         address was supplied. A streams-off unit must wire
    ///         address(0) — a real controller under a streams-off
    ///         declaration contradicts the declared configuration, so
    ///         the procedure fails closed instead.
    error StreamsDisabledButStreamConfigured(address stream);

    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address admin = _requiredEnvAddress(ADMIN_ENV);
        string memory rpcUrl = _resolveRpcUrl();

        // [GATE FIRST] Any failure here aborts before any deployment step.
        runFullGate(rpcUrl, entryPoint);

        UnitConfig memory cfg = _resolveConfig(entryPoint, admin);

        vm.startBroadcast();
        Unit memory unit = deployUnit(cfg);
        vm.stopBroadcast();

        _logSummary(cfg, unit);
        if (cfg.fundingAmount == 0) {
            console.log("[UNIT] deploy-only run: unit is NOT funded and NOT activated.");
            console.log("[UNIT] transfer PHRS to the paymaster above, then re-run with");
            console.log("[UNIT] GASPASS_UNIT_PAYMASTER_ADDRESS (+ defender/stream/reservation)");
            console.log("[UNIT] and GASPASS_UNIT_FUND_AMOUNT_WEI set to complete funding.");
        } else {
            console.log("[UNIT] unit funded and activated. Next: VerifyDeployment.");
        }
    }

    /// @notice The procedure itself: deploy (or reuse) one unit, wire
    ///         it, create + configure + allowlist + authorize its policy,
    ///         run the funding gate, fund it, activate it. Callable
    ///         directly from tests (no broadcast needed) and from run().
    ///         The caller must arrange that THIS SCRIPT CONTRACT is the
    ///         registry admin (grant it DEFAULT_ADMIN_ROLE) and the unit
    ///         owner (pass `owner = address(this)`): in a live broadcast
    ///         run the broadcaster is the operator and the script's calls
    ///         execute as its transactions; in a test the script contract
    ///         itself is the operator. There is deliberately NO
    ///         `owner == msg.sender` check here: the downstream calls
    ///         (createPolicy, setReservation, fundPolicy, ...) fail
    ///         closed on their own when the operator lacks the role.
    ///         Reverts (STOP, never warn-and-continue) on any read-back
    ///         mismatch or gate failure.
    function deployUnit(UnitConfig memory cfg) public returns (Unit memory unit) {
        if (cfg.maxSpendPerTx == 0) revert ProcedureRequiresNonzeroMaxSpend();
        if (cfg.feeCeiling == 0) revert ProcedureRequiresFeeCeiling();
        // 8.5.48 (M1, independent-verification addition): a supplied unit
        // stream under a streams-off declaration is a contradiction —
        // this unit must wire address(0). Fail closed before anything
        // is deployed or read back.
        if (!cfg.streamsEnabled && cfg.stream != address(0)) {
            revert StreamsDisabledButStreamConfigured(cfg.stream);
        }

        GasPassRegistry registry = GasPassRegistry(cfg.registry);
        _requireCode(cfg.registry, "GasPassRegistry");
        _requireCode(cfg.nft, "GasPassNFT");
        if (!registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), msg.sender)) {
            revert NotAuthorizedForStep("registry admin (DEFAULT_ADMIN_ROLE)", msg.sender);
        }

        // --- Steps 1–4: deploy (or reuse) the four unit contracts. ---
        bool reuse = cfg.paymaster != address(0);
        if (reuse) {
            // 8.5.48 (M2f): when streams are disabled the unit stream IS
            // address(0) by design — a zero stream is complete reuse, not
            // partial. (Found live in the OFF rehearsal: the funding
            // re-run reverted PartialUnitReuse on the zero stream.)
            if (
                cfg.defender == address(0) || cfg.reservation == address(0)
                    || (cfg.streamsEnabled && cfg.stream == address(0))
            ) revert PartialUnitReuse();
            unit.defender = cfg.defender;
            unit.stream = cfg.stream;
            unit.reservation = cfg.reservation;
            unit.paymaster = cfg.paymaster;
            _requireCode(unit.defender, "unit defender");
            // 8.5.48 (M2g): no code check on a zero stream.
            if (unit.stream != address(0)) _requireCode(unit.stream, "unit stream");
            _requireCode(unit.reservation, "unit reservation");
            _requireCode(unit.paymaster, "unit paymaster");
        } else {
            // Phase 8.5.9 (M-A rewire): the unit defender is bound at
            // deploy to the policy the NEXT createPolicy call will
            // assign (previewed here; step 6 asserts the created ID
            // equals the preview — a policy created by anyone else in
            // between advances the nonce and the preview is stale).
            unit.defender = address(
                new SelfDefendingController(address(registry), registry.previewNextPolicyId())
            );
            // 8.5.48 (M1): no unit controller when streams are disabled;
            // unit.stream stays address(0).
            if (cfg.streamsEnabled) {
                unit.stream = address(new GasStreamController(cfg.owner, cfg.registry));
            }
            unit.paymaster = address(
                new GasPassPaymaster(
                    cfg.entryPoint,
                    cfg.registry,
                    unit.defender,
                    unit.stream,
                    cfg.owner,
                    cfg.guardian,
                    cfg.validityWindow
                )
            );
            unit.reservation = address(
                new SponsorshipReservation(cfg.registry, unit.stream, unit.paymaster, cfg.owner)
            );
        }
        // Phase 8.5.10 (CH-47): the unit paymaster's library link is
        // verified (fresh or reused) before any wiring or funding —
        // a bad link aborts the procedure here.
        _verifyLibraryLink(unit.paymaster);
        GasPassPaymaster paymaster = GasPassPaymaster(payable(unit.paymaster));
        GasStreamController stream = GasStreamController(unit.stream);
        SelfDefendingController defender = SelfDefendingController(unit.defender);

        // --- Step 5: wire the unit (idempotent where already correct). ---
        if (address(paymaster.reservation()) != unit.reservation) {
            paymaster.setReservation(unit.reservation);
        }
        // 8.5.48 (M1): no spender wiring when there is no stream.
        if (unit.stream != address(0) && !stream.authorizedSpenders(unit.paymaster)) {
            stream.setSpender(unit.paymaster, true);
        }
        // N3: authorise the unit's reserver (per-unit reserver role —
        // a reserver authorised here can reserve ONLY on this unit).
        if (cfg.reserver != address(0)) {
            SponsorshipReservation(unit.reservation).setReserver(cfg.reserver, true);
        }
        // Read-back: the unit must be closed (no pointer to any other
        // unit's component).
        if (address(paymaster.registry()) != cfg.registry) revert WiringMismatch("paymaster.registry");
        if (address(paymaster.defender()) != unit.defender) revert WiringMismatch("paymaster.defender");
        if (address(paymaster.streamController()) != unit.stream) {
            revert WiringMismatch("paymaster.streamController");
        }
        if (address(paymaster.reservation()) != unit.reservation) {
            revert WiringMismatch("paymaster.reservation");
        }
        if (address(defender.registry()) != cfg.registry) revert WiringMismatch("defender.registry");
        // 8.5.48 (M2e): calling registry() on address(0) reverts the
        // whole script — skip the stream read-back when streams are off.
        // (Found live in the OFF rehearsal: the unguarded read-back was
        // the first streams-off failure in DeployPerPolicyUnit.)
        if (unit.stream != address(0) && stream.registry() != cfg.registry) {
            revert WiringMismatch("stream.registry");
        }
        // Phase 8.5.13 (CH-43): wiring attestation, pre-binding — the
        // deploy cannot proceed to policy creation with a unit whose
        // pointers disagree. The read-backs above check the
        // paymaster's OWN pointers; this checks the components agree
        // with EACH OTHER (reservation back-pointers, defender /
        // controller registry agreement). Reverts `WiringCheckFailed`
        // on any mismatch — the unit is abandoned, never repaired in
        // place.
        VerifyWiringLib.verify(unit.paymaster);

        // --- Step 6: policy. Fresh run creates it; a reuse run (second
        //      invocation of the live two-step flow) reads the policy the
        //      first run bound — creating a second policy on the same
        //      paymaster would revert PaymasterAlreadyBound (F-U7-3). ---
        if (reuse) {
            unit.policyId = registry.paymasterPolicy(unit.paymaster);
            if (unit.policyId == bytes32(0)) revert WiringMismatch("no policy bound to reused paymaster");
            if (registry.getPolicy(unit.policyId).paymaster != unit.paymaster) {
                revert WiringMismatch("policy.paymaster");
            }
            // The reused unit's policy must be the one this run configures:
            // its spend caps come from the policy on-chain, so the funding
            // amount (and fee ceiling) must match the first run's numbers
            // or the derivation below will differ and the gate will stop us.
            if (registry.getPolicy(unit.policyId).maxSpendPerTx != cfg.maxSpendPerTx) {
                revert WiringMismatch("reused policy maxSpendPerTx != config");
            }
        } else {
            SponsorshipPolicy memory policy = SponsorshipPolicy({
                policyId: bytes32(0),
                sponsor: cfg.sponsor,
                paymaster: unit.paymaster,
                entitlementTokenId: cfg.entitlementTokenId,
                entitlementToken: cfg.entitlementToken,
                maxGasPerTx: cfg.maxGasPerTx,
                maxCallGasLimit: 0, // 0 = use maxGasPerTx
                maxVerificationGasLimit: 0,
                maxPreVerificationGas: 0,
                maxSpendPerTx: cfg.maxSpendPerTx,
                perUserCap: cfg.perUserCap,
                sponsorBudget: cfg.sponsorBudget,
                txCountCap: 0,
                dailyTxLimit: 0,
                dailySpendLimit: 0,
                windowSeconds: 0,
                maxTxPerWindow: 0,
                allowedTargets: cfg.allowedTargets,
                allowedSelectors: cfg.allowedSelectors,
                expiry: 0, // 0 = no expiry (deliberate; set an expiry via env in a later revision if wanted)
                status: PolicyStatus.DRAFT,
                requiresReservation: true // FG-8: mandatory reservation at funding
            });
            unit.policyId = registry.createPolicy(policy);
            // Phase 8.5.9 (M-A rewire): the defender was deployed
            // bound to the previewed next ID — the created ID must
            // equal it, or the preview went stale (another policy
            // was created in between) and the unit is mis-bound.
            if (defender.policyId() != unit.policyId) {
                revert WiringMismatch("defender.policyId != created policyId (preview stale)");
            }
            if (registry.paymasterPolicy(unit.paymaster) != unit.policyId) {
                revert WiringMismatch("registry.paymasterPolicy");
            }
            if (registry.getPolicy(unit.policyId).paymaster != unit.paymaster) {
                revert WiringMismatch("policy.paymaster");
            }
        }

        // --- Fee ceiling + defender window, then derivation. ---
        if (paymaster.feeCeiling() != cfg.feeCeiling) {
            paymaster.setFeeCeiling(cfg.feeCeiling);
        }
        if (defender.spendRateWindow() != cfg.spendRateWindow) {
            defender.setSpendRateWindow(cfg.spendRateWindow);
        }
        if (cfg.fundingAmount > 0) {
            (unit.worstPrime, unit.holdback, unit.cap, unit.threshold, unit.window) =
                _deriveForFunding(paymaster, unit.policyId, cfg.fundingAmount);
        } else {
            unit.window = cfg.spendRateWindow;
        }

        // --- Step 7: set the derived defender params (FG-5), read back. ---
        if (cfg.fundingAmount > 0) {
            if (defender.globalSpendCap() != unit.cap) defender.setGlobalSpendCap(unit.cap);
            if (defender.spendRateThreshold() != unit.threshold) {
                defender.setSpendRateThreshold(unit.threshold);
            }
            if (defender.maxAttemptsPerWindow() != cfg.maxAttemptsPerWindow) {
                defender.setMaxAttemptsPerWindow(cfg.maxAttemptsPerWindow);
            }
            if (defender.globalSpendCap() != unit.cap) revert WiringMismatch("defender.globalSpendCap");
            if (defender.spendRateThreshold() != unit.threshold) {
                revert WiringMismatch("defender.spendRateThreshold");
            }
            if (defender.spendRateWindow() != unit.window) revert WiringMismatch("defender.spendRateWindow");
        }

        // Legacy 84-byte paymasterData OFF (116-byte only): contract
        // default is false; flip explicitly + read back before binding
        // freezes the setter, so a reused/older paymaster cannot join
        // this unit with the migration window still open.
        if (paymaster.legacyPaymasterDataAllowed()) {
            paymaster.setLegacyPaymasterDataAllowed(false);
        }
        if (paymaster.legacyPaymasterDataAllowed()) revert WiringMismatch("legacyPaymasterDataAllowed");
        // --- Step 8: allowlist (sets boundPolicyId; second live policy
        //      can never be allowlisted here). ---
        if (!paymaster.allowedPolicies(unit.policyId)) {
            paymaster.setPolicyAllowed(unit.policyId, true);
        }
        if (!paymaster.allowedPolicies(unit.policyId)) revert WiringMismatch("allowlist");
        if (paymaster.boundPolicyId() != unit.policyId) revert WiringMismatch("boundPolicyId");
        // Phase 8.5.13 (CH-43): wiring attestation, post-binding —
        // the bound-policy leg (registry knows the policy and names
        // this paymaster; defender bound to it) only applies once a
        // policy is bound, so it is re-run here, before any funding.
        // A deploy that reaches funding has passed the attestation
        // twice: unwired and bound.
        VerifyWiringLib.verify(unit.paymaster);

        // --- Step 9: authorize the user (when one is configured). ---
        if (cfg.user != address(0)) {
            registry.authorizeUser(unit.policyId, cfg.user, 0);
            if (!registry.isAuthorized(unit.policyId, cfg.user)) revert WiringMismatch("authorization");
        }

        // Deploy-only mode: stop here (no funding, no activation).
        // The operator funds the paymaster and re-runs with reuse.
        if (cfg.fundingAmount == 0) return unit;

        // --- Step 10: funding gate + fund. ---
        if (address(paymaster).balance < cfg.fundingAmount) {
            revert UnitPaymasterUnfunded(
                unit.paymaster, address(paymaster).balance, cfg.fundingAmount
            );
        }
        (bool ok, string memory reason) =
            paymaster.checkFundingGate(unit.policyId, cfg.fundingAmount);
        if (!ok) revert FundingGateFailed(unit.policyId, reason);
        paymaster.fundPolicy(unit.policyId, cfg.fundingAmount);
        unit.depositAfter = paymaster.getDeposit();
        if (unit.depositAfter != cfg.fundingAmount) revert WiringMismatch("depositAfter");
        if (paymaster.fundingSnapshot(unit.policyId) != cfg.fundingAmount) {
            revert WiringMismatch("fundingSnapshot");
        }

        // --- Step 11: activate. ---
        registry.activatePolicy(unit.policyId);
        if (!registry.isPolicyActive(unit.policyId)) revert WiringMismatch("policy not ACTIVE");
        return unit;
    }

    /// @notice Derive (worstPrime, holdback, cap, threshold, window) for
    ///         a funding amount via the paymaster's own derivation, so
    ///         the procedure and the gate can never disagree on the
    ///         arithmetic. Reverts with the gate's rule id on failure.
    function _deriveForFunding(GasPassPaymaster paymaster, bytes32 policyId, uint256 fundingAmount)
        internal
        view
        returns (uint256 worstPrime, uint256 holdback, uint256 cap, uint256 threshold, uint256 window)
    {
        (, worstPrime, holdback, cap, threshold, window) =
            paymaster.fundingDerivation(policyId, fundingAmount);
    }

    function _resolveConfig(address entryPoint, address admin)
        internal
        view
        returns (UnitConfig memory cfg)
    {
        cfg.entryPoint = entryPoint;
        cfg.registry = _requiredEnvAddress(REGISTRY_ENV);
        cfg.nft = _requiredEnvAddress(NFT_ENV);
        cfg.admin = admin;
        cfg.owner = _envAddressOr(OWNER_ENV, admin);
        cfg.guardian = _envAddressOr(GUARDIAN_ENV, address(0));
        cfg.validityWindow = uint48(_envUintOr(VALIDITY_WINDOW_ENV, 900));
        if (cfg.validityWindow < 60 || cfg.validityWindow > 3600) {
            revert InvalidValidityWindow(cfg.validityWindow);
        }
        // 8.5.48 (M1): REQUIRED, no default — undeclared intent fails
        // closed before any broadcast.
        cfg.streamsEnabled = _requiredEnvBool("GASPASS_STREAMS_ENABLED");
        cfg.feeCeiling = _envUintOr("GASPASS_UNIT_FEE_CEILING_WEI", 0);
        cfg.fundingAmount = _envUintOr("GASPASS_UNIT_FUND_AMOUNT_WEI", 0);
        cfg.sponsor = _requiredEnvAddress("GASPASS_UNIT_SPONSOR");
        cfg.user = _envAddressOr("GASPASS_UNIT_USER", address(0));
        cfg.entitlementTokenId = _envUintOr("GASPASS_UNIT_ENTITLEMENT_TOKEN_ID", 0);
        cfg.entitlementToken = _envAddressOr("GASPASS_UNIT_ENTITLEMENT_TOKEN", address(0));
        cfg.maxSpendPerTx = _envUintOr("GASPASS_UNIT_MAX_SPEND_PER_TX_WEI", 0);
        cfg.maxGasPerTx = _envUintOr("GASPASS_UNIT_MAX_GAS_PER_TX", 500_000);
        cfg.perUserCap = _envUintOr("GASPASS_UNIT_PER_USER_CAP_WEI", 10 ether);
        cfg.sponsorBudget = _envUintOr("GASPASS_UNIT_SPONSOR_BUDGET_WEI", 100 ether);
        cfg.spendRateWindow = _envUintOr("GASPASS_UNIT_SPEND_RATE_WINDOW", 3600);
        cfg.maxAttemptsPerWindow = _envUintOr("GASPASS_UNIT_MAX_ATTEMPTS", 0);
        address target = _envAddressOr("GASPASS_UNIT_TARGET", address(0));
        if (target != address(0)) {
            cfg.allowedTargets = new address[](1);
            cfg.allowedTargets[0] = target;
            bytes4 selector = bytes4(uint32(_envUintOr("GASPASS_UNIT_SELECTOR", 0)));
            cfg.allowedSelectors = new bytes4[](1);
            cfg.allowedSelectors[0] = selector;
        }
        cfg.reserver = _envAddressOr("GASPASS_UNIT_RESERVER", address(0));
        cfg.defender = _envAddressOr("GASPASS_UNIT_DEFENDER_ADDRESS", address(0));
        cfg.stream = _envAddressOr("GASPASS_UNIT_STREAM_ADDRESS", address(0));
        cfg.reservation = _envAddressOr("GASPASS_UNIT_RESERVATION_ADDRESS", address(0));
        cfg.paymaster = _envAddressOr("GASPASS_UNIT_PAYMASTER_ADDRESS", address(0));
    }

    function _logSummary(UnitConfig memory cfg, Unit memory unit) internal view {
        console.log("[UNIT] === per-policy unit deployed ===");
        console.log("[UNIT] network: Pharos Atlantic Testnet (688689)");
        console.log("[UNIT] registry (shared):");
        console.log(cfg.registry);
        console.log("[UNIT] nft (shared):");
        console.log(cfg.nft);
        console.log("[UNIT] defender:");
        console.log(unit.defender);
        console.log("[UNIT] streamController:");
        console.log(unit.stream);
        console.log("[UNIT] paymaster:");
        console.log(unit.paymaster);
        console.log("[UNIT] reservation:");
        console.log(unit.reservation);
        console.log("[UNIT] policyId:");
        console.logBytes32(unit.policyId);
        console.log("[UNIT] feeCeiling (wei/gas):");
        console.log(cfg.feeCeiling);
        if (cfg.fundingAmount > 0) {
            console.log("[UNIT] funding (wei):");
            console.log(cfg.fundingAmount);
            console.log("[UNIT] derived cap C_p (wei):");
            console.log(unit.cap);
            console.log("[UNIT] derived threshold T_p (wei/sec):");
            console.log(unit.threshold);
            console.log("[UNIT] deposit after funding (wei):");
            console.log(unit.depositAfter);
        }
    }
}
