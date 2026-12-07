# Phase 8.6 — Open Blockers

**Project:** GasPass — Pharos Atlantic Testnet (chain ID 688689) only
**Date:** 2026-12-07
**Budget:** $0 / ৳0 spent this phase.
**Status key:** VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / BLOCKED.
**Phase verdict:** (C) BLOCKED — no safe, fully free infrastructure path is currently available (see `PHASE_8_6_FREE_INFRASTRUCTURE_PLAN.md` §8).

---

## 1. Blockers (each with evidence, next action, owner)

### B-DEBUG-1 — No free JS-tracer Debug API endpoint (safe-mode gate)
- **Status:** **BLOCKED**
- **Evidence:** Public RPC `debug_traceCall` → `-32012` for both `callTracer` and JS-tracer variants (fresh traceIds `1a251738cc8f2685`, `1a2517391eb7a2b1`, `1a25173244ee4909`, `1a251732925525f9`, `1a25172f46d1bc25`; 3rd independent probe series). Alchemy free tier excludes Debug/Trace APIs (Alchemy's own support docs, §"Debug API and Trace API plan requirement"). dRPC free tier excludes debug/trace. GetBlock debug is Dedicated-Node tier only and Atlantic serving is confused (1672 vs 688689 on one page). No provider's free tier is documented to include `debug_traceCall`, let alone a JS tracer, on any chain.
- **Next action:** ZAN probe — user creates a ZAN free account + API key (registration, no payment), hands the key transiently (never in chat); agent probes Atlantic `debug_traceCall` with `callTracer` first, then the minimal JS tracer; record exact responses. A JS-tracer success re-opens safe mode; a "tracer not supported" error closes the last free lead.
- **Owner:** User (account/key) + agent (probe).

### B-BUNDLER-1 — No public ERC-4337 bundler for Atlantic
- **Status:** **VERIFIED — does not exist**
- **Evidence:** Pimlico supported-chains page 0 hits for "Pharos" (fresh fetch 2026-12-07 17:00 UTC); Pimlico `llms-full.txt` 44,590 lines, `grep -ci pharos` = 0, `grep -c 688689` = 0; Alchemy hosted Bundler chain list has no Pharos; Biconomy/ZeroDev/Stackup/Candide/Etherspot no Pharos in any list found; public RPC serves no bundler methods (gateway rejects `eth_supportedEntryPoints` / `eth_sendUserOperation` with "param error; failed to parse url", traceIds `1a25172eaf79ebd9`, `1a25172f02f445c1`).
- **Next action:** Self-host Rundler v0.11.0 (Docker, on the user's existing box). No hosted path to wait for.
- **Owner:** Agent (install) once the Debug-API question is settled; user (box access).

### B-FAUCET-1 — Official faucet amount / availability unverified
- **Status:** **UNVERIFIED**
- **Evidence:** `https://testnet.pharosnetwork.xyz` returns no extractable text (JS-rendered portal; same as Phase 1). Best-corroborated third-party figure 0.2 PHRS/24 h (Gate, MEXC, Binance Square, CoinLaunch, AirdropStop — all 2025-era, none official). Conflicting older figure 0.01 PHRS/12 h (Odaily/AiCoin). Whether the Atlantic faucet is still funded in Dec 2026 is not established (Pacific Mainnet live since Apr 2026; airdrop claim ended 2026-11-01).
- **Next action:** User opens the portal in a browser session, reads the current claim amount + cooldown, reports it. Then ~6 days of daily claims (if 0.2/day) plus one third-party faucet in parallel. If 0.01/12 h, funding is effectively insufficient at $0 (~51 days).
- **Owner:** User (browser read + daily claims).

### B-WALLET — Testnet deployer wallet not provided
- **Status:** **BLOCKED**
- **Evidence:** No `.env`/key anywhere in the repo (verified Phase 8.1; unchanged).
- **Next action:** User provides a testnet-only wallet via a secure channel, never chat.
- **Owner:** User.

### B-PHRS — PHRS funding not accumulated
- **Status:** **BLOCKED**
- **Evidence:** Deployment plan needs ≈ 1.0165 PHRS floor (0.0165 deploy + ≥1 PHRS stake); realistic need ~1.1–1.5 PHRS. No same-day $0 funding path exists on the evidence available.
- **Next action:** Faucet accumulation per B-FAUCET-1 (~6 days at 0.2/day → 1.2 PHRS, thin margin) or a transfer/budget decision if the faucet figure is 0.01/12 h.
- **Owner:** User.

### B-T13 — Live safe-mode verdict
- **Status:** **BLOCKED**
- **Evidence:** No live bundler/tracer proof exists anywhere in the repo. Requires a Debug-API endpoint (B-DEBUG-1) + testnet wallet (B-WALLET) + PHRS (B-PHRS).
- **Next action:** Run the live tracer verification once B-DEBUG-1, B-WALLET and B-PHRS clear.
- **Owner:** Agent.

### B-MED1 — 8.5.1-MED-1 must be fixed before the final submission (USER ORDER)
- **Status:** **BLOCKED — user order (2026-12-07 ~23:02 Dhaka)**
- **Evidence:** Re-audit finding 8.5.1-MED-1 (Medium, confirmed): without per-policy escrow, a single allowlisted (compromised or mistakenly approved) sponsor can still drain the entire shared deposit; the only bound (defender caps) defaults to OFF. Re-audit verdict condition 1. The user has now ordered it fixed before the final submission — do NOT submit without fixing it.
- **Next action:** Fix pass — implement per-policy escrow (option A or B from `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b)) OR make a non-zero defender cap a mandatory deployment step (refuse the first funded deployment while `globalSpendCap == 0`), then fresh independent re-verification of the fix.
- **Owner:** Agent (fix pass) + user (decision on escrow vs cap). Outside Phase 8.6 scope — routed here for the next fix pass.

### B-COMP — Competition link / standalone confirmation not provided
- **Status:** **BLOCKED**
- **Evidence:** Fresh web search 2026-12-07 (Phase 8): no official "Gasless Sponsorship competition" exists; only the closed Agent Arena + roadmap items.
- **Next action:** User supplies the official competition link/source, or confirms proceeding as standalone infrastructure with no competition target.
- **Owner:** User.

### B-GIT — Git remote URL not provided
- **Status:** **BLOCKED**
- **Evidence:** Repo has local commits (`05b7aef` HEAD) but no remote configured; nothing pushed.
- **Next action:** User provides a remote URL (or approval to create one); then push for backup.
- **Owner:** User.

### B-FORGE — `forge script` cannot run against the public Atlantic RPC
- **Status:** **BLOCKED**
- **Evidence:** Node rejects block-identifier objects (`{"blockHash": "0x…"}`) with `PARAM_VERIFY_ERROR: failed to parse block hash or number` (re-proven with raw curl this phase, `eth_getBlockByNumber` id=18). Foundry's fork setup queries the sender nonce with a block-hash object, so even an empty script dies before `run()`; `anvil --fork-url` fails identically at genesis.
- **Next action:** An alternate Atlantic RPC endpoint that accepts block-hash objects — same account key as B-DEBUG-1 (ZAN probe first; Alchemy second).
- **Owner:** User (credentials) + agent (probe).

### B-LEGACY — Legacy 84-byte paymasterData flag flip
- **Status:** **BLOCKED (deployment-time)**
- **Evidence:** The legacy TIMESTAMP path (`GasPassPaymaster.sol:1432`, `block.timestamp + validityWindow`) is still live while `legacyPaymasterDataAllowed == true` (default). Re-audit verdict condition 4.
- **Next action:** Execute as a verified deployment step per runbook §8.2 (owner tx `setLegacyPaymasterDataAllowed(false)`, verify `false` + legacy op reverts). Until the flip, the legacy TIMESTAMP path is live.
- **Owner:** Agent (runbook step) + user (owner tx after deploy).

### B-EPSIM — EntryPointSimulations deployment on Atlantic unprobed
- **Status:** **UNVERIFIED**
- **Evidence:** Open since Phase 8.2 §2.8. The canonical v0.7 simulations address was not supplied in any task context — not guessed.
- **Next action:** `eth_getCode` probe against the canonical EntryPointSimulations address once it is supplied.
- **Owner:** Agent (probe) once the address is known.

### B-ALTO — Alto version conflict unresolved
- **Status:** **UNVERIFIED**
- **Evidence:** npm 0.0.21 (2026-08-18) vs GitHub releases 0.0.19 (2025-07-14) vs Tenderly "1.2.8" — three disagreeing version lines, re-checked this phase.
- **Next action:** Do not pin any Alto version until resolved at install time (check `npm view @pimlico/alto version` and the repo's `package.json` on the install day). Rundler v0.11.0 is the default, so this does not gate the plan.
- **Owner:** Agent (at install time).

### B-UPTIME — 24/7 free-tier cloud uptime unverified
- **Status:** **UNVERIFIED**
- **Evidence:** No free-tier cloud offering was verified to run a bundler 24/7 at $0; free tiers sleep/cap hours.
- **Next action:** Run the bundler on hardware the user already runs (own box / local always-on machine). No cloud spend required for the testnet demo.
- **Owner:** User (box access).

### B-PERTX — Per-tx gas limit consensus proof
- **Status:** **PARTIALLY VERIFIED (bracketed)**
- **Evidence:** Estimation ceiling bracketed (36,103,533 , ~37,130,000] via read-only `eth_estimateGas` (this phase). Not proven to equal the consensus per-tx limit — that needs a live tx near the boundary (out of scope: no broadcast allowed).
- **Next action:** Use conservative `transaction_gas_limit` 35,000,000 in the Rundler chain spec. Consensus proof only if a live boundary tx is ever attempted (not required — ~60× above GasPass's ~590k worst-case postOp).
- **Owner:** Agent (chain-spec value; already decided).

---

## 2. Resolved / updated in this phase

| Item | Before | After |
|---|---|---|
| Per-tx gas limit | UNMEASURED | **Bracketed (36,103,533 , ~37,130,000]** as an estimation ceiling; conservative chain-spec value 35,000,000 |
| `eth_getLogs` range cap | "≥1,000 rejected" (imprecise) | **Exactly 1,000 blocks inclusive** |
| `eth_estimateGas` uplift | ~1.272× (carried, never re-verified) | **1.526×** for the probed call shape |
| Rundler pin | v0.10.1 | **v0.11.0** (stable; EP v0.6–v0.9) |
| Alchemy free-tier Debug exclusion | Secondary-source claim | **Proven from Alchemy's own support docs** |
| Pimlico `llms-full.txt` | 81,060 lines (Phase 3) | **44,590 lines** (fresh download; 0× pharos / 0× 688689) |
| Stackup bundler | Candidate | **Archived 2024-08-12 — not viable** |
| Voltaire (Candide) | Candidate | **Repo returns HTTP 404 — location unconfirmed** |
| GetBlock "callTracer-only" line | Carried from Phase 8.2 | **NOT re-found** in today's 524-line fetch — treat as carried, not re-verified |
| Zero-address balance | Unrecorded | **3,880,089.88 PHRS** observed (unexplained; likely genesis/faucet artifact) |

---

## 3. Unchanged from prior phases

- T13 live safe-mode verdict — BLOCKED (needs Debug-API endpoint + wallet + PHRS).
- Testnet deployer wallet, PHRS funding, competition link, git remote — all need the user.
- Legacy 84-byte flag flip — needs an on-chain owner tx after deploy.
- Unsafe/private-mempool mode remains the only bundler mode supportable today on Atlantic at $0 — time-boxed testnet integration test only, never the steady state.
- No live Pharos testnet evidence exists beyond the read-only RPC probes documented in this phase's reports.

---

## 4. Verdict

**(C) BLOCKED — no safe, fully free infrastructure path is currently available.** The block is narrow: one unprobed lead (the ZAN Debug-API probe) plus the standing gates (wallet, PHRS accumulation, T13, the user-ordered 8.5.1-MED-1 fix, competition link, git remote). See `PHASE_8_6_FREE_INFRASTRUCTURE_PLAN.md` §3 for the ordered unblocking plan.
