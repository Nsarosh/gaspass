# GasPass Phase 8.5.84 — Elite-Level Engineering Hardening & Adversarial Audit

Date: 2026-12-11 (Asia/Dhaka)  
Baseline: `c5ca41e767ce5220f470d1e3f1ebe9ad6b2ed24b` on `phase-8577-nemotron-audit`  
Scope: supplied 12-phase brief; findings, fixes, tests, and this report are agent-originated.  
Safety: no submission, deployment, spending, wallet use, remote push, publish, merge, or Simular Box action. The uncommitted packaging leftover present at baseline was preserved byte-for-byte and was not staged or committed.

## 1. Executive summary

GasPass was already heavily audited before this phase. This pass therefore concentrated on residual weakness rather than repeating the UI overhaul or prior contract reviews. It found and fixed material defects in all three engineering layers:

- **Contracts/accounting/paymaster:** a policy-loosening governance bypass, cross-user stream-quota confusion, allowlist gas-griefing expansion, and QuotaEngine zero-input griefing.
- **SDK/API:** malformed bundler receipts could be reported as success; ambiguous submissions could free reservations while an operation might still settle; bundler requests could hang forever; estimates, polling, configuration, concurrency, credential-bearing URLs, and numerous malformed inputs were insufficiently validated.
- **Frontend/data/DevSecOps:** environment configuration was trusted blindly; unknown values could render as zero or settled/succeeded; formatters corrupted dust/sign; malformed local drafts could crash a screen; duplicate live reads created avoidable RPC volume; Node engine metadata was false.

Finding count: **42 classified findings** — 0 CRITICAL, 5 HIGH, 20 MEDIUM, 13 LOW, 4 INFORMATIONAL. **34 were fixed**, one was mitigated with its full harness deferred, and seven remain deferred/informational with explicit reasons. Every fixed confirmed defect was reproduced by a probe or failing test before the fix, except screen-only logic where no DOM harness exists; those exceptions are identified in the S3 report.

Coordinator-verified final gates:

- Foundry: **1,469 passed / 56 failed / 2 skipped (1,527 total, 104 suites)**. The 56 are the known baseline failures; the count did not increase. Exit code 1 because of those failures — not hidden.
- SDK: **185/185 tests (14 files)**; typecheck, examples typecheck, and build exit 0.
- App: **288/288 checks**; typecheck and production build exit 0.
- Detector: **377/377**; monitor: **38/38**; detector adversarial: **80/85**, with five known expected-fail findings still failing.
- Contract sizes reproduce paymaster **23,520 B / 1,056 B EIP-170 margin**; library is now **22,793 B / 1,783 B margin**; QuotaEngine **23,856 B / 720 B margin**.
- Realistic QuotaEngine `check()` re-measured **57,109 gas**, leaving **2,891 gas** under the 60,000 stipend.

This is demonstrably stronger, not production-certified. R-23, live-feed absence, streams OFF, no public bundler, deployment-record drift in the worktree, absent CI, unavailable dependency-audit endpoint, no DOM/screen-reader session, and the known 56 Foundry baseline failures remain explicit limitations.

## 2. Architecture assessment

The full map is in [`docs/phase-8.5.84/ARCHITECTURE_MAP.md`](../../docs/phase-8.5.84/ARCHITECTURE_MAP.md). Sergeant reports are in the same directory.

### On-chain

`GasPassRegistry` owns policy/sponsor state and settled-spend ledgers. `GasPassPaymaster` plus the linked `GasPassPaymasterLib` implement ERC-4337 v0.7 validation/postOp. `SelfDefendingController` supplies defender/quota checks; `SponsorshipReservation` owns reservation commitments; `GasStreamController` owns stream accrual/settlement; `QuotaEngine` and `ScopedAuthorization` add hierarchical quotas and EIP-712 grants; `GasPassNFT` and `TrustRegistry` provide entitlement/trust records.

