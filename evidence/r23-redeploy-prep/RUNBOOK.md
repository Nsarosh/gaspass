# R-23 closure redeploy — S3 runbook (PREP ONLY, no broadcast)

Status: **prep only. Nothing in this document authorizes a transaction.**
Owner approval on record (2026-12-12 ~03:08 Dhaka): R-23 code fix +
redeploy, cap **0.15 PHRS**, S1 estimate 0.126657 PHRS. Coordinator gates
execution after S1/S2 proof (fix F-A/F-B/F-C + tests + CH-48 stipend
measurement, per `gap-remaining/s1-r23/PLAN.md`). No email/form/submit.

Baseline branch: `r23-redeploy-s3` from `a5afc57`. This runbook assumes the
S1/S2 fix lands on top; contract sizes/gas **will change** and every
estimate below must be replaced by fork dry-run receipts before broadcast.

## 0. Preconditions (all must be green before any signing)

1. F-A (mandatory bound at stream-enable), F-B (bundle-proof cap check),
   F-C (fallback consumes quota) implemented; closure tests pass:
   inverted 12-op bundle probe (total ≤ cap), pause/cancel/revoke
   no-double-exposure, stream-enable reverts without
   cap+reservation+finite caps, burning `debitFallback` settles recorded
   (never `PostOpRevertReason`), CH-48 worst-case postOp < floor
   (floor raised + reserves re-derived if needed), cumulative-fallback
   fuzz ≤ min(cap, budget), full suite + judge repro green.
2. Deploy script updated: current `scripts/DeployFullStackUnit.s.sol`
   **hard-reverts streams-on** (`StreamsMustBeOff`) and passes
   `address(0)` as stream controller to paymaster **and** reservation.
   It cannot be reused as-is. New/updated script must: deploy
   `GasStreamController`, pass it to both constructors, extend
   `predictAddresses` offsets (see §2), create+link the stream before
   funding (freeze rule, §3), and assert the pin (§4).
3. Pin recomputed for the **predicted registry address + exact fix
   build** (`node scripts/recompute-controller-pin.mjs --registry 0x…`
   after `forge build` of the exact tree); both constants
   (`GasPassPaymaster.S3F1_PINNED_STREAM_CONTROLLER_CODEHASH`,
   `GasPassPaymasterLib.S3F1_PINNED_CONTROLLER_CODEHASH`) updated in one
   reviewed change. Never reuse the rehearsal pin `0x919f0c6c…d01fc`.
   Note the paymaster **constructor does not pin-check** the controller
   (code-length only); the setter and `debitStream` do. Passing a
   mismatched controller in the constructor would silently pin-fallback
   — hence the hard codehash gate in §3 step 5b.
4. Fresh read-only snapshot (§6 method) taken at execution time:
   wallet A/D balances+nonces, base fee, old units unchanged vs
   `snapshot-2026-12-12.json`. **Do not trust the balances in this
   prep**: at snapshot time A already held 2.016174751918422267 PHRS
   (exactly +2 PHRS vs the 0.016174752 recorded after op5, nonce still
   95 — an inbound top-up happened outside this prep), so the planned
   D→A ~0.115 PHRS top-up is **currently unnecessary**. Re-derive at
   the gate; only top up the shortfall, if any.
5. Grant signing approval confirmed for step 24 (sponsor signature is a
   separate signing act; key handling in-memory only, derived address
   verified == A before signing, key never printed/logged/committed).

## 1. Identities and parameters (carry over from full-stack unit)

- Operator/sponsor/reserver/admin: wallet A
  `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`
- Top-up source (only if needed): wallet D
  `0xa072c6113B684208d13Fa257b9a732d4a710d0cD`
- User (LiveAccount): `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`
- Target/selector: ReferenceApp
  `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` / `run(uint256)` `0xa444f5e9`
- EntryPoint: `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, chain 688689,
  RPC `https://atlantic.dplabs-internal.com`
- Policy (finite caps — F-A mandatory): maxSpendPerTx 0.01,
  perUserCap 0.05, sponsorBudget 1 PHRS, maxGasPerTx 500,000,
  feeCeiling 5 gwei, `requiresReservation=true`, allowlist
  [ReferenceApp]/[`run(uint256)`] only.
- Defender: window 3600; cap/threshold derived by the same FG-5 method
  as the previous unit (cap 29,247,000,000,000,000 wei, threshold
  6,499,333,333,333 wei at identical policy/funding) — **re-derive in
  the dry run and record the derivation; cap must be nonzero before
  activation** (F-A). If S1 chooses a smaller cap to make the cap-stop
  proof cheaper, that is a recorded parameter change, not a silent one.
