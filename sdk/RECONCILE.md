# Receipt Reconciliation Verifier (`sdk/src/reconcile.ts`)

Phase 8.5.88 Session 3, S4. Offline-first, pure, typed. **No network calls,
no signing, no chain reads in the core path** — the caller supplies evidence
it already holds, and the verifier decides whether the pieces agree.

## Why this exists

A sponsorship SDK/bundler saying "success" is a claim, not proof. The
dangerous failures are quiet ones: a bundler receipt for a different
UserOp, `success: "false"` (a truthy string) coerced to success, a quota
debit that does not equal the reserve, a settlement recorded twice, or a
timed-out submission re-submitted while the original later lands. This
module turns "did it really settle the way we think?" into structured,
auditable checks with a single verdict.

## API

```ts
import { reconcileReceipt, isReconciled } from 'gaspass-sdk';

const result = reconcileReceipt({
  submission,   // what was submitted + caller expectations
  bundler,      // optional bundler claim (SDK UserOperationReceipt or raw JSON)
  chainReceipt, // caller-fetched chain receipt + raw logs and/or decoded events
  accounting,   // quota/balance before-after, settlements, I1 inputs
  options,      // requirements + expected events/topics/addresses
});
result.verdict;       // 'reconciled' | 'mismatch' | 'ambiguous' | 'inconclusive'
result.checks;        // every check: { id, status: pass|fail|unknown|skipped, detail, expected?, actual? }
result.failedChecks;  // status === 'fail'
result.unknownChecks; // status === 'unknown'
result.outcome;       // { transactionHash, userOpHash, receiptStatus, success }
```

Wei/gas fields accept `bigint` (preferred), safe-integer numbers, decimal
strings, or `0x` hex quantities, so raw JSON-RPC evidence can be passed
verbatim. Malformed JSON-shaped evidence never throws — it becomes
failed checks. (Hostile objects with throwing getters/Proxies are
caller bugs, not evidence, and may still throw.) The same settlement
or reserve seen in two sources (accounting record, decoded event,
raw log) must agree field-for-field across sources, and a rejected
or still-pending submission can never reconcile.

### Inputs

- **submission**: `kind` (`userOperation` | `directTransaction`),
  `userOpHash` / `transactionHash`, `sender`, `nonce`, `outcome`
  (`accepted` | `pending` | `rejected` | `timeout` | `ambiguous` |
  `unknown`), and expectations: `expectedSuccess`,
  `expectedReceiptStatus`, `expectedReserveWei`, `expectedQuotaDebitWei`.
- **bundler**: `userOpHash`, `sender`, `nonce`, `success`,
  `actualGasCost(Wei)`, `actualGasUsed`, `logs`, inner `receipt`
  (`transactionHash`, `status`, `blockNumber`, `gasUsed`). Accepts the
  SDK's parsed `UserOperationReceipt` shape directly.
- **chainReceipt**: `transactionHash`, `userOpHash`, `status`
  (`success`/`reverted` or raw `0x1`/`0x0`), inner-call `success`
  (UserOperationEvent), `actualGasCost(Wei)`, `gasUsed`,
  `effectiveGasPriceWei`, `feeWei`, raw `logs` and/or decoded `events`.
  Raw `QuotaReserved` and `SpendSettled` logs are decoded by topic0
  (`QUOTA_RESERVED_TOPIC0`, `SPEND_SETTLED_TOPIC0`).
- **accounting**: `quotaBeforeWei`/`quotaAfterWei`,
  `expectedQuotaDebitWei`, `reserveWei`, sender/sponsor balance
  before/after with expected deltas, `feeWei`, `settlements[]`
  (accepts `SpendSettlement` from `status.ts`), and `i1`
  (`actualGasCostWei` + `unspentReserveWei`/`basePortionWei` =
  `settledCostWei`).
- **options.requirements**: `chainReceipt` (default `true`), `logs`
  (default `true`), `bundlerLogs` (default `true`), `accounting`
  (default `false`), `settlement` (default `false`).
  `expectedEventNames` / `expectedLogTopics` / `expectedLogAddresses`
  pin required log evidence. `quotaDebitSource`
  (`basePortion` | `settledCost` | `reserve`) optionally derives the
  expected quota debit from a settlement; by default no derivation is
  guessed, because a stream can absorb part of a GasPass settlement.

## Verdict meanings

| Verdict | Meaning | Caller action |
|---|---|---|
| `reconciled` | Every required check passed; submission, chain receipt, logs/events, and supplied accounting agree exactly (wei-exact, no tolerances). | Trust the outcome as evidenced. |
| `mismatch` | At least one check failed: contradiction or present-but-malformed evidence (wrong hash, `success:"false"`, garbage status, negative cost, quota-delta mismatch, duplicate settlement, bundler-vs-chain disagreement, removed log, …). | Do **not** trust the claimed outcome. Investigate; do not blindly re-submit. |
| `ambiguous` | Submission outcome was `timeout`/`ambiguous`/`unknown` and no chain receipt has resolved it. The op may still land. | Check the chain by hash/nonce before any re-submit (same-nonce re-submit is a replay). |
| `inconclusive` | Evidence is missing (no chain receipt, missing logs, missing required accounting, …). Nothing contradicts, but nothing is proven. | Fetch the missing evidence. Missing evidence is never treated as success. |

Precedence: `mismatch` > `ambiguous` > `inconclusive` > `reconciled`.
A bundler/SDK success claim alone can never produce `reconciled` — a
matching chain receipt is required. Skipped checks (evidence class not
supplied and not required) do not block reconciliation, and are reported
as `skipped` so an evaluator can see exactly what was *not* checked.

Important semantics:

- **Inner revert ≠ inclusion failure.** A UserOp with `success: false`
  inside a successful `handleOps` transaction reconciles when that was
  expected. Likewise a ChallengeSponsor transaction with receipt status
  `0` that still reserved quota reconciles (boundary example below).
- **Settlement `actualGasCost` is not compared to the
  UserOperationEvent/bundler `actualGasCost`.** The former is measured
  before `postOp`, the latter after; they legitimately differ. The
  checked identity is the contract invariant
  `streamPortion + basePortion == actualGasCost + postOpGasReserveCost`.
- **Duplicate detection is per evidence source.** The same settlement
  seen as an accounting record and as a chain `SpendSettled` log is one
  settlement; two within either source is a duplicate.
- **Ambiguous-then-landed resolves.** `outcome: 'timeout'` plus a later
  matching chain receipt reconciles, with check
  `submission.ambiguous-resolved` recording the resolution.

## Worked examples (real evidence, Pharos Atlantic 688689)

Source: `evidence/challenge-sponsor/` (`boundary1-a-run0.json`,
`control-b-run1.json`, `verification.json`, `RESULTS.md`). Both are
type-`0x53` sponsored transactions, reserve
`150,000 gas × 1 gwei = 150,000,000,000,000 wei` (0.00015 PROS), payer
ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`.
Full fixtures are in `sdk/test/reconcile.test.ts`.

### Boundary A `run(0)` — approved-then-revert → `reconciled`

- Tx `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
  block 34,405,531, sender `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`,
  nonce 46, receipt status **`0x0`** (target reverted).
- `QuotaReserved` log present: reserved 150,000,000,000,000 wei,
  remaining 19,850,000,000,000,000 wei.
- Quota 20,000,000,000,000,000 → 19,850,000,000,000,000 wei
  (0.02 → 0.01985 PROS): delta = reserve exactly, kept despite revert.
- Sender balance delta **0**; gasUsed 34,233 × 1 gwei =
  fee 34,233,000,000,000 wei; sponsor vault delta = −fee exactly.
- With `expectedReceiptStatus: 'reverted'` and accounting required, the
  verdict is `reconciled`. Status 0 is the *expected* outcome here, not
  a failure — the accounting is what proves sponsorship behaved.

### Control B `run(1)` — clean success → `reconciled`

- Tx `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
  block 34,405,552, sender `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF`,
  nonce 2, receipt status **`0x1`**.
- `QuotaReserved`: reserved 150,000,000,000,000 wei, remaining
  9,850,000,000,000,000 wei. Quota 0.01 → 0.00985 PROS, delta = reserve.
- Sender delta **0**; gasUsed 34,266, fee 34,266,000,000,000 wei,
  vault delta = −fee. Verdict `reconciled`.

### GasPass op2/op3 I1 identities → `reconciled`

Realised + unspent reserve = settled cost, wei-exact
(`SUBMISSION_README.md` live proof):

- op2 (unit), tx `0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
  block 34,356,572: 677,057 + 241,184 = **918,241 gwei**.
- op3 (singleton), tx `0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`,
  block 34,356,647: 644,597 + 256,574 = **901,171 gwei**.

A 1-wei perturbation of either identity flips the verdict to `mismatch`
(pinned in tests). There is no tolerance anywhere in this module.

## How a judge independently verifies

1. **Re-run the tests**: `cd sdk && npx vitest run test/reconcile.test.ts`
   (25 tests: real boundary/control fixtures, op2/op3 I1, synthetic
   SpendSettled, adversarial malformed receipts). Full suite:
   `npm test`; types: `npm run typecheck`; build: `npm run build`.
2. **Check the fixtures against source evidence**: compare the hashes,
   quota before/after, log topics/data, and fees in
   `test/reconcile.test.ts` with `evidence/challenge-sponsor/*.json`.
3. **Verify on-chain independently**: fetch each tx hash from an Atlantic
   RPC/explorer (`eth_getTransactionReceipt`), confirm status, the
   `QuotaReserved` log (topic0 `0x4efe7c07…a599`), and quota/balance
   state at block−1 vs the receipt block; feed those values into
   `reconcileReceipt` and confirm `reconciled`. Then mutate one value
   (e.g. quota-after by 1 wei, or `success` to the string `"false"`)
   and confirm the verdict flips to `mismatch`.
4. **Confirm no hidden trust**: `reconcile.ts` imports only types
   (`UserOperationReceipt`, `SpendSettlement`); it contains no fetch,
   RPC, signing, or storage code.

## Limitations (honest scope)

- **Offline inputs are trusted as provided.** Reconciliation proves the
  supplied submission/bundler/receipt/accounting pieces are mutually
  consistent and well-formed. It does **not** prove the supplied chain
  receipt is genuine — chain truth requires the caller to fetch the
  receipt (and before/after state) from an RPC they trust, ideally
  cross-checked. A fabricated but internally consistent evidence bundle
  will reconcile; that is the caller's evidence-provenance boundary.
- **No finality/reorg policy.** A log marked `removed: true` fails, but
  confirmation depth is the caller's decision: pass receipts only after
  the depth they require.
- **Only known event shapes are decoded from raw logs**
  (`QuotaReserved`, `SpendSettled`). Other events should be supplied as
  decoded `events[]` or pinned via `expectedLogTopics`.
- **Quota semantics are caller-declared.** ChallengeSponsor reserve
  debit, GasPass base-portion debit, and settled-cost debit differ; the
  verifier checks the expectation the caller states (or explicitly
  derives via `quotaDebitSource`) and otherwise refuses to guess.
- **One submission per call.** Batch/bundle-level reconciliation
  (multiple UserOps per `handleOps` tx) is done by calling once per op
  with that op's events/settlement; cross-op bundle accounting is out
  of scope.
