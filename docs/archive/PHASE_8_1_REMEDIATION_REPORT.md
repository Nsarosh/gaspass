# Phase 8.1 Remediation Report — Critical Deployment Blocker Remediation

**Project:** Pharos GasPass
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
**Date:** 2026-12-07
**Mode:** Audit, remediation, local testing, read-only RPC verification
**Deployment:** STRICTLY PROHIBITED in this phase — none performed
**Mainnet:** STRICTLY PROHIBITED — no Mainnet operation performed

## Status labels used

- **FIXED AND VERIFIED** — remediated and proven by an executed test
- **VERIFIED COMPATIBLE** — proven compatible by executed evidence
- **PARTIALLY RESOLVED** — materially advanced, residual blocker remains
- **BLOCKED** — cannot proceed without an external input (named below)
- **NOT TESTED** — not executed in this phase

## Executive summary

Phase 8.1 resolved the two blockers that could be resolved without a wallet, funding, or an external service: **B14 (git safety)** and **B10 (deployment procedure)** are FIXED AND VERIFIED. **B6 (PUSH0)** is VERIFIED COMPATIBLE in simulation — Atlantic's EVM accepts PUSH0 (live read-only execution evidence), rejects MCOPY, and the current Cancun + OZ 5.7.0 build is safe as compiled; a fully tested Paris + OZ 5.4.0 fallback exists if a live probe ever fails. **B7 (ERC-1155)** has no technical blocker found and is PARTIALLY RESOLVED — live mint/transfer/burn still unproven. **B9 (ERC-7562)** is PARTIALLY RESOLVED with one HIGH finding (TIMESTAMP in validation) that cannot be fixed by removing checks and requires a staked paymaster. **B8 (EntryPoint round-trip)** is PARTIALLY RESOLVED — interface-ready, but a new P0 SDK bug (gas-estimation placeholders below the paymaster's enforced floors) blocks the first live UserOp and must be fixed before any live test. **B4/B5 (bundler + Debug RPC)** remain BLOCKED: safe-mode bundling is NOT feasible on any currently known endpoint; only unsafe/private-mempool mode is feasible, and only with trusted-app UserOps.

**Deployment remains prohibited.** The hard gates are unchanged: no testnet deployer wallet (B2), no PHRS funding (B3), no alternate Atlantic RPC with Debug API + block-hash-object support (B5 + environment blocker), no official competition link (B1).

## Phase 7 full regression — run by the Phase 8.1 coordinator

All commands below were executed by the coordinator in this phase (2026-12-07, Foundry 1.10.1). No test was skipped, weakened, or loosened.

| Suite | Command | Result |
|---|---|---|
| Contracts build | `forge build` | exit 0 (only pre-existing `GasPassPaymaster.sol` lint warnings) |
| Contracts standard | `forge test` | **434 passed, 0 failed, 2 skipped, 23 suites** — exit 0 |
| Contracts fuzz | `forge test --fuzz-runs 1000` | **434 passed, 0 failed, 2 skipped, 23 suites** — exit 0 |
| SDK typecheck | `npx tsc -p tsconfig.json --noEmit` (sdk/) | exit 0 |
| SDK tests | `npx vitest run` (sdk/) | **83 passed, 0 failed, 7 files** — exit 0 |
| Dashboard typecheck | `npm run typecheck` (app/) | exit 0 |
| Dashboard build | `npm run build` (app/) | exit 0 (chunk-size warning only, pre-existing) |
| ABI reconciliation | Generated ABIs vs forge artifact (verified by coordinator) | **VERIFIED** — `SpendSettled` carries all 8 inputs incl. `postOpGasReserveCost` in `sdk/src/inspection-abis.generated.ts` and `app/src/abis.generated.ts`, matching the forge artifact |
| Deployment script + gate tests | Included in `forge test` (434) | **PASS** — NetworkSafetyGate suites green |

Invariant (9/9), Attack Arena (10/10), and adversarial (17/17) suites are included in the 434-test count; no suite was removed. The anvil deployment rehearsal result (§B10) was executed by Sergeant 1, not re-run by the coordinator — it is reported as Sergeant 1's executed evidence, not the coordinator's.

