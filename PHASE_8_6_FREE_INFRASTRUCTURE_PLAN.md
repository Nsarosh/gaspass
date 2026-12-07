# Phase 8.6 — Free Infrastructure Plan

**Project:** GasPass — Pharos Atlantic Testnet (chain ID 688689) only
**Date:** 2026-12-07
**Budget:** STRICTLY $0 / ৳0 — $0 spent this phase. No paid APIs, subscriptions, credits or services. No Mainnet. No deployment. No broadcast transactions. No wallet imports or private keys. No PHRS purchases.
**Repo state:** HEAD `05b7aef` (Phase 8.5 re-audit, CONDITIONAL PASS). No application source modified.
**Status key:** VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / BLOCKED.
**Companion reports:** `PHASE_8_6_RPC_VALIDATION.md`, `PHASE_8_6_BUNDLER_COMPATIBILITY.md`, `PHASE_8_6_DEBUG_API_REPORT.md`, `PHASE_8_6_OPEN_BLOCKERS.md`. Sergeant source reports: `phase86/PHASE_8_6_SERGEANT_1_RPC_VALIDATION.md`, `PHASE_8_6_SERGEANT_2_FREE_BUNDLER_REPORT.md`, `PHASE_8_6_FREE_INFRASTRUCTURE_VALIDATION.md`.

---

## 0. Executive summary

The Phase 8.5 gate passes (re-audit verdict CONDITIONAL PASS, no unresolved Critical/High — verified from the files). The free infrastructure picture was re-probed fresh on 2026-12-07 ~17:00 UTC and is now precise:

- **Standard RPC works free and is fully verified:** the public Atlantic RPC answers every standard `eth_*` method probed (chain ID 688689, EntryPoint v0.7.0 code 16,035 B, block gas limit 1,000,000,000, base fee 1 gwei), and the per-transaction gas limit is now **bracketed (36,103,533 , ~37,130,000]** as an estimation ceiling — no longer "UNMEASURED".
- **A free bundler does not exist:** no hosted ERC-4337 bundler serves Pharos Atlantic at any tier (Pimlico 0 hits, Alchemy no Pharos, Stackup archived, Voltaire repo 404, public RPC serves no bundler methods — all verified fresh).
- **Self-hosted bundling is feasible at $0 on hardware the user already runs:** Rundler v0.11.0 (LGPL-3.0/GPL-3.0, EP v0.7 verified, Docker image published) is the recommended default; Alto is the alternative (version conflict unresolved — do not pin).
- **Safe mode is BLOCKED at $0:** no free endpoint is verified to provide `debug_traceCall` with a JavaScript tracer. The public RPC returns `-32012` (fresh traceIds). Alchemy's free tier is **proven** to exclude Debug/Trace APIs by Alchemy's own support docs. The only remaining lead is ZAN — unprobed, needs user credentials, and its free-tier onboarding is unclear (x402 push).
- **Funding is a multi-day accumulation, not a same-day step:** the official faucet's amount is unverified from any official source (portal is JS-rendered, no extractable text). Best-corroborated figure 0.2 PHRS/24 h would fund the plan (~1.0165 PHRS floor) only after ~6 days of claims; a conflicting older figure (0.01 PHRS/12 h) would make it effectively insufficient (~51 days).

**Final verdict: (C) BLOCKED — no safe, fully free infrastructure path is currently available.** The block is narrow and specific: it hinges on one unprobed lead (the ZAN Debug-API probe) plus the standing gates (testnet wallet, PHRS accumulation, T13 live safe-mode verdict, and the user-ordered 8.5.1-MED-1 fix). If the ZAN probe succeeds, the verdict moves to (B) PARTIALLY READY; with wallet + PHRS + T13 + MED-1 fixed, it moves toward (A) for the free path. Until then, do not promise a $0 safe-mode bundler or a one-day funded deployment.

---

## 1. Component status

