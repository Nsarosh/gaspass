# S2 — SDK/API Hardening & Adversarial Audit (Phase 8.5.84, Phases 5 & 7)

Sergeant 2. Scope: `sdk/**` only (source, one new test file, `sdk/package.json`
exports order) plus this report. No contract/app/detector/root edits. No commit.
Baseline verified before edits: worktree HEAD
`c5ca41e767ce5220f470d1e3f1ebe9ad6b2ed24b`, branch `phase-8577-nemotron-audit`;
packaging leftover exactly as specified and re-verified untouched after edits
(modified `EVIDENCE_PACK_INDEX.md`, `SUBMISSION_README.md`; untracked
`FINAL_SUBMISSION_SUMMARY.md`, two `app/docs/screenshots/final-*.png`,
`submission-bundle/`). Prior claims independently verified: SDK suite was
156/156 before my changes; typecheck/examples/build exit 0 after (see §5).
Owner decisions preserved (MED-1 B-1:1 accepted; QuotaEngine advisory-only
limitation; R-23 OPEN; detector/D2 unwired; streams OFF; no bundler; B3
unverified; Atlantic 688689 / `91998ce` / VerifyDeployment 24/0/0 / live proof
I1 untouched and un-re-litigated). No live Atlantic writes, no credentials, no
spending. Transparency note: one pre-fix probe of `evaluateSponsorship` with a
non-hex selector reached the public Atlantic RPC with a read-only `eth_call`
(because validation was absent — that is finding S2-12); no other live calls.

## 1. API architecture map

| Module | Public surface | Trust boundary |
|---|---|---|
| `src/client.ts` | `GasPass.init/activate/execute/buildUserOp/checkpointStream/getReservationClient` | Caller config + wallet; orchestrates checkpoint → reserve → sign → submit |
| `src/config.ts` | `resolveConfig`, Atlantic defaults, gas floors | All caller-supplied addresses/URLs/limits |
| `src/validation.ts` | address/bytes32/hex/bigint/URL/expiry/execute-call validators | Every public input |
| `src/userOp.ts` | build/sign/pack/encode/decode, `executeSponsoredCall`, cap check | RPC nonce/fees/block, bundler estimates, signer output |
| `src/bundler.ts` | `BundlerClient` JSON-RPC (supportedEntryPoints/estimate/send/receipt/wait) | **Untrusted bundler responses** |
| `src/reservation.ts` | reserve/markValidated/release/releaseExpired/markFailed/sweep + reads | RPC reads, concurrent callers |
| `src/stream.ts` | `checkpointLinkedStream` | Paymaster wiring reads |
| `src/inspection.ts` + `src/status.ts` + `src/types.ts` | `GasPassInspector` reads, advisory `evaluateSponsorship`, `waitForUserOperation`, `getSpendSettlement` | RPC reads/logs, polling params |
| `src/activation.ts` | templates, `activateSponsorshipOnce`, registration, discovery, `requestSponsorship` | Sponsor wallet txs, JSON records, evaluation↔submission binding |
| `src/errors.ts` | Typed errors + `decodeSponsorshipError` | Arbitrary failure values from viem/bundler/RPC |
| `src/index.ts` | Re-exports | — |

Tx lifecycle (execute): opt-out guard → stream checkpoint → bundler
EntryPoint sanity (moved earlier, S2-13) → build unsigned (nonce/fees/chain
time, estimate, policy caps) → reserve worst-case → sign → submit → markValidated
→ poll receipt. No auto-retry anywhere for non-idempotent operations (kept
deliberately); duplicate/replay protection is nonce + reservation-hash
uniqueness on-chain, now plus per-instance execute serialization (S2-06).

## 2. Findings (all confirmed by probe/test before fixing, unless marked design)

