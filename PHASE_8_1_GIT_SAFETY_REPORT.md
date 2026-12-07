# GasPass — Phase 8.1 Git Safety Report (blocker B14)

**Date:** 2026-12-07 · **Author:** Sergeant 1 (Phase 8.1)
**Scope:** Preserve the project — initial commit, local only. No push was
made and none is possible: no remote is configured (see §5).

## 1. Before state (as found)

| Item | Finding |
|---|---|
| Branch | `master`, **zero commits** (`git log` failed: "does not have any commits yet") |
| Remote | **None configured** (`git remote -v` empty) |
| Staged (index) | `.gitmodules` + `lib/openzeppelin-contracts` at a **stale** pointer `b93ba9f` |
| Modified, unstaged | `lib/openzeppelin-contracts` (new commits — pointer drift vs. the staged pointer) |
| Untracked | Everything else: `.gitignore`, all root reports, `README.md`, `app/`, `contracts/`, `docs/`, `foundry.lock`, `foundry.toml`, `lib/forge-std/`, `remappings.txt`, `scripts/`, `sdk/`, `tests/`, plus build outputs |
| Risk | With zero commits and no remote, the entire project existed only in the working tree — a VM/disk loss would have destroyed it (contracts, SDK, dashboard, all reports) |

## 2. `.gitignore` fixes (made before staging)

The pre-existing `.gitignore` had correct secret coverage but three gaps,
all fixed in the initial commit:

1. **`.env.example` files were ignored.** The `.env.*` pattern matched
   `.env.example` and `app/.env.example`, so the placeholder files (safe
   to commit, needed by every new checkout) could never be committed.
   Fixed with negations `!.env.example` and `!app/.env.example`
   (verified with `git check-ignore -v`: both now un-ignored).
2. **`sdk/dist/` was untracked.** `app/dist/` was covered by
   `app/.gitignore`, but the root file had no `dist/` pattern, so the
   SDK build output would have been committed. Fixed by adding `dist/`
   to the root `.gitignore`.
3. **Dry-run broadcast artifacts were committable.** Added
   `broadcast/*/dry-run/` so `forge script` dry-run simulations (which
   hold simulated addresses, not a deployment) can never be committed,
   while real `--broadcast` artifacts remain committable provenance.

## 3. What was staged and committed

**Initial commit:** `cfcede1e9ec7e0899832966ba8caaabc3f4e1831`
**Message:** "Initial commit: Pharos GasPass (Phases 1-8.1)"
**Author:** `Sergeant 1 (Phase 8.1) <sergeant1@local>` — set with `git -c`
flags at commit time only, following the existing local convention
(`sergeant3@local`). The repo-local `git config` still says
`Sergeant 3 <sergeant3@local>` (set by an earlier phase); it was NOT
changed, because other sergeants share this repo. The owner may want to
set a proper project identity and amend the author later.
**Content:** 238 files, 90,948 insertions, including:

- All contracts (`contracts/`, 10 files), tests (`tests/`, 24 files),
  SDK (`sdk/src`, `sdk/test`, `sdk/examples`), dashboard (`app/src`),
  docs (`docs/`, incl. the new `ATLANTIC_DEPLOYMENT_RUNBOOK.md`),
  deployment scripts (`scripts/`, incl. the new Phase 8.1
  `DeployGasPass` / `ConfigureGasPass` / `FundPaymaster` /
  `VerifyDeployment` + `GasPassDeployBase`), the deployment-record
  template (`deployments/atlantic-testnet.json`, all deployment fields
  null), `foundry.toml` (incl. the `deployments` fs permission),
  `foundry.lock`, `remappings.txt`, all root reports.
- **Parallel Phase 8 work from other sergeants, as found in the working
  tree:** `probe/` (PUSH0 / ERC-1155 probe contracts, 8 source files)
  and the new Phase 8 reports (`ATLANTIC_BUNDLER_FEASIBILITY.md`,
  `BUNDLER_COMPATIBILITY_MATRIX.md`, `DEBUG_RPC_REQUIREMENTS.md`,
  `ENTRYPOINT_INTEGRATION_READINESS.md`, `ERC1155_COMPATIBILITY_REPORT.md`,
  `ERC7562_COMPATIBILITY_REPORT.md`, `PUSH0_COMPATIBILITY_REPORT.md`).
  These were included because the initial commit is a snapshot of the
  project; their content is their authors' responsibility.
- **Submodule:** `lib/openzeppelin-contracts` recorded at
  `cab19933c33c2ad1d4c7a84864a3601dddfd16f3` (v5.7.0) — the working tree's
  actual HEAD, replacing the stale staged pointer `b93ba9f`. This matches
  the `foundry.lock` pin. The submodule working tree was clean.
- **`lib/forge-std/` is a plain directory copy, not a submodule** (no
  `.git` inside). It was committed as 72 regular files, as found. It was
  NOT converted to a submodule: that would have deleted the copy and
  re-cloned over the network, out of scope for a preservation commit.