The critical path is configuration → optional reservation/quota → paymaster validation → UserOp execution → postOp → registry settlement → optional quota/stream accounting. The audit treated validation failure, execution failure, postOp failure, expiry, duplicates, concurrency, miswiring, and malformed external responses as accounting events, not merely error paths.

### SDK

The TypeScript/viem SDK exposes client execution, activation/templates, reservation/stream helpers, inspection/status reads, bundler JSON-RPC, typed errors, and config/validation. Its largest residual trust boundary was the **untrusted bundler response** and ambiguous transport outcomes. Those are now strictly validated and represented honestly. No automatic retry was added for non-idempotent submission.

### Frontend

All screens consume a `GasPassAdapter`; demo and live adapters are separate. The overhaul's four trust axes and explicit HEALTHY/DEGRADED/CRITICAL/UNKNOWN/NOT CONNECTED model remain intact. This phase hardened the data beneath that presentation: config parsing, provenance, settlement tri-state, formatting, draft validation, RPC dedupe, and proof-evidence currency.

### Detector/monitor and operations

Python detector/monitor code and tests exist, but no D2/detector live feed is wired into the dashboard. Historical snapshot evidence must not be described as live monitoring. There is no root package, no `.github` CI workflow, and no git remote in this worktree. App and SDK have separate lockfiles; Foundry has `foundry.lock`.

## 3. Confirmed vulnerabilities and classified findings

### Contracts, accounting, paymaster — S1

| ID | Severity | Type | Finding | Disposition |
|---|---|---|---|---|
| S1-8584-1 | MEDIUM | Confirmed vulnerability | Zeroing explicit component gas caps widened effective caps to `maxGasPerTx` but `isLoosening` called it tightening, bypassing the PAUSED-before-loosening gate. | **Fixed:** compare effective caps; regression tests. |
| S1-8584-2 | MEDIUM | Confirmed vulnerability | Stream wiring checked policy but not stream user; another user's accrued stream quota could validate and be debited. | **Fixed:** decode/check policyId and user; new `StreamUserMismatch`; enum append only. |
| S1-8584-3 | LOW | Design weakness / gas griefing | Duplicate allowlist entries could expand validation loops on an ACTIVE policy as “tightening.” | **Fixed:** allowlist length growth is loosening. |
| S1-8584-4 | LOW | Missing input validation | QuotaEngine accepted zero amount/user reservations and zero reserver/consumer addresses. | **Fixed:** typed zero checks. |
| S1-8584-5 | MEDIUM | Potential risk | Defender quota/rate checks accept a foreign policyId; write path is bound, read path is not. | **Deferred:** deployment verification catches miswiring; safe fix needs shared-defender harness migration. |
| S1-8584-6 | INFORMATIONAL | Improvement opportunity | Cross-product target/selector allowlist and scoped-grant target/selector are not paired/rechecked per operation. | **Documented:** protocol/owner decision required; operators must not allowlist generic execute/forward selectors. |

No CRITICAL or HIGH contract vulnerability was confirmed in this pass. That is not a proof of absence: Slither/solhint were unavailable, and the 56 baseline Foundry failures remain.

### SDK/API and adversarial behavior — S2

