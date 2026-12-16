# GasPass — Architecture & Threat Model (Phase 2 Design)

**Date:** 2026-12-07
**Status:** Historical Phase 2 design record — superseded as a status
statement. GasPass has since been implemented, deployed, live-proven,
hardened, and packaged; see `docs/ARCHITECTURE_OVERVIEW.md` for the
current architecture and `SUBMISSION_README.md` for evidence/limitations.
The design analysis below is preserved because its Pharos
charge-by-`gas_limit` reasoning still explains the implemented bounds.

> **Measured reconciliation (2026-12-13/14, extended 2026-12-15 M/F and 2026-12-16 round-3):** the charge-by-limit
> premise above is what Pharos documentation states and what this
> design conservatively reserves against (`gasLimit x maxFee` quota
> reserve). Measured sponsored settlement on Atlantic was
> gasUsed-based: native sponsored vaults fell by the exact
> gasUsed fee, not the reserve — across 21 sponsored transactions
> (2 boundary/control on 2026-12-13 + 6 M + 5 F on 2026-12-15
> + 8 round-3 on 2026-12-16; cumulative
> fees 0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0,
> config restored; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0), settle
> accounting-only with operator = wallet A —
> `docs/BOUNDARY_PROOF.md` section 1/3),
> and ERC-4337 postOp settles on realised `actualGasCost`. Reserve
> by limit, settle by use — the bounds below remain the protection
> either way; do not read the historical premise as a measured
> overcharge claim.
**Prerequisite:** `docs/PHAROS_COMPATIBILITY.md` (Phase 1). Every fact marked **VERIFIED** below comes from that report and its cited official sources. Everything else is marked **ASSUMED** or **UNVERIFIED** and must not be built on without the Phase 2 empirical check it names.

**Network context (verified):** Pharos Atlantic Testnet, chain ID 688689, RPC `https://atlantic.dplabs-internal.com`, explorer `https://atlantic.pharosscan.xyz/`, native token PHRS (18 decimals). ERC-4337 EntryPoint v0.7.0 live at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`; SenderCreator v0.7.0 at `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`. Public RPC limit: 500 requests / 5 min. Max 64 pending transactions per address.

---

## 0. The one design driver: Pharos charges by `gas_limit`, not gas used

**Verified (Phase 1, §2):** on Pharos, the fee is charged by `gas_limit` at inclusion time, not gas used. A full EVM-style refund exists but does **not** reduce the charge. The docs recommend a +20% buffer on the limit — advice written for a sender paying their own gas.

For GasPass this inverts the normal ERC-4337 economics and is the single most important design fact:

- In a standard ERC-4337 flow the sponsor's exposure is roughly `gas used × gas price`, with unused gas refunded. On Pharos the sponsor's exposure is **`gas_limit × gas price`, regardless of how little gas the UserOp actually consumes**.
- A UserOp that requests a `callGasLimit` of 2,000,000 but executes a trivial call still costs the sponsor the full 2,000,000-gas charge at the UserOp's gas price.
- Therefore **the paymaster must never trust the UserOp's requested gas limits**. It must enforce a hard, per-policy bound on `callGasLimit + verificationGasLimit + preVerificationGas` at `validatePaymasterUserOp` time, before the EntryPoint charges anything, and reject anything above the bound. The bound is the policy's max gas per transaction, and it is a **spending cap**, not a gas estimate.
- There is no post-execution refund that repairs an oversized limit. The only defence is rejection at validation.

Every component in this document is shaped by that fact. Where the brief's wording assumes EVM-standard refund semantics, Pharos semantics win.

---

## 1. The `ISponsorshipAdapter` interface — one live implementation only

### 1.1 Why an adapter exists at all

Phase 1 proved that "willPay" does not exist in any official Pharos source: no contract, no RPC method, no docs page, no canonical-contract entry. Native "Gas Substitution" is a roadmap item on `pharos.xyz/agent-native` (testnet Proof 1) with **no published interface**. The only verified sponsorship mechanism on Atlantic today is **ERC-4337 with a project-deployed paymaster** against the live EntryPoint v0.7.0.

The brief's own rule (isolate unavailable protocol details behind an adapter instead of fabricating an implementation) therefore governs: the system must never call, import, or depend on a "willPay" function, contract, or endpoint directly. "willPay" is treated as **project-defined intent** — a name for "a sponsor is willing to pay for this transaction" — and it lives only behind `ISponsorshipAdapter`.

### 1.2 Interface definition (design-level)

`ISponsorshipAdapter` is the single seam between the sponsorship decision logic (registry, policies, quota) and the mechanism that actually pays gas. Its contract:

```
interface ISponsorshipAdapter {
    // Decision: is this transaction eligible for sponsorship under the
    // caller's policy, and at what maximum gas cost?
    // Pure view — no state change, no funds moved.
    function evaluateSponsorship(
        address user,
        address target,
        bytes4 selector,
        uint256 maxGasLimit,
        bytes calldata context
    ) external view returns (
        bool eligible,
        uint256 maxGasLimitAllowed,   // hard bound enforced downstream
        bytes memory paymasterData     // opaque, consumed by the paymaster
    );

    // Execution hook: the adapter's mechanism pays gas for the
    // transaction. For the ERC-4337 adapter this is the paymaster's
    // validatePaymasterUserOp / postOp flow driven by the EntryPoint.
    // Returns false (or reverts) if sponsorship is refused at execution.
    function sponsor(
        address user,
        bytes calldata sponsorshipContext
    ) external returns (bool success);

