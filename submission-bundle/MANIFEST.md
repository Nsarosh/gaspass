# GasPass Submission Bundle — Manifest

Round 8 integration + npm 0.1.5 (2026-12-12): merged S1 contracts hardening (defender foreign-policy guard, allowlist scope validation, timelock/multisig readiness; Foundry 1,891/0/0, 119 suites; not deployed), S2 SDK EIP-5792 wallet_sendCalls + ERC-7677 paymaster RPC server example + templates (SDK 517/517, 31 files; 322 exports), S3 app judge narrative/architecture diagram/FAQ search/screenshots (app 1,099/1,099, 20 suites); integration regenerated registry/defender ABIs; `gaspass-sdk` v0.1.5 published on npm (latest, owner-approved, registry-verified, clean-install + npx preflight Decision 0). Exact counts: Foundry 1,891/0/0 (119 suites), SDK 517/517, app 1,099/1,099, detector 420/420, intelligence 59/59, monitor 71/71, claims 45/45. Current counts swept across judge docs, form draft, claims and mirrors; doc-claims gate extended with Round 8 stale tokens; manifest rows regenerated exact. Bundle file set unchanged: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend/deploy.
Round 7 integration + npm 0.1.4 (2026-12-12): merged S1 detector/intelligence/monitor adversarial hardening + alert dedupe (intelligence 59/59, monitor 71/71, detector 420/420; adversarial 83/85 F3/F7 unchanged), S2 SDK property/fuzz invariants + fail-closed malformed-evidence fixes (SDK 488/488, 29 files), S3 app polish (sponsor-risk wiring, playground presets, empty states, lazy chunks; app 1,065/1,065, 19 suites); `gaspass-sdk` v0.1.4 published on npm (latest, owner-approved, registry-verified, clean-install + npx preflight Decision 0). Exact counts: Foundry 1,869/0/0 (118 suites), SDK 488/488, app 1,065/1,065, detector 420/420, intelligence 59/59, monitor 71/71, claims 45/45. Current counts swept across judge docs, form draft, claims and mirrors; doc-claims gate extended with Round 7 stale tokens; manifest rows regenerated exact. Bundle file set unchanged: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend/deploy.
Round 6 integration + npm 0.1.3 (2026-12-12): merged S1 F-R4-1 QuotaEngine retroactive-cap fix + SDK quota cap-change guard, S2 explainable sponsor risk indicators (SDK + Security Center), S3 generated SDK API reference (307 exports) + CI freshness gate; sdk/CHANGELOG.md union resolved as 0.1.3 and `gaspass-sdk` v0.1.3 published on npm (latest, registry-verified, clean-install + npx preflight Decision 0). Exact counts: Foundry 1,869/0/0 (118 suites), SDK 472/472 (28 files), app 1,038/1,038 (19 suites), detector 420/420, intelligence 40/40, monitor 60/60, claims 45/45. Current counts swept across judge docs, form draft, claims and mirrors; doc-claims gate extended with Round 6 stale tokens. Mirrors re-synced (link-adjusted: PROJECT_README hero + Contributing links, feature-ui/CI workflow link, feature-ui/SDK_README API-reference link); manifest rows regenerated exact. Bundle file set unchanged: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend/deploy.
Round 5 integration (2026-12-12): merged S1 independent audit (8 P1 stale-count/broken-link fixes + `scripts/check_doc_claims.py` doc-claims gate, wired into CI), S2 UI/UX final (live freshness/stale/offline, initial-load gzip 218.8 kB -> 126.6 kB, axe 23 -> 0, app 920 -> 1,007/1,007 in 18 suites), S3 final report (`reports/10H_FINAL_REPORT.md`, repo-only). Integration closed form-draft finding F-1 (five topologies in section 5; R-23 closure paymaster `0x810E992D7ED36b8F39C9e1896259A7fBe792454b` in section 8) and swept the current app count 920 -> 1,007 across judge docs, form draft, claims and mirrors. Exact counts: Foundry 1,856/0/0 (117 suites), SDK 445/445 (26 files), app 1,007/1,007 (18 suites), detector 420/420, intelligence 40/40, monitor 60/60, claims 45/45. Mirrors re-synced byte-identical (except the 3 link-adjusted mirrors recorded in the Round 5 S1 entry below); manifest rows regenerated exact. Bundle file set unchanged: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend.
Round 5 S1 independent audit (2026-12-12): stale judge-facing counts fixed (verify-claims 11->14, QUICKSTART monitor 59->60, FINAL_SUBMISSION_SUMMARY + SUBMISSION_CHECKLIST headline/test-evidence counts to current 1,856/445/920/420/40/60, bundle 105->136, screenshots 35 PNGs, detector-feed wording, demo-v5 recording counts disclosed vs current); 3 bundle-internal broken links path-adjusted in the bundle copies only (`PROJECT_README.md` hero image, `feature-ui/CI.md`, `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`) so those three mirrors differ from source by link path only. Gate: `scripts/check_doc_claims.py` (fail-before/pass-after). Bundle file set unchanged: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend/deploy.
Round 4 integration (2026-12-12): merged S1 contracts security deepening (willPay/native invariants + adversarial pins, gas opts reserve -40,863 / native checkPayment -12,669, 8 findings pinned incl. F-R4-1 cap non-retroactivity, Slither delta +1 intentional unused-return), S2 Developer Playground (ERC-7677 RPC simulator + forecast/optimizer, labelled simulation, +88 app tests), S3 judge-sim friction fixes / competitor delta zero movement / Gmail read-only organizer check NO reply / form rehearsal refresh. Exact counts: Foundry 1,856/0/0 (117 suites), SDK 445/445 (26 files), app 920/920 (15 suites), detector 420/420, intelligence 40/40, monitor 60/60; CI Foundry gate 1,856. Demo v5 recording counts (1,830/426/832) disclosed vs current. Added `audit/ROUND4_CONTRACTS_SECURITY.md`, `audit/STATIC_ANALYSIS_REPORT.md`, `screenshots/playground-full.png`. Mirrors re-synced byte-identical; manifest regenerated exact. Bundle: 136 files total (135 listed below + this MANIFEST.md). No form submit/email/spend.
Round 4 judge-friction + rehearsal (2026-12-12, S3): Gmail read-only organizer-reply check (sent 2026-12-12 ~03:22 Asia/Dhaka, NO reply at ~05:23 Asia/Dhaka re-check); competitor delta re-scan zero movement (union 38, headline 31, latest competitor push 2026-12-11T19:01:08Z, ours most recent); judge simulation 5/15/60-min from public repo (clone ~29s, cold judge-repro PASS 24s, monitor re-run 60/60) with friction fixes — Node floor uniformly >=20.19, demo v5 staleness paragraph, root Markdown count 222, SDK copy-paste name corrected to published `gaspass-sdk` (README/QUICKSTART/app sdkReference), monitor 60/60; form draft + submission-day runbook rehearsal refresh (owner placeholders unchanged, form NOT submitted, no email/spend). Mirrors re-synced byte-identical; manifest rows regenerated for changed files. Bundle: 133 files total (132 listed below + this MANIFEST.md).
Round 3 integration + npm 0.1.2 (2026-12-12): merged demo v5 live (S1, recording counts SDK 426/426 at HEAD `5f22cb6`, disclosed), npm 0.1.1 + preflight bin symlink fix (S2), ERC-7677 paymaster RPC + ERC-7769 bundler identity/byHash (S3); `gaspass-sdk` v0.1.2 published latest on npm (owner-approved, registry-verified, 138 exports, clean-install + `npx gaspass-preflight` Decision 0 exit 0). `feature-ui/PAYMASTER_RPC.md` added. Exact counts: Foundry 1,830/0/0 (113 suites), SDK 445/445 (26 files), app 832/832 (14 suites), detector 420/420, intelligence 40/40, monitor 60/60; verify-claims 45/45. Mirrors re-synced byte-identical (except bundle-only README.md, SOURCE_REFERENCE.md, MANIFEST.md, SUBMISSION_ROUTE_AND_READINESS.md, deployment/DEPLOYMENT_RECORD_NOTE.md, feature-ui/APP_DASHBOARD_GUIDE.md, screenshots). Bundle: 133 files total (132 listed below + this MANIFEST.md). No form submit/email/spend.
Round 2 integration + R-23 closure sync (2026-12-12): R-23 CLOSED on the R-23 closure unit only (latch on, streams ON there; OPEN-but-unarmed on old units, residual on legacy/unlatched units; live paymaster `0x810E992D7ED36b8F39C9e1896259A7fBe792454b`, net outlay 0.126337 PHRS ≤ 0.15 cap). SDK policy optimizer (recommendation-only), full-route UI/UX audit, `SUBMISSION_PROOF.md` claim→evidence map added to bundle root; `evidence/r23-closure/RESULT.md` + `results-live.json` and `deployment/atlantic-r23-unit.json` added (bundle decision recorded here). Exact counts re-measured 2026-12-12: Foundry 1,830/0/0 (113 suites), SDK 426/426 (24 files), app 832/832 (14 suites), detector 420/420, intelligence 40/40, monitor 60/60; verify-claims 45/45, judge-repro PASS. Mirrors re-synced byte-identical (except bundle-only README.md, SOURCE_REFERENCE.md, MANIFEST.md, SUBMISSION_ROUTE_AND_READINESS.md, deployment/DEPLOYMENT_RECORD_NOTE.md, screenshots). Bundle: 132 files total (131 listed below + this MANIFEST.md). No form submit/email/spend.
Live-proof Option A+B docs sweep (2026-12-11 evening): Option A real target call proven live — ReferenceApp `run(1)` through the unit paymaster via direct `EntryPoint.handleOps` (no bundler claim), handleOps tx `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168` block 34,421,761, `success=true`, actualGasCost 534,051 gwei, I1 wei-exact (settled 912,122 = 262,122 + 650,000; realised 534,051 + unspent 378,071 = 912,122 gwei; settledSpent residue -826 gwei), policy ACTIVE single allowlist ReferenceApp / `0xa444f5e9`, net spend 0.000598683 PHRS (cap 0.0010), deviation disclosed (handleOps gasLimit 1,104,170 below declared 1,170,000 plan check; succeeded). Option B: `GasPassWillPayPolicy` deployed `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an own-funded, self-administered policy ledger — holds no funds, pays no gas, Decision 0/8/9 parity only, NOT live native type-0x53 sponsorship, organizer-gated funding not performed, ABI mismatch disclosed; boundary checks 6/6, consume 0.02 -> 0.01985, settle(false) no refund; deviation disclosed (first run stopped after deploy on estimate cap, resumed once, no tx failed/resent). Combined spend 0.002769227 PHRS (cap 0.0070); wallet A final 0.021843886959771827 PHRS, nonce 62, floor 0.012 respected. Evidence added to bundle: `evidence/live-target-call/` (3 files), `evidence/native-willpay-adapter/` (4 files incl. execution script), `submission/LIVE_PROOF_PLAN.md` with filled decision log. Docs swept: README/FAQ/LIMITATIONS/form draft/kata addendum/evaluator checklist/evidence index/CHANGELOG/native-adapter doc/architecture overview/demo script/submission readme+summary+checklist. Gates re-run exact this sweep: Foundry 1,562 passed / 0 failed / 0 skipped (105 suites), SDK 315/315, app 350/350, `./judge-repro.sh` PASS (14s); secret-value scan clean. Bundle: 105 files total (104 listed below + this MANIFEST.md). Hosted demo https://nsarosh.github.io/gaspass/ (read-only, LIVE read-only Atlantic default, DEMO/UNKNOWN labelling, no wallet surface); demo v3 https://github.com/Nsarosh/gaspass/releases/tag/demo-v3. Deadline owner-confirmed Sat 19 Dec 2026 21:59 Asia/Dhaka; ready Dec 15, submit Dec 18; registration/track unconfirmed; nothing submitted or emailed. Honest limitations preserved (R-23 OPEN, QuotaEngine advisory-only, streams off, bundler transport unproven, agent audits not external). Public repository https://github.com/Nsarosh/gaspass (public, default branch `main`, MIT).
Candidate B cursor pipeline (2026-12-11 night): detector 394/394, monitor 57/57, adversarial 83/85 (F2/F4/F6 fixed; F3/F7 pins); live read-only Atlantic soak 3 polls HEALTHY, cursor advanced, 0 duplicate alerts; dashboard feed still unwired (LIMITATIONS #7). Docs/counts swept and bundle re-synced in the same commit. App liveEvidence op4 update: dashboard evidence now lists op1–op4 (op4 real target call, direct handleOps, bundler unproven; native adapter parity-only), app 350/350. Copies verified byte-identical to sources (SHA-256) at integration time, except bundle-only README.md, SOURCE_REFERENCE.md, and this MANIFEST.md.
This manifest lists every bundle file except itself; regenerate it if any bundle file changes.
AI Sponsorship Intelligence Suite (2026-12-11 night): deterministic Risk Predictor + Attack Pattern Intelligence + Copilot, advisory-only, no LLM connected (reports/AI_SUITE_PHASE0_AUDIT.md, docs/AI_SAFETY_BOUNDARIES.md, detector/intelligence/); detector 419/419, intelligence 40/40, monitor 57/57, app 593/593. Bundle file set unchanged (105 files); README/form-draft mirrors re-synced.
Score transparency (2026-12-11 night): rule-based score labelling ("not a probability; no labelled attack corpus, accuracy unmeasured"), per-signal breakdowns summing to the score, confidence derivations, baseline median/MAD or insufficient-baseline status in Python + app UI; README/LIMITATIONS/form-draft mirrors re-synced.
AI limitations fix (2026-12-11 night): live detector feed wired into AI screen (browser read-only eth_getLogs, 10,000-block window, cursor/dedupe/provenance, UNKNOWN on RPC failure/empty window; singleton-only, no hosted backend), Copilot paraphrase/multi-intent/entity/follow-up upgrade (53/53 corpus), score transparency (per-signal breakdown, confidence derivation, baseline comparison, not-a-probability labelling). Gates: detector 419/419, intelligence 40/40, monitor 57/57, adversarial 83/85 (F3/F7 expected-fails), app 593/593. LIMITATIONS #7 rewritten; mirrors re-synced.
Visual identity + production readiness (2026-12-11 night): Frost Blue/graphite identity (app/docs/DESIGN_SYSTEM.md; cyan #258FAE fill/large only), security audit + threat model (reports/SECURITY_ARCHITECTURE_AUDIT.md, docs/THREAT_MODEL.md) with NEW HIGH disclosed — ScopedAuthorization target/selector scope subset-checked at registration only, not enforced per operation (LIMITATIONS #13; dedicated-policy-per-scope mitigation; enforce+redeploy is an owner decision; no contract change). R-23 remains OPEN; npm audit 403 unverified. Integrator fixes: confidence cap medium on DEMO/partial errors, Copilot follow-ups + broadened refusal corpus, severity-sorted incident next-checks, a11y (latest-only aria-live, loading role=status, 44px targets, section-level score basis), investigation caps + Map lookup, detector-feed in-flight dedupe, Inter font removed. Gates: app 641/641, detector 419/419, intelligence 40/40, monitor 57/57, adversarial 83/85 (F3/F7 expected-fails), SDK 315/315, judge-repro PASS. Mirrors re-synced (README/CHANGELOG/ACCESSIBILITY_REPORT/LIMITATIONS/FINAL_FORM_DRAFT).
ScopedAuthorization per-operation scope fix (2026-12-11 night): High in LIMITATIONS #13 / THREAT_MODEL T-04 fixed in repo contracts (paymaster decodes calls, registry `getAuthorizationForCalls` -> `isAuthorizedScopedForCalls`, every call must match signed target+selector, fail-closed; 29-test enforcement suite `tests/security/ScopedAuthorizationScopeEnforcement.t.sol`), NOT redeployed — ScopedAuthorization not deployed on Atlantic, live deployment unchanged; registry-grant OR semantics preserved. Docs swept: LIMITATIONS #13, THREAT_MODEL T-04, README, ARCHITECTURE_OVERVIEW, SUBMISSION_README, FINAL_FORM_DRAFT, CHANGELOG, SDK scope-blind labels; bundle mirrors re-synced. R-23 remains OPEN.
Day 1 security hardening (2026-12-11 night): 12 app/monitor/AI fixes (detectorFeed chainId verify + head-staleness UNKNOWN + cache re-validation, RPC log filtering/bounded read/URL credential rejection, rate-limit retry fix, sanitizer alignment, monitor config validation + fsync + fail-closed state, explorer href validation); reports/DAY1_SECURITY_ARCHITECTURE_HARDENING.md. Gates: app 649/649, detector 419/419, intelligence 40/40, monitor 59/59, SDK 315/315, judge-repro PASS, Foundry 1,599/0/0. R-23 OPEN; ScopedAuthorization fix in repo, live redeploy owner-gated; npm audit unverified. Mirrors re-synced.
ScopedAuthorization live deploy NO-GO (2026-12-11 night): owner-authorized deploy (cap 0.008 PHRS, floor 0.012) costed by S1 plan/fork dry-run + S2 independent verification and stopped before any tx — cheapest genuinely-live minimal stack 17,411,819 gas = 0.017412 PHRS + >=0.0418 PHRS funding (H 0.0406286 locked) = 0.062412 outlay vs wallet A 0.021843887; needs cap ~0.065 + top-up >= +0.052568 or defer. NOT deployed live; no tx/spend; singleton/unit untouched. Evidence `evidence/scoped-authorization-deploy/PLAN_AND_BLOCKER.md` added to bundle; LIMITATIONS #13/README/form-draft mirrors re-synced. R-23 remains OPEN.
Improve sprint S2 merged (2026-12-11 night): S1-02 reservation authorization gate, S1-03 expired-grant merge, S1-04 pre-signed revocation (preRevokeGrant/cancelNonce), codehash remappings pin + clone-smoke CI job (6 jobs); LIMITATIONS #14 (fixed in repo, redeploy needed for live effect, additive ABI; #13 proof unit deployed from pre-fix code, so #14 fixes not live). Gates: Foundry 1,628/0/0 (107 suites), SDK 315/315, app 653/653 (exact per-suite sum; prior 649 undercounted hardening by 4), detector 419/419, intelligence 40/40, monitor 59/59, judge-repro PASS. No deploy/spend/tx. Mirrors re-synced.
Improve sprint S3 merged (2026-12-11 night): ABI drift gate, adversarial CI gate, CSP meta + gate, Actions SHA pinning, honest SECURITY.md; counts exact Foundry 1,628/0/0, app 653/653; mirrors re-synced.
Improve sprint S1 merged (2026-12-11 night): first-screen proof, LIVE/DEMO/UNKNOWN pill, Verify-in-2-minutes judge path, lazy adapters index 452.89->338.81 kB, app 672/672 (judgePath +19), proofEvidence counts current 1,628; mirrors re-synced.
ScopedAuthorization proof unit LIVE (2026-12-11 night): owner cap raised to ~0.065 PHRS; S1 D->A 0.055 PHRS (tx 0x854c2d7fdd592a38e7bb1a58670fcbd0eae49485002a1ce915dbe5c60854582e); S2 12-tx minimal scoped stack all status 1, total gas 17,411,603, outlay 0.062411603 PHRS, wallet A final 0.014432284 nonce 74 (floor 0.012 respected). Lib 0x387c14405fb61e42379abd7e9273cc50e78c9160, registry 0x45fE53C26ded609f1F8d240270d303e99555096e, ScopedAuthorization 0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f, paymaster 0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4, policy 0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f, EP deposit 0.045 PHRS, isLive=true; defender/stream/reservation absent by design (proof unit, not full production; singleton/unit unchanged, deposits 4.999355403/1.998788892). S3 independent read-only verification 25/25 + discriminating evaluate/validate eth_calls (out-of-scope reverts UserNotAuthorized). Evidence RESULT.md + verify script + deployment/atlantic-scoped-proof-unit.json added; LIMITATIONS #13/README/form-draft/CHANGELOG mirrors re-synced. R-23 remains OPEN; nothing submitted or emailed.
S3 security/evidence A-Z (2026-12-12, branch improve-az/s3-security): full-stack redeploy readiness plan added (`submission/FULL_STACK_REDEPLOY_PLAN.md`, owner-gated, not executed; 19 txs measured 23,380,885 gas ex-intrinsic, ~0.124 PHRS outlay incl. 0.1 funding); R-23 cumulative-loss characterisation + dependency audit status (OSV: 4 dev-only vulnerable packages in sdk, app clean by that check; npm audit 403) in LIMITATIONS/evidence index mirrors; gates strengthened (CSP exact directives, ABI coverage manifest, contract-size + evidence-index gates in CI); Foundry 1,665/0/0, judge-repro PASS. Bundle: 110 files total (109 listed below + this MANIFEST.md).

Evaluator/presentation A-Z sweep (2026-12-11, S1): README 5/15/60-min evaluator paths + demo-video v3 staleness disclosure (proof beat 1,527/301/307/commit 98a2450 superseded by 1,628/315/672; boundary/quickstart beats still accurate) + proof-unit deployment row + deadline corrected to owner-confirmed 19 Dec 21:59 Dhaka (submit 18 Dec); EVALUATOR_CHECKLIST/DEMO_SCRIPT/SUBMISSION_README/FAQ/FINAL_FORM_DRAFT stale detector-feed/hosted-demo/bundle-count/suite-count claims fixed, proof unit + AI suite rows added; new docs/SCREENSHOTS.md inventory + docs/README.md index + docs/social-preview.png (1280x640 Frost Blue card, owner upload pending) — new files are repo-only, bundle file set unchanged (109 files). Mirrors re-synced (PROJECT_README/SUBMISSION_README/feature-ui DEMO_SCRIPT+EVALUATOR_CHECKLIST+FAQ/submission FINAL_FORM_DRAFT). No deploy/spend/tx/submit/email; R-23 OPEN, streams OFF.

A-Z improve integration (2026-12-12): S1 evaluator/presentation + S2 product (SponsorIntelligence live feed, unit/proof coverage, CSP UX, skip-link; app 697/697) + S3 security/evidence (redeploy plan, R-23 pinned, OSV findings, gates; Foundry 1,665/0/0) merged; counts swept exact, mirrors re-synced. Bundle: 110 files total (109 listed below + this MANIFEST.md). No deploy/spend/tx/submit/email; R-23 OPEN.


S2 vitest major upgrade (2026-12-12, branch improve-az2/s2-vitest): SDK dev vitest ^3.2.7 -> ^4.1.12 (resolved 4.1.12, @vitest/* 4.1.12, transitive vite 8.4.2), tinypool removed from the tree entirely — vitest/@vitest/mocker MODERATE x2 and tinypool CRITICAL x2 advisories cleared; OSV re-query (232 unique pairs, both lockfiles) found exactly 1 vulnerable package remaining (transitive OZ 3.4.2-solc-0.7, sdk dev, 5 advisories, never compiled against/deployed), app lockfile byte-identical and clean by that check, npm audit still 403. Gates: SDK 315/315 (19 files), typecheck/examples-typecheck/build/examples exit 0, clean npm ci, judge-repro PASS (130 curated). LIMITATIONS #8/evidence index/redeploy plan §8/changelog mirrors re-synced. Bundle: 110 files total (109 listed below + this MANIFEST.md). No deploy/spend/tx/submit/email; R-23 OPEN.

A-Z round 2 integration (2026-12-12): stale copy sweep, SDK vitest 4.1.12 (tinypool removed, OSV vitest/tinypool cleared, 1 dev-only OZ transitive remains), DeployFullStackUnit G-1 closed code+tests (not executed), Node floor >=20.19; Foundry 1,680/0/0, app 697/697, counts swept, mirrors re-synced. Bundle: 110 files total (109 listed + MANIFEST). No deploy/spend/tx/submit/email; R-23 OPEN.

Full-stack redeploy EXECUTED steps 1–18 (2026-12-12, owner cap 0.13 PHRS): HEAD contracts (per-op scope + S1-02/03/04) with defender + reservation, streams OFF — paymaster 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7, registry 0x229470a14bb09BBc1f8830D8F1a1E5713fF47878, ScopedAuthorization 0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1, defender 0x56DE1710Bdd9f186f3355307617E333ae3F80F7E, reservation 0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6, policy 0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3, EP deposit 0.1 PHRS, isLive=true; 18/18 txs status 1 (blocks 34,438,429–34,438,529), outlay 0.122674281 PHRS, verification 67/67, fail-closed without grant. Step 19 grant registration PENDING sponsor signature — sponsors nothing yet; no handleOps proof claimed; singleton/unit/proof unchanged; R-23 OPEN. Evidence evidence/full-stack-redeploy/ (PREFLIGHT/RESULT/results.json/verify script) + deployment/atlantic-full-stack-unit.json added; LIMITATIONS #13/#14/README/form-draft/evidence-index/redeploy-plan/changelog mirrors re-synced; app 712/712. Gates exact: Foundry 1,680/0/0, SDK 315/315, app 712/712, detector 419/419, intelligence 40/40, monitor 59/59, adversarial 83/85 (F3/F7 baseline), judge-repro PASS. Bundle: 115 files total (114 listed below + this MANIFEST.md). Nothing submitted or emailed.

Full-stack grant + op5 handleOps proof (2026-12-12): step 19 grant registered tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` block 34,439,906 (maxCost 0.005 PHRS, expiry 1799609177), live scope discrimination verified; op5 sponsored `run(1)` UserOp via direct `handleOps` (bundler unproven) tx `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` block 34,440,348, success=true, actualGasCost 680,425 gwei, I1 wei-exact (923,845 = 273,845 + 650,000; 680,425 + 243,420 = 923,845), EP deposit 99,319,575,000,000,000 wei; additional net 583,251,001,263,676 wei ≤ 0.003 cap. Evidence `evidence/full-stack-redeploy/GRANT_STEP19_S1.md` + `HANDLEOPS_S2.md` added; README/LIMITATIONS/form-draft/evidence-index/redeploy-plan/changelog/deployment mirrors re-synced; app 735/735 (op5 evidence). R-23 OPEN, streams OFF, singleton/unit scope-blind. Bundle: 117 files total (116 listed below + this MANIFEST.md). Nothing submitted or emailed.

