# GasPass Competitor Deep Analysis — Final (S1+S2+S3)

_2026-12-12 Dhaka. Public information only; no sign-in, contact, or
competitor code/design copied. Sources: `reports/competitor-s1-inventory.md`
(discovery) and `reports/competitor-s2-evaluation.md` (deep evaluation).
Competitor claims are as published; not every receipt was re-verified._

## Field shape (S1)

55 competitor repos created 2026-12-06…11 match challenge keywords
(excl. `Nsarosh/gaspass`): 47 likely participants — 33 strong + 14
name-only — + 8 possible. Mechanism mix (likely, description-level):
preflight/monitor 23, willPay 0x53 13 (8 inferred + 5 policy),
ERC-4337/paymaster only 3, app/agent 3. Starter kit has 0 forks —
participants clone/copy, so fork graph is useless. Only 9/55 set a
homepage/demo link. Dec 11 cohort = 10 repos; field still moving.

## Ranked table (S2; PU usefulness / BV boundary / IR reproducibility, /5)

| # | Repo | Σ | Verdict |
|---|---|---:|---|
| 1 | hackid02/pharos-lanes | 15 | npm pkg, live Inspector, CI green, prediction-before-broadcast, reproduce 16/16 |
| 2= | andiPangeranm142/pharos-quotaguard | 13 | FairShare fairness, bare-clone repro in CI; own sponsor unfunded |
| 2= | TriplePlayLabs/pharos-gasless | 13 | Only clear funded own-vault willPay proof (~20.05 PHRS, 12/12, wei-exact); no CI, stale Dec 9 |
| 2= | Zerox1001/pharos-sponsor-guard | 13 | Clean narrow Track 2, 6/6 live wei-for-wei, water-level monitor, CI |
| 2= | Black-Samson/Pharoshop | 13 | Best use-case (shop-pays-gas checkout), live demo; own vault unfunded |
| 6= | Investorquab/gasket | 12 | Composable rules + SponsorSim + x402; sponsor 0 PHRS |
| 6= | Ajengayukusu/sponsorguard-pharos | 12 | 160 tests/105 adversarial; deployed but paused |
| 8 | Dedek21/sponsorkit | 11 | Closest 4337 analogue, public Worker bundler; stale, no root CI |
| 9= | alpertungax1/pharos-quotashield | 10 | Broad, thin live receipts |
| 9= | QuyTu9868/pharos-credit-sponsor | 10 | Novel credit economics; funding requested |
| 11 | krusty-hub/GasGuard | 9 | Clean minimal, exact-edge previews |

GasPass on same rubric ≈ PU 5 / BV 4 / IR 5 — BV held at 4 because
native 0x53 is registration-ready, not live-funded.

## Where GasPass leads / trails

**Leads:** test volume (Foundry 1,762 + SDK 351 + app 747 vs next
competitor contract suite 160), CI 6/6, full-stack live deployment,
5 sponsored UserOps I1 wei-exact, AI suite, live monitor pipeline,
hosted LIVE dashboard, demo v4, judge-repro one command.
**Trails:** (1) native 0x53 live-funded proof (TriplePlay only);
(2) installable npm tool/Inspector (Lanes); (3) public bundler
(SponsorKit); (4) named fairness/parallel differentiators
(FairShare/Lanes); (5) use-case vertical story (Pharoshop);
(6) runway/water-level monitoring not explicitly claimed.

## Beat-#1 list (prioritized: usefulness / boundary / reproducibility)

1. **Owner-gated:** organizer funding → one own-sponsor sponsored
   0x53 + B control + wei reconciliation. Outranks everything;
   cannot be done without registration/funding approval.
2. ✅ **Done S3:** prediction→receipt→wei `evidence/claims.json`
   (11 claims) + offline verifier, wired into judge-repro step 6.
3. ✅ **Done S3:** README first-screen judging-criteria table +
   bare-clone commands (verified locally).
4. ✅ **Done S3:** water-level/runway panel in hosted dashboard
   (recorded deposits ÷ mean realised burn, honest UNKNOWN;
   native SponsorRegistry level explicitly not claimed).
5. ✅ **Done S3:** fairness/isolation bound + parallel-safety
   storage-keying note (`docs/FAIRNESS_PARALLEL_SAFETY.md`).
6. ✅ **Done S3:** exact-edge eth_call preview matrix for deployed
   willPay ledger (`docs/WILLPAY_PREVIEW_MATRIX.md` + read-only
   script; offline re-derivation 6/6, `--rpc` live re-read).
7. **Remaining:** npm-publishable preflight tool; public read-only
   bundler/status endpoint or explicit statement; one vertical
   demo flow. Each needs owner decision (publish/hosting/spend).

## Limitations

Private/form-only submissions invisible; search counts are discovery
signals, not standings. Scores compress tracks onto one rubric — if
judges score within track, Lanes/Zerox (Track 2) and
TriplePlay/Andi (Track 1) are the bars, and GasPass track-label
confirmation remains load-bearing. Re-check field before Dec 18
submission, esp. `safwaankira/lastdrop`, `s70239176-ctrl/sharedtank`,
and any newly funded own-sponsor proof. No competitor code copied;
S3 improvements are GasPass-native evidence/presentation only.

## Delta re-check 2026-12-12 ~03:55 Dhaka (S3b, changes only)

Method: GitHub repository search (`pharos gasless`, `pharos willPay`,
`pharos sponsor`, top 50 each) + direct metadata for the ranked leaders
and the two watch repos. Public information only.

- **No competitor movement since this report:** zero repos in the three
  searches created or pushed after 2026-12-11T21:00Z (2026-12-12 03:00
  Dhaka). Leaders' last pushes all predate the report:
  hackid02/pharos-lanes 2026-12-11T19:01:08Z,
  andiPangeranm142/pharos-quotaguard 2026-12-11T18:27:58Z,
  Zerox1001/pharos-sponsor-guard 2026-12-11T18:46:12Z,
  Black-Samson/Pharoshop 2026-12-11T10:47:17Z,
  TriplePlayLabs/pharos-gasless 2026-12-09T15:35:35Z (still stale),
  safwaankira/lastdrop 2026-12-11T12:00:55Z,
  s70239176-ctrl/sharedtank 2026-12-08T00:32:47Z.
- **GasPass-side changes since the report (trails list update):**
  trail (2) installable npm tool is now closed — `gaspass-sdk` v0.1.0
  published (`npm install gaspass-sdk`, `npx gaspass-preflight`);
  SDK count in "Leads" is now 372 (not 351); claims verifier expanded
  to 14 claims / 45 checks. Beat-#1 item 7 is therefore partially done
  (npm done; public bundler + vertical demo remain owner decisions).
- **Unchanged:** trail (1) native 0x53 live-funded proof still
  TriplePlay-only; organizer email sent 2026-12-12 to code@pharos.xyz,
  reply/registration/funding pending — no new claim until organizers
  confirm. Re-check again before Dec 18 submission as planned.
