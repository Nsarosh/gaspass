# Changelog — `gaspass-sdk`

## 0.1.36 — 2026-12-16 (published)

- A-Z fix round: agent-grant `typedData` tamper-check (swapped
  same-typed fields, field-type changes, extra types, salted
  domain, extra message keys and non-string fields refuse),
  CLI numeric bounds at parse time (preflight >uint256
  gas/fee/quota/max-gas/age and reserve product refuse; doctor
  >uint64 gas/nonce and >uint256 wei refuse; exact maxima
  accepted), forecast/doctor formatters accept their own
  >uint256 output up to the derived bound. Repo suite
  **1,091/1,091** (58 files), same suite as the repo. Published
  on npm 2026-12-16 (owner-approved), shipping the +61 tests
  since v0.1.35 (1,030); registry latest verified +
  clean-install smoke (import, CLI audit/doctor/preflight).
  Exports 357 unchanged.
- Bug-hunt round 2 fixes: wallet provider errors sanitized (no
  raw message/cause credential leak), bundler hex-quantity
  length bound, SVG icon benign-check bypasses closed, ERC-7677
  handler bounds, `__proto__`/key sanitization, CLI raw flag
  echo removed, agent subset uint256 caps, format tamper
  guards. Repo suite then **1,083/1,083** (57 files) after the
  improvement session (CLI --version/help/typo suggestions,
  fresh-clone bin hint); published v0.1.35 suite remained
  1,030/1,030 (gap was +53 then, superseded by the A-Z fix
  line above). Exports
  357 unchanged.
- A-Z bug-hunt fixes: `sanitizeErrorText` leak paths, nested
  cause/details sanitization, secure-URL path-key refusal,
  reconcile unknown-key fail-closed, simulate value-cap
  `unknown`, bundler 408/429 ambiguous. Repo suite then
  **1,050/1,050** (56 files; +20 repo-only then, superseded by
  the round-2 line above). Exports 357 unchanged.

## 0.1.35 — 2026-12-16 (published)

- Bundler zero-hash rejection; null-never-silently-defaults
  validation across 11 files; `sanitizeErrorText` numbered-mnemonic /
  scheme-relative-localhost / `api.key` leak fixes;
  `classifyBundlerError` total against throwing getters; forecast
  derived-wei uint256 overflow refusal; activation `template: null`
  refusal; `format*` tamper guards completed. Repo suite
  **1,030/1,030** (55 files), same suite as the repo. Published
  on npm 2026-12-16 (owner-approved); registry latest verified +
  clean-install smoke (import, CLI audit/doctor/preflight).
  Exports 357 unchanged.

## 0.1.34 — 2026-12-16 (published)

- Published on npm 2026-12-16 (owner-approved); published suite
  **999/999** (53 files), same suite as the repo. Reconcile
  sighting-agreement fix: inner-call success and EntryPoint
  actualGasCost sightings (receipt fields + UserOperationEvent
  encodings) must all agree; contradictory or duplicate-event
  evidence now fails instead of first-wins reconciling. Existing
  check ids, verdict semantics and evidence fixtures unchanged.
  Exports 357 unchanged. Registry latest verified + clean-install
  smoke (import, CLI audit/doctor/preflight).

## 0.1.33 — 2026-12-16 (published)

- Published on npm 2026-12-16 (owner-approved fix-all round);
  published suite **999/999** (53 files), same suite as the repo,
  closing the +18 gap against v0.1.32 (981). Reconcile
  cross-source/contradiction/identity fail-closed hardening plus
  the morning validation fixes. Exports 357 unchanged. Registry
  latest verified + clean-install smoke (import, CLI
  audit/doctor/preflight).

## 0.1.32 — 2026-12-16 (published)

- Published on npm 2026-12-16 (owner-approved); published suite
  **981/981** (53 files), then the same suite as the repo (repo
  has since grown to 999/999, shipped in v0.1.33 above),
  closing the
  +115 gap against v0.1.31 (866). Exports 357 unchanged. The
  dated entries below record the progression to this release.

- Audit-fix S3 gate/script regressions (2026-12-15): SDK suite
  976 -> **981/981** (53 files, +5 tests in 1 new file);
  exports 357 unchanged.

- Native doctor preview parity (2026-12-15): the `checkPayment`
  preview now cross-checks the contract-returned reserve against
  `gasLimit x maxFeePerGas` and remaining against the sender
  budget; a mismatch blocks even on Decision 0, and absent parity
  fields warn instead of silently passing (overall verdict
  unchanged by warn alone). SDK suite 973 -> **976/976** (52
  files, +3 tests; chain 884 + 27 + 8 + 20 + 22 + 7 + 5 + 3 =
  976); published v0.1.31 (866) unchanged, gap +110 repo-only;
  exports 357 unchanged.

- Sponsor-audit CLI (2026-12-15): `gaspass-sdk audit --sponsor
  <0x-address>` — one-command read-only sponsor-level audit from
  the address alone (chain, code, locked balance, registry cap,
  vault exit, frozen, paused, target-allowlist enabled; reads
  pinned to one block; water-level unknown and unreadable
  `paused()` warn, never silent passes; `--water-level-wei` /
  `--water-level-pros`, `--json`; verdict healthy /
  healthy-with-warnings exit 0, blocked 2, unknown 3, usage 1).
  Repo-only until the next publish: published v0.1.31 does not
  carry `audit`. SDK suite 968 -> **973/973** (52 files, +5
  tests; chain 884 + 27 + 8 + 20 + 22 + 7 + 5 = 973); published
  v0.1.31 (866) unchanged, gap +107 repo-only; exports 357
  unchanged.

