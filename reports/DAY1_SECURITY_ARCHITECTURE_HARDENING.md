# GasPass DAY 1 — Security & Architecture Hardening Report

Date: 2026-12-11 (Asia/Dhaka). Brief supplied by owner; audit/work originated by agents.
No deploy, transaction, spend, form submission, email, or push was performed.

## 1. Initial state

- HEAD at start and throughout: `f3e9622d6f8581070b37a259bf90cc4ab9dff1d1`
- Branch: `phase-8577-nemotron-audit`
- Worktree: dirty from the start — a parallel ScopedAuthorization per-operation
  enforcement session was modifying `contracts/GasPassRegistry.sol` and
  `contracts/ScopedAuthorization.sol`, and kept changing files during the audit
  (final state: 45 modified + 2 untracked, +925/−178, mixed parallel + Day 1 S2 work).
- Preserved `stash@{0}` (stopped-72H SDK WIP) untouched.
- Baseline verified on a clean clone of HEAD (see §4): Foundry 1,562/0/0,
  judge-repro PASS.

Because the tree never became clean, contract fixes were **proposed, not applied**
(S1), architecture/adversarial additions were **audited, not added** (S3), and no
local commit was made: committing would have swept the parallel session's
incomplete work into a Day 1 commit, violating git-safety. Push status:
**pending owner authorization** (and a settled baseline).

## 2. Security findings

### HIGH (open, known)
- **S1-01 / R-23 cumulative-loss exposure — remains OPEN.** Pause fallback shipped;
  cancel/revoke fallbacks exist in-tree as prototype but cumulative loss across
  repeated episodes is unbounded; owner decision/redeploy/re-enumeration not done.
  Streams OFF live, so not armed. Doc-vs-code tension: comments say "NOT shipped"
  while fallback code is in repo — a fresh deploy of HEAD would include it.
  Fix: do not close; gate behind explicit owner decision, deploy-time streams-OFF
  assertion, cumulative-loss bound proof. Test: repeated cancel-episode invariant.
- **S3-A1 Controller codehash pin is build-environment-sensitive.** Non-recursive
  submodule clone → remappings differ → pin mismatch → 64 test failures and silent
  stream fallback-to-base. Judge reproducibility risk. Fix: explicit `remappings`
  in `foundry.toml`, CI non-recursive clone smoke check, clear mismatch diagnostics.

### MEDIUM
- **S1-02** `SponsorshipReservation.reserve()` never checks user authorization:
  Sybil self-reserve locks sponsor budget (10 × maxSpendPerTx, 1 h TTL, repeatable)
  and hash-squatting can revert a victim's mandatory reservation. Availability only.
  Fix: require `registry.isAuthorized(policyId,user)`; tests for unauthorized/Sybil/authorized.
- **S1-03** Registry grant short-circuits scoped grant: expired registry grant shadows
  a valid scoped grant (AA32) until manual revoke. Fix: consult both, expiry = max
  (0 if either 0); re-measure validation gas/size (paymaster margin 857 B post-fix).
- **S1-04** ScopedAuthorization revocation does not invalidate unregistered pre-signed
  grants; a still-unused signed grant can revive authorization after revoke (within
  signed scope/maxCost/expiry). Fix: `cancelNonce` and/or grant epoch bumped on revoke.
- **S1-05** MED-1 B-1:1 stands (owner-accepted): compromised sponsor drains only its
  own policy deposit; defender caps default OFF — recommend caps ON in deploy checklist.
- **S1-06** QuotaEngine fully-configured advisory-only stands; per-target/selector spent
  never attributed on settlement path (`consume(...,address(0),bytes4(0))`) — document
  wherever QE caps are claimed.
- **S3-A2** ABI generated in 4 places with no CI drift gate; contract changes can leave
  app/sdk ABI silently stale. Fix: CI generate + `git diff --exit-code`.
- **S3-A3** App does not consume SDK; chain ID and rejection explanations duplicated —
  drift risk for a trust product. Fix: shared constants/taxonomy or parity tests.
- **S3-A4** Detector monolith (3,280 LOC), monitor `sys.path` import hack. Post-Day-2 split.
- **S3-A5** Adversarial suite (85 tests, 2 expected-fails) not in CI and expected-fails
  unmarked → always exit 1, new failures hide behind old. Fix: `expectedFailure` + CI.
