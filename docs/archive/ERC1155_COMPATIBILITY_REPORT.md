# ERC-1155 Compatibility Report — GasPass Phase 8.1 (Blocker B7)

**Date:** 2026-12-07 · **Author:** Sergeant 2 (Phase 8.1) · **Network:** Pharos
Atlantic Testnet only (chain ID 688689) · **Mode:** audit, remediation,
local testing, read-only RPC verification. No deployment, no transaction,
no private key, no mainnet operation.

**Toolchain:** Foundry 1.10.1, solc 0.8.24, optimizer on (200 runs).

---

## 1. Verdict: NOT YET PROVEN LIVE — no technical blocker found

There is **no live mint / transfer / burn proof of ERC-1155 on Atlantic
yet** (blocked on B2/B3 wallet + funding, same as B6), and no official
Pharos docs page names ERC-1155 — that part of B7 is unchanged and
stated plainly. What this phase *did* establish:

- **Compilation: proven.** The exact OZ ERC-1155 GasPassNFT uses
  compiles cleanly under the production config (Cancun + OZ v5.7.0)
  and under the fallback config (Paris + OZ v5.4.0).
- **Bytecode: no unsupported opcode.** The OZ ERC-1155 probe's deployed
  bytecode contains **115 PUSH0 but 0 MCOPY** (optimizer drops the
  unused `Arrays.slice` functions). PUSH0 is now evidenced as supported
  on Atlantic (see `PUSH0_COMPATIBILITY_REPORT.md` §4.2), and the one
  Cancun opcode Atlantic lacks (MCOPY) is absent from the deployed
  code. The only remaining live risk is therefore "has this standard
  actually been executed on this chain" — not any known incompatibility.
- **Dependency surface: minimal.** The registry's only on-chain
  ERC-1155 dependency is a single `balanceOf` read (§2). The paymaster
  never touches ERC-1155.
- **Fallbacks: built, compiled, measured, and compared** (§5). All three
  alternatives compile under Paris with 0 PUSH0 / 0 MCOPY.

So: **B7 is not closed** (live proof still required — procedure P2),
but **no evidence against ERC-1155 was found**, and the failure mode
that would have killed it (MCOPY in deployed bytecode, or PUSH0
unsupported) did not materialise. The live probe P2 is now a
confirmation exercise, not a voyage into the unknown.

**No production architecture change was applied.** `contracts/
GasPassNFT.sol`, the registry, and the ERC-1155 design are untouched.
§5 is a comparison for the coordinator, not a change.

---

## 2. Exact ERC-1155 features GasPass requires

Inventory from `contracts/GasPassNFT.sol` and its on-chain consumers:

### 2.1 What GasPassNFT itself uses (OZ ERC-1155 base)

| Feature | Where | Notes |
|---|---|---|
| `_mint(to, id, amount, "")` | `mintEntitlement` | Single mint; MINTER_ROLE; blocked if expired or paused |
| `_burn(from, id, amount)` | `burnEntitlement` | Holder or admin; allowed while paused |
| `_safeTransferFrom(msg.sender, to, id, amount, "")` | `gift` | Single transfer; subject to `_update` restrictions |
| `_update(from, to, ids, values)` override | transfer restrictions | Enforces per-token `transferable` + `isExpired` on transfers; pause blocks mints/transfers, not burns. Batch-capable by inheritance (one restricted token rejects the whole batch) |
| `balanceOf(user, id)` | `entitlementOf` alias | Read path the registry relies on |
| `supportsInterface(bytes4)` | override (ERC1155 + AccessControl) | ERC-165: `0xd9b67a26` (ERC-1155), `0x01ffc9a7` (ERC-165), plus AccessControl `0x7965db0b` |
| ERC-1155 receiver check | inherited `_update` → `_doSafeTransferAcceptanceCheck` | Mint/transfer to a contract requires `onERC1155Received`; to an EOA it is skipped |
| `TransferSingle` / `TransferBatch` events | inherited | Emitted by `_update` |
| `uri` / metadata | inherited, base URI settable by admin | Informational only; never read by paymaster/registry |
| `setApprovalForAll` / `isApprovedForAll` | inherited | Available but GasPass flows do not use approvals (registry reads balances, not allowances) |
| Batch `_mintBatch` / `safeBatchTransferFrom` | inherited, not exposed by GasPassNFT's own API | Reachable only via the inherited standard functions; covered by the `_update` hook; exercised by the probe (§3) and the NFT unit tests |

