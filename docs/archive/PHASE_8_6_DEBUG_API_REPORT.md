# Phase 8.6 — Debug API Report

**Project:** GasPass — Pharos Atlantic Testnet (chain ID 688689) only
**Date:** 2026-12-07, probes ~17:00 UTC / ~23:00 Dhaka
**Mode:** Research + read-only public-RPC probes + public docs fetched live. No deployment, no transactions, no private keys, no wallet imports, no Mainnet, no spending, no sign-ups, no payment information, no source-code changes.
**Status key:** VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / BLOCKED.
**Sergeant report (source):** `PHASE_8_6_FREE_INFRASTRUCTURE_VALIDATION.md`.

Requirement reminder: the question is not "`debug_traceCall` exists" but "`debug_traceCall` accepts a **JavaScript tracer**" (Rundler/Alto safe mode). `callTracer`-only is insufficient for ERC-7562 enforcement.

---

## 0. Verdict (one paragraph)

**No genuinely free endpoint is verified to provide the `debug_traceCall` + JavaScript-tracer capability Rundler/Alto need for safe mode on Atlantic, so T13 live safe-mode verdict remains BLOCKED.** The strongest lead is still ZAN (free tier exists on paper, Atlantic served, `debug_traceCall` not in its blocked-methods list) — but whether its free tier actually serves `debug_traceCall`, and whether any ZAN/Pharos node accepts a JS tracer, is **unproven without user credentials**, and must not be claimed. Alchemy is now **proven BLOCKED on its free tier** by Alchemy's own support docs (Debug/Trace require Pay-As-You-Go or Enterprise), and Alchemy's own `debug_traceCall` reference lists only `callTracer`/`prestateTracer` — no JS tracer even on paid. dRPC and GetBlock are likewise not free-verified. On funding: the official faucet's amount is **unverified from any official source** (portal returns no extractable text); the best-corroborated third-party figure is 0.2 PHRS/24 h, which would cover the deployment plan only after ~6 days of claims, and a conflicting older figure (0.01 PHRS/12 h) would make it effectively insufficient. **Do not promise a $0 safe-mode bundler or a one-day funded deployment.**

---

## 1. Fresh live re-confirmation (public RPC)

Read-only `curl` probes, 2026-12-07 17:00:26 UTC, `https://atlantic.dplabs-internal.com`:

```bash
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
# {"jsonrpc":"2.0","id":1,"result":"0xa8231"}  -> 688689 VERIFIED

curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"callTracer"}]}'
# {"error":{"code":-32012,"message":"Method \"debug_traceCall\" is not available on this public endpoint.","data":{"traceId":"1a25173244ee4909"}},"id":2,"jsonrpc":"2.0"}

# JS-tracer variant, tracer = "{fault:function(){},step:function(){},result:function(){return {};}}"
# -> identical -32012, traceId "1a251732925525f9"

curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":4,"method":"eth_getCode","params":["0x0000000071727De22E5E9d8BAf0edAc6f37da032","latest"]}'
# -> returns bytecode starting 0x6080604052... (EntryPoint live, VERIFIED)
```

| Item | Verdict |
|---|---|
| Chain ID 688689 (`0xa8231`) | **VERIFIED** (fresh probe above) |
| EntryPoint v0.7.0 live at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | **VERIFIED** (fresh `eth_getCode` returns bytecode) |
| `debug_traceCall` on public RPC (callTracer and JS tracer) | **BLOCKED — VERIFIED ABSENT** (fresh −32012, new traceIds `1a25173244ee4909`, `1a251732925525f9`) |

---

## 2. Free Debug API options

### 2.1 Alchemy — BLOCKED on free tier (VERIFIED, official source)

