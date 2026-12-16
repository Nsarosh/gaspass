#!/usr/bin/env python3
"""Doc-claims gate (Round 5 audit): judge-facing docs must not carry
stale counts or broken internal links.

Checks, offline, from the repo root:
1. Internal Markdown links resolve in judge-facing docs and in the
   whole submission-bundle/ (historical PHASE_* reports excluded),
   including `#anchor` targets: a same-file or cross-file anchor
   must name a heading that exists (GitHub slug rules).
2. Known-stale strings from the Round 5 audit are absent from the
   judge-facing set.
3. The verify-claims count in README.md matches evidence/claims.json.
4. QUICKSTART's monitor count matches the claimed 76/76 suite.
5. Arithmetic claims of the form "**N** ... (a + b + c)" in the
   judge-facing set and current bundle mirrors actually add up
   (wording-independent: inserting a word such as "native" must
   not evade the check, as it evaded the literal stale-string ban
   for "**8** native sponsored transactions (2 + 6 + 5)").
6. Shipped SDK guides (sdk/package.json "files"), their
   submission-bundle/feature-ui mirrors, and the architecture
   overview pair name the published package `gaspass-sdk`, never
   the unpublished `@pharos-gaspass/sdk` (copy-paste imports from
   that name fail with "Cannot find module").
7. Link extraction covers nested badge links
   (`[![alt](img)](target)`): every `](target)` destination is
   checked, not only `[text](target)` — the outer badge target
   (LICENSE / package.json in bundle mirrors) evaded check 1.
8. The SDK recount chain adds up in context: every `884 + 27`
   (doctor/verify step) in judge docs / current bundle mirrors
   is either the dated 911 recount step (911 stated just before)
   or carries the following `+ 8` A-Z step, `+ 20` bug-hunt step,
   `+ 22` deep bug-hunt step, `+ 7` water-level step and `+ 5`
   sponsor-audit step, `+ 3`
   doctor preview-parity step and a further `+ 5` audit-fix S3
   step in the recount chain to the 981 step (the chain then
   continues via 999 / 1,030 / 1,077 / 1,083 to the current 1,091
   headline; the full chain sum is bound to the manifest by
   scripts/check-counts-manifest.mjs) — `884 + 27`
   alone
   (or missing a later step) under that headline
   (911/919/939/961/964/968/973/976 != 981)
   slipped past check 5 because the addends are not parenthesised
   as a plain breakdown. Garbled word-numbers (`zero.000227419`,
   a stale-phrase rewrite eating the leading digit) also fail.
9. Current-facing bundle mirrors stay in sync with their source
   (MIRROR_PAIRS): identical text once Markdown link destinations
   are normalised (bundle copies may rewrite destinations so they
   resolve from inside submission-bundle/, and the two
   SUBMISSION_ROUTE path spellings are equivalent). A mirror
   lagging its source — QUICKSTART/SDK_README still denying the
   live bundler/native proof, PREFLIGHT_CLI still claiming the
   CLI assumes authorization, QUOTA_ENGINE_SPEC still claiming
   the maximal-config deadlock — fails here instead of shipping.
10. Deep docs sweep (2026-12-15, percentage re-derived
    2026-12-16): every lock-spend / returnable percentage in
    judge docs + current bundle mirrors recomputes from
    scripts/counts-manifest.json lockedWei against
    deployments/native-sponsor.json fundingLockedWei (spent
    0.001048%, remaining 99.99895% at the 21-tx total; the
    13-tx-era 0.00065% / 99.99935% pair fails); the current 1,091 SDK
    suite is never paired with an old file count (53/55 files; dated
    911/919 recounts at 50 files, the 939 recount at 51 files and
    the 976 recount at 52 files stay legitimate history);
    README carries exactly one H1 title (the summary + full
    record duplication carried it twice); the route doc does
    not claim "no video" / "No CI" as current state (demo v15
    and the 7-job CI exist); sdk/README states the 21-tx native
    proof, not only the Dec-13 pair; and a bundle that calls
    itself send-ready actually contains the form paste source
    (submission/FORM_TRACK1_FROZEN.md, byte-identical to
    docs/submission/), with MANIFEST rows matching the files
    on disk (size + SHA-256 prefix) and the bundle file count
    cited in its README matching the tree.
11. Superseded decline claim (2026-12-16): eight decline broadcasts
    landed (Decisions 9/6/8/3/2/1/4/7, status 0, sender paid, locked
    delta 0), so unscoped "declines preview-only" / "preview-only
    declines" forms fail in judge docs + current bundle mirrors.
    Historical dated forms stay legitimate ("declines preview-only
    in that Dec-15 F sequence"); Decisions 4/7 were broadcast in
    round 3, so "4/7 remain preview-only" is stale (check 12).
12. Round-3 consistency (2026-12-16): 21 sponsored = 2 + 6 M + 5 F
    + 8 round-3 and cumulative fees 0.002149196 = 0.000227419 +
    0.000606092 + 0.000499741 + 0.000815944. A "21 sponsored"
    breakdown naming only 2/6/5, an "M + F to 21" attribution, the
    fee triple without round-3, a 2026-12-18 decline date, "Six
    decline broadcasts" with the 8-decision list, a sponsored count
    that "stays 13", an AI-screen/AI-Intelligence current claim, or
    a risk-signals/intelligence 59 suite (module removed with the
    AI Intelligence Suite) fails. Bundle copies of claims.json,
    TEST_EVIDENCE.md and native-sponsor.json must match their
    sources byte-for-byte.
13. Superseded SDK suite count (2026-12-16 A-Z S3, counts
    updated A-Z fix integration): the repo suite has since
    grown to 1,091/1,091 (published npm v0.1.36 suite
    1,091/1,091 = repo; the +61 gap vs v0.1.35 closed by that
    publish), so any
    "999/999" in current-facing docs (judge docs, current bundle
    mirrors, shipped SDK guides, docs/SOCIAL_PREVIEW.md) fails
    unless its immediate context labels it history (the v0.1.33 /
    v0.1.34 published suite, "then", recount/history). The literal
    STALE tokens only caught headline forms ("SDK 999/999"); the
    table cell "| 999/999 |", "999/999 published suite",
    "`gaspass-sdk@0.1.36` suite 999/999" and the counts-list form
    "+ 999/999 +" all passed while stale.
14. Bug-hunt round 2 meaning checks (2026-12-16): a rhetorical
    native-proof heading ("only 2 transactions? No — it is N")
    must state the counts-manifest nativeSponsored total (the FAQ
    heading said 13 beside a correct 21 body); the current SDK
    headline must pair with the current test-file count
    (1,050/1,050 beside "(55 files" after file 56 landed); the
    send-ready bundle must carry the cited native-proof evidence
    dirs (M/F extended, decline, round-3) byte-identical to the
    repo evidence tree; and the form paste blocks must disclose
    the published-suite / repo-only gap beside the repo count
    (no gap at v0.1.36: published 1,091/1,091 = repo).

15. Mirror completeness + current-surface leftovers
    (2026-12-16 S3): every bundle copy under evidence/,
    deployment/*.json and submission/ is byte-identical to its
    repo source (only claims.json, native-sponsor.json and the
    four native-proof dirs were bound before, so e.g. a lagging
    deployment/atlantic-testnet.json or evidence/native-funding-
    live copy passed); the sdk/CHANGELOG.md Unreleased section
    (excluded from the stale sweeps as history) must state the
    counts-manifest repo suite / file count / published suite
    (and the repo-only gap while one exists; at v0.1.36 the top
    published section is checked, published = repo, no gap) —
    it still stated 1,050/1,050 (56 files, +20 repo-only) after
    round 2 moved the repo to 1,083/1,083 (57 files, +47 then); and
    the CI detector/monitor exact-count comment must match the
    manifest (it still said 397 / 76 at detector 404).

Exit 0 = pass, 1 = fail (each failure printed). No network, no writes.
"""
import json
import os
import re
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

JUDGE_DOCS = [
    "README.md",
    "SUBMISSION_README.md",
    "SUBMISSION_PROOF.md",
    "SUBMISSION_CHECKLIST.md",
    "FINAL_SUBMISSION_SUMMARY.md",
    "EVIDENCE_PACK_INDEX.md",
    "docs/QUICKSTART.md",
    "docs/EVALUATOR_CHECKLIST.md",
    "docs/FAQ.md",
    "docs/LIMITATIONS.md",
    "docs/CI.md",
    "sdk/README.md",
    "docs/submission/FINAL_FORM_DRAFT.md",
    "docs/submission/README.md",
    "docs/submission/FORM_TRACK1_FROZEN.md",
    "docs/submission/FORM_TRACK2_FROZEN.md",
    "docs/EVIDENCE_MAP.md",
    "docs/VERIFY_EVERY_CLAIM.md",
    "docs/BOUNDARY_PROOF.md",
    "docs/REVIEWER_MANUAL.md",
    "docs/README.md",
    "docs/SCREENSHOTS.md",
    "SECURITY.md",
]

