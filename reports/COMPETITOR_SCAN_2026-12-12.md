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
