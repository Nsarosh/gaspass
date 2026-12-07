# SDK P0 Gas Estimation Analysis

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07. **Phase:** 8.2, Phase 5.
**Mode:** Code audit only. No production code was modified in this phase — this is a fix proposal + regression-test plan, to be reviewed before any change.
**Status key:** VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED.

**Severity: P0 — liveness blocker, not a fund-safety hole.** The default SDK path can never produce a successful first live UserOp. There is no silent under-funding, no half-executed sponsorship, and no scenario in which a below-floor op succeeds — the failure is loud, but total.

---

## 1. Exact evidence — where the wrong numbers live

### 1.1 Paymaster side (the floors — correct, enforced on-chain)

| Fact | Location | Value |
|---|---|---|
| `VALIDATION_GAS_FLOOR` | `contracts/GasPassPaymaster.sol:307` | `300_000` |
| `POST_OP_GAS_FLOOR` | `contracts/GasPassPaymaster.sol:323` | `500_000` |
| Enforcement | `contracts/GasPassPaymaster.sol:1053–1058` (`_checkGasBoundAndCost`) | `if (parsed.pmVerificationGasLimit < VALIDATION_GAS_FLOOR) revert PmVerificationGasTooLow(...)`; same for postOp |
| Error declarations | `contracts/GasPassPaymaster.sol:439,444` | `PmVerificationGasTooLow(uint256 declared, uint256 floor)`, `PmPostOpGasTooLow(...)` |
| Measured reality | `docs/GAS_REPORT.md:53–68,100–108,207–210` | Validation worst path 213,558–218,488 gas (with reservation); postOp worst path 426,181–436,706 gas. Floors sit 40% / 17% above worst measured. **Validation alone needs 155,790 gas on the cheapest path — more than the SDK's 100,000 placeholder.** |

### 1.2 SDK side (the placeholders — the bug)

| # | Location | Code | Role |
|---|---|---|---|
| 1 | `sdk/src/userOp.ts:326–327` | `paymasterVerificationGasLimit: op.paymasterVerificationGasLimit === 0n ? 100_000n : ...` / `paymasterPostOpGasLimit: ... ? 50_000n : ...` | Values substituted into the **estimation request** sent to `eth_estimateUserOperationGas` |
| 2 | `sdk/src/userOp.ts:348–349` | `if (op.paymasterVerificationGasLimit === 0n) op.paymasterVerificationGasLimit = 100_000n;` / `if (... === 0n) ... = 50_000n;` | **Final fallbacks** if the bundler estimated nothing for the paymaster fields — these values go into the signed, submitted UserOp |
| 3 | `sdk/src/config.ts:109,111` | Doc comments: "Default: the bundler's estimate (fallback 100_000)" / "(fallback 50_000)" | The wrong values are **documented as intended behaviour** |
| 4 | `sdk/src/config.ts:158,160` | `ResolvedGasPassConfig` comments: "Undefined here means 'use the bundler estimate, fallback 100_000'" / "fallback 50_000" | Same, in the resolved-config contract |
| 5 | `sdk/src/config.ts` `resolveConfig()` (~lines 190–200) | Explicit `paymasterVerificationGasLimit` / `paymasterPostOpGasLimit` pass through `assertPositiveBigint` only — **no minimum, no floor check** | A user who explicitly configures 100,000 is silently accepted |
| 6 | `sdk/src/userOp.ts:336–346` | Bundler estimate copied verbatim into the op (`if (...) op.paymasterVerificationGasLimit = estimated.paymasterVerificationGasLimit;` etc.) | **No floor validation of the bundler's answer** — a below-floor estimate survives untouched |
| 7 | `sdk/src/bundler.ts` `estimateUserOperationGas()` | Returns all five fields verbatim; throws only if a field is *missing* | No floor knowledge at the client layer; a returned `0x0` is a valid `0n` to the caller |
| 8 | `sdk/test/userop.test.ts:38,53–54,78–79` | Fixtures use `100_000n` / `50_000n` in `encodePaymasterAndData` and `packUserOperation` tests | The test suite **encodes the stale values** (encode/pack tests are value-agnostic, but nothing flags the numbers as below-floor) |

**What the SDK already knows (and does not act on):** `sdk/src/errors.ts:188,452–468` decodes `PmVerificationGasTooLow` / `PmPostOpGasTooLow` into typed `PaymasterGasFloorError`s and its comments cite the 300k/500k floors and the exact paymaster lines. The SDK can *explain* the failure it is about to cause; it just never *prevents* it.

**v0.7 packing (for the record — the fields are real, not vestigial):** `paymasterAndData` is 84 bytes — paymaster (20) + `pmVerificationGasLimit` uint128 (16) + `pmPostOpGasLimit` uint128 (16) + `abi.encode(policyId)` (32) — built by `encodePaymasterAndData` (`sdk/src/userOp.ts`, also `GasPassPaymaster.sol:326–329`, `PAYMASTER_AND_DATA_LENGTH = 84`) and unpacked by `_parseUserOp`. The two pm limits are part of the signed userOpHash, so a bundler cannot repair them after signing; only the SDK (before signing) or the user (via config) can.