### S2-01 — HIGH — confirmed vulnerability — malformed bundler receipt reported as success
`bundler.ts:getUserOperationReceipt`. Root cause: every field cast unchecked.
Prerequisite: buggy/malicious/compromised self-hosted bundler (or MITM on an
http:// bundler URL). Impact: `success:"false"` (truthy string), a receipt for
a *different* userOpHash, negative `actualGasCost`, `status:"garbage"` →
`'reverted'`, malformed sender/entryPoint were all returned as a genuine
included receipt; `execute()` could report success for a reverted/foreign op.
Evidence: probe returned the malformed object verbatim. Fix: strict validation
(boolean success, hash must match request, hex quantities ≥0, addresses,
status exactly `0x0`/`0x1`, logs array, inner receipt shape); typed
`BundlerError` otherwise. Regression tests + 200-case seeded mutation property
test.

### S2-02 — HIGH — confirmed vulnerability — ambiguous submission treated as definite rejection
`userOp.ts:executeSponsoredCall` + `bundler.ts:request`. Root cause: any
`eth_sendUserOperation` failure (transport reset/timeout after the bundler
accepted, or a mismatched returned hash) ran `markFailed`, freeing reserved
quota while the op could still settle; callers were told a plain failure and
could re-submit. Fix: `GasPassError.ambiguousSubmission` flag; transport/
timeout/5xx/malformed-response failures on send are ambiguous, explicit
JSON-RPC rejections are definite; ambiguous ⇒ reservation NOT marked failed,
message says check receipt before re-submitting. Hash-mismatch is ambiguous
too. Tested both branches.

### S2-03 — HIGH — confirmed vulnerability — no bundler request timeout
`bundler.ts:request` used bare `fetch`. A hung bundler hung `execute()`
forever (receipt timeout only covers polling), locking the reservation until
expiry and the caller indefinitely. Fix: `AbortSignal.timeout`, default
30 s, configurable via `BundlerClientOptions.requestTimeoutMs` /
config `bundlerRequestTimeoutMs`; timeout on send is ambiguous (S2-02).

### S2-04 — MEDIUM — confirmed vulnerability — unchecked bundler estimate/envelope/results
`bundler.ts`. `BigInt(v)` accepted `''`→0, decimal strings, >uint128 (later
raw viem padding error); null estimate/envelope crashed with raw `TypeError`;
`supportedEntryPoints` non-array and numeric send result passed through to
crash in callers; JSON-RPC id mismatch ignored; HTTP 429 discarded the RPC
error body (rate-limit info lost). Fix: envelope validation (object, id match,
not result+error), strict hex-quantity parsing with uint128 bounds, zero
call/verification gas rejected, address/bytes32 result validation, HTTP error
bodies decoded, `details.retryable` for 429/5xx (no auto-retry added).

### S2-05 — MEDIUM — confirmed vulnerability — NaN polling spins forever
`inspection.ts` constructor + `status.ts:waitForUserOperation`. `<= 0` checks
let NaN through (the Phase 8.5 bundler-wait fix missed these): probe showed
`waitForUserOperation({timeoutMs:NaN,pollIntervalMs:NaN})` still running
after 400 ms with 1 ms busy-poll against the bundler/RPC. Fix: safe-integer
positive validation everywhere (inspector, status, config, chainId), chunked
sleep so huge intervals cannot overflow `setTimeout` into a busy loop.

### S2-06 — MEDIUM — confirmed design weakness — concurrent execute() nonce race
`client.ts:execute`. Concurrent calls on one instance fetch the same
EntryPoint nonce (first op not yet included): all but one are doomed to AA25
after each paid for a pre-reservation. Fix: per-instance execute queue
(serialized, documented; separate instances/accounts still parallel).
Cross-instance/cross-process same-account races remain (residual §6).

### S2-07 — MEDIUM — confirmed design weakness — requestSponsorship evaluated one call, submitted another
`activation.ts:requestSponsorship` evaluated caller-supplied target/selector
but submitted `args.call` unchecked, so the quota gate could approve call A
and submit call B (paymaster still enforces on-chain; SDK gate was
misleading). Fix: derive/validate target+selector from the actual call via
`assertExecuteCall`; mismatch throws before evaluation/submission.

### S2-08 — MEDIUM — confirmed vulnerability — validation/type-confusion gaps + mutable global state
Probed: zero registry/paymaster/account/target addresses accepted; odd-length
hex (`0x123`) accepted as calldata (encoder pad/throw); `value > uint256`,
gas limits >uint128 accepted until raw viem errors; `gasLimits:"oops"` /
`reservation:"oops"` silently ignored (defaults used); `signUserOp:"oops"`,
`verifyContracts:"oops"`, chainId `2**60` accepted; resolved config and
`POLICY_TEMPLATES` mutable by any caller (re-point a live client / change
future activations). Fix: `assertNonZeroAddress` at config/client/activation
boundaries, even-length hex, uint128/uint256 bounds, object/boolean/function
shape checks, safe-integer chainId, frozen resolved config (+nested) and
frozen templates, duplicate target/selector/user rejection, past-expiry
template rejection.

### S2-09 — MEDIUM — confirmed vulnerability — credential leakage via URL echo
Bundler/RPC URLs routinely carry userinfo/`?apiKey=`; error messages embedded
the full URL (logs). Fix: `redactUrlForDisplay` (scheme/host/port/path only)
in bundler and client verify errors; tested that secrets do not appear.

### S2-10 — LOW — confirmed vulnerability — error decoder broke its never-throws contract
`errors.ts:decodeSponsorshipError`. `JSON.stringify` threw on circular/bigint
failure values; `/AA(\d{2})/` matched inside hex (`0xdeadAA25beef` →
REPLAY_DETECTED); free-text address/hash hex could misdecode as revert data;
`ERROR_MAP[errorName]` prototype-chain lookup (`constructor`) unguarded.
Fix: safe stringify, word-boundary AA match, skip 42/66-char identifiers in
free text, `Object.hasOwn` guards.

### S2-11 — LOW — confirmed vulnerabilities — reservation client edges
`sweepExpired` aborted the whole sweep on one malformed hash (contradicting
its never-throws-per-hash contract); lifecycle methods returned `null` cast
as `Reservation` on read-back inconsistency; write-lock map retained a
growing promise chain; `parseReservation` leaked raw errors and accepted
negative amounts/boolean status; amount >uint256 and unbounded `markFailed`
reason. Fix: per-hash results (+dedupe, 1000 cap), `requireReservation`
read-back, lock cleanup, strict typed parsing, bounds.

### S2-12 — LOW — confirmed vulnerabilities — inspection/status input & shape handling
Non-hex selector `0xZZZZZZZZ` passed `assertHexSelector`; negative `gasPrice`
priced worst-case below zero (near-anything "eligible"); shape helpers threw
plain `Error` and accepted 42-char non-hex addresses/NaN indices; entitlement
token read failures silently became balance/expiry 0. Fix: `isHex` selector,
gasPrice/maxGasLimit validation before RPC, typed `GasPassError` shape
failures with strict address/hex/integer checks, additive
`Entitlement.tokenReadFailed` surfacing (mirrors `streamReadFailed`).

### S2-13 — LOW — confirmed design weakness — ordering & poll fragility
Bundler EntryPoint sanity ran *after* reserving (wasted reservation tx +
markFailed on a wrong bundler); one transient receipt-poll error aborted the
wait with a raw `BundlerError`, inviting duplicate re-submission. Fix: sanity
check before build/reserve; poll errors tolerated until deadline, then
`UserOpTimeoutError` (outcome UNKNOWN) carrying `details.lastPollError`.

### S2-14 — LOW — confirmed design weakness — mandatory-reservation opt-out guard fail-open
`client.ts:assertReservationOptOutAllowed` treated any non-`true`
`requiresReservation` (including malformed/missing) as "not required". Fix:
non-boolean policy read throws `ConfigurationError` (fail-closed), matching
`assertWithinPolicyCaps`.

Also fixed: `packUserOperation` silently dropping `factoryData` without a
factory and accepting malformed fields; `decodePaymasterData` returning
validUntil >uint48; `computeWorstCaseCost` negative inputs; RPC fee answers
with priority>max or >uint128; activation tuple reads (`fundingDerivation`,
`checkFundingGate`, `readPolicy`) cast-trusted; registration records with
zero addresses/future timestamps/non-string description; `sdk/package.json`
exports `types` condition after `default` (TS warning).

## 3. Changes by file
`validation.ts` (non-zero address, even hex, uint bounds, URL redaction) ·
`errors.ts` (ambiguousSubmission, safe decode) · `bundler.ts` (timeout,
envelope/field validation, transient-tolerant wait) · `config.ts` (shape/
zero/bounds validation, frozen config, `bundlerRequestTimeoutMs`) ·
`client.ts` (execute queue, strict opt-out, redaction) · `userOp.ts`
(encode/pack/worst-case/fee validation, sanity ordering, ambiguous handling) ·
`reservation.ts`/`stream.ts` (strict parsing/returns, sweep, lock cleanup) ·
`inspection.ts`/`status.ts`/`types.ts` (polling, selector/gasPrice, typed
shape errors, tokenReadFailed, block-range + settlement-hash checks) ·
`activation.ts` (frozen templates, binding validation, request binding,
registration strictness) · `index.ts` (export `DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS`,
`BundlerClientOptions`) · `package.json` (exports order). Diff stat (sdk/):
14 files, +1164/−241, plus new test file. No new dependencies.

## 4. Tests added
`sdk/test/phase8584-sergeant2.test.ts` — 29 tests: adversarial bundler
receipts/estimates/envelopes, 429 preservation, URL redaction, ambiguous vs
definite submission (incl. markFailed behavior end-to-end through
`executeSponsoredCall` with stubs), transient poll tolerance + timeout
details, decoder robustness, validation/config hardening, NaN polling,
selector/gasPrice, sweep/parse, activation binding/freeze/registration, and
a 200-case seeded mutation property test over receipt/estimate payloads
(never misleading success, never raw errors). All stubbed fetch/clients; no
live network.

## 5. Exact commands & results
- Baseline (before edits): `cd sdk && npm test` → **156 passed (13 files)**.
- New tests: `npx vitest run test/phase8584-sergeant2.test.ts` → **29 passed**.
- Full suite after fixes: `npm test` → **185 passed (14 files), 0 failed**.
- `npm run typecheck` → exit 0. `npm run build` → exit 0.
- `npm run typecheck:examples` → exit 0 (first run caught one type error in
  my new test file; fixed, re-ran green). Examples were typechecked, not
  executed live (they need a bundler/env; no live submission attempted).

## 6. Compatibility notes & residual/deferred
Additive: `bundlerRequestTimeoutMs` config, `BundlerClientOptions`,
`GasPassError.ambiguousSubmission`, `Entitlement.tokenReadFailed`,
`DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS` export. Behavior tightening (previously
broken/misleading inputs now fail typed, justified per finding): zero
deployment/account/target addresses, odd-length hex, >uint128 gas / >uint256
value, malformed option objects, frozen config/templates, per-instance
execute serialization, strict bundler response shapes, sweep cap 1000,
markFailed reason ≤256 chars, maxPolicies ≤10000, registration zero/future
rejection, requestSponsorship target/selector must match the call.

Deferred/residual (not fixed, with rationale):
- **No auto-retry** added anywhere: send/reserve/activate are non-idempotent;
  `details.retryable` (429/5xx) lets callers decide for read paths.
- **RPC transport** timeout/retry/rate-limiting for viem public clients is
  caller-configured; SDK-created clients use viem `http` defaults.
- **Cross-instance/process nonce race** for the same account remains; needs a
  nonce manager or bundler-mempool awareness (design decision for coordinator).
- **Contract identity**: `verifyContracts`/`verifyDeployment` check code
  existence, not that the contract is really GasPass; reservation/stream
  controller code existence is not pre-checked before writes (a wrong EOA
  address fails typed at read-back, after gas). Interface probing deferred.
- `decodeSponsorshipError` still wraps plain `Error`s as `BundlerError`
  (message naming is misleading for RPC reads; changing codes is a compat
  decision). Error `details` may contain bigints (callers must serialize
  accordingly). Unconfigured-reservation reads return null/false/0 and
  defender checks return true when unwired — documented semantics retained.
- `buildUserOp` bypasses reservation/checkpoint by design (contract enforces
  mandatory reservation). No calldata-size cap. Unknown registration fields
  ignored for forward compatibility. `waitForUserOperation` log path still
  misses inclusions before `fromBlock` (documented); `getLogs` range limits
  are RPC-dependent.