- **Free tier:** 30M compute units/month, 300 CU/s (Alchemy pricing page, fetched live 2026-12-07; Alchemy support article, same day).
- **Debug/Trace on free:** **NO — proven by Alchemy's own support docs.** `https://support.alchemy.com/articles/8414803342-what-are-compute-units-cus-and-throughput-compute-units-cups`, §"Debug API and Trace API plan requirement" (fetched live 2026-12-07 17:00 UTC): *"`debug_traceCall`, `debug_traceBlockByNumber`, `debug_traceTransaction`, and the other Debug API and Trace API methods are not available on the Free plan. They require Pay-As-You-Go or Enterprise."* Corroborated by multiple independent secondary comparisons re-checked against Alchemy's pricing pages 2026-12-02/03/04 (Chainstack free-RPC guide, BoltRPC, Markaicode): "Free has no Debug API or Trace API."
- **Paid cost if the $0 budget were ever lifted:** Pay-As-You-Go $0.50/1M CU (first 300M/mo, then $0.45); `debug_traceCall` = 40 CU + **1,000 throughput CU (CUPS)** per call (same Alchemy support article, CU table). A single trace already exceeds the free plan's 300 CUPS throughput — i.e. Debug API is structurally incompatible with the free tier, not just a quota question.
- **Atlantic served:** claimed — Alchemy blog 2026-03-11 "Full API coverage including WebSockets, RPC APIs, and Debug API" for Pharos (carried from Phase 8.1/8.2; not re-fetched this phase). **PARTIALLY VERIFIED** as a claim only.
- **JS tracer, even on paid:** **UNVERIFIED, with evidence against.** Alchemy's own `debug_traceCall` reference (`https://www.alchemy.com/docs/reference/trace_call-vs-debug_tracecall`, fetched live 2026-12-07): *"`tracer` — String to specify the type of tracer. Currently supports `callTracer` and `prestateTracer`"* — no custom/JS tracer listed. This is Alchemy's generic (Ethereum) reference, not a Pharos-specific statement, so it does not prove Pharos behaves the same — but it removes any basis for assuming a JS tracer works on Alchemy/Pharos even after paying.
- **Verdict: BLOCKED (free tier).** A free Alchemy key does **not** grant Debug API access — exactly the assumption the task warned against. Do not provision-and-pray; the docs already answer it.

### 2.2 ZAN — PARTIALLY VERIFIED as the best lead; UNVERIFIED end-to-end (needs user credentials)

Evidence verified from ZAN's own docs, fetched live 2026-12-07 17:00 UTC:

- **Atlantic served:** `https://docs.zan.top/docs/node-service` (updated 2026-07-30): ecosystem table lists `` `pharos` | mainnet, atlantic ``. **VERIFIED.**
- **Free tier exists:** `https://docs.zan.top/docs/quick-start-guide` (updated 2026-11-12): *"After completing the registration and login for a ZAN account, you can start for a free plan immediately!"*; *"The free plan includes a default of **150 million** credits, valid for **30** days."* API-key endpoint pattern `https://api.zan.top/node/v1/{chain}/{network}/{apiKey}`. Secondary reviews corroborate 150M credits/month, ~15M requests, up to 3 API keys, 270 credits/sec on Free; Growth $49/mo, Pro $299/mo. **PARTIALLY VERIFIED** (official quickstart + consistent secondary sources; the live plan-specifications page itself was not opened this phase).
- **`debug_traceCall` priced, not blocked:** same node-service page — representative (Ethereum) credit table: `debug_traceTransaction`, `debug_traceCall` = **80 credits**; blocked-methods list is `eth_accounts`, `eth_sign`, `personal_sign`, `eth_sendTransaction`, `eth_signTransaction`, `debug_traceTransaction`, `debug_traceBlockByNumber`, `debug_traceBlockByHash` — **`debug_traceCall` is NOT in it**. Note the table is explicitly labelled representative for Ethereum: *"Different chains have their own method enums with chain-specific pricing"* — Pharos pricing may differ. **PARTIALLY VERIFIED.**
- **Free tier includes `debug_traceCall`?** **UNVERIFIED — no public statement found.** No ZAN page fetched states a per-method exclusion (or inclusion) for the free tier. The 80-credit price is a cost, not a permission.
- **JS tracer supported?** **UNVERIFIED — no statement found anywhere in ZAN docs fetched.** ZAN documents method names and credit costs, not tracer types. The upstream Pharos node is documented `callTracer`-only (Pharos JSON-RPC docs, prior phases), which is positive evidence *against* a JS tracer on any Pharos-backed endpoint, ZAN included — unless ZAN runs different node software, which is unstated.
- **Caveat / tension found:** the same node-service page now documents an **x402 gateway** (`POST /rpc/{ecosystem}/{network}`, `Authorization: Bearer <jwt>`, *"Credits are prepurchased via x402 payment and deducted per call"*, auto-purchase on insufficient credits). That sits uneasily beside the API-key free tier in the quickstart; it is unclear whether new sign-ups get the 150M-credit API-key free plan, the x402 pay-per-call path, or both. **Do not assume the free tier is still the onboarding path in Dec 2026.**
- **What would settle it (needs user):** user creates a ZAN account + free API key (registration, no payment), then probe `debug_traceCall` with (a) `callTracer`, (b) minimal JS tracer against the Pharos Atlantic endpoint and record the exact error/success. No probe was possible in this phase: no credentials were available and none were requested.
- **Verdict: PARTIALLY VERIFIED (lead) / UNVERIFIED (capability).** Most promising unprobed candidate, unchanged from Phase 8.2 — but still a hypothesis, not a solution.

