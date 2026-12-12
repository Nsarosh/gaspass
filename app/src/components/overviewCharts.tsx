/** Overview charts (Phase 8.5.79, S1-owned).
 *
 * Hand-rolled SVG, same as `components/charts.tsx` (which S1 does not
 * edit): no chart dependency, colours from the design tokens. Every
 * chart here takes already-loaded adapter data — nothing in this file
 * fetches, invents, or estimates. Bars carry title-attribute tooltips and an
 * aria-label summary; the ChartCard in ui.tsx provides the tabular
 * alternative for each chart.
 */
import { formatEtherExact } from '../hex';
import { shortDateLabel } from '../format';
import type { Provenance } from '../trust';
import { ChartEmpty, ChartProvenance, formatChartNumber } from './charts';

export interface CountBarPoint {
  label: string;
  value: number;
  /** Tooltip detail, e.g. "41 tx · 2 rejected". */
  detail?: string;
}

/** Vertical bar chart for counts (tx per day, rejections per day). */
export function CountBars({
  points,
  height = 168,
  ariaLabel,
  color = 'var(--brand)',
  provenance,
  yLabel = 'count per day',
}: {
  points: CountBarPoint[];
  height?: number;
  ariaLabel: string;
  color?: string;
  provenance?: Provenance;
  yLabel?: string;
}) {
  if (points.length === 0) return <ChartEmpty title="No counts to chart" body="No daily count points are available for this query — nothing is plotted rather than invented values." />;
  const max = Math.max(1, ...points.map((p) => p.value));
  const w = 560;
  const h = height;
  const padB = 22;
  const padT = 18;
  const gap = 6;
  const bw = (w - gap * (points.length - 1)) / points.length;
  return (
    <div>
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${ariaLabel} (${yLabel}, max ${formatChartNumber(max)})`}
      style={{ display: 'block', height: 'auto' }}
    >
      <text x="0" y="11" fill="var(--text-muted)" fontSize="11">{yLabel} · max {formatChartNumber(max)}</text>
      <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border)" strokeWidth="1" />
      {points.map((p, i) => {
        const barH = Math.max(2, ((h - padB - padT) * p.value) / max);
        const x = i * (bw + gap);
        const y = h - padB - barH;
        return (
          <g key={p.label} aria-label={`${p.label}: ${p.value}${p.detail ? ` — ${p.detail}` : ''}`}>
            <rect x={x} y={y} width={bw} height={barH} rx={3} fill={color} opacity={0.85} />
            <text x={x + bw / 2} y={h - 6} textAnchor="middle" fill="var(--text-muted)" fontSize="11">
              {shortDateLabel(p.label)}
            </text>
          </g>
        );
      })}
    </svg>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/** Stacked horizontal distribution bar (success / rejection / revert).
 * Segments are labelled in the legend beside it; the table view in
 * ChartCard carries the exact counts. */
export function DistributionBar({
  segments,
  ariaLabel,
  provenance,
}: {
  segments: { label: string; count: number; color: string }[];
  ariaLabel: string;
  provenance?: Provenance;
}) {
  const total = segments.reduce((s, x) => s + x.count, 0);
  if (total === 0) return <ChartEmpty title="No distribution to chart" body="All segment counts are zero, so no distribution bar is drawn." />;
  return (
    <div>
    <div
      className="dist-bar"
      role="img"
      aria-label={`${ariaLabel}: ${segments.map((s) => `${s.label} ${s.count}`).join(', ')} of ${total}`}
    >
      {segments.map((s) => (
        <span
          key={s.label}
          title={`${s.label}: ${s.count} of ${total} (${(((s.count / total) * 100).toFixed(1))}%)`}
          style={{ width: `${(s.count / total) * 100}%`, background: s.color }}
        />
      ))}
    </div>
    <div className="chart-legend" style={{ marginTop: 8 }}>
      {segments.map((s) => (
        <span key={s.label}><i style={{ background: s.color }} />{s.label} {formatChartNumber(s.count)} ({((s.count / total) * 100).toFixed(1)}%)</span>
      ))}
    </div>
    <ChartProvenance provenance={provenance} />
    </div>
  );
}

/** PHRS (wei) as a plain number for chart scaling. */
export function phrsNumber(value: bigint): number {
  return Number(formatEtherExact(value));
}
