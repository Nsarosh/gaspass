/** Hand-rolled SVG charts — no chart dependency. Colors come from the
 * design tokens via currentColor / CSS variables. */
import { formatEther } from 'viem';

/** Donut showing used vs remaining of a total (wei). */
export function BudgetDonut({
  total,
  spent,
  size = 148,
}: {
  total: bigint;
  spent: bigint;
  size?: number;
}) {
  const unlimited = total === 2n ** 256n - 1n;
  const pct = unlimited ? 0 : total === 0n ? 0 : Number((spent * 10000n) / total) / 100;
  const r = 58;
  const c = 2 * Math.PI * r;
  const usedLen = (c * Math.min(100, pct)) / 100;
  return (
    <svg width={size} height={size} viewBox="0 0 148 148" role="img" aria-label={unlimited ? 'Unlimited budget' : `${pct.toFixed(1)} percent of budget spent`}>
      <circle cx="74" cy="74" r={r} fill="none" stroke="var(--bg-subtle)" strokeWidth="13" />
      <circle
        cx="74" cy="74" r={r} fill="none"
        stroke={pct > 90 ? 'var(--danger)' : pct > 70 ? 'var(--warning)' : 'var(--brand)'}
        strokeWidth="13" strokeLinecap="round"
        strokeDasharray={`${usedLen} ${c}`}
        transform="rotate(-90 74 74)"
      />
      <text x="74" y="70" textAnchor="middle" fill="var(--text)" fontSize="21" fontWeight="650" fontFamily="inherit">
        {unlimited ? '∞' : `${pct.toFixed(0)}%`}
      </text>
      <text x="74" y="90" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontFamily="inherit">
        {unlimited ? 'unlimited' : 'spent'}
      </text>
    </svg>
  );
}

export interface BarPoint {
  label: string;
  value: number; // PHRS, for bar height
  secondary?: number; // rejected count, shown in tooltip/title
  txCount?: number;
}

/** Vertical bar chart for daily spend. */
export function SpendBars({ points, height = 168 }: { points: BarPoint[]; height?: number }) {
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
      aria-label="Daily sponsor spend, last 14 days"
      style={{ display: 'block' }}
      preserveAspectRatio="none"
    >
      {points.map((p, i) => {
        const barH = Math.max(2, ((h - padB - padT) * p.value) / max);
        const x = i * (bw + gap);
        const y = h - padB - barH;
        return (
          <g key={p.label}>
            <title>
              {p.label}: {p.value.toFixed(2)} PHRS spent
              {p.txCount !== undefined ? `, ${p.txCount} tx` : ''}
              {p.secondary !== undefined ? `, ${p.secondary} rejected` : ''}
            </title>
            <rect x={x} y={y} width={bw} height={barH} rx={3} fill="var(--brand)" opacity={0.85} />
            <text x={x + bw / 2} y={h - 6} textAnchor="middle" fill="var(--text-muted)" fontSize="9.5">
              {p.label.slice(5)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Tiny sparkline of daily spend (PHRS). */
export function Sparkline({ values, width = 220, height = 44 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const stepX = width / (values.length - 1);
  const pts = values
    .map((v, i) => `${(i * stepX).toFixed(1)},${(height - 4 - ((v - min) / range) * (height - 8)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={width} height={height} role="img" aria-label="Spend trend">
      <polyline points={pts} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function phrs(value: bigint): number {
  return Number(formatEther(value));
}
