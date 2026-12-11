# GasPass competitor deep evaluation (S2) — 2026-12-12

Public information only: unauthenticated GitHub API (repo metadata, file
trees, workflow lists/runs), raw READMEs, and GitHub repository search
(`pharos gasless / willPay / sponsored / sponsor`, sorted by update).
No sign-in, no contact, no competitor code copied. Claims below are what
each repo publicly states/shows; I did not re-run competitor code or
independently re-verify every receipt. Snapshot: early 2026-12-12 Dhaka;
"pushed" times are UTC from the GitHub API.

Scoring: 1–5 each on **PU** = practical usefulness, **BV** = boundary
verification, **IR** = independent reproducibility. Scores judge the
public artefact, not the team. A repo can score high on BV via the
organizers' ChallengeSponsor kata while its own sponsor is unfunded —
that distinction is called out per entry because it is the single
biggest separator in this field.

## Ranked table

| # | Repo | Track / mechanism | PU | BV | IR | Σ | Pushed (UTC) | One-line verdict |
|---|------|-------------------|----|----|----|---|--------------|------------------|
| 1 | [hackid02/pharos-lanes](https://github.com/hackid02/pharos-lanes) | Track 2 preflight/audit/parallel-safety, CLI+lib+Inspector | 5 | 5 | 5 | **15** | Dec 11 19:01 | Most complete judge-facing tool: npm package, live Inspector, CI green, predictions-before-broadcast |
| 2 | [andiPangeranm142/pharos-quotaguard](https://github.com/andiPangeranm142/pharos-quotaguard) *(newer entrant, added)* | Track 1 willPay "FairShare" campaign policy + guard/SDK/app | 4 | 4 | 5 | **13** | Dec 11 18:27 | Strongest reproducibility story after Lanes; own sponsor deployed+verified but unfunded |
| 2= | [TriplePlayLabs/pharos-gasless](https://github.com/TriplePlayLabs/pharos-gasless) | Track 1 willPay QuotaGuardSponsor + 0x53 CLI + demo | 4 | 5 | 4 | **13** | Dec 9 15:35 | Only clear **funded own-vault** willPay proof (~20.05 PHRS, 12/12 verify, wei-exact) |
| 2= | [Zerox1001/pharos-sponsor-guard](https://github.com/Zerox1001/pharos-sponsor-guard) | Track 2 preflight + fee reconciler + water-level monitor | 4 | 5 | 4 | **13** | Dec 11 18:46 | Cleanest narrow Track 2: 6/6 live cases wei-for-wei, CI green, judge-demo |
| 2= | [Black-Samson/Pharoshop](https://github.com/Black-Samson/Pharoshop) | Track 1 willPay, shop-pays-gas USDC checkout | 5 | 4 | 4 | **13** | Dec 11 10:47 | Best real-world use case + live read-only demo; own vault unfunded |
| 6 | [Investorquab/gasket](https://github.com/Investorquab/gasket) | Track 1 composable willPay rules + SponsorSim + x402 vouchers | 5 | 3 | 4 | **12** | Dec 11 12:14 | Most product-like policy system; redeployed sponsor holds 0 PHRS pending funding |
| 6= | [Ajengayukusu/sponsorguard-pharos](https://github.com/Ajengayukusu/sponsorguard-pharos) | Track 1 layered willPay (7 layers) + status dashboard | 4 | 4 | 4 | **12** | Dec 11 17:11 | 160 tests incl. 105 adversarial probes; deployed but paused pending lock/unpause |
| 8 | [Dedek21/sponsorkit](https://github.com/Dedek21/sponsorkit) | ERC-4337 QuotaPaymaster + SDK + bundler shim/Worker + frontend | 4 | 4 | 3 | **11** | Dec 8 06:19 | Closest 4337 analogue; public bundler + video, but stale and no root CI |
| 9 | [alpertungax1/pharos-quotashield](https://github.com/alpertungax1/pharos-quotashield) | willPay + SDK + 6-stage preflight + monitor + Studio | 4 | 3 | 3 | **10** | Dec 9 16:31 | Broadest feature list, thinnest live receipts (local boundary + 1 live sample) |
| 9= | [QuyTu9868/pharos-credit-sponsor](https://github.com/QuyTu9868/pharos-credit-sponsor) | Track 1 willPay pay-gas-later credit line | 4 | 3 | 3 | **10** | Dec 11 08:02 | Most novel economics; vault funding requested, 19 unit tests, no CI/demo host |
| 11 | [krusty-hub/GasGuard](https://github.com/krusty-hub/GasGuard) | Track 1 programmable willPay policy | 3 | 3 | 3 | **9** | Dec 10 15:35 | Clean minimal entry; exact-edge previews, but small (16 tests, 21 files) |

GasPass for reference (parent-supplied state, not re-audited here):
full-stack live on Atlantic, 5 sponsored UserOps I1 wei-exact,
ChallengeSponsor boundary+control, AI suite, live event-monitor
pipeline, Foundry 1,762 / SDK 351 / app 735 tests, CI 6/6, demo v4
video, hosted LIVE dashboard, kata evidence, judge-repro one command,
preflight CLI, willPay adapter registration-ready, bundler local/mock
only, R-23 open with streams off. On the same rubric that is roughly
PU 5 / BV 4 / IR 5 — BV held at 4, not 5, because the native `0x53`
willPay path is registration-ready rather than live-funded, which is
exactly where TriplePlay (and, on kata evidence, several Track 2
entries) can out-argue us with judges who weight the native path.

## Per-competitor notes

### 1. hackid02/pharos-lanes — the bar for judge experience
- **Mechanism/features:** Track 2 diagnostics: preflight prediction
  (approve/revert/decline before signing), sponsor-policy audit from an
  opcode trace of deployed `willPay`, parallel-safety/storage-slot
  analysis (which slots serialize sponsored txs), post-hoc fee
  attribution. Eight commands, library, browser Inspector
  (hackid02.github.io/pharos-lanes), npm package `pharos-lanes`,
  agent skill file shipped in the package.
- **Boundary evidence:** three boundaries + wallet-B control, each
  *predicted by preflight before sending*, 5/5 predictions matched;
  extensive `evidence/` (boundary-verification, claims.json, audits of
  Challenge/Faucet/HotSlot/RuleBreaker/Sharded sponsors, edge probes,
  kit-guard comparison). Prediction-then-receipt is stronger evidence
  than receipt-only.
- **Tests/CI/demo:** 21 Foundry (fuzz 512 runs) + 5 fork + 46 JS tests;
  CI + Pages workflows, latest runs success (Dec 11 19:01Z);
  `npm run reproduce` re-runs tests + 13 claims + audits + preflights,
  last run 16/16 steps reproduced.
- **Docs/activity:** 24 KB README with judging-criteria mapping table
  and explicit limitations; most recently pushed repo in the field.
- **Weaknesses:** no own funded sponsor (diagnostic, not a payer);
  audit only covers supplied senders/calldata branches; water-level
  figure is an estimate with unverified errcode — all honestly stated.

### 2. andiPangeranm142/pharos-quotaguard — newer strong entrant (added)
Found via search; not in the original ten. FairSharePolicy: one backend
signature gives a user a guaranteed, starvation-proof share of a
campaign gas budget. Deployed on Atlantic, source verified on explorer
(byte-for-byte comparison claimed), predecessor QuotaPolicy beside it.
- **Evidence:** kata hashes generated from fetched receipts; own-sponsor
  boundaries shown in labelled state-override/`eth_call` simulation
  against deployed bytecode (17 + 26 asserted checks); plainly states
  **no own sponsored tx yet** — water level 40 PROS, priced ask 41,
  awaiting organizer lock. 71 Foundry tests (256-run fuzz, stateful
  invariants asserting the no-starvation equation).
- **Tests/CI/demo:** CI + "Live checks (Atlantic, read-only)" workflows,
  latest success Dec 11 18:28–18:29Z; one-command bare-clone
  reproduction proven by CI; judge app in-repo but **no public host**.
- **Weaknesses:** 69 KB README is exhaustive but heavy; unfunded own
  sponsor; no hosted demo. Still, this is a top-3 threat on
  reproducibility + fairness narrative.

### 2=. TriplePlayLabs/pharos-gasless — the funded-vault proof to beat
- **Mechanism:** QuotaGuardSponsor willPay with per-account quotas,
  vouchers (bitmap nonces), pool cap backed by vault; V2 adds quota
  manager role, session forwarder, pentest-defence tests.
- **Boundary evidence:** strongest own-sponsor proof in the set: vault
  ~20.05 PHRS above the 20 PHRS water level, real `0x53` sponsored by
  its own contract, sender delta 0, vault settlement wei-exact,
  `pnpm gasless verify` 12/12 incl. B control; declined-sponsorship
  cost-to-sender demonstrated with `--force`.
- **Tests/CI/demo:** large test tree (unit/fuzz/invariant/pentest/fork,
  CLI + demo tests), security review + pentest docs dated Dec 9;
  **no GitHub workflows**; demo is localhost (`pnpm demo`), V2 vault
  unfunded so hosted demo "says the vault is low".
- **Weaknesses:** stale since Dec 9; V1/V2 split can confuse judges
  (which contract is judged?); no CI badge to prove the suite passes.

### 2=. Zerox1001/pharos-sponsor-guard — clean narrow Track 2
- Preflight guard (`guardedSend` blocks revert-drains pre-broadcast),
  receipt fee-attribution reconciler distinguishing the two identical
  `status=0` failures (app revert vs sponsor decline), SponsorRegistry
  water-level/runway monitor, `0x53` codec vs official spec vector.
- **Evidence:** 6/6 live Atlantic cases vs ChallengeSponsor incl.
  B control, wei-for-wei vault reconciliation, explorer links per case,
  blocks cited; verification modes cleanly separated
  (offline / historical read-only / live only with `--confirm-live`).
- **Tests/CI:** 36 unit tests, CI workflow success Dec 11 18:46Z,
  `judge-demo` offline, secret-scan. No hosted demo (screenshots/SVG).
- **Weaknesses:** narrow scope (no payer contract of its own), small
  test count vs GasPass/Lanes; monitor is CLI-only.

### 2=. Black-Samson/Pharoshop — best use-case story
- Shop-pays-gas checkout: customers pay test USDC with 0 PHRS via
  native `0x53`; per-customer + per-shop quotas, signed passes.
  Live read-only demo at pharoshop.vercel.app (customer + shop pages).
- **Evidence:** 19 txs all as expected; real `0x53` boundaries + B
  control via ChallengeSponsor; own contract's 12 rules via
  `checkPayment` (26 cases) + 4 exact-edge checks; snapshots
  before/after; `npm run verify-proof` re-reads all 19 from chain,
  no keys needed. Honest up front: **own vault unfunded**, daily-limit
  rule not proven on-chain, worst-case budget charging, single-slot
  per-shop serialization.
- **Tests/CI:** 89 Foundry tests (fuzz 1,000 runs, invariant); no CI.
- **Weaknesses:** unfunded own sponsor is the headline gap; demo
  passes only valid for A/B.

### 6. Investorquab/gasket — most product-like, funding-pending
- Composable willPay rules with reason codes, buckets/members, strikes
  for reverting sponsored calls (cooperating-target `ack`), offline
  SponsorSim (Foundry `0x53` semantics simulator + reusable
  SponsorBoundarySuite), CLI configure/verify/evidence, SDK, and an
  x402 voucher service (agent pays USDC, gets EOA-signed voucher).
  Demo at gasket-demo.vercel.app.
- **Evidence/tests:** 75 contract tests (boundary 9×2 access modes,
  invariants, race, security, policy-compliance) + 28 SDK + 32 CLI;
  boundary runner targets *your own* sponsor so probes don't burn
  shared quota. But redeployed policy-compliant sponsor **holds
  0 PHRS pending organizer funding**; only workflow is Pages deploy
  (no test CI); SponsorSim fees understate live fees (stated).
- **Weaknesses:** breadth risks shallowness per feature; no live
  own-sponsor sponsored tx yet; pnpm/Foundry version requirements
  raise repro friction.

### 6=. Ajengayukusu/sponsorguard-pharos — layered policy, paused
- Seven independent willPay layers: per-user/per-selector budgets and
  epoch quotas, gas/fee caps, bucketed global budget, circuit breaker;
  epochs without clocks (deterministic willPay); GuardedCheckIn demo app.
- **Evidence:** warmup vs FaucetSponsor with exact fee attribution
  (sender delta 0, vault fell by exactly 60,527 gas × 1 gwei); both
  ChallengeSponsor katas passed with receipts re-read from RPC
  (C spoof declined, A value-tamper declined, B control approved);
  evidence JSONs in repo. Deployed Dec 11 but **still paused** —
  unpause + live boundary re-run against SponsorGuard itself pending
  the lock. Live status dashboard on GitHub Pages reading vault state.
- **Tests/CI:** 160 Foundry tests (23 unit, fuzz, invariant, 105
  adversarial probes) — largest competitor contract suite after
  GasPass; only Pages workflow, no test CI.
- **Weaknesses:** own-sponsor live proof incomplete; relay backend
  mentioned as non-deliverable; no SDK/CLI for integrators.

### 8. Dedek21/sponsorkit — closest ERC-4337 analogue, stale
- QuotaPaymaster (4337 v0.7) with activation gate, per-user tx quota +
  gas cap, global daily budget, target/selector allowlist; SDK, CLI,
  React dashboard, proof scripts.
- **Evidence/demo:** live Atlantic deployment, Account B at 0 PHRS,
  3 sponsored txs, 4th attempt denied `QuotaExceeded`, pre-activation
  control rejected; hashes re-verified by `proof/verify-proof.mjs`;
  public Netlify frontend + **public Cloudflare Worker bundler** +
  ~120 s demo video with hashes in `proof/demo-run-hashes.json`.
- **Tests/CI:** 39 Foundry + 43 SDK (46 live) tests; workflow file
  exists only under `contracts/.github/` (not root — likely never ran
  as repo CI); last push Dec 8.
- **Weaknesses:** Alto bundler admitted broken on Atlantic (shim is
  the real path); reproduction gotchas; inactivity while field moved;
  willPay framing is analogical (4337 validation), same track-label
  risk GasPass carries — but they shipped a public bundler endpoint,
  which GasPass has not.

### 9. alpertungax1/pharos-quotashield — broad, thin live proof
- willPay sponsor + TS SDK + 6-stage preflight + registry monitor +
  fee reconciler + "Gasless Studio" console + agent loop with `0x02`
  fallback. Boundary A/B/C + B control shown in **local** reproducible
  matrix; live evidence is a read-only snapshot with one reconciled
  `0x53` sample (sender delta 0, vault −49,481,000,000,000 wei);
  live boundary receipts are gitignored/redacted-if-published.
- No CI, no hosted demo found, last push Dec 9, README shortest of
  the broad entries (8 KB) with a Turkish submission guide.
- **Weakness:** judges cannot re-read its headline boundary receipts
  from chain — reproducibility is local-only.

### 9=. QuyTu9868/pharos-credit-sponsor — novel economics, early
- Credit line instead of quota: sponsor fronts gas, books
  `gasLimit × maxFeePerGas` as sender debt, repayment via normal txs,
  credit grows with repayment history; deterministic willPay (no
  timestamp/basefee reads). Deployed, A/B enrolled, live preflight
  7/7, ChallengeSponsor kata 01+02 passed with B control.
- 19 unit + fork tests, evidence JSONs, compiler input published
  (explorer verification failed on CORS — stated). Vault funding
  **requested, not landed**; worst-case debt overcharges users;
  bad-debt/owner-trust limits honestly listed. No CI, no demo host.

### 11. krusty-hub/GasGuard — clean minimal
- Programmable willPay policy declining by returning `false` (clean
  `eth_call` previews with reason strings via `previewWillPay`),
  exact-edge preflight boundaries on own deployed policy, B control +
  2 on-chain boundaries vs ChallengeSponsor, merged `verification.json`.
- 16 unit tests, 21 files, no CI/demo; own policy unfunded (evidence
  runs on ChallengeSponsor); single-key owner, off-chain pool reserve.
- **Weakness:** scope/depth well below the top cluster; a solid
  baseline entry, not a top-1 threat on current public state.

### Other newer entrants (brief)
Search union ≈ 42 repos; beyond the above, Dec 11 creations
(`CodeMogul001/Pharos-Sponsor`, `safwaankira/lastdrop` — Track 3
exact-fit gas sizing, measured 12 vs 1 sponsored actions per cap,
genuinely interesting; `spark007-art/pharos-gasless-guard`,
`r0ebn/…`, `wahyunp26-source/…`, `dunoil/…`, `noctis1234/…`) and
`mevlanayalcin/pharos-gasless-guard` (dual Python/TS, Prometheus
monitor, live console, 165-test claim), `samigulec/pharos-sponsor-kit`,
`s70239176-ctrl/sharedtank` (multi-tenant shared water-level vault —
smart answer to the 20 PHRS barrier) are notable but, on a quick
README read, none yet combines funded own-sponsor proof + CI +
hosted demo at the top cluster's level. `lastdrop` and `sharedtank`
are the two ideas most worth watching before the deadline.

## Where GasPass leads / trails

**Leads (publicly unmatched in this set):**
- Test/evidence volume: 1,762 Foundry + 351 SDK + 735 app vs next-best
  competitor contract suites of 160 (SponsorGuard) / 89 (PharoShop) /
  75 (Gasket); CI 6/6 vs only Lanes/Zerox/Andi having green test CI.
- System depth: scoped authorization + defender + reservation +
  full-stack live deployment; no competitor shows an equivalent stack.
- Five sponsored UserOps with I1 wei-exact reconciliation + kata
  boundary/control + AI intelligence suite + live event-monitor
  pipeline + hosted LIVE dashboard + demo v4 video + judge-repro
  one command. Competitors match individual pieces, not the bundle.

**Trails (where a judge can rank someone above us):**
1. **Native `0x53` willPay live-funded proof.** TriplePlay's own
   vault actually sponsors real `0x53` txs; GasPass's willPay adapter
   is registration-ready only. Several others (Gasket, PharoShop,
   SponsorGuard, FairShare, CreditSponsor) are also unfunded — but
   they are *native-path* entries awaiting the same lock, so the
   comparison judges make may still favour them on track fit.
2. **Installable tooling:** Lanes is on npm with a live Inspector and
   prediction-before-broadcast; GasPass preflight CLI is repo-bound.
3. **Public bundler endpoint:** SponsorKit's Worker bundler + hosted
   frontend vs GasPass local/mock bundler.
4. **Parallel-safety / storage-slot analysis** (Lanes) and
   **fairness/starvation guarantee** (FairShare) and **composable
   rules + offline simulator** (Gasket) are named, judge-legible
   differentiators we don't claim.
5. **Use-case vertical:** PharoShop checkout / CreditSponsor credit
   line / Last Drop agent sizing read as products; GasPass reads as
   infrastructure (stronger technically, weaker story-per-minute).
6. **Water-level/runway monitoring** is a modal Track 2 feature
   (Zerox, Lanes, QuotaShield); our monitor must be pointed at the
   SponsorRegistry water level explicitly or judges may score it absent.

## Beat-#1 improvement candidates (prioritized)

1. **Close the native-path gap as far as honestly possible before
   submission:** publish the willPay adapter's exact-edge preview
   matrix (cap−1 / cap / cap+1, spoof, selector, value, paused) run
   via `eth_call` against the deployed adapter with block numbers —
   the PharoShop/GasGuard pattern — plus a priced funding ask
   (water level at stated cap, FairShare-style) in the submission.
   If organizer funding lands, one own-sponsor sponsored `0x53` +
   B control + wei reconciliation outranks every other item here.
   *Do not claim a live native sponsorship that has not happened.*
2. **Prediction-before-broadcast evidence:** reframe kata/UserOp
   evidence as predicted verdict → receipt → wei reconciliation in
   one machine-readable `claims.json` + human table (Lanes pattern).
   Cheap, uses existing evidence, directly counters the #1 repo.
3. **Judge 2-minute path hardening:** bare-clone one-command repro
   proven in CI (Andi pattern), CI badges + test counts + hosted
   dashboard + demo v4 linked from the README's first screen with a
   judging-criteria mapping table (Lanes/SponsorKit pattern).
4. **Water-level/runway panel** in the hosted dashboard: locked
   balance, W = 1000 × 20,000,000 × P, headroom, pending withdrawal,
   honest UNKNOWN when unreadable. Neutralizes the modal Track 2 claim.
5. **Parallel-safety note:** document which GasPass storage slots a
   sponsored tx writes and what serializes vs parallelizes (honest
   scope, no copied analysis). Counters Lanes' unique axis.
6. **One vertical demo flow** on the existing stack (e.g. agent or
   checkout paying with 0 PHRS through the live grant), filmed or
   hosted read-only. Counters PharoShop/Last Drop story advantage
   without new contracts.
7. **Public read-only bundler/status endpoint or explicit statement**
   of why local/mock is the honest state, with the handleOps proof
   front-and-centre. Counters SponsorKit; never fake a live bundler.
8. **Fairness/composability story:** state GasPass's per-policy
   isolation bound (compromised sponsor bounded to its own deposit)
   in FairShare/Gasket vocabulary judges now recognize — as our own
   documented bound, not a borrowed claim.

## Limitations

- Private repos, form submissions, and differently-named public repos
  are invisible; search-API counts are discovery signals, not standings.
- Competitor claims (test counts, wei-exactness, verified source) are
  as published in READMEs/evidence files; I checked presence/structure
  and workflow status, not every receipt or test run.
- Scores compress different tracks (1 willPay / 2 tooling / 4337)
  onto one rubric; if judges score strictly within track, Lanes/Zerox
  (Track 2) and TriplePlay/Andi (Track 1) are the relevant bars, and
  GasPass's track-label confirmation remains load-bearing.
- Field is moving daily (7+ repos created Dec 11 alone); re-check
  before submission, especially `lastdrop`, `sharedtank`, and any
  newly funded own-sponsor proof.
- No competitor code was copied; improvement candidates are
  evidence/presentation patterns and GasPass-native work only.
