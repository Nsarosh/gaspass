/**
 * tableTools.ts — pure logic behind the dense ranked-table anatomy
 * (Taostats-quality transform, Sergeant 3): exact amount units,
 * persisted column visibility, honest deltas, and the sparkline
 * insufficient-data rule.
 *
 * Honesty rules enforced here, not by convention:
 * - Amounts are EXACT in every unit. PHRS/gwei are exact decimal
 *   expansions of the wei integer (trailing zeros trimmed, never
 *   rounded); wei is the grouped integer. No '≈' is ever needed
 *   because nothing is approximated. The type(uint256).max sentinel
 *   renders 'Unlimited' in every unit — converting it would print a
 *   78-digit lie of precision.
 * - A delta exists only when a real previous value exists. Missing
 *   basis, or a zero basis (percentage undefined), yields null and
 *   the UI renders '—'. Deltas are never fabricated from a single
 *   point.
 * - A sparkline needs >= 2 finite points; otherwise null -> '—',
 *   never a flat fake line.
 * - Column visibility: locked columns can never be hidden, unknown
 *   persisted ids are dropped, corrupt storage falls back to the
 *   defaults. Persistence is a display preference only.
 */
import { formatEtherExact } from './hex.ts';

export const UNLIMITED_WEI = 2n ** 256n - 1n;

/* ---------------- exact amount units ---------------- */

export type AmountUnit = 'PHRS' | 'gwei' | 'wei';
export const AMOUNT_UNITS: readonly AmountUnit[] = ['PHRS', 'gwei', 'wei'];

export function isAmountUnit(v: unknown): v is AmountUnit {
  return v === 'PHRS' || v === 'gwei' || v === 'wei';
}

/** Exact decimal expansion of wei / 10^decimals, sign-safe, trimmed. */
function exactDecimal(wei: bigint, decimals: number): string {
  const sign = wei < 0n ? '-' : '';
  const magnitude = wei < 0n ? -wei : wei;
  const scale = 10n ** BigInt(decimals);
  const whole = magnitude / scale;
  const fraction = (magnitude % scale)
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  const grouped = whole.toLocaleString('en-US');
  return fraction ? `${sign}${grouped}.${fraction}` : `${sign}${grouped}`;
}

/**
 * wei -> exact amount in the chosen unit, unit suffix included.
 * PHRS uses the same exact expansion as formatEtherExact (grouped
 * whole part added for table scanning); gwei = wei / 1e9 exactly;
 * wei is the exact grouped integer.
 */
export function formatAmountWei(wei: bigint, unit: AmountUnit): string {
  if (wei === UNLIMITED_WEI) return 'Unlimited';
  if (unit === 'wei') return `${wei.toLocaleString('en-US')} wei`;
  if (unit === 'gwei') return `${exactDecimal(wei, 9)} gwei`;
  // PHRS: defer to the proven exact formatter, then group the whole
  // part so long balances scan like the gwei/wei columns.
  const raw = formatEtherExact(wei);
  const [whole, fraction] = raw.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  const grouped = BigInt(digits).toLocaleString('en-US');
  return `${sign}${grouped}${fraction ? `.${fraction}` : ''} PHRS`;
}

/* ---------------- column visibility ---------------- */

export interface ColumnDef {
  id: string;
  label: string;
  /** Locked columns (entity + primary value) can never be hidden. */
  locked?: boolean;
  /** Visible before the user customises anything. Default true. */
  defaultVisible?: boolean;
}

export function defaultVisibleColumns(defs: readonly ColumnDef[]): string[] {
  return defs
    .filter((d) => d.locked || d.defaultVisible !== false)
    .map((d) => d.id);
}

/**
 * Validate a persisted visibility list against the current column
 * definitions: unknown ids dropped, locked columns forced on,
 * definition order preserved. Anything unusable -> defaults.
 */
export function sanitizeVisibleColumns(
  defs: readonly ColumnDef[],
  persisted: unknown,
): string[] {
  if (!Array.isArray(persisted)) return defaultVisibleColumns(defs);
  const wanted = new Set(persisted.filter((v): v is string => typeof v === 'string'));
  const visible = defs
    .filter((d) => d.locked || wanted.has(d.id))
    .map((d) => d.id);
  // An empty result would mean storage held only unknown ids (or the
  // user hid everything hideable on a table with no locked column):
  // fall back to defaults rather than render a columnless table.
  return visible.length > 0 ? visible : defaultVisibleColumns(defs);
}

