# GasPass CI

GitHub Actions workflow: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).
It runs on every push and every pull request, with read-only
permissions (`contents: read`) — CI never writes, comments, publishes,
or deploys. Superseded pull-request runs are cancelled; pushes always
run to completion.

The jobs mirror `docs/QUICKSTART.md` §3 — same commands, same order
constraints — so a green local run of the quickstart test block and a
green CI run mean the same thing. The one deliberate difference is
`npm ci` instead of `npm install`: CI installs exactly the committed
lockfile.

## Jobs

Seven jobs in total: six gating jobs (SDK, judge repro, app,
clone smoke, detector, Foundry) plus one report-only job that never
gates merges (`continue-on-error`).

| Job | What it runs | Notes |
|---|---|---|
| SDK | `forge build`, ABI drift gate, contract size gate, then `npm --prefix sdk ci`, `example:quickstart`, `lint`, `test:coverage` (vitest suite + coverage ratchet), `typecheck`, `typecheck:examples`, API-reference freshness, `build` | Checkout is recursive (OpenZeppelin submodule); `forge build` must precede the SDK tests because the Anvil-backed suites read artifacts from `out/`. Node 22 (SDK floor is ≥20.19). The ABI drift gate (`node scripts/check-abi-drift.mjs`) fails if any committed generated ABI (app 8 exports, SDK 4 + inspection 5 + reservation 2) differs from the freshly compiled artifacts — a contract change without ABI regeneration cannot land silently. |
| Judge repro | `./judge-repro.sh` | Exactly the one-command fresh-clone path (`docs/QUICKSTART.md` §0): Node check, SDK `npm ci` inside the script, offline quickstart, curated simulate/explain/reconcile/quickstart/preflight tests (`sdk/vitest.judge.config.ts`, no Anvil/artifacts), Decision-parity cases via the preflight CLI. No submodules, no Foundry. Any step failure exits non-zero with a FAIL verdict and fails the job. |
| App | `npm --prefix app ci`, `lint`, `test` + exact test-case count gate (`scripts/check-app-test-count.mjs` vs counts-manifest), `typecheck`, `build`, CSP gate, bundle budget gate | Node 22 (app floor is ≥22.18; latest 22.x satisfies it). No submodule checkout needed. The CSP gate (`node scripts/check-csp.mjs`) verifies the built shell's Content-Security-Policy: hashed inline scripts only (no `unsafe-inline`/`unsafe-eval` in `script-src`), narrow `connect-src` (same origin + Atlantic RPC + localhost), locked-down `object-src`/`base-uri`/`form-action`, and `404.html` identical to `index.html`. The Pages workflow runs the same CSP gate and the same exact app test-count gate before publishing. |
| Clone smoke | Non-recursive checkout (top-level submodule only), exact pinned-remappings diff, `forge build`, codehash-pin tests | Guards the S3-A1 remappings pin in `foundry.toml` (auto-detection off): a non-recursive clone must resolve exactly the pinned list and pass the controller codehash-pin tests. |
| Detector + monitor + adversarial | `python3 -m unittest discover -s detector/tests`, `-s detector/monitor/tests`, then `python3 scripts/check_adversarial_gate.py`, plus the evidence-index, doc-claims, doc-consistency, counts-manifest and invariant-catalogue gates (`scripts/check_evidence_index.py`, `scripts/check_doc_claims.py`, `scripts/check-doc-consistency.mjs`, `scripts/check-counts-manifest.mjs`, `scripts/check-invariant-catalogue.mjs`, each with its script tests where they exist — cited paths exist, judge-doc/bundle links resolve, no known-stale counts, headline counts match their sources and the test-file counts on disk, the invariant catalogue lists exactly the `invariant_*` functions in `tests/invariants/`, README/LIMITATIONS cite the current SDK version and funded state) | Python 3.12, stdlib only; Foundry installed for the adversarial suite's Anvil-backed real-paymaster tests. Locally verified: detector 404, monitor 76, all OK. The adversarial gate enforces the documented baseline — 85 tests, 83 passing, exactly the 2 expected-fail findings F3/F7 failing — and fails on any regression beyond F3/F7, any error, any skip, or lost tests. If F3/F7 get fixed it passes with a notice to update the disclosed baseline. |
| Foundry | forge-lint baseline gate (`scripts/check-forge-lint-baseline.mjs`), then `forge test` and an exact green gate check (below) | **Fully green** since Phase 8.5.96. Full log is printed and uploaded as the `forge-test-log` artifact (7-day retention). |
| Report-only | Coverage summary, deeper fuzz (2,000 runs), EIP-170 size alarm at 2,000 B margin | Never gates (`continue-on-error` throughout). **Slither does not run in CI**: it is not pinned/installed, so the step — labelled `SKIPPED unless preinstalled` — reports a plain skip rather than installing an unpinned package. The recorded Slither evidence is the local 0.11.6 run in `docs/STATIC_ANALYSIS_REPORT.md`. Pinning a reviewed slither-analyzer version and baselining findings is the separate reviewed change that would enable it. |

