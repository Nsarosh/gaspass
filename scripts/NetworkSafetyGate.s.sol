// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";

/// @title NetworkSafetyGate — fail-closed network check for GasPass deployments
/// @notice Gates every deployment on the verified Pharos Atlantic Testnet identity.
///         Deployment proceeds ONLY when ALL of the following hold:
///           1. the RPC is reachable (uncertainty fails closed);
///           2. the required deployment configuration is present;
///           3. the chain id is 688689 (Pharos Atlantic Testnet);
///           4. the configured EntryPoint is the canonical EntryPoint v0.7.0 address;
///           5. that address carries code, and the code matches the canonical
///              EntryPoint v0.7.0 runtime codehash measured live on Atlantic;
///           6. three independent chain-identity reads agree — eth_chainId,
///              net_version, and the script's fork chain id (block.chainid) —
///              so a single lying/misconfigured read cannot pass the gate;
///           7. a second canonical marker, SenderCreator v0.7.0, carries code
///              matching its measured-live codehash;
///           8. if PAYMASTER_ADDRESS is configured, it carries code and its
///              entryPoint() binding is the canonical EntryPoint (the project's
///              own GasPassPaymaster interface — nothing invented).
///
///         Verified values (2026-12-07, live read-only probes against
///         https://atlantic.dplabs-internal.com):
///           - eth_chainId            -> 0xa8231 (688689)
///           - net_version            -> "688689"
///           - eth_getCode(EntryPoint)-> 16,035 bytes, keccak256
///             0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58
///           - eth_getCode(SenderCreator) -> 451 bytes, keccak256
///             0x283c9d14378f5f4c4e24045b87d621d48443fa5b4af7dd7180a599b3756a7689
///         Sources: docs/PHAROS_COMPATIBILITY.md, docs/BUNDLER.md.
///
///         MAINNET IS NEVER AN ACCEPTED TARGET. Chain id 1 (Ethereum mainnet),
///         chain id 1672 (Pharos Pacific Mainnet), and every other chain id are
///         rejected. There is no override, no flag, and no env var that bypasses
///         this gate — the constants are compiled in.
///
/// @dev RECONCILIATION NOTE (2026-12-07, Sergeant 2): this file was first
///      written by Sergeant 3 (Phase 1 tests) as the library + script above
///      (decide/verifyLive + NetworkSafetyGateScript). Sergeant 2's task
///      (live RPC multi-read identity, SenderCreator marker, paymaster check,
///      deploy skeleton) is implemented here as an EXTENSION of that file,
///      not a replacement: the original decide()/verifyLive() interface and
///      its tests are untouched, and the new checks live in the added pure
///      functions (decideChainIdentity/decideMarker/decidePaymasterBinding)
///      plus the NetworkSafetyGateLive script base the deploy scripts inherit.
///      The note Sergeant 3 left about reconciling two gate implementations
///      is resolved by this merge: there is one gate, in this file.
library NetworkSafetyGate {
    /// @notice Pharos Atlantic Testnet chain id (verified live, 2026-12-07).
    /// @dev NOT 688688: one Pharos docs page uses 688688 in its verify commands;
    ///      the live eth_chainId probe settles the discrepancy in favour of 688689.
    uint256 internal constant EXPECTED_CHAIN_ID = 688689;

    /// @notice Canonical EntryPoint v0.7.0 (docs.pharos.xyz/getting-started/canonical-contracts.md;
    ///         verified live via eth_getCode, 2026-12-07).
    address internal constant EXPECTED_ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;

    /// @notice keccak256 of the canonical EntryPoint v0.7.0 runtime bytecode as
    ///         measured live on Atlantic Testnet (eth_getCode, 2026-12-07).
    ///         The canonical EntryPoint is deployed from the same deterministic
    ///         deployment on every chain, so this codehash is chain-independent.
    bytes32 internal constant EXPECTED_ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    /// @notice Canonical SenderCreator v0.7.0 (same official Canonical Contracts
    ///         page as the EntryPoint). Second independent on-chain marker:
    ///         a chain that only fakes the EntryPoint address still fails here.
    address internal constant EXPECTED_SENDER_CREATOR =
        0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C;

    /// @notice keccak256 of the canonical SenderCreator v0.7.0 runtime bytecode
    ///         as measured live on Atlantic Testnet (eth_getCode, 451 bytes,
    ///         2026-12-07). Independently re-measured by Sergeant 2 with
    ///         `cast code ... | cast keccak`.
    bytes32 internal constant EXPECTED_SENDER_CREATOR_CODEHASH =
        0x283c9d14378f5f4c4e24045b87d621d48443fa5b4af7dd7180a599b3756a7689;

    /// @notice Canonical public RPC for Atlantic Testnet (foundry.toml `pharos_atlantic`).
    ///         The gate queries this endpoint by default; PHAROS_RPC_URL may
    ///         select a different endpoint, but the chain it reports is still
    ///         verified against the constants above, never against the env var.
    string internal constant EXPECTED_RPC_URL = "https://atlantic.dplabs-internal.com";

    /// @notice foundry.toml `[rpc_endpoints]` key for the Atlantic endpoint.
    string internal constant RPC_ENDPOINT_NAME = "pharos_atlantic";

    /// @notice RPC did not answer, timed out, or returned an unexpected result.
    error RpcUnreachable();

    /// @notice A required piece of deployment configuration is absent.
    error MissingConfig(string name);

    /// @notice The connected chain is not Pharos Atlantic Testnet.
    error WrongChainId(uint256 actual, uint256 expected);

    /// @notice The configured EntryPoint is not the canonical EntryPoint v0.7.0 address.
    error WrongEntryPoint(address actual, address expected);

    /// @notice The canonical EntryPoint address carries no code on this chain.
    error EntryPointHasNoCode(address entryPoint);

    /// @notice The code at the EntryPoint address is not the canonical v0.7.0 runtime code.
    error EntryPointCodeMismatch(address entryPoint, bytes32 actual, bytes32 expected);

    /// @notice The live chain is Ethereum Mainnet (chain ID 1). Checked first
    ///         in the multi-read identity decision so a mainnet accident is
    ///         unmistakable in the revert, not lumped in with "unknown chain".
    error MainnetRejected();

    /// @notice Two independent chain-identity reads disagree with each other
    ///         (or with the expected chain ID). `check` names the disagreeing
    ///         read ("net_version" or "block.chainid").
    error ChainIdMismatch(string check, uint256 got, uint256 expected);

    /// @notice A canonical on-chain marker (or a configured paymaster) carries
    ///         no code at its address on this chain.
    error MarkerHasNoCode(address marker);

    /// @notice The code at a canonical marker address is not the measured-live
    ///         canonical code (right address, foreign code).
    error MarkerCodeMismatch(address marker, bytes32 actual, bytes32 expected);

    /// @notice The configured paymaster does not expose the expected interface
    ///         or is not bound to the canonical EntryPoint.
    error PaymasterInterfaceMismatch(address paymaster);

    /// @notice The RPC URL configuration is missing or malformed.
    error MalformedConfiguration(string reason);

    /// @notice Pure decision logic of the gate. Every input is supplied by the caller.
    /// @dev Any uncertainty MUST be passed as false: a failed/timed-out RPC call is
    ///      `rpcReachable = false`, missing configuration is `configPresent = false`.
    ///      The check order is deliberate: uncertainty first (fail closed), then
    ///      configuration, then network identity, then EntryPoint identity/code.
    /// @param chainId The chain id reported by the RPC (eth_chainId).
    /// @param entryPoint The EntryPoint address from deployment configuration.
    /// @param entryPointCodeHash keccak256 of the code at `entryPoint`
    ///        (bytes32(0) when the address carries no code).
    /// @param entryPointHasCode Whether `entryPoint` carries any code at all.
    /// @param rpcReachable False when the RPC call failed, timed out, or was inconclusive.
    /// @param configPresent False when any required deployment configuration is missing.
    /// @return True iff every check passes. Always reverts instead of returning false.
    function decide(
        uint256 chainId,
        address entryPoint,
        bytes32 entryPointCodeHash,
        bool entryPointHasCode,
        bool rpcReachable,
        bool configPresent
    ) internal pure returns (bool) {
        if (!rpcReachable) revert RpcUnreachable();
        if (!configPresent) revert MissingConfig("deployment config");
        if (chainId != EXPECTED_CHAIN_ID) revert WrongChainId(chainId, EXPECTED_CHAIN_ID);
        if (entryPoint != EXPECTED_ENTRYPOINT) revert WrongEntryPoint(entryPoint, EXPECTED_ENTRYPOINT);
        if (!entryPointHasCode) revert EntryPointHasNoCode(entryPoint);
        if (entryPointCodeHash != EXPECTED_ENTRYPOINT_CODEHASH) {
            revert EntryPointCodeMismatch(entryPoint, entryPointCodeHash, EXPECTED_ENTRYPOINT_CODEHASH);
        }
        return true;
    }

    /// @notice Live check: reads the chain id and the EntryPoint codehash from the
    ///         chain this script is executing against, then runs the decision logic.
    /// @dev RPC reachability is proven by execution itself — `forge script` cannot
    ///      start `run()` against an unreachable RPC, and `block.chainid` below is
    ///      read from that RPC. Configuration presence is the caller's job: the
    ///      deploy script must pass a configured address (see NetworkSafetyGateScript).
    function verifyLive(address entryPoint) internal view returns (bool) {
        bytes32 codeHash = entryPoint.codehash;
        bool hasCode = entryPoint.code.length > 0;
        return decide(block.chainid, entryPoint, codeHash, hasCode, true, true);
    }

    /// @notice Multi-read chain-identity decision (Sergeant 2 extension).
    /// @dev Pure decision logic for the three independent chain-identity reads
    ///      the live gate collects: eth_chainId, net_version, and the script's
    ///      fork chain id (block.chainid). Check order is deliberate:
    ///        1. Mainnet (any read == 1) is rejected explicitly, first.
    ///        2. eth_chainId must be exactly 688689 (unknown chains rejected).
    ///        3. net_version must agree with eth_chainId's expectation.
    ///        4. block.chainid must agree too — this catches running a deploy
    ///           script without --rpc-url (fork defaults to chain id 31337).
    ///      Any disagreement aborts; there is no "majority wins".
    function decideChainIdentity(uint256 ethChainId, uint256 netVersion, uint256 forkChainId)
        internal
        pure
        returns (bool)
    {
        if (ethChainId == 1 || netVersion == 1 || forkChainId == 1) {
            revert MainnetRejected();
        }
        if (ethChainId != EXPECTED_CHAIN_ID) {
            revert WrongChainId(ethChainId, EXPECTED_CHAIN_ID);
        }
        if (netVersion != EXPECTED_CHAIN_ID) {
            revert ChainIdMismatch("net_version", netVersion, EXPECTED_CHAIN_ID);
        }
        if (forkChainId != EXPECTED_CHAIN_ID) {
            revert ChainIdMismatch("block.chainid", forkChainId, EXPECTED_CHAIN_ID);
        }
        return true;
    }

    /// @notice Canonical-marker decision (Sergeant 2 extension).
    /// @dev Generic check for a canonical contract whose codehash was measured
    ///      live (SenderCreator; the EntryPoint keeps its own dedicated check
    ///      in decide()). The caller supplies the codehash read from the live
    ///      chain (via eth_getCode or via the fork's extcodehash) and whether
    ///      the address carries any code at all. Both reads must pass — see
    ///      NetworkSafetyGateLive._verifyMarkerLive, which runs this decision
    ///      once per read path.
    function decideMarker(
        address marker,
        bytes32 actualCodehash,
        bool hasCode,
        bytes32 expectedCodehash
    ) internal pure returns (bool) {
        if (marker == address(0) || !hasCode) revert MarkerHasNoCode(marker);
        if (actualCodehash != expectedCodehash) {
            revert MarkerCodeMismatch(marker, actualCodehash, expectedCodehash);
        }
        return true;
    }

    /// @notice Paymaster-binding decision (Sergeant 2 extension).
    /// @dev The configured paymaster's entryPoint() getter must return the
    ///      canonical EntryPoint address. Code existence and callability are
    ///      live concerns handled by the caller; this function only decides
    ///      the binding once the live reads have succeeded.
    function decidePaymasterBinding(address paymaster, address boundEntryPoint)
        internal
        pure
        returns (bool)
    {
        if (boundEntryPoint != EXPECTED_ENTRYPOINT) {
            revert PaymasterInterfaceMismatch(paymaster);
        }
        return true;
    }
}