/** Toggle one column; locked columns and unknown ids are no-ops. */
export function toggleVisibleColumn(
  defs: readonly ColumnDef[],
  visible: readonly string[],
  id: string,
): string[] {
  const def = defs.find((d) => d.id === id);
  if (!def || def.locked) return [...visible];
  const next = new Set(visible);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return defs.filter((d) => d.locked || next.has(d.id)).map((d) => d.id);
}

export function parsePersistedColumns(
  defs: readonly ColumnDef[],
  raw: string | null,
): string[] {
  if (!raw) return defaultVisibleColumns(defs);
  try {
    return sanitizeVisibleColumns(defs, JSON.parse(raw));
  } catch {
    return defaultVisibleColumns(defs);
  }
}

/* ---------------- honest deltas ---------------- */

export interface Delta {
  /** Signed percent change vs the previous value. */
  pct: number;
  direction: 'up' | 'down' | 'flat';
}

/**
 * Percent change of `current` vs a REAL `previous`. Returns null
 * (render '—') when there is no basis: previous missing/non-finite,
 * current non-finite, or previous === 0 (percentage undefined —
 * including 0 -> 0, which is not '0.0%' evidence of stability).
 * BigInt inputs are compared exactly for direction; the percent is
 * a display ratio, computed from scaled BigInt division so huge wei
 * values do not lose the sign or overflow to Infinity.
 */
export function computeDelta(
  current: bigint | number,
  previous: bigint | number | null | undefined,
): Delta | null {
  if (previous === null || previous === undefined) return null;
  if (typeof current === 'bigint' && typeof previous === 'bigint') {
    if (previous === 0n) return null;
    if (current === previous) return { pct: 0, direction: 'flat' };
    // pct * 100 (basis points of percent) via exact BigInt division.
    const scaled = ((current - previous) * 10_000n) / (previous < 0n ? -previous : previous);
    const pct = Number(scaled) / 100;
    if (!Number.isFinite(pct)) return null;
    return { pct, direction: current > previous ? 'up' : 'down' };
  }
  const c = Number(current);
  const p = Number(previous);
  if (!Number.isFinite(c) || !Number.isFinite(p) || p === 0) return null;
  if (c === p) return { pct: 0, direction: 'flat' };
  const pct = ((c - p) / Math.abs(p)) * 100;
  if (!Number.isFinite(pct)) return null;
  return { pct, direction: c > p ? 'up' : 'down' };
}

/** '▲ 2.1%' / '▼ 0.4%' / '0.0%' / '—' when there is no basis.
 *  A real but sub-0.05% move renders '▲ <0.1%', never '▲ 0.0%' —
 *  an arrow beside zero is a contradiction (the BigInt path
 *  truncates pct to 0.01% steps, so tiny moves arrive as pct 0
 *  with a non-flat direction). */
export function formatDelta(delta: Delta | null): string {
  if (!delta) return '—';
  if (delta.direction === 'flat') return '0.0%';
  const arrow = delta.direction === 'up' ? '▲' : '▼';
  const magnitude = Math.abs(delta.pct);
  if (magnitude < 0.05) return `${arrow} <0.1%`;
  return `${arrow} ${magnitude.toFixed(1)}%`;
}

/* ---------------- sparkline insufficient-data rule ---------------- */

/**
 * Normalised sparkline points, or null when fewer than two finite
 * values exist (the UI renders '—', never a flat fake line).
 * Non-finite entries make the whole series unusable rather than
 * being silently dropped, which would invent adjacency.
 */
export function sparklinePoints(
  values: readonly number[],
  width: number,
  height: number,
  pad = 2,
): { points: string; lastX: number; lastY: number; min: number; max: number } | null {
  if (values.length < 2) return null;
  if (!values.every((v) => Number.isFinite(v))) return null;
  // Degenerate geometry would emit NaN/Infinity coordinates into
  // the SVG points attribute instead of the honest '—'.
  if (
    !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(pad) ||
    pad < 0 || width <= pad * 2 || height <= pad * 2
  ) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const stepX = (width - pad * 2) / (values.length - 1);
  const coords = values.map((v, i) => ({
    x: pad + i * stepX,
    y: height - pad - ((v - min) / range) * (height - pad * 2),
  }));
  const last = coords[coords.length - 1];
  return {
    points: coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
    lastX: last.x,
    lastY: last.y,
    min,
    max,
  };
}

/* ---------------- sorting ---------------- */

export type SortDirection = 'ascending' | 'descending';

/** Clicking the active column flips it; a new column starts at its
 *  natural direction (numeric/time columns usually descending). */
export function nextSortDirection(
  active: boolean,
  current: SortDirection,
  natural: SortDirection = 'descending',
): SortDirection {
  if (!active) return natural;
  return current === 'ascending' ? 'descending' : 'ascending';
}
