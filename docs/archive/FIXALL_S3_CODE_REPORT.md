# Fixall Sergeant 3 — code/SDK report (2026-12-13)

Base `c01d8b1`, branch `fixall-s3-code`. Code-only: no deploy, no
spend, no npm publish, no push to main.

## 1. RPC timeout: 6s first check + background retry (no 40s UNKNOWN)
- Root cause: live transport was `timeout: 20_000, retryCount: 1`
  (liveAdapter + detectorFeed) — a hung endpoint held UNKNOWN ~40s.
- New `app/src/rpcProbe.ts`: `RPC_FIRST_CHECK_TIMEOUT_MS = 6_000`,
  `RPC_READ_TIMEOUT_MS = 12_000` (single attempt, retryCount 0),
  `BackgroundRetryProbe` — first check raced at 6s; on timeout/
  disconnected ONE background retry is scheduled (3s delay) and the
  next `getConnection()` returns its settled result once, then
  re-probes. Pending state is explicit "background retry in
  progress", never a guessed connected state.
- `LiveAdapter` gets a dedicated 6s probe client for
  `getConnection`; reads use the 12s single-attempt transport.
  Detector feed transport aligned (12s, no retry multiply).
- Tests: `app/src/rpcProbe.test.ts` 13/13, wired into `npm test`.

## 2. SDK topology presets + legacy scope-blind deprecation
- New `sdk/src/topology.ts`: `TOPOLOGY_PRESETS` /
  `getTopologyPreset(name)` / `TOPOLOGY_NAMES` for
  per-policy-unit, singleton, scoped-proof-unit, full-stack-unit,
  native-sponsor — deposit isolation, scope enforcement
  (per-operation vs scope-blind-legacy vs native), stream/
  reservation defaults, `legacyPaymasterDataAllowed: false`,
  per-topology warnings. No addresses baked in; unknown topology
  fails closed.
- `getAuthorization()` / `isAuthorized()` marked `@deprecated` and
  emit a once-per-method-per-process runtime warning naming
  `getAuthorizationForCalls` (`warnLegacyScopeBlindRead`,
  injectable sink, `resetLegacyScopeBlindWarnings` test hook).
- Exports 326 -> 334 (159 values + 175 types); API_REFERENCE
  regenerated, count mentions synced (README, sdk/README,
  FINAL_FORM_DRAFT, CI comment).
- Tests: `sdk/test/topology.test.ts` 4/4.

## 3. Legacy paymasterData default flip
- `GasPassPaymaster.legacyPaymasterDataAllowed` default
  `true -> false` (SDK ships/emits 116-byte only; owner may still
  explicitly opt in before binding/funding freezes the setter).
- Deploy scripts: PerPolicy/FullStack/Quota flip explicitly +
  read-back before `setPolicyAllowed` binds/freezes;
  DeployGasPass verify-only (owner may differ from deployer) —
  a reused paymaster with the window open fails wiring.
- Tests updated: default-false assertion; legacy-path tests opt
  in explicitly before binding; CH-44 frozen-setter test now
  attempts re-enable and asserts the flag stays false.
- NOTE: already-deployed units are unchanged (pointers frozen
  while funded); this affects fresh deployments only.

## 4. CI report-only coverage/fuzz/slither/size alarm
- New `report-only` job (`continue-on-error` job + steps; gating
  jobs untouched): coverage summary to step summary, fuzz tests
  at `FOUNDRY_FUZZ_RUNS=2000`, Slither only if already present
  (no unpinned install — skip is reported plainly until a
  reviewed pin lands), size alarm at 2,000B margin via new
  `check-contract-sizes.mjs --warn-margin=` flag (gating default
  1,000B unchanged).

## 5. Native sponsor deploy defaults clarified
- `DeployNativeSponsor.s.sol` header now has an explicit defaults
  table marking permissive defaults (senderCallerAllowed=true,
  targetAllowlist=false, perTxReserveCap=0, vault cap unset,
  guardian none) and `deployAndConfigure` logs a
  `DEFAULT-WARNING:` line for each left in force. Default VALUES
  unchanged (verify-mode compatibility with the deployed
  sponsor); tightening stays an explicit owner env decision.

## Verification (local, this worktree)
- `forge build` OK; ABI drift PASS; size gate PASS (incl.
  `--warn-margin=2000`).
- Forge targeted: t5 legacy/116-byte 5/5, CRIT-1 legacy 1/1,
  CH-44 4/4, Improve2S1NativePrep 12/12.
- SDK: 818/818 (45 files; was 814 + 4 topology), typecheck OK,
  build OK, `docs:api:check` OK (334 exports).
- App: full `npm test` OK (incl. rpcProbe 13/13), typecheck OK.
- `check_doc_claims.py` PASS. CI YAML parses.
- Not run: full Foundry suite (1,954) — targeted suites above
  cover every touched contract/test; CI exact-green job remains
  the full gate on push/PR (not pushed here).