| Component | Status | Evidence |
|---|---|---|
| Standard RPC (reads, deployment, dashboard) | **VERIFIED** | Public RPC `atlantic.dplabs-internal.com`: all standard methods probed live 2026-12-07 17:00–17:05 UTC (see `PHASE_8_6_RPC_VALIDATION.md` §4). Chainlist lists exactly 2 RPCs for 688689; the 2nd (Cosmostation) is unreachable (curl rc=52). |
| EntryPoint v0.7.0 live | **VERIFIED** | `eth_getCode` returns 16,035 B bytecode at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, fresh probe. |
| Per-tx gas limit | **PARTIALLY VERIFIED** (bracketed) | Estimation ceiling bracketed (36,103,533 , ~37,130,000] via read-only `eth_estimateGas`. Consensus-limit proof still needs a live tx (out of scope). Conservative `transaction_gas_limit` **35,000,000** can now replace UNMEASURED in the Rundler chain spec. ~60× above GasPass's ~590k worst-case postOp — does not constrain bundler operation. |
| `eth_getLogs` range cap | **VERIFIED** (corrected) | Exactly **1,000 blocks inclusive** (1,000 ✅, 1,001 → `-32602`). Prior "≥1,000 rejected" was imprecise. |
| `eth_estimateGas` uplift | **VERIFIED** (corrected, call-shape-specific) | **1.526×** for the probed call shape (32,053 vs 21,000), not the carried ~1.272×. Do not generalize to all calls. |
| Hosted public bundler | **VERIFIED — does not exist** | Pimlico 0 hits (fresh 44,590-line docs dump), Alchemy no Pharos, Biconomy/ZeroDev/Stackup/Candide/Etherspot no Pharos, public RPC serves no bundler methods. |
| Self-hosted bundler software | **VERIFIED** (free) | Rundler v0.11.0 (LGPL-3.0/GPL-3.0, EP v0.7 verified, Docker `alchemyplatform/rundler:v0.11.0`); Alto GPL-3.0 (version conflict — do not pin); Skandha MIT v2-2.4.6 (EP v0.7 not re-confirmed). |
| Self-hosted bundler at $0 (own box) | **PARTIALLY VERIFIED — feasible** | Software free + commodity hardware sufficient for demo load (no vendor HW minimum published). $0 does NOT buy: a JS-tracer Debug-API RPC, 24/7 free-tier cloud uptime (unverified), or a self-hosted node. |
| Debug API with JS tracer (free) | **BLOCKED** | No free verified endpoint. Public RPC `-32012` (verified fresh, both tracer variants). Alchemy free tier excludes Debug/Trace (official support docs). dRPC free tier excludes debug/trace. GetBlock Atlantic serving confused (1672 vs 688689). |
| ZAN (Debug API lead) | **PARTIALLY VERIFIED lead / UNVERIFIED capability** | Atlantic served (official docs); free tier 150M credits/30 d (official quickstart); `debug_traceCall` priced (80 credits) and NOT in blocked-methods list. Free-tier inclusion of `debug_traceCall` unstated; JS tracer unstated; x402 gateway push makes free-tier onboarding unclear. Needs user credentials to probe. |
| Official faucet existence | **PARTIALLY VERIFIED** | URL corroborated by many independent guides + prior phases; portal returns no extractable text (JS-rendered). Amount/cooldown/current availability UNVERIFIED from any official source. |
| Official faucet sufficiency | **UNVERIFIED** | Best figure 0.2 PHRS/24 h → ~6 days to 1.2 PHRS (floor 1.0165 + thin margin). Conflicting figure 0.01 PHRS/12 h → ~51 days (effectively insufficient). Conflict resolvable only by a live portal read (user action). |
| Testnet deployer wallet | **BLOCKED** | Needs the user, via a secure channel, never chat. |
| PHRS funding (accumulated) | **BLOCKED** | Needs ~6 days of faucet claims (if 0.2/day holds) + wallet. No same-day $0 path. |
| T13 live safe-mode verdict | **BLOCKED** | Needs a Debug-API endpoint + testnet wallet + PHRS. |
| 8.5.1-MED-1 fix (per-policy escrow / mandatory defender cap) | **BLOCKED — user order** | User order 2026-12-07 ~23:02 Dhaka: MUST be fixed before the final submission. Fix pass required; outside Phase 8.6 scope. |
| Competition link / standalone confirmation | **BLOCKED** | Needs the user. |
| Git remote URL | **BLOCKED** | Needs the user. |
| Legacy 84-byte flag flip | **BLOCKED** (deployment-time) | Needs an on-chain owner tx after deploy. |
| `forge script` vs public RPC | **BLOCKED** | Block-hash objects rejected (`-32602 PARAM_VERIFY_ERROR`, re-confirmed). Needs an alternate RPC key — same key as the Debug-API probe. |
| EntryPointSimulations on Atlantic | **UNVERIFIED** | Open since Phase 8.2 §2.8; canonical address not supplied — not guessed. Needs an `eth_getCode` probe. |
| 24/7 free-tier cloud uptime | **UNVERIFIED** | No free-tier cloud offering verified to run a bundler 24/7 at $0; free tiers sleep/cap hours. Feasible only on hardware the user already runs. |

---

## 2. The $0 path as it stands today

What works at $0 right now, without any new credential or payment:

1. **Read and verify everything:** the public RPC serves all standard methods; the dashboard can read live chain state, EntryPoint code, balances, logs (≤1,000-block ranges), and receipts.
2. **Build and test locally:** forge 601/0/2, SDK 142/142, dashboard clean (Phase 8.5.1 fix pass + re-audit, independently re-run three times with exact match).
3. **Self-host a bundler in unsafe-fallback mode, time-boxed, testnet-only:** Rundler v0.11.0 Docker on the user's own box, private mempool, trusted sources only — sufficient for a first UserOp smoke test, nothing more. This is a conscious, documented weakening, never the steady state and never to be presented as one. Safe mode is re-tested the day any endpoint answers `debug_traceCall` with a JS tracer, and unsafe mode is retired that day.
4. **Accumulate PHRS slowly:** if the official faucet pays 0.2/day, ~6 days of daily claims reaches ~1.2 PHRS (floor 1.0165 + thin margin). Start only after a live portal read confirms the amount.

What does **not** work at $0 today: safe-mode bundling (no JS-tracer endpoint), a public bundler, same-day funding, `forge script` against the public RPC, or any live UserOperation through a safe-mode bundler.

---

## 3. Unblocking plan (ordered, cheapest first)

Each step states what it unlocks and what moves the verdict. Nothing here is executed — these are the next actions for the parent/user.

