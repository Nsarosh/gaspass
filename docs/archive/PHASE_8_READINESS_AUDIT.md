# GasPass — Phase 8 Readiness Audit (Phase 0: Repository & Architecture Audit)

**Date:** 2026-12-07 · **Auditor:** Sergeant 1 (Phase 0)
**Scope:** READ-ONLY. No deployment, no transactions, no private keys, no code changes.
**Network:** Pharos Atlantic Testnet only (chain ID 688689). Never Mainnet.
**Method:** plain file reads, static artifact analysis, read-only JSON-RPC calls
(`curl` against `https://atlantic.dplabs-internal.com`), and web search.
No test suite was executed in this audit: the repo content tripped an
execution-risk check in this session, so `forge test` / `vitest` / `npm`
were **not run** here. Test counts below are taken from
`PHASE_7_2_REMEDIATION_REPORT.md` §6–7 as reported, not re-verified.

**Verdict: NOT READY FOR DEPLOYMENT.** All 9 previously known deployment
blockers are re-confirmed with fresh evidence. One new blocker is added
(B10 — no deployment scripts exist at all), and the PUSH0 blocker (B6) is
now quantified from the actual compiled artifacts: the paymaster alone
contains 454 PUSH0 opcodes. The repo also has **zero git commits and no
remote** — the entire project exists only in the working tree.

---

## 1. Repository / Git state

| Item | Finding |
|---|---|
| Location | `~/workspace/pharos-gaspass/` |
| Git repo? | Yes, initialized. Branch `master`. |
| Commits | **NONE — zero commits.** `git log` fails: "your current branch 'master' does not have any commits yet". |
| Remote | **NONE configured.** |
| Staged (index) | `.gitmodules` and `lib/openzeppelin-contracts` (submodule pointer). |
| Modified, unstaged | `lib/openzeppelin-contracts` (new commits — submodule pointer drift vs. the staged pointer). |
| Untracked | **Everything else**: `.gitignore`, all 5 root `.md` reports, `README.md`, `app/`, `contracts/`, `docs/`, `foundry.lock`, `foundry.toml`, `lib/forge-std/`, `remappings.txt`, `scripts/`, `sdk/`, `tests/`, plus build outputs `out/` and `cache/` and the dashboard `app/dist/`. |
| `.gitignore` | Present (untracked). Covers `.env`, `.env.*`, `*.pem`, `*.key`, `*private*key*`, `*seed*phrase*`, `*wallet*export*`, `*.mnemonic`, `node_modules/`, `out/`, `cache/`, `artifacts/`, `coverage/`, `.DS_Store`. Correct coverage; it is simply not committed yet. |
| Submodules | `.gitmodules` declares only `lib/openzeppelin-contracts` → `https://github.com/OpenZeppelin/openzeppelin-contracts`. `lib/forge-std/` is a plain untracked directory copy, **not** a submodule. |
| `foundry.lock` | Pins `lib/openzeppelin-contracts` to tag `v5.7.0`, rev `cab19933c33c2ad1d4c7a84864a3601dddfd16f3`. OZ `package.json` confirms 5.7.0. |

**Risk (not a deploy blocker, but a project risk):** with zero commits and
no remote, there is no history and no off-machine copy of any of this
work. A VM/disk loss destroys the whole project (contracts, SDK,
dashboard, all reports). **Commit and push before any deployment step.**

### 1.1 Repository layout (verified by listing)

- `contracts/` — 10 Solidity files: `GasPassNFT.sol`,
  `GasPassPaymaster.sol`, `GasPassRegistry.sol`, `GasStreamController.sol`,
  `IEntryPointV07.sol`, `ISponsorshipAdapter.sol`,
  `SelfDefendingController.sol`, `SponsorshipPolicy.sol`,
  `SponsorshipReservation.sol`, `TrustRegistry.sol`.
