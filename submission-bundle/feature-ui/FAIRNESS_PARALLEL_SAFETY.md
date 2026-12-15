# Fairness / isolation bound + parallel-safety note

Evidence-backed statements only; no new mechanism is claimed here.
This names, in judge-legible form, bounds GasPass already enforces
and tests — and the one fairness mechanism it does not have.

## What GasPass does not claim (read first)

**No guaranteed floor, no no-starvation guarantee.** Neither rail
reserves every sender/user a minimum share that others cannot take.
Allocation is operator policy: the owner issues native per-sender
grants (and can revoke or freeze them), and sets ERC-4337 caps
(which are ceilings, not floors). What the contracts enforce is
*isolation* (your granted/reserved budget cannot be spent by someone
else) and *bounded drain* (caps, freeze, fail-closed). A
guaranteed-floor + shared-surplus scheduler is roadmap, not shipped
(see "Roadmap" below); it is not claimed anywhere in this repo.

## Native rail: per-sender isolation (Track 1 sponsor)

- **Isolation:** approval deducts only the sender's own ledger
  (`_senders[ctx.sender]`, `contracts/native/GasPassNativeSponsor.sol`);
  only the sender itself (or an owner-set protocol caller) may
  consume its budget — a stranger, the operator, and the owner
  cannot burn another sender's grant
  (`tests/unit/GasPassNativeSponsor.t.sol`:
  `test_perSenderIsolation`, `test_strangerCannotConsumeForAlice`).
  No grant = zero budget = Decision 9 (fail-closed); exact edge
  approves, +1 wei rejects.
- **Where starvation is still possible, stated plainly:** (1) a
  sender with no grant, a revoked grant, or a freeze gets nothing —
  there is no contract-enforced minimum; (2) there is deliberately
  no global-budget slot, so nothing on-chain enforces
  `sum(grants) ≤ locked balance` — if the owner over-grants against
  the 205 PROS locked pool, early senders are paid first and a later
  sender's local budget may exceed what the pool can still pay.
  Keeping total grants within the locked balance is an operator
  duty, checked off-chain, not a contract invariant. (In the live
  proof — 21 sponsored txs cumulative (2 on 2026-12-13 + 6 M + 5 F on
  2026-12-15 + 8 round-3 on 2026-12-16), sender delta 0 wei on all 21 — sender budgets
  returned to 0/0 and 204.997850804 PROS remained locked after
  0.002149196 PROS cumulative fees; that is an operational fact,
  not a mechanism.)
- The older parity ledger (`GasPassWillPayPolicy`) does enforce a
  sponsor-wide global budget so grants cannot over-commit it, at
  the cost of a global slot written on every consume; it still has
  no per-user floor, holds no funds, and is not the live sponsor.

## ERC-4337 rail: ceilings + in-flight reservation protection

- **Per-policy deposit bound (MED-1):** in the per-policy unit
  topology a compromised sponsor is bounded to its own policy's
  EntryPoint deposit; the singleton topology shares one deposit and
  is labelled as such. The bound is topology-scoped, not universal.
- **Caps are ceilings:** per-user caps and daily/weekly/monthly
  window quotas (15 QuotaEngine dimensions) limit how much one user
  may take, but a cap of 0 means *unset* (that level does not bind)
  and an unregistered policy is not governed by the engine — with
  no user cap configured, one user can consume a policy's shared
  budget ahead of later users, subject to per-transaction and
  defender caps.
- **Reservation protection:** worst-case cost is pre-reserved
  against the UserOp hash before signing, and committed
  reservations count as spent, so budget already reserved for an
  in-flight op cannot be taken by another user's burst. Without
  reservation, N concurrent ops can overshoot by
  (N−1) × `maxSpendPerTx`; with it (the SDK default) that race is
  closed exactly. This protects in-flight ops; it does not reserve
  a floor for users who have not yet arrived.
- **Declared-gas bound:** validation enforces
  `callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx`
  plus per-component caps, because quota is reserved by declared
  `gasLimit × maxFeePerGas` (settlement charges `gasUsed × fee`) —
  a single op cannot declare an unbounded limit and lock up the
  shared budget.
