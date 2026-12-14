# GasPass dashboard — design system

The current system is documented in
[`app/docs/DESIGN_SYSTEM.md`]../../app/docs/DESIGN_SYSTEM.md): Frost Blue
(`#4BC4DE`) on deep graphite, flat surfaces separated by hairline
rules, serif page titles, sentence-case labels, tabular figures with
provenance, squared state tags, and no gradients, glass or glow.

This file previously described an earlier emerald palette
(`#0B1020` background, `#17C897` accent) that the dashboard no longer
uses; it was replaced with this pointer so there is one description of
the system, kept next to the code it describes. Tokens are in
`app/src/index.css`; `app/src/designSystem.test.ts` checks token
parity between themes, WCAG AA contrast, and the flat-surface rules.
