# Phase 8.5.1 — Open Blockers (DESIGN ONLY)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** Design analysis only. No contract was modified, no transaction was broadcast, no PHRS was spent, no private key was used. Statuses are as of 2026-12-07, HEAD `3dc597a`.
- **Numbering:** follows `PHASE_8_6_OPEN_BLOCKERS.md` (B-DEBUG-1, B-BUNDLER-1, …) so this document merges cleanly into it. Two new blockers are added here: **B-MED1** (this phase) and **B-GAS** (floor convention / 700k decision).
- **Companion documents:** `PHASE_8_5_1_ESCROW_DESIGN.md`, `PHASE_8_5_1_OPTIONS_COMPARISON.md`, `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md`, `PHASE_8_5_1_IMPLEMENTATION_PLAN.md`.

## B-DEBUG-1 — No JS-tracer Debug-API endpoint (safe-mode gate) — BLOCKED, last free lead CLOSED

- **What is blocked:** ERC-7562 safe-mode bundling (T13 live verdict). Both candidate bundlers (Rundler v0.11.0, Alto) enforce validation rules with a JavaScript tracer passed to `debug_traceCall`; no known Atlantic endpoint accepts one.
- **New result (parent-supplied, 2026-12-07 — NOT yet in any repo record; see the provenance note below):** the ZAN endpoint (`api.zan.top`, Pharos Atlantic) answers standard RPC and `debug_traceCall` with `callTracer`, but **rejects JavaScript tracers with "invalid tracer type" (`PARAM_VERIFY_ERROR`, -32602)** and **rejects EIP-1898 block-hash objects**. ZAN was the last free lead; it is now closed for safe mode. (The block-hash rejection also means ZAN does not unblock B-FORGE.)
- **Probe evidence summary (parent-supplied, 2026-12-07):** `eth_chainId` returned `0xa8231` (= 688689, correct Atlantic chain); `eth_blockNumber` live; `eth_getBlockByNumber` (latest) returned full block data (block gas limit `0x3b9aca00` = 1,000,000,000; base fee `0x3b9aca00` = 1 gwei); `debug_traceCall` with `callTracer` returned a trace result; `debug_traceCall` with a JS tracer (`{data: {}, fault: function(log) {}, step: function(log) {}, result: function(ctx) { return {}; }}`) returned error `-32602 PARAM_VERIFY_ERROR: invalid tracer type`; `eth_getBlockByNumber` with a `{"blockHash": "0x…"}` object returned error `-32602 PARAM_VERIFY_ERROR: failed to parse block hash or number`; `eth_estimateGas` worked (`0x8164` = 33,124).
- **Provenance gap (must be closed before this result is cited as verified):** no file, log, or report in the repo records the ZAN probe — the latest repo state (HEAD `3dc597a`, Phase 8.6) still lists ZAN as UNVERIFIED/unprobed and names the probe as the next action requiring user credentials. The repo record must be updated with probe evidence (endpoint URL, key scope, traceIds, raw request/response) before the result can be cited as verified. Likewise the "ZAN rejects EIP-1898 block-hash objects" leg: the repo's `PARAM_VERIFY_ERROR` evidence (B-FORGE) is for the *public* RPC, not ZAN. **Repo action:** update `PHASE_8_6_OPEN_BLOCKERS.md` B-DEBUG-1 and `PHASE_8_6_DEBUG_API_REPORT.md` §2.2 with the ZAN probe evidence once supplied; until then the repo contradicts this draft.
- **What unblocks it:** a Debug-API endpoint that accepts a JS tracer. Remaining options, none verified: (a) a *paid* endpoint — but Alchemy's own docs list only `callTracer`/`prestateTracer` for `debug_traceCall` even on paid tiers, so paid Alchemy likely does NOT unblock this either and must be verified before any spend; (b) a self-hosted Pharos node with debug APIs — unverified whether Pharos node software supports JS tracers at all (the public node's callTracer-only behaviour is evidence against); (c) a bundler-side workaround — Alto is TypeScript-patchable, but a custom tracer shim still needs `debug_traceCall` with *some* tracer the node accepts, and a `callTracer`-only shim cannot enforce the JS-tracer rules, so this would be a documented weakening, not safe mode.
- **Who must act:** user (any budget decision for a paid endpoint; a self-hosted node needs user box access) + agent (verify (a)/(b) before money or effort is spent). **Do not spend on Alchemy PAYG/Enterprise on the assumption it has a JS tracer — verify first.**

## B-T13 — Live safe-mode verdict — BLOCKED

