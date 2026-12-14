# GasPass — Testnet Compatibility Probes (PUSH0 + ERC-1155)

**Status:** PROCEDURES ONLY — nothing in this directory has been deployed or
executed on any live network. The procedures below are written for the
coordinator to execute once blockers B2 (testnet deployer wallet) and B3
(PHRS funding) are cleared. **Testnet only (Pharos Atlantic, chain ID
688689). Never mainnet.**

**What is already proven WITHOUT deploying (read-only, 2026-12-07):**
see `../docs/archive/PUSH0_COMPATIBILITY_REPORT.md` §4 and
`../docs/archive/ERC1155_COMPATIBILITY_REPORT.md` §4. In short: `eth_estimateGas`
against the public RPC executes the probe init code in simulation —
PUSH0 (0x5f) is accepted, `INVALID` (0xfe) and MCOPY (0x27) are rejected
with distinct errors, TSTORE/TLOAD are accepted. That is strong evidence
for PUSH0, but it is still a simulation: the final proof is a real
deployment + call, which is exactly what this directory prepares.

## Contracts in this directory

| File | Purpose |
|---|---|
| `Push0Probe.sol` | Minimal PUSH0 probe. Cancun build: 12 PUSH0 in creation code (first at pc 0x0c), 9 in runtime (first at pc 0x0b). Paris build: 0 PUSH0 (control). |
| `MinimalERC1155Probe.sol` | Minimal OZ v5.7.0 ERC-1155 probe (mint / transfer / burn / batch mint / `supportsInterface`). Same dependency as `GasPassNFT`. |
| `MinimalERC721Probe.sol` | Minimal OZ ERC-721 probe / fallback-architecture candidate (one token per entitlement). |
| `SelfContainedERC1155.sol` | Dependency-free minimal ERC-1155 (fallback candidate). Compiles under Paris with 0 PUSH0 / 0 MCOPY. Probe only — no access control. |
| `test/ProbeGas.t.sol` | Local gas comparison of the three entitlement implementations (Foundry only, never on-chain). |
| `foundry.toml`, `remappings.txt` | Standalone probe project (solc 0.8.24, optimizer 200 runs, default `evm_version = "cancun"`). Separate from production config; production `forge build` ignores this directory. |

Build the probes (from this directory):

```sh
export PATH="$HOME/.foundry/bin:$PATH"
forge build                      # Cancun (default) — representative of production
forge build --evm-version paris --out out-paris --cache-path cache-paris   # Paris control build
```

## Prerequisites (blockers B2 + B3 — NOT satisfied yet)

1. A **throwaway testnet-only** deployer wallet, funded with PHRS from the
   Atlantic faucet. The key must NEVER be a mainnet key, must NEVER be
   pasted in chat, and must NEVER be stored in this repo (`.env` is
   git-ignored; prefer `cast wallet` / a keystore, or pass the key via a
   one-shot environment variable that is never written to disk).
2. The deployer needs ~0.001 PHRS per probe at 1 gwei (measured
   `eth_estimateGas`, 2026-12-07: Push0Probe Cancun init **138,085 gas**,
   Paris init **141,364 gas**; ERC-1155 probe deployment ~1.2M gas local
   estimate — re-estimate live before funding).
3. `cast` available (`~/.foundry/bin`, Foundry 1.10.1).

## Procedure P1 — PUSH0 probe (blocker B6)

Goal: prove the Atlantic EVM executes PUSH0 (0x5f) at deployment AND at
call time.

```sh
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/pharos-gaspass/probe
RPC="https://atlantic.dplabs-internal.com"

# 1. Deploy the CANCUN build (contains PUSH0). Record the address.
#    --private-key takes the THROWAWAY testnet key (never a mainnet key).
forge create --rpc-url "$RPC" --private-key "$TESTNET_KEY" \
  Push0Probe --broadcast
#    Expected: success, contract address returned.
#    FAILURE MODE A (PUSH0 unsupported): creation reverts / fails with an
#    invalid-opcode error. Do NOT retry with the Paris build and call it a
#    pass — record FAILURE MODE A and stop: B6 is confirmed UNSUPPORTED.

# 2. Call zero() — executes PUSH0 as (nearly) its first opcode.
PROBE="<address from step 1>"
cast call --rpc-url "$RPC" "$PROBE" "zero()(uint256)"
#    Expected: 0
# 3. Call isZero(0) / zeroAddress() / magic().
cast call --rpc-url "$RPC" "$PROBE" "isZero(uint256)(bool)" 0
#    Expected: true
cast call --rpc-url "$RPC" "$PROBE" "zeroAddress()(address)"
#    Expected: 0x0000000000000000000000000000000000000000
cast call --rpc-url "$RPC" "$PROBE" "magic()(bytes5)"
#    Expected: 0x5055534830  (ASCII "PUSH0")

# 4. State-changing call (PUSH0 + SSTORE path).
cast send --rpc-url "$RPC" --private-key "$TESTNET_KEY" \
  "$PROBE" "storeZero()"
cast call --rpc-url "$RPC" "$PROBE" "stored()(uint256)"
#    Expected: 0
```

