# Adversarial Test Report — GasPass Phase 8.5.78, Feature 5 (Sergeant S3)

**Suite:** `tests/quota-proof/QuotaProofAdversarial.t.sol` (13 tests) +
attack probes inside `QuotaProofScenarios.t.sol` (QP06 race, QP12
revocation probes, QP15 postOp failure) + S1's adversarial suites
(cited, not re-run by S3).
**Result:** 13/13 adversarial tests PASS
(`s3/logs/quota_proof_rerun.log`). No production code was modified by
this suite; no test was weakened or deleted to obtain a pass.
**Date measured:** 2026-12-10/11. Forge 1.10.1, solc 0.8.24.

## Attack paths attempted and what held

### ADV01 — Non-reserver reserve attempt — HELD
An address that is neither the reserver, the user themself, nor the
owner cannot create a reservation: reverts `CallerNotReserver`.

### ADV02 — Attacker cannot lock a victim's quota — HELD
An attacker cannot reserve *for* a victim in a way that locks the
victim's quota against them: reservation creation is restricted to the
reserver role and the user themself, and a reservation's committed
amount counts only against its own (policy, user) pair. The victim's
remaining quota is untouched by attacker activity on other pairs.

### ADV03 — Live-cap exhaustion (10 holds) + victim remediation — HELD
`MAX_LIVE_RESERVATIONS_PER_USER = 10`. After 10 live holds for a user,
the 11th reserve reverts (`TooManyLiveReservations`). The victim can
remediate unilaterally via `releaseAll()` — no admin, no reserver, no
monitor needed. Gas: `releaseAll` (10 holds) 419,036.

### ADV04 / ADV04b / ADV04c — Double-settle and forged settle — HELD
- Double `settle()` on the same reservation: the second call reverts
  (terminal state — a reservation settles at most once).
- Attacker calling `settle()` directly (not via the paymaster): reverts
  (the settle gate admits only the policy's paymaster from the registry
  or the stored paymaster).
- `settle()` of an unknown hash: reverts (no reservation record).

### ADV05 — Cannot release another user's reservation — HELD
`release()` by anyone other than the reserver, the user, or the owner
reverts. Only the owner/reserver/user may free a hold.

### ADV06 / ADV06b — Malformed reservations — HELD
Zero amount, past expiry, and over-TTL (`MAX_RESERVATION_TTL` = 3600 s)
reservations all revert at creation. Amount above `maxSpendPerTx`
reverts `ReservationExceedsMaxSpend`.

### ADV07 — Foreign / cancelled stream — HELD
A reservation naming a stream that is foreign to the paymaster (or a
cancelled stream) is refused: the stream-ownership check requires the
named stream to equal the paymaster-linked stream.

### ADV08 — Lifecycle guards — HELD
Every state transition enforces the status machine
(None → Pending → Reserved → Settled/Released/Failed): invalid
transitions revert `InvalidReservationStatus`; terminal states are
permanent (replay protection — see QP11: the same hash can never
re-reserve).

### ADV09 — Fuzz: aggregate consistency (256 runs) — HELD
`reservedFor(policy, user)` always equals the sum of that user's live
reservations, and `reservedByPolicy` always equals the sum over users:
the aggregate counters never drift from the individual records under
random reserve/release/settle sequences.

### ADV10 — Fuzz: reserve never exceeds free quota (256 runs) — HELD
Under random sequences, no reserve ever commits more than the free
quota/budget at its level: the admission check
(`free = cap − spent − committed`) is exact at every level.

## Related attack surface proven elsewhere in this phase

- **Concurrent reservation race (QP06):** two distinct hashes racing
  the same tight quota — the second reverts; the worst-case overshoot
  for *unreserved* concurrent ops is bounded by one `maxSpendPerTx`
  (pre-existing `ReservationRace.t.sol` pin: tight `perUserCap`
  0.0015 ether, WORST 1,170,000 gwei, SETTLED 0.00097 ether).
- **Grant replay / forgery (QP07):** EIP-712 nonce consumed at
  registration; identical replay, same-nonce-different-payload replay,
  and attacker-signed forgery all revert (`NonceAlreadyUsed`,
  `InvalidSignature`). Cross-chain / cross-deployment / cross-policy /
  cross-user / cross-paymaster / cross-EntryPoint binding and
  malleability rejection are proven in S1's adversarial suite
  (`tests/attacks/QuotaEngineAdversarial.t.sol`).
- **Grant revocation (QP12):** revoked grant authorizes nothing;
  revoked nonce stays consumed; fresh-nonce re-issuance restores
  access; policy pause kills the grant path.
- **PostOp failure (QP15):** registry `recordSpend` failure is loud
  (`SpendRecordFailed`), settlement survives, the reservation still
  settles, and a postOp retry moves the funding ledger by exactly 0
  (no double-count) even though the `settled` idempotency mark is not
  set on that path.
- **QuotaEngine concurrent bound (S1 spec §7, proven in S1's
  adversarial suite):** on opt-in (non-mandatory) policies, N
  concurrent unreserved validations can each pass; overspend is bounded
  by (N−1) × `maxSpendPerOp`. On the mandatory-reservation path the
  closure is exact.

## What FAILED (honest)

One finding is a **live defect in S1's Feature 1 integration**, not in
the system under test before this phase: the QuotaEngine settlement
feed (defender `recordSpend` → `engine.consume`) runs out of gas inside
the postOp stipends, so the engine's spent ledgers never update and no
engine-level budget binds end to end. Full root cause in
`QUOTA_PROOF_REPORT.md` §3 and `S3_Report.md`. The defect was found by
the scenario suite (QP03 Part B) and corroborated by S1's own failing
test. It is a **fail-open direction for quota enforcement**
(the check sees stale spend and admits ops that should be denied),
though the registry's own I1 accounting is unaffected and the failure
is loud (`DefenderReportFailed`).

## Remaining limitations

- The adversarial suite runs against the local harness (MockEntryPoint);
  it does not cover a live bundler, a live EntryPoint, or MEV-style
  ordering.
- Fuzz runs are 256 runs each (bounded by the 6 GB cell); invariant
  suites for the new S1 contracts are S1's (`QuotaEngineInvariants`),
  not re-run by S3.
- The full battery (whole-suite fuzz + invariant + SDK + gas) awaits
  the coordinator's signal.
