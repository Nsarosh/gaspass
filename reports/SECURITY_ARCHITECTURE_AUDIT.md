# Security + Architecture Audit — Sergeant 1 (2026-12-11)

Baseline: commit `46acd48` on `phase-8577-nemotron-audit` (limitation-fix
session already landed; working tree clean at audit start except a parallel
UI session's `app/src/index.css`, which this audit did not touch). The
preserved stopped-72H stash was not popped/applied/dropped. No deploy, spend,
transaction, signing, form submission, email, or push was performed.
Direction supplied by the owner; findings originated by the auditing agent
from direct code inspection, not from prior reports.

Companion document: `docs/THREAT_MODEL.md` (STRIDE + attack trees + threat
register T-01…T-18).

## Findings by severity

### High
1. **Scoped-grant target/selector scope is not enforced per operation**
   (T-04). `ScopedAuthorization.registerAuthorization` enforces that the
   signed target/selector are a subset of the policy allowlists, but
   authorization lookup (`isAuthorizedScoped(policyId, user)`,
   `grantMaxCost(policyId, user)`) carries no target/selector, and
   `GasPassPaymaster.validatePaymasterUserOp` checks the op only against
   the policy allowlist. A grant scoped to target A therefore authorizes
   ops to any other policy-allowed target B. The contract header ("the
   paymaster's existing checks 6-8 then enforce everything the grant
   permits") and the integration test name
   `test_grantForOtherTarget_doesNotAuthorizeThisOp` (which actually tests
   registration rejection when the target is outside the policy) overclaim
   per-op scoping. Fix options and verification test: see THREAT_MODEL T-04.
   This needs an owner decision (enforce + redeploy vs re-document +
   disclose in `docs/LIMITATIONS.md`); it was **not** silently patched here
   because enforcement changes a deployed interface and the paymaster has
   1,056 B of EIP-170 margin.
2. **R-23 remains OPEN** (verified, not re-litigated): pause half shipped
   (D2-P), cancel/revoke fallback is prototype-only in
   `GasPassPaymasterLib` comments/code paths, streams OFF live. Closing
   requires redeploy + owner decision reversal. Not marked resolved.

### Medium
3. **Single-key owner/admin control** across paymaster/registry/quota/
   defender/reservation/stream contracts; no multisig or timelock deployed.
   Owner compromise = pointer rewiring + deposit/stake/native withdrawal.
4. **`GasPassWillPayPolicy` operator is fully trusted**: `consumeReserve`/
   `settleReservation` are operator-only with no on-chain binding to a real
   transaction, no reservation expiry/release, and settlement outcome is
   operator-asserted. Acceptable only if documented as trusted-operator
   accounting (it holds no assets). Recommend disclosure wherever the
   adapter is presented as "policy enforcement".
5. **No CSP / referrer policy on the hosted dashboard**; inline theme and
   build-version scripts block a strict CSP. GitHub Pages cannot set
   headers, so this needs a meta CSP after moving inline scripts to files.
   (UI session owns `app/` this round; not edited here to avoid clobbering.)
6. **Supply chain**: GitHub Actions referenced by mutable tags (`@v4`/`@v1`),
   not SHAs; no Dependabot config existed (added in this change); no CI
   secret-scan job; `npm audit` **could not be verified** from this
   environment (registry policy 403, see Commands). Dependency
   vulnerability status is unknown, not clean.
7. **No security disclosure channel**: no `SECURITY.md`, and `docs/FAQ.md`
   confirms no security contact is published. Owner must choose a channel
   (e.g. GitHub Private Vulnerability Reporting); none was invented here.

### Low / informational
8. SDK ships source maps + declaration maps by default
   (`sdk/tsconfig.json`). Safe today (scan clean), but any future secret in
   SDK source would ship. Consider disabling for published builds.
9. `contracts/S3F1CodehashPin.sol` is a non-integrated prototype living in
   the production `contracts/` tree (imported by no production contract;
   referenced in comments). It inflates audit surface and `forge build`
   output; move to `tests/` or a `prototypes/` directory in a cleanup pass.
   Not moved here: regression tests import it and a move is churn without
   a test run in this session.
10. Duplicate/parallel accounting surfaces (registry ledgers, QuotaEngine,
    reservation, defender, stream, willPay) are individually documented but
    the *composition* rules (which ledger is authoritative for which
    decision, advisory vs enforcing) live across many phase reports. The
    threat model §1 table is a start; an ADR index would help. Existing
    `docs/ARCHITECTURE*.md` should link `docs/THREAT_MODEL.md`.
11. Dashboard persists user RPC URL (possibly key-bearing) in localStorage;
    SDK correctly redacts URLs in errors, dashboard should warn on save.
12. QuotaEngine runtime is 23,856 B (720 B EIP-170 margin) — tighter than
    the paymaster's 1,056 B; any QuotaEngine change needs a size gate.

### Verified-good (spot-checked in code, not just reports)
- `validatePaymasterUserOp` is `view`, EntryPoint-only caller check,
  pause/defender fail-closed with gas-capped stipend reads, policy/auth/
  entitlement → allowlist → gas bound → funding ledger → quota/budget/rate
  → mandatory reservation ordering; `validUntil` clamped to stored
  expiries; zero anchor rejected.
- `postOp` is EntryPoint-only, `nonReentrant`, idempotent per
  `userOpHash`, quota ledgers over-record the postOp reserve while the
  funding ledger records the reconstructed charge; `SpendSettled` emitted
  last.
- EIP-712: OZ domain separation, struct binds sponsor/user/policy/target/
  selector/maxCost/nonce/expiry/entryPoint/paymaster, nonce consumed
  before external registry read, ECDSA malleability rejected, revocation
  by sponsor/admin, expiry via `validUntil` clamp.
- No `delegatecall`/`selfdestruct`/`tx.origin` in production contracts; no
  proxy/upgradeability; Ownable2Step + AccessControl + guardian pause-only;
  NFT transfer restrictions centralized in `_update`, minting alone never
  authorizes.
- SDK: never accepts raw private keys (viem `WalletClient` required),
  bigint-only amounts, URL validation + redaction, bundler envelope
  validation, ambiguous-submission handling, timeouts.
- Dashboard: no `dangerouslySetInnerHTML`/`innerHTML`/`eval` in `app/src`;
  config validation fail-closed; public-only `app/.env.production` with
  explicit no-secrets warning; read-only (no wallet/signing surface).
- Copilot/intelligence: deterministic, no LLM connected, no signer/write
  path, injection-pattern refusal, UNKNOWN labelling.
- CI/Pages workflows: least-privilege permissions, no
  `pull_request_target`, `npm ci` from lockfiles, pinned Foundry/solc.

## Audit matrix (security / architecture / contracts / SDK)

| Area | Existing implementation | Weakness | Proposed improvement | Priority |
|---|---|---|---|---|
| Paymaster validation | Ordered checks, stipend-capped fail-closed reads, funding-ledger halt | 1,056 B size margin constrains fixes; legacy paymasterData path executes `block.timestamp` | Keep legacy path disabled by default; size gate in CI | High |
| postOp accounting | Reserve over-record (quota) + reconstructed charge (funding), idempotent | Calibrated constants; legacy contexts skip funding write; R-23 cancel/revoke gap | Streams OFF until R-23 redeploy; drift-budget CI gate | High |
| Scoped authorization | EIP-712, subset-at-registration, nonce, revocation | **Scope not enforced per op (Finding 1)** | Owner decision: enforce+redeploy or re-document+disclose | High |
| Registry / policy | AccessControl, sponsor-scoped policies, MED-1 B-1:1 | Single admin key; pointer rewires are instant | Multisig + timelock before value deployment | Medium |
| QuotaEngine | Caps/windows/freeze/reservations | Fully-configured advisory-only; 720 B margin | Disclose advisory config in UI/SDK; size gate | Medium |
| Reservations | Exact-hash binding, TTL, release paths | Squatting until TTL; optional on some policies | Default mandatory in templates | Medium |
| Streams | Accrual + checkpoint + pause parity | R-23 OPEN cancel/revoke | Keep OFF; close only via redeploy path | High |
| Defender | Rate limits, circuit breaker, fail-closed reads | Burning defender = availability halt | Alerting runbook; stipend regression tests | Medium |
| Entitlement NFT | ERC-1155, role mint, transfer restrictions | Admin can burn any holder's entitlement | Document admin-burn trust; event alerting | Low |
| TrustRegistry | Rules + outcome recording | Advisory score could be misread as gate | Label advisory everywhere | Low |
| willPay adapter | Budgets/caps/allowlist/freeze, saturating reserve | Fully-trusted operator, no tx binding/expiry | Disclose; add expiry/release in next version | Medium |
| SDK | Typed errors, validation, redaction, envelope checks | Source maps ship; nonce management left to caller | Disable maps for publish; nonce helper | Low |
| Dashboard | Read-only, LIVE/DEMO/UNKNOWN labels, config validation | No CSP; RPC URL persistence; single-RPC trust | Meta CSP after inline-script move; RPC warning | Medium |
| Detector/monitor | Cursor, dedupe, reorg rewind/retraction, provenance | Alert consumers may ignore retractions | Document consumer contract; finality labels | Medium |
| AI/Copilot | Deterministic, no LLM, no write path | Pattern refusal bypassable as phrasing (no privileged action behind it) | Keep no-tools invariant; re-model if LLM added | Low |
| OpSec / CI | Least-privilege workflows, lockfiles, pinned toolchain | Mutable action tags; no secret scan; audit unverified here | SHA-pin actions; Dependabot (added); CI secret scan + audit | Medium |
| Docs/claims | Extensive limitations disclosure | "Scoped" overclaim; threat model was absent | THREAT_MODEL.md (added); fix scoped wording | High |

## Commands run (exact, with results)

- `git rev-parse HEAD` → `46acd484ffd391b91a49efc002e0a2c83cc8b6c5`;
  `git status` clean at start (later: parallel UI session modified
  `app/src/index.css` only); `git stash list` shows the preserved
  stopped-72H stash, untouched.
- Contract inventory + external-function/modifier scan via `grep`/Python
  over `contracts/**/*.sol` (results summarized above).
- Runtime sizes from existing `out/*.json` artifacts (no rebuild):
  GasPassPaymaster 23,520 B; GasPassRegistry 17,213 B; QuotaEngine
  23,856 B; ScopedAuthorization 7,616 B; GasPassWillPayPolicy 6,438 B.
  EIP-170 limit 24,576 B.
- Secret scan: `git grep` for private-key headers / `ghp_` / `github_pat_` /
  `sk-` / `AKIA` / `xox[baprs]-` and key-context 64-hex over tracked tree
  (excluding `lib/`): **no matches**. Tracked env files are only
  `.env.example`, `app/.env.example`, `app/.env.production` (public values).
  `grep -rl` over `app/dist` + `sdk/dist` for key patterns: **no matches**.
  App bundle has no source maps; SDK dist has source maps (Finding 8).
- `npm --prefix app audit --json` → **403 Forbidden, policy_denied**
  (`POST https://registry.npmjs.org/-/npm/v1/security/audits/quick not
  permitted by policy`). Dependency vulnerabilities therefore **unverified**
  from this environment; run in CI or an unrestricted environment.
- XSS sink scan (`dangerouslySetInnerHTML|innerHTML|eval(|new Function|
  document.write`) over `app/src`, `sdk/src`, `detector`: **no matches**.
- No test suite was run in this session (audit + docs only; coordinator
  gates integration). No existing tests were weakened or deleted.

## Files changed by this audit

- `docs/THREAT_MODEL.md` (new) — STRIDE, attack trees, threat register,
  standing residuals.
- `reports/SECURITY_ARCHITECTURE_AUDIT.md` (new) — this report.
- `.github/dependabot.yml` (new) — weekly Dependabot for npm (`/app`,
  `/sdk`) and GitHub Actions. Safe, additive; coordinator to confirm
  before push since it will start opening PRs once on the default branch.

No production code, contracts, interfaces, storage layouts, or tests were
changed. No push was made.

## Exact fix list for coordinator/owner (in order)

1. Owner decision on Finding 1 (scoped scope): enforce per-op (interface +
   size analysis + redeploy + integration test op-to-B reverts) **or**
   re-document as registration-time attestation + add to
   `docs/LIMITATIONS.md` + single-target-policy guidance. Until then, do
   not claim per-op scoping in submission/UI copy.
2. Keep streams OFF; R-23 closure only via the documented redeploy path.
3. Run `npm audit` for `app/` and `sdk/` in an unrestricted environment/CI;
   record results; gate criticals.
4. SHA-pin GitHub Actions; add CI secret-scan job; decide disclosure
   channel and add `SECURITY.md`.
5. Dashboard meta CSP + referrer policy after moving inline scripts out of
   `app/index.html`/`vite.config.ts` injection; verify live RPC reads.
6. Multisig + timelock plan for owner/admin before any value deployment.
7. willPay operator-trust disclosure; reservation expiry/release in next
   adapter version.
8. Move `S3F1CodehashPin.sol` prototype out of `contracts/`; link
   `docs/THREAT_MODEL.md` from architecture docs; QuotaEngine size gate.
