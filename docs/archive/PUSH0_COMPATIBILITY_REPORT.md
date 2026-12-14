# PUSH0 Compatibility Report — GasPass Phase 8.1 (Blocker B6)

**Date:** 2026-12-07 · **Author:** Sergeant 2 (Phase 8.1) · **Network:** Pharos
Atlantic Testnet only (chain ID 688689) · **Mode:** audit, remediation,
local testing, read-only RPC verification. No deployment, no transaction,
no private key, no mainnet operation.

**Toolchain:** Foundry 1.10.1, solc 0.8.24, optimizer on (200 runs).

---

## 1. Verdict: SUPPORTED (live read-only execution evidence)

**PUSH0 (0x5f, EIP-3855) executes on Atlantic, as proven by read-only
`eth_estimateGas` simulation against the public RPC**
(`https://atlantic.dplabs-internal.com`). The probe init code containing
PUSH0 is accepted and priced; the same endpoint rejects genuinely
unsupported opcodes (`INVALID` 0xfe, MCOPY 0x27) with distinct errors —
so the acceptance of PUSH0 is a real discrimination by the EVM, not a
blind pass-through. The full production contract set therefore has no
PUSH0 blocker **in simulation**.

**Residual caveat (stated plainly):** `eth_estimateGas` is a simulation,
not an on-chain execution. The final, decisive proof is a real deployment
+ call of `probe/Push0Probe.sol` on Atlantic (procedure P1 in
`probe/README.md` — written, NOT executed; blocked on B2/B3 wallet +
funding). Until P1 runs, B6 should be recorded as **supported-in-simulation,
pending live deployment confirmation** — not as unconditionally closed.

**No production change was applied.** `foundry.toml` still pins
`evm_version = "cancun"` and `lib/openzeppelin-contracts` still pins
v5.7.0. The Paris + OZ 5.4.0 alternative below is a **tested fallback**,
not an applied change (see §7 for the explicit recommendation).

---

## 2. What depends on PUSH0 (quantified from the actual artifacts)

A linear EVM disassembly walk (skip `PUSHn` data bytes; CBOR/IPFS
metadata trailer stripped before counting) over `out/<Contract>.sol/
<Contract>.json`, re-run for this report:

| Contract | Deployed size | PUSH0 (deployed) | First PUSH0 pc (deployed) | PUSH0 (creation) | MCOPY | TSTORE / TLOAD |
|---|---|---|---|---|---|---|
| GasPassPaymaster | 20,023 B (19,970 excl. metadata) | **454** | **0x0d** | 468 | 0 | 0 / 0 |
| GasPassRegistry | 16,375 B | **270** | 0x0c | 277 | 0 | 0 / 0 |
| GasPassNFT | 7,921 B | **160** | 0x0c | 186 | 0 | 0 / 0 |
| GasStreamController | 4,585 B | **82** | 0x0c | 91 | 0 | 0 / 0 |
| SelfDefendingController | 8,868 B | **199** | 0x0c | 209 | 0 | 0 / 0 |
| SponsorshipReservation | 7,642 B | **127** | 0x0c | 136 | 0 | 0 / 0 |
| TrustRegistry | 6,253 B | **158** | 0x0c | 165 | 0 | 0 / 0 |
| **Total** | | **1,450** | | **1,532** | **0** | **0 / 0** |

- The first PUSH0 in every deployed bytecode sits at pc **0x0c–0x0d** —
  inside the dispatcher prologue. Any call to any GasPass contract
  executes PUSH0 almost immediately, and every creation code contains
  PUSH0 from pc 0x0c/0x0d as well. If PUSH0 were unsupported, even
  contract creation would fail.
- MCOPY (0x27), TSTORE (0x5d) and TLOAD (0x5c) are **0 in executable
  code** in all 7 contracts. (The single `0x27`/`0x5c` bytes found by a
  naive byte search sit inside the metadata trailer, not in code.)
  The Cancun risk therefore narrows to PUSH0 only — as the Phase 8
  audit found, and re-confirmed here from a fresh `forge build`.
- All deployed sizes remain under the 24,576-byte EIP-170 limit
  (largest: paymaster 20,023 B).

