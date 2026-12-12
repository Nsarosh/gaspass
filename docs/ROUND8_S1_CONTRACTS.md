# Round 8 — Sergeant 1: contracts (timelock/multisig readiness, defender foreign-policy, allowlist scope)

Base: `a9e4021` (origin/main, Round 7 integration; Foundry 1,869,
SDK 488, app 1,065, npm 0.1.4). Branch `10h-r8-s1`, worktree
`worktree-10h-r8-s1`. Local only: no form submit, no email, no
spending, no deployment. Owner approval covered code/edit/commit.

## 1. Defender foreign-policy checks — deferred S1-8584-5 closed

`SelfDefendingController.checkQuota` / `checkRateLimit` accepted any
`policyId`, unlike the write paths (`NotBoundPolicy`, CH-42). A
paymaster miswired to another policy's defender validated against
that defender's halt state, quota-engine pointer and attempt ledger,
while postOp reporting reverted. Both checks now return `false` for
every id but the defender's immutable bound `policyId` (parameter
renamed `policyId_` so it no longer shadows the immutable; the guard
runs before the quota-engine consult). No interface change:
`checkGlobalCaps` already read only the bound policy, and the
monitoring views (`getFailureRate`/`getAttempts`) truthfully read 0
for foreign ids because the write paths were already bound.

Layered defence, stated honestly: a *funded* miswired unit already
failed closed at the funding-ledger surplus check (rebaseline
prechecks refuse a defender bound to another policy). The guard
closes the remaining surface — direct/advisory checks and any future
wiring that reaches the defender first — and makes the read paths
consistent with the write paths.

Evidence: `tests/security/Round8S1Contracts.t.sol` — foreign
`checkQuota`/`checkRateLimit` deny, bound policy admits (control),
zero/unknown deny, composed miswired unit sponsors nothing
(`UnaccountedSurplus` pinned exactly).

## 2. Allowlist scope hardening (local, no protocol change)

`SponsorshipPolicyLib.validate` (registry create + update) accepted
zero targets, the zero (fallback) selector, duplicate entries and
unbounded list lengths, although the SDK already rejected zero /
duplicate entries client-side. On-chain validation now mirrors the
SDK and bounds the per-call validation loop by construction:

- `ZeroAllowedTarget`, `DuplicateAllowedTarget(address)`
- `ZeroAllowedSelector`, `DuplicateAllowedSelector(bytes4)`
- `AllowlistTooLarge(targets, selectors)` above 64 + 64 entries
  (live policies use 1 + 1; worst-case scan is 128 comparisons per
  decoded call)

Cross-product semantics (any allowed selector on any allowed
target, 8.5-LOW-9) are deliberately unchanged: paired allowlists
are a protocol/interface decision for the owner, and scoped grants
already bind a signed (target, selector) pair per operation.
Operators must still never allowlist generic execute/forward
selectors on a target that forwards.

Evidence: same test file — each rejection with its exact selector,
64 + 64 boundary accepted, update-path duplicate rejected.

## 3. Timelock / multisig readiness tests

Ten tests added to `tests/regression/Phase8565S3Timelock.t.sol`
(29 → 39, all passing) covering operational readiness beyond the
7-step wiring proof, against the real OpenZeppelin
`TimelockController` and the 2-of-3 mock multisig:

- batch schedule/execute, early-execute revert, stranger executes
  after delay (open executor)
- batch failure is atomic and the op stays Ready
- predecessor chain (`TimelockUnexecutedPredecessor`)
- `updateDelay` only through the timelock itself; a raised delay
  binds subsequent schedules immediately
- proposer rotation through timelocked grant/revoke ops; direct
  `grantRole` reverts for everyone (self-admin only)
- duplicate schedule and double execute revert
- cancel → execute reverts; same-salt reschedule after cancel works
  after a fresh full delay (recovery path)
- value-bearing op: insufficient balance reverts and stays Ready,
  fund-then-execute moves value exactly
- longer-than-minimum delay waits the full delay
- `verifyRoles` detects executor and delay mismatches exactly

This is readiness evidence only: no multisig or timelock is
deployed, and creating the real multisig remains an owner act
(signer addresses/roles still needed from the owner).

## Harness migration + gas recalibration

The deferred item warned flipping the check required a harness
migration; it did. First full run: 1,827 passed / 64 failed
(1,891 total = 1,869 + 22 new). Migration, all test-side:

- `GasPassHarness.freshPaymaster()` now deploys a per-unit defender
  bound to `previewNextPolicyId()` (production topology) instead of
  reusing the harness defender bound to the first policy; new
  `freshDefender()` helper for explicit-pointer fixtures, applied
  in RemediationAdversarial, ReservationGas, MandatoryReservation,
  Phase858Channels, Phase85Sergeant3, U7FundingLedger and
  GasPassPaymaster unit fixtures. Defender unit tests read the
  unit's own defender via `pm.defender()`.
- 12 R-23 exact-charge constants recalibrated: the guard adds
  exactly 46 gas per sponsored op (two defender checks), observed
  as +46 gwei at 1 gwei on single-op tests and exactly ×3 / ×5 on
  the three-/five-victim bundle tests — the delta is the guard,
  nothing else moved.

All 64 previously failing tests pass after migration, and the
full suite re-run end-to-end is green: **1,891 passed / 0 failed /
0 skipped (119 suites)**. CI exact-green gate raised 1,869 →
1,891 in the same commit, per the gate's own rule. Contract sizes:
paymaster and lib byte-identical to base (24,281 / 24,498 B);
defender +92 B (11,457), registry +527 B (18,794, margin 5,782)
for the inlined allowlist validation.

## Counts

- New tests: 12 (`Round8S1Contracts`) + 10 (timelock readiness)
  = 22; suite total 1,869 → **1,891/0/0**.