---

## Per-blocker detail

### B14 — Zero Git commits, no remote, almost everything untracked

- **Status:** FIXED AND VERIFIED
- **Original blocker:** Repo on branch `master` with zero commits, no remote, `.gitmodules` + OZ submodule staged at a stale pointer, everything else untracked. Single-machine loss risk.
- **Root cause:** Project was never committed.
- **Evidence:** `git log` before: empty. After: `cfcede1 Initial commit: Pharos GasPass (Phases 1-8.1)` (238 files, 90,948 insertions) + `188c4b8 Add Phase 8.1 git safety report (blocker B14)`. Working tree clean.
- **Code changes:** `.gitignore` fixes (3 gaps): `.env.*` was hiding committable `.env.example` files (fixed with negations); `sdk/dist/` added (root `dist/`); dry-run broadcast artifacts ignored (`broadcast/*/dry-run/`). OZ submodule pointer corrected to `cab19933` (v5.7.0, matches `foundry.lock`); `lib/forge-std/` committed as 72 regular files, not converted to a submodule.
- **Test results:** Secret scan CLEAN — no `.env` file exists; no private key, mnemonic, seed, or credential anywhere. All 64-hex values accounted for (codehashes, event topics, test fixtures). Only key material is the two public anvil well-known test keys in `sdk/examples/local-deploy.ts` (documented local-only).
- **Remaining risk:** No remote exists (`git remote -v` empty) — nothing pushed; backup is still single-machine. Repo-local git config author identity still says "Sergeant 3" (flagged for the owner).
- **Next required action:** Owner must provide a remote URL (or approve creating one) for backup. Nothing to push to until then.
- **Deliverable:** `PHASE_8_1_GIT_SAFETY_REPORT.md`

### B10 — `scripts/` was empty (deployment procedure)

- **Status:** FIXED AND VERIFIED (scripts created and rehearsed locally; NOT executed against any live network)
- **Original blocker:** No deployment scripts existed; only the anvil-local SDK example.
- **Root cause:** Phase 8 created only the safety gate + a reverting skeleton.
- **Evidence:** Full anvil rehearsal (chain 688689 + canonical EntryPoint/SenderCreator bytecode fetched live — hashes match the gate constants exactly), executed by Sergeant 1: gate passed; all 7 contracts deployed on-chain; Configure wired NFT + reservation, created/activated a deny-by-default policy, set trust rules; Fund deposited exactly 5 ETH and staked 1 ETH with the requested delay (verified live); VerifyDeployment passed with **0 failures, 0 warnings** (6 exact codehash matches + paymaster getters/roles). Negative tests: fresh deploy over record → `DeploymentRecordConflict`; plain anvil 31337 → `WrongChainId(31337, 688689)`; reuse run reuses all 7 addresses.
- **Code changes:** `scripts/GasPassDeployBase.s.sol` (shared base), `scripts/DeployGasPass.s.sol` (7 contracts, fixed dependency order matching the harness/local-deploy), `scripts/ConfigureGasPass.s.sol` (wiring, caps, guardian, deny-by-default policy, trust rules), `scripts/FundPaymaster.s.sol` (deposit + optional stake, exact-balance verification), `scripts/VerifyDeployment.s.sol` (read-only; exact codehash vs local artifact except paymaster — immutables — verified by getters; config state as warnings). `scripts/Deploy.s.sol` is now a thin delegating entry point (skeleton revert removed, as its own comment conditioned). `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` (full sequence, prerequisites, rollback, hardening, `cast` fallbacks). `deployments/atlantic-testnet.json` (template, 9/9 deployment fields null, `verified: false`). `scripts/README.md` and `foundry.toml` (scoped `deployments` read-write fs permission) updated.
- **Safety properties (enforced in code):** Phase 8 `NetworkSafetyGate` runs first in every script (reused, not duplicated); Mainnet/unknown chains rejected; reuse-or-revert for configured addresses; fresh-deploy-over-record reverts pre-broadcast (`DeploymentRecordConflict`); record written only on real `--broadcast` (`vm.isContext(ScriptBroadcast)`); no secrets printed/handled.
- **Test results:** `forge build` clean; `forge test` 434 passed / 0 failed / 2 skipped (run twice, most recently after the final edits). Two real bugs found and fixed during rehearsal: (1) the gate's live reads go to `PHAROS_RPC_URL`/foundry.toml, not the `--rpc-url` fork — a mismatch fails closed but confusingly; now documented prominently in the runbook (§3 + Appendix A). (2) A re-run of DeployGasPass rewrote the record with `policyId`/`entryPointDepositWei` null, wiping operator-recorded data — fixed with preservation of those fields plus `commit`/`verified`/`notes` (with JSON escaping), re-verified by round-trip. Cleanup: anvil stopped, rehearsal `broadcast/` artifacts deleted, record template restored to all-null.
- **Remaining risk:** Rehearsal proves script mechanics only, not Atlantic behavior (PUSH0, ERC-1155, real EntryPoint round-trip). A fresh anvil at block 0 fails the gate's liveness check with `RpcUnreachable` (needs a nonzero block) — noted in the runbook.
- **Next required action:** B2 + B3 + alternate RPC (B5) must clear before any live run; then follow the runbook §1 prerequisites.
- **Deliverables:** `scripts/DeployGasPass.s.sol`, `scripts/ConfigureGasPass.s.sol`, `scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`, `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`, `deployments/atlantic-testnet.json` (template, all-null)

