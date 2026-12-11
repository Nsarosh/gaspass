# R-23 closure evidence pack — STRUCTURE ONLY (nothing closed yet)

> **Status at 2026-12-12: R-23 is OPEN (High), streams OFF live.**
> This directory is a prepared template set (S3 docs/evidence, branch
> `r23-s3-docs`, base `22e205a`). It claims nothing. Every
> `{{PLACEHOLDER}}` must be replaced by a measured value from a real
> run before any wording here may be copied into a claim surface.
> Source of the closure definition: `gap-remaining/s1-r23/PLAN.md`
> (S1, 2026-12-12) — redeploy alone does **not** close R-23.

## Closure gate (all must hold before "closed" may be written anywhere)

1. **Code fix shipped** (PLAN F-A/F-B/F-C): mandatory finite bound at
   stream-enable (defender `globalSpendCap != 0`,
   `requiresReservation == true`, `maxSpendPerTx`/`perUserCap`/
   `sponsorBudget` nonzero); bundle-proof cap check (in-flight
   reservations counted); fallback consumes stream quota
   (`debitFallback`, catch-all, never reverts postOp). A defender cap
   alone is **not** closure — S1 probe: 12-op bundle charged
   3,420,395,000,000,000 wei = 1.71× a 0.002 ether cap.
2. **Local tests green** incl. inverted bundle-overshoot probe,
   pause/cancel/revoke quota-consumption (no double exposure),
   streams-enable reverts when bound missing, burning-`debitFallback`
   settles recorded, CH-48 postOp worst case < floor (floor re-derived
   if raised), cumulative-fallback fuzz ≤ bound. Full suite + judge
   repro exact counts recorded.
3. **Pin recomputed** for the exact registry+build
   (`scripts/recompute-controller-pin.mjs`), both constants updated in
   one change, on-chain `cast codehash` == recomputed **before**
   paymaster deploy. Rehearsal pin `0x919f0c6c…d01fc` never reused.
4. **Owner-approved redeploy** within the approved PHRS cap, fork/anvil
   dry-run receipts replacing estimates first, abort gates honoured
   (status 0, address mismatch, base fee > gate, cumulative cap).
   Old unit untouched; streams stay OFF until proof ops pass.
5. **Live proof ops** on the new unit: stream-settled op (I1
   wei-exact live), pause-fallback op (recorded, quota consumed by
   fallback amount), cap-stop rejection. Direct `handleOps` labelled
   as such; no bundler claim unless separately proven.
6. **Independent read-only verification** script run against Atlantic,
   output saved; claims.json entries added + `verify-claims.mjs` PASS
   (see `CLAIMS-ADDITIONS-PLAN.md`).
7. Only then: docs sync per `DOCS-SYNC-CHECKLIST.md` in **one** change,
   working the Tier A list in `R23-REFERENCE-INVENTORY.md`.

If any gate item fails or is skipped, the honest wording stays
"R-23 OPEN, streams OFF" and this pack records the failure instead.

## Pack structure (fill in at execution time; do not pre-fill)

```
evidence/r23-closure/
  README.md                     <- this file (gate + index)
  R23-REFERENCE-INVENTORY.md    <- stale-reference audit at 22e205a
  LIMITATIONS-UPDATE-DRAFT.md   <- exact replacement wording (placeholders)
  DOCS-SYNC-CHECKLIST.md        <- README/form/bundle/app sync sequence
  CLAIMS-ADDITIONS-PLAN.md      <- claims.json additions + verifier plan
  PREFLIGHT.md                  <- {{dry-run receipts, gas table, cap math,
                                     pin recompute output, abort gates}}
  RESULT.md                     <- {{deploy txs, blocks, addresses, costs,
                                     deviations disclosed, wallet deltas}}
  PROOF-OPS.md                  <- {{stream-settled / pause-fallback /
                                     cap-stop txs + wei identities}}
  results.json                  <- {{machine-readable mirror of RESULT+PROOF}}
  verify-r23-closure.py         <- {{read-only Atlantic checks, exit 0/1}}
  deployments/atlantic-r23-unit.json  (or repo deployments/ equivalent)
```

Mirror the shape of `evidence/full-stack-redeploy/`
(PREFLIGHT/RESULT/results.json/verify script) — same honesty rules:
deviations disclosed in the same file as the passes, exact wei
identities, no rounded headline without the exact figure beside it.

## Placeholder index (every one needs a source)

| Placeholder | Source of truth |
|---|---|
| `{{FIX_COMMIT}}` | git HEAD carrying F-A/F-B/F-C |
| `{{FOUNDRY_COUNT}}` / `{{SDK_COUNT}}` / `{{APP_COUNT}}` | exact suite output at that HEAD |
| `{{PIN}}` | recompute script + on-chain `cast codehash` (must match) |
| `{{PAYMASTER}}` `{{CONTROLLER}}` `{{REGISTRY}}` `{{DEFENDER}}` `{{POLICY}}` | deploy receipts + read-only verify |
| `{{DEPLOY_TXS}}` `{{BLOCKS}}` `{{OUTLAY_PHRS}}` `{{CAP_PHRS}}` | receipts; outlay ≤ owner cap or closure wording stops |
| `{{STREAM_OP_TX}}` + wei identity | PROOF-OPS.md; I1 exact to the wei |
| `{{FALLBACK_OP_TX}}` + quota delta | PROOF-OPS.md; `spent` delta == fallback amount (capped at accrual) |
| `{{CAP_STOP_EVIDENCE}}` | rejection tx/revert + recorded spend ≤ cap |
| `{{GLOBAL_SPEND_CAP}}` | on-chain defender read |
| `{{DATE}}` | execution date (Dhaka) |
