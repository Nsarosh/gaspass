# GasPass Threat Model

> Status: living document. Baseline audited 2026-12-11 at commit `46acd48`
> (branch `phase-8577-nemotron-audit`). Direction supplied by the owner;
> analysis originated by the auditing agent. This document describes the
> system **as implemented**, including known-open residuals. It is not a
> claim that any residual below is closed.
>
> **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`.** Streams must stay OFF on every unlatched unit.

## 1. System and trust boundaries

GasPass is an ERC-4337 v0.7 paymaster system on Pharos Atlantic testnet
(chain 688689) plus a read-only dashboard, a TypeScript SDK, and an
off-chain detector/monitor with a deterministic (non-LLM) intelligence layer.

| Component | Trust assumption | If compromised |
|---|---|---|
| EntryPoint v0.7 (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`) | Canonical, immutable; only caller of `validatePaymasterUserOp`/`postOp` | Total: forged validation/settlement. Out of scope; address is pinned in config/deploy gate |
| `GasPassPaymaster` (23,520 B, EIP-170 margin 1,056 B) | Owner key honest; guardian pause-only | Owner can rewire registry/defender/stream/reservation pointers, withdraw deposit/stake/native balance, pause. Owner compromise ≈ total loss of that paymaster's funds |
| `GasPassRegistry` (17,213 B) | `DEFAULT_ADMIN_ROLE` + sponsor roles honest per policy | Admin can rewire scoped-auth/quota-engine pointers; a sponsor controls only its own policies (MED-1 accepted bound B-1:1: a compromised sponsor can drain only its own policy's deposit) |
| `QuotaEngine` (23,764 B, margin 812 B) | Admin + consumer/reserver roles | Maximal-configuration deadlock **live on quota unit only (2026-12-13); legacy advisory-only**; on legacy units the fully-configured case remains **advisory-only** — do not treat it as a hard cap there; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`) |
| `ScopedAuthorization` | Sponsor signing key; admin can revoke any grant | See §4 T-04: target/selector scope enforced at registration **and per operation** (2026-12-11 fix), live with registered grant on the minimal proof unit (registry `0x45fE53C26ded609f1F8d240270d303e99555096e`) and in the full-stack unit (registry `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, grant registered 2026-12-12, op5 direct-`handleOps` proof, bundler unproven); singleton/unit unchanged and scope-blind |
| `GasStreamController` / streams | Owner-only stream lifecycle | **Streams ON only on the latched R-23 closure unit; OFF on old units.** Enabling streams on an unlatched/legacy unit arms the unbounded-loss residual |
| `SponsorshipReservation` | Owner-set reservers; settle only via paymaster path | Reservation griefing can lock quota until expiry/release |
| `SelfDefendingController` (defender) | Paymaster-caller role for record paths; admin for thresholds | A burning/reverting defender fails closed (`DefenderHalted`) — availability loss, not fund loss |
| `GasPassNFT` (ERC-1155 entitlements) | `MINTER_ROLE`, admin | Entitlement minting alone never authorizes sponsorship; registry re-checks authorization + balance at validation |
| `TrustRegistry` | Admin-set rules; recorder roles | Advisory scoring only; must never be a sole authorization gate |
| `GasPassWillPayPolicy` (native adapter, 6,438 B) | **Operator role is fully trusted**: it can consume any user's budget and settle any reservation as success/failure with no on-chain binding to a real transaction | Operator compromise can exhaust user+global budgets (accounting loss; no assets held). No expiry/release path for unsettled reservations |
| SDK (`sdk/`) | Caller supplies a viem `WalletClient`; SDK never accepts a raw private key | A malicious bundler/RPC can lie about estimates/receipts; SDK validates envelope shape, redacts URLs in errors, treats ambiguous `eth_sendUserOperation` transport failure as unknown, not rejection |
| Dashboard (`app/`, GitHub Pages) | Read-only: no wallet, no signing, no transactions. All `VITE_*` values are public and embedded in the bundle | Frontend compromise can mislead viewers (fake LIVE data) but cannot move funds; there is no wallet surface to phish a signature from **in this app** — a compromised page could still link out to a phishing site |
| Detector/monitor + intelligence (`detector/`) | Read-only RPC consumer; deterministic rules; **no LLM connected**, no signer, no write path | Malicious RPC/event data can produce false alerts or suppress real ones; alerts are review prompts, not verdicts |
| RPC endpoint (default `https://atlantic.dplabs-internal.com`, user-overridable in Settings/localStorage) | Untrusted transport | Can return stale/forged reads to dashboard/detector/SDK. On-chain validation does not depend on RPC honesty |
| Bundler | Untrusted; no public bundler on Atlantic (self-hosted) | Can censor, delay, or reorder ops; cannot forge paymaster validation |
| CI / supply chain (GitHub Actions, npm, Foundry, OpenZeppelin submodule) | Actions referenced by mutable tags (`@v4`, `@v1`), not commit SHAs; `npm ci` from committed lockfiles; CI permissions `contents: read`, Pages job least-privilege | A compromised action tag or dependency can poison builds/artifacts, including the hosted dashboard |

