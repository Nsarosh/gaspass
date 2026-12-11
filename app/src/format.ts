/** Small, dependency-free formatters for the dashboard. */
import { formatEther } from 'viem';
import { UNLIMITED } from './adapter';

/** wei -> "1.2345 PHRS" (4 decimals, half-up, exact BigInt arithmetic); UNLIMITED renders as "Unlimited". */
export function formatWei(value: bigint): string {
  if (value === UNLIMITED) return 'Unlimited';
  // Round to 4 decimal places without floats: 1 unit of the 4th decimal
  // is 10^14 wei. formatEther then prints at most 4 decimals (viem
  // trims trailing zeros), so long unbroken decimal strings can never
  // overflow a stat cell (Phase 7.1 audit, Sergeant 1 finding 4).
  const step = 10n ** 14n;
  const rounded = ((value + step / 2n) / step) * step;
  return `${formatEther(rounded)} PHRS`;
}

/** wei -> short "1.23 PHRS" for table cells. */
export function formatWeiShort(value: bigint): string {
  if (value === UNLIMITED) return '∞';
  const n = Number(formatEther(value));
  if (n === 0) return '0 PHRS';
  if (n < 0.0001) return '<0.0001 PHRS';
  return `${n.toFixed(4)} PHRS`;
}

/** Unix seconds -> UTC date-time string, or "No expiry" for 0. */
export function formatTimestamp(value: bigint): string {
  if (value === 0n) return 'No expiry';
  const d = new Date(Number(value) * 1000);
  return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/** Seconds -> "3d 4h 12m" countdown, or "expired" when past. */
export function formatCountdown(until: bigint, now: bigint): string {
  const diff = Number(until - now);
  if (until === 0n) return 'No expiry';
  if (diff <= 0) return 'expired';
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatGas(value: bigint): string {
  return `${value.toString()} gas`;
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
