# GasPass UI/UX & Trust Architecture Overhaul — Audit and Plan (Phase 8.5.83)

Supplied direction: the user's 11-section world-class product UI/UX and trust
architecture brief (2026-12-11). All audit findings, design decisions, and
implementation in this phase are originated by the GasPass agents.

## Audit summary (coordinator, before changes)

Existing strengths to preserve: React+TypeScript hash-routed app; demo/live
adapter split that never fabricates live rows; honest DEMO labelling and
SourceBadge provenance on key metrics; computed I1; WCAG 2.2 AA pass;
235/235 app checks; verified Atlantic deployment evidence (commit 91998ce,
VerifyDeployment 24/0/0, live UserOps op2/op3); complete light mode;
responsive probe clean at 1440/768/390/320.

Critical trust defects found:

1. **Shell conflation (2A).** `StatusBar` renders one verification verdict.
   In demo mode it says "Unverified — do not treat as a confirmed
   deployment" while the banner below says a verified deployment exists.
   Both statements are locally true (demo data is unverified; a historical
   deployment was verified) but presented as one axis, so they read as a
   contradiction. Live RPC health, current configured-address checks, and
   historical deployment verification must be three separate indicators.
2. **Ad-hoc posture logic (2B).** Overview and Security Center each derive
   UNKNOWN/OPERATIONAL locally with slightly different rules, while the
   historical monitor snapshot says HEALTHY and a paymaster badge can say
   "not live" beside it. Snapshot health, current deployment health, and
   overall posture need one shared state model with definitions and
   evidence sources. HEALTHY must never be an overall verdict when any
   required input is unknown or disconnected.
3. **Provenance is partial (2C).** SourceBadge exists but is used on only a
   minority of metrics; snapshot age/block and last-sync are shown in some
   places and absent in others; demo values can still look like telemetry
   because they share the same card treatment as verified records.

Design/system findings:

4. Radius scale (10/14/20px) and repeated metric-card grids give a generic
   dashboard feel; hierarchy relies on cards rather than operational
   structure (ledgers, timelines, comparison panels, dense tables).
5. ~388 inline style objects across screens/components duplicate spacing
   and typography decisions outside the token system.
6. Charts exist (SVG, no dependency) but conventions (axis, legend,
   tooltip, provenance footer, empty state) are not uniform.
7. Navigation is coherent; mobile behavior is already probed clean, so
   responsive work is refinement (table usability, metric reorganization),
   not rescue.

## Prioritized plan

P0 — Trust architecture (S1): shared status model
(`HEALTHY / DEGRADED / CRITICAL / UNKNOWN / NOT CONNECTED`) with written
definitions and evidence sources; shell split into Environment (demo/live),
RPC connection, Current configured-address check, and Historical verified
deployment record (network, chain 688689, commit 91998ce, verification
result/source); provenance line component (source, snapshot block/age,
last sync, unavailable reason) adopted by metric components.

P0 — Design foundation (coordinator + S2): tighter radius scale, denser
operational surfaces, ledger/table-first layouts, restrained accent use,
typography/spacing tokens enforced, chart conventions documented in code.

P1 — Core pages (S2): Overview, Sponsorship, Policy Engine, Gas Streams,
Reservations, Transactions, Accounting, Analytics rebuilt with distinct
hierarchy per page; no copied card grid.

P1 — Security Center + remaining pages (S3): ops-style Security Center
(snapshot vs live feed unmistakable, event timeline, rejection breakdown,
fallback/storm analysis, spend-rate, attack replay), Trust & Reputation,
Sponsor Intelligence, Policy Optimizer, Developer Hub, Proof &
Verification; micro-interactions and responsive refinement.

P2 — QA: build/typecheck/tests, every route inspected, demo/live label
audit, evidence integrity, before/after screenshots (desktop/mobile,
dark/light), WCAG 2.2 AA maintained.

## Non-negotiables

Preserve all functionality, logic, integrations, and verified evidence.
No invented functionality, data, evidence, or guarantees. Owner decisions
stand (MED-1 B-1:1; QuotaEngine advisory-only). R-23 OPEN disclosed.
Detector/D2 live feed unwired; streams OFF — shown as unavailable, never
simulated as live. No submission/deployment/spending in this phase.
