# S3 Report — Phase 8.5.84 Elite Hardening & Adversarial Audit
## Phases 6 (Frontend/Data Integrity), 8 (Performance), 9 (DevSecOps)

Sergeant 3. Worktree `~/workspace/8577-nemotron-audit/worktree`, branch
`phase-8577-nemotron-audit`, HEAD verified `c5ca41e767ce5220f470d1e3f1ebe9ad6b2ed24b`
before and after (no commit made). Main repo untouched. Packaging leftover
(modified `EVIDENCE_PACK_INDEX.md`, `SUBMISSION_README.md`; untracked
`FINAL_SUBMISSION_SUMMARY.md`, two `app/docs/screenshots/final-*.png`,
`submission-bundle/`) verified present and untouched at start and end.
Concurrent `contracts/` + `sdk/` modifications in the worktree are other
sergeants' — S3 edited only `app/src/**`, `app/package.json`,
`app/package-lock.json` (one engines line), `app/.env.example`.

Owner decisions preserved throughout: MED-1 B-1:1 accepted; QuotaEngine
advisory-only; R-23 OPEN disclosed; detector/D2 feed unwired; streams OFF;
no bundler; live adapter unexercised vs Atlantic; no screen-reader session;
B3 unverified. Historical Atlantic 688689 / commit 91998ce /
VerifyDeployment 24/0/0 are never presented as live RPC or a new deployment.

## Baseline verification (independent, before edits)

- App tests: optimizer 19 + rejections 7 + intelligence 49 + evidence 84 +
  proof 76 = **235/235 passed** (prior claim confirmed).
- `npm run typecheck` exit 0; `npm run build` exit 0 (vite 6.4.6, 506 modules).
- Bundle baseline: `index` 429.08 kB (gzip 116.20), `vendor` 305.87 kB
  (gzip 98.09), CSS 41.90 kB (gzip 8.92), dist 1.6 MB incl. 15 font files.
- WCAG: token contrast computed from `theme.tsx` palette — all text pairs
  ≥ 5.08:1 (dark secondary/surface 6.72, light accent/white 5.08, etc.),
  consistent with the AA claim. 161 aria attributes, focus-visible ring,
  skip link, reduced-motion + forced-colors + print media present.
  **Limitation: no browser/screenshot tooling in this subagent — no visual
  QA or screen-reader session was performed; the 23-screenshot claim was
  not re-verified visually.**
- Secret scan (non-printing, 189 tracked files in app/sdk/detector/scripts,
  6 pattern classes): **0 hits**. `.env`/`dist` correctly gitignored; no
  `app/.env` present; no sourcemaps in dist; only console output is the
  ErrorBoundary `console.error`.

## Page / data-source map

All chain data flows through `GasPassAdapter` (`src/adapter.ts`); screens
never touch viem/RPC. Demo = `DemoAdapter` (fixed labelled samples, no
network). Live = `LiveAdapter` (read-only viem, fail-closed UNCONFIGURED
without addresses; history lists unavailable-with-reason, no indexer).

| Page | Adapter reads | Static/record data | Notes |
|---|---|---|---|
| Overview | budget, policy, paymaster, quota, events, series, txs, intelligence, verification, connection, defender | LIVE_OPS record (live mode), monitor snapshot | heaviest page (see F-P1) |
| Sponsorship | policy, paymaster, budget, quota, history, txs | LIVE_OPS settled record | |
| Policy Engine | policy, quota, budget | rejection reference | quota-cap % bars |
| Gas Streams | quota, connection, paymaster, events, stream | — | OFF state live; 30 s countdown tick |
| Entitlements | entitlement, policy | — | |
| Transactions | list + point lookup by hash | rejection reference | lifecycle stages |
| Reservations | list | LIVE_OPS reservation record | live: unavailable |
| Security Center | connection, paymaster, verification, defender, events, spend/failure rate, intelligence | LIVE_OPS, snapshot | shared posture model |
| Trust & Reputation | trust overview | — | live: UNCONFIGURED (no TrustRegistry) |
| Analytics | series | live-evidence totals, snapshot | live: unavailable |
| Sponsor Intelligence | aggregated intelligence | — | history/fallback/detector unavailable live |
| Policy Optimizer | policy, budget, quota, series + pure engine | localStorage draft | advisory only, never writes |
| Accounting | intelligence (I1) | LIVE_OPS accounting, verifyLiveEvidence | computed, not hardcoded PASS |
| Developer Hub | — (documentation) | sdkReference, LIVE_ADDRESSES | shown in both modes, labelled |
| Proof & Verification | — (evidence record) | proofEvidence, LIVE_OPS, snapshot | shown in both modes, labelled |
| Settings | — | config, LIVE_ADDRESSES | source/RPC/theme persistence |