**Note on the ERC-7562 redesign interaction:** `ERC7562_REMEDIATION_DESIGN.md` (R1) proposes extending `paymasterData` from 84 to 116 bytes (`abi.encode(policyId, validUntil)`). That change and this fix both touch `encodePaymasterAndData` / `_parseUserOp` and must be shipped together, not as two independent breaking changes.

---

## 2. Root cause

The placeholders **predate the floors**. They are generic pre–Phase 7 ERC-4337 paymaster gas guesses (100k verification / 50k postOp are plausible for a trivial paymaster). Phase 7 Finding 1 measured the real GasPass validation/postOp cost (155k–218k / 361k–437k), added the 300k/500k floors to the paymaster, and updated the error decoder — but **never updated the SDK's builder**, which is the only producer of these values. Three design facts let the stale values survive to a live UserOp:

1. **The `0n` sentinel collides with the simulation budget.** `userOp.ts` uses `0n` to mean "fill from the bundler estimate" (lines ~300–304 for the gas fields; `cfg.paymasterVerificationGasLimit ?? 0n`). But the estimation *request* itself needs nonzero pm limits — a bundler simulates validation inside the declared `pmVerificationGasLimit` — so the code substitutes stand-ins (lines 326–327). The stand-ins were never re-derived after the floors landed.
2. **No single source of truth.** The floors exist only as Solidity constants. Nothing in the SDK reads them (the generated ABIs expose `VALIDATION_GAS_FLOOR`/`POST_OP_GAS_FLOOR` for inspection, but no SDK code reads them on-chain or hardcodes them), and no config validation references them. Two systems of record drifted.
3. **No defence in depth at any layer.** Config accepts any positive bigint; the estimation request uses the stale stand-ins; the bundler's answer is copied verbatim; the final fallback re-uses the stale stand-ins. All four gates would have to fail — and all four do, because they share the same two literals.

---

## 3. On-chain failure mode (exact)

**Path 1 — estimation fails (deterministic, default path).** `buildSignedUserOp` sends the estimation request with pm limits 100,000/50,000. The bundler simulates validation; the paymaster executes checks 1–6 cheaply, then `_checkGasBoundAndCost` reverts `PmVerificationGasTooLow(100000, 300000)` — well inside the 100k simulation budget, so this is a clean revert, not an out-of-gas. The bundler returns the revert as an estimation error; `userOp.ts` rethrows it via `decodeSponsorshipError` as a typed `PaymasterGasFloorError`. **Nothing is signed, nothing is submitted.** User-visible symptom: every `executeSponsoredCall` / `buildSignedUserOp` without explicit gas config throws before any UserOp exists.

**Path 2 — below-floor estimate survives (bundler-dependent).** If a bundler echoes the request's pm limits, or measures low and returns e.g. 100k/50k, the SDK copies them verbatim (lines 340–346), signs, and submits via `eth_sendUserOperation`. The bundler's pre-inclusion simulation (safe or unsafe — both execute validation, see `UNSAFE_MODE_THREAT_MODEL.md` §A.5) reverts with the same `PmVerificationGasTooLow`/`PmPostOpGasTooLow` and the submission is rejected. If simulation were skipped entirely, the op would fail on-chain at validation inside `handleOps` (EntryPoint `FailedOp`/`AA33` wrapping the paymaster revert; `sdk/src/errors.ts:567–608` decodes both). Either way: **no call executes, no `SpendSettled` is emitted, no sponsor funds move.** The failure is loud, not silent — but it is total: the default path can never produce a successful first live UserOp.

**Path 3 — explicit config below the floors.** `resolveConfig` accepts `paymasterVerificationGasLimit: 100_000n`; `needsEstimate` is false for those fields, so the op is built with 100k/50k and fails exactly as Path 2. No warning is emitted anywhere.

**What does *not* happen:** there is no silent under-funding, no half-executed sponsorship, and no scenario in which a below-floor op succeeds — the floor check runs before any expensive validation work and before execution. The bug is a **liveness blocker (P0)**, not a fund-safety hole. Its severity comes from blocking the first live UserOp entirely while *looking* like a configuration detail.

---

## 4. Fix proposal (proposal only — no production code changed in this phase)

**`sdk/src/config.ts`**

1. Add exported constants, single source of truth, with a comment citing the paymaster lines and gas report:
   `export const PAYMASTER_VERIFICATION_GAS_FLOOR = 300_000n;` / `export const PAYMASTER_POST_OP_GAS_FLOOR = 500_000n;` — "Must match `GasPassPaymaster.VALIDATION_GAS_FLOOR / POST_OP_GAS_FLOOR` (contracts/GasPassPaymaster.sol:307,323). If the paymaster floors move, these move with them; the gas-profile tests fail loudly if postOp outgrows its floor."
2. In `resolveConfig()`, after the existing `assertPositiveBigint` checks, reject explicit values below the floors with `ConfigurationError` naming the floor and the paymaster constant (fail fast at `init()`, not at submit time).
3. Correct the doc comments at lines 109, 111, 158, 160: "fallback 300_000" / "fallback 500_000".

