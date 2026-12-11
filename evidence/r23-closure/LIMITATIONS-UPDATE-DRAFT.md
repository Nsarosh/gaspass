# LIMITATIONS update draft — DO NOT APPLY until closure gate passes

> Prepared 2026-12-12 (S3). **R-23 is still OPEN; streams OFF.**
> Apply only when every gate item in `README.md` (this directory) is
> evidenced, replacing every `{{PLACEHOLDER}}` with a measured value.
> If a placeholder cannot be filled from evidence, the sentence
> containing it is deleted, not softened. Keep the "no
> production-ready / fully-secure claim" header untouched.

## 1. Header line (`docs/LIMITATIONS.md` line 3)

Replace the "Current at …" sentence's date/context with:

> Current at {{DATE}}, after the R-23 closure redeploy (cumulative
> fallback bound F-A/F-B/F-C at `{{FIX_COMMIT}}`, live proof
> `evidence/r23-closure/`). One page, no minimisation: …

(rest of header unchanged.)

## 2. Item 1 replacement (whole row)

| # | Limitation | Impact | Mitigation / why the submitted configuration still stands |
|---|---|---|---|
| 1 | **R-23 CLOSED {{DATE}} (was High, open until the closure redeploy).** The pause/cancel/revoke fallback path previously settled base-only, consumed zero stream quota, and repeated without a cumulative bound (characterised 2026-12-12: 6 post-cancel ops at 100 gwei charged 0.285 ether against 0.1 ether accrual, all recorded). The fix at `{{FIX_COMMIT}}` makes the bound structural: streams cannot be enabled unless the defender `globalSpendCap` is nonzero, the policy requires reservations, and `maxSpendPerTx`/`perUserCap`/`sponsorBudget` are all finite (F-A); the cap check counts in-flight reservations, so a bundle cannot overshoot it (F-B; pre-fix probe overshot 1.71×); every fallback episode consumes stream quota via `debitFallback` up to accrued quota, catch-all so postOp never reverts on this path (F-C). Deployed {{DATE}} as a fresh unit (paymaster `{{PAYMASTER}}`, controller `{{CONTROLLER}}`, pin `{{PIN}}` recomputed for the exact registry+build and verified on-chain before paymaster deploy; {{DEPLOY_TXS}} txs, blocks {{BLOCKS}}, outlay {{OUTLAY_PHRS}} PHRS ≤ {{CAP_PHRS}} cap; `evidence/r23-closure/RESULT.md`). Live proof: stream-settled op `{{STREAM_OP_TX}}` (I1 wei-exact: {{STREAM_WEI_IDENTITY}}), pause-fallback op `{{FALLBACK_OP_TX}}` (recorded; stream `spent` rose by exactly the fallback amount {{FALLBACK_QUOTA_DELTA}}, no double exposure), cap-stop {{CAP_STOP_EVIDENCE}} with `globalSpendCap = {{GLOBAL_SPEND_CAP}}`. Direct `handleOps` only — bundler transport still unproven (item 6). The pre-fix units (singleton/unit/full-stack) are unchanged and still carry the old behaviour with streams OFF; closure applies to the new unit only. | Residual exposure on the new unit is bounded by min(`globalSpendCap`, `sponsorBudget`, deposit) even under repeated pause/cancel/revoke episodes, including inside one bundle. A sponsor who raises the cap or disables reservations on a *new* policy re-opens the exposure by configuration — the contract prevents enabling streams in that state, it does not prevent abandoning streams. | Streams are ON only on the new unit, under the mandatory bound; every other deployed unit keeps streams OFF. The historical characterisation stays in `docs/R23_STREAMS_HARDENING.md` as the record of what was wrong and how it was proven fixed. Test gates at closure HEAD: Foundry {{FOUNDRY_COUNT}}, SDK {{SDK_COUNT}}, app {{APP_COUNT}} — a green suite is not a proof of absence of bugs (item 8). |

## 3. Item 5 replacement (streams / PostOpRevertReason)

> **Streams ON on the R-23 closure unit only; stream-settled I1 proven
> live {{DATE}}** (op `{{STREAM_OP_TX}}`, {{STREAM_WEI_IDENTITY}},
> direct `handleOps`, bundler unproven). All earlier units keep
> streams OFF. `PostOpRevertReason` live decoding: {{either "proven
> live by {{TX}}" or the unchanged "still unproven (no live
> instance)" — whichever the evidence supports; do not upgrade by
> implication}}.

## 4. Companion headers (same change, same placeholders)

- `docs/R23_STREAMS_HARDENING.md` banner → "R-23 CLOSED {{DATE}} on
  the closure unit (`evidence/r23-closure/`); §§1–4 are the historical
  characterisation and remain accurate for the pre-fix code/units.
  Streams ON only on `{{PAYMASTER}}` under the mandatory bound."
  §5 checklist ticked with evidence links, not deleted.
- `docs/THREAT_MODEL.md`: R-23 entry status → closed-with-bound,
  citing F-A/F-B/F-C + proof txs; keep the threat description.
- README honest-limits cells / residual-risk section: "R-23 OPEN,
  streams OFF" → "R-23 closed {{DATE}} on the closure unit (bounded
  fallback, live proof); streams OFF on all earlier units; no public
  bundler" — only where the sentence is a current-status claim
  (Tier A list); dated history stays.

## 5. Wording that must never appear

- "fully secure / production-ready / R-23 fixed everywhere" — closure
  is per-unit; old units are unchanged.
- Any closure sentence without its tx/evidence pointer beside it.
- "Streams enabled" without naming which unit and which cap.
