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
import { ChartEmpty, ChartProvenance, ChartScroll, axisHalo, formatChartNumber } from './charts';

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
  color = 'var(--chart-blue)',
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
  const padT = 32;
  const gap = 6;
  const bw = (w - gap * (points.length - 1)) / points.length;
  const totalCount = points.reduce((s, p) => s + Math.max(0, p.value), 0);
  return (
    <figure className="cinematic-panel" style={{ margin: 0 }}>
    <figcaption className="editorial-eyebrow"> {ariaLabel} · max {formatChartNumber(max)} · total {formatChartNumber(totalCount)} over {points.length} day{points.length === 1 ? '' : 's'}
    </figcaption>
    <ChartScroll>
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${ariaLabel} (${yLabel}, max ${formatChartNumber(max)})`}
      style={{ display: 'block', height: 'auto' }}
    >
      <text x="0" y="11" fill="var(--text-muted)" fontSize="11" fontWeight="600" letterSpacing="0.08em" style={{ textTransform: 'uppercase' }}>{yLabel}</text>
      {[1, 0.5].map((f) => {
        const gy = h - padB - (h - padB - padT) * f;
        return (
          <g key={f}>
            <line x1="0" y1={gy} x2={w} y2={gy} stroke="var(--border)" strokeWidth="1" strokeDasharray={f === 1 ? undefined : '3 3'} />
            <text x="2" y={gy - 4} fill="var(--text-muted)" fontSize="11" style={axisHalo}>
              {formatChartNumber(Math.round(max * f))}
            </text>
          </g>
        );
      })}
      <line x1="0" y1={h - padB} x2={w} y2={h - padB} stroke="var(--border-strong)" strokeWidth="1" />
      {points.map((p, i) => {
        const v = Math.max(0, p.value);
        const barH = v > 0 ? Math.max(2, ((h - padB - padT) * v) / max) : 0;
        const x = i * (bw + gap);
        const y = h - padB - barH;
        const isMax = v === max && v > 0;
        return (
          <g key={p.label}>
            <title>{`${p.label}: ${formatChartNumber(v)}${p.detail ? ` · ${p.detail}` : ''}`}</title>
            {v > 0 ? (
              <rect x={x} y={y} width={bw} height={barH} rx={0} fill={color} opacity={isMax ? 1 : 0.45} />
            ) : (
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
    </figure>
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
    <figure className="cinematic-panel" style={{ margin: 0 }}>
    <figcaption className="editorial-eyebrow"> {ariaLabel} · {formatChartNumber(total)} total
    </figcaption>
    <div
      className="dist-bar"
      style={{ height: 28, borderRadius: 6 }}
      role="img"
      aria-label={`${ariaLabel}: ${segments.map((s) => `${s.label} ${s.count}`).join(', ')} of ${total}`}
    >
      {segments.map((s) => {
        const share = (s.count / total) * 100;
        return (
        <span
          key={s.label}
          title={`${s.label}: ${s.count} of ${total} (${share.toFixed(1)}%)`}
          style={{ width: `${share}%`, background: s.color, minWidth: s.count > 0 ? 3 : 0, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
        >
          {share >= 16 ? (
            <span style={{ background: 'var(--surface)', color: 'var(--text)', borderRadius: 999, padding: '0 7px', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', lineHeight: '18px' }}>{share.toFixed(1)}%</span>
          ) : null}
        </span>
        );
      })}
    </div>
    <div className="chart-legend" style={{ marginTop: 8 }}>
      {segments.map((s) => (
        <span key={s.label} className={s.count === 0 ? 'dv-zero' : undefined}><i style={{ background: s.color }} />{s.label} <span className="num">{formatChartNumber(s.count)} ({((s.count / total) * 100).toFixed(1)}%)</span></span>
      ))}
    </div>
    <ChartProvenance provenance={provenance} />
    </figure>
  );
}

/** PHRS (wei) as a plain number for chart scaling. */
export function phrsNumber(value: bigint): number {
  return Number(formatEtherExact(value));
}