| # | Step | Owner | Unlocks | Verdict effect |
|---|---|---|---|---|
| 1 | **ZAN probe.** User creates a ZAN free account + API key (registration, no payment), hands the key transiently (never in chat). Agent probes Pharos Atlantic `debug_traceCall` with `callTracer` first, then the minimal JS tracer; record exact responses. | User (account) + agent (probe) | The last free Debug-API lead. A JS-tracer success re-opens safe mode; a "tracer not supported" error closes it. | Success → verdict moves to **(B)**. Failure → safe mode has no remaining free lead; only paid Debug API or unsafe mode remain. |
| 2 | **Faucet live check.** User opens https://testnet.pharosnetwork.xyz in a browser session, reads the current claim amount + cooldown from the portal itself, and reports it. That single observation resolves the 0.2 vs 0.01 conflict. Then start daily claims (~6 days at 0.2/day) plus one third-party faucet in parallel. | User (browser) | Funding timeline certainty. | Confirmed 0.2/day → funding path becomes a dated plan (~6 days). Confirmed 0.01/12 h → funding is effectively insufficient at $0; needs a transfer or budget decision. |
| 3 | **Fix 8.5.1-MED-1.** Per-policy escrow (option A or B from `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b)) OR mandatory non-zero defender cap as a deployment step (refuse the first funded deployment while `globalSpendCap == 0`). **User order 2026-12-07 ~23:02 Dhaka: do NOT submit without fixing it.** | Fix pass (agent) + user (decision on escrow vs cap) | Removes the re-audit's one confirmed Medium residual and the user-ordered submission gate. | Required before any final submission, independent of infrastructure. |
| 4 | **Testnet deployer wallet.** User provides a testnet-only wallet via a secure channel (never chat). | User | Deployment, funding receipt, staking. | Unblocks deployment execution. |
| 5 | **Deploy + stake + legacy-flag flip.** Deploy per `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` (safety gate first), stake ≥1 PHRS with ≥24 h unstake delay, flip `setLegacyPaymasterDataAllowed(false)` as a verified deployment step. | Agent (scripts) + user (wallet/PHRS) | Live contracts, stake floors, legacy TIMESTAMP path closed. | Required before the first live UserOp. |
| 6 | **T13 live safe-mode verdict.** With a Debug-API endpoint (step 1) + wallet + PHRS, run the live tracer verification of GasPass validation. | Agent | Safe-mode compliance evidence. | Success → safe-mode bundling verified live; verdict moves toward **(A)** for the free path. Failure → safe mode stays blocked even with an endpoint. |
| 7 | **Competition link / standalone confirmation + git remote URL.** | User | Submission target + repo backup. | Required before any submission claim. |

**If ZAN fails and no budget is approved:** safe mode stays BLOCKED; the only documented path is unsafe/private-mempool mode as a time-boxed testnet integration test — a conscious weakening, not a production solution. A paid Debug API (Alchemy PAYG $0.50/1M CU; `debug_traceCall` = 40 CU + 1,000 CUPS/call) is the cheapest paid alternative, but Alchemy's own reference lists only `callTracer`/`prestateTracer` — the JS-tracer question would still need probing first, even after paying.

---

## 4. What $0 does NOT buy (explicit)

| Item | Why not |
|---|---|
| A JS-tracer Debug-API RPC | No provider's free tier is documented to include `debug_traceCall`, let alone a JS tracer, on any chain — and none at all for Atlantic. Alchemy's free tier excludes Debug/Trace by its own docs; dRPC's free tier excludes debug/trace; GetBlock's debug is Dedicated-Node tier only. |
| A public ERC-4337 bundler for Atlantic | None exists at any tier (verified fresh). |
| 24/7 free-tier cloud uptime | No free-tier cloud offering was verified to run a bundler 24/7 at $0; free tiers sleep/cap hours. |
| A self-hosted Pharos node with JS tracer | Docs say `callTracer`-only where debug is enabled; hardware is 32 cores / 256 GB / 5 TB SSD / 0.5 Gbps — not $0. |
| Same-day PHRS funding | Best case ~6 days of faucet claims; worst case ~51 days. No same-day $0 path exists on the evidence available. |
| `forge script` against the public RPC | Block-hash objects rejected (`-32602 PARAM_VERIFY_ERROR`); needs an alternate RPC key. |
| Safe-mode compliance evidence | T13 needs a Debug-API endpoint + wallet + PHRS; all three are outstanding. |

---

## 5. Corrections folded in from this phase

- **Rundler pin moves v0.10.1 → v0.11.0** (stable, 2026-02-12; EP v0.6–v0.9 per release notes + arch doc). The "Rundler supports v0.6–v0.9" claim is now true for ≥ v0.11.0 but still false for v0.10.1 — version-qualify it everywhere. The top-level README still lists only v0.6/v0.7 — it is stale, not the code.
- **Per-tx gas limit: bracketed (36,103,533 , ~37,130,000]** as an `eth_estimateGas` execution ceiling (not proven to equal the consensus per-tx limit). Conservative `transaction_gas_limit` **35,000,000** replaces UNMEASURED in the Rundler chain spec.
- **`eth_getLogs` cap: exactly 1,000 blocks inclusive** (was imprecisely "≥1,000 rejected").
- **`eth_estimateGas` uplift: 1.526×** for the probed call shape (was carried ~1.272×, never re-verified).
- **Pimlico `llms-full.txt` is now 44,590 lines** (was 81,060 in Phase 3) — future "0 hits" claims must cite the fresh line count.
- **Stackup bundler repo archived 2024-08-12; Voltaire repo returns HTTP 404** — neither is a viable path.
- **Alto version conflict unresolved** (npm 0.0.21 vs GitHub releases 0.0.19 vs Tenderly "1.2.8") — do not pin any Alto version until resolved at install time.
- **Zero-address balance observed: 3,880,089.88 PHRS** (unexplained, likely a genesis/faucet allocation artifact; recorded as observed, no explanation asserted).
- **Alchemy free-tier Debug exclusion is now proven from Alchemy's own support docs** (was a secondary-source claim in Phase 8.2). Alchemy's `debug_traceCall` reference lists only `callTracer`/`prestateTracer` — no JS tracer even on paid.
- **GetBlock's "callTracer-only" line was NOT re-found** in today's 524-line fetch — treat as carried, not re-verified. GetBlock's own page also conflates chain IDs (1672 vs 688689).

---

## 6. Unsafe mode — scope statement

Unsafe/private-mempool mode (Rundler `ENABLE_UNSAFE_FALLBACK=true`, Alto `--safe-mode false`) is noted **only** as a time-boxed testnet integration test, never as the steady state or a production solution. Conditions (carried from prior phases, unchanged): bundler reachable only from the trusted app (localhost / firewall / private network); testnet-only builder key, small float, small paymaster deposit sized to the demo; nonzero caps on every policy axis; stake restored before any repeated use; bundler-log monitoring + deposit reconciliation; safe mode re-tested the day any endpoint answers `debug_traceCall` with a JS tracer, and unsafe mode retired that day. It is the only bundler mode supportable today on Atlantic at $0 — and it is sufficient for a first UserOp smoke test, nothing more.

---

## 7. Budget accounting

- **Spent this phase: $0 / ৳0.** No account created, no API key provisioned, no payment information entered, no paid trial started, no credits purchased.
- No deployment, no broadcast, no UserOperation submitted, no wallet connected, no private key or seed handled.
- No source code modified. Only report files were written (this phase's five deliverables + three sergeant source reports + `phase86/` probe scripts and logs).

---

## 8. Final verdict

**(C) BLOCKED — no safe, fully free infrastructure path is currently available.**

The block is narrow and specific: one unprobed lead (the ZAN Debug-API probe, step 1 above) plus the standing gates (testnet wallet, PHRS accumulation, T13, the user-ordered 8.5.1-MED-1 fix, competition link, git remote). Everything else in the free path is verified or feasible: standard RPC, self-hosted Rundler v0.11.0 on the user's own box, and a multi-day faucet accumulation. Do not deploy, broadcast, spend, or modify project code on the basis of this report. Do not promise a $0 safe-mode bundler or a one-day funded deployment.
