# Analytics top-1 — S3 QA baseline (before redesign)

Base: `27a6ee2` (Palette-2 Midnight Navy + Cyan). Branch: `analytics-top1-s3-qa`.
Harness: `app/scripts/analytics-qa.mjs` (CDP, no new dependency; serves `app/dist`).

## Baseline gates (coordinator: rerun all after integration)

```sh
npm --prefix app ci
npm --prefix app run typecheck          # PASS at baseline
npm --prefix app run build              # PASS (index 187.16 kB / gzip 55.98 kB)
npm --prefix app test                   # PASS: 27 suites, 1,588 checks, 0 failed
node app/scripts/analytics-qa.mjs --shots docs/screenshots/analytics-top1/after
CHROME_PATH=<chrome> node app/scripts/a11y-audit.mjs --routes analytics --widths 1440,390,320 --shots docs/screenshots/analytics-top1/after
CHROME_PATH=<chrome> node app/scripts/a11y-audit.mjs --light --routes analytics --widths 1440,390
```

Baseline axe (WCAG 2.2 AA tags): dark 1440/390/320 = 0 violations, 0 overflow
(178 incomplete nodes — undecided, not passes); light 1440/390 = 0 violations,
0 overflow (138 incomplete). Console: demo = clean; live dead-RPC = only the
expected `ERR_UNSAFE_PORT https://127.0.0.1:9/` resource errors (4 retries),
no JS exceptions. Keyboard: 7/14-day segmented control is focusable, Enter
activates, focus outline solid 2px. Nav: primary nav is buttons (not links);
Analytics + Overview present.

## Number verification (displayed vs source, all exact at baseline)

Source: `app/src/data/liveEvidence.ts` (`LIVE_OPS`, `accountingTotals()`,
`MONITOR_SNAPSHOT`), recomputed independently:

| Displayed | Derivation | Verdict |
|---|---|---|
| Realised 2,536,130 gwei, 69.4% | 677,057+644,597+534,051+680,425; /3,655,379 = 69.38% | exact |
| Unspent 1,119,249 gwei, 30.6% | 241,184+256,574+378,071+243,420; = 30.62% | exact |
| Settled total 3,655,379 gwei | 918,241+901,171+912,122+923,845; realised+unspent = settled | exact (I1) |
| Heatmap 26,618 blocks / 14 buckets / 3 tx | 34,357,247−34,330,630+1 = 26,618; bucket 1,902; op1+op2+op3 all in final bucket | exact |
| Worst-case 1,170,000 gwei ×5 | per-op `worstCaseGwei` | exact |
| Demo 14d: 145.2 PHRS, 607 tx, 18 rejected 2.9%, avg 10.3714 | demoAdapter series sums; 18/625 = 2.88% | exact |
| Demo 7d: 85.9 PHRS, 348 tx, 9 rejected 2.5%, avg 12.2714 | last-7 slice; 9/357 = 2.52% | exact |

States verified by harness (43/43 assertions): demo desktop, 7-day toggle,
demo mobile 390 (no overflow), live + dead RPC (`https://127.0.0.1:9`) →
"No utilization history available" + no-indexer reason, **no invented demo
KPI**, UNKNOWN/NOT CONNECTED posture, evidence panels unchanged and exact.
Empty-chart guards exist in code (`SpendBars`, `DonutChart`, `EventHeatmap`,
`CostComparisonChart` render explicit empty states) but are not reachable
from this route's UI — redesign must keep them.

## Before screenshots (`before/`)

- `before-demo-desktop-full.png` (1430×3422), `before-demo-desktop-7days-full.png`
- `before-demo-mobile-full.png` (390×4921)
- `before-live-deadrpc-desktop-full.png` (1430×2226)
- axe viewport shots: `analytics-w{1440,390,320}-dark-demo.png`,
  `analytics-w{1440,390}-light-demo.png`

## Issues found, prioritised (fix before ship)

