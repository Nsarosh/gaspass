/** Hand-rolled SVG charts — no chart dependency. Colors come from the
 * design tokens via currentColor / CSS variables.
 *
 * Chart conventions (Phase 8.5.83, Sergeant 3) — every chart here:
 * - renders ONLY the data it is given; an empty series is an explicit
 *   empty state, never invented values and never a blank hole;
 * - labels its axes (unit in the axis caption, max tick on the value
 *   axis, baseline drawn) and carries an aria-label summary plus a
 *   per-point aria-label (exact values also live in the caller's
 *   ChartCard table view — tooltips are never the only copy);
 * - shows a legend whenever more than one series/segment is plotted;
 * - accepts an optional `provenance` footer (trust.ts model) so sample
 *   data, records, and on-chain reads are never visually identical;
 * - formats numbers with formatChartNumber (en-US grouping, trimmed
 *   decimals) and scales responsively (viewBox + width 100%).
 * Decorative charts are not added: if the data does not support a
 * chart, the caller renders the empty/unavailable state instead. */
import { formatEtherExact } from '../hex';
import type { ReactNode } from 'react';
import { shortDateLabel } from '../format';
import type { Provenance } from '../trust';
import { ProvenanceLine } from './TrustStatus';
import { sparklinePoints } from '../tableTools';

/** Consistent chart number formatting: grouped, ≤2 decimals, no
 *  trailing zeros. Non-finite values render as an em dash. */
export function formatChartNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Provenance footer under a chart (source kind + detail/age/reason). */
/** Polish-S2: wide SVG charts keep readable label size on phones by
 *  scrolling sideways inside their card instead of shrinking 11px
 *  axis text to ~6px. Desktop layout is unchanged (see .chart-scroll
 *  in index.css); the hint line only appears on narrow screens. */
export function ChartScroll({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="chart-scroll" tabIndex={0} role="region" aria-label="Chart (scrollable)">{children}</div>
      <p className="chart-scroll-hint" aria-hidden="true">Scroll sideways to read every label →</p>
    </>
  );
}

/** Halo so axis tick labels stay readable over gridlines/bars. */
export const axisHalo = {
  paintOrder: 'stroke',
  stroke: 'var(--surface)',
  strokeWidth: 3,
  strokeLinejoin: 'round',
} as const;

export function ChartProvenance({ provenance }: { provenance?: Provenance }) {
  if (!provenance) return null;
  return <ProvenanceLine provenance={provenance} />;
}