STALE = [
    "11 claims",                      # verify-claims now covers 14
    "# 60 tests",                     # monitor suite is 72 (Round 9)
    "recording counts current — Foundry 1,830",  # superseded by 1,856
    "detector/D2 unavailable live",   # live detector feed is wired
    "no detector feed",               # ditto
    "Bundle is 105 files",            # bundle is 137 files (A-Z S2: native-sponsor record added)
    "Foundry 1,562/0/0",              # Session-4 count, not current
    "Foundry **1,562",                # ditto, FINAL_SUBMISSION_SUMMARY
    "920/920",                        # app suite is 1,119/1,119 (Round 9)
    "1,856/0/0",                      # Foundry is 1,954/0/0 (Round 8)
    "445/445",                        # SDK is 549/549 (Round 10)
    "472/472",                        # SDK is 549/549 (Round 10)
    "488/488",                        # SDK is 549/549 (Round 10)
    "521/521",                        # SDK is 549/549 (Round 10)
    "1,038/1,038",                    # app is 1,119/1,119 (Round 8)
    "1,007/1,007",                    # app is 1,119/1,119 (Round 8)
    "1,065/1,065",                    # app is 1,119/1,119 (Round 8)
    "1,869/0/0",                      # Foundry is 1,954/0/0 (Round 8)
    "1,869 passed",                   # Foundry is 1,891 passed (Round 8)
    "307 exports",                    # API reference is 326 exports (A-Z S2 recount)
    "0.1.3 prep, unpublished",         # 0.1.3 published 2026-12-12
    "636/636",                        # SDK is 780/780 (A-Z audit)
    "649/649",                        # SDK is 780/780 (A-Z audit)
    "1,126/1,126",                    # app is 1,446/1,446 (daily improve)
    "1,130/1,130",                    # app is 1,446/1,446 (daily improve)
    "549/549",                        # SDK is 780/780 (A-Z audit)
    "1,119/1,119",                    # app is 1,446/1,446 (daily improve)
    "HEAD `13a85b5`",                 # counts current at main f2c8f87
    "Detector feed unwired",          # browser-local live feed is wired
    "docs now cite 1,130",            # docs cite 1,446 (daily improve)
    "npx gaspass-preflight",          # published bin is gaspass-sdk
    "706/706",                        # SDK is 780/780 (A-Z audit)
    "1,168/1,168",                    # app is 1,446/1,446 (daily improve)
    "docs now cite 1,168",            # docs cite 1,446 (daily improve)
    "1,229/1,229",                    # app is 1,446/1,446 (daily improve)
    "docs now cite 1,229",            # docs cite 1,446 (daily improve)
    "1,401/1,401",                    # app is 1,446/1,446 (daily improve recount)
    "docs now cite 1,401",            # docs cite 1,446 (daily improve recount)
    "releases/tag/demo-v6",           # current demo is demo-v8 (2026-12-13)
    "releases/tag/demo-v7",           # ditto, v7 superseded by v8
    "download/demo-v7",               # ditto, direct asset
    "Demo video v7",                  # ditto, label must say v8
    "demo video v7",                  # ditto
    "25,074,261",                     # v7 asset bytes; v8 is 20,607,678
    "download/demo-v6",               # ditto, direct asset
    "Demo video v6",                  # ditto, label must say v7
    "demo video v6",                  # ditto
    "2:49",                           # demo v8 is 2:47 (167 s); 2:49 was v6
    "16,187,916",                     # v6 asset bytes; v7 is 20,607,678
    "Foundry 1,762",                  # Foundry is 1,954/0/0
    "SDK 351/351",                    # SDK is 780/780
    "app 747/747",                    # app is 1,470/1,470
    "757/757",                        # SDK is 780/780 (A-Z audit S2)
    "1,446/1,446",                    # app is 1,470/1,470 (A-Z audit S2)
    "docs now cite 1,446",            # docs cite 1,470 (A-Z audit)
    "766/766",                        # SDK is 780/780 (S2 integrity hunt)
    "1,450/1,450",                    # app is 1,470/1,470 (S2 integrity hunt)
    "docs now cite 1,450",            # docs cite 1,470 (S2 integrity hunt)
    "current Foundry 1,891",          # Foundry is 1,908/0/0 (bughunt 2026-12-12)
    "SDK 757 /",                      # SDK is 780 (slash form slipped 757/757 token)
    "app 1,446,",                     # app is 1,470 (comma form slipped token)
    "v0.1.27 (latest",                # npm latest is v0.1.28
    "v0.1.27 published claim",        # claims.json note must cite v0.1.28
    "published unpublished",          # garbled sweep leftover (form/readiness)
    "Streams on every live unit",     # streams ON only on R-23 closure unit
    "previous v0.1.28 suite was 766", # 766 suite was v0.1.27
    "submit by 17 Dec",               # plan: submit 18 Dec, deadline 19 Dec
    "Two production topologies",      # five testnet topologies deployed
    "Two topologies are live",        # five topologies deployed
    "Nothing here has been submitted, emailed, uploaded, or hosted",  # hosted demo/demo v8/npm are live
    "780/780",                         # SDK is 814/814 (bundler proof 2026-12-13)
    "1,470/1,470",                     # app is 1,523/1,523 (bug hunt)
    "docs now cite 1,470",             # docs cite 1,523 (cinematic)
    "1,492/1,492",                     # app is 1,523/1,523 (modern +3, cinematic +28)
    "current Foundry 1,908",           # Foundry is 1,954/0/0 (lifecycle)
    "1,912/0/0",                      # Foundry is 1,954/0/0 (native-sponsor lifecycle)
    "published v0.1.28; previous v0.1.27 suite was 766",  # v0.1.29 published; v0.1.28 suite was 780
    "v0.1.29 staged",                  # v0.1.29 published 2026-12-12
    "published latest v0.1.28",        # npm latest is v0.1.29
    "gaspass-sdk@0.1.28` published",   # npm latest is v0.1.29
    "gaspass-sdk` v0.1.28",            # npm latest is v0.1.29
    "1,523/1,523",                     # app is 1,727/1,727 (A-Z S2, +13 checks)
    "docs now cite 1,523",             # docs cite 1,727 (A-Z S2)
    "no reply yet",                    # organizer reply received 2026-12-12
    "no organizer reply had been received",  # ditto
    "address-reply email drafted not sent",  # sent 2026-12-12 22:42 Asia/Dhaka
    "R-23 remains OPEN and",           # CLOSED closure unit only; legacy OPEN-but-unarmed (not the correct OPEN-but-unarmed phrasing)
    "nothing submitted/registered/emailed",  # address/funding email sent 2026-12-12
    "1,683/1,683",                    # app is 1,727/1,727 (A-Z audit S2 retry)
    "325 exports",                    # API reference is 326 exports (A-Z S2)
    "136 files",                      # bundle is 137 files (native-sponsor record added)
    "Foundry 1,942/0/0, SDK 814",     # current Foundry is 1,954/0/0 (QuotaMaximalConfig +12, 2026-12-13); recording-time line cites SDK 808
    "SDK 814/814, app 1,696",         # current app is 1,727/1,727 (detectorFeed +19, 2026-12-13)
    "1,942 passed",                   # current Foundry is 1,954 passed (2026-12-13)
    "docs now cite 1,696",            # docs cite 1,727 (2026-12-13 integration recount)
    "137 files",                      # bundle is 140 files (bundler-live + quota-redeploy evidence + quota deployment, 2026-12-13)
    "claims: 45 pass",                # claims 99 pass / 20 claims (native funding live, 2026-12-13)
    "claims: 53 pass",                # claims 99 pass / 20 claims (native funding live, 2026-12-13)
    "claims: 45 pass",                # claims 99 pass
    "claims: 53 pass",                # claims 99 pass
    "bundler transport remains unproven",  # live-proven self-hosted 2026-12-13 (op6); historical op labels reworded
    "bundler live transport unproven",     # ditto
    "QuotaEngine maximal case fixed in-repo, not deployed",  # maximal live on quota unit only 2026-12-13
    "local-shim-proven only",      # op6 live self-hosted bundler transport 2026-12-13
    "live ops went via `handleOps` directly",  # op6 went via live self-hosted shim
    "Paymaster runtime **23,520",  # HEAD paymaster 24,281 B; 23,520 is pre-scope-fix history
    "1,801/1,801",                       # app is 1,900/1,900 (royal-blue + white integration recount 2026-12-14)
    "1,767/1,767",                       # app is 1,900/1,900 (full-v3 integration recount 2026-12-14)
    "app 1,715",                       # current app is 1,900/1,900 (suite-sum re-measured 2026-12-13)
    "1,727/1,727",                     # app is 1,900/1,900, 30 suites (rpcProbe + suite growth missed)
    "app 1,727",                       # ditto
    "Five topologies are deployed",    # six topologies incl. quota unit (2026-12-13)
    "v0.1.30 repo prep",               # v0.1.35 published 2026-12-16
    "published latest v0.1.29",        # npm latest is v0.1.35
    "gaspass-sdk@0.1.29` published",   # npm latest is v0.1.35
    "814/814",                        # SDK is 866/866 (manual-review recount 2026-12-13)
    "SDK 814",                        # ditto, slashless form
    "1,727/1,727",                    # app is 1,900/1,900 (30 suites, manual-review recount)
    "app 1,727",                      # ditto, slashless form
    "docs now cite 1,727",            # docs cite 1,744 (manual-review recount)
    "334 exports",                    # API reference is 357 exports (native doctor/verify, 2026-12-15)
    "current demo is v8",             # current demo is v13 (2026-12-14)
    "Demo video v8",                  # label must say v13; v8 is superseded history
    "demo video v8",                  # ditto
    "releases/tag/demo-v8",           # current demo release is demo-v15
    "download/demo-v8",               # ditto, direct asset
    "gaspass-demo-v8.mp4",            # current asset is gaspass-demo-v15.mp4
    # v9 is superseded as current by v13 (2026-12-14), but its exact
    # release URL / asset name stay legitimate as labelled history
    # (claims demo.historical), so ban only current-claim phrases —
    # never "releases/tag/demo-v9" or "gaspass-demo-v9.mp4".
    "current demo is v9",             # current demo is v13 (2026-12-14)
    "public demo is v9",              # ditto, README currency form
    "Demo video v9",                  # label must say v13; v9 is history
    "demo video v9",                  # ditto
    "published v0.1.29 on npm",       # npm latest is v0.1.35
    "published latest v0.1.30",        # npm latest is v0.1.35 (2026-12-16)
    "extended native sequences took 20 attempts",  # F-only scope; extended total is 38 attempts / 36 landed (M 18/18, F 20/18)
    "Attempts are disclosed as 20 attempted",  # ditto, audit-guide form
    "27 hashes incl",                  # judge-facing hashes are 64 (verify-claims recount 2026-12-16)
    "32 addresses, explorer links",    # judge-facing addresses are 33 (ditto)
    "gaspass-sdk@0.1.30",              # ditto, install-pin form
    "v0.1.30 is the published",        # ditto, FAQ form
    "published v0.1.30 on npm",        # ditto
    "npm `gaspass-sdk` v0.1.30 published",  # ditto, headline form
    "published on npm as `gaspass-sdk` v0.1.30",  # ditto, form-draft form
    "published on npm as gaspass-sdk v0.1.30",     # ditto, plain form
    "npm published v0.1.29",          # ditto
    "five live UserOps",              # six live UserOps op1-op6 (op6 bundler 2026-12-13)
    "The five live UserOps",          # ditto, SUBMISSION_PROOF heading
    "every live UserOp was submitted via direct",  # op6 went via self-hosted bundler
    "funding pending",             # organizer funded 205 PROS + live-proven 2026-12-13
    "locked balance 0,",           # locked now 204.997850804 PROS after cumulative proof fees (21 sponsored txs)
    "no live native",              # live native 0x53 proven 2026-12-13
    "claims: 77 pass",             # claims 89 pass / 19 claims (native-live added)
    "140 files",                   # bundle is 142 files (native-sponsor-live RESULT added)
    "141 files",                   # bundle is 142 files on disk (A-Z S3 recount 2026-12-14)
    "1,761/1,761",                 # app is 1,900/1,900 (A-Z S3; 1,761 hole closed 2026-12-14)
    "app 1,761",                   # ditto, slashless/current-parenthetical form
    "866/1,761",                   # ditto, paired-headline form
    "docs now cite 1,761",         # docs cite 1,900 (A-Z S3)
    "1,860/1,860",                 # app is 1,900/1,900 (A-Z S2 Verify-All +35, hex +5)
    "app 1,860",                   # ditto, slashless form
    "docs now cite 1,860",         # docs cite 1,900 (A-Z S3)
    "CI 6 jobs",                   # CI is 7 jobs: 6 gating + 1 report-only
    "6 jobs:",                     # ditto, list form
    "6 jobs incl",                 # ditto, clone-smoke form
    "866/866",                     # SDK is 911/911 (doctor/verify recount, 2026-12-15)
    "1,900/1,900",                 # app is 2,050/2,050 (merge recount, 2026-12-14)
    "SDK 866 / app 1,900 are",     # current headline is SDK 911 / app 2,002 (doctor/verify recount)
    "docs now cite 1,900",         # docs cite 2,002 (merge recount)
    "1,905/1,905",                 # app is 2,050/2,050 (merge recount, 2026-12-14); plain 1,905 stays legitimate as labelled history
    "SDK 884 / app 1,905 are",     # current headline is SDK 911 / app 2,002 (doctor/verify recount)
    "docs now cite 1,905",         # docs cite 2,002 (merge recount)
    "1,958/1,958",                 # app is 2,050/2,050 (reservation +33, topology/analytics +5, 2026-12-14); plain 1,958 stays legitimate as labelled recount history
    "SDK 884 / app 1,958 are",     # current headline is SDK 911 / app 2,002 (doctor/verify recount)
    "docs now cite 1,958",         # docs cite 2,002 (merge recount)
    "884/884** (2026-12-13 manual-review",  # SDK 884 is 2026-12-14 azfix (866+18); manual-review was 866
    "boundary A reserved 0.00015 PROS (150,000 × 1 gwei) yet the vault was charged exactly the 34,233",  # ambiguous: 34,233 is ChallengeSponsor kata §1, Track 1 §3 settled 113,693/113,726
    "demo v8 status",              # docs index: current demo is v13 (stale-s2 audit)
    "current demo is release demo-v8",  # ditto, docs/README form slipped v8 tokens
    "hero is now the Carbon Mint", # hero is royal blue + white capture (2026-12-14)
    "6-job",                       # CI is 7 jobs: 6 gating + 1 report-only
    "app count 1,958",             # current app is 2,050/2,050 (35 suites); plain 1,958 stays legitimate only as labelled recount history
    "1,996/1,996",                 # app is 2,050/2,050 (integration merge, liveFreshness +6, 2026-12-14); plain 1,996 stays legitimate as labelled recount history
    "SDK 884 / app 1,996 are",     # current headline is SDK 911 / app 2,002 (doctor/verify recount)
    "docs now cite 1,996",         # docs cite 2,002 (integration merge recount)
    "app count 1,996",             # current app is 2,050/2,050 (35 suites); plain 1,996 stays legitimate only as labelled recount history
    "match the Frost Blue UI",     # current UI is royal blue + white; Frost Blue captures are historical (docs/SCREENSHOTS.md)
    "match the current Frost Blue UI",  # ditto, SUBMISSION_README currency form
    "QuotaEngine QuotaEngine",     # duplicated word in EVALUATOR_CHECKLIST limits paragraph (2026-12-14)
    "five topologies",             # six topologies incl. quota unit (consistency S2, 2026-12-14)
    "five deployment record copies",  # six record copies in deployments/ (ditto)
    "current 2026-12-13",          # current-state headings carry 2026-12-14 data (ditto)
    "Current at 2026-12-13",       # ditto, LIMITATIONS header form
    "at HEAD (2026-12-13",         # ditto, EVIDENCE_PACK_INDEX heading form
    "charged by gas_limit, not gas used",  # reserve gasLimit x maxFee vs settlement gasUsed x fee (integration merge, 2026-12-14)
    "charges by declared gas_limit",       # ditto, judge-guide form
    "fee is charged by declared gas_limit", # ditto, form-draft form
    "four topologies",             # six topologies incl. R-23 closure + quota units (integration merge, 2026-12-14)
    "@pharos-gaspass/sdk",         # published package name is gaspass-sdk (A-Z S1)
    "884/884",                     # SDK is 939/939 (doctor/verify +27, A-Z S1 +8, bug-hunt S1 +20, 2026-12-15); plain 884 stays legitimate as labelled recount history
    "SDK 884 / app 2,002 are",     # current headline is SDK 939 / app 2,050 (bug-hunt recount)
    "911/911",                     # SDK is 939/939 (A-Z S1 +8, bug-hunt S1 +20, 2026-12-15); plain 911 stays legitimate as labelled recount history
    "SDK 911 / app 2,002 are",     # current headline is SDK 939 / app 2,050 (bug-hunt recount)
    "+45 repo-only",               # gap vs published 866 is +73 (bug-hunt recount)
    "341 exports",                 # API reference is 357 exports (native doctor/verify)
    "**8** sponsored transactions (2 + 6 + 5)",  # 2+6+5+8 = 21 sponsored (F sequence, 2026-12-15)
    "**8** native sponsored transactions (2 + 6 + 5)",  # ditto, "native" form that evaded the literal ban (arithmetic check below is wording-independent)
    "8 live native sponsored transactions",  # non-bold form in EVIDENCE_MAP evaded bold arithmetic regex; live proof is 13 (2 + 6 + 5)
    "8-tx native",  # stale M-era density label; live proof is 21-tx
    "boundary+control + 6 on 2026-12-15",  # breakdown omits F-sequence 5; 2 + 6 + 5 = 13
    "; 6 more on",  # breakdown omits F-sequence 5 (M 6 + F 5 = 11 more); line-wrap splits the date, so ban the prefix
    ", 6 more on 2026-12-15 \u2014",  # ditto, rule-menu paragraph form
    "then 6 more on 2026-12-15",  # ditto, limitations paragraph form
    "SDK **911/911** (repo, published",  # repo 911 vs published npm v0.1.31 suite 866 (+45 repo-only)
    "five live UserOps op1",       # six live UserOps op1-op6 (op6 bundler 2026-12-13)
    "registration/track unconfirmed",  # Track 1 settled primary; registration Discord/Telegram owner-supplied
    "Registration/track unconfirmed",  # ditto, sentence-case form
    "current at **2026-12-14",     # evidence index current at 2026-12-15 (M + F extension)
    "Headline numbers (current 2026-12-14",  # headline numbers current 2026-12-15
    "2,002/2,002",                 # app is 2,050/2,050 (health-gauge +48, 2026-12-15); plain 2,002 stays legitimate as labelled recount history
    "SDK 919 / app 2,002 are",     # current headline is SDK 939 / app 2,050 (bug-hunt recount)
    "919/919",                     # SDK is 939/939 (bug-hunt S1 +20, 2026-12-15); plain 919 stays legitimate as labelled recount history
    "SDK 919 / app 2,050 are",     # current headline is SDK 939 / app 2,050 (bug-hunt recount)
    "53 newer",                    # 73 newer unpublished vs npm 866 (bug-hunt recount)
    "53-test gap",                 # 73-test gap vs npm 866 (bug-hunt recount)
    "docs now cite 2,002",         # docs cite 2,050 (health-gauge recount)
    "app count 2,002",             # current app is 2,050/2,050 (35 suites); plain 2,002 stays legitimate only as labelled recount history
    "0.00041%",                    # M-era subtotal percentage; 21-tx cumulative spent is 0.001048%
    "0.00065%",                    # 13-tx-era spent percentage (0.001333252/205); 21-tx cumulative is 0.001048%
    "99.99935%",                   # 13-tx-era returnable percentage; 21-tx cumulative remaining is 99.99895%
    "42 judge-facing hashes",      # judge-facing hashes are 64 (verify-claims recount 2026-12-16, incl. round-3 paste hashes)
    "56 judge-facing hashes",      # ditto: 56 was pre-round-3-paste-hash count
    "eight deployment record",     # six deployment records in deployments/ (2026-12-16)
    "all eight repo-root",         # ditto, bundle README form
    "142 files",                   # bundle is 143 files (FORM_TRACK1_FROZEN paste source copied in, 2026-12-15)
    "939/939",                     # SDK is 961/961 (deep bug-hunt S1 +22, 2026-12-15); plain 939 stays legitimate as labelled recount history
    "SDK 939 / app 2,050 are",     # current headline is SDK 961 / app 2,050 (deep bug-hunt recount)
    "+73 repo-only",               # gap vs published 866 is +95 (deep bug-hunt recount); "+73 were repo-only" stays legitimate history
    "73 newer",                    # 95 newer unpublished vs npm 866 (deep bug-hunt recount)
    "73-test gap",                 # 95-test gap vs npm 866 (deep bug-hunt recount)
    "961/961",                     # SDK is 968/968 (native-doctor water-level +3, 2026-12-15); plain 961 stays legitimate as labelled recount history
    "SDK 961 / app 2,050 are",     # current headline is SDK 968 / app 2,050 (three-task recount)
    "+95 repo-only",               # gap vs published 866 was +98 (three-task recount); "+95 were repo-only" stays legitimate history
    "95 newer",                    # 102 newer unpublished vs npm 866 (three-task recount)
    "95-test gap",                 # 102-test gap vs npm 866 (three-task recount)
    "964/964",                     # SDK is 968/968 (three-branch union water-level +7 total, 2026-12-15); plain 964 stays legitimate as labelled recount history
    "SDK 964 / app 2,050 are",     # current headline is SDK 968 / app 2,050 (union recount)
    "+98 repo-only",               # gap vs published 866 is +102 (union recount); "+98 were repo-only" stays legitimate history
    "98 newer",                    # 102 newer unpublished vs npm 866 (union recount)
    "98-test gap",                 # 102-test gap vs npm 866 (union recount)
    "968/968",                     # SDK is 973/973 (sponsor-audit CLI +5, 2026-12-15); plain 968 stays legitimate as labelled recount history
    "SDK 968 / app 2,050 are",     # current headline is SDK 973 / app 2,071 (audit/inspector recount)
    "+102 repo-only",              # gap vs published 866 is +107 (audit/inspector recount); "+102 were repo-only" stays legitimate history
    "102 newer",                   # 107 newer unpublished vs npm 866 (audit/inspector recount)
    "102-test gap",                # 107-test gap vs npm 866 (audit/inspector recount)
    "973/973",                     # SDK is 976/976 (doctor preview-parity +3, 2026-12-15); plain 973 stays legitimate as labelled recount history
    "SDK 973 / app 2,071 are",     # current headline is SDK 976 / app 2,071 (top-1 improvement recount)
    "+107 repo-only",              # gap vs published 866 is +110 (top-1 improvement recount); "+107 were repo-only" stays legitimate history
    "107 newer",                   # 110 newer unpublished vs npm 866 (top-1 improvement recount)
    "107-test gap",                # 110-test gap vs npm 866 (top-1 improvement recount)
    "2,050/2,050",                 # app is 2,071/2,071 (sponsor-inspector +21, 34 suites, 2026-12-15); plain 2,050 stays legitimate as labelled recount history
    "app count 2,050",             # current app is 2,071/2,071 (34 suites); plain 2,050 stays legitimate only as labelled recount history
    "docs now cite 2,050",         # docs cite 2,071 (sponsor-inspector recount)
    "976/976",                     # SDK is 981/981 (audit-fix S3 +5, 2026-12-15); plain 976 stays legitimate as labelled recount history
    "SDK 976 / app 2,071 are",     # current headline is SDK 981 / app 2,083 (supplied-brief recount)
    "+110 repo-only",              # gap vs published 866 was +115, closed by npm v0.1.35; "+110 were repo-only" stays legitimate history
    "110 newer",                   # gap closed by npm v0.1.35 (981/981 same suite)
    "110-test gap",                # ditto
    "2,071/2,071",                 # app is 2,083/2,083 (supplied-brief S2 +5, 34 suites, 2026-12-16); plain 2,071 stays legitimate as labelled recount history
    "app count 2,071",             # current app is 2,083/2,083 (34 suites); plain 2,071 stays legitimate only as labelled recount history
    "docs now cite 2,071",         # docs cite 2,083 (supplied-brief recount)
    "SDK 976 ·",                   # bare current-headline form slipped TEST_EVIDENCE header (2026-12-16 S3 audit); recount history uses "SDK 976" without the headline separator
    "app 2,071 ·",                 # same bare headline form; labelled recount history does not use it
    "SDK 968 ·",                   # stale bundle audit/TEST_EVIDENCE current-state pointer form
    "app 2,050 ·",                 # stale bundle audit/TEST_EVIDENCE current-state pointer form
    "2,078/2,078",                 # app is 2,083/2,083 (supplied-brief S2 +5, 34 suites, 2026-12-16); plain 2,078 stays legitimate as labelled recount history
    "app count 2,078",             # current app is 2,083/2,083 (34 suites); plain 2,078 stays legitimate only as labelled recount history
    "docs now cite 2,078",         # docs cite 2,083 (supplied-brief recount)
    "app 2,078 ·",                 # bare current-headline form; labelled recount history does not use it
    "2,083/2,083",                 # app is 1,880/1,880 (website-improve +7, 34 suites, 2026-12-16); plain 2,083 stays legitimate as labelled recount history
    "app count 2,083",             # current app is 1,880/1,880 (34 suites); plain 2,083 stays legitimate only as labelled recount history
    "docs now cite 2,083",         # docs cite 2,100 (improve2 recount)
    "app 2,083 ·",                 # bare current-headline form; labelled recount history does not use it
    "2,090/2,090",                 # app is 1,880/1,880 (improve2 palette/a11y +10, 34 suites, 2026-12-16); plain 2,090 stays legitimate as labelled recount history
    "app count 2,090",             # current app is 1,880/1,880 (34 suites); plain 2,090 stays legitimate only as labelled recount history
    "docs now cite 2,090",         # docs cite 2,100 (improve2 recount)
    "app 2,090 ·",                 # bare current-headline form; labelled recount history does not use it
    "SDK 981 / app 2,090 are",     # current headline is SDK 981 / app 1,880 (improve2 recount)
    "+115 repo-only",               # gap closed by npm v0.1.35 (981/981 same suite, 2026-12-16); "+115 were repo-only" stays legitimate history
    "+115 are repo-only",           # ditto, present-tense recount form
    "115 newer",                    # ditto, app form; no gap vs npm v0.1.35
    "115-test gap",                 # ditto
    "repo-only until next publish", # ditto; "were repo-only until the next publish" stays legitimate dated recount history
    "not in npm v0.1.31",           # audit CLI ships in npm v0.1.35
    "gaspass-sdk@0.1.31",           # npm latest is v0.1.35 (2026-12-16)
    "published latest v0.1.31",     # ditto
    "v0.1.31 is the published",     # ditto, FAQ form
    "published npm v0.1.31 suite is 866",  # published suite is 981/981 (v0.1.35); "suite was 866" stays legitimate history
    "npm v0.1.31 **866**",          # ditto, headline form
    "v0.1.31 carries 866",          # ditto, app form
    "866 tests in that",            # ditto, app release form
    "published suite 866",          # ditto; "previous v0.1.31 suite was 866" does not match
    "v0.1.31 does not",             # doctor/audit ship in v0.1.35; dated changelog history is not swept
    "does not carry `audit` yet",   # ditto
    "does not contain them yet",    # ditto
    "1,880/1,880",                 # app is 1,887/1,887 (bug-hunt +7, 34 suites, 2026-12-16); plain 1,880 stays legitimate as labelled recount history
    "app count 1,880",             # current app is 1,887/1,887 (34 suites); plain 1,880 stays legitimate only as labelled recount history
    "SDK 981/981",                 # repo SDK is 982/982 (bug-hunt execute-validation +1, 2026-12-16); published v0.1.35 suite 981/981 stays legitimate when labelled published
    "SDK **981/981**",             # ditto, headline form
    "same 981",                    # ditto
    "SDK 981 / app 1,880 are",     # current headline is SDK 982 / app 1,887 (bug-hunt recount); "were" form stays legitimate history
    "982/982",                     # SDK was 999/999 then (bug-hunt 2026-12-16 10:30, +5 regressions), now 1,030/1,030; plain 982 stays legitimate as labelled recount history
    "SDK 982",                     # ditto, headline form; dated "SDK 982 was" recount history is not in judge docs
    "1,887/1,887",                 # app is 1,907/1,907 (bug-hunt 2026-12-16 10:30, +3 checks); plain 1,887 stays legitimate as labelled recount history
    "app 1,887",                   # ditto, headline form
    "+1 repo-only",                # published 981 vs repo 991 is +18 repo-only (bug-hunt 2026-12-16 10:30)
    "986/986",                     # SDK was 999/999 then (bug-hunt 2026-12-16 10:30), now 1,030/1,030; plain 986 stays legitimate as the labelled recount step
    "1,892/1,892",                 # app is 1,907/1,907 (bug-hunt 2026-12-16 10:30); plain 1,892 stays legitimate as the labelled recount step
    "395/395",                     # detector is 403/403 (bug-hunt 2026-12-16 10:30)
    "72/72",                       # monitor is 76/76 (bug-hunt 2026-12-16 10:30)
    "991/991",                     # SDK was 999/999 then (fix-all reconcile +8, 2026-12-16), now 1,030/1,030; plain 991 stays legitimate as labelled recount history
    "+10 repo-only",               # published 981 vs repo 999 is +18 repo-only (fix-all 2026-12-16)
    "1,895/1,895",                 # app is 1,907/1,907 (fix-all +2, 2026-12-16)
    "396/396",                     # detector is 404/404 (fix-all hex-whitespace +1, 2026-12-16)
    "(396 tests)",                  # detector is 404 tests (QUICKSTART comment form, consistency round 2026-12-16)
    "+18 repo-only",               # gap closed by npm v0.1.33 publish (999 = repo then; 1,030 = repo at v0.1.35, 2026-12-16)
    "SDK 999/999",                 # repo SDK is 1,030/1,030 (bug-hunt integration 2026-12-16, published in v0.1.35); plain 999 stays legitimate as the v0.1.33/v0.1.34 published suite / labelled recount step (check 13)
    "SDK **999/999**",             # ditto, headline form
    "999/999 (53 files",           # current repo suite is 1,091/1,091 (58 files); plain 999 stays legitimate as the v0.1.33/v0.1.34 published suite / labelled recount step
    "| 999/999 |",                 # bare table-cell form (EVALUATOR_CHECKLIST SDK-suite row, A-Z S3 2026-12-16); check 13 covers the other bare forms
    "999/999 published suite",     # reversed published form (FAQ/PREFLIGHT_CLI, A-Z S3); published v0.1.35 suite is 1,030/1,030
    "+ 999/999 +",                 # counts-list form (submission README index, A-Z S3)
    "(999 repo = published)",      # unscoped equality form (sdk/README reconcile line mislabelled v0.1.35, A-Z S3); "(999 repo = published then)" stays legitimate history
    "SDK 1,050/1,050",              # repo SDK is 1,091/1,091 (A-Z fix integration, 2026-12-16); plain 1,050 stays legitimate as labelled recount history
    "SDK **1,050/1,050**",          # ditto, headline form
    "1,050/1,050 (56 files",        # ditto, file-count form; current is 1,091/1,091 (58 files)
    "1,907/1,907",                  # app is 1,931/1,931 (A-Z fix integration); plain 1,907 stays legitimate as labelled recount history
    "403/403",                      # detector is 404/404 (bug-hunt round 2); plain 403 stays legitimate as labelled recount history
    "+20 repo-only",                # gap closed by npm v0.1.36 (published 1,091 = repo); "gap was +20 then" stays legitimate history
    "+47 repo-only",                # gap closed by npm v0.1.36 (published 1,091 = repo); "gap was +47 then" stays legitimate history
    "SDK 1,077/1,077",              # repo SDK is 1,091/1,091 (A-Z fix integration, 2026-12-16); plain 1,077 stays legitimate as labelled recount history
    "SDK **1,077/1,077**",          # ditto, headline form
    "SDK 1,083/1,083",              # repo SDK is 1,091/1,091 (A-Z fix integration, 2026-12-16); plain 1,083 stays legitimate as labelled recount history
    "SDK **1,083/1,083**",          # ditto, headline form
    "1,083/1,083 (57 files",        # ditto, file-count form; current is 1,091/1,091 (58 files)
    "1,911/1,911",                  # app is 1,931/1,931 (A-Z fix integration); plain 1,911 stays legitimate as labelled recount history
    "+53 repo-only",                # gap closed by npm v0.1.36 (published 1,091 = repo); "gap was +53 then" stays legitimate history
    "+61 repo-only",                # gap closed by npm v0.1.36 publish (published 1,091/1,091 = repo, 2026-12-16); "gap was +61 then" / "+61 in v0.1.36" stay legitimate history
    "gaspass-sdk@0.1.35",           # npm latest is v0.1.36 (2026-12-16); plain v0.1.35 shipped-in history stays legitimate
    "published latest v0.1.35",     # ditto
    "v0.1.35 is the published",     # ditto, FAQ form
    "published suite 1,030",        # published v0.1.36 suite is 1,091/1,091; "suite was 1,030" stays legitimate history
    "1,030/1,030 published suite",  # reversed published form; published v0.1.36 suite is 1,091/1,091
]

