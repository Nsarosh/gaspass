# Phase 8.6 — Sergeant 2 Report: FREE INFRASTRUCTURE VALIDATION (Free Bundler Discovery + Self-Hosted Free Option)

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07, probes ~17:00–17:01 UTC / ~23:00–23:01 Dhaka.
**Mode:** Research + read-only public-RPC probes + public web/docs fetches. No deployment, no transactions, no private keys, no Mainnet, no spending ($0 / ৳0).
**Status key:** VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / BLOCKED.
**Repo state:** HEAD `05b7aef` (Phase 8.5 re-audit, CONDITIONAL PASS). No source files modified by this report; only this report file added.

---

## 0. Headline verdict

| Question | Verdict |
|---|---|
| Is there a free, publicly accessible ERC-4337 bundler for Pharos Atlantic (688689, EP v0.7)? | **NO — none exists. VERIFIED (fresh, this phase).** Every hosted-bundler directory checked lists no Pharos chain; the public Atlantic RPC serves no bundler methods at all. |
| Can the project self-host a bundler for $0 (software cost)? | **YES for the software; PARTIALLY VERIFIED for the full stack.** Rundler (LGPL-3.0/GPL-3.0) and Alto (GPL-3.0) are free open-source and both support EP v0.7. The bundler binary itself runs on commodity hardware / the user's existing box at $0 marginal cost. |
| Can a self-hosted bundler run in **safe mode** on Atlantic for $0? | **BLOCKED — unchanged.** Safe mode needs `debug_traceCall` with a JavaScript tracer. Fresh probe: public RPC still returns `-32012` (method not available). No free RPC endpoint is known to provide a JS tracer on Atlantic, and Alchemy's free tier **excludes** Debug/Trace APIs (secondary source — see §3.3). |
| Is unsafe/private-mempool mode the only $0 path today? | **YES — as a time-boxed testnet integration test only, never the steady state.** Rundler `ENABLE_UNSAFE_FALLBACK=true` / Alto `--safe-mode false`, trusted-source UserOps only, testnet-only builder key. |

---

## 1. Task 1 — FREE BUNDLER DISCOVERY

### 1.1 Method

Checked, fresh on 2026-12-07 ~17:00 UTC: (a) Pimlico supported-chains page (full text fetch + in-page find); (b) Pimlico `llms-full.txt` (fresh download, 44,590 lines, case-insensitive grep); (c) Alchemy hosted Bundler API chain list (SoftwareOne marketplace listing + Alchemy changelog 2026-11-19, which announces gas sponsorship per-chain — Elysium, no Pharos); (d) web searches for Candide / Biconomy / ZeroDev / Stackup / Etherspot hosted coverage of Pharos; (e) live probes of the public Atlantic RPC for bundler methods.

### 1.2 Candidates checked — all negative