    // Liveness / capability reporting so the SDK and dashboard never
    // assume a mechanism exists that does not.
    function mechanismId() external pure returns (string memory);
    function isLive() external view returns (bool);
}
```

Design rules for the interface:

1. **Decision and payment are separated.** `evaluateSponsorship` is a read-only eligibility check the SDK/dashboard can call freely. `sponsor` is the execution path. Nothing in the registry or policy logic may assume which mechanism will execute; it only asks the adapter.
2. **The adapter never owns policy.** It asks the registry (see §3.1) whether a policy is active, whether the user is authorized, and what the remaining quota is. The adapter is a *transport* for the sponsorship decision, not the decision-maker. If the registry says no, every adapter must say no.
3. **Gas bounds cross the seam explicitly.** `evaluateSponsorship` returns `maxGasLimitAllowed`; the execution path must enforce it (see §2). A bound that exists only in the registry and is never enforced by the paymaster is not a bound.
4. **Opaque `paymasterData`.** ERC-4337-specific encoding (policy ID, expiry, signature, etc.) lives inside `paymasterData` and is never parsed by the registry or the SDK. A future native adapter would use a different encoding without touching the registry.
5. **No fallback to an unimplemented mechanism.** If `isLive()` is false for every registered adapter, the system reports "sponsorship unavailable" — it never synthesises a "willPay" call, never calls an undocumented RPC method, and never fabricates a native sponsored-transaction format.

### 1.3 The only live implementation: `ERC4337PaymasterAdapter`

| Aspect | Detail |
|---|---|
| Mechanism | ERC-4337 paymaster contract implementing `IPaymaster` (EntryPoint v0.7.0 interface), deployed by the project and funded with PHRS. |
| EntryPoint | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (verified, Canonical Contracts page). |
| Role in flow | EntryPoint calls `validatePaymasterUserOp` during UserOp validation; `postOp` runs after execution for settlement bookkeeping. |
| Registry dependency | The paymaster calls `GasPassRegistry` (read-only) inside `validatePaymasterUserOp` for policy/quota checks. It holds no policy state of its own. |
| Funding | The paymaster contract holds PHRS deposited into the EntryPoint (standard `deposit()` / stake model). No other funding path is assumed. |

**Explicitly out of scope / not implemented:**
- A "native Pharos Gas Substitution adapter" — no published interface exists; adding one requires an official Pharos specification. The adapter slot is reserved, not implemented.
- A "willPay adapter" — "willPay" is brief-supplied terminology, not a Pharos primitive; there is nothing to adapt to.
- Any adapter that calls an undocumented RPC method or a third-party paymaster service. **(UNVERIFIED: no official Pharos paymaster service exists.)**

### 1.4 Where "willPay" is allowed to appear

- In project documentation, as a **defined term**: "`willPay` = the project's internal name for a sponsor's declared willingness to pay gas for a transaction, evaluated through `ISponsorshipAdapter`."
- In SDK-facing naming, only as an alias for `evaluateSponsorship` returning `eligible == true`.
- **Never** as a contract function, an RPC method name, a transaction field, or an assumed Pharos primitive. Any code review that finds a direct `willPay` call is a design violation.

---

## 2. Paymaster — `validatePaymasterUserOp` design

### 2.1 Flow position

Standard ERC-4337 v0.7.0: a bundler submits a UserOp to the EntryPoint; the EntryPoint calls the account's `validateUserOp`, then the paymaster's `validatePaymasterUserOp(userOp, userOpHash, maxCost)`; if both pass, the EntryPoint executes `callData` and charges the paymaster; `postOp` runs afterwards.

Pharos-specific consequence: because the charge is by `gas_limit` at inclusion, the amount the sponsor is exposed to is effectively fixed **before execution begins**, at validation time. `validatePaymasterUserOp` is therefore the last — and only — point at which the sponsor can refuse an oversized charge. `postOp` can record what happened; it cannot un-charge the sponsor.

### 2.2 Validation logic (ordered — order matters)

The paymaster performs these checks **in this order**, and returns the ERC-4337 failure signature (or reverts with a specific error) at the first failure. Checks are read-only against the registry; the paymaster writes no policy state during validation (state changes happen in `postOp`, see §2.5).

1. **Paymaster liveness / global pause.** If the `SelfDefendingController` reports a global pause or circuit-breaker trip, reject all UserOps. (See §3.6.)
2. **Caller is the EntryPoint.** `msg.sender` must equal the canonical EntryPoint address. Any other caller reverts. This is standard ERC-4337 hygiene and prevents direct calls from draining the paymaster.
3. **Policy exists and is active.** Decode `policyId` from `paymasterData`. Ask the registry: does the policy exist, is it activated, is it not revoked? Expiry is NOT compared against `block.timestamp` here (Phase 8.3, R3): validation reads the stored ACTIVE status only, and expiry is enforced by clamping `validationData.validUntil` to `policy.expiry` — the EntryPoint rejects inclusion past it (AA32, proven T4). A paused policy rejects (Invariant VII).
4. **User is authorized under the policy.** Ask the registry: is `userOp.sender` authorized for this policy (stored `granted` flag)? Authorization expiry is NOT compared against `block.timestamp` here (Phase 8.3, R3): it is enforced by the `validUntil` clamp (AA32 at inclusion). Authorization is checked **at validation time**, not at entitlement issuance time. A revoked authorization rejects even if the UserOp was constructed earlier.
5. **Entitlement re-check (registry, not token).** Ask the registry to re-verify that the sender currently holds the required entitlement (GasPassNFT balance for the policy's token ID) **and** return the token type's expiry. The expiry is NOT compared against `block.timestamp` here (Phase 8.3, R2): it is enforced by the `validUntil` clamp (AA32 at inclusion). The NFT balance is a necessary condition, never a sufficient one: the registry re-checks ownership + validity at execution (see §3.2). A transferred entitlement fails here for the previous owner (Invariant V).
6. **Target and selector allowlist.** The UserOp's `callData` target and function selector must be in the policy's allowed-targets/allowed-selectors set. Any disallowed target or selector rejects. This is the primary defence against a sponsored UserOp being used to call an arbitrary contract (e.g. a token transfer to an attacker, or a call into the paymaster/registry itself). **The paymaster and registry addresses themselves must never be allowlisted.**
7. **Per-transaction gas bound (the Pharos-critical check).** Compute:
   ```
   totalGasLimit = userOp.callGasLimit
                 + userOp.verificationGasLimit
                 + userOp.preVerificationGas
   ```
   Reject if `totalGasLimit > policy.maxGasPerTx`. Also reject if any individual component exceeds its own per-policy component cap where one is set (see §2.3). This is the check that converts Pharos's charge-by-limit semantics from an unbounded exposure into a bounded one. **This check must run before any other check that could be expensive in gas, and it must use the UserOp's declared limits, not an estimate.**
8. **Per-user quota.** Ask the registry / quota accounting: does the user have remaining quota ≥ the worst-case cost of this UserOp (`totalGasLimit × maxFeePerGas`, capped by policy max spend per tx)? Reject if not (Invariant I). Note the cost basis is the **limit**, not expected use — a policy that prices quota on expected use would systematically under-charge on Pharos.
9. **Sponsor global budget.** Ask the registry: does the sponsor's remaining global budget cover the worst-case cost of this UserOp? Reject if not (Invariant II). This is a separate check from per-user quota; a user with quota left cannot spend past the sponsor's budget.
10. **Rate limiting / tx-count caps.** Ask the `SelfDefendingController`: is the sender within the per-user time-window limit (tx count and gas in the window), and is the policy within its daily limit? Reject if exceeded. (See §3.6.)
11. **Replay protection.** The UserOp's nonce is enforced by the EntryPoint/account (standard ERC-4337), and the paymaster must additionally ensure `paymasterData` cannot be replayed across policies or users: `paymasterData` must bind the policy ID, the sender, and an expiry; a signature (if used) must cover all of these plus the UserOp hash. A `paymasterData` blob valid for user A must not validate for user B (Invariant VI).

If all checks pass, `validatePaymasterUserOp` returns the ERC-4337 success context (`context` bytes + `validationData` with a validity window) and the EntryPoint proceeds to execution.

### 2.3 Per-policy gas-limit caps — why each component is bounded

| Component | What it is | Why it is bounded separately |
|---|---|---|
| `callGasLimit` | Gas available to the sender's `callData` execution. | This is the largest and most attacker-controllable component. A malicious or careless UserOp can set it arbitrarily high; on Pharos the sponsor pays the full declared amount. The policy cap on `callGasLimit` is the primary sponsor-protection control. |
| `verificationGasLimit` | Gas available for account validation + paymaster validation. | A complex account (e.g. one whose `validateUserOp` does heavy work) could inflate this. Bounded per policy so a single UserOp cannot burn sponsor funds in validation. Must be set high enough for the actual account + paymaster validation cost, with headroom — but headroom here is sponsor exposure, so it is a policy parameter, not a guess. |
| `preVerificationGas` | Gas the bundler claims for pre-verification overhead (calldata, etc.). | Bundler-declared and therefore not fully trustworthy; a dishonest bundler could inflate it. Bounded per policy so the bundler's claim cannot exceed what the policy allows. |

**Why the sum is bounded, not just the parts:** the sponsor's charge is the sum of all three at the UserOp's gas price. Bounding each component individually but not the sum would still allow a UserOp at the maximum of every component simultaneously. The binding constraint is:

```
callGasLimit + verificationGasLimit + preVerificationGas  ≤  policy.maxGasPerTx
```

and additionally each component ≤ its own per-policy component cap (if set). `policy.maxGasPerTx` is the single number the sponsor underwrites per transaction. The SDK must surface it so users cannot construct a UserOp that will be rejected — but the paymaster must never trust the SDK to enforce it.

**Why the bound is per policy, not global:** different policies sponsor different kinds of work (a simple token transfer vs. a multi-step agent pipeline). A single global cap would either block legitimate complex transactions or over-expose the sponsor on simple ones. Each policy carries its own `maxGasPerTx`, set by the sponsor when the policy is created, and the paymaster enforces the bound of **the policy named in `paymasterData`**, never a looser one.

### 2.4 `validationData` and validity windows

`validatePaymasterUserOp` returns `validationData` encoding `validUntil` / `validAfter` (ERC-4337 v0.7.0 packed format). Design rules:

- `validUntil` is the caller-supplied anchor from the 116-byte `paymasterData` (`abi.encode(policyId, validUntil)`), clamped down to the policy's expiry, the authorization's expiry, the token type's expiry, and the linked stream's end-time — so a UserOp validated just before expiry cannot be bundled and executed after it (the EntryPoint enforces the clamp at inclusion with AA32; Phase 8.3, R1–R4, proven T4). The legacy 84-byte `paymasterData` (`abi.encode(policyId)` only) keeps the old `block.timestamp + validityWindow` anchor while the migration flag `legacyPaymasterDataAllowed` is true, and is rejected after the flag flips.
- The validity window should be short (design target: minutes, not hours) to limit the window in which a validated UserOp can be executed after the registry state has changed (e.g. a revocation landing between validation and inclusion).
- `validAfter` is 0 unless a specific delayed-start policy requires it (not a default).

### 2.5 `postOp` — settlement and accounting

`postOp(mode, context, actualGasCost)` runs after execution. Modes (ERC-4337 v0.7.0): `opSucceeded`, `opReverted`, `postOpReverted`.

Design rules:

- **Successful execution:** deduct the actual charged cost from the user's remaining quota and from the sponsor's global budget, and record the spend against the policy. The deduction basis is the **actual gas cost charged by the EntryPoint** (which on Pharos is the limit-based charge), not an estimate.
- **Reverted execution (`opReverted`):** the EntryPoint still charges the sponsor for the gas consumed up to the revert — including verification gas. The spend is still deducted (the sponsor paid it). This is the paymaster-griefing surface (see §5.3); `postOp` must record the revert so rate limiting and quota can react, but it cannot recover the spent gas.
- **`postOp` must never revert on the success path** in a way that would break settlement: accounting writes use checked arithmetic and bounded loops; a `postOp` revert would leave the spend unrecorded, which is worse than recording it.
- **Quota is deducted in `postOp`, not in validation.** Validation only *checks* that sufficient quota exists. This avoids double-spend accounting errors if a validated UserOp is never included (bundler drops it) — quota is only consumed when the EntryPoint actually charges. The trade-off is a race: two UserOps validated concurrently could both pass the quota check and both be included, overspending quota by up to one transaction's worth. Mitigation: the per-policy and global caps are set with this race in mind (see §5.1), and the registry's accounting must be monotonic (spend only increases; see §4).
- **Streaming quota (GasStreamController) interaction:** `postOp` reports spend to the stream controller so accrued quota is decremented. It never *grants* quota.
- **Stream cancellation in the validation→inclusion window (R-1).** Validation is view-only, so no true reservation can be written there (ERC-7562 forbids validation state writes, and a validated-but-never-included op must not consume quota). The enforceable equivalent is a **pinned authorization**: validation pins the stream it authorized against into the opaque `postOp` context (`abi.encode(policyId, user, userOpHash, streamId, postOpGasReserve)` — 160 bytes since Phase 7, Finding 1; 128 bytes before), and `postOp` settles against exactly that stream, re-validating it. Cancellation semantics:
  - *Cancelled before validation:* the stream contributes 0 quota (`accruedQuota` reads 0), the op is authorized on the base ledger only, and `postOp` settles base-only. Cancellation removes quota; it never bricks base sponsorship and never creates spending authority.
  - *Cancelled between validation and inclusion:* `postOp` reverts `StreamDebitFailed` with the full actual gas cost instead of falling back to the base ledger. `accruedQuota` reads 0 for a cancelled stream, so without an explicit `isStreamCancelled` check the debit would be skipped (portion 0) and the base ledger would silently absorb the whole cost — the same fail-open Defect 1 closed. The EntryPoint calls `postOp` exactly once per UserOp — there is no retry; the single call reverts (cancellation is terminal), so the spend is recorded in neither ledger — loud, never silent.
  - *Unlink (`clearStream`) or re-link between validation and inclusion:* cannot reroute an in-flight op. Settlement follows the pinned stream; the mapping change applies from the next validation. Cancelling does not unlink; unlinking is a separate owner action.
  - *Live stream drained by a concurrent op in the window:* settles normally — the stream takes what is left, the base ledger the remainder. This is the already-accepted validation-vs-inclusion race, bounded by one `maxSpendPerTx` for the two-op (pairwise) case — (N−1) × `maxSpendPerTx` for N ops (§4, Invariant I). It is distinguished from cancellation by the explicit `isStreamCancelled` read, not by the quota value (both read 0).
  - *Residual bound:* `maxSpendPerTx` remains a secondary safety limit only; the primary fix is the pinned authorization plus the explicit cancelled check. The one remaining hole it bounds is the concurrent-drain race above — cancellation itself can no longer overshoot the base ledger at all.

### 2.6 Atomic Sponsorship Reservation (Feature 2)

`SponsorshipReservation.sol` is a per-UserOp reservation ledger: `reserve()` commits worst-case spending before execution, `markValidated()` records that validation succeeded, `settle()` (paymaster-only, called from `postOp`) reconciles the reservation against the ACTUAL settled cost, and `release()` / `releaseExpired()` / `markFailed()` free a reservation that will never settle. Reservations are keyed by `userOpHash`, carry an expiry (max 1 hour), and are permanent replay protection: a hash can hold a reservation at most once, ever — including after terminal states.

**What is atomic, and what is NOT — the honest statement.** ERC-4337 validation is `view`-only: `validatePaymasterUserOp` cannot write state (ERC-7562 forbids validation state writes, and a validated-but-never-included op must not consume quota). Therefore NO reservation can be created atomically inside validation, and "validation + inclusion" can NEVER be atomic. This design does not claim otherwise. What it provides:

- **Explicit pre-reservation (off-chain-triggered, on-chain enforced).** Before submitting a UserOp, the user's SDK — or the user themself — calls `reserve(userOpHash, ...)` in a separate transaction, mined BEFORE the bundler simulates the op. Validation subtracts committed reservations for OTHER ops (`reservedForExcluding`; the op's own reservation is excluded so an op is not charged for its own commitment) from the available quota, daily spend, and sponsor budget. Two ops that BOTH pre-reserve cannot both be admitted against the same quota: the second validation fails `InsufficientQuota` (and against the same budget: `InsufficientBudget` — Phase 7.2 fixed validation to deduct reservations from the remaining budget, matching the advisory `evaluateSponsorship` path, which already did). The advisory `evaluateSponsorship` path deducts the full aggregate (conservative — it has no userOpHash to exclude).
- **Residual race (still open, bounded, documented).** An op that SKIPS pre-reservation races exactly as before: validation sees only quota minus other ops' reservations, and two unreserved (or one reserved + one unreserved) ops can both be admitted and both settle, overshooting quota by up to one `maxSpendPerTx` PAIRWISE — (N−1) × `maxSpendPerTx` for N ops (Invariant I; Phase 8.2 RISK-4, design test T11). A reservation created AFTER the bundler already simulated the UserOp likewise arrives too late for that validation. The `markValidated` step records the ordering on-chain; the Reservation Monitor shows which ops were reserved before validation and which were not.
- **Reconciliation, not re-pricing.** `settle()` runs in `postOp` AFTER the stream debit and the registry record, with the settled cost `actualGasCost + postOpGasReserveCost` (Finding 1). It never changes what the ledgers were charged: it releases `reserved − settled` and records a `shortfall` when the settled cost exceeded the reservation (possible only if the reservation was created for less than the validation worst-case — the paymaster still settles the full cost). Invariant: `settled + released == reserved`, or `reserved + shortfall == settled`.
- **Fail-closed on cancelled streams (R-1).** `reserve()` reverts if the named stream is already cancelled; `settle()` reverts if it was cancelled between reservation and settlement. The paymaster's own R-1 check (`_debitStream`) reverts first in `postOp`, so a cancelled stream can never reach settle through `postOp` — the settle-time check is defence in depth. A reservation whose stream is cancelled stays Reserved until expiry, then `releaseExpired()` frees it. Cancellation removes quota; it never bricks base sponsorship and never creates spending authority.
- **Expiry is mandatory.** Every reservation expires (max 1 hour). An expired-but-unswept reservation still counts in the aggregate — the aggregate cannot enumerate expired entries on-chain — so an off-chain monitor MUST sweep expired reservations (`releaseExpired()` is permissionless). Until swept, availability is understated, never overstated (fail-closed direction).
- **Settle is best-effort in `postOp`, by design.** If the reservation settle fails (e.g. the reserver marked the op failed while it was actually included — a race), `postOp` emits `ReservationSettleFailed` and settlement proceeds: the money accounting in the registry/stream ledgers is authoritative and must never be lost because secondary bookkeeping failed. A validation-time reservation read failure, by contrast, REVERTS (fail-closed: quota must never be overstated). The layer is opt-in per op and disabled when the paymaster's reservation address is `address(0)` — validation and settlement then behave exactly as before the layer existed.
- **Trust model.** `reserve()` is callable by owner-authorized reservers (SDK/bundler relayer) OR by the user for their own op. A reserver can only lock quota the user actually has (`amount ≤ available − alreadyReserved`, `amount ≤ maxSpendPerTx`): a compromised reserver can at worst lock a user's OWN remaining quota until expiry — it cannot spend it, move it, or lock anyone else's. `settle()` is paymaster-only.

---

## 3. Component interfaces

### 3.1 GasPassRegistry — policies, activation, authorization, revocation/expiration

The registry is the **single source of truth** for sponsorship decisions. The paymaster, the SDK, and the dashboard all read from it; only the registry (and its owner/admin flows) writes policy state.

```
interface IGasPassRegistry {
    // --- Policy lifecycle ---
    function createPolicy(SponsorshipPolicy calldata policy)
        external returns (bytes32 policyId);
    function activatePolicy(bytes32 policyId) external;
    function pausePolicy(bytes32 policyId) external;
    function revokePolicy(bytes32 policyId) external;   // terminal
    function updatePolicy(bytes32 policyId, SponsorshipPolicy calldata policy) external;
        // Updates allowed only while policy is not revoked; tightening
        // (lower caps) takes effect immediately; loosening requires
        // re-activation semantics — see design note below.

