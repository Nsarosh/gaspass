# Atlantic Bundler Feasibility — Pharos Atlantic Testnet (Phase 8.1, Sergeant 3)

**Date:** 2026-12-07 · **Scope:** audit + research + read-only RPC verification. No deployment, no transactions, no private keys.
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689). Mainnet strictly prohibited.
**Blockers addressed:** B4 (no public bundler), B5 (no `debug_traceCall`).
**Companion docs:** `BUNDLER_COMPATIBILITY_MATRIX.md`, `DEBUG_RPC_REQUIREMENTS.md`, `ERC7562_COMPATIBILITY_REPORT.md`, `ENTRYPOINT_INTEGRATION_READINESS.md`.

---

## 1. Feasibility verdict

| Mode | Verdict |
|---|---|
| **Safe-mode bundler** (ERC-7562 enforced by JS-tracer simulation) | **NOT FEASIBLE on any currently known endpoint.** Both Rundler and Alto require `debug_traceCall` with a JavaScript tracer; Pharos documents `callTracer`-only support, the public RPC exposes no debug method at all (`-32012`, re-proven live), and no alternative endpoint has been probed. |
| **Unsafe / private-mempool bundler** (Rundler `ENABLE_UNSAFE_FALLBACK=true`, Alto `--safe-mode false`, UserOps only from the project's own trusted app) | **FEASIBLE, with conditions.** All other node methods the bundlers need are ordinary `eth_*` surface that Pharos serves. This is the only bundler mode supportable today, and it is sufficient for a testnet demo / integration test — it is **not** a public-mempool design and must never be presented as one. |
| **Hosted public bundler** (point the SDK at someone else's endpoint) | **DOES NOT EXIST.** No public ERC-4337 bundler for Atlantic was found in any source checked (`docs/BUNDLER.md` §2, re-confirmed by the absence of any new evidence in this phase). |
| **Direct `handleOps` as the delivery path** | **NOT RECOMMENDED.** Possible as a one-off diagnostic, never as the delivery path (bypasses simulation, estimation, reputation; see `ENTRYPOINT_INTEGRATION_READINESS.md` §7). |

**Bottom line:** the project can run its own bundler on Atlantic today, but only by consciously operating it as a private, trusted-source-only service in unsafe mode. Safe mode is blocked on a single missing capability (JS-tracer `debug_traceCall`) that no known endpoint provides.

---

## 2. Decision tree

```
Is there a public Atlantic bundler?
  └─ NO (verified absent, docs/BUNDLER.md §2) → self-host.
     └─ Does any endpoint answer debug_traceCall with a JS tracer?
        ├─ YES (probe in DEBUG_RPC_REQUIREMENTS.md §6) → run Rundler v0.10.1 in SAFE mode.
        │    └─ Submit GasPass UserOp → if the tracer accepts the validation path,
        │       safe mode works. If it rejects (TIMESTAMP / storage — see ERC7562 report),
        │       stake the paymaster and re-test; do NOT strip security checks.
        ├─ NO, but an endpoint answers debug_traceCall with callTracer only
        │    → bundler CANNOT use it for simulation. Fall through to unsafe mode.
        └─ NO endpoint at all (today's position)
             └─ Run Rundler in UNSAFE-FALLBACK mode as a PRIVATE mempool:
                UserOps only from the project's own app/SDK; builder key
                testnet-only; monitor every bundle; re-test safe mode the
                day a JS-tracer endpoint appears.
```

---

## 3. What is already in place (no work needed)

- **EntryPoint v0.7.0 live** at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (16,035 B, re-verified live 2026-12-07; all 11 checked selectors present in bytecode — corrected Phase 8.3 from "12", Phase 8.2 finding N3; `simulateValidation` is correctly absent, it lives in `EntryPointSimulations` — see `ENTRYPOINT_INTEGRATION_READINESS.md` §2).
- **SenderCreator live** (451 B, re-verified live).
- **Chain live and producing blocks** (block ~34,121,680 at probe; base fee 1 gwei; `eth_maxPriorityFeePerGas` 0).
- **SDK bundler client is correct as an interface** (`sdk/src/bundler.ts`: `eth_supportedEntryPoints`, `eth_estimateUserOperationGas`, `eth_sendUserOperation`, `eth_getUserOperationReceipt`; never invents a URL, never falls back to `handleOps`).
- **Contracts compile and the full test suite passes locally:** `forge build` exit 0; `forge test` — **434 passed, 0 failed, 2 skipped, 23 suites, 256.09 s** (run 2026-12-07 in this phase, Foundry 1.10.1). This is a local result only; it proves nothing about Atlantic.
- **EntryPoint idle recently:** 0 `UserOperationEvent` logs in the last 500 blocks — no competing bundler activity to interfere with, and no live UserOp traffic to learn from.

---

## 4. Gaps that must close before a bundler runs (ordered)

| # | Gap | Status | Closes when |
|---|---|---|---|
| G1 | Debug-API endpoint (JS tracer for safe mode; any debug at all for unsafe-mode simulation quality) | ❌ None known | An endpoint passes the §6 probe (Alchemy first), or a self-hosted node passes the JS-tracer probe |
| G2 | Per-transaction gas limit | ❌ **UNMEASURED** | A real (authorized, funded) bundle/tx test steps the gas limit upward to the first rejection — see `BUNDLER_COMPATIBILITY_MATRIX.md` §2.2. Until then `transaction_gas_limit` in the chain spec stays unfilled and bundle gas stays capped at the interim 10M ceiling |
| G3 | Paymaster stake for ERC-7562 (default min stake 1 ETH-equivalent, min unstake delay 1 day in Rundler v0.10.0 defaults) | ❌ No deployment, no stake | Paymaster deployed + funded + staked via `addStake`; see `ERC7562_COMPATIBILITY_REPORT.md` §5. Note the faucet economics: if the faucet yields ~0.2 PHRS/24 h (unverified third-party figure), accumulating a 1-PHRS stake takes days of claims — verify the faucet first (B16) |
| G4 | SDK estimation placeholders below paymaster floors (100k/50k vs 300k/500k) | ❌ Code finding, fix required | `sdk/src/userOp.ts` placeholders and fallbacks raised to ≥ 300,000 / 500,000 (see `ENTRYPOINT_INTEGRATION_READINESS.md` §6) |
| G5 | Builder (bundle-submitter) key + PHRS funding | ❌ No wallet/funding (B2/B3) | Testnet-only builder key funded from the faucet; never a mainnet or prize key |
| G6 | Deployment scripts (B10) + deployer wallet + PHRS (B2/B3) | ❌ `scripts/` empty | Phase 8 deployment work (outside this phase) |
| G7 | PUSH0 (B6) + ERC-1155 (B7) live proofs | ❌ Unverified | Minimal live probes on Atlantic before the full deploy |
| G8 | Self-hosted node, if pursued | ❌ Unproven, heavy (32 cores / 256 GB / 5 TB) | Only if G1 fails everywhere *and* safe mode is required |

**None of G1–G8 is closed by this report.** This report establishes exactly which of them are blockers, which are measurements, and which are code fixes — it does not claim any of them done.

---

## 5. Pharos-specific feasibility risks (beyond the debug API)

1. **Charge-by-`gas_limit` economics.** On Pharos the sponsor is charged the full declared `gas_limit`, not gas used. The bundler is reimbursed by the EntryPoint per ERC-4337 settlement, but the *paymaster's* exposure per UserOp is the limit. Consequences: (a) the SDK must never pad estimates (it doesn't — verified); (b) policy `maxGasPerTx` must admit the bundler's estimated limits or every op is rejected at validation; (c) the first live bundle must **measure** paymaster charge vs bundler reimbursement and confirm they match ERC-4337 expectations on this chain (`docs/BUNDLER.md` §6.1 open item). A mismatch here is a standing economic risk, not a config detail.
2. **Gas-price behaviour.** Base fee measured flat at 1 gwei with zero rewards and empty blocks; `eth_gasPrice` returns 10 gwei while `eth_maxPriorityFeePerGas` returns 0. A bundler's fee estimation (Rundler's priority-fee oracle, `base_fee_accept_percent` 50 default) has never been exercised against Atlantic's fee market. Watch the first bundles for systematic over- or under-pricing.
3. **Rate limits.** Public RPC: 500 req / 5 min, max 64 pending txs per address. A bundler polling + simulating against the public RPC would burn the budget — another reason the bundler must point at a dedicated endpoint, and under load at more than one builder address.
4. **No alt-mempool redundancy.** With no other bundlers on Atlantic, the project's bundler is a private mempool. If it is down, no UserOp is included. For any demo that must not fail on bundler downtime, plan a second instance (or a documented direct-`handleOps` diagnostic fallback — never as the delivery path).
5. **Block time / finality for the validity window.** `validationData.validUntil` (design: 900 s) must survive bundler queueing on Atlantic. Atlantic's average block time is not a documented constant — measure inclusion latency in the live test before fixing the window. Rundler rejects ops whose `validUntil` is < 60 s away.
6. **Parallel execution / MCP.** Pharos executes transactions in parallel with multi-concurrent proposers. No evidence was found that this affects ERC-4337 validation semantics, but bundle-transaction ordering assumptions that hold on sequential chains should not be assumed here — another reason the live round-trip, not reasoning, is the proof.
7. **EVM version / hardfork undocumented.** No official statement of Atlantic's EVM version. PUSH0 (B6) is the sharp edge: 1,450 PUSH0 opcodes across the compiled contracts. The bundler test cannot proceed to a full deploy until the PUSH0 probe passes.

