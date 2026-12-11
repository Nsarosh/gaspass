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
     Baselines as last measured: SDK 315/315, app 350/350,
     detector 377/377, monitor 38/38, Foundry 1,527 passed /
     0 failed / 0 skipped (fully green, exits 0). If your change moves
     any count, state the new count and why. A new Foundry
     failing test name must be called out explicitly. -->

- [ ] Relevant test suites run; results pasted above
- [ ] Typecheck/build run where applicable (sdk / app)
- [ ] Foundry suite still fully green (0 failed / 0 skipped)
      (or any new failures/skips are listed and explained above)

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