**`sdk/src/userOp.ts`** (import the two constants from `config.ts` — no new literals)

4. Lines 326–327: estimation-request substitution uses the floors (`... === 0n ? PAYMASTER_VERIFICATION_GAS_FLOOR : ...` / `PAYMASTER_POST_OP_GAS_FLOOR`).
5. Lines 348–349: final fallbacks use the floors.
6. Lines 340–346: after copying the bundler's estimate, clamp each pm field **up** to its floor (`if (op.paymasterVerificationGasLimit < FLOOR) op.paymasterVerificationGasLimit = FLOOR;` — same for postOp). This is a legal-minimum correction, not padding: the paymaster *requires* ≥ floor, and the Pharos "never pad" rule (`userOp.ts` header) prohibits padding *above* the true cost, not meeting a mandatory minimum. Note the consequence in the comment: clamping up increases the declared limit (and therefore the sponsor's charge-by-limit exposure) by at most `floor − estimate`; the alternative — submitting below-floor — is a guaranteed revert. If the estimate is `0n` or missing, the bundler client already throws (`bundler.ts`); keep that behaviour, do not silently invent a value.
7. Do **not** touch `callGasLimit` / `verificationGasLimit` / `preVerificationGas`: their `0n` markers are true "unset" sentinels with no on-chain floor, and the bundler fills them.

**`sdk/src/bundler.ts`** — no change. It stays a dumb client; floor enforcement lives in exactly one place (`userOp.ts` build path + `config.ts` validation).

**`sdk/src/errors.ts`** — no change needed (decoding already correct). Optional, non-blocking: extend the `PmVerificationGasTooLow` / `PmPostOpGasTooLow` messages to note "check the SDK's configured paymaster gas floors" — cosmetic only.

**`sdk/test/userop.test.ts`** — update the 100k/50k fixtures (lines 38, 53–54, 78–79) to the floor values so the suite stops blessing stale numbers. Pure fixture change; encode/pack assertions are unchanged in shape.

---

## 5. Regression-test plan (tests to add; none written in this phase)

In `sdk/test/userop.test.ts` and `sdk/test/sponsored-call.test.ts`, using the existing mock-bundler pattern (mock `BundlerClient.estimateUserOperationGas` returning controlled values; capture the request object):

1. **Estimation request carries ≥ floors.** Mock bundler captures the `estimateUserOperationGas` request; build with no explicit pm config; assert the request's `paymasterVerificationGasLimit ≥ 300_000n` and `paymasterPostOpGasLimit ≥ 500_000n`.
2. **Bundler returns nothing for pm fields → floors.** Mock returns `0n` for both pm fields (other fields valid); assert the built op declares exactly `300_000n` / `500_000n`.
3. **Bundler returns below-floor estimates → clamped to floors.** Mock returns `100_000n` / `50_000n` (the old values, as a regression tripwire); assert the built op declares exactly `300_000n` / `500_000n` — and assert the *submitted* op, not just an intermediate.
4. **Bundler returns above-floor estimates → verbatim, never padded.** Mock returns `350_000n` / `550_000n`; assert the built op declares exactly those values (Pharos charge-by-limit: no `+x%` margin may appear).
5. **Bundler returns realistic measured values → clamped correctly.** Mock returns `218_488n` / `436_706n` (worst measured, `GAS_REPORT.md`); assert the op declares `300_000n` / `500_000n` (both below floor → both clamp). This is the test that would have caught the bug from the gas report alone.
6. **Explicit config below floor → throws at `resolveConfig`.** `paymasterVerificationGasLimit: 100_000n` and separately `paymasterPostOpGasLimit: 50_000n`; assert `ConfigurationError` mentioning the floor. (Currently passes silently — this test fails before the fix.)
7. **Explicit config at/above floor → passes through unchanged.** Config `300_000n` / `500_000n` and `400_000n` / `600_000n`; assert the built op uses exactly those values with no bundler call needed for those fields.
8. **Estimation revert decodes to the typed error.** Mock bundler rejects estimation with embedded `PmVerificationGasTooLow(100000, 300000)` revert data; assert the thrown error is `PaymasterGasFloorError` with code `PM_VERIFICATION_GAS_TOO_LOW` (same for postOp). Guards the Path-1 user-visible symptom.
9. **Floor constants stay in sync (guard test).** A test asserting `PAYMASTER_VERIFICATION_GAS_FLOOR === 300_000n` and `PAYMASTER_POST_OP_GAS_FLOOR === 500_000n` with a comment pointing at `GasPassPaymaster.sol:307,323` — deliberately brittle, so a future floor move forces an SDK update in the same change. (The forge gas-profile tests already fail if postOp outgrows its floor; this is the SDK-side mirror.)
10. **No-op on the other gas fields.** Assert `callGasLimit` / `verificationGasLimit` / `preVerificationGas` are still filled from the bundler estimate with no floor logic applied (guards against an over-broad fix).

**Pre-existing test debt noted, not fixed here:** `sdk/test/userop.test.ts` fixtures (100k/50k) must be updated as part of the fix; until then they actively demonstrate the stale values.
