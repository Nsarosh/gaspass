# Pharos Compatibility Report — GasPass (Phase 1)

> **CORRECTION (Phase 8.5.87 Session 2, 2026-12-11): the ChallengeSponsor
> requirement is real.** Sections 4, 5, 8.6, and 10 below were written
> 2026-12-07 before the official guide/announcement reached the team and
> their "no such official requirement / competition UNVERIFIED" claims
> are **superseded**. Current facts: Atlantic 688689; ChallengeSponsor
> `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, ReferenceApp
> `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, SponsorRegistry
> `0x6971878d08a820dcd2ac83a879752788ade4f6c5`; Step 2 quotas
> A 0.02 / B 0.01 / C 0 PROS; mandatory ≥2 quota-boundary checks +
> B clean control transaction + confirmed receipts; artifacts Git repo,
> README, verification scripts, tx hashes; judging usefulness, boundary
> verification, reproducibility. Deadlines: announcement final
> Sat 19 Dec 2026 23:59 UTC+8 (21:59 Dhaka), email requests by
> 16 Dec 21:59 Dhaka to `code@pharos.xyz`, guide campaign 7–17 Dec —
> plan conservatively for 17 Dec pending confirmation. Canonical
> reconcile: `SUBMISSION_ROUTE_AND_READINESS.md`; evidence plan:
> `evidence/challenge-sponsor/`. The dated research below is preserved
> as history where it does not conflict with this banner.

**Date:** 2026-12-07
**Status:** Research only. Nothing is deployed, nothing is tested, no contract code exists yet.
**Sources:** Official Pharos docs (docs.pharos.xyz), official site (pharos.xyz), official GitHub org (github.com/PharosNetwork), and the official Pharos Agent Arena site. Every fact below cites its source. Anything not verifiable in those sources is marked **UNVERIFIED**.

---

## 1. Verified network facts — Pharos Atlantic Testnet

| Fact | Value | Official source |
|---|---|---|
| Network name | Pharos Atlantic Testnet | https://docs.pharos.xyz/getting-started/network/atlantic-testnet.md |
| Chain ID | **688689** (0xa8231) | Same page |
| RPC (public, HTTP) | **https://atlantic.dplabs-internal.com** | Same page |
| WSS (public) | **wss://atlantic.dplabs-internal.com** | Same page |
| Block explorer | **https://atlantic.pharosscan.xyz/** | Same page |
| Native token | **PHRS, 18 decimals** | https://docs.pharos.xyz/developer-guide/x402/x402-atlantic-testnet.md (facilitator code: `nativeCurrency: { name: "PHRS", symbol: "PHRS", decimals: 18 }`, chain 688689). Note: the Atlantic network page itself does not state the token symbol. |
| Public RPC rate limit | 500 requests / 5 min | Atlantic Testnet page |
| Max pending TXs per address | 64 | Atlantic Testnet page |
| Additional RPC providers (docs-listed) | ZAN, Nirvana, Alchemy (no endpoint URLs on the overview page) | https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md |
| Mainnet (contrast) | Pacific Mainnet, chain ID **1672**, token **PROS**, RPC https://rpc.pharos.xyz, explorer https://www.pharosscan.xyz | https://docs.pharos.xyz/getting-started/network/pacific-mainnet.md |

**Faucet:** https://testnet.pharosnetwork.xyz — listed as the testnet faucet in the Pharos-authored Stylus skill (https://github.com/essienjustice/pharos-stylus-skill/blob/HEAD/SKILL.md). Caveat: the live portal returned no extractable text on fetch, so claim amount, cooldown, and availability are **UNVERIFIED**. The official docs site has no testnet faucet page (the "Get PROS Gas" page is mainnet-only). Reported amounts in third-party guides (e.g. 0.2 PHRS / 24 h) are **unverified in official docs**.

**⚠️ Docs discrepancy (do not hard-code either value without a live check):** the official NFT guide's verify commands use `--chain-id 688688`, while the Atlantic Testnet page states **688689**. One of the two is wrong (likely a docs typo). Verify with a live `eth_chainId` call before deploying.

---

## 2. Verified EVM features