    // --- Authorization ---
    function authorizeUser(bytes32 policyId, address user, uint256 expiry) external;
    function revokeAuthorization(bytes32 policyId, address user) external;
    function isAuthorized(bytes32 policyId, address user)
        external view returns (bool);

    // --- Reads used by the paymaster (hot path) ---
    function getPolicy(bytes32 policyId)
        external view returns (SponsorshipPolicy memory);
    function isPolicyActive(bytes32 policyId) external view returns (bool);
    function getRemainingQuota(bytes32 policyId, address user)
        external view returns (uint256);
    function getRemainingBudget(bytes32 policyId)
        external view returns (uint256);

    // --- Entitlement re-check (hot path) ---
    function checkEntitlement(bytes32 policyId, address user)
        external view returns (bool valid);
        // Re-checks: NFT balance for the policy's token ID AND
        // entitlement validity (not expired, not revoked) at call time.

    // --- Accounting (called by paymaster postOp) ---
    function recordSpend(bytes32 policyId, address user, uint256 amount) external;
}
```

Design notes:

- **Policy states:** `DRAFT → ACTIVE ⇄ PAUSED → REVOKED` (terminal). `EXPIRED` is derived from `block.timestamp > policy.expiry`, not a stored state — a policy that passes its expiry is inactive without any transaction. A paused policy sponsors nothing (Invariant VII); a revoked policy can never be re-activated.
- **Who can do what:** policy CREATION is admin-only (Phase 8.5, 8.5-CRIT-2 — `DEFAULT_ADMIN_ROLE`; a sponsor can never self-create a policy bound to the live paymaster). Activation/pause/revoke and user authorization are sponsor (policy owner) or admin operations. The paymaster may call `recordSpend` only. The registry must enforce `msg.sender` roles; the paymaster address is allowlisted for `recordSpend` and for nothing else. A policy spends the deposit ONLY while ALSO allowlisted on the paymaster (`setPolicyAllowed`, default DENY, owner-only) — the second, independent gate.
- **Loosening a policy is a security event.** Raising `maxGasPerTx`, raising a budget, or adding an allowed target must not take effect silently on an already-active policy: the design requires either (a) the policy to be paused first, then updated, then re-activated, or (b) an explicit re-activation step after any loosening update. Tightening (lowering caps, removing targets, shortening expiry) takes effect immediately. This prevents a compromised or mistaken update from instantly widening sponsor exposure.
- **Expiry is a wall-clock bound, not a block-count bound.** Pharos block times are not a documented constant in the sources used; policies use `block.timestamp` expiry. **(ASSUMED: `block.timestamp` behaves as on standard EVM chains; verify empirically in Phase 2.)**
- **The registry never holds user funds.** It holds policy state and accounting. The paymaster holds the PHRS. Separation of funds from policy state limits the blast radius of a registry bug.

### 3.2 GasPassNFT — ERC-1155 entitlement token

**Status: ERC-1155 is NOT explicitly stated in official Pharos docs (Phase 1, §6). It is inferable only from EVM-equivalence. Phase 2 must deploy a minimal ERC-1155 on Atlantic and prove mint / transfer / burn before GasPassNFT is built on it. Fallback if ERC-1155 fails: ERC-721, or a registry-only entitlement (no token at all). The design below is written so the fallback requires no change to the registry or paymaster.**

```
interface IGasPassNFT {
    // ERC-1155 (OpenZeppelin) with one token ID per entitlement type.
    // Token IDs map to policies via the registry — the token itself
    // carries NO policy logic.
    function mintEntitlement(address to, uint256 tokenId, uint256 amount) external;
    function burnEntitlement(address from, uint256 tokenId, uint256 amount) external;
    function entitlementOf(address user, uint256 tokenId)
        external view returns (uint256 balance);
}
```

Design rules (the most important in this section):

1. **The token NEVER independently authorizes sponsorship.** Holding a GasPassNFT balance is a *necessary* condition for sponsorship under a policy that requires it, never a sufficient one. The paymaster asks the **registry** (`checkEntitlement`) at validation time, and the registry re-checks **both** current NFT ownership **and** entitlement validity (policy active, authorization valid, not expired, not revoked). A token holder whose authorization was revoked, or whose policy expired, is not sponsored — even though they still hold the token.
2. **Transfers are free; spending is not.** ERC-1155 tokens are transferable by design. A user who transfers their entitlement to another address loses the ability to spend under it immediately, because the registry's `checkEntitlement` reads the *current* balance at validation time (Invariant V). The previous owner cannot spend after transfer, and the new owner can only spend if they are also authorized under the policy — mere possession of the token does not confer authorization.
3. **One token ID per entitlement type; one entitlement type per policy (initial design).** A policy references a single `entitlementTokenId` (or `0` / none if the policy is authorization-only with no NFT requirement). Keeping the mapping 1:1 avoids cross-policy token confusion.
4. **Minting is an admin/sponsor operation; burning is admin or holder-initiated.** The NFT contract must not allow arbitrary minting — mint authority is the registry/admin. The NFT contract must not be callable by the paymaster for mint/burn (the paymaster only reads balances via the registry).
5. **Metadata is informational only.** Token URI / metadata describes the entitlement for the dashboard. It is never read by the paymaster or registry for authorization.

### 3.3 GasStreamController — time-based accrual with hard caps

Streams give a user quota that accrues over time (e.g. "up to X gas per day, accruing linearly") instead of a lump sum.

```
interface IGasStreamController {
    function createStream(
        bytes32 policyId, address user,
        uint256 accrualRatePerSecond,  // quota units per second
        uint256 cap,                   // hard maximum accrued quota
        uint256 startTime,
        uint256 endTime
    ) external returns (bytes32 streamId);

    function accruedQuota(bytes32 streamId)
        external view returns (uint256 available);
        // = min(cap, accruedCheckpoint - spent) ; never exceeds cap.
        // CHECKPOINTED (Phase 8.4): reads ONLY the stored checkpoint
        // materialised by `checkpointStream` — never wall-clock time —
        // so validation executes no TIMESTAMP in this contract (ERC-7562).
        // A never-checkpointed stream reads 0 (fail-closed).

    function checkpointStream(bytes32 streamId) external;
        // Permissionless execution-phase tx (like `rollover()`): sets
        // accruedCheckpoint = min(cap, rate x elapsed-as-of-now) and
        // checkpointAt = block.timestamp. Monotone-forward only;
        // same-block / backwards calls no-op (idempotent). The SDK /
        // monitor MUST call this before submitting stream-backed ops.

    function spendFromStream(bytes32 streamId, uint256 amount) external;
        // Called by the registry/paymaster postOp. Reverts if
        // amount > available (checkpointed available).

    function isStreamCancelled(bytes32 streamId)
        external view returns (bool cancelled);
        // R-1: accruedQuota reads 0 for a cancelled stream AND for a
        // live stream that accrued nothing — only this read tells
        // "cancelled after validation" (revert settlement) apart from
        // "legitimately drained" (settle normally).

    function pauseStream(bytes32 streamId) external;
    function cancelStream(bytes32 streamId) external;
        // Cancel is terminal; remaining accrued quota is forfeited
        // (not paid out, not transferred). Cancellation takes effect
        // at the next validation; an op validated before cancellation
        // reverts at settlement instead of falling back to base (R-1,
        // see §2.5). Cancelling does not unlink the stream.