Presentation pass S2 (2026-12-12): fresh Frost Blue live screenshots (overview/proof/security/AI/mobile, blocks 34,441,689-34,441,809, local build + read-only Atlantic RPC; AI cards loading labelled) added to `screenshots/` (5 files) and README hero; Proof card fixed to 5 UserOps at integration; social preview regenerated at current counts SDK 319/319, app 735/735 (repo-only, owner upload pending); form draft five-UserOps/AI/monitor/bundle-count polish + preview re-render at SDK 319; evaluator full-stack/op5 row; competitor scan report repo-only. Mirrors re-synced byte-identical. Bundle: 122 files total (121 listed below + this MANIFEST.md). Nothing submitted or emailed; R-23 OPEN, streams OFF.

Demo v4 prepared locally, NOT uploaded (2026-12-12, S1): 154 s 1080p60 Frost Blue re-render outside repo (sha256 99b3a010471bf306…, 13,879,844 bytes; AI suite + event monitor, four topologies, grant+op5, five UserOps, counts as rendered 1,680/315/735 — SDK 315 in the recording superseded by current 319/319, limitations disclosed; burned captions + mov_text + SRT, synthesized sound only, full-decode/stale/secret QA clean). DEMO_SCRIPT + mirror updated to prepared-not-uploaded status; public link stays demo-v3; upload + README/form link change owner-gated. Bundle file set unchanged (122 files). No deploy/spend/tx/submit/email/upload; R-23 OPEN, streams OFF.

