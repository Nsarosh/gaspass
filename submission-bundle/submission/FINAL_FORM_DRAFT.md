# GasPass — Final Submission Form Draft (paste-ready, NOT submitted)

**Submission status (2026-12-15): NOT submitted yet** — final
proof-pack form due before 19 Dec 2026, 21:59 Asia/Dhaka
(23:59 UTC+8); owner go + live-form screenshot first.
Sync note (2026-12-16): the counts in this document were synced on 2026-12-16 (app 1,931/1,931; npm `gaspass-sdk` v0.1.36, published suite 1,091/1,091; repo suite 1,091/1,091 = published); the 2026-12-15 date above is the native-proof/status date, not the count-sync date.
**Current counts:** Foundry 1,954 · SDK 1,091/1,091 · app 1,931 ·
detector 404/404 · monitor 76/76 ·
claims 99/99 · npm `gaspass-sdk` v0.1.36 · demo v15 (shows the 21 sponsored + 8 declines proof).
Any different count in this draft is labelled **historical**
(recording/deployment time) — not current.


**Track 1 native sponsorship funded + live-proven (2026-12-13, extended 2026-12-15 M/F and 2026-12-16 round-3; 2 + 6 M + 5 F + 8 round-3 = 21 sponsored):** organizer locked 205 PROS (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573, from `0xad03fe9b8b61a5b8a840f092e993370e214cec6b`); grant tx `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`; boundary A `run(0)` type-0x53 status 0 tx `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`; control B `run(1)` status 1 tx `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`; sender delta 0 wei both (historical Dec-13: 204.999772581 PROS locked then); Dec-15 M sequence added 6 sponsored (18 broadcasts, 18/18 PASS), the later Dec-15 F sequence added 5 more sponsored (20 attempts, 18 landed; two FC10 attempts rejected pre-landing and an FC3 post-verify runner crash disclosed in §9), and the 2026-12-16 round-3 extension added 8 more sponsored (2 node-rejected broadcasts disclosed in evidence/native-round3/RESULT.md) — **21 sponsored cumulative (2 + 6 + 5 + 8)**, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS, cap 10 gwei, budgets 0/0 fail-closed**. Evidence `evidence/native-funding-live/RESULT.md` (Dec-13 pair) + `evidence/native-proof-extended/RESULT.md` (Dec-15 M sequence) + `evidence/native-proof-extended-f/RESULT.md` (Dec-15 F sequence, 20 attempts / 18 landed) + `evidence/native-decline-broadcasts/RESULT.md` (2026-12-16 decline 8/8 landed + 6 config, D4/D7 in evidence/native-round3/RESULT.md; extended sequences 38 attempts / 36 landed historical, separate line). Demo v9 predates funding and v13 predates the Dec-15/16 extensions to 21 sponsored and the 8 declines (both historical recordings); the latest public demo is v15, recorded 2026-12-16, current for the 21 sponsored + 8 declines proof (§6A).

Truth-synced 2026-12-16 for the extended native proof (21 sponsored cumulative after the Dec-15 M + F sequences and the Dec-16 round-3 sequence (2 + 6 M + 5 F + 8 round-3), 204.997850804 PROS locked, budgets 0/0; app count
1,931/1,931, 34 suites (supplied-brief S2 +5; sponsor-inspector +21 and health-gauge +48 before it); Track 1 primary stated consistently). **The submission form has
NOT been submitted.** Owner final go + live-form screenshot remain
hard gates (see `SUBMISSION_DAY_RUNBOOK.md`). Frozen per-track
variants: `FORM_TRACK1_FROZEN.md` (**primary — Track 1 funded
2026-12-13**) and `FORM_TRACK2_FROZEN.md` (superseded-but-kept); this
file remains the full-length source draft. **Paste rule: copy form
blocks only from `FORM_TRACK1_FROZEN.md` / this draft — never from
checklists, previews or memory — and the track pasted must be
`Custom willPay Policy Contract`.** Freeze + pre-submit checklist:
`FEATURE_FREEZE_CHECKLIST.md` (registration Discord/Telegram still
owner-supplied; screenshot + owner go hard gate).

Current state, stated once here and used throughout:
- Organizer reply received 2026-12-12 (cohort_50 active; Track 1
  path: wire SponsorRegistry lifecycle, deploy, set registry cap,
  verify, reply with address before 16 Dec 23:59 UTC+8).
- Native sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`
  deployed 2026-12-12, SponsorRegistry cap 10 gwei, source verified,
  **organizer-funded 205 PROS 2026-12-13, live native proof executed, extended 2026-12-15 (M + F, to 13 sponsored) and 2026-12-16 round-3 (to 21 sponsored cumulative; 2 + 6 M + 5 F + 8 round-3), locked 204.997850804 PROS wei-exact, cumulative fees 0.002149196 PROS, budgets 0/0 fail-closed**; address +
  210–220 PROS funding-request email sent 2026-12-12 22:42
  Asia/Dhaka. Live native type-`0x53` proof: boundary [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0,
  control [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1 (Dec-13), then 11 more sponsored Dec-15 (M 6 + F 5, to 13 sponsored) and 8 round-3 sponsored Dec-16 (to 21; 2 + 6 M + 5 F + 8 round-3), sender delta 0 on all 21, budgets 0/0 fail-closed;
  vault active until judging ends, remainder returns to Event Treasury
  `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`; final proof-pack form due before Dec 19 23:59 UTC+8.
- Counts: Foundry 1,954/0/0, SDK 1,091/1,091 in repo (published npm gaspass-sdk@0.1.36 suite 1,091/1,091, published suite = repo suite), app 1,931/1,931, detector 404/404, monitor 76/76.
  npm `gaspass-sdk` v0.1.36 published (`npm install gaspass-sdk`;
  preflight CLI `npx gaspass-sdk`). Node floor ≥ 20.19.
- Live UserOps: op1 failed AA95 (disclosed); op2–op5 succeeded via
  direct `handleOps`, I1 wei-exact on all four; op6 (2026-12-13)
  succeeded via a self-hosted loopback bundler, sender spent 0
  (tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
  block 34,537,038; no public Atlantic bundler).
- QuotaEngine maximal configuration live on the quota unit
  `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13,
  engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, streams OFF,
  `evidence/quota-redeploy/RESULT.md`); advisory-only on legacy units.
- Demo v15 (2:05, English voiceover + captions; royal blue +
  white UI, 205 PROS locked, Verify-All 17 PASS / 0 FAIL / 1 N/A;
  recorded before the Dec-15/16 extensions to 21 sponsored and the
  8 declines, so its native figures are recording-time history) and
  hosted demo https://nsarosh.github.io/gaspass/ are live; see §6A.
  Superseded v9 states recording-time counts only (claims 77/77, SDK
  856/856, app 1,744/1,744, npm v0.1.30) and predates native funding.