/// @title NetworkSafetyGateLive — live RPC checks for the safety gate
/// @notice Script base that performs the live, read-only RPC checks the pure
///         library logic cannot: RPC liveness, eth_chainId / net_version
///         reads, on-chain marker code reads, and the paymaster interface
///         probe. All reads are read-only (eth_blockNumber, eth_chainId,
///         net_version, eth_getCode, eth_call). No transaction is ever sent,
///         no private key is ever read.
/// @dev Pattern follows the file's existing split: the library holds pure
///      decision logic (unit-testable offline); this contract holds the live
///      reads and feeds their results to the library. Every RPC failure
///      reverts with RpcUnreachable — fail-closed by construction, no
///      fallback value, no retry, no "assume Atlantic" default.
abstract contract NetworkSafetyGateLive is Script {
    string internal constant ENTRYPOINT_ENV = "GASPASS_ENTRYPOINT";
    string internal constant ADMIN_ENV = "GASPASS_ADMIN";
    string internal constant PAYMASTER_ENV = "PAYMASTER_ADDRESS";
    string internal constant RPC_URL_ENV = "PHAROS_RPC_URL";

    /// @notice `entryPoint()` getter selector of GasPassPaymaster
    ///         (the project's own interface — NOT an invented interface).
    bytes4 internal constant PAYMASTER_ENTRYPOINT_SELECTOR = bytes4(keccak256("entryPoint()"));

    /// @notice `isLive()` selector of ISponsorshipAdapter (project interface).
    bytes4 internal constant PAYMASTER_IS_LIVE_SELECTOR = bytes4(keccak256("isLive()"));

    /// @notice Run the FULL live gate against an RPC URL and a configured
    ///         EntryPoint address. Call this FIRST in any deploy script, and
    ///         abort the deploy on any revert.
    /// @dev Check order: [0] RPC URL config, [1] RPC liveness,
    ///      [2]–[4] chain identity (three independent reads),
    ///      [5] EntryPoint codehash (fork read), [6] SenderCreator marker
    ///      (RPC read + fork read), [7] paymaster (only if configured).
    function runFullGate(string memory rpcUrl, address entryPoint) internal {
        console.log("[GATE] === GasPass network safety gate ===");
        console.log("[GATE] Expected network: Pharos Atlantic Testnet, chain ID 688689");
        console.log("[GATE] RPC URL:");
        console.log(rpcUrl);

        // [0] Configuration sanity.
        _checkRpcUrlConfig(rpcUrl);
        if (keccak256(bytes(rpcUrl)) != keccak256(bytes(NetworkSafetyGate.EXPECTED_RPC_URL))) {
            console.log("[GATE] WARNING: RPC URL differs from the canonical Atlantic endpoint:");
            console.log(NetworkSafetyGate.EXPECTED_RPC_URL);
            console.log("[GATE] Chain identity is still verified against the hardcoded constants.");
        }

        // [1]–[4] RPC liveness + chain identity (three independent reads).
        _verifyRpcIdentity(rpcUrl);

        // [5] EntryPoint: fork codehash must equal the measured-live codehash,
        //     AND the raw eth_getCode RPC read must hash to the same codehash
        //     (two independent read paths for the same fact).
        NetworkSafetyGate.verifyLive(entryPoint);
        _verifyMarkerLive(rpcUrl, NetworkSafetyGate.EXPECTED_ENTRYPOINT, "EntryPoint");
        console.log("[GATE] [5/7] EntryPoint codehash matches the canonical v0.7.0 runtime code (two read paths).");
        console.log("[GATE] EntryPoint address:");
        console.log(entryPoint);

        // [6] SenderCreator marker: RPC read + fork read, both codehash-checked.
        _verifyMarkerLive(rpcUrl, NetworkSafetyGate.EXPECTED_SENDER_CREATOR, "SenderCreator");
        console.log("[GATE] [6/7] SenderCreator marker verified (codehash, two read paths).");

        // [7] Paymaster, only if one is configured.
        _verifyPaymasterLive(rpcUrl);

        console.log("[GATE] === Network safety gate PASSED ===");
    }

    /// @notice [1]–[4] Prove the RPC is live, then collect three independent
    ///         chain-identity reads and decide on them.
    function _verifyRpcIdentity(string memory rpcUrl) internal {
        uint256 blockNumber = _rpcUint(rpcUrl, "eth_blockNumber", "[]");
        if (blockNumber == 0) revert NetworkSafetyGate.RpcUnreachable();
        console.log("[GATE] [1/7] RPC live, latest block:");
        console.log(blockNumber);

        uint256 ethChainId = _rpcUint(rpcUrl, "eth_chainId", "[]");
        string memory netVersionStr = _rpcString(rpcUrl, "net_version", "[]");
        uint256 netVersion = _parseDecimal(netVersionStr);
        console.log("[GATE] [2/7] eth_chainId:");
        console.log(ethChainId);
        console.log("[GATE] [3/7] net_version:");
        console.log(netVersionStr);
        console.log("[GATE] [4/7] block.chainid (script fork):");
        console.log(block.chainid);
        NetworkSafetyGate.decideChainIdentity(ethChainId, netVersion, block.chainid);
        console.log("[GATE] Chain identity verified: Atlantic Testnet (688689), three reads agree.");
    }

    /// @notice [6] Verify a canonical marker by codehash on TWO read paths:
    ///         the raw eth_getCode RPC response, and the script fork's
    ///         extcodehash. Either path failing aborts.
    function _verifyMarkerLive(string memory rpcUrl, address marker, string memory label)
        internal
    {
        bytes32 expected = marker == NetworkSafetyGate.EXPECTED_SENDER_CREATOR
            ? NetworkSafetyGate.EXPECTED_SENDER_CREATOR_CODEHASH
            : NetworkSafetyGate.EXPECTED_ENTRYPOINT_CODEHASH;

        bytes memory rpcCode = _rpcCode(rpcUrl, marker);
        NetworkSafetyGate.decideMarker(marker, keccak256(rpcCode), rpcCode.length > 0, expected);
        console.log("[GATE] Marker code present via eth_getCode:");
        console.log(label);

        if (marker.code.length == 0) revert NetworkSafetyGate.MarkerHasNoCode(marker);
        NetworkSafetyGate.decideMarker(marker, marker.codehash, true, expected);
    }

    /// @notice [7] If PAYMASTER_ADDRESS is configured, verify it holds code
    ///         and exposes the project's own paymaster interface bound to the
    ///         canonical EntryPoint. If unset, skip with a warning — nothing
    ///         is deployed yet, so there is no paymaster to check.
    /// @dev The probed interface is GasPassPaymaster's own public
    ///         `entryPoint()` getter plus ISponsorshipAdapter `isLive()` —
    ///         nothing invented. `isLive()` returning false is NOT a failure
    ///         (legitimate for an unfunded/paused paymaster); only a
    ///         reverted/undecodable call is a mismatch.
    function _verifyPaymasterLive(string memory rpcUrl) internal {
        address paymaster = vm.envOr(PAYMASTER_ENV, address(0));
        if (paymaster == address(0)) {
            console.log("[GATE] [7/7] PAYMASTER_ADDRESS not set - no paymaster deployed yet; skipping paymaster checks.");
            console.log("[GATE]        Set PAYMASTER_ADDRESS once a paymaster is deployed to enable code + interface checks.");
            return;
        }

        console.log("[GATE] [7/7] Configured paymaster:");
        console.log(paymaster);

        bytes memory code = _rpcCode(rpcUrl, paymaster);
        if (code.length == 0) revert NetworkSafetyGate.MarkerHasNoCode(paymaster);

        // Probe 1: entryPoint() must return the canonical EntryPoint.
        bytes memory ret =
            _rpcCall(rpcUrl, paymaster, abi.encodePacked(PAYMASTER_ENTRYPOINT_SELECTOR));
        if (ret.length != 32) revert NetworkSafetyGate.PaymasterInterfaceMismatch(paymaster);
        address boundEntryPoint = abi.decode(ret, (address));
        NetworkSafetyGate.decidePaymasterBinding(paymaster, boundEntryPoint);
        console.log("[GATE]        paymaster.entryPoint() == canonical EntryPoint: OK");

        // Probe 2: isLive() must be callable (value informational only).
        // A genuine GasPassPaymaster never reverts isLive() (it is specified
        // fail-closed: any failed read returns false, never reverts).
        string memory isLiveParams = string.concat(
            '[{"to": "',
            _toHex(paymaster),
            '", "data": "0x',
            _bytesToHex(abi.encodePacked(PAYMASTER_IS_LIVE_SELECTOR)),
            '"}, "latest"]'
        );
        try vm.rpc(rpcUrl, "eth_call", isLiveParams) returns (bytes memory liveRet) {
            if (liveRet.length != 32) {
                revert NetworkSafetyGate.PaymasterInterfaceMismatch(paymaster);
            }
            bool live = abi.decode(liveRet, (bool));
            console.log("[GATE]        paymaster.isLive() (informational; false is legitimate pre-funding):");
            console.log(live);
        } catch {
            revert NetworkSafetyGate.PaymasterInterfaceMismatch(paymaster);
        }

        console.log("[GATE] [7/7] Paymaster checks passed.");
    }

    // ─── Config helpers ─────────────────────────────────────────────────────

    /// @notice Resolve the RPC URL: PHAROS_RPC_URL env var if set, otherwise
    ///         the `pharos_atlantic` endpoint from foundry.toml. The env var
    ///         only chooses WHICH RPC to query — chain identity is always
    ///         verified against the hardcoded constants, never the env var.
    function _resolveRpcUrl() internal returns (string memory) {
        string memory fromEnv = vm.envOr(RPC_URL_ENV, string(""));
        if (bytes(fromEnv).length > 0) {
            console.log("[GATE] PHAROS_RPC_URL is set; using it as the RPC endpoint.");
            return fromEnv;
        }
        return vm.rpcUrl(NetworkSafetyGate.RPC_ENDPOINT_NAME);
    }

    function _checkRpcUrlConfig(string memory rpcUrl) internal pure {
        bytes memory u = bytes(rpcUrl);
        if (u.length == 0) {
            revert NetworkSafetyGate.MalformedConfiguration("RPC URL is empty");
        }
        if (!_startsWith(rpcUrl, "https://") && !_startsWith(rpcUrl, "http://")) {
            revert NetworkSafetyGate.MalformedConfiguration("RPC URL must start with http:// or https://");
        }
    }

    function _startsWith(string memory s, string memory prefix) internal pure returns (bool) {
        bytes memory a = bytes(s);
        bytes memory b = bytes(prefix);
        if (a.length < b.length) return false;
        for (uint256 i = 0; i < b.length; i++) {
            if (a[i] != b[i]) return false;
        }
        return true;
    }

    /// @notice Parse a decimal chain-ID string (e.g. net_version "688689").
    /// @dev Reverts on any non-digit — a non-numeric net_version is a
    ///      malformed response, not a chain to proceed on.
    function _parseDecimal(string memory s) internal pure returns (uint256) {
        bytes memory b = bytes(s);
        if (b.length == 0 || b.length > 19) {
            revert NetworkSafetyGate.MalformedConfiguration("net_version is not a decimal chain ID");
        }
        uint256 v = 0;
        for (uint256 i = 0; i < b.length; i++) {
            uint8 c = uint8(b[i]);
            if (c < 48 || c > 57) {
                revert NetworkSafetyGate.MalformedConfiguration("net_version is not a decimal chain ID");
            }
            v = v * 10 + (c - 48);
        }
        return v;
    }

    /// @notice Reads a required address from the environment. Missing, empty, or
    ///         zero values fail closed with MissingConfig — never defaulted.
    function _requiredEnvAddress(string memory name) internal view returns (address) {
        if (!vm.envExists(name)) revert NetworkSafetyGate.MissingConfig(name);
        address value = vm.envAddress(name);
        if (value == address(0)) revert NetworkSafetyGate.MissingConfig(name);
        return value;
    }

    // ─── RPC plumbing (all fail-closed) ─────────────────────────────────────

    /// @dev Raw RPC call. ANY failure — transport error, timeout, JSON-RPC
    ///      error, reverted eth_call — reverts with RpcUnreachable. There is
    ///      no fallback value and no retry: uncertainty aborts the deploy.
    function _rpc(string memory rpcUrl, string memory method, string memory params)
        internal
        returns (bytes memory)
    {
        try vm.rpc(rpcUrl, method, params) returns (bytes memory result) {
            return result;
        } catch {
            revert NetworkSafetyGate.RpcUnreachable();
        }
    }

    /// @dev `vm.rpc` returns eth_chainId / eth_blockNumber as raw big-endian
    ///      bytes of the hex quantity (e.g. "0xa8231" -> 0x0a8231).
    function _rpcUint(string memory rpcUrl, string memory method, string memory params)
        internal
        returns (uint256)
    {
        bytes memory raw = _rpc(rpcUrl, method, params);
        if (raw.length == 0 || raw.length > 32) {
            revert NetworkSafetyGate.RpcUnreachable();
        }
        return _gateBytesToUint(raw);
    }

    /// @dev net_version returns an ABI-encoded string.
    function _rpcString(string memory rpcUrl, string memory method, string memory params)
        internal
        returns (string memory)
    {
        bytes memory raw = _rpc(rpcUrl, method, params);
        if (raw.length < 64) revert NetworkSafetyGate.RpcUnreachable();
        return abi.decode(raw, (string));
    }

    function _rpcCode(string memory rpcUrl, address target) internal returns (bytes memory) {
        string memory params = string.concat('["', _toHex(target), '", "latest"]');
        return _rpc(rpcUrl, "eth_getCode", params);
    }

    function _rpcCall(string memory rpcUrl, address target, bytes memory data)
        internal
        returns (bytes memory)
    {
        string memory params = string.concat(
            '[{"to": "', _toHex(target), '", "data": "0x', _bytesToHex(data), '"}, "latest"]'
        );
        return _rpc(rpcUrl, "eth_call", params);
    }

    // ─── Byte helpers ───────────────────────────────────────────────────────

    /// @notice Big-endian bytes -> uint256 (empty -> 0).
    /// @dev Named _gateBytesToUint to avoid colliding with forge-std's
    ///      private StdCheats._bytesToUint (same behavior, different scope).
    function _gateBytesToUint(bytes memory b) internal pure returns (uint256) {
        uint256 v = 0;
        for (uint256 i = 0; i < b.length; i++) {
            v = (v << 8) | uint8(b[i]);
        }
        return v;
    }

    bytes16 private constant _HEX_DIGITS = "0123456789abcdef";

    /// @notice Address -> lowercase "0x..." hex string (single source of
    ///         truth: derived from the address constant, never re-typed).
    function _toHex(address a) internal pure returns (string memory) {
        bytes memory out = new bytes(42);
        out[0] = "0";
        out[1] = "x";
        uint160 v = uint160(a);
        for (uint256 i = 0; i < 20; i++) {
            uint8 b = uint8(v >> (8 * (19 - i)));
            out[2 + i * 2] = _HEX_DIGITS[b >> 4];
            out[3 + i * 2] = _HEX_DIGITS[b & 0x0f];
        }
        return string(out);
    }

    /// @notice Arbitrary bytes -> lowercase hex string (no "0x" prefix).
    function _bytesToHex(bytes memory data) internal pure returns (string memory) {
        bytes memory out = new bytes(data.length * 2);
        for (uint256 i = 0; i < data.length; i++) {
            uint8 b = uint8(data[i]);
            out[i * 2] = _HEX_DIGITS[b >> 4];
            out[i * 2 + 1] = _HEX_DIGITS[b & 0x0f];
        }
        return string(out);
    }
}

/// @title NetworkSafetyGateScript — runnable gate for `forge script` deployments
/// @notice Run BEFORE any deployment transaction, e.g.:
///         GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
///         GASPASS_ADMIN=<admin address> \
///         forge script scripts/NetworkSafetyGate.s.sol:NetworkSafetyGateScript \
///           --rpc-url https://atlantic.dplabs-internal.com
///         A non-zero exit means DO NOT DEPLOY. No transaction is sent by this script.
/// @dev Runs the FULL live gate (runFullGate): RPC liveness, three-read chain
///      identity, EntryPoint codehash, SenderCreator marker, and the paymaster
///      check when PAYMASTER_ADDRESS is configured.
contract NetworkSafetyGateScript is NetworkSafetyGateLive {
    function run() external {
        address entryPoint = _requiredEnvAddress(ENTRYPOINT_ENV);
        address admin = _requiredEnvAddress(ADMIN_ENV);

        runFullGate(_resolveRpcUrl(), entryPoint);

        console.log("Network safety gate: PASS");
        console.log("  chain id:    ", block.chainid);
        console.log("  entrypoint:  ", entryPoint);
        console.log("  admin:       ", admin);
        console.log("  network:     Pharos Atlantic Testnet (688689)");
    }
}
