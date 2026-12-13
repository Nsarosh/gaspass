# GasPass Live-Proof Strengthening Plan

**Status: EXECUTED 2026-12-11 evening — Option A then B both SUCCESS under owner combined approval (caps A 0.0010 / B 0.0060 / combined 0.0070 PHRS, wallet A floor 0.012). Results: `evidence/live-target-call/RESULT.md`, `evidence/native-willpay-adapter/RESULT.md`; decision log in §7. This document no longer authorises any further broadcast.**
Prepared 2026-12-11 evening Dhaka · HEAD `d1e2770` · Chain Pharos Atlantic 688689
Plan: ready Dec 15 · submit Dec 18 · deadline Dec 19 21:59 Dhaka · **no new broadcast after Dec 16 21:59 Dhaka under this plan**

Purpose: close/narrow the two weakest live-evidence claims —
(A) no real target call proven live (op2/op3 were empty-batch no-ops under empty allowlists);
(B) native willPay adapter local-only, not deployed.
ChallengeSponsor boundary/control evidence is already complete and is not redone.

---

## 1. Current on-chain state (read-only verified)

Coordinator re-verified 2026-12-11: chainId 688689, block 34,421,389, baseFee **1 gwei**
(`eth_gasPrice` suggests 10 gwei — every tx must pin gas price, see below).
Sergeant snapshot block 34,421,192, state unchanged to 34,421,255.