## Field-confirmation status (honest)

- Guide fetched publicly 2026-12-11 (no sign-in):
  https://daffy-helicona-72b.notion.site/Build-Gasless-on-Pharos-Developer-Challenge-42be6346f1e880538bc4d1da4389ca72?pvs=73
  — confirms: Pharos Atlantic Testnet, chain ID 688689, campaign dates
  **07/12/26 to 17/12/26** (guide text; owner confirmed 2026-12-11 that
  the binding final-submission deadline is **Sat 19 Dec 2026, 21:59
  Asia/Dhaka** — plan: ready Tue 15 Dec, submit Fri 18 Dec with 19 Dec
  buffer), 1,500 PROS across top five, registration +
  submission form links, native sponsored tx type `0x53` / 8-field
  `PaymentContext`, fee rules (app-level revert still consumes quota).
  Fetched text ends at guide §2; later sections (exact required fields)
  were **not** captured.
- Submission form fetched publicly 2026-12-11 (no sign-in, nothing filled):
  https://forms.gle/MZh3wVj4VYKg8qb36 — only the title and three track
  options were visible in fetched text:
  1. `Custom willPay Policy Contract`
  2. `Preflight Guard / Monitor (SDK or CLI)`
  3. `Minimal Gasless App or Agent`
  **All other submission-form field names/labels/order/required-ness are
  TO-CONFIRM at submission time.** This draft is therefore organised by
  content block, mapped to the known required items (Git repo, README,
  verification scripts, tx hashes) plus standard fields. At fill time,
  paste each block into the matching field; if a field has a character
  limit, use the short variant supplied.
- Registration form fetched publicly 2026-12-11 (nothing filled):
  https://forms.gle/7hU3vY5B9r3NMEKi7 — fields: Email*, Your Name / Your
  Team Name*, GitHub Profile URL*, Discord Username*, Telegram Username*,
  "Which one do you prefer?"* (Receive address pack from Pharos / Bring
  your own addresses).

## Track selection — Track 1 primary (settled)

**Primary: `Custom willPay Policy Contract` (Track 1).** The Gap 4
`GasPassNativeSponsor` ISponsor.willPay sponsor is deployed
2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` with
registry cap 10 gwei set, organizer-funded 205 PROS 2026-12-13 with
live native proof (21 sponsored cumulative, sender delta 0 on all 21) — so the
entry is presented as a live `Custom willPay Policy Contract`
(Track 1) entry (see §5 and `REGISTRATION_TRACK_OWNER_PACK.md` §3
for the full 3-track mapping). The preflight guard/monitor (SDK
policy simulation, quota explainability, receipt reconciliation,
preflight-guard CLI `sdk/PREFLIGHT_CLI.md`, read-only
detector/monitor) is a **supporting component** of the entry, not
the selected track; likewise the ERC-4337 paymaster system and the
parity-only native willPay adapter (own-funded policy ledger,
Decision 0/8/9 parity, holds no funds, pays no gas) are supporting
evidence, not the Track 1 mechanism claimed.
**Form variants (countsync 2026-12-14):** `FORM_TRACK1_FROZEN.md`
(Custom willPay Policy Contract) is the **primary** paste-ready
variant — its funding gate passed on-chain 2026-12-13 (205 PROS
locked). `FORM_TRACK2_FROZEN.md` (Preflight Guard / Monitor) is
superseded-but-kept as history/fallback. Re-verify the locked balance
on-chain at fill time and state it exactly.

---

## 1. Project name

```
GasPass
```

## 2. Tagline (one line)

```
Native Pharos gas sponsorship, policy-capped, wei-exact: 21 sponsored txs, sender paid 0 wei on every one; 204.997850804 of 205 PROS still locked.
```

Short variant (≤100 chars):

```
Gas sponsorship infrastructure for Pharos Atlantic with wei-exact, verifiable settlement.
```

## 3. Track / category

```
Custom willPay Policy Contract
```
[Track 1 primary — organizer-funded 205 PROS + live native proof
2026-12-13; see track note above. The preflight guard/monitor (SDK
simulation, CLI, detector/monitor) and the ERC-4337 paymaster are
supporting components, not the selected track.]

## 4. Short description (~120 words)

```
GasPass is native-first gas-sponsorship policy infrastructure for
Pharos Atlantic (chain ID 688689), entered as a Custom willPay Policy
Contract. GasPassNativeSponsor enforces per-sender caps,
deny-by-default target/selector allowlists, replay protection and
freeze on native sponsored transactions (type 0x53); quota keeps the
worst-case reserve, locked funds pay only the actual fee. The
organizer locked 205 PROS; live proof is 21 sponsored transactions
with sender delta 0 wei on every one, plus 8 decline broadcasts
covering all 8 decision codes on-chain, leaving 204.997850804 PROS
locked wei-exact, budgets 0/0 fail-closed. The same policy layer
ships as an ERC-4337 paymaster with a TypeScript SDK + CLI on npm
(gaspass-sdk v0.1.36) for offline simulation and wei-exact
reconciliation: Verify-All 17 PASS / 0 FAIL / 1 N/A,
./judge-repro.sh 7/7, claims 99/99.
```

## 5. Long description

```
Problem. Sponsoring another user's gas means underwriting whatever their
transaction declares. On Pharos this is sharper than on stock EVM chains:
quota is reserved by declared gasLimit x maxFeePerGas while settlement
charges gasUsed x fee only, so an operation declaring a huge limit
locks up that much quota/budget at approval time even if execution
is trivial. A sponsor therefore needs validation-time bounds on declared
gas and spend, quota/budget accounting that cannot be raced or silently
under-recorded, and a way to prove afterwards that settlement happened
exactly as claimed.

Solution. GasPass is that layer, as contracts + SDK + read-only dashboard:
- Contracts: GasPassRegistry (policies, authorization, quota/budget
  ledgers), GasPassPaymaster (validation bounds, reserve-inclusive postOp
  settlement), QuotaEngine (15 hierarchical quota dimensions,
  reservations, freeze), ScopedAuthorization (EIP-712 scoped
  authorizations, target/selector scope enforced per operation in
  repo contracts), SelfDefendingController (rate limits, global caps,
  circuit breaker), SponsorshipReservation (pre-reservation against the
  UserOp hash, closing the validation-to-inclusion race), GasPassNFT
  (ERC-1155 entitlement; holding it alone never authorizes),
  GasStreamController (time-accrued quota; streams OFF on the old
  live units, ON only on the latched R-23 closure unit), TrustRegistry.
