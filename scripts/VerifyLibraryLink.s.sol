// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";

/// @title VerifyLibraryLinkLib
/// @notice Phase 8.5.10 (CH-47) — deploy-time library-link attestation
///         for a GasPassPaymaster unit. Internal library so deploy
///         scripts can run the check WITHOUT deploying a helper
///         contract (the functions inline into the caller); the
///         `VerifyLibraryLink` Script contract below is the CLI +
///         test-facing wrapper over the same logic.
///
///         WHY THIS EXISTS: the paymaster calls `GasPassPaymasterLib`
///         via DELEGATECALL at 17 link sites baked into its runtime
///         bytecode (checks 8/9/10/10c — quota, budget, rate limits,
///         attributable-float cap — live ONLY in the void-returning
///         `checkSpending`). Gate D PROVED (TESTED) that linking a
///         wrong/stale/malicious library whose `checkSpending` is a
///         no-op silently skips those checks at validation (the op
///         executes sponsored; `postOp` reverts at `decodeContext`).
///         The codeless case already fails closed (solc's extcodesize
///         check); the dangerous case is wrong CODE, not no code.
///         No on-chain actor can change the link post-deploy (it is
///         baked into bytecode), so this is a DEPLOY-TIME integrity
///         channel — and it must be checked AT DEPLOY TIME, not at
///         validation time.
///
///         WHAT IT CHECKS (all reads, no state changes):
///           1. The paymaster's runtime code contains the claimed
///              library address at `sites` link sites (`sites` must
///              be > 0 — a paymaster linked to a DIFFERENT library
///              contains the claimed address zero times and fails
///              closed). The caller asserts `sites` equals the
///              artifact's link-site count (17 — see
///              `GasPassPaymaster`'s `deployedBytecode.linkReferences`
///              in the build artifact); if a future change adds or
///              removes a library call, that count changes and the
///              assertion fails loudly until it is updated deliberately.
///           2. That address's NORMALIZED codehash equals
///              `expectedLibCodehash` — see the normalization note
///              below. The caller supplies the audited artifact's
///              normalized codehash, computed as
///              `keccak256(artifact deployedBytecode)` (the artifact
///              already carries zeros at the self-address site, so
///              its plain keccak IS the normalized hash).
///
///         NORMALIZED CODEHASH — WHY NOT THE PLAIN CODEHASH: solc
///         embeds the library's OWN address in its runtime code
///         (PUSH20 at byte 0, address at bytes [1,21)), so two
///         deployments of the SAME library at different addresses
///         have DIFFERENT plain codehashes (verified 2026-12-08:
///         the linked lib and a fresh `deployCode` instance differ
///         ONLY in bytes [1,21), same length 20,467). Comparing
///         plain codehashes would therefore fail every honest
///         redeploy. The normalized hash zeroes every occurrence
///         of the library's own address in its code before hashing,
///         which makes the pin address-independent and stable across
///         deployments while still binding the ENTIRE code: any
///         one-byte change anywhere else changes the hash. A
///         wrong-code library (different logic, different length, or
///         a fallback-only stub) normalizes to a different hash and
///         fails. The normalization is layout-independent (it scans
///         for the address bytes rather than assuming an offset).
///
///         HOW IT FINDS THE LINK SITES: it scans the paymaster's
///         runtime code for the 20-byte library address. `vm.getCode`
///         cannot be used for this — it returns the creation code
///         with the library ALREADY LINKED (no `__$...$__`
///         placeholders survive in it, verified 2026-12-08), so a
///         placeholder scan finds nothing. Scanning the deployed
///         runtime code for the address bytes is offset-independent:
///         it survives every recompilation and every pointer/size
///         change that moves the sites.
///
///         WHAT IT CANNOT CHECK: that the expected codehash is itself
///         the AUDITED library — the caller must supply the audited
///         artifact's normalized codehash (from `forge build` output
///         / the deployment record), not a value read off the deployed
///         unit. Combined with the paymaster constructor's probe
///         (`LibraryLinkMismatch` — the linked library must answer a
///         known pure query correctly, so a fallback-only link aborts
///         deployment) and the SDK's exact-offset check in
///         `sdk/examples/local-deploy.ts`, this closes the link-time
///         channel from three independent angles.
library VerifyLibraryLinkLib {
    /// @notice A library-link check failed; `reason` names it.
    error LibraryLinkFailed(string reason);

    /// @notice The artifact's link-site count for `GasPassPaymaster`
    ///         (`deployedBytecode.linkReferences`, 17 sites as of the R-23 F-A build (requireStreamBounds lib call); 16 as of the
    ///         8.5.10 build — down from 17 at Gate D: Sergeant 1's
    ///         `depositToEntryPoint` move replaced two lib call sites
    ///         with one). Callers assert `verify` returns this count;
    ///         update it deliberately if a library call is added or
    ///         removed.
    uint256 internal constant EXPECTED_LINK_SITES = 17;

    /// @notice Verify one deployed paymaster unit is linked to the
    ///         expected library. Returns the number of link sites
    ///         holding `libAddr`; reverts unless every site holds it
    ///         (sites > 0) AND the library's NORMALIZED codehash
    ///         equals `expectedLibCodehash`.
    function verify(address paymasterAddr, address libAddr, bytes32 expectedLibCodehash)
        internal
        view
        returns (uint256 sites)
    {
        sites = linkSites(paymasterAddr, libAddr);
        if (sites == 0) revert LibraryLinkFailed("paymaster not linked to library");
        if (normalizedCodehash(libAddr) != expectedLibCodehash) {
            revert LibraryLinkFailed("library codehash mismatch");
        }
        return sites;
    }

    /// @notice Count the occurrences of `libAddr`'s 20 bytes in the
    ///         paymaster's runtime code — the link sites. A paymaster
    ///         linked to a different library returns 0.
    function linkSites(address paymasterAddr, address libAddr) internal view returns (uint256 sites) {
        bytes memory code = paymasterAddr.code;
        if (code.length == 0) revert LibraryLinkFailed("paymaster codeless");
        bytes memory needle = abi.encodePacked(libAddr);
        uint256 i = 0;
        while (i + 20 <= code.length) {
            bool isMatch = true;
            for (uint256 j = 0; j < 20; j++) {
                if (code[i + j] != needle[j]) {
                    isMatch = false;
                    break;
                }
            }
            if (isMatch) {
                sites++;
                i += 20; // sites never overlap; skip past this one
            } else {
                i++;
            }
        }
    }

    /// @notice The library's NORMALIZED codehash: `keccak256` of its
    ///         runtime code with every occurrence of its OWN address
    ///         zeroed. Solc embeds the library's own address in its
    ///         code (PUSH20 at byte 0, address at bytes [1,21)), so
    ///         the plain codehash is address-dependent; normalizing
    ///         makes the pin stable across deployments while still
    ///         binding every other byte of the code. The artifact's
    ///         deployed bytecode already carries zeros at the
    ///         self-address site, so `keccak256(artifact
    ///         deployedBytecode)` IS the expected normalized hash.
    function normalizedCodehash(address libAddr) internal view returns (bytes32) {
        bytes memory code = libAddr.code;
        if (code.length == 0) revert LibraryLinkFailed("library codeless");
        bytes memory needle = abi.encodePacked(libAddr);
        for (uint256 i = 0; i + 20 <= code.length; i++) {
            bool isMatch = true;
            for (uint256 j = 0; j < 20; j++) {
                if (code[i + j] != needle[j]) {
                    isMatch = false;
                    break;
                }
            }
            if (isMatch) {
                for (uint256 j = 0; j < 20; j++) code[i + j] = 0;
                i += 19; // skip past the zeroed site
            }
        }
        return keccak256(code);
    }

    /// @notice Recover the library address linked into a paymaster by
    ///         scanning its runtime code for a 20-byte window whose
    ///         NORMALIZED codehash equals `expectedNormalizedCodehash`.
    ///         Foundry links the library at deploy time and exposes no
    ///         getter for it — this is how a deploy script (which knows
    ///         the artifact's hash but not the deployed lib address)
    ///         finds it. Distinct candidates with code are
    ///         deduplicated first (the runtime embeds few addresses),
    ///         so the normalized-hash check runs once per address.
    ///         Reverts `LibraryLinkFailed("linked library not found")`
    ///         when no candidate matches.
    function findLinkedLibrary(address paymasterAddr, bytes32 expectedNormalizedCodehash)
        internal
        view
        returns (address libAddr)
    {
        bytes memory code = paymasterAddr.code;
        if (code.length == 0) revert LibraryLinkFailed("paymaster codeless");
        address[] memory seen = new address[](64);
        uint256 nSeen;
        for (uint256 i = 0; i + 20 <= code.length; i++) {
            address candidate;
            assembly {
                candidate := shr(96, mload(add(add(code, 0x20), i)))
            }
            if (candidate.code.length == 0) continue;
            bool dup = false;
            for (uint256 k = 0; k < nSeen; k++) {
                if (seen[k] == candidate) {
                    dup = true;
                    break;
                }
            }
            if (dup) continue;
            require(nSeen < 64, "too many candidates");
            seen[nSeen] = candidate;
            nSeen++;
            if (normalizedCodehash(candidate) == expectedNormalizedCodehash) return candidate;
        }
        revert LibraryLinkFailed("linked library not found");
    }
}