- Funding: 0.1 PHRS via `fundPolicy` (locked residual H = 0.0406286
  PHRS per D-9 applies to the new unit too; max withdrawable ≈ 0.0594).
- Stream (proof stream): cap 0.005 PHRS, user = LiveAccount,
  accrualRate chosen so checkpointed quota ≥ ~0.002 PHRS at proof time
  (e.g. rate = cap/3600 wei/s with `startTime` one hour before the
  planned checkpoint — backdating is the sponsor's own stream and must
  be disclosed in evidence; or start at deploy time and wait).
  `endTime` ≤ policy expiry. streamId =
  `keccak256(abi.encodePacked(policyId, user, streamCounter=1))` —
  computable before `createStream` once policyId is previewed.

## 2. Predicted addresses

CREATE address = `keccak256(rlp([operator, nonce]))[12:]` (existing
`_createAddress` in the deploy script). Let N = wallet A nonce read at
the execution gate (95 at prep snapshot; **re-read — any intervening
A tx shifts every prediction and the pin**). Offsets for §3:

| Offset | Contract |
|---:|---|
| N+0 | GasPassPaymasterLib (CREATE2 via forge library deploy; address from salt+initcode, verify empty-or-expected) |
| N+1 | GasPassRegistry |
| N+2 | ScopedAuthorization |
| N+4 | GasStreamController |
| N+5 | SelfDefendingController |
| N+6 | GasPassPaymaster |
| N+7 | SponsorshipReservation |

(N+3 is `setScopedAuthorization`.) Registry prediction (N+1) feeds the
pin recompute **before** the build is finalized — order of operations:
read N → predict registry → recompute pin → set both constants →
rebuild → dry-run → re-read N (must be unchanged) → broadcast.
Pre-broadcast: every predicted address must have empty code on Atlantic;
abort otherwise. During broadcast: deployed-vs-predicted mismatch on
any step = abort (nonce drift), never continue.

## 3. Transaction sequence (operator A, sequential nonces)

Conditional step 0 does not consume an A nonce (sent by D).

| # | Tx | Notes / gate |
|---:|---|---|
| 0 | D→A top-up (only if A balance < required + buffer at gate) | amount = shortfall only; currently unnecessary (see §0.4) |
| 1 | CREATE2 GasPassPaymasterLib | new pin constant ⇒ new lib bytecode/address vs previous unit |
| 2 | CREATE GasPassRegistry | predicted N+1; pin was computed for this address |
| 3 | CREATE ScopedAuthorization(registry, entryPoint) | |
| 4 | registry.setScopedAuthorization(SA) | read-back assert |
| 5 | CREATE GasStreamController(A, registry) | registry immutable embedded in runtime |
| 5b | **GATE (read-only): `extcodehash(controller)` == recomputed pin == both in-tree constants; `controller.registry() == registry`** | mismatch ⇒ ABORT before paymaster deploy (sunk ≈ steps 1–5 only) |
| 6 | CREATE SelfDefendingController(registry, previewNextPolicyId) | |
| 7 | CREATE GasPassPaymaster(EP, registry, defender, **controller**, A, guardian, validityWindow) | constructor does not pin-check — gate 5b is the control |
| 8 | CREATE SponsorshipReservation(registry, **controller**, paymaster, A) | controller required for stream reservations (else `ReservationStreamNotConfigured`) |
| 9 | paymaster.setReservation(reservation) | |
| 10 | reservation.setReserver(A, true) | |
| 11 | controller.setSpender(paymaster, true) | switch only; debit also requires policy-bound paymaster |
| 12 | registry.createPolicy(policy) | finite caps + requiresReservation (F-A); policyId must equal preview |
| 13 | paymaster.setFeeCeiling(5 gwei) | |
| 14 | defender.setSpendRateWindow(3600) | |
| 15 | defender.setGlobalSpendCap(derived, nonzero) | before activation (F-A) |
| 16 | defender.setSpendRateThreshold(derived) | |
| 17 | paymaster.setPolicyAllowed(policyId, true) | binds policy; pointers freeze once funded |
| 18 | controller.createStream(policyId, user, rate, 0.005 PHRS cap, start, end) | streamId must equal precomputed value |
| 19 | paymaster.setStream(policyId, user, streamId) | **must precede funding**: `setStream` reverts `PointersFrozenWhileFunded` once bound+funded (cancelled-link exception only). Streams are therefore linked before proof ops — the S1 plan's "no setStream until proof passes" is not executable as written; risk is bounded by the 0.005 cap + defender cap + grant maxCost, and the stream can be paused (step 27) if proof fails |
| 20 | controller.checkpointStream(streamId) | materializes accrued quota; assert `accruedQuota ≥` proof need |
| 21 | transfer 0.1 PHRS A → paymaster | shortfall only |
| 22 | paymaster.fundPolicy(policyId, 0.1 PHRS) | funding gate checked first |
| 23 | registry.activatePolicy(policyId) | assert `isLive() == true` after |
| 24 | SA.registerAuthorization(grant, sponsorSig) | grant: LiveAccount → ReferenceApp/`run` only, maxCost 0.005 PHRS, fresh nonce/expiry; separate signing approval |
| 25 | Proof op 1 — stream-settled: reserve + direct `handleOps` `run(1)` | expect stream debit, I1 wei-exact, `SpendSettled`, no `PostOpRevertReason` |
| 26 | controller.pauseStream(streamId) | |
| 27 | Proof op 2 — pause-fallback: reserve + direct `handleOps` `run(1)` | expect recorded base settlement **and** stream `spent` increased by min(settled, accrued) (F-C — the closure evidence); no unrecorded drain |
| 28 | controller.unpauseStream(streamId) | assert remaining quota reduced by fallback amount (no double exposure) |
| 29 | Cap-stop check | prefer read-only `eth_call` validation simulation showing rejection at/over cap (bundle-proof F-B evidence is the local inverted probe; live bundle overshoot attempt only if coordinator explicitly approves the extra spend) |
| 30 | Final read-only verification (§5) + old-unit snapshot diff | |