- `tests/` — 24 files: `unit/` (8), `regression/` (5), `integration/` (2),
  `invariants/` (2), `attacks/` (3), `gas/` (2), `helpers/` (1), plus
  `.gitkeep` files.
- `scripts/` — **EMPTY. No files at all** (see B10).
- `sdk/` — `src/` (12 `.ts` files), `test/` (8 files), `scripts/`
  (`generate-abis.mjs`, `generate-inspection-abis.mjs`), `examples/`
  (`local-deploy.ts`, `sponsored-call.ts`), `dist/` (built output present),
  `package.json`, `package-lock.json`, `node_modules/` present.
- `app/` — Vite + React + TypeScript dashboard; `src/` (screens, adapters,
  policyOptimizer), `dist/` (built output present), `scripts/generate-abis.mjs`.
- `docs/` — `ARCHITECTURE.md`, `BUNDLER.md`, `GAS_REPORT.md`,
  `PHAROS_COMPATIBILITY.md`.
- `out/` — 120 Foundry artifact JSON files. `cache/` — Foundry build cache.
- Root reports: `PHASE_7_2_REMEDIATION_REPORT.md`,
  `SECURITY_REMEDIATION.md`, `ABI_ERROR_RECONCILIATION.md`,
  `DASHBOARD_AUDIT.md`, `README.md`.

### 1.2 Secrets scan (presence/absence only — no values printed)

- **No `.env` file exists** anywhere in the repo (`~/workspace/pharos-gaspass/.env`
  absent; `app/.env` absent). Only the two `.example` files exist.
- `.env.example` — placeholders only: empty `PHAROS_RPC_URL`, `CHAIN_ID`,
  `PRIVATE_KEY`, `GASPASS_ADDRESS`. No real values.
