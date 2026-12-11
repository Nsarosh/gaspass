# R-23 docs wording drafts (S3 prep — evidence-gated, do not publish yet)

Two variants. **Variant CLOSED may only be used if** the fix
(F-A/F-B/F-C) is merged, closure tests pass, the redeploy in
`RUNBOOK.md` executed, and every verification box passes with filed
evidence. Otherwise Variant OPEN (current truth) stands, updated only
with whatever partial evidence actually exists. Placeholders in
`<angle brackets>` are filled from evidence, never estimated.

## Variant OPEN (use until closure is proven — current state)

LIMITATIONS item 1 (replace only the dated-evidence sentence when new
local evidence lands; keep "OPEN" until live proof):

> **R-23 OPEN (High).** The pause/cancel/revoke fallback path is
> mechanism-safe only: every episode settles base-only and is recorded
> (no unrecorded drain), but consumes zero stream quota and repeats
> without limit, so cumulative sponsor loss relative to stream accrual
> is unbounded. A 12-op single-bundle probe (2026-12-12) further showed
> the defender `globalSpendCap` is not bundle-proof: validation is
> `view`, so one bundle charged 3,420,395,000,000,000 wei against a
> 2,000,000,000,000,000 wei cap (1.71×), all recorded. Streams are OFF
> on every live unit (`streamController == address(0)`), so the exposed
> path is not armed. Closing R-23 requires a code fix (mandatory
> finite bound at stream-enable, bundle-proof cap check, fallback
> quota consumption) plus a redeploy with a recomputed controller pin;
> until that is live and verified, no closure is claimed.

README / form one-liner (unchanged in substance):
"R-23 OPEN (High), streams OFF on the live deployment, no public
bundler — disclosed in `docs/LIMITATIONS.md`."

If the fix merges but redeploy/proof has not happened, add exactly:
"The fix is implemented and locally tested (`<test refs>`); it is not
yet deployed live, so R-23 remains OPEN for the submitted
configuration." Never "fixed" without the live qualifier.

## Variant CLOSED (only after live proof, all placeholders evidenced)

LIMITATIONS item 1 replacement:

> **R-23 CLOSED (was High) on the R-23 unit; OPEN on older units.**
> The pause/cancel/revoke fallback previously consumed zero stream
> quota and repeated without a cumulative bound, and the defender cap
> could be overshot by a single bundle (12-op probe: 1.71× cap).
> Closure, live on Pharos Atlantic (chain 688689) since `<date>`:
> stream-enable now requires a nonzero defender `globalSpendCap`,
> mandatory reservations, and finite policy caps (F-A); validation
> counts in-flight reserved worst case so a bundle cannot overshoot
> the cap (F-B, inverted probe: 12-op bundle total `<wei>` ≤ cap
> `<wei>`); fallback settlement debits stream quota by
> min(settled, accrued) (F-C), so pause/cancel/revoke leaves no double
> exposure. New unit: paymaster `<addr>`, controller `<addr>`
> (codehash pin `<hash>`, recomputed for registry `<addr>`), policy
> `<policyId>`, stream cap 0.005 PHRS. Live proof (direct
> `EntryPoint.handleOps`, bundler unproven): stream-settled op
> `<tx>` I1 wei-exact; pause-fallback op `<tx>` recorded base
> settlement with stream `spent` increased by `<wei>`; post-unpause
> remaining quota `<wei>` reflects both debits. Evidence:
> `evidence/r23-closure/`. Residual bounds, stated plainly: cumulative
> fallback loss is bounded by min(defender cap, policy caps, deposit)
> — not zero; a compromised sponsor can still drain its own policy's
> deposit (MED-1 bound unchanged); the singleton, per-policy unit,
> scoped proof unit, and previous full-stack unit remain streams-OFF
> with the old code, where R-23 stays OPEN-but-unarmed. No
> production-ready or fully-secure claim is made.

LIMITATIONS item 5 replacement (streams):

> **Streams ON on the R-23 unit only.** Stream-settled I1 proven live
> (`<tx>`, wei-exact) via direct `handleOps`; bundler transport
> remains unproven. `PostOpRevertReason` live decoding: `<still
> unproven — no live instance / proven by tx …>`. All other live
> units keep streams OFF.

README boundary lines: replace "R-23 OPEN, streams OFF" with
"R-23 closed on the R-23 unit (streams ON, capped; older units
streams-OFF), no public bundler — see `docs/LIMITATIONS.md` items
1 and 5." Update every occurrence (README ×3, SUBMISSION_README,
FINAL_FORM_DRAFT, make_preview.py) in the same change; grep
`R-23 OPEN` must return only historical/older-unit references.

Form answer (short): "R-23 (unbounded stream-fallback repetition) is
closed on the current unit: mandatory finite caps + bundle-proof
defender cap + fallback quota debit, proven live with a
stream-settled op and a pause-fallback op (tx hashes in
`evidence/r23-closure/`). Older units remain streams-OFF. Direct
handleOps only; no bundler claim."

## Gap-remaining evidence integration plan

1. `evidence/r23-closure/` (new): RESULT.md (tx table, cost ledger vs
   0.15 cap, pin recompute output, proof-op accounting wei-exact),
   dry-run receipts, verify script + full output, snapshot
   before/after JSON (method: read-only RPC, same fields as
   `evidence/r23-redeploy-prep/snapshot-2026-12-12.json`).
2. `deployments/atlantic-r23-unit.json` (new record; historical
   records untouched), mirroring `atlantic-full-stack-unit.json`
   schema + `streamController`, `streamsEnabled: true`, `streamId`,
   pin hash.
3. `docs/R23_STREAMS_HARDENING.md`: append closure section (F-A/F-B/F-C
   design, inverted-probe numbers, CH-48 measurement, live proof
   links); keep the original characterisation intact above it.
4. `docs/LIMITATIONS.md` items 1+5, README, SUBMISSION_README,
   FINAL_FORM_DRAFT, make_preview.py: Variant CLOSED wording, one
   change, grep sweep for stale "R-23 OPEN" / "streams OFF" claims.
5. `evidence/claims.json` + EVIDENCE_PACK_INDEX: register new claims
   only with tx/evidence pointers; submission-bundle mirrors updated
   in the same change or explicitly listed as stale.
6. Hosted demo config: point at the R-23 unit only after verification;
   label streams ON + cap; older units remain listed as streams-OFF.
7. No form/email submission as part of this integration — owner gate
   with screenshot stands.
