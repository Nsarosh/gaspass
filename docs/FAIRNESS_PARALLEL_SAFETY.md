# Fairness / isolation bound + parallel-safety note

Evidence-backed statements only; no new mechanism is claimed here.
This names, in judge-legible form, bounds GasPass already enforces
and tests.

## Isolation / fairness bound

- **Per-policy deposit bound (B-1:1, owner-accepted for MED-1):** in
  the per-policy unit topology a compromised sponsor is bounded to
  its own policy's EntryPoint deposit — it cannot spend another
  policy's deposit. Singleton topology shares one deposit across
  policies and is labelled as such; the bound is topology-scoped,
  not universal.
- **Per-user fairness inside a policy:** per-user caps, daily/window
  quotas (15 QuotaEngine dimensions), and pre-reservation of the
  worst-case cost (`sum of gas limits × maxFeePerGas`) against the
  UserOp hash before signing. Without reservation, N concurrent ops
  can overshoot by (N−1) × `maxSpendPerTx`; with it (the SDK
  default), the validation-to-inclusion race is closed exactly —
  one user's burst cannot consume budget already reserved for
  another's in-flight op.
- **Declared-gas bound:** validation enforces
  `callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx`
  plus per-component caps, because Pharos charges by `gas_limit`,
  not gas used — a single op cannot declare an unbounded limit and
  drain the shared budget.
- **What is NOT claimed:** no starvation-freedom proof across
  policies competing for operator attention, no cross-policy
  fairness scheduler, and the fully-configured QuotaEngine case is
  advisory-only on legacy units (QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there; `docs/LIMITATIONS.md`). R-23
  remains OPEN with streams OFF.

## Parallel-safety / storage-slot note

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
policy's `_policySpent` are the honest serialization points. No
parallel-execution benchmark on Atlantic is claimed — this is a
storage-keying statement verifiable from `contracts/GasPassRegistry.sol`,
`contracts/GasPassPaymaster.sol`, and
`contracts/SponsorshipReservation.sol`.
