# Limitations — GasPass (disclosed, not hidden)

Current at 2026-12-11 evening, after the Option A+B live-proof execution. One page, no minimisation: every known
limitation of the submitted configuration, its impact, what mitigates
it, and why the configuration is submitted as-is. **No
production-ready or fully-secure claim is made anywhere in this
repository.** This is a testnet (Pharos Atlantic, chain ID 688689)
submission. Longer form with sources: `SUBMISSION_README.md`
§"Honest limitations"; audit detail: `FINAL_AUDIT_REPORT.md`,
`SECURITY_REPORT.md`, `SUBMISSION_READINESS.md`.

| # | Limitation | Impact | Mitigation / why the submitted configuration still stands |
|---|---|---|---|
| 1 | **R-23 OPEN (High).** The cancel/revoke halves of the stream-settlement path are mechanism-safe only; cumulative loss in that path is unbounded. | A sponsor using streams could lose more than the intended bound across repeated cancel/revoke-triggered operations. | **Streams are OFF on the live deployment** and stay off in the submitted configuration, so the exposed path is not armed. The residual is disclosed as an owner decision to weigh, not patched over; closing R-23 is future work, with no date promised. |
| 2 | **MED-1 bound accepted, not escrowed.** There is no per-policy escrow; a compromised allowlisted sponsor can drain its own policy's deposit, and defender caps default OFF. Owner decision (2026-12-11): the B-1:1 bound stands. | Blast radius of a compromised sponsor key is one policy's deposit — bounded, but that deposit can be lost in full if caps are left off. | Per-policy unit topology confines the loss to that policy; the singleton/unit split is deployed and documented (`README.md`). Hardening candidates were evaluated and rejected as topology-changing or false-halt-adding; the accepted bound is stated wherever the topology is described. |
| 3 | **QuotaEngine fully-configured case is advisory-only.** The maximal 15-dimension configuration exceeds validation stipends (`check()` 105,686 > 60,000 gas; first-write `consume` 243,636 > 150,000) and deadlocks if wired as enforcing. Owner decision (2026-12-11): advisory-only stands. | The maximal quota configuration cannot enforce on-chain; treating it as enforcing would halt sponsorship. | Realistic configurations work end-to-end (`check()` 57,109 / 60,000 gas, margin 2,891 — thin, and monitored). The deadlock is pinned by test and documented in the spec, so the boundary is known exactly rather than discovered in production. No stipend redesign was smuggled in. |
| 4 | **Real target call proven live via direct `handleOps` only; bundler transport unproven.** a real target call is now proven live (2026-12-11): ReferenceApp `run(1)` executed through the unit paymaster via direct `EntryPoint.handleOps` (handleOps tx `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`, block 34,421,761, `success=true`, actualGasCost 534,051 gwei; I1 wei-exact: settled 912,122 = 262,122 + 650,000, realised 534,051 + unspent 378,071 = 912,122 gwei). No bundler claim — bundler transport remains unproven. Full record: `evidence/live-target-call/`. The earlier two successful live UserOps were empty-batch no-ops under empty allowlists; a third op failed on-chain (`AA95 out of gas`, block 34,355,831), diagnosed by replay. Deviation disclosed: op4 handleOps gasLimit 1,104,170 was below the declared 1,170,000 plan check (succeeded; process miss recorded in the evidence). | Live proof now covers validation, allowlist, reservation, real target execution, and wei-exact settlement accounting — but only through direct `EntryPoint.handleOps`, not a bundler (item 6). | Policy ends ACTIVE with the single allowlist ReferenceApp / `0xa444f5e9`; net Option A spend 0.000598683 PHRS vs 0.0010 cap. The direct-handleOps scope is labelled wherever the proof is cited. |
| 5 | **Streams OFF; stream-settled I1 variant unproven; `PostOpRevertReason` live decoding unproven** (no live instance exists). | Time-accrued quota is implemented and tested locally but has no live settlement evidence. | Consistent with item 1: streams stay off until R-23 closes. Nothing in the submission depends on stream settlement being live. |
| 6 | **No public ERC-4337 bundler for Atlantic; bundler transport unverified end-to-end.** Live UserOps used direct EntryPoint `handleOps`; safe-mode bundling needs a Debug-API RPC the public endpoint lacks. | `execute()` cannot be run against Atlantic today without self-hosting a bundler (`docs/BUNDLER.md`); that transport path is unproven. | The entered track is Preflight Guard / Monitor: simulation, explainability, and reconciliation need no bundler and run offline. The SDK requires explicit bundler/registry/paymaster configuration (no invented defaults) and states the constraint up front. |
| 7 | **Detector/monitor live feed unwired.** Monitor figures are a dated snapshot (pinned block 34,357,252, singleton-only), not a live feed; the dashboard live adapter has not been exercised against Atlantic; an `eth_getLogs` 10-block cap constrains log scanning. | Monitoring claims are snapshot claims; nobody should read them as current chain state. | The monitor fails closed under the log cap, demo/disconnected/unverified states can never render HEALTHY, and every metric carries provenance. Snapshot dates/blocks are printed with the figures. |
| 8 | **Agent/model audits only — no independent external audit.** Static analysis (slither/solhint) was not re-run in the audit phase (tools not installed); dependency-audit status is unknown (`npm audit` policy-blocked — unknown, not a pass). | Findings quality rests on in-repo audit work (42 findings in the elite-hardening pass, 34 fixed, 0 CRITICAL) without outside assurance. | Audit reports are in the repo with disputed items marked disputed (`FINAL_AUDIT_REPORT.md`, `SECURITY_REPORT.md`); test gates are exact and reproducible (Foundry 1,562/0/0, SDK 315/315, app 350/350, detector 377/377, monitor 38/38; CI 5 jobs incl. judge repro) — while stating plainly that a green suite is not a proof of absence of bugs. |
| 9 | **Timelock undeployed, no signers; single-operator interim.** Scripts are built; roles are not renounced. Key rotation remains the owner's outstanding action. | One operator key is a single point of compromise for admin actions. | Testnet scope, per-policy deposit bound (item 2), and fail-closed defaults limit what a compromised operator can reach; the interim state is disclosed rather than dressed as governance. |
| 10 | **Smaller disclosed residuals.** D-9 stranded residual 0.0406286 ether per unit (accepted, no rescue path); no screen-reader session run (WCAG 2.2 AA passes on contrast recomputation + keyboard checks only); rig pin is rehearsal-only evidence, not a live deployment pin; detector adversarial suite 80/85 with 5 documented expected-fail findings. | Each is bounded and known; none is silently absorbed into a headline claim. | Each is recorded with its source in `SUBMISSION_README.md`; expected-fail findings are documented as findings, not passes. |
| 11 | **Native willPay adapter deployed as a policy ledger; no live native sponsorship.** `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. This does **not** claim live native type-0x53 sponsorship through GasPass: payer registration and locked-balance funding in SponsorRegistry are organizer-gated (~200 PROS water level) and were not performed. ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`. Boundary checks 6/6 (Decision 0 exact-edge; 9 over-edge shortfall 100,000 wei; 8 at gasLimit 300,001; 9 zero-budget); consume remaining 0.02 -> 0.01985, settle(false) no refund. Deviation disclosed: first run stopped after deploy (estimate cap), resumed once with adjusted limit, no tx failed/resent. | No live native (type `0x53`) sponsorship is proven or claimed; Decision codes 1/2/3/4/6 are GasPass-local extensions, not observed upstream codes. | Presented strictly as Decision-parity evidence (`docs/NATIVE_WILLPAY_ADAPTER.md`); the entered track remains Preflight Guard / Monitor, and organizer-gated funding was not performed. |