    function getStream(bytes32 streamId)
        external view returns (Stream memory);
}
```

Design rules:

- **Checkpointed accrual (Phase 8.4, ERC-7562 R4).** Accrual is *materialised*, not live-read. `accruedQuota` returns `min(cap, accruedCheckpoint) - spent`, where `accruedCheckpoint` was written by an execution-phase `checkpointStream()` transaction. Validation therefore executes no TIMESTAMP in this contract: the live wall-clock computation (`_accruedTotal`) runs only inside `checkpointStream` and `cancelStream`. A stale checkpoint UNDER-admits (ops are rejected, never over-admitted); the over-admission bound from staleness is exactly 0, and the under-admission gap is `≤ rate × (now - checkpointAt)`, capped by `cap - accruedCheckpoint`. `checkpointStream` is permissionless and monotone-forward-only (replaying it is a no-op); it can never create quota beyond `min(cap, rate × elapsed)` because the value is recomputed absolutely from stored state. `cancelStream` materialises the checkpoint first, so the forfeited amount is exact. The SDK checkpoints before submitting stream-backed UserOps — `GasPass.execute()` calls `checkpointStream()` (and waits for confirmation) before building the op, and `GasPass.checkpointStream()` is the public entry point for monitors and quota displays — so a stream that was never checkpointed contributes 0 quota (fail-closed). See `PHASE_8_4_CHECKPOINT_DESIGN.md` for the full proof.
- **Hard cap (Invariant IV).** Accrued quota is `min(cap, rate × elapsed)`. The cap is enforced in the *view* function and in the *spend* function identically, so there is no path — view or execution — that reports or spends more than the cap. Accrual stops at the cap; it does not keep growing and it does not overflow.
- **Overflow/rounding-safe math.** Accrual is `rate × elapsed`. Both are `uint256`; the multiplication must use checked arithmetic (Solidity ≥0.8 default checked math, or explicit `SafeMath`-style checks) and must revert on overflow rather than wrap. Rounding is **down** (floor) on accrual, so the user can never accrue a fractional unit they have not earned, and the sponsor can never be charged for a rounding-up. `elapsed` is `min(block.timestamp, endTime) - startTime`, clamped at zero if `block.timestamp < startTime`.
- **Spend is monotonic.** `spent` only increases. `available = min(cap, accrued) - spent`, and `spendFromStream` reverts if `amount > available`. There is no "refund" or "top-up" path that decreases `spent` — failed transactions still consume the gas the sponsor paid (see §4, Invariant VIII).
- **Pause vs cancel.** Pausing a stream freezes accrual (elapsed time during the pause does not accrue) and blocks spending. Cancelling is terminal: the stream can never resume and its remaining accrued quota is forfeited. Pause is reversible by the sponsor/admin; cancel is not. Cancellation creates no spending authority: a cancelled stream contributes 0 quota from the next validation, and an op validated before cancellation reverts at settlement rather than falling back to the base ledger (R-1, see §2.5).
- **Stream expiry.** After `endTime`, no further accrual occurs and the remaining accrued quota remains spendable only until the policy itself expires (the policy expiry is the outer bound). A stream cannot outlive its policy.
- **Who calls `spendFromStream`:** only the registry (invoked from paymaster `postOp`). The stream controller trusts the registry, and the registry trusts only the paymaster for spend reports.

### 3.4 SponsorshipPolicy — the policy struct

A policy is the sponsor's complete statement of what they will pay for. It is stored in the registry and enforced by the paymaster.

```
struct SponsorshipPolicy {
    bytes32  policyId;
    address  sponsor;              // who funds and administers the policy
    address  paymaster;            // the paymaster contract bound to this policy
    uint256  entitlementTokenId;   // GasPassNFT token ID required (0 = none)
    // --- Gas bounds (Pharos charge-by-limit semantics) ---
    uint256  maxGasPerTx;          // HARD bound: callGasLimit + verificationGasLimit
                                   // + preVerificationGas must be ≤ this
    uint256  maxCallGasLimit;      // per-component cap (0 = use maxGasPerTx)
    uint256  maxVerificationGasLimit;
    uint256  maxPreVerificationGas;
    // --- Spending bounds ---
    uint256  maxSpendPerTx;        // max PHRS (wei) the sponsor will pay per tx
    uint256  perUserCap;           // max total PHRS (wei) a single user may consume
    uint256  sponsorBudget;        // global PHRS (wei) budget for the whole policy
    // --- Time-window / rate bounds ---
    uint256  txCountCap;           // max transactions per user under this policy
    uint256  dailyTxLimit;         // max transactions per user per day
    uint256  dailySpendLimit;      // max PHRS (wei) per user per day
    uint256  windowSeconds;        // window for the time-window limit
    uint256  maxTxPerWindow;       // max transactions per user per window
    // --- Target restrictions ---
    address[] allowedTargets;      // contracts the sponsored call may target
    bytes4[]  allowedSelectors;    // function selectors allowed on those targets
    // --- Lifecycle ---
    uint256  expiry;               // block.timestamp after which the policy is dead
    bool     active;               // admin-controlled activation flag
    bool     paused;               // admin-controlled pause flag
}
```

Design rules:

- **All amounts are in wei (PHRS), all gas in gas units.** No decimals ambiguity: PHRS has 18 decimals (verified via x402 docs); the policy stores raw wei.
- **Every bound is enforced by the paymaster, not the SDK.** The SDK may pre-check and warn, but a UserOp that violates any bound must be rejected by `validatePaymasterUserOp` even if the SDK (or a malicious client) submits it directly to a bundler.
- **`maxSpendPerTx` and `maxGasPerTx` are independent bounds and both are enforced.** A UserOp can be within the gas bound but exceed the spend bound if the gas price is high (`maxGasPerTx × maxFeePerGas > maxSpendPerTx`), so the paymaster must check worst-case cost (`totalGasLimit × maxFeePerGas`) against `maxSpendPerTx` as well as checking `totalGasLimit` against `maxGasPerTx`.
- **`allowedTargets` and `allowedSelectors` are CROSS-PRODUCT, not paired (Phase 8.5, 8.5-LOW-9 — accepted design choice).** A selector is allowed on ANY allowlisted target: the check is `target ∈ allowedTargets AND selector ∈ allowedSelectors`, with no per-(target, selector) pairing. A sponsor must therefore only allowlist a selector that is safe on EVERY allowlisted target — never allowlist a target whose ABI includes a selector that is also allowlisted for a different, sensitive target. An empty allowlist means "no targets allowed" (deny-by-default), never "all targets allowed". A policy that intends to allow any target must state that explicitly — and the design discourages it.
- **Budgets are sponsor-funded, not sponsor-promised.** `sponsorBudget` is an accounting cap enforced by the registry; it must be ≤ the PHRS actually deposited in the paymaster for that policy, or the paymaster can run dry mid-policy and UserOps will fail at the EntryPoint for insufficient paymaster funds. The deploy/ops runbook (Phase 3) must reconcile `sponsorBudget` against the paymaster's EntryPoint deposit. **(ASSUMED: the standard ERC-4337 deposit/stake model works on Pharos's EntryPoint; verify empirically in Phase 2.)**
- **Policies are admin-created and paymaster-allowlisted (Phase 8.5, 8.5-CRIT-2).** `createPolicy` is ADMIN-ONLY (`DEFAULT_ADMIN_ROLE`) — a sponsor can never self-create a policy, because `sponsorBudget` / `perUserCap` / `maxSpendPerTx` are self-declared accounting caps (0 = unlimited), not collateral, and the EntryPoint deposit is a single shared pool per paymaster, not per-policy. A policy spends the deposit ONLY while ALSO allowlisted on the paymaster (`setPolicyAllowed`, default DENY, owner-only). The defender's `globalSpendCap` / `spendRateThreshold` / `spendRateWindow` are the backstop and are REQUIRED deployment configuration (runbook §3 step 2): they default to 0 = disabled in the contracts, and no constructor default is set — the values must derive from the deployment's own funding (cap = funded deposit; window = 3600 s; threshold = cap / window), which the contracts cannot know.
- **Policy updates:** see §3.1 — tightening is immediate, loosening requires re-activation.

### 3.5 SelfDefendingController — rate limiting, quota, replay, caps, pause, circuit breaker

The SelfDefendingController is the system's defensive layer. It is consulted by the paymaster during validation and can halt sponsorship globally. It holds no funds and no policy logic of its own; it enforces limits and trip conditions.

```
interface ISelfDefendingController {
    // --- Rate limiting ---
    function checkRateLimit(bytes32 policyId, address user)
        external view returns (bool allowed);
    function recordAttempt(bytes32 policyId, address user) external;
        // Records a validation attempt (pass or fail) for rate-limit
        // accounting. Called by the paymaster.

    // --- Quota enforcement (defence in depth) ---
    function checkQuota(bytes32 policyId, address user, uint256 worstCaseCost)
        external view returns (bool allowed);
        // Second, independent check of the registry's quota numbers.
        // If registry and controller disagree, deny.

    // --- Replay protection ---
    function isReplayed(bytes32 paymasterDataHash) external view returns (bool);
    function markUsed(bytes32 paymasterDataHash) external;
        // Marks a paymasterData blob (or its signature) as consumed.
        // A second validation attempt with the same blob is rejected.

    // --- Global caps ---
    function checkGlobalCaps(uint256 worstCaseCost)
        external view returns (bool allowed);
        // System-wide spend cap across ALL policies and sponsors.

    // --- Emergency pause / circuit breaker ---
    function pauseAll() external;          // admin / guardian
    function unpauseAll() external;        // admin only, after review
    function tripCircuitBreaker(string calldata reason) external;
        // Trips on: spend-rate anomaly, repeated validation failures,
        // paymaster balance below threshold, or manual trigger.
    function isPaused() external view returns (bool);
    function isCircuitBreakerTripped() external view returns (bool);

