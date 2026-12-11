# GasPass Competitor Deep Analysis — S1 Discovery / Inventory

_Generated 2026-12-12 ~03:04 Dhaka (2026-12-11 ~21:04 UTC). Public information only; no sign-in, contact, or code copying. Metadata-level inventory for S2/S3 deep dives — mechanism/track below is a guess from repo name + description only, not README/code verified._

## Headline

- **55 competitor repos** created 2026-12-06…11 (UTC) match challenge keywords (excluding our own `Nsarosh/gaspass`): **47 likely participants — 33 strong** (description explicitly ties to Pharos sponsored/gasless/0x53/willPay/Atlantic) **+ 14 `likely*`** (name-only signal, no/weak description; some may be stubs) + **8 possible** (ambiguous name, matched via README search; needs S2 verification).
- Prior baseline (Dec 11): 31 repos, ~19–20 likely. This sweep is broader (README-inclusive query + extra terms), so the count jump is partly methodology, not only growth — do not read 47 vs ~20 as pure new entrants.
- **Dec 11 cohort = 10 repos** (newest; see below). No repo created 2026-12-12 UTC existed yet at sweep time (still Dec 11 UTC).
- Starter kit `code-tsao/pharos-sponsored-tx-challenge-starter-kit` (created 2026-12-03, pushed 2026-12-09, 121 KB, JavaScript): **0 forks, 0 stars** — participants clone/copy rather than fork, so fork graph is useless for discovery.
- Social proof is flat: every competitor repo has **0 forks**; stars are 0 except one repo with 1. Ranking signal must come from substance, not popularity.
- Only **9/55** repos set a GitHub homepage/demo link (field may undercount README-only demos — S2 to verify).
- Median likely-participant repo size ≈ **97 KB**; largest competitor repo is kblaq1178/whopays (5783 KB — size may include media/artifacts, not code quality). Our own repo in the same index: 21,900 KB (not comparable; includes full history/assets).

## Mechanism mix (likely participants, description-level guess)

- preflight/monitor: 23
- willPay 0x53 (inferred): 8
- willPay 0x53 policy: 5
- unknown (README hit): 5
- app/agent: 3
- ERC-4337/paymaster: 3

