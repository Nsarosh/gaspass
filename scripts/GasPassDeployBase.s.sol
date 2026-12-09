// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {NetworkSafetyGate, NetworkSafetyGateLive} from "./NetworkSafetyGate.s.sol";
import {VerifyLibraryLinkLib} from "./VerifyLibraryLink.s.sol";

/// @title GasPassDeployBase — shared helpers for the GasPass deployment scripts
/// @notice Phase 8.1 (blocker B10). Every deployment script in this directory
///         inherits this base (and through it, NetworkSafetyGateLive), so the
///         network safety gate is the first thing that runs in every script.
///
///         Shared rules enforced here:
///           - The gate (Atlantic Testnet, chain ID 688689, canonical
///             EntryPoint v0.7.0 + SenderCreator codehashes) runs FIRST.
///           - Mainnet and unknown networks are rejected by the gate; there
///             is no override, no flag, and no env var that bypasses it.
///           - No script in this directory prints, reads, or embeds a
///             private key or seed phrase. Signing uses Foundry's standard
///             `--account` / `--sender` flow; the deployer/owner addresses
///             are supplied as addresses, never as keys.
///           - The deployment record (`deployments/atlantic-testnet.json`)
///             is written ONLY from a real `--broadcast` execution
///             (`vm.isContext(ScriptBroadcast)`). A dry run never writes it,
///             so simulated addresses can never be mistaken for a real
///             deployment. A write that would overwrite a record holding
///             DIFFERENT addresses reverts — re-deploying over an existing
///             deployment requires reusing its addresses (via the
///             GASPASS_*_ADDRESS env vars) or deliberately replacing the
///             record file first.
///           - Reuse: if a GASPASS_*_ADDRESS env var names an address that
///             already carries code, the script REUSES it instead of
///             deploying a second copy. If it names an address with NO code,
///             the script reverts (fail closed — a typo must not silently
///             become a fresh deployment).
abstract contract GasPassDeployBase is NetworkSafetyGateLive {
    /// @notice Deployment-record path, relative to the project root.
    /// @dev The record is written by DeployGasPass (broadcast only) and
    ///      read by VerifyDeployment. `foundry.toml` grants this directory
    ///      read-write fs access for exactly that purpose.
    string internal constant DEPLOYMENT_RECORD_PATH = "deployments/atlantic-testnet.json";

    /// @notice Broadcast artifact produced by `forge script --broadcast`.
    /// @dev The authoritative machine record of transaction hashes and
    ///      block numbers. The deployment record points at it; the runbook
    ///      requires the operator to cross-check both after a deploy.
    string internal constant DEPLOY_BROADCAST_ARTIFACT =
        "broadcast/DeployGasPass.s.sol/688689/run-latest.json";

    // ─── Env var names (deployed addresses) ─────────────────────────────
    string internal constant REGISTRY_ENV = "GASPASS_REGISTRY_ADDRESS";
    string internal constant DEFENDER_ENV = "GASPASS_DEFENDER_ADDRESS";
    string internal constant STREAM_ENV = "GASPASS_STREAM_ADDRESS";
    string internal constant NFT_ENV = "GASPASS_NFT_ADDRESS";
    /// @notice NOTE: this is the GASPASS_* deployment env var. The gate's
    ///      own PAYMASTER_ENV ("PAYMASTER_ADDRESS") is inherited from
    ///      NetworkSafetyGateLive and is a DIFFERENT variable — the gate
    ///      reads it for its paymaster check [7]; the scripts set it from
    ///      this one with vm.setEnv before running the gate.
    string internal constant GASPASS_PAYMASTER_ENV = "GASPASS_PAYMASTER_ADDRESS";
    string internal constant RESERVATION_ENV = "GASPASS_RESERVATION_ADDRESS";
    string internal constant TRUST_ENV = "GASPASS_TRUST_ADDRESS";

    // ─── Env var names (roles / parameters) ─────────────────────────────
    string internal constant OWNER_ENV = "GASPASS_OWNER";
    string internal constant GUARDIAN_ENV = "GASPASS_GUARDIAN";
    string internal constant NFT_BASE_URI_ENV = "GASPASS_NFT_BASE_URI";
    string internal constant VALIDITY_WINDOW_ENV = "GASPASS_VALIDITY_WINDOW";
    string internal constant DEPLOY_RESERVATION_ENV = "GASPASS_DEPLOY_RESERVATION";
    string internal constant DEPLOY_TRUST_ENV = "GASPASS_DEPLOY_TRUST";

    /// @notice A configured address names an existing contract that must be
    ///         reused, but the address carries no code (typo, wrong network,
    ///         or not deployed yet). Reusing it would be wrong; deploying a
    ///         second copy over it would be silent. Revert instead.
    error ConfiguredAddressHasNoCode(string name, address configured);

    /// @notice The deployment record already holds deployed addresses that
    ///         differ from the addresses this run would record. Refusing to
    ///         overwrite: re-run with the recorded addresses in the
    ///         GASPASS_*_ADDRESS env vars (reuse), or deliberately replace
    ///         the record file first.
    error DeploymentRecordConflict(string key, address recorded, address attempted);

    /// @notice An env var that must parse as "1"/"true" or "0"/"false" holds
    ///         something else. Malformed configuration fails closed.
    error MalformedBoolEnv(string name, string value);

    /// @notice A required deployment record is missing or has no value for
    ///         a required key (e.g. VerifyDeployment ran before any deploy).
    error MissingDeploymentRecord(string key);

    /// @notice An address env var, if set, must be a non-zero address.
    error ZeroAddressEnv(string name);

    // ─── Env helpers ────────────────────────────────────────────────────

    /// @notice Address env var with a default. A set-but-zero value reverts:
    ///         an explicit zero is a configuration error, not "unset".
    function _envAddressOr(string memory name, address defaultValue)
        internal
        view
        returns (address)
    {
        if (!vm.envExists(name)) return defaultValue;
        address value = vm.envAddress(name);
        if (value == address(0)) revert ZeroAddressEnv(name);
        return value;
    }

    /// @notice Uint env var with a default.
    function _envUintOr(string memory name, uint256 defaultValue)
        internal
        view
        returns (uint256)
    {
        return vm.envOr(name, defaultValue);
    }

    /// @notice String env var with a default.
    function _envStringOr(string memory name, string memory defaultValue)
        internal
        view
        returns (string memory)
    {
        return vm.envOr(name, defaultValue);
    }

    /// @notice Bool env var with a default. Accepts "1"/"true"/"TRUE" and
    ///         "0"/"false"/"FALSE" only; anything else reverts (fail closed
    ///         on malformed configuration — a typo must not silently flip a
    ///         deployment decision).
    function _envBoolOr(string memory name, bool defaultValue) internal view returns (bool) {
        if (!vm.envExists(name)) return defaultValue;
        string memory value = vm.envString(name);
        bytes32 h = keccak256(bytes(value));
        if (h == keccak256("1") || h == keccak256("true") || h == keccak256("TRUE")) return true;
        if (h == keccak256("0") || h == keccak256("false") || h == keccak256("FALSE")) return false;
        revert MalformedBoolEnv(name, value);
    }

    /// @notice 8.5.48 (M1): required bool env var. Reverts MissingConfig
    ///         when the var is absent: the streams intent must be DECLARED,
    ///         never defaulted — a deployment that silently assumes
    ///         streams-on or streams-off is a misconfiguration, not a
    ///         default. Accepts the same "1"/"0"/"true"/"false" values as
    ///         _envBoolOr; anything else reverts MalformedBoolEnv.
    function _requiredEnvBool(string memory name) internal view returns (bool) {
        if (!vm.envExists(name)) revert NetworkSafetyGate.MissingConfig(name);
        return _envBoolOr(name, false);
    }

    // ─── Reuse helpers ──────────────────────────────────────────────────

    /// @notice Decide whether a configured address is reused.
    /// @dev Returns true when `configured` is non-zero AND carries code
    ///      (reuse it). Reverts when `configured` is non-zero but carries
    ///      NO code (see ConfiguredAddressHasNoCode). Returns false when
    ///      `configured` is zero (deploy fresh).
    function _reuseConfigured(address configured, string memory name)
        internal
        view
        returns (bool)
    {
        if (configured == address(0)) return false;
        if (configured.code.length == 0) {
            revert ConfiguredAddressHasNoCode(name, configured);
        }
        console.log("[DEPLOY] Reusing existing deployment for");
        console.log(name);
        console.log(configured);
        return true;
    }

    /// @notice Require code at an address that must already be deployed.
    function _requireCode(address target, string memory label) internal view {
        if (target.code.length == 0) {
            revert NetworkSafetyGate.MarkerHasNoCode(target);
        }
        console.log("[CHECK] code present at");
        console.log(label);
        console.log(target);
    }

    /// @notice Phase 8.5.10 (CH-47): verify a deployed paymaster unit is
    ///         linked to the audited `GasPassPaymasterLib` — the link
    ///         sites hold the library address AND its NORMALIZED
    ///         codehash equals the artifact's. Read-only; reverts unless
    ///         the link is clean (fail-closed: a bad link aborts the
    ///         deployment procedure). The expected hash comes from the
    ///         artifact's deployed bytecode (`vm.getDeployedCode`); the
    ///         linked address is recovered by scanning the paymaster's
    ///         code (Foundry exposes no getter for the auto-deployed
    ///         library address). Call after every paymaster deploy —
    ///         fresh AND reused (a reused paymaster's link is checked
    ///         just the same). The linked library address is logged so
    ///         the operator can record it next to the paymaster; one
    ///         bad link poisons every unit sharing that library
    ///         address, which is exactly why the check runs per unit.
    function _verifyLibraryLink(address paymasterAddr) internal view {
        bytes32 expectedHash = keccak256(vm.getDeployedCode("GasPassPaymasterLib.sol:GasPassPaymasterLib"));
        address libAddr = VerifyLibraryLinkLib.findLinkedLibrary(paymasterAddr, expectedHash);
        uint256 sites = VerifyLibraryLinkLib.verify(paymasterAddr, libAddr, expectedHash);
        require(sites == VerifyLibraryLinkLib.EXPECTED_LINK_SITES, "unexpected link site count");
        console.log("[CHECK] library link verified for paymaster");
        console.log(paymasterAddr);
        console.log("[CHECK] linked library");
        console.log(libAddr);
        console.log("[CHECK] link sites");
        console.log(sites);
    }

    // ─── Deployment-record helpers ──────────────────────────────────────

    /// @notice True iff this execution is a real `--broadcast` run.
    /// @dev A plain `forge script` run (dry run) returns false, so nothing
    ///      that must only happen for a real deployment (writing the record
    ///      file) can run during simulation.
    function _isBroadcast() internal view returns (bool) {
        return vm.isContext(VmSafe.ForgeContext.ScriptBroadcast);
    }

    /// @notice Read one address from a deployment-record JSON string.
    /// @dev Returns (address(0), false) when the key is absent or null, so
    ///      callers can distinguish "not deployed yet" from "deployed at
    ///      this address". Never reverts on a null value.
    function _tryRecordAddress(string memory json, string memory key)
        internal
        returns (address value, bool present)
    {
        try vm.parseJsonAddress(json, key) returns (address parsed) {
            return (parsed, parsed != address(0));
        } catch {
            return (address(0), false);
        }
    }

    /// @notice Read an optional bytes32 from a record JSON string.
    function _tryRecordBytes32(string memory json, string memory key)
        internal
        returns (bytes32 value, bool present)
    {
        try vm.parseJsonBytes32(json, key) returns (bytes32 parsed) {
            return (parsed, parsed != bytes32(0));
        } catch {
            return (bytes32(0), false);
        }
    }

    /// @notice Read an optional uint from a record JSON string.
    function _tryRecordUint(string memory json, string memory key)
        internal
        returns (uint256 value, bool present)
    {
        try vm.parseJsonUint(json, key) returns (uint256 parsed) {
            return (parsed, true);
        } catch {
            return (0, false);
        }
    }

    /// @notice Read an optional string from a record JSON string.
    function _tryRecordString(string memory json, string memory key)
        internal
        returns (string memory value, bool present)
    {
        try vm.parseJsonString(json, key) returns (string memory parsed) {
            return (parsed, bytes(parsed).length > 0);
        } catch {
            return ("", false);
        }
    }

    /// @notice Read an optional bool from a record JSON string.
    function _tryRecordBool(string memory json, string memory key)
        internal
        returns (bool value, bool present)
    {
        try vm.parseJsonBool(json, key) returns (bool parsed) {
            return (parsed, true);
        } catch {
            return (false, false);
        }
    }

    bytes16 internal constant _JSON_HEX_DIGITS = "0123456789abcdef";

    /// @notice Escape a string for embedding in JSON (quotes, backslashes,
    ///         control characters). Bytes >= 0x80 pass through raw (JSON
    ///         allows raw UTF-8).
    function _jsonEscape(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(b.length * 6);
        uint256 n = 0;
        for (uint256 i = 0; i < b.length; i++) {
            uint8 c = uint8(b[i]);
            if (c == 0x22) {
                out[n++] = 0x5c;
                out[n++] = 0x22;
            } else if (c == 0x5c) {
                out[n++] = 0x5c;
                out[n++] = 0x5c;
            } else if (c == 0x0a) {
                out[n++] = 0x5c;
                out[n++] = 0x6e;
            } else if (c == 0x0d) {
                out[n++] = 0x5c;
                out[n++] = 0x72;
            } else if (c == 0x09) {
                out[n++] = 0x5c;
                out[n++] = 0x74;
            } else if (c < 0x20) {
                out[n++] = 0x5c;
                out[n++] = 0x75;
                out[n++] = 0x30;
                out[n++] = 0x30;
                out[n++] = _JSON_HEX_DIGITS[c >> 4];
                out[n++] = _JSON_HEX_DIGITS[c & 0x0f];
            } else {
                out[n++] = bytes1(c);
            }
        }
        bytes memory trimmed = new bytes(n);
        for (uint256 i = 0; i < n; i++) trimmed[i] = out[i];
        return string(trimmed);
    }

    /// @notice Render a string-or-null JSON value.
    function _jsonStringOrNull(string memory value, bool present)
        internal
        pure
        returns (string memory)
    {
        if (!present) return "null";
        return string.concat('"', _jsonEscape(value), '"');
    }

    /// @notice Render a uint-or-null JSON value.
    function _jsonUintOrNull(uint256 value, bool present)
        internal
        pure
        returns (string memory)
    {
        if (!present) return "null";
        return vm.toString(value);
    }

    /// @notice Render a JSON boolean.
    function _jsonBool(bool value) internal pure returns (string memory) {
        return value ? "true" : "false";
    }

    /// @notice Render an address-or-null JSON value (for the record file).
    function _jsonAddressOrNull(address value) internal pure returns (string memory) {
        if (value == address(0)) return "null";
        return string.concat('"', _toHex(value), '"');
    }

    /// @notice Render a bytes32-or-null JSON value (for the record file).
    /// @dev Includes the "0x" prefix (unlike _bytesToHex, which omits it),
    ///      so the value round-trips identically through vm.parseJsonBytes32
    ///      and matches the address fields' format.
    function _jsonBytes32OrNull(bytes32 value) internal pure returns (string memory) {
        if (value == bytes32(0)) return "null";
        return string.concat('"0x', _bytesToHex(abi.encodePacked(value)), '"');
    }

    /// @notice Read one REQUIRED address from a deployment-record JSON string.
    /// @dev Reverts with MissingDeploymentRecord when the key is absent,
    ///      null, or zero.
    function _recordAddress(string memory json, string memory key)
        internal
        returns (address)
    {
        (address value, bool present) = _tryRecordAddress(json, key);
        if (!present) revert MissingDeploymentRecord(key);
        return value;
    }

    /// @notice Read the deployment record, if the file exists.
    /// @return exists True iff the record file is present.
    /// @return json The file contents (empty when absent).
    function _readRecordFile() internal returns (bool exists, string memory json) {
        if (!vm.exists(DEPLOYMENT_RECORD_PATH)) return (false, "");
        return (true, vm.readFile(DEPLOYMENT_RECORD_PATH));
    }

    /// @notice Fail closed when an existing record conflicts with this run.
    /// @dev Called BEFORE any broadcast in DeployGasPass (with `freshMask`
    ///      marking the contracts this run will deploy FRESH) and again at
    ///      record-write time with the FINAL addresses (`freshMask == 0`,
    ///      pure equality comparison). Bit layout of `freshMask`:
    ///      0 registry, 1 defender, 2 stream, 3 nft, 4 paymaster,
    ///      5 reservation, 6 trust.
    ///      Per field, with `recorded` = the address the record holds:
    ///        - record has no value for the field → no conflict (a missing
    ///          component may be deployed fresh later);
    ///        - fresh deployment planned over a recorded address → revert
    ///          (re-run with the recorded address in the GASPASS_*_ADDRESS
    ///          env var to reuse it, or deliberately replace the record);
    ///        - reuse planned with a DIFFERENT address than recorded →
    ///          revert;
    ///        - reuse planned with the SAME address → pass (idempotent).
    function _assertRecordCompatible(
        address registry,
        address defender,
        address stream,
        address nft,
        address paymaster,
        address reservation,
        address trust,
        uint256 freshMask
    ) internal {
        (bool exists, string memory json) = _readRecordFile();
        if (!exists) return;
        _checkRecordField(json, ".registry", registry, freshMask & 1 != 0);
        _checkRecordField(json, ".defender", defender, freshMask & 2 != 0);
        _checkRecordField(json, ".streamController", stream, freshMask & 4 != 0);
        _checkRecordField(json, ".nft", nft, freshMask & 8 != 0);
        _checkRecordField(json, ".paymaster", paymaster, freshMask & 16 != 0);
        _checkRecordField(json, ".reservation", reservation, freshMask & 32 != 0);
        _checkRecordField(json, ".trustRegistry", trust, freshMask & 64 != 0);
    }

    function _checkRecordField(
        string memory json,
        string memory key,
        address attempted,
        bool freshPlanned
    ) internal {
        (address recorded, bool present) = _tryRecordAddress(json, key);
        if (!present) return;
        if (freshPlanned) {
            revert DeploymentRecordConflict(key, recorded, address(0));
        }
        if (attempted != address(0) && recorded != attempted) {
            revert DeploymentRecordConflict(key, recorded, attempted);
        }
    }
}