    // --- Monitoring hooks ---
    function getSpendRate(uint256 windowSeconds)
        external view returns (uint256 spentPerSecond);
    function getFailureRate(bytes32 policyId, uint256 windowSeconds)
        external view returns (uint256 failuresPerSecond);
}
```

Design rules:

- **Rate limiting is per user per policy, with a global backstop.** A single user hammering one policy is throttled; a distributed hammering across many users is caught by the global spend-rate check and the circuit breaker.
- **Failed validations count toward rate limits.** An attacker who submits many UserOps that fail validation still consumes bundler/EntryPoint attention and still triggers `validatePaymasterUserOp` execution. `recordAttempt` is called on every validation, pass or fail, so a validation-failure flood is itself rate-limited.
- **Circuit breaker trip conditions (design, to be tuned in Phase 2 testing):**
  - Spend rate across all policies exceeds a configured threshold (e.g. X PHRS per minute) for a sustained window.
  - Validation-failure rate for a single policy exceeds a threshold (possible attack or misconfiguration).
  - Paymaster EntryPoint balance falls below a configured floor (protects against the paymaster being drained and then failing UserOps in a way that looks like an attack).
  - Manual trip by an admin/guardian at any time.
- **Circuit breaker is latching and manual-reset.** Once tripped, it stays tripped until an admin explicitly reviews and resets it. It does not auto-reset on a timer — an auto-reset would let an attacker wait out the breaker and resume. `unpauseAll` / reset is an admin-only operation and should be a distinct role from the policy sponsor where possible.
- **The controller is a defence-in-depth layer, not the primary enforcer.** The paymaster and registry are the primary enforcers of quota, budgets, and gas bounds. The controller's job is to catch what they miss (rate anomalies, cross-policy abuse, systemic drain) and to provide a single kill-switch. If the controller is unavailable or its view is stale, the paymaster must fail closed (deny) rather than fail open.
- **Replay protection scope.** ERC-4337 nonces already prevent replay of the same UserOp through the same account. The controller's replay protection covers the **paymasterData** layer: a signed authorization blob (if the design uses off-chain sponsor signatures in `paymasterData`) must not be usable twice, and must not be usable for a different user, policy, or gas bound than it was issued for. If the design does not use signed `paymasterData`, this component is a no-op and the nonce is the sole replay defence — that decision must be recorded explicitly in Phase 3, not left implicit.

---

## 4. Accounting invariants I–X (+ paymaster gas bound)

These invariants must hold at every point in the system's execution. Each is stated, then the mechanism that enforces it and the residual risk are given.

### I. A user cannot exceed their available quota
- **Statement:** For any user U and policy P, cumulative spend by U under P ≤ U's available quota (per-user cap, minus spend, plus accrued stream quota where applicable).
- **Enforcement:** Paymaster validation checks `getRemainingQuota` against the worst-case cost (limit-based) before execution; `postOp` deducts the settled cost — actual charged cost PLUS the postOp gas reserve pinned at validation (Phase 7, Finding 1: the EntryPoint's `actualGasCost` is measured before `postOp` runs, so postOp gas would otherwise never be recorded) — via `recordSpend`. Stream quota is enforced by `GasStreamController.spendFromStream` reverting on over-spend.
- **Residual risk:** the validation-vs-inclusion race (§2.5). Two concurrently validated UserOps can both pass the quota check; the second to be included may push cumulative spend above quota by up to one transaction's `maxSpendPerTx` — that "one `maxSpendPerTx`" is the PAIRWISE bound only. In general, N ops validated against the same snapshot can overshoot by up to (N−1) × `maxSpendPerTx` (Phase 8.2, RISK-4; proven by design test T11: 3 ops overshoot by a full settled op). Only pre-validation reservation (Feature 2 / R8, the default SDK path) closes the race exactly: a third op's reservation is refused outright and the op is rejected at validation. Mitigation: set per-user caps with this overshoot in mind, keep `maxSpendPerTx` small relative to `perUserCap`, and require pre-reservation for ops that must not race. This is a known, accepted race — it is bounded, not eliminated.

### II. Global sponsor spending cannot exceed the budget
- **Statement:** For any policy P, cumulative spend under P ≤ `sponsorBudget`.
- **Enforcement:** Paymaster validation checks `getRemainingBudget` against worst-case cost; `postOp` deducts via `recordSpend`. The budget is also reconciled against the paymaster's actual EntryPoint deposit (see §3.4).
- **Residual risk:** same validation-vs-inclusion race as Invariant I: bounded by one `maxSpendPerTx` PAIRWISE, and by (N−1) × `maxSpendPerTx` for N ops validated against the same snapshot (Phase 8.2, RISK-4; design test T11). Only pre-validation reservation closes it exactly. Additionally, if the paymaster's EntryPoint deposit is lower than `sponsorBudget`, the EntryPoint itself will reject UserOps for insufficient funds — which is a fail-safe, not a failure.

### III. Per-transaction gas limits cannot be bypassed
- **Statement:** No sponsored UserOp executes with `callGasLimit + verificationGasLimit + preVerificationGas > policy.maxGasPerTx`, and no component exceeds its per-component cap.
- **Enforcement:** Paymaster `validatePaymasterUserOp` step 7 (§2.2), enforced on the UserOp's declared limits before any execution. The check is in the paymaster, not the SDK, not the bundler.
- **Residual risk:** none by design, provided the paymaster is the only paymaster bound to the policy and the EntryPoint is the canonical one. If a second, unvetted paymaster is ever bound to the same policy, this invariant is void for that paymaster — paymaster binding must be admin-controlled and audited.

### IV. Streaming quota cannot accrue beyond the cap
- **Statement:** For any stream, `available ≤ cap` at all times, and `accrued ≤ cap`.
- **Enforcement:** `GasStreamController.accruedQuota` returns `min(cap, accruedCheckpoint) - spent` (Phase 8.4: the checkpoint is `min(cap, rate × elapsed)` as of `checkpointAt`); `spendFromStream` reverts on over-spend; arithmetic is checked and rounds down. See §3.3.
- **Residual risk:** none by design, provided the cap is set at stream creation and cannot be raised without a new stream (raising a cap on a live stream is a loosening update — see §3.1 — and requires re-activation semantics).

### V. Transferred entitlements cannot be spent by previous owners
- **Statement:** If user A transfers their GasPassNFT entitlement to user B, A can no longer sponsor transactions under the policy that required that entitlement, from the moment of transfer.
- **Enforcement:** The paymaster's validation re-checks the registry's `checkEntitlement`, which reads the **current** NFT balance at validation time. A's balance is zero after transfer, so A's UserOps are rejected at step 5 (§2.2). B can only spend if B is also authorized under the policy — token possession alone is insufficient.
- **Residual risk:** the validation-vs-inclusion window is CLOSED for state changes, not merely bounded — corrected Phase 8.3 (design test T4, `tests/integration/EntryPointInclusion.t.sol`): the EntryPoint executes `validatePaymasterUserOp` inside `handleOps` at inclusion, so a transfer landing between the bundler's off-chain simulation and inclusion is re-checked on-chain and the op fails inclusion with no charge to the sponsor. What remains is the concurrent-op race (Invariants I/II): N ops validated against the same snapshot can overshoot by up to (N−1) × `maxSpendPerTx`, closed exactly only by pre-reservation. The `validUntil` window still bounds mempool staleness (a stale op occupies a bundle slot and fails re-validation at inclusion, at the account's expense).

### VI. Replayed authorization cannot create duplicate spending
- **Statement:** A single authorization (UserOp nonce, or signed `paymasterData` blob) cannot be executed twice to produce two spends.
- **Enforcement:** ERC-4337 account nonces prevent replay of the same UserOp. The `SelfDefendingController` marks `paymasterData` blobs as used and rejects reuse. `paymasterData` binds policy ID, sender, gas bound, and expiry, so a blob cannot be transplanted to another user or policy.
- **Residual risk:** if the design uses no signed `paymasterData` (paymaster trusts only the registry), the controller's replay marking is a no-op and the nonce is the sole defence. That is acceptable **only if** the registry state (authorization, quota, policy) is re-checked at every validation — which it is. The residual risk is then limited to the nonce mechanism itself, which is EntryPoint-enforced and standard.

### VII. Paused policies cannot sponsor
- **Statement:** If a policy is paused (or revoked, or expired), no UserOp under that policy passes validation.
- **Enforcement:** Paymaster validation step 3 (§2.2) checks `isPolicyActiveStored` (stored ACTIVE status — paused/revoked reject immediately); expiry is enforced by the `validUntil` clamp (AA32 at inclusion, Phase 8.3 R3). The global pause / circuit breaker (§3.6) additionally blocks all policies.
- **Residual risk:** the validation-vs-inclusion window is CLOSED for state changes, not merely bounded — corrected Phase 8.3 (design test T4): the EntryPoint executes `validatePaymasterUserOp` inside `handleOps` at inclusion, so a pause/revocation landing between the bundler's off-chain simulation and inclusion is re-checked on-chain and the op fails inclusion with no charge. What remains is the concurrent-op race (Invariants I/II, N-op bound) and the `validUntil` mempool-staleness bound. Do not claim zero-window enforcement for ops already *inside* a bundle's validation→execution sequence — but no state change can interleave there (one transaction, sequential).

### VIII. Failed transactions follow protocol settlement semantics
- **Statement:** If a sponsored UserOp reverts during execution, settlement follows ERC-4337 / EntryPoint semantics: the sponsor is still charged for the gas consumed (including verification gas), the user's quota is still debited for the amount actually charged, and the state changes of the reverted call are rolled back while the gas charge stands.
- **Enforcement:** `postOp` with `mode == opReverted` records the actual charged cost as spend (see §2.5). No refund path exists for a reverted sponsored transaction, and no code path may "undo" a recorded spend.
- **Pharos note:** because Pharos charges by `gas_limit`, the cost of a reverted UserOp can be as high as the full declared limit — the same exposure as a successful one. This is why the gas bound (§2.3) and the griefing analysis (§5.3) matter: a revert is not a cheap failure on Pharos.
- **Residual risk:** none by design — this invariant describes the protocol's own semantics, which the system records rather than overrides.

### IX. (Additional, Pharos-specific) Paymaster gas bound
- **Statement:** The sponsor's maximum exposure from any single UserOp is `policy.maxGasPerTx × maxFeePerGas`, and this bound is enforced at validation on the UserOp's declared limits.
- **Enforcement:** §2.2 step 7 and §2.3. This is listed separately because it is the invariant that exists **only** because of Pharos's charge-by-limit semantics; on a standard EVM chain the equivalent bound would be on gas *used*.
- **Residual risk:** gas-price volatility. `maxFeePerGas` is chosen by the UserOp sender/bundler; if the network gas price spikes, a UserOp within the gas bound can still exceed `maxSpendPerTx`. That is why `maxSpendPerTx` is enforced as an independent check on worst-case cost (`totalGasLimit × maxFeePerGas`), not just on gas units.

### X. Reservation accounting is exact (Feature 2)
- **Statement:** For any (policy, user), the reservation aggregate equals the sum of the reserved amounts of that user's Pending/Reserved reservations; across a reservation's lifecycle, availability moves by exactly `−settled` net (validation commits `reserved`, settlement frees `reserved − settled` and charges `settled`); a `userOpHash` holds a reservation at most once, ever.
- **Enforcement:** `SponsorshipReservation` updates the aggregate only on reserve (+amount) and on settle/release/markFailed/releaseExpired (−reservedAmount, in full); `settle()` records `settled + released == reserved` (or `reserved + shortfall == settled`); `reserve()` reverts on any non-`None` status for the hash, including terminal ones. The paymaster subtracts the aggregate (minus the op's own reservation) from available quota at validation, and settles the reservation in `postOp` after the stream debit and registry record.
- **Residual risk:** the aggregate cannot enumerate expired entries, so an expired-but-unswept reservation still counts until the permissionless sweep runs (availability understated, never overstated). Ops that skip pre-reservation are outside this invariant entirely — they race under Invariant I. A reservation settle failure in `postOp` is best-effort (loud event, settlement proceeds), so the reservation record can lag the ledgers after a markFailed-vs-settlement race; the money accounting is never affected.

---

## 5. Threat model

### 5.1 Attack Arena scenarios (from the brief)

| # | Scenario | Attack | Defence (by design section) | Residual risk |
|---|---|---|---|---|
| 1 | **Quota exhaustion** | Attacker drains their own quota, then keeps submitting UserOps hoping one slips through. | Validation checks remaining quota against worst-case (limit-based) cost (§2.2 step 8); `postOp` deducts actual cost; rate limiting counts failed attempts (§3.6). | Validation-vs-inclusion race: overshoot bounded by one `maxSpendPerTx` PAIRWISE — (N−1) × `maxSpendPerTx` for N ops (§4, Invariant I). |
| 2 | **Rapid tx spam** | Attacker submits many UserOps in quick succession to drain the sponsor budget or congest the bundler. | Per-user time-window limits (`maxTxPerWindow`, `dailyTxLimit`), per-user daily spend limit, rate limiting on validation attempts, global spend-rate circuit breaker (§3.6). | A distributed attack (many users, each within their own limit) is caught only by the global spend-rate breaker and the sponsor budget cap. Set the global breaker threshold below the sponsor budget. |
| 3 | **Oversized gas request** | Attacker sets a huge `callGasLimit` so the sponsor is charged the full limit (Pharos charge-by-limit). | **The primary defence in this design.** Hard per-policy bound on the sum of all three gas components + per-component caps, enforced in `validatePaymasterUserOp` on declared limits (§2.2 step 7, §2.3, Invariant III/IX). | None by design, if the paymaster is the sole paymaster for the policy. Gas-price spikes are handled by the independent `maxSpendPerTx` check. |
| 4 | **Unauthorized wallet** | An address with no authorization (or a revoked authorization) submits a sponsored UserOp. | Registry authorization check at validation (§2.2 step 4); entitlement re-check (§2.2 step 5). Authorization is re-checked per UserOp, not cached. | No slip-through window (corrected Phase 8.3, T4): inclusion-time validation re-checks authorization fresh, so a revocation between simulation and inclusion fails inclusion with no charge. Remaining exposure is the concurrent-op race only. |
| 5 | **Replay** | Attacker replays a previously valid UserOp or a signed `paymasterData` blob to get a second sponsored execution. | ERC-4337 account nonces (EntryPoint-enforced); `paymasterData` binds policy/sender/gas/expiry; controller marks blobs used (§3.6, Invariant VI). | If no signed `paymasterData` is used, defence rests on nonces + per-validation registry re-checks — acceptable, but must be recorded as an explicit design decision in Phase 3. |
| 6 | **Expired entitlement** | User whose policy or authorization has expired submits a UserOp. | Expiry is enforced by the `validUntil` clamp, not by a `block.timestamp` comparison in validation (§2.2 steps 3–5, Phase 8.3 R1–R3); the EntryPoint rejects inclusion past the clamp with AA32. | No slip-through window (corrected Phase 8.3, T4): an op validated before expiry and included after it is rejected at inclusion (AA32), sponsor not charged. The `validUntil` window bounds mempool staleness only. |
| 7 | **Double-spend after transfer** | User A transfers their GasPassNFT to B, then A tries to spend the entitlement they no longer hold. | Registry re-checks **current** NFT balance at validation (§2.2 step 5, Invariant V). Token possession is necessary, never sufficient; B also needs authorization. | No slip-through window (corrected Phase 8.3, T4): inclusion-time validation re-checks the balance fresh, so a transfer between simulation and inclusion fails inclusion with no charge. Remaining exposure is the concurrent-op race only. |
| 8 | **Sponsor budget exhaustion** | Attacker (or a bug) spends the sponsor's entire global budget, leaving nothing for legitimate users. | Global budget check at validation (§2.2 step 9); `postOp` deduction; paymaster EntryPoint deposit as a physical backstop; global spend-rate circuit breaker (§3.6). | Validation-vs-inclusion race: overshoot bounded by one `maxSpendPerTx` PAIRWISE — (N−1) × `maxSpendPerTx` for N ops. Also: if the budget is set higher than the actual EntryPoint deposit, the deposit is the real cap and UserOps fail with an EntryPoint error rather than a clean policy rejection — reconcile budget vs deposit in ops (see §3.4). |
| 9 | **Streaming quota boundary** | Attacker tries to spend more than accrued, or to exploit rounding/overflow at the cap boundary. | Hard cap enforced identically in view and spend paths; checked arithmetic; rounding down on accrual; spend reverts on over-spend (§3.3, Invariant IV). | None by design. The boundary must be covered by explicit tests in Phase 2/3 (accrue to exactly cap, spend exactly cap, spend cap+1). |
| 10 | **Circuit-breaker bypass** | Attacker tries to sponsor transactions while the circuit breaker is tripped or the system is paused. | Global pause / breaker check is step 1 of validation, before any other check (§2.2); the breaker is latching and manual-reset (§3.6); the paymaster fails closed if the controller is unreachable. | If the paymaster contract itself is compromised or replaced, the breaker is bypassed — mitigated by admin-controlled paymaster binding and by the EntryPoint deposit as a physical cap. |
| 11 | **Self-created policy drains the shared deposit (8.5-CRIT-2, FIXED Phase 8.5)** | Attacker creates a policy naming themself sponsor, bound to the live paymaster, all caps 0/unlimited, authorizes themself, activates, and submits sponsored UserOps in a loop until the paymaster's shared EntryPoint deposit is empty. Pre-fix the registry allowed `msg.sender == policy.sponsor` to create, and the paymaster accepted ANY active policy bound to it — the caps were self-declared accounting, not collateral, and the deposit is per-paymaster, not per-policy. | Defence in depth, BOTH gates: (1) `createPolicy` is ADMIN-ONLY (`DEFAULT_ADMIN_ROLE`) — a non-admin cannot create any policy; (2) paymaster-side policy allowlist (`setPolicyAllowed`, default DENY) — a policy spends the deposit ONLY while explicitly allowlisted by the paymaster owner, even if ACTIVE in the registry. Backstop: the defender's `globalSpendCap` (cumulative, reads the registry's authoritative total) and `spendRateThreshold` + `spendRateWindow` (permissionless `evaluateAndTrip()` latches the breaker) — REQUIRED deployment configuration (runbook §3 step 2; `scripts/ConfigureGasPass.s.sol`). | A compromised admin can still create + allowlist a malicious policy — that is the trusted-admin assumption, not an attacker path. Per-policy escrow/funding before activation is NOT implemented: the EntryPoint deposit is per-paymaster, so per-policy collateral would be a new funding model (see `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` for the design options) — the allowlist + admin gate + defender caps are the implemented defence. Validation-vs-inclusion race (one `maxSpendPerTx` pairwise) still applies to an allowlisted policy. |

### 5.2 EntryPoint trust assumptions

The design trusts the canonical EntryPoint v0.7.0 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (verified, Canonical Contracts page) to:

- Call `validatePaymasterUserOp` before execution and enforce its result.
- Enforce account nonces (replay protection at the UserOp layer).
- Charge the paymaster the declared gas cost and settle via `postOp`.
- Be the **only** caller the paymaster accepts for validation (`msg.sender` check).

**What is NOT assumed:**
- The EntryPoint's behaviour on Pharos is identical to Ethereum mainnet in every edge case. **(ASSUMED, to be verified empirically in Phase 2: deploy a minimal account + paymaster on Atlantic and exercise validate/execute/postOp, including a reverting UserOp.)**
- That a second EntryPoint (or a future EntryPoint version) exists or will be used. If Pharos deploys another EntryPoint, the paymaster must be explicitly re-bound and re-audited for it; it is not automatic.
- That the EntryPoint re-runs paymaster validation at inclusion. It DOES (corrected Phase 8.3 — the earlier claim in this bullet was wrong): the EntryPoint executes `validatePaymasterUserOp` inside `handleOps` at inclusion, re-checking policy/auth/entitlement/quota state fresh — proven against the canonical EntryPoint v0.7 bytecode by design test T4 (`tests/integration/EntryPointInclusion.t.sol`: an op validated before a policy/auth expiry is rejected at inclusion with `FailedOp(0, "AA32 paymaster expired or not due")`). The bundler's off-chain simulation is only a preview; inclusion-time validation is the enforcement point. The validation-vs-inclusion window therefore survives only as the concurrent-op race (N ops validated against the same snapshot, Invariants I/II) and as `validUntil` mempool staleness — not as a revocation/transfer/pause slip-through.

**If the EntryPoint address is wrong or the contract is not the expected v0.7.0:** the paymaster's `msg.sender` check fails closed (all validations revert), which is safe but halts the system. Phase 2 must verify the EntryPoint on-chain (`eth_getCode`, and a real UserOp flow) before any deployment depends on it. (Phase 1 Assumption A1.)

### 5.3 Paymaster griefing — validation passes, execution reverts

This is the highest-severity Pharos-specific threat in the design, and it deserves its own section.

**The attack:** an attacker (or a buggy legitimate user) submits a UserOp that passes all validation checks — valid policy, authorized user, quota available, gas within bounds, allowed target/selector — but whose `callData` **reverts during execution**. On a standard EVM chain the sponsor loses the gas actually consumed up to the revert, which is often small. **On Pharos the sponsor is charged by `gas_limit`**, so a reverting UserOp can cost the sponsor up to the full `maxGasPerTx × gas price` — the same as a successful transaction — while achieving nothing.

**Why validation cannot prevent it:** `validatePaymasterUserOp` can check *who* is calling, *what* target/selector is called, and *how much* gas is declared. It cannot know whether the call will succeed, because success depends on the target contract's runtime state (balances, approvals, on-chain conditions at inclusion time). A target that is allowlisted and normally succeeds can still revert for a specific input.

**Defences (layered, none sufficient alone):**
1. **The gas bound is the primary defence.** The worst case per griefing transaction is capped at `maxGasPerTx × maxFeePerGas` (§2.3). Keep `maxGasPerTx` tight per policy — the bound is the griefing budget.
2. **Per-user quota and rate limits bound the total griefing volume.** Each reverting UserOp still consumes the attacker's quota and counts toward their tx-count / daily limits (§2.2 steps 8, 10). An attacker griefing the sponsor is spending their own quota to do it.
3. **`postOp` records reverts and the controller reacts.** A high revert rate for a user or a policy feeds the failure-rate metric (§3.6); sustained reverts trip the circuit breaker or trigger a per-user throttle. This is reactive, not preventive — the first few griefing transactions will succeed in costing the sponsor gas.
4. **Allowlist discipline.** Only allow targets and selectors whose revert behaviour is understood and whose inputs are constrained. Do not allowlist a target that can be made to revert cheaply for the attacker and expensively for the sponsor (e.g. a target whose revert path consumes the full `callGasLimit`).
5. **Simulation (off-chain, advisory only).** The SDK/bundler can simulate a UserOp before submission and warn if it reverts. This is **not** a security control — state can change between simulation and inclusion — but it catches honest mistakes before they cost the sponsor gas.

**Accepted residual risk:** a determined attacker with quota can burn sponsor funds at a rate bounded by `maxSpendPerTx` per transaction and by their per-user caps. The sponsor's total exposure to griefing is bounded by the policy's `sponsorBudget` and the global circuit breaker. This must be stated to the sponsor in plain terms before they fund a policy: **on Pharos, a reverting sponsored transaction costs the sponsor up to the full gas limit, not the gas used.**

### 5.4 RPC rate-limit abuse — 500 requests / 5 min

**Verified (Phase 1, §1):** the public Atlantic RPC allows 500 requests per 5 minutes per (presumably) IP.

**Threat:** an attacker (or a poorly written SDK/dashboard) that hammers the public RPC can exhaust the project's own rate-limit budget, causing legitimate reads (policy checks, quota reads, bundler submissions) to fail. The RPC limit is a shared, IP-scoped resource — the project does not control it.

**Defences:**
- **Cache policy and quota reads.** The SDK and dashboard must not call `eth_call` per UserOp or poll the registry on a tight loop. Cache `getPolicy`, `getRemainingQuota`, and `getRemainingBudget` with a short TTL and invalidate on known state changes. (Phase 1, §8.5.)
- **Do not put RPC calls on the paymaster's hot path from off-chain.** The paymaster's validation reads the registry **on-chain** (via the EntryPoint's execution context), not via RPC — the RPC limit does not affect on-chain validation. The exposure is to the project's off-chain tooling (SDK, dashboard, bundler), not to the contracts.
- **Use a dedicated RPC endpoint for production traffic where possible.** The docs list additional providers (ZAN, Nirvana, Alchemy) on the RPC page — **endpoint URLs were not on the overview page (Phase 1, §1), so this is a Phase 2 task: obtain and verify a non-public endpoint rather than relying on the rate-limited public one.**
- **Backoff and retry with jitter** on 429 / rate-limit responses; never retry in a tight loop.

### 5.5 The 64-pending-transaction cap

**Verified (Phase 1, §1):** max 64 pending transactions per address on Atlantic.

**Threat / operational impact:**
- A bundler submitting many UserOps from a single bundler address can hit the 64-pending cap, after which further submissions are rejected until earlier ones confirm. This is a **liveness** risk for the sponsorship pipeline, not a funds risk: sponsored UserOps queue up and may miss their validity window.
- An attacker who can cause many pending transactions from the paymaster's or bundler's address (e.g. by triggering many sponsored UserOps) could fill the cap and deny service to legitimate users.

**Defences:**
- The bundler/ops setup must use **multiple sender addresses** or a bundler that manages its own nonce/pending queue, so no single address approaches 64 pending.
- The SDK should surface "bundler congested / pending cap" as a distinct, retryable error rather than a generic failure.
- The paymaster's `validationData` validity window (§2.4) must be long enough to survive normal bundler queueing but short enough to bound the validation-vs-inclusion window (§4, Invariants V–VII). This is a tension to tune empirically in Phase 2: too short and legitimate UserOps expire in the queue; too long and the revocation/transfer window widens.
- **(UNVERIFIED: whether the 64 cap applies per sender address to UserOp bundle transactions, or to all transactions from that address — the docs page states "Max pending TXs per address" without further detail. Phase 2 must confirm the exact semantics with a live test.)**

### 5.6 Additional threats (not in the Attack Arena, but in scope)

- **Compromised sponsor/admin keys.** The sponsor and admin roles can pause, revoke, authorize, and (via re-activation) loosen policies. A compromised sponsor key can authorize an attacker and raise caps. Mitigation: separate the admin (pause/revoke/emergency) role from the sponsor (policy/budget) role; use a multisig or timelock for loosening updates where the deployment supports it. **(Design decision for Phase 3: key management is out of scope for this doc, but the role separation must be implemented in the contracts.)**
- **Malicious or buggy allowlisted target.** An allowlisted target contract that is later upgraded (if upgradeable) or that contains a vulnerability can be called with sponsor-paid gas. Mitigation: allowlist only non-upgradeable or audited targets; re-audit the allowlist when a target upgrades; keep `allowedSelectors` minimal.
- **Front-running / MEV on sponsored UserOps.** A UserOp visible in the mempool/bundler can be front-run if its `callData` is profitable to copy. The paymaster cannot prevent this; the target contract's own protections (commit-reveal, slippage limits, deadlines) are the defence. The design notes it but does not solve it.
- **Gas-price manipulation.** If the network gas price spikes, `maxFeePerGas` on a UserOp can make a within-gas-bound transaction exceed `maxSpendPerTx`. The paymaster checks worst-case cost at validation using the UserOp's declared `maxFeePerGas`, so a spike is caught at validation — but only for the gas price declared in the UserOp, which the sender chooses. A sender who declares a low `maxFeePerGas` and gets included at a higher effective price is bounded by the EntryPoint's own fee logic; **(ASSUMED: standard ERC-4337 fee handling applies on Pharos's EntryPoint; verify in Phase 2.)**
- **Registry/paymaster upgrade risk.** If either contract is upgradeable (proxy), the upgrade path is itself a critical attack surface. Design recommendation: deploy non-upgradeable contracts for Phase 2/3 unless a specific upgrade need is demonstrated; if a proxy is used, the proxy admin must be a multisig with a timelock, and upgrades must be announced. **(Open design question — see §7.)**

---

## 6. Verified vs assumed — and what Phase 2 must still prove

### 6.1 Verified (from Phase 1 / official sources)

| # | Fact | Source |
|---|---|---|
| V1 | Atlantic Testnet: chain ID 688689, RPC `https://atlantic.dplabs-internal.com`, explorer `https://atlantic.pharosscan.xyz/`, PHRS 18 decimals | Official Atlantic Testnet page; x402 docs (PHRS) |
| V2 | EntryPoint v0.7.0 live at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`; SenderCreator v0.7.0 at `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` | Official Canonical Contracts page |
| V3 | Fee charged by `gas_limit` at inclusion, not gas used; refund does not reduce the charge | Official gas-model page |
| V4 | Public RPC: 500 req / 5 min; max 64 pending txs per address | Official Atlantic Testnet page |
| V5 | EIP-1559 supported; fully EVM-equivalent L1; standard JSON-RPC | Official gas-model / JSON-RPC pages |
| V6 | "willPay" does not exist in any official Pharos source | Phase 1 evidence-of-absence search |
| V7 | Native "Gas Substitution" is a roadmap item (testnet Proof 1) with no published interface | `pharos.xyz/agent-native` |
| V8 | No official "Gasless Sponsorship competition" verified; only official competition found (Agent Arena) is closed with no gas task | Phase 1, §5 |
| V9 | ERC-1155 is not explicitly stated in official docs | Phase 1, §6 |
| V10 | No official Pharos paymaster exists; a project-deployed paymaster is the only verified path | Phase 1, §6 |

### 6.2 Assumed (the design depends on these; each must be proven or the design changes)

| # | Assumption | If wrong, then… |
|---|---|---|
| A1 | The canonical EntryPoint v0.7.0 address is correct for Atlantic (Phase 1 Assumption A1). | Paymaster's `msg.sender` check fails closed; system halts. Re-verify on-chain (`eth_getCode`) before deployment. |
| A2 | OpenZeppelin ERC-1155 / ERC-4337 account contracts compile and deploy on Pharos's EVM (Phase 1 Assumption A2). | GasPassNFT falls back to ERC-721 or registry-only entitlement; account contracts may need adaptation. |
| A3 | No Pharos allowlisting or sponsor-approval process is required to deploy and fund a paymaster (Phase 1 Assumption A3). | Deployment or funding may be blocked; the project would need to follow a Pharos process that is currently undocumented. |
| A4 | PHRS is the gas token on Atlantic (Phase 1 Assumption A4). | Paymaster funding uses the wrong token; verify by a live balance/transfer test. |
| A5 | `block.timestamp` behaves as on standard EVM chains (used for policy/stream expiry). | Expiry logic may misbehave; verify empirically. |
| A6 | Standard ERC-4337 v0.7.0 fee/settlement semantics apply on Pharos's EntryPoint (deposit, stake, `postOp` modes, `validationData` packing). | Paymaster accounting and `postOp` logic may need adjustment to Pharos's actual EntryPoint behaviour. |
| A7 | The 64-pending-tx cap applies per sender address to all transactions from that address (docs wording is ambiguous). | Bundler queueing design may need revision (more sender addresses, or different submission strategy). |
| A8 | The brief's competition framing (tracks, Account A/B, SUBMISSION_PROOF.md, quota proofs, deadlines) is supplied direction, not verified fact (Phase 1 Assumption A5). | The build proceeds as standalone infrastructure; competition compliance cannot be claimed until the user supplies the official source. |
| A9 | Chain ID is 688689 (the Atlantic page) and not 688688 (used in the NFT guide's verify commands — Phase 1 discrepancy). | Deployments/transactions signed for the wrong chain ID fail or, worse, replay. Verify with live `eth_chainId` before any deployment. |

### 6.3 What Phase 2 empirical verification must still prove (for the other sergeant)

This design is **not** buildable as-is until the following are proven on Atlantic Testnet. This list is the handoff to the Phase 2 verification sergeant — it is not a claim that any of it is done.

1. **EntryPoint liveness and behaviour.** `eth_getCode` on `0x0000000071727De22E5E9d8BAf0edAc6f37da032`; deploy a minimal ERC-4337 account via SenderCreator; submit a UserOp through the EntryPoint with a trivial paymaster; confirm validate → execute → `postOp` runs, and confirm the charged amount equals the limit-based charge (not gas used). Include a **reverting** UserOp and measure the sponsor's actual charge — this is the empirical proof of the griefing analysis in §5.3.
2. **ERC-1155 on Atlantic.** Deploy a minimal OpenZeppelin ERC-1155; mint, transfer, and burn; confirm all three work and that balances read correctly. If it fails, the GasPassNFT fallback (ERC-721 or registry-only) is triggered and §3.2 is revised.
3. **Charge-by-limit measurement.** Execute the same call with two different `gas_limit` values and confirm the charged fee differs by the limit difference (not by actual consumption). This is the empirical anchor for §0, §2.3, and Invariant IX.
4. **Chain ID.** Live `eth_chainId` call; resolve the 688688 vs 688689 discrepancy before any deployment or signature.
5. **Gas-price and fee behaviour.** Confirm EIP-1559 base fee + priority fee behave as documented, and confirm how `maxFeePerGas` on a UserOp maps to the sponsor's actual charge.
6. **Rate limits and pending cap.** Confirm the 500 req / 5 min limit in practice (and what counts toward it), and confirm the exact semantics of the 64-pending-tx cap — per address, per sender, and whether bundle transactions count.
7. **Faucet.** Confirm the testnet faucet is live, the amount per claim, and the cooldown — the project needs PHRS to fund the paymaster for testing. (Phase 1: portal returned no extractable text; claim amount/cooldown unverified.)
8. **Bundler availability.** Confirm whether a public ERC-4337 bundler exists for Atlantic, or whether the project must run its own bundler. **(UNVERIFIED: no bundler was identified in Phase 1. If none exists, the project must run one — a significant scope item.)**
9. **Paymaster deposit/stake mechanics.** Confirm `deposit()` and stake behaviour on the EntryPoint, and that a project-deployed paymaster can be funded with PHRS and charged normally.
10. **Timestamp and block behaviour.** Confirm `block.timestamp` advances normally and that expiry logic based on it is sound; note the average block time for validity-window tuning.

### 6.4 What this design explicitly does NOT cover

- **Competition compliance.** No claim is made that this design satisfies any competition's requirements, because no official "Gasless Sponsorship competition" was verified (V8). If the user supplies the official competition source, the design must be re-checked against it.
- **The native Gas Substitution interface.** It has no published interface; no adapter is designed for it beyond the reserved slot in §1.3.
- **Off-chain components in detail.** The SDK, dashboard, and bundler are referenced only where they interact with the contracts (caching, simulation, error surfacing). Their own architecture is a separate design task.
- **Key management and deployment ops.** Role separation is specified (§5.6); the actual key custody, multisig setup, and deployment runbook are Phase 3 work.
- **Formal verification / audit.** The invariants in §4 are stated as design invariants with enforcement mechanisms, not as formally verified properties. A security audit is recommended before mainnet (or before any real funds beyond testnet PHRS).

---

## 7. Open design questions (for the parent / user)

1. **Upgradeability.** Should the registry, paymaster, and NFT be deployed as non-upgradeable contracts, or behind proxies? Recommendation in this doc: non-upgradeable for Phase 2/3 unless a concrete upgrade need is shown (§5.6). A proxy admin / timelock decision is needed before deployment.
2. **Signed `paymasterData` or registry-only?** The design supports both. Signed `paymasterData` (off-chain sponsor signature per UserOp) adds a replay-protection layer and lets the sponsor approve specific transactions, but adds SDK complexity and a signature-management burden. Registry-only is simpler and relies on per-validation re-checks + nonces. Which is intended? This affects §2.2 step 11 and §3.6 replay marking.
3. **Stream granularity.** Is the GasStreamController's accrual rate per-second the right granularity, or should it be per-block / per-day? Per-second is simplest and matches `block.timestamp` expiry; per-day is coarser but cheaper to reason about. The cap and rounding rules (§3.3) are the same either way.
4. **Validity-window length.** `validationData.validUntil` trades off bundler queueing time (needs to be long enough) against the revocation/transfer window (needs to be short). Phase 2 must measure real bundler inclusion latency on Atlantic before this is set. A starting point for discussion: 5–15 minutes.
5. **Circuit-breaker thresholds.** Spend-rate and failure-rate thresholds (§3.6) cannot be set from first principles; they need Phase 2 load-test data (normal spend rate, normal failure rate) before sensible numbers exist.
6. **Bundler.** No public bundler for Atlantic was identified in Phase 1. Does the project run its own bundler, or is there a bundler the user already knows about? This is a scope decision that affects the whole delivery plan.
7. **Who is the guardian?** Current state, stated plainly: nobody separate — one operator key administers the deployed units, no guardian is appointed on the live units (guardian = none), and multisig/timelock are undeployed with no signers. The contracts encode the role as pause/freeze-only (cannot unpause/unfreeze, loosen caps, or move deposits/budgets); appointing a distinct guardian, and later a multisig/timelock, is a future ops/governance runbook step (`docs/TOPOLOGY_AND_OWNER_RISK.md` §2), not the current state.
8. **ERC-1155 fallback trigger.** If Phase 2 proves ERC-1155 does not work on Atlantic, the fallback is ERC-721 or registry-only entitlement. Which fallback is preferred? The design is written so either works without changing the registry or paymaster, but the choice should be made before GasPassNFT is built.

---

## 8. Policy Optimizer (Phase 7 feature — off-chain, advisory only)

**Status:** implemented in the dashboard only (`app/src/policyOptimizer/engine.ts`,
screen `app/src/screens/PolicyOptimizer.tsx`, route `#/optimizer`). No contract
was added or changed for this feature, and none is needed: the optimizer
recommends, it never enforces. Gas overhead: none. No deployment, no bundler,
no Atlantic compatibility claim is made by this feature.