## 4. What was excluded (verified not staged)

| Path | Why excluded | Verified how |
|---|---|---|
| `out/` (14 MB), `cache/` (1.3 MB) | Foundry build outputs | `.gitignore` `out/`, `cache/`; `git diff --cached --name-only` contains none |
| `sdk/node_modules/` (145 MB), `app/node_modules/` (160 MB) | Dependencies | `.gitignore` `node_modules/` |
| `app/dist/` (1.3 MB), `sdk/dist/` (856 KB) | Build outputs | `app/.gitignore` + root `dist/` (fix §2.2) |
| `probe/out/` (3.0 MB) | Probe build outputs | root `out/` pattern (verified with `git check-ignore -v`) |
| `broadcast/` | Rehearsal artifacts (anvil dry-run + broadcast runs from the Phase 8.1 script rehearsal, §6) — deleted, not staged | Directory removed before staging; dry-run pattern now ignored (§2.3) |
| `.env`, `*.pem`, `*.key`, `*private*key*`, `*seed*phrase*`, `*wallet*export*`, `*.mnemonic` | Secrets (none exist — see §5) | `.gitignore` + filename scan |

## 5. Secret scan (presence/absence only — no values printed)

Run over the whole working tree (excluding `.git`, `node_modules`,
`out`, `cache`, `lib`, `probe/out`) immediately before staging:

- **No `.env` file exists anywhere in the repo.** Only the two
  `.example` files exist, both placeholders: `.env.example` has an empty
  `PRIVATE_KEY=`; `app/.env.example` holds only public network facts
  (RPC URL, chain ID 688689, canonical EntryPoint) and empty address
  placeholders.
- **No private key, mnemonic, seed phrase, or real credential value was
  found.** Keyword matches (`private key`, `mnemonic`, `seed phrase`)
  are doc/code comments only — including in the new Phase 8.1 scripts,
  where the phrase appears only in comments stating that no private key
  is ever read or printed.
- **64-hex inventory (all accounted for):** canonical EntryPoint /
  SenderCreator codehashes (public, measured live); event `topic0`
  hashes; test-fixture IDs; the EntryPoint runtime-bytecode fixture.
  The ONLY key material in the repo is the two **public anvil
  well-known test keys** in `sdk/examples/local-deploy.ts`
  (Hardhat/anvil defaults #0/#1), documented in that file's header as
  local-only and never to be used on any live network — the same finding
  as the Phase 8 audit (§1.2). No other 64-hex value is a key.
- **Credential-like filenames:** only viem library internals inside
  `node_modules/` (git-ignored). Nothing credential-like exists in
  project files.

**Result: the initial commit contains no secret.** (The anvil test keys
above are public constants, not secrets; they were already in the tree
before this phase.)

## 6. Rehearsal cleanup (before staging)

The Phase 8.1 deployment-script rehearsal (local anvil, chain ID 688689,
canonical bytecode etched — see `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`
Appendix A) wrote rehearsal addresses into
`deployments/atlantic-testnet.json` and created `broadcast/` artifacts.
Both were removed before staging: the record file was restored to the
all-null template (verified: all deployment fields null), and the whole
`broadcast/` directory was deleted. **No rehearsal address is recorded
anywhere in the commit.**

## 7. Commit verification

- `git rev-parse HEAD` → `cfcede1e9ec7e0899832966ba8caaabc3f4e1831`
- `git status --porcelain` after the commit → empty (clean tree).
- `forge test` (full suite, Foundry 1.10.1) run against the committed
  content: **434 passed, 0 failed, 2 skipped** (the 2 skipped are the
  live-gated safety-gate tests, `GASPASS_LIVE_GATE_TEST=1`).
- `forge build` clean (only pre-existing lint warnings in
  `contracts/GasPassPaymaster.sol`, unrelated to this phase).

## 8. Remote / backup — ACTION REQUIRED BY THE OWNER

- `git remote -v` → **empty. No remote exists.**
- **Nothing was pushed** (there is nowhere to push to, and no remote
  was authorized). The commit exists only on this machine.
- **Backup requires the owner to provide a remote.** Suggested:
  create a private repository for the project (e.g. on the owner's
  GitHub account), then:
  ```sh
  git remote add origin <url-provided-by-the-owner>
  git push -u origin master
  ```
  Until then, the project still has a single copy — the local commit
  removes the zero-history risk, but not the single-machine risk. Do
  NOT invent a remote URL and do NOT push anywhere without the owner's
  explicit URL.
- The author identity (see §3) is a placeholder role identity; the
  owner may re-author the commit if a personal identity is preferred
  (`git commit --amend --author="..."`, before any push).

## 9. What this phase did NOT do

- Did not delete or overwrite any existing project work (only added:
  Phase 8.1 scripts, runbook, deployment template, `.gitignore` /
  `foundry.toml` additions, this report).
- Did not deploy, transact, or request any private key.
- Did not change the repo-local git config.
- Did not push to any remote.
