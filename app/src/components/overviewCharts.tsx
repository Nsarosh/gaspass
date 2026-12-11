/** Overview charts (Phase 8.5.79, S1-owned).
 *
 * Hand-rolled SVG, same as `components/charts.tsx` (which S1 does not
 * edit): no chart dependency, colours from the design tokens. Every
 * chart here takes already-loaded adapter data — nothing in this file
 * fetches, invents, or estimates. Bars carry <title> tooltips and an
 * aria-label summary; the ChartCard in ui.tsx provides the tabular
 * alternative for each chart.
 */
import { formatEther } from 'viem';
import { shortDateLabel } from '../format';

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
}: {
  points: CountBarPoint[];
  height?: number;
  ariaLabel: string;
  color?: string;
}) {
  if (points.length === 0) return null;
  const max = Math.max(1, ...points.map((p) => p.value));
  const w = 560;
  const h = height;
  const padB = 22;
  const padT = 8;
  const gap = 6;
  const bw = (w - gap * (points.length - 1)) / points.length;
  return (
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={ariaLabel}
      style={{ display: 'block', height: 'auto' }}
    >
      {points.map((p, i) => {
        const barH = Math.max(2, ((h - padB - padT) * p.value) / max);
        const x = i * (bw + gap);
        const y = h - padB - barH;
        return (
          <g key={p.label}>
            <title>
              {p.label}: {p.value}
              {p.detail ? ` — ${p.detail}` : ''}
            </title>
            <rect x={x} y={y} width={bw} height={barH} rx={3} fill={color} opacity={0.85} />
            <text x={x + bw / 2} y={h - 6} textAnchor="middle" fill="var(--text-muted)" fontSize="9.5">
              {shortDateLabel(p.label)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Stacked horizontal distribution bar (success / rejection / revert).
 * Segments are labelled in the legend beside it; the table view in
 * ChartCard carries the exact counts. */
export function DistributionBar({
  segments,
  ariaLabel,
}: {
  segments: { label: string; count: number; color: string }[];
  ariaLabel: string;
}) {
  const total = segments.reduce((s, x) => s + x.count, 0);
  if (total === 0) return null;
  return (
    <div
      className="dist-bar"
      role="img"
      aria-label={`${ariaLabel}: ${segments.map((s) => `${s.label} ${s.count}`).join(', ')} of ${total}`}
    >
      {segments.map((s) => (
        <span
          key={s.label}
          style={{ width: `${(s.count / total) * 100}%`, background: s.color }}
        >
          <title>
            {s.label}: {s.count} of {total} ({(((s.count / total) * 100).toFixed(1))}%)
          </title>
        </span>
      ))}
    </div>
  );
}

/** PHRS (wei) as a plain number for chart scaling. */
export function phrsNumber(value: bigint): number {
  return Number(formatEther(value));
}