### 8.1 What it does

Analyzes the sponsor budget, usage and configured limits for one policy
(policy, budget, quota from the adapter seam) and recommends safer
per-transaction and daily quotas:

| Field | Recommendation rule (all ESTIMATE) |
|---|---|
| `maxSpendPerTx` | 2.00x the measured mean settled cost per tx over the observed days, ceiled to 0.01 PHRS |
| `dailySpendLimit` | 1.25x the busiest observed day's spend, ceiled to 0.01 PHRS |
| `dailyTxLimit` | 1.25x the busiest observed day's tx count, rounded up |
| `perUserCap` | 2.00x the queried user's cumulative measured spend, ceiled to 0.01 PHRS |
| `sponsorBudget` | Measured spend + 30-day run-rate projection, +10% headroom, ceiled to 0.01 PHRS — never below spent + reserved quota |
| `maxGasPerTx` | **Never changed.** No gas price is measured anywhere in the dashboard, so no spend-derived gas bound would be honest. The on-chain floors (validation 300,000 / postOp 650,000 gas, Finding 2) already reject under-declared UserOps at validation. |

Projections: mean daily spend x 30 days, mean daily tx x 30, and budget
runway (available budget ÷ mean daily spend). Spend-cap recommendations
(`maxSpendPerTx`, `dailySpendLimit`, `perUserCap`) are capped at the
finite sponsor budget — a cap above the total budget could never bind —
and the cap is stated in the recommendation's reason when it applies
(Phase 7.2). Risk indicators: budget
utilization (≥90% high, ≥70% medium), runway (<7 days high, <30 days
medium), rejection rate (≥10% medium), daily spend/tx ≥80% used (medium),
quota <10% of per-user cap (medium), cancelled stream / paused or revoked
policy / zero available budget (high), short utilization history <7 days
(info — 30-day projections from a short sample are provisional).
Thresholds are dashboard heuristics,
not on-chain rules.