- Native doctor supplied water level (2026-12-15, three-branch
  union): optional caller-supplied `waterLevelWei` (reads + fetch
  args, uint256-validated) verifies the lock stays above the
  registry water level — pass only above it, fail by name at or
  below it; absent level keeps the `warn` status and adds a
  structured `warning` field. SDK suite 964 -> **968/968**
  (52 files, +4 tests; chain 884 + 27 + 8 + 20 + 22 + 7 = 968);
  published v0.1.31 (866) unchanged, gap +102 repo-only; exports
  357 unchanged.

- Native doctor water-level warning (2026-12-15): the
  locked-balance check reports `warn` (new check status), never a
  silent `pass`, when the lock covers the reserve — the registry
  interface has no water-level getter, so that level is not
  checked; warn alone leaves the overall verdict unchanged.
  SDK suite 961 -> **964/964** (52 files, +3 tests; chain
  884 + 27 + 8 + 20 + 22 + 3 = 964); published v0.1.31 (866)
  unchanged, gap +98 repo-only; exports 357 unchanged.

- Deep bug-hunt S1 fixes (2026-12-15): false-verified native
  verify (reverted/value add-back), authorize-gate mutation
  bypass, bundler malformed-result handling, secret-redaction
  label leaks, bound/mutation/lifecycle hardening. SDK suite
  939 -> **961/961** (52 files, +22 regression tests in 1 new
  file; chain 884 + 27 + 8 + 20 + 22 = 961); published v0.1.31
  (866) unchanged, gap +95 repo-only; exports 357 unchanged.

- Bug-hunt S1 code/SDK/security fixes (2026-12-15): fail-closed
  verify (no false-verified on malformed/short data), CSP gate
  duplicate/unknown-directive and case bypasses closed, gate
  scripts refuse unknown/typo flags and empty evidence instead of
  passing, prototype-chain / mutation / redaction hardening, ABI
  generators (SDK + app) refuse `--check` instead of rewriting
  generated files. SDK suite 919 -> **939/939** (51 files, +20
  regression tests in 1 new file; chain 884 + 27 + 8 + 20 = 939);
  published v0.1.31 (866) unchanged, gap +73 repo-only; exports
  357 unchanged.

- Packaging + API docs (improve S1, 2026-12-15): `prepack` now builds
  `dist/` and regenerates the preflight bin before packing, so a
  publish without a prior build can no longer ship a tarball whose
  entry point is missing. The `templates/` directory ships in the
  tarball (the shipped guides point at it) and templates import the
  published package name `gaspass-sdk` instead of a repo-only
  relative path, so a copied template compiles for an installed
  consumer; in-repo typecheck/tests resolve the name to `src/`.
  The last 13 undocumented value exports (including
  `GasPassReservationClient`, `BundlerClient` and
  `GasPassInspector`) gained JSDoc summaries; API reference
  regenerated (357 exports, 93 without a summary, all of them
  types). No behaviour change; SDK suite unchanged at 919/919
  (50 files); published v0.1.31 is unchanged.

- A-Z S1 SDK/security fixes: native-doctor live reads are pinned to
  one fetched block number (unreadable block = `unknown`, never a
  mixed-state verdict), malformed/timed-out RPC reads stay `unknown`
  (`timeoutMs`, default 30 s), doctor provenance is shape-validated
  (bare host label only), the doctor CLI never echoes an invalid
  `--rpc-url` value, the paymaster RPC route template enforces its
  body cap while streaming instead of buffering the whole body
  first, colon-no-space labelled secrets (`private key:0x…`,
  `mnemonic:…`, `bearer:…`) are redacted, and inspector/status
  polling timeouts are capped at 2,147,483,647 ms like every other
  timer option. SDK suite 911 -> 919/919 (50 files); published
  v0.1.31 is unchanged.

- Shipped-guide package name + receipt-timeout cap (A-Z S1): eight
  copy-paste imports in the shipped guides (`EXPLAINABILITY.md`,
  `INTEGRATION_GUIDE.md`, `RECONCILE.md`, `SIMULATION.md`) named an
  unpublished scoped package name; they now import from
  `gaspass-sdk`, as do the architecture overview and the entry-point
  header, and the doc-claims gate guards the name. The published
  v0.1.31 tarball still carries the old guide text — the fix reaches
  npm only at the next publish. Receipt waiting is now capped like
  every other timer option: config `userOpReceiptTimeoutMs` /
  `userOpReceiptPollMs` and `waitForUserOperationReceipt`
  `timeoutMs` / `pollMs` above 2,147,483,647 ms throw
  `ConfigurationError` instead of polling toward an effectively
  infinite deadline (breaking only for values over ~24.8 days).
  Assertions added to existing cases (no new cases in that change).

