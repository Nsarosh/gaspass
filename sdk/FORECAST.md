# Sponsorship runway forecast (`forecastSponsorshipRunway`)

Pure, offline SDK function answering the sponsor's operational question:
*at the current burn, when does this deposit run out, how many ops are
left, which budget alert fires next, and how much must I top up to
survive N days?* Hosted platforms (e.g. Alchemy Gas Manager's
50/75/90/100% usage alerts and per-policy stats) treat sponsorship as a
forecastable budget line; GasPass previously exposed this only as a
dashboard water-level panel, not in the SDK.

```ts
import { forecastSponsorshipRunway, formatRunwayForecast } from 'gaspass-sdk';

const f = forecastSponsorshipRunway({
  availableWei: 800_000_000_000_000_000n,   // 0.8 PHRS spendable
  reservedWei: 50_000_000_000_000_000n,     // committed to reservations
  initialBudgetWei: 2_000_000_000_000_000_000n,
  samples: settledOps,                       // [{ timestampSeconds, costWei }]
  plannedOpsPerDay: 100n,
  expectedCostPerOpWei: 1_000_000_000_000_000n,
  horizonSeconds: 30n * 86_400n,
  nowSeconds: BigInt(Math.floor(Date.now() / 1000)),
});
console.log(formatRunwayForecast(f));
console.log(f.requiredTopUpWei, f.nextAlert);
```

Semantics and honesty rules:

- No RPC, signing, or spending; arithmetic on caller-supplied figures
  only. Unknown inputs stay `null` — never rendered as zero.
- Burn basis: observed (settled samples over their window), planned
  (ops/day × expected cost), or the larger of the two when both are
  known (conservative). `burnBasis` and `confidence`
  (high/medium/low/unknown, from sample count + window) say which.
- Reserved wei is subtracted first; over-reservation yields
  `status: 'exhausted'` at an effective balance of 0, never negative.
- Rounding never overstates remaining life: burn/mean cost ceil,
  runway/ops-remaining floor.
- Budget alerts default to 50/75/90/100% of `initialBudgetWei`
  (configurable bps), each with crossed flag and projected crossing
  time when a burn rate is known.
- It is a **linear extrapolation**, not a guarantee: gas-price, op-mix,
  or traffic changes move the real exhaustion time. Re-forecast as
  settled samples accumulate.
