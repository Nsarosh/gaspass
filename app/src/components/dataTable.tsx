/**
 * dataTable.tsx — shared dense anatomy (Taostats-quality
 * transform §9, Sergeant 3): persisted column picker, exact unit
 * toggle, sortable headers with aria-sort, honest delta cells,
 * UNKNOWN dashed cells, and the shared freshness/stale note.
 *
 * Every control here is fully working or absent: the picker really
 * hides columns and persists per table, the unit toggle really
 * re-renders amounts exactly in PHRS/gwei/wei (tableTools), sorting
 * is wired by the caller to real comparators, and a delta renders
 * '—' unless a real previous value exists. No decorative filters.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AMOUNT_UNITS,
  computeDelta,
  defaultVisibleColumns,
  formatDelta,
  isAmountUnit,
  parsePersistedColumns,
  toggleVisibleColumn,
  type AmountUnit,
  type ColumnDef,
  type SortDirection,
} from '../tableTools';
import { classifyFreshness, formatAge } from '../liveFreshness';
import { SegmentedControl } from './ui';

export type { AmountUnit, ColumnDef, SortDirection } from '../tableTools';
export { formatAmountWei } from '../tableTools';

/* ---------------- persisted preferences ---------------- */

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode): preference stays in-memory */
  }
}

/**
 * Column visibility for one table, persisted in localStorage under
 * `gaspass-columns-<tableId>`. Locked columns can never be hidden;
 * corrupt/unknown persisted state falls back to the defaults
 * (tableTools.sanitizeVisibleColumns).
 */
export function usePersistedColumns(
  tableId: string,
  defs: readonly ColumnDef[],
): {
  visible: string[];
  isVisible: (id: string) => boolean;
  toggle: (id: string) => void;
  reset: () => void;
} {
  const key = `gaspass-columns-${tableId}`;
  const [visible, setVisible] = useState<string[]>(() =>
    parsePersistedColumns(defs, readStorage(key)),
  );
  const toggle = useCallback(
    (id: string) => {
      setVisible((prev) => {
        const next = toggleVisibleColumn(defs, prev, id);
        writeStorage(key, JSON.stringify(next));
        return next;
      });
    },
    [defs, key],
  );
  const reset = useCallback(() => {
    const next = defaultVisibleColumns(defs);
    writeStorage(key, JSON.stringify(next));
    setVisible(next);
  }, [defs, key]);
  const isVisible = useCallback((id: string) => visible.includes(id), [visible]);
  return { visible, isVisible, toggle, reset };
}

/** Amount unit preference, shared across tables and persisted. */
export function useAmountUnit(): [AmountUnit, (u: AmountUnit) => void] {
  const [unit, setUnit] = useState<AmountUnit>(() => {
    const raw = readStorage('gaspass-amount-unit');
    return isAmountUnit(raw) ? raw : 'PHRS';
  });
  const set = useCallback((u: AmountUnit) => {
    writeStorage('gaspass-amount-unit', u);
    setUnit(u);
  }, []);
  return [unit, set];
}

/* ---------------- controls ---------------- */

/** PHRS · gwei · wei segmented toggle. Every unit is exact. */
export function UnitToggle({
  unit,
  onChange,
  ariaLabel = 'Amount unit',
}: {
  unit: AmountUnit;
  onChange: (u: AmountUnit) => void;
  ariaLabel?: string;
}) {
  return (
    <SegmentedControl
      ariaLabel={ariaLabel}
      options={AMOUNT_UNITS.map((u) => ({ value: u, label: u }))}
      value={unit}
      onChange={onChange}
    />
  );
}

/**
 * Column picker: a disclosure with one checkbox per column. Locked
 * columns are disabled with the reason named; Reset restores the
 * defaults. Escape closes and returns focus to the summary.
 */