- Native doctor/verify: `diagnoseNativeSponsorship` (pure, nine named
  checks, missing reads unknown), `fetchNativeDoctorReads` (view-only
  live reads), `formatNativeDoctorReport`, `verifyNativeSponsoredTx`
  (pure sender-delta-0 verification; status-0 boundary txs verify),
  `formatNativeSponsoredTxVerification`, and the `gaspass-sdk doctor`
  CLI subcommand (exit 0/2/3/1, `--json`). Guide: `NATIVE_DOCTOR.md`.
  Exports 341 -> 357; SDK suite 884 -> 911/911 (50 files); published
  v0.1.31 is unchanged.

- Preflight CLI: real target/selector allowlist (`--allow-target` /
  `--allow-selector`, recorded-evidence default labelled, never an
  assumed pass), `--tx-data` calldata selector extraction, and a
  hash-sealed proof bundle (`--proof-bundle`; unsigned sha256, not a
  signature). Slim self-contained native example in
  `examples/pharos-gaspass-0x53/` (own 6 Foundry boundary tests,
  outside the root 1,954) with drift-guard tests. SDK suite
  866 -> 884/884 (48 files); published v0.1.31 is unchanged.

## 0.1.31 — 2026-12-14 (published)

- Published on npm 2026-12-14 (owner-approved daily round); registry
  latest verified 0.1.31 + clean-install smoke (164 exports,
  preflight Decision 0 exit 0 / Decision 9 exit 2).

- Bundler transport endpoint/timeout integrity (daily1214 S1):
  `BundlerClient` no longer follows HTTP redirects — a 3xx answer is
  refused typed (`retryable: false`; a redirected
  `eth_sendUserOperation` stays ambiguous) instead of fetch silently
  re-POSTing the signed UserOperation to an endpoint whose
  chain/EntryPoint identity was never verified. Timer-feeding
  timeout options are capped at 2,147,483,647 ms
  (`requestTimeoutMs`, config `bundlerRequestTimeoutMs`,
  `waitForSponsoredCalls` `timeoutMs`/`pollMs`): above 2^31-1 the
  platform timer overflows to 1 ms in Node, inverting the caller's
  intent. Assertions added to existing cases; SDK count stays 866.
- Error taxonomy consistency: `classifyBundlerError` now classifies
  HTTP 429/5xx (raw or `details.status`), honours the SDK's own
  `details.category`/`retryable` verdict, and walks a bounded cause
  chain — an SDK `BundlerError` no longer classifies as
  unknown/non-retryable contradicting its own details. Classification
  gains `retryAfterMs`; `Retry-After` headers are parsed (bounded,
  `parseRetryAfterMs` / `MAX_RETRY_AFTER_MS`, new exports) and carried
  in HTTP error details instead of being discarded.
- `sanitizeErrorText` also redacts Cookie/Set-Cookie values, bare
  JWTs, prefixed secret keys (`sk_live_…`) and labelled private keys;
  bare 32-byte hashes stay visible for diagnostics.
- Topology presets: `scoped-proof-unit` reservation default is now
  `'off'` (new union member), matching the protection matrix cell
  `'no'`; preset/matrix consistency is test-pinned.
- `getEntitlement` no longer fires the legacy scope-blind deprecation
  warning (SDK-internal composition); direct `getAuthorization` /
  `isAuthorized` calls still warn once per method per process.
- Barrel now also exports `MAX_BUNDLER_RESPONSE_BYTES`. +10 tests.

## 0.1.30 — 2026-12-13 (published)

- Published on npm 2026-12-13 (owner-approved); registry latest
  was 0.1.30 until 0.1.31; clean-install smoke (153 exports).
- Bundler receipt fix: `actualGasUsed` may legitimately exceed the
  including bundle transaction's `gasUsed` (preVerificationGas is
  charged but not executed), so that shape is no longer refused —
  exactly the op6 live receipt shape (actualGasUsed 541,843 >
  bundle gasUsed 493,652, 2026-12-13). +6 tests (SDK 814/814;
  previous 0.1.29 suite was 808/808).

## 0.1.29 — 2026-12-12 (published)

- Published on npm 2026-12-12; registry latest was 0.1.29 until 0.1.30.
- `signUnsignedUserOp` now recomputes the userOpHash from the op
  and refuses to sign a mismatched/malformed hash (signer is never
  prompted for a foreign digest).
- Bundler receipt/by-hash parsing refuses zero sender/EntryPoint,
  above-uint256 quantities, actualGasUsed above the including
  transaction's gasUsed, and partial inclusion evidence;
  `executeSponsoredCall` refuses receipts contradicting the
  submitted op (sender/EntryPoint/nonce/cost above worst case).
- HTTP 5xx on `eth_sendUserOperation` is ambiguous even with a
  JSON-RPC error body (reservation must not be marked failed).
- Error text sanitization (`sanitizeErrorText`): credential URLs,
  Authorization/Basic/Bearer values and JSON-shaped secrets are
  redacted from bundler/provider error messages.
- `BundlerClient` validates its URL/options and identity
  expectation; ERC-7677 handler refuses implausible injected
  clocks instead of answering `isFinal` with a doomed anchor;
  `encodePaymasterData` rejects non-bigint validUntil and
  `decodePaymasterData` rejects the zero policyId. +28 tests
  (SDK 808, bughunt-sdkapp-20261212).

## 0.1.28 — 2026-12-12

- Repo prep only: npm latest remains 0.1.27 until the owner
  approves publishing this patch.
- Odd-length hex is now refused for bytes32/selector/initCode/code
  inputs instead of being silently padded/truncated.
