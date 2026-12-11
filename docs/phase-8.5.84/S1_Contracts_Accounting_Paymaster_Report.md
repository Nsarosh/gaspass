# S1 Report — GasPass Phase 8.5.84 (Phases 2, 3, 4)

Sergeant 1: smart-contract security, sponsorship/accounting integrity,
paymaster/UserOperation reliability. Worktree
`~/workspace/8577-nemotron-audit/worktree`, branch
`phase-8577-nemotron-audit`, HEAD verified
`c5ca41e767ce5220f470d1e3f1ebe9ad6b2ed24b` before editing. No commit made.
Packaging leftover verified untouched before and after (modified
`EVIDENCE_PACK_INDEX.md`, `SUBMISSION_README.md`; untracked
`FINAL_SUBMISSION_SUMMARY.md`, two `app/docs/screenshots/final-*.png`,
`submission-bundle/`). Edits confined to `contracts/**` and one new
contract test file. (Other sergeants' concurrent `app/`/`sdk/` edits in
the same worktree are not mine and were not touched.)

Owner decisions preserved: MED-1 B-1:1 bound accepted; QuotaEngine
fully-configured case advisory-only (no stipend/CH-48 weakening); R-23
OPEN disclosed; historical Atlantic chain 688689 / deployment commit
91998ce / VerifyDeployment 24/0/0 / op2-op3 I1 wei-exact not
misrepresented (not re-verified live in this phase — no chain access
used).

## Architecture notes (scope)

- **Registry** (`GasPassRegistry` + `SponsorshipPolicyLib`): admin-only
  policy creation, sponsor-or-admin lifecycle, 1:1 paymaster binding
  never released, loosening updates require PAUSED (DRAFT exempt),
  FG-7 cap-removal-to-zero blocked while funded. Spend ledgers
  monotonic, written only by the bound paymaster (`recordSpend`,
  `recordStreamDailySpend`); stored day/hour/window epochs (no
  validation TIMESTAMP). Scoped-auth and quota-engine pointers are
  admin-swappable (trusted-pointer design, evented).
- **Paymaster + Lib**: ERC-4337 v0.7 `validatePaymasterUserOp` (view,
  11 checks: pause/defender halt, EntryPoint caller, policy
  active/bound/allowlisted, authorization, entitlement, target/selector
  allowlist, gas bound + component caps + pm gas floors, two-sided
  funding-ledger check, quota/daily/budget/rate, mandatory reservation,
  attributable-float cap) and `postOp` (EntryPoint-only, nonReentrant,
  settled-mark idempotency, stream-first split, registry/defender/
  reservation reporting best-effort with loud events, funding-ledger
  exact-charge reconstruction). All validation/postOp external reads
  gas-stipended (CH-46/CH-48). Custody-structural withdrawals
  (recipient derived, never caller-supplied), float-gated.
- **Streams** (`GasStreamController`): checkpointed accrual (validation
  TIMESTAMP-free), pause/cancel semantics with D2-P/D2-C/D2-R narrow
  fallbacks in lib `debitStream`, codehash-pinned controller,
  `onlyPolicyPaymaster` debit gate, wiring check in lib (controller
  registry binding, inactive, spender, existence, stream policy —
  and now stream user, S1-8584-2).
- **Reservations** (`SponsorshipReservation`): one reservation per
  userOpHash ever (replay-proof), TTL ≤ 1h, live-count cap 10,
  budget/daily mirroring, linked-stream ownership, two-leg settle gate.
- **QuotaEngine**: hierarchical caps, reservation-time cap bitmap +
  sponsor snapshot (QE-1), saturating uncommit, `SettledExceedsReserved`
  (QE-14), `resyncPolicySponsor` (QE-5), dead admin role removed
  (QE-16) — all verified present in code. Advisory-only when fully
  configured (documented deadlock; not changed).
- **ScopedAuthorization**: EIP-712, domain-separated, nonce-consumed,
  subset-of-policy at registration, `GrantReplaced` old nonce/expiry
  (SA-5) verified present. Grant target/selector not re-checked per-op
  (documented in AUTHORIZATION_SPEC §3 — cross-product allowlist
  semantics, 8.5-LOW-9).
