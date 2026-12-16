# Native willPay Adapter — GasPassWillPayPolicy (Phase 8.5.97; deployed 2026-12-11, parity ledger) + GasPassNativeSponsor (Gap 4; deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei, organizer-funded 205 PROS 2026-12-13, live native type-0x53 proof executed; `evidence/native-sponsor-deploy/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3)

> **Status: deployed as an own-funded, self-administered policy
> ledger; Decision parity only.** `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. The ledger itself claims no sponsorship; live native type-0x53 sponsorship runs through `GasPassNativeSponsor` below (organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 21 sponsored txs (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16), sender delta 0 on all 21; locked 204.997850804 PROS after cumulative proof fees, wei-exact); lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)). ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`.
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
design derived from GasPass quota concepts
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
| `contracts/native/ISponsor.sol` | Gap 4: `ISponsor.willPay(PaymentContext) returns (bool)` + evidenced `checkPayment` preview shape + evidenced SponsorRegistry views only |
| `contracts/native/GasPassNativeSponsor.sol` | Gap 4: registration-ready ABI-compatible sponsor (per-sender-only writes, replay protection, caps/allowlist/freeze); **deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` with SponsorRegistry cap 10 gwei set and source verified on pharosscan; organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 21 sponsored txs (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16), sender delta 0 on all 21; locked 204.997850804 PROS after cumulative proof fees, wei-exact)** |
| `tests/unit/GasPassNativeSponsor.t.sol` | Gap 4 tests: selector pins, Decision parity, reserve-kept-on-revert, caps, freeze, roles, replay/caller model, multi-call/value/payerData, fuzz |

### Roles

| Role | Powers |
|---|---|
| Owner (sponsor) | Budgets, caps, allowlist, role assignment, freeze, two-step ownership transfer |
| Operator | `consumeReserve`, `settleReservation` only (e.g. sponsor's relayer). The owner cannot consume/settle without also being an operator — separation is deliberate and tested |
| Guardian | Freeze only (global and per-user); cannot unfreeze (owner-only), cannot move budgets — a pause/freeze-only kill-switch role. No separate guardian is appointed on the live sponsor today (guardian = none; single operator key, multisig/timelock undeployed — `LIMITATIONS.md` item 9) |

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
   operator and a guardian for freeze (future wiring step; no separate
   guardian is appointed on the live sponsor today — guardian = none).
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

- **Deployed ledger only; no live-native sponsorship through the
  ledger.** The contract holds no funds and pays no gas, and the
  `checkPayment` ABI differs from ChallengeSponsor's, so the protocol
  cannot call this adapter as-is. Live native sponsorship runs
  through `GasPassNativeSponsor` (funded 205 PROS 2026-12-13, proof
  below).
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
  QuotaEngine case stays advisory-only on legacy units; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`)). Per-user
  budgets here are simple remaining balances.
- **R-23 is CLOSED on the closure unit only** (legacy/unlatched
  residual stands; see `docs/LIMITATIONS.md` item 1) and is
  unaffected by this adapter.
- Live evidence: `evidence/native-willpay-adapter/` (prediction,
  RESULT, results.json, execution script).

## Registration-ready package — GasPassNativeSponsor (Gap 4, 2026-12-12)

