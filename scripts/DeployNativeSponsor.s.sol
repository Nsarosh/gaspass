// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {GasPassNativeSponsor} from "../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor, ISponsorRegistryView} from "../contracts/native/ISponsor.sol";

/// @title DeployNativeSponsor — registration-day deploy/configure/verify
///        for GasPassNativeSponsor (Improve2 S1, 2026-12-12).
/// @notice Until now the registration-ready native sponsor had NO deploy
///         script: the organizer-gated registration step
///         (docs/NATIVE_WILLPAY_ADAPTER.md "Registration-ready package"
///         steps 3-4) would have been a hand deploy, with wrong-chainId,
///         wrong-owner and unverified-config risk on the one day it
///         matters. This script makes that step rehearsed and
///         fail-closed:
///
///           - Chain gate: Pharos Atlantic (688689) or local anvil
///             (31337, rehearsal) ONLY. Every other chain reverts,
///             mainnets included. The deployed sponsor always expects
///             Atlantic contexts (expectedChainId = 688689), even in a
///             local rehearsal, so rehearsal config == production config.
///           - The owner must be the deployer: configuration calls are
///             onlyOwner, so a different owner would revert mid-broadcast
///             after the deploy tx landed. Validated BEFORE deploying.
///             Transfer ownership afterwards (two-step) if needed.
///           - Caller model must not be bricked: senderCallerAllowed =
///             false requires a nonzero protocolCaller.
///           - After deploy+configure, the script reads back EVERY
///             config field and runs the fail-closed boundary previews
///             (zero-budget -> Decision 9, gasLimit 300,001 -> 8,
///             wrong chain -> 6) against the deployed contract. Any
///             mismatch reverts. Exact-edge approval is NOT probed
///             here: it would need a real budget grant, and this script
///             never grants budgets (that is a separate owner decision,
///             pinned by unit tests instead).
///           - A deployment record (deployments/native-sponsor.json) is
///             written ONLY on a real --broadcast run, and never
///             overwrites a record naming a different address.
///
///         LIFECYCLE (organizer email 2026-12-12): with
///         NATIVE_SPONSOR_VAULT_MAX_GAS_PRICE_WEI set, the script also
///         calls setVaultMaxGasPrice after pointing the sponsor at the
///         registry (cap BEFORE funding, per starter kit), and
///         read-back verifies maxGasPriceOf(sponsor) on the registry.
///         NOT PERFORMED BY THIS SCRIPT (organizer/owner-gated):
///         locked-balance funding (fundAndLock / organizer lockFor),
///         allowlisting, budget grants, pharosscan verification, and
///         any live type-0x53 transaction.
///         Deploying this contract does not claim live native
///         sponsorship. No keys are read or printed; signing uses
///         Foundry's standard --account/--sender flow.
///
///         MODES (NATIVE_SPONSOR_MODE, default "deploy"):
///           "deploy"  — deploy + configure + read-back + boundary
///                       previews (broadcast only with --broadcast).
///           "dry-run" — same, but reverts if --broadcast was passed.
///           "verify"  — read-only: NATIVE_SPONSOR_ADDRESS + the same
///                       config env; read-back + boundary previews
///                       against the existing deployment. No broadcast.
///
///         CONFIG (env; addresses/parameters only, never keys):
///           REQUIRED: NATIVE_SPONSOR_OWNER (must equal the deployer)
///           OPTIONAL [default] — DEFAULTS TABLE (read before a
///           live run; several defaults are PERMISSIVE, and the
///           script logs a DEFAULT-WARNING line for each one left
///           in force so a rehearsal/live log cannot hide them):
///             NATIVE_SPONSOR_PER_TX_RESERVE_CAP_WEI [0 = NO per-tx
///               reserve cap; budget grants are the only bound]
///             NATIVE_SPONSOR_PER_TX_VALUE_CAP_WEI   [0 = sponsored
///               calls must carry zero value]
///             NATIVE_SPONSOR_MAX_CALLS              [1]
///             NATIVE_SPONSOR_PROTOCOL_CALLER        [address(0) =
///               no protocol caller; sender model only]
///             NATIVE_SPONSOR_SENDER_CALLER_ALLOWED  [true =
///               PERMISSIVE: any sender with a budget grant may
///               call; set false + a protocolCaller to restrict]
///             NATIVE_SPONSOR_REGISTRY               [Atlantic
///               SponsorRegistry on 688689, address(0) on anvil]
///             NATIVE_SPONSOR_VAULT_MAX_GAS_PRICE_WEI [0 = registry
///               gas-price cap NOT set by this script — set it
///               before funding per starter kit, e.g.
///               10000000000 for 10 gwei]
///             NATIVE_SPONSOR_GUARDIAN               [address(0) =
///               NO guardian: nobody can pause except owner]
///             NATIVE_SPONSOR_OPERATOR               [address(0) =
///               no operator; owner-only operations]
///             NATIVE_SPONSOR_TARGET_ALLOWLIST       [false =
///               PERMISSIVE: any target allowed by budget rules;
///               true requires allowlisting targets first]
///             NATIVE_SPONSOR_PAYER_DATA_ALLOWED     [false =
///               payerData rejected]
///           Defaults are unchanged for compatibility with the
///           already-deployed sponsor's verify mode; tightening any
///           of them is an explicit owner decision via env, logged
///           below, never a silent script change.
contract DeployNativeSponsor is Script {
    uint256 internal constant ATLANTIC_CHAIN_ID = 688689;
    uint256 internal constant ANVIL_CHAIN_ID = 31337;
    /// @notice SponsorRegistry evidenced in-repo (evidence/challenge-sponsor).
    address internal constant ATLANTIC_SPONSOR_REGISTRY = 0x6971878D08a820dCd2ac83a879752788aDE4F6C5;
    string internal constant RECORD_PATH = "deployments/native-sponsor.json";
    /// @notice Probe sender for boundary previews: no budget is ever
    ///         granted to it by this script, so Decision 9 must hold.
    address internal constant PROBE_SENDER = address(0x0000000000000000000000000000000000009A55);

    string internal constant MODE_ENV = "NATIVE_SPONSOR_MODE";
    string internal constant ADDRESS_ENV = "NATIVE_SPONSOR_ADDRESS";
    string internal constant OWNER_ENV = "NATIVE_SPONSOR_OWNER";

    error UnsupportedChain(uint256 chainId);
    error MissingConfig(string name);
    error UnknownMode(string mode);
    error BroadcastNotAllowedInDryRun();
    error ZeroOwner();
    error OwnerMustBeDeployer(address owner, address deployer);
    error BrickedCallerModel();
    error CapWithoutRegistry();
    error ZeroMaxCalls();
    error ConfigMismatch(string field);
    error BoundaryMismatch(string check, uint8 decision);
    error RecordExistsForOtherAddress(address recorded, address deployed);
    error SponsorHasNoCode(address sponsor);

    struct NativeConfig {
        address owner;
        uint256 perTxReserveCap;
        uint256 perTxValueCap;
        uint256 maxCalls;
        address protocolCaller;
        bool senderCallerAllowed;
        address sponsorRegistry;
        uint256 vaultMaxGasPriceWei;
        address guardian;
        address operator;
        bool targetAllowlistEnabled;
        bool payerDataAllowed;
    }

    // ─── Gates + config ─────────────────────────────────────────────────

    function requireSupportedChain() public view {
        if (block.chainid != ATLANTIC_CHAIN_ID && block.chainid != ANVIL_CHAIN_ID) {
            revert UnsupportedChain(block.chainid);
        }
    }

    /// @notice Fail-closed config validation (no env access — testable).
    function validateConfig(NativeConfig memory cfg) public pure {
        if (cfg.owner == address(0)) revert ZeroOwner();
        if (cfg.maxCalls == 0) revert ZeroMaxCalls();
        if (!cfg.senderCallerAllowed && cfg.protocolCaller == address(0)) {
            revert BrickedCallerModel();
        }
        if (cfg.vaultMaxGasPriceWei != 0 && cfg.sponsorRegistry == address(0)) {
            revert CapWithoutRegistry();
        }
    }

    function loadConfig() public returns (NativeConfig memory cfg) {
        requireSupportedChain();
        address owner;
        try vm.envAddress(OWNER_ENV) returns (address o) {
            owner = o;
        } catch {
            revert MissingConfig(OWNER_ENV);
        }
        cfg = NativeConfig({
            owner: owner,
            perTxReserveCap: vm.envOr("NATIVE_SPONSOR_PER_TX_RESERVE_CAP_WEI", uint256(0)),
            perTxValueCap: vm.envOr("NATIVE_SPONSOR_PER_TX_VALUE_CAP_WEI", uint256(0)),
            maxCalls: vm.envOr("NATIVE_SPONSOR_MAX_CALLS", uint256(1)),
            protocolCaller: vm.envOr("NATIVE_SPONSOR_PROTOCOL_CALLER", address(0)),
            senderCallerAllowed: vm.envOr("NATIVE_SPONSOR_SENDER_CALLER_ALLOWED", true),
            sponsorRegistry: vm.envOr(
                "NATIVE_SPONSOR_REGISTRY", block.chainid == ATLANTIC_CHAIN_ID ? ATLANTIC_SPONSOR_REGISTRY : address(0)
            ),
            vaultMaxGasPriceWei: vm.envOr("NATIVE_SPONSOR_VAULT_MAX_GAS_PRICE_WEI", uint256(0)),
            guardian: vm.envOr("NATIVE_SPONSOR_GUARDIAN", address(0)),
            operator: vm.envOr("NATIVE_SPONSOR_OPERATOR", address(0)),
            targetAllowlistEnabled: vm.envOr("NATIVE_SPONSOR_TARGET_ALLOWLIST", false),
            payerDataAllowed: vm.envOr("NATIVE_SPONSOR_PAYER_DATA_ALLOWED", false)
        });
        validateConfig(cfg);
    }

    // ─── Deploy + configure ─────────────────────────────────────────────

    /// @notice Deploys and configures the sponsor. No broadcast handling
    ///         here: run() wraps this in startBroadcast for a live run;
    ///         called directly (tests, dry-run) the caller is deployer.
    /// @dev Only non-default settings are sent (constructor defaults:
    ///      perTxValueCap 0, maxCalls 1, senderCallerAllowed true,
    ///      allowlist/payerData off, no protocolCaller/registry/roles);
    ///      verifyConfig reads back every field regardless. Ordering:
    ///      protocolCaller is set BEFORE senderCallerAllowed=false, as
    ///      the contract requires.
    function deployAndConfigure(NativeConfig memory cfg) public returns (GasPassNativeSponsor sponsor) {
        requireSupportedChain();
        validateConfig(cfg);
        // Who will the sponsor see as msg.sender on configure calls?
        // Under startBroadcast (live, or forge's dry-run simulation of
        // it) every call is a transaction from the deployer EOA, which
        // is msg.sender here. Called directly without broadcast (unit
        // tests), calls originate from this script contract instead.
        address configureCaller = vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)
            || vm.isContext(VmSafe.ForgeContext.ScriptDryRun)
            ? msg.sender
            : address(this);
        if (cfg.owner != configureCaller) revert OwnerMustBeDeployer(cfg.owner, configureCaller);

        sponsor = new GasPassNativeSponsor(cfg.owner, ATLANTIC_CHAIN_ID, cfg.perTxReserveCap);
        if (cfg.perTxValueCap != 0) sponsor.setPerTxValueCap(cfg.perTxValueCap);
        if (cfg.maxCalls != 1) sponsor.setMaxCalls(cfg.maxCalls);
        if (cfg.protocolCaller != address(0)) sponsor.setProtocolCaller(cfg.protocolCaller);
        if (!cfg.senderCallerAllowed) sponsor.setSenderCallerAllowed(false);
        if (cfg.sponsorRegistry != address(0)) sponsor.setSponsorRegistry(cfg.sponsorRegistry);
        // Registry cap before any funding (starter-kit order).
        if (cfg.vaultMaxGasPriceWei != 0) sponsor.setVaultMaxGasPrice(cfg.vaultMaxGasPriceWei);
        if (cfg.guardian != address(0)) sponsor.setGuardian(cfg.guardian, true);
        if (cfg.operator != address(0)) sponsor.setOperator(cfg.operator, true);
        if (cfg.targetAllowlistEnabled) sponsor.setTargetAllowlistEnabled(true);
        if (cfg.payerDataAllowed) sponsor.setPayerDataAllowed(true);

        console.log("NATIVE_SPONSOR_DEPLOYED:", address(sponsor));
        console.log("NATIVE_SPONSOR_OWNER:", cfg.owner);
        console.log("NATIVE_SPONSOR_EXPECTED_CHAIN_ID:", ATLANTIC_CHAIN_ID);
        console.log("NATIVE_SPONSOR_PROTOCOL_CALLER:", cfg.protocolCaller);
        console.log("NATIVE_SPONSOR_SENDER_CALLER_ALLOWED:", cfg.senderCallerAllowed);
        // Default-clarity warnings: permissive/unset defaults must be
        // visible in every deploy log, not buried in the header.
        if (cfg.perTxReserveCap == 0) {
            console.log("DEFAULT-WARNING: perTxReserveCap=0 (no per-tx reserve cap; budget grants are the only bound)");
        }
        if (cfg.senderCallerAllowed) {
            console.log("DEFAULT-WARNING: senderCallerAllowed=true (any sender with a budget grant may call)");
        }
        if (cfg.vaultMaxGasPriceWei == 0) {
            console.log("DEFAULT-WARNING: vaultMaxGasPriceWei=0 (registry gas-price cap NOT set; set before funding)");
        }
        if (cfg.guardian == address(0)) {
            console.log("DEFAULT-WARNING: guardian=address(0) (no pause guardian; owner only)");
        }
        if (!cfg.targetAllowlistEnabled) {
            console.log("DEFAULT-WARNING: targetAllowlistEnabled=false (any target allowed by budget rules)");
        }
    }

    // ─── Read-back + boundary verification ──────────────────────────────

    /// @notice Reads back every config field; reverts on first mismatch.
    function verifyConfig(address sponsorAddr, NativeConfig memory cfg) public returns (bool) {
        if (sponsorAddr.code.length == 0) revert SponsorHasNoCode(sponsorAddr);
        GasPassNativeSponsor s = GasPassNativeSponsor(payable(sponsorAddr));
        if (s.owner() != cfg.owner) revert ConfigMismatch("owner");
        if (s.expectedChainId() != ATLANTIC_CHAIN_ID) revert ConfigMismatch("expectedChainId");
        if (s.perTxReserveCap() != cfg.perTxReserveCap) revert ConfigMismatch("perTxReserveCap");
        if (s.perTxValueCap() != cfg.perTxValueCap) revert ConfigMismatch("perTxValueCap");
        if (s.maxCalls() != cfg.maxCalls) revert ConfigMismatch("maxCalls");
        if (s.protocolCaller() != cfg.protocolCaller) revert ConfigMismatch("protocolCaller");
        if (s.senderCallerAllowed() != cfg.senderCallerAllowed) {
            revert ConfigMismatch("senderCallerAllowed");
        }
        if (s.sponsorRegistry() != cfg.sponsorRegistry) revert ConfigMismatch("sponsorRegistry");
        if (cfg.vaultMaxGasPriceWei != 0) {
            uint256 capOnRegistry = ISponsorRegistryView(cfg.sponsorRegistry).maxGasPriceOf(sponsorAddr);
            if (capOnRegistry != cfg.vaultMaxGasPriceWei) {
                revert ConfigMismatch("vaultMaxGasPriceWei");
            }
        }
        if (s.targetAllowlistEnabled() != cfg.targetAllowlistEnabled) {
            revert ConfigMismatch("targetAllowlistEnabled");
        }
        if (s.payerDataAllowed() != cfg.payerDataAllowed) revert ConfigMismatch("payerDataAllowed");
        if (s.frozen()) revert ConfigMismatch("frozen");
        if (cfg.guardian != address(0) && !s.isGuardian(cfg.guardian)) {
            revert ConfigMismatch("guardian");
        }
        if (cfg.operator != address(0) && !s.isOperator(cfg.operator)) {
            revert ConfigMismatch("operator");
        }
        console.log("NATIVE_SPONSOR_CONFIG_READBACK: OK");
        return true;
    }

    function _probeCtx(uint256 chainId, uint64 gasLimit) internal pure returns (ISponsor.PaymentContext memory ctx) {
        ISponsor.Call[] memory calls = new ISponsor.Call[](1);
        calls[0] = ISponsor.Call({to: address(0x0000000000000000000000000000000000007A9E), value: 0, data: ""});
        ctx = ISponsor.PaymentContext({
            chainId: chainId,
            sender: PROBE_SENDER,
            nonce: 0,
            gasLimit: gasLimit,
            maxFeePerGas: 1, // 1 wei: reserve stays under any sane per-tx/selector cap
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }

    /// @notice Fail-closed boundary previews against the deployed
    ///         contract (view-only; grants nothing, consumes nothing):
    ///         zero-budget probe -> 9, gasLimit 300,001 -> 8 (parity
    ///         codes), wrong chain -> 6 (local). Note: with the target
    ///         allowlist enabled the zero-budget probe still returns 9
    ///         only if the probe target is allowlisted — allowlist
    ///         configs must allowlist targets before this check, or
    ///         the check fails closed with BoundaryMismatch (by
    ///         design: an unverifiable boundary is not a pass).
    function verifyBoundaryPreviews(address sponsorAddr) public returns (bool) {
        GasPassNativeSponsor s = GasPassNativeSponsor(payable(sponsorAddr));
        (uint8 d9,,) = s.checkPayment(_probeCtx(ATLANTIC_CHAIN_ID, 100_000));
        if (d9 != s.DECISION_INSUFFICIENT_BUDGET()) revert BoundaryMismatch("zero-budget", d9);
        (uint8 d8,,) = s.checkPayment(_probeCtx(ATLANTIC_CHAIN_ID, 300_001));
        if (d8 != s.DECISION_GAS_LIMIT_TOO_HIGH()) revert BoundaryMismatch("gas-bound", d8);
        (uint8 d6,,) = s.checkPayment(_probeCtx(ATLANTIC_CHAIN_ID + 1, 100_000));
        if (d6 != s.DECISION_INVALID_REQUEST()) revert BoundaryMismatch("wrong-chain", d6);
        console.log("NATIVE_SPONSOR_BOUNDARY_PREVIEWS: OK (9 zero-budget, 8 gas-bound, 6 wrong-chain)");
        return true;
    }

    // ─── Record (broadcast only) ────────────────────────────────────────

    function _writeRecord(address sponsorAddr, NativeConfig memory cfg) internal {
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) return;
        if (vm.exists(RECORD_PATH)) {
            string memory existing = vm.readFile(RECORD_PATH);
            address recorded = vm.parseJsonAddress(existing, ".gasPassNativeSponsor");
            if (recorded != sponsorAddr) revert RecordExistsForOtherAddress(recorded, sponsorAddr);
            return;
        }
        string memory json = vm.serializeAddress("nativeSponsor", "gasPassNativeSponsor", sponsorAddr);
        json = vm.serializeAddress("nativeSponsor", "owner", cfg.owner);
        json = vm.serializeUint("nativeSponsor", "chainId", block.chainid);
        json = vm.serializeUint("nativeSponsor", "expectedChainId", ATLANTIC_CHAIN_ID);
        json = vm.serializeAddress("nativeSponsor", "protocolCaller", cfg.protocolCaller);
        json = vm.serializeBool("nativeSponsor", "senderCallerAllowed", cfg.senderCallerAllowed);
        json = vm.serializeAddress("nativeSponsor", "sponsorRegistry", cfg.sponsorRegistry);
        json = vm.serializeUint("nativeSponsor", "vaultMaxGasPriceWei", cfg.vaultMaxGasPriceWei);
        vm.writeJson(json, RECORD_PATH);
        console.log("NATIVE_SPONSOR_RECORD_WRITTEN:", RECORD_PATH);
    }

    // ─── run() ──────────────────────────────────────────────────────────

    function run() external {
        requireSupportedChain();
        string memory mode = vm.envOr(MODE_ENV, string("deploy"));
        bytes32 modeHash = keccak256(bytes(mode));
        if (modeHash == keccak256(bytes("verify"))) {
            address sponsorAddr;
            try vm.envAddress(ADDRESS_ENV) returns (address a) {
                sponsorAddr = a;
            } catch {
                revert MissingConfig(ADDRESS_ENV);
            }
            NativeConfig memory cfg = loadConfig();
            verifyConfig(sponsorAddr, cfg);
            verifyBoundaryPreviews(sponsorAddr);
            console.log("VERIFY_DONE");
        } else if (modeHash == keccak256(bytes("dry-run"))) {
            if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
                revert BroadcastNotAllowedInDryRun();
            }
            _runDeploy(false);
        } else if (modeHash == keccak256(bytes("deploy"))) {
            _runDeploy(true);
        } else {
            revert UnknownMode(mode);
        }
    }

    function _runDeploy(bool broadcast) internal {
        NativeConfig memory cfg = loadConfig();
        GasPassNativeSponsor sponsor;
        // Always startBroadcast: without --broadcast forge only
        // SIMULATES the transactions (dry-run mode additionally
        // reverts above if real broadcast was requested), and the
        // simulation must originate configure calls from the deployer
        // EOA exactly like the live run, or onlyOwner would fail in
        // rehearsal while passing live (or vice versa).
        vm.startBroadcast();
        sponsor = deployAndConfigure(cfg);
        vm.stopBroadcast();
        broadcast; // mode already enforced by caller
        verifyConfig(address(sponsor), cfg);
        verifyBoundaryPreviews(address(sponsor));
        _writeRecord(address(sponsor), cfg);
        console.log("DEPLOY_NATIVE_SPONSOR_DONE");
        console.log(
            "NEXT (not done here): pharosscan verify + locked-balance funding + budget grants + reply address to organizer"
        );
    }
}
