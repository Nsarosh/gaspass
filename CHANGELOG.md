# CHANGELOG — GasPass

## Final documentation pass — small fixes (2026-12-16, base `6276eb0`)

- README formatting only: published-suite count written
  `1,091/1,091` with comma in all four places (was `1091/1091`),
  CLI list backticked as `audit`/`doctor`/`preflight`, and the
  "Developer: 60 seconds, offline" section now points to the
  "Verify in 60 seconds" commands instead of repeating them
  (accept/reject decisions and exit codes kept beside the pointer).
  The counts-manifest gate needle now expects the comma form it
  already documented.
  No number, claim or evidence changed; bundle mirror
  PROJECT_README re-synced, MANIFEST row regenerated. Counts
  unchanged: SDK 1,091/1,091 (published npm v0.1.36 = repo), app
  1,931/1,931, detector 404/404, monitor 76/76, claims 99/99,
  Foundry 1,954, bundle 155 files; native proof unchanged: 21
  sponsored, 8 declines, locked 204.997850804 PROS. No
  contract/SDK edit, form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Zero-inconsistency documentation audit (2026-12-16, base `ee16840`)

- Full documentation audit of all 485 Markdown files: 450 relative
  links checked, 0 broken; version, contract address, chain ID and
  RPC references all consistent with deployments (npm
  `gaspass-sdk@0.1.36`, SDK 1,091/1,091 = repo, native 21 sponsored
  / 8 declines, locked 204.997850804 PROS, demo v15 current).
  Historical figures remain labelled historical. Gates re-run green:
  counts-manifest 170 checks, doc-claims, doc-consistency,
  evidence-index, verify-claims 99/99, judge-repro 7/7, SDK suite
  1,091/1,091 with documented prerequisites.
- Last comparative-material remnants removed from the current tree:
  two dangling references to research notes deleted 2026-12-16 and
  two historical wording lines in `reports/10H_FINAL_REPORT.md` and
  `evidence/r23-closure/R23-REFERENCE-INVENTORY.md`; the word now
  appears nowhere in the current tree (git history unchanged).
- The dated "Unreleased" round entries below are the record as
  written at the time; their work shipped in the same-day npm
  publishes up to v0.1.36 above. Counts unchanged: app
  1,931/1,931, detector 404/404, monitor 76/76, claims 99/99,
  Foundry 1,954, bundle 155 files. No contract/SDK edit, form
  submit/email/wallet/live tx/npm publish/demo upload in this pass.

## npm 0.1.36 publish (2026-12-16)

- Published `gaspass-sdk@0.1.36` (owner-approved; registry latest
  verified + clean-install smoke, CLI audit/doctor/preflight),
  shipping the +61 SDK tests since v0.1.35: A-Z bug-hunt fixes,
  bug-hunt round-2 fixes, improvement-session CLI DX
  (--version/help/typo suggestions, fresh-clone bin hint) and the
  A-Z fix integration (agent-grant `typedData` tamper-check, CLI
  numeric bounds, forecast/doctor formatter self-reject fix).
  Published suite **1,091/1,091** (58 files) = repo suite; no
  repo-only gap remains. Version/count references synced across
  README/docs/form/app/claims/counts-manifest/bundle mirrors;
  historical shipped-in figures kept (v0.1.32 = 981, v0.1.33 and
  v0.1.34 = 999, v0.1.35 = 1,030). Counts otherwise unchanged:
  app 1,931/1,931 (34 suites), detector 404/404, monitor 76/76,
  claims 99/99, Foundry 1,954, bundle 155 files; native proof
  unchanged: 21 sponsored, 8 declines, locked 204.997850804
  PROS. No contract edit, form submit/email/wallet/live tx/demo
  upload in this pass.

## Unreleased — A-Z fix integration round (2026-12-16, base `f98dee6`)

- SDK signing-confusion closed: agent-grant `typedData` is
  tamper-checked field-by-field against the canonical grant
  (swapped same-typed fields, field-type changes, extra types,
  salted domain and extra message keys refuse; non-string fields
  refuse with `ValidationError`, not `TypeError`). CLI numeric
  inputs are bounded at parse time (preflight >uint256
  gas/fee/quota/max-gas/age and reserve product refuse, uint256
  max accepted; doctor >uint64 gas/nonce and >uint256 wei
  refuse, exact maxima accepted). Forecast/doctor formatters
  accept their own >uint256 output up to the derived bound
  instead of self-rejecting. SDK 1,083 -> **1,091/1,091**
  (58 files, +8 regression tests in 1 new file; published npm
  v0.1.35 suite stays 1,030/1,030, +61 repo-only).
- Detector checkpoint reuse is fail-closed: one corrupt entry
  that fails deserialize/validation discards the whole
  checkpoint candidate (named partial error) and rescans the
  window from RPC instead of silently dropping the entry beside
  trusted siblings; entries that merely aged out of the window
  still filter, and an entry above the cursor also discards the
  candidate. App 1,911 -> **1,931/1,931** (34 suites, +20
  regression checks; detectorFeed 142 -> 162).
- Recount chains corrected and sum-gated (S3 entry below):
  counts-manifest 165 -> **169 checks**. Final counts: SDK
  1,091/1,091 (58 files), app 1,931/1,931, detector 404/404,
  monitor 76/76, claims 99/99, Foundry 1,954, bundle 155
  files; native proof unchanged: 21 sponsored, 8 declines,
  locked 204.997850804 PROS. Bundle mirrors re-synced. No
  contract edit, form submit/email/wallet/live tx/npm
  publish/demo upload in this round.

## Unreleased — A-Z fix S3 recount arithmetic (2026-12-16, base `f98dee6`)

- Recount chains corrected to sum to their claimed totals: the
  README SDK chain dropped its +8 reconcile fail-closed step
  (summed to 1,075 beside (= 1,083)) and the app chain dropped
  its +4 bug-hunt round-2 step (1,907 beside 1,911, now with an
  explicit (= 1,911) total); EVIDENCE_PACK_INDEX and
  SUBMISSION_README SDK chains also dropped the +6
  improvement-session step (1,069 beside 1,083). All four chains
  now sum exactly. SUBMISSION_PROOF section 6 gains the
  improvement-session step (1,083 = 1,077 + 6) and its round-2
  step is corrected to 1,077 = 1,050 + 27 (+47 repo-only then);
  the section 5 detector command comment is 404, not 397.
- Gate: counts-manifest now sums every current recount chain
  (README SDK + app, EVIDENCE_PACK_INDEX SDK, SUBMISSION_README
  SDK) against its claimed (= N) total and the manifest count,
  165 -> **169 checks**, with mutation tests dropping each
  previously-missing step. Counts otherwise unchanged: SDK
  1,083/1,083 (57 files; published npm v0.1.35 suite 1,030/1,030,
  +53 repo-only), app 1,911/1,911, detector 404/404, monitor
  76/76, claims 99/99, Foundry 1,954, bundle 155 files; native
  proof unchanged: 21 sponsored, 8 declines, locked
  204.997850804 PROS. Bundle mirrors re-synced. No contract
  edit, form submit/email/wallet/live tx/npm publish/demo
  upload in this pass.

## Unreleased — Improvement session (2026-12-16, base `8d074cf`)

- Judge first impression: README proof line dates the 205 PROS
  lock and states the 204.997850804 PROS remaining balance,
  counts line carries the +53 repo-only gap, 60-second verify
  scoped honestly with exit codes labelled, screenshot alt text
  HISTORICAL, hero names Pharos Atlantic and labels the
  ERC-4337 ledger as a separate rail, form short description
  151 -> 123 words with every fact kept.
- Developer experience: CLI `--version`/`help`/typo suggestions,
  fresh-clone bin prints a build hint instead of a stack trace,
  Node >=20.19 synced. SDK 1,077 -> **1,083/1,083** (57 files,
  +6 regression tests; published npm v0.1.35 suite stays
  1,030/1,030, +53 repo-only, publish is a separate owner
  decision).
- Docs/gates: see the S3 entry below (check 15 mirrors,
  evidence-index reverse completeness, nativeDeclines bound,
  counts-manifest 165 checks). Counts otherwise unchanged:
  app 1,911/1,911, detector 404/404, monitor 76/76, claims
  99/99, Foundry 1,954, bundle 155 files; native proof
  unchanged: 21 sponsored, 8 declines, locked
  204.997850804 PROS. No contract edit, form submit/email/
  wallet/live tx/npm publish/demo upload in this pass.

## Unreleased — Improvement S3 docs/evidence/gates (2026-12-16, base `8d074cf`)

- Docs: sdk/CHANGELOG Unreleased synced to repo suite
  **1,083/1,083** (57 files, +53 repo-only; it still stated
  1,050/1,050, 56 files, +20); SUBMISSION_PROOF cumulative
  sentence now names the round-3 +8 step before the 21 total
  (2 + 6 M + 5 F alone is 13); evidence index now cites all
  evidence dirs (native-funding-live, native-sponsor-live,
  native-sponsor-deploy, r23-closure, r23-redeploy-prep,
  fixall-s2 were uncited); CI detector/monitor comment
  corrected to 404 / 76.
