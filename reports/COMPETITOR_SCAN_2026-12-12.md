# Competitor discovery re-run — 2026-12-12 (public info only)

Method: unauthenticated GitHub repository search API, queries
`pharos gasless`, `pharos willPay`, `pharos paymaster`,
`Build Gasless on Pharos`, `pharos sponsored transaction`,
`pharos sponsor guard` (per_page=100, sort=updated), deduplicated.
No contact, no code copied; descriptions/activity only. Baseline:
2026-12-11 scan (30 repos, 19 likely participants).

## Findings

- Union across the six queries: **38 repos** (37 excluding
  `Nsarosh/gaspass`); the single `pharos gasless` query alone returns
  **31** (baseline 30) — field is still growing, roughly +1 net on the
  headline query in a day, with churn underneath.
- Created on/after 2026-12-11 (new entrants visible to these queries):
  `CodeMogul001/Pharos-Sponsor`, `safwaankira/lastdrop`,
  `spark007-art/pharos-gasless-guard`,
  `r0ebn/pharos-gasless-preflight-guard`,
  `wahyunp26-source/pharos-gas-quota-guard`,
  `dunoil/pharos-sponsored-preflight`, `noctis1234/pharos-gasless`
  (plus our own repo, created 2026-12-11 when it went public).
- Most recently pushed (2026-12-11 afternoon/evening UTC), i.e. the
  actively-iterating set: `hackid02/pharos-lanes` (19:01Z),
  `Zerox1001/pharos-sponsor-guard` (18:46Z),
  `andiPangeranm142/pharos-quotaguard` (18:27Z),
  `Ajengayukusu/sponsorguard-pharos` (17:11Z),
  `CodeMogul001/Pharos-Sponsor` (16:11Z), `Investorquab/gasket`
  (12:14Z), `safwaankira/lastdrop` (12:00Z). Our repo pushed 19:49Z —
  at/near the front of the activity curve, not behind it.
- Shape of the field (from public descriptions): overwhelmingly
  **Track 2 preflight-guard / monitor** entries against the native
  type-`0x53` path (preflight + fee-attribution reconciler +
  SponsorRegistry water-level monitor is the modal trio), a smaller
  **willPay policy-contract** set (`Investorquab/gasket`,
  `QuyTu9868/pharos-credit-sponsor`, `krusty-hub/GasGuard`,
  `alpertungax1/pharos-quotashield`, `TriplePlayLabs/pharos-gasless`),
  and very few ERC-4337 paymaster entries (`Dedek21/sponsorkit`,
  `Opay94/pharos-gasless`, ours). Stars/forks are ~0 across the field
  (max 1 star) — no public traction signal separates anyone yet.
- `pharos paymaster` returns only 5 repos and ours is first by update
  time — the ERC-4337 angle is uncrowded but also off the modal track,
  which is exactly why the track-label confirmation matters.

## Gaps / opportunities (our side only)

1. **Native-path depth is the crowded axis.** Modal competitors claim
   protocol-exact `0x53` preflight + SponsorRegistry monitoring. Our
   counter is evidence depth (kata boundary pack, wei-exact reconcile,
   judge-repro, five live UserOps, full-stack scoped grant) — keep the
   evaluator 2-minute path pointed at that, not at feature lists.
2. **Water-level / pool monitoring** appears in several descriptions;
   our monitor is daemon + browser-local feed with honest UNKNOWN.
   Do not claim hosted monitoring we do not run.
3. **Fresh entrants daily** means the Dec 16 competitor re-check is
   worth keeping; expect late entries up to the deadline.
4. Nothing in public descriptions suggests a competitor with a live
   scoped-authorization + defender + reservation stack or an
   equivalent test/evidence volume; that remains our differentiator
   to state plainly (with limitations attached).

Caveat: search-API visibility is not the participant list — private
repos and differently-named public repos are invisible here. Counts
are discovery signals, not standings.

## Round 4 delta re-scan — 2026-12-12 ~05:24 Asia/Dhaka (23:24Z)

Same six unauthenticated GitHub search queries, same method.
**Delta: zero competitor movement.** Union still **38 repos**
(37 excluding `Nsarosh/gaspass`); headline `pharos gasless` still
**31**; per-query totals unchanged (`pharos willPay` 7,
`pharos paymaster` 5, `Build Gasless on Pharos` 9,
`pharos sponsored transaction` 2, `pharos sponsor guard` 11).
No new entrants, no competitor push since the earlier scan: the most
recent competitor push remains `hackid02/pharos-lanes` at
2026-12-11T19:01:08Z, followed by `Zerox1001/pharos-sponsor-guard`
18:46Z and `andiPangeranm142/pharos-quotaguard` 18:27Z. The only
repo pushed since is ours (`Nsarosh/gaspass`, 2026-12-11T23:19:45Z,
Round 3 integration) — we are now the most recently active repo in
the visible field. Stars/forks unchanged (~0; max 1 star,
`okxmajidcripto-dotcom/pharos-gasless-sponsor-module`). Field shape
unchanged: modal Track 2 preflight-guard/monitor, smaller willPay
policy set, very few ERC-4337 paymasters. Caveat unchanged:
search-API visibility is not the participant list.

