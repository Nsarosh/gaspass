<!--
Thanks for contributing. GasPass keeps an honest-labelling rule:
claims must match evidence exactly, failures are disclosed, and
limitations are never upgraded into features in docs or code
comments. Please keep that standard in this PR.
Never commit secrets (.env, keys, seed phrases) — they are
git-ignored; check `git status` before pushing.
-->

## What this changes

<!-- Summary and motivation. Link the issue if one exists. -->

## Component

<!-- contracts / sdk / app (dashboard) / detector / docs / CI -->

## Test evidence

<!-- Exact commands and exact results, pass/fail counts included.
     Baselines as last measured: SDK 301/301, app 307/307,
     detector 377/377, monitor 38/38, Foundry 1,469 passed /
     56 failed / 2 skipped (the 56 are the known baseline set;
     the suite exits 1 and is not green). If your change moves
     any count, state the new count and why. A new Foundry
     failing test name must be called out explicitly. -->

- [ ] Relevant test suites run; results pasted above
- [ ] Typecheck/build run where applicable (sdk / app)
- [ ] No new Foundry failures beyond the 56 known baseline failures
      (or the new failures are listed and explained above)

## Docs and claims

- [ ] README / FAQ / quickstart updated if behaviour, counts, or
      limitations changed
- [ ] No claim exceeds its evidence (no production-ready,
      external-audit, live-feed, or public-bundler claims)
- [ ] Historical records (deployment, live proof) not rewritten as
      current state

## Safety

- [ ] No secrets, private keys, or .env contents in the diff
- [ ] No mainnet/testnet transaction, signing, or spending was
      performed for this PR (or it is described and was
      owner-approved)