export function ColumnPicker({
  defs,
  visible,
  onToggle,
  onReset,
  tableLabel,
}: {
  defs: readonly ColumnDef[];
  visible: readonly string[];
  onToggle: (id: string) => void;
  onReset: () => void;
  tableLabel: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = detailsRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && el.open) {
        el.open = false;
        summaryRef.current?.focus();
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);
  return (
    <details className="colpick" ref={detailsRef}>
      <summary ref={summaryRef} className="btn sm" aria-label={`Choose columns for ${tableLabel}`}>
        Columns
      </summary>
      <div className="colpick-menu" role="group" aria-label={`Columns for ${tableLabel}`}>
        {defs.map((d) => (
          <label key={d.id} className={`colpick-item${d.locked ? ' locked' : ''}`}>
            <input
              type="checkbox"
              checked={visible.includes(d.id)}
              disabled={d.locked}
              onChange={() => onToggle(d.id)}
            />
            <span>{d.label}</span>
            {d.locked ? <span className="muted text-12" style={{ marginLeft: 'auto' }}>always shown</span> : null}
          </label>
        ))}
        <button type="button" className="btn sm ghost colpick-reset" onClick={onReset}>
          Reset columns
        </button>
      </div>
    </details>
  );
}

/** Toolbar row above a dense table: sort caption left, controls right. */
export function TableToolbar({
  caption,
  children,
}: {
  caption?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="tbl-tools">
      <span className="muted text-125">{caption}</span>
      <span className="row-flex" style={{ marginLeft: 'auto', flexWrap: 'wrap' }}>{children}</span>
    </div>
  );
}

/* ---------------- header / cells ---------------- */

/**
 * Sortable column header: a real button inside the th, aria-sort on
 * the th (ascending/descending when active, none otherwise), arrow
 * glyph aria-hidden. Numeric headers right-align with their column.
 */
export function SortableTh({
  label,
  active,
  direction,
  onSort,
  numeric = false,
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onSort: () => void;
  numeric?: boolean;
}) {
  return (
    <th
      scope="col"
      className={`sort-th${numeric ? ' num' : ''}`}
      aria-sort={active ? direction : 'none'}
    >
      <button type="button" className="sort-btn" onClick={onSort}>
        {label}
        <span className="sort-arrow" aria-hidden="true">
          {active ? (direction === 'ascending' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

/** Rank/index cell (1-based position in the current sort). */
export function RankCell({ rank }: { rank: number }) {
  return <td className="num rank">{rank}</td>;
}

/**
 * Delta cell: ▲/▼ percent vs a REAL previous value, or '—' with the
 * basis named when no previous value exists. Never fabricated.
 */
export function DeltaCell({
  current,
  previous,
  basisLabel,
}: {
  current: bigint | number;
  previous: bigint | number | null | undefined;
  /** e.g. 'vs previous day' — named in title/sr text. */
  basisLabel: string;
}) {
  const delta = computeDelta(current, previous);
  if (!delta) {
    return (
      <td className="num delta delta-none" title={`No ${basisLabel} basis — delta unknown, not zero`}>
        —<span className="sr-inline">{` (no ${basisLabel} basis)`}</span>
      </td>
    );
  }
  return (
    <td
      className={`num delta delta-${delta.direction}`}
      title={`${formatDelta(delta)} ${basisLabel}`}
    >
      {formatDelta(delta)}
      <span className="sr-inline">{` ${basisLabel}`}</span>
    </td>
  );
}

/** UNKNOWN cell: dashed muted '—', reason in title + sr text. */
export function UnknownCell({ reason }: { reason: string }) {
  return (
    <td className="num unk" title={`UNKNOWN — ${reason}`}>
      —<span className="sr-inline">{` UNKNOWN: ${reason}`}</span>
    </td>
  );
}

/* ---------------- freshness / stale ---------------- */

/**
 * Shared freshness note (§10.4): "read Xs ago · block N" for live
 * panels; aging is named, stale (>3 missed rechecks) turns amber
 * with the word STALE, and a missing/future check is UNKNOWN —
 * never silently presented as current.
 */
export function FreshnessNote({
  checkedAt,
  now,
  block,
}: {
  checkedAt: Date | null | undefined;
  now: Date;
  block?: number | null;
}) {
  const { freshness, ageMs } = classifyFreshness(checkedAt, now);
  const age = formatAge(ageMs);
  if (freshness === 'unknown' || !age) {
    return (
      <span className="fresh muted freshness-unknown">
        UNKNOWN — no successful read timestamp
      </span>
    );
  }
  return (
    <span className={`fresh muted freshness-${freshness}`}>
      read {age}
      {block !== null && block !== undefined ? ` · block ${block.toLocaleString('en-US')}` : ''}
      {freshness === 'stale' ? (
        <>
          {' · '}
          <strong className="freshness-stale">STALE</strong>
        </>
      ) : freshness === 'aging' ? (
        ' · re-check due'
      ) : null}
    </span>
  );
}