### 2.2 What the registry actually reads on-chain

`contracts/GasPassRegistry.sol` is the ONLY other contract that touches
ERC-1155, and it imports only the interface
(`IERC1155`) and calls exactly **one** function:

```solidity
// GasPassRegistry.sol:461
try IERC1155(token).balanceOf(user, policy.entitlementTokenId)
    returns (uint256 balance) { ... }
```

- The call is wrapped in `try/catch`: a `balanceOf` that reverts (e.g.
  non-ERC-1155 token) fails closed to "not entitled" (see
  `GasPassRegistry.sol:103` comment). The paymaster never calls the
  token contract at all.
- **Consequence for fallbacks:** any replacement only needs to satisfy
  this one read (`balanceOf(address,uint256) -> uint256`) to keep the
  registry working unchanged. Mint/transfer/burn semantics live entirely
  in the NFT contract and can be re-implemented without touching the
  registry or paymaster — exactly as `GasPassNFT.sol`'s own header
  comment anticipates.

### 2.3 What GasPass does NOT need from ERC-1155

- No `balanceOfBatch` on-chain (only off-chain/dashboard convenience).
- No `safeBatchTransferFrom` in any GasPass flow.
- No token-URI fetching on-chain; no royalty, no supply tracking
  (`ERC1155Supply` not used), no enumerable extension.
- No approval-based spending: possession is a *necessary* condition
  under a policy, never sufficient (registry re-checks ownership +
  validity at validation time; a transfer immediately cuts off the
  previous owner — Invariant V).

---

## 3. The minimal isolated ERC-1155 test

`probe/MinimalERC1155Probe.sol` — thin wrapper over the SAME dependency
and base contract GasPassNFT uses (OZ v5.7.0 `ERC1155`), with no policy,
registry, access control, or pausing of its own:

- `mint(to, id, amount)` → `_mint`; `burn(from, id, amount)` →
  `_burn`; `transfer(from, to, id, amount)` → `_safeTransferFrom`
  (including the ERC-1155 receiver check); `mintBatch` → `_mintBatch`
  (exercises the multi-token `_update` path GasPassNFT's hook overrides).
- **Cancun build:** creation 5,454 B / **130 PUSH0**; deployed 5,011 B /
  **115 PUSH0**; **MCOPY 0**, TSTORE 0, TLOAD 0 (optimizer drops the
  unused `Arrays.slice` functions — the same behaviour the Phase 8
  audit predicted and the production GasPassNFT artifact confirms:
  160 PUSH0, 0 MCOPY).
- **Paris build:** FAILS — 9× `Error (4619): Function "mcopy" not
  found`, all in OZ `Arrays.sol:410–712` (see
  `PUSH0_COMPATIBILITY_REPORT.md` §5.1). The OZ ERC-1155 probe is
  therefore Cancun-only with OZ 5.7.0, and its live success depends
  on PUSH0 — which the §4.2 simulation evidence now supports.
- **Paris + OZ v5.4.0:** the same probe contract compiles (verified via
  the `/tmp/prod-paris/` full production build, which includes the
  identical `ERC1155.sol` import graph; GasPassNFT deployed 7,911 B,
  0 PUSH0 / 0 MCOPY under that config).
- **Local functional verification** (`probe/test/ProbeGas.t.sol`,
  `forge test`, Cancun, local EVM only): mint 100 → `balanceOf` 100;
  transfer 40 → 60/40 split; burn 40 → 0; `supportsInterface
  (0xd9b67a26)` true; `supportsInterface(0x01ffc9a7)` true. 3/3 probe
  gas tests pass. These are LOCAL correctness checks, not Atlantic
  proofs — the Atlantic proof is procedure P2 (§6).

### 3.1 Compiler and dependency compatibility (summary)

| Combination | Result |
|---|---|
| OZ 5.7.0 ERC-1155, Cancun (production) | ✅ compiles; deployed 0 MCOPY |
| OZ 5.7.0 ERC-1155, Paris | ❌ 9× mcopy error (`Arrays.sol`) |
| OZ 5.7.0 ERC-1155, Shanghai | ❌ same mcopy error |
| OZ ≤ 5.4.0 ERC-1155, Paris | ✅ compiles; 0 PUSH0 / 0 MCOPY |
| OZ 5.7.0 ERC-721, Paris | ❌ mcopy error (`Bytes.sol` via `Strings.sol`) |
| OZ 5.4.0 ERC-721, Paris | ✅ compiles; 0 PUSH0 / 0 MCOPY |
| Self-contained ERC-1155, Paris | ✅ compiles; 0 PUSH0 / 0 MCOPY |

Full version matrix and the v5.5.0 boundary (`Arrays.slice` introduced):
`PUSH0_COMPATIBILITY_REPORT.md` §5.3.

---

## 4. Live evidence status (read-only, 2026-12-07)

- **Docs:** no official Pharos docs page names ERC-1155 (Phase 1 §6,
  re-checked by search 2026-12-07). Inference only, from
  EVM-equivalence. A third-party page (TRM Labs) lists Pharos token
  standards as "ERC-20 · ERC-721 / ERC-1155" — not an official source.
- **On-chain:** no ERC-1155 contract has been deployed or exercised by
  this project on Atlantic. `eth_getCode` re-verification today:
  EntryPoint v0.7.0 (16,035 B) and SenderCreator (451 B) contain
  0 PUSH0 / 0 MCOPY — they neither prove nor disprove ERC-1155.
- **Indirect live evidence:** the PUSH0 simulation probes
  (`PUSH0_COMPATIBILITY_REPORT.md` §4.2) prove the Atlantic EVM
  executes the exact opcode class the OZ ERC-1155 deployed bytecode
  is made of (PUSH0), and rejects the one Cancun opcode it lacks
  (MCOPY) — which the ERC-1155 bytecode does not contain. This
  retires the main technical risk to ERC-1155 (it was always "PUSH0
  or MCOPY in the deployed code", and the answer is now: PUSH0 yes,
  MCOPY absent).
- **Remaining unknown:** whether any ERC-1155-specific behaviour
  (e.g. the receiver callback, batch paths) behaves non-standardly on
  Atlantic. Nothing in the evidence suggests it would — but only the
  P2 live probe settles it.

---

## 5. Fallback architectures (comparison — no change made)

If P2 fails, the registry needs no change in any option (it only reads
`balanceOf`). Ranked by the evidence; all gas numbers are local
Foundry-EVM measurements (`probe/test/ProbeGas.t.sol`, cold first-write
paths, `gasleft()` deltas — RELATIVE comparison only, not Atlantic
pricing).

### 5.1 Gas (local, measured)

| Implementation | Deploy gas | Size | Mint | Transfer | Burn |
|---|---|---|---|---|---|
| **A. OZ ERC-1155 v5.7 (current)** — Cancun | 1,190,796 | 5,064 B | 52,899 | 58,545 | 31,130 |
| **D. Self-contained ERC-1155** — Cancun | 1,075,049 | 4,511 B | 50,336 | 62,109 | 31,370 |
| **D. Self-contained ERC-1155** — Paris | 1,097,799 | 4,625 B | 50,285 | 62,132 | 31,317 |
| **B. OZ ERC-721 v5.7** — Cancun | 1,034,740 | 4,142 B | 95,931 | 65,062 | 36,890 |
| **B. OZ ERC-721 v5.4** — Paris | 1,044,792 | 4,196 B | 95,947 | 65,080 | 36,905 |

Notes: ERC-721 mint costs ~81% more than ERC-1155 mint (new token-id
storage + mint logic per entitlement). Paris costs +1–2% on deployment
vs Cancun for the same logic (PUSH1 0x00 is 2 bytes vs PUSH0's 1).
Per-op costs are within ~0.1% between targets. These are probe-contract
numbers; GasPassNFT adds AccessControl/Pausable/ReentrancyGuard + the
restriction hook on top (production NFT deploy: 1,922,035 gas Cancun /
1,928,579 Paris — see the PUSH0 report §5.4). Size figures in this
table are on-chain code lengths *including* the 53-byte CBOR metadata
trailer; the §3 scan figures (5,011 B etc.) exclude it.

### 5.2 Comparison

| Dimension | A. OZ ERC-1155 (current) | B. ERC-721 entitlement | C. Registry-only entitlement | D. Self-contained ERC-1155 |
|---|---|---|---|---|
| **Security** | Highest assurance: audited OZ code, maintained line, hardening #6171 (operator-for-zero guard). | Same OZ assurance, but loses #6171 if kept on 5.7/Paris (needs 5.4). One token per entitlement = more storage writes, more attack surface in enumeration. | No token contract at all: entitlement is a registry mapping. Smallest on-chain surface; but ALL logic (expiry, soulbound, revocation) must be re-implemented in the registry, and the registry becomes the sole point of failure for entitlement state. | **Lowest assurance**: hand-rolled token logic (~250 lines, probe-grade, unaudited). Correct by inspection + local tests only. Would need a dedicated audit before production use. |
| **Expiry enforcement** | Per-token `tokenExpiry` in NFT; mint/transfer blocked when expired; registry re-checks at validation. | Same pattern, per-token-id expiry mapping in the NFT contract. Equivalent. | Expiry lives in the registry mapping directly — simplest enforcement point, but the registry must then own all entitlement lifecycle. | Same as A (would re-add the same mappings on top of the probe). |
| **Transfer behaviour** | Semi-fungible: balances per (user, id); partial transfers of an entitlement type; soulbound flag per token type; batch transfers. Transfer immediately cuts off the previous owner (registry reads current balance). | Non-fungible: one token id per entitlement grant; transfer moves the whole grant; no partial transfer; no batching of mixed types. Gifting = `transferFrom`. Soulbound = override transfer to revert. | No token exists to transfer. "Gifting" would need an explicit registry `transferEntitlement` admin/user function — a new privileged path, and the transfer semantics must be designed from scratch (including the double-spend/Invariant-V argument). | Same as A (batch + partial transfers supported). |
| **Gas cost** | Cheapest mint (52.9k); transfer 58.5k; deploy 1.19M. | Mint 95.9k (+81%); transfer 65.1k; deploy 1.03M. Per-entitlement mint cost dominates if many grants are issued. | No token deployment; entitlement grant = one registry SSTORE (~20–50k). Cheapest per-grant, but every entitlement read/write now goes through registry storage layout changes. | Mint 50.3k (cheapest); transfer 62.1k; deploy 1.08M. Essentially tied with A. |
| **Integration complexity** | Zero — already built, tested (16 NFT unit tests pass under both builds), SDK/dashboard ABIs generated. | Medium: new NFT contract (per-token-id design), registry unchanged (`balanceOf` per token id — but the registry currently reads `balanceOf(user, tokenId)` where tokenId is the *type*; with ERC-721 the registry would need a user→tokenId lookup, i.e. a **registry change**). SDK `entitlementToken` wiring changes; dashboard NFT views change. | High: registry gains entitlement state + lifecycle functions; the "token is never sufficient" invariant must be re-proven for a registry-owned entitlement; SDK/dashboard lose the token standard (no explorer visibility, no standard wallet display). | Medium: replace OZ base with the self-contained implementation, re-add AccessControl/Pausable/ReentrancyGuard + restriction hook + tests; re-audit. Registry unchanged. |
| **SDK compatibility** | Full — ABIs already generated and verified against artifacts. | Partial — NFT ABI changes (ERC-721 interface); registry `entitlementTokenId` semantics change (type → per-user token id). | Breaks — no token ABI at all; SDK entitlement reads become registry calls. | Full — same external ERC-1155 ABI (same interface id `0xd9b67a26`, same events), if the re-implementation is faithful. |
| **Paris viability** | Needs OZ ≤ 5.4.0 (loses #6171). | Needs OZ ≤ 5.4.0 (loses #6171). | Trivially Paris-viable (no token dependency; registry uses no OZ ERC code beyond AccessControl). | Paris-viable with zero dependencies. |
| **When to use** | **Default. Use unless P2 fails.** | If ERC-1155 specifically fails live but ERC-721 works (e.g. a quirk in the receiver callback or batch path) AND the registry rework is accepted. | Only if both token standards fail live, or if the project decides entitlements should never be tokenised (a product decision, not a compatibility fix). | If OZ ERC-1155 fails live AND the team wants to keep the ERC-1155 interface/ABI without downgrading OZ. Requires a dedicated audit first. |

### 5.3 Fallback recommendation

**Keep (A) OZ ERC-1155.** It is the only option that is already built,
tested, integrated, and SDK-compatible, and the live evidence now
supports its opcode requirements. If P2 fails:
1. First check *how* it failed — a PUSH0 failure implicates the whole
   build (fall back to Paris+OZ5.4, PUSH0 report §7.3), while an
   ERC-1155-specific failure (e.g. receiver callback) points at (B)
   or (D).
2. Prefer **(D) self-contained ERC-1155** over (B) if the ERC-1155
   interface must be preserved, but only after a dedicated audit of
   the re-implementation (the probe file is explicitly not
   production-grade).
3. Prefer **(B) ERC-721** if the team accepts the registry rework and
   per-grant mint cost in exchange for staying on audited OZ code.
4. **(C) registry-only** is a product decision, not a compatibility
   fallback — do not adopt it under time pressure from a failed probe.

---

## 6. Testnet deployment + mint/transfer/burn procedure (NOT executed)

Full step-by-step procedure with exact commands, expected outputs, pass
and fail criteria: **`probe/README.md` §"Procedure P2"**. Summary:
deploy Cancun `MinimalERC1155Probe`; mint 100 of id 1 to Alice (expect
`balanceOf` 100 + `TransferSingle`); transfer 40 Alice→Bob (expect
60/40); burn 40 from Bob (expect 0); `supportsInterface(0xd9b67a26)`
and `(0x01ffc9a7)` both true; batch mint `[1,2] → [10,20]` and
`balanceOfBatch` correct. Pass = all hold. Fail = deployment fails or
any step aborts with an invalid-opcode error. If P2 fails but P1
(PUSH0) passed, the failure is ERC-1155-specific — re-probe with
`MinimalERC721Probe.sol` or `SelfContainedERC1155.sol` (same command
shapes, in the same README) and decide by §5.3. Record addresses, tx
hashes, block numbers and exact `cast` outputs in §7 of this report.

## 7. Live-probe results (to be filled in by P2 execution)

| Item | Value |
|---|---|
| MinimalERC1155Probe address (Cancun build) | — not yet deployed |
| Deployment tx hash / block | — |
| Mint / transfer / burn tx hashes | — |
| `balanceOf` reads (100 → 60/40 → 0) | — |
| `supportsInterface` results | — |
| Batch mint / `balanceOfBatch` | — |
| Verdict after P2 | — |

## Appendix — exact commands run (this phase)

- `forge build` (repo root, Cancun) — success; GasPassNFT artifact:
  deployed 7,921 B, 160 PUSH0, 0 MCOPY.
- `forge build` (probe project, Cancun) — success; `forge test
  --match-contract ProbeGasTest -vv` — 3 passed (gas table §5.1).
- `forge build --evm-version paris` (probe project) — fails on OZ
  ERC-1155 (9× mcopy); OZ-free subset compiles, 0 PUSH0.
- Full production build + `forge test` in `/tmp/prod-paris/` (Paris +
  OZ v5.4.0) — 434 passed, 0 failed, 2 skipped; NFT unit tests 16/16
  in both builds.
- `forge test --match-path "tests/unit/GasPassNFT.t.sol" --gas-report`
  in both builds — NFT deploy 1,922,035 gas (Cancun) / 1,928,579 gas
  (Paris).
- Paris gas comparison for self-contained ERC-1155 + OZ ERC-721 in
  `/tmp/paris-probe2/` (OZ 5.4.0) — 2 passed (gas table §5.1).
- `grep` inventory of ERC-1155 usage: `contracts/GasPassNFT.sol`
  (full read), `contracts/GasPassRegistry.sol:5,103,187,461,528`
  (single `balanceOf` read), `contracts/GasPassPaymaster.sol` (no
  ERC-1155 use — only EntryPoint `balanceOf`).
- `git archive` OZ version matrix + `mcopy` counts per version/file
  (see PUSH0 report §5.3).
- `curl` JSON-RPC read-only calls (chain, EntryPoint/SenderCreator
  code scans) — see PUSH0 report §4.1.
- Web search for Pharos ERC-1155 support (2026-12-07) — no official
  docs page names ERC-1155.