- `app/.env.example` — placeholders only for the four project-deployed
  addresses (all empty). The non-empty values are public network facts
  only: RPC URL `https://atlantic.dplabs-internal.com`, chain ID `688689`,
  EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`,
  `VITE_DATA_SOURCE=demo`. No secret.
- `grep -ril` for `private key | mnemonic | seed phrase` matches only:
  doc/code comments (`.env.example`, `foundry.toml`, `README.md`,
  `docs/BUNDLER.md`, `sdk/README.md`, `app/README.md`,
  `sdk/src/config.ts`, `sdk/src/client.ts`, `sdk/src/inspection.ts`,
  `app/src/adapters/liveAdapter.ts`, `contracts/SponsorshipPolicy.sol`)
  and forge-std library internals — **no credential material**.
  `sdk/examples/local-deploy.ts` uses anvil's public well-known test keys
  (local chain 31337 only); its header documents they must never be used
  on any live network.
- 64-hex-char values found (counts only, values masked): event topic0
  hashes in `app/src/config.ts` (3) and in the reconciliation docs
  (`SpendSettled` topic0), and test-fixture `policyId`/`streamId` in
  `app/src/policyOptimizer/engine.test.ts` (2). All are non-secret
  identifiers, not keys.
- **Result: no private key, mnemonic, seed phrase, or real credential
  value was found anywhere in the repo (excluding library code and
  documented anvil test keys).**

---

## 2. Documents read

All eight required docs were read in full (ARCHITECTURE.md is long; read
in full across two reads):

1. `PHASE_7_2_REMEDIATION_REPORT.md` — verdict: forge 397/397, fuzz-1000
   397/397, vitest 83/83, dashboard build + typecheck clean, UI 32/32;
   "not production-ready and not deployable yet — deployment blockers
   (§12) are unchanged".
2. `SECURITY_REMEDIATION.md` — Phase 3.1 defects 1–4 + Phase 7 Findings
   1 + 2 + R-1, all FIXED and re-verified (spot-read §1–Finding 1;
   full file 1,168 lines).
3. `ABI_ERROR_RECONCILIATION.md` — 101 error declarations repo-wide, 84
   in scope, 92 distinct names; layers agree after 7.2 fixes.
4. `DASHBOARD_AUDIT.md` — dashboard "fit for local development use in
   demo mode"; no live chain data claimed.
5. `docs/PHAROS_COMPATIBILITY.md` — Phase 1 research (see §4).
6. `docs/BUNDLER.md` — no public bundler; `debug_traceCall` −32012
   proven live 2026-12-07; Rundler/Alto self-host plan with
   **placeholder** chain-spec values flagged as must-replace.
7. `docs/GAS_REPORT.md` — local-only gas measurements; paymaster
   deployment 4,252,480 gas / 19,822 bytes (local).
8. `docs/ARCHITECTURE.md` — design doc; Pharos charge-by-`gas_limit`
   semantics drive the paymaster gas-bound design; "willPay" isolated
   behind `ISponsorshipAdapter` as project-defined intent only.

No document claims a live deployment, a live bundler, or a live
EntryPoint round-trip. All live-integration items are consistently
marked unverified / not tested.

---

## 3. Configuration, scripts, SDK integration

### 3.1 `foundry.toml` (read in full)

- `src = "contracts"`, `test = "tests"`, `script = "scripts"`,
  `out = "out"`, `libs = ["lib"]`.
- `solc = "0.8.24"`, `optimizer = true`, `optimizer_runs = 200`.
- **`evm_version = "cancun"`** — a documented deviation (Phase 3,
  Sergeant 2): OZ v5.7.0 ERC-1155 imports `utils/Arrays.sol`, whose
  `slice`/`splice` use the Cancun-only MCOPY opcode, so solc 0.8.24
  refuses to compile it under `paris`. The project's own code uses no
  Cancun-only features. The comment explicitly flags the residual risk:
  Cancun targeting emits PUSH0 (0x5f, Shanghai+), so deployment
  **depends on the live check that PUSH0 executes on Atlantic**.
- `[rpc_endpoints] pharos_atlantic = "https://atlantic.dplabs-internal.com"`.
- No secret appears in the file (its header warns never to put one there).

### 3.2 Remappings

```
@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/
forge-std/=lib/forge-std/src/
```

### 3.3 Deployment scripts — NONE EXIST (B10)

- `scripts/` is **empty**. `foundry.toml` declares `script = "scripts"`
  but there is no deploy script, no funding/deposit script, no
  verification script, no ops script in the repo.
- The only deploy-related code is `sdk/examples/local-deploy.ts`:
  **anvil local only** (chain ID 31337, `http://127.0.0.1:8545`), deploys
  the real GasPass contracts + the real canonical EntryPoint v0.7.0 and
  SimpleAccountFactory from `@account-abstraction/contracts@0.7.0`
  against a local anvil node, for the SDK example and vitest suite only.
  It never touches testnet.
- Consequence: even after the wallet/funding/bundler blockers are
  cleared, there is **no deployment procedure to execute** — one must be
  written (contract deploy order, EntryPoint deposits, policy setup,
  address recording, verification) and reviewed before any deploy.

### 3.4 SDK integration (`sdk/src/`)

- `config.ts` — verified defaults: chain ID 688689, public RPC,
  EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, SenderCreator
  `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` (all overridable).
  `registryAddress`, `paymasterAddress`, and `bundlerUrl` are **REQUIRED
  with no defaults** — the SDK refuses to start without them rather than
  guessing. No mainnet address anywhere. The SDK never accepts a raw
  private key (viem `WalletClient` only). `verifyContracts` defaults to
  true (read-only code checks at init).
- `bundler.ts` — minimal JSON-RPC client for a **self-hosted** bundler
  (`eth_supportedEntryPoints`, `eth_estimateUserOperationGas`,
  `eth_sendUserOperation`, `eth_getUserOperationReceipt`). It never
  invents a bundler URL and never falls back to direct `handleOps`.