### 8.2 Measured vs estimate — the labelling rule

- **MEASURED:** current policy values, budget totals, quota, and utilization
  aggregates over the observed days — all read through the adapter seam.
- **ESTIMATE:** every 30-day projection, the runway, and every recommended
  cap (each is a run-rate derivation, never a measurement). The screen
  labels each number and each risk with its basis.
- **Live mode:** the utilization series has no source (no indexer), so the
  live adapter returns it unavailable and the optimizer withholds all
  run-rate recommendations and projections with an explicit reason — never
  invented. Current-policy and budget risks that need only live reads are
  still computed. Live mode never shows demo rows as live data.
- **Demo mode:** all inputs are DEMO sample data; projections are estimates
  from that sample data, labelled DEMO on the screen.

### 8.3 Never automatically changes a policy

- The engine is pure (no I/O, no wallet, no contract call) and can only
  tighten: a recommendation is emitted only when it is below the current
  cap (or a cap where the current is unlimited/0). It never loosens a cap.
- The screen's **Apply** action does not write anything on-chain. It opens
  a confirmation dialog stating explicitly that applying only saves a
  **local draft** (localStorage) and that the on-chain policy is unchanged;
  the sponsor must take the draft to their wallet and submit the registry
  update separately (tightening takes effect immediately; loosening
  requires re-activation semantics, §3.1). **Reject** discards the
  recommendations and clears any saved draft. No write path or wallet
  connection was added.