> **Status: implemented, tested, and DEPLOYED 2026-12-12 at
> `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (SponsorRegistry cap
> 10 gwei set, source verified), including the lifecycle wiring the
> organizer requested on 2026-12-12; organizer-funded 2026-12-13 —
> 205 PROS locked (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573, cap 10 gwei)
> after sponsor source/bytecode review passed (funding review, not an external audit). Live native type-0x53
> proof executed the same evening: grant [`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740); boundary
> `run(0)` [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0, gasUsed 113,693; control `run(1)`
> [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1, gasUsed 113,726; sender delta 0 both.
> Extended 2026-12-15 by 6 M-sequence + 5 F-sequence sponsored txs (13 total, then
> +8 round-3 on 2026-12-16 to 21 total, sender delta 0 on all 21; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); settle operator =
> wallet A, accounting-only — `docs/BOUNDARY_PROOF.md` §3);
> cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS
> wei-exact; sender budgets back to 0/0 (fail-closed), config
> restored. Vault active until judging ends; remainder then
> returns to Event Treasury `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.** This section supersedes
> the "ABI differs, so the protocol cannot call this adapter as-is"
> limitation *for the new contract only*: the deployed
> `GasPassWillPayPolicy` ledger above is unchanged and still has the
> differing ABI.

### What was built

- `contracts/native/ISponsor.sol` — `ISponsor` interface:
  `willPay(PaymentContext) returns (bool)` (selector `0x1e0cf379`) and
  the ChallengeSponsor-shaped preview
  `checkPayment(PaymentContext) -> (uint8, uint256, uint256)`
  (selector `0xba6e0dc6`), plus `ISponsorRegistryView` /
  `ISponsorRegistry` declaring the full SponsorRegistry lifecycle ABI
  from the organizer starter kit v0.20.0 (`lock`, `lockFor`,
  `setMaxGasPrice`, `withdraw`, `claim`, and the views
  `lockedBalanceOf`, `maxGasPriceOf`, `withdrawalOf`,
  `getWithdrawDelayBlocks`).
- `contracts/native/GasPassNativeSponsor.sol` — additive implementation.
  Nothing existing imports it; the deployed ledger and all production
  contracts are untouched.
- `GasPassNativeSponsor` lifecycle wrappers (organizer email
  2026-12-12): the registry keys every mutating call by `msg.sender`,
  so the sponsor itself must call it — owner-only
  `setVaultMaxGasPrice` (cap before funding; raising it raises the
  water level), `fundAndLock` (self-funding; organizers may instead
  `lockFor` the sponsor directly), `requestVaultExit` (full-exit
  `withdraw(lockedBalanceOf)` + local freeze), `claimVaultExit`
  (after the 256-block delay; sweeps proceeds + stray balance to the
  owner, reentrancy-latched), `sweepNative`, payable `receive()`
  (empty — claim proceeds), `vaultStatus()`, and a
  `setSponsorRegistry` guard that blocks repointing while funds are
  locked / an exit is pending in the current registry. Registry
  reverts bubble unchanged.
- `tests/unit/GasPassNativeSponsorLifecycle.t.sol` — 30 tests against
  a faithful mock registry (caller-keyed cap/lock, full-exit-only
  withdraw, delayed claim paying the sponsor, owner-only guards,
  repoint guard, reentrant-owner double-claim attempt, deploy-script
  cap wiring). Reproduce:
  `forge test --match-contract GasPassNativeSponsorLifecycleTest -vv`.
- `tests/unit/GasPassNativeSponsor.t.sol` — 34 tests (selector pins,
  Decision 0/8/9 parity incl. exact-edge and +1-wei, reserve kept on
  revert, per-tx/selector caps, target allowlist, multi-call, value
  cap, payerData fail-closed, freeze global/per-sender, roles,
  replay + caller model, registry-view helpers, fuzz). Reproduce:
  `forge test --match-contract GasPassNativeSponsorTest -vv`.
  Compiled runtime size 13,286 B after lifecycle wiring (size gate, 2026-12-12),
  well under the 24,576 B limit.

### ABI provenance and assumptions (explicit, not invented)

| Item | Basis | Confidence |
|---|---|---|
| `PaymentContext` 8-field tuple (`chainId, sender, nonce, gasLimit, maxFeePerGas, effectivePriorityFeePerGas, calls[], payerData`) | Called live read-only against ChallengeSponsor in `evidence/challenge-sponsor/scripts/step0-readonly.mjs`; Decision outcomes recorded | High for the tuple shape |
| `checkPayment(PaymentContext) -> (uint8 decision, uint256 reserveWei, uint256 remainingWei)` | Same live evidence; codes 0/8/9 observed | High |
| `willPay(PaymentContext) returns (bool)`, selector `0x1e0cf379` | Organizer starter kit v0.20.0 `tracks/01-policy-contract/contracts/ISponsor.sol` (primary source, 2026-12-12) + Step 2 guide gist; selector re-derived locally and matching | High |
| `willPay` is state-changing; writes persist only on canonical `true` and survive a target revert; rejection returns `false` | Starter kit `SKILL.md` / `SPONSOR_POLICY_NOTES.md` | High |
| Caller model: node calls `willPay` as the recovered sender (`ctx.sender == msg.sender`) | Starter kit `SKILL.md` | High — sender-calling must stay enabled for real sponsored txs; `protocolCaller`/protocol-only mode remains available but must NOT be enabled under this model |
| `payerData` semantics | Opaque bytes, usually `0x` (starter kit) | Fail-closed: non-empty `payerData` rejected until owner explicitly allows it |
| SponsorRegistry lifecycle ABI (`setMaxGasPrice`/`lock`/`lockFor`/`withdraw`/`claim` + views), caller-keyed, full-exit withdraw, 256-block claim delay, water level ~200 PROS @10 gwei / ~400 @20 gwei | Starter kit `ISponsor.sol` + `SPONSOR_POLICY_NOTES.md`; organizer email 2026-12-12 directing GasPass to wire it | High — wired and mock-tested; not yet exercised live *(historical pre-funding note — superseded in part: 205 PROS locked live 2026-12-13 and 21 sponsored txs since recorded above (sender delta 0 on all 21; locked 204.997850804 PROS); full-exit `withdraw`/`claim` remain not exercised live)* |

#### Field-by-field crosscheck vs the organizer starter kit (2026-12-15)

Both sources were read side by side on 2026-12-15: the organizer
starter kit's public `tracks/01-policy-contract/contracts/ISponsor.sol`
(`code-tsao/pharos-sponsored-tx-challenge-starter-kit`, commit
`1f17005`, read-only) and this repo's `contracts/native/ISponsor.sol`.
Field order matters for the ABI tuple, so rows are in declaration
order; the nested `Call` struct is listed after the 8 context fields.

| # | Field | Type | In starter-kit `ISponsor` | In GasPass `ISponsor` | Verdict |
|---|---|---|---|---|---|
| 1 | `chainId` | `uint256` | yes | yes | match |
| 2 | `sender` | `address` | yes | yes | match |
| 3 | `nonce` | `uint64` | yes | yes | match |
| 4 | `gasLimit` | `uint64` | yes | yes | match |
| 5 | `maxFeePerGas` | `uint256` | yes | yes | match |
| 6 | `effectivePriorityFeePerGas` | `uint256` | yes | yes | match |
| 7 | `calls` | `Call[]` | yes | yes | match |
| 8 | `payerData` | `bytes` | yes | yes | match |
| 7a | `Call.to` | `address` | yes | yes | match |
| 7b | `Call.value` | `uint256` | yes | yes | match |
| 7c | `Call.data` | `bytes` | yes | yes | match |

No field is missing, extra, renamed, retyped or reordered on either
side: the two `PaymentContext` declarations (and the nested `Call`)
are identical field-for-field. Selector recomputed locally with
keccak-256 over the canonical tuple expansion
`willPay((uint256,address,uint64,uint64,uint256,uint256,(address,uint256,bytes)[],bytes))`
gives `0x1e0cf379`, the same selector the starter kit states in its
interface header — so a node calling the starter-kit `willPay` ABI
reaches GasPass's `willPay` unchanged.

**The one interface difference, labelled plainly:**
`checkPayment(PaymentContext) -> (uint8, uint256, uint256)` (selector
`0xba6e0dc6`, likewise recomputed locally) is **not** declared in the
starter-kit `ISponsor` interface, which declares `willPay` only.
GasPass declares it in `ISponsor` as a **GasPass extension** for
preflight preview. Its ABI shape matches the preview the starter
kit's own `ChallengeSponsor` example contract exposes
(`checkPayment(PaymentContext) view returns (Decision, uint256,
uint256)`, where the `Decision` enum is `uint8` on the wire) and the
shape observed live against the deployed ChallengeSponsor (above).
It is additive: it changes no `willPay` encoding, and a caller that
only knows the starter-kit interface is unaffected.

### Design points that differ from the deployed ledger

- **Per-sender-only writes** on the `willPay` path (sender ledger +
  sender nonce record). No global-budget slot write, so sponsored
  transactions do not serialize on a hot global counter under parallel
  execution. The sponsor-wide bound is the sum of owner-issued
  per-sender grants plus the protocol-side locked balance.
- **Deterministic decision**: context + stored policy only; no block
  timestamp/hash/number and no external calls inside
  `willPay`/`checkPayment`. Registry views are separate read-only
  helpers (`registryStatus()`), never consulted in the decision.
- **Replay protection**: each `(sender, nonce)` consumes exactly once;
  nonces may arrive out of order.
- **Caller binding**: only the sender itself (or the owner-confirmed
  `protocolCaller`) can consume; strangers, the operator, and even the
  owner cannot drain another sender's budget by replaying a context.
  Preview (`checkPayment`) is permissionless and view-only. Once a
  protocol caller is confirmed, the owner sets
  `senderCallerAllowed = false` (protocol-only mode, Improve2 S1
  2026-12-12): the sender can then no longer call `willPay` directly
  to pre-burn a (nonce, budget) pair outside a real sponsored
  transaction and desync the ledger from the protocol-side locked
  balance. Disabling sender-calling without a `protocolCaller`, or
  clearing the `protocolCaller` while sender-calling is disabled,
  reverts (`NoAuthorizedCaller`) — no configuration bricks `willPay`.
  The contract also advertises ERC-165 `supportsInterface(ISponsor)`
  and supports atomic batch budget grants
  (`grantSenderBudgets`) for registration-day configuration.
- **Multi-call / value / payerData policy**: default single call
  (evidenced ChallengeSponsor policy), owner may raise `maxCalls`;
  every call's target/selector is checked; total call value is capped
  (default 0 — sponsorship covers gas, not value); non-empty
  `payerData` fails closed by default.
- **Reserve kept on revert**: upfront deduction, no refund function;
  operator-only `settle(sender, nonce, succeeded)` records accounting
  only. Freeze (owner/guardian) blocks new consumption while
  settlement still records.
- Local Decision codes 1/2/3/4/6/7 are GasPass extensions (7 = nonce
  already consumed); only 0/8/9 are parity. Code 5 remains reserved.

### Known limitations of the deployed native sponsor

These are properties of `GasPassNativeSponsor` as deployed at
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, stated so integrators do
not have to rediscover them from the source:

- **ERC-165 interface ID differs from the starter-kit `ISponsor` ID.**
  `supportsInterface` (`contracts/native/GasPassNativeSponsor.sol:314-316`)
  returns `true` only for `0x01ffc9a7` (ERC-165 itself) and
  `type(ISponsor).interfaceId`. The local `ISponsor` declares both
  `willPay(PaymentContext)` (`contracts/native/ISponsor.sol:80`, selector
  `0x1e0cf379`) and `checkPayment(PaymentContext)`
  (`contracts/native/ISponsor.sol:88-91`, selector `0xba6e0dc6`), so its
  interface ID is the XOR of the two selectors, `0xa462febf`. The
  organizer starter-kit `ISponsor` declares only `willPay`
  (`checkPayment` is a preview shape, not part of that interface —
  `contracts/native/ISponsor.sol:32-38`), so its interface ID is
  `0x1e0cf379` itself, and an ERC-165 probe
  `supportsInterface(0x1e0cf379)` against the deployed sponsor returns
  `false`. Do not use that probe to detect this sponsor; the `willPay`
  selector itself is unchanged.
- **A sender can pre-consume its own nonce.** `senderCallerAllowed`
  defaults to `true` (`contracts/native/GasPassNativeSponsor.sol:147`)
  for the node-calls-as-sender model, and `willPay` authorizes
  `msg.sender == ctx.sender`
  (`contracts/native/GasPassNativeSponsor.sol:720-723`). A sender with a
  granted budget can therefore call `willPay` directly with an
  otherwise-approved context and a small reserve, recording that
  `(sender, nonce)` as consumed
  (`contracts/native/GasPassNativeSponsor.sol:733-738`); a later
  otherwise-valid sponsored transaction reusing that nonce then previews
  Decision 7 (nonce already consumed,
  `contracts/native/GasPassNativeSponsor.sol:115` and `:680-683`) and
  `willPay` returns `false`. Caller binding confines this to the
  sender's own nonce and budget — it is a self-harm / desync trade-off of
  sender-calling, not a way to drain another sender. Protocol-only mode
  (`setSenderCallerAllowed(false)`, which requires a confirmed
  `protocolCaller` — `contracts/native/GasPassNativeSponsor.sol:305-309`)
  removes the direct-call path once a protocol caller is confirmed.
- **Revoked budget is not in the ledger totals.**
  `revokeSenderBudget` (`contracts/native/GasPassNativeSponsor.sol:487-493`)
  zeroes `remaining` and emits `SenderBudgetRevoked`, but adjusts neither
  `grantedTotal` nor `consumedTotal`, and `SenderLedger`
  (`contracts/native/GasPassNativeSponsor.sol:180-186`) has no revoked
  total; the `senderLedger` getter
  (`contracts/native/GasPassNativeSponsor.sol:547-566`) likewise returns
  no revoked figure. After revoking a positive remaining balance,
  `grantedTotal != consumedTotal + remaining`. Dashboard/SDK readers
  must reconstruct the missing term from `SenderBudgetRevoked` events
  (declared at `contracts/native/GasPassNativeSponsor.sol:208`):
  `grantedTotal = consumedTotal + remaining + cumulativeRevoked`.
- **Selector caps bind the whole transaction reserve, per call.**
  `checkPayment` computes one `reserveWei` for the transaction
  (`contracts/native/GasPassNativeSponsor.sol:641`, from
  `gasLimit * maxFeePerGas` at `:579-583`) and the per-call loop
  (`contracts/native/GasPassNativeSponsor.sol:686-698`) compares that
  whole reserve against each call's selector cap; the reserve is not
  split among calls. If the owner raises `maxCalls` above the default
  of 1 (constructor, `contracts/native/GasPassNativeSponsor.sol:261`;
  setter at `:505-509`), the smallest capped selector in a batch
  effectively caps the entire transaction reserve. At the default
  `maxCalls = 1` this coincides with a per-transaction comparison for
  the single call.
- **The parity ledger is not the live sponsor.**
  `GasPassWillPayPolicy` at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`
  is a parity-only policy ledger with a different `checkPayment` ABI —
  `checkPayment(address,address,bytes4,uint256,uint256)` returning a
  `Decision` struct (`contracts/native/GasPassWillPayPolicy.sol:375-381`)
  — and no `willPay(PaymentContext)`. The live ChallengeSponsor-style
  sponsor is `GasPassNativeSponsor` at
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, with
  `checkPayment(PaymentContext)` at
  `contracts/native/GasPassNativeSponsor.sol:635-639` and
  `willPay(PaymentContext)` at `:720`. Do not point a protocol or
  registry integration at the ledger address.

- **Preview balances are public; settle is operator-trusted accounting.**
  `checkPayment` is a public `view` preview and returns the sender's
  `remainingWei` on approved and declined decisions alike
  (`contracts/native/GasPassNativeSponsor.sol:635-642`); it does not
  revert with that value. This is not a private-data leak: the same
  figure is exposed by the public `remainingBudget`/`senderLedger`
  getters (`:543-566`) and in `SenderBudgetGranted` events, as
  on-chain budget state normally is. Separately, `settle` is
  operator-only and manual (`:746-760`): a compromised or careless
  operator can withhold settlement or record the wrong
  success/revert label, and settlement is once-only, so a wrong label
  cannot be corrected on-chain. The bound is accounting integrity
  only — `settle` moves no funds, refunds nothing, changes no
  remaining budget, and cannot create a consumption; the reserve was
  already burned by `willPay`. Treat the operator key as trusted for
  outcome labelling, not for custody.

- **Deployed bytecode matches a local recompile (verified
  2026-12-15).** The NatSpec note at
  `contracts/native/GasPassNativeSponsor.sol:35-38` says a recompile
  differs only in the source-metadata hash; that was checked, not
  assumed. Local build (`forge build`, solc 0.8.24, optimizer 200
  runs, Cancun, `foundry.toml` as committed) vs the deployed runtime
  at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (read-only
  `eth_getCode`): both 13,286 bytes; deployed keccak256
  `0x2446ca6ce0ecee38abe7a7eaf932fc972d193c9e875bed81cc9186b0ae045746`,
  local keccak256
  `0x19a8f191ea35a3be87f259ef7e47e68ea1d4d92d90e16c18a50a755c34289b9f`.
  Stripping the 53-byte CBOR metadata trailer from both (13,233
  bytes each; deployed stripped keccak256
  `0xa6b6a958c928c6bd190e765ced2302a0d02189e07060d748caceb141dec06f9f`)
  and masking the two 32-byte immutable `expectedChainId` ranges
  (offsets 2413 and 9959; deployed value 688689, zero in the local
  artifact) makes the two byte-identical: masked keccak256
  `0x238b9683589a5ba36cc60ca927419bc425f3cec204b4b64f29e5060ff95c2da3`
  on both sides, 0 differing bytes. So the only differences are the
  metadata hash in the CBOR trailer and the constructor-set
  immutable — the executable code is the same. This is a bytecode
  identity check, not an audit and not a redeploy.

### Organizer-gated registration / funding steps (COMPLETED 2026-12-12/13 — historical plan below)

Historical plan, now executed: sponsor deployed 2026-12-12, cap
10 gwei set, organizer review passed (funding review, not an external audit), 205 PROS locked 2026-12-13
(lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)), live boundary+control proof executed (sender
delta 0, locked 204.999772581 PROS wei-exact at that point;
extended 2026-12-15 (M + F, to 13) and 2026-12-16 round-3 to 21 sponsored txs, locked 204.997850804
PROS, budgets 0/0 fail-closed).
Original steps, kept as the record:

