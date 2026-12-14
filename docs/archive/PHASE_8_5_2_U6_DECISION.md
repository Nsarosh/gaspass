# Phase 8.5.2 — U-6 Decision Record

- **Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `c1184b9`.
- **Status: PENDING — no owner decision recorded anywhere in the repo.** This review does NOT assume U-6 approved. Nothing in this document constitutes approval.

## 1. What U-6 is

U-6 is the owner decision recorded as OPEN in `PHASE_8_5_2_OPEN_RISKS.md`: under architecture A-P (shared paymaster with per-policy escrow), **strict liveness isolation is impossible** (Theorem 2, Accounting Model §3). The design therefore narrows the requirement from strict isolation to **solvency isolation only** (I-E2-R: `D ≥ E`, `F ≥ 0` always). U-6 asks the owner to accept that narrowing — i.e. to accept that one policy's activity can block other policies' liveness while solvency still holds.

The narrowing is **honestly recorded**: Escrow Design §1 ("What I-E2-R does not claim") and §9, Accounting Model §3 (Theorem 2) and §10, Architecture Comparison §1, Open Risks U-6. It is not hidden. But the decision question as posed in the docs is mis-framed as binary ("strict vs solvency isolation"). The real questions are quantitative (§2–§4), and none of them is posed in the design docs.

## 2. The concrete liveness cost (measured, not hypothetical)

**Reservation-lock exhaustion — CONSTRUCTIBLE, zero cost, no revert needed** (`PHASE_8_5_2_G8_MEASUREMENT.md` §B.1):

- Float F = H_MIN_FLOAT = 0.0122 ether. Per-op reservation bound W′ ≈ 0.001305 ether.
- `MAX_LIVE_RESERVATIONS_PER_USER = 10` (`SponsorshipReservation.sol:284`); `MAX_RESERVATION_TTL = 3600` s (`SponsorshipReservation.sol:273`); `reserve()` is `onlyReserverOrSelf(user)` (`SponsorshipReservation.sol:490`, modifier lines 406–407) — any authorized user can reserve for themself.
- User U, authorized on policy P, calls `reserve()` 9 times for worst-case ops and does not submit them. Cost to U: 9 × `reserve()` gas only — no funds spent, no op executed, no revert. R = 9 × 0.001305 = 0.011745 ether locked. F − R = **0.000455 ether < W′ = 0.001305 ether**.
- Effect: user Q (any policy, fully solvent, untouched escrow) calls `reserve()` → the M3 float gate fails → `reserve()` reverts. Q cannot submit any worst-case op until U's reservations settle, are released, or expire (≤ 1 h). U can sustain the block indefinitely by releasing and re-reserving, or by re-reserving after expiry.
- **Solvency throughout:** F ≥ 0; D ≥ E; I-E2-R holds at every step. Q's liveness is destroyed by P's user's activity while solvency is untouched. Theorem 2 is intact and the scenario is real.

**Why this matters quantitatively:** H_MIN_FLOAT = 10×WORST is exactly **one user's** maximum reservation load. The float target is sized for ONE user, not for the system's concurrent users. Any second concurrent user holding worst-case reservations is a liveness casualty by construction. In normal operation this is a transient delay (ops settle in seconds–minutes); as a deliberate grief it is a ≤1 h block per cycle, renewable at zero cost. The design never quantifies this attack cost (zero) or the block duration (≤1 h per cycle).

**Float exhaustion via postOp reverts — HYPOTHETICAL, no reachable trigger demonstrated** (measurement doc §B.2): the reviewer could not construct a postOp revert via real `handleOps` (spender revocation is caught at validation with deposit delta 0; self-release is blocked by a hash fixed-point; the context is paymaster-built). The earliest reachable revert costs only ≈ 0.000471 ether, so ten early reverts = 0.00471 ether < F = 0.0122 — one user CANNOT exhaust the float via early reverts. Exhaustion needs LATE reverts (A_i ≈ W′), which need a floor failure or a settle bug. The design's H_MIN_FLOAT sizing (10 full-W′ reverts) is the most pessimistic case with **no demonstrated trigger** — and the design never justifies why 10 full-W′ reverts is the right sizing.