- QuotaEngine's maximal configuration is live on the quota unit
  only and advisory-only on legacy units (`docs/LIMITATIONS.md`
  item 3). R-23 is closed on the latched closure unit only
  (streams ON there); legacy units remain OPEN-but-unarmed with
  streams OFF (`docs/LIMITATIONS.md` item 1).

## Native willPay determinism / parallel-safety

For `GasPassNativeSponsor.willPay` / `checkPayment` specifically
(not the parity ledger, not the ERC-4337 rail), verifiable from
source:

| Rule | Holds? | Evidence |
|---|---|---|
| No `block.timestamp` / `block.number` / block hash in the decision | Yes | Decision inputs are the `PaymentContext`, stored policy, and the immutable chain id; no block-environment read exists in `contracts/native/` outside the NatSpec stating this |
| No external calls on the decision path | Yes | `checkPayment` is `view` over own storage; `willPay` writes own storage and emits an event. Registry lifecycle/read helpers are separate functions, never consulted inside the decision |
| No global hot slot written | Yes | Approval writes only the sender's ledger slot and the sender's `(sender, nonce)` consumption slot. There is deliberately no global-budget counter to serialize sponsored transactions |
| Nonces consumable out of order, each exactly once | Yes | `test_noncesMayConsumeOutOfOrder_eachOnce`; replay of a consumed `(sender, nonce)` always rejects (Decision 7) |

Caveats, equally part of the claim: shared config (freeze, caps,
allowlist) is read on every decision, so an owner config change
changes later decisions — determinism means *same context + same
stored policy ⇒ same decision*. The same sender serializes on its
own ledger, as it must. This is a storage-keying/source statement,
**not a parallel-execution benchmark**: no Atlantic throughput
measurement is claimed, protocol/registry-side parallel behaviour
is outside this contract, and no fixed-shard parallelism is claimed.

## ERC-4337 storage-keying note

Which writes serialize sponsored ops, from the shipped storage
layout (mapping keys, not a copied slot analysis):

| State | Keying | Serialization |
|---|---|---|
| Registry `_userSpent`, `_userTxCount`, `_dailySpent`, `_windowTxCount` | `[policyId][user]` (daily/window add epoch) | Same user+policy serializes on its own slots; different users touch disjoint slots |
| Registry `_policySpent` | `[policyId]` | All users of one policy share this slot — the policy-level contention point |
| Paymaster `settledSpent` / `fundedTotal` | single slot per paymaster | Every settled op on that paymaster writes it; per-policy unit paymasters shard this by policy |
| Paymaster `settled[opHash]`, `allowedPolicies[policyId]` | per-op / per-policy | Disjoint per op; allowlist read-mostly |
| Reservation `_reservations[id]`, `_reservedByUser[user]` | per-reservation / per-user | Same user serializes; different users disjoint |
| EntryPoint deposit (external) | per paymaster | Shared backstop; unit topology shards it per policy |

Reading: parallelism is per-user/per-policy by construction in the
unit topology; the singleton paymaster's `settledSpent` and each
policy's `_policySpent` are the honest serialization points. The
ERC-4337 validation path does make external calls (registry /
QuotaEngine reads) and some paths read `block.timestamp` (legacy
`validUntil` anchoring, documented in `GasPassPaymaster.sol`);
window quotas use stored epochs so validation and settlement agree
on the bucket. No parallel-execution benchmark on Atlantic is
claimed for either rail.

## Roadmap (not shipped, not claimed)

A guaranteed-floor design would partition the locked pool into a
per-sender floor (sum of floors ≤ locked balance, enforced
on-chain, non-revocable while funded) plus a shared surplus that
any sender may draw beyond its floor. That needs a new sponsor
contract, fresh organizer source/bytecode review, and a decision on
the surplus slot (a single shared surplus counter reintroduces a
global write; sharding it trades exactness for parallelism). It is
listed here so the gap is explicit; no date or delivery is promised
and the submitted sponsor does not implement it.