Transport for proof ops: direct `EntryPoint.handleOps` by A (bundler
unproven — label it that way everywhere).

## 4. Fork dry-run procedure (mandatory before broadcast)

Atlantic public RPC rejects block-identifier objects and
`forge script --broadcast` fails against it (`PARAM_VERIFY_ERROR`) —
use the proven identical-payload method from
`evidence/full-stack-redeploy/RESULT.md`:

1. Local anvil, chain 688689, base fee 1 gwei; etch real Atlantic
   EntryPoint + SenderCreator + ReferenceApp + CREATE2 deployer
   runtime; impersonate A at nonce N (gate-read value), fund A locally
   to the gate-read balance.
2. Broadcast the exact updated deploy+proof script to anvil; require
   every tx status 1, deployed addresses == §2 predictions, policyId
   == preview, streamId == precomputed, pin gate 5b passes on anvil
   (same registry address ⇒ same controller codehash as live).
3. Record per-step gasUsed from anvil receipts; replace every estimate
   in §5 cost model; recompute total at 1 / 1.5 gwei. If
   funding + gas > 0.15 PHRS at the gated base fee ⇒ NO-GO, report to
   coordinator, do not broadcast.
4. Extract the exact tx payloads (to/value/data/gasLimit, nonces
   N..N+k) from the anvil run. Live broadcast = sign those payloads
   locally (type-2, maxFee 2 gwei, priority 1 wei — re-check against
   live base fee), send sequentially to Atlantic, verify each receipt
   status 1 **before** sending the next. Payloads containing
   timestamps (grant expiry, stream start/end, op validity) must still
   be valid at broadcast time or the dry run is redone.
5. Commands (adapt paths to the fix branch; foundry at `~/.foundry/bin`):
   `forge build`, `forge test` (full + R-23 closure suites),
   `node scripts/recompute-controller-pin.mjs --registry <predicted>`,
   `anvil --chain-id 688689 --base-fee 1000000000` (+ etch/impersonate
   setup from the previous full-stack dry-run harness),
   `forge script <updated script> --rpc-url http://127.0.0.1:8545 --broadcast`
   against anvil only.

## 5. Cost model vs 0.15 PHRS cap

S1 estimates (pre-fix gas; dry-run receipts replace them):

| Item | Gas |
|---|---:|
| Previous full-stack unit, 18 tx (measured live) | 22,674,281 |
| GasStreamController CREATE (est, 5,947 B runtime pre-fix) | 1,450,000 |
| setSpender / createStream / setStream / checkpoint (est) | 395,000 |
| Grant register (measured) | 256,873 |
| Proof: reserve×2–3 + 2× handleOps + pause/unpause (est) | 1,860,000 |
| D→A top-up (only if needed) | 21,000 |
| **Total gas** | **26,657,154** |

Outlay = 0.1 PHRS funding + gas. @1 gwei = **0.126657 PHRS** (headroom
0.023343). @1.5 gwei = 0.139986. Break-even base fee 1.876 gwei ⇒
**abort gate: base fee > 1.5 gwei**. Accounting: cap applies to net
combined A+D outlay (funding + all gas incl. top-up gas); a top-up's
principal is an internal transfer and must not be double-counted.
Fix code (F-A/F-B/F-C) will grow bytecode/gas — if dry-run total
exceeds the model, the cap still binds; options are coordinator
decision (raise cap / shrink proof scope), never silent overspend.
Sunk-cost checkpoints: abort at gate 5b ≈ steps 1–5 gas only
(~0.0054 PHRS @1 gwei per S1); abort after funding strands the 0.1
deposit minus withdrawable ≈ 0.0594 (D-9) — treat step 22 as the
point of no cheap return.