## Submission-process items still open (not code limitations)

- Track confirmation (`Preflight Guard / Monitor (SDK or CLI)`
  recommended; deployed mechanism is ERC-4337, native willPay adapter
  deployed as a parity-only policy ledger) and the
  binding deadline/registration status are unconfirmed with the
  organisers; planning is conservative (ready Dec 15, submit by
  Dec 17 12:00 Dhaka). See `docs/submission/FINAL_FORM_DRAFT.md`.
- Hosted demo is live (https://nsarosh.github.io/gaspass/, read-only,
  LIVE read-only Atlantic RPC default; stream/trust UNCONFIGURED,
  detector/D2 unavailable live, RPC failure NOT CONNECTED/UNKNOWN);
  the demo video is a public GitHub Release asset. Nothing has been
  submitted yet; owner final go + live-form screenshot remain hard gates.

## Why submit this configuration anyway

Because what is claimed is exactly what is proven, and the unproven
parts are fenced off rather than implied: the guard/monitor layers
(simulation, explainability, wei-exact reconciliation) reproduce the
challenge's own boundary behaviour case-for-case
(`evidence/challenge-sponsor/KATA_EVIDENCE.md`), the settlement
accounting identity is exact to the wei on-chain, every suite is green
and re-runnable offline, and the dangerous surfaces (streams, maximal
QuotaEngine enforcement, bundler transport) are off, advisory, or
explicitly unclaimed in the submitted configuration. An evaluator can
verify each sentence of that from the repository alone
(`docs/EVALUATOR_CHECKLIST.md`).