A-Z merge integration (2026-12-12): S3 engineering (scoped-grant SDK helper+example, SDK 319/319) + S2 presentation + S1 demo-v4 docs merged; current-state counts SDK 319/319, app 735/735 swept; bundle mirrors re-synced byte-identical and this manifest regenerated exact (122 files total, 121 listed + MANIFEST).

Demo v4 PUBLISHED (2026-12-12, owner-approved upload as-is): https://github.com/Nsarosh/gaspass/releases/tag/demo-v4 — gaspass-demo-v4.mp4 (154 s, 13,879,844 bytes, sha256 99b3a010471bf306…, asset digest matches local) + captions-v4.srt; logged-out page 200, asset range 206. Recording shows SDK 315/315, current 319/319 (staleness note in DEMO_SCRIPT/README/form/evaluator mirrors). Demo links updated v3 -> v4 in current docs; demo-v3 remains valid history. Mirrors re-synced byte-identical; manifest regenerated exact (122 files total, 121 listed + MANIFEST). No form submit/email/deploy/spend; R-23 OPEN, streams OFF.

Gap 1–4 integration (2026-12-12): registration/track owner pack + final Dec 15 email draft (registration/track UNCONFIRMED, nothing submitted/emailed), registration-ready `ISponsor.willPay` native sponsor `GasPassNativeSponsor` (+34 tests, undeployed/unregistered/unfunded; deployed ledger parity-only, organizer-gated), R-23/streams hardening evidence (+48 tests, stream-settled I1 wei-exact locally; R-23 still OPEN, streams OFF), SDK bundler taxonomy/backoff (+32 mock-transport tests; local/mock proven, live unproven). Counts exact: Foundry 1,762/0/0 (110 suites), SDK 351/351 (21 files), app 735/735, detector 419/419, intelligence 40/40, monitor 59/59; demo v4 recording SDK 315, current 351. New bundle docs: `submission/REGISTRATION_TRACK_OWNER_PACK.md`, `submission/EMAIL_FINAL_DRAFT_DEC15.md`, `feature-ui/R23_STREAMS_HARDENING.md`; mirrors re-synced byte-identical; manifest regenerated exact (125 files total, 124 listed + MANIFEST). No deploy/spend/tx/submit/email.

