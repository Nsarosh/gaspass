# Audit-Ready Pack — GasPass

Purpose: everything an independent reviewer needs to audit GasPass efficiently.
**No external audit has been performed.** Internal/agent reviews, static
analysis, and adversarial tests are labelled as such everywhere; nothing here
claims third-party assurance.

## Scope

- Contracts: `contracts/` (paymaster, registry, ScopedAuthorization,
  QuotaEngine, defender/controller, reservation, native willPay adapters).
- SDK: `sdk/src/` including agent-scoped sponsorship workflow
  (`docs/AGENT_SCOPED_SPONSORSHIP.md`).
- App: `app/src/` read-only dashboard (no wallet/signing surface).
- Detector/monitor/intelligence: `detector/`.

## Deployed units (Pharos Atlantic, chain 688689)

Authoritative records in `deployments/`:
`atlantic-testnet.json` (singleton + unit), `atlantic-scoped-proof-unit.json`,
`atlantic-full-stack-unit.json`. EntryPoint v0.7.0
`0x0000000071727De22E5E9d8BAf0edAc6f37da032`. Streams OFF in all units.

## Trust boundaries & known limitations

- `docs/THREAT_MODEL.md` (STRIDE + attack trees), `docs/LIMITATIONS.md`
  (numbered, honest: R-23 CLOSED on the closure unit only, OPEN-but-unarmed on old units with streams OFF, MED-1 B-1:1 accepted,
  QuotaEngine maximal fixed in-repo/not deployed, bundler transport local-shim-proven
  proven only, native willPay live sponsorship organizer-gated).
- `docs/STATIC_ANALYSIS_REPORT.md` — Slither 0.11.6 triage, dependency-audit
  status unverified (npm audit 403 in this environment).
- `SECURITY.md` — disclosure policy as published in repo.

## Reproduce

```bash
./judge-repro.sh
forge test
npm --prefix sdk test && npm --prefix sdk run typecheck
npm --prefix app test && npm --prefix app run typecheck
python3 -m unittest discover -s detector/tests
```

Evidence index: `EVIDENCE_PACK_INDEX.md`. ChallengeSponsor kata evidence:
`evidence/challenge-sponsor/KATA_EVIDENCE.md`. Live UserOp and deployment
evidence under `evidence/`.