### B6 — PUSH0 compatibility (~1,450 PUSH0 opcodes in compiled contracts)

- **Status:** VERIFIED COMPATIBLE (in simulation — pending live deployment confirmation)
- **Original blocker:** Compiled contracts contain ~1,450 executable PUSH0 opcodes; Atlantic's EVM version undocumented; PUSH0 support unproven.
- **Root cause:** Cancun-target build emits PUSH0; no official Pharos statement of EVM version.
- **Evidence (live, read-only, 2026-12-07):** `eth_estimateGas` creation probes execute init code on Atlantic — PUSH0 accepted (full Push0Probe Cancun init: 138,085 gas, no error; Paris control: 141,364 — the PUSH0 build prices cheaper, as expected), while `INVALID` (0xfe) errors `-32016` and **MCOPY errors `-32017` ("undefined instruction")**. TSTORE/TLOAD accepted; SELFDESTRUCT/CALLCODE disabled (per the `-32016` message, which also reveals the EVM base is **AntChainBase**). No official docs state Pharos's EVM version (web search found none). `eth_call` creation proved inconclusive (returns `0x` for both builds) and was not used as evidence. Local disassembly (metadata trailer stripped): **1,450 PUSH0 total** (paymaster 454, first at pc `0x0d` — inside the dispatcher prologue), **0 MCOPY / 0 TSTORE / 0 TLOAD** in executable code.
- **Alternative builds investigated:** Paris build **fails** with OZ 5.7.0 (9× `Error (4619): Function "mcopy" not found`, all in `Arrays.sol:410–712`); Shanghai fails identically. OZ tag matrix (read-only `git archive` extracts) proves `mcopy` entered `Arrays.slice`/`splice` in **v5.5.0** — so **OZ ≤ v5.4.0 is the newest Paris-compatible line**. Full production set built under **Paris + OZ 5.4.0** in a scratch dir: compiles clean, **0 PUSH0 / 0 MCOPY** everywhere, **full suite 434 passed / 0 failed / 2 skipped — identical to the Cancun + OZ 5.7.0 baseline**, **ABI identical for all 7 contracts**, deploy gas +0.34–1.47%, sizes +0.5–1.7%, all still under EIP-170.
- **Code changes:** **None applied to production.** `foundry.toml`, `foundry.lock`, `lib/`, and `contracts/` are untouched. Recommendation: keep Cancun + OZ 5.7.0, run live probe P1 first; if P1 fails, switch to the tested Paris + OZ 5.4.0 fallback (config + submodule pin only, no source changes). Downgrading now would lose OZ hardening #6171 (operator-for-`address(0)` guard) for no measured benefit.
- **Test results:** Cancun rebuild `forge build` success; Paris + OZ 5.4.0 full suite 434/0/2 in scratch copy (`/tmp/prod-paris/`).
- **Remaining risk:** `eth_estimateGas` is a simulation — B6 should be recorded as supported-in-simulation, pending live deployment confirmation (procedure P1, written, not executed). Atlantic's EVM is not stock Cancun: PUSH0 ✓, TSTORE/TLOAD ✓, **MCOPY ✗**, SELFDESTRUCT/CALLCODE ✗. The current build is safe as compiled (no MCOPY in executable code), but any future MCOPY-emitting dependency must be re-scanned. `eth_estimateGas` absolute values carry a consistent ~1.272× uplift over the standard intrinsic-gas model on minimal probes — use them for opcode-validity and order-of-magnitude only, not exact costing.
- **Next required action:** B2 + B3 must clear, then execute live probe P1 (deploy minimal PUSH0 contract, execute, verify).
- **Deliverables:** `PUSH0_COMPATIBILITY_REPORT.md`, `probe/` (Push0Probe.sol, MinimalERC1155Probe.sol, SelfContainedERC1155.sol, MinimalERC721Probe.sol, test/ProbeGas.t.sol, README.md with procedures P1/P2 — not executed)