- Credential leakage closed: query/fragment credentials in
  paymaster URLs and path-carried RPC keys in error messages are
  redacted.
- Typo guards extended (templates/agent/activate/execute);
  forged agent identity is revalidated; bundler receipt
  contradictions refuse; template allowlist aliasing closed.
  +14 tests (SDK 780/780, S2 integrity hunt).

## 0.1.27 — 2026-12-12

- `GasPass.init()` config now refuses unknown/typo keys at every
  level (top-level, `sponsorshipProvider`, `gasLimits`,
  `reservation`): `verifyContract`, a `chainid` typo,
  `gasLimits.callGaslimit` or `reservation.enable` were previously
  dropped silently and the default used instead. Stale "contracts
  not deployed yet" error copy corrected — no baked-in default is
  the rule.
- `execute()` call objects refuse unknown keys (`{valu: 5n}`
  previously executed with value 0); the EIP-5792 per-call
  capabilities subset is preserved.
- URL validation errors redact credential-bearing URLs instead of
  echoing them into the error message/details. +9 tests
  (SDK 766/766, A-Z audit S2).

## 0.1.26 — 2026-12-12

- Zero policyId is now refused on the activation/registration paths
  too (`activateSponsorshipOnce`, `registerApplication`,
  `parseApplicationRegistration`), before any RPC/inspector consult —
  closing the remaining gap versus config, ERC-7677, reservation,
  stream and `encodePaymasterData` paths. A hand-edited registration
  file can no longer silently rebind an app to the zero policy, and a
  lying RPC claiming `policyExists(zero)` cannot bind activation or
  funding to it.
- `simulatePolicy` now refuses unknown/typo keys in both input and
  snapshot (matching forecast/optimizer/risk/quotaCapGuard): a
  `maxValuePerTxWeii` typo previously read as "no cap" and could
  return `accept` for a call above the intended cap. +9 tests
  (SDK 757/757).

## 0.1.25 — 2026-12-12

- Standalone reservation/stream write chain identity is no longer
  caller-supplied: `GasPassReservationClient` writes and
  `checkpointLinkedStream` verify live `eth_chainId` on both
  clients against the expected chain (Pharos Atlantic 688689 by
  default; other chains opt in explicitly via the new additive
  `expectedChainId` config — a `chain` object alone refuses with a
  migration error), require code at the ledger/paymaster/registry/
  controller addresses, and require coherent unit bindings
  (`reserve()` needs `paymaster.reservation() == ledger` on the
  same registry/stream-controller, re-checked after mining;
  lifecycle cleanup deliberately does not, so unwiring cannot trap
  reservations; checkpoint re-reads link/controller after mining).
  Writes are bound to the verified chain object, never a
  wallet-chosen chain. The main `GasPass` client passes its
  configured chainId through. +42 tests.

## 0.1.24 — 2026-12-12

- Reservation + stream-checkpoint read/write integrity:
  `hasReservation`/`isActive`/`reservedFor`/`reservedForExcluding`
  were cast-trusted (a truthy `"false"` read as active; a
  string/negative `reservedFor` understated committed quota) and
  are now strict boolean/uint256 reads. Reservation records must
  satisfy the contract invariants (no status-None/zero-user/
  zero-amount records, expiry within `MAX_RESERVATION_TTL`,
  `expiresEpoch` consistent, settled/released/shortfall
  reconciling exactly). `reserve()` verifies the mined read-back
  matches the requested policy/user/amount/stream/expiry and is
  still committed; lifecycle calls verify the transition landed
  with immutable fields unchanged; a malformed chain timestamp
  refuses before any transaction. Config/options typo keys and a
  zero policyId refuse. `checkpointLinkedStream` verifies the
  materialised stream reads back as this policy/user's stream
  (wrong-controller same-ID streams refuse), not cancelled, with
  checkpoint accounting inside cap. +57 tests.

## 0.1.23 — 2026-12-12

- Decision-input integrity for the pure sponsor-decision trio
  (`forecastSponsorshipRunway`, `optimizeSponsorshipPolicy`,
  `assessSponsorRisk`): a typo'd optional key (`reservdWei`,
  `spentWei`, a current-limit or attempts key, a sample/provenance
  key) was silently dropped, so runway, recommendations and risk
  rested on figures the caller never stated and flattered the
  sponsor — unknown keys now refuse (shared
  `assertNoUnknownKeys`). Evidence wei/count amounts must fit
  uint256 (`assertUint256Amount`). A forecast balance above the
  stated `initialBudgetWei` (top-up or mismatched reads) leaves
  utilization/alerts unknown instead of clamping to 0% healthy;
  spent-above-finite-budget is disclosed in optimizer notes;
  contradictory sponsor-risk evidence (live+paused,
  unconfigured-but-tripped defender) stays critical and is
  disclosed, never asserted as unqualified fact. The
  `formatRunwayForecast` / `formatPolicyOptimization` /
  `formatSponsorRiskAssessment` renderers refuse tampered objects
  (negative runway, >100% utilization, flipped
  `appliesAutomatically`, invented levels). +13 tests
  (SDK 636 -> 649, 37 files).

## 0.1.22 — 2026-12-12