| ID | Severity | Type | Finding | Disposition |
|---|---|---|---|---|
| S2-01 | HIGH | Confirmed vulnerability | Malformed bundler receipt, including string `"false"`, wrong hash, negative cost, or garbage status, could return as genuine success. | **Fixed:** strict receipt validation and hash match. |
| S2-02 | HIGH | Confirmed vulnerability | Ambiguous send timeout/reset/hash mismatch was treated as definite rejection and freed the reservation. | **Fixed:** `ambiguousSubmission`; reservation retained; caller told to check receipt. |
| S2-03 | HIGH | Confirmed vulnerability | Bundler fetch had no timeout; execution could hang indefinitely. | **Fixed:** 30s default, configurable. |
| S2-04 | MEDIUM | Confirmed vulnerability | Estimate/envelope/result fields were unchecked; 429 body discarded. | **Fixed:** strict envelope/quantity/result validation; retryable metadata, no auto-retry. |
| S2-05 | MEDIUM | Confirmed vulnerability | NaN polling values caused infinite busy-polling. | **Fixed:** safe-integer positive validation and chunked sleep. |
| S2-06 | MEDIUM | Design weakness | Concurrent `execute()` calls on one instance raced the EntryPoint nonce. | **Fixed:** per-instance queue. Cross-instance race remains. |
| S2-07 | MEDIUM | Design weakness | `requestSponsorship` could evaluate one call and submit another. | **Fixed:** target/selector derived from and bound to actual call. |
| S2-08 | MEDIUM | Confirmed vulnerability | Zero addresses, odd hex, overflow values, type-confused options, and mutable config/templates were accepted or silently ignored. | **Fixed:** boundary validation and freezing. |
| S2-09 | MEDIUM | Confirmed vulnerability | Credential-bearing bundler/RPC URLs could leak into error messages/logs. | **Fixed:** URL redaction. |
| S2-10 | LOW | Confirmed vulnerability | Error decoder could throw or misclassify hex substrings/prototype keys. | **Fixed.** |
| S2-11 | LOW | Confirmed vulnerability | Reservation sweep/parse/read-back/lock edges could abort, leak raw errors, or return false values. | **Fixed.** |
| S2-12 | LOW | Confirmed vulnerability | Selector/gas-price/shape/entitlement read failures could produce misleading eligibility or zero values. | **Fixed; token read failure surfaced.** |
| S2-13 | LOW | Design weakness | EntryPoint sanity ran after reservation; one transient poll error aborted waiting. | **Fixed:** sanity earlier; poll until deadline, then UNKNOWN timeout. |
| S2-14 | LOW | Design weakness | Mandatory-reservation opt-out guard failed open on malformed policy reads. | **Fixed:** fail closed. |

Additional pack/decode/worst-case/fee/activation/registration strictness was added under the same findings. A 200-case seeded mutation property test covers malformed receipt/estimate payloads.

### Frontend, performance, DevSecOps — S3