| # | Candidate (hosted / free) | Evidence (fresh, this phase) | Verdict |
|---|---|---|---|
| 1 | **Pimlico hosted bundler** (`api.pimlico.io/v2/<chain>/rpc`) | Supported-chains page fetched 2026-12-07 17:00 UTC: mainnets (32) + testnets (26) listed in full; in-page find for `Pharos` → **0 hits**. `llms-full.txt` fresh download: 44,590 lines, `grep -ci pharos` → **0**, `grep -c 688689` → **0**. (Note: file shrank vs the 81,060 lines seen in Phase 3 — docs restructured; the zero result is fresh either way.) Pimlico offers a free tier (1M API credits/month, testnets only, per third-party comparison) — but the chain is not served at any tier. | **VERIFIED — not available** |
| 2 | **Alchemy hosted Bundler API** | Published chain list (SoftwareOne/Alchemy marketplace listing, crawled 2026-12-05): Ethereum, Optimism, Arbitrum, Polygon, Base, Zora, Frax, Polynomial, Shape — **no Pharos**. Alchemy changelog 2026-11-19 announces gas sponsorship per chain (Elysium Mainnet/Testnet); **no Pharos announcement**. Alchemy supports Pharos only as an RPC chain (blog 2026-03-11) — RPC support ≠ bundler support. | **VERIFIED — not available** |
| 3 | **Biconomy Bundler v3** | Supported-networks doc (DeepWiki mirror of Biconomy docs): ~32 chains (Ethereum, Base, OP, Arbitrum, Polygon, BSC, Scroll, Gnosis, Sonic, Blast, …) — **no Pharos** in any tier table. | **PARTIALLY VERIFIED — not available** (secondary mirror, not Biconomy's own live page) |
| 4 | **ZeroDev Ultra Relay** | No Pharos in any coverage list found; ZeroDev coverage is ~30 EVM chains (Ethereum/L2s). No Pharos-specific page, announcement, or endpoint found in search. | **PARTIALLY VERIFIED — not available** (absence of evidence across searches, not a live chain-list fetch) |
| 5 | **Stackup hosted bundler** | Hosted chain list ~20 chains, no Pharos (prior phases). Reinforcing: the Stackup bundler repo itself is **archived** (GitHub API 2026-12-07: `archived: true`, last push 2024-08-12) — the hosted service is a dead end for a new chain. | **VERIFIED — not available** (repo archived) |
| 6 | **Candide hosted bundler (Voltaire)** | Hosted bundler covers Ethereum mainnet + several L2s (~15 chains); no Pharos in any list found. Reinforcing: the Voltaire repo `github.com/candide-dev/voltaire` now returns **HTTP 404 / GitHub API "Not Found"** (2026-12-07) — repo moved, renamed, or deleted; cannot verify current state from the primary source. | **UNVERIFIED — not available in any source found; repo location unconfirmed** |
| 7 | **Etherspot Skandha (hosted)** | Published chain list ~20 chains, no Pharos (prior phases); no new Pharos evidence in this phase's searches. Skandha itself is alive as software (see §2.4) but its hosted service does not cover Pharos. | **PARTIALLY VERIFIED — not available** |
| 8 | **Public Atlantic RPC as a bundler** (`https://atlantic.dplabs-internal.com`) | Live probes this phase (see §1.3): `eth_supportedEntryPoints` and `eth_sendUserOperation` do **not** return bundler responses — the gateway rejects them with a non-JSON-RPC HTTP-200 error body (`"param error; failed to parse url"`, path `/dedicated/pharos-atlantic`, traceIds `1a25172eaf79ebd9`, `1a25172f02f445c1`). A node RPC is not a bundler; no bundler methods are served. | **VERIFIED — not a bundler** |
| 9 | **Third-party AA explorer** (`pharos.exploreme.pro/account-abstraction`) | Indexes UserOperations on Pharos — evidence someone submitted UserOps (self-hosted bundler or direct `handleOps`), **not** evidence of a public bundler endpoint. No endpoint URL published. Carried from prior phases; not re-fetched (indexing ≠ serving). | **VERIFIED — not a bundler endpoint** |
| 10 | **SettleMint DALP / other SaaS bundlers** | Generic ERC-4337 SaaS (bundler per org/network, API-key gated). No Pharos network listed in its docs; platform is a paid SaaS, not a free public endpoint. Not a $0 candidate. | **UNVERIFIED — no Pharos evidence; not free** |

**No candidate was found to probe further.** Per the task, a public endpoint is not compatible merely because it responds to JSON-RPC — and here there is no public bundler endpoint at all to probe: `eth_supportedEntryPoints`, `eth_estimateUserOperationGas`, `eth_sendUserOperation`, `eth_getUserOperationByHash`, `eth_getUserOperationReceipt` have **no live Atlantic endpoint**. No UserOperation was submitted (nothing to submit to).

### 1.3 Fresh live probes (public RPC, read-only)

All against `https://atlantic.dplabs-internal.com`, 2026-12-07 17:00:10–17:00:16 UTC:

```bash
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
# {"jsonrpc":"2.0","id":1,"result":"0xa8231"}  → 688689 VERIFIED

curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"eth_getCode","params":["0x0000000071727De22E5E9d8BAf0edAc6f37da032","latest"]}'
# returns full runtime bytecode (0x6080…), EntryPoint v0.7 live VERIFIED

curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"eth_supportedEntryPoints","params":[]}'
# {"timestamp":"2026-12-07T17:00:15.481391977Z","status":200,"error":"param error; failed to parse url",
#  "path":"/dedicated/pharos-atlantic","trace_id":"1a25172eaf79ebd9"}
# → gateway-level rejection, NOT a bundler response. Same for eth_sendUserOperation
#   (trace_id 1a25172f02f445c1).

curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":5,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"callTracer"}]}'
# {"error":{"code":-32012,"message":"Method \"debug_traceCall\" is not available on this public endpoint.",
#  "data":{"traceId":"1a25172f46d1bc25"}},"id":5,"jsonrpc":"2.0"}
# → B5 re-confirmed live, fresh traceId. Safe-mode blocker unchanged.
```

Note: the gateway-style error for bundler methods (rather than JSON-RPC `-32601 Method not found`) is a property of Pharos's public-RPC gateway, not evidence of a hidden bundler — the method is not served either way.

### 1.4 Paymaster compatibility / safe-mode validation requirements (hosted)

Not applicable — no hosted candidate exists, so there is no hosted paymaster to be compatible with and no hosted safe-mode validation to evaluate. The GasPass paymaster's safe-mode requirements are unchanged from prior phases: a bundler must (a) serve the standard ERC-4337 JSON-RPC surface, (b) simulate validation with a JS tracer (`debug_traceCall`), (c) accept EP v0.7 PackedUserOperation format with the project's `paymasterAndData`, and (d) enforce ERC-7562 (staked-entity storage rules; GasPass validation still executes TIMESTAMP — see ERC7562_REMEDIATION_DESIGN.md). Any future hosted candidate must be probed against all four before being claimed compatible.

---

## 2. Task 2 — SELF-HOSTED FREE OPTION

### 2.1 Comparison table (all values re-verified fresh this phase unless noted)

| Item | Rundler (Alchemy, Rust) | Alto (Pimlico, TypeScript) | Skandha (Etherspot, TypeScript) | Stackup-bundler (Go) | Voltaire (Candide, Python) |
|---|---|---|---|---|---|
| Repo | `github.com/alchemyplatform/rundler` | `github.com/pimlicolabs/alto` | `github.com/etherspot/skandha` | `github.com/stackup-wallet/stackup-bundler` | `github.com/candide-dev/voltaire` (404 now) |
| Latest stable | **v0.11.0** (2026-02-12, GitHub releases API); v0.12.0-beta.1 exists (2026-07-23, Docker Hub) — do not pin a beta | npm **0.0.21** (published 2026-08-18, npm registry); GitHub releases latest tag `@pimlico/alto@0.0.19` (2025-07-14) — version lines conflict, see §2.2 | **v2-2.4.6** (2026-09-04, GitHub releases API) | — (archived) | Unknown (repo 404) |
| Licence | **LGPL-3.0 library / GPL-3.0 binaries** — VERIFIED fresh from main README (`COPYING.LESSER` / `COPYING`); confirms Phase 8.2 finding N1. NOT Apache-2.0 (several secondary articles still say Apache-2.0 — wrong). | **GPL-3.0-or-later** — VERIFIED fresh from npm registry metadata (`license: GPL-3.0-or-later`); ethereum.org listing agrees (GPL-3.0). | **MIT** — VERIFIED fresh from GitHub API (`license.spdx_id: MIT`). | GPL-3.0, **ARCHIVED** 2024-08-12. | UNVERIFIED (repo unreachable). |
| EP v0.7 compat | **YES — VERIFIED.** v0.11.0 release notes: "Support for entrypoint v0.8 and v0.9" (PR #1246); `docs/architecture/entry_point.md` on main lists v0.6, v0.7, v0.8, v0.9 with canonical v0.7 address `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. Caveat: the top-level README (main AND v0.11.0 tag) still lists only v0.6/v0.7 — README is stale, the arch doc + release notes govern. v0.10.1 supports v0.6/v0.7 only. **Pin recommendation: v0.11.0** (stable, EP v0.7 + future-proof). | **YES — VERIFIED.** Pimlico self-host guide (updated 2026-11-10): EP v0.6, v0.7, v0.8, v0.9 + EIP-7702; v0.7 address canonical. | PARTIALLY VERIFIED. Skandha is a v0.6/v0.7-era bundler by design; EP v0.7 support not re-confirmed from a primary source this pass (code search requires GitHub auth; README grep returned no EP lines). | v0.6-era; archived. Not recommended. | UNVERIFIED. |
| Debug API needs (safe mode) | `debug_traceCall` + **JS tracer** (embedded TypeScript-authored tracer compiled to JS, passed as string; `TRACER_TIMEOUT` 10 s default). `callTracer` insufficient. | `debug_traceCall` + **JS tracer** in safe mode (Pimlico self-host guide, official). | Same class: `debug_traceCall` + custom JS tracer for ERC-7562 checks. | Same class. | Same class (tracer abstraction over validation). |
| Safe-mode support | Yes, when a JS-tracer endpoint exists. **On Atlantic today: BLOCKED** (public RPC `-32012`, Pharos docs `callTracer`-only). | Yes, when a JS-tracer endpoint exists. **On Atlantic today: BLOCKED** (same). | Yes in principle; same blocker. | N/A (archived). | N/A (unreachable). |
| Unsafe fallback (testnet-only) | `ENABLE_UNSAFE_FALLBACK=true` (+ `--unsafe` skips checks entirely). Documented; default false. | `--safe-mode false` (officially documented for RPCs without `debug_traceCall`, trusted sources only). | Equivalent unsafe options exist (not re-verified this pass). | N/A. | N/A. |
| Install / build | Docker `alchemyplatform/rundler:v0.11.0` (amd64+arm64) or prebuilt binaries (signed, PGP key in release notes). Single static binary; no Node toolchain at runtime. | Build from source: **Node.js 24, pnpm, Foundry** (official self-host guide). No single canonical Docker image version to pin (see §2.2). | Node.js + TypeScript build; Docker available historically. | N/A. | N/A. |
| Hardware needs | **No vendor-published minimum found.** Single Rust binary; secondary sources describe self-hosted bundlers (Rundler, Alto, Voltaire, Skandha) as running on "commodity hardware". For testnet demo load (tens of UserOps/day), any always-on 2-CPU / 4 GB machine is ample headroom; the binding constraint is the **RPC endpoint**, not bundler CPU. The heavy 32-core / 256 GB / 5 TB figure in prior phases is for a **self-hosted Pharos full node**, not for the bundler — do not conflate them. | Same class: Node.js process; commodity hardware for demo load. Build-time needs are higher than run-time (Node 24 + pnpm + Foundry compile). | Same class. | N/A. | N/A. |
| Free hosting feasibility ($0) | **PARTIALLY VERIFIED — feasible at $0 marginal cost on hardware the user already runs.** The bundler software is free (LGPL/GPL). It can run on the user's existing box / a local always-on machine with Docker — no cloud spend required. What $0 does **not** buy: (a) a JS-tracer Debug-API RPC (Alchemy free tier **excludes** Debug/Trace APIs per third-party comparison, §3.3 — so safe mode has no $0 RPC path today); (b) 24/7 uptime on free-tier cloud (free tiers sleep / cap hours — no $0 always-on guarantee verified); (c) a self-hosted Pharos node with JS tracer (docs say `callTracer`-only; node HW is 32c/256GB/5TB — not $0). The $0-feasible configuration is therefore: **Rundler v0.11.0 in unsafe-fallback mode, private mempool, on the user's own box, pointed at a free RPC endpoint, time-boxed testnet test only.** | Same $0 feasibility as Rundler, minus the Docker convenience: needs a Node 24 + pnpm + Foundry build environment on the box. | Same class; MIT licence is the most permissive of the three. | Not recommended. | Not recommended (unreachable). |
| Paymaster compat (GasPass) | Compatible in principle: serves standard bundler JSON-RPC; EP v0.7 PackedUserOperation; GasPass paymaster is a standard v0.7 paymaster. **Untested live** — no round-trip has ever run. SDK placeholders (100k/50k vs 300k/500k floors) must still be fixed first (G4, prior phases). | Same as Rundler. | Same in principle; untested. | N/A. | N/A. |

### 2.2 Alto version conflict — still unresolved, do not pin

Three version lines coexist and disagree (all re-checked this phase):
- **npm:** `@pimlico/alto@0.0.21`, published 2026-08-18 (registry `time` field). 521 versions published in total.
- **GitHub releases:** latest tag `@pimlico/alto@0.0.19`, published 2025-07-14 — the releases page lags npm by over a year.
- **Tenderly docs:** "Alto 1.2.8" (tested with permissionless 0.5.0) — matches neither npm nor GitHub tags; likely a Docker-image or docs versioning line.

**Verdict: UNVERIFIED — do not pin any Alto version until this is resolved at install time** (check `npm view @pimlico/alto version` and the repo's `package.json` on the install day). This is the same conflict flagged in Phase 8.2 and it has not narrowed.

### 2.3 Rundler version correction (new this phase)

Phase 8.2 finding N4 ("v0.10.1 supports EP v0.6/v0.7 only") remains true **for v0.10.1**, but the blanket claim "Rundler supports v0.6–v0.9" is now **true for v0.11.0+**: the v0.11.0 release notes (2026-02-12) list "Support for entrypoint v0.8 and v0.9" (PR #1246), and `docs/architecture/entry_point.md` on main lists all four versions with canonical addresses. The top-level README still lists only v0.6/v0.7 — the README is stale, not the code. For Atlantic (EP v0.7 only) this changes nothing functionally, but the pin should move from v0.10.1 to **v0.11.0** at install time (stable, Feb 2026, Docker image exists). v0.12.0-beta.1 is a beta — do not pin it.

### 2.4 Recommendation (self-hosted, $0)

1. **Default: Rundler v0.11.0**, Docker, on the user's existing box. Reasons: single static binary (no build toolchain), EP v0.7 verified, LGPL-3.0/GPL-3.0 free licence verified, Docker image `alchemyplatform/rundler:v0.11.0` published 2026-02-12, chain-spec + env-var config fully file-driven, and it is the bundler behind Alchemy's hosted service (whose Pharos RPC is still the most plausible Debug-API lead — see §3.3).
2. **Alternative: Alto** only if the team prefers a TypeScript codebase it can patch for Pharos-specific behaviour (e.g. charge-by-`gas_limit` economics). It does not remove the JS-tracer blocker, and its version must be resolved at install time (§2.2).
3. **Skandha** is a live MIT-licensed fallback (v2-2.4.6, 2026-09-04) but adds no advantage over Rundler/Alto and its EP v0.7 support was not re-confirmed this pass.
4. **Do not use:** Stackup-bundler (archived 2024-08-12), Voltaire (repo 404 — location unconfirmed), direct `handleOps` as a delivery path.
5. **Unsafe mode is a time-boxed testnet integration test only** (see §4). It is not the steady state, not a production design, and never to be presented as one. Safe mode is re-tested the day any endpoint answers `debug_traceCall` with a JS tracer.

### 2.5 What the bundler still needs that $0 does not solve

- **A Debug-API RPC for safe mode** (see §3.3) — the single blocker, unchanged.
- **Per-transaction gas limit** (UNMEASURED, G2) — `transaction_gas_limit` in the chain spec stays unfilled; interim bundle cap 10M gas.
- **Paymaster stake** (G3, ≥1 PHRS, 1-day unstake delay) for ERC-7562 staked-entity storage rules — faucet economics unverified.
- **SDK estimation placeholders** (G4, 100k/50k vs 300k/500k floors) — code fix required before any live round-trip.
- **Builder key + PHRS funding** (G5, testnet-only, faucet-funded) — no key material in this report, none used.
- **EntryPointSimulations deployment** on Atlantic — open check from Phase 8.2 §2.8, still open (not probed this phase; would need an `eth_getCode` probe against the canonical simulations address, which was not supplied in the task context — flagged for the next phase, not assumed).

---

## 3. Free RPC endpoints and the Debug-API question (safe-mode blocker, re-checked)

| Endpoint | Debug API claim | JS tracer | $0? | Status / evidence |
|---|---|---|---|---|
| Public RPC `atlantic.dplabs-internal.com` | None | No | Free (public) | **VERIFIED ABSENT** this phase: `debug_traceCall` → `-32012`, fresh traceId `1a25172f46d1bc25` (§1.3). Cannot be used by any bundler in safe mode — and its gateway rejects bundler methods outright. |
| Alchemy Pharos RPC | Blog 2026-03-11 claims "Full API coverage including WebSockets, RPC APIs, and Debug API" | Unknown (claim does not state JS-tracer support) | Free tier exists (30M compute units/month per third-party comparison) but **Debug/Trace APIs are NOT included in the free tier** (same third-party comparison, markaicode.com, figures checked Sept 2026 — secondary source, not Alchemy's own pricing page). **UNVERIFIED from Alchemy's own docs this phase** — needs a key + live probe. | **UNVERIFIED.** Still the first probe to run once a key exists — but the $0 safe-mode path via Alchemy is doubtful on the free tier specifically because Debug API is a paid-tier feature. |
| ZAN RPC | Listed on Pharos RPC page; `debug_traceCall` priced (80 credits, Ethereum table) and not in the blocked-methods list (prior phases) | Unknown | Free tier exists but Jovay precedent says its rate limits are insufficient for Rundler in production; x402 credits needed to probe | **UNVERIFIED.** Most promising unprobed candidate (prior phases); still unprobed — no key/credits in this phase. |
| Nirvana RPC | Listed on Pharos RPC page | Unknown | Unknown | **UNVERIFIED.** No debug/trace documentation found. |
| GetBlock Pharos | Docs list `debug_*` incl. `debug_traceCall` | **No** — their own Pharos page states trace methods "currently support only the callTracer tracer"; debug methods are Dedicated-Node tier only (paid) | Not free (Dedicated-Node tier) | **PARTIALLY VERIFIED — ruled out for safe mode** (callTracer-only by their own statement) and not $0. |
| dRPC / SwiftNodes / Uniblock | Third-party listings show Atlantic served | Unknown | Free tiers exist for RPC generally; Debug API on Pharos unknown | **UNVERIFIED.** Require API keys to probe. |
| Self-hosted Pharos node | Docs: debug "disabled by default"; `full.conf` has no debug/tracer keys (prior phases) | Docs: `callTracer`-only where enabled | Software free; hardware is 32 cores / 256 GB / 5 TB SSD / 0.5 Gbps — **not $0** on any realistic host | **BLOCKED for safe mode on current evidence** (positive evidence against JS tracer). |

**Bottom line on $0 safe mode:** no $0 path to a JS-tracer `debug_traceCall` on Atlantic is known. The free tier of the most plausible vendor (Alchemy) excludes the Debug API by a third-party account; the most promising unprobed candidate (ZAN) needs credits to probe; the self-hosted node is both expensive and documented `callTracer`-only. Safe mode remains **BLOCKED** on $0.

---

## 4. Unsafe / private-mempool mode — scope statement (required by task)

Unsafe mode (Rundler `ENABLE_UNSAFE_FALLBACK=true`, Alto `--safe-mode false`) is noted **only** as a time-boxed testnet integration test, never as the steady state or a production solution. Conditions (carried from prior phases, unchanged): bundler reachable only from the trusted app (localhost / firewall / private network); testnet-only builder key, small float, small paymaster deposit sized to the demo; nonzero caps on every policy axis; stake restored before any repeated use; bundler-log monitoring + deposit reconciliation; safe mode re-tested the day any endpoint answers `debug_traceCall` with a JS tracer, and unsafe mode retired that day. It is the only bundler mode supportable today on Atlantic at $0 — and it is sufficient for a first UserOp smoke test, nothing more.

---

## 5. Verdicts per item

| # | Item | Verdict | Basis |
|---|---|---|---|
| D1 | Free public bundler for Atlantic exists | **VERIFIED — does not exist** | Pimlico chain list 0× Pharos (fresh fetch + find); Pimlico llms-full.txt 0× pharos / 0× 688689 (fresh 44,590-line download); Alchemy hosted list no Pharos; Biconomy/ZeroDev/Stackup/Candide/Etherspot no Pharos in any list found; public RPC serves no bundler methods (live probe). |
| D2 | Pimlico hosted bundler serves Pharos | **VERIFIED — no** | §1.2 #1. |
| D3 | Alchemy hosted Bundler API serves Pharos | **VERIFIED — no** | §1.2 #2. |
| D4 | Biconomy / ZeroDev hosted bundlers serve Pharos | **PARTIALLY VERIFIED — no** | Secondary sources; no live chain-list fetch from the vendors' own pages this phase. |
| D5 | Stackup hosted bundler serves Pharos | **VERIFIED — no** | Chain list + repo archived 2024-08-12. |
| D6 | Candide hosted bundler serves Pharos | **UNVERIFIED** | No Pharos in lists found, but Voltaire repo now 404 — primary source unreachable; cannot fully verify. |
| D7 | Public RPC serves bundler methods | **VERIFIED — no** | Live probe: gateway rejects `eth_supportedEntryPoints` / `eth_sendUserOperation` (§1.3). |
| D8 | Chain ID 688689 / EP v0.7.0 live | **VERIFIED** | Live probes: `eth_chainId` → `0xa8231`; `eth_getCode` returns full EP bytecode (§1.3). |
| D9 | `debug_traceCall` on public RPC | **VERIFIED — absent** | Live probe `-32012`, fresh traceId `1a25172f46d1bc25` (§1.3). |
| S1 | Rundler licence LGPL-3.0/GPL-3.0 | **VERIFIED** | Fresh fetch of main README licence section. |
| S2 | Rundler EP v0.7 compat (v0.11.0) | **VERIFIED** | v0.11.0 release notes (v0.8/v0.9 added) + arch doc listing v0.6–v0.9; v0.10.1 is v0.6/v0.7 only. |
| S3 | Rundler latest stable pin | **VERIFIED — v0.11.0** (2026-02-12); v0.12.0-beta.1 exists — do not pin a beta. | GitHub releases API + Docker Hub tags. |
| S4 | Alto licence GPL-3.0 | **VERIFIED** | npm registry metadata `GPL-3.0-or-later`. |
| S5 | Alto EP v0.7 compat | **VERIFIED** | Pimlico self-host guide (official, updated 2026-11-10): v0.6–v0.9 + EIP-7702. |
| S6 | Alto version to pin | **UNVERIFIED — do not pin** | npm 0.0.21 (2026-08-18) vs GitHub releases 0.0.19 (2025-07-14) vs Tenderly "1.2.8" — unresolved conflict. |
| S7 | Skandha as self-hosted option | **PARTIALLY VERIFIED** | MIT licence + active (v2-2.4.6, 2026-09-04) verified; EP v0.7 support not re-confirmed from primary source. |
| S8 | Stackup-bundler as self-hosted option | **VERIFIED — not viable** | Repo archived, last push 2024-08-12. |
| S9 | Voltaire as self-hosted option | **UNVERIFIED** | Repo `candide-dev/voltaire` returns 404 (GitHub web + API) — location unconfirmed. |
| S10 | Safe mode on Atlantic at $0 | **BLOCKED** | No JS-tracer endpoint known; public RPC `-32012` (fresh); Alchemy free tier excludes Debug API (secondary source); Pharos docs `callTracer`-only; self-hosted node documented `callTracer`-only + heavy HW. |
| S11 | Self-hosted bundler at $0 (software + own box, unsafe mode, testnet test only) | **PARTIALLY VERIFIED — feasible** | Software free + verified licences; commodity hardware sufficient for demo load (no vendor HW minimum published — that part is unverified, not measured); $0 does not cover a Debug-API RPC, 24/7 free-tier uptime, or a self-hosted node. |
| S12 | Free hosting on a $0 cloud tier (24/7) | **UNVERIFIED** | No free-tier cloud offering was verified to run a bundler 24/7 at $0; free tiers sleep/cap hours. Feasible only on hardware the user already runs. |

---

## 6. Exact commands used (reproducible)

```bash
# Live probes (2026-12-07 ~17:00 UTC), public RPC only, read-only:
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"eth_getCode","params":["0x0000000071727De22E5E9d8BAf0edAc6f37da032","latest"]}'
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":3,"method":"eth_supportedEntryPoints","params":[]}'
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":4,"method":"eth_sendUserOperation","params":[{},"0x0000000071727De22E5E9d8BAf0edAc6f37da032"]}'
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":5,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"callTracer"}]}'

# Docs / registries fetched:
# https://docs.pimlico.io/guides/supported-chains (in-page find "Pharos" → 0 hits; crawled 2026-12-07 17:00 UTC)
curl -s https://docs.pimlico.io/llms-full.txt -o /tmp/pimlico-llms.txt   # 44,590 lines; grep -ci pharos → 0; grep -c 688689 → 0
curl -s 'https://api.github.com/repos/alchemyplatform/rundler/releases?per_page=5'   # latest stable v0.11.0, 2026-02-12
curl -s 'https://api.github.com/repos/alchemyplatform/rundler/releases/tags/v0.11.0'  # "Support for entrypoint v0.8 and v0.9"
curl -s 'https://hub.docker.com/v2/repositories/alchemyplatform/rundler/tags?page_size=5&ordering=last_updated'  # v0.12.0-beta.1 (2026-07-23), v0.11.0 (2026-02-12)
curl -s 'https://raw.githubusercontent.com/alchemyplatform/rundler/main/README.md'  # licence LGPL-3.0/GPL-3.0; EP list (stale: v0.6/v0.7)
curl -s 'https://raw.githubusercontent.com/alchemyplatform/rundler/v0.11.0/README.md' # same stale EP list
curl -s 'https://raw.githubusercontent.com/alchemyplatform/rundler/main/docs/architecture/entry_point.md'  # EP v0.6–v0.9, canonical addresses
curl -s 'https://registry.npmjs.org/@pimlico/alto/latest'   # 0.0.21, GPL-3.0-or-later
curl -s 'https://registry.npmjs.org/@pimlico/alto'          # 0.0.21 published 2026-08-18; 0.0.19 2025-07-14
curl -s 'https://api.github.com/repos/pimlicolabs/alto/releases?per_page=3'  # latest @pimlico/alto@0.0.19, 2025-07-14
curl -s 'https://api.github.com/repos/etherspot/skandha'    # MIT, not archived, pushed 2026-09-04
curl -s 'https://api.github.com/repos/etherspot/skandha/releases?per_page=2' # v2-2.4.6, 2026-09-04
curl -s 'https://api.github.com/repos/stackup-wallet/stackup-bundler'  # GPL-3.0, archived, pushed 2024-08-12
curl -s -o /dev/null -w '%{http_code}\n' 'https://github.com/candide-dev/voltaire'  # 404
curl -s 'https://api.github.com/repos/candide-dev/voltaire' # {"message":"Not Found"}
# Web searches: "Pharos Atlantic testnet ERC-4337 bundler eth_sendUserOperation 688689";
# "Pimlico bundler supported chains Pharos 2026"; "Alchemy Bundler API supported chains list Pharos";
# "Rundler bundler latest release version EntryPoint v0.7 license";
# "Alto bundler Pimlico latest version license EntryPoint v0.7";
# "Candide bundler supported chains list Pharos ZeroDev Biconomy Stackup supported networks";
# "Alchemy Bundler API supported chains Wallet API Pharos gas sponsorship"
```

---

## 7. Open items for the next phase (not resolved here)

1. **Probe ZAN first** once x402 credits/JWT exist — still the most promising unprobed Debug-API candidate (prior phases); record the exact JS-tracer error/success. Alchemy second (needs API key; note free-tier Debug exclusion makes $0 safe mode doubtful there).
2. **EntryPointSimulations deployment on Atlantic** — open since Phase 8.2 §2.8; needs an `eth_getCode` probe against the canonical v0.7 simulations address (not supplied in this task's context — do not guess it).
3. **Alto version resolution** at install time (npm vs GitHub vs Tenderly lines).
4. **Rundler README staleness** — top-level README still lists EP v0.6/v0.7 only while the arch doc + v0.11.0 release notes say v0.6–v0.9. Cosmetic for Atlantic, but the repo docs should not be cited for EP coverage without the arch doc.
5. **Voltaire repo location** — `candide-dev/voltaire` 404s; confirm whether the project moved orgs before citing it again.
6. **Skandha EP v0.7** — confirm from a primary source (repo code/docs) before recommending it as more than a fallback.
7. **Docs corrections folded in from this phase:** (a) Rundler pin moves v0.10.1 → **v0.11.0** (stable, EP v0.6–v0.9 per release notes + arch doc); (b) the "Rundler supports v0.6–v0.9" claim is now true for ≥ v0.11.0 but still false for v0.10.1 — version-qualify it everywhere; (c) Pimlico `llms-full.txt` is now 44,590 lines (was 81,060 in Phase 3) — future "0 hits" claims must cite the fresh line count.

---

## 8. Sources

- Live probes §1.3 (this report, 2026-12-07 ~17:00 UTC, public RPC, read-only).
- Pimlico supported chains: https://docs.pimlico.io/guides/supported-chains (fetched 2026-12-07 17:00 UTC; 0× Pharos).
- Pimlico docs dump: https://docs.pimlico.io/llms-full.txt (44,590 lines; 0× pharos, 0× 688689).
- Pimlico Alto self-host guide: https://docs.pimlico.io/references/bundler/self-host (updated 2026-11-10; EP v0.6–v0.9 + EIP-7702; Node.js 24, pnpm, Foundry).
- Rundler repo/releases: https://github.com/alchemyplatform/rundler (README licence section; v0.11.0 release notes PR #1246; `docs/architecture/entry_point.md`).
- Docker Hub: https://hub.docker.com/v2/repositories/alchemyplatform/rundler/tags (v0.12.0-beta.1 2026-07-23; v0.11.0 2026-02-12).
- npm: https://registry.npmjs.org/@pimlico/alto (0.0.21, 2026-08-18, GPL-3.0-or-later).
- GitHub API: etherspot/skandha (MIT, v2-2.4.6, 2026-09-04); stackup-wallet/stackup-bundler (GPL-3.0, archived, 2024-08-12); candide-dev/voltaire (404); pimlicolabs/alto releases (@pimlico/alto@0.0.19, 2025-07-14).
- Alchemy: blog 2026-03-11 (Pharos RPC + Debug API claim); changelog 2026-11-19 (gas sponsorship on Elysium, Pharos node upgrade to `pharos_community_v0.18.1`; no Pharos bundler announcement).
- Alchemy hosted Bundler chain list (SoftwareOne marketplace listing): Ethereum, Optimism, Arbitrum, Polygon, Base, Zora, Frax, Polynomial, Shape — no Pharos.
- Biconomy supported networks (DeepWiki mirror of Biconomy docs); Eco.com bundler/infrastructure comparisons 2026 (provider coverage tables; Alchemy free-tier Debug/Trace exclusion via markaicode.com comparison, secondary).
- Tenderly docs (Alto 1.2.8 citation — version-line conflict, §2.2).
- Prior phases: `PHASE_8_2_BUNDLER_FEASIBILITY_REPORT.md`, `ATLANTIC_BUNDLER_FEASIBILITY.md`, `BUNDLER_COMPATIBILITY_MATRIX.md`, `DEBUG_RPC_REQUIREMENTS.md`, `docs/BUNDLER.md`, `ERC7562_REMEDIATION_DESIGN.md` (read first, per task).

**No deployment, no broadcast, no UserOperation submitted, no wallet, no private key, no spending. $0 spent.**