- Inspection read integrity + paused-stream quota fix:
  `GasPassInspector.getQuota` counted a paused stream's
  checkpointed `accruedQuota` as spendable combined quota, while
  paymaster validation (R-23 D1) admits base-only for a paused
  stream — paused/cancelled now contribute 0, mirroring on-chain
  `_availableQuota`, and `getStreamWiringStatus` reports `paused`
  as its own state instead of `ok`. Scalar reads are shape-checked
  (exact booleans, uint256 amounts, bytes32 ids — truthy strings
  and negative figures refuse), policy/stream structs must satisfy
  the contracts' creation invariants (non-zero sponsor/paymaster,
  component caps within `maxGasPerTx`, bounded duplicate-free
  allowlists, stream cap/rate/window/pausedAt coherence), identity
  reads must match the request (policyId, linked-stream
  policy/user, paymaster registry/EntryPoint/defender/controller
  wiring, entitlement token, adapter `paymasterData`), and
  contradictory read pairs (active-but-expired/paused,
  cancelled-but-funded, live-but-paused/zero-deposit,
  halted-but-neither-paused-nor-tripped, eligible-below-requested
  gas) refuse as unknown. Inspector config unknown keys and zero
  addresses refuse. +20 tests (SDK 616 -> 636).

## 0.1.21 — 2026-12-12

- Activation read integrity: `activateSponsorshipOnce` no longer
  cast-trusts the reads that drive its decisions. Truthy
  non-boolean `policyExists`/`allowedPolicies`/`isAuthorized`/
  `isPolicyActive`, a garbage `defender()` address, string/
  negative/above-uint256 fee-ceiling/deposit/balance/defender
  reads, a malformed `boundPolicyId`, and an out-of-range policy
  status all refuse before any write. A PAUSED/REVOKED policy is
  refused up front instead of after writes and gated funding.
  The created-policy ID is taken only from this registry's
  `PolicyCreated` log naming this paymaster (non-zero bytes32,
  conflicting IDs refuse). Above-uint256 `feeCeiling`/
  `fundingAmount` config and a final deposit read-back below the
  funding target refuse instead of reporting complete.
  +20 tests (SDK 596 -> 616).

## 0.1.20 — 2026-12-12

- Mined-receipt integrity: every SDK write path (`activate()`,
  reservation writes, stream checkpoint, activation steps and the
  funding transfer) previously treated any receipt whose status was
  not exactly `'reverted'` as success — a garbage, pending, missing
  or raw-hex status, a receipt for a different transaction, a
  receipt targeting another contract (or a contract-creation
  receipt), and non-bigint/negative gas fields all counted as a
  landed transaction, so callers proceeded against state that may
  never have changed. Receipts are now validated fail-closed
  (`assertMinedReceipt`: exact status, hash/target identity when
  present, non-negative bigint gas fields) and wallet-write hashes
  must be bytes32 before waiting. Minimal custom-client receipts
  (absent optional fields) remain accepted; present-but-wrong
  fields never are. The funding-transfer receipt wait also now
  decodes errors like every other path.

## 0.1.19 — 2026-12-12

- Settlement/inclusion record integrity: `getSpendSettlement` now
  refuses a `SpendSettled` log that is removed (reorged), emitted by
  a foreign contract, pending (null block/tx), outside the scanned
  range, carrying negative/above-uint256 amounts or a short
  policyId, or whose split does not reconcile
  (`streamPortion + basePortion == actualGasCost +
  postOpGasReserveCost`, the Finding 1 invariant — previously
  surfaced faithfully for callers to catch, and attached by
  `waitForUserOperation` with `settlementFound=true`). Distinct
  duplicate settlements for one hash refuse; identical RPC
  duplicates dedupe. `waitForUserOperation`'s log path refuses an
  inclusion log naming a different userOpHash, a removed/pending/
  foreign-emitter log, negative fields and distinct duplicate
  inclusions (previously: `included` with a fabricated block
  number); a settlement attaches only when the EntryPoint names the
  configured paymaster and the settlement user is the op sender.
  Unknown wait-option keys throw instead of silently defaulting.

## 0.1.18 — 2026-12-12

- Agent-grant record integrity: `buildAgentBudgetView`,
  `planAgentGrantRevocation`, `planAgentGrantExpiry`,
  `verifyAgentGrantBinding` and `buildAgentAuditRecord` now
  re-validate the grant object and recompute its EIP-712 digest —
  a record altered after `buildAgentScopedGrant` (e.g. an inflated
  `maxCost`) is refused instead of deriving bounds from it.
  Negative policy caps are malformed evidence, never "unlimited"
  (previously the bound was dropped and the effective
  next-operation ceiling overstated); bounds from a policy whose
  id/sponsor/paymaster does not match the grant are refused; a
  paused, expired or out-of-allowlist policy zeroes the effective
  ceiling with a warning; truthy non-booleans for
  registered/revoked/requiresReservation and unknown revocation
  callers throw `ValidationError`.

## 0.1.17 — 2026-12-12

- Quota-cap guard integrity: `assessQuotaCapChange` no longer
  returns `safe` for contradictory figures — live reservations each
  commit a positive amount at every applicable level, so
  `liveReservations > 0` with `committedWei == 0` (or the reverse)
  now assesses as `unknown` with a re-read-at-the-same-block action
  instead of blessing a cap from figures that cannot coexist
  (different scope or different block). Re-setting the cap already
  configured is its own `no-change` verdict (previously
  binds-live-reservations / exhausted-on-set, and 0 -> 0 read as a
  loosening unset). Unknown option keys, a non-boolean
  `unreservedSpendVerified` attestation, an empty `level`, a null
  input and above-uint256 caps/figures throw `ValidationError`.
  +4 tests (566 total, 152 value exports unchanged).