| ID | Severity | Type | Finding | Disposition |
|---|---|---|---|---|
| F6-1 | MEDIUM | Confirmed data-integrity vulnerability | Live unavailable rejection history rendered as zero rejected/critical. | **Fixed:** unavailable renders `—`; screen-only, no DOM regression test. |
| F6-2 | MEDIUM | Confirmed vulnerability | Wei formatters hid dust and negative residue as zero or corrupted sign/rounding. | **Fixed and tested.** |
| F6-3 | MEDIUM | Confirmed vulnerability | Huge timestamps threw; countdown lost precision. | **Fixed and tested.** |
| F6-4 | HIGH | Confirmed vulnerability | Env addresses/chain/RPC were blindly trusted; malformed chain ID could crash rendering; zero address counted configured. | **Fixed:** validated fail-closed parsers and named config issues. |
| F6-5 | MEDIUM | Confirmed vulnerability | Unknown settlement could display as `opSucceeded`, settled, or false-negative. | **Fixed:** tri-state settlement and explicit Unknown lifecycle stage. |
| F6-6 | MEDIUM | Potential risk | Pending log fell back to latest block and could scan/stamp the wrong block. | **Fixed:** fail closed pending. |
| F6-7 | MEDIUM | Design weakness | Session verification accepted any code at four addresses and ignored EntryPoint/duplicates. | **Improved:** EntryPoint and distinct-address checks; identity binding still limited. |
| F6-8 | LOW | Potential risk | Unknown policy status became undefined. | **Fixed:** typed read failure. |
| F6-9 | MEDIUM | Confirmed vulnerability | Malformed localStorage optimizer draft could crash; demo/live origin was invisible. | **Fixed:** validated draft module and source label. |
| F6-10 | LOW | Design weakness | Known-absent defender remained pending/UNKNOWN forever. | **Fixed:** DEGRADED with reason; HEALTHY still requires known-good inputs. |
| F6-11 | LOW | Confirmed bug | Allocation percentage could render Infinity. | **Fixed:** unavailable percentage renders `—`; screen-only. |
| F6-12 | LOW | Improvement opportunity | BigInt sorting through `Number` broke beyond 2^53 wei. | **Fixed:** exact comparators. |
| F-P1 | HIGH | Improvement opportunity, demonstrated | Overview live load used about 109 RPC calls for about 39 unique reads. | **Fixed:** in-flight dedupe and bounded transport; call-graph estimate about 40 calls, not live-measured. |
| F-P2 | MEDIUM | Improvement opportunity | Query-bar keystrokes could trigger repeated full reloads. | **Fixed:** 400ms debounce; source switch immediate. |
| F-P3 | INFORMATIONAL | Improvement opportunity | Eager index chunk remains large; lazy live adapter/font subset could reduce it. | **Deferred:** avoid blind first-paint/visual changes. |
| F-D1 | MEDIUM | Missing test coverage | No DOM/component harness; some screen logic cannot regression-test. | **Mitigated:** 53 pure-module checks and aggregate `npm test`; harness deferred. |
| F-D2 | MEDIUM | Design weakness | `engines >=20` was false; tests require Node ≥22.18. | **Fixed** in package and lockfile. |
| F-D3 | LOW | Improvement opportunity | `.env.example` was stale and omitted public-bundle warning/trust variable. | **Fixed.** |
| F-D4 | MEDIUM | Potential risk | Worktree `deployments/atlantic-testnet.json` remains placeholder (`verified:false`, null addresses) despite historical verified record. | **Deferred:** real deployment config not modified without owner decision. |
| F-D5 | INFORMATIONAL | Missing verification | `npm audit` endpoint returned policy-denied 403. | **Unknown, not clean.** Run where permitted. |
| F-D6 | LOW | Design weakness | No CI workflow. | **Deferred:** root workflow and baseline-failure policy need owner/coordinator decision. |
| F-D7 | INFORMATIONAL | Design weakness | No CSP/security headers. | **Deferred:** configurable RPC makes strict CSP a deployment decision. |

## 4. Accounting integrity assessment

The core ledgers were re-audited for double-spend, double-settlement, expiry reuse, failed-operation corruption, reserved/spent consistency, policy/user/stream limits, fee ceiling, concurrency, and rounding. Existing settled marks, single-use reservation IDs, monotonic spend ledgers, stipended external calls, custody-derived withdrawals, and stream/base split conservation were verified in code and tests.

Two accounting-relevant defects were confirmed and fixed: effective component-cap loosening and cross-user stream quota. QuotaEngine zero reservations can no longer burn IDs or concurrency slots.

Residual accounting risks remain:

- Defender read checks can accept a foreign policyId under miswiring (S1-8584-5).
- Best-effort postOp reporting can leave registry quota/budget unrecorded if `recordSpend` fails, while funding/defender ledgers move. The loud event and monitor reconciliation are part of the design; this is not silent, but it is an operational dependency.
- Unreserved validation/inclusion races remain bounded by `(N−1) × maxSpendPerTx`; mandatory-reservation policies close that class.
- MED-1 remains the owner-accepted B-1:1 bound: a compromised sponsor is bounded to its own policy deposit, not eliminated as a risk.
- QuotaEngine fully-configured maximal configuration remains advisory-only by owner decision; realistic check fits with 2,891 gas margin, fully-configured check/consume still exceed stipends.
- D-9 stranded residual remains 0.0406286 ether per unit.

## 5. Paymaster reliability assessment