## Round 9 delta re-scan — 2026-12-12 ~08:37 Asia/Dhaka (02:37Z)

Same six unauthenticated GitHub search queries, same method
(Sergeant 3, base `197068b`). **Delta: zero competitor movement
again.** Union still **38 repos** (37 excluding `Nsarosh/gaspass`);
per-query totals unchanged (`pharos gasless` 31, `pharos willPay` 7,
`pharos paymaster` 5, `Build Gasless on Pharos` 9,
`pharos sponsored transaction` 2, `pharos sponsor guard` 11).
No repo created on/after 2026-12-12 in the visible set; no
competitor push since the Round 4 re-scan — most recent competitor
push remains `hackid02/pharos-lanes` 2026-12-11T19:01:08Z, then
`Zerox1001/pharos-sponsor-guard` 18:46Z and
`andiPangeranm142/pharos-quotaguard` 18:27Z. Ours is the most
recently pushed repo in the set (`Nsarosh/gaspass`
2026-12-12T02:35:03Z, Round 8 integration). Stars/forks ~0 across
the visible field. Field shape and caveat unchanged: modal Track 2
preflight-guard/monitor, smaller willPay policy set, very few
ERC-4337 paymasters; search-API visibility is not the participant
list, and the Dec 16 re-check remains worthwhile.

## Round 10 delta re-scan — 2026-12-12 ~09:14 Asia/Dhaka (03:14Z)

Same six unauthenticated GitHub search queries, same method
(Sergeant 3, base `5f1566d`, Round 9 integration). **Delta: zero
competitor movement again.** Union still **38 repos** (37 excluding
`Nsarosh/gaspass`); per-query totals unchanged (`pharos gasless` 31,
`pharos willPay` 7, `pharos paymaster` 5, `Build Gasless on Pharos` 9,
`pharos sponsored transaction` 2, `pharos sponsor guard` 11).
No repo created on/after 2026-12-12 in the visible set; no
competitor push since the Round 9 re-scan — most recent competitor
push remains `hackid02/pharos-lanes` 2026-12-11T19:01:08Z, then
`Zerox1001/pharos-sponsor-guard` 18:46Z and
`andiPangeranm142/pharos-quotaguard` 18:27Z. Ours is the most
recently pushed repo in the set (`Nsarosh/gaspass`
2026-12-12T03:10:18Z, Round 9 integration). Stars ~0 across the
visible field. Field shape and caveat unchanged: modal Track 2
preflight-guard/monitor, smaller willPay policy set, very few
ERC-4337 paymasters; search-API visibility is not the participant
list, and the Dec 16 re-check remains worthwhile.

## Post-Round-25 delta re-scan — 2026-12-12 ~14:47 Asia/Dhaka (08:47Z)

Same six unauthenticated GitHub search queries, same method
(Sergeant 3, base `13a85b5`, Round 25; public metadata/README only,
no code copied, no contact). **Delta: the field moved — the earlier
"zero movement" no longer holds.** Union **39 repos** (38 excluding
`Nsarosh/gaspass`, was 38/37); per-query totals: `pharos gasless`
**32** (was 31), `pharos willPay` **8** (was 7), `pharos paymaster`
5, `Build Gasless on Pharos` **10** (was 9), `pharos sponsored
transaction` 2, `pharos sponsor guard` 11.

- `hackid02/pharos-lanes` (still the strongest visible Track 2
  entry) pushed 2026-12-12T06:55:17Z: README now leads with
  "**72 tests** · `npm run reproduce`: 16 of 16 steps" and a
  **demo video (1:56, narrated, captioned)** release `demo-v1`
  (06:39Z), plus Inspector screenshot/Open Graph tags. Lesson
  adopted, not copied: GasPass README now carries its own
  counts + `./judge-repro.sh` + demo-v6 line on the first screen.
  Their scope remains diagnostics/preflight for native `0x53`
  (no ERC-4337 paymaster, no quota-reservation accounting).
- `onlyjepe/pharos-gasless-track1` (watch item) landed its first
  substantive commit 2026-12-12T03:31:31Z: Track 1
  `TargetedSponsor` willPay contract (allowlist + per-user quota +
  fee band + voucher replay check), tests, boundary scripts and
  on-chain evidence; deployed v3 on Atlantic. No demo video, no
  npm package, no dashboard in the visible README. This is the
  clearest visible Track 1 willPay competitor so far — our native
  `0x53` own-sponsor remains registration/funding-gated, so the
  honest-limit disclosure stays load-bearing.
- Next most recent competitor pushes unchanged from Dec 11 evening
  (`Zerox1001/pharos-sponsor-guard` 18:46Z,
  `andiPangeranm142/pharos-quotaguard` 18:27Z). Stars/forks ~0
  across the field. Ours is again the most recently pushed repo
  (`Nsarosh/gaspass` 2026-12-12T07:35:18Z, Round 25).
