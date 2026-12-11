# claims.json additions plan — R-23 closure (plan only, no entries yet)

> Prepared 2026-12-12 (S3). Current file: `evidence/claims.json`,
> schema `gaspass-claims/1`, generated 2026-12-12, chainId 688689,
> 11 claims (kata ×5, op2–op5, op1-failed, willpay-adapter-ledger),
> verified offline by `node scripts/verify-claims.mjs` (recomputes
> every wei identity, cross-checks
> `evidence/challenge-sponsor/results.json`).
> **No R-23 claim may be added until the live proof ops exist.**
> Prediction-only entries (receipt `null`, like kata-exact-edge) are
> for boundary arithmetic, never for "closure" — closure claims need
> receipts.

## Proposed entries (fill from PROOF-OPS.md receipts only)

### 1. `r23-stream-settled-live`
```json
{
  "id": "r23-stream-settled-live",
  "kind": "erc4337-userop-stream-settled",
  "prediction": {
    "worstCaseGwei": "{{from reserve/preflight record}}",
    "expected": "stream-settled, I1 wei-exact, direct handleOps (bundler unproven)"
  },
  "receipt": { "tx": "{{STREAM_OP_TX}}", "block": 0, "status": 1, "gasUsed": "{{}}" },
  "wei": {
    "actualGasCostGwei": "{{}}", "settledGwei": "{{}}",
    "streamPortionGwei": "{{}}", "basePortionGwei": "{{}}",
    "reserveGwei": "650000", "unspentGwei": "{{}}",
    "quotaDeltaWei": "{{stream spent delta}}",
    "depositDeltaWei": "{{EntryPoint deposit delta}}"
  },
  "source": "evidence/r23-closure/results.json"
}
```
Verifier must recompute: `streamPortion + basePortion == settled ==
actualGasCost + reserve` and `actual + unspent == settled` (I1), and
`quotaDeltaWei == streamPortion` in wei.

### 2. `r23-pause-fallback-quota-consumed`
```json
{
  "id": "r23-pause-fallback-quota-consumed",
  "kind": "erc4337-userop-pause-fallback",
  "prediction": {
    "expected": "paused between validation and postOp: settles base, recorded, stream spent rises by min(fallback, accrued) — no double exposure"
  },
  "receipt": { "tx": "{{FALLBACK_OP_TX}}", "block": 0, "status": 1, "gasUsed": "{{}}" },
  "wei": {
    "actualGasCostGwei": "{{}}", "settledGwei": "{{}}",
    "fallbackWei": "{{}}", "accruedQuotaWeiBefore": "{{}}",
    "spentDeltaWei": "{{must equal min(fallbackWei, accruedQuotaWeiBefore)}}",
    "depositDeltaWei": "{{}}"
  },
  "source": "evidence/r23-closure/results.json"
}
```

### 3. `r23-cap-stop-rejection`
```json
{
  "id": "r23-cap-stop-rejection",
  "kind": "defender-cap-rejection",
  "prediction": {
    "globalSpendCapWei": "{{GLOBAL_SPEND_CAP}}",
    "expected": "op that would exceed cap (counting in-flight reservations) rejects; recorded spend stays <= cap"
  },
  "receipt": { "tx": "{{TX or null if validation-only eth_call}}", "block": 0, "status": 1, "gasUsed": "{{}}" },
  "wei": { "recordedSpendWei": "{{<= cap}}", "worstCaseWei": "{{}}" },
  "source": "evidence/r23-closure/results.json"
}
```
If the rejection is only observable via `eth_call` simulation, say so
in `kind`/`expected` and set `receipt: null` — never dress a
simulation as a receipt.

## Verifier + file changes at execution time
- [ ] Extend `scripts/verify-claims.mjs`: new kinds above, identities
      as stated, cross-check `evidence/r23-closure/results.json`
      (in addition to the existing challenge-sponsor cross-check);
      unknown kind = hard fail (no silent skip).
- [ ] Update top-level `generated` date + `note`: add "R-23 closure
      claims are receipt-backed live proof on the closure unit only;
      pre-fix units unchanged, streams OFF there; direct handleOps,
      bundler unproven." Keep the native-0x53 not-claimed sentence.
- [ ] Mirror to `submission-bundle/evidence/claims.json`
      byte-identical; manifest row regenerated (see
      DOCS-SYNC-CHECKLIST.md §5).
- [ ] Negative test: tamper one wei in a copy → verifier FAILs
      (same standard as the existing 1-wei tamper check).