Shell (`App.tsx`): hash routing with honest 404, per-screen ErrorBoundary,
4-axis StatusStrip (environment / RPC / configured-address check /
historical record — never merged), demo banner suppressed only where it
would be false (Developer/Proof/404), query bar with inline validation.

## Findings and fixes

Severity + type per finding. All "fixed" items have regression tests in
`src/hardening.test.ts` (53 checks) unless noted as screen-only logic
(no component test harness exists — see F-D1).

### Phase 6 — Frontend / data integrity

**F6-1 · MEDIUM · confirmed vulnerability (data integrity) — unknown rendered as zero (Overview).**
`rejectedCount`/`criticalCount` counted the empty unavailable list in live
mode, so Operational Posture rendered "0 request(s)" rejected while the stat
card above correctly said unavailable. Root cause: missing
`unavailableReason` guard (the neighbouring `eventCount` had it).
Fix: both return null when unavailable → renders "—". Screen-only logic.

**F6-2 · MEDIUM · confirmed vulnerability — formatter sign/dust corruption.**
Proven by execution before fix: `formatWei(1n)` → `"0 PHRS"`;
`formatWei(-807 gwei)` → `"0 PHRS"` (negative I1 residue hid sign+existence,
Accounting screen); `formatWeiShort(-5 PHRS)` → `"<0.0001 PHRS"`;
`formatWei(-1.5 PHRS)` → `"-1.4999 PHRS"` (truncation toward zero).
Fix: magnitude-based half-up rounding; nonzero dust renders bounded
inequality (`<0.0001` / `>-0.0001 PHRS`), never zero. Tested.

**F6-3 · MEDIUM · confirmed vulnerability — out-of-range chain values crash/overflow.**
`formatTimestamp(999999999999999n)` threw `RangeError` (screen blank via
ErrorBoundary); `formatCountdown` converted to `Number` first (precision
loss / Infinity days for max-uint expiries). Fix: explicit
`Unknown date (raw …)`; exact BigInt countdown division. Tested.

**F6-4 · HIGH · confirmed vulnerability — env config trusted blindly.**
`config.ts` cast any string to `Address` and counted it "configured"
(including the zero address — streams OFF would count as configured);
`VITE_CHAIN_ID=abc` → `NaN` → chain construction crash at render; any
string accepted as RPC URL; stored RPC override loaded unvalidated.
Fix: validated parsers (`parseEnvAddress/ChainId/RpcUrl`) fail closed
(address→null/UNCONFIGURED, chain/RPC→verified Atlantic defaults),
rejected variables named in `configIssues` and surfaced in Settings;
`missingLiveAddresses` treats zero/malformed as missing even for
hand-built configs; `loadRpcOverride` validates on load. Tested.

**F6-5 · MEDIUM · confirmed vulnerability — settlement unknown presented as settled/succeeded.**
Three instances: (a) unknown `SpendSettled` mode index defaulted to
`'opSucceeded'`; (b) failed settlement log lookup reported
`settlementFound: false` (false negative); (c) TransactionExplorer inferred
mode from UserOp outcome and rendered Settled stage "Done" when settlement
was unrecorded. Fix: mode `undefined` when unknown; `settlementFound`
tri-state (true/false/undefined=unknown, documented in `adapter.ts`);
lifecycle gains an explicit `? Unknown` stage; demo rows now carry explicit
recorded settlement fields instead of relying on inference.

**F6-6 · MEDIUM · potential risk — pending log stamped with latest block.**
`getTransactionByHash` fell back to the latest block when the event log had
no block number, scanning the wrong block and mis-stamping the timestamp.
Fix: fail closed `READ_FAILED` ("pending — retry once mined").

**F6-7 · MEDIUM · design weakness — "verified for this session" too weak.**
`getVerification` verified if any code existed at the 4 configured
addresses — possibly identical or unrelated contracts — and never checked
the EntryPoint that deposit/lookup reads flow through. Fix: EntryPoint code
check added; duplicate configured addresses fail verification with an
explicit check line. (Still code-presence only — identity binding to the
historical record remains a disclosed limitation, not claimed.)

**F6-8 · LOW · potential risk — unknown policy status cast to undefined.**
Out-of-range status enum became `undefined as PolicyStatus`. Fix: typed
`READ_FAILED`; existence checked before constructing the policy object.

**F6-9 · MEDIUM · confirmed vulnerability — malformed localStorage draft crashes Policy Optimizer.**
Blind `JSON.parse(...) as SavedDraft`; `{"savedAt":"x"}` crashed on
`.policyId.slice`/`toISOString`. Also demo-derived drafts were
indistinguishable in live mode. Fix: extracted `policyOptimizer/draft.ts`
with full shape validation (malformed → discarded); drafts record
`source` (demo/live; legacy = 'unknown') and the UI labels it. Tested.