- Caveat unchanged: search-API visibility is not the participant
  list; Dec 16 re-check remains worthwhile. Organizer reply check
  (same time, Gmail read-only): **no reply** from `code@pharos.xyz`
  / `pharos.xyz` — only our sent 2026-12-12 03:22 Asia/Dhaka email.

## Improve2 delta re-check — 2026-12-12 ~15:23 Asia/Dhaka (09:23Z)

Method this pass (Sergeant 3, base `main` `f2c8f87`): public web
search plus fresh-crawl reads of the known competitor repo pages
(public metadata/README only, no code copied, no contact). This pass
did **not** re-run the six-query GitHub search-API union, so it cannot
certify "no new repos" field-wide — it checks the known leaders and
web-visible moves since the ~14:47 scan. The Dec 16 full re-check
remains worthwhile.

- `hackid02/pharos-lanes` (https://github.com/hackid02/pharos-lanes,
  crawled 2026-12-12 09:23Z): headline **unchanged** since the 06:55Z
  push — "**72 tests** (46 JavaScript, 21 Foundry, 5 fork) ·
  `npm run reproduce`: 16 of 16 steps", demo video 1:56 narrated/
  captioned, **1 release** (demo-v1), 23 commits, 0 stars/forks,
  current commit `4a103b3`. No new demo, npm version headline, or
  video visible. Their judge path remains the presentation bar:
  bare `npx` try-it first, "What it found on Atlantic" findings,
  criterion→verify reviewer table, commands with exit codes.
  GasPass response this round (presentation only, nothing copied):
  README first screen now carries a "What GasPass proved on Atlantic"
  evidence list + reviewer shortcut, and the evaluator checklist
  gained a commands-and-exit-codes table matching our own CLI/repro
  semantics.
- `onlyjepe/pharos-gasless-track1`: no new web-visible move surfaced
  in search this pass; last known state stands (Track 1
  `TargetedSponsor` willPay deployed v3, 03:31Z commit, no demo/npm/
  dashboard visible at 14:47). Our native `0x53` own-sponsor remains
  registration/funding-gated; honest-limit disclosure unchanged.
- `TriplePlayLabs/pharos-gasless`
  (https://github.com/TriplePlayLabs/pharos-gasless, crawled 09:23Z):
  headline unchanged — Track 1 `QuotaGuardSponsor`, vault ~20.05 PHRS
  above the 20 PHRS water level, 12/12 verify, 0 releases, 17 commits.
  Still the clearest funded own-vault willPay proof; no new release/
  demo/npm visible.
- `spark007-art/pharos-gasless-guard`
  (https://github.com/spark007-art/pharos-gasless-guard, crawled
  09:23Z): unchanged — 2 commits, 0 releases, read-only Track 2 CLI,
  honest-limits section intact.
- Web search for new Pharos gasless competitors surfaced no new
  entrant, demo, npm package, or video since Dec 12 morning beyond
  the lanes demo-v1 / onlyjepe moves already recorded at 14:47.
- Organizer reply: not re-checked this pass; last check ~14:47
  Asia/Dhaka found no reply. Do not cite a fresher no-reply time
  without a Gmail re-check.

## Daily improve round early re-check — 2026-12-12 ~18:53 Asia/Dhaka (12:53Z)

Method: public GitHub search API only (unauthenticated; queries
`pharos gasless`, `pharos sponsor`, `willpay pharos`,
`pharos paymaster`; no sign-in, no contact, no code copied).
Unauthenticated rate limit was hit partway through per-repo detail
calls, so release lists for the newest repos were not verified this
pass; search-index `pushed_at` values below are from the search API.

- **Field moved again — two new entrants today:**
  `Bigmanmarsh/pharaday` (created 2026-12-12T10:55:14Z, pushed
  12:31:27Z, JavaScript, ~64 KB; description claims a Pharos `0x53`
  gasless app with "Cage sponsor and SDK" for Build Gasless on
  Pharos) and `CodeMogul001/pharossponsor` + `CodeMogul001/Pharos-Sponsor`
  (created 11:02:07Z, pushed 11:12:45Z / 11:06:20Z, TypeScript,
  ~115 KB). Neither was in the ~15:58 Asia/Dhaka check. No stars.
  Depth (tests, demo, npm, on-chain proof) not verified this pass —
  flag for the Dec 16 full re-check.
- Query totals now: `pharos gasless` **34** (was 32 at the earlier
  Dec 12 scan), `pharos sponsor` 30, `willpay pharos` 8 (unchanged),
  `pharos paymaster` 5 (unchanged; GasPass most recently pushed
  12:41:53Z).
- Known leaders unchanged: `hackid02/pharos-lanes` last pushed
  2026-12-12T06:55:17Z (72 tests, demo-v1 — still the presentation
  bar), `onlyjepe/pharos-gasless-track1` 03:31:31Z (Track 1 willPay
  deployed v3), `TriplePlayLabs/pharos-gasless` 2026-12-09T15:35:35Z
  (funded own-vault willPay proof). No new push from any of the three
  since the ~15:58 check.
- Caveat unchanged: search-API visibility is not the participant
  list; Dec 16 full re-check remains planned, now including
  pharaday / CodeMogul001 depth checks.