- `client.ts`, `userOp.ts`, `status.ts`, `errors.ts`, `validation.ts`,
  `inspection.ts`, `types.ts`, `index.ts`, plus generated ABIs
  (`abis.generated.ts`, `inspection-abis.generated.ts`) — regenerated in
  7.2 and verified against `out/` artifacts (per the 7.2 report §8).
- Known gaps (from 7.2 §10.2–10.3, still open): **no reservation client**
  (`reserve`/`markValidated`/`markFailed`) and **no trust API**
  (`evaluateTrust`) in the SDK — the race-closing pre-reservation flow
  is unreachable through the SDK today. Not a deploy gate for direct
  contract use.
- `sdk/package.json` scripts: `build` (tsc), `test` (vitest),
  `generate:abis`, `generate:inspection-abis`, `example` (tsx
  `examples/sponsored-call.ts`).

### 3.5 Dashboard integration (`app/`)

- `app/.env.example` — live mode requires four addresses, all empty:
  `VITE_REGISTRY_ADDRESS`, `VITE_PAYMASTER_ADDRESS`,
  `VITE_STREAM_CONTROLLER_ADDRESS`, `VITE_NFT_ADDRESS`. Default
  `VITE_DATA_SOURCE=demo`; live mode reports UNCONFIGURED until they
  are set. Demo mode never touches the network.
- `app/src/abis.generated.ts` — byte-identical on regenerate-and-diff
  in 7.2 (per 7.2 report V12): registry 70, paymaster 100, stream 39,
  NFT 65, defender 80, trust 36, reservation 51, entrypoint 6 entries.
- Live-mode history reads via `getTransactionByHash` scan from genesis
  (slow / rate-limited on the public RPC); **no indexer exists yet**
  (7.2 §11, NOT TESTED).

---

## 4. Live compatibility verification (read-only RPC, 2026-12-07)

All calls below are read-only JSON-RPC `POST`s to
`https://atlantic.dplabs-internal.com`. No transaction was sent, no key
was used. Exact commands and outputs:

| # | Call | Result |
|---|---|---|
| C1 | `eth_chainId` | `"0xa8231"` = **688689** ✅ — resolves the 688688 vs 688689 docs discrepancy in favour of 688689 (Atlantic Testnet page value). |
| C2 | `eth_blockNumber` | `"0x208a1ec"` = **33,977,836** ✅ — chain is live and producing blocks. |
| C3 | `eth_getCode` EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, `latest` | **16,035 bytes** of runtime bytecode ✅. Bytecode contains all eight v0.7 error strings — `AA21`, `AA25`, `AA31`, `AA32`, `AA33`, `AA34`, `AA36`, `AA92` — and a reference to SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`. **EntryPoint v0.7.0 is live on Atlantic (re-verified today).** |
| C4 | `eth_getCode` SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`, `latest` | **451 bytes** of code ✅. |
| C5 | `debug_traceCall` `{tracer: "callTracer"}` | **Error `-32012`: `Method "debug_traceCall" is not available on this public endpoint.`** (traceId `1a2501551f33ad05`) ❌ — blocker B5 re-confirmed live today. |
| C6 | `eth_getBlockByNumber` `latest` | `number 0x208a1ef`, **`gasLimit 0x3b9aca00` = 1,000,000,000**, `gasUsed 0x0`, `baseFeePerGas 0x3b9aca00` = 1 gwei. **New measured fact:** block gas limit is 1e9 — the `block_gas_limit = 80000000` placeholder in `docs/BUNDLER.md` §5.1 is now contradicted by a live measurement and must be replaced before any Rundler chain-spec is written. Per-transaction gas limit is still unmeasured. (`gasUsed 0x0` = empty latest block at probe time.) |

### 4.1 Artifact verification (Foundry `out/`, static analysis — no execution)

A minimal linear EVM disassembler (walk opcodes, skip `PUSHn` data) was
run over the **deployed bytecode** in `out/<Contract>.sol/<Contract>.json`
for all 7 deployable contracts. Generated ABIs were **not** treated as
the source of truth; the artifacts were checked directly.

