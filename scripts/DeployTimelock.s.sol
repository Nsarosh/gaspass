// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

/// @notice Minimal owner() interface for the Step-4 ownership check.
/// @dev File level: Solidity forbids interface declarations inside contracts.
interface IOwnable {
    function owner() external view returns (address);
}

/// @title DeployTimelock — timelock / multisig deployment script (D-5, input 6)
/// @notice Phase 8.5.65, Sergeant 3. Implements the 7-step setup design from
///         Phase 8.5.46 S2 §3 (Deployment_Inputs_Tracker.md input 6) as code.
///
///         Adopted parameters (D-5, VERIFIED in docs/PHASE_8_5_11_D3_D6_ADOPTION.md):
///           - minDelay = 86400 s (24 h), adopted exactly
///           - proposer = deployer multisig (address supplied by the owner)
///           - executor = address(0) (anyone may execute after the delay)
///           - canceller = proposer (the deployer multisig)
///           - admin = address(0) (self-administered; no separate admin key)
///           - deployer renounces roles after wiring (CH-9)
///
///         ANVIL ONLY. This script deploys and proves the timelock on a local
///         Anvil chain (chain id 31337) and NOTHING ELSE. It reverts on every
///         other chain id — mainnet (1), Pharos Pacific mainnet (1672), and
///         Pharos Atlantic testnet (688689) included. It does NOT inherit
///         NetworkSafetyGateLive (which gates on Atlantic 688689) precisely
///         because this script must never run there. The live-run variant for
///         Atlantic must swap this gate for NetworkSafetyGateLive; that swap
///         is a deliberate, reviewed change, not a flag in this file.
///
///         NO SIGNERS ARE CREATED HERE. The multisig is an owner act (Step 1
///         of the design): the owner creates it with the wallet software of
///         their choice and supplies its address via TIMELOCK_PROPOSER. This
///         script never generates, records, or handles key material. Signer
///         addresses/roles and the setup authorization are still needed from
///         the owner — this script takes the multisig ADDRESS as input only.
///
///         CONFIG (env vars; addresses and parameters only, never keys):
///           REQUIRED:
///             TIMELOCK_PROPOSER — deployer multisig address (Step 0/1 output)
///           MODES (TIMELOCK_MODE, default "deploy"):
///             "deploy"   — Steps 0–5: validate config, deploy, role read-back,
///                          ownership check, renouncement read-back; then print
///                          the Step-6 proof-operation calldata for the multisig
///                          to submit (schedule -> wait 24 h -> execute).
///             "verify"   — read-only: TIMELOCK_ADDRESS required, plus
///                          TIMELOCK_DEPLOYER (the deploying address, for
///                          the deployer-holds-no-role check); re-runs the
///                          FULL Step-3 role read-back (same `verifyRoles`
///                          as deploy, incl. admin-still-held and
///                          deployer-holds-nothing) + Step-4 ownership
///                          check + Step-6 operation-state read for
///                          TIMELOCK_OP_ID (if set). No broadcast, no
///                          deployment, no state change.
///             "dry-run"  — same as "deploy" but reverts if --broadcast was
///                          passed; nothing is sent. (`forge script` without
///                          --broadcast is already a simulation; this mode
///                          makes that explicit and fail-closed.)
///           OPTIONAL (defaults in brackets):
///             TIMELOCK_MIN_DELAY [86400] — must equal the adopted 86400
///                          unless TIMELOCK_ALLOW_NONSTANDARD_DELAY=1.
///             TIMELOCK_EXECUTOR [address(0)] — executor role grantee.
///             TIMELOCK_ADMIN [address(0)] — admin field. Deploy REQUIRES
///                          address(0) (self-administered, the adopted
///                          D-5 value): a nonzero admin is rejected at
///                          config validation with
///                          NonzeroAdminNotSupported (Phase 8.5.66 S2,
///                          B-03 — the old TIMELOCK_ADMIN_NONZERO_ACK
///                          escape hatch was dead: the deploy and the
///                          Step-3 read-back run in the same script run,
///                          so no window exists for an out-of-band
///                          renounce between them). Verify mode ACCEPTS a
///                          nonzero admin as the expected admin of an
///                          EXISTING timelock and fails closed
///                          (AdminStillHeld) if it still holds
///                          DEFAULT_ADMIN_ROLE.
///             TIMELOCK_DEPLOYER — REQUIRED in verify mode: the address
///                          that deployed the timelock. Verify fails if
///                          it holds any role (Phase 8.5.66 S2, B-02).
///             TIMELOCK_ADDRESS — existing timelock (verify mode; also the
///                          reuse target for a re-run's read-back).
///             TIMELOCK_TARGET — optional unit/target address whose owner()
///                          must equal the timelock (Step-4 check).
///             TIMELOCK_OP_ID — operation id for verify-mode Step-6 state read.
///
///         VERIFY MODE (Phase 8.5.66 S2, B-02): verify re-runs the FULL
///         Step-3 role read-back — the same `verifyRoles` the deploy
///         path runs — including the deployer-holds-no-role checks
///         (TIMELOCK_DEPLOYER, required) and the admin-still-held check
///         (TIMELOCK_ADMIN as stated, when nonzero). A verify that
///         skipped those checks could return VERIFY_DONE for a
///         timelock whose admin role had been granted to a stranger
///         out-of-band; it no longer can for any KNOWN party.
///
///         CORRECTION vs the 8.5.46 design doc: the doc's Step 3 writes
///         `minDelay() == 86400`. OpenZeppelin v5.7.0 (the vendored lib)
///         exposes the delay as `getMinDelay()`, not `minDelay()`; this
///         script reads back `getMinDelay()`. Same value, correct getter.
///
///         LIMITATION (stated, not hidden): OpenZeppelin AccessControl has
///         no role enumeration, so the Step-3 read-back proves the expected
///         holders hold their roles and the deployer holds none — it cannot
///         prove that NO OTHER address holds a role. Verify mode checks
///         every KNOWN party (proposer, executor, the admin and deployer
///         as stated, the timelock itself); a wholly unknown address
///         holding a role can only be found from the deployment receipt.
///         The deployment log must record the deploy transaction so the
///         role grants can be audited from the deployment receipt instead.
contract DeployTimelock is Script {
    // ─── Adopted constants (D-5) ────────────────────────────────────────────
    uint256 internal constant ADOPTED_MIN_DELAY = 86400;
    uint256 internal constant ANVIL_CHAIN_ID = 31337;
    uint256 internal constant ATLANTIC_CHAIN_ID = 688689;
    uint256 internal constant PHAROS_MAINNET_CHAIN_ID = 1672;
    uint256 internal constant ETH_MAINNET_CHAIN_ID = 1;

    bytes32 internal constant PROPOSER_ROLE = keccak256("PROPOSER_ROLE");
    bytes32 internal constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 internal constant CANCELLER_ROLE = keccak256("CANCELLER_ROLE");
    bytes32 internal constant DEFAULT_ADMIN_ROLE = 0x00;

    // ─── Env var names ──────────────────────────────────────────────────────
    string internal constant PROPOSER_ENV = "TIMELOCK_PROPOSER";
    string internal constant MIN_DELAY_ENV = "TIMELOCK_MIN_DELAY";
    string internal constant EXECUTOR_ENV = "TIMELOCK_EXECUTOR";
    string internal constant ADMIN_ENV = "TIMELOCK_ADMIN";
    string internal constant MODE_ENV = "TIMELOCK_MODE";
    string internal constant ADDRESS_ENV = "TIMELOCK_ADDRESS";
    string internal constant TARGET_ENV = "TIMELOCK_TARGET";
    string internal constant OP_ID_ENV = "TIMELOCK_OP_ID";
    string internal constant DEPLOYER_ENV = "TIMELOCK_DEPLOYER";
    string internal constant ALLOW_NONSTANDARD_DELAY_ENV = "TIMELOCK_ALLOW_NONSTANDARD_DELAY";

    // ─── Errors ─────────────────────────────────────────────────────────────
    error NotAnvilChain(uint256 chainId);
    error MainnetRejected(uint256 chainId);
    error AtlanticRejected();
    error MissingConfig(string name);
    error MinDelayNotAdopted(uint256 got, uint256 adopted);
    error ZeroProposer();
    error UnknownMode(string mode);
    error BroadcastNotAllowedInDryRun();
    error RoleReadbackMismatch(string check, address account, bool hasRole);
    error MinDelayMismatch(uint256 actual, uint256 expected);
    error AdminStillHeld(address admin);
    /// @notice Phase 8.5.66 (S2, B-03): deploy was given a nonzero admin.
    ///         The old TIMELOCK_ADMIN_NONZERO_ACK escape hatch is removed:
    ///         the deploy and the Step-3 read-back run in the same script
    ///         run, so no window exists for an out-of-band renounce
    ///         between them and the path could never execute. The only
    ///         supported deploy-time admin is address(0)
    ///         (self-administered, the adopted D-5 value). Verify mode
    ///         still accepts a nonzero admin (see loadVerifyConfig).
    error NonzeroAdminNotSupported(address admin);
    error OwnershipMismatch(address target, address actualOwner, address expectedOwner);
    error TargetHasNoOwner(address target);
    /// @notice The proposer (the multisig) must be a different address from
    ///         the deployer EOA. A proposer that IS the deployer means a
    ///         single key can propose — the multisig does not exist yet.
    error ProposerIsDeployer(address proposer);

    struct TimelockConfig {
        uint256 minDelay;
        address proposer;
        address executor;
        address admin;
        bool allowNonstandardDelay;
    }

    // ─── Step 0 — config ────────────────────────────────────────────────────

    /// @notice Reads the timelock config from env (no validation — shared
    ///         by the deploy and verify loaders, which validate for their
    ///         own mode below).
    function _readConfigFromEnv() internal returns (TimelockConfig memory cfg) {
        address proposer;
        try vm.envAddress(PROPOSER_ENV) returns (address p) {
            proposer = p;
        } catch {
            revert MissingConfig(PROPOSER_ENV);
        }
        cfg = TimelockConfig({
            minDelay: vm.envOr(MIN_DELAY_ENV, ADOPTED_MIN_DELAY),
            proposer: proposer,
            executor: vm.envOr(EXECUTOR_ENV, address(0)),
            admin: vm.envOr(ADMIN_ENV, address(0)),
            allowNonstandardDelay: vm.envOr(ALLOW_NONSTANDARD_DELAY_ENV, false)
        });
    }

    /// @notice Reads and validates the timelock config from env, for a
    ///         DEPLOY run.
    /// @dev Pure validation lives in validateConfig so tests can exercise it
    ///      without env vars (vm.setEnv leaks across parallel test runs).
    function loadConfig() public returns (TimelockConfig memory cfg) {
        cfg = _readConfigFromEnv();
        validateConfig(cfg);
    }

    /// @notice Reads and validates the timelock config from env, for a
    ///         VERIFY run (Phase 8.5.66 S2, B-02/B-03). Verify audits an
    ///         EXISTING timelock, which may have been deployed with a
    ///         nonzero admin (before B-03, or by another tool) — so, unlike
    ///         deploy validation, a nonzero admin is accepted here as the
    ///         EXPECTED admin, and verifyRoles() fails closed
    ///         (AdminStillHeld) if it still holds DEFAULT_ADMIN_ROLE.
    function loadVerifyConfig() public returns (TimelockConfig memory cfg) {
        cfg = _readConfigFromEnv();
        if (cfg.proposer == address(0)) revert ZeroProposer();
        if (cfg.minDelay != ADOPTED_MIN_DELAY && !cfg.allowNonstandardDelay) {
            revert MinDelayNotAdopted(cfg.minDelay, ADOPTED_MIN_DELAY);
        }
    }

    /// @notice Fail-closed config validation for DEPLOY (no env access —
    ///         testable). A nonzero admin is rejected outright: the old
    ///         ack escape hatch could never execute (B-03).
    function validateConfig(TimelockConfig memory cfg) public pure {
        if (cfg.proposer == address(0)) revert ZeroProposer();
        if (cfg.minDelay != ADOPTED_MIN_DELAY && !cfg.allowNonstandardDelay) {
            revert MinDelayNotAdopted(cfg.minDelay, ADOPTED_MIN_DELAY);
        }
        if (cfg.admin != address(0)) {
            revert NonzeroAdminNotSupported(cfg.admin);
        }
    }

    // ─── Chain gate — Anvil only ────────────────────────────────────────────

    /// @notice Reverts unless the connected chain is Anvil (31337).
    function requireAnvilOnly() public view {
        uint256 chainId = block.chainid;
        if (chainId == ETH_MAINNET_CHAIN_ID || chainId == PHAROS_MAINNET_CHAIN_ID) {
            revert MainnetRejected(chainId);
        }
        if (chainId == ATLANTIC_CHAIN_ID) revert AtlanticRejected();
        if (chainId != ANVIL_CHAIN_ID) revert NotAnvilChain(chainId);
    }

    // ─── Step 2 — deploy ────────────────────────────────────────────────────

    /// @notice Deploys the TimelockController with the validated config.
    /// @dev No broadcast handling here: run() wraps this in startBroadcast
    ///      for a live (--broadcast) run; called directly (tests, dry-run
    ///      simulation) the deployer is the caller. Returns the timelock.
    function deployTimelock(TimelockConfig memory cfg) public returns (TimelockController timelock) {
        requireAnvilOnly();
        validateConfig(cfg);
        // The caller here is the deployer. The proposer must be the
        // multisig contract, never the deployer EOA (else a single key
        // could propose and the Step-3/5 read-back would fail closed).
        if (cfg.proposer == msg.sender) revert ProposerIsDeployer(cfg.proposer);
        address[] memory proposers = new address[](1);
        proposers[0] = cfg.proposer;
        address[] memory executors = new address[](1);
        executors[0] = cfg.executor;
        timelock = new TimelockController(cfg.minDelay, proposers, executors, cfg.admin);
        console.log("TIMELOCK_DEPLOYED:", address(timelock));
        console.log("TIMELOCK_MIN_DELAY:", cfg.minDelay);
        console.log("TIMELOCK_PROPOSER:", cfg.proposer);
        console.log("TIMELOCK_EXECUTOR:", cfg.executor);
        console.log("TIMELOCK_ADMIN:", cfg.admin);
    }

    // ─── Step 3 — role read-back ────────────────────────────────────────────

    /// @notice Step-3 read-back: minDelay + every role grant, exactly as the
    ///         design requires. Reverts on the first mismatch (fail closed).
    /// @param timelockAddr The deployed timelock.
    /// @param cfg The config it was deployed with.
    /// @param deployer The deploying address — must hold NO role afterwards.
    function verifyRoles(address timelockAddr, TimelockConfig memory cfg, address deployer)
        public
        view
        returns (bool ok)
    {
        TimelockController timelock = TimelockController(payable(timelockAddr));
        uint256 delay = timelock.getMinDelay();
        if (delay != cfg.minDelay) revert MinDelayMismatch(delay, cfg.minDelay);
        _requireRole(timelock, PROPOSER_ROLE, cfg.proposer, true, "proposer");
        _requireRole(timelock, CANCELLER_ROLE, cfg.proposer, true, "canceller");
        _requireRole(timelock, EXECUTOR_ROLE, cfg.executor, true, "executor");
        // Self-administered: the timelock itself holds DEFAULT_ADMIN_ROLE.
        _requireRole(timelock, DEFAULT_ADMIN_ROLE, timelockAddr, true, "self-admin");
        // The deployer must hold no role after wiring (CH-9).
        _requireRole(timelock, PROPOSER_ROLE, deployer, false, "deployer-proposer");
        _requireRole(timelock, CANCELLER_ROLE, deployer, false, "deployer-canceller");
        _requireRole(timelock, EXECUTOR_ROLE, deployer, false, "deployer-executor");
        _requireRole(timelock, DEFAULT_ADMIN_ROLE, deployer, false, "deployer-admin");
        // A nonzero admin must have renounced by read-back time.
        if (cfg.admin != address(0)) {
            if (timelock.hasRole(DEFAULT_ADMIN_ROLE, cfg.admin)) {
                revert AdminStillHeld(cfg.admin);
            }
        }
        console.log("STEP3_ROLE_READBACK: OK");
        return true;
    }

    function _requireRole(
        TimelockController timelock,
        bytes32 role,
        address account,
        bool expected,
        string memory check
    ) internal view {
        bool has = timelock.hasRole(role, account);
        if (has != expected) revert RoleReadbackMismatch(check, account, has);
    }

    // ─── Step 4 — ownership check ───────────────────────────────────────────

    /// @notice Step-4 check: a unit/target's owner() must be the timelock.
    /// @dev Reverts if the target has no owner() (non-Ownable target) so a
    ///      silent pass is impossible.
    function verifyOwnership(address target, address timelockAddr) public view returns (bool ok) {
        if (target == address(0)) return true; // no target configured: nothing to check
        address actualOwner;
        try IOwnable(target).owner() returns (address o) {
            actualOwner = o;
        } catch {
            revert TargetHasNoOwner(target);
        }
        if (actualOwner != timelockAddr) {
            revert OwnershipMismatch(target, actualOwner, timelockAddr);
        }
        console.log("STEP4_OWNERSHIP: OK target:", target);
        console.log("STEP4_OWNER:", actualOwner);
        return true;
    }

    // ─── Step 6 — proof operation ───────────────────────────────────────────

    /// @notice The Step-6 proof operation: a no-op `updateDelay(minDelay)` on
    ///         the timelock itself. Proves schedule -> wait 24 h -> execute
    ///         without touching any funded unit. Only the multisig (proposer)
    ///         may schedule it; anyone may execute it after the delay.
    /// @dev Phase 8.5.66 (S2, B-04): encodes the timelock's LIVE delay
    ///      (getMinDelay), not the adopted constant — with a nonstandard
    ///      delay the old encoding of updateDelay(86400) would have
    ///      CHANGED the delay instead of proving a no-op.
    function proofOperation(address timelockAddr)
        public
        view
        returns (
            address target,
            uint256 value,
            bytes memory data,
            bytes32 predecessor,
            bytes32 salt,
            bytes32 opId
        )
    {
        TimelockController timelock = TimelockController(payable(timelockAddr));
        target = timelockAddr;
        value = 0;
        data = abi.encodeCall(TimelockController.updateDelay, (timelock.getMinDelay()));
        predecessor = bytes32(0);
        salt = bytes32(0);
        opId = timelock.hashOperation(target, value, data, predecessor, salt);
    }

    /// @notice Step-6 state read for verify mode: reports an operation's state.
    function reportOperationState(address timelockAddr, bytes32 opId) public view {
        TimelockController timelock = TimelockController(payable(timelockAddr));
        TimelockController.OperationState state = timelock.getOperationState(opId);
        uint256 readyAt = timelock.getTimestamp(opId);
        console.log("STEP6_OP_ID:");
        console.logBytes32(opId);
        console.log("STEP6_OP_STATE:", uint256(state)); // 0 Unset, 1 Waiting, 2 Ready, 3 Done
        console.log("STEP6_OP_READY_AT:", readyAt);
    }

    // ─── run() — mode dispatch ──────────────────────────────────────────────

    function run() external {
        requireAnvilOnly();
        string memory mode = vm.envOr(MODE_ENV, string("deploy"));

        if (keccak256(bytes(mode)) == keccak256(bytes("verify"))) {
            _runVerify();
        } else if (keccak256(bytes(mode)) == keccak256(bytes("dry-run"))) {
            if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) revert BroadcastNotAllowedInDryRun();
            _runDeploy(false);
        } else if (keccak256(bytes(mode)) == keccak256(bytes("deploy"))) {
            _runDeploy(true);
        } else {
            revert UnknownMode(mode);
        }
    }

    function _runDeploy(bool broadcast) internal {
        TimelockConfig memory cfg = loadConfig();
        TimelockController timelock;
        address deployer = msg.sender;
        if (broadcast) {
            vm.startBroadcast();
            deployer = msg.sender;
            timelock = deployTimelock(cfg);
            vm.stopBroadcast();
        } else {
            timelock = deployTimelock(cfg);
        }
        // Steps 3–5: read-back verification (view calls; no broadcast needed).
        verifyRoles(address(timelock), cfg, deployer);
        address target = vm.envOr(TARGET_ENV, address(0));
        verifyOwnership(target, address(timelock));
        console.log("STEP5_RENUNCIATION_READBACK: OK (deployer holds no role)");
        // Step 6: print the proof-operation calldata for the multisig.
        (
            address pTarget,
            uint256 pValue,
            bytes memory pData,
            bytes32 pPredecessor,
            bytes32 pSalt,
            bytes32 pOpId
        ) = proofOperation(address(timelock));
        console.log("STEP6_PROOF_OP - submit via the multisig (proposer):");
        console.log("  target:", pTarget);
        console.log("  value:", pValue);
        console.log("  data:");
        console.logBytes(pData);
        console.log("  predecessor:");
        console.logBytes32(pPredecessor);
        console.log("  salt:");
        console.logBytes32(pSalt);
        console.log("  operation id:");
        console.logBytes32(pOpId);
        console.log("  then: wait minDelay, then anyone executes.");
        console.log("  minDelay (s):", cfg.minDelay);
        console.log("DEPLOY_TIMELOCK_DONE");
    }

    /// @notice Verify mode (Phase 8.5.66 S2, B-02): re-runs the FULL Step-3
    ///         role read-back — the same `verifyRoles` the deploy path
    ///         runs — so a timelock whose admin role was granted to a
    ///         stranger out-of-band, or whose deployer still holds a
    ///         role, no longer passes with a clean VERIFY_DONE. The
    ///         deployer is supplied via TIMELOCK_DEPLOYER (required:
    ///         without it the deployer-holds-no-role check cannot run,
    ///         and silently skipping it is exactly the bug being fixed).
    ///         The admin is taken from the config as stated
    ///         (loadVerifyConfig): a nonzero stated admin must have
    ///         renounced by read-back time (AdminStillHeld).
    function _runVerify() internal {
        address timelockAddr;
        try vm.envAddress(ADDRESS_ENV) returns (address a) {
            timelockAddr = a;
        } catch {
            revert MissingConfig(ADDRESS_ENV);
        }
        address deployer;
        try vm.envAddress(DEPLOYER_ENV) returns (address d) {
            deployer = d;
        } catch {
            revert MissingConfig(DEPLOYER_ENV);
        }
        TimelockConfig memory cfg = loadVerifyConfig();
        // Full Step-3 read-back (minDelay + all role grants, including
        // deployer-holds-nothing and admin-still-held). Reverts on the
        // first mismatch — fail closed.
        verifyRoles(timelockAddr, cfg, deployer);
        console.log("VERIFY_ROLE_READBACK: OK");
        address target = vm.envOr(TARGET_ENV, address(0));
        verifyOwnership(target, timelockAddr);
        bytes32 opId = vm.envOr(OP_ID_ENV, bytes32(0));
        if (opId != bytes32(0)) reportOperationState(timelockAddr, opId);
        console.log("VERIFY_DONE");
    }
}
