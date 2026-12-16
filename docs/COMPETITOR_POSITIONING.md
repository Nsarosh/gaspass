# Competitor positioning — GasPass (own assessment, not neutral judging)

> **Internal positioning note — not part of the judge path.** This file
> is deliberately not linked from the README judge box, the submission
> form draft, or the evidence map: self-scored competitor comparisons
> are not evidence. Judges should start at `docs/EVIDENCE_MAP.md`.

Dated 2026-12-13; movement note updated 2026-12-14. **This is the GasPass team's own assessment of the
"Build Gasless on Pharos" field, written by the entrant. It is not
neutral judging, not an organizer statement, and not a ranking anyone
else has endorsed.** Scores below are our internal rubric marks from
our own sweeps; treat them as claims to verify, not results. Where a
competitor fact could not be verified from a primary source, it is
marked UNKNOWN rather than guessed.

## Sources and dates

- 2026-12-11 sweep (own research): 55 candidate repos, 33 strong,
  only 3 ERC-4337-based. Notable: Ajengayukusu/sponsorguard-pharos
  (largest), Investorquab/gasket and Black-Samson/Pharoshop (live
  demos), Zerox1001/pharos-sponsor-guard, Dedek21/sponsorkit
  (ERC-4337, comparable approach), alpertungax1/pharos-quotashield.
- 2026-12-12 own assessment: GasPass 14/15, hackid02/pharos-lanes
  13/15, TriplePlayLabs/pharos-gasless 12/15. (Earlier the same day we
  scored pharos-lanes 15/15 vs GasPass ~14 — our own rubric moved as
  evidence landed; neither number is a judge's score.)
- 2026-12-13 competitor movement (push-timestamp metadata only):
  pharaday pushed 2026-12-13 11:14 Asia/Dhaka and
  Investorquab/gasket pushed 2026-12-13 04:55 Asia/Dhaka. No code or
  capability review of either push was done in this pass, so what
  changed is **UNKNOWN**; the scores below are unchanged and remain
  our own assessment, not neutral judging.
- 2026-12-14 competitor movement (GitHub push/commit metadata
  only; no code or capability review, competitor claims **not**
  verified by us): andiPangeranm142/pharos-quotaguard pushed
  commits whose messages describe a TargetedSponsor allowlist
  proof (Counter 8, per-target scope stated plainly) and, the
  previous night, signer trust limits stated in full on every
  surface; pharaday pushed a "Pay people" space-member listing
  from chain plus a stats refresh; SponsorGuard had sync pushes
  the previous night; gasket, SettleProve and pharos-lanes did
  not move that day. What any of these pushes actually delivers
  is **UNKNOWN** to us; scores below are unchanged and remain our
  own assessment, not neutral judging. Our response on the
  trust-disclosure point is in `docs/LIMITATIONS.md` ("Who must
  be trusted, stated plainly").
- 2026-12-13 public web search for the named competitors returned no
  usable competitor repo pages (only generic Pharos/programmable-gas
  press and unrelated repos). That is a search-index result, **not**
  evidence the projects are absent or inactive. A discovery re-run is
  planned for Dec 16–17 before final submission.

## Where we believe we stand (own assessment)

| Dimension | GasPass | Field (own reading) |
|---|---|---|
| ERC-4337 depth | EntryPoint v0.7 paymaster units live on Atlantic; op1–op5 via direct `handleOps` (historical labels), op6 via live self-hosted loopback bundler 2026-12-13 (bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, sender spent 0; no public bundler, no ERC-7562/mempool), I1 wei-exact settlement; scoped-authorization enforcement live | Only 3 of 55 swept repos were ERC-4337 (2026-12-11); Dedek21/sponsorkit the closest comparable |
| Boundary verification | ChallengeSponsor exact-edge / +1-wei behaviour predicted before broadcast; recorded Decision-parity cases re-runnable offline (`./judge-repro.sh`); live native proof is 21 sponsored tx (2 run(0)/run(1) on 2026-12-13 + 6 M + 5 F on 2026-12-15 + 8 round-3 on 2026-12-16; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)) wrapped in Verify-All 18 checks (17 PASS / 0 FAIL / 1 N/A, +1 gwei tamper → 3 FAIL), claims 99/99 — verification density, conceded thinner on distinct live native transitions (gap 4 below) | QuotaGuard is reported (own tracking, competitor claims **not** rerun by us) to run a 15-step native boundary sequence, later claimed as a 46-step campaign — if accurate, that may exercise more distinct live transitions than GasPass's 21 sponsored tx; verification status UNKNOWN until the Dec 16–17 re-check. No competitor boundary-evidence pack verified from primary sources |
| Native type-`0x53` sponsorship | **Live-funded Track 1 (2026-12-13).** Lifecycle sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` deployed 2026-12-12, registry cap 10 gwei; organizer review passed (funding review, not an external audit), 205 PROS locked (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)); live native proof, 21 sponsored txs, sender-delta 0 on all 21, locked 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, config restored | Funding amount/cap is parity, not a differentiator: the same funder locked 205 PROS at cap 10 gwei for two other payers minutes earlier the same evening (identities UNKNOWN to us, not named); at that snapshot GasPass was the only one of the three with locked balance drawn down by live type-`0x53` traffic. Whether pharos-lanes / TriplePlayLabs / whopays / pharaday have a status-1 sponsored tx against a funded payer is UNKNOWN — Dec 16–17 re-check |
| Distribution | npm `gaspass-sdk` v0.1.32 with preflight CLI (`npx gaspass-sdk`), hosted read-only live dashboard, demo video v13 (2:51, English voiceover + captions, royal blue + white UI, 205 PROS locked, Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded v9 is a historical recording predating 2026-12-13 native funding, recording-time counts only) | whopays most active in our tracking; pharaday pushed 2026-12-13 11:14 Asia/Dhaka and Investorquab/gasket 04:55 Asia/Dhaka (push metadata only, capability UNKNOWN); pharaday funding requested, not granted as last verified 2026-12-12 |
| Honest limits | `docs/LIMITATIONS.md` one-pager; no public bundler, QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`), MED-1 bound accepted, no external audit, no screen-reader session | UNKNOWN for competitors — absence of a limitations page is not evidence of absence of limitations |