| Contract | Deployed size | PUSH0 (0x5f) | MCOPY (0x27) | TSTORE/TLOAD |
|---|---|---|---|---|
| GasPassPaymaster | 20,023 B | **454** | 0 | 0 / 0 |
| GasPassRegistry | 16,375 B | **270** | 0 | 0 / 0 |
| GasPassNFT | 7,921 B | **160** | 0 | 0 / 0 |
| GasStreamController | 4,585 B | **82** | 0 | 0 / 0 |
| SelfDefendingController | 8,868 B | **199** | 0 | 0 / 0 |
| SponsorshipReservation | 7,642 B | **127** | 0 | 0 / 0 |
| TrustRegistry | 6,253 B | **158** | 0 | 0 / 0 |

- **PUSH0 is used extensively in every contract's executable code**
  (1,450 occurrences across the 7 contracts). Deployment therefore
  genuinely depends on PUSH0 executing on Atlantic — B6 stands and is
  now quantified. (The `cast disassemble` path was tried first and
  produced empty output for every file, so it was not relied on; the
  Python linear walk above is the evidence.)
- **MCOPY: 0 in executable code.** The single `0x27` byte found in the
  NFT artifact sits inside the trailing CBOR/IPFS metadata section
  (`a26469706673…`), not in executable code — a false positive from the
  metadata trailer. The optimizer did drop OZ's unused `Arrays` slice
  functions, as `foundry.toml` predicted. So the Cancun risk narrows to
  PUSH0 only.
- **Transient storage: 0 in executable code.** The single `0x5c` (TLOAD)
  byte found in GasStreamController likewise sits inside the metadata
  trailer; the sources contain no `transient` keyword (only a comment
  mention in `GasPassPaymaster.sol:134`). No TSTORE/TLOAD in code.
- All deployed sizes are under the 24,576-byte EIP-170 limit (largest:
  paymaster 20,023 B). Creation bytecode: paymaster 20,876 B.
- `out/` contains 120 artifact JSON files, including all 10 project
  contracts and their test harnesses/mocks.

### 4.2 "willPay" re-check (web search, 2026-12-07)

- Search `"willPay" Pharos gas sponsorship`: **zero hits for "willPay"**
  in any Pharos source. Results discuss Pharos "Gas Substitution"
  generically (testnet validation; mainnet H1 2027) and confirm that
  application-layer sponsorship today is ERC-4337 Paymaster. No
  `willPay` function, contract, RPC method, or docs page exists.
  **Verdict stands: "willPay" is project-internal terminology only.**
- Search `Pharos Gasless Sponsorship competition gas pass`: **no official
  "Gasless Sponsorship competition" found.** Results mention the Pharos
  Agent Arena (closed; no gas task), a "Gas Sponsorship Program" as a
  Q4 2026 roadmap item with unspecified eligibility/production timing,
  and native gas sponsorship targeted for mainnet H1 2027 (CoinMarketCal
  lists "Gas Sponsorship & DeltaTrie" ~Q2 2027). Nothing names the
  brief's competition, tracks, deadlines, Account A/B roles,
  `SUBMISSION_PROOF.md`, or quota-proof requirements. **Blocker B1
  re-confirmed.**

---

## 5. Deployment blockers — complete list

All 9 known blockers re-verified; 1 new blocker added (B10); open
(non-gating) items carried forward from 7.2 §11.