Foundry is pinned (`foundry-rs/foundry-toolchain`, `v1.10.1` — the
version the gates were verified with locally) rather than tracking
`stable`, so a toolchain release cannot silently change results.
Bump the pin deliberately and re-verify the gate when you do.

Every GitHub Action in both workflows is pinned to a full commit SHA
(version in the trailing comment), never a mutable tag
(`docs/THREAT_MODEL.md` T-15). Dependabot's `github-actions`
ecosystem (`.github/dependabot.yml`, weekly) proposes pin updates as
reviewed PRs — pins move only by merging one, so a compromised or
re-pointed upstream tag cannot change what CI executes.
npm caches are keyed on each package's lockfile; the downloaded solc
(`~/.svm`, version pinned in `foundry.toml`) is cached per
`foundry.toml` hash.

## The Foundry exact green gate

Since Phase 8.5.96 the Foundry suite is **fully green**:

> **1,954 passed / 0 failed / 0 skipped** (1,954 total, 124 suites; 1,680 + 34 Gap 4 GasPassNativeSponsor + 48 Gap 2 R-23/streams hardening = 1,762, + 68 R-23 closure tests = 1,830, + 26 Round 4 contracts-deepening tests (incl. 4 invariants) = 1,856, + 13 Round 6 quota-retroactive = 1,869,  + 22 Round 8 defender/allowlist/timelock-readiness = 1,891, + 5 net A-Z audit S1 = 1,896, + 12 improve2 native-prep = 1,908, + 4 bug-hunt = 1,912, + 30 native-sponsor lifecycle = 1,942 (2026-12-12), + 12 QuotaMaximalConfig maximal-configuration tests = 1,954, 2026-12-13) —
> `forge test` exits 0.

(Before 8.5.96 it was 1,469 passed / 56 failed / 2 skipped, gated
against that disclosed baseline. The 56 + 2 turned out to be test-rig
setup and outdated expectations — zero contract bugs; see
`docs/FAQ.md`. The fix touched only files under `tests/`.)

The Foundry job enforces the green state exactly, with no
`continue-on-error`:

- It runs the full `forge test`, prints the complete log, captures
  forge's exit code, and parses forge's final summary line.
- The job **passes** only if `passed = 1,954` exactly, `failed = 0`,
  `skipped = 0`, **and** forge exited 0.
- Any failure, any skip, any changed passing count (lost or extra
  test without a manifest update), a non-zero forge
  exit, or an unparseable summary line (suite crashed, output format
  changed) **fails CI** loudly rather than passing.
- Every run writes the actual counts and the gate into the job
  summary, so the exact numbers are visible on the run page, not just
  in the log.