---

## 6. Recommended setup (test-only, private mempool)

Rundler v0.10.1, Docker, unsafe-fallback mode — full compose in `BUNDLER_COMPATIBILITY_MATRIX.md` §5. Summary of the non-obvious choices:

- `NODE_HTTP`: a dedicated endpoint (Alchemy first candidate). **Never** the public RPC.
- `DISABLE_ENTRY_POINT_V0_6=true`: Atlantic's canonical EntryPoint is v0.7.0 only.
- `ENABLE_UNSAFE_FALLBACK=true`: **required on Pharos today**; label it in the deployment record as a conscious weakening, acceptable only because the mempool is private and all UserOps come from the project's own app.
- `MIN_STAKE_VALUE=0`, `MIN_UNSTAKE_DELAY=0`, `POOL_CHAIN_POLL_INTERVAL_MILLIS=1000`, `chain_history_size = 1`: **test-only**; remove before any production use (the Jovay tutorial's own production note says so). With them removed, the paymaster must be staked (G3).
- `BUILDER_MAX_BUNDLE_EXECUTION_GAS=10000000`: interim cap until G2 is measured.
- Builder key: testnet-only, faucet-funded; the bundler pays bundle gas up front and is reimbursed from paymaster/account deposits.

Smoke tests after start (all read-only against the bundler):

```bash
curl -s http://localhost:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'
# must return ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]
curl -s http://localhost:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
# must return 0xa8231 (688689)
```

---

## 7. Feasibility test plan (Phase 2 — not run in this phase)

| Step | What it proves | Pass criterion |
|---|---|---|
| T1 | Debug-API endpoint probe (§6 of `DEBUG_RPC_REQUIREMENTS.md`) | JS tracer answers, or a definitive "not supported" error is recorded |
| T2 | Rundler starts, serves `eth_supportedEntryPoints` / `eth_chainId` | Returns canonical EntryPoint + `0xa8231` |
| T3 | `eth_estimateUserOperationGas` for a GasPass UserOp (after the SDK placeholder fix, G4) | Returns estimates with pm limits ≥ 300k/500k; no AA33/AA23 during simulation |
| T4 | Full round-trip: account via SenderCreator → UserOp via Rundler → `handleOps` → `postOp` → receipt | Receipt `success=true`; `SpendSettled` event present; `UserOperationEvent.actualGasCost` reconciles with the settled ledgers |
| T5 | Per-tx gas limit measurement (G2) | Boundary found by stepped gas limits; `transaction_gas_limit` filled from it |
| T6 | Charge vs reimbursement measurement (§5.1) | Paymaster deposit delta vs bundler reimbursement recorded on a real bundle + on a reverting UserOp |
| T7 | Inclusion latency measurement | P50/P95 submit→inclusion latency; `validUntil` window confirmed adequate |
| T8 | Safe-mode re-test (only if T1 found a JS tracer) | GasPass UserOp accepted or rejected with the tracer's exact verdict recorded |

**No live ERC-4337 compatibility is claimed until T4 passes.** T4 in unsafe mode proves the on-chain path + the bundler transport; it does not prove safe-mode compliance.

---

## 8. Sources

- Live probes 2026-12-07 (this phase): chain ID, block gas limit 1e9, base fee 1 gwei, `eth_gasPrice` 10 gwei, `debug_traceCall` `-32012`, EntryPoint/SenderCreator code sizes, 0 `UserOperationEvent` logs in 500 blocks.
- `forge build` exit 0; `forge test` **434 passed, 0 failed, 2 skipped, 23 suites, 256.09 s** (this phase, Foundry 1.10.1, local only).
- `docs/BUNDLER.md`, `docs/PHAROS_COMPATIBILITY.md`, `docs/GAS_REPORT.md`, `PHASE_8_READINESS_AUDIT.md`, `PHASE_7_2_REMEDIATION_REPORT.md`.
- Rundler v0.10.0 release notes (#1193 transaction gas limit; #1215 min unstake delay 1 day); Rundler CLI defaults (DeepWiki); Pimlico Alto self-host guide.