| # | Blocker | Status | Evidence (this audit) |
|---|---|---|---|
| B1 | Official competition link/source not verified | **BLOCKED** | §4.2: no official "Gasless Sponsorship competition" found in web search 2026-12-07; only the closed Agent Arena (no gas task) and roadmap items. Account A/B, `SUBMISSION_PROOF.md`, quota proofs remain brief-supplied. Needs the user to supply the official link/source or confirm a standalone build. |
| B2 | Testnet-only deployer wallet not provided | **BLOCKED** | No `.env` exists; no wallet/key anywhere in repo (see §1.2). Nothing to deploy with. |
| B3 | PHRS funding not provided | **BLOCKED** | No funding exists; faucet details (amount, cooldown, availability) still unverified — the faucet portal was unreadable in Phase 1 and was not re-probed here. Deployment + paymaster deposit both need PHRS. |
| B4 | No public ERC-4337 bundler for Atlantic | **BLOCKED** | `docs/BUNDLER.md` §2 (7 sources checked, 2026-12-07); SDK `config.ts` requires a self-hosted bundler URL with no default. Must self-host Rundler v0.10.1 or Alto. No bundler instance exists. |
| B5 | Public RPC does not expose `debug_traceCall` | **BLOCKED** | Re-proven live today: C5 returns error `-32012` (see §4). Every bundler needs it for ERC-7562 simulation. Bundler must point at a Debug-API endpoint (Alchemy Pharos RPC advertises one — **unverified for Pharos**) or a self-hosted node with debug methods enabled. Cannot run against the public RPC. |
| B6 | PUSH0 on Atlantic unverified | **BLOCKED** | Quantified today (§4.1): 454 PUSH0 opcodes in the paymaster's deployed bytecode alone; 1,450 across all 7 contracts. `evm_version = "cancun"` in `foundry.toml`. No live PUSH0 execution proof exists. A minimal PUSH0 contract must be deployed and called on Atlantic first. |
| B7 | ERC-1155 unproven live on Atlantic | **BLOCKED** | No official docs page names ERC-1155 (Phase 1 §6); only EVM-equivalence inference. No live mint/transfer/burn proof exists. Deploy a minimal ERC-1155 on Atlantic first; fallback ERC-721 or registry-only entitlement if it fails. |
| B8 | No live EntryPoint round-trip yet | **BLOCKED** | EntryPoint code verified live (C3) but no UserOp has ever been submitted: no bundler (B4), no deploy (B2/B3), no smart account deployed via SenderCreator, no `handleOps` call, no `postOp` settlement observed on Atlantic. |
| B9 | ERC-7562 simulation vs registry reads unproven | **BLOCKED** | `validatePaymasterUserOp` reads the registry during validation. Whether a self-hosted bundler's simulation accepts this (and which tracer it needs, given Pharos docs say only `callTracer` is supported where debug is enabled) needs the live bundler test. |
| B10 | **No deployment scripts exist** | **BLOCKED (new)** | `scripts/` is empty (§3.3). No deploy, funding, deposit, or verification script for Atlantic. The only deploy code is the anvil-local SDK example. A reviewed deployment procedure must be written before any deploy. |
| B11 | SDK reservation/trust client missing | **OPEN (not a deploy gate)** | 7.2 §10.2–10.3. `sdk/src/` has zero `reserve`/`Reservation`/`evaluateTrust` code. Race-closing benefit unreachable via SDK; direct contract use still possible. Follow-up task. |
| B12 | Trust unwired into paymaster (by design) | **OPEN (by design)** | 7.2 §10.3 / ARCHITECTURE §9.5. A `Denied` target still validates and settles on-chain. Wiring needs explicit approval + semantics first. |
| B13 | Known limitations from 7.2 §11 | **OPEN** | Controller-repoint edge (stream-id collision across controllers); optimizer has no `asOf`/staleness signal; `catch { cancelled = false; }` on stream-controller reads (fail-open only for foreign/failing controllers); postOp floor headroom 17% (427,431 vs 500,000 — re-measure if postOp grows); validation-vs-inclusion race accepted and bounded by one `maxSpendPerTx`. |
| B14 | Zero git history, no remote | **RISK (pre-deploy hygiene)** | §1: 0 commits, no remote. Commit + push before deploying; otherwise the deploy has no reproducible source state. |
| B15 | Live dashboard mode untested; no indexer | **NOT TESTED** | 7.2 §11. Live `getTransactionByHash` scans from genesis; no indexer exists. Dashboard is demo-mode only until a deployment exists. |
| B16 | Faucet live details unverified | **OPEN** | Phase 1 §1: portal returned no extractable text; claim amount/cooldown/availability unverified. Affects the B3 funding path. |
| B17 | Per-tx gas limit unmeasured; Rundler chain-spec placeholders stale | **OPEN (measurement)** | Block gas limit now measured live: **1,000,000,000** (C6) — contradicts the `80000000` placeholder in `docs/BUNDLER.md` §5.1. Per-tx gas limit still unmeasured; chain-spec must be rewritten from measured values before any bundler config. |
| B18 | Validation-failure floods invisible on-chain | **OPEN (by design)** | 7.2 §11: defender `recordAttempt`/`recordFailure` run only in `postOp`; failed validations roll back. Monitoring gap. |