| Item | Exact value |
|---|---|
| Wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` | **0.024613113963075105 PHRS**, nonce **47** |
| Wallet B / C | ~0.000058 / ~0.000037 PHRS (near zero; not used as signers) |
| LiveAccount `0x715e…BDDa` | balance 0, EntryPoint nonce **2**, owner = wallet A |
| Singleton paymaster `0x1CD0…e50E` | code 23,520 B, `isLive=true`, not paused, feeCeiling 5 gwei, EP deposit **4.999355403 PHRS**, stake 1 ether/86,400 s; stale op1 reservation 0.00117 ether expired, unreleased |
| Unit paymaster `0x0430…f5Fc` | code 23,520 B, `isLive=true`, not paused, feeCeiling 5 gwei, EP deposit **1.999322943 PHRS**, **no stake**, no stale reservation |
| Both policies | ACTIVE, sponsor = wallet A, `allowedTargets=[]`, `allowedSelectors=[]`, `requiresReservation=true`, maxGasPerTx 500,000; unit maxSpendPerTx 0.1 ether, singleton 1 ether |
| Defenders | not halted/paused/tripped; advisory quota/rate/global checks pass at worst-case 0.00117 ether |
| ReferenceApp `0x8C8b…0983` | code 219 B; `run(1)` simulates OK from LiveAccount (estimate 29,022 gas), `run(0)` reverts |

Prior submission pattern (proven): no bundler — wallet A signs the UserOp (LiveAccount owner)
and broadcasts `reserve(...)` then `EntryPoint.handleOps([op], wallet A)` directly.
Gas shape: call 100k / verification 100k / preVerification 20k / pmVerification 300k /
pmPostOp 650k, maxFee 1 gwei, declared total 1,170,000, worst-case 0.00117 ether.
op1 AA95 lesson: forge estimate 650,378 < declared total ⇒ **`forge -g 250` mandatory**,
plus `--gas-price 1000000000` pin (RPC suggests 10 gwei = 10× cost if unpinned).

---

## 2. Option A — Real target-call sponsored UserOp (UNIT paymaster)

**Recommendation: unit paymaster + ReferenceApp `run(1)`** (selector `0xa444f5e9`).
Why unit: B-1:1 topology is the headline claim; maxSpendPerTx 0.1 ether (10× tighter);
smaller deposit at risk; no stale reservation. Why ReferenceApp: the challenge's official
app, not our own contract — most credible external target, same target/selector as the
ChallengeSponsor evidence. (GasPassNFT mint cannot work: MINTER_ROLE is wallet A's only.)
Honest unknown: whether `run(1)` writes storage internally (219 B code) — proof rests on
`success=true` + non-empty inner call + settlement accounting.

Allowlist is empty, so a policy loosening is required first. Adding target/selector is
loosening (`isLoosening`), allowed only while PAUSED — proven by simulation
(ACTIVE update reverts `PolicyMustBePausedForLoosening`). Authorized: sponsor/admin = wallet A.

### Exact steps (all signer = wallet A, every tx `--gas-price 1000000000 -g 250`)

Preconditions re-checked immediately before broadcast: chainId 688689; baseFee ≤ 1 gwei
(else abort); A balance ≥ 0.0230 PHRS; unit `isLive && !paused`; defender not halted;
policy ACTIVE; EP deposit ≥ 1.99 PHRS; LiveAccount EP nonce = 2 (else rebuild op).

1. **Pause** `registry.pausePolicy(UNIT_POLICY)` — est. 42,709 gas ≈ 0.0000427 PHRS.
   Verify `isPolicyActiveStored=false`. Keep this window short.
2. **Loosening update** `registry.updatePolicy(UNIT_POLICY, policy)` — current policy
   verbatim except `allowedTargets=[ReferenceApp]`, `allowedSelectors=[0xa444f5e9]`.
   Est. ~115k–130k gas ≈ 0.00012 PHRS (exact estimate impossible while ACTIVE).
   Verify decoded `getPolicy`: allowlist added, every other field unchanged — else abort.
3. **Re-activate** `registry.activatePolicy(UNIT_POLICY)` — ~42,700 gas ≈ 0.0000427 PHRS.
   Verify `isPolicyActive=true` and `evaluateSponsorship(...)` now eligible — else stop,
   do not send the op.
4. **Build UserOp**: sender LiveAccount, nonce 2,
   callData `execute(ReferenceApp, 0, run(1))`, callGas 100,000 (3.4× the 29,022 estimate),
   verification 100,000, preVerification 20,000 (account total 220,000 ≤ 500,000 ✓),
   pmVerification 300,000, pmPostOp 650,000, maxFee 1 gwei, priority 0,
   paymasterAndData unit + floors + `abi.encode(policyId, validUntil=now+900)`,
   signature wallet A over userOpHash. Worst-case 1,170,000 × 1 gwei = **0.00117 ether**
   from deposit (≤ maxSpendPerTx 0.1 ✓). Forge fork dry-run must pass before broadcast;
   tx gas limit must exceed declared 1,170,000 (AA95 lesson) or no broadcast.
5. **Reserve + handleOps** (proven pattern): `reserve(userOpHash, UNIT_POLICY, ACCT,
   0.00117 ether, bytes32(0), now+1800)` (~336,727 gas ≈ 0.00034 PHRS), then
   `EntryPoint.handleOps([op], wallet A)`.

### Expected result and cost

handleOps gasUsed ~655k–680k; `UserOperationEvent success=true`;
actualGasCost ~0.00069–0.00071 PHRS from deposit, refunded to beneficiary A, so handleOps
net ≈ 0. **Whole sequence expected net from wallet A ≈ 0.0005 PHRS** (admin ~0.00021 +
reserve ~0.00034 − surplus ~0.00003); ending balance ~0.0241 PHRS.
**Hard cap Option A: 0.0010 PHRS net** (2× expected). Deposit-side worst case per op is
structurally ≤ 0.00117 ether.

### Success criteria

All 5 txs status 1 · UOE sender=ACCT, paymaster=UNIT, nonce=2, **success=true** ·
`SpendSettled` mode 0, streamPortion 0 · no `SpendRecordFailed` /
`ReservationSettleFailed` / `PostOpRevertReason` logs · I1 exact (below) ·
policy ends ACTIVE with exactly one target/selector allowlisted.

### I1 verification (receipt + `eth_call` at block−1/block)

- `settledCost = basePortion + streamPortion`
- `settledCost == SpendSettled.actualGasCost + 650,000 × actualUserOpFeePerGas`
- `realised (UOE.actualGasCost) + unspentReserve == settledCost`
- `EP deposit(block−1) − EP deposit(block) == realised`
- `registry userSpent delta == basePortion`; settledSpent residue reported exactly as
  observed (prior samples +807 / +2,517 gwei) — never adjusted to fit.

### Evidence format (kata)

Boundary (empty allowlist → single target/selector, loosening gate) → prediction (numbers
above, frozen before execution) → receipt (5 tx hashes, blocks, status, gasUsed, UOE +
SpendSettled decoded) → before/after (deposit, userSpent, settledSpent, A balance/nonce,
allowlist, block heights) → verdict. Publish in `evidence/live-target-call/`.

### Abort / rollback

- Pause done but update/activate fails → immediately re-activate to prior proven state;
  never leave policy PAUSED.
- Update ok, activate fails → retry activate; else tightening update (empty allowlist)
  then activate.
- Reserve mined, handleOps reverts → **no second attempt without fresh owner approval**;
  reservation expires in 30 min, then permissionless `releaseExpired`. Allowlist may stay
  (single target/selector, authorized ACCT+A only) or be tightened — owner decision.
- Inner call reverts (simulation says it won't) → success=false with settlement; reported
  honestly as failed proof, never hidden.
- BaseFee > 1 gwei or balance near floor → do not start.

Not simulatable in planning: exact update/activate gas (revert while ACTIVE), full
handleOps dry-run (needs signature + mined reservation + updated allowlist; forge fork
dry-run at execution time), ReferenceApp internal storage behaviour.

**Judging value: High.** Closes the explicit "no real target call proven live" limitation;
proves allowlist path live; independently verifiable via tx hash + reconciliation.
Still does not prove bundler transport — wording must say direct `handleOps`.

---

## 3. Option B — Native willPay adapter deploy + own-policy boundary checks

Contract `contracts/native/GasPassWillPayPolicy.sol`: runtime 6,438 B, 35/35 tests pass
(re-run in planning), no funds held, no external calls. Constructor
`(address sponsor, uint256 initialGlobalBudget, uint256 initialPerTxReserveCap)`.
Roles: owner (budgets/caps/allowlist/roles/freeze), operator (consume/settle only),
guardian (freeze only). Decision 0/8/9 parity; codes 1/2/3/4/6 are GasPass-local.
Reserve deducted before execution, settlement never refunds (reserve-kept-on-revert).

### Critical honest finding

Our `checkPayment(address,address,bytes4,uint256,uint256) → Decision` is a **different
ABI** from ChallengeSponsor's `checkPayment(PaymentContext) → (uint8,uint256,uint256)`.
If the protocol calls the payer contract, our adapter as-is cannot answer. Payer
registration / locked-balance funding in SponsorRegistry is unknown and organizer-gated
(~200 PROS water level; wallet A holds 0.0246 PHRS — own live native sponsorship is not
fundable by us). **Deployment therefore proves policy-ledger parity only, never live
native type-0x53 sponsorship.** Do not experimentally broadcast a 0x53 tx naming our
policy as payer without organizer guidance (rejected-but-included sender charging risk).

### Exact steps (signer = wallet A; dry-run first, no `--broadcast` until approved)

Constructor args mirror ChallengeSponsor A/B/C so kata numbers line up 1:1:
sponsor = wallet A, initialGlobalBudget = 0.02 PHRS ledger units (unbacked — contract
holds no funds), initialPerTxReserveCap = 0.06 (must exceed 0.02 + 100,000 wei or the
over-edge case returns local code 4 instead of parity Decision 9).

| # | Tx | Gas (measured/estimated) |
|---|---|---:|
| 1 | deploy (Atlantic `eth_estimateGas` 1,905,389; anvil 1,562,357) | limit 2,100,000 |
| 2 | `setOperator(A, true)` | 47,930 |
| 3 | `setGuardian(B, true)` (B never signs) | 47,942 |
| 4 | `setTargetAllowlistEnabled(true)` | 27,863 |
| 5 | `setTargetAllowed(ReferenceApp, true)` | 47,886 |
| 6 | `setSelectorCap(0xa444f5e9, 0.06)` | 69,835 |
| 7 | `grantUserBudget(A, 0.02)` | 70,548 |
| 8 | `grantUserBudget(B, 0.01)` (C deliberately ungranted) | 70,548 |
| 9 | `consumeReserve(A, ReferenceApp, 0xa444f5e9, 150000, 1 gwei)` | 150,480 |
| 10 | `settleReservation(1, false)` | 75,155 |

Planning gas total ≈ 2,665,622 (Atlantic deploy estimate + config/consume/settle ×1.25).
Tight gas limits mandatory (fee-by-gas_limit vs gasUsed unproven for regular txs).

### Boundary checks (read-only `eth_call`, zero spend, dry-run verified)

| Case | Expected |
|---|---|
| Exact edge A 100,000 × 200 gwei (reserve = remaining 0.02) | **0 Approved**, shortfall 0 |
| Over edge +1 wei fee | **9 InsufficientBudget**, shortfall exactly 100,000 wei |
| Gas bound 300,001 × 1 gwei | **8 GasLimitTooHigh** (300,000 passes) |
| Zero-budget C 150,000 × 1 gwei | **9**, shortfall = full reserve |
| Planned shape A 150,000 × 1 gwei | 0, reserve 0.00015 |
| After consume: A remaining 0.02 → **0.01985**, settle(false) no refund | mirrors ChallengeSponsor boundary delta exactly |

Evidence kata-style in `evidence/native-willpay-adapter/`: deploy/config tx hashes,
address, code size/hash, per-case prediction → recorded `eth_call` calldata/return →
`remainingBudget` before/after + block heights → verdict; repeat instructions for anyone.

### Cost and hard cap

At effective 1 gwei ≈ **0.0027 PHRS**; at 2 gwei ≈ **0.0053 PHRS**; at 5 gwei ≈ 0.0133;
at RPC-suggested 10 gwei it would exceed the balance — never accept.
**Hard cap Option B: 0.0060 PHRS, maxFee ≤ 2 gwei on every tx** (abort if baseFee > 2 gwei,
any estimate > planned limit ×1.25, A balance < 0.014 PHRS at start, deploy code size
≠ 6,438 B, any config revert, or any check Decision ≠ prediction — stop before consume).
One attempt per tx; no blind retries.

### Honest labelling (verbatim-ready)

> "`GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `<addr>` as an
> **own-funded, self-administered policy ledger**. Its budgets are accounting units
> granted by its owner; the contract holds no funds and pays no gas. Boundary checks
> against it demonstrate Decision 0/8/9 **parity of policy behaviour** with the
> organizer-funded ChallengeSponsor, whose quota evidence is recorded separately. This
> deployment does **not** claim live native type-0x53 sponsorship through GasPass: payer
> registration and locked-balance funding in SponsorRegistry are organizer-gated
> (~200 PROS water level) and were not performed."