### B7 — ERC-1155 compatibility (live on Atlantic unproven)

- **Status:** PARTIALLY RESOLVED — no technical blocker found; live proof still pending
- **Original blocker:** No docs statement, no live proof that ERC-1155 works on Atlantic.
- **Root cause:** Same as B6 — undocumented EVM, no live deployment yet.
- **Evidence:** OZ ERC-1155 probe compiles; its deployed bytecode has 115 PUSH0 / 0 MCOPY; the registry's only on-chain ERC-1155 dependency is a single `balanceOf` read (try/catch, fail-closed). No docs statement and no live mint/transfer/burn yet — P2 is now a confirmation exercise, not an unknown.
- **Code changes:** None to production architecture.
- **Fallback comparison (measured locally, cold paths):**

| Implementation | Deploy gas | Mint | Transfer |
|---|---|---|---|
| OZ ERC-1155 v5.7, Cancun (current) | 1,190,796 | 52,899 | 58,545 |
| Self-contained ERC-1155, Paris | 1,097,799 | 50,285 | 62,132 |
| OZ ERC-721 v5.4, Paris | 1,044,792 | 95,947 (+81%) | 65,080 |

  ERC-721 compiles under Paris only with OZ ≤ 5.4.0 (5.7 fails via `Bytes.sol` mcopy through `Strings.sol`). Registry-only entitlement is cheapest per grant but is a product decision, not a compatibility fix. Recommendation: keep OZ ERC-1155; if P2 fails, prefer self-contained ERC-1155 (needs a dedicated audit first) or ERC-721 (needs a registry rework).