### P1 — correctness / legibility
1. **Cost-comparison labels collide.** Every bar carries a 7-digit label
   (1,170,000 ×5, 918,241, …) at 11px in a 560-wide viewBox squeezed into a
   half-width card: labels overlap neighbours, the "gwei per op" caption is
   overprinted, the top gridline tick duplicates the bar labels. Exact values
   belong in annotation/table, not on every bar.
2. **Heatmap final cell is pink/red, legend says cyan "1+ events".** Severity
   turns the bucket critical because op1 reverted inside it, but the legend
   never explains red, and 2 successes + 1 revert read as pure failure.
   13 giant empty square cells, no per-bucket block axis; the story
   (26,618 blocks, 3 tx, 75 blocks apart) is buried in a paragraph below.
3. **Donut centre label overflows the ring** ("3,655,379 gwei" touches both
   arcs) and the legend prints each exact number twice
   ("Realised cost 2,536,130 (69.4%) — 2,536,130 gwei").
4. **Stale/ambiguous copy.** Banner: "the 5 verified live UserOps" (4 included
   + 1 reverted — say so); heatmap paragraph explains op4 being outside the
   window but omits op5 (block 34,440,348, also outside); in live mode the
   banner still says "The utilization series above is demo sample data (or
   unavailable live…)". `op5-full-stack` label is not shortened like op1–op4.
5. **False precision:** avg daily spend "10.3714 PHRS" beside "145.2 PHRS";
   half-gridline label "9.05" clipped/overlapping the last bar; max label
   "18.1" duplicated by the top gridline tick.

### P2 — AI-template tells (owner override: defects, not taste)
6. **Symmetric card grid everywhere:** 4 equal KPI cards, 2 equal evidence
   cards, full-width table card, full-width heatmap card — no editorial
   asymmetry, no lead story. The measured evidence (the only real data) sits
   below ~2,000px of demo sample data and a 14-row table duplicating the chart.
7. **Generic KPI cards:** label / big number / sub, equal weight for spend vs
   rejected count; provenance note only on card 1 unbalances the row.
8. **Decorative chart:** unlabelled sparkline floats beside the range toggle,
   duplicating the bar chart directly below it — no axis, no annotation.
9. **Weak hierarchy/typography:** H1 "ANALYTICS" duplicated in topbar + page;
   every card title is uppercase letterspaced with an uppercase subtitle, so
   nothing leads; topbar eyebrow truncates ("GASPASS — INSIGH_"); three stacked
   demo banners + query bar push the first KPI below the fold on mobile.
10. **Uniform chrome:** same rounded navy card + border + cyan accent rule on
    every panel; donut card is mostly empty space (chart top-left, legend far
    below) because the symmetric grid forces equal heights. (Honest note: no
    gradients or glassmorphism/backdrop-blur in `index.css` — the template
    feel comes from layout symmetry and uniform cards, not those effects.)
11. **Live empty state** is a card nested in a card with a large void and no
    next step; it should hand over to the evidence story below it.

### P3 — a11y / interaction depth (axe is clean; these are beyond axe)
12. Chart values are hover-`title`-only for bars/heatmap cells (not keyboard
    reachable); mitigation today is the table (spend) — cost/heatmap exact
    values have no table equivalent. Donut `aria-label` is only the centre
    total; segment values rely on legend text (acceptable, keep in redesign).
13. Rejection counts are invisible in the spend chart except in tooltips,
    despite the subtitle promising them.

## Post-integration checklist for coordinator

- [ ] All baseline gates above green; analytics-qa 43/43 (update pins only if
      demo data intentionally changed — evidence pins must never change).
- [ ] After screenshots same names under `after/`; diff against `before/`.
- [ ] Exact numbers still visible (not tooltip-only): 2,536,130 / 69.4%,
      1,119,249 / 30.6%, 3,655,379, 26,618 / 14 / 3.
- [ ] Live dead-RPC + live working-RPC both show empty history, no demo leak.
- [ ] 320px no overflow; keyboard-only pass (toggle, nav, disclosures);
      console clean in demo.
- [ ] Template-tell review: asymmetric lead, annotated charts, no decorative
      sparkline, hierarchy a judge can scan in 10 seconds.