**Judging value: Medium** (own-policy boundary exhibit, reproducible read-only calls).
Risk: track confusion if wording slips — keep it secondary to the guard/monitor story.

---

## 4. Combined guardrails

| Scope | Expected | Hard cap (all-in) |
|---|---:|---:|
| Option A | ~0.0005 PHRS net | **0.0010 PHRS** |
| Option B | 0.0027–0.0053 PHRS | **0.0060 PHRS**, maxFee ≤ 2 gwei |
| **A + B combined** | **~0.0032–0.0058 PHRS** | **0.0070 PHRS total** |
| Wallet A floor | start 0.024613 PHRS | **never below 0.012 PHRS** (cap-compliant worst case leaves ~0.0176) |

All-in includes config, deploy, reserve, handleOps, failed-but-included txs, verification.
No retry/redeployment/top-up/transfer is authorised by these caps — fresh approval each.
Any failed or unexpected included tx stops both options; disclose internally at once.

**Sequence: A first, B second, never parallel broadcasts.** A closes the core limitation
and uses the deployed system; if time/funds run short, dropping B loses less. B starts
only after A succeeds, is reconciled, and remaining cap/floor still permit it.

**Timing:** Dec 12–13 rehearsal + prediction freeze · Dec 14 Option A window (owner
reachable) · Dec 15 Option B conditional (only if registration/track/email work not
displaced) · Dec 16 docs freeze + stale-claim sweep · Dec 17 buffer/rehearsal ·
Dec 18 submit · Dec 19 deadline buffer only. If A slips past Dec 15, drop B. If A cannot
be documented by Dec 16, submit current honest package rather than rushing.

