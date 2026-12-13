# Independent Agent Audit + Keyboard/Axe Audit — 2026-12-13 (Sergeant 3)

> **Honest scope — read this first.**
> This is an **independent agent audit**: a fresh agent session that
> did not write the code it reviewed, working from `origin/main`
> (`a0d74ed`) in its own worktree. It is **NOT an external audit** —
> no audit firm or unaffiliated human reviewer was involved, and no
> external-audit claim may be derived from it.
> The accessibility part is automated axe-core + a CDP keyboard
> probe. It is **NOT a real screen-reader session** — no NVDA, JAWS,
> or VoiceOver was run, and no screen-reader-tested claim may be
> derived from it. Both gaps remain open in `LIMITATIONS.md`.
> No deployment, no spending, no chain writes were performed.

## What was run

| Check | Command | Result |
|---|---|---|
| Axe-core, dark, demo | `npm --prefix app run audit:a11y` | 72 route/viewport checks (18 routes incl. 404 × 1440/390/360/320px), **0 violations, 0 overflow**, 2,944 incomplete nodes (undecided — see below) |
| Axe-core, light, demo | `node app/scripts/a11y-audit.mjs --light` | 72 route/viewport checks, **0 violations, 0 overflow**, 3,039 incomplete nodes |
| Keyboard navigation, all routes | `npm --prefix app run audit:keyboard` (new) | 18 routes, 37–69 Tab stops each, **0 findings** after fixes |
| App test battery | `npm --prefix app test` | exit 0 |
| App typecheck + build | `npm --prefix app run typecheck`, `run build` | exit 0 |
| Claims/security spot audit | grep + manual read (below) | 3 findings, all fixed |

Axe "incomplete" nodes are cases axe could not decide. They are
**not passes**. The audit script now prints them broken down by rule
with an example node so they cannot hide inside a single total:
light theme = `color-contrast` 2,979 (contrast over layered
backgrounds, e.g. `.banner > span`) + `aria-prohibited-attr` 60
(e.g. a generic child inside a `role="img"` chart container, whose
children are presentational). The token-level contrast table is the
manual evidence for the first; the second is undecided, not a
violation, and is recorded here rather than silently dropped.

## Findings and fixes

1. **Dangling ARIA IDREFs (keyboard probe, all routes).**
   `aria-controls` pointed at elements that do not exist while
   closed/unmounted: the global-search combobox
   (`global-search-results`), the status and overflow popovers, and
   every inactive tab's panel (`devhub-panel-*`, `proof-panel-*`,
   `security-panel-*` — only the selected panel is mounted). A screen
   reader resolving those references finds nothing. Axe did not flag
   this. **Fixed:** `aria-controls` is now emitted only when the
   controlled element is mounted (search open, popover open, tab
   selected) — `app/src/components/Layout.tsx`,
   `app/src/components/ui.tsx`. The string-matching gate in
   `uxA11yPerf.test.ts` was updated to the new form, same intent.
2. **README demo-currency contradiction (claims audit).** The
   "Demo video currency" paragraph still said the current demo is
   v7 with npm `gaspass-sdk` v0.1.5, contradicting the v8 / v0.1.29
   statements above it on the same page — a first-impression honesty
   bug. **Fixed** to v8 / v0.1.29 with recording-time-count wording.
3. **Stale accessibility doc.** `docs/ACCESSIBILITY_SR_CHECK.md` said
   axe-core is not a project dependency; it is (`axe-core` in
   `app/package.json`, `audit:a11y` script). **Fixed**, and the new
   keyboard audit is recorded there with the same not-a-screen-reader
   label.
4. **Reviewer first impression (owner request).** Added
   `docs/REVIEWER_MANUAL.md` — one-sitting reading order: 60-second
   and 5-minute paths, how to read the demo (LIVE vs DEMO vs
   UNKNOWN, recording-time counts, historical screenshots), proof in
   order of strength, limitations before scoring, and the honest
   audit/screen-reader labels up front. Linked from the README judge
   box, the README "finding your way around" line, and
   `docs/README.md`.

## Keyboard audit — what it verifies

New `app/scripts/keyboard-audit.mjs` (`npm run audit:keyboard`),
demo mode, headless Chrome over CDP, fresh document per route:

- First Tab stop is the skip link; Enter lands focus on
  `#main-content`. Full Tab traversal per route: no trap, no focus
  on hidden or unnamed elements, visible focus indicator on every
  stop (except `#main-content`, a programmatic destination), no
  positive `tabindex`, no duplicate ids, no dangling ARIA IDREFs,
  exactly one visible `h1`, route-named `document.title`.
- Route change moves focus to `#main-content` and retitles.
- Tablist APG keys: ArrowRight/ArrowLeft (wrap), Home, End move and
  select; roving tabindex holds exactly one `0`.
- `?` shortcuts dialog: focus enters, Tab is trapped, Escape closes
  and focus returns to the opener.
- Global-search combobox: ArrowDown sets `aria-activedescendant` to
  an existing `role="option"`; Escape collapses and keeps focus in
  the field.
- Mobile drawer (390px): Enter opens (`aria-expanded=true`), Escape
  closes.

Probe bugs found and fixed in the probe itself (not the app):
hash-only navigation left focus mid-page (fresh `?kb=` document per
route now); identical "Copy" buttons collided in the trap detector
(element-identity tracking now); CDP synthetic Enter needs
`text: '\r'` or Chrome fires no button click; wrapping back to the
first stop is the natural cycle in headless Chrome, not a trap; the
print-only Proof Report `h1` sits inside `aria-hidden` and is not a
second screen heading.

## Security / claims spot audit (agent, not external)

- No `dangerouslySetInnerHTML` / `innerHTML` / `eval` / `new Function`
  sinks in `app/src` or `sdk/src`; all `target="_blank"` links carry
  `rel="noreferrer"`.
- App holds no keys: no private-key/mnemonic handling (the only match
  is a Copilot guardrail regex refusing such requests). SDK signs
  only through a caller-supplied viem `WalletClient` and refuses raw
  private keys (`sdk/src/config.ts`).
- RPC URL handling rejects embedded credentials and remote plain
  http, and redacts to origin for display (`app/src/config.ts`) —
  provider keys in URL paths cannot leak into localStorage or error
  text through that path.
- Contracts: no `tx.origin`, `delegatecall`, or `selfdestruct` use
  outside a comment (grep-level check only — this is not a contract
  audit; the Slither triage in `STATIC_ANALYSIS_REPORT.md` remains
  the deeper record).
- Claims wording: "no independent external audit" and "no
  screen-reader session" labels are present and consistent across
  README, SECURITY.md, LIMITATIONS.md, SUBMISSION_README.md, FAQ,
  and the in-app judge guide. No "audited by", "WCAG certified", or
  "screen-reader tested" overclaim found. The one contradiction
  found was finding 2 above.

## Still open (unchanged)

- Independent external audit: **not done**.
- Real screen-reader session: **not done**.
- Axe incomplete nodes (2,944 dark) need manual contrast judgement
  over layered backgrounds; the token-level contrast table in
  `ACCESSIBILITY_REPORT.md` / `app/docs/DESIGN_SYSTEM.md` is the
  existing manual evidence.