- **What is blocked:** any claim of ERC-7562 safe-mode compliance (re-audit verdict condition; 8.5-MED-1 code+docs closed, compliance claim still open).
- **What unblocks it:** B-DEBUG-1 resolved (a JS-tracer endpoint) + B-WALLET + B-PHRS + a live bundler run (B-BUNDLER-1 self-host path).
- **Who must act:** agent (run the live tracer verification once the three inputs clear).

## B-BUNDLER-1 — No public ERC-4337 bundler for Atlantic — VERIFIED does not exist

- **What is blocked:** nothing at deploy time, but no UserOp round-trip is possible without a self-hosted bundler.
- **What unblocks it:** self-host Rundler **v0.11.0** (stable; EP v0.6–v0.9 per release notes + arch doc — pin moved from v0.10.1 in Phase 8.6) on the user's box, in unsafe/private-mempool mode until B-DEBUG-1 clears (`ENABLE_UNSAFE_FALLBACK=true`; Alto `--safe-mode false` is the alternative). Unsafe mode is a conscious, documented weakening for trusted-app UserOps only, not a production solution.
- **Who must act:** agent (install) once the Debug-API question is settled; user (box access).

## B-COMP — Official competition link / source not verified — BLOCKED

- **What is blocked:** knowing what is actually being submitted to (deadline, judging, submission format). Phase 8 fresh web search (2026-12-07) found no official "Gasless Sponsorship competition" — only the closed Agent Arena + roadmap items.
- **What unblocks it:** user supplies the official competition link/source, or confirms proceeding as standalone infrastructure with no competition target.
- **Who must act:** user.

## B-WALLET — Testnet-only deployer wallet not provided — BLOCKED

- **What is blocked:** every on-chain step (deploy, fund, stake, allowlist, flag flip, live round-trip).
- **What unblocks it:** user provides a testnet-only wallet via a secure channel, never in chat. No `.env`/key exists anywhere in the repo (verified Phase 8.1; unchanged).
- **Who must act:** user.

## B-PHRS — PHRS funding not provided — BLOCKED