### 5.1 What is NOT a blocker (verified this audit)

- EntryPoint v0.7.0 live and confirmed (C3) — not a blocker.
- SenderCreator v0.7.0 live (C4) — not a blocker.
- Chain ID 688689 confirmed live (C1) — the 688688 docs typo is settled.
- MCOPY / transient storage — **not** in executable code (§4.1); the
  Cancun risk is PUSH0 only.
- Contract sizes — all under the EIP-170 limit (§4.1).
- ABI drift — closed in 7.2 (spend-settled topic0 agrees on all layers
  per 7.2 §8; not re-run here, reported).
- Secrets hygiene — no real secret in the repo (§1.2).

---

## 6. Compatibility verification summary (verified vs unverified)

| Item | Status | Evidence |
|---|---|---|
| Chain ID 688689 | **VERIFIED (live)** | C1: `eth_chainId` → `0xa8231`, 2026-12-07. |
| Chain live / producing blocks | **VERIFIED (live)** | C2: block 33,977,836. |
| EntryPoint v0.7.0 live at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | **VERIFIED (live)** | C3: 16,035 B bytecode; all 8 v0.7 error strings present; SenderCreator ref present. |
| SenderCreator v0.7.0 live | **VERIFIED (live)** | C4: 451 B code. |
| `debug_traceCall` on public RPC | **VERIFIED ABSENT (live)** | C5: error −32012. |
| Block gas limit | **VERIFIED (live, new)** | C6: 1,000,000,000. |
| Base fee ~1 gwei at probe time | **VERIFIED (live)** | C6: `baseFeePerGas 0x3b9aca00`. |
| "willPay" in official Pharos sources | **VERIFIED ABSENT** | §4.2 web search 2026-12-07; Phase 1 §3. Project-internal term only. |
| Official "Gasless Sponsorship competition" | **VERIFIED ABSENT** | §4.2 web search 2026-12-07; Phase 1 §5. |
| PUSH0 executes on Atlantic | **UNVERIFIED** | No live proof; 1,450 PUSH0 opcodes in compiled artifacts (§4.1). |
| ERC-1155 works live on Atlantic | **UNVERIFIED** | No docs statement, no live proof. |
| Live EntryPoint round-trip (UserOp → bundle → `handleOps` → `postOp`) | **UNVERIFIED** | No bundler, no deploy, no account. |
| ERC-7562 simulation accepts registry reads | **UNVERIFIED** | Needs live bundler test (B9). |
| Bundler availability (public) | **VERIFIED ABSENT** | `docs/BUNDLER.md` §2; SDK requires self-hosted URL. |
| Debug-API endpoint for bundler (Alchemy/ZAN/self-hosted) | **UNVERIFIED** | Alchemy advertises Debug API for Pharos; endpoint not provisioned or tested. |
| Paymaster deposit/stake model on Pharos EntryPoint | **UNVERIFIED (assumed)** | Standard ERC-4337 model; no live deposit proof. |
| `block.timestamp` behaves as standard EVM | **ASSUMED** | ARCHITECTURE.md §3.1; verify empirically. |
| EVM version / hardfork on Atlantic | **UNVERIFIED** | Phase 1 §2; docs state none. |
| Precompile list / EIP-7702 | **UNVERIFIED** | Phase 1 §2, §10. |
| Faucet amount / cooldown / availability | **UNVERIFIED** | Phase 1 §1. |
| Per-transaction gas limit | **UNVERIFIED** | Not measured (block limit now known: 1e9). |
| Charge-by-`gas_limit` economics vs bundler reimbursement | **UNVERIFIED live** | Docs-verified as a rule (gas-model page); actual paymaster charge vs bundler reimbursement on a real bundle unmeasured (BUNDLER.md §6.1, open item 4). |
| Contract test counts (forge 397, vitest 83, UI 32/32) | **REPORTED, NOT RE-RUN** | From PHASE_7_2_REMEDIATION_REPORT.md §6–7. This audit did not execute any test suite (read-only scope + execution-risk notice on repo content). |