- **Defender** (`SelfDefendingController`): per-policy bound id,
  write gate bound-policy-only (CH-42), halt/pause/breaker, global cap
  reads bound policy's spent, QE consult fail-closed.
- **NFT / TrustRegistry / S3F1 pin**: ERC-1155 entitlement (admin
  per-token pause/expiry/transferability, holder-or-admin burn);
  trust registry is advisory (not wired into validation); S3F1 file is
  an isolated prototype, not imported by production contracts.

Prior-claim verification: paymaster runtime **23,520 B** reproduced
(`forge build --sizes`, margin 1,056 B) before and after my edits
(lib-only change). Realistic QuotaEngine `check()` measured **57,109**
gas after my edits (claim 57,087; +22 from bytecode layout, margin
2,891 vs 60k stipend — conclusion unchanged). QE-1/QE-5/QE-14/QE-16/
SA-5 code verified present; their regression suites pass (below).

## Findings

| ID | Severity | Type | Title | Status |
|---|---|---|---|---|
| S1-8584-1 | MEDIUM | confirmed vulnerability (governance bypass) | Component-cap zeroing classified as tightening in `isLoosening` | **FIXED** |
| S1-8584-2 | MEDIUM | confirmed vulnerability (cross-user accounting) | Stream user not checked at validation — another user's stream quota funds ops | **FIXED** |
| S1-8584-3 | LOW | design weakness / gas griefing | Allowlist duplicate expansion on ACTIVE policy classified as tightening | **FIXED** (with -1) |
| S1-8584-4 | LOW | missing input validation | QuotaEngine zero-amount/zero-user reservations; zero reserver/consumer | **FIXED** |
| S1-8584-5 | MEDIUM | potential risk (misconfiguration) | Defender `checkQuota`/`checkRateLimit` accept foreign policyId | DEFERRED (rationale below) |
| S1-8584-6 | INFORMATIONAL | improvement opportunity | Scoped grant target/selector not enforced per-op; cross-product allowlist | Documented pre-existing; no change |

### S1-8584-1 — Component-cap zeroing bypasses PAUSED gate (MEDIUM, confirmed)

- **Where:** `contracts/SponsorshipPolicy.sol` `isLoosening`;
  enforcement in `GasPassPaymaster._checkGasBoundAndCost`
  (`cap == 0 ? maxGasPerTx : cap`).
- **Root cause:** `isLoosening` compared raw component caps, but
  0 means "use `maxGasPerTx`" at validation. Zeroing an explicit
  100k call/verification/preVerification cap widens the effective cap
  to `maxGasPerTx` (e.g. 500k) yet compared as `0 > 100k = false` —
  tightening — so a sponsor-or-admin could widen per-component gas
  allocation on an ACTIVE, funded policy without pausing.
  Conversely 0 → explicit-equal-to-effective was false-positive
  loosening.
- **Prerequisites:** sponsor or registry admin (policy manager).
  Total `maxGasPerTx` and `maxSpendPerTx` still bound exposure, hence
  MEDIUM not HIGH: the bypass defeats the pause-before-loosening
  governance invariant, not the hard caps.
- **Evidence:** new tests failed pre-fix
  (`test_componentCapZeroingIsLoosening`,
  `test_componentCapZeroToExplicitSameEffectiveIsNotLoosening`),
  pass post-fix.
- **Fix:** compare effective component caps
  (`_effectiveComponentCap(cap, maxGasPerTx)`).

### S1-8584-2 — Stream belongs to another user (MEDIUM, confirmed)

- **Where:** `contracts/GasPassPaymasterLib.sol`
  `_streamWiringStatus` (validation + advisory share it).
- **Root cause:** the 8.5.55 stream-link check verified the stream's
  `policyId` but not its `user`. `setStream` (owner-only; also
  permitted over a cancelled link while live) can link user B's stream
  under (policy, user A); validation then counts B's accrued quota
  for A and `postOp` debits B's stream, because
  `spendFromStream` gates only on the policy's paymaster.