- **What is blocked:** deployment + staking + builder float. Deployment plan needs ≈ **1.0165 PHRS floor** (0.0165 deploy + ≥1 PHRS stake); realistic need **~1.1–1.5 PHRS** including deposit + builder float (the task's figure; the 8.6 record says the same floor).
- **What unblocks it:** faucet accumulation (B-FAUCET-1: official faucet amount unverified from any official source; best-corroborated third-party figure 0.2 PHRS/24 h → ~6 days of claims for ~1.2 PHRS, thin margin; conflicting older figure 0.01 PHRS/12 h would make $0 funding effectively insufficient at ~51 days) or a transfer/budget decision by the user.
- **Who must act:** user (browser read of the faucet portal + daily claims, or a funding decision).

## B-GIT — Git remote URL not provided — BLOCKED (backup only, not a deploy gate)

- **What is blocked:** off-machine backup of the local commits (HEAD `3dc597a`; no remote configured; nothing pushed).
- **What unblocks it:** user provides a remote URL (or approval to create one); then push.
- **Who must act:** user.

## B-ERC1155 — ERC-1155 live mint / transfer / burn unproven — UNVERIFIED

- **What is blocked:** the entitlement-token leg of live sponsorship (the paymaster reads `balanceOf`/`tokenExpiry`; nothing on Atlantic has proven a GasPassNFT mint → transfer → burn round-trip). Runbook §8.6 checklist exists but is unexecuted.
- **What unblocks it:** after deploy, execute the runbook §8.6 checklist live (verify deployed GasPassNFT address + codehash, mint, transfer, expiry/burn) with B-WALLET + B-PHRS.
- **Who must act:** agent (execute + record) once wallet + PHRS clear.

## B-ROUNDTRIP — No live EntryPoint round-trip — BLOCKED

- **What is blocked:** end-to-end proof that a sponsored UserOp lands on Atlantic (deploy → fund → stake → allowlist → bundler → UserOp → settlement).
- **What unblocks it:** B-WALLET + B-PHRS + B-BUNDLER-1 (self-hosted bundler) + B-LEGACY (flag flip, if the 116-byte path is used) — and B-DEBUG-1 for the safe-mode variant of the round-trip.
- **Who must act:** agent (execute) once the inputs clear.

## B-LEGACY — Legacy 84-byte `paymasterData` flag flip — BLOCKED (deployment-time)

- **What is blocked:** retiring the legacy TIMESTAMP path. While `legacyPaymasterDataAllowed == true` (default), the legacy path at `GasPassPaymaster.sol:1715` (`validUntil = block.timestamp + validityWindow`) is live. (Note: the 8.6 blockers cite this as `:1432` — stale; correct is `:1715`. See `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5h H-8.)
- **What unblocks it:** an on-chain owner transaction after deployment, per runbook §8.2: `setLegacyPaymasterDataAllowed(false)`, then verify `false` + a legacy op reverts `InvalidPaymasterData`.
- **Who must act:** agent (runbook step) + user (owner tx after deploy; the owner key should be the multisig/timelock from `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5g).

## B-FORGE — `forge script` cannot run against the public Atlantic RPC — BLOCKED

- **What is blocked:** scripted deployment/funding/verification against the public RPC. The node rejects block-identifier objects (`{"blockHash": "0x…"}`) with `PARAM_VERIFY_ERROR: failed to parse block hash or number` (re-proven with raw curl, `eth_getBlockByNumber` id=18); Foundry's fork setup queries the sender nonce with a block-hash object, so even an empty script dies before `run()`; `anvil --fork-url` fails identically.
- **What unblocks it:** an alternate Atlantic RPC endpoint that accepts block-hash objects. ZAN does **not** unblock this (per the parent-supplied probe result it also rejects block-hash objects); Alchemy is the next candidate to probe.
- **Who must act:** user (credentials for the alternate endpoint) + agent (probe).

## B-MED1 — 8.5.1-MED-1 must be fixed before the final submission — IN DESIGN (this phase), user order

- **What is blocked:** the final submission. User order 2026-12-07 ~23:02 Dhaka: MED-1 MUST be fixed before the final submission — do NOT submit without fixing it. (Re-audit verdict condition 1; finding: without per-policy escrow, a single allowlisted — compromised or mistakenly approved — sponsor can drain the entire shared deposit; the only bound, defender caps, defaults to OFF.)
- **What unblocks it:** this design phase (escrow design analysis) → **user approval of the design** → implementation pass (per-policy escrow option A or B, or a mandatory non-zero defender cap) → fresh independent re-verification of the fix.
- **Who must act:** agent (design, now complete) + **user (approve the design before any implementation begins)**.

## B-GAS — PostOp floor convention + 700k decision — DECISION NEEDED (this phase)

- **What is blocked:** an honest headroom claim. Under the canonical floor-relative convention the 650k floor gives **9.21%**, below the project's own ≥10% bar; the "10.1% clears the bar" claim is false (see `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b). Also unmeasured: live-accrual / no-checkpoint postOp regimes (8.4 numbers 536,308 / 505,761 + ~19k growth ≈ 555k / 525k, arithmetic not measurement) and the per-transaction gas limit (bracketed 36.10M–37.13M in Phase 8.6, still unmeasured live).
- **What unblocks it:** coordinator decision — raise to 700k (full constant list in `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b-b3) OR keep 650k and formally retire/lower the ≥10% bar with a recorded decision; re-measure both unmeasured regimes before any deployment.
- **Who must act:** coordinator/user (decision); agent (re-measurement once live access exists).

## Summary table

| Blocker | Status | Owner |
|---|---|---|
| B-DEBUG-1 (JS-tracer Debug API) | BLOCKED — last free lead (ZAN) closed | User (budget) + agent (verify) |
| B-T13 (live safe-mode verdict) | BLOCKED — needs B-DEBUG-1 + wallet + PHRS | Agent |
| B-BUNDLER-1 (no public bundler) | VERIFIED does not exist — self-host Rundler v0.11.0 | Agent (+ user box access) |
| B-COMP (competition link) | BLOCKED | User |
| B-WALLET (testnet wallet) | BLOCKED | User |
| B-PHRS (PHRS funding) | BLOCKED | User |
| B-GIT (git remote) | BLOCKED (backup only) | User |
| B-ERC1155 (live mint/transfer/burn) | UNVERIFIED | Agent (after deploy) |
| B-ROUNDTRIP (live EntryPoint round-trip) | BLOCKED | Agent (after inputs clear) |
| B-LEGACY (84-byte flag flip) | BLOCKED (deployment-time) | Agent + user |
| B-FORGE (`forge script` vs public RPC) | BLOCKED — ZAN does not unblock it | User (credentials) + agent (probe) |
| B-MED1 (MED-1 fix before submission) | IN DESIGN — this phase complete, **user approval needed** | User (approve design) + agent (implement) |
| B-GAS (floor convention + 700k decision) | DECISION NEEDED | Coordinator/user |

---
*End of Phase 8.5.1 open blockers — DESIGN ONLY. No contract was modified, no transaction was broadcast, no PHRS was spent.*