**Abort before broadcast if:** state differs from rehearsed snapshot (balance, nonce,
deposit, policy, allowlist, chain, target) · estimate breaches cap/floor · fork rehearsal
does not reproduce success + accounting · target delta unobservable · config would broaden
beyond single target/selector or disable a safety control · restore path unclear · signer
identity ambiguous · owner unreachable.

**Publication:** strict claim matrix — live broadcast / live read-only / local test /
not claimed. Update in one sweep: README, FINAL_FORM_DRAFT, EVALUATOR_CHECKLIST,
LIMITATIONS (incl. stale hosted-demo/Dec-17 text), evidence index, bundle manifest.
ChallengeSponsor kata cases are never rewritten as own-contract evidence.

---

## 5. Recommendation

**Approve combined A → B with 0.0070 PHRS total cap and 0.012 PHRS floor.**
A is the substantive credibility upgrade; B is a useful own-policy boundary exhibit if
labelled narrowly and done only after A. Either alone is also coherent (A alone captures
most value for ~0.0005 PHRS expected).

---

## 6. Owner one-tap approvals

### Option A only
> **GasPass Option A — real target-call live proof.** Wallet A rechecked 0.024613 PHRS,
> nonce 47. Maximum all-in spend **0.0010 PHRS**, Wallet A never below **0.012 PHRS**.
> Scope: pause unit policy, allowlist ReferenceApp `run(uint256)` only, re-activate, one
> sponsored UserOp executing `run(1)` via direct handleOps, verification. No retry,
> top-up, second UserOp, adapter deployment, form submission, or email. Prediction/state/
> cost mismatch stops before broadcast; any failed/unexpected tx stops for fresh approval.
>
> Button: **হ্যাঁ, Option A চালাও — সর্বোচ্চ 0.0010 PHRS**