- **Prerequisites:** paymaster-owner mislink or compromised owner key
  (owner already holds pause/config power, but not a legitimate path
  to spend one user's stream quota on another). Cross-user quota
  confusion / accounting-integrity break; deposit exposure still
  bounded by policy caps.
- **Evidence:** `test_streamForAnotherUser_validationReverts` —
  pre-fix validation succeeded (no revert); post-fix reverts
  `StreamUserMismatch(streamId, streamUser, user)`.
- **Fix:** `_streamPolicyId` → `_streamPolicyAndUser` decodes both
  leading `getStream` words (policyId, user; short returndata fails
  closed), wiring status gains appended `StreamUserMismatch`
  (existing enum values unchanged), `_requireStreamWiring` reverts
  the new error. Placement after inactive read preserved: cancelled/
  paused mismatched links still settle base-only (pinned stream 0).
  Lib +258 B (22,535 → 22,793 B, margin 1,783 B); paymaster
  unchanged 23,520 B. No interface/protocol change.

### S1-8584-3 — Allowlist duplicate expansion (LOW, fixed with -1)

`_isSubset` membership alone let a sponsor replace
`allowedTargets=[T]` with `[T,T,T,…]` on an ACTIVE policy
("tightening"), growing the validation allowlist loop without bound
(validation gas griefing / DoS against the 300k floor).
Fix: allowlist length growth is loosening. Evidence:
`test_allowlistDuplicateExpansionIsLoosening` failed pre-fix, passes
post-fix. Residual: initial allowlist size at creation is admin-chosen
and unbounded — admin self-DoS only, not changed.

### S1-8584-4 — QuotaEngine input validation (LOW, fixed)

`reserve()` accepted `amount == 0` and `user == address(0)`: commits
nothing, consumes a live-reservation/concurrency slot, permanently
burns the reservation id (reserver/sponsor/admin griefing).
`setReserver`/`setConsumer` accepted `address(0)`. Fix: `ZeroAmount`
error + `ZeroAddress` checks, mirroring
`SponsorshipReservation.reserve`. Evidence:
`test_quotaEngineReserveRejectsZeroAmountAndZeroUser` failed pre-fix,
passes post-fix with exact selectors.

### S1-8584-5 — Defender checks accept foreign policyId (MEDIUM, DEFERRED)

`checkQuota(policyId,…)` / `checkRateLimit(policyId,…)` do not require
`policyId == defender.policyId` (the write paths do, CH-42). A
paymaster miswired to another policy's defender would validate against
that defender's halt state, quota-engine pointer and (via
`checkGlobalCaps`, which takes no policyId) global cap, while postOp
reporting to it reverts `NotBoundPolicy` (caught, loud event).
Reproduced during this audit (foreign-policy `checkQuota` returned
true; test removed when deferring). **Why deferred, not fixed here:**
deployment verification already checks `defender.policyId` against the
bound policy (Phase8548Sergeant2M4 B-01), so the miswire is caught
pre-live; and the shared-defender test harness
(`freshPaymaster()` reuses the first policy's defender for fresh units)
encodes the old behaviour across many suites — flipping the check
requires a harness migration (per-unit defenders everywhere) that is
out of proportion for this phase and risks masking real regressions in
the 56-failure baseline. Recommended follow-up: add
`if (policyId != policyId_bound) return false;` to both checks +
harness migration as its own change. `checkGlobalCaps` cannot be
fixed the same way without an interface change (no policyId argument);
the paymaster-side wiring check is the correct layer for that leg.

### S1-8584-6 — Cross-product allowlist / scoped-grant scope (INFO)

Target and selector lists are independent (any allowed selector on any
allowed target, 8.5-LOW-9), and a scoped grant's target/selector are
subset-checked only at registration, not per-op. A sponsor who
allowlists a forwarding/`execute`-shaped selector on any target, or
signs a narrow grant, gets wider effective scope than the pair
suggests. Documented in AUTHORIZATION_SPEC; changing to paired
allowlists is a protocol/interface change needing owner decision.
No change made. Operators must never allowlist generic
execute/forward selectors.

## Areas checked, no new finding

Access control on every production contract's external surface;
reentrancy (guards + CEI + settled-mark before external calls);
overflow (checked math, saturating adds where views must not panic);
replay/nonce (EntryPoint nonce, reservation id single-use, scoped
nonce consumption, defender markUsed allowlist); signatures (OZ
ECDSA/EIP712, malleability reverts); unbounded loops (allowlist loops
— see -3; batch extraction bounded by declared gas; rate buckets
bounded ≤1 day); unsafe external calls (stipended try/catch
throughout validation/postOp, code-length guards, codehash pin);
accounting invariants (reserved vs spent, double-settle guards in
both reservation ledgers + paymaster settled mark, expired
reservation handling + validUntil clamp, stream/base split
conservation, daily-ledger stream portion, float/withdrawal min
gate, custody derivation); malformed paymasterData (length, zero
validUntil, wrong paymaster), gas floors, fee ceiling in funding
gate, ERC-4337 v0.7 context formats. Tests passing was not treated
as proof; each fix above was reproduced failing first.

## Tests

New file `tests/regression/S1Phase8584.t.sol` (5 new tests; inherits
21 Phase8518 tests, so the file reports 26):

- Pre-fix: **6 failed / 21 passed** (the 5 new tests, with the
  component-cap test split in two, plus the since-removed defender
  repro) — every finding reproduced by execution.
- Post-fix: **26 passed / 0 failed / 0 skipped**.
  `forge test --match-path tests/regression/S1Phase8584.t.sol`
- Targeted: `forge test --match-contract
  'SponsorshipPolicyTest|QuotaEngineTest|S2StreamLinkTest'` —
  **104 passed / 0 failed / 0 skipped** (includes inherited suites).
- Realistic QE check: `test_gas_check_realisticFitsStipend` PASS,
  **57,109 gas** (< 60,000 stipend).
- Sizes: `forge build --sizes` — GasPassPaymaster **23,520 B**
  (margin 1,056), GasPassPaymasterLib **22,793 B** (margin 1,783),
  QuotaEngine **23,856 B** (margin 720).
- **Full suite:** `RAYON_NUM_THREADS=1 forge test` —
  **1,469 passed / 56 failed / 2 skipped (1,527 total, 104 suites)**.
  Against the supplied baseline 1,443/56/2 (1,501): exactly +26
  passed / +26 total (my new file incl. inherited tests), failing
  count unchanged at 56, and no failure names any new test. Failing
  set was not mechanically diffed against a baseline log (none
  supplied in-tree); count + delta arithmetic is exact, and the 56
  are the known baseline failures. Exit code 1 due to those 56 —
  not hidden.

## Files changed (mine)

```
contracts/GasPassPaymasterLib.sol | 52 ++++-
contracts/QuotaEngine.sol         | 10 +
contracts/SponsorshipPolicy.sol   | 35 +++-
3 files changed, 86 insertions(+), 11 deletions(-)
?? tests/regression/S1Phase8584.t.sol (new)
```

No commit, no staging, packaging leftover untouched, main repo
untouched, no deployment/submission/spending/wallet/Box use.

## Residual / deferred risks

- S1-8584-5 defender foreign-policy checks (above) — follow-up with
  harness migration.
- R-23 OPEN (owner-disclosed); MED-1 B-1:1 accepted; QuotaEngine
  fully-configured advisory-only deadlock stands by owner decision.
- Cross-product allowlist / scoped-grant per-op scope (S1-8584-6).
- Best-effort postOp reporting: a failing registry `recordSpend`
  (loud `SpendRecordFailed`) leaves quota/budget ledgers unrecorded
  while funding/defender ledgers move — pre-existing design,
  bounded by defender global cap + attributable float; monitor must
  key on the event.
- Validation-vs-inclusion race for unreserved ops remains bounded by
  (N−1) × maxSpendPerTx (documented, mandatory-reservation policies
  close it).
- Static analysis (slither/solhint) not run — not installed; gap
  recorded, same as prior phase.