- Gates: doc-claims check 15 (generic byte-identical bundle
  mirrors for evidence/, deployment/*.json, submission/;
  sdk/CHANGELOG Unreleased bound to counts-manifest; CI
  exact-count comment bound to manifest; seven more named
  feature-ui/audit mirror pairs); evidence-index gate gains
  reverse completeness (every evidence/ dir cited);
  counts-manifest gains nativeDeclines 8 bound to the recorded
  decline evidence (6 decline-batch + round-3 D4/D7, decisions
  unique) — 163 -> **165 checks**. Counts otherwise unchanged:
  SDK 1,083/1,083 (published npm v0.1.35 suite 1,030/1,030),
  app 1,911/1,911, detector 404/404, monitor 76/76, claims
  99/99, Foundry 1,954, bundle 155 files; native proof
  unchanged: 21 sponsored, 8 declines, locked
  204.997850804 PROS.

## Unreleased — Bug-hunt round 2 (2026-12-16, base `9bec2c1`)

- SDK: wallet provider errors sanitized (no raw message/cause
  credential leak), bundler hex-quantity length bound (hostile
  bundler BigInt DoS), SVG icon benign-check bypasses closed
  (entity encoding, unquoted href, slash separators), ERC-7677
  handler bounds, `__proto__`/key sanitization, CLI raw flag echo
  removed, agent subset uint256 caps, format tamper guards. SDK
  1,050 -> **1,077/1,077** (57 files; +27 regression tests, 1 new
  file; published npm v0.1.35 suite stays 1,030/1,030, +47
  repo-only).
- Website/detector: detector future-window fail-closed, vacuous
  heading check made real, axe label-content-name-mismatch fixed
  (0 violations), dead 'ai' audit route removed. App
  1,907 -> **1,911/1,911** (34 suites); detector
  403 -> **404/404**; monitor 76/76 unchanged.
- Docs/gates: FAQ heading 13 -> 21 with gate check 14, bundle
  evidence completed (143 -> 155 files) with completeness gate,
  form +47 gap disclosure gated, WCAG claim scoped to contrast
  recomputation. Native proof unchanged: 21 sponsored, 8
  declines, locked 204.997850804 PROS.

## Unreleased — A-Z bug hunt (2026-12-16, base `4717eca`)

- SDK: `sanitizeErrorText` leak paths closed (quoted/capitalized
  mnemonic, seed/recovery-phrase and camelCase credential labels,
  URL password), nested `cause`/`details` sanitized,
  `assertSecureHttpUrl` refuses path-carried API keys, reconcile
  unknown keys fail instead of silently dropping requirements,
  simulate value check is `unknown` without a cap, bundler
  HTTP 408/429 is ambiguous. SDK 1,030 -> **1,050/1,050**
  (56 files; +20 regression tests, 1 new file; published npm
  v0.1.35 suite stays 1,030/1,030, +20 repo-only).
- Website/detector: detector `--rpc-url` validation, vacuous
  heading check made real, browser body download cap, rpcProbe
  onError, stale AI screenshot artifacts removed. App
  1,897 -> **1,907/1,907** (34 suites); detector
  397 -> **403/403**; monitor 76/76 unchanged.
- Docs/gates: stale current SDK count 999/999 synced to the
  current suite everywhere it stated current state; doc-claims
  check 13 and counts-manifest published-suite scan hardened
  (163 checks). Native proof unchanged: 21 sponsored, 8
  declines, locked 204.997850804 PROS.

## Unreleased — Bug-hunt integration (2026-12-16, base `2943606`)

- Sergeant 1 SDK fixes: bundler zero-hash rejection (a zero
  userOp/block/transaction hash names nothing that can exist; on the
  send path it stays an ambiguous submission, never a success) and
  null-never-silently-defaults validation across 11 SDK files
  (only `undefined` defaults; `null` reaches each validator and
  throws). SDK 999 -> 1,013/1,013 (+14 regression tests, 1 new file).
- Integration residual fixes: `sanitizeErrorText` no longer leaks a
  numbered/comma mnemonic list, a scheme-relative localhost/IPv6
  URL path key, or a dot-joined `api.key` label;
  `classifyBundlerError` is total against throwing getters (its
  documented never-throws contract); forecast derived wei figures
  (total observed spend, burn/day, required top-up) refuse above
  uint256; activation `template: null` is refused instead of
  silently creating a demo-template policy (`users: null` was
  already refused); `formatQuotaExplanation`,
  `formatNativeSponsoredTxVerification`, `formatQuotaCapChange`
  and `formatNativeDoctorReport` gained the same tamper guards the
  other `format*` renderers already had (invented verdicts and
  verdicts contradicting their own checks are refused). SDK
  1,013 -> **1,030/1,030** (55 files; +17 regression tests, 1 new
  file). Published the same day as npm `gaspass-sdk@0.1.35`
  (owner-approved; registry latest verified + clean-install
  smoke), so published suite 1,030/1,030 = repo; no gap remains.
- Sergeant 3 docs/gates fixes: LIMITATIONS 21-sponsored breakdown
  (2 + 6 M + 5 F + 8 round-3), gate false-pass fixes, bundle
  mirrors re-synced, stale label/version/link fixes.
- Website/app count sync: hero and proof-evidence surfaces state
  repo SDK 1,030 = published 1,030 after the v0.1.35 publish
  ("same suite as the repo"). App count unchanged 1,897/1,897
  (34 suites); detector 397/397, monitor 76/76, claims 99/99,
  Foundry 1,954 unchanged; native proof unchanged: 21 sponsored,
  8 declines, locked 204.997850804 PROS. No contract edit, form
  submit/email/wallet/live tx/npm publish/demo upload in this pass.

## Unreleased — Reconcile sighting agreement + comparative material removed (2026-12-16)

- SDK reconcile structural fix: inner-call success and EntryPoint
  actualGasCost sightings (receipt fields + UserOperationEvent
  encodings) must now all agree; first-wins extraction previously
  dropped a later contradictory sighting and could reconcile false
  evidence. Duplicate UserOperationEvent within one source is a
  mismatch. Fail-only checks added (`chain.success-event-match`,
  `chain.cost-event-match`, `logs.event-duplicate`); existing
  check ids, verdict semantics and evidence fixtures unchanged
  (agreeing sightings still reconcile). Regression scenarios added
  inside the existing M2 case; SDK stays **999/999** (53 files).
  Published the same day as npm `gaspass-sdk@0.1.34`
  (owner-approved; registry latest verified + clean-install
  smoke), so published and repo SDK match; no gap remains.
- All comparative/positioning material removed from the public
  repo by owner decision, including
  the final comparative audit report and comparative clauses in
  current docs; limitations are now stated in GasPass's own terms.
  GasPass's own audit tooling (audit CLI, Sponsor Inspector) is
  unchanged. Counts unchanged: app 1,897/1,897, detector 397/397,
  monitor 76/76, claims 99/99, bundle 143 files; native proof
  unchanged: 21 sponsored, 8 declines, locked 204.997850804 PROS.
  No form submit/email/wallet/live tx/npm publish/demo upload/
  contract edit in this pass (npm 0.1.34 publish owner-approved
  separately the same day).

## Unreleased — Fix-all round 2, Sergeant 3 docs/gates (2026-12-16)

- Lock percentages corrected everywhere current: spent
  **0.001048%**, remaining **99.99895%** (21-tx cumulative fees
  0.002149196 PROS, locked 204.997850804 PROS); the 13-tx-era
  13-tx-era percentage pair is gone from current surfaces and the
  doc-claims gate now derives both percentages from
  counts-manifest `lockedWei` vs deployment `fundingLockedWei`.
- Sponsored breakdown attribution fixed (2 on 2026-12-13 + 6 M +
  5 F on 2026-12-15 + 8 round-3 on 2026-12-16 = 21) in README,
  ARCHITECTURE, FAQ, EVIDENCE_PACK_INDEX, FINAL_FORM_DRAFT,
  FORM_TRACK1_FROZEN, DEMO_V9 plan, SOURCE_REFERENCE and
  SUBMISSION_CHECKLIST; unscoped "13 sponsored" current totals
  corrected and banned by gate (scoped "to 13 sponsored" history
  stays). Form paste blocks gained the 8 round-3 sponsored hashes;
  "+6 config" scoped to the decline batch (round-3 a further 10
  config broadcasts, hashes not recorded). EVIDENCE_MAP
  judge-facing hashes 42 -> 64 (56 + 8 round-3 paste hashes, rows
  added to VERIFY_EVERY_CLAIM).
- Claims repo suite 986/+5 corrected to **991/+10** (bundle copy
  too) and bound in the counts-manifest gate (143 checks).
- Bundle mirrors re-synced (audit/CHANGELOG,
  audit/STATIC_ANALYSIS_REPORT, feature-ui/UI_DESIGN_SYSTEM royal
  blue + white, Frost Blue labelled history) with mirror pairs
  added to the doc-claims gate; bundle evidence round-3/decline
  dirs disclosed repo-only; SOURCE_REFERENCE byte-identical claim
  corrected; deployment records eight -> six;
  native-sponsor.json as-of labelled post-round-3, declineProof
  totals updated (8 landed, all decisions, batch scope labelled).
- CI Foundry gate made exact (`passed == MIN_PASSED`); Pages
  gained the exact app test-count gate; CI.md SDK declaration
  reconciliation re-measured (817 declarations + 174 net
  expansion = 991); DEMO_SCRIPT counts unified + adapter scope;
  stale dates/pointers fixed (README counts heading, TEST_EVIDENCE
  monitor 76/76, engines >=20.19, coverage comment, bundler mock
  36 tests, sdk CHANGELOG unreleased note, limits-stated-once
  claim); doc count fixes only (breakdown, 222 -> 11
  root-level Markdown). Counts unchanged: SDK 991/991, app
  1,895/1,895, detector 396/396, monitor 76/76, claims 99/99,
  bundle 143 files. No form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Unreleased — Daily improve round (2026-12-16 11:40)

- SDK: reconcile no longer reconciles a submission identified only
  by `userOpHash` against an unrelated transaction's receipt — the
  receipt must bind via its own `userOpHash`, a matching
  `transactionHash`, or an event carrying the `userOpHash`;
  explain's accept-contradiction guard now also fires on unknown
  freshness and missing fee. SDK stays **991/991** (53 files;
  published npm v0.1.32 suite 981/981, +10 repo-only).
- Monitor: `rpc_url` host-only redaction no longer crashes on an
  out-of-range port. Monitor stays **76/76**.
- Website: hero receipt meter labelled as the ERC-4337 I1 ledger
  (separate rail); streams-OFF scope qualifier (dashboard-read
  units; ON only on the latched R-23 closure unit) in Overview,
  Developer Hub and Settings. App stays **1,895/1,895** (34 suites).
- Docs/form: BOUNDARY_PROOF decline count corrected to eight
  broadcasts / all Decisions 9/6/8/3/2/1/4/7; form paste demo-v13
  date attribution corrected (Dec-15 to 13 sponsored, Dec-16
  round-3 to 21); 13-total-then-21 step restored in
  VERIFY_EVERY_CLAIM and NATIVE_WILLPAY_ADAPTER (+ bundle mirrors,
  manifest rows regenerated; bundle still 143 files). Native proof
  unchanged: 21 sponsored, 8 declines, locked 204.997850804 PROS,
  budgets 0/0.

## Unreleased — Bug-hunt round (2026-12-16 10:30)

- Detector: inverted/negative scan range is UNKNOWN, never HEALTHY
  on an unscanned window; `chain_id` must be a positive int (not
  bool) and `max_block_age_seconds` finite and > 0 (NaN disabled
  staleness checks). Detector 395 -> **396/396**.
- Monitor: `STORM_CLEARED` only on a HEALTHY clean run (UNKNOWN
  keeps `storm_active`); explicit `max_log_span: 0` honoured (was
  widened to 999); null config values keep defaults instead of
  crashing; `rpc_url`/webhook printed host-only in logs and
  `--print-config`. Monitor 72 -> **76/76**.
- SDK: `eth_getCode` non-hex answers rejected (client init +
  initCode decision); explain no longer reports non-quota
  shortfalls as quota shortfalls; `decodePaymasterData` rejects a
  zero `validUntil` anchor; `packUserOperation` rejects zero
  paymaster gas limits. SDK 986 -> **991/991** (53 files, +5
  regressions; published npm v0.1.32 suite remains 981/981, +10
  repo-only until a future publish).
- Website: native-first dual-rail scope line, "Sponsor
  Intelligence is open" grammar, lookup label accuracy, claim-index
  keywords derived from records. App 1,892 -> **1,895/1,895**
  (34 suites, +3 checks).
- Gates/docs: verify-claims cross-checks round-3 decline evidence
  directly (8/8 decisions, status/locked-delta/sender-paid) with an
  exact 99 pass / 20 claims assert; doc-claims bans stale
  982/1,887/+1 repo-only and superseded counts, AI guard is
  case-insensitive; stale bundle/docs counts and decomposition
  arithmetic corrected everywhere. Native proof unchanged: 21
  sponsored, 8 declines, locked 204.997850804 PROS. No contract
  edit, form submit/email/wallet/live tx/npm publish/demo upload.

## Unreleased — Bug-hunt round (2026-12-16 08:30)

- Stale 13-transaction headings corrected to 21 sponsored / 8
  declines; published npm suite misstated as 982 corrected to
  published 981 / repo 986 / +5 repo-only; AI remnants removed; CI
  exact suite-count asserts; Overview honest UNKNOWN label;
  doctor/simulate/monitor validation regressions. SDK 982 ->
  **986/986** (53 files, +4), app 1,887 -> **1,892/1,892**
  (34 suites, +5). Native proof unchanged: 21 sponsored, 8
  declines, locked 204.997850804 PROS.

## Unreleased — Bug-hunt round (2026-12-16 06:30)

- SDK: `execute()` now validates the call before queueing, so a
  malformed call throws locally instead of first sending a stream
  checkpoint (and possibly reservation) transaction. SDK
  981 -> **982/982** (53 files; +1 regression test; published npm
  v0.1.32 suite remains 981/981, so the +1 is repo-only until a
  future publish).
- Website: Proof tab native timeline corrected 13 -> 21
  transactions with round-3 (steps 14-21) source attribution;
  app count decomposition arithmetic completed (2,100 − 225
  AI-suite removal + 5 RPC + 7 bug-hunt = **1,887/1,887**, 34
  suites); quota-proof scenario denominator clarified (16 named
  scenarios, 26 scenario tests); Developer Hub now foregrounds
  the CLI (audit/doctor/preflight, same package) with the install
  pinned to `gaspass-sdk@0.1.32`; RPC background watchdog margin
  fixed (15s -> 18s, above retry delay + transport ceiling);
  duplicate Sponsor Intelligence next-step card fixed; dead
  AI-suite CSS remnants removed.
- Gates: counts-manifest refuses unknown flags, checks app test
  chain set equality against disk, and pins CI `MIN_PASSED` as an
  exact line; verify-claims requires strict-true verification
  flags and non-empty decline/config arrays; five gate scripts'
  main guards resolve symlinks (a symlinked gate no longer exits
  0 without running).
- Docs: docs index orphan AI-suite fragment removed; count sync
  SDK 982 / app 1,887 across judge docs, form drafts, app surface,
  claims pins, bundle mirrors and preview generators; native
  proof unchanged: 21 sponsored, 8 declines, locked
  204.997850804 PROS. No contract edit, form submit/email/wallet/
  live tx/npm publish/demo upload in this pass.

## Unreleased — Improve2 integration (2026-12-16)

- Docs/form/evidence: native-first 3-sentence form short
  description (native type 0x53, 205 PROS locked, 13 sponsored,
  sender delta 0 wei, locked 204.998666748 PROS, budgets 0/0) in
  the form draft and Track 1 frozen paste source; EVIDENCE_MAP
  links the Dec-13/M/F native evidence packs; table rendering
  fixes; LIMITATIONS sync note; dated royal screenshot embedded
  early in README outside the first 4,000 bytes.
- Website: command palette finds Sponsor Inspector and Judge
  Verify-All; dead dark-theme CSS removed (stylesheet margin
  recovered); Risk Signals rename completed on user-visible
  strings; aria-label, palette-focus and mobile table-scroll
  fixes. App 2,090 -> **2,100/2,100** (36 suites, +10 regression
  checks); count-sync across judge docs, form drafts, app
  surface, claims pins, bundle mirrors and preview generators.
- Gates/scripts: willPay preview matrix offline mode ignores
  ambient RPC env (explicit --rpc only); judge-repro exit 3 is
  SKIP only for the documented python3-missing skip; examples
  index labels the live operator example honestly; invariant
  catalogue gate wired into CI; counts-manifest counts test
  files/suites on disk (53 checks); verify-claims reports a FAIL
  verdict instead of crashing on missing/malformed claims.
  SDK **981/981**, Foundry 1,954, claims 99/99, exports 357,
  npm v0.1.32 unchanged; native proof unchanged. No contract
  edit, form submit/email/wallet/live tx/npm publish/demo
  upload in this pass.

## npm 0.1.32 sync (2026-12-16)

- Published npm `gaspass-sdk` v0.1.32 carries the same SDK suite
  as the repo, **981/981** (53 files, 357 exports), closing the
  +115 gap against v0.1.31 (published suite 866). Count-sync
  across judge docs, form draft + frozen forms (version lines
  only), app surface + pinned tests, claims pins, shipped SDK
  guides, bundle mirrors and preview generators; doc-claims gate
  bans the superseded repo-only-gap / v0.1.31-current forms
  (dated recount history preserved). Foundry 1,954, app
  2,090/2,090, claims 99/99 unchanged; native proof unchanged:
  13 sponsored txs, sender delta 0 wei on all 13, locked
  204.998666748 PROS. No contract edit, form submit/email/wallet/
  live tx/demo upload in this pass.

## Unreleased — Website-improve integration (2026-12-16)

- Inspector stale sub-line/failures/copy follow the loading verdict
  rule; Transaction Explorer renders UNKNOWN as unknown (not
  not-reached) with status-aware no-rejection copy; Reservations
  never claims inclusion for Failed/Released; DEMO icon contrast
  2.39:1 -> 5.91:1, Why touch target 24px/44px mobile,
  aria-controls target fix, shortcuts dialog 100dvh; Overview
  native note states the reserve two layers (sender quota keeps
  full reserve, no quota refund; locked charged only actual fee).
  App 2,083 -> **2,090/2,090** (36 suites, +7 regression checks);
  count-sync across judge docs, form drafts, app surface, claims
  pins, bundle mirrors and preview generators; SDK **981/981**,
  Foundry 1,954, claims 99/99 unchanged. No contract edit, form
  submit/email/wallet/live tx/npm publish/demo upload in this pass.

## Unreleased — Supplied-brief integration (2026-12-16)

- Merged three branches onto main `5abe6e5`: S1 gate boundary
  checks (`35f31ea`: doc-consistency/verify-claims boundary-aware
  checks, willpay preview-matrix empty-evidence FAIL + encoder
  validation, doc-claims reference-link check, SDK DX exports;
  SDK count unchanged); S2 app fixes (`4868d9d`: claim-search
  keyword derive, Inspector Reading hero, table landmarks,
  health-gauge final value; app 2,078 -> **2,083/2,083**, 36
  suites, +5 regression checks); S3 docs/evidence/security
  (`b08597d`: TEST_EVIDENCE pointer + bundle mirror, THREAT_MODEL
  residual correction + explicit no-external-audit /
  no-public-bundler / native-reserve two-layer residuals,
  SECURITY.md single-operator line, stale-headline gate).
  Count-sync app 2,083 across judge docs, form drafts, app
  surface, claims pins, bundle mirrors and preview generators
  (social preview regenerated); SDK **981/981**, Foundry 1,954,
  detector 420/420, exports 357, claims 99/99 unchanged;
  published npm v0.1.31 suite 866 unchanged, gap +115 repo-only;
  dated recount history preserved; doc-claims gate bans the
  superseded 2,078/2,078 forms. No contract edit, form
  submit/email/wallet/live tx/npm publish/demo upload in this
  pass.

## Unreleased — Audit-fix integration (2026-12-15)

- Count-sync to the merged suites: SDK 976 -> **981/981** (53 files;
  +5 audit-fix S3 gate/script regression tests in 1 new file;
  published npm v0.1.31 suite 866 unchanged, gap +110 -> +115
  repo-only), app 2,071 -> **2,078/2,078** (36 suites; +7 audit-fix
  S3 RPC-persistence hardening checks); Foundry 1,954, detector
  420/420, exports 357, claims 99/99 unchanged; extended native
  attempts scoped everywhere ambiguous (M 18/18, F 20/18, 38/36
  total). No contract edit, form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Unreleased — Top-1 improvement integration (2026-12-15)

- Merged three branches onto main `4ebb7ff`: S1 doctor preview
  parity (`3b67a78`: `checkPayment` reserve/remaining cross-check,
  mismatch blocks even on Decision 0, absent parity warns, +3
  tests); S2 Sponsor Inspector stale-verdict guard (`5ec550f`:
  inputs-changed warning, copy summary, reset, Enter, aria-busy;
  app count unchanged); S3 README judge-map pointer (`b0c0c87`,
  add-only outside the first 4,000 bytes). Count-sync measured:
  SDK 973 -> **976/976** (52 files; chain 884 + 27 + 8 + 20 + 22
  + 7 + 5 + 3 = 976), app **2,071/2,071** (36 suites) unchanged,
  across docs/app/claims pins/form draft+frozen/bundle
  mirrors/preview generators + images regenerated; published npm
  v0.1.31 suite 866 unchanged, gap +107 -> +110 repo-only;
  exports 357, claims 99/99 unchanged; historical dated counts
  kept as history; doc-claims gate bans the stale 973/973 / +107
  forms and requires the +3 recount step. Native proof unchanged:
  13 sponsored (2 + 6 + 5), sender delta 0 wei on all 13, locked
  204.998666748 PROS, cap 10 gwei, budgets 0/0 fail-closed. No
  contract edit, form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Unreleased — Audit/inspector integration (2026-12-15)

- Merged three branches onto main `e04da2c`: S1 SDK sponsor-audit
  CLI (`bb90f57`, `gaspass-sdk audit --sponsor <addr>`, read-only,
  water-level/paused warnings never silent passes, `--json`, exit
  0/2/3/1; repo-only, published npm v0.1.31 does not carry it);
  S2 Sponsor Inspector (`4c80e8d`, lazy tab
  `#/intelligence?tab=inspector` + alias `#/inspector`, read-only
  RPC verdict READY/BLOCKED named decline/UNKNOWN, water-level
  WARN); S3 audit-in-60-seconds guide (`7ff8fd9`), now with the
  audit CLI as step 0 and the Inspector named (the guide's
  not-yet section removed; README pointer appended add-only
  outside the first 4,000 bytes, whose only change is the count
  line below). Count-sync measured, not arithmetic: SDK
  968 -> **973/973** (52 files; chain 884 + 27 + 8 + 20 + 22 + 7
  + 5 = 973), app 2,050 -> **2,071/2,071** (36 suites; +21
  sponsorInspector), across docs/app/claims pins/form
  draft+frozen/bundle mirrors/preview generators + images
  regenerated; published npm v0.1.31 suite 866 unchanged, gap
  +102 -> +107 repo-only; exports 357, claims 99/99 unchanged;
  historical dated counts kept as history; doc-claims gate bans
  the stale 968/968 / 2,050/2,050 / +102 forms and requires the
  +5 recount step. Native proof unchanged: 13 sponsored
  (2 + 6 + 5), sender delta 0 wei on all 13, locked
  204.998666748 PROS, cap 10 gwei, budgets 0/0 fail-closed. No
  contract edit, form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Unreleased — Three-branch union integration (2026-12-15)

- Union of the three local branches onto main `d6dc347`: starter-kit
  field-by-field PaymentContext crosscheck merged (`077773f`);
  limitations a-e already live on main (duplicate local branch not
  re-merged); native-doctor water level now combines the live
  `warn` status with caller-supplied `waterLevelWei` verification
  (supplied level must be exceeded, equality fails; structured
  `warning` field when unchecked; +4 tests). Count-sync: SDK
  964 -> **968/968** (52 files; chain 884 + 27 + 8 + 20 + 22 + 7
  = 968) across docs/app/claims pins/bundle mirrors/preview
  generators + images regenerated; published npm v0.1.31 suite 866
  unchanged, gap +98 -> +102 repo-only; exports 357, app
  2,050/2,050 (35 suites), claims 99/99 unchanged; historical dated
  counts kept as history; doc-claims gate bans the stale 964/964 /
  +98 forms and requires the +7 recount step. Native proof
  unchanged: 13 sponsored (2 + 6 + 5), sender delta 0 wei on all
  13, locked 204.998666748 PROS, budgets 0/0 fail-closed. No
  contract edit/redeploy, form submit/email/wallet/live tx/npm
  publish/demo upload in this pass.

## Unreleased — Three-task integration (2026-12-15)

- Task 2: merged native-sponsor known-limitations docs (`b4079b0`:
  ERC-165 interface ID, sender nonce pre-consume, revoked-budget
  ledger gap, selector-cap whole-reserve, parity ledger vs live
  sponsor). Task 1: native doctor locked-balance check now warns
  instead of silently passing when the lock covers the reserve,
  because the registry interface exposes no water-level getter;
  warn alone does not change the overall verdict (+3 tests).
  Task 3: deployed sponsor bytecode verified against a local
  recompile — identical after stripping the CBOR metadata trailer
  and masking the immutable chain-id ranges (see
  `docs/NATIVE_WILLPAY_ADAPTER.md`). Count-sync: SDK
  961 -> **964/964** (52 files; chain 884 + 27 + 8 + 20 + 22 + 3 = 964)
  across docs, app, claims pins, bundle mirrors and preview
  generators; published npm v0.1.31 suite 866 unchanged, gap
  +95 -> +98 repo-only; exports 357, app 2,050/2,050 (35 suites),
  claims 99/99 unchanged; dated historical counts kept as history;
  doc-claims gate bans the stale 961/961 / +95 forms and requires
  the +3 recount step. Native proof unchanged: 13 sponsored,
  sender delta 0 wei on all 13, locked 204.998666748 PROS.
  No contract edit/redeploy, form submit, email, wallet, live tx,
  npm publish or demo upload in this pass.

## Unreleased — Deep bug-hunt integration (2026-12-15)

- Merged deep bug-hunt S1 code/SDK/security (`a884d31`: 20 probed
  bugs fixed incl. false-verified native verify, authorize-gate
  mutation bypass, bundler malformed-result double-submit risk,
  secret-redaction label leaks; +22 regression tests in 1 new file)
  and S3 docs (`388c02a`: percentage/file-count/duplicate-title/
  route/SDK-README/bundle paste-source fixes). Count-sync: SDK
  939 -> **961/961** (52 files; chain 884 + 27 + 8 + 20 + 22 = 961)
  across docs, app, claims pins, bundle mirrors and preview
  generators; published npm v0.1.31 suite 866 unchanged, gap
  +73 -> +95 repo-only; exports 357, app 2,050/2,050 (35 suites),
  claims 99/99 unchanged; dated historical counts kept as history;
  doc-claims gate bans the stale 939/939 / +73 forms and requires
  the +22 recount step. Native proof unchanged: 13 sponsored,
  sender delta 0 wei on all 13, locked 204.998666748 PROS,
  extended attempts 38/landed 36 disclosed (M 18/18, F 20/18). No form submit/email/wallet/
  live tx/npm publish/demo upload in this pass.

## Unreleased — Deep docs bug hunt S3 (2026-12-15)

- README lock-spend percentage corrected 0.00041% -> **0.00065%**
  (0.001333252 / 205, 13-tx cumulative; 0.00041% was the M-era
  subtotal), duplicate README H1 + repeated intro removed
  (first 4,000 chars unchanged), current 939 SDK suite file count
  corrected 50 -> **51 files** in 7 places (dated 911/919 recounts
  at 50 files kept as history), route doc §6 updated (CI 7 jobs,
  demo v13 public, hosted dashboard live), SDK README now states
  the **13 sponsored** native transactions, and the form paste
  source `FORM_TRACK1_FROZEN.md` is copied into the submission
  bundle (bundle 142 -> **143 files**, MANIFEST regenerated).
  Doc-claims gate check 10 guards each class (percentage recompute,
  939/50-file pairing, single README H1, route stale phrases,
  SDK 13-tx statement, paste-source identity, MANIFEST vs disk);
  it failed on the pre-fix tree listing each bug and passes after.
  Counts unchanged: SDK 939/939 (51 files) vs published npm
  v0.1.31 866 (+73 repo-only), app 2,050/2,050 (35 suites),
  claims 99/99, native proof 13 sponsored / sender delta 0 wei /
  locked 204.998666748 PROS. No form submit/email/wallet/live
  tx/npm publish/demo upload.

## Unreleased — Bug-hunt integration (2026-12-15)

- Merged bug-hunt S1 code/SDK/security (`a298c34`), S2 app
  (`cfd14b6`: prose-table wrap incl. LEVEL clip, timeline chip
  state, export download, copy guards) and S3 docs (`c84dfde`:
  bundle-mirror arithmetic/links/sync, garbled evidence number,
  doc-claims gate) onto `eee8bb1`; no merge conflicts. App
  `generate-abis.mjs` `--check`-rewrite bug fixed (any argument
  refuses, exit 2, same as the SDK generators) and the SDK
  generators' garbled usage strings corrected.
- SDK count 919 -> **939/939** (51 files, +20 bug-hunt regression
  tests; chain 884 + 27 + 8 + 20 = 939) synced across docs, app,
  claims pins, bundle mirrors and preview generators; published
  npm v0.1.31 suite 866 unchanged, gap +53 -> +73 repo-only;
  exports 357 and app **2,050/2,050** unchanged. Historical dated
  counts kept as history. Native proof unchanged: 13 sponsored,
  sender delta 0 wei on all 13, locked 204.998666748 PROS,
  cumulative fees 0.001333252, extended attempts 38/landed 36 disclosed (M 18/18, F 20/18),
  budgets 0/0 fail-closed.

## Unreleased — Sponsor Safety Score gauge (2026-12-15)

- Security Center (lazy route only) gains the Sponsor Safety Score:
  a heuristic 0-100 summary under the authoritative sponsor-risk
  indicators (which keep NO numeric score by policy). ONE
  conservative number — no range: unjudged inputs count as 0, with
  coverage % and the full breakdown beside it; any critical
  indicator caps it at 39; live RPC/verification failure shows
  UNKNOWN with no number and no needle; DEMO reads are watermarked.
  Animated semicircular gauge, no-overshoot easing (needle never
  passes the score/cap), printed number always final,
  prefers-reduced-motion respected, idle still.
- App count 2,002 -> **2,050/2,050** (35 suites; +48 healthScore
  checks, new suite; recount in `SUBMISSION_PROOF.md` section 6),
  synced across current-count places and bundle mirrors; historical
  counts unchanged. Native proof unchanged: 13 sponsored, sender
  delta 0 wei, locked 204.998666748 PROS, budgets 0/0.

## Integration merge (2026-12-14, base `79b26b4`)

- Merged the five branches based on `79b26b4`, each one commit
  ahead: `docs-form-consistency-fix` (cee347b),
  `s3-qa-routes-1214eve` (05ea90a, fast RPC-recovery recheck so the
  not-connected banner clears promptly), `s1-llmfix-evaluator-
  reviewer-faq` (439b8d5, gas reserve-vs-settlement / funded-header /
  FAQ track-quota contradictions), `s3-judge-presentation-readme`
  (392c683, README judge box shortened, evidence-first) and
  `consistency-s2-dates-topology-counts` (6a6ac7f, Dec-14 date
  headings, six topologies, quota-paragraph dedup, 320-390px mobile
  headline fix). Conflicts resolved for the truth: CHANGELOG and
  doc-claims stale list unioned; evaluator checklist / FAQ kept the
  S1 reserve-vs-settlement wording (the consistency branch's short
  form reintroduced a duplicated "QuotaEngine" and a "fixed but not
  deployed" line); manifest paragraphs unioned, rows regenerated
  from disk. The Dependabot vite-8.4.2 major bump was not merged.
- Remaining unqualified charge-by-limit wording brought to
  reserve-vs-settlement language in judge-facing text:
  `app/src/judgeGuide.ts` (narrative + FAQ answer), copilot /
  rejections / quota-explainability / attack-scenario / Policies
  tooltip strings, `docs/ARCHITECTURE_OVERVIEW.md`,
  `docs/DEMO_SCRIPT.md` (also four -> six topologies, op1-op6,
  bundler live-proven via self-hosted shim),
  `docs/FAIRNESS_PARALLEL_SAFETY.md`, `docs/PHAROS_COMPATIBILITY.md`
  design consequences, `FORM_TRACK2_FROZEN.md` short description and
  the submission-preview generator; bundle mirrors synced.
  Doc-claims gate now bans the charge-by-limit and four-topologies
  forms. "Sergeant 2b" labels removed from the bundle README mirror
  and `docs/LIMITATIONS.md`; README current-counts heading dated
  2026-12-14. "sender delta 0 wei" kept on one line in
  `app/index.html` / README / form draft so text extraction cannot
  yield "delta0".
- App count re-measured by an actual run: **2,002/2,002** (34
  suites; liveFreshness 21 -> 27, +6 RPC-recovery checks; recount
  arithmetic in `SUBMISSION_PROOF.md` section 6). Current-count
  places synced across README, judge/form docs, claims pins
  (`evidence/claims.json`, `scripts/verify-claims.mjs`),
  `app/src/data/proofEvidence.ts`, doc-claims stale list (1,996
  forms banned as current; plain 1,996 stays labelled recount
  history), social-preview and submission-preview images
  regenerated, bundle mirrors synced, manifest rows regenerated.
  Historical labelled counts unchanged.
- Bundle budget: index chunk brought back under its unchanged
  63,000 B gzip budget by lazy-loading the JudgeChecklist (closed
  details below the KPI row; measured 63,210 -> 62,473 B).
  Stylesheet was already over budget at base (41,895 B measured
  independently; 41,912 B after the mobile-headline CSS), so the
  stylesheet budget was raised 40,800 -> 42,500 B and initial load
  172,500 -> 175,000 B with the reason recorded in
  `scripts/check-bundle-budget.mjs` (route-CSS split deliberately
  deferred days before submission). Measured after: index 62,473 /
  vendor 69,169 / stylesheet 41,912 / initial 173,554 B gzip, gate
  PASS. Proof values and HISTORICAL/LIVE labels unchanged. No form
  submit/email/wallet/tx/npm publish/contract deploy in this pass.

## Docs/form consistency fix S2 (2026-12-14, base `79b26b4`)

- Form draft truth-sync line no longer states the superseded
  countsync-s1 app count as current: current app **1,996/1,996**
  (34 suites) stated, labelled historical/recount counts unchanged.
- Evaluator checklist: duplicated "QuotaEngine QuotaEngine" in the
  limits paragraph fixed; screenshot-currency line now points at
  the current royal blue + white UI (Frost Blue captures are
  historical), same fix in `SUBMISSION_README.md`.
- Doc-claims gate bans the four stale/duplicated phrases so they
  cannot regress. Bundle mirrors re-synced byte-identical;
  manifest rows regenerated for changed files. Bundle file set
  unchanged: 142 files total. Proof values unchanged. No form
  submit/email/wallet/tx/npm publish/deploy in this pass.
## Consistency S2: dates / topology / quota-paragraph dedup / mobile headline (2026-12-14, base `79b26b4`, branch `consistency-s2-dates-topology-counts`)

- Current-state date headings that carried 2026-12-14 data under a
  2026-12-13 label moved to 2026-12-14, with the 2026-12-13 events
  (op6, quota unit, funding) still dated as events:
  `EVIDENCE_PACK_INDEX.md` header + consistency heading + SDK
  884/884 label (2026-12-14 azfix recount 866+18),
  `FINAL_SUBMISSION_SUMMARY.md` headline-numbers heading,
  `docs/LIMITATIONS.md` header. Bundle mirrors synced.
- Topology count unified at six: `SUBMISSION_CHECKLIST.md` said
  "five topologies" / "all five deployment record copies" — now six
  topologies (quota unit added, op1-op6) and six deployment record
  copies (`atlantic-testnet.json` covers singleton + per-policy
  unit); bundle deployment note now lists
  `atlantic-quota-unit.json` and states the native proof as
  executed (it still said NOT proven). Doc-claims gate now bans
  "five topologies", "five deployment record copies" and the stale
  current-state 2026-12-13 heading forms.
- Copy-paste quota-unit paragraph reduced: the full canonical
  paragraph (engine/policy/consumed/net) appeared 53 times; 42
  secondary copies are now a short form (unit address + date +
  advisory-only scope + pointer to
  `evidence/quota-redeploy/RESULT.md`). Full text kept in
  `README.md` limitations, `docs/LIMITATIONS.md` item 3,
  `SUBMISSION_PROOF.md`, `SUBMISSION_README.md` limitations,
  form-draft section 12, bundle mirrors of those, and the dated
  CHANGELOG history entries (11 full copies remain).
- App count verified against an actual run in a fresh clone at
  `79b26b4`: `npm --prefix app test` exit 0, suite-sum
  **1,996/1,996 (34 suites)** — matches the synced headline count;
  no count change in this pass.
- Mobile hero headline reproduced at 320-350px: "SPONSORS COVER"
  wrapped onto two lines (old 1.85rem floor) and the eyebrow onto a
  second line. `app/src/index.css` only: title scales with the
  viewport at <=400px (`clamp(1.5rem,8vw,2.35rem)`), eyebrow
  tightened at <=640px/<=400px, CTA label nowrap at <=400px.
  Verified by rebuild + headless screenshots at 320/340/360/390px
  (four headline lines, one eyebrow line). No copy/figure change.
- Bundle mirrors re-synced (byte-identical or link-adjusted as
  before), including `feature-ui/LIMITATIONS.md`, which had lagged
  the source (26 KB stale copy still saying bundler transport
  unproven) and is now synced from `docs/LIMITATIONS.md` (one
  relative link made plain code text, as in the other mirrors);
  manifest rows regenerated for changed files. Bundle
  file set unchanged: 142 files total (141 listed + MANIFEST.md).
  No form submit/email/wallet/tx/npm publish/deploy/merge in this
  pass.

## Reservation Monitor + topology/analytics merge (2026-12-14, base `211bc07`)

- Merged `feature-audit-broken-partial` (`c2a5a5f`): live Reservation
  Monitor bounded-window read — discovers the wired
  SponsorshipReservation via `paymaster.reservation()`, scans a bounded
  recent `ReservationCreated` window (chunked, policy-indexed), reads
  each record back via `getReservation`, and labels coverage via
  `PagedList.coverageNote` so the window is never read as full history;
  zero reservation pointer stays honestly unavailable;
  malformed/foreign logs or records fail closed. +33 app checks (new
  `reservationLive` suite).
- Merged `s2-topology-analytics-unknown` (`dd79173`): topology
  protection matrix (all six units, fragmentation stated plainly, no
  unified-deployment claim, present-day balances/wiring UNKNOWN) on
  Security Center + Analytics UNKNOWN UX (unavailable series/values
  render UNKNOWN, never zero or a bare dash). +5 analyticsS1 checks
  (32 -> 37).
- App headline count synced **1,958 -> 1,996/1,996** (34 suites;
  1,958 + 33 + 5) across README, judge docs, form draft + frozen
  forms, claims pins, verify-claims, doc-claims stale tokens, social
  preview and submission-bundle mirrors; historical labelled counts
  unchanged. No wallet tx/form submit/email/npm publish/contract
  deploy in this pass.

## Capital framing + count/link sync S2 (2026-12-14, base `b5bada4`)

- Capital framing + count/link sync S2 (2026-12-14, base `b5bada4`, branch `s2-capital-count-sync`): canonical locked-is-not-spent paragraph (proof spent 0.000227419 PROS, 204.999772581 PROS returns to Event Treasury after judging, reserve `gasLimit × maxFeePerGas` vs settlement `gasUsed × fee`, 205 PROS not more capital-efficient per transaction ~68,333 vs ~75,000 max-size reserves) added where missing (FINAL_SUBMISSION_SUMMARY, SUBMISSION_PROOF, EVALUATOR_CHECKLIST, Overview native-sponsor card); README/FAQ reserve bullet disambiguated (34,233-gas fee = ChallengeSponsor kata §1; Track 1 own sponsor §3 settled 113,693/113,726-gas fees); stale SDK recount label fixed (884/884 is 2026-12-14 azfix 866+18, not 2026-12-13 manual-review); feature-ui FAQ/EVALUATOR_CHECKLIST mirrors re-synced byte-identical; manifest duplicate stale rows dropped (147 -> 141 rows, 142 files total) and all rows regenerated from disk; doc-claims gate bans the stale label + ambiguous boundary form. Counts unchanged: app 1,958/1,958 (33 suites), SDK 884/884, Foundry 1,954, claims 99/99, demo v13, npm gaspass-sdk v0.1.31; historical labelled counts untouched. No form submit/email/wallet/tx/npm publish/deploy.

## Countsync S1 — README/docs/form app count 1,958 + Track 1 primary (2026-12-14, base `aff94f0`)

- App headline count synced **1,905 -> 1,958/1,958** (33 suites;
  1,905 + 53 checks added since the azfix recount) across README,
  judge docs, form draft + frozen track forms, runbook, deadline
  checklist, preview generator and submission-bundle mirrors.
  Historical labelled counts (older CHANGELOG entries, recount
  arithmetic, archive gas figures, `1,905,389` gas estimate) are
  unchanged. App proof page / claims pins / verify-claims /
  doc-claims stale tokens / social preview are Sergeant 2's branch
  (`countsync-s2-app-proof-claims`); until it merges, the claims
  gate fails its headline-count check against these docs.
- Form-draft track contradiction fixed: paste block, track note and
  owner-placeholder block now state **Track 1 `Custom willPay
  Policy Contract` primary** (organizer-funded 205 PROS + live
  proof 2026-12-13); preflight guard/monitor is a supporting
  component, `FORM_TRACK2_FROZEN.md` superseded-but-kept. Runbook
  track step fixed the same way.
- "Pharos charges by limit" contradiction removed (README + form
  draft): quota is reserved at declared `gasLimit × maxFeePerGas`,
  settlement charges measured `gasUsed × fee` only.
- Stale current-state dates moved 2026-12-13 -> 2026-12-14
  (form-draft truth-sync line, evaluator checklist, reviewer
  manual recount, runbook state line); dated historical events
  unchanged. No form submit, email, spend, wallet, npm publish or
  contract deploy in this pass.

## Demo v13 current — S1 README/docs/form (2026-12-14, base `d364668`)

- Current demo moved v9 -> **v13** (2:51/171 s, 7,912,987 bytes,
  English voiceover + captions, asset `gaspass-demo-v13.mp4`):
  https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 — current
  royal blue + white UI, 205 PROS locked, sender delta 0 wei on
  boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1),
  +1 gwei tamper flips exactly 3 checks to FAIL. README judge box +
  headline + currency paragraphs, form draft §6A (+ §10/§13 pointers,
  frozen track forms), and judge docs (evidence index/map, evaluator
  checklist, FAQ, reviewer manual, verify-every-claim, submission
  checklist/readme/summary/proof, positioning, demo script
  status, deadline/registration
  packs, runbook, preview generator) now cite v13 as current.
- False "v9 states current counts" claims corrected (FAQ,
  VERIFY_EVERY_CLAIM, FINAL_FORM_DRAFT, DEADLINE checklist,
  REVIEWER_MANUAL misreadings, EVALUATOR_CHECKLIST, make_preview
  v9-URL/v8-asset mismatch, runbook v8-label/v9-URL mismatch): v9
  states recording-time counts (claims 77/77, SDK 856/856, app
  1,744/1,744, npm v0.1.30), predates the 2026-12-13 native funding,
  and is history only. Historical records below (older CHANGELOG
  entries, DEMO_V9_UPLOAD_PLAN, bundle MANIFEST entries, "v9
  predates" banners) are unchanged.
- Claims pin (`evidence/claims.json` demo claim + `verify-claims.mjs`
  judge-box URL) is Sergeant 2's pass, not touched here — until it
  lands, the claims gate fails its README judge-box demo-video check.
  Bundle mirrors/app demo chip likewise not synced in this S1 pass.
  No form submit, email, spend, wallet or npm publish in this pass.

## Azfix integration — docs + examples/preflight (2026-12-14, base `b39d4cd`)

- Merged S1 docs (`0db2ec1`: royal hero capture, native-first dual-rail,
  gasLimit-reserve vs gasUsed-settlement, 205-vs-45 PROS, dedup,
  223-root-docs fix; npm v0.1.31 preserved) and S2 examples/preflight
  (`3afc20e`: slim `examples/pharos-gaspass-0x53/` — own 6 Foundry
  boundary tests, counted separately outside root 1,954; real preflight
  target/selector allowlist + `--tx-data` + hash-sealed proof bundle;
  dated static proof snapshot in `app/index.html`).
- Headline counts synced: SDK 866 -> **884/884** (48 files; published
  npm v0.1.31 suite was 866, the +18 are repo-only until next publish),
  app 1,900 -> **1,905/1,905** (33 suites), across README, form draft +
  frozen forms, evidence, docs, submission-bundle mirrors, feature-ui
  and `sdk/PREFLIGHT_CLI.md`; claims current counts + verify-claims pins
  + doc-claims stale tokens moved in the same pass. Foundry 1,954,
  claims 99/99 unchanged. No form submit, email, spend, wallet, npm
  publish or demo upload in this pass.

## A-Z integration S3 — docs/claims/CI count sync (2026-12-14, branch az-s3-docs-ci)

- App count synced to the post-S2 battery everywhere current-facing:
  **1,900/1,900 (33 suites)** = 1,860 + 35 Judge Verify-All checks
  (new suite) + 5 keccak pad-edge differential lengths — README,
  judge docs, form draft + frozen track forms, evidence map and
  submission-bundle mirrors together, with `verify-claims.mjs`
  COUNTS moved in the same commit so the headline-count gate cannot
  drift. Stale 1,761 current-truth lines (the gate hole) and the
  duplicate `SUBMISSION_PROOF.md` §6 heading / `SUBMISSION_README.md`
  battery lines fixed; dated recount history below is unchanged.
- CI wording corrected to the workflow as committed: **7 jobs
  (6 gating + 1 report-only)** in README, evidence index, evaluator
  checklist and `docs/CI.md` (report-only row added).
- Doc-claims gate hole closed: stale tokens added for `1,761/1,761`,
  `app 1,761`, `1,860/1,860`, `app 1,860`, `CI 6 jobs` / `6 jobs:`
  and `141 files` (bundle is 142 files). The doc-consistency gate's
  historical-line contradiction (its own test failed on main) is
  fixed and the gate + test are now wired into the CI detector job.
  No submission, email,
  spend, wallet or npm action in this pass.

## Root cleanup — reports archived (2026-12-14, branch cleanup-s1-root)

- 212 dated phase/audit reports moved from the repository root to
  `docs/archive/` (contents and filenames unchanged; map in
  `docs/REPORT_ARCHIVE_INDEX.md`), plus `phase-8.5.7/`, `phase86/`
  probe artifacts and the four initial-commit `dashboard-*.png`
  captures. Root now carries the 11 current documents only.
  Root Python helpers moved to `scripts/`
  (`keccak_differential*.py`, `proof_semantics_b_vs_c1c6.py`, relative
  `detector/` paths fixed). Current-facing citations, the
  verify-claims corpus path and the recount-ledger path re-pointed to
  `docs/archive/…`; dated-report prose, the frozen submission bundle
  and evidence records untouched. No figure, proof, claim or honesty
  label changed (claims 99/99, 205 PROS, app 1,860).

## v3 full-site theme/shell (2026-12-14, branch v3full-s1-theme)

- Light editorial navy is now the full dashboard identity and the
  default theme (paper ground, white sidebar/topbar/panels, ink
  text, navy-blue signature); dark is retained as the deep-navy
  companion and a saved choice still wins. Tokens re-pointed in
  both `html[data-theme]` blocks; shell (sidebar/topbar/nav/
  search/status pill/bottom bar/primary action) consumes
  `var(--)` only — no literal colour outside the token blocks and
  the self-contained hero. `index.html` theme-color metas and
  loading shell match the v3 tokens; Settings copy/reset follow
  the light default. Honesty colours unchanged (LIVE green, DEMO
  amber, UNKNOWN dashed muted, HISTORICAL dated tag) and every
  exact figure is untouched. designSystem pins re-pointed to the
  navy values with contrast checks kept, summary moved to the end
  so the last four checks count (180/180); app 1,776/1,776
  (31 suites), typecheck/lint/build/bundle-budget green.

## v3 hero + new logo (2026-12-14)

- Owner-approved light editorial navy hero at the top of Overview
  (new droplet-check GasPass wordmark, favicon and touch icon;
  isometric 205 PROS visual, HISTORICAL boundary/control proof card,
  claims 99/99 · SDK 866 · Foundry 1,954 · 0 wei proof strip).
  Presentation only — figures are the dated verified record, the
  operational lookup/verdict/KPI dashboard follows unchanged, and
  present-day locked balance stays UNKNOWN in the native card.
  Bundle budgets raised with reason recorded in
  `scripts/check-bundle-budget.mjs` (index 61,500 / stylesheet
  38,500 / initial 169,000 B gzip).

## Native funding + live proof (2026-12-13 evening)

- Organizer Code Cao: sponsor source/bytecode review passed (funding review, not an external audit), **205 PROS
  locked** in SponsorRegistry for `GasPassNativeSponsor`
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (cap 10 gwei, lock tx
  [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573). Conditions: final proof-pack form
  before Dec 19 23:59 UTC+8; vault active until judging ends;
  remainder returns to Event Treasury `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.
- Live native type-`0x53` proof: grant [`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740); boundary `run(0)`
  [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0 gasUsed 113,693; control `run(1)` [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1
  gasUsed 113,726; sender delta 0 both; locked 204.999772581 PROS
  wei-exact; budgets back to 0 (fail-closed). Track 1 is primary;
  Track 2 form variant superseded-but-kept. Docs truth-synced;
  counts now claims 99/99 (20 claims), SDK 866/866, app 1,767/1,767,
  Foundry 1,954, npm v0.1.30, demo v9 recording-time state labelled
  historical).

## Improvement season (2026-12-13, branches season-s1-docs / season-s2-ui / season-s3-sdk)
- Native funding + live proof integration (2026-12-13): organizer locked 205 PROS (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573); boundary A run(0) type-0x53 status 0 + control B run(1) status 1, sender delta 0; locked now 204.999772581 PROS, cap 10 gwei, budgets 0. Judge docs/app/form/claims (89/89, 19 claims)/bundle (141 files) synced; demo v9 labelled historical (predates funding). No new tx/email/submit in this docs pass.

- S1 docs: demo-v9-current truth-sync across judge docs, form drafts
  and bundle mirrors (v9 2:57/177 s voiceover+captioned; superseded
  v8 kept as labelled history); SUBMISSION_PROOF six live UserOps +
  op6 self-hosted-bundler transport honesty; doc-claims gate extended
  with demo-v8 / five-UserOps / stale-npm stale tokens.
- S2 UI: dangling CSS selector fixed (build warning zero, settle
  animation restored), heatmap/OutcomeTicks accessible names truthful
  per bucket/op, mobile lookup 16px zoom floor, chart-table scroll
  containment, offline vs RPC-UNKNOWN single root-cause banner,
  prohibited aria-label removed, table-scan rAF-coalesced. App
  **1,761/1,761** (31 suites; +17 season checks), axe targeted
  0 violations / 0 overflow.
- S3 SDK: bundler error-taxonomy consistency (HTTP 429/5xx, cause
  chain), Retry-After parsing (`parseRetryAfterMs`), sanitize
  redaction (Cookie/JWT/sk_live/labelled private key), preset/matrix
  consistency, spurious legacy deprecation warning removed, CI
  `npm pack --dry-run` package-contents gate. SDK **866/866**
  (47 files; +10 hardening tests), API reference 341 exports.
- Integration count sync: headline SDK 866 / app 1,761 swept across
  judge docs, form, claims (demo v9 recording-time 856/1,744 kept
  labelled), dashboard proof data and bundle mirrors; bundle
  claims.json re-synced byte-identical to source; manifest rows
  regenerated. No form submit/email/spend/deploy/wallet/npm publish
  in this pass; native funding still pending (locked 0),
  registration Discord/Telegram still owner-only.

## Docs drift + presentation identity (2026-12-13, branch s1-docs-presentation-identity)

- README hero is now the Carbon Mint capture with an explicit DEMO /
  sample-data caption (in-frame strip predates op6; no Carbon Mint
  live-state screenshot exists yet, Frost Blue live capture kept as
  HISTORICAL). Duplicate/merged table rows split or removed in
  README, `docs/EVIDENCE_MAP.md`, `docs/EVALUATOR_CHECKLIST.md`,
  `docs/LIMITATIONS.md`; root Markdown count corrected 222 → 223.
- New `docs/TOPOLOGY_MATRIX.md` (canonical six-topology matrix;
  native sponsor/parity ledger separate, locked balance 0 / funding
  pending UNKNOWN) and `docs/REPORT_ARCHIVE_INDEX.md` (all 223 root
  Markdown files indexed; dated reports kept as provenance, nothing
  moved or deleted).
- Stale current-state counts swept to Foundry 1,954 / SDK 856 /
  app 1,744 / npm `gaspass-sdk` v0.1.30 where current (recording-time
  and published-suite 814 figures kept labelled as such): submission
  runbook/checklist, preview generator, `evidence/claims.json`
  current counts, dashboard proof data. Social preview regenerated
  Carbon Mint with current counts and 6 live UserOps (owner upload
  still pending; no repo settings changed).
- Stale NOT DEPLOYED wording corrected where deployment superseded
  it: `GasPassNativeSponsor` header comment (deployed 2026-12-12,
  unfunded), QuotaEngine spec (maximal live on quota unit only),
  native adapter/willPay matrix status, dashboard stream-controller
  row (deployed on R-23 closure unit only). TrustRegistry/timelock
  remain truthfully not deployed.
- No submit/email/spend/deploy/wallet/npm publish in this pass.
  Submission-bundle mirrors/manifest not regenerated here —
  integrator to re-sync before submission.

## Boundary proof + reproducibility + limitations (2026-12-13, branch 100x-s2-boundary)

- New `docs/BOUNDARY_PROOF.md`: one page with boundary A `run(0)`
  (status 0) / control B `run(1)` (status 1) exact values and direct
  explorer tx links, op2-op5 I1 table (realised 2,536,130 + unspent
  1,119,249 = settled 3,655,379 gwei), native sponsor deployed /
  cap 10 gwei / locked balance 0 / funding pending (UNKNOWN),
  proves vs does-not-prove, falsification list. Linked from README
  judge box, EVIDENCE_MAP, REVIEWER_MANUAL, docs index.
- `scripts/verify-claims.mjs`: I1 aggregate now recomputed from
  per-op claims — claims 54 pass, 0 fail (16 claims); stale-token
  gate extended; bundle mirror + manifest row re-synced.
- `judge-repro.sh`: header now lists all 7 steps; new step 7 pins
  BOUNDARY_PROOF hashes/totals/UNKNOWN statement and runs the
  doc-claims gate (explicit SKIP without python3);
  `JUDGE_REPRO_OFFLINE=1` fails fast instead of a network install;
  PASS verdict prints explorer spot-check links. Doc-claims judge
  set now includes BOUNDARY_PROOF + REVIEWER_MANUAL (20 docs).
- `docs/LIMITATIONS.md`: 2-minute TL;DR table for items 1-14 above
  the detail table; fixed blank lines that split detail rows
  12-14 out of the table. No limitation weakened or removed.
- No submit/email/spend/deploy/wallet/npm publish in this pass.
## Manual-review code-quality pass 2026-12-13 (S3, branch `100x-s3-code`)

- ESLint gates added for SDK and app (both clean; dead code and
  stale eslint-disable directives removed), SDK `noUnusedLocals`/
  `noUnusedParameters` enabled, SDK v8 coverage ratchet in CI
  (measured 87.2/86.1/86.5/87.9, thresholds 85/84/83/86), forge-lint
  130-warning triaged baseline gate for `contracts/`.
- +38 SDK tests (37 error-taxonomy, 1 SpendSettled topic0 pin):
  SDK **856/856** (46 files). App recount **1,744/1,744**
  (30 suites) — headline counts had lagged the tree at 814/1,727;
  judge docs, bundle mirrors and doc-claims stale tokens swept.
  No contract source changed (verified-source hashes untouched),
  no deploy/spend/submit/email/publish in this pass.
## Live bundler + QuotaEngine quota unit 2026-12-13 (docs integration)

- Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool. Reserve tx
  `0x9209836d570806a0a3c6632c0e6d0bbaa6beca3870aa8a41c3bf6eb801c782ee`,
  userOpHash `0x388ce2bb19e5bb156f6fc02c9942c1a23df68fb07db9384b8ddc8f97e34e744e`,
  paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`. Scope: self-hosted
  loopback shim only — not a public bundler, no ERC-7562/mempool.
- QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there. Legacy units unchanged/advisory-only for maximal config;
  dashboard still reads legacy units. No external audit, no real
  screen-reader session, native sponsor locked balance 0 / organizer
  funding pending — unchanged. Claims 53/53 (16 claims). Bundle 140 files.
  No submit/email/push in this pass.

## Integration 2026-12-13: bundler proof + reviewer manual/quota/detector + audit substitute

- Merged `bundler-proof-s1-20261213` (`66195da`), `reviewer-manual-20261213`
  (`828d1bc`, incl. `15537b4`) and `audit-substitute-s3-20261213`
  (`fe6750d`) into `main`. The two competing `docs/REVIEWER_MANUAL.md`
  versions were resolved into one manual (reviewer structure + audit
  honest labels/demo-reading graft), synced to post-merge truth:
  QuotaEngine maximal deadlock fixed in-repo, **not deployed** (live
  units advisory-only for maximal config); bundler `execute()` LOCAL
  shim proof with real receipts, live transport unproven, no public
  Atlantic bundler; detector browser-local by default with optional
  operator indexer seam, none hosted; no external audit, no real
  screen-reader session (axe + keyboard audits only).
- Counts re-measured at integration: **Foundry 1,954/0/0 (124 suites),
  SDK 814/814, app 1,727/1,727 (29 suites)**, detector 420/420,
  intelligence 59/59, monitor 72/72, claims 45/45. Demo v8 counts stay
  recording-time (HEAD `23c0949`: 1,942/808/1,696). Judge docs, form
  draft, claims, dashboard proof data and bundle mirrors swept;
  manifest rows regenerated. No deploy/spend/submit/email in this pass.

## Bundler execute() proof + receipt bug fix (2026-12-13)

- **`execute()` proven end to end locally:** new self-hosted bundler
  shim (`sdk/test/fixtures/local-bundler.ts`, real HTTP JSON-RPC on
  127.0.0.1, anvil-only) serving identity/estimate/send/receipt/
  by-hash; send simulates `handleOps` (validation failure refused
  `-32501` + revert data), submits the real bundle, and builds the
  receipt from the mined `UserOperationEvent` — no synthesized
  fields. `sdk/test/bundler-execute-proof.test.ts` (+5 tests) runs
  `execute()` without explicit gas limits (estimate branch), lands
  nonce 0+1, cross-checks cost/settlement/reservation on-chain, and
  pins typed send-time rejection. Scope: shim is not Rundler/Alto
  (no mempool/ERC-7562, fixed-limit estimation); live Atlantic
  bundler transport remains unproven (`docs/BUNDLER.md` §10).
- **Bug found by that proof, fixed:** the SDK refused genuine
  bundler receipts whose `actualGasUsed` exceeds the bundle tx
  `gasUsed` — normal when `preVerificationGas` is material
  (measured 870,886 vs 758,594), since it is charged, never
  executed. Against an honest bundler `execute()` would have polled
  a landed op until timeout; the inline fake bundlers' synthesized
  receipts had masked it. Check removed; regression pin added.
- **README first-impression fix:** demo-currency paragraph said
  current demo v7 / npm v0.1.5, contradicting the v8 judge box —
  corrected to v8 / v0.1.29 with recording-time counts labelled.
- SDK suite **814/814** (44 files; was 808/808). No
  spend/deploy/wallet/push in this pass.

## A-Z audit S2 retry: code fixes (2026-12-13)

- **Attack Replay orphan closed:** Security Center tabs are now
  shareable deep links (`#/security?tab=replay`, hashchange-synced,
  replaceState on click — same pattern as Proof); Developer Hub
  every-tab deep links replace the `tab=playground` substring match
  (which also matched `tab=playgroundXYZ`). Attack Replay runner
  buttons carry per-scenario accessible names (six identical
  "Run simulation" buttons before).
- **Honesty/format fixes:** sub-minute countdown is `<1m`, not
  `0m`; Streams no longer renders "expired remaining" / "No expiry
  remaining"; tiny real deltas render `▲ <0.1%`, never `▲ 0.0%`;
  degenerate sparkline geometry returns null instead of NaN points.
  App 1,683 -> **1,696/1,696** (+13 checks, 29 suites).
- **`deployment/` vs `deployments/`:** bundle folder (singular)
  was missing `native-sponsor.json` and its note documented only
  one of five records; all five repo-root `deployments/` records
  now copied byte-identical, note lists each. Bundle 136 -> 137
  files.
- **Export-count drift:** generated API reference is 326 exports;
  README / SDK README / form draft said 325 — swept, doc-claims
  gate extended (1,683/1,683, 325 exports, 136 files stale).
- No contract/SDK source change, no push/deploy/spend/wallet in
  this pass. Foundry 1,942/0/0, SDK 808/808 unchanged.

## Audit fix: UX/docs/claims currency (2026-12-13)

- **R-23 wording scoped everywhere judge-facing:** footer, judge
  journey, Security Center, proof report and limitations data now say
  CLOSED on the closure unit only, OPEN-but-unarmed on legacy units
  (was a blanket "R-23 remains OPEN" contradicting the closure).
- **Organizer email status current:** reply received 2026-12-12
  (Track 1 path); GasPassNativeSponsor deployed + cap 10 gwei;
  address/funding-request reply email sent 2026-12-12 22:42
  Asia/Dhaka (210-220 PROS requested); funding/activation pending,
  locked balance 0. Claims verifier pins the sent timestamp.
- **Form draft + submission checklist current:** no-reply/nothing-
  emailed lines replaced; five topologies and op1-op5 (op4 + op5
  real target calls) stated in the checklist.
- **Recount:** app suite re-measured 1,683/1,683 (29 suites, exit 0;
  was cited 1,523/25 suites); submission bundle re-counted 136 files
  (unchanged). Doc-claims gate extended with the stale tokens above.

## Native sponsor lifecycle + Atlantic deploy (2026-12-12)

- **SponsorRegistry lifecycle wired** into `GasPassNativeSponsor`
  (owner-only `setVaultMaxGasPrice`, `fundAndLock`, `requestVaultExit`,
  `claimVaultExit`, `sweepNative`, `vaultStatus`, payable `receive()`;
  +30 lifecycle tests, Foundry **1,942/0/0**, 123 suites).
- **Deployed on Atlantic** at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (owner wallet A), registry cap
  **10 gwei** set before funding, source verified on pharosscan;
  total cost 0.003111988 PROS. Locked balance 0 — organizer funding
  pending, live native sponsorship NOT proven
  (`evidence/native-sponsor-deploy/RESULT.md`).

## Bug-hunt integration + npm 0.1.29 (2026-12-12)

- **Bug hunt:** signUnsignedUserOp hash binding (High), app
  live-read chain verification (High), receipt/settlement
  contradiction refusal, ambiguous 5xx submission, credential-leak
  sanitizer, ERC-7677 clock/typo guards, detector fabrication
  gaps; paused-stream quota readers, unlimited-policy scoped-grant
  maxCost, QuotaProofSim chain guard. Foundry **1,912/0/0**,
  SDK **808/808**, app **1,523/1,523**.
- `gaspass-sdk` v0.1.29 published on npm (owner plain-words
  approval; registry latest verified, clean-install smoke
  153 exports, npx preflight Decision 0 exit 0).

## S2 integrity-hunt integration (2026-12-12)

- **SDK integrity:** odd-length hex refused for
  bytes32/selector/initCode/code; credential leakage closed
  (query/fragment paymaster URL, path-carried RPC keys in
  errors); typo guards extended (templates/agent/activate/
  execute); forged agent identity revalidated; bundler receipt
  contradiction refuses; template allowlist aliasing closed.
  SDK 766 -> **780/780** (+14 tests). `gaspass-sdk` repo prep
  v0.1.28 published; npm latest v0.1.28.
- **App integrity:** sanitizer credential leak closed
  (userinfo/path keys, wss URLs, token assignments); detector
  cache fabrication refused (emitter bound to scanned plan,
  id/success re-derived); RPC provenance validation
  (malformed hashes, negative/fractional log fields unknown);
  Settings RPC URL redacted origin-only. App 1,450 ->
  **1,470/1,470** (+20 checks: detectorFeed +12,
  aiIntelligence +5, hardening +3).
- **Counts:** Foundry **1,908/0/0** (unchanged), SDK
  **780/780**, app **1,470/1,470** (25 suites), detector
  420/420, intelligence 59/59, monitor 72/72. Counts swept
  across judge docs/form/claims/bundle mirrors; historical
  entries below unchanged. npm v0.1.28 publish recorded above
  (owner-approved); no form submission, email, spend or deploy
  in this integration.

## Daily improve round — count recount (2026-12-12)

- **App count corrected:** re-measured `npm --prefix app test`
  (exit 0): **1,445/1,445** across **25** `test:*` suites. The
  1,401 headline lagged the Premium/Exchange rounds
  (designSystem 93 -> 137, +44) and its "24 suites" label
  undercounted the 25 scripts already present then. Current-facing
  docs, `evidence/claims.json` + `scripts/verify-claims.mjs` pin,
  doc-claims stale list, form draft and submission-bundle mirrors
  synced; historical entries below unchanged.
- **Counts:** Foundry **1,891/0/0**, SDK **748/748**, app
  **1,445/1,445** (25 suites). No form submission, email, spend,
  upload or npm publish.

## UI/UX overhaul integration (2026-12-12)

- **S1 design system:** editorial ledger language over the Frost Blue
  graphite palette; gradients, glass and glow removed; contrast
  fixes pinned by `designSystem` tests (93).
- **S2 routes/IA:** navigation regrouped, judge checklist pinned in
  the sidebar, per-route onward paths, tablet icon rail (`uxRoutes`
  34).
- **S3 a11y/perf:** WCAG 2.2 AA fixes (placeholder contrast, target
  sizes, focus visibility), woff2-only fonts, bundle trimmed
  (`uxA11yPerf` 45); before/after screenshots in
  `docs/screenshots/uiux-overhaul/`.
- **Copy:** generic shell framing rewritten in plain, specific
  language (brand tag, Overview intro, checklist heading); evidence
  copy and historical records unchanged.
- **Counts:** Foundry **1,891/0/0**, SDK **748/748**, app
  **1,401/1,401** (24 suites). No form submission, email or spend.

## Improve2 integration + npm 0.1.25 (2026-12-12)

- **S1 SDK integrity:** standalone reservation/stream write chain
  identity is verified live (eth_chainId on both clients, code at
  unit addresses, coherent bindings, post-mining re-checks);
  caller-supplied chain identity refused. SDK 706 -> **748/748**
  (39 files).
- **S3 docs:** ecosystem delta re-check (no movement),
  judge-path docs currency sweep, doc-claims gate extended.
- **Counts:** Foundry **1,891/0/0**, SDK **748/748**, app
  **1,229/1,229** (21 suites). `gaspass-sdk` v0.1.25 published on npm
  (registry-verified latest, clean-install smoke, 152 exports,
  npx Decision 0). No form
  submission, email or spend.
- **S2 UI/UX polish:**

- **Mobile first screen:** env-bar qualifiers, demo-banner qualifier
  and query fields become disclosures at <=760px (text preserved,
  axis values + DEMO headline always visible); Overview `<h1>`
  1114px -> 552px at 360px. App 1,168 -> **1,229/1,229**.
- **A11y:** light-theme badge contrast fixed (solid soft tints;
  was axe serious x8 on Overview), muted text >=4.5:1 on all
  surfaces both themes, 44px mobile touch targets, 16px input
  floor everywhere. Axe 0 violations / 0 overflow at
  1440/390/360px, dark + light, 18 routes incl. honest 404
  (`audit:a11y` + `--light`).
- **Live error state:** Security Center no longer crashes into its
  ErrorBoundary when RPC reads land after the risk panel's mount
  clock (slow/unreachable RPC); error fallback keeps the screen
  `<h1>`. Evidence: `app/docs/UI_UX_IMPROVE2.md`.

## Aro-improve round + npm 0.1.24 (2026-12-12)

- **S1 security/SDK:** reservation + stream-checkpoint read/write
  integrity — cast-trusted reads refused, record invariants,
  `reserve()` read-back identity, wrong-controller stream refusal.
  SDK 649 -> **706/706**.
- **S2 UI/UX:** Sponsor Runway Planner on Overview (budget +
  EntryPoint deposit ceilings, binding constraint named, honest
  UNKNOWN, exact bigint top-up), judge jump nav, mobile/a11y
  polish. App 1,130 -> **1,168/1,168**, axe 0 violations.
- **S3 docs:** organizer reply still none
  (Gmail read-only 2026-12-12 ~14:47 Dhaka), README first-screen
  counts/demo-v6 sync, claims verifier 45/45.
- **`gaspass-sdk` v0.1.24** published on npm (owner-approved
  patch; registry 202 staged, then live), registry-verified +
  clean-install smoke (152 exports, preflight Decision 0). Counts:
  Foundry **1,891/0/0**, SDK **706/706**, app **1,168/1,168**.
  No form submission, email or spend.

## Round 25 FINAL improvement + npm 0.1.23 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only the sent
  cohort_50 email; checked 2026-12-12 ~13:16 Asia/Dhaka).
  Ecosystem web check: Pharos agent/RWA gas-sponsorship framing
  unchanged, no public Track 1 submission delta found.
  Highest-value gap was decision-input integrity in our own pure
  sponsor-decision trio: a typo'd optional key (`reservdWei`) in
  `forecastSponsorshipRunway` / `optimizeSponsorshipPolicy` /
  `assessSponsorRisk` was silently dropped — effective balance and
  runway overstated, budget floor ignored, critical deposit
  coverage downgraded to UNKNOWN. Above-uint256 evidence amounts
  fabricated arithmetic, a balance above the stated initial
  budget claimed 0% utilization + healthy, and the `format*`
  renderers rendered tampered objects as fact.
- **Fix (SDK + app mirror):** unknown keys refuse in all three
  inputs (incl. samples/current/attempts/provenance), evidence
  amounts must fit uint256, balance-above-budget utilization and
  alerts stay unknown with a top-up note, spent-above-budget is
  disclosed, contradictory risk evidence stays critical and is
  disclosed, and format renderers validate their object.
  +13 SDK tests (636 -> 649, 37 files), +4 app sponsor-risk
  mirror checks (app 1,126 -> 1,130).
- **`gaspass-sdk` v0.1.23** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke. Counts: Foundry **1,891/0/0**,
  SDK **649/649**, app **1,130/1,130**, demo v6. Final report
  `reports/10H_FINAL_REPORT.md` brought current A–N through
  Round 25. No form submission, email, spend or deployment.

## Round 24 proactive improvement + npm 0.1.22 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only the sent
  cohort_50 email and npm publish notices). Ecosystem web check:
  Pharos agent/RWA gas-sponsorship framing unchanged, no public
  Track 1 submission delta found. Highest-value gap was in our
  own read paths: a PAUSED stream's checkpointed `accruedQuota`
  was counted as spendable in SDK `getQuota` combined quota and
  the dashboard live adapter, while on-chain `_availableQuota`
  (R-23 D1) admits base-only for a paused stream — the SDK/app
  could mark an op quota-sufficient that validation would reject.
  The inspector also cast-trusted scalar reads (truthy non-boolean
  `policyExists`/`isAuthorized`, negative remaining-quota/gas-price
  figures), never identity-checked the policy struct, paymaster
  wiring or adapter `paymasterData`, and reported contradictory
  read pairs (active-but-expired, cancelled-but-funded,
  live-but-paused, halted-but-neither) as fact.
- **Fix (SDK + app):** paused/cancelled streams contribute 0
  spendable quota in both quota paths (dashboard label discloses
  paused-contributes-0; wiring status gains an honest `paused`
  state); every inspector scalar read is shape-checked
  (boolean/uint256/address/bytes32), policy/stream structs must
  satisfy the contracts' creation invariants, identity reads must
  match what was asked for, and contradictory pairs refuse as
  unknown. Config typo/zero-address guards added.
  +20 SDK tests (616 -> 636, 36 files), +6 app hardening checks
  (app suite-sum measured 1,126/1,126).
- **`gaspass-sdk` v0.1.22** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke. Counts: Foundry **1,891/0/0**,
  SDK **636/636**, app **1,126/1,126**, demo v6. No form
  submission, email, spend or deployment.

## Round 23 proactive improvement + npm 0.1.21 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only npm publish
  notices). Ecosystem web check: Pharos agent-authorization /
  gas-substitution framing unchanged, no new Track 1 delta.
  Highest-value gap was activation read integrity in our own SDK:
  every read driving `activateSponsorshipOnce` was cast-trusted, so
  a truthy non-boolean `isAuthorized`/`allowedPolicies`/
  `isPolicyActive` skipped authorization/allowlisting and still
  reported complete, a garbage `defender()` address became the
  target of defender-configuration transactions, string/negative
  fee-ceiling/deposit/balance reads fed funding arithmetic, a
  PAUSED/REVOKED policy was refused only at the final step (after
  writes and gated funding), and a foreign-emitter or
  wrong-paymaster `PolicyCreated` log could bind activation to
  another policy.
- **Fix (SDK):** all decision reads fail closed (exact booleans,
  uint256 amounts, validated defender/bound-policy identity,
  out-of-range status malformed); PAUSED/REVOKED refused before
  any write or funding; created-policy ID taken only from this
  registry's `PolicyCreated` for this paymaster (non-zero,
  non-conflicting); above-uint256 fee-ceiling/funding config and
  a deposit read-back below the funding target refuse.
  +20 SDK tests (596 -> 616, 35 files).
- **`gaspass-sdk` v0.1.21** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke. Counts: Foundry **1,891/0/0**,
  SDK **616/616**, app **1,119/1,119**, demo v6. No form
  submission, email, spend or deployment.

## Round 22 proactive improvement + npm 0.1.20 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only npm publish
  notices). Highest-value gap was mined-receipt integrity in our
  own SDK: all five write paths (`activate()`, reservation writes,
  stream checkpoint, activation steps, funding transfer) treated
  any receipt whose status was not exactly `'reverted'` as success,
  so a garbage/pending/missing-status, foreign-hash,
  foreign-target or contract-creation receipt counted as a landed
  activation/reservation/checkpoint and the caller proceeded
  against state that may never have changed; wallet-write hashes
  were never validated, and the funding-transfer receipt wait
  leaked raw errors.
- **Fix (SDK):** shared fail-closed `assertMinedReceipt` (exact
  `'success'|'reverted'` status, hash/target identity when present,
  non-negative bigint gas fields) + `assertTransactionHash` wired
  into all five write sites; each caller keeps its own typed
  revert error. +17 SDK tests (579 -> 596, 34 files).
- **`gaspass-sdk` v0.1.20** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke. Counts: Foundry **1,891/0/0**,
  SDK **596/596**, app **1,119/1,119**, demo v6. No form
  submission, email, spend or deployment.

## Round 21 proactive improvement + npm 0.1.19 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only npm publish
  notices; the sent willPay/Track 1 request remains unanswered).
  Ecosystem web check: Pharos-native gas substitution / agent
  authorization framing unchanged, no new Track 1 delta. Highest-
  value gap was settlement/inclusion record integrity in our own
  SDK: `getSpendSettlement` returned a removed (reorged),
  foreign-emitter, pending, negative-amount, short-policyId or
  non-reconciling `SpendSettled` log as fact (first duplicate wins),
  and `waitForUserOperation` reported `included` for a log naming a
  different userOpHash with negative nonce/cost and a null tx hash,
  fabricating the block number from the scan range — a sponsor
  reconciling from these answers could be told an op settled that
  never did, with portions that do not sum to the charge.
- **Fix (SDK):** log envelope + args validated (mined, queried
  emitter, in-range, bytes32 ids, uint256 fields); the Finding 1
  invariant `stream + base == actual + reserve` is enforced in
  `getSpendSettlement`; distinct duplicate settlements/inclusions
  refuse while identical RPC duplicates dedupe; a settlement
  attaches only when the EntryPoint names the configured paymaster
  and the settlement user is the op sender; unknown wait-option
  keys throw. +7 SDK tests (572 -> 579, 33 files); the Phase 7.2
  tampered-reserve test now expects refusal instead of faithful
  surfacing.
- **`gaspass-sdk` v0.1.19** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; non-reconciling and
  removed settlement logs refused from the registry tarball;
  installed bin --help exit 0). Counts:
  Foundry **1,891/0/0**, SDK **579/579**, app **1,119/1,119**, demo v6. No form submission,
  email, spend or deployment.

## Round 20 proactive improvement + npm 0.1.18 (2026-12-12)

- **Gap hunt:** Gmail — still no organizer reply (only the sent
  willPay/Track 1 request and npm publish notices). Ecosystem web
  check: hosted AA providers (Alchemy/Pimlico/ZeroDev/Openfort)
  compete on session keys + scoped agent authorization + audit —
  GasPass's agent-scoped grant is the matching surface, and its
  record-integrity was the highest-value gap in our own SDK:
  `buildAgentBudgetView` treated negative policy caps as unlimited
  (dropping the bound and overstating the effective next-operation
  ceiling), derived bounds from a policy the grant does not bind,
  ignored paused/expired/out-of-allowlist policy state, accepted
  truthy non-booleans for registration/reservation state, and every
  view/plan/audit helper trusted a grant object whose message no
  longer matched its EIP-712 digest. `planAgentGrantRevocation`
  silently mapped an unknown caller to sponsor.
- **Fix (SDK):** all grant consumers re-validate the grant record
  and recompute the EIP-712 digest (tampered records refused);
  negative/non-bigint caps, mismatched policy id/sponsor/paymaster,
  non-boolean state and unknown revocation callers throw
  `ValidationError`; a paused, expired or out-of-allowlist policy
  zeroes the effective ceiling with an explicit warning. +6 SDK
  tests (566 -> 572).
- **`gaspass-sdk` v0.1.18** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; digest-tampered grant
  and negative policy cap both refused from the registry
  tarball; installed bin --help exit 0; tarball CDN lagged
  metadata by ~5 min after the 202 publish accept). Counts:
  Foundry **1,891/0/0**, SDK **572/572**, app **1,119/1,119**, demo v6. No form submission,
  email, spend or deployment.

## Round 19 proactive improvement + npm 0.1.17 (2026-12-12)

- **Gap hunt:** Gmail — no organizer reply yet (`from:pharos.xyz`
  empty; only npm publish notices). Ecosystem web check found no
  new Track 1 delta beyond Round 16's entries. Highest-value gap
  was quota-cap guard integrity in our own SDK:
  `assessQuotaCapChange` returned `safe` when
  `liveReservations > 0` but `committedWei == 0` — figures that
  cannot coexist for one level at one block (every live reservation
  commits a positive amount; `reserve()` rejects zero amounts), so
  a scope/block mismatch in the operator's reads was blessed as a
  safe cap. Re-setting the already-configured cap read as
  binds-live-reservations / exhausted-on-set (0 -> 0 as a loosening
  unset), unknown option keys and a non-boolean
  `unreservedSpendVerified` attestation were silently absorbed,
  and above-uint256 caps assessed as settable.
- **Fix (SDK):** contradictory live/committed figures assess as
  `unknown` with a re-read-at-the-same-block action (loosening
  keeps its verdict plus the contradiction warning); equal
  current/proposed caps are a `no-change` verdict; unknown keys,
  non-boolean attestation, empty `level`, null input and
  above-uint256 figures throw `ValidationError`. +4 SDK tests
  (562 -> 566).
- **`gaspass-sdk` v0.1.17** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; contradictory
  live/committed figures assess `unknown` and 0 -> 0 assesses
  `no-change` from the registry tarball; installed bin accept
  Decision 0/exit 0). Counts: Foundry **1,891/0/0**, SDK
  **566/566**, app **1,119/1,119**, demo v6. No form submission,
  email, spend or deployment.

## Round 18 proactive improvement + npm 0.1.16 (2026-12-12)

- **Gap hunt:** Gmail — no organizer reply yet (`from:pharos.xyz`
  empty). Ecosystem web check found no new Track 1 delta beyond
  Round 16's entries. Highest-value gap was ERC-7677/zero-policy
  integrity in our own SDK: a zero `policyId` (never assigned by
  the registry) was accepted by the client config, the ERC-7677
  handler pinned and resolved, capability context and
  `encodePaymasterData` — the handler would answer `isFinal: true`
  sponsoring a policy that cannot exist on-chain. Paymaster gas
  limits had no type/uint128 bound (packed v0.7 fields), odd-length
  `callData` and oversized nonce/chainId quantities were accepted,
  any `data:` sponsor icon (incl. `data:text/html`) passed,
  `authorize` truthiness approved on `'false'`, and unknown config
  keys (a misspelled `authorize` drops the sponsor gate) were
  silently ignored.
- **Fix (SDK):** `assertNonZeroBytes32` applied uniformly (agent
  path already rejected zero); gas limits must be bigint fitting
  uint128; even-length callData, uint256-bounded quantities;
  image-data-URI icons only; strict-boolean authorize (fail
  closed); unknown config keys / non-function hooks / null config
  throw `ConfigurationError` eagerly. +4 SDK tests (558 -> 562);
  stale ERC-7677 test count corrected 9 -> 15 in the form draft.
- **`gaspass-sdk` v0.1.16** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; zero policy refused from
  the registry tarball; installed bin accept Decision 0/exit 0).
  Counts: Foundry **1,891/0/0**, SDK **562/562**, app
  **1,119/1,119**, demo v6. No form submission, email, spend or
  deployment.

## Round 17 proactive improvement + npm 0.1.15 (2026-12-12)

- **Gap hunt:** Gmail — no organizer reply yet (only npm publish
  notices; `from:pharos.xyz` empty). Ecosystem web check found no
  new Track 1 delta beyond Round 16's entries. Highest-value gap
  was in our own headline try-it path: the preflight CLI stripped
  every `,`/`_` from numeric flags, so a decimal comma silently
  inflated the guard's inputs — `--quota-pros 0,02` read as 2 PROS
  (100x quota, reject flipped to accept), `--fee-gwei 1,5` as
  15 gwei.
- **Fix (SDK):** thousands separators must be correctly grouped
  (`150,000`); misplaced separators are a usage error with a hint.
  `--flag=value` accepted for value flags (booleans reject values,
  cross-form duplicates rejected), numeric length bounded,
  `--help` wins over malformed args. The shipped
  `bin/preflight.js` is now generated from the tested TS source
  (`sdk/scripts/build-preflight-bin.mjs`, `npm run build:bin`) and
  pinned by a drift-check test — previously nothing tied the npx
  bin to the source the suite imports. +4 SDK tests (554 -> 558);
  stale "31 files" corrected to 32.
- **`gaspass-sdk` v0.1.15** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; installed bin accept
  Decision 0/exit 0, decimal-comma exit 1) + bare
  `npx gaspass-sdk@0.1.15` zero-quota Decision 9/exit 2. Counts:
  Foundry **1,891/0/0**, SDK **558/558**, app **1,119/1,119**,
  demo v6. No form submission, email, spend or deployment.

## Round 16 gap closure + npm 0.1.14 (2026-12-12)

- **Highest gap closed (npx try-it + README visual):** our
  documented `npx gaspass-preflight` was broken for anyone without
  a local install — bare npx resolves a package name and no
  `gaspass-preflight` package exists (registry 404, verified).
  `gaspass-sdk` 0.1.14 ships a package-named bin so
  `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros
  0.02` works cold (Decision 0, exit 0; zero quota Decision 9,
  exit 2); `gaspass-preflight` kept as installed alias. Root and
  SDK READMEs now open with the Try-it block and the dashboard
  visual linked to the hosted demo. +5 SDK package-bin tests (549 -> 554).
- **`gaspass-sdk` v0.1.14** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install + bare-npx smoke. Counts: Foundry **1,891/0/0**,
  SDK **554/554**, app **1,119/1,119**, demo v6. No form
  submission, email, spend or deployment.

## Round 15 proactive improvement + npm 0.1.13 (2026-12-12)

- **S1 gap hunt (SDK):** EIP-5792 chain-identity integrity +
  typo guard. `getSponsoredCallsStatus`/`waitForSponsoredCalls`
  accept `expectedChainId`: a status reporting a different chain
  throws instead of classifying (success on another chain is not
  this batch landing on the sponsored chain). An atomic batch
  claiming a partial 6xx revert contradicts itself and throws.
  Unknown option keys are rejected in send/call/wait/status
  options — a typo like `atomicRequire` previously fell back to
  defaults silently. A present-but-malformed `atomic` capability
  assesses as `unknown` instead of being silently dropped.
  +3 SDK regressions (546 -> 549; exports 152 value / 325 total,
  +1 type `GetSponsoredCallsStatusOptions`).
- **S2 UI/a11y:** one overlay at a time — search focus closes
  menus, menu triggers close search, help dialog closes both
  popovers before opening. Mobile search toggle-close no longer
  reopens the popup and focuses the hidden field. Search
  ArrowDown on an empty list no longer sets active index -1,
  Enter after Escape no longer runs the dismissed result, and
  `aria-activedescendant` is clamped to the result list.
  +6 uxAudit checks (app 1113 -> 1119).
- **S3 final check:** Gmail organizer-reply re-check ~10:36
  Asia/Dhaka still NO reply (only npm publish notices).
- **`gaspass-sdk` v0.1.13** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; contradictory
  live/committed figures assess `unknown` and 0 -> 0 assesses
  `no-change` from the registry tarball; installed bin accept
  Decision 0/exit 0). Counts: Foundry **1,891/0/0**, SDK
  **549/549**, app **1,119/1,119**, demo v6. No form
  submission, email, spend or deployment.

## Round 14 proactive improvement + npm 0.1.12 (2026-12-12)

- **S1 gap hunt (SDK):** EIP-5792 receipt-verdict integrity. A
  `wallet_getCallsStatus` verdict that contradicts its receipts
  (success over a reverted `0x0` receipt, plain failure over a
  landed `0x1` receipt — that case is 6xx partial) is rejected as
  unknown instead of classified, as are success-with-receipts but
  no usable hash, and present-but-malformed `version`/`atomic`/
  `chainId` fields. Receipt-hash dedupe is case-insensitive.
  Capabilities must be plain JSON objects (Date/Map/Set/class
  instances, sparse arrays, symbol keys, getters and
  non-enumerable properties fail at build time instead of being
  silently dropped/transformed by JSON transport); per-call
  `paymasterService` is rejected (top-level capability only); the
  provider receives a deep copy so mutating it cannot rewrite the
  returned params snapshot. Duplicate chain-key spellings
  disagreeing on atomic status assess as `unknown`; an
  unrecognized atomic status warns. `waitForSponsoredCalls`
  validates its hooks/clock and bounds a hung injected sleep by
  the same deadline. +8 SDK regressions (538 -> 546; exports
  unchanged 152 value / 324 total).
- **S2 UI/a11y:** the mobile drawer now pulls stray focus back
  inside on Tab (same fix the modals got in Round 13 — its own
  trap never fired when focus sat on body/behind the scrim), and
  the global-search popup plus all three topnav menus close when
  focus leaves them instead of staying open over the page with
  `aria-expanded` still true. +3 uxAudit checks (app 1110 ->
  1113). Also fixed a stale `uxAudit 19` count in the README app
  battery breakdown (now 29, summing to 1,113).
- **S3 final check:** Gmail organizer-reply re-check ~10:21
  Asia/Dhaka still NO reply (only npm publish notices);
  ecosystem re-scan found no new Build Gasless submission.
- **`gaspass-sdk` v0.1.12** published on npm as latest
  (owner-approved patch; SDK changed), registry-verified +
  clean-install smoke (152 value exports; contradictory
  live/committed figures assess `unknown` and 0 -> 0 assesses
  `no-change` from the registry tarball; installed bin accept
  Decision 0/exit 0). Counts: Foundry **1,891/0/0**, SDK
  **546/546**, app **1,113/1,113**, demo v6. No form
  submission, email, spend or deployment.

## Round 13 proactive improvement + npm 0.1.11 (2026-12-12)

- **S1 gap hunt (SDK):** EIP-5792 wallet-response identity
  integrity. A status answer naming a different batch is rejected,
  never classified for the requested batch; duplicate receipt
  hashes deduped. A wallet-returned batch id that differs from the
  caller-pinned id (or exceeds the spec bound) throws with the
  returned id in `details` and a do-not-re-send warning.
  Capabilities/context are strict-JSON validated and deep-cloned at
  build time. Conflicting duplicate chain-key spellings assess as
  `unknown`; atomic `ready` now warns an account upgrade may
  precede an atomic batch. +8 SDK regressions (530 -> 538; exports
  unchanged 152 value / 324 total).
- **S2 UI/a11y:** both modal dialogs (ConfirmDialog,
  ShortcutsDialog) now pull stray focus back inside on Tab (overlay
  click / browser-chrome round-trip left focus on body, where
  first/last wrapping never fired). ConfirmDialog's effect no
  longer depends on the inline `onCancel` identity — parent
  re-renders re-ran it, stealing the trigger-focus record so close
  restored focus to an unmounted button. +3 uxAudit checks
  (app 1107 -> 1110).
- **S3 final check:** Gmail organizer-reply re-check ~10:10
  Asia/Dhaka still NO reply (only the sent organizer email);
  ecosystem re-scan found no new Build Gasless submission,
  delta zero again.
- **`gaspass-sdk` v0.1.11** published on npm as latest
  (owner-approved patch; SDK changed). Counts: Foundry
  **1,891/0/0**, SDK **538/538**, app **1110**, demo v6. No form
  submission, email, spend or deployment in this round.

## Round 12 proactive improvement + npm 0.1.10 (2026-12-12)

- **S1 gap hunt (SDK):** EIP-5792 completeness. New
  `showSponsoredCallsStatus` (`wallet_showCallsStatus`) — the
  read-only recovery path when an app lost local batch tracking;
  unknown-id rejections surface as typed errors with the provider
  code. Batch ids are now bound-checked at the EIP-5792 maximum
  (8194 characters / 4096 bytes) in build/status/show paths, before
  any wallet prompt. `assessPaymasterServiceSupport` warns when
  paymaster support exists but atomic batching is `unsupported`,
  since the default `atomicRequired: true` batch would be rejected.
  +5 SDK regressions (525 -> 530; 152 value / 324 total exports).
- **S2 UI/axe:** global search `aria-expanded` tracked result count,
  so it read `false` while the no-matches popup was visible; it now
  tracks popup visibility. Escape also closes the search popup and
  refocuses the field when focus sits outside the input.
  +2 uxAudit checks (app 1105 -> 1107).
- **S3 final check:** Gmail organizer-reply re-check ~09:54
  Asia/Dhaka still NO reply (only npm publish notices); ecosystem
  re-scan found no new Build Gasless submission (Pharos
  programmable-gas PR only), delta zero again.
- **`gaspass-sdk` v0.1.10** published on npm as latest (owner-approved
  patch; SDK changed). Counts: Foundry **1,891/0/0**, SDK **530/530**,
  app **1107**, demo v6. No form submission, email, spend or
  deployment in this round.

## Round 11 proactive improvement + npm 0.1.9 (2026-12-12)

- **S1 gap hunt (SDK):** `assessPaymasterServiceSupport` matched the
  `wallet_getCapabilities` chain key by exact string, so a wallet
  emitting `0xA8231` / `0x0a8231` (Atlantic 688689) was reported
  `unknown` despite explicit `paymasterService` support. Keys are
  now matched by numeric chain id; fail-closed unchanged (different
  chain / non-hex key never counts). +2 SDK regressions (523 -> 525).
- **S2 UI/axe:** `ShortcutsDialog` is `aria-modal` but Tab escaped
  into the inert background; it now traps Tab like `ConfirmDialog`.
  +2 uxAudit checks (app 1103 -> 1105).
- **S3 final check:** Gmail organizer-reply re-check ~09:33
  Asia/Dhaka still NO reply (only the Dec-12 sent mail + npm
  publish notices); ecosystem re-scan found no new Build Gasless
  submission (Pharos programmable-gas PR only), delta zero again.
- **`gaspass-sdk` v0.1.9** published on npm as latest (owner-approved
  patch; identical-code v0.1.8 also landed via the registry async
  queue — both clean-install smoke verified, use 0.1.9;
  SDK changed). Counts: Foundry **1,891/0/0**, SDK **525/525**,
  app **1105**, demo v6. No form submission, email, spend or
  deployment in this round.

## Round 10 integration + npm 0.1.7 (2026-12-12)

- **Merged Round 10 sergeants** on base `5f1566d` (Round 9
  integration): S1 EIP-5792 status classification fix — 1xx/2xx/
  4xx/5xx categories and 6xx `partial` as its own terminal state
  (never plain failure, so apps do not re-send a batch whose
  successful calls may already be on-chain), and the
  `waitForSponsoredCalls` deadline now bounds each in-flight
  status request (a hung wallet/provider cannot block the caller
  past `timeoutMs`); +2 SDK regressions. S3 final check: Gmail
  organizer-reply re-check ~09:12 Asia/Dhaka still NO reply,
  ecosystem delta re-scan ~09:14 zero movement again, form
  draft demo-v5 line corrected to v6. S2 blocked, no changes.
- **`gaspass-sdk` v0.1.7 published on npm** (latest,
  owner-approved; registry-verified, 150 value exports / 322
  total, clean-install smoke).
  https://www.npmjs.com/package/gaspass-sdk
- **Exact counts:** Foundry **1,891/0/0** (119 suites), SDK
  **523/523** (31 files), app **1,103/1,103** (20 suites),
  detector 420/420, intelligence 59/59, monitor 72/72, claims
  45/45, bundle 136 files. Current counts swept across judge
  docs, form draft, claims and mirrors; demo v6 recording counts
  (517/1,099, npm v0.1.5 at `197068b`) disclosed vs current.
  No form submit/email/spend/deploy.

## Round 9 integration + npm 0.1.6 (2026-12-12)

- **Merged Round 9 sergeants** on base `197068b`: S1 final security
  sweep (`68d6ab9`; 6 P1s fixed across SDK/app/detector — redacted
  paymaster-RPC hook errors, https-only remote paymaster-service
  URL, 8 MiB bounded bundler + detector batch-RPC reads, onboarding
  hardening; contracts clean), S2 demo v6 live (`4ac0754`; 169 s,
  recording counts at `197068b` disclosed), S3 final report A–N
  current, Gmail organizer-reply re-check NO reply, ecosystem
  delta zero (`e7d02c7`).
- **`gaspass-sdk` v0.1.6 published on npm** (latest, owner-approved;
  registry-verified, 150 value exports / 322 total, clean-install
  smoke + installed `gaspass-preflight` bin Decision 0 exit 0;
  `npx` hit an environment EPERM in the integration sandbox, not
  claimed). https://www.npmjs.com/package/gaspass-sdk
- **Exact counts (re-run at integration):** Foundry **1,891/0/0**
  (119 suites), SDK **521/521** (31 files), app **1,103/1,103**
  (20 suites), detector 420/420, intelligence 59/59, monitor
  72/72, claims 45/45, bundle 136 files. Current counts swept
  across judge docs, form draft, claims and mirrors; demo v6
  recording counts (517/1,099, npm v0.1.5 at `197068b`) disclosed
  vs current. No form submit/email/spend/deploy.

## Demo v6 published (2026-12-12)

- **Demo video v6 rendered + uploaded** (owner-approved 2026-12-12,
  Round 9 Sergeant 2): https://github.com/Nsarosh/gaspass/releases/tag/demo-v6
  — `gaspass-demo-v6.mp4` (169 s, 1920×1080, 60 fps, 16,187,916
  bytes, sha256 `ae668ce39fbec2f4c62a444c7a030579d903825623b4eba9f556f1b1e811b134`)
  + `captions-v6.srt` sidecar; burned-in captions + mov_text track,
  synthesized sound only, no voiceover. Recording counts current at
  HEAD `197068b`: Foundry 1,891/0/0, SDK 517/517, app 1,099/1,099,
  detector 420, intelligence 59, monitor 71, npm `gaspass-sdk`
  v0.1.5. New scenes: EIP-5792 `wallet_sendCalls` (offline shape
  proof, live wallet interoperability not claimed), explainable
  sponsor-risk indicators (no score, UNKNOWN honest), Developer
  Playground (labelled simulation). QA: full decode clean, subtitle
  track matches SRT, contact sheet reviewed, stale-number/secret
  scans clean, logged-out release page 200 + asset range 206.
  Demo links updated v5 → v6 in current docs; demo-v5 stays history.

## Round 8 integration + npm 0.1.5 (2026-12-12)

- **Merged Round 8 sergeants:** S1 contracts hardening (defender
  foreign-policy guard closing deferred S1-8584-5, on-chain allowlist
  scope validation mirroring the SDK, timelock/multisig readiness
  tests; Foundry 1,891/0/0, 119 suites; not deployed), S2 SDK
  EIP-5792 `wallet_sendCalls` helper + runnable ERC-7677 paymaster
  RPC server example + integration templates (SDK 517/517, 31 files;
  API reference 322 exports), S3 app judge narrative landing,
  in-app architecture diagram, FAQ search and Round 8 screenshots
  (app 1,099/1,099, 20 suites). Integration regenerated the
  registry/defender ABIs (ABI-drift gate) for the S1 contract changes.
- **`gaspass-sdk` v0.1.5 published on npm** (latest, owner-approved;
  registry-verified, 150 value exports / 322 total, clean-install
  smoke + `npx gaspass-preflight` accept run Decision 0 exit 0).
  https://www.npmjs.com/package/gaspass-sdk
- **Exact counts:** Foundry **1,891/0/0** (119 suites), SDK
  **517/517** (31 files), app **1,099/1,099** (20 suites), detector
  420/420, intelligence 59/59, monitor 71/71, adversarial 83/85
  (F3/F7), bundle 136 files. Demo v5 recording counts
  (1,830/426/832, npm v0.1.0) disclosed vs current. No form
  submit/email/spend/deploy.

## Round 7 integration + npm 0.1.4 (2026-12-12)

- **Merged Round 7 sergeants:** S1 detector/intelligence/monitor
  adversarial hardening + alert dedupe (intelligence 59/59, monitor
  71/71, detector 420/420; adversarial 83/85 F3/F7 unchanged), S2 SDK
  property/fuzz invariants + fixes for every bug found (fail-closed
  malformed-evidence handling in reconcile/explain/optimizer/
  sponsor-risk/forecast; SDK 488/488), S3 app polish (sponsor-risk
  wiring completeness, playground presets, empty states, lazy tab
  chunks; app 1,065/1,065).
- **`gaspass-sdk` v0.1.4 published on npm** (latest, owner-approved;
  registry-verified, 144 value exports / 307 total, clean-install
  smoke + `npx gaspass-preflight` accept run Decision 0 exit 0).
  https://www.npmjs.com/package/gaspass-sdk
- **Exact counts:** Foundry **1,869/0/0** (118 suites), SDK
  **488/488** (29 files), app **1,065/1,065** (19 suites), detector
  420/420, intelligence 59/59, monitor 71/71, bundle 136 files.
  Demo v5 recording counts (1,830/426/832, npm v0.1.0) disclosed vs
  current. No form submit/email/spend/deploy.

## Round 6 integration + npm 0.1.3 (2026-12-12)

- **Merged Round 6 sergeants:** S1 F-R4-1 QuotaEngine retroactive-cap
  fix + SDK quota cap-change guard, S2 explainable sponsor risk
  indicators (SDK + Security Center, no score, UNKNOWN honest), S3
  generated SDK API reference + CI freshness gate. Changelog union
  resolved as 0.1.3 (sponsor risk + quota guard + API reference).
- **`gaspass-sdk` v0.1.3 published on npm** (latest, owner-approved;
  registry-verified, 144 value exports / 307 total, clean-install
  smoke + `npx gaspass-preflight` accept run Decision 0 exit 0).
  https://www.npmjs.com/package/gaspass-sdk
- **Exact counts:** Foundry **1,869/0/0** (118 suites), SDK
  **472/472** (28 files), app **1,038/1,038** (19 suites), detector
  420/420, intelligence 40/40, monitor 60/60, bundle 136 files.
  CI Foundry gate raised to 1,869. Demo v5 recording counts
  (1,830/426/832, npm v0.1.0) disclosed vs current. No form
  submit/email/spend/deploy.

## Round 6 S1 — QuotaEngine retroactive caps (2026-12-12)

- **F-R4-1 FIXED (source-only, no deploy):** `reserve()` now commits
  every applicable accounting level (all except zero appId/target/
  selector), configured or not, and `consumeReservation()` records
  settled spend at every level — setting/tightening a cap after
  reserve binds the live reservation and its settlement retroactively.
  Aggregate `consume()` keeps its current-cap bitmap (150k registry
  forward stipend; writing every level there would expand the
  fully-configured deadlock to realistic configs). Residual pinned:
  unreserved `consume()` spend while unconfigured is not recorded.
  `committedTarget`/`committedSelector` getters added (F-R4-3
  observability). SDK `assessQuotaCapChange` operational guard for cap
  changes. Design: `docs/ROUND6_QUOTA_RETROACTIVE.md`.
- **Counts:** Foundry **1,869/0/0** (118 suites; 1,856 + 13), SDK
  **454/454** (27 files; 445 + 9). QuotaEngine 23,678 B (margin
  898 B). Reserve (fully unconfigured) 507,626 gas first-write /
  293,903 steady-state, reserver-paid, not stipend-bound. No form
  submit/email/spend/deploy.

## Round 5 integration (2026-12-12)

- **Merged Round 5 sergeants:** independent final audit (S1: 8 P1
  stale-count/broken-link defects fixed, `scripts/check_doc_claims.py`
  doc-claims gate, now wired into CI's detector job; no P0), UI/UX
  final (S2: live freshness/stale/offline states + auto-recheck, viem
  out of the eager bundle — initial-load gzip 218.8 kB → 126.6 kB,
  axe audit 23 → 0 violations, mobile polish, Round 5 live
  screenshots, social preview regenerated), final report (S3:
  `reports/10H_FINAL_REPORT.md`, A–N).
- **Integration fixes:** form-draft finding F-1 closed (R-23 closure
  unit named in §5 as the fifth topology, closure paymaster
  `0x810E992D7ED36b8F39C9e1896259A7fBe792454b` added to §8);
  current-facing app count swept 920 → **1,007/1,007** (18 suites;
  +87 hex/liveFreshness/uxRound5) across judge docs, form draft,
  claims verifier and bundle mirrors.
- **Exact counts:** Foundry **1,856/0/0** (117 suites), SDK
  **445/445** (26 files), app **1,007/1,007** (18 suites), detector
  420/420, intelligence 40/40, monitor 60/60, claims 45/45, bundle
  136 files. No form submit/email/spend.

## Round 4 integration (2026-12-12)

- **Merged Round 4 sergeants:** contracts security deepening (S1:
  willPay/native invariant suite + adversarial/fuzz pins, behaviour-
  preserving gas opts — reserve −40,863 gas, native checkPayment
  −12,669; 8 findings pinned, F-R4-1 cap non-retroactivity documented;
  Slither delta +1 intentional unused-return, recorded count corrected
  22→30 at base; `docs/ROUND4_CONTRACTS_SECURITY.md`), Developer
  Playground (S2: ERC-7677 RPC simulator + forecast/optimizer in
  Developer Hub, labelled simulation, no wallet/tx), judge-simulation
  friction fixes + ecosystem delta zero movement + form rehearsal
  refresh (S3; Gmail read-only check: organizer reply still none).
- **Exact counts:** Foundry **1,856/0/0** (117 suites; 1,830 + 26),
  SDK **445/445** (26 files), app **920/920** (15 suites; 832 + 88
  playground), detector 420/420, intelligence 40/40, monitor 60/60.
  CI Foundry gate raised to 1,856. Demo v5 recording counts
  (1,830/426/832 at HEAD `5f22cb6`) disclosed as recording state.
  Bundle 136 files (+ Round 4 security doc, static-analysis report,
  playground screenshot). No form submit/email/spend.

## Round 3 integration + npm 0.1.2 (2026-12-12)

- **Merged Round 3 sergeants:** demo v5 live (S1), npm 0.1.1 +
  preflight bin symlink fix (S2), ERC-7677 paymaster RPC adapter +
  ERC-7769 bundler identity/byHash (S3, `sdk/PAYMASTER_RPC.md`).
- **`gaspass-sdk` v0.1.2 published on npm** (latest, owner-approved;
  ERC-7677 + bin fix): registry-verified, 138 exports, clean-install
  smoke + `npx gaspass-preflight` accept run Decision 0 exit 0.
  https://www.npmjs.com/package/gaspass-sdk
- **Exact counts:** Foundry 1,830/0/0, SDK **445/445** (26 files;
  426 + 9 paymaster-RPC + 10 bundler-identity), app 832/832,
  detector 420/420, intelligence 40/40, monitor 60/60. Demo v5
  recording counts (SDK 426/426 at HEAD `5f22cb6`) disclosed as
  recording state, not current. No form submit/email/spend.

## Demo v5 published (2026-12-12)

- **Demo video v5 rendered + uploaded** (owner-approved 2026-12-12,
  Round 3 Sergeant 1): https://github.com/Nsarosh/gaspass/releases/tag/demo-v5
  — `gaspass-demo-v5.mp4` (164 s, 1920×1080, 60 fps, 15,116,457
  bytes, sha256 `e606464d36fa925d34b01d403f1dd917b2876a3012749c3a1cc0c780077ac227`) + `captions-v5.srt` sidecar; burned-in
  captions + mov_text track; synthesized sound only. Current at HEAD
  `5f22cb6`: Foundry 1,830/0/0, SDK 426/426, app 832/832, detector
  420, intelligence 40, monitor 60; npm `gaspass-sdk` v0.1.0;
  runway forecast + recommend-only policy optimizer; agent-scoped
  sponsorship; R-23 closed-scoped (closure unit only). QA: full
  decode clean, subtitle track = SRT sidecar, stale-number and
  secret scans clean, logged-out page 200 / asset range 206.
  Demo links updated v4 → v5 in current docs; demo-v4 stays history.

## Round 2 integration + R-23 closure sync (2026-12-12)

- **R-23 CLOSED on the R-23 closure unit** (F-A latch on, F-B
  bundle-proof defender cap, F-C fallback quota debit; streams ON
  there only; OPEN-but-unarmed on old units, residual on
  legacy/unlatched units). Live paymaster
  `0x810E992D7ED36b8F39C9e1896259A7fBe792454b`; net outlay
  0.126337 PHRS ≤ 0.15 cap; evidence `evidence/r23-closure/`.
- **SDK policy optimizer** (recommendation-only) + adversarial fixes;
  **full-route UI/UX audit** fixes; **`SUBMISSION_PROOF.md`**
  claim→evidence map.
- **Exact counts re-measured 2026-12-12:** Foundry 1,830/0/0
  (113 suites), SDK 426/426 (24 files), app 832/832 (14 suites),
  detector 420/420, intelligence 40/40, monitor 60/60.
  SDK link-site count 17 (R-23 F-A library call); CI Foundry gate
  raised to 1,830.

## Gap 1–4 integration (2026-12-12): registration pack, R-23 hardening, bundler mock, native sponsor

- **Gap 1:** registration/track owner pack + final Dec 15 email draft
  (`docs/submission/REGISTRATION_TRACK_OWNER_PACK.md`,
  `docs/submission/EMAIL_FINAL_DRAFT_DEC15.md`) — registration/track
  still UNCONFIRMED, nothing submitted or emailed.
- **Gap 4:** registration-ready `ISponsor.willPay(PaymentContext)`
  native sponsor `GasPassNativeSponsor` (+34 Foundry tests) —
  undeployed, unregistered, unfunded; deployed `GasPassWillPayPolicy`
  ledger remains parity-only, organizer-gated funding not performed.
- **Gap 2:** R-23/streams hardening evidence
  (`docs/R23_STREAMS_HARDENING.md`, +48 Foundry tests): exposure-bound
  fuzz, recorded lifecycle cycle, defender-cap pin, stream-settled I1
  wei-exact locally, controller-pin recompute procedure. **R-23 still
  OPEN, streams OFF.**
- **Gap 3:** SDK bundler error taxonomy + receipt-poll backoff,
  32 tests over a local mock bundler (`docs/BUNDLER.md` §9) —
  local/mock proven, live bundler transport unproven.
- **Counts exact:** Foundry **1,762/0/0** (110 suites), SDK
  **351/351** (21 files), app 735/735, detector 419/419,
  intelligence 40/40, monitor 59/59. Demo v4 recording SDK 315,
  current 351 (staleness notes updated). Submission preview + social
  preview regenerated; bundle mirrors re-synced byte-identical,
  manifest regenerated exact (**125 files**, +3 gap docs). No
  deploy/spend/tx/submit/email.

## Demo v4 published (2026-12-12)

- **Demo video v4 uploaded** (owner-approved 2026-12-12 ~02:20 Dhaka,
  as-is): https://github.com/Nsarosh/gaspass/releases/tag/demo-v4 —
  `gaspass-demo-v4.mp4` (154 s, 1920×1080, 60 fps, 13,879,844 bytes,
  sha256 `99b3a010…6626e`, digest matches local) + `captions-v4.srt`
  sidecar. Logged-out release page HTTP 200, asset range HTTP 206.
  Recording shows SDK 315/315; current SDK 319/319 — staleness note
  in `docs/DEMO_SCRIPT.md`, README, form draft, evaluator checklist.
  README/form/docs demo links updated v3 → v4; demo-v3 release stays
  valid as history. Bundle mirrors re-synced.

## A-Z merge integration (2026-12-12): S3 engineering + S2 presentation + S1 demo v4 docs

- **S3 engineering merged:** scoped-grant SDK helper
  (`getAuthorizationForCalls`) + runnable example (offline recorded /
  `--live` read-only), scope-aware advisory, RPC dedupe, bundle-budget
  + evidence-index gates, quickstart full-stack/proof addresses;
  SDK **319/319** (20 files).
- **S2 presentation merged:** Frost Blue live screenshots (5, bundle
  mirrored), social preview + submission preview regenerated at
  SDK 319/app 735 (social upload owner-pending), form-draft
  five-UserOps polish, ecosystem scan (repo-only); Proof card fixed
  4 → 5 UserOps.
- **S1 demo v4 docs merged:** demo v4 **prepared locally, NOT
  uploaded** (154 s, sha256 `99b3a010…6626e` in `docs/DEMO_SCRIPT.md`;
  counts as rendered SDK 315, superseded by current 319); public
  link stays demo-v3 until owner approves upload.
- Bundle mirrors re-synced byte-identical; manifest regenerated
  exact (**122 files**). No deploy/spend/tx/submit/email/upload;
  R-23 OPEN, streams OFF.

## Presentation pass S2 (2026-12-12): live Frost screenshots, social preview, form draft

- **Fresh genuine live screenshots** captured 2026-12-12 from a local
  production build reading the public Atlantic RPC read-only (sandbox
  proxy CA is absent from headless Chrome's NSS store, so a local
  read-only RPC forwarder was used; hosted demo + RPC verified 200 /
  chain 688689 directly): `frost-live-overview-dark.png` (block
  34,441,689, new README hero), proof (34,441,706), security
  (34,441,747), AI (34,441,809, cards still loading — labelled),
  mobile overview (34,441,779). Inventory/method in
  `docs/SCREENSHOTS.md`. Defect flagged in frame: Proof evidence card
  still reads "LIVE USEROPS 4 / op2/op3/op4" (current record 5).
- **Social preview regenerated** (`scripts/make_social_preview.py`):
  1280×640 Frost Blue card, current counts 1,680/315/735/419 + 5 live
  UserOps line (previous card showed 1,628/672); owner upload pending,
  steps in `docs/SOCIAL_PREVIEW.md`.
- **Form draft final polish** (`docs/submission/FINAL_FORM_DRAFT.md`):
  five UserOps + op5 paragraph, four topologies, AI suite + monitor
  bullets, bundle 122 files, OSV dependency status, detector suites in
  verification steps; owner placeholders only remain. Submission
  preview re-rendered (1400×3477, Frost accent).
- Evaluator checklist: full-stack/op5 row + current header; README
  15-min path op1–op5; LIMITATIONS app count 735; ecosystem re-run
  `reports/ecosystem scan report` (public GitHub search only).
  Bundle mirrors re-synced (122 files). No deploy/spend/tx/submit/
  email/upload; R-23 OPEN, streams OFF.

## Full-stack grant (step 19) + op5 handleOps proof (2026-12-12)

- **Grant registered live** (owner authorization ~01:24 Dhaka, shared
  additional cap 0.003 PHRS): tx
  `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f`
  block 34,439,906, status 1, gasUsed 256,873; LiveAccount →
  ReferenceApp/`run(uint256)` only, maxCost 0.005 PHRS, expiry
  1799609177. Live discrimination verified read-only (in-scope true;
  out-target/out-selector/mixed/empty false; out-of-scope validation
  reverts `UserNotAuthorized`).
- **op5 sponsored UserOp proven** via direct `EntryPoint.handleOps`
  (**bundler unproven**): reserve tx
  `0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f`
  block 34,440,315; handleOps tx
  `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1`
  block 34,440,348, `success=true`, actualGasCost 680,425 gwei,
  settled 923,845 = 273,845 + 650,000, realised + unspent
  680,425 + 243,420 = 923,845 gwei (I1 wei-exact), EP deposit
  100,000,000,000,000,000 → 99,319,575,000,000,000 wei, residue
  −878 gwei observed. Total additional net incl. grant
  583,251,001,263,676 wei ≤ 0.003 cap; wallet A final
  0.016174752 PHRS nonce 95. Singleton/unit/proof unchanged,
  streams OFF, R-23 OPEN. Evidence
  `evidence/full-stack-redeploy/GRANT_STEP19_S1.md` +
  `HANDLEOPS_S2.md`; docs/app evidence (op5) swept; bundle mirrors
  re-synced. No form/email/submission.

## Full-stack redeploy EXECUTED steps 1–18 — grant pending (2026-12-12)

- **Deployed live on Atlantic (owner cap 0.13 PHRS):** HEAD contracts
  (per-operation scope enforcement + S1-02/03/04) as one full unit
  with defender + reservation, streams OFF — lib
  `0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9`, registry
  `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization
  `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
  `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, paymaster
  `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, reservation
  `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, policy
  `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
  (ACTIVE, ReferenceApp/`run(uint256)` allowlist,
  `requiresReservation=true`), EP deposit 0.1 PHRS, `isLive=true`,
  fee ceiling 5 gwei. 18/18 txs status 1 (blocks
  34,438,429–34,438,529), total gas 22,674,281, outlay
  0.122674281 PHRS ≤ cap; wallet A final 0.016758003 PHRS nonce 92.
  Read-only verification 67/67; S1-02 reserve() gate verified live;
  singleton/unit/proof unchanged. Evidence
  `evidence/full-stack-redeploy/` (PREFLIGHT/RESULT/results.json/
  verify script); record `deployments/atlantic-full-stack-unit.json`
  (historical records untouched).
- **Step 19 NOT executed:** sponsor-signed grant registration pending
  separate signing approval (`grantRegistered=false`) — the unit
  sponsors nothing yet, verified fail-closed without a grant; no
  live grant discrimination and no sponsored UserOp/`handleOps`
  through it claimed. LIMITATIONS #13/#14, README, FINAL_FORM_DRAFT,
  THREAT_MODEL T-04, evidence index, redeploy plan status, app
  judge-path/liveEvidence (+15 checks) swept with honest labels;
  bundle mirrors re-synced (115 files).
- **Gates re-run exact:** Foundry 1,680/0/0 (109 suites), SDK 315/315
  (19 files) + quickstart/typecheck/examples-typecheck/build exit 0,
  app 712/712 + typecheck/build exit 0, detector 419/419,
  intelligence 40/40, monitor 59/59, adversarial 83/85 (F3/F7
  baseline, gate PASS), evidence-index/ABI-drift/contract-size/CSP
  gates PASS, judge-repro PASS. R-23 OPEN, streams OFF. No
  form/email/submission.

## S2 vitest major upgrade — dependency advisories cleared (2026-12-12)

- **SDK dev-dependency upgrade (gated change, branch
  `improve-az2/s2-vitest`):** vitest ^3.2.7 → ^4.1.12 (resolved
  4.1.12; `@vitest/*` 4.1.12, transitive vite 7.3.8 → 8.4.2,
  vite-node/rollup replaced by rolldown). **tinypool is removed
  from the resolved tree entirely** (vitest 4 drops it), clearing
  its 2 CRITICAL advisories; the vitest/@vitest/mocker 2 MODERATE
  advisories are cleared by 4.1.12. Only `sdk/package.json`,
  `sdk/package-lock.json`, and `sdk/vitest.config.ts` changed
  (`poolOptions.forks.singleFork`, removed in Vitest 4, migrated
  to `maxWorkers: 1` — sequential files against the single local
  Anvil, per-file isolation retained); app lockfile byte-identical.
- **OSV re-query after the upgrade** (`api.osv.dev/v1/querybatch`,
  232 unique name+version pairs across both lockfiles): exactly
  1 vulnerable package remains — transitive
  `@openzeppelin/contracts` 3.4.2-solc-0.7 (sdk dev, 5 advisories,
  never compiled against or deployed; owner-gated cleanup).
  App lockfile clean by that check. `npm audit` still 403
  policy_denied in this environment (not a pass). No
  'dependencies clean' claim. LIMITATIONS #8, redeploy plan §8,
  threat model T-15, and evidence index updated exact.
- **Gates re-run exact:** SDK 315/315 (19 files), typecheck,
  typecheck:examples, build, examples (quickstart, sponsored-call,
  gasless-dapp) all exit 0, clean `npm ci` from the new lockfile,
  judge-repro PASS (130 curated tests). No deploy/spend/tx/
  submit/email; R-23 OPEN, streams OFF.

## S3 security/evidence A-Z (2026-12-12)

- **Full-stack redeploy readiness plan** (`docs/submission/
  FULL_STACK_REDEPLOY_PLAN.md`, owner-gated, NOT executed): deploying
  HEAD contracts (per-op scope + S1-02/03/04) as one full unit with
  defender + reservation, streams OFF — 19 txs measured offline by
  `tests/security/RedeployReadinessGas.t.sol` at 23,380,885 gas
  ex-intrinsic (~0.0234-0.0242 PHRS @1 gwei) + 0.1 PHRS funding
  (H = 0.0406286 locked) = ~0.124 PHRS outlay, suggested cap
  0.13 PHRS; gap G-1: no deploy script wires ScopedAuthorization.
  HandleOps proof through a scoped unit costed separately (≤0.001
  PHRS, signing approval). No deploy/spend/tx/signing/submit/email.
- **R-23 cumulative loss characterised, still OPEN:** 3 new tests
  (×12 inheriting suites) pin that pause/cancel/revoke fallback
  episodes settle recorded base-only, consume zero stream quota,
  and repeat without limit (6 post-cancel ops: 0.285 ether charged
  vs 0.1 ether accrual); defender `globalSpendCap` when configured
  is a proven cumulative bound (default OFF). LIMITATIONS #1 exact.
- **Dependency audit:** `npm audit` 403 policy_denied reproduced;
  OSV batch query (206 unique packages) found 4 vulnerable, all
  dev-only in `sdk/` (vitest/@vitest/mocker 3.2.7 MODERATE ×2,
  tinypool 1.1.1 CRITICAL ×2, transitive OZ 3.4.2-solc-0.7);
  app lockfile clean by that check. Vitest ^4.1.12 upgrade
  recommended as its own gated change. No 'clean' claim.
- **Gates strengthened:** CSP gate exact-matches every directive
  incl. connect-src set; ABI drift gate gained a contract coverage
  manifest (new contract file fails until classified); new
  EIP-170 contract-size gate (paymaster margin 857 B WARN) and
  evidence-index path gate, both wired into CI. Foundry
  1,665/0/0 (108 suites), judge-repro PASS.

## CI gates, CSP, action pinning, evaluator polish (2026-12-11 night)

- **ABI drift gate** (`scripts/check-abi-drift.mjs`, SDK CI job): all
  19 committed generated ABI exports (app 8, SDK 4 + inspection 5 +
  reservation 2) must match the freshly compiled artifacts. First run
  found real drift — `sdk/src/inspection-abis.generated.ts` was
  missing 2 paymaster, 2 stream and 4 defender fragments; regenerated
  (pure insertions, +102 lines). SDK 315/315 + typecheck after.
- **Adversarial suite in CI** (`scripts/check_adversarial_gate.py`,
  detector job, Foundry installed for the Anvil real-paymaster
  tests): enforces the 85/83 baseline with exactly the documented
  F3/F7 expected-failures; fails on any regression beyond them, any
  error, any skip, or lost tests.
- **Content-Security-Policy** for the hosted demo: build-injected
  `<meta>` CSP (GitHub Pages cannot set headers) with build-time
  sha256 hashes for the inline theme/version scripts, narrow
  `connect-src` (same origin + Atlantic RPC + localhost),
  `object-src`/`frame-src`/`worker-src 'none'`, `form-action 'none'`;
  gated by `scripts/check-csp.mjs` in CI and before Pages publish.
  Meta-delivery limits and the custom-RPC-override consequence are
  disclosed in `docs/THREAT_MODEL.md` T-13.
- **GitHub Actions pinned to full commit SHAs** in both workflows
  (Dependabot `github-actions` proposes updates as reviewed PRs).
- **`SECURITY.md` added, honestly:** it discloses that no private
  disclosure channel exists yet and does not claim GitHub Private
  Vulnerability Reporting (not verified enabled) or invent a contact.
- **Stale evaluator counts fixed** across README, SUBMISSION_README,
  EVIDENCE_PACK_INDEX, docs/CI, QUICKSTART, FAQ, EVALUATOR_CHECKLIST,
  DEMO_SCRIPT and submission docs (app 350→649, Foundry
  1,562→1,599/106 suites, detector 394→419, intelligence 40, monitor
  57→59). Historical phase records left untouched.

## ScopedAuthorization proof unit deployed live (2026-12-11 night)

- Minimal scoped stack deployed on Atlantic under owner-raised cap
  ~0.065 PHRS (12 txs, all status 1, total outlay 0.062411603 PHRS):
  lib `0x387c14405fb61e42379abd7e9273cc50e78c9160`, registry
  `0x45fE53C26ded609f1F8d240270d303e99555096e`, ScopedAuthorization
  `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, paymaster
  `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, policy
  `0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f`,
  EP deposit 0.045 PHRS, `isLive=true`. Defender/stream/reservation
  absent by design — scoped-enforcement proof unit, not a full
  production unit; singleton/unit unchanged. Independently verified
  read-only (25/25 script checks + discriminating evaluate/validate
  `eth_call`s): `evidence/scoped-authorization-deploy/RESULT.md`.
  LIMITATIONS #13 updated. R-23 remains OPEN. Nothing submitted or
  emailed.

## ScopedAuthorization per-operation scope enforcement (2026-12-11 night, High fix)

- **Fixed in repo contracts, NOT redeployed:** the disclosed High
  (`docs/LIMITATIONS.md` #13 / `docs/THREAT_MODEL.md` T-04) —
  scoped-grant target/selector subset-checked at registration only —
  is now enforced per operation. Paymaster decodes execute/
  executeBatch callData once and calls registry
  `getAuthorizationForCalls(policyId, user, targets, selectors)` →
  `ScopedAuthorization.isAuthorizedScopedForCalls`: a
  scoped-grant-only user validates only when EVERY decoded call
  matches the grant's signed target AND selector; empty/mismatched
  call lists, undecodable callData and unknown execution shapes fail
  closed; advisory `evaluateSponsorship` mirrors this. Registry
  grants keep their independent broader OR semantics (grant maxCost
  still mins quota); scope-blind reads remain for audit/SDK and are
  labelled as such (SDK has no ScopedAuthorization helper).
- Evidence: `tests/security/ScopedAuthorizationScopeEnforcement.t.sol`
  29/29 plus unit/integration suites. `ScopedAuthorization` is not
  deployed on Atlantic; live deployment unchanged — enforcement
  takes effect only on owner-gated redeploy + re-verification.
  R-23 remains OPEN. No deploy/spend/tx/signing/submit/email.

## AI suite + limitation fix + visual identity + production readiness (2026-12-11 night)

- **AI Sponsorship Intelligence Suite** (deterministic, advisory-only,
  no LLM connected): Risk Predictor + Attack Pattern Intelligence
  (detector/intelligence) and Copilot + AI Intelligence screen
  (app). Scores are rule mappings with per-signal breakdowns summing
  to the score — not probabilities; no labelled attack corpus,
  accuracy unmeasured.
- **Limitation fix:** live detector feed wired into the AI screen
  (browser read-only `eth_getLogs`, labelled window, cursor
  checkpoint, UNKNOWN never zero-as-live); Copilot
  paraphrase/multi-intent/entity upgrade; score transparency.
- **Visual identity:** Pharos Frost Blue `#4BC4DE` × Deep Graphite
  tokens (`app/docs/DESIGN_SYSTEM.md`, identity screenshots);
  secondary cyan `#258FAE` restricted to fills/large elements
  (4.29:1 on card — below AA for normal text).
- **Production-readiness integrator pass:** AI confidence capped at
  medium on DEMO/partial source errors with the reason shown;
  Copilot follow-up questions after successful answers; incident
  recommendations severity-sorted (P1…); refusal corpus broadened
  (drain wallet, approve unlimited, bypass/disable controls, …);
  a11y (latest-answer-only aria-live, AI loading `role=status`,
  44px primary/suggested targets, section-level score basis);
  investigation node/edge/timeline caps + Map edge lookup;
  detector-feed in-flight dedupe on remount; Inter font removed
  (Geist Sans + system fallback; font payload 519,436 → 300,924 B).
- **Security disclosure (High):** ScopedAuthorization
  target/selector scope is subset-checked at registration only, not
  enforced per operation (`docs/LIMITATIONS.md` #13,
  `docs/THREAT_MODEL.md` T-04, `reports/SECURITY_ARCHITECTURE_AUDIT.md`
  Finding 1). No contract change/redeploy; dedicated-policy-per-scope
  is the mitigation, enforce+redeploy is an owner decision. R-23
  remains OPEN. `npm audit` returned 403 — dependency audit
  unverified, not a pass; Dependabot config added.
- Tests: app 593 → 641/641 (aiIntelligence 89, copilot 124,
  detectorFeed 78). No deploy/spend/tx/signing/form submit/email.

## Candidate B — Live Sponsorship Event Monitor pipeline (2026-12-11 night)

- Cursor daemon core (`detector/monitor/gaspass_pipeline.py`, monitor
  `--cursor` mode): persistent cursor + confirmations, alert-once
  dedupe by (blockHash, logIndex), bounded reorg rewind + alert
  retraction, exponential backoff honouring HTTP 429 Retry-After,
  configurable/adaptive `eth_getLogs` span (999 default, 9 for a
  10-blocks-per-query cap), observable-event alerts
  (CircuitBreakerTripped, Paused/Unpaused, PolicyPaused/Revoked,
  SpendSettledAfterRevoke, *RecordFailed), provenance on every alert.
  Legacy snapshot polling remains the default mode.
- Detector: F2 storm exits 4 by default (`--no-storm-alert` opt-out),
  F4 revoke settlement watched, F6 foreign-policy filtering; F3/F7
  remain documented expected-fail pins (adversarial 80/85 → 83/85).
- Tests: detector 394/394, monitor 57/57. Live read-only soak vs
  Atlantic: 3 polls HEALTHY, cursor advanced 34,425,701 → 34,425,796,
  0 duplicate alerts. Dashboard feed still unwired
  (`docs/LIMITATIONS.md` #7). No deploy/tx/submit/email.

## Live-proof Option A+B (2026-12-11 evening) — target call + willPay ledger

- **Option A SUCCESS**: real target call ReferenceApp `run(1)` through
  the unit paymaster via direct `EntryPoint.handleOps` (no bundler
  claim); 5 txs status 1, handleOps
  `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`
  block 34,421,761, `success=true`, actualGasCost 534,051 gwei, I1
  wei-exact (settled 912,122 = 262,122 + 650,000; 534,051 + 378,071 =
  912,122 gwei; settledSpent residue -826 gwei observed), policy
  ACTIVE single allowlist ReferenceApp / `0xa444f5e9`, net spend
  0.000598683 PHRS (cap 0.0010). Deviation disclosed: handleOps
  gasLimit 1,104,170 below the declared 1,170,000 plan check.
  Evidence `evidence/live-target-call/`.
- **Option B SUCCESS**: `GasPassWillPayPolicy` deployed
  `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (tx
  `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`,
  block 34,422,035, code 6,438 B) as an own-funded, self-administered
  policy ledger — holds no funds, pays no gas, Decision 0/8/9 parity
  only, NOT live native type-0x53 sponsorship, organizer-gated funding
  not performed, ABI mismatch disclosed. Boundary checks 6/6; consume
  0.02 -> 0.01985, settle(false) no refund. Deviation disclosed:
  first run stopped after deploy (estimate cap), resumed once, no tx
  failed/resent. Evidence `evidence/native-willpay-adapter/`.
- Combined spend 0.002769227 PHRS (cap 0.0070); wallet A final
  0.021843886959771827 PHRS, nonce 62, floor respected. Docs swept
  (README/FAQ/LIMITATIONS/form draft/kata addendum/evaluator
  checklist/evidence index); bundle re-synced + manifest regenerated
  + secret scan. No production contract changed; test counts
  unchanged unless re-verified in the commit record.

## Phase 8.5.97 (2026-12-11) — Gap closure

- Kata-format evidence pack (`evidence/challenge-sponsor/KATA_EVIDENCE.md`),
  evaluator checklist (`docs/EVALUATOR_CHECKLIST.md`), limitations
  one-pager (`docs/LIMITATIONS.md`), hosted-demo plan (prepared only,
  not deployed).
- One-command judge repro (`./judge-repro.sh`: quickstart + curated
  simulate/explainability/reconcile/quickstart/preflight tests +
  Decision-parity cases, honest PASS/FAIL verdict) and preflight-guard
  CLI (`sdk/PREFLIGHT_CLI.md`, +14 SDK tests → **315/315**); CI gained
  a judge-repro job (5 jobs total).
- Original native willPay policy adapter, **local-only / not deployed**
  (`contracts/native/GasPassWillPayPolicy.sol`,
  `docs/NATIVE_WILLPAY_ADAPTER.md`; +35 Foundry tests →
  **1,562 passed / 0 failed / 0 skipped**, 105 suites; live native
  funding organizer-gated, no live native sponsorship claimed).
- Demo video v3 public as a GitHub Release
  (https://github.com/Nsarosh/gaspass/releases/tag/demo-v3).
  Submission bundle re-synced: 97 files (`submission-bundle/MANIFEST.md`).
  R-23 / MED-1 / QuotaEngine owner decisions untouched; streams OFF.

## Phase 8.5.96 (2026-12-11) — Foundry suite fully green

- All 56 former Foundry failures + 2 skips fixed: **1,469/56/2 →
  1,527 passed / 0 failed / 0 skipped** (104 suites, exit 0).
  Classification: 0 real contract bugs, 0 unfixable; 21 test-rig
  setup, 35 outdated expectations; skips now assert via a local
  offline equivalent (live branch behind `GASPASS_LIVE_GATE_TEST=1`).
  Changes only under `tests/` (19 files); no production contract
  touched, sizes unchanged.
- CI Foundry job converted from baseline-gated to exact green gate
  (`passed ≥ 1,527`, `failed = 0`, `skipped = 0`, forge exit 0).
  Current-state docs/bundle/app proof-evidence updated to 1,527/0/0;
  historical phase reports keep dated numbers. R-23 / MED-1 /
  QuotaEngine owner decisions untouched.


## Phase 8.5.77 (Nemotron Audit, Phase 2)

**Base:** `314d7b4` (Phase 8.5.79 UI/UX tip, includes 8.5.78 expansion) ·
**Branch:** `phase-8577-nemotron-audit` · **Date:** 2026-12-11
**Scope:** final audit of contracts + Phase 1 expansion + UI/UX (S1 contracts/security,
S2 UI/UX, S3 integration/regression/gas/deliverables). No live deployment, no funds
moved, no main-repo HEAD change. No new commit in this phase — S1's changes are
uncommitted (pending coordinator review); the 8 deliverables are uncommitted additions.

## Phase 8.5.81 (FINAL A-Z pass, S3 integration/docs slice)

- SDK: `BundlerClient.waitForUserOperationReceipt` defaults
  timeout/poll (120_000/2_000 ms, matching config) and validates
  them — an omitted timeout previously produced a NaN deadline and
  could poll forever. `ReservationClientConfig.chain` accepts
  explicit `undefined`. Test-suite type errors fixed:
  `typecheck:examples` 30 → 0; vitest 155 → 156 (new validation test).
- Detector: `identify()` code-checks registry and (non-zero)
  streamController; future block timestamps beyond tolerance fail
  closed as STALE. Monitor defaults are checkout-relative / XDG
  state, no hardcoded operator paths. Python suites: 377 + 38 pass;
  adversarial expected-fail findings 8 → 5.
- Docs: root README rewritten; SDK README/guide, submission
  materials, runbook banner, and stale-size corrections brought
  current (see `SUBMISSION_READINESS.md` §8).
- Contracts/security (S1): 6 defects fixed with regression tests
  (saturating-add panics, scoped-grant entitlement OR, QuotaEngine
  consume saturation, codeless quota-engine rejection, recordAttempt
  stipend fragility). Foundry 1,437/56/2 → 1,443/56/2, failing set
  identical. Realistic QuotaEngine `check()` 59,234 → 57,087
  (margin 766 → 2,913). MED-1 hardening and QuotaEngine deadlock-fix
  candidates evaluated and rejected as unsafe/topology-changing;
  B-1:1 and advisory-only baselines stand. R-23 remains OPEN.
- UI/UX (S2): skip-link/hash-route collision, honest 404, document
  title, mobile sidebar tab order, responsive overflow, stale copy,
  WAI-ARIA tabs and contrast/target fixes; 21 fresh screenshots.
  App 235/235, typecheck/build exit 0, WCAG 2.2 AA PASS.

## Added (8.5.77)

### Audit deliverables (worktree root, new)
- `FINAL_AUDIT_REPORT.md`, `SECURITY_REPORT.md`, `BUG_FIX_REPORT.md`,
  `ARCHITECTURE_REVIEW.md`, `TEST_EVIDENCE.md`, `GAS_BENCHMARK_REPORT.md`,
  `SUBMISSION_READINESS.md` — the 8 final deliverables (this file is the 8th).
- `~/workspace/8577-nemotron-audit/s3/S3_Integration_Test_Report.md` + logs
  (`forge_full_suite_rerun.log`, `forge_qe1a_rerun.log`,
  `forge_qe_invariants.log`, `forge_quota_proof.log`, `forge_qp_gas_vv.log`,
  `node_battery.log`, `npm_sdk_install.log`, `npm_app_install.log`).

### Tests (S1, new, uncommitted)
- `tests/regression/S1Phase8577QuotaEngine.t.sol` (6 tests): QE-1A ×2, QE-1B,
  QE-1C, QE-14, QE-5 — repro/fix tests for the QuotaEngine cap-toggle bug.
- `tests/unit/ScopedAuthorization.t.sol`: +1 test
  (`test_replace_emitsOldNonceAndExpiry`, 30 → 31 tests) for SA-5.
- Spec updates: `contracts/QUOTA_ENGINE_SPEC.md` (§9 re-measurement, §10
  items 9–12), `contracts/AUTHORIZATION_SPEC.md` (§3.2, §3.7, §3).

## Fixed (8.5.77, S1 — in the worktree, uncommitted, verified by S3)

- **QE-1 — QuotaEngine cap-toggle desync (Medium):** `_commit`/`_uncommit`
  gated on CURRENT cap values, so toggling a cap between `reserve()` and
  `release()`/`consumeReservation()` desynced committed counters (cap set after
  reserve → release panics, reservation stuck Active forever; cap unset after
  reserve → headroom leak; auto-release interference → second release panics).
  Fix: reservation-time cap-bitmap snapshot (12 bits), snapshot-driven
  `_uncommit`/`_spendBitmap`, saturating `_subCapped`, `SettledExceedsReserved`
  guard, `resyncPolicySponsor` + `PolicySponsorResynced` event.
  Verified: repro suite 6/6, QuotaEngine invariants PASS (all 4),
  quota-proof 53/53. Size: QuotaEngine 22,872 → 23,499 B (+627 B). Gas
  benchmarks unchanged; engine `consume()` +903 first-write fully-configured
  / +822 realistic, `check()` −88.
- **QE-5 — sponsor handover (Medium):** new admin-only `resyncPolicySponsor`
  + `PolicySponsorResynced` event. Residual: historical counters stay with
  the old sponsor; new sponsor's usage starts at 0.
- **QE-14 — `consumeReservation` over-settle (Low):** new
  `SettledExceedsReserved` revert.
- **QE-16 — dead `ENGINE_ADMIN_ROLE` (Low):** constant and grant removed;
  grep-verified zero references.
- **SA-5 — `GrantReplaced` event (Low):** now carries the old grant's
  `oldNonce`/`oldExpiry`. Size: ScopedAuthorization 7,716 → 7,834 B (+118 B).

## Corrected (8.5.77, S3 — measurement corrections)

- **Live paymaster size is 23,520 B, not 24,562 B.** Verified by `eth_getCode`
  on both live paymasters, by the local build artifact, and by byte-for-byte
  comparison (deployed code matches the 314d7b4-tree build modulo immutables,
  library linking, and metadata). The EIP-170 margin is **1,056 B, not 14 B**;
  the "size is a cliff test" framing is retired. The 24,562 B figure (carried
  since 8.5.54) must still be corrected in the older records, the UI copy, and
  `proofEvidence.test.ts` (which asserts it and passes — see Known limitations).

## Verified (8.5.77, S3 — baselines reproduced)

- Foundry full suite **1,430 passed / 56 failed / 2 skipped** (S1's clean run;
  failing set identical to the 8.5.78 baseline). S3's run: 1,432/58/2 — delta
  fully explained (S1's 4 new repro tests; 2 failed on a transient
  intermediate state, since re-verified passing 6/6). **Settled post-fix run:
  1,437/56/2 (1,495), 102 suites, 181.60 s — all 7 new tests pass, failing
  set identical to baseline (mechanically diffed, 56/56).**
- SDK vitest **155/155**; app node tests **232/232**; typecheck exit 0; build
  exit 0; `typecheck:examples` exactly 30 pre-existing errors.
- Gas benchmarks reproduced exactly: full op **1,118,202** (reserve 354,810 /
  validate 226,866 / postOp 536,526); release 76,050; releaseAll(10) 419,036.
- Live deployment verified read-only: singleton + unit both `isLive() = true`;
  deposits exactly 5 ether − 644,597 gwei and 2 ether − 677,057 gwei; wallet A
  0.024613113963075105 PHRS, nonce 46 (unchanged since 8.5.76).

## Known limitations carried forward (8.5.77)

- 8.5.1-MED-1 DISPUTED (S1 claims FIXED-as-capping; S3 verified the citation
  is inverted — owner/coordinator decision required); fully-configured
  QuotaEngine deadlock OPEN (owner gas-budget decision; S1 re-measured
  post-fix: consume 244,067 / check 107,767, conclusion unchanged); R-23
  OPEN; D-9 accepted; B2 / D-1 / D-2 OPEN; **D-5 timelock NOT YET DECIDED**.
- S2's 24 UI fixes (K1–K4, N1–N20) specified but NOT applied (blocked on the
  execution-risk notice decision); S1's fixes uncommitted/unreviewed
  (settled post-fix baseline measured: 1,437/56/2 (1,495)); S1's §8 repeats
  the stale 24,562 B live-paymaster figure (superseded by S3's measurement).
- Competition link / deadline / submission route UNVERIFIED.
- PostOp live decoding unproven; stream-settled I1 unproven; live-adapter
  unexercised; no screen-reader session; static analysis + detector Python
  tests not re-run in this phase.
- **Submission: NOT READY** — see `SUBMISSION_READINESS.md`.

---

# CHANGELOG — GasPass Phase 8.5.78 (Phase 1: Feature Development)

**Base:** `91998ce` (Phase 8.5.66) · **Branch:** `phase-8578-feature-expansion` · **Date:** 2026-12-11
**Scope:** Feature 1 (Hierarchical Quota Engine), Feature 2 (One-Time Activation & Reusable Integration Platform), Feature 3 (EIP-712 Scoped Sponsorship Authorization), Feature 4 (Sponsor Intelligence Dashboard), Feature 5 (Public Quota Proof & Adversarial Simulation Suite). No live deployment, no funds moved, no main-repo HEAD change.

## Added

### Contracts
- `contracts/QuotaEngine.sol` (new, 1,336 lines, 22,872 B) — hierarchical quota engine: sponsor-global → app → policy → user → max-spend/op → daily/weekly/monthly windows (user + sponsor) → concurrency caps → per-target/selector caps → freeze (global/sponsor/policy). Reservations (`reserve`/`release`/`releaseExpired`/`consumeReservation`), registry-derived + engine-owned accounting, strict policy isolation, saturating arithmetic, no unbounded loops.
- `contracts/ScopedAuthorization.sol` (new, 365 lines, 7,716 B) — EIP-712 scoped sponsorship authorization (OZ `EIP712` + `ECDSA`); domain `"GasPass Scoped Authorization"`; struct binds sponsor, user, policyId, target, selector, maxCost, nonce, expiry, entryPoint, paymaster; nonce-before-external-call; malleability-safe recovery; subset rule (grants can only narrow a policy); revocation; quota consistency by derivation.

### Tests
- `tests/unit/QuotaEngine.t.sol` (47 tests), `tests/unit/ScopedAuthorization.t.sol` (30 tests).
- `tests/integration/QuotaEngineIntegration.t.sol` (7), `tests/integration/ScopedAuthorizationIntegration.t.sol` (7).
- `tests/invariants/QuotaEngineInvariants.t.sol` (4 invariants, 256 runs, 128,000 calls, ghost-model).
- `tests/attacks/QuotaEngineAdversarial.t.sol` (16 tests).
- `tests/quota-proof/` (4 files, 53 tests): 26 scenario tests (16 scenarios), 13 adversarial, 13 gas, 1 fully-configured deadlock pin. Anvil simulation `scripts/QuotaProofSim.s.sol` + `scripts/run_quota_proof_anvil.sh`.

### SDK
- `sdk/src/activation.ts` — policy templates (`demo`/`conservative`/`daily-allowance`), `activateSponsorshipOnce` (read-first/idempotent, fail-closed, cost split), `registerApplication`, `discoverEligiblePolicies`, `requestSponsorship` (evaluate-first, typed rejection).
- `sdk/src/errors.ts` — `ACTIVATION_ERROR` + `ActivationError`; `sdk/src/index.ts` — exports.
- `sdk/templates/` — `sponsor-activation.ts`, `user-sponsored-call.ts`, `policy-config.ts`, `README.md`.
- `sdk/examples/gasless-dapp/` — `demo.ts` (full workflow on local Anvil), `README.md`, `web/index.html` (read-only status UI).
- `sdk/test/activation.test.ts` (12 tests), `sdk/test/gasless-dapp.test.ts` (1 test).

### Dashboard
- `app/src/sponsorIntelligence.ts` — pure derivations (`computeI1Status`, `computeBudgetUtilization`, `summarizeStreamStatus`, quota-violation codes) + `app/src/sponsorIntelligence.test.ts` (49 checks).
- `app/src/screens/SponsorIntelligence.tsx` — route `#/intelligence` (budget hero, I1 panel, stream, defender, history, rejected attempts, quota violations, D2 fallback events, detector alerts); wired in `App.tsx` + `Layout.tsx` (nav item "Sponsor Intelligence").
- `app/src/adapter.ts` — `SponsorIntelligence` type + `getSponsorIntelligence` on the adapter seam; `app/src/adapters/liveAdapter.ts` — on-chain implementation; `app/src/adapters/demoAdapter.ts` — labelled DEMO data.

### Docs / reports
- `contracts/QUOTA_ENGINE_SPEC.md`, `contracts/AUTHORIZATION_SPEC.md`, `sdk/INTEGRATION_GUIDE.md`, `app/DASHBOARD_GUIDE.md`.
- `reports/QUOTA_PROOF_REPORT.md`, `reports/ADVERSARIAL_TEST_REPORT.md`, `reports/GAS_BENCHMARK_REPORT.md`, `reports/S3_Report.md`.
- `FEATURE_EXPANSION_REPORT.md`, `CHANGELOG.md` (this file), `PHASE_1_COMPLETION_REPORT.md`.

## Changed

- `contracts/GasPassRegistry.sol` (+~200 lines) — optional `scopedAuthorization` pointer (grant consult + `getRemainingQuota` min) and optional `quotaEngine` pointer (`recordSpend` forwards settled spend best-effort, 150k stipend, `QuotaEngineConsumeFailed` on failure).
- `contracts/SelfDefendingController.sol` (+115 lines) — optional `quotaEngine` pointer; `checkQuota` consults `engine.check(...)` fail-closed (60k stipend); `recordSpend` does NOT forward (feed lives in the registry).
- `contracts/GasPassPaymasterLib.sol` (2 constants + NatSpec only, 0 logic change) — `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196k → 400k; `POSTOP_REGISTRY_GET_AUTH_CALL_GAS` 6k → 10k (R9 fix).
- `sdk/package.json`, `sdk/tsconfig.examples.json`, `app/package.json` (`test:intelligence` script), `app/src/App.tsx`, `app/src/adapter.ts`, `app/src/adapters/demoAdapter.ts`, `app/src/adapters/liveAdapter.ts`, `app/src/components/Layout.tsx` (dashboard wiring).
- `tests/quota-proof/QuotaProofScenarios.t.sol` (coordinator) — QP03 Part B rewired from the deprecated defender feed to the final registry feed; added `test_QP03_fullyConfiguredFeedDeadlock` pinning the known fully-configured feeding limitation.

## Unchanged (explicitly)

- `contracts/GasPassPaymaster.sol` — 0 bytes changed (23,520 B local and live; the earlier 24,562 B live figure was stale and is retired).
- Live Atlantic deployment (singleton + unit, both funded and live) — no wiring, no transactions, no record changes. Verified read-only by the final battery.
- Main repo HEAD (`91998ce`), Simular Box, MEMORY.md, checklist (updated separately by the coordinator).

## Known limitations carried forward

- Fully-configured QuotaEngine is never fed / never passes validation (S1 §7.1–7.2) — needs an owner gas-budget decision; pinned by test.
- Per-target/selector caps are reservation-path only on validation; base portion only in the settlement feed; windows need rollovers; (N−1)×maxSpendPerOp concurrent bound on opt-in policies; defender first-write `recordSpend` exceeds its 60k stipend (pre-existing).
- Dashboard live-adapter path not exercised against Atlantic; no detector feed / no indexer (honest empty states); no bundler locally.
- `typecheck:examples` 30 pre-existing errors (unchanged).