/// @notice CLI + test-facing wrapper over `VerifyLibraryLinkLib`.
///         `forge script scripts/VerifyLibraryLink.s.sol --rpc-url
///         <url>` with `GASPASS_PAYMASTER`, `GASPASS_LIBRARY` and
///         `GASPASS_LIB_CODEHASH` (the artifact's NORMALIZED codehash,
///         0x-hex) set. Read-only; reverts unless the link is clean,
///         and asserts the site count.
contract VerifyLibraryLink is Script {
    /// @notice CLI entry point (see the contract doc above).
    function run() external view {
        address paymasterAddr = vm.envAddress("GASPASS_PAYMASTER");
        address libAddr = vm.envAddress("GASPASS_LIBRARY");
        bytes32 expectedLibCodehash = vm.envBytes32("GASPASS_LIB_CODEHASH");
        uint256 sites = VerifyLibraryLinkLib.verify(paymasterAddr, libAddr, expectedLibCodehash);
        require(sites == VerifyLibraryLinkLib.EXPECTED_LINK_SITES, "unexpected link site count");
    }

    function verify(address paymasterAddr, address libAddr, bytes32 expectedLibCodehash)
        external
        view
        returns (uint256 sites)
    {
        return VerifyLibraryLinkLib.verify(paymasterAddr, libAddr, expectedLibCodehash);
    }

    function linkSites(address paymasterAddr, address libAddr) external view returns (uint256 sites) {
        return VerifyLibraryLinkLib.linkSites(paymasterAddr, libAddr);
    }

    function normalizedCodehash(address libAddr) external view returns (bytes32) {
        return VerifyLibraryLinkLib.normalizedCodehash(libAddr);
    }

    function findLinkedLibrary(address paymasterAddr, bytes32 expectedNormalizedCodehash)
        external
        view
        returns (address libAddr)
    {
        return VerifyLibraryLinkLib.findLinkedLibrary(paymasterAddr, expectedNormalizedCodehash);
    }
}
