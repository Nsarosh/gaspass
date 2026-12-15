# Security policy

## Reporting a vulnerability — current state, stated plainly

**There is currently no private disclosure channel for this project.**
No security email is published, and GitHub Private Vulnerability
Reporting is **not** claimed here because it has not been verified as
enabled for this repository. This file exists so that state is
disclosed in the standard place, not so it can be mistaken for a
channel that does not exist.

Until the owner enables a private channel (GitHub Private
Vulnerability Reporting is the intended one), please:

1. **Do not post exploit details, proof-of-concept code, private
   keys, seed phrases, API keys, or `.env` contents in a public
   issue** — or anywhere else public.
2. Open a GitHub issue describing the impact at a high level only
   (component affected, class of issue, potential impact — no
   reproduction steps that would let a third party exploit it), and
   say you have details to share privately. The owner can arrange a
   private channel from there.
3. If the issue involves live funds or an actively exploitable
   deployment, say so in the issue title so it is triaged first.

This is a known limitation, tracked in `docs/THREAT_MODEL.md`
(T-14 and §5 item 8). It will be replaced with real private-reporting
instructions in the same commit that enables such a channel — not
before.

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