## Gaps we concede

1. **Native live-funded proof — CLOSED 2026-12-13** (historical gap
   until that evening): reply received 2026-12-12 (cohort_50 active),
   sponsor deployed, funding-request email sent 2026-12-12 22:42
   Asia/Dhaka, organizer review passed (funding review, not an external audit), 205 PROS locked 2026-12-13,
   live boundary+control proof executed (sender delta 0, locked
   204.999772581 PROS wei-exact at that point; extended
   2026-12-15 (M + F sequences) to 13 sponsored txs, then
   2026-12-16 round-3 to 21 sponsored txs
   (2 + 6 M + 5 F + 8 round-3), locked 204.997850804 PROS;
   the 8 decline broadcasts are separate from the 21 sponsored).
   Remaining
   native-side limits:
   budgets 0 fail-closed until granted, single-operator owner key,
   vault remainder returns to the Event Treasury after judging.
2. **No public/production bundler** on Atlantic; `execute()`
   transport is live-proven only via our own self-hosted loopback
   shim (op6, 2026-12-13, bundle tx
   `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
   success=true, sender spent 0, net 0.000310968 PHRS;
   `evidence/bundler-live/RESULT.md`) — no mempool/ERC-7562
   simulation, fixed-limit estimation, not Rundler/Alto. The native
   path avoids this entirely.
3. Evaluator friction: 11 root-level Markdown files plus a large
   dated docs/evidence tree versus lean competitor READMEs. Mitigation: the README's
   60-second judge box and `docs/EVALUATOR_CHECKLIST.md`.

4. **Native boundary-run density — still conceded, narrower.**
   GasPass's live native proof is now 21 sponsored transactions
   (boundary `run(0)`, control `run(1)`, plus 6 M-sequence + 5 F-sequence on 2026-12-15,
   plus 8 round-3 sponsored on 2026-12-16; separately, 8 decline
   broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type
   0x53, status 0, sender paid, locked delta 0) — declines are not
   part of the 21 sponsored count). Against a reported
   15-step native sequence, later claimed as a 46-step campaign
   (QuotaGuard, own tracking, not rerun by us — UNKNOWN until
   re-checked), GasPass may still exercise fewer distinct live
   native transitions, and no amount of offline verification
   changes that count. Our honest counterweight is verification
   density (Verify-All 17 PASS / 0 FAIL / 1 N/A with a falsifiable
   tamper test, claims 99/99, judge-repro 7/7, kata pack,
   zero-spend edges — `docs/BOUNDARY_PROOF.md` "Boundary
   density"), stated on judge surfaces without naming competitors
   or claiming 21 transactions equal a longer sequence.

## What would change this assessment

- Organizer funding landing (locked balance > 0) — closes gap 1.
- A capability review of the 2026-12-13 pharaday / gasket pushes
  (currently metadata only, capability UNKNOWN).
- The Dec 16–17 discovery re-run surfacing competitor evidence packs,
  live native proofs, or activity we have not seen — several UNKNOWNs
  above would need rewriting, in either direction.