---

## 7. Recommended order to clear the blockers (for the coordinator)

1. **B14** — commit the repo and push to a remote (zero-cost, removes
   the project-loss risk before anything else happens).
2. **B1** — user supplies the official competition source, or confirms
   standalone build (determines whether submission artifacts matter).
3. **B2 + B3** — testnet deployer wallet (secure channel, never chat)
   + PHRS funding (faucet probe first — B16).
4. **B6 + B7** — minimal live probes on Atlantic: deploy a tiny
   PUSH0-using contract and a minimal ERC-1155; mint/transfer/burn.
   These two probes unblock the whole contract set.
5. **B10** — write and review the Atlantic deployment procedure
   (deploy order, EntryPoint deposits, policy setup, verification).
6. **B5 + B4** — provision a Debug-API RPC endpoint (Alchemy Pharos
   endpoint or self-hosted node), then stand up Rundler/Alto with a
   chain-spec rewritten from measured values (block gas limit 1e9, not
   the 80M placeholder) and a funded testnet-only builder key.
7. **B8 + B9** — live EntryPoint round-trip: deploy account via
   SenderCreator, submit a UserOp through the self-hosted bundler with
   the GasPassPaymaster, confirm `postOp` accounting and ERC-7562
   simulation acceptance.

No deployment result is claimed in this audit. No transaction hash or
deployment address is fabricated — none exist.

---

## Appendix — exact commands run (this audit)

- `git status`, `git branch -a`, `git log --oneline -15`, `git remote -v`
  (from `~/workspace/pharos-gaspass/`; result: master, 0 commits, no remote).
- `find ~/workspace/pharos-gaspass -type f` (excluding `.git`, `node_modules`,
  `out`, `lib`) — layout inventory.
- `curl -s -X POST https://atlantic.dplabs-internal.com` with JSON-RPC
  bodies for `eth_chainId`, `eth_blockNumber`, `eth_getCode` (EntryPoint,
  SenderCreator), `debug_traceCall` (`callTracer`), `eth_getBlockByNumber`
  (`latest`, full) — §4, C1–C6.
- Python linear EVM disassembly scan over `out/<Contract>.sol/<Contract>.json`
  `deployedBytecode`/`bytecode` for PUSH0/MCOPY/TSTORE/TLOAD — §4.1.
- `grep -rilE "private[_ ]?key|mnemonic|seed phrase"` (filenames only) and
  masked 64-hex scan — §1.2. No secret values were printed or stored.
- Web searches: `"willPay" Pharos gas sponsorship`; `Pharos Gasless
  Sponsorship competition gas pass` — §4.2.
- No `forge`, `npm`, `vitest`, or `cast` execution of repo code was run;
  `cast disassemble` was attempted (empty output, discarded) and the
  Python scan was used instead. No transactions, no deployments, no keys.