/** Donut showing used vs remaining of a total (wei). */
export function BudgetDonut({
  total,
  spent,
  size = 148,
  provenance,
}: {
  total: bigint;
  spent: bigint;
  size?: number;
  provenance?: Provenance;
}) {
  const unlimited = total === 2n ** 256n - 1n;
  const pct = unlimited ? 0 : total === 0n ? 0 : Number((spent * 10000n) / total) / 100;
  const r = 58;
  const c = 2 * Math.PI * r;
  const usedLen = (c * Math.min(100, pct)) / 100;
  return (
    <div>
    <svg width={size} height={size} viewBox="0 0 148 148" role="img" aria-label={unlimited ? 'Unlimited budget' : `${pct.toFixed(1)} percent of budget spent`}>
      <circle cx="74" cy="74" r={r} fill="none" stroke="var(--chart-track)" strokeWidth="13" />
      <circle
        cx="74" cy="74" r={r} fill="none"
        stroke={pct > 90 ? 'var(--danger)' : pct > 70 ? 'var(--chart-sky)' : 'var(--chart-blue)'}
        strokeWidth="13" strokeLinecap="round"
        strokeDasharray={`${usedLen} ${c}`}
        transform="rotate(-90 74 74)"
      />
      <text x="74" y="70" textAnchor="middle" fill="var(--text)" fontSize="21" fontWeight="650" fontFamily="inherit">
        {unlimited ? '∞' : `${pct.toFixed(0)}%`}
      </text>
      <text x="74" y="90" textAnchor="middle" fill="var(--text-muted)" fontSize="11.5" fontFamily="inherit">
        {unlimited ? 'unlimited' : 'spent'}
      </text>
    </svg>
    {!unlimited && total > 0n ? (
      <div className="chart-legend" style={{ justifyContent: 'center', marginTop: 4 }}>
        <span><i style={{ background: pct > 90 ? 'var(--danger)' : pct > 70 ? 'var(--chart-sky)' : 'var(--chart-blue)' }} />Spent {pct.toFixed(1)}%</span>
        <span><i style={{ background: 'var(--chart-track)' }} />Remaining {(100 - pct).toFixed(1)}%</span>
      </div>
    ) : null}
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

export interface BarPoint {
  label: string;
  value: number; // PHRS, for bar height
  secondary?: number; // rejected count, shown in tooltip/title
  txCount?: number;
}

/** Vertical bar chart for daily spend. */
export function SpendBars({ points, height = 168, provenance, yLabel = 'PHRS spent per day' }: { points: BarPoint[]; height?: number; provenance?: Provenance; yLabel?: string }) {
  // N13: empty guard matching BarChart/LineChart in this file.
  if (points.length === 0) return <ChartEmpty title="No spending history" body="No daily spend points are available for this query." />;
  const max = Math.max(1, ...points.map((p) => (Number.isFinite(p.value) ? Math.max(0, p.value) : 0)));
  const w = 560;
  const h = height;
  const padB = 22;
  const padT = 32;
  const gap = 6;
  const bw = (w - gap * (points.length - 1)) / points.length;
  return (
    <div>
    <ChartScroll>
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`Daily sponsor spend (${yLabel}), max ${formatChartNumber(max)} PHRS`}
      style={{ display: 'block', height: 'auto' }}
    >
      <text x="0" y="11" fill="var(--text-muted)" fontSize="11.5" fontWeight="600">{yLabel} · bar = one day</text>
      {/* Value gridlines at max / half-max so bar heights read
          against a scale, not just each other. */}
      {[1, 0.5].map((f) => {
        const gy = h - padB - (h - padB - padT) * f;
        return (
          <g key={f}>
            <line x1="0" y1={gy} x2={w} y2={gy} stroke="var(--border)" strokeWidth="1" strokeDasharray={f === 1 ? undefined : '3 3'} />
            {/* Tick labels sit at the left with a halo: at the right
                edge they collided with the tallest bar's value. */}
            <text x="2" y={gy - 4} fill="var(--text-muted)" fontSize="11" style={axisHalo}>
              {formatChartNumber(max * f)}
            </text>
          </g>
        );
      })}
      <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border-strong)" strokeWidth="1" />
      {points.map((p, i) => {
        const v = Number.isFinite(p.value) ? Math.max(0, p.value) : 0;
        const barH = v > 0 ? Math.max(2, ((h - padB - padT) * v) / max) : 0;
        const x = i * (bw + gap);
        const y = h - padB - barH;
        const isMax = v === max && v > 0;
        return (
          // No aria-label on <g>/<circle> children: axe
          // aria-prohibited-attr (Round 5 S2 audit) — a bare SVG
          // child has no role that permits naming, and the parent
          // svg role="img" already carries the summary. Exact
          // values remain in the legend / ChartCard table view;
          // <title> gives sighted hover the same figures.
          <g key={p.label}>
            <title>{`${p.label}: ${formatChartNumber(v)} PHRS${p.txCount !== undefined ? ` · ${p.txCount} tx` : ''}${p.secondary !== undefined ? ` · ${p.secondary} rejected` : ''}`}</title>
            {v > 0 ? (
              <rect x={x} y={y} width={bw} height={barH} rx={2} fill="var(--chart-blue)" opacity={isMax ? 1 : 0.72} />
            ) : (
              /* A real zero day is a baseline tick, not a fake bar. */
              <rect x={x} y={h - padB - 2} width={bw} height={2} fill="var(--border-strong)" />
            )}
            {isMax ? (
              <text x={Math.min(w - 24, Math.max(24, x + bw / 2))} y={y - 5} textAnchor="middle" fill="var(--text)" fontSize="11.5" fontWeight="650" style={axisHalo}>
                {formatChartNumber(v)}
              </text>
            ) : null}
            <text x={x + bw / 2} y={h - 6} textAnchor="middle" fill="var(--text-muted)" fontSize="11.5">
              {shortDateLabel(p.label)}
            </text>
          </g>
        );
      })}
    </svg>
    </ChartScroll>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/**
 * Sparkline (§10.2): 1.5px line, flat 10% area fill, end dot,
 * sign-coloured (last vs first). Fewer than two finite points
 * renders '—' (insufficient data) — never a flat fake line and
 * never a full empty-state box inside a table row / card head.
 */
export function Sparkline({ values, width = 220, height = 44, provenance, label = 'Spend trend', unit = 'PHRS' }: { values: number[]; width?: number; height?: number; provenance?: Provenance; label?: string; unit?: string }) {
  const sp = sparklinePoints(values, width, height, 3);
  if (!sp) {
    return (
      <span className="spark-none" role="img" aria-label={`${label}: insufficient data — fewer than two points, no trend drawn`}>
        —<span className="sr-inline"> insufficient data</span>
      </span>
    );
  }
  const up = values[values.length - 1] >= values[0];
  const color = up ? 'var(--success)' : 'var(--danger)';
  const area = `${sp.points} ${sp.lastX.toFixed(1)},${height - 1} 3,${height - 1}`;
  return (
    <span className="sparkline-wrap">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${values.length} points, min ${formatChartNumber(sp.min)}, max ${formatChartNumber(sp.max)}, latest ${formatChartNumber(values[values.length - 1])} ${unit}`} style={{ display: 'block', maxWidth: '100%' }}>
        <title>{`${label}: latest ${formatChartNumber(values[values.length - 1])} ${unit} · range ${formatChartNumber(sp.min)}–${formatChartNumber(sp.max)} ${unit} · ${values.length} points`}</title>
        <polygon points={area} fill={color} opacity={0.1} stroke="none" />
        <polyline points={sp.points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={sp.lastX} cy={sp.lastY} r="2.5" fill={color} />
      </svg>
      <ChartProvenance provenance={provenance} />
    </span>
  );
}

export function phrs(value: bigint): number {
  return Number(formatEtherExact(value));
}

/* ------------------------------------------------------------------ */
/* Phase 8.5.79 (Sergeant 2) — advanced visualizations.               */
/*                                                                      */
/* Hand-rolled SVG/CSS only — the app has no chart library dependency   */
/* and none is added. Every chart renders ONLY the data it is given:    */
/* an empty series renders an explicit empty state, never invented      */
/* values, and a stale/snapshot series must be labelled stale by the    */
/* caller (see `ChartStaleNote`). Colors come from the design tokens.   */
/* ------------------------------------------------------------------ */

/** Small muted note for a chart whose data is a snapshot, not live. */
export function ChartStaleNote({ children }: { children: ReactNode }) {
  return <p className="freshness-stale text-125 mt-4">{children}</p>;
}

/** Explicit empty state for a chart with no data points. */
export function ChartEmpty({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty" role="status">
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

/** Circular gauge: a fraction (0–1) of a ring, with a centre label. */
export function CircularGauge({
  fraction,
  centerLabel,
  centerSub,
  size = 148,
  tone,
  ariaLabel,
  provenance,
}: {
  fraction: number;
  centerLabel: string;
  centerSub?: string;
  size?: number;
  tone?: 'brand' | 'success' | 'warning' | 'danger';
  ariaLabel?: string;
  provenance?: Provenance;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const r = 58;
  const c = 2 * Math.PI * r;
  const color =
    tone === 'success'
      ? 'var(--success)'
      : tone === 'warning'
        ? 'var(--warning)'
        : tone === 'danger'
          ? 'var(--danger)'
          : 'var(--chart-blue)';
  return (
    <div>
    <svg
      width={size}
      height={size}
      viewBox="0 0 148 148"
      role="img"
      aria-label={ariaLabel ?? `${(pct * 100).toFixed(1)} percent`}
      style={{ display: 'block' }}
    >
      <circle cx="74" cy="74" r={r} fill="none" stroke="var(--chart-track)" strokeWidth="13" />
      <circle
        cx="74" cy="74" r={r} fill="none"
        stroke={color} strokeWidth="13" strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`}
        transform="rotate(-90 74 74)"
      />
      <text x="74" y="70" textAnchor="middle" fill="var(--text)" fontSize={centerLabel.length > 7 ? 16 : centerLabel.length > 5 ? 18 : 21} fontWeight="650" fontFamily="inherit">
        {centerLabel}
      </text>
      {centerSub ? (
        <text x="74" y="90" textAnchor="middle" fill="var(--text-muted)" fontSize="11.5" fontFamily="inherit">
          {centerSub}
        </text>
      ) : null}
      {/* Ring scale anchors: empty vs full, so the arc reads at a glance. */}
      <text x="74" y="16" textAnchor="middle" fill="var(--text-muted)" fontSize="10.5" fontFamily="inherit">full</text>
      <text x="74" y="142" textAnchor="middle" fill="var(--text-muted)" fontSize="10.5" fontFamily="inherit">0</text>
    </svg>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/** Horizontal quota meter: used vs remaining of a total (0–1 fraction). */
export function LinearQuotaMeter({
  fraction,
  label,
  tone,
}: {
  fraction: number;
  label: string;
  tone?: 'success' | 'warning' | 'danger' | '';
}) {
  const pct = Math.max(0, Math.min(100, (Number.isFinite(fraction) ? fraction : 0) * 100));
  return (
    <div>
      <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <span className="secondary" style={{ fontSize: 12.5 }}>{label}</span>
        <span className="num" style={{ fontSize: 12.5 }}>{pct.toFixed(1)}%</span>
      </div>
      <div className={`progress ${tone ?? ''}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="row-flex muted" style={{ justifyContent: 'space-between', marginTop: 4, fontSize: 11.5 }}>
        <span>0%</span>
        <span>{(100 - pct).toFixed(1)}% remaining</span>
        <span>100% (limit)</span>
      </div>
    </div>
  );
}

export interface ChartSegment {
  label: string;
  value: number;
  color: string; // CSS color / var(--…)
  detail?: string;
}

/** Segment values sanitized once for total AND rendering: a NaN /
 *  negative / infinite segment must not reach aria-labels, legends
 *  or stroke geometry as "NaN%" while the total silently excludes
 *  it. Non-finite or negative values chart as 0. */
function sanitizeChartSegments(segments: ChartSegment[]): ChartSegment[] {
  return segments.map((s) => ({
    ...s,
    value: Number.isFinite(s.value) ? Math.max(0, s.value) : 0,
  }));
}

/** Multi-segment donut with a centre label and a legend. */
export function DonutChart({
  segments,
  size = 168,
  centerLabel,
  centerSub,
  emptyTitle = 'No data to chart',
  emptyBody = 'This chart has no data points — nothing is plotted rather than invented values.',
  provenance,
}: {
  segments: ChartSegment[];
  size?: number;
  centerLabel: string;
  centerSub?: string;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
}) {
  const usable = sanitizeChartSegments(segments);
  const total = usable.reduce((a, s) => a + s.value, 0);
  if (usable.length === 0 || total <= 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  const r = 62;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div>
    <div className="row-flex" style={{ alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
      <svg width={size} height={size} viewBox="0 0 168 168" role="img" aria-label={`${centerLabel}${centerSub ? ` ${centerSub}` : ''}: ${usable.map((seg) => `${seg.label} ${((seg.value / total) * 100).toFixed(1)} percent`).join(', ')}`} style={{ flex: 'none', maxWidth: '100%', height: 'auto' }}>
        <circle cx="84" cy="84" r={r} fill="none" stroke="var(--chart-track)" strokeWidth="16" />
        {usable.map((s) => {
          const len = (c * s.value) / total;
          const el = (
            <circle
              key={s.label}
              cx="84" cy="84" r={r} fill="none"
              stroke={s.color} strokeWidth="16"
              strokeDasharray={`${Math.max(0, len - 2)} ${c - Math.max(0, len - 2)}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 84 84)"
            />
          );
          offset += len;
          return el;
        })}
        <text x="84" y="82" textAnchor="middle" fill="var(--text)" fontSize={centerLabel.length > 12 ? 13 : centerLabel.length > 9 ? 15 : 17} fontWeight="650" fontFamily="inherit">
          {centerLabel}
        </text>
        {centerSub ? (
          <text x="84" y="100" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontFamily="inherit">
            {centerSub}
          </text>
        ) : null}
      </svg>
      <ul className="list-plain" style={{ fontSize: 13, margin: 0 }}>
        {usable.map((s) => (
          <li key={s.label} style={{ marginBottom: 6 }}>
            <span
              aria-hidden="true"
              style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: s.color, marginRight: 8 }}
            />
            <strong>{s.label}</strong>{' '}
            <span className="num">{formatChartNumber(s.value)}</span>
            <span className="muted"> ({((s.value / total) * 100).toFixed(1)}%)</span>
            {s.detail ? <span className="secondary"> — {s.detail}</span> : null}
          </li>
        ))}
      </ul>
    </div>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/** Horizontal 100% stacked bar: parts of one total, with a legend. */
