# Native willPay Adapter — GasPassWillPayPolicy (Phase 8.5.97; deployed 2026-12-11)

> **Status: deployed as an own-funded, self-administered policy
> ledger; Decision parity only.** `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. This does **not** claim live native type-0x53 sponsorship through GasPass: payer registration and locked-balance funding in SponsorRegistry are organizer-gated (~200 PROS water level) and were not performed. ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`.
> Boundary checks 6/6 matched prediction (Decision 0 exact-edge; 9
> over-edge shortfall exactly 100,000 wei; 8 at gasLimit 300,001; 9
> zero-budget); consume remaining 0.02 -> 0.01985, settle(false) no
> refund. Deviation disclosed in the evidence: first run stopped after
> deploy (estimate cap), resumed once with adjusted limit, no tx
> failed/resent.

## Why this exists

GasPass's core is an ERC-4337 paymaster (23,520 B as deployed, on Pharos
Atlantic 688689) with defender/registry; QuotaEngine and
ScopedAuthorization are repo contracts not yet deployed/wired on
Atlantic. Pharos also has a native sponsored-transaction path
(type `0x53`), and the challenge's native track is crowded with
willPay-style entries. This adapter brings GasPass's quota discipline —
per-user budgets, selector caps, target allowlist, per-transaction
reserve cap, sponsor-wide global cap, freeze — to that native path, so
the same sponsor policy governs both mechanisms. It is an original
design derived from GasPass quota concepts; no competitor code was used
or consulted.

## Honesty boundaries (read first)

- **"willPay" is GasPass terminology**, meaning "a sponsor is willing to
  pay for this transaction". It is not a published Pharos interface,
  function, RPC method or transaction field
  (`docs/PHAROS_COMPATIBILITY.md` §3, `contracts/ISponsorshipAdapter.sol`).
  `IGasPassWillPayPolicy` is an original, sponsor-style interface
  (read-only check + reserve-consume); it does **not** claim to be an
  official Pharos or ChallengeSponsor interface.
- **Decision-code parity is claimed only where observed live** against
  ChallengeSponsor (`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`;
  evidence in `evidence/challenge-sponsor/`, README "Quota boundaries"):
  `0` Approved, `8` GasLimitTooHigh (gasLimit > 300,000),
  `9` InsufficientBudget. All other codes are GasPass-local extensions
  in the unused 1–6 range and are labelled local in code and below.
  Undocumented upstream codes are never guessed.
- **The adapter holds no funds and pays no gas.** It is a policy gate
  plus accounting ledger. On the native path the payer is the protocol /
  sponsor account; this contract is what a sponsor, its relayer, or
  preflight tooling consults and records against before submitting a
  type-`0x53` transaction.
- **Zero changes to existing production contracts.** Two new files under
  `contracts/native/`, one new test file, this doc, one README section.
  Nothing existing imports the adapter yet.

## Design

### Files

| File | Contents |
|---|---|
| `contracts/native/IGasPassWillPayPolicy.sol` | Original interface + `Decision` struct + parity/local code documentation |
| `contracts/native/GasPassWillPayPolicy.sol` | Implementation: roles, budgets, caps, allowlist, freeze, check/consume/settle |
| `tests/unit/GasPassWillPayPolicy.t.sol` | Boundary-parity, isolation, caps, freeze, adversarial role/overflow tests, fuzz, gas measurement |

### Roles