- SDK (published on npm as `gaspass-sdk` v0.1.36,
  `npm install gaspass-sdk`; preflight CLI `npx gaspass-sdk`): init / activate / execute, read-only
  inspector, reservation client, one-time activation with templates and
  an example DApp, offline policy simulation (simulatePolicy), quota
  explainability (structured boundary/current/limit/remaining/
  remediation records), and receipt reconciliation (reconcileReceipt)
  that checks submission, bundler claim, chain receipt/logs and
  quota/balance accounting wei-exactly, with no tolerances. It never
  takes a raw private key. Also: explainable sponsor-risk indicators
  (no opaque score; UNKNOWN stays UNKNOWN), a quota cap-change guard,
  an EIP-5792 `wallet_sendCalls` helper, a runnable ERC-7677 paymaster
  RPC server example with integration templates, and a generated API
  reference (357 exports) kept fresh by a CI gate.
- Dashboard: read-only Sponsor Intelligence, policy engine + simulator,
  proof/evidence screens. Environment, RPC connection,
  configured-address check and the historical verified deployment record
  are separate trust axes; demo/disconnected/unverified states can never
  render HEALTHY, and every metric carries provenance.
- Preflight-guard CLI (npm --prefix sdk run preflight -- ...): given a
  declared gas limit, max fee and remaining quota, it predicts
  accept/reject/limited before any transaction is sent — no network,
  wallet, signing, secrets or quota consumed — reporting the exact
  boundary (Decision 0 Approved / 8 GasLimitTooHigh / 9
  InsufficientBudget, the recorded ChallengeSponsor parity codes),
  shortfall and remediation, with exit codes 0 accept / 2 reject /
  3 limited / 1 usage error so a pipeline can gate on it. It predicts
  against the snapshot supplied on the command line; it does not prove
  that snapshot is current (a stale snapshot downgrades accept to
  limited). Guide: sdk/PREFLIGHT_CLI.md.
- Detector/monitor: read-only Python detector (404/404) + monitor daemon
  (76/76, cursor pipeline, fail-closed, never transacts; operator-run,
  no hosted service) plus a browser-local live detector feed on the
  Sponsor Intelligence screen (bounded 10,000-block window, UNKNOWN on RPC failure/empty
  window — never rendered healthy unverified).

How sponsorship works. An admin creates a policy (caps, budgets,
target/selector allowlists, expiry); the sponsor funds the paymaster's
EntryPoint deposit. A policy spends only while also allowlisted on the
paymaster (default deny) — two independent gates. The sponsor authorizes
the user's smart account once; repeated sponsored calls then need no
sponsor action. The SDK pre-reserves the worst-case cost before signing.
validatePaymasterUserOp enforces liveness/circuit breaker, policy active,
user authorized, entitlement re-checked in the registry,
target/selector allowlist (empty = deny), the declared-gas bound
callGasLimit + verificationGasLimit + preVerificationGas <= maxGasPerTx
plus per-component caps, worst-case cost vs maxSpendPerTx, per-user
quota/daily limits, sponsor budget and global caps, rate limits, and
reservation validity. postOp settles reserve-inclusively; a reverted
inner call still settles, because the sponsor paid and the spend must be
recorded.