- The optimizer does not touch the Phase 3.1 / R-1 / Finding 1 remediation:
  it reads the reserve-inclusive budget figures the dashboard already
  reports (`available = total − spent − reserved`) and never re-derives
  spend from raw logs, so the postOp reserve accounting is preserved.

### 8.4 Tests

`app/src/policyOptimizer/engine.test.ts` — 17 tests, dependency-free,
run with `npm run test:optimizer` (plain `node`, no framework): hand-
computed expectations on the demo fixture (total spend 145.2 PHRS, 607 tx,
runway 69 days, per-tx recommendation 0.48 PHRS, budget recommendation
603.51 PHRS), edge cases (null/empty series, zero activity, unlimited
caps, cancelled stream, paused policy, exhausted budget, 10³⁰-wei values),
and a seeded fuzz run (1,000 cases) asserting tighten-only, the
spent + reserved budget floor, determinism, and no-throw. The full
Foundry suite is unaffected (no contract change) and still passes.


## 9. Trust & Reputation Engine (Feature 3 — rule-based, no score)

`contracts/TrustRegistry.sol` is a sponsor-configurable trust-rules
module for target applications. It is a NEW contract; it does not
modify the paymaster, registry, or defender, so the Phase 3.1 / R-1 /
Finding 1 / Finding 2 remediations are untouched.

### 9.1 The one design driver: no single numeric reputation score

A numeric score is a black box: nobody can say why a target scored
61 instead of 62, which observation moved it, or whether the evidence
behind it was verified. GasPass trust decisions are therefore RULE
OUTCOMES, not scores. `explainTrust(policyId, target, worstCaseCost)`
returns a `TrustExplanation` that names everything the decision
depends on: the lists the target is on, which thresholds fired, the
observed counters, and the evidence status. The dashboard renders
exactly that — rules cited, triggers fired, evidence labelled
verified / incomplete / unverified — and nothing else is presented as
"trust".

### 9.2 Rules (per policy, sponsor-configured, admin-only)

| Rule | Threshold | Trigger semantics |
|---|---|---|
| Spend velocity | `maxSpendVelocityPerHour` (wei/hour) | Fires when `spendThisHour + worstCaseCost > cap`. The candidate op's own worst-case cost counts, so an op that would itself breach the cap is refused before sponsorship. |
| Repeated quota exhaustion | `maxQuotaExhaustionsPerDay` (count/day) | Fires when `quotaExhaustionsToday >= cap`. The cap is the number of tolerated events; reaching it trips the rule. |
| Failure burst | `maxFailuresPerHour` (count/hour) | Fires when `failuresThisHour >= cap`. Counts failed sponsored outcomes (a reverted op still cost gas — Invariant VIII — so failures also count toward velocity). |
| Unknown targets | `allowUnknownTargets` (bool, default false) | False = an unknown target (not allowlisted) fails closed. True is a deliberate, explicit loosening, visible in every explanation. |

A threshold of 0 DISABLES that trigger. Rules are stored per policy
(`setTrustRules`, admin-only); tightening takes effect immediately.

### 9.3 Allowlist / denylist — denylist always wins

Lists are per (policy, target), admin-only (`setAllowlisted`,
`setDenylisted`). Decision order in `explainTrust` (first match
wins): (1) denylisted → `Denied`; (2) not allowlisted AND
`!allowUnknownTargets` → `NotTrusted` (fail-closed unknown); (3) any
enabled threshold breached → `NotTrusted` with the fired trigger(s)
named; (4) otherwise → `Trusted`. A target on BOTH lists is `Denied`
— the denylist wins even over a clean history and passing thresholds.
`Denied` is distinct from `NotTrusted` so callers never conflate
"explicitly banned" with "not enough reason to trust".

### 9.4 Outcomes, violations, evidence

Outcomes and violations are recorded by `recordOutcome` /
`recordViolation`, callable only by an admin or a
`TRUST_RECORDER_ROLE` holder (intended: the paymaster, granted by an
admin). Unprivileged callers cannot fabricate a clean history to
launder a target, nor fabricate violations to frame one. Each record
carries an `EvidenceStatus` supplied by the recorder — `Unverified`
(no evidence supplied), `Incomplete` (partial, e.g. observed
off-chain but not confirmed on-chain), `Verified` (confirmed by an
on-chain record or direct read). `explainTrust` reports the status of
the most recently recorded evidence for the target, or `Unverified`
when nothing was ever recorded. A target with no verified evidence
can still be `Trusted` by explicit allowlist + passing thresholds —
the decision says its evidence is unverified instead of pretending
otherwise.

Counters are bucketed by wall-clock hour (`block.timestamp / 3600`)
and day (`block.timestamp / 1 days`), the same bucketing convention
as the defender's 1-minute buckets. A bucket boundary resets the
count; this is documented, not hidden — a burst split across two hour
boundaries is measured per bucket, so sponsors who need
cross-boundary detection must also watch the violation log (events)
off-chain.

### 9.5 What the trust module does NOT do (limits)

- **It does not enforce sponsorship by itself.** It is a module the
  paymaster / SDK / dashboard consult. The paymaster's allowlist
  (`policy.allowedTargets`, ARCHITECTURE.md §2.2 step 6) remains the
  only on-chain target gate. Wiring `evaluateTrust` into paymaster
  validation is a separate, explicitly-approved step: it would add a
  trust gate to validation, and its interaction with the
  validation-vs-inclusion window (a target denylisted between
  validation and inclusion, like a stream cancelled in R-1) must be
  specified before it is wired — the current design deliberately does
  not claim that behaviour.
- **Trust is only as good as its recorder.** If the recorder feeds
  false outcomes, the counters and evidence labels are false. The
  contract guarantees the DECISION follows the recorded facts; it
  cannot verify the facts themselves.
- **No cross-policy aggregation.** A target denied under one policy
  is unaffected under another unless configured there too.
- **No expiry of trust data.** Counters reset at bucket boundaries,
  but allowlist/denylist entries and the last-evidence label persist
  until an admin changes them; there is no automatic decay or
  rehabilitation. A denied target stays denied until an admin lifts it.

### 9.6 Tests

`tests/unit/TrustRegistry.t.sol` (44 tests: admin-only config,
denylist-beats-allowlist, fail-closed unknown, each threshold trigger
incl. boundary cases, evidence labelling, recorder access control,
counter monotonicity, bucket resets, 4 fuzz tests) and
`tests/invariants/TrustInvariants.t.sol` (5 invariants over a handler
driving 2 policies × 3 targets: denylisted always Denied, unknown
never Trusted unless explicitly allowed, Trusted implies no trigger
and listed, trigger implies not Trusted, Verified evidence always
traces to a verified record). Gas: see `docs/GAS_REPORT.md`
(Feature 3 section).

---

## Appendix A — Component map (summary)

| Component | Owns | Reads | Never does |
|---|---|---|---|
| `ISponsorshipAdapter` | The seam between decision and payment | Registry (via implementations) | Own policy; call "willPay" directly |
| `ERC4337PaymasterAdapter` (paymaster) | Gas payment, validation, `postOp` settlement | Registry, SelfDefendingController | Hold policy state; mint/burn NFTs |
| `GasPassRegistry` | Policies, authorization, quota/budget accounting | GasPassNFT balances, GasStreamController | Hold user funds |
| `GasPassNFT` (ERC-1155) | Entitlement token balances | — | Authorize sponsorship |
| `GasStreamController` | Time-based quota accrual, caps, pause/cancel | Registry (policy bounds) | Authorize sponsorship; hold funds |
| `SponsorshipPolicy` (struct) | The sponsor's complete spending statement | — | Execute anything (it is data) |
| `SelfDefendingController` | Rate limits, replay marking, global caps, pause/breaker | Registry, paymaster events | Hold funds; set policy |
| `TrustRegistry` (Feature 3) | Sponsor trust rules, allowlist/denylist, outcome & violation records, explainable decisions | Recorder (paymaster) reports | Enforce sponsorship; hold funds; score targets numerically |

## Appendix B — Source index

- Phase 1 compatibility report: `docs/PHAROS_COMPATIBILITY.md` (all V1–V10 facts cite its sources).
- Official docs: `https://docs.pharos.xyz` (Atlantic Testnet page, gas-model page, Canonical Contracts page, JSON-RPC methods page, RPC page).
- Official site: `https://www.pharos.xyz/agent-native` (Gas Substitution roadmap status).
- Official examples: `https://github.com/PharosNetwork/examples`.
- ERC-4337 v0.7.0: EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (canonical, per Pharos docs).