- **Test results:** Probe compiles; local gas measurements above; full production suite unaffected (434/0/2).
- **Remaining risk:** Live mint → transfer → burn unproven until B2 + B3 clear and P2 executes.
- **Next required action:** Execute live probe P2 after B2 + B3 clear (same deployment as B6's P1 second leg).
- **Deliverable:** `ERC1155_COMPATIBILITY_REPORT.md`

### B4 / B5 — No public bundler; public RPC lacks `debug_traceCall`

- **Status:** BLOCKED
- **Original blocker:** No public ERC-4337 bundler for Atlantic; public RPC does not expose `debug_traceCall` (-32012); bundlers need a Debug API with a JS tracer.
- **Root cause:** Pharos docs state only `callTracer` is supported where debug is enabled; the public RPC exposes no debug method at all; no bundler operator serves Atlantic.
- **Evidence:** `debug_traceCall` → **-32012 re-confirmed live** (2026-12-07). Pimlico docs re-crawled: 0 hits for "Pharos". Alchemy hosted Bundler list unchanged (no Pharos). Stackup/Skandha: no Pharos. Self-hosted node: negative evidence — public `full.conf` contains no debug/tracer keys; the node is custom (`pharos_light`, not geth/reth) with heavy hardware guidance (32 cores / 256 GB / 5 TB). Alchemy's "Full API coverage including Debug API" claim is still published but unverifiable without credentials (no-key probe returns HTTP 429). JS-tracer support is unverified everywhere (Alchemy, ZAN, Nirvana, GetBlock, self-hosted node).
- **Code changes:** None. No fake bundler or fake chain-spec values created. `docs/BUNDLER.md` §5.1 placeholder `block_gas_limit = 80000000` is contradicted by the live-measured 1,000,000,000 — the chain-spec was rewritten from measured values only; `transaction_gas_limit` left explicitly UNMEASURED (Jovay's 16,777,216 NOT copied).
- **Test results:** Live read-only probes re-run 2026-12-07: chain ID 688689, block ~34,121,680, block gas limit 1,000,000,000, base fee 1 gwei, `eth_gasPrice` 10 gwei, `maxPriorityFee` 0. Per-transaction gas limit remains UNMEASURED — `eth_call` with 900M/1.2B gas returning normally proves nothing (simulation cap, not a tx limit); all sampled blocks were empty. It can only be measured by a real stepped-gas bundle/tx test in Phase 2; until then, bundle gas stays capped at the interim 10M ceiling.
- **Verdict:** **Safe-mode bundling is NOT feasible on any currently known endpoint.** Both Rundler and Alto enforce ERC-7562 with a JavaScript tracer via `debug_traceCall`. **Unsafe/private-mempool mode IS feasible** (Rundler `ENABLE_UNSAFE_FALLBACK=true`, Alto `--safe-mode false`) — all other required node methods are ordinary `eth_*` surface Pharos serves — but only with UserOps from the project's own trusted app. Rundler v0.10.1 remains the default choice; Alto only if TypeScript patchability is wanted. No public Atlantic bundler exists.
- **Remaining risk:** All "will the bundler accept this" statements are PREDICTED from spec/tracer design, not tested — no bundler instance exists to test against. Rundler licence discrepancy noted, not resolved: ethereum.org lists LGPL-3.0; `docs/BUNDLER.md` §5 says Apache-2.0 — verify the licence file at install time.
- **Next required action:** User decision + work to self-host Rundler (unsafe/private-mempool mode, trusted-app UserOps only) against a Debug-API endpoint; and an account key for an alternate Atlantic RPC (Alchemy/ZAN/Nirvana) that exposes a Debug API — the same key also unblocks the environment blocker below.
- **Deliverables:** `BUNDLER_COMPATIBILITY_MATRIX.md`, `DEBUG_RPC_REQUIREMENTS.md`, `ATLANTIC_BUNDLER_FEASIBILITY.md`

### B9 — ERC-7562 validation compatibility (registry reads in validation)

- **Status:** PARTIALLY RESOLVED
- **Original blocker:** The paymaster's `validatePaymasterUserOp` reads the registry during validation; ERC-7562 restricts validation-phase reads.
- **Root cause:** Policy/auth/entitlement/quota checks inherently need registry data during validation.
- **Evidence:** Full validation-path inventory (V1–V17) mapped in the report; rule-by-rule matrix against ERC-7562.
- **Findings:**
  - **F1 (HIGH): `TIMESTAMP` in validation — strict violation.** Direct in the paymaster (auth-expiry check, `validUntil`) and transitively in every registry/defender/stream/reservation read (policy/auth/token expiry, daily/window buckets, stream accrual). Staking does **not** lift opcode bans. No other banned opcode present (no `ORIGIN`/`NUMBER`/`BLOCKHASH`/`GASPRICE`/`BALANCE`/`CREATE`/etc. in validation); no state writes in validation (`validatePaymasterUserOp` is `view`).
  - **F2 (HIGH if unstaked): non-associated external storage reads** — policy structs keyed by `policyId`, global budget/spent counters, day/window buckets, stream structs, reservation aggregates. The paymaster **must be staked** (Rundler defaults: ≥1 ETH-equivalent, ≥1-day unstake delay) for safe mode to accept them. NFT `balanceOf` slot (sender as inner key) is a known grey area (cf. Rundler #480) but is covered once staked.
  - **F3 (LOW, latent): `tx.gasprice` in advisory-only `evaluateSponsorship`** — not a validation violation, must never be wired into validation.
  - **F4 (MEDIUM): time-bucketed storage** (daily/window slots change as time passes) — same accepted validation-vs-inclusion race, bounded by one `maxSpendPerTx`.
  - Also found: token expiry is NOT reflected in `validUntil` (only policy/auth expiry are clamped), so the in-code check is its only backstop.
- **Code changes:** None. No security checks were removed or weakened — the report states explicitly: do not strip expiry/entitlement/quota checks to pass simulation; that would break Invariants I/II/V/VII.
- **Test results:** Full suite 434/0/2 unchanged (no validation behavior changed).
- **Remaining risk:** The live safe-mode verdict on TIMESTAMP can only come from the Phase 2 bundler test. In unsafe/private-mempool mode the violation is moot (no simulation enforcement), but the race semantics (F4) still apply.
- **Next required action:** Bundler decision (B4/B5) determines the mode; in safe mode the paymaster must be staked and the TIMESTAMP verdict tested live; in unsafe mode, document the accepted deviation.
- **Deliverable:** `ERC7562_COMPATIBILITY_REPORT.md`

### B8 — No live EntryPoint round-trip

- **Status:** PARTIALLY RESOLVED — interface-ready, round-trip NOT done, cannot be claimed
- **Original blocker:** EntryPoint v0.7.0 found on Atlantic, but no live UserOperation executed.
- **Root cause:** No bundler, no deployment, no funded account yet.
- **Evidence:** Live EntryPoint verified by selector-presence check against its bytecode: **11/11 canonical v0.7 selectors present** (`handleOps`, `getNonce`, `getUserOpHash`, `getSenderAddress`, `depositTo`, `balanceOf`, `getDepositInfo`, `addStake`, `unlockStake`, `withdrawStake`, `withdrawTo`); `simulateValidation`/`simulateHandleOp` correctly absent — they live in `EntryPointSimulations` in canonical v0.7 (confirmed against `@account-abstraction/contracts@0.7.0` artifacts). Local interfaces match canonical v0.7; v0.7 packing verified consistent on both sides (paymaster `_parseUserOp` ↔ SDK `encodePaymasterAndData`/`packUserOperation`, 84-byte `paymasterAndData`); validation/postOp gas fits the 300k/500k floors (worst measured 218,488 / 436,706); deposit/stake/withdraw flows exist in the paymaster. `UserOperationEvent` logs over the last 500 blocks = 0 (correct topic `0x49628fd1…1419f`; the public RPC rejects log ranges ≥1,000 blocks).
- **New P0 SDK bug found in this phase (NOT fixed — reported, code untouched):** `sdk/src/userOp.ts:326–327,348–349` and `config.ts` use **100,000/50,000 estimation placeholders and fallbacks**, below the paymaster's enforced 300,000/500,000 floors — estimation would fail (validation alone needs 155k–218k gas) and any fallback submission would be rejected with `PmVerificationGasTooLow`/`PmPostOpGasTooLow`. Fix required before the first live UserOp. Also: local `IEntryPointV07.sol` lacks `getDepositInfo` (needed to verify stake on-chain — use viem's ABI or extend the interface); no account factory ships with the project (must deploy e.g. SimpleAccountFactory on Atlantic); no `EntryPointSimulations` deployment on Atlantic is known.
- **Code changes:** None.
- **Test results:** `forge build` exit 0; full `forge test` 434 passed / 0 failed / 2 skipped (Sergeant 3's run); coordinator's independent run confirms 434/0/2.
- **Remaining risk:** No live ERC-4337 compatibility is claimed anywhere; the 12-step round-trip procedure is written for Phase 2 with explicit pass criteria and the prohibition on direct-`handleOps` substitution.
- **Next required action:** Fix the SDK gas-estimation placeholders (P0) before any live test; then B2 + B3 + B4 must clear before the round-trip procedure can execute.
- **Deliverable:** `ENTRYPOINT_INTEGRATION_READINESS.md`

### B1 — Official competition link/source

- **Status:** BLOCKED (unchanged)
- **Original blocker:** No official "Gasless Sponsorship competition" verified — only the closed Agent Arena + roadmap items.
- **Evidence:** Fresh web search 2026-12-07 (Phase 8): no official competition exists. "willPay" re-confirmed absent from all official Pharos sources; press confirms native Gas Substitution is testnet-only, mainnet H1 2027, and ERC-4337 Paymaster is the current application-layer path.
- **Next required action:** User provides the official competition link/source, or confirms proceeding as standalone infrastructure with no competition target.

### B2 — Testnet deployer wallet

- **Status:** BLOCKED (unchanged)
- **Original blocker:** No `.env`/key anywhere.
- **Next required action:** User provides a testnet-only wallet through a secure channel (never chat).

### B3 — PHRS funding

- **Status:** BLOCKED (unchanged)
- **Original blocker:** Faucet amount/cooldown still unverified.
- **Evidence:** Budget check from the local build: all 7 contracts ≈ 16.5M gas ≈ 0.0165 PHRS at the live-measured 1 gwei base fee — but live gas prices and bundler acceptance remain unverified.
- **Next required action:** User provides PHRS for the deployer (faucet or transfer).

### B5 + environment blocker — Debug RPC / `forge script` vs public RPC

- **Status:** BLOCKED (unchanged, re-proven)
- **Original blocker:** Public RPC lacks `debug_traceCall` (-32012). New environment blocker found in Phase 8: `forge script` cannot run against the public Atlantic RPC — the node rejects block-identifier *objects* (`{"blockHash": "0x…"}`) with `PARAM_VERIFY_ERROR: failed to parse block hash or number` (re-proven with raw curl; `"latest"` works). Foundry's fork setup queries the sender nonce with a block-hash object, so even an empty script dies before `run()`; `anvil --fork-url` fails identically at genesis. The gate's own live checks are unaffected (string tags only, proven by the live tests).
- **Next required action:** User provides an alternate Atlantic RPC endpoint / account key (Alchemy/ZAN/Nirvana) that exposes a Debug API and accepts block-hash objects. No URL was invented.

### Deployment size & gas (local build, unchanged)

Paymaster 20,023 B / 4,528,799 gas; Registry 16,375 B / 3,621,615; NFT 7,921 B / 1,922,047; SelfDefending 8,868 B / 2,046,193; Reservation 7,642 B / 1,805,648; Trust 6,253 B / 1,432,974; Stream 4,585 B / 1,144,632. **Total 73,667 B / 16,501,908 gas.** All under the 24,576 B EIP-170 limit (paymaster tightest, 4,553 B margin). `SponsorshipPolicy` is a library; the two `I*` files are interfaces. Live block gas limit is 1,000,000,000. **Doc drift to fix:** paymaster grew to 4,528,799 gas / 20,023 B (was 4,252,480 / 19,822 B in `docs/GAS_REPORT.md`) — consistent with the Phase 7.2 Check 9 fix; the gas report's paymaster figure should be updated, as should the `docs/BUNDLER.md` §5.1 block-gas-limit placeholder (80,000,000 → measured 1,000,000,000).

---

## Remaining known limitations (unchanged from Phase 7.2, still open)

- SDK has no reservation/trust client (MEDIUM) — the race-closing benefit is unreachable through the SDK today.
- Trust unwired into paymaster (by design) — a `Denied` target still settles on-chain; wiring needs explicit approval.
- Optimizer staleness signal: no `asOf` on inputs; safe today (no caching), fragile if an adapter ever caches.
- `catch { cancelled = false; }` on stream-controller reads (LOW) and the controller-repoint edge (from R-1): documented, contrived preconditions only.
- PostOp floor headroom 17% on the worst path — re-measure + raise floor and reserve together if `postOp` gets more expensive.
- No indexer; live dashboard mode untested.
- The safety gate trusts the RPC it is pointed at (a malicious RPC could fake responses — codehash checks raise the bar but don't remove it; use a trusted endpoint for real deployment); no private-key handling exists yet by design.

## New findings in Phase 8.1 (not in the Phase 8 blocker list)

1. **P0 SDK bug (B8):** gas-estimation placeholders 100,000/50,000 in `sdk/src/userOp.ts` + `config.ts` are below the paymaster's enforced 300,000/500,000 floors. Must be fixed before the first live UserOp.
2. **Two real bugs found and fixed during the anvil rehearsal (B10):** gate live-read source mismatch (documented in runbook); deployment-record rewrite wiping `policyId`/`entryPointDepositWei` (fixed with field preservation, re-verified by round-trip).
3. **Atlantic EVM is AntChainBase, not stock Cancun:** PUSH0 ✓, TSTORE/TLOAD ✓, MCOPY ✗, SELFDESTRUCT/CALLCODE ✗ (live evidence).
4. **Rundler licence discrepancy:** ethereum.org lists LGPL-3.0; `docs/BUNDLER.md` §5 says Apache-2.0 — verify at install time.
5. **`eth_estimateGas` uplift ~1.272×** over the standard intrinsic-gas model on minimal probes — opcode-validity only, not exact costing.

## Deployment blockers — final list (what is needed from the user)

| # | Blocker | Needed from user |
|---|---|---|
| B1 | Official competition link/source | Official link, or confirmation to proceed standalone |
| B2 | Testnet deployer wallet | Testnet-only wallet via a secure channel (never chat) |
| B3 | PHRS funding | PHRS for the deployer (faucet or transfer) |
| B4/B5 | Bundler + Debug RPC | Decision to self-host Rundler (unsafe/private-mempool mode, trusted-app UserOps only) + an alternate Atlantic RPC account key with Debug API and block-hash-object support |
| B6 | PUSH0 live confirmation | Blocked on B2 + B3 (probe P1 written, not executed) |
| B7 | ERC-1155 live proof | Blocked on B2 + B3 (probe P2 written, not executed) |
| B8 | Live EntryPoint round-trip | Blocked on B2 + B3 + B4; plus the P0 SDK gas-estimation fix |
| B9 | ERC-7562 safe-mode verdict | Blocked on B4 (live bundler test); paymaster must be staked in safe mode |
| B14 | Git backup | Remote URL for backup (or approval to create one) |

## Verdict

Phase 8.1 is complete. **B14 and B10 are FIXED AND VERIFIED. B6 is VERIFIED COMPATIBLE in simulation. B7, B9, and B8 are PARTIALLY RESOLVED. B1, B2, B3, B4/B5 remain BLOCKED.** The project is now technically ready to attempt a future Atlantic Testnet deployment **except** for the user-supplied inputs above and the P0 SDK gas-estimation fix. No deployment was performed, no transaction was sent, no private key was used or requested, no security control was weakened, and no live Pharos testnet evidence exists for anything in this report beyond the read-only RPC probes documented above. All verification is local (Foundry, vitest, anvil, generated ABIs) or clearly labelled read-only RPC evidence.

## Deliverables produced in Phase 8.1

- `PHASE_8_1_GIT_SAFETY_REPORT.md`
- `PUSH0_COMPATIBILITY_REPORT.md`
- `ERC1155_COMPATIBILITY_REPORT.md`
- `BUNDLER_COMPATIBILITY_MATRIX.md`
- `DEBUG_RPC_REQUIREMENTS.md`
- `ATLANTIC_BUNDLER_FEASIBILITY.md`
- `ERC7562_COMPATIBILITY_REPORT.md`
- `ENTRYPOINT_INTEGRATION_READINESS.md`
- `scripts/GasPassDeployBase.s.sol`, `scripts/DeployGasPass.s.sol`, `scripts/ConfigureGasPass.s.sol`, `scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`
- `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`
- `deployments/atlantic-testnet.json` (template, all deployment fields null)
- `probe/` (PUSH0 / ERC-1155 / ERC-721 probe contracts + procedures P1/P2, not executed)
- `PHASE_8_1_REMEDIATION_REPORT.md` (this file)