Competitor deep-analysis S3 (2026-12-12): claims.json prediction→receipt→wei + verifier (judge-repro step 6), README judging-criteria/bare-clone table, dashboard water-level/runway panel (app 747/747), fairness/parallel-safety note, willPay exact-edge preview matrix; mirrors re-synced. Bundle: 128 files total (127 listed + MANIFEST). No deploy/spend/tx/submit/email; native 0x53 not live-funded, R-23 OPEN, streams OFF.

Gap 5+6 (2026-12-12): credibility pack (docs/AUDIT_READY_PACK.md, docs/STATIC_ANALYSIS_REPORT.md Slither 0.11.6 1H+21M triaged, docs/ACCESSIBILITY_SR_CHECK.md honest no real SR session) + agent-scoped sponsorship SDK workflow (sdk/src/agentSponsorship.ts, 21 tests, SDK 372/372, example ai-agent-dapp offline). No external audit claimed; no deploy/spend/tx. Mirrors re-synced.

S3b submission-strength (2026-12-12): form draft final polish (npm `gaspass-sdk` v0.1.0 published, organizer email sent 2026-12-12 to code@pharos.xyz reply pending, bundle count corrected 125->128), evaluator checklist npm/claims rows, claims.json expanded to 14 claims (npm/email/demo-staleness) + verifier 45 checks, competitor delta re-check (no movement), limitations email/npm honesty note; demo v5 plan is repo-only (`docs/submission/DEMO_V5_PLAN.md`, not in bundle, not uploaded). Mirrors re-synced byte-identical; manifest rows regenerated for changed files. Bundle: 128 files total (127 listed + MANIFEST). No submit/email/spend/deploy/upload.