## 0.1.16 — 2026-12-12

- ERC-7677/zero-policy integrity: zero `policyId` refused pinned,
  resolved, in capability context, in client config and in
  `encodePaymasterData` (registry never assigns it; previously the
  handler answered `isFinal: true` for a nonexistent policy).
  Paymaster gas limits must be bigint fitting uint128; odd-length
  `callData` and oversized nonce/chainId are `-32602`; sponsor
  icons must be image data URIs; `authorize` must return a boolean
  (truthy non-booleans fail closed); unknown handler config keys,
  non-function hooks and null config throw eagerly. +4 tests
  (562 total, 152 value exports unchanged).

## 0.1.15 — 2026-12-12

- Preflight CLI input integrity: thousands separators must now be
  correctly grouped (`150,000`, `1_000_000`). Previously every
  `,`/`_` was stripped unconditionally, so a decimal comma silently
  inflated the guard's inputs — `--quota-pros 0,02` was read as
  2 PROS (100x quota) and `--fee-gwei 1,5` as 15 gwei, which could
  turn a reject into an accept. Misplaced separators are now a
  usage error (exit 1) with a hint. Also: `--flag=value` form
  accepted for value flags (boolean flags reject values, duplicates
  across forms rejected), numeric length bounded, and `--help`
  wins over malformed arguments.
- Shipped-bin drift pin: `bin/preflight.js` is now generated from
  `examples/preflight-cli.ts` by `scripts/build-preflight-bin.mjs`
  (`npm run build:bin`; `--check` mode), and a test fails if the
  bin drifts from the tested TS source — previously the suite
  imported the TS example while npx users ran a hand-copied bin
  nothing pinned. +4 tests (558/558); no API/export change
  (152 value / 325 total).

## 0.1.14 — 2026-12-12

- npx try-it fix: ship a package-named `gaspass-sdk` bin (same
  `bin/preflight.js`) so bare `npx gaspass-sdk --gas-limit 150000
  --fee-gwei 1 --quota-pros 0.02` resolves explicitly with no clone
  and no install. The previously documented `npx gaspass-preflight`
  names a package that does not exist on npm (registry 404,
  verified 2026-12-12) — it only ever worked after a local install
  put the bin on `node_modules/.bin`. `gaspass-preflight` remains
  as an installed alias. +5 package-bin tests pinning the bin
  contract and the documented command (554/554); no API/export
  change (152 value / 325 total).

## 0.1.13 — 2026-12-12

- EIP-5792 chain-identity integrity + typo guard:
  `getSponsoredCallsStatus` / `waitForSponsoredCalls` accept
  `expectedChainId` — a status reporting a different chain throws
  instead of classifying. An atomic batch claiming a partial 6xx
  revert throws as self-contradictory. Unknown option keys
  (send/call/wait/status) are rejected instead of silently
  falling back to defaults. A present-but-malformed `atomic`
  capability assesses as `unknown`. +3 tests (549/549);
  exports 152 value / 325 total (+1 type).

## 0.1.12 — 2026-12-12

- EIP-5792 receipt-verdict integrity + plain-JSON strictness:
  `wallet_getCallsStatus` verdicts contradicting their receipts
  (success over a reverted receipt, plain failure over a landed
  one) are rejected as unknown, as are success-with-receipts but
  no usable transaction hash and present-but-malformed
  `version`/`atomic`/`chainId` fields; receipt-hash dedupe is
  case-insensitive. Capability/context objects must be plain JSON
  (class instances, sparse arrays, symbol keys, getters and
  non-enumerable properties fail at build time); per-call
  `paymasterService` is rejected; the provider receives a deep
  copy of the params so it cannot mutate the returned snapshot.
  Duplicate chain-key spellings disagreeing on atomic status
  assess as `unknown`, unrecognized atomic statuses warn, and
  `waitForSponsoredCalls` validates its hooks/clock and bounds a
  hung injected sleep by the wait deadline. +8 tests (546/546);
  no new exports (152 value / 324 total).

## 0.1.11 — 2026-12-12