### 2.3 GetBlock — UNVERIFIED; effectively BLOCKED for safe mode

- **Pharos served:** `https://docs.getblock.io/api-reference/pharos/` (fetched live 2026-12-07): lists Pharos with `debug_*` trace namespace, incl. `debug_traceCall` / `debug_traceTransaction`, and a "Testnet: The Atlantic testnet" note. **PARTIALLY VERIFIED** as a docs claim.
- **Internal inconsistency in that same page:** "Network Information" table says Chain ID **1672** (Pacific mainnet), while "Supported Networks" table says Mainnet **688689** (Atlantic's ID) — the page conflates mainnet/testnet. Atlantic serving via GetBlock is therefore **UNVERIFIED** despite the page's claim.
- **JS tracer:** no tracer statement found in the fetched page. Phase 8.2 reported GetBlock's Pharos page stating trace methods "currently support only the callTracer tracer" — **that line was NOT re-found in today's fetch** (524 lines, no such text); treat as carried, not re-verified. Either way, no JS-tracer support is documented.
- **Free tier:** GetBlock Free = 50,000 CU/day, 20 RPS (secondary comparisons, Dec 2026); whether Debug API is included on Free is **unstated in the fetched page** — **UNVERIFIED**. Phase 8.2 reported debug methods as Dedicated-Node tier only; not re-verified today. Requires an access token to probe.
- **Verdict: UNVERIFIED (free Debug API + JS tracer + Atlantic serving all unproven).**

### 2.4 dRPC — BLOCKED on free tier; Atlantic serving UNVERIFIED

- **Free tier excludes debug/trace:** secondary comparisons checked against dRPC's own pricing page 2026-12-03 (Chainstack dRPC overview + alternatives guides): Free = 50M CU pool/month (~2.5M requests), 25 RPS, *"Public nodes only; no archive, debug and trace or WebSocket"*; debug/trace on paid plans (Pro $49/mo, Scale $199/mo, pay-as-you-go $6/1M requests). **PARTIALLY VERIFIED** (secondary, but consistent across three independent Dec-2026 checks against the live pricing page; dRPC's own pricing page was not opened this phase).
- **Pharos/Atlantic served:** `https://drpc.org/chainlist/pharos-mainnet-rpc` (fetched live 2026-12-07) shows tabs "Mainnet, Atlantic Testnet" and public endpoint `https://pharos.drpc.org` — but every chain ID shown is **1672 / 0x688 (mainnet)** and no Atlantic endpoint URL appears in the fetched text. **Atlantic serving UNVERIFIED; mainnet serving only is what the page evidences.**
- **JS tracer:** no statement found. **UNVERIFIED.**
- **Verdict: BLOCKED (free tier excludes Debug API); Atlantic endpoint itself UNVERIFIED.**

### 2.5 Nirvana — UNVERIFIED

- Listed as a Pharos RPC provider on the official Pharos RPC page (`https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md`, re-fetched live 2026-12-07: providers listed are exactly ZAN, Nirvana, Alchemy — no URLs, no method lists). No Nirvana pricing, free-tier, debug or tracer documentation was found in searches this phase.
- **Verdict: UNVERIFIED on every axis (free tier, Debug API, JS tracer, Atlantic serving).**

### 2.6 Other credible providers checked

