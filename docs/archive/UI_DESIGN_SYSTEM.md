# GasPass dashboard — design system

The current system is documented in
[`app/docs/DESIGN_SYSTEM.md`](../../app/docs/DESIGN_SYSTEM.md)
(royal blue + white full site; that file is the current record —
the Frost Blue palette described in earlier revisions of this
pointer is superseded history, not the current system).

This file previously described an earlier emerald palette
(`#0B1020` background, `#17C897` accent) that the dashboard no longer
uses; it was replaced with this pointer so there is one description of
the system, kept next to the code it describes. Tokens are in
`app/src/index.css`; `app/src/designSystem.test.ts` checks token
parity between themes, WCAG AA contrast, and the flat-surface rules.