- **S3-A8** EIP-170 margins: QuotaEngine 720 B, Paymaster 1,056 B (857 B after parallel
  ScopedAuth fix). Fix: CI size-budget gate.

### LOW / INFO
- S1-07 QuotaEngine `reserve()` no max TTL (quota lock until year 9999 by trusted role).
- S1-08 Expired scoped grant `maxCost` still mins quota until revoked (fail-closed, surprising).
- S1-09 Registry revoke does not revoke live scoped grant; SDK/UI must surface both sources.
- S1-10 `_extractCalls` ignores value/args; allowlist is target+selector only; denylist partial.
- S1-11 No batch/allowlist length caps; O(batch × allowlist) validation griefing bounded by declared gas.
- S1-12 Stored-epoch daily buckets: rollover timing allows up to ~2× daily limit in one calendar day; document bound, monitor rollover ops.
- S1-13 EIP-712 implementation sound (domain, binding, malleability, nonce); gaps: no EIP-1271, `expiry=0` never expires, registry SA/QE pointers re-pointable by admin without freeze/timelock.
- S1-14 `isLoosening` flags expiry `0 → finite` (tightening) as loosening; usability wart, safe direction.
- S3-A6 SDK tsconfig lacks `noUnusedLocals/Parameters`; dead eslint-disable directives.
- S3-A7 365/887 tracked files are markdown (218 at root) — judge signal/noise; archive + superseded banners.
- Adversarial gaps: front-running/MEV has no test or threat-model entry; invalid-signature
  matrix thin; malicious-token and reorg coverage partial; no CI secret-scan step.

