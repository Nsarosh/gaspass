/** Small, dependency-free formatters for the dashboard. */
import { formatEtherExact } from './hex.ts';
import { UNLIMITED } from './adapter.ts';

/**
 * wei -> "1.2345 PHRS" (4 decimals, half-up on magnitude, exact BigInt
 * arithmetic); UNLIMITED renders as "Unlimited".
 *
 * Phase 8.5.84 (S3): sign- and dust-safe. The previous implementation
 * added half a step before truncating, which rounds negative values
 * toward zero (-1.5 PHRS rendered "-1.4999 PHRS") and rendered any
 * nonzero amount below 0.00005 PHRS as "0 PHRS" — including a negative
 * I1 residue, hiding both its sign and its existence. A nonzero value
 * that rounds to zero at 4 decimals now renders as a bounded
 * inequality, never as zero.
 */
export function formatWei(value: bigint): string {
  if (value === UNLIMITED) return 'Unlimited';
  // Round to 4 decimal places without floats: 1 unit of the 4th decimal
  // is 10^14 wei. formatEtherExact then prints at most 4 decimals (viem
  // trims trailing zeros, viem-identical), so long unbroken decimal strings can never
  // overflow a stat cell (Phase 7.1 audit, Sergeant 1 finding 4).
  const step = 10n ** 14n;
  const magnitude = value < 0n ? -value : value;
  const roundedMagnitude = ((magnitude + step / 2n) / step) * step;
  if (roundedMagnitude === 0n && value !== 0n) {
    return value > 0n ? '<0.0001 PHRS' : '>-0.0001 PHRS';
  }
  const rounded = value < 0n ? -roundedMagnitude : roundedMagnitude;
  return `${formatEtherExact(rounded)} PHRS`;
}

/** wei -> short "1.2300 PHRS" (exactly 4 decimals) for table cells.
 *  Sign-safe (8.5.84, S3): the dust bound applies to the magnitude,
 *  so -5 PHRS no longer renders as "<0.0001 PHRS". Exact BigInt
 *  (A-Z S2): the previous float path rendered huge balances in
 *  exponential notation ("1e+22 PHRS") and rounded through a double. */
export function formatWeiShort(value: bigint): string {
  if (value === UNLIMITED) return '∞';
  if (value === 0n) return '0 PHRS';
  const step = 10n ** 14n; // 0.0001 PHRS in wei
  const magnitude = value < 0n ? -value : value;
  const roundedMagnitude = ((magnitude + step / 2n) / step) * step;
  if (roundedMagnitude === 0n) return value > 0n ? '<0.0001 PHRS' : '>-0.0001 PHRS';
  const whole = roundedMagnitude / 10n ** 18n;
  const fraction = ((roundedMagnitude % 10n ** 18n) / step).toString().padStart(4, '0');
  return `${value < 0n ? '-' : ''}${whole.toString()}.${fraction} PHRS`;
}

/** Largest Unix-seconds value JS Date can represent (9999-12-31 UTC). */
const MAX_DATE_SECONDS = 253402300799n;

/**
 * Unix seconds -> UTC date-time string, or "No expiry" for 0.
 * Out-of-range values (a corrupt/malicious contract read, e.g. an
 * expiry of type(uint256).max) render as an explicit unknown instead
 * of throwing RangeError and blanking the screen (8.5.84, S3).
 */
export function formatTimestamp(value: bigint): string {
  if (value === 0n) return 'No expiry';
  // type(uint256).max is the unlimited sentinel, not a date: name it
  // symbolically instead of dumping 78 raw digits into the cell.
  if (value === UNLIMITED) return 'Unknown date (raw type(uint256).max)';
  if (value < 0n || value > MAX_DATE_SECONDS) {
    return `Unknown date (raw ${value.toString()})`;
  }
  const d = new Date(Number(value) * 1000);
  if (Number.isNaN(d.getTime())) return `Unknown date (raw ${value.toString()})`;
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/**
 * Seconds -> "3d 4h 12m" countdown, or "expired" when past.
 * Exact BigInt division (8.5.84, S3): converting a far-future expiry
 * difference to Number first loses integer precision and can produce
 * Infinity day counts for type(uint256).max-style expiries.
 */
export function formatCountdown(until: bigint, now: bigint): string {
  if (until === 0n) return 'No expiry';
  if (until === UNLIMITED) return '∞ (type(uint256).max)';
  const diff = until - now;
  if (diff <= 0n) return 'expired';
  const d = diff / 86400n;
  const h = (diff % 86400n) / 3600n;
  const m = (diff % 3600n) / 60n;
  if (d > 0n) return `${d.toString()}d ${h.toString()}h ${m.toString()}m`;
  if (h > 0n) return `${h.toString()}h ${m.toString()}m`;
  // Under a minute is not "0m" — that reads as already expired.
  if (m === 0n) return '<1m';
  return `${m.toString()}m`;
}

/** Countdown with its "remaining" suffix only when it IS a duration:
 *  "expired remaining" / "No expiry remaining" / "∞ … remaining"
 *  are contradictions the Streams screen previously rendered. */
export function formatRemaining(until: bigint, now: bigint): string {
  const c = formatCountdown(until, now);
  return c === 'expired' || c === 'No expiry' || c.startsWith('∞')
    ? c
    : `${c} remaining`;
}

export function formatGas(value: bigint): string {
  if (value === UNLIMITED) return '∞ gas (Unlimited)';
  return `${value.toString()} gas`;
}

/**
 * Exact-value tooltip for cells that display ∞/Unlimited for the
 * type(uint256).max sentinel: the short label stays readable and the
 * exact raw value is one hover away (title attribute). Returns
 * undefined for ordinary values so no tooltip is rendered.
 */
export function exactValueTitle(value: bigint): string | undefined {
  return value === UNLIMITED
    ? `Exact value: type(uint256).max = ${UNLIMITED.toString()}`
    : undefined;
}

/** Raw-value detail text: symbolic for the sentinel, exact otherwise. */
export function rawValueDetail(value: bigint): string {
  return value === UNLIMITED ? 'type(uint256).max' : value.toString();
}

export function formatCount(value: bigint): string {
  if (value === UNLIMITED) return 'Unlimited';
  return value.toString();
}

/** ISO date label "2026-12-11" -> "12-11" for chart axes; any non-ISO
 *  label is returned unchanged instead of being silently truncated (N17). */
export function shortDateLabel(label: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(label) ? label.slice(5) : label;
}

export function shortAddress(addr: string): string {
  if (addr.length <= 13) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortBytes32(hex: string): string {
  if (hex.length <= 13) return hex;
  return `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}
