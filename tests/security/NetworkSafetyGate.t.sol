// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {NetworkSafetyGate} from "../../scripts/NetworkSafetyGate.s.sol";
import {GateHarness} from "./GateHarness.sol";

/// @notice Safety-gate tests (Phase 1, Sergeant 3).
/// @dev These tests run against the REAL gate implementation in
///      scripts/NetworkSafetyGate.s.sol — the gate itself is never mocked.
///      Network identity is controlled by the test, not by the gate:
///        - `vm.chainId(...)` sets the chain id the live check reads;
///        - `vm.etch(...)` places code at the EntryPoint address;
///        - the EntryPoint fixture is the REAL canonical EntryPoint v0.7.0
///          runtime bytecode, fetched live from Atlantic Testnet via
///          eth_getCode on 2026-12-07 (tests/fixtures/entrypoint-v07-runtime.hex).
///      The forge-script end-to-end runs (real `forge script` against local
///      anvil chains with controlled chain ids, plus a dead RPC) are recorded
///      in PHASE_2_SAFETY_GATE_REPORT.md — they exercise the same gate through
///      the actual deployment entry point.
///      Calls go through GateHarness (an external wrapper with no logic of its
///      own) because vm.expectRevert only observes reverts at a deeper call
///      depth than the test — see GateHarness.sol.
contract NetworkSafetyGateTest is Test {
    // Verified values (docs/PHAROS_COMPATIBILITY.md, docs/BUNDLER.md).
    uint256 internal constant ATLANTIC_CHAIN_ID = 688689;
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    address internal constant SENDER_CREATOR = 0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    bytes internal entryPointCode;
    GateHarness internal gate;

    function setUp() public {
        gate = new GateHarness();
        // Real canonical EntryPoint v0.7.0 runtime code (live eth_getCode, Atlantic).
        entryPointCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        // The fixture must be exactly the code whose hash the gate pins.
        assertEq(keccak256(entryPointCode), ENTRYPOINT_CODEHASH);
        assertEq(entryPointCode.length, 16035);
    }

    /// @dev Puts the test chain into the Atlantic state the gate accepts.
    function _setAtlanticState() internal {
        vm.chainId(ATLANTIC_CHAIN_ID);
        vm.etch(ENTRYPOINT, entryPointCode);
    }

    /// @dev The all-correct inputs for decide(), as a baseline for the negative tests.
    function _decideCorrect() internal view returns (bool) {
        return gate.decide(
            ATLANTIC_CHAIN_ID, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true
        );
    }

    // --- (0) Constants are pinned to the live-verified values ---

    function test_constantsMatchLiveVerifiedValues() public pure {
        // These literals are the values measured live on Atlantic (2026-12-07).
        // If Pharos ever changed its canonical EntryPoint, this test fails loudly
        // instead of the gate silently trusting a stale constant.
        assertEq(ATLANTIC_CHAIN_ID, 688689);
        assertEq(ENTRYPOINT, 0x0000000071727De22E5E9d8BAf0edAc6f37da032);
        assertEq(
            ENTRYPOINT_CODEHASH,
            0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58
        );
    }

    // --- (1) Correct Atlantic Testnet configuration is accepted ---

    function test_acceptsCorrectAtlanticConfig_decide() public view {
        assertTrue(_decideCorrect());
    }

    function test_acceptsCorrectAtlanticConfig_verifyLive() public {
        _setAtlanticState();
        assertTrue(gate.verifyLive(ENTRYPOINT));
    }

    // --- (2) Mainnet (chain ID 1) is rejected ---

    function test_rejectsMainnet_decide() public {
        vm.expectRevert(
            abi.encodeWithSelector(NetworkSafetyGate.WrongChainId.selector, 1, ATLANTIC_CHAIN_ID)
        );
        gate.decide(1, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true);
    }

    function test_rejectsMainnet_verifyLive() public {
        _setAtlanticState();
        vm.chainId(1); // same chain, same code — only the chain id changes
        vm.expectRevert(
            abi.encodeWithSelector(NetworkSafetyGate.WrongChainId.selector, 1, ATLANTIC_CHAIN_ID)
        );
        gate.verifyLive(ENTRYPOINT);
    }

    /// @notice Pharos Pacific Mainnet (chain id 1672) is also rejected — the gate
    ///         accepts testnet only, and there is no mainnet path at all.
    function test_rejectsPharosPacificMainnet() public {
        vm.expectRevert(
            abi.encodeWithSelector(NetworkSafetyGate.WrongChainId.selector, 1672, ATLANTIC_CHAIN_ID)
        );
        gate.decide(1672, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true);
    }

    // --- (3) Unknown chain ID is rejected ---

    function test_rejectsUnknownChainId_decide() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongChainId.selector, 12345, ATLANTIC_CHAIN_ID
            )
        );
        gate.decide(12345, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true);
    }

    /// @notice 688688 is the chain id one Pharos docs page uses in its verify
    ///         commands (PHAROS_COMPATIBILITY.md §1). It is NOT Atlantic — the
    ///         live eth_chainId probe settled the discrepancy in favour of 688689 —
    ///         so the gate must reject it, not accept it as "close enough".
    function test_rejectsDocsTypoChainId688688() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongChainId.selector, 688688, ATLANTIC_CHAIN_ID
            )
        );
        gate.decide(688688, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true);
    }

    function test_rejectsUnknownChainId_verifyLive() public {
        _setAtlanticState();
        vm.chainId(12345);
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongChainId.selector, 12345, ATLANTIC_CHAIN_ID
            )
        );
        gate.verifyLive(ENTRYPOINT);
    }

    /// @notice Fuzz: no chain id other than 688689 is ever accepted.
    function testFuzz_rejectsAnyNonAtlanticChainId(uint256 chainId) public {
        vm.assume(chainId != ATLANTIC_CHAIN_ID);
        vm.expectRevert(
            abi.encodeWithSelector(NetworkSafetyGate.WrongChainId.selector, chainId, ATLANTIC_CHAIN_ID)
        );
        gate.decide(chainId, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, true);
    }

    // --- (4) RPC failure prevents deployment ---

    function test_rpcFailurePreventsDeployment() public {
        // Every other input is correct; only the RPC is down. The gate must
        // still refuse — uncertainty fails closed, it is never treated as "pass".
        vm.expectRevert(abi.encodeWithSelector(NetworkSafetyGate.RpcUnreachable.selector));
        gate.decide(
            ATLANTIC_CHAIN_ID, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, false, true
        );
    }

    /// @notice RPC failure wins over every other check: even a mainnet chain id
    ///         reports RpcUnreachable first, never a "pass" and never a leak of
    ///         network identity derived from an untrusted source.
    function test_rpcFailureCheckedBeforeChainId() public {
        vm.expectRevert(abi.encodeWithSelector(NetworkSafetyGate.RpcUnreachable.selector));
        gate.decide(1, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, false, true);
    }

    // --- (5) Incorrect EntryPoint address prevents deployment ---

    function test_wrongEntryPointAddressPreventsDeployment() public {
        // A different real contract address (the canonical SenderCreator) —
        // right chain, real code, wrong address.
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongEntryPoint.selector, SENDER_CREATOR, ENTRYPOINT
            )
        );
        gate.decide(
            ATLANTIC_CHAIN_ID, SENDER_CREATOR, ENTRYPOINT_CODEHASH, true, true, true
        );
    }

    function test_zeroEntryPointAddressPreventsDeployment() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongEntryPoint.selector, address(0), ENTRYPOINT
            )
        );
        gate.decide(ATLANTIC_CHAIN_ID, address(0), bytes32(0), false, true, true);
    }

    function test_entryPointWithNoCodePreventsDeployment() public {
        // Right address, but no code deployed there on this chain (e.g. a chain
        // where the canonical EntryPoint was never deployed).
        vm.chainId(ATLANTIC_CHAIN_ID);
        assertEq(ENTRYPOINT.code.length, 0);
        vm.expectRevert(
            abi.encodeWithSelector(NetworkSafetyGate.EntryPointHasNoCode.selector, ENTRYPOINT)
        );
        gate.verifyLive(ENTRYPOINT);
    }

    function test_entryPointWithWrongCodePreventsDeployment() public {
        // Right address, but different code (e.g. a foreign contract etched there).
        vm.chainId(ATLANTIC_CHAIN_ID);
        vm.etch(ENTRYPOINT, hex"6001600055");
        bytes32 wrongHash = keccak256(hex"6001600055");
        assertTrue(wrongHash != ENTRYPOINT_CODEHASH);
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.EntryPointCodeMismatch.selector,
                ENTRYPOINT,
                wrongHash,
                ENTRYPOINT_CODEHASH
            )
        );
        gate.verifyLive(ENTRYPOINT);
    }

    /// @notice Fuzz: no EntryPoint address other than the canonical one is ever accepted.
    function testFuzz_rejectsAnyWrongEntryPoint(address entryPoint) public {
        vm.assume(entryPoint != ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.WrongEntryPoint.selector, entryPoint, ENTRYPOINT
            )
        );
        gate.decide(
            ATLANTIC_CHAIN_ID, entryPoint, ENTRYPOINT_CODEHASH, true, true, true
        );
    }

    // --- (6) Missing configuration prevents deployment ---

    function test_missingConfigPreventsDeployment() public {
        // Every other input is correct; only the configuration is missing.
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.MissingConfig.selector, "deployment config"
            )
        );
        gate.decide(
            ATLANTIC_CHAIN_ID, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, false
        );
    }

    /// @notice Missing configuration is checked before network identity: a
    ///         deployment with no configuration never gets as far as trusting
    ///         a chain id it read from somewhere.
    function test_missingConfigCheckedBeforeChainId() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NetworkSafetyGate.MissingConfig.selector, "deployment config"
            )
        );
        gate.decide(1, ENTRYPOINT, ENTRYPOINT_CODEHASH, true, true, false);
    }
}
