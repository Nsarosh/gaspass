/** Premium data-viz primitives (premium2 S2) — Overview + Proof.
 *
 * Small, honest marks only: every primitive renders exactly the
 * values it is given (composition of a stated total, one tick per
 * recorded op, usage against a stated limit, share of a stated max).
 * No series is interpolated, smoothed, or invented; a zero/empty
 * input renders nothing rather than a decorative placeholder, and
 * the caller keeps the exact figures as text beside the mark so the
 * chart is never the only copy of a number. Colours come from the
 * design tokens, so light/dark stay in parity. */

export interface CompositionSegment {
  label: string;
  /** Magnitude in the caller's unit; must be finite and >= 0. */
  value: number;
  color: string;
  /** Exact figure for the tooltip, e.g. "237.5 PHRS · 23.8%". */
  detail?: string;
}

/** Share (0–100) of `value` in `total`; null when no denominator. */
export function sharePct(value: number, total: number): number | null {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, (value / total) * 100));
}

/**
 * One horizontal strip split proportionally into its parts — the
 * budget-composition / I1-split / outcome-mix mark. Segments under
 * ~1.5% keep a 2px minimum so a real-but-small part stays visible;
 * the tooltip and the caller's legend carry the exact share.
 */
export function CompositionStrip({
  segments,
  ariaLabel,
  className = '',
}: {
  segments: CompositionSegment[];
  ariaLabel: string;
  className?: string;
}) {
  const usable = segments.filter((s) => Number.isFinite(s.value) && s.value > 0);
  const total = usable.reduce((a, s) => a + s.value, 0);
  if (total <= 0) return null;
  return (
    <div
      className={`dv-strip ${className}`}
      role="img"
      aria-label={`${ariaLabel}: ${usable
        .map((s) => `${s.label} ${s.detail ?? `${((s.value / total) * 100).toFixed(1)}%`}`)
        .join(', ')}`}
    >
      {usable.map((s) => (
        <span
          key={s.label}
          className="dv-strip-seg"
          title={`${s.label}: ${s.detail ?? `${((s.value / total) * 100).toFixed(1)}%`}`}
          style={{
            width: `${(s.value / total) * 100}%`,
            background: s.color,
          }}
        />
      ))}
    </div>
  );
}

/** Legend row for a CompositionStrip: swatch, label, exact detail. */
export function CompositionLegend({ segments }: { segments: CompositionSegment[] }) {
  const total = segments.reduce(
    (a, s) => a + (Number.isFinite(s.value) ? Math.max(0, s.value) : 0),
    0,
  );
  return (
    <ul className="dv-legend">
      {segments.map((s) => (
        <li key={s.label}>
          <i aria-hidden="true" style={{ background: s.color }} />
          <span className="dv-legend-label">{s.label}</span>
          <span className="num">
            {s.detail ??
              (total > 0 ? `${((Math.max(0, s.value) / total) * 100).toFixed(1)}%` : '—')}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface OutcomeTick {
  label: string;
  /** true = succeeded/included, false = failed, null = not applicable. */
  ok: boolean | null;
  detail?: string;
}

/**
 * One tick per recorded item (e.g. the five verified live ops) —
 * count data shown as count, never as a smoothed rate. The summary
 * text beside it carries the fraction; ticks carry per-item titles.
 */
export function OutcomeTicks({ items, ariaLabel }: { items: OutcomeTick[]; ariaLabel: string }) {
  if (items.length === 0) return null;
  const ok = items.filter((i) => i.ok === true).length;
  const bad = items.filter((i) => i.ok === false).length;
  return (
    <span
      className="dv-ticks"
      role="img"
      aria-label={`${ariaLabel}: ${ok} succeeded, ${bad} failed, of ${items.length} — ${items
        .map((i) => `${i.label} ${i.ok === true ? 'succeeded' : i.ok === false ? 'failed' : 'not applicable'}${i.detail ? ` (${i.detail})` : ''}`)
        .join(', ')}`}
    >
      {items.map((i) => (
        <span
          key={i.label}
          className={`dv-tick ${i.ok === true ? 'ok' : i.ok === false ? 'bad' : 'na'}`}
          title={`${i.label}${i.detail ? ` — ${i.detail}` : ''}`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/**
 * Usage against a hard limit (paymaster size vs EIP-170): a track
 * that fills toward the limit, turning warning only near it. The
 * caller states value, limit, and headroom as text.
 */
export function LimitMeter({
  value,
  limit,
  ariaLabel,
}: {
  value: number;
  limit: number;
  ariaLabel: string;
}) {
  const pct = sharePct(value, limit);
  if (pct === null) return null;
  const tone = pct >= 98 ? 'danger' : pct >= 90 ? 'warning' : 'ok';
  return (
    <div
      className={`dv-limit ${tone}`}
      role="img"
      aria-label={`${ariaLabel}: ${pct.toFixed(1)} percent of the limit used`}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * In-cell share bar: this row's magnitude against the column max,
 * drawn under/beside the exact number. Decorative (aria-hidden) —
 * the number itself is the accessible value.
 */
export function ShareBar({ value, max, tone = '' }: { value: number; max: number; tone?: string }) {
  const pct = sharePct(value, max);
  if (pct === null || value <= 0) return null;
  return (
    <span className={`dv-share ${tone}`} aria-hidden="true">
      <span style={{ width: `${Math.max(1.5, pct)}%` }} />
    </span>
  );
}