# R-23 token is judge-doc only: dated bundle evidence records legitimately
# state the pre-closure status as history.
COUNT_STALE = [t for t in STALE if any(c.isdigit() for c in t) and not t.startswith("R-23")]

# Every Markdown link destination, including the outer target of a
# nested badge link [![alt](img)](target), whose "](" is not preceded
# by a fresh "[text]" — the form that hid three broken bundle links.
LINK_RE = re.compile(r'\]\(([^)\s]+)(?:\s+"[^"]*")?\)')

# Current-facing bundle mirrors and their sources (check 9). Dated
# audit/ reports and the manifest's history paragraphs are excluded:
# they are records of their era, not current claims.
MIRROR_PAIRS = [
    ("README.md", "submission-bundle/PROJECT_README.md"),
    ("EVIDENCE_PACK_INDEX.md", "submission-bundle/EVIDENCE_PACK_INDEX.md"),
    ("SUBMISSION_README.md", "submission-bundle/SUBMISSION_README.md"),
    ("docs/QUICKSTART.md", "submission-bundle/feature-ui/QUICKSTART.md"),
    ("docs/CI.md", "submission-bundle/feature-ui/CI.md"),
    ("docs/LIMITATIONS.md", "submission-bundle/feature-ui/LIMITATIONS.md"),
    ("sdk/README.md", "submission-bundle/feature-ui/SDK_README.md"),
    ("sdk/PAYMASTER_RPC.md", "submission-bundle/feature-ui/PAYMASTER_RPC.md"),
    ("sdk/PREFLIGHT_CLI.md", "submission-bundle/feature-ui/PREFLIGHT_CLI.md"),
    ("contracts/QUOTA_ENGINE_SPEC.md",
     "submission-bundle/feature-ui/QUOTA_ENGINE_SPEC.md"),
    ("SUBMISSION_CHECKLIST.md", "submission-bundle/SUBMISSION_CHECKLIST.md"),
    ("FINAL_SUBMISSION_SUMMARY.md",
     "submission-bundle/FINAL_SUBMISSION_SUMMARY.md"),
    ("SUBMISSION_PROOF.md", "submission-bundle/SUBMISSION_PROOF.md"),
    ("docs/archive/SUBMISSION_ROUTE_AND_READINESS.md",
     "submission-bundle/SUBMISSION_ROUTE_AND_READINESS.md"),
    ("docs/submission/FINAL_FORM_DRAFT.md",
     "submission-bundle/submission/FINAL_FORM_DRAFT.md"),
    ("docs/submission/FORM_TRACK1_FROZEN.md",
     "submission-bundle/submission/FORM_TRACK1_FROZEN.md"),
    ("docs/EVALUATOR_CHECKLIST.md",
     "submission-bundle/feature-ui/EVALUATOR_CHECKLIST.md"),
    ("docs/FAQ.md", "submission-bundle/feature-ui/FAQ.md"),
    ("docs/DEMO_SCRIPT.md", "submission-bundle/feature-ui/DEMO_SCRIPT.md"),
    ("docs/FAIRNESS_PARALLEL_SAFETY.md",
     "submission-bundle/feature-ui/FAIRNESS_PARALLEL_SAFETY.md"),
    ("docs/WILLPAY_PREVIEW_MATRIX.md",
     "submission-bundle/feature-ui/WILLPAY_PREVIEW_MATRIX.md"),
    ("docs/NATIVE_WILLPAY_ADAPTER.md",
     "submission-bundle/feature-ui/NATIVE_WILLPAY_ADAPTER.md"),
    ("docs/ARCHITECTURE_OVERVIEW.md",
     "submission-bundle/feature-ui/ARCHITECTURE_OVERVIEW.md"),
    ("TEST_EVIDENCE.md", "submission-bundle/audit/TEST_EVIDENCE.md"),
    ("CHANGELOG.md", "submission-bundle/audit/CHANGELOG.md"),
    ("docs/STATIC_ANALYSIS_REPORT.md",
     "submission-bundle/audit/STATIC_ANALYSIS_REPORT.md"),
    ("app/docs/DESIGN_SYSTEM.md",
     "submission-bundle/feature-ui/UI_DESIGN_SYSTEM.md"),
    # Lagging mirrors found in the 2026-12-16 bug-hunt S3 pass:
    # RECONCILE missed the cross-source-agreement wording and both
    # dashboard-guide copies missed the historical-snapshot banner,
    # because neither was a named pair.
    ("sdk/RECONCILE.md", "submission-bundle/feature-ui/RECONCILE.md"),
    ("app/DASHBOARD_GUIDE.md",
     "submission-bundle/feature-ui/DASHBOARD_GUIDE.md"),
    ("app/DASHBOARD_GUIDE.md",
     "submission-bundle/feature-ui/APP_DASHBOARD_GUIDE.md"),
    # Identical feature-ui/audit mirrors that were not named pairs
    # (2026-12-16 S3): a source-only edit lagged the bundle green.
    ("sdk/SIMULATION.md", "submission-bundle/feature-ui/SIMULATION.md"),
    ("sdk/EXPLAINABILITY.md",
     "submission-bundle/feature-ui/EXPLAINABILITY.md"),
    ("sdk/INTEGRATION_GUIDE.md",
     "submission-bundle/feature-ui/INTEGRATION_GUIDE.md"),
    ("docs/HOSTED_DEMO_PLAN.md",
     "submission-bundle/feature-ui/HOSTED_DEMO_PLAN.md"),
    ("docs/R23_STREAMS_HARDENING.md",
     "submission-bundle/feature-ui/R23_STREAMS_HARDENING.md"),
    ("contracts/AUTHORIZATION_SPEC.md",
     "submission-bundle/feature-ui/AUTHORIZATION_SPEC.md"),
    ("docs/ROUND4_CONTRACTS_SECURITY.md",
     "submission-bundle/audit/ROUND4_CONTRACTS_SECURITY.md"),
]

