# Static Analysis Report — 2026-12-12

Honest scope: this is internal static analysis, **not an external audit**. No
external audit firm has reviewed GasPass; see `docs/AUDIT_READY_PACK.md`.

## Slither 0.11.6 (installed in isolated venv, run 2026-12-12)

Command: `slither . --exclude-dependencies --exclude-informational --exclude-low`
Result: 80 contracts analyzed, **22 findings: 1 High, 21 Medium**.

| Detector | Count | Triage |
|---|---:|---|
| arbitrary-send-eth (High) | 1 | False positive in context: `GasPassPaymasterLib.depositToEntryPoint` is a library function executed via delegatecall from the paymaster; `entryPoint`/`paymaster` are the paymaster's own configured addresses and value moves from the paymaster balance into its own EntryPoint deposit (`depositTo{value: amount}(paymaster)`), gated by policy-binding and funding-gate checks above the call. No arbitrary recipient is reachable by an external caller. |
| uninitialized-local | 11 | Solidity default-initializes locals; each flagged variable is assigned on all paths before use or intentionally zero-default (fail-closed). No behavior change. |
| unused-return | 4 | Intentional: stipend-bounded probe calls where only success/revert or one tuple field matters; documented at call sites. |
| divide-before-multiply | 3 | `QuotaEngine._monthIndex` civil-calendar conversion; division-first is the algorithm, covered by quota window tests. |
| incorrect-equality | 2 | Enum status equality and empty-string reason check; neither is a balance/timestamp equality. |
| reentrancy-no-eth | 1 | `withdrawFromEntryPoint` external call to EntryPoint `withdrawTo`; state written after is accounting mirror, re-entry cannot extract beyond EntryPoint-enforced deposit. Known, accepted with existing tests. |

No finding required a contract change. Raw JSON was generated locally
(`/tmp/slither.json` in the analysis session) and is reproducible with the
command above.

## Solhint

Not installed and not added as a dependency in this pass; Slither + forge
build warnings are the current static layer. Honest gap, not claimed otherwise.

## Dependency audit

`npm audit` in both `sdk/` and `app/` returns **403 policy_denied** from the
registry audit endpoint in this environment (verified 2026-12-12), so npm
audit status is **unverified**, not clean. Prior OSV-based checks cleared the
vitest/tinypool advisories (SDK vitest 4.1.12); one dev-only transitive
OpenZeppelin advisory was previously recorded as never deployed. Dependabot
config is present in the repo.