- **Fully EVM-equivalent L1** with standard Ethereum JSON-RPC: https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md
- **EIP-1559 supported** (base fee + priority fee); opcode pricing aligned with the Ethereum EVM gas table; base fee burned, priority fee to validator: https://docs.pharos.xyz/getting-started/gas-model.md
- **Transaction types:** `eth_sendRawTransaction` supports legacy, EIP-2930 (access list), and EIP-1559: JSON-RPC methods page.
- **Non-standard behaviour (documented, affects the build):**
  - Fee is **charged by gas_limit at inclusion time, not gas used**. A full EVM-style refund exists but does **not** reduce the charge. Set gas limit above expected use (docs recommend +20% buffer). **Consequence for GasPass:** the paymaster must cap `gas_limit` tightly per policy, because the sponsor is charged the full limit, not the actual consumption. **Measured update (2026-12-13/14):** sponsored settlement measured on Atlantic was gasUsed-based (vault fell by the exact gasUsed fee; quota reserve is `gasLimit x maxFee`) — see `docs/BOUNDARY_PROOF.md`. GasPass reserves conservatively by limit and settles by use; the documented charge-by-limit claim is not restated as measured fact.
  - **Parallel execution + Multi Concurrent Proposer (MCP):** priority fees are accumulated and credited to validators in a batch at epoch boundaries, not per-transaction.
  - **EVM ↔ WASM interoperability:** Pharos runs a second VM (Dora VM) for Rust/WASM (Stylus-style) contracts, with cross-VM calls: https://docs.pharos.xyz/developer-guide/interoperability.md