### Option B only
> **GasPass Option B — willPay adapter deploy + own-policy boundary checks.** Wallet A
> rechecked 0.024613 PHRS. Maximum all-in spend **0.0060 PHRS**, maxFee ≤ 2 gwei,
> Wallet A never below **0.012 PHRS**. Scope: deploy `GasPassWillPayPolicy`, 7 config
> txs, read-only boundary checks, one consume + one settle(false). Does **not** authorise
> live native type-0x53 sponsorship, organizer funding, retry, redeployment, top-up, form
> submission, or email. Wording stays: deployed policy gate only, holds no funds, pays no
> gas, live native sponsorship proven 2026-12-13.
>
> Button: **হ্যাঁ, Option B চালাও — সর্বোচ্চ 0.0060 PHRS**

### Combined A + B (recommended)
> **GasPass combined live-proof plan — A first, B second.** Wallet A rechecked
> 0.024613 PHRS. Combined maximum all-in spend **0.0070 PHRS total**, Wallet A never
> below **0.012 PHRS**. A: pause → allowlist ReferenceApp `run(1)` → re-activate → one
> sponsored UserOp → verify. B only after A succeeds and reconciles: adapter deploy +
> config + read-only boundary checks + consume/settle. No parallel broadcasts, retry,
> redeployment, top-up, live native sponsorship, form submission, or email. Any
> failed/unexpected tx stops both. No broadcast after Dec 16 21:59 Dhaka under this approval.
>
> Button: **হ্যাঁ, A তারপর B চালাও — মোট সর্বোচ্চ 0.0070 PHRS**

---

## 7. Unknowns / decision log

Unknowns: exact update/activate gas (ranges used) · ReferenceApp internal storage ·
SponsorRegistry payer registration/funding mechanics · regular-tx fee charging
(gas_limit vs gasUsed) · registration/track confirmation · B/C near-zero balances
(record mismatch, irrelevant — signer is A only).

Decision log (filled 2026-12-11 evening): owner decision = combined
A then B approved · date/time Dhaka = 2026-12-11 evening (~20:17) ·
approved scope = A pause/allowlist/activate/reserve/one sponsored
`run(1)` UserOp via direct handleOps, then B deploy/config/boundary
checks/consume/settle(false); no retry/top-up/form/email · cap/floor =
A 0.0010, B 0.0060, combined 0.0070 PHRS, wallet A floor 0.012 ·
execution result = A SUCCESS (5 txs status 1, handleOps
`0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`
block 34,421,761, I1 wei-exact, deviation: handleOps gasLimit
1,104,170 < declared 1,170,000 plan check, succeeded) and B SUCCESS
(`GasPassWillPayPolicy`
`0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`, deploy tx
`0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`
block 34,422,035, 6/6 boundary checks, deviation: stopped after
deploy on estimate cap, resumed once, no tx failed/resent) · actual
spend = A 0.000598683 + B 0.002170544 = 0.002769227 PHRS; wallet A
final 0.021843886959771827 PHRS, nonce 62 · evidence links =
`evidence/live-target-call/`, `evidence/native-willpay-adapter/` ·
follow-up approval required = any further broadcast, organizer-gated
funding, form submission and email each need fresh owner approval.