Validation and postOp were checked for EntryPoint-only access, pause/defender halt, policy binding/activity, authorization, entitlement, allowlists, component and total gas bounds, fee/funding checks, quota/daily/budget/rate checks, mandatory reservation, stream wiring, malformed paymaster data, settled-mark idempotency, and event/reporting behavior.

The stream-user fix closes a real cross-user accounting path. Paymaster runtime size is unchanged at 23,520 B. No protocol version or ERC-4337 interface was changed; the only new contract error/status is append-only in library behavior.

R-23 remains OPEN. Streams are OFF in the live posture, the rig controller pin is rehearsal-only, and live stream settlement/PostOpRevertReason decoding remain unproven live. A local audit cannot close those without production pinning, deployment approval, and live proof.

## 6. SDK/API assessment

The SDK is materially safer at its untrusted boundaries. Bundler receipts/estimates/envelopes are strict; ambiguous submission is distinguished from definite rejection; requests time out; polling cannot NaN-spin; same-instance execution is serialized; evaluation is bound to the submitted call; config/templates are validated and frozen; URLs are redacted; errors are typed and decoder-safe.

Compatibility is mostly additive: `bundlerRequestTimeoutMs`, `BundlerClientOptions`, `ambiguousSubmission`, `Entitlement.tokenReadFailed`, and a default timeout export. Tightening affects previously broken or misleading inputs and is enumerated in the S2 report.

Residual SDK risks: cross-instance/process nonce races, contract-identity probing beyond code existence, caller-configured RPC transport timeout/retry/rate limits, plain RPC errors wrapped under a bundler-oriented name, documented unconfigured-reservation semantics, no calldata-size cap, and RPC-dependent log range limits. No auto-retry was added for non-idempotent operations.

## 7. Frontend integrity assessment

The trust presentation from Phase 8.5.83 remains, and this phase fixed data-integrity defects underneath it. Unknown no longer becomes zero in the identified Overview/settlement/formatter paths; historical evidence remains separate from RPC health; demo drafts are labelled; config failures fail closed and are named; proof evidence now reports the Phase 8.5.84 battery and realistic check gas.

Limitations: three screen-logic fixes lack DOM regression tests; no browser visual QA or screen-reader session was performed in this phase; live adapter was not exercised against Atlantic; session verification is still code-presence plus distinctness/EntryPoint checks, not cryptographic identity binding to the historical deployment.

## 8. Performance findings

Overview live-read duplication was measured by static call graph at roughly 109 calls for 39 unique reads. In-flight dedupe evicts on settle, so it does not introduce TTL staleness. Expected volume is about 40 calls, a call-graph-derived reduction of roughly 63%; it was not measured against Atlantic and is not claimed as a live measurement. Transport is bounded to 20s with one retry. Query edits are debounced without creating a demo/live leakage window.

Final app build: index 433.78 kB (gzip 117.45 kB), vendor 305.87 kB (gzip 98.09 kB), CSS 41.90 kB (gzip 8.92 kB). S3 verified two consecutive builds produced an identical dist tree hash before coordinator proof-evidence integration; coordinator then rebuilt successfully after that integration. Lazy live-adapter/font changes remain deferred measured options.

## 9. DevSecOps findings

Non-printing secret scan: **0 hits across 189 tracked app/sdk/detector/scripts files** in S3's scan. Coordinator also scanned added lines in contracts/sdk/app diffs for common secret patterns: 0 matches. No secret values were printed.

Fixed: false Node engine claim, missing aggregate app test command, stale `.env.example`, public `VITE_*` warning. Lockfiles are internally consistent; no duplicate app dependency versions were found.

Not resolved: dependency vulnerability status is unknown because `npm audit` was policy-blocked; no CI; no CSP/security headers; worktree deployment JSON placeholder drift; no git remote. Real deployment configuration was not modified.

## 10. Test coverage and exact quality gates

Coordinator independently re-ran the integrated tree:

| Gate | Exact result | Exit / note |
|---|---|---|
| Foundry full suite | 1,469 passed / 56 failed / 2 skipped; 1,527 total; 104 suites | Exit 1 due to 56 known baseline failures |
| New S1 regression file | 26 passed / 0 failed / 0 skipped (5 new + 21 inherited) | Sergeant-run; included in coordinator full suite |
| SDK tests | 185 passed / 0 failed; 14 files | Exit 0 |
| SDK typecheck | Pass | Exit 0 |
| SDK examples typecheck | Pass | Exit 0; examples not executed live |
| SDK build | Pass | Exit 0 |
| App tests | 288 passed / 0 failed (19+7+49+84+76+53) | Exit 0 |
| App typecheck | Pass | Exit 0 |
| App production build | Pass; 507 modules | Exit 0 |
| Detector tests | 377 passed | Exit 0 |
| Monitor tests | 38 passed | Exit 0 |
| Detector adversarial | 80 passed / 5 failed; 85 total | Exit 1; five known expected-fail findings |
| Forge build sizes | Pass | Exit 0 |
| Diff whitespace check | Pass for contracts/sdk/app/new contract test | Exit 0 |
| Secret-pattern scan | 0 hits in S3 scan; 0 added-line pattern matches in coordinator scan | Non-printing |
| Responsive/accessibility | Static contrast/ARIA/media checks; all computed text pairs ≥5.08:1 | No browser visual QA or screen-reader session this phase |
| Dependency audit | Not completed | `npm audit` policy-denied 403; status unknown |
| Fuzz/property | Existing Foundry invariant/fuzz suites in full run; SDK 200-case seeded mutation property test; detector fuzz tests in detector suite | No separate new Foundry fuzz campaign beyond suites/regressions |

The 56 Foundry failures were not mechanically diffed against an in-tree baseline log because none was supplied. The count is unchanged from baseline, total increased exactly by the new file's 26 reported tests, and no new test appears among failures. That is strong delta evidence, but it is not represented as a byte-identical failing-set proof.

## 11. Changes implemented and why

### Commit `c8b9704` — contracts/accounting/paymaster

- `SponsorshipPolicy.sol`: effective component-cap comparison and allowlist-growth loosening, preventing governance bypass and validation-loop griefing.
- `GasPassPaymasterLib.sol`: stream policy+user wiring validation, preventing cross-user stream quota use.
- `QuotaEngine.sol`: zero amount/user/address rejection, preventing reservation griefing and invalid pointers.
- `tests/regression/S1Phase8584.t.sol`: five new regression tests plus inherited suite.

### Commit `cd00f80` — SDK/API/adversarial

- Strict bundler envelope/receipt/estimate validation and timeout.
- Ambiguous-submission semantics that preserve reservations.
- Polling, concurrency, request-binding, config/input, URL-redaction, decoder, reservation, inspection/status, activation, pack/decode, and fee hardening.
- 29 new adversarial/property tests; no new dependency.

### Commit `a44ea66` — frontend/performance/DevSecOps

- Fail-closed env/config parsing and named config issues.
- Unknown/settlement/formatter/draft/trust-state integrity fixes.
- In-flight RPC dedupe, bounded transport, query debounce.
- Aggregate app test command, correct Node engine, `.env.example` correction.
- 53 hardening checks; proof evidence updated to Phase 8.5.84 counts and gas.

### Report commit

This report plus architecture map and the three sergeant reports under `docs/phase-8.5.84/`. Packaging leftover remains uncommitted and untouched.

## 12. Evidence and verification separation

### Locally tested in this phase

Contract regressions and full Foundry suite; SDK unit/adversarial/property tests; app unit/data/hardening checks; detector/monitor/adversarial Python suites; typechecks and production builds; contract sizes; static accessibility/contrast checks; non-printing secret scans; build reproducibility check by S3 before final proof-evidence integration.

### Historical testnet evidence preserved, not re-run as a new deployment