# "**N** <up to 60 non-paren chars> (a + b + ...)" — integers only,
# at least two addends. Decimals/versions do not match (the dot is
# not a digit or a plus), so only plain count breakdowns are checked.
ARITHMETIC_RE = re.compile(
    r"\*\*(\d{1,6})\*\*[^()\n]{0,60}\((\d{1,6}(?:\s*\+\s*\d{1,6})+)\)"
)

# "**N** ... (a + b + c on YYYY-MM-DD)" — the trailing date evaded
# ARITHMETIC_RE (docs/LIMITATIONS.md carried "**21 sponsored txs**
# (2 + 6 + 5 on 2026-12-15)", 2 + 6 + 5 = 13, gate PASS). Labelled
# breakdowns ("2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16") do
# not match: their addends are not plain, so no false positive.
ARITHMETIC_DATED_RE = re.compile(
    r"\*\*(\d{1,6})[^*\n]{0,40}\*\*[^()\n]{0,60}"
    r"\((\d{1,6}(?:\s*\+\s*\d{1,6})+)\s+on\s+\d{4}-\d{2}-\d{2}\)"
)

# "(N <words>, a + b + ...)" — the non-bold parenthesised form that
# evaded the bold-only check in docs/EVIDENCE_MAP.md ("(8 live native
# sponsored transactions, 2 + 6 + 5; ...)" while 2 + 6 + 5 = 13).
ARITHMETIC_PAREN_RE = re.compile(
    r"\((\d{1,6})\s+[^()\n,]{0,60},\s*(\d{1,6}(?:\s*\+\s*\d{1,6})+)"
)