**F6-10 · LOW · design weakness — known-absent defender reported as "not read yet" forever.**
`defenderTripped: null` conflated unread with read-and-absent, pinning
posture at UNKNOWN/pending. Fix: `defenderAbsent` input; known-absent
protection is DEGRADED with an honest reason; HEALTHY still requires every
input known-good. Overview + SecurityCenter pass it. Tested.

**F6-11 · LOW · confirmed bug — allocation % Infinity.**
Overview allocation rows computed `pct` from `reservedForQueriedUser`, which
is UNLIMITED when base quota is unlimited against a finite budget →
`Infinity%`. Fix: null pct renders "—". Screen-only logic.

**F6-12 · LOW · improvement — exact BigInt sorting.**
Transaction/Reservation sorts used `Number(bigint difference)` (ordering
breaks beyond 2^53 wei). Fix: BigInt comparators.

Verified-good (no change): useLoad clears stale data + cancellation guard;
NoQuery empty state vs error; refresh labelled "Refresh requested" (not
success-before-completion); demo identifiers reset on source switch;
`target=_blank` all `rel=noreferrer`; no `dangerouslySetInnerHTML`/`eval`;
Analytics/Intelligence unavailable handling; I1/budget derivations.

### Phase 8 — Performance (measured first)

**F-P1 · HIGH · improvement opportunity (demonstrated) — duplicate RPC volume.**
Static call-graph count, Overview live load/refresh, no stream linked:
shell 8 (connection 2 + verification 6) + Overview 101 (budget 17, policy 4,
paymaster 4, quota 12, intelligence 45, verification 6, connection 2,
defender 11) = **~109 JSON-RPC calls for ~39 unique reads**; no dedupe, no
batching, viem default 3 retries multiplying failure volume.
Fix: `InflightDeduper` in LiveAdapter — concurrent identical reads share
one in-flight promise, evicted on settle (resolve or reject), so refresh
always re-reads; **no TTL cache, no stale-data risk**. Applied to
connection/verification/policy/quota/budget/stream/entitlement/paymaster/
defender(+address)/spend/failure rate/tx lookup/intelligence/chainNow.
Expected unique calls ≈ 40 (incl. the new EntryPoint code check) — ~63%
reduction. Transport bounded: `timeout 20s, retryCount 1`.
Dedupe semantics unit-tested (concurrent share, eviction, retry, key
isolation). Live RPC count itself not measured against Atlantic (live
adapter unexercised — disclosed; count is call-graph-derived).

**F-P2 · MEDIUM · improvement — query-bar keystroke RPC storm.**
Editing a valid policy ID fired a full screen reload per keystroke.
Fix: `useDebouncedValue(parsed, 400ms, dataSource)` for screens;
validation errors still instant; data-source switch resets immediately so
no demo/live leakage window. Screen/hook logic, no harness test.

**F-P3 · INFORMATIONAL — bundle.** Route-level lazy loading already in
place; tree-shaking verified (unused trust/reservation/EntryPoint ABIs
absent from index chunk). Index chunk is large because Overview + both
adapters + 5 ABIs + evidence data are eager; lazy-loading the live adapter
or dropping the Inter fallback font (218 kB of dist font files, only
unicode-range subsets download) are possible but change first-paint/
fallback-glyph behaviour — deferred, not done blind. My changes added
+4.7 kB raw / +1.27 kB gzip to index (dedupe/config/format/trust code).
No duplicate dependency versions in lockfile (134 packages).

### Phase 9 — DevSecOps / release reliability

**F-D1 · MEDIUM · missing test coverage.** No component/DOM test harness;
screen logic (F6-1, F6-11, F-P2) is fix-only without regression tests, and
extensionless imports made pure modules unimportable from Node tests.
Mitigated: `.ts` extensions on the touched pure-module import paths
(tsconfig already allows), new `hardening.test.ts` (53 checks), aggregate
`npm test` script (previously absent — `npm test` failed). Full DOM harness
deferred (new dependency decision for owner).

**F-D2 · MEDIUM · design weakness — engines claim false.**
`engines: node>=20` but test scripts run `.ts` directly (needs ≥22.18;
sponsorIntelligence.ts already documented this). Fix: `>=22.18` in
package.json + lockfile root (one line; `npm ls` clean, lock deps verified
identical to package.json).

