# UI/UX Round 7 — Sergeant 3 (app polish)

Base: `3c0850e` (Round 6 integration). Branch: `10h-r7-s3`.
Scope: sponsor-risk live wiring completeness, playground presets,
empty states, performance, screenshots. No form/email/spend/deploy.

## 1. Sponsor-risk live wiring completeness

Before: settlement-integrity was permanently UNKNOWN on the dashboard
(no source wired), the defender `getFailureRate` read and the
aggregate I1 residue were read on Security Center but never accounted
for in the panel, and evidence-freshness froze at mount (the clock
was captured in a memo whose deps never changed while the page sat
open, so stale evidence kept its fresh level).

Now (`app/src/sponsorRisk.ts` builder + `SponsorRiskPanel` +
`SecurityCenter`):

- **Reservations judge settlement integrity** when a source exists
  (demo today; live returns unavailable — no reservation
  contract/indexer, stated verbatim). Only `Settled` records count,
  via the exact contract identities: `settled + released == reserved`,
  or `reserved + shortfall == settled` with nothing released.
  `settlementFailed` or a broken identity = mismatched. Zero Settled
  records stays UNKNOWN (0/0 is no evidence).
- **I1 aggregate residue corroborates, never fabricates**: shown
  verbatim (wei + status) on the settlement indicator; explicitly
  not converted into per-op counts.
- **Defender failure-rate corroborates, never fabricates**: the
  integer-truncated failures/s read is shown with its truncation
  floor spelled out (`0/s over 3600s` = fewer than 3600 failures,
  not zero failures; `2/s` = at least 7200). Without an attempt
  denominator it cannot judge the percentage.
- **Freshness ages honestly**: the panel owns a 30 s tick and
  re-judges only itself (the whole Security Center does not
  re-render). Demo never ticks (no observation time to age).
- Panel polish: completeness progress bar (labelled for AT),
  copyable one-line summary (`formatSponsorRiskAssessment`), and a
  0/8 empty state naming the next action instead of a bare table of
  UNKNOWNs. Demo now judges 7/8 indicators (freshness UNKNOWN by
  design in demo).

Bug found while wiring: demo reservation `d4` shortfall was
`0.00032` PHRS while `settled − reserved = 0.00042` (its own
explanation said 0.00042). Fixed to `0.00042` so the demo identity
holds — the new settlement wiring would otherwise (correctly) flag
the demo data as mismatched.

## 2. Playground presets

- 4 new ERC-7677 presets (12 total): matching `context.policyId`
  (accepted), decimal chainId, malformed callData, malformed nonce —
  each pinned to its advertised outcome in tests.
- 5 forecast/optimizer scenario presets (live-unit scale, launch
  spike, deposit at risk, quiet dApp, no-burn) filling every field
  in sections 2+3. Each preset's `expectedStatus` is pinned against
  `forecastSim` in tests, so a preset cannot silently stop
  demonstrating its label (two presets were re-tuned during
  development when the simulation disagreed with the label).
- **Custom-edited state**: editing any field after a preset now
  un-highlights it and says "Custom — edited from a preset" (RPC and
  forecast sections). Before, the preset stayed highlighted while
  the fields no longer matched it.
- **Bug fix — invalid cap ≠ unlimited**: a typo in a current-cap
  field (`0.5 PHRS`, `-1`, `1e3`) was parsed as `null` and rendered
  as UNLIMITED, the most permissive possible policy. `parseCapField`
  now distinguishes blank (unlimited) / valid (capped) / invalid,
  and the optimizer refuses to run with an explicit empty state
  naming the bad field. Invalid already-spent likewise no longer
  silently becomes zero.

## 3. Empty states

- Sponsor-risk 0/8 empty state (above).
- Playground optimizer invalid-input empty state (above).
- Entitlements: `e === null` with no error previously rendered a
  blank page body; now an explicit "No entitlement read available —
  eligibility UNKNOWN" empty state.

## 4. Performance

Tab-only components are now lazy chunks (measured on production
build, same base):

| Chunk | Before | After |
|---|---|---|
| DeveloperHub | 66.98 kB (gzip 20.29) | 36.61 kB (gzip 10.35) |
| DeveloperPlayground | (inside DeveloperHub) | 35.57 kB (gzip 11.90), tab-only |
| SecurityCenter | 69.00 kB (gzip 18.97) | 56.19 kB (gzip 15.99) |
| AttackReplay | (inside SecurityCenter) | 16.66 kB (gzip 4.93), tab-only |

Forecast/optimizer simulations are memoized on their inputs instead
of recomputing on every render (e.g. snippet-kind switches). The
sponsor-risk freshness tick re-renders only the panel.

## 5. Screenshots (demo, labelled)

- `docs/screenshots/round7/sponsor-risk-panel-demo.png` — 7/8 judged,
  completeness bar, failure-rate truncation note visible.
- `docs/screenshots/round7/playground-forecast-presets-demo.png` —
  scenario preset row over the forecast section.
- `docs/screenshots/round7/security-mobile-demo.png` — mobile.

## Verification

- App suite: **1,065/1,065** (was 1,038; playground 88→106,
  sponsorRisk 31→40). `app/src/data/proofEvidence.ts` battery note
  updated to match; repo-wide count sweep is integration's job.
- Typecheck exit 0; production build exit 0.
- a11y audit (demo, all routes): 34 route/viewport checks,
  0 axe violations, 0 horizontal overflow. (One cold-start run
  flagged Security desktop `h1=null` while the lazy chunk was still
  loading; immediate re-run and the full audit are clean.)