- EIP-5792 wallet-response identity integrity: a
  `wallet_getCallsStatus` answer naming a different batch id is now
  rejected instead of classified for the requested batch (another
  batch's "success" can no longer be misattributed); duplicate
  receipt hashes are reported once. `sendSponsoredCalls` rejects a
  wallet-returned id that differs from the caller-pinned id or
  exceeds the 8194-char bound, surfacing the returned id in
  `details` with a do-not-re-send warning. Capability/context
  objects are validated as strict JSON and deep-cloned at build
  time (bigint/function/undefined/non-finite/circular values fail
  naming the path instead of being silently dropped by the wallet
  transport; later caller mutation cannot leak into built params).
  `assessPaymasterServiceSupport` reports `unknown` when duplicate
  chain-key spellings conflict on paymaster support, and warns when
  atomic batching is only `ready` (account upgrade may precede an
  atomic batch). +8 tests (538/538); no new exports (152 value /
  324 total).

## 0.1.10 — 2026-12-12

- EIP-5792 completeness: new `showSponsoredCallsStatus(provider, id)`
  (`wallet_showCallsStatus`) — ask the wallet to show a sponsored
  batch in its own UI after the app lost local tracking; unknown-id
  rejections throw a typed `GasPassError` with the provider code.
  New `MAX_SPONSORED_CALLS_ID_LENGTH` (8194): caller/status batch ids
  above the EIP-5792 maximum (4096 bytes incl. `0x`) are rejected
  client-side before any wallet prompt.
  `assessPaymasterServiceSupport` reason now warns when
  `paymasterService` is supported but atomic batching is
  `unsupported` (the default `atomicRequired: true` would be
  rejected; send one call or pass `atomicRequired: false`
  explicitly). +5 tests (530/530); 152 value / 324 total exports.

## 0.1.9 — 2026-12-12

- Identical code to 0.1.8, republished as latest: the registry's
  async publish queue (202) initially looked like a staged hold, so
  a fixed-tarball 0.1.9 was published; both 0.1.8 and 0.1.9 then
  landed and clean-install smoke passes on each (150 value
  exports, chain-key normalization verified live from the registry
  tarball). Use 0.1.9.

## 0.1.8 — 2026-12-12

- EIP-5792 capability assessment fix (`assessPaymasterServiceSupport`):
  chain keys in a `wallet_getCapabilities` response are now matched
  by numeric chain id, so casing / zero-padding variants (`0xA8231`,
  `0x0a8231` for Pharos Atlantic 688689) no longer report a
  supporting wallet as `unknown` ("gasless unavailable"). Fail-closed
  is unchanged: a different chain under any casing, or a non-hex
  key, never counts as support. No new exports; API reference stays
  322 exports.
- SDK test suite 525/525 (31 files) as measured 2026-12-12.

## 0.1.7 — 2026-12-12

- EIP-5792 status classification fix (`getSponsoredCallsStatus` /
  `waitForSponsoredCalls`): status codes are categories — 1xx
  pending, 2xx success, 4xx/5xx failure, 6xx `partial` (new
  `SponsoredCallsState` member; partial chain failure is terminal
  but NOT plain failure, since some call effects may already be
  on-chain and re-sending the whole batch could duplicate them).
  The wait deadline now also bounds each in-flight status
  request, so a wallet/provider that never answers cannot hang
  the caller past `timeoutMs` (typed `WALLET_CALLS_TIMEOUT`,
  still not a failure verdict). No new exports; API reference
  stays 322 exports.
- SDK test suite 523/523 (31 files) as measured 2026-12-12.

## 0.1.6 — 2026-12-12

- Round 9 security hardening (no new exports; API reference stays
  322 exports): paymaster-service capability URL must be https for
  remote hosts (http only on loopback) with no embedded credentials
  (`assertSecureHttpUrl`, rejections never echo the raw value);
  bundler JSON-RPC responses are stream-read under an 8 MiB cap
  (`MAX_BUNDLER_RESPONSE_BYTES`) instead of unbounded `res.json()`;
  the ERC-7677 paymaster RPC handler no longer echoes hook
  exception messages to callers (generic `Internal error.`, -32603).
- SDK test suite 521/521 (31 files) as measured 2026-12-12.

## 0.1.5 — 2026-12-12

- EIP-5792 wallet path (`sendSponsoredCalls`,
  `buildSponsoredSendCallsParams`, `getSponsoredCallsStatus`,
  `waitForSponsoredCalls`, `checkPaymasterServiceSupport` /
  `assessPaymasterServiceSupport`, `WALLET_SEND_CALLS.md`): app-side
  `wallet_sendCalls` helper pointing the user's ERC-4337 wallet at a
  hosted ERC-7677 paymaster service. Capability check is fail-closed
  (unknown never renders as supported), provider rejections keep
  their numeric code, timeout is distinct from failure, and there is
  no silent unsponsored fallback. New typed codes
  `WALLET_PROVIDER_ERROR` / `WALLET_CALLS_TIMEOUT` with explainability
  rules.
- Runnable ERC-7677 paymaster RPC server example
  (`examples/paymaster-rpc-server.ts`, `npm run
  example:paymaster-server`): Node HTTP, loopback default, body cap,
  per-IP rate limit, exact-origin CORS, optional sender allowlist,
  env-validated config with no invented defaults. Offline EIP-5792
  simulation example (`example:wallet-send-calls`) and integration
  templates (`templates/eip5792-sponsored-batch.ts`,
  `templates/paymaster-rpc-route.ts`).
- Regenerated registry/defender ABIs for the Round 8 contract
  hardening (allowlist validation errors, defender bound-policy
  parameter rename); API reference now 322 exports (150 values +
  172 types).
- SDK test suite 517/517 (31 files) as measured 2026-12-12.

## 0.1.4 — 2026-12-12

- Property/fuzz invariant hardening (deterministic seeded tests for
  forecast/optimizer/sponsor-risk/explain/reconcile documented
  contracts) and fixes for every bug they found: malformed reconcile
  options/aliases/nonces/logs are fail checks, never silently dropped
  evidence that could reconcile; explain verdicts contradicting their
  checks are inconclusive and malformed quota limits are never
  inferred unlimited; optimizer evidence-backed recommendations never
  carry unknown confidence; sponsor-risk capped ratios render with
  `>=`, malformed provenance/scope/clock is rejected, and low
  indicators do not drive an UNKNOWN overall; zero-cost forecast
  history states ops-remaining is unbounded/unknown.
- SDK test suite 488/488 as measured 2026-12-12.

## 0.1.3 — 2026-12-12

- Explainable sponsor trust/risk indicators (`assessSponsorRisk`,
  `formatSponsorRiskAssessment`, `SPONSOR_RISK.md`): eight
  per-indicator levels (paymaster liveness, deposit coverage, budget
  utilization, defender protection, spend velocity, failure rate,
  settlement integrity, evidence freshness) judged only from supplied
  evidence against stated thresholds. No numeric reputation score;
  missing evidence is UNKNOWN, never healthy; overall `low` requires
  complete evidence. Pure/offline.
- Quota cap-change guard for the F-R4-1 retroactive-cap fix
  (`assessQuotaCapChange`, `formatQuotaCapChange`): warns before a cap change that would
  retroactively affect already-committed quota, mirroring the
  on-chain always-commit reservation path and
  `committedTarget`/`committedSelector` getters.
- Generated API reference (`API_REFERENCE.md`, now shipped in the
  tarball): every `src/index.ts` export grouped by module with kind
  and JSDoc summary, derived by `scripts/generate-api-reference.mjs`;
  `npm run docs:api:check` is the CI freshness gate. Exports without
  a JSDoc summary are marked `—` rather than described by guesswork.
- SDK test suite 472/472 as measured 2026-12-12.
- JSDoc summaries for the entry-point symbols (`GasPass`,
  `ActivateOptions`, `ActivateResult`, `ExecuteOptions`) — comments
  only, no runtime or API change.

## 0.1.2 — 2026-12-12

- ERC-7677 paymaster web-service adapter (`createPaymasterRpcHandler`,
  `buildPaymasterServiceCapability`, `PAYMASTER_RPC.md`): wallets can
  request GasPass sponsorship via `pm_getPaymasterStubData` /
  `pm_getPaymasterData`; stub is final (`isFinal: true`) because
  paymasterData carries no signature. Chain/EntryPoint/policy pinned.
- ERC-7769 bundler completeness: `BundlerClient.chainId()`,
  `assertIdentity({chainId, entryPoint})` (wired into
  `executeSponsoredCall` — EntryPoint-only checks cannot catch a
  wrong-chain bundler), and `getUserOperationByHash()`.
- Fix `gaspass-preflight` bin silently doing nothing when invoked via
  the `node_modules/.bin` symlink (`npx gaspass-preflight`): the
  invoked-as-script check now resolves symlinks (`realpathSync`), in
  both `bin/preflight.js` and `examples/preflight-cli.ts`.
  Affected published 0.1.0/0.1.1 (workaround there:
  `node node_modules/gaspass-sdk/bin/preflight.js ...`); verified in
  0.1.2 by clean install + `npx gaspass-preflight` accept run.
- SDK test suite 445/445 as measured 2026-12-12.

## 0.1.1 — 2026-12-12

- Sponsorship runway forecast (`forecastSponsorshipRunway`,
  `formatRunwayForecast`, `FORECAST.md`): burn rate, runway alerts and
  top-up sizing from observed spend — pure/offline.
- Agent-scoped sponsorship workflow (`agentSponsorship` exports:
  dedicated policy per agent, grant binding/subset checks, audit
  records) carried forward and re-verified in this release.
- Smart Sponsorship Policy Optimizer (`optimizeSponsorshipPolicy`,
  `POLICY_OPTIMIZER.md`): recommendation-only quota/cap tuning from
  observed usage via the runway forecast — pure/offline, never
  auto-modifies a limit, owner approval always required.
- Fixes: `formatRunwayForecast` bigint-exact for huge runways;
  `classifyBundlerError` reads AA reasons nested in `data` objects and
  no longer echoes non-integer RPC codes.

- npm metadata polish: expanded keywords (gasless, quota, agent /
  ai-agent, scoped-authorization, receipt-reconciliation, viem),
  homepage points at the hosted read-only dashboard
  (https://nsarosh.github.io/gaspass/).
- Tarball now also ships the SDK guides (`PREFLIGHT_CLI.md`,
  `RECONCILE.md`, `SIMULATION.md`, `EXPLAINABILITY.md`,
  `INTEGRATION_GUIDE.md`) and this changelog, so the offline
  preflight / reconcile / simulation documentation travels with the
  package instead of living only in the repository; `FORECAST.md` and
  `POLICY_OPTIMIZER.md` ship too.
- README: npm / license / Node badges; stale live-proof and test-count
  copy corrected (5 live UserOps via direct `handleOps`, SDK suite
  426/426 as measured 2026-12-12).

## 0.1.0 — 2026-12-12

- First public release on npm as `gaspass-sdk`
  (`npm install gaspass-sdk`; preflight CLI via `npx gaspass-preflight`).
- ERC-4337 gas sponsorship on Pharos Atlantic Testnet (chain ID 688689):
  policy simulation, quota explainability, wei-exact receipt
  reconciliation, preflight-guard CLI, agent-scoped sponsorship.
- Honest limits at release: no public bundler for Atlantic (bundler
  transport mock-proven only), live native willPay sponsorship
  organizer-gated and not performed. See README "Limitations".