So a green workflow means *"SDK, judge repro, app, detector,
monitor and Foundry suites all pass in full, the
adversarial suite holds its 83/85 F3/F7 baseline, committed ABIs
match the compiled contracts, and the built dashboard shell carries
the intended CSP"*.

### Why a text search counts fewer tests than the runner

A `grep` over the test sources and the test runner count different
units, so their totals differ without either being wrong: the search
counts declarations written in the source text, while the runner
counts cases actually executed after inheritance, parameterisation,
and grouping. Both numbers below are reproducible from a fresh
clone, and the reconciliation is exact.

**Foundry.** Searching the Solidity test tree finds 1,623 test
declarations: 1,601 `function test…` plus 22 `function invariant…`
(`grep -rE 'function (test|invariant)' tests --include='*.sol' |
wc -l`). The runner executes more than that because test functions
declared once in a shared base contract run again in each concrete
suite that inherits them: those inherited executions add 349 cases,
which is why `forge test --list` lists 1,972 entries. The final
summary then reports the invariant checks grouped per suite instead
of one entry per invariant function, which subtracts 18. The
arithmetic is 1,623 + 349 − 18 = 1,954, matching the
**1,954 passed / 0 failed / 0 skipped** summary over 124 suites
above.

**SDK.** Searching the TypeScript test tree finds 903 declarations
across 57 files: 880 plain `it(…)` plus 23 parameterised
`it.each(…)` (`grep -rE '\bit\(' sdk/test --include='*.ts' | wc -l`
and the same search for `it.each`; re-measured 2026-12-16).
Vitest executes one case per parameter row, so the parameterised
and loop-generated declarations expand beyond the declaration
count: the net expansion is 1,083 − 903 = 174 executed cases, and
903 + 174 = 1,083, matching the SDK suite's **1,083/1,083**.

So the declaration count is a floor set by the source text, and the
runner total is the executed-case count the gates above enforce;
rerunning either search or either suite (`forge test`,
`npm --prefix sdk test` after `forge build`) reproduces its side of
the reconciliation. A dated summary of one full local Foundry run —
date, commit, command, and the exact summary line — is committed at
[`evidence/forge-summary-2026-12-15.md`](../../evidence/forge-summary-2026-12-15.md),
because the CI `forge-test-log` artifact itself is retained for
only 7 days; the full log is regenerated by rerunning `forge test`,
not stored in the repo.

### When the counts change

- **New passing tests are added** (`passed > 1,954`): the exact
  gate fails until `MIN_PASSED` in `.github/workflows/ci.yml`, the
  counts manifest, and the counts here, in `README.md`
  ("Test evidence"), and in `docs/QUICKSTART.md` §3 are raised in
  the same commit, so growth and deletion are both caught and the
  disclosure stays exact.
- **A test must be skipped or is expected to fail**: that breaks the
  exact green gate by design. Do not relax `failed = 0` /
  `skipped = 0` just to make CI green — fix the test, or make the
  change as an explicit, disclosed gate change with the same review
  as the README disclosure it contradicts.

## Reading results

- **SDK / App / Detector jobs red** — a real failure in a suite that
  is expected to be fully green. Open the failing step; commands are
  identical to `docs/QUICKSTART.md` §3, so reproduce locally with the
  same command.
- **Foundry job red** — a failure, a skip, a lost passing test, a
  non-zero forge exit, or an unparseable/crashed run (counts in the
  job summary show which bound was crossed). Download the
  `forge-test-log` artifact for the full output.
- **Foundry job green** — the full suite passed with 0 failures and
  0 skips. The job summary states the exact counts for that run.

## Local validation

The workflow YAML is parse-checked locally and every command it runs
is taken verbatim from `docs/QUICKSTART.md` §3 / `package.json`
scripts. The first CI run (48775449129, Phase 8.5.95 Session 10)
passed SDK/app/detector+monitor and reproduced the then-baseline
Foundry counts exactly; the exact green gate landed with Phase
8.5.96 and its first run is the push that carries it.