Assets: paymaster EntryPoint deposit + stake + native balance; per-policy
budgets/quotas; sponsor signing keys; owner/admin keys; user smart-account
funds (only via the user's own signed UserOp); integrity of displayed
LIVE/DEMO/UNKNOWN labels; availability of sponsorship.

Out of scope: EntryPoint/account implementation bugs, Pharos chain
consensus, ERC-20 token contracts (GasPass holds/spends native PHRS only —
see T-07), Phishing of users outside this app.

## 2. STRIDE summary

| Category | Primary surfaces | Key existing controls | Residual |
|---|---|---|---|
| Spoofing | Sponsor signature (EIP-712), UserOp sender, RPC/bundler responses, event logs | OZ EIP712 domain (chainId + verifyingContract), ECDSA malleability rejection, EntryPoint account nonce, SDK envelope validation, detector provenance/reorg handling | Scoped-grant scope bound per-op, live with grant on proof unit, deployed grant-pending in full-stack unit (T-04); RPC can spoof dashboard reads (T-09) |
| Tampering | Policy/quota state, postOp context, localStorage (RPC URL, theme, draft, detector cursor), bundle | Role-gated writes, context pinned at validation, idempotent `settled[userOpHash]`, config validation with fail-closed defaults, content-hashed assets + build-id check | localStorage RPC override persists across visits (by design; user-set); hosted page CSP is meta-delivered with its documented limits (T-13) |
| Repudiation | Sponsor grants, settlements, admin rewires | Events on state changes (grant registered/replaced/revoked, pointer updates, `SpendSettled` last), detector alert provenance | `SECURITY.md` discloses that no private disclosure channel exists yet; audit trail is on-chain events + git history only |
| Information disclosure | Secrets in env/bundle/source maps/logs, API keys in RPC/bundler URLs | `.gitignore` secret patterns, public-only `app/.env.production`, SDK URL redaction, no secrets found in tracked tree or `app/dist`/`sdk/dist` scan 2026-12-11 | SDK ships source maps (`sourceMap`/`declarationMap` in `sdk/tsconfig.json`) — safe only while no secret ever enters SDK source; RPC URLs with embedded keys persist in localStorage if user pastes one |
| Denial of service | Validation gas griefing, burning defender/registry pointers, reservation squatting, quota exhaustion, RPC rate limits | Gas-capped stipend calls with fail-closed try/catch, per-tx/rate/quota caps, reservation TTL + release paths, defender circuit breaker, monitor backoff/adaptive log span | Admin-wired malicious pointer can halt sponsorship (availability); R-23 path is a fund-loss DoS on streams if enabled |
| Elevation of privilege | Owner/admin/operator/guardian roles, pointer rewiring, scoped grants | Ownable2Step, AccessControl, guardian pause-only, subset-at-registration grant checks, deny-by-default empty allowlists | Single-key owner/admin (no multisig/timelock deployed); willPay operator fully trusted; scoped grant bound to signed scope per-op on proof + full-stack units (grant registered, op5 proven), singleton/unit scope-blind (T-04); dual-authorized users keep broader registry grant by design |

## 3. Attack trees (abridged)

```
Drain sponsor funds
├─ Compromise owner key → rewire pointers / withdraw deposit+stake [T-02]
├─ Compromise sponsor key → sign scoped grants / authorize users [T-03/T-04]
│   └─ Grant for target A used for policy-allowed target B [T-04, open]
├─ Enable streams + cancel/revoke race → postOp debit reverts,
│  EntryPoint still charges deposit, no ledger record [R-23, OPEN]
├─ Replay a UserOp / grant → blocked by account nonce / consumed
│  (sponsor,nonce) / domain separation [T-05]
├─ Exhaust quota cheaply → bounded by per-tx cap, rate limits,
│  reservation accounting, fee ceiling [T-06]
└─ Malicious token/oracle → no ERC-20 or oracle dependency [T-07/T-08]

Mislead operators/users
├─ Malicious RPC → forged LIVE reads, suppressed detector alerts [T-09]
├─ Event spoofing / reorg → detector dedupe, cursor, rewind+retraction [T-10/T-11]
├─ Prompt injection via chain-derived text → deterministic engine,
│  untrusted text never executed/treated as instruction [T-12]
└─ Frontend/supply-chain compromise → fake dashboard, phishing links [T-13/T-15]
```

## 4. Threat register

Likelihood/impact are qualitative for the current testnet deployment
(streams OFF, read-only dashboard, no mainnet value). Re-rate before any
mainnet or streams-on deployment.

### T-01 Malicious sponsor
- Scenario: sponsor creates a policy, funds it, then abuses admin-adjacent
  paths (policy updates, authorization churn, direct EntryPoint deposit
  dust) to halt validation or drain other policies.
- Impact: High if cross-policy; Medium (self-harm + availability) otherwise.
- Likelihood: Medium (sponsors are semi-trusted by design).
- Existing mitigation: per-policy accounting; MED-1 accepted bound B-1:1
  (compromised sponsor drains only its own policy deposit); two-sided
  funding-ledger halt check catches unattributed surplus/outflow
  (dust-splitting cannot evade it; validation halts until owner reconciles).
- Remaining risk: a sponsor can grief availability (halt) cheaply via
  direct deposit; recovery needs owner pause + reconcile.
- Recommended mitigation: document the halt/recovery runbook; consider a
  sponsor-bond or rate-limited reconcile path in a future redeploy.
- Verification test: existing funding-ledger/dust tests; add an ops drill
  test that measures time-to-recover from a dust-induced halt.

### T-02 Compromised owner/admin signer
- Scenario: paymaster owner or registry admin key stolen.
- Impact: Critical (rewire pointers to malicious contracts, withdraw
  deposit/stake/native, pause permanently, revoke all grants).
- Likelihood: Low–Medium (single hot key; no multisig/timelock deployed).
- Existing mitigation: Ownable2Step (typo protection, not compromise
  protection), guardian pause-only role in the contracts (unappointed on
  the live units today — guardian = none, so no independent halt key
  exists yet), events on pointer changes,
  detector/monitor alerting on anomalous events.
- Remaining risk: **single-key total control** is the largest standing
  centralization risk.
- Recommended mitigation: multisig owner + timelock for pointer rewires and
  withdrawals before any mainnet/value deployment; hardware-key custody;
  monitor alerts wired to a human channel.
- Verification test: fork test that owner rewire/withdraw emits events the
  detector flags within one poll interval.

### T-03 Compromised sponsor signer (scoped grants)
- Scenario: sponsor EIP-712 signing key stolen; attacker registers grants
  for attacker-controlled users.
- Impact: High, bounded by policy caps/budget and grant `maxCost` total-spend
  rule.
- Likelihood: Low–Medium.
- Existing mitigation: grant must be subset of policy at registration;
  `maxCost` mins remaining quota against registry user-spent ledger;
  sponsor/admin revocation; policy pause/revoke kills grant effect;
  expiry clamped into `validUntil`.
- Remaining risk: revocation is reactive; grants with `expiry == 0` never
  expire; `maxCost == 0` means no grant-level cap.
- Recommended mitigation: SDK/UI warnings on zero expiry/zero maxCost;
  short default expiries; sponsor key rotation runbook (revoke + re-grant).
- Verification test: existing `ScopedAuthorization` unit/integration suites;
  add SDK validation test rejecting/warning on unbounded grants.

### T-04 Scoped-grant scope not enforced per operation (FIXED 2026-12-11; live with grants on proof + full-stack units; op5 direct-`handleOps` proof 2026-12-12, bundler unproven)
- Scenario (original finding): policy allowlists targets A and B.
  Sponsor signs a grant scoped to A only. The authorized user submits
  an op calling B. Registry authorization ORed the grant in by
  `(policyId, user)` only — `isAuthorizedScoped`/`grantMaxCost` took
  no target/selector — and the paymaster checked the op against the
  **policy** allowlist, which B passes. The grant therefore authorized
  more than its signed scope, within the policy allowlist.
- Impact: High for the scoped-authorization claim (sponsor intent
  violated); fund impact bounded by policy caps, `maxCost`, quotas.
- Fix (owner-ordered 2026-12-11): the paymaster decodes the UserOp's
  execute/executeBatch callData once and binds the actual
  (target, selector) pairs into authorization via registry
  `getAuthorizationForCalls` → `ScopedAuthorization.
  isAuthorizedScopedForCalls`. A scoped-grant-only user validates
  only when EVERY decoded call matches the grant's signed target AND
  selector; empty/mismatched call lists, undecodable callData and
  unknown execution shapes fail closed. The advisory
  `evaluateSponsorship` mirrors this for its single judged call.
  Registration-time subset checks, `maxCost` quota min, expiry
  `validUntil` clamp and revocation are unchanged.
- Remaining risk: (1) **discriminating enforcement live only on the
  minimal proof unit** (registry
  `0x45fE53C26ded609f1F8d240270d303e99555096e`, ScopedAuthorization
  `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, paymaster
  `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`; verified
  `evidence/scoped-authorization-deploy/RESULT.md`), which has no
  defender/reservation/stream and pre-fix S1-02/03/04 bytecode
  (`4b6de87`). The **full-stack unit** (2026-12-12: registry
  `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization
  `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
  `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, paymaster
  `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, reservation
  `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`; HEAD bytecode incl.
  S1-02/03/04, streams OFF, verification 67/67,
  `evidence/full-stack-redeploy/RESULT.md`) carries all of it
  together, and its sponsor-signed grant **is registered**
  (2026-12-12, tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f`
  block 34,439,906): live discrimination verified (in-scope true;
  out-target/out-selector/mixed/empty false; out-of-scope validation
  reverts `UserNotAuthorized`), and op5 sponsored `run(1)` UserOp
  proven via direct `handleOps` (tx
  `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1`
  block 34,440,348, `success=true`, I1 wei-exact; bundler unproven).
  Before the grant it was verified fail-closed.
  The singleton/unit registry/paymasters remain previous scope-blind
  bytecode with pointers frozen while funded; (2) a user who
  ALSO holds a registry grant is authorized by that independent
  broader grant (OR semantics unchanged, by design; grant `maxCost`
  still mins their quota); (3) the scope-blind reads
  `getAuthorization`/`isAuthorized`/`isAuthorizedScoped` remain for
  audit/SDK existence checks and must never gate sponsorship alone;
  (4) an oversized batch can exhaust the 30k scoped-read stipend and
  reads as "no scoped grant" — fail-closed for grant-dependent
  users, registry-grant users short-circuit before the call.
- Verification test: `tests/security/
  ScopedAuthorizationScopeEnforcement.t.sol` (28 tests: in-scope
  single/batch validate; out-of-scope target/selector and mixed
  batches at every position, nested execute, malformed/empty batches
  rejected; replay/expiry/revocation/replacement-narrowing;
  registry-only and dual-authorized semantics preserved) plus the
  existing unit/integration suites.

### T-05 Replayed authorization / UserOp
- Scenario: replay a signed grant on another chain/deployment/policy, or
  resubmit a settled UserOp; malleate a signature.
- Impact: High if successful.
- Likelihood: Low.
- Existing mitigation: OZ EIP712 domain binds chainId + verifyingContract;
  signed struct binds sponsor/user/policy/target/selector/maxCost/nonce/
  expiry/entryPoint/paymaster; `(sponsor, nonce)` consumed at registration
  before external calls; OZ ECDSA rejects high-s; EntryPoint account nonce;
  `validUntil` clamps; postOp idempotency via `settled[userOpHash]`.
- Remaining risk: arbitrary (non-sequential) nonces require sponsor-side
  nonce management; nonce reuse across *different* grants is prevented
  on-chain, but off-chain signers must not reuse nonces for grants they
  intend to both register.
- Recommended mitigation: SDK nonce helper (random 256-bit or tracked
  counter) with tests.
- Verification test: existing replay/malleability/cross-domain tests in
  `tests/unit/ScopedAuthorization.t.sol`.

### T-06 Quota exhaustion / gas griefing / DoS
- Scenario: authorized user (or many sybil users) burns sponsor budget with
  max-cost ops, squats reservations, or griefs validation gas; burning
  defender/registry pointer exhausts validation budget.
- Impact: Medium–High (budget loss bounded by caps; availability loss).
- Likelihood: Medium.
- Existing mitigation: per-tx cap, user/policy/sponsor quotas, rate limits,
  fee ceiling, mandatory-reservation option (exact `userOpHash` binding),
  reservation TTL/release, gas-stipend-capped external reads failing closed,
  defender rate/circuit-breaker, postOp reserve over-recording for quota
  ledgers (quota depletes no slower than deposit).
- Remaining risk: policies without mandatory reservation race within
  `(N-1) × maxSpendPerTx` (documented decision); QuotaEngine
  fully-configured case advisory-only on legacy units (maximal live on quota unit only); reservation squatting until TTL.
- Recommended mitigation: default new policies to mandatory reservation in
  SDK/templates; disclose advisory-only QuotaEngine configuration wherever
  caps are displayed.
- Verification test: existing adversarial/quota-proof suites; add a
  template-default test.

### T-07 Malicious ERC-20
- Scenario: fee-on-transfer/rebasing/blacklist token breaks accounting.
- Impact: N/A today.
- Likelihood: N/A.
- Existing mitigation: GasPass accounting is native-PHRS only; no ERC-20
  is held, pulled, or priced. ERC-1155 entitlements are GasPass's own
  contract with transfer restrictions in `_update`.
- Remaining risk: future token-paymaster features would inherit the full
  malicious-token class; none may be added without a fresh threat model.
- Recommended mitigation: keep native-only invariant documented in
  architecture docs.
- Verification test: grep/CI guard — no ERC-20 interface imports in
  production contracts.

### T-08 Oracle manipulation
- Scenario: manipulated price feed inflates/deflates sponsorship value.
- Impact: N/A today.
- Likelihood: N/A.
- Existing mitigation: no oracle dependency; costs derive from EntryPoint
  gas accounting (`actualGasCost`, fee per gas) and fixed caps.
- Remaining risk: fee-market manipulation on a thin testnet can raise
  `actualUserOpFeePerGas` up to the policy fee ceiling / op max fee.
- Recommended mitigation: keep fee ceilings conservative; alert on
  fee-ceiling proximity in detector.
- Verification test: existing fee-ceiling tests.

### T-09 Malicious RPC
- Scenario: RPC returns forged balances/policies/events to dashboard, SDK,
  or detector; or censors reads.
- Impact: Medium (misleading LIVE display, false/missed alerts, bad SDK
  preflight decisions). No direct fund loss: on-chain validation is
  independent of RPC honesty, and the dashboard cannot sign.
- Likelihood: Medium (user-overridable RPC URL persisted in localStorage;
  default endpoint is a single provider).
- Existing mitigation: LIVE/DEMO/UNKNOWN/UNCONFIGURED labelling, config
  validation, chain-id expectations in deploy gate, SDK typed errors,
  detector provenance + UNKNOWN on RPC failure.
- Remaining risk: dashboard does not cross-check reads across independent
  RPCs or verify block hashes; a pasted RPC URL with embedded API key
  persists in localStorage.
- Recommended mitigation: warn when a non-default RPC is saved; never log
  full RPC URLs; optional second-endpoint spot check for headline values.
- Verification test: hardening tests for config parsing; add a test that
  RPC URLs are redacted in any displayed/logged error.

### T-10 Event spoofing
- Scenario: attacker contract emits look-alike events to fool detector/
  dashboard indexers.
- Impact: Medium (false alerts, polluted feeds).
- Likelihood: Low–Medium.
- Existing mitigation: detector/monitor filter by configured contract
  addresses + topic signatures, persistent cursor, dedupe, per-alert
  provenance; dashboard detector feed is labelled with its block window.
  The browser feed (AI screen) scans only the singleton paymaster over
  the last 10,000 blocks (tiles ≤999, range-error halving to a
  10-block floor), pins its localStorage cursor to
  chain/paymaster/registry, dedupes by `(blockHash, logIndex)`, and
  renders UNKNOWN — never zero-as-live — on RPC failure or an empty
  window (LIMITATIONS #7).
- Remaining risk: any consumer that trusts event *contents* without
  re-reading state can be misled by a genuinely-emitted but
  attacker-triggered event (e.g. dust deposits). The browser feed is
  singleton-only and window-bounded, so unit/proof-unit events and
  anything older than ~2.7 h are invisible to it; its localStorage
  cursor is same-origin-writable, so a compromised page could poison
  the checkpoint (mitigated by pin validation + discard-on-corrupt,
  not eliminated).
- Recommended mitigation: alerts must link to re-read state, not event
  payload alone; keep provenance fields mandatory in alert schema.
- Verification test: existing detector adversarial suites (spoofed/malformed
  logs); keep them gating in CI.

### T-11 Reorg
- Scenario: chain reorganization rewinds settled ops/events; detector
  alerts on orphaned history; dashboard shows reverted state as final.
- Impact: Medium (false alerts, accounting confusion off-chain; on-chain
  ledgers follow canonical chain automatically).
- Likelihood: Low on Atlantic; unknown finality guarantees.
- Existing mitigation: monitor cursor with reorg rewind + alert retraction,
  dedupe across replays, confirmation-window labelling in feed.
- Remaining risk: consumers ignoring retractions keep false history;
  dashboard headline reads are latest-block, not finalized-block.
- Recommended mitigation: label block height/finality in UI; document
  retraction handling for alert consumers.
- Verification test: existing monitor reorg tests; add UI label test.

### T-12 AI prompt injection
- Scenario: chain-derived or user-supplied text (policy names, memos,
  Copilot questions) tries to make the intelligence layer reveal secrets,
  invent data, or recommend/perform actions.
- Impact: Low today (no LLM connected, no signer, no write path, no secrets
  in the app); Medium if an LLM provider is ever wired in.
- Likelihood: Medium (inputs are adversarial by default).
- Existing mitigation: deterministic rule engine; untrusted text is data,
  never instruction; Copilot answers only from loaded records, labels
  UNKNOWN/unavailable, performs no transaction/signing/freeze; optional
  LLM seam is server-side-only with output validation
  (`detector/intelligence/attack_patterns.py` rephrasing validator);
  injection-pattern refusal in `app/src/copilot.ts`.
- Remaining risk: pattern-based refusal is bypassable as *phrasing*, but
  there is no privileged action behind it; risk materializes only if a
  future LLM gets tools/keys.
- Recommended mitigation: keep the no-LLM/no-tools invariant; any future
  LLM provider must be explanation-only, server-side key, allowlisted
  output schema, and re-threat-modeled.
- Verification test: existing Copilot/intelligence adversarial tests;
  add fixtures with injection text in chain-derived fields.

### T-13 Frontend compromise
- Scenario: hosted dashboard bundle or Pages deployment is tampered with;
  XSS via chain-derived strings; clickjacking; stale cached shell.
- Impact: Medium (misinformation, phishing links). No wallet/signing surface
  in-app limits direct theft.
- Likelihood: Low–Medium.
- Existing mitigation: React escaping (no `dangerouslySetInnerHTML`/
  `innerHTML`/`eval` in `app/src` as of 2026-12-11), read-only app,
  content-hashed assets, build-id stale-shell check, hash routing,
  least-privilege Pages workflow, `referrer` meta (`no-referrer`), and
  a build-injected `<meta>` Content-Security-Policy (GitHub Pages
  cannot set headers): `default-src 'self'`; `script-src 'self'` plus
  a sha256 hash computed at build time for each inline script actually
  served (theme bootstrap, build-version check) — no
  `'unsafe-inline'`/`'unsafe-eval'`; narrow `connect-src` (same origin
  + Atlantic RPC origin + localhost); `object-src 'none'`,
  `base-uri 'self'`, `form-action 'none'`, `frame-src`/`worker-src`
  `'none'`; style attributes keep `'unsafe-inline'`
  (`style-src-attr`, React inline styles) while style elements stay
  same-origin. `scripts/check-csp.mjs` gates the shipped policy in CI
  and in the Pages workflow before publishing — since 2026-12-12 it
  exact-matches every directive (style-src/elem/attr, img/font/
  manifest-src, and the full connect-src set), so any widening must
  change the vite config and the gate together, in review.
- Remaining risk: meta-delivered CSP cannot express `frame-ancestors`,
  `report-uri`/`report-to`, or `sandbox` (ignored in `<meta>`), so
  clickjacking defence still rests on the app having no
  wallet/signing surface, and violations are not reported anywhere.
  Narrow `connect-src` also means a Settings RPC override pointing at
  a non-Atlantic https origin is browser-blocked in production builds
  (app reports NOT CONNECTED / UNKNOWN, never fake-live); dev builds
  carry no CSP and keep full override behaviour. Widening to
  `connect-src https:` is an owner decision, not a silent default.
- Recommended mitigation: if the app ever moves off GitHub Pages,
  serve the same policy as a header plus `frame-ancestors 'none'` and
  a report endpoint; re-test against live RPC reads before shipping
  any policy change.
- Verification test: `node scripts/check-csp.mjs` on the built shell
  (CI app job + Pages workflow); manual load test with CSP violations
  reported in console = 0 before the first deploy carrying the policy.

### T-14 API-key / secret exposure
- Scenario: private key, RPC/bundler API key, or LLM key committed, bundled,
  logged, or leaked via source maps/error messages.
- Impact: Critical (key) to Medium (rate-limit/quota theft).
- Likelihood: Low with current hygiene.
- Existing mitigation: `.gitignore` secret patterns; `.env.example`
  placeholders; `app/.env.production` public-only with explicit warning;
  SDK never accepts raw private keys and redacts URLs in errors; secret
  scan of tracked tree + `app/dist` + `sdk/dist` clean on 2026-12-11;
  deploy gate ignores env-declared chain identity; `SECURITY.md`
  discloses the reporting state honestly.
- Remaining risk: SDK source maps ship by default; user-pasted RPC URLs
  with keys persist in localStorage; no automated secret scanning in CI
  (no gitleaks/trufflehog job); **no private disclosure channel exists
  yet** — `SECURITY.md` says so plainly and does not claim GitHub
  Private Vulnerability Reporting, which has not been verified as
  enabled for this repository.
- Recommended mitigation: add CI secret-scan job; owner enables GitHub
  Private Vulnerability Reporting and `SECURITY.md` is updated with
  real private-reporting instructions in the same commit; warn on
  key-bearing RPC URLs.
- Verification test: CI secret-scan job fails on a seeded fake secret in a
  test branch (then removed).

### T-15 Supply-chain compromise
- Scenario: compromised npm dependency, GitHub Action tag, Foundry
  toolchain, or OpenZeppelin submodule poisons contracts/SDK/dashboard.
- Impact: High–Critical.
- Likelihood: Low–Medium (industry-wide, rising).
- Existing mitigation: committed lockfiles + `npm ci`, pinned Foundry
  version in CI, solc pinned in `foundry.toml`, submodule for OZ,
  least-privilege workflow permissions, no `pull_request_target`,
  every GitHub Action pinned to a full commit SHA (version in trailing
  comment) in both workflows, Dependabot configured for npm (app/sdk)
  and github-actions (weekly, reviewed PRs, never auto-merged), and
  an ABI drift gate so committed SDK/app ABIs cannot silently diverge
  from the compiled contracts.
- Remaining risk: `npm audit` cannot run from the audit environment
  (registry proxy 403 policy_denied, reproduced 2026-12-12). An OSV
  batch query over both lockfiles (206 unique packages) found 4
  vulnerable packages, all dev-only in `sdk/`: vitest/@vitest/mocker
  3.2.7 (2 MODERATE), tinypool 1.1.1 transitive (2 CRITICAL), and a
  transitive OZ 3.4.2-solc-0.7 copy that is never compiled against
  or deployed. The gated vitest ^4.1.12 upgrade landed 2026-12-12
  (resolved 4.1.12; tinypool removed from the tree), clearing the
  vitest/mocker/tinypool advisories; the OSV re-query (232 unique
  pairs) found exactly 1 vulnerable package remaining — the
  transitive OZ copy (5 advisories). App lockfile unchanged and
  clean by that check; no 'dependencies clean' claim is made
  (detail: `docs/submission/FULL_STACK_REDEPLOY_PLAN.md` §8). SHA
  pins freeze action versions until a Dependabot PR is merged —
  deliberate, but stale pins are their own risk if PRs are ignored.
- Recommended mitigation: remove/override the transitive OZ
  3.4.2-solc-0.7 dev copy (owner-gated cleanup); run `npm audit` in
  CI where the registry allows it and gate on criticals; review
  Dependabot pin-update PRs promptly.
- Verification test: CI job runs audit + lockfile integrity; Dependabot
  opens update PRs.

### T-16 Privilege escalation via pointer rewiring / upgradeability
- Scenario: owner/admin rewires registry/defender/stream/reservation/
  scoped-auth/quota pointers to attacker contracts; or a future proxy
  upgrade changes logic/storage.
- Impact: Critical.
- Likelihood: Low (requires privileged key, T-02).
- Existing mitigation: contracts are **non-upgradeable** (no proxy/
  delegatecall in production contracts); pointer setters are owner/admin
  only, reject codeless addresses where checked, emit events; stipend-capped
  fail-closed reads limit a malicious pointer to halting, not draining,
  on validation paths.
- Remaining risk: postOp settlement calls into wired contracts; a malicious
  registry/defender could revert postOp (R-23-class charge-without-record)
  or lie about ledgers. Codehash pinning for stream controller is a
  prototype only (`contracts/S3F1CodehashPin.sol`, not integrated).
- Recommended mitigation: timelock + multisig for rewires (T-02); evaluate
  codehash pinning in any redeploy; treat every rewire as a security event
  requiring detector alert + human review.
- Verification test: existing pointer-setter tests; add detector alert test
  for each pointer-update event.

### T-17 Emergency freeze abuse / failure
- Scenario: guardian/owner freezes to grief, or freeze fails to stop an
  in-flight drain; unfreeze by wrong role.
- Impact: Medium (availability) / High (failed containment).
- Likelihood: Low.
- Existing mitigation: paymaster pause (owner, or guardian if one is
  appointed — none is on the live units today, guardian = none, so the
  halt key is the single operator key), unpause owner-only; defender pause/circuit breaker; QuotaEngine global/sponsor/
  policy freeze; willPay freeze blocks new consumption while settlement of
  existing reservations continues; policy pause/revoke; grant revocation.
- Remaining risk: in-flight validated ops settle under validation-time
  context; freeze does not claw back EntryPoint charges already incurred;
  R-23 cancel/revoke path is precisely a freeze-adjacent accounting gap.
- Recommended mitigation: freeze runbook with expected in-flight behavior
  — now written: `docs/INCIDENT_FREEZE_RUNBOOK.md` (per-rail brake
  scope/roles, in-flight settlement behaviour, no live fire drill
  claimed); keep streams OFF until R-23 closes.
- Verification test: existing pause/freeze suites; add an in-flight-op
  freeze drill test.

### T-18 Rounding / overflow / accounting drift
- Scenario: wei-level rounding or overflow lets spend exceed caps or
  desyncs funding ledger from EntryPoint deposit.
- Impact: Medium–High cumulative.
- Likelihood: Low.
- Existing mitigation: Solidity 0.8 checked arithmetic; saturating
  `previewReserve` in willPay; quota ledgers over-record postOp reserve;
  funding ledger records reconstructed true charge; two-sided halt check
  bounds drift; invariant/fuzz suites in CI.
- Remaining risk: reconstruction constants are calibrated, not proven, for
  every path (legacy contexts skip the funding-ledger write by design);
  `unchecked` blocks exist in lib/QuotaEngine/defender/reservation and rely
  on surrounding bounds proofs.
- Recommended mitigation: keep drift budget tests gating; re-calibrate on
  any postOp-path change; document each `unchecked` block's bound.
- Verification test: existing invariant + drift tests; fail CI on drift
  budget regression.

## 5. Standing residuals (must stay disclosed)

1. **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`.**
2. **T-04 scoped-grant scope** — FIXED 2026-12-11 and live with
   grants on the proof + full-stack units (per-op target/selector
   enforced, fail-closed); the singleton/unit paymasters remain
   scope-blind, so a scoped grant used there authorizes the whole
   policy allowlist up to its maxCost — dedicate one policy per
   scope on those units (`docs/LIMITATIONS.md` item 13).
3. **MED-1 B-1:1 accepted** — compromised sponsor drains only its own
   policy deposit.
4. **QuotaEngine fully-configured advisory-only on legacy units** (QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`)) — not a hard cap in that
   configuration.