| Role | Powers |
|---|---|
| Owner (sponsor) | Budgets, caps, allowlist, role assignment, freeze, two-step ownership transfer |
| Operator | `consumeReserve`, `settleReservation` only (e.g. sponsor's relayer). The owner cannot consume/settle without also being an operator — separation is deliberate and tested |
| Guardian | Freeze/unfreeze (global and per-user) only; cannot move budgets — a kill-switch role |

### Policy dimensions

- **Per-user budget** (wei remaining, granted/consumed history kept).
  No grant ⇒ zero remaining ⇒ Decision 9 (fail-closed).
- **Global sponsor budget**: binding cap is
  `min(userRemaining, globalRemaining)`, so over-granting users can
  never over-commit the sponsor. Global remaining only decreases via
  consumption (freeze instead of dialling it down).
- **Per-transaction reserve cap** (`0` = none beyond gas bound/budgets).
- **Per-selector reserve cap**, with an explicit set/unset flag so a cap
  of `0` deliberately blocks a selector entirely.
- **Target allowlist** (deny-by-default when enabled).
- **Freeze**: global and per-user; blocks new consumption, settlement of
  already-consumed reservations still records.

### Reserve semantics (native parity)

Reserve = `gasLimit × maxFeePerGas`, computed with saturating
arithmetic (clamped to `type(uint256).max`, never wraps). The native
path consumes the full reserve upfront and **keeps it even when the
target call reverts** (observed live: boundary tx
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
status 0, quota 0.02 → 0.01985 PROS; control
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
status 1, quota 0.01 → 0.00985 PROS). The adapter models this exactly:
`consumeReserve` deducts before execution and returns a reservation id;
`settleReservation(id, succeeded)` records the outcome into
`consumedOnSuccessTotal` / `consumedOnRevertTotal` and **never refunds**.
There is deliberately no refund function — it would model behaviour the
native path does not have.

### Decision codes and check order

`checkPayment(user, target, selector, gasLimit, maxFeePerGas)` is a pure
view returning an explanation-friendly `Decision`
(`code, reserve, shortfall, userRemaining, globalRemaining,
effectiveCap`). First match wins, in this documented order:

| Order | Code | Meaning | Parity? |
|---|---|---|---|
| 1 | 6 | Invalid request (zero user/target/gasLimit/maxFeePerGas) | local |
| 2 | 1 | Frozen (global or per-user) | local |
| 3 | 8 | GasLimitTooHigh (`gasLimit > 300,000`) | **observed** |
| 4 | 2 | Target not allowlisted (allowlist enabled) | local |
| 5 | 3 | Selector cap exceeded (`shortfall` = reserve − cap) | local |
| 6 | 4 | Per-tx reserve cap exceeded (`shortfall` = reserve − cap) | local |
| 7 | 9 | Insufficient budget, user or global (`shortfall` exact wei) | **observed** |
| 8 | 0 | Approved | **observed** |

Code 5 is left unused so local codes never collide with a future
documented upstream assignment without a deliberate renumber.

Exact-edge behaviour matches the live observations: reserve exactly
equal to remaining budget approves and leaves zero
(100,000 × 200 gwei = 0.02 PROS); +1 wei on the fee rejects with
Decision 9 and shortfall exactly 100,000 wei (100,000 gas × 1 wei).

### How it would wire to the native payer (funding/wiring not executed)

1. Sponsor deploys `GasPassWillPayPolicy` (owner = sponsor), funds the
   native sponsor account through the organizer-gated path, grants
   per-user budgets, sets caps/allowlist, appoints its relayer as
   operator and a guardian for freeze.
2. Preflight (SDK/CLI or relayer) calls `checkPayment` for the intended
   type-`0x53` transaction; anything but code 0 is explained from the
   `Decision` fields (reserve, shortfall, remaining, effective cap)
   instead of submitting a transaction that would burn reserve.
3. On approval the operator calls `consumeReserve` (ledger deduction),
   submits the native sponsored transaction, then
   `settleReservation(id, receipt.status == 1)`.
4. Reconciliation compares ledger consumption against the on-chain
   quota delta wei-exactly, as the existing SDK reconciler does for
   ChallengeSponsor receipts.

Deployment + config + consume/settle were executed 2026-12-11 (above);
steps 1–4 as a native-payer wiring remain a plan, not a claim:
organizer-gated funding and any live native transaction were not
performed.

## Test evidence

`tests/unit/GasPassWillPayPolicy.t.sol` covers: exact-edge approve
leaving zero; +1-wei-fee reject 9 with shortfall exactly 100,000 wei
(check and consume-revert paths); gasLimit 300,000 pass / 300,001
reject 8 (including precedence over insufficient budget); zero-quota
reject 9; reserve kept on revert vs consumed on success (equal
deduction, no refund); per-user isolation; global cap binding under
over-grant; per-tx cap and selector cap exact/over; zero selector cap
blocking; target allowlist deny-by-default; effective-cap = tightest;
global/per-user freeze (settle still works while frozen); unauthorized
grant/freeze/config/consume/settle reverts; operator removal; guardian
cannot move budgets; two-step ownership; zero-address/zero-amount
guards; invalid requests; overflow saturation (reserve clamps, rejects
9, never wraps, budget untouched); double-settle and unknown-reservation
reverts; budget revocation keeping history; repeated consume draining
exactly then rejecting a 1-wei reserve; check is view-only; fuzz over
in-bound gas/fee (approved consume deducts exactly) and fuzz over the
exact edge (over-edge shortfall == gasLimit); gas measurement for
`checkPayment` / `consumeReserve`.

Exact counts, contract sizes and measured gas are recorded in the
Phase 8.5.97 sergeant report and the README section; reproduce with:

```bash
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract GasPassWillPayPolicyTest -vv
forge build --sizes
forge test   # full suite
```

## Limitations

- **Deployed ledger only; no live native sponsorship.** The contract
  holds no funds and pays no gas; organizer-gated funding (~200 PROS
  water level) was not performed, and the `checkPayment` ABI differs
  from ChallengeSponsor's, so the protocol cannot call this adapter
  as-is.
- **Accounting, not enforcement, at the protocol layer.** The adapter
  cannot stop a sponsor key from submitting a native transaction that
  bypasses it; it enforces policy for callers who route through it
  (relayer/preflight), exactly like the ERC-4337 path enforces at
  validation for ops routed through the paymaster. A compromised
  operator can consume ledger budget (but cannot move funds — the
  contract holds none); a compromised owner can reconfigure policy.
  Freeze + guardian is the mitigation, not a proof.
- **Local decision codes 1/2/3/4/6 are GasPass inventions** for
  explainability; only 0/8/9 are parity with observed ChallengeSponsor
  behaviour. If Pharos publishes an official interface or code table,
  the local codes must be reconciled against it.
- **No expiry/windows/rate limits** in this thin adapter (QuotaEngine's
  15 dimensions remain the ERC-4337-side depth; the fully-configured
  QuotaEngine case stays advisory-only by owner decision). Per-user
  budgets here are simple remaining balances.
- **R-23 remains OPEN** and is unaffected by this adapter.
- Live evidence: `evidence/native-willpay-adapter/` (prediction,
  RESULT, results.json, execution script).
