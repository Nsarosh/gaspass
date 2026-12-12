# Round 6 — QuotaEngine retroactive caps (F-R4-1 fix, Sergeant 1)

Base: `45948a1` (Foundry 1,856 / SDK 445 / app 1,007). Branch `10h-r6-s1`.
**Source-only: no deploy, no form, no email, no spend.** The live Atlantic
deployment is untouched; this takes effect only on a future redeploy.

## Finding (F-R4-1, Round 4)

QuotaEngine caps were not retroactive for reservations: the stored
reservation bitmap held only levels configured at reserve time, so a
reservation made while a level was unconfigured committed nothing there.
Setting/tightening that cap afterwards neither bound the live reservation
nor recorded its settlement — spend could exceed the new cap invisibly.
Operational workaround was "sweep/release live reservations before
tightening".

## Design decision

Three candidate designs were evaluated:

| Design | Effect | Verdict |
|---|---|---|
| A. Always commit + always record at every level, including aggregate `consume()` | Fully retroactive everywhere | **Rejected**: `consume()` runs in the registry's 150k forward stipend. Realistic (sponsor-only) first-write is 86,705 gas; fully-configured is 243,636. Writing every level in `consume()` pushes realistic configs over the stipend and expands the documented fully-configured deadlock (owner decision: advisory-only) to every registered policy — a safety regression. |
| B. **Always commit at `reserve()` + always record on `consumeReservation()`; `consume()` keeps current-cap bitmap** | Reservation path fully retroactive; hot paths unchanged | **Chosen** (below). |
| C. Getter + observability + operational guard only | No semantics change | Implemented as well (getters + SDK guard) for the residual, but alone it leaves the finding unfixed. |

### Chosen design (B)

- `_allLevelsBitmap(reg, target, selector)`: every accounting level
  except inapplicable keys (zero `appId`, zero target, zero selector).
  `reserve()` commits the worst case at all of them, configured or not;
  the bitmap is stored on the reservation (QE-1 snapshot mechanics
  unchanged: `_uncommit` reads the snapshot, saturating subtraction).
- `consumeReservation()` therefore records settled spend at every
  applicable engine-owned level even if the cap was unconfigured at
  reserve time, set afterwards, or unset before settlement.
- `check()` / `remaining()` unchanged: they read committed only at
  configured levels, so validation gas and the 60k stipend margin are
  untouched. A cap set later immediately sees `spent + committed`.
- Aggregate `consume()` unchanged (current-cap bitmap): if a cap was set
  after reserve but before settlement, spend is recorded and the
  committed pool auto-releases; the realistic configuration still fits
  the 150k forward stipend.
- F-R4-3 observability: `committedTarget(policyId, target)` and
  `committedSelector(policyId, selector)` getters (ABI addition, view
  only) expose the scoped committed pools directly.

### Cost

`reserve()` now pays up to 12 committed-counter SSTOREs even when fully
unconfigured: measured 507,626 gas first-write / 293,903 steady-state for
a fully-unconfigured reserve with no target/selector (10 levels;
`test_r6_gas_reserveUnconfigured_measured`). That is the honest price of
retroactivity — a fully-configured reserve already paid it.
Reserve is reserver-paid and not stipend-bound (it is not on the
validation or postOp path), so this does not affect the defender/registry
stipends or CH-48. `consumeReservation()` similarly writes every spent
level; it is a direct consumer call, not stipend-forwarded.

### Residuals (honest, pinned by tests)

1. **Unreserved `consume()` spend while unconfigured is not recorded**
   at that level, and a later cap does not retro-count it
   (`test_r6_consumeBeforeCapSet_unreservedSpendNotRecorded_residualPin`).
   This is the stipend tradeoff in design A above. Mitigation: SDK
   `assessQuotaCapChange` guard (below) flags 0→nonzero cap sets until
   the operator verifies no unreserved spend settled while unconfigured.
2. **Unnamed target/selector**: a reservation carrying `target == 0` /
   `selector == 0` cannot commit against a scoped key it does not name,
   so a scoped cap set later binds only reservations that named that
   target/selector (`test_r6_unnamedTargetSelector_notCommitted_residualPin`).
   Aggregate levels always commit.
3. **Stranded commitment**: if `consume()` settles before any cap is set,
   the committed pool is not auto-released and strands until the
   reservation is released/expired — fail-closed (denies, never
   over-admits), pinned by
   `test_r6_consumeBeforeCapSet_committedStrandsUntilRelease_failClosed`.
4. Exact vs aggregate settlement remain alternatives: calling both
   `consume()` and `consumeReservation()` for the same op double-records
   spend (pre-existing; saturating uncommit prevents panics).

## SDK operational guard

`sdk/src/quotaCapGuard.ts` — `assessQuotaCapChange({level, currentCapWei,
proposedCapWei, spentWei, committedWei, liveReservations,
unreservedSpendVerified})`, pure/offline, exported from the SDK index.
Verdicts: `safe`, `exhausted-on-set` (proposed < spent+committed),
`binds-live-reservations`, `verify-unreserved-spend` (0→nonzero residual
above), `loosening` (unset/raise), `unknown` (any figure null — never
treated as zero, never safe). Inputs are the on-chain counters
(`sponsorSpent`/`committedSponsor`/`sponsorLiveReservations`,
`targetSpent`/`committedTarget`, …). Tests:
`sdk/test/quota-cap-guard.test.ts`.

## Tests

- `tests/security/Round6QuotaRetroactive.t.sol` (new): core F-R4-1
  scenario, settle-before-cap-set, release cleanup at every level,
  app/policy/user/window/target/selector retroactivity + getters,
  unnamed-scoped residual pin, consume() after/before cap-set pins,
  stranded-commitment fail-closed, multi-reservation aggregate, fuzz
  check/remaining agreement, cap-toggle sequence, reserve gas tripwire.
- Round-4 pin updated to the fixed behaviour
  (`test_r4_capSetAfterReserve_retroactive_fixedRound6`); QE-1A
  assertion updated (commits even unconfigured); cross-target pin now
  asserts the stranded pool via the new getter.
- Full suite: Foundry **1,869/0/0** (118 suites; base 1,856 + 13 new),
  SDK **454/454** (27 files; base 445 + 9 guard tests), SDK `tsc
  --noEmit` clean. Contract size gate PASS: QuotaEngine 23,678 B
  runtime (EIP-170 margin 898 B; was 23,499 B / 1,077 B, +179 B for the
  all-levels bitmap + two getters).