**Pass criteria (ALL must hold):** deployment succeeds; `zero()` returns
0; `isZero(0)` returns true; `magic()` returns `0x5055534830`;
`storeZero()` succeeds and `stored()` reads 0.
**Fail criteria:** any step fails with an invalid-opcode error, or
deployment itself fails. A normal Solidity revert with a reason string
is NOT a PUSH0 failure — only an invalid-opcode abort is.
**Control (only if P1 fails):** deploy the PARIS build
(`out-paris/Push0Probe.sol/Push0Probe.json`, 0 PUSH0). If the Paris
build deploys and runs while the Cancun build fails, the failure is
isolated to PUSH0 specifically, not to deployment in general.

## Procedure P2 — ERC-1155 probe (blocker B7)

Goal: prove a standard OZ ERC-1155 deploys and runs on Atlantic
(mint / transfer / burn / interface detection).

```sh
export PATH="$HOME/.foundry/bin:$PATH"
cd ~/workspace/pharos-gaspass/probe
RPC="https://atlantic.dplabs-internal.com"
DEPLOYER="<deployer address>"
ALICE="<second testnet address, throwaway>"
BOB="<third testnet address, throwaway>"

# 1. Deploy the CANCUN build of MinimalERC1155Probe.
forge create --rpc-url "$RPC" --private-key "$TESTNET_KEY" \
  MinimalERC1155Probe --broadcast
NFT="<address from step 1>"

# 2. Mint 100 of token id 1 to ALICE (deployer calls mint).
cast send --rpc-url "$RPC" --private-key "$TESTNET_KEY" \
  "$NFT" "mint(address,uint256,uint256)" "$ALICE" 1 100
cast call --rpc-url "$RPC" "$NFT" "balanceOf(address,uint256)(uint256)" "$ALICE" 1
#    Expected: 100. Also check the TransferSingle event on the explorer.

# 3. Transfer 40 of token id 1 ALICE -> BOB.
#    (ALICE's key, or an approval from ALICE to the deployer first.)
cast send --rpc-url "$RPC" --private-key "$ALICE_KEY" \
  "$NFT" "transfer(address,address,uint256,uint256)" "$ALICE" "$BOB" 1 40
cast call --rpc-url "$RPC" "$NFT" "balanceOf(address,uint256)(uint256)" "$ALICE" 1
#    Expected: 60
cast call --rpc-url "$RPC" "$NFT" "balanceOf(address,uint256)(uint256)" "$BOB" 1
#    Expected: 40

# 4. Burn 40 of token id 1 from BOB.
cast send --rpc-url "$RPC" --private-key "$BOB_KEY" \
  "$NFT" "burn(address,uint256,uint256)" "$BOB" 1 40
cast call --rpc-url "$RPC" "$NFT" "balanceOf(address,uint256)(uint256)" "$BOB" 1
#    Expected: 0

# 5. Interface detection (ERC-165).
cast call --rpc-url "$RPC" "$NFT" "supportsInterface(bytes4)(bool)" 0xd9b67a26
#    Expected: true (ERC-1155)
cast call --rpc-url "$RPC" "$NFT" "supportsInterface(bytes4)(bool)" 0x01ffc9a7
#    Expected: true (ERC-165)

# 6. Batch path (the path GasPassNFT's restriction hook overrides).
cast send --rpc-url "$RPC" --private-key "$TESTNET_KEY" \
  "$NFT" "mintBatch(address,uint256[],uint256[])" "$ALICE" "[1,2]" "[10,20]"
cast call --rpc-url "$RPC" "$NFT" "balanceOfBatch(address[],uint256[])(uint256[])" \
  "[$ALICE,$ALICE]" "[1,2]"
#    Expected: [10, 20]
```

**Pass criteria (ALL must hold):** deployment succeeds; mint reads back
100; transfer moves 40 (60/40 split); burn returns the balance to 0;
`supportsInterface(0xd9b67a26)` and `(0x01ffc9a7)` both true; batch
mint + `balanceOfBatch` correct.
**Fail criteria:** deployment fails, or any step fails with an
invalid-opcode error. If P2 fails but P1 passed, the failure is
ERC-1155-specific (not PUSH0) — fall back to the comparison in
`../docs/archive/ERC1155_COMPATIBILITY_REPORT.md` §5 (ERC-721 / registry-only /
self-contained ERC-1155) and re-probe with the corresponding probe
contract (`MinimalERC721Probe.sol` / `SelfContainedERC1155.sol`,
same command shapes).

## After a pass

Record in the corresponding report (`../docs/archive/PUSH0_COMPATIBILITY_REPORT.md`
§5 / `../docs/archive/ERC1155_COMPATIBILITY_REPORT.md` §6): deployed addresses,
transaction hashes, block numbers, and the exact `cast call` outputs.
Then the production deployment procedure (B10) may proceed — these
probes do NOT by themselves authorize deploying the GasPass contracts.
