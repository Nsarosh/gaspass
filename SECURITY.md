# Security policy

## Reporting a vulnerability — private channel

GitHub **Private Vulnerability Reporting is enabled** for this
repository (enabled and verified 2026-12-16). To report privately:
open the repository's **Security** tab and choose **Report a
vulnerability**. No security email is published; the GitHub private
report is the channel.

1. **Do not post exploit details, proof-of-concept code, private
   keys, seed phrases, API keys, or `.env` contents in a public
   issue** — or anywhere else public. Put reproduction detail only
   in the private report.
2. In the private report, name the component affected, the class of
   issue, and the potential impact.
3. If the issue involves live funds or an actively exploitable
   deployment, say so in the report title so it is triaged first.

## Scope and posture

- GasPass is a **testnet** system (Pharos Atlantic, chain 688689).
  The hosted dashboard is read-only: no wallet connect, no signing,
  no transactions. There is no mainnet deployment.
- Known open findings and accepted bounds are disclosed, not hidden:
  see `docs/LIMITATIONS.md` and `docs/THREAT_MODEL.md` (including
  R-23 CLOSED on the latched R-23 closure unit (streams ON there only;
  OPEN-but-unarmed on old units, residual on legacy/unlatched units),
  the MED-1 B-1:1 bound, and the detector adversarial
  expected-fail findings F3/F7).
- Custody is a **single operator key**: multisig/timelock are
  undeployed, no separate guardian is appointed on the live units,
  and there is no public ERC-4337 bundler on Atlantic.
- Agent/model audits in this repo are labelled as such; no
  independent external audit is claimed.
- If something looks wrong on a live unit, the operator procedure
  is `docs/INCIDENT_FREEZE_RUNBOOK.md` (existing freeze/pause
  controls only, per-rail scope stated, honest limits included).

## Supported versions

Only the current `main` branch. There are no maintained release
branches; fixes land on `main`.