## 3. The recovery asymmetry (the part the design does not specify)

- **Locks are recoverable:** `markFailed` by the SDK monitor/reserver (`SponsorshipReservation.sol:634`), `releaseExpired` after TTL ≤ 1 h, or the user's own `release()` (`SponsorshipReservation.sol:578`). The lock-exhaustion scenario is transient and self-healing (bounded by op settlement time or the 1 h TTL).
- **Float is NOT recoverable except by owner top-up.** `markFailed`/expiry release the lock (R decreases) but do not restore F — the revert charge is gone. If float exhaustion ever occurred, Q would stay blocked even AFTER all locks released (F′ ≈ 0.0005 < W′ = 0.001305) until the owner tops up the float. **The design specifies no top-up procedure: no owner, no funding source, no response time, no monitoring/alerting.** The liveness recovery of A-P therefore depends on an unstaffed, unspecified operational duty.

## 4. The actual decision questions (quantitative, not binary)

The owner must answer these — "strict vs solvency isolation" is not the question:

1. Is a ≤1 h block of all users by one user's 9 zero-cost reservations acceptable for this deployment?
2. Is the float top-up duty staffed — who is on call, with what funds, how fast?
3. What concurrent-user count is the float sized for? (10× covers one user; what covers five? At U concurrent users the simultaneous exposure is 10×U×WORST.)
4. Is the float sizing (10 full-W′ reverts) the right sizing, given no reachable revert trigger was demonstrated — or is H_MIN_FLOAT oversized, or mis-sized?

## 5. What each choice implies

| Choice | Consequence |
|---|---|
| **Accept solvency-only isolation under A-P** | U-6 is closed for A-P. The owner accepts the §2 lock-exhaustion grief (≤1 h per cycle, zero cost, renewable) and the §3 unstaffed float top-up duty. The design must then also answer questions 2–4 above (staffing, concurrency sizing, trigger justification) — acceptance of the narrowing does not answer them. |
| **Require strict isolation** | A-P is rejected as an architecture. The answer is architecture B (independent paymaster + deposit per policy) — see measurement doc §C — or the unexamined fourth architecture below. |
| **Choose architecture B** | **U-6 is moot.** B has no shared float, so there is no shared liveness coupling, no Theorem 2 narrowing to decide, and no unstaffed float top-up duty. The owner decision reduces to "accept per-policy isolation by construction", which needs no U-6. (B still needs D-1 within each policy, the defender per policy, and measured floors — see `PHASE_8_5_2_FINAL_ADVERSARIAL_REVIEW.md` §10.) |
| **Fourth architecture (unexamined): per-policy float partitions** | A-P with a per-policy float sub-ledger inside the shared paymaster (per-policy float balance F_p with a reserve-time gate amount ≤ F_p − R_p, topped up per policy). Theorem 2 proves strict isolation impossible for a SHARED float; a PARTITIONED float is a different design that bounds liveness isolation (P's reverts consume P's partition; Q is unaffected until P's partition is exhausted — or never, with hard partitions). Cost is float fragmentation (total float = Σ per-policy floats > shared float for the same coverage — the classic pooling-vs-partitioning tradeoff). The 8.5.2 design dismisses it as "not specified" (Architecture Comparison §8) rather than proving it impossible or pricing the tradeoff. If A-P is ever revisited, this option must be evaluated before accepting solvency-only isolation. |

## 6. Decision record (to be completed by the owner)

| Field | Value |
|---|---|
| Decision | _(undecided — PENDING)_ |
| Options considered | Accept solvency-only isolation under A-P / Require strict isolation (→ B) / Choose B / Evaluate per-policy float partitions |
| Answers to §4 questions 1–4 | _(not provided)_ |
| Decided by | _(owner)_ |
| Date | _(—)_ |
| Recorded in | This file, `PHASE_8_5_2_U6_DECISION.md` §6 |

**Status: PENDING.** No owner decision has been supplied to this review and none is recorded in the repo. This review assumes nothing about U-6 and treats A-P's solvency-only narrowing as an open decision, not an accepted one.