| File | Bytes | SHA-256 (first 16) |
|---|---:|---|
| `EVIDENCE_PACK_INDEX.md` | 17,999 | `cfeedc53477732bb` |
| `FINAL_SUBMISSION_SUMMARY.md` | 8,669 | `be960d89637a83cb` |
| `PROJECT_README.md` | 46,113 | `6123e3cb70bcaea9` |
| `README.md` | 6,018 | `487dc19cb4f97deb` |
| `SOURCE_REFERENCE.md` | 5,112 | `de5e79d0cc5d4ee0` |
| `SUBMISSION_CHECKLIST.md` | 12,829 | `fe6f472178c45da3` |
| `SUBMISSION_PROOF.md` | 16,739 | `6e0461e57c5b0a77` |
| `SUBMISSION_README.md` | 24,480 | `5cd16fb97334c102` |
| `SUBMISSION_ROUTE_AND_READINESS.md` | 10,144 | `43858b8eb3cc2639` |
| `audit/ARCHITECTURE_REVIEW.md` | 9,963 | `2303be8209283fc5` |
| `audit/BUG_FIX_REPORT.md` | 11,773 | `4f713e05dbd4fb18` |
| `audit/CHANGELOG.md` | 46,002 | `b4fb84d659597bb5` |
| `audit/FINAL_AUDIT_REPORT.md` | 17,433 | `5c4f6d56db15c971` |
| `audit/GAS_BENCHMARK_REPORT.md` | 7,978 | `e97484f8f90776fc` |
| `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md` | 27,686 | `29213f8ddd432fcb` |
| `audit/ROUND4_CONTRACTS_SECURITY.md` | 8,201 | `ea5c5c81995b6f6d` |
| `audit/SECURITY_REPORT.md` | 16,943 | `2f523b516d1c731c` |
| `audit/STATIC_ANALYSIS_REPORT.md` | 3,358 | `5d7f95fd573ecf2d` |
| `audit/SUBMISSION_READINESS.md` | 22,555 | `95aa2752fdd00f3b` |
| `audit/TEST_EVIDENCE.md` | 11,772 | `853f4dc75d9179e8` |
| `deployment/DEPLOYMENT_RECORD_NOTE.md` | 1,790 | `d667f686a4c6024e` |
| `deployment/atlantic-full-stack-unit.json` | 5,301 | `91617c646e87c8d0` |
| `deployment/atlantic-r23-unit.json` | 6,081 | `ad725d9e798a277b` |
| `deployment/atlantic-scoped-proof-unit.json` | 2,378 | `586a8d36ed04d88f` |
| `deployment/atlantic-testnet.json` | 2,029 | `d9cced58cd6094d8` |
| `evidence/challenge-sponsor/KATA_EVIDENCE.md` | 15,414 | `2f84db53f2ced23f` |
| `evidence/challenge-sponsor/README.md` | 3,958 | `6b6211bfcc8d5968` |
| `evidence/challenge-sponsor/RESULTS.md` | 3,311 | `2e8bb148dd2a9cd4` |
| `evidence/challenge-sponsor/STEP0_GATE.md` | 3,645 | `0a78e9098449ca53` |
| `evidence/challenge-sponsor/TX_PLAN.md` | 1,639 | `cebd2317de9799e8` |
| `evidence/challenge-sponsor/boundary1-a-run0.json` | 4,765 | `cb009976204c41fb` |
| `evidence/challenge-sponsor/control-b-run1.json` | 4,744 | `3f5dc0d27d783ebb` |
| `evidence/challenge-sponsor/results.json` | 2,493 | `56fa55cf42ea4f5b` |
| `evidence/challenge-sponsor/scripts/execute-sponsored.mjs` | 8,299 | `0df2d2e392362b64` |
| `evidence/challenge-sponsor/scripts/step0-readonly.mjs` | 8,753 | `111232b7050daa66` |
| `evidence/challenge-sponsor/scripts/verify-receipts.mjs` | 3,764 | `a5114205616740f4` |
| `evidence/challenge-sponsor/step0-results.json` | 17,428 | `c4da7c15a16e0155` |
| `evidence/challenge-sponsor/verification.json` | 3,796 | `4e69993f9122c68f` |
| `evidence/claims.json` | 9,938 | `acb07d9501fd97f6` |
| `evidence/full-stack-redeploy/GRANT_STEP19_S1.md` | 7,287 | `b2146f0610a2de79` |
| `evidence/full-stack-redeploy/HANDLEOPS_S2.md` | 4,885 | `9866ac1f54a6a2fc` |
| `evidence/full-stack-redeploy/PREFLIGHT.md` | 10,186 | `c6febb38d7333716` |
| `evidence/full-stack-redeploy/RESULT.md` | 18,061 | `0cb30e0c5caa946e` |
| `evidence/full-stack-redeploy/results.json` | 22,490 | `39f343914ebd4138` |
| `evidence/full-stack-redeploy/verify-fullstack.py` | 12,372 | `a9b8feb6b88692b7` |
| `evidence/live-target-call/PREDICTION.md` | 2,529 | `4d4957e99eee142d` |
| `evidence/live-target-call/RESULT.md` | 5,522 | `03c4764ff35005bd` |
| `evidence/live-target-call/results.json` | 7,639 | `b110d057250022bb` |
| `evidence/native-willpay-adapter/PREDICTION.md` | 5,125 | `9ed0bf43374821c8` |
| `evidence/native-willpay-adapter/RESULT.md` | 9,043 | `45fecea9e34b5da0` |
| `evidence/native-willpay-adapter/results.json` | 16,470 | `c707d57922f3a6d9` |
| `evidence/native-willpay-adapter/scripts/execute-option-b.mjs` | 20,247 | `71088aabb567e142` |
| `evidence/r23-closure/RESULT.md` | 9,813 | `6022fc4ae9546b19` |
| `evidence/r23-closure/results-live.json` | 19,012 | `08cbfcba2785e540` |
| `evidence/scoped-authorization-deploy/PLAN_AND_BLOCKER.md` | 14,500 | `3abec142f29a19c8` |
| `evidence/scoped-authorization-deploy/RESULT.md` | 8,160 | `cf4414fe539a06bb` |
| `evidence/scoped-authorization-deploy/scripts/verify-scoped-stack.py` | 6,282 | `4fcd01e5c000a50e` |
| `feature-ui/ACCESSIBILITY_REPORT.md` | 10,191 | `92b9e85fa2dbfc5d` |
| `feature-ui/APP_DASHBOARD_GUIDE.md` | 17,403 | `4a73638c13659f57` |
| `feature-ui/ARCHITECTURE_OVERVIEW.md` | 11,545 | `edef0d7da20637bc` |
| `feature-ui/AUTHORIZATION_SPEC.md` | 13,638 | `e6e7a553d7b3a7e6` |
| `feature-ui/CI.md` | 7,704 | `cd88319bef8d8980` |
| `feature-ui/COMPONENT_INVENTORY.md` | 6,755 | `fb7dbfea0dd65e82` |
| `feature-ui/DASHBOARD_GUIDE.md` | 17,403 | `4a73638c13659f57` |
| `feature-ui/DEMO_SCRIPT.md` | 8,841 | `7bcf519398df0104` |
| `feature-ui/EVALUATOR_CHECKLIST.md` | 17,215 | `113861698e96a624` |
| `feature-ui/EXPLAINABILITY.md` | 6,455 | `e010cfeeab3953bd` |
| `feature-ui/FAIRNESS_PARALLEL_SAFETY.md` | 3,124 | `e85259bc6958b1f1` |
| `feature-ui/FAQ.md` | 22,619 | `b2a7451a8308b926` |
| `feature-ui/FEATURE_EXPANSION_REPORT.md` | 18,325 | `c5307c59cae192e5` |
| `feature-ui/FRONTEND_ARCHITECTURE.md` | 8,445 | `27c4606ddab9fb45` |
| `feature-ui/HOSTED_DEMO_PLAN.md` | 3,324 | `65de9e36a3f0340c` |
| `feature-ui/INTEGRATION_GUIDE.md` | 14,755 | `9f7e7c443c25c44c` |
| `feature-ui/LIMITATIONS.md` | 25,958 | `350c93880e02cfc1` |
| `feature-ui/NATIVE_WILLPAY_ADAPTER.md` | 19,875 | `6cabb6f88643f251` |
| `feature-ui/PAYMASTER_RPC.md` | 4,106 | `f53c9be7d458b81e` |
| `feature-ui/PHASE_1_COMPLETION_REPORT.md` | 8,560 | `8c4ae17dc4ddeb08` |
| `feature-ui/PREFLIGHT_CLI.md` | 8,430 | `df8243f38d830f43` |
| `feature-ui/QUICKSTART.md` | 16,436 | `46c682f32ca74fd3` |
| `feature-ui/QUOTA_ENGINE_SPEC.md` | 26,976 | `ed948b9d745dcaab` |
| `feature-ui/R23_STREAMS_HARDENING.md` | 11,404 | `24793a1e8a1e30fe` |
| `feature-ui/RECONCILE.md` | 10,877 | `180a8ea95d9e226b` |
| `feature-ui/SDK_README.md` | 33,734 | `328aca5a52ef4c2a` |
| `feature-ui/SIMULATION.md` | 8,098 | `e94c2ae39a542e4a` |
| `feature-ui/UIUX_TRUST_OVERHAUL_REPORT.md` | 5,345 | `3a255d3067c6e818` |
| `feature-ui/UI_DESIGN_SYSTEM.md` | 5,449 | `94091964b6a45425` |
| `feature-ui/UI_TEST_REPORT.md` | 8,350 | `2de6cdb57d5cedf1` |
| `feature-ui/WILLPAY_PREVIEW_MATRIX.md` | 2,029 | `ef5521a13993939f` |
| `screenshots/01-overview-dark.png` | 179,510 | `0bdfbbc7d29214df` |
| `screenshots/02-sponsorship-dark.png` | 187,370 | `ad6940bba432102a` |
| `screenshots/03-policy-engine-dark.png` | 185,598 | `83dbc9f689789060` |
| `screenshots/04-policy-optimizer-dark.png` | 184,462 | `9408497af88589fa` |
| `screenshots/05-gas-streams-dark.png` | 178,489 | `3f76a2ec733b2243` |
| `screenshots/06-security-center-dark.png` | 187,801 | `e22e293d9b244f0f` |
| `screenshots/07-accounting-dark.png` | 187,537 | `b17429ac6e7e3616` |
| `screenshots/08-analytics-dark.png` | 176,531 | `dbe7ada5bb83ae26` |
| `screenshots/09-sponsor-intelligence-dark.png` | 175,113 | `df3eeee8bcbd6486` |
| `screenshots/10-developer-hub-dark.png` | 174,671 | `d1b4cde00ef28e01` |
| `screenshots/11-proof-verification-dark.png` | 182,667 | `62580495a9691424` |
| `screenshots/12-transactions-dark.png` | 172,960 | `aa11b5e6cf711170` |
| `screenshots/13-reservations-dark.png` | 193,905 | `1b4ef74adbc0ea80` |
| `screenshots/14-trust-dark.png` | 187,251 | `eb088caecf1b0ded` |
| `screenshots/15-entitlements-dark.png` | 186,820 | `67bfc63ecbf7fdf2` |
| `screenshots/16-settings-dark.png` | 182,811 | `08475411d161fc06` |
| `screenshots/17-overview-light.png` | 178,793 | `61f5ce989b8c8fd9` |
| `screenshots/18-proof-light.png` | 182,290 | `63f30c8d89aa1cc0` |
| `screenshots/19-overview-mobile.png` | 69,574 | `9da222fc4a180071` |
| `screenshots/20-proof-mobile.png` | 70,025 | `963f09fd3337efb7` |
| `screenshots/21-not-found-dark.png` | 176,006 | `6c63fe97741b1dee` |
| `screenshots/22-security-mobile.png` | 70,172 | `096e3c711e74e313` |
| `screenshots/23-security-light.png` | 186,400 | `3fc3bb2b90998e66` |
| `screenshots/final-live-overview.png` | 176,324 | `a967e8c8a5eaec8c` |
| `screenshots/final-live-proof-verification.png` | 182,937 | `aaad6ee6a9d31fa5` |
| `screenshots/final-live-security-center.png` | 182,615 | `d25ddccd1213e9a9` |
| `screenshots/final-overview.png` | 151,229 | `493e87015ba90528` |
| `screenshots/final-proof-verification.png` | 165,059 | `35c99f5cc5537178` |
| `screenshots/final-security-center.png` | 187,801 | `e22e293d9b244f0f` |
| `screenshots/frost-live-ai-dark.png` | 173,356 | `f37152f9fe88d0dd` |
| `screenshots/frost-live-overview-dark.png` | 189,606 | `02f856e923b7792a` |
| `screenshots/frost-live-overview-mobile.png` | 64,292 | `2fe0db9aef2990e6` |
| `screenshots/frost-live-proof-dark.png` | 185,446 | `2e56385736622a27` |
| `screenshots/frost-live-security-dark.png` | 187,984 | `d1019b4b11a2fd3c` |
| `screenshots/playground-full.png` | 618,097 | `d65aa07ac758c010` |
| `screenshots/screenshot-report.json` | 7,920 | `a0653673c9ac4e0c` |
| `submission/DEADLINE_REGISTRATION_CHECKLIST.md` | 6,968 | `27bfcaab153a34bc` |
| `submission/EMAIL_DECISION_BRIEF_DEC15.md` | 7,070 | `9a7aa1afe46e9b15` |
| `submission/EMAIL_FINAL_DRAFT_DEC15.md` | 5,227 | `1ce5f6453384020b` |
| `submission/FINAL_FORM_DRAFT.md` | 35,442 | `6a02266f6dde5878` |
| `submission/FULL_STACK_REDEPLOY_PLAN.md` | 19,995 | `894c2d5f2ec3f974` |
| `submission/LIVE_PROOF_PLAN.md` | 19,431 | `1a3b6b8f96a8a046` |
| `submission/README.md` | 1,950 | `6f75b801287f12a3` |
| `submission/REGISTRATION_TRACK_OWNER_PACK.md` | 10,989 | `8cdcbde205e83b9f` |
| `submission/SUBMISSION_DAY_RUNBOOK.md` | 12,202 | `f66408826c92d1fd` |
| `submission/SUBMISSION_PREVIEW.png` | 534,662 | `3bdde4a9e3abfa85` |
| `submission/make_preview.py` | 10,165 | `abdca802fab57ddb` |