5. **Single-key owner/admin** — one operator key administers the deployed
   units; no separate guardian appointed (guardian = none), multisig/timelock
   undeployed with no signers, roles not renounced. The contract guardian
   role is pause/freeze-only (cannot unpause/unfreeze or move funds) but
   unappointed, so no independent halt key exists today. Drain bound: on a
   per-policy unit, confined to that policy's deposit (MED-1 B-1:1); the
   singleton shared deposit is excepted (policy caps + defender caps only
   if enabled; they default OFF).
6. **willPay operator fully trusted** — no on-chain binding of consumption/
   settlement to a real transaction; unsettled reservations never expire.
7. **Dependency vulnerability status unverified** from the audit
   environment (`npm audit` registry 403); verify in CI.
8. **No private security disclosure channel** — `SECURITY.md` now
   discloses that state honestly (no invented contact, no unverified
   Private Vulnerability Reporting claim); owner to enable a channel;
   do not publish an email without owner approval.
9. **No independent external audit** — agent/model audits + Slither
   only; green suites are not a security proof
   (`docs/LIMITATIONS.md` item 8).
10. **No public ERC-4337 bundler on Atlantic** — bundler transport
    is live-proven only via a self-hosted loopback shim; native
    Decisions 4/7 decline cases remain preview-only (6 others
    broadcast 2026-12-16, sender paid, locked delta 0)
    (`docs/LIMITATIONS.md` items 6 and 11).
11. **Native reserve is two-layer** — sender quota keeps the full
    worst-case reserve (`gasLimit x maxFeePerGas`, success or
    revert, no refund; owner can re-grant), while locked funds pay
    only the actual fee (`gasUsed x fee`), wei-exact. Quota
    exhaustion by approved-but-reverting calls is therefore a
    sponsor-budget cost, bounded by per-sender budgets and caps.

## 6. Review triggers

Re-run this threat model before: enabling streams, any redeploy, adding
ERC-20/oracle/LLM dependencies, wiring a wallet/signing surface into the
dashboard, mainnet deployment, or changing owner/admin custody.