---

## 3. The probe contract

`probe/Push0Probe.sol` (standalone, no imports, no owner, no funds):

- `zero()` returns literal `0`; `isZero(uint256)` compares against
  literal `0`; `zeroAddress()` returns `address(0)`; `magic()` returns
  `0x5055534830` (ASCII `"PUSH0"`); `storeZero()` stores `0` (PUSH0 +
  SSTORE path).
- **Cancun build** (production config): creation code 245 B of executable
  init code (298 B total init payload including the 53-byte CBOR/IPFS
  metadata trailer), **12 PUSH0** (first at pc **0x0c**); runtime 216 B,
  **9 PUSH0** (first at pc **0x0b**). Deployment itself is test #1 (creation code executes
  PUSH0 at pc 0x0c); calling `zero()` is test #2 (runtime execution).
- **Paris build** (control, same source): creation 257 B executable
  (310 B total init payload), runtime 225 B, **0 PUSH0** — the source is opcode-neutral; only the EVM
  target decides whether PUSH0 appears. This proves the probe
  discriminates by opcode, not by contract logic.
- `probe/MinimalERC1155Probe.sol` (Cancun) also carries PUSH0: creation
  130, runtime **115** — so the ERC-1155 probe doubles as a second,
  independent PUSH0 witness (see `ERC1155_COMPATIBILITY_REPORT.md`).

Builds verified: `forge build` (Cancun) succeeds; `forge build
--evm-version paris` succeeds for the OZ-free subset
(`Push0Probe` + `SelfContainedERC1155`, 0 PUSH0 each).

---

## 4. Live evidence (read-only RPC, 2026-12-07)

Endpoint: `https://atlantic.dplabs-internal.com`. All calls are
`eth_chainId` / `eth_blockNumber` / `eth_getCode` / `eth_call` /
`eth_estimateGas` — no transaction, no key, no state change.

### 4.1 Chain and deployed-code re-verification

