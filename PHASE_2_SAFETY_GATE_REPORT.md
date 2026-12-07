# Phase 2 — Safety-Gate Tests + Blocker Investigation (Sergeant 3)

**Date:** 2026-12-07 · **Scope:** LOCAL only. No deployment, no transactions, no private keys.
**Toolchain:** Foundry 1.10.1, Solidity 0.8.24, optimizer on (200 runs).

---

## PART A — Safety-gate tests (Phase 1)

### A.1 What was built, and the reconciliation with Sergeant 2

**Sergeant 2's gate was not present when this task started** — `scripts/` was
empty, and no gate spec exists anywhere in the repo beyond the task brief. So,
per the task instruction ("if it is not yet written, write your tests against
the gate's specified interface … and adapt them to the actual implementation
once it lands"), a **reference gate was written to the specified interface**
so the tests could run against a real implementation instead of a mock:

- `scripts/NetworkSafetyGate.s.sol` — `NetworkSafetyGate` library
  (`decide()` pure decision logic + `verifyLive()` live check) and
  `NetworkSafetyGateScript` (`forge script` entry point, sends no transaction).
  Interface exactly as specified: chain-id constant **688689**, EntryPoint
  `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, fail-closed on RPC uncertainty.
  Two additions beyond the minimum spec, both documented in the file:
  (a) the gate also pins the EntryPoint's **codehash** (measured live, see A.2),
  so wrong code at the right address is also rejected;
  (b) the deploy script requires `GASPASS_ENTRYPOINT` + `GASPASS_ADMIN` env
  vars (missing/zero ⇒ `MissingConfig`).

**Reconciliation (2026-12-07, during this task): Sergeant 2 landed and
extended this file in place** — live RPC multi-read identity
(`decideChainIdentity`: eth_chainId + net_version + fork chain id, mainnet
rejected explicitly), the SenderCreator marker (`decideMarker`), the paymaster
binding check (`decidePaymasterBinding`), the `NetworkSafetyGateLive` script
base with `runFullGate()`, and a `Deploy.s.sol` skeleton (gate first, then a
deliberate revert — deploys nothing). There is now **one gate, in one file**;
the original `decide()` / `verifyLive()` interface and its 19 tests are
untouched, and Sergeant 2's additions are covered by their own 20 tests
(`tests/security/NetworkSafetyGateRpc.t.sol`). Sergeant 3 independently
re-verified Sergeant 2's two live measurements: the SenderCreator codehash
(`0x283c9d…a7689`, 451 bytes — re-measured via live `eth_getCode` + `cast
keccak`, exact match) and the public RPC's block-hash-object rejection (see
A.7). `scripts/README.md` documents the merged gate.

### A.2 Values pinned by the gate (all measured live, 2026-12-07)

Read-only probes against `https://atlantic.dplabs-internal.com`:

| Check | Result |
|---|---|
| `eth_chainId` | `0xa8231` = **688689** (settles the 688688 docs-typo discrepancy) |
| `eth_getCode` (EntryPoint) | 16,035 bytes runtime code |
| keccak256 of that code | `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58` |
| `eth_maxPriorityFeePerGas` | `0x0` |
| Latest block gas limit | `0x3b9aca00` = **1,000,000,000**; base fee 1 gwei |
| `debug_traceCall` | error `-32012` "not available on this public endpoint" (unchanged) |

### A.3 Test files

- `tests/security/NetworkSafetyGate.t.sol` — 19 tests (17 scenario tests + 2 fuzz).
- `tests/security/GateHarness.sol` — test-only external wrapper with **no
  decision logic of its own**; it exists only because `vm.expectRevert` cannot
  observe reverts from inlined internal library calls (call-depth rule).
  Same pattern as the project's `GasPassHarness` pranked-EntryPoint calls.
- `tests/fixtures/entrypoint-v07-runtime.hex` — the REAL canonical EntryPoint
  v0.7.0 runtime bytecode, fetched live via `eth_getCode` (2026-12-07). The
  tests etch it at the canonical address; `setUp` asserts its keccak equals
  the gate's pinned codehash, so a stale/wrong fixture fails loudly.
- `foundry.toml` — one addition: `fs_permissions = [{ access = "read",
  path = "./tests/fixtures" }]` (read-only, scoped to the fixture directory;
  no write access granted). This is a test-harness permission, not a
  weakening of any test or check.

### A.4 The 6 required scenarios — all PASS

| # | Scenario | Forge test(s) | Result |
|---|---|---|---|
| 1 | Correct Atlantic config accepted | `test_acceptsCorrectAtlanticConfig_decide`, `test_acceptsCorrectAtlanticConfig_verifyLive` | **PASS** |
| 2 | Mainnet (chain ID 1) rejected | `test_rejectsMainnet_decide`, `test_rejectsMainnet_verifyLive` (+ Pharos Pacific Mainnet 1672, `test_rejectsPharosPacificMainnet`) | **PASS** — reverts `WrongChainId(1, 688689)` / `(1672, 688689)` |
| 3 | Unknown chain ID rejected | `test_rejectsUnknownChainId_decide`, `test_rejectsUnknownChainId_verifyLive`, fuzz `testFuzz_rejectsAnyNonAtlanticChainId` | **PASS** — incl. the docs-typo chain id **688688** (`test_rejectsDocsTypoChainId688688`) |
| 4 | RPC failure prevents deployment | `test_rpcFailurePreventsDeployment`, `test_rpcFailureCheckedBeforeChainId` (+ e2e E4, dead RPC) | **PASS** — reverts `RpcUnreachable`; checked before chain id |
| 5 | Incorrect EntryPoint prevents deployment | `test_wrongEntryPointAddressPreventsDeployment` (SenderCreator), `test_zeroEntryPointAddressPreventsDeployment`, `test_entryPointWithNoCodePreventsDeployment`, `test_entryPointWithWrongCodePreventsDeployment`, fuzz `testFuzz_rejectsAnyWrongEntryPoint` | **PASS** — `WrongEntryPoint` / `EntryPointHasNoCode` / `EntryPointCodeMismatch` |
| 6 | Missing config prevents deployment | `test_missingConfigPreventsDeployment`, `test_missingConfigCheckedBeforeChainId` (+ e2e E5, no env vars) | **PASS** — reverts `MissingConfig`; checked before chain id |

Full gate suite: **`forge test --match-contract NetworkSafetyGateTest` → 19 passed,
0 failed** (fuzz tests at default 256 runs each).

### A.5 End-to-end runs — real `forge script` against local anvil chains

Script: `/tmp/gate-e2e.sh` (reproducible; anvil with controlled chain id,
`anvil_setCode` to etch the real EntryPoint bytecode, then the actual gate
script). **8/8 PASS:**

| Run | Setup | Result |
|---|---|---|
| E1 | anvil chain 688689 + EntryPoint code etched + env set | exit 0, "Network safety gate: PASS" |
| E2 | anvil chain **1** | exit 1, `WrongChainId` |
| E3 | anvil chain **12345** | exit 1, `WrongChainId` |
| E4 | dead RPC `http://127.0.0.1:9` | exit 1 (fail-closed; forge script cannot start) |
| E5 | chain 688689, **no env vars** | exit 1, `MissingConfig` |
| E6 | chain 688689, `GASPASS_ENTRYPOINT` = SenderCreator | exit 1, `WrongEntryPoint` |
| E7 | chain 688689, **no code** at EntryPoint address | exit 1, `EntryPointHasNoCode` |
| E8 | anvil chain **688688** (docs typo) | exit 1, `WrongChainId` |

### A.6 Full-suite regression — NO regression

| Command | Result |
|---|---|
| `forge test` (before Sergeant 2's merge) | **416 passed, 0 failed, 0 skipped, 22 suites** (was 397 + 19 new gate tests) |
| `forge test --fuzz-runs 1000` (before merge) | **416 passed, 0 failed, 0 skipped, 22 suites** |
| `forge test` (after merge, final) | **434 passed, 0 failed, 2 skipped, 23 suites** (436 total; the 2 skipped are the live gate tests, which run only with `GASPASS_LIVE_GATE_TEST=1`) |
| `forge test --fuzz-runs 1000` (after merge, final) | **434 passed, 0 failed, 2 skipped, 23 suites** |
| `GASPASS_LIVE_GATE_TEST=1 forge test --match-contract NetworkSafetyGateRpcTest` | **20 passed, 0 failed, 0 skipped** — incl. the full live gate passing against the real Atlantic RPC and the live paymaster-without-code rejection |
| `forge build` | clean (lint advisories only, pre-existing) |

No existing test was modified, deleted, skipped, or loosened. Invariants 9/9,
Attack Arena 10/10, adversarial 17/17 are included in the 434.

### A.7 New environment finding (verified by Sergeant 2, independently re-proven here)

**`forge script` cannot run at all against the public Atlantic RPC** — the
node rejects block-identifier *objects* with `PARAM_VERIFY_ERROR: failed to
parse block hash or number` (re-proven live with raw curl:
`eth_getTransactionCount` with `{"blockHash": "0x…"}` fails; the same call
with `"latest"` returns `0x0`). Foundry's fork setup queries the sender nonce
with a block-hash object, so even an empty script fails before `run()`
executes. The gate's own live checks are unaffected (they use only `"latest"`
string tags via `vm.rpc`, proven by the live tests in A.6). **Consequence:**
the full `forge script` end-to-end proof is the `forge test` live gate (A.6)
plus the local-anvil runs (A.5) — a live `forge script` run needs an alternate
Atlantic RPC endpoint that accepts block-hash objects (e.g. an Alchemy / ZAN /
Nirvana account; the official docs list only provider names, no public URLs,
so this needs an account key from the user; no URL was invented). `net_version`
was also verified live: `"688689"`.

---

## PART B — Phase 2 blocker investigation (no wallet, no funding)

### B.1 The "willPay" sponsorship mechanism — STILL DOES NOT EXIST

Re-checked 2026-12-07. **"willPay" does not exist in any official Pharos source,
and there is still no documented Pharos sponsorship interface, contract, or RPC
method under any name.** Sources checked:

- Official docs index `https://docs.pharos.xyz/llms.txt` (re-crawled 2026-12-07
  10:47 UTC, 220 lines): **0 matches** for `sponsor`, **0 matches** for
  `paymaster`, no page on sponsored transactions, gas sponsorship, paymasters,
  account abstraction, bundlers, or `willPay`.
- Web searches `"willPay" Pharos`, `"willPay" OR "will-pay" gas sponsorship`:
  zero Pharos-related hits for "willPay" (same as Phase 1).
- Official JSON-RPC methods page: no sponsorship method (per Phase 1; unchanged).
- Canonical Contracts page (re-read 2026-12-07 10:45 UTC): no paymaster listed.

**What is new since Phase 1:** a wave of near-identical press/syndicated pieces
(Dec 2026, e.g. EIN Presswire / NewsBee / WCIA, "Gas Substitution Explained")
now describes Pharos's **"Gas Substitution" / "Native Gas Sponsorship"** as a
protocol-level feature in **testnet validation**, with **mainnet rollout H1 2027**
(CoinMarketCal event "Native Gas Sponsorship", target ~30 Jun 2027; same press
says "Gas Sponsorship & DeltaTrie" Q2 2027). The articles state plainly that
today's mainnet sponsorship is **"application-layer gas sponsorship through
ERC-4337 Paymaster"** and that fully autonomous gas-free operation is "not yet
a mainnet feature". **None of these pieces gives a transaction format, contract
address, RPC method, or SDK call** — they are roadmap/press material, not
technical documentation. The conclusion from Phase 1 stands unchanged:
sponsorship on Pharos is a native protocol feature **in testnet validation with
no published interface**; "willPay" remains project-internal terminology, and
the ERC-4337 paymaster path is still the only implementable sponsorship route.

### B.2 EntryPoint compatibility — v0.7.0 confirmed as the right target

- Canonical Contracts page re-read 2026-12-07: Atlantic lists **EntryPoint
  v0.7.0** at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` and **SenderCreator
  v0.7.0** at `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`. No Pharos-specific
  EntryPoint exists, and no Pharos-specific paymaster requirement is documented
  anywhere in the docs.
- Live `eth_getCode` (16,035 bytes) + codehash pinned by the gate (A.2) confirm
  the address actually carries the canonical v0.7.0 code on Atlantic.
- Note: Pacific Mainnet additionally lists EntryPoint **v0.6** at
  `0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789` — **Atlantic does not**. The
  project must target v0.7 only (the Rundler config already disables v0.6).
- Caveat: `eth_getLogs` for `UserOperationEvent` from the EntryPoint over the
  last 999 blocks returned **0 logs** (latest block 34,120,925 at time of probe).
  The EntryPoint is deployed but appears idle in the recent window — there is
  still **no live EntryPoint round-trip** (blocker 8 unchanged).

### B.3 Bundler availability — STILL NO public bundler for Pharos Atlantic

Re-checked 2026-12-07:

| Source | Result |
|---|---|
| Pimlico full docs (`docs.pimlico.io/llms-full.txt`, 81,060 lines, re-crawled 2026-12-07 10:55 UTC) | **0 hits** for "Pharos" (and therefore none for 688689). Hosted bundler/paymaster still does not cover Pharos. |
| Alchemy hosted Bundler API chain list (SoftwareOne marketplace listing) | Ethereum, Optimism, Arbitrum, Polygon, Base, Zora, Frax, Polynomial, Shape — **Pharos still not listed**. Alchemy's 2026-11-19 changelog announces gas sponsorship for **Elysium**, not Pharos; its Pharos Atlantic note is only a node-version bump (`pharos_community_v0.18.1`). |
| Stackup / Etherspot Skandha published chain lists | ~20 chains each; **Pharos in neither** (unchanged). |
| Web search `"eth_sendUserOperation" Pharos`, `Pharos Atlantic ERC-4337 bundler public endpoint` | No public endpoint, no announcement, no community URL. |

**Debug-API endpoint (the bundler's hard requirement) — read-only probe:**
- Public RPC: `debug_traceCall` still returns **-32012** "not available on this
  public endpoint" (re-proven live, 2026-12-07). Unchanged.
- Alchemy's Pharos RPC advertises "Full API coverage including WebSockets, RPC
  APIs, and **Debug API**" (blog, 2026-03-11, re-read 2026-12-07 — claim still
  published). **But it is unverifiable without credentials from here:** a
  no-key probe to `https://pharos-atlantic.g.alchemy.com/v2/demo` returns
  **HTTP 429** (no API key ⇒ no access). Whether `debug_traceCall` actually
  answers on a keyed Alchemy Pharos endpoint is **UNVERIFIED** — it needs an
  Alchemy API key (user-provided) to test. Same applies to ZAN / Nirvana
  (docs-listed, debug availability unverified).
- Consequence unchanged: the project must self-host Rundler/Alto, and the
  bundler's `NODE_HTTP` must be a Debug-API endpoint, not the public RPC.

### B.4 PUSH0 / EVM opcode compatibility — CANNOT be verified without deploying

Measured from the local build (`cast disassemble` on `out/*.json` artifacts,
Foundry 1.10.1, solc 0.8.24, evm_version Cancun, optimizer 200 runs):

| Contract | PUSH0 opcodes | MCOPY opcodes |
|---|---|---|
| GasPassPaymaster | 454 | 0 |
| GasPassRegistry | 270 | 0 |
| GasPassNFT | 160 | 0 |
| SelfDefendingController | 199 | 0 |
| SponsorshipReservation | 127 | 0 |
| TrustRegistry | 158 | 0 |
| GasStreamController | 82 | 0 |
| **Total** | **1,450** | **0** |

- Every deployable contract contains PUSH0 (Shanghai+ opcode). MCOPY is 0
  everywhere, confirming the `foundry.toml` note that the optimizer drops OZ's
  unused `Arrays` slice functions.
- **No indirect proof is available:** the live EntryPoint v0.7.0 bytecode was
  disassembled too — it contains **0 PUSH0 opcodes** (compiled against an older
  EVM target), so the fact that the EntryPoint is deployed on Atlantic proves
  nothing about PUSH0 execution. The docs still state no EVM version/hardfork.
- **What a deployment would need to prove (exact):** (1) deploy a minimal
  contract whose creation code contains a PUSH0 opcode and call a function
  that executes it, on Atlantic, and confirm success; (2) deploy the real
  `GasPassNFT` (ERC-1155) and run mint → transfer → burn — this simultaneously
  proves PUSH0, ERC-1155, and the Cancun-targeted build on Atlantic. Both
  need a funded testnet deployer (blockers 2–3). There is no read-only way to
  prove it: `eth_call` cannot execute code that is not already deployed, and
  no deployed Atlantic contract was found whose execution exercises PUSH0.

### B.5 Deployment size and gas requirements — measured from the local build

`forge build --sizes` + `forge test --gas-report` (current code; local Foundry
EVM only — **not** live-network figures; Pharos gas pricing is unverified, and
Pharos charges by `gas_limit`, not gas used):

| Contract | Runtime size | Initcode size | EIP-170 margin | Deployment gas (harness) |
|---|---|---|---|---|
| GasPassPaymaster | 20,023 B | 20,876 B | 4,553 B | **4,528,799** |
| GasPassRegistry | 16,375 B | 16,597 B | 8,201 B | **3,621,615** |
| GasPassNFT | 7,921 B | 8,950 B | 16,655 B | **1,922,047** |
| SelfDefendingController | 8,868 B | 9,280 B | 15,708 B | **2,046,193** |
| SponsorshipReservation | 7,642 B | 8,151 B | 16,934 B | **1,805,648** |
| TrustRegistry | 6,253 B | 6,467 B | 18,323 B | **1,432,974** |
| GasStreamController | 4,585 B | 5,077 B | 19,991 B | **1,144,632** |
| **Total (7 deployable)** | **73,667 B** | — | — | **16,501,908** |

- All 7 are under the 24,576-byte EIP-170 limit; the paymaster is the tightest
  (4,553 B margin). "Deployment gas" is the harness deployment (constructor
  args included); live deployment gas will differ slightly with real args.
- `SponsorshipPolicy` is a **library** (no standalone deployment);
  `IEntryPointV07` / `ISponsorshipAdapter` are **interfaces** (no bytecode).
  That accounts for all 10 contract files.
- **Delta vs `docs/GAS_REPORT.md`:** the paymaster measured **4,528,799** gas
  here vs **4,252,480** in the Phase 7 report (+276,319, +6.5%), and runtime
  20,023 B vs 19,822 B (+201 B) — consistent with the Phase 7.2 `_checkSpending`
  Check 9 fix and reservation wiring adding code. TrustRegistry is unchanged
  (1,432,974 / 6,467 B, exact match). The gas report's paymaster deployment
  figure should be updated to the new measurement.
- Budget check (local gas amounts only): all 7 deployments ≈ **16.5M gas**;
  at the live-measured base fee of 1 gwei that is ≈ **0.0165 PHRS**, and the
  live block gas limit is 1,000,000,000 — deployment fits easily in a block
  **if** the gas model allows it. The per-UserOp worst case from GAS_REPORT.md
  §6 still stands: 1,020,000 gas (0.00102 PHRS at 1 gwei) per default op.
  Live gas *prices* and bundler acceptance remain unverified.

---

## Updated blocker status (changes vs PHASE_7_2_REMEDIATION_REPORT §12)

| # | Blocker | Status after this task |
|---|---|---|
| 1 | Official competition link/source | **BLOCKED** — unchanged |
| 2 | Testnet deployer wallet | **BLOCKED** — unchanged |
| 3 | Testnet PHRS funding | **BLOCKED** — unchanged |
| 4 | Bundler (no public endpoint) | **BLOCKED** — unchanged; re-verified none exists (B.3) |
| 5 | `debug_traceCall` unavailable on public RPC | **BLOCKED** — unchanged; re-proven -32012 live. Alchemy Debug API claim still published but **unverifiable without a key** (no-key probe → HTTP 429) |
| 6 | PUSH0 on Atlantic unverified | **BLOCKED** — unchanged; now quantified (1,450 PUSH0 opcodes across 7 contracts; live EntryPoint has 0, so no indirect proof). Exact proof steps defined (B.4) |
| 7 | ERC-1155 unproven live | **BLOCKED** — unchanged; proof folded into the B.4 deployment test |
| 8 | No live EntryPoint round-trip | **BLOCKED** — unchanged; EntryPoint idle in last 999 blocks (0 `UserOperationEvent` logs) |
| 9 | ERC-7562 simulation vs registry reads unproven | **BLOCKED** — unchanged |
| — | **NEW: network safety gate** | **DONE** — one merged gate (Sergeant 3 reference + Sergeant 2 extension: multi-read identity, SenderCreator marker, paymaster check, Deploy skeleton); 19 + 20 tests, all green incl. live gate vs Atlantic; full suite 434/434 (+ fuzz-1000 434/434, 2 live tests skipped offline) |
| — | **NEW: `forge script` vs public RPC** | **BLOCKED (environment)** — public RPC rejects block-hash objects (`PARAM_VERIFY_ERROR`), so no `forge script` run can start against it; live proof is via `forge test` + anvil. Unblocker: an alternate RPC endpoint (needs a user-provided account key) |

## Files changed by this task

- `scripts/NetworkSafetyGate.s.sol` (new, Sergeant 3 reference; extended in place by Sergeant 2) — safety gate + script.
- `scripts/Deploy.s.sol` (new, Sergeant 2) — deploy skeleton (gate first, deliberate revert).
- `scripts/README.md` (new, Sergeant 2) — merged gate documentation.
- `tests/security/NetworkSafetyGate.t.sol` (new, Sergeant 3) — 19 tests.
- `tests/security/NetworkSafetyGateRpc.t.sol` (new, Sergeant 2) — 20 tests (18 offline + 2 live-gated).
- `tests/security/GateHarness.sol` (new, Sergeant 3; extended by Sergeant 2) — test-only external wrapper, no logic.
- `tests/fixtures/entrypoint-v07-runtime.hex` (new) — real EntryPoint v0.7.0
  runtime bytecode (live `eth_getCode`, 2026-12-07).
- `foundry.toml` — `fs_permissions` read-only for `./tests/fixtures`.
- `PHASE_2_SAFETY_GATE_REPORT.md` (this file).

No existing test, contract, or security check was modified, weakened, or removed.
