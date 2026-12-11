# GasPass CI

GitHub Actions workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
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

| Job | What it runs | Notes |
|---|---|---|
| SDK | `forge build`, then `npm --prefix sdk ci`, `example:quickstart`, `test`, `typecheck`, `typecheck:examples`, `build` | Checkout is recursive (OpenZeppelin submodule); `forge build` must precede the SDK tests because the Anvil-backed suites read artifacts from `out/`. Node 22 (SDK floor is ≥20). |
| App | `npm --prefix app ci`, `test`, `typecheck`, `build` | Node 22 (app floor is ≥22.18; latest 22.x satisfies it). No submodule checkout needed. |
| Detector + monitor | `python3 -m unittest discover -s detector/tests` and `-s detector/monitor/tests` | Python 3.12, stdlib only. Locally verified: 377 + 38 tests, OK. |
| Foundry | `forge test`, then a baseline check (below) | **Not green** — see the baseline disclosure. Full log is printed and uploaded as the `forge-test-log` artifact (7-day retention). |

Foundry is pinned (`foundry-rs/foundry-toolchain`, `v1.10.1` — the
version the gates were verified with locally) rather than tracking
`stable`, so a toolchain release cannot silently change results.
Bump the pin deliberately and re-verify the baseline when you do.
npm caches are keyed on each package's lockfile; the downloaded solc
(`~/.svm`, version pinned in `foundry.toml`) is cached per
`foundry.toml` hash.

## The Foundry baseline — read this before trusting a green check

The Foundry suite is **not green** and this workflow does not pretend
otherwise. The disclosed baseline is:

> **1,469 passed / 56 failed / 2 skipped** (1,527 total) —
> the 56 are the known baseline failing set; `forge test` exits 1.

Instead of hiding that behind `continue-on-error` (which would make
the job look green and let new failures slip in unnoticed), the
Foundry job gates on the baseline:

- It runs the full `forge test`, prints the complete log, and parses
  forge's final summary line.
- The job **passes** only if `passed ≥ 1,469`, `failed ≤ 56`, and
  `skipped ≤ 2` — i.e. results at or better than the baseline.
- Any new failure, any lost passing test, or any extra skip **fails
  CI**. If the summary line cannot be parsed (suite crashed, output
  format changed), the job fails loudly rather than passing.
- Every run writes the actual counts and the baseline into the job
  summary, so the 56 failures are visible on the run page, not just
  in the log.

So a green workflow means *"SDK, app, detector, and monitor suites
pass, and Foundry has not regressed against its disclosed baseline"* —
never *"all Foundry tests pass"*.

### When the baseline changes

- **A baseline failure gets fixed** (`failed < 56`): the job still
  passes. Lower `BASELINE_FAILED` in `.github/workflows/ci.yml` and
  update the counts here, in `README.md` ("Test evidence"), and in
  `docs/QUICKSTART.md` §3 in the same commit, so the disclosure stays
  exact.
- **New passing tests are added** (`passed > 1,469`): passes; raise
  `BASELINE_PASSED` the same way so a later deletion is caught.
- **A change genuinely needs to raise the failure count**: that is a
  disclosed-baseline change, not a CI tweak — it needs the same
  review as the README disclosure it contradicts. Do not raise
  `BASELINE_FAILED` just to make CI green.

## Reading results

- **SDK / App / Detector jobs red** — a real failure in a suite that
  is expected to be fully green. Open the failing step; commands are
  identical to `docs/QUICKSTART.md` §3, so reproduce locally with the
  same command.
- **Foundry job red** — either a regression against the baseline
  (counts in the job summary show which bound was crossed) or an
  unparseable/crashed run. Download the `forge-test-log` artifact for
  the full output.
- **Foundry job green** — no regression; the baseline failures are
  still there. The job summary states the exact counts for that run.

## Local validation

The workflow YAML is parse-checked locally and every command it runs
is taken verbatim from `docs/QUICKSTART.md` §3 / `package.json`
scripts. The first real CI run happens on the push that lands this
file; until then, runner-specific behaviour (action versions, cache
restores, the pinned Foundry download) is unverified.