Six topologies are deployed on Atlantic: a singleton paymaster, a
per-policy unit paymaster (a compromised sponsor is bounded to its own
policy's deposit), a minimal ScopedAuthorization proof unit, a
full-stack unit (per-op scope enforcement + defender + reservation,
streams OFF, grant registered, live scope discrimination verified),
the R-23 closure unit (stream-bounds latch on, streams ON there
only, closure paymaster
0x810E992D7ED36b8F39C9e1896259A7fBe792454b; R-23 remains
OPEN-but-unarmed on the older units with streams OFF), and the
QuotaEngine maximal quota unit (2026-12-13, paymaster
0x73570EC757E9d7a717E1f5B485874C8146299D2A, streams OFF, maximal
live there only).
VerifyDeployment: 24 passed / 0 failed / 0 warnings (historical
deployment record, commit 91998ce). Live proof is six UserOps
(op1–op6): op1 failed on-chain (AA95 out of gas, diagnosed by
replay, fix recorded), op2–op5 succeeded via direct handleOps with
the accounting identity
realised + unspent reserve = settled exact to the wei
(677,057 + 241,184 = 918,241 gwei; 644,597 + 256,574 = 901,171 gwei;
534,051 + 378,071 = 912,122 gwei; 680,425 + 243,420 = 923,845 gwei).
Honest scope: op2/op3 were empty-batch no-ops under empty
allowlists. op4 (2026-12-11) then proved a real target call:
ReferenceApp run(1) executed through the unit paymaster via direct
EntryPoint.handleOps (tx
0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168,
block 34,421,761, success=true, actualGasCost 534,051 gwei, I1
wei-exact: settled 912,122 = 262,122 + 650,000; realised 534,051 +
unspent 378,071 = 912,122 gwei; policy ACTIVE with the single
allowlist ReferenceApp / 0xa444f5e9; net spend 0.000598683 PHRS vs
0.0010 cap; evidence/live-target-call/). op4 used direct handleOps. Deviation disclosed in the evidence: the
handleOps gasLimit (1,104,170) was below the declared 1,170,000 plan
check; it succeeded.
op5 (2026-12-12) then proved the same real target call through the
full-stack unit under a registered scoped grant: ReferenceApp run(1)
via direct handleOps (tx
0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1,
block 34,440,348, success=true, actualGasCost 680,425 gwei, I1
wei-exact: settled 923,845 = 273,845 + 650,000 gwei;
evidence/full-stack-redeploy/). In-scope validation passes and
out-of-scope validation reverts live; op5 used direct handleOps.
op6 (2026-12-13) then proved bundler transport end-to-end via a
self-hosted loopback bundler shim (bundle tx
0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c,
block 34,537,038, success=true, sender spent 0, net 0.000310968
PHRS; evidence/bundler-live/RESULT.md). No public Atlantic bundler
exists and no ERC-7562/mempool claim is made.

ChallengeSponsor boundary evidence (mandatory Step 2) is executed and
independently verified — see the transaction-hash field. It is also
re-presented as a kata-format evidence pack
(evidence/challenge-sponsor/KATA_EVIDENCE.md): six fixed-format cases
(boundary -> prediction -> receipt -> remainingBudgetWei before/after +
block height -> verdict), two broadcast cases and four zero-spend
read-only checkPayment cases, each checkable in isolation. The SDK
simulator and the preflight CLI reproduce every boundary row offline,
including the exact quota edge (reserve == remaining quota approves)
and the +1 wei over-edge (rejects); ./judge-repro.sh runs the
quickstart, a curated simulation/explainability/reconcile/preflight
test subset and the recorded Decision-parity cases from a fresh clone
with an honest PASS/FAIL verdict (no wallet, signing, secrets or
transaction; the one SDK-install step may need network).

Verification density, stated honestly for comparison (boundary
density): the live native
proof is exactly 21 sponsored transactions (Dec-13 boundary run(0) status 0 + control run(1) status 1, then 6 more Dec-15 in an 18-broadcast M sequence — 12 owner config + 6 sponsored, 18/18 PASS — covering partial budget consumption, approved-then-revert at 2 gwei, the gas-bound exact edge, allowlist-on success, freeze recovery and a final budget-to-exactly-0, then 5 more Dec-15 in the F sequence — 20 attempts, 18 landed (13 owner config + 5 sponsored) — covering the registry-cap exact edge at maxFee 10 gwei = cap, selector-cap and per-tx reserve-cap exact edges, per-sender freeze isolation and freeze recovery to budget exactly 0; sender delta 0 on all 21; extended sequences total 38 attempts / 36 landed (M 18/18 + F 18 landed of 20, historical line); separately 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid 0.000357495 PROS, locked delta 0, + 6 config set/restore; declines not counted in the 21 sponsored); F disclosures: two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain) and a runner crash in post-verify after FC3 had landed, verdict recovered read-only, step not retried), and GasPass
does not present it as more than it is — a longer multi-step live
run would exercise still more distinct live transitions, and that
remaining gap is conceded.
The density GasPass offers instead is verification a judge can
re-run in minutes: the 4 zero-spend edges (exact-edge approve,
+1-wei reject, gas-cap reject, zero-quota reject), the 6-case kata
pack, Judge Verify-All on the hosted proof screen
(https://nsarosh.github.io/gaspass/#/proof — 18 checks, 17 PASS /
0 FAIL / 1 N/A for the historical failed Op1, with the +1 gwei
tamper test flipping exactly 3 checks to FAIL so the panel is
falsifiable), claims 99/99 (node scripts/verify-claims.mjs), and
./judge-repro.sh 7/7 from a fresh clone. Two different check sets,
do not add them together: 99/99 is the offline claims verifier
(99 checks over 20 claims in evidence/claims.json); 17 PASS /
0 FAIL / 1 N/A is the hosted proof screen's Verify-All panel
(18 UI checks). Same subject, different sets, different counts. The ERC-4337 operations
op2-op6 are a separate rail and are not counted as native boundary
density. Full accounting: docs/BOUNDARY_PROOF.md ("Boundary
density").

Native willPay adapter (deployed policy ledger, parity only,
honestly labelled): Phase 8.5.97
adds an original, isolated policy adapter for Pharos's native
sponsored-transaction path (type 0x53) —
contracts/native/GasPassWillPayPolicy.sol, design in
docs/NATIVE_WILLPAY_ADAPTER.md — applying GasPass quota concepts
(per-user budget, per-selector reserve caps, deny-by-default target
allowlist, global cap, freeze, owner/operator/guardian roles) with a
pure-view checkPayment returning an explanation-friendly Decision
(codes 0/8/9 match the proven ChallengeSponsor behaviour; codes
1/2/3/4/6 are GasPass-local extensions, labelled as such) and
reserve-kept-on-revert settlement modelling the observed native
semantics. It holds no funds and pays no gas. Deployed 2026-12-11 at
0x044636D5c9C8c1d8061FACBBa4722183f3242DfA (deploy tx
0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c,
block 34,422,035, code 6,438 B) as an own-funded, self-administered
policy ledger; boundary checks 6/6 matched prediction (Decision 0
exact-edge; 9 over-edge, shortfall exactly 100,000 wei; 8 at gasLimit
300,001; 9 zero-budget) and one consume (remaining 0.02 -> 0.01985) +
settle(false) kept the reserve with no refund
(evidence/native-willpay-adapter/). This is Decision parity of policy
behaviour only, NOT live native type-0x53 sponsorship for the ledger
(live native runs through GasPassNativeSponsor below), and
our checkPayment(address,address,bytes4,uint256,uint256) ABI differs
from ChallengeSponsor's checkPayment(PaymentContext) ABI, so if the
protocol calls the payer contract this deployed ledger as-is cannot
answer. Gap 4 therefore adds a separate, additive
GasPassNativeSponsor (contracts/native/ISponsor.sol +
GasPassNativeSponsor.sol): an ABI-compatible
ISponsor.willPay(PaymentContext) returns (bool) adapter (selector
0x1e0cf379) with the ChallengeSponsor-shaped checkPayment preview,
per-sender-only writes, replay protection, caps/allowlist/freeze and
reserve-kept-on-revert settlement, covered by 34 local Foundry tests.
It is deployed (2026-12-12, `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei set, source verified) and organizer-funded 205 PROS 2026-12-13 (lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8); live native proof: boundary run(0) tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 status 0 gasUsed 113693, control run(1) tx 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af status 1 gasUsed 113726 (Dec-13), then 6 more sponsored Dec-15 M sequence (evidence/native-proof-extended/) and 5 more Dec-15 F sequence (hashes in §9) — 21 sponsored cumulative, sender delta 0 on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, config restored to original; vault active until judging ends, remainder returns to Event Treasury 0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B. The willPay ABI provenance is documented
as repo research plus the evidenced PaymentContext tuple, not a
primary Pharos source in the repo (docs/NATIVE_WILLPAY_ADAPTER.md).
Capital efficiency — locked is not spent (the 205 vs ~45 PROS
question, answered plainly). The 205 PROS is the organizer's chosen
lock amount after source/bytecode review, not a GasPass funding
requirement and not capital GasPass raised or consumed. The proof
spent 0.002149196 PROS in total across 21 sponsored transactions (0.001048% of the lock; Dec-13 0.000227419 + Dec-15 M 0.000606092 + Dec-15 F 0.000499741 + Dec-16 round-3 0.000815944); 204.997850804 PROS (99.99895%, wei-exact) stayed locked, budgets
are 0/0 (fail-closed), and the remainder returns to
the Event Treasury 0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B
after judging. Quota is reserved at the worst case
gasLimit x maxFeePerGas (that reserve is what the exact-edge /
+1-wei checks compare against remaining quota), but settlement is
charged on actual gasUsed x fee only — in the Dec-13 proof each
transaction reserved 0.00015 PROS (150,000 x 1 gwei) while the
locked balance fell by exactly the 113,693- and 113,726-gas fees;
the Dec-15 sequence likewise settled gasUsed-based (606,092 gas
x 1 gwei in total).
The one deliberate exception is accounting, not payment: an
approved-then-reverted native transaction keeps its quota reserve
consumed (fail-closed), while the fee charged is still only
gasUsed x fee. Comparable Track 1 entries cite smaller locks
(~45 PROS at a 2 gwei cap); a lock of that size would also have
covered this proof, and we do not claim otherwise — almost none of
either lock is spent by a boundary proof, so "205 vs 45 spent" is
the wrong comparison. Nor is 205 PROS more capital-efficient per
concurrent transaction, and we concede that plainly: at our
10 gwei registry cap a maximum-size 300,000-gasLimit transaction
reserves 0.003 PROS, so 205 PROS underwrites ~68,333 such
reserves, while ~45 PROS at 2 gwei (0.0006 PROS per max-size
reserve) underwrites ~75,000 — comparable, slightly more. What the
205 PROS / 10 gwei configuration buys is a higher per-transaction
fee ceiling and a larger absolute fee budget, not efficiency;
whether that headroom matters depends on judging-period traffic,
which is unknown. Per-transaction cost is identical on either lock
size: settlement follows gasUsed, so locked-but-unused capital is
returnable rather than spent. Detail: docs/BOUNDARY_PROOF.md
section 3; evidence/native-funding-live/RESULT.md +
evidence/native-proof-extended/RESULT.md.

Evidence also includes 35 local Foundry tests for the deployed ledger
(boundary parity + adversarial roles/overflow/freeze + fuzz). Zero
changes to the existing production contracts.

Repo-contract hardening since the live deployments (source + tests
only; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`)):
QuotaEngine retroactive caps (a cap set/tightened after reserve binds
the live reservation and its settlement), a defender foreign-policy
guard, on-chain allowlist scope validation mirroring the SDK, and
timelock/multisig readiness tests. Tests: SDK 1,091/1,091 (incl. 30 preflight-CLI tests and 5 slim-example drift-guard tests, 36 bundler-transport mock tests, 23 runway-forecast, 15 ERC-7677 paymaster-RPC and 10 ERC-7769 bundler-identity tests; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool), dashboard app 1,931/1,931, detector 404/404, monitor 76/76; Foundry 1,954 passed /
0 failed / 0 skipped (124 suites, exit 0 — fully green, incl. the 35
native willPay adapter tests; Phase 8.5.96 fixed the former 56
failures + 2 skips, which were test-rig setup and outdated
expectations, zero contract bugs). In-repo audits are agent/model
audits, not an independent external audit. No production-ready or
fully-secure claim is made; limitations are disclosed in the repo
README, SUBMISSION_README.md and docs/LIMITATIONS.md.
```

## 6. Repository URL

```
https://github.com/Nsarosh/gaspass
```
(Public, default branch `main`, MIT license. The form pins the
submitted commit hash: paste the exact final HEAD at submission time
(never a stale hash) and record the same hash in the runbook log.)

## 6A. Demo video URL (already public; the form has no demo field —
keep this URL inside the description text, do not expect a field for it)

```
https://github.com/Nsarosh/gaspass/releases/tag/demo-v15
Direct asset: https://github.com/Nsarosh/gaspass/releases/download/demo-v15/gaspass-demo-v15.mp4
(2:05, 125 s, 5,873,227 bytes, English voiceover + captions track
captions-v15.srt; script record: docs/DEMO_SCRIPT.md. Latest public demo (current 21 sponsored + 8 declines proof):
royal blue + white UI as live on the hosted dashboard, 205 PROS
locked in the SponsorRegistry for the native sponsor, sender delta 0 wei on the sponsored boundary and control runs (recording-time figures: v13 predates the Dec-15 M + F extensions to 13 sponsored, then round-3 to 21 sponsored cumulative / 204.997850804 PROS locked), Judge Verify-All
17 PASS / 0 FAIL / 1 N/A (Op1, the historical failed UserOp), tamper
test +1 gwei flips exactly 3 checks to FAIL. Discloses: no public
ERC-4337 bundler on Pharos Atlantic yet, no external audit yet
(bundler transport live-proven 2026-12-13 via a self-hosted loopback
shim, op6; no public/production bundler); hosted site defaults
to live Atlantic reads, DEMO-labelled views are sample data. Counts at last sync (2026-12-16): claims
99/99, SDK 1,091/1,091, app 1,931/1,931. Superseded v9 (2:57) states
recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, npm
gaspass-sdk v0.1.30, predates the 2026-12-13 native funding, and
remains history only.)
```

## 6B. Hosted demo URL (filled — already public)

```
https://nsarosh.github.io/gaspass/
(Read-only GitHub Pages dashboard, deployed 2026-12-11 owner-approved;
LIVE-default upgrade same day. Opens with live read-only Atlantic RPC
reads by default, chain 688689; no wallet connect, signing, or
transactions. LIVE only where actually read; RPC failure shows
NOT CONNECTED / UNKNOWN, never fake live. Demo/sample data via the
Settings toggle, labelled DEMO. Stream/trust reads UNCONFIGURED
on the hosted singleton view (streams OFF on old units, ON only on
the latched R-23 closure unit; no TrustRegistry deployed); the Sponsor Intelligence screen scans live Atlantic
events in-browser (bounded 10,000-block window, UNKNOWN on RPC
failure/empty window), D2 sections remain a dated snapshot; deployment
record labelled historical.
Not a live-health guarantee.)
```

## 7. Chain / network

```
Pharos Atlantic testnet, chain ID 688689
```

## 8. Contract addresses (Atlantic, historical deployment record)

```
EntryPoint (canonical ERC-4337 v0.7.0): 0x0000000071727De22E5E9d8BAf0edAc6f37da032
Singleton paymaster: 0x1CD0503bacfa3De01239C38987308c718A67e50E
Singleton registry: 0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e
Singleton defender (SelfDefendingController): 0x11B6d8C46F3EA863Bd29415F96F19D58D59fC68b
Singleton reservation: 0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493
Unit paymaster: 0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc
Unit defender: 0x083fc6dc720bc3Db8912815619433Bbc27DefAA7
Unit reservation: 0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92
Scoped-enforcement proof unit paymaster: 0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4
(proof registry 0x45fE53C26ded609f1F8d240270d303e99555096e, ScopedAuthorization
0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f, EP deposit 0.045 PHRS, defender/stream/
reservation absent by design, no sponsored UserOp claimed; singleton/unit scope-blind;
S1-02/03/04 fixes not live on proof unit)
Full-stack unit paymaster: 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7
(registry 0x229470a14bb09BBc1f8830D8F1a1E5713fF47878, ScopedAuthorization
0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1, defender 0x56DE1710Bdd9f186f3355307617E333ae3F80F7E,
reservation 0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6, policy
0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3, EP deposit 0.1 PHRS, isLive=true,
streams OFF, deployed 2026-12-12 steps 1-19, verification 67/67;
grant registered tx 0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f
block 34,439,906, live scope discrimination verified; op5 sponsored
run(1) UserOp via direct handleOps tx
0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1
block 34,440,348, success=true, actualGasCost 680,425 gwei, I1
wei-exact, EP deposit now 99,319,575,000,000,000 wei; bundler unproven)
R-23 closure unit paymaster: 0x810E992D7ED36b8F39C9e1896259A7fBe792454b
(stream-bounds latch on, streams ON there only, net outlay 0.126337 PHRS
within the 0.15 cap; evidence/r23-closure/; legacy/unlatched units keep
the disclosed R-23 residual and must not enable streams)
Native willPay policy ledger: 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA (parity only)
Native sponsor (GasPassNativeSponsor, Track 1): 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3
(deployed 2026-12-12, SponsorRegistry cap 10 gwei, source verified,
organizer-funded 205 PROS 2026-12-13, live native proof,
21 sponsored cumulative, sender delta 0 on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS wei-exact, budgets 0/0 fail-closed)
Quota unit paymaster: 0x73570EC757E9d7a717E1f5B485874C8146299D2A
(QuotaEngine 0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE, maximal
configuration live there only, 2026-12-13, streams OFF,
evidence/quota-redeploy/RESULT.md)
Deployment record: deployments/atlantic-testnet.json (verified: true, historical commit 91998ce); streams OFF on that unit (ON only on the latched R-23 closure unit).
Challenge contracts (not GasPass contracts): ChallengeSponsor 0xfa219F1493D5ee63cEbC266327E40F0A299D431B, ReferenceApp 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983, SponsorRegistry 0x6971878d08a820dcd2ac83a879752788ade4f6c5.
```

## 9. Transaction hashes / on-chain evidence

```
Native sponsor lock (organizer, 205 PROS, cap 10 gwei): tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8 block 34,574,573 (https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8); budget grant tx 0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740; boundary run(0) tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 status 0 gasUsed 113693 sender delta 0; control run(1) tx 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af status 1 gasUsed 113726 sender delta 0; then 6 more sponsored 2026-12-15 (S1 0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa, S2 revert 0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0, S3 gas-edge 0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36, S5 allowlist 0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953, S8 freeze-recovery 0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548, M6 final 0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9; 18/18 M-sequence PASS, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0); evidence/native-proof-extended/); then 5 more sponsored in the F sequence 2026-12-15 (F-S4 registry-cap exact edge (maxFee 10 gwei = cap) 0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744, F-S6 selector-cap exact edge 0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596, F-S7 per-tx reserve-cap exact edge 0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5, F-S9 per-sender freeze isolation (A succeeds while B frozen) 0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd, F-S10 freeze recovery (B budget to exactly 0) 0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765). then 8 more sponsored in round-3 2026-12-16 (S14 run(0) revert 0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6, S15 gas-300k max 0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0, S17 tight gas 0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4, S18 tip 0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771, S19 allowlist-on allowed target 0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29, S20 selector-cap exact edge 0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b, S17 repeat after service-restart resume 0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd, S18 repeat after service-restart resume 0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65; 2 further sponsored attempts rejected before inclusion, node TX_OVER_SIZE, not landed/not retried; evidence/native-round3/RESULT.md). F sequence (2026-12-15, later same day): 20 broadcast attempts, 18 landed (13 owner config + 5 sponsored); 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0). Disclosed: two FC10 unfreeze attempts were rejected before landing (TX_OVER_SIZE, not on-chain, no nonce consumed) before the corrected FC10 landed; and the runner crashed in post-verify after FC3 had already landed (snapshot omitted selectorCapRunWei, since fixed) — FC3's verdict was recovered read-only from its receipt + post-state and the step was not retried. F sponsored fees 0.000499741 PROS; F owner config cost 0.000545279 PROS (paid by the owner, not from the lock); end state config restored, operator off, budgets 0/0 fail-closed. — 21 sponsored cumulative, sender delta 0 on all 21, cumulative fees 0.002149196 PROS (0.000227419 Dec-13 + 0.000606092 M + 0.000499741 F + 0.000815944 round-3), locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed
Decline broadcasts 2026-12-16 (8/8 landed, type 0x53, status 0, sender paid, locked delta 0 on all eight, total 0.000357495 PROS, locked unchanged 204.997850804 PROS, budgets 0/0; not sponsored; sponsored total is 21 with round-3): Decision 9 InsufficientBudget 0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091 status 0 gasUsed 49145 sender paid 0.000049145 PROS locked delta 0; Decision 6 InvalidRequest 0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0 status 0 gasUsed 38210 sender paid 0.000038210 PROS locked delta 0; Decision 8 GasLimitTooHigh 0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a status 0 gasUsed 40952 sender paid 0.000040952 PROS locked delta 0; Decision 3 SelectorCapExceeded 0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701 status 0 gasUsed 49124 sender paid 0.000049124 PROS locked delta 0; Decision 2 TargetNotAllowed 0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d status 0 gasUsed 46560 sender paid 0.000046560 PROS locked delta 0; Decision 1 Frozen 0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5 status 0 gasUsed 40741 sender paid 0.000040741 PROS locked delta 0; Decision 4 PerTxCapExceeded 0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0 status 0 gasUsed 49130 sender paid 0.000049130 PROS locked delta 0; Decision 7 NonceAlreadyConsumed 0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763 status 0 gasUsed 43633 sender paid 0.000043633 PROS locked delta 0 (D7 consumption pre-recorded via a direct willPay call for the next nonce, parallel-submission/replay model disclosed in evidence/native-round3/RESULT.md). Config set/restore for the decline batch (6 owner type-2, total 0.000228423000228423 PROS owner-paid for these 6, restore verified frozen false/allowlist off/selector cap cleared; round-3 added a further 10 config broadcasts, hashes not recorded in evidence, config cost 0.000453362 PROS owner-paid per evidence/native-round3/RESULT.md): D3-set setSelectorCap 0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1; D3-restore clearSelectorCap 0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076; D2-set setTargetAllowlistEnabled 0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0; D2-restore setTargetAllowlistEnabled 0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124; D1-set setSenderFrozen 0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e; D1-restore setSenderFrozen 0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd. Evidence evidence/native-decline-broadcasts/RESULT.md + results.json (Decisions 9/6/8/3/2/1) and evidence/native-round3/RESULT.md (Decisions 4/7). Attempts accounting: extended sponsored sequences 38 attempts / 36 landed (M 18/18 + F 18 of 20, historical) — separate line from decline 8/8 landed + 6 config for the decline batch (round-3 added a further 10 config broadcasts, hashes not recorded in evidence).
ChallengeSponsor boundary A run(0) — approved, target reverted: tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d, block 34,405,531, receipt status 0, QuotaReserved present, quota 0.02 -> 0.01985 PROS (reserve 0.00015 kept despite revert), sender delta 0, vault delta = -fee exactly.
ChallengeSponsor control B run(1) — clean success: tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61, block 34,405,552, receipt status 1, quota 0.01 -> 0.00985 PROS, sender delta 0, vault delta = -fee exactly.
Zero-spend boundary checks (read-only checkPayment, block 34,405,378): reserve == remaining quota (100,000 x 200 gwei = 0.02 PROS) -> Decision 0 Approved; same at +1 wei fee -> Decision 9 InsufficientBudget; gasLimit 300,001 -> Decision 8 GasLimitTooHigh; wallet C quota 0 -> Decision 9 InsufficientBudget.
GasPass live target call (Option A, 2026-12-11): ReferenceApp run(1)
through the unit paymaster, direct handleOps tx
0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168,
block 34,421,761, success=true, actualGasCost 534,051 gwei, I1
wei-exact (settled 912,122 = 262,122 + 650,000; 534,051 + 378,071 =
912,122 gwei); pause/update/activate/reserve txs and the disclosed
gasLimit deviation are in evidence/live-target-call/RESULT.md.
GasPassWillPayPolicy (Option B): deployed
0x044636D5c9C8c1d8061FACBBa4722183f3242DfA, deploy tx
0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c,
block 34,422,035 — own-funded self-administered policy ledger,
Decision 0/8/9 parity only, NOT live native 0x53 sponsorship
(evidence/native-willpay-adapter/RESULT.md).
GasPass live UserOps: op2 (unit, success) tx 0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084, block 34,356,572; op3 (singleton, success) tx 0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195, block 34,356,647; op4 (unit, real target call run(1), success, direct handleOps, bundler unproven) tx 0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168, block 34,421,761; op5 (full-stack unit, real target call run(1), success, direct handleOps, bundler unproven) tx 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1, block 34,440,348, actualGasCost 680,425 gwei, settled 923,845 = 273,845 + 650,000, 680,425 + 243,420 = 923,845 gwei. op2/op3 empty-batch no-ops; accounting identity exact to the wei on all four successes (see long description). op1 failed on-chain (AA95 out of gas, block 34,355,831), diagnosed and disclosed. op6 (self-hosted loopback bundler, 2026-12-13) bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS (evidence/bundler-live/RESULT.md); no public bundler.
Full records: evidence/challenge-sponsor/RESULTS.md and JSON beside it in the repo. Per-case kata-format pack: evidence/challenge-sponsor/KATA_EVIDENCE.md (Cases 1-2 broadcast: boundary A, control B; Cases 3-6 zero-spend checkPayment: exact edge Decision 0, +1 wei Decision 9, gasLimit 300,001 Decision 8, zero-quota Decision 9 — each with prediction, receipt/call outcome, remainingBudgetWei before/after + block height, and verdict).
```

## 10. Verification steps for reviewers (reproducibility)

```
0. First 2 minutes — site judge path: 1 Overview https://nsarosh.github.io/gaspass/#/overview (205 PROS locked) -> 2 Proof & Verification / Verify-All https://nsarosh.github.io/gaspass/#/proof (sender delta 0 wei, Verify-All 17 PASS / 0 FAIL / 1 N/A Op1; +1 gwei tamper flips exactly 3 checks to FAIL) -> 3 Developer Hub https://nsarosh.github.io/gaspass/#/developer (SDK quickstart / preflight); or demo v15 first 30 s (recording-time proof; shows the 21 sponsored + 8 declines proof). Then run step 2 below (./judge-repro.sh), then docs/LIMITATIONS.md (no public bundler, no external audit).
1. Clone https://github.com/Nsarosh/gaspass (public, main, MIT). Read README.md, then SUBMISSION_README.md and EVIDENCE_PACK_INDEX.md. Criterion-by-criterion evidence map + 5-minute judge path: docs/EVALUATOR_CHECKLIST.md.
2. One-command reproduction (Node >= 20.19): ./judge-repro.sh from the repo root. It checks the environment, installs SDK dependencies once if needed (the one step that may need network; everything after runs offline), then runs 7 steps: environment, SDK install if needed, offline quickstart, curated simulation/explainability/reconcile/preflight tests, recorded Decision-parity cases (0/8/9), claims + willPay preview matrix (claims: 99 pass, 0 fail across 20 claims), and boundary-proof pins + doc-claims gate. Expect 7/7 PASS, VERDICT: PASS, exit 0; any failure is an honest FAIL with non-zero exit. No wallet, signing, secrets, or transaction. It does not run the full Foundry/app/SDK suites (step 4).
3. Offline quickstart alone: npm --prefix sdk install (once, may need network), then npm --prefix sdk run example:quickstart. It simulates the exact quota edge (accept, Decision 0) and the +1 wei over-edge (reject, Decision 9 with remediation), reconciles boundary A and control B wei-exactly, then shows a 1-wei tamper flipping the verdict to mismatch. Expected output: docs/QUICKSTART.md. Preflight-guard CLI demo: npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02 (preflight only, no transaction sent; sdk/PREFLIGHT_CLI.md lists the evidence-parity cases and exit codes).
4. Test suites: npm --prefix sdk test (1,091/1,091; needs Anvil on PATH and forge build artifacts first — docs/QUICKSTART.md section 3 gives the exact order); dashboard app suite 1,931/1,931 (npm --prefix app test, Node >= 22.18); detector 404/404 + monitor 76/76 (python3 -m unittest discover -s detector/tests, detector/monitor/tests; adversarial 83/85 with 2 documented expected-fail findings F3/F7). Foundry: 1,954 passed / 0 failed / 0 skipped (124 suites, fully green, exit 0).
5. On-chain check: fetch the native sponsored tx hashes (21 cumulative, above) and ChallengeSponsor boundary/control hashes from any Atlantic RPC/explorer (eth_getTransactionReceipt); confirm receipt status, type 0x53 + payer = sponsor and sender delta 0 for the native runs (or re-run node evidence/native-proof-extended/verify-receipts.mjs, read-only, no keys), the QuotaReserved log, and quota/balance state at block-1 vs the receipt block; feed those values into reconcileReceipt (sdk/RECONCILE.md). Reconciliation proves supplied pieces agree; chain truth requires a receipt source you trust.
6. Deployment verification script: scripts/VerifyDeployment.s.sol (historical result 24/0/0 at deployment commit 91998ce; record in deployments/atlantic-testnet.json).
Claims verifier: node scripts/verify-claims.mjs (offline; recomputes every wei identity in evidence/claims.json and cross-checks the npm package claim against sdk/package.json and the organizer-email status claim). npm: npm install gaspass-sdk (v0.1.36) / npx gaspass-sdk. Kata evidence pack: evidence/challenge-sponsor/KATA_EVIDENCE.md. Native willPay adapter (deployed policy ledger, parity only): docs/NATIVE_WILLPAY_ADAPTER.md + evidence/native-willpay-adapter/. Live target call: evidence/live-target-call/. Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v15 (2:05, English voiceover + captions; shows the 21 sponsored + 8 declines proof, recording-time native figures; script record docs/DEMO_SCRIPT.md). Architecture: docs/ARCHITECTURE_OVERVIEW.md. Limitations one-pager: docs/LIMITATIONS.md.
```

## 11. Tech stack

```
Solidity (ERC-4337 paymaster system, Foundry), TypeScript SDK (viem-based, published on npm as gaspass-sdk v0.1.36), React dashboard (read-only), Python detector/monitor (read-only). Pharos Atlantic testnet, chain ID 688689.
```

## 12. Limitations (paste if the form asks; otherwise they are in the README)

```
Disclosed, not hidden: R-23 is CLOSED on the R-23 closure unit
(2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on
old units (streams OFF), residual on legacy/unlatched units
(cancel/revoke cumulative loss unbounded there). The maximal
fully-configured QuotaEngine configuration exceeds validation stipends
and is advisory-only on legacy units (QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there); realistic configurations work
(check() 57,109 / 60,000 gas). A real target call is proven live via
direct handleOps (op1–op5 historical); bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool; streams OFF on old units;
PostOpRevertReason
live decoding is unproven (no live instance). The Sponsor Intelligence detector feed is
browser-local over a bounded 10,000-block window (singleton, plus unit/proof paymasters when configured,
UNKNOWN on RPC failure/empty window; no hosted detector service);
daemon monitor figures elsewhere remain a dated snapshot. Timelock is undeployed
(single-operator interim). The native willPay adapter is deployed as
an own-funded policy ledger (Decision parity only; holds no funds,
pays no gas, ABI differs from ChallengeSponsor's); live native
type-0x53 sponsorship runs through the funded GasPassNativeSponsor
(205 PROS locked, 21 sponsored proof txs above, sender delta 0 on all 21, locked 204.997850804 PROS, budgets 0/0 fail-closed,
single-operator owner key, vault remainder returns to Event Treasury
after judging). The ScopedAuthorization per-operation scope High found 2026-12-11 is
fixed (every decoded call must match the grant's signed
target+selector; 29-test enforcement suite) and live on a minimal
scoped-enforcement proof unit on Atlantic (registry
0x45fE53C26ded609f1F8d240270d303e99555096e, ScopedAuthorization
0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f, paymaster
0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4, EP deposit 0.045 PHRS;
verified in/out-of-scope validation behaviour,
evidence/scoped-authorization-deploy/RESULT.md). The proof unit omits
defender/reservation/stream by design. A full-stack unit carrying
the same enforcement plus S1-02/03/04 with defender + reservation
(streams OFF) was deployed 2026-12-12 (paymaster
0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7, EP deposit 0.1 PHRS,
isLive=true, 18/18 txs status 1, outlay 0.122674281 PHRS,
verification 67/67, evidence/full-stack-redeploy/); its
sponsor-signed grant is registered (tx
0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f,
block 34,439,906) with live in/out-of-scope discrimination, and op5
(a sponsored run(1) UserOp, direct handleOps tx
0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1,
block 34,440,348, success=true, actualGasCost 680,425 gwei, I1
wei-exact) is proven through it. The singleton/unit
deployment is unchanged and remains scope-blind. Dependency audit:
npm audit is policy-blocked in the audit environment (unknown, not a
pass); an OSV batch query over both lockfiles (2026-12-12, after the
vitest 4.1.12 upgrade cleared the vitest/tinypool advisories) found
exactly 1 vulnerable package remaining — a transitive dev-only
@openzeppelin/contracts 3.4.2-solc-0.7 copy under account-abstraction
dev deps, never compiled against or deployed; no 'dependencies
clean' claim is made (docs/LIMITATIONS.md #8). In-repo
audits are agent/model audits, not an independent external audit; no
production-ready or fully-secure claim is made.
```

One-page limitations with impact/mitigation: `docs/LIMITATIONS.md`
(link it if the form allows a docs URL; the paste block above stands
alone without it).

## 13. Owner-only placeholders (fill at submission; do not guess)

```
Team / name:            [OWNER: team or solo name as registered]
Contact email:          [OWNER: email — must match registration if registered]
GitHub profile URL:     [OWNER: confirm — repo owner is Nsarosh; profile URL https://github.com/Nsarosh if that is the submitting identity]
Discord username:       [OWNER]
Telegram username:      [OWNER]
Demo video URL:         FILLED (see section 6A) — https://github.com/Nsarosh/gaspass/releases/tag/demo-v15
Hosted demo URL:        FILLED (see section 6B) — https://nsarosh.github.io/gaspass/ (read-only, LIVE read-only default)
Track:                  Custom willPay Policy Contract (Track 1 primary; funded + live-proven 2026-12-13)
Registration status:    [OWNER CONFIRMATION: registered or not; if not, register first — see DEADLINE_REGISTRATION_CHECKLIST.md]
```

## 14. If the form asks things not covered above

- "What did you build during the campaign / what's new": use §5 paragraphs
  2–3 plus: policy simulation, receipt-reconciliation verifier, quota
  explainability, preflight-guard CLI, kata-format evidence pack,
  one-command judge reproduction (./judge-repro.sh), native willPay
  adapter (deployed policy ledger, parity only), live target-call
  proofs op4 + op5 (direct handleOps), ScopedAuthorization proof unit +
  full-stack unit with registered grant and live scope discrimination,
  monitor
  daemon + browser-local detector feed, npm-published SDK
  (`gaspass-sdk` v0.1.36, `npx gaspass-sdk`), agent-scoped
  sponsorship SDK workflow, explainable sponsor-risk indicators,
  EIP-5792 `wallet_sendCalls` helper + runnable ERC-7677 paymaster RPC
  server example, generated SDK API reference, QuotaEngine
  retroactive-cap fix and defender/allowlist hardening (repo source
  only; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`)), Slither static-analysis triage
  (1 High false positive in context + 21 Medium triaged; not an
  external audit), judge-first
  README/quickstart/demo script, dashboard trust model,
  ChallengeSponsor boundary evidence.
- "Why 205 PROS locked when comparable entries lock ~45 / is that
  capital-efficient": §5 "Capital efficiency — locked is not spent"
  paragraph (locked ≠ spent; 0.002149196 PROS consumed across 21 sponsored, 99.99895%
  returnable to the Event Treasury; reserve = gasLimit × maxFeePerGas,
  settlement = gasUsed × fee; ~68,333 vs ~75,000 max-size reserves —
  no per-transaction efficiency advantage claimed for the larger lock).
- "How does it protect sponsor quotas": §5 "How sponsorship works" +
  declared-gas bound (quota reserved at gasLimit × maxFeePerGas,
  settlement on measured gasUsed × fee) + reservations +
  self-defending controller.
- "Future work": migrate legacy units to the latched closure design, bundler
  transport verification, hosted detector service (today's feed is
  browser-local), timelock deployment, independent
  external audit. (Do not promise dates.)
- Any field asking for a private key / seed / password: **never fill**
  (Google Forms itself warns never to submit passwords).