1. ~~Confirm the protocol ABI / obtain the SponsorRegistry ABI~~ —
   DONE 2026-12-12: organizer reply + starter kit v0.20.0 supplied
   both; lifecycle wired and tested (above). Remaining organizer
   items: Track 1 funding decision, allowlist if any, and the
   deployed-address reply due **Dec 16 23:59 UTC+8**.
2. **Choose the registry cap** (water level ~200 PROS at 10 gwei,
   ~400 PROS at 20 gwei; live gas price 10 gwei per starter kit) and
   set it via `NATIVE_SPONSOR_VAULT_MAX_GAS_PRICE_WEI` in the deploy
   run (cap before funding).
3. **Deploy + configure** with the rehearsed script
   `scripts/DeployNativeSponsor.s.sol` (Improve2 S1, 2026-12-12;
   owner-approved transaction): chain gate 688689/31337 only, owner
   must be the deployer, env-driven caps/roles/`protocolCaller`/
   `senderCallerAllowed`/`sponsorRegistry` (defaults to the Atlantic
   SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5` on
   688689), full config read-back plus fail-closed boundary previews
   (zero-budget 9, 300,001 -> 8, wrong-chain 6) in the same run, and
   a broadcast-only deployment record
   (`deployments/native-sponsor.json`, never overwriting a different
   address). Rehearse first with `NATIVE_SPONSOR_MODE=dry-run`
   (local simulation, nothing sent); audit later with
   `NATIVE_SPONSOR_MODE=verify`. The script never grants budgets,
   registers, or funds — those stay separate owner/organizer steps.
4. **Grant per-sender budgets** (atomic `grantSenderBudgets`), set any
   target allowlist entries, and verify read-only via `checkPayment`
   boundary cases (exact-edge 0, +1 wei 9, 300,001 -> 8, zero-budget
   9) before funding.
5. **Register + fund** through the organizer-supplied process:
   allowlist if required, locked balance above the confirmed water
   level. This is the step the team's own wallet cannot self-fund;
   it needs organizer funding or an explicit owner funding decision.
6. **Prove live** with a real type-0x53 sponsored transaction through
   this payer (boundary + control, receipts, quota/locked-balance
   deltas wei-exact), recorded as a new evidence pack. Only after this
   step may any document claim live native sponsorship or a Track 1
   (`Custom willPay Policy Contract`) entry in substance.

Until step 6, the honest label everywhere is: **registration-ready
adapter, Decision-parity tested locally, not live native
sponsorship**; the recommended submission track remains
`Preflight Guard / Monitor (SDK or CLI)`
(`docs/submission/REGISTRATION_TRACK_OWNER_PACK.md` §3).