### Parallel ScopedAuthorization fix — verified in dirty snapshot
Per-operation enforcement correctly wired: paymaster decodes calls once →
`registry.getAuthorizationForCalls` → every call must match signed target+selector;
empty/mismatched fail closed; advisory path mirrors; scope-blind reads documented
non-gating. Additive ABI only, no storage change in diff. **Deployed** singleton
`0x1CD0503bacfa3De01239C38987308c718A67e50E` / unit `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
do not have it — LIMITATIONS #13 remains live on-chain until redeploy + re-verification.
Sizes from test-compile artifacts: Paymaster 23,719 B (margin 857), Lib 23,247,
Registry 17,917, QuotaEngine 23,856, ScopedAuthorization 8,172, Reservation 10,168.
Scope-enforcement suite: 28 passed / 0 failed.

## 3. Fixes implemented (S2, app/monitor/AI — in worktree, uncommitted)

Full detail: `reports/DAY1_S2_APP_MONITOR_AI_SECURITY.md`. 12 findings fixed with
regression tests (P1×3, P2×8, P3×1):
- S2-01 detectorFeed now verifies `eth_chainId`; wrong-network = UNKNOWN, never LIVE.
- S2-02 Head-staleness check: age >900 s / future head = UNKNOWN stale.
- S2-03 localStorage cache fully re-validated on load (tampered cache cannot inject
  fake critical "live" events; truncated checkpoint never saved as complete).
- S2-04 RPC log filtering: emitter/tile bounds, hex-shape, 10k bound.
- S2-05 Rate-limit errors no longer trigger tile-halving retry storms (app + pipeline).
- S2-06 RPC URL https-only (http localhost excepted), embedded credentials rejected,
  origin-only redaction in errors.
- S2-07 Detector feed uses operator's effective RPC URL, not build default.
- S2-08 Sanitizer redacts URL-path keys; bidi/zero-width aligned in attack_patterns.
- S2-09 Monitor config validation (hex paymaster, chain_id, scheme, bounds); state fsync; bounded webhook read.
- S2-10 Valid-JSON wrong-type state fails closed UNKNOWN (exit 3), no crash.
- S2-11 Detector RPC response bounded 8 MiB; error payload redacted/capped.
- S2-12 Explorer href hex-validated; `no-referrer` policy.

Audited clean: secret scan (887 tracked files + dist + history) — no real secrets,
only documented Anvil test key/fixtures; no source maps in dist; no
`dangerouslySetInnerHTML`/`innerHTML`/`eval`; no wallet/sign/send surface in app;
AI deterministic, `llmConnected:false`, hypothesis labelling, confidence caps;
no key/sign/transfer/quota path exists for AI.

## 4. Test results (exact)

Clean clone of HEAD `f3e9622` (recursive submodules):
- `forge build` exit 0 (123 lint warnings); `forge test` **1,562 passed / 0 failed / 0 skipped**, exit 0.
- `./judge-repro.sh` 5/5 PASS, exit 0 (39 s).
- Non-recursive clone trap reproduced: 1,159 passed / 64 failed — see S3-A1.

Worktree snapshot (parallel WIP running; numbers are that moment's):
- SDK: 19 files, **315 passed**, exit 0; typecheck/examples/build clean.
- App: 10 suites, **649 passed**, exit 0; typecheck/build clean (index 439.7 kB, gzip 119.5).
- Detector **419 OK**; intelligence **40 OK**; monitor **57 OK**.
- Adversarial: 85 ran, **83 pass, 2 FAIL**, exit 1 — both known honest expected-fails
  (F3 unshipped fallback events, F7 floor-vs-trunc division), not regressions.
- S2 suites: app hardening 76, detector-feed 86, copilot 124, ai-intelligence 89;
  Python monitor+pipeline 59, intelligence 40, detector 39, ai-risk 15,
  score-transparency 10, candidate-b 17 — all OK (one daemon timing flake under
  parallel load, passes alone; one tsc OOM under parallel load, capped-heap rerun pass).
- S1: ScopedAuthorizationScopeEnforcement **28/28** on dirty snapshot.
- `npm audit` (sdk + app): **403 policy_denied**, exit 1 — dependency audit unavailable
  in this environment (known limitation, not a clean result).
- Secret scan pattern-only: no private-key/AKIA/ghp_/sk- hits; tracked `.env*` only
  examples + documented public `app/.env.production`.
- Unavailable: Slither/pyflakes not installed; live RPC soak out of scope;
  `forge build --sizes` OOM-killed under parallel compiles (sizes taken from artifacts).

## 5. Remaining risks

1. R-23 OPEN (streams OFF, not armed); prototype fallback in-tree vs "NOT shipped" docs.
2. ScopedAuthorization per-op fix not on deployed contracts; redeploy + re-verify required
   before any "fixed" claim for live addresses. S1-02/03/04 proposed, not applied (dirty tree).
3. MED-1 B-1:1 and QuotaEngine advisory-only unchanged (owner decisions).
4. Single-RPC data correctness trusted (dual-RPC cross-check proposed); no CSP on Pages
   (hash-based proposal in S2 report); npm audit unverified; no external audit.
5. Codehash-pin build sensitivity (S3-A1); ABI drift gate absent (S3-A2);
   adversarial suite not in CI (S3-A5); front-running/MEV untested.
6. Owner items unchanged: registration/track confirmation, team/contact details,
   Dec 15 email decision (cutoff Dec 16 21:59 Dhaka), Dec 18 final go + screenshot,
   deadline Dec 19 21:59 Dhaka.

## 6. Git status

- HEAD `f3e9622`, branch `phase-8577-nemotron-audit`, stash preserved.
- 45 modified + 2 untracked (+925/−178): parallel ScopedAuthorization session
  (contracts, tests, docs, bundle, sdk, README/CHANGELOG) mixed with Day 1 S2
  (app 13 files, detector 6 files, S2 report) and this report.
- **No commit made** — a clean Day 1 commit is not separable until the parallel
  session lands; committing now would include its incomplete work.
- **Push: pending owner authorization** (per brief, not pushed automatically).

## 7. Day 2 recommendations (highest impact only)

1. First-screen proof: LIVE chain read + 4 live UserOps + wei-exact I1 + paymaster
   margin in the first viewport; group navigation Operate / Prove / Intelligence / Developer.
2. Lazy-load copilot/aiIntelligence/detectorFeed out of the 439.7 kB index chunk.
3. One visual language for LIVE/DEMO/UNKNOWN/NOT CONNECTED; R-23 and ScopedAuth
   limitations as an honest "known limitations" card in Security Center.
4. One guided judge path ("Verify in 2 minutes": judge-repro, proof screen, live tx).
5. Keyboard-only judge path + 200% zoom table-overflow manual checks.