def read(rel):
    with open(os.path.join(ROOT, rel), errors="ignore") as fh:
        return fh.read()


def bundle_md():
    out = []
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "submission-bundle")):
        for name in files:
            if name.endswith(".md"):
                out.append(os.path.relpath(os.path.join(dirpath, name), ROOT))
    return sorted(out)


def _heading_anchors(rel):
    """GitHub-style heading slugs (+ explicit id/name anchors) of a
    Markdown file. Fenced code blocks are not headings."""
    anchors, seen, in_fence = set(), {}, False
    for line in read(rel).splitlines():
        if line.strip().startswith(("```", "~~~")):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = re.match(r"#{1,6}\s+(.*)", line)
        if m:
            slug = m.group(1).rstrip("#").strip().lower()
            slug = re.sub(r"<[^>]+>", "", slug)
            slug = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", slug)
            slug = re.sub(r"[`*~]", "", slug)
            slug = re.sub(r"[^\w\- ]", "", slug, flags=re.UNICODE)
            slug = slug.replace(" ", "-")
            n = seen.get(slug, 0)
            seen[slug] = n + 1
            anchors.add(slug if n == 0 else f"{slug}-{n}")
        anchors.update(re.findall(r'(?:id|name)="([^"]+)"', line))
    return anchors


def main():
    failures = []

    anchor_cache = {}
    for rel in JUDGE_DOCS + bundle_md():
        if not os.path.exists(os.path.join(ROOT, rel)):
            failures.append(f"missing judge doc: {rel}")
            continue
        for m in LINK_RE.finditer(read(rel)):
            url = m.group(1).strip("<>")
            if url.startswith(("http://", "https://", "mailto:", "data:")):
                continue
            # Anchor verification (audit-fix S3): `#…` links were
            # skipped wholesale, so a link to a renamed/removed
            # heading passed while landing the judge nowhere.
            path, _, anchor = url.partition("#")
            path = urllib.parse.unquote(path)
            target = rel if not path else os.path.normpath(
                os.path.join(os.path.dirname(rel), path))
            if not os.path.exists(os.path.join(ROOT, target)):
                failures.append(f"broken link: {rel} -> {url}")
                continue
            if anchor and target.endswith(".md"):
                if target not in anchor_cache:
                    anchor_cache[target] = _heading_anchors(target)
                if urllib.parse.unquote(anchor).lower() not in anchor_cache[target]:
                    failures.append(f"broken anchor: {rel} -> {url}")

    # Reference-style links ([text][label] + [label]: dest) were
    # invisible to LINK_RE, so a broken or undefined reference passed
    # while GitHub rendered it as literal bracket text. Fenced and
    # inline code are stripped first so examples are not judged.
    for rel in JUDGE_DOCS + bundle_md():
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = re.sub(r"```.*?```|~~~.*?~~~", "", read(rel), flags=re.S)
        text = re.sub(r"`[^`\n]*`", "", text)
        definitions = {}
        for m in re.finditer(r"^\[([^\]]+)\]:\s*(\S+)", text, re.M):
            label = " ".join(m.group(1).lower().split())
            if not label.startswith("^"):
                definitions[label] = m.group(2).strip("<>")
        for label, url in definitions.items():
            if url.startswith(("http://", "https://", "mailto:", "data:")):
                continue
            path, _, anchor = url.partition("#")
            target = rel if not path else os.path.normpath(
                os.path.join(os.path.dirname(rel), urllib.parse.unquote(path)))
            if not os.path.exists(os.path.join(ROOT, target)):
                failures.append(
                    f"broken reference link: {rel} -> [{label}]: {url}")
            elif anchor and target.endswith(".md"):
                if target not in anchor_cache:
                    anchor_cache[target] = _heading_anchors(target)
                if urllib.parse.unquote(anchor).lower() not in anchor_cache[target]:
                    failures.append(
                        f"broken reference anchor: {rel} -> [{label}]: {url}")
        for m in re.finditer(r"!?\[([^\]]+)\]\[([^\]]*)\]", text):
            label = " ".join((m.group(2) or m.group(1)).lower().split())
            if label not in definitions:
                failures.append(
                    f"undefined reference link: {rel} -> [{label}]")

    # Bundle mirrors are current-facing too, except the manifest's
    # dated history paragraphs and audit/ (dated reports/changelog).
    bundle_current = [
        rel for rel in bundle_md()
        if not rel.startswith("submission-bundle/audit/")
        and rel != "submission-bundle/MANIFEST.md"
    ]
    # Current-claim sweeps exclude bundle evidence/: those copies
    # are dated records of their era (a Dec-15 RESULT stating the
    # then-13 total is history, not a current claim), byte-identical
    # to the repo evidence tree and enforced as such by check 14(c).
    # Arithmetic checks below still cover them.
    bundle_current_claims = [
        rel for rel in bundle_current
        if not rel.startswith("submission-bundle/evidence/")
    ]
    # Whitespace-normalized search: a stale phrase split across a
    # line break ("detector/D2\nunavailable live") must still trip.
    def normalized(rel):
        return re.sub(r"\s+", " ", read(rel))

    for rel in JUDGE_DOCS:
        text = normalized(rel)
        for token in STALE:
            if token in text:
                failures.append(f"stale claim in {rel}: {token!r}")
    # Dated feature-ui guides/reports in the bundle legitimately
    # describe their era's detector wiring, so bundle mirrors are
    # checked for stale counts only. Bundle evidence/ copies are
    # dated records of their era, like audit/ — and their repo
    # sources under evidence/ are not swept either. Sweeping only
    # the copy forced the bundle RESULT.md files to diverge from
    # their sources (reworded quotes, a drifted block number) to
    # dodge stale tokens the source legitimately carries as
    # superseded history (audit-fix S3); byte-identical evidence
    # copies matter more. Arithmetic/recount checks below still
    # cover bundle evidence.
    for rel in bundle_current:
        if rel.startswith("submission-bundle/evidence/"):
            continue
        text = normalized(rel)
        for token in COUNT_STALE:
            if token in text:
                failures.append(f"stale claim in {rel}: {token!r}")

    # Superseded decline claim (check 11): unscoped preview-only
    # decline forms are stale since the 2026-12-16 decline
    # broadcasts (8/8 landed, Decisions 9/6/8/3/2/1/4/7). Scoped
    # historical forms ("... preview-only in that Dec-15 ...")
    # and all 8 decisions broadcast stay legitimate.
    DECLINE_STALE_RES = [
        r"declines preview-only(?!\s+in that)",
        r"declines were preview-only(?!\s+in that)",
        r"decline cases preview-only(?!\s+in that)",
        r"decline paths are preview-only",
        r"preview-only declines",
        r"no decline transaction was broadcast",
        r"decline cases were read-only previews, not broadcast",
    ]
    for rel in JUDGE_DOCS + bundle_current_claims:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = normalized(rel)
        for pat in DECLINE_STALE_RES:
            if re.search(pat, text, re.I):
                failures.append(
                    f"superseded decline claim in {rel}: /{pat}/ "
                    f"(8 decline broadcasts landed 2026-12-16, "
                    f"Decisions 9/6/8/3/2/1/4/7; scope historical forms "
                    f"to their Dec-15 sequence)"
                )

    # Arithmetic check (wording-independent). Scoped like the stale
    # sweep: judge docs + current bundle mirrors. The manifest's
    # dated history paragraphs and audit/ reports are excluded via
    # bundle_current, so a labelled historical breakdown is not
    # re-judged; a current claim must add up whatever words it uses.
    for rel in JUDGE_DOCS + bundle_current:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = read(rel)
        for m in list(ARITHMETIC_RE.finditer(text)) + list(
            ARITHMETIC_DATED_RE.finditer(text)
        ) + list(
            ARITHMETIC_PAREN_RE.finditer(text)
        ):
            claimed = int(m.group(1))
            parts = [int(part) for part in m.group(2).split("+")]
            if claimed != sum(parts):
                line = text[: m.start()].count("\n") + 1
                failures.append(
                    f"arithmetic mismatch in {rel}:{line}: "
                    f"**{claimed}** != {' + '.join(map(str, parts))} "
                    f"= {sum(parts)} ({m.group(0)!r})"
                )

    # Recount-chain + garble check (check 8). 884 + 27 = 911 is the
    # dated doctor/verify step; in the recount chain to the
    # current 1,091 headline (via the 981 / 999 / 1,030 / 1,077 / 1,083
    # steps; full chain sum gated in check-counts-manifest.mjs) the
    # chain must continue "+ 8" (A-Z S1 regressions), "+ 20"
    # (bug-hunt S1 regressions), "+ 22" (deep bug-hunt regressions),
    # "+ 7" (native-doctor water-level warn + supplied-level tests),
    # "+ 5" (sponsor-audit CLI tests), "+ 3" (doctor
    # preview-parity tests) and a further "+ 5" (audit-fix S3
    # gate/script regressions, after the "+ 3" step).
    # Either context is legitimate, neither is not.
    for rel in JUDGE_DOCS + bundle_current:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = re.sub(r"\s+", " ", read(rel))
        for m in re.finditer(r"884\s*\+\s*27\b", text):
            before = text[max(0, m.start() - 90):m.start()]
            after = text[m.end():m.end() + 760]
            historical_968 = bool(
                re.search(r"=\s*968\b", after[:160])
                and "were the then-current" in after[:360]
            )
            historical_976 = bool(
                re.search(r"=\s*976\b", after[:240])
                and "were the then-current" in after[:480]
            )
            step3 = re.search(r"\+\s*3\b", after)
            if "911" not in before and not historical_968 \
                    and not historical_976 and not (
                re.search(r"\+\s*8\b", after)
                and re.search(r"\+\s*20\b", after)
                and re.search(r"\+\s*22\b", after)
                and re.search(r"\+\s*7\b", after)
                and re.search(r"\+\s*5\b", after)
                and step3
                and re.search(r"\+\s*5\b", after[step3.end():])
            ):
                failures.append(
                    f"recount arithmetic in {rel}: '884 + 27' (= 911) "
                    f"with neither the dated 911 step before it nor "
                    f"the '+ 8', '+ 20', '+ 22', '+ 7', '+ 5', '+ 3' and further '+ 5' steps after it, in the recount chain to the 1,091 headline: "
                    f"{text[max(0, m.start() - 60):m.end() + 60]!r}"
                )
        for m in re.finditer(r"\b(?:zero|one|two)\.\d{3,}\b", text):
            failures.append(
                f"garbled number in {rel}: {m.group(0)!r} "
                f"(word-number fused to a decimal; a stale-phrase "
                f"rewrite ate the leading digit)"
            )

    # Mirror-sync check (check 9): link destinations may be rewritten
    # for the bundle location; the words may not lag the source.
    def mirror_normalized(rel):
        text = LINK_RE.sub("](LINK)", read(rel))
        text = text.replace(
            "docs/archive/SUBMISSION_ROUTE_AND_READINESS.md",
            "SUBMISSION_ROUTE_AND_READINESS.md",
        )
        # Code-span repo paths in a feature-ui mirror sit one level
        # deeper than in sdk/ (`../../contracts/` vs `../contracts/`).
        text = text.replace("`../../", "`../")
        return text

    for source, mirror in MIRROR_PAIRS:
        if not os.path.exists(os.path.join(ROOT, mirror)):
            failures.append(f"missing bundle mirror: {mirror}")
        elif mirror_normalized(source) != mirror_normalized(mirror):
            failures.append(
                f"bundle mirror out of sync: {mirror} != {source} "
                f"(link destinations normalised; re-sync the mirror "
                f"text from its source)"
            )

    # Shipped SDK guides are not judge docs, so the STALE sweep above
    # never saw them — that is how eight imports from the unpublished
    # `@pharos-gaspass/sdk` shipped in the npm tarball (A-Z S1). Check
    # every Markdown file the tarball ships, its feature-ui mirror
    # where one exists, the architecture overview pair, and the SDK
    # entry-point header. Historical phase/audit records that name
    # the wrong package as history stay untouched and unchecked.
    sdk_pkg = json.loads(read("sdk/package.json"))
    shipped_guides = [
        f"sdk/{name}" for name in sdk_pkg.get("files", []) if name.endswith(".md")
    ]
    package_name_docs = shipped_guides + [
        f"submission-bundle/feature-ui/{os.path.basename(rel)}"
        for rel in shipped_guides
        if os.path.exists(
            os.path.join(
                ROOT, "submission-bundle/feature-ui", os.path.basename(rel)
            )
        )
    ] + [
        "docs/ARCHITECTURE_OVERVIEW.md",
        "submission-bundle/feature-ui/ARCHITECTURE_OVERVIEW.md",
        # sdk/README.md's bundle mirror carries a different basename.
        "submission-bundle/feature-ui/SDK_README.md",
        "sdk/src/index.ts",
    ]
    for rel in package_name_docs:
        if "@pharos-gaspass/sdk" in read(rel):
            failures.append(
                f"unpublished package name in {rel}: "
                f"'@pharos-gaspass/sdk' (published name is "
                f"'{sdk_pkg.get('name')}')"
            )

    # Deep docs sweep (check 10, 2026-12-15).
    import hashlib

    # Lock percentages derive from the manifest/deployment records,
    # never from a hard-coded fee: spent = funding - locked.
    counts_manifest = json.loads(read("scripts/counts-manifest.json"))
    native_deployment = json.loads(read("deployments/native-sponsor.json"))
    funding_wei = int(native_deployment["fundingLockedWei"])
    locked_wei = int(counts_manifest["lockedWei"])
    spent_pct = (funding_wei - locked_wei) / funding_wei * 100
    remaining_pct = locked_wei / funding_wei * 100
    pct_seen = {"spent": 0, "remaining": 0}
    for rel in JUDGE_DOCS + bundle_current:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = normalized(rel)
        claims_pct = []
        for m in re.finditer(r"(\d+\.\d+)% of the lock", text):
            kind = "spent" if float(m.group(1)) < 50 else "remaining"
            claims_pct.append((kind, m.group(1)))
        for m in re.finditer(r"(\d+\.\d+)% returnable", text):
            claims_pct.append(("remaining", m.group(1)))
        for m in re.finditer(r"\((\d+\.\d+)%, wei-exact\)", text):
            claims_pct.append(("remaining", m.group(1)))
        for kind, claimed in claims_pct:
            pct_seen[kind] += 1
            claimed_pct = float(claimed)
            decimals = len(claimed.split(".")[1])
            expected_pct = spent_pct if kind == "spent" else remaining_pct
            if abs(claimed_pct - expected_pct) > 0.5 * 10 ** -decimals + 1e-12:
                failures.append(
                    f"lock {kind} percentage in {rel}: {claimed_pct}% != "
                    f"manifest/deployment-derived {expected_pct:.6f}% "
                    f"(funding {funding_wei} wei, locked {locked_wei} wei)"
                )
    if pct_seen["spent"] == 0 or pct_seen["remaining"] == 0:
        failures.append(
            f"lock percentage claims missing (spent {pct_seen['spent']}, "
            f"remaining {pct_seen['remaining']}); deleting every "
            f"percentage must not evade the derived check"
        )
    for rel in JUDGE_DOCS + bundle_current:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = normalized(rel)
        for m in re.finditer(r"\((50|51|52|53|54|55|56|57) files\b", text):
            before = text[max(0, m.start() - 200):m.start()]
            counts = re.findall(r"\b(1,091|1091|1,083|1,077|1,050|1,030|1030|999|991|986|982|981|976|973|968|964|961|939|919|911|884)\b", before)
            if counts and (
                counts[-1] in ("1,091", "1091")
                or (counts[-1] in ("1,030", "1030") and m.group(1) != "55")
                or (m.group(1) in ("50", "51", "52", "54")
                    and counts[-1] in ("999", "991", "986", "982", "981"))
                or (m.group(1) in ("50", "51")
                    and counts[-1] in ("976", "973", "968", "964", "961"))
                or (m.group(1) == "50" and counts[-1] == "939")
            ):
                failures.append(
                    f"SDK file count in {rel}: current {counts[-1]} suite "
                    f"paired with {m.group(1)} files (1,091 suite is 58 files; 1,030 suite is 55 files; 999/991/981 suite is 53 "
                    f"files; 52 was the 976 era, 51 the 939 era, 50 the 911/919 era): "
                    f"{text[max(0, m.start() - 60):m.end() + 20]!r}"
                )

    # README: exactly one H1 outside code fences (duplicate title
    # from the summary + full-record duplication).
    in_fence = False
    h1 = []
    for line in read("README.md").splitlines():
        if line.startswith("```"):
            in_fence = not in_fence
        elif not in_fence and line.startswith("# "):
            h1.append(line)
    if len(h1) != 1:
        failures.append(
            f"README.md: {len(h1)} H1 titles outside code fences "
            f"(exactly one expected): {h1!r}"
        )

    # Route doc must not present pre-CI / pre-video state as current.
    for rel in (
        "docs/archive/SUBMISSION_ROUTE_AND_READINESS.md",
        "submission-bundle/SUBMISSION_ROUTE_AND_READINESS.md",
    ):
        text = normalized(rel)
        for phrase in (
            "No video exists in tree",
            "Session 6. No CI.",
            "owner account needed",
        ):
            if phrase in text:
                failures.append(
                    f"stale route-doc claim in {rel}: {phrase!r} "
                    f"(demo v15 + 7-job CI + hosted dashboard exist)"
                )

    # SDK README must state the current 21-tx native proof.
    for rel in ("sdk/README.md", "submission-bundle/feature-ui/SDK_README.md"):
        if "21 sponsored" not in normalized(rel):
            failures.append(
                f"{rel}: 21 sponsored native transactions not stated "
                f"(only the Dec-13 pair would be stale)"
            )

    # Send-ready bundle: paste source present + identical, manifest
    # rows match disk, cited bundle count matches the tree.
    bundle_root = os.path.join(ROOT, "submission-bundle")
    bundle_files = sorted(
        os.path.relpath(os.path.join(dirpath, name), bundle_root)
        for dirpath, _dirs, files in os.walk(bundle_root)
        for name in files
    )
    paste_rel = "submission-bundle/submission/FORM_TRACK1_FROZEN.md"
    if not os.path.exists(os.path.join(ROOT, paste_rel)):
        failures.append(
            "send-ready bundle missing form paste source: " + paste_rel
        )
    elif read(paste_rel) != read("docs/submission/FORM_TRACK1_FROZEN.md"):
        failures.append(
            "bundle paste source differs from "
            "docs/submission/FORM_TRACK1_FROZEN.md"
        )
    manifest = read("submission-bundle/MANIFEST.md")
    rows = re.findall(
        r"^\| `([^`]+)` \| ([\d,]+) \| `([0-9a-f]{16})` \|",
        manifest,
        re.M,
    )
    row_files = [r[0] for r in rows]
    expected_rows = [f for f in bundle_files if f != "MANIFEST.md"]
    if sorted(row_files) != expected_rows:
        failures.append(
            "MANIFEST rows != bundle files on disk "
            f"(rows {len(row_files)}, files {len(expected_rows)}; "
            f"missing {sorted(set(expected_rows) - set(row_files))}, "
            f"extra {sorted(set(row_files) - set(expected_rows))})"
        )
    for rel, size, sha16 in rows:
        path = os.path.join(bundle_root, rel)
        if not os.path.exists(path):
            continue
        with open(path, "rb") as fh:
            data = fh.read()
        if len(data) != int(size.replace(",", "")) or \
                hashlib.sha256(data).hexdigest()[:16] != sha16:
            failures.append(
                f"MANIFEST row stale for {rel}: size/hash on disk "
                f"differ (regenerate MANIFEST.md)"
            )
    if f"Bundle: {len(bundle_files)} files" not in normalized(
        "submission-bundle/README.md"
    ):
        failures.append(
            f"submission-bundle/README.md: cited bundle count != "
            f"{len(bundle_files)} files on disk"
        )


    # Round-3 consistency (check 12). Judge docs + current bundle
    # mirrors + the app static shell (meta/noscript text is what a
    # crawler or no-JS judge reads first).
    ROUND3_STALE_RES = [
        r"2026-12-18 decline",
        r"[Ss]ix decline broadcasts landed",
        r"sponsored count stays \*?\*?13\b",
        r"Decisions 4/7 (?:remain|still) preview-only",
        r"4/7 remain preview-only",
        r"13 native sponsored",
        r"AI[- ]screen",
        r"AI Intelligence Suite(?! removal)",
        r"risk-signals 59",
        r"detector 395/395, intelligence 59/59, monitor 72/72",
        r"intelligence 59/59, monitor 72/72",
        r"M \+ F (?:sequences )?to 21 sponsored",
        r"M/F extensions to 21",
        r"extended 2026-12-15 \(M \+ F\) to 21",
    ]
    # Unscoped "13 sponsored" as a current total (bundle README
    # carried it beside "all 21"); scoped historical forms are
    # always "to 13 sponsored" (Dec-15 M/F extension), so only the
    # unscoped form fails. Judge docs + bundle only: app/index.html
    # is the website surface, gated by its own suite.
    for rel in JUDGE_DOCS + bundle_current_claims:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        if re.search(r"(?<!to )13 sponsored", normalized(rel)):
            failures.append(
                f"unscoped 13 sponsored in {rel}: current total is 21 "
                f"(2 + 6 M + 5 F + 8 round-3); scope Dec-15 history "
                f"as 'to 13 sponsored'"
            )
    for rel in JUDGE_DOCS + bundle_current_claims + ["app/index.html"]:
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = normalized(rel)
        for pat in ROUND3_STALE_RES:
            # re.I (bug-hunt 2026-12-16 10:30): a lowercase
            # "ai intelligence suite" current claim must fail too;
            # the "(?! removal)" lookahead keeps removal history.
            if re.search(pat, text, re.I):
                failures.append(
                    f"round-3 consistency in {rel}: /{pat}/ "
                    f"(21 sponsored = 2 + 6 M + 5 F + 8 round-3 "
                    f"2026-12-16; 8 declines all decisions; AI "
                    f"Intelligence Suite removed)"
                )
        # 21-sponsored breakdown naming 2/6/5 must also name round-3
        # within the same parenthetical/window.
        for m in re.finditer(r"21 sponsored", text):
            window = text[m.start():m.start() + 260]
            # The breakdown segment is the first parenthetical after
            # the claim; it must name the 8 round-3 txs (an "8" or
            # "round-3") alongside 2/6/5, labelled or not — the
            # unlabelled "(2 + 6 + 5 on 2026-12-15)" form evaded the
            # old "6 M ... 5 F" literal pattern.
            segment = window.split(")", 1)[0]
            if re.search(r"\b2\b[^)]{0,80}\b6\b[^)]{0,60}\b5\b", segment) \
                    and not re.search(r"\b8\b|round-3|round 3", segment):
                failures.append(
                    f"round-3 breakdown in {rel}: '21 sponsored' "
                    f"breakdown omits the 8 round-3 txs: "
                    f"{window[:160]!r}"
                )
        # Fee triple without the round-3 component cannot be the
        # 0.002149196 cumulative.
        for m in re.finditer(
            r"0\.000227419[^)]{0,120}0\.000606092[^)]{0,120}"
            r"0\.000499741(\s*\))",
            text,
        ):
            failures.append(
                f"round-3 fee arithmetic in {rel}: fee components "
                f"omit 0.000815944 round-3, so they sum to "
                f"0.001333252 not 0.002149196: "
                f"{text[max(0, m.start() - 40):m.end() + 20]!r}"
            )
    # Bundle evidence/deployment copies are byte-identical mirrors.
    for source, mirror in (
        ("evidence/claims.json", "submission-bundle/evidence/claims.json"),
        ("deployments/native-sponsor.json",
         "submission-bundle/deployment/native-sponsor.json"),
    ):
        if read(source) != read(mirror):
            failures.append(
                f"bundle mirror out of sync: {mirror} != {source} "
                f"(byte-identical copy required)"
            )

    claims = json.loads(read("evidence/claims.json"))
    n_claims = len(claims.get("claims", claims))
    m = re.search(r"verify-claims\.mjs[^\n]*?(\d+) claims", read("README.md"))
    if not m or int(m.group(1)) != n_claims:
        failures.append(
            f"README verify-claims count != evidence/claims.json ({n_claims})"
        )

    # claims.json header note must cite the same published npm
    # version as the npm claim pin (a v0.1.27 note slipped through
    # when the pin moved to v0.1.28).
    npm_claim = next(
        (c for c in claims.get("claims", []) if c.get("id") == "npm-gaspass-sdk"),
        None,
    )
    published = (npm_claim or {}).get("package", {}).get("publishedVersion")
    if not published or f"v{published} published claim" not in claims.get("note", ""):
        failures.append(
            "evidence/claims.json note does not cite the pinned "
            f"published npm version ({published})"
        )

    if "detector/monitor/tests       # 76 tests" not in read("docs/QUICKSTART.md"):
        failures.append("QUICKSTART monitor count is not 76 tests")

    # Superseded SDK suite count (check 13). Current-facing set:
    # judge docs + current bundle mirrors (evidence/ excluded as
    # dated records) + shipped SDK guides (CHANGELOG.md is the
    # history record) + the social-preview prep note, which states
    # the card's counts as current. A "999/999" survives only with
    # a history label in its immediate context: the v0.1.33/v0.1.34
    # version just before it, or "then"/recount/history just after.
    if counts_manifest.get("sdkTests") != 999:
        current_facing = list(dict.fromkeys(
            JUDGE_DOCS
            + [rel for rel in bundle_current
               if not rel.startswith("submission-bundle/evidence/")]
            + [rel for rel in shipped_guides
               if not rel.endswith("CHANGELOG.md")]
            + ["docs/SOCIAL_PREVIEW.md"]
        ))
        for rel in current_facing:
            if not os.path.exists(os.path.join(ROOT, rel)):
                continue
            text = normalized(rel)
            for m in re.finditer(r"999/999", text):
                before = text[max(0, m.start() - 40):m.start()]
                after = text[m.end():m.end() + 80]
                if re.search(r"v?0\.1\.3[34]\b", before) or re.search(
                    r"\bthen\b|recount|history|superseded", after, re.I
                ):
                    continue
                failures.append(
                    f"superseded SDK suite count in {rel}: '999/999' "
                    f"without a history label (repo suite is "
                    f"{counts_manifest.get('sdkTests', 0):,}/"
                    f"{counts_manifest.get('sdkTests', 0):,}, published "
                    f"npm v{counts_manifest.get('npmVersion')} suite "
                    f"{counts_manifest.get('publishedSdkTests', 0):,}/"
                    f"{counts_manifest.get('publishedSdkTests', 0):,}; label "
                    f"v0.1.33/v0.1.34 history as such): "
                    f"{text[max(0, m.start() - 60):m.end() + 60]!r}"
                )

    # Bug-hunt round 2 (check 14): meaning-level stale claims that
    # literal-token bans missed.
    # (a) A rhetorical heading answering its own count question
    # ("only 2 transactions? No — it is 13") must state the current
    # native sponsored total from counts-manifest, not a superseded
    # extension total; the body being correct does not excuse the
    # heading a judge reads first.
    native_total = counts_manifest.get("nativeSponsored")
    for rel in dict.fromkeys(JUDGE_DOCS + bundle_current_claims):
        if not os.path.exists(os.path.join(ROOT, rel)):
            continue
        text = normalized(rel)
        for m in re.finditer(
            r"only \d+ transactions\?\s*No\s*[—-]\s*it is (\d+)", text
        ):
            if int(m.group(1)) != native_total:
                failures.append(
                    f"stale native-proof heading in {rel}: heading "
                    f"says 'it is {m.group(1)}' but counts-manifest "
                    f"nativeSponsored is {native_total}"
                )
        # (b) The current SDK headline must pair with the current
        # test-file count (1,050/1,050 shipped beside "(55 files"
        # after the 56th file landed).
        sdk_headline = f"{counts_manifest.get('sdkTests', 0):,}"
        for m in re.finditer(
            re.escape(sdk_headline) + r"/" + re.escape(sdk_headline)
            + r"\*{0,2}\s*\((\d+) files",
            text,
        ):
            if int(m.group(1)) != counts_manifest.get("sdkTestFiles"):
                failures.append(
                    f"stale SDK file count in {rel}: headline "
                    f"{sdk_headline}/{sdk_headline} paired with "
                    f"({m.group(1)} files but counts-manifest "
                    f"sdkTestFiles is "
                    f"{counts_manifest.get('sdkTestFiles')}"
                )
    # (c) A bundle that calls itself send-ready must contain the
    # native-proof evidence it cites: the Dec-15 M/F extended, the
    # Dec-16 decline and the round-3 dirs, byte-identical to the
    # repo evidence tree (they were repo-only while the checklist
    # called the bundle send-ready).
    for ev_dir in (
        "native-proof-extended",
        "native-proof-extended-f",
        "native-decline-broadcasts",
        "native-round3",
    ):
        src_dir = os.path.join(ROOT, "evidence", ev_dir)
        for name in sorted(os.listdir(src_dir)) if os.path.isdir(
            src_dir
        ) else []:
            src = os.path.join(src_dir, name)
            mirror = os.path.join(
                ROOT, "submission-bundle", "evidence", ev_dir, name
            )
            if not os.path.isfile(src):
                continue
            if not os.path.isfile(mirror) or open(src, "rb").read() != open(
                mirror, "rb"
            ).read():
                failures.append(
                    f"bundle evidence incomplete: submission-bundle/"
                    f"evidence/{ev_dir}/{name} missing or differs "
                    f"from evidence/{ev_dir}/{name} (send-ready "
                    f"bundle must carry the cited proof)"
                )
    # (d) The form paste block must disclose the repo-vs-published
    # SDK suite gap beside the repo count it pastes.
    gap = counts_manifest.get("sdkTests", 0) - counts_manifest.get(
        "publishedSdkTests", 0
    )
    if gap:
        published_fmt = f"{counts_manifest['publishedSdkTests']:,}"
        for rel in (
            "docs/submission/FORM_TRACK1_FROZEN.md",
            "docs/submission/FINAL_FORM_DRAFT.md",
        ):
            text = read(rel)
            if published_fmt not in text or f"+{gap} repo-only" not in text:
                failures.append(
                    f"form paste gap disclosure missing in {rel}: "
                    f"paste counts must state published suite "
                    f"{published_fmt} and +{gap} repo-only beside "
                    f"the repo SDK count"
                )

    # Check 15 (2026-12-16 S3): generic bundle byte-mirrors.
    # MANIFEST rows bind bundle files to themselves, not to their
    # sources, so a source-only edit left the bundle copy lagging
    # with every gate green except for the few named pairs.
    for dirpath, _dirs, files in os.walk(bundle_root):
        for name in sorted(files):
            mirror = os.path.relpath(os.path.join(dirpath, name), ROOT)
            rel_bundle = os.path.relpath(mirror, "submission-bundle")
            if rel_bundle.startswith("evidence/"):
                source = rel_bundle
            elif rel_bundle.startswith("deployment/") and name.endswith(".json"):
                source = os.path.join("deployments", name)
            elif rel_bundle.startswith("submission/"):
                source = os.path.join("docs/submission", name)
            else:
                continue
            if not os.path.exists(os.path.join(ROOT, source)):
                failures.append(
                    f"bundle copy without source: {mirror} "
                    f"(expected source {source})"
                )
            elif open(os.path.join(ROOT, source), "rb").read() != open(
                os.path.join(ROOT, mirror), "rb"
            ).read():
                failures.append(
                    f"bundle mirror out of sync: {mirror} != {source} "
                    f"(byte-identical copy required; re-sync the "
                    f"bundle copy from its source)"
                )
    # sdk/CHANGELOG.md Unreleased is current state, not history:
    # it must carry the manifest repo headline. Older Unreleased
    # steps stay legitimate only labelled "then".
    changelog = read("sdk/CHANGELOG.md")
    if "## Unreleased" in changelog:
        unreleased = changelog.split("## Unreleased", 1)[-1].split("\n## ", 1)[0]
    else:
        # Just published: no Unreleased section; the top published
        # section is the current state and must carry the counts.
        unreleased = changelog.split("\n## ", 1)[-1].split("\n## ", 1)[0]
    unreleased_norm = re.sub(r"\s+", " ", unreleased)
    sdk_headline = f"{counts_manifest.get('sdkTests', 0):,}"
    published_headline = f"{counts_manifest.get('publishedSdkTests', 0):,}"
    gap_now = counts_manifest.get("sdkTests", 0) - counts_manifest.get(
        "publishedSdkTests", 0
    )
    needles = [
        (f"{sdk_headline}/{sdk_headline}", "repo suite"),
        (f"({counts_manifest.get('sdkTestFiles')} files", "SDK file count"),
        (f"{published_headline}/{published_headline}", "published suite"),
    ]
    if gap_now:
        needles.append((f"+{gap_now} repo-only", "repo-only gap"))
    for needle, what in needles:
        if needle not in unreleased_norm:
            failures.append(
                f"sdk/CHANGELOG.md top section: {what} {needle!r} not "
                f"stated (counts-manifest is the source of truth; "
                f"the Unreleased section is current state, not "
                f"history)"
            )
    for m in re.finditer(r"\+(\d+) repo-only(?! then)", unreleased_norm):
        if int(m.group(1)) != gap_now:
            failures.append(
                f"sdk/CHANGELOG.md top section: stale gap "
                f"'+{m.group(1)} repo-only' (current gap is "
                f"+{gap_now}; label superseded steps 'then')"
            )
    # CI exact-count comment must match the manifest it enforces.
    ci_text = read(".github/workflows/ci.yml")
    m = re.search(r"exactly \((\d+) / (\d+), OK, 0 skipped\)", ci_text)
    if not m or (int(m.group(1)), int(m.group(2))) != (
        counts_manifest.get("detectorTests"),
        counts_manifest.get("monitorTests"),
    ):
        failures.append(
            ".github/workflows/ci.yml: detector/monitor exact-count "
            f"comment {m.groups() if m else None} != counts-manifest "
            f"({counts_manifest.get('detectorTests')} / "
            f"{counts_manifest.get('monitorTests')})"
        )

    if failures:
        print("doc-claims gate: FAIL")
        for f in failures:
            print(f"  - {f}")
        return 1
    print(
        f"doc-claims gate: PASS ({len(JUDGE_DOCS)} judge docs + "
        f"{len(bundle_md())} bundle docs, links resolve, no stale counts)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