**F-D3 · LOW · improvement — `.env.example` drift.** Claimed "No deployment
addresses exist yet" (stale vs verified record), missing
`VITE_TRUST_REGISTRY_ADDRESS`, no warning that `VITE_*` values are public
in the bundle. All three fixed (config comments only; no addresses added).

**F-D4 · MEDIUM · potential risk — deployment config drift (read-only, NOT edited).**
`deployments/atlantic-testnet.json` is still a placeholder: `verified:
false`, commit null, registry/paymaster/nft/defender/reservation addresses
null (only EntryPoint + chainId 688689 present), while the app record
states a verified deployment (commit 91998ce). Anyone scripting against
that file gets "unverified/no addresses". Real deployment config was not
modified per instructions — **owner/coordinator decision needed** to
populate or annotate it.

**F-D5 · INFORMATIONAL — dependency vulnerabilities not auditable here.**
`npm audit` is policy-blocked in this environment (403
`policy_denied` on the audit endpoint; not retried). Lockfile is
consistent, no duplicate versions, direct deps current-ish per lock
(react 19.3.1, viem 2.58.10, vite 6.4.6, typescript 5.9.3). Vulnerability
status is **unknown**, not clean — run `npm audit` where permitted.

**F-D6 · LOW · design weakness — no CI.** No `.github/workflows` in the
repo; typecheck/test/build are manual. Adding root CI is outside S3's
allowed edit scope — deferred to coordinator. The new `npm test`
aggregate + typecheck + build are the three commands CI should run.

**F-D7 · INFORMATIONAL — no CSP/security headers** in `index.html`/vite
config. Local-dev read-only dashboard with user-configurable RPC endpoint
makes a strict `connect-src` CSP awkward; deferred with rationale, not
silently absent. Build reproducibility verified: two consecutive builds
produce identical dist tree hash
`673ddc67893f636c7dc4a36a44a60e76e7e5a6b1e31bc64fbf44c7547211f50b`.

## Changes (17 files modified, 2 added; app/ only)

Modified: `.env.example`, `package.json`, `package-lock.json` (engines
line), `src/App.tsx`, `src/adapter.ts` (tri-state doc),
`src/adapters/demoAdapter.ts` (explicit demo settlement fields),
`src/adapters/liveAdapter.ts` (dedupe, transport bounds, verification,
settlement tri-state, status guard), `src/config.ts` (env validation),
`src/format.ts`, `src/hooks.ts` (debounce), `src/screens/Overview.tsx`,
`PolicyOptimizer.tsx`, `Reservations.tsx`, `SecurityCenter.tsx`,
`Settings.tsx` (configIssues banner), `TransactionExplorer.tsx`,
`src/theme.tsx` (RPC override validation), `src/trust.ts` (defenderAbsent).
Added: `src/hardening.test.ts`, `src/policyOptimizer/draft.ts`.
Diff stat (app/): 17 files, +492/−113 plus the 2 new files. No visual
identity change; no new dependencies; no decorative functionality.

## Exact commands and results (after fixes)

- `npm run test:hardening` → **53 passed, 0 failed**
- `npm test` (aggregate) → 19 + 7 + 49 + 84 + 76 + 53 = **288 passed, 0 failed**
- `npm run typecheck` → exit 0
- `npm run build` → exit 0; index 433.78 kB (gzip 117.47), vendor 305.87 kB
  (gzip 98.09), CSS 41.90 kB (gzip 8.92); second build identical hash (above)
- `npm ls --depth=0` → exit 0; lockfile root deps == package.json deps
- `npm audit` → 403 policy_denied (limitation, F-D5)
- Secret scan (non-printing) → 0 hits / 189 files
- Contrast computation → all pairs ≥ 5.08:1
- HEAD unchanged `c5ca41e…`; packaging leftover untouched; nothing committed

## Residual / deferred

1. F-D4 deployment-file drift — owner decision (not edited).
2. F-D5 `npm audit` — run where registry policy permits.
3. F-D6 CI workflow — coordinator scope (root `.github/`).
4. F-D1 DOM/component test harness — owner dependency decision.
5. F-P3 lazy live-adapter chunk / Inter font subset — measured options,
   deferred to avoid blind first-paint/visual changes.
6. Live RPC volume after dedupe is call-graph-derived (~109 → ~40), not
   measured against Atlantic; live adapter remains unexercised vs Atlantic.
7. No visual QA / screenshots / screen-reader session performed (tooling
   unavailable to this subagent) — prior 23-screenshot and WCAG claims
   checked only statically (contrast/aria/media queries).
8. Standing disclosed limitations unchanged: R-23 OPEN, detector/D2 feed
   unwired, streams OFF, no bundler, B3 unverified, MED-1 B-1:1 accepted,
   QuotaEngine advisory-only.
