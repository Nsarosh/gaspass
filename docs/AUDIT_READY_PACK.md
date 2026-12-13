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
  QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there, bundler transport local-shim + live self-hosted proven (bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool)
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