Pharos Atlantic chain ID 688689; historical deployment commit `91998ce`; VerifyDeployment 24/0/0; live proof op2/op3 with I1 wei-exact identities. These remain historical evidence. They do not prove current RPC connectivity, current balances, a live detector feed, streams enabled, or a public bundler.

### Unverified or unavailable

Live adapter against Atlantic in this phase; live RPC volume after dedupe; dependency vulnerability status; browser visual QA and screen-reader session; static-analysis tools Slither/solhint; competition link/deadline/route; production controller pin and R-23 closure; timelock deployment; public bundler availability.

Transparency note: during S2's pre-fix probing, one malformed-selector `evaluateSponsorship` probe reached the public Atlantic RPC with a read-only `eth_call` because validation was absent. No write, spending, wallet use, or credential use occurred. The validation defect is fixed.

## 13. Remaining risks and deferred issues

1. **R-23 OPEN** — requires production pin, deployment approval, live stream proof, and stipend-burn disposition.
2. **Defender foreign-policy read checks** — fix with harness migration.
3. **Cross-product allowlist / scoped-grant scope** — owner/protocol decision; avoid generic execute selectors.
4. **Best-effort postOp reporting dependency** — monitor must reconcile loud failure events.
5. **QuotaEngine fully-configured advisory-only** and **MED-1 B-1:1** — owner-accepted limitations, not eliminated risks.
6. **Detector/D2 live feed unwired; streams OFF; no public bundler.**
7. **Deployment-record drift** in worktree JSON — owner decision to populate/annotate; do not silently treat placeholder as verified.
8. **No CI, dependency audit unknown, no CSP decision.**
9. **No DOM test harness, browser QA, or screen-reader session** in this phase.
10. **Cross-instance SDK nonce race and contract-identity probing** remain design work.
11. **56 Foundry baseline failures and 5 detector adversarial expected-fail findings** remain visible and must not be described as a green full suite.
12. **D-9 stranded residual, timelock undeployed, rig pin rehearsal-only, no git remote, B3 route unverified, key rotation still user action.**

## 14. Reproducibility instructions

From `~/workspace/8577-nemotron-audit/worktree` at the report commit:

```bash
export PATH="$HOME/.foundry/bin:$PATH"
RAYON_NUM_THREADS=1 forge test
forge build --sizes

cd sdk
npm test
npm run typecheck
npm run typecheck:examples
npm run build

cd ../app
npm test
npm run typecheck
npm run build

cd ..
python3 -m unittest discover -s detector/tests
python3 -m unittest discover -s detector/monitor/tests
python3 -m unittest discover -s detector/tests_adversarial
```

Expected: Foundry exits 1 with 1,469/56/2; detector adversarial exits 1 with 80/85; SDK/app/detector/monitor gates exit 0 as listed above. Do not run deployment scripts or broadcasts as part of reproduction.

## 15. Git references

- Baseline: `c5ca41e` — Phase 8.5.83 UI/UX and trust architecture overhaul.
- S1: `c8b9704` — contract/accounting/paymaster hardening.
- S2: `cd00f80` — SDK/API adversarial hardening.
- S3: `a44ea66` — frontend integrity/performance/DevSecOps hardening.
- Report: the commit containing this file and `docs/phase-8.5.84/`.
- Historical deployment commit: `91998ce` (main repo; not modified).

## Final assessment

Phase 8.5.84 materially strengthened GasPass where prior passes had left residual defects, especially untrusted bundler behavior, ambiguous submission accounting, cross-user stream quota, policy-loosening governance, frontend config trust, and unknown-value presentation. It did not make GasPass production-certified, close R-23, create a live feed/bundler, or verify the submission route. The honest next engineering priorities are the defender harness migration, deployment-record reconciliation, CI/dependency-audit enablement, DOM/accessibility verification, and—only with explicit owner authorization—production pinning/live stream proof for R-23.