## 6. Stop conditions (any one ⇒ stop, report, do not improvise)

- Any tx receipt status 0; any deployed-vs-predicted address mismatch;
  policyId/streamId ≠ precomputed; pin mismatch at gate 5b.
- Base fee > 1.5 gwei at gate or rising through it mid-sequence
  (pause between steps; resume only under coordinator go).
- Cumulative outlay would reach 0.15 PHRS (recompute before each
  step from actual receipts + remaining dry-run gas at current fee).
- Wallet A nonce ≠ N at gate (predictions/pin stale ⇒ redo §2/§4);
  A balance insufficient and top-up not approved/executed.
- Old units' snapshot differs from prep snapshot in any deposit/
  isLive/code field (something else is moving — investigate first).
- Proof op 1 fails to stream-settle or I1 not wei-exact ⇒ do not
  proceed to pause-fallback proof; pause the stream, leave unit
  funded-but-unproven, report. R-23 stays OPEN in docs.
- Any `PostOpRevertReason` / `SpendRecordFailed` /
  `ReservationSettleFailed` in proof receipts ⇒ closure claim void.

## 7. Verification checklist (post-broadcast, read-only)

New unit:
- [ ] Code sizes + sha256 for lib/registry/SA/controller/defender/
      paymaster/reservation match fix-branch artifacts, all ≤ EIP-170.
- [ ] `extcodehash(controller)` == recomputed pin == both constants;
      `controller.registry() == registry`; `controller.owner() == A`;
      `authorizedSpenders(paymaster) == true`.
- [ ] Wiring closure: `registry.scopedAuthorization == SA`,
      `SA.registry/entryPoint`, `pm.registry/defender/reservation/
      entryPoint`, **`pm.streamController == controller` (streams ON)**,
      `defender.registry/policyId`, `reservation.registry/paymaster/
      streamController`, `reservers(A) == true`.
- [ ] `pm.isLive() == true`, not paused, feeCeiling 5 gwei,
      `getDeposit()` reconciles: 0.1 PHRS − realised proof costs,
      wei-exact vs receipts.
- [ ] Policy ACTIVE, allowlist exactly [ReferenceApp]/[`run(uint256)`],
      finite caps, `requiresReservation == true`, bound policyId match.
- [ ] Defender cap/threshold/window as derived, not paused/tripped.
- [ ] Scope discrimination: in-scope `getAuthorizationForCalls`
      `(true, expiry)`; out-target/out-selector/mixed/empty `(false,0)`;
      out-of-scope `validatePaymasterUserOp` reverts `UserNotAuthorized`.
- [ ] Stream state: cap/rate/start/end as created, `streamOf(policy,
      user) == streamId`, checkpointed accrual recorded.
- [ ] Proof op 1: stream `spent` delta == stream-settled portion,
      I1 wei-exact (settled = realised + unspent reserve), EP nonce
      advanced, `success=true`, no failure events.
- [ ] Proof op 2 (paused): base settlement recorded (`SpendSettled`),
      **stream `spent` increased by min(settled, accruedQuota)** (F-C),
      deposit delta == realised cost, no `PostOpRevertReason`.
- [ ] After unpause: remaining quota = accrued − spent reflects both
      debits (no double exposure), numbers recorded wei-exact.
- [ ] Cap-stop simulation result recorded with exact revert/return.
- [ ] Wallet A/D balances+nonces reconcile wei-exactly vs cap ledger.

Untouched units (diff vs `snapshot-2026-12-12.json`, exact values):
- [ ] Previous full-stack paymaster
      `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` deposit
      99,319,575,000,000,000 wei, isLive, streams OFF, code sha256
      unchanged; its registry/SA/defender/reservation unchanged.
- [ ] Singleton `0x1CD0503bacfa3De01239C38987308c718A67e50E` deposit
      4,999,355,403,000,000,000 wei, isLive, unchanged.
- [ ] Per-policy unit `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
      deposit 1,998,788,892,000,000,000 wei, isLive, unchanged.
- [ ] Scoped proof `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`
      deposit 45,000,000,000,000,000 wei, isLive, unchanged.

Evidence to file: `evidence/r23-closure/` (RESULT.md with tx table,
dry-run receipts, pin recompute output, verification script + output,
snapshot before/after JSON, cost ledger vs 0.15 cap) and a new
`deployments/atlantic-r23-unit.json`; historical deployment records
untouched. Docs wording per `DOCS-DRAFT.md` — closed variant only if
every box above passes.