export function StackedBudgetChart({
  segments,
  totalLabel,
  emptyTitle = 'No data to chart',
  emptyBody = 'This chart has no data points — nothing is plotted rather than invented values.',
  provenance,
}: {
  segments: ChartSegment[];
  totalLabel: string;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
}) {
  const usable = sanitizeChartSegments(segments);
  const total = usable.reduce((a, s) => a + s.value, 0);
  if (usable.length === 0 || total <= 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  return (
    <div>
      <div
        role="img"
        aria-label={usable.map((s) => `${s.label} ${s.value.toLocaleString('en-US')}`).join(', ')}
        style={{ display: 'flex', height: 26, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }}
      >
        {usable.map((s) => {
          const share = (s.value / total) * 100;
          return (
          <div
            key={s.label}
            title={`${s.label}: ${s.value.toLocaleString('en-US')} (${share.toFixed(1)}%)${s.detail ? ` — ${s.detail}` : ''}`}
            style={{ width: `${share}%`, background: s.color, minWidth: s.value > 0 ? 2 : 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
          >
            {share >= 14 ? (
              <span style={{ background: 'var(--surface)', color: 'var(--text)', borderRadius: 999, padding: '0 7px', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', lineHeight: '18px' }}>{share.toFixed(1)}%</span>
            ) : null}
          </div>
          );
        })}
      </div>
      <div className="row-flex" style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <span className="muted" style={{ fontSize: 12 }}>{totalLabel}</span>
        <span className="num" style={{ fontSize: 12.5 }}>Total {total.toLocaleString('en-US')}</span>
      </div>
      <ul className="list-plain" style={{ fontSize: 13, marginTop: 10, marginBottom: 0 }}>
        {usable.map((s) => (
          <li key={s.label} style={{ marginBottom: 4 }}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: s.color, marginRight: 8 }} />
            <strong>{s.label}</strong>{' '}
            <span className="num">{formatChartNumber(s.value)}</span>
            <span className="muted"> ({((s.value / total) * 100).toFixed(1)}%)</span>
            {s.detail ? <span className="secondary"> — {s.detail}</span> : null}
          </li>
        ))}
      </ul>
      <ChartProvenance provenance={provenance} />
    </div>
  );
}

export interface LinePoint {
  label: string;
  value: number;
}

/** Generic SVG line chart with dots, value labels, and an empty state. */
export function LineChart({
  points,
  height = 180,
  ariaLabel,
  emptyTitle = 'No data to chart',
  emptyBody = 'This chart has no data points — nothing is plotted rather than invented values.',
  provenance,
  yLabel,
}: {
  points: LinePoint[];
  height?: number;
  ariaLabel?: string;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
  /** Value-axis unit caption, e.g. "PHRS per day". */
  yLabel?: string;
}) {
  if (points.length === 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  const w = 560;
  const h = height;
  const padL = 8;
  const padR = 8;
  const padT = 28;
  const padB = 24;
  const values = points.map((p) => (Number.isFinite(p.value) ? p.value : 0));
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const x = (i: number) => padL + (i * (w - padL - padR)) / Math.max(1, points.length - 1);
  const y = (v: number) => padT + (1 - ((Number.isFinite(v) ? v : 0) - min) / range) * (h - padT - padB);
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const maxIdx = values.indexOf(max);
  return (
    <div>
    <ChartScroll>
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={ariaLabel ?? `Line chart${yLabel ? ` (${yLabel})` : ''}, max ${formatChartNumber(max)}`} style={{ display: 'block' }}>
      {[max, min + range / 2, min].map((tick) => (
        <g key={tick}>
          <line x1={padL} y1={y(tick)} x2={w - padR} y2={y(tick)} stroke="var(--border)" strokeWidth="1" strokeDasharray={tick === min ? undefined : '3 3'} />
          <text x={padL + 2} y={y(tick) - 4} fill="var(--text-muted)" fontSize="11" style={axisHalo}>{formatChartNumber(tick)}</text>
        </g>
      ))}
      <polyline points={line} fill="none" stroke="var(--chart-blue)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <g key={`${p.label}-${i}`}>
          <title>{`${p.label}: ${formatChartNumber(p.value)}${yLabel ? ` (${yLabel})` : ''}`}</title>
          <circle cx={x(i)} cy={y(p.value)} r={i === maxIdx ? 4.5 : 3.5} fill="var(--chart-blue)" stroke="var(--v3-panel)" strokeWidth="1.5" />
          {i === maxIdx ? (
            <text x={Math.min(w - 30, Math.max(30, x(i)))} y={y(p.value) - 9} textAnchor="middle" fill="var(--text)" fontSize="11.5" fontWeight="650" style={axisHalo}>
              max {formatChartNumber(max)}
            </text>
          ) : null}
          {/* Thin x labels when crowded; every point keeps its tooltip. */}
          {points.length <= 12 || i % Math.ceil(points.length / 12) === 0 || i === points.length - 1 ? (
            <text x={x(i)} y={h - 7} textAnchor="middle" fill="var(--text-muted)" fontSize="11.5">
              {p.label}
            </text>
          ) : null}
        </g>
      ))}
      <text x={padL} y="11" fill="var(--text-muted)" fontSize="11.5" fontWeight="600">
        {yLabel ?? 'Value'}
      </text>
    </svg>
    </ChartScroll>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

export interface GenericBarPoint {
  label: string;
  value: number;
  color?: string;
  title?: string;
}

/** Generic vertical bar chart with value labels and an empty state. */
export function BarChart({
  points,
  height = 180,
  ariaLabel,
  valueSuffix = '',
  emptyTitle = 'No data to chart',
  emptyBody = 'This chart has no data points — nothing is plotted rather than invented values.',
  provenance,
  yLabel,
}: {
  points: GenericBarPoint[];
  height?: number;
  ariaLabel?: string;
  valueSuffix?: string;
  emptyTitle?: string;
  emptyBody?: string;
  provenance?: Provenance;
  yLabel?: string;
}) {
  if (points.length === 0) return <ChartEmpty title={emptyTitle} body={emptyBody} />;
  const max = Math.max(1, ...points.map((p) => (Number.isFinite(p.value) ? Math.max(0, p.value) : 0)));
  const w = 560;
  const h = height;
  const padB = 24;
  const padT = 34;
  const gap = 10;
  const bw = Math.min(72, (w - gap * (points.length - 1)) / points.length);
  const totalW = bw * points.length + gap * (points.length - 1);
  const x0 = (w - totalW) / 2;
  return (
    <div>
    <ChartScroll>
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={ariaLabel ?? `Bar chart${yLabel ? ` (${yLabel})` : ''}, max ${formatChartNumber(max)}${valueSuffix}`} style={{ display: 'block' }}>
      {yLabel ? <text x="0" y="11" fill="var(--text-muted)" fontSize="11.5" fontWeight="600">{yLabel}</text> : null}
      {[1, 0.5].map((f) => {
        const gy = h - padB - (h - padB - padT) * f;
        return (
          <g key={f}>
            <line x1="0" y1={gy} x2={w} y2={gy} stroke="var(--border)" strokeWidth="1" strokeDasharray={f === 1 ? undefined : '3 3'} />
            <text x="2" y={gy - 4} fill="var(--text-muted)" fontSize="11" style={axisHalo}>{formatChartNumber(max * f)}{valueSuffix}</text>
          </g>
        );
      })}
      <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border-strong)" strokeWidth="1" />
      {points.map((p, i) => {
        const barH = Math.max(2, ((h - padB - padT) * (Number.isFinite(p.value) ? Math.max(0, p.value) : 0)) / max);
        const x = x0 + i * (bw + gap);
        const y = h - padB - barH;
        return (
          <g key={`${p.label}-${i}`}>
            <title>{p.title ?? `${p.label}: ${formatChartNumber(p.value)}${valueSuffix}`}</title>
            <rect x={x} y={y} width={bw} height={barH} rx={3} fill={p.color ?? 'var(--chart-blue)'} opacity={0.9} />
            <text x={Math.min(w - 26, Math.max(26, x + bw / 2))} y={y - 6} textAnchor="middle" fill="var(--text)" fontSize="11.5" fontWeight="650" style={axisHalo}>
              {formatChartNumber(p.value)}
            </text>
            <text x={x + bw / 2} y={h - 7} textAnchor="middle" fill="var(--text-muted)" fontSize="11.5">
              {p.label}
            </text>
          </g>
        );
      })}
    </svg>
    </ChartScroll>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}