| Provider | Atlantic? | Free Debug API? | Verdict |
|---|---|---|---|
| Chainstack | No Pharos/Atlantic listing found | Debug/trace on paid plans only (3M RU/mo free, no debug) | **NOT APPLICABLE** to Atlantic; free-debug pattern consistent (paid-only) |
| QuickNode | No Pharos/Atlantic listing found | 1-month trial only, not a permanent free plan | **NOT APPLICABLE** |
| Infura / Ankr | No Pharos/Atlantic listing found | Debug not on free (Infura Core, Ankr Freemium) | **NOT APPLICABLE** |
| PublicNode / 1RPC / LlamaRPC | No Pharos endpoints | — | **NOT APPLICABLE** |
| Dwellir | No Pharos listing found; its docs do show `debug_traceCall` with callTracer/prestateTracer on other chains, and debug on paid ($49+) plans only | — | **NOT APPLICABLE** to Atlantic |
| Self-hosted Pharos node | `full.conf` has no debug/tracer keys (Phase 8.1/8.2, carried) | — | **UNVERIFIED, evidence points NO for JS tracer** (docs: callTracer-only where enabled) |

**Pattern across the market:** Debug/Trace APIs are systematically a paid-tier feature (Alchemy, dRPC, Chainstack, Infura, GetBlock, Dwellir all gate them behind paid plans). There is no known provider whose free tier is documented to include `debug_traceCall`, let alone a JS tracer, on any chain — and none at all for Atlantic.

### 2.7 Debug API summary

| Provider | Free tier exists? | Debug API on free? | Atlantic served? | JS tracer? | Verdict |
|---|---|---|---|---|---|
| Public RPC | Yes (keyless) | **No — VERIFIED −32012** | Yes | No | **BLOCKED** |
| Alchemy | Yes, 30M CU/mo | **No — VERIFIED (official support docs)** | Claimed | Unstated (docs list callTracer/prestateTracer only) | **BLOCKED (free)** |
| ZAN | Yes, 150M credits/30 d (official quickstart) | **Unstated** | **Yes (official docs)** | **Unstated** | **PARTIALLY VERIFIED lead / UNVERIFIED capability** |
| GetBlock | Yes, 50k CU/day | Unstated | Confused (1672 vs 688689 on one page) | Unstated | **UNVERIFIED** |
| dRPC | Yes, 50M CU/mo | **No (pricing page, via secondary checks)** | Unverified (only mainnet 1672 evidenced) | Unstated | **BLOCKED (free) / UNVERIFIED (Atlantic)** |
| Nirvana | Unknown | Unknown | Listed by Pharos docs | Unknown | **UNVERIFIED** |

**Bottom line for safe mode:** no free verified JS-tracer endpoint exists. T13 remains **BLOCKED**. The only next step is a credentialed probe of ZAN (user creates free account/key; probe callTracer then JS tracer), and even a ZAN success on `debug_traceCall` would still need the JS-tracer test to pass — the Pharos node's documented callTracer-only behaviour is evidence against it.

---

## 3. Free PHRS faucet check

### 3.1 Deployment-plan funding need (given)

- All 7 contracts ≈ 16.5M gas ≈ **0.0165 PHRS** at measured 1 gwei base fee.
- Plus paymaster deposit (amount not fixed in this phase) and **≥1 PHRS stake**.
- **Hard floor before any deposit: ≈ 1.0165 PHRS.** Realistic need with a small deposit + builder gas buffer: **~1.1–1.5 PHRS**. A single faucet claim cannot fund the plan under any reported figure.

### 3.2 Official faucet — https://testnet.pharosnetwork.xyz

