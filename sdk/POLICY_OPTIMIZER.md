# Smart Sponsorship Policy Optimizer (`optimizeSponsorshipPolicy`)

Pure, offline, **recommendation-only** quota/cap tuning for a GasPass
policy. It reads observed usage (settled spend samples, per-user spend,
attempt outcomes, planned traffic) plus the current limits, runs the
runway forecast (`forecastSponsorshipRunway`, see `FORECAST.md`), and
returns one recommendation per field — `maxSpendPerTx`, `perUserCap`,
`dailySpendLimit`, `dailyTxLimit`, `sponsorBudget` — each with action
(`tighten` / `raise` / `keep` / `unknown`), current and recommended
values, delta, confidence, and a plain-language rationale citing the
evidence.

## Safety contract

- **It never modifies a limit.** No RPC, no signing, no wallet, no
  contract call, no write path. Every result carries
  `appliesAutomatically: false` and `requiresOwnerApproval: true`.
  Applying a recommendation is an explicit owner action (e.g. a policy
  update transaction the owner reviews and signs themselves).
- **Tightening is the default.** A `raise` is recommended only with
  positive evidence the current cap is binding: rejection rate at/above
  `bindingRejectionBps` (default 10% of attempts), or — for
  `sponsorBudget` — a forecast top-up needed to survive the horizon.
  Usage growth alone never loosens a cap.
- **Unknown stays unknown.** A field with no evidence (no samples for
  the per-tx cap, no per-user distribution for the per-user cap, no
  `spentWei` for the budget floor) returns `action: 'unknown'` and
  `recommended: null` — never a guessed cap, never zero.
- **Current-limit convention:** `0n` = unlimited (registry convention),
  `undefined` = caller doesn't know. With an unknown current, the
  evidence-based value is stated but no tighten/raise direction is
  claimed.
- **Bounds:** a spend cap is never recommended above a known finite
  sponsor budget (it could never bind); `sponsorBudget` is never
  recommended below `spentWei + reservedWei`, so committed quota stays
  funded.
- **Exact arithmetic:** bigint throughout; headroom multipliers are
  integer basis points rounded up, so a recommended cap never sits
  below the evidence it was derived from.

## Derivation rules (defaults, all configurable)

| Field | Evidence | Default headroom |
|---|---|---|
| `maxSpendPerTx` | p95 settled cost per op | 1.25x (`headroomBps`) |
| `perUserCap` | p95 cumulative spend per user | 1.50x (`perUserHeadroomBps`) |
| `dailySpendLimit` | forecast burn/day (observed/planned max) | 1.25x |
| `dailyTxLimit` | observed or planned ops/day (larger) | 1.25x, ceil |
| `sponsorBudget` | spent + horizon burn (default 30 days) | 1.25x on horizon burn |

Confidence comes from the forecast (sample count + observed window);
thin per-user evidence (< 7 users) caps per-user confidence at `low`.

## Example

```ts
import { optimizeSponsorshipPolicy, formatPolicyOptimization } from 'gaspass-sdk';

const o = optimizeSponsorshipPolicy({
  current: {
    maxSpendPerTxWei: 100_000_000_000_000_000n, // 0.1 PHRS
    dailySpendLimitWei: 1_000_000_000_000_000_000n,
    dailyTxLimit: 100n,
    sponsorBudgetWei: 10_000_000_000_000_000_000n,
  },
  availableWei: 5_000_000_000_000_000_000n,
  spentWei: 400_000_000_000_000_000n,
  samples: settledOps,          // [{ timestampSeconds, costWei }]
  perUserSpendWei: userTotals,  // cumulative wei per distinct user
  attempts: { accepted: 950n, rejected: 50n },
  nowSeconds: BigInt(Math.floor(Date.now() / 1000)),
});
console.log(formatPolicyOptimization(o));
// Review each recommendation + rationale, then apply (or not) as the
// policy owner. Nothing has been changed by this call.
```

The forecast embedded in the result (`o.forecast`) carries the same
honesty rules as `FORECAST.md`: linear extrapolation, conservative
rounding, unknowns as `null`.