- **EVM version / hardfork (Cancun, Prague, etc.) — UNVERIFIED.** The docs EVM page is generic learning material; it states no Pharos EVM version or hardfork.
- **Precompile list — UNVERIFIED.** No precompile list appears in the official docs index (https://docs.pharos.xyz/llms.txt) or the JSON-RPC methods page.
- **EIP-7702 — UNVERIFIED.** A search of the official JSON-RPC methods page for "7702" returned no match; `eth_sendRawTransaction` lists only legacy / EIP-2930 / EIP-1559.

---

## 3. The "willPay" sponsorship mechanism — VERDICT: NOT A PHAROS MECHANISM

**The term "willPay" does not exist in any official Pharos source, and there is no documented Pharos sponsorship interface, contract, or RPC method under that name.**

Evidence of absence (checked 2026-12-07):
- Web searches for `"willPay" Pharos`, `"willPay" OR "will-pay" gas sponsorship`, and PharosNetwork docs for sponsored transactions / willPay / paymaster returned **zero** Pharos-related hits for "willPay".
- The complete official docs index (https://docs.pharos.xyz/llms.txt, ~180 pages) contains **no page** on sponsored transactions, gas sponsorship, paymasters, account abstraction, or "willPay".
- A text search of the official JSON-RPC methods page for "sponsor" returned **no match** — there is no sponsorship RPC method documented.
- The official "Canonical Contracts" page (https://docs.pharos.xyz/getting-started/canonical-contracts.md) lists **no** paymaster or sponsorship contract.

**What Pharos officially says about gas sponsorship instead:**
- Official site, https://www.pharos.xyz/agent-native — **"Gas Substitution"**, status **testnet**: *"Agents cannot pause mid-pipeline to manually source native gas tokens. Solution: Native gas abstraction and automated substitution enable uninterrupted, autonomous multi-step execution."* Its roadmap lists "Gas Substitution" as testnet Proof 1. "Sponsored execution control layers" is listed only as **EXPLORATION** and "Agent Authority & KYA" as **RESEARCH**. No interface, contract address, API, or transaction format is given on that page.
- The Sept 30, 2026 Agent Native announcement (press coverage, e.g. https://mpost.io/pharos-unveils-agent-native-upgrade-with-testnet-sponsored-transactions-and-ai-portals-for-realfi/) describes **"Sponsored Transactions"** as a protocol-level concept: *"separate the party initiating a transaction from the party paying gas."* Roadmap in the same coverage: gas sponsorship on testnet Q4 2026, mainnet H1 2027. **These are press reports, not technical documentation — no transaction format, contract, or endpoint is specified in any of them either.**

**Verdict for the build:** sponsorship on Pharos is, per official sources, a **native protocol-level "Gas Substitution" / "Sponsored Transactions" feature in testnet validation, with no published interface**. It is **NOT** ERC-4337, **NOT** a documented custom paymaster, and **NOT** a "willPay" function/contract. Any "willPay" interface in the master brief is **brief-supplied terminology, not Pharos terminology** — treat it as a name the project must define itself, not as something Pharos provides.

---

## 4. Account A / Account B — historical research (superseded, see banner)

**No official Pharos source defines "Account A" and "Account B" roles.** A web search for Pharos "Account A" "Account B" sponsor/user gas competition returned no Pharos result defining such roles; the official docs index has no such page.

The only role split Pharos itself documents is the generic one in the Sponsored Transactions announcement (see §3): **initiator/sender** (whose identity is preserved) vs. **sponsor** (application or approved sponsor who pays gas). That is the closest official analogue: in competition terms, Account A would map to the sponsor and Account B to the user/initiator — **but this mapping is inference from announcement wording, NOT a documented competition rule. The brief's Account A/B definitions must come from the competition materials, not from Pharos docs.**

---

## 5. The competition itself — historical research (superseded, see banner)

**No official "Pharos Gasless Sponsorship competition" could be verified.** No official Pharos source (docs, pharos.xyz, official GitHub) names such a competition, its tracks, deadlines, or the submission artifacts named in the brief.

The only official build competition found is the **Pharos Agent Arena · Season of AI** (https://pharos-agent-arena.vercel.app):
- **Status (verified on the site itself, 2026-12-07): "Submissions are closed. Thanks for building. Reviews are in progress, and the final leaderboard will be posted soon."**
- 31 tasks, all read. **No gas-sponsorship / GasPass / paymaster task exists.** (The closest, "Gas Fee Optimizer", is gas-*price timing*, not sponsorship.)
- Submission format per task page (representative, x402 task): a proof link reviewers can open (share link, tx hash on explorer, or deployed demo); a repo link if code was written; optional video (+50 points).
- ~~**No official source requires** a B control transaction hash or at
  least two quota boundary proofs~~ — **STALE, corrected 8.5.87:** the
  official guide/announcement does require ≥2 quota-boundary checks +
  B clean control + confirmed receipts via ChallengeSponsor (see banner).
  Exact-commit-hash / `SUBMISSION_PROOF.md` specifics remain unconfirmed.

Other official competitions (all closed): "Create Like a PRO · Agent Carnival" (150,000 PROS, Jun 8–Jul 21, 2026); Pharos Agent Centre Skill Builder Campaign (May 25–Jun 8, 2026).

**"GasPass" name check:** web search for "GasPass" + Pharos returns nothing Pharos-related. "GasPass" is a D'CENT Wallet feature for gas-free transactions (unrelated). "Pharos GasPass" is the project's own internal name, not an official Pharos term.

**Implication (superseded 8.5.87):** the official source has since been
supplied (guide + announcement; see banner and
`SUBMISSION_ROUTE_AND_READINESS.md`). Competition compliance — above all
ChallengeSponsor boundary/control evidence — is a real scored
requirement, alongside the ERC-4337 infrastructure.

---

## 6. ERC-4337, paymasters, ERC-1155 — verified status

| Item | Status | Source |
|---|---|---|
| ERC-4337 smart accounts | **SUPPORTED (verified)** | Canonical Contracts page lists on Atlantic Testnet: **EntryPoint v0.7.0** at **0x0000000071727De22E5E9d8BAf0edAc6f37da032**, plus **SenderCreator v0.7.0** at **0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C**: https://docs.pharos.xyz/getting-started/canonical-contracts.md |
| Paymaster (official Pharos) | **NONE EXISTS** | No paymaster on the Canonical Contracts page; no paymaster service in official docs. A standard ERC-4337 paymaster **can** be deployed by the project itself (EntryPoint v0.7.0 is live) — that would be the project's own contract, not a Pharos-provided one. Third-party press copy says mainnet sponsorship today is "application-layer gas sponsorship through ERC-4337 Paymaster" — wire copy, not official docs; corroboration only. The x402 Atlantic docs use `deployERC4337WithEIP6492: true`, confirming ERC-4337 smart-account deployment tooling works on Atlantic. |
| ERC-1155 | **NOT EXPLICITLY STATED (unverified as a named item)** | No official docs page names ERC-1155. Verified: Pharos is fully EVM-equivalent; docs teach ERC-20 and ERC-721 (NFT guide uses ERC-721 only, OpenZeppelin). Standard OpenZeppelin ERC-1155 should deploy on any EVM-equivalent chain — inference, not a documented statement. A third-party page (TRM Labs) lists Pharos token standards as "ERC-20 · ERC-721 / ERC-1155" — not an official source. **Verify ERC-1155 empirically on testnet (deploy + mint + transfer) rather than relying on a docs claim that does not exist.** |
| Native Gas Substitution (testnet) | **EXISTS, undocumented for developers** | https://www.pharos.xyz/agent-native lists it as testnet Proof 1. No docs page explains how to call it. |

---

## 7. Official starter materials

- **Official examples repo (verified):** https://github.com/PharosNetwork/examples — public, Apache-2.0, `main`, current commit `f08e921b7643f3ecfa5f388b8508778daa93b97a`, 17 commits, 13 stars. Contents: `block-bls-verification/`, `dapp/`, `interoperability/call-evm-from-wasm/`, `nft/`, `skills/x402-pharos/`, `spv-verification/`, `token/`, `transaction/`, `uniswap/`. **No gas-sponsorship, paymaster, smart-account, or ERC-1155 example exists in this repo. No official "address pack" for gas sponsorship was found.**
- **Token Registry page** exists in the docs index (https://docs.pharos.xyz/getting-started/token-registry.md) but **could not be read** (fetch timed out; not retried). Its contents (including any token addresses) are **unverified**. Third-party skill cites WPHRS `0x838800b758277CC111B2d48Ab01e5E164f8E9471`, USDC `0xcfC8330f4BCAB529c625D12781b1C19466A9Fc8B`, USDT `0xE7E84B8B4f39C507499c40B4ac199B050e2882d5` — treat as unverified until the official page is read.

---

## 8. Design consequences (what this means for GasPass)

1. **Sponsorship mechanism = ERC-4337 + project-deployed paymaster.** The canonical EntryPoint v0.7.0 (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`) is live on Atlantic. GasPass must deploy its own paymaster contract that validates sponsorship against the registry/policy contracts in `validatePaymasterUserOp`, and fund it with PHRS. There is no native sponsor field to use.
2. **"willPay" must be isolated behind an adapter.** Per the brief's own rule (isolate unavailable protocol details behind an adapter instead of fabricating an implementation): define a `ISponsorshipAdapter` interface whose only live implementation is the ERC-4337 paymaster path. If Pharos later publishes a native sponsored-transaction interface, a second adapter can be added without touching the registry/policy logic.
3. **Reserve-by-limit drives paymaster design.** Quota is reserved by declared `gasLimit × maxFeePerGas` while settlement measured on Atlantic was `gasUsed × fee` (see the measured update in §2; the documented charge-by-limit claim is not restated as measured fact). The paymaster must enforce a tight per-policy `gas_limit` cap and reject UserOps whose `callGasLimit + verificationGasLimit + preVerificationGas` exceeds the policy cap — otherwise a single UserOp can lock up the sponsor's quota/budget at the full declared limit.
4. **ERC-1155 must be proven on testnet before the design depends on it.** Deploy a minimal ERC-1155, mint, transfer, and burn on Atlantic in Phase 2 before building GasPassNFT on it. If it fails, fall back to ERC-721 or a registry-only entitlement (the registry, not the token, is the source of truth for sponsorship — the token must never independently authorize unlimited sponsorship).
5. **Rate limits shape the dashboard/SDK.** Public RPC: 500 req / 5 min; max 64 pending TXs per address. The dashboard must poll sparingly and the SDK must not spam `eth_call` per UserOp; cache policy/quota reads.
6. **Competition target is confirmed (8.5.87 correction).** Boundary
   proofs + B control via ChallengeSponsor are mandatory scored evidence
   (see banner); do not claim compliance until S1's receipts land.

---

## 9. Assumptions (explicit)

- A1. The canonical EntryPoint v0.7.0 address above is correct for Atlantic Testnet (per the official Canonical Contracts page). To be re-verified on-chain (`eth_getCode`) before deployment.
- A2. OpenZeppelin ERC-1155 / ERC-4337 account contracts compile and deploy on Pharos's EVM (to be proven empirically in Phase 2).
- A3. The project will use its own deployer-funded paymaster; no Pharos allowlisting or sponsor-approval process is assumed (none is documented).
- A4. PHRS is the gas token on Atlantic Testnet (via the x402 docs facilitator code; the Atlantic network page itself does not name the token symbol).
- A5. The brief's competition framing (tracks, Account A/B, SUBMISSION_PROOF.md, quota proofs, deadlines) is treated as supplied direction, not verified fact, until the user provides the official source.

## 10. Unverified list (do not build on these)

1. "willPay" mechanism/interface/contract — does not exist in official sources.
2. Native sponsored-transaction interface (tx type, RPC, contract, SDK) — not published.
3. ~~Account A/B roles and control-transaction requirements~~ —
   RESOLVED 8.5.87: Step 2 quotas A 0.02 / B 0.01 / C 0 PROS, B clean
   control required (see banner).
4. ~~Any official gasless competition/deadlines~~ — RESOLVED 8.5.87:
   guide + announcement supplied; 17 vs 19 Dec discrepancy open (banner).
5. ~~B control hash / ≥2 boundary proofs not required~~ — RESOLVED
   8.5.87: required. Exact commit hash / SUBMISSION_PROOF.md specifics
   still unconfirmed.
6. EVM version / hardfork on Atlantic — not stated.
7. Precompile list — not published.
8. EIP-7702 support — no mention.
9. ERC-1155 named support — not stated (inference only).
10. Faucet live details (amount, cooldown, availability) — portal not readable.
11. Token Registry contents (WPHRS/USDC/USDT addresses) — page not read.
12. Official Pharos paymaster contract or service — none exists.
13. Sponsor-approval / eligibility process for native sponsorship — not documented.
14. Chain ID 688688 vs 688689 discrepancy — one docs page is wrong; verify live.