- **Existence / official source:** **PARTIALLY VERIFIED.** The URL is corroborated as the official testnet portal by many independent guides (Gate Learn, MEXC, Bitget, Binance Square, CoinLaunch, AirdropStop) and by prior phases (Pharos-authored Stylus skill lists it as the testnet faucet). The official docs site has no standalone faucet page (prior-phase finding, not re-checked).
- **Live status / amount / cooldown / eligibility:** **UNVERIFIED from any official source.** `browser.open` on `https://testnet.pharosnetwork.xyz/` on 2026-12-07 17:00 UTC returned **no extractable text** (JS-rendered portal; same result as Phase 1). No claim was attempted — a claim requires wallet connect + CAPTCHA, i.e. user action; no transaction was requested or broadcast.
- **Best-corroborated third-party figure:** **0.2 PHRS every 24 hours**, CAPTCHA/human verification required, wallet connect required (Gate Learn; MEXC guide; Binance Square guide; CoinLaunch; AirdropStop — all describing the official portal, consistent across sources, but all 2025-era, none an official Pharos statement).
- **Conflicting older figure:** **0.01 PHRS every 12 hours** for the same official portal (Odaily / AiCoin tutorials, ~370 days old; also Bitget's faucet compilation lists 0.01/12 h entries). The 0.2 figure is more recent and more widely repeated, but the conflict cannot be resolved from public text — the live portal must be read by the user (or a browser session) to settle it.
- **Context flag:** Pharos Pacific Mainnet is live since April 2026 (PROS token; airdrop claim ended 2026-11-01 per AirdropStop). Whether the Atlantic faucet is still funded/maintained in Dec 2026 is **not established by any source fetched today** — the 0.2/24 h figure may be stale.
- **Sufficiency vs plan, IF 0.2/24 h holds:** 5 days → 1.0 PHRS (still **short** of the 1.0165 floor); **6 days → 1.2 PHRS** (covers floor + ~0.18 PHRS deposit/buffer — thin, no margin for failed/reverted deployment txs, which on Pharos are charged by gas_limit). **Sufficient only after ~6 days of daily claims, with no margin.**
- **Sufficiency vs plan, IF 0.01/12 h holds:** 0.02/day → **~51 days** to 1.02 PHRS. **Effectively insufficient.**
- **Verdict: PARTIALLY VERIFIED (existence) / UNVERIFIED (amount, cooldown, current availability, sufficiency).**

### 3.3 ZAN faucet — https://zan.top/faucet/pharos — UNVERIFIED

- Listed in multiple 2025 guides; reported figures **conflict**: 0.2 PHRS/24 h, registration required (Gate Learn, Binance Square) vs 0.01 PHRS/24 h (Odaily/AiCoin). The ZAN faucet page was **not** successfully read this phase. Registration required in either account.
- **Verdict: UNVERIFIED (amount, availability, current status).**

### 3.4 Third-party faucets (not official — use only as supplements, verify before relying)

| Faucet | Reported amount / cadence | Eligibility / friction | Source | Verdict |
|---|---|---|---|---|
| faucet.trade — Pharos Atlantic Testnet PHRS Faucet | 0.1 PHRS/request if wallet holds ≥0.005 ETH (mainnet); else 0.05 PHRS; once/day | ETH-balance gating; third-party | faucet.trade page (search snippet, crawled 2026-12-07) | **PARTIALLY VERIFIED** (listing) |
| Stakely PHRS faucet | 0.01 PHRS per claim (latest-tx table shows repeated 0.01 PHRS); status "Active"; total requests 492 | Requires sharing request ID publicly on X/Twitter; no registration | Stakely page (search snippet) | **PARTIALLY VERIFIED** (listing; amount evidenced by its own tx table) |
| Zalalena faucet | Amount unstated in fetched text; up to 10 claims/day, 60-min cooldown, CAPTCHA required | CAPTCHA; no login | faucet.zalalena.com (search snippet) | **PARTIALLY VERIFIED** (rules) / **UNVERIFIED** (amount) |
| FaroSwap / ZenithSwap / Zentrafi faucets | 0.01 PHRS/12 h (FaroSwap); USDT/USDC only (ZenithSwap); 0.2 PHRS/24 h (Zentrafi, per Odaily) | Third-party DEX faucets; some links may be dead (ZenithSwap "failed to claim" per Gate) | 2025 guides | **UNVERIFIED** (stale, not re-checked) |
| Bitget Wallet faucet centre | 0.015 PHRS/12 h | Bitget Wallet app required | Bitget compilation (2025) | **UNVERIFIED** (stale) |
| Official Discord faucet | "Maximum 0.2 PHRS per 24-hour period" | Discord membership | CryptoThreads guide (secondary) | **UNVERIFIED** (no official Discord source fetched) |

### 3.5 Funding arithmetic — stacking scenario

If the official 0.2/24 h figure holds AND one third-party source adds ~0.05–0.1/day, the ~1.02 PHRS floor is reachable in **~4–5 days** of daily claims across two faucets, with a thin deposit margin. If the official figure is 0.01/12 h, stacking all listed third-party faucets (~0.05/day combined, optimistically) still needs **~2–3 weeks**. Either way: **no same-day $0 funding path to the full deployment plan exists on the evidence available; funding is a multi-day accumulation task, and its first step is a live read of the official portal by the user (wallet connect + CAPTCHA), which this phase could not perform.**

---

## 4. What was NOT done (scope compliance)

- No account created, no API key provisioned, no payment information entered, no paid trial started, no credits purchased — $0 spent.
- No transaction requested or broadcast; no wallet connected; no private key or seed handled.
- No source code modified. Only report files were written.
- No ZAN/Alchemy/GetBlock/dRPC endpoint was probed live (all require credentials the project does not hold).

## 5. Recommended next steps (for the parent / user — not executed)

1. **ZAN probe (cheapest unblocked step):** user creates a ZAN free account + API key, hands the key to the agent transiently (never in chat), agent probes Pharos Atlantic `debug_traceCall` with `callTracer` first, then the minimal JS tracer; record exact responses. If the JS tracer answers, re-test safe mode; if it errors "tracer not supported", ZAN is closed and safe mode has no remaining free lead.
2. **Alchemy:** do not pursue for free Debug API — officially excluded. Only revisit if the budget decision changes to PAYG, and even then the JS-tracer question must be probed first (Alchemy docs list only callTracer/prestateTracer).
3. **Faucet live check:** user opens https://testnet.pharosnetwork.xyz in a browser session, reads the current claim amount + cooldown from the portal itself, and reports it; that single observation resolves the 0.2 vs 0.01 conflict. Then start daily claims (~6 days at 0.2/day) plus one third-party faucet in parallel.
4. **If ZAN fails and no budget is approved:** safe mode stays BLOCKED; the only documented path remains unsafe/private-mempool mode (Rundler `ENABLE_UNSAFE_FALLBACK=true` / Alto `--safe-mode false`, trusted sources only) — a conscious, documented weakening, not a production solution.

## 6. Sources (all fetched 2026-12-07 ~17:00 UTC unless noted)

- Live probes: `https://atlantic.dplabs-internal.com` (§1; traceIds `1a25173244ee4909`, `1a251732925525f9`).
- Alchemy support, CU/CUPs + plan requirement: https://support.alchemy.com/articles/8414803342-what-are-compute-units-cus-and-throughput-compute-units-cups (§"Debug API and Trace API plan requirement").
- Alchemy pricing: https://www.alchemy.com/pricing (Free 30M CU/mo).
- Alchemy `debug_traceCall` reference (callTracer/prestateTracer only): https://www.alchemy.com/docs/reference/trace_call-vs-debug_tracecall.
- ZAN Node Service (pharos mainnet+atlantic; 80-credit debug_traceCall; blocked list): https://docs.zan.top/docs/node-service.
- ZAN Quickstart (Free) (150M credits/30 days): https://docs.zan.top/docs/quick-start-guide (updated 2026-11-12).
- Pharos RPC providers page (ZAN, Nirvana, Alchemy only): https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md.
- GetBlock Pharos reference: https://docs.getblock.io/api-reference/pharos/.
- dRPC Pharos chainlist: https://drpc.org/chainlist/pharos-mainnet-rpc.
- dRPC free-tier debug exclusion (via secondary checks of dRPC pricing page, 2026-12-03): https://chainstack.com/drpc-provider-overview/ and https://chainstack.com/learn/compare/top-6-dwellir-alternatives/.
- Alchemy free-tier Debug exclusion (secondary corroboration, re-checked Dec 2026): https://chainstack.com/learn/compare/free-ethereum-rpc/, https://boltrpc.io/blog/alchemy-alternative.
- Faucet figures (third-party guides, 2025-era, conflicting): https://www.gate.com/learn/articles/pharos-a-modular-l1-focused-on-high-performance--rwa-on-chaining/9164; https://blog.mexc.com/crypto-news/pharos-network-airdrop-2026-guide-tge-details-institutional-layer-1-overview/; https://www.odaily.news/en/post/5207915; https://www.airdropstop.com/airdrops/pharos; https://faucet.trade/pharos-atlantic-testnet-phrs-faucet; https://faucet.zalalena.com/pharos.
- Prior-phase repo docs read first: `PHASE_8_2_BUNDLER_FEASIBILITY_REPORT.md`, `DEBUG_RPC_REQUIREMENTS.md`, `BUNDLER_COMPATIBILITY_MATRIX.md`, `docs/BUNDLER.md`, `docs/PHAROS_COMPATIBILITY.md`.
