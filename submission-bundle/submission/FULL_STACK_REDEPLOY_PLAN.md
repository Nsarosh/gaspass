# Full-stack redeploy readiness plan (EXECUTED steps 1–19 on 2026-12-12; grant registered + op5 handleOps proof)

Date: 2026-12-12 (Asia/Dhaka). Baseline: HEAD `965bdc4`, CI 6/6.
Status update (2026-12-12): **executed under owner cap 0.13 PHRS —
steps 1–18 live** (paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`,
registry `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization
`0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
`0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, reservation
`0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, policy
`0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`, EP deposit 0.1 PHRS,
`isLive=true`, streams OFF; 18/18 txs status 1, outlay
0.122674281 PHRS, verification 67/67, fail-closed before the grant).
**Step 19 executed 2026-12-12 under owner authorization** (shared
additional cap 0.003 PHRS): grant registered (grant tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` block 34,439,906,
maxCost 0.005 PHRS, expiry 1799609177), live scope discrimination
verified, and op5 sponsored `run(1)` UserOp proven via direct
`handleOps` (op5 handleOps tx `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` block 34,440,348, `success=true`, actualGasCost 680,425 gwei,
I1 wei-exact, bundler unproven); total additional net
583,251,001,263,676 wei ≤ cap. Evidence:
`evidence/full-stack-redeploy/` (PREFLIGHT/RESULT/results.json/verify
script/GRANT_STEP19_S1/HANDLEOPS_S2); record
`deployments/atlantic-full-stack-unit.json`. The plan text below is
the pre-execution record, kept as written.

## 0. Why a redeploy is even on the table

What is live today, stated exactly:

| Deployment | Scope enforcement | S1-02/03/04 | Defender / reservation | Streams |
|---|---|---|---|---|
| Singleton paymaster `0x1CD0503bacfa3De01239C38987308c718A67e50E` | scope-blind (pre-fix bytecode, pointers frozen while funded) | no | yes / yes | OFF |
| Per-policy unit paymaster `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` | scope-blind (same) | no | yes / yes | OFF |
| Scoped-enforcement proof unit paymaster `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` | **per-operation, live** (registry `0x45fE53C26ded609f1F8d240270d303e99555096e`, SA `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, deposit 0.045 PHRS, `isLive=true`) | **no — deployed from pre-fix pinned `4b6de87`** | **address(0) / address(0) by design** | OFF |

At plan time, no single live deployment carried (a) per-operation scope
enforcement, (b) the S1-02 reservation authorization gate, S1-03
expired-grant merge, and S1-04 pre-signed-grant revocation, and
(c) the defender + reservation production topology together. The
repo contracts at HEAD carry all three. This plan costs deploying
them as **one new full unit alongside** the existing deployments
(singleton/unit/proof unit untouched — their evidence stays intact).

## 1. Measured cost (offline rehearsal, reproducible)

`tests/security/RedeployReadinessGas.t.sol` executes the exact
19-step sequence below against the pinned real EntryPoint v0.7.0
runtime etched locally, measuring each step with `gasleft()` deltas
(excluding the 21,000 intrinsic + calldata a live tx also pays).
Run it with:

```
forge test --match-contract RedeployReadinessGasTest -vv
```

Measured at HEAD `965bdc4` (forge 1.10.1, solc 0.8.24):

| # | Transaction | Measured gas |
|---|---|---:|
| 1 | CREATE2 `GasPassPaymasterLib` (23,247 B) | 5,114,960 |
| 2 | CREATE `GasPassRegistry` (18,078 B; S1-03 included) | 4,031,510 |
| 3 | CREATE `ScopedAuthorization` (9,503 B; S1-04 included) | 2,204,149 |
| 4 | `registry.setScopedAuthorization(SA)` | 55,758 |
| 5 | CREATE `SelfDefendingController` (11,365 B, bound to previewed policyId) | 2,625,010 |
| 6 | CREATE `GasPassPaymaster` (23,719 B, EIP-170 margin **857 B**) | 5,411,063 |
| 7 | CREATE `SponsorshipReservation` (10,358 B; S1-02 included) | 2,386,882 |
| 8 | `paymaster.setReservation(reservation)` | 57,655 |
| 9 | `reservation.setReserver(reserver, true)` | 57,155 |
| 10 | `registry.createPolicy` (`requiresReservation=true`, narrow allowlist) | 422,482 |
| 11 | `paymaster.setFeeCeiling(5 gwei)` | 54,365 |
| 12 | `defender.setSpendRateWindow(3600)` | 54,598 |
| 13 | `defender.setGlobalSpendCap(cap)` (derived, see §3) | 52,127 |
| 14 | `defender.setSpendRateThreshold(threshold)` (derived) | 78,992 |
| 15 | `paymaster.setPolicyAllowed(policyId, true)` (binds + freezes pointers) | 157,777 |
| 16 | Transfer funding → paymaster | 32,673 |
| 17 | `paymaster.fundPolicy(policyId, funding)` (funding gate checked first) | 214,749 |
| 18 | `registry.activatePolicy(policyId)` | 106,047 |
| 19 | `SA.registerAuthorization(grant, sponsorSig)` | 262,933 |
| | **Total measured (ex-intrinsic/calldata)** | **23,380,885** |
| | Total + 21,000 intrinsic × 19 | 23,779,885 |

Calibration against the proof unit's live receipts (same measurement
method family): the fork dry-run estimated 17,411,819 and live used
17,411,603 (Δ −216). Individual steps here run slightly above their
live counterparts (test-harness CALL overhead, e.g.
`setScopedAuthorization` measured 55,758 vs 50,590 live total), while
live adds intrinsic + initcode calldata. Honest live estimate:
**23.4–24.2M gas ⇒ 0.0234–0.0242 PHRS at the 1 gwei Atlantic base
fee** (type-2, maxFee 2 gwei, priority 1 wei — the proven tx shape;
never the `eth_gasPrice` 10 gwei suggestion). If the base fee moves,
gas cost scales linearly; re-read it immediately before any approval
is acted on.

Runtime sizes (EIP-170 limit 24,576 B; gated in CI by
`scripts/check-contract-sizes.mjs`): paymaster 23,719 B (margin
857 B — WARN), lib 23,247 B (1,329 B), registry 18,078 B (6,498 B),
SA 9,503 B, defender 11,365 B, reservation 10,358 B. QuotaEngine
(23,856 B, margin 720 B) is **not** part of this unit
(advisory-only, LIMITATIONS #3).

Not reused, deliberately: the proof unit's lib
`0x387c14405fb61e42379abd7e9273cc50e78c9160`. Its runtime is the
same size but not byte-identical to the HEAD build (metadata hash
moved with the source set), so linking against it would deploy a
combination that was never built or tested as a unit — the same
reason option (d2) was rejected in
`evidence/scoped-authorization-deploy/PLAN_AND_BLOCKER.md`. The
existing GasPassNFT can be reused by pointer
(`registry.setEntitlementToken`, one extra ~55k-gas tx) if an
entitlement token is ever needed; the costed policy needs none
(`entitlementTokenId = 0`).

## 2. Gaps that must close before anyone broadcasts

- **G-1: CLOSED in code + tests (2026-12-12, branch
  `improve-az2/s3-deploy-script`); NOT executed live.**
  `scripts/DeployFullStackUnit.s.sol` is now the executable form of
  the §1 sequence: fresh registry + ScopedAuthorization deployed and
  wired (`registry.setScopedAuthorization`, step 4) + defender +
  paymaster + reservation, streams OFF enforced, policy with
  `requiresReservation = true`, derived defender cap/threshold,
  gated `fundPolicy`, activation, and optional step-19 grant
  registration when a sponsor signature is supplied (signing remains
  a separate approval, G-2). Predicted CREATE addresses are derived
  from the operator's starting nonce (`predictAddresses`), logged
  before broadcast, and enforced: an occupied predicted address or
  any deployed-vs-predicted mismatch stops the procedure, as do
  streams-on, unnamed sponsor/user/reserver, empty allowlist,
  funding above the declared outlay cap, partial reuse, and a reuse
  registry whose SA pointer disagrees. Rehearsal:
  `tests/security/DeployFullStackUnit.t.sol` (15 tests: funded/live
  end-state wiring, deploy-only stop, reuse-run funding + grant
  registration with scope discrimination, prediction derivation vs
  `vm.computeCreateAddress`, and every stop condition) against the
  pinned EntryPoint fixture — nothing deployed, no tx, no spend.
  `DeployGasPass` / `DeployPerPolicyUnit` are unchanged (backward
  compatible; neither wires SA — use the new script for a fresh
  full-stack unit). Remaining before any live run: owner approval
  with cap + wallet (G-2/G-3 identities and policy parameters), a
  fork dry-run of the pinned script diffed against §1, and the §5
  verifier. Hand-typed transactions remain not acceptable.
- **G-2: reserver + sponsor + user identities** for the new unit
  must be named by the owner (the rehearsal uses throwaway
  addresses). The grant's sponsor signature is a signing action —
  separate approval.
- **G-3: policy parameters** (target/selector allowlist, caps,
  budget, expiry) are owner decisions; the rehearsal's values
  (maxSpendPerTx 0.01, perUserCap 0.05, sponsorBudget 1 PHRS,
  maxGasPerTx 500,000, feeCeiling 5 gwei) are placeholders shaped
  like the proof unit, not recommendations.
- **G-4: deployment record + docs sweep** (`deployments/…json`,
  LIMITATIONS #13/#14, README, THREAT_MODEL T-04, evidence index,
  bundle mirrors + manifest) must land in the same change as any
  live deploy, with the singleton/unit/proof-unit records untouched.

## 3. Funding, residual H, and wallet arithmetic

Funding amount costed: **0.1 PHRS** into the EntryPoint deposit via
`fundPolicy` (the gated path — usable here because a configured
defender exists, unlike the proof unit's legacy
`depositToEntryPoint`).

- Funding-gate derivation at 0.1 PHRS (rehearsal output): holdback
  = worstPrime + masking bound 0.0603 = 0.070753 PHRS, so the
  derived defender `globalSpendCap` C_p = **0.029247 PHRS** and
  spend-rate threshold T_p = 6,499,333,333,333 wei. Minimum viable
  funding is just above the 0.070753 holdback; at 0.075 PHRS the
  usable cap would be ~0.004 PHRS — too thin to prove anything.
  0.1 PHRS is the smallest round amount with a meaningful cap.
- Permanently locked residual **H = 0.0406286 PHRS** (D-9) is inside
  the deposit: maximum withdrawable is deposit − reserved − H, so
  of the 0.1 PHRS, at most ~0.0594 PHRS can ever come back. This is
  a sunk cost of the unit, accepted per D-9, stated before approval.
- Total outlay estimate: gas 0.0234–0.0242 + funding 0.1 =
  **0.1234–0.1242 PHRS**. Suggested hard cap if the owner proceeds:
  **0.13 PHRS total outlay**, wallet floor 0.012 PHRS preserved,
  stop on any failed tx, no retries without re-approval.
- Wallets at last record (2026-12-11 night; **re-read live before
  acting — these are not current balances**): wallet A
  `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` 0.014432284 PHRS,
  nonce 74; wallet D `0xa072c6113B684208d13Fa257b9a732d4a710d0cD`
  ~1.944979 PHRS. Wallet D alone covers the cap ~15×; wallet A
  would need a top-up of ≥ ~0.12 PHRS (outlay + floor − balance)
  from D — itself a transaction needing approval. Deploying from D
  directly changes the admin/owner identity of every contract and
  is an owner decision, not a shortcut.

## 4. Exact live sequence (if approved)

Preconditions: pinned commit = the rehearsed HEAD (or re-rehearse),
fork/anvil dry-run of the final script diffed against §1, base fee
re-read, wallet balances/nonces re-read, cap + floor + stop rules
restated in the approval.

Transactions 1–19 exactly as tabled in §1, from one operator wallet,
sequential nonces, each receipt checked status 1 before the next is
sent. Address predictions (CREATE nonce-derived; lib CREATE2) are
computed and recorded before broadcast, as was done for the proof
unit. The grant (step 19) is registered only after activation, and
the user receives **no** registry `authorizeUser` — the scoped grant
must remain the only authorization source or the scope proof is
void (OR semantics).

Abort conditions: any tx status 0; any read-back mismatch (defender
preview binding, wiring pointers, derived cap/threshold, deposit);
base fee above the approved assumption; cumulative spend reaching
the cap. A partially deployed unit holds no deposit until step 16,
so aborting before funding strands only gas.

## 5. Verification checklist (read-only, after any live run)

Mirror of the proof-unit verification
(`evidence/scoped-authorization-deploy/scripts/verify-scoped-stack.py`,
25/25) extended for the full topology — write the new verifier
before deploying, not after:

1. Code sizes + sha256 for all eight contracts match HEAD artifacts.
2. Wiring: `registry.scopedAuthorization() == SA`,
   `SA.registry()/entryPoint()`, `paymaster.registry()/defender()/
   reservation()`, `paymaster.streamController() == address(0)`
   (streams OFF), `reservation.paymaster()/registry()`,
   `defender.registry()/policyId() == bound policyId`.
3. `paymaster.feeCeiling() == 5 gwei`, `allowedPolicies == true`,
   `boundPolicyId == policyId`, policy ACTIVE, `requiresReservation
   == true`, reserver authorised.
4. Defender params equal the derived C_p/T_p/window; caps are ON
   (non-zero) — this is also the proven R-23 cumulative bound
   mechanism (see §7).
5. `paymaster.isLive() == true`, `getDeposit() == funding`,
   `fundingSnapshot == funding`.
6. Scope discrimination via `eth_call`: in-scope
   `getAuthorizationForCalls` true; out-of-scope target, selector,
   mixed batch, empty list all false; `evaluateSponsorship` mirrors;
   `validatePaymasterUserOp` from the EntryPoint reverts
   `UserNotAuthorized` out-of-scope and succeeds in-scope.
7. S1-02/03/04 spot checks via `eth_call`/simulation: unauthorized
   `reserve()` reverts; expired-registry + valid-scoped merge;
   pre-revoked pair cannot be re-registered by a relayer.
8. Singleton/unit/proof-unit deposits and `isLive` unchanged.
9. Wallet balance reconciles wei-exactly against the 19 receipts;
   total outlay vs cap stated.

## 6. Sponsored UserOp proof through the new unit (separate approval)

No sponsored UserOp has ever run through a scoped-enforcement unit
(proof unit: validation-path `eth_call`s only). Closing that gap
needs its own approval because it needs account signing:

- Shape: one in-scope op (ReferenceApp `run(1)`-class target call)
  through the new unit with a mandatory reservation
  (`reserve` → `handleOps` → settlement), plus optionally one
  out-of-scope op expected to fail validation (no charge).
- Cost estimate from live precedent: Option A real target call cost
  534,051 gwei actualGasCost, net spend 0.000599 PHRS; reservation
  adds reserve/release gas. Budget **≤0.001 PHRS** for the proof,
  drawn from the unit deposit (sponsor) + operator tx gas.
- Evidence bar: prediction file before, receipts + I1 wei-exact
  reconciliation after, deviation disclosure — same kata format as
  `evidence/live-target-call/`. No bundler claim (direct
  `handleOps` only, LIMITATIONS #4/#6 unchanged).

## 7. What this redeploy does NOT fix

- **R-23 stays OPEN.** Streams remain OFF (`streamController =
  address(0)`); the cumulative-loss exposure in the
  pause/cancel/revoke fallback path is unchanged in mechanism and
  now precisely characterised by tests (LIMITATIONS #1): each
  fallback episode settles base-only, recorded, consuming zero
  stream quota, repeatable without limit — 6 post-cancel ops at
  100 gwei charged 0.285 ether against 0.1 ether of forfeited
  accrual in the rig. The bounds are policy caps, the deposit, and
  — when configured, as this unit's funding gate does — the
  defender `globalSpendCap` (proven to stop repetition:
  `test_R23_defenderCap_boundsCumulativeFallbackLoss`). Configuring
  caps is mitigation, not closure.
- Singleton/unit remain scope-blind; dedicate-one-policy-per-scope
  remains their mitigation. Migrating their policies is a separate
  owner decision.
- No external audit exists before or after; agent audits only
  (LIMITATIONS #8).
- Dependency status: see §8 — the vitest major upgrade has landed
  (vitest 4.1.12, tinypool removed); the only remaining OSV finding
  is the transitive OZ 3.4.2-solc-0.7 dev copy.

## 8. Dependency audit status (honest, 2026-12-12)

`npm audit` still returns **403 policy_denied** from this
environment's registry proxy (reproduced 2026-12-12 in `sdk/`:
`POST https://registry.npmjs.org/-/npm/v1/security/audits/quick not
permitted by policy`) — that is an environment restriction, not a
clean result. Alternatives run instead:

- **OSV database batch query** (`api.osv.dev/v1/querybatch`, the
  osv-scanner data source; osv-scanner binary is not installed) over
  all 206 unique name+version pairs in `app/package-lock.json` +
  `sdk/package-lock.json`: **4 packages with known vulnerabilities,
  all dev-only, all in `sdk/`; `app/` lockfile clean by this check.**
  - `vitest` 3.2.7 + `@vitest/mocker` 3.2.7 — GHSA-82fw-gwwq-j7x9
    (MODERATE, path traversal / arbitrary file read via redirect
    mock) and GHSA-qxg6-89mg-rqv8 (MODERATE, code injection via
    unauthenticated manual mock registration). Fixed only in
    4.1.12 / 5.0.3; the 3.x line gets no backport. Exposure: local
    dev/test server surface only; vitest is not shipped in the SDK
    build or the dashboard bundle. **FIXED 2026-12-12** by the
    gated major upgrade to vitest ^4.1.12 (resolved 4.1.12,
    `@vitest/*` 4.1.12, transitive vite 8.4.2; `poolOptions`
    single-fork migrated to `maxWorkers: 1`): full SDK suite
    315/315 (19 files), typecheck + examples typecheck + build,
    all three examples, clean `npm ci`, and judge-repro PASS
    (130 curated tests) re-run exact.
  - `tinypool` 1.1.1 (transitive via vitest) — GHSA-5gmw-xhrv-c9v3
    and GHSA-85c8-ppgw-ccpr (both CRITICAL, prototype-pollution
    gadget to RCE in worker options). **FIXED 2026-12-12**: vitest
    4 drops tinypool, so it is absent from the resolved tree
    entirely (not merely bumped). Dev/test only.
  - `@openzeppelin/contracts` 3.4.2-solc-0.7 (transitive via
    `@uniswap/v3-periphery` under `@account-abstraction/contracts`,
    dev) — 5 advisories (1 CRITICAL TimelockController
    GHSA-fg47-3c2x-m2wr, 1 HIGH, 3 MODERATE). These are Solidity
    library sources in `node_modules`; GasPass contracts compile
    against the pinned OZ submodule, never this copy, and nothing
    deploys it. Risk is confusion, not execution; removing the
    account-abstraction dev dependency or overriding the transitive
    copy is a cleanup candidate, owner-gated.
- **OSV re-query after the vitest upgrade (2026-12-12):** same
  `api.osv.dev/v1/querybatch` method over both lockfiles, 232
  unique name+version pairs (sdk 123, app 133; the combined count
  rose from 206 because vite 8/rolldown/lightningcss platform
  packages no longer overlap the app tree): **exactly 1 vulnerable
  package remains** — `@openzeppelin/contracts` 3.4.2-solc-0.7
  (sdk, dev, transitive; GHSA-7grf-83vw-6f5x, GHSA-88g8-f5mf-f5rj,
  GHSA-9c22-pwxw-p6hx, GHSA-fg47-3c2x-m2wr, GHSA-mx2q-35m2-x2rh).
  App lockfile unchanged (byte-identical) and clean by this check.
  `npm audit` still returns 403 policy_denied in this environment
  (reproduced after the upgrade) — still not a pass.
- **Lockfile inspection:** app 134 packages / sdk 124 packages
  (post-upgrade; 127 before), all
  resolved from `registry.npmjs.org`, all with integrity hashes;
  install scripts only in `esbuild` + `fsevents` (both expected).
  Production dependency surface is small (app: react, react-dom,
  viem, fontsource; sdk: viem only).
- **Dependabot** (`.github/dependabot.yml`): weekly npm (app, sdk)
  + github-actions, reviewed PRs, never auto-merged — verified
  present and correctly scoped. Whether Dependabot alerts are
  enabled on the GitHub repo cannot be verified from here.
- Not run: slither/solhint (not installed), osv-scanner binary,
  `npm audit` (403 above). **No "dependencies clean" claim is made.**

## 9. Decision asked of the owner (when ready)

One of: (a) approve the full-stack redeploy at cap 0.13 PHRS +
funding 0.1 PHRS + D→A top-up (G-1 script work done, above); (b) approve
only the cheaper handleOps proof on the existing proof unit
(≤0.001 PHRS, separate signing approval) and defer the redeploy;
(c) defer both and submit with LIMITATIONS #13/#14 as written.
Until then: no deploy, no spend, no signing.