Read: the field is dominated by native **0x53 willPay policy + preflight/monitor** tooling — the starter-kit shape. Explicit ERC-4337/paymaster entries are rare (GasPass's differentiator), and app/agent entries (shop checkout, task board, agent loop) are the other distinct cluster.

## New / newest entrants — created 2026-12-11 (UTC)

_Baseline snapshot time on Dec 11 is unknown to S1, so treat this cohort as "new since / around baseline — coordinator to diff against the exact Dec-11 list". Notable baseline names (Ajengayukusu, hackid02, Investorquab, Zerox1001, Dedek21, alpertungax1, krusty-hub, TriplePlayLabs, Black-Samson, QuyTu9868) all still present; several pushed again on Dec 11 (hackid02, Investorquab, Zerox1001, Ajengayukusu, QuyTu9868, Black-Samson) — actively iterating._

- [kblaq1178/whopays](https://github.com/kblaq1178/whopays) — possible, unknown (README hit), 5783 KB, JavaScript — —
- [jj199-lab/gassentinel](https://github.com/jj199-lab/gassentinel) — likely, willPay 0x53 (inferred), 254 KB, Solidity — Capability-scoped native gas sponsorship security for Pharos, with exact-intent authorization, quota isolation and reproducible adversarial 
- [noctis1234/pharos-gasless](https://github.com/noctis1234/pharos-gasless) — likely*, unknown (README hit), 249 KB, JavaScript — —
- [spark007-art/pharos-gasless-guard](https://github.com/spark007-art/pharos-gasless-guard) — likely, preflight/monitor, 185 KB, lang n/a — Build Gasless on Pharos (Track 2): preflight guard, diagnostics and pool monitor for native sponsored transactions (type 0x53) on Pharos Atl
- [CodeMogul001/Pharos-Sponsor](https://github.com/CodeMogul001/Pharos-Sponsor) — likely, willPay 0x53 (inferred), 94 KB, TypeScript, demo https://pharos-sponsor.vercel.app — Building Gasless on Atlantic Testnet
- [r0ebn/pharos-gasless-preflight-guard](https://github.com/r0ebn/pharos-gasless-preflight-guard) — likely*, preflight/monitor, 88 KB, TypeScript — —
- [dunoil/pharos-sponsored-preflight](https://github.com/dunoil/pharos-sponsored-preflight) — likely, preflight/monitor, 83 KB, TypeScript — Preflight Guard and fee-attribution CLI/SDK for native sponsored type 0x53 transactions on Pharos Atlantic Testnet
- [nftkingiii/Gasward](https://github.com/nftkingiii/Gasward) — possible, unknown (README hit), 57 KB, JavaScript — —
- [safwaankira/lastdrop](https://github.com/safwaankira/lastdrop) — likely, app/agent, 41 KB, JavaScript — Exact-fit gasless agent loop for Pharos native sponsored transactions (0x53)
- [wahyunp26-source/pharos-gas-quota-guard](https://github.com/wahyunp26-source/pharos-gas-quota-guard) — likely, preflight/monitor, 11 KB, Solidity — Quota & abuse protection for gasless sponsorship on Pharos Atlantic Testnet — Build Gasless on Pharos (Track 2)

Watch-list from this cohort (size/description signal only): `jj199-lab/gassentinel` (capability-scoped sponsorship security, exact-intent authorization — closest conceptual overlap with GasPass scoping), `spark007-art/pharos-gasless-guard` (explicit Track 2 preflight+monitor), `safwaankira/lastdrop` (exact-fit agent loop, 0x53), `CodeMogul001/Pharos-Sponsor` (has live demo), `kblaq1178/whopays` (5,783 KB, no description — verify what the bulk is).

## Full inventory (created 2026-12-06…11 UTC, sorted by last push)

| Repo | Conf. | Created | Pushed | Size KB | ★/forks | Lang | Mechanism guess | Demo (homepage field) | Description |
|---|---|---|---|---:|---|---|---|---|---|
| [kblaq1178/whopays](https://github.com/kblaq1178/whopays) | possible | 2026-12-11 | 2026-12-11 | 5783 | 0/0 | JavaScript | unknown (README hit) | — | — |
| [hackid02/pharos-lanes](https://github.com/hackid02/pharos-lanes) | likely | 2026-12-10 | 2026-12-11 | 2208 | 0/0 | TypeScript | preflight/monitor | [demo](https://hackid02.github.io/pharos-lanes/) | Preflight, sponsor-policy audit and parallel-safety checks for Pharos sponsored (0x53) transactions. CLI, library and browser Inspector. |
| [Zerox1001/pharos-sponsor-guard](https://github.com/Zerox1001/pharos-sponsor-guard) | likely | 2026-12-09 | 2026-12-11 | 908 | 0/0 | TypeScript | preflight/monitor | [demo](https://github.com/Zerox1001/pharos-sponsor-guard#readme) | Preflight guard, receipt fee-attribution reconciler, and SponsorRegistry water-level monitor for Pharos native sponsored transactions (0x53) |
| [andiPangeranm142/pharos-quotaguard](https://github.com/andiPangeranm142/pharos-quotaguard) | likely | 2026-12-09 | 2026-12-11 | 402 | 0/0 | Python | preflight/monitor | — | QuotaGuard: reusable gas-sponsorship quota policy for Pharos Atlantic Testnet (native sponsored transactions, type 0x53). Built for the Buil |
| [jj199-lab/gassentinel](https://github.com/jj199-lab/gassentinel) | likely | 2026-12-11 | 2026-12-11 | 254 | 0/0 | Solidity | willPay 0x53 (inferred) | — | Capability-scoped native gas sponsorship security for Pharos, with exact-intent authorization, quota isolation and reproducible adversarial  |
| [Ajengayukusu/sponsorguard-pharos](https://github.com/Ajengayukusu/sponsorguard-pharos) | likely | 2026-12-09 | 2026-12-11 | 2336 | 0/0 | Solidity | preflight/monitor | — | SponsorGuard: a layered policy sponsor for Pharos Atlantic sponsored transactions (type 0x53). Track 1 entry for Build Gasless on Pharos: pe |
| [CodeMogul001/Pharos-Sponsor](https://github.com/CodeMogul001/Pharos-Sponsor) | likely | 2026-12-11 | 2026-12-11 | 94 | 0/0 | TypeScript | willPay 0x53 (inferred) | [demo](https://pharos-sponsor.vercel.app) | Building Gasless on Atlantic Testnet |
| [Investorquab/gasket](https://github.com/Investorquab/gasket) | likely | 2026-12-10 | 2026-12-11 | 1051 | 0/0 | Solidity | willPay 0x53 policy | [demo](https://gasket-demo.vercel.app) | Gasket: composable willPay sponsor rules and an offline simulator (SponsorSim) for Pharos gasless sponsored transactions. Track 1 challenge  |
| [safwaankira/lastdrop](https://github.com/safwaankira/lastdrop) | likely | 2026-12-11 | 2026-12-11 | 41 | 0/0 | JavaScript | app/agent | — | Exact-fit gasless agent loop for Pharos native sponsored transactions (0x53) |
| [nftkingiii/Gasward](https://github.com/nftkingiii/Gasward) | possible | 2026-12-11 | 2026-12-11 | 57 | 0/0 | JavaScript | unknown (README hit) | — | — |
| [spark007-art/pharos-gasless-guard](https://github.com/spark007-art/pharos-gasless-guard) | likely | 2026-12-11 | 2026-12-11 | 185 | 0/0 | — | preflight/monitor | — | Build Gasless on Pharos (Track 2): preflight guard, diagnostics and pool monitor for native sponsored transactions (type 0x53) on Pharos Atl |
| [Black-Samson/Pharoshop](https://github.com/Black-Samson/Pharoshop) | likely | 2026-12-09 | 2026-12-11 | 317 | 0/0 | JavaScript | app/agent | [demo](https://pharoshop.vercel.app) | Shop-pays-gas checkout on Pharos Atlantic Testnet. Customers activate once, then pay shops in test USDC with 0 PHRS using native 0x53 sponso |
| [ELLA0VICTOR/silo](https://github.com/ELLA0VICTOR/silo) | possible | 2026-12-09 | 2026-12-11 | 321 | 0/0 | TypeScript | unknown (README hit) | [demo](https://silo-on-pharos.vercel.app) | — |
| [r0ebn/pharos-gasless-preflight-guard](https://github.com/r0ebn/pharos-gasless-preflight-guard) | likely* | 2026-12-11 | 2026-12-11 | 88 | 0/0 | TypeScript | preflight/monitor | — | — |
| [QuyTu9868/pharos-credit-sponsor](https://github.com/QuyTu9868/pharos-credit-sponsor) | likely | 2026-12-10 | 2026-12-11 | 67 | 0/0 | Solidity | willPay 0x53 policy | — | Pay-gas-later sponsor policy (willPay) for Pharos 0x53 sponsored transactions |
| [SlametKoplingg/pharos-quota-policy](https://github.com/SlametKoplingg/pharos-quota-policy) | likely* | 2026-12-10 | 2026-12-11 | 158 | 0/0 | Solidity | willPay 0x53 (inferred) | — | — |
| [0forbidden/pharos-quota-guard](https://github.com/0forbidden/pharos-quota-guard) | likely* | 2026-12-09 | 2026-12-11 | 90 | 0/0 | Solidity | preflight/monitor | — | — |
| [wahyunp26-source/pharos-gas-quota-guard](https://github.com/wahyunp26-source/pharos-gas-quota-guard) | likely | 2026-12-11 | 2026-12-11 | 11 | 0/0 | Solidity | preflight/monitor | — | Quota & abuse protection for gasless sponsorship on Pharos Atlantic Testnet — Build Gasless on Pharos (Track 2) |
| [dunoil/pharos-sponsored-preflight](https://github.com/dunoil/pharos-sponsored-preflight) | likely | 2026-12-11 | 2026-12-11 | 83 | 0/0 | TypeScript | preflight/monitor | — | Preflight Guard and fee-attribution CLI/SDK for native sponsored type 0x53 transactions on Pharos Atlantic Testnet |
| [noctis1234/pharos-gasless](https://github.com/noctis1234/pharos-gasless) | likely* | 2026-12-11 | 2026-12-11 | 249 | 0/0 | JavaScript | unknown (README hit) | — | — |
| [mevlanayalcin/pharos-gasless-guard](https://github.com/mevlanayalcin/pharos-gasless-guard) | likely | 2026-12-07 | 2026-12-10 | 274 | 0/0 | Solidity | preflight/monitor | [demo](https://mevlanayalcin.github.io/pharos-gasless-guard/) | Dual Python & TypeScript 0x53 SDK, 7-stage protocol-exact preflight guard, SponsorRegistry Prometheus monitor, archive fee reconciler, GasGu |
| [Abbagigo13/guardian](https://github.com/Abbagigo13/guardian) | likely | 2026-12-07 | 2026-12-10 | 917 | 0/0 | TypeScript | preflight/monitor | — | guadian on pharos |
| [arraya20/pharos-gasless-guard](https://github.com/arraya20/pharos-gasless-guard) | likely* | 2026-12-10 | 2026-12-10 | 50 | 0/0 | JavaScript | preflight/monitor | — | — |
| [krusty-hub/GasGuard](https://github.com/krusty-hub/GasGuard) | likely | 2026-12-10 | 2026-12-10 | 403 | 0/0 | JavaScript | willPay 0x53 policy | — | GasGuard — Programmable `willPay` Policy Contract for Pharos |
| [Kangbahar2/quota-shield-pharos](https://github.com/Kangbahar2/quota-shield-pharos) | likely | 2026-12-10 | 2026-12-10 | 20 | 0/0 | JavaScript | preflight/monitor | — | Quota Shield — preflight guard for Pharos Atlantic sponsored (0x53) transactions. Track 2, Build Gasless on Pharos. |
| [0xNexuz/pharos-sponsorguard](https://github.com/0xNexuz/pharos-sponsorguard) | likely* | 2026-12-10 | 2026-12-10 | 132 | 0/0 | JavaScript | preflight/monitor | — | — |
| [samigulec/pharos-sponsor-kit](https://github.com/samigulec/pharos-sponsor-kit) | likely | 2026-12-06 | 2026-12-10 | 100 | 0/0 | TypeScript | preflight/monitor | — | Pharos Atlantic Testnet native 0x53 sponsored transaction SDK, Preflight Guard, Receipt Fee-Attribution Auditor, SponsorRegistry Pool Monito |
| [Einju/pharos-preflight-guard](https://github.com/Einju/pharos-preflight-guard) | likely* | 2026-12-10 | 2026-12-10 | 53 | 0/0 | JavaScript | preflight/monitor | — | — |
| [GHEA12/pitstop](https://github.com/GHEA12/pitstop) | possible | 2026-12-06 | 2026-12-10 | 98 | 0/0 | Solidity | unknown (README hit) | — | — |
| [TS-mfon/sponsoros](https://github.com/TS-mfon/sponsoros) | likely | 2026-12-08 | 2026-12-10 | 481 | 0/0 | TypeScript | willPay 0x53 (inferred) | — | Native Pharos Atlantic sponsorship toolkit for Track 2 |
| [denyafr14/pharos-preflight-guard](https://github.com/denyafr14/pharos-preflight-guard) | likely | 2026-12-09 | 2026-12-09 | 96 | 0/0 | JavaScript | preflight/monitor | — | Preflight Guard for Pharos gasless (0x53 sponsored) transactions: simulate, policy-check, and monitor quota before signing. Reusable config  |
| [yeziR4/pharos-sponsor-guard](https://github.com/yeziR4/pharos-sponsor-guard) | likely | 2026-12-09 | 2026-12-09 | 77 | 0/0 | JavaScript | preflight/monitor | — | Preflight guard, fee attribution and pool monitor for Pharos native sponsored (0x53) transactions. Build Gasless on Pharos, Track 2. |
| [juhzinho/pharos-sponsor-guard](https://github.com/juhzinho/pharos-sponsor-guard) | likely* | 2026-12-09 | 2026-12-09 | 361 | 0/0 | JavaScript | preflight/monitor | — | — |
| [PhiBao/sponsorproof](https://github.com/PhiBao/sponsorproof) | likely | 2026-12-09 | 2026-12-09 | 346 | 0/0 | TypeScript | preflight/monitor | [demo](https://sponsorproof.pages.dev) | 0x53 sponsorship workbench for Pharos: preflight, boundary verification and fee attribution for sponsored transactions |
| [wyka0/pharos-gas-guard](https://github.com/wyka0/pharos-gas-guard) | likely | 2026-12-09 | 2026-12-09 | 1383 | 0/0 | TypeScript | preflight/monitor | [demo](https://wyka0.github.io/pharos-gas-guard) | Revert-burn shield, quota-bleed right-sizer, zero-config forensics CLI, and live dashboard for Pharos native 0x53 sponsored transactions. |
| [alpertungax1/pharos-quotashield](https://github.com/alpertungax1/pharos-quotashield) | likely | 2026-12-07 | 2026-12-09 | 440 | 0/0 | TypeScript | willPay 0x53 policy | — | Reusable Pharos 0x53 sponsored transaction toolkit: QuotaShieldSponsor willPay policy contract, TypeScript SDK, 6-stage preflight guard, Spo |
| [SannyDermawan/GasCode](https://github.com/SannyDermawan/GasCode) | possible | 2026-12-09 | 2026-12-09 | 142 | 0/0 | TypeScript | unknown (README hit) | — | — |
| [cecon123/pharos-sponsor-guard](https://github.com/cecon123/pharos-sponsor-guard) | likely | 2026-12-09 | 2026-12-09 | 81 | 0/0 | TypeScript | preflight/monitor | — | Reusable TypeScript SDK & CLI for Pharos native 0x53 sponsored transactions: codec/signer, preflight guard, vault monitor, and fee-attributi |
| [GPOLNFT/pharos-gasless-guard](https://github.com/GPOLNFT/pharos-gasless-guard) | likely | 2026-12-09 | 2026-12-09 | 74 | 0/0 | TypeScript | preflight/monitor | — | Pharos 0x53 Preflight Guard, Fee-Attribution Receipt Parser, SponsorRegistry Monitor & Flight Recorder (Track 2) |
| [TriplePlayLabs/pharos-gasless](https://github.com/TriplePlayLabs/pharos-gasless) | likely | 2026-12-07 | 2026-12-09 | 368 | 0/0 | Solidity | willPay 0x53 policy | — | QuotaGuardSponsor: per-account gas quota willPay policy + 0x53 CLI for Pharos sponsored transactions (TriplePlay Labs) |
| [bebek22-jpg/pharos-gasless-task-board](https://github.com/bebek22-jpg/pharos-gasless-task-board) | likely | 2026-12-09 | 2026-12-09 | 91 | 0/0 | Python | app/agent | — | Gasless Agent Task Board for the Pharos Build Gasless challenge — quota-protected sponsorship (willPay policy + preflight guard) on Atlantic |
| [realmasrur/gasless-pharos](https://github.com/realmasrur/gasless-pharos) | likely* | 2026-12-09 | 2026-12-09 | 0 | 0/0 | — | unknown (README hit) | — | — |
| [okxmajidcripto-dotcom/pharos-gasless-sponsor-module](https://github.com/okxmajidcripto-dotcom/pharos-gasless-sponsor-module) | likely | 2026-12-09 | 2026-12-09 | 219 | 1/0 | Solidity | willPay 0x53 (inferred) | — | Reusable native-sponsorship policy module for Pharos Atlantic (type 0x53) — Build Gasless on Pharos, Track 2 |
| [urelkdubdqwr/pharos-gasless](https://github.com/urelkdubdqwr/pharos-gasless) | likely* | 2026-12-08 | 2026-12-08 | 36 | 0/0 | Solidity | unknown (README hit) | — | — |
| [Opay94/pharos-gasless](https://github.com/Opay94/pharos-gasless) | likely | 2026-12-08 | 2026-12-08 | 57 | 0/0 | JavaScript | ERC-4337/paymaster | — | Pharos Build Gasless - quota-protected ERC-4337 sponsorship tool on Atlantic Testnet |
| [aldy007x/pharos-quota-policy](https://github.com/aldy007x/pharos-quota-policy) | likely* | 2026-12-06 | 2026-12-08 | 97 | 0/0 | Solidity | willPay 0x53 (inferred) | — | — |
| [Dedek21/sponsorkit](https://github.com/Dedek21/sponsorkit) | likely | 2026-12-07 | 2026-12-08 | 600 | 0/0 | Solidity | ERC-4337/paymaster | — | SponsorKit — reusable gasless sponsorship toolkit for Pharos Atlantic Testnet (ERC-4337 paymaster with on-chain quota protection) |
| [s70239176-ctrl/sharedtank](https://github.com/s70239176-ctrl/sharedtank) | likely | 2026-12-08 | 2026-12-08 | 26 | 0/0 | Solidity | willPay 0x53 (inferred) | — | Multi-tenant contract payer for Pharos sponsored (0x53) transactions: one vault at the water level, many isolated tenants |
| [Skylord1222A/PreflightGuard](https://github.com/Skylord1222A/PreflightGuard) | possible | 2026-12-08 | 2026-12-08 | 31 | 0/0 | — | preflight/monitor | — | — |
| [buahrasa01-hub/pharos-gasless-quota-sponsor](https://github.com/buahrasa01-hub/pharos-gasless-quota-sponsor) | likely* | 2026-12-07 | 2026-12-07 | 41 | 0/0 | JavaScript | willPay 0x53 (inferred) | — | — |
| [hallzyx/phares-tryshoot](https://github.com/hallzyx/phares-tryshoot) | possible | 2026-12-07 | 2026-12-07 | 76 | 0/0 | Solidity | unknown (README hit) | — | — |
| [windicitralestari01-cmd/windicitralestari01-cmd](https://github.com/windicitralestari01-cmd/windicitralestari01-cmd) | possible | 2026-12-07 | 2026-12-07 | 2 | 0/0 | — | unknown (README hit) | — | — |
| [GhyExalt/pharos-gasless](https://github.com/GhyExalt/pharos-gasless) | likely* | 2026-12-07 | 2026-12-07 | 25 | 0/0 | JavaScript | unknown (README hit) | — | — |
| [Abdulsalamtv/pharos-gasless](https://github.com/Abdulsalamtv/pharos-gasless) | likely* | 2026-12-06 | 2026-12-06 | 46 | 0/0 | Solidity | unknown (README hit) | — | — |
| [windicitralestari01-cmd/pharos-gasless](https://github.com/windicitralestari01-cmd/pharos-gasless) | likely | 2026-12-06 | 2026-12-06 | 70 | 0/0 | — | ERC-4337/paymaster | — | Reusable gas sponsorship with on-chain quota protection for Pharos Atlantic Testnet — custom willPay policy contract, ERC-4337 paymaster, an |

## Methodology

- GitHub public REST API, unauthenticated, `search/repositories` (per_page=100, sort=updated), queries: `pharos gasless` (31), `pharos sponsored` (21), `pharos willPay` (7), `pharos paymaster` (5), `build gasless pharos` (9), `pharos sponsor` (29), `cohort_50 pharos` (0), `pharos gasless in:name,description,readme` (75), plus `pharos 0x53` (22), `SponsorRegistry pharos` (5), `688689 sponsored` (0), `pharos preflight guard` (14), `Build Gasless on Pharos` (9). Deduped: 79 unique repos across all queries; filtered to created 2026-12-06…12 for the table.
- Starter-kit repo + forks endpoint checked directly (0 forks).
- One `browser.search` for the bounty/participants: returned only general Pharos news/roadmap pages, no participant list — GitHub is the only public participant signal found.
- No README/code was read in S1 (metadata only), no repo cloned, nobody contacted.

## Limitations

- **Private / unlisted / form-only submissions are invisible.** Submission is via form; a participant with a private repo or a repo name/description without our keywords (and README not yet indexed) will be missed. `possible` rows matched only via README text and may be false positives; conversely some `likely*` name-only rows may be abandoned stubs (e.g. 0–25 KB, no description, single push).
- GitHub search index lags creation/pushes; Dec 11–12 entrants may appear hours late. Re-run before Dec 18 submission.
- Size (KB) is GitHub's repo size, inflated by media/binaries/history — not a quality measure. Homepage field undercounts demos linked only in README.
- Mechanism/track is inferred from name+description; several repos likely combine willPay + preflight. S2/S3 must verify from README/demo before any comparative claim.
- Dates are UTC; "Dec 11 cohort" boundaries shift by timezone.