| # | Call | Result |
|---|---|---|
| C1 | `eth_chainId` | `"0xa8231"` = **688689** ✅ |
| C2 | `eth_blockNumber` | `"0x208a90f"` = **33,978,127** ✅ (chain live) |
| C3 | `eth_getCode` EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | 16,035 B; PUSH0 **0**, MCOPY 0, TSTORE 0, TLOAD 0 — re-confirms the Phase 8 finding that the live EntryPoint's deployment proves nothing about PUSH0 |
| C4 | `eth_getCode` SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` | 451 B; PUSH0 **0**, MCOPY 0, TSTORE 0, TLOAD 0 |

### 4.2 Opcode micro-probes via `eth_estimateGas` (creation, `from` = zero address)

`eth_estimateGas` with no `to` executes the supplied init code in
simulation. The endpoint **does** execute: the negative control errors,
and a real SSTORE prices differently from a no-op (see below).

| # | Init code | Meaning | Result |
|---|---|---|---|
| B | `0xfe` | `INVALID` (negative control) | **Error `-32016`: `encounter instruction INVALID or SELFDESTRUCT(not supported now) or CALLCODE(invalid in AntChainBase)`** — proves the endpoint executes init code and surfaces unsupported opcodes as errors. Also reveals the EVM base is **AntChain** (`AntChainBase`), and that **SELFDESTRUCT and CALLCODE are disabled** on this chain. |
| C/F | `0x5f5ff3` | PUSH0 PUSH0 RETURN | **`0x10786` = 67,462 gas, no error** (repeatable — identical on re-run) |
| D | `0x60006000f3` | PUSH1 0 PUSH1 0 RETURN (Paris equivalent of C) | `0x10792` = 67,474 gas, no error. The PUSH0 version prices **cheaper** than its PUSH1 equivalent, exactly as expected if PUSH0 executes at its standard 2-gas cost. |
| G | `0x5f`×10 + `0xf3` | PUSH0 ×10 RETURN | `0x10836` = 67,638 gas, no error |
| H | `0x6000`×10 + `0xf3` | PUSH1 0 ×10 RETURN | `0x10873` = 67,699 gas, no error |
| I | `0x5f5f5f275f5ff3` | PUSH0×3 **MCOPY** … | **Error `-32017`: `An undefined instruction has been encountered.`** — MCOPY (0x27, Cancun EIP-5656) is **NOT supported**. Distinct error code from B, i.e. a different rejection path for an opcode absent from this EVM's table. |
| J | `0x5f5f5d5f5ff3` | PUSH0×2 **TSTORE** … | `0x1083f` = 67,711 gas, no error — TSTORE (0x5d) accepted |
| K | `0x5f5c5f5ff3` | PUSH0 **TLOAD** … | `0x1082a` = 67,690 gas, no error — TLOAD (0x5c) accepted |
| L | `0x5f5f555f5ff3` | PUSH0×2 **SSTORE** … | `0x1123f` = 70,175 gas — +2,713 over F, consistent with a real cold SSTORE executing (not a static scan) |
| Full | Push0Probe **Cancun** init (298 B incl. metadata) | real probe contract | **`0x21e65` = 138,085 gas, no error** |
| Full | Push0Probe **Paris** init (310 B incl. metadata) | control, 0 PUSH0 | `0x22734` = 141,364 gas, no error. The PUSH0 build estimates **3,279 gas cheaper** than the PUSH1 build — again consistent with PUSH0 executing. |

**Opcode map established live (read-only simulation):**

| Opcode | Status on Atlantic |
|---|---|
| PUSH0 (0x5f, Shanghai EIP-3855) | **SUPPORTED** |
| MCOPY (0x27, Cancun EIP-5656) | **UNSUPPORTED** (`-32017` undefined instruction) |
| TSTORE (0x5d) / TLOAD (0x5c, Cancun EIP-1153) | Accepted in simulation (priced, no error) |
| INVALID (0xfe) | Rejected (`-32016`) |
| SELFDESTRUCT | Disabled ("not supported now", per `-32016` message) |
| CALLCODE | Invalid ("invalid in AntChainBase", per `-32016` message) |

**Interpretation.** Atlantic's EVM is **not a stock Ethereum hardfork**:
it has PUSH0 and transient-storage opcodes but **no MCOPY**, and it
disables SELFDESTRUCT/CALLCODE. It behaves like a custom (AntChain-based)
EVM with a mixed opcode set, roughly Shanghai-plus-transient-storage.
Consequences:
- The current Cancun build is safe **as compiled**: it contains no MCOPY
  in executable code (verified §2), so the one Cancun opcode Atlantic
  lacks cannot be hit by GasPass contracts.
- Any FUTURE code that emits MCOPY at runtime (e.g. calling OZ
  `Arrays.slice`/`splice`, or any dependency that uses MCOPY in a live
  path) **would fail on Atlantic**. The optimizer currently drops those
  functions because nothing calls them; a future dependency change must
  be re-scanned with the §2 method before deployment.
- The project uses no SELFDESTRUCT/CALLCODE (verify by grep before any
  future deploy; neither appears in `contracts/` today).

### 4.3 What did NOT work as a probe (reported honestly)

- `eth_call` with no `to` (creation) returns `"0x"` for BOTH the Cancun
  and the Paris init code. This endpoint does not execute creation code
  via `eth_call` (or returns empty regardless), so the `eth_call`
  creation probe is **inconclusive** and was not used as evidence.
  The `eth_estimateGas` probes in §4.2 are the evidence, because the
  B/I negative controls prove that path executes and discriminates.
- No official Pharos documentation states the EVM version / hardfork:
  web search 2026-12-07 (`Pharos Atlantic testnet EVM version Shanghai
  Cancun PUSH0 AntChain`) found no docs page naming it. Corroboration
  only: Pharos was founded by former AntChain/Alibaba blockchain
  leaders (multiple sources), consistent with the `AntChainBase`
  string in the live RPC error. **Documentation evidence: none.
  Live execution evidence: §4.2.**

### 4.4 `eth_estimateGas` pricing is not the standard model (open item)

Minimal-probe estimates fit the standard geth intrinsic-gas model
times a consistent **~1.272×** uplift (F: 67,462/53,048 = 1.2717;
D: 1.2718; G: 1.2720; H: 1.2722). Full-contract estimates run higher
than that simplified model (~1.37×, with init-execution and metadata
accounting not fully resolved). Do NOT use `eth_estimateGas` absolute
values as exact deployment-cost predictions; use them as
opcode-validity signals and order-of-magnitude estimates. Real
deployment costs will be measured by the P1 live probe. (The docs
claim opcode pricing is "fully aligned with the Ethereum EVM gas
table" — the ~27% uplift is more likely an estimator margin than a
different schedule, but that is unproven either way.)

---

## 5. Alternative compilation strategies (all verified empirically)

### 5.1 Paris target (with current OZ 5.7.0) — FAILS

`forge build --evm-version paris` (production contracts, `--out` to
`/tmp`, repo `out/` untouched):

```
Error: Compiler run failed:
Error (4619): Function "mcopy" not found.   (×9)
```

All 9 errors are in **`lib/openzeppelin-contracts/contracts/utils/
Arrays.sol`**, lines **410, 440, 470, 500, 548, 582, 630, 664, 712** —
the Yul `mcopy(...)` calls inside `slice`/`splice`. Pulled in by
`contracts/token/ERC1155/ERC1155.sol:11`
(`import {Arrays} from "../../utils/Arrays.sol"`) + `using Arrays for
uint256[]/address[]`. solc 0.8.24 refuses to compile the file at all
under Paris, even though the `slice` functions are later dropped by
the optimizer. **Dependency responsible: OZ v5.7.0 `Arrays.sol`.**

### 5.2 Shanghai target (with current OZ 5.7.0) — FAILS

Same 9× `Error (4619): Function "mcopy" not found` — MCOPY is
Cancun-only (EIP-5656), so Shanghai cannot compile OZ 5.7.0 ERC-1155
either. Shanghai would still emit PUSH0, so it solves nothing even if
it compiled. **Shanghai is not a viable target for the OZ path.**

### 5.3 Compatible OpenZeppelin version (dependency-level fix)

`mcopy` in `Arrays.sol` by OZ version (from the locally fetched tags,
`git archive` extracts — repo submodule untouched):

| OZ version | `mcopy` in `Arrays.sol` | `mcopy` in `Bytes.sol` | Paris-compilable? |
|---|---|---|---|
| v5.0.2 – v5.4.0 | **0** | 1 (v5.2.0+; in `Bytes.slice`, unreachable from the production import graph) | **Yes** (verified §5.4) |
| v5.5.0 | 6 | 3 | No |
| v5.6.0 | 9 | 4 | No |
| v5.7.0 (current) | 9 | 4 (+`Memory.sol`, `Clones.sol`, `SignatureChecker.sol`, `Accumulators.sol`, `RLP.sol` also use `mcopy`) | No |

`Arrays.slice`/`splice` were introduced in **v5.5.0** (CHANGELOG #5983 /
#5965); that is the exact version boundary. **OZ ≤ v5.4.0 is the newest
Paris-compatible line.**

### 5.4 Paris + OZ v5.4.0 — full production build SUCCEEDS (verified)

Scratch build in `/tmp/prod-paris/` (copies of `contracts/`,
`tests/`, `scripts/`; `evm_version = "paris"`; remapping to extracted
OZ v5.4.0; repo untouched):

- **Compiles clean** (`Compiler run successful with warnings` — lint
  warnings only, same classes as the Cancun build).
- **Bytecode: 0 PUSH0, 0 MCOPY, 0 TSTORE, 0 TLOAD in all 7 contracts**
  (deployed and creation), by the §2 scan method.
- **Full test suite: 434 passed, 0 failed, 2 skipped (436 total)** in
  218.6 s — **identical** to the baseline Cancun + OZ 5.7.0 run
  (434 passed, 0 failed, 2 skipped in 168.8 s, run the same day).
  No test was changed, skipped, or weakened for the Paris build.
- **ABI: byte-identical for all 7 contracts** (function/event/error
  signatures compared entry-by-entry: paymaster 100, registry 70, NFT
  65, stream 39, defender 80, reservation 51, trust 36 entries —
  0 differences). The SDK and dashboard generated ABIs are unaffected
  by a switch.
- **Sizes (deployed, excl. metadata) and deployment gas** (local
  Foundry EVM, `forge test --gas-report`, same harness both sides):

| Contract | Cancun+OZ5.7 size | Paris+OZ5.4 size | Δ | Cancun deploy gas | Paris deploy gas | Δ |
|---|---|---|---|---|---|---|
| GasPassPaymaster | 19,970 B | 20,308 B | +338 (+1.7%) | 4,528,799 | 4,594,841 | +66,042 (+1.46%) |
| GasPassRegistry | 16,322 B | 16,592 B | +270 (+1.7%) | 3,621,615 | 3,675,042 | +53,427 (+1.47%) |
| GasPassNFT | 7,868 B | 7,911 B | +43 (+0.5%) | 1,922,035 | 1,928,579 | +6,544 (+0.34%) |
| GasStreamController | 4,532 B | 4,519 B | −13 | — | — | — |
| SelfDefendingController | 8,815 B | 8,813 B | −2 | — | — | — |
| SponsorshipReservation | 7,589 B | 7,717 B | +128 | — | — | — |
| TrustRegistry | 6,200 B | 6,358 B | +158 | — | — | — |

  All Paris sizes remain well under the 24,576-byte EIP-170 limit.
  (Paymaster Cancun deploy gas 4,528,799 reproduces the figure in the
  task brief; GAS_REPORT.md §7's 4,252,480 was measured on older code.)

### 5.5 What downgrading OZ 5.7.0 → 5.4.0 loses (CHANGELOG review)

- **#6171 (v5.6.0) — real, minor hardening lost:** ERC-721/ERC-1155
  "prevent setting an operator for `address(0)`" (an `address(0)`
  operator allowance could obfuscate mint permission in ERC-721).
  GasPass does not rely on approvals for authorization (the registry
  re-checks balances; possession alone never authorizes), so the
  practical exposure is low — but it is a genuine security delta and
  must be weighed, not waved away.
- **#6170 (v5.6.0) — no impact:** single-item batch transfers now call
  `onERC1155BatchReceived` instead of `onERC1155Received`. GasPassNFT
  exposes no batch API and the registry never receives tokens.
- **#6133 (v5.6.0) `_checkAuthorized`** — internal refactor, no
  behavior change for our use. **#6324 (v5.7.0)** Arrays recursion
  fix — irrelevant, 5.4.0 `Arrays` has no `slice`. **#6435**
  (`ERC1155Burnable`) — not used. Bridge contracts, `AccessManager`
  — not used.
- OZ 5.5.0 also raised the minimum pragma to 0.8.24 for ERC-1155 etc.
  (irrelevant — we already use 0.8.24).
- Net: the downgrade costs one minor hardening (#6171) and freezes
  the project on an older OZ line (future OZ security fixes would need
  manual assessment). It gains zero PUSH0/MCOPY exposure.

---

## 6. Testnet deployment + execution procedure (NOT executed)

Full step-by-step procedure with exact commands, expected outputs, pass
and fail criteria, and the Paris-build control: **`probe/README.md`
§"Procedure P1"**. Summary: deploy the Cancun `Push0Probe` with a
throwaway testnet key; call `zero()` (expect `0`), `isZero(0)` (expect
`true`), `zeroAddress()` (expect `0x000…`), `magic()` (expect
`0x5055534830`); send `storeZero()` and read `stored()` (expect `0`).
Pass = all hold. Fail = any step aborts with an invalid-opcode error
(a plain Solidity revert with a reason is NOT a PUSH0 failure). If P1
fails, deploy the Paris build as a control to isolate the failure to
PUSH0 specifically. Record addresses, tx hashes, block numbers and
exact `cast` outputs in §8 of this report.

---

## 7. Recommendation (RECOMMENDATION — not an applied change)

**No production file was changed in this phase.** `foundry.toml`
(`evm_version = "cancun"`, solc 0.8.24), `foundry.lock` (OZ v5.7.0),
`lib/openzeppelin-contracts`, and all of `contracts/` are untouched.
What follows is a recommendation for the coordinator, explicitly NOT
an applied change:

1. **Keep Cancun + OZ v5.7.0 as the deployment candidate.** The live
   simulation evidence (§4.2) now supports PUSH0, the compiled
   artifacts contain no other unsupported opcode (§2), and staying on
   the newest OZ keeps hardening #6171 and the maintained line.
2. **Run live probe P1 first** (cheap, decisive, ~0.001 PHRS at 1 gwei
   by the §4.2 estimate). If P1 passes, B6 is closed with on-chain
   proof and no config change is ever needed.
3. **If P1 fails, switch to the tested fallback: Paris + OZ v5.4.0.**
   The switch is minimal and fully proven: `evm_version = "paris"` in
   `foundry.toml` + submodule pin to OZ v5.4.0 (update `foundry.lock`
   and the staged submodule pointer). No contract source changes are
   needed — the entire production set compiles as-is, the full suite
   passes identically (434/0/2), the ABI is identical, and the size /
   gas cost is +0.3–1.5% on deployment. The known cost is losing OZ
   hardening #6171; mitigate by noting it in `SECURITY_REMEDIATION.md`
   and re-checking it if the project later returns to a newer OZ.
4. **Do NOT switch pre-emptively.** Switching now would trade a
   verified-latest dependency for an older one to insure against a
   risk the live evidence has already substantially retired, while
   adding a downgrade the project would have to carry (and eventually
   reverse) for no measured benefit.
5. **Guardrail for the future:** any new dependency or code path that
   introduces MCOPY (or SELFDESTRUCT/CALLCODE) into executable
   bytecode must be re-scanned with the §2 method before deployment —
   Atlantic lacks MCOPY and disables the other two.

## 8. Live-probe results (to be filled in by P1 execution)

| Item | Value |
|---|---|
| Push0Probe address (Cancun build) | — not yet deployed |
| Deployment tx hash / block | — |
| `zero()` / `isZero(0)` / `magic()` outputs | — |
| `storeZero()` tx hash / `stored()` | — |
| Verdict after P1 | — |

## Appendix — exact commands run (this phase)

- `forge build` (repo root, Cancun) — success, warnings only.
- `forge build --evm-version paris --out /tmp/paris-prod-out
  --cache-path /tmp/paris-prod-cache` (repo root) — 9× Error (4619).
- `forge build --evm-version shanghai --out /tmp/shanghai-out
  --cache-path /tmp/shanghai-cache` (probe project) — same 9× Error (4619).
- `forge build` (probe project, Cancun / Paris / Shanghai variants) —
  Cancun success; Paris success for OZ-free subset; Shanghai fails on OZ.
- Full production build + `forge test` in `/tmp/prod-paris/` (Paris +
  OZ v5.4.0) — 434 passed, 0 failed, 2 skipped.
- `forge test` (repo root baseline, Cancun + OZ 5.7.0) — 434 passed,
  0 failed, 2 skipped.
- `forge test --match-path "tests/unit/GasPassNFT.t.sol" --gas-report`
  in both builds — deployment gas/size table (§5.4).
- `git archive v5.0.2/v5.1.0/v5.2.0/v5.3.0/v5.4.0/v5.5.0/v5.6.0` from
  `lib/openzeppelin-contracts` into `/tmp/oz-matrix/` (read-only
  extracts; submodule untouched) + `mcopy` counts per version.
- `curl` JSON-RPC to `https://atlantic.dplabs-internal.com`:
  `eth_chainId`, `eth_blockNumber`, `eth_getCode` (EntryPoint,
  SenderCreator), `eth_call` (creation, inconclusive §4.3),
  `eth_estimateGas` (probes B–L, §4.2).
- Python linear EVM disassembly scans (metadata trailer stripped)
  over `out/`, `probe/out/`, `/tmp/prod-paris/out/`,
  `/tmp/paris-probe*/out/`, and live `eth_getCode` results.
- Web search: `Pharos Atlantic testnet EVM version Shanghai Cancun
  PUSH0 AntChain` (2026-12-07) — no official EVM-version statement.
